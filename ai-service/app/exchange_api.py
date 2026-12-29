"""Internal authenticated endpoints for user-owned Binance Spot Testnet connections."""
import os
import secrets

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

router = APIRouter(prefix="/v1/exchange/testnet", tags=["exchange-testnet"])


class ConnectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    account_id: str = Field(min_length=1, max_length=128)
    api_key: str = Field(min_length=1, max_length=256)
    api_secret: str = Field(min_length=1, max_length=256)


def _authorize(key: str | None) -> None:
    expected = os.getenv("PAPER_TRADING_API_KEY", "")
    if not expected:
        raise HTTPException(status_code=503, detail="Exchange service authentication is not configured.")
    if not key or not secrets.compare_digest(key, expected):
        raise HTTPException(status_code=401, detail="Unauthorized exchange service request.")


@router.post("/connect")
def connect(request: ConnectRequest, x_paper_trading_key: str | None = Header(default=None)):
    _authorize(x_paper_trading_key)
    from app.exchange_testnet import connect_testnet
    try:
        return connect_testnet(request.account_id, request.api_key, request.api_secret)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/status")
def status(account_id: str, x_paper_trading_key: str | None = Header(default=None)):
    _authorize(x_paper_trading_key)
    from app.exchange_testnet import testnet_status
    try:
        return testnet_status(account_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.delete("/disconnect")
def disconnect(account_id: str, x_paper_trading_key: str | None = Header(default=None)):
    _authorize(x_paper_trading_key)
    from app.exchange_testnet import disconnect_testnet
    return disconnect_testnet(account_id)
