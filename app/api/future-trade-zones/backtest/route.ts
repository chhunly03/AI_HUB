import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedTimeframes = new Set(['5m', '15m', '1h', '4h', '1d']);

export async function POST(request: Request) {
  const base = process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
  if (!base) return NextResponse.json({ error: 'Future Trade Zone AI service is not configured.' }, { status: 503 });
  try {
    const body = await request.json();
    const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    const timeframe = typeof body.timeframe === 'string' ? body.timeframe : '';
    const candles = body.candles;
    if (!symbol || symbol.length > 30 || !allowedTimeframes.has(timeframe) || !Array.isArray(candles) || candles.length < 100 || candles.length > 1500) {
      return NextResponse.json({ error: 'Provide a symbol, supported timeframe and 100–1500 historical candles.' }, { status: 400 });
    }
    const payload = {
      symbol,
      timeframe,
      candles,
      fee_bps: Number.isFinite(body.fee_bps) ? body.fee_bps : 5,
      slippage_bps: Number.isFinite(body.slippage_bps) ? body.slippage_bps : 2,
      risk_per_trade_pct: Number.isFinite(body.risk_per_trade_pct) ? body.risk_per_trade_pct : 1,
      max_holding_bars: Number.isInteger(body.max_holding_bars) ? body.max_holding_bars : 48,
    };
    const response = await fetch(base + '/v1/backtest/zones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
    });
    const result = await response.json();
    if (!response.ok) return NextResponse.json({ error: result.detail || 'Backtest failed.' }, { status: 502 });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to run historical backtest.' }, { status: 502 });
  }
}
