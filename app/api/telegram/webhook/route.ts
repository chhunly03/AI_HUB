import { NextResponse } from 'next/server';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!webhookSecret || req.headers.get('x-telegram-bot-api-secret-token') !== webhookSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = process.env.TELEGRAM_TOKEN;
  const destination = process.env.TELEGRAM_CHAT_ID;\n  const adminId = process.env.TELEGRAM_ADMIN_USER_ID;
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !destination || !adminId || !url || !serviceKey) {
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

  const reviewResponse = await fetch(url + '/rest/v1/rpc/review_payment', {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      p_payment_id: paymentId,
      p_action: action,
      p_admin_user_id: null,
      p_telegram_user_id: String(query.from.id)
    })
  });
  if (!reviewResponse.ok) {
    await answer('Payment already reviewed or database update failed.', true);
    return NextResponse.json({ error: 'Payment review failed.' }, { status: 409 });
  }
  const reviewedRows = await reviewResponse.json();
  const status = reviewedRows[0]?.review_status;
  const paidUntil = reviewedRows[0]?.premium_until || null;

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
