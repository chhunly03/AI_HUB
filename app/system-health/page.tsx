'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Service = { status?: string; detail?: string; topic_ready?: boolean | null };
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

        <p className="mt-6 text-xs leading-5 text-slate-500">Checks refresh every 15 seconds. A healthy Kafka connection does not prove Binance is currently publishing candles; market-data freshness requires a separate live-event check.</p>
      </div>
    </main>
  );
}
