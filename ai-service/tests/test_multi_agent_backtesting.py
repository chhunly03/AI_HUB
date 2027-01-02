from app.analyst import backtesting
from app.zones.engine import Candle


def make_candles(count=100):
    rows = []
    for index in range(count):
        price = 100 + index * 0.15
        rows.append(Candle(
            time=1_700_000_000 + index * 3600,
            open=price - 0.05,
            high=price + 0.5,
            low=price - 0.5,
            close=price,
            volume=100 + index,
        ))
    return rows


def test_replay_uses_only_historical_prefix_for_each_signal(monkeypatch):
    seen_lengths = []

    def fake_analyze(symbol, timeframe, feeds, analysis_at):
        prefix = feeds[timeframe]
        seen_lengths.append(len(prefix))
        last = prefix[-1]
        return {
            "symbol": symbol,
            "timeframe": timeframe,
            "decision": "WAIT",
            "primary_indicators": {"latest_close": last.close, "atr_14": 0.5},
            "timeframes": {timeframe: {
                "trend": "bullish", "momentum": "bullish", "rsi_14": 60,
                "structure": "range", "ema_9": last.close, "ema_21": last.close - 0.1,
            }},
            "zone_analysis": {"zones": []},
            "model_analysis": {"status": "NO_POINT_IN_TIME_MODEL", "predictions": []},
            "setup": None,
            "evidence": [],
        }

    monkeypatch.setattr(backtesting, "analyze_market", fake_analyze)
    result = backtesting.run_multi_agent_replay(
        make_candles(), "BTCUSDT", "1h", horizon_bars=3, step_bars=5, min_history=60
    )
    assert result["samples"] > 0
    assert seen_lengths[0] == 60
    assert all(left < right for left, right in zip(seen_lengths, seen_lengths[1:]))
    assert max(seen_lengths) <= 97
    assert result["manager"]["status"] == "NOT_POINT_IN_TIME_VALIDATED"
    assert result["manager"]["wait"] == result["samples"]
    assert result["agents"][0]["id"] == "market"


def test_replay_rejects_duplicate_timestamps():
    rows = make_candles()
    rows[-1].time = rows[-2].time
    try:
        backtesting.run_multi_agent_replay(rows, "BTCUSDT", "1h")
    except ValueError as exc:
        assert "Duplicate" in str(exc)
    else:
        raise AssertionError("Expected duplicate timestamp rejection")


def test_replay_requires_enough_candles():
    try:
        backtesting.run_multi_agent_replay(make_candles(70), "BTCUSDT", "1h", horizon_bars=12, min_history=60)
    except ValueError as exc:
        assert "72 candles" in str(exc)
    else:
        raise AssertionError("Expected insufficient history rejection")


def test_replay_rejects_invalid_ohlcv():
    rows = make_candles()
    rows[10].high = rows[10].low - 1
    try:
        backtesting.run_multi_agent_replay(rows, "BTCUSDT", "1h")
    except ValueError as exc:
        assert "Invalid OHLCV" in str(exc)
    else:
        raise AssertionError("Expected invalid OHLCV rejection")
