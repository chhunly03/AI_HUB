import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const supported = ['5m', '15m', '1h', '4h', '1d'];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') || 'crypto';
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '1h';
  if (!symbol || symbol.length > 30 ||
      !['crypto', 'stocks', 'forex', 'commodities', 'indices', 'etfs'].includes(market) ||
      !supported.includes(timeframe)) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and timeframe.' }, { status: 400 });
  }

  const service = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!service) return NextResponse.json({ error: 'AI Analyst service is not configured.' }, { status: 503 });

  try {
    const chartUrl = new URL('/api/trading/chart', url.origin);
    chartUrl.searchParams.set('market', market);
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '1000');
    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const chart = await chartResponse.json().catch(() => ({}));
    if (!chartResponse.ok || !Array.isArray(chart.candles)) {
      return NextResponse.json({ error: chart.error || 'Could not retrieve candles to mature forecasts.' }, { status: 502 });
    }

    const evaluatedResponse = await fetch(service + '/v1/analyst/forecasts/evaluate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chart.candles }),
      cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    const evaluated = await evaluatedResponse.json().catch(() => ({}));
    if (!evaluatedResponse.ok) {
      return NextResponse.json({ error: evaluated.detail || 'Could not evaluate matured forecasts.' }, { status: 502 });
    }

    const performanceResponse = await fetch(
      service + '/v1/analyst/forecasts/performance?symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe),
      { cache: 'no-store', signal: AbortSignal.timeout(10000) },
    );
    const performance = await performanceResponse.json().catch(() => ({}));
    if (!performanceResponse.ok) {
      return NextResponse.json({ error: performance.detail || 'Could not load forecast performance.' }, { status: 502 });
    }
    return NextResponse.json({ ...performance, newly_evaluated: evaluated.evaluated || 0, candle_source: chart.source, candle_count: chart.candles.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Forecast performance service unavailable.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
