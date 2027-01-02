# SparkTools AI

SparkTools AI is a Next.js AI workspace for students, creators and businesses.

## Features

- AI Chat, AI Writer, Email Generator, Text Summarizer and Translator.
- Business Name Ideas, Social Media Assistant, Code Assistant, Grammar & Rewrite, Study Tutor and Business Planner.
- AI Document Studio, PDF Assistant and AI Image Studio.
- Conversational Global Trading Analyst for crypto, worldwide stocks, forex, commodities, global indices and ETFs, with multi-turn context and Binance / Yahoo Finance quote snapshots.
- Prompt library and signed-in dashboard with saved generations, favorites and folders.
- Custom user registration and login with secure HTTP-only sessions.
- Free access to the available AI tools; no paid plans, checkout or subscription billing.

The website has no admin dashboard, admin-only routes, admin account allowlist, payment pages, checkout, subscription billing, manual payment-review pages, or Telegram payment-approval webhook. User prompts are not forwarded to an administrator or Telegram chat.

## Environment variables

Configure server-side values in Vercel Project Settings → Environment Variables:

- `GEMINI_API_KEY`: Google Gemini API key (required for AI generation).
- `GEMINI_MODEL`: optional Gemini model override.
- `GEMINI_IMAGE_MODEL`: optional image model override.
- `GEMINI_DOCUMENT_MODEL`: optional document model override.
- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only Supabase service-role key; never expose it to the browser.
- `NEXT_PUBLIC_SUPABASE_URL`: Supabase project URL used by browser-side integrations.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase public anon key where browser-side Supabase access is needed.
Never expose service-role keys or Gemini keys in browser code or commit them to Git.

## User accounts and saved history

The account workspace at `/account` uses custom password authentication stored in Supabase. Users can register, sign in and access their own saved generations. The server validates an HTTP-only session cookie and accesses private tables with the service-role key.

Before enabling custom accounts, run `supabase/custom_auth.sql` in the Supabase SQL Editor. This creates the `app_users`, `app_sessions` and `ai_generations` tables.

Run `supabase/cloud_chat_history.sql` after `supabase/custom_auth.sql` to enable cloud-synced chat history for signed-in users. Guests continue to use browser-local chat history.

## AI Trading Analyst

The `/trading` workspace provides a ChatGPT-style multi-turn conversation. It supports crypto, worldwide stocks, forex, commodities, indices and ETFs. For quote context it attempts Binance 24-hour ticker data for supported crypto pairs and Yahoo Finance chart snapshots for other supported tickers. Public quote endpoints can be delayed, unavailable or rate-limited; a quote is not a full candle feed, and the analyst must never invent missing news, chart patterns or indicator values. Signed-in conversation sync uses the existing `supabase/cloud_chat_history.sql` migration; guests retain local browser history.

The analyst is educational only. It does not connect to brokers, execute trades or guarantee returns. The `/trading/accuracy` dashboard records distinct AI Analyst decisions and evaluates matured 15m, 1h, 4h and 24h outcomes against subsequent chart candles. See [AI Analyst intelligence documentation](docs/ai-analyst-intelligence.md) for evaluation rules and limitations.

### Dual-provider GPT and Gemini routing

AI text requests can use task-based routing rather than relying only on a fixed provider order. Trading analysis and code-generation tasks prefer OpenAI; text-document tasks prefer Gemini. If the preferred provider is unavailable, the configured provider fallback order is used. PDF document analysis remains on Gemini's existing multimodal document endpoint; this change does not claim to add video/audio processing or Google Search grounding.

For trading analysis, GPT is the primary analyst when its key is configured. When both GPT and Gemini are configured and `AI_DUAL_REVIEW_ENABLED=true`, Gemini independently reviews the same verified market evidence. A directional disagreement forces the displayed setup to WAIT; a missing review never fabricates a second opinion and does not block the primary answer. Provider identity and review status are returned as response metadata. This is a disagreement check, not a guarantee of correctness.

The existing `OPENAI_API_KEY`, `OPENAI_MODEL`, `GEMINI_API_KEY` and `GEMINI_MODEL` variables are reused; no duplicate keys are needed. Optional routing setting: `AI_DUAL_REVIEW_ENABLED=true`. Keep both API keys server-side and never commit real secrets. Each provider bills API usage separately.

## Future Trade Zones (Module 21)

A first implementation slice is available at `/future-trade-zones`. It uses a separate FastAPI analysis engine (`ai-service/`), the existing public candle adapter, and the `supabase/future_trade_zones.sql` migration. Set `FUTURE_ZONES_AI_URL` to the private FastAPI service URL. See [Module 21 documentation](docs/future-trade-zones.md) for setup, current coverage and remaining integration work. This is analysis-only; it does not execute trades.

## Multi-Agent Performance Lab

The `/trading/backtest` dashboard replays completed historical candles through the deterministic specialist agents and scores each directional stance against later observed candles. It enforces causal historical prefixes and deliberately excludes current approved models from past timestamps because the model registry does not yet preserve point-in-time approval snapshots. The dashboard therefore reports agent evidence attribution and heuristic baseline accuracy, not fabricated Main AI Manager PnL. See [Multi-Agent Backtesting documentation](docs/multi-agent-backtesting.md).

## AI Manager Command Center

The `/manager` workspace accepts owner tasks and creates a persisted workflow for the Main AI Manager, Sub-Manager, implementation, QA (Playwright/Postman), independent review, feedback/fix and final verification roles. Run `supabase/ai_manager.sql` after the custom auth migration. This first slice provides authenticated task intake, role work queues and audit history; actual autonomous LLM worker execution and automated test-runner orchestration require separately configured worker adapters. See [AI Manager orchestration documentation](docs/ai-manager-orchestration.md).

## Self-learning crypto model training

The `/training` dashboard supports historical crypto ensemble training, chronological holdout evaluation, model registry and explicit candidate approval. Docker Compose enables continuous historical retraining for BTCUSDT, ETHUSDT and SOLUSDT on 1h candles by default; candidates are never auto-promoted. Configure `TRAINING_AUTO_ENABLED`, `TRAINING_AUTO_SYMBOLS`, `TRAINING_AUTO_TIMEFRAMES` and `TRAINING_AUTO_INTERVAL_SECONDS` to control it. See [continuous training documentation](docs/continuous-crypto-training.md).

## Real-time Kafka market stream

A local Kafka KRaft pipeline streams Binance kline updates through market.candles into the trading chart using Server-Sent Events, with a direct Binance fallback when Kafka is offline. See docs/kafka-market-stream.md. Set FUTURE_ZONES_AI_URL=http://localhost:8000 in .env.local, then run docker compose up -d --build kafka market-stream ai-service and npm run dev. The bundled single-node broker is for local development, not production.

## Start all local services with one command

Requirements: Node.js 22+, npm dependencies installed, and Docker Desktop (or a Docker Engine with the Compose plugin) running.

1. Copy `.env.example` to `.env.local` and configure the required Gemini and Supabase values for the features you use.
2. Install frontend dependencies once with `npm install`.
3. From the repository root, run:

```bash
npm run dev:all
```

This command builds and starts the Kafka broker, Binance market-stream worker and FastAPI AI service using Docker Compose, then starts the Next.js development server on the host. Open http://localhost:3000. The host-side Next.js process receives `FUTURE_ZONES_AI_URL=http://localhost:8000` by default. Press Ctrl+C to stop the web server and shut down the Compose services; named data/model volumes are preserved. To run only the web app, continue using `npm run dev`.

## Development and checks

- Node.js 22 or newer.
- `npm install`
- `npm run dev`
- `npm run typecheck`
- `npm run build`
- `npm run test:unit` — Node.js unit tests.
- `npm run test:e2e` — Playwright end-to-end tests (requires the configured browser and application environment).
- `cd ai-service && python -m compileall -q app tests && pytest -q` — Python syntax and service tests.

The health endpoint is `GET /api/health`. Its `ready` field indicates whether the Gemini API key is configured; it does not prove every integration or payment service is healthy.

## Deployment

The Vercel project should be connected to this repository's `main` branch. A push to `main` can trigger a production deployment when Vercel project settings and deployment capacity allow it. Verify the deployed commit in Vercel after each push.
