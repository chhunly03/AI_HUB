from __future__ import annotations

import asyncio
import json
import logging
import os
from urllib.parse import urlencode

import websockets
from aiokafka import AIOKafkaProducer

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
log = logging.getLogger("sparktools-market-stream")


def stream_names() -> list[str]:
    symbols = [item.strip().lower() for item in os.getenv("BINANCE_STREAM_SYMBOLS", "BTCUSDT,ETHUSDT").split(",") if item.strip()]
    intervals = [item.strip() for item in os.getenv("BINANCE_STREAM_TIMEFRAMES", "1m,5m,15m,1h").split(",") if item.strip()]
    allowed = {"1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d"}
    return [f"{symbol}@kline_{interval}" for symbol in symbols for interval in intervals if interval in allowed]


async def run() -> None:
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092")
    producer = AIOKafkaProducer(
        bootstrap_servers=bootstrap,
        value_serializer=lambda value: json.dumps(value, separators=(",", ":")).encode("utf-8"),
        compression_type="gzip",
        acks="all",
    )
    await producer.start()
    streams = stream_names()
    if not streams:
        raise RuntimeError("No Binance market streams configured.")
    url = "wss://stream.binance.com:9443/stream?" + urlencode({"streams": "/".join(streams)})
    log.info("Connecting to Binance combined streams: %s", len(streams))
    try:
        while True:
            try:
                async with websockets.connect(url, ping_interval=20, ping_timeout=20, close_timeout=5, max_queue=2048) as socket:
                    log.info("Connected to Binance market WebSocket")
                    async for raw in socket:
                        try:
                            message = json.loads(raw)
                            payload = message.get("data", {})
                            kline = payload.get("k", {})
                            if not kline:
                                continue
                            symbol = str(kline.get("s", "")).upper()
                            timeframe = str(kline.get("i", ""))
                            event = {
                                "type": "candle",
                                "exchange": "Binance",
                                "symbol": symbol,
                                "timeframe": timeframe,
                                "event_time": int(payload.get("E", 0)),
                                "candle": {
                                    "time": int(kline["t"]) // 1000,
                                    "open": float(kline["o"]),
                                    "high": float(kline["h"]),
                                    "low": float(kline["l"]),
                                    "close": float(kline["c"]),
                                    "volume": float(kline["v"]),
                                    "closed": bool(kline["x"]),
                                },
                            }
                            await producer.send_and_wait("market.candles", key=f"{symbol}:{timeframe}".encode(), value=event)
                        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
                            log.warning("Ignoring malformed Binance market event")
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning("Binance stream disconnected: %s; reconnecting shortly", exc)
                await asyncio.sleep(2)
    finally:
        await producer.stop()


if __name__ == "__main__":
    asyncio.run(run())
