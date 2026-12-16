'use client';

import { useEffect, useMemo, useState } from 'react';
import { createBrowserSupabase, isSupabaseConfigured } from '../lib/supabase-browser';

const tools = [
  { id: 'chat', name: 'AI Chat', icon: '✦', description: 'Ask questions and explore ideas.' },
  { id: 'write', name: 'AI Writer', icon: '✍', description: 'Create articles, captions and descriptions.' },
  { id: 'email', name: 'Email Generator', icon: '✉', description: 'Write polished professional emails.' },
  { id: 'summarize', name: 'Text Summarizer', icon: '▤', description: 'Find the key points in long text.' },
  { id: 'translate', name: 'Translator', icon: '文', description: 'Translate while preserving tone.' },
  { id: 'ideas', name: 'Business Name Ideas', icon: '✧', description: 'Discover memorable brand names.' }
];
const examples: Record<string, string> = {
  chat: 'Explain compound interest with a simple example.',
  write: 'Write a friendly introduction for a small online coffee shop.',
  email: 'Write a polite email asking a client to confirm our Friday meeting.',
  summarize: 'Paste the text you want summarized here.',
  translate: 'Translate to Khmer: Welcome to our website. We are happy to help you.',
  ideas: 'Suggest 12 modern brand names for an eco-friendly skincare business.'
};

export default function Home() {
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [active, setActive] = useState(tools[0]);
  const [input, setInput] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accountMessage, setAccountMessage] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [premium, setPremium] = useState(false);
  const [supabaseReady, setSupabaseReady] = useState<boolean | null>(null);\n  const accountConfigured = isSupabaseConfigured && supabaseReady !== false;

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSessionToken(data.session?.access_token || ''));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setSessionToken(session?.access_token || ''));
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    let active = true;
    fetch('/api/health', { cache: 'no-store' })
      .then(response => response.json())
      .then(data => { if (active) setSupabaseReady(Boolean(data.dependencies?.supabase)); })
      .catch(() => { if (active) setSupabaseReady(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!sessionToken) { setPremium(false); return; }
    let mounted = true;
    const refreshPlan = async () => {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('status,paid_until')
        .maybeSingle();
      if (!mounted || error) return;
      setPremium(Boolean(
        data?.status === 'active' &&
        data.paid_until &&
        new Date(data.paid_until) > new Date()
      ));
    };
    refreshPlan();
    const interval = window.setInterval(refreshPlan, 30000);
    window.addEventListener('focus', refreshPlan);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshPlan);
    };
  }, [sessionToken, supabase]);

  async function accountAction(mode: 'signin' | 'signup') {
    setAccountMessage('');
    if (!accountConfigured) {
      setAccountMessage('Account sign-in is not configured on this deployment. Please contact the site administrator.');
      return;
    }
    if (!email || password.length < 6) { setAccountMessage('Enter a valid email and a password of at least 6 characters.'); return; }
    const result = mode === 'signup'
      ? await supabase.auth.signUp({ email, password })
      : await supabase.auth.signInWithPassword({ email, password });
    if (result.error) { setAccountMessage(result.error.message); return; }
    if (result.data.session) {
      setSessionToken(result.data.session.access_token);
      setAccountMessage('You are signed in.');
    } else {
      setAccountMessage('Check your email to confirm your account, then sign in.');
    }
  }

  async function generate() {
    if (!input.trim()) return;
    if (!sessionToken) { setError('Create a free account or sign in to use AI tools.'); return; }
    setLoading(true); setError(''); setResult('');
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + sessionToken },
        body: JSON.stringify({ tool: active.id, input })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Request failed.');
      setResult(data.result || 'No response was generated.');
      setPremium(Boolean(data.premium));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally { setLoading(false); }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setSessionToken(''); setPremium(false); setAccountMessage('You have signed out.');
  }

  return (
    <main>
      <nav className="nav wrap">
        <a className="brand" href="#">✦ sparktools<span>.ai</span></a>
        <div className="nav-actions"><a className="nav-link" href="/subscribe">Premium · $2/month</a><a className="nav-link" href="#tools">Explore tools</a></div>
      </nav>

      <header className="hero wrap">
        <p className="eyebrow">YOUR EVERYDAY AI TOOLKIT</p>
        <h1>Make more possible<br/><span>with AI.</span></h1>
        <p className="lead">Six focused AI tools for writing, thinking and getting work done.</p>
        <a className="primary" href="#tools">Explore the tools ↓</a>
      </header>

      <section className="wrap account-shell">
        <div className="account-card">
          <div>
            <p className="eyebrow">YOUR ACCOUNT</p>
            <h2>{sessionToken ? (premium ? 'Premium member' : 'Free trial account') : 'Sign in or create an account'}</h2>
            <p className="muted">{sessionToken ? (premium ? 'Premium access is active. Enjoy all AI tools.' : 'Your free plan includes 5 AI requests each day.') : 'Create a free account to try AI_HUB. Upgrade for unlimited AI requests.'}</p>
          </div>
          {sessionToken ? (
            <div className="account-actions"><span className={premium ? 'plan-pill premium' : 'plan-pill'}>{premium ? 'PREMIUM' : 'FREE · 5/DAY'}</span><button className="secondary" onClick={signOut}>Sign out</button></div>
          ) : (
            <div className="account-form">
              <input aria-label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address"/>
              <input aria-label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (6+ characters)"/>
              <div className="account-actions"><button className="secondary" disabled={!accountConfigured} onClick={() => accountAction('signin')}>Sign in</button><button className="primary-button" disabled={!accountConfigured} onClick={() => accountAction('signup')}>Create free account</button></div>
            </div>
          )}
          {!accountConfigured && <p className="account-message" role="alert">Account service is not configured on this deployment. Please contact the site administrator.</p>}
          {accountMessage && <p className="account-message" role="status">{accountMessage}</p>}
        </div>
      </section>

      <section className="wrap tools" id="tools">
        <p className="eyebrow">THE TOOLBOX</p>
        <h2>What would you like to create?</h2>
        <div className="grid">{tools.map(tool => (
          <button key={tool.id} className={'tool ' + (active.id === tool.id ? 'selected' : '')} onClick={() => { setActive(tool); setInput(''); setResult(''); setError(''); }}>
            <span className="icon">{tool.icon}</span><b>{tool.name}</b><small>{tool.description}</small>
          </button>
        ))}</div>
      </section>

      <section className="work">
        <div className="wrap work-grid">
          <div>
            <p className="eyebrow">YOUR CREATIVE SPACE</p>
            <h2>Start with an idea.<br/><span>Finish with AI.</span></h2>
            <p className="muted">Choose a tool, describe what you need, and get a useful first draft.</p>
            <p className="chosen">Selected tool: <b>{active.name}</b></p>
            <p className="muted">{premium ? 'Premium plan · Unlimited requests' : 'Free plan · 5 AI requests per day'}</p>
            <a className="nav-link" href="/subscribe">See premium plan →</a>
          </div>
          <div className="editor">
            <div className="editor-head">SPARKTOOLS / {active.id.toUpperCase()}</div>
            <label htmlFor="prompt">WHAT DO YOU NEED HELP WITH?</label>
            <textarea id="prompt" maxLength={12000} value={input} onChange={e => setInput(e.target.value)} placeholder="Describe your task..."/>
            <div className="editor-meta"><button className="sample" onClick={() => setInput(examples[active.id])}>Use an example ↗</button><span>{input.length}/12,000</span></div>
            <button className="generate" onClick={generate} disabled={loading || !input.trim()}>{loading ? 'Working…' : 'Generate with AI ✦'}</button>
            {error && <p className="error">{error}</p>}
            {result && <div className="result"><div className="result-title">✦ Your result <button onClick={() => navigator.clipboard.writeText(result)}>Copy</button></div><p>{result}</p></div>}
          </div>
        </div>
      </section>
      <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Free to start · Premium $2/month</span></footer>
    </main>
  );
}
