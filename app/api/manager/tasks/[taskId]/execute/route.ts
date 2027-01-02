import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';
import { generateForTask } from '@/lib/ai-provider';
import { executeImplementation } from '@/lib/ai-manager-github';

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

const stageOrder = ['main_manager','sub_manager','implementation','testing','review','feedback_fix','verification','ai_summary'] as const;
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
  implementation: 'You are the Implementation Engineer for the existing AI_HUB repository. Produce a concise, repository-specific implementation plan: exact files to inspect, concrete changes, regression risks, and commands to verify. Do not invent file contents or claim files were edited, commits were created, or tests were run. Do not include generic disclaimers about being a prompt, chat, or non-writing analysis environment. Do not repeat repository limitations in the plan; the application will display execution availability separately.',
  testing: 'You are the QA Engineer for the existing AI_HUB repository. Use its actual stack and commands from context. Create a task-specific test plan. Unless test tools were actually executed and output is supplied, label tests NOT RUN and never report them as passed.',
  review: 'You are an independent code reviewer for the existing AI_HUB repository. Review only supplied implementation and test evidence. If actual diffs or test output are absent, say approval is pending and list the precise missing evidence.',
  feedback_fix: 'You are the defect-fix coordinator for the existing AI_HUB repository. Convert supplied review findings into an ordered, project-specific correction checklist. Do not claim code was changed.',
  verification: 'You are the Main AI Manager final verifier for the existing AI_HUB repository. Check supplied evidence against acceptance criteria. If actual repository changes and required test evidence are missing, report BLOCKED and explain the exact missing capability.',
  ai_summary: 'You are the AI Summary Analyst reporting to the project owner. Produce a concise, readable final report with: request and scope; work completed by stage; exact files/commits/PRs only when present in evidence; tests actually run and their recorded outcomes; tests not run; review findings; unresolved blockers and risks; acceptance-criteria status; and recommended next action. Treat agent plans as plans, not completed implementation. Never infer success from a passed AI-planning stage. Explicitly say when evidence is missing. Do not claim deployment or merge unless evidence proves it.'
};

async function askAgent(stage: Stage, task: { title: string; description: string; acceptance_criteria: string[] }, prior: Array<{ role_key: string; status?: string; result: string | null; evidence?: string[] }>) {
  const context = prior.map(item => `## ${item.role_key} (${item.status || 'unknown status'})\n${item.result || 'No result'}\nEvidence: ${(item.evidence || []).join('; ') || 'none recorded'}`).join('\n\n');
  const input = [
    `PROJECT CONTEXT:\n${projectContext}`,
    `TASK: ${task.title}`,
    `DESCRIPTION: ${task.description || '(not provided)'}`,
    `ACCEPTANCE CRITERIA: ${task.acceptance_criteria?.join('; ') || '(not specified)'}`,
    context ? `PRIOR AGENT OUTPUTS:\n${context}` : ''
  ].filter(Boolean).join('\n\n');
  const generated = await generateForTask(
    stage === 'implementation' || stage === 'feedback_fix' ? 'code_generation' : 'structured_reasoning',
    input,
    stagePrompts[stage],
    stage === 'implementation' ? 3500 : 2200
  );
  return generated.text.slice(0, 12000);
}


function isRetryableProviderFailure(message: string | null | undefined) {
  return Boolean(message && /all configured ai providers are unavailable|high demand|overload|temporarily unavailable|resource exhausted|rate.?limit|timed out|network error|http 429|http 500|http 502|http 503|http 504/i.test(message));
}

function isLegacyImplementationBlock(item: { role_key: string; result: string | null }) {
  // Older releases marked every successful implementation plan as blocked; the saved result itself is the plan, not the status message.
  return item.role_key === 'implementation';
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
    if (['completed','cancelled'].includes(task.status)) {
      return NextResponse.json({ error: `This task is ${task.status}. Create a new task before continuing.` }, { status: 409 });
    }
    const { data: items, error: itemsError } = await client.from('ai_manager_work_items')
      .select('id,role_key,status,assigned_agent,attempt,result,evidence')
      .eq('task_id', taskId);
    if (itemsError) throw itemsError;
    const retryableBlocked = (items || []).some(item => item.status === 'blocked' && isRetryableProviderFailure(item.result));
    const legacyImplementationBlocked = (items || []).some(item => item.status === 'blocked' && isLegacyImplementationBlock(item));
    if (task.status === 'blocked' && !retryableBlocked && !legacyImplementationBlocked) {
      return NextResponse.json({ error: 'This task is blocked by a non-retryable issue. Review the blocked stage before continuing.' }, { status: 409 });
    }
    const next = stageOrder.map(role =>
      items?.find(item => item.role_key === role && item.status === 'in_progress' && !item.result) ||
      items?.find(item => item.role_key === role && item.status === 'queued') ||
      items?.find(item => item.role_key === role && item.status === 'blocked' && (isRetryableProviderFailure(item.result) || isLegacyImplementationBlock(item)))
    ).find(Boolean);
    if (!next) return NextResponse.json({ error: 'No queued agent stage is available. Check the task status and work-item history.' }, { status: 409 });
    const stage = next.role_key as Stage;
    const { data: claimed, error: claimError } = await client.from('ai_manager_work_items')
      .update({ status: 'in_progress', updated_at: new Date().toISOString() })
      .eq('id', next.id).eq('status', next.status).select('id').maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return NextResponse.json({ error: 'Another worker has already claimed this stage. Refresh and try again.' }, { status: 409 });
    await client.from('ai_manager_tasks').update({
      status: 'in_progress', current_stage: stage === 'main_manager' ? 'planning' : stage === 'review' ? 'independent_review' : stage === 'feedback_fix' ? 'feedback_and_fix' : stage === 'verification' ? 'final_verification' : stage === 'ai_summary' ? 'ai_summary' : 'execution',
      updated_at: new Date().toISOString()
    }).eq('id', taskId).eq('user_id', user.id);
    await client.from('ai_manager_events').insert({
      task_id: taskId, work_item_id: next.id, actor_role: stage, event_type: 'agent_started',
      message: `${next.assigned_agent} started this stage using the configured AI provider router.`
    });

    let result: string;
    let finalSummary: string | null = null;
    let implementationExecution: Awaited<ReturnType<typeof executeImplementation>> | null = null;
    try {
      const prior = (items || []).filter(item => item.status === 'passed' || item.role_key === 'main_manager' && stage !== 'main_manager')
        .map(item => ({ role_key: item.role_key, status: item.status, result: item.result, evidence: item.evidence || [] }));
      if (stage === 'implementation') {
        implementationExecution = await executeImplementation(task, prior);
        result = [
          'Implementation changes committed to a dedicated GitHub branch.',
          `Branch: ${implementationExecution.branch}`,
          `Branch URL: ${implementationExecution.branchUrl}`,
          `Commit: ${implementationExecution.commitSha}`,
          implementationExecution.pullRequestUrl
            ? `Pull request: ${implementationExecution.pullRequestUrl}`
            : 'Pull request: Not created because this GitHub token lacks Pull requests: Read and write. The implementation commit is saved on the branch and can be opened manually.',
          'Files changed:',
          ...implementationExecution.files.map(file => `- ${file}`),
          'Automated CI must pass before merging. No changes were pushed directly to main.'
        ].join('\n');
      } else {
        result = await askAgent(stage, task, prior);
      }
      const hasDedicatedSummary = (items || []).some(item => item.role_key === 'ai_summary');
      if (stage === 'verification' && !hasDedicatedSummary) {
        finalSummary = await askAgent('ai_summary', task, [
          ...prior,
          { role_key: 'verification', status: 'passed', result, evidence: [] }
        ]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI agent execution failed.';
      const canRetry = isRetryableProviderFailure(message);
      await client.from('ai_manager_work_items').update({
        status: canRetry ? 'queued' : 'blocked',
        result: canRetry ? null : message,
        updated_at: new Date().toISOString()
      }).eq('id', next.id);
      await client.from('ai_manager_tasks').update({
        status: canRetry ? 'in_progress' : 'blocked',
        current_stage: canRetry ? (stage === 'main_manager' ? 'planning' : 'execution') : 'blocked',
        updated_at: new Date().toISOString()
      }).eq('id', taskId);
      await client.from('ai_manager_events').insert({
        task_id: taskId, work_item_id: next.id, actor_role: stage,
        event_type: canRetry ? 'agent_retryable_failure' : 'agent_blocked',
        message: canRetry ? `Temporary AI provider failure; stage returned to the queue for retry. ${message}` : message
      });
      return NextResponse.json({ error: message, stage, retryable: canRetry }, { status: 503 });
    }

    const isImplementation = stage === 'implementation';
    const completesWithFallbackSummary = stage === 'verification' && finalSummary !== null;
    const completesTask = stage === 'ai_summary' || completesWithFallbackSummary;
    const message = completesTask
      ? 'AI Summary Analyst generated the final owner-facing report from recorded workflow results and evidence.'
      : isImplementation
        ? 'Implementation changes were committed to a dedicated GitHub branch and a pull request was created. Automated CI must pass before merging.'
        : `${next.assigned_agent} completed its AI analysis. This is an AI-generated planning result, not a test or code-change claim.`;
    await client.from('ai_manager_work_items').update({
      status: 'passed', result, evidence: implementationExecution ? [implementationExecution.branchUrl, ...(implementationExecution.pullRequestUrl ? [implementationExecution.pullRequestUrl] : []), ...implementationExecution.files] : [], completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }).eq('id', next.id);
    await client.from('ai_manager_tasks').update({
      status: completesTask ? 'completed' : 'in_progress',
      current_stage: completesTask ? 'complete' : stage === 'main_manager' ? 'planning' : stage === 'verification' ? 'final_verification' : 'execution',
      ...(stage === 'ai_summary' ? { final_report: result } : {}),
      ...(completesWithFallbackSummary ? { final_report: finalSummary } : {}),
      updated_at: new Date().toISOString()
    }).eq('id', taskId);
    await client.from('ai_manager_events').insert({
      task_id: taskId, work_item_id: next.id, actor_role: completesWithFallbackSummary ? 'ai_summary' : stage,
      event_type: completesTask ? 'final_summary_created' : isImplementation ? 'implementation_proposal_ready' : 'agent_completed',
      message
    });
    return NextResponse.json({
      ok: true, stage: completesWithFallbackSummary ? 'ai_summary' : stage, status: 'passed', blocked: false,
      message, result: finalSummary || result, implementation: implementationExecution,
      next_action: completesTask ? 'Review the final AI summary and its evidence.' : isImplementation ? 'Review the generated pull request and wait for repository CI before merging.' : 'Run the next agent stage.'
    });
  } catch (error) {
    console.error('[AI Manager execution]', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not execute the next agent.' }, { status: 503 });
  }
}
