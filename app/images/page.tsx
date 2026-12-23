'use client';

import Link from 'next/link';
import { useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

export default function ImageStudioPage() {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [editFile, setEditFile] = useState<File | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [mode, setMode] = useState<'generate' | 'edit'>('generate');
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function generate() {
    if (!prompt.trim() || busy) return;
    setBusy(true); setError(''); setImage('');
    try {
      const response = await fetch('/api/images/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt.trim(), aspectRatio }), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Image generation failed.');
      if (typeof data.image !== 'string' || !data.image.startsWith('data:image/')) throw new Error('The image service returned an invalid image.');
      setImage(data.image);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  async function editImage() {
    if (!editFile || !editPrompt.trim() || busy) return;
    setBusy(true); setError(''); setImage('');
    try {
      const form = new FormData();
      form.set('image', editFile);
      form.set('prompt', editPrompt.trim());
      const response = await fetch('/api/images/edit', { method: 'POST', body: form, cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Image editing failed.');
      if (typeof data.image !== 'string' || !data.image.startsWith('data:image/')) throw new Error('The image service returned an invalid image.');
      setImage(data.image);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  function download() {
    if (!image) return;
    const anchor = document.createElement('a');
    anchor.href = image; anchor.download = `sparktools-image-${Date.now()}.png`; anchor.click();
  }

  return <main className="feature-page image-studio-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/documents/pdf">PDF assistant</Link><ThemeToggle/></div></nav>
    <header className="feature-hero wrap"><p className="eyebrow">AI IMAGE STUDIO</p><h1>Turn ideas into <span>visuals.</span></h1><p>Describe the image you want and create a visual with Gemini.</p></header>
    <section className="image-studio-workspace wrap">
      <div className="image-prompt-panel panel-surface"><div className="image-mode-tabs"><button type="button" className={mode === 'generate' ? 'active' : ''} onClick={() => { setMode('generate'); setError(''); }}>Generate image</button><button type="button" className={mode === 'edit' ? 'active' : ''} onClick={() => { setMode('edit'); setError(''); }}>Edit an image</button></div>{mode === 'generate' ? <><label htmlFor="image-prompt">DESCRIBE YOUR IMAGE</label><textarea id="image-prompt" value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={3000} placeholder="A cinematic editorial photograph of a quiet modern café in Phnom Penh at golden hour..."/><div className="image-controls"><label htmlFor="image-ratio">Aspect ratio</label><select id="image-ratio" value={aspectRatio} onChange={e => setAspectRatio(e.target.value)}><option value="1:1">Square · 1:1</option><option value="16:9">Landscape · 16:9</option><option value="9:16">Portrait · 9:16</option><option value="4:3">Classic · 4:3</option><option value="3:4">Portrait · 3:4</option><option value="3:2">Photo · 3:2</option><option value="2:3">Tall · 2:3</option></select></div><button className="generate" onClick={() => void generate()} disabled={busy || !prompt.trim()}>{busy ? 'Creating your image…' : 'Generate image ✦'}</button></> : <><label htmlFor="image-edit-file">UPLOAD IMAGE (PNG, JPEG OR WEBP · MAX 6 MB)</label><input id="image-edit-file" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => setEditFile(event.target.files?.[0] || null)}/>{editFile && <p className="doc-file-name">{editFile.name} · {(editFile.size / 1024 / 1024).toFixed(2)} MB</p>}<label htmlFor="image-edit-prompt">WHAT SHOULD CHANGE?</label><textarea id="image-edit-prompt" value={editPrompt} onChange={event => setEditPrompt(event.target.value)} maxLength={2000} placeholder="Remove the background, make the lighting warmer, and keep the subject unchanged..."/><button className="generate" onClick={() => void editImage()} disabled={busy || !editFile || !editPrompt.trim()}>{busy ? 'Editing your image…' : 'Edit image with AI ✦'}</button></>}<p className="doc-privacy">Image generation and editing use Gemini API quota and one AI credit for signed-in users. Prompts may also be sent to the site administrator via Telegram. Avoid sensitive information.</p>{error && <p className="dashboard-error" role="alert">{error}</p>}</div>
      <div className="image-result-panel panel-surface"><div className="doc-output-head"><div><p className="eyebrow">YOUR IMAGE</p><h2>{image ? (mode === 'edit' ? 'Edited visual' : 'Created visual') : 'Your image will appear here'}</h2></div>{image && <button className="image-download" onClick={download}>Download image ↓</button>}</div>{image ? <img className="generated-image" src={image} alt="AI-generated image"/> : <div className="doc-empty"><span>✧</span><p>Write a detailed prompt, choose a ratio and generate your first image.</p></div>}</div>
    </section>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span>AI Image Studio</span></footer>
  </main>;
}
