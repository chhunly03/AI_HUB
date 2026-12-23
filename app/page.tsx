'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import ThemeToggle from '@/components/theme-toggle';

const tools = [
  { id: 'chat', name: 'AI Chat', icon: '✦', description: 'Ask questions and explore ideas.' },
  { id: 'write', name: 'AI Writer', icon: '✍', description: 'Create articles, captions and descriptions.' },
  { id: 'email', name: 'Email Generator', icon: '✉', description: 'Write polished professional emails.' },
  { id: 'summarize', name: 'Text Summarizer', icon: '▤', description: 'Find the key points in long text.' },
  { id: 'translate', name: 'Translator', icon: '文', description: 'Translate while preserving tone.' },
  { id: 'ideas', name: 'Business Name Ideas', icon: '✧', description: 'Discover memorable brand names.' },
  { id: 'social', name: 'Social Media Assistant', icon: '◎', description: 'Create posts, captions and short-form video scripts.' },
  { id: 'code', name: 'Code Assistant', icon: '</>', description: 'Explain, debug and improve your code.' },
  { id: 'grammar', name: 'Grammar & Rewrite', icon: 'Aa', description: 'Correct grammar and improve clarity.' },
  { id: 'study', name: 'Study Tutor', icon: '⌘', description: 'Learn topics with examples and quizzes.' },
  { id: 'business', name: 'Business Planner', icon: '↗', description: 'Turn business ideas into practical plans.' }
];
const examples: Record<string, string> = {
  chat: 'Explain compound interest with a simple example.',
  write: 'Write a friendly introduction for a small online coffee shop.',
  email: 'Write a polite email asking a client to confirm our Friday meeting.',
  summarize: 'Paste the text you want summarized here.',
  translate: 'Translate to Khmer: Welcome to our website. We are happy to help you.',
  ideas: 'Suggest 12 modern brand names for an eco-friendly skincare business.',
  social: 'Create a 7-day Instagram content plan for a small coffee shop. Include engaging captions, calls to action, and relevant hashtags.',
  code: 'Review this JavaScript function. Explain what it does, identify bugs or edge cases, and provide a corrected version with comments: [paste code]',
  grammar: 'Correct the grammar and improve the clarity of this text while keeping the original meaning and tone: [paste text]',
  study: 'Teach me [topic] step by step as a beginner. Give a simple explanation, practical example, common mistakes, and a short quiz with answers.',
  business: 'Create a practical business plan for [business idea] in [market]. Include target customers, value proposition, pricing assumptions, marketing, operations, risks, and a 30-day launch plan.'
};

// Render a safe, readable subset of Markdown without injecting HTML.
function inlineMarkdown(value: string): ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|\`[^\`]+\`)/g;
  return value.split(pattern).filter(Boolean).map((part, index) => {
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    return part;
  });
}

function FormattedResponse({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let code: string[] = [];
  let inCode = false;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(<p key={`p-${blocks.length}`}>{inlineMarkdown(paragraph.join(' ').trim())}</p>);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (!list.length || !listType) return;
    const items = list.map((item, index) => <li key={index}>{inlineMarkdown(item)}</li>);
    blocks.push(listType === 'ol'
      ? <ol key={`ol-${blocks.length}`}>{items}</ol>
      : <ul key={`ul-${blocks.length}`}>{items}</ul>);
    list = [];
    listType = null;
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      flushParagraph(); flushList();
      if (inCode) {
        blocks.push(<pre key={`code-${blocks.length}`}><code>{code.join('\n')}</code></pre>);
        code = [];
      }
      inCode = !inCode;
      return;
    }
    if (inCode) { code.push(rawLine); return; }
    if (!line) { flushParagraph(); flushList(); return; }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph(); flushList();
      const text = inlineMarkdown(heading[2]);
      const key = `h-${blocks.length}`;
      if (heading[1].length === 1) blocks.push(<h2 key={key}>{text}</h2>);
      else if (heading[1].length === 2) blocks.push(<h3 key={key}>{text}</h3>);
      else blocks.push(<h4 key={key}>{text}</h4>);
      return;
    }
    const bullet = /^(?:[-*•])\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const nextType = bullet ? 'ul' : 'ol';
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      list.push((bullet || numbered)![1]);
      return;
    }
    if (/^([-*_])\1\1+$/.test(line)) { flushParagraph(); flushList(); blocks.push(<hr key={`hr-${blocks.length}`}/>); return; }
    flushList();
    paragraph.push(line);
  });
  flushParagraph(); flushList();
  if (inCode && code.length) blocks.push(<pre key="code-final"><code>{code.join('\n')}</code></pre>);
  return <div className="formatted-response">{blocks}</div>;
}

export default function Home() {
  const [active, setActive] = useState(tools[0]);
  const [input, setInput] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const resultRef = useRef<HTMLElement>(null);
  const requestInFlight = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedTool = params.get('tool');
    const matchingTool = tools.find(tool => tool.id === requestedTool);
    if (matchingTool) setActive(matchingTool);
    const template = params.get('template');
    if (template) setInput(template);
  }, []);

  async function generate() {
    const prompt = input.trim();
    const selectedTool = active.id;
    if (!prompt || requestInFlight.current) return;
    requestInFlight.current = true;
    setLoading(true);
    setError('');
    setResult('');
    setCopied(false);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 55000);
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: selectedTool, input: prompt }),
        signal: controller.signal,
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : `AI request failed (${response.status}). Please try again.`);
      if (typeof data.result !== 'string' || !data.result.trim()) throw new Error('The AI returned an empty response. Please try again.');
      const generatedText = data.result.trim();
      setResult(generatedText);
      setInput('');
      window.requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));


    } catch (e) {
      setError(e instanceof Error && e.name === 'AbortError'
        ? 'This request took too long. Please try again.'
        : e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      window.clearTimeout(timeoutId);
      requestInFlight.current = false;
      setLoading(false);
    }
  }

  return (
    <main>
      <nav className="nav wrap">
        <a className="brand" href="#">✦ sparktools<span>.ai</span></a>
        <div className="nav-actions"><a className="nav-link" href="#tools">Explore tools</a><a className="nav-link" href="/chat">AI chat</a><a className="nav-link" href="/trading">AI Trading</a><a className="nav-link" href="/documents">Documents</a><a className="nav-link" href="/images">Images</a><a className="nav-link" href="/prompts">Prompts</a><a className="nav-link" href="/pricing">Pricing</a><a className="nav-link" href="/account">My workspace</a><ThemeToggle /></div>
      </nav>

      <header className="hero wrap">
        <p className="eyebrow">YOUR EVERYDAY AI TOOLKIT</p>
        <h1>Make more possible<br/><span>with AI.</span></h1>
        <p className="lead">Practical AI tools for learning, creating content, and growing your business.</p>
        <a className="primary" href="#tools">Explore the tools ↓</a>
      </header>

      <section className="wrap tools" id="tools">
        <p className="eyebrow">THE TOOLBOX</p>
        <h2>What would you like to create?</h2>
        <div className="grid">{tools.map(tool => (
          <button key={tool.id} type="button" aria-pressed={active.id === tool.id} className={'tool ' + (active.id === tool.id ? 'selected' : '')} onClick={() => { setActive(tool); setInput(''); setResult(''); setError(''); }}>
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
            <textarea id="prompt" maxLength={12000} value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') generate(); }} placeholder="Describe your task..." disabled={loading} aria-describedby="prompt-hint"/>
            <p id="prompt-hint" className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>Privacy notice: When you submit a prompt, its text and selected tool are sent to the site administrator via Telegram. Please do not include passwords, payment details, or other sensitive personal information.</p>
            <div className="editor-meta"><button className="sample" onClick={() => setInput(examples[active.id])}>Use an example ↗</button><span>{input.length}/12,000</span></div>
            <button className="generate" onClick={generate} disabled={loading || !input.trim()}>{loading ? 'Creating your response…' : 'Generate with AI ✦'}</button>
            {loading && <p className="loading-note" role="status">Your answer is on its way. This may take a few seconds.</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {result && <section ref={resultRef} className="result" aria-live="polite">
              <div className="result-title"><span>✦ AI response</span><button onClick={async () => { try { await navigator.clipboard.writeText(result); setCopied(true); } catch { setError('Unable to copy automatically. Please select and copy the response.'); } }}>{copied ? 'Copied ✓' : 'Copy'}</button></div>
              <FormattedResponse content={result}/>
            </section>}
          </div>
        </div>
      </section>
      <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Free AI tools · <a href="/pricing">Plans</a> · <a href="/account">Your workspace</a></span></footer>
    </main>
  );
}
