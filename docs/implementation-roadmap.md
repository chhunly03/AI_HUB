# SparkTools AI — Incremental Delivery Roadmap

## Phase 0 — Repository baseline and architecture (current)

- [x] Inspect current Next.js app, auth implementation, trading routes, Supabase schema and package dependencies.
- [x] Document target architecture and service boundaries.
- [x] Document normalized database entities and relationships.
- [x] Document staged implementation and acceptance criteria.
- [ ] Establish baseline builds/tests and capture current behavior before refactoring.\n- [x] Add Module 21 Future Trade Zones first vertical slice: Next.js page, FastAPI engine, Supabase zone/event schema and tests (infrastructure integrations remain open).

## Phase 1 — Monorepo foundation, design system and identity

- Create `frontend/` migration target, `backend/`, `ai-service/`, `infrastructure/`, `docs/`.
- Decide and document migration from current TSX app to requested JavaScript JSX. Migrate routes incrementally; do not mass-rename blindly.
- Add dark-first responsive tokens and reusable shadcn-style primitives; preserve the existing SparkTools brand identity.
- Bootstrap Java 21 / Spring Boot 3, Python FastAPI and Docker Compose.
- Implement Spring Security, password hashing, JWT access tokens, refresh-token rotation and role checks.
- Write and test compatibility migration for existing Supabase accounts, saved generations and chat history.
- Acceptance: existing users/data are preserved; registration/login/refresh/logout and cross-user isolation tests pass; no payment code exists.

## Phase 2 — PostgreSQL schema and market data foundation

- Add versioned Flyway migrations for normalized entities and indexes.
- Implement instrument catalog and provider interfaces for quotes/candles.
- Implement crypto, forex, gold and oil provider adapters; document coverage and terms.
- Normalize timestamps to UTC; validate OHLC invariants; detect stale data and expose source/as-of metadata.
- Add Redis cache and provider health metrics.
- Acceptance: provider contract tests, candle ordering/deduplication tests, stale-feed tests and API integration tests pass.

## Phase 3 — Indicators, deterministic analysis and AI explanation\n\n- [x] Initial Module 21 zone engine: pivot supply/demand, FVG, displacement order blocks, liquidity clusters/sweeps, BOS/CHoCH, premium/discount, heuristic zone strength and conditional WAIT scenarios.\n- [ ] Complete breaker/mitigation rules, multi-timeframe matrix, lifecycle persistence, alerts and historical zone backtests.

- Implement RSI, MACD, EMA/SMA, ATR, Bollinger Bands, volume and momentum in the AI service.
- Implement market structure, swing levels, volatility and multi-timeframe alignment.
- Implement deterministic signal scoring and risk validation; allow WAIT/NO TRADE.
- Add optional LLM explanation using only verified structured facts.
- Acceptance: fixture-based indicator tests; no invented prices; stale/missing data forces WAIT; structured response schema validated.

## Phase 4 — Dashboard, live desk and AI chat

- Build responsive market dashboard, watchlists and live trading desk using Lightweight Charts.
- Add WebSocket quote/candle updates and reconnect/backoff behavior.
- Rebuild conversational assistant with isolated per-conversation context; each request prioritizes latest user question and latest completed candles, not stale assistant prose.
- Show green bullish/profit and red bearish/stop zones with entry, stop and targets; clearly label AI-generated setup and data freshness.
- Acceptance: latest/right-edge candle tests, selected timeframe consistency, chat-history isolation, chart loading/error states and mobile tests.

## Phase 5 — Signals, risk calculator and verified track record

- Implement signal lifecycle: created, active, target hit, stop hit, expired, cancelled.
- Implement multiple targets and immutable signal event history.
- Build position sizing, pip/contract value, break-even and multi-target calculations with instrument specs.
- Calculate win rate, profit factor, average R, drawdown and equity curve only from verified resolved outcomes.
- Acceptance: deterministic financial calculation tests, no fabricated results, idempotent outcome resolution.

## Phase 6 — News intelligence and economic calendar

- Add replaceable news/calendar adapters, attribution and source URLs.
- Add deduplication, sentiment and impact classification with model limitations disclosed.
- Add affected-instrument mapping and English/Khmer UI support.
- Acceptance: provider attribution, duplicate ingestion and timestamp tests.

## Phase 7 — Journal, screenshot analyzer and backtester

- Add journal CRUD, tags, screenshots and analytics.
- Add safe chart upload and visual analysis, clearly separating screenshot estimates from verified prices.
- Add strategy definitions and historical backtesting with fees/spread, no look-ahead bias and reproducible results.
- Acceptance: upload validation tests, ownership tests, backtest fixture and look-ahead-bias tests.

## Phase 8 — Telegram and event-driven workflows

- Add secure Telegram linking and verification.
- Publish signal/news/outcome events to Kafka; deliver notifications with retry, deduplication and logs.
- Add quiet hours and per-user notification preferences.
- Acceptance: duplicate event tests, retry/dead-letter tests and credential encryption tests.

## Phase 9 — Developer API, admin operations and optional MT5 adapter

- Add scoped API keys, rate limits, OpenAPI and audit logs.
- Add role-protected admin views for users, signal moderation, provider health, jobs and logs.
- Add MT5 adapter only after a separate security review; demo-only default, live execution disabled until explicit authorization and risk guardrails.
- Acceptance: RBAC, API-key scope, rate-limit, audit and emergency-stop tests.

## Phase 10 — Production hardening and release

- Run backend integration, AI service, frontend, migration and security tests.
- Add metrics, tracing, alerting, backups, restore drills and runbooks.
- Validate Docker Compose local setup and production deployment manifests.
- Publish environment-variable reference, API docs, ERD and operational playbooks.
- Acceptance: reproducible clean deployment, health/readiness checks, no committed secrets and all critical tests green.

## Global non-negotiable rules

- No payments, subscriptions, billing, checkout, pricing plans, invoices or payment administration.
- No fake live data, candles, signal outcomes, backtest results or performance.
- Never expose provider, LLM, Telegram or broker secrets in browser bundles.
- Every user-owned resource is scoped to the authenticated user.
- Every feature is reported as complete only after implementation and tests.
- Broker auto-execution remains disabled by default; no live execution in early phases.
