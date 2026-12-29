# Monetization and Billing Audit

**Repository:** `chhunly03/AI_HUB`  
**Branch audited:** `main`  
**Audit date:** 2026-12-30  
**Scope:** Source-tree inspection of billing routes, account usage, credit enforcement, Supabase migrations and billing documentation.

## Executive result

**Status: NOT READY TO ACCEPT PAYMENTS.** The live source tree currently operates in free-access mode. Do not configure a live payment provider or tell customers that paid subscriptions are available.

This audit deliberately distinguishes source-code evidence from runtime verification. No live Paddle credentials, webhook deliveries, database mutations or payment transactions were tested.

## Findings

### Critical — Paddle checkout and webhook routes are absent

The current `main` source tree has no `app/api/billing` route, no checkout route, no Paddle webhook route, no billing portal route, and no pricing page. Earlier documentation incorrectly claimed these endpoints already existed. That documentation has been corrected.

**Impact:** There is no application endpoint to create a checkout session, receive Paddle events, verify a Paddle signature, or create a customer portal session.

**Required remediation:** Implement the provider integration in Next.js route handlers using Paddle's official API contract and signature verification. Do not copy Express/Stripe sample code into this app.

### Critical — credit enforcement is disabled

`lib/server-credits.ts` exports `reserveCreditForCurrentUser()` returning `null` and a no-op refund function. The dashboard describes the product as free with no subscription requirement.

**Impact:** The `saas_credits.sql` schema and RPC functions do not currently constitute an active application paywall. Pro and Business limits are not enforced by this helper.

**Required remediation:** Decide and document the intended free/paid access policy. If paid plans are enabled, wire reservation/refund into every billable server route and test failure/refund behavior. If the product remains free, keep the disabled helper and do not advertise purchasable plans.

### High — Paddle SQL is not a complete payment integration

`supabase/paddle_billing.sql` defines database functions that record event IDs and mutate entitlements. It does not itself authenticate incoming provider events. Its safety depends on an application webhook verifying the raw request body and signature before invoking the functions.

**Impact:** Calling the RPC directly without a verified server-side event boundary could grant entitlements based on untrusted input if execution privileges or server code are misconfigured.

**Required remediation:** Keep RPC execution restricted to `service_role`; invoke only after signature verification, strict event schema validation, product/price allowlist mapping and authenticated user metadata validation. Test duplicate and out-of-order delivery.

### High — no actual customer billing experience

No pricing page or billing API route exists in the current tree. There is no verified customer portal link flow.

**Impact:** Customers cannot securely start or manage a subscription through this repository.

**Required remediation:** Implement authenticated pricing and portal flows only after checkout and webhook processing are tested in Paddle sandbox.

### Medium — documentation drift

The previous billing guide claimed checkout, webhook and portal routes existed even though they were absent. The guide has now been updated to state the actual repository status and the free-access operating mode.

## Existing assets confirmed in source

- `lib/server-credits.ts`: free-access no-op reservation/refund adapter.
- `supabase/saas_credits.sql`: entitlement and credit-ledger schema and atomic RPC functions.
- `supabase/paddle_billing.sql`: Paddle event-ledger and entitlement mutation RPC functions.
- `supabase/guest-payments.sql`: guest payment review SQL for a separate manual-review flow.
- `docs/CREDITS_AND_BILLING_SETUP.md`: now corrected to distinguish planned SQL assets from absent application endpoints.

## Remediation plan

1. Confirm product policy and Paddle seller/account approval; use sandbox only during implementation.
2. Add server-side Paddle checkout session creation using an allowlist of server-configured price IDs. Never trust a browser-submitted amount, plan allowance, user ID or entitlement.
3. Add raw-body signature verification with timestamp tolerance and event-ID idempotency.
4. Validate the transaction status, recurring price, currency, billing period and authenticated app-user mapping before applying entitlement changes.
5. Handle subscription lifecycle events, renewals, cancellation, past-due, refunds and disputes without granting access from a browser redirect.
6. Add an authenticated billing portal endpoint and customer-facing management link.
7. Wire credit reservations/refunds consistently into billable routes if a credit-based paid model is selected.
8. Add automated tests for forged signatures, duplicate events, invalid price IDs, wrong-user metadata, failed payment, renewal, cancellation, refund, portal authorization and credit concurrency.
9. Run typecheck, production build and the relevant Playwright/API tests; attach actual output to the audit.

## Verification performed

- Inspected the GitHub `main` tree for billing, Paddle, Stripe, checkout, pricing, subscription and entitlement paths.
- Read `lib/server-credits.ts`, `supabase/saas_credits.sql`, `supabase/paddle_billing.sql`, `supabase/guest-payments.sql`, `app/dashboard/page.tsx` and the billing setup guide.
- Confirmed the checkout/webhook/portal route files are absent from the current source tree.
- Updated the billing guide to remove unsupported implementation claims.

## Not performed

- No payment was created or charged.
- No Paddle sandbox or live credentials were available or used.
- No webhook was sent or signature tested.
- No Supabase migration was applied to the user's live database.
- No build, typecheck or end-to-end test was run from a local checkout in this audit.

**Release decision:** Keep AI_HUB in free-access mode. Paid checkout is not ready to enable.
