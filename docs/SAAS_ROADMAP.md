# SparkTools AI — SaaS product roadmap

**Direction:** Worldwide AI productivity platform  
**Revenue model:** Free entry tier with paid monthly Pro and Business subscriptions  
**Repository:** `chhunly03/AI_HUB`  
**Delivery rule:** Commit directly to `main`; do not deploy without the owner's explicit “deploy now” instruction.

## Product principles

1. Keep the existing Gemini generation experience working while expanding it.
2. Enforce authentication, plan entitlements, and usage limits on the server.
3. Never trust client-side plan labels or usage counters for billing decisions.
4. Do not activate paid checkout until a payment provider, webhook verification, refunds, cancellation, and billing support are implemented.
5. Be transparent about prompt handling, including any administrator notifications.
6. Keep secrets in server-side environment variables only.

## Phase 1 — Product foundation

- [x] Existing email/password registration, login, logout, secure password hashing, and HTTP-only sessions.
- [x] Existing per-user generation history.
- [x] Add a public pricing page with proposed plan positioning and explicit pre-launch billing disclosure.
- [ ] Add profile and account settings (email display, password change, account deletion).
- [ ] Add password recovery with a verified email provider.
- [ ] Add onboarding that explains saved history and data handling.
- [ ] Add Terms, Privacy, and acceptable-use pages.

**Acceptance:** Existing accounts can still sign in; pricing is visible; no inactive checkout is presented as working.

## Phase 2 — AI workspace

- [ ] Add a signed-in workspace dashboard with recent work, usage summary, and tool shortcuts.
- [ ] Add conversation history for AI Chat.
- [ ] Add document upload and PDF question/summary workflow with file-size/type limits.
- [ ] Expand marketing workflows (content calendar, campaign copy, social posts).
- [ ] Add export/copy controls and clear per-tool error states.

**Acceptance:** Each tool has a clear input/output flow, server validation, and a defined usage cost.

## Phase 3 — Plans and entitlements

Initial commercial hypothesis (validate with real usage and provider costs):
- Free: $0, limited monthly usage.
- Pro: $9.99/month, higher personal allowance.
- Business: $24.99/month, larger allowance and business workflows.

- [ ] Define exact per-tool quotas only after measuring Gemini and storage costs.
- [ ] Create database tables for plans, subscriptions, usage events, and credit ledger.
- [ ] Implement server-side entitlement checks and atomic quota consumption.
- [ ] Add plan upgrade/downgrade and subscription state handling.
- [ ] Add admin overrides and abuse/rate limiting.

**Acceptance:** Concurrent requests cannot exceed a plan quota; client requests cannot grant themselves a paid plan.

## Phase 4 — Payments

- [ ] Select a payment provider available in the operating countries and currencies.
- [ ] Confirm merchant eligibility, fees, tax obligations, and payout support.
- [ ] Implement hosted checkout and customer billing portal.
- [ ] Verify webhook signatures and make webhook processing idempotent.
- [ ] Handle payment failure, cancellation, refunds, renewals, and plan changes.
- [ ] Test sandbox flows before any production billing is enabled.

**Acceptance:** Subscription status changes only from verified server-side payment events; no card data is stored by SparkTools.

## Phase 5 — Admin and operations

- [ ] Restrict admin access using a server-side allowlist/role.
- [ ] User lookup, account status, plan status, and support actions.
- [ ] Usage, provider spend, subscription and revenue reporting.
- [ ] Audit log for sensitive admin actions.
- [ ] Monitoring, backups, retention rules, and incident response.

**Acceptance:** Ordinary users cannot access admin data or privileged actions.

## Phase 6 — Growth and launch

- [ ] SEO landing pages for each useful tool and audience.
- [ ] Referral tracking with anti-abuse controls.
- [ ] Product analytics with privacy-conscious event collection.
- [ ] Onboarding emails and lifecycle messages with consent.
- [ ] Public help center, support contact, and status page.
- [ ] Launch checklist: security review, accessibility, performance, legal review, and backup/restore test.

## Current implementation status

The repository already contains the custom application authentication flow, account history, and Gemini-backed generation. A public pricing page is being introduced as a pre-launch information page. Paid subscriptions, quotas, checkout, and admin billing tools are **not implemented yet** and must not be advertised as active.
