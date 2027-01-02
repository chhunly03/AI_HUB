export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) {
    return Response.json(
      { status: 'not_configured', detail: 'FUTURE_ZONES_AI_URL is not configured.' },
      { status: 503 },
    );
  }

  try {
    const upstreamUrl = new URL('/v1/market/stream/health', base);
    const upstream = await fetch(upstreamUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json' },
    });
    const body = await upstream.json().catch(() => ({
      status: 'unavailable',
      detail: 'AI service returned a non-JSON health response.',
    }));
    return Response.json(body, { status: upstream.ok ? 200 : upstream.status });
  } catch (error) {
    return Response.json(
      {
        status: 'unreachable',
        detail: error instanceof Error ? error.message : 'Could not reach the AI service.',
      },
      { status: 502 },
    );
  }
}
