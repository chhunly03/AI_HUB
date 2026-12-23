import math

from app.forecast import generate_forecasts


def candles(count=1000):
    rows = []
    price = 100.0
    for i in range(count):
        change = 0.00015 + 0.0012 * math.sin(i / 11) + 0.0004 * math.sin(i / 3)
        close = price * math.exp(change)
        high = max(price, close) * 1.001
        low = min(price, close) * 0.999
        rows.append({
            "time": 1_700_000_000 + i * 300,
            "open": price,
            "high": high,
            "low": low,
            "close": close,
            "volume": 1000 + 200 * math.sin(i / 7) ** 2,
        })
        price = close
    return rows


def test_forecast_requires_sufficient_history():
    result = generate_forecasts(candles(200), "BTCUSDT", "5m")
    assert result["status"] == "INSUFFICIENT_DATA"
    assert result["forecasts"] == []


def test_forecast_generates_walk_forward_horizons_and_no_probability_claim(tmp_path, monkeypatch):
    monkeypatch.setenv("FORECAST_DB_PATH", str(tmp_path / "forecasts.sqlite3"))
    result = generate_forecasts(candles(), "BTCUSDT", "5m")
    assert result["status"] == "READY"
    path = result["forecast_path"]
    assert len(path) == 5
    assert [point["step"] for point in path] == [1, 2, 3, 4, 5]
    for point in path:
        assert point["lower"] <= point["predicted_mid"] <= point["upper"]
        assert point["validation_samples"] >= 20
    ready = [item for item in result["forecasts"] if item["status"] == "READY"]
    assert {item["horizon"] for item in ready} == {"15m", "1h", "4h", "24h"}
    for item in ready:
        assert item["lower"] <= item["predicted_mid"] <= item["upper"]
        assert item["validation_samples"] >= 20
        assert "probability" not in item
        assert item["forecast_id"]


def test_coarse_timeframe_does_not_fake_short_horizon(tmp_path, monkeypatch):
    monkeypatch.setenv("FORECAST_DB_PATH", str(tmp_path / "forecasts.sqlite3"))
    result = generate_forecasts(candles(), "BTCUSDT", "1h")
    fifteen = next(item for item in result["forecasts"] if item["horizon"] == "15m")
    assert fifteen["status"] == "UNSUPPORTED_RESOLUTION"
