import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') || 'crypto';
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '5m';
  if (!symbol || symbol.length > 30 || !['crypto','forex','commodities','stocks','indices','etfs'].includes(market) ||
      !['1m','5m','15m','30m','1h','4h','1d','1w'].includes(timeframe)) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and timeframe.' }, { status: 400 });
  }
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) return NextResponse.json({ error: 'Predictive engine is not configured. Set FUTURE_ZONES_AI_URL.' }, { status: 503 });
  try {
    const chartUrl = new URL('/api/trading/chart', url.origin);
    chartUrl.searchParams.set('market', market);
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '1000');
    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const chartData = await chartResponse.json();
    if (!chartResponse.ok || !Array.isArray(chartData.candles)) {
      return NextResponse.json({ error: chartData.error || 'Could not retrieve historical OHLCV candles.' }, { status: 502 });
    }
    if (chartData.candles.length < 350) return NextResponse.json({ status: 'INSUFFICIENT_DATA', symbol, timeframe, candle_source: chartData.source, candle_count: chartData.candles.length, message: 'At least 350 verified candles are required. No forecast was generated.' });
    if (market === 'crypto' && !String(chartData.source || '').startsWith('Binance')) return NextResponse.json({ status: 'SOURCE_FALLBACK', symbol, timeframe, candle_source: chartData.source, candle_count: chartData.candles.length, message: 'Binance historical candles are unavailable. Forecast withheld to avoid mixing exchanges.' });
    const response = await fetch(base + '/v1/forecast', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chartData.candles }),
      cache: 'no-store', signal: AbortSignal.timeout(55000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: data.detail || data.error || 'Forecast engine failed.' }, { status: response.status });
    return NextResponse.json({ ...data, candle_source: chartData.source, candle_count: chartData.candles.length, chart_as_of: chartData.asOf });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Predictive engine unavailable.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
