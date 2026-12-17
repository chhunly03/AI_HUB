# SparkTools AI credits and subscription setup

## Current implementation

- Monthly entitlements: Free 100, Pro 2,000, Business 6,000 credits.
- One credit is reserved for each successful registered-user text generation request.
- Credit reservation is atomic in PostgreSQL; failed provider requests and empty responses refund the reserved credit.
- Free credits renew monthly. Paid plans do not renew without a verified payment event.
- Guest generation remains account-free.
- Billing now has a provider-neutral contract in `lib/billing/provider.ts`. The existing entitlement columns already store generic provider, customer and subscription identifiers.

## Database migration

Run `supabase/saas_credits.sql` in the Supabase SQL Editor before enabling signed-in credit enforcement. It creates the entitlement and ledger tables, backfills existing users, provisions new Free accounts and installs atomic credit procedures.

## Plans (proposed)

| Plan | Monthly credits | Price display |
|---|---:|---:|
| Free | 100 | $0 |
| Pro | 2,000 | $9.99/month proposed |
| Business | 6,000 | $24.99/month proposed |

Prices are planning examples, not an active offer. One credit currently means one generation request, not a token- or cost-weighted unit. Image generation is not included. Review provider costs and legal terms before launch.

## Cambodia-first payment setup: Paddle

Paddle is the planned initial merchant-of-record provider. Its published seller-country policy says it supports software businesses except the countries on its unsupported list; Cambodia is not on that list. This is not a guarantee of approval: Paddle performs business, identity and website verification before enabling live selling. See:
- Supported seller countries: https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle
- Account verification: https://www.paddle.com/help/start/account-verification
- Paddle checkout setup: https://developer.paddle.com/concepts/sell/self-serve-checkout/
- Webhook guide: https://developer.paddle.com/webhooks/

Recommended rollout:
1. Create a Paddle account using the actual legal entity that will receive payouts (start with the Cambodian entity if that is the first seller).
2. Complete identity, business and website verification in Paddle.
3. Create a Paddle sandbox and add recurring monthly products/prices for Pro and Business.
4. Configure a sandbox client-side token and webhook notification destination. Subscribe to the relevant transaction and subscription lifecycle events.
5. Implement and test signed webhook processing, idempotency, renewal, cancellation, failed payment, refund and plan-change handling in sandbox.
6. Only after end-to-end tests and live account approval, configure production credentials and enable paid checkout.

### Server environment variables

Set these privately in your hosting environment. Never commit real credentials or paste them into chat.

```env
BILLING_PROVIDER=paddle
BILLING_SELLER_COUNTRY=KH
PADDLE_ENVIRONMENT=sandbox
PADDLE_API_KEY=
NEXT_PUBLIC_PADDLE_CLIENT_TOKEN=
PADDLE_WEBHOOK_SECRET=
PADDLE_PRO_PRICE_ID=
PADDLE_BUSINESS_PRICE_ID=
```

The current release only adds the provider contract and configuration model. It does **not** yet create checkout sessions or process Paddle webhooks, and paid checkout remains disabled. Do not set `BILLING_PROVIDER=paddle` in production until the server-side checkout and verified webhook implementation has been completed and tested.

## International expansion and multiple legal entities

Selling to international customers is different from having an international seller entity. Paddle can localize checkout and support buyers in many countries, subject to its supported-market rules. If a second overseas company will also be the seller, it must complete its own provider onboarding and verification. Do not mix two legal sellers under one merchant profile or payout account.

The provider-neutral contract allows another provider adapter (for example, Stripe or Dodo) to be added later. Each deployed merchant profile should identify one seller legal entity and its corresponding provider account. If operating two seller entities simultaneously, use separate merchant accounts and an explicit entity-selection/routing design before taking payments.

## Admin operations

Set `ADMIN_EMAILS=admin@example.com` privately. An allowlisted admin can open `/admin` to inspect entitlements, assign plans and adjust credits. Manual plan assignment is an administrative override only, not payment confirmation. Never grant paid access based on a browser redirect or client-side claim.

## Production payment requirements

Before checkout is enabled:
1. Verify webhook signatures server-side using the raw request body and the provider's official SDK or verification method.
2. Deduplicate provider event IDs and make handlers safe for retries and out-of-order delivery.
3. Update subscription state and period boundaries only from verified provider events.
4. Grant or renew credits only after confirmed payment.
5. Handle failed payments, cancellation, refunds, disputes and plan changes.
6. Store provider customer/subscription IDs without exposing credentials.
7. Keep an audit trail for every entitlement change.
8. Provide customers a secure billing-management/cancellation path and publish clear renewal, refund and support terms.

## Guest generation

Existing account-free generation is intentionally preserved. Credit enforcement applies to signed-in accounts. Consider guest rate limits or requiring sign-in for production paid usage after product-policy review.

## Testing checklist

- Apply the SQL migration in a staging project.
- Register a user; confirm a Free entitlement and 100 credits.
- Generate once; confirm one credit is debited.
- Force a Gemini failure; confirm the credit is refunded.
- Send parallel requests at low balance; confirm the balance never becomes negative.
- Confirm a non-admin receives 403 from admin billing endpoints.
- Confirm guest generation remains unchanged.
- Complete Paddle sandbox checkout and webhook lifecycle tests before considering paid checkout ready.
