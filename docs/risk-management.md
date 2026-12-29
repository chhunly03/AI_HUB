# AI_HUB Risk Protection

## Important limitation

No trading system can make real-market trading risk-free. Stop orders can slip or gap, prices can move before an order is filled, data can be delayed, and fees/funding/liquidity can differ from a simulation. AI_HUB does not guarantee returns or a maximum live loss.

## Product safety modes

- AI Analyst is analysis-only. It has no broker connection and cannot submit live orders.
- Paper Trading is simulation-only. The server derives the account from the signed-in session; the browser cannot choose another user's account.
- Missing approved models, missing completed timeframes, conflicting signals, invalid stop/target geometry, and weak reward/risk setups fail closed to WAIT.
- The website must never describe model confidence or heuristic score as a calibrated probability or win rate.

## Paper-trading server guardrails

The AI service enforces these server-side limits, independently of browser controls:

| Control | Limit |
| --- | ---: |
| Risk budget per simulated trade | 1% of paper equity |
| Daily realized-loss circuit breaker | 3% of paper equity |
| Aggregate open notional | 1.0x paper equity |
| Concurrent open positions | 3 |
| Minimum setup reward/risk | 1.5:1 |
| Position sizing | Includes estimated round-trip fees and slippage |

Daily loss is calculated from closed paper positions with UTC exit dates. When the daily loss threshold is reached, new paper entries are changed to WAIT until the next UTC day. Existing simulated positions continue to be evaluated against their stops and targets.

Position sizing uses the smaller of the risk-budget quantity and the remaining aggregate-notional allowance. No additional position is opened when the calculated quantity is zero. Stop-first handling is retained when OHLC candles touch both stop and target because intrabar order is unknown.

## User-facing expectations

- Keep real order execution disabled.
- Clearly label simulated balances, trades, and results as paper-only.
- Show risk limits and daily circuit-breaker state on the Paper Trading dashboard.
- Show that these limits do not protect a user's external exchange account.
- Never encourage leverage, borrowing, or risking money the user cannot afford to lose.
- Users must independently review all information and remain responsible for their decisions.

## Operational release checklist

Before public launch, run the AI-service tests, Next.js typecheck/build, browser tests, and a security review of authentication, rate limits, data freshness, API secrets, and account isolation. Verify all AI-service endpoints that mutate state require internal authentication. Do not deploy until these checks pass.
