'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

type User = { id: string; email: string };
type Generation = { id: string; tool: string; prompt: string; result: string; created_at: string };

const toolLinks = [
  { name: 'AI Chat', icon: '✦', description: 'Explore ideas and get answers.' },
  { name: 'AI Writer', icon: '✍', description: 'Create polished written content.' },
  { name: 'Email Generator', icon: '✉', description: 'Draft clear, professional emails.' },
  { name: 'Text Summarizer', icon: '▤', description: 'Get the key points from long text.' },
  { name: 'Translator', icon: '文', description: 'Translate while preserving tone.' },
  { name: 'Social Media Assistant', icon: '◎', description: 'Plan posts and captions.' }
];

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  const [history, setHistory] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const authResponse = await fetch('/api/auth/me', { cache: 'no-store' });
        const authData = await authResponse.json();
        if (!authData.user) {
          window.location.replace('/account');
          return;
        }
        const historyResponse = await fetch('/api/account/history', { cache: 'no-store' });
        if (!historyResponse.ok) throw new Error('Your saved creations could not be loaded.');
        const historyData = await historyResponse.json();
        if (!active) return;
        setUser(authData.user);
        setHistory(Array.isArray(historyData.generations) ? historyData.generations : []);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Something went wrong. Please refresh.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  const recent = useMemo(() => history.slice(0, 6), [history]);

  async function copyResult(item: Generation) {
    try {
      await navigator.clipboard.writeText(item.result);
      setCopiedId(item.id);
    } catch {
      setError('Could not copy this result. Please open it and copy manually.');
    }
  }

  async function signOut() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      window.location.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign out.');
    }
  }

  if (loading) return <main className="dashboard-page"><div className="dashboard-loading">Loading your workspace…</div></main>;

  return (
    <main className="dashboard-page">
      <nav className="nav wrap dashboard-nav">
        <Link className="brand" href="/">✦ sparktools<span>.ai</span></Link>
        <div className="dashboard-nav-actions"><Link href="/">AI studio</Link><Link href="/pricing">Plans</Link><button onClick={signOut}>Sign out</button></div>
      </nav>

      <div className="dashboard-wrap">
        <header className="dashboard-welcome">
          <div><p className="eyebrow">YOUR WORKSPACE</p><h1>Welcome back{user ? ',' : ''}<br /><span>{user?.email ?? 'creator'}.</span></h1><p className="muted">Your ideas, drafts and AI creations — all in one place.</p></div>
          <Link className="dashboard-create" href="/">✦ Create something</Link>
        </header>

        {error && <p className="dashboard-error" role="alert">{error}</p>}

        <section className="dashboard-stats" aria-label="Workspace overview">
          <article className="dashboard-stat"><span>Saved creations</span><strong>{history.length}</strong><small>Your generation history</small></article>
          <article className="dashboard-stat"><span>Current plan</span><strong className="dashboard-plan">Free</strong><small>Billing is not active yet</small></article>
          <article className="dashboard-stat"><span>Usage tracking</span><strong className="dashboard-pending">Coming next</strong><small>No quota is currently displayed</small></article>
        </section>

        <section className="dashboard-section">
          <div className="dashboard-section-head"><div><p className="eyebrow">GET STARTED</p><h2>Pick up where inspiration starts.</h2></div><Link href="/">View all tools ↗</Link></div>
          <div className="dashboard-tools">{toolLinks.map(tool => <Link href="/" className="dashboard-tool" key={tool.name}><span>{tool.icon}</span><div><b>{tool.name}</b><small>{tool.description}</small></div><i>↗</i></Link>)}</div>
        </section>

        <section className="dashboard-section dashboard-history">
          <div className="dashboard-section-head"><div><p className="eyebrow">YOUR LIBRARY</p><h2>Recent creations</h2></div><span>{history.length} saved</span></div>
          {recent.length === 0 ? <div className="dashboard-empty"><span>✧</span><h3>Your library is ready.</h3><p>When you generate something while signed in, it will be saved here for your next visit.</p><Link className="dashboard-create" href="/">Create your first result</Link></div> : <div className="dashboard-creation-list">{recent.map(item => <article className="dashboard-creation" key={item.id}><div className="dashboard-creation-main"><div className="dashboard-creation-meta"><b>{item.tool}</b><time>{dateLabel(item.created_at)}</time></div><p className="dashboard-prompt">{item.prompt}</p><p className="dashboard-result-preview">{item.result}</p></div><button onClick={() => void copyResult(item)}>{copiedId === item.id ? 'Copied ✓' : 'Copy result'}</button></article>)}</div>}
        </section>

        <section className="dashboard-bottom">
          <div><p className="eyebrow">ACCOUNT</p><h2>Everything is just getting started.</h2><p className="muted">Your account and saved creations are ready. Subscription billing, detailed usage limits and account recovery are planned next.</p></div>
          <Link href="/pricing">Explore plans ↗</Link>
        </section>
      </div>
      <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Made for your next big idea.</span></footer>
    </main>
  );
}
