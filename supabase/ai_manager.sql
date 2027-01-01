-- AI_HUB multi-agent task orchestration foundation.
-- Run this migration in the Supabase SQL editor after custom_auth.sql.

create extension if not exists pgcrypto;

create table if not exists public.ai_manager_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 160),
  description text not null default '' check (char_length(description) <= 12000),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'queued' check (status in ('queued','in_progress','review','fixing','completed','blocked','cancelled')),
  current_stage text not null default 'intake',
  acceptance_criteria jsonb not null default '[]'::jsonb,
  final_report text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_manager_work_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ai_manager_tasks(id) on delete cascade,
  role_key text not null check (role_key in ('main_manager','sub_manager','implementation','testing','review','feedback_fix','verification','ai_summary')),
  title text not null,
  status text not null default 'queued' check (status in ('queued','in_progress','passed','changes_requested','blocked','skipped')),
  assigned_agent text not null,
  instructions text not null default '',
  result text,
  evidence jsonb not null default '[]'::jsonb,
  attempt integer not null default 1 check (attempt > 0),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(task_id, role_key, attempt)
);

alter table public.ai_manager_work_items drop constraint if exists ai_manager_work_items_role_key_check;
alter table public.ai_manager_work_items add constraint ai_manager_work_items_role_key_check
  check (role_key in ('main_manager','sub_manager','implementation','testing','review','feedback_fix','verification','ai_summary'));

-- Add the new final-summary stage to existing unfinished tasks without duplicating it.
insert into public.ai_manager_work_items (task_id, role_key, title, status, assigned_agent, instructions)
select t.id, 'ai_summary', 'AI Summary — final owner report', 'queued', 'AI Summary Analyst',
       'Summarize recorded workflow results and evidence. Separate completed work, verified tests, unverified claims, blockers and next actions.'
from public.ai_manager_tasks t
where t.status not in ('completed', 'cancelled')
  and not exists (
    select 1 from public.ai_manager_work_items w
    where w.task_id = t.id and w.role_key = 'ai_summary'
  );

create table if not exists public.ai_manager_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ai_manager_tasks(id) on delete cascade,
  work_item_id uuid references public.ai_manager_work_items(id) on delete set null,
  actor_role text not null,
  event_type text not null,
  message text not null check (char_length(message) <= 4000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_manager_tasks_owner_created_idx on public.ai_manager_tasks(user_id, created_at desc);
create index if not exists ai_manager_work_items_task_idx on public.ai_manager_work_items(task_id, created_at);
create index if not exists ai_manager_events_task_idx on public.ai_manager_events(task_id, created_at);

alter table public.ai_manager_tasks enable row level security;
alter table public.ai_manager_work_items enable row level security;
alter table public.ai_manager_events enable row level security;
revoke all on public.ai_manager_tasks from anon, authenticated;
revoke all on public.ai_manager_work_items from anon, authenticated;
revoke all on public.ai_manager_events from anon, authenticated;
grant all on public.ai_manager_tasks to service_role;
grant all on public.ai_manager_work_items to service_role;
grant all on public.ai_manager_events to service_role;
