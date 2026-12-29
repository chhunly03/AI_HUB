from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal

from app.zones.engine import Candle
from app.analyst.intelligence import analyze_market
from app.analyst.model_gate import apply_approved_model_gate
from app.analyst.tracking import RecordRequest, record_forecast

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
        result = analyze_market(request.symbol, request.timeframe, feeds)
        result = apply_approved_model_gate(result, feeds)
        result["execution_safety"] = {
            "mode": "ANALYSIS_ONLY",
            "real_orders_enabled": False,
            "broker_connected": False,
            "requires_independent_user_review": True,
            "paper_trading_limits": {
                "max_risk_per_trade_pct": 1.0,
                "max_daily_loss_pct": 3.0,
                "max_aggregate_notional_multiple": 1.0,
                "max_open_positions": 3,
                "minimum_reward_risk": 1.5,
            },
            "notice": "No trade is placed. These limits are paper-simulation guardrails, not protection for a user's live exchange account. Trading can lose more than planned, including the full amount invested.",
        }
        # Persist each distinct data cutoff once. Tracking is best-effort so a
        # temporary local-disk issue never turns a valid analysis into an outage.
        try:
            model_ids = result.get("model_analysis", {}).get("model_ids", [])
            tracking = RecordRequest(
                symbol=result["symbol"],
                timeframe=result["timeframe"],
                decision=result["decision"],
                analysis_at=result["analysis_at"],
                data_as_of=result["data_as_of"],
                reference_price=float(result["primary_indicators"]["latest_close"]),
                score_points=result["score_points"],
                setup=result.get("setup"),
                model_version=",".join(model_ids) if model_ids else "no-approved-model",
            )
            result["forecast_tracking"] = record_forecast(tracking)
        except Exception as tracking_error:
            result["forecast_tracking"] = {
                "status": "UNAVAILABLE",
                "message": str(tracking_error)[:240],
            }
        return result
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
