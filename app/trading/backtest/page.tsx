'use client';

import { useState } from 'react';

type Agent = {
  id: string;
  name: string;
  evaluated: number;
  correct: number;
  bullish: number;
  bearish: number;
  neutral: number;
  directional_accuracy_pct: number | null;
  average_aligned_forward_return_pct: number | null;
};
type Replay = {
  symbol: string;
  timeframe: string;
  horizon_bars: number;
  step_bars: number;
  candles_used: number;
  samples: number;
  method: string;
  baseline_heuristic: {
    evaluated: number;
    correct: number;
    wait: number;
    directional_accuracy_pct: number | null;
  };
  manager: {
    buy: number;
    sell: number;
    wait: number;
    directional_evaluated: number;
    directional_accuracy_pct: number | null;
    directional_coverage_pct: number;
    status: string;
    limitation: string;
  };
  agents: Agent[];
  samples_preview: Array<{
    signal_time: number;
    outcome_time: number;
    actual_direction: string;
    heuristic_direction: string;
    manager_decision: string;
    agent_stances: Record<string, string>;
  }>;
  methodology: Record<string, string>;
  candle_source?: string;
};

const timeframes = ['5m', '15m', '1h', '4h', '1d'];

function percent(value: number | null | undefined) {
  return value === null || value === undefined ? 'Not enough samples' : value.toFixed(1) + '%';
}
function time(value: number) {
  return new Date(value * 1000).toLocaleString();
}

export default function MultiAgentBacktestPage() {
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState('1h');
  const [horizon, setHorizon] = useState(12);
  const [step, setStep] = useState(5);
  const [data, setData] = useState<Replay | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function runReplay() {
    setLoading(true);
    setError('');
    setData(null);
    try {
      const response = await fetch('/api/trading/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          market: 'crypto', symbol, timeframe,
          horizon_bars: horizon, step_bars: step,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Historical replay failed.');
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Historical replay failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-cyan-400">AI_HUB · Intelligence validation</p>
          <h1 className="text-3xl font-bold tracking-tight">Multi-Agent Performance Lab</h1>
          <p className="max-w-3xl text-sm text-slate-400">
            Replay historical candles and score each specialist against later observed price movement.
            This is an evidence scorecard, not a promise of profitable trades.
          </p>
        </header>

        <section className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-5">
          <label className="space-y-1 text-xs text-slate-400">Symbol
            <input value={symbol} onChange={event => setSymbol(event.target.value.toUpperCase())}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500" />
          </label>
          <label className="space-y-1 text-xs text-slate-400">Timeframe
            <select value={timeframe} onChange={event => setTimeframe(event.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
              {timeframes.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs text-slate-400">Outcome horizon (bars)
            <input type="number" min={1} max={100} value={horizon}
              onChange={event => setHorizon(Number(event.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" />
          </label>
          <label className="space-y-1 text-xs text-slate-400">Replay step (bars)
            <input type="number" min={1} max={50} value={step}
              onChange={event => setStep(Number(event.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" />
          </label>
          <div className="flex items-end">
            <button onClick={runReplay} disabled={loading || !symbol.trim() || horizon < 1 || horizon > 100 || step < 1 || step > 50}
              className="w-full rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50">
              {loading ? 'Replaying history…' : 'Run historical replay'}
            </button>
          </div>
        </section>

        {error && <div role="alert" className="rounded-xl border border-rose-900 bg-rose-950/30 p-4 text-sm text-rose-200">{error}</div>}
        {loading && <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-300">Running causal analysis over historical candle prefixes. Larger histories can take a little longer.</div>}

        {data && <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Historical candles</p><p className="mt-2 text-2xl font-semibold">{data.candles_used}</p></article>
            <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Replay samples</p><p className="mt-2 text-2xl font-semibold">{data.samples}</p></article>
            <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Baseline heuristic accuracy</p><p className="mt-2 text-2xl font-semibold">{percent(data.baseline_heuristic.directional_accuracy_pct)}</p><p className="mt-1 text-xs text-slate-500">{data.baseline_heuristic.evaluated} directional outcomes</p></article>
            <article className="rounded-xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">Main Manager directional coverage</p><p className="mt-2 text-2xl font-semibold">{percent(data.manager.directional_coverage_pct)}</p><p className="mt-1 text-xs text-slate-500">{data.manager.wait} WAIT decisions</p></article>
          </section>

          <section className="rounded-xl border border-amber-800/70 bg-amber-950/20 p-4">
            <h2 className="font-semibold text-amber-200">Historical model limitation</h2>
            <p className="mt-2 text-sm text-amber-100/80">{data.manager.limitation}</p>
            <p className="mt-2 text-xs text-amber-100/60">The current model registry does not retain point-in-time approval snapshots. This replay deliberately does not apply today's approved model to old candles, which would create look-ahead bias.</p>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div><h2 className="text-xl font-semibold">Specialist agent scorecard</h2><p className="text-xs text-slate-400">Accuracy is calculated only when an agent gives a directional stance and a later directional outcome exists.</p></div>
              <span className="text-xs text-slate-500">{data.symbol} · {data.timeframe} · {data.horizon_bars ?? horizon} bars</span>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.agents.map(agent => <article key={agent.id} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                <div className="flex items-start justify-between gap-3"><h3 className="font-semibold">{agent.name}</h3><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] uppercase text-slate-400">{agent.id}</span></div>
                <p className="mt-3 text-2xl font-semibold">{percent(agent.directional_accuracy_pct)}</p>
                <p className="text-xs text-slate-500">{agent.evaluated} directional evaluations</p>
                <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-950 p-2"><p className="text-slate-500">Bullish</p><p className="mt-1 font-semibold">{agent.bullish}</p></div>
                  <div className="rounded-lg bg-slate-950 p-2"><p className="text-slate-500">Bearish</p><p className="mt-1 font-semibold">{agent.bearish}</p></div>
                  <div className="rounded-lg bg-slate-950 p-2"><p className="text-slate-500">Neutral</p><p className="mt-1 font-semibold">{agent.neutral}</p></div>
                </div>
                <p className="mt-3 text-xs text-slate-400">Average aligned forward return: {agent.average_aligned_forward_return_pct === null ? '—' : agent.average_aligned_forward_return_pct.toFixed(3) + '%'}</p>
              </article>)}
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
            <div className="border-b border-slate-800 p-4"><h2 className="font-semibold">Recent replay observations</h2><p className="mt-1 text-xs text-slate-400">Historical signal and later observed direction. Timestamps are UTC-based source candle times.</p></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-xs">
                <thead className="bg-slate-950 text-slate-400"><tr><th className="p-3">Signal time</th><th className="p-3">Outcome time</th><th className="p-3">Actual</th><th className="p-3">Heuristic</th><th className="p-3">Manager</th><th className="p-3">Technical</th><th className="p-3">SMC</th><th className="p-3">Liquidity</th></tr></thead>
                <tbody>{data.samples_preview.map((sample, index) => <tr key={sample.signal_time + '-' + index} className="border-t border-slate-800">
                  <td className="p-3">{time(sample.signal_time)}</td><td className="p-3">{time(sample.outcome_time)}</td><td className="p-3">{sample.actual_direction}</td><td className="p-3">{sample.heuristic_direction}</td><td className="p-3">{sample.manager_decision}</td><td className="p-3">{sample.agent_stances.technical}</td><td className="p-3">{sample.agent_stances.smc}</td><td className="p-3">{sample.agent_stances.liquidity}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="font-semibold">Replay methodology and limitations</h2>
            <dl className="mt-3 space-y-3 text-xs text-slate-400">
              {Object.entries(data.methodology).map(([key, value]) => <div key={key}><dt className="font-semibold text-slate-300">{key.replaceAll('_', ' ')}</dt><dd className="mt-1">{value}</dd></div>)}
            </dl>
            <p className="mt-3 text-xs text-slate-500">Data source: {data.candle_source || 'configured chart market-data provider'} · Replay method: {data.method}</p>
          </section>
        </>}
      </div>
    </main>
  );
}
