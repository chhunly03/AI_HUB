import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function db() {
  const configuredUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!configuredUrl || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  const parsed = new URL(configuredUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('Use the HTTPS Supabase project URL.');
  parsed.pathname = parsed.pathname.replace(/\/(rest\/v1|auth\/v1|storage\/v1)\/?$/, '').replace(/\/$/, '');
  parsed.search = '';
  parsed.hash = '';
  return createClient(parsed.toString().replace(/\/$/, ''), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

const stageOrder = ['main_manager','sub_manager','implementation','testing','review','feedback_fix','verification'] as const;
type Stage = typeof stageOrder[number];

const projectContext = `REPOSITORY: chhunly03/AI_HUB (existing project; do not describe it as an unspecified or missing repository).
STACK: Next.js 16.5.1 App Router, React 19, TypeScript 5.7, Node.js 22+; Python 3.12 FastAPI AI service; Supabase persistence; Playwright E2E and Node.js unit tests.
ROOT AREAS: app/ (Next.js routes and pages), components/, lib/, ai-service/app/ (FastAPI analyst, forecasting, training, zones, market stream), ai-service/tests/, tests/, scripts/, docs/, supabase/.
KNOWN PROJECT FILES: package.json, tsconfig.json, .github/workflows/ci.yml, README.md, docs/ai-manager-orchestration.md, app/api/manager/tasks/, app/manager/page.tsx.
VALIDATION COMMANDS: npm run typecheck; npm run test:unit; npm run test:e2e; npm run build; from ai-service run python -m compileall -q app tests and pytest -q.
CONSTRAINTS: preserve existing features and trading behavior; never fabricate prices, forecast certainty, test results, file edits, commits, or deployments. This context is a repository overview, not proof that any particular file was opened during this stage. For exact edits, request or use actual file contents and record changed-file evidence.`;

const stagePrompts: Record<Stage, string> = {
  main_manager: 'You are the Main AI Manager for the existing AI_HUB repository. Use the supplied repository context to ground the task brief. Do not ask the owner to provide the stack again. Separate known repository facts from assumptions and identify files or modules that need exact inspection.',
  sub_manager: 'You are the Engineering Sub-Manager for the existing AI_HUB repository. Use the supplied repository context to create a practical delegation plan with concrete project paths, dependencies, deliverables and verification requirements. Do not claim work has run.',
  implementation: 'You are the Implementation Engineer working on the existing AI_HUB repository. The repository and technology stack are supplied in the context; do not produce a generic proposal claiming they were not provided. Use the known paths to identify the most relevant files and describe the exact inspection and change sequence. Clearly distinguish known repository structure from files that still need to be opened. Do not invent file contents, claim edits, or report commits. If this execution environment cannot write to GitHub, state that limitation once in a short "Execution boundary" section after the project-specific implementation plan.',
  testing: 'You are the QA Engineer for the existing AI_HUB repository. Use its actual stack and commands from context. Create a task-specific test plan. Unless test tools were actually executed and output is supplied, label tests NOT RUN and never report them as passed.',
  review: 'You are an independent code reviewer for the existing AI_HUB repository. Review only supplied implementation and test evidence. If actual diffs or test output are absent, say approval is pending and list the precise missing evidence.',
  feedback_fix: 'You are the defect-fix coordinator for the existing AI_HUB repository. Convert supplied review findings into an ordered, project-specific correction checklist. Do not claim code was changed.',
  verification: 'You are the Main AI Manager final verifier for the existing AI_HUB repository. Check supplied evidence against acceptance criteria. If actual repository changes and required test evidence are missing, report BLOCKED and explain the exact missing capability.'
};

async function askGemini(stage: Stage, task: { title: string; description: string; acceptance_criteria: string[] }, prior: Array<{ role_key: string; result: string | null }>) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Add it to the server environment and restart Next.js.');
  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/^models\//, '');
  const context = prior.map(item => `## ${item.role_key}\n${item.result || 'No result'}`).join('\n\n');
  const input = [
    `PROJECT CONTEXT:\n${projectContext}`,\n    `TASK: ${task.title}`,
    `DESCRIPTION: ${task.description || '(not provided)'}`,
    `ACCEPTANCE CRITERIA: ${task.acceptance_criteria?.join('; ') || '(not specified)'}`,
    context ? `PRIOR AGENT OUTPUTS:\n${context}` : ''
  ].filter(Boolean).join('\n\n');
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model,
      input,
      system_instruction: stagePrompts[stage],
      generation_config: { max_output_tokens: stage === 'implementation' ? 3500 : 2200 },
      store: false
    }),
    signal: AbortSignal.timeout(50000),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Gemini request failed (${response.status}).`);
  let result = typeof data?.output_text === 'string' ? data.output_text.trim() : '';
  if (!result) {
    const chunks: string[] = [];
    for (const step of data?.steps ?? []) {
      if (step?.type !== 'model_output') continue;
      for (const item of step?.content ?? []) if (item?.type === 'text' && typeof item.text === 'string') chunks.push(item.text);
    }
    result = chunks.join('\n').trim();
  }
  if (!result) throw new Error('Gemini returned an empty response.');
  return result.slice(0, 12000);
}

export async function POST(_request: Request, context: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to run AI Manager.' }, { status: 401 });
  const { taskId } = await context.params;
  try {
    const client = db();
    const { data: task, error: taskError } = await client.from('ai_manager_tasks')
      .select('id,user_id,title,description,acceptance_criteria,status')
      .eq('id', taskId).eq('user_id', user.id).single();
    if (taskError || !task) return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    if (['completed','cancelled','blocked'].includes(task.status)) {
      return NextResponse.json({ error: `This task is ${task.status}. Review the result or create a new task before continuing.` }, { status: 409 });
    }
    const { data: items, error: itemsError } = await client.from('ai_manager_work_items')
      .select('id,role_key,status,assigned_agent,attempt,result,evidence')
      .eq('task_id', taskId);
    if (itemsError) throw itemsError;
    const next = stageOrder.map(role => items?.find(item => item.role_key === role && item.status === 'in_progress' && !item.result) || items?.find(item => item.role_key === role && item.status === 'queued')).find(Boolean);
    if (!next) return NextResponse.json({ error: 'No queued agent stage is available. Check the task status and work-item history.' }, { status: 409 });
    const stage = next.role_key as Stage;
    const { data: claimed, error: claimError } = await client.from('ai_manager_work_items')
      .update({ status: 'in_progress', updated_at: new Date().toISOString() })
      .eq('id', next.id).eq('status', next.status).select('id').maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return NextResponse.json({ error: 'Another worker has already claimed this stage. Refresh and try again.' }, { status: 409 });
    await client.from('ai_manager_tasks').update({
      status: 'in_progress', current_stage: stage === 'main_manager' ? 'planning' : stage === 'review' ? 'independent_review' : stage === 'feedback_fix' ? 'feedback_and_fix' : 'execution',
      updated_at: new Date().toISOString()
    }).eq('id', taskId).eq('user_id', user.id);
    await client.from('ai_manager_events').insert({
      task_id: taskId, work_item_id: next.id, actor_role: stage, event_type: 'agent_started',
      message: `${next.assigned_agent} started this stage using Gemini.`
    });

    let result: string;
    try {
      const prior = (items || []).filter(item => item.status === 'passed' || item.role_key === 'main_manager' && stage !== 'main_manager')
        .map(item => ({ role_key: item.role_key, result: item.result }));
      result = await askGemini(stage, task, prior);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI agent execution failed.';
      await client.from('ai_manager_work_items').update({ status: 'blocked', result: message, updated_at: new Date().toISOString() }).eq('id', next.id);
      await client.from('ai_manager_tasks').update({ status: 'blocked', current_stage: 'blocked', updated_at: new Date().toISOString() }).eq('id', taskId);
      await client.from('ai_manager_events').insert({ task_id: taskId, work_item_id: next.id, actor_role: stage, event_type: 'agent_blocked', message });
      return NextResponse.json({ error: message, stage }, { status: 503 });
    }

    const isImplementation = stage === 'implementation';
    const nextStatus = isImplementation ? 'blocked' : 'passed';
    const message = isImplementation
      ? 'Project-aware implementation plan generated. This stage is blocked only because the AI Manager runtime has no GitHub repository-write integration; no repository files were changed.'
      : `${next.assigned_agent} completed its AI analysis. This is an AI-generated planning result, not a test or code-change claim.`;
    await client.from('ai_manager_work_items').update({
      status: nextStatus, result, evidence: [], completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }).eq('id', next.id);
    await client.from('ai_manager_tasks').update({
      status: isImplementation ? 'blocked' : 'in_progress',
      current_stage: isImplementation ? 'blocked' : stage === 'main_manager' ? 'planning' : 'execution',
      updated_at: new Date().toISOString()
    }).eq('id', taskId);
    await client.from('ai_manager_events').insert({
      task_id: taskId, work_item_id: next.id, actor_role: stage,
      event_type: isImplementation ? 'implementation_proposal_ready' : 'agent_completed',
      message
    });
    return NextResponse.json({
      ok: true, stage, status: nextStatus, blocked: isImplementation,
      message, result,
      next_action: isImplementation ? 'Enable a scoped GitHub write integration for the AI Manager, then rerun implementation with branch-only commits and test evidence.' : 'Run the next agent stage.'
    });
  } catch (error) {
    console.error('[AI Manager execution]', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not execute the next agent.' }, { status: 503 });
  }
}
