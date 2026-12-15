import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return NextResponse.json({ error: 'Payment review is not configured yet.' }, { status: 503 });

  try {
    const form = await req.formData();
    const customer = String(form.get('customer') || '').trim().slice(0, 80);
    const transactionId = String(form.get('transactionId') || '').trim().slice(0, 100);
    const receipt = form.get('receipt');
    if (!customer || !transactionId || !(receipt instanceof File)) {
      return NextResponse.json({ error: 'Enter your name, transaction reference and receipt image.' }, { status: 400 });
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(receipt.type) || receipt.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Receipt must be JPG, PNG or WEBP and no larger than 5 MB.' }, { status: 400 });
    }

    const caption = [
      '🧾 AI_HUB PAYMENT REVIEW REQUEST',
      '',
      `Customer: ${customer}`,
      `Transaction reference: ${transactionId}`,
      'Plan: $2 monthly subscription',
      'Status: Awaiting administrator verification',
      '',
      'Check the actual bank transaction before choosing an action.'
    ].join('\n');
    const keyboard = { inline_keyboard: [[
      { text: '✅ Approve payment', callback_data: `pay:approve:${transactionId.slice(0,40)}` },
      { text: '❌ Reject payment', callback_data: `pay:reject:${transactionId.slice(0,40)}` }
    ]] };
    const body = new FormData();
    body.set('chat_id', chatId);
    body.set('photo', new Blob([await receipt.arrayBuffer()], { type: receipt.type }), receipt.name || 'receipt');
    body.set('caption', caption);
    body.set('reply_markup', JSON.stringify(keyboard));
    const sent = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body });
    const result = await sent.json();
    if (!sent.ok || !result.ok) {
      console.error('Telegram sendPhoto failed', result);
      return NextResponse.json({ error: 'Could not send receipt to the review group.' }, { status: 502 });
    }
    return NextResponse.json({ success: true, message: 'Receipt sent to the administrator for review.' });
  } catch (error) {
    console.error('Payment proof submission failed', error);
    return NextResponse.json({ error: 'Could not submit payment proof.' }, { status: 400 });
  }
}
