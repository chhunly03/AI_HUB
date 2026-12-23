-- Future Trade Zones: persist detected zones and immutable zone lifecycle events.
-- Run after the existing custom auth migration. Existing user IDs are not modified.
create extension if not exists pgcrypto;

create table if not exists public.trade_zones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.app_users(id) on delete cascade,
  symbol text not null,
  market text not null check (market in ('gold','forex','crypto','oil')),
  timeframe text not null check (timeframe in ('5m','15m','1h','4h','1d')),
  zone_type text not null check (zone_type in ('supply','demand','support','resistance','order_block_bullish','order_block_bearish','fvg_bullish','fvg_bearish','breaker_block','mitigation_block','buy_side_liquidity','sell_side_liquidity')),
  lower_price numeric(28,10) not null,
  upper_price numeric(28,10) not null,
  strength_score smallint not null check (strength_score between 0 and 100),
  status text not null check (status in ('Active','Tested','Mitigated','Invalidated','Expired')),
  origin_time timestamptz not null,
  detected_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  source text not null,
  evidence jsonb not null default '[]'::jsonb,
  touches integer not null default 0 check (touches >= 0),
  constraint trade_zones_price_order check (lower_price < upper_price)
);
create index if not exists idx_trade_zones_lookup on public.trade_zones(symbol,timeframe,status,last_seen_at desc);
create index if not exists idx_trade_zones_user on public.trade_zones(user_id,detected_at desc);

create table if not exists public.trade_zone_events (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.trade_zones(id) on delete cascade,
  event_type text not null check (event_type in ('created','tested','mitigated','invalidated','expired','liquidity_sweep','bos','choch','fvg_created','fvg_filled','price_entered')),
  event_time timestamptz not null default now(),
  price numeric(28,10),
  candle_time timestamptz,
  details jsonb not null default '{}'::jsonb,
  dedupe_key text unique
);
create index if not exists idx_trade_zone_events_zone_time on public.trade_zone_events(zone_id,event_time desc);

-- RLS is enabled; the Spring service role owns writes after authentication/authorization.
alter table public.trade_zones enable row level security;
alter table public.trade_zone_events enable row level security;
drop policy if exists trade_zones_owner_read on public.trade_zones;
create policy trade_zones_owner_read on public.trade_zones for select using (user_id is null or user_id = auth.uid());
drop policy if exists trade_zone_events_owner_read on public.trade_zone_events;
create policy trade_zone_events_owner_read on public.trade_zone_events for select using (
  exists (select 1 from public.trade_zones z where z.id = zone_id and (z.user_id is null or z.user_id = auth.uid()))
);
