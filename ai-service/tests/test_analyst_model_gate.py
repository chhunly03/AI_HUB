from types import SimpleNamespace

from app.analyst.model_gate import apply_approved_model_gate


def base_result(decision="BULLISH"):
    return {
        "symbol": "BTCUSDT", "timeframe": "1h", "decision": decision,
        "primary_indicators": {"latest_candle_time": 1700000000},
        "evidence": [], "setup": {"reference_entry": 100},
        "zone_confluence": True,
    }


def candle_rows(count=80, start=1699700000, duration=3600):
    return [SimpleNamespace(time=start + i * duration, open=100, high=102, low=99, close=101, volume=10)
            for i in range(count)]


def test_missing_approved_model_fails_closed(monkeypatch):
    def predict(*args):
        return {"status": "NO_ACTIVE_MODEL", "bias": "wait", "reason": "No approved model."}
    monkeypatch.setattr("app.analyst.model_gate.predict_with_active_model", predict)
    result = apply_approved_model_gate(base_result(), {"1h": candle_rows()})
    assert result["decision"] == "WAIT"
    assert result["setup"] is None
    assert result["model_analysis"]["status"] == "NO_APPROVED_MODEL"


def test_approved_model_must_agree_with_smc_direction(monkeypatch):
    def predict(*args):
        return {"status": "PREDICTED", "bias": "buy", "confidence": 0.7, "model_id": "approved-1"}
    monkeypatch.setattr("app.analyst.model_gate.predict_with_active_model", predict)
    result = apply_approved_model_gate(base_result("BULLISH"), {"1h": candle_rows()})
    assert result["decision"] == "BULLISH"
    assert result["model_analysis"]["model_ids"] == ["approved-1"]
    assert result["decision_source"] == "approved_model_and_smc_confluence"


def test_model_disagreement_returns_wait(monkeypatch):
    def predict(*args):
        return {"status": "PREDICTED", "bias": "sell", "confidence": 0.8, "model_id": "approved-2"}
    monkeypatch.setattr("app.analyst.model_gate.predict_with_active_model", predict)
    result = apply_approved_model_gate(base_result("BULLISH"), {"1h": candle_rows()})
    assert result["decision"] == "WAIT"
    assert result["setup"] is None


def test_conflicting_model_horizons_return_wait(monkeypatch):
    calls = {"count": 0}
    def predict(*args):
        calls["count"] += 1
        side = "buy" if calls["count"] == 1 else "sell"
        return {"status": "PREDICTED", "bias": side, "confidence": 0.8, "model_id": side}
    monkeypatch.setattr("app.analyst.model_gate.predict_with_active_model", predict)
    result = apply_approved_model_gate(base_result("BULLISH"), {"1h": candle_rows()})
    assert result["decision"] == "WAIT"
    assert result["model_analysis"]["status"] == "NO_DIRECTIONAL_CONSENSUS"


def test_only_completed_candles_are_sent_to_model(monkeypatch):
    seen = {}
    rows = candle_rows()
    rows.append(SimpleNamespace(time=1700003600, open=100, high=102, low=99, close=101, volume=10))
    def predict(candles, *args):
        seen["count"] = len(candles)
        return {"status": "NO_ACTIVE_MODEL", "bias": "wait", "reason": "No approved model."}
    monkeypatch.setattr("app.analyst.model_gate.predict_with_active_model", predict)
    apply_approved_model_gate(base_result(), {"1h": rows})
    assert seen["count"] == len(rows) - 1


def test_low_confidence_wait_prediction_blocks_direction(monkeypatch):
    def predict(*args):
        return {"status": "PREDICTED", "bias": "wait", "confidence": 0.52, "model_id": "approved-3"}
    monkeypatch.setattr("app.analyst.model_gate.predict_with_active_model", predict)
    result = apply_approved_model_gate(base_result("BULLISH"), {"1h": candle_rows()})
    assert result["decision"] == "WAIT"
    assert result["model_analysis"]["status"] == "NO_DIRECTIONAL_CONSENSUS"
