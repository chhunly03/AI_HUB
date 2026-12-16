-- Enable account-free guest checkout for the public AI_HUB website.
-- Guest receipts can be reviewed by an administrator, but do not create a user subscription.
alter table public.payment_reviews
  alter column user_id drop not null;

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

  if not found then
    raise exception 'Payment already reviewed or not found';
  end if;

  expiry := case when p_action = 'approve' and payment_user_id is not null
    then decision_time + interval '30 days' else null end;

  -- Account-linked payments update premium access. Guest payments are simply marked reviewed.
  if payment_user_id is not null then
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
  end if;

  return query select new_status, expiry;
end;
$$;

revoke all on function public.review_payment(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.review_payment(uuid, text, uuid, text) to service_role;
