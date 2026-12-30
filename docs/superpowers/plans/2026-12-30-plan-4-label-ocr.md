# Plan 4: Nutrition Label Photo (Bulgarian + English) and English Food Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a product isn't in Open Food Facts (common for Bulgarian products), the owner photographs the nutrition table. The app reads it **on the phone** and fills in the food form, marking values it's unsure about. Bulgarian food names (from the label flow, manual entry or Open Food Facts) get an English display name from a free translation service, while the Bulgarian original is kept for search.

**Architecture:**
- `src/label/`: image capture and preprocessing (canvas), a lazy-loaded Tesseract.js worker (`bul+eng`), and a pure parser from OCR text to nutrients with per-field confidence.
- `src/translate/`: a small MyMemory client with a local cache.
- The UI is the existing `FoodForm` with a photo thumbnail and "read" / "check" field states (mockup `label-review.html`, option **label-a**).

**Tech Stack:** existing, plus `tesseract.js` (v5+), which is lazy-loaded so it stays out of the main bundle.

**Spec:** `docs/superpowers/specs/2026-12-29-gym-app-design.md`. Relevant parts:
- "Food data": a label-photo fallback with on-device OCR, a pre-filled form the owner confirms, and Bulgarian + English labels.
- "Food names are shown in English", translated by a free service with the original kept.

Owner's choices on 2026-12-30: review screen **A** (`docs/superpowers/mockups/label-review.html`). Name translation as specified, plus a Settings switch to turn it off.

## Global Constraints

- **On-device OCR, free.**
  - Images never leave the phone.
  - Tesseract language data (`bul`, `eng`, the "fast" models) downloads on first use from the jsDelivr tessdata CDN and is cached by Tesseract in IndexedDB.
  - It is **not** in the service worker precache, because it's too big.
  - The first use needs a connection. Show "Downloading the label reader (about 6 MB, once)…" with progress. Offline on first use shows "The label reader needs a connection the first time. Enter it manually for now." with a button to the manual form.
- **Capture:**
  - `<input type="file" accept="image/*" capture="environment">`. It's reliable on iOS standalone and opens the camera.
  - Also allow picking from Photos: a second button without `capture`.
  - EXIF orientation is handled by `createImageBitmap(file, { imageOrientation: 'from-image' })`.
- **Preprocessing:** scale so the long side is 2000 px, convert to grayscale, stretch contrast (histogram percentiles 2–98), no binarisation (Tesseract does its own). It runs in a canvas on the main thread with a spinner; the target is under 1 s on an iPhone.
- **Parser.** It's pure, never throws, and is tested on fixtures. It recognises:
  - kcal: `Енергия`, `Енергийна стойност`, `Energy`, `kcal`, `ккал`
  - protein: `Белтъци`, `Протеини`, `Protein`
  - carbs: `Въглехидрати`, `Carbohydrate(s)`
  - fat: `Мазнини`, `Fat`
  - fibre: `Влакнини`, `Фибри`, `Fibre`, `Fiber`, `Хранителни влакнини`
  - Lines with `от които` / `of which` (saturates, sugars) are **excluded**.
  - Decimal comma, `<0,5 g` → 0.5 marked **check**, kJ only → kcal ÷ 4.184 marked **check**.
  - `per 100 g` / `на 100 g` / `100 ml` decides `per`.
  - Common OCR confusions inside numbers (`O`→`0`, `l`/`I`→`1`, `S`→`5`) are fixed only in numeric tokens.
- **Confidence:** a field is **check** when:
  - its OCR word confidence is under 70, or
  - it was derived (kJ, `<`), or
  - it's missing, or
  - kcal and the macros disagree by more than 15% (all fields involved are marked).
- **Names.** The label flow doesn't OCR the product name (too unreliable). The owner types it in Bulgarian or English.
- **Translation:**
  - When a name contains Cyrillic and the Settings switch **Translate food names to English** is on (the default), call `GET https://api.mymemory.translated.net/get?q=<name>&langpair=bg|en`.
  - The result becomes `name` and the Bulgarian goes to `nameOriginal`.
  - Only the product name is sent: no email, user id or other data.
  - Timeout 5 s. Failures and offline keep the Bulgarian name silently.
  - Results are cached in localStorage by source text. Never re-translate a name the owner edited.
  - Applies to Open Food Facts products whose only name is Bulgarian (Plan 1 Task 4 left this for Plan 4), to manual foods and to label foods.
- **Look:** Ledger tokens; label-a, with a photo thumbnail (tap to view full size), a blue border for "read", amber plus "· check" for unsure, and a legend line.

## Review Focus

1. **A label where saturates or sugars come before the main value** ("Мазнини 9,8 g, от които наситени 1,2 g"): fat is 9.8, never 1.2. *(Task 2 fixture)*
2. **Two columns ("на 100 g" and "на порция 30 g"):** the parser takes the per-100 column, the first number after the label word on the same line, and marks it check if the header is ambiguous. *(Task 2 fixture)*
3. **A blurry photo where nothing parses:** the form opens with every field empty and the notice "Couldn't read the label. Try again in better light, or type the values." Never a crash or a spinner that never ends. *(Task 3 test)*
4. **A translation that comes back empty, the same as the input, or as a MyMemory warning** (e.g. "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS"): keep the original and don't cache it. *(Task 4 test)*
5. **Memory on iPhone:** the worker is terminated after each read, and bitmaps and canvases are released. Opening the label reader five times in a row doesn't keep growing memory. *(Task 1: a test asserts terminate and close are called.)*

---

### Task 1: Capture, preprocessing and the OCR worker

**Files:**
- Create: `src/label/capture.ts`, `src/label/preprocess.ts`, `src/label/ocr.ts`
- Test: `src/label/ocr.test.ts`, `src/label/preprocess.test.ts`
- Modify: `package.json` (add `tesseract.js`)

**Interfaces:**
- `preprocess(file: File): Promise<{ canvas: HTMLCanvasElement; thumbUrl: string; release(): void }>`
- `readLabel(image: HTMLCanvasElement, onProgress?: (p: { stage: 'download' | 'read'; progress: number }) => void, deps?: { createWorker }): Promise<{ text: string; words: { text: string; confidence: number; line: number }[] } | { error: 'offline_first_use' | 'failed' }>`
  - Uses `await import('tesseract.js')` and `createWorker(['bul', 'eng'], 1, { logger })`.
  - Always calls `terminate()` in a `finally`.

- [ ] **Step 1: Write failing tests (mock `tesseract.js`):**
  - progress reports `download`, then `read`
  - `terminate` is called on both success and failure
  - a network failure while loading languages returns `offline_first_use`
  - `preprocess` scales a 4000×3000 image to a long side of 2000 and calls `release()`, which closes the bitmap and revokes the URL (`createImageBitmap` is stubbed)
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS. Confirm the main bundle didn't grow by more than 10 kB (Tesseract is a separate chunk).
- [ ] **Step 5:** Commit: `feat: on-device label reading (tesseract, bul+eng)`.

### Task 2: Label parser

**Files:**
- Create: `src/label/parse.ts`, `src/label/__fixtures__/*.txt` (at least 8: BG simple, EN simple, BG+EN mixed, kJ only, two columns, `<0,5`, OCR noise, nothing readable)
- Test: `src/label/parse.test.ts`

**Interfaces:**
- `parseLabel(ocr: { text: string; words: {text; confidence; line}[] }): { per: 'g' | 'ml'; values: Partial<Nutrients>; check: Set<keyof Nutrients>; found: number }`

- [ ] **Step 1: Write failing tests,** one per fixture, with exact expected values, plus the five Review Focus cases. For example:
  - `"Енергия 1520 kJ / 363 kcal"` → kcal 363
  - `"Енергия 1520 kJ"` → kcal 363.3, check
  - `"Мазнини 9,8 g\nот които наситени 1,2 g"` → fat 9.8
  - `"Белтъци <0,5 g"` → protein 0.5, check
  - `"100 ml"` → per `ml`
  - kcal 363 with macros P 11, C 58, F 9.8, Fib 6.1 (calculated 377, a 3.8% difference) → no mismatch check
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: parse bulgarian and english nutrition labels`.

### Task 3: Label flow in Scan and the label-a review form

**Files:**
- Create: `src/features/scan/LabelFlow.tsx`
- Modify: `src/features/scan/ScanPage.tsx` (enable "Photo of label"; also offer it on the not-found and offline forms), `src/features/foods/FoodForm.tsx` (optional `readFields`, `checkFields`, `photoUrl` props and a notice)
- Test: `LabelFlow.test.tsx`, `FoodForm.test.tsx`

**Behaviour:**
- "Photo of label" offers "Take photo" (camera) and "Choose from Photos".
- Then preprocessing, then OCR with progress. The download step shows the size note.
- Then FoodForm (label-a):
  - photo thumbnail, filled values, `source: 'label'`
  - the barcode carried over if the flow came from a not-found scan
  - `incomplete: true` when any value needs checking
  - the legend line
- Saving continues into the portion sheet, as with barcode foods.
- Empty parse → empty form with the Review Focus 3 notice.
- Offline on first use → the notice plus "Enter manually".

- [ ] **Step 1: Write failing tests (OCR mocked):**
  - happy path: the fields filled, read and check borders shown, save, then the portion sheet
  - not-found barcode → label → saved with the barcode
  - empty parse notice
  - the offline first-use notice
  - Review Focus 5: release is called after the form opens
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement to match label-a.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: photo of label fills the food form`.

### Task 4: English names via translation, and the Settings switch

**Files:**
- Create: `src/translate/translate.ts`
- Modify: `src/features/foods/FoodForm.tsx` (on save, when the name has Cyrillic and the owner didn't type an English name), `src/core/off.ts` caller in ScanPage (OFF products with only a Bulgarian name), `src/features/settings/SettingsPage.tsx` (the switch, stored in localStorage `gym:translate-names`, default on)
- Test: `translate.test.ts`, extend `FoodForm.test.tsx` and `ScanPage.test.tsx`

**Interfaces:**
- `translateName(bg: string, fetchFn?): Promise<string | null>`. Returns null on failure, an empty result, an unchanged result or a `MYMEMORY WARNING`. It caches successes in localStorage (`gym:tr:<text>`) and uses a 5 s timeout.
- `hasCyrillic(s: string): boolean`

**Behaviour:**
- The name field shows "Translated from Овесени бисквити" under the English name, and the owner can edit it.
- If the owner edits the English name, that's final and never re-translated.
- With the switch off, nothing is sent and the name stays as typed.

- [ ] **Step 1: Write failing tests:**
  - "Овесени бисквити" → "Oat biscuits" is stored as `name`, with the original in `nameOriginal`
  - a cache hit makes no fetch
  - a warning, empty result, timeout or offline keeps the original and isn't cached (Review Focus 4)
  - with the switch off, no fetch happens
  - an OFF product with only `product_name_bg` gets an English name
  - a name the owner typed in English is never sent
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS. Then run the full suite 3 times, typecheck, lint, build and check:sw.
- [ ] **Step 5:** Commit: `feat: english names for bulgarian foods, with a settings switch`.

### Task 5: On-device check (owner)

- [ ] On the iPhone: photograph a real Bulgarian label. The values should fill in within a few seconds after the one-time download; correct any marked "check" and save. Then scan a Bulgarian barcode whose Open Food Facts name is only in Bulgarian and confirm it shows in English.
