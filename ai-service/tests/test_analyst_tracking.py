from datetime import datetime, timezone

from app.analyst.tracking import (
    RecordRequest, EvaluateRequest, record_forecast, evaluate_forecasts, get_performance
)


def test_records_once_and_scores_matured_forecasts(tmp_path, monkeypatch):
    monkeypatch.setenv("ANALYST_TRACKING_DB_PATH", str(tmp_path / "analyst.sqlite3"))
    issued = 1_700_000_000
    payload = RecordRequest(
        symbol="BTCUSDT", timeframe="5m", decision="BULLISH",
        analysis_at=datetime.fromtimestamp(issued, timezone.utc),
        data_as_of=datetime.fromtimestamp(issued - 300, timezone.utc),
        reference_price=100.0, score_points={"bullish": 70, "bearish": 10},
        setup={"reference_entry": 100.0, "stop_loss": 98.0, "take_profit_1": 102.0, "take_profit_2": 104.0},
    )
    first = record_forecast(payload)
    second = record_forecast(payload)
    assert first["recorded"] == 4
    assert second["recorded"] == 0
    assert second["already_recorded"] is True

    candles = []
    for index in range(8):
        timestamp = issued - 300 + index * 300
        close = 103.0 if timestamp >= issued + 900 else 100.0
        candles.append({
            "time": timestamp, "open": 100.0, "high": max(100.5, close),
            "low": 99.5, "close": close, "volume": 10.0
        })
    evaluated = evaluate_forecasts(EvaluateRequest(symbol="BTCUSDT", timeframe="5m", candles=candles))
    assert evaluated >= 1
    performance = get_performance("BTCUSDT", "5m")
    assert performance["issued"] == 4
    assert performance["evaluated"] >= 1
    fifteen = next(item for item in performance["by_horizon"] if item["horizon"] == "15m")
    assert fifteen["directional_accuracy"] == 1.0
    assert fifteen["target_1_hits"] == 1


def test_evaluation_rejects_duplicate_candle_times(tmp_path, monkeypatch):
    monkeypatch.setenv("ANALYST_TRACKING_DB_PATH", str(tmp_path / "analyst.sqlite3"))
    candles = [
        {"time": 100, "open": 10, "high": 11, "low": 9, "close": 10, "volume": 1},
        {"time": 100, "open": 10, "high": 11, "low": 9, "close": 10, "volume": 1},
    ]
    import pytest
    with pytest.raises(ValueError, match="Duplicate"):
        evaluate_forecasts(EvaluateRequest(symbol="BTCUSDT", timeframe="5m", candles=candles))
