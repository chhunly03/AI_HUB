"""Persistent simulation-only paper trading. No broker execution is supported."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import math
import os
import sqlite3
import uuid

from app.training.engine import predict_with_active_model
from app.risk_controls import (MAX_RISK_PER_TRADE_PCT, MAX_DAILY_LOSS_PCT, MAX_AGGREGATE_NOTIONAL_MULTIPLE, MAX_OPEN_POSITIONS, calculate_safe_quantity, assess_entry_limits, assess_setup_geometry)
from app.zones.engine import Candle, analyze_zones

TIMEFRAME_SECONDS = {"1m":60,"3m":180,"5m":300,"15m":900,"30m":1800,"1h":3600,"2h":7200,"4h":14400,"6h":21600,"8h":28800,"12h":43200,"1d":86400}
DEFAULT_CAPITAL = 10_000.0


def _db_path() -> Path:
    path = Path(os.getenv("PAPER_TRADING_DB_PATH", "data/paper-trading.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _connect(account_id: str) -> sqlite3.Connection:
    account_id = account_id.strip()
    if not account_id or len(account_id) > 128:
        raise ValueError("A valid authenticated paper account is required.")
    conn = sqlite3.connect(_db_path(), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS paper_account (
        account_id TEXT PRIMARY KEY, initial_capital REAL NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS paper_signals (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL, symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL, horizon TEXT NOT NULL, candle_time INTEGER NOT NULL,
        decision TEXT NOT NULL, reason TEXT NOT NULL, model_id TEXT, confidence REAL,
        created_at TEXT NOT NULL,
        UNIQUE(account_id, symbol, timeframe, horizon, candle_time)
    );
    CREATE TABLE IF NOT EXISTS paper_positions (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL,
        signal_id TEXT NOT NULL REFERENCES paper_signals(id),
        symbol TEXT NOT NULL, timeframe TEXT NOT NULL, horizon TEXT NOT NULL,
        side TEXT NOT NULL CHECK(side IN ('long','short')),
        status TEXT NOT NULL CHECK(status IN ('OPEN','CLOSED')),
        quantity REAL NOT NULL, entry_price REAL NOT NULL, stop_loss REAL NOT NULL,
        take_profit REAL NOT NULL, entry_fee REAL NOT NULL, exit_price REAL,
        exit_fee REAL, realized_pnl REAL, exit_reason TEXT,
        entry_time INTEGER NOT NULL, exit_time INTEGER, model_id TEXT, confidence REAL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_paper_open_position
        ON paper_positions(account_id, symbol, timeframe) WHERE status='OPEN';
    CREATE INDEX IF NOT EXISTS ix_paper_positions_status
        ON paper_positions(account_id, status, entry_time);
    """)
    initial = float(os.getenv("PAPER_INITIAL_CAPITAL", str(DEFAULT_CAPITAL)))
    if not math.isfinite(initial) or initial <= 0:
        initial = DEFAULT_CAPITAL
    conn.execute(
        "INSERT OR IGNORE INTO paper_account(account_id,initial_capital,created_at) VALUES(?,?,?)",
        (account_id, initial, datetime.now(timezone.utc).isoformat()),
    )
    conn.commit()
    return conn


def _account(conn: sqlite3.Connection, account_id: str) -> tuple[float, float]:
    row = conn.execute("SELECT initial_capital FROM paper_account WHERE account_id=?", (account_id,)).fetchone()
    initial = float(row["initial_capital"])
    realized = float(conn.execute(
        "SELECT COALESCE(SUM(realized_pnl),0) AS pnl FROM paper_positions WHERE account_id=? AND status='CLOSED'",
        (account_id,),
    ).fetchone()["pnl"])
    return initial, initial + realized


def _close_position(conn: sqlite3.Connection, row: sqlite3.Row, raw_exit: float, timestamp: int, reason: str, fee_rate: float, slippage: float) -> None:
    side = row["side"]
    fill = raw_exit * (1 - slippage if side == "long" else 1 + slippage)
    qty = float(row["quantity"])
    exit_fee = qty * fill * fee_rate
    directional = qty * (fill - float(row["entry_price"])) * (1 if side == "long" else -1)
    pnl = directional - float(row["entry_fee"]) - exit_fee
    conn.execute(
        "UPDATE paper_positions SET status='CLOSED',exit_price=?,exit_fee=?,realized_pnl=?,exit_reason=?,exit_time=? WHERE id=? AND status='OPEN'",
        (fill, exit_fee, pnl, reason, timestamp, row["id"]),
    )


def _update_open_position(conn: sqlite3.Connection, account_id: str, symbol: str, timeframe: str, candles: list[Candle], fee_rate: float, slippage: float) -> bool:
    row = conn.execute(
        "SELECT * FROM paper_positions WHERE account_id=? AND symbol=? AND timeframe=? AND status='OPEN'",
        (account_id, symbol, timeframe),
    ).fetchone()
    if not row:
        return False
    # Entry is simulated at the signal candle close. Only later candles may exit it.
    for candle in candles:
        if candle.time <= int(row["entry_time"]):
            continue
        stop, target = float(row["stop_loss"]), float(row["take_profit"])
        if row["side"] == "long":
            stop_hit, target_hit, gap_stop = candle.low <= stop, candle.high >= target, candle.open <= stop
        else:
            stop_hit, target_hit, gap_stop = candle.high >= stop, candle.low <= target, candle.open >= stop
        # OHLC cannot reveal intrabar order. Use stop-first when both are touched.
        if stop_hit:
            _close_position(conn, row, candle.open if gap_stop else stop, candle.time,
                             "stop_loss_gap" if gap_stop else "stop_loss", fee_rate, slippage)
            return True
        if target_hit:
            _close_position(conn, row, target, candle.time, "take_profit", fee_rate, slippage)
            return True
    return False


def evaluate_paper_signal(
    raw_candles: list[dict[str, Any]], symbol: str, timeframe: str, horizon: str,
    account_id: str, candles_by_timeframe: dict[str, list[dict[str, Any]]] | None = None,
    risk_per_trade_pct: float = 1.0, fee_bps: float = 5.0, slippage_bps: float = 2.0,
) -> dict[str, Any]:
    if timeframe not in TIMEFRAME_SECONDS:
        raise ValueError("Unsupported paper-trading timeframe.")
    if not (0.1 <= risk_per_trade_pct <= MAX_RISK_PER_TRADE_PCT):
        raise ValueError(f"Paper risk per trade must be between 0.1 and {MAX_RISK_PER_TRADE_PCT:g} percent.")
    if not (0 <= fee_bps <= 100 and 0 <= slippage_bps <= 100):
        raise ValueError("Fees and slippage must be between 0 and 100 basis points per side.")
    if len(raw_candles) < 50:
        raise ValueError("At least 50 completed candles are required.")
    now_ts = int(datetime.now(timezone.utc).timestamp())
    bars = sorted(({
        "time":int(c["time"]), "open":float(c["open"]), "high":float(c["high"]),
        "low":float(c["low"]), "close":float(c["close"]), "volume":float(c.get("volume",0) or 0),
    } for c in raw_candles), key=lambda x:x["time"])
    if len({c["time"] for c in bars}) != len(bars):
        raise ValueError("Paper-trading candles contain duplicate timestamps.")
    for c in bars:
        vals = [c[k] for k in ("open","high","low","close","volume")]
        if not all(math.isfinite(v) for v in vals) or min(vals[:4]) <= 0 or vals[4] < 0 or c["high"] < max(c["open"],c["close"],c["low"]) or c["low"] > min(c["open"],c["close"],c["high"]):
            raise ValueError("Paper-trading candles contain invalid OHLCV values.")
    bars = [c for c in bars if c["time"] + TIMEFRAME_SECONDS[timeframe] <= now_ts]
    if len(bars) < 50:
        raise ValueError("At least 50 completed candles are required after excluding unfinished candles.")
    symbol = symbol.strip().upper()
    if not symbol or len(symbol) > 30:
        raise ValueError("Invalid symbol.")
    # Align every timeframe to the latest close timestamp available in ALL five
    # feeds. A higher-timeframe candle that closes later than this cutoff must
    # never influence a lower-timeframe decision.
    required_frames = ["5m", "15m", "1h", "4h", "1d"]
    aligned_by_timeframe: dict[str, list[dict[str, Any]]] = {}
    mtf_votes: dict[str, str] = {}
    if candles_by_timeframe and set(candles_by_timeframe) == set(required_frames):
        if timeframe not in required_frames:
            raise ValueError("The selected paper model timeframe must be one of 5m, 15m, 1h, 4h or 1d.")
        latest_closes: list[int] = []
        normalized_by_timeframe: dict[str, list[dict[str, Any]]] = {}
        for tf in required_frames:
            rows = sorted(candles_by_timeframe[tf], key=lambda item: int(item["time"]))
            if len({int(item["time"]) for item in rows}) != len(rows):
                raise ValueError(f"{tf} confirmation candles contain duplicate timestamps.")
            normalized_rows = [{
                "time": int(item["time"]), "open": float(item["open"]), "high": float(item["high"]),
                "low": float(item["low"]), "close": float(item["close"]),
                "volume": float(item.get("volume", 0) or 0),
            } for item in rows]
            for item in normalized_rows:
                values = [item[k] for k in ("open", "high", "low", "close", "volume")]
                if (not all(math.isfinite(v) for v in values) or min(values[:4]) <= 0
                        or values[4] < 0 or item["high"] < max(item["open"], item["close"], item["low"])
                        or item["low"] > min(item["open"], item["close"], item["high"])):
                    raise ValueError(f"{tf} confirmation candles contain invalid OHLCV values.")
            normalized_rows = [
                item for item in normalized_rows
                if item["time"] + TIMEFRAME_SECONDS[tf] <= now_ts
            ]
            if not normalized_rows:
                raise ValueError(f"No completed candles were supplied for {tf}.")
            normalized_by_timeframe[tf] = normalized_rows
            latest_closes.append(normalized_rows[-1]["time"] + TIMEFRAME_SECONDS[tf])

        common_cutoff = min(latest_closes)
        aligned_by_timeframe = {
            tf: [item for item in normalized_by_timeframe[tf]
                 if item["time"] + TIMEFRAME_SECONDS[tf] <= common_cutoff]
            for tf in required_frames
        }
        for tf in required_frames:
            if len(aligned_by_timeframe[tf]) < 35:
                raise ValueError(
                    f"Only {len(aligned_by_timeframe[tf])} {tf} candles remain at the common "
                    "multi-timeframe cutoff; at least 35 are required."
                )
        aligned_model_rows = aligned_by_timeframe[timeframe]
        if [item["time"] for item in aligned_model_rows] != [item["time"] for item in bars
                if item["time"] + TIMEFRAME_SECONDS[timeframe] <= min(common_cutoff, now_ts)]:
            raise ValueError("Selected model candles do not match the aligned timeframe series.")
        bars = aligned_model_rows
        if len(bars) < 50:
            raise ValueError("At least 50 selected-timeframe candles must remain at the common cutoff.")

    prediction = predict_with_active_model(bars, symbol, timeframe, horizon)
    zones = analyze_zones([Candle(**c) for c in bars], symbol, timeframe)
    side_key = "bullish" if prediction.get("bias") == "buy" else "bearish"
    scenario = (zones.get("scenarios") or {}).get(side_key)
    decision = str(prediction.get("bias","wait")).upper()
    reason = prediction.get("reason") or "No approved compatible model."

    # Require all five independently supplied completed timeframes. This is a
    # confluence gate, not a statistical probability or a trade guarantee.
    if not aligned_by_timeframe:
        mtf_ok = False
        if decision in ("BUY", "SELL"):
            decision = "WAIT"
        reason = "All five completed timeframes (5m, 15m, 1h, 4h, 1d) are required; paper entry remains WAIT."
    else:
        analyses: dict[str, dict[str, Any]] = {}
        for index, tf in enumerate(required_frames):
            candles_tf = [Candle(**item) for item in aligned_by_timeframe[tf]]
            higher = []
            if index + 1 < len(required_frames):
                higher = [Candle(**item) for item in aligned_by_timeframe[required_frames[index+1]]]
            analyses[tf] = analyze_zones(candles_tf, symbol, tf, higher)
            scenarios = analyses[tf].get("scenarios") or {}
            if scenarios.get("bullish") and not scenarios.get("bearish"):
                mtf_votes[tf] = "bullish"
            elif scenarios.get("bearish") and not scenarios.get("bullish"):
                mtf_votes[tf] = "bearish"
            else:
                mtf_votes[tf] = "neutral"
        one_hour = mtf_votes["1h"]
        higher_votes = [mtf_votes["4h"], mtf_votes["1d"]]
        lower_votes = [mtf_votes["5m"], mtf_votes["15m"]]
        expected = "bullish" if decision == "BUY" else "bearish" if decision == "SELL" else "neutral"
        mtf_ok = (
            expected in ("bullish", "bearish")
            and one_hour == expected
            and all(vote == expected for vote in higher_votes)
            and expected in lower_votes
            and all(vote in (expected, "neutral") for vote in lower_votes)
        )
        if decision in ("BUY", "SELL") and not mtf_ok:
            decision = "WAIT"
            reason = "Approved model direction is not confirmed by 1h structure, both 4h/1d contexts and a 5m/15m trigger."
    if decision in ("BUY", "SELL") and not scenario:
        decision, reason = "WAIT", "The approved model has no matching confirmed zone scenario; no position opened."
    if decision not in ("BUY","SELL"):
        decision = "WAIT"

    fee_rate, slippage = fee_bps/10_000, slippage_bps/10_000
    bars_as_candles = [Candle(**c) for c in bars]
    last = bars[-1]
    conn = _connect(account_id)
    try:
        conn.execute("BEGIN IMMEDIATE")
        exited_existing = _update_open_position(conn, account_id, symbol, timeframe, bars_as_candles, fee_rate, slippage)

        # Account-level circuit breakers apply across symbols, not just this market.
        initial_capital, equity = _account(conn, account_id)
        utc_day = datetime.now(timezone.utc).date().isoformat()
        daily_pnl_row = conn.execute(
            "SELECT COALESCE(SUM(realized_pnl),0) AS pnl FROM paper_positions "
            "WHERE account_id=? AND status='CLOSED' AND exit_time IS NOT NULL "
            "AND date(exit_time,'unixepoch')=?",
            (account_id, utc_day),
        ).fetchone()
        daily_realized_pnl = float(daily_pnl_row["pnl"] or 0)
        exposure_row = conn.execute(
            "SELECT COALESCE(SUM(quantity * entry_price),0) AS notional, COUNT(*) AS positions "
            "FROM paper_positions WHERE account_id=? AND status='OPEN'",
            (account_id,),
        ).fetchone()
        open_notional = float(exposure_row["notional"] or 0)
        open_positions = int(exposure_row["positions"] or 0)
        entry_limits = assess_entry_limits(
            equity=equity, daily_realized_pnl=daily_realized_pnl,
            open_notional=open_notional, open_positions=open_positions,
            risk_pct=risk_per_trade_pct,
        )
        risk_geometry = None
        if decision in ("BUY", "SELL") and scenario:
            side_for_risk = "long" if decision == "BUY" else "short"
            estimated_entry = last["close"] * (1 + slippage if side_for_risk == "long" else 1 - slippage)
            targets_for_risk = scenario.get("take_profits") or []
            estimated_target = float(targets_for_risk[0]) if targets_for_risk else 0.0
            risk_geometry = assess_setup_geometry(
                side_for_risk, estimated_entry, float(scenario["stop_loss"]), estimated_target
            )
            if not risk_geometry["allowed"]:
                decision, reason = "WAIT", risk_geometry["reason"]
        if decision in ("BUY", "SELL") and not entry_limits["allowed"]:
            decision, reason = "WAIT", entry_limits["reason"]

        existing = conn.execute(
            "SELECT * FROM paper_signals WHERE account_id=? AND symbol=? AND timeframe=? AND horizon=? AND candle_time=?",
            (account_id,symbol,timeframe,horizon,last["time"]),
        ).fetchone()
        if existing:
            conn.commit()
            return {"signal":dict(existing),"prediction":prediction,"mtf_votes":mtf_votes,"position_opened":False,
                    "idempotent_replay":True,"paper":get_paper_state(account_id,conn=conn)}
        signal_id = str(uuid.uuid4())
        confidence = prediction.get("confidence")
        conn.execute(
            "INSERT INTO paper_signals(id,account_id,symbol,timeframe,horizon,candle_time,decision,reason,model_id,confidence,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (signal_id,account_id,symbol,timeframe,horizon,last["time"],decision,reason,
             prediction.get("model_id"),confidence,datetime.now(timezone.utc).isoformat()),
        )
        opened = False
        open_row = conn.execute(
            "SELECT id FROM paper_positions WHERE account_id=? AND symbol=? AND timeframe=? AND status='OPEN'",
            (account_id,symbol,timeframe),
        ).fetchone()
        if decision in ("BUY","SELL") and not open_row and not exited_existing:
            side = "long" if decision == "BUY" else "short"
            entry = last["close"] * (1+slippage if side == "long" else 1-slippage)
            stop = float(scenario["stop_loss"])
            targets = scenario.get("take_profits") or []
            target = float(targets[0]) if targets else 0.0
            valid = (stop < entry < target) if side == "long" else (target < entry < stop)
            if valid:
                _, balance = _account(conn,account_id)
                current_exposure = conn.execute(
                    "SELECT COALESCE(SUM(quantity * entry_price),0) AS n FROM paper_positions "
                    "WHERE account_id=? AND status='OPEN'", (account_id,)
                ).fetchone()["n"]
                sized = calculate_safe_quantity(
                    equity=balance, entry=entry, stop=stop, risk_pct=risk_per_trade_pct,
                    fee_rate=fee_rate, slippage_rate=slippage,
                    existing_notional=float(current_exposure or 0),
                )
                quantity = sized["quantity"]
                entry_fee = quantity*entry*fee_rate
                if quantity > 0 and entry_fee < balance and open_positions < MAX_OPEN_POSITIONS:
                    conn.execute(
                        "INSERT INTO paper_positions(id,account_id,signal_id,symbol,timeframe,horizon,side,status,quantity,entry_price,stop_loss,take_profit,entry_fee,entry_time,model_id,confidence) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (str(uuid.uuid4()),account_id,signal_id,symbol,timeframe,horizon,side,"OPEN",quantity,
                         entry,stop,target,entry_fee,last["time"],prediction.get("model_id"),confidence),
                    )
                    opened = True
        conn.commit()
        saved = conn.execute("SELECT * FROM paper_signals WHERE id=?",(signal_id,)).fetchone()
        return {"signal":dict(saved),"prediction":prediction,"mtf_votes":mtf_votes,"position_opened":opened,
                "paper":get_paper_state(account_id,conn=conn),
                "risk_controls":{"allowed":entry_limits["allowed"],"entry_limits":entry_limits,"setup_geometry":risk_geometry,"daily_realized_pnl":daily_realized_pnl,"open_notional":open_notional,"limits":{"max_risk_per_trade_pct":MAX_RISK_PER_TRADE_PCT,"max_daily_loss_pct":MAX_DAILY_LOSS_PCT,"max_aggregate_notional_multiple":MAX_AGGREGATE_NOTIONAL_MULTIPLE,"max_open_positions":MAX_OPEN_POSITIONS}},
                "disclaimer":"Simulation only. No broker orders are sent. Risk controls cannot prevent all losses; gaps, fees, slippage and execution assumptions can make losses exceed estimates."}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_paper_state(account_id: str, conn: sqlite3.Connection | None = None, limit: int = 100) -> dict[str, Any]:
    own = conn is None
    conn = conn or _connect(account_id)
    try:
        initial,balance = _account(conn,account_id)
        open_rows = conn.execute("SELECT * FROM paper_positions WHERE account_id=? AND status='OPEN' ORDER BY entry_time DESC",(account_id,)).fetchall()
        closed_rows = conn.execute("SELECT * FROM paper_positions WHERE account_id=? AND status='CLOSED' ORDER BY exit_time DESC LIMIT ?",(account_id,limit)).fetchall()
        signals = conn.execute("SELECT * FROM paper_signals WHERE account_id=? ORDER BY candle_time DESC LIMIT ?",(account_id,limit)).fetchall()
        wins = conn.execute("SELECT COUNT(*) AS n FROM paper_positions WHERE account_id=? AND status='CLOSED' AND realized_pnl>0",(account_id,)).fetchone()["n"]
        closed = conn.execute("SELECT COUNT(*) AS n FROM paper_positions WHERE account_id=? AND status='CLOSED'",(account_id,)).fetchone()["n"]
        outcomes = conn.execute(
            "SELECT realized_pnl FROM paper_positions WHERE account_id=? AND status='CLOSED' ORDER BY exit_time ASC,id ASC",
            (account_id,),
        ).fetchall()
        pnl_values = [float(row["realized_pnl"] or 0) for row in outcomes]
        gross_profit = sum(value for value in pnl_values if value > 0)
        gross_loss = abs(sum(value for value in pnl_values if value < 0))
        equity, peak, max_drawdown = initial, initial, 0.0
        for value in pnl_values:
            equity += value
            peak = max(peak, equity)
            if peak > 0:
                max_drawdown = max(max_drawdown, (peak-equity)/peak)
        pnl = balance-initial
        utc_day = datetime.now(timezone.utc).date().isoformat()
        daily_row = conn.execute(
            "SELECT COALESCE(SUM(realized_pnl),0) AS pnl FROM paper_positions "
            "WHERE account_id=? AND status='CLOSED' AND exit_time IS NOT NULL "
            "AND date(exit_time,'unixepoch')=?",
            (account_id, utc_day),
        ).fetchone()
        daily_pnl = float(daily_row["pnl"] or 0)
        open_notional = sum(float(row["quantity"]) * float(row["entry_price"]) for row in open_rows)
        daily_limit = balance * MAX_DAILY_LOSS_PCT / 100
        return {
            "mode":"PAPER_ONLY","real_orders_enabled":False,"initial_capital":initial,
            "balance":balance,"realized_pnl":pnl,
            "risk_controls":{
                "daily_realized_pnl":daily_pnl,
                "daily_loss_limit":daily_limit,
                "daily_loss_limit_reached":daily_pnl <= -daily_limit,
                "open_notional":open_notional,
                "open_positions_count":len(open_rows),
                "limits":{
                    "max_risk_per_trade_pct":MAX_RISK_PER_TRADE_PCT,
                    "max_daily_loss_pct":MAX_DAILY_LOSS_PCT,
                    "max_aggregate_notional_multiple":MAX_AGGREGATE_NOTIONAL_MULTIPLE,
                    "max_open_positions":MAX_OPEN_POSITIONS,
                },
            },
            "open_positions":[dict(r) for r in open_rows],
            "closed_positions":[dict(r) for r in closed_rows],
            "signals":[dict(r) for r in signals],
            "metrics":{"closed_trades":int(closed),"wins":int(wins),"losses":int(closed)-int(wins),
                       "win_rate_pct":round(int(wins)/int(closed)*100,2) if closed else None,
                       "profit_factor":round(gross_profit/gross_loss,4) if gross_loss else ("infinite" if gross_profit else None),
                       "expectancy_pnl":round(sum(pnl_values)/len(pnl_values),4) if pnl_values else None,
                       "max_drawdown_pct":round(max_drawdown*100,4),
                       "realized_return_pct":round(pnl/initial*100,4) if initial else 0.0},
            "disclaimer":"Paper results are simulated and are not evidence of live execution quality or future profitability.",
        }
    finally:
        if own:
            conn.close()
