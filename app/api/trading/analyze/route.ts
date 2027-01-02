import { NextResponse } from 'next/server';
import { saveGenerationForCurrentUser } from '@/lib/server-auth';
import { generateTradingAnalysis } from '@/lib/ai-provider';
import { notifyDeveloperError } from '@/lib/developer-error-alert';

export const runtime = 'nodejs';

type Market = 'crypto' | 'stocks' | 'forex' | 'commodities' | 'indices' | 'etfs';
type ChatTurn = { role: 'user' | 'assistant'; content: string };
type Quote = { symbol: string; name?: string; price: number; currency: string; changePercent?: number; high?: number; low?: number; volume?: number; asOf?: string; source: string };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type Setup = { market: Market; symbol: string; timeframe: string; bias: 'long' | 'short' | 'wait'; entry: number | null; takeProfit: number | null; stopLoss: number | null; riskReward: number | null; rationale: string };
const timeframeSeconds: Record<string, number> = {
  '1s': 1, '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800,
  '1h': 3600, '2h': 7200, '4h': 14400, '6h': 21600, '8h': 28800,
  '12h': 43200, '1d': 86400, '3d': 259200, '1w': 604800, '1M': 2592000
};

const systemInstruction = `You are SparkTools AI's conversational global-market analyst. You can discuss crypto, equities from worldwide exchanges, forex, commodities, global indices and ETFs. This is a multi-turn conversation: use the prior conversation supplied in the input, answer follow-up questions in context, remember the user's stated thesis and correct misunderstandings politely.

A public market quote may be supplied with the latest request. Treat it as a snapshot, not a guaranteed real-time feed; state its source and timestamp where useful. If no quote is available, say so plainly. If candle data is unavailable, the setup bias must be wait. Never invent prices, candles, indicators, news, order-book data, support/resistance levels or technical readings. A quote alone does not provide enough information to infer a full technical setup. When candle and indicator data is supplied, analyze it directly: trend structure, EMA alignment, RSI, ATR, recent swing high/low, candle momentum and volume. Select long only when evidence is aligned bullish, short only when aligned bearish; otherwise choose wait. Do not manufacture confirmation. Clearly separate supplied facts, your interpretation, assumptions and unknowns. Apply the supplied trading-knowledge checklist where evidence exists: market structure, support/resistance, supply/demand, order blocks, fair value gaps, liquidity pools/sweeps, BOS, CHoCH, premium/discount, volatility and risk. These are interpretations from OHLCV, not proof of institutional orders or actual resting liquidity. Only describe a zone or SMC event when supplied completed candles establish it; otherwise say not confirmed. Start from newest completed candles, use higher-timeframe context only when supplied, and explain bullish and bearish alternatives with confirmation and invalidation.

Return ONLY valid JSON with this exact shape: {"answer":"complete readable conversational answer","flow":[{"stage":"Context","title":"Market context","detail":"Short explanation","signal":"neutral"},{"stage":"Trend","title":"Trend and momentum","detail":"Short explanation","signal":"caution"},{"stage":"Setup","title":"Scenarios","detail":"Short explanation","signal":"neutral"},{"stage":"Confirmation","title":"Confirmation","detail":"Short explanation","signal":"caution"},{"stage":"Risk","title":"Risk and invalidation","detail":"Short explanation","signal":"caution"}],"setup":{"bias":"long|short|wait","rationale":"brief evidence-based reason"}}. Include 4 to 6 flow steps in sequence. Signals must be bullish, bearish, neutral or caution. Use neutral/caution if data is insufficient. Do not present the flow as a trade signal.

Be helpful and conversational, not a rigid report every turn. Explain terms plainly. Include bullish and bearish possibilities when relevant, what evidence would confirm or invalidate each, and practical risk-management considerations. Do not promise returns, claim certainty, invent calibrated probabilities, encourage high leverage, execute trades or ask for broker credentials. This is educational information, not personalized financial advice. End with a brief risk reminder.`;

function yahooSymbol(market: Market, raw: string) {
  const symbol = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (market === 'forex') return symbol.includes('=X') ? symbol : symbol.replace('/', '') + '=X';
  if (market === 'commodities') {
    const aliases: Record<string, string> = { GOLD: 'GC=F', XAUUSD: 'GC=F', SILVER: 'SI=F', XAGUSD: 'SI=F', WTI: 'CL=F', OIL: 'CL=F', BRENT: 'BZ=F', NATGAS: 'NG=F' };
    return aliases[symbol] || symbol;
  }
  if (market === 'crypto') return symbol.includes('-') ? symbol : symbol.replace(/(USDT|USD)$/, '-USD');
  return symbol;
}

async function fetchQuote(market: Market, rawSymbol: string): Promise<Quote | null> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (market === 'crypto' && /^[A-Z0-9]{5,20}$/.test(symbol) && (symbol.endsWith('USDT') || symbol.endsWith('BTC') || symbol.endsWith('ETH'))) {
    try {
      const response = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=' + encodeURIComponent(symbol), { cache: 'no-store', signal: AbortSignal.timeout(6500) });
      if (response.ok) {
        const data = await response.json();
        return { symbol, price: Number(data.lastPrice), currency: symbol.endsWith('USDT') ? 'USDT' : symbol.slice(-3), changePercent: Number(data.priceChangePercent), high: Number(data.highPrice), low: Number(data.lowPrice), volume: Number(data.volume), asOf: new Date(Number(data.closeTime)).toISOString(), source: 'Binance 24h ticker' };
      }
    } catch { /* Try the general quote source below. */ }
  }
  try {
    const yahoo = yahooSymbol(market, symbol);
    const response = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(yahoo) + '?range=1d&interval=5m', {
      cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0 SparkToolsAI/1.0' }, signal: AbortSignal.timeout(6500)
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const result = payload?.chart?.result?.[0];
    const meta = result?.meta;
    const price = Number(meta?.regularMarketPrice);
    if (!Number.isFinite(price) || !meta) return null;
    const previous = Number(meta.chartPreviousClose ?? meta.previousClose);
    const changePercent = Number.isFinite(previous) && previous !== 0 ? ((price - previous) / previous) * 100 : undefined;
    return {
      symbol, name: meta.longName || meta.shortName, price,
      currency: meta.currency || 'quote currency',
      changePercent, high: Number(meta.regularMarketDayHigh) || undefined,
      low: Number(meta.regularMarketDayLow) || undefined,
      volume: Number(meta.regularMarketVolume) || undefined,
      asOf: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : undefined,
      source: 'Yahoo Finance chart snapshot'
    };
  } catch {
    return null;
  }
}

function cleanAssistantAnswer(input: string): string {
  let answer = input
    .replace(/^\s*\u0060{3}\s*(?:json|markdown|text)?\s*/i, '')
    .replace(/\s*\u0060{3}\s*$/i, '')
    .replace(/^\s*(?:json|response|answer)\s*[:\-]\s*/i, '')
    .trim();

  // Some providers put the complete structured response inside the answer field.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const parsed = JSON.parse(answer);
      if (parsed && typeof parsed.answer === 'string') {
        answer = parsed.answer.trim();
        continue;
      }
    } catch { /* Continue with conservative regex cleanup below. */ }

    const answerField = answer.match(/["']answer["']\s*:\s*("(?:\\.|[^"\\])*")/i);
    if (answerField?.[1]) {
      try {
        answer = JSON.parse(answerField[1]).trim();
        continue;
      } catch { /* Keep the original text if the JSON string is malformed. */ }
    }
    break;
  }

  return answer
    .replace(/^\s*\u0060{3}\s*(?:json|markdown|text)?\s*/i, '')
    .replace(/\s*\u0060{3}\s*$/i, '')
    .replace(/^\s*["']answer["']\s*:\s*/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseOutput(data: any) {
  let raw = typeof data?.output_text === 'string' ? data.output_text.trim() : '';
  if (!raw) raw = (data?.steps || []).filter((step: any) => step?.type === 'model_output')
    .flatMap((step: any) => step.content || []).filter((item: any) => item?.type === 'text')
    .map((item: any) => item.text).join('\n').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^\s*\u0060{3}(?:json)?\s*/i, '').replace(/\s*\u0060{3}\s*$/i, '').trim();
  const candidates = [cleaned];
  const firstObject = cleaned.indexOf('{'), lastObject = cleaned.lastIndexOf('}');
  if (firstObject >= 0 && lastObject > firstObject) candidates.push(cleaned.slice(firstObject, lastObject + 1));
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object') {
        if (typeof value.answer === 'string') {
          return { ...value, answer: cleanAssistantAnswer(value.answer) };
        }
        return value;
      }
    } catch { /* Try the next candidate. */ }
  }
  return { answer: cleanAssistantAnswer(cleaned), flow: [] };
}

const fallbackFlow = [
  { stage: 'Context', title: 'Market context', detail: 'Check the quote timestamp, trading session and recent price action.', signal: 'neutral' },
  { stage: 'Trend', title: 'Trend and momentum', detail: 'Confirm direction with verified candles and indicator values.', signal: 'caution' },
  { stage: 'Setup', title: 'Bullish and bearish scenarios', detail: 'Compare both scenarios; a quote alone does not confirm a setup.', signal: 'neutral' },
  { stage: 'Confirmation', title: 'Wait for confirmation', detail: 'Define the evidence needed before considering an entry.', signal: 'caution' },
  { stage: 'Risk', title: 'Risk and invalidation', detail: 'Set invalidation and limit the amount at risk.', signal: 'caution' }
];

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as {
      market?: Market; symbol?: string; timeframe?: string; question?: string; history?: ChatTurn[];
    } | null;
    const market = body?.market;
    const symbol = typeof body?.symbol === 'string' ? body.symbol.trim() : '';
    const timeframe = body?.timeframe || '1h';
    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    const validMarkets = ['crypto', 'stocks', 'forex', 'commodities', 'indices', 'etfs'];
    if (!body || !validMarkets.includes(market || '') || !symbol || !question) {
      return NextResponse.json({ error: 'Choose a market, enter a symbol and send a message.' }, { status: 400 });
    }
    if (symbol.length > 30 || question.length > 5000 || !['1s','1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'].includes(timeframe)) {
      return NextResponse.json({ error: 'Check the symbol, message length and timeframe.' }, { status: 400 });
    }

    const history = Array.isArray(body.history) ? body.history.slice(-8).filter(turn =>
      (turn?.role === 'user' || turn?.role === 'assistant') && typeof turn.content === 'string'
    ).map(turn => ({ role: turn.role, content: turn.content.slice(0, 5000) })) : [];
    const quote = await fetchQuote(market as Market, symbol);
    let candles: Candle[] = [];
    let candleSource = '';
    try {
      const chartUrl = new URL('/api/trading/chart?market=' + encodeURIComponent(market as Market) + '&symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe), request.url);
      const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(18000) });
      if (chartResponse.ok) {
        const chartData = await chartResponse.json();
        if (Array.isArray(chartData.candles)) {
          const now = Math.floor(Date.now() / 1000);
          const duration = timeframeSeconds[timeframe] || 3600;
          candles = chartData.candles
            .filter((c: Candle) => Number.isFinite(c.time) && c.time + duration <= now)
            .sort((a: Candle, b: Candle) => a.time - b.time)
            .slice(-80);
          candleSource = chartData.source || '';
        }
      }
    } catch { /* AI can still answer using the quote snapshot, with limits stated. */ }
    const durationSeconds = timeframeSeconds[timeframe] || 3600;
    const candleTimes = candles.map((c) => c.time);
    const duplicateCandleCount = candleTimes.length - new Set(candleTimes).size;
    const invalidCandleCount = candles.filter((c) =>
      ![c.time, c.open, c.high, c.low, c.close, c.volume ?? 0].every(Number.isFinite) ||
      Math.min(c.open, c.high, c.low, c.close) <= 0 ||
      (c.volume ?? 0) < 0 ||
      c.high < Math.max(c.open, c.close, c.low) ||
      c.low > Math.min(c.open, c.close, c.high)
    ).length;
    const latestCompletedCandle = candles[candles.length - 1];
    const latestCandleAgeSeconds = latestCompletedCandle
      ? Math.max(0, Math.floor(Date.now() / 1000) - (latestCompletedCandle.time + durationSeconds))
      : null;
    const staleAfterSeconds = Math.max(durationSeconds * 2, 120);
    const dataGateIssues: string[] = [];
    if (candles.length < 20) dataGateIssues.push('Insufficient completed candles: at least 20 are required.');
    if (duplicateCandleCount > 0) dataGateIssues.push('Duplicate candle timestamps were detected.');
    if (invalidCandleCount > 0) dataGateIssues.push('Invalid OHLCV values were detected.');
    if (latestCandleAgeSeconds === null || latestCandleAgeSeconds > staleAfterSeconds) dataGateIssues.push('The latest completed candle is stale or unavailable.');
    const dataReliable = dataGateIssues.length === 0;
    const dataQuality = {
      status: dataReliable ? 'healthy' : 'blocked',
      candleCount: candles.length,
      latestCandleTime: latestCompletedCandle?.time ?? null,
      latestCandleAgeSeconds,
      staleAfterSeconds,
      duplicateCandleCount,
      invalidCandleCount,
      issues: dataGateIssues,
      source: candleSource || null,
    };
    if (!dataReliable) {
      console.warn('[trading-ai] data reliability gate blocked technical analysis', { symbol, timeframe, ...dataQuality });
    }
    const aiService = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
    let tradingKnowledge: any = null;
    if (aiService) {
      try {
        const knowledgeResponse = await fetch(aiService + '/v1/knowledge/trading', {
          cache: 'force-cache', next: { revalidate: 3600 }, signal: AbortSignal.timeout(2500)
        });
        if (knowledgeResponse.ok) tradingKnowledge = await knowledgeResponse.json();
      } catch { /* Keep analysis available if the optional knowledge service is offline. */ }
    }
    let modelPrediction: any = null;
    if (market === 'crypto' && dataReliable && candles.length >= 50) {
      const service = aiService;
      if (service) {
        const horizon = timeframe === '15m' ? '15m' : timeframe === '4h' ? '4h' : timeframe === '1d' ? '24h' : '1h';
        try {
          const predictionResponse = await fetch(service + '/v1/training/predict', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ symbol: symbol.toUpperCase(), timeframe, horizon, candles: candles.slice(-80) }),
            cache: 'no-store', signal: AbortSignal.timeout(5000)
          });
          if (predictionResponse.ok) modelPrediction = await predictionResponse.json();
        } catch { /* Conversational analysis remains available without an approved model. */ }
      }
    }
    const closes = candles.map(c => c.close);
    const ema = (period: number) => {
      if (closes.length < period) return null;
      const multiplier = 2 / (period + 1);
      return closes.slice(1).reduce((value, close) => value + (close - value) * multiplier, closes[0]);
    };
    const ema20 = ema(20), ema50 = ema(50);
    const latestCandle = candles[candles.length - 1];
    const previousCandle = candles[candles.length - 2];
    const recent = candles.slice(-20);
    const swingHigh = recent.length ? Math.max(...recent.map(c => c.high)) : null;
    const swingLow = recent.length ? Math.min(...recent.map(c => c.low)) : null;
    const trueRanges = candles.slice(-15).map((c, i, arr) => {
      const previous = candles[Math.max(0, candles.length - 15 + i - 1)]?.close ?? c.close;
      return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
    });
    const atr = trueRanges.length ? trueRanges.reduce((sum, n) => sum + n, 0) / trueRanges.length : null;
    let rsi: number | null = null;
    if (closes.length > 14) {
      let gains = 0, losses = 0;
      for (let i = closes.length - 14; i < closes.length; i++) {
        const delta = closes[i] - closes[i - 1];
        if (delta > 0) gains += delta; else losses -= delta;
      }
      rsi = losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
    }
    const technical = latestCandle && dataReliable ? {
      source: candleSource, candleCount: candles.length,
      lastCandle: latestCandle, previousCandle,
      ema20, ema50, rsi, atr, recentSwingHigh: swingHigh, recentSwingLow: swingLow,
      trend: ema20 !== null && ema50 !== null && latestCandle.close > ema20 && ema20 > ema50 ? 'bullish' :
        ema20 !== null && ema50 !== null && latestCandle.close < ema20 && ema20 < ema50 ? 'bearish' : 'mixed'
    } : null;
    const marketContext = quote
      ? JSON.stringify({ ...quote, note: 'Indicative public quote snapshot; may be delayed and is not a full chart feed.' })
      : 'No public quote could be retrieved for this symbol at request time. Do not guess a current price.';
    const transcript = history.map(turn => (turn.role === 'user' ? 'USER' : 'ASSISTANT') + ': ' + turn.content).join('\n\n');
    const input = `Current market selection: ${market}
Symbol: ${symbol.toUpperCase()}
User-selected timeframe: ${timeframe}
Public market quote snapshot: ${marketContext}
Market data reliability gate: ${JSON.stringify(dataQuality)}
Verified OHLCV candle and indicator snapshot: ${technical ? JSON.stringify(technical) : 'Unavailable or blocked by the data reliability gate. Do not invent technical values; recommend WAIT.'}
Approved historical direction model (if available): ${modelPrediction ? JSON.stringify(modelPrediction) : 'No approved compatible model is available. Do not claim a trained-model prediction.'}
Trading knowledge reference (definitions/checklist; not market data): ${tradingKnowledge ? JSON.stringify(tradingKnowledge) : 'Knowledge service unavailable. Use conservative general definitions; do not invent data.'}
Recent OHLCV candles (oldest first): ${candles.length ? JSON.stringify(candles.slice(-40)) : 'Unavailable.'}

Recent conversation context (last 8 turns only; background, not current market data):
${transcript || '(No earlier messages)'}

LATEST USER MESSAGE (answer this first):
${question}

NON-NEGOTIABLE CURRENT-CONTEXT RULES:
1. The current market, symbol and timeframe at the top of this request are authoritative for THIS reply. Never copy a timeframe, symbol, price, setup or conclusion from an older assistant message if it differs from the current selection.
2. Treat older assistant analyses as historical conversation only. Do not continue or repeat an old setup as if it were current. Recalculate from the fresh candle snapshot included above on every new user message.
3. Base the current read on the rightmost/newest candles. The candle array is chronological (oldest first); its final item is the newest candle. Explicitly assess the latest completed candle and latest 3-5 candles for momentum, structure, rejection, breakout or consolidation. Older/middle candles are historical context only.
4. State the actual selected timeframe and newest candle timestamp when available. Do not say "1-hour" when the current selection is 15m, 4h or 1D.
5. Answer the latest question directly, then use earlier user preferences/context only where relevant. If the newest candles do not confirm direction, say WAIT.
6. If candle data is unavailable or stale, state that clearly and do not substitute old chat statements or invented prices/indicators.

`;

    let providerResult;
    try {
      providerResult = await generateTradingAnalysis(input, systemInstruction, 2600);
    } catch (providerError) {
      console.error('[trading-ai] all providers failed; analysis withheld:', providerError);
      await notifyDeveloperError({ error: providerError, source: 'Trading AI providers unavailable', request, status: 503 });
      return NextResponse.json({
        error: providerError instanceof Error ? providerError.message : 'All AI providers are unavailable. No analysis was generated.',
        code: 'AI_PROVIDERS_UNAVAILABLE'
      }, { status: 503 });
    }
    const parsed = parseOutput({ output_text: providerResult.primary.text });
    const reviewerParsed = providerResult.reviewer ? parseOutput({ output_text: providerResult.reviewer.text }) : null;
    const reviewerBias = reviewerParsed?.bias === 'long' || reviewerParsed?.bias === 'short' || reviewerParsed?.bias === 'wait'
      ? reviewerParsed.bias
      : reviewerParsed?.setup?.bias === 'long' || reviewerParsed?.setup?.bias === 'short' || reviewerParsed?.setup?.bias === 'wait'
        ? reviewerParsed.setup.bias : null;
    if (!parsed?.answer || typeof parsed.answer !== 'string') return NextResponse.json({ error: 'The AI returned an empty response. Please try again.' }, { status: 502 });
    const allowed = ['bullish', 'bearish', 'neutral', 'caution'];
    const flow = Array.isArray(parsed.flow) ? parsed.flow.slice(0, 6).map((step: any, index: number) => ({
      stage: typeof step?.stage === 'string' ? step.stage.slice(0, 32) : 'Step ' + (index + 1),
      title: typeof step?.title === 'string' ? step.title.slice(0, 64) : 'Review this step',
      detail: typeof step?.detail === 'string' ? step.detail.slice(0, 180) : 'Check verified market context.',
      signal: allowed.includes(step?.signal) ? step.signal : 'caution'
    })) : [];
    const safeFlow = flow.length >= 4 ? flow : fallbackFlow;
    const rawBias = parsed?.setup?.bias;
    const proposedBias: 'long' | 'short' | 'wait' = rawBias === 'long' || rawBias === 'short' ? rawBias : 'wait';
    let bias: 'long' | 'short' | 'wait' = !technical || technical.trend === 'mixed' ||
      (proposedBias === 'long' && technical.trend !== 'bullish') ||
      (proposedBias === 'short' && technical.trend !== 'bearish') ? 'wait' : proposedBias;
    // Independent Gemini disagreement is a safety veto, never a forced directional signal.
    if (providerResult.reviewStatus === 'disagreed' && reviewerBias && reviewerBias !== proposedBias) bias = 'wait';
    if (modelPrediction?.status === 'PREDICTED') {
      const modelBias = modelPrediction.bias === 'buy' ? 'long' : modelPrediction.bias === 'sell' ? 'short' : 'wait';
      if (modelBias === 'wait' || modelBias !== bias) bias = 'wait';
    }
    const modelRationale = typeof parsed?.setup?.rationale === 'string' ? parsed.setup.rationale.slice(0, 420) : '';
    const rationale = bias === 'wait'
      ? (providerResult.reviewStatus === 'disagreed' ? 'GPT and Gemini reached different directional conclusions. The system is withholding a directional setup and recommends WAIT until independent market evidence resolves the disagreement.' : !technical ? 'No verified candle data is available. Wait for a valid market feed.' : technical.trend === 'mixed' ? 'EMA trend alignment is mixed. Wait for clearer confirmation before considering a direction.' : 'The AI setup did not align with the verified candle trend. Wait for confirmation.')
      : modelRationale || 'Directional setup agrees with the verified EMA trend. Confirm price action and risk before acting.';
    const entry = latestCandle?.close ?? null;
    const distance = atr && Number.isFinite(atr) ? atr : null;
    const setup: Setup = {
      market: market as Market, symbol: symbol.toUpperCase(), timeframe, bias,
      entry: bias !== 'wait' && entry !== null && distance ? entry : null,
      takeProfit: bias !== 'wait' && entry !== null && distance ? entry + (bias === 'long' ? 2 : -2) * distance : null,
      stopLoss: bias !== 'wait' && entry !== null && distance ? entry - (bias === 'long' ? 1 : -1) * distance : null,
      riskReward: bias !== 'wait' && distance ? 2 : null,
      rationale
    };
    const finalAnswer = cleanAssistantAnswer(providerResult.reviewStatus === 'disagreed' && reviewerBias
      ? parsed.answer + `\n\n**Independent review:** GPT and Gemini disagree on direction (GPT: ${proposedBias.toUpperCase()}, Gemini: ${reviewerBias.toUpperCase()}). The setup is therefore set to WAIT until the market evidence becomes clearer.`
      : parsed.answer);
    try { await saveGenerationForCurrentUser('trading-analysis', input, finalAnswer); }
    catch (error) { console.error('Could not save trading analysis:', error); }
    return NextResponse.json({
      answer: finalAnswer, flow: safeFlow, quote, technical, setup,
      chartLine: candles.slice(-80).map(candle => ({ time: candle.time, value: candle.close })),
      marketData: { symbol: symbol.toUpperCase(), market, timeframe, source: quote?.source || 'No public quote available' },
      modelPrediction,
      aiProvider: {
        primary: { provider: providerResult.primary.provider, model: providerResult.primary.model, latencyMs: providerResult.primary.latencyMs, usage: providerResult.primary.usage, estimatedCostUsd: providerResult.primary.estimatedCostUsd },
        independentReview: { enabled: process.env.AI_DUAL_REVIEW_ENABLED === 'true', provider: providerResult.reviewer?.provider ?? null, model: providerResult.reviewer?.model ?? null, status: providerResult.reviewStatus, bias: reviewerBias }
      }
    });
  } catch (error) {
    console.error('Trading chat error:', error);
    await notifyDeveloperError({ error, source: 'Trading analysis API', request, status: 500 });
    return NextResponse.json({ error: 'Something went wrong while preparing the analysis. Please try again.' }, { status: 500 });
  }
}
