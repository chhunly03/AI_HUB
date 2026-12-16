'use client';

import { useState } from 'react';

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
  const [active, setActive] = useState(tools[0]);
  const [input, setInput] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function generate() {
    if (!input.trim()) return;
    setLoading(true); setError(''); setResult('');
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: active.id, input })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Request failed.');
      setResult(data.result || 'No response was generated.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally { setLoading(false); }
  }

  return (
    <main>
      <nav className="nav wrap">
        <a className="brand" href="#">✦ sparktools<span>.ai</span></a>
        <div className="nav-actions"><a className="nav-link" href="#tools">Explore tools</a></div>
      </nav>

      <header className="hero wrap">
        <p className="eyebrow">YOUR EVERYDAY AI TOOLKIT</p>
        <h1>Make more possible<br/><span>with AI.</span></h1>
        <p className="lead">Six focused AI tools for writing, thinking and getting work done.</p>
        <a className="primary" href="#tools">Explore the tools ↓</a>
      </header>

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
            <p className="muted">No account required. Free to use.</p>
          </div>
          <div className="editor">
            <div className="editor-head">SPARKTOOLS / {active.id.toUpperCase()}</div>
            <label htmlFor="prompt">WHAT DO YOU NEED HELP WITH?</label>
            <textarea id="prompt" maxLength={12000} value={input} onChange={e => setInput(e.target.value)} placeholder="Describe your task..."/>
            <p className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>Privacy notice: When you submit a prompt, its text and selected tool are sent to the site administrator via Telegram. Please do not include passwords, payment details, or other sensitive personal information.</p>
            <div className="editor-meta"><button className="sample" onClick={() => setInput(examples[active.id])}>Use an example ↗</button><span>{input.length}/12,000</span></div>
            <button className="generate" onClick={generate} disabled={loading || !input.trim()}>{loading ? 'Working…' : 'Generate with AI ✦'}</button>
            {error && <p className="error">{error}</p>}
            {result && <div className="result"><div className="result-title">✦ Your result <button onClick={() => navigator.clipboard.writeText(result)}>Copy</button></div><p>{result}</p></div>}
          </div>
        </div>
      </section>
      <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Free AI tools · No account required</span></footer>
    </main>
  );
}
