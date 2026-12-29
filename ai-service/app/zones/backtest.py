from __future__ import annotations

import math

from app.zones.engine import Candle, analyze_zones


def run_walk_forward_backtest(
    candles: list[Candle],
    symbol: str,
    timeframe: str,
    fee_bps: float = 5.0,
    slippage_bps: float = 2.0,
    risk_per_trade_pct: float = 1.0,
    max_holding_bars: int = 48,
    analysis_window: int = 120,
) -> dict:
    """Causal, next-bar-open simulation of the existing zone scenarios.

    Every signal is generated from candles available at that close. Entry is
    the next bar open; stop is checked before target if both trade in one bar.
    Position risk is fixed as a percentage of current simulated equity.
    """
    candles = sorted(candles, key=lambda c: c.time)
    if len(candles) < 100:
        raise ValueError("At least 100 candles are required for walk-forward backtesting.")
    if any(not all(math.isfinite(v) for v in (c.open, c.high, c.low, c.close, c.volume)) or c.high < max(c.open, c.close) or c.low > min(c.open, c.close) or c.low <= 0 for c in candles):
        raise ValueError("Invalid OHLC candle supplied to backtest.")
    if not (0 <= fee_bps <= 100 and 0 <= slippage_bps <= 100):
        raise ValueError("Fee and slippage must be between 0 and 100 basis points per side.")
    if not (0.1 <= risk_per_trade_pct <= 5.0):
        raise ValueError("risk_per_trade_pct must be between 0.1 and 5.")
    if not (1 <= max_holding_bars <= 500):
        raise ValueError("max_holding_bars must be between 1 and 500.")

    fee = fee_bps / 10_000
    slip = slippage_bps / 10_000
    risk_fraction = risk_per_trade_pct / 100
    equity = 1.0
    peak = 1.0
    max_drawdown = 0.0
    trades: list[dict] = []
    i = 35
    while i < len(candles) - 1:
        history = candles[max(0, i - analysis_window + 1):i + 1]
        result = analyze_zones(history, symbol, timeframe)
        scenarios = result.get("scenarios") or {}
        bullish = scenarios.get("bullish")
        bearish = scenarios.get("bearish")
        # Ambiguous simultaneous scenarios are deliberately skipped.
        if bool(bullish) == bool(bearish):
            i += 1
            continue
        side = "long" if bullish else "short"
        setup = bullish if bullish else bearish
        raw_entry = candles[i + 1].open
        stop = float(setup["stop_loss"])
        targets = setup.get("take_profits") or []
        if not targets:
            i += 1
            continue
        target = float(targets[0])
        entry = raw_entry * (1 + slip if side == "long" else 1 - slip)
        if (side == "long" and not stop < entry < target) or (side == "short" and not target < entry < stop):
            i += 1
            continue
        risk_per_unit = abs(entry - stop)
        if risk_per_unit <= 0:
            i += 1
            continue

        exit_index = min(len(candles) - 1, i + max_holding_bars)
        exit_price = candles[exit_index].close
        exit_reason = "time_exit"
        for j in range(i + 1, exit_index + 1):
            bar = candles[j]
            stop_hit = bar.low <= stop if side == "long" else bar.high >= stop
            target_hit = bar.high >= target if side == "long" else bar.low <= target
            # Conservative intrabar assumption: stop wins if both levels are touched.
            if stop_hit:
                # A gap through the stop fills at the worse opening price, not the stop.
                gap_through_stop = bar.open <= stop if side == "long" else bar.open >= stop
                exit_index = j
                exit_price = bar.open if gap_through_stop else stop
                exit_reason = "stop_loss_gap" if gap_through_stop else "stop_loss"
                break
            if target_hit:
                exit_index, exit_price, exit_reason = j, target, "take_profit"
                break

        executed_exit = exit_price * (1 - slip if side == "long" else 1 + slip)
        gross_return = (executed_exit - entry) / entry if side == "long" else (entry - executed_exit) / entry
        net_return = gross_return - (2 * fee)
        risk_pct = risk_per_unit / entry
        net_r = net_return / risk_pct if risk_pct else 0.0
        account_return = net_r * risk_fraction
        equity *= max(0.0, 1 + account_return)
        peak = max(peak, equity)
        drawdown = (peak - equity) / peak if peak else 0.0
        max_drawdown = max(max_drawdown, drawdown)
        trades.append({
            "side": side,
            "signal_time": candles[i].time,
            "entry_time": candles[i + 1].time,
            "exit_time": candles[exit_index].time,
            "entry_price": round(entry, 8),
            "exit_price": round(executed_exit, 8),
            "stop_loss": round(stop, 8),
            "take_profit": round(target, 8),
            "exit_reason": exit_reason,
            "net_return_pct_on_notional": round(net_return * 100, 5),
            "r_multiple_net": round(net_r, 4),
            "account_return_pct": round(account_return * 100, 5),
            "equity_after_trade": round(equity, 6),
        })
        i = exit_index + 1

    wins = [t for t in trades if t["r_multiple_net"] > 0]
    losses = [t for t in trades if t["r_multiple_net"] < 0]
    gross_profit = sum(t["net_return_pct_on_notional"] for t in wins)
    gross_loss = abs(sum(t["net_return_pct_on_notional"] for t in losses))
    return {
        "symbol": symbol.upper(),
        "timeframe": timeframe,
        "method": "walk_forward_next_bar_open",
        "candles_used": len(candles),
        "trades_count": len(trades),
        "wins": len(wins),
        "losses": len(losses),
        "win_rate_pct": round(len(wins) / len(trades) * 100, 2) if trades else 0.0,
        "profit_factor": round(gross_profit / gross_loss, 4) if gross_loss else (None if not gross_profit else "infinite"),
        "expectancy_r": round(sum(t["r_multiple_net"] for t in trades) / len(trades), 4) if trades else 0.0,
        "net_return_pct": round((equity - 1) * 100, 4),
        "max_drawdown_pct": round(max_drawdown * 100, 4),
        "risk_per_trade_pct": risk_per_trade_pct,
        "fees_bps_per_side": fee_bps,
        "slippage_bps_per_side": slippage_bps,
        "assumptions": [
            "Signals use only candles closed at the signal timestamp; entries occur at the next candle open.",
            "Fees and slippage are charged on entry and exit.",
            "If stop and target are both touched in one candle, stop loss is assumed first.",
            "Position size risks a fixed percentage of simulated equity based on entry-to-stop distance.",
            "No leverage, funding, spread variation, market impact, partial fills or broker execution is modeled.",
            "This is a research simulation, not a live performance claim or a guarantee of future returns.",
        ],
        "trades": trades,
    }
