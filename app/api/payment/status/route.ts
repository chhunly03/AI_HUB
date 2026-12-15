import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') || '';
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!token || !url || !serviceKey || !anonKey) {
    return NextResponse.json({ error: 'Please sign in' }, { status: 401 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid payment ID' }, { status: 400 });
  }

  const identity = await fetch(url + '/auth/v1/user', {
    headers: { apikey: anonKey, Authorization: 'Bearer ' + token },
    cache: 'no-store'
  });
  if (!identity.ok) return NextResponse.json({ error: 'Please sign in' }, { status: 401 });
  const user = await identity.json();

  const response = await fetch(
    url + '/rest/v1/payment_reviews?id=eq.' + id + '&user_id=eq.' + user.id + '&select=id,status,reviewed_at',
    { headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey }, cache: 'no-store' }
  );
  if (!response.ok) return NextResponse.json({ error: 'Could not load payment status' }, { status: 502 });
  const rows = await response.json();
  if (!rows.length) return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
  return NextResponse.json(rows[0]);
}
