import 'server-only';

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

function database() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Credit system is not configured.');
  return createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type CreditReservation = {
  userId: string;
  requestId: string;
  plan: string;
  creditsRemaining: number;
  monthlyCredits: number;
};

export async function reserveCreditForCurrentUser(): Promise<CreditReservation | null> {
  const user = await getCurrentUser();
  // Preserve the existing account-free guest generation path. Registered accounts
  // use the enforced monthly credit ledger.
  if (!user) return null;
  const requestId = randomUUID();
  const { data, error } = await database().rpc('reserve_ai_credit', { p_user_id: user.id, p_request_id: requestId });
  if (error) {
    console.error('Credit reservation failed:', error);
    throw new Error('Credit system is not ready. Please contact the administrator.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.allowed) {
    const issue = row?.reason === 'insufficient_credits'
      ? 'You have used all your monthly AI credits. Upgrade your plan or wait for your monthly renewal.'
      : row?.reason === 'subscription_expired'
        ? 'Your paid subscription period has ended. Renew your plan to continue generating.'
        : 'Your subscription is not active. Please contact support.';
    const error = new Error(issue);
    (error as Error & { code?: string; creditsRemaining?: number }).code = row?.reason || 'credit_denied';
    (error as Error & { code?: string; creditsRemaining?: number }).creditsRemaining = Number(row?.credits_remaining ?? 0);
    throw error;
  }
  return {
    userId: user.id,
    requestId,
    plan: row.plan,
    creditsRemaining: Number(row.credits_remaining),
    monthlyCredits: Number(row.monthly_credits)
  };
}

export async function refundCredit(reservation: CreditReservation | null) {
  if (!reservation) return;
  const { error } = await database().rpc('refund_ai_credit', {
    p_user_id: reservation.userId,
    p_request_id: reservation.requestId
  });
  if (error) console.error('Could not refund failed generation credit:', error);
}

export async function getCreditSummary(userId: string) {
  const { data, error } = await database().from('app_entitlements')
    .select('plan,status,monthly_credits,credits_remaining,period_start,period_end,provider,provider_customer_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return data;
}
