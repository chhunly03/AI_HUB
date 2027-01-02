import math

from app.forecast import Bar, _db, _evaluate_due, forecast_performance, generate_forecasts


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
    assert result["status"] in {"READY", "INSUFFICIENT_EDGE"}
    assert result["model_version"] == "ridge-ohlcv-v2-quality-gated"
    conn = _db()
    issued_after_first_run = conn.execute(
        "SELECT COUNT(*) FROM forecasts WHERE symbol=? AND timeframe=?",
        ("BTCUSDT", "5m"),
    ).fetchone()[0]
    conn.close()

    repeated = generate_forecasts(candles(), "BTCUSDT", "5m")
    conn = _db()
    issued_after_repeat = conn.execute(
        "SELECT COUNT(*) FROM forecasts WHERE symbol=? AND timeframe=?",
        ("BTCUSDT", "5m"),
    ).fetchone()[0]
    conn.close()
    assert repeated["data_as_of"] == result["data_as_of"]
    assert issued_after_repeat == issued_after_first_run

    ready = [item for item in result["forecasts"] if item["status"] == "READY"]
    for item in ready:
        assert item["lower"] <= item["predicted_mid"] <= item["upper"]
        assert item["validation_samples"] >= 30
        assert item["directional_hit_rate"] >= 0.52
        assert item["validation_mae_return_pct"] < item["baseline_mae_return_pct"] * 0.98
        assert "probability" not in item
        assert item["forecast_id"]
    if result["status"] == "INSUFFICIENT_EDGE":
        assert result["forecast_path"] == []


def test_coarse_timeframe_does_not_fake_short_horizon(tmp_path, monkeypatch):
    monkeypatch.setenv("FORECAST_DB_PATH", str(tmp_path / "forecasts.sqlite3"))
    result = generate_forecasts(candles(), "BTCUSDT", "1h")
    fifteen = next(item for item in result["forecasts"] if item["horizon"] == "15m")
    assert fifteen["status"] == "UNSUPPORTED_RESOLUTION"


def test_flat_market_abstains_instead_of_fabricating_direction(tmp_path, monkeypatch):
    monkeypatch.setenv("FORECAST_DB_PATH", str(tmp_path / "flat.sqlite3"))
    rows = []
    for i in range(1000):
        rows.append({"time": 1_700_000_000 + i * 60, "open": 100.0, "high": 100.0,
                     "low": 100.0, "close": 100.0, "volume": 1000.0})
    result = generate_forecasts(rows, "BTCUSDT", "1m")
    assert result["status"] == "INSUFFICIENT_EDGE"
    assert result["forecast_path"] == []
    assert all(item["status"] != "READY" for item in result["forecasts"])



def test_forecast_ledger_scores_only_after_target_candle_and_is_idempotent(tmp_path, monkeypatch):
    monkeypatch.setenv("FORECAST_DB_PATH", str(tmp_path / "ledger.sqlite3"))
    conn = _db()
    conn.execute(
        "INSERT INTO forecasts(id,symbol,timeframe,horizon,issued_at,target_at,reference_price,"
        "predicted_return,lower_price,upper_price,model_version,predicted_mid) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        ("forecast-1", "BTCUSDT", "5m", "15m", 1_700_000_000, 1_700_000_300,
         100.0, math.log(102.0 / 100.0), 99.0, 103.0, "test-model", 102.0),
    )
    conn.commit()

    before_target = [
        Bar(1_700_000_000, 100.0, 101.0, 99.0, 100.0),
        Bar(1_700_000_240, 100.0, 101.0, 99.0, 100.5),
    ]
    assert _evaluate_due(conn, "BTCUSDT", "5m", before_target) == 0
    assert conn.execute("SELECT outcome_at FROM forecasts WHERE id='forecast-1'").fetchone()[0] is None

    at_target = before_target + [
        Bar(1_700_000_300, 100.5, 103.0, 100.0, 103.0),
    ]
    assert _evaluate_due(conn, "BTCUSDT", "5m", at_target) == 1
    conn.commit()
    assert _evaluate_due(conn, "BTCUSDT", "5m", at_target) == 0
    conn.close()

    result = forecast_performance("BTCUSDT", "5m")
    assert result["issued"] == 1
    assert result["evaluated"] == 1
    assert result["pending"] == 0
    assert result["by_horizon"][0]["directional_accuracy"] == 1.0
    assert result["by_model"][0]["model_version"] == "test-model"
    assert result["model_health"]["status"] == "INSUFFICIENT_HISTORY"
    assert result["recent"][0]["outcome_price"] == 103.0
    assert result["recent"][0]["direction_correct"] is True
