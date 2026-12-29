import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedMarkets = new Set(['gold', 'forex', 'crypto', 'oil']);
const timeframes = ['5m', '15m', '1h', '4h', '1d'] as const;
const timeframeSeconds: Record<(typeof timeframes)[number], number> = {
  '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400,
};

function onlyClosedCandles(candles: any[], timeframe: (typeof timeframes)[number]): any[] {
  const now = Math.floor(Date.now() / 1000);
  return candles.filter((item): item is { time: number; open: number; high: number; low: number; close: number; volume?: number } => {
    if (!item || typeof item !== 'object') return false;
    const candle = item as Record<string, unknown>;
    return typeof candle.time === 'number' && Number.isFinite(candle.time) &&
      typeof candle.open === 'number' && Number.isFinite(candle.open) &&
      typeof candle.high === 'number' && Number.isFinite(candle.high) &&
      typeof candle.low === 'number' && Number.isFinite(candle.low) &&
      typeof candle.close === 'number' && Number.isFinite(candle.close) &&
      candle.time + timeframeSeconds[timeframe] <= now;
  }).sort((a, b) => a.time - b.time);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = (url.searchParams.get('market') || 'crypto').toLowerCase();
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  if (!allowedMarkets.has(market) || !symbol || symbol.length > 30) {
    return NextResponse.json({ error: 'Choose a supported market and symbol.' }, { status: 400 });
  }
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\\/$/, '');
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
      const candles = onlyClosedCandles(Array.isArray(data.candles) ? data.candles : [], timeframe);
      if (!response.ok || candles.length < 35) {
        throw new Error(timeframe + ': ' + (data.error || 'not enough completed candles'));
      }
      return [timeframe, candles] as const;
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
    return NextResponse.json({
      ...data, market,
      data_policy: 'Only completed candles are sent to the multi-timeframe analyst.',
      data_sources: timeframes.map(tf => ({ timeframe: tf, source: 'configured market chart provider', completed_candles: candles_by_timeframe[tf].length })),
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to load all timeframe candles.' }, { status: 502 });
  }
}
