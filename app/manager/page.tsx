```tsx
'use client';

import './manager.css';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';

type WorkItem = {
  id: string;
  role_key: string;
  title: string;
  status: string;
  assigned_agent: string;
  instructions: string;
  result?: string | null;
  evidence?: string[];
  attempt: number;
};

type Task = {
  id: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  current_stage: string;
  created_at: string;
  final_report?: string | null;
  acceptance_criteria?: string[];
  ai_manager_work_items: WorkItem[];
  ai_manager_events?: {
    id: string;
    actor_role: string;
    event_type: string;
    message: string;
    created_at: string;
  }[];
};

type ApiTestResult = {
  name: string;
  expected: number;
  actual: number;
  passed: boolean;
  detail: string;
};

const labels: Record<string, string> = {
  main_manager: 'Main AI Manager',
  sub_manager: 'Sub-Manager',
  implementation: 'Implementation',
  testing: 'Testing · Playwright / Postman',
  review: 'Independent Review',
  feedback_fix: 'Feedback & Fix',
  verification: 'Final Verification',
};

const statusLabel: Record<string, string> = {
  queued: 'Waiting',
  in_progress: 'Working now',
  passed: 'Completed',
  changes_requested: 'Needs changes',
  blocked: 'Blocked',
  skipped: 'Skipped',
};

const stageLabel: Record<string, string> = {
  intake: 'Task received',
  planning: 'Planning',
  execution: 'Agents working',
  independent_review: 'Independent review',
  feedback_and_fix: 'Fixing feedback',
  complete: 'Completed',
  blocked: 'Blocked',
};

function evidenceGroups(items: WorkItem[]) {
  const all = items.flatMap((item) =>
    (item.evidence || []).map((value) => ({
      role: labels[item.role_key] || item.title,
      value: value.trim(),
    }))
  );

  const match = (prefix: string) =>
    all
      .filter((entry) => entry.value.toLowerCase().startsWith(`${prefix}:`))
      .map((entry) => ({
        ...entry,
        value: entry.value.slice(prefix.length + 1).trim(),
      }))
      .filter((entry) => entry.value);

  return {
    files: [...match('file'), ...match('changed-file')],
    commits: match('commit'),
    pullRequests: [...match('pr'), ...match('pull-request')],
    tests: [...match('playwright'), ...match('postman'), ...match('test'), ...match('build')],
  };
}

function githubFileUrl(path: string) {
  return `https://github.com/chhunly03/AI_HUB/blob/main/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function taskProgress(task: Task) {
  const items = task.ai_manager_work_items || [];
  const done = items.filter((item) => ['passed', 'skipped'].includes(item.status)).length;
  const active = items.find((item) => item.status === 'in_progress');
  const blocked = items.find((item) => item.status === 'blocked');
  return {
    done,
    total: items.length,
    percent: items.length ? Math.round((done / items.length) * 100) : 0,
    active,
    blocked,
  };
}

export default function ManagerPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('normal');
  const [criteria, setCriteria] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState('');
  const [apiResults, setApiResults] = useState<ApiTestResult[]>([]);
  const [apiTesting, setApiTesting] = useState(false);
  const [executingTask, setExecutingTask] = useState('');
  const [deletingTask, setDeletingTask] = useState('');

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch('/api/manager/tasks', { cache: 'no-store' });
      const data = await response.json();
      if (response.status === 401) {
        window.location.href = '/account';
        return;
      }
      if (!response.ok) throw new Error(data.error || 'Could not load tasks.');
      setTasks(data.tasks || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load tasks.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function removeTask(taskId: string, taskTitle: string) {
    if (!window.confirm(`Remove task "${taskTitle}"? This permanently deletes its workflow, results and audit history.`)) {
      return;
    }
    setDeletingTask(taskId);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/manager/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not remove task.');
      setTasks((current) => current.filter((task) => task.id !== taskId));
      if (expanded === taskId) setExpanded('');
      setNotice('Task and its workflow history were removed.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove task.');
    } finally {
      setDeletingTask('');
    }
  }

  async function runNextAgent(taskId: string) {
    setExecutingTask(taskId);
    setError('');
    setNotice('');
    try {
      for (let step = 0; step < 7; step += 1) {
        const response = await fetch(`/api/manager/tasks/${encodeURIComponent(taskId)}/execute`, { method: 'POST' });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Agent execution failed.');
        await load();
        if (data.blocked) {
          setNotice(data.message || 'Agent workflow is blocked pending a required integration.');
          break;
        }
        if (step === 6) setNotice('Available AI planning stages have finished.');
      }
      setExpanded(taskId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Agent execution failed.');
      await load();
    } finally {
      setExecutingTask('');
    }
  }

  async function runApiTests() {
    setApiTesting(true);
    setApiResults([]);
    const results: ApiTestResult[] = [];
    const record = (name: string, expected: number, actual: number, detail: string) =>
      results.push({ name, expected, actual, passed: expected === actual, detail });

    try {
      const listResponse = await fetch('/api/manager/tasks', { cache: 'no-store' });
      const listData = await listResponse.json().catch(() => ({}));
      record(
        'GET task list',
        200,
        listResponse.status,
        Array.isArray(listData.tasks) ? `${listData.tasks.length} task(s) returned` : listData.error || 'Response received'
      );

      const invalidResponse = await fetch('/api/manager/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'x', description: 'invalid test' }),
      });
      const invalidData = await invalidResponse.json().catch(() => ({}));
      record('POST invalid task', 400, invalidResponse.status, invalidData.error || 'Validation response received');

      const createResponse = await fetch('/api/manager/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `API smoke test ${new Date().toISOString()}`,
          description: 'Temporary task created by the Manager API test panel.',
          priority: 'low',
          acceptance_criteria: ['API endpoint responds correctly'],
        }),
      });
      const createData = await createResponse.json().catch(() => ({}));
      record(
        'POST valid task',
        201,
        createResponse.status,
        createData.task?.id ? `Created test task ${createData.task.id}` : createData.error || 'Response received'
      );

      if (createResponse.status === 201 && createData.task?.id) {
        const detailResponse = await fetch(`/api/manager/tasks/${encodeURIComponent(createData.task.id)}`, {
          cache: 'no-store',
        });
        const detailData = await detailResponse.json().catch(() => ({}));
        record('GET own task', 200, detailResponse.status, detailData.task?.id || detailData.error || 'Response received');
      } else {
        record('GET own task', 200, 0, 'Skipped because valid task creation did not succeed');
      }

      const missingResponse = await fetch('/api/manager/tasks/00000000-0000-4000-8000-000000000000', {
        cache: 'no-store',
      });
      const missingData = await missingResponse.json().catch(() => ({}));
      record('GET inaccessible task', 404, missingResponse.status, missingData.error || 'Response received');
    } catch (e) {
      results.push({
        name: 'API test runner',
        expected: 200,
        actual: 0,
        passed: false,
        detail: e instanceof Error ? e.message : 'Network error',
      });
    } finally {
      setApiResults(results);
      setApiTesting(false);
      await load();
    }
  }

  async function createTask(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/manager/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          priority,
          acceptance_criteria: criteria
            .split('\n')
            .map((v) => v.trim())
            .filter(Boolean),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Task creation failed.');
      setTitle('');
      setDescription('');
      setCriteria('');
      setPriority('normal');
      setNotice('Task received. Starting the Main AI Manager with Gemini…');
      await load();
      setExpanded(data.task.id);
      await runNextAgent(data.task.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Task creation failed.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="manager-shell manager-loading-shell" aria-label="Loading AI Manager">
        <div className="manager-skeleton manager-skeleton-nav" />
        <div className="manager-skeleton manager-skeleton-eyebrow" />
        <div className="manager-skeleton manager-skeleton-title" />
        <div className="manager-skeleton manager-skeleton-copy" />
        <section className="manager-panel">
          <div className="manager-skeleton manager-skeleton-heading" />
          <div className="manager-skeleton manager-skeleton-field" />
          <div className="manager-skeleton manager-skeleton-field manager-skeleton-tall" />
          <div className="manager-skeleton manager-skeleton-button" />
        </section>
        <section className="manager-panel">
          <div className="manager-skeleton manager-skeleton-heading" />
          <div className="manager-skeleton manager-skeleton-row" />
          <div className="manager-skeleton manager-skeleton-row" />
          <div className="manager-skeleton manager-skeleton-row" />
        </section>
        <section className="manager-panel">
          <div className="manager-skeleton manager-skeleton-heading" />
          <div className="manager-skeleton manager-skeleton-task" />
          <div className="manager-skeleton manager-skeleton-task" />
          <div className="manager-skeleton manager-skeleton-task" />
        </section>
      </main>
    );
  }

  return (
    <main className="manager-shell">
      <nav className="manager-nav">
        <Link href="/" className="manager-brand">
          ✦ AI_HUB
        </Link>
        <div>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/trading">Trading</Link>
          <Link href="/training">Training</Link>
        </div>
      </nav>

      <header className="manager-hero">
        <p className="manager-eyebrow">AUTONOMOUS WORK MANAGEMENT</p>
        <h1>
          AI Manager <span>Command Center</span>
        </h1>
        <p>
          Assign a task once. Track delegation, implementation, QA, independent review, feedback and final verification in
          one place.
        </p>
      </header>

      <section className="manager-panel">
        <div className="manager-section-head">
          <div>
            <h2>Assign a new task</h2>
            <p>The Main Manager receives your request and creates the specialist workflow.</p>
          </div>
          <span className="manager-owner">PROJECT OWNER</span>
        </div>
        <form onSubmit={createTask} className="manager-form">
          <label>
            Task title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              minLength={3}
              maxLength={160}
              required
              placeholder="e.g. Build the AI multi-agent task manager"
            />
          </label>
          <label>
            Task details
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={12000}
              rows={4}
              placeholder="Describe the outcome, constraints and existing behavior to preserve."
            />
          </label>
          <div className="manager-form-row">
            <label>
              Priority
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
            <label>
              Acceptance criteria <small>(one per line)</small>
              <textarea
                value={criteria}
                onChange={(e) => setCriteria(e.target.value)}
                rows={3}
                placeholder={'Feature works as requested\nTests pass\nNo existing feature regresses'}
              />
            </label>
          </div>
          <button disabled={saving}>
            {saving ? (
              <span className="manager-button-loading">
                <i />
                Assigning task…
              </span>
            ) : (
              'Assign to Main AI Manager →'
            )}
          </button>
        </form>
        {error && (
          <p className="manager-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="manager-notice" role="status">
            {notice}
          </p>
        )}
      </section>

      <section className="manager-panel">
        <div className="manager-section-head">
          <div>
            <h2>API endpoint tests</h2>
            <p>Run authenticated smoke tests against the five Manager endpoints listed below.</p>
          </div>
          <button className="manager-refresh" onClick={() => void runApiTests()} disabled={apiTesting}>
            {apiTesting ? (
              <span className="manager-button-loading">
                <i />
                Running tests…
              </span>
            ) : (
              'Run all tests'
            )}
          </button>
        </div>
        <div className="manager-api-grid">
          {[
            ['GET', '/api/manager/tasks', '200 · list your tasks'],
            ['POST', '/api/manager/tasks', '201 · create a valid task'],
            ['POST', '/api/manager/tasks', '400 · reject an invalid task'],
            ['GET', '/api/manager/tasks/{taskId}', '200 · read your own task'],
            ['GET', '/api/manager/tasks/{taskId}', '404 · reject an inaccessible task'],
          ].map(([method, path, expected]) => (
            <div className="manager-api-row" key={method + path + expected}>
              <span className={method === 'POST' ? 'manager-method post' : 'manager-method'}>{method}</span>
              <code>{path}</code>
              <small>{expected}</small>
            </div>
          ))}
        </div>
        <p className="manager-api-hint">
          The valid-task test creates a clearly named, low-priority smoke-test task in your queue. The inaccessible-task test
          uses a non-existent ID. Sign in before running tests.
        </p>
        {apiResults.length > 0 && (
          <div className="manager-api-results" aria-live="polite">
            <div className="manager-api-result-head">
              <b>Test results</b>
              <span>
                {apiResults.filter((r) => r.passed).length}/{apiResults.length} passed
              </span>
            </div>
            {apiResults.map((result) => (
              <div className="manager-api-result" key={result.name}>
                <span className={result.passed ? 'api-pass' : 'api-fail'}>{result.passed ? 'PASS' : 'FAIL'}</span>
                <div>
                  <b>{result.name}</b>
                  <small>
                    Expected HTTP {result.expected} · Received {result.actual || 'No response'}
                  </small>
                  <p>{result.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="manager-panel">
        <div className="manager-section-head">
          <div>
            <h2>Agent workspace</h2>
            <p>See who is responsible, what is happening now and what still needs attention.</p>
          </div>
          <button className="manager-refresh" onClick={() => void load()} disabled={refreshing}>
            {refreshing ? (
              <span className="manager-button-loading">
                <i />
                Refreshing
              </span>
            ) : (
              'Refresh status'
            )}
          </button>
        </div>
        <div className="manager-guide">
          <span>HOW TO READ THIS</span>
          <p>
            <b>Working now</b> means an item is marked in progress. <b>Waiting</b> means it has not started.{' '}
            <b>Completed</b> requires a recorded result. Refresh to check for updates.
          </p>
        </div>
        <div className="manager-queue-title">
          <h3>Task queue</h3>
          <span>
            {tasks.length} task{tasks.length === 1 ? '' : 's'} · newest first
          </span>
        </div>
        {tasks.length === 0 ? (
          <div className="manager-empty">No tasks yet. Assign your first task above.</div>
        ) : (
          <div className="manager-task-list">
            {tasks.map((task) => {
              const progress = taskProgress(task);
              const groups = evidenceGroups(task.ai_manager_work_items);
              return (
                <article className="manager-task" key={task.id}>
                  <button
                    className="manager-task-head"
                    onClick={() => setExpanded(expanded === task.id ? '' : task.id)}
                    aria-expanded={expanded === task.id}
                  >
                    <span>
                      <b>{task.title}</b>
                      <small>
                        {new Date(task.created_at).toLocaleString()} · {task.priority} priority
                      </small>
                      <small className="manager-task-summary">
                        {progress.done}/{progress.total} stages completed ·{' '}
                        {progress.active
                          ? `${progress.active.assigned_agent} is working`
                          : progress.blocked
                          ? 'Blocked — attention needed'
                          : 'No active agent reported'}
                      </small>
                    </span>
                    <span className={'manager-status ' + task.status}>
                      {stageLabel[task.current_stage] || task.status.replace('_', ' ')}
                    </span>
                  </button>
                  <div className="manager-task-actions">
                    <button
                      className="manager-delete-task"
                      onClick={() => void removeTask(task.id, task.title)}
                      disabled={deletingTask === task.id || executingTask === task.id}
                      aria-label={'Remove task ' + task.title}
                    >
                      {deletingTask === task.id ? 'Removing…' : 'Remove task'}
                    </button>
                  </div>
                  {expanded === task.id && (
                    <div className="manager-task-body">
                      <div className="manager-progress-summary">
                        <div>
                          <b>Workflow progress</b>
                          <strong>{progress.percent}%</strong>
                        </div>
                        <div className="manager-progress-track">
                          <span style={{ width: `${progress.percent}%` }} />
                        </div>
                        <small>
                          {progress.done} of {progress.total} workflow stages completed · Current stage:{' '}
                          {stageLabel[task.current_stage] || task.current_stage}
                        </small>
                        <div className="manager-execute-actions">
                          <button
                            className="manager-run-agent"
                            onClick={() => void runNextAgent(task.id)}
                            disabled={executingTask === task.id || task.status === 'completed'}
                          >
                            {executingTask === task.id ? 'Running Gemini agent…' : 'Run next AI agent →'}
                          </button>
                          <small>Runs the next AI agent using configured providers with automatic fallback.</small>
                        </div>
                        {executingTask === task.id && (
                          <div className="manager-agent-skeleton" aria-live="polite">
                            <div className="manager-skeleton manager-skeleton-agent-line" />
                            <div className="manager-skeleton manager-skeleton-agent-line short" />
                            <div className="manager-skeleton manager-skeleton-agent-card" />
                            <small>Gemini agent is processing this task. Results will appear here when the stage returns.</small>
                          </div>
                        )}
                        {progress.active && (
                          <p className="manager-active-agent">
                            <span className="manager-live-dot" />
                            Current agent: <b>{progress.active.assigned_agent}</b>
                          </p>
                        )}
                        {progress.blocked && (
                          <div className="manager-blocked-note">
                            <b>
                              Blocked at {labels[progress.blocked.role_key] || progress.blocked.title}:
                            </b>
                            <p>{progress.blocked.result || 'This stage needs attention.'}</p>
                            {progress.blocked.role_key === 'implementation' &&
                            /HTTP 403|denied branch creation|Resource not accessible by personal access token/i.test(
                              progress.blocked.result || ''
                            ) ? (
                              <div className="manager-github-help">
                                <b>GitHub permission is missing</b>
                                <p>
                                  The AI providers are responding. GitHub has denied one of the repository write operations.
                                  Check the exact API path in the error above:
                                </p>
                                <ol>
                                  <li>Open GitHub → Settings → Developer settings → Fine-grained tokens.</li>
                                  <li>
                                    Open the token used by <code>AI_MANAGER_GITHUB_TOKEN</code>.
                                  </li>
                                  <li>
                                    Give it access to <code>chhunly03/AI_HUB</code>.
                                  </li>
                                  <li>
                                    Set <b>Contents: Read and write</b>, <b>Pull requests: Read and write</b>, and{' '}
                                    <b>Metadata: Read-only</b>.
                                  </li>
                                  <li>Save the token in `.env.local` (server-side only), then restart Next.js.</li>
                                </ol>
                                <p>
                                  If the error path ends in <code>/pulls</code>, branch creation already succeeded; only
                                  pull-request creation was denied. If it ends in <code>/git/refs</code>, branch creation was
                                  denied. Check organization SSO and token-approval policies too. Never paste the token into
                                  chat or use a <code>NEXT_PUBLIC_</code> variable.
                                </p>
                              </div>
                            ) : /AI_MANAGER_GITHUB_TOKEN|GitHub executor:/.test(progress.blocked.result || '') ? (
                              <p>
                                Check the server-side GitHub token and repository access. Keep the token in{' '}
                                <code>.env.local</code>, never in a <code>NEXT_PUBLIC_</code> variable, then restart Next.js.
                              </p>
                            ) : (
                              <p>
                                The implementation response could not be parsed or was incomplete. Update the application to the
                                latest main commit, restart the server, then click Run next AI agent to retry. No incomplete
                                source was committed.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <p>{task.description || 'No additional description.'}</p>
                      <h3 className="manager-workflow-heading">
                        Agent workflow <small>Follow each handoff from top to bottom</small>
                      </h3>
                      <div className="manager-progress">
                        {task.ai_manager_work_items.map((item, index) => (
                          <div className={`manager-work ${item.status}`} key={item.id}>
                            <span className="manager-dot">
                              <span>{index + 1}</span>
                            </span>
                            <div>
                              <div className="manager-work-title">
                                <b>{labels[item.role_key] || item.title}</b>
                                <span className={`manager-work-status ${item.status}`}>
                                  {statusLabel[item.status] || item.status}
                                </span>
                              </div>
                              <small>
                                {item.assigned_agent} · attempt {item.attempt}
                              </small>
                              <p>{item.instructions}</p>
                              {item.result && <pre>{item.result}</pre>}
                              {item.evidence?.length ? <small>Evidence: {item.evidence.join(' · ')}</small> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                      <section className="manager-deliverables">
                        <div className="manager-deliverables-head">
                          <div>
                            <h3>Implementation results</h3>
                            <p>Files, code/report output, test evidence and GitHub references submitted by the agents.</p>
                          </div>
                          <span>{groups.files.length} file references</span>
                        </div>
                        {task.final_report && (
                          <div className="manager-final-report">
                            <b>Main Manager final report</b>
                            <pre>{task.final_report}</pre>
                          </div>
                        )}
                        {task.acceptance_criteria?.length ? (
                          <div className="manager-criteria">
                            <b>Acceptance criteria</b>
                            {task.acceptance_criteria.map((criterion, index) => (
                              <p key={index}>
                                <span>•</span>
                                {criterion}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        {task.ai_manager_work_items.some(
                          (item) => item.role_key === 'implementation' && item.result
                        ) ? (
                          <div className="manager-code-results">
                            <b>Developer deliverable</b>
                            {task.ai_manager_work_items
                              .filter((item) => item.role_key === 'implementation' && item.result)
                              .map((item) => (
                                <div className="manager-result-card" key={item.id}>
                                  <small>
                                    {item.assigned_agent} · {statusLabel[item.status] || item.status}
                                  </small>
                                  <pre>{item.result}</pre>
                                </div>
                              ))}
                          </div>
                        ) : null}
                        {groups