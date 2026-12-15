import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';

export const runtime = 'nodejs';

async function deleteStoredReceipt(url: string, key: string, path: string) {
  try {
    await fetch(url + '/storage/v1/object/payment-receipts', {
      method: 'DELETE',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ prefixes: [path] })
    });
  } catch (error) {
    console.error('Receipt cleanup failed:', error);
  }
}

export async function POST(req: Request) {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const auth = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');

  if (!url || !key || !anon || !auth) {
    return NextResponse.json({ error: 'Payment review database is not configured.' }, { status: 503 });
  }

  try {
    const form = await req.formData();
    const customer = String(form.get('customer') || '').trim().slice(0, 80);
    const transactionId = String(form.get('transactionId') || '').trim().slice(0, 100);
    const receipt = form.get('receipt');

    if (!customer || !transactionId || !(receipt instanceof File)) {
      return NextResponse.json({ error: 'Enter name, transaction reference and receipt image.' }, { status: 400 });
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(receipt.type) || receipt.size > 3 * 1024 * 1024) {
      return NextResponse.json({ error: 'Receipt must be JPG, PNG or WEBP and under 3 MB.' }, { status: 400 });
    }

    const identity = await fetch(url + '/auth/v1/user', {
      headers: { apikey: anon, Authorization: 'Bearer ' + auth },
      cache: 'no-store'
    });
    if (!identity.ok) {
      return NextResponse.json({ error: 'Please sign in before submitting payment.' }, { status: 401 });
    }
    const user = await identity.json();

    // Prevent repeated pending receipts from flooding manual bank review.
    const existingPending = await fetch(
      url + '/rest/v1/payment_reviews?user_id=eq.' + encodeURIComponent(user.id) +
      '&status=eq.pending&select=id&limit=1',
      {
        headers: { apikey: key, Authorization: 'Bearer ' + key },
        cache: 'no-store'
      }
    );
    if (!existingPending.ok) {
      return NextResponse.json({ error: 'Could not check your existing payment request.' }, { status: 503 });
    }
    const pendingRows = await existingPending.json();
    if (pendingRows.length > 0) {
      return NextResponse.json({
        error: 'You already have a payment waiting for review. Please check its status before submitting another receipt.'
      }, { status: 409 });
    }

    const paymentId = randomUUID();
    const extension = receipt.type === 'image/jpeg' ? 'jpg' : receipt.type === 'image/png' ? 'png' : 'webp';
    const receiptPath = user.id + '/' + paymentId + '.' + extension;
    const storageHeaders = {
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': receipt.type,
      'x-upsert': 'false'
    };

    const uploaded = await fetch(url + '/storage/v1/object/payment-receipts/' + receiptPath, {
      method: 'POST',
      headers: storageHeaders,
      body: await receipt.arrayBuffer()
    });
    if (!uploaded.ok) {
      console.error('Receipt storage failed:', await uploaded.text());
      return NextResponse.json({ error: 'Could not securely store the receipt image. Please try again.' }, { status: 503 });
    }

    const saved = await fetch(url + '/rest/v1/payment_reviews', {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify([{
        id: paymentId,
        user_id: user.id,
        customer_name: customer,
        transaction_reference: transactionId,
        receipt_path: receiptPath,
        amount: 2,
        currency: 'USD',
        status: 'pending'
      }])
    });

    if (!saved.ok) {
      console.error('Payment record insert failed:', await saved.text());
      await deleteStoredReceipt(url, key, receiptPath);
      return NextResponse.json({ error: 'Could not save payment status.' }, { status: 503 });
    }

    // Telegram is an optional notification channel. A temporary bot outage
    // must never erase a valid payment submission; admins can still review it
    // from the website dashboard.
    let telegramNotified = false;
    if (token && chatId) {
      const caption = [
        '🧾 AI_HUB PAYMENT REVIEW REQUEST',
        '',
        'Customer: ' + customer,
        'Transaction reference: ' + transactionId,
        'Payment ID: ' + paymentId,
        'Plan: $2 monthly subscription',
        'Status: Awaiting administrator verification',
        '',
        'Check the actual bank transaction before choosing an action.'
      ].join('\\n');
      const keyboard = {
        inline_keyboard: [[
          { text: '✅ Approve payment', callback_data: 'pay:approve:' + paymentId },
          { text: '❌ Reject payment', callback_data: 'pay:reject:' + paymentId }
        ]]
      };
      try {
        const telegramBody = new FormData();
        telegramBody.set('chat_id', chatId);
        telegramBody.set('photo', new Blob([await receipt.arrayBuffer()], { type: receipt.type }), receipt.name || 'receipt');
        telegramBody.set('caption', caption);
        telegramBody.set('reply_markup', JSON.stringify(keyboard));
        const sent = await fetch('https://api.telegram.org/bot' + token + '/sendPhoto', {
          method: 'POST',
          body: telegramBody,
          signal: AbortSignal.timeout(10000)
        });
        const telegramResult = await sent.json();
        telegramNotified = sent.ok && telegramResult.ok === true;
        if (!telegramNotified) console.error('Telegram receipt notification failed:', telegramResult);
      } catch (telegramError) {
        console.error('Telegram receipt notification unavailable:', telegramError);
      }
    } else {
      console.warn('Telegram notification skipped: TELEGRAM_TOKEN or TELEGRAM_CHAT_ID is missing.');
    }

    return NextResponse.json({
      success: true,
      paymentId,
      telegramNotified,
      message: telegramNotified
        ? 'Receipt submitted successfully and Telegram admin notified.'
        : 'Receipt submitted successfully. Telegram notification is unavailable; an administrator can review it on the website.'
    });
  } catch (error) {
    console.error('Payment submission error:', error);
    return NextResponse.json({ error: 'Payment submission failed.' }, { status: 500 });
  }
}
