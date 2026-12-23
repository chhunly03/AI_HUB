import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

type Market = 'crypto' | 'stocks' | 'forex' | 'commodities' | 'indices' | 'etfs';
type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };

function yahooSymbol(market: Market, raw: string) {
  const symbol = raw.trim().toUpperCase().replace(/\\s+/g, '');
  if (market === 'forex') return symbol.includes('=X') ? symbol : symbol.replace('/', '') + '=X';
  if (market === 'commodities') {
    const aliases: Record<string, string> = { GOLD: 'GC=F', XAUUSD: 'GC=F', SILVER: 'SI=F', XAGUSD: 'SI=F', WTI: 'CL=F', OIL: 'CL=F', BRENT: 'BZ=F', NATGAS: 'NG=F' };
    return aliases[symbol] || symbol;
  }
  if (market === 'crypto') return symbol.includes('-') ? symbol : symbol.replace(/(USDT|USD)$/, '-USD');
  return symbol;
}

const yahooIntervals: Record<string, { range: string; interval: string }> = {
  '15m': { range: '5d', interval: '15m' },
  '1h': { range: '1mo', interval: '1h' },
  '4h': { range: '3mo', interval: '1h' },
  '1d': { range: '6mo', interval: '1d' },
  '1wk': { range: '2y', interval: '1wk' },
  '1mo': { range: '5y', interval: '1mo' }
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') as Market;
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '1h';
  if (!['crypto', 'stocks', 'forex', 'commodities', 'indices', 'etfs'].includes(market) || !symbol || symbol.length > 30 || !yahooIntervals[timeframe]) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and timeframe.' }, { status: 400 });
  }

  try {
    if (market === 'crypto' && /^[A-Z0-9]{5,20}$/.test(symbol) && (symbol.endsWith('USDT') || symbol.endsWith('BTC') || symbol.endsWith('ETH'))) {
      const response = await fetch('https://api.binance.com/api/v3/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + encodeURIComponent(timeframe === '1wk' ? '1w' : timeframe === '1mo' ? '1M' : timeframe) + '&limit=120', {
        cache: 'no-store', signal: AbortSignal.timeout(9000)
      });
      if (response.ok) {
        const rows = await response.json();
        const candles: Candle[] = rows.map((row: any[]) => ({ time: Math.floor(Number(row[0]) / 1000), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) }));
        return NextResponse.json({ candles, source: 'Binance candlestick data', symbol, timeframe, asOf: new Date().toISOString() });
      }
    }

    const config = yahooIntervals[timeframe];
    const ticker = yahooSymbol(market, symbol);
    const response = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(ticker) + '?range=' + config.range + '&interval=' + config.interval, {
      cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0 SparkToolsAI/1.0' }, signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) return NextResponse.json({ error: 'Public candle data is unavailable for this symbol right now.' }, { status: 502 });
    const payload = await response.json();
    const result = payload?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    if (!quote) return NextResponse.json({ error: 'No candlestick data was returned for this symbol.' }, { status: 404 });
    const candles = timestamps.map((time, index) => ({
      time,
      open: Number(quote.open?.[index]), high: Number(quote.high?.[index]),
      low: Number(quote.low?.[index]), close: Number(quote.close?.[index]),
      volume: Number(quote.volume?.[index])
    })).filter((candle: Candle) => [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite));
    if (!candles.length) return NextResponse.json({ error: 'No usable candles were returned for this symbol.' }, { status: 404 });
    return NextResponse.json({ candles, source: 'Yahoo Finance chart data', symbol, timeframe, asOf: new Date().toISOString() });
  } catch {
    return NextResponse.json({ error: 'Could not load public candlestick data. Please try again.' }, { status: 503 });
  }
}
