"""Continuous crypto retraining with exchange-provider failover.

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

TIMEFRAME_BYBIT_INTERVAL = {
    "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30",
    "1h": "60", "2h": "120", "4h": "240", "6h": "360",
    "12h": "720", "1d": "D",
}


def _registry_dir() -> Path:
    root = Path(os.getenv("MODEL_REGISTRY_DIR", "models"))
    root.mkdir(parents=True, exist_ok=True)
    return root


def scheduler_status() -> dict[str, Any]:
    path = _registry_dir() / "continuous-training.json"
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
    path = _registry_dir() / "continuous-training.json"
    previous = scheduler_status()
    previous.update(values)
    path.write_text(json.dumps(previous, indent=2))


def _normalize_rows(rows: list[list[Any]]) -> list[dict[str, Any]]:
    candles = []
    for row in rows:
        if not isinstance(row, (list, tuple)) or len(row) < 6:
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
    return sorted(candles, key=lambda candle: candle["time"])


def normalize_binance_klines(rows: list[list[Any]]) -> list[dict[str, Any]]:
    """Convert Binance REST kline arrays into ascending canonical OHLCV candles."""
    return _normalize_rows(rows)


def normalize_bybit_klines(rows: list[list[Any]]) -> list[dict[str, Any]]:
    """Convert Bybit V5 kline arrays into ascending canonical OHLCV candles."""
    return _normalize_rows(rows)


def _request_json(url: str) -> dict[str, Any] | list[Any]:
    timeout = max(3, min(60, int(os.getenv("TRAINING_HTTP_TIMEOUT_SECONDS", "10"))))
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "AI_HUB-HistoricalTrainer/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def _fetch_binance(symbol: str, timeframe: str, limit: int) -> tuple[list[dict[str, Any]], str]:
    query = urllib.parse.urlencode({"symbol": symbol, "interval": timeframe, "limit": limit})
    configured = os.getenv(
        "TRAINING_BINANCE_BASE_URLS",
        "https://api.binance.com,https://api1.binance.com,https://api2.binance.com,https://api3.binance.com,https://data-api.binance.vision",
    )
    errors = []
    for base_url in [item.strip().rstrip("/") for item in configured.split(",") if item.strip()]:
        try:
            payload = _request_json(f"{base_url}/api/v3/klines?{query}")
            if not isinstance(payload, list):
                raise ValueError("Binance returned a non-list kline response.")
            candles = normalize_binance_klines(payload)
            if len(candles) < 500:
                raise ValueError(f"Binance returned only {len(candles)} candles; at least 500 are required.")
            return candles, "binance"
        except Exception as exc:
            errors.append(f"{base_url}: {str(exc)[:180]}")
    raise RuntimeError("Binance endpoints failed: " + " | ".join(errors))


def _fetch_bybit(symbol: str, timeframe: str, limit: int) -> tuple[list[dict[str, Any]], str]:
    interval = TIMEFRAME_BYBIT_INTERVAL.get(timeframe)
    if interval is None:
        raise ValueError(f"Bybit does not support the {timeframe} training interval.")
    query = urllib.parse.urlencode({
        "category": "spot", "symbol": symbol, "interval": interval, "limit": limit,
    })
    configured = os.getenv(
        "TRAINING_BYBIT_BASE_URLS",
        "https://api.bybit.com,https://api.bytick.com",
    )
    errors = []
    for base_url in [item.strip().rstrip("/") for item in configured.split(",") if item.strip()]:
        try:
            payload = _request_json(f"{base_url}/v5/market/kline?{query}")
            if not isinstance(payload, dict):
                raise ValueError("Bybit returned an unexpected response.")
            if payload.get("retCode") != 0:
                raise RuntimeError(
                    f"Bybit API error {payload.get('retCode')}: {payload.get('retMsg', 'unknown error')}"
                )
            result = payload.get("result")
            rows = result.get("list") if isinstance(result, dict) else None
            if not isinstance(rows, list):
                raise ValueError("Bybit response did not contain a kline list.")
            candles = normalize_bybit_klines(rows)
            if len(candles) < 500:
                raise ValueError(
                    f"Bybit returned only {len(candles)} candles; at least 500 are required."
                )
            return candles, "bybit_spot"
        except Exception as exc:
            errors.append(f"{base_url}: {str(exc)[:180]}")
    raise RuntimeError("Bybit endpoints failed: " + " | ".join(errors))


def _fetch_historical_with_source(
    symbol: str, timeframe: str, limit: int
) -> tuple[list[dict[str, Any]], str]:
    providers = [
        provider.strip().lower()
        for provider in os.getenv("TRAINING_DATA_PROVIDERS", "bybit,binance").split(",")
        if provider.strip()
    ]
    fetchers = {"binance": _fetch_binance, "bybit": _fetch_bybit}
    errors = []
    for provider in providers:
        fetcher = fetchers.get(provider)
        if fetcher is None:
            errors.append(f"{provider}: unsupported provider")
            continue
        try:
            return fetcher(symbol, timeframe, limit)
        except Exception as exc:
            errors.append(f"{provider}: {str(exc)[:300]}")
    raise RuntimeError("All historical data providers failed. " + " | ".join(errors))


def _fetch_historical(symbol: str, timeframe: str, limit: int) -> list[dict[str, Any]]:
    """Backward-compatible helper returning candles only."""
    candles, _ = _fetch_historical_with_source(symbol, timeframe, limit)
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
                candles, source = await asyncio.to_thread(
                    _fetch_historical_with_source, symbol, timeframe, limit
                )
                result = await asyncio.to_thread(train_crypto_ensemble, candles, symbol, timeframe)
                outcomes.append({
                    "symbol": symbol, "timeframe": timeframe, "status": result["status"],
                    "candles_used": result["candles_used"], "data_source": source,
                    "candidate_count": sum(1 for model in result["models"] if model.get("model_id")),
                })
            except Exception as exc:
                outcomes.append({
                    "symbol": symbol, "timeframe": timeframe,
                    "status": "FAILED", "error": str(exc)[:700],
                })
    failed = sum(1 for item in outcomes if item["status"] == "FAILED")
    summary = {
        "last_run": datetime.now(timezone.utc).isoformat(),
        "last_error": f"{failed} training target(s) failed" if failed else None,
        "last_results": outcomes,
    }
    _save_state(**summary)
    if failed:
        try:
            from app.developer_alerts import notify_developer_error

            failed_targets = [
                f"{item.get('symbol')} {item.get('timeframe')}: {item.get('error', 'training failed')}"
                for item in outcomes if item.get("status") == "FAILED"
            ]
            notify_developer_error(
                RuntimeError(f"{failed} training target(s) failed"),
                "Continuous training scheduler",
                context={"failed_targets": " | ".join(failed_targets[:5])},
            )
        except Exception:
            pass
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
