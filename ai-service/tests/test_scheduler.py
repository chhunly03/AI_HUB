import asyncio

from app.training.scheduler import normalize_binance_klines


def test_normalize_binance_klines_converts_milliseconds_and_ohlcv():
    rows = [[1700000000000, "100", "105", "99", "103", "42", 1700000059999]]
    assert normalize_binance_klines(rows) == [{
        "time": 1700000000, "open": 100.0, "high": 105.0,
        "low": 99.0, "close": 103.0, "volume": 42.0,
    }]


def test_normalize_binance_klines_skips_malformed_rows():
    assert normalize_binance_klines([["bad"], [1, "x", 2, 1, 2, 3]]) == []


def test_normalize_binance_klines_does_not_mutate_source():
    source = [[1700000000000, "1", "2", "1", "2", "3"]]
    normalize_binance_klines(source)
    assert source[0][0] == 1700000000000
