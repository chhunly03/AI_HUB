-- Repair existing AI Manager databases where the role constraint predates ai_summary.
-- Safe to run more than once in the Supabase SQL Editor.

begin;

alter table public.ai_manager_work_items
  drop constraint if exists ai_manager_work_items_role_key_check;

alter table public.ai_manager_work_items
  add constraint ai_manager_work_items_role_key_check
  check (
    role_key in (
      'main_manager',
      'sub_manager',
      'implementation',
      'testing',
      'review',
      'feedback_fix',
      'verification',
      'ai_summary'
    )
  );

commit;
