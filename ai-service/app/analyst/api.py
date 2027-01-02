from datetime import datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal

from app.zones.engine import Candle
from app.analyst.intelligence import analyze_market
from app.analyst.multi_agent import orchestrate_multi_agent
from app.analyst.model_gate import apply_approved_model_gate
from app.analyst.tracking import RecordRequest, record_forecast

router = APIRouter(prefix="/v1/analyst", tags=["AI Analyst"])
AllowedTimeframe = Literal["5m", "15m", "1h", "4h", "1d"]
TIMEFRAME_SECONDS = {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}


class AnalystRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: AllowedTimeframe
    candles_by_timeframe: dict[str, list[dict]] = Field(min_length=1, max_length=5)


def _attach_forecast_tracking(result: dict) -> dict:
    """Persist the final decision best-effort, without blocking the live response."""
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


def _run_analyst(request: AnalystRequest, persist_tracking: bool = True) -> dict:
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
        return _attach_forecast_tracking(result) if persist_tracking else result
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/analyze")
def analyst_analyze(request: AnalystRequest):
    return _run_analyst(request, persist_tracking=True)


@router.post("/multi-agent")
def analyst_multi_agent(request: AnalystRequest):
    """Run specialist agents over one shared completed-candle cutoff and fail closed."""
    result = _run_analyst(request, persist_tracking=False)
    cutoff = int(datetime.fromisoformat(result["data_as_of"]).timestamp())
    duration = TIMEFRAME_SECONDS[request.timeframe]
    selected = [
        Candle(**row)
        for row in sorted(
            request.candles_by_timeframe[request.timeframe],
            key=lambda item: int(item["time"]),
        )
        if int(row["time"]) + duration <= cutoff
    ]
    result["_completed_candles"] = selected
    orchestrated = orchestrate_multi_agent(result)
    orchestrated.pop("_completed_candles", None)
    # Track the manager's final decision, not the pre-consensus model-gate decision.
    return _attach_forecast_tracking(orchestrated)


class HistoricalReplayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=3, max_length=30)
    timeframe: AllowedTimeframe
    candles: list[dict] = Field(min_length=100, max_length=1500)
    horizon_bars: int = Field(default=12, ge=1, le=100)
    step_bars: int = Field(default=5, ge=1, le=50)
    min_history: int = Field(default=60, ge=60, le=500)


@router.post("/backtest/multi-agent")
def multi_agent_historical_backtest(request: HistoricalReplayRequest):
    """Replay specialist agents on causal historical prefixes and score later outcomes."""
    from app.analyst.backtesting import run_multi_agent_replay

    try:
        candles = [Candle(**row) for row in request.candles]
        return run_multi_agent_replay(
            candles=candles,
            symbol=request.symbol,
            timeframe=request.timeframe,
            horizon_bars=request.horizon_bars,
            step_bars=request.step_bars,
            min_history=request.min_history,
        )
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
