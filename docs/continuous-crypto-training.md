# AI_HUB continuous crypto training

## What is implemented

- Historical OHLCV ingestion with configurable Bybit Spot and Binance provider failover.
- Bybit V5 public spot klines are requested first by default; Binance public klines are fallback.
- Binance fallback tries api.binance.com and api1/api2/api3.binance.com.
- Provider and timeout settings are configurable through Docker Compose environment variables.
- Scheduled training cycles in the FastAPI service when TRAINING_AUTO_ENABLED=true.
- Candidate model creation through the existing chronological, forward-label-purged ensemble pipeline.
- A persistent scheduler status file in the model registry volume, exposed by GET /v1/training/models.
- Failed symbol/timeframe targets are recorded individually; one failed target does not stop the rest.
- The scheduler records which provider supplied each successful training dataset.
- The scheduler never auto-approves a model. Candidate promotion remains an explicit action through the existing approval endpoint and validation gate.

## Docker configuration

The Compose service enables the scheduler for BTCUSDT, ETHUSDT and SOLUSDT on the 1h timeframe by default. It runs once at startup and then every 24 hours. Override with:

- TRAINING_AUTO_ENABLED=true
- TRAINING_AUTO_SYMBOLS=BTCUSDT,ETHUSDT,SOLUSDT
- TRAINING_AUTO_TIMEFRAMES=1h
- TRAINING_AUTO_CANDLES=1000 (clamped to 500–1000)
- TRAINING_AUTO_INTERVAL_SECONDS=86400 (minimum one hour)
- TRAINING_DATA_PROVIDERS=bybit,binance (provider order; defaults to Bybit first)
- TRAINING_HTTP_TIMEOUT_SECONDS=10 (per request, clamped to 3–60 seconds)
- TRAINING_BINANCE_BASE_URLS=https://api.binance.com,https://api1.binance.com,https://api2.binance.com,https://api3.binance.com

No market-data API key is required for these public historical kline endpoints. If your network blocks both exchanges, the collector will still fail and report each provider error; this code cannot override ISP, firewall, proxy or regional network restrictions.

## Evaluation and safety

The existing engine uses chronological 80/20 holdout evaluation and purges training examples whose forward labels overlap the validation period. It reports accuracy, balanced accuracy, macro F1, precision/recall, a majority-class baseline, confusion matrix and a simplified paper backtest.

These results are not proof of future profitability. The current backtest has simplified execution assumptions and does not model market impact, funding, partial fills or latency. Do not treat model confidence as a guarantee. A candidate is not used for live BUY/SELL decisions merely because training completed.

## Local run

    docker compose up -d --build ai-service
    docker compose logs -f ai-service

Check http://localhost:8000/v1/training/models for model versions, the scheduler's last run, and the actual data provider used for each successful target. The dashboard is available at http://localhost:3000/training.
