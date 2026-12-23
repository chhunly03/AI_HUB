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
  '5m': { range: '5d', interval: '5m' }, '15m': { range: '5d', interval: '15m' }, '30m': { range: '1mo', interval: '15m' }, '1h': { range: '1mo', interval: '1h' },
  '4h': { range: '3mo', interval: '1h' }, '1d': { range: '6mo', interval: '1d' }, '1w': { range: '5y', interval: '1wk' }
};

const binanceIntervals: Record<string, string> = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' };
const coinbaseGranularity: Record<string, number> = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
const okxBars: Record<string, string> = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1Dutc', '1w': '1W' };

async function fetchBinance(symbol: string, timeframe: string, limit = 120): Promise<Candle[] | null> {
  const path = '/api/v3/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + binanceIntervals[timeframe] + '&limit=' + Math.max(120, Math.min(1000, Math.floor(limit)));
  const hosts = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com', 'https://api2.binance.com', 'https://api3.binance.com'];
  const results = await Promise.all(hosts.map(async (host): Promise<Candle[] | null> => {
    try {
      const response = await fetch(host + path, { cache: 'no-store', signal: AbortSignal.timeout(2500) });
      if (!response.ok) return null;
      const rows = await response.json();
      if (!Array.isArray(rows)) return null;
      const candles: Candle[] = rows.map((row: any[]) => ({
        time: Math.floor(Number(row[0]) / 1000), open: Number(row[1]), high: Number(row[2]),
        low: Number(row[3]), close: Number(row[4]), volume: Number(row[5])
      })).filter((c: Candle) => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
      return candles.length ? candles : null;
    } catch { return null; }
  }));
  return results.find((result): result is Candle[] => Boolean(result?.length)) || null;
}


function okxInstrument(symbol: string) {
  const normalized = symbol.trim().toUpperCase().replace(/\s+/g, '');
  if (normalized.includes('-')) return normalized.replace(/-USD$/, '-USDT');
  if (normalized.endsWith('USDT')) return normalized.replace(/USDT$/, '-USDT');
  if (normalized.endsWith('USD')) return normalized.replace(/USD$/, '-USDT');
  if (normalized.endsWith('BTC') && normalized !== 'BTC') return normalized.replace(/BTC$/, '-BTC');
  return normalized + '-USDT';
}

async function fetchOkx(symbol: string, timeframe: string): Promise<Candle[] | null> {
  const instId = okxInstrument(symbol);
  if (!/^[A-Z0-9-]{3,24}$/.test(instId)) return null;
  try {
    const url = 'https://www.okx.com/api/v5/market/candles?instId=' + encodeURIComponent(instId) +
      '&bar=' + encodeURIComponent(okxBars[timeframe]) + '&limit=120';
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { 'Accept': 'application/json', 'User-Agent': 'SparkToolsAI/1.0' },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return null;
    const payload = await response.json();
    if (payload?.code !== '0' || !Array.isArray(payload?.data)) return null;
    const candles: Candle[] = payload.data.map((row: string[]) => ({
      time: Math.floor(Number(row[0]) / 1000),
      open: Number(row[1]), high: Number(row[2]), low: Number(row[3]),
      close: Number(row[4]), volume: Number(row[5])
    })).filter(c => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
    return candles.length ? candles.reverse().slice(-120) : null;
  } catch { return null; }
}

async function fetchCoinbase(symbol: string, timeframe: string): Promise<Candle[] | null> {
  const pair = symbol.includes('-') ? symbol : symbol.replace(/USDT$/, '').replace(/USD$/, '') + '-USD';
  const granularity = coinbaseGranularity[timeframe];
  if (!granularity || !/^[A-Z0-9-]{3,20}$/.test(pair)) return null;
  try {
    const response = await fetch('https://api.exchange.coinbase.com/products/' + encodeURIComponent(pair) + '/candles?granularity=' + granularity, {
      cache: 'no-store', headers: { 'User-Agent': 'SparkToolsAI/1.0', 'Accept': 'application/json' }, signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return null;
    const rows = await response.json();
    if (!Array.isArray(rows)) return null;
    const candles: Candle[] = rows.map((row: number[]) => ({
      time: Number(row[0]), low: Number(row[1]), high: Number(row[2]),
      open: Number(row[3]), close: Number(row[4]), volume: Number(row[5])
    })).filter(c => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite));
    return candles.length ? candles.reverse().slice(-120) : null;
  } catch { return null; }
}

async function fetchYahoo(market: Market, symbol: string, timeframe: string, limit = 120): Promise<Candle[] | null> {
  const config = yahooIntervals[timeframe];
  const ticker = yahooSymbol(market, symbol);
  const hosts = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
  const results = await Promise.all(hosts.map(async (host): Promise<Candle[] | null> => {
    try {
      const response = await fetch(host + '/v8/finance/chart/' + encodeURIComponent(ticker) + '?range=' + config.range + '&interval=' + config.interval, {
        cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0 SparkToolsAI/1.0' }, signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return null;
      const payload = await response.json();
      const result = payload?.chart?.result?.[0];
      const timestamps: number[] = result?.timestamp || [];
      const quote = result?.indicators?.quote?.[0];
      if (!quote) return null;
      const candles: Candle[] = timestamps.map((time, index) => ({
        time, open: Number(quote.open?.[index]), high: Number(quote.high?.[index]),
        low: Number(quote.low?.[index]), close: Number(quote.close?.[index]),
        volume: Number(quote.volume?.[index])
      })).filter(c => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
      if (!candles.length) return null;
      if (timeframe === '30m' || timeframe === '4h') {
        const bucketSize = timeframe === '30m' ? 1800 : 14400;
        const buckets = new Map<number, Candle[]>();
        for (const candle of candles) {
          const bucket = Math.floor(candle.time / bucketSize) * bucketSize;
          buckets.set(bucket, [...(buckets.get(bucket) || []), candle]);
        }
        return [...buckets.entries()].filter(([, rows]) => rows.length === (timeframe === '30m' ? 2 : 4)).map(([time, rows]) => ({
          time, open: rows[0].open, high: Math.max(...rows.map(x => x.high)),
          low: Math.min(...rows.map(x => x.low)), close: rows[rows.length - 1].close,
          volume: rows.reduce((sum, x) => sum + (x.volume || 0), 0)
        })).slice(-limit);
      }
      return candles.slice(-limit);
    } catch { return null; }
  }));
  return results.find((result): result is Candle[] => Boolean(result?.length)) || null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const market = url.searchParams.get('market') as Market;
  const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = url.searchParams.get('timeframe') || '1h';
  const requestedLimit = Number(url.searchParams.get('limit') || 120);
  const candleLimit = Number.isFinite(requestedLimit) ? Math.max(120, Math.min(1000, Math.floor(requestedLimit))) : 120;
  if (!['crypto', 'stocks', 'forex', 'commodities', 'indices', 'etfs'].includes(market) || !symbol || symbol.length > 30 || !yahooIntervals[timeframe]) {
    return NextResponse.json({ error: 'Choose a valid market, symbol and timeframe.' }, { status: 400 });
  }

  const isCrypto = market === 'crypto';
  // Normalize common BTC/USD display notation to Binance's BTCUSDT public spot pair.
  const providerSymbol = isCrypto && symbol === 'BTCUSD' ? 'BTCUSDT' : symbol;
  const isBinanceSymbol = isCrypto && /^[A-Z0-9]{5,20}$/.test(providerSymbol) &&
    (providerSymbol.endsWith('USDT') || providerSymbol.endsWith('BTC') || providerSymbol.endsWith('ETH'));
  let candles: Candle[] | null = null;
  let source = '';

  // Start independent public feeds together to reduce first-chart latency.
  // Binance remains preferred for supported crypto symbols, but a verified
  // alternative feed can render the chart and power a clearly labelled forecast.
  if (isBinanceSymbol) {
    // Give Binance a short head start, but do not make the chart wait for a
    // blocked exchange endpoint. Public fallbacks race the Binance request.
    const binancePromise = fetchBinance(providerSymbol, timeframe, candleLimit);
    const fallbackPromise = Promise.all([
      fetchOkx(providerSymbol, timeframe).then(value => ({ value, name: 'OKX public spot candlestick data' })),
      fetchCoinbase(providerSymbol, timeframe).then(value => ({ value, name: 'Coinbase Exchange public candles' })),
      fetchYahoo(market, providerSymbol, timeframe, candleLimit).then(value => ({ value, name: 'Yahoo Finance chart data' }))
    ]).then(results => results.find(item => item.value?.length) || null);
    const first = await Promise.race([
      binancePromise.then(value => value?.length ? { value, name: 'Binance public candlestick data', priority: 0 } : null),
      fallbackPromise.then(item => item ? { ...item, priority: 1 } : null)
    ]);
    if (first?.value?.length) {
      candles = first.value;
      source = first.name + (first.priority ? ' (fast fallback; Binance unavailable or slower)' : '');
    } else {
      const [binance, fallback] = await Promise.all([binancePromise, fallbackPromise]);
      if (binance?.length) { candles = binance; source = 'Binance public candlestick data'; }
      else if (fallback?.value?.length) { candles = fallback.value; source = fallback.name + ' (Binance unavailable)'; }
    }
  } else {
    candles = await fetchYahoo(market, symbol, timeframe, candleLimit);
    if (candles?.length) source = 'Yahoo Finance chart data';
  }

  if (!candles?.length) {
    return NextResponse.json({
      error: 'No public candlestick feed responded for ' + symbol + '. Binance public-data endpoints, OKX, Coinbase and Yahoo Finance did not return usable candles. Check that your server can access these HTTPS domains, then retry.',
      symbol, market, timeframe
    }, { status: 502 });
  }
  let liveQuote: { price: number; source: string; asOf: string } | null = null;
  if (isBinanceSymbol) {
    try {
      const tickerResponse = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=' + encodeURIComponent(providerSymbol), {
        cache: 'no-store', signal: AbortSignal.timeout(900)
      });
      if (tickerResponse.ok) {
        const ticker = await tickerResponse.json();
        const price = Number(ticker?.price);
        if (Number.isFinite(price) && price > 0) liveQuote = { price, source: 'Binance live ticker', asOf: new Date().toISOString() };
      }
    } catch { /* The candle close remains available when ticker access is unavailable. */ }
  }
  return NextResponse.json({ candles, source, symbol, timeframe, asOf: new Date().toISOString(), liveQuote });
}
