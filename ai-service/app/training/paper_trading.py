"""Persistent, simulation-only paper trading for approved AI signals.

No broker integration or real orders are supported by this module.
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import json
import math
import os
import sqlite3
import uuid

from app.training.engine import predict_with_active_model
from app.zones.engine import Candle, analyze_zones

TIMEFRAME_SECONDS = {
    "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
    "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600,
    "8h": 28800, "12h": 43200, "1d": 86400,
}
DEFAULT_CAPITAL = 10_000.0


def _db_path() -> Path:
    path = Path(os.getenv("PAPER_TRADING_DB_PATH", "data/paper-trading.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db_path(), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS paper_account (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        initial_capital REAL NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS paper_signals (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        horizon TEXT NOT NULL,
        candle_time INTEGER NOT NULL,
        decision TEXT NOT NULL,
        reason TEXT NOT NULL,
        model_id TEXT,
        confidence REAL,
        created_at TEXT NOT NULL,
        UNIQUE(symbol, timeframe, horizon, candle_time)
    );
    CREATE TABLE IF NOT EXISTS paper_positions (
        id TEXT PRIMARY KEY,
        signal_id TEXT NOT NULL REFERENCES paper_signals(id),
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        horizon TEXT NOT NULL,
        side TEXT NOT NULL CHECK(side IN ('long','short')),
        status TEXT NOT NULL CHECK(status IN ('OPEN','CLOSED')),
        quantity REAL NOT NULL,
        entry_price REAL NOT NULL,
        stop_loss REAL NOT NULL,
        take_profit REAL NOT NULL,
        entry_fee REAL NOT NULL,
        exit_price REAL,
        exit_fee REAL,
        realized_pnl REAL,
        exit_reason TEXT,
        entry_time INTEGER NOT NULL,
        exit_time INTEGER,
        model_id TEXT,
        confidence REAL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_paper_open_position
        ON paper_positions(symbol, timeframe) WHERE status='OPEN';
    CREATE INDEX IF NOT EXISTS ix_paper_positions_status
        ON paper_positions(status, entry_time);
    """)
    initial = float(os.getenv("PAPER_INITIAL_CAPITAL", str(DEFAULT_CAPITAL)))
    if not math.isfinite(initial) or initial <= 0:
        initial = DEFAULT_CAPITAL
    conn.execute(
        "INSERT OR IGNORE INTO paper_account(id, initial_capital, created_at) VALUES(1, ?, ?)",
        (initial, datetime.now(timezone.utc).isoformat()),
    )
    conn.commit()
    return conn


def _account(conn: sqlite3.Connection) -> tuple[float, float]:
    row = conn.execute("SELECT initial_capital FROM paper_account WHERE id=1").fetchone()
    initial = float(row["initial_capital"])
    realized = float(conn.execute(
        "SELECT COALESCE(SUM(realized_pnl),0) AS pnl FROM paper_positions WHERE status='CLOSED'"
    ).fetchone()["pnl"])
    return initial, initial + realized


def _position_dict(row: sqlite3.Row) -> dict[str, Any]:
    return dict(row)


def _close_position(conn: sqlite3.Connection, row: sqlite3.Row, raw_exit: float, timestamp: int, reason: str, fee_rate: float, slippage: float) -> None:
    side = row["side"]
    fill = raw_exit * (1 - slippage if side == "long" else 1 + slippage)
    qty = float(row["quantity"])
    exit_fee = qty * fill * fee_rate
    directional = qty * (fill - float(row["entry_price"])) * (1 if side == "long" else -1)
    pnl = directional - float(row["entry_fee"]) - exit_fee
    conn.execute(
        """UPDATE paper_positions SET status='CLOSED', exit_price=?, exit_fee=?,
        realized_pnl=?, exit_reason=?, exit_time=? WHERE id=? AND status='OPEN'""",
        (fill, exit_fee, pnl, reason, timestamp, row["id"]),
    )


def _update_open_position(conn: sqlite3.Connection, symbol: str, timeframe: str, candle: Candle, fee_rate: float, slippage: float) -> None:
    row = conn.execute(
        "SELECT * FROM paper_positions WHERE symbol=? AND timeframe=? AND status='OPEN'",
        (symbol, timeframe),
    ).fetchone()
    if not row:
        return
    stop = float(row["stop_loss"])
    target = float(row["take_profit"])
    if row["side"] == "long":
        stop_hit, target_hit = candle.low <= stop, candle.high >= target
        gap_stop = candle.open <= stop
    else:
        stop_hit, target_hit = candle.high >= stop, candle.low <= target
        gap_stop = candle.open >= stop
    # Conservative OHLC-only rule: if both levels are touched in one candle,
    # assume the stop happened first. Gap-through-stop fills at the worse open.
    if stop_hit:
        _close_position(conn, row, candle.open if gap_stop else stop, candle.time,
                         "stop_loss_gap" if gap_stop else "stop_loss", fee_rate, slippage)
    elif target_hit:
        _close_position(conn, row, target, candle.time, "take_profit", fee_rate, slippage)


def evaluate_paper_signal(
    raw_candles: list[dict[str, Any]], symbol: str, timeframe: str, horizon: str,
    risk_per_trade_pct: float = 1.0, fee_bps: float = 5.0, slippage_bps: float = 2.0,
) -> dict[str, Any]:
    if timeframe not in TIMEFRAME_SECONDS:
        raise ValueError("Unsupported paper-trading timeframe.")
    if not (0.1 <= risk_per_trade_pct <= 2.0):
        raise ValueError("Paper risk per trade must be between 0.1 and 2 percent.")
    if not (0 <= fee_bps <= 100 and 0 <= slippage_bps <= 100):
        raise ValueError("Fees and slippage must be between 0 and 100 basis points per side.")
    if len(raw_candles) < 50:
        raise ValueError("At least 50 completed candles are required.")
    bars = sorted(({
        "time": int(c["time"]), "open": float(c["open"]), "high": float(c["high"]),
        "low": float(c["low"]), "close": float(c["close"]), "volume": float(c.get("volume", 0) or 0),
    } for c in raw_candles), key=lambda x: x["time"])
    if len({c["time"] for c in bars}) != len(bars):
        raise ValueError("Paper-trading candles contain duplicate timestamps.")
    for c in bars:
        vals = [c[k] for k in ("open", "high", "low", "close", "volume")]
        if not all(math.isfinite(v) for v in vals) or min(vals[:4]) <= 0 or vals[4] < 0 or c["high"] < max(c["open"], c["close"], c["low"]) or c["low"] > min(c["open"], c["close"], c["high"]):
            raise ValueError("Paper-trading candles contain invalid OHLCV values.")
    symbol = symbol.strip().upper()
    if not symbol or len(symbol) > 30:
        raise ValueError("Invalid symbol.")
    last = bars[-1]
    prediction = predict_with_active_model(bars, symbol, timeframe, horizon)
    zone_result = analyze_zones([Candle(**c) for c in bars], symbol, timeframe)
    scenario = (zone_result.get("scenarios") or {}).get("bullish" if prediction.get("bias") == "buy" else "bearish")
    decision = str(prediction.get("bias", "wait")).upper()
    reason = prediction.get("reason") or "No approved compatible model."
    if decision in ("BUY", "SELL") and not scenario:
        decision = "WAIT"
        reason = "Approved model direction has no matching confirmed zone scenario; no paper position opened."
    if decision not in ("BUY", "SELL"):
        decision = "WAIT"

    fee_rate, slippage = fee_bps / 10_000, slippage_bps / 10_000
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        _update_open_position(conn, symbol, timeframe, Candle(**last), fee_rate, slippage)
        existing_signal = conn.execute(
            "SELECT * FROM paper_signals WHERE symbol=? AND timeframe=? AND horizon=? AND candle_time=?",
            (symbol, timeframe, horizon, last["time"]),
        ).fetchone()
        if existing_signal:
            conn.commit()
            state = get_paper_state(conn=conn)
            return {"signal": dict(existing_signal), "prediction": prediction, "position_opened": False,
                    "idempotent_replay": True, "paper": state}
        signal_id = str(uuid.uuid4())
        confidence = prediction.get("confidence")
        conn.execute(
            """INSERT INTO paper_signals(id,symbol,timeframe,horizon,candle_time,decision,reason,model_id,confidence,created_at)
            VALUES(?,?,?,?,?,?,?,?,?,?)""",
            (signal_id, symbol, timeframe, horizon, last["time"], decision, reason,
             prediction.get("model_id"), confidence, datetime.now(timezone.utc).isoformat()),
        )
        opened = False
        open_exists = conn.execute(
            "SELECT id FROM paper_positions WHERE symbol=? AND timeframe=? AND status='OPEN'",
            (symbol, timeframe),
        ).fetchone()
        if decision in ("BUY", "SELL") and not open_exists:
            side = "long" if decision == "BUY" else "short"
            entry_raw = last["close"]
            entry = entry_raw * (1 + slippage if side == "long" else 1 - slippage)
            stop = float(scenario["stop_loss"])
            targets = scenario.get("take_profits") or []
            target = float(targets[0]) if targets else 0.0
            valid = (stop < entry < target) if side == "long" else (target < entry < stop)
            if valid:
                initial, balance = _account(conn)
                risk_budget = balance * risk_per_trade_pct / 100.0
                qty_by_risk = risk_budget / abs(entry - stop)
                # Keep simulated notional unleveraged and bounded by available equity.
                quantity = min(qty_by_risk, balance / entry)
                entry_fee = quantity * entry * fee_rate
                if quantity > 0 and entry_fee < balance:
                    position_id = str(uuid.uuid4())
                    conn.execute(
                        """INSERT INTO paper_positions(id,signal_id,symbol,timeframe,horizon,side,status,quantity,
                        entry_price,stop_loss,take_profit,entry_fee,entry_time,model_id,confidence)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (position_id, signal_id, symbol, timeframe, horizon, side, "OPEN", quantity,
                         entry, stop, target, entry_fee, last["time"], prediction.get("model_id"), confidence),
                    )
                    opened = True
        conn.commit()
        state = get_paper_state(conn=conn)
        saved = conn.execute("SELECT * FROM paper_signals WHERE id=?", (signal_id,)).fetchone()
        return {"signal": dict(saved), "prediction": prediction, "position_opened": opened,
                "paper": state, "disclaimer": "Simulation only. No broker orders are sent. Results exclude funding, spread variation and market impact."}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_paper_state(conn: sqlite3.Connection | None = None, limit: int = 100) -> dict[str, Any]:
    own = conn is None
    conn = conn or _connect()
    try:
        initial, balance = _account(conn)
        open_rows = conn.execute("SELECT * FROM paper_positions WHERE status='OPEN' ORDER BY entry_time DESC").fetchall()
        closed_rows = conn.execute("SELECT * FROM paper_positions WHERE status='CLOSED' ORDER BY exit_time DESC LIMIT ?", (limit,)).fetchall()
        signal_rows = conn.execute("SELECT * FROM paper_signals ORDER BY candle_time DESC LIMIT ?", (limit,)).fetchall()
        open_pnl = 0.0
        # Last marked close is not persisted as a fake execution price. The dashboard
        # may display realized P&L only until a fresh candle is supplied.
        wins = conn.execute("SELECT COUNT(*) AS n FROM paper_positions WHERE status='CLOSED' AND realized_pnl>0").fetchone()["n"]
        closed_count = conn.execute("SELECT COUNT(*) AS n FROM paper_positions WHERE status='CLOSED'").fetchone()["n"]
        losses = int(closed_count) - int(wins)
        pnl = balance - initial
        return {
            "mode": "PAPER_ONLY",
            "real_orders_enabled": False,
            "initial_capital": initial,
            "balance": balance,
            "realized_pnl": pnl,
            "open_positions": [_position_dict(row) for row in open_rows],
            "closed_positions": [_position_dict(row) for row in closed_rows],
            "signals": [dict(row) for row in signal_rows],
            "metrics": {
                "closed_trades": int(closed_count), "wins": int(wins), "losses": losses,
                "win_rate_pct": round(int(wins) / int(closed_count) * 100, 2) if closed_count else None,
                "realized_return_pct": round(pnl / initial * 100, 4) if initial else 0.0,
            },
            "disclaimer": "Paper results are simulated and are not evidence of live execution quality or future profitability.",
        }
    finally:
        if own:
            conn.close()
