export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const incoming = new URL(request.url);
  const symbol = (incoming.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = incoming.searchParams.get('timeframe') || '5m';
  if (!/^[A-Z0-9]{3,20}$/.test(symbol) || !['1m','3m','5m','15m','30m','1h','2h','4h','1d'].includes(timeframe)) {
    return Response.json({ error: 'Unsupported symbol or timeframe.' }, { status: 400 });
  }
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) return Response.json({ error: 'Kafka market stream URL is not configured.' }, { status: 503 });
  try {
    const upstreamUrl = new URL('/v1/market/stream', base);
    upstreamUrl.searchParams.set('symbol', symbol);
    upstreamUrl.searchParams.set('timeframe', timeframe);
    const upstream = await fetch(upstreamUrl, {
      cache: 'no-store',
      headers: { Accept: 'text/event-stream' },
      signal: request.signal,
    });
    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => '');
      return Response.json({ error: detail || 'Kafka market stream is unavailable.' }, { status: upstream.status || 502 });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Could not connect to Kafka market stream.' }, { status: 502 });
  }
}
