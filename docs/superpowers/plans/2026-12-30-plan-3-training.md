# Plan 3: Training Sessions and Weekly Schedule Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner defines training sessions (Chest, Back… each with exercises and sets × reps) and a fixed weekly schedule (Mon–Sun → a session or rest). Each new day then opens as the right day type with today's session. At the gym, the session is a checklist ticked off exercise by exercise. Sessions and the schedule sync like everything else.

**Architecture:**
- Two new record kinds, `session` and `schedule`, stored in Dexie (version 3) and synced through the existing engine. The server needs one migration that widens the `kind` check.
- Pure logic in `src/core/training.ts`: schedule lookup, session snapshot, swap.
- `buildDayLog` takes the scheduled session and snapshots its exercises into the day log, so later edits to a session don't rewrite past days.
- UI: Plan › Weekly schedule (list, drag to swap), Plan › Training sessions (list + editor), Today's training card → the checklist page.

**Tech Stack:** existing; no new dependencies. Drag uses Pointer Events.

**Spec:** `docs/superpowers/specs/2026-12-29-gym-app-design.md` ("Weekly routine and the day", screens 5 and 1). Owner's choices on 2026-12-30, from `docs/superpowers/mockups/training-screens.html`:
- **Week = A (list, Mon–Sun)**, plus: **press and hold a session, drag it up or down onto another day, and the two days swap** (e.g. drag Chest from Mon onto Thu's Legs: Mon becomes Legs, Thu becomes Chest).
- **At the gym = A (checklist).**
- **Weekday-based**, not a rotation.

## Global Constraints

- **Offline-first and sync.**
  - Sessions and the schedule follow every Plan 2 rule: soft delete, `stamp()` for `updatedAt`, `updatedAt: 0` for seeded or never-edited records, Dexie hooks feed sync, and the sync engine applies remote changes with screens reloading on them.
  - Supabase `kind` gains `'session'` and `'schedule'`.
- **Snapshots.** A day log stores a copy of its session (name plus exercises with sets × reps). Editing or deleting a session never changes existing days.
- **Weekdays.**
  - Monday-first, local time.
  - `weekdayIndex(date: 'YYYY-MM-DD')` gives 0 = Monday … 6 = Sunday, computed from the date string's parts, never through UTC parsing.
- **Day type follows the schedule.** A scheduled session means `training`, and `null` means `rest`. The existing manual switch on Today still works for one day only.
- **Look.**
  - Ledger tokens and Manrope; sentence case; touch targets of at least 44 px.
  - The schedule rows and the gym checklist match `training-screens.html` options `week-a` and `gym-a`.
  - The gray "area" line in gym-a is **not** built (it's the future gym map).
- **Drag to swap.**
  - Long-press 350 ms on a day's session chip, then drag vertically. The row under the finger highlights, and releasing swaps the two days.
  - Releasing on the same row, or pressing Escape, cancels.
  - Haptics via `navigator.vibrate?.(10)` where available.
  - Must not block page scroll when not long-pressed, using `touch-action: pan-y` until the press activates.
  - **Accessible alternative:** tapping a row opens a sheet listing all sessions plus Rest, where picking one sets that day. Picking a session already used on another day sets just this day; duplicates are allowed. The sheet also has "Swap with…" and the 7 days.

## Data model

```ts
// src/core/types.ts
export type Exercise = { id: string; name: string; sets: number; reps: number }
export type TrainingSession = { id: string; name: string; exercises: Exercise[]; updatedAt: number; deletedAt?: number }
/** Monday-first. Each entry is a session id, or null for rest. One record, id 'week'. */
export type WeekSchedule = { id: 'week'; days: (string | null)[]; updatedAt: number }
/** Today's session, copied into the day log. */
export type LoggedExercise = Exercise & { done: boolean }
export type LoggedSession = { sessionId: string; name: string; exercises: LoggedExercise[] }
// DayLog gains:  session?: LoggedSession   (absent on rest days)
```

- **Seeded schedule** (`updatedAt: 0`): `days: [null, null, null, null, null, null, null]`, meaning all rest until the owner sets it. No sessions are seeded.
- **Day types:** `training` and `rest` stay as they are (targets and default meals). The schedule only decides which one a date uses.

## Review Focus

1. **A session is deleted while it's in the schedule.** The schedule shows that day as "Rest (session deleted)" and treats it as rest. Restoring the session brings the day back. *(Task 2 test)*
2. **A session is edited after today's log was built.** Today keeps its snapshot, and "Update from session" on the training page refreshes undone exercises only. *(Task 3 test)*
3. **Two devices: one reorders the week, the other edits a session.** Both survive, because they're different records. Two devices reordering the week resolve by LWW. Accepted. *(Task 1 sync test)*
4. **Dragging on a phone.** A long-press starts the drag but a quick swipe still scrolls. Dropping outside the list cancels, and so does lifting on the starting row. *(Task 4 tests with pointer events)*
5. **Week across midnight and DST.** `weekdayIndex` is correct for dates around a DST change, e.g. 2026-03-29 and 2026-10-25, and around the turn of the year. *(Task 2 test)*

---

### Task 1: Records, storage and sync for sessions and the schedule

**Files:**
- Modify: `src/core/types.ts`, `src/db/db.ts` (Dexie `version(3)` adds `sessions: 'id, updatedAt'` and `schedule: 'id'`), `src/sync/records.ts` (kinds), `src/db/validate.ts`, `src/db/backup.ts` (backup v2 includes both, and v1 files still import)
- Create: `src/db/sessions.ts`, `src/db/schedule.ts`, `supabase/migrations/0002_training_kinds.sql`
- Test: `src/db/training.test.ts`, extend `src/sync/engine.test.ts` and `src/db/backup.test.ts`

**Interfaces:**
- `sessionsRepo: { put(s: Omit<TrainingSession,'id'|'updatedAt'> & {id?: string}): Promise<TrainingSession>; get(id); all(); remove(id) }`. `remove` soft-deletes. It does **not** edit the schedule, which keeps the id; see Review Focus 1.
- `scheduleRepo: { get(): Promise<WeekSchedule>; setDay(index: number, sessionId: string | null): Promise<WeekSchedule>; swap(a: number, b: number): Promise<WeekSchedule> }`. `get` seeds with `updatedAt: 0`.
- `0002_training_kinds.sql`: drop and re-add the check constraint with `kind in ('food','meal','dayType','dayLog','session','schedule')`. It must be idempotent: drop if exists by name, then add.

- [ ] **Step 1: Write failing tests:**
  - the repos round-trip
  - swap(0,3) swaps exactly those two days
  - `setDay` validates the index range 0–6
  - `remove` soft-deletes and keeps the schedule untouched
  - the engine pushes and pulls the new kinds against the fake server
  - a seeded schedule (`updatedAt` 0) never pushes
  - backup v2 round-trips sessions and the schedule; a v1 file still restores
  - validation rejects `sets <= 0`, `reps <= 0` and `days.length !== 7`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS. Then run the full suite.
- [ ] **Step 5:** Commit: `feat: training sessions and weekly schedule records with sync`.

### Task 2: Schedule logic and building the day

**Files:**
- Create: `src/core/training.ts`
- Modify: `src/core/day.ts`, `src/features/today/useToday.ts`
- Test: `src/core/training.test.ts`, `src/core/day.test.ts`, `src/features/today/useToday.test.tsx`

**Interfaces:**
- `weekdayIndex(date: string): number`
- `sessionFor(schedule: WeekSchedule, date: string, sessions: Map<string, TrainingSession>): TrainingSession | null`. Returns null for rest or for a deleted or missing session.
- `snapshotSession(s: TrainingSession): LoggedSession`, with every exercise `done: false`.
- `buildDayLog(date, dayType, meals, foods, session?: TrainingSession | null)`. When a session is given it adds `session: snapshotSession(session)`.
- `loadDay` (in `useToday`): for a **new** day it picks the day type from the schedule (session → training, else rest) and passes the session. Existing day logs aren't changed.
- `setTodaySession(log, session: TrainingSession | null, dayTypes, meals, foods, swapMeals: boolean): DayLog`. A session sets day type training and replaces the snapshot. Null means rest, so the session is removed. This reuses `switchDayType` for meals.

- [ ] **Step 1: Write failing tests:**
  - `weekdayIndex('2026-12-28') === 0` (a Monday), `'2027-01-03'` is 6, plus the DST dates in Review Focus 5
  - `sessionFor` with a deleted session returns null
  - `buildDayLog` with a session snapshots it, and editing the session afterwards leaves the log unchanged
  - `useToday` on a Tuesday scheduled as Back creates a training day with the Back snapshot and the training meals; on Wednesday (rest) it creates a rest day with no session
  - `setTodaySession(null)` turns the day into rest
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: days follow the weekly schedule`.

### Task 3: Sessions editor and the gym checklist

**Files:**
- Create: `src/features/training/SessionList.tsx`, `src/features/training/SessionEditor.tsx`, `src/features/training/TrainingPage.tsx` (route `/today/training`)
- Modify: `src/features/plan/PlanPage.tsx` (enable the "Training sessions" row: "N sessions"), `src/features/today/TodayPage.tsx` (training card), `src/core/day.ts` (`toggleExercise`, `refreshSession`)
- Test: `SessionEditor.test.tsx`, `TrainingPage.test.tsx`, `day.test.ts`

**Interfaces:**
- `toggleExercise(log, exerciseId): DayLog`
- `refreshSession(log, session: TrainingSession): DayLog` keeps done exercises, replaces the undone ones and appends new ones.
- Session editor:
  - name; exercises with name, sets and reps (numeric, 1–20 sets, 1–100 reps)
  - add, remove, and reorder with up/down buttons
  - delete the session, with a confirm sheet: "Delete Back? Days already logged keep it."
- **Today training card:**
  - training day with a session: name, "N exercises", "M of N done" once started, and a **Start** button (shows "Continue" once started)
  - rest day: "Rest day" and "Change today's session"
  - training day without a session (schedule unset): "No session planned" with "Pick a session"
- **TrainingPage** (gym-a):
  - back to Today, session name, a progress bar with "M of N done"
  - checklist rows: tick, name, `sets × reps`
  - a **Finish session** button that returns to Today
  - "Update from session" is shown only when the source session changed after the snapshot (compare exercises)

- [ ] **Step 1: Write failing tests:**
  - the editor saves a session with 3 exercises and the order changes persist
  - invalid sets or reps disable Save
  - the Today card shows "Back" and "6 exercises", and Start opens the checklist
  - ticking 2 shows "2 of 6 done", persists, and survives a reload
  - Finish returns to Today with the card showing "2 of 6 done"
  - `refreshSession` keeps done exercises (Review Focus 2)
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement, matching the mockup.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: training sessions editor and gym checklist`.

### Task 4: Weekly schedule screen with drag to swap

**Files:**
- Create: `src/features/training/SchedulePage.tsx`, `src/features/training/useDragSwap.ts`
- Modify: `src/features/plan/PlanPage.tsx` (enable the "Weekly schedule" row with a summary such as "5 training, 2 rest")
- Test: `SchedulePage.test.tsx`, `useDragSwap.test.ts`

**Interfaces:**
- `useDragSwap(count: number, onSwap: (from: number, to: number) => void): { bind(index): PointerHandlers & { 'data-dragging'?: true; 'data-over'?: true }; dragging: number | null; over: number | null }`
  - Long-press 350 ms. Moving more than 8 px before activation cancels the press, so the page scrolls.
  - While dragging, it finds the row under the pointer with `document.elementFromPoint` plus `data-index`.
  - Pointer capture is set on activation.
- Rows (week-a):
  - weekday label (today's in accent with a "today" tag)
  - session chip (accent for today, dashed outline for Rest)
  - right column: the day type's kcal target, and "N exercises" for training
  - the dragged row lifts (scale 1.02, shadow) and the target row highlights
- Tap a row: a sheet with "Pick a session" (sessions + Rest) and "Swap with…" (the other 6 days).
- The subtitle is "Hold and drag to swap days, or tap a day to change it".
- If today's weekday changed, show a toast: "Today's log already started. Change today from the Today screen." The schedule never rewrites an existing day log.

- [ ] **Step 1: Write failing tests (Testing Library with pointer events and fake timers):**
  - Long-press Mon's chip for 400 ms, move over Thu, release: the schedule becomes Mon = Legs and Thu = Chest, and it persists.
  - Pointer down, move 20 px within 100 ms, up: no drag and no swap.
  - Long-press, then release on the same row: no change.
  - Escape during a drag cancels it.
  - Tapping Wed and picking "Back" sets Wed.
  - "Swap with… Sun" swaps the two days.
  - A deleted session shows "Rest (session deleted)".
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS. Then run the full suite, typecheck, lint, build and check:sw.
- [ ] **Step 5:** Commit: `feat: weekly schedule with drag to swap`.

### Task 5: Apply the server migration and check end to end

- [ ] **Step 1 (main agent):** Run `supabase db query --remote=pcrkfeiwawdugofuwakq --yes -f <abs>/supabase/migrations/0002_training_kinds.sql`. Re-run `smoke.sql`, extended with a `session` push. Expected: "smoke test passed".
- [ ] **Step 2:** After deploy, the owner creates 2 sessions and a week on the phone. The main agent confirms in a read-only query that `kind in ('session','schedule')` rows exist.
