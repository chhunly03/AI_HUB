from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import json
import math
import os
import uuid

import joblib
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier, RandomForestClassifier, VotingClassifier
from sklearn.metrics import accuracy_score, balanced_accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support

CLASSES = [-1, 0, 1]
TIMEFRAME_SECONDS = {"1m":60,"3m":180,"5m":300,"15m":900,"30m":1800,"1h":3600,"2h":7200,"4h":14400,"6h":21600,"8h":28800,"12h":43200,"1d":86400}
HORIZONS = {"15m":900,"1h":3600,"4h":14400,"24h":86400}
FEATURE_VERSION = "ohlcv-regime-v2"


def _registry_dir() -> Path:
    path = Path(os.getenv("MODEL_REGISTRY_DIR", "models"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def _features(bars: list[dict[str, float]], i: int) -> list[float]:
    """Causal OHLCV features; every value uses candles at or before index i."""
    window = bars[max(0, i-49):i+1]
    closes = np.asarray([b["close"] for b in window], dtype=float)
    highs = np.asarray([b["high"] for b in window], dtype=float)
    lows = np.asarray([b["low"] for b in window], dtype=float)
    opens = np.asarray([b["open"] for b in window], dtype=float)
    volumes = np.asarray([b["volume"] for b in window], dtype=float)
    last = bars[i]
    price = max(last["close"], 1e-12)

    def ret(n: int) -> float:
        return math.log(price / bars[i-n]["close"]) if i >= n else 0.0

    returns = np.diff(np.log(closes)) if len(closes) > 1 else np.asarray([0.0])
    volatility_10 = float(np.std(returns[-10:])) if len(returns) else 0.0
    volatility_20 = float(np.std(returns[-20:])) if len(returns) else 0.0
    ema_fast = float(np.mean(closes[-8:]))
    ema_mid = float(np.mean(closes[-21:]))
    ema_slow = float(np.mean(closes[-34:]))
    deltas = np.diff(closes[-15:])
    gains = float(np.maximum(deltas, 0).mean()) if len(deltas) else 0.0
    losses = float(np.maximum(-deltas, 0).mean()) if len(deltas) else 0.0
    rsi = 50.0 if gains + losses == 0 else 100.0 - 100.0/(1.0 + gains/max(losses, 1e-12))

    previous_close = np.r_[closes[0], closes[:-1]]
    true_ranges = np.maximum(highs-lows, np.maximum(np.abs(highs-previous_close), np.abs(lows-previous_close)))
    atr = float(np.mean(true_ranges[-14:])) if len(true_ranges) else 0.0
    atr_pct = atr / price
    trend_strength = (ema_fast-ema_slow) / max(atr, price*1e-8)
    regime = 1.0 if trend_strength > 0.8 else (-1.0 if trend_strength < -0.8 else 0.0)

    vol_std = float(np.std(volumes[-20:])) if len(volumes) > 1 else 0.0
    vol_z = (last["volume"] - float(np.mean(volumes[-20:]))) / vol_std if vol_std > 1e-12 else 0.0
    candle_range = max(last["high"] - last["low"], price*1e-10)
    body = (last["close"]-last["open"])/candle_range
    upper_wick = (last["high"]-max(last["open"],last["close"]))/candle_range
    lower_wick = (min(last["open"],last["close"])-last["low"])/candle_range
    bb_mean = float(np.mean(closes[-20:]))
    bb_std = float(np.std(closes[-20:]))
    bollinger_z = (price-bb_mean)/max(2.0*bb_std, price*1e-8)
    macd_proxy = (ema_fast-ema_mid)/price
    volume_momentum = (float(np.mean(volumes[-5:]))-float(np.mean(volumes[-20:]))) / max(float(np.mean(volumes[-20:])), 1e-12)

    values = [
        ret(1), ret(3), ret(6), ret(12), ret(24),
        volatility_10, volatility_20, atr_pct,
        (ema_fast-ema_mid)/price, (ema_mid-ema_slow)/price, trend_strength,
        (rsi-50.0)/50.0, macd_proxy, bollinger_z,
        max(-5.0,min(5.0,vol_z)), volume_momentum,
        body, upper_wick, lower_wick, regime,
    ]
    return [float(np.nan_to_num(v, nan=0.0, posinf=0.0, neginf=0.0)) for v in values]


def _validate(candles: list[dict[str, Any]]) -> list[dict[str, float]]:
    if len(candles) < 500:
        raise ValueError("At least 500 historical candles are required for training.")
    bars = sorted(({"time":int(c["time"]),"open":float(c["open"]),"high":float(c["high"]),
                    "low":float(c["low"]),"close":float(c["close"]),"volume":float(c.get("volume",0) or 0)}
                   for c in candles), key=lambda x:x["time"])
    if len({b["time"] for b in bars}) != len(bars):
        raise ValueError("Historical candles contain duplicate timestamps.")
    for b in bars:
        vals = [b[k] for k in ("open","high","low","close","volume")]
        if not all(math.isfinite(v) for v in vals) or min(vals[:4]) <= 0 or b["volume"] < 0 or b["high"] < max(b["open"],b["close"],b["low"]) or b["low"] > min(b["open"],b["close"],b["high"]):
            raise ValueError("Historical candles contain invalid OHLCV values.")
    return bars


def _make_ensemble(seed: int):
    forest = RandomForestClassifier(n_estimators=220, max_depth=8, min_samples_leaf=8,
                                    class_weight="balanced_subsample", random_state=seed, n_jobs=-1)
    extra = ExtraTreesClassifier(n_estimators=180, max_depth=8, min_samples_leaf=8,
                                 class_weight="balanced", random_state=seed+1, n_jobs=-1)
    boost = HistGradientBoostingClassifier(max_iter=160, learning_rate=0.045, max_leaf_nodes=15,
                                           l2_regularization=2.5, random_state=seed)
    return VotingClassifier(estimators=[("forest",forest),("extra",extra),("boost",boost)],
                            voting="soft", weights=[1,1,1])


def _backtest(
    predicted: np.ndarray,
    actual_returns: np.ndarray,
    fee_bps: float = 10.0,
    slippage_bps: float = 5.0,
) -> dict:
    positions = predicted.astype(float)
    gross = positions * actual_returns
    round_trip_cost_bps = 2.0 * (fee_bps + slippage_bps)
    costs = (positions != 0).astype(float) * (round_trip_cost_bps / 10000.0)
    net = gross - costs
    equity = np.cumprod(1.0 + np.clip(net, -0.99, None))
    peaks = np.maximum.accumulate(np.r_[1.0,equity])[1:]
    drawdown = equity / np.maximum(peaks,1e-12) - 1.0
    active = positions != 0
    trades = int(active.sum())
    return {"trades":trades,"win_rate":float(np.mean(net[active] > 0)) if trades else None,
            "total_return_pct":float((equity[-1]-1.0)*100) if len(equity) else 0.0,
            "max_drawdown_pct":float(abs(np.min(drawdown))*100) if len(drawdown) else 0.0,
            "fee_bps_per_side":fee_bps,"slippage_bps_per_side":slippage_bps,"round_trip_cost_bps":round_trip_cost_bps,
            "note":"Chronological holdout simulation; overlapping forecast-horizon positions with two-sided fee and slippage estimates. Excludes funding, spread variation, market impact, latency and partial fills. Not live performance."}


def _approval_reasons(metrics: dict[str, Any], backtest: dict[str, Any]) -> list[str]:
    reasons = []
    balanced_baseline = float(metrics.get("balanced_accuracy_baseline", 1.0/3.0))
    if float(metrics.get("balanced_accuracy", 0.0)) <= max(0.38, balanced_baseline):
        reasons.append("balanced accuracy did not exceed the minimum baseline")
    if float(metrics.get("macro_f1", 0.0)) < 0.35:
        reasons.append("macro F1 is below 0.35")
    if int(backtest.get("trades", 0)) < 30:
        reasons.append("fewer than 30 holdout trades")
    if float(backtest.get("total_return_pct", -1.0)) <= 0.0:
        reasons.append("holdout backtest return is not positive after estimated costs")
    if float(backtest.get("max_drawdown_pct", 100.0)) > 25.0:
        reasons.append("holdout maximum drawdown exceeds 25%")
    return reasons


def generate_feature_trending_graph(raw_candles: list[dict[str, Any]], symbol: str, output_path: str | Path = "models/feature_trending.png") -> str:
    """Analyze global/market data, compute trending features, draw a line graph, save to disk, and return path."""
    bars = _validate(raw_candles)
    out_path = Path(output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    times = [datetime.fromtimestamp(b["time"], tz=timezone.utc) for b in bars]
    closes = np.asarray([b["close"] for b in bars], dtype=float)
    
    # Compute trend/feature indicators across the entire series for visualization
    trend_strengths = []
    volatility_indices = []
    for i in range(len(bars)):
        feats = _features(bars, i)
        trend_strengths.append(feats[10]) # trend_strength index
        volatility_indices.append(feats[5]) # volatility_10 index

    fig, (ax1, ax2, ax3) = plt.subplots(3, 1, figsize=(12, 10), sharex=True)
    symbol_str = symbol.strip().upper()

    # Plot 1: Price and Trend Strength
    ax1.plot(times, closes, label="Close Price", color="#1f77b4", linewidth=1.5)
    ax1.set_title(f"Global Market Analysis & Feature Trending: {symbol_str}")
    ax1.set_ylabel("Price")
    ax1.grid(True, linestyle="--", alpha=0.5)
    ax1.legend(loc="upper left")

    # Plot 2: Computed Feature - Trend Strength Index
    ax2.plot(times, trend_strengths, label="Trend Strength Feature", color="#ff7f0e", linewidth=1.2)
    ax2.axhline(0.8, color="green", linestyle=":", label="Bullish Threshold (+0.8)")
    ax2.axhline(-0.8, color="red", linestyle=":", label="Bearish Threshold (-0.8)")
    ax2.set_ylabel("Trend Strength")
    ax2.grid(True, linestyle="--", alpha=0.5)
    ax2.legend(loc="upper left")

    # Plot 3: Computed Feature - Volatility Index
    ax3.plot(times, volatility_indices, label="Volatility (10-period)", color="#2ca02c", linewidth=1.2)
    ax3.set_ylabel("Volatility")
    ax3.set_xlabel("Timestamp (UTC)")
    ax3.grid(True, linestyle="--", alpha=0.5)
    ax3.legend(loc="upper left")

    plt.tight_layout()
    plt.savefig(out_path, dpi=300)
    plt.close(fig)
    return str(out_path.resolve())


def train_crypto_ensemble(raw_candles: list[dict[str, Any]], symbol: str, timeframe: str) -> dict:
    if timeframe not in TIMEFRAME_SECONDS:
        raise ValueError("Unsupported training timeframe.")
    symbol = symbol.strip().upper()
    if not symbol or len(symbol) > 30 or not symbol.replace("-","").isalnum():
        raise ValueError("Invalid crypto symbol.")
    bars = _validate(raw_candles)
    
    # Automatically generate and update feature trending graph on training run
    try:
        generate_feature_trending_graph(bars, symbol)
    except Exception:
        pass

    seconds = TIMEFRAME_SECONDS[timeframe]
    feature_start = 50
    results = []
    threshold_means = []
    for horizon, horizon_seconds in HORIZONS.items():
        if horizon_seconds < seconds:
            results.append({"horizon":horizon,"status":"UNSUPPORTED_RESOLUTION"})
            continue
        steps = max(1, round(horizon_seconds / seconds))
        if steps >= len(bars) - 200:
            results.append({"horizon":horizon,"status":"INSUFFICIENT_HISTORY","required_candles":steps+200})
            continue
        indices = list(range(feature_start, len(bars)-steps))
        x = np.asarray([_features(bars,i) for i in indices], dtype=np.float64)
        forward_returns = np.asarray([math.log(bars[i+steps]["close"]/bars[i]["close"]) for i in indices])
        adaptive_thresholds = []
        for i in indices:
            start = max(1, i - 49)
            historical_returns = np.asarray([
                math.log(bars[j]["close"] / bars[j-1]["close"])
                for j in range(start, i + 1)
            ], dtype=float)
            realized_vol = float(np.std(historical_returns)) if len(historical_returns) else 0.0
            threshold_i = max(0.0005, 0.5 * realized_vol * math.sqrt(steps))
            adaptive_thresholds.append(min(threshold_i, 0.02))
        adaptive_thresholds = np.asarray(adaptive_thresholds, dtype=float)
        threshold_means.append(float(np.mean(adaptive_thresholds)))
        y = np.where(forward_returns > adaptive_thresholds, 1,
                     np.where(forward_returns < -adaptive_thresholds, -1, 0)).astype(int)
        split = int(len(indices)*0.8)
        train_end = max(0, split-steps)
        x_train, y_train = x[:train_end], y[:train_end]
        x_test, y_test = x[split:], y[split:]
        test_returns = forward_returns[split:]
        if len(x_train) < 150 or len(x_test) < 50 or len(np.unique(y_train)) < 2:
            results.append({"horizon":horizon,"status":"INSUFFICIENT_HISTORY","training_samples":len(x_train),"test_samples":len(x_test)})
            continue
        model = _make_ensemble(42)
        model.fit(x_train,y_train)
        pred = model.predict(x_test).astype(int)
        accuracy = float(accuracy_score(y_test,pred))
        balanced = float(balanced_accuracy_score(y_test,pred))
        macro_f1 = float(f1_score(y_test,pred,labels=CLASSES,average="macro",zero_division=0))
        precision,recall,_,_ = precision_recall_fscore_support(y_test,pred,labels=CLASSES,average="macro",zero_division=0)
        probabilities = model.predict_proba(x_test)
        class_index = {int(label): index for index, label in enumerate(model.classes_)}
        aligned_probabilities = np.zeros((len(y_test), len(CLASSES)), dtype=float)
        class_position = {label: index for index, label in enumerate(CLASSES)}
        for label, source_index in class_index.items():
            aligned_probabilities[:, class_position[label]] = probabilities[:, source_index]
        one_hot = np.zeros((len(y_test), len(CLASSES)), dtype=float)
        for row_index, label in enumerate(y_test):
            one_hot[row_index, class_position[int(label)]] = 1.0
        multiclass_brier = float(np.mean(np.sum((aligned_probabilities - one_hot) ** 2, axis=1)))
        class_counts = [int(np.sum(y_test == label)) for label in CLASSES]
        majority_baseline = float(max(class_counts)/len(y_test))
        balanced_baseline = float(1.0/len(np.unique(y_test)))
        matrix = confusion_matrix(y_test,pred,labels=CLASSES).tolist()
        backtest = _backtest(pred,test_returns)
        model_id = str(uuid.uuid4())
        model_path = _registry_dir() / f"{model_id}.joblib"
        joblib.dump({"model":model,"features":FEATURE_VERSION,"feature_count":len(x[0]),
                     "classes":CLASSES,"symbol":symbol,"timeframe":timeframe,"horizon":horizon},model_path)
        metrics = {"accuracy":accuracy,"balanced_accuracy":balanced,"macro_f1":macro_f1,
                   "macro_precision":float(precision),"macro_recall":float(recall),
                   "multiclass_brier_score":multiclass_brier,
                   "majority_class_baseline":majority_baseline,
                   "balanced_accuracy_baseline":balanced_baseline,
                   "confusion_matrix_labels":["bearish","neutral","bullish"],"confusion_matrix":matrix}
        approval_reasons = _approval_reasons(metrics, backtest)
        status = "CANDIDATE"
        results.append({"horizon":horizon,"status":status,"model_id":model_id,
            "training_samples":len(x_train),"test_samples":len(x_test),
            "metrics":metrics,"backtest":backtest,
            "approval_eligible":not approval_reasons,"approval_reasons":approval_reasons})
        registry_path = _registry_dir() / "registry.json"
        registry = json.loads(registry_path.read_text()) if registry_path.exists() else {"models":[]}
        registry["models"].append({"model_id":model_id,"symbol":symbol,"timeframe":timeframe,"horizon":horizon,
            "created_at":datetime.now(timezone.utc).isoformat(),"status":status,"model_file":model_path.name,
            "metrics":{k:metrics[k] for k in ("accuracy","balanced_accuracy","macro_f1","multiclass_brier_score","majority_class_baseline","balanced_accuracy_baseline")},
            "backtest":backtest,"approval_eligible":not approval_reasons,"approval_reasons":approval_reasons,
            "feature_version":FEATURE_VERSION})
        registry_path.write_text(json.dumps(registry,indent=2))
    return {"status":"COMPLETED","symbol":symbol,"timeframe":timeframe,"candles_used":len(bars),
            "data_start":bars[0]["time"],"data_end":bars[-1]["time"],
            "split":"chronological 80/20 with forward-label purge","labeling":"causal volatility-adaptive forward-return classes", "average_label_threshold_return_pct": round(float(np.mean(threshold_means))*100, 5) if threshold_means else None,
            "feature_version":FEATURE_VERSION,"feature_count":20,
            "models":results,"note":"Candidates are not active until explicitly approved. Historical holdout results do not guarantee future performance."}


def list_models() -> dict:
    path = _registry_dir() / "registry.json"
    registry = json.loads(path.read_text()) if path.exists() else {"models":[]}
    for model in registry.get("models", []):
        reasons = _approval_reasons(model.get("metrics", {}), model.get("backtest", {}))
        model["approval_eligible"] = not reasons
        model["approval_reasons"] = reasons
    return registry


def predict_with_active_model(
    raw_candles: list[dict[str, Any]], symbol: str, timeframe: str, horizon: str
) -> dict:
    if horizon not in HORIZONS:
        raise ValueError("Unsupported prediction horizon.")
    symbol = symbol.strip().upper()
    if len(raw_candles) < 50:
        raise ValueError("At least 50 verified candles are required for inference.")
    bars = sorted(({"time":int(item["time"]),"open":float(item["open"]),"high":float(item["high"]),
                    "low":float(item["low"]),"close":float(item["close"]),"volume":float(item.get("volume",0) or 0)}
                   for item in raw_candles), key=lambda item:item["time"])
    if len({item["time"] for item in bars}) != len(bars):
        raise ValueError("Inference candles contain duplicate timestamps.")
    for item in bars:
        values = [item[k] for k in ("open","high","low","close","volume")]
        if not all(math.isfinite(v) for v in values) or min(values[:4]) <= 0 or item["volume"] < 0 or item["high"] < max(item["open"],item["close"],item["low"]) or item["low"] > min(item["open"],item["close"],item["high"]):
            raise ValueError("Inference candles contain invalid OHLCV values.")
    registry = list_models()
    active = next((m for m in reversed(registry.get("models", []))
                   if m.get("symbol") == symbol and m.get("timeframe") == timeframe
                   and m.get("horizon") == horizon and m.get("status") == "ACTIVE"), None)
    if not active:
        return {"status":"NO_ACTIVE_MODEL","symbol":symbol,"timeframe":timeframe,
                "horizon":horizon,"bias":"wait","reason":"No approved model matches this symbol, timeframe and forecast horizon."}
    model_path = _registry_dir() / str(active.get("model_file", ""))
    if not model_path.is_file():
        return {"status":"MODEL_FILE_MISSING","symbol":symbol,"timeframe":timeframe,
                "horizon":horizon,"bias":"wait","reason":"The approved model artifact is unavailable."}
    artifact = joblib.load(model_path)
    if artifact.get("features") != FEATURE_VERSION:
        return {"status":"FEATURE_VERSION_MISMATCH","symbol":symbol,"timeframe":timeframe,
                "horizon":horizon,"bias":"wait","reason":"The approved model uses an incompatible feature version."}
    features = np.asarray([_features(bars, len(bars)-1)], dtype=np.float64)
    model = artifact["model"]
    probabilities = model.predict_proba(features)[0]
    probs = {int(label):float(probabilities[index]) for index,label in enumerate(model.classes_)}
    predicted = int(model.predict(features)[0])
    confidence = probs.get(predicted, 0.0)
    bias = {-1:"sell",0:"wait",1:"buy"}.get(predicted,"wait")
    if predicted == 0 or confidence < 0.55:
        bias = "wait"
    return {"status":"PREDICTED","symbol":symbol,"timeframe":timeframe,"horizon":horizon,
            "bias":bias,"raw_class":predicted,"confidence":confidence,
            "probabilities":{"bearish":probs.get(-1,0.0),"neutral":probs.get(0,0.0),"bullish":probs.get(1,0.0)},
            "model_id":active["model_id"],"model_created_at":active.get("created_at"),
            "latest_candle_time":bars[-1]["time"],
            "disclaimer":"Historical holdout performance is not a guarantee. This is a model estimate, not an instruction to trade."}


def approve_model(model_id: str) -> dict:
    path = _registry_dir() / "registry.json"
    registry = json.loads(path.read_text()) if path.exists() else {"models":[]}
    target = next((m for m in registry["models"] if m["model_id"] == model_id),None)
    if not target:
        raise ValueError("Model candidate was not found.")
    reasons = _approval_reasons(target.get("metrics", {}), target.get("backtest", {}))
    if reasons:
        raise ValueError("Candidate failed the validation gate: " + "; ".join(reasons) + ".")
    for model in registry["models"]:
        if model["symbol"] == target["symbol"] and model["timeframe"] == target["timeframe"] and model["horizon"] == target["horizon"] and model["status"] == "ACTIVE":
            model["status"] = "RETIRED"
    target["status"] = "ACTIVE"
    path.write_text(json.dumps(registry,indent=2))
    return target