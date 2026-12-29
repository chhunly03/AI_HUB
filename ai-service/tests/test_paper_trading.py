from datetime import datetime, timezone

from app.training import paper_trading as paper


TIMEFRAME_SECONDS = {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}
COMMON_END = 1_700_000_000 + 50 * 3600


def sample_candles(count=50, interval=3600, end_time=COMMON_END):
    return [
        {"time": end_time - (count - i) * interval, "open": 100.0, "high": 101.0,
         "low": 99.0, "close": 100.0, "volume": 1000.0}
        for i in range(count)
    ]


def sample_mtf(end_time=COMMON_END, one_hour_count=50):
    return {
        tf: sample_candles(one_hour_count if tf == "1h" else 35,
                           TIMEFRAME_SECONDS[tf], end_time)
        for tf in ("5m", "15m", "1h", "4h", "1d")
    }


def fake_zones(*args, **kwargs):
    return {"scenarios": {
        "bullish": {"stop_loss": 98.0, "take_profits": [104.0]},
        "bearish": None,
    }}


def test_approved_buy_opens_paper_position_and_replay_is_idempotent(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "PREDICTED", "bias": "buy", "confidence": 0.72, "model_id": "approved-1"
    })
    monkeypatch.setattr(paper, "analyze_zones", fake_zones)
    candles = sample_candles()

    result = paper.evaluate_paper_signal(candles, "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=sample_mtf())
    assert result["signal"]["decision"] == "BUY"
    assert result["position_opened"] is True
    assert result["paper"]["real_orders_enabled"] is False
    assert len(result["paper"]["open_positions"]) == 1

    replay = paper.evaluate_paper_signal(candles, "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=sample_mtf())
    assert replay["idempotent_replay"] is True
    assert replay["position_opened"] is False
    assert len(replay["paper"]["open_positions"]) == 1


def test_stop_wins_when_stop_and_target_are_both_touched_and_no_same_bar_reentry(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "PREDICTED", "bias": "buy", "confidence": 0.72, "model_id": "approved-1"
    })
    monkeypatch.setattr(paper, "analyze_zones", fake_zones)
    candles = sample_candles()
    paper.evaluate_paper_signal(candles, "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=sample_mtf())

    next_bar = dict(candles[-1])
    next_bar.update({"time": candles[-1]["time"] + 3600, "open": 100.0,
                     "high": 105.0, "low": 97.0, "close": 101.0})
    candles.append(next_bar)
    mtf_candles = sample_mtf(end_time=next_bar["time"] + 3600, one_hour_count=51)
    # Paper trading evaluates the aligned 1h feed, not the separate raw list.
    # Keep the simulated stop/target sweep identical in that selected feed.
    mtf_candles["1h"][-1] = dict(next_bar)
    result = paper.evaluate_paper_signal(
        candles, "BTCUSDT", "1h", "1h", "user-a",
        candles_by_timeframe=mtf_candles,
    )

    assert result["position_opened"] is False
    assert result["paper"]["open_positions"] == []
    closed = result["paper"]["closed_positions"]
    assert len(closed) == 1
    assert closed[0]["exit_reason"] == "stop_loss"
    assert closed[0]["realized_pnl"] < 0


def test_paper_accounts_are_isolated_and_no_model_means_wait(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "NO_ACTIVE_MODEL", "bias": "wait", "reason": "No approved compatible model."
    })
    monkeypatch.setattr(paper, "analyze_zones", fake_zones)

    result = paper.evaluate_paper_signal(sample_candles(), "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=sample_mtf())
    other = paper.get_paper_state("user-b")
    assert result["signal"]["decision"] == "WAIT"
    assert result["position_opened"] is False
    assert other["signals"] == []
    assert other["open_positions"] == []
    assert other["balance"] == other["initial_capital"]


def test_invalid_risk_is_rejected():
    try:
        paper.evaluate_paper_signal(sample_candles(), "BTCUSDT", "1h", "1h", "user-a", risk_per_trade_pct=4)
    except ValueError as exc:
        assert "between 0.1 and 2" in str(exc)
    else:
        raise AssertionError("Expected risk validation")


def test_missing_timeframe_confirmation_fails_closed(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "PREDICTED", "bias": "buy", "confidence": 0.72, "model_id": "approved-1"
    })
    monkeypatch.setattr(paper, "analyze_zones", fake_zones)
    result = paper.evaluate_paper_signal(sample_candles(), "BTCUSDT", "1h", "1h", "user-a")
    assert result["signal"]["decision"] == "WAIT"
    assert result["position_opened"] is False
    assert result["paper"]["open_positions"] == []


def test_conflicting_higher_timeframe_forces_wait(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "PREDICTED", "bias": "buy", "confidence": 0.72, "model_id": "approved-1"
    })

    def conflicting_zones(candles, symbol, timeframe, *args, **kwargs):
        if timeframe == "4h":
            return {"scenarios": {"bullish": None, "bearish": {"stop_loss": 102.0, "take_profits": [96.0]}}}
        return fake_zones()

    monkeypatch.setattr(paper, "analyze_zones", conflicting_zones)
    result = paper.evaluate_paper_signal(
        sample_candles(), "BTCUSDT", "1h", "1h", "user-a",
        candles_by_timeframe=sample_mtf(),
    )
    assert result["signal"]["decision"] == "WAIT"
    assert result["position_opened"] is False
    assert result["paper"]["open_positions"] == []
    assert result["mtf_votes"]["4h"] == "bearish"


def test_future_higher_timeframe_candle_is_excluded_from_analysis(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "NO_ACTIVE_MODEL", "bias": "wait", "reason": "No approved compatible model."
    })
    seen = []

    def recording_zones(candles, symbol, timeframe, higher_timeframe_candles=None, **kwargs):
        seen.append({
            "timeframe": timeframe,
            "last_time": max((c.time for c in candles), default=None),
            "higher_last_time": max((c.time for c in (higher_timeframe_candles or [])), default=None),
        })
        return fake_zones()

    monkeypatch.setattr(paper, "analyze_zones", recording_zones)
    mtf = sample_mtf()
    future_daily = dict(mtf["1d"][-1])
    future_daily["time"] += 86400
    mtf["1d"].append(future_daily)

    result = paper.evaluate_paper_signal(
        sample_candles(), "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=mtf
    )

    assert result["signal"]["decision"] == "WAIT"
    assert seen
    common_end = COMMON_END
    assert all(item["last_time"] + TIMEFRAME_SECONDS[item["timeframe"]] <= common_end for item in seen)
    assert all(item["higher_last_time"] is None or item["higher_last_time"] < future_daily["time"] for item in seen)


def test_unfinished_model_candle_is_not_used(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    captured = {}
    monkeypatch.setattr(paper, "predict_with_active_model", lambda candles, *a: (
        captured.update({"last_time": candles[-1]["time"]}) or
        {"status": "NO_ACTIVE_MODEL", "bias": "wait", "reason": "No approved compatible model."}
    ))
    monkeypatch.setattr(paper, "analyze_zones", fake_zones)
    candles = sample_candles()
    unfinished = dict(candles[-1])
    unfinished["time"] = int(datetime.now(timezone.utc).timestamp()) - 100
    candles.append(unfinished)
    # Keep a valid MTF feed ending at the completed candle's close.
    result = paper.evaluate_paper_signal(
        candles, "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=sample_mtf()
    )
    assert result["signal"]["decision"] == "WAIT"
    assert captured["last_time"] == candles[-2]["time"]


def test_api_timeframe_alignment_drops_unfinished_and_future_rows():
    from app.main import _align_completed_timeframes

    end_time = 1_800_000_000
    payload = {
        tf: sample_candles(35, TIMEFRAME_SECONDS[tf], end_time)
        for tf in ("5m", "15m", "1h", "4h", "1d")
    }
    unfinished = dict(payload["5m"][-1])
    unfinished["time"] = end_time
    payload["5m"].append(unfinished)
    future = dict(payload["1d"][-1])
    future["time"] = end_time + TIMEFRAME_SECONDS["1d"]
    payload["1d"].append(future)

    aligned, cutoff = _align_completed_timeframes(payload, now_ts=end_time + 100)

    assert cutoff == end_time
    assert all(rows for rows in aligned.values())
    assert all(
        row["time"] + TIMEFRAME_SECONDS[tf] <= cutoff
        for tf, rows in aligned.items() for row in rows
    )
    assert all(row["time"] != future["time"] for row in aligned["1d"])
    assert all(row["time"] != unfinished["time"] for row in aligned["5m"])


def test_paper_api_requires_internal_service_key(monkeypatch):
    from fastapi import HTTPException
    from app.main import _authorize_paper_api

    monkeypatch.delenv("PAPER_TRADING_API_KEY", raising=False)
    try:
        _authorize_paper_api("anything")
    except HTTPException as exc:
        assert exc.status_code == 503
    else:
        raise AssertionError("Expected missing service key to disable the endpoint")

    monkeypatch.setenv("PAPER_TRADING_API_KEY", "strong-test-secret")
    try:
        _authorize_paper_api("wrong-secret")
    except HTTPException as exc:
        assert exc.status_code == 401
    else:
        raise AssertionError("Expected invalid service key rejection")

    _authorize_paper_api("strong-test-secret")



def test_server_risk_circuit_breaker_blocks_new_paper_entries(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "PREDICTED", "bias": "buy", "confidence": 0.72, "model_id": "approved-1"
    })
    monkeypatch.setattr(paper, "analyze_zones", fake_zones)
    monkeypatch.setattr(paper, "assess_entry_limits", lambda **kwargs: {
        "allowed": False, "reason": "Daily realized-loss limit reached; paused."
    })
    result = paper.evaluate_paper_signal(
        sample_candles(), "BTCUSDT", "1h", "1h", "user-risk",
        candles_by_timeframe=sample_mtf(),
    )
    assert result["signal"]["decision"] == "WAIT"
    assert result["position_opened"] is False
    assert result["paper"]["open_positions"] == []


def test_bad_reward_risk_geometry_blocks_paper_entry(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setattr(paper, "predict_with_active_model", lambda *a: {
        "status": "PREDICTED", "bias": "buy", "confidence": 0.72, "model_id": "approved-1"
    })
    monkeypatch.setattr(paper, "analyze_zones", lambda *a, **k: {
        "scenarios": {"bullish": {"stop_loss": 98.0, "take_profits": [102.0]}, "bearish": None}
    })
    result = paper.evaluate_paper_signal(
        sample_candles(), "BTCUSDT", "1h", "1h", "user-geometry",
        candles_by_timeframe=sample_mtf(),
    )
    assert result["signal"]["decision"] == "WAIT"
    assert result["position_opened"] is False
    assert result["paper"]["open_positions"] == []
