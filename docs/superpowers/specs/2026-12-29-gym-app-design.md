# Personal Gym & Nutrition App: Design

Date: 2026-12-29
Status: approved 2026-12-29 (owner: start with this, adjust iteratively)

## Intent

A personal gym companion for one user (the owner), built to replace paid fitness and calorie apps. The main job is **food tracking**: knowing at any moment how many calories and macros are left today, and how a change of meal or portion affects that. The second job is a **daily checklist** for the day's meals and training session, generated from a fixed weekly routine that can be adjusted quickly on sick or travel days.

It will only ever have one user. There is no social, sharing, multi-user or commercial angle.

## Goals

1. Log food fast: scan a barcode and get calories, protein, carbs, fat and fibre.
2. Build reusable meals out of foods, with per-ingredient portions in grams and live totals.
3. Change any portion with immediate feedback on the day's remaining budget.
4. Track the day against daily targets for kcal, protein, carbs, fat and fibre.
5. Work from a fixed weekly template (training session + meals per weekday) and generate each day's checklist from it.
6. Swap today's training or a meal quickly without changing the template.
7. Never lose data, and keep working after a phone change (cloud-backed).
8. Work offline, for example at the gym with bad signal.

## Non-goals (for now)

- Gym equipment zones, gym map and equipment photos (future, see below).
- Weight and rep tracking per set (phase 2, optional).
- Gamification: XP, levels, streaks (possible later layer, not planned).
- Photo-of-plate AI calorie estimation.
- Native app store apps.
- Multi-user support, social features, sharing.

## Anti-goals (failure even if it "works")

- Logging a food takes more taps than the paid apps it replaces.
- Data loss: a cleared browser, new phone or iOS storage cleanup wipes history.
- Any recurring cost. Everything must run on free tiers.
- A generic, templated-looking UI (the owner explicitly rejected generic designs).

## Constraints

- **Platform:** installable web app (PWA) added to the phone's home screen. No App Store.
- **Phone OS:** iPhone (iOS Safari, installed to home screen). This is the primary test target. iOS Safari has no native `BarcodeDetector`, so use a JS decoder such as ZXing. Android support is nice-to-have, not required.
- **Label language:** food labels are in Bulgarian, English, or both on the same pack. OCR must load both `bul` and `eng` language data, and the label parser must recognise nutrient names in both languages (e.g. Енергия/Energy, Белтъци/Protein, Въглехидрати/Carbohydrate, Мазнини/Fat, Влакнини/Fibre), kJ/kcal pairs and decimal commas. Expect Open Food Facts coverage of Bulgarian products to be patchy, so the label fallback will be used regularly and must be good.
- **HTTPS** is required for camera access.
- **Cost:** free tiers only (hosting, database, food data, OCR).

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| 1. Phone-only (local storage, no backend) | Simplest and free, but data is lost on phone change or browser clear; no laptop access | Rejected: phone changes are a real concern |
| **2. Local-first on phone + automatic sync to Supabase (free tier)** | Slightly more setup; free tier pauses after ~1 week of inactivity (fine for daily use) | **Chosen by owner** |
| 3. Self-hosted backend | Costs money or maintenance for no benefit at one user | Rejected |

Visual directions were explored with mockups. Rejected: "Fuel Gauge" (neon dashboard), "Training Notebook" (brutalist), "The Plate" (editorial), "Body Map" (muscle recovery figure), "The Game" (RPG quest log). **Chosen: D, "The Pro Tool".** Reference mockup: `docs/superpowers/mockups/visual-direction-v2.html`, option D.

## Decided by the owner

### Food data
- **Primary:** barcode scan, looked up in Open Food Facts (free; per-100g kcal, protein, carbs, fat, fibre).
- **Fallback:** photo of the nutrition label, read on-device (free OCR, e.g. Tesseract.js). It pre-fills a form that the owner confirms or corrects before saving.
- Manual entry is always available as a last resort.
- **Food names are shown in English** (owner's decision). For Bulgarian products: use the English product name from Open Food Facts when it has one; otherwise translate the Bulgarian name automatically with a free translation service (builder's call which, e.g. MyMemory). Keep the original Bulgarian name too, so search matches either language. The English name can always be edited by hand.
- Every food scanned or entered is saved to a **personal food library**, so each product is entered only once and searchable afterwards.

### Macros and day types
Every food, meal and day shows **kcal, protein, carbs, fat and fibre**.

There are two **day types**, each with its own targets and default meals:
- **Training day:** daily targets (kcal + 4 macros) and a default list of meals. All training days share the same targets and meals.
- **Rest day:** its own daily targets and default list of meals.

### What counts as eaten
- A planned meal counts as eaten only when it is ticked.
- The Today header shows **eaten / target / left** from ticked items, plus a secondary line: "if you eat everything planned: X / target".
- Food added outside the plan (an extra snack scanned in) counts as eaten immediately.
- The "what's left" preview and "what fits" helper are measured against eaten (ticked) totals.

### Meals
- Saved meals are made of foods with portions in grams (e.g. "Chicken rice": chicken 150g + rice 200g + oil 10g).
- Adjusting a portion (per ingredient, or the meal as a whole) recalculates the meal's macros immediately.
- The day's remaining budget updates live while adjusting, before confirming.

### Weekly routine and the day
- A **weekly schedule**: each weekday is either a training day with a session (e.g. Mon chest, Tue back) or a rest day. Its meals and targets come from the day type.
- Each day's **checklist** is generated from the schedule plus day type: meals plus the training session, ticked off during the day.
- **Swap today's training:** pick another session or rest. Only today changes. Switching a training day to rest (or the reverse) switches today's targets to that day type and offers a one-tap swap to that day type's meals. *(Builder's call.)*
- **Swap or adjust a meal today:** replace it, change portions, or add extra food. Only today changes.
- No "shift the whole week" feature.

### Look and feel (direction D)
- Dark grey background, a single strong accent colour (blue in the mockup, adjustable).
- Fixed colour per macro used everywhere: protein red, carbs amber, fat purple, fibre green.
- Clean cards and tables, numbers first, no decoration.
- Large touch targets (at least 44px), usable one-handed.
- Should feel crafted, not like a default component library.
- **Today layout chosen: "Ledger"** (`docs/superpowers/mockups/today-layouts.html`, option 1). Calories left are the hero; one stacked bar for the four macros; each meal row has a thin macro-composition stripe; training card at the bottom. Font: Manrope.

## Navigation

A bottom tab bar (owner's request) with sections. Proposed *(builder's call on exact set)*:
**Today · Calendar · [Scan] · Plan · Settings**. Scan is a prominent centre button. Plan holds the meal library, day types, training sessions and weekly schedule.

## Screens

1. **Today:** calories eaten / target / left with a progress bar; four macro bars; meal checklist with kcal per meal; today's workout card (exercise list, "Start workout"); actions to scan/add food and swap.
2. **Scan / add food:** camera barcode scanner → result with per-100g macros → portion input (slider plus numeric entry) showing a live effect on today's remaining budget → add to a meal today. Fallback buttons: "Photo of label" and "Enter manually". Search over the personal food library.
3. **Meals library:** list of saved meals with totals; meal editor (add foods, set grams, live totals).
4. **Plan:** day types (training / rest: targets + default meals), weekly schedule (which weekday is which session or rest), meal library, training sessions.
4b. **Calendar (history):** month view of past days, each coloured by how close it landed to target; tap a day to see what was eaten. Weekly average kcal/macros vs target. *(Owner wants this in phase 1.)*
5. **Training sessions:** define sessions (name + ordered exercise list with target sets × reps). Phase 1 shows the list as a checklist. Phase 2 adds per-set logging.
6. **Settings:** accent colour, account/sync status, data export. (Targets live under Plan → day types.)

## Builder's calls (proposed, owner may override)

- "What's left" while dragging a portion slider is shown before confirming.
- A "what fits" helper: for a chosen food, show the largest portion that fits today's remaining calories.
- Sync conflicts: single user, so last-write-wins per record is acceptable.
- Login: Supabase email magic link or email + password, done once per device.
- Data export (JSON) in Settings as an extra safety net.
- Units: grams by default (ml for liquids); foods may also define "piece" or "serving" units (e.g. 1 egg = 50g), using the pack serving size from Open Food Facts when present.
- Past days store a snapshot of what was eaten; editing a saved meal later does not change history.
- Day boundary is local midnight.
- App UI language: English.
- Keep the free Supabase project from auto-pausing (e.g. a scheduled ping); with daily use this is a safety net only.

## Left to the builder

- Frontend framework, styling approach and component structure (TypeScript required).
- Local storage library and the sync mechanism with Supabase.
- Data model and Supabase schema, with Row Level Security so only the owner's account can read or write.
- Barcode and OCR library choices, provided both work on iOS Safari (Android Chrome is nice-to-have).
- Free static hosting provider.
- Testing approach.

## Phasing

- **Phase 1 (core):** food library + barcode/label/manual entry (Bulgarian + English OCR), training/rest day types with targets and meals, meals, weekly schedule, Today checklist with swaps, Calendar history, bottom tab navigation, sync and offline support, PWA install on iPhone.
- **Phase 2 (optional):** per-set weight/rep logging with last-session numbers and progression hints ("last 55kg × 10, try 57.5kg"), rest timer.
- **Future:** gym zones (name areas, tag each machine with zone + photo + note), then a floor-plan map built from a photo of the gym's evacuation plan with pins per machine; workouts point to the next machine's location.
