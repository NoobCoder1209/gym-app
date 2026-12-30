-- Gym app: one table holds every synced record (foods, meals, day types, day logs).
-- Run in the Supabase SQL editor (or the CLI / Management API). Self-contained and safe to run
-- again: every statement creates or replaces. See supabase/README.md.

-- 1. The table ---------------------------------------------------------------------------

create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('food', 'meal', 'dayType', 'dayLog')),
  id text not null,
  data jsonb not null,
  -- The record's own updatedAt (client clock, ms). Last write wins on this value.
  updated_at bigint not null,
  -- When the server last changed the row. Devices pull "everything changed since my cursor".
  server_updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);

create index if not exists records_pull on public.records (user_id, server_updated_at, kind, id);

-- 2. Access: each signed-in user sees and writes only their own rows. No deletes (soft only). ---

alter table public.records enable row level security;

drop policy if exists "own rows: select" on public.records;
create policy "own rows: select" on public.records
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own rows: insert" on public.records;
create policy "own rows: insert" on public.records
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "own rows: update" on public.records;
create policy "own rows: update" on public.records
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Start from nothing (Supabase grants table rights to anon and authenticated by default), then
-- give the signed-in role exactly what the app needs. No delete: deletes are soft.
revoke all on public.records from public, anon, authenticated;
grant select, insert, update on public.records to authenticated;

-- 3. server_updated_at is always the server's clock, also for a direct PATCH, so no write can
--    hide from the pull cursors. ------------------------------------------------------------

create or replace function public.records_touch() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists records_touch on public.records;
create trigger records_touch
  before insert or update on public.records
  for each row execute function public.records_touch();

-- 4. Push a batch. A row only replaces the stored one when its updated_at is newer (equal keeps
--    the server copy). Runs as the caller, so the policies above apply. Returns rows written. ---

create or replace function public.push_records(p_rows jsonb) returns integer
language sql
security invoker
set search_path = ''
as $$
  with input as (
    -- The same record twice in one batch: keep the newest.
    select distinct on (r->>'kind', r->>'id')
      r->>'kind' as kind,
      r->>'id' as id,
      r->'data' as data,
      (r->>'updated_at')::bigint as updated_at
    from pg_catalog.jsonb_array_elements(p_rows) as r
    order by r->>'kind', r->>'id', (r->>'updated_at')::bigint desc
  ), written as (
    insert into public.records (user_id, kind, id, data, updated_at)
    select auth.uid(), i.kind, i.id, i.data, i.updated_at from input as i
    on conflict (user_id, kind, id) do update
      set data = excluded.data, updated_at = excluded.updated_at
      where public.records.updated_at < excluded.updated_at
    returning 1
  )
  select pg_catalog.count(*)::integer from written;
$$;

revoke execute on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;

-- 5. Keep-alive: a free project pauses after 7 days without requests. A weekly GitHub Action
--    calls this with the public (anon) key. It reads nothing. ---------------------------------

create or replace function public.ping() returns integer
language sql
stable
set search_path = ''
as 'select 1';

revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- 6. Supabase's "Enable RLS on new tables automatically" setting adds public.rls_auto_enable(),
--    an event-trigger helper that the API exposes to everyone. Nobody needs to call it directly
--    (event triggers don't need EXECUTE), so take it off the API.
do $$
declare
  f regprocedure;
begin
  -- Every overload, by its exact signature, so this keeps working if the helper changes.
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
