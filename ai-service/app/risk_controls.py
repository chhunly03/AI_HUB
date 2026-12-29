"""Fail-closed risk limits shared by AI_HUB paper-trading flows.

These controls reduce avoidable exposure; they cannot make market trading risk-free.
"""
from __future__ import annotations

import math
from typing import Any

MAX_RISK_PER_TRADE_PCT = 1.0
MAX_DAILY_LOSS_PCT = 3.0
MAX_AGGREGATE_NOTIONAL_MULTIPLE = 1.0
MAX_OPEN_POSITIONS = 3
MIN_RISK_REWARD = 1.5


def calculate_safe_quantity(
    equity: float, entry: float, stop: float, risk_pct: float,
    fee_rate: float = 0.0005, slippage_rate: float = 0.0002,
    existing_notional: float = 0.0,
) -> dict[str, float]:
    values = (equity, entry, stop, risk_pct, fee_rate, slippage_rate, existing_notional)
    if not all(math.isfinite(float(value)) for value in values):
        raise ValueError("Risk inputs must be finite numbers.")
    if equity <= 0 or entry <= 0 or stop <= 0 or existing_notional < 0:
        raise ValueError("Equity, entry and stop must be positive; exposure cannot be negative.")
    if not 0.1 <= risk_pct <= MAX_RISK_PER_TRADE_PCT:
        raise ValueError(f"Risk per trade must be between 0.1 and {MAX_RISK_PER_TRADE_PCT:g} percent.")
    distance = abs(entry - stop)
    if distance <= 0:
        raise ValueError("Entry and stop-loss must be different.")
    # Include estimated round-trip fees and slippage in the sizing denominator.
    estimated_cost_per_unit = entry * 2 * (fee_rate + slippage_rate)
    risk_budget = equity * risk_pct / 100
    raw_quantity = risk_budget / (distance + estimated_cost_per_unit)
    remaining_notional = max(0.0, equity * MAX_AGGREGATE_NOTIONAL_MULTIPLE - existing_notional)
    quantity = min(raw_quantity, remaining_notional / entry)
    return {
        "quantity": quantity,
        "risk_budget": risk_budget,
        "estimated_risk_per_unit": distance + estimated_cost_per_unit,
        "notional": quantity * entry,
        "estimated_loss_at_stop": quantity * (distance + estimated_cost_per_unit),
    }


def assess_entry_limits(
    *, equity: float, daily_realized_pnl: float, open_notional: float,
    open_positions: int, risk_pct: float,
) -> dict[str, Any]:
    if not all(math.isfinite(float(v)) for v in (equity, daily_realized_pnl, open_notional, risk_pct)):
        return {"allowed": False, "reason": "Non-finite risk input; fail-closed.", "limits": {}}
    if equity <= 0 or open_notional < 0 or open_positions < 0:
        return {"allowed": False, "reason": "Invalid account exposure; fail-closed.", "limits": {}}
    if not 0.1 <= risk_pct <= MAX_RISK_PER_TRADE_PCT:
        return {"allowed": False, "reason": f"Risk per trade exceeds the {MAX_RISK_PER_TRADE_PCT:g}% safety cap.", "limits": {}}
    daily_floor = -(equity * MAX_DAILY_LOSS_PCT / 100)
    if daily_realized_pnl <= daily_floor:
        return {"allowed": False, "reason": "Daily realized-loss limit reached; new paper entries are paused until the next UTC day.", "limits": {}}
    if open_positions >= MAX_OPEN_POSITIONS:
        return {"allowed": False, "reason": f"Maximum of {MAX_OPEN_POSITIONS} concurrent paper positions reached.", "limits": {}}
    if open_notional >= equity * MAX_AGGREGATE_NOTIONAL_MULTIPLE:
        return {"allowed": False, "reason": "Aggregate paper exposure limit reached; no additional position is allowed.", "limits": {}}
    return {
        "allowed": True,
        "reason": "Entry passed configured paper risk limits; losses remain possible.",
        "limits": {
            "max_risk_per_trade_pct": MAX_RISK_PER_TRADE_PCT,
            "max_daily_loss_pct": MAX_DAILY_LOSS_PCT,
            "max_aggregate_notional_multiple": MAX_AGGREGATE_NOTIONAL_MULTIPLE,
            "max_open_positions": MAX_OPEN_POSITIONS,
        },
    }


def assess_setup_geometry(side: str, entry: float, stop: float, target: float) -> dict[str, Any]:
    values = (entry, stop, target)
    if side not in ("long", "short") or not all(math.isfinite(float(v)) for v in values):
        return {"allowed": False, "reason": "Invalid trade geometry; WAIT."}
    valid = (stop < entry < target) if side == "long" else (target < entry < stop)
    if not valid:
        return {"allowed": False, "reason": "Stop-loss and target are not on valid sides of entry; WAIT."}
    reward_risk = abs(target - entry) / abs(entry - stop)
    if reward_risk < MIN_RISK_REWARD:
        return {"allowed": False, "reason": f"Reward/risk is below the {MIN_RISK_REWARD:.1f}:1 minimum; WAIT.", "reward_risk": round(reward_risk, 3)}
    return {"allowed": True, "reason": "Setup geometry passed the minimum reward/risk check.", "reward_risk": round(reward_risk, 3)}
