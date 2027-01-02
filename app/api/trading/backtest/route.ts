import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const supported = ['5m', '15m', '1h', '4h', '1d'];

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as {
    market?: string; symbol?: string; timeframe?: string;
    horizon_bars?: number; step_bars?: number;
  } | null;
  const market = body?.market || 'crypto';
  const symbol = typeof body?.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
  const timeframe = body?.timeframe || '1h';
  const horizonBars = Number(body?.horizon_bars ?? 12);
  const stepBars = Number(body?.step_bars ?? 5);

  if (!['crypto', 'stocks', 'forex', 'commodities', 'indices', 'etfs'].includes(market) ||
      !symbol || symbol.length > 30 || !supported.includes(timeframe) ||
      !Number.isInteger(horizonBars) || horizonBars < 1 || horizonBars > 100 ||
      !Number.isInteger(stepBars) || stepBars < 1 || stepBars > 50) {
    return NextResponse.json({ error: 'Choose a valid market, symbol, timeframe and replay settings.' }, { status: 400 });
  }

  const service = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!service) return NextResponse.json({ error: 'AI Analyst service is not configured.' }, { status: 503 });

  try {
    const chartUrl = new URL('/api/trading/chart', request.url);
    chartUrl.searchParams.set('market', market);
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '1000');
    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const chart = await chartResponse.json().catch(() => ({}));
    if (!chartResponse.ok || !Array.isArray(chart.candles)) {
      return NextResponse.json({ error: chart.error || 'Could not load historical market candles.' }, { status: 502 });
    }

    const response = await fetch(service + '/v1/analyst/backtest/multi-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol, timeframe, candles: chart.candles,
        horizon_bars: horizonBars, step_bars: stepBars, min_history: 60,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(90000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json({ error: result.detail || 'Historical replay failed.' }, { status: response.status >= 500 ? 502 : response.status });
    }
    return NextResponse.json({ ...result, market, candle_source: chart.source });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Historical replay service unavailable.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
