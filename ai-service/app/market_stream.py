from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import random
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


def _valid_candle(open_price: float, high: float, low: float, close: float, volume: float) -> bool:
    import math
    values = (open_price, high, low, close, volume)
    return (
        all(math.isfinite(value) for value in values)
        and min(open_price, high, low, close) > 0
        and volume >= 0
        and high >= max(open_price, close, low)
        and low <= min(open_price, close, high)
    )


def make_event(symbol: str, interval: str, row: list, event_time: int | None = None) -> dict:
    open_price, high, low, close, volume = map(float, row[1:6])
    if not _valid_candle(open_price, high, low, close, volume):
        raise ValueError(f"Invalid OHLCV candle for {symbol} {interval}")
    return {
        "type": "candle",
        "exchange": "Binance",
        "source": "rest",
        "ingested_at": int(time.time() * 1000),
        "symbol": symbol,
        "timeframe": interval,
        "event_time": event_time or int(time.time() * 1000),
        "candle": {
            "time": int(row[0]) // 1000,
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": volume,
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
                        prices = tuple(float(kline[key]) for key in ("o", "h", "l", "c", "v"))
                        if not _valid_candle(*prices):
                            log.warning("Ignoring invalid OHLCV event for %s %s", symbol, interval)
                            continue
                        event = {
                            "type": "candle", "exchange": "Binance",
                            "source": "websocket", "ingested_at": int(time.time() * 1000),
                            "symbol": symbol, "timeframe": interval,
                            "event_time": int(payload.get("E", 0)),
                            "candle": {
                                "time": int(kline["t"]) // 1000,
                                "open": prices[0], "high": prices[1],
                                "low": prices[2], "close": prices[3],
                                "volume": prices[4], "closed": bool(kline["x"]),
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
    semaphore = asyncio.Semaphore(max(1, int(os.getenv("BINANCE_REST_CONCURRENCY", "4"))))
    poll_seconds = max(5, int(os.getenv("BINANCE_REST_POLL_SECONDS", "15")))

    async def poll_one(symbol: str, interval: str) -> None:
        async with semaphore:
            row = await asyncio.to_thread(fetch_rest_candle, symbol, interval)
        if not row:
            return
        fingerprint = tuple(row[:6])
        key = f"{symbol}:{interval}"
        if last_sent.get(key) == fingerprint:
            return
        try:
            event = make_event(symbol, interval, row)
            await publish(producer, event)
            last_sent[key] = fingerprint
        except (ValueError, TypeError) as exc:
            log.warning("Rejected REST candle %s: %s", key, exc)

    while True:
        results = await asyncio.gather(
            *(poll_one(symbol, interval) for symbol, interval in pairs),
            return_exceptions=True,
        )
        failures = sum(isinstance(result, Exception) for result in results)
        if failures:
            log.warning("REST fallback cycle completed with %s failed pair(s)", failures)
        await asyncio.sleep(poll_seconds)


async def run() -> None:
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092")
    pairs = configured_pairs()
    if not pairs:
        raise RuntimeError("No valid Binance symbols/timeframes configured.")
    retry_seconds = max(1, int(os.getenv("MARKET_STREAM_RETRY_SECONDS", "3")))
    retry_max_seconds = max(retry_seconds, int(os.getenv("MARKET_STREAM_RETRY_MAX_SECONDS", "60")))
    backoff = retry_seconds
    while True:
        producer = AIOKafkaProducer(
            bootstrap_servers=bootstrap,
            value_serializer=lambda value: json.dumps(value, separators=(",", ":")).encode("utf-8"),
            compression_type="gzip",
            acks="all",
            request_timeout_ms=15000,
            retry_backoff_ms=1000,
        )
        try:
            log.info("Connecting market producer to Kafka at %s", bootstrap)
            await producer.start()
            await ensure_topic(bootstrap)
            log.info("Market producer ready; publishing %s symbol/timeframe streams", len(pairs))
            backoff = retry_seconds
            while True:
                try:
                    await consume_socket(producer, pairs)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("All Binance WebSocket endpoints failed; entering REST fallback: %s", exc)
                    try:
                        await asyncio.wait_for(poll_rest(producer, pairs), timeout=20)
                    except asyncio.TimeoutError:
                        log.info("REST fallback window ended; retrying Binance WebSocket")
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Market stream infrastructure failed; retrying in %s seconds", backoff)
            await asyncio.sleep(backoff + random.uniform(0, min(1.0, backoff * 0.2)))
            backoff = min(retry_max_seconds, backoff * 2)
        finally:
            try:
                await producer.stop()
            except Exception:
                log.exception("Error while stopping Kafka producer")


if __name__ == "__main__":
    asyncio.run(run())
