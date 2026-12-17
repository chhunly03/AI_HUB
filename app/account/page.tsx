'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { createBrowserSupabase, isSupabaseConfigured } from '../../lib/supabase-browser';

type SavedGeneration = { id: string; tool: string; prompt: string; result: string; created_at: string };

export default function AccountPage() {
  const [supabase] = useState(() => createBrowserSupabase());
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [items, setItems] = useState<SavedGeneration[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setUser(data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ? { id: session.user.id, email: session.user.email } : null);
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [supabase]);

  useEffect(() => {
    if (!user) { setItems([]); return; }
    let active = true;
    supabase.from('ai_generations').select('id,tool,prompt,result,created_at').order('created_at', { ascending: false }).limit(50)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage('History is not ready. Please run supabase/ai_generations.sql in your Supabase SQL Editor.');
        else setItems(data || []);
      });
    return () => { active = false; };
  }, [supabase, user]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const response = mode === 'signup'
        ? await supabase.auth.signUp({ email: email.trim(), password })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (response.error) throw response.error;
      if (mode === 'signup' && !response.data.session) setMessage('Account created. Check your email to confirm your address, then sign in.');
      else { setMessage('You are signed in.'); setPassword(''); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to complete sign-in.'); }
    finally { setBusy(false); }
  }

  async function deleteItem(id: string) {
    const { error } = await supabase.from('ai_generations').delete().eq('id', id);
    if (error) setMessage('Could not delete this saved response.');
    else setItems(current => current.filter(item => item.id !== id));
  }

  return (
    <main>
      <nav className="nav wrap"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><Link className="nav-link" href="/">Back to tools</Link></nav>
      <section className="account-page">
        <div className="account-panel">
          <p className="eyebrow">YOUR PERSONAL WORKSPACE</p>
          <h1>{user ? 'Your account' : 'Save your AI work'}</h1>
          <p className="muted">{user ? user.email : 'Create a free account to keep your recent AI responses and access them later.'}</p>
          {!user && <form className="account-form" onSubmit={submitAuth}>
            {!isSupabaseConfigured && <p className="error">Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your environment.</p>}
            <input type="email" autoComplete="email" placeholder="Email address" value={email} onChange={event => setEmail(event.target.value)} required />
            <input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={6} placeholder="Password (at least 6 characters)" value={password} onChange={event => setPassword(event.target.value)} required />
            <div className="account-row"><button className="primary-button" type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create free account' : 'Sign in'}</button><button type="button" onClick={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setMessage(''); }}>{mode === 'signup' ? 'I already have an account' : 'Create account'}</button></div>
          </form>}
          {user && <div className="account-row"><span className="plan-pill">FREE PLAN</span><button type="button" onClick={async () => { const { error } = await supabase.auth.signOut(); setMessage(error ? error.message : 'Signed out.'); }}>Sign out</button></div>}
          {message && <p className="account-message" role="status">{message}</p>}
        </div>
        {user && <div className="account-panel"><p className="eyebrow">PRIVATE TO YOU</p><h2>Saved AI responses</h2>{items.length === 0 ? <p className="muted">No saved responses yet. Generate an answer while signed in and it will appear here.</p> : items.map(item => <article className="history-row" key={item.id}><div><b>{item.tool}</b><p>{item.prompt}</p><small>{new Date(item.created_at).toLocaleString()}</small><details><summary>View response</summary><p>{item.result}</p></details></div><button type="button" onClick={() => deleteItem(item.id)}>Delete</button></article>)}</div>}
      </section>
    </main>
  );
}