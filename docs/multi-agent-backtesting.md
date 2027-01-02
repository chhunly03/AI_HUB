# Multi-Agent Backtesting and Performance Intelligence

## Dashboard and API

Open `/trading/backtest` and select a crypto symbol, timeframe, outcome horizon and replay step. The Next.js route `POST /api/trading/backtest` loads observed chart candles and forwards them to FastAPI:

- `POST /v1/analyst/backtest/multi-agent`

The service accepts 100-1500 candles, a supported timeframe (5m, 15m, 1h, 4h, 1d), an outcome horizon of 1-100 bars, and a replay step of 1-50 bars. At least 60 historical candles are used before the first signal.

## Causal replay

For each sample, the engine passes only the candle prefix ending at the signal candle close to the existing analyst and deterministic specialist orchestrator. It compares directional specialist stances with the close after the configured number of bars. The outcome candle is never passed into the analysis call.

Signals are sampled at the configured step. If the outcome horizon is longer than the step, forward-return windows overlap; the UI and API disclose this. The API caps replay samples to bound compute time and returns up to 30 sample observations for inspection.

## Agent attribution

The scorecard reports each specialist's directional accuracy only where the specialist emitted bullish/bearish and a later bullish/bearish outcome exists. It also reports stance counts and average forward return aligned to that stance. These are descriptive historical statistics; agents share market evidence and their errors are not independent.

The baseline heuristic directional accuracy is shown separately for comparison. This is not a randomized ablation study and does not prove that an agent caused an improvement.

## Important model-registry limitation

The current approved-model registry does not preserve point-in-time model approval and artifact snapshots. The replay therefore does **not** load today's approved model and apply it to old candles. Doing that would leak future training/approval information into the historical test.

Consequently, the Prediction Analyst is marked neutral/unavailable during this replay and the live Main AI Manager correctly fails closed to WAIT. Manager directional coverage is shown as zero and is **not** a trading-performance score. A proper manager PnL backtest requires immutable model registry snapshots with model creation/approval timestamps, training-data end timestamps, artifact hashes and historical inference compatibility.

## What this version does not claim

- It does not report portfolio return, win rate, profit factor or drawdown for the Main AI Manager because its historical model vote is not point-in-time reproducible.
- It does not place real or paper orders.
- It does not simulate fees, slippage, funding, spread, partial fills or market impact. The output is directional evidence attribution, not executable PnL.
- It does not auto-tune thresholds or promote models.
- No accuracy result is a probability, guarantee or promise of future returns.

## Tests

Run from `ai-service/`:

```bash
pytest -q tests/test_multi_agent_backtesting.py tests/test_multi_agent.py tests/test_analyst_intelligence.py
```
