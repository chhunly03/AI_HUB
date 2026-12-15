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
    url + '/rest/v1/payment_reviews?select=id,user_id,customer_name,transaction_reference,receipt_path,amount,currency,status,created_at,reviewed_at&order=created_at.desc&limit=100',
    { headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey }, cache: 'no-store' }
  );
  if (!response.ok) return NextResponse.json({ error: 'Could not load reviews' }, { status: 502 });
  const rows = await response.json();
  const payments = await Promise.all(rows.map(async (payment: any) => {
    if (!payment.receipt_path) return { ...payment, receiptUrl: null };
    try {
      const objectPath = String(payment.receipt_path).split('/').map(encodeURIComponent).join('/');
      const signed = await fetch(
        url + '/storage/v1/object/sign/payment-receipts/' + objectPath,
        {
          method: 'POST',
          headers: {
            apikey: serviceKey,
            Authorization: 'Bearer ' + serviceKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ expiresIn: 900 }),
          cache: 'no-store'
        }
      );
      if (!signed.ok) return { ...payment, receiptUrl: null };
      const result = await signed.json();
      const signedPath = result.signedURL || result.signedUrl;
      const receiptUrl = typeof signedPath === 'string'
        ? (signedPath.startsWith('http') ? signedPath : url + '/storage/v1' + (signedPath.startsWith('/') ? signedPath : '/' + signedPath))
        : null;
      return { ...payment, receiptUrl };
    } catch {
      return { ...payment, receiptUrl: null };
    }
  }));
  return NextResponse.json({ payments });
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

  const response = await fetch(url + '/rest/v1/rpc/review_payment', {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      p_payment_id: paymentId,
      p_action: action,
      p_admin_user_id: adminId,
      p_telegram_user_id: null
    }),
    cache: 'no-store'
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error('Atomic payment review failed:', detail);
    return NextResponse.json({ error: 'Could not complete payment review. Confirm the database migration is installed.' }, { status: 409 });
  }
  const rows = await response.json();
  return NextResponse.json({
    success: true,
    status: rows[0]?.review_status,
    paidUntil: rows[0]?.premium_until || null
  });
}
