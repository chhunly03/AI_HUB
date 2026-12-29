# AI_HUB Paper Trading

The paper trading module is a simulation-only evaluation path. It does not connect to a broker and cannot place real orders.

## Flow

1. The signed-in Next.js user requests evaluation from `/api/paper-trading`.
2. The server resolves the user from the secure session cookie. The browser cannot choose another account ID.
3. The server fetches Binance OHLCV candles for 5m, 15m, 1h, 4h and 1d.
4. The FastAPI service excludes unfinished candles and requires at least 35 completed candles per timeframe (50 for the selected model timeframe).
5. The model registry must contain an explicitly approved model matching symbol, timeframe and horizon.
6. A matching SMC zone scenario and five-timeframe confluence are required before a BUY/SELL paper entry is created. Otherwise the recorded decision is WAIT.
7. Positions are simulated with configured fees and slippage, fixed fractional risk sizing, a maximum 1x notional cap, stop/target exits and conservative stop-first handling when OHLC data cannot reveal intrabar order.

## API

- `GET /v1/paper-trading?account_id=<server-resolved-user-id>`
- `POST /v1/paper-trading/evaluate`

The public Next.js proxy is `GET/POST /api/paper-trading`; it derives the account ID from the authenticated session and never accepts it from the client.

## Persistence

SQLite defaults to `data/paper-trading.sqlite3`. In the existing Docker Compose service, the working directory is `/srv` and `/srv/data` is mounted by the existing `forecast_data` named volume. This keeps paper ledger data persistent across container restarts.

## Simulation assumptions and limitations

- Entry is simulated at the latest completed candle close with adverse entry slippage.
- A position is checked only against candles after its entry candle; historical high/low before the close entry cannot close the new position.
- Stop loss is assumed first when stop and target are both touched in one OHLC candle. A gap through the stop fills at the worse opening price.
- Position size is the lesser of risk-budget sizing and 1x notional based on paper equity.
- Fees and slippage are charged on both entry and exit.
- Funding, spread variation, market impact, latency, liquidity, partial fills and exchange-specific execution are not modeled.
- The model's classifier score is not calibrated probability. Paper performance is not evidence of live profitability.
- No model, missing timeframe data, a timeframe conflict, or missing matching zone setup must result in WAIT.
- Signals are idempotent per user, symbol, timeframe, horizon and completed candle timestamp.

The ledger is an evaluation aid only. It does not guarantee future returns and must not be used as proof of live execution quality.


## Internal API authentication

Set a strong random `PAPER_TRADING_API_KEY` in the environment used by both the Next.js server and Docker Compose AI service. The compose file passes the value only to the AI service; configure the same value in the Next.js server environment. The Next.js proxy adds the key server-side and resolves the account ID from the signed-in session. The key is never sent to browser JavaScript. If the key is missing or mismatched, paper endpoints return an error and do not expose account data.


## Causal multi-timeframe alignment

Before model inference or zone confluence, the five supplied series (5m, 15m, 1h, 4h, 1d) are filtered to completed candles and aligned to a shared cutoff: the earliest latest-close timestamp among the feeds. Each timeframe and the selected model input are restricted to candles whose close time is at or before that cutoff. This prevents a later 4h/1d candle from leaking into an earlier 5m/15m/1h decision. If alignment leaves fewer than 35 candles in any confirmation series or fewer than 50 in the selected model series, evaluation fails closed rather than generating a trade.

The standalone multi-timeframe analysis API applies the same completed-candle and shared-cutoff rule to every supplied timeframe. The response includes `data_as_of` so the caller can see the exact timestamp represented by the aligned data.
