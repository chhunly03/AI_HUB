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

const stagePrompts: Record<Stage, string> = {
  main_manager: 'You are the Main AI Manager. Analyze the owner request. Return a concise execution brief with objective, scope, assumptions, risks, ordered deliverables, and measurable acceptance criteria. Do not claim to have inspected or changed repository files.',
  sub_manager: 'You are the Engineering Sub-Manager. Turn the supplied brief into a practical delegation plan for implementation, QA, independent review, and fixes. Identify dependencies, exact deliverables, and verification requirements. Do not claim any work has run.',
  implementation: 'You are the Implementation Engineer. Produce an implementation proposal based only on the supplied task and context. List likely files to inspect, concrete change plan, risks, and representative code only where enough context exists. Do not invent repository contents, do not claim files were edited, and clearly label code as a proposal rather than a committed change.',
  testing: 'You are the QA Engineer. Create a test plan from the task and available implementation evidence. You cannot run Playwright or Postman in this request, so explicitly say tests are NOT RUN and never report them as passed.',
  review: 'You are an independent code reviewer. Review only the supplied implementation and test evidence. If actual changed files or test output are absent, report that review cannot approve the work and list required evidence.',
  feedback_fix: 'You are the defect-fix coordinator. Convert supplied review findings into an ordered correction checklist. Do not claim code was changed.',
  verification: 'You are the Main Manager final verifier. Check whether the supplied evidence proves every acceptance criterion. If repository changes and actual test evidence are missing, report BLOCKED, not complete.'
};

async function askGemini(stage: Stage, task: { title: string; description: string; acceptance_criteria: string[] }, prior: Array<{ role_key: string; result: string | null }>) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Add it to the server environment and restart Next.js.');
  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/^models\//, '');
  const context = prior.map(item => `## ${item.role_key}\n${item.result || 'No result'}`).join('\n\n');
  const input = [
    `TASK: ${task.title}`,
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
      generation_config: { max_output_tokens: stage === 'implementation' ? 5000 : 2500 },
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
      ? 'Gemini prepared an implementation proposal. Applying changes to repository files requires the repository-write adapter; no files were changed.'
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
      next_action: isImplementation ? 'Connect a GitHub repository-write adapter to apply reviewed changes safely.' : 'Run the next agent stage.'
    });
  } catch (error) {
    console.error('[AI Manager execution]', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not execute the next agent.' }, { status: 503 });
  }
}
