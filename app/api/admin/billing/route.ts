import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

function isAdmin(email: string) {
  const allowlist = (process.env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  return allowlist.includes(email.toLowerCase());
}

function dbClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Admin billing is not configured.');
  return createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false } });
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    if (!isAdmin(user.email)) return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    const db = dbClient();
    const { data, error } = await db.from('app_users')
      .select('id,email,created_at,app_entitlements(plan,status,monthly_credits,credits_remaining)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return NextResponse.json({ users: data ?? [] });
  } catch (error) {
    console.error('Admin billing list error:', error);
    return NextResponse.json({ error: 'Could not load account entitlements. Ensure the subscription migration has been applied.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    if (!isAdmin(user.email)) return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    const body = await request.json().catch(() => null) as null | {
      action?: string; userId?: string; amount?: number; description?: string; plan?: string; status?: string;
    };
    if (!body?.userId || !/^[0-9a-f-]{36}$/i.test(body.userId)) return NextResponse.json({ error: 'A valid account ID is required.' }, { status: 400 });
    const db = dbClient();
    if (body.action === 'adjust_credits') {
      const amount = Number(body.amount);
      if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) return NextResponse.json({ error: 'Credit adjustment must be a non-zero whole number within 100,000.' }, { status: 400 });
      const { data, error } = await db.rpc('admin_adjust_ai_credits', { p_user_id: body.userId, p_amount: amount, p_description: (body.description || 'Admin credit adjustment').slice(0, 240) });
      if (error) throw error;
      return NextResponse.json({ result: Array.isArray(data) ? data[0] : data });
    }
    if (body.action === 'set_plan') {
      if (!['free','pro','business'].includes(body.plan || '') || !['active','past_due','cancelled','suspended'].includes(body.status || 'active')) {
        return NextResponse.json({ error: 'Choose a valid plan and subscription status.' }, { status: 400 });
      }
      const { data, error } = await db.rpc('admin_set_ai_plan', { p_user_id: body.userId, p_plan: body.plan, p_status: body.status || 'active' });
      if (error) throw error;
      return NextResponse.json({ result: Array.isArray(data) ? data[0] : data });
    }
    return NextResponse.json({ error: 'Unknown admin billing action.' }, { status: 400 });
  } catch (error) {
    console.error('Admin billing action error:', error);
    return NextResponse.json({ error: 'The admin action could not be completed. Confirm the subscription migration is applied.' }, { status: 503 });
  }
}
