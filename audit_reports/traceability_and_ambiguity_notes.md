# Traceability and Ambiguity Notes

**Audit date:** 2026-12-30  
**Baseline:** `main` at `1d929edd7a11f035a715f9326ea9dc114e990dd6`

This document records conflicts and unresolved decisions rather than guessing. IDs are stable and should be referenced in future task briefs.

## Confirmed conflicts

### AMB-001 — Free-only product policy versus legacy billing/admin documentation
- **Sources:** `README.md`; `docs/FEATURE_IMPLEMENTATION_STATUS.md`; `docs/CREDITS_AND_BILLING_SETUP.md`; `docs/MONETIZATION_AUDIT.md`; `docs/PRODUCT_ROADMAP.md`; `docs/SAAS_ROADMAP.md`.
- **Conflict:** README describes a free-only product with no paid plans, checkout, subscriptions, admin-only routes or manual payment review. Older feature-status docs describe an admin page and `ADMIN_EMAILS`; credits/billing and monetization docs retain plan/credit/payment terminology. Product roadmaps still propose future subscriptions.
- **Impact:** Developers and AI agents may implement or advertise superseded payment/admin functionality.
- **Recommendation:** Treat README's current free-only statement and the most recent monetization audit as current policy unless owner says otherwise. Mark old billing/admin sections as historical/retired and update status docs. Do not add checkout or admin billing.
- **Owner decision:** Confirm whether free-only/no-admin is permanent policy or current launch scope.

### AMB-002 — Current TypeScript app versus JavaScript JSX target
- **Sources:** `package.json`, `app/**/*.tsx`, `docs/architecture.md`, `docs/implementation-roadmap.md`.
- **Conflict:** Current app is Next.js 16 / TypeScript TSX; target architecture describes JavaScript JSX and a phased migration.
- **Impact:** A blanket conversion would be a large risky rewrite and may break existing features.
- **Recommendation:** Keep TSX until an explicit migration task is approved; migrate one route/component at a time with regression tests.
- **Owner decision:** Confirm whether JSX migration remains a committed requirement or a historical architectural option.

### AMB-003 — Spring Boot target versus existing Next.js API routes
- **Sources:** `docs/architecture.md`, `docs/implementation-roadmap.md`, recursive source tree.
- **Conflict:** Architecture calls for Spring Boot 3 / Java 21 backend, but the inspected tree contains Next.js API handlers and FastAPI; no Spring Boot project is present.
- **Impact:** The long-term target can be mistaken for an already delivered service.
- **Recommendation:** Label Spring Boot as planned. Before starting, define API parity, auth/session migration, database ownership, cutover and rollback.
- **Owner decision:** Is the Spring Boot migration still required, and what is its approved phase/date?

### AMB-004 — Database topology and persistence strategy
- **Sources:** `docs/architecture.md`, `docker-compose.yml`, `docs/ai-analyst-intelligence.md`, `docs/paper-trading.md`.
- **Conflict:** Supabase Postgres stores accounts/history, while AI service uses SQLite ledgers and Docker volumes. Architecture describes PostgreSQL as system of record and Redis/Kafka as platform infrastructure, but Compose has Kafka and no Redis/Postgres service.
- **Impact:** Production persistence, backups, scaling and consistency are unclear.
- **Recommendation:** Document per-entity source of truth, production volume/managed DB, backup/restore and migration plan. Do not imply the local Compose topology is production.
- **Owner decision:** Keep Supabase Postgres as system of record or migrate all services to a managed PostgreSQL cluster?

### AMB-005 — Admin overview/page status
- **Sources:** `README.md` and `docs/FEATURE_IMPLEMENTATION_STATUS.md`.
- **Conflict:** README says no admin dashboard/admin-only routes; older status document says an admin overview endpoint/page exists.
- **Impact:** Possible stale route, security exposure or inaccurate product description.
- **Recommendation:** Verify whether `/admin` and related API still exist on current main; if retired, remove or clearly archive stale documentation. Do not infer that it exists only from old docs.
- **Owner decision:** Is any admin UI/API allowed in the free-only product?

### AMB-006 — Credit reservations versus free-only generation
- **Sources:** `docs/CREDITS_AND_BILLING_SETUP.md`, `docs/MONETIZATION_AUDIT.md`, `lib/server-credits.ts`, `app/api/generate/route.ts`, `README.md`.
- **Conflict:** Documentation references Free/Pro/Business credits and credit reservation/refund, while README says usage is free and no paid plan or subscription exists.
- **Impact:** Users may see misleading credit errors or stale quota logic.
- **Recommendation:** Inspect current route behavior and DB migrations, then define whether credits are internal cost controls, retired billing remnants or active free allowances. Document user-visible behavior precisely.
- **Owner decision:** Should user-facing credits/quotas exist in the current free-only version?

### AMB-007 — AI provider fallback is not on main
- **Sources:** User's provider-overload request; open PR #23; current `.env.example` and `app/api/health/route.ts`.
- **Conflict:** The proposed fallback branch contains provider routing/health work, but main still documents/configures Gemini as primary and health readiness as a simple configured-key check.
- **Impact:** The overload fix cannot be considered delivered until PR checks/review/merge and integration coverage pass.
- **Recommendation:** Keep status as proposed; independently review Gemini API contract, response parsing, provider model availability, rate-limit handling, timeout and cost assumptions before merging.
- **Owner decision:** Approve OpenAI/Anthropic as optional paid external providers and define provider/model allowlist and spending limits?

### AMB-008 — AI Manager automation scope
- **Sources:** `docs/ai-manager-orchestration.md`, `app/api/manager/tasks/[taskId]/execute/route.ts`, `tests/e2e/manager.spec.ts`.
- **Conflict:** Manager role plan describes full implementation→QA→review→fix→retest, while docs state current worker is request-driven and implementation stops at a blocked proposal because safe repository write/test-runner adapters are absent.
- **Impact:** A queued role assignment may be mistaken for actual completed engineering work.
- **Recommendation:** Continue to mark blocked until repository adapter, isolated execution runner, Playwright/Postman execution, independent review and evidence storage exist.
- **Owner decision:** Which repository permissions and sandbox boundaries may autonomous implementation agents receive?

### AMB-009 — Multi-market analyst versus crypto-only trained model
- **Sources:** `README.md`, `docs/continuous-crypto-training.md`, `docs/approved-model-live-analyst.md`.
- **Conflict:** Conversational analyst supports multiple market classes, but the approved ML classifier is crypto-trained and explicitly not used for stocks/forex/commodities/indices/ETFs.
- **Impact:** Users may incorrectly assume trained-model predictions are available for every asset class.
- **Recommendation:** Clearly label per-market data and model coverage; return unavailable/WAIT for unsupported trained-model classes.
- **Owner decision:** Is future training required for stocks, forex, commodities and indices, or is technical/LLM analysis sufficient for those markets?

### AMB-010 — Timeframe support varies by subsystem
- **Sources:** `docs/architecture.md`, `docs/ai-analyst-intelligence.md`, `docs/professional-trading-desk-upgrade.md`, `docs/future-trade-zones.md`, route validators.
- **Conflict:** Chart, analyst, zone, forecast and training APIs support different timeframe sets (e.g. 5m/15m/1h/4h/1d in some modules, 15m/1h/4h/1D in architecture, 30m/1w chart extras).
- **Impact:** UI can offer a timeframe that a particular analysis service rejects or silently skips.
- **Recommendation:** Publish a per-feature timeframe capability matrix and validate at the API boundary. Never synthesize unsupported candles.
- **Owner decision:** Which timeframe set is canonical for chart, analyst, zones, forecasts and model training separately?

### AMB-011 — “Future zone prediction” interpretation
- **Sources:** `docs/future-trade-zones.md`, `docs/predictive-market-intelligence-phase-3.md`, `docs/predictive-market-intelligence.md`.
- **Conflict:** The phrase can mean newly forecasted future support/resistance levels, or existing historical zones carried forward when they intersect a forecast envelope. Phase 3 explicitly describes the latter.
- **Impact:** UI may imply that the engine knows future institutional order blocks or exact future price levels.
- **Recommendation:** Label projected scenarios as conditional; distinguish observed historical zones from carried-forward watch zones and hypothetical forecast envelopes.
- **Owner decision:** Is the desired feature a forecast-conditioned watchlist only, or a separately trained future-zone model with out-of-sample validation?

### AMB-012 — No deployment versus CI/deployment integrations
- **Sources:** `docs/SAAS_ROADMAP.md`, `docs/risk-management.md`, `.github/workflows/telegram-deploy-alerts.yml`, repository integration settings.
- **Conflict:** Roadmap says no deployment without explicit owner command, while GitHub/Vercel integrations may automatically attempt deployment after changes to main.
- **Impact:** A source change could trigger a deployment outside the chat workflow.
- **Recommendation:** Keep all work on feature branches, inspect deployment protection/branch settings before merge, and do not issue deployment/promotion actions without explicit authorization.
- **Owner decision:** Should main pushes be prevented from auto-deploying, with production deploys manual-only?

### AMB-013 — Telegram prompt notification and privacy
- **Sources:** `docs/FEATURE_IMPLEMENTATION_STATUS.md`, `README.md`, `.github/workflows/telegram-deploy-alerts.yml`.
- **Conflict:** Older status doc says Telegram prompt notification remains in place; README says prompts are not forwarded to an administrator or Telegram chat. The workflow filename indicates deployment alerts but does not prove prompt content is sent.
- **Impact:** Privacy disclosures may be inaccurate if prompt forwarding exists or has been removed.
- **Recommendation:** Inspect current route and Telegram integration code/configuration; document exactly which event metadata/content is transmitted and obtain consent where needed.
- **Owner decision:** Should prompts ever be forwarded to Telegram, or should Telegram be limited to deployment/operational alerts?

### AMB-014 — Accuracy / win-rate / confidence terminology
- **Sources:** `docs/ai-analyst-intelligence.md`, `docs/continuous-crypto-training.md`, `docs/predictive-market-intelligence.md`, `docs/risk-management.md`.
- **Conflict:** UI requests for AI confidence/accuracy can be interpreted as calibrated probabilities, while docs state heuristic scores and model confidence are not calibrated.
- **Impact:** Overstated trading reliability and unsafe user expectations.
- **Recommendation:** Separate heuristic score, classifier confidence, out-of-sample directional accuracy and realized paper-trading metrics. Show sample count, horizon, fees assumptions and evaluation dates.
- **Owner decision:** Approve exact UI labels and minimum sample thresholds for displaying performance.

### AMB-015 — “AI trained to know trading” versus fine-tuning
- **Sources:** `docs/continuous-crypto-training.md`, `docs/approved-model-live-analyst.md`, `docs/ai-manager-orchestration.md`.
- **Conflict:** Trading knowledge reference retrieval, tabular classifier training and LLM foundation-model fine-tuning are distinct mechanisms. Existing docs say knowledge pack is retrieved and classifier trained; this does not fine-tune Gemini.
- **Impact:** User may expect the base AI model itself to continuously learn from conversations.
- **Recommendation:** Name each capability accurately: knowledge retrieval, supervised OHLCV model training, inference, forecast tracking and optional future LLM fine-tuning. Do not train on private chats without an explicit data policy/consent.
- **Owner decision:** Is foundation-model fine-tuning actually required, or are retrieval + market model training the intended scope?

## Missing acceptance criteria

The following items need explicit measurable acceptance criteria before implementation is considered complete:

1. AI provider fallback: exact supported provider API versions/models, retryable status/error mapping, per-request total deadline, spend ceilings, and persistent usage ledger.
2. Trading chart: browser/device matrix, supported drawing tools, drawing persistence, keyboard/touch behavior and performance targets.
3. Zone engine: fixture coverage for every detector, event lifecycle definitions, persistence retention, alert delivery and walk-forward acceptance thresholds.
4. Forecast engine: per-symbol/horizon minimum sample size, calibration acceptance, benchmark selection, transaction cost assumptions and drift action.
5. Training engine: approved-model promotion criteria, model rollback, artifact integrity, reproducibility and stale-model retirement.
6. Manager: role authorization, branch/PR permissions, sandbox isolation, secret scopes, cancellation/retry, evidence retention and independent reviewer enforcement.
7. Deployment: exact manual approval gate, rollback owner, migration ordering and post-deploy health acceptance.

## Audit limitations (do not interpret as no findings)

- GitHub code search returned no results for TODO/FIXME/HACK/REQ/stub terms; a local ripgrep scan across all tracked and untracked files was not possible in this remote audit.
- Some routes and tests were catalogued but not read in full.
- No live Supabase schema, runtime service, environment secrets or deployment settings were accessed.
- No tests were executed as part of this documentation-only audit.
