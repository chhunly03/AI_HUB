import pytest

from app.risk_controls import assess_entry_limits, assess_setup_geometry, calculate_safe_quantity


def test_position_size_respects_risk_budget_and_round_trip_costs():
    result = calculate_safe_quantity(1000, 100, 98, 1, fee_rate=0.001, slippage_rate=0.001)
    assert result["quantity"] > 0
    assert result["estimated_loss_at_stop"] <= result["risk_budget"]
    assert result["notional"] <= 1000


def test_aggregate_exposure_caps_additional_quantity():
    result = calculate_safe_quantity(1000, 100, 98, 1, existing_notional=950)
    assert result["notional"] <= 50.000001


@pytest.mark.parametrize("kwargs", [
    {"equity": 1000, "daily_realized_pnl": -30, "open_notional": 0, "open_positions": 0, "risk_pct": 1},
    {"equity": 1000, "daily_realized_pnl": 0, "open_notional": 1000, "open_positions": 0, "risk_pct": 1},
    {"equity": 1000, "daily_realized_pnl": 0, "open_notional": 0, "open_positions": 3, "risk_pct": 1},
    {"equity": 1000, "daily_realized_pnl": 0, "open_notional": 0, "open_positions": 0, "risk_pct": 1.1},
])
def test_entry_limits_fail_closed(kwargs):
    assert assess_entry_limits(**kwargs)["allowed"] is False


def test_setup_requires_minimum_reward_risk():
    assert assess_setup_geometry("long", 100, 98, 102)["allowed"] is False
    assert assess_setup_geometry("long", 100, 98, 104)["allowed"] is True
    assert assess_setup_geometry("short", 100, 102, 96)["allowed"] is True


def test_invalid_stop_geometry_is_rejected():
    assert assess_setup_geometry("long", 100, 101, 105)["allowed"] is False
