'use client';

import './manager.css';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';

type WorkItem = { id: string; role_key: string; title: string; status: string; assigned_agent: string; instructions: string; result?: string | null; evidence?: string[]; attempt: number };
type Task = { id: string; title: string; description: string; priority: string; status: string; current_stage: string; created_at: string; ai_manager_work_items: WorkItem[]; ai_manager_events?: { id: string; actor_role: string; event_type: string; message: string; created_at: string }[] };
const labels: Record<string,string> = { main_manager:'Main AI Manager', sub_manager:'Sub-Manager', implementation:'Implementation', testing:'Testing · Playwright / Postman', review:'Independent Review', feedback_fix:'Feedback & Fix', verification:'Final Verification' };
const statusLabel: Record<string,string> = { queued:'Queued', in_progress:'In progress', passed:'Passed', changes_requested:'Changes requested', blocked:'Blocked', skipped:'Skipped' };

export default function ManagerPage() {
  const [tasks,setTasks] = useState<Task[]>([]);
  const [title,setTitle] = useState('');
  const [description,setDescription] = useState('');
  const [priority,setPriority] = useState('normal');
  const [criteria,setCriteria] = useState('');
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [expanded,setExpanded] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/manager/tasks',{cache:'no-store'});
      const data = await response.json();
      if (response.status === 401) { window.location.href='/account'; return; }
      if (!response.ok) throw new Error(data.error || 'Could not load tasks.');
      setTasks(data.tasks || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load tasks.'); }
    finally { setLoading(false); }
  },[]);
  useEffect(() => { void load(); },[load]);

  async function createTask(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/manager/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,description,priority,acceptance_criteria:criteria.split('\n').map(v=>v.trim()).filter(Boolean)})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Task creation failed.');
      setTitle(''); setDescription(''); setCriteria(''); setPriority('normal');
      setNotice('Task received. The Main Manager workflow and specialist work queue have been created.');
      await load();
      setExpanded(data.task.id);
    } catch(e) { setError(e instanceof Error ? e.message : 'Task creation failed.'); }
    finally { setSaving(false); }
  }

  if (loading) return <main className="manager-shell"><p>Loading AI Manager…</p></main>;
  return <main className="manager-shell">
    <nav className="manager-nav"><Link href="/" className="manager-brand">✦ AI_HUB</Link><div><Link href="/dashboard">Dashboard</Link><Link href="/trading">Trading</Link><Link href="/training">Training</Link></div></nav>
    <header className="manager-hero"><p className="manager-eyebrow">AUTONOMOUS WORK MANAGEMENT</p><h1>AI Manager <span>Command Center</span></h1><p>Assign a task once. Track delegation, implementation, QA, independent review, feedback and final verification in one place.</p></header>
    <section className="manager-panel">
      <div className="manager-section-head"><div><h2>Assign a new task</h2><p>The Main Manager receives your request and creates the specialist workflow.</p></div><span className="manager-owner">PROJECT OWNER</span></div>
      <form onSubmit={createTask} className="manager-form">
        <label>Task title<input value={title} onChange={e=>setTitle(e.target.value)} minLength={3} maxLength={160} required placeholder="e.g. Build the AI multi-agent task manager"/></label>
        <label>Task details<textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={12000} rows={4} placeholder="Describe the outcome, constraints and existing behavior to preserve."/></label>
        <div className="manager-form-row"><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Acceptance criteria <small>(one per line)</small><textarea value={criteria} onChange={e=>setCriteria(e.target.value)} rows={3} placeholder={'Feature works as requested\nTests pass\nNo existing feature regresses'}/></label></div>
        <button disabled={saving}>{saving?'Assigning task…':'Assign to Main AI Manager →'}</button>
      </form>
      {error&&<p className="manager-error" role="alert">{error}</p>}{notice&&<p className="manager-notice" role="status">{notice}</p>}
    </section>
    <section className="manager-panel"><div className="manager-section-head"><div><h2>Task queue</h2><p>{tasks.length} task{tasks.length===1?'':'s'} · newest first</p></div><button className="manager-refresh" onClick={()=>void load()}>Refresh</button></div>
      {tasks.length===0?<div className="manager-empty">No tasks yet. Assign your first task above.</div>:<div className="manager-task-list">{tasks.map(task=><article className="manager-task" key={task.id}>
        <button className="manager-task-head" onClick={()=>setExpanded(expanded===task.id?'':task.id)} aria-expanded={expanded===task.id}><span><b>{task.title}</b><small>{new Date(task.created_at).toLocaleString()} · {task.priority} priority</small></span><span className={'manager-status '+task.status}>{task.status.replace('_',' ')}</span></button>
        {expanded===task.id&&<div className="manager-task-body"><p>{task.description||'No additional description.'}</p><div className="manager-progress">{task.ai_manager_work_items.map(item=><div className="manager-work" key={item.id}><span className="manager-dot"/><div><b>{labels[item.role_key]||item.title}</b><small>{item.assigned_agent} · {statusLabel[item.status]||item.status} · attempt {item.attempt}</small><p>{item.instructions}</p>{item.result&&<pre>{item.result}</pre>}{item.evidence?.length? <small>Evidence: {item.evidence.join(' · ')}</small>:null}</div></div>)}</div>
        {task.ai_manager_events?.length?<div className="manager-events"><h3>Audit history</h3>{[...task.ai_manager_events].sort((a,b)=>a.created_at.localeCompare(b.created_at)).map(event=><p key={event.id}><b>{event.actor_role}</b> · {event.event_type}: {event.message}<small>{new Date(event.created_at).toLocaleString()}</small></p>)}</div>:null}
        </div>}
      </article>)}</div>}
    </section>
    <section className="manager-note"><b>Execution and safety</b><p>This command center records task ownership, role assignments, progress, evidence and review history. It does not pretend that an LLM worker, Playwright run, Postman collection or code change has executed merely because a work item exists. Agent execution and test-runner integrations must be connected before tasks can be autonomously carried through to completion. Production deployment and financial actions always require separate owner approval.</p></section>
  </main>;
}
