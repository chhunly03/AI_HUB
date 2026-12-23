from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import websockets
from aiokafka import AIOKafkaProducer
from aiokafka.admin import AIOKafkaAdminClient, NewTopic
from aiokafka.errors import TopicAlreadyExistsError

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
log = logging.getLogger("sparktools-market-stream")

TOPIC = "market.candles"
ALLOWED = {"1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"}


def configured_pairs() -> list[tuple[str, str]]:
    symbols = [item.strip().upper() for item in os.getenv("BINANCE_STREAM_SYMBOLS", "BTCUSDT,ETHUSDT").split(",") if item.strip()]
    intervals = [item.strip() for item in os.getenv("BINANCE_STREAM_TIMEFRAMES", "1s,1m,3m,5m,15m,30m,1h,2h,4h,6h,8h,12h,1d,3d,1w,1M").split(",") if item.strip()]
    return [(symbol, interval) for symbol in symbols for interval in intervals if interval in ALLOWED and symbol.isalnum()]


def make_event(symbol: str, interval: str, row: list, event_time: int | None = None) -> dict:
    return {
        "type": "candle",
        "exchange": "Binance",
        "symbol": symbol,
        "timeframe": interval,
        "event_time": event_time or int(time.time() * 1000),
        "candle": {
            "time": int(row[0]) // 1000,
            "open": float(row[1]),
            "high": float(row[2]),
            "low": float(row[3]),
            "close": float(row[4]),
            "volume": float(row[5]),
            "closed": int(row[6]) <= int(time.time() * 1000),
        },
    }


async def ensure_topic(bootstrap: str) -> None:
    admin = AIOKafkaAdminClient(bootstrap_servers=bootstrap, request_timeout_ms=15000)
    await admin.start()
    try:
        await admin.create_topics([NewTopic(name=TOPIC, num_partitions=6, replication_factor=1)])
        log.info("Created Kafka topic %s", TOPIC)
    except TopicAlreadyExistsError:
        log.info("Kafka topic %s already exists", TOPIC)
    finally:
        await admin.close()


async def publish(producer: AIOKafkaProducer, event: dict) -> None:
    key = f"{event['symbol']}:{event['timeframe']}".encode()
    await producer.send_and_wait(TOPIC, key=key, value=event)


async def consume_socket(producer: AIOKafkaProducer, pairs: list[tuple[str, str]]) -> None:
    streams = [f"{symbol.lower()}@kline_{interval}" for symbol, interval in pairs]
    query = urlencode({"streams": "/".join(streams)})
    urls = [
        "wss://data-stream.binance.vision:443/stream?" + query,
        "wss://stream.binance.com:443/stream?" + query,
        "wss://stream.binance.com:9443/stream?" + query,
    ]
    last_error = None
    for url in urls:
        try:
            log.info("Trying Binance WebSocket host %s", url.split("/")[2])
            async with websockets.connect(
                url, open_timeout=8, ping_interval=20, ping_timeout=20,
                close_timeout=5, max_queue=2048,
            ) as socket:
                log.info("Connected to Binance live WebSocket")
                async for raw in socket:
                    try:
                        payload = json.loads(raw).get("data", {})
                        kline = payload.get("k")
                        if not kline:
                            continue
                        symbol = str(kline["s"]).upper()
                        interval = str(kline["i"])
                        event = {
                            "type": "candle", "exchange": "Binance",
                            "symbol": symbol, "timeframe": interval,
                            "event_time": int(payload.get("E", 0)),
                            "candle": {
                                "time": int(kline["t"]) // 1000,
                                "open": float(kline["o"]), "high": float(kline["h"]),
                                "low": float(kline["l"]), "close": float(kline["c"]),
                                "volume": float(kline["v"]), "closed": bool(kline["x"]),
                            },
                        }
                        await publish(producer, event)
                    except (ValueError, TypeError, KeyError, json.JSONDecodeError):
                        log.warning("Ignoring malformed Binance WebSocket event")
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            last_error = exc
            log.warning("Binance WebSocket host failed: %s: %s", url.split("/")[2], exc)
    raise ConnectionError(f"All Binance WebSocket endpoints failed: {last_error}")


def fetch_rest_candle(symbol: str, interval: str) -> list | None:
    path = "/api/v3/klines?" + urlencode({"symbol": symbol, "interval": interval, "limit": 2})
    for host in ("https://data-api.binance.vision", "https://api.binance.com"):
        try:
            request = Request(host + path, headers={"User-Agent": "SparkToolsAI/1.0", "Accept": "application/json"})
            with urlopen(request, timeout=5) as response:
                rows = json.loads(response.read().decode("utf-8"))
            if isinstance(rows, list) and rows:
                return rows[-1]
        except Exception as exc:
            log.debug("REST source %s failed for %s %s: %s", host, symbol, interval, exc)
    return None


async def poll_rest(producer: AIOKafkaProducer, pairs: list[tuple[str, str]]) -> None:
    log.warning("Using Binance REST polling fallback; WebSocket handshake is unavailable")
    last_sent: dict[str, tuple] = {}
    semaphore = asyncio.Semaphore(4)

    async def poll_one(symbol: str, interval: str) -> None:
        async with semaphore:
            row = await asyncio.to_thread(fetch_rest_candle, symbol, interval)
        if not row:
            return
        fingerprint = tuple(row[:6])
        key = f"{symbol}:{interval}"
        if last_sent.get(key) == fingerprint:
            return
        event = make_event(symbol, interval, row)
        await publish(producer, event)
        last_sent[key] = fingerprint

    while True:
        await asyncio.gather(*(poll_one(symbol, interval) for symbol, interval in pairs))
        await asyncio.sleep(3)


async def run() -> None:
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092")
    pairs = configured_pairs()
    if not pairs:
        raise RuntimeError("No valid Binance symbols/timeframes configured.")
    await ensure_topic(bootstrap)
    producer = AIOKafkaProducer(
        bootstrap_servers=bootstrap,
        value_serializer=lambda value: json.dumps(value, separators=(",", ":")).encode("utf-8"),
        compression_type="gzip",
        acks="all",
    )
    await producer.start()
    log.info("Market producer ready; publishing %s symbol/timeframe streams", len(pairs))
    try:
        while True:
            try:
                await consume_socket(producer, pairs)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning("Live WebSocket unavailable: %s", exc)
                try:
                    await asyncio.wait_for(poll_rest(producer, pairs), timeout=20)
                except asyncio.TimeoutError:
                    log.info("Retrying Binance WebSocket after REST fallback window")
    finally:
        await producer.stop()


if __name__ == "__main__":
    asyncio.run(run())
