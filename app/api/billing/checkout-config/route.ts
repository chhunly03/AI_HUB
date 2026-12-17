import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';
import { getBillingProviderConfig } from '@/lib/billing/provider';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Please sign in before choosing a paid plan.' }, { status: 401 });
  const config = getBillingProviderConfig();
  const enabled = config.provider === 'paddle'
    && config.paddle.ready
    && Boolean(process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN);
  return NextResponse.json({
    enabled,
    environment: config.environment,
    clientToken: enabled ? process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN : null,
    prices: enabled ? {
      pro: process.env.PADDLE_PRO_PRICE_ID,
      business: process.env.PADDLE_BUSINESS_PRICE_ID || null,
    } : null,
    email: user.email,
    userId: user.id,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
