"""Encrypted, per-user Binance Spot Testnet credential storage and connection checks.

This module is deliberately testnet-only. It never submits orders and never stores
plaintext API credentials. Set EXCHANGE_CREDENTIALS_ENCRYPTION_KEY to a Fernet key.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import sqlite3
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from cryptography.fernet import Fernet, InvalidToken

TESTNET_BASE = "https://testnet.binance.vision"


def _db_path() -> Path:
    path = Path(os.getenv("PAPER_TRADING_DB_PATH", "data/paper-trading.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _cipher() -> Fernet:
    key = os.getenv("EXCHANGE_CREDENTIALS_ENCRYPTION_KEY", "")
    if not key:
        raise RuntimeError("Exchange credential encryption is not configured.")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc:
        raise RuntimeError("EXCHANGE_CREDENTIALS_ENCRYPTION_KEY must be a valid Fernet key.") from exc


def _connect():
    conn = sqlite3.connect(_db_path(), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("""
        CREATE TABLE IF NOT EXISTS exchange_testnet_credentials (
            account_id TEXT PRIMARY KEY,
            api_key_ciphertext BLOB NOT NULL,
            api_secret_ciphertext BLOB NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )
    """)
    conn.commit()
    return conn


def _signed_get(api_key: str, api_secret: str, path: str) -> dict:
    params = {"timestamp": int(time.time() * 1000), "recvWindow": 5000}
    query = urlencode(params)
    signature = hmac.new(api_secret.encode(), query.encode(), hashlib.sha256).hexdigest()
    request = Request(
        f"{TESTNET_BASE}{path}?{query}&signature={signature}",
        headers={"X-MBX-APIKEY": api_key, "Accept": "application/json"},
        method="GET",
    )
    try:
        with urlopen(request, timeout=8) as response:
            import json
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        # Do not return signed URLs, API keys, or secrets to callers.
        raise ValueError(f"Exchange rejected the testnet credentials or request (HTTP {exc.code}).") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise RuntimeError("Binance Spot Testnet is temporarily unreachable.") from exc


def connect_testnet(account_id: str, api_key: str, api_secret: str) -> dict:
    account_id = account_id.strip()
    api_key, api_secret = api_key.strip(), api_secret.strip()
    if not account_id or len(account_id) > 128:
        raise ValueError("A valid signed-in account is required.")
    if not api_key or not api_secret or len(api_key) > 256 or len(api_secret) > 256:
        raise ValueError("Provide a valid testnet API key and secret.")
    # Validate against the fixed Binance Spot Testnet host before persisting.
    account = _signed_get(api_key, api_secret, "/api/v3/account")
    if account.get("canTrade") is not True:
        raise ValueError("This testnet API key does not have trading permission.")
    cipher = _cipher()
    now = int(time.time())
    conn = _connect()
    try:
        conn.execute(
            """INSERT INTO exchange_testnet_credentials
               (account_id,api_key_ciphertext,api_secret_ciphertext,created_at,updated_at)
               VALUES(?,?,?,?,?)
               ON CONFLICT(account_id) DO UPDATE SET
               api_key_ciphertext=excluded.api_key_ciphertext,
               api_secret_ciphertext=excluded.api_secret_ciphertext,
               updated_at=excluded.updated_at""",
            (account_id, cipher.encrypt(api_key.encode()), cipher.encrypt(api_secret.encode()), now, now),
        )
        conn.commit()
    finally:
        conn.close()
    return {"connected": True, "exchange": "binance_spot_testnet", "trading_permission": True,
            "live_trading_enabled": False, "message": "Testnet connection verified. No orders were placed."}


def testnet_status(account_id: str) -> dict:
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT api_key_ciphertext,api_secret_ciphertext FROM exchange_testnet_credentials WHERE account_id=?",
            (account_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return {"connected": False, "exchange": "binance_spot_testnet", "live_trading_enabled": False}
    try:
        cipher = _cipher()
        api_key = cipher.decrypt(row["api_key_ciphertext"]).decode()
        api_secret = cipher.decrypt(row["api_secret_ciphertext"]).decode()
    except (InvalidToken, ValueError, UnicodeDecodeError) as exc:
        raise RuntimeError("Stored exchange credentials cannot be decrypted; reconnect the testnet account.") from exc
    account = _signed_get(api_key, api_secret, "/api/v3/account")
    return {"connected": True, "exchange": "binance_spot_testnet",
            "trading_permission": account.get("canTrade") is True,
            "live_trading_enabled": False, "message": "Connection check only; no orders were placed."}


def disconnect_testnet(account_id: str) -> dict:
    conn = _connect()
    try:
        conn.execute("DELETE FROM exchange_testnet_credentials WHERE account_id=?", (account_id,))
        conn.commit()
    finally:
        conn.close()
    return {"connected": False, "exchange": "binance_spot_testnet", "message": "Stored testnet credentials deleted."}
