# Professional AI Trading Desk — Chart Upgrade

## Repository baseline inspected

The existing trading analyst is in `app/trading/page.tsx`; the chart is `components/trading-candlestick-chart.tsx`. Before this upgrade the chart was a custom SVG renderer with public-provider OHLCV loading, a 30-second refresh, volume bars, RSI/EMA/ATR statistics, Fibonacci retracement, an automatic swing trendline and a single AI entry/stop/target overlay.

The existing market data adapters in `app/api/trading/chart/route.ts`, conversational analyst in `app/api/trading/analyze/route.ts`, and FastAPI zone engine in `ai-service/app/zones/engine.py` were retained.

## Implemented in this increment

- Replaced the SVG rendering surface with TradingView Lightweight Charts 5 while keeping the existing React chart component interface.
- Preserved the existing public OHLCV API and provider selection; no sample candles or synthetic live prices are introduced.
- Added interactive time scale and price scale: wheel/pinch zoom, drag-to-pan, crosshair, and a close/time readout.
- Added candlestick and volume series with separate volume scale.
- Kept the existing 30-second market refresh and changed refresh handling to update the current bar / append newer bars rather than replacing the entire chart series on every poll.
- Preserved the existing RSI, EMA 20/50, ATR and period statistics.
- Added automatic Fibonacci retracement and 1.272 / 1.618 extension price levels, plus an automatically detected swing trendline.
- Added chart controls for Fibonacci, volume, AI overlays, reset zoom and clearing drawings.
- Added user-placed horizontal levels; drawings are saved in browser local storage per market, symbol and timeframe and restored on revisit.
- Connected the existing `/api/future-trade-zones` endpoint to the chart for supported markets/timeframes. Returned zone boundaries, swing support/resistance, liquidity pools, PDH/PDL, PWH/PWL and equilibrium are rendered as chart price levels.
- Added clickable zone cards with score, status, touch count and evidence detail, plus the engine's bullish/bearish/neutral scenario summary.
- Kept the AI analyst setup overlay and displays it only when the existing analyst API returns a directional setup.
- Added stale-candle warning based on the latest candle timestamp.
- Added 30m and 1w chart intervals to the public chart adapter where the upstream provider supports them; 30m is aggregated from two 15m bars. The analyst timeframe validator now accepts these intervals too.
- Kept the current Next.js trading page and existing chat/conversation flow.

## Not yet implemented — do not treat as delivered

- Manual trendline, rectangle, vertical line, text, manual Fibonacci and long/short measurement drawing tools.
- Persistent server-side drawings synchronized across devices. Current drawings are browser-local only.
- Full multi-timeframe 5m/15m/1h/4h/1d confluence matrix. The existing zone endpoint currently supplies daily higher-timeframe confirmation only.
- Full SMC event set: breaker/mitigation blocks, equal-high/equal-low labeling, robust CHoCH/BOS event history and FVG fill lifecycle.
- Complete AI setup schema with TP1/TP2/TP3, confidence explanation and setup expiry. The current analyst API returns one TP and a directional bias based on its existing validated candle/EMA checks.
- Zone expiry and all requested lifecycle states. Current Python rules return Active/Tested/Mitigated/Invalidated; expiry and persistence still need work.
- Spring Boot API service, Redis caching, Kafka pipeline, WebSocket market stream, PostgreSQL persistence integration and scheduled analysis.
- Full indicator suite, backtesting and integration tests.

## Run and verify

Install the new dependency from the repository root:

```bash
npm install
npm run typecheck
npm run build
```

Run the FastAPI tests from `ai-service/`:

```bash
pytest -q
```

For live zone overlays, start the FastAPI service and configure `FUTURE_ZONES_AI_URL` in the Next.js server environment. If it is not configured or the provider returns no candles, the UI shows an unavailable/error state rather than fabricating data.

No broker connection, order placement, subscription or payment flow is added.
