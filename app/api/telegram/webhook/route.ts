import { NextResponse } from 'next/server';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!webhookSecret || req.headers.get('x-telegram-bot-api-secret-token') !== webhookSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = process.env.TELEGRAM_TOKEN;
  const destination = process.env.TELEGRAM_CHAT_ID;
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !destination || !url || !serviceKey) {
    return NextResponse.json({ error: 'Review configuration missing.' }, { status: 503 });
  }

  const update = await req.json();
  const query = update.callback_query;
  if (!query) return NextResponse.json({ ok: true });

  const message = query.message;
  const parts = String(query.data || '').split(':');
  const action = parts[1];
  const paymentId = parts[2];
  const validAction =
    String(message?.chat?.id) === destination &&
    parts[0] === 'pay' &&
    ['approve', 'reject'].includes(action) &&
    /^[0-9a-f-]{36}$/i.test(paymentId || '');

  const answer = async (text: string, showAlert = false) =>
    fetch('https://api.telegram.org/bot' + token + '/answerCallbackQuery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: query.id, text, show_alert: showAlert })
    });

  if (!validAction) {
    await answer('Invalid payment action.', true);
    return NextResponse.json({ ok: true });
  }

  // A private admin chat is the configured destination itself. For group
  // destinations, additionally verify that the clicker is a group admin.
  const isPrivateAdmin = message.chat.type === 'private' && String(query.from.id) === destination;
  if (!isPrivateAdmin) {
    const memberResponse = await fetch(
      'https://api.telegram.org/bot' + token + '/getChatMember?chat_id=' +
      encodeURIComponent(destination) + '&user_id=' + encodeURIComponent(String(query.from.id))
    );
    const memberData = await memberResponse.json();
    if (!memberResponse.ok || !memberData.ok ||
        !['creator', 'administrator'].includes(memberData.result?.status)) {
      await answer('Only the configured Telegram admin can review payments.', true);
      return NextResponse.json({ ok: true });
    }
  }

  const paymentResponse = await fetch(
    url + '/rest/v1/payment_reviews?id=eq.' + encodeURIComponent(paymentId) +
    '&status=eq.pending&select=user_id,customer_name,transaction_reference,amount,currency',
    { headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey } }
  );
  const payments = await paymentResponse.json();
  if (!paymentResponse.ok || !payments.length) {
    await answer('Payment not found or already reviewed.', true);
    return NextResponse.json({ ok: true });
  }

  const payment = payments[0];
  const status = action === 'approve' ? 'approved' : 'rejected';
  const now = new Date();
  const paidUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  // Conditional update prevents a second click or webhook retry from
  // approving/rejecting the same pending payment twice.
  const updateResponse = await fetch(
    url + '/rest/v1/payment_reviews?id=eq.' + encodeURIComponent(paymentId) + '&status=eq.pending',
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify({
        status,
        reviewed_by_telegram_id: String(query.from.id),
        reviewed_at: now.toISOString()
      })
    }
  );
  const updatedRows = await updateResponse.json();
  if (!updateResponse.ok || !updatedRows.length) {
    await answer('This payment was already reviewed or could not be updated.', true);
    return NextResponse.json({ ok: true });
  }

  const subscriptionResponse = await fetch(url + '/rest/v1/subscriptions?on_conflict=user_id', {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{
      user_id: payment.user_id,
      status: action === 'approve' ? 'active' : 'trial',
      plan: action === 'approve' ? 'premium' : 'free',
      paid_until: action === 'approve' ? paidUntil : null,
      updated_at: now.toISOString()
    }])
  });

  if (!subscriptionResponse.ok) {
    console.error('Subscription update failed:', await subscriptionResponse.text());
    await answer('Payment decision saved, but website access update failed. Contact support.', true);
    return NextResponse.json({ error: 'Subscription update failed.' }, { status: 502 });
  }

  const caption = String(message.caption || '')
    .replace(/Status: .*/, 'Status: ' + status.toUpperCase() + ' by administrator');
  await fetch('https://api.telegram.org/bot' + token + '/editMessageCaption', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: destination,
      message_id: message.message_id,
      caption,
      reply_markup: { inline_keyboard: [] }
    })
  });

  await answer(action === 'approve'
    ? 'Approved. Premium access enabled for 30 days.'
    : 'Rejected. Customer remains on the free trial.');
  return NextResponse.json({ ok: true, paymentId, status });
}
