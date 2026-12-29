# Plan 1: Nutrition Core (Local-Only) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An installable iPhone PWA with the D look in which the owner can scan or enter foods, build meals, set training and rest day targets, and run today's meal checklist with live calories and macros left. Data is stored on the device only.

**Architecture:** Vite + React + TypeScript single-page PWA. Pure nutrition logic lives in `src/core/` (no React, no DB) and is unit-tested. Persistence goes through repository modules over Dexie (IndexedDB) in `src/db/`. Every library record (Food, Meal, DayType) has a uuid `id`, `updatedAt` and soft-delete `deletedAt?`, and every DayLog (keyed by `date`) has `updatedAt`, so that Plan 2 can add Supabase sync without a schema rewrite. UI is organised by feature under `src/features/`.

**Tech Stack:** Vite, React 19, TypeScript (strict), Tailwind CSS v4, React Router (HashRouter), Dexie, @fontsource/manrope, vite-plugin-pwa, @zxing/browser, Vitest + @testing-library/react + fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-29-gym-app-design.md`

### Roadmap (separate plans, written when reached)
1. **This plan:** nutrition core, local-only.
2. Supabase auth + local-first sync (removes the data-loss risk). JSON export moves into this plan as Task 10.
3. Training sessions + weekly schedule (weekday → session or rest), driving Today's day type automatically.
4. Label photo OCR (Bulgarian + English) + automatic English translation of food names.
5. Calendar history + weekly averages.
6. (Phase 2) Per-set weight/rep logging, progression hints, rest timer.

## Global Constraints

- Primary target: iPhone, iOS Safari, installed to the home screen. Must also run in desktop Chrome for development.
- Free tiers only, with no paid APIs.
- Nutrients everywhere: `kcal, protein, carbs, fat, fibre`. Foods store values per 100 g (or per 100 ml).
- Macro colours (fixed everywhere): protein `#f43f5e`, carbs `#f59e0b`, fat `#a855f7`, fibre `#22c55e`.
- Theme D tokens (Ledger layout): bg `#16181c`, raised `#1f2329`, sheet `#1e2126`, divider `#23262c`, border `#2b3038`, text `#e9ebee`, secondary `#a7adb5`, muted `#7d848e`, accent `#3b82f6` (accent is user-adjustable later). Font **Manrope** via `@fontsource/manrope` (bundled, works offline). Numbers use `font-variant-numeric: tabular-nums`.
- **Scan screen = C. Search first** (`docs/superpowers/mockups/scan-and-plan.html`, scan-c): title "Add food", search over the food library, a large "Scan a barcode" tile that opens the camera full screen, recent foods, then "Photo of label" (disabled until Plan 4) and "Enter manually".
- **Plan tab = C. Index** (same file, plan-c): grouped list like iPhone Settings: Days (Training day, Rest day with kcal and meal count), Library (Meals, Foods with counts), and later Weekly schedule and Training sessions. Each row opens its own screen; no segmented control.
- **Chosen layouts:** Today = **Ledger** (`docs/superpowers/mockups/today-layouts.html`, option 1). Portion sheet = **A. Slider** (`docs/superpowers/mockups/portion-sheet.html`, option A): unit chips, a big amount, a slider with a green "most that fits" mark on the track, a "Left after this" box with the day's stacked macro bar updating live, and a full-width "Add N g to today" button.
- Number formatting: always `formatInt` (`Intl.NumberFormat('en-US')`), never bare `toLocaleString()`.
- Touch targets ≥ 44px. UI language English.
- A planned meal counts as eaten only when ticked. Ad-hoc food counts as eaten immediately.
- Day log entries are snapshots: editing a saved meal or food never changes existing day logs.
- Day boundary = local midnight; dates are stored as `YYYY-MM-DD` local.
- Bottom tabs: **Today · Calendar · [Scan] · Plan · Settings** (Calendar and Settings are placeholders in this plan).
- Default targets (owner edits them): training `{kcal:2400, protein:160, carbs:280, fat:70, fibre:30}`, rest `{kcal:2100, protein:160, carbs:205, fat:70, fibre:30}`.

## Review Focus

1. **Open Food Facts product with incomplete nutrients** (kcal missing but kJ present, fibre missing): kcal is derived from kJ ÷ 4.184, missing macros become 0, and the food is marked `incomplete: true` so the form asks the owner to check. *(Task 4 test)*
2. **Barcode not in Open Food Facts, or no network at the gym:** goes straight to the manual form with the barcode pre-filled, never a dead end or spinner. *(Task 8 test)*
3. **Amounts typed with a decimal comma, empty, zero or negative** ("12,5", "", "0", "-3"): portions must be > 0 (`parseAmount`); nutrient values may be 0 (`parseNutrient`, ≥ 0: fibre in meat, kcal in Coke Zero). Invalid input disables save and never puts NaN in the totals. *(Task 2 + Task 5 tests)*
4. **App left open past midnight:** on focus/visibility, Today switches to the new date's log instead of adding to yesterday. *(Task 7 test)*
5. **Over target:** "left" never shows a negative number like "-120 kcal left". It shows "120 over" in a warning style. "What fits" returns 0 g when nothing fits. *(Task 2 + Task 7 tests)*

## Amendments after PR review (these override the task text below)

- **Routing:** `App` contains no router. `main.tsx` wraps it in `HashRouter` (GitHub Pages has no SPA fallback; the base is `/gym-app/`). Tests wrap it in `MemoryRouter`. Vite `base: '/gym-app/'`; manifest `scope` and `start_url` `/gym-app/`.
- **Safe areas:** top (`env(safe-area-inset-top)`) and bottom.
- **Startup:** call `navigator.storage.persist()`.
- **Parsers:** `parseAmount` (> 0) for portions; `parseNutrient` (≥ 0) for nutrient fields.
- **`maxGramsThatFit`:** `kcalLeft <= 0 ? 0 : per100.kcal <= 0 ? Infinity : Math.floor(kcalLeft*100/per100.kcal)`. (100 kcal, 57 left) → 57. The UI renders `Infinity` as "No limit".
- **Open Food Facts:**
  - 404, `status:0` or any other non-2xx → `not_found`. Only a fetch `TypeError`, abort or timeout → `offline`.
  - A product with no nutriments → `found` with the name kept, zeros and `incomplete:true`.
  - Liquids: `product_quantity_unit` first, else the regex `/(ml|l|мл|л)\s*$/i` on `quantity`.
  - Energy fallback: `energy-kcal_100g` → `energy-kj_100g/4.184` → `energy_100g/4.184`.
  - `normalizeBarcode`: 12-digit UPC-A → EAN-13 with a leading 0. Store and look up normalised codes.
- **Soft delete:** `deletedAt?` on Food, Meal and DayType; `remove` soft-deletes; lists exclude deleted records.
- **Dangling references:** `buildDayLog` skips missing or deleted meals and foods (test). Deleting a meal also removes its id from every `DayType.mealIds` (test).
- **Day rollover:** `useToday` also sets a timer to the next local midnight, in addition to the `visibilitychange`/`focus` checks.
- **Meal items:** `LoggedItem` gets `itemId: string`. `setEntryGrams(log, entryId, itemId, grams)`.
- **Today meal edits (spec goal 3):** add pure `replaceEntry(log, entryId, meal: Meal, foods: Map<string,Food>): DayLog`, which keeps `planned` and resets `ticked:false`. The Today UI gets an entry menu: "Change amounts" (per-item grams, live totals) and "Swap for another meal". Tests: swapping a planned breakfast for another meal updates the planned and eaten totals; changing an item's grams updates them too.
- **Portion sheet:** default portion = the food's `serving` unit grams, else 100 g. Minimum 5 g. Quantity is entered in the selected unit; grams = qty × `unit.grams`. "Last time" preset = the last grams logged for that food (any day).
- **Scan:** the Scan page also has a search box over the personal food library. Picking a food → portion sheet → asks "Add to which meal?" (today's planned entries + "Extra (not planned)"). Adding to a planned entry appends an item to it; Extra creates an ad-hoc entry.
- **Fixed MealEditor numbers:** totals are 260 + 247.5 = 507.5 → shown as **508 kcal**; after rice 250 g → **573 kcal**.
- **Task 9 deploy:** workflow uses `actions/configure-pages`, `actions/upload-pages-artifact` (path `dist`) and `actions/deploy-pages`, with `permissions: {pages: write, id-token: write}` and `environment: github-pages`.
- **Task 10 (new): JSON export/import in Settings.** `exportAll(): Promise<Blob>` (all tables, versioned `{version:1, exportedAt, foods, meals, dayTypes, dayLogs}`) and `importAll(file): Promise<void>` (replace, after a confirm dialog). Round-trip test. This is the only backup until Plan 2.

---

### Task 1: Scaffold, theme and tab shell

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/app/App.tsx`, `src/app/TabBar.tsx`, `src/app/theme.css`, `src/test/setup.ts`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/apple-touch-icon.png`
- Test: `src/app/App.test.tsx`

**Interfaces:**
- Produces: routes `/` (Today), `/calendar`, `/scan`, `/plan`, `/settings`; `<App />`; Tailwind theme variables `--color-bg, --color-card, --color-divider, --color-text, --color-muted, --color-accent, --color-protein, --color-carbs, --color-fat, --color-fibre`.

- [ ] **Step 1:** Scaffold with `npm create vite@latest . -- --template react-ts`, then add the deps from Tech Stack. Configure Vitest (jsdom, `src/test/setup.ts` imports `@testing-library/jest-dom` and `fake-indexeddb/auto`). Add scripts `dev`, `build`, `test`, `typecheck`.
- [ ] **Step 2: Write the failing test** `App.test.tsx › renders five tabs and Today by default`: render `<App />` in a MemoryRouter at `/`, then assert the tab links `Today`, `Calendar`, `Scan`, `Plan` and `Settings` exist (by role `link`, accessible name), and that the heading `Today` is visible.
- [ ] **Step 3:** Run `npm test -- App`. Expected: FAIL.
- [ ] **Step 4:** Implement `App` with the routes, placeholder pages and a fixed `TabBar` with Scan as the raised centre button (accent background, 56px). Inline SVG icons, no emoji. Safe-area padding: `env(safe-area-inset-bottom)`. Put the theme tokens in `theme.css` via Tailwind v4 `@theme`.
- [ ] **Step 5:** Configure `vite-plugin-pwa`: manifest name "Gym", `display: standalone`, `background_color`/`theme_color` `#121417`, the icons, and `registerType: autoUpdate`. In `index.html`, add `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style=black-translucent`, `apple-touch-icon`, and `viewport-fit=cover`.
- [ ] **Step 6:** Run `npm test && npm run typecheck && npm run build`. Expected: all pass, and `dist/manifest.webmanifest` exists.
- [ ] **Step 7:** Commit: `feat: scaffold PWA with theme D and tab shell`.

### Task 2: Nutrition math (pure core)

**Files:**
- Create: `src/core/types.ts`, `src/core/nutrition.ts`, `src/core/amount.ts`
- Test: `src/core/nutrition.test.ts`, `src/core/amount.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `type Nutrients = { kcal: number; protein: number; carbs: number; fat: number; fibre: number }`
  - `type FoodUnit = { label: string; grams: number }` (e.g. `{label:'piece', grams:50}`)
  - `type Food = { id: string; name: string; nameOriginal?: string; barcode?: string; per100: Nutrients; per: 'g'|'ml'; units: FoodUnit[]; source: 'off'|'label'|'manual'; incomplete?: boolean; updatedAt: number }`
  - `type MealItem = { foodId: string; grams: number }`
  - `type Meal = { id: string; name: string; items: MealItem[]; updatedAt: number }`
  - `type DayTypeId = 'training'|'rest'`
  - `type DayType = { id: DayTypeId; targets: Nutrients; mealIds: string[]; updatedAt: number }`
  - `type LoggedItem = { foodId: string; foodName: string; grams: number; per100: Nutrients }` (snapshot)
  - `type LogEntry = { id: string; name: string; items: LoggedItem[]; planned: boolean; ticked: boolean; sourceMealId?: string }`
  - `type DayLog = { date: string; dayType: DayTypeId; entries: LogEntry[]; updatedAt: number }`
- Produces (`nutrition.ts`): `ZERO: Nutrients`, `nutrientsFor(per100: Nutrients, grams: number): Nutrients`, `sumNutrients(list: Nutrients[]): Nutrients`, `entryTotals(e: LogEntry): Nutrients`, `dayTotals(log: DayLog): { eaten: Nutrients; planned: Nutrients }`, `remaining(targets: Nutrients, eaten: Nutrients): { left: Nutrients; over: Nutrients }`, `maxGramsThatFit(per100: Nutrients, kcalLeft: number): number`
- Produces (`amount.ts`): `parseAmount(input: string): number | null`

- [ ] **Step 1: Write failing tests:**
  - `nutrientsFor({kcal:130,protein:2.7,carbs:28,fat:0.3,fibre:0.4}, 200)` → `{kcal:260,protein:5.4,carbs:56,fat:0.6,fibre:0.8}` (use `toBeCloseTo`).
  - `dayTotals` with entries [planned+ticked 520 kcal, planned+unticked 650, adhoc (planned:false, ticked:false) 180] → `eaten.kcal === 700`, `planned.kcal === 1350`.
  - `remaining({kcal:2400,…}, {kcal:2520,…})` → `left.kcal === 0`, `over.kcal === 120`. With eaten 1420 → `left.kcal === 980`, `over.kcal === 0`.
  - `maxGramsThatFit({kcal:400,…}, 980)` → `245`. With kcalLeft `0` or `-50` → `0`. With `per100.kcal === 0` → `Infinity`.
  - `parseAmount`: `"12,5"`→12.5, `"200"`→200, `" 7.25 "`→7.25, `""`→null, `"0"`→null, `"-3"`→null, `"abc"`→null, `"1,2,3"`→null.
- [ ] **Step 2:** Run `npm test -- core`. Expected: FAIL.
- [ ] **Step 3:** Implement. `nutrientsFor` = per100 × grams / 100 for each field. `maxGramsThatFit` = `Math.floor(kcalLeft / per100.kcal * 100)`, clamped at ≥ 0. Eaten in `dayTotals` = entries where `ticked || !planned`.
- [ ] **Step 4:** Run `npm test -- core`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: nutrition math and amount parsing`.

### Task 3: Local database and repositories

**Files:**
- Create: `src/db/db.ts`, `src/db/foods.ts`, `src/db/meals.ts`, `src/db/dayTypes.ts`, `src/db/dayLogs.ts`, `src/core/id.ts`, `src/core/date.ts`
- Test: `src/db/repos.test.ts`, `src/core/date.test.ts`

**Interfaces:**
- Consumes: types from Task 2.
- Produces:
  - `newId(): string` (`crypto.randomUUID()`), `localDate(d?: Date): string` (`YYYY-MM-DD` in local time)
  - Dexie `db` with tables `foods` (`id, barcode, name, nameOriginal, updatedAt`), `meals` (`id, updatedAt`), `dayTypes` (`id`), `dayLogs` (`date`)
  - `foodsRepo: { put(f: Omit<Food,'id'|'updatedAt'> & {id?:string}): Promise<Food>; get(id): Promise<Food|undefined>; byBarcode(code: string): Promise<Food|undefined>; search(q: string): Promise<Food[]>; all(): Promise<Food[]> }`
  - `mealsRepo: { put(m: Omit<Meal,'id'|'updatedAt'> & {id?:string}): Promise<Meal>; get(id); all(); remove(id) }`
  - `dayTypesRepo: { get(id: DayTypeId): Promise<DayType>; put(d: DayType): Promise<void> }` (`get` seeds the default targets from Global Constraints on first call)
  - `dayLogsRepo: { get(date: string): Promise<DayLog|undefined>; put(log: DayLog): Promise<void> }`
  - Every `put` sets `updatedAt = Date.now()`.

- [ ] **Step 1: Write failing tests:** `localDate(new Date(2026,11,30,23,59))` → `"2026-12-30"`. Foods round-trip. `search('кисело')` finds a food whose `nameOriginal` is `"Кисело мляко"` and whose `name` is `"Yogurt"`. `search('yog')` is case-insensitive and finds it too. `byBarcode` finds the food by its barcode. `dayTypesRepo.get('rest')` on an empty DB returns rest defaults with kcal 2100. Each `put` bumps `updatedAt`.
- [ ] **Step 2:** Run `npm test -- db date`. Expected: FAIL.
- [ ] **Step 3:** Implement. `search` filters in JS (`toLocaleLowerCase` on `name` and `nameOriginal`, substring match); a personal library is small.
- [ ] **Step 4:** Run `npm test -- db date`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: dexie storage and repositories`.

### Task 4: Open Food Facts lookup

**Files:**
- Create: `src/core/off.ts`
- Test: `src/core/off.test.ts`, `src/core/__fixtures__/off-full.json`, `src/core/__fixtures__/off-kj-only.json`

**Interfaces:**
- Consumes: `Food`, `FoodUnit` from Task 2.
- Produces: `type FoodDraft = Omit<Food,'id'|'updatedAt'>`; `mapOffProduct(code: string, product: unknown): FoodDraft | null`; `lookupBarcode(code: string, fetchFn?: typeof fetch): Promise<{status:'found'; draft: FoodDraft} | {status:'not_found'} | {status:'offline'}>`

- [ ] **Step 1: Write failing tests:**
  - Full fixture: `nutriments['energy-kcal_100g']=389`, `proteins_100g=13`, `carbohydrates_100g=60`, `fat_100g=7`, `fiber_100g=10`, `product_name_bg='Овесени ядки'`, `product_name_en='Rolled oats'`, `serving_quantity=40`. Expect `name 'Rolled oats'`, `nameOriginal 'Овесени ядки'`, `per100` to match, `units` to contain `{label:'serving', grams:40}`, `source 'off'`, and `incomplete` falsy.
  - kJ-only fixture: `energy-kj_100g=1000`, no kcal, no fibre. Expect `kcal ≈ 239`, `fibre 0`, `incomplete true`.
  - `product_name_en` missing → `name` = `product_name`, falling back to `product_name_bg`; `nameOriginal` = the Bulgarian name when present.
  - `lookupBarcode` with mocked fetch returning `{status:0}` → `not_found`. Fetch throwing a `TypeError` → `offline`.
- [ ] **Step 2:** Run `npm test -- off`. Expected: FAIL.
- [ ] **Step 3:** Implement. Endpoint: `https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=product_name,product_name_en,product_name_bg,nutriments,serving_quantity,quantity`. Add a 6 s `AbortController` timeout; a timeout counts as `offline`. Volume products (where `quantity` ends in `ml` or `l`) get `per: 'ml'`. Translating names that only exist in Bulgarian is Plan 4; for now `name` falls back to the Bulgarian text.
- [ ] **Step 4:** Run `npm test -- off`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: open food facts barcode lookup`.

### Task 5: Food library and food form (Plan tab › Foods)

**Files:**
- Create: `src/features/foods/FoodForm.tsx`, `src/features/foods/FoodList.tsx`, `src/features/plan/PlanPage.tsx`
- Test: `src/features/foods/FoodForm.test.tsx`

**Interfaces:**
- Consumes: `foodsRepo`, `parseAmount`, `FoodDraft`.
- Produces: `<FoodForm initial?: Partial<FoodDraft> & {id?: string} onSaved(food: Food): void />` (used by Scan in Task 8); `PlanPage` with sections Foods · Meals · Day types (sub-navigation as segmented control).

- [ ] **Step 1: Write failing tests:** Typing "Rice", kcal "130", protein "2,7", carbs "28", fat "0,3", fibre "0,4" and saving calls `onSaved` with `per100.protein === 2.7`. Save stays disabled while kcal is empty. A unit row "piece = 50" is saved as `units:[{label:'piece',grams:50}]`. `initial.incomplete === true` shows the text "Check these values".
- [ ] **Step 2:** Run `npm test -- FoodForm`. Expected: FAIL.
- [ ] **Step 3:** Implement the form (name, original name, per g/ml toggle, five nutrient fields with `inputMode="decimal"`, units list) and the list with search input.
- [ ] **Step 4:** Run `npm test -- FoodForm`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: food library and food form`.

### Task 6: Meals and day types (Plan tab)

**Files:**
- Create: `src/features/meals/MealEditor.tsx`, `src/features/meals/MealList.tsx`, `src/features/meals/FoodPicker.tsx`, `src/features/daytypes/DayTypeEditor.tsx`, `src/features/shared/MacroBars.tsx`
- Test: `src/features/meals/MealEditor.test.tsx`, `src/features/daytypes/DayTypeEditor.test.tsx`

**Interfaces:**
- Consumes: `mealsRepo`, `foodsRepo`, `dayTypesRepo`, `nutrientsFor`, `sumNutrients`.
- Produces: `<MacroBars value: Nutrients targets?: Nutrients />` (four bars in the fixed macro colours, reused by Today); `<FoodPicker onPick(food: Food): void />`.

- [ ] **Step 1: Write failing tests:**
  - MealEditor: add Rice (130 kcal/100g) at 200 g and Chicken (165) at 150 g, and the total shows `508 kcal`. Change rice to 250 g and the total shows `573 kcal` without saving. "Scale ×1.5" multiplies every item's grams (rice 375, chicken 225). Saving persists to `mealsRepo`.
  - DayTypeEditor: the training and rest tabs each show their own targets. Editing rest kcal to 2000 and saving persists it, and training stays at 2400. Adding meal "Oats + whey" to training's default meals persists it in `mealIds`, in order.
- [ ] **Step 2:** Run `npm test -- MealEditor DayTypeEditor`. Expected: FAIL.
- [ ] **Step 3:** Implement. Show kcal rounded to whole numbers and macros to whole grams.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: meal editor and day type targets`.

### Task 7: Today screen

**Files:**
- Create: `src/core/day.ts`, `src/features/today/TodayPage.tsx`, `src/features/today/PortionSheet.tsx`, `src/features/today/useToday.ts`
- Test: `src/core/day.test.ts`, `src/features/today/TodayPage.test.tsx`

**Interfaces:**
- Consumes: repos, `dayTotals`, `remaining`, `maxGramsThatFit`, `MacroBars`, `FoodPicker`.
- Produces (`day.ts`, pure): `buildDayLog(date: string, dayType: DayType, meals: Meal[], foods: Map<string, Food>): DayLog` (one planned, unticked entry per `mealIds` item, in order, items snapshotted); `toggleEntry(log, entryId): DayLog`; `addAdhoc(log, food: Food, grams: number): DayLog` (`planned:false`, name = food name); `setEntryGrams(log, entryId, foodId, grams): DayLog`; `switchDayType(log, dayType: DayType, swapMeals: boolean, meals, foods): DayLog` (when swapping, it replaces only planned *unticked* entries and keeps ticked and ad-hoc ones).
- Produces (`useToday.ts`): `useToday(): { log: DayLog; dayType: DayType; totals; actions }`. It loads or creates today's log (default day type `training` until Plan 3) and re-checks `localDate()` on `visibilitychange`/`focus`.
- Produces (`PortionSheet.tsx`): `<PortionSheet food: Food kcalLeftNow: number onConfirm(grams: number): void />`, used by Today and Scan.

- [ ] **Step 1: Write failing tests (`day.test.ts`):** `buildDayLog` makes the entries in `mealIds` order with `planned:true, ticked:false`. After `buildDayLog`, editing the source meal's grams in `meals` doesn't change the log (snapshot). `switchDayType(…, swapMeals:true)` keeps a ticked breakfast and an ad-hoc snack and replaces the rest with rest-day meals. `swapMeals:false` changes only `dayType`.
- [ ] **Step 2: Write failing tests (`TodayPage.test.tsx`, seeded DB):** the header shows `1,420 / 2,400` and `980 left` after ticking meals worth 520 and 900. The secondary line reads `If you eat everything planned: 2,250 / 2,400`. With eaten over target it shows `120 over` and no negative number. PortionSheet for a 400 kcal/100g food with 980 left: entering `100` shows `580 left after this`, and "Most that fits" shows `245 g`. Firing `visibilitychange` after mocking the date to the next day shows the new date's log.
- [ ] **Step 3:** Run `npm test -- day TodayPage`. Expected: FAIL.
- [ ] **Step 4:** Implement to match the D mockup (`docs/superpowers/mockups/visual-direction-v2.html`, option D): calories card with progress bar and `MacroBars`, meals card with tick rows (44px), a training/rest chip that opens the switch dialog ("Also switch to rest-day meals?"), and the "+ Add food" button opening FoodPicker, then PortionSheet. The PortionSheet has a slider (0–2× default portion, step 5 g) plus a numeric input, a unit chips row (g / piece / serving from `food.units`), and a live "left after this" line.
- [ ] **Step 5:** Run `npm test -- day TodayPage`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat: today screen with live remaining budget`.

### Task 8: Scan screen

**Files:**
- Create: `src/features/scan/ScanPage.tsx`, `src/features/scan/BarcodeScanner.tsx`
- Test: `src/features/scan/ScanPage.test.tsx`

**Interfaces:**
- Consumes: `lookupBarcode`, `foodsRepo.byBarcode`, `FoodForm`, `PortionSheet`, `addAdhoc` via `useToday().actions`.
- Produces: `<BarcodeScanner onDetected(code: string): void />` wrapping `@zxing/browser` `BrowserMultiFormatReader` with the rear camera (`facingMode: 'environment'`). EAN-13, EAN-8, UPC-A and UPC-E.

- [ ] **Step 1: Write failing tests (mock `BarcodeScanner` so the test calls `onDetected`, and mock `lookupBarcode`):** a code already in the library skips the network and opens PortionSheet. `found` saves to the library and opens PortionSheet. `not_found` opens FoodForm with the barcode pre-filled and the message "Not in the food database. Enter it once and it's saved". `offline` opens FoodForm with "No connection. Enter it manually". Confirming a portion adds an ad-hoc entry to today and navigates to `/`. The "Enter manually" button is always visible.
- [ ] **Step 2:** Run `npm test -- ScanPage`. Expected: FAIL.
- [ ] **Step 3:** Implement. Stop the camera stream on unmount and after detection. If camera permission is denied, show a message plus the manual button. Reserve a disabled "Photo of label" button for Plan 4.
- [ ] **Step 4:** Run `npm test -- ScanPage`. Expected: PASS.
- [ ] **Step 5:** Manual check in desktop Chrome on `localhost` (camera works without SSL on localhost): scan a barcode shown on a phone screen.
- [ ] **Step 6:** Commit: `feat: barcode scan flow`.

### Task 9: Deploy and install on iPhone

**Files:**
- Create: `README.md` (replace), `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`

- [ ] **Step 1:** Add CI: on push and PR, run `npm ci`, `npm run typecheck`, `npm test` and `npm run build`.
- [ ] **Step 2:** Push and confirm CI is green (`gh run watch`).
- [ ] **Step 3:** Deploy to **GitHub Pages** (the repo is public). Add `.github/workflows/deploy.yml` that builds on push to `main` and publishes `dist` with `actions/deploy-pages`. Set Vite `base: '/gym-app/'` and the PWA manifest `scope`/`start_url` to `/gym-app/`. Enable Pages with `gh api -X POST repos/NoobCoder1209/gym-app/pages -f build_type=workflow`. Expected: `https://noobcoder1209.github.io/gym-app/` serves the app over HTTPS.
- [ ] **Step 4 (owner, on iPhone):** Open the HTTPS URL in Safari → Share → Add to Home Screen. Launch it, allow the camera, scan one real product and add it to today. Then close and relaunch the app and check the entry is still there.
- [ ] **Step 5:** Write the README with the dev commands, the deploy URL and the install steps. Commit: `docs: readme, ci and install steps`.
