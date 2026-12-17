-- Custom application auth (no Supabase Auth required).
-- Run this in Supabase SQL Editor before enabling the app changes.
-- Existing generation ownership is preserved by reusing auth.users UUIDs.

create extension if not exists pgcrypto;

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text,
  created_at timestamptz not null default now()
);

-- Preserve existing account IDs so existing generation history can keep its owner.
insert into public.app_users (id, email, created_at)
select id, lower(email), coalesce(created_at, now())
from auth.users
where email is not null
on conflict (id) do nothing;

create unique index if not exists app_users_email_lower_idx on public.app_users (lower(email));

create table if not exists public.app_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists app_sessions_user_idx on public.app_sessions(user_id);
create index if not exists app_sessions_expiry_idx on public.app_sessions(expires_at);

create table if not exists public.ai_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  tool text not null check (char_length(tool) <= 40),
  prompt text not null check (char_length(prompt) <= 12000),
  result text not null check (char_length(result) <= 30000),
  created_at timestamptz not null default now()
);

alter table public.ai_generations drop constraint if exists ai_generations_user_id_fkey;
alter table public.ai_generations
  add constraint ai_generations_user_id_fkey
  foreign key (user_id) references public.app_users(id) on delete cascade;

create index if not exists ai_generations_user_created_idx
  on public.ai_generations (user_id, created_at desc);

alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.ai_generations enable row level security;

drop policy if exists "Users can read their own generations" on public.ai_generations;
drop policy if exists "Users can save their own generations" on public.ai_generations;
drop policy if exists "Users can delete their own generations" on public.ai_generations;

revoke all on public.app_users from anon, authenticated;
revoke all on public.app_sessions from anon, authenticated;
revoke all on public.ai_generations from anon, authenticated;
grant all on public.app_users to service_role;
grant all on public.app_sessions to service_role;
grant all on public.ai_generations to service_role;
