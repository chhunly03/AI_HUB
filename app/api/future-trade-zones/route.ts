import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedMarkets = new Set(['gold', 'forex', 'crypto', 'oil']);
const allowedTimeframes = new Set(['5m', '15m', '1h', '4h', '1d']);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = (url.searchParams.get('market') || 'crypto').toLowerCase();
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = (url.searchParams.get('timeframe') || '1h').toLowerCase();

  if (!allowedMarkets.has(market) || !symbol || symbol.length > 30 || !allowedTimeframes.has(timeframe)) {
    return NextResponse.json({ error: 'Choose Gold, Forex, Crypto or Oil with a valid symbol and timeframe.' }, { status: 400 });
  }

  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) {
    return NextResponse.json({
      error: 'Future Trade Zone AI service is not configured. Set FUTURE_ZONES_AI_URL to the internal FastAPI service URL.',
      serviceConfigured: false,
      diagnostics: { service: 'not_configured', marketData: 'not_checked', nextStep: 'Configure FUTURE_ZONES_AI_URL and restart the Next.js server.' },
    }, { status: 503 });
  }

  const chartTimeframe = timeframe;
  const origin = url.origin;
  const chartUrl = new URL('/api/trading/chart', origin);
  chartUrl.searchParams.set('market', market === 'gold' || market === 'oil' ? 'commodities' : market);
  chartUrl.searchParams.set('symbol', symbol);
  chartUrl.searchParams.set('timeframe', chartTimeframe);

  try {
    const higherUrl = new URL('/api/trading/chart', origin);
    higherUrl.searchParams.set('market', market === 'gold' || market === 'oil' ? 'commodities' : market);
    higherUrl.searchParams.set('symbol', symbol);
    higherUrl.searchParams.set('timeframe', '1d');

    // Fetch requested and higher-timeframe candles concurrently. HTF data is optional.
    const [chartResponse, higherResponse] = await Promise.all([
      fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(10000) }),
      timeframe === '1d'
        ? Promise.resolve(null)
        : fetch(higherUrl, { cache: 'no-store', signal: AbortSignal.timeout(7000) }).catch(() => null),
    ]);
    const chartData = await chartResponse.json();
    if (!chartResponse.ok || !Array.isArray(chartData.candles) || chartData.candles.length === 0) {
      return NextResponse.json({
        error: chartData.error || 'Market candles are unavailable. Check the market chart endpoint first.',
        dependency: 'market-chart',
        diagnostics: { service: 'configured', marketData: 'unavailable', candleCount: Array.isArray(chartData.candles) ? chartData.candles.length : 0, nextStep: 'Check the market chart API response and data provider.' },
      }, { status: 502 });
    }

    let higherTimeframeCandles: unknown[] = [];
    if (higherResponse?.ok) {
      const higherData = await higherResponse.json().catch(() => null);
      if (Array.isArray(higherData?.candles)) higherTimeframeCandles = higherData.candles;
    }

    const analysisResponse = await fetch(base + '/v1/zones/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chartData.candles, higher_timeframe_candles: higherTimeframeCandles }),
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    const analysis = await analysisResponse.json();
    if (!analysisResponse.ok) return NextResponse.json({
      error: analysis.detail || 'AI zone analysis failed.',
      diagnostics: { service: 'unhealthy_or_rejected_request', marketData: 'received', candleCount: chartData.candles.length, nextStep: 'Check FastAPI logs and candle validation details.' },
    }, { status: 502 });
    return NextResponse.json({ ...analysis, market, data_source: chartData.source, data_as_of: analysis.data_as_of, serviceConfigured: true });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Could not connect to the zone analysis service.',
      diagnostics: { service: 'connection_failed', marketData: 'received_or_unknown', nextStep: 'Verify that the FastAPI container is running and reachable from Next.js.' },
    }, { status: 502 });
  }
}
