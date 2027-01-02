from datetime import datetime, timezone
from typing import Any, Literal
import asyncio
import json
import os
import secrets
import uuid
from aiokafka import AIOKafkaConsumer
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.requests import Request
from app.developer_alerts import notify_developer_error
from pydantic import BaseModel, ConfigDict, Field
from app.analyst.api import router as analyst_router
from app.analyst.tracking import router as analyst_tracking_router
from app.exchange_api import router as exchange_testnet_router
from app.forecast import generate_forecasts
from app.forecast_intelligence import router as forecast_intelligence_router
from app.zones.engine import Candle, analyze_zones

app = FastAPI(title="SparkTools Future Trade Zone Engine", version="0.1.0")


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger = __import__("logging").getLogger("ai_hub.api")
    logger.exception("Unhandled AI service error on %s %s", request.method, request.url.path)
    try:
        await asyncio.to_thread(
            notify_developer_error,
            exc,
            "FastAPI unhandled request error",
            context={"method": request.method, "path": request.url.path},
        )
    except Exception:
        logger.exception("Could not dispatch developer error alert")
    return JSONResponse(
        status_code=500,
        content={"detail": "The AI service encountered an unexpected error.", "code": "INTERNAL_SERVER_ERROR"},
    )
app.include_router(analyst_router)
app.include_router(analyst_tracking_router)
app.include_router(forecast_intelligence_router)
app.include_router(exchange_testnet_router)


@app.on_event("startup")
async def start_continuous_training() -> None:
    from app.training.scheduler import start_scheduler

    await start_scheduler()


@app.on_event("shutdown")
async def stop_continuous_training() -> None:
    from app.training.scheduler import stop_scheduler

    await stop_scheduler()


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
    timeframe: Literal[
        "1s",
        "1m",
        "3m",
        "5m",
        "15m",
        "30m",
        "1h",
        "2h",
        "4h",
        "6h",
        "8h",
        "12h",
        "1d",
        "3d",
        "1w",
        "1M",
    ]
    candles: list[CandleInput] = Field(min_length=1, max_length=2000)
    higher_timeframe_candles: list[CandleInput] = Field(
        default_factory=list, max_length=2000
    )


class MultiTimeframeAnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    candles_by_timeframe: dict[str, list[CandleInput]] = Field(
        min_length=1, max_length=5
    )


MTF_TIMEFRAME_SECONDS = {
    "5m": 300,
    "15m": 900,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
}


def _align_completed_timeframes(
    candles_by_timeframe: dict[str, list[Any]], now_ts: int | None = None
) -> tuple[dict[str, list[dict[str, Any]]], int]:
    """Drop unfinished candles and align all supplied series to one shared close-time cutoff."""
    current_now_ts = (
        now_ts
        if now_ts is not None
        else int(datetime.now(timezone.utc).timestamp())
    )
    normalized: dict[str, list[dict[str, Any]]] = {}
    latest_close_times: list[int] = []
    for timeframe, rows in candles_by_timeframe.items():
        duration = MTF_TIMEFRAME_SECONDS.get(timeframe)
        if duration is None:
            raise ValueError(f"Unsupported timeframe: {timeframe}")
        items = [
            row.model_dump() if hasattr(row, "model_dump") else dict(row)
            for row in rows
        ]
        items.sort(key=lambda item: int(item["time"]))
        timestamps = [int(item["time"]) for item in items]
        if len(timestamps) != len(set(timestamps)):
            raise ValueError(f"{timeframe} contains duplicate candle timestamps.")
        completed = [
            item
            for item in items
            if int(item["time"]) + duration <= current_now_ts
        ]
        if not completed:
            raise ValueError(
                f"No completed candles are available for {timeframe}."
            )
        normalized[timeframe] = completed
        latest_close_times.append(int(completed[-1]["time"]) + duration)

    common_cutoff = min(latest_close_times)
    aligned = {
        timeframe: [
            item
            for item in rows
            if int(item["time"]) + MTF_TIMEFRAME_SECONDS[timeframe]
            <= common_cutoff
        ]
        for timeframe, rows in normalized.items()
    }
    for timeframe, rows in aligned.items():
        if len(rows) < 35:
            raise ValueError(
                f"Only {len(rows)} {timeframe} candles remain at the common cutoff; at least 35 are required."
            )
    return aligned, common_cutoff


class BacktestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal["5m", "15m", "1h", "4h", "1d"]
    candles: list[CandleInput] = Field(min_length=100, max_length=1500)
    fee_bps: float = Field(default=5.0, ge=0, le=100)
    slippage_bps: float = Field(default=2.0, ge=0, le=100)
    risk_per_trade_pct: float = Field(default=1.0, ge=0.1, le=5.0)
    max_holding_bars: int = Field(default=48, ge=1, le=500)


@app.get("/v1/knowledge/trading")
def trading_knowledge() -> dict[str, Any]:
    """Return the versioned trading-concepts reference used by the analyst."""
    from app.knowledge.trading import TRADING_KNOWLEDGE

    return TRADING_KNOWLEDGE


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "future-trade-zones",
        "at": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/v1/zones/analyze")
def analyze(request: AnalysisRequest) -> dict[str, Any]:
    try:
        candles = [Candle(**item.model_dump()) for item in request.candles]
        higher = [
            Candle(**item.model_dump())
            for item in request.higher_timeframe_candles
        ]
        return analyze_zones(
            candles, request.symbol.upper(), request.timeframe, higher
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/v1/zones/analyze-multi-timeframe")
def analyze_multi_timeframe(
    request: MultiTimeframeAnalysisRequest,
) -> dict[str, Any]:
    """Analyze independently supplied closed-candle series; never synthesize missing timeframes."""
    allowed = ["5m", "15m", "1h", "4h", "1d"]
    unknown = set(request.candles_by_timeframe) - set(allowed)
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported timeframes: {', '.join(sorted(unknown))}",
        )
    try:
        aligned_rows, common_cutoff = _align_completed_timeframes(
            request.candles_by_timeframe
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    series = {
        tf: [Candle(**item) for item in rows]
        for tf, rows in aligned_rows.items()
    }
    ordered = [tf for tf in allowed if tf in series]
    analyses = {}
    for index, tf in enumerate(ordered):
        higher = (
            series[ordered[index + 1]] if index + 1 < len(ordered) else []
        )
        analyses[tf] = analyze_zones(
            series[tf], request.symbol.upper(), tf, higher
        )
    votes = {}
    for tf, result in analyses.items():
        scenarios = result.get("scenarios") or {}
        if scenarios.get("bullish") and not scenarios.get("bearish"):
            votes[tf] = "bullish"
        elif scenarios.get("bearish") and not scenarios.get("bullish"):
            votes[tf] = "bearish"
        else:
            votes[tf] = "neutral"

    one_hour = votes.get("1h", "neutral")
    higher_votes = [votes[tf] for tf in ("4h", "1d") if tf in votes]
    lower_votes = [votes[tf] for tf in ("5m", "15m") if tf in votes]
    higher_agrees = (
        one_hour in ("bullish", "bearish")
        and bool(higher_votes)
        and all(vote == one_hour for vote in higher_votes)
    )
    lower_agrees = one_hour in lower_votes and all(
        vote in (one_hour, "neutral") for vote in lower_votes
    )
    decision = "WAIT"
    if higher_agrees and lower_agrees:
        decision = "BUY" if one_hour == "bullish" else "SELL"
    return {
        "symbol": request.symbol.upper(),
        "data_as_of": datetime.fromtimestamp(
            common_cutoff, timezone.utc
        ).isoformat(),
        "alignment": "All supplied timeframes are filtered to the latest shared completed-candle close.",
        "decision": decision,
        "directional_bias": (
            one_hour if one_hour in ("bullish", "bearish") else "neutral"
        ),
        "timeframe_votes": votes,
        "requirements": {
            "one_hour_structure": one_hour in ("bullish", "bearish"),
            "four_hour_or_daily_confirmation": higher_agrees,
            "five_or_fifteen_minute_trigger": lower_agrees,
            "higher_timeframe_conflict": any(
                vote not in (one_hour, "neutral") for vote in higher_votes
            ),
            "lower_timeframe_conflict": any(
                vote not in (one_hour, "neutral") for vote in lower_votes
            ),
        },
        "analyses": analyses,
        "reason": "BUY/SELL requires aligned 1h structure, 4h or 1d confirmation, and a 5m or 15m trigger. Otherwise WAIT.",
        "disclaimer": "Timeframe agreement is a confluence filter, not a probability or profit guarantee.",
    }


@app.post("/v1/backtest/zones")
def backtest_zones(request: BacktestRequest) -> dict[str, Any]:
    """Run a causal historical simulation with next-bar entries and trading costs."""
    try:
        from app.zones.backtest import run_walk_forward_backtest

        candles = [Candle(**item.model_dump()) for item in request.candles]
        return run_walk_forward_backtest(
            candles=candles,
            symbol=request.symbol,
            timeframe=request.timeframe,
            fee_bps=request.fee_bps,
            slippage_bps=request.slippage_bps,
            risk_per_trade_pct=request.risk_per_trade_pct,
            max_holding_bars=request.max_holding_bars,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal[
        "1s",
        "1m",
        "3m",
        "5m",
        "15m",
        "30m",
        "1h",
        "2h",
        "4h",
        "6h",
        "8h",
        "12h",
        "1d",
        "3d",
        "1w",
        "1M",
    ]
    candles: list[CandleInput] = Field(min_length=350, max_length=2000)


class ForecastEvaluationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    timeframe: Literal[
        "1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h",
        "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M",
    ]
    candles: list[CandleInput] = Field(min_length=1, max_length=2000)


@app.post("/v1/forecast/evaluate")
def evaluate_forecasts(request: ForecastEvaluationRequest) -> dict[str, Any]:
    """Score only forecasts whose target has an observed candle; never issue new forecasts."""
    from app.forecast import Bar, _db, _evaluate_due

    bars = sorted(
        (Bar(int(item.time), float(item.open), float(item.high), float(item.low),
             float(item.close), float(item.volume)) for item in request.candles),
        key=lambda bar: bar.time,
    )
    if any(
        not all(__import__("math").isfinite(value) for value in
                (bar.open, bar.high, bar.low, bar.close, bar.volume))
        or bar.low <= 0 or bar.high < max(bar.open, bar.close)
        or bar.low > min(bar.open, bar.close)
        for bar in bars
    ):
        raise HTTPException(status_code=422, detail="Candles contain invalid OHLCV values.")
    conn = _db()
    try:
        evaluated = _evaluate_due(conn, request.symbol.upper(), request.timeframe, bars)
        conn.commit()
        return {
            "symbol": request.symbol.upper(),
            "timeframe": request.timeframe,
            "evaluated": evaluated,
            "latest_candle_time": bars[-1].time if bars else None,
            "note": "Only matured forecasts with an observed target candle are evaluated.",
        }
    finally:
        conn.close()


@app.get("/v1/forecast/performance")
def forecast_performance_endpoint(
    symbol: str = Query(min_length=1, max_length=30),
    timeframe: str = Query(default="5m"),
) -> Any:
    allowed = {
        "1s",
        "1m",
        "3m",
        "5m",
        "15m",
        "30m",
        "1h",
        "2h",
        "4h",
        "6h",
        "8h",
        "12h",
        "1d",
        "3d",
        "1w",
        "1M",
    }
    if timeframe not in allowed:
        raise HTTPException(status_code=400, detail="Unsupported timeframe.")
    from app.forecast import forecast_performance

    return forecast_performance(symbol, timeframe)


@app.post("/v1/forecast")
def forecast(request: ForecastRequest) -> Any:
    try:
        return generate_forecasts(
            [item.model_dump() for item in request.candles],
            request.symbol.upper(),
            request.timeframe,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class MarketDataQualityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=3, max_length=30)
    timeframe: Literal["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d"]
    candles: list[CandleInput] = Field(min_length=1, max_length=2000)


@app.post("/v1/market/data-quality")
def market_data_quality(request: MarketDataQualityRequest) -> dict[str, Any]:
    """Validate supplied observed candles and report freshness/gaps without fabricating data."""
    import math

    seconds = {
        "1m": 60, "3m": 180, "5m": 300, "15m": 900,
        "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "1d": 86400,
    }[request.timeframe]
    rows = sorted(request.candles, key=lambda item: item.time)
    issues: list[str] = []
    timestamps = [int(row.time) for row in rows]
    duplicate_count = len(timestamps) - len(set(timestamps))
    if duplicate_count:
        issues.append(f"{duplicate_count} duplicate candle timestamp(s).")
    invalid_count = 0
    for row in rows:
        values = (row.open, row.high, row.low, row.close, row.volume)
        if (
            not all(math.isfinite(value) for value in values)
            or min(row.open, row.high, row.low, row.close) <= 0
            or row.volume < 0
            or row.high < max(row.open, row.close, row.low)
            or row.low > min(row.open, row.close, row.high)
        ):
            invalid_count += 1
    if invalid_count:
        issues.append(f"{invalid_count} candle(s) contain invalid OHLCV values.")
    unique_times = sorted(set(timestamps))
    gap_count = sum(
        max(0, round((right - left) / seconds) - 1)
        for left, right in zip(unique_times, unique_times[1:])
        if right - left > seconds * 1.5
    )
    if gap_count:
        issues.append(f"Approximately {gap_count} candle interval(s) are missing.")
    now = int(datetime.now(timezone.utc).timestamp())
    latest = unique_times[-1] if unique_times else None
    age = max(0, now - latest) if latest is not None else None
    stale_after = seconds * 2
    stale = age is None or age > stale_after
    if stale:
        issues.append("Latest candle is stale or unavailable.")
    status = "invalid" if invalid_count or duplicate_count else "stale" if stale else "warning" if gap_count else "healthy"
    return {
        "symbol": request.symbol.upper(),
        "timeframe": request.timeframe,
        "status": status,
        "candle_count": len(rows),
        "latest_candle_time": latest,
        "latest_candle_age_seconds": age,
        "stale_after_seconds": stale_after,
        "duplicate_count": duplicate_count,
        "invalid_count": invalid_count,
        "estimated_missing_intervals": gap_count,
        "issues": issues,
        "source": "Observed candles supplied by the configured chart data provider",
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "note": "Quality is assessed only from supplied candles; this does not prove a live WebSocket connection.",
    }


MARKET_EVENT_STATE: dict[str, dict[str, Any]] = {}
MARKET_EVENT_COUNTS: dict[str, int] = {}
MARKET_MONITOR_TASK: asyncio.Task | None = None
MARKET_MONITOR_STATUS: dict[str, Any] = {"status": "starting", "detail": "Kafka observer has not started yet."}

async def _observe_market_events() -> None:
    global MARKET_MONITOR_STATUS
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "").strip()
    if not bootstrap:
        MARKET_MONITOR_STATUS = {"status": "not_configured", "detail": "KAFKA_BOOTSTRAP_SERVERS is missing."}
        return
    consumer = AIOKafkaConsumer(
        "market.candles",
        bootstrap_servers=bootstrap,
        group_id="ai-hub-live-observability-v1",
        auto_offset_reset="latest",
        enable_auto_commit=True,
    )
    backoff = 2
    while True:
        try:
            await consumer.start()
            MARKET_MONITOR_STATUS = {"status": "connected", "detail": "Observing actual market.candles Kafka events.", "connected_at": datetime.now(timezone.utc).isoformat()}
            backoff = 2
            async for record in consumer:
                try:
                    item = json.loads(record.value)
                    symbol = str(item.get("symbol", "")).upper()
                    timeframe = str(item.get("timeframe", ""))
                    if not symbol or not timeframe:
                        continue
                    key = symbol + ":" + timeframe
                    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
                    MARKET_EVENT_COUNTS[key] = MARKET_EVENT_COUNTS.get(key, 0) + 1
                    MARKET_EVENT_STATE[key] = {
                        "symbol": symbol,
                        "timeframe": timeframe,
                        "source": item.get("source", "unknown"),
                        "exchange": item.get("exchange", "unknown"),
                        "last_event_at": datetime.fromtimestamp(now_ms / 1000, timezone.utc).isoformat(),
                        "last_ingested_at_ms": item.get("ingested_at"),
                        "last_candle_time": (item.get("candle") or {}).get("time"),
                        "candle_closed": (item.get("candle") or {}).get("closed"),
                        "event_count": MARKET_EVENT_COUNTS[key],
                        "latency_ms": max(0, now_ms - int(item.get("ingested_at", now_ms))),
                    }
                except (ValueError, TypeError, AttributeError):
                    continue
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            MARKET_MONITOR_STATUS = {"status": "unavailable", "detail": type(exc).__name__ + ": " + str(exc)[:250], "retry_in_seconds": backoff}
            await asyncio.sleep(backoff)
            backoff = min(60, backoff * 2)
        finally:
            try:
                await consumer.stop()
            except Exception:
                pass

@app.on_event("startup")
async def start_market_event_observer() -> None:
    global MARKET_MONITOR_TASK
    MARKET_MONITOR_TASK = asyncio.create_task(_observe_market_events())

@app.on_event("shutdown")
async def stop_market_event_observer() -> None:
    if MARKET_MONITOR_TASK:
        MARKET_MONITOR_TASK.cancel()
        try:
            await MARKET_MONITOR_TASK
        except asyncio.CancelledError:
            pass

@app.get("/v1/market/events/health")
async def market_events_health() -> dict[str, Any]:
    now = datetime.now(timezone.utc).timestamp()
    items = []
    for key, event in MARKET_EVENT_STATE.items():
        timeframe = event["timeframe"]
        seconds = {"1s": 1, "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 28800, "12h": 43200, "1d": 86400, "3d": 259200, "1w": 604800, "1M": 2592000}.get(timeframe, 300)
        age = max(0, int(now - datetime.fromisoformat(event["last_event_at"]).timestamp()))
        items.append({**event, "age_seconds": age, "freshness": "live" if age <= max(90, seconds * 2) else "stale"})
    return {"observer": MARKET_MONITOR_STATUS, "tracked_pairs": len(items), "events": sorted(items, key=lambda item: (item["symbol"], item["timeframe"])), "checked_at": datetime.now(timezone.utc).isoformat(), "note": "Live status is based on actual Kafka records observed by this AI service process."}

@app.get("/v1/market/stream/health")
async def market_stream_health() -> dict[str, Any]:
    """Report Kafka readiness for live market streaming without claiming Binance is live."""
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "").strip()
    if not bootstrap:
        return {
            "status": "not_configured",
            "kafka": "not_configured",
            "topic": "market.candles",
            "detail": "KAFKA_BOOTSTRAP_SERVERS is not configured.",
        }
    from aiokafka.admin import AIOKafkaAdminClient

    admin = AIOKafkaAdminClient(
        bootstrap_servers=bootstrap,
        request_timeout_ms=5000,
        retry_backoff_ms=500,
    )
    try:
        await asyncio.wait_for(admin.start(), timeout=6)
        topics = await asyncio.wait_for(admin.list_topics(), timeout=6)
        topic_ready = "market.candles" in topics
        return {
            "status": "ready" if topic_ready else "waiting_for_topic",
            "kafka": "connected",
            "topic": "market.candles",
            "topic_ready": topic_ready,
            "detail": (
                "Kafka is reachable and the market topic exists."
                if topic_ready
                else "Kafka is reachable; waiting for the market-stream producer to create its topic."
            ),
        }
    except Exception as exc:
        return {
            "status": "unavailable",
            "kafka": "unreachable",
            "topic": "market.candles",
            "detail": f"{type(exc).__name__}: {str(exc)[:300]}",
        }
    finally:
        try:
            await admin.close()
        except Exception:
            pass


@app.get("/v1/market/stream")
async def market_stream(
    symbol: str = Query(min_length=3, max_length=20),
    timeframe: str = Query(default="5m"),
) -> StreamingResponse:
    normalized = symbol.strip().upper()
    if normalized == "BTCUSD":
        normalized = "BTCUSDT"
    if not normalized.isalnum() or timeframe not in {
        "1s",
        "1m",
        "3m",
        "5m",
        "15m",
        "30m",
        "1h",
        "2h",
        "4h",
        "6h",
        "8h",
        "12h",
        "1d",
        "3d",
        "1w",
        "1M",
    }:
        raise HTTPException(
            status_code=400,
            detail="Unsupported market symbol or timeframe.",
        )
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS")
    if not bootstrap:
        raise HTTPException(
            status_code=503,
            detail="Kafka market stream is not configured.",
        )

    async def events() -> Any:
        consumer = AIOKafkaConsumer(
            "market.candles",
            bootstrap_servers=bootstrap,
            group_id=f"sparktools-chart-{uuid.uuid4().hex}",
            auto_offset_reset="latest",
            enable_auto_commit=False,
            consumer_timeout_ms=15000,
        )
        try:
            await consumer.start()
            yield (
                "event: connected\ndata: "
                + json.dumps(
                    {
                        "symbol": normalized,
                        "timeframe": timeframe,
                        "transport": "Kafka",
                    }
                )
                + "\n\n"
            )
            while True:
                try:
                    batches = await consumer.getmany(
                        timeout_ms=1000, max_records=200
                    )
                    for _, records in batches.items():
                        for record in records:
                            try:
                                item = json.loads(record.value)
                                if (
                                    item.get("symbol") != normalized
                                    or item.get("timeframe") != timeframe
                                ):
                                    continue
                                yield (
                                    "event: candle\ndata: "
                                    + json.dumps(item, separators=(",", ":"))
                                    + "\n\n"
                                )
                            except (ValueError, TypeError):
                                continue
                    if not batches:
                        yield ": keep-alive\n\n"
                except asyncio.CancelledError:
                    raise
        finally:
            await consumer.stop()

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


class TrainingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=3, max_length=30)
    timeframe: Literal[
        "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d"
    ]
    candles: list[CandleInput] = Field(min_length=500, max_length=50000)


@app.post("/v1/training/train")
def train(request: TrainingRequest) -> Any:
    try:
        from app.training.engine import train_crypto_ensemble

        return train_crypto_ensemble(
            [item.model_dump() for item in request.candles],
            request.symbol,
            request.timeframe,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class HistoricalTrainingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=3, max_length=30)
    timeframe: Literal[
        "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d"
    ]
    limit: int = Field(default=1000, ge=500, le=1000)


@app.post("/v1/training/train-historical")
def train_historical(request: HistoricalTrainingRequest) -> Any:
    """Fetch genuine historical OHLCV through configured provider failover, then train."""
    try:
        from app.training.engine import train_crypto_ensemble
        from app.training.scheduler import _fetch_historical_with_source

        candles, source = _fetch_historical_with_source(
            request.symbol.upper(), request.timeframe, request.limit
        )
        result = train_crypto_ensemble(
            candles, request.symbol, request.timeframe
        )
        result["data_source"] = source
        result["candles_used"] = len(candles)
        return result
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Historical market data unavailable: {str(exc)[:700]}",
        ) from exc


class DirectionPredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=3, max_length=30)
    timeframe: Literal[
        "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d"
    ]
    horizon: Literal["15m", "1h", "4h", "24h"]
    candles: list[CandleInput] = Field(min_length=50, max_length=500)


@app.post("/v1/training/predict")
def training_predict(request: DirectionPredictionRequest) -> Any:
    try:
        from app.training.engine import predict_with_active_model

        return predict_with_active_model(
            [item.model_dump() for item in request.candles],
            request.symbol,
            request.timeframe,
            request.horizon,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/v1/training/models")
def training_models() -> dict[str, Any]:
    from app.training.engine import list_models
    from app.training.scheduler import scheduler_status

    return {**list_models(), "scheduler": scheduler_status()}


class PaperTradingEvaluateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    account_id: str = Field(min_length=1, max_length=128)
    symbol: str = Field(min_length=3, max_length=30)
    timeframe: Literal["5m", "15m", "1h", "4h", "1d"]
    horizon: Literal["15m", "1h", "4h", "24h"]
    candles_by_timeframe: dict[str, list[CandleInput]]
    risk_per_trade_pct: float = Field(default=1.0, ge=0.1, le=2.0)
    fee_bps: float = Field(default=5.0, ge=0, le=100)
    slippage_bps: float = Field(default=2.0, ge=0, le=100)


def _authorize_paper_api(x_paper_trading_key: str | None) -> None:
    expected = os.getenv("PAPER_TRADING_API_KEY", "")
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Paper trading service authentication is not configured.",
        )
    if not x_paper_trading_key or not secrets.compare_digest(
        x_paper_trading_key, expected
    ):
        raise HTTPException(
            status_code=401, detail="Unauthorized paper trading service request."
        )


@app.get("/v1/paper-trading")
def paper_trading_state(
    account_id: str = Query(min_length=1, max_length=128),
    limit: int = Query(default=100, ge=1, le=500),
    x_paper_trading_key: str | None = Header(default=None),
) -> Any:
    _authorize_paper_api(x_paper_trading_key)
    from app.training.paper_trading import get_paper_state

    return get_paper_state(account_id, limit=limit)


@app.post("/v1/paper-trading/evaluate")
def paper_trading_evaluate(
    request: PaperTradingEvaluateRequest,
    x_paper_trading_key: str | None = Header(default=None),
) -> Any:
    _authorize_paper_api(x_paper_trading_key)
    from app.training.paper_trading import evaluate_paper_signal

    required = {"5m", "15m", "1h", "4h", "1d"}
    if set(request.candles_by_timeframe) != required:
        raise HTTPException(
            status_code=422,
            detail="All five timeframes (5m, 15m, 1h, 4h, 1d) are required.",
        )
    if any(
        len(rows) > 500 for rows in request.candles_by_timeframe.values()
    ):
        raise HTTPException(
            status_code=422,
            detail="At most 500 candles per timeframe are accepted.",
        )
    try:
        completed_by_tf, _ = _align_completed_timeframes(
            request.candles_by_timeframe
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if len(completed_by_tf[request.timeframe]) < 50:
        raise HTTPException(
            status_code=422,
            detail="At least 50 completed candles are required for the selected model timeframe.",
        )
    try:
        return evaluate_paper_signal(
            completed_by_tf[request.timeframe],
            request.symbol,
            request.timeframe,
            request.horizon,
            account_id=request.account_id,
            candles_by_timeframe=completed_by_tf,
            risk_per_trade_pct=request.risk_per_trade_pct,
            fee_bps=request.fee_bps,
            slippage_bps=request.slippage_bps,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/v1/training/approve/{model_id}")
def training_approve(model_id: str) -> Any:
    try:
        from app.training.engine import approve_model

        return approve_model(model_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc