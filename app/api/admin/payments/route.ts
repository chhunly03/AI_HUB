import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

async function isAdmin(req: Request): Promise<boolean> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const adminId = process.env.ADMIN_USER_ID;
  if (!token || !url || !anonKey || !adminId) return false;

  const response = await fetch(url + '/auth/v1/user', {
    headers: { apikey: anonKey, Authorization: 'Bearer ' + token },
    cache: 'no-store'
  });
  if (!response.ok) return false;
  const user = await response.json();
  return user.id === adminId;
}

export async function GET(req: Request) {
  if (!await isAdmin(req)) {
    return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  }
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'Payment review is not configured' }, { status: 503 });
  }

  const response = await fetch(
    url + '/rest/v1/payment_reviews?select=id,user_id,customer_name,transaction_reference,amount,currency,status,created_at,reviewed_at&order=created_at.desc&limit=100',
    { headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey }, cache: 'no-store' }
  );
  if (!response.ok) return NextResponse.json({ error: 'Could not load reviews' }, { status: 502 });
  return NextResponse.json({ payments: await response.json() });
}

export async function POST(req: Request) {
  if (!await isAdmin(req)) {
    return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  }

  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const adminId = process.env.ADMIN_USER_ID;
  if (!url || !serviceKey || !adminId) {
    return NextResponse.json({ error: 'Payment review is not configured' }, { status: 503 });
  }

  let body: { paymentId?: string; action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const paymentId = String(body.paymentId || '');
  const action = String(body.action || '');
  if (!/^[0-9a-f-]{36}$/i.test(paymentId) || !['approve', 'reject'].includes(action)) {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }

  const headers = {
    apikey: serviceKey,
    Authorization: 'Bearer ' + serviceKey,
    'Content-Type': 'application/json'
  };
  const lookup = await fetch(
    url + '/rest/v1/payment_reviews?id=eq.' + paymentId + '&status=eq.pending&select=user_id',
    { headers, cache: 'no-store' }
  );
  if (!lookup.ok) return NextResponse.json({ error: 'Could not load payment' }, { status: 502 });
  const rows = await lookup.json();
  if (!rows.length) return NextResponse.json({ error: 'Payment already reviewed or not found' }, { status: 409 });

  const now = new Date();
  const approved = action === 'approve';
  const paidUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  // Claim the pending review once so repeated clicks cannot process it twice.
  const update = await fetch(
    url + '/rest/v1/payment_reviews?id=eq.' + paymentId + '&status=eq.pending',
    {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify({
        status: approved ? 'approved' : 'rejected',
        reviewed_by_admin_user_id: adminId,
        reviewed_at: now.toISOString()
      })
    }
  );
  if (!update.ok) return NextResponse.json({ error: 'Could not save review decision' }, { status: 502 });
  const changed = await update.json();
  if (!changed.length) return NextResponse.json({ error: 'Payment was already reviewed' }, { status: 409 });

  const subscription = await fetch(url + '/rest/v1/subscriptions?on_conflict=user_id', {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{
      user_id: rows[0].user_id,
      status: approved ? 'active' : 'trial',
      plan: approved ? 'premium' : 'free',
      paid_until: approved ? paidUntil : null,
      updated_at: now.toISOString()
    }])
  });
  if (!subscription.ok) {
    console.error('Subscription update failed:', await subscription.text());
    return NextResponse.json({
      error: 'Decision was saved, but the subscription update failed. Please retry the subscription update.'
    }, { status: 502 });
  }

  return NextResponse.json({
    success: true,
    status: approved ? 'approved' : 'rejected',
    paidUntil: approved ? paidUntil : null
  });
}
