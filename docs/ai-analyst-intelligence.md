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
