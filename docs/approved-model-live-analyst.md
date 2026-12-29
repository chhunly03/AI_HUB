# Approved-model integration in the live AI Analyst

The `POST /v1/analyst/analyze` endpoint now runs the existing transparent technical/SMC analysis and then applies an approved-model gate before returning its final decision.

## Decision flow

1. Validate OHLCV candles and remove unfinished candles in the existing analyst.
2. Align supplied timeframes to the common completed-candle cutoff.
3. Run the existing indicator, structure and supply/demand analysis.
4. For each supported forecast horizon at or above the selected candle timeframe, call the model registry inference function.
5. Use only explicitly ACTIVE models compatible with the requested symbol, timeframe and horizon. Candidate and retired models are never used.
6. Require the model horizon predictions to agree with one another and with the technical/SMC direction. A missing model, insufficient history, model artifact/feature mismatch, low-confidence WAIT, conflict or directional disagreement returns WAIT.
7. Keep entry/stop/target levels only when the final approved-model direction and existing zone confluence both agree.
8. Record the final decision and model IDs in forecast tracking.

## Response fields

- `decision`: final BULLISH, BEARISH or WAIT.
- `heuristic_decision`: the original indicator/SMC decision before model gating.
- `model_analysis.status`: CONFIRMED, NO_APPROVED_MODEL, INSUFFICIENT_CANDLES, BLOCKED or NO_DIRECTIONAL_CONSENSUS.
- `model_analysis.predictions`: per-horizon model output, confidence estimate, model ID and status.
- `model_analysis.model_ids`: approved model artifacts that contributed to the decision.
- `decision_source`: identifies whether the final direction passed both approved-model and SMC confluence.

Model confidence is not a calibrated probability. A confidence threshold is not a guarantee of correctness. This integration does not submit real orders.

## Local operation

The integration uses the existing `MODEL_REGISTRY_DIR` and model registry files. Keep the model directory mounted to persistent local storage in Docker Compose so approved artifacts remain available across restarts. No Vercel deployment is required.
