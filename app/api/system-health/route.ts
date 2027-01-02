export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Check = { status: string; detail?: string; [key: string]: unknown };

async function readCheck(url: URL, label: string): Promise<Check> {
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { status: 'unavailable', detail: body.detail || body.error || label + ' returned HTTP ' + response.status };
    }
    return body as Check;
  } catch (error) {
    return {
      status: 'unreachable',
      detail: error instanceof Error ? error.message : label + ' could not be reached.',
    };
  }
}

export async function GET() {
  const configured = process.env.FUTURE_ZONES_AI_URL?.trim() || '';
  const base = configured.endsWith('/') ? configured.slice(0, -1) : configured;
  if (!base) {
    return Response.json({
      overall: 'degraded',
      checked_at: new Date().toISOString(),
      services: {
        nextjs: { status: 'ok', detail: 'Next.js API is responding.' },
        ai_service: { status: 'not_configured', detail: 'FUTURE_ZONES_AI_URL is missing.' },
        kafka: { status: 'unknown', detail: 'Cannot check Kafka without the AI service.' },
      },
    }, { status: 503 });
  }

  const [ai, stream] = await Promise.all([
    readCheck(new URL('/health', base), 'AI service'),
    readCheck(new URL('/v1/market/stream/health', base), 'Market stream health'),
  ]);
  const kafkaStatus = String(stream.kafka || stream.status || 'unknown');
  const services = {
    nextjs: { status: 'ok', detail: 'Next.js health endpoint is responding.' },
    ai_service: ai,
    kafka: { status: kafkaStatus, detail: stream.detail || 'Kafka health was checked through the AI service.' },
    market_stream: {
      status: stream.status || 'unknown',
      detail: stream.detail || 'Market stream health response received.',
      topic_ready: stream.topic_ready ?? null,
    },
  };
  const healthy = ai.status === 'ok' && stream.kafka === 'connected' && stream.topic_ready === true;
  return Response.json({
    overall: healthy ? 'healthy' : 'degraded',
    checked_at: new Date().toISOString(),
    services,
  }, { status: 200 });
}
