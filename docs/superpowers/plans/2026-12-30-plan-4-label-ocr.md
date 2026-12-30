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

## Amendments after PR review (these override the task text below)

**Blockers**
- **B1, works offline after the first read.**
  - Self-host the Tesseract worker and core: copy `tesseract.js/dist/worker.min.js` and `tesseract.js-core/tesseract-core-{simd-lstm,lstm}.wasm.js` into `public/tesseract/` with a small `scripts/copy-tesseract.mjs` run by `prebuild`/`predev`.
  - Pass `workerPath`, `corePath` (folder) and `workerBlobURL: false`.
  - Add a workbox `runtimeCaching` **CacheFirst** route for `/gym-app/tesseract/` and for the `@tesseract.js-data` traineddata URLs on cdn.jsdelivr.net, both pinned to explicit versions. They're not precached, so they download once on first use.
  - Task 1 Step 4 adds a manual check that a read works in airplane mode after one online read. The `simd-lstm` core needs iOS 16.4+; the `lstm` core is shipped as the fallback.
- **B2, models:** use `bul`+`eng` **`4.0.0_best_int`** from `@tesseract.js-data` (the default `langPath`, pinned): 4.4 MB plus the 1.5 MB core, **about 6 MB once**. The "fast" model is dropped.
- **B3, version:** `tesseract.js` **`^7.0.0`**. Recognise with `worker.recognize(canvas, {}, { blocks: true })` and flatten `blocks → paragraphs → lines → words` into `{ text, confidence, line }`, where `line` is a running index. Tests mock a v7 `blocks` result.
- **B4, "of which":** cut each line at `от които` / `от тях` / `в т.ч.` / `of which` and parse only the part before it. Skip lines that start with those words, or with `-` / `–` followed by `наситени|захари|saturates|sugars`. The single-line "Мазнини 9,8 g, от които наситени 1,2 g" gives fat 9.8 and has its own fixture.
- **B5, when names get translated:**
  - Translate on **blur** of Name, with a 5 s budget. Never on save; save never waits for the network.
  - Rule, with no flag needed: translate only when `hasCyrillic(name) && (!nameOriginal || nameOriginal === name)`.
  - On success: Name becomes the English text, Original name the Cyrillic text, and the hint shows "Translated from X". Edits after that are final.
  - Open Food Facts: translate inside the "Looking up" step with a **3 s** budget, before the single `put`. On timeout, the Bulgarian name is saved, and a later edit's blur retries.
  - **Existing foods aren't backfilled**; they get translated the next time they're edited (owner's call, implied by this rule).

**Should-fix**
- **S1:** set `gym:ocr-ready` in localStorage after the first successful read. The size note shows only while it isn't set. Progress is step-based, not a byte count.
- **S2:**
  - Return `offline_first_use` when `!navigator.onLine`, or when any load-stage error happens while `gym:ocr-ready` isn't set. Return `failed` otherwise.
  - Timeouts: 90 s for loading, 30 s for recognising.
  - Tests: `createWorker` rejecting with `Error('Network error…')`, and a `createWorker` that never resolves (fake timers) ending in `failed`.
- **S3, preprocess:**
  - Try `createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth/resizeHeight })`. On TypeError, retry without options. Then fall back to `<img>` plus `decode()` (EXIF is honoured since iOS 13.4).
  - `release()` does `bitmap.close()`, `canvas.width = canvas.height = 0` and `URL.revokeObjectURL`.
  - Invert the image when mean luminance is under 0.4 (white-on-colour tables).
  - Task 5 adds a portrait EXIF-6 photo check.
- **S4, capture:**
  - Reset `input.value = ''` after each pick, and don't trust `file.type` (HEIC).
  - If decoding fails, show "Couldn't open that photo. Try another one."
  - Known limit: iOS may reload the PWA while the camera is open on low-memory phones.
- **S5, parser patterns:**
  - Units `кДж`/`KJ`/`kj`, `г`, `мл`, `100 г`.
  - Paired energy values like `kJ/kcal 1520/363` and `363 kcal / 1520 kJ` are assigned by unit.
  - The thousands separator `1 520`.
  - Ignore numbers followed by `%`.
  - Skip reference-intake lines (`RI|Reference|Референт|РД|прием`).
  - Keywords match at the start of a line (after an optional `-`), longest first, and the first match wins.
  - A label line with no number takes the first unused number from the next 1–2 lines, marked check.
  - Two columns: when both a `100 g/ml` header and a `порция|portion|serving` header are found, use the 100 column's index. With no header and two numbers, take the first, marked check.
  - `следи` / `traces` → 0, marked check.
  - Every pattern gets a fixture.
- **S6:** fixtures are `.json` `{ text, words }`, or `.txt` where every word has confidence 95. Task 5 saves the real Tesseract output from 3 real labels as extra fixtures.
- **S7, FoodForm:**
  - `FoodFormInitial.per100` becomes `Partial<Nutrients>`, so missing fields show empty, not 0.
  - Label foods get their own incomplete banner: "Values with an amber border were hard to read. Check them against the label."
  - kcal stays marked check if it was filled from the macros.
  - **"Photo of label" is also offered on the incomplete form for an OFF product with no nutrients.** It fills the saved food (same `id`, current `updatedAt`) instead of creating a duplicate.
- **S8, MyMemory:**
  - Build the URL with `URLSearchParams`, and cap `q` at 500 bytes.
  - Return null when any of these hold:
    - the response is not ok
    - `Number(responseStatus) !== 200`
    - `quotaFinished === true`
    - `translatedText` is empty, or starts with `MYMEMORY WARNING` / `INVALID`
    - the result equals the input (trimmed and lowercased) or still contains Cyrillic
  - Decode HTML entities.
  - The cache key is `gym:tr:` plus the trimmed, lowercased text.
  - The anonymous free limit is about 5000 characters a day, which is fine.
  - Task 5 doesn't assert exact wording (live answers differ, e.g. "Oatmeal cookies").
- **S9, privacy text** for the Settings switch help and the constraint: "Food names with Cyrillic letters are sent to MyMemory (Translated srl, Italy) over HTTPS to get an English name. MyMemory sees the name and your IP address and may keep the text. Photos and nutrition values never leave the phone."
- **S10:**
  - Translated names sync as normal edits.
  - The switch is per device.
  - Past day logs keep the `foodName` they snapshotted (intended).

**Nits adopted**
- Fix the macro arithmetic: 11·4 + 58·4 + 9.8·9 + 6.1·2 = 376.4, a 3.7% difference.
- Write the conversion as "kcal = kJ ÷ 4.184", rounded to 1 decimal.
- Pure logic goes in `src/core/label.ts` and `src/core/translate.ts`. Browser glue stays in `src/label/`.
- Record the size of `dist/assets/index-*.js` before the change, as the bundle baseline.
- If a CSP is ever added: `worker-src 'self'`, `script-src 'wasm-unsafe-eval'`, `connect-src api.mymemory.translated.net cdn.jsdelivr.net`.
- Review Focus 5 memory: unit tests check that `terminate`, `close` and `release` are called. The real memory behaviour is a device check in Task 5.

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
  - kcal 363 with macros P 11, C 58, F 9.8, Fib 6.1 (calculated 376.4, a 3.7% difference) → no mismatch check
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
