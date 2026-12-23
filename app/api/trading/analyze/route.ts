import { NextResponse } from 'next/server';
import { saveGenerationForCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

type Market = 'crypto' | 'stocks' | 'forex';

const systemInstruction = `You are SparkTools AI Trading Analyst, an AI-first educational trading-analysis assistant. You do not have a live market-data feed, browsing, chart-reading, or external market-data tools in this session. Never claim to have checked a live price, current chart, latest news, order book, volume, or indicator unless the user supplied that information in the conversation. Never invent prices, indicator values, support/resistance levels, or recent events.

Analyze the symbol, timeframe, trading idea, chart description, and market data the user provides. If the user has not supplied enough current market context for a reliable technical read, say so clearly, give a useful general framework for the requested asset, and ask for the missing details (such as current price, recent candles, RSI/EMA/MACD values, or a chart screenshot). Distinguish facts supplied by the user from your own interpretation.

Return ONLY valid JSON, with no Markdown fences, using this exact shape: {"answer":"string containing the complete readable analysis","flow":[{"stage":"Context","title":"Market context","detail":"Short explanation","signal":"neutral"},{"stage":"Trend","title":"Trend check","detail":"Short explanation","signal":"neutral"},{"stage":"Setup","title":"Bullish / bearish setup","detail":"Short explanation","signal":"caution"},{"stage":"Confirmation","title":"Confirmation","detail":"Short explanation","signal":"caution"},{"stage":"Risk","title":"Risk and invalidation","detail":"Short explanation","signal":"caution"}]}. Always include 4 to 6 flow steps in the exact order: market context, trend/momentum, setup/scenarios, confirmation, risk/invalidation, next action (the last two may be combined). Each step must have a concise title and detail a user can understand. The signal must be exactly one of bullish, bearish, neutral, caution. Use neutral/caution whenever current data is missing; never fabricate a chart, direction, price, indicator, level or signal. The answer field must contain a full analysis with: quick read, trend/momentum only where supported, bullish scenario, bearish scenario, key levels only if supplied/derivable, invalidation and risk management, and what to watch next. Explain concepts plainly. Do not promise returns, claim certainty, give uncalibrated probability percentages, or recommend high leverage. Never execute trades or request broker credentials. Treat all analysis as educational, not personalized financial advice. End with a concise risk note.`;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as {
      market?: Market; symbol?: string; timeframe?: string; question?: string;
    } | null;
    const market = body?.market as Market;
    const symbol = typeof body?.symbol === 'string' ? body.symbol.trim() : '';
    const timeframe = body?.timeframe || '1h';
    const question = typeof body?.question === 'string' ? body.question.trim() : '';

    if (!body || !['crypto', 'stocks', 'forex'].includes(market || '') || !symbol || !question) {
      return NextResponse.json({ error: 'Choose a market, enter a symbol and ask your AI analyst.' }, { status: 400 });
    }
    if (symbol.length > 24 || question.length > 4000 || !['15m', '1h', '4h', '1d'].includes(timeframe)) {
      return NextResponse.json({ error: 'Check the symbol, question length and timeframe.' }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'AI analysis is temporarily unavailable because the AI service is not configured.' }, { status: 503 });
    }

    const input = `Asset class: ${market}
Symbol: ${symbol.toUpperCase()}
User-selected timeframe: ${timeframe}

User's request and any market/chart context they supplied:
${question}

Important: You have no live market-data connection. Do not infer or fabricate current market conditions. If this request needs current prices or technical readings that were not supplied, explain what is missing and invite the user to paste the values or describe/upload a chart.`;

    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    let response: Response;
    try {
      response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          model, input, system_instruction: systemInstruction,
          generation_config: { max_output_tokens: 2400 }, store: false
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(55000)
      });
    } catch (providerError) {
      const timedOut = providerError instanceof Error &&
        (providerError.name === 'TimeoutError' || providerError.name === 'AbortError' || /timeout|timed out|aborted/i.test(providerError.message));
      return NextResponse.json({
        error: timedOut
          ? 'The AI analyst took too long to respond. Please try again with a shorter question.'
          : 'Could not connect to the AI analyst. Please try again.'
      }, { status: timedOut ? 504 : 503 });
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json(
        { error: data?.error?.message || 'The AI market analyst is temporarily unavailable.' },
        { status: response.status >= 500 ? 503 : response.status }
      );
    }

    let rawOutput = typeof data?.output_text === 'string' ? data.output_text.trim() : '';
    if (!rawOutput) {
      rawOutput = (data?.steps || [])
        .filter((step: any) => step?.type === 'model_output')
        .flatMap((step: any) => step.content || [])
        .filter((item: any) => item?.type === 'text')
        .map((item: any) => item.text)
        .join('\n').trim();
    }
    if (!rawOutput) {
      return NextResponse.json({ error: 'The AI returned an empty analysis. Please try again.' }, { status: 502 });
    }

    let parsed: any = null;
    try {
      const cleaned = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = null;
    }
    const answer = typeof parsed?.answer === 'string' && parsed.answer.trim() ? parsed.answer.trim() : rawOutput;
    const allowedSignals = ['bullish', 'bearish', 'neutral', 'caution'];
    const suppliedFlow = Array.isArray(parsed?.flow) ? parsed.flow : [];
    const flow = suppliedFlow.slice(0, 6).map((step: any, index: number) => ({
      stage: typeof step?.stage === 'string' ? step.stage.slice(0, 32) : `Step ${index + 1}`,
      title: typeof step?.title === 'string' ? step.title.slice(0, 64) : 'Review this step',
      detail: typeof step?.detail === 'string' ? step.detail.slice(0, 180) : 'Check the available market context.',
      signal: allowedSignals.includes(step?.signal) ? step.signal : 'caution'
    }));
    const safeFlow = flow.length >= 4 ? flow : [
      { stage: 'Context', title: 'Market context', detail: 'Confirm current price, timeframe and recent candles.', signal: 'caution' },
      { stage: 'Trend', title: 'Trend and momentum', detail: 'Check trend direction using verified chart data.', signal: 'neutral' },
      { stage: 'Setup', title: 'Bullish / bearish scenarios', detail: 'Compare both scenarios before forming a trade idea.', signal: 'neutral' },
      { stage: 'Confirmation', title: 'Wait for confirmation', detail: 'Do not treat missing data as a trading signal.', signal: 'caution' },
      { stage: 'Risk', title: 'Risk and invalidation', detail: 'Define invalidation and position risk before any decision.', signal: 'caution' }
    ];

    try {
      await saveGenerationForCurrentUser('trading-analysis', input, answer);
    } catch (historyError) {
      console.error('Could not save trading analysis history:', historyError);
    }
    return NextResponse.json({
      answer,
      flow: safeFlow,
      marketData: { symbol: symbol.toUpperCase(), market, timeframe, source: 'AI analysis of user-provided context only' }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
    console.error('Trading analysis error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
