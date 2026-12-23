import { NextResponse } from 'next/server';
import { saveGenerationForCurrentUser } from '@/lib/server-auth';
import { refundCredit, reserveCreditForCurrentUser, type CreditReservation } from '@/lib/server-credits';

export const runtime = 'nodejs';

type Candle = { time: string; open: number; high: number; low: number; close: number; volume: number };
type Market = 'crypto' | 'stocks' | 'forex';

function ema(values: number[], period: number) {
  if (values.length < period) return null;
  const multiplier = 2 / (period + 1);
  let result = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  for (const value of values.slice(period)) result = (value - result) * multiplier + result;
  return result;
}
function rsi(values: number[], period = 14) {
  if (values.length <= period) return null;
  let gains = 0; let losses = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    if (change >= 0) gains += change; else losses -= change;
  }
  let averageGain = gains / period; let averageLoss = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  if (averageLoss === 0) return 100;
  return 100 - 100 / (1 + averageGain / averageLoss);
}
function calculateIndicators(candles: Candle[]) {
  const closes = candles.map(item => item.close);
  const latest = candles[candles.length - 1];
  const previous = candles[candles.length - 2];
  const fast = ema(closes, 12); const slow = ema(closes, 26);
  const macd = fast !== null && slow !== null ? fast - slow : null;
  const trueRanges = candles.slice(1).map((candle, index) => Math.max(
    candle.high - candle.low,
    Math.abs(candle.high - candles[index].close),
    Math.abs(candle.low - candles[index].close)
  ));
  const atr = trueRanges.length >= 14 ? trueRanges.slice(-14).reduce((sum, value) => sum + value, 0) / 14 : null;
  return {
    lastPrice: latest.close,
    previousClose: previous?.close ?? null,
    changePercent: previous?.close ? ((latest.close - previous.close) / previous.close) * 100 : null,
    ema20: ema(closes, 20),
    ema50: ema(closes, 50),
    rsi14: rsi(closes),
    macd,
    
    atr14: atr,
    recentHigh: Math.max(...candles.slice(-20).map(item => item.high)),
    recentLow: Math.min(...candles.slice(-20).map(item => item.low)),
    volume: latest.volume,
    candleCount: candles.length
  };
}

async function fetchCandles(market: Market, symbol: string, timeframe: string): Promise<{ candles: Candle[]; source: string; currency: string }> {
  if (market === 'crypto') {
    const pair = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]{5,20}$/.test(pair) || !pair.endsWith('USDT')) throw new Error('For crypto, use a Binance USDT pair such as BTCUSDT or ETHUSDT.');
    const interval = ({ '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' } as Record<string, string>)[timeframe] || '1h';
    const response = await fetch(`https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${interval}&limit=100`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const rows = await response.json();
    if (!response.ok || !Array.isArray(rows)) throw new Error(rows?.msg || 'Could not load crypto market data from Binance.');
    const candles = rows.map((row: any[]) => ({ time: new Date(Number(row[0])).toISOString(), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) }));
    return { candles, source: 'Binance public market data', currency: 'USDT' };
  }

  const key = process.env.TWELVEDATA_API_KEY;
  if (!key) throw new Error('Stocks and forex live data need the TWELVEDATA_API_KEY environment variable. Crypto data works without an extra market-data key.');
  const interval = ({ '15m': '15min', '1h': '1h', '4h': '4h', '1d': '1day' } as Record<string, string>)[timeframe] || '1h';
  const normalized = market === 'forex' ? symbol.toUpperCase().replace(/\s/g, '') : symbol.toUpperCase().trim();
  const endpoint = new URL('https://api.twelvedata.com/time_series');
  endpoint.searchParams.set('symbol', normalized);
  endpoint.searchParams.set('interval', interval);
  endpoint.searchParams.set('outputsize', '100');
  endpoint.searchParams.set('apikey', key);
  const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
  const data = await response.json();
  if (!response.ok || !Array.isArray(data?.values)) throw new Error(data?.message || 'Could not load market data. Check the symbol and Twelve Data API quota.');
  const candles = data.values.slice().reverse().map((row: any) => ({ time: row.datetime, open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume || 0) })).filter((row: Candle) => [row.open, row.high, row.low, row.close].every(Number.isFinite));
  return { candles, source: 'Twelve Data', currency: market === 'forex' ? 'quote currency' : 'USD (provider quote)' };
}

const systemInstruction = `You are SparkTools AI Trading Analyst, an educational and explainable market-analysis assistant. Analyze only the supplied market data; do not invent live prices, news, order-book data, funding rates, or indicators that were not supplied. Clearly distinguish observed data from interpretation. Discuss trend, momentum, volatility, nearby support/resistance, bullish and bearish scenarios, and what would invalidate each scenario when relevant. Explain RSI, EMA and MACD in plain language. Do not promise returns, claim certainty, or present a confidence percentage as a probability unless statistically calibrated data is supplied. Never tell the user to use high leverage. If discussing a possible setup, frame it as an educational scenario, mention stop/invalidation and risk/reward considerations, and remind the user that losses are possible. Do not execute trades or request broker credentials. End with a concise risk note.`;

export async function POST(request: Request) {
  let reservation: CreditReservation | null = null;
  try {
    const body = await request.json().catch(() => null) as { market?: Market; symbol?: string; timeframe?: string; question?: string } | null;
    const market = body?.market as Market;
    const symbol = typeof body?.symbol === 'string' ? body.symbol.trim() : '';
    const timeframe = body?.timeframe || '1h';
    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    if (!body || !['crypto', 'stocks', 'forex'].includes(market || '') || !symbol || !question) {
      return NextResponse.json({ error: 'Choose a market, enter a symbol and ask a question.' }, { status: 400 });
    }
    if (symbol.length > 24 || question.length > 4000 || !['15m', '1h', '4h', '1d'].includes(timeframe)) {
      return NextResponse.json({ error: 'Check the symbol, question length and timeframe.' }, { status: 400 });
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'AI analysis is not configured yet. The administrator must add GEMINI_API_KEY.' }, { status: 503 });

    let marketData: { candles: Candle[]; source: string; currency: string };
    try {
      marketData = await fetchCandles(market, symbol, timeframe);
    } catch (marketError) {
      const message = marketError instanceof Error ? marketError.message : 'Could not load market data.';
      return NextResponse.json({ error: message }, { status: 422 });
    }
    if (marketData.candles.length < 30) return NextResponse.json({ error: 'Not enough candle data to calculate the selected indicators.' }, { status: 422 });
    const indicators = calculateIndicators(marketData.candles);
    try {
      reservation = await reserveCreditForCurrentUser();
    } catch (creditError) {
      const issue = creditError instanceof Error ? creditError.message : 'Could not reserve an AI credit.';
      const remaining = (creditError as Error & { creditsRemaining?: number }).creditsRemaining;
      const status = (creditError as Error & { code?: string }).code === 'insufficient_credits' ? 402 : 503;
      return NextResponse.json({ error: issue, creditsRemaining: remaining }, { status });
    }

    const marketContext = {
      assetClass: market, symbol: symbol.toUpperCase(), timeframe,
      dataSource: marketData.source, currency: marketData.currency,
      latestCandle: marketData.candles[marketData.candles.length - 1],
      indicators,
      recentCandles: marketData.candles.slice(-12)
    };
    const input = `User question: ${question}\n\nMarket data (latest available; not necessarily tick-by-tick real time):\n${JSON.stringify(marketContext, null, 2)}`;
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ model, input, system_instruction: systemInstruction, generation_config: { max_output_tokens: 1800 }, store: false }),
      cache: 'no-store', signal: AbortSignal.timeout(45000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      await refundCredit(reservation); reservation = null;
      return NextResponse.json({ error: data?.error?.message || 'The AI market analyst is temporarily unavailable.' }, { status: response.status >= 500 ? 503 : response.status });
    }
    let answer = typeof data?.output_text === 'string' ? data.output_text.trim() : '';
    if (!answer) {
      answer = (data?.steps || []).filter((step: any) => step?.type === 'model_output').flatMap((step: any) => step.content || []).filter((item: any) => item?.type === 'text').map((item: any) => item.text).join('\n').trim();
    }
    if (!answer) {
      await refundCredit(reservation); reservation = null;
      return NextResponse.json({ error: 'The AI returned an empty analysis. Please try again.' }, { status: 502 });
    }
    await saveGenerationForCurrentUser('trading-analysis', input, answer);
    return NextResponse.json({ answer, marketData: { symbol: symbol.toUpperCase(), market, timeframe, source: marketData.source, indicators }, credits: reservation ? { remaining: reservation.creditsRemaining, plan: reservation.plan } : null });
  } catch (error) {
    await refundCredit(reservation);
    const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
    console.error('Trading analysis error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
