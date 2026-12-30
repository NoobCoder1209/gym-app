-- Smoke test for 0001_records.sql. Paste into the Supabase SQL editor and run it after the
-- migration. Everything happens inside a transaction that is rolled back, so nothing is kept
-- (the two test users included). It stops with an error naming the first check that fails, and
-- ends with the result row "smoke test passed" when all checks pass.

begin;

-- Two throwaway users (rolled back at the end).
insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-4000-8000-00000000000a', 'smoke-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-00000000000b', 'smoke-b@example.invalid', 'authenticated', 'authenticated');

-- Act as user A, exactly as the app does through the API.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';

do $$
declare
  written integer;
begin
  written := public.push_records('[{"kind":"food","id":"smoke","data":{"v":1},"updated_at":100}]');
  if written <> 1 then raise exception 'first push should write 1 row, wrote %', written; end if;

  -- 1. A newer updated_at replaces the stored row.
  written := public.push_records('[{"kind":"food","id":"smoke","data":{"v":2},"updated_at":200}]');
  if written <> 1 or (select data->>'v' from public.records where kind = 'food' and id = 'smoke') is distinct from '2' then
    raise exception 'check 1 failed: the newer row should win';
  end if;

  -- 2. An equal updated_at keeps the server copy; an older one too.
  written := public.push_records('[{"kind":"food","id":"smoke","data":{"v":3},"updated_at":200}]');
  written := written + public.push_records('[{"kind":"food","id":"smoke","data":{"v":0},"updated_at":50}]');
  if written <> 0 or (select data->>'v' from public.records where kind = 'food' and id = 'smoke') is distinct from '2' then
    raise exception 'check 2 failed: an equal or older updated_at must keep the server copy';
  end if;

  -- Plan 3 kinds are accepted, and an unknown kind is still rejected.
  written := public.push_records('[{"kind":"session","id":"s1","data":{"v":1},"updated_at":1},{"kind":"schedule","id":"week","data":{"v":1},"updated_at":1}]');
  if written <> 2 then raise exception 'session and schedule pushes should write 2 rows, wrote %', written; end if;
  begin
    perform public.push_records('[{"kind":"bogus","id":"x","data":{},"updated_at":1}]');
    raise exception 'an unknown kind must be rejected';
  exception when check_violation then
    null; -- expected
  end;

  -- The same record twice in one batch: the newest is kept.
  written := public.push_records(
    '[{"kind":"meal","id":"twice","data":{"v":"old"},"updated_at":1},{"kind":"meal","id":"twice","data":{"v":"new"},"updated_at":2}]'
  );
  if (select data->>'v' from public.records where kind = 'meal' and id = 'twice') is distinct from 'new' then
    raise exception 'duplicate rows in one batch should keep the newest';
  end if;
end;
$$;

-- 3. User B sees none of user A's rows, and can't change them.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.records) <> 0 then
    raise exception 'check 3 failed: user B can see user A''s rows';
  end if;
  update public.records set data = '{"v":"hacked"}' where id = 'smoke';
  begin
    delete from public.records where id = 'smoke';
    raise exception 'check 4 failed: delete must not be allowed';
  exception when insufficient_privilege then
    null; -- expected: no delete grant
  end;
  perform public.push_records('[{"kind":"food","id":"smoke","data":{"v":"b"},"updated_at":999}]');
  -- B's push created B's own row; A's row is untouched (checked below as A).
  if (select count(*) from public.records) <> 1 then
    raise exception 'user B should see exactly its own row';
  end if;
end;
$$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';

do $$
begin
  if (select data->>'v' from public.records where kind = 'food' and id = 'smoke') is distinct from '2' then
    raise exception 'check 3 failed: user B changed user A''s row';
  end if;
end;
$$;

rollback;

-- Only reached when every check above passed.
select 'smoke test passed' as result;
