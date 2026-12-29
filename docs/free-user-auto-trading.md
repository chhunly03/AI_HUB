# AI_HUB free-user automated trading roadmap

AI_HUB is intended to remain free to use. Users trade in their own exchange accounts and retain their gains and losses. AI_HUB does not custody funds and must never request withdrawal permission.

## Current milestone: Binance Spot Testnet connection

- A signed-in user can connect a Binance Spot Testnet API key through the authenticated Next.js proxy at `/api/exchange/testnet`.
- The AI service validates the credentials against the fixed Binance Spot Testnet host (`https://testnet.binance.vision`).
- API key and secret are encrypted at rest with Fernet before being written to the existing persistent AI-service SQLite volume.
- Credentials are scoped to the authenticated application user ID. The browser never supplies the account ID.
- The internal API requires the existing `PAPER_TRADING_API_KEY`; the browser never receives it.
- GET checks connection status; DELETE removes stored credentials.
- This milestone does not place orders. Live trading is disabled.

## Required environment

Generate a Fernet key using Python:

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Set `EXCHANGE_CREDENTIALS_ENCRYPTION_KEY` to that value in the AI service environment. Back it up securely; losing it makes stored credentials unreadable. Do not commit it to Git, expose it as a NEXT_PUBLIC variable, or reuse it across unrelated environments.

The AI service and Next.js server must both have the same `PAPER_TRADING_API_KEY`. The AI service must use the existing persistent `/srv/data` volume so encrypted credentials survive container restarts.

## Before any real-money execution

The following work remains mandatory:

1. Add a user-facing connection/settings screen with clear testnet/live labels and a disconnect action.
2. Add a separate explicit live-trading consent and per-user kill switch. Both must default off.
3. Use exchange API keys with trading permission only; withdrawal permission must remain disabled. Prefer IP allowlisting where the exchange supports it.
4. Keep testnet and production hosts separated by an allowlisted configuration, never a user-provided URL.
5. Validate symbol filters, tick sizes, lot sizes, minimum notional, available balance, order status, partial fills, duplicate submissions and idempotency.
6. Route only approved-model BUY/SELL signals through server-side risk checks. WAIT, stale data, missing candles, model disagreement, service errors or risk-limit breaches must never place orders.
7. Enforce per-trade and daily loss caps, aggregate exposure caps, max positions, cooldowns, and a global emergency stop immediately before submission.
8. Persist order intents and exchange responses, reconcile open orders and fills, and handle timeouts without blindly retrying a potentially accepted order.
9. Add independent integration tests and security review before enabling production endpoints.

Paper trading remains separate and unchanged. Testnet success is not evidence of live profitability. Trading can lose the full amount committed; stops and risk limits cannot eliminate gaps, outages, slippage or exchange failures.
