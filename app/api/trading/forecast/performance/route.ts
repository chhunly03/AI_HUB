import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedTimeframes = ['1s','1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'];
const allowedMarkets = ['crypto','stocks','forex','commodities','indices','etfs'];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') || 'crypto';
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '5m';
  if (!symbol || symbol.length > 30 || !allowedTimeframes.includes(timeframe) || !allowedMarkets.includes(market)) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and timeframe.' }, { status: 400 });
  }

  const configuredBase = process.env.FUTURE_ZONES_AI_URL?.trim() || '';
  const base = configuredBase.endsWith('/') ? configuredBase.slice(0, -1) : configuredBase;
  if (!base) return NextResponse.json({ error: 'Predictive engine is not configured.' }, { status: 503 });

  try {
    const chartUrl = new URL('/api/trading/chart', url.origin);
    chartUrl.searchParams.set('market', market);
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '1000');
    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const chart = await chartResponse.json().catch(() => ({}));
    if (!chartResponse.ok || !Array.isArray(chart.candles) || chart.candles.length === 0) {
      return NextResponse.json({ error: chart.error || 'Could not retrieve verified market candles.' }, { status: 502 });
    }

    // Evaluation is deliberately separate from /v1/forecast: refreshing the
    // accuracy page must never create another prediction or duplicate ledger row.
    const evaluationResponse = await fetch(base + '/v1/forecast/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chart.candles }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    const evaluation = await evaluationResponse.json().catch(() => ({}));
    if (!evaluationResponse.ok) {
      return NextResponse.json({ error: evaluation.detail || 'Could not evaluate matured forecasts.' }, { status: evaluationResponse.status });
    }

    const performanceResponse = await fetch(base + '/v1/forecast/performance?' + new URLSearchParams({ symbol, timeframe }), {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    const performance = await performanceResponse.json().catch(() => ({}));
    if (!performanceResponse.ok) {
      return NextResponse.json({ error: performance.detail || 'Could not load forecast performance.' }, { status: performanceResponse.status });
    }
    return NextResponse.json({
      ...performance,
      newly_evaluated: Number(evaluation.evaluated || 0),
      candle_source: chart.source || 'Configured market data provider',
      candle_count: chart.candles.length,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Forecast performance service unavailable.' }, { status: 502 });
  }
}
