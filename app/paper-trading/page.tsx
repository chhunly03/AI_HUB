'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Position = {
  id: string; symbol: string; timeframe: string; horizon: string; side: string;
  status: string; quantity: number; entry_price: number; stop_loss: number;
  take_profit: number; entry_fee: number; exit_price?: number | null;
  realized_pnl?: number | null; exit_reason?: string | null; entry_time: number;
  exit_time?: number | null; model_id?: string | null; confidence?: number | null;
};
type PaperState = {
  mode: string; real_orders_enabled: boolean; initial_capital: number; balance: number;
  realized_pnl: number; open_positions: Position[]; closed_positions: Position[];
  signals: Array<{id:string;symbol:string;timeframe:string;horizon:string;candle_time:number;decision:string;reason:string;confidence?:number|null;model_id?:string|null}>;
  metrics: {closed_trades:number;wins:number;losses:number;win_rate_pct:number|null;profit_factor:number|string|null;expectancy_pnl:number|null;max_drawdown_pct:number;realized_return_pct:number};
  risk_controls?: { daily_realized_pnl:number; daily_loss_limit:number; daily_loss_limit_reached:boolean; open_notional:number; open_positions_count:number; limits:{max_risk_per_trade_pct:number;max_daily_loss_pct:number;max_aggregate_notional_multiple:number;max_open_positions:number} };
  disclaimer: string;
};

const fmt = (n?: number | null) => typeof n === 'number' ? n.toLocaleString(undefined,{maximumFractionDigits:4}) : '—';
const time = (n?: number | null) => typeof n === 'number' ? new Date(n*1000).toLocaleString() : '—';

export default function PaperTradingPage() {
  const [symbol,setSymbol] = useState('BTCUSDT');
  const [timeframe,setTimeframe] = useState('1h');
  const [horizon,setHorizon] = useState('1h');
  const [busy,setBusy] = useState(false);
  const [autoMonitor,setAutoMonitor] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [state,setState] = useState<PaperState|null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/paper-trading',{cache:'no-store'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load paper trading.');
      setState(data);
    } catch(e) { setError(e instanceof Error ? e.message : 'Unable to load paper trading.'); }
    finally { setLoading(false); }
  },[]);

  useEffect(()=>{ void load(); },[load]);

  const evaluate = useCallback(async () => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('Fetching verified chart candles and evaluating the latest completed bar…');
    try {
      const frames = ['5m','15m','1h','4h','1d'];
      const entries = await Promise.all(frames.map(async frame => {
        const chartResponse = await fetch('/api/trading/chart?market=crypto&symbol='+encodeURIComponent(symbol)+'&timeframe='+frame+'&limit=180',{cache:'no-store'});
        const chart = await chartResponse.json();
        if (!chartResponse.ok || !Array.isArray(chart.candles)) throw new Error(frame+': '+(chart.error || 'market candles are unavailable.'));
        return [frame,chart.candles] as const;
      }));
      const candles_by_timeframe = Object.fromEntries(entries);
      const response = await fetch('/api/paper-trading',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({symbol,timeframe,horizon,candles_by_timeframe,risk_per_trade_pct:1,fee_bps:5,slippage_bps:2}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.error || 'Signal evaluation failed.');
      setState(data.paper || null);
      const decision = data.signal?.decision || 'WAIT';
      const votes = data.mtf_votes ? ' · MTF: '+Object.entries(data.mtf_votes).map(([tf,vote])=>tf+' '+vote).join(', ') : '';
      const reason = typeof data.signal?.reason === 'string' ? ' · '+data.signal.reason : '';
      setNotice(data.idempotent_replay ? 'This candle was already evaluated; no duplicate signal or trade was created.' :
        decision + votes + (data.position_opened ? ' · simulated position opened.' : ' · no new position opened.') + reason);
    } catch(e) { setError(e instanceof Error ? e.message : 'Paper evaluation failed.'); setNotice(''); }
    finally { setBusy(false); }
  },[symbol,timeframe,horizon,busy]);

  useEffect(() => {
    if (!autoMonitor) return;
    const timer = window.setInterval(() => { void evaluate(); }, 60_000);
    return () => window.clearInterval(timer);
  },[autoMonitor,evaluate]);

  return <main className="min-h-screen bg-slate-950 text-slate-100">
    <nav className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5">
      <Link href="/" className="text-lg font-bold">✦ AI_HUB</Link>
      <div className="flex gap-4 text-sm text-slate-300">
        <Link href="/trading">Trading analyst</Link><Link href="/training">Training center</Link><Link href="/future-trade-zones">Trade zones</Link>
      </div>
    </nav>
    <div className="mx-auto max-w-7xl space-y-6 px-5 pb-16">
      <header>
        <p className="text-xs font-semibold tracking-[0.25em] text-cyan-400">AI_HUB · SIMULATION</p>
        <h1 className="mt-2 text-3xl font-bold md:text-4xl">Paper Trading Center</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">Evaluate approved AI models against completed market candles. All positions are simulated; no broker connection or real order execution exists.</p>
      </header>
      <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-200">
        PAPER MODE ONLY · Real orders disabled. Signals require an approved compatible model and a matching confirmed zone scenario.
      </section>
      <section className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 md:grid-cols-4">
        <label className="text-xs text-slate-400">CRYPTO SYMBOL<input value={symbol} onChange={e=>setSymbol(e.target.value.toUpperCase())} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"/></label>
        <label className="text-xs text-slate-400">TIMEFRAME<select value={timeframe} onChange={e=>setTimeframe(e.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">{['5m','15m','1h','4h','1d'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="text-xs text-slate-400">MODEL HORIZON<select value={horizon} onChange={e=>setHorizon(e.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">{['15m','1h','4h','24h'].map(x=><option key={x}>{x}</option>)}</select></label>
        <div className="flex flex-wrap items-end gap-2"><button onClick={()=>void evaluate()} disabled={busy || !symbol.trim()} className="flex-1 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{busy?'Evaluating…':'Evaluate latest candle'}</button><button onClick={()=>setAutoMonitor(value=>!value)} className={'rounded-lg border px-3 py-2 text-sm '+(autoMonitor?'border-emerald-500 text-emerald-300':'border-slate-700 text-slate-300')}>Auto monitor: {autoMonitor?'ON':'OFF'}</button><button onClick={()=>void load()} disabled={loading} className="rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50">Refresh</button></div>
      </section>
      {notice && <p role="status" className="text-sm text-cyan-300">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {loading && !state ? <p className="text-sm text-slate-400">Loading paper account…</p> : state && <>
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Paper balance',fmt(state.balance)],
            ['Realized P&L',(state.realized_pnl>=0?'+':'')+fmt(state.realized_pnl)],
            ['Closed trades',String(state.metrics.closed_trades)],
            ['Win rate',state.metrics.win_rate_pct==null?'—':fmt(state.metrics.win_rate_pct)+'%'],
            ['Profit factor',state.metrics.profit_factor==='infinite'?'∞':fmt(typeof state.metrics.profit_factor==='number'?state.metrics.profit_factor:null)],
            ['Expectancy / trade',fmt(state.metrics.expectancy_pnl)],
            ['Max drawdown',fmt(state.metrics.max_drawdown_pct)+'%'],
          ].map(([label,value])=><div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></div>)}
        </section>
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <h2 className="text-lg font-semibold text-amber-200">Account risk guardrails</h2>
          <p className="mt-1 text-xs text-slate-400">Paper-only safety limits. These controls reduce exposure but cannot make real markets risk-free.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-xs text-slate-400">Max risk per simulated trade</p><p className="mt-1 text-xl font-semibold">1%</p></div>
            <div><p className="text-xs text-slate-400">Daily loss pause</p><p className="mt-1 text-xl font-semibold">3% of equity</p></div>
            <div><p className="text-xs text-slate-400">Aggregate notional cap</p><p className="mt-1 text-xl font-semibold">1× equity</p></div>
            <div><p className="text-xs text-slate-400">Concurrent positions</p><p className="mt-1 text-xl font-semibold">3 maximum</p></div>
          </div>
          <p className={"mt-3 text-sm " + (state.risk_controls?.daily_loss_limit_reached ? "text-red-300" : "text-slate-300")}>
            {state.risk_controls?.daily_loss_limit_reached ? "Daily loss limit reached: new paper entries are paused until the next UTC day." : "Daily realized P&L: " + fmt(state.risk_controls?.daily_realized_pnl) + " · Daily loss threshold: " + fmt(state.risk_controls?.daily_loss_limit)}
          </p>
          <p className="mt-1 text-xs text-slate-400">Open notional: {fmt(state.risk_controls?.open_notional)} · Open positions: {state.risk_controls?.open_positions_count ?? state.open_positions.length}</p>
        </section>
        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 text-lg font-semibold">Open simulated positions</h2>
          {state.open_positions.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="p-2">Market</th><th className="p-2">Side</th><th className="p-2">Entry</th><th className="p-2">Stop</th><th className="p-2">Target</th><th className="p-2">Quantity</th><th className="p-2">Opened</th></tr></thead><tbody>{state.open_positions.map(p=><tr key={p.id} className="border-t border-slate-800"><td className="p-2">{p.symbol} · {p.timeframe}</td><td className={'p-2 font-semibold '+(p.side==='long'?'text-emerald-400':'text-red-400')}>{p.side.toUpperCase()}</td><td className="p-2 tabular-nums">{fmt(p.entry_price)}</td><td className="p-2 tabular-nums">{fmt(p.stop_loss)}</td><td className="p-2 tabular-nums">{fmt(p.take_profit)}</td><td className="p-2 tabular-nums">{fmt(p.quantity)}</td><td className="p-2">{time(p.entry_time)}</td></tr>)}</tbody></table></div> : <p className="text-sm text-slate-400">No open paper positions. An approved model and matching zone setup are required.</p>}
        </section>
        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 text-lg font-semibold">Recent signal history</h2>
          {state.signals.length ? <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="p-2">Time</th><th className="p-2">Market</th><th className="p-2">Horizon</th><th className="p-2">Decision</th><th className="p-2">Raw model score</th><th className="p-2">Model</th></tr></thead><tbody>{state.signals.map(s=><tr key={s.id} className="border-t border-slate-800"><td className="p-2">{time(s.candle_time)}</td><td className="p-2">{s.symbol} · {s.timeframe}</td><td className="p-2">{s.horizon}</td><td className={'p-2 font-semibold '+(s.decision==='BUY'?'text-emerald-400':s.decision==='SELL'?'text-red-400':'text-slate-300')}>{s.decision}</td><td className="p-2">{s.confidence==null?'—':(s.confidence*100).toFixed(1)+'%'}</td><td className="p-2 font-mono text-xs">{s.model_id || 'No active model'}</td></tr>)}</tbody></table></div> : <p className="text-sm text-slate-400">No evaluated signals yet. Select a market and evaluate a completed candle.</p>}
        </section>
        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 text-lg font-semibold">Closed paper trades</h2>
          {state.closed_positions.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="p-2">Market</th><th className="p-2">Side</th><th className="p-2">Entry</th><th className="p-2">Exit</th><th className="p-2">Net P&L</th><th className="p-2">Exit reason</th><th className="p-2">Closed</th></tr></thead><tbody>{state.closed_positions.map(p=><tr key={p.id} className="border-t border-slate-800"><td className="p-2">{p.symbol} · {p.timeframe}</td><td className="p-2">{p.side.toUpperCase()}</td><td className="p-2 tabular-nums">{fmt(p.entry_price)}</td><td className="p-2 tabular-nums">{fmt(p.exit_price)}</td><td className={'p-2 tabular-nums '+((p.realized_pnl||0)>=0?'text-emerald-400':'text-red-400')}>{fmt(p.realized_pnl)}</td><td className="p-2">{p.exit_reason}</td><td className="p-2">{time(p.exit_time)}</td></tr>)}</tbody></table></div> : <p className="text-sm text-slate-400">No closed paper trades yet.</p>}
        </section>
      </>}
      <p className="text-xs leading-6 text-slate-500">Starting balance is simulated and stored per signed-in user. Paper entries require an approved model, a matching SMC zone scenario, and aligned 5m/15m/1h/4h/1d confluence. The displayed model score is not calibrated probability. Simulations include configured fees and slippage but exclude funding, variable spread, market impact, latency, liquidity constraints and broker-specific execution. Past results do not predict future performance.</p>
    </div>
  </main>;
}
