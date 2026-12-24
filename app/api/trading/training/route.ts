import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const base = () => process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');

export async function GET() {
  const service = base();
  if (!service) return NextResponse.json({ error: 'AI training service is not configured.' }, { status: 503 });
  try {
    const response = await fetch(service + '/v1/training/models', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Model registry unavailable.' }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const service = base();
  if (!service) return NextResponse.json({ error: 'AI training service is not configured.' }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  if (body.action === 'approve') {
    if (typeof body.model_id !== 'string' || body.model_id.length > 64) {
      return NextResponse.json({ error: 'A valid candidate model ID is required.' }, { status: 400 });
    }
    try {
      const response = await fetch(service + '/v1/training/approve/' + encodeURIComponent(body.model_id), {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10000)
      });
      const data = await response.json().catch(() => ({}));
      return NextResponse.json(data, { status: response.status });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Model approval failed.' }, { status: 502 });
    }
  }

  const symbol = String(body.symbol || 'BTCUSDT').trim().toUpperCase();
  const timeframe = String(body.timeframe || '1h');
  const allowed = ['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d'];
  if (!/^[A-Z0-9-]{3,30}$/.test(symbol) || !allowed.includes(timeframe)) {
    return NextResponse.json({ error: 'Choose a valid crypto symbol and timeframe.' }, { status: 400 });
  }
  try {
    const chartUrl = new URL('/api/trading/chart', request.url);
    chartUrl.searchParams.set('market', 'crypto');
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '1000');
    const chart = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const chartData = await chart.json().catch(() => ({}));
    if (!chart.ok || !Array.isArray(chartData.candles)) {
      return NextResponse.json({ error: chartData.error || 'Historical crypto candles could not be loaded.' }, { status: 502 });
    }
    if (chartData.candles.length < 500) {
      return NextResponse.json({ error: 'At least 500 historical candles are required. Received ' + chartData.candles.length + '.' }, { status: 422 });
    }
    const response = await fetch(service + '/v1/training/train', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chartData.candles }),
      cache: 'no-store', signal: AbortSignal.timeout(120000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: data.detail || data.error || 'Training failed.' }, { status: response.status });
    return NextResponse.json({ ...data, candle_source: chartData.source, candle_count: chartData.candles.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Training service unavailable.' }, { status: 502 });
  }
}
