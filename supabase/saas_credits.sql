-- SparkTools AI subscription entitlements and atomic credit ledger.
-- Apply once in Supabase SQL Editor before enabling credit enforcement.
-- Paid plan status is NOT activated by checkout in this migration; only a verified
-- payment webhook should ever assign a paid plan in a future payment integration.

create table if not exists public.app_entitlements (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','pro','business')),
  status text not null default 'active' check (status in ('active','past_due','cancelled','suspended')),
  monthly_credits integer not null default 100 check (monthly_credits >= 0),
  credits_remaining integer not null default 100 check (credits_remaining >= 0),
  period_start timestamptz not null default date_trunc('month', now()),
  period_end timestamptz not null default (date_trunc('month', now()) + interval '1 month'),
  provider text,
  provider_customer_id text,
  provider_subscription_id text unique,
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  request_id uuid,
  amount integer not null,
  balance_after integer not null,
  kind text not null check (kind in ('monthly_grant','generation_debit','generation_refund','admin_adjustment')),
  description text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, request_id, kind)
);
create index if not exists credit_transactions_user_created_idx on public.credit_transactions(user_id, created_at desc);

alter table public.app_entitlements enable row level security;
alter table public.credit_transactions enable row level security;
revoke all on public.app_entitlements from anon, authenticated;
revoke all on public.credit_transactions from anon, authenticated;
grant all on public.app_entitlements to service_role;
grant all on public.credit_transactions to service_role;

-- Give every existing account the Free plan without resetting or modifying generations.
insert into public.app_entitlements(user_id, plan, status, monthly_credits, credits_remaining)
select id, 'free', 'active', 100, 100 from public.app_users
on conflict (user_id) do nothing;

create or replace function public.reserve_ai_credit(p_user_id uuid, p_request_id uuid)
returns table(allowed boolean, plan text, credits_remaining integer, monthly_credits integer, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  entitlement public.app_entitlements%rowtype;
  grant_amount integer;
begin
  insert into public.app_entitlements(user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into entitlement
  from public.app_entitlements
  where user_id = p_user_id
  for update;

  if entitlement.status <> 'active' then
    return query select false, entitlement.plan, entitlement.credits_remaining, entitlement.monthly_credits, 'subscription_inactive';
    return;
  end if;

  if now() >= entitlement.period_end then
    -- Free credits renew automatically. Paid plans must be renewed by a verified
    -- payment event or an explicit administrator action; never silently renew paid access.
    if entitlement.plan <> 'free' then
      update public.app_entitlements
        set status = 'past_due', credits_remaining = 0, updated_at = now()
        where user_id = p_user_id
        returning * into entitlement;
      return query select false, entitlement.plan, entitlement.credits_remaining, entitlement.monthly_credits, 'subscription_expired';
      return;
    end if;
    grant_amount := entitlement.monthly_credits;
    update public.app_entitlements
      set credits_remaining = grant_amount,
          period_start = date_trunc('month', now()),
          period_end = date_trunc('month', now()) + interval '1 month',
          updated_at = now()
      where user_id = p_user_id
      returning * into entitlement;
    insert into public.credit_transactions(user_id, amount, balance_after, kind, description)
    values (p_user_id, grant_amount, grant_amount, 'monthly_grant', 'Monthly credit renewal');
  end if;

  if entitlement.credits_remaining < 1 then
    return query select false, entitlement.plan, entitlement.credits_remaining, entitlement.monthly_credits, 'insufficient_credits';
    return;
  end if;

  update public.app_entitlements
    set credits_remaining = credits_remaining - 1, updated_at = now()
    where user_id = p_user_id
    returning * into entitlement;

  insert into public.credit_transactions(user_id, request_id, amount, balance_after, kind, description)
  values (p_user_id, p_request_id, -1, entitlement.credits_remaining, 'generation_debit', 'AI generation');

  return query select true, entitlement.plan, entitlement.credits_remaining, entitlement.monthly_credits, null::text;
end;
$$;

create or replace function public.refund_ai_credit(p_user_id uuid, p_request_id uuid)
returns table(refunded boolean, credits_remaining integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  entitlement public.app_entitlements%rowtype;
begin
  select * into entitlement from public.app_entitlements where user_id = p_user_id for update;
  if not found then
    return query select false, 0;
    return;
  end if;

  if exists (
    select 1 from public.credit_transactions
    where user_id = p_user_id and request_id = p_request_id and kind = 'generation_refund'
  ) then
    return query select false, entitlement.credits_remaining;
    return;
  end if;

  if not exists (
    select 1 from public.credit_transactions
    where user_id = p_user_id and request_id = p_request_id and kind = 'generation_debit'
  ) then
    return query select false, entitlement.credits_remaining;
    return;
  end if;

  update public.app_entitlements
    set credits_remaining = least(monthly_credits, credits_remaining + 1), updated_at = now()
    where user_id = p_user_id
    returning * into entitlement;

  insert into public.credit_transactions(user_id, request_id, amount, balance_after, kind, description)
  values (p_user_id, p_request_id, 1, entitlement.credits_remaining, 'generation_refund', 'Refund for unsuccessful AI generation');

  return query select true, entitlement.credits_remaining;
end;
$$;

create or replace function public.admin_adjust_ai_credits(p_user_id uuid, p_amount integer, p_description text)
returns table(plan text, credits_remaining integer, monthly_credits integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  entitlement public.app_entitlements%rowtype;
begin
  if p_amount = 0 or abs(p_amount) > 100000 then
    raise exception 'Credit adjustment must be between -100000 and 100000 and cannot be zero';
  end if;
  insert into public.app_entitlements(user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.app_entitlements
    set credits_remaining = greatest(0, credits_remaining + p_amount), updated_at = now()
    where user_id = p_user_id
    returning * into entitlement;
  insert into public.credit_transactions(user_id, amount, balance_after, kind, description)
  values (p_user_id, p_amount, entitlement.credits_remaining, 'admin_adjustment', left(coalesce(p_description, 'Admin credit adjustment'), 240));
  return query select entitlement.plan, entitlement.credits_remaining, entitlement.monthly_credits;
end;
$$;

revoke all on function public.reserve_ai_credit(uuid, uuid) from public, anon, authenticated;
revoke all on function public.refund_ai_credit(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_adjust_ai_credits(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.reserve_ai_credit(uuid, uuid) to service_role;
grant execute on function public.refund_ai_credit(uuid, uuid) to service_role;
grant execute on function public.admin_adjust_ai_credits(uuid, integer, text) to service_role;


create or replace function public.admin_set_ai_plan(p_user_id uuid, p_plan text, p_status text default 'active')
returns table(plan text, status text, monthly_credits integer, credits_remaining integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  entitlement public.app_entitlements%rowtype;
  allowance integer;
begin
  if p_plan not in ('free','pro','business') or p_status not in ('active','past_due','cancelled','suspended') then
    raise exception 'Invalid plan or subscription status';
  end if;
  allowance := case p_plan when 'free' then 100 when 'pro' then 2000 when 'business' then 6000 end;
  insert into public.app_entitlements(user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.app_entitlements
    set plan = p_plan,
        status = p_status,
        monthly_credits = allowance,
        credits_remaining = case when p_status = 'active' then allowance else credits_remaining end,
        period_start = date_trunc('month', now()),
        period_end = date_trunc('month', now()) + interval '1 month',
        updated_at = now()
    where user_id = p_user_id
    returning * into entitlement;
  insert into public.credit_transactions(user_id, amount, balance_after, kind, description)
  values (p_user_id, entitlement.credits_remaining, entitlement.credits_remaining, 'admin_adjustment', 'Admin plan assignment: ' || p_plan || ' (' || p_status || ')');
  return query select entitlement.plan, entitlement.status, entitlement.monthly_credits, entitlement.credits_remaining;
end;
$$;
revoke all on function public.admin_set_ai_plan(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_ai_plan(uuid, text, text) to service_role;


-- Automatically provision the Free entitlement for accounts registered after migration.
create or replace function public.create_default_ai_entitlement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.app_entitlements(user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists app_users_create_ai_entitlement on public.app_users;
create trigger app_users_create_ai_entitlement
after insert on public.app_users
for each row execute function public.create_default_ai_entitlement();
