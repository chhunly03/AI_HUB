from __future__ import annotations

from datetime import datetime, timezone
import math
from typing import Any

from app.analyst.intelligence import analyze_market, DURATIONS
from app.analyst.multi_agent import orchestrate_multi_agent
from app.zones.engine import Candle


AGENT_IDS = ("market", "technical", "smc", "liquidity", "prediction", "risk")


def run_multi_agent_replay(
    candles: list[Candle],
    symbol: str,
    timeframe: str,
    horizon_bars: int = 12,
    step_bars: int = 5,
    min_history: int = 60,
    max_samples: int = 300,
) -> dict[str, Any]:
    """Replay the live specialist logic on historical, completed-candle prefixes.

    Each decision sees only candles through its signal close. Its outcome is
    measured on a later candle. Current approved models are intentionally not
    injected into old timestamps because the registry is not point-in-time
    versioned; doing so would leak future training/approval information.
    """
    if timeframe not in DURATIONS:
        raise ValueError("Unsupported timeframe.")
    if not 1 <= horizon_bars <= 100 or not 1 <= step_bars <= 50:
        raise ValueError("horizon_bars must be 1-100 and step_bars must be 1-50.")
    if not 60 <= min_history <= 500:
        raise ValueError("min_history must be between 60 and 500.")
    rows = sorted(candles, key=lambda item: item.time)
    if len(rows) < min_history + horizon_bars:
        raise ValueError(f"At least {min_history + horizon_bars} candles are required.")
    if len(rows) > 1500:
        raise ValueError("At most 1500 candles are supported.")
    if len({item.time for item in rows}) != len(rows):
        raise ValueError("Duplicate candle timestamps are not allowed.")
    for item in rows:
        values = (item.open, item.high, item.low, item.close, item.volume)
        if (not all(math.isfinite(value) for value in values)
                or min(item.open, item.high, item.low, item.close) <= 0
                or item.volume < 0
                or item.high < max(item.open, item.close, item.low)
                or item.low > min(item.open, item.close, item.high)):
            raise ValueError("Invalid OHLCV candle supplied to historical replay.")

    # The cap bounds CPU work and keeps request latency predictable.
    candidate_indices = list(range(min_history - 1, len(rows) - horizon_bars, step_bars))
    if len(candidate_indices) > max_samples:
        stride = math.ceil(len(candidate_indices) / max_samples)
        candidate_indices = candidate_indices[::stride][:max_samples]

    agent_stats = {
        agent_id: {"name": "", "evaluated": 0, "correct": 0, "bullish": 0,
                   "bearish": 0, "neutral": 0, "forward_return_sum_pct": 0.0}
        for agent_id in AGENT_IDS
    }
    baseline = {"evaluated": 0, "correct": 0, "bullish": 0, "bearish": 0, "not_directionally_scored": 0}
    manager = {"buy": 0, "sell": 0, "wait": 0, "directional_evaluated": 0, "correct": 0}
    samples: list[dict[str, Any]] = []

    for index in candidate_indices:
        prefix = rows[: index + 1]
        signal = prefix[-1]
        outcome = rows[index + horizon_bars]
        analysis_at = datetime.fromtimestamp(signal.time + DURATIONS[timeframe], timezone.utc)
        base = analyze_market(symbol.upper(), timeframe, {timeframe: prefix}, analysis_at)
        heuristic_side = (
            "bullish" if base["decision"] == "BULLISH"
            else "bearish" if base["decision"] == "BEARISH" else "neutral"
        )
        actual_delta = outcome.close - signal.close
        actual_side = "bullish" if actual_delta > 0 else "bearish" if actual_delta < 0 else "neutral"
        forward_return = (outcome.close / signal.close - 1) * 100

        # No current model is allowed to vote on a past timestamp. The model
        # registry needs historical approval snapshots before this can change.
        base["model_analysis"] = {
            "status": "NO_POINT_IN_TIME_MODEL",
            "reason": "Historical approved-model snapshot unavailable; prediction vote is excluded.",
            "predictions": [],
        }
        base["_completed_candles"] = prefix
        orchestrated = orchestrate_multi_agent(base)
        report = orchestrated.get("multi_agent") or {}
        agents = report.get("agents") or []
        by_id = {item.get("id"): item for item in agents}

        if heuristic_side in ("bullish", "bearish") and actual_side in ("bullish", "bearish"):
            baseline["evaluated"] += 1
            baseline["correct"] += int(heuristic_side == actual_side)
            baseline[heuristic_side] += 1
        else:
            baseline["not_directionally_scored"] += 1

        final = str(orchestrated.get("decision", "WAIT")).upper()
        manager["buy" if final in ("BUY", "BULLISH") else "sell" if final in ("SELL", "BEARISH") else "wait"] += 1
        if final in ("BUY", "BULLISH", "SELL", "BEARISH") and actual_side in ("bullish", "bearish"):
            manager["directional_evaluated"] += 1
            manager["correct"] += int((final in ("BUY", "BULLISH")) == (actual_side == "bullish"))

        for agent_id in AGENT_IDS:
            agent = by_id.get(agent_id) or {}
            stats = agent_stats[agent_id]
            stats["name"] = agent.get("name", agent_id.title())
            stance = agent.get("stance", "neutral")
            stats[stance] = stats.get(stance, 0) + 1
            if stance in ("bullish", "bearish") and actual_side in ("bullish", "bearish"):
                stats["evaluated"] += 1
                stats["correct"] += int(stance == actual_side)
                stats["forward_return_sum_pct"] += forward_return if stance == "bullish" else -forward_return

        if len(samples) < 30:
            samples.append({
                "signal_time": signal.time,
                "outcome_time": outcome.time,
                "reference_close": round(signal.close, 8),
                "outcome_close": round(outcome.close, 8),
                "forward_return_pct": round(forward_return, 5),
                "actual_direction": actual_side,
                "heuristic_direction": heuristic_side,
                "manager_decision": final,
                "manager_blockers": (report.get("manager") or {}).get("blockers", [])[:5],
                "agent_stances": {key: by_id.get(key, {}).get("stance", "neutral") for key in AGENT_IDS},
            })

    for stats in agent_stats.values():
        count = stats["evaluated"]
        stats["directional_accuracy_pct"] = round(stats["correct"] / count * 100, 2) if count else None
        stats["average_aligned_forward_return_pct"] = round(stats["forward_return_sum_pct"] / count, 5) if count else None
        stats.pop("forward_return_sum_pct", None)

    return {
        "symbol": symbol.upper(),
        "timeframe": timeframe,
        "horizon_bars": horizon_bars,
        "step_bars": step_bars,
        "candles_used": len(rows),
        "samples": len(candidate_indices),
        "method": "causal_historical_prefix_replay",
        "baseline_heuristic": {
            **baseline,
            "directional_accuracy_pct": round(baseline["correct"] / baseline["evaluated"] * 100, 2) if baseline["evaluated"] else None,
        },
        "manager": {
            **manager,
            "directional_accuracy_pct": round(manager["correct"] / manager["directional_evaluated"] * 100, 2) if manager["directional_evaluated"] else None,
            "directional_coverage_pct": round(manager["directional_evaluated"] / len(candidate_indices) * 100, 2) if candidate_indices else 0,
            "status": "NOT_POINT_IN_TIME_VALIDATED",
            "limitation": "The Prediction Analyst is neutral because historical approved-model snapshots are not versioned. The live Main AI Manager therefore correctly fails closed to WAIT in this replay. Do not interpret manager WAIT frequency as trading performance.",
        },
        "agents": [
            {"id": key, **value}
            for key, value in agent_stats.items()
        ],
        "samples_preview": samples,
        "methodology": {
            "signal_data": "Each analysis receives only the historical candle prefix ending at its signal close.",
            "outcome": f"Direction is compared with the close {horizon_bars} bars after the signal candle.",
            "overlap": f"Signals are sampled every {step_bars} bars; outcomes may overlap when horizon_bars exceeds step_bars.",
            "model_safety": "No currently approved model is retroactively applied to historical dates. Point-in-time model registry snapshots are required before manager PnL can be claimed.",
            "fees_and_slippage": "This version measures specialist directional evidence, not executable portfolio PnL. Fees, spread, slippage, funding and fill assumptions are not applied.",
            "limitations": "Historical directional accuracy is descriptive, not a probability or guarantee. Agent evidence can be correlated because specialists inspect the same candle history.",
        },
    }
