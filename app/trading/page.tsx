'use client';

import Link from 'next/link';
import { useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

type Market = 'crypto' | 'stocks' | 'forex';
type Analysis = { answer: string; marketData: { symbol: string; market: Market; timeframe: string; source: string; indicators: Record<string, number | null> } };

const starters = [
  'Analyze the current trend and momentum. Give bullish and bearish scenarios.',
  'Explain the RSI, EMA and MACD readings in simple language.',
  'Identify nearby support and resistance and what could invalidate each scenario.',
  'Is the current market condition trending or ranging? Explain the evidence.'
];
const fmt = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 5 });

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
      <p className="eyebrow">SPARKTOOLS AI · MARKET INTELLIGENCE</p>
      <h1>Think clearly.<br/><span>Trade informed.</span></h1>
      <p>Ask an AI analyst about crypto, US stocks and forex. Get data-backed explanations, indicator readings and balanced market scenarios.</p>
      <div className="trading-disclaimer">Analysis is educational, not a trade instruction. No guaranteed returns, broker connection or automatic trade execution.</div>
    </header>
    <section className="trading-workspace wrap">
      <div className="trading-controls panel-surface">
        <p className="eyebrow">MARKET SETUP</p>
        <label>ASSET CLASS</label>
        <div className="trading-market-tabs">{(['crypto','stocks','forex'] as Market[]).map(item => <button key={item} className={market === item ? 'active' : ''} onClick={() => changeMarket(item)}>{item === 'crypto' ? '₿ Crypto' : item === 'stocks' ? 'US Stocks' : 'Forex'}</button>)}</div>
        <label htmlFor="trading-symbol">SYMBOL</label>
        <input id="trading-symbol" value={symbol} onChange={e => setSymbol(e.target.value)} placeholder={market === 'crypto' ? 'BTCUSDT' : market === 'stocks' ? 'AAPL' : 'EUR/USD'} maxLength={24}/>
        <label htmlFor="trading-timeframe">TIMEFRAME</label>
        <select id="trading-timeframe" value={timeframe} onChange={e => setTimeframe(e.target.value)}><option value="15m">15 minutes</option><option value="1h">1 hour</option><option value="4h">4 hours</option><option value="1d">1 day</option></select>
        <label htmlFor="trading-question">ASK YOUR AI ANALYST</label>
        <textarea id="trading-question" value={question} onChange={e => setQuestion(e.target.value)} maxLength={4000} placeholder="Ask about the trend, momentum, risk or a possible setup…"/>
        <div className="trading-starters">{starters.map(item => <button key={item} onClick={() => setQuestion(item)}>{item}</button>)}</div>
        <button className="trading-submit" onClick={() => void analyze()} disabled={busy || !symbol.trim() || !question.trim()}>{busy ? 'Analyzing market data…' : 'Analyze with AI ✦'}</button>
        {error && <p className="dashboard-error" role="alert">{error}</p>}
        <small className="trading-source-note">Crypto: Binance public candles. Stocks and forex: Twelve Data API key required. Data is fetched when you request an analysis.</small>
      </div>
      <div className="trading-results">
        {!analysis && <div className="trading-empty panel-surface"><span>⌁</span><h2>Your market analysis appears here.</h2><p>Select an asset, timeframe and question, then run an analysis.</p><p>Indicators calculated: EMA 20/50, RSI 14, MACD momentum, ATR 14 and recent range levels.</p></div>}
        {analysis && <>
          <div className="trading-market-summary panel-surface"><div><p className="eyebrow">{analysis.marketData.market.toUpperCase()} · {analysis.marketData.timeframe}</p><h2>{analysis.marketData.symbol}</h2><small>Source: {analysis.marketData.source}</small></div><div className="trading-last-price"><span>Latest close</span><b>{fmt(analysis.marketData.indicators.lastPrice)}</b></div></div>
          <div className="trading-indicators">{[['RSI 14',analysis.marketData.indicators.rsi14],['EMA 20',analysis.marketData.indicators.ema20],['EMA 50',analysis.marketData.indicators.ema50],['MACD',analysis.marketData.indicators.macd],['ATR 14',analysis.marketData.indicators.atr14],['20-candle high',analysis.marketData.indicators.recentHigh],['20-candle low',analysis.marketData.indicators.recentLow]].map(([label,value]) => <article className="panel-surface" key={String(label)}><span>{label}</span><b>{fmt(value as number | null)}</b></article>)}</div>
          <article className="trading-answer panel-surface"><div className="trading-answer-head"><p className="eyebrow">AI ANALYST REPORT</p><button onClick={() => navigator.clipboard.writeText(analysis.answer)}>Copy analysis</button></div><pre>{analysis.answer}</pre></article>
        </>}
      </div>
    </section>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Market data can be delayed. Verify before making decisions.</span></footer>
  </main>;
}
