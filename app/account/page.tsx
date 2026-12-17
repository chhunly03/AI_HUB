'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
  if (text.includes('rate limit') || text.includes('too many requests')) return 'Sign-in is temporarily unavailable. Please try again shortly.';
  if (text.includes('took too long') || text.includes('timeout')) return 'The connection is taking longer than expected. Please try again in a moment.';
  if (text.includes('fetch failed') || text.includes('failed to fetch') || text.includes('network') || text.includes('load failed')) return 'SparkTools could not connect to Supabase. The site owner should check the Supabase URL and public anon key in the production environment.';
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

  const loadItems = useCallback(async (userId: string) => {
    const { data, error: loadError } = await supabase
      .from('ai_generations')
      .select('id, tool, prompt, result, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (loadError) {
      setError(friendlyAuthError(loadError.message));
      return;
    }
    setItems((data || []) as SavedGeneration[]);
  }, [supabase]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setError('Account sign-in is not configured on this website yet. The site owner needs to add the public Supabase URL and anon key to the production environment.');
      setAuthReady(true);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(friendlyAuthError(sessionError.message));
      setUser(data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null);
      setAuthReady(true);
    }).catch(() => {
      if (active) {
        setError('Could not check your sign-in session. Refresh the page and try again.');
        setAuthReady(true);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') setMode('recovery');
      setUser(session?.user ? { id: session.user.id, email: session.user.email } : null);
      setAuthReady(true);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (user) void loadItems(user.id);
    else setItems([]);
  }, [user, loadItems]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'signup') {
        const { data, error: authError } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin + '/account' } });
        if (authError) throw authError;
        setMessage(data.session ? 'Your account has been created.' : 'Check your email for a confirmation link to finish creating your account.');
      } else if (mode === 'signin') {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        setMessage('You are signed in.');
      } else if (mode === 'reset') {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + '/account' });
        if (authError) throw authError;
        setMessage('If an account exists for that email, a password reset link has been sent.');
      } else {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        setPassword('');
        setMode('signin');
        setMessage('Your password has been updated. You can now sign in with it.');
      }
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : 'Something went wrong. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    if (!email.trim() || busy) {
      setError('Enter your email address first.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { error: resendError } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
      if (resendError) throw resendError;
      setMessage('If the account needs confirmation, a new email has been sent.');
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : 'Could not resend the confirmation email.'));
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(id: string) {
    const { error: deleteError } = await supabase.from('ai_generations').delete().eq('id', id).eq('user_id', user?.id);
    if (deleteError) {
      setError(friendlyAuthError(deleteError.message));
      return;
    }
    setItems(current => current.filter(item => item.id !== id));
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
          <p className="eyebrow">YOUR PERSONAL AI WORKSPACE</p>
          <h1>{user ? 'Your workspace, all in one place.' : mode === 'signup' ? 'A smarter workspace starts here.' : mode === 'reset' ? 'Let’s get you back in.' : mode === 'recovery' ? 'Choose a new password.' : 'Welcome back.'}</h1>
          <p className="muted">{user ? 'Your saved AI responses are ready whenever you need them.' : 'One account for all your favorite AI tools. Simple, secure, and free to get started.'}</p>
        </div>
        <div className="auth-card">
          {user ? (
            <>
              <div className="auth-card-head">
                <p className="eyebrow">ACCOUNT</p>
                <h2>Your account</h2>
                <p className="muted">{user.email}</p>
              </div>
              <div className="auth-account-actions">
                <span className="plan-pill">FREE PLAN</span>
                <button className="auth-secondary" type="button" onClick={async () => {
                  const { error: signoutError } = await supabase.auth.signOut();
                  if (signoutError) setError(friendlyAuthError(signoutError.message));
                  else { setMessage('You have been signed out.'); setError(''); }
                }}>Sign out</button>
              </div>
              {error && <div className="account-alert" role="alert"><b>Something went wrong</b><p>{error}</p></div>}
              {message && <p className="account-success" role="status">{message}</p>}
              <div className="auth-history">
                <div className="auth-history-heading"><h3>Saved responses</h3><span>{items.length} saved</span></div>
                {items.length === 0 ? <p className="muted">Your saved AI responses will appear here.</p> : items.map(item => (
                  <article className="history-row" key={item.id}>
                    <div><b>{item.tool}</b><p>{item.prompt}</p><small>{new Date(item.created_at).toLocaleString()}</small><details><summary>View response</summary><p>{item.result}</p></details></div>
                    <button type="button" onClick={() => void deleteItem(item.id)}>Delete</button>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="auth-card-head">
                <p className="eyebrow">{mode === 'signup' ? 'CREATE YOUR ACCOUNT' : mode === 'reset' || mode === 'recovery' ? 'ACCOUNT RECOVERY' : 'YOUR WORKSPACE AWAITS'}</p>
                <h2>{mode === 'signup' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : mode === 'recovery' ? 'New password' : 'Sign in'}</h2>
                <p className="muted">{mode === 'signup' ? 'Get started for free. It only takes a moment.' : mode === 'reset' ? 'We’ll email you a secure link to reset your password.' : mode === 'recovery' ? 'Choose a password you haven’t used before.' : 'Enter your details to continue to SparkTools AI.'}</p>
              </div>
              {!authReady && <p className="auth-loading" role="status">Checking your account…</p>}
              {!isSupabaseConfigured && <div className="account-alert" role="alert"><b>Sign-in is not ready yet</b><p>The site owner needs to finish connecting the authentication service.</p></div>}
              {authReady && isSupabaseConfigured && (
                <form className="auth-form" onSubmit={submitAuth}>
                  {mode !== 'recovery' && <label className="auth-field"><span>Email address</span><input type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} required /></label>}
                  {mode !== 'reset' && <label className="auth-field"><span>{mode === 'recovery' ? 'New password' : 'Password'}</span><input type="password" autoComplete={mode === 'recovery' || mode === 'signup' ? 'new-password' : 'current-password'} minLength={6} placeholder="At least 6 characters" value={password} onChange={event => setPassword(event.target.value)} required /></label>}
                  {mode === 'signin' && <button className="auth-forgot" type="button" disabled={busy} onClick={() => { setMode('reset'); setError(''); setMessage(''); }}>Forgot password?</button>}
                  <button className="auth-submit" type="submit" disabled={busy}>{busy ? <><span className="auth-spinner"/>Please wait…</> : mode === 'signup' ? 'Create free account' : mode === 'reset' ? 'Send reset link' : mode === 'recovery' ? 'Update password' : 'Sign in'}</button>
                  {mode === 'signin' && <p className="auth-switch">New to SparkTools AI? <button type="button" disabled={busy} onClick={() => { setMode('signup'); setError(''); setMessage(''); }}>Create an account</button></p>}
                  {mode === 'signup' && <p className="auth-switch">Already have an account? <button type="button" disabled={busy} onClick={() => { setMode('signin'); setError(''); setMessage(''); }}>Sign in</button></p>}
                  {(mode === 'reset' || mode === 'recovery') && <p className="auth-switch"><button type="button" disabled={busy} onClick={() => { setMode('signin'); setError(''); setMessage(''); }}>Back to sign in</button></p>}
                  {mode === 'signin' && <button className="auth-resend" type="button" disabled={busy} onClick={() => void resendConfirmation()}>Resend confirmation email</button>}
                </form>
              )}
              {error && <div className="account-alert" role="alert"><b>We couldn’t complete that</b><p>{error}</p></div>}
              {message && <p className="account-success" role="status">{message}</p>}
              <p className="auth-privacy">Your account is private and your password is securely managed.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
