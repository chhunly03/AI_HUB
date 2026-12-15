create table if not exists public.payment_reviews (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 customer_name text not null,
 transaction_reference text not null,
 receipt_path text,
 amount numeric(10,2) not null default 2,
 currency text not null default 'USD',
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reviewed_by_telegram_id text,
 reviewed_by_admin_user_id uuid references auth.users(id),
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.payment_reviews add column if not exists reviewed_by_admin_user_id uuid references auth.users(id);
alter table public.payment_reviews add column if not exists receipt_path text;

-- Private bucket: only server routes using the Supabase service-role key access receipts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
alter table public.payment_reviews enable row level security;
drop policy if exists "users_read_own_payment_reviews" on public.payment_reviews;
create policy "users_read_own_payment_reviews" on public.payment_reviews for select using (auth.uid() = user_id);

create table if not exists public.subscriptions (
 user_id uuid primary key references auth.users(id) on delete cascade,
 status text not null default 'trial' check(status in ('trial','active','expired','rejected')),
 plan text not null default 'free',
 paid_until timestamptz,
 updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
drop policy if exists "users_read_own_subscription" on public.subscriptions;
create policy "users_read_own_subscription" on public.subscriptions for select using (auth.uid() = user_id);

create table if not exists public.ai_usage_daily (
 user_id uuid not null references auth.users(id) on delete cascade,
 usage_date date not null default (now() at time zone 'utc')::date,
 request_count integer not null default 0,
 primary key(user_id, usage_date)
);
alter table public.ai_usage_daily enable row level security;

-- Query indexes for admin queues, customer history, and expiring subscriptions.
create index if not exists payment_reviews_user_created_idx
  on public.payment_reviews (user_id, created_at desc);
create index if not exists payment_reviews_pending_created_idx
  on public.payment_reviews (created_at desc)
  where status = 'pending';
create index if not exists subscriptions_active_paid_until_idx
  on public.subscriptions (paid_until)
  where status = 'active';
drop policy if exists "users_read_own_usage" on public.ai_usage_daily;
create policy "users_read_own_usage" on public.ai_usage_daily for select using (auth.uid() = user_id);

create or replace function public.consume_ai_request(p_user_id uuid, p_limit integer)
returns table(allowed boolean, used integer)
language plpgsql security definer set search_path = public
as $$
declare current_count integer;
begin
 insert into public.ai_usage_daily(user_id, usage_date, request_count)
 values(p_user_id, (now() at time zone 'utc')::date, 0)
 on conflict(user_id, usage_date) do nothing;
 select request_count into current_count from public.ai_usage_daily
 where user_id=p_user_id and usage_date=(now() at time zone 'utc')::date
 for update;
 if current_count >= p_limit then return query select false, current_count;
 else
  update public.ai_usage_daily set request_count=request_count+1
  where user_id=p_user_id and usage_date=(now() at time zone 'utc')::date
  returning request_count into current_count;
  return query select true, current_count;
 end if;
end;
$$;
revoke all on function public.consume_ai_request(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_request(uuid, integer) to service_role;

-- Apply a payment decision and entitlement change in one database transaction.
create or replace function public.review_payment(
  p_payment_id uuid,
  p_action text,
  p_admin_user_id uuid default null,
  p_telegram_user_id text default null
)
returns table(review_status text, premium_until timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  payment_user_id uuid;
  decision_time timestamptz := now();
  expiry timestamptz;
  new_status text;
begin
  if p_action is null or p_action not in ('approve', 'reject') then
    raise exception 'Invalid review action';
  end if;

  update public.payment_reviews
  set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
      reviewed_by_admin_user_id = p_admin_user_id,
      reviewed_by_telegram_id = p_telegram_user_id,
      reviewed_at = decision_time
  where id = p_payment_id and status = 'pending'
  returning user_id, status into payment_user_id, new_status;

  if payment_user_id is null then
    raise exception 'Payment already reviewed or not found';
  end if;

  expiry := case when p_action = 'approve' then decision_time + interval '30 days' else null end;

  insert into public.subscriptions(user_id, status, plan, paid_until, updated_at)
  values (
    payment_user_id,
    case when p_action = 'approve' then 'active' else 'trial' end,
    case when p_action = 'approve' then 'premium' else 'free' end,
    expiry,
    decision_time
  )
  on conflict (user_id) do update set
    status = excluded.status,
    plan = excluded.plan,
    paid_until = excluded.paid_until,
    updated_at = excluded.updated_at;

  return query select new_status, expiry;
end;
$$;

revoke all on function public.review_payment(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.review_payment(uuid, text, uuid, text) to service_role;


-- Refund a free request when the upstream AI provider fails or times out.
create or replace function public.refund_ai_request(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  remaining integer;
begin
  update public.ai_usage_daily
  set request_count = greatest(request_count - 1, 0)
  where user_id = p_user_id
    and usage_date = (now() at time zone 'utc')::date
  returning request_count into remaining;

  return coalesce(remaining, 0);
end;
$$;

revoke all on function public.refund_ai_request(uuid) from public, anon, authenticated;
grant execute on function public.refund_ai_request(uuid) to service_role;
