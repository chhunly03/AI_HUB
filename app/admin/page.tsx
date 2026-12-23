'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

type Account = { id: string; email: string; created_at: string; app_entitlements: { plan: string; status: string; monthly_credits: number; credits_remaining: number }[] | { plan: string; status: string; monthly_credits: number; credits_remaining: number } | null };
type UserRow = { id: string; email: string; created_at: string; app_entitlements?: Account['app_entitlements'] };

export default function AdminPage() {
  const [data, setData] = useState<{
    users: number; generations: number; newUsersThisMonth: number; generationsToday: number;
    generationsThisMonth: number; activePaidAccounts: number; creditsRemaining: number;
    plans: { free: number; pro: number; business: number; other: number };
    recentActivity: { date: string; generations: number }[];
  } | null>(null);
  const [accounts, setAccounts] = useState<UserRow[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [plan, setPlan] = useState('free');
  const [status, setStatus] = useState('active');
  const [amount, setAmount] = useState('100');
  const [description, setDescription] = useState('Admin credit adjustment');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    const [overviewResponse, accountsResponse] = await Promise.all([
      fetch('/api/admin/overview', { cache: 'no-store' }),
      fetch('/api/admin/billing', { cache: 'no-store' })
    ]);
    const overview = await overviewResponse.json();
    const accountData = await accountsResponse.json();
    if (!overviewResponse.ok) throw new Error(overview.error || 'Could not load admin analytics.');
    if (!accountsResponse.ok) throw new Error(accountData.error || 'Could not load account entitlements.');
    setData(overview);
    setAccounts(Array.isArray(accountData.users) ? accountData.users : []);
    if (!selectedId && accountData.users?.length) setSelectedId(accountData.users[0].id);
  }

  useEffect(() => {
    load().catch(reason => setError(reason instanceof Error ? reason.message : 'Could not load admin tools.')).finally(() => setLoading(false));
  }, []);

  async function act(action: 'set_plan' | 'adjust_credits') {
    if (!selectedId || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/billing', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'set_plan'
          ? { action, userId: selectedId, plan, status }
          : { action, userId: selectedId, amount: Number(amount), description })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Admin action failed.');
      setNotice(action === 'set_plan' ? 'Account plan updated.' : 'Credit adjustment saved.');
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Admin action failed.'); }
    finally { setBusy(false); }
  }

  const selected = accounts.find(account => account.id === selectedId);
  const entitlement = Array.isArray(selected?.app_entitlements) ? selected?.app_entitlements[0] : selected?.app_entitlements;

  return <main className="feature-page"><nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><ThemeToggle/></div></nav>
    <div className="admin-wrap"><p className="eyebrow">ADMINISTRATION</p><h1>Platform overview</h1><p className="muted">Private operational metrics, account growth, AI usage and entitlement controls.</p>
      {loading ? <p className="admin-state">Loading platform metrics…</p> : error && !data ? <p className="dashboard-error" role="alert">{error}</p> : <>
        <div className="dashboard-stats admin-analytics-stats">
          <article className="dashboard-stat"><span>Registered accounts</span><strong>{data?.users.toLocaleString() ?? 0}</strong><small>+{data?.newUsersThisMonth ?? 0} this month</small></article>
          <article className="dashboard-stat"><span>AI generations</span><strong>{data?.generations.toLocaleString() ?? 0}</strong><small>{data?.generationsToday ?? 0} today</small></article>
          <article className="dashboard-stat"><span>Generations this month</span><strong>{data?.generationsThisMonth.toLocaleString() ?? 0}</strong><small>Month to date</small></article>
          <article className="dashboard-stat"><span>Active paid accounts</span><strong>{data?.activePaidAccounts.toLocaleString() ?? 0}</strong><small>{data?.creditsRemaining.toLocaleString() ?? 0} credits remaining</small></article>
        </div>
        <div className="admin-analytics-grid">
          <section className="admin-billing-panel admin-chart-panel"><p className="eyebrow">AI ACTIVITY</p><h2>Last 7 days</h2>
            <div className="admin-activity-bars">{(data?.recentActivity || []).map(day => {
              const maximum = Math.max(1, ...(data?.recentActivity || []).map(item => item.generations));
              const width = Math.max(day.generations > 0 ? 4 : 0, Math.round(day.generations / maximum * 100));
              return <div className="admin-activity-row" key={day.date}><time>{new Date(day.date + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' })}</time><div className="admin-activity-track"><span style={{ width: width + '%' }} /></div><b>{day.generations}</b></div>;
            })}</div>
          </section>
          <section className="admin-billing-panel admin-plan-panel"><p className="eyebrow">PLAN DISTRIBUTION</p><h2>Accounts by plan</h2>
            <div className="admin-plan-row"><span>Free</span><b>{data?.plans.free ?? 0}</b></div>
            <div className="admin-plan-row"><span>Pro</span><b>{data?.plans.pro ?? 0}</b></div>
            <div className="admin-plan-row"><span>Business</span><b>{data?.plans.business ?? 0}</b></div>
            {(data?.plans.other ?? 0) > 0 && <div className="admin-plan-row"><span>Other</span><b>{data?.plans.other}</b></div>}
          </section>
        </div>
        <section className="admin-billing-panel"><p className="eyebrow">SUBSCRIPTION & CREDIT MANAGEMENT</p><h2>Manage an account</h2><label htmlFor="admin-account">ACCOUNT</label><select id="admin-account" value={selectedId} onChange={event => setSelectedId(event.target.value)}>{accounts.map(account => <option key={account.id} value={account.id}>{account.email} · {account.id.slice(0,8)}</option>)}</select>
          {selected && <p className="admin-current-plan">Current: <b>{entitlement?.plan || 'free'}</b> · {entitlement?.credits_remaining ?? 100} / {entitlement?.monthly_credits ?? 100} credits · {entitlement?.status || 'active'}</p>}
          <div className="admin-control-grid"><div><label htmlFor="admin-plan">PLAN</label><select id="admin-plan" value={plan} onChange={event => setPlan(event.target.value)}><option value="free">Free · 100 credits</option><option value="pro">Pro · 2,000 credits</option><option value="business">Business · 6,000 credits</option></select></div><div><label htmlFor="admin-status">STATUS</label><select id="admin-status" value={status} onChange={event => setStatus(event.target.value)}><option value="active">Active</option><option value="past_due">Past due</option><option value="cancelled">Cancelled</option><option value="suspended">Suspended</option></select></div></div>
          <button className="admin-action-button" disabled={busy || !selectedId} onClick={() => void act('set_plan')}>{busy ? 'Saving…' : 'Save plan & renew credits'}</button>
          <div className="admin-credit-adjust"><h3>Adjust credits</h3><div className="admin-control-grid"><div><label htmlFor="admin-credit-amount">CREDIT CHANGE (+ / −)</label><input id="admin-credit-amount" type="number" step="1" min="-100000" max="100000" value={amount} onChange={event => setAmount(event.target.value)}/></div><div><label htmlFor="admin-credit-description">REASON</label><input id="admin-credit-description" value={description} maxLength={240} onChange={event => setDescription(event.target.value)}/></div></div><button className="admin-action-button secondary" disabled={busy || !selectedId || !Number.isInteger(Number(amount)) || Number(amount) === 0} onClick={() => void act('adjust_credits')}>{busy ? 'Saving…' : 'Apply credit adjustment'}</button></div>
          {notice && <p className="admin-success" role="status">{notice}</p>}{error && <p className="dashboard-error" role="alert">{error}</p>}
          <p className="admin-note">Plan assignment here is an administrative override, not proof of payment. Do not use it as a substitute for verified payment webhooks. Paid checkout is not connected.</p>
        </section>
      </>}
      <p className="admin-note">Admin access is controlled on the server by the ADMIN_EMAILS environment variable. All plan and credit changes are performed through server-verified admin endpoints and recorded in the credit ledger.</p>
    </div>
  </main>;
}
