create table if not exists public.payment_reviews (
 id uuid primary key,
 customer_name text not null,
 transaction_reference text not null,
 amount numeric(10,2) not null default 2,
 currency text not null default 'USD',
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reviewed_by_telegram_id text,
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.payment_reviews enable row level security;
-- Server routes use the service-role key. Never expose it to the browser.