'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';
import TradingCandlestickChart from '@/components/trading-candlestick-chart';

type Market = 'crypto' | 'stocks' | 'forex' | 'commodities' | 'indices' | 'etfs';
type Role = 'user' | 'assistant';
type FlowSignal = 'bullish' | 'bearish' | 'neutral' | 'caution';
type FlowStep = { stage: string; title: string; detail: string; signal: FlowSignal };
type MarketQuote = { symbol: string; name?: string; price: number; currency: string; changePercent?: number; high?: number; low?: number; volume?: number; asOf?: string; source: string };
type TradeSetup = { market: Market; symbol: string; timeframe: string; bias: 'long' | 'short' | 'wait'; entry: number | null; takeProfit: number | null; stopLoss: number | null; riskReward: number | null; rationale: string };
type Message = { id: string; role: Role; content: string; createdAt: string; flow?: FlowStep[]; quote?: MarketQuote | null; setup?: TradeSetup; chartLine?: { time: number; value: number }[]; chartLevels?: { latestClose?: number; ema20?: number | null; ema50?: number | null; swingHigh?: number | null; swingLow?: number | null; timeframe?: string } };
type Conversation = { id: string; title: string; messages: Message[]; updatedAt: string };
type ForecastItem = { horizon: string; status: string; bias?: 'bullish' | 'bearish' | 'neutral'; reference_price?: number; predicted_mid?: number; lower?: number; upper?: number; validation_samples?: number; directional_hit_rate?: number | null; message?: string };
type ForecastPathPoint = { step: number; time: number; predicted_mid: number; lower: number; upper: number; validation_samples: number };
type ForecastResult = { status?: string; candle_source?: string; candle_count?: number; forecast_path?: ForecastPathPoint[]; path_note?: string; forecasts?: ForecastItem[]; forecast_accuracy_note?: string; message?: string; error?: string };
type ForecastPerformance = { symbol: string; timeframe: string; issued: number; evaluated: number; by_horizon: { horizon: string; evaluated: number; mae_fraction: number | null; directional_accuracy: number | null }[]; recent: { horizon: string; issued_at: number; target_at: number; reference_price: number; predicted_mid: number | null; outcome_price: number | null; absolute_error_fraction: number | null; direction_correct: boolean | null }[]; note: string };


const marketOptions: { id: Market; label: string; placeholder: string; examples: string[] }[] = [
  { id: 'crypto', label: '₿ Crypto', placeholder: 'BTCUSDT', examples: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] },
  { id: 'stocks', label: 'US & Global stocks', placeholder: 'AAPL or 0700.HK', examples: ['AAPL', 'NVDA', '0700.HK'] },
  { id: 'forex', label: 'Forex', placeholder: 'EUR/USD', examples: ['EUR/USD', 'GBP/USD', 'USD/JPY'] },
  { id: 'commodities', label: 'Commodities', placeholder: 'GOLD, SILVER, WTI', examples: ['GOLD', 'SILVER', 'WTI'] },
  { id: 'indices', label: 'Global indices', placeholder: '^GSPC, ^NDX, ^HSI', examples: ['^GSPC', '^NDX', '^HSI'] },
  { id: 'etfs', label: 'ETFs', placeholder: 'SPY, QQQ, GLD', examples: ['SPY', 'QQQ', 'GLD'] }
];

const starters = [
  'Give me a market overview and explain both bullish and bearish scenarios.',
  'Help me create a trading plan with confirmation, invalidation and risk management.',
  'Explain the trend, momentum and important technical indicators.',
  'Compare the risks of entering now versus waiting for confirmation.'
];

function getForecastDirection(item: ForecastItem): { label: 'UP' | 'DOWN' | 'MIDDLE' | 'NO PREDICTION'; arrow: '↑' | '↓' | '↔' | '—'; changePct: number | null; className: string } {
  const reference = Number(item.reference_price);
  const predicted = Number(item.predicted_mid);
  if (item.status !== 'READY' || !Number.isFinite(reference) || reference <= 0 || !Number.isFinite(predicted) || predicted <= 0) {
    return { label: 'NO PREDICTION', arrow: '—', changePct: null, className: 'no-prediction' };
  }
  const changePct = ((predicted - reference) / reference) * 100;
  const label = changePct > 0.01 ? 'UP' : changePct < -0.01 ? 'DOWN' : 'MIDDLE';
  return {
    label,
    arrow: label === 'UP' ? '↑' : label === 'DOWN' ? '↓' : '↔',
    changePct,
    className: label.toLowerCase(),
  };
}

function makeConversation(): Conversation {
  return { id: crypto.randomUUID(), title: 'New conversation', messages: [], updatedAt: new Date().toISOString() };
}

export default function TradingAnalystPage() {
  const [market, setMarket] = useState<Market>('crypto');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState('1h');
  const [question, setQuestion] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyReady, setHistoryReady] = useState(false);
  const [automaticAnalysis, setAutomaticAnalysis] = useState<Message | null>(null);
  const [automaticAnalysisLoading, setAutomaticAnalysisLoading] = useState(false);
  const [automaticAnalysisError, setAutomaticAnalysisError] = useState('');
  const [forecastResult, setForecastResult] = useState<ForecastResult | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState('');
  const [forecastPerformance, setForecastPerformance] = useState<ForecastPerformance | null>(null);
  const [performanceError, setPerformanceError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  const activeConversation = useMemo(() => conversations.find(item => item.id === activeId) || null, [conversations, activeId]);
  const messages = activeConversation?.messages || [];
  const latestSetup = [...messages].reverse().find(message => message.role === 'assistant' && message.setup && message.setup.market === market && message.setup.symbol === symbol.trim().toUpperCase() && message.setup.timeframe === timeframe)?.setup || null;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let local: Conversation[] = [];
      try { local = JSON.parse(localStorage.getItem('sparktools-trading-chats') || '[]'); } catch { local = []; }
      if (!cancelled && Array.isArray(local) && local.length) {
        setConversations(local);
        setActiveId(local[0].id);
      }
      try {
        const response = await fetch('/api/trading/conversations', { cache: 'no-store' });
        if (response.ok) {
          const data = await response.json();
          if (!cancelled && Array.isArray(data.conversations) && data.conversations.length) {
            setConversations(data.conversations);
            setActiveId(data.conversations[0].id);
          }
        }
      } catch { /* Browser-local history remains available. */ }
      if (!cancelled) setHistoryReady(true);
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!historyReady) return;
    localStorage.setItem('sparktools-trading-chats', JSON.stringify(conversations));
  }, [conversations, historyReady]);

  useEffect(() => {
    if (!historyReady || !symbol.trim()) return;
    const controller = new AbortController();
    setAutomaticAnalysis(null);
    setAutomaticAnalysisError('');
    setAutomaticAnalysisLoading(true);
    async function analyzeSelectedMarket() {
      try {
        const response = await fetch('/api/trading/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            market, symbol, timeframe,
            question: 'Analyze ONLY the newest verified candles for the currently selected ' + timeframe + ' timeframe. Give a clear BUY, SELL or WAIT decision for this timeframe. Explain the latest candle, trend, momentum, volume, confirmation, invalidation and risk. Never reuse an older timeframe analysis. If the evidence is mixed, candle data is stale, or confirmation is missing, choose WAIT. Do not invent prices or probabilities.',
            history: []
          }),
          cache: 'no-store',
          signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Automatic market analysis is unavailable.');
        if (!controller.signal.aborted) {
          setAutomaticAnalysis({
            id: crypto.randomUUID(), role: 'assistant',
            content: typeof data.answer === 'string' ? data.answer : 'Analysis returned no explanation.',
            createdAt: new Date().toISOString(), flow: data.flow,
            quote: data.quote || null, setup: data.setup || undefined, chartLine: Array.isArray(data.chartLine) ? data.chartLine : undefined, chartLevels: data.technical ? { latestClose: data.technical.lastCandle?.close, ema20: data.technical.ema20, ema50: data.technical.ema50, swingHigh: data.technical.recentSwingHigh, swingLow: data.technical.recentSwingLow, timeframe } : undefined
          });
          setAutomaticAnalysisError('');
        }
      } catch (error) {
        if (!controller.signal.aborted) setAutomaticAnalysisError(error instanceof Error ? error.message : 'Automatic market analysis failed.');
      } finally {
        if (!controller.signal.aborted) setAutomaticAnalysisLoading(false);
      }
    }
    void analyzeSelectedMarket();
    const refreshMs = timeframe === '1s' ? 30_000 : timeframe === '1m' ? 60_000 : timeframe === '3m' ? 180_000 : timeframe === '5m' ? 300_000 : 300_000;
    const timer = window.setInterval(() => { if (!controller.signal.aborted) void analyzeSelectedMarket(); }, refreshMs);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [historyReady, market, symbol, timeframe]);

  useEffect(() => {
    if (!historyReady || !symbol.trim()) return;
    const controller = new AbortController();
    setForecastResult(null);
    setForecastError('');
    setForecastLoading(true);
    const query = new URLSearchParams({ market, symbol: symbol.trim().toUpperCase(), timeframe });
    const loadForecast = () => fetch('/api/trading/forecast?' + query.toString(), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Predictive engine is unavailable.');
        return data as ForecastResult;
      })
      .then(data => { if (!controller.signal.aborted) setForecastResult(data); })
      .catch(error => { if (!controller.signal.aborted) setForecastError(error instanceof Error ? error.message : 'Forecast request failed.'); })
      .finally(() => { if (!controller.signal.aborted) setForecastLoading(false); });
    void loadForecast();
    // Refresh the future scenario often enough to follow the selected market,
    // while avoiding a heavy model request on every websocket candle tick.
    const refreshMs = timeframe === '1s' ? 15_000 : timeframe === '1m' ? 30_000 :
      timeframe === '3m' || timeframe === '5m' || timeframe === '15m' ? 60_000 :
      timeframe === '30m' || timeframe === '1h' ? 2 * 60 * 1000 : 5 * 60 * 1000;
    const timer = window.setInterval(() => { if (!controller.signal.aborted) void loadForecast(); }, refreshMs);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [historyReady, market, symbol, timeframe]);

  useEffect(() => {
    if (!historyReady || !symbol.trim()) return;
    const controller = new AbortController();
    setForecastPerformance(null);
    setPerformanceError('');
    const loadPerformance = async () => {
      try {
        const query = new URLSearchParams({ symbol: symbol.trim().toUpperCase(), timeframe });
        const response = await fetch('/api/trading/forecast/performance?' + query.toString(), { cache: 'no-store', signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Forecast performance is unavailable.');
        if (!controller.signal.aborted) setForecastPerformance(data as ForecastPerformance);
      } catch (error) {
        if (!controller.signal.aborted) setPerformanceError(error instanceof Error ? error.message : 'Could not load forecast performance.');
      }
    };
    void loadPerformance();
    const timer = window.setInterval(() => { if (!controller.signal.aborted) void loadPerformance(); }, timeframe === '1s' ? 30_000 : 60_000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [historyReady, symbol, timeframe]);

  useEffect(() => {
    if (historyReady && activeConversation) {
      const timer = window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 80);
      return () => window.clearTimeout(timer);
    }
  }, [messages.length, busy, historyReady, activeId]);

  const persistConversation = useCallback(async (conversation: Conversation) => {
    try {
      await fetch('/api/trading/conversations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(conversation), keepalive: true
      });
    } catch { /* Local history is the fallback when cloud sync is unavailable. */ }
  }, []);

  function updateConversation(conversation: Conversation) {
    setConversations(previous => [conversation, ...previous.filter(item => item.id !== conversation.id)].slice(0, 30));
    void persistConversation(conversation);
  }

  function newChat() {
    const conversation = makeConversation();
    setConversations(previous => [conversation, ...previous].slice(0, 30));
    setActiveId(conversation.id);
    setError('');
  }

  async function sendMessage(text = question) {
    const content = text.trim();
    if (!content || busy) return;
    const conversation = activeConversation || makeConversation();
    const userMessage: Message = { id: crypto.randomUUID(), role: 'user', content, createdAt: new Date().toISOString() };
    const priorMessages = conversation.messages.slice(-16);
    const updated: Conversation = {
      ...conversation,
      title: conversation.messages.length ? conversation.title : content.slice(0, 52),
      messages: [...conversation.messages, userMessage],
      updatedAt: new Date().toISOString()
    };
    setConversations(previous => [updated, ...previous.filter(item => item.id !== updated.id)]);
    void persistConversation(updated);
    setActiveId(updated.id);
    setQuestion('');
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/trading/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ market, symbol, timeframe, question: content, history: priorMessages.map(({ role, content: message }) => ({ role, content: message })) }),
        cache: 'no-store'
      });
      const responseBody = await response.text();
      let data: any;
      try { data = JSON.parse(responseBody); }
      catch {
        if (responseBody.trimStart().startsWith('<!DOCTYPE') || responseBody.trimStart().startsWith('<html')) {
          throw new Error(`AI API returned an HTML page (HTTP ${response.status}). Restart the Next.js dev server and confirm app/api/trading/analyze/route.ts exists.`);
        }
        throw new Error('AI API returned an invalid response. Please try again.');
      }
      if (!response.ok) throw new Error(data.error || 'Could not reach the AI analyst.');
      const assistantMessage: Message = {
        id: crypto.randomUUID(), role: 'assistant', content: data.answer,
        createdAt: new Date().toISOString(), flow: data.flow, quote: data.quote || null, setup: data.setup || undefined, chartLine: Array.isArray(data.chartLine) ? data.chartLine : undefined, chartLevels: data.technical ? { latestClose: data.technical.lastCandle?.close, ema20: data.technical.ema20, ema50: data.technical.ema50, swingHigh: data.technical.recentSwingHigh, swingLow: data.technical.recentSwingLow, timeframe } : undefined
      };
      const completed = { ...updated, messages: [...updated.messages, assistantMessage], updatedAt: new Date().toISOString() };
      updateConversation(completed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  async function deleteConversation(id: string) {
    setConversations(previous => previous.filter(item => item.id !== id));
    try { await fetch('/api/trading/conversations?id=' + encodeURIComponent(id), { method: 'DELETE' }); } catch {}
    if (activeId === id) {
      const next = conversations.find(item => item.id !== id);
      if (next) setActiveId(next.id);
      else { const fresh = makeConversation(); setConversations([fresh]); setActiveId(fresh.id); }
    }
  }

  const selectedMarket = marketOptions.find(item => item.id === market)!;

  return <main className="trading-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/future-trade-zones">Future Trade Zones</Link><Link href="/training">AI Training</Link><Link href="/paper-trading">Paper Trading</Link><Link href="/trading/accuracy">AI Accuracy</Link><Link href="/chat">AI chat</Link><Link href="/pricing">Plans</Link><ThemeToggle /></div></nav>
    <header className="trading-hero wrap">
      <p className="eyebrow">SPARKTOOLS AI · GLOBAL TRADING ANALYST</p>
      <h1>Your markets.<br/><span>One AI conversation.</span></h1>
      <p>Chat naturally with your analyst across crypto, global stocks, forex, commodities, indices and ETFs. Ask follow-up questions without losing the conversation.</p>
      <div className="trading-disclaimer">Educational analysis only — not a trade instruction. Quotes may be delayed. No broker connection or real-order execution. Trading can lose all invested capital; no signal or stop-loss guarantees a maximum loss. WAIT is a valid outcome.</div>
    </header>
    <section className="trading-chat-layout wrap">
      <aside className="trading-history panel-surface">
        <button className="trading-new-chat" onClick={newChat}>＋ New chat</button>
        <p className="eyebrow">YOUR CONVERSATIONS</p>
        <div className="trading-history-list">
          {conversations.map(item => <div className={'trading-history-row' + (item.id === activeId ? ' active' : '')} key={item.id}>
            <button onClick={() => { setActiveId(item.id); setError(''); }}>{item.title || 'New conversation'}<small>{item.messages.length} messages</small></button>
            <button className="trading-delete-chat" aria-label="Delete conversation" onClick={() => void deleteConversation(item.id)}>×</button>
          </div>)}
          {!conversations.length && <p className="trading-history-empty">Your new conversations will appear here.</p>}
        </div>
        <small className="trading-source-note">Signed-in users can sync chat history to their account when the cloud chat migration is enabled. Guest history stays in this browser.</small>
      </aside>
      <section className="trading-chat-main panel-surface">
        <div className="trading-chat-toolbar">
          <div><p className="eyebrow">LIVE MARKET CONTEXT</p><strong>Global market assistant</strong></div>
          <label>TIMEFRAME <select aria-label="Selected trading timeframe" value={timeframe} onChange={e => setTimeframe(e.target.value)}><option value="1s">1s</option><option value="1m">1m</option><option value="3m">3m</option><option value="5m">5m</option><option value="15m">15m</option><option value="30m">30m</option><option value="1h">1h</option><option value="2h">2h</option><option value="4h">4h</option><option value="6h">6h</option><option value="8h">8h</option><option value="12h">12h</option><option value="1d">1D</option><option value="3d">3D</option><option value="1w">1W</option><option value="1M">1M</option></select><small className="timeframe-alert-note">Telegram forecast alerts follow this selection.</small></label>
        </div>
        <div className="trading-asset-controls">
          <label>MARKET <select value={market} onChange={e => { const next = e.target.value as Market; setMarket(next); setSymbol(marketOptions.find(item => item.id === next)!.examples[0]); }} >{marketOptions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label>SYMBOL / TICKER <input value={symbol} onChange={e => setSymbol(e.target.value)} placeholder={selectedMarket.placeholder} maxLength={30}/></label>
          <div className="trading-symbol-examples">{selectedMarket.examples.map(item => <button key={item} onClick={() => setSymbol(item)}>{item}</button>)}</div>
        </div>
        <div className="trading-terminal-body">
          <section className="trading-live-chat">
            <div className="trading-live-chat-heading"><div><p className="eyebrow">LIVE AI CHAT</p><strong>Trading assistant</strong></div><span className={busy ? 'busy' : 'online'}>{busy ? 'Thinking' : '● Ready'}</span></div>
            <div className="trading-messages" aria-live="polite">
          <section className="trading-auto-analysis-panel" aria-live="polite">
            <div className="trading-auto-analysis-heading"><div><p className="eyebrow">✦ AUTOMATIC AI MARKET ANALYSIS</p><strong>{symbol.toUpperCase()} · {timeframe.toUpperCase()}</strong></div><span className={automaticAnalysisLoading ? 'loading' : automaticAnalysis?.setup?.bias || 'wait'}>{automaticAnalysisLoading ? 'ANALYZING' : automaticAnalysis?.setup?.bias ? automaticAnalysis.setup.bias.toUpperCase() : automaticAnalysisError ? 'UNAVAILABLE' : 'WAIT'}</span></div>
            {automaticAnalysisLoading && <p className="loading-status"><span className="loading-spinner" aria-hidden="true"/>Checking fresh candles, trend, momentum and risk conditions…</p>}
            {automaticAnalysisError && <p className="trading-auto-analysis-error">{automaticAnalysisError}</p>}
            {automaticAnalysis && <><pre>{automaticAnalysis.content}</pre>{automaticAnalysis.setup && <small>Entry: {automaticAnalysis.setup.entry === null ? '—' : automaticAnalysis.setup.entry} · Stop: {automaticAnalysis.setup.stopLoss === null ? '—' : automaticAnalysis.setup.stopLoss} · Target: {automaticAnalysis.setup.takeProfit === null ? '—' : automaticAnalysis.setup.takeProfit}</small>}</>}
          </section>

          {!messages.length && <div className="trading-chat-welcome"><span>✦</span><h2>What would you like to understand?</h2><p>Ask about a symbol, market move, trading setup or risk. The analyst checks an available public quote and keeps your previous messages in context.</p><div className="trading-prompt-grid">{starters.map(item => <button key={item} onClick={() => void sendMessage(item)}>{item}</button>)}</div></div>}
          {messages.map(message => <article className={'trading-message ' + message.role} key={message.id}>
            <div className="trading-message-avatar">{message.role === 'assistant' ? '✦' : 'You'}</div>
            <div className="trading-message-body">
              <div className="trading-message-meta">{message.role === 'assistant' ? 'SPARKTOOLS AI' : 'YOU'} <time>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>
              {message.quote && <div className="trading-quote-strip"><b>{message.quote.symbol}</b><strong>{message.quote.currency} {message.quote.price.toLocaleString(undefined, { maximumFractionDigits: 6 })}</strong><span className={message.quote.changePercent === undefined ? '' : message.quote.changePercent >= 0 ? 'positive' : 'negative'}>{message.quote.changePercent === undefined ? 'Change n/a' : (message.quote.changePercent > 0 ? '+' : '') + message.quote.changePercent.toFixed(2) + '%'}</span><small>Source: {message.quote.source} · {message.quote.asOf ? new Date(message.quote.asOf).toLocaleString() : 'time unavailable'}</small></div>}
              {message.flow?.length ? <section className="trading-flow" aria-label="Trading decision flow"><div className="trading-flow-heading"><div><p className="eyebrow">VISUAL DECISION MAP</p><h3>Analysis flow</h3></div><span>Context-based · not a signal</span></div><div className="trading-flow-steps">{message.flow.map((step, index) => <div className="trading-flow-item" key={step.stage + index}><div className={'trading-flow-node ' + step.signal}><span className="trading-flow-index">{index + 1}</span><b>{step.title}</b><small>{step.detail}</small><em>{step.signal}</em></div>{index < message.flow!.length - 1 && <span className="trading-flow-arrow">→</span>}</div>)}</div></section> : null}
              <div className="trading-chat-answer">{message.content}</div>
              {message.role === 'assistant' && <button className="trading-copy" onClick={() => void navigator.clipboard.writeText(message.content)}>Copy response</button>}
            </div>
          </article>)}
          {busy && <div className="trading-thinking loading-status" role="status"><span className="loading-spinner" aria-hidden="true"/>Checking market context and preparing a reply…</div>}
          <div ref={bottomRef}/>
        </div>
        {error && <p className="dashboard-error trading-chat-error" role="alert">{error}</p>}
        <form className="trading-composer" onSubmit={e => { e.preventDefault(); void sendMessage(); }}>
          <textarea value={question} onChange={e => setQuestion(e.target.value)} maxLength={5000} rows={3} placeholder={'Message your analyst about ' + symbol + '…'} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }} />
          <div><small>Enter to send · Shift + Enter for a new line · Never share broker passwords or API secrets.</small><button type="submit" disabled={busy || !question.trim() || !symbol.trim()}>{busy ? 'Thinking…' : 'Send message ↑'}</button></div>
        </form>
          </section>
          <div className="trading-chart-column">
            <section className="trading-forecast-desk panel-surface" aria-live="polite">
              <div className="trading-forecast-top">
                <div><p className="eyebrow">✦ PREDICTIVE MARKET INTELLIGENCE</p><h2>{symbol.toUpperCase()} · {timeframe.toUpperCase()}</h2><small>{forecastResult?.candle_source || 'Waiting for verified market feed'}{forecastResult?.candle_count ? ' · ' + forecastResult.candle_count + ' candles' : ''}</small></div>
                <span className={forecastLoading ? 'loading' : forecastResult?.status === 'READY' ? 'ready' : 'wait'}>{forecastLoading ? 'MODELING' : forecastResult?.status || (forecastError ? 'UNAVAILABLE' : 'WAIT')}</span>
              </div>
              {forecastLoading && <p className="trading-forecast-note loading-status"><span className="loading-spinner" aria-hidden="true"/>Evaluating historical OHLCV patterns and chronological validation…</p>}
              {forecastError && <p className="trading-auto-analysis-error">{forecastError}</p>}
              {forecastResult?.message && <p className="trading-forecast-note">{forecastResult.message}</p>}
              {forecastResult?.forecasts?.length ? <div className="trading-forecast-grid">
                {forecastResult.forecasts.map(item => {
                  const direction = getForecastDirection(item);
                  return <article key={item.horizon} className="trading-forecast-card">
                    <div><b>{item.horizon}</b><span className={'forecast-direction ' + direction.className}>{direction.arrow} {direction.label}</span></div>
                    {item.status === 'READY' && direction.changePct !== null ? <>
                      <strong>{direction.changePct > 0 ? '+' : ''}{direction.changePct.toFixed(3)}% expected change</strong>
                      <small>Current: {Number(item.reference_price).toLocaleString(undefined,{maximumFractionDigits:6})}</small>
                      <small>Predicted: {Number(item.predicted_mid).toLocaleString(undefined,{maximumFractionDigits:6})}</small>
                      <small>Range: {Number(item.lower).toLocaleString(undefined,{maximumFractionDigits:6})} – {Number(item.upper).toLocaleString(undefined,{maximumFractionDigits:6})}</small>
                      <small>Walk-forward samples: {item.validation_samples ?? '—'}</small>
                      <small>Directional hit rate: {typeof item.directional_hit_rate === 'number' ? (item.directional_hit_rate*100).toFixed(1)+'%' : 'Not established'}</small>
                    </> : <small>{item.message || 'No validated prediction is available for this horizon.'}</small>}
                  </article>;
                })}
              </div> : null}
              {forecastResult?.forecast_accuracy_note && <p className="trading-forecast-note">{forecastResult.forecast_accuracy_note}</p>}
              <section className="forecast-performance-panel" aria-live="polite">
                <div className="trading-forecast-top">
                  <div><p className="eyebrow">FORECAST PERFORMANCE LEDGER</p><h3>Measured results · {timeframe.toUpperCase()}</h3></div>
                  <span>{forecastPerformance ? forecastPerformance.evaluated + ' evaluated' : 'Collecting outcomes'}</span>
                </div>
                {performanceError && <p className="trading-forecast-note">{performanceError}</p>}
                {forecastPerformance && <>
                  <div className="forecast-performance-summary">
                    <div><b>{forecastPerformance.issued}</b><small>Forecasts issued</small></div>
                    <div><b>{forecastPerformance.evaluated}</b><small>Outcomes measured</small></div>
                    <div><b>{forecastPerformance.issued - forecastPerformance.evaluated}</b><small>Awaiting outcome</small></div>
                  </div>
                  {forecastPerformance.by_horizon.length > 0 ? <div className="forecast-performance-table">
                    <div className="forecast-performance-row heading"><span>Horizon</span><span>Evaluated</span><span>Direction hit rate</span><span>MAE</span></div>
                    {forecastPerformance.by_horizon.map(item => <div className="forecast-performance-row" key={item.horizon}>
                      <b>{item.horizon}</b><span>{item.evaluated}</span>
                      <span>{item.directional_accuracy === null ? '—' : (item.directional_accuracy * 100).toFixed(1) + '%'}</span>
                      <span>{item.mae_fraction === null ? '—' : (item.mae_fraction * 100).toFixed(3) + '%'}</span>
                    </div>)}
                  </div> : <p className="trading-forecast-note">No forecast outcomes have matured yet. The ledger will score predictions after their target candles arrive.</p>}
                  <p className="trading-forecast-note">{forecastPerformance.note}</p>
                </>}
              </section>

              <p className="trading-forecast-disclaimer">Statistical scenarios, not guaranteed outcomes. No calibrated probability is claimed. Forecasts are withheld when source or history is insufficient.</p>
            </section>

            <TradingCandlestickChart market={market} symbol={symbol} timeframe={timeframe} setup={automaticAnalysis?.setup || latestSetup} forecast={forecastResult} forecastLoading={forecastLoading} forecastError={forecastError} analysisLine={automaticAnalysis?.chartLine || activeConversation?.messages.slice().reverse().find(message => message.role === 'assistant' && message.chartLine)?.chartLine || []} analysisLevels={automaticAnalysis?.chartLevels || activeConversation?.messages.slice().reverse().find(message => message.role === 'assistant' && message.chartLevels)?.chartLevels || null} />
          </div>
        </div>
      </section>
    </section>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span>Verify quotes independently before making financial decisions.</span></footer>
  </main>;
}
