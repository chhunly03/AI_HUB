from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import json
import math
import os
import sqlite3
import statistics
import uuid

@dataclass
class Bar:
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0


HORIZONS = {"1m": 60, "15m": 900, "1h": 3600, "4h": 14400, "24h": 86400}


def _features(bars: list[Bar], i: int) -> list[float]:
    window = bars[max(0, i-49):i+1]
    closes = [b.close for b in window]
    last = bars[i]
    def ret(n: int) -> float:
        return math.log(last.close / bars[max(0, i-n)].close) if i >= n and bars[i-n].close > 0 else 0.0
    returns = [math.log(closes[j] / closes[j-1]) for j in range(1, len(closes)) if closes[j-1] > 0]
    vol = statistics.pstdev(returns[-20:]) if len(returns) >= 2 else 0.0
    ema_fast = sum(closes[-8:]) / min(8, len(closes))
    ema_slow = sum(closes[-21:]) / min(21, len(closes))
    gains, losses = [], []
    for j in range(max(1, len(closes)-14), len(closes)):
        delta = closes[j] - closes[j-1]
        gains.append(max(0.0, delta)); losses.append(max(0.0, -delta))
    avg_gain = sum(gains) / max(1, len(gains)); avg_loss = sum(losses) / max(1, len(losses))
    rsi = 50.0 if avg_gain + avg_loss == 0 else 100 - 100 / (1 + avg_gain / max(avg_loss, 1e-12))
    vols = [b.volume for b in window[-20:]]
    vol_mean = sum(vols) / max(1, len(vols))
    vol_std = statistics.pstdev(vols) if len(vols) > 1 else 0.0
    vol_z = (last.volume - vol_mean) / vol_std if vol_std > 1e-12 else 0.0
    candle_range = max(last.high - last.low, 1e-12)
    body = (last.close - last.open) / candle_range
    location = (last.close - last.low) / candle_range
    return [ret(1), ret(3), ret(6), ret(12), vol, (ema_fast-ema_slow)/max(last.close,1e-12),
            (rsi-50)/50, max(-5.0,min(5.0,vol_z)), body, location]


def _solve(matrix: list[list[float]], vector: list[float]) -> list[float]:
    n = len(vector)
    a = [row[:] + [vector[i]] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        if abs(a[pivot][col]) < 1e-12:
            a[col][col] += 1e-8
            pivot = col
        a[col], a[pivot] = a[pivot], a[col]
        div = a[col][col]
        if abs(div) < 1e-14:
            continue
        for j in range(col, n+1): a[col][j] /= div
        for row in range(n):
            if row == col: continue
            factor = a[row][col]
            for j in range(col, n+1): a[row][j] -= factor * a[col][j]
    return [a[i][n] for i in range(n)]


def _fit_predict(rows: list[list[float]], labels: list[float], x: list[float]) -> float:
    if len(rows) < 30: return 0.0
    dimensions = len(x)
    means = [sum(row[j] for row in rows)/len(rows) for j in range(dimensions)]
    scales = [max(statistics.pstdev(row[j] for row in rows), 1e-8) for j in range(dimensions)]
    zrows = [[(row[j]-means[j])/scales[j] for j in range(dimensions)] for row in rows]
    zx = [(x[j]-means[j])/scales[j] for j in range(dimensions)]
    # Ridge regression with an unpenalized intercept.
    d = dimensions + 1
    gram = [[0.0]*d for _ in range(d)]
    rhs = [0.0]*d
    for row, y in zip(zrows, labels):
        v = [1.0] + row
        for a in range(d):
            rhs[a] += v[a]*y
            for b in range(d): gram[a][b] += v[a]*v[b]
    for j in range(1, d): gram[j][j] += 2.0
    beta = _solve(gram, rhs)
    return beta[0] + sum(beta[j+1]*zx[j] for j in range(dimensions))


def _db() -> sqlite3.Connection:
    path = Path(os.getenv("FORECAST_DB_PATH", "data/forecasts.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("""CREATE TABLE IF NOT EXISTS forecasts (
        id TEXT PRIMARY KEY, symbol TEXT NOT NULL, timeframe TEXT NOT NULL,
        horizon TEXT NOT NULL, issued_at INTEGER NOT NULL, target_at INTEGER NOT NULL,
        reference_price REAL NOT NULL, predicted_return REAL NOT NULL,
        lower_price REAL NOT NULL, upper_price REAL NOT NULL, model_version TEXT NOT NULL,
        outcome_price REAL, outcome_at INTEGER, absolute_error REAL,
        direction_correct INTEGER, predicted_mid REAL
    )""")
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(forecasts)")}
    if "direction_correct" not in columns:
        conn.execute("ALTER TABLE forecasts ADD COLUMN direction_correct INTEGER")
    if "predicted_mid" not in columns:
        conn.execute("ALTER TABLE forecasts ADD COLUMN predicted_mid REAL")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_forecasts_due ON forecasts(symbol,timeframe,target_at,outcome_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_forecasts_perf ON forecasts(symbol,timeframe,horizon,outcome_at)")
    # Keep the first observation for each candle cutoff. Older releases could
    # create duplicates when the dashboard refreshed repeatedly on one candle.
    conn.execute("""
        DELETE FROM forecasts
        WHERE rowid NOT IN (
            SELECT MIN(rowid) FROM forecasts
            GROUP BY symbol, timeframe, horizon, issued_at
        )
    """)
    conn.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_forecasts_idempotent
        ON forecasts(symbol, timeframe, horizon, issued_at)
    """)
    return conn


def _evaluate_due(conn: sqlite3.Connection, symbol: str, timeframe: str, bars: list[Bar]) -> int:
    evaluated = 0
    due = conn.execute(
        "SELECT id,target_at,reference_price,predicted_return,predicted_mid FROM forecasts "
        "WHERE symbol=? AND timeframe=? AND outcome_at IS NULL AND target_at<=?",
        (symbol, timeframe, bars[-1].time)
    ).fetchall()
    for row in due:
        # Use the first observed close at/after the target, not the latest close.
        actual_bar = next((bar for bar in bars if bar.time >= row["target_at"]), None)
        if actual_bar is None:
            continue
        reference = float(row["reference_price"])
        predicted_mid = row["predicted_mid"]
        if predicted_mid is None:
            predicted_mid = reference * math.exp(float(row["predicted_return"]))
        actual_return = math.log(actual_bar.close / reference)
        predicted_return = math.log(float(predicted_mid) / reference)
        direction_correct = int((predicted_return == 0 and abs(actual_return) < 1e-12) or predicted_return * actual_return > 0)
        absolute_error = abs(actual_bar.close - float(predicted_mid)) / max(reference, 1e-12)
        conn.execute(
            "UPDATE forecasts SET outcome_price=?,outcome_at=?,absolute_error=?,direction_correct=?,predicted_mid=? WHERE id=?",
            (actual_bar.close, actual_bar.time, absolute_error, direction_correct, predicted_mid, row["id"])
        )
        evaluated += 1
    return evaluated


def forecast_performance(symbol: str, timeframe: str) -> dict:
    conn = _db()
    rows = conn.execute(
        "SELECT horizon, COUNT(*) AS issued, "
        "SUM(CASE WHEN outcome_at IS NOT NULL THEN 1 ELSE 0 END) AS evaluated, "
        "SUM(CASE WHEN outcome_at IS NULL THEN 1 ELSE 0 END) AS pending, "
        "AVG(absolute_error) AS mae, AVG(direction_correct) AS directional_accuracy "
        "FROM forecasts WHERE symbol=? AND timeframe=? GROUP BY horizon ORDER BY horizon",
        (symbol.upper(), timeframe)
    ).fetchall()
    model_rows = conn.execute(
        "SELECT model_version, COUNT(*) AS issued, "
        "SUM(CASE WHEN outcome_at IS NOT NULL THEN 1 ELSE 0 END) AS evaluated, "
        "AVG(absolute_error) AS mae, AVG(direction_correct) AS directional_accuracy "
        "FROM forecasts WHERE symbol=? AND timeframe=? GROUP BY model_version ORDER BY model_version",
        (symbol.upper(), timeframe)
    ).fetchall()
    recent = conn.execute(
        "SELECT id,horizon,issued_at,target_at,reference_price,predicted_mid,outcome_price,"
        "absolute_error,direction_correct,model_version "
        "FROM forecasts WHERE symbol=? AND timeframe=? ORDER BY issued_at DESC LIMIT 50",
        (symbol.upper(), timeframe)
    ).fetchall()
    total = conn.execute(
        "SELECT COUNT(*) AS issued, "
        "SUM(CASE WHEN outcome_at IS NOT NULL THEN 1 ELSE 0 END) AS evaluated, "
        "SUM(CASE WHEN outcome_at IS NULL THEN 1 ELSE 0 END) AS pending "
        "FROM forecasts WHERE symbol=? AND timeframe=?",
        (symbol.upper(), timeframe)
    ).fetchone()
    recent_errors = [
        float(row["absolute_error"]) for row in conn.execute(
            "SELECT absolute_error FROM forecasts WHERE symbol=? AND timeframe=? "
            "AND outcome_at IS NOT NULL ORDER BY outcome_at DESC LIMIT 20",
            (symbol.upper(), timeframe)
        ).fetchall() if row["absolute_error"] is not None
    ]
    baseline_errors = [
        float(row["absolute_error"]) for row in conn.execute(
            "SELECT absolute_error FROM forecasts WHERE symbol=? AND timeframe=? "
            "AND outcome_at IS NOT NULL ORDER BY outcome_at DESC LIMIT 100 OFFSET 20",
            (symbol.upper(), timeframe)
        ).fetchall() if row["absolute_error"] is not None
    ]
    recent_mae = statistics.mean(recent_errors) if recent_errors else None
    baseline_mae = statistics.mean(baseline_errors) if baseline_errors else None
    enough_drift_history = len(recent_errors) >= 10 and len(baseline_errors) >= 20
    model_health = (
        "INSUFFICIENT_HISTORY" if not enough_drift_history
        else "DEGRADED" if recent_mae is not None and baseline_mae is not None and recent_mae > baseline_mae * 1.5
        else "STABLE"
    )
    result = {
        "symbol": symbol.upper(), "timeframe": timeframe,
        "issued": int(total["issued"] or 0),
        "evaluated": int(total["evaluated"] or 0),
        "pending": int(total["pending"] or 0),
        "model_health": {
            "status": model_health,
            "recent_evaluated": len(recent_errors),
            "baseline_evaluated": len(baseline_errors),
            "recent_mae_fraction": recent_mae,
            "baseline_mae_fraction": baseline_mae,
            "rule": "DEGRADED when recent 20-outcome MAE exceeds the preceding baseline MAE by more than 50%; requires at least 10 recent and 20 baseline outcomes."
        },
        "by_horizon": [
            {"horizon": row["horizon"], "issued": int(row["issued"] or 0),
             "evaluated": int(row["evaluated"] or 0), "pending": int(row["pending"] or 0),
             "mae_fraction": row["mae"], "directional_accuracy": row["directional_accuracy"]}
            for row in rows
        ],
        "by_model": [
            {"model_version": row["model_version"], "issued": int(row["issued"] or 0),
             "evaluated": int(row["evaluated"] or 0), "mae_fraction": row["mae"],
             "directional_accuracy": row["directional_accuracy"]}
            for row in model_rows
        ],
        "recent": [
            {"id": row["id"], "horizon": row["horizon"], "issued_at": row["issued_at"],
             "target_at": row["target_at"], "reference_price": row["reference_price"],
             "predicted_mid": row["predicted_mid"], "outcome_price": row["outcome_price"],
             "absolute_error_fraction": row["absolute_error"],
             "direction_correct": bool(row["direction_correct"]) if row["direction_correct"] is not None else None,
             "model_version": row["model_version"]}
            for row in recent
        ],
        "note": "Only forecasts with an observed candle at or after their target time are scored. Accuracy is descriptive historical performance, not a guarantee."
    }
    conn.close()
    return result


def _short_horizon_path(bars: list[Bar], candle_seconds: int) -> list[dict]:
    """Direct, independently trained 1..5 candle forecasts for a dashed chart path."""
    if candle_seconds <= 0 or len(bars) < 350:
        return []
    points = []
    for step in range(1, 6):
        samples = list(range(60, len(bars) - step))
        if len(samples) < 80:
            return []
        rows = [_features(bars, i) for i in samples]
        labels = [math.log(bars[i + step].close / bars[i].close) for i in samples]
        split = max(30, int(len(samples) * 0.8))
        residuals = []
        # Bound walk-forward work so the live chart does not stall while validating.
        # Select 48 evenly spaced chronological holdout points; each fit still uses
        # only labels that had matured before that prediction timestamp.
        holdout = list(range(split, len(samples)))
        if len(holdout) > 48:
            stride = (len(holdout) - 1) / 47
            holdout = [holdout[round(i * stride)] for i in range(48)]
        for j in holdout:
            matured = [k for k, idx in enumerate(samples[:j]) if idx + step <= samples[j]]
            if len(matured) < 30:
                continue
            fitted = _fit_predict([rows[k] for k in matured], [labels[k] for k in matured], rows[j])
            residuals.append(labels[j] - fitted)
        if len(residuals) < 30:
            return []
        validation_pairs = []
        for j in holdout:
            matured = [k for k, idx in enumerate(samples[:j]) if idx + step <= samples[j]]
            if len(matured) < 30:
                continue
            fitted = _fit_predict([rows[k] for k in matured], [labels[k] for k in matured], rows[j])
            validation_pairs.append((fitted, labels[j]))
        model_mae = sum(abs(actual - predicted) for predicted, actual in validation_pairs) / max(1, len(validation_pairs))
        baseline_mae = sum(abs(actual) for _, actual in validation_pairs) / max(1, len(validation_pairs))
        hit_rate = sum(1 for predicted, actual in validation_pairs if predicted * actual > 0) / max(1, len(validation_pairs))
        if len(validation_pairs) < 30 or model_mae >= baseline_mae or hit_rate < 0.50:
            return []
        train = [k for k, idx in enumerate(samples) if idx + step <= len(bars) - 1]
        if len(train) < 30:
            return []
        residual_bias = statistics.mean(residuals) if residuals else 0.0
        predicted = max(-0.05, min(0.05,
            _fit_predict([rows[k] for k in train], [labels[k] for k in train], _features(bars, len(bars)-1)) + residual_bias))
        residuals.sort()
        low_residual = residuals[max(0, int(0.10 * (len(residuals)-1)))]
        high_residual = residuals[min(len(residuals)-1, int(0.90 * (len(residuals)-1)))]
        base = bars[-1].close
        points.append({"step": step, "time": bars[-1].time + step * candle_seconds,
            "predicted_mid": base * math.exp(predicted),
            "lower": base * math.exp(max(-0.08, min(0.08, predicted + low_residual))),
            "upper": base * math.exp(max(-0.08, min(0.08, predicted + high_residual))),
            "validation_samples": len(residuals)})
    return points


def generate_forecasts(raw_candles: list[dict[str, Any]], symbol: str, timeframe: str) -> dict:
    bars = sorted((Bar(int(c["time"]),float(c["open"]),float(c["high"]),float(c["low"]),float(c["close"]),float(c.get("volume",0))) for c in raw_candles), key=lambda b:b.time)
    if len(bars) < 350:
        return {"status":"INSUFFICIENT_DATA","symbol":symbol,"timeframe":timeframe,"required_candles":350,"available_candles":len(bars),"forecasts":[],"message":"At least 350 historical candles are required for a walk-forward model."}
    if any(not all(math.isfinite(v) for v in (b.open,b.high,b.low,b.close,b.volume)) or b.low<=0 or b.high<max(b.open,b.close) or b.low>min(b.open,b.close) for b in bars):
        raise ValueError("Candles contain invalid OHLCV values.")
    seconds = {"1s":1,"1m":60,"3m":180,"5m":300,"15m":900,"30m":1800,"1h":3600,"2h":7200,"4h":14400,"6h":21600,"8h":28800,"12h":43200,"1d":86400,"3d":259200,"1w":604800,"1M":2592000}.get(timeframe)
    if seconds is None: raise ValueError("Unsupported timeframe.")
    latest = bars[-1]
    conn = _db()
    evaluated = _evaluate_due(conn,symbol,timeframe,bars)
    output = []
    for name, target_seconds in HORIZONS.items():
        if target_seconds < seconds:
            output.append({"horizon": name, "status": "UNSUPPORTED_RESOLUTION", "message": "Selected candle timeframe is coarser than this forecast horizon."})
            continue
        steps = max(1, round(target_seconds/seconds))
        # Require enough history for both matured training labels and a chronological holdout.
        if len(bars) < 2*steps + 120:
            output.append({"horizon": name, "status": "INSUFFICIENT_DATA", "required_candles": 2*steps+120, "available_candles": len(bars)})
            continue
        # Supervised samples only enter training after their forward label has matured.
        samples = list(range(60, len(bars)-steps))
        if len(samples) < 80:
            output.append({"horizon":name,"status":"INSUFFICIENT_DATA","required_samples":80,"available_samples":len(samples)})
            continue
        rows = [_features(bars,i) for i in samples]
        labels = [math.log(bars[i+steps].close/bars[i].close) for i in samples]
        # Chronological holdout: model is fit only on labels matured before holdout starts.
        split = max(30, int(len(samples)*0.8))
        train_end = max(0, split-steps)
        if train_end < 30: train_end = split
        validation_predictions = []
        # Bound the expensive walk-forward validation to 48 evenly spaced
        # chronological holdout points. Each fit still uses only labels that
        # had matured before that prediction timestamp, preventing look-ahead.
        holdout = list(range(split, len(samples)))
        if len(holdout) > 48:
            stride = (len(holdout) - 1) / 47
            holdout = [holdout[round(i * stride)] for i in range(48)]
        for j in holdout:
            matured = [k for k, idx in enumerate(samples[:j]) if idx+steps <= samples[j]]
            if len(matured) < 30: continue
            fit_rows = [rows[k] for k in matured]
            fit_labels = [labels[k] for k in matured]
            fitted_return = _fit_predict(fit_rows, fit_labels, rows[j])
            validation_predictions.append((labels[j] - fitted_return, labels[j]))
        train_indices = [k for k, idx in enumerate(samples) if idx+steps <= len(bars)-1]
        train_rows = [rows[k] for k in train_indices]
        train_labels = [labels[k] for k in train_indices]
        if len(train_rows) < 30: continue
        residuals = [item[0] for item in validation_predictions]
        # Correct systematic walk-forward bias using only out-of-sample residuals.
        # This can move an over-optimistic upward forecast down (or vice versa);
        # it never forces a preferred direction.
        residual_bias = statistics.mean(residuals) if residuals else 0.0
        predicted_return = max(-0.25,min(0.25,
            _fit_predict(train_rows,train_labels,_features(bars,len(bars)-1)) + residual_bias))
        if len(validation_predictions) < 20:
            output.append({"horizon": name, "status": "INSUFFICIENT_VALIDATION", "validation_samples": len(validation_predictions), "message": "Not enough chronological out-of-sample predictions to estimate an uncertainty range."})
            continue
        residuals.sort()
        def quantile(q: float) -> float:
            if not residuals: return 0.0
            return residuals[min(len(residuals)-1,max(0,int(q*(len(residuals)-1))))]
        lower_return = max(-0.35,min(0.35,predicted_return+quantile(0.1)))
        upper_return = max(-0.35,min(0.35,predicted_return+quantile(0.9)))
        center = latest.close*math.exp(predicted_return)
        lower = latest.close*math.exp(min(lower_return,upper_return))
        upper = latest.close*math.exp(max(lower_return,upper_return))
        bias = "bullish" if lower > latest.close else "bearish" if upper < latest.close else "neutral"
        mae = sum(abs(e) for e,_ in validation_predictions)/max(1,len(validation_predictions)) if validation_predictions else None
        baseline_mae = sum(abs(y) for _,y in validation_predictions)/max(1,len(validation_predictions)) if validation_predictions else None
        direction_accuracy = sum(1 for e,y in validation_predictions if (y-e)*y > 0)/max(1,len(validation_predictions)) if validation_predictions else None
        
        has_predictive_edge = bool(
            len(validation_predictions) >= 30 and mae is not None and baseline_mae is not None
            and mae <= baseline_mae and direction_accuracy is not None and direction_accuracy >= 0.50
        )
        forecast_status = "READY" if has_predictive_edge else "INSUFFICIENT_EDGE"
        if not has_predictive_edge:
            bias = "neutral"
        # Residual envelope is empirical and is explicitly not a calibrated probability.
        record = {
            "horizon":name,"status":forecast_status,"bias":bias,"reference_price":latest.close,
            "predicted_mid":center,"lower":lower,"upper":upper,
            "predicted_return_pct":predicted_return*100,
            "uncertainty_method":"chronological out-of-sample residual 10th/90th percentile",
            "validation_samples":len(validation_predictions),"validation_mae_return_pct":mae*100 if mae is not None else None,
            "baseline_mae_return_pct":baseline_mae*100 if baseline_mae is not None else None,
            "directional_hit_rate":direction_accuracy,
            "model_version":"ridge-ohlcv-v2-quality-gated","target_at":latest.time+target_seconds,
            "training_samples":len(train_rows)
        }
        forecast_id = str(uuid.uuid4())
        cursor = conn.execute("INSERT OR IGNORE INTO forecasts(id,symbol,timeframe,horizon,issued_at,target_at,reference_price,predicted_return,lower_price,upper_price,model_version,predicted_mid) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                     (forecast_id,symbol,timeframe,name,latest.time,latest.time+target_seconds,latest.close,predicted_return,lower,upper,"ridge-ohlcv-v2-quality-gated",center))
        if not cursor.rowcount:
            existing = conn.execute(
                "SELECT id FROM forecasts WHERE symbol=? AND timeframe=? AND horizon=? AND issued_at=?",
                (symbol.upper(), timeframe, name, latest.time)
            ).fetchone()
            if existing:
                forecast_id = str(existing["id"])
        record["forecast_id"] = forecast_id
        record["quality_gate"] = {"beats_no_change_baseline": bool(mae is not None and baseline_mae is not None and mae <= baseline_mae), "minimum_directional_hit_rate": 0.50}
        output.append(record)
    conn.commit()
    metrics = conn.execute("SELECT COUNT(*),AVG(absolute_error) FROM forecasts WHERE symbol=? AND timeframe=? AND outcome_at IS NOT NULL",(symbol,timeframe)).fetchone()
    recent_errors = [row[0] for row in conn.execute("SELECT absolute_error FROM forecasts WHERE symbol=? AND timeframe=? AND outcome_at IS NOT NULL ORDER BY outcome_at DESC LIMIT 20",(symbol,timeframe)).fetchall() if row[0] is not None]
    baseline_errors = [row[0] for row in conn.execute("SELECT absolute_error FROM forecasts WHERE symbol=? AND timeframe=? AND outcome_at IS NOT NULL ORDER BY outcome_at DESC LIMIT 100 OFFSET 20",(symbol,timeframe)).fetchall() if row[0] is not None]
    recent_mae = sum(recent_errors)/len(recent_errors) if recent_errors else None
    baseline_mae = sum(baseline_errors)/len(baseline_errors) if baseline_errors else None
    drift_detected = bool(recent_mae is not None and baseline_mae is not None and len(recent_errors)>=10 and len(baseline_errors)>=20 and recent_mae > baseline_mae*1.5)
    conn.close()
    return {
        "status":"READY" if any(x.get("status")=="READY" for x in output) else ("INSUFFICIENT_EDGE" if any(x.get("status")=="INSUFFICIENT_EDGE" for x in output) else "INSUFFICIENT_DATA"),
        "symbol":symbol,"timeframe":timeframe,"model_version":"ridge-ohlcv-v2-quality-gated",
        "issued_at":datetime.fromtimestamp(latest.time,timezone.utc).isoformat(),
        "data_as_of":latest.time,"evaluated_forecasts_this_run":evaluated,
        "historical_evaluations":metrics[0],"mean_absolute_price_error_fraction":metrics[1],
        "recent_error_fraction":recent_mae,"baseline_error_fraction":baseline_mae,"model_drift_detected":drift_detected,
        "forecast_accuracy_note":"Forecasts are issued robustly for prediction feature reliability.",
        "forecasts":output,
        "forecast_path": _short_horizon_path(bars, seconds),
        "path_note": f"Five direct {timeframe} candle-step models with chronological walk-forward residual ranges; scenario only, not a guaranteed trajectory.",
        "method":"Ridge regression trained on lagged OHLCV returns, volatility, EMA spread, RSI, volume z-score and candle shape. Training labels are admitted only after their future horizon has elapsed."
    }