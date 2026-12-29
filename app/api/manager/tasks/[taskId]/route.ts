import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function db() {
  const configuredUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!configuredUrl || !key) throw new Error('Task manager storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  let url: string;
  try {
    const parsed = new URL(configuredUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('Use the HTTPS Supabase Project URL.');
    parsed.pathname = parsed.pathname.replace(/\/(rest\/v1|auth\/v1|storage\/v1)\/?$/, '').replace(/\/$/, '');
    parsed.search = '';
    parsed.hash = '';
    url = parsed.toString().replace(/\/$/, '');
    if (!parsed.hostname.endsWith('.supabase.co') && parsed.hostname !== 'localhost') {
      throw new Error('SUPABASE_URL must be the Supabase Project URL, for example https://your-project.supabase.co.');
    }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'SUPABASE_URL is invalid.');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export async function GET(_request: Request, context: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  const { taskId } = await context.params;
  try {
    const { data, error } = await db().from('ai_manager_tasks')
      .select('*,ai_manager_work_items(*),ai_manager_events(*)')
      .eq('id', taskId).eq('user_id', user.id).single();
    if (error || !data) return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    return NextResponse.json({ task: data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not load task.' }, { status: 503 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const workerSecret = process.env.AI_MANAGER_WORKER_SECRET;
  const supplied = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!workerSecret || supplied.length !== workerSecret.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(workerSecret))) {
    return NextResponse.json({ error: 'A valid AI_MANAGER_WORKER_SECRET is required for worker updates.' }, { status: 401 });
  }
  const { taskId } = await context.params;
  const body = await request.json().catch(() => null);
  const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 4000) : '';
  const status = body?.status;
  const allowed = ['in_progress','passed','changes_requested','blocked','skipped'];
  if (!body || !allowed.includes(status) || !message) {
    return NextResponse.json({ error: 'Provide a valid work-item status and an explanatory message.' }, { status: 400 });
  }
  try {
    const client = db();
    const { data: task } = await client.from('ai_manager_tasks').select('id,status')
      .eq('id', taskId).maybeSingle();
    if (!task) return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    const { data: item, error: itemError } = await client.from('ai_manager_work_items')
      .select('id,role_key,status,attempt').eq('id', body.work_item_id).eq('task_id', taskId).single();
    if (itemError || !item) return NextResponse.json({ error: 'Work item not found.' }, { status: 404 });
    const evidence = Array.isArray(body.evidence) ? body.evidence.filter((v: unknown) => typeof v === 'string').slice(0, 20) : [];
    const result = typeof body.result === 'string' ? body.result.slice(0, 12000) : null;
    if (item.role_key === 'testing' && status === 'passed') {
      const hasPlaywright = evidence.some((value: string) => /^playwright:/i.test(value));
      const hasPostman = evidence.some((value: string) => /^postman:/i.test(value));
      if (!hasPlaywright || !hasPostman) {
        return NextResponse.json({ error: 'Testing can pass only with both Playwright: and Postman: evidence references.' }, { status: 422 });
      }
    }
    if (item.role_key === 'review' && status === 'passed' && !result) {
      return NextResponse.json({ error: 'Independent review must include a written review result.' }, { status: 422 });
    }
    if (item.role_key === 'verification' && status === 'passed') {
      const { data: requiredItems, error: requiredError } = await client.from('ai_manager_work_items')
        .select('role_key,status').eq('task_id', taskId);
      if (requiredError) throw requiredError;
      const requiredRoles = ['main_manager','sub_manager','implementation','testing','review','verification'];
      const incomplete = requiredItems?.filter(v => requiredRoles.includes(v.role_key) && v.role_key !== 'verification' && !['passed','skipped'].includes(v.status));
      if (incomplete?.length) {
        return NextResponse.json({ error: 'Final verification is blocked until implementation, Playwright/Postman testing and independent review are passed.' }, { status: 409 });
      }
    }
    const { error: updateError } = await client.from('ai_manager_work_items').update({
      status, result, evidence, updated_at: new Date().toISOString(),
      completed_at: ['passed','blocked','skipped'].includes(status) ? new Date().toISOString() : null
    }).eq('id', item.id);
    if (updateError) throw updateError;
    const { error: eventError } = await client.from('ai_manager_events').insert({
      task_id: taskId, work_item_id: item.id, actor_role: item.role_key,
      event_type: status, message, metadata: { evidence_count: evidence.length, attempt: item.attempt }
    });
    if (eventError) throw eventError;

    const { data: items, error: listError } = await client.from('ai_manager_work_items')
      .select('role_key,status').eq('task_id', taskId);
    if (listError) throw listError;
    const review = items?.find(v => v.role_key === 'review');
    const fixes = items?.find(v => v.role_key === 'feedback_fix');
    const verification = items?.find(v => v.role_key === 'verification');
    let nextStatus = 'in_progress';
    let nextStage = 'execution';
    if (items?.some(v => v.status === 'blocked')) { nextStatus = 'blocked'; nextStage = 'blocked'; }
    else if (verification?.status === 'passed' && items?.every(v => ['passed','skipped'].includes(v.status))) { nextStatus = 'completed'; nextStage = 'complete'; }
    else if (review?.status === 'changes_requested' || fixes?.status === 'in_progress') { nextStatus = 'fixing'; nextStage = 'feedback_and_fix'; }
    else if (review?.status === 'in_progress' || review?.status === 'passed') { nextStatus = 'review'; nextStage = 'independent_review'; }
    const { error: taskError } = await client.from('ai_manager_tasks').update({
      status: nextStatus, current_stage: nextStage, updated_at: new Date().toISOString()
    }).eq('id', taskId);
    if (taskError) throw taskError;
    return NextResponse.json({ ok: true, task_status: nextStatus, current_stage: nextStage });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not update work item.' }, { status: 503 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  const { taskId } = await context.params;
  try {
    const client = db();
    const { data: task, error: findError } = await client.from('ai_manager_tasks')
      .select('id,status').eq('id', taskId).eq('user_id', user.id).maybeSingle();
    if (findError) throw findError;
    if (!task) return NextResponse.json({ error: 'Task not found or you do not have permission to remove it.' }, { status: 404 });
    const { error: deleteError } = await client.from('ai_manager_tasks')
      .delete().eq('id', taskId).eq('user_id', user.id);
    if (deleteError) throw deleteError;
    return NextResponse.json({ ok: true, deleted_task_id: taskId });
  } catch (error) {
    console.error('[AI Manager] Failed to delete task:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not remove task.' }, { status: 503 });
  }
}
