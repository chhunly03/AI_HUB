# Predictive Market Intelligence — Phase 3

The Phase 3 dashboard is available at `/trading/intelligence`. It uses the existing public-provider chart adapter for OHLCV and the existing walk-forward Ridge forecast engine; it does not use synthetic prices or automatically approve the separate training-registry models.

## API

- Next.js: `GET /api/trading/forecast/intelligence?market=crypto&symbol=BTCUSDT&timeframe=1h`
- FastAPI: `POST /v1/forecast/intelligence`

The FastAPI endpoint removes unfinished candles before model evaluation. It requires at least 350 completed candles and uses the existing chronological out-of-sample residual quality gate. Horizons that do not beat the no-change baseline with sufficient directional validation remain WAIT / unavailable.

## Conditional future zone watchlist

The response includes `future_zones`: only existing Active or Tested zones returned by the technical zone engine that intersect the validated short-horizon forecast envelope. Each item retains its historical zone bounds, source status/timeframe, projection window, overlapping forecast steps and data cutoff. These are carried-forward watch zones, not newly predicted support/resistance prices. No item is returned when there is no validated forecast path or no intersecting active zone.

## Limitations

- Empirical 10th/90th residual envelopes are not calibrated probabilities or guaranteed coverage.
- Forecast quality is measured on historical chronological holdouts and can deteriorate under regime changes.
- A future-zone overlap is a conditional watch condition, not a trade entry.
- The dashboard is analysis-only; no order execution or automatic model promotion is introduced.
- Market-provider availability and candle quality still constrain results.
