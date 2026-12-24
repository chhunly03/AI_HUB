import math

from app.training.engine import train_crypto_ensemble


def test_training_rejects_too_little_history():
    try:
        train_crypto_ensemble([], "BTCUSDT", "1h")
    except ValueError as exc:
        assert "500" in str(exc)
    else:
        raise AssertionError("Expected insufficient-history validation")


def test_training_builds_candidates_and_holdout_metrics(tmp_path, monkeypatch):
    monkeypatch.setenv("MODEL_REGISTRY_DIR", str(tmp_path))
    rows=[]
    price=100.0
    for i in range(1200):
        change=0.0003 + 0.002*math.sin(i/13) + 0.0008*math.sin(i/4)
        close=price*math.exp(change)
        rows.append({"time":1700000000+i*3600,"open":price,"high":max(price,close)*1.001,
                     "low":min(price,close)*0.999,"close":close,"volume":1000+(i%17)*15})
        price=close
    result=train_crypto_ensemble(rows,"BTCUSDT","1h")
    assert result["status"]=="COMPLETED"
    assert result["candles_used"]==1200
    assert result["models"]
    candidates=[m for m in result["models"] if m["status"]=="CANDIDATE"]
    for candidate in candidates:
        assert candidate["test_samples"] > 0
        assert 0 <= candidate["metrics"]["balanced_accuracy"] <= 1
        assert candidate["backtest"]["note"]
        assert 0 <= candidate["metrics"]["multiclass_brier_score"] <= 2\n        assert candidate["backtest"]["round_trip_cost_bps"] == 30.0\n        assert candidate["backtest"]["slippage_bps_per_side"] == 5.0\n