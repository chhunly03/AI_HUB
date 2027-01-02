import { NextResponse } from 'next/server';
import { notifyDeveloperError } from '@/lib/developer-error-alert';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Send one Telegram notification per newly completed source candle and selected
// timeframe. The in-memory guard prevents repeated browser polling from spamming.
const sentForecastAlerts = new Map<string, number>();

async function sendForecastTelegramAlert(input: {
  market: string;
  symbol: string;
  timeframe: string;
  data: any;
}): Promise<void> {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;

  const asOf = Number(input.data?.data_as_of);
  if (!Number.isFinite(asOf) || asOf <= 0) return;

  // Read the same independently validated forward path that the chart draws.
  const rawPath = Array.isArray(input.data?.forecast_path) ? input.data.forecast_path : [];
  const path = rawPath.map((point: any) => ({
    step: Number(point?.step),
    predicted_mid: Number(point?.predicted_mid),
    lower: Number(point?.lower),
    upper: Number(point?.upper),
    validation_samples: Number(point?.validation_samples),
  })).filter((point: any) =>
    Number.isFinite(point.step) && Number.isFinite(point.predicted_mid) &&
    Number.isFinite(point.lower) && Number.isFinite(point.upper) &&
    point.lower > 0 && point.lower <= point.predicted_mid &&
    point.predicted_mid <= point.upper && point.validation_samples >= 30
  ).sort((a: any, b: any) => a.step - b.step);

  const referencePrice = Number(input.data?.reference_price);
  const finalPoint = path[path.length - 1];
  const pathBias = finalPoint && Number.isFinite(referencePrice) && referencePrice > 0
    ? finalPoint.predicted_mid > referencePrice ? 'bullish'
      : finalPoint.predicted_mid < referencePrice ? 'bearish' : 'neutral'
    : 'neutral';
  const pathScenario = path.length >= 2 && pathBias !== 'neutral'
    ? { bias: pathBias, reference_price: referencePrice, finalPoint, steps: path.length }
    : null;

  const allForecasts = Array.isArray(input.data?.forecasts) ? input.data.forecasts : [];
  const ready = allForecasts.filter((item: any) =>
    item?.status === 'READY' &&
    (item?.bias === 'bullish' || item?.bias === 'bearish') &&
    Number.isFinite(Number(item?.reference_price)) &&
    Number.isFinite(Number(item?.predicted_mid)) &&
    Number.isFinite(Number(item?.lower)) &&
    Number.isFinite(Number(item?.upper)) &&
    Number(item.lower) > 0 &&
    Number(item.lower) <= Number(item.predicted_mid) &&
    Number(item.predicted_mid) <= Number(item.upper) &&
    Number(item?.validation_samples) >= 30 &&
    Number(item?.directional_hit_rate) >= 0.5
  );

  // The chart deliberately draws a yellow experimental path from real model
  // horizon outputs when the five-step validated path is unavailable. Mirror
  // that exact fallback here so Telegram does not stay silent while the user
  // can see a projected line. These alerts are explicitly marked UNVALIDATED.
  const experimentalPath = allForecasts
    .filter((item: any) =>
      item?.status === 'INSUFFICIENT_EDGE' &&
      Number.isFinite(Number(item?.target_at)) &&
      Number.isFinite(Number(item?.reference_price)) &&
      Number(item.reference_price) > 0 &&
      Number.isFinite(Number(item?.predicted_mid)) &&
      Number.isFinite(Number(item?.lower)) &&
      Number.isFinite(Number(item?.upper)) &&
      Number(item.lower) > 0 &&
      Number(item.lower) <= Number(item.predicted_mid) &&
      Number(item.predicted_mid) <= Number(item.upper)
    )
    .map((item: any) => ({
      horizon: String(item.horizon || 'unknown'),
      target_at: Number(item.target_at),
      reference_price: Number(item.reference_price),
      predicted_mid: Number(item.predicted_mid),
      lower: Number(item.lower),
      upper: Number(item.upper),
      validation_samples: Number(item.validation_samples || 0),
    }))
    .sort((a: any, b: any) => a.target_at - b.target_at);

  const experimentalLast = experimentalPath[experimentalPath.length - 1];
  const experimentalBias = experimentalLast && Number.isFinite(referencePrice) && referencePrice > 0
    ? experimentalLast.predicted_mid * (referencePrice / experimentalLast.reference_price) > referencePrice
      ? 'bullish'
      : experimentalLast.predicted_mid * (referencePrice / experimentalLast.reference_price) < referencePrice
        ? 'bearish' : 'neutral'
    : 'neutral';
  const experimentalScenario = !pathScenario && experimentalPath.length > 0 && experimentalBias !== 'neutral'
    ? { bias: experimentalBias, point: experimentalLast, steps: experimentalPath.length }
    : null;

  if (!ready.length && !pathScenario && !experimentalScenario) return;

  const directionKey = [
    ...ready.map((item: any) => item.horizon + ':' + item.bias),
    ...(pathScenario ? ['chart-path:' + pathScenario.bias + ':' + pathScenario.steps] : []),
    ...(experimentalScenario ? ['experimental-chart-path:' + experimentalScenario.bias + ':' + experimentalScenario.steps] : []),
  ].sort().join(',');
  const fingerprint = [input.market, input.symbol, input.timeframe, asOf, directionKey].join('|');
  const now = Date.now();
  if (sentForecastAlerts.has(fingerprint)) return;
  sentForecastAlerts.set(fingerprint, now);
  for (const [key, timestamp] of sentForecastAlerts) {
    if (now - timestamp > 24 * 60 * 60 * 1000) sentForecastAlerts.delete(key);
  }

  const formatPrice = (value: number) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 8 });
  const lines = [
    '🔔 AI_HUB FUTURE PRICE SCENARIO',
    'Market: ' + input.market.toUpperCase(),
    'Symbol: ' + input.symbol,
    'Selected chart timeframe: ' + input.timeframe,
    'Source candle: ' + new Date(asOf * 1000).toISOString(),
    '',
    ...(pathScenario ? [[
      (pathScenario.bias === 'bullish' ? '📈 UP' : '📉 DOWN') + ' · chart projection',
      'Reference: ' + formatPrice(pathScenario.reference_price),
      'Projected midpoint: ' + formatPrice(pathScenario.finalPoint.predicted_mid),
      'Projected range: ' + formatPrice(pathScenario.finalPoint.lower) + ' – ' + formatPrice(pathScenario.finalPoint.upper),
      'Projection length: ' + pathScenario.steps + ' selected-timeframe candles',
      'Validation samples: ' + pathScenario.finalPoint.validation_samples,
    ].join('\\n')] : []),
    ...(experimentalScenario ? [[
      (experimentalScenario.bias === 'bullish' ? '📈 UP' : '📉 DOWN') + ' · chart projection · UNVALIDATED',
      'Reference: ' + formatPrice(referencePrice),
      'Projected midpoint: ' + formatPrice(experimentalScenario.point.predicted_mid * (referencePrice / experimentalScenario.point.reference_price)),
      'Projected range: ' + formatPrice(experimentalScenario.point.lower * (referencePrice / experimentalScenario.point.reference_price)) + ' – ' + formatPrice(experimentalScenario.point.upper * (referencePrice / experimentalScenario.point.reference_price)),
      'Projection horizon: ' + experimentalScenario.point.horizon,
      'Validation samples: ' + experimentalScenario.point.validation_samples,
      'This is the chart fallback path, but it did not pass the model validation gate.',
    ].join('\\n')] : []),
    ...ready.map((item: any) => [
      (item.bias === 'bullish' ? '📈 UP' : '📉 DOWN') + ' · ' + item.horizon + ' horizon',
      'Reference: ' + formatPrice(Number(item.reference_price)),
      'Model midpoint: ' + formatPrice(Number(item.predicted_mid)),
      'Scenario range: ' + formatPrice(Number(item.lower)) + ' – ' + formatPrice(Number(item.upper)),
      'Historical directional hit rate: ' + (Number(item.directional_hit_rate) * 100).toFixed(1) + '%',
      'Validation samples: ' + Number(item.validation_samples),
    ].join('\\n')),
    '',
    '⚠️ Forecast scenario only — not a certainty or a trade instruction. Price can move the opposite way. Confirm with live market structure and manage risk.',
  ];
  try {
    const response = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: lines.join('\n'), disable_web_page_preview: true }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      sentForecastAlerts.delete(fingerprint);
      console.error('[forecast-telegram] Telegram delivery failed:', response.status);
    }
  } catch (error) {
    sentForecastAlerts.delete(fingerprint);
    console.error('[forecast-telegram] Telegram delivery failed:', error instanceof Error ? error.message : String(error));
  }
}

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

    // The page polls this endpoint using its currently selected timeframe.
    // Notify only when the model has a validated directional edge.
    await sendForecastTelegramAlert({ market, symbol, timeframe, data: { ...verifiedData, reference_price: chartData.candles[chartData.candles.length - 1]?.close } });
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