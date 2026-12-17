import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const admins = (process.env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    if (!admins.includes(user.email.toLowerCase())) return NextResponse.json({ error: 'You do not have permission to view this page.' }, { status: 403 });
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ error: 'Admin analytics are not configured.' }, { status: 503 });
    const db = createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false } });
    const [users, generations] = await Promise.all([
      db.from('app_users').select('id', { count: 'exact', head: true }),
      db.from('ai_generations').select('id', { count: 'exact', head: true })
    ]);
    if (users.error) throw users.error;
    if (generations.error) throw generations.error;
    return NextResponse.json({ users: users.count ?? 0, generations: generations.count ?? 0 });
  } catch (error) {
    console.error('Admin overview error:', error);
    return NextResponse.json({ error: 'Could not load admin analytics.' }, { status: 500 });
  }
}
