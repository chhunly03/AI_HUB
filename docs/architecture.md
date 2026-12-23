# SparkTools AI — Target Architecture

## Repository assessment (2026-12-23)

The current `main` branch is an existing Next.js 16.5.1 application. It has a conversational trading page, public market-data fetches in Next.js route handlers, Gemini-based analysis, custom password authentication backed by Supabase Postgres, HTTP-only session cookies, and cloud/local chat history.

The current repository is not yet the requested multi-service platform:
- Frontend currently uses TypeScript/TSX (not JavaScript JSX), React 19 and Next.js App Router. Tailwind, shadcn/ui, Recharts/Lightweight Charts and Framer Motion are not currently declared in the inspected `package.json`.
- No Spring Boot backend, FastAPI AI service, Docker Compose stack, Redis/Kafka configuration or dedicated platform database migrations were found at the inspected paths.
- Trading candle/quote providers and AI orchestration currently run inside Next.js route handlers.
- Existing account records and saved generations live in Supabase Postgres. The custom `app_users` / `app_sessions` authentication must be migrated carefully; do not break existing accounts or conversation history.
- The trading chart supports the existing four user-facing timeframes: 15m, 1h, 4h and 1D.
- Payment, subscription and billing functionality is explicitly out of scope and must not be introduced.

## Product boundary

Build an original product under the existing SparkTools AI identity, with an original dark trading workspace. Initial supported instrument groups are Gold, Forex, Crypto and Oil. Other markets can be added through provider adapters without coupling the UI to a vendor.

All core features are available without payment, subscription, checkout, billing, pricing tiers or payment administration. No broker execution is enabled by default. MT5 is a later, opt-in adapter and must remain demo-first with explicit user authorization and emergency-stop safeguards.

## Target topology

```text
Browser
  |
  | HTTPS / REST
  v
Next.js 16 frontend (JavaScript JSX target)
  |-- Dashboard, charts, signals, analysis, journal, news, account
  |-- BFF / session-aware API proxy; no provider secrets in browser
  |
  +--> Spring Boot 3 / Java 21 API
  |      |-- Spring Security, JWT access + rotating refresh sessions
  |      |-- Users, preferences, watchlists, signals, journal, risk, news
  |      |-- REST /api/v1 + OpenAPI
  |      |-- WebSocket gateway for authorized live updates
  |      |-- Kafka producers/consumers; idempotent event handlers
  |      |
  |      +--> PostgreSQL (system of record)
  |      +--> Redis (cache, rate limits, coordination)
  |      +--> Kafka (market/signal/news/notification events)
  |      +--> FastAPI AI service (internal network only)
  |      +--> Market/news provider adapters
  |      +--> Telegram notification adapter
  |
  +--> FastAPI AI service (Python 3)
         |-- Provider-independent market-data contracts
         |-- pandas/NumPy/pandas-ta indicator pipeline
         |-- deterministic structure/risk/signal rules
         |-- optional LLM explanation layer
         |-- chart screenshot analysis
         |-- backtest engine (no look-ahead bias)
```

## Service responsibilities

### Frontend — `/frontend` (migration target from current Next app)

- Next.js App Router, JavaScript JSX, Tailwind CSS, shadcn/ui, Framer Motion.
- Lightweight Charts for real candlesticks; Recharts for equity curves and analytics.
- Dark-first tokens: midnight navy `#080D24`, electric purple `#9333EA`, electric blue `#2563EB`, white text, green bullish and red bearish.
- Responsive trading terminal, chat, signals, risk calculator, news, watchlists, journal and personal workspace.
- Calls Spring Boot APIs; never calls private market/LLM/broker providers directly.
- Existing app routes and features are migrated incrementally, not replaced wholesale.

### Backend — `/backend` (Spring Boot 3, Java 21)

Suggested packages: `auth`, `users`, `market`, `signals`, `analysis`, `risk`, `performance`, `news`, `watchlist`, `journal`, `backtest`, `telegram`, `broker`, `developer`, `admin`, `common`.

- Owns authorization, validation, business rules, database transactions and API contracts.
- JWT access tokens are short-lived; refresh tokens are opaque, hashed at rest, rotated on use and revocable.
- Resource queries are always scoped to the authenticated user unless an explicit admin policy permits otherwise.
- OpenAPI, pagination, structured errors, audit logs and integration tests are required.
- Kafka event handlers use unique event IDs / idempotency records to prevent duplicate outcomes or notifications.

### AI service — `/ai-service` (FastAPI)

- Internal service, not publicly exposed by default.
- Separate deterministic analysis from LLM-generated explanation.
- Validates candle freshness and data completeness before producing an actionable structured analysis.
- Missing/stale data must produce WAIT / NO TRADE with a warning, never invented prices.
- Returns symbol, timeframe, bias, signal, entry zone, stop loss, take profits, risk/reward, confidence rationale, supporting indicators, warnings, data timestamp and expiry.
- LLM output cannot override verified market prices, indicators or deterministic risk controls.

### Data and infrastructure

- PostgreSQL is the authoritative record for accounts, instruments, candles, signals, journals and outcomes.
- Redis caches latest quotes/candles and provides bounded rate limiting and distributed locks. Cache keys include provider, instrument and timeframe.
- Kafka topics include `market.candle.closed.v1`, `market.quote.updated.v1`, `analysis.requested.v1`, `signal.created.v1`, `signal.outcome.updated.v1`, `news.article.ingested.v1`, `notification.requested.v1`, and `audit.event.v1`.
- Docker Compose provides local development services with health checks and persistent volumes. Production secrets are injected through environment/secret manager, never committed.

## Market data contract and freshness

Define replaceable interfaces for quotes, candles, news and economic calendars. Normalize all candle timestamps to UTC and store OHLCV with provider/source metadata. Validate OHLC invariants and deduplicate by instrument, timeframe, open time and provider. Each response carries `source`, `asOf`, `isDelayed`, `isStale` and an explicit warning when freshness cannot be guaranteed. Provider limits, terms and attribution must be respected.

Initial timeframes: 15m, 1h, 4h, 1D. Provider-specific unsupported intervals must be resampled only from complete lower-timeframe candles; otherwise return unsupported rather than fabricating candles.

## Authentication migration

Preserve existing Supabase `app_users`, `app_sessions`, `ai_generations` and `cloud_chat_sessions` data. Phase 1 inventories existing password hashes and account IDs. Implement a compatibility migration/import path to the Spring Boot identity store with tested password verification or a safe password-reset transition. Do not silently invalidate existing accounts or copy raw session tokens. Keep user IDs stable where feasible so ownership references remain intact. Revoke legacy sessions only as part of a tested cutover and communicate re-login requirements.

## Security baseline

- HTTPS, secure cookies, CSRF protection where cookie auth is used, CORS allowlist, rate limits and request size limits.
- Password hashing with Argon2id (or a documented secure alternative), JWT rotation, refresh-token reuse detection and session revocation.
- Encrypt Telegram/broker secrets at rest using a managed key; mask secrets in logs.
- Validate uploads by MIME and file signature, limit size, and store outside public web root.
- RBAC for user/operator/admin; enforce ownership in every repository query.
- No secrets in client bundles, source control, logs or error responses.
- MT5 execution disabled by default; demo mode, daily loss limits, spread checks, duplicate-order prevention and emergency stop required before any live capability.

## Observability and reliability

Structured JSON logs with correlation IDs; metrics for provider latency/failure, candle freshness, AI latency, signal lifecycle, Kafka lag, queue retries and WebSocket connections. Readiness checks distinguish process health from dependency readiness. Retries use bounded exponential backoff and dead-letter topics. All jobs and event handlers are idempotent.

## Acceptance principles

A feature is not complete until its API, persistence, authorization, UI states and tests exist. Demo fixtures must be explicitly marked simulated. Track-record metrics must be calculated only from persisted, resolved signals/trades; never fabricate wins, losses or performance.
