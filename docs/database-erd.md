# SparkTools AI — PostgreSQL ERD

This is the proposed normalized relational model. UUID primary keys, UTC `timestamptz` timestamps, foreign keys, check constraints and indexes are assumed unless stated otherwise. JSONB is reserved for versioned provider payloads or flexible user configuration, not for replacing relational ownership and lifecycle data.

## Identity and workspace

- **users** (`id PK`, `email UNIQUE`, `password_hash`, `display_name`, `status`, `created_at`, `updated_at`)
- **roles** (`id PK`, `name UNIQUE`)
- **user_roles** (`user_id FK users`, `role_id FK roles`, PK `user_id, role_id`)
- **sessions** (`id PK`, `user_id FK users`, `refresh_token_hash UNIQUE`, `expires_at`, `revoked_at`, `rotated_from_id FK sessions NULL`, `created_at`)
- **user_preferences** (`user_id PK/FK users`, `locale`, `timezone`, `default_timeframe`, `risk_percent`, `settings JSONB`, `updated_at`)
- **api_keys** (`id PK`, `user_id FK users`, `name`, `key_hash UNIQUE`, `scopes TEXT[]`, `last_used_at`, `expires_at`, `revoked_at`, `created_at`)

## Market data

- **instruments** (`id PK`, `symbol`, `display_name`, `asset_class`, `base_currency`, `quote_currency`, `exchange`, `tick_size`, `contract_size`, `pip_size`, `enabled`); unique key on provider/exchange + symbol.
- **market_prices** (`id PK`, `instrument_id FK instruments`, `provider`, `price`, `bid`, `ask`, `change_percent`, `volume`, `as_of`, `received_at`); index `instrument_id, as_of DESC`.
- **candles** (`id PK`, `instrument_id FK instruments`, `provider`, `timeframe`, `open_time`, `close_time`, `open`, `high`, `low`, `close`, `volume`, `is_complete`, `received_at`); unique `instrument_id, provider, timeframe, open_time`; index `instrument_id, timeframe, open_time DESC`.
- **indicator_results** (`id PK`, `instrument_id FK instruments`, `timeframe`, `candle_open_time`, `indicator`, `parameters JSONB`, `value JSONB`, `source_version`, `created_at`); unique on instrument/timeframe/candle/indicator/parameters hash.

## Analysis and signals

- **market_analyses** (`id PK`, `user_id FK users NULL`, `instrument_id FK instruments`, `timeframe`, `bias`, `summary`, `reasoning JSONB`, `data_as_of`, `data_source`, `is_stale`, `created_at`)
- **signals** (`id PK`, `instrument_id FK instruments`, `analysis_id FK market_analyses NULL`, `created_by FK users NULL`, `direction`, `timeframe`, `entry_min`, `entry_max`, `stop_loss`, `confidence`, `risk_reward`, `created_at`, `expires_at`, `status`, `reasoning JSONB`); check constraints on direction/status/ranges.
- **signal_targets** (`id PK`, `signal_id FK signals`, `target_number`, `price`, `created_at`); unique `signal_id, target_number`.
- **signal_events** (`id PK`, `signal_id FK signals`, `event_type`, `event_price`, `occurred_at`, `metadata JSONB`); index `signal_id, occurred_at`.
- **signal_outcomes** (`id PK`, `signal_id UNIQUE/FK signals`, `outcome`, `resolved_at`, `exit_price`, `realized_r`, `resolution_source`, `details JSONB`); only persisted verified outcomes contribute to track record.

## News and calendar

- **news_articles** (`id PK`, `provider`, `external_id`, `url`, `title`, `summary`, `published_at`, `ingested_at`, `language`, `sentiment`, `impact_level`, `ai_interpretation`); unique `provider, external_id`.
- **news_instruments** (`news_id FK news_articles`, `instrument_id FK instruments`, `relevance_score`, PK `news_id, instrument_id`).
- **economic_events** (`id PK`, `provider`, `external_id`, `country`, `currency`, `title`, `impact`, `scheduled_at`, `actual`, `forecast`, `previous`, `source_url`); unique `provider, external_id`.

## Personal workspace and conversations

- **watchlists** (`id PK`, `user_id FK users`, `name`, `is_default`, `created_at`, `updated_at`)
- **watchlist_items** (`id PK`, `watchlist_id FK watchlists`, `instrument_id FK instruments`, `sort_order`, `alert_above`, `alert_below`, `created_at`); unique `watchlist_id, instrument_id`.
- **ai_conversations** (`id PK`, `user_id FK users`, `title`, `context_instrument_id FK instruments NULL`, `created_at`, `updated_at`)
- **ai_messages** (`id PK`, `conversation_id FK ai_conversations`, `role`, `content`, `model`, `market_data_as_of`, `metadata JSONB`, `created_at`); index `conversation_id, created_at`.
- **chart_analyses** (`id PK`, `user_id FK users`, `instrument_id FK instruments NULL`, `timeframe`, `image_storage_key`, `image_sha256`, `analysis JSONB`, `created_at`).

## Performance, journal and backtesting

- **journal_trades** (`id PK`, `user_id FK users`, `instrument_id FK instruments`, `direction`, `entry_price`, `exit_price`, `stop_loss`, `take_profit`, `quantity`, `fees`, `realized_pnl`, `opened_at`, `closed_at`, `notes`, `tags TEXT[]`, `emotion`, `strategy_id FK strategies NULL`, `created_at`, `updated_at`)
- **strategies** (`id PK`, `user_id FK users NULL`, `name`, `description`, `rules JSONB`, `is_public`, `created_at`, `updated_at`)
- **backtest_jobs** (`id PK`, `user_id FK users`, `strategy_id FK strategies`, `instrument_id FK instruments`, `timeframe`, `range_start`, `range_end`, `fee_rate`, `spread_assumption`, `status`, `created_at`, `finished_at`)
- **backtest_results** (`id PK`, `job_id UNIQUE/FK backtest_jobs`, `trade_count`, `win_rate`, `profit_factor`, `max_drawdown`, `net_return`, `equity_curve JSONB`, `metrics JSONB`, `created_at`)
- **backtest_trades** (`id PK`, `job_id FK backtest_jobs`, `sequence_no`, `entry_time`, `exit_time`, `entry_price`, `exit_price`, `direction`, `fees`, `pnl`, `r_multiple`); unique `job_id, sequence_no`.

## Notifications, broker and operations

- **telegram_accounts** (`id PK`, `user_id UNIQUE/FK users`, `chat_id`, `verification_code_hash`, `verified_at`, `created_at`)
- **notification_preferences** (`user_id PK/FK users`, `telegram_enabled`, `signal_alerts`, `news_alerts`, `outcome_alerts`, `quiet_hours JSONB`)
- **notification_logs** (`id PK`, `user_id FK users`, `channel`, `event_id`, `status`, `attempts`, `last_error`, `sent_at`, `created_at`); unique `channel, event_id, user_id`.
- **broker_connections** (`id PK`, `user_id FK users`, `provider`, `environment`, `encrypted_credentials BYTEA`, `status`, `created_at`, `updated_at`).
- **trade_executions** (`id PK`, `user_id FK users`, `broker_connection_id FK broker_connections`, `signal_id FK signals NULL`, `client_order_id UNIQUE`, `broker_order_id`, `side`, `quantity`, `status`, `request JSONB`, `response JSONB`, `created_at`).
- **audit_logs** (`id PK`, `actor_user_id FK users NULL`, `action`, `resource_type`, `resource_id`, `correlation_id`, `ip_hash`, `details JSONB`, `created_at`); index `created_at DESC`, `actor_user_id, created_at DESC`.
- **system_settings** (`key PK`, `value JSONB`, `updated_by FK users NULL`, `updated_at`); secrets are references to secret-manager entries, never raw credentials.

## Relationship diagram

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : grants
  USERS ||--|| USER_PREFERENCES : configures
  USERS ||--o{ API_KEYS : owns
  INSTRUMENTS ||--o{ MARKET_PRICES : quotes
  INSTRUMENTS ||--o{ CANDLES : has
  INSTRUMENTS ||--o{ INDICATOR_RESULTS : calculates
  INSTRUMENTS ||--o{ MARKET_ANALYSES : analyzed
  USERS o|--o{ MARKET_ANALYSES : requests
  MARKET_ANALYSES o|--o{ SIGNALS : produces
  INSTRUMENTS ||--o{ SIGNALS : targets
  SIGNALS ||--o{ SIGNAL_TARGETS : defines
  SIGNALS ||--o{ SIGNAL_EVENTS : records
  SIGNALS ||--o| SIGNAL_OUTCOMES : resolves
  NEWS_ARTICLES ||--o{ NEWS_INSTRUMENTS : affects
  INSTRUMENTS ||--o{ NEWS_INSTRUMENTS : maps
  USERS ||--o{ WATCHLISTS : owns
  WATCHLISTS ||--o{ WATCHLIST_ITEMS : contains
  INSTRUMENTS ||--o{ WATCHLIST_ITEMS : tracks
  USERS ||--o{ AI_CONVERSATIONS : owns
  AI_CONVERSATIONS ||--o{ AI_MESSAGES : contains
  USERS ||--o{ CHART_ANALYSES : uploads
  USERS ||--o{ JOURNAL_TRADES : records
  USERS o|--o{ STRATEGIES : authors
  STRATEGIES ||--o{ BACKTEST_JOBS : tested
  BACKTEST_JOBS ||--o| BACKTEST_RESULTS : produces
  BACKTEST_JOBS ||--o{ BACKTEST_TRADES : contains
  USERS ||--o{ TELEGRAM_ACCOUNTS : links
  USERS ||--o{ NOTIFICATION_LOGS : receives
  USERS ||--o{ BROKER_CONNECTIONS : configures
  BROKER_CONNECTIONS ||--o{ TRADE_EXECUTIONS : executes
```

## Migration and integrity notes

1. Import existing `app_users` while preserving UUIDs and unique normalized emails.
2. Map existing cloud chat JSON messages into `ai_conversations` / `ai_messages`; preserve original IDs/timestamps where valid.
3. Preserve `ai_generations` as legacy generation history or migrate it into a dedicated history table.
4. Never import existing session token hashes as valid Spring refresh tokens without a deliberate migration design; require safe re-authentication if needed.
5. Add composite indexes for common user/time and instrument/timeframe/time queries. Partition high-volume candles and audit logs only after measured growth.
6. Use numeric/decimal database types for prices, quantities and money; do not use floating-point columns for financial values.
7. Enforce per-user ownership through service-layer authorization and repository predicates; use PostgreSQL RLS as defense in depth where suitable.
