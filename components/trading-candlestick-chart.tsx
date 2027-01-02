'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type TradeSetup = { bias: 'long' | 'short' | 'wait'; entry: number | null; takeProfit: number | null; stopLoss: number | null; riskReward: number | null; rationale: string };
type Zone = { id: string; kind: string; lower: number; upper: number; status: string; score: number; evidence?: string[]; touches?: number; timeframe?: string; origin_time?: number };
type Props = { market: string; symbol: string; timeframe: string; setup?: TradeSetup | null; forecast?: ForecastPayload | null; forecastLoading?: boolean; forecastError?: string; analysisLine?: { time: number; value: number }[]; analysisLevels?: { latestClose?: number; ema20?: number | null; ema50?: number | null; swingHigh?: number | null; swingLow?: number | null; timeframe?: string } | null };
type ApiPayload = { error?: string; candles?: Candle[]; source?: string; liveQuote?: { price: number; source: string; asOf: string } | null };
type ForecastItem = { horizon: string; status: string; bias?: string; reference_price?: number; predicted_mid?: number; lower?: number; upper?: number; predicted_return_pct?: number; validation_samples?: number; directional_hit_rate?: number | null; validation_mae_return_pct?: number | null; target_at?: number; forecast_id?: string };
type ForecastPathPoint = { step: number; time: number; predicted_mid: number; lower: number; upper: number; validation_samples: number };
type ForecastPayload = { status?: string; error?: string; forecast_path?: ForecastPathPoint[]; path_note?: string; forecasts?: ForecastItem[]; model_version?: string; data_as_of?: number; candle_count?: number; model_drift_detected?: boolean; historical_evaluations?: number; forecast_accuracy_note?: string; message?: string };
type Drawing = { id: string; price: number; label: string; color: string };
type AnalystResult = { decision: 'BULLISH' | 'BEARISH' | 'WAIT'; score_points: Record<string, number>; score_disclaimer: string; analysis_at: string; data_as_of: string; primary_indicators: { trend: string; momentum: string; rsi_14: number; ema_9: number; ema_21: number; atr_14: number; volume_ratio: number | null; structure: string; latest_close: number; latest_candle_time: number }; zone_analysis?: any; zone_confluence: boolean; setup?: { reference_entry: number; stop_loss: number; take_profit_1: number; take_profit_2: number; risk_reward_tp1: number; risk_reward_tp2: number; note: string } | null; evidence: string[]; risk_notice: string; multi_agent?: { manager: { decision: string; supporting_agents: number; total_agents: number; agreement_score: number; summary: string; blockers: string[] }; agents: Array<{ id: string; name: string; status: string; stance: string; evidence: string[] }> } };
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

export default function TradingCandlestickChart({ market, symbol, timeframe, setup = null, forecast = null, forecastLoading = false, forecastError = '', analysisLine = [], analysisLevels = null }: Props) {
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
        // Match the Binance mobile chart's practical viewport: show recent
        // 5m candles at readable spacing, not the entire 500-candle history.
        // Wait until autoSize has measured the host. Applying a logical
        // range before the first layout can leave only a couple of candles
        // visible on a wide chart.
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
      // Keep the explicit recent-candle viewport above; fitContent here would
      // override it and squeeze the full history into a tiny set of pixels.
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
      // A provider history refresh can arrive behind the live stream. Replace
      // candle data without resetting the user's zoom/pan when a viewport exists.
      const normalized = [...new Map(candles.map(c => [c.time, c])).values()].sort((a,b) => a.time-b.time);
      const timeScale = chartRef.current.timeScale();
      const previousRange = hasSetDataRef.current ? timeScale.getVisibleLogicalRange?.() : null;
      candleSeriesRef.current.setData(normalized.map(candleData));
      volumeSeriesRef.current?.setData(normalized.map(volumeData));
      hasSetDataRef.current = true;
      lastCandleTimeRef.current = normalized[normalized.length - 1]?.time ?? latest.time;
      timeScale.applyOptions({ rightOffset: 7, barSpacing: 9, minBarSpacing: 3 });
      const activeChart = chartRef.current;
      requestAnimationFrame(() => {
        if (chartRef.current !== activeChart) return;
        if (previousRange && Number.isFinite(previousRange.from) && Number.isFinite(previousRange.to)) {
          activeChart.timeScale().setVisibleLogicalRange(previousRange);
        } else {
          activeChart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, normalized.length - 90),
            to: normalized.length + 8,
          });
        }
      });
    } else {
      // Keep a manually panned historical viewport fixed while new candles
      // arrive. If the user is already at the live edge, let the chart follow.
      const timeScale = chartRef.current.timeScale();
      const visibleRange = timeScale.getVisibleLogicalRange?.();
      const wasViewingHistory = visibleRange && visibleRange.to < candles.length - 2;
      const overlap = candles.find(c => c.time === previousTime);
      if (overlap) {
        candleSeriesRef.current.update(candleData(overlap));
        volumeSeriesRef.current?.update(volumeData(overlap));
      }
      candles.filter(c => c.time > previousTime).forEach(c => {
        candleSeriesRef.current.update(candleData(c));
        volumeSeriesRef.current?.update(volumeData(c));
      });
      if (wasViewingHistory && visibleRange) {
        const activeChart = chartRef.current;
        requestAnimationFrame(() => {
          if (chartRef.current === activeChart) activeChart.timeScale().setVisibleLogicalRange(visibleRange);
        });
      }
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



  const overlayRevision = JSON.stringify({
    candleCount: candles.length,
    lastCandle: candles[candles.length - 1] || null,
    zoneCount: zones.length,
    zones,
    zoneAnalysis,
    analystResult,
    setup,
    showFib,
    showAiOverlays,
    showTechnicalIndicators,
    drawings,
    simulatedSide,
    simulatedEntry,
    simulatedTakeProfit,
    simulatedStopLoss,
    forecastData,
    analysisLine,
    analysisLevels,
    timeframe,
  });

  const addPriceLine = useCallback((price: number, title: string, color: string, lineStyle = 2) => {
    if (!candleSeriesRef.current || !Number.isFinite(price)) return;
    const line = candleSeriesRef.current.createPriceLine({ price, color, lineWidth: 1, lineStyle, axisLabelVisible: true, title });
    priceLinesRef.current.push(line);
  }, []);

  useEffect(() => {
    if (!candleSeriesRef.current || !candles.length) return;
    // The chart can be recreated while React effects are being refreshed
    // (notably in development Strict Mode). A previously-created overlay may
    // already belong to a disposed chart, so cleanup must be idempotent.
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
        let value = candles[0].close;
        return candles.map((candle, index) => {
          value = index === 0 ? candle.close : candle.close * alpha + value * (1 - alpha);
          return index >= period - 1 ? { time: candle.time as any, value } : null;
        }).filter((point): point is { time: any; value: number } => point !== null);
      };
      const ema20 = chartRef.current.addSeries(chartLibRef.current.LineSeries, {
        color: '#38bdf8', lineWidth: 2, lastValueVisible: false, priceLineVisible: false,
        crosshairMarkerVisible: false, title: 'EMA 20',
      });
      const ema50 = chartRef.current.addSeries(chartLibRef.current.LineSeries, {
        color: '#f59e0b', lineWidth: 2, lastValueVisible: false, priceLineVisible: false,
        crosshairMarkerVisible: false, title: 'EMA 50',
      });
      ema20.setData(makeEma(20));
      ema50.setData(makeEma(50));
      lineSeriesRef.current.push(ema20, ema50);
      let cumulativePV = 0;
      let cumulativeVolume = 0;
      const vwapData = candles.map(candle => {
        const typical = (candle.high + candle.low + candle.close) / 3;
        const volume = Math.max(0, candle.volume || 0);
        cumulativePV += typical * volume;
        cumulativeVolume += volume;
        return cumulativeVolume > 0 ? { time: candle.time as any, value: cumulativePV / cumulativeVolume } : null;
      }).filter((point): point is { time: any; value: number } => point !== null);
      if (vwapData.length) {
        const vwap = chartRef.current.addSeries(chartLibRef.current.LineSeries, {
          color: '#c084fc', lineWidth: 2, lineStyle: 2, lastValueVisible: false,
          priceLineVisible: false, crosshairMarkerVisible: false, title: 'VWAP',
        });
        vwap.setData(vwapData);
        lineSeriesRef.current.push(vwap);
      }
    }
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
    if (analysisLevels && analysisLevels.timeframe === timeframe) {
      const levels = [
        [analysisLevels.latestClose, 'AI LATEST CLOSE', '#38bdf8'],
        [analysisLevels.ema20, 'AI EMA 20', '#f59e0b'],
        [analysisLevels.ema50, 'AI EMA 50', '#c084fc'],
        [analysisLevels.swingHigh, 'AI SWING HIGH', '#ef5265'],
        [analysisLevels.swingLow, 'AI SWING LOW', '#31c48d'],
      ] as const;
      levels.forEach(([price, title, color]) => { if (typeof price === 'number' && Number.isFinite(price) && price > 0) addPriceLine(price, title, color, 2); });
    }
    // Keep the chart clean: do not draw forecast midpoint or confidence-band
    // horizontal price lines. The dashed forward scenario path is the sole AI
    // prediction overlay; detailed ranges remain available in the forecast panel.
    const lastActual = candles[candles.length - 1];
    const candleSeconds: Record<string, number> = { '1s': 1, '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '6h': 21600, '8h': 28800, '12h': 43200, '1d': 86400, '3d': 259200, '1w': 604800, '1M': 2592000 };
    const stepSeconds = candleSeconds[timeframe] || 300;
    const validatedPath = (forecastData?.forecast_path || [])
      .map(point => ({ ...point, time: point.time > 10_000_000_000 ? Math.floor(point.time / 1000) : Math.floor(point.time) }))
      .filter(point => Number.isFinite(point.time) && Number.isFinite(point.predicted_mid) && Number.isFinite(point.lower) && Number.isFinite(point.upper) && point.lower <= point.predicted_mid && point.predicted_mid <= point.upper)
      .sort((a,b) => a.step-b.step);
    // Use only actual model horizon outputs when the five-step path fails validation.
    // Keep this path visually distinct; never invent intermediate prices.
    const experimentalPath = (forecastData?.forecasts || [])
      .filter(item => item.status === 'INSUFFICIENT_EDGE' && Number.isFinite(item.target_at) &&
        Number.isFinite(item.predicted_mid) && Number.isFinite(item.lower) && Number.isFinite(item.upper) &&
        Number(item.lower) <= Number(item.predicted_mid) && Number(item.predicted_mid) <= Number(item.upper))
      .map((item, index) => ({
        step: index + 1,
        time: Number(item.target_at) > 10_000_000_000 ? Math.floor(Number(item.target_at) / 1000) : Math.floor(Number(item.target_at)),
        predicted_mid: Number(item.predicted_mid), lower: Number(item.lower), upper: Number(item.upper),
        validation_samples: Number(item.validation_samples || 0), absoluteTime: true
      }))
      .filter(point => point.time > lastActual.time)
      .sort((a,b) => a.time-b.time);
    const useExperimentalPath = validatedPath.length !== 5 && experimentalPath.length > 0;
    const rawPath = validatedPath.length === 5 ? validatedPath : experimentalPath;
    const forecastAsOf = Number(forecastData?.data_as_of || 0);
    const referenceCandle = forecastAsOf
      ? candles.reduce<Candle | null>((best, candle) => candle.time <= forecastAsOf && (!best || candle.time > best.time) ? candle : best, null)
      : candles.find(candle => candle.time === rawPath[0]?.time - stepSeconds) || null;
    const forecastAge = forecastAsOf && lastActual ? Math.max(0, lastActual.time - forecastAsOf) : 0;
    const forecastFresh = !forecastAsOf || forecastAge <= Math.max(30, stepSeconds * 10);
    // Re-anchor a still-fresh model path to the newest live candle. This keeps
    // the projected path visible while the live feed advances, without using
    // a forecast indefinitely after its source snapshot becomes stale.
    const rebase = referenceCandle && referenceCandle.close > 0 ? lastActual.close / referenceCandle.close : 1;
    const shortPath = rawPath.map(point => ({
      ...point,
      time: (point as any).absoluteTime ? point.time : lastActual.time + Math.max(1, Number(point.step) || 1) * stepSeconds,
      predicted_mid: point.predicted_mid * rebase,
      lower: point.lower * rebase,
      upper: point.upper * rebase,
    }));
    const forecastIsAhead = forecastFresh && shortPath.length >= (useExperimentalPath ? 1 : 5) &&
      shortPath[0].time > lastActual.time &&
      shortPath.every((point,index) => point.time > (index ? shortPath[index-1].time : lastActual.time));
    if (forecastIsAhead && chartRef.current && chartLibRef.current?.LineSeries) {
      const pathSeries = chartRef.current.addSeries(chartLibRef.current.LineSeries, { color: useExperimentalPath ? '#f59e0b' : '#a78bfa', lineWidth: 3, lineStyle: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: true, title: useExperimentalPath ? 'AI EXPERIMENTAL · UNVALIDATED' : 'AI ' + timeframe + ' SCENARIO' });
      const pathData = [
        { time: lastActual.time as any, value: lastActual.close },
        ...shortPath.map(point => ({ time: point.time as any, value: point.predicted_mid })),
      ];
      try {
        pathSeries.setData(pathData);
        lineSeriesRef.current.push(pathSeries);
      } catch (error) {
        chartRef.current.removeSeries(pathSeries);
        console.warn('Skipped stale or invalid AI forecast path:', error);
      }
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
      if (analystResult?.setup) {
        addPriceLine(analystResult.setup.reference_entry, 'AI ANALYST ENTRY', '#36c9bd', 0);
        addPriceLine(analystResult.setup.stop_loss, 'AI ANALYST STOP', '#ef5265', 0);
        addPriceLine(analystResult.setup.take_profit_1, 'AI ANALYST TP1', '#31c48d', 0);
        addPriceLine(analystResult.setup.take_profit_2, 'AI ANALYST TP2', '#22c55e', 2);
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
  }, [overlayRevision]);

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
    if (!['5m', '15m', '1h', '4h', '1d'].includes(timeframe) || !symbol.trim()) {
      setAnalystResult(null);
      setAnalystError('Select 5m, 15m, 1h, 4h or 1D to run the multi-timeframe AI Analyst.');
      setAnalystLoading(false);
      return;
    }
    const controller = new AbortController();
    let firstLoad = true;
    const analyze = async () => {
      if (firstLoad) setAnalystLoading(true);
      try {
        const response = await fetch('/api/trading/ai-analyst', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ market, symbol, timeframe }), cache: 'no-store', signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Multi-timeframe AI analysis is unavailable.');
        if (!controller.signal.aborted) { setAnalystResult(data as AnalystResult); setAnalystError(''); }
      } catch (error) {
        if (!controller.signal.aborted) setAnalystError(error instanceof Error ? error.message : 'AI Analyst request failed.');
      } finally {
        firstLoad = false;
        if (!controller.signal.aborted) setAnalystLoading(false);
      }
    };
    void analyze();
    const refresh = window.setInterval(() => { if (!controller.signal.aborted) void analyze(); }, timeframe === '5m' ? 60_000 : 3 * 60_000);
    return () => { window.clearInterval(refresh); controller.abort(); };
  }, [market, symbol, timeframe]);

  const signalForLatestClosedCandle = useMemo(() => {
    if (candles.length < 3) return null;
    // The newest Binance kline is normally still forming. Evaluate the
    // preceding, fully closed candle against the candle before it.
    const previous = candles[candles.length - 3];
    const completed = candles[candles.length - 2];
    if (!previous || !completed || completed.time <= previous.time) return null;
    const bullishBreakout = completed.close > completed.open && completed.close > previous.high;
    const bearishBreakdown = completed.close < completed.open && completed.close < previous.low;
    if (!bullishBreakout && !bearishBreakdown) return null;
    const intervalLabel = timeframe.toUpperCase();
    return {
      id: market + ':' + symbol.toUpperCase() + ':' + timeframe + ':' + completed.time,
      side: bullishBreakout ? 'buy' as const : 'sell' as const,
      title: (bullishBreakout ? 'BUY' : 'SELL') + ' · ' + intervalLabel + ' SIGNAL WATCH',
      detail: bullishBreakout
        ? 'A completed ' + intervalLabel + ' candle closed above the previous candle high at ' + priceLabel(completed.close) + '. Wait for confirmation; this is not an executed trade.'
        : 'A completed ' + intervalLabel + ' candle closed below the previous candle low at ' + priceLabel(completed.close) + '. Wait for confirmation; this is not an executed trade.'
    };
  }, [candles, market, symbol, timeframe]);

  useEffect(() => {
    if (candles.length < 3) return;
    const completed = candles[candles.length - 2];
    if (!completed) return;
    const candleKey = market + ':' + symbol.toUpperCase() + ':' + timeframe + ':' + completed.time;
    // Record the first loaded closed candle as a baseline so old history does
    // not generate a false alert. Thereafter evaluate once per newly closed bar.
    if (!lastAlertedCandleRef.current || !lastAlertedCandleRef.current.startsWith(market + ':' + symbol.toUpperCase() + ':' + timeframe + ':')) {
      lastAlertedCandleRef.current = candleKey;
      setSignalToast(null);
      return;
    }
    if (lastAlertedCandleRef.current === candleKey) return;
    lastAlertedCandleRef.current = candleKey;
    if (!signalForLatestClosedCandle || signalForLatestClosedCandle.id !== candleKey || stale) return;
    setSignalToast(signalForLatestClosedCandle);
    const timer = window.setTimeout(() => setSignalToast(current => current?.id === candleKey ? null : current), 12_000);
    return () => window.clearTimeout(timer);
  }, [candles, market, symbol, timeframe, signalForLatestClosedCandle]);

  const stale = dataAsOf ? (Date.now()/1000-dataAsOf) > (timeframe === '1s' ? 15 : timeframe === '1m' ? 3*60 : timeframe === '3m' ? 9*60 : timeframe === '5m' ? 15*60 : timeframe === '15m' ? 45*60 : timeframe === '30m' ? 90*60 : timeframe === '1h' ? 3*3600 : timeframe === '2h' ? 6*3600 : timeframe === '4h' ? 12*3600 : timeframe === '6h' ? 18*3600 : timeframe === '8h' ? 24*3600 : timeframe === '12h' ? 36*3600 : timeframe === '1d' ? 48*3600 : timeframe === '3d' ? 6*86400 : timeframe === '1w' ? 10*86400 : 40*86400) : false;
  useEffect(() => {
    // On a 1-minute chart, alert from the model's next-candle forecast as soon
    // as it is available. The prediction uses only candles available at issue
    // time; it is a watch alert, never a claim that the future is known.
    if (timeframe !== '1m' || !candles.length || !forecastData?.data_as_of) return;
    const latest = candles[candles.length - 1];
    const issuedAt = Number(forecastData.data_as_of);
    if (!Number.isFinite(issuedAt) || latest.time - issuedAt > 180 || issuedAt > latest.time + 60) return;
    const next = forecastData.forecast_path?.find(point => point.step === 1);
    if (!next || ![next.predicted_mid, next.lower, next.upper].every(Number.isFinite)) return;
    const side = next.lower > latest.close ? 'buy' : next.upper < latest.close ? 'sell' : null;
    if (!side) return;
    const key = market + ':' + symbol.toUpperCase() + ':1m:' + issuedAt + ':' + side;
    if (lastForecastAlertRef.current === key) return;
    lastForecastAlertRef.current = key;
    const detail = 'AI next-1-minute scenario: midpoint ' + priceLabel(next.predicted_mid) +
      ', empirical range ' + priceLabel(next.lower) + '–' + priceLabel(next.upper) +
      '. Based on ' + (forecastData.candle_count || candles.length) +
      ' historical candles. Wait for price confirmation; this is not a guaranteed signal.';
    setSignalToast({
      id: key, side,
      title: 'AI 1M ' + (side === 'buy' ? 'BUY' : 'SELL') + ' WATCH',
      detail
    });
    const timer = window.setTimeout(() => setSignalToast(current => current?.id === key ? null : current), 15000);
    return () => window.clearTimeout(timer);
  }, [timeframe, candles, forecastData, market, symbol]);

  function priceLabel(value: number) { return value.toLocaleString(undefined, { maximumFractionDigits: 6 }); }

  function removeDrawing(id: string) { setDrawings(previous => previous.filter(item => item.id !== id)); }
  function clearDrawings() { setDrawings([]); }
  function zoomTime(factor: number) {
    const scale = chartRef.current?.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!scale || !range) return;
    const center = (range.from + range.to) / 2;
    const half = Math.max(5, ((range.to - range.from) * factor) / 2);
    scale.setVisibleLogicalRange({ from: center - half, to: center + half });
  }
  function zoomPrice(factor: number) {
    const scale = chartRef.current?.priceScale('right');
    const range = scale?.getVisiblePriceRange?.();
    if (!scale || !range) return;
    const center = (range.minValue + range.maxValue) / 2;
    const half = ((range.maxValue - range.minValue) * factor) / 2;
    scale.setVisiblePriceRange({ minValue: center - half, maxValue: center + half });
  }
  function resetZoom() {
    chartRef.current?.timeScale().fitContent();
    chartRef.current?.timeScale().applyOptions({ rightOffset: 14 });
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  }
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
    <div className="professional-zone-panel professional-ai-analyst-panel">
      <div className="professional-zone-heading"><div><p className="eyebrow">✦ MULTI-TIMEFRAME INTELLIGENCE</p><strong>AI Analyst · {timeframe.toUpperCase()}</strong></div><small>{analystLoading ? 'ANALYZING' : analystResult?.decision || 'WAITING'}</small></div>
      {analystError && <p className="trading-chart-state warning">{analystError}</p>}
      {analystResult && <>
        <div className="trading-ai-setup-title"><span>MARKET DECISION</span><strong className={analystResult.decision === 'BULLISH' ? 'buy' : analystResult.decision === 'BEARISH' ? 'sell' : 'wait'}>{analystResult.decision}</strong></div>
        <p>{analystResult.evidence.length ? analystResult.evidence.join(' · ') : 'No sufficient confluence was found.'}</p>
        <div className="professional-forecast-grid">
          {Object.entries(analystResult.score_points).map(([side, points]) => <div className="professional-forecast-item" key={side}><small>{side} score</small><strong>{points} / 100</strong><span>Heuristic points · not a probability</span></div>)}
          <div className="professional-forecast-item"><small>Trend / Momentum</small><strong>{analystResult.primary_indicators.trend} / {analystResult.primary_indicators.momentum}</strong><span>RSI {analystResult.primary_indicators.rsi_14.toFixed(1)} · Volume {analystResult.primary_indicators.volume_ratio === null ? 'n/a' : analystResult.primary_indicators.volume_ratio.toFixed(2) + 'x'}</span></div>
          <div className="professional-forecast-item"><small>Market structure</small><strong>{analystResult.primary_indicators.structure.replaceAll('_', ' ')}</strong><span>Data as of {new Date(analystResult.data_as_of).toLocaleString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour12: false })} Cambodia time</span></div>
        </div>
        {analystResult.setup && <div className="trading-ai-setup-levels"><span>ENTRY <b>{priceLabel(analystResult.setup.reference_entry)}</b></span><span>STOP <b className="sell">{priceLabel(analystResult.setup.stop_loss)}</b></span><span>TP1 <b className="buy">{priceLabel(analystResult.setup.take_profit_1)}</b></span><span>TP2 <b className="buy">{priceLabel(analystResult.setup.take_profit_2)}</b></span></div>}
        <small className="professional-forecast-footnote">{analystResult.score_disclaimer} {analystResult.risk_notice}</small>
        {analystResult.multi_agent && <section className="multi-agent-analyst-report" aria-label="Multi-agent analyst reports">
          <div className="professional-zone-heading"><div><p className="eyebrow">✦ SPECIALIST REVIEW</p><strong>Main AI Manager</strong></div><small>{analystResult.multi_agent.manager.supporting_agents}/{analystResult.multi_agent.manager.total_agents} SUPPORT</small></div>
          <p>{analystResult.multi_agent.manager.summary}</p>
          <div className="professional-forecast-grid">
            {analystResult.multi_agent.agents.map(agent => <div className="professional-forecast-item" key={agent.id}>
              <small>{agent.name} · {agent.status.replaceAll('_', ' ')}</small>
              <strong>{agent.stance.toUpperCase()}</strong>
              <span>{agent.evidence.slice(0, 2).join(' ')}</span>
            </div>)}
          </div>
          {analystResult.multi_agent.manager.blockers.length > 0 && <p className="trading-chart-state warning">WAIT gates: {analystResult.multi_agent.manager.blockers.join(' · ')}</p>}
          <small className="professional-forecast-footnote">Agreement {Math.round(analystResult.multi_agent.manager.agreement_score * 100)}% is a specialist stance count, not a win probability.</small>
        </section>}
      </>}
      {!analystResult && !analystLoading && !analystError && <p className="professional-zone-empty">Waiting for validated candle data from all five timeframes.</p>}
    </div>
    <div className="professional-prediction-card">
      <div className="professional-prediction-heading"><span>✦ AI MARKET OUTLOOK</span><b className="neutral">VALIDATED MODEL ONLY</b></div>
      <small>The old local EMA/RSI heuristic projection has been removed. See Predictive Market Intelligence below for independently validated forecast horizons. No connected synthetic price path is displayed.</small>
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
          </> : <span>{item.status === 'UNSUPPORTED_RESOLUTION' ? 'Use a smaller chart timeframe' : item.status === 'INSUFFICIENT_EDGE' ? 'WAIT · Model did not beat its historical baseline' : 'More verified history required'}</span>}
        </div>)}
      </div>
      {forecastData && <small className="professional-forecast-footnote">{forecastData.candle_count || 0} historical candles · {forecastData.historical_evaluations || 0} matured forecasts evaluated · {forecastData.model_drift_detected ? 'Model drift warning: recent error is elevated.' : 'No drift threshold breached.'} {forecastData.forecast_accuracy_note || ''}</small>}
      <small className="professional-forecast-footnote">Forecast bands are empirical residual ranges, not calibrated probabilities or guaranteed prices. Purple line is a hypothetical model path; existing supply/demand zones remain separate technical analysis.</small>
    </div>
    <div className="professional-signal-status">
      <span className={timeframe === '5m' ? 'active' : ''}>{'Closed-candle breakout alerts · ' + timeframe.toUpperCase()}</span>
      {signalForLatestClosedCandle && <b className={signalForLatestClosedCandle.side}>{signalForLatestClosedCandle.title}</b>}
    </div>
    <div className="professional-chart-toolbar">
      <button type="button" onClick={()=>zoomTime(0.7)} title="Zoom in horizontally">＋ Time</button>
      <button type="button" onClick={()=>zoomTime(1.4)} title="Zoom out horizontally">－ Time</button>
      <button type="button" onClick={()=>zoomPrice(0.7)} title="Zoom in vertically">＋ Price</button>
      <button type="button" onClick={()=>zoomPrice(1.4)} title="Zoom out vertically">－ Price</button>
      <button type="button" className={showTechnicalIndicators?'active':''} onClick={()=>setShowTechnicalIndicators(v=>!v)} title="Toggle EMA 20, EMA 50 and VWAP">EMA / VWAP</button>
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
    <div className="professional-chart-readout">{hover ? <span>Crosshair · {hover.time} · Close {hover.price}</span> : <span>Crosshair ready · Scroll to zoom · Drag to pan</span>}<span>{(source || 'Market feed pending') + ' · ' + candles.length + ' candles'}</span></div>
    {loading && !candles.length ? <div className="trading-chart-state">Loading verified market candles…</div> : error && !candles.length ? <div className="trading-chart-state error">{error}</div> : <div ref={hostRef} className="professional-chart-canvas" role="img" aria-label={symbol+' '+timeframe+' interactive candlestick chart with '+candles.length+' candles'} />}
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
