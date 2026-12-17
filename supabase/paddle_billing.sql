-- Paddle billing event ledger and entitlement mutations.
-- Apply this migration in Supabase before configuring Paddle webhooks.
create table if not exists public.paddle_webhook_events (
  event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);
alter table public.paddle_webhook_events enable row level security;
revoke all on public.paddle_webhook_events from anon, authenticated;
grant all on public.paddle_webhook_events to service_role;

create or replace function public.apply_paddle_paid_event(
  p_event_id text,
  p_user_id uuid,
  p_plan text,
  p_customer_id text,
  p_subscription_id text,
  p_period_start timestamptz,
  p_period_end timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  allowance integer;
  current_balance integer;
begin
  if p_plan not in ('pro','business') then raise exception 'Invalid paid plan'; end if;
  if p_event_id is null or p_event_id = '' or p_customer_id is null or p_subscription_id is null then
    raise exception 'Missing Paddle event metadata';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end <= p_period_start then
    raise exception 'Invalid billing period';
  end if;
  allowance := case p_plan when 'pro' then 2000 when 'business' then 6000 end;

  insert into public.paddle_webhook_events(event_id,event_type)
  values (p_event_id,'transaction.completed')
  on conflict (event_id) do nothing;
  if not found then return false; end if;

  insert into public.app_entitlements(
    user_id,plan,status,monthly_credits,credits_remaining,period_start,period_end,
    provider,provider_customer_id,provider_subscription_id,updated_at
  ) values (
    p_user_id,p_plan,'active',allowance,allowance,p_period_start,p_period_end,
    'paddle',p_customer_id,p_subscription_id,now()
  )
  on conflict (user_id) do update set
    plan=excluded.plan,
    status='active',
    monthly_credits=excluded.monthly_credits,
    credits_remaining=excluded.monthly_credits,
    period_start=excluded.period_start,
    period_end=excluded.period_end,
    provider='paddle',
    provider_customer_id=excluded.provider_customer_id,
    provider_subscription_id=excluded.provider_subscription_id,
    updated_at=now()
  returning credits_remaining into current_balance;

  insert into public.credit_transactions(user_id,amount,balance_after,kind,description)
  values (p_user_id,allowance,current_balance,'monthly_grant','Paddle subscription payment confirmed');
  return true;
end;
$$;

create or replace function public.apply_paddle_status_event(
  p_event_id text,
  p_subscription_id text,
  p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('cancelled','past_due') then raise exception 'Invalid Paddle status'; end if;
  insert into public.paddle_webhook_events(event_id,event_type)
  values (p_event_id,'subscription.' || p_status)
  on conflict (event_id) do nothing;
  if not found then return false; end if;

  update public.app_entitlements
  set status=p_status, credits_remaining=0, updated_at=now()
  where provider='paddle' and provider_subscription_id=p_subscription_id;
  return true;
end;
$$;

revoke all on function public.apply_paddle_paid_event(text,uuid,text,text,text,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function public.apply_paddle_status_event(text,text,text) from public,anon,authenticated;
grant execute on function public.apply_paddle_paid_event(text,uuid,text,text,text,timestamptz,timestamptz) to service_role;
grant execute on function public.apply_paddle_status_event(text,text,text) to service_role;
