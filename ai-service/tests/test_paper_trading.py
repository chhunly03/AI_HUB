from app.training import paper_trading as paper


def sample_candles(count=50):
    return [
        {"time": 1_700_000_000 + i * 3600, "open": 100.0, "high": 101.0,
         "low": 99.0, "close": 100.0, "volume": 1000.0}
        for i in range(count)
    ]


def sample_mtf():
    return {tf: sample_candles() for tf in ("5m", "15m", "1h", "4h", "1d")}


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
    result = paper.evaluate_paper_signal(candles, "BTCUSDT", "1h", "1h", "user-a", candles_by_timeframe=sample_mtf())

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
