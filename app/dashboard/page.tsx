'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';
import BillingPortalButton from '@/components/billing-portal-button';

type User = { id: string; email: string };
type Generation = { id: string; tool: string; prompt: string; result: string; created_at: string };

const toolLinks = [
  { id: 'chat', name: 'AI Chat', icon: '✦', description: 'Explore ideas and get answers.' },
  { id: 'write', name: 'AI Writer', icon: '✍', description: 'Create polished written content.' },
  { id: 'email', name: 'Email Generator', icon: '✉', description: 'Draft clear, professional emails.' },
  { id: 'summarize', name: 'Text Summarizer', icon: '▤', description: 'Get the key points from long text.' },
  { id: 'translate', name: 'Translator', icon: '文', description: 'Translate while preserving tone.' },
  { id: 'ideas', name: 'Business Name Ideas', icon: '✧', description: 'Discover memorable brand names.' },
  { id: 'social', name: 'Social Media Assistant', icon: '◎', description: 'Plan posts and captions.' },
  { id: 'documents', name: 'Document Studio', icon: '▤', description: 'Create and export useful documents.' },
  { id: 'images', name: 'Image Studio', icon: '▧', description: 'Generate visuals from text prompts.' },
  { id: 'pdf', name: 'PDF Assistant', icon: '▤', description: 'Upload a PDF and ask questions.' },
  { id: 'code', name: 'Code Assistant', icon: '</>', description: 'Explain, debug and improve code.' },
  { id: 'grammar', name: 'Grammar & Rewrite', icon: 'Aa', description: 'Polish text without changing its meaning.' },
  { id: 'study', name: 'Study Tutor', icon: '⌘', description: 'Learn with examples and practice questions.' },
  { id: 'business', name: 'Business Planner', icon: '↗', description: 'Build a practical business launch plan.' },
  { id: 'trading', name: 'AI Trading Analyst', icon: '⌁', description: 'Analyze crypto, US stocks and forex markets.' }
];

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  const [history, setHistory] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [folders, setFolders] = useState<string[]>(['Unsorted']);
  const [folderById, setFolderById] = useState<Record<string, string>>({});
  const [folderFilter, setFolderFilter] = useState('All');
  const [newFolder, setNewFolder] = useState('');
  const [monthlyUsage, setMonthlyUsage] = useState<number | null>(null);
  const [creditInfo, setCreditInfo] = useState<{ plan: string; creditsRemaining: number; monthlyCredits: number; subscriptionStatus: string } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const authResponse = await fetch('/api/auth/me', { cache: 'no-store' });
        const authData = await authResponse.json();
        if (!authData.user) {
          window.location.replace('/account');
          return;
        }
        const historyResponse = await fetch('/api/account/history', { cache: 'no-store' });
        if (!historyResponse.ok) throw new Error('Your saved creations could not be loaded.');
        const historyData = await historyResponse.json();
        if (!active) return;
        const usageResponse = await fetch('/api/account/usage', { cache: 'no-store' });
        const usageData = usageResponse.ok ? await usageResponse.json() : null;
        setUser(authData.user);
        setHistory(Array.isArray(historyData.generations) ? historyData.generations : []);
        setMonthlyUsage(typeof usageData?.monthToDate === 'number' ? usageData.monthToDate : null);
        if (usageData && typeof usageData.creditsRemaining === 'number') setCreditInfo({ plan: usageData.plan, creditsRemaining: usageData.creditsRemaining, monthlyCredits: usageData.monthlyCredits, subscriptionStatus: usageData.subscriptionStatus });
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Something went wrong. Please refresh.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      setFavorites(JSON.parse(localStorage.getItem('sparktools-favorites') || '[]'));
      setFolders(JSON.parse(localStorage.getItem('sparktools-folders') || '["Unsorted"]'));
      setFolderById(JSON.parse(localStorage.getItem('sparktools-item-folders') || '{}'));
    } catch { /* Keep defaults if local preferences are unavailable. */ }
  }, []);

  const filteredHistory = useMemo(
    () => history.filter(item => {
      const matchesSearch = `${item.tool} ${item.prompt} ${item.result}`.toLowerCase().includes(search.trim().toLowerCase());
      const matchesFolder = folderFilter === 'All' || (folderFilter === 'Favorites' ? favorites.includes(item.id) : (folderById[item.id] || 'Unsorted') === folderFilter);
      return matchesSearch && matchesFolder;
    }),
    [history, search, folderFilter, favorites, folderById]
  );
  const visibleHistory = showAll ? filteredHistory : filteredHistory.slice(0, 6);

  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(value => value !== id) : [...favorites, id];
    setFavorites(next);
    localStorage.setItem('sparktools-favorites', JSON.stringify(next));
  }

  function assignFolder(id: string, folder: string) {
    const next = { ...folderById, [id]: folder };
    setFolderById(next);
    localStorage.setItem('sparktools-item-folders', JSON.stringify(next));
  }

  function addFolder() {
    const name = newFolder.trim().slice(0, 32);
    if (!name || folders.some(folder => folder.toLowerCase() === name.toLowerCase())) return;
    const next = [...folders, name];
    setFolders(next);
    localStorage.setItem('sparktools-folders', JSON.stringify(next));
    setFolderFilter(name);
    setNewFolder('');
  }

  function exportResult(item: Generation) {
    const text = `${item.tool}\n${dateLabel(item.created_at)}\n\nPrompt\n${item.prompt}\n\nResult\n${item.result}\n`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sparktools-${item.tool.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${item.id.slice(0, 8)}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function copyResult(item: Generation) {
    try {
      await navigator.clipboard.writeText(item.result);
      setCopiedId(item.id);
    } catch {
      setError('Could not copy this result. Please open it and copy manually.');
    }
  }

  async function signOut() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      window.location.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign out.');
    }
  }

  if (loading) return <main className="dashboard-page"><div className="dashboard-loading"><span className="dashboard-loader" />Preparing your workspace…</div></main>;

  return (
    <main className="dashboard-page">
      <nav className="nav wrap dashboard-nav">
        <Link className="brand" href="/">✦ sparktools<span>.ai</span></Link>
        <div className="dashboard-nav-actions"><Link href="/chat">AI chat</Link><Link href="/trading">AI Trading</Link><Link href="/prompts">Prompts</Link><Link href="/">AI studio</Link><Link href="/pricing">Plans</Link><ThemeToggle /><button onClick={signOut}>Sign out</button></div>
      </nav>

      <div className="dashboard-wrap">
        <header className="dashboard-welcome">
          <div><p className="eyebrow">YOUR WORKSPACE</p><h1>Welcome back,<br /><span>{user?.email ?? 'creator'}.</span></h1><p className="muted">A clear space for your ideas, drafts and AI creations.</p></div>
          <Link className="dashboard-create" href="/?tool=chat#tools">✦ Create something</Link>
        </header>

        {error && <p className="dashboard-error" role="alert">{error}</p>}

        <section className="dashboard-stats" aria-label="Workspace overview">
          <article className="dashboard-stat"><span>Saved creations</span><strong>{history.length}</strong><small>Your generation library</small></article>
          <article className="dashboard-stat"><span>Current plan</span><strong className="dashboard-plan">{creditInfo?.plan ? creditInfo.plan.charAt(0).toUpperCase() + creditInfo.plan.slice(1) : '—'}</strong><small>Subscription: {creditInfo?.subscriptionStatus || 'Loading'}</small></article>
          <article className="dashboard-stat"><span>AI credits remaining</span><strong className="dashboard-pending">{creditInfo ? creditInfo.creditsRemaining.toLocaleString() : '—'}</strong><small>{creditInfo ? `of ${creditInfo.monthlyCredits.toLocaleString()} monthly credits` : 'Credit migration required'}</small></article>
          <article className="dashboard-stat"><span>Generations this month</span><strong className="dashboard-pending">{monthlyUsage === null ? '—' : monthlyUsage}</strong><small>Completed saved generations</small></article>
        </section>
        <BillingPortalButton />

        <section className="dashboard-section dashboard-feature-links"><Link href="/documents"><span>▤</span><b>AI Document Studio</b><small>Create reports, emails, articles and export drafts.</small><i>↗</i></Link><Link href="/images"><span>▧</span><b>AI Image Studio</b><small>Generate visuals from text prompts.</small><i>↗</i></Link><Link href="/documents/pdf"><span>▤</span><b>AI PDF Assistant</b><small>Upload documents, summarize and ask questions.</small><i>↗</i></Link><Link href="/chat"><span>✦</span><b>Open AI Chat</b><small>Continue a conversation with your AI assistant.</small><i>↗</i></Link><Link href="/trading"><span>⌁</span><b>AI Trading Analyst</b><small>Explore data-backed crypto, stock and forex market scenarios.</small><i>↗</i></Link><Link href="/prompts"><span>✧</span><b>Explore prompt templates</b><small>Start faster with ready-made prompts.</small><i>↗</i></Link></section>

        <section className="dashboard-section">
          <div className="dashboard-section-head"><div><p className="eyebrow">GET STARTED</p><h2>What would you like to make?</h2></div><Link href="/#tools">Explore all tools ↗</Link></div>
          <div className="dashboard-tools">{toolLinks.map(tool => <Link href={tool.id === "trading" ? "/trading" : `/?tool=${tool.id}#tools`} className="dashboard-tool" key={tool.id}><span>{tool.icon}</span><div><b>{tool.name}</b><small>{tool.description}</small></div><i>↗</i></Link>)}</div>
        </section>

        <section className="dashboard-section dashboard-history">
          <div className="dashboard-section-head"><div><p className="eyebrow">YOUR LIBRARY</p><h2>Recent creations</h2><p className="dashboard-library-subtitle">Search, revisit or copy something you have made.</p></div><span>{history.length} saved</span></div>
          {history.length > 0 && <><div className="dashboard-library-controls"><div className="dashboard-folder-tabs">{['All','Favorites',...folders].map(folder => <button className={folderFilter === folder ? 'active' : ''} key={folder} onClick={() => { setFolderFilter(folder); setShowAll(false); }}>{folder === 'Favorites' ? '★ Favorites' : folder}</button>)}</div><form className="dashboard-new-folder" onSubmit={event => { event.preventDefault(); addFolder(); }}><input value={newFolder} onChange={event => setNewFolder(event.target.value)} placeholder="New folder name" maxLength={32} aria-label="New folder name"/><button disabled={!newFolder.trim()}>＋ Add folder</button></form></div><label className="dashboard-search"><span>⌕</span><input value={search} onChange={event => { setSearch(event.target.value); setShowAll(false); }} placeholder="Search prompts and results…" aria-label="Search saved creations" />{search && <button type="button" onClick={() => setSearch('')}>Clear</button>}</label></>}
          {visibleHistory.length === 0 ? <div className="dashboard-empty"><span>✧</span><h3>{history.length ? 'No matching creations' : 'Your library is ready.'}</h3><p>{history.length ? 'Try another search term or clear your search.' : 'When you generate something while signed in, it will be saved here for your next visit.'}</p>{history.length === 0 && <Link className="dashboard-create" href="/?tool=chat#tools">Create your first result</Link>}</div> : <><div className="dashboard-creation-list">{visibleHistory.map(item => <article className="dashboard-creation" key={item.id}><div className="dashboard-creation-main"><div className="dashboard-creation-meta"><b>{item.tool}</b><time>{dateLabel(item.created_at)}</time></div><p className="dashboard-prompt">{item.prompt}</p><p className={expandedId === item.id ? 'dashboard-result-full' : 'dashboard-result-preview'}>{item.result}</p><button className="dashboard-expand" onClick={() => setExpandedId(expandedId === item.id ? '' : item.id)}>{expandedId === item.id ? 'Show less' : 'Read full result'}</button></div><div className="dashboard-item-actions"><button className="dashboard-favorite" onClick={() => toggleFavorite(item.id)}>{favorites.includes(item.id) ? '★ Saved' : '☆ Favorite'}</button><select aria-label="Choose folder" value={folderById[item.id] || 'Unsorted'} onChange={event => assignFolder(item.id, event.target.value)}>{folders.map(folder => <option key={folder} value={folder}>{folder}</option>)}</select><button className="dashboard-copy" onClick={() => void copyResult(item)}>{copiedId === item.id ? 'Copied ✓' : 'Copy'}</button><button className="dashboard-export" onClick={() => exportResult(item)}>Export .txt</button></div></article>)}</div>{filteredHistory.length > 6 && <button className="dashboard-show-all" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show recent only' : `Show all ${filteredHistory.length} matching creations`}</button>}</>}
        </section>

        <section className="dashboard-bottom">
          <div><p className="eyebrow">YOUR ACCOUNT</p><h2>Your workspace, growing with you.</h2><p className="muted">Your account and saved creations are ready. Subscription billing, detailed usage limits and account recovery are planned next.</p></div>
          <Link href="/pricing">Explore plans ↗</Link>
        </section>
      </div>
      <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Made for your next big idea.</span></footer>
    </main>
  );
}
