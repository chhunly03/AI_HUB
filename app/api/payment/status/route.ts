import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

// Payment IDs are cryptographically random UUIDs and act as unguessable guest lookup tokens.
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') || '';
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'Payment review is not configured.' }, { status: 503 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid payment ID.' }, { status: 400 });
  }

  const response = await fetch(
    url + '/rest/v1/payment_reviews?id=eq.' + encodeURIComponent(id) + '&select=id,status,reviewed_at,created_at&limit=1',
    { headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey }, cache: 'no-store' }
  );
  if (!response.ok) return NextResponse.json({ error: 'Could not load payment status.' }, { status: 502 });
  const rows = await response.json();
  if (!rows.length) return NextResponse.json({ error: 'Payment not found.' }, { status: 404 });
  return NextResponse.json(rows[0], { headers: { 'Cache-Control': 'no-store' } });
}
