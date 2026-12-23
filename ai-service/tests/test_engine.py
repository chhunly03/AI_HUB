from app.zones.engine import Candle, analyze_zones


def sample_candles(count=80):
    rows = []
    price = 100.0
    for i in range(count):
        drift = 0.25 if (i // 12) % 2 == 0 else -0.22
        open_price = price
        close = price + drift
        high = max(open_price, close) + 0.6 + (0.1 if i % 7 == 0 else 0)
        low = min(open_price, close) - 0.6
        rows.append(Candle(time=1_700_000_000 + i * 3600, open=open_price, high=high, low=low, close=close, volume=100 + i))
        price = close
    return rows


def test_insufficient_candles_returns_wait():
    result = analyze_zones(sample_candles(20), "XAUUSD", "1h")
    assert result["status"] == "WAIT"
    assert result["zones"] == []


def test_analysis_has_timestamp_and_no_execution():
    result = analyze_zones(sample_candles(), "XAUUSD", "1h")
    assert result["analysis_at"]
    assert result["data_as_of"]
    assert result["execution"].startswith("Analysis only")
    assert "not probabilities" in result["score_disclaimer"]


def test_invalid_ohlc_is_rejected_to_wait():
    candles = sample_candles()
    candles[-1].high = candles[-1].low - 1
    result = analyze_zones(candles, "BTCUSDT", "1h")
    assert result["status"] == "WAIT"
