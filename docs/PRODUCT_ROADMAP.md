# SparkTools AI — Product Roadmap

## Product vision
Build SparkTools AI into a dependable, multilingual AI productivity platform for students, creators, and small businesses. The product should help people finish useful work—not simply collect a large number of AI buttons—and earn recurring revenue through transparent subscriptions.

## Product principles
- Useful free tier: let new visitors experience real value before asking them to pay.
- Paid value: charge for higher limits, saved workflows, exports, and team capabilities—not for basic trust or privacy.
- Cost-aware: measure model usage and enforce limits centrally before scaling expensive features.
- Trust first: explain how prompts and files are handled; do not collect or forward user content unnecessarily.
- Mobile-first and multilingual: prioritize a clean mobile experience and English/Khmer support.
- Ship in small releases: validate demand and reliability before adding expensive integrations.

## Phase 1 — Product foundation (first)
**Goal:** make the current tool hub useful, reliable, and ready for accounts and paid access.

1. Expand the core toolbox with Social Media Assistant (first shipped feature).
2. Improve navigation and tool discovery with clear categories for Study, Create, and Business.
3. Add Supabase sign-in and account profiles.
4. Add a private user workspace with saved generations, favorites, and delete controls.
5. Replace per-instance in-memory quotas with shared server-side usage accounting.
6. Add clear privacy, terms, support, and pricing pages.
7. Add product analytics for tool usage, activation, retention, and generation failures without storing prompt contents in analytics.

**Exit criteria:** users can sign in, save and delete their own work, and usage limits are consistent across server instances. Core generation has monitoring and clear failure messages.

## Phase 2 — High-demand tools
**Goal:** give each audience repeat reasons to return.

- Students: study guide maker, quiz/flashcard generator, notes summarizer, and citation helper.
- Creators: social content planner, video script generator, caption and hashtag assistant, and image generation (only after provider cost controls are in place).
- Businesses: product description writer, proposal/quotation drafts, customer reply assistant, business name and tagline generator.
- Shared utilities: PDF summarizer/chat, document export, and translation with English/Khmer support.

Prioritize each tool using user demand, quality, cost per successful result, and repeat usage.

## Phase 3 — Monetization
**Goal:** introduce recurring revenue without surprising users.

- Free plan: a small, clearly displayed monthly allowance.
- Pro plan: higher usage, saved history, exports, premium templates, and access to advanced tools.
- Business plan: team seats, shared workspaces, admin controls, and consolidated billing.
- Optional credit packs for occasional heavy use.
- Integrate a supported payment provider after confirming merchant eligibility, fees, currencies, recurring billing, refunds, and local payment methods for the target markets.
- Build server-side entitlements and webhook verification. Never unlock paid access based only on a screenshot or client-side state.
- Add cancellation, invoices/receipts, plan changes, and clear renewal terms.

Suggested prices to test only after cost measurement: Free; Pro around US$5/month; Business around US$15/month. These are hypotheses, not final prices.

## Phase 4 — Growth and distribution
**Goal:** acquire users at a sustainable cost.

- SEO landing pages for individual tools and specific use cases.
- Helpful tutorials, templates, and example galleries.
- Referral program with abuse-resistant reward rules.
- Ethical affiliate partnerships and clearly labeled sponsorships.
- Public changelog, feedback collection, and customer support.
- Partnerships with schools, creator communities, and small-business groups.

## Phase 5 — Scale
**Goal:** support larger customers and predictable operations.

- Shared rate limiting, queues, retries, and provider fallback monitoring.
- Cost dashboards by tool, plan, and model.
- Team workspaces, roles, and organization billing.
- Admin tools for abuse review, refunds, and support.
- Backups, retention controls, security reviews, and incident procedures.
- Evaluate additional AI providers to reduce dependency and improve availability.

## Metrics to review every week
- Acquisition: visitors, search traffic, and signup conversion.
- Activation: percentage of new users who complete a first successful task.
- Engagement: weekly active users, generations per active user, and saved outputs.
- Retention: week-one and month-one returning users.
- Revenue: free-to-paid conversion, monthly recurring revenue, churn, and refunds.
- Unit economics: AI cost per active user and gross margin by plan.
- Reliability: successful generation rate, latency, and provider error rate.

## First implementation shipped
- Added Social Media Assistant as a seventh working tool, with prompts for posts, short videos, and content calendars.
- Updated the homepage positioning to speak to students, creators, and businesses.
- This release does not add billing or paid entitlements. Those require shared usage accounting and verified payment integration first.
