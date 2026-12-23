'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type TradeSetup = { bias: 'long' | 'short' | 'wait'; entry: number | null; takeProfit: number | null; stopLoss: number | null; riskReward: number | null; rationale: string };
type Zone = { id: string; kind: string; lower: number; upper: number; status: string; score: number; evidence?: string[]; touches?: number; timeframe?: string; origin_time?: number };
type Props = { market: string; symbol: string; timeframe: string; setup?: TradeSetup | null };
type ApiPayload = { error?: string; candles?: Candle[]; source?: string; liveQuote?: { price: number; source: string; asOf: string } | null };
type ForecastItem = { horizon: string; status: string; bias?: string; reference_price?: number; predicted_mid?: number; lower?: number; upper?: number; predicted_return_pct?: number; validation_samples?: number; directional_hit_rate?: number | null; validation_mae_return_pct?: number | null; target_at?: number; forecast_id?: string };
type ForecastPayload = { status?: string; error?: string; forecasts?: ForecastItem[]; model_version?: string; data_as_of?: number; candle_count?: number; model_drift_detected?: boolean; historical_evaluations?: number; forecast_accuracy_note?: string; message?: string };
type Drawing = { id: string; price: number; label: string; color: string };
type Stats = { price: number; change: number; high: number; low: number; volume: number; rsi: number | null; ema20: number | null; ema50: number | null; trend: 'Bullish' | 'Bearish' | 'Sideways'; atr: number };

async function readApiPayload(response: Response): Promise<ApiPayload> {
  const body = await response.text();
  try { return JSON.parse(body) as ApiPayload; }
  catch {
    if (body.trimStart().startsWith('<!DOCTYPE') || body.trimStart().startsWith('<html')) {
      throw new Error(`Chart API returned an HTML page (HTTP ${response.status}). Restart Next.js and check app/api/trading/chart/route.ts.`);
    }
    throw new Error('Chart API returned an invalid response.');
  }
}

function zoneColor(kind: string) {
  if (kind.includes('supply') || kind.includes('bearish')) return '#ef5265';
  if (kind.includes('fvg')) return '#a78bfa';
  if (kind.includes('liquidity')) return '#f5c451';
  if (kind.includes('order_block')) return '#60a5fa';
  return '#31c48d';
}

function analyzerMarket(market: string, symbol: string) {
  if (market === 'forex') return 'forex';
  if (market === 'crypto') return 'crypto';
  if (market === 'commodities') return /WTI|OIL|CL=F|BRENT/i.test(symbol) ? 'oil' : 'gold';
  return null;
}

export default function TradingCandlestickChart({ market, symbol, timeframe, setup = null }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<any>(null);
  const chartLibRef = useRef<any>(null);
  const candleSeriesRef = useRef<any>(null);
  const volumeSeriesRef = useRef<any>(null);
  const lineSeriesRef = useRef<any[]>([]);
  const priceLinesRef = useRef<any[]>([]);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const drawingModeRef = useRef<'none' | 'horizontal'>('none');
  const hasSetDataRef = useRef(false);
  const lastCandleTimeRef = useRef<number | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const candlesRef = useRef<Candle[]>([]);
  candlesRef.current = candles;
  const [source, setSource] = useState('');
  const [liveQuote, setLiveQuote] = useState<{ price: number; source: string; asOf: string } | null>(null);
  const [dataAsOf, setDataAsOf] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [zoneError, setZoneError] = useState('');
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneAnalysis, setZoneAnalysis] = useState<any>(null);
  const [zoneAnalysisAt, setZoneAnalysisAt] = useState('');
  const [forecastData, setForecastData] = useState<ForecastPayload | null>(null);
  const [forecastError, setForecastError] = useState('');
  const [forecastLoading, setForecastLoading] = useState(false);
  const [selectedZone, setSelectedZone] = useState<Zone | null>(null);
  const [showVolume, setShowVolume] = useState(true);
  const [showFib, setShowFib] = useState(false);
  const [showAiOverlays, setShowAiOverlays] = useState(false);
  const [showAdvancedAnalysis, setShowAdvancedAnalysis] = useState(false);
  const [signalToast, setSignalToast] = useState<{ id: string; side: 'buy' | 'sell'; title: string; detail: string } | null>(null);
  const lastAlertedCandleRef = useRef<string>('');
  const [drawingMode, setDrawingMode] = useState<'none' | 'horizontal'>('none');
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [hover, setHover] = useState<{ time: string; price: string } | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [simulatedSide, setSimulatedSide] = useState<'buy' | 'sell' | null>(null);
  const [simulatedEntry, setSimulatedEntry] = useState('');
  const [simulatedTakeProfit, setSimulatedTakeProfit] = useState('');
  const [simulatedStopLoss, setSimulatedStopLoss] = useState('');

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.body.classList.add('trading-fullscreen-open');
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('trading-fullscreen-open');
    };
  }, [isFullscreen]);

  const drawingKey = `sparktools-chart-drawings:${market}:${symbol.toUpperCase()}:${timeframe}`;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(drawingKey) || '[]');
      setDrawings(Array.isArray(saved) ? saved.filter((x: any) => Number.isFinite(x.price) && typeof x.id === 'string') : []);
    } catch { setDrawings([]); }
  }, [drawingKey]);

  useEffect(() => {
    try { localStorage.setItem(drawingKey, JSON.stringify(drawings)); } catch { /* Private browsing may disable storage. */ }
  }, [drawingKey, drawings]);

  useEffect(() => { drawingModeRef.current = drawingMode; }, [drawingMode]);

  useEffect(() => {
    if (!hostRef.current) return;
    let disposed = false;
    let chart: any;
    let candleSeries: any;
    let volumeSeries: any;
    let clickHandler: any;
    let crosshairHandler: any;

    void import('lightweight-charts').then((lib) => {
      if (disposed || !hostRef.current) return;
      chart = lib.createChart(hostRef.current, {
        autoSize: true,
        layout: { background: { type: lib.ColorType.Solid, color: '#080D24' }, textColor: '#aab4ce', fontFamily: 'Inter, ui-sans-serif, system-ui', fontSize: 11 },
        grid: { vertLines: { color: 'rgba(148,163,184,.07)' }, horzLines: { color: 'rgba(148,163,184,.10)' } },
        rightPriceScale: { borderColor: 'rgba(148,163,184,.18)', scaleMargins: { top: .08, bottom: .23 } },
        timeScale: { borderColor: 'rgba(148,163,184,.18)', timeVisible: true, secondsVisible: false, rightOffset: 5, barSpacing: 8, minBarSpacing: 2, tickMarkFormatter: (time: any) => { if (typeof time !== 'number') return String(time); const date = new Date(time * 1000); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Phnom_Penh', ...(timeframe === '1d' || timeframe === '1w' ? { day: '2-digit', month: 'short' } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) }).format(date); } },
        crosshair: { mode: lib.CrosshairMode.Normal, vertLine: { color: '#8b5cf6', width: 1, style: 2, labelBackgroundColor: '#6d28d9' }, horzLine: { color: '#8b5cf6', width: 1, style: 2, labelBackgroundColor: '#6d28d9' } },
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true, axisDoubleClickReset: true }
      });
      candleSeries = chart.addSeries(lib.CandlestickSeries, {
        upColor: '#16a36a', downColor: '#e14d5a', borderUpColor: '#16a36a', borderDownColor: '#e14d5a',
        wickUpColor: '#16a36a', wickDownColor: '#e14d5a', priceLineVisible: true, lastValueVisible: true
      });
      volumeSeries = chart.addSeries(lib.HistogramSeries, {
        priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false
      });
      volumeSeries.priceScale().applyOptions({ scaleMargins: { top: .82, bottom: 0 } });
      chartRef.current = chart;
      chartLibRef.current = lib;
      candleSeriesRef.current = candleSeries;
      volumeSeriesRef.current = volumeSeries;
      const currentCandles = candlesRef.current;
      // Apply candles that may have arrived before the chart library finished loading.
      if (currentCandles.length) {
        candleSeries.setData(currentCandles.map(c => ({ time: c.time as any, open: c.open, high: c.high, low: c.low, close: c.close })));
        volumeSeries.setData(currentCandles.map(c => ({ time: c.time as any, value: c.volume || 0, color: c.close >= c.open ? 'rgba(22,163,106,.42)' : 'rgba(225,77,90,.42)' })));
        lastCandleTimeRef.current = currentCandles[currentCandles.length - 1].time;
        hasSetDataRef.current = true;
        chart.timeScale().fitContent();
      } else {
        hasSetDataRef.current = false;
        lastCandleTimeRef.current = null;
      }
      clickHandler = (param: any) => {
        if (drawingModeRef.current !== 'horizontal' || !param.point || !candleSeriesRef.current) return;
        const price = candleSeriesRef.current.coordinateToPrice(param.point.y);
        if (typeof price !== 'number' || !Number.isFinite(price)) return;
        setDrawings(previous => [...previous, { id: crypto.randomUUID(), price, label: 'Manual level', color: '#f5c451' }]);
        setDrawingMode('none');
      };
      crosshairHandler = (param: any) => {
        if (!param?.point || !param?.time || !candleSeriesRef.current) { setHover(null); return; }
        const candle = param.seriesData?.get(candleSeriesRef.current);
        if (!candle) { setHover(null); return; }
        const date = typeof param.time === 'number' ? new Date(param.time * 1000) : null;
        setHover({ time: date ? date.toLocaleString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour12: false }) + ' (Cambodia)' : String(param.time), price: Number(candle.close).toLocaleString(undefined, { maximumFractionDigits: 6 }) });
      };
      chart.subscribeClick(clickHandler);
      chart.subscribeCrosshairMove(crosshairHandler);
      resizeObserverRef.current = new ResizeObserver(entries => {
        const width = entries[0]?.contentRect.width;
        const height = entries[0]?.contentRect.height;
        if (chart) chart.applyOptions({ ...(width ? { width } : {}), ...(height ? { height } : {}) });
      });
      resizeObserverRef.current.observe(hostRef.current);
      if (candles.length) chart.timeScale().fitContent();
    }).catch(() => setError('The interactive chart library could not be loaded. Please reinstall dependencies and restart Next.js.'));

    return () => {
      disposed = true;
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      if (chart && clickHandler) chart.unsubscribeClick(clickHandler);
      if (chart && crosshairHandler) chart.unsubscribeCrosshairMove(crosshairHandler);
      chart?.remove();
      chartRef.current = null;
      chartLibRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  // Chart is created once per instrument/timeframe. Data is applied in a separate effect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, symbol, timeframe, candles.length > 0]);

  useEffect(() => {
    if (!symbol.trim()) return;
    const controller = new AbortController();
    let firstLoad = true;
    async function load() {
      if (firstLoad) setLoading(true);
      try {
        const response = await fetch('/api/trading/chart?market=' + encodeURIComponent(market) + '&symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe), { cache: 'no-store', signal: controller.signal });
        const data = await readApiPayload(response);
        if (!response.ok) throw new Error(data.error || 'Chart data is unavailable.');
        const next = (data.candles || []).filter(c => [c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)).sort((a,b) => a.time-b.time);
        if (!next.length) throw new Error('The selected provider returned no valid candles.');
        setCandles(next);
        setSource(data.source || 'Public market data');
        setLiveQuote(data.liveQuote || null);
        setDataAsOf(next[next.length - 1].time);
        setLastUpdated(Date.now());
        setError('');
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Chart data is unavailable.');
      } finally {
        firstLoad = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    const refresh = window.setInterval(() => { if (!controller.signal.aborted) void load(); }, market === 'crypto' ? 120_000 : 30_000);
    return () => { window.clearInterval(refresh); controller.abort(); };
  }, [market, symbol, timeframe]);

  useEffect(() => {
    if (market !== 'crypto' || !/^[A-Z0-9]{5,20}$/.test(symbol) ||
        !(symbol.endsWith('USDT') || symbol.endsWith('BTC') || symbol.endsWith('ETH'))) return;
    const interval = timeframe === '1d' ? '1d' : timeframe === '1w' ? '1w' : timeframe;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let reconnectDelay = 1000;
    let disposed = false;
    const streamUrl = 'wss://stream.binance.com:9443/ws/' + symbol.toLowerCase() + '@kline_' + interval;
    const connect = () => {
      if (disposed) return;
      try {
        socket = new WebSocket(streamUrl);
        socket.onopen = () => { reconnectDelay = 1000; setSource('Binance live WebSocket · ' + timeframe); };
        socket.onmessage = event => {
          try {
            const payload = JSON.parse(String(event.data));
            const k = payload?.k;
            if (!k) return;
            const candle: Candle = {
              time: Math.floor(Number(k.t) / 1000),
              open: Number(k.o), high: Number(k.h), low: Number(k.l),
              close: Number(k.c), volume: Number(k.v)
            };
            if (![candle.time,candle.open,candle.high,candle.low,candle.close,candle.volume].every(Number.isFinite)) return;
            setCandles(previous => {
              const next = previous.filter(item => item.time !== candle.time);
              next.push(candle);
              next.sort((a,b) => a.time-b.time);
              return next.slice(-120);
            });
            setLiveQuote({ price: candle.close, source: 'Binance live WebSocket', asOf: new Date().toISOString() });
            setDataAsOf(candle.time);
            setLastUpdated(Date.now());
            setError('');
          } catch { /* Ignore malformed stream messages and keep the last valid candle. */ }
        };
        socket.onerror = () => socket?.close();
        socket.onclose = () => {
          if (disposed) return;
          reconnectTimer = window.setTimeout(connect, reconnectDelay);
          reconnectDelay = Math.min(reconnectDelay * 2, 30000);
        };
      } catch {
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, reconnectDelay);
          reconnectDelay = Math.min(reconnectDelay * 2, 30000);
        }
      }
    };
    connect();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [market, symbol, timeframe]);

  useEffect(() => {
    if (!chartRef.current || !candleSeriesRef.current || !candles.length) return;
    const candleData = (c: Candle) => ({ time: c.time as any, open: c.open, high: c.high, low: c.low, close: c.close });
    const volumeData = (c: Candle) => ({ time: c.time as any, value: c.volume || 0, color: c.close >= c.open ? 'rgba(22,163,106,.42)' : 'rgba(225,77,90,.42)' });
    const previousTime = lastCandleTimeRef.current;
    const latest = candles[candles.length - 1];
    if (!hasSetDataRef.current || previousTime === null || latest.time < previousTime) {
      candleSeriesRef.current.setData(candles.map(candleData));
      volumeSeriesRef.current?.setData(candles.map(volumeData));
      hasSetDataRef.current = true;
      chartRef.current.timeScale().fitContent();
    } else {
      const overlap = candles.find(c => c.time === previousTime);
      if (overlap) {
        candleSeriesRef.current.update(candleData(overlap));
        volumeSeriesRef.current?.update(volumeData(overlap));
      }
      candles.filter(c => c.time > previousTime).forEach(c => {
        candleSeriesRef.current.update(candleData(c));
        volumeSeriesRef.current?.update(volumeData(c));
      });
    }
    lastCandleTimeRef.current = latest.time;
    volumeSeriesRef.current?.applyOptions({ visible: showVolume });
  }, [candles, showVolume]);

  const stats = useMemo<Stats | null>(() => {
    if (!candles.length) return null;
    const closes = candles.map(c => c.close);
    const latest = candles[candles.length - 1];
    const first = candles[0];
    const ema = (period: number) => {
      if (closes.length < period) return null;
      const multiplier = 2 / (period + 1);
      return closes.slice(1).reduce((value, close) => value + (close - value) * multiplier, closes[0]);
    };
    let rsi: number | null = null;
    if (closes.length > 14) {
      let gains = 0, losses = 0;
      for (let i = closes.length - 14; i < closes.length; i++) { const delta = closes[i] - closes[i - 1]; if (delta > 0) gains += delta; else losses -= delta; }
      const averageGain = gains / 14, averageLoss = losses / 14;
      rsi = averageLoss === 0 ? 100 : 100 - (100 / (1 + averageGain / averageLoss));
    }
    const ema20 = ema(20), ema50 = ema(50);
    const trend = ema20 !== null && ema50 !== null && latest.close > ema20 && ema20 > ema50 ? 'Bullish' : ema20 !== null && ema50 !== null && latest.close < ema20 && ema20 < ema50 ? 'Bearish' : 'Sideways';
    const ranges = candles.slice(-15).map((c, i, arr) => { const previous = arr[i - 1]?.close ?? c.close; return Math.max(c.high-c.low, Math.abs(c.high-previous), Math.abs(c.low-previous)); });
    return { price: latest.close, change: first.close ? ((latest.close-first.close)/first.close)*100 : 0, high: Math.max(...candles.map(c=>c.high)), low: Math.min(...candles.map(c=>c.low)), volume: latest.volume || 0, rsi, ema20, ema50, trend, atr: ranges.reduce((a,b)=>a+b,0)/Math.max(1,ranges.length) };
  }, [candles]);

  const prediction = useMemo(() => {
    if (!candles.length || !stats || candles.length < 20) return null;
    const completed = candles.slice(0, -1);
    if (completed.length < 20) return null;
    const latest = completed[completed.length - 1];
    const closes = completed.map(c => c.close);
    const ema = (period: number) => {
      if (closes.length < period) return null;
      const alpha = 2 / (period + 1);
      return closes.slice(1).reduce((value, close) => value + alpha * (close - value), closes[0]);
    };
    const fast = ema(9), slow = ema(21);
    const momentum = latest.close - completed[Math.max(0, completed.length - 4)].close;
    const directionScore = (fast !== null && slow !== null && fast > slow ? 1 : fast !== null && slow !== null && fast < slow ? -1 : 0)
      + (momentum > 0 ? 1 : momentum < 0 ? -1 : 0)
      + (stats.rsi !== null && stats.rsi > 55 ? 1 : stats.rsi !== null && stats.rsi < 45 ? -1 : 0);
    const bias = directionScore >= 2 ? 'bullish' as const : directionScore <= -2 ? 'bearish' as const : 'neutral' as const;
    const volatility = Math.max(stats.atr, Math.abs(latest.close) * 0.0001);
    const drift = bias === 'bullish' ? volatility * 0.55 : bias === 'bearish' ? -volatility * 0.55 : 0;
    const center = latest.close + drift;
    const band = volatility * 1.5;
    const intervalSeconds: Record<string, number> = { '5m':300, '15m':900, '30m':1800, '1h':3600, '4h':14400, '1d':86400, '1w':604800 };
    return {
      bias, reference: latest.close, center,
      lower: center - band, upper: center + band,
      horizon: 'next 5 ' + timeframe + ' candles',
      evidence: [
        'EMA 9 / 21: ' + (fast !== null && slow !== null ? (fast > slow ? 'bullish alignment' : fast < slow ? 'bearish alignment' : 'flat') : 'not available'),
        'Recent momentum: ' + (momentum > 0 ? 'positive' : momentum < 0 ? 'negative' : 'flat'),
        'RSI (14): ' + (stats.rsi === null ? 'unavailable' : stats.rsi.toFixed(1))
      ],
      futureTime: latest.time + (intervalSeconds[timeframe] || 300) * 5
    };
  }, [candles, stats, timeframe]);

  const addPriceLine = useCallback((price: number, title: string, color: string, lineStyle = 2) => {
    if (!candleSeriesRef.current || !Number.isFinite(price)) return;
    const line = candleSeriesRef.current.createPriceLine({ price, color, lineWidth: 1, lineStyle, axisLabelVisible: true, title });
    priceLinesRef.current.push(line);
  }, []);

  useEffect(() => {
    if (!candleSeriesRef.current || !candles.length) return;
    priceLinesRef.current.forEach(line => candleSeriesRef.current.removePriceLine(line));
    priceLinesRef.current = [];
    lineSeriesRef.current.forEach(series => chartRef.current?.removeSeries(series));
    lineSeriesRef.current = [];
    if (showFib) {
      const highIndex = candles.reduce((best,c,i,all) => c.high > all[best].high ? i : best,0);
      const lowIndex = candles.reduce((best,c,i,all) => c.low < all[best].low ? i : best,0);
      const high = candles[highIndex].high, low = candles[lowIndex].low;
      const down = highIndex < lowIndex;
      [0,.236,.382,.5,.618,.786,1].forEach(r => {
        const price = down ? high-(high-low)*r : low+(high-low)*r;
        addPriceLine(price, (r*100).toFixed(1)+'% Fib', r >= .618 && r <= .786 ? '#d8c58b' : '#8290a8', 3);
      });
      [1.272,1.618].forEach(r => {
        const price = down ? low-(high-low)*(r-1) : low+(high-low)*r;
        addPriceLine(price, (r*100).toFixed(1)+'% Fib extension', '#9b8ac7', 3);
      });
      if (chartLibRef.current && chartRef.current) {
        const from = down ? candles[highIndex] : candles[lowIndex];
        const to = down ? candles[lowIndex] : candles[highIndex];
        const trend = chartRef.current.addSeries(chartLibRef.current.LineSeries, { color: '#a9b5ca', lineWidth: 2, lineStyle: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
        trend.setData([{ time: from.time as any, value: down ? high : low }, { time: to.time as any, value: down ? low : high }]);
        lineSeriesRef.current.push(trend);
      }
    }
    const readyForecasts = (forecastData?.forecasts || []).filter(item => item.status === 'READY' && Number.isFinite(item.predicted_mid));
    if (readyForecasts.length && chartRef.current && chartLibRef.current?.LineSeries) {
      const ordered = ['15m','1h','4h','24h'].map(h => readyForecasts.find(item => item.horizon === h)).filter(Boolean) as ForecastItem[];
      const points = [{ time: candles[candles.length-1].time as any, value: candles[candles.length-1].close }, ...ordered.map(item => ({ time: item.target_at as any, value: item.predicted_mid as number }))].sort((a,b) => Number(a.time)-Number(b.time));
      const path = chartRef.current.addSeries(chartLibRef.current.LineSeries, { color: '#a78bfa', lineWidth: 2, lineStyle: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: true, title: 'MODEL PATH' });
      path.setData(points);
      lineSeriesRef.current.push(path);
      ordered.forEach(item => {
        addPriceLine(item.lower as number, item.horizon.toUpperCase()+' LOWER RANGE', '#64748b', 3);
        addPriceLine(item.upper as number, item.horizon.toUpperCase()+' UPPER RANGE', '#64748b', 3);
      });
    }
    if (prediction) {
      addPriceLine(prediction.upper, '5-CANDLE RANGE HIGH', '#8b9bb8', 3);
      addPriceLine(prediction.lower, '5-CANDLE RANGE LOW', '#8b9bb8', 3);
      addPriceLine(prediction.center, 'MODEL SCENARIO', prediction.bias === 'bullish' ? '#31c48d' : prediction.bias === 'bearish' ? '#ef5265' : '#94a3b8', 2);
    }
    if (showAiOverlays) {
      if (zoneAnalysis) {
        (zoneAnalysis.support_levels || []).forEach((price: number) => addPriceLine(price, 'SWING SUPPORT', '#31c48d', 3));
        (zoneAnalysis.resistance_levels || []).forEach((price: number) => addPriceLine(price, 'SWING RESISTANCE', '#ef5265', 3));
        (zoneAnalysis.liquidity_levels || []).forEach((item: any) => addPriceLine(item.price, item.side === 'buy_side' ? 'BUY-SIDE LIQUIDITY' : 'SELL-SIDE LIQUIDITY', '#f5c451', 2));
        if (zoneAnalysis.previous_day) { addPriceLine(zoneAnalysis.previous_day.high, 'PDH', '#d6b65b', 2); addPriceLine(zoneAnalysis.previous_day.low, 'PDL', '#d6b65b', 2); }
        if (zoneAnalysis.previous_week) { addPriceLine(zoneAnalysis.previous_week.high, 'PWH', '#a78bfa', 2); addPriceLine(zoneAnalysis.previous_week.low, 'PWL', '#a78bfa', 2); }
        if (zoneAnalysis.dealing_range?.equilibrium) addPriceLine(zoneAnalysis.dealing_range.equilibrium, 'EQUILIBRIUM', '#94a3b8', 3);
      }
      zones.slice(0, 30).forEach(zone => {
        const color = zoneColor(zone.kind);
        addPriceLine(zone.lower, zone.kind.replaceAll('_',' ').toUpperCase()+' L', color, 2);
        addPriceLine(zone.upper, zone.kind.replaceAll('_',' ').toUpperCase()+' H', color, 2);
      });
      if (simulatedSide) {
        const entry = Number(simulatedEntry), target = Number(simulatedTakeProfit), stop = Number(simulatedStopLoss);
        if (Number.isFinite(entry)) addPriceLine(entry, simulatedSide === 'buy' ? 'SIM BUY ENTRY' : 'SIM SELL ENTRY', '#36c9bd', 0);
        if (Number.isFinite(target)) addPriceLine(target, 'SIM TAKE PROFIT', '#31c48d', 0);
        if (Number.isFinite(stop)) addPriceLine(stop, 'SIM STOP LOSS', '#ef5265', 0);
      }
      if (setup && setup.bias !== 'wait') {
        if (setup.entry !== null) addPriceLine(setup.entry, 'AI ENTRY', '#36c9bd', 0);
        if (setup.stopLoss !== null) addPriceLine(setup.stopLoss, 'AI STOP', '#ef5265', 0);
        if (setup.takeProfit !== null) addPriceLine(setup.takeProfit, 'AI TARGET', '#31c48d', 0);
      }
    }
    drawings.forEach(drawing => addPriceLine(drawing.price, drawing.label, drawing.color, 0));
  }, [candles, zones, zoneAnalysis, setup, showFib, showAiOverlays, drawings, addPriceLine, simulatedSide, simulatedEntry, simulatedTakeProfit, simulatedStopLoss, prediction, forecastData]);

  useEffect(() => {
    const selectedMarket = analyzerMarket(market, symbol);
    if (!selectedMarket || !['5m','15m','1h','4h','1d'].includes(timeframe)) { setZones([]); setZoneAnalysis(null); setZoneAnalysisAt(''); setZoneError(''); return; }
    const controller = new AbortController();
    async function loadZones() {
      try {
        const response = await fetch('/api/future-trade-zones?market='+selectedMarket+'&symbol='+encodeURIComponent(symbol)+'&timeframe='+timeframe,{cache:'no-store',signal:controller.signal});
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Zone analysis is unavailable.');
        setZones(Array.isArray(data.zones) ? data.zones : []);
        setZoneAnalysis(data);
        setZoneAnalysisAt(data.analysis_at || '');
        setZoneError('');
      } catch(e) {
        if (!controller.signal.aborted) { setZoneError(e instanceof Error ? e.message : 'Zone analysis is unavailable.'); setZoneAnalysis(null); setZones([]); }
      }
    }
    void loadZones();
    const refresh = window.setInterval(() => { if (!controller.signal.aborted) void loadZones(); }, 60_000);
    return () => { window.clearInterval(refresh); controller.abort(); };
  }, [market, symbol, timeframe]);

  useEffect(() => {
    if (!candles.length) return;
    const controller = new AbortController();
    let timer: number | null = null;
    const loadForecast = async () => {
      setForecastLoading(true);
      try {
        const response = await fetch('/api/trading/forecast?market=' + encodeURIComponent(market) + '&symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe), { cache: 'no-store', signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Forecast engine unavailable.');
        if (!controller.signal.aborted) { setForecastData(data); setForecastError(''); }
      } catch (error) {
        if (!controller.signal.aborted) setForecastError(error instanceof Error ? error.message : 'Forecast engine unavailable.');
      } finally { if (!controller.signal.aborted) setForecastLoading(false); }
    };
    void loadForecast();
    timer = window.setInterval(() => { if (!controller.signal.aborted) void loadForecast(); }, 5 * 60 * 1000);
    return () => { controller.abort(); if (timer !== null) window.clearInterval(timer); };
  }, [market, symbol, timeframe, candles.length]);

  const fiveMinuteSignal = useMemo(() => {
    if (timeframe !== '5m' || candles.length < 3) return null;
    // Ignore the newest candle because most providers include the still-forming candle.
    const previous = candles[candles.length - 3];
    const completed = candles[candles.length - 2];
    if (!previous || !completed || completed.time <= previous.time) return null;
    const bullishBreakout = completed.close > completed.open && completed.close > previous.high;
    const bearishBreakdown = completed.close < completed.open && completed.close < previous.low;
    if (!bullishBreakout && !bearishBreakdown) return null;
    return {
      id: String(completed.time),
      side: bullishBreakout ? 'buy' as const : 'sell' as const,
      title: bullishBreakout ? 'BUY SETUP WATCH' : 'SELL / DOWNSIDE RISK',
      detail: bullishBreakout
        ? 'A completed 5-minute candle closed above the previous candle high. Wait for your own confirmation and manage risk.'
        : 'A completed 5-minute candle closed below the previous candle low. Downside momentum may continue; avoid rushing into a long position.'
    };
  }, [candles, timeframe]);

  useEffect(() => {
    if (!fiveMinuteSignal) return;
    // Establish a baseline on initial load; only alert on a newly completed candle afterwards.
    if (!lastAlertedCandleRef.current) {
      lastAlertedCandleRef.current = fiveMinuteSignal.id;
      return;
    }
    if (lastAlertedCandleRef.current === fiveMinuteSignal.id) return;
    lastAlertedCandleRef.current = fiveMinuteSignal.id;
    setSignalToast(fiveMinuteSignal);
    const timer = window.setTimeout(() => setSignalToast(current => current?.id === fiveMinuteSignal.id ? null : current), 9000);
    return () => window.clearTimeout(timer);
  }, [fiveMinuteSignal]);

  const stale = dataAsOf ? (Date.now()/1000-dataAsOf) > (timeframe === '5m' ? 15*60 : timeframe === '15m' ? 45*60 : timeframe === '30m' ? 90*60 : timeframe === '1h' ? 3*3600 : timeframe === '4h' ? 12*3600 : timeframe === '1w' ? 10*86400 : 48*3600) : false;
  const priceLabel = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6 });

  function removeDrawing(id: string) { setDrawings(previous => previous.filter(item => item.id !== id)); }
  function clearDrawings() { setDrawings([]); }
  function resetZoom() { chartRef.current?.timeScale().fitContent(); chartRef.current?.priceScale('right').applyOptions({ autoScale: true }); }
  function createSimulatedPosition(side: 'buy' | 'sell') {
    if (!stats) return;
    const entry = stats.price;
    const risk = Math.max(stats.atr || 0, Math.abs(entry) * 0.001);
    const stop = side === 'buy' ? entry - risk : entry + risk;
    const target = side === 'buy' ? entry + risk * 2 : entry - risk * 2;
    setSimulatedSide(side);
    setSimulatedEntry(String(Number(entry.toFixed(6))));
    setSimulatedStopLoss(String(Number(stop.toFixed(6))));
    setSimulatedTakeProfit(String(Number(target.toFixed(6))));
  }
  function clearSimulatedPosition() {
    setSimulatedSide(null);
    setSimulatedEntry('');
    setSimulatedTakeProfit('');
    setSimulatedStopLoss('');
  }

  return <section className={'trading-chart-panel trading-chart-terminal professional-trading-desk' + (isFullscreen ? ' professional-trading-desk-fullscreen' : '')}>
    <div className="trading-chart-head">
      <div><p className="eyebrow">MARKET TERMINAL · {market.toUpperCase()}</p><h3>{symbol.toUpperCase()} <span>{timeframe.toUpperCase()}</span></h3><small>{source || 'Waiting for market provider'} · {candles.length} candles · {lastUpdated ? 'Updated '+new Date(lastUpdated).toLocaleTimeString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour12: false })+' Cambodia time' : 'Not updated'}</small></div>
      <div className="professional-chart-head-actions">
        <div className="trading-chart-legend"><span><i className="buy"/> BULLISH</span><span><i className="sell"/> BEARISH</span></div>
        <button type="button" className="professional-fullscreen-toggle" onClick={() => setIsFullscreen(value => !value)} aria-label={isFullscreen ? 'Exit full screen chart' : 'Expand chart to full screen'} title={isFullscreen ? 'Exit full screen (Esc)' : 'Full screen chart'}>
          {isFullscreen ? '⤢ Exit full screen' : '⛶ Full screen'}
        </button>
      </div>
    </div>
    {stale && <div className="trading-chart-state warning">Market candles may be stale. Latest candle: {dataAsOf ? new Date(dataAsOf*1000).toLocaleString() : 'unknown'}. Refreshing does not guarantee a live feed.</div>}
    {stats && <div className="trading-auto-stats trading-auto-stats-terminal">
      <div><small>{liveQuote ? 'LIVE TICKER PRICE' : 'LATEST CANDLE CLOSE'}</small><strong>{priceLabel(liveQuote?.price ?? stats.price)}</strong><em className={liveQuote ? 'positive' : stats.change>=0?'positive':'negative'}>{liveQuote ? 'Live snapshot · Binance' : (stats.change>=0?'+':'')+stats.change.toFixed(2)+'% loaded period'}</em><em>{liveQuote ? new Date(liveQuote.asOf).toLocaleTimeString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour12: false })+' Cambodia time' : 'Ticker unavailable; showing candle close'}</em></div>
      <div><small>PERIOD HIGH / LOW</small><strong>{priceLabel(stats.high)} / {priceLabel(stats.low)}</strong><em>Loaded candles</em></div>
      <div><small>RSI (14)</small><strong>{stats.rsi===null?'—':stats.rsi.toFixed(1)}</strong><em>{stats.rsi===null?'Insufficient data':stats.rsi>=70?'Upper momentum zone':stats.rsi<=30?'Lower momentum zone':'Neutral range'}</em></div>
      <div><small>EMA 20 / 50</small><strong>{stats.ema20===null||stats.ema50===null?'—':priceLabel(stats.ema20)+' / '+priceLabel(stats.ema50)}</strong><em className={stats.trend.toLowerCase()}>{stats.trend} trend estimate</em></div>
      <div><small>ATR (14) / VOLUME</small><strong>{priceLabel(stats.atr)} / {stats.volume?stats.volume.toLocaleString(undefined,{maximumFractionDigits:2}):'—'}</strong><em>Volatility / latest candle</em></div>
    </div>}
    <div className="trading-position-toolbar professional-position-toolbar">
      <div><b>POSITION TOOL · SIMULATION ONLY</b><small>Build a visual BUY / SELL risk map from the latest loaded candle. No broker orders are sent.</small></div>
      <div className="trading-position-side">
        <button type="button" className={simulatedSide==='buy'?'active long':''} disabled={!stats} onClick={()=>createSimulatedPosition('buy')}>BUY / LONG</button>
        <button type="button" className={simulatedSide==='sell'?'active short':''} disabled={!stats} onClick={()=>createSimulatedPosition('sell')}>SELL / SHORT</button>
      </div>
    </div>
    {simulatedSide && <div className="trading-chart-levels trading-chart-levels-terminal professional-sim-levels">
      <label>ENTRY<input type="number" value={simulatedEntry} onChange={e=>setSimulatedEntry(e.target.value)} step="any"/></label>
      <label>TAKE PROFIT<input type="number" value={simulatedTakeProfit} onChange={e=>setSimulatedTakeProfit(e.target.value)} step="any"/></label>
      <label>STOP LOSS<input type="number" value={simulatedStopLoss} onChange={e=>setSimulatedStopLoss(e.target.value)} step="any"/></label>
      <button type="button" onClick={clearSimulatedPosition}>Clear position</button>
    </div>}
    {signalToast && <div className={'professional-signal-toast '+signalToast.side} role="status" aria-live="polite">
      <span className="professional-signal-toast-icon">{signalToast.side === 'buy' ? '↗' : '↘'}</span>
      <span><strong>{signalToast.title}</strong><small>{signalToast.detail}</small></span>
      <button type="button" onClick={() => setSignalToast(null)} aria-label="Dismiss alert">×</button>
    </div>}
    <div className="professional-prediction-card">
      <div className="professional-prediction-heading"><span>✦ AI MARKET OUTLOOK</span><b className={prediction?.bias || 'neutral'}>{prediction ? prediction.bias.toUpperCase() : 'COLLECTING DATA'}</b></div>
      {prediction ? <>
        <strong className="professional-prediction-range">{priceLabel(prediction.lower)} – {priceLabel(prediction.upper)}</strong>
        <small>Indicative range for the {prediction.horizon}; reference close {priceLabel(prediction.reference)}. This is a scenario estimate, not a guaranteed target.</small>
        <div className="professional-prediction-evidence">{prediction.evidence.map(item=><span key={item}>{item}</span>)}</div>
      </> : <small>At least 20 valid candles are required to calculate a basic technical outlook.</small>}
    </div>
    <div className="professional-forecast-panel">
      <div className="professional-forecast-header"><div><strong>✦ PREDICTIVE MARKET INTELLIGENCE</strong><small>Ridge OHLCV model · chronological walk-forward validation</small></div><span>{forecastLoading ? 'UPDATING' : forecastData?.status || 'WAITING'}</span></div>
      {forecastError && <p className="professional-forecast-error">{forecastError}</p>}
      {forecastData?.message && <p>{forecastData.message}</p>}
      <div className="professional-forecast-grid">
        {(forecastData?.forecasts || []).map(item => <div className="professional-forecast-item" key={item.horizon}>
          <small>{item.horizon} outlook</small>
          {item.status === 'READY' ? <>
            <b className={item.bias || 'neutral'}>{(item.bias || 'neutral').toUpperCase()}</b>
            <strong>{priceLabel(item.lower as number)} – {priceLabel(item.upper as number)}</strong>
            <span>Model midpoint {priceLabel(item.predicted_mid as number)}</span>
            <span>Return estimate {Number(item.predicted_return_pct).toFixed(3)}%</span>
            <span>Walk-forward samples {item.validation_samples ?? 0}</span>
            {item.directional_hit_rate !== null && item.directional_hit_rate !== undefined && <span>Historical directional hit rate {(item.directional_hit_rate*100).toFixed(1)}% · not a probability</span>}
          </> : <span>{item.status === 'UNSUPPORTED_RESOLUTION' ? 'Use a smaller chart timeframe' : 'More history required'}</span>}
        </div>)}
      </div>
      {forecastData && <small className="professional-forecast-footnote">{forecastData.candle_count || 0} historical candles · {forecastData.historical_evaluations || 0} matured forecasts evaluated · {forecastData.model_drift_detected ? 'Model drift warning: recent error is elevated.' : 'No drift threshold breached.'} {forecastData.forecast_accuracy_note || ''}</small>}
      <small className="professional-forecast-footnote">Forecast bands are empirical residual ranges, not calibrated probabilities or guaranteed prices. Purple line is a hypothetical model path; existing supply/demand zones remain separate technical analysis.</small>
    </div>
    <div className="professional-signal-status">
      <span className={timeframe === '5m' ? 'active' : ''}>{timeframe === '5m' ? '5-minute candle alerts active' : 'Select 5m for candle breakout alerts'}</span>
      {fiveMinuteSignal && <b className={fiveMinuteSignal.side}>{fiveMinuteSignal.title}</b>}
    </div>
    <div className="professional-chart-toolbar">
      <button type="button" className={showVolume?'active':''} onClick={()=>setShowVolume(v=>!v)}>Volume</button>
      <button type="button" className={showAdvancedAnalysis?'active':''} onClick={()=>setShowAdvancedAnalysis(v=>!v)}>{showAdvancedAnalysis ? 'Hide analysis tools' : 'Advanced analysis'}</button>
      <button type="button" onClick={resetZoom}>Reset zoom</button>
    </div>
    {showAdvancedAnalysis && <div className="professional-chart-toolbar professional-advanced-tools">
      <button type="button" className={showFib?'active':''} onClick={()=>setShowFib(v=>!v)}>Fibonacci</button>
      <button type="button" className={showAiOverlays?'active':''} onClick={()=>setShowAiOverlays(v=>!v)}>AI overlays</button>
      <button type="button" className={drawingMode==='horizontal'?'active':''} onClick={()=>setDrawingMode(v=>v==='horizontal'?'none':'horizontal')}>＋ Horizontal line</button>
      <button type="button" onClick={clearDrawings}>Clear drawings</button>
    </div>}
    {drawingMode==='horizontal' && <p className="trading-chart-state">Click on the chart to place a saved horizontal price level.</p>}
    <div className="professional-chart-readout">{hover ? <span>Crosshair · {hover.time} · Close {hover.price}</span> : <span>Crosshair ready · Scroll to zoom · Drag to pan</span>}<span>{zoneAnalysisAt ? 'Zone analysis '+new Date(zoneAnalysisAt).toLocaleTimeString() : 'Zone engine not connected'}</span></div>
    {loading && !candles.length ? <div className="trading-chart-state">Loading verified market candles…</div> : error && !candles.length ? <div className="trading-chart-state error">{error}</div> : <div ref={hostRef} className="professional-chart-canvas" role="img" aria-label={symbol+' interactive candlestick chart'} />}
    {error && candles.length>0 && <p className="trading-chart-state warning">Refresh warning: {error}. Showing the last successfully loaded candles.</p>}
    {showAdvancedAnalysis && <>
    <div className="professional-drawings-list">{drawings.map(d=><span key={d.id}>{d.label}: {priceLabel(d.price)} <button type="button" onClick={()=>removeDrawing(d.id)} aria-label="Delete drawing">×</button></span>)}</div>
    <div className="professional-zone-panel">
      <div className="professional-zone-heading"><div><p className="eyebrow">SMART MONEY CONCEPTS</p><strong>Detected zones and liquidity</strong></div><small>{zones.length} zones · heuristic scores, not probabilities</small></div>
      {zoneError && <p className="trading-chart-state warning">{zoneError}</p>}
      {!zoneError && !zones.length && <p className="professional-zone-empty">No zones returned yet. The zone engine needs a configured FastAPI service and valid market candles.</p>}
      <div className="professional-zone-grid">{zones.slice(0,12).map(zone=><button type="button" key={zone.id} className={'professional-zone-card '+(selectedZone?.id===zone.id?'selected':'')} onClick={()=>setSelectedZone(zone)}><span style={{color:zoneColor(zone.kind)}}>{zone.kind.replaceAll('_',' ').toUpperCase()}</span><b>{priceLabel(zone.lower)} – {priceLabel(zone.upper)}</b><small>Score {zone.score}/100 · {zone.status} · {zone.touches||0} touches</small></button>)}</div>
      {zoneAnalysis?.scenarios && <div className="professional-scenarios">{(['bullish','bearish','neutral'] as const).map(key=>{ const scenario=zoneAnalysis.scenarios[key]; return <article key={key}><strong className={key}>{key.toUpperCase()} SCENARIO</strong><p>{typeof scenario==='string'?scenario:scenario?('Entry '+(scenario.entry_zone?priceLabel(scenario.entry_zone.lower)+' – '+priceLabel(scenario.entry_zone.upper):'—')+' · Stop '+(scenario.stop_loss!==undefined?priceLabel(scenario.stop_loss):'—')+' · R:R '+(scenario.risk_reward??'—')):'No validated setup returned.'}</p>{scenario?.basis?.map((item:string)=><small key={item}>{item}</small>)}</article>; })}</div>}
      {selectedZone && <div className="professional-zone-detail"><button type="button" onClick={()=>setSelectedZone(null)}>Close ×</button><strong>{selectedZone.kind.replaceAll('_',' ').toUpperCase()}</strong><p>Range: {priceLabel(selectedZone.lower)} – {priceLabel(selectedZone.upper)} · Score: {selectedZone.score}/100 · Status: {selectedZone.status} · Timeframe: {selectedZone.timeframe||timeframe}</p><p>Touches: {selectedZone.touches||0}. This score is a technical confluence heuristic, not a probability or prediction.</p>{selectedZone.evidence?.map(item=><small key={item}>{item}</small>)}</div>}
    </div>

    </>}
    <div className="trading-ai-setup-card">
      <div className="trading-ai-setup-title"><span>✦ AI TRADE ANALYSIS</span><strong className={setup?.bias==='long'?'buy':setup?.bias==='short'?'sell':'wait'}>{setup?setup.bias.toUpperCase():'AWAITING ANALYSIS'}</strong></div>
      <p>{setup?.rationale||'Ask the analyst to review this instrument. A setup is shown only when the existing analysis API returns one.'}</p>
      {setup&&setup.bias!=='wait'&&setup.entry!==null&&setup.takeProfit!==null&&setup.stopLoss!==null&&<div className="trading-ai-setup-levels"><span>ENTRY <b>{priceLabel(setup.entry)}</b></span><span>TAKE PROFIT <b className="buy">{priceLabel(setup.takeProfit)}</b></span><span>STOP LOSS <b className="sell">{priceLabel(setup.stopLoss)}</b></span><span>R:R <b>1:{setup.riskReward??'—'}</b></span></div>}
    </div>
    <p className="trading-chart-footnote">Market data comes from the existing public-provider API and may be delayed. AI zones are calculated from returned OHLCV candles. No synthetic live prices, broker connection or automatic order execution.</p>
  </section>;
}
