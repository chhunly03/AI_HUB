--- FILE: components/trading-candlestick-chart.tsx ---
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type TradeSetup = { bias: 'long' | 'short' | 'wait'; entry: number | null; takeProfit: number | null; stopLoss: number | null; riskReward: number | null; rationale: string };
type Zone = { id: string; kind: string; lower: number; upper: number; status: string; score: number; evidence?: string[]; touches?: number; timeframe?: string; origin_time?: number };
type Props = { market: string; symbol: string; timeframe: string; setup?: TradeSetup | null; forecast?: ForecastPayload | null; forecastLoading?: boolean; forecastError?: string };
type ApiPayload = { error?: string; candles?: Candle[]; source?: string; liveQuote?: { price: number; source: string; asOf: string } | null };
type ForecastItem = { horizon: string; status: string; bias?: string; reference_price?: number; predicted_mid?: number; lower?: number; upper?: number; predicted_return_pct?: number; validation_samples?: number; directional_hit_rate?: number | null; validation_mae_return_pct?: number | null; target_at?: number; forecast_id?: string };
type ForecastPathPoint = { step: number; time: number; predicted_mid: number; lower: number; upper: number; validation_samples: number };
type ForecastPayload = { status?: string; error?: string; forecast_path?: ForecastPathPoint[]; path_note?: string; forecasts?: ForecastItem[]; model_version?: string; data_as_of?: number; candle_count?: number; model_drift_detected?: boolean; historical_evaluations?: number; forecast_accuracy_note?: string; message?: string };
type Drawing = { id: string; price: number; label: string; color: string };
type AnalystResult = { decision: 'BULLISH' | 'BEARISH' | 'WAIT'; score_points: Record<string, number>; score_disclaimer: string; analysis_at: string; data_as_of: string; primary_indicators: { trend: string; momentum: string; rsi_14: number; ema_9: number; ema_21: number; atr_14: number; volume_ratio: number | null; structure: string; latest_close: number; latest_candle_time: number }; zone_analysis?: any; zone_confluence: boolean; setup?: { reference_entry: number; stop_loss: number; take_profit_1: number; take_profit_2: number; risk_reward_tp1: number; risk_reward_tp2: number; note: string } | null; evidence: string[]; risk_notice: string };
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

export default function TradingCandlestickChart({ market, symbol, timeframe, setup = null, forecast = null, forecastLoading = false, forecastError = '' }: Props) {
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
  const [analystResult, setAnalystResult] = useState<AnalystResult | null>(null);
  const [analystLoading, setAnalystLoading] = useState(false);
  const [analystError, setAnalystError] = useState('');
  const [zoneAnalysisAt, setZoneAnalysisAt] = useState('');
  const forecastData = forecast;
  const [selectedZone, setSelectedZone] = useState<Zone | null>(null);
  const [showVolume, setShowVolume] = useState(true);
  const [showFib, setShowFib] = useState(false);
  const [showAiOverlays, setShowAiOverlays] = useState(false);
  const [showAdvancedAnalysis, setShowAdvancedAnalysis] = useState(false);
  const [showTechnicalIndicators, setShowTechnicalIndicators] = useState(false);
  const [signalToast, setSignalToast] = useState<{ id: string; side: 'buy' | 'sell'; title: string; detail: string } | null>(null);
  const lastAlertedCandleRef = useRef<string>('');
  const lastForecastAlertRef = useRef<string>('');
  const [drawingMode, setDrawingMode] = useState<'none' | 'horizontal'>('none');
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [hover, setHover] = useState<{ time: string; price: string } | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [simulatedSide, setSimulatedSide] = useState<'buy' | 'sell' | null>(null);
  const [simulatedEntry, setSimulatedEntry] = useState('');
  const [simulatedTakeProfit, setSimulatedTakeProfit] = useState('');
  const [simulatedStopLoss, setSimulatedStopLoss] = useState('');

  // AI interactive prompt line graph mode state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGraphResponse, setAiGraphResponse] = useState<{ timestamps: string[]; values: number[]; label?: string } | null>(null);
  const [aiGraphLoading, setAiGraphLoading] = useState(false);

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
        timeScale: { borderColor: 'rgba(148,163,184,.18)', timeVisible: true, secondsVisible: false, rightOffset: 6, barSpacing: 12, minBarSpacing: 3, tickMarkFormatter: (time: any) => { if (typeof time !== 'number') return String(time); const date = new Date(time * 1000); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Phnom_Penh', ...(timeframe === '1d' || timeframe === '1w' ? { day: '2-digit', month: 'short' } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) }).format(date); } },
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
        requestAnimationFrame(() => {
          if (disposed || !chartRef.current) return;
          chart.timeScale().applyOptions({ rightOffset: 7, barSpacing: 9, minBarSpacing: 3 });
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, currentCandles.length - 90),
            to: currentCandles.length + 8,
          });
        });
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, symbol, timeframe, candles.length > 0]);

  useEffect(() => {
    if (!symbol.trim()) return;
    const controller = new AbortController();
    let firstLoad = true;
    async function load() {
      if (firstLoad) setLoading(true);
      try {
        const response = await fetch('/api/trading/chart?market=' + encodeURIComponent(market) + '&symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe) + '&limit=500', { cache: 'no-store', signal: controller.signal });
        const data = await readApiPayload(response);
        if (!response.ok) throw new Error(data.error || 'Chart data is unavailable.');
        const next = [...new Map((data.candles || []).filter(c => [c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)).map(c => [c.time, c])).values()].sort((a,b) => a.time-b.time);
        if (!next.length) throw new Error('The selected provider returned no valid candles.');
        setCandles(next);
        setSource((data.source || 'Public market data') + ' · ' + next.length + ' candles');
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
    const refreshMs = market === 'crypto' ? (timeframe === '1s' ? 2_000 : timeframe === '1m' ? 5_000 : timeframe === '3m' ? 10_000 : timeframe === '5m' ? 15_000 : 120_000) : 30_000;
    const refresh = window.setInterval(() => { if (!controller.signal.aborted) void load(); }, refreshMs);
    return () => { window.clearInterval(refresh); controller.abort(); };
  }, [market, symbol, timeframe]);

  useEffect(() => {
    if (market !== 'crypto' || !/^[A-Z0-9]{5,20}$/.test(symbol) ||
        !(symbol.endsWith('USDT') || symbol.endsWith('BTC') || symbol.endsWith('ETH') || symbol === 'BTCUSD') || !['1s','1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'].includes(timeframe)) return;
    const interval = timeframe;
    const streamSymbol = symbol.toUpperCase() === 'BTCUSD' ? 'BTCUSDT' : symbol.toUpperCase();
    let source: EventSource | null = null;
    let fallback: WebSocket | null = null;
    let retryTimer: number | null = null;
    let disposed = false;
    let retryDelay = 1500;
    const applyCandle = (candle: Candle, label: string) => {
      if (![candle.time,candle.open,candle.high,candle.low,candle.close,candle.volume ?? 0].every(Number.isFinite)) return;
      setCandles(previous => {
        const next = previous.filter(item => item.time !== candle.time);
        next.push(candle);
        next.sort((a,b) => a.time-b.time);
        return next.slice(-1000);
      });
      setLiveQuote({ price: candle.close, source: label, asOf: new Date().toISOString() });
      setDataAsOf(candle.time);
      setLastUpdated(Date.now());
      setError('');
    };
    const connectDirectFallback = () => {
      if (disposed || fallback) return;
      try {
        fallback = new WebSocket('wss://stream.binance.com:9443/ws/' + streamSymbol.toLowerCase() + '@kline_' + interval);
        fallback.onopen = () => setSource('Binance direct fallback · Kafka unavailable');
        fallback.onmessage = event => {
          try {
            const k = JSON.parse(String(event.data))?.k;
            if (k) applyCandle({ time: Math.floor(Number(k.t)/1000), open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c), volume: Number(k.v) }, 'Binance direct fallback');
          } catch { /* Ignore malformed exchange messages. */ }
        };
        fallback.onerror = () => fallback?.close();
        fallback.onclose = () => { fallback = null; };
      } catch { fallback = null; }
    };
    const connectKafka = () => {
      if (disposed) return;
      source?.close();
      source = new EventSource('/api/trading/stream?symbol=' + encodeURIComponent(streamSymbol) + '&timeframe=' + encodeURIComponent(interval));
      source.addEventListener('connected', () => {
        retryDelay = 1500;
        fallback?.close();
        fallback = null;
        setSource('Kafka · Binance live stream · ' + timeframe);
      });
      source.addEventListener('candle', event => {
        try {
          const item = JSON.parse((event as MessageEvent).data);
          if (item?.candle) applyCandle(item.candle, 'Kafka · Binance live stream');
        } catch { /* Ignore malformed Kafka events. */ }
      });
      source.onerror = () => {
        source?.close();
        source = null;
        if (!disposed) {
          connectDirectFallback();
          retryTimer = window.setTimeout(connectKafka, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 15000);
        }
      };
    };
    connectKafka();
    return () => {
      disposed = true;
      source?.close();
      fallback?.close();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [market, symbol, timeframe]);

  useEffect(() => {
    if (!chartRef.current || !candleSeriesRef.current || !candles.length) return;
    const candleData = (c: Candle) => ({ time: c.time as any, open: c.open, high: c.high, low: c.low, close: c.close });
    const volumeData = (c: Candle) => ({ time: c.time as any, value: c.volume || 0, color: c.close >= c.open ? 'rgba(22,163,106,.42)' : 'rgba(225,77,90,.42)' });
    const previousTime = lastCandleTimeRef.current;
    const latest = candles[candles.length - 1];
    if (!hasSetDataRef.current || previousTime === null || latest.time < previousTime) {
      const normalized = [...new Map(candles.map(c => [c.time, c])).values()].sort((a,b) => a.time-b.time);
      candleSeriesRef.current.setData(normalized.map(candleData));
      volumeSeriesRef.current?.setData(normalized.map(volumeData));
      hasSetDataRef.current = true;
      lastCandleTimeRef.current = normalized[normalized.length - 1]?.time ?? latest.time;
      chartRef.current.timeScale().applyOptions({ rightOffset: 7, barSpacing: 9, minBarSpacing: 3 });
      const activeChart = chartRef.current;
      requestAnimationFrame(() => {
        if (chartRef.current !== activeChart) return;
        activeChart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, normalized.length - 90),
          to: normalized.length + 8,
        });
      });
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

  const addPriceLine = useCallback((price: number, title: string, color: string, lineStyle = 2) => {
    if (!candleSeriesRef.current || !Number.isFinite(price)) return;
    const line = candleSeriesRef.current.createPriceLine({ price, color, lineWidth: 1, lineStyle, axisLabelVisible: true, title });
    priceLinesRef.current.push(line);
  }, []);

  useEffect(() => {
    if (!candleSeriesRef.current || !candles.length) return;
    const activeChart = chartRef.current;
    const activeCandleSeries = candleSeriesRef.current;
    const oldPriceLines = priceLinesRef.current;
    const oldLineSeries = lineSeriesRef.current;
    priceLinesRef.current = [];
    lineSeriesRef.current = [];
    oldPriceLines.forEach(line => {
      try { activeCandleSeries?.removePriceLine(line); } catch { /* already removed with its chart */ }
    });
    oldLineSeries.forEach(series => {
      try { activeChart?.removeSeries(series); } catch { /* series belongs to a disposed/replaced chart */ }
    });
    if (showTechnicalIndicators && chartLibRef.current?.LineSeries && chartRef.current) {
      const makeEma = (period: number) => {
        if (candles.length < period) return [];
        const alpha = 2 / (period + 1);
        let value = candles[0