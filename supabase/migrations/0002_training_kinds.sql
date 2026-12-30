-- Plan 3: allow the two new synced record kinds (training sessions and the weekly schedule).
-- Run before any client that pushes them is deployed. Atomic and safe to run again.
begin;
alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check
  check (kind in ('food', 'meal', 'dayType', 'dayLog', 'session', 'schedule'));
commit;
