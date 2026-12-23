import { NextResponse } from 'next/server';
import { saveGenerationForCurrentUser } from '@/lib/server-auth';
import { refundCredit, reserveCreditForCurrentUser, type CreditReservation } from '@/lib/server-credits';

export const runtime = 'nodejs';

type Market = 'crypto' | 'stocks' | 'forex';

const systemInstruction = `You are SparkTools AI Trading Analyst, an AI-first educational trading-analysis assistant. You do not have a live market-data feed, browsing, chart-reading, or external market-data tools in this session. Never claim to have checked a live price, current chart, latest news, order book, volume, or indicator unless the user supplied that information in the conversation. Never invent prices, indicator values, support/resistance levels, or recent events.

Analyze the symbol, timeframe, trading idea, chart description, and market data the user provides. If the user has not supplied enough current market context for a reliable technical read, say so clearly, give a useful general framework for the requested asset, and ask for the missing details (such as current price, recent candles, RSI/EMA/MACD values, or a chart screenshot). Distinguish facts supplied by the user from your own interpretation.

Structure useful answers with: 1) quick read, 2) trend and momentum only where supported by supplied facts, 3) bullish scenario, 4) bearish scenario, 5) key levels only when supplied or derivable from supplied data, 6) invalidation and risk management, and 7) what to watch next. Explain concepts plainly. Do not promise returns, claim certainty, give uncalibrated probability percentages, or recommend high leverage. Never execute trades or request broker credentials. Treat all analysis as educational, not personalized financial advice. End with a concise risk note.`;

export async function POST(request: Request) {
  let reservation: CreditReservation | null = null;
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

    try {
      reservation = await reserveCreditForCurrentUser();
    } catch (creditError) {
      const rawIssue = creditError instanceof Error ? creditError.message : 'Could not reserve an AI credit.';
      const issue = /administrator|contact support/i.test(rawIssue) ? 'The AI credit service is temporarily unavailable. Please try again later.' : rawIssue;
      const remaining = (creditError as Error & { creditsRemaining?: number }).creditsRemaining;
      const status = (creditError as Error & { code?: string }).code === 'insufficient_credits' ? 402 : 503;
      return NextResponse.json({ error: issue, creditsRemaining: remaining }, { status });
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
          generation_config: { max_output_tokens: 1800 }, store: false
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(55000)
      });
    } catch (providerError) {
      await refundCredit(reservation); reservation = null;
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
      await refundCredit(reservation); reservation = null;
      return NextResponse.json(
        { error: data?.error?.message || 'The AI market analyst is temporarily unavailable.' },
        { status: response.status >= 500 ? 503 : response.status }
      );
    }

    let answer = typeof data?.output_text === 'string' ? data.output_text.trim() : '';
    if (!answer) {
      answer = (data?.steps || [])
        .filter((step: any) => step?.type === 'model_output')
        .flatMap((step: any) => step.content || [])
        .filter((item: any) => item?.type === 'text')
        .map((item: any) => item.text)
        .join('\n').trim();
    }
    if (!answer) {
      await refundCredit(reservation); reservation = null;
      return NextResponse.json({ error: 'The AI returned an empty analysis. Please try again.' }, { status: 502 });
    }

    await saveGenerationForCurrentUser('trading-analysis', input, answer);
    return NextResponse.json({
      answer,
      marketData: { symbol: symbol.toUpperCase(), market, timeframe, source: 'AI analysis of user-provided context only' },
      credits: reservation ? { remaining: reservation.creditsRemaining, plan: reservation.plan } : null
    });
  } catch (error) {
    await refundCredit(reservation);
    const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
    console.error('Trading analysis error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
