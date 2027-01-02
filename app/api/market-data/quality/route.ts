export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowed = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d'];

export async function GET(request: Request) {
  const incoming = new URL(request.url);
  const symbol = (incoming.searchParams.get('symbol') || 'BTCUSDT').trim().toUpperCase();
  const timeframe = incoming.searchParams.get('timeframe') || '5m';
  if (!/^[A-Z0-9]{3,20}$/.test(symbol) || !allowed.includes(timeframe)) {
    return Response.json({ error: 'Unsupported symbol or timeframe.' }, { status: 400 });
  }

  const configured = process.env.FUTURE_ZONES_AI_URL?.trim() || '';
  const base = configured.endsWith('/') ? configured.slice(0, -1) : configured;
  if (!base) return Response.json({ error: 'AI service URL is not configured.' }, { status: 503 });

  try {
    const chartUrl = new URL('/api/trading/chart', incoming.origin);
    chartUrl.searchParams.set('market', 'crypto');
    chartUrl.searchParams.set('symbol', symbol);
    chartUrl.searchParams.set('timeframe', timeframe);
    chartUrl.searchParams.set('limit', '500');
    const chartResponse = await fetch(chartUrl, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const chart = await chartResponse.json().catch(() => ({}));
    if (!chartResponse.ok || !Array.isArray(chart.candles) || chart.candles.length === 0) {
      return Response.json({ status: 'unavailable', symbol, timeframe, detail: chart.error || 'No verified candles returned by chart provider.' }, { status: 502 });
    }

    const qualityResponse = await fetch(new URL('/v1/market/data-quality', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, timeframe, candles: chart.candles }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    const quality = await qualityResponse.json().catch(() => ({}));
    if (!qualityResponse.ok) {
      return Response.json({ status: 'unavailable', symbol, timeframe, detail: quality.detail || 'Quality validation failed.' }, { status: qualityResponse.status });
    }
    return Response.json({ ...quality, chart_source: chart.source || 'Configured chart provider' });
  } catch (error) {
    return Response.json({
      status: 'unavailable',
      symbol,
      timeframe,
      detail: error instanceof Error ? error.message : 'Market data quality check failed.',
    }, { status: 502 });
  }
}
