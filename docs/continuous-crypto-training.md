# AI_HUB continuous crypto training

## What is implemented

- Historical Binance OHLCV ingestion for configured crypto symbols and intervals.
- Scheduled training cycles in the FastAPI service when `TRAINING_AUTO_ENABLED=true`.
- Candidate model creation through the existing chronological, forward-label-purged ensemble pipeline.
- A persistent scheduler status file in the model registry volume, exposed by `GET /v1/training/models`.
- Failed symbol/timeframe targets are recorded individually; one failed target does not stop the rest.
- The scheduler never auto-approves a model. Candidate promotion remains an explicit action through the existing approval endpoint and validation gate.

## Docker configuration

The Compose service enables the scheduler for BTCUSDT, ETHUSDT and SOLUSDT on the 1h timeframe by default. It runs once at startup and then every 24 hours. Override with:

- `TRAINING_AUTO_SYMBOLS=BTCUSDT,ETHUSDT,SOLUSDT`
- `TRAINING_AUTO_TIMEFRAMES=1h`
- `TRAINING_AUTO_CANDLES=1000` (clamped to 500–1000)
- `TRAINING_AUTO_INTERVAL_SECONDS=86400` (minimum one hour)

Set `TRAINING_AUTO_ENABLED=false` to disable scheduled training. Training uses public historical Binance klines; no market-data API key is required for this ingestion path.

## Evaluation and safety

The existing engine uses chronological 80/20 holdout evaluation and purges training examples whose forward labels overlap the validation period. It reports accuracy, balanced accuracy, macro F1, precision/recall, a majority-class baseline, confusion matrix and a simplified paper backtest.

These results are not proof of future profitability. The current backtest has simplified execution assumptions and does not model market impact, funding, partial fills or latency. Do not treat model confidence as a guarantee. A candidate is not used for live BUY/SELL decisions merely because training completed.

## Local run

```bash
docker compose up -d --build ai-service
docker compose logs -f ai-service
```

Check `GET http://localhost:8000/v1/training/models` for model versions and the scheduler's last run. Existing website dashboard: `/training`.
