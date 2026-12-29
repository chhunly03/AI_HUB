from __future__ import annotations

from datetime import datetime, timezone
import math
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.forecast import generate_forecasts
from app.zones.engine import Candle, analyze_zones

router = APIRouter(prefix="/v1/forecast", tags=["Predictive Market Intelligence"])
DURATIONS = {"1s": 1, "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
             "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 28800,
             "12h": 43200, "1d": 86400, "3d": 259200, "1w": 604800, "1M": 2592000}


class IntelligenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal["1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"]
    candles: list[dict] = Field(min_length=1, max_length=2000)


def build_future_zone_watchlist(zone_result: dict, forecast_path: list[dict], data_as_of: int) -> list[dict]:
    """Carry forward only observed active zones that intersect a validated model envelope."""
    if not forecast_path:
        return []
    output = []
    for zone in zone_result.get("zones", []):
        if zone.get("status") not in ("Active", "Tested"):
            continue
        try:
            lower, upper = float(zone["lower"]), float(zone["upper"])
        except (KeyError, TypeError, ValueError):
            continue
        if not all(math.isfinite(v) for v in (lower, upper)) or lower <= 0 or upper < lower:
            continue
        overlaps = [
            point for point in forecast_path
            if float(point.get("lower", math.inf)) <= upper
            and float(point.get("upper", -math.inf)) >= lower
        ]
        if not overlaps:
            continue
        output.append({
            "kind": zone.get("kind", "technical_zone"),
            "lower": lower,
            "upper": upper,
            "source_status": zone["status"],
            "source_timeframe": zone.get("timeframe"),
            "origin_time": zone.get("origin_time"),
            "projection_start": min(int(point["time"]) for point in overlaps),
            "projection_end": max(int(point["time"]) for point in overlaps),
            "overlapping_steps": [int(point["step"]) for point in overlaps],
            "basis": "Existing historical supply/demand or SMC zone carried forward; it is not a newly predicted price level.",
            "data_as_of": data_as_of,
            "status": "CONDITIONAL_WATCH_ZONE",
        })
    return output


@router.post("/intelligence")
def forecast_intelligence(request: IntelligenceRequest):
    duration = DURATIONS[request.timeframe]
    now = int(datetime.now(timezone.utc).timestamp())
    try:
        ordered = sorted((Candle(**row) for row in request.candles), key=lambda candle: candle.time)
        if len({c.time for c in ordered}) != len(ordered):
            raise ValueError("Duplicate candle timestamps are not allowed.")
        completed = [c for c in ordered if c.time + duration <= now]
        if len(completed) < 350:
            return {
                "status": "INSUFFICIENT_DATA", "symbol": request.symbol.upper(),
                "timeframe": request.timeframe, "required_candles": 350,
                "available_candles": len(completed), "data_as_of": completed[-1].time if completed else None,
                "forecasts": [], "forecast_path": [], "future_zones": [],
                "message": "At least 350 completed historical candles are required. No projection was generated.",
            }
        raw = [{"time": c.time, "open": c.open, "high": c.high, "low": c.low, "close": c.close, "volume": c.volume} for c in completed]
        result = generate_forecasts(raw, request.symbol.upper(), request.timeframe)
        zone_result = analyze_zones(completed, request.symbol.upper(), request.timeframe)
        path = result.get("forecast_path", [])
        as_of = completed[-1].time
        result["future_zones"] = build_future_zone_watchlist(zone_result, path, as_of)
        result["zone_projection_note"] = (
            "Watch zones are only previously observed Active/Tested technical zones that overlap the model's empirical forecast envelope. "
            "No new zone price is invented; zones can invalidate as new candles arrive."
        )
        result["scenario_method"] = {
            "bullish": "Forecast envelope is entirely above the reference close.",
            "bearish": "Forecast envelope is entirely below the reference close.",
            "neutral": "Forecast envelope overlaps the reference close or fails the validation gate.",
            "uncertainty": "Chronological out-of-sample residual 10th/90th percentile; not a calibrated probability interval.",
        }
        result["completed_candle_count"] = len(completed)
        result["data_as_of"] = as_of
        return result
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
