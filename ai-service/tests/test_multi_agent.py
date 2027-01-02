from app.analyst.multi_agent import orchestrate_multi_agent
from app.zones.engine import Candle


def base_result():
    candles = [
        Candle(1_700_000_000 + i * 3600, 100 + i * 0.1, 101 + i * 0.1,
               99 + i * 0.1, 100.5 + i * 0.1, 100)
        for i in range(22)
    ]
    candles[-1] = Candle(candles[-1].time, 102.0, 103.5, 101.5, 103.0, 150)
    return {
        "symbol": "BTCUSDT",
        "timeframe": "1h",
        "decision": "BULLISH",
        "decision_source": "approved_model_and_smc_confluence",
        "primary_indicators": {"latest_close": 103.0, "atr_14": 2.0},
        "timeframes": {
            "1h": {
                "trend": "bullish", "momentum": "bullish", "rsi_14": 62.0,
                "structure": "bullish_bos", "ema_9": 102.5, "ema_21": 101.5,
            }
        },
        "zone_analysis": {
            "zones": [{"kind": "demand", "status": "Active", "lower": 100, "upper": 101}]
        },
        "model_analysis": {
            "status": "CONFIRMED",
            "reason": "Approved model agrees.",
            "predictions": [{"status": "PREDICTED", "bias": "buy", "model_id": "model-a"}],
        },
        "setup": {
            "reference_entry": 103.0, "stop_loss": 100.0,
            "take_profit_1": 106.0, "take_profit_2": 108.0,
        },
        "evidence": ["Verified completed-candle evidence."],
        "_completed_candles": candles,
    }


def test_multi_agent_manager_keeps_direction_when_required_agents_agree():
    result = orchestrate_multi_agent(base_result())
    assert result["decision"] == "BULLISH"
    assert result["multi_agent"]["manager"]["decision"] == "BULLISH"
    assert result["multi_agent"]["manager"]["supporting_agents"] >= 4
    assert result["multi_agent"]["safety"]["future_candle_access"] is False


def test_opposing_liquidity_sweep_forces_wait():
    result = base_result()
    prior = result["_completed_candles"][-2]
    latest = result["_completed_candles"][-1]
    result["_completed_candles"][-1] = Candle(
        latest.time, latest.open, 110.0, latest.low, 102.0, latest.volume
    )
    # Ensure the prior 20-candle range high is below the new wick.
    result["_completed_candles"][-2] = Candle(
        prior.time, prior.open, 104.0, prior.low, prior.close, prior.volume
    )
    output = orchestrate_multi_agent(result)
    assert output["decision"] == "WAIT"
    assert any("Liquidity Analyst detected a sweep" in item
               for item in output["multi_agent"]["manager"]["blockers"])


def test_missing_approved_model_vote_forces_wait():
    result = base_result()
    result["model_analysis"] = {"status": "NO_APPROVED_MODEL", "predictions": []}
    output = orchestrate_multi_agent(result)
    assert output["decision"] == "WAIT"
    assert output["setup"] is None
    assert any("approved-model consensus" in item
               for item in output["multi_agent"]["manager"]["blockers"])


def test_missing_risk_setup_forces_wait():
    result = base_result()
    result["setup"] = None
    output = orchestrate_multi_agent(result)
    assert output["decision"] == "WAIT"
    assert output["multi_agent"]["agents"][-1]["status"] == "BLOCKED"


def test_two_sided_liquidity_sweep_forces_wait():
    result = base_result()
    latest = result["_completed_candles"][-1]
    result["_completed_candles"][-1] = Candle(
        latest.time, latest.open, 110.0, 90.0, 102.0, latest.volume
    )
    output = orchestrate_multi_agent(result)
    assert output["decision"] == "WAIT"
    assert any("unavailable or ambiguous" in item
               for item in output["multi_agent"]["manager"]["blockers"])


def test_wrong_side_stop_forces_wait_even_with_high_reward_ratio():
    result = base_result()
    result["setup"]["stop_loss"] = 104.0
    output = orchestrate_multi_agent(result)
    assert output["decision"] == "WAIT"
    assert output["multi_agent"]["agents"][-1]["status"] == "BLOCKED"


def test_api_tracks_final_manager_decision_not_pre_manager_signal(monkeypatch):
    from datetime import datetime, timezone
    from app.analyst import api

    base = base_result()
    base["data_as_of"] = datetime.fromtimestamp(
        base["_completed_candles"][-1].time + 3600, timezone.utc
    ).isoformat()
    monkeypatch.setattr(api, "_run_analyst", lambda request, persist_tracking: base)
    monkeypatch.setattr(
        api, "_attach_forecast_tracking",
        lambda result: {**result, "forecast_tracking": {"decision": result["decision"]}},
    )
    request = api.AnalystRequest(
        symbol="BTCUSDT",
        timeframe="1h",
        candles_by_timeframe={
            "1h": [
                {"time": c.time, "open": c.open, "high": c.high, "low": c.low,
                 "close": c.close, "volume": c.volume}
                for c in base["_completed_candles"]
            ]
        },
    )
    result = api.analyst_multi_agent(request)
    assert result["forecast_tracking"]["decision"] == result["decision"]
