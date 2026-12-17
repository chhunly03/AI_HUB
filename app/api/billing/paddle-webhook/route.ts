import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { paddlePlanForPrice, verifyPaddleSignature } from '@/lib/billing/paddle';

export const runtime = 'nodejs';

function database() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Billing database is not configured.');
  return createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifyPaddleSignature(rawBody, request.headers.get('Paddle-Signature'))) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  try {
    const event = JSON.parse(rawBody);
    const eventId = event?.event_id;
    const eventType = event?.event_type;
    const data = event?.data;
    if (typeof eventId !== 'string' || typeof eventType !== 'string' || !data) {
      return NextResponse.json({ error: 'Invalid Paddle event payload.' }, { status: 400 });
    }

    const db = database();
    if (eventType === 'transaction.completed') {
      const userId = data?.custom_data?.user_id;
      const subscriptionId = data?.subscription_id;
      const customerId = data?.customer_id;
      const priceId = data?.items?.[0]?.price?.id || data?.items?.[0]?.price_id;
      const plan = typeof priceId === 'string' ? paddlePlanForPrice(priceId) : null;
      const periodStart = data?.billing_period?.starts_at;
      const periodEnd = data?.billing_period?.ends_at;
      if (typeof userId !== 'string' || typeof subscriptionId !== 'string' || typeof customerId !== 'string' || !plan || !periodStart || !periodEnd) {
        console.error('Paddle transaction completed without required subscription metadata:', eventId);
        return NextResponse.json({ error: 'Subscription metadata is incomplete; event was not applied.' }, { status: 422 });
      }
      const { error } = await db.rpc('apply_paddle_paid_event', {
        p_event_id: eventId,
        p_user_id: userId,
        p_plan: plan,
        p_customer_id: customerId,
        p_subscription_id: subscriptionId,
        p_period_start: periodStart,
        p_period_end: periodEnd,
      });
      if (error) throw error;
    } else if (eventType === 'subscription.canceled' || eventType === 'subscription.past_due') {
      const subscriptionId = data?.id;
      if (typeof subscriptionId !== 'string') return NextResponse.json({ error: 'Subscription ID is missing.' }, { status: 400 });
      const { error } = await db.rpc('apply_paddle_status_event', {
        p_event_id: eventId,
        p_subscription_id: subscriptionId,
        p_status: eventType === 'subscription.canceled' ? 'cancelled' : 'past_due',
      });
      if (error) throw error;
    } else {
      // Acknowledge other event types; only verified, supported events change entitlements.
      return NextResponse.json({ received: true, ignored: true });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Paddle webhook processing error:', error);
    return NextResponse.json({ error: 'Webhook processing failed. Paddle may retry this event.' }, { status: 500 });
  }
}
