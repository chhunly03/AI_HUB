from datetime import datetime, timezone

import pytest

from app.zones.engine import Candle
from app.analyst.intelligence import analyze_market


def candles(count=80, start=1_700_000_000, duration=3600, drift=0.2):
    rows = []
    price = 100.0
    for i in range(count):
        close = price + drift
        rows.append(Candle(start + i * duration, price, max(price, close) + 0.5,
                           min(price, close) - 0.5, close, 100 + i))
        price = close
    return rows


def test_returns_transparent_wait_or_directional_analysis():
    now = datetime.fromtimestamp(1_700_000_000 + 100 * 3600, timezone.utc)
    result = analyze_market("BTCUSDT", "1h", {"1h": candles()}, now)
    assert result["decision"] in ("BULLISH", "BEARISH", "WAIT")
    assert result["data_as_of"]
    assert result["score_disclaimer"].startswith("Heuristic")
    assert result["risk_notice"].startswith("Analysis only")
    assert "rsi_14" in result["primary_indicators"]


def test_rejects_duplicate_candles():
    rows = candles()
    rows[-1].time = rows[-2].time
    now = datetime.fromtimestamp(1_700_000_000 + 100 * 3600, timezone.utc)
    with pytest.raises(ValueError, match="duplicate"):
        analyze_market("BTCUSDT", "1h", {"1h": rows}, now)


def test_rejects_invalid_ohlcv():
    rows = candles()
    rows[-1].high = rows[-1].low - 2
    now = datetime.fromtimestamp(1_700_000_000 + 100 * 3600, timezone.utc)
    with pytest.raises(ValueError, match="invalid OHLCV"):
        analyze_market("BTCUSDT", "1h", {"1h": rows}, now)


def test_excludes_unfinished_candles_and_aligns_timeframes():
    now_ts = 1_700_000_000 + 100 * 3600
    one_hour = candles(80, duration=3600)
    fifteen = candles(80, duration=900)
    # Give 15m enough recent candles but make its last candle newer than the 1h cutoff.
    fifteen = candles(80, start=1_700_000_000 + 80 * 3600 - 80 * 900, duration=900)
    result = analyze_market("BTCUSDT", "1h", {"1h": one_hour, "15m": fifteen},
                            datetime.fromtimestamp(now_ts, timezone.utc))
    assert result["data_as_of"]
    assert result["timeframes"]["1h"]["latest_candle_time"] + 3600 <= int(datetime.fromisoformat(result["data_as_of"]).timestamp())


def test_requires_selected_timeframe():
    now = datetime.fromtimestamp(1_700_000_000 + 100 * 3600, timezone.utc)
    with pytest.raises(ValueError, match="Missing selected"):
        analyze_market("BTCUSDT", "1h", {"15m": candles(duration=900)}, now)
