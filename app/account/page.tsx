'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { createBrowserSupabase, isSupabaseConfigured } from '../../lib/supabase-browser';

type SavedGeneration = { id: string; tool: string; prompt: string; result: string; created_at: string };
type AuthUser = { id: string; email?: string };

function friendlyAuthError(message: string) {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials')) return 'Email or password is incorrect. Check both and try again, or reset your password.';
  if (text.includes('email not confirmed')) return 'Please confirm your email first. Use “Resend confirmation email” below if you cannot find the message.';
  if (text.includes('user already registered')) return 'An account already exists for this email. Try signing in instead.';
  if (text.includes('password should be at least')) return 'Your password is too short. Use at least 6 characters.';
  if (text.includes('rate limit')) return 'Too many attempts. Please wait a little while and try again.';
  if (text.includes('fetch failed') || text.includes('failed to fetch') || text.includes('network') || text.includes('load failed')) return 'SparkTools could not connect to Supabase. This is usually a website configuration or service-connection issue. The site owner should check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in the production environment, confirm the Supabase project is active, and then rebuild the site.';
  if (text.includes('redirect') || text.includes('not allowed')) return 'This website address is not allowed by Supabase yet. Add this site URL to Supabase Authentication → URL Configuration.';
  return message;
}

export default function AccountPage() {
  const [supabase] = useState(() => createBrowserSupabase());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [items, setItems] = useState<SavedGeneration[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset' | 'recovery'>('signin');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isSupabaseConfigured) { setError('Account sign-in is not configured on this website yet. The site owner needs to add the public Supabase URL and anon key to the production environment.'); setAuthReady(true); return; }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(friendlyAuthError(sessionError.message));
      setUser(data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null);
      setAuthReady(true);
    }).catch(() => {
      if (active) { setError('Could not check your sign-in session. Refresh the page and try again.'); setAuthReady(true); }
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') setMode('recovery');
      setUser(session?.user ? { id: session.user.id, email: session.user.email } : null);
      setAuthReady(true);
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [supabase]);

  useEffect(() => {
    if (!user) { setItems([]); return; }
    let active = true;
    supabase.from('ai_generations').select('id,tool,prompt,result,created_at').order('created_at', { ascending: false }).limit(50)
      .then(({ data, error: historyError }) => {
        if (!active) return;
        if (historyError) setError('Your account works, but saved history is not ready. Run supabase/ai_generations.sql in your Supabase SQL Editor.');
        else setItems(data || []);
      });
    return () => { active = false; };
  }, [supabase, user]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage(mode === 'signup' ? 'Creating your account… Please keep this page open.' : mode === 'signin' ? 'Signing you in…' : mode === 'reset' ? 'Sending your reset link…' : 'Updating your password…');
    try {
      const redirectTo = window.location.origin + '/account';
      const request = mode === 'reset'
        ? supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo })
        : mode === 'recovery'
          ? supabase.auth.updateUser({ password })
          : mode === 'signup'
            ? supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirectTo } })
            : supabase.auth.signInWithPassword({ email: email.trim(), password });

      const response: any = await Promise.race([
        request,
        new Promise((_, reject) => window.setTimeout(() => reject(new Error('The request took too long. Please check your internet connection and try again.')), 20000))
      ]);
      if (response.error) throw response.error;

      if (mode === 'reset') {
        setMessage('If an account exists for that email, a password-reset link will arrive shortly. Check your inbox and spam folder.');
      } else if (mode === 'recovery') {
        setPassword('');
        setMode('signin');
        setMessage('Your password has been updated. Sign in with your new password.');
      } else if (mode === 'signup') {
        const createdUser = response.data?.user;
        const hasNoIdentities = Array.isArray(createdUser?.identities) && createdUser.identities.length === 0;
        setPassword('');
        if (hasNoIdentities) {
          setMode('signin');
          setMessage('An account may already exist with this email. Try signing in, or use Forgot password if you cannot remember your password.');
        } else if (!response.data?.session) {
          setMessage('Almost done! Check your email inbox and spam folder for the confirmation link. After confirming, come back here and sign in.');
        } else {
          setMessage('Your account is ready. You are now signed in.');
        }
      } else {
        setPassword('');
        setMessage('You are signed in. Your saved workspace is ready.');
      }
    } catch (authError) {
      setMessage('');
      setError(friendlyAuthError(authError instanceof Error ? authError.message : 'Unable to complete this request. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    if (!email.trim()) { setError('Enter your email address first.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: resendError } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: window.location.origin + '/account' } });
      if (resendError) throw resendError;
      setMessage('If this address has a pending signup, a new confirmation email has been sent. Check your spam folder too.');
    } catch (resendError) {
      setError(friendlyAuthError(resendError instanceof Error ? resendError.message : 'Could not resend the confirmation email.'));
    } finally { setBusy(false); }
  }

  async function deleteItem(id: string) {
    const { error: deleteError } = await supabase.from('ai_generations').delete().eq('id', id);
    if (deleteError) setError('Could not delete this saved response.');
    else setItems(current => current.filter(item => item.id !== id));
  }

  const heading = mode === 'signup' ? 'Create your free account' : mode === 'reset' ? 'Reset your password' : mode === 'recovery' ? 'Choose a new password' : 'Welcome back';

  return (
    <main>
      <nav className="nav wrap"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><Link className="nav-link" href="/">Back to tools</Link></nav>
      <section className="account-page"><div className="account-intro"><span className="account-mark">✦</span><p className="eyebrow">YOUR PERSONAL WORKSPACE</p><h1>Keep your AI work in one place.</h1><p className="muted">Sign in to revisit saved responses, or create a free account to get started.</p></div>
        <div className="account-panel">
          <p className="eyebrow">{user ? 'ACCOUNT' : mode === 'signup' ? 'GET STARTED' : mode === 'reset' ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}</p>
          <h2>{user ? 'Your account' : heading}</h2>
          <p className="muted account-description">{user ? user.email : mode === 'signup' ? 'A free account keeps your AI responses safe and easy to find.' : mode === 'reset' ? 'Enter your account email and we will send you a secure reset link.' : mode === 'recovery' ? 'Choose a new password for your account.' : 'Sign in to continue to your personal workspace.'}</p>
          {!authReady && <p className="muted" role="status">Checking your session…</p>}
          {!user && authReady && <form className="account-form" onSubmit={submitAuth}>
            {!isSupabaseConfigured && <p className="error">Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your environment.</p>}
            {mode !== 'recovery' && <input type="email" autoComplete="email" placeholder="Email address" value={email} onChange={event => setEmail(event.target.value)} required />}
            {mode !== 'reset' && <input type="password" autoComplete={mode === 'recovery' || mode === 'signup' ? 'new-password' : 'current-password'} minLength={6} placeholder={mode === 'recovery' ? 'New password (at least 6 characters)' : 'Password'} value={password} onChange={event => setPassword(event.target.value)} required />}
            <div className="account-row">
              <button className="primary-button" type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : mode === 'recovery' ? 'Update password' : 'Sign in'}</button>
              {mode === 'signin' && <button type="button" disabled={busy} onClick={() => { setMode('signup'); setError(''); setMessage(''); }}>Create account</button>}
              {mode === 'signup' && <button type="button" disabled={busy} onClick={() => { setMode('signin'); setError(''); setMessage(''); }}>I already have an account</button>}
              {mode === 'reset' && <button type="button" disabled={busy} onClick={() => { setMode('signin'); setError(''); setMessage(''); }}>Back to sign in</button>}
              {mode === 'recovery' && <button type="button" disabled={busy} onClick={() => { setMode('signin'); setError(''); setMessage(''); }}>Cancel</button>}
            </div>
            {mode === 'signin' && <div className="account-links"><button type="button" disabled={busy} onClick={() => { setMode('reset'); setError(''); setMessage(''); }}>Forgot password?</button><button type="button" disabled={busy} onClick={resendConfirmation}>Resend confirmation email</button></div>}
          </form>}
          {user && <div className="account-row"><span className="plan-pill">FREE PLAN</span><button type="button" onClick={async () => { const { error: signoutError } = await supabase.auth.signOut(); if (signoutError) setError(friendlyAuthError(signoutError.message)); else { setMessage('Signed out successfully.'); setError(''); } }}>Sign out</button></div>}
          {error && <div className="account-alert" role="alert"><b>We couldn’t complete that request</b><p>{error}</p></div>}
          {message && <p className="account-success" role="status">{message}</p>}
        </div>
        {user && <div className="account-panel"><p className="eyebrow">PRIVATE TO YOU</p><h2>Saved AI responses</h2>{items.length === 0 ? <p className="muted">No saved responses yet. Generate an answer while signed in and it will appear here.</p> : items.map(item => <article className="history-row" key={item.id}><div><b>{item.tool}</b><p>{item.prompt}</p><small>{new Date(item.created_at).toLocaleString()}</small><details><summary>View response</summary><p>{item.result}</p></details></div><button type="button" onClick={() => deleteItem(item.id)}>Delete</button></article>)}</div>}
      </section>
    </main>
  );
}
