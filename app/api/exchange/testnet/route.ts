import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const serviceBase = () => process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');

async function proxy(path: string, init: RequestInit = {}) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to manage your exchange connection.' }, { status: 401 });
  const base = serviceBase();
  const key = process.env.PAPER_TRADING_API_KEY;
  if (!base || !key) return NextResponse.json({ error: 'Exchange service is not configured.' }, { status: 503 });
  try {
    const response = await fetch(base + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'x-paper-trading-key': key,
        ...(init.headers || {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ error: 'Exchange testnet service is temporarily unavailable.' }, { status: 502 });
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to manage your exchange connection.' }, { status: 401 });
  return proxy('/v1/exchange/testnet/status?account_id=' + encodeURIComponent(user.id));
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to manage your exchange connection.' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const payload = body as Record<string, unknown>;
  if (typeof payload.apiKey !== 'string' || typeof payload.apiSecret !== 'string' ||
      !payload.apiKey.trim() || !payload.apiSecret.trim() ||
      payload.apiKey.length > 256 || payload.apiSecret.length > 256) {
    return NextResponse.json({ error: 'Provide a valid Binance Spot Testnet API key and secret.' }, { status: 400 });
  }
  return proxy('/v1/exchange/testnet/connect', {
    method: 'POST',
    body: JSON.stringify({ account_id: user.id, api_key: payload.apiKey, api_secret: payload.apiSecret }),
  });
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to manage your exchange connection.' }, { status: 401 });
  return proxy('/v1/exchange/testnet/disconnect?account_id=' + encodeURIComponent(user.id), { method: 'DELETE' });
}
