# Module 21 — Future Trade Zones

## Delivered in the first vertical slice

- Dedicated Next.js route: `/future-trade-zones`.
- Candle overlay chart with detected supply, demand, FVG and order-block bands.
- Market selection for Gold, Forex, Crypto and Oil; symbols are editable.
- Timeframes: 5m, 15m, 1h, 4h and 1d.
- FastAPI `POST /v1/zones/analyze` with validated OHLCV input.
- Deterministic supply/demand pivots, FVGs, displacement order blocks, confirmed breaker blocks (order-block invalidation followed by a rejection retest), mitigation blocks (valid order-block retest and directional close), liquidity clusters/sweeps, BOS/CHoCH, premium/discount, and previous UTC day/week levels where candle history covers those periods.
- Zone score decomposed into freshness (20), departure (20), liquidity confluence (15), market structure (15), higher-timeframe alignment (15), historical reactions (10), and volume confirmation (5). This is a heuristic confluence score, never a win probability.
- Conditional bullish/bearish scenarios and explicit WAIT when requirements are not met.
- Supabase SQL migration for zone records and immutable lifecycle events.
- FastAPI Dockerfile and fixture tests.

## Start the AI service

From `ai-service/`:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Set the Next.js server environment variable `FUTURE_ZONES_AI_URL=http://127.0.0.1:8000` for local development. In production, point it at the private FastAPI service URL. Do not expose this internal service publicly without authentication and rate limiting.

Run tests from `ai-service/`:

```bash
pytest -q
```

Run `supabase/future_trade_zones.sql` in the Supabase SQL editor after the existing custom-auth migration. Direct browser reads are denied because the current app uses custom `app_sessions` authentication rather than Supabase Auth. The future Spring API must enforce `app_users` ownership and access data server-side.

## Current limitations — not yet complete

The first slice is not the complete requested production module:

1. Spring Boot endpoints, WebSocket streaming, Redis caching, Kafka topics/consumers, scheduled refresh and alert delivery are not present in the repository yet.
2. The SQL schema exists, but the current Next.js route does not persist zone snapshots or lifecycle events yet.
3. The current chart endpoint is the existing public-provider adapter. Provider availability, delayed feeds and instrument coverage vary; every analysis timestamp and source must be checked.
4. Multi-timeframe confirmation currently uses daily candles as the higher-timeframe input for non-daily analyses. A full 5m/15m/1h/4h/1d matrix is still needed.
5. Previous day/week levels are returned only if the selected candle history contains complete prior periods.
6. Formal alert subscriptions, FVG fill events, persistent zone lifecycle events and historical zone backtesting still need dedicated implementation. Breaker/mitigation detection is now available but remains a deterministic heuristic requiring broader market fixtures and walk-forward validation.
7. Support/resistance are exposed as confirmed swing levels, not separate scored zone objects.
8. The first-pass structure/zone heuristics require fixture expansion and walk-forward/backtest validation before any production trust.

## Safety and interpretation

- Detected zones are derived from observed historical candles.
- Expected future zones and scenarios are conditional hypotheses, not forecasts or guarantees.
- No synthetic candle, price, news item, probability or performance result may be displayed.
- WAIT is the correct result when data is stale, incomplete or confluence is insufficient.
- No broker order placement or automatic trade execution is implemented.
- A stop/target estimate is an analytical reference only; spread, slippage, fees, contract size and execution venue are not modeled in this first slice.
