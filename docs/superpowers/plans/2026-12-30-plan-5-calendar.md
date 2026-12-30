# Plan 5: Calendar History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Calendar tab shows a month grid where each day is coloured by how close the owner got to that day's calorie target, with a dot on training days. Tapping a day shows a card with **X of Y** for kcal, protein, carbs and fat, plus the session. Tapping the card opens the full day read-only.

**Architecture:**
- Pure logic in `src/core/history.ts`: day summary, colour band, month layout.
- `dayLogsRepo.range(from, to)` reads the logs for a month.
- Day logs gain a `targets` snapshot taken when they're built, so later target changes don't recolour the past. Older logs fall back to the current day-type targets.
- UI: `src/features/calendar/`.

**Tech Stack:** existing, with no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-29-gym-app-design.md` (Calendar screen 4b). Owner's choices on 2026-12-30, from `docs/superpowers/mockups/calendar.html`:
- **cal-a, the month grid.**
- The day card shows **X of Y for kcal, protein, carbs and fat**, not just kcal. The owner asked for this explicitly.

## Global Constraints

- **Look:**
  - Ledger tokens and Manrope; sentence case; 44 px targets (grid cells at least 40 px with 4 px gaps, which fits 375 px wide).
  - Month header with ‹ › buttons, Monday-first weekday row, legend, then the day card.
  - Colours: on target `#163a26`/`#86efac`, under `#3a3016`/`#fcd34d`, over `#3a1d16`/`#fdba74`, not logged `#1f2329`/`#5b626b`. Add them as theme tokens.
- **Colour is not the only signal:** every day cell is a `<button>` with an accessible name, e.g. "30 December, 2,380 of 2,450 kcal, on target, trained". The legend uses words.
- **Bands,** where `eaten.kcal / target.kcal` is the ratio:
  - **on target:** 90% to 105%
  - **under:** below 90%
  - **over:** above 105%
  - **not logged:** no eaten entries (`dayTotals(log).eaten.kcal === 0`), a missing log, or a soft-deleted log
  - **future:** after today, shown plain and not tappable
  - Today counts, but is marked "so far".
- **Trained** means the log has a `session` with at least one exercise done.
- **Eaten** uses the existing rule (ticked or extra) via `dayTotals`.
- **Day card:**
  - Title: weekday, day and month. On the right: the session and "M of N done", or "Rest".
  - The stacked macro bar, as on Today.
  - Four figures, each "**value**" over "of **target** unit": kcal, protein, carbs, fat. Fibre is left out of the card on purpose (owner's list); the full day shows it.
  - Values are formatted with `formatInt`. Grams are whole numbers.
- **Full day (`/calendar/:date`):**
  - Read-only Ledger layout: the hero shows eaten of target, plus the stacked bar, four macro figures plus fibre, the meals list with ticks shown as static (not buttons), and the training card with the exercises done.
  - Back returns to the same month.
  - Today's date opens the Today tab instead.
- **Targets snapshot:**
  - `DayLog.targets?: Nutrients` is set by `buildDayLog`, `setTodaySession` and `switchDayType` from the day type in use.
  - History uses `log.targets ?? currentDayType(log.dayType).targets`.
  - Validation accepts an optional valid `targets`.
  - Sync needs no changes; it's a field on an existing record.
- **Performance:** one Dexie range query per month (`where('date').between(first, last, true, true)`). No full table scans.
- **Offline-first:** works entirely from local data and reloads on `dayLog:` remote changes.

## Review Focus

1. **Targets changed mid-month:** days logged before the change keep their old colours, because they use the snapshot. Days without a snapshot use the current targets. *(Task 1 test)*
2. **A day with only planned, unticked meals:** counts as not logged, not as under. *(Task 1 test)*
3. **Month layout around year ends and months that start on a Sunday,** e.g. February 2027 starts Monday and March 2026 starts Sunday: correct leading blanks, 28/29/30/31 days, with all weekday maths through `weekdayIndex`. *(Task 1 test)*
4. **Target kcal of 0 or missing:** no division by zero. The ratio is undefined and the band is "on target" when eaten is 0 as well; otherwise "over". *(Task 1 test)*
5. **Navigating to next month past today:** future days are disabled. The › button stops at the current month. *(Task 2 test)*

---

### Task 1: History logic and the targets snapshot

**Files:**
- Create: `src/core/history.ts`
- Modify: `src/core/types.ts` (`DayLog.targets?`), `src/core/day.ts` (set `targets` when building or switching), `src/db/validate.ts`, `src/db/dayLogs.ts` (`range`)
- Test: `src/core/history.test.ts`, `src/core/day.test.ts`, `src/db/repos.test.ts`, `src/db/backup.test.ts`

**Interfaces:**
- `type Band = 'on' | 'under' | 'over' | 'none' | 'future'`
- `daySummary(log: DayLog | undefined, fallbackTargets: Nutrients, date: string, today: string): { date: string; band: Band; eaten: Nutrients; targets: Nutrients; trained: boolean; session?: { name: string; done: number; total: number }; isToday: boolean }`
- `monthGrid(year: number, month: number): (string | null)[]`: Monday-first cells, `null` for the leading and trailing blanks, a length that is a multiple of 7, and dates as `YYYY-MM-DD`.
- `dayLogsRepo.range(from: string, to: string): Promise<DayLog[]>`, which excludes soft-deleted logs.

- [ ] **Step 1: Write failing tests:**
  - band edges: 89.9% → under, 90% → on, 105% → on, 105.1% → over
  - planned only → none
  - deleted → none
  - future → future
  - trained needs at least one exercise done
  - the snapshot wins over the fallback (Review Focus 1)
  - target 0 (Review Focus 4)
  - `monthGrid(2027, 2)` has 0 leading blanks and 28 days; `monthGrid(2026, 3)` has 6 leading blanks
  - `range` excludes deleted logs
  - validation and backup round-trip `targets`
  - `buildDayLog` sets `targets`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: day summaries, month grid and a targets snapshot for history`.

### Task 2: Calendar tab (cal-a) with the X-of-Y day card

**Files:**
- Create: `src/features/calendar/CalendarPage.tsx`, `src/features/calendar/DayCard.tsx`
- Modify: `src/app/App.tsx` (route `/calendar`, keeping `?m=YYYY-MM` in the URL so back returns to the month)
- Test: `CalendarPage.test.tsx`

**Behaviour:**
- Opens on the current month with today selected.
- ‹ › change the month, and › is disabled on the current month.
- Tapping a past day or today selects it and shows the DayCard. Tapping the selected day again, or the card, opens `/calendar/:date`, or the Today tab for today.
- It reloads on `dayLog:` remote changes for dates in the visible month.

- [ ] **Step 1: Write failing tests (seeded logs):**
  - The cells show the right band classes and a training dot.
  - The accessible names read like "30 December, 2,380 of 2,450 kcal, on target, trained".
  - The DayCard shows "2,380 of 2,450", "164 of 160 g protein", "271 of 280 g carbs" and "66 of 70 g fat", plus "Back · 6 of 6 done".
  - › is disabled on the current month and future cells are disabled (Review Focus 5).
  - Going back a month and back again keeps the selection.
  - A remote change recolours a day.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement to match cal-a, with the card per the constraints.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: calendar month grid with day card`.

### Task 3: Full day view

**Files:**
- Create: `src/features/calendar/DayPage.tsx` (route `/calendar/:date`)
- Modify: `src/features/today/` (extract the read-only pieces of the Ledger hero, macro figures and meal rows into shared components where it's cheap; don't change Today's behaviour)
- Test: `DayPage.test.tsx`

- [ ] **Step 1: Write failing tests:**
  - a past day shows the hero "2,380 of 2,450 kcal", the macro figures with fibre, the meals with static ticks and nothing tappable, and the training card with the exercises done
  - `/calendar/<today>` redirects to Today
  - an invalid date shows "That day doesn't exist." with a link back
  - a day with no log shows "Nothing logged on this day."
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS. Then run the full suite 3 times, typecheck, lint, build and check:sw.
- [ ] **Step 5:** Commit: `feat: read-only view of a past day`.
