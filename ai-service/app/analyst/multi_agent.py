from __future__ import annotations

from typing import Any


DIRECTIONAL = {"BULLISH": "bullish", "BEARISH": "bearish"}


def _stance(value: str | None) -> str:
    return value if value in ("bullish", "bearish") else "neutral"


def _agent(
    agent_id: str,
    name: str,
    role: str,
    stance: str,
    evidence: list[str],
    status: str = "ANALYZED",
) -> dict[str, Any]:
    return {
        "id": agent_id,
        "name": name,
        "role": role,
        "status": status,
        "stance": stance,
        "evidence": evidence[:8],
    }


def orchestrate_multi_agent(base: dict[str, Any]) -> dict[str, Any]:
    """Aggregate independently derived specialist reports over verified candle evidence.

    The specialist agents are deterministic analysis modules, not separate LLM calls.
    LLMs may explain these reports later, but cannot create prices, indicators or votes.
    """
    primary = base.get("primary_indicators") or {}
    timeframes = base.get("timeframes") or {}
    selected_tf = base.get("timeframe", "")
    selected = timeframes.get(selected_tf) or {}
    zones = (base.get("zone_analysis") or {}).get("zones") or []
    model = base.get("model_analysis") or {}
    setup = base.get("setup")
    price = float(primary.get("latest_close") or 0)
    atr = float(primary.get("atr_14") or 0)

    # Market regime: measured from actual ATR and the selected timeframe trend.
    trend = _stance(selected.get("trend"))
    volatility_pct = (atr / price * 100) if price > 0 and atr > 0 else None
    if volatility_pct is None:
        regime = "unknown"
    elif volatility_pct >= 3:
        regime = "high_volatility"
    elif trend == "neutral":
        regime = "range_or_transition"
    else:
        regime = "directional_trend"
    market_stance = trend
    market = _agent(
        "market",
        "Market Analyst",
        "Trend, volatility and market regime",
        market_stance,
        [
            f"Selected timeframe trend: {trend}.",
            f"Market regime: {regime}.",
            f"ATR: {atr:.8g}; ATR/price: {volatility_pct:.3f}%." if volatility_pct is not None else "Volatility unavailable from supplied candles.",
        ],
    )
    market["regime"] = regime
    market["atr_percent"] = round(volatility_pct, 4) if volatility_pct is not None else None

    # Technical analyst combines only computed indicator/structure values.
    momentum = _stance(selected.get("momentum"))
    structure = str(selected.get("structure") or "unknown")
    technical_stance = trend if trend == momentum else "neutral"
    if structure == "bullish_bos" and technical_stance == "bearish":
        technical_stance = "neutral"
    if structure == "bearish_bos" and technical_stance == "bullish":
        technical_stance = "neutral"
    technical = _agent(
        "technical",
        "Technical Analyst",
        "EMA trend, RSI momentum and market structure",
        technical_stance,
        [
            f"Trend: {trend}; momentum: {momentum}.",
            f"RSI(14): {selected.get('rsi_14', 'unavailable')}.",
            f"Structure: {structure}.",
            f"EMA 9/21: {selected.get('ema_9', 'unavailable')} / {selected.get('ema_21', 'unavailable')}.",
        ],
    )

    # SMC analyst summarizes existing zone engine output; it does not invent zones.
    active_zones = [
        z for z in zones
        if z.get("status") in ("Active", "Tested")
    ]
    kinds = {str(z.get("kind", "")).lower() for z in active_zones}
    bullish_kinds = {"demand", "bullish_order_block", "bullish_fvg", "bullish_breaker_block", "bullish_mitigation_block"}
    bearish_kinds = {"supply", "bearish_order_block", "bearish_fvg", "bearish_breaker_block", "bearish_mitigation_block"}
    bullish_smc = bool(kinds & bullish_kinds)
    bearish_smc = bool(kinds & bearish_kinds)
    smc_stance = "bullish" if bullish_smc and not bearish_smc else "bearish" if bearish_smc and not bullish_smc else "neutral"
    smc = _agent(
        "smc",
        "SMC Analyst",
        "Supply/demand, order blocks and fair value gaps",
        smc_stance,
        [
            f"{len(active_zones)} active or tested zone(s) supplied by the zone engine.",
            "Active zone types: " + (", ".join(sorted(kinds)) if kinds else "none") + ".",
            "Mixed bullish and bearish zones are treated as neutral confluence.",
        ],
    )
    smc["active_zone_count"] = len(active_zones)
    smc["zone_types"] = sorted(kinds)

    # Liquidity analyst detects a wick sweep using the prior 20 completed candles.
    candles = base.get("_completed_candles") or []
    liquidity_stance = "neutral"
    liquidity_evidence = ["Liquidity sweep unavailable; no raw completed-candle context was attached."]
    sweep = "unavailable"
    if len(candles) >= 22:
        prior = candles[-21:-1]
        latest = candles[-1]
        prior_high = max(float(c.high) for c in prior)
        prior_low = min(float(c.low) for c in prior)
        swept_high = float(latest.high) > prior_high and float(latest.close) < prior_high
        swept_low = float(latest.low) < prior_low and float(latest.close) > prior_low
        if swept_high and not swept_low:
            sweep = "buy_side_sweep"
            liquidity_stance = "bearish"
        elif swept_low and not swept_high:
            sweep = "sell_side_sweep"
            liquidity_stance = "bullish"
        elif swept_high and swept_low:
            sweep = "two_sided_sweep"
        else:
            sweep = "no_confirmed_sweep"
        liquidity_evidence = [
            f"Liquidity check: {sweep}.",
            f"Prior 20-candle high/low: {prior_high:.8g} / {prior_low:.8g}.",
            "A sweep requires a wick beyond the prior range and a close back inside it.",
        ]
    liquidity = _agent(
        "liquidity",
        "Liquidity Analyst",
        "Buy-side/sell-side pools and confirmed liquidity sweeps",
        liquidity_stance,
        liquidity_evidence,
        "ANALYZED" if sweep != "unavailable" else "LIMITED_DATA",
    )
    liquidity["sweep"] = sweep

    # Prediction analyst can only vote from the approved-model gate.
    predictions = model.get("predictions") or []
    model_sides = {
        "bullish" if p.get("bias") == "buy" else "bearish"
        for p in predictions
        if p.get("status") == "PREDICTED" and p.get("bias") in ("buy", "sell")
    }
    prediction_stance = next(iter(model_sides)) if len(model_sides) == 1 else "neutral"
    prediction_status = str(model.get("status") or "NO_APPROVED_MODEL")
    prediction_evidence = [
        f"Approved-model gate status: {prediction_status}.",
        f"Usable model predictions: {len([p for p in predictions if p.get('status') == 'PREDICTED'])}.",
        str(model.get("reason") or "No model-gate explanation was supplied."),
    ]
    prediction = _agent(
        "prediction",
        "Prediction Analyst",
        "Approved historical model forecasts and directional agreement",
        prediction_stance,
        prediction_evidence,
        "ANALYZED" if prediction_stance != "neutral" else prediction_status,
    )

    # Risk analyst is a veto: no setup or invalid risk/reward means WAIT.
    risk_ok = False
    risk_evidence = ["No qualified entry/stop/target setup was supplied; risk gate blocks a directional decision."]
    reward_risk = None
    if isinstance(setup, dict):
        entry = float(setup.get("reference_entry") or 0)
        stop = float(setup.get("stop_loss") or 0)
        target = float(setup.get("take_profit_2") or 0)
        risk_amount = abs(entry - stop)
        reward_amount = abs(target - entry)
        reward_risk = reward_amount / risk_amount if risk_amount > 0 else None
        expected_side = DIRECTIONAL.get(base.get("decision"))
        correctly_oriented = (
            stop < entry < target if expected_side == "bullish"
            else stop > entry > target if expected_side == "bearish"
            else False
        )
        risk_ok = (
            entry > 0 and stop > 0 and target > 0 and correctly_oriented
            and reward_risk is not None and reward_risk >= 1.5
        )
        risk_evidence = [
            f"Reference entry/stop/TP2: {entry:.8g} / {stop:.8g} / {target:.8g}.",
            f"Calculated reward-to-risk: {reward_risk:.2f}." if reward_risk is not None else "Reward-to-risk unavailable.",
            "Levels are research references from completed candles, not executable orders.",
        ]
    risk = _agent(
        "risk",
        "Risk Analyst",
        "Entry validity, stop distance and reward/risk quality gate",
        "neutral" if not risk_ok else _stance(DIRECTIONAL.get(base.get("decision"))),
        risk_evidence,
        "PASS" if risk_ok else "BLOCKED",
    )
    risk["passed"] = risk_ok
    risk["reward_risk"] = round(reward_risk, 3) if reward_risk is not None else None

    agents = [market, technical, smc, liquidity, prediction, risk]
    directional = DIRECTIONAL.get(base.get("decision"))
    blockers: list[str] = []
    if directional is None:
        blockers.append("The existing approved-model and technical gate did not produce a directional decision.")
    if technical_stance != directional:
        blockers.append("Technical Analyst does not confirm the proposed direction.")
    if smc_stance != directional:
        blockers.append("SMC Analyst does not confirm one unambiguous directional zone.")
    if prediction_stance != directional:
        blockers.append("Prediction Analyst has no approved-model consensus in the proposed direction.")
    if market_stance not in (directional, "neutral"):
        blockers.append("Market regime conflicts with the proposed direction.")
    if liquidity_stance not in ("neutral", directional):
        blockers.append("Liquidity Analyst detected a sweep against the proposed direction.")
    if sweep in ("unavailable", "two_sided_sweep"):
        blockers.append("Liquidity evidence is unavailable or ambiguous.")
    if not risk_ok:
        blockers.append("Risk Analyst blocked the setup.")

    # Fail closed: every required specialist must support the same side.
    final_decision = base.get("decision", "WAIT") if not blockers else "WAIT"
    if final_decision == "WAIT":
        base["setup"] = None
    support_count = sum(1 for agent in agents if agent["stance"] == directional) if directional else 0
    base["multi_agent"] = {
        "version": "1.0.0",
        "mode": "DETERMINISTIC_SPECIALIST_CONFLUENCE",
        "manager": {
            "name": "Main AI Manager",
            "decision": final_decision,
            "proposed_direction": directional or "neutral",
            "supporting_agents": support_count,
            "total_agents": len(agents),
            "agreement_score": round(support_count / len(agents), 3),
            "agreement_score_disclaimer": "Agreement ratio is a count of specialist stances, not a probability or win rate.",
            "blockers": blockers,
            "summary": (
                "All required specialist gates agree; retain the existing approved-model decision."
                if final_decision != "WAIT"
                else "WAIT: one or more required specialist gates are missing, conflicting or blocked."
            ),
        },
        "agents": agents,
        "safety": {
            "analysis_only": True,
            "real_orders_enabled": False,
            "uses_observed_candles_only": True,
            "future_candle_access": False,
            "note": "Specialists calculate from the same completed-candle cutoff. No agent may create a market price or claim a guaranteed outcome.",
        },
    }
    base["decision"] = final_decision
    base["decision_source"] = "multi_agent_consensus" if final_decision != "WAIT" else "multi_agent_risk_gated_wait"
    base["evidence"] = list(base.get("evidence") or []) + [
        "Multi-agent manager: " + base["multi_agent"]["manager"]["summary"]
    ]
    return base
