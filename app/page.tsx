'use client';
import { useEffect, useMemo, useState } from 'react';
import { createBrowserSupabase } from '../lib/supabase-browser';

const tools = [
  { id: 'chat', name: 'AI Chat', icon: '✦', description: 'Ask questions and explore ideas.' },
  { id: 'write', name: 'AI Writer', icon: '✍', description: 'Create articles, captions and descriptions.' },
  { id: 'email', name: 'Email Generator', icon: '✉', description: 'Turn notes into polished emails.' },
  { id: 'summarize', name: 'Text Summarizer', icon: '▤', description: 'Extract the key points from text.' },
  { id: 'translate', name: 'Translator', icon: '文', description: 'Translate while preserving tone.' },
  { id: 'ideas', name: 'Business Name Ideas', icon: '✧', description: 'Find memorable names for your brand.' }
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
  const [active, setActive] = useState(tools[0]);
  const [input, setInput] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [accountMessage,setAccountMessage]=useState('');
  const [sessionToken,setSessionToken]=useState('');
  const [premium,setPremium]=useState(false);
  const supabase=useMemo(()=>createBrowserSupabase(),[]);
  useEffect(()=>{supabase.auth.getSession().then(({data})=>setSessionToken(data.session?.access_token||'')); const {data}=supabase.auth.onAuthStateChange((_event,session)=>setSessionToken(session?.access_token||'')); return ()=>data.subscription.unsubscribe();},[supabase]);
  async function generate() {
    if (!input.trim()) return;
    setLoading(true); setError(''); setResult('');
    try {
      if (!sessionToken) throw new Error('Please sign in or create a free account before using AI_HUB.');
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer '+sessionToken }, body: JSON.stringify({ tool: active.id, input }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Request failed');
      setResult(data.result || 'No response was generated.'); setPremium(Boolean(data.premium));
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setLoading(false); }
  }
  async function accountAction(mode:'signup'|'signin') { setAccountMessage(''); const result=mode==='signup'?await supabase.auth.signUp({email,password}):await supabase.auth.signInWithPassword({email,password}); if(result.error){setAccountMessage(result.error.message);return;} if(result.data.session){setSessionToken(result.data.session.access_token);setAccountMessage('Signed in successfully.');} else {setAccountMessage('Check your email to confirm your account, then sign in.');} }
  async function signOut(){await supabase.auth.signOut();setSessionToken('');setAccountMessage('Signed out.');}
  return <main>
    <nav className="nav wrap"><a className="brand" href="#">✦ sparktools<span>.ai</span></a><div style={{ display: "flex", gap: 18, alignItems: "center" }}><a className="nav-link" href="/subscribe">Pricing · $2/mo</a><a className="nav-link" href="#tools">Explore tools ↓</a></div></nav>
    <section className="wrap" style={{paddingTop:24}}><div className="editor"><h2>Customer account</h2>{sessionToken ? <><p>Signed in. {premium ? "Premium plan" : "Free trial: 5 AI requests per day."}</p><button onClick={signOut}>Sign out</button></> : <><label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label><div style={{display:"flex",gap:10,marginTop:12}}><button onClick={()=>accountAction("signin")}>Sign in</button><button onClick={()=>accountAction("signup")}>Create free account</button></div></>}{accountMessage&&<p role="status">{accountMessage}</p>}</div></section><header className="hero wrap"><p className="eyebrow">YOUR EVERYDAY AI TOOLKIT</p><h1>Big ideas start with<br/><span>a little AI magic.</span></h1><p className="lead">Useful AI tools for writing, thinking and getting things done. Simple to use, free to try.</p><a className="primary" href="#tools">Explore free tools ↓</a></header>
    <section className="wrap tools" id="tools"><p className="eyebrow">THE TOOLBOX</p><h2>What can we help you make?</h2><div className="grid">{tools.map(t => <button key={t.id} className={'tool '+(active.id === t.id ? 'selected' : '')} onClick={() => { setActive(t); setInput(''); setResult(''); setError(''); }}><span className="icon">{t.icon}</span><b>{t.name}</b><small>{t.description}</small></button>)}</div></section>
    <section className="work"><div className="wrap work-grid"><div><p className="eyebrow">YOUR CREATIVE SPACE</p><h2>Make something<br/><span>brilliant.</span></h2><p className="muted">Choose a tool, tell it what you need, and let AI help with the first draft.</p><p className="chosen">Selected tool: <b>{active.name}</b></p></div><div className="editor"><div className="editor-head">SPARKTOOLS / {active.id.toUpperCase()}</div><label htmlFor="prompt">YOUR PROMPT</label><textarea id="prompt" maxLength={12000} value={input} onChange={e => setInput(e.target.value)} placeholder="Tell the AI what you need..."/><div className="editor-meta"><button className="sample" onClick={() => setInput(examples[active.id])}>Try an example ↗</button><span>{input.length}/12,000</span></div><button className="generate" onClick={generate} disabled={loading || !input.trim()}>{loading ? 'Working...' : 'Generate with AI ✦'}</button>{error && <p className="error">{error}</p>}{result && <div className="result"><div className="result-title">✦ Your result <button onClick={() => navigator.clipboard.writeText(result)}>Copy text</button></div><p>{result}</p></div>}</div></div></section>
    <footer className="wrap footer">✦ sparktools.ai <span>Built to help you create.</span></footer>
  </main>;
}
