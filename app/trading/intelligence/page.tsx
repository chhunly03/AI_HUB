'use client';

import { useCallback, useEffect, useState } from 'react';

type Forecast = {
  horizon: string; status: string; bias?: string; reference_price?: number;
  predicted_mid?: number; lower?: number; upper?: number; predicted_return_pct?: number;
  validation_samples?: number; directional_hit_rate?: number | null;
  validation_mae_return_pct?: number | null; baseline_mae_return_pct?: number | null;
  message?: string; quality_gate?: { beats_no_change_baseline?: boolean };
};
type FutureZone = {
  kind: string; lower: number; upper: number; source_status: string;
  source_timeframe?: string; projection_start: number; projection_end: number;
  overlapping_steps: number[]; basis: string; status: string;
};
type Result = {
  status: string; symbol: string; timeframe: string; data_as_of?: number;
  forecasts: Forecast[]; future_zones: FutureZone[]; forecast_path?: Array<{step:number;time:number;predicted_mid:number;lower:number;upper:number}>;
  forecast_accuracy_note?: string; zone_projection_note?: string; method?: string;
  candle_source?: string; candle_count?: number; completed_candle_count?: number; historical_evaluations?: number;
  model_drift_detected?: boolean; error?: string; message?: string;
};

const money = (value?: number) => value == null || !Number.isFinite(value) ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 6 });
const percent = (value?: number | null) => value == null || !Number.isFinite(value) ? '—' : (value * 100).toFixed(1) + '%';
const time = (value?: number) => value ? new Date(value * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour12: false }) + ' Cambodia' : '—';

export default function PredictiveIntelligencePage() {
  const [market, setMarket] = useState('crypto');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState('1h');
  const [data, setData] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams({ market, symbol, timeframe });
      const response = await fetch('/api/trading/forecast/intelligence?' + query, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Predictive intelligence request failed.');
      setData(payload);
    } catch (err) {
      setData(null); setError(err instanceof Error ? err.message : 'Predictive intelligence is unavailable.');
    } finally { setLoading(false); }
  }, [market, symbol, timeframe]);

  useEffect(() => { void load(); }, [load]);

  return <main className="mx-auto min-h-screen max-w-7xl space-y-6 bg-slate-950 px-4 py-8 text-slate-100 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-[.2em] text-violet-400">AI_HUB · Phase 3</p>
        <h1 className="mt-2 text-3xl font-bold">Predictive Market Intelligence</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">Walk-forward price scenarios, empirical uncertainty ranges and future watch zones derived from verified OHLCV candles.</p></div>
      <a href="/trading" className="rounded-lg border border-slate-700 px-4 py-2 text-sm">Back to Trading</a>
    </header>

    <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
      <label className="grid gap-1 text-xs text-slate-400">Market<select value={market} onChange={e=>setMarket(e.target.value)} className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white"><option value="crypto">Crypto</option><option value="forex">Forex</option><option value="commodities">Commodities</option><option value="stocks">Stocks</option><option value="indices">Indices</option><option value="etfs">ETFs</option></select></label>
      <label className="grid gap-1 text-xs text-slate-400">Symbol<input value={symbol} onChange={e=>setSymbol(e.target.value.toUpperCase())} maxLength={30} className="h-10 w-36 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white"/></label>
      <label className="grid gap-1 text-xs text-slate-400">Timeframe<select value={timeframe} onChange={e=>setTimeframe(e.target.value)} className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white">{['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'].map(tf=><option key={tf}>{tf}</option>)}</select></label>
      <button onClick={()=>void load()} disabled={loading || !symbol.trim()} className="h-10 rounded-lg bg-violet-400 px-4 text-sm font-semibold text-slate-950 disabled:opacity-50">{loading?'Analyzing…':'Refresh analysis'}</button>
    </section>

    {error && <div role="alert" className="rounded-xl border border-rose-900 bg-rose-950/40 p-4 text-sm text-rose-200">{error}</div>}
    {data && <>
      <section className="grid gap-3 sm:grid-cols-4">
        <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><small className="text-slate-400">Engine status</small><p className="mt-2 text-xl font-semibold">{data.status}</p></article>
        <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><small className="text-slate-400">Completed candles</small><p className="mt-2 text-xl font-semibold">{data.completed_candle_count ?? data.candle_count ?? 0}</p></article>
        <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><small className="text-slate-400">Data cutoff</small><p className="mt-2 text-sm font-semibold">{time(data.data_as_of)}</p></article>
        <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><small className="text-slate-400">Matured forecasts</small><p className="mt-2 text-xl font-semibold">{data.historical_evaluations ?? 0}</p></article>
      </section>

      <section className="space-y-3"><div><h2 className="text-xl font-semibold">Forecast scenarios</h2><p className="text-sm text-slate-400">Only horizons that pass chronological out-of-sample quality gates issue directional scenarios.</p></div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{(data.forecasts || []).map(item=><article key={item.horizon} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between"><h3 className="font-semibold">{item.horizon}</h3><span className="text-xs text-slate-400">{item.status}</span></div>
          <p className={'mt-4 text-2xl font-bold '+(item.bias==='bullish'?'text-emerald-400':item.bias==='bearish'?'text-rose-400':'text-slate-300')}>{item.status==='READY'?(item.bias||'neutral').toUpperCase():'WAIT'}</p>
          {item.status==='READY'?<><p className="mt-2 text-lg font-semibold">{money(item.lower)} – {money(item.upper)}</p><p className="text-xs text-slate-400">Empirical lower / upper range</p><div className="mt-3 space-y-1 text-sm"><p>Model midpoint: {money(item.predicted_mid)}</p><p>Expected return estimate: {item.predicted_return_pct?.toFixed(3)}%</p><p>Validation samples: {item.validation_samples}</p><p>Historical directional hit rate: {percent(item.directional_hit_rate)} (not probability)</p></div></>:<p className="mt-3 text-sm text-slate-400">{item.message || 'Model quality gate or historical data requirements were not met. No directional forecast is issued.'}</p>}
        </article>)}</div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900 p-4"><h2 className="font-semibold">Future supply / demand watch zones</h2><p className="mt-1 text-sm text-slate-400">{data.zone_projection_note}</p>
        {data.future_zones?.length?<div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.future_zones.map((zone,i)=><article key={zone.kind+'-'+zone.lower+'-'+i} className="rounded-lg border border-slate-700 bg-slate-950 p-3"><div className="flex justify-between gap-2"><strong>{zone.kind.replaceAll('_',' ').toUpperCase()}</strong><span className="text-xs text-amber-300">{zone.source_status} · WATCH</span></div><p className="mt-3 text-lg font-semibold">{money(zone.lower)} – {money(zone.upper)}</p><p className="mt-1 text-xs text-slate-400">Projection window: {time(zone.projection_start)} to {time(zone.projection_end)}</p><p className="mt-1 text-xs text-slate-400">Forecast path overlap at steps: {zone.overlapping_steps.join(', ')}</p><p className="mt-2 text-xs text-slate-500">{zone.basis}</p></article>)}</div>:<p className="mt-4 text-sm text-slate-400">No active historical zones intersect the validated forecast path. No future zone is invented.</p>}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900 p-4"><h2 className="font-semibold">Validation and limitations</h2><p className="mt-2 text-sm text-slate-400">{data.forecast_accuracy_note}</p><p className="mt-2 text-sm text-slate-400">{data.method}</p><p className="mt-2 text-sm text-slate-500">Source: {data.candle_source || 'configured OHLCV provider'} · {data.candle_count ?? 0} returned candles. Drift status: {data.model_drift_detected?'warning':'no threshold breached'}. Forecast ranges are empirical residual envelopes, not calibrated confidence probabilities or guaranteed future prices.</p></section>
    </>}
    {!data && !error && loading && <p className="text-sm text-slate-400">Loading verified market history and evaluating forecast scenarios…</p>}
  </main>;
}
