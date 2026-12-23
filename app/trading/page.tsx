'use client';

import Link from 'next/link';
import { useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

type Market = 'crypto' | 'stocks' | 'forex';
type FlowSignal = 'bullish' | 'bearish' | 'neutral' | 'caution';
type FlowStep = { stage: string; title: string; detail: string; signal: FlowSignal };
type Analysis = { answer: string; flow: FlowStep[]; marketData: { symbol: string; market: Market; timeframe: string; source: string } };

const starters = [
  'Analyze this setup and explain the bullish and bearish scenarios. I will provide current market data below.',
  'Help me build a trading plan with entry conditions, invalidation, stop-loss logic and risk/reward considerations.',
  'Explain how to combine price action, RSI, EMA and MACD for this asset.',
  'What should I check before entering a trade on this symbol?'
];

export default function TradingAnalystPage() {
  const [market, setMarket] = useState<Market>('crypto');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState('1h');
  const [question, setQuestion] = useState(starters[0]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function analyze() {
    if (!symbol.trim() || !question.trim() || busy) return;
    setBusy(true); setError(''); setAnalysis(null);
    try {
      const response = await fetch('/api/trading/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ market, symbol, timeframe, question }), cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not analyze this market.');
      setAnalysis(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  function changeMarket(next: Market) {
    setMarket(next);
    setSymbol(next === 'crypto' ? 'BTCUSDT' : next === 'stocks' ? 'AAPL' : 'EUR/USD');
    setAnalysis(null); setError('');
  }

  return <main className="trading-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/chat">AI chat</Link><Link href="/pricing">Plans</Link><ThemeToggle /></div></nav>
    <header className="trading-hero wrap">
      <p className="eyebrow">SPARKTOOLS AI · AI TRADING ANALYST</p>
      <h1>Think clearly.<br/><span>Trade informed.</span></h1>
      <p>Chat directly with your AI trading analyst about crypto, stocks and forex. No Twelve Data key or external market-analysis service is required.</p>
      <div className="trading-disclaimer">AI analysis is educational, not a trade instruction. No guaranteed returns, broker connection or automatic trade execution.</div>
    </header>
    <section className="trading-workspace wrap">
      <div className="trading-controls panel-surface">
        <p className="eyebrow">START AN ANALYSIS</p>
        <label>ASSET CLASS</label>
        <div className="trading-market-tabs">{(['crypto','stocks','forex'] as Market[]).map(item => <button key={item} className={market === item ? 'active' : ''} onClick={() => changeMarket(item)}>{item === 'crypto' ? '₿ Crypto' : item === 'stocks' ? 'US Stocks' : 'Forex'}</button>)}</div>
        <label htmlFor="trading-symbol">SYMBOL</label>
        <input id="trading-symbol" value={symbol} onChange={e => setSymbol(e.target.value)} placeholder={market === 'crypto' ? 'BTCUSDT' : market === 'stocks' ? 'AAPL' : 'EUR/USD'} maxLength={24}/>
        <label htmlFor="trading-timeframe">TIMEFRAME</label>
        <select id="trading-timeframe" value={timeframe} onChange={e => setTimeframe(e.target.value)}><option value="15m">15 minutes</option><option value="1h">1 hour</option><option value="4h">4 hours</option><option value="1d">1 day</option></select>
        <label htmlFor="trading-question">CHAT WITH YOUR AI ANALYST</label>
        <textarea id="trading-question" value={question} onChange={e => setQuestion(e.target.value)} maxLength={4000} placeholder="Ask about a setup, strategy, trend, risk, or paste current price and indicator readings…"/>
        <div className="trading-starters">{starters.map(item => <button key={item} onClick={() => setQuestion(item)}>{item}</button>)}</div>
        <button className="trading-submit" onClick={() => void analyze()} disabled={busy || !symbol.trim() || !question.trim()}>{busy ? 'AI analyst is thinking…' : 'Ask AI Analyst ✦'}</button>
        {error && <p className="dashboard-error" role="alert">{error}</p>}
        <small className="trading-source-note">AI-only mode: no live market feed or external data API. For precise technical analysis, include current price, chart details, news or indicator values in your message.</small>
      </div>
      <div className="trading-results">
        {!analysis && <div className="trading-empty panel-surface"><span>⌁</span><h2>Your AI analyst is ready.</h2><p>Choose an asset and timeframe, then ask about a strategy, market setup or trading risk.</p><p>The analyst will be transparent about missing live data and will never invent prices or indicator readings.</p></div>}
        {analysis && <><section className="trading-flow panel-surface" aria-label="Trading decision flow"><div className="trading-flow-heading"><div><p className="eyebrow">VISUAL DECISION MAP</p><h2>Trading analysis flow</h2></div><span>AI-generated · based on supplied context</span></div><div className="trading-flow-steps">{analysis.flow.map((step, index) => <div className="trading-flow-item" key={`${step.stage}-${index}`}><div className={`trading-flow-node ${step.signal}`}><span className="trading-flow-index">{index + 1}</span><b>{step.title}</b><small>{step.detail}</small><em>{step.signal}</em></div>{index < analysis.flow.length - 1 && <span className="trading-flow-arrow" aria-hidden="true">→</span>}</div>)}</div><p className="trading-flow-footnote">Follow the sequence from market context to risk checks. A flow step is not a live trading signal.</p></section><article className="trading-answer panel-surface"><div className="trading-answer-head"><div><p className="eyebrow">AI ANALYST · {analysis.marketData.market.toUpperCase()} · {analysis.marketData.timeframe}</p><h2>{analysis.marketData.symbol}</h2></div><button onClick={() => navigator.clipboard.writeText(analysis.answer)}>Copy analysis</button></div><pre>{analysis.answer}</pre></article></>}
      </div>
    </section>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span>AI-generated educational analysis. Verify market data independently.</span></footer>
  </main>;
}
