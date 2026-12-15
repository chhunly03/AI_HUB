import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const configuredSecret = process.env.PAYMENT_CONFIRM_SECRET;
  const suppliedSecret = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');

  if (!configuredSecret || !suppliedSecret || suppliedSecret !== configuredSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_GROUP_CHAT_ID;
  if (!botToken || !chatId) {
    return NextResponse.json({ error: 'Telegram is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_GROUP_CHAT_ID.' }, { status: 503 });
  }

  try {
    const body = await req.json();
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    const amount = typeof body.amount === 'string' || typeof body.amount === 'number' ? String(body.amount) : '';
    const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
    const customer = typeof body.customer === 'string' ? body.customer.trim().slice(0, 100) : 'Not provided';

    if (!transactionId || !amount || !/^\d+(\.\d{1,2})?$/.test(amount) || !/^[A-Z]{3}$/.test(currency)) {
      return NextResponse.json({ error: 'Provide a valid transactionId, amount and ISO currency code.' }, { status: 400 });
    }

    const message = [
      '✅ AI_HUB PAYMENT CONFIRMED',
      '',
      `Amount: ${amount} ${currency}`,
      `Transaction: ${transactionId}`,
      `Customer: ${customer || 'Not provided'}`,
      'Plan: Monthly subscription',
      'Status: Manually verified by administrator'
    ].join('\n');

    const telegramResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: message, disable_web_page_preview: true })
    });
    const telegramData = await telegramResponse.json();

    if (!telegramResponse.ok || !telegramData?.ok) {
      console.error('Telegram notification failed:', telegramData);
      return NextResponse.json({ error: 'Telegram notification failed.' }, { status: 502 });
    }

    return NextResponse.json({ success: true, message: 'Payment confirmation notification sent.' });
  } catch (error) {
    console.error('Payment confirmation error:', error);
    return NextResponse.json({ error: 'Invalid request or notification error.' }, { status: 400 });
  }
}
