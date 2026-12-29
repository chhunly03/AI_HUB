from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import math
from typing import Any

from app.zones.engine import Candle, analyze_zones

DURATIONS = {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}


def _ema(values: list[float], period: int) -> float:
    alpha = 2 / (period + 1)
    value = values[0]
    for item in values[1:]:
        value = alpha * item + (1 - alpha) * value
    return value


def _rsi(values: list[float], period: int = 14) -> float:
    changes = [values[i] - values[i - 1] for i in range(1, len(values))]
    recent = changes[-period:]
    gains = sum(max(x, 0) for x in recent) / period
    losses = sum(max(-x, 0) for x in recent) / period
    if losses == 0:
        return 100.0 if gains else 50.0
    return 100 - 100 / (1 + gains / losses)


def _atr(candles: list[Candle], period: int = 14) -> float:
    ranges = []
    for i, candle in enumerate(candles):
        previous = candles[i - 1].close if i else candle.close
        ranges.append(max(candle.high - candle.low, abs(candle.high - previous), abs(candle.low - previous)))
    return sum(ranges[-period:]) / period


def _valid(c: Candle) -> bool:
    values = (c.open, c.high, c.low, c.close, c.volume)
    return all(math.isfinite(x) for x in values) and c.low > 0 and c.volume >= 0 and c.high >= max(c.open, c.close) and c.low <= min(c.open, c.close)


def _timeframe_signal(candles: list[Candle]) -> dict[str, Any]:
    closes = [c.close for c in candles]
    fast, slow = _ema(closes[-min(50, len(closes)):], 9), _ema(closes[-min(100, len(closes)):], 21)
    last = candles[-1]
    previous = candles[-2]
    rsi = _rsi(closes)
    average_volume = sum(c.volume for c in candles[-20:]) / 20
    volume_ratio = last.volume / average_volume if average_volume > 0 else None
    trend = "bullish" if fast > slow and last.close > fast else "bearish" if fast < slow and last.close < fast else "neutral"
    momentum = "bullish" if rsi >= 55 else "bearish" if rsi <= 45 else "neutral"
    candle_direction = "bullish" if last.close > last.open else "bearish" if last.close < last.open else "neutral"
    swing_high = max(c.high for c in candles[-21:-1])
    swing_low = min(c.low for c in candles[-21:-1])
    structure = "bullish_bos" if last.close > swing_high else "bearish_bos" if last.close < swing_low else "range"
    return {
        "trend": trend, "momentum": momentum, "rsi_14": round(rsi, 2),
        "ema_9": round(fast, 8), "ema_21": round(slow, 8),
        "atr_14": round(_atr(candles), 8), "volume_ratio": round(volume_ratio, 3) if volume_ratio is not None else None,
        "last_candle": candle_direction, "structure": structure,
        "latest_close": last.close, "latest_candle_time": last.time,
        "previous_close": previous.close,
    }


def analyze_market(
    symbol: str,
    timeframe: str,
    candles_by_timeframe: dict[str, list[Candle]],
    analysis_at: datetime | None = None,
) -> dict[str, Any]:
    """Transparent confluence analysis. Scores are heuristic points, never probabilities."""
    now = analysis_at or datetime.now(timezone.utc)
    if timeframe not in DURATIONS:
        raise ValueError(f"Unsupported timeframe: {timeframe}")
    if timeframe not in candles_by_timeframe:
        raise ValueError(f"Missing selected timeframe {timeframe}.")
    normalized: dict[str, list[Candle]] = {}
    for tf, rows in candles_by_timeframe.items():
        if tf not in DURATIONS:
            raise ValueError(f"Unsupported timeframe: {tf}")
        ordered = sorted(rows, key=lambda x: x.time)
        if len(ordered) < 35:
            raise ValueError(f"{tf} requires at least 35 candles; received {len(ordered)}.")
        if len({x.time for x in ordered}) != len(ordered):
            raise ValueError(f"{tf} contains duplicate candle timestamps.")
        if any(not _valid(x) for x in ordered):
            raise ValueError(f"{tf} contains invalid OHLCV candles.")
        # Only fully closed candles can participate in a live decision.
        closed = [x for x in ordered if x.time + DURATIONS[tf] <= int(now.timestamp())]
        if len(closed) < 35:
            raise ValueError(f"{tf} has fewer than 35 completed candles.")
        normalized[tf] = closed

    # Align every supplied timeframe to the earliest latest-close; prevents future HTF leakage.
    cutoff = min(rows[-1].time + DURATIONS[tf] for tf, rows in normalized.items())
    aligned = {tf: [c for c in rows if c.time + DURATIONS[tf] <= cutoff] for tf, rows in normalized.items()}
    if any(len(rows) < 35 for rows in aligned.values()):
        raise ValueError("Insufficient candles after causal multi-timeframe alignment.")

    signals = {tf: _timeframe_signal(rows) for tf, rows in aligned.items()}
    primary = signals[timeframe]
    votes = {"bullish": 0, "bearish": 0}
    evidence: list[str] = []
    weights = {"trend": 25, "momentum": 15, "structure": 20, "candle": 10, "volume": 10, "timeframe_alignment": 20}
    side_points = {"bullish": 0, "bearish": 0}
    for field, weight in (("trend", weights["trend"]), ("momentum", weights["momentum"])):
        value = primary[field]
        if value in side_points:
            side_points[value] += weight
            evidence.append(f"{timeframe} {field}: {value} (+{weight})")
    structure = primary["structure"]
    if structure == "bullish_bos":
        side_points["bullish"] += weights["structure"]
        evidence.append("Latest completed candle closed above the prior 20-candle swing high.")
    elif structure == "bearish_bos":
        side_points["bearish"] += weights["structure"]
        evidence.append("Latest completed candle closed below the prior 20-candle swing low.")
    candle = primary["last_candle"]
    if candle in side_points:
        side_points[candle] += weights["candle"]
        evidence.append(f"Latest candle body is {candle}.")
    volume_ratio = primary["volume_ratio"]
    if volume_ratio is not None and volume_ratio >= 1.2 and candle in side_points:
        side_points[candle] += weights["volume"]
        evidence.append(f"Volume is {volume_ratio:.2f}x its 20-candle average.")
    confirmations = [v for tf, v in signals.items() if tf != timeframe and tf in ("15m", "1h", "4h", "1d")]
    aligned_sides = [v["trend"] for v in confirmations if v["trend"] in side_points]
    if aligned_sides:
        for side in ("bullish", "bearish"):
            if aligned_sides.count(side) == len(aligned_sides):
                side_points[side] += weights["timeframe_alignment"]
                evidence.append(f"All supplied confirmation timeframes align {side}.")
    # No trade on a tie, weak score, or meaningful opposing timeframe.
    other_sides = [v["trend"] for tf, v in signals.items() if tf != timeframe and v["trend"] in side_points]
    side = max(side_points, key=side_points.get)
    opposing = "bearish" if side == "bullish" else "bullish"
    decision = side.upper() if side_points[side] >= 55 and side_points[side] - side_points[opposing] >= 20 and opposing not in other_sides else "WAIT"

    zones = analyze_zones(aligned[timeframe], symbol.upper(), timeframe)
    zone_kinds = {z["kind"] for z in zones.get("zones", []) if z.get("status") in ("Active", "Tested")}
    zone_confluence = ("demand" in zone_kinds or "bullish_order_block" in zone_kinds) if decision == "BULLISH" else ("supply" in zone_kinds or "bearish_order_block" in zone_kinds) if decision == "BEARISH" else False
    if decision != "WAIT" and not zone_confluence:
        evidence.append("No active directional supply/demand or order-block confluence; entry setup withheld.")
    last = aligned[timeframe][-1]
    atr = primary["atr_14"]
    setup = None
    if decision in ("BULLISH", "BEARISH") and zone_confluence and atr > 0:
        direction = 1 if decision == "BULLISH" else -1
        entry = last.close
        stop = entry - direction * atr * 1.5
        target1 = entry + direction * atr * 1.5
        target2 = entry + direction * atr * 2.5
        setup = {"reference_entry": round(entry, 8), "stop_loss": round(stop, 8),
                 "take_profit_1": round(target1, 8), "take_profit_2": round(target2, 8),
                 "risk_reward_tp1": 1.0, "risk_reward_tp2": round(2.5 / 1.5, 2),
                 "note": "ATR-based research levels from the latest completed close; not an executable order."}
    if decision == "WAIT":
        evidence.append("Confluence threshold, directional agreement, or structure confirmation is insufficient.")
    return {
        "symbol": symbol.upper(), "timeframe": timeframe, "decision": decision,
        "score_points": side_points, "score_disclaimer": "Heuristic confluence points, not calibrated probabilities or win rates.",
        "analysis_at": now.isoformat(), "data_as_of": datetime.fromtimestamp(cutoff, timezone.utc).isoformat(),
        "timeframes": signals, "primary_indicators": primary, "zone_analysis": zones,
        "zone_confluence": zone_confluence, "setup": setup, "evidence": evidence,
        "risk_notice": "Analysis only. No order is placed. Forecasts are uncertain; validate independently and use position sizing.",
    }
