# Predictive Market Intelligence Engine

## What is implemented

- Binance OHLCV history can be requested up to 1,000 candles for the forecast route.
- FastAPI exposes POST /v1/forecast.
- A pure-Python ridge-regression model uses lagged returns, realized volatility, moving-average spread, RSI, volume z-score and candle shape.
- Training examples are only admitted after their forward target horizon has elapsed. The chronological validation loop only trains on labels matured before each validation origin.
- Forecasts are generated for 15m, 1h, 4h and 24h when the selected candle resolution and available history support those horizons.
- The UI shows empirical lower/upper residual ranges and a hypothetical projected midpoint path. These are statistical scenarios, not certain future prices.
- Forecast records are stored in SQLite and evaluated when later candle data reaches their target timestamp.
- Recent forecast error is compared with an older baseline to flag a simple drift threshold.
- Existing supply/demand, order-block, FVG and liquidity analysis remains a separate technical-zone layer.

## Important limitations

- The first model is a transparent baseline ML model, not a deep-learning model or a fully production-validated trading system.
- Historical directional hit rate is an out-of-sample diagnostic, not the probability that the next forecast will succeed.
- Probability calibration is intentionally not displayed. It should only be enabled after collecting enough independent, out-of-sample outcomes and validating calibration by symbol and horizon.
- A projected line is a hypothetical path through forecast midpoints, not a claim that price will follow that path.
- Forecasts are unavailable when there is not enough history or when the chart timeframe is coarser than the requested horizon.
- SQLite persistence is local to the AI service filesystem. For persistent production records, mount a durable volume at FORECAST_DB_PATH (default: data/forecasts.sqlite3) or migrate the table to a managed database before deploying to an ephemeral container/serverless host.
- Binance public market data is subject to connectivity, rate limits and exchange availability. The model cannot predict unexpected news, exchange outages or market gaps.

## Local run

From D:\AI_HUB\ai-service, start the service using the existing virtual environment:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Keep FUTURE_ZONES_AI_URL=http://127.0.0.1:8000 in the Next.js .env.local.

The Next.js chart calls /api/trading/forecast, which loads up to 1,000 candles and proxies them to FastAPI. The AI chat is not on the chart forecast request path.

## Verification

Run the Python tests:

```powershell
cd D:\AI_HUB\ai-service
.\.venv\Scripts\python.exe -m pytest -q
```