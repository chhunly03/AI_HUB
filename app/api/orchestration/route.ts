import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const service = () => process.env.FUTURE_ZONES_AI_URL?.replace(/\/$/, '');
const internalKey = () => process.env.ORCHESTRATION_API_KEY;

async function proxy(path: string, init?: RequestInit) {
  const base = service();
  const key = internalKey();
  if (!base || !key) return NextResponse.json({ error: 'AI orchestration service is not configured.' }, { status: 503 });
  try {
    const response = await fetch(base + '/v1/orchestration' + path, {
      ...init, cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: { 'X-Orchestration-Key': key, ...(init?.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Orchestration service unavailable.' }, { status: 502 });
  }
}

export async function GET(request: Request) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: 'Sign in to access AI Manager.' }, { status: 401 });
  const url = new URL(request.url);
  const taskId = url.searchParams.get('taskId');
  return proxy(taskId ? '/tasks/' + encodeURIComponent(taskId) : '/tasks');
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to assign tasks to AI Manager.' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'A valid JSON request is required.' }, { status: 400 });
  if (body.action && typeof body.task_id === 'string') {
    const { task_id, ...action } = body;
    return proxy('/tasks/' + encodeURIComponent(task_id) + '/actions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action)
    });
  }
  return proxy('/tasks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, created_by: user.email })
  });
}
