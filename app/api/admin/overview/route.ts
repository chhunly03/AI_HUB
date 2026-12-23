import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const admins = (process.env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    if (!admins.includes(user.email.toLowerCase())) return NextResponse.json({ error: 'You do not have permission to view this page.' }, { status: 403 });
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ error: 'Admin analytics are not configured.' }, { status: 503 });
    const db = createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false, autoRefreshToken: false } });

    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const sevenDaysAgo = new Date(todayStart.getTime() - 6 * 86400000);
    const dailyQueries = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(sevenDaysAgo.getTime() + index * 86400000);
      const next = new Date(day.getTime() + 86400000);
      return db.from('ai_generations').select('id', { count: 'exact', head: true })
        .gte('created_at', day.toISOString()).lt('created_at', next.toISOString());
    });

    const [users, generations, newUsers, generationsToday, generationsThisMonth, entitlements, ...daily] = await Promise.all([
      db.from('app_users').select('id', { count: 'exact', head: true }),
      db.from('ai_generations').select('id', { count: 'exact', head: true }),
      db.from('app_users').select('id', { count: 'exact', head: true }).gte('created_at', monthStart.toISOString()),
      db.from('ai_generations').select('id', { count: 'exact', head: true }).gte('created_at', todayStart.toISOString()),
      db.from('ai_generations').select('id', { count: 'exact', head: true }).gte('created_at', monthStart.toISOString()),
      db.from('app_entitlements').select('plan,status,monthly_credits,credits_remaining').limit(10000),
      ...dailyQueries
    ]);
    for (const result of [users, generations, newUsers, generationsToday, generationsThisMonth, entitlements, ...daily]) {
      if (result.error) throw result.error;
    }
    const plans = { free: 0, pro: 0, business: 0, other: 0 };
    let activePaidAccounts = 0;
    let creditsRemaining = 0;
    for (const item of entitlements.data ?? []) {
      const plan = String(item.plan || 'other').toLowerCase();
      if (plan in plans) plans[plan as keyof typeof plans] += 1;
      else plans.other += 1;
      if (item.status === 'active' && plan !== 'free') activePaidAccounts += 1;
      creditsRemaining += Number(item.credits_remaining || 0);
    }
    const recentActivity = daily.map((item, index) => ({
      date: dateKey(new Date(sevenDaysAgo.getTime() + index * 86400000)),
      generations: item.count ?? 0
    }));
    return NextResponse.json({
      users: users.count ?? 0,
      generations: generations.count ?? 0,
      newUsersThisMonth: newUsers.count ?? 0,
      generationsToday: generationsToday.count ?? 0,
      generationsThisMonth: generationsThisMonth.count ?? 0,
      activePaidAccounts,
      creditsRemaining,
      plans,
      recentActivity
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    return NextResponse.json({ error: 'Could not load admin analytics. Confirm the subscription migration is applied.' }, { status: 500 });
  }
}
