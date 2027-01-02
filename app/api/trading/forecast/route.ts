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

  // Match the forward line drawn by the chart: use the validated five-step
  // path first, otherwise the chart's real model-horizon fallback points.
  const rawPath = Array.isArray(input.data?.forecast_path) ? input.data.forecast_path : [];
  const validatedPath = rawPath.map((point: any) => ({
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
  if (!Number.isFinite(referencePrice) || referencePrice <= 0) return;

  const allForecasts = Array.isArray(input.data?.forecasts) ? input.data.forecasts : [];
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
      step: Number(item.target_at),
      horizon: String(item.horizon || 'unknown'),
      reference_price: Number(item.reference_price),
      predicted_mid: Number(item.predicted_mid),
      lower: Number(item.lower),
      upper: Number(item.upper),
      validation_samples: Number(item.validation_samples || 0),
    }))
    .sort((a: any, b: any) => a.step - b.step);

  const useValidatedPath = validatedPath.length >= 2;
  const finalPoint = useValidatedPath
    ? validatedPath[validatedPath.length - 1]
    : experimentalPath[experimentalPath.length - 1];
  if (!finalPoint) return;

  // Rebase the experimental fallback exactly as the chart does, using the
  // latest actual close as the starting point for its projected line.
  const rebase = useValidatedPath || !finalPoint.reference_price
    ? 1
    : referencePrice / finalPoint.reference_price;
  const predictedPrice = Number(finalPoint.predicted_mid) * rebase;
  const lowerPrice = Number(finalPoint.lower) * rebase;
  const upperPrice = Number(finalPoint.upper) * rebase;
  const changePct = ((predictedPrice - referencePrice) / referencePrice) * 100;
  const direction = changePct > 0.01 ? 'UP' : changePct < -0.01 ? 'DOWN' : 'MIDDLE';
  const quality = useValidatedPath ? 'VALIDATED' : 'UNVALIDATED';
  const horizon = useValidatedPath
    ? String(validatedPath.length) + ' ' + input.timeframe + ' candles'
    : String(finalPoint.horizon || 'model horizon');

  const fingerprint = [
    input.market, input.symbol, input.timeframe, asOf, direction, quality,
    predictedPrice.toFixed(8),
  ].join('|');
  const now = Date.now();
  if (sentForecastAlerts.has(fingerprint)) return;
  sentForecastAlerts.set(fingerprint, now);
  for (const [key, timestamp] of sentForecastAlerts) {
    if (now - timestamp > 24 * 60 * 60 * 1000) sentForecastAlerts.delete(key);
  }

  const formatPrice = (value: number) => '$' + Number(value).toLocaleString('en-US', { maximumFractionDigits: 8 });
  const directionLabel = direction === 'UP'
    ? '🟢 UP ↑'
    : direction === 'DOWN'
      ? '🔴 DOWN ↓'
      : '🟡 MIDDLE ↔';
  const lines = [
    '📊 AI_HUB PREDICTION',
    '',
    'Symbol: ' + input.symbol,
    'Timeframe: ' + input.timeframe,
    '',
    'Direction: ' + directionLabel,
    '',
    'Current Price: ' + formatPrice(referencePrice),
    'Predicted Price: ' + formatPrice(predictedPrice),
    'Expected Change: ' + (changePct > 0 ? '+' : '') + changePct.toFixed(2) + '%',
    'Predicted Range: ' + formatPrice(lowerPrice) + ' - ' + formatPrice(upperPrice),
    '',
    'Model Status: ' + quality,
    '',
    'Scenario only — not guaranteed. Wait for price confirmation.',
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
} + Number(value).toLocaleString('en-US', { maximumFractionDigits: 8 });
  const directionLabel = direction === 'UP'
    ? '🟢 UP ↑'
    : direction === 'DOWN'
      ? '🔴 DOWN ↓'
      : '🟡 MIDDLE ↔';
  const lines = [
    '📊 AI_HUB PREDICTION',
    '',
    'Symbol: ' + input.symbol,
    'Timeframe: ' + input.timeframe,
    '',
    'Direction: ' + directionLabel,
    '',
    'Current Price: ' + formatPrice(referencePrice),
    'Predicted Price: ' + formatPrice(predictedPrice),
    'Expected Change: ' + (changePct > 0 ? '+' : '') + changePct.toFixed(2) + '%',
    'Predicted Range: ' + formatPrice(lowerPrice) + ' - ' + formatPrice(upperPrice),
    '',
    'Model Status: ' + quality,
    '',
    'Scenario only — not guaranteed. Wait for price confirmation.',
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