'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Service = { status?: string; detail?: string; topic_ready?: boolean | null };
type DataQuality = { status?: string; symbol?: string; timeframe?: string; candle_count?: number; latest_candle_age_seconds?: number | null; duplicate_count?: number; invalid_count?: number; estimated_missing_intervals?: number; chart_source?: string; source?: string; issues?: string[]; detail?: string; note?: string };
type LiveEvent = { symbol?: string; timeframe?: string; source?: string; age_seconds?: number; latency_ms?: number; event_count?: number; freshness?: string; last_event_at?: string; candle_closed?: boolean };
type LiveEvents = { observer?: { status?: string; detail?: string }; tracked_pairs?: number; events?: LiveEvent[]; checked_at?: string };
type Health = {
  overall?: string;
  checked_at?: string;
  services?: Record<string, Service>;
};

const labels: Record<string, string> = {
  nextjs: 'Next.js',
  ai_service: 'AI Service',
  kafka: 'Kafka',
  market_stream: 'Market Stream',
};

function stateLabel(status?: string) {
  if (status === 'ok' || status === 'connected' || status === 'ready' || status === 'healthy') return 'Healthy';
  if (status === 'not_configured') return 'Not configured';
  if (status === 'unknown') return 'Unknown';
  return 'Degraded';
}

export default function SystemHealthPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState('');
  const [qualities, setQualities] = useState<DataQuality[]>([]);
  const [qualityError, setQualityError] = useState('');
  const [liveEvents, setLiveEvents] = useState<LiveEvents | null>(null);
  const [liveError, setLiveError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/system-health', { cache: 'no-store' });
      const data = await response.json();
      setHealth(data);
      setError('');
      setLastChecked(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load system health.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const refreshQuality = useCallback(async () => {
    try {
      const symbols = ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT'];
      const results = await Promise.all(symbols.map(async (symbol) => {
        const response = await fetch('/api/market-data/quality?symbol=' + symbol + '&timeframe=5m', { cache: 'no-store' });
        return await response.json() as DataQuality;
      }));
      setQualities(results);
      setQualityError('');
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'Market data quality check failed.');
    }
  }, []);

  useEffect(() => {
    void refreshQuality();
    const timer = window.setInterval(() => void refreshQuality(), 30000);
    return () => window.clearInterval(timer);
  }, [refreshQuality]);
  const refreshLiveEvents = useCallback(async () => {
    try {
      const response = await fetch('/api/system-health/market-events', { cache: 'no-store' });
      const data = await response.json() as LiveEvents;
      setLiveEvents(data);
      setLiveError('');
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Could not load Kafka event monitor.');
    }
  }, []);

  useEffect(() => {
    void refreshLiveEvents();
    const timer = window.setInterval(() => void refreshLiveEvents(), 5000);
    return () => window.clearInterval(timer);
  }, [refreshLiveEvents]);
  const services = health?.services || {};
  const overall = health?.overall || 'unknown';

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/trading" className="mb-3 inline-block text-sm text-violet-300 hover:text-violet-200">← Back to Trading</Link>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-violet-300">AI_HUB Operations</p>
            <h1 className="mt-2 text-3xl font-bold">System Health Center</h1>
            <p className="mt-2 text-sm text-slate-400">Live checks for the website, AI service, Kafka and market stream.</p>
          </div>
          <button onClick={() => { setLoading(true); void refresh(); }} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-800">Refresh now</button>
        </div>

        <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-slate-400">Overall system status</p>
              <p className="mt-1 text-2xl font-bold">{overall === 'healthy' ? 'All checked services healthy' : 'System needs attention'}</p>
            </div>
            <span className={overall === 'healthy' ? 'rounded-full bg-emerald-400/10 px-3 py-1 text-sm font-semibold text-emerald-300' : 'rounded-full bg-amber-400/10 px-3 py-1 text-sm font-semibold text-amber-300'}>{overall.toUpperCase()}</span>
          </div>
          <p className="mt-3 text-xs text-slate-500">{loading ? 'Checking services…' : error || (lastChecked ? 'Last checked locally at ' + lastChecked : 'Waiting for first check')}</p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          {Object.entries(labels).map(([key, label]) => {
            const item = services[key];
            const status = item?.status || 'unknown';
            const good = ['ok', 'connected', 'ready', 'healthy'].includes(status);
            return (
              <article key={key} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">{label}</h2>
                  <span className={good ? 'rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-bold text-emerald-300' : 'rounded-full bg-rose-400/10 px-3 py-1 text-xs font-bold text-rose-300'}>{stateLabel(status)}</span>
                </div>
                <p className="mt-3 break-words text-sm leading-6 text-slate-400">{item?.detail || (loading ? 'Checking…' : 'No health information returned.')}</p>
                {key === 'market_stream' && item?.topic_ready === false && <p className="mt-2 text-xs text-amber-300">Kafka topic has not been created yet.</p>}
              </article>
            );
          })}
        </section>

        <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Market data quality</p>
              <h2 className="mt-1 text-xl font-bold">BTCUSDT · 5m</h2>
            </div>
            <span className={quality?.status === 'healthy' ? 'rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-bold text-emerald-300' : 'rounded-full bg-amber-400/10 px-3 py-1 text-xs font-bold text-amber-300'}>{(quality?.status || 'checking').toUpperCase()}</span>
          </div>
          {quality ? <>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-500">Candles checked</p><p className="mt-1 text-xl font-semibold">{quality.candle_count ?? '—'}</p></div>
              <div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-500">Latest candle age</p><p className="mt-1 text-xl font-semibold">{quality.latest_candle_age_seconds == null ? '—' : quality.latest_candle_age_seconds + 's'}</p></div>
              <div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-500">Duplicates / invalid</p><p className="mt-1 text-xl font-semibold">{quality.duplicate_count ?? 0} / {quality.invalid_count ?? 0}</p></div>
              <div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-500">Missing intervals</p><p className="mt-1 text-xl font-semibold">{quality.estimated_missing_intervals ?? 0}</p></div>
            </div>
            <p className="mt-3 text-xs text-slate-500">Source: {quality.chart_source || quality.source || 'Configured chart provider'}. {quality.note || ''}</p>
            {!!quality.issues?.length && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-300">{quality.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
          </> : <p className="mt-3 text-sm text-slate-400">{qualityError || 'Checking observed chart candles…'}</p>}
        </section>

        <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Market data quality</p><h2 className="mt-1 text-xl font-bold">Crypto watchlist · 5m candles</h2></div>
            <span className="text-xs text-slate-500">Refreshes every 30 seconds</span>
          </div>
          {qualities.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">{qualities.map((item) => {
            const good = item.status === 'healthy';
            return <article key={item.symbol} className="rounded-xl border border-slate-800 bg-slate-950 p-4">
              <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{item.symbol || "Unknown symbol"}</h3><span className={good ? "rounded-full bg-emerald-400/10 px-2 py-1 text-xs font-bold text-emerald-300" : "rounded-full bg-amber-400/10 px-2 py-1 text-xs font-bold text-amber-300"}>{(item.status || "unknown").toUpperCase()}</span></div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <p className="text-slate-400">Candles: <strong className="text-slate-100">{item.candle_count ?? "—"}</strong></p>
                <p className="text-slate-400">Latest age: <strong className="text-slate-100">{item.latest_candle_age_seconds == null ? "—" : item.latest_candle_age_seconds + "s"}</strong></p>
                <p className="text-slate-400">Duplicates: <strong className="text-slate-100">{item.duplicate_count ?? "—"}</strong></p>
                <p className="text-slate-400">Invalid: <strong className="text-slate-100">{item.invalid_count ?? "—"}</strong></p>
              </div>
              {item.issues?.length ? <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-amber-300">{item.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul> : null}
              <p className="mt-2 text-[11px] text-slate-500">{item.chart_source || item.source || item.detail || "Configured chart provider"}</p>
            </article>;
          })}</div> : <p className="mt-3 text-sm text-slate-400">{qualityError || "Checking market candles…"}</p>}
        </section>
        <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Kafka live event observability</p><h2 className="mt-1 text-xl font-bold">Actual market events by symbol and timeframe</h2></div>
            <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold">{liveEvents?.tracked_pairs ?? 0} tracked pairs</span>
          </div>
          <p className="mt-2 text-xs text-slate-400">Observer: {liveEvents?.observer?.status || "checking"} · Refreshes every 5 seconds. Events are observed directly from Kafka by a separate consumer group.</p>
          {liveEvents?.observer?.detail ? <p className="mt-1 text-xs text-slate-500">{liveEvents.observer.detail}</p> : null}
          {liveError ? <p className="mt-3 text-sm text-amber-300">{liveError}</p> : null}
          {liveEvents?.events?.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="text-xs uppercase text-slate-500"><tr><th className="pb-2">Symbol</th><th className="pb-2">Timeframe</th><th className="pb-2">Freshness</th><th className="pb-2">Source</th><th className="pb-2">Last event age</th><th className="pb-2">Latency</th><th className="pb-2">Events</th></tr></thead><tbody>{liveEvents.events.map((item) => <tr key={(item.symbol || "") + ":" + (item.timeframe || "")} className="border-t border-slate-800"><td className="py-3 font-semibold">{item.symbol}</td><td>{item.timeframe}</td><td><span className={item.freshness === "live" ? "text-emerald-300" : "text-amber-300"}>{(item.freshness || "unknown").toUpperCase()}</span></td><td>{item.source || "unknown"}</td><td>{item.age_seconds == null ? "—" : item.age_seconds + "s"}</td><td>{item.latency_ms == null ? "—" : item.latency_ms + "ms"}</td><td>{item.event_count ?? "—"}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-slate-400">No Kafka candle events observed by this AI service process yet. This is not evidence that Binance is live.</p>}
        </section>
        <p className="mt-6 text-xs leading-5 text-slate-500">Checks refresh every 15 seconds. A healthy Kafka connection does not prove Binance is currently publishing candles; market-data freshness requires a separate live-event check.</p>
      </div>
    </main>
  );
}
