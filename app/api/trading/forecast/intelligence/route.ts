import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const markets = ['crypto', 'forex', 'commodities', 'stocks', 'indices', 'etfs'];
const timeframes = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') || 'crypto';
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '1h';
  if (!markets.includes(market) || !symbol || symbol.length > 30 || !timeframes.includes(timeframe)) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and timeframe.' }, { status: 400 });
  }
  const service = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!service) return NextResponse.json({ error: 'Predictive engine is not configured. Set FUTURE_ZONES_AI_URL.' }, { status: 503 });

  try {
    const chartUrl = new URL('/api/trading/chart', url.origin);
    chartUrl.searchParams.set('market', market);
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '1000');
    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const chart = await chartResponse.json().catch(() => ({}));
    if (!chartResponse.ok || !Array.isArray(chart.candles)) {
      return NextResponse.json({ error: chart.error || 'Verified OHLCV history is unavailable.' }, { status: 502 });
    }
    const response = await fetch(service + '/v1/forecast/intelligence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chart.candles }),
      cache: 'no-store',
      signal: AbortSignal.timeout(55000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: data.detail || 'Predictive intelligence service failed.' }, { status: response.status >= 500 ? 502 : response.status });
    return NextResponse.json({ ...data, market, candle_source: chart.source, candle_count: chart.candles.length, chart_as_of: chart.asOf });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Predictive intelligence is unavailable.' }, { status: 502 });
  }
}
