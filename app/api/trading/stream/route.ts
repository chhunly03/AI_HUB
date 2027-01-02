export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const incoming = new URL(request.url);
  const symbol = (incoming.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = incoming.searchParams.get('timeframe') || '5m';

  if (!/^[A-Z0-9]{3,20}$/.test(symbol) || !['1m', '3m', '5m', '15m', '30m', '1h', '2h', '1d'].includes(timeframe)) {
    return Response.json({ error: 'Unsupported symbol or timeframe.' }, { status: 400 });
  }

  const configuredBase = process.env.FUTURE_ZONES_AI_URL?.trim() || '';
  const base = configuredBase.endsWith('/') ? configuredBase.slice(0, -1) : configuredBase;
  if (!base) {
    return Response.json({ error: 'Kafka market stream URL is not configured.' }, { status: 503 });
  }

  let upstream: Response;
  try {
    const upstreamUrl = new URL('/v1/market/stream', base);
    upstreamUrl.searchParams.set('symbol', symbol);
    upstreamUrl.searchParams.set('timeframe', timeframe);

    upstream = await fetch(upstreamUrl, {
      cache: 'no-store',
      headers: { Accept: 'text/event-stream' },
      signal: request.signal,
    });
  } catch (error) {
    if (request.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not connect to Kafka market stream.' },
      { status: 502 },
    );
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    return Response.json(
      { error: detail || 'Kafka market stream is unavailable.' },
      { status: upstream.status || 502 },
    );
  }

  const reader = upstream.body.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await reader.read();
        if (result.done) {
          controller.close();
          return;
        }
        controller.enqueue(result.value);
      } catch {
        // A browser disconnect or an upstream stream reset should close this
        // response cleanly rather than surfacing Next.js "failed to pipe response".
        try {
          controller.close();
        } catch {
          // The consumer may already have cancelled the stream.
        }
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } catch {
        // Cancellation is best-effort when the upstream has already closed.
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
