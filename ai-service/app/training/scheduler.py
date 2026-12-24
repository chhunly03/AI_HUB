"""Opt-in continuous retraining from public historical Binance OHLCV candles.

The scheduler creates candidate versions only. It never activates a model
without the existing explicit validation/approval workflow.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import urllib.parse
import urllib.request
from typing import Any

_task: asyncio.Task | None = None
_stop: asyncio.Event | None = None


def _state_path() -> Path:
    root = Path(os.getenv("MODEL_REGISTRY_DIR", "models"))
    root.mkdir(parents=True, exist_ok=True)
    return root / "continuous-training.json"


def scheduler_status() -> dict[str, Any]:
    path = _state_path()
    if not path.exists():
        return {
            "enabled": os.getenv("TRAINING_AUTO_ENABLED", "false").lower() == "true",
            "running": _task is not None and not _task.done(),
            "last_run": None,
            "last_error": None,
        }
    try:
        state = json.loads(path.read_text())
    except (OSError, ValueError):
        state = {}
    return {
        "enabled": os.getenv("TRAINING_AUTO_ENABLED", "false").lower() == "true",
        "running": _task is not None and not _task.done(),
        **state,
    }


def _save_state(**values: Any) -> None:
    path = _state_path()
    previous = scheduler_status()
    previous.update(values)
    path.write_text(json.dumps(previous, indent=2))


def normalize_binance_klines(rows: list[list[Any]]) -> list[dict[str, Any]]:
    """Convert Binance REST kline arrays into the project's canonical OHLCV shape."""
    candles = []
    for row in rows:
        if not isinstance(row, list) or len(row) < 6:
            continue
        try:
            candles.append({
                "time": int(row[0]) // 1000,
                "open": float(row[1]),
                "high": float(row[2]),
                "low": float(row[3]),
                "close": float(row[4]),
                "volume": float(row[5]),
            })
        except (TypeError, ValueError, OverflowError):
            continue
    return candles


def _fetch_historical(symbol: str, timeframe: str, limit: int) -> list[dict[str, Any]]:
    query = urllib.parse.urlencode({"symbol": symbol, "interval": timeframe, "limit": limit})
    request = urllib.request.Request(
        "https://api.binance.com/api/v3/klines?" + query,
        headers={"User-Agent": "AI_HUB-HistoricalTrainer/1.0"},
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        rows = json.loads(response.read().decode("utf-8"))
    if not isinstance(rows, list):
        raise ValueError("Binance returned an unexpected historical candle response.")
    candles = normalize_binance_klines(rows)
    if len(candles) < 500:
        raise ValueError(f"Only {len(candles)} historical candles were returned; at least 500 are required.")
    return candles


async def run_training_cycle() -> dict[str, Any]:
    from app.training.engine import train_crypto_ensemble

    symbols = [s.strip().upper() for s in os.getenv(
        "TRAINING_AUTO_SYMBOLS", "BTCUSDT,ETHUSDT,SOLUSDT"
    ).split(",") if s.strip()]
    timeframes = [s.strip() for s in os.getenv("TRAINING_AUTO_TIMEFRAMES", "1h").split(",") if s.strip()]
    limit = min(1000, max(500, int(os.getenv("TRAINING_AUTO_CANDLES", "1000"))))
    outcomes = []
    for symbol in symbols:
        for timeframe in timeframes:
            try:
                candles = await asyncio.to_thread(_fetch_historical, symbol, timeframe, limit)
                result = await asyncio.to_thread(train_crypto_ensemble, candles, symbol, timeframe)
                outcomes.append({
                    "symbol": symbol, "timeframe": timeframe, "status": result["status"],
                    "candles_used": result["candles_used"],
                    "candidate_count": sum(1 for m in result["models"] if m.get("model_id")),
                })
            except Exception as exc:
                outcomes.append({"symbol": symbol, "timeframe": timeframe, "status": "FAILED", "error": str(exc)[:500]})
    failed = sum(1 for item in outcomes if item["status"] == "FAILED")
    summary = {
        "last_run": datetime.now(timezone.utc).isoformat(),
        "last_error": f"{failed} training target(s) failed" if failed else None,
        "last_results": outcomes,
    }
    _save_state(**summary)
    return summary


async def _scheduler_loop() -> None:
    assert _stop is not None
    interval = max(3600, int(os.getenv("TRAINING_AUTO_INTERVAL_SECONDS", "86400")))
    while not _stop.is_set():
        await run_training_cycle()
        try:
            await asyncio.wait_for(_stop.wait(), timeout=interval)
        except asyncio.TimeoutError:
            pass


async def start_scheduler() -> None:
    global _task, _stop
    if os.getenv("TRAINING_AUTO_ENABLED", "false").lower() != "true":
        return
    if _task is not None and not _task.done():
        return
    _stop = asyncio.Event()
    _task = asyncio.create_task(_scheduler_loop(), name="ai-hub-continuous-training")


async def stop_scheduler() -> None:
    global _task, _stop
    if _stop is not None:
        _stop.set()
    if _task is not None:
        _task.cancel()
        try:
            await _task
        except asyncio.CancelledError:
            pass
    _task = None
    _stop = None
