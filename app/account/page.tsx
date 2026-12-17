'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

type User = { id: string; email: string };
type Generation = { id: string; tool: string; prompt: string; result: string; created_at: string };

export default function AccountPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [history, setHistory] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function loadAccount() {
    setLoading(true);
    try {
      const response = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await response.json();
      setUser(data.user ?? null);
      if (data.user) {
        const historyResponse = await fetch('/api/account/history', { cache: 'no-store' });
        const historyData = await historyResponse.json();
        setHistory(Array.isArray(historyData.generations) ? historyData.generations : []);
      } else {
        setHistory([]);
      }
    } catch {
      setError('Could not load your account. Please refresh and try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadAccount(); }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not complete your request.');
      setUser(data.user);
      setPassword('');
      setMessage(mode === 'register' ? 'Your account has been created.' : 'You are now signed in.');
      const historyResponse = await fetch('/api/account/history', { cache: 'no-store' });
      const historyData = await historyResponse.json();
      setHistory(Array.isArray(historyData.generations) ? historyData.generations : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      setUser(null);
      setHistory([]);
      setMessage('You have been signed out.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <nav className="nav wrap auth-nav">
        <Link className="brand" href="/">✦ sparktools<span>.ai</span></Link>
        <Link className="nav-link" href="/">Back to tools</Link>
      </nav>
      <section className="auth-layout">
        <div className="auth-heading">
          <span className="auth-logo">✦</span>
          <p className="eyebrow">YOUR CREATIVE WORKSPACE</p>
          <h1>{user ? 'Welcome back.' : 'A space for everything you create.'}</h1>
          <p className="muted">Sign in or create a free account to keep your AI creations saved and ready whenever you return.</p>
        </div>

        <div className="auth-card">
          {loading ? <p className="auth-loading">Loading your account…</p> : user ? (
            <>
              <div className="auth-card-head">
                <p className="eyebrow">WORKSPACE</p>
                <h2>{user.email}</h2>
                <p className="muted">Your creations are saved here whenever you use SparkTools while signed in.</p>
              </div>
              <div className="auth-account-actions">
                <Link className="auth-secondary" href="/">Open AI studio</Link>
                <button className="auth-secondary" onClick={logout} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button>
              </div>
              <div className="auth-history">
                <div className="auth-history-heading"><h3>Your recent creations</h3><span>{history.length} saved</span></div>
                {history.length === 0 ? <p className="muted">No saved generations yet. Create something while signed in and it will appear here.</p> : history.map(item => (
                  <article className="history-row" key={item.id}>
                    <div><b>{item.tool}</b><p>{item.prompt}</p><small>{new Date(item.created_at).toLocaleString()}</small></div>
                    <button onClick={() => navigator.clipboard.writeText(item.result).catch(() => setError('Could not copy this result.'))}>Copy result</button>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="auth-card-head">
                <p className="eyebrow">{mode === 'login' ? 'GOOD TO SEE YOU AGAIN' : 'START CREATING'}</p>
                <h2>{mode === 'login' ? 'Welcome back' : 'Create your free account'}</h2>
                <p className="muted">{mode === 'login' ? 'Sign in to pick up where you left off.' : 'Create your personal space and keep your AI work in one place.'}</p>
              </div>
              <form className="auth-form" onSubmit={submit}>
                <label className="auth-field">Email address
                  <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
                </label>
                <label className="auth-field">Password
                  <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 10 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === 'register' ? 'At least 10 characters' : 'Your password'} />
                </label>
                {mode === 'register' && <p className="muted" style={{ fontSize: 12, margin: '-5px 0 0' }}>Use at least 10 characters. Your password is securely hashed before it is stored.</p>}
                <button className="auth-submit" type="submit" disabled={busy}>{busy ? <><span className="auth-spinner" /> Please wait…</> : mode === 'login' ? 'Sign in' : 'Create account'}</button>
                <p className="auth-switch">{mode === 'login' ? "Don't have an account?" : 'Already have an account?'}{' '}
                  <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setMessage(''); }}>{mode === 'login' ? 'Create one' : 'Sign in'}</button>
                </p>
              </form>
              <p className="auth-privacy">Your password is never stored in plain text. Sessions use a secure, HTTP-only cookie.</p>
            </>
          )}
          {error && <div className="account-alert" role="alert"><b>Something went wrong</b><p>{error}</p></div>}
          {message && <p className="account-success" role="status">{message}</p>}
        </div>
      </section>
    </main>
  );
}
