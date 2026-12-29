from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal

from app.zones.engine import Candle
from app.analyst.intelligence import analyze_market

router = APIRouter(prefix="/v1/analyst", tags=["AI Analyst"])
AllowedTimeframe = Literal["5m", "15m", "1h", "4h", "1d"]


class AnalystRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: AllowedTimeframe
    candles_by_timeframe: dict[str, list[dict]] = Field(min_length=1, max_length=5)


@router.post("/analyze")
def analyst_analyze(request: AnalystRequest):
    try:
        feeds = {
            timeframe: [Candle(**candle) for candle in rows]
            for timeframe, rows in request.candles_by_timeframe.items()
        }
        return analyze_market(request.symbol, request.timeframe, feeds)
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
