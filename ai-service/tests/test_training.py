import math

from app.training.engine import _approval_reasons, _features, train_crypto_ensemble


def sample_rows(count=1200):
    rows=[]
    price=100.0
    for i in range(count):
        change=0.0003 + 0.002*math.sin(i/13) + 0.0008*math.sin(i/4)
        close=price*math.exp(change)
        rows.append({"time":1700000000+i*3600,"open":price,"high":max(price,close)*1.001,
                     "low":min(price,close)*0.999,"close":close,"volume":1000+(i%17)*15})
        price=close
    return rows


def test_training_rejects_too_little_history():
    try:
        train_crypto_ensemble([], "BTCUSDT", "1h")
    except ValueError as exc:
        assert "500" in str(exc)
    else:
        raise AssertionError("Expected insufficient-history validation")


def test_feature_vector_is_finite_and_includes_regime_features():
    rows = sample_rows(80)
    bars = [{"time":int(row["time"]),"open":float(row["open"]),"high":float(row["high"]),
             "low":float(row["low"]),"close":float(row["close"]),"volume":float(row["volume"])} for row in rows]
    features = _features(bars, 79)
    assert len(features) == 20
    assert all(math.isfinite(value) for value in features)
    assert features[-1] in {-1.0, 0.0, 1.0}


def test_approval_gate_requires_positive_net_backtest_and_limits_drawdown():
    metrics = {"balanced_accuracy":0.55,"balanced_accuracy_baseline":1/3,"macro_f1":0.5}
    losing = {"trades":100,"total_return_pct":-2.0,"max_drawdown_pct":10.0}
    reasons = _approval_reasons(metrics, losing)
    assert any("return is not positive" in reason for reason in reasons)

    profitable_but_risky = {"trades":100,"total_return_pct":5.0,"max_drawdown_pct":30.0}
    reasons = _approval_reasons(metrics, profitable_but_risky)
    assert any("drawdown exceeds" in reason for reason in reasons)


def test_approval_gate_compares_balanced_accuracy_to_balanced_baseline():
    metrics = {"balanced_accuracy":0.39,"balanced_accuracy_baseline":1/3,"macro_f1":0.4}
    backtest = {"trades":100,"total_return_pct":2.0,"max_drawdown_pct":10.0}
    assert not any("balanced accuracy" in reason for reason in _approval_reasons(metrics, backtest))


def test_training_builds_candidates_and_holdout_metrics(tmp_path, monkeypatch):
    monkeypatch.setenv("MODEL_REGISTRY_DIR", str(tmp_path))
    rows = sample_rows()
    result = train_crypto_ensemble(rows,"BTCUSDT","1h")
    assert result["status"]=="COMPLETED"
    assert result["candles_used"]==1200
    assert result["feature_version"]=="ohlcv-regime-v2"
    assert result["feature_count"]==20
    assert result["labeling"]=="causal volatility-adaptive forward-return classes"
    assert result["average_label_threshold_return_pct"] > 0
    assert result["models"]
    candidates=[m for m in result["models"] if m["status"]=="CANDIDATE"]
    for candidate in candidates:
        assert candidate["test_samples"] > 0
        assert 0 <= candidate["metrics"]["balanced_accuracy"] <= 1
        assert 0 < candidate["metrics"]["balanced_accuracy_baseline"] <= 1
        assert candidate["backtest"]["note"]
        assert 0 <= candidate["metrics"]["multiclass_brier_score"] <= 2
        assert candidate["backtest"]["round_trip_cost_bps"] == 30.0
        assert candidate["backtest"]["slippage_bps_per_side"] == 5.0
        assert isinstance(candidate["approval_eligible"], bool)



def test_prediction_waits_when_no_approved_compatible_model(tmp_path, monkeypatch):
    from app.training.engine import predict_with_active_model

    monkeypatch.setenv("MODEL_REGISTRY_DIR", str(tmp_path))
    rows = sample_rows(80)
    result = predict_with_active_model(rows, "BTCUSDT", "1h", "1h")
    assert result["status"] == "NO_ACTIVE_MODEL"
    assert result["bias"] == "wait"
    assert "No approved model" in result["reason"]
