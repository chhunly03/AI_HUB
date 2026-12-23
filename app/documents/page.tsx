'use client';

import Link from 'next/link';
import { useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

const modes = [
  { id: 'article', label: 'Blog article', instruction: 'Write a useful, engaging blog article with a title, introduction, clear sections and conclusion.' },
  { id: 'email', label: 'Professional email', instruction: 'Draft a polished, professional email with a subject line and appropriate greeting and sign-off.' },
  { id: 'resume', label: 'Resume content', instruction: 'Create concise, achievement-focused resume content. Never invent experience, qualifications or metrics.' },
  { id: 'proposal', label: 'Business proposal', instruction: 'Create a structured business proposal with objectives, scope, deliverables, timeline, assumptions and next steps.' },
  { id: 'rewrite', label: 'Rewrite & improve', instruction: 'Rewrite the supplied content for clarity, flow and tone while preserving its meaning and factual claims.' },
  { id: 'report', label: 'Structured report', instruction: 'Create a professional report with an executive summary, findings, analysis and recommendations. Clearly label assumptions.' }
];

export default function DocumentStudioPage() {
  const [mode, setMode] = useState(modes[0]);
  const [brief, setBrief] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function createDocument() {
    if (!brief.trim() || busy) return;
    setBusy(true); setError(''); setResult('');
    try {
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: 'write', input: `${mode.instruction}\n\nUser brief:\n${brief.trim()}` }), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Document generation failed.');
      if (typeof data.result !== 'string' || !data.result.trim()) throw new Error('The AI returned an empty document.');
      setResult(data.result.trim());
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  function download(format: 'txt' | 'md' | 'html') {
    const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const content = format === 'html'
      ? `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(mode.label)}</title><body style="max-width:850px;margin:40px auto;padding:0 20px;font:16px/1.7 system-ui;color:#222"><h1>${escapeHtml(mode.label)}</h1><pre style="white-space:pre-wrap;font:inherit">${escapeHtml(result)}</pre></body></html>`
      : result;
    const mime = format === 'html' ? 'text/html;charset=utf-8' : format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sparktools-${mode.id}-${Date.now()}.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return <main className="feature-page doc-studio-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/chat">AI chat</Link><Link href="/prompts">Prompts</Link><ThemeToggle/></div></nav>
    <header className="feature-hero wrap"><p className="eyebrow">AI DOCUMENT STUDIO</p><h1>From blank page to <span>first draft.</span></h1><p>Create practical documents, refine your writing and export your work.</p></header>
    <div className="doc-studio-grid wrap"><section className="doc-brief panel-surface"><p className="eyebrow">CHOOSE A DOCUMENT</p><div className="doc-mode-grid">{modes.map(item => <button key={item.id} className={mode.id === item.id ? 'active' : ''} onClick={() => setMode(item)}>{item.label}</button>)}</div><label htmlFor="document-brief">YOUR BRIEF OR SOURCE TEXT</label><textarea id="document-brief" value={brief} onChange={event => setBrief(event.target.value)} maxLength={12000} placeholder="Describe the audience, purpose, key details and preferred tone. For rewriting, paste your draft here."/><small>{brief.length.toLocaleString()} / 12,000 characters</small><button className="generate doc-generate" onClick={() => void createDocument()} disabled={busy || !brief.trim()}>{busy ? 'Creating draft…' : 'Create document ✦'}</button>{error && <p className="dashboard-error" role="alert">{error}</p>}<p className="doc-privacy">Privacy notice: Prompts sent here are also sent to the site administrator via Telegram. Do not include passwords, payment details or sensitive personal information.</p></section>
      <section className="doc-output panel-surface"><div className="doc-output-head"><div><p className="eyebrow">YOUR DOCUMENT</p><h2>{result ? mode.label : 'Your draft will appear here'}</h2></div>{result && <div className="doc-export-actions"><button onClick={() => download('md')}>Export .md</button><button onClick={() => download('txt')}>Export .txt</button><button onClick={() => download('html')}>Export .html</button></div>}</div>{result ? <pre className="doc-result">{result}</pre> : <div className="doc-empty"><span>✧</span><p>Choose a document type, add your brief and create a first draft.</p></div>}</section></div>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span>AI Document Studio</span></footer>
  </main>;
}
