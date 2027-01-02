import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';
import { notifyDeveloperError } from '@/lib/developer-error-alert';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const base = () => process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');

export async function GET() {
  const service = base();
  if (!service) return NextResponse.json({ error: 'AI training service is not configured.' }, { status: 503 });
  try {
    const response = await fetch(service + '/v1/training/models', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const data = await response.json().catch(() => ({}));
    if (response.status >= 500) await notifyDeveloperError({ error: data.detail || data.error || 'Training registry returned a server error.', source: 'Training model registry upstream', request: undefined, status: response.status });
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    await notifyDeveloperError({ error, source: 'Training model registry API', status: 502 });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Model registry unavailable.' }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to train or approve models.' }, { status: 401 });
  const service = base();
  if (!service) return NextResponse.json({ error: 'AI training service is not configured.' }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  if (body.action === 'approve') {
    if (typeof body.model_id !== 'string' || body.model_id.length > 64) {
      return NextResponse.json({ error: 'A valid candidate model ID is required.' }, { status: 400 });
    }
    try {
      const response = await fetch(service + '/v1/training/approve/' + encodeURIComponent(body.model_id), {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10000)
      });
      const data = await response.json().catch(() => ({}));
      if (response.status >= 500) await notifyDeveloperError({ error: data.detail || data.error || 'Model approval service returned a server error.', source: 'Training model approval upstream', request, status: response.status, context: { modelId: body.model_id } });
      return NextResponse.json(data, { status: response.status });
    } catch (error) {
      await notifyDeveloperError({ error, source: 'Training model approval API', request, status: 502, context: { modelId: body.model_id } });
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Model approval failed.' }, { status: 502 });
    }
  }

  const symbol = String(body.symbol || 'BTCUSDT').trim().toUpperCase();
  const timeframe = String(body.timeframe || '1h');
  const allowed = ['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d'];
  if (!/^[A-Z0-9-]{3,30}$/.test(symbol) || !allowed.includes(timeframe)) {
    return NextResponse.json({ error: 'Choose a valid crypto symbol and timeframe.' }, { status: 400 });
  }
  try {
    // Fetch historical OHLCV inside the AI service so manual training uses the
    // same configured Bybit/Binance provider failover as scheduled training.
    const response = await fetch(service + '/v1/training/train-historical', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, limit: 1000 }),
      cache: 'no-store',
      signal: AbortSignal.timeout(120000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status >= 500) await notifyDeveloperError({ error: data.detail || data.error || 'Historical training service returned a server error.', source: 'Historical training upstream', request, status: response.status, context: { symbol, timeframe } });
      return NextResponse.json({ error: data.detail || data.error || 'Historical training failed.' }, { status: response.status });
    }
    return NextResponse.json(data);

  } catch (error) {
    await notifyDeveloperError({ error, source: 'Historical model training API', request, status: 502, context: { symbol, timeframe } });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Training service unavailable.' }, { status: 502 });
  }
}
