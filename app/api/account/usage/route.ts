import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';
import { getCreditSummary } from '@/lib/server-credits';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ error: 'Usage tracking is not configured.' }, { status: 503 });
    const db = createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false } });
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    const [usage, credits] = await Promise.all([
      db.from('ai_generations').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', start.toISOString()),
      getCreditSummary(user.id)
    ]);
    if (usage.error) throw usage.error;
    if (!credits) return NextResponse.json({ error: 'Credit plan is not initialized. Ask the administrator to apply the subscription migration.' }, { status: 503 });
    return NextResponse.json({
      monthToDate: usage.count ?? 0,
      periodStart: credits.period_start,
      periodEnd: credits.period_end,
      plan: credits.plan,
      subscriptionStatus: credits.status,
      monthlyCredits: credits.monthly_credits,
      creditsRemaining: credits.credits_remaining,
      limitsActive: true,
      billingPortalAvailable: credits.provider === 'paddle' && Boolean(credits.provider_customer_id)
    });
  } catch (error) {
    console.error('Usage overview error:', error);
    return NextResponse.json({ error: 'Could not load usage and credit information.' }, { status: 503 });
  }
}
