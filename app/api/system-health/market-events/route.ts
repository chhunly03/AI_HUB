export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const configured = process.env.FUTURE_ZONES_AI_URL?.trim() || '';
  const base = configured.endsWith('/') ? configured.slice(0, -1) : configured;
  if (!base) return Response.json({ observer: { status: 'not_configured', detail: 'FUTURE_ZONES_AI_URL is missing.' }, tracked_pairs: 0, events: [] }, { status: 503 });
  try {
    const response = await fetch(new URL('/v1/market/events/health', base), { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    const body = await response.json().catch(() => ({}));
    return Response.json(body, { status: response.status });
  } catch (error) {
    return Response.json({ observer: { status: 'unreachable', detail: error instanceof Error ? error.message : 'Could not reach the Kafka event observer.' }, tracked_pairs: 0, events: [] }, { status: 502 });
  }
}
