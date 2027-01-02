'use client';

import { useCallback, useEffect, useState } from 'react';

type Horizon = {
  horizon: string;
  issued: number;
  evaluated: number;
  directional_accuracy: number | null;
  average_return_pct: number | null;
  target_1_hits: number;
  stop_hits: number;
  wait_count: number;
};
type ForecastLedger = {
  symbol: string;
  timeframe: string;
  issued: number;
  evaluated: number;
  pending: number;
  newly_evaluated?: number;
  candle_source?: string;
  candle_count?: number;
  note: string;
  model_health?: {
    status: 'INSUFFICIENT_HISTORY' | 'DEGRADED' | 'STABLE' | string;
    recent_evaluated: number;
    baseline_evaluated: number;
    recent_mae_fraction: number | null;
    baseline_mae_fraction: number | null;
    rule: string;
  };
  by_horizon: Array<{
    horizon: string;
    issued: number;
    evaluated: number;
    pending: number;
    mae_fraction: number | null;
    directional_accuracy: number | null;
  }>;
  by_model: Array<{
    model_version: string;
    issued: number;
    evaluated: number;
    mae_fraction: number | null;
    directional_accuracy: number | null;
  }>;
  recent: Array<{
    id: string;
    horizon: string;
    issued_at: number;
    target_at: number;
    reference_price: number;
    predicted_mid: number | null;
    outcome_price: number | null;
    absolute_error_fraction: number | null;
    direction_correct: boolean | null;
    model_version: string;
  }>;
};

type Performance = {
  symbol: string;
  timeframe: string;
  issued: number;
  evaluated: number;
  pending: number;
  by_horizon: Horizon[];
  recent: Array<{
    id: string; decision: string; horizon: string; issued_at: number;
    outcome_price: number | null; direction_correct: boolean | null;
    setup_result: string | null; model_version: string;
  }>;
  methodology: { directional_accuracy: string; setup_outcome: string; limitations: string };
  newly_evaluated?: number;
  candle_count?: number;
  candle_source?: string;
  error?: string;
};

const timeframes = ['5m', '15m', '1h', '4h', '1d'];

function pct(value: number | null) {
  return value === null || value === undefined ? '—' : (value * 100).toFixed(1) + '%';
}
function signedPct(value: number | null) {
  if (value === null || value === undefined) return '—';
  return (value > 0 ? '+' : '') + value.toFixed(3) + '%';
}

export default function AnalystAccuracyPage() {
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState('1h');
  const [data, setData] = useState<Performance | null>(null);
  const [forecastLedger, setForecastLedger] = useState<ForecastLedger | null>(null);
  const [forecastLedgerError, setForecastLedgerError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ market: 'crypto', symbol, timeframe });
      const response = await fetch('/api/trading/ai-analyst/performance?' + params, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load AI Analyst performance.');
      
      // Normalize optional fields from the analyst performance API before rendering
      const verifiedResult: Performance = {
        ...result,
        issued: typeof result.issued === 'number' ? result.issued : 0,
        evaluated: typeof result.evaluated === 'number' ? result.evaluated : 0,
        pending: typeof result.pending === 'number' ? result.pending : 0,
        by_horizon: Array.isArray(result.by_horizon) ? result.by_horizon.map((h: Horizon) => ({
          ...h,
          directional_accuracy: h.directional_accuracy !== null && h.directional_accuracy !== undefined 
            ? Math.max(0, Math.min(1, Number(h.directional_accuracy))) 
            : null
        })) : [],
        recent: Array.isArray(result.recent) ? result.recent : []
      };

      setData(verifiedResult);

      // Load the separate predictive forecast ledger. This endpoint only
      // evaluates matured rows; it does not issue new forecasts.
      try {
        const ledgerResponse = await fetch('/api/trading/forecast/performance?' + params, { cache: 'no-store' });
        const ledgerResult = await ledgerResponse.json();
        if (!ledgerResponse.ok) throw new Error(ledgerResult.error || 'Could not load predictive forecast ledger.');
        setForecastLedger(ledgerResult as ForecastLedger);
        setForecastLedgerError('');
      } catch (ledgerErr) {
        setForecastLedger(null);
        setForecastLedgerError(ledgerErr instanceof Error ? ledgerErr.message : 'Predictive forecast ledger unavailable.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Performance service unavailable.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe]);

  useEffect(() => { void load(); }, [load]);

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl space-y-6 bg-slate-950 px-4 py-8 text-slate-100 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-cyan-400">AI_HUB · Intelligence Quality</p>
          <h1 className="mt-2 text-3xl font-bold">AI Analyst Performance</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">Review recorded analyst decisions against later market candles. Historical results are measurements, not promises of future accuracy.</p>
        </div>
        <div className="flex flex-wrap gap-2"><a href="/trading/backtest" className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400">Open Multi-Agent Performance Lab</a><a href="/trading" className="rounded-lg border border-slate-700 px-4 py-2 text-sm hover:bg-slate-900">Back to Trading</a></div>
      </header>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <label className="grid gap-1 text-xs text-slate-400">Symbol
          <input value={symbol} onChange={event => setSymbol(event.target.value.toUpperCase())} className="h-10 w-40 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white" maxLength={30} />
        </label>
        <label className="grid gap-1 text-xs text-slate-400">Timeframe
          <select value={timeframe} onChange={event => setTimeframe(event.target.value)} className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white">
            {timeframes.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <button onClick={() => void load()} disabled={loading || !symbol.trim()} className="h-10 rounded-lg bg-cyan-500 px-4 text-sm font-semibold text-slate-950 disabled:opacity-50">{loading ? 'Updating…' : 'Refresh & Evaluate'}</button>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-900 bg-rose-950/40 p-4 text-sm text-rose-200">{error}</div>}
      {data && <>
        <section className="grid gap-3 sm:grid-cols-3">
          <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Decisions recorded</p><p className="mt-2 text-3xl font-semibold">{data.issued}</p></article>
          <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Matured & evaluated</p><p className="mt-2 text-3xl font-semibold">{data.evaluated}</p></article>
          <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Pending outcomes</p><p className="mt-2 text-3xl font-semibold">{data.pending}</p></article>
        </section>

        <section className="space-y-4 rounded-xl border border-cyan-900/70 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-400">Predictive market intelligence</p>
              <h2 className="mt-1 text-xl font-semibold">Forecast accuracy ledger · {timeframe}</h2>
              <p className="mt-1 text-xs text-slate-400">Forecast model outputs are scored separately from conversational BUY/SELL/WAIT decisions.</p>
            </div>
            <span className="text-xs text-slate-500">Newly evaluated this refresh: {forecastLedger?.newly_evaluated ?? 0}</span>
          </div>
          {forecastLedgerError && <p role="alert" className="rounded-lg border border-amber-900 bg-amber-950/30 p-3 text-sm text-amber-200">{forecastLedgerError}</p>}
          {forecastLedger && <>
            {forecastLedger.model_health && <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="text-xs text-slate-400">Forecast model health</p><p className="mt-1 text-sm font-semibold">{forecastLedger.model_health.status.replaceAll('_', ' ')}</p></div>
                <span className="text-xs text-slate-500">{forecastLedger.model_health.recent_evaluated} recent · {forecastLedger.model_health.baseline_evaluated} baseline outcomes</span>
              </div>
              <p className="mt-2 text-xs text-slate-500">{forecastLedger.model_health.rule}</p>
            </div>}
            <div className="grid gap-3 sm:grid-cols-3">
              <article className="rounded-lg border border-slate-800 bg-slate-950/70 p-3"><p className="text-xs text-slate-400">Forecasts issued</p><p className="mt-1 text-2xl font-semibold">{forecastLedger.issued}</p></article>
              <article className="rounded-lg border border-slate-800 bg-slate-950/70 p-3"><p className="text-xs text-slate-400">Matured & scored</p><p className="mt-1 text-2xl font-semibold">{forecastLedger.evaluated}</p></article>
              <article className="rounded-lg border border-slate-800 bg-slate-950/70 p-3"><p className="text-xs text-slate-400">Awaiting outcome</p><p className="mt-1 text-2xl font-semibold">{forecastLedger.pending}</p></article>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="bg-slate-950/70 text-xs text-slate-400"><tr><th className="p-3">Forecast horizon</th><th className="p-3">Issued</th><th className="p-3">Evaluated</th><th className="p-3">Direction hit rate</th><th className="p-3">MAE</th></tr></thead>
                <tbody>{forecastLedger.by_horizon.map(row => <tr key={row.horizon} className="border-t border-slate-800">
                  <td className="p-3 font-semibold">{row.horizon}</td><td className="p-3">{row.issued}</td><td className="p-3">{row.evaluated}</td>
                  <td className="p-3">{row.directional_accuracy === null ? '—' : pct(row.directional_accuracy)}</td>
                  <td className="p-3">{row.mae_fraction === null ? '—' : pct(row.mae_fraction)}</td>
                </tr>)}</tbody>
              </table>
              {!forecastLedger.by_horizon.length && <p className="p-4 text-sm text-slate-400">No predictive forecasts have been recorded for this symbol and timeframe yet.</p>}
            </div>
            {forecastLedger.by_model.length > 0 && <div>
              <h3 className="mb-2 text-sm font-semibold">Performance by model version</h3>
              <div className="flex flex-wrap gap-2">{forecastLedger.by_model.map(model => <div key={model.model_version} className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
                <p className="font-medium text-slate-200">{model.model_version}</p>
                <p className="mt-1 text-slate-400">{model.evaluated}/{model.issued} evaluated · Hit rate {model.directional_accuracy === null ? '—' : pct(model.directional_accuracy)} · MAE {model.mae_fraction === null ? '—' : pct(model.mae_fraction)}</p>
              </div>)}</div>
            </div>}
            <div className="overflow-x-auto">
              <h3 className="mb-2 text-sm font-semibold">Latest predictive forecasts</h3>
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-950/70 text-slate-400"><tr><th className="p-2">Horizon</th><th className="p-2">Issued (UTC)</th><th className="p-2">Predicted</th><th className="p-2">Actual</th><th className="p-2">Result</th><th className="p-2">Model version</th></tr></thead>
                <tbody>{forecastLedger.recent.map(row => <tr key={row.id} className="border-t border-slate-800">
                  <td className="p-2">{row.horizon}</td><td className="p-2">{new Date(row.issued_at * 1000).toLocaleString()}</td>
                  <td className="p-2">{row.predicted_mid === null ? '—' : row.predicted_mid.toLocaleString(undefined, { maximumFractionDigits: 8 })}</td>
                  <td className="p-2">{row.outcome_price === null ? 'Pending' : row.outcome_price.toLocaleString(undefined, { maximumFractionDigits: 8 })}</td>
                  <td className="p-2">{row.direction_correct === null ? 'Pending' : row.direction_correct ? 'Correct' : 'Incorrect'}</td>
                  <td className="p-2 text-slate-400">{row.model_version}</td>
                </tr>)}</tbody>
              </table>
              {!forecastLedger.recent.length && <p className="p-4 text-sm text-slate-400">No forecast records yet. Open Trading to generate the first model forecast.</p>}
            </div>
            <p className="text-xs text-slate-500">Market source: {forecastLedger.candle_source || '—'} · {forecastLedger.candle_count || 0} candles. {forecastLedger.note}</p>
          </>}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Performance by forecast horizon</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {['15m', '1h', '4h', '24h'].map(horizon => {
              const item = data.by_horizon.find(row => row.horizon === horizon);
              return <article key={horizon} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                <div className="flex items-center justify-between"><h3 className="font-semibold">{horizon}</h3><span className="text-xs text-slate-500">{item?.evaluated || 0} evaluated</span></div>
                <p className="mt-4 text-2xl font-semibold">{pct(item?.directional_accuracy ?? null)}</p>
                <p className="text-xs text-slate-400">Directional accuracy · BUY/SELL only</p>
                <div className="mt-4 grid grid-cols-2 gap-2 text-sm"><div><p className="text-slate-500">Average return</p><p>{signedPct(item?.average_return_pct ?? null)}</p></div><div><p className="text-slate-500">TP1 / Stop</p><p>{item?.target_1_hits ?? 0} / {item?.stop_hits ?? 0}</p></div></div>
                <p className="mt-3 text-xs text-slate-500">{item?.issued || 0} forecasts · {item?.wait_count || 0} WAIT</p>
              </article>;
            })}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
          <div className="border-b border-slate-800 p-4"><h2 className="font-semibold">Recent recorded decisions</h2><p className="mt-1 text-xs text-slate-400">Outcomes appear after each forecast horizon matures and market candles are refreshed.</p></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-950/70 text-xs text-slate-400"><tr><th className="p-3">Decision</th><th className="p-3">Horizon</th><th className="p-3">Issued (UTC)</th><th className="p-3">Direction</th><th className="p-3">Setup result</th><th className="p-3">Model</th></tr></thead>
            <tbody>{data.recent.map(row => <tr key={row.id} className="border-t border-slate-800"><td className="p-3 font-semibold">{row.decision}</td><td className="p-3">{row.horizon}</td><td className="p-3">{new Date(row.issued_at * 1000).toLocaleString()}</td><td className="p-3">{row.direction_correct === null ? 'Pending / WAIT' : row.direction_correct ? 'Correct' : 'Incorrect'}</td><td className="p-3">{row.setup_result || '—'}</td><td className="p-3 text-xs text-slate-400">{row.model_version}</td></tr>)}</tbody>
          </table></div>
          {!data.recent.length && <p className="p-6 text-sm text-slate-400">No analyst forecasts recorded yet. Open the trading chart and run an AI Analyst analysis to begin collecting observations.</p>}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="font-semibold">Evaluation rules and limitations</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-400">
            <li>{data.methodology.directional_accuracy}</li>
            <li>{data.methodology.setup_outcome}</li>
            <li>{data.methodology.limitations}</li>
          </ul>
          <p className="mt-3 text-xs text-slate-500">Source: {data.candle_source || 'Configured market candle provider'} · {data.candle_count || 0} candles · Newly evaluated this refresh: {data.newly_evaluated || 0}.</p>
        </section>
      </>}
      {!data && !error && loading && <p className="text-sm text-slate-400">Loading forecast history…</p>}
    </main>
  );
}