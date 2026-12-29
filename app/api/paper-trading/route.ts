import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const serviceBase = () => process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
const allowedTimeframes = new Set(['5m','15m','1h','4h','1d']);
const requiredTimeframes = ['5m','15m','1h','4h','1d'];
const allowedHorizons = new Set(['15m','1h','4h','24h']);

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to access your paper trading account.' }, { status: 401 });
  const base = serviceBase();
  const paperKey = process.env.PAPER_TRADING_API_KEY;
  if (!base || !paperKey) return NextResponse.json({ error: 'AI paper trading service or its internal authentication key is not configured.' }, { status: 503 });
  try {
    const response = await fetch(base + '/v1/paper-trading?account_id=' + encodeURIComponent(user.id) + '&limit=100', {
      headers: { 'x-paper-trading-key': paperKey },
      cache: 'no-store', signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Paper trading service unavailable.' }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to access your paper trading account.' }, { status: 401 });
  const base = serviceBase();
  const paperKey = process.env.PAPER_TRADING_API_KEY;
  if (!base || !paperKey) return NextResponse.json({ error: 'AI paper trading service or its internal authentication key is not configured.' }, { status: 503 });
  try {
    const body = await request.json();
    const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    const timeframe = typeof body.timeframe === 'string' ? body.timeframe : '';
    const horizon = typeof body.horizon === 'string' ? body.horizon : '';
    const candlesByTimeframe = body.candles_by_timeframe;
    if (!/^[A-Z0-9-]{3,30}$/.test(symbol) || !allowedTimeframes.has(timeframe) || !allowedHorizons.has(horizon) ||
        !candlesByTimeframe || typeof candlesByTimeframe !== 'object' ||
        requiredTimeframes.some(tf => !Array.isArray(candlesByTimeframe[tf]) || candlesByTimeframe[tf].length < 35 || candlesByTimeframe[tf].length > 500)) {
      return NextResponse.json({ error: 'Provide valid symbol, timeframe, horizon and at least 35 candles for each of 5m, 15m, 1h, 4h and 1d.' }, { status: 400 });
    }
    const response = await fetch(base + '/v1/paper-trading/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paper-trading-key': paperKey },
      body: JSON.stringify({
        account_id: user.id, symbol, timeframe, horizon, candles_by_timeframe: candlesByTimeframe,
        risk_per_trade_pct: Number.isFinite(body.risk_per_trade_pct) ? body.risk_per_trade_pct : 1,
        fee_bps: Number.isFinite(body.fee_bps) ? body.fee_bps : 5,
        slippage_bps: Number.isFinite(body.slippage_bps) ? body.slippage_bps : 2,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to evaluate paper trading signal.' }, { status: 502 });
  }
}
