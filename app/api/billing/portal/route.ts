import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';
import { getCreditSummary } from '@/lib/server-credits';
import { paddleApiRequest } from '@/lib/billing/paddle';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const entitlement = await getCreditSummary(user.id);
    if (!entitlement?.provider_customer_id || entitlement.provider !== 'paddle') {
      return NextResponse.json({ error: 'No Paddle billing account is linked to this workspace yet.' }, { status: 404 });
    }
    const data = await paddleApiRequest(
      `/customers/${encodeURIComponent(entitlement.provider_customer_id)}/portal-sessions`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    const url = data?.data?.urls?.general?.overview;
    if (typeof url !== 'string' || !url.startsWith('https://')) {
      throw new Error('Paddle did not return a valid customer portal link.');
    }
    return NextResponse.json({ url }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Billing portal error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not open billing management.' }, { status: 503 });
  }
}
