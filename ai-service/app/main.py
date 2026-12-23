from datetime import datetime, timezone
from typing import Literal
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from app.zones.engine import Candle, analyze_zones
from app.forecast import generate_forecasts

app = FastAPI(title="SparkTools Future Trade Zone Engine", version="0.1.0")


class CandleInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal["5m", "15m", "1h", "4h", "1d"]
    candles: list[CandleInput] = Field(min_length=1, max_length=2000)
    higher_timeframe_candles: list[CandleInput] = Field(default_factory=list, max_length=2000)


@app.get("/health")
def health():
    return {"status": "ok", "service": "future-trade-zones", "at": datetime.now(timezone.utc).isoformat()}


@app.post("/v1/zones/analyze")
def analyze(request: AnalysisRequest):
    try:
        candles = [Candle(**item.model_dump()) for item in request.candles]
        higher = [Candle(**item.model_dump()) for item in request.higher_timeframe_candles]
        return analyze_zones(candles, request.symbol.upper(), request.timeframe, higher)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]
    candles: list[CandleInput] = Field(min_length=350, max_length=2000)


@app.post("/v1/forecast")
def forecast(request: ForecastRequest):
    try:
        return generate_forecasts([item.model_dump() for item in request.candles], request.symbol.upper(), request.timeframe)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
