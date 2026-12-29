from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Literal
import math

Timeframe = Literal["5m", "15m", "1h", "4h", "1d"]


@dataclass
class Candle:
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0


@dataclass
class Zone:
    id: str
    kind: str
    lower: float
    upper: float
    origin_time: int
    status: str
    score: int
    evidence: list[str]
    touches: int = 0
    timeframe: str = "1h"


def _valid(c: Candle) -> bool:
    values = (c.open, c.high, c.low, c.close, c.volume)
    return all(math.isfinite(v) for v in values) and c.volume >= 0 and c.low > 0 and c.high >= max(c.open, c.close) and c.low <= min(c.open, c.close)


def _atr(candles: list[Candle], period: int = 14) -> float:
    ranges = []
    for i, c in enumerate(candles):
        prev = candles[i - 1].close if i else c.close
        ranges.append(max(c.high - c.low, abs(c.high - prev), abs(c.low - prev)))
    return sum(ranges[-period:]) / max(1, len(ranges[-period:]))


def _pivots(candles: list[Candle], left: int = 2, right: int = 2):
    highs, lows = [], []
    for i in range(left, len(candles) - right):
        window = candles[i-left:i+right+1]
        if candles[i].high == max(x.high for x in window):
            highs.append((i, candles[i].high))
        if candles[i].low == min(x.low for x in window):
            lows.append((i, candles[i].low))
    return highs, lows


def _zone_status(candles: list[Candle], start: int, lower: float, upper: float, kind: str) -> tuple[str, int]:
    touches = 0
    invalidated = False
    for c in candles[start + 1:]:
        intersects = c.low <= upper and c.high >= lower
        if intersects:
            touches += 1
        if kind in ("demand", "bullish_order_block", "bullish_fvg", "bullish_breaker_block", "bullish_mitigation_block") and c.close < lower:
            invalidated = True
        if kind in ("supply", "bearish_order_block", "bearish_fvg", "bearish_breaker_block", "bearish_mitigation_block") and c.close > upper:
            invalidated = True
    if invalidated:
        return "Invalidated", touches
    if touches == 0:
        return "Active", 0
    if touches == 1:
        return "Tested", touches
    return "Mitigated", touches


def _score(freshness: int, departure: int, liquidity: int, structure: int, htf: int, reactions: int, volume: int) -> tuple[int, list[str]]:
    parts = {
        "freshness": (freshness, 20), "departure": (departure, 20),
        "liquidity_confluence": (liquidity, 15), "market_structure": (structure, 15),
        "higher_timeframe_alignment": (htf, 15), "historical_reactions": (reactions, 10),
        "volume_confirmation": (volume, 5),
    }
    score = sum(max(0, min(cap, value)) for value, cap in parts.values())
    evidence = [f"{name.replace('_', ' ')}: {value}/{cap}" for name, (value, cap) in parts.items()]
    return score, evidence


def analyze_zones(
    candles: list[Candle],
    symbol: str,
    timeframe: str,
    higher_timeframe_candles: list[Candle] | None = None,
    now: datetime | None = None,
) -> dict:
    now = now or datetime.now(timezone.utc)
    candles = sorted(candles, key=lambda x: x.time)
    htf = sorted(higher_timeframe_candles or [], key=lambda x: x.time)
    input_count = len(candles)
    timestamps = [c.time for c in candles]
    duplicate_count = len(timestamps) - len(set(timestamps))
    invalid_count = sum(1 for candle in candles if not _valid(candle))
    base_diagnostics = {
        "input_candle_count": input_count,
        "valid_candle_count": input_count - invalid_count,
        "invalid_candle_count": invalid_count,
        "duplicate_timestamp_count": duplicate_count,
        "minimum_required_candles": 35,
        "higher_timeframe_candle_count": len(htf),
        "latest_candle_time": candles[-1].time if candles else None,
        "data_age_seconds": max(0, int(now.timestamp()) - candles[-1].time) if candles else None,
    }
    if input_count < 35 or invalid_count or duplicate_count:
        reasons = []
        if input_count < 35:
            reasons.append(f"Only {input_count} candles received; at least 35 are required.")
        if invalid_count:
            reasons.append(f"{invalid_count} candles contain invalid OHLCV values.")
        if duplicate_count:
            reasons.append(f"{duplicate_count} duplicate candle timestamps were received.")
        return {
            "symbol": symbol, "timeframe": timeframe, "status": "WAIT",
            "reason": " ".join(reasons),
            "analysis_at": now.isoformat(), "data_as_of": None,
            "diagnostics": {**base_diagnostics, "zones_detected": 0, "zones_by_type": {}, "active_zones": 0,
                            "invalidated_zones": 0, "scenario_rejections": reasons},
            "zones": [], "scenarios": {"bullish": None, "bearish": None, "neutral": "Insufficient validated market data."},
        }

    atr = _atr(candles)
    last = candles[-1]
    previous = candles[-2]
    highs, lows = _pivots(candles)
    htf_bias = "neutral"
    if len(htf) >= 20:
        htf_ema_fast = sum(c.close for c in htf[-8:]) / 8
        htf_ema_slow = sum(c.close for c in htf[-20:]) / 20
        htf_bias = "bullish" if htf_ema_fast > htf_ema_slow else "bearish" if htf_ema_fast < htf_ema_slow else "neutral"

    zones: list[Zone] = []
    pivot_highs = highs[-12:]
    pivot_lows = lows[-12:]
    avg_volume = sum(c.volume for c in candles[-20:]) / 20

    def add_zone(kind: str, index: int, lower: float, upper: float, departure: float, liquidity: int = 0, structure: int = 0, htf_points: int = 0):
        if upper <= lower:
            return
        status, touches = _zone_status(candles, index, lower, upper, kind)
        freshness = 20 if touches == 0 else 12 if touches == 1 else 4
        departure_points = 20 if departure >= atr * 2 else 14 if departure >= atr else 7
        reaction_points = min(10, touches * 3)
        volume_points = 5 if candles[index].volume > avg_volume * 1.25 and avg_volume > 0 else 0
        score, evidence = _score(freshness, departure_points, liquidity, structure, htf_points, reaction_points, volume_points)
        zones.append(Zone(
            id=f"{kind}-{candles[index].time}-{round(lower, 8)}", kind=kind,
            lower=round(lower, 8), upper=round(upper, 8), origin_time=candles[index].time,
            status=status, score=score, evidence=evidence, touches=touches, timeframe=timeframe
        ))

    # Supply/demand from confirmed swing pivots; only closed candles are used.
    for idx, price in pivot_highs:
        origin = candles[idx]
        departure = max(0.0, price - min(c.low for c in candles[idx+1:min(len(candles), idx+6)])) if idx + 1 < len(candles) else 0
        add_zone("supply", idx, min(origin.open, origin.close), origin.high, departure, 10 if any(abs(price-p) <= atr*.25 for _,p in pivot_highs[:-1]) else 0, 10 if last.close < price else 0, 10 if htf_bias == "bearish" else 0)
    for idx, price in pivot_lows:
        origin = candles[idx]
        departure = max(0.0, max(c.high for c in candles[idx+1:min(len(candles), idx+6)]) - price) if idx + 1 < len(candles) else 0
        add_zone("demand", idx, origin.low, max(origin.open, origin.close), departure, 10 if any(abs(price-p) <= atr*.25 for _,p in pivot_lows[:-1]) else 0, 10 if last.close > price else 0, 10 if htf_bias == "bullish" else 0)

    # Three-candle fair value gaps.
    for i in range(2, len(candles)):
        a, c = candles[i-2], candles[i]
        if c.low > a.high:
            add_zone("bullish_fvg", i-1, a.high, c.low, c.low-a.high, 5, 5 if last.close > c.low else 0, 5 if htf_bias == "bullish" else 0)
        if c.high < a.low:
            add_zone("bearish_fvg", i-1, c.high, a.low, a.low-c.high, 5, 5 if last.close < c.high else 0, 5 if htf_bias == "bearish" else 0)

    # Order blocks: last opposing candle before a displacement candle.
    for i in range(2, len(candles)):
        base, impulse = candles[i-1], candles[i]
        if impulse.close - impulse.open >= atr * 1.2 and base.close < base.open:
            add_zone("bullish_order_block", i-1, base.low, base.open, impulse.close-impulse.open, 5, 10, 10 if htf_bias == "bullish" else 0)
        if impulse.open - impulse.close >= atr * 1.2 and base.close > base.open:
            add_zone("bearish_order_block", i-1, base.open, base.high, impulse.open-impulse.close, 5, 10, 10 if htf_bias == "bearish" else 0)

    # Derive transition blocks only from a confirmed close and a later retest.
    original_order_blocks = [z for z in zones if z.kind in ("bullish_order_block", "bearish_order_block")]
    for block in original_order_blocks:
        origin_index = next((i for i, candle in enumerate(candles) if candle.time == block.origin_time), None)
        if origin_index is None:
            continue
        bullish_source = block.kind == "bullish_order_block"
        if bullish_source:
            broken = next((i for i in range(origin_index + 2, len(candles)) if candles[i].close < block.lower), None)
            if broken is not None:
                retest = next((i for i in range(broken + 1, len(candles)) if candles[i].low <= block.upper and candles[i].high >= block.lower and candles[i].close < block.lower), None)
                kind = "bearish_breaker_block"
                evidence = "confirmed: bullish order block closed below, then retested and rejected"
            else:
                retest = next((i for i in range(origin_index + 2, len(candles)) if candles[i].low <= block.upper and candles[i].high >= block.lower and candles[i].close > block.upper), None)
                kind = "bullish_mitigation_block"
                evidence = "confirmed: bullish order block retested and closed back above the zone"
        else:
            broken = next((i for i in range(origin_index + 2, len(candles)) if candles[i].close > block.upper), None)
            if broken is not None:
                retest = next((i for i in range(broken + 1, len(candles)) if candles[i].low <= block.upper and candles[i].high >= block.lower and candles[i].close > block.upper), None)
                kind = "bullish_breaker_block"
                evidence = "confirmed: bearish order block closed above, then retested and reclaimed"
            else:
                retest = next((i for i in range(origin_index + 2, len(candles)) if candles[i].low <= block.upper and candles[i].high >= block.lower and candles[i].close < block.lower), None)
                kind = "bearish_mitigation_block"
                evidence = "confirmed: bearish order block retested and closed back below the zone"
        if retest is not None:
            candle = candles[retest]
            before = len(zones)
            add_zone(kind, retest, block.lower, block.upper, abs(candle.close - candle.open), 5, 10, 10 if htf_bias == ("bullish" if kind.startswith("bullish") else "bearish") else 0)
            if len(zones) > before:
                zones[-1].evidence.append(evidence)
    # BOS / CHoCH from the latest confirmed swing levels.
    last_swing_high = pivot_highs[-1][1] if pivot_highs else None
    last_swing_low = pivot_lows[-1][1] if pivot_lows else None
    bos = "bullish" if last_swing_high and last.close > last_swing_high else "bearish" if last_swing_low and last.close < last_swing_low else None
    prior_bias = "bullish" if len(candles) > 20 and candles[-1].close > sum(x.close for x in candles[-20:-1]) / 19 else "bearish"
    choch = bos if bos and bos != prior_bias else None

    # Liquidity pools use clustered confirmed swing points; sweeps require a wick through and close back.
    liquidity_levels = []
    for label, pivots in (("buy_side", pivot_highs), ("sell_side", pivot_lows)):
        for _, level in pivots:
            if sum(1 for _, other in pivots if abs(other-level) <= atr*.2) >= 2 and not any(abs(x["price"]-level) <= atr*.2 for x in liquidity_levels):
                liquidity_levels.append({"side": label, "price": round(level, 8)})
    liquidity_sweeps = []
    for item in liquidity_levels:
        if item["side"] == "buy_side" and last.high > item["price"] and last.close < item["price"]:
            liquidity_sweeps.append({"side": item["side"], "level": item["price"], "detected_at": last.time})
        if item["side"] == "sell_side" and last.low < item["price"] and last.close > item["price"]:
            liquidity_sweeps.append({"side": item["side"], "level": item["price"], "detected_at": last.time})

    # Premium/discount uses the latest confirmed dealing range.
    range_high = max((p for _, p in pivot_highs[-4:]), default=max(c.high for c in candles[-30:]))
    range_low = min((p for _, p in pivot_lows[-4:]), default=min(c.low for c in candles[-30:]))
    midpoint = (range_high + range_low) / 2
    nearest_demand = sorted((z for z in zones if z.kind in ("demand", "bullish_order_block", "bullish_fvg") and z.status != "Invalidated" and z.upper < last.close), key=lambda z: last.close-z.upper)
    nearest_supply = sorted((z for z in zones if z.kind in ("supply", "bearish_order_block", "bearish_fvg") and z.status != "Invalidated" and z.lower > last.close), key=lambda z: z.lower-last.close)
    demand = nearest_demand[0] if nearest_demand else None
    supply = nearest_supply[0] if nearest_supply else None

    bullish_valid = demand is not None and (htf_bias in ("bullish", "neutral")) and (bos == "bullish" or choch == "bullish" or last.close > midpoint)
    bearish_valid = supply is not None and (htf_bias in ("bearish", "neutral")) and (bos == "bearish" or choch == "bearish" or last.close < midpoint)

    def scenario(side: str, zone: Zone | None, opposing: Zone | None):
        if not zone:
            return None
        entry_low, entry_high = zone.lower, zone.upper
        entry = (entry_low + entry_high) / 2
        stop = zone.lower - atr*.35 if side == "bullish" else zone.upper + atr*.35
        targets = []
        if opposing:
            targets.append(opposing.lower if side == "bullish" else opposing.upper)
        targets.extend([last.close + (atr*x if side == "bullish" else -atr*x) for x in (2, 3, 4)])
        targets = sorted(set(round(x, 8) for x in targets if (x > entry if side == "bullish" else x < entry)), reverse=side == "bearish")[:3]
        risk = abs(entry-stop)
        reward = abs(targets[0]-entry) if targets else 0
        rr = round(reward/risk, 2) if risk else None
        return {
            "bias": side, "entry_zone": {"lower": round(entry_low, 8), "upper": round(entry_high, 8)},
            "stop_loss": round(stop, 8), "take_profits": targets, "risk_reward": rr,
            "invalidation": f"A confirmed candle close {'below' if side == 'bullish' else 'above'} {round(stop, 8)} invalidates this scenario.",
            "basis": [f"Zone score {zone.score}/100 (heuristic, not probability)", f"Zone status: {zone.status}", f"Higher timeframe bias: {htf_bias}", f"Market structure: {bos or 'no confirmed break'}"],
        }

    bull = scenario("bullish", demand, supply) if bullish_valid else None
    bear = scenario("bearish", supply, demand) if bearish_valid else None
    # Previous completed UTC day/week levels are emitted only when history contains them.
    day_groups: dict[str, list[Candle]] = {}
    week_groups: dict[str, list[Candle]] = {}
    for candle in candles:
        stamp = datetime.fromtimestamp(candle.time, timezone.utc)
        day_key = stamp.strftime("%Y-%m-%d")
        iso = stamp.isocalendar()
        week_key = f"{iso.year}-W{iso.week:02d}"
        day_groups.setdefault(day_key, []).append(candle)
        week_groups.setdefault(week_key, []).append(candle)
    day_keys = sorted(day_groups)
    week_keys = sorted(week_groups)
    previous_day = None
    previous_week = None
    if len(day_keys) >= 2:
        prior = day_groups[day_keys[-2]]
        previous_day = {"high": max(c.high for c in prior), "low": min(c.low for c in prior), "date_utc": day_keys[-2]}
    if len(week_keys) >= 2:
        prior = week_groups[week_keys[-2]]
        previous_week = {"high": max(c.high for c in prior), "low": min(c.low for c in prior), "week_utc": week_keys[-2]}
    ranked_zones = sorted(zones, key=lambda z: (z.score, z.origin_time), reverse=True)
    transition_zones = [z for z in ranked_zones if z.kind in (
        "bullish_breaker_block", "bearish_breaker_block",
        "bullish_mitigation_block", "bearish_mitigation_block",
    )]
    # Keep transition blocks visible even when many legacy zones rank higher.
    selected_zones = transition_zones + [z for z in ranked_zones if z not in transition_zones][:max(0, 80 - len(transition_zones))]
    zones_out = [asdict(z) for z in selected_zones]
    breaker_blocks = [item for item in zones_out if item["kind"] in ("bullish_breaker_block", "bearish_breaker_block")]
    mitigation_blocks = [item for item in zones_out if item["kind"] in ("bullish_mitigation_block", "bearish_mitigation_block")]
    zone_counts: dict[str, int] = {}
    for zone in zones_out:
        zone_counts[zone["kind"]] = zone_counts.get(zone["kind"], 0) + 1
    scenario_rejections = []
    if not demand:
        scenario_rejections.append("No valid demand zone is below the current price.")
    if not supply:
        scenario_rejections.append("No valid supply zone is above the current price.")
    if demand and not bullish_valid:
        scenario_rejections.append("Demand exists, but bullish structure or higher-timeframe confirmation is missing.")
    if supply and not bearish_valid:
        scenario_rejections.append("Supply exists, but bearish structure or higher-timeframe confirmation is missing.")
    diagnostics = {
        **base_diagnostics,
        "zones_detected": len(zones_out),
        "zones_by_type": zone_counts,
        "active_zones": sum(1 for zone in zones_out if zone["status"] in ("Active", "Tested")),
        "invalidated_zones": sum(1 for zone in zones_out if zone["status"] == "Invalidated"),
        "higher_timeframe_bias": htf_bias,
        "bullish_setup_eligible": bullish_valid,
        "bearish_setup_eligible": bearish_valid,
        "scenario_rejections": scenario_rejections,
    }
    return {
        "symbol": symbol, "timeframe": timeframe, "status": "READY" if bull or bear else "WAIT",
        "reason": None if bull or bear else (" ".join(scenario_rejections) or "No setup met the minimum zone, structure and higher-timeframe conditions."),
        "diagnostics": diagnostics,
        "analysis_at": now.isoformat(), "data_as_of": datetime.fromtimestamp(last.time, timezone.utc).isoformat(),
        "current_price": last.close, "atr": round(atr, 8), "higher_timeframe_bias": htf_bias,
        "market_structure": {"bos": bos, "choch": choch, "last_swing_high": last_swing_high, "last_swing_low": last_swing_low},
        "dealing_range": {"high": range_high, "low": range_low, "equilibrium": midpoint, "position": "premium" if last.close > midpoint else "discount"},
        "previous_day": previous_day, "previous_week": previous_week,
        "support_levels": [round(price, 8) for _, price in pivot_lows[-8:]],
        "resistance_levels": [round(price, 8) for _, price in pivot_highs[-8:]],
        "liquidity_levels": liquidity_levels, "liquidity_sweeps": liquidity_sweeps,
        "zones": zones_out,
        "breaker_blocks": breaker_blocks,
        "mitigation_blocks": mitigation_blocks,
        "expected_demand_zone": asdict(demand) if demand else None,
        "expected_supply_zone": asdict(supply) if supply else None,
        "scenarios": {"bullish": bull, "bearish": bear, "neutral": "Wait for price to reach a valid zone and confirm structure." if not (bull or bear) else None},
        "score_disclaimer": "Zone scores are transparent heuristic confluence scores, not probabilities or guaranteed outcomes.",
        "execution": "Analysis only. No orders are placed or transmitted to brokers.",
    }
