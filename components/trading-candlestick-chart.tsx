'use client';

import { useEffect, useMemo, useState } from 'react';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type TradeSetup = { bias: 'long' | 'short' | 'wait'; entry: number | null; takeProfit: number | null; stopLoss: number | null; riskReward: number | null; rationale: string };
type Props = { market: string; symbol: string; timeframe: string; setup?: TradeSetup | null };
type ApiPayload = { error?: string; candles?: Candle[]; source?: string };
async function readApiPayload(response: Response): Promise<ApiPayload> {
  const body = await response.text();
  try {
    return JSON.parse(body) as ApiPayload;
  } catch {
    if (body.trimStart().startsWith('<!DOCTYPE') || body.trimStart().startsWith('<html')) {
      throw new Error(`Chart API returned an HTML page (HTTP ${response.status}). Restart the Next.js dev server and confirm app/api/trading/chart/route.ts exists.`);
    }
    throw new Error('Chart API returned an invalid response. Please restart the dev server and try again.');
  }
}

type Stats = { price: number; change: number; high: number; low: number; volume: number; rsi: number | null; ema20: number | null; ema50: number | null; trend: 'Bullish' | 'Bearish' | 'Sideways'; atr: number };

export default function TradingCandlestickChart({ market, symbol, timeframe, setup = null }: Props) {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [source, setSource] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [entry, setEntry] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [side, setSide] = useState<'long' | 'short'>('long');

  useEffect(() => {
    if (!setup) return;
    if (setup.bias === 'wait' || setup.entry === null || setup.takeProfit === null || setup.stopLoss === null) {
      setEntry(''); setTakeProfit(''); setStopLoss('');
      return;
    }
    setSide(setup.bias);
    setEntry(String(setup.entry));
    setTakeProfit(String(setup.takeProfit));
    setStopLoss(String(setup.stopLoss));
  }, [setup]);

  useEffect(() => {
    if (!symbol.trim()) return;
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError('');
      try {
        const response = await fetch('/api/trading/chart?market=' + encodeURIComponent(market) + '&symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe), { cache: 'no-store', signal: controller.signal });
        const data = await readApiPayload(response);
        if (!response.ok) throw new Error(data.error || 'Chart data is unavailable.');
        const nextCandles: Candle[] = data.candles || [];
        setCandles(nextCandles); setSource(data.source || 'Public market data');
        if (nextCandles.length) {
          const last = nextCandles[nextCandles.length - 1];
          const ranges = nextCandles.slice(-15).map((c, i, arr) => {
            const previous = arr[i - 1]?.close ?? c.close;
            return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
          });
          const atr = ranges.reduce((sum, value) => sum + value, 0) / Math.max(1, ranges.length);
          const unit = atr || last.close * 0.005;
          if (!setup) {
            setSide('long');
            setEntry(last.close.toString());
            setTakeProfit((last.close + unit * 2).toString());
            setStopLoss((last.close - unit).toString());
          }
        }
      } catch (e) {
        if (!controller.signal.aborted) { setCandles([]); setError(e instanceof Error ? e.message : 'Chart data is unavailable.'); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    const refresh = window.setInterval(() => { if (!controller.signal.aborted) void load(); }, 30_000);
    return () => { window.clearInterval(refresh); controller.abort(); };
  }, [market, symbol, timeframe, setup]);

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
      for (let i = closes.length - 14; i < closes.length; i++) {
        const delta = closes[i] - closes[i - 1];
        if (delta > 0) gains += delta; else losses -= delta;
      }
      const averageGain = gains / 14, averageLoss = losses / 14;
      rsi = averageLoss === 0 ? 100 : 100 - (100 / (1 + averageGain / averageLoss));
    }
    const ema20 = ema(20), ema50 = ema(50);
    const trend = ema20 !== null && ema50 !== null && latest.close > ema20 && ema20 > ema50
      ? 'Bullish' : ema20 !== null && ema50 !== null && latest.close < ema20 && ema20 < ema50 ? 'Bearish' : 'Sideways';
    const ranges = candles.slice(-15).map((c, i, arr) => {
      const previous = arr[i - 1]?.close ?? c.close;
      return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
    });
    return {
      price: latest.close,
      change: first.close ? ((latest.close - first.close) / first.close) * 100 : 0,
      high: Math.max(...candles.map(c => c.high)),
      low: Math.min(...candles.map(c => c.low)),
      volume: latest.volume || 0, rsi, ema20, ema50, trend,
      atr: ranges.reduce((sum, value) => sum + value, 0) / Math.max(1, ranges.length)
    };
  }, [candles]);

  const chart = useMemo(() => {
    if (!candles.length) return null;
    const width = 1400, height = 620, left = 22, right = 92, top = 28, bottom = 52;
    const entryValue = Number(entry), tpValue = Number(takeProfit), slValue = Number(stopLoss);
    const hasPlan = entry !== '' && takeProfit !== '' && stopLoss !== '' &&
      [entryValue, tpValue, slValue].every(Number.isFinite) &&
      (side === 'long' ? tpValue > entryValue && slValue < entryValue : tpValue < entryValue && slValue > entryValue);
    const values = candles.flatMap(c => [c.high, c.low]);
    if (hasPlan) values.push(entryValue, tpValue, slValue);
    const rawMin = Math.min(...values), rawMax = Math.max(...values);
    const pad = (rawMax - rawMin || rawMax * .01) * .09;
    const min = rawMin - pad, max = rawMax + pad;
    const y = (value: number) => top + (max - value) / (max - min) * (height - top - bottom);
    const plotWidth = width - left - right;
    const step = plotWidth / candles.length;
    const bodyWidth = Math.max(3, Math.min(10, step * .66));
    const bars = candles.map((c, i) => {
      const x = left + i * step + step / 2;
      const bullish = c.close >= c.open;
      const topY = y(Math.max(c.open, c.close));
      return { x, wickY: y(c.high), wickHeight: Math.max(1, y(c.low) - y(c.high)), bodyY: topY, bodyHeight: Math.max(1.6, Math.abs(y(c.open) - y(c.close))), bodyWidth, bullish, candle: c };
    });
    const volumeMax = Math.max(1, ...candles.map(c => c.volume || 0));
    const volumeBars = candles.map((c, i) => ({ x: left + i * step + step / 2, h: ((c.volume || 0) / volumeMax) * 52, bullish: c.close >= c.open }));
    const swingHighIndex = candles.reduce((best, candle, index, all) => candle.high > all[best].high ? index : best, 0);
    const swingLowIndex = candles.reduce((best, candle, index, all) => candle.low < all[best].low ? index : best, 0);
    const swingHigh = candles[swingHighIndex].high;
    const swingLow = candles[swingLowIndex].low;
    const downSwing = swingHighIndex < swingLowIndex;
    const fibRatios = [0, .236, .382, .5, .618, .786, 1];
    const fibLevels = fibRatios.map(ratio => ({
      ratio,
      value: downSwing ? swingHigh - (swingHigh - swingLow) * ratio : swingLow + (swingHigh - swingLow) * ratio
    }));
    const trendStart = downSwing
      ? { x: left + swingHighIndex * step + step / 2, y: y(swingHigh) }
      : { x: left + swingLowIndex * step + step / 2, y: y(swingLow) };
    const trendEnd = downSwing
      ? { x: left + swingLowIndex * step + step / 2, y: y(swingLow) }
      : { x: left + swingHighIndex * step + step / 2, y: y(swingHigh) };
    const trendSlope = (trendEnd.y - trendStart.y) / Math.max(1, trendEnd.x - trendStart.x);
    const projectedTrendY = trendEnd.y + trendSlope * (left + plotWidth - trendEnd.x);
    return { width, height, left, right, top, bottom, min, max, y, bars, volumeBars, bodyWidth, step, plotWidth, hasPlan, entryValue, tpValue, slValue, fibLevels, trendStart, trendEnd, projectedTrendY, downSwing };
  }, [candles, entry, takeProfit, stopLoss, side]);

  const priceLabel = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6 });
  return <section className="trading-chart-panel trading-chart-terminal">
    <div className="trading-chart-head">
      <div><p className="eyebrow">LIVE MARKET · {market.toUpperCase()}</p><h3>{symbol.toUpperCase()} <span>{timeframe}</span></h3><small>{source || 'Public market feed'} · {candles.length} candles · may be delayed</small></div>
      <div className="trading-chart-legend"><span><i className="buy"/> BULLISH</span><span><i className="sell"/> BEARISH</span></div>
    </div>
    {stats && <div className="trading-auto-stats trading-auto-stats-terminal">
      <div><small>LAST PRICE</small><strong>{priceLabel(stats.price)}</strong><em className={stats.change >= 0 ? 'positive' : 'negative'}>{stats.change >= 0 ? '+' : ''}{stats.change.toFixed(2)}% loaded period</em></div>
      <div><small>PERIOD HIGH / LOW</small><strong>{priceLabel(stats.high)} / {priceLabel(stats.low)}</strong><em>Loaded candles</em></div>
      <div><small>RSI (14)</small><strong>{stats.rsi === null ? '—' : stats.rsi.toFixed(1)}</strong><em>{stats.rsi === null ? 'Insufficient data' : stats.rsi >= 70 ? 'Upper momentum zone' : stats.rsi <= 30 ? 'Lower momentum zone' : 'Neutral range'}</em></div>
      <div><small>EMA 20 / 50</small><strong>{stats.ema20 === null || stats.ema50 === null ? '—' : priceLabel(stats.ema20) + ' / ' + priceLabel(stats.ema50)}</strong><em className={stats.trend.toLowerCase()}>{stats.trend} trend estimate</em></div>
      <div><small>ATR (14) / VOLUME</small><strong>{priceLabel(stats.atr)} / {stats.volume ? stats.volume.toLocaleString(undefined,{maximumFractionDigits:2}) : '—'}</strong><em>Volatility / latest candle</em></div>
    </div>}
    <div className="trading-ai-setup-card">
      <div className="trading-ai-setup-title"><span>✦ AI TRADE ANALYSIS</span><strong className={setup?.bias === 'long' ? 'buy' : setup?.bias === 'short' ? 'sell' : 'wait'}>{setup ? setup.bias.toUpperCase() : 'AWAITING ANALYSIS'}</strong></div>
      <p>{setup?.rationale || 'Send a message to the AI analyst to generate a market-specific setup. Its entry, take-profit and stop-loss levels will appear here and on the chart.'}</p>
      {setup && setup.bias !== 'wait' && setup.entry !== null && setup.takeProfit !== null && setup.stopLoss !== null && <div className="trading-ai-setup-levels"><span>ENTRY <b>{priceLabel(setup.entry)}</b></span><span>TAKE PROFIT <b className="buy">{priceLabel(setup.takeProfit)}</b></span><span>STOP LOSS <b className="sell">{priceLabel(setup.stopLoss)}</b></span><span>R:R <b>1:{setup.riskReward ?? 2}</b></span></div>}
    </div>
    <div className="trading-position-toolbar">
      <div><b>{setup ? 'AI ANALYSIS · ' + setup.bias.toUpperCase() : 'POSITION TOOL'}</b><small>{setup ? setup.rationale : 'Illustrative risk / reward map based on recent candle range'}</small></div>
      <div className="trading-position-side"><button type="button" className={side === 'long' ? 'active long' : ''} onClick={() => setSide('long')}>LONG</button><button type="button" className={side === 'short' ? 'active short' : ''} onClick={() => setSide('short')}>SHORT</button></div>
    </div>
    <div className="trading-chart-levels trading-chart-levels-terminal">
      <label>ENTRY <input inputMode="decimal" value={entry} onChange={e => setEntry(e.target.value)} placeholder="Entry"/></label>
      <label>TAKE PROFIT <input inputMode="decimal" value={takeProfit} onChange={e => setTakeProfit(e.target.value)} placeholder="Target"/></label>
      <label>STOP LOSS <input inputMode="decimal" value={stopLoss} onChange={e => setStopLoss(e.target.value)} placeholder="Stop"/></label>
      <button type="button" onClick={() => { if (!stats) return; const unit = stats.atr || stats.price * .005; setEntry(stats.price.toString()); setTakeProfit((stats.price + (side === 'long' ? 2 : -2) * unit).toString()); setStopLoss((stats.price - (side === 'long' ? 1 : -1) * unit).toString()); }}>Reset example</button>
    </div>
    {loading ? <div className="trading-chart-state">Loading market candles…</div> : error ? <div className="trading-chart-state error">{error}</div> : chart ? <div className="trading-chart-scroll trading-chart-scroll-terminal"><svg viewBox={'0 0 ' + chart.width + ' ' + chart.height} role="img" aria-label={symbol + ' candlestick chart with bullish green and bearish red candles and illustrative risk reward position'}>
      {[0,1,2,3,4,5,6].map(i => { const value = chart.max - (chart.max - chart.min) * i / 6; const yy = chart.y(value); return <g key={i}><line x1={chart.left} x2={chart.width-chart.right} y1={yy} y2={yy} stroke="#64748b" opacity=".24" strokeDasharray="3 5"/><text x={chart.width-chart.right+10} y={yy+4} fill="#aab2c5" fontSize="12">{priceLabel(value)}</text></g>; })}
      <g className="trading-fibonacci-overlay">
        <rect x={chart.left} y={chart.top} width={chart.plotWidth} height={chart.height-chart.top-chart.bottom} fill="#94a3b8" opacity=".025"/>
        {chart.fibLevels.map(level => <g key={level.ratio}>
          <line x1={chart.left} x2={chart.width-chart.right} y1={chart.y(level.value)} y2={chart.y(level.value)} stroke={level.ratio===.5 ? "#94a3b8" : "#64748b"} strokeWidth={level.ratio===.5 ? 1.4 : 1} opacity={level.ratio===.5 ? .7 : .42}/>
          <text x={chart.left+7} y={chart.y(level.value)-5} fill="#aab2c5" fontSize="11">{level.ratio.toFixed(3)} · {priceLabel(level.value)}</text>
        </g>)}
        <line x1={chart.trendStart.x} y1={chart.trendStart.y} x2={chart.width-chart.right} y2={chart.projectedTrendY} stroke="#94a3b8" strokeWidth="1.6" strokeDasharray="7 5" opacity=".62"/>
        <text x={chart.width-chart.right-5} y={Math.max(chart.top+12,Math.min(chart.height-chart.bottom-8,chart.projectedTrendY-8))} textAnchor="end" fill="#aab2c5" fontSize="10">{chart.downSwing ? "Descending trendline" : "Ascending trendline"}</text>
      </g>
      {chart.hasPlan && (() => {
        const x = chart.left + chart.plotWidth * .56;
        const boxWidth = chart.plotWidth * .25;
        const greenTop = chart.y(side === 'long' ? chart.tpValue : chart.entryValue);
        const greenBottom = chart.y(side === 'long' ? chart.entryValue : chart.tpValue);
        const redTop = chart.y(side === 'long' ? chart.entryValue : chart.slValue);
        const redBottom = chart.y(side === 'long' ? chart.slValue : chart.entryValue);
        return <g>
          <rect x={x} y={Math.min(greenTop,greenBottom)} width={boxWidth} height={Math.max(1,Math.abs(greenBottom-greenTop))} fill="#16a36a" opacity=".30"/>
          <rect x={x} y={Math.min(redTop,redBottom)} width={boxWidth} height={Math.max(1,Math.abs(redBottom-redTop))} fill="#e14d5a" opacity=".34"/>
          <line x1={chart.left} x2={chart.width-chart.right} y1={chart.y(chart.entryValue)} y2={chart.y(chart.entryValue)} stroke="#22b8a7" strokeWidth="1.5" strokeDasharray="7 4"/>
          <line x1={x} x2={x+boxWidth} y1={chart.y(side === 'long' ? chart.tpValue : chart.slValue)} y2={chart.y(side === 'long' ? chart.tpValue : chart.slValue)} stroke="#16a36a" strokeWidth="2"/>
          <line x1={x} x2={x+boxWidth} y1={chart.y(side === 'long' ? chart.slValue : chart.tpValue)} y2={chart.y(side === 'long' ? chart.slValue : chart.tpValue)} stroke="#e14d5a" strokeWidth="2"/>
          <text x={x+10} y={Math.max(17,Math.min(chart.height-70,chart.y(side === 'long' ? chart.tpValue : chart.slValue)+18))} fill="#65e5ad" fontSize="13" fontWeight="700">{side === 'long' ? 'TAKE PROFIT' : 'STOP LOSS'} {priceLabel(chart.tpValue)}</text>
          <text x={x+10} y={Math.min(chart.height-35,chart.y(chart.entryValue)-8)} fill="#d5e5e9" fontSize="12" fontWeight="700">ENTRY {priceLabel(chart.entryValue)}</text>
          <text x={x+10} y={Math.min(chart.height-12,chart.y(side === 'long' ? chart.slValue : chart.tpValue)+18)} fill="#ff929b" fontSize="13" fontWeight="700">{side === 'long' ? 'STOP LOSS' : 'TAKE PROFIT'} {priceLabel(chart.slValue)}</text>
          <text x={x+10} y={Math.max(14,Math.min(chart.height-90,Math.min(greenTop,greenBottom)+17))} fill="#c7f7df" fontSize="11" fontWeight="700">{side === 'long' ? 'BUY / PROFIT ZONE' : 'SELL / PROFIT ZONE'}</text>
        </g>;
      })()}
      {chart.bars.map((bar, i) => <g key={bar.candle.time + '-' + i}><line x1={bar.x} x2={bar.x} y1={bar.wickY} y2={bar.wickY+bar.wickHeight} stroke={bar.bullish ? '#16a36a' : '#e14d5a'} strokeWidth="1.6"/><rect x={bar.x-chart.bodyWidth/2} y={bar.bodyY} width={bar.bodyWidth} height={bar.bodyHeight} fill={bar.bullish ? '#16a36a' : '#e14d5a'} rx=".8"/></g>)}
      {chart.volumeBars.map((bar, i) => <rect key={'v'+i} x={bar.x-chart.bodyWidth/2} y={chart.height-44-bar.h} width={chart.bodyWidth} height={bar.h} fill={bar.bullish ? '#16a36a' : '#e14d5a'} opacity=".45"/>)}
      <text x={chart.left} y={chart.height-10} fill="#aab2c5" fontSize="11">{new Date(candles[0].time*1000).toLocaleString()}</text>
      <text x={chart.width-chart.right-120} y={chart.height-10} fill="#aab2c5" fontSize="11">{new Date(candles[candles.length-1].time*1000).toLocaleString()}</text>
    </svg></div> : <div className="trading-chart-state">No chart data available.</div>}
    <p className="trading-chart-footnote">Green candles show periods that closed higher; red candles show periods that closed lower. {setup ? 'The position overlay is generated from the latest AI analysis and ATR-based risk distances; verify independently before acting.' : 'The sample position is illustrative until you ask the AI analyst to analyze the market.'} No broker connection or live order execution is enabled.</p>
  </section>;
}
