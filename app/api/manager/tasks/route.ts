import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';
import { createSupabaseAdminClient } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getSupabaseClient() {
  const configuredUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!configuredUrl || !key) {
    throw new Error('Task manager storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }

  let url: string;
  try {
    const parsed = new URL(configuredUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
      throw new Error('Use the HTTPS Supabase Project URL.');
    }
    parsed.pathname = parsed.pathname
      .replace(/\/(rest\/v1|auth\/v1|storage\/v1)\/?$/, '')
      .replace(/\/$/, '');
    parsed.search = '';
    parsed.hash = '';
    url = parsed.toString().replace(/\/$/, '');
    if (!parsed.hostname.endsWith('.supabase.co') && parsed.hostname !== 'localhost') {
      throw new Error('SUPABASE_URL must be the Supabase Project URL, for example https://your-project.supabase.co.');
    }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'SUPABASE_URL is invalid.');
  }

  return createSupabaseAdminClient(url, key);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const value = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [value.message, value.details, value.hint, value.code].filter(
      (part): part is string => typeof part === 'string' && part.length > 0
    );
    if (parts.length) return parts.join(' — ');
  }
  return 'Unknown database error. Check the Next.js server terminal for details.';
}

const PIPELINE = [
  {
    role_key: 'main_manager',
    title: 'Main Manager — intake and task planning',
    assigned_agent: 'Main AI Manager',
    instructions:
      'Clarify the requested outcome, split work into deliverables, define acceptance criteria and delegate to a Sub-Manager.',
  },
  {
    role_key: 'sub_manager',
    title: 'Sub-Manager — delegation and coordination',
    assigned_agent: 'Engineering Sub-Manager',
    instructions:
      'Create an implementation plan and coordinate specialist staff. Track dependencies and report blockers.',
  },
  {
    role_key: 'implementation',
    title: 'Implementation Staff — build the feature',
    assigned_agent: 'Implementation Engineer',
    instructions:
      'Inspect existing code, preserve current behavior, implement the agreed scope and provide changed-file evidence.',
  },
  {
    role_key: 'testing',
    title: 'Testing Staff — verify frontend and backend',
    assigned_agent: 'QA Engineer (Playwright + Postman)',
    instructions:
      'Run Playwright UI/workflow tests and Postman/API tests where applicable. Record exact commands, results and failures. Never mark an unrun test as passed.',
  },
  {
    role_key: 'review',
    title: 'Review Staff — independent quality review',
    assigned_agent: 'Independent Code Reviewer',
    instructions:
      'Review requirements, code quality, security, regressions and test evidence. Do not approve your own implementation.',
  },
  {
    role_key: 'feedback_fix',
    title: 'Feedback and Fix Staff — defect correction loop',
    assigned_agent: 'Defect Triage and Fix Engineer',
    instructions:
      'Convert review/test findings into specific fixes, correct defects and request retesting. Repeat until accepted or blocked.',
  },
  {
    role_key: 'verification',
    title: 'Main Manager — final independent verification',
    assigned_agent: 'Main AI Manager',
    instructions:
      'Verify acceptance criteria and evidence, confirm required tests pass, and report unresolved blockers honestly. Do not write the final summary yet.',
  },
  {
    role_key: 'ai_summary',
    title: 'AI Summary — final owner report',
    assigned_agent: 'AI Summary Analyst',
    instructions:
      'Summarize the complete workflow using recorded agent results, statuses and evidence. Clearly separate completed work, verified tests, unverified claims, blockers and next actions.',
  },
] as const;

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  if (url.searchParams.get('smoke') === 'true') {
    return NextResponse.json({ status: 'ok', timestamp: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in to access the AI Manager workspace.' }, { status: 401 });
  }

  try {
    const { data, error } = await getSupabaseClient()
      .from('ai_manager_tasks')
      .select(
        'id,title,description,priority,status,current_stage,acceptance_criteria,final_report,created_at,updated_at,ai_manager_work_items(id,role_key,title,status,assigned_agent,instructions,result,evidence,attempt,completed_at,created_at),ai_manager_events(id,actor_role,event_type,message,created_at)'
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return NextResponse.json({ tasks: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[AI Manager] Failed to load tasks:', error);
    return NextResponse.json({ error: errorMessage(error) }, { status: 503 });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in before assigning a task.' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const rawTitle = typeof body?.title === 'string' ? body.title.trim() : '';
  const rawDescription = typeof body?.description === 'string' ? body.description.trim() : '';
  const priority = ['low', 'normal', 'high', 'urgent'].includes(body?.priority) ? body.priority : 'normal';
  
  // If no title was provided or it's a generic request like "pls we should add in this website",
  // default to a structured enhancement task so the orchestration pipeline can run successfully.
  const title = rawTitle.length >= 3 
    ? rawTitle 
    : (rawDescription ? rawDescription.slice(0, 100) : 'Implement requested website features and enhancements');

  const description = rawDescription.length > 0 
    ? rawDescription 
    : (rawTitle.length >= 3 ? rawTitle : 'Implement requested website features and improvements across the project codebase according to requirements.');

  const criteria = Array.isArray(body?.acceptance_criteria) && body.acceptance_criteria.length > 0
    ? body.acceptance_criteria
        .filter((v: unknown): v is string => typeof v === 'string')
        .map((v: string) => v.trim())
        .filter(Boolean)
        .slice(0, 20)
    : [
        'Inspect existing codebase and preserve current behavior',
        'Implement requested feature cleanly and robustly',
        'Verify with tests and ensure zero regressions'
      ];

  if (title.length < 3 || title.length > 160 || description.length > 12000) {
    return NextResponse.json(
      { error: 'Task title must be 3–160 characters and description must be 12,000 characters or fewer.' },
      { status: 400 }
    );
  }

  try {
    const client = getSupabaseClient();
    const { data: task, error } = await client
      .from('ai_manager_tasks')
      .insert({ user_id: user.id, title, description, priority, acceptance_criteria: criteria })
      .select('id,title,status,created_at')
      .single();

    if (error) throw error;

    const workItems = PIPELINE.map((item, index) => ({
      task_id: task.id,
      ...item,
      status: index === 0 ? 'in_progress' : 'queued',
    }));

    let { error: workError } = await client.from('ai_manager_work_items').insert(workItems);
    let persistedWorkItems = workItems;
    let legacySummaryFallback = false;

    // Existing Supabase projects may still have the pre-ai_summary role constraint.
    // Keep task creation usable on those databases: persist the first seven stages
    // and generate/store the owner summary as part of final verification.
    if (
      workError?.code === '23514' &&
      /ai_manager_work_items_role_key_check/i.test(workError.message) &&
      workItems.some(item => item.role_key === 'ai_summary')
    ) {
      const compatibleItems = workItems.filter(item => item.role_key !== 'ai_summary');
      const retry = await client.from('ai_manager_work_items').insert(compatibleItems);
      workError = retry.error;
      if (!workError) {
        persistedWorkItems = compatibleItems;
        legacySummaryFallback = true;
        console.warn('[AI Manager] Legacy database role constraint detected. Final summary will be stored on the task during verification; apply the ai_summary role migration to restore the dedicated stage.');
      }
    }

    if (workError) {
      await client.from('ai_manager_tasks').delete().eq('id', task.id).eq('user_id', user.id);
      console.error('[AI Manager] Failed to create workflow items:', workError);
      throw workError;
    }

    const { error: eventError } = await client.from('ai_manager_events').insert([
      { task_id: task.id, actor_role: 'owner', event_type: 'task_created', message: 'Task received from project owner.' },
      {
        task_id: task.id,
        actor_role: 'main_manager',
        event_type: 'delegated',
        message: legacySummaryFallback
          ? 'Main Manager created the compatible seven-stage workflow. The final AI summary will be generated during verification until the database role migration is applied.'
          : 'Main Manager created the specialist workflow and assigned it to the Sub-Manager.',
      },
    ]);

    if (eventError) {
      await client.from('ai_manager_tasks').delete().eq('id', task.id).eq('user_id', user.id);
      console.error('[AI Manager] Failed to create audit events:', eventError);
      throw eventError;
    }

    return NextResponse.json({ task, pipeline: persistedWorkItems, summary_fallback: legacySummaryFallback }, { status: 201 });
  } catch (error) {
    console.error('[AI Manager] Failed to create task:', error);
    return NextResponse.json({ error: errorMessage(error) }, { status: 503 });
  }
}