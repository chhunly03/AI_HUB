-- Cloud chat history for SparkTools AI's custom app_users authentication.
-- Run this migration in Supabase SQL Editor before enabling cloud chat sync.
create table if not exists public.cloud_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  title text not null default 'New conversation' check (char_length(title) <= 80),
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cloud_chat_messages_is_array check (jsonb_typeof(messages) = 'array')
);

create index if not exists cloud_chat_sessions_user_updated_idx
  on public.cloud_chat_sessions (user_id, updated_at desc);

alter table public.cloud_chat_sessions enable row level security;
-- Browser roles cannot access this table. The application server verifies its
-- HTTP-only custom session and uses the Supabase service-role key for CRUD.
revoke all on public.cloud_chat_sessions from anon, authenticated;
grant all on public.cloud_chat_sessions to service_role;
