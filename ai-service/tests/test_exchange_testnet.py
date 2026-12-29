import base64
from cryptography.fernet import Fernet

from app import exchange_testnet


def test_testnet_credentials_are_encrypted_and_account_scoped(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setenv("EXCHANGE_CREDENTIALS_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setattr(exchange_testnet, "_signed_get", lambda key, secret, path: {"canTrade": True})

    result = exchange_testnet.connect_testnet("user-a", "test-api-key", "test-api-secret")
    assert result["connected"] is True
    assert result["live_trading_enabled"] is False

    conn = exchange_testnet._connect()
    try:
        row = conn.execute(
            "SELECT api_key_ciphertext,api_secret_ciphertext FROM exchange_testnet_credentials WHERE account_id=?",
            ("user-a",),
        ).fetchone()
        assert b"test-api-key" not in row["api_key_ciphertext"]
        assert b"test-api-secret" not in row["api_secret_ciphertext"]
    finally:
        conn.close()

    assert exchange_testnet.testnet_status("user-b")["connected"] is False
    assert exchange_testnet.testnet_status("user-a")["connected"] is True
    exchange_testnet.disconnect_testnet("user-a")
    assert exchange_testnet.testnet_status("user-a")["connected"] is False


def test_testnet_connection_rejects_key_without_trade_permission(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPER_TRADING_DB_PATH", str(tmp_path / "paper.sqlite3"))
    monkeypatch.setenv("EXCHANGE_CREDENTIALS_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setattr(exchange_testnet, "_signed_get", lambda key, secret, path: {"canTrade": False})

    try:
        exchange_testnet.connect_testnet("user-a", "api-key", "api-secret")
    except ValueError as exc:
        assert "trading permission" in str(exc)
    else:
        raise AssertionError("A key without trading permission must be rejected.")
