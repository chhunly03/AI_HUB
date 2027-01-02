import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Market = 'crypto' | 'stocks' | 'forex' | 'commodities' | 'indices' | 'etfs';
type Timeframe = '5m' | '15m' | '1h' | '4h' | '1d';
const timeframes: Timeframe[] = ['5m', '15m', '1h', '4h', '1d'];

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { market?: Market; symbol?: string; timeframe?: Timeframe } | null;
  const market = body?.market;
  const symbol = typeof body?.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
  const timeframe = body?.timeframe;
  if (!body || !['crypto', 'stocks', 'forex', 'commodities', 'indices', 'etfs'].includes(market || '') ||
      !symbol || symbol.length > 30 || !timeframes.includes(timeframe as Timeframe)) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and supported AI timeframe (5m, 15m, 1h, 4h or 1d).' }, { status: 400 });
  }

  const service = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!service) {
    return NextResponse.json({ error: 'AI Analyst service is not configured. Set FUTURE_ZONES_AI_URL for the FastAPI service.' }, { status: 503 });
  }

  try {
    const feeds = await Promise.all(timeframes.map(async (tf) => {
      const chartUrl = new URL('/api/trading/chart', request.url);
      chartUrl.searchParams.set('market', market!);
      chartUrl.searchParams.set('symbol', symbol);
      chartUrl.searchParams.set('timeframe', tf);
      // Fetch enough lower-timeframe history to reach the latest shared completed daily candle.
      // 500 x 5m bars provide roughly 41 hours, avoiding false alignment failures.
      chartUrl.searchParams.set('limit', '500');
      const response = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(9000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(data.candles)) {
        throw new Error(data.error || 'Could not load ' + tf + ' market candles.');
      }
      return [tf, data.candles] as const;
    }));

    const candles_by_timeframe = Object.fromEntries(feeds);
    const response = await fetch(service + '/v1/analyst/multi-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles_by_timeframe }),
      cache: 'no-store',
      signal: AbortSignal.timeout(18000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof result.detail === 'string' ? result.detail : 'AI Analyst rejected the market data.';
      return NextResponse.json({ error: detail, serviceConfigured: true }, { status: response.status >= 500 ? 502 : response.status });
    }
    return NextResponse.json({ ...result, market, candle_sources: feeds.map(([tf]) => tf) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'AI Analyst could not complete this analysis.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
