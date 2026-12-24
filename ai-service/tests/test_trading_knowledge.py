from app.knowledge.trading import TRADING_KNOWLEDGE, TRADING_KNOWLEDGE_VERSION


def test_trading_knowledge_has_core_smc_concepts_and_limitations():
    names = {item["name"] for item in TRADING_KNOWLEDGE["concepts"]}
    assert {"Market structure", "Order block", "Fair value gap", "Liquidity sweep", "BOS", "CHoCH"} <= names
    assert any("cannot reveal actual resting orders" in item for item in TRADING_KNOWLEDGE["data_limitations"])
    assert TRADING_KNOWLEDGE["version"] == TRADING_KNOWLEDGE_VERSION


def test_analysis_sequence_requires_data_validation_and_wait_on_insufficient_evidence():
    sequence = " ".join(TRADING_KNOWLEDGE["analysis_sequence"]).lower()
    assert "freshness" in sequence
    assert "wait" in sequence
    assert "invalidation" in sequence
