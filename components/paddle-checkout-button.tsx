'use client';

import Script from 'next/script';
import { useState } from 'react';

declare global {
  interface Window {
    Paddle?: {
      Environment: { set: (environment: 'sandbox' | 'production') => void };
      Initialize: (options: { token: string; eventCallback?: (event: any) => void }) => void;
      Checkout: { open: (options: any) => void };
    };
  }
}

type Plan = 'pro' | 'business';
let paddleInitialized = false;

export default function PaddleCheckoutButton({ plan, label }: { plan: Plan; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function checkout() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/billing/checkout-config', { cache: 'no-store' });
      const config = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) window.location.assign('/account');
        throw new Error(config.error || 'Paid checkout is not configured yet.');
      }
      if (!config.enabled || !window.Paddle) throw new Error('Paid checkout is not ready. The administrator must finish Paddle setup.');
      const priceId = config.prices?.[plan];
      if (typeof priceId !== 'string' || !priceId.startsWith('pri_')) throw new Error('This plan does not have a valid Paddle price configured.');
      if (!paddleInitialized) {
        if (config.environment === 'sandbox') window.Paddle.Environment.set('sandbox');
        window.Paddle.Initialize({
          token: config.clientToken,
          eventCallback: (event: any) => {
            if (event?.name === 'checkout.error' || event?.name === 'checkout.warning') {
              console.error('[PADDLE BILLING] Checkout diagnostic:', {
                name: event.name,
                type: event.type,
                code: event.code,
                detail: event.detail,
                documentation_url: event.documentation_url,
              });
            }
          },
        });
        paddleInitialized = true;
      }
      window.Paddle.Checkout.open({
        items: [{ priceId, quantity: 1 }],
        customer: { email: config.email },
        customData: { user_id: config.userId },
        settings: { successUrl: `${window.location.origin}/dashboard?billing=success` }
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open checkout.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Script src="https://cdn.paddle.com/paddle/v2/paddle.js" strategy="afterInteractive" />
    <button className="pricing-action primary-action" type="button" onClick={() => void checkout()} disabled={busy}>
      {busy ? 'Opening secure checkout…' : label}
    </button>
    {error && <p className="billing-inline-error" role="alert">{error}</p>}
  </>;
}
