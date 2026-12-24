# AI_HUB continuous crypto training

## What is implemented

- Historical OHLCV ingestion with configurable Bybit Spot and Binance provider failover for both scheduled and manual training.
- Manual training fetches historical candles inside the AI service via POST /v1/training/train-historical; it no longer depends on the website chart route's Binance-only feed.
- Advanced direction features (20 causal OHLCV features) include returns, volatility, ATR, EMA spreads, RSI, MACD proxy, Bollinger position, volume momentum, candle wicks/body and a simple trend/range regime feature.
- Soft-voting ensemble combines balanced Random Forest, Extra Trees and HistGradientBoosting classifiers. No deep-learning/LSTM dependency is introduced in this version.
- Bybit V5 public spot klines are requested first by default; Binance public klines are fallback.
- Binance fallback tries api.binance.com and api1/api2/api3.binance.com.
- Provider and timeout settings are configurable through Docker Compose environment variables.
- Scheduled training cycles in the FastAPI service when TRAINING_AUTO_ENABLED=true.
- Candidate model creation through a chronological 80/20 holdout with forward-label purge; feature calculations use only candles available at each prediction timestamp.
- Validation reports both majority-class accuracy and a like-for-like balanced-accuracy baseline.
- Approval requires balanced accuracy above a minimum threshold and its balanced baseline, macro F1 of at least 0.35, at least 30 holdout trades, positive net holdout return after estimated costs, and maximum drawdown no greater than 25%.
- The dashboard displays data provider per scheduler target and hides approval actions for candidates that fail the server-side gate.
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

The engine uses a chronological 80/20 holdout and purges training examples whose forward labels overlap the validation period. The feature set is versioned as ohlcv-regime-v2. It combines three tree-based classifiers; it is an advanced tabular ensemble, not an LSTM or Transformer model. It reports accuracy, balanced accuracy, macro F1, precision/recall, a majority-class baseline, confusion matrix and a simplified paper backtest.

These results are not proof of future profitability. The current backtest has simplified execution assumptions and does not model market impact, funding, partial fills or latency. Do not treat model confidence as a guarantee. A candidate is not used for live BUY/SELL decisions merely because training completed.

## Local run

    docker compose up -d --build ai-service
    docker compose logs -f ai-service

Manual training uses the same provider failover endpoint as scheduled training. A provider/network failure returns an explicit error; no synthetic candles are generated to fill gaps.

Check http://localhost:8000/v1/training/models for model versions, the scheduler's last run, and the actual data provider used for each successful target. The dashboard is available at http://localhost:3000/training.


## Trading knowledge and analyst integration

The AI service exposes `GET /v1/knowledge/trading`, a versioned reference pack covering market structure, support/resistance, supply and demand, order blocks, fair value gaps, liquidity pools and sweeps, BOS, CHoCH, premium/discount, volatility and risk management. The conversational analyst retrieves this reference and uses it as an evidence checklist; it is not additional live market data and does not fine-tune the Gemini foundation model.

The crypto analyst also requests `POST /v1/training/predict` when at least 50 chart candles are available. This endpoint only loads an explicitly ACTIVE model matching symbol, timeframe and horizon. It returns WAIT when no compatible approved artifact exists, the artifact is missing/incompatible, the model predicts neutral, or its top-class probability is below the configured 0.55 threshold. The Next.js analyst requires agreement between its own proposed direction, the verified EMA trend and the model output; disagreement forces WAIT. Stocks, forex, commodities, indices and ETFs do not use this crypto-trained classifier.

SMC zones and liquidity are interpretations of price action. OHLCV does not reveal actual order-book liquidity, stop orders, participant identities or institutional intent. The analyst must label unconfirmed concepts as unconfirmed and never invent levels or probabilities.
