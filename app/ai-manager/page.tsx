'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

type Event = { id:number; actor_id:string; event_type:string; from_status:string|null; to_status:string|null; message:string; evidence:Record<string,unknown>; created_at:string };
type Task = { id:string; title:string; description:string; acceptance_criteria:string[]; status:string; stage:string; retry_count:number; created_at:string; final_report:string|null; events:Event[] };
const stages = ['PLANNED','IMPLEMENTING','TESTING','REVIEWING','FIXING','VERIFYING','COMPLETED','BLOCKED'];
const agents = [
  ['Main AI Manager','Owns the task, delegates and independently verifies.'],
  ['Sub-Manager','Breaks work into assignments and coordinates staff.'],
  ['Implementation Staff','Implements the feature and records changed files/commit.'],
  ['Testing Staff','Runs Playwright frontend and Postman backend tests.'],
  ['Review Staff','Independently reviews code, security and requirements.'],
  ['Feedback Staff','Creates actionable defect feedback.'],
  ['Fix Staff','Fixes defects and submits work for retesting.'],
];

export default function AIManagerPage() {
  const [tasks,setTasks] = useState<Task[]>([]);
  const [title,setTitle] = useState('');
  const [description,setDescription] = useState('');
  const [criteria,setCriteria] = useState('Feature works as requested\nExisting functionality is preserved\nPlaywright and Postman checks pass');
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/orchestration',{cache:'no-store'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load AI Manager tasks.');
      setTasks(data.tasks || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'AI Manager unavailable.'); }
  },[]);
  useEffect(()=>{ void load(); },[load]);

  async function createTask(event:FormEvent) {
    event.preventDefault(); setLoading(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/orchestration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        title,description,acceptance_criteria:criteria.split('\n').map(x=>x.trim()).filter(Boolean)
      })});
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.error || 'Could not assign task.');
      setTitle(''); setDescription(''); setNotice('Task received by Main AI Manager and delegated to the Sub-Manager.');
      await load();
    } catch(e) { setError(e instanceof Error ? e.message : 'Task assignment failed.'); }
    finally { setLoading(false); }
  }

  return <main className="manager-page">
    <nav className="nav wrap manager-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="manager-links"><Link href="/trading">Trading</Link><Link href="/training">Training</Link><Link href="/dashboard">Workspace</Link></div></nav>
    <section className="wrap manager-shell">
      <p className="eyebrow">AI_HUB · AUTONOMOUS WORK MANAGEMENT</p>
      <h1>AI Manager Center</h1>
      <p className="manager-intro">Assign a feature once. The workflow routes it through the Main Manager, Sub-Manager, implementation, Playwright + Postman testing, independent review, feedback, fixes and final verification.</p>
      <div className="manager-agent-grid">{agents.map(([name,role])=><article key={name}><b>{name}</b><small>{role}</small></article>)}</div>
      <form className="manager-create" onSubmit={createTask}>
        <h2>Assign a new task</h2>
        <label>Task title<input value={title} onChange={e=>setTitle(e.target.value)} minLength={3} maxLength={160} required placeholder="e.g. Add AI portfolio risk dashboard"/></label>
        <label>What should be implemented?<textarea value={description} onChange={e=>setDescription(e.target.value)} minLength={5} maxLength={8000} required rows={4} placeholder="Describe the feature and existing behavior to preserve."/></label>
        <label>Acceptance criteria (one per line)<textarea value={criteria} onChange={e=>setCriteria(e.target.value)} rows={3} required/></label>
        <button disabled={loading}>{loading?'Assigning…':'Assign to Main AI Manager'}</button>
      </form>
      {error && <p className="manager-error" role="alert">{error}</p>}
      {notice && <p className="manager-notice" role="status">{notice}</p>}
      <section className="manager-task-section">
        <div className="manager-section-head"><h2>Task board</h2><button type="button" onClick={()=>void load()}>Refresh</button></div>
        {!tasks.length ? <p className="manager-muted">No tasks assigned yet.</p> : tasks.map(task=><article className="manager-task" key={task.id}>
          <div className="manager-task-head"><div><h3>{task.title}</h3><small>{task.id} · {new Date(task.created_at).toLocaleString()}</small></div><span className={'manager-status '+task.status.toLowerCase()}>{task.status}</span></div>
          <p>{task.description}</p>
          <div className="manager-progress">{stages.map((stage,index)=><span key={stage} className={stages.indexOf(task.status)>=index?'done':''}>{stage.replace('_',' ')}</span>)}</div>
          <small className="manager-muted">Correction cycles: {task.retry_count}</small>
          <details><summary>View assignments, review history and evidence ({task.events.length})</summary>
            <ol className="manager-events">{task.events.map(event=><li key={event.id}><b>{event.actor_id} · {event.event_type}</b><small>{new Date(event.created_at).toLocaleString()} · {event.from_status || 'NEW'} → {event.to_status || '—'}</small><p>{event.message}</p><pre>{JSON.stringify(event.evidence,null,2)}</pre></li>)}</ol>
          </details>
          {task.final_report && <p className="manager-notice">Final Manager report: {task.final_report}</p>}
        </article>)}
      </section>
      <p className="manager-disclaimer">Workflow records and evidence are persistent. Agent role assignments are currently workflow identities: actual code execution, browser/API tests and independent reviews must be performed by connected workers or CI and then recorded. The dashboard does not fabricate autonomous work or passing test results.</p>
    </section>
  </main>;
}
