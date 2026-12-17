import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';
import { getBillingProviderConfig } from '@/lib/billing/provider';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Please sign in before choosing a paid plan.' }, { status: 401 });

  const config = getBillingProviderConfig();
  const missing: string[] = [];
  if (config.provider !== 'paddle') missing.push('BILLING_PROVIDER must be paddle');
  if (!process.env.PADDLE_API_KEY) missing.push('PADDLE_API_KEY');
  if (!process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN) missing.push('NEXT_PUBLIC_PADDLE_CLIENT_TOKEN');
  if (!process.env.PADDLE_WEBHOOK_SECRET) missing.push('PADDLE_WEBHOOK_SECRET');
  if (!process.env.PADDLE_PRO_PRICE_ID) missing.push('PADDLE_PRO_PRICE_ID');

  const enabled = missing.length === 0;
  return NextResponse.json({
    enabled,
    environment: config.environment,
    missing,
    clientToken: enabled ? process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN : null,
    prices: enabled ? {
      pro: process.env.PADDLE_PRO_PRICE_ID,
      business: process.env.PADDLE_BUSINESS_PRICE_ID || null,
    } : null,
    email: user.email,
    userId: user.id,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
