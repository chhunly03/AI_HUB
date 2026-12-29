from __future__ import annotations

from typing import Any

from app.training.engine import HORIZONS, predict_with_active_model

TIMEFRAME_SECONDS = {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}


def apply_approved_model_gate(
    result: dict[str, Any],
    candles_by_timeframe: dict[str, list[Any]],
) -> dict[str, Any]:
    """Require compatible approved-model consensus to confirm the existing SMC analyst.

    Model inference uses only completed candles at the analyst's shared data cutoff.
    Missing models, low-confidence predictions, conflicts, or heuristic disagreement
    fail closed to WAIT. Model confidence is not presented as a calibrated probability.
    """
    timeframe = result["timeframe"]
    duration = TIMEFRAME_SECONDS[timeframe]
    cutoff = int(result["primary_indicators"]["latest_candle_time"]) + duration
    selected = candles_by_timeframe[timeframe]
    completed = [c for c in sorted(selected, key=lambda item: item.time) if c.time + duration <= cutoff]
    raw_candles = [
        {"time": c.time, "open": c.open, "high": c.high, "low": c.low,
         "close": c.close, "volume": c.volume}
        for c in completed
    ]

    predictions: list[dict[str, Any]] = []
    blocked: list[str] = []
    insufficient = len(raw_candles) < 50
    for horizon, horizon_seconds in HORIZONS.items():
        if horizon_seconds < duration:
            continue
        if insufficient:
            predictions.append({
                "status": "INSUFFICIENT_CANDLES", "horizon": horizon,
                "bias": "wait", "reason": "At least 50 completed selected-timeframe candles are required.",
            })
            continue
        prediction = predict_with_active_model(raw_candles, result["symbol"], timeframe, horizon)
        predictions.append(prediction)
        if prediction.get("status") not in ("PREDICTED", "NO_ACTIVE_MODEL"):
            blocked.append(f"{horizon}: {prediction.get('reason', prediction.get('status'))}")

    usable = [p for p in predictions if p.get("status") == "PREDICTED"]
    heuristic_decision = result["decision"]
    model_sides = {p.get("bias") for p in usable}
    model_ids = list(dict.fromkeys(p["model_id"] for p in usable if p.get("model_id")))

    final_decision = "WAIT"
    reason = "No approved compatible model produced a directional prediction."
    if insufficient:
        reason = "At least 50 completed selected-timeframe candles are required for approved-model inference."
    elif blocked:
        reason = "Approved model validation failed: " + "; ".join(blocked)
    elif usable and len(model_sides) == 1 and "wait" not in model_sides:
        model_side = next(iter(model_sides))
        expected = "buy" if heuristic_decision == "BULLISH" else "sell" if heuristic_decision == "BEARISH" else "wait"
        if expected == model_side:
            final_decision = "BULLISH" if model_side == "buy" else "BEARISH"
            reason = "Approved model horizon predictions agree with the existing SMC/technical confluence."
        else:
            reason = "Approved model direction does not agree with the SMC/technical analyst; WAIT."
    elif usable:
        reason = "Approved model horizons conflict or include WAIT; directional consensus is insufficient."

    result["heuristic_decision"] = heuristic_decision
    result["decision"] = final_decision
    result["model_analysis"] = {
        "status": "CONFIRMED" if final_decision != "WAIT" else (
            "INSUFFICIENT_CANDLES" if insufficient else "BLOCKED" if blocked
            else "NO_DIRECTIONAL_CONSENSUS" if usable else "NO_APPROVED_MODEL"
        ),
        "predictions": predictions,
        "model_ids": model_ids,
        "model_count": len(usable),
        "directional_consensus": next(iter(model_sides)) if len(model_sides) == 1 else "conflict",
        "reason": reason,
        "confidence_disclaimer": "Model scores are estimates from historical training, not calibrated probabilities or guarantees.",
    }
    result["decision_source"] = "approved_model_and_smc_confluence" if final_decision != "WAIT" else "risk_gated_wait"
    if final_decision == "WAIT":
        result["setup"] = None
        result["zone_confluence"] = False
        result["evidence"].append("Final decision gated to WAIT: " + reason)
    else:
        result["evidence"].append("Approved model consensus confirms the SMC/technical direction.")
    return result
