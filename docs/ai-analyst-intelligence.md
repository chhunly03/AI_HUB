# AI Analyst Intelligence Engine

## API

The FastAPI service exposes `POST /v1/analyst/analyze`. Supply a symbol, selected timeframe, and independently fetched candle arrays keyed by timeframe (supported: 5m, 15m, 1h, 4h, 1d). Every series must contain at least 35 completed, valid, unique OHLCV candles.

The engine aligns all supplied feeds to the earliest latest completed-candle close. It excludes unfinished candles, rejects duplicate timestamps and invalid OHLCV, and returns `data_as_of` so callers can audit the exact information cutoff.

The response contains EMA 9/21, RSI 14, ATR 14, volume ratio, candle direction, 20-candle breakout structure, per-timeframe trend, a transparent heuristic confluence score, zone-analysis output, evidence, and a BUY/SELL/WAIT-style decision (BULLISH/BEARISH/WAIT in the API).

Scores are points, not probabilities. A directional setup is only returned when the score and directional agreement gates pass and active directional zone confluence exists. Entry/stop/targets are ATR-based research reference levels from the latest completed close, not orders or guaranteed outcomes. No execution is performed.

## Local tests

Run from `ai-service/`:

```bash
pytest -q tests/test_analyst_intelligence.py
```

## Trading chart integration

The Next.js trading chart calls `POST /api/trading/ai-analyst` for supported chart timeframes (5m, 15m, 1h, 4h, 1d). The server route fetches the five market-data feeds through the existing chart API, then forwards them to the internal FastAPI endpoint. The browser never receives the FastAPI service URL.

The chart displays the current decision, bullish/bearish heuristic points, trend and momentum readings, RSI, volume ratio, structure, and the analysis cutoff in Cambodia time. When the engine returns a qualified setup, the chart can draw reference entry, stop-loss and take-profit levels using the existing **Advanced analysis → AI overlays** control. The analysis refreshes periodically and is cancelled when the selected market, symbol or timeframe changes.

If the service is not configured or any timeframe feed is unavailable, the UI shows the error and does not invent a decision or price level. Existing conversational analysis, chart tools, forecast panel, zones and simulated BUY/SELL controls remain separate.

## Forecast tracking and accuracy evaluation

Every successful `POST /v1/analyst/analyze` now attempts to record one immutable observation for each of the 15m, 1h, 4h and 24h evaluation horizons. A unique key on symbol, selected timeframe, completed-candle cutoff and horizon prevents repeated chart refreshes from duplicating the same observation. Tracking is best-effort: a database write failure is surfaced as `forecast_tracking.status=UNAVAILABLE` and does not suppress the live analysis response.

The SQLite ledger stores the decision, issue time, `data_as_of` cutoff, reference close, heuristic side scores, optional ATR-based entry/stop/targets and model version. Docker Compose stores it at `/srv/data/analyst_tracking.sqlite3` on the existing `forecast_data` volume. Local runs use `data/analyst_tracking.sqlite3` unless `ANALYST_TRACKING_DB_PATH` is configured.

- `POST /v1/analyst/forecasts/record`: idempotently record an observation (also called automatically by the analyst endpoint).
- `POST /v1/analyst/forecasts/evaluate`: evaluate matured observations against supplied OHLCV candles.
- `GET /v1/analyst/forecasts/performance?symbol=BTCUSDT&timeframe=1h`: return totals, per-horizon metrics and recent observations.
- Next.js dashboard: `/trading/accuracy`. Refreshing the dashboard fetches the selected chart candle history, evaluates any matured observations, then displays the updated results.

Directional accuracy compares the first available candle close at or after each horizon target with the recorded reference close; WAIT decisions are excluded. For qualified setups, the evaluator checks stop-loss and TP1 touches after the data cutoff. If both levels appear inside the same OHLC candle, it conservatively records stop-first ambiguity. A forecast is not evaluated until its horizon has matured and a candle at/after the target is available.

The evaluation is deliberately transparent but limited: OHLC data cannot reveal intrabar event order, and this first version does not deduct fees, spread, funding or market impact. Average return is a raw directional close-to-close observation, not a portfolio return. Do not compare small sample sizes as if they were statistically reliable. No automatic model promotion, trade execution or guarantee is introduced.
