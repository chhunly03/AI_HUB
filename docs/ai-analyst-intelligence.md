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
