-- Private user-owned AI generation history.
create table if not exists public.ai_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tool text not null check (char_length(tool) <= 40),
  prompt text not null check (char_length(prompt) <= 12000),
  result text not null check (char_length(result) <= 30000),
  created_at timestamptz not null default now()
);
create index if not exists ai_generations_user_created_idx on public.ai_generations (user_id, created_at desc);
alter table public.ai_generations enable row level security;
drop policy if exists "Users can read their own generations" on public.ai_generations;
create policy "Users can read their own generations" on public.ai_generations for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can save their own generations" on public.ai_generations;
create policy "Users can save their own generations" on public.ai_generations for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own generations" on public.ai_generations;
create policy "Users can delete their own generations" on public.ai_generations for delete to authenticated using (auth.uid() = user_id);
grant select, insert, delete on public.ai_generations to authenticated;