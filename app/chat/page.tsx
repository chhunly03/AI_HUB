'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

type Message = { role: 'user' | 'assistant'; content: string };
type SavedChat = { id: string; title: string; messages: Message[]; updatedAt: string };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export default function ChatWorkspacePage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [history, setHistory] = useState<SavedChat[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState('');
  const [cloudStatus, setCloudStatus] = useState('Checking cloud sync…');
  const [listening, setListening] = useState(false);
  const [speechLanguage, setSpeechLanguage] = useState('en-US');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    async function loadChats() {
      let local: SavedChat[] = [];
      try {
        const saved = JSON.parse(localStorage.getItem('sparktools-chats') || '[]');
        if (Array.isArray(saved)) local = saved;
      } catch { local = []; }
      try {
        const response = await fetch('/api/chat/history', { cache: 'no-store' });
        if (response.ok) {
          const data = await response.json();
          const cloud = Array.isArray(data.chats) ? data.chats.map((chat: any) => ({
            id: chat.id, title: chat.title, messages: chat.messages, updatedAt: chat.updated_at
          })) : [];
          if (active) {
            setHistory(cloud);
            localStorage.setItem('sparktools-chats', JSON.stringify(cloud));
            setCloudStatus('Cloud sync on');
          }
        } else if (response.status === 401) {
          if (active) { setHistory(local); setCloudStatus('Sign in to sync across devices'); }
        } else {
          if (active) { setHistory(local); setCloudStatus('Cloud sync setup needed'); }
        }
      } catch {
        if (active) { setHistory(local); setCloudStatus('Offline · saved on this device'); }
      }
    }
    void loadChats();
    return () => { active = false; };
  }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  async function persist(nextMessages: Message[], id = activeId) {
    const nextId = id || crypto.randomUUID();
    const first = nextMessages.find(message => message.role === 'user')?.content || 'New conversation';
    const savedAt = new Date().toISOString();
    const nextHistory: SavedChat[] = [{ id: nextId, title: first.slice(0, 54), messages: nextMessages, updatedAt: savedAt }, ...history.filter(chat => chat.id !== nextId)].slice(0, 50);
    setActiveId(nextId);
    setHistory(nextHistory);
    localStorage.setItem('sparktools-chats', JSON.stringify(nextHistory));
    try {
      const response = await fetch('/api/chat/history', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: nextId, messages: nextMessages }),
        cache: 'no-store'
      });
      if (response.ok) setCloudStatus('Cloud sync on');
      else if (response.status === 401) setCloudStatus('Sign in to sync across devices');
      else setCloudStatus('Saved on this device · cloud sync unavailable');
    } catch { setCloudStatus('Offline · saved on this device'); }
  }

  async function send() {
    const prompt = input.trim();
    if (!prompt || busy) return;
    const nextMessages = [...messages, { role: 'user' as const, content: prompt }];
    setMessages(nextMessages);
    setInput('');
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: 'chat', input: nextMessages.map(message => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.content}`).join('\n\n') }), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The assistant could not respond. Please try again.');
      if (typeof data.result !== 'string' || !data.result.trim()) throw new Error('The assistant returned an empty response.');
      const completed = [...nextMessages, { role: 'assistant' as const, content: data.result.trim() }];
      setMessages(completed);
      await persist(completed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  function toggleVoiceInput() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const speechWindow = window as Window & {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice input is not supported in this browser. Try Chrome or use the keyboard.');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = speechLanguage;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = event => {
      const transcript = Array.from(event.results).map(item => item[0].transcript).join(' ').trim();
      if (transcript) setInput(current => [current.trim(), transcript].filter(Boolean).join(' '));
    };
    recognition.onerror = () => {
      setError('Voice input could not be captured. Check your microphone permission and try again.');
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError('');
    setListening(true);
    try { recognition.start(); }
    catch {
      setListening(false);
      setError('Could not start voice input. Please try again.');
    }
  }

  async function attachTextFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.(txt|md|csv)$/i.test(file.name)) {
      setError('Attach a .txt, .md or .csv file. For PDFs, use the PDF Assistant.');
      return;
    }
    if (file.size > 1024 * 1024) {
      setError('Text files must be smaller than 1 MB.');
      return;
    }
    try {
      const content = await file.text();
      const attachment = `\\n\\n[Attached file: ${file.name}]\\n${content}\\n[End of attached file]`;
      const combined = input ? input + attachment : attachment.trim();
      if (combined.length > 12000) {
        setError('The file is too large to fit in one chat message. Please use a smaller file.');
        return;
      }
      setInput(combined);
      setError('');
    } catch {
      setError('Could not read this file. Please try a plain-text file.');
    }
  }

  function openChat(chat: SavedChat) { setActiveId(chat.id); setMessages(chat.messages); setError(''); }
  function newChat() { setActiveId(''); setMessages([]); setInput(''); setError(''); }
  async function deleteChat(id: string) {
    const next = history.filter(chat => chat.id !== id);
    setHistory(next);
    localStorage.setItem('sparktools-chats', JSON.stringify(next));
    if (activeId === id) newChat();
    try {
      const response = await fetch(`/api/chat/history?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (response.ok) setCloudStatus('Cloud sync on');
      else if (response.status !== 401) setCloudStatus('Local copy deleted · cloud delete unavailable');
    } catch { setCloudStatus('Offline · local copy deleted'); }
  }

  return <main className="chat-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/prompts">Prompt library</Link><ThemeToggle /></div></nav>
    <div className="chat-layout">
      <aside className="chat-sidebar"><button className="chat-new" onClick={newChat}>＋ New chat</button><p className="eyebrow">RECENT CHATS</p>{history.length === 0 ? <p className="chat-sidebar-empty">Your conversations will appear here.</p> : history.map(chat => <div className={'chat-history-item ' + (activeId === chat.id ? 'active' : '')} key={chat.id}><button onClick={() => openChat(chat)}>{chat.title}</button><button className="chat-delete" onClick={() => deleteChat(chat.id)} aria-label="Delete conversation">×</button></div>)}</aside>
      <section className="chat-main"><header className="chat-heading"><div><p className="eyebrow">SPARKTOOLS ASSISTANT</p><h1>Your AI thinking partner.</h1><p>Ask a question, explore an idea or work through a problem.</p></div><Link href="/prompts">Browse prompts ↗</Link></header>
        <div className="chat-transcript">{messages.length === 0 ? <div className="chat-welcome"><span>✦</span><h2>What can I help you with?</h2><p>Start a conversation. Ask follow-up questions to keep exploring.</p><div className="chat-suggestions">{['Help me plan a project','Explain a difficult topic','Improve this piece of writing'].map(value => <button key={value} onClick={() => setInput(value)}>{value} ↗</button>)}</div></div> : messages.map((message,index) => <article className={'chat-message ' + message.role} key={index}><b>{message.role === 'user' ? 'You' : 'SparkTools AI'}</b><p>{message.content}</p></article>)}
          {busy && <div className="chat-thinking"><span className="dashboard-loader"/>Thinking…</div>}<div ref={endRef}/></div>
        {error && <p className="dashboard-error" role="alert">{error}</p>}
        <div className="chat-composer"><textarea value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder="Message SparkTools AI…" maxLength={12000} disabled={busy}/><div><label className="chat-attach">＋ Attach text file<input type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" onChange={event => void attachTextFile(event)} disabled={busy}/></label><select className="chat-speech-language" aria-label="Voice input language" value={speechLanguage} onChange={event => setSpeechLanguage(event.target.value)} disabled={listening}><option value="en-US">English voice</option><option value="km-KH">Khmer voice</option></select><button className="chat-voice" onClick={toggleVoiceInput} disabled={busy}>{listening ? 'Stop recording ■' : 'Voice input 🎙'}</button><small>Enter to send · Shift + Enter for a new line</small><button onClick={() => void send()} disabled={busy || !input.trim()}>{busy ? 'Thinking…' : 'Send message ↑'}</button></div></div>
        <p className="chat-disclosure">Privacy notice: Prompts sent here are also sent to the site administrator via Telegram, as disclosed on the AI studio. Do not include passwords, payment details or sensitive personal information.</p>
      </section>
    </div>
  </main>;
}
