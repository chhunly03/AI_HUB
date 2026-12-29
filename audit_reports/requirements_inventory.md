# AI_HUB Requirements Inventory — Summary

**Audit date:** 2026-12-30  
**Baseline:** `main` at `1d929edd7a11f035a715f9326ea9dc114e990dd6`  
**Machine-readable inventory:** [requirements_inventory.json](./requirements_inventory.json)

## Executive summary

The repository is an existing Next.js 16 / React 19 / TypeScript application with a Python FastAPI AI service, Supabase-backed custom authentication and history, trading analysis, zone detection, forecast/training modules, a local Kafka stream, paper trading and a persisted AI Manager work queue.

The most important audit finding is that **the documentation describes multiple different product directions and contains contradictory or stale status statements**. In particular, current README says the product is free-only with no admin or billing functionality, while older feature and billing documents still describe admin allowlists, credits, plan entitlements or historical payment work. These must be reconciled before using the docs as a source of truth.

The audit extracted **44 traceable requirements** across Functional, Non-Functional/Technical and Operational categories. Each item has an ID, source reference, status, verification note and priority. Statuses are evidence-based and deliberately distinguish code presence from production readiness.

## Category counts

| Category | Count |
|---|---:|
| Functional | 24 |
| Non-Functional/Technical | 12 |
| Operational | 8 |
| **Total** | **44** |

## Priority distribution

| Priority | Count | Meaning |
|---|---:|---|
| P0 | 12 | Safety, correctness, security or release policy |
| P1 | 26 | Core product behavior and required engineering capabilities |
| P2 | 6 | Important follow-on UX and integration work |

## Key explicit asks

1. Preserve the current AI_HUB functionality, user data and trading desk while making incremental changes.
2. Provide an AI productivity workspace and conversational AI tools.
3. Provide a multi-market trading analyst with multi-turn chat context and verified quote/candle data.
4. Provide a professional candlestick chart with indicators, overlays, drawings and timeframe controls.
5. Detect supply/demand, SMC structures, liquidity, FVGs, order blocks, breaker/mitigation blocks and market structure.
6. Produce conditional future scenarios and 15m/1h/4h/24h forecast ranges without claiming certainty.
7. Train crypto models from historical OHLCV, evaluate chronologically, register candidates and require explicit approval.
8. Use approved compatible models in the live crypto analyst; disagreement or missing evidence must produce WAIT.
9. Provide paper trading with server-side risk controls and an isolated testnet credential milestone; no live order execution by default.
10. Provide the AI Manager's Main Manager → Sub-Manager → specialist workflow, independent QA/review, feedback/fix and final verification with real evidence.
11. Improve provider reliability and failover. The AI provider fallback implementation is proposed in open PR #23 and is not yet on main.
12. Do not deploy to Vercel or production without explicit owner authorization.

## Key implicit requirements

- All user-owned resources must be isolated by authenticated user identity.
- Every trading signal and forecast must be traceable to a timestamped, completed-candle data cutoff.
- OHLCV validation, deduplication, stale-data handling and causal multi-timeframe alignment are required before a directional decision.
- No fabricated market data, probabilities, trade outcomes, model accuracy or AI analysis may be shown.
- Candidate models must not silently become active; registry state and compatibility must be enforced server-side.
- Secret material must remain server-side, be masked in logs and never be included in error responses or client bundles.
- Backtests must disclose assumptions and avoid look-ahead bias; ambiguous OHLC stop/target events should be handled conservatively.
- Health/readiness must distinguish application process health from dependency readiness.
- Persistent SQLite volumes need a production durability, backup and restore strategy.
- A task is not complete merely because an AI agent wrote a plan; implementation, tests and independent review require real execution evidence.

## Highest-risk findings

### 1. Documentation conflicts

- README says no admin page, payment pages, checkout, subscription billing or manual payment review.
- `docs/FEATURE_IMPLEMENTATION_STATUS.md` still says an admin overview endpoint/page exists and describes `ADMIN_EMAILS`.
- `docs/CREDITS_AND_BILLING_SETUP.md` and older monetization artifacts retain historical plan/credit/payment language.
- Product roadmap still contains subscription monetization proposals while the current product boundary says free-only.
- These docs need a single owner-approved statement of current product policy and a dated archive for superseded plans.

### 2. Architecture target is not current implementation

- Current frontend is TypeScript/TSX; architecture describes a future JavaScript JSX target.
- FastAPI exists, but a Spring Boot Java 21 API is not present in the inspected tree.
- Docker Compose includes a local single-node Kafka and FastAPI service, but no Redis or PostgreSQL service container.
- Current account data is Supabase Postgres, while some analyst/forecast/paper ledgers use SQLite.

### 3. Trading features are useful but not production-complete

- Zone and forecast modules are analysis-only and have documented data, model and backtest limitations.
- Zone snapshot/lifecycle persistence and alert delivery remain incomplete.
- The chart's advanced manual drawing suite and cross-device drawing sync remain incomplete.
- The training ensemble is tree-based, not deep learning; metrics do not prove profitability.
- The current model gate is crypto-specific.

### 4. Manager orchestration is only partly autonomous

- Task intake, role work queues and event history are persisted.
- The Gemini stage adapter is request-driven; it does not run as a background autonomous worker.
- Implementation intentionally stops at a proposal/blocked state where repository writes are not available.
- QA execution, independent diff review, automated fix/retest and final verification need real GitHub/test-runner integrations.

### 5. Verification gaps

- Main CI runs typecheck/build and Python tests.
- Browser tests run in a separate workflow and require test-account secrets.
- Postman is a documented/manual collection rather than a CI job.
- Main `package.json` has no unit-test script.
- This audit did not run tests; the output is a source/documentation audit, not a runtime certification.

## Recommended order

1. Resolve product-policy conflicts (free-only vs billing/admin legacy docs).
2. Establish baseline green typecheck, build, Python tests and Playwright tests.
3. Close AI provider fallback PR #23 after reviewing its implementation and passing checks.
4. Finish data-quality, stale-data, ownership and secret-leak regression coverage.
5. Prioritize missing trading chart/zone lifecycle and forecast persistence/alerts by owner acceptance criteria.
6. Implement real AI Manager repository/test-runner adapters with least-privilege credentials and evidence gates.
7. Decide whether/when to migrate from TSX/Supabase/Next route handlers toward the Spring Boot target architecture.
8. Add production-grade observability, durable storage, backup/restore and release runbooks.

## How to maintain this inventory

- Keep requirement IDs stable; do not recycle retired IDs.
- Add a source reference and acceptance criterion to every new ask.
- Change status only after inspecting implementation and tests.
- Record contradictory requirements in `traceability_and_ambiguity_notes.md`.
- Re-run discovery whenever a major feature, roadmap or architecture changes.
