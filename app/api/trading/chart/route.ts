import { NextResponse } from 'next/server';
import { notifyDeveloperError } from '@/lib/developer-error-alert';

export const runtime = 'nodejs';

type Market = 'crypto' | 'stocks' | 'forex' | 'commodities' | 'indices' | 'etfs';
type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };

function yahooSymbolCandidates(market: Market, raw: string): string[] {
  const symbol = raw.trim().toUpperCase().replace(/\\s+/g, '');
  if (market === 'commodities' && ['GOLD','XAUUSD'].includes(symbol)) {
    // Yahoo's GC=F intraday history can be unavailable while other gold
    // instruments remain queryable. Keep source symbol explicit in metadata.
    return ['GC=F', '^XAU', 'XAUUSD=X'];
  }
  if (market === 'commodities' && ['SILVER','XAGUSD'].includes(symbol)) return ['SI=F', 'XAGUSD=X'];
  return [yahooSymbol(market, symbol)];
}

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
  '1s': { range: '1d', interval: '1m' }, '1m': { range: '5d', interval: '1m' }, '3m': { range: '5d', interval: '1m' }, '5m': { range: '5d', interval: '5m' }, '15m': { range: '5d', interval: '15m' }, '30m': { range: '1mo', interval: '15m' }, '1h': { range: '1mo', interval: '1h' },
  '4h': { range: '3mo', interval: '1h' }, '6h': { range: '3mo', interval: '1h' }, '8h': { range: '3mo', interval: '1h' }, '12h': { range: '6mo', interval: '1h' }, '1d': { range: '6mo', interval: '1d' }, '3d': { range: '1y', interval: '1d' }, '1w': { range: '5y', interval: '1wk' }, '1M': { range: '10y', interval: '1mo' }
};

const binanceIntervals: Record<string, string> = { '1s': '1s', '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '6h': '6h', '8h': '8h', '12h': '12h', '1d': '1d', '3d': '3d', '1w': '1w', '1M': '1M' };
const coinbaseGranularity: Record<string, number> = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
const okxBars: Record<string, string> = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1Dutc', '1w': '1W' };

async function fetchBinance(symbol: string, timeframe: string, limit = 120): Promise<Candle[] | null> {
  const path = '/api/v3/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + binanceIntervals[timeframe] + '&limit=' + Math.max(120, Math.min(1000, Math.floor(limit)));
  // This network can reach data-api.binance.vision while api.binance.com times out.
  // Try the reachable public data endpoint first and do not race it against blocked hosts.
  const hosts = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com', 'https://api2.binance.com', 'https://api3.binance.com'];
  for (const host of hosts) {
    try {
      const response = await fetch(host + path, { cache: 'no-store', signal: AbortSignal.timeout(host === hosts[0] ? 8000 : 3500) });
      if (!response.ok) {
        console.warn('[market-data] Binance host returned HTTP', response.status, host);
        continue;
      }
      const rows = await response.json();
      if (!Array.isArray(rows)) {
        console.warn('[market-data] Binance host returned a non-array candle payload:', host);
        continue;
      }
      const candles: Candle[] = rows.map((row: any[]) => ({
        time: Math.floor(Number(row[0]) / 1000), open: Number(row[1]), high: Number(row[2]),
        low: Number(row[3]), close: Number(row[4]), volume: Number(row[5])
      })).filter((c: Candle) => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
      if (candles.length) return candles;
      console.warn('[market-data] Binance host returned no valid candles:', host);
    } catch (error) {
      console.warn('[market-data] Binance host request failed:', host, error instanceof Error ? error.message : String(error));
    }
  }
  return null;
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
    })).filter((c: Candle) => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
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


function aggregateCandles(candles: Candle[], bucketSeconds: number, limit: number): Candle[] {
  const buckets = new Map<number, Candle[]>();
  for (const candle of candles) {
    const bucket = Math.floor(candle.time / bucketSeconds) * bucketSeconds;
    const rows = buckets.get(bucket) || [];
    rows.push(candle);
    buckets.set(bucket, rows);
  }
  return [...buckets.entries()].sort((a,b) => a[0]-b[0]).map(([time, rows]) => ({
    time,
    open: rows[0].open,
    high: Math.max(...rows.map(row => row.high)),
    low: Math.min(...rows.map(row => row.low)),
    close: rows[rows.length - 1].close,
    volume: rows.reduce((sum, row) => sum + (row.volume || 0), 0),
  })).slice(-limit);
}

async function fetchYahooFiveMinuteFallback(market: Market, symbol: string, limit: number): Promise<Candle[] | null> {
  // Yahoo sometimes omits the 5m futures series while still serving 1m bars.
  // Aggregate only real 1m OHLCV candles; do not synthesize missing prices.
  const tickers = yahooSymbolCandidates(market, symbol);
  for (const ticker of tickers) {
  for (const host of ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com']) {
    try {
      const response = await fetch(host + '/v8/finance/chart/' + encodeURIComponent(ticker) + '?range=5d&interval=1m', {
        cache: 'no-store',
        headers: { 'User-Agent': 'Mozilla/5.0 SparkToolsAI/1.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) continue;
      const payload = await response.json();
      const result = payload?.chart?.result?.[0];
      const timestamps: number[] = result?.timestamp || [];
      const quote = result?.indicators?.quote?.[0];
      if (!quote || !timestamps.length) continue;
      const minuteCandles: Candle[] = timestamps.map((time, index) => ({
        time,
        open: Number(quote.open?.[index]),
        high: Number(quote.high?.[index]),
        low: Number(quote.low?.[index]),
        close: Number(quote.close?.[index]),
        volume: Number(quote.volume?.[index] || 0),
      })).filter(row => [row.time,row.open,row.high,row.low,row.close].every(Number.isFinite) &&
        row.open > 0 && row.high > 0 && row.low > 0 && row.close > 0);
      if (minuteCandles.length >= 5) return aggregateCandles(minuteCandles, 300, limit);
    } catch { /* Try the next Yahoo host and symbol. */ }
  }
  }
  return null;
}

async function fetchYahoo(market: Market, symbol: string, timeframe: string, limit = 120): Promise<Candle[] | null> {
  const config = yahooIntervals[timeframe];
  const tickers = yahooSymbolCandidates(market, symbol);
  const hosts = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
  for (const ticker of tickers) {
    for (const host of hosts) {
    try {
      const response = await fetch(host + '/v8/finance/chart/' + encodeURIComponent(ticker) + '?range=' + config.range + '&interval=' + config.interval, {
        cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0 SparkToolsAI/1.0' }, signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) continue;
      const payload = await response.json();
      const result = payload?.chart?.result?.[0];
      const timestamps: number[] = result?.timestamp || [];
      const quote = result?.indicators?.quote?.[0];
      if (!quote) continue;
      const candles: Candle[] = timestamps.map((time, index) => ({
        time, open: Number(quote.open?.[index]), high: Number(quote.high?.[index]),
        low: Number(quote.low?.[index]), close: Number(quote.close?.[index]),
        volume: Number(quote.volume?.[index])
      })).filter(c => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
      if (!candles.length) continue;
      if (['30m','3m','4h','6h','8h','12h','3d'].includes(timeframe)) {
        const bucketSize = timeframe === '30m' ? 1800 : timeframe === '3m' ? 180 : timeframe === '4h' ? 14400 : timeframe === '6h' ? 21600 : timeframe === '8h' ? 28800 : timeframe === '12h' ? 43200 : 259200;
        const buckets = new Map<number, Candle[]>();
        for (const candle of candles) {
          const bucket = Math.floor(candle.time / bucketSize) * bucketSize;
          buckets.set(bucket, [...(buckets.get(bucket) || []), candle]);
        }
        return [...buckets.entries()].filter(([, rows]) => rows.length === (timeframe === '30m' ? 2 : timeframe === '3m' ? 3 : timeframe === '4h' ? 4 : timeframe === '6h' ? 6 : timeframe === '8h' ? 8 : timeframe === '12h' ? 12 : 3)).map(([time, rows]) => ({
          time, open: rows[0].open, high: Math.max(...rows.map(x => x.high)),
          low: Math.min(...rows.map(x => x.low)), close: rows[rows.length - 1].close,
          volume: rows.reduce((sum, x) => sum + (x.volume || 0), 0)
        })).slice(-limit);
      }
      return candles.slice(-limit);
    } catch { /* Try the next Yahoo host and symbol. */ }
    }
  }
  return null;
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

  // For crypto, use Binance as the single source of truth for candles.
  // Do not silently mix OHLC from OKX/Coinbase/Yahoo with Binance live prices,
  // indicators, zones or forecasts: a different venue can have different wicks
  // and prices. If Binance is unavailable, return an explicit error instead.
  if (isBinanceSymbol) {
    candles = await fetchBinance(providerSymbol, timeframe, candleLimit);
    if (candles?.length) source = 'Binance Spot OHLCV · ' + providerSymbol;
  } else if (isCrypto) {
    return NextResponse.json({ error: 'This crypto symbol is not supported by the Binance Spot candle feed.', symbol, market, timeframe }, { status: 400 });
  } else {
    candles = await fetchYahoo(market, symbol, timeframe, candleLimit);
    if (candles?.length) source = 'Yahoo Finance chart data';
    if (!candles?.length && market === 'commodities' && timeframe === '5m') {
      candles = await fetchYahooFiveMinuteFallback(market, symbol, candleLimit);
      if (candles?.length) source = 'Yahoo Finance 1m OHLCV aggregated to 5m';
    }
  }

  if (!candles?.length) {
    const error = 'No usable market candles returned by the configured provider for ' + symbol + ' (' + market + ', ' + timeframe + '). Check provider availability, symbol mapping and server HTTPS access.';
    await notifyDeveloperError({
      error,
      source: 'Trading chart market-data provider',
      request,
      status: 502,
      context: { market, symbol, timeframe, provider: isBinanceSymbol ? 'Binance Spot' : 'Yahoo Finance' }
    });
    return NextResponse.json({
      error: 'Market data is temporarily unavailable for ' + symbol + ' (' + timeframe + '). The developer has been notified. Please retry shortly.',
      code: 'MARKET_DATA_UNAVAILABLE',
      symbol, market, timeframe
    }, { status: 502 });
  }
  let liveQuote: { price: number; source: string; asOf: string } | null = null;
  if (isBinanceSymbol) {
    try {
      const tickerResponse = await fetch('https://data-api.binance.vision/api/v3/ticker/price?symbol=' + encodeURIComponent(providerSymbol), {
        cache: 'no-store', signal: AbortSignal.timeout(4000)
      });
      if (tickerResponse.ok) {
        const ticker = await tickerResponse.json();
        const price = Number(ticker?.price);
        if (Number.isFinite(price) && price > 0) liveQuote = { price, source: 'Binance live ticker', asOf: new Date().toISOString() };
      }
    } catch { /* The candle close remains available when ticker access is unavailable. */ }
  }
  const normalizedCandles = [...new Map(candles.map(c => [c.time, c])).values()].sort((a,b) => a.time-b.time);
  return NextResponse.json({ candles: normalizedCandles, candleCount: normalizedCandles.length, source, symbol, timeframe, asOf: new Date().toISOString(), liveQuote });
}
