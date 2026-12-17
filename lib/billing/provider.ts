/**
 * Provider-neutral billing contract.
 *
 * This keeps plan provisioning independent from the checkout vendor. A provider
 * adapter must verify a signed server-side event before calling any entitlement
 * mutation. Never grant a paid plan from a browser redirect.
 */
export type BillingProviderId = 'paddle' | 'stripe' | 'dodo';

export type PaidPlan = 'pro' | 'business';

export type VerifiedSubscriptionEvent = {
  provider: BillingProviderId;
  providerEventId: string;
  providerCustomerId: string;
  providerSubscriptionId: string;
  providerPriceId: string;
  plan: PaidPlan;
  status: 'active' | 'past_due' | 'cancelled' | 'suspended';
  periodStart: string;
  periodEnd: string;
};

export type CheckoutRequest = {
  userId: string;
  email: string;
  plan: PaidPlan;
};

export type CheckoutSession = {
  provider: BillingProviderId;
  checkoutUrl: string;
};

/**
 * The first merchant profile is Paddle. The seller country describes the legal
 * entity receiving payouts, not the customer's country. Customer localization
 * and payment-method availability are handled by the provider.
 */
export function getBillingProviderConfig() {
  const provider = (process.env.BILLING_PROVIDER || 'disabled').toLowerCase();
  const sellerCountry = (process.env.BILLING_SELLER_COUNTRY || '').toUpperCase();
  const environment = (process.env.PADDLE_ENVIRONMENT || 'sandbox').toLowerCase();

  if (!['disabled', 'paddle', 'stripe', 'dodo'].includes(provider)) {
    throw new Error('Unsupported BILLING_PROVIDER configuration.');
  }
  if (sellerCountry && !/^[A-Z]{2}$/.test(sellerCountry)) {
    throw new Error('BILLING_SELLER_COUNTRY must be a two-letter ISO country code.');
  }

  return {
    provider: provider as BillingProviderId | 'disabled',
    sellerCountry,
    environment: environment === 'production' ? 'production' : 'sandbox',
    paddle: {
      ready: Boolean(
        process.env.PADDLE_API_KEY &&
        process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN &&
        process.env.PADDLE_WEBHOOK_SECRET &&
        process.env.PADDLE_PRO_PRICE_ID &&
        process.env.PADDLE_BUSINESS_PRICE_ID
      ),
    },
  };
}

/** Public-safe status only. Never return API keys or webhook secrets. */
export function getPublicBillingStatus() {
  const config = getBillingProviderConfig();
  return {
    provider: config.provider,
    sellerCountry: config.sellerCountry || null,
    environment: config.environment,
    checkoutReady: config.provider === 'paddle' && config.paddle.ready,
  };
}
