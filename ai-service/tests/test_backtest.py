from app.zones.engine import Candle
from app.zones import backtest


def candles(count=100):
    rows = []
    for i in range(count):
        open_price = 100.0
        high = 100.5
        low = 99.5
        close = 100.0
        if i == 36:
            high = 103.0
        rows.append(Candle(time=1_700_000_000 + i * 300, open=open_price, high=high, low=low, close=close, volume=100.0))
    return rows


def test_backtest_enters_on_next_bar_and_charges_costs(monkeypatch):
    seen_lengths = []

    def fake_analyze(history, symbol, timeframe):
        seen_lengths.append(len(history))
        if len(history) == 36:
            return {"scenarios": {"bullish": {"stop_loss": 99.0, "take_profits": [102.0]}, "bearish": None}}
        return {"scenarios": {"bullish": None, "bearish": None}}

    monkeypatch.setattr(backtest, "analyze_zones", fake_analyze)
    result = backtest.run_walk_forward_backtest(candles(), "BTCUSDT", "5m", fee_bps=5, slippage_bps=2)
    assert result["trades_count"] == 1
    trade = result["trades"][0]
    assert trade["signal_time"] == candles()[35].time
    assert trade["entry_time"] == candles()[36].time
    assert trade["exit_reason"] == "take_profit"
    assert trade["net_return_pct_on_notional"] < 2.0
    assert seen_lengths[0] == 36


def test_backtest_rejects_too_few_candles():
    try:
        backtest.run_walk_forward_backtest(candles(50), "BTCUSDT", "5m")
    except ValueError as exc:
        assert "100 candles" in str(exc)
    else:
        raise AssertionError("Expected minimum candle validation")


def test_backtest_rejects_non_finite_ohlc():
    rows = candles()
    rows[10].close = float("nan")
    try:
        backtest.run_walk_forward_backtest(rows, "BTCUSDT", "5m")
    except ValueError as exc:
        assert "Invalid OHLC" in str(exc)
    else:
        raise AssertionError("Expected invalid OHLC validation")


def test_backtest_uses_adverse_open_when_stop_is_gapped(monkeypatch):
    rows = candles()
    rows[36].high = 100.5
    rows[36].low = 99.5
    rows[37].open = 98.0
    rows[37].high = 98.5
    rows[37].low = 97.5
    rows[37].close = 98.2

    def fake_analyze(history, symbol, timeframe):
        if len(history) == 36:
            return {"scenarios": {"bullish": {"stop_loss": 99.0, "take_profits": [102.0]}, "bearish": None}}
        return {"scenarios": {"bullish": None, "bearish": None}}

    monkeypatch.setattr(backtest, "analyze_zones", fake_analyze)
    result = backtest.run_walk_forward_backtest(rows, "BTCUSDT", "5m")
    assert result["trades_count"] == 1
    assert result["trades"][0]["exit_reason"] == "stop_loss_gap"
    assert result["trades"][0]["exit_price"] < 99.0
