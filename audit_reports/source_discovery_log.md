# Source Discovery Log

**Generated:** 2026-12-30  
**Repository:** `chhunly03/AI_HUB`  
**Baseline:** `main` at `1d929edd7a11f035a715f9326ea9dc114e990dd6`  
**Audit branch:** `audit/project-requirements`  
**Scope:** tracked files returned by the recursive Git tree; primary requirements-bearing files reviewed in full where available.

## Discovery summary

| Source group | Discovered | Audit treatment |
|---|---:|---|
| Root, environment and build/configuration | 8+ | Reviewed README, env template, package, compose and TypeScript config |
| GitHub workflows | 3 | CI, browser E2E and Telegram deploy-alert workflow |
| Product/architecture documentation | 20+ | Reviewed roadmap, architecture, feature status, manager, trading, training and operations docs |
| Next.js application pages/components | 20+ | Catalogued product routes, chart and dashboard surfaces |
| Next.js API routes | 25+ | Catalogued auth, account, chat, document, image, manager, zones, trading and training APIs |
| Python AI service | 20+ | Reviewed service entrypoint, analyst, model gate, training, zones, market stream, forecast and risk modules |
| Tests and QA assets | 20+ | Catalogued pytest suite, Playwright tests/config and Postman collection |
| Supabase SQL/migrations | 8+ | Catalogued auth, chat, generations, manager, zone, credits and legacy billing schemas |

The repository tree contained the following tracked source groups at the baseline. Generated folders and dependencies are excluded from the audit.

## Root and operational files

- `.env.example`
- `.gitignore`
- `README.md`
- `package.json`
- `next.config.mjs`
- `tsconfig.json`
- `playwright.config.ts`
- `docker-compose.yml`
- `ai-service/Dockerfile`
- `ai-service/requirements.txt`

## GitHub automation

- `.github/workflows/ci.yml`
- `.github/workflows/website-e2e.yml`
- `.github/workflows/telegram-deploy-alerts.yml`

## Documentation reviewed

- `docs/CREDITS_AND_BILLING_SETUP.md`
- `docs/FEATURE_IMPLEMENTATION_STATUS.md`
- `docs/MONETIZATION_AUDIT.md`
- `docs/PRODUCT_ROADMAP.md`
- `docs/SAAS_ROADMAP.md`
- `docs/SPARKTOOLS_3_ROLLOUT.md`
- `docs/ai-analyst-intelligence.md`
- `docs/ai-manager-orchestration.md`
- `docs/approved-model-live-analyst.md`
- `docs/architecture.md`
- `docs/continuous-crypto-training.md`
- `docs/database-erd.md`
- `docs/free-user-auto-trading.md`
- `docs/future-trade-zones.md`
- `docs/implementation-roadmap.md`
- `docs/kafka-market-stream.md`
- `docs/paper-trading.md`
- `docs/predictive-market-intelligence-phase-3.md`
- `docs/predictive-market-intelligence.md`
- `docs/professional-trading-desk-upgrade.md`
- `docs/risk-management.md`

## Next.js pages and components

- `app/page.tsx`, `app/layout.tsx`, `app/globals.css`
- `app/account/page.tsx`, `app/chat/page.tsx`, `app/dashboard/page.tsx`
- `app/documents/page.tsx`, `app/documents/pdf/page.tsx`, `app/exchange/page.tsx`
- `app/future-trade-zones/page.tsx`, `app/images/page.tsx`, `app/manager/page.tsx`
- `app/paper-trading/page.tsx`, `app/prompts/page.tsx`, `app/trading/page.tsx`
- `app/trading/accuracy/page.tsx`, `app/trading/intelligence/page.tsx`, `app/training/page.tsx`
- `components/theme-provider.tsx`, `components/theme-toggle.tsx`
- `components/trading-candlestick-chart.tsx`

## Next.js API routes catalogued

- Account/auth/chat: `app/api/account/history/route.ts`, `app/api/account/usage/route.ts`, `app/api/auth/login/route.ts`, `app/api/auth/logout/route.ts`, `app/api/auth/me/route.ts`, `app/api/auth/register/route.ts`, `app/api/chat/history/route.ts`
- AI tools: `app/api/generate/route.ts`, `app/api/documents/analyze/route.ts`, `app/api/images/generate/route.ts`, `app/api/images/edit/route.ts`
- Health/manager: `app/api/health/route.ts`, `app/api/manager/tasks/route.ts`, `app/api/manager/tasks/[taskId]/route.ts`, `app/api/manager/tasks/[taskId]/execute/route.ts`
- Zones/market: `app/api/future-trade-zones/route.ts`, `app/api/future-trade-zones/backtest/route.ts`, `app/api/future-trade-zones/multi-timeframe/route.ts`, `app/api/exchange/testnet/route.ts`, `app/api/paper-trading/route.ts`
- Trading: `app/api/trading/ai-analyst/route.ts`, `app/api/trading/ai-analyst/performance/route.ts`, `app/api/trading/analyze/route.ts`, `app/api/trading/chart/route.ts`, `app/api/trading/conversations/route.ts`, `app/api/trading/forecast/route.ts`, `app/api/trading/forecast/intelligence/route.ts`, `app/api/trading/forecast/performance/route.ts`, `app/api/trading/stream/route.ts`, `app/api/trading/training/route.ts`
- Webhook: `app/api/webhooks/vercel/route.ts`

## Python AI service

- Core: `ai-service/app/main.py`, `ai-service/app/exchange_api.py`, `ai-service/app/exchange_testnet.py`, `ai-service/app/forecast.py`, `ai-service/app/forecast_intelligence.py`, `ai-service/app/market_stream.py`, `ai-service/app/risk_controls.py`
- Analyst: `ai-service/app/analyst/api.py`, `ai-service/app/analyst/intelligence.py`, `ai-service/app/analyst/model_gate.py`, `ai-service/app/analyst/tracking.py`
- Knowledge: `ai-service/app/knowledge/trading.py`
- Training: `ai-service/app/training/engine.py`, `ai-service/app/training/paper_trading.py`, `ai-service/app/training/scheduler.py`
- Zones: `ai-service/app/zones/engine.py`, `ai-service/app/zones/backtest.py`

## Tests and QA assets

- Python tests: `ai-service/tests/test_analyst_intelligence.py`, `test_analyst_model_gate.py`, `test_analyst_tracking.py`, `test_backtest.py`, `test_engine.py`, `test_exchange_testnet.py`, `test_forecast.py`, `test_forecast_intelligence.py`, `test_paper_trading.py`, `test_risk_controls.py`, `test_scheduler.py`, `test_trading_knowledge.py`, `test_training.py`
- Browser tests: `tests/e2e/manager.spec.ts`, `tests/e2e/website.spec.ts`
- API test collection: `postman/AI_HUB_Manager.postman_collection.json`
- Test reporting: `scripts/summarize-e2e.mjs`

## Supabase SQL sources

- `supabase/custom_auth.sql`
- `supabase/cloud_chat_history.sql`
- `supabase/ai_generations.sql`
- `supabase/ai_manager.sql`
- `supabase/future_trade_zones.sql`
- `supabase/saas_credits.sql`
- `supabase/guest-payments.sql`
- `supabase/paddle_billing.sql`
- `supabase/payment_reviews.sql`

## Source comment / task-marker scan

GitHub code-search queries were attempted for `TODO`, `FIXME`, `HACK`, `REQ`, `not implemented`, and `stub` scoped to this repository. The search endpoint returned no matching results for these terms. **This is not proof that no such comments exist**: GitHub code search indexing and syntax coverage can be incomplete, and the repository was not cloned into a local filesystem for a full ripgrep scan. The audit therefore relies on source-backed implementation status docs and explicit code paths, and marks the comment scan as incomplete.

## Git history and open work

The latest baseline commit is `1d929edd7a11f035a715f9326ea9dc114e990dd6` (2026-12-29 UTC). Recent history includes documentation corrections around billing state. Pull request #23, for AI provider fallback, is open on `fix/ai-provider-fallback` and is not part of `main`; it is recorded as proposed rather than shipped.

## Discovery limitations

1. This was a remote tracked-file inventory, not a local filesystem crawl. Untracked files, ignored files, local .env files, runtime databases and deployment-only settings are outside scope.
2. The root tree was enumerated recursively. A representative set of high-signal docs/config/source files was fetched and read; not every UI file and every route body was deeply reviewed.
3. GitHub code-search returned no TODO-family hits; this is not a comprehensive regex scan across all extensions.
4. Environment values and secrets were not read. Only the committed example template was inspected.
5. No runtime test suite was executed as part of this documentation-only audit.
