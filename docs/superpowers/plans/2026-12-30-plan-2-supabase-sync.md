# Plan 2: Supabase Login and Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner logs in once per device with an emailed 6-digit code. From then on every food, meal, day type and day log syncs in the background to a free Supabase project, so a new phone or a laptop gets the same data after logging in. The app stays fully usable offline and while logged out.

**Architecture:** Local-first. Dexie stays the source the UI reads and writes; nothing in `src/features/` talks to Supabase except the Settings account section.
- A sync engine in `src/sync/` compares each local record's `updatedAt` with what was last synced (a `syncMeta` table).
- It pushes changes through one Postgres function and pulls server changes since a cursor.
- Conflicts resolve last-write-wins on the record's client `updatedAt`.
- The server stores every record in one table, `records(user_id, kind, id, data jsonb, updated_at, server_updated_at)`, protected by row-level security so only the signed-in user's rows are reachable.

**Tech Stack:** existing app + `@supabase/supabase-js` v2. Supabase free project: Postgres, Auth with email OTP, PostgREST.

**Spec:** `docs/superpowers/specs/2026-12-29-gym-app-design.md` (goal 7 "never lose data, keep working after a phone change"; builder's calls on sync and login). Decisions taken in conversation on 2026-12-29/30:
- Supabase chosen over AWS Amplify and our own server.
- Login by **emailed 6-digit code**, not a magic link. On iOS a link opens Safari, whose storage is separate from the home-screen app, so the session would never reach the app.

## Global Constraints

- **Offline-first.**
  - The app must work fully with no network and when logged out.
  - Sync failures never block the UI or lose local data.
  - Sync is silent apart from a status line in Settings.
- **One user, many devices.** There are no shared rows, and RLS is `user_id = auth.uid()` on every policy.
- **Keys and config.**
  - The only keys in the app are the Supabase **Project URL** and **anon (publishable) key**, read from `import.meta.env.VITE_SUPABASE_URL` and `import.meta.env.VITE_SUPABASE_ANON_KEY`.
  - The `service_role` key is never used, stored or requested.
  - In CI they come from GitHub **repository variables** (`vars.SUPABASE_URL`, `vars.SUPABASE_ANON_KEY`). Locally they come from `.env.local`, which is already gitignored by `.env.*`.
  - When the variables are missing, the app runs exactly as today, with sync off, and Settings says "Sync isn't set up in this build."
- **Record kinds and their keys:** `food` (id), `meal` (id), `dayType` (`training` or `rest`), `dayLog` (date `YYYY-MM-DD`).
- **Last-write-wins** on the record's own `updatedAt` (client ms). Equal timestamps keep the server copy.
- **Deletes stay soft.** `deletedAt` lives inside `data`. There is no SQL delete policy.
- **Free tier.**
  - Supabase pauses a free project after 7 days without requests. A weekly GitHub Actions ping prevents this, but GitHub disables scheduled workflows in public repos after 60 days without commits, so Settings also shows the last successful sync.
  - The built-in email sender is rate-limited (a few emails per hour). The code screen therefore says "Check your email" and never re-sends automatically.
- **Copy and UI:** same as Plan 1. Sentence case, Ledger look, 44 px targets.

## Review Focus

1. **Two devices edit the same meal while offline, then both sync.** The later `updatedAt` wins on both devices after one more sync round. The earlier edit is not resurrected later. *(Task 3 test)*
2. **The first login on a phone that already has months of local data, against an empty server.** Everything is uploaded once. Nothing local is dropped or overwritten. *(Task 3 test)*
3. **The first login on a new phone (empty local) against a full server.** Everything is pulled. The first-run "rebuild empty day from defaults" logic must not create a competing empty or rebuilt day log for today that overwrites the server's. *(Task 3 test: an empty, untouched local day log never wins against a server day log of the same date.)*
4. **Restore from a backup file while signed in.** The restored data becomes the truth everywhere: restored records get `updatedAt = now`, and server records missing from the backup are soft-deleted (foods and meals) or overwritten (day types and day logs). The old data does not come back on the next pull. *(Task 4 test)*
5. **Network drops in the middle of a sync, or the session expires.** The next sync retries from the last cursor without duplicating or losing anything. An expired session shows "Sign in again to keep syncing" and local use continues. *(Task 3 test, Task 5 test)*

## Amendments after PR review (these override the task text below)

**Blockers fixed**
- **B1, first sync on a new phone must not overwrite the server.** "Never edited by the owner" is stored as `updatedAt: 0`. That covers seeded day types (`dayTypesRepo.get` seeding) and untouched day logs (created by `getOrCreate` or rebuilt by `loadDay`, `!touched`). A remote copy always beats `0`, on the device and on the server. This replaces the special case in `applyRemote`. `syncNow` order is **pull, then push**. Engine test "new phone": it starts from what the app really creates on first open (seeded day types plus an untouched empty log for today), not from an empty database. The server's day types and day log must survive and be pulled.
- **B2, the UI must not write stale copies back.**
  - The engine emits `syncEvents` with the changed `{kind, id}` list after `applyRemote`. `useToday` reloads when `dayLog:<today>`, any `dayType` or any `meal` changes. `DayTypeEditor`, `MealEditor` and `FoodForm` show "Updated on another device. Reload?" if their record changes while open, and never save over it silently.
  - `useToday.commit()` does read-modify-write inside a Dexie `rw` transaction against the **stored** log, applying the action function to it, not to the in-memory copy.
  - Test: Today is open, a pull replaces today's log, then a tick. Expected: the tick lands on top of the pulled entries.
- **B3, the first email must carry a code.** The README tells the owner to put `{{ .Token }}` (and no link) in **both** the "Confirm signup" and "Magic Link" templates.
- **B4, one error for a bad code.** `verifyCode` failure reasons: `bad_code` (403 `otp_expired`, which covers both wrong and expired), `rate_limited`, `offline`, `error`. Copy: "That code didn't work or has expired. Check the latest email or send a new one." Accept 6–10 digits.

**Should-fix**
- **S1, pull paging.**
  - Keyset paging ordered by `server_updated_at, kind, id`. Each page re-queries `gte(cursor)` and skips rows already seen at exactly the cursor timestamp.
  - The cursor is stored as the raw ISO string, so microseconds are kept.
  - Every sync starts from `cursor - 5 minutes`; applying is idempotent.
  - Tests: more than 500 rows sharing one `server_updated_at`, and a row updated between page 1 and page 2.
- **S2, SQL hardening.**
  - Parameter renamed to `p_rows`, called as `rpc('push_records', { p_rows })`.
  - The function gets `set search_path = ''` and fully qualified names.
  - `revoke execute on function public.push_records(jsonb) from public, anon;` before the grant to `authenticated`.
  - Explicit `grant select, insert, update on public.records to authenticated;`.
  - A `before insert or update` trigger forces `server_updated_at = now()`, so a direct PATCH can't hide rows from cursors.
  - A deduplicate step (`distinct on (kind, id)` keeping the max `updated_at`) inside the function.
  - Verification is curl only: `GET /rest/v1/records` with anon must return no rows or an error, and `POST /rest/v1/rpc/push_records` with anon must return 401/42501.
- **S3, lock sign-ups.** README: after the owner's first successful sign-in, turn off Authentication → "Allow new users to sign up". `sendCode` uses `shouldCreateUser: true` (needed once). With sign-ups off, the server refuses new accounts anyway.
- **S4, email limits.**
  - Supabase's built-in sender allows about 2 emails per hour and only delivers to members of the Supabase organisation, so **the owner signs up to Supabase with the same email they will log in with**.
  - Allow a 60 s per-address resend.
  - The README and Task 7 note that phone plus desktop sign-in uses 2 of the hourly emails. If more are needed, set up custom SMTP (Resend free tier); the steps are optional in the README.
- **S5, restore while signed in.**
  - Add `deletedAt?: number` to `DayLog`. History and recents (`recentLogs`, `lastGramsFor`, `lastEatenDates`) skip deleted logs. Backup validation accepts the field.
  - Restore while signed in:
    1. Fetch `kind,id,data` for all server records **before** opening the Dexie transaction.
    2. In one transaction: write the backup with `updatedAt = now`, and write **full** tombstones `{...data, deletedAt: now, updatedAt: now}` for server foods, meals and day logs missing from the backup.
  - Signed in but offline: block the restore with "Connect to the internet to restore while signed in."
- **S6, clocks.**
  - Every repo write sets `updatedAt = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1)`, so an edit always beats the version it was based on.
  - On a tie, `applyRemote` writes the remote copy when the data differs, which matches the server's "equal keeps the server copy".
- **S7, iOS app switching.** On `visibilitychange` to hidden and on `pagehide`, push immediately (no debounce) through a `fetch` with `keepalive: true` (custom `fetch` passed to `createClient`). Scheduler tests cover this.
- **S8, change detection.**
  - Dexie table hooks (`creating`, `updating`) on the four tables call `requestSync()`, instead of hand-placed calls.
  - `applyRemote` marks its transaction (`tx.source = 'sync'`), and the hooks ignore it.
  - Test: a write through any path triggers a sync, but `applyRemote` does not.
- **S9, keep-alive.** Add `create function public.ping() returns int language sql stable as 'select 1'; grant execute on function public.ping() to anon;`. The keep-alive curls `POST /rest/v1/rpc/ping`. The README explains how to un-pause from the dashboard (within 90 days) if Settings shows an old "Last synced".
- **S10, the code step survives iOS killing the app.** Keep `{email, sentAt}` in `localStorage` until the code is verified or 1 hour has passed. Opening the app returns to the code step (test). A failed refresh on resume maps to the `expired` status.

**Nits adopted**
- **N1/N2:** when the remote copy is written, set `syncMeta = remote.updatedAt`; otherwise leave it, so the local copy is pushed. `syncNow` sets `syncMeta` from the value it sent, never by re-reading. Test: an edit during an in-flight push is pushed again on the next sync.
- **N3:** deduplicate `kind:id` in each batch, on the client and on the server.
- **N4, accepted losses:**
  - Whole-record LWW drops one side of a same-day edit made on two devices.
  - Merging two devices that both had local data can create duplicate foods with the same barcode.
- **N5:** sign-out clears `syncMeta` and `pullCursor` (test).
- **N6:** Task 7 signs the desktop session out afterwards. Codes never go into logs or PR text.
- **N7:** trim the email before validating it.
- **N8:** no runtime caching for `*.supabase.co` in the service worker.
- **N9:** the anon/publishable key (`sb_publishable_…` or a legacy anon JWT) lives in a repo **Variable**, not a Secret, because it is public by design and RLS is the protection.

## Plan change: email and password instead of an emailed code (2026-12-30)

This overrides the code-based sign-in above (the Goal line, B3, B4, S4's resend limit and S10, and Task 2's `sendCode`/`verifyCode`).

- **Why:** the code flow needs `{{ .Token }}` in the email templates. Supabase's free plan with the built-in email sender refuses custom templates (`400 entitlement_required: auth.email_templates`). The default "Magic Link" and "Confirm signup" emails carry only a link, and on iOS a link opens Safari, whose storage is separate from the home-screen app, so a link can't sign the app in. Custom SMTP would unlock templates, but the owner chose email and password instead (once per device).
- **Sign-in:** `createAccount(email, password)` calls `signUp` with `emailRedirectTo` set to the app URL. `signIn(email, password)` calls `signInWithPassword`. The confirmation link may open in Safari; that's fine, because it only confirms the account, and the owner then signs in inside the app. With no session after `signUp`, the app says "Check your email and tap the confirmation link, then come back here and sign in."
- **Errors** are mapped on `error.code`/`status`: `invalid_credentials`, `email_not_confirmed`, `weak_password`, `user_already_exists`/`email_exists`, `signup_disabled`, `over_request_rate_limit`, `over_email_send_rate_limit`, offline and 5xx. The pending-code storage and the 60 s resend timer are gone.
- **Dashboard:** Email provider on, "Confirm email" on, minimum password length 8, Site URL = the app URL, then "Allow new users to sign up" off after the account is confirmed. No template changes. There is no in-app password reset; reset from the Supabase dashboard.

---

### Task 1: Supabase schema and access rules

**Files:**
- Create: `supabase/migrations/0001_records.sql`, `supabase/README.md`

**Interfaces:**
- Produces: table `public.records` and function `public.push_records(rows jsonb) returns integer`, used by Task 3.

- [ ] **Step 1:** Write `0001_records.sql`:
  ```sql
  create table public.records (
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind text not null check (kind in ('food', 'meal', 'dayType', 'dayLog')),
    id text not null,
    data jsonb not null,
    updated_at bigint not null,
    server_updated_at timestamptz not null default now(),
    primary key (user_id, kind, id)
  );
  create index records_pull on public.records (user_id, server_updated_at);
  alter table public.records enable row level security;
  create policy "own rows: select" on public.records for select to authenticated using (user_id = auth.uid());
  create policy "own rows: insert" on public.records for insert to authenticated with check (user_id = auth.uid());
  create policy "own rows: update" on public.records for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

  -- Upsert a batch; a row only replaces the stored one when it is newer. Runs as the caller, so RLS applies.
  create function public.push_records(rows jsonb) returns integer
  language sql security invoker as $$
    with input as (
      select r->>'kind' as kind, r->>'id' as id, r->'data' as data, (r->>'updated_at')::bigint as updated_at
      from jsonb_array_elements(rows) r
    ), written as (
      insert into public.records (user_id, kind, id, data, updated_at)
      select auth.uid(), kind, id, data, updated_at from input
      on conflict (user_id, kind, id) do update
        set data = excluded.data, updated_at = excluded.updated_at, server_updated_at = now()
        where public.records.updated_at < excluded.updated_at
      returning 1
    )
    select count(*)::integer from written;
  $$;
  grant execute on function public.push_records(jsonb) to authenticated;
  revoke all on public.records from anon;
  ```
- [ ] **Step 2:** In `supabase/README.md`, write the owner's one-time setup:
  1. Create the project.
  2. SQL editor → paste and run `0001_records.sql`.
  3. Authentication → Providers → Email: on, "Confirm email" on.
  4. Authentication → Email templates → "Magic Link": body contains `{{ .Token }}` (Supabase sends the OTP with this template).
  5. Authentication → URL configuration → Site URL `https://noobcoder1209.github.io/gym-app/`.
  6. Settings → API → copy the Project URL and anon key into GitHub → Settings → Secrets and variables → Actions → **Variables** `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
- [ ] **Step 3: Verification (owner's project, after they run it):** in the SQL editor, run `select * from records` as `anon` through the API, e.g. `curl "$URL/rest/v1/records" -H "apikey: $ANON"`. Expected: `[]` or a permission error, never rows.
- [ ] **Step 4:** Commit: `feat: supabase schema for synced records`.

### Task 2: Supabase client and auth (email code)

**Files:**
- Create: `src/sync/client.ts`, `src/sync/auth.ts`
- Test: `src/sync/auth.test.ts`

**Interfaces:**
- Produces:
  - `supabase: SupabaseClient | null`. Null when the env vars are missing. Created with `auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }`.
  - `syncConfigured(): boolean`
  - `sendCode(email: string): Promise<{ ok: true } | { ok: false; reason: 'invalid_email' | 'rate_limited' | 'offline' | 'error' }>`, which calls `signInWithOtp({ email, options: { shouldCreateUser: true } })`
  - `verifyCode(email: string, code: string): Promise<{ ok: true } | { ok: false; reason: 'wrong_code' | 'expired' | 'offline' | 'error' }>`, which calls `verifyOtp({ email, token: code, type: 'email' })`
  - `signOut(): Promise<void>`
  - `useSession(): { email: string | null; status: 'off' | 'signed_out' | 'signed_in' | 'expired' }`

- [ ] **Step 1: Write failing tests** (mock `@supabase/supabase-js` `createClient`):
  - With no env vars, `syncConfigured()` is false and `useSession().status === 'off'`.
  - `sendCode('bad')` returns `invalid_email` without calling the client.
  - A Supabase error with status 429 → `rate_limited`. A fetch `TypeError` → `offline`.
  - `verifyCode` with an "Token has expired or is invalid" error → `wrong_code`, and with status 403 `otp_expired` → `expired`.
  - An auth state change to `SIGNED_IN` makes `useSession` return `signed_in` with the email. `TOKEN_REFRESHED` failure / `SIGNED_OUT` while sync expects a user → `expired`.
- [ ] **Step 2:** Run `npm test -- sync/auth`. Expected: FAIL.
- [ ] **Step 3:** Implement. Validate the email with a simple `/.+@.+\..+/`. Error mapping goes on `error.status` and `error.code`, never on the English message, except for the `wrong_code` fallback.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: supabase client and email code sign-in`.

### Task 3: Sync engine

**Files:**
- Create: `src/sync/records.ts`, `src/sync/engine.ts`
- Modify: `src/db/db.ts`: Dexie `version(2)` adds tables `syncMeta` (`key`) and `syncState` (`name`). The existing tables are unchanged.
- Test: `src/sync/records.test.ts`, `src/sync/engine.test.ts`

**Interfaces:**
- Consumes: `supabase` (Task 2), Dexie `db`, the existing types.
- Produces:
  - `type RecordKind = 'food' | 'meal' | 'dayType' | 'dayLog'`
  - `type SyncRecord = { kind: RecordKind; id: string; data: unknown; updatedAt: number }`
  - `localRecords(): Promise<SyncRecord[]>` reads all four tables, including soft-deleted rows. The id is `date` for day logs.
  - `applyRemote(recs: SyncRecord[]): Promise<number>` runs in one Dexie transaction over all six tables. For each record it writes the data only if `remote.updatedAt > local.updatedAt` (or there is no local copy), **except** a day log where local is untouched (`!touched`) with zero entries: the remote copy always wins. It always sets `syncMeta[kind:id] = max(remote, local)` only when the remote wins. It returns the number written.
  - `syncNow(): Promise<{ status: 'ok'; pushed: number; pulled: number } | { status: 'off' | 'signed_out' | 'offline' | 'expired' | 'error'; message?: string }>`:
    1. Bail if not configured or signed out.
    2. Push: every local record where `syncMeta[kind:id] !== updatedAt`, in batches of 200, via `supabase.rpc('push_records', { rows })` with `{kind, id, data, updated_at}`. After each batch succeeds, set `syncMeta` for those keys to the `updatedAt` that was sent.
    3. Pull: `from('records').select('kind,id,data,updated_at,server_updated_at').gte('server_updated_at', cursor).order('server_updated_at').range(n, n+499)`, paging until a short page. `applyRemote` each page, then store `syncState.pullCursor = max(server_updated_at)`. `gte` is deliberate: overlap is safe because applying is idempotent.
    4. Store `syncState.lastSyncedAt = Date.now()` on success.
  - One sync at a time: a concurrent call returns the in-flight promise.
- [ ] **Step 1: Write failing tests (`records.test.ts`, fake-indexeddb):**
  - `localRecords` returns soft-deleted foods.
  - `applyRemote`:
    - writes when the remote is newer and skips when it is older or equal
    - marks `syncMeta` so the written record isn't pushed back
    - a remote day log beats an untouched empty local day log even when the local `updatedAt` is newer (Review Focus 3)
- [ ] **Step 2: Write failing tests (`engine.test.ts`, with a fake in-memory server implementing `rpc('push_records')` with the same newer-wins rule plus the `records` select with gte/order/range):**
  - First login with local data and an empty server: everything is pushed and nothing changes locally (Review Focus 2).
  - Empty local and a full server: everything is pulled, and `pullCursor` is set (Review Focus 3).
  - Two devices on one server, both editing meal M offline at t1 < t2: after device A syncs, then B, then A, both have the t2 version (Review Focus 1).
  - The server throws on the second push batch: the first batch's `syncMeta` is kept, and the next `syncNow` pushes only the rest (Review Focus 5).
  - Pull fails mid-pages: the cursor stays at the last applied page.
  - Two concurrent `syncNow()` calls make one network round.
  - Not configured → `off`. No session → `signed_out`. Fetch `TypeError` → `offline`. A 401 → `expired`.
- [ ] **Step 3:** Run `npm test -- sync`. Expected: FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run `npm test -- sync`. Expected: PASS. Then run the full `npm test` to confirm the Dexie v2 upgrade keeps existing data: add a test that opens a v1 database with data, then opens v2, and the data is intact.
- [ ] **Step 6:** Commit: `feat: local-first sync engine`.

### Task 4: When to sync, and restore while signed in

**Files:**
- Create: `src/sync/scheduler.ts`
- Modify: `src/main.tsx` (start the scheduler), `src/db/backup.ts` (`restoreBackup`)
- Test: `src/sync/scheduler.test.ts`, `src/db/backup.test.ts`

**Interfaces:**
- Produces:
  - `startSync(): () => void`, which returns a stop function.
  - `requestSync(): void`, debounced 2 s.
  - `restoreBackup` now stamps every restored record's `updatedAt = Date.now()`.

- [ ] **Step 1: Write failing tests:**
  - The scheduler syncs on start, on `visibilitychange` to visible (at most once per 30 s), on `online`, and 2 s after the last local write.
  - Local writes are detected with a Dexie `db.on('changes')`-free approach: a `requestSync()` call from each repo `put`/`remove`, plus `restoreBackup`.
  - No sync runs when status is `off` or `signed_out`.
  - Restore while signed in: after `restoreBackup` and one `syncNow`, a food that was only on the server ends up soft-deleted on the server and locally, and the restored foods win (Review Focus 4). To do this, `restoreBackup` first pulls the full server id list for foods and meals when signed in (`select kind,id` where kind in food/meal), and writes local tombstones (`deletedAt = now`, `updatedAt = now`) for ids not in the backup.
- [ ] **Step 2:** Run `npm test -- scheduler backup`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add `requestSync()` calls in `foodsRepo.put/remove`, `mealsRepo.put/remove`, `dayTypesRepo.put` and `dayLogsRepo.put/getOrCreate` (on create).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: background sync triggers and sync-aware restore`.

### Task 5: Settings › Account

**Files:**
- Create: `src/features/settings/AccountSection.tsx`
- Modify: `src/features/settings/SettingsPage.tsx`
- Test: `src/features/settings/AccountSection.test.tsx`

**Interfaces:**
- Consumes: `useSession`, `sendCode`, `verifyCode`, `signOut`, `syncNow`, `syncState.lastSyncedAt`.

- [ ] **Step 1: Write failing tests:**
  - **Status `off`:** shows "Sync isn't set up in this build." and no form.
  - **Signed out:** an email field and "Send code", then a 6-digit code field (`inputMode="numeric"`, `autocomplete="one-time-code"`) and "Sign in".
  - **Errors:**
    - wrong code: "That code didn't work. Check the latest email."
    - expired: "That code has expired. Send a new one."
    - rate limited: "Too many emails sent. Try again in an hour."
    - offline: "No connection. Try again when you're online."
  - **Signed in:** "Signed in as a@b.c", "Last synced 2 min ago" (or "Not synced yet"), "Sync now" (shows the result), and "Sign out". Sign out asks "Sign out? Your data stays on this phone." and keeps the local data.
  - **Expired session:** "Sign in again to keep syncing" with the email form pre-filled.
  - The Settings copy "Your data lives only on this phone for now…" is shown only when not signed in.
- [ ] **Step 2:** Run `npm test -- AccountSection`. Expected: FAIL.
- [ ] **Step 3:** Implement in the Settings group style. "Account" goes above "Your data".
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: account and sync status in settings`.

### Task 6: Build config, keep-alive, docs

**Files:**
- Modify: `.github/workflows/deploy.yml`, `.github/workflows/ci.yml`, `README.md`, `src/vite-env.d.ts` (or `src/app/globals.d.ts`)
- Create: `.github/workflows/keepalive.yml`, `.env.example`

- [ ] **Step 1:** In `deploy.yml`, pass `VITE_SUPABASE_URL: ${{ vars.SUPABASE_URL }}` and `VITE_SUPABASE_ANON_KEY: ${{ vars.SUPABASE_ANON_KEY }}` as env to the build step. CI builds without them, which also proves the "off" path builds.
- [ ] **Step 2:** Type `ImportMetaEnv` with both optional strings.
- [ ] **Step 3:** `keepalive.yml`: `schedule: cron '17 6 * * 1'` plus `workflow_dispatch`. It runs `curl -fsS "$URL/rest/v1/" -H "apikey: $ANON" -o /dev/null` using the repo vars, with `permissions: {}` and a skip if the vars are empty.
- [ ] **Step 4:** `.env.example` with the two variable names and placeholder values. README section "Sync (Supabase)" linking `supabase/README.md`.
- [ ] **Step 5:** Run `npm run build` with and without the vars set. Expected: both build. With the vars, the bundle contains the project URL. Without them, Settings shows "Sync isn't set up in this build."
- [ ] **Step 6:** Commit: `ci: supabase config for deploy, weekly keep-alive`.

### Task 7: End-to-end check on the real project (owner + agent)

- [ ] **Step 1 (owner):** Complete `supabase/README.md` steps 1–6.
- [ ] **Step 2:** Re-run the deploy workflow (`gh workflow run deploy.yml`) so the build picks up the variables.
- [ ] **Step 3 (owner, iPhone):**
  - Settings → Account: enter your email → type the code → Signed in.
  - "Sync now" → "Last synced just now".
- [ ] **Step 4 (agent, desktop browser at the live URL):** sign in with the same email (the owner reads out the code). The phone's foods and meals appear.
- [ ] **Step 5:** Edit one meal on the desktop, then open the app on the phone. The edit is there within a few seconds of opening.
- [ ] **Step 6:** Write the results into the PR description.
