# Multi-Agent Trading Analyst

## API

The existing chart-facing Next.js route now calls `POST /v1/analyst/multi-agent` in the FastAPI service. The request contract is unchanged: a symbol, selected timeframe, and independently fetched OHLCV candle arrays keyed by supported timeframe (`5m`, `15m`, `1h`, `4h`, `1d`).

The endpoint first runs the existing causal analyst and approved-model gate, then produces six structured specialist reports:

| Specialist | Evidence used |
|---|---|
| Market Analyst | Selected-timeframe trend and ATR-based volatility regime |
| Technical Analyst | EMA trend, RSI momentum and completed-candle structure |
| SMC Analyst | Existing supply/demand, order-block and FVG zone-engine output |
| Liquidity Analyst | Wick sweep against the prior 20 completed candles |
| Prediction Analyst | Only predictions returned by the approved-model gate |
| Risk Analyst | Existing reference entry, stop, TP2 and calculated reward/risk |

The Main AI Manager aggregates those reports. A directional result is retained only when the existing approved-model gate is directional, technical and SMC specialists confirm the same side, market regime does not oppose it, liquidity does not identify an opposing sweep, and the risk gate passes. Missing or conflicting evidence produces WAIT and clears the proposed setup.

## Response

The response preserves the existing analyst fields (`decision`, `timeframes`, `primary_indicators`, `zone_analysis`, `model_analysis`, `setup`, `evidence`, `forecast_tracking`) and adds:

- `multi_agent.mode`: `DETERMINISTIC_SPECIALIST_CONFLUENCE`.
- `multi_agent.manager`: final decision, proposed direction, supporting-agent count, agreement ratio, blockers and summary.
- `multi_agent.agents[]`: each specialist's role, status, stance and evidence.
- `multi_agent.safety`: analysis-only flags and completed-candle/future-data guarantees.

The agreement ratio is a count of specialist stances, not a probability, accuracy score or win rate. Specialist reports are deterministic evidence modules, not six independent LLM calls. This prevents an LLM from inventing indicator values, market prices or technical events. Provider-generated natural-language explanations can be layered on top of these verified reports in a later phase.

## Safety and limitations

- No broker connection, live order placement or auto-trading is enabled.
- Agents use the same causal data cutoff from the existing analyst; unfinished and future candles are excluded.
- The prediction specialist cannot vote directionally without approved-model output.
- Risk is a veto, not a recommendation to trade. ATR levels are reference calculations, not executable orders.
- A WAIT result is expected whenever the evidence is incomplete, conflicting or fails a gate.
- Specialist agreement does not guarantee a profitable outcome or 100% accuracy.

## Tests

Run from `ai-service/`:

```bash
pytest -q tests/test_multi_agent.py tests/test_analyst_intelligence.py tests/test_analyst_model_gate.py
```
