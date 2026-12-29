from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
import os
import sqlite3
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

router = APIRouter(prefix="/v1/analyst/forecasts", tags=["AI Analyst Forecast Evaluation"])
HORIZONS = {"15m": 900, "1h": 3600, "4h": 14400, "24h": 86400}
TIMEFRAME_SECONDS = {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}


def _db() -> sqlite3.Connection:
    path = Path(os.getenv("ANALYST_TRACKING_DB_PATH", "data/analyst_tracking.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("""
      CREATE TABLE IF NOT EXISTS analyst_forecasts (
        id TEXT PRIMARY KEY, symbol TEXT NOT NULL, timeframe TEXT NOT NULL,
        decision TEXT NOT NULL, issued_at INTEGER NOT NULL, data_as_of INTEGER NOT NULL,
        reference_price REAL NOT NULL, model_version TEXT NOT NULL,
        score_bullish INTEGER NOT NULL, score_bearish INTEGER NOT NULL,
        entry REAL, stop_loss REAL, take_profit_1 REAL, take_profit_2 REAL,
        horizon TEXT NOT NULL, target_at INTEGER NOT NULL,
        outcome_at INTEGER, outcome_price REAL, direction_correct INTEGER,
        setup_result TEXT, realized_return_pct REAL,
        UNIQUE(symbol, timeframe, data_as_of, horizon)
      )
    """)
    conn.execute("CREATE INDEX IF NOT EXISTS idx_analyst_due ON analyst_forecasts(symbol,timeframe,target_at,outcome_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_analyst_perf ON analyst_forecasts(symbol,timeframe,horizon,outcome_at)")
    return conn


class RecordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal["5m", "15m", "1h", "4h", "1d"]
    decision: Literal["BULLISH", "BEARISH", "WAIT"]
    analysis_at: datetime
    data_as_of: datetime
    reference_price: float = Field(gt=0)
    score_points: dict[str, int]
    setup: dict[str, Any] | None = None
    model_version: str = Field(default="smc-confluence-v1", max_length=80)


class CandleRow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    time: int
    open: float = Field(gt=0)
    high: float = Field(gt=0)
    low: float = Field(gt=0)
    close: float = Field(gt=0)
    volume: float = Field(default=0, ge=0)


class EvaluateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal["5m", "15m", "1h", "4h", "1d"]
    candles: list[CandleRow] = Field(min_length=1, max_length=2000)


def record_forecast(payload: RecordRequest) -> dict:
    issued = int(payload.analysis_at.timestamp())
    cutoff = int(payload.data_as_of.timestamp())
    if cutoff > issued + 60:
        raise ValueError("data_as_of cannot be later than analysis_at.")
    setup = payload.setup or {}
    conn = _db()
    created = 0
    ids = []
    for horizon, seconds in HORIZONS.items():
        forecast_id = str(uuid.uuid4())
        cursor = conn.execute("""
          INSERT OR IGNORE INTO analyst_forecasts
          (id,symbol,timeframe,decision,issued_at,data_as_of,reference_price,model_version,
           score_bullish,score_bearish,entry,stop_loss,take_profit_1,take_profit_2,horizon,target_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """, (
            forecast_id, payload.symbol.upper(), payload.timeframe, payload.decision,
            issued, cutoff, payload.reference_price, payload.model_version,
            int(payload.score_points.get("bullish", 0)), int(payload.score_points.get("bearish", 0)),
            setup.get("reference_entry"), setup.get("stop_loss"), setup.get("take_profit_1"),
            setup.get("take_profit_2"), horizon, issued + seconds
        ))
        if cursor.rowcount:
            created += 1
            ids.append(forecast_id)
    conn.commit()
    total = conn.execute(
        "SELECT COUNT(*) FROM analyst_forecasts WHERE symbol=? AND timeframe=? AND data_as_of=?",
        (payload.symbol.upper(), payload.timeframe, cutoff)
    ).fetchone()[0]
    conn.close()
    return {"recorded": created, "already_recorded": created == 0, "forecast_ids": ids, "horizons": total}


def evaluate_forecasts(payload: EvaluateRequest) -> int:
    bars = sorted(payload.candles, key=lambda item: item.time)
    if len({bar.time for bar in bars}) != len(bars):
        raise ValueError("Duplicate candle timestamps are not allowed.")
    for bar in bars:
        if bar.high < max(bar.open, bar.close) or bar.low > min(bar.open, bar.close) or bar.high < bar.low:
            raise ValueError("Invalid OHLC candle range.")
    conn = _db()
    due = conn.execute("""
      SELECT * FROM analyst_forecasts
      WHERE symbol=? AND timeframe=? AND outcome_at IS NULL AND target_at<=?
      ORDER BY target_at ASC
    """, (payload.symbol.upper(), payload.timeframe, bars[-1].time)).fetchall()
    evaluated = 0
    for row in due:
        start = next((i for i, bar in enumerate(bars) if bar.time >= row["issued_at"]), None)
        target_index = next((i for i, bar in enumerate(bars) if bar.time >= row["target_at"]), None)
        if target_index is None:
            continue
        target_bar = bars[target_index]
        reference = float(row["reference_price"])
        direction = 1 if row["decision"] == "BULLISH" else -1 if row["decision"] == "BEARISH" else 0
        actual_return = (target_bar.close / reference - 1) * 100
        direction_correct = None if direction == 0 else int(direction * (target_bar.close - reference) > 0)
        setup_result = "NOT_APPLICABLE"
        if direction and row["stop_loss"] is not None and row["take_profit_1"] is not None and start is not None:
            stop = float(row["stop_loss"])
            target = float(row["take_profit_1"])
            setup_result = "EXPIRED"
            for bar in bars[start:target_index + 1]:
                stop_hit = bar.low <= stop if direction > 0 else bar.high >= stop
                target_hit = bar.high >= target if direction > 0 else bar.low <= target
                if stop_hit and target_hit:
                    setup_result = "STOP_FIRST_AMBIGUOUS"
                    break
                if stop_hit:
                    setup_result = "STOP"
                    break
                if target_hit:
                    setup_result = "TARGET_1"
                    break
        conn.execute("""
          UPDATE analyst_forecasts SET outcome_at=?, outcome_price=?, direction_correct=?,
          setup_result=?, realized_return_pct=? WHERE id=?
        """, (target_bar.time, target_bar.close, direction_correct, setup_result, actual_return, row["id"]))
        evaluated += 1
    conn.commit()
    conn.close()
    return evaluated


def get_performance(symbol: str, timeframe: str) -> dict:
    conn = _db()
    totals = conn.execute("""
      SELECT COUNT(*) issued, SUM(CASE WHEN outcome_at IS NOT NULL THEN 1 ELSE 0 END) evaluated,
      SUM(CASE WHEN outcome_at IS NULL THEN 1 ELSE 0 END) pending
      FROM analyst_forecasts WHERE symbol=? AND timeframe=?
    """, (symbol.upper(), timeframe)).fetchone()
    rows = conn.execute("""
      SELECT horizon, COUNT(*) total, SUM(CASE WHEN outcome_at IS NOT NULL THEN 1 ELSE 0 END) evaluated,
      AVG(direction_correct) accuracy, AVG(realized_return_pct) avg_return,
      SUM(CASE WHEN setup_result='TARGET_1' THEN 1 ELSE 0 END) targets,
      SUM(CASE WHEN setup_result IN ('STOP','STOP_FIRST_AMBIGUOUS') THEN 1 ELSE 0 END) stops,
      SUM(CASE WHEN decision='WAIT' THEN 1 ELSE 0 END) wait_count
      FROM analyst_forecasts WHERE symbol=? AND timeframe=? GROUP BY horizon
      ORDER BY CASE horizon WHEN '15m' THEN 1 WHEN '1h' THEN 2 WHEN '4h' THEN 3 ELSE 4 END
    """, (symbol.upper(), timeframe)).fetchall()
    recent = conn.execute("""
      SELECT id,decision,horizon,issued_at,data_as_of,target_at,reference_price,outcome_price,
      direction_correct,setup_result,realized_return_pct,model_version
      FROM analyst_forecasts WHERE symbol=? AND timeframe=? ORDER BY issued_at DESC LIMIT 40
    """, (symbol.upper(), timeframe)).fetchall()
    conn.close()
    return {
      "symbol": symbol.upper(), "timeframe": timeframe,
      "issued": int(totals["issued"] or 0), "evaluated": int(totals["evaluated"] or 0),
      "pending": int(totals["pending"] or 0),
      "by_horizon": [{
        "horizon": row["horizon"], "issued": int(row["total"] or 0),
        "evaluated": int(row["evaluated"] or 0),
        "directional_accuracy": row["accuracy"],
        "average_return_pct": row["avg_return"],
        "target_1_hits": int(row["targets"] or 0), "stop_hits": int(row["stops"] or 0),
        "wait_count": int(row["wait_count"] or 0)
      } for row in rows],
      "recent": [dict(row) for row in recent],
      "methodology": {
        "directional_accuracy": "For BULLISH/BEARISH only, compare the first available close at or after the horizon target with the recorded reference close. WAIT is excluded.",
        "setup_outcome": "For qualified setups, evaluate stop-loss and TP1 against subsequent candle ranges; if both are touched in one candle, conservatively count stop first.",
        "limitations": "OHLC candles cannot reveal intrabar event order. Results exclude fees, spread, funding and market impact. Historical metrics are descriptive, not predictive."
      }
    }


@router.post("/record")
def record_endpoint(request: RecordRequest):
    try:
        return record_forecast(request)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/evaluate")
def evaluate_endpoint(request: EvaluateRequest):
    try:
        return {"evaluated": evaluate_forecasts(request)}
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/performance")
def performance_endpoint(symbol: str = Field(min_length=1, max_length=30), timeframe: Literal["5m", "15m", "1h", "4h", "1d"] = "1h"):
    return get_performance(symbol, timeframe)
