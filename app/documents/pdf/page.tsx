'use client';

import Link from 'next/link';
import { useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

export default function PdfAssistantPage() {
  const [file, setFile] = useState<File | null>(null);
  const [question, setQuestion] = useState('Summarize this document, list the key points, and identify important dates, names and action items.');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function analyze() {
    if (!file || busy) return;
    setBusy(true); setError(''); setResult('');
    try {
      const form = new FormData();
      form.set('file', file); form.set('question', question);
      const response = await fetch('/api/documents/analyze', { method: 'POST', body: form, cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'PDF analysis failed.');
      setResult(typeof data.result === 'string' ? data.result : '');
      setFileName(typeof data.fileName === 'string' ? data.fileName : file.name);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  function copy() { void navigator.clipboard.writeText(result).catch(() => setError('Could not copy the analysis.')); }

  return <main className="feature-page doc-studio-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/images">Image Studio</Link><ThemeToggle/></div></nav>
    <header className="feature-hero wrap"><p className="eyebrow">AI DOCUMENT ASSISTANT</p><h1>Understand documents <span>faster.</span></h1><p>Upload a PDF and ask questions, extract key details or get a clear summary.</p></header>
    <div className="doc-studio-grid wrap"><section className="doc-brief panel-surface"><p className="eyebrow">YOUR DOCUMENT</p><label htmlFor="pdf-file">UPLOAD A DOCUMENT (PDF, DOCX, TXT, MD OR CSV · MAX 8 MB)</label><input id="pdf-file" type="file" accept="application/pdf,.pdf,.docx,.txt,.md,.csv,text/plain,text/markdown,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e => { setFile(e.target.files?.[0] || null); setResult(''); setFileName(''); setError(''); }}/>{file && <p className="pdf-file-name">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</p>}<label htmlFor="pdf-question">WHAT SHOULD I FIND OUT?</label><textarea id="pdf-question" value={question} onChange={e => setQuestion(e.target.value)} maxLength={2000}/><button className="generate doc-generate" onClick={() => void analyze()} disabled={busy || !file || !question.trim()}>{busy ? 'Reading your PDF…' : 'Analyze document ✦'}</button>{error && <p className="dashboard-error" role="alert">{error}</p>}<p className="doc-privacy">Your document is sent to Gemini for analysis and is not stored by this feature. Prompts are also sent to the site administrator via Telegram. Do not upload confidential or sensitive documents.</p></section>
      <section className="doc-output panel-surface"><div className="doc-output-head"><div><p className="eyebrow">DOCUMENT ANALYSIS</p><h2>{result ? 'Your results' : 'Your analysis will appear here'}</h2>{result && fileName && <p className="pdf-file-name">{fileName}</p>}</div>{result && <button className="image-download" onClick={copy}>Copy results</button>}</div>{result ? <pre className="doc-result">{result}</pre> : <div className="doc-empty"><span>▤</span><p>Upload a PDF, Word document, text, Markdown or CSV file and ask a question.</p></div>}</section></div>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span>AI Document Assistant</span></footer>
  </main>;
}
