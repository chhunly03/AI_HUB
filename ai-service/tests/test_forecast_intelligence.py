from app.forecast_intelligence import build_future_zone_watchlist


def test_future_watchlist_only_carries_active_zones_that_overlap_forecast_envelope():
    zones = {
        "zones": [
            {"kind": "demand", "lower": 95.0, "upper": 105.0, "status": "Active", "timeframe": "1h", "origin_time": 100},
            {"kind": "supply", "lower": 120.0, "upper": 125.0, "status": "Active"},
            {"kind": "demand", "lower": 99.0, "upper": 103.0, "status": "Invalidated"},
        ]
    }
    path = [
        {"step": 1, "time": 200, "lower": 98.0, "upper": 108.0},
        {"step": 2, "time": 300, "lower": 101.0, "upper": 110.0},
    ]

    result = build_future_zone_watchlist(zones, path, 150)

    assert len(result) == 1
    assert result[0]["kind"] == "demand"
    assert result[0]["status"] == "CONDITIONAL_WATCH_ZONE"
    assert result[0]["overlapping_steps"] == [1, 2]
    assert result[0]["data_as_of"] == 150
    assert "not a newly predicted price level" in result[0]["basis"]


def test_future_watchlist_does_not_invent_zones_without_forecast_path():
    zones = {"zones": [{"kind": "demand", "lower": 95.0, "upper": 105.0, "status": "Active"}]}
    assert build_future_zone_watchlist(zones, [], 150) == []


def test_future_watchlist_ignores_invalid_zone_bounds():
    zones = {"zones": [{"kind": "demand", "lower": 110.0, "upper": 100.0, "status": "Active"}]}
    path = [{"step": 1, "time": 200, "lower": 90.0, "upper": 120.0}]
    assert build_future_zone_watchlist(zones, path, 150) == []
