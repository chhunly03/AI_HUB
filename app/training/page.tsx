'use client';

import Link from 'next/link';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';

type MetricSet = { accuracy:number; balanced_accuracy:number; macro_f1:number; macro_precision:number; macro_recall:number; multiclass_brier_score?:number; majority_class_baseline:number; balanced_accuracy_baseline?:number };
type TrainModel = { horizon:string; status:string; model_id?:string; training_samples?:number; test_samples?:number; metrics?:MetricSet; backtest?:{trades:number;win_rate:number|null;total_return_pct:number;max_drawdown_pct:number;fee_bps_per_side:number;slippage_bps_per_side:number;round_trip_cost_bps:number;note:string}; required_candles?:number };
type TrainingResult = { status:string; symbol:string; timeframe:string; candles_used:number; candle_source?:string; data_source?:string; split:string; models:TrainModel[]; note:string };
type RegistryModel = { model_id:string;symbol:string;timeframe:string;horizon:string;created_at:string;status:string;metrics:MetricSet;backtest:NonNullable<TrainModel['backtest']>;approval_eligible?:boolean;approval_reasons?:string[] };
type SchedulerStatus = { enabled:boolean; running:boolean; last_run?:string|null; last_error?:string|null; last_results?:Array<{symbol:string;timeframe:string;status:string;candidate_count?:number;data_source?:string;error?:string}> };

export default function TrainingPage() {
  const [symbol,setSymbol] = useState('BTCUSDT');
  const [timeframe,setTimeframe] = useState('1h');
  const [busy,setBusy] = useState(false);
  const [approving,setApproving] = useState('');
  const [error,setError] = useState('');
  const [result,setResult] = useState<TrainingResult|null>(null);
  const [models,setModels] = useState<RegistryModel[]>([]);
  const [scheduler,setScheduler] = useState<SchedulerStatus|null>(null);
  const [notice,setNotice] = useState('');

  const loadModels = useCallback(async () => {
    try {
      const response = await fetch('/api/trading/training',{cache:'no-store'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load model registry.');
      setModels(Array.isArray(data.models) ? data.models : []);
      setScheduler(data.scheduler || null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Model registry unavailable.'); }
  },[]);

  useEffect(()=>{ void loadModels(); },[loadModels]);

  async function startTraining(e:FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('Loading up to 1,000 historical candles and training candidate models…'); setResult(null);
    try {
      const response = await fetch('/api/trading/training',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({symbol,timeframe})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Training request failed.');
      setResult(data); setNotice('Training finished. Candidates are saved but none was activated automatically.');
      await loadModels();
    } catch(e) { setError(e instanceof Error ? e.message : 'Training failed.'); setNotice(''); }
    finally { setBusy(false); }
  }

  async function approve(model_id:string) {
    setApproving(model_id); setError(''); setNotice('');
    try {
      const response = await fetch('/api/trading/training',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'approve',model_id})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.error || 'Candidate did not pass approval.');
      setNotice(model_id + ' is now the active model for its symbol, timeframe and horizon.');
      await loadModels();
    } catch(e) { setError(e instanceof Error ? e.message : 'Approval failed.'); }
    finally { setApproving(''); }
  }

  const pct=(value:number|undefined|null)=>typeof value==='number'?(value*100).toFixed(1)+'%':'—';
  return <main className="training-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/trading">Trading analyst</Link><Link href="/future-trade-zones">Future Trade Zones</Link><Link href="/paper-trading">Paper Trading</Link><Link href="/ai-manager">AI Manager</Link><Link href="/dashboard">Workspace</Link></div></nav>
    <section className="wrap training-shell">
      <p className="eyebrow">AI_HUB · MODEL DEVELOPMENT</p>
      <h1>AI Training Center</h1>
      <p className="training-intro">Train crypto models on historical OHLCV data, evaluate them on a chronological holdout, and manage candidate versions. Training uses historical OHLCV only, does not execute trades, and does not guarantee future accuracy.</p>
      <section className="training-registry panel-surface">
        <div className="training-section-heading"><div><p className="eyebrow">MODEL OPERATIONS</p><h2>Training overview</h2></div><span className="training-status active">HISTORICAL MODE</span></div>
        <div className="training-summary">
          <div><b>{models.filter(model=>model.status==='ACTIVE').length}</b><small>Approved active models</small></div>
          <div><b>{models.filter(model=>model.status==='CANDIDATE').length}</b><small>Candidate versions</small></div>
          <div><b>{models.filter(model=>model.status==='CANDIDATE' && model.approval_eligible).length}</b><small>Eligible for review</small></div>
        </div>
        <p className="training-footnote">Approved crypto direction models are queried by the trading analyst. The analyst only uses a compatible active model; missing models, low-confidence outputs or disagreement produce WAIT. Approval never enables automatic trading.</p>
      </section>
      <section className="training-registry panel-surface">
        <div className="training-section-heading"><div><p className="eyebrow">CONTINUOUS LEARNING</p><h2>Scheduled retraining</h2></div><span className={'training-status '+(scheduler?.enabled?'active':'candidate')}>{scheduler?.enabled?'ENABLED':'DISABLED'}</span></div>
        <p className="training-footnote">{scheduler?.running ? 'Scheduler is running. It downloads genuine historical OHLCV using the configured exchange-provider failover and evaluates new candidate versions.' : 'Scheduler is not currently running. In Docker Compose it is enabled by default; set TRAINING_AUTO_ENABLED=true to enable it.'}</p>
        <div className="training-summary"><div><b>{scheduler?.last_run ? new Date(scheduler.last_run).toLocaleString() : '—'}</b><small>Last training cycle</small></div><div><b>{scheduler?.last_results?.length ?? 0}</b><small>Targets in last cycle</small></div><div><b>{scheduler?.last_results?.reduce((n,x)=>n+(x.candidate_count||0),0) ?? 0}</b><small>New candidates</small></div></div>
        {scheduler?.last_error && <p className="training-error" role="status">{scheduler.last_error}</p>}
        {scheduler?.last_results?.map(item=><p className="training-footnote" key={item.symbol+'-'+item.timeframe}>{item.symbol} · {item.timeframe}: {item.status}{item.data_source ? ' · Source: '+item.data_source : ''}{item.error ? ' — '+item.error : ''}</p>)}
      </section>
      <form className="training-control panel-surface" onSubmit={startTraining}>
        <label>CRYPTO SYMBOL<input value={symbol} onChange={e=>setSymbol(e.target.value.toUpperCase())} maxLength={30} required placeholder="BTCUSDT"/></label>
        <label>TIMEFRAME<select value={timeframe} onChange={e=>setTimeframe(e.target.value)}>{['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d'].map(x=><option key={x} value={x}>{x}</option>)}</select></label>
        <button type="submit" disabled={busy || !symbol.trim()}>{busy?'Training models…':'Start historical training'}</button>
      </form>
      {notice && <p className="training-notice" role="status">{notice}</p>}
      {error && <p className="training-error" role="alert">{error}</p>}
      {result && <>
        <section className="training-results panel-surface">
          <div className="training-section-heading"><div><p className="eyebrow">TRAINING RUN</p><h2>{result.symbol} · {result.timeframe}</h2></div><span>{result.status}</span></div>
          <div className="training-summary"><div><b>{result.candles_used}</b><small>Historical candles</small></div><div><b>{result.models.filter(x=>x.model_id).length}</b><small>Candidate models</small></div><div><b>{result.data_source || result.candle_source || 'Unknown'}</b><small>Data source</small></div></div>
          <p className="training-footnote">Split: {result.split}. The validation period is later in time than the training period; labels overlapping the test period are purged.</p>
          <div className="training-horizon-list">{result.models.map(item=><article className="training-horizon" key={item.horizon}>
            <div className="training-section-heading"><h3>{item.horizon} horizon</h3><span>{item.status}</span></div>
            {item.metrics && <><div className="training-metrics">
              <div><small>Accuracy</small><b>{pct(item.metrics.accuracy)}</b></div>
              <div><small>Balanced accuracy</small><b>{pct(item.metrics.balanced_accuracy)}</b></div>
              <div><small>Macro F1</small><b>{pct(item.metrics.macro_f1)}</b></div>
              <div><small>Majority baseline</small><b>{pct(item.metrics.majority_class_baseline)}</b></div>
              <div><small>Balanced baseline</small><b>{pct((item.metrics as MetricSet & {balanced_accuracy_baseline?:number}).balanced_accuracy_baseline)}</b></div>
              <div><small>Multiclass Brier</small><b>{typeof item.metrics.multiclass_brier_score === 'number' ? item.metrics.multiclass_brier_score.toFixed(3) : '—'}</b></div>
            </div>
            <div className="training-metrics">
              <div><small>Backtest return</small><b>{item.backtest?.total_return_pct.toFixed(2)}%</b></div>
              <div><small>Max drawdown</small><b>{item.backtest?.max_drawdown_pct.toFixed(2)}%</b></div>
              <div><small>Trades</small><b>{item.backtest?.trades}</b></div>
              <div><small>Win rate</small><b>{pct(item.backtest?.win_rate)}</b></div>
            </div>
            <small className="training-footnote">Train samples: {item.training_samples} · Test samples: {item.test_samples} · Candidate ID: {item.model_id}</small>
            </>}
            {!item.metrics && <p className="training-footnote">More historical candles are required for this horizon.</p>}
          </article>)}</div>
          <p className="training-footnote">{result.note}</p>
        </section>
      </>}
      <section className="training-registry panel-surface">
        <div className="training-section-heading"><div><p className="eyebrow">MODEL REGISTRY</p><h2>Saved model versions</h2></div><button type="button" onClick={()=>void loadModels()}>Refresh</button></div>
        {!models.length ? <p className="training-footnote">No trained models are registered yet. Start a training run to create candidates.</p> :
          <div className="training-model-list">{[...models].reverse().map(model=><article className="training-model-row" key={model.model_id}>
            <div><b>{model.symbol} · {model.timeframe} · {model.horizon}</b><small>{new Date(model.created_at).toLocaleString()} · Balanced accuracy {pct(model.metrics.balanced_accuracy)} · F1 {pct(model.metrics.macro_f1)}</small><small className="training-model-id">{model.model_id}</small></div>
            <span className={'training-status '+model.status.toLowerCase()}>{model.status}</span>
            {model.status==='CANDIDATE' && (model.approval_eligible ? <button type="button" disabled={!!approving} onClick={()=>void approve(model.model_id)}>{approving===model.model_id?'Approving…':'Approve model'}</button> : <small className="training-footnote">{model.approval_reasons?.join('; ') || 'Not eligible for approval'}</small>)}
          </article>)}</div>}
      </section>
      <p className="training-disclaimer">Research and paper-backtest tooling only. Historical metrics can overfit and do not predict future returns. Backtest estimates two-sided fees and slippage but omits funding, spread variation, market impact, latency and partial fills. Approval makes a compatible classifier available to the crypto analyst as one additional confirmation layer; no model output guarantees a profitable trade.</p>
    </section>
  </main>;
}
