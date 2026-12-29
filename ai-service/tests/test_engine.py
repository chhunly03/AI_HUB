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
    assert result["diagnostics"]["input_candle_count"] == 80
    assert result["diagnostics"]["valid_candle_count"] == 80
    assert result["diagnostics"]["zones_detected"] == len(result["zones"])
    assert isinstance(result["diagnostics"]["scenario_rejections"], list)
    assert result["execution"].startswith("Analysis only")
    assert "not probabilities" in result["score_disclaimer"]


def test_invalid_ohlc_is_rejected_to_wait():
    candles = sample_candles()
    candles[-1].high = candles[-1].low - 1
    result = analyze_zones(candles, "BTCUSDT", "1h")
    assert result["status"] == "WAIT"


def transition_fixture(mode: str):
    candles = sample_candles(80)
    t = candles[50].time
    # Bearish base followed by a strong bullish displacement creates a bullish OB.
    candles[50] = Candle(t, 100.0, 100.2, 98.8, 99.0, 250)
    candles[51] = Candle(t + 3600, 99.0, 103.2, 98.9, 103.0, 400)
    candles[52] = Candle(t + 7200, 103.0, 103.4, 101.5, 102.0, 180)
    candles[53] = Candle(t + 10800, 102.0, 102.8, 100.8, 101.5, 170)
    if mode == "mitigation":
        candles[54] = Candle(t + 14400, 101.5, 102.0, 99.4, 100.5, 220)
    else:
        candles[54] = Candle(t + 14400, 100.0, 100.2, 97.8, 98.2, 300)
        candles[55] = Candle(t + 18000, 98.2, 99.5, 97.9, 98.5, 230)
    return candles


def test_bullish_order_block_retest_emits_mitigation_block():
    result = analyze_zones(transition_fixture("mitigation"), "BTCUSDT", "1h")
    assert any(z["kind"] == "bullish_mitigation_block" for z in result["mitigation_blocks"])


def test_failed_bullish_order_block_retest_emits_bearish_breaker():
    result = analyze_zones(transition_fixture("breaker"), "BTCUSDT", "1h")
    assert any(z["kind"] == "bearish_breaker_block" for z in result["breaker_blocks"])


def test_duplicate_timestamps_are_reported_in_diagnostics():
    candles = sample_candles()
    candles[-1].time = candles[-2].time
    result = analyze_zones(candles, "BTCUSDT", "1h")
    assert result["status"] == "WAIT"
    assert result["diagnostics"]["duplicate_timestamp_count"] == 1
    assert result["diagnostics"]["zones_detected"] == 0
    assert "duplicate candle timestamps" in result["reason"]


def test_invalid_candle_diagnostics_report_exact_count():
    candles = sample_candles()
    candles[-1].high = candles[-1].low - 1
    result = analyze_zones(candles, "BTCUSDT", "1h")
    assert result["diagnostics"]["invalid_candle_count"] == 1
    assert result["diagnostics"]["valid_candle_count"] == len(candles) - 1



def test_negative_volume_is_reported_as_invalid_candle():
    candles = sample_candles()
    candles[-1].volume = -1
    result = analyze_zones(candles, "BTCUSDT", "1h")
    assert result["status"] == "WAIT"
    assert result["diagnostics"]["invalid_candle_count"] == 1
