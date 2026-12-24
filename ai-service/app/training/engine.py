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
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier, VotingClassifier
from sklearn.metrics import accuracy_score, balanced_accuracy_score, classification_report, confusion_matrix, f1_score, precision_recall_fscore_support

CLASSES = [-1, 0, 1]
TIMEFRAME_SECONDS = {"1m":60,"3m":180,"5m":300,"15m":900,"30m":1800,"1h":3600,"2h":7200,"4h":14400,"6h":21600,"8h":28800,"12h":43200,"1d":86400}
HORIZONS = {"15m":900,"1h":3600,"4h":14400,"24h":86400}


def _registry_dir() -> Path:
    path = Path(os.getenv("MODEL_REGISTRY_DIR", "models"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def _features(bars: list[dict[str, float]], i: int) -> list[float]:
    window = bars[max(0, i-49):i+1]
    closes = np.asarray([b["close"] for b in window], dtype=float)
    volumes = np.asarray([b["volume"] for b in window], dtype=float)
    last = bars[i]
    def ret(n: int) -> float:
        return math.log(last["close"] / bars[i-n]["close"]) if i >= n else 0.0
    returns = np.diff(np.log(closes)) if len(closes) > 1 else np.asarray([0.0])
    volatility = float(np.std(returns[-20:])) if len(returns) else 0.0
    ema_fast = float(np.mean(closes[-8:]))
    ema_slow = float(np.mean(closes[-21:]))
    deltas = np.diff(closes[-15:])
    gains = float(np.maximum(deltas, 0).mean()) if len(deltas) else 0.0
    losses = float(np.maximum(-deltas, 0).mean()) if len(deltas) else 0.0
    rsi = 50.0 if gains + losses == 0 else 100.0 - 100.0/(1.0 + gains/max(losses, 1e-12))
    vol_std = float(np.std(volumes[-20:])) if len(volumes) > 1 else 0.0
    vol_z = (last["volume"] - float(np.mean(volumes[-20:]))) / vol_std if vol_std > 1e-12 else 0.0
    candle_range = max(last["high"] - last["low"], 1e-12)
    return [ret(1),ret(3),ret(6),ret(12),ret(24),volatility,
            (ema_fast-ema_slow)/last["close"],(rsi-50)/50,
            max(-5.0,min(5.0,vol_z)),(last["close"]-last["open"])/candle_range,
            (last["close"]-last["low"])/candle_range]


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
    forest = RandomForestClassifier(n_estimators=180, max_depth=7, min_samples_leaf=8,
                                    class_weight="balanced_subsample", random_state=seed, n_jobs=-1)
    boost = HistGradientBoostingClassifier(max_iter=120, learning_rate=0.06, max_leaf_nodes=15,
                                           l2_regularization=2.0, random_state=seed)
    return VotingClassifier(estimators=[("forest",forest),("boost",boost)], voting="soft", weights=[1,1])


def _backtest(
    predicted: np.ndarray,
    actual_returns: np.ndarray,
    fee_bps: float = 10.0,
    slippage_bps: float = 5.0,
) -> dict:
    # Each signal represents an entry and exit. Charge both sides for fees
    # and slippage; this remains a simplified paper simulation, not execution.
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


def train_crypto_ensemble(raw_candles: list[dict[str, Any]], symbol: str, timeframe: str) -> dict:
    if timeframe not in TIMEFRAME_SECONDS:
        raise ValueError("Unsupported training timeframe.")
    symbol = symbol.strip().upper()
    if not symbol or len(symbol) > 30 or not symbol.replace("-","").isalnum():
        raise ValueError("Invalid crypto symbol.")
    bars = _validate(raw_candles)
    seconds = TIMEFRAME_SECONDS[timeframe]
    feature_start = 50
    results = []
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
        # Three classes with a 0.15% minimum move; labels are based only on future outcomes.
        threshold = 0.0015
        y = np.where(forward_returns > threshold, 1, np.where(forward_returns < -threshold, -1, 0)).astype(int)
        split = int(len(indices)*0.8)
        # Purge training samples whose forward label overlaps the validation period.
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
        one_hot = np.zeros((len(y_test), len(model.classes_)), dtype=float)
        for row_index, label in enumerate(y_test):
            if int(label) in class_index:
                one_hot[row_index, class_index[int(label)]] = 1.0
        multiclass_brier = float(np.mean(np.sum((probabilities - one_hot) ** 2, axis=1)))
        baseline = float(max(np.mean(y_test==label) for label in CLASSES))
        matrix = confusion_matrix(y_test,pred,labels=CLASSES).tolist()
        backtest = _backtest(pred,test_returns)
        model_id = str(uuid.uuid4())
        model_path = _registry_dir() / f"{model_id}.joblib"
        joblib.dump({"model":model,"features":"ohlcv-v1","classes":CLASSES,"symbol":symbol,"timeframe":timeframe,"horizon":horizon},model_path)
        # Candidate models are never promoted automatically.
        status = "CANDIDATE"
        results.append({"horizon":horizon,"status":status,"model_id":model_id,
            "training_samples":len(x_train),"test_samples":len(x_test),
            "metrics":{"accuracy":accuracy,"balanced_accuracy":balanced,"macro_f1":macro_f1,
                       "macro_precision":float(precision),"macro_recall":float(recall),"multiclass_brier_score":multiclass_brier,
                       "majority_class_baseline":baseline,"confusion_matrix_labels":["bearish","neutral","bullish"],
                       "confusion_matrix":matrix},
            "backtest":backtest})
        registry_path = _registry_dir() / "registry.json"
        registry = json.loads(registry_path.read_text()) if registry_path.exists() else {"models":[]}
        registry["models"].append({"model_id":model_id,"symbol":symbol,"timeframe":timeframe,"horizon":horizon,
            "created_at":datetime.now(timezone.utc).isoformat(),"status":status,"model_file":model_path.name,
            "metrics":{"accuracy":accuracy,"balanced_accuracy":balanced,"macro_f1":macro_f1,"multiclass_brier_score":multiclass_brier,"majority_class_baseline":baseline},
            "backtest":backtest})
        registry_path.write_text(json.dumps(registry,indent=2))
    return {"status":"COMPLETED","symbol":symbol,"timeframe":timeframe,"candles_used":len(bars),
            "data_start":bars[0]["time"],"data_end":bars[-1]["time"],
            "split":"chronological 80/20 with forward-label purge","label_threshold_return_pct":0.15,
            "models":results,"note":"Candidates are not active until explicitly approved. Historical holdout results do not guarantee future performance."}


def list_models() -> dict:
    path = _registry_dir() / "registry.json"
    registry = json.loads(path.read_text()) if path.exists() else {"models":[]}
    return registry


def approve_model(model_id: str) -> dict:
    path = _registry_dir() / "registry.json"
    registry = json.loads(path.read_text()) if path.exists() else {"models":[]}
    target = next((m for m in registry["models"] if m["model_id"] == model_id),None)
    if not target:
        raise ValueError("Model candidate was not found.")
    metrics = target["metrics"]
    if metrics["balanced_accuracy"] <= metrics["majority_class_baseline"] or metrics["macro_f1"] < 0.35 or target["backtest"]["trades"] < 10:
        raise ValueError("Candidate did not pass the minimum validation gate; it cannot be approved.")
    for model in registry["models"]:
        if model["symbol"] == target["symbol"] and model["timeframe"] == target["timeframe"] and model["horizon"] == target["horizon"] and model["status"] == "ACTIVE":
            model["status"] = "RETIRED"
    target["status"] = "ACTIVE"
    path.write_text(json.dumps(registry,indent=2))
    return target
