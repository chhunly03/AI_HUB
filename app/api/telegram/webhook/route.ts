import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const supplied = req.headers.get('x-telegram-bot-api-secret-token');
  if (!secret || supplied !== secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const token = process.env.TELEGRAM_TOKEN;
  const groupId = process.env.TELEGRAM_CHAT_ID;
  const adminId = process.env.TELEGRAM_ADMIN_USER_ID;
  if (!token || !groupId || !adminId) return NextResponse.json({ error: 'Telegram review is not configured.' }, { status: 503 });

  const update = await req.json();
  const query = update.callback_query;
  if (!query) return NextResponse.json({ ok: true });
  const actorId = String(query.from?.id || '');
  const message = query.message;
  const data = String(query.data || '');
  const [prefix, action] = data.split(':');
  if (String(message?.chat?.id) !== groupId || actorId !== adminId || prefix !== 'pay' || !['approve','reject'].includes(action)) {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: query.id, text: 'You are not authorized to review this payment.' , show_alert: true })
    });
    return NextResponse.json({ ok: true });
  }

  const approved = action === 'approve';
  const caption = String(message.caption || '').replace(/Status: .*/, `Status: ${approved ? 'APPROVED by administrator' : 'REJECTED by administrator'}`);
  const call = await fetch(`https://api.telegram.org/bot${token}/editMessageCaption`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: groupId, message_id: message.message_id, caption, reply_markup: { inline_keyboard: [] } })
  });
  const result = await call.json();
  await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: query.id, text: approved ? 'Marked approved. Confirm bank transaction separately.' : 'Marked rejected.' })
  });
  if (!call.ok || !result.ok) console.error('Telegram review update failed', result);
  return NextResponse.json({ ok: true });
}
