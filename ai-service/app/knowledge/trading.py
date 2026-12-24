"""Versioned trading-analysis reference used by the conversational market analyst.

This is an educational knowledge layer, not a trained model or a source of live market facts.
"""
TRADING_KNOWLEDGE_VERSION = "trading-foundations-v1"

TRADING_KNOWLEDGE = {
    "version": TRADING_KNOWLEDGE_VERSION,
    "purpose": "Provide consistent definitions and an evidence-first analysis checklist.",
    "concepts": [
        {"name": "Market structure", "definition": "A sequence of swing highs and lows. Higher highs and higher lows suggest an uptrend; lower highs and lower lows suggest a downtrend; overlapping swings suggest range or uncertainty.", "evidence": "Confirmed swing points from completed candles."},
        {"name": "Support and resistance", "definition": "Areas where price previously reacted, not guaranteed barriers.", "evidence": "Repeated reactions, rejection candles, and later retests."},
        {"name": "Supply and demand", "definition": "Price regions associated with a strong prior move away. A zone is a hypothesis until price revisits and reacts.", "evidence": "Base/consolidation followed by displacement; record whether untouched or retested."},
        {"name": "Order block", "definition": "A price-action convention describing a candle or small base before a strong displacement that breaks structure. It does not prove institutional orders.", "evidence": "Clearly defined origin, displacement, structure break, and retest."},
        {"name": "Fair value gap", "definition": "A three-candle imbalance where the first and third candle ranges do not overlap in the relevant direction.", "evidence": "Use exact candle highs/lows; distinguish open, partially filled, and fully filled gaps."},
        {"name": "Liquidity pools", "definition": "Potential stop concentrations around prior highs/lows, equal highs/lows, and obvious range boundaries. OHLCV alone cannot reveal actual resting orders.", "evidence": "Repeated or prominent swing levels; label as inferred liquidity."},
        {"name": "Liquidity sweep", "definition": "Price trades beyond a prior swing/equal-high-low level and then closes back through or rejects it. A wick alone is not sufficient confirmation.", "evidence": "Level, penetration, close location, and subsequent follow-through."},
        {"name": "BOS", "definition": "Break of Structure: a decisive break beyond a previously confirmed swing in the direction of the established structure.", "evidence": "Use completed-candle close and pre-existing swing; avoid look-ahead."},
        {"name": "CHoCH", "definition": "Change of Character: an early break against the prior swing sequence that may signal a transition, not a guaranteed reversal.", "evidence": "Prior trend, confirmed opposing swing break, and follow-through."},
        {"name": "Premium and discount", "definition": "Upper and lower halves of a clearly selected dealing range, split at its midpoint. Meaning depends on the chosen swing range.", "evidence": "Show range high, range low, midpoint, and timeframe."},
        {"name": "Volatility and momentum", "definition": "ATR estimates recent range volatility; RSI and moving-average relationships describe aspects of momentum/trend, not future certainty.", "evidence": "Calculate from timestamped candles and state the lookback."},
        {"name": "Risk management", "definition": "Define invalidation before entry; size exposure from risk budget and stop distance; account for fees, slippage, funding and gaps.", "evidence": "Show assumptions and do not imply any setup is risk-free."},
    ],
    "analysis_sequence": [
        "Verify symbol, timeframe, source, candle timestamps, completeness and freshness.",
        "Start with the latest completed candles; treat earlier candles as context.",
        "Describe higher-timeframe structure before lower-timeframe setup where data exists.",
        "Mark confirmed swing highs/lows, trend, range and volatility.",
        "Evaluate support/resistance, supply/demand and SMC concepts only when candle evidence supports them.",
        "Compare bullish and bearish scenarios; specify confirmation and invalidation for each.",
        "Use an explicit WAIT when data is missing, stale, conflicting or insufficient.",
        "Separate observed facts, calculated indicators, interpretation and unknowns.",
    ],
    "data_limitations": [
        "OHLCV does not contain the true order book, participant identity, institutional intent, news context or actual stop orders.",
        "Order blocks, liquidity and supply/demand zones are price-action interpretations, not directly observed facts.",
        "Never invent price levels, candles, probabilities, news, indicators or forecast paths.",
        "A model probability is not a calibrated probability of profit unless separately calibrated and validated.",
        "Historical performance is not a guarantee of future results; paper backtests are not live execution.",
    ],
}
