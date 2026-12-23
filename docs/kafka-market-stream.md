# Kafka real-time market pipeline

## Local architecture

Binance combined WebSocket kline streams -> Python Kafka producer -> Kafka topic market.candles -> FastAPI Kafka consumer -> Next.js SSE proxy -> Lightweight Charts.

The worker publishes updates for configured symbols/timeframes. The chart subscribes only to its selected symbol/timeframe. Binance remains the upstream exchange; Kafka buffers and distributes updates inside the application. Kafka does not reduce Binance exchange/network latency.

## Start locally (Windows)

1. Install Docker Desktop and ensure its Linux container engine is running.
2. From the repository root, create or update .env.local and set:

    FUTURE_ZONES_AI_URL=http://localhost:8000

3. Start Kafka, the Binance producer and FastAPI:

    cd D:\\AI_HUB
    docker compose up -d --build kafka market-stream ai-service
    docker compose ps

4. Start Next.js in another PowerShell terminal:

    cd D:\\AI_HUB
    npm run dev

5. Open the trading page, choose Crypto, BTCUSDT and 5m. The chart status should say Kafka · Binance live stream · 5m when Kafka is active. If Kafka is unavailable, the browser temporarily falls back to Binance WebSocket and retries Kafka.

Useful checks:
- Kafka: docker compose logs -f kafka
- Binance producer: docker compose logs -f market-stream
- FastAPI: http://localhost:8000/health
- SSE: http://localhost:3000/api/trading/stream?symbol=BTCUSDT&timeframe=5m (keep the browser tab open)
- Stop: docker compose down

Do not run the local Python virtual-environment Uvicorn process on port 8000 at the same time as the Compose ai-service. Use either Docker Compose for the full stack or run FastAPI separately with Kafka reachable and dependencies installed.

## Configuration
- BINANCE_STREAM_SYMBOLS: comma-separated Binance spot symbols (Compose default: BTCUSDT, ETHUSDT, BNBUSDT, SOLUSDT).
- BINANCE_STREAM_TIMEFRAMES: comma-separated kline intervals.
- KAFKA_BOOTSTRAP_SERVERS: internal broker address; Compose uses kafka:9092.
- Topic: market.candles; record key is SYMBOL:TIMEFRAME.

The included Compose topology is a single-node local development broker, not a production Kafka cluster. Before production, deploy secured multi-broker Kafka, configure TLS/SASL, topic replication/retention, monitoring, consumer limits and a persistent market-stream worker. Vercel serverless functions should not be long-lived Kafka consumers; deploy the stream API/consumer on a persistent service reachable privately from the web app.

The stream carries public market data only. It does not place broker orders or execute trades.
