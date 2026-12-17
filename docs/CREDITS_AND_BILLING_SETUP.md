# SparkTools AI credits and subscription setup

## What this release implements

- Monthly entitlements for Free, Pro and Business accounts.
- Default monthly allowance: Free 100, Pro 2,000, Business 6,000 credits.
- One credit is reserved for each successful registered-user text generation request.
- Credit reservation is atomic in PostgreSQL, preventing parallel requests from overspending a balance.
- Failed provider requests and empty responses refund the reserved credit.
- Monthly Free credits renew automatically.
- Paid plan periods do not auto-renew: when the period expires, paid access changes to `past_due` and credits are blocked until an authorized administrator renews it. A future verified payment webhook should replace this manual renewal process.
- Every grant, debit, refund and administrative adjustment is recorded in `credit_transactions`.
- Admin-only endpoints list accounts, assign a plan/status and adjust credits. Server-side authorization uses `ADMIN_EMAILS`.

## Required database migration

Before enabling registered-user credit enforcement, run the complete SQL file:

`supabase/saas_credits.sql`

in the Supabase SQL Editor for the production project. It creates the entitlement and ledger tables, backfills existing users, provisions new accounts with Free entitlements, and installs the atomic reservation/refund/admin procedures.

Do not enable application code against the database until the migration completes successfully. The generation API returns a configuration error if the procedures are unavailable; it does not silently bypass credits for signed-in users.

## Plan allowance configuration

| Plan | Monthly credits | Price display |
|---|---:|---:|
| Free | 100 | $0 |
| Pro | 2,000 | $9.99/month proposed |
| Business | 6,000 | $24.99/month proposed |

One credit currently means one generation request, not a token- or cost-weighted unit. Image generation is not included. Review provider costs and tune allowances before opening paid subscriptions.

## Admin setup and operations

Set the server-only environment variable:

```env
ADMIN_EMAILS=admin@example.com
```

Sign in with an account whose email is on this allowlist and open `/admin`. The admin page supports:
- Assign Free, Pro or Business plan and subscription status.
- Apply a positive or negative credit adjustment with a reason.
- Inspect current account plan and balance.

Plan assignment is an administrative override only. It is not a payment confirmation. Never grant paid access based on a browser redirect or client-side claim.

## Payment integration intentionally not activated

No payment provider was selected or configured in this implementation. There is no live checkout, payment collection, recurring billing, webhook processing, refund flow or customer cancellation portal. Keep the pricing page's proposed-price disclosure until a provider integration is completed and tested.

A production payment integration must:
1. Verify webhook signatures server-side.
2. Make webhook processing idempotent using provider event IDs.
3. Update subscription status and period boundaries only from verified provider events.
4. Renew credits only after successful renewal payment.
5. Handle failed payments, cancellation, refunds, disputes and plan changes.
6. Store provider customer/subscription identifiers without exposing secrets.
7. Audit all entitlement changes.

## Guest generation

Existing account-free generation is intentionally preserved. Credit enforcement applies to signed-in accounts. Guest requests continue to use the prior generation behavior and are not charged against a user ledger. Consider introducing guest rate limits or requiring sign-in for production paid usage after product-policy review.

## Testing checklist

- Apply the SQL migration in a staging project first.
- Register a new user and confirm a Free entitlement is provisioned.
- Confirm 100 credits are shown in the dashboard.
- Generate once; confirm one credit is debited.
- Force a Gemini failure; confirm the credit is refunded.
- Send parallel requests at a low balance; confirm the balance never becomes negative.
- Confirm a non-admin receives 403 from admin billing endpoints.
- Confirm an allowlisted admin can assign plans and adjust credits.
- Confirm expired paid entitlements become past_due and do not renew without a verified payment event.
- Test guest generation to confirm existing behavior remains unchanged.
