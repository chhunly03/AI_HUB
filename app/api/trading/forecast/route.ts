import { NextResponse } from 'next/server';
import { notifyDeveloperError } from '@/lib/developer-error-alert';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') || 'crypto';
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '1h';
  if (!symbol || symbol.length > 30 || !['crypto','forex','commodities','stocks','indices','etfs'].includes(market) ||
      !['1s','1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'].includes(timeframe)) {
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
    // Forecast the exact candle series returned by the selected provider. The
    // source is included in the response so users can distinguish Binance from
    // a fallback feed; do not suppress valid non-Binance OHLCV history.
    const response = await fetch(base + '/v1/forecast', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chartData.candles }),
      cache: 'no-store', signal: AbortSignal.timeout(55000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status >= 500) await notifyDeveloperError({ error: data.detail || data.error || 'Forecast engine returned a server error.', source: 'Forecast engine upstream', request, status: response.status, context: { market, symbol, timeframe } });
      return NextResponse.json({ error: data.detail || data.error || 'Forecast engine failed.' }, { status: response.status });
    }
    
    // Preserve only confidence values actually returned by the forecasting service.
    // Never invent a confidence score or imply certainty when the model omitted it.
    const suppliedConfidence = data.confidence ?? data.certainty;
    const verifiedData = {
      ...data,
      ...(data.prediction === undefined && data.forecast !== undefined ? { prediction: data.forecast } : {}),
      ...(data.prediction === undefined && data.forecast === undefined && data.price !== undefined ? { prediction: data.price } : {}),
      ...(typeof suppliedConfidence === 'number' && Number.isFinite(suppliedConfidence)
        ? { confidence: suppliedConfidence }
        : {}),
      candle_source: chartData.source,
      candle_count: chartData.candles.length,
      chart_as_of: chartData.asOf
    };

    return NextResponse.json(verifiedData);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Predictive engine unavailable.';
    await notifyDeveloperError({ error, source: 'Trading forecast API', request, status: 502, context: { market, symbol, timeframe } });
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  try {
    const body = await request.json().catch(() => ({}));
    const messageText = typeof body.message === 'string' ? body.message : (typeof body.prompt === 'string' ? body.prompt : 'trading graph');
    
    const market = body.market || 'crypto';
    const symbol = (body.symbol || 'BTCUSDT').trim().toUpperCase();
    const timeframe = body.timeframe || '1h';

    const chartUrl = new URL('/api/trading/chart', url.origin);
    chartUrl.searchParams.set('market', market);
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '100');

    let timestamps: string[] = [];
    let values: number[] = [];

    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (chartResponse && chartResponse.ok) {
      const chartData = await chartResponse.json();
      if (Array.isArray(chartData.candles) && chartData.candles.length > 0) {
        for (const c of chartData.candles) {
          const t = c.time || c.timestamp || c[0];
          const closeVal = c.close ?? c[4];
          if (t && closeVal !== undefined) {
            timestamps.push(typeof t === 'number' ? new Date(t * 1000).toISOString() : String(t));
            values.push(Number(closeVal));
          }
        }
      }
    }

    if (timestamps.length === 0) {
      return NextResponse.json({
        error: 'Verified market candles are unavailable for this symbol and timeframe. No chart was generated.',
        code: 'MARKET_DATA_UNAVAILABLE',
        symbol,
        timeframe,
        market
      }, { status: 503 });
    }

    return NextResponse.json({
      reply: `Here is the verified trading graph for ${symbol} (${timeframe}):`,
      type: 'forecast',
      timestamps,
      values,
      symbol,
      timeframe,
      market,
      message: messageText
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Trading graph engine unavailable.';
    await notifyDeveloperError({ error, source: 'Trading graph API', request, status: 502 });
    return NextResponse.json({ error: message }, { status: 502 });
  }
}