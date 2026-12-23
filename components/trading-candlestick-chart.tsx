'use client';

import { useEffect, useMemo, useState } from 'react';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type Props = { market: string; symbol: string; timeframe: string };
type Stats = { price: number; change: number; high: number; low: number; volume: number; rsi: number | null; ema20: number | null; ema50: number | null; trend: 'Bullish' | 'Bearish' | 'Sideways' };

export default function TradingCandlestickChart({ market, symbol, timeframe }: Props) {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [source, setSource] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [entry, setEntry] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [stopLoss, setStopLoss] = useState('');

  useEffect(() => {
    if (!symbol.trim()) return;
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError('');
      try {
        const response = await fetch('/api/trading/chart?market=' + encodeURIComponent(market) + '&symbol=' + encodeURIComponent(symbol) + '&timeframe=' + encodeURIComponent(timeframe), { cache: 'no-store', signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Chart data is unavailable.');
        setCandles(data.candles || []); setSource(data.source || 'Public market data');
        setEntry(''); setTakeProfit(''); setStopLoss('');
      } catch (e) {
        if (!controller.signal.aborted) { setCandles([]); setError(e instanceof Error ? e.message : 'Chart data is unavailable.'); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [market, symbol, timeframe]);

  const chart = useMemo(() => {
    if (!candles.length) return null;
    const width = 1000, height = 360, left = 18, right = 82, top = 18, bottom = 34;
    const values = candles.flatMap(c => [c.high, c.low]);
    const rawMin = Math.min(...values), rawMax = Math.max(...values);
    const pad = (rawMax - rawMin || rawMax * .01) * .08;
    const min = rawMin - pad, max = rawMax + pad;
    const y = (value: number) => top + (max - value) / (max - min) * (height - top - bottom);
    const plotWidth = width - left - right;
    const step = plotWidth / candles.length;
    const bodyWidth = Math.max(2, Math.min(9, step * .64));
    const bars = candles.map((c, i) => {
      const x = left + i * step + step / 2;
      const bullish = c.close >= c.open;
      const topY = y(Math.max(c.open, c.close));
      const bodyHeight = Math.max(1.4, Math.abs(y(c.open) - y(c.close)));
      return { x, wickY: y(c.high), wickHeight: Math.max(1, y(c.low) - y(c.high)), bodyY: topY, bodyHeight, bodyWidth, bullish, candle: c };
    });
    const numericEntry = Number(entry), numericTp = Number(takeProfit), numericSl = Number(stopLoss);
    const hasPlan = entry !== '' && takeProfit !== '' && stopLoss !== '' && [numericEntry, numericTp, numericSl].every(Number.isFinite) && numericTp !== numericEntry && numericSl !== numericEntry;
    return { width, height, left, right, top, bottom, min, max, y, bars, bodyWidth, step, plotWidth, hasPlan, numericEntry, numericTp, numericSl };
  }, [candles, entry, takeProfit, stopLoss]);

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
    return {
      price: latest.close,
      change: first.close ? ((latest.close - first.close) / first.close) * 100 : 0,
      high: Math.max(...candles.map(c => c.high)),
      low: Math.min(...candles.map(c => c.low)),
      volume: latest.volume || 0, rsi, ema20, ema50, trend
    };
  }, [candles]);
  const priceLabel = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6 });
  return <section className="trading-chart-panel">
    <div className="trading-chart-head"><div><p className="eyebrow">MARKET CHART</p><h3>{symbol.toUpperCase()} <span>{timeframe}</span></h3><small>{source || 'Public candlestick feed'} · Candles may be delayed</small></div><div className="trading-chart-legend"><span><i className="buy"/> BUY / TAKE PROFIT</span><span><i className="sell"/> SELL / STOP LOSS</span></div></div>
    {stats && <div className="trading-auto-stats">
      <div><small>LAST PRICE</small><strong>{priceLabel(stats.price)}</strong><em className={stats.change >= 0 ? 'positive' : 'negative'}>{stats.change >= 0 ? '+' : ''}{stats.change.toFixed(2)}% in loaded period</em></div>
      <div><small>PERIOD HIGH / LOW</small><strong>{priceLabel(stats.high)} / {priceLabel(stats.low)}</strong><em>From loaded candles</em></div>
      <div><small>RSI (14)</small><strong>{stats.rsi === null ? '—' : stats.rsi.toFixed(1)}</strong><em>{stats.rsi === null ? 'Not enough candles' : stats.rsi >= 70 ? 'Upper momentum zone' : stats.rsi <= 30 ? 'Lower momentum zone' : 'Middle range'}</em></div>
      <div><small>EMA 20 / 50</small><strong>{stats.ema20 === null || stats.ema50 === null ? '—' : priceLabel(stats.ema20) + ' / ' + priceLabel(stats.ema50)}</strong><em className={stats.trend.toLowerCase()}>{stats.trend} trend estimate</em></div>
      <div><small>LAST CANDLE VOLUME</small><strong>{stats.volume ? stats.volume.toLocaleString(undefined,{maximumFractionDigits:2}) : '—'}</strong><em>Reported by source</em></div>
    </div>}
    <div className="trading-level-caption">Optional risk/reward planning levels</div>
    <div className="trading-chart-levels">
      <label>ENTRY <input inputMode="decimal" value={entry} onChange={e => setEntry(e.target.value)} placeholder="Set entry"/></label>
      <label>TAKE PROFIT <input inputMode="decimal" value={takeProfit} onChange={e => setTakeProfit(e.target.value)} placeholder="Set target"/></label>
      <label>STOP LOSS <input inputMode="decimal" value={stopLoss} onChange={e => setStopLoss(e.target.value)} placeholder="Set stop"/></label>
      <button type="button" onClick={() => { setEntry(''); setTakeProfit(''); setStopLoss(''); }}>Clear levels</button>
    </div>
    {loading ? <div className="trading-chart-state">Loading public candlesticks…</div> : error ? <div className="trading-chart-state error">{error}</div> : chart ? <div className="trading-chart-scroll"><svg viewBox={'0 0 ' + chart.width + ' ' + chart.height} role="img" aria-label={symbol + ' candlestick chart with green bullish candles and red bearish candles'}>
      {[0,1,2,3,4].map(i => { const value = chart.max - (chart.max - chart.min) * i / 4; const yy = chart.y(value); return <g key={i}><line x1={chart.left} x2={chart.width-chart.right} y1={yy} y2={yy} stroke="currentColor" opacity=".12" strokeDasharray="3 5"/><text x={chart.width-chart.right+10} y={yy+4} fill="currentColor" fontSize="11">{priceLabel(value)}</text></g>; })}
      {chart.hasPlan && (() => {
        const long = chart.numericTp > chart.numericEntry && chart.numericSl < chart.numericEntry;
        const greenTop = chart.y(long ? chart.numericTp : chart.numericEntry);
        const greenBottom = chart.y(long ? chart.numericEntry : chart.numericTp);
        const redTop = chart.y(long ? chart.numericEntry : chart.numericSl);
        const redBottom = chart.y(long ? chart.numericSl : chart.numericEntry);
        return <g><rect x={chart.left} y={Math.min(greenTop,greenBottom)} width={chart.plotWidth} height={Math.max(0,Math.abs(greenBottom-greenTop))} fill="#16a36a" opacity=".18"/><rect x={chart.left} y={Math.min(redTop,redBottom)} width={chart.plotWidth} height={Math.max(0,Math.abs(redBottom-redTop))} fill="#e14d5a" opacity=".2"/><line x1={chart.left} x2={chart.width-chart.right} y1={chart.y(chart.numericEntry)} y2={chart.y(chart.numericEntry)} stroke="#e5b64b" strokeWidth="1.5" strokeDasharray="6 4"/><text x={chart.left+8} y={Math.max(13,Math.min(chart.height-40,chart.y(chart.numericTp)-6))} fill="#1bb879" fontSize="12" fontWeight="700">BUY / TAKE PROFIT {priceLabel(chart.numericTp)}</text><text x={chart.left+8} y={Math.min(chart.height-8,chart.y(chart.numericSl)+15)} fill="#ef6670" fontSize="12" fontWeight="700">SELL / STOP LOSS {priceLabel(chart.numericSl)}</text><text x={chart.left+8} y={Math.max(13,chart.y(chart.numericEntry)-6)} fill="#e5b64b" fontSize="11">ENTRY {priceLabel(chart.numericEntry)}</text></g>;
      })()}
      {chart.bars.map((bar, i) => <g key={bar.candle.time + '-' + i}><line x1={bar.x} x2={bar.x} y1={bar.wickY} y2={bar.wickY+bar.wickHeight} stroke={bar.bullish ? '#16a36a' : '#e14d5a'} strokeWidth="1.3"/><rect x={bar.x-chart.bodyWidth/2} y={bar.bodyY} width={bar.bodyWidth} height={bar.bodyHeight} fill={bar.bullish ? '#16a36a' : '#e14d5a'} rx=".5"/></g>)}
      <text x={chart.left} y={chart.height-8} fill="currentColor" opacity=".55" fontSize="10">{new Date(candles[0].time*1000).toLocaleDateString()}</text><text x={chart.width-chart.right-65} y={chart.height-8} fill="currentColor" opacity=".55" fontSize="10">{new Date(candles[candles.length-1].time*1000).toLocaleString()}</text>
    </svg></div> : <div className="trading-chart-state">No chart data available.</div>}
    <p className="trading-chart-footnote">Green = buy / take-profit zone. Red = sell / stop-loss zone. Enter your own levels to display the risk/reward overlay; these levels are not generated trade signals.</p>
  </section>;
}
