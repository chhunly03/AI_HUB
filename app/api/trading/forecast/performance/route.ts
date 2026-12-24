import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '5m';
  const allowed = ['1s','1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'];
  if (!symbol || symbol.length > 30 || !allowed.includes(timeframe)) {
    return NextResponse.json({ error: 'Choose a valid symbol and timeframe.' }, { status: 400 });
  }
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) return NextResponse.json({ error: 'Predictive engine is not configured.' }, { status: 503 });
  try {
    const response = await fetch(base + '/v1/forecast/performance?' + new URLSearchParams({ symbol, timeframe }), {
      cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Performance ledger unavailable.' }, { status: 502 });
  }
}
