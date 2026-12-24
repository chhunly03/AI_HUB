from app.training.scheduler import normalize_binance_klines, normalize_bybit_klines


def test_normalize_binance_klines_converts_milliseconds_and_ohlcv():
    rows = [[1700000000000, "100", "105", "99", "103", "42", 1700000059999]]
    assert normalize_binance_klines(rows) == [{
        "time": 1700000000, "open": 100.0, "high": 105.0,
        "low": 99.0, "close": 103.0, "volume": 42.0,
    }]


def test_normalize_bybit_klines_converts_reverse_order_to_ascending():
    rows = [
        ["1700000060000", "103", "106", "102", "105", "12", "1260"],
        ["1700000000000", "100", "105", "99", "103", "42", "4326"],
    ]
    result = normalize_bybit_klines(rows)
    assert [item["time"] for item in result] == [1700000000, 1700000060]
    assert result[0]["open"] == 100.0
    assert result[1]["volume"] == 12.0


def test_normalizers_skip_malformed_rows():
    assert normalize_binance_klines([["bad"], [1, "x", 2, 1, 2, 3]]) == []
    assert normalize_bybit_klines([["bad"], [1, "x", 2, 1, 2, 3]]) == []


def test_normalizers_do_not_mutate_source():
    source = [[1700000000000, "1", "2", "1", "2", "3"]]
    normalize_binance_klines(source)
    assert source[0][0] == 1700000000000
