'use client';

import { useCallback, useEffect, useState } from 'react';

type ConnectionState = {
  connected?: boolean;
  exchange?: string;
  trading_permission?: boolean;
  live_trading_enabled?: boolean;
  message?: string;
  error?: string;
};

export default function ExchangeConnectionPage() {
  const [state, setState] = useState<ConnectionState>({});
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/exchange/testnet', { cache: 'no-store' });
      const data = await response.json();
      setState(response.ok ? data : { error: data.error || 'Unable to load exchange status.' });
    } catch {
      setState({ error: 'Exchange service is unavailable.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function connect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/exchange/testnet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey, apiSecret }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.detail || 'Unable to connect testnet account.');
      setApiKey('');
      setApiSecret('');
      setMessage(data.message || 'Testnet account connected.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to connect testnet account.');
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    if (!window.confirm('Disconnect this Binance Spot Testnet account and delete its stored credentials?')) return;
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/exchange/testnet', { method: 'DELETE' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to disconnect account.');
      setMessage(data.message || 'Testnet account disconnected.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to disconnect account.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <div className="space-y-2">
        <p className="text-sm font-medium text-emerald-600">AI_HUB · Exchange settings</p>
        <h1 className="text-3xl font-bold tracking-tight">Connect your exchange</h1>
        <p className="text-sm text-muted-foreground">
          Connect a Binance Spot Testnet account to validate the secure connection flow.
          This does not connect to real funds or place orders.
        </p>
      </div>

      <section className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-2">
        <div className="font-semibold">Testnet only · Live trading disabled</div>
        <p className="text-sm text-muted-foreground">
          Create API credentials inside Binance Spot Test Network, not your normal Binance account.
          Never enable withdrawals. Never paste a production API secret here.
        </p>
      </section>

      <section className="rounded-xl border p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Connection status</h2>
          <button className="text-sm underline disabled:opacity-50" onClick={() => void refresh()} disabled={loading || saving}>
            Refresh
          </button>
        </div>
        {loading ? <p className="text-sm text-muted-foreground">Checking connection…</p> : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={state.connected ? 'rounded-full bg-emerald-500/10 px-3 py-1 text-emerald-600' : 'rounded-full bg-muted px-3 py-1'}>
              {state.connected ? 'Connected' : 'Not connected'}
            </span>
            <span className="text-muted-foreground">Binance Spot Testnet</span>
            <span className="rounded-full bg-muted px-3 py-1">Live orders: disabled</span>
          </div>
        )}
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state.connected && (
          <button onClick={() => void disconnect()} disabled={saving} className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50">
            {saving ? 'Please wait…' : 'Disconnect testnet'}
          </button>
        )}
      </section>

      {!state.connected && (
        <form onSubmit={connect} className="rounded-xl border p-5 space-y-4">
          <h2 className="text-lg font-semibold">Connect testnet API credentials</h2>
          <label className="block space-y-1 text-sm">
            <span>Testnet API key</span>
            <input autoComplete="off" value={apiKey} onChange={event => setApiKey(event.target.value)}
              required maxLength={256} className="w-full rounded-lg border bg-transparent px-3 py-2" />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Testnet API secret</span>
            <input type="password" autoComplete="new-password" value={apiSecret}
              onChange={event => setApiSecret(event.target.value)} required maxLength={256}
              className="w-full rounded-lg border bg-transparent px-3 py-2" />
          </label>
          <button type="submit" disabled={saving || !apiKey.trim() || !apiSecret.trim()}
            className="rounded-lg bg-foreground px-4 py-2 font-medium text-background disabled:opacity-50">
            {saving ? 'Verifying…' : 'Verify and connect testnet'}
          </button>
        </form>
      )}

      {message && <p role="status" className="rounded-lg border p-3 text-sm">{message}</p>}
      <p className="text-xs text-muted-foreground">
        API credentials are encrypted by the AI service and scoped to your signed-in AI_HUB account.
        The exchange connection is a technical test only, not a recommendation to trade.
      </p>
    </main>
  );
}
