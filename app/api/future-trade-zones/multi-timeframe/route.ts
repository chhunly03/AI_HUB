import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedMarkets = new Set(['gold', 'forex', 'crypto', 'oil']);
const timeframes = ['5m', '15m', '1h', '4h', '1d'] as const;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = (url.searchParams.get('market') || 'crypto').toLowerCase();
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  if (!allowedMarkets.has(market) || !symbol || symbol.length > 30) {
    return NextResponse.json({ error: 'Choose a supported market and symbol.' }, { status: 400 });
  }
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) return NextResponse.json({ error: 'Future Trade Zone AI service is not configured.' }, { status: 503 });

  try {
    const marketForChart = market === 'gold' || market === 'oil' ? 'commodities' : market;
    const entries = await Promise.all(timeframes.map(async timeframe => {
      const chartUrl = new URL('/api/trading/chart', url.origin);
      chartUrl.searchParams.set('market', marketForChart);
      chartUrl.searchParams.set('symbol', symbol);
      chartUrl.searchParams.set('timeframe', timeframe);
      chartUrl.searchParams.set('limit', '180');
      const response = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(9000) });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.candles) || data.candles.length < 35) {
        throw new Error(timeframe + ': ' + (data.error || 'not enough valid candles'));
      }
      return [timeframe, data.candles] as const;
    }));
    const candles_by_timeframe = Object.fromEntries(entries);
    const response = await fetch(base + '/v1/zones/analyze-multi-timeframe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, candles_by_timeframe }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    });
    const data = await response.json();
    if (!response.ok) return NextResponse.json({ error: data.detail || 'Multi-timeframe analysis failed.' }, { status: 502 });
    return NextResponse.json({ ...data, market, data_sources: timeframes.map(tf => ({ timeframe: tf, source: 'configured market chart provider' })) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to load all timeframe candles.' }, { status: 502 });
  }
}
