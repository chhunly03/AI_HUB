import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ error: 'Usage tracking is not configured.' }, { status: 503 });
    const db = createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false, autoRefreshToken: false } });
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    const usage = await db.from('ai_generations').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).gte('created_at', start.toISOString());
    if (usage.error) throw usage.error;
    return NextResponse.json({
      monthToDate: usage.count ?? 0,
      access: 'free',
      limitsActive: false,
      billingEnabled: false
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Usage overview error:', error);
    return NextResponse.json({ error: 'Could not load usage information.' }, { status: 503 });
  }
}
