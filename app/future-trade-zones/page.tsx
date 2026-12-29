'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

type Zone = { id: string; kind: string; lower: number; upper: number; status: string; score: number; evidence: string[]; origin_time: number; touches: number };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
type Scenario = { bias: string; entry_zone: { lower: number; upper: number }; stop_loss: number; take_profits: number[]; risk_reward: number | null; invalidation: string; basis: string[] };
type MultiTimeframeResult = { decision: 'BUY' | 'SELL' | 'WAIT'; directional_bias: string; timeframe_votes: Record<string, string>; reason: string; requirements: Record<string, boolean> };
type BacktestResult = { trades_count: number; wins: number; losses: number; win_rate_pct: number; profit_factor: number | string | null; expectancy_r: number; net_return_pct: number; max_drawdown_pct: number; risk_per_trade_pct: number; fees_bps_per_side: number; slippage_bps_per_side: number; assumptions: string[]; trades: { side: string; entry_time: number; exit_time: number; entry_price: number; exit_price: number; exit_reason: string; r_multiple_net: number; account_return_pct: number }[] };
type Analysis = {
  previous_day?: { high: number; low: number; date_utc: string } | null; previous_week?: { high: number; low: number; week_utc: string } | null;
  status: string; reason?: string; symbol: string; timeframe: string; current_price?: number; analysis_at?: string; data_as_of?: string;
  data_source?: string; zones?: Zone[]; scenarios?: { bullish: Scenario | null; bearish: Scenario | null; neutral: string | null };
  higher_timeframe_bias?: string; market_structure?: { bos?: string | null; choch?: string | null };
  liquidity_levels?: { side: string; price: number }[]; liquidity_sweeps?: { side: string; level: number }[];
  expected_demand_zone?: Zone | null; expected_supply_zone?: Zone | null; score_disclaimer?: string;
  diagnostics?: {
    input_candle_count?: number; valid_candle_count?: number; invalid_candle_count?: number;
    duplicate_timestamp_count?: number; higher_timeframe_candle_count?: number;
    latest_candle_time?: number | null; zones_detected?: number; zones_by_type?: Record<string, number>;
    active_zones?: number; invalidated_zones?: number; scenario_rejections?: string[];
  };
};
const markets = [{ value: 'gold', label: 'Gold', symbol: 'XAUUSD' }, { value: 'forex', label: 'Forex', symbol: 'EUR/USD' }, { value: 'crypto', label: 'Crypto', symbol: 'BTCUSDT' }, { value: 'oil', label: 'Oil', symbol: 'WTI' }];
const frames = ['5m', '15m', '1h', '4h', '1d'];
const money = (n?: number) => n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 5 });

function Chart({ candles, zones, price, bullish, bearish }: { candles: Candle[]; zones: Zone[]; price?: number; bullish?: Scenario | null; bearish?: Scenario | null }) {
  const width = 1000, height = 440, left = 12, right = 82, top = 18, bottom = 25;
  if (!candles.length) return <div className="ftz-chart-empty">Chart data will appear when the analysis service is connected.</div>;
  const scenarioLevels = [bullish, bearish].flatMap(s => s ? [s.entry_zone.lower, s.entry_zone.upper, s.stop_loss, ...s.take_profits] : []);
  const lows = candles.map(c => c.low), highs = candles.map(c => c.high);
  const min = Math.min(...lows, ...zones.map(z => z.lower), ...scenarioLevels), max = Math.max(...highs, ...zones.map(z => z.upper), ...scenarioLevels);
  const pad = (max - min || 1) * .08, floor = min - pad, ceil = max + pad;
  const y = (v: number) => top + (ceil - v) / (ceil - floor) * (height - top - bottom);
  const step = (width - left - right) / candles.length, body = Math.max(2, Math.min(9, step * .65));
  return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Candlestick chart with detected supply, demand and imbalance zones">
    {zones.filter(z => z.status !== 'Invalidated').map(z => {
      const colors: Record<string, string> = { supply: '#ef4444', demand: '#22c55e', bullish_fvg: '#a855f7', bearish_fvg: '#a855f7', bullish_order_block: '#3b82f6', bearish_order_block: '#3b82f6', bullish_breaker_block: '#14b8a6', bearish_breaker_block: '#f97316', bullish_mitigation_block: '#06b6d4', bearish_mitigation_block: '#eab308' };
      const color = colors[z.kind] || '#64748b';
      return <g key={z.id}><rect x={left} y={y(z.upper)} width={width-left-right} height={Math.max(2, y(z.lower)-y(z.upper))} fill={color} opacity=".12"/><line x1={left} x2={width-right} y1={y(z.upper)} y2={y(z.upper)} stroke={color} strokeDasharray="5 5" opacity=".8"/><text x={width-right+5} y={y((z.lower+z.upper)/2)} fill={color} fontSize="10">{z.kind.replace('_',' ')}</text></g>;
    })}
    {candles.map((c,i) => { const x=left+i*step+step/2, up=c.close>=c.open, color=up?'#22c55e':'#ef4444'; return <g key={c.time}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={color}/><rect x={x-body/2} y={y(Math.max(c.open,c.close))} width={body} height={Math.max(1.5,Math.abs(y(c.open)-y(c.close)))} fill={color}/></g>; })}
    {[bullish, bearish].filter(Boolean).map((s, i) => s ? <g key={s.bias}>
      <rect x={left} y={y(s.entry_zone.upper)} width={width-left-right} height={Math.max(2,y(s.entry_zone.lower)-y(s.entry_zone.upper))} fill={s.bias==='bullish'?'#22c55e':'#ef4444'} opacity=".10"/>
      {[{label:s.bias==='bullish'?'BUY ENTRY':'SELL ENTRY',value:s.entry_zone.lower,color:s.bias==='bullish'?'#22c55e':'#ef4444'}, {label:'STOP',value:s.stop_loss,color:'#f97316'}, ...s.take_profits.map((value,j)=>({label:'TP'+(j+1),value,color:'#38bdf8'}))].map(level=><g key={level.label}><line x1={left} x2={width-right} y1={y(level.value)} y2={y(level.value)} stroke={level.color} strokeDasharray="3 5"/><text x={width-right+5} y={y(level.value)-3} fill={level.color} fontSize="10">{level.label}</text></g>)}
    </g> : null)}
    {price != null && <g><line x1={left} x2={width-right} y1={y(price)} y2={y(price)} stroke="#f8fafc" strokeDasharray="4 4"/><text x={width-right+5} y={y(price)-5} fill="#fff" fontSize="11">{money(price)}</text></g>}
  </svg>;
}

export default function FutureTradeZonesPage() {
  const [market, setMarket] = useState('gold');
  const [symbol, setSymbol] = useState('XAUUSD');
  const [timeframe, setTimeframe] = useState('1h');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [diagnosticError, setDiagnosticError] = useState<Record<string, unknown> | null>(null);
  const [multiTimeframe, setMultiTimeframe] = useState<MultiTimeframeResult | null>(null);
  const [multiLoading, setMultiLoading] = useState(false);
  const [multiError, setMultiError] = useState('');
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestError, setBacktestError] = useState('');
  const run = useCallback(async () => {
    setLoading(true); setError(''); setDiagnosticError(null);
    try {
      const response = await fetch(`/api/future-trade-zones?market=${encodeURIComponent(market)}&symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) {
        setDiagnosticError(data.diagnostics && typeof data.diagnostics === 'object' ? data.diagnostics : { service: 'request_failed' });
        throw new Error(data.error || 'Analysis unavailable.');
      }
      setAnalysis(data);
      const chartResponse = await fetch(`/api/trading/chart?market=${market==='gold'||market==='oil'?'commodities':market}&symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}`, { cache: 'no-store' });
      const chart = await chartResponse.json();
      setCandles(Array.isArray(chart.candles) ? chart.candles : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to analyze zones.');
      setDiagnosticError(current => current || { service: 'connection_failed', marketData: 'unknown', nextStep: 'Verify FUTURE_ZONES_AI_URL, the FastAPI container health endpoint, and Next.js-to-AI-service network access.' });
      setAnalysis(null); setCandles([]);
    }
    finally { setLoading(false); }
  }, [market, symbol, timeframe]);
  useEffect(() => { void run(); }, [run]);
  const runMultiTimeframe = useCallback(async () => {
    setMultiLoading(true); setMultiError(''); setMultiTimeframe(null);
    try {
      const response = await fetch(`/api/future-trade-zones/multi-timeframe?market=${encodeURIComponent(market)}&symbol=${encodeURIComponent(symbol)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Multi-timeframe analysis unavailable.');
      setMultiTimeframe(data);
    } catch (e) { setMultiError(e instanceof Error ? e.message : 'Multi-timeframe analysis failed.'); }
    finally { setMultiLoading(false); }
  }, [market, symbol]);
  const runBacktest = useCallback(async () => {
    setBacktestLoading(true); setBacktestError(''); setBacktest(null);
    try {
      const chartMarket = market === 'gold' || market === 'oil' ? 'commodities' : market;
      const historyUrl = `/api/trading/chart?market=${encodeURIComponent(chartMarket)}&symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&limit=1000`;
      const historyResponse = await fetch(historyUrl, { cache: 'no-store' });
      const historyData = await historyResponse.json();
      const historicalCandles = Array.isArray(historyData.candles) ? historyData.candles : [];
      if (!historyResponse.ok || historicalCandles.length < 100) throw new Error(historyData.error || 'At least 100 historical candles are required.');
      const response = await fetch('/api/future-trade-zones/backtest', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe, candles: historicalCandles, fee_bps: 5, slippage_bps: 2, risk_per_trade_pct: 1, max_holding_bars: 48 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Backtest unavailable.');
      setBacktest(data);
    } catch (e) { setBacktestError(e instanceof Error ? e.message : 'Backtest failed.'); }
    finally { setBacktestLoading(false); }
  }, [market, symbol, timeframe]);
  const zones = analysis?.zones || [];
  const counts = useMemo(() => ({ supply: zones.filter(z=>z.kind==='supply').length, demand: zones.filter(z=>z.kind==='demand').length, fvg: zones.filter(z=>z.kind.includes('fvg')).length, blocks: zones.filter(z=>z.kind.includes('order_block') || z.kind.includes('breaker_block') || z.kind.includes('mitigation_block')).length }), [zones]);
  const scenarioCard = (title: string, scenario: Scenario | null, tone: string) => <section className="ftz-card"><div className="ftz-card-head"><h3>{title}</h3><span className={`ftz-pill ${tone}`}>{scenario ? 'CONDITIONAL' : 'NO SETUP'}</span></div>{scenario ? <><div className="ftz-levels"><div><small>Entry zone</small><b>{money(scenario.entry_zone.lower)} – {money(scenario.entry_zone.upper)}</b></div><div><small>Stop loss</small><b>{money(scenario.stop_loss)}</b></div><div><small>Risk / reward</small><b>{scenario.risk_reward ? `1 : ${scenario.risk_reward}` : '—'}</b></div>{scenario.take_profits.map((tp,i)=><div key={i}><small>Take profit {i+1}</small><b>{money(tp)}</b></div>)}</div><p>{scenario.invalidation}</p><ul>{scenario.basis.map((b,i)=><li key={i}>{b}</li>)}</ul></> : <p>There is no validated scenario from the current data. Wait for price and structure confirmation.</p>}</section>;
  return <main className="ftz-page">
    <nav className="ftz-nav"><Link href="/" className="ftz-brand">✦ sparktools<span>.ai</span></Link><div><Link href="/trading">Trading analyst</Link><Link href="/dashboard">Workspace</Link><ThemeToggle/></div></nav>
    <header className="ftz-header"><p>SPARKTOOLS AI · MODULE 21</p><h1>Future Trade <span>Zones</span></h1><div>Prepare around detected price areas. Zones are derived from supplied market candles; future scenarios are conditional, not predictions.</div></header>
    <section className="ftz-controls">
      <label>Market<select value={market} onChange={e=>{const m=markets.find(x=>x.value===e.target.value)!;setMarket(m.value);setSymbol(m.symbol);}}>{markets.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
      <label>Symbol<input value={symbol} onChange={e=>setSymbol(e.target.value.toUpperCase())}/></label>
      <label>Timeframe<select value={timeframe} onChange={e=>setTimeframe(e.target.value)}>{frames.map(f=><option key={f}>{f}</option>)}</select></label>
      <button onClick={()=>void run()} disabled={loading}>{loading?'Analyzing…':'Refresh analysis'}</button><button onClick={()=>void runMultiTimeframe()} disabled={multiLoading}>{multiLoading?'Checking timeframes…':'Multi-timeframe check'}</button><button onClick={()=>void runBacktest()} disabled={backtestLoading}>{backtestLoading?'Backtesting…':'Backtest history'}</button>
    </section>
    <div className="ftz-warning">Analysis only · No automatic execution · Zone score is a heuristic confluence score, not a probability. Confirm data freshness before using any level.</div>
    {error && <div className="ftz-error">{error}</div>}
    {diagnosticError && <section className="ftz-card"><div className="ftz-card-head"><h3>Analysis service diagnostics</h3><span className="ftz-pill bear">ACTION REQUIRED</span></div><p>Service: {String(diagnosticError.service || 'unknown').replaceAll('_',' ')}</p><p>Market data: {String(diagnosticError.marketData || 'not verified').replaceAll('_',' ')}</p>{diagnosticError.candleCount != null && <p>Candles received: {String(diagnosticError.candleCount)}</p>}<p>{String(diagnosticError.nextStep || 'Check the API response and service logs.')}</p></section>}
    {multiError && <div className="ftz-error">{multiError}</div>}
    {multiTimeframe && <section className="ftz-card"><div className="ftz-card-head"><h3>Multi-timeframe confirmation</h3><span className={`ftz-pill ${multiTimeframe.decision==='BUY'?'bull':multiTimeframe.decision==='SELL'?'bear':'neutral'}`}>{multiTimeframe.decision}</span></div><p>Directional bias: {multiTimeframe.directional_bias}. {multiTimeframe.reason}</p><div className="ftz-stats">{Object.entries(multiTimeframe.timeframe_votes).map(([tf,vote])=><div key={tf}><b>{vote.toUpperCase()}</b><small>{tf}</small></div>)}</div><p>Higher-timeframe conflict: {multiTimeframe.requirements.higher_timeframe_conflict?'Yes':'No'} · Lower-timeframe conflict: {multiTimeframe.requirements.lower_timeframe_conflict?'Yes':'No'}</p></section>}
    {backtestError && <div className="ftz-error">{backtestError}</div>}
    {backtest && <section className="ftz-card"><div className="ftz-card-head"><h3>Historical strategy backtest</h3><span className="ftz-pill neutral">SIMULATION · NOT LIVE</span></div><div className="ftz-summary"><div><small>TRADES</small><b>{backtest.trades_count}</b></div><div><small>WIN RATE</small><b>{backtest.win_rate_pct}%</b></div><div><small>PROFIT FACTOR</small><b>{backtest.profit_factor ?? '—'}</b></div><div><small>NET RETURN</small><b>{backtest.net_return_pct}%</b></div><div><small>MAX DRAWDOWN</small><b>{backtest.max_drawdown_pct}%</b></div></div><p>Expectancy: {backtest.expectancy_r}R · Risk per trade: {backtest.risk_per_trade_pct}% · Fees: {backtest.fees_bps_per_side} bps/side · Slippage: {backtest.slippage_bps_per_side} bps/side</p><ul>{backtest.assumptions.map((item,i)=><li key={i}>{item}</li>)}</ul><div className="ftz-table-wrap"><table><thead><tr><th>Side</th><th>Entry</th><th>Exit</th><th>Reason</th><th>Net R</th><th>Account return</th></tr></thead><tbody>{backtest.trades.map((trade,i)=><tr key={i}><td>{trade.side.toUpperCase()}</td><td>{money(trade.entry_price)}</td><td>{money(trade.exit_price)}</td><td>{trade.exit_reason}</td><td>{trade.r_multiple_net}</td><td>{trade.account_return_pct}%</td></tr>)}</tbody></table></div></section>}
    {analysis && <><section className="ftz-summary"><div><small>ENGINE STATUS</small><b className={analysis.status==='READY'?'positive':'neutral'}>{analysis.status}</b></div><div><small>LIVE PRICE</small><b>{money(analysis.current_price)}</b></div><div><small>HTF BIAS</small><b>{analysis.higher_timeframe_bias||'—'}</b></div><div><small>BOS / CHoCH</small><b>{analysis.market_structure?.bos||'—'} / {analysis.market_structure?.choch||'—'}</b></div><div><small>ANALYZED AT</small><b>{analysis.analysis_at?new Date(analysis.analysis_at).toLocaleString(): '—'}</b></div></section>
    <section className="ftz-card"><div className="ftz-card-head"><h3>Market data & detection diagnostics</h3><span>{analysis.diagnostics?.zones_detected ?? zones.length} zones detected</span></div><div className="ftz-summary"><div><small>VALID CANDLES</small><b>{analysis.diagnostics?.valid_candle_count ?? candles.length} / {analysis.diagnostics?.input_candle_count ?? candles.length}</b></div><div><small>INVALID CANDLES</small><b>{analysis.diagnostics?.invalid_candle_count ?? 0}</b></div><div><small>DUPLICATE TIMES</small><b>{analysis.diagnostics?.duplicate_timestamp_count ?? 0}</b></div><div><small>ACTIVE ZONES</small><b>{analysis.diagnostics?.active_zones ?? '—'}</b></div><div><small>INVALIDATED ZONES</small><b>{analysis.diagnostics?.invalidated_zones ?? '—'}</b></div></div><p>Higher-timeframe candles received: {analysis.diagnostics?.higher_timeframe_candle_count ?? 0} · Latest candle: {analysis.diagnostics?.latest_candle_time ? new Date(analysis.diagnostics.latest_candle_time * 1000).toLocaleString() : '—'}</p><p>Zone counts: {Object.entries(analysis.diagnostics?.zones_by_type || {}).map(([kind,count])=>kind.replaceAll('_',' ')+' '+count).join(' · ') || 'No zone types detected.'}</p>{(analysis.diagnostics?.scenario_rejections || []).length > 0 && <><b>Why no trade setup?</b><ul>{analysis.diagnostics?.scenario_rejections?.map((reason,index)=><li key={index}>{reason}</li>)}</ul></>}</section>
    <section className="ftz-chart-card"><div className="ftz-card-head"><h2>{symbol} · {timeframe}</h2><span>{analysis.data_source||'Market data'}</span></div><Chart candles={candles} zones={zones} price={analysis.current_price} bullish={analysis.scenarios?.bullish} bearish={analysis.scenarios?.bearish}/><div className="ftz-legend"><span><i className="red"/>Supply</span><span><i className="green"/>Demand</span><span><i className="purple"/>FVG</span><span><i className="blue"/>Order block</span><span><i className="teal"/>Breaker</span><span><i className="cyan"/>Mitigation</span><span><i className="white"/>Current price</span></div></section>
    <section className="ftz-stats"><div><b>{counts.supply}</b><small>Supply zones</small></div><div><b>{counts.demand}</b><small>Demand zones</small></div><div><b>{counts.fvg}</b><small>FVGs</small></div><div><b>{counts.blocks}</b><small>Order blocks</small></div></section>
    <section className="ftz-grid">{scenarioCard('Bullish scenario',analysis.scenarios?.bullish||null,'bull')}{scenarioCard('Bearish scenario',analysis.scenarios?.bearish||null,'bear')}</section>
    <section className="ftz-card"><div className="ftz-card-head"><h3>Neutral scenario</h3><span className="ftz-pill neutral">WAIT</span></div><p>{analysis.scenarios?.neutral||'Wait for price to interact with a zone and confirm structure.'}</p><p>{analysis.reason||''}</p></section>
    <section className="ftz-card"><div className="ftz-card-head"><h3>Detected zones</h3><span>{zones.length} returned</span></div><div className="ftz-table-wrap"><table><thead><tr><th>Type</th><th>Range</th><th>Score</th><th>Status</th><th>Touches</th><th>Evidence</th></tr></thead><tbody>{zones.map(z=><tr key={z.id}><td>{z.kind.replaceAll('_',' ')}</td><td>{money(z.lower)} – {money(z.upper)}</td><td>{z.score}/100</td><td>{z.status}</td><td>{z.touches}</td><td>{z.evidence.slice(0,3).join(' · ')}</td></tr>)}</tbody></table></div></section>
    <section className="ftz-card"><h3>Previous session levels</h3><p>Previous day ({analysis.previous_day?.date_utc||'not available'}): High {money(analysis.previous_day?.high)} · Low {money(analysis.previous_day?.low)}</p><p>Previous week ({analysis.previous_week?.week_utc||'not available'}): High {money(analysis.previous_week?.high)} · Low {money(analysis.previous_week?.low)}</p></section><section className="ftz-card"><h3>Liquidity & dealing range</h3><p>Buy/sell-side pools: {(analysis.liquidity_levels||[]).map(x=>`${x.side} ${money(x.price)}`).join(' · ')||'No clustered pool detected.'}</p><p>Liquidity sweeps: {(analysis.liquidity_sweeps||[]).map(x=>`${x.side} at ${money(x.level)}`).join(' · ')||'None confirmed on latest candle.'}</p><p>Scores: {analysis.score_disclaimer}</p></section></>}
    <style jsx global>{`
      .ftz-page{min-height:100vh;background:#080d24;color:#f8fafc;padding:0 4vw 64px;font-family:Arial,sans-serif}.ftz-nav{height:70px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #ffffff18}.ftz-nav>div{display:flex;align-items:center;gap:22px}.ftz-nav a{color:#b9c2dc;text-decoration:none;font-size:13px}.ftz-brand{font-size:18px!important;font-weight:800;color:#fff!important}.ftz-brand span,.ftz-header h1 span{color:#9333ea}.ftz-header{max-width:1100px;margin:38px auto 26px}.ftz-header>p{font-size:10px;letter-spacing:2px;color:#a78bfa;font-weight:800}.ftz-header h1{font-size:clamp(32px,4vw,48px);margin:8px 0}.ftz-header>div{color:#9ca9c6;font-size:14px}.ftz-controls{max-width:1400px;margin:24px auto;display:flex;gap:12px;align-items:end;flex-wrap:wrap}.ftz-controls label{display:grid;gap:7px;color:#9ba8c7;font-size:11px}.ftz-controls select,.ftz-controls input{background:#111a35;color:#fff;border:1px solid #2b385c;border-radius:9px;padding:12px;min-width:140px}.ftz-controls button{background:linear-gradient(100deg,#9333ea,#2563eb);border:0;color:white;border-radius:9px;padding:13px 20px;font-weight:700;cursor:pointer}.ftz-controls button:disabled{opacity:.6}.ftz-warning,.ftz-error{max-width:1400px;margin:0 auto 16px;padding:13px 16px;border-radius:10px;background:#241d42;border:1px solid #6d4cb4;color:#d8c9ff;font-size:12px}.ftz-error{background:#401c2a;border-color:#9d354f;color:#ffc2d0}.ftz-summary,.ftz-stats{max-width:1400px;margin:14px auto;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}.ftz-summary>div,.ftz-stats>div{background:#101a34;border:1px solid #263452;border-radius:12px;padding:15px;display:grid;gap:7px}.ftz-summary small,.ftz-stats small{font-size:9px;color:#8190b2;letter-spacing:1px}.ftz-summary b{font-size:14px}.ftz-summary .positive{color:#4ade80}.ftz-summary .neutral{color:#facc15}.ftz-chart-card,.ftz-card{max-width:1400px;margin:14px auto;background:#101a34;border:1px solid #263452;border-radius:14px;padding:18px}.ftz-card-head{display:flex;justify-content:space-between;align-items:center;gap:12px}.ftz-card-head h2,.ftz-card-head h3{margin:0;font-size:15px}.ftz-card-head span{font-size:10px;color:#8d9bbb}.ftz-chart-card svg{width:100%;height:auto;display:block;margin-top:15px}.ftz-chart-empty{padding:90px 12px;text-align:center;color:#8795b4}.ftz-legend{display:flex;gap:18px;flex-wrap:wrap;color:#9ba8c7;font-size:10px}.ftz-legend span{display:flex;gap:6px;align-items:center}.ftz-legend i{width:9px;height:9px;border-radius:3px;display:inline-block}.ftz-legend .red{background:#ef4444}.ftz-legend .green{background:#22c55e}.ftz-legend .purple{background:#a855f7}.ftz-legend .blue{background:#3b82f6}.ftz-legend .teal{background:#14b8a6}.ftz-legend .cyan{background:#06b6d4}.ftz-legend .white{background:#fff}.ftz-stats{grid-template-columns:repeat(4,1fr)}.ftz-stats b{font-size:22px}.ftz-grid{max-width:1400px;margin:auto;display:grid;grid-template-columns:1fr 1fr;gap:14px}.ftz-grid .ftz-card{width:100%;margin:0}.ftz-pill{font-size:9px;padding:6px 9px;border-radius:30px;background:#29334c;color:#cbd5e1}.ftz-pill.bull{background:#123d32;color:#4ade80}.ftz-pill.bear{background:#451e2b;color:#fda4af}.ftz-levels{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin:20px 0}.ftz-levels>div{display:grid;gap:5px;background:#0b132a;border-radius:8px;padding:11px}.ftz-levels small{font-size:10px;color:#8492b2}.ftz-levels b{font-size:13px}.ftz-card p,.ftz-card li{font-size:12px;line-height:1.7;color:#aab6d0}.ftz-card ul{padding-left:18px}.ftz-table-wrap{overflow:auto;margin-top:12px}.ftz-table-wrap table{width:100%;border-collapse:collapse;min-width:760px;font-size:10px}.ftz-table-wrap th,.ftz-table-wrap td{text-align:left;padding:11px;border-bottom:1px solid #ffffff12}.ftz-table-wrap th{color:#8392b4}.ftz-table-wrap td{color:#d0d8e9}.ftz-table-wrap tr:hover{background:#ffffff08}@media(max-width:800px){.ftz-summary{grid-template-columns:repeat(2,1fr)}.ftz-grid{grid-template-columns:1fr}.ftz-stats{grid-template-columns:repeat(2,1fr)}.ftz-nav>div{gap:10px}.ftz-nav a{font-size:11px}.ftz-controls{align-items:stretch}.ftz-controls label{flex:1}.ftz-controls select,.ftz-controls input{width:100%;min-width:0}}@media(max-width:480px){.ftz-page{padding:0 14px 40px}.ftz-nav{height:60px}.ftz-nav>div{gap:8px}.ftz-nav>div a:first-child{display:none}.ftz-summary{grid-template-columns:repeat(2,1fr)}.ftz-levels{grid-template-columns:1fr 1fr}}\n    `}</style>
  </main>;
}
