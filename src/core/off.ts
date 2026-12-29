import { ZERO } from './nutrition'
import type { Food, FoodUnit, Nutrients } from './types'

export type FoodDraft = Omit<Food, 'id' | 'updatedAt'>

export type LookupResult = { status: 'found'; draft: FoodDraft } | { status: 'not_found' } | { status: 'offline' }

const FIELDS = [
  'product_name',
  'product_name_en',
  'product_name_bg',
  'nutriments',
  'serving_quantity',
  'quantity',
  'product_quantity_unit',
].join(',')

const TIMEOUT_MS = 6_000
const KJ_PER_KCAL = 4.184

/** A 12-digit UPC-A becomes EAN-13 with a leading 0, so both scans of one product match. */
export function normalizeBarcode(code: string): string {
  const c = code.trim()
  return /^\d{12}$/.test(c) ? `0${c}` : c
}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** OFF sends numbers, sometimes as strings (with a decimal comma). */
function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

const round1 = (n: number) => Math.round(n * 10) / 10

const CYRILLIC = /[\u0400-\u04FF]/

function names(p: Obj): { name: string; nameOriginal?: string } {
  const bg = str(p.product_name_bg)
  // English name when there is one. Translating Bulgarian-only names is Plan 4.
  const name = str(p.product_name_en) ?? str(p.product_name) ?? bg ?? ''
  // Many Bulgarian products carry the Cyrillic name only in product_name.
  const original = bg ?? (CYRILLIC.test(name) ? name : undefined)
  return original ? { name, nameOriginal: original } : { name }
}

// A volume unit at the end of the quantity, after a digit or space: "330 ml", "0,5 л", "1L".
// An optional EU estimate mark may follow: "500 ml ℮", "330 ml e".
const VOLUME = /(?:\d|\s)(?:ml|cl|dl|l|мл|л)\.?(?:\s*(?:℮|e))?\s*$/i

function perUnit(p: Obj): 'g' | 'ml' {
  const unit = str(p.product_quantity_unit)?.toLowerCase()
  if (unit) return unit === 'ml' || unit === 'l' || unit === 'cl' || unit === 'dl' ? 'ml' : 'g'
  const quantity = str(p.quantity)
  return quantity && VOLUME.test(quantity) ? 'ml' : 'g'
}

function units(p: Obj): FoodUnit[] {
  const serving = num(p.serving_quantity)
  return serving && serving > 0 ? [{ label: 'serving', grams: serving }] : []
}

/**
 * Maps an Open Food Facts product to a food draft. Missing nutrients become 0 and the draft is
 * marked `incomplete` so the form asks the owner to check. kcal falls back to kJ / 4.184.
 * Returns null when there is no nutriments object at all.
 */
export function mapOffProduct(code: string, product: unknown): FoodDraft | null {
  if (!isObj(product) || !isObj(product.nutriments)) return null
  const n = product.nutriments

  const kcalDirect = num(n['energy-kcal_100g'])
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g'])
  const kcal = kcalDirect ?? (kj !== undefined ? round1(kj / KJ_PER_KCAL) : undefined)

  const values = {
    kcal,
    protein: num(n.proteins_100g),
    carbs: num(n.carbohydrates_100g),
    fat: num(n.fat_100g),
    fibre: num(n.fiber_100g),
  }
  const per100: Nutrients = {
    kcal: values.kcal ?? 0,
    protein: values.protein ?? 0,
    carbs: values.carbs ?? 0,
    fat: values.fat ?? 0,
    fibre: values.fibre ?? 0,
  }
  // kcal derived from kJ also counts as "check these values".
  const incomplete = kcalDirect === undefined || Object.values(values).some((v) => v === undefined)

  return {
    ...names(product),
    barcode: normalizeBarcode(code),
    per100,
    per: perUnit(product),
    units: units(product),
    source: 'off',
    ...(incomplete ? { incomplete: true } : {}),
  }
}

/** Product exists but has no nutrition data: keep the name, zero the values, ask the owner to fill them in. */
function emptyDraft(code: string, product: unknown): FoodDraft {
  const p = isObj(product) ? product : {}
  return {
    ...names(p),
    barcode: normalizeBarcode(code),
    per100: { ...ZERO },
    per: perUnit(p),
    units: units(p),
    source: 'off',
    incomplete: true,
  }
}

const isNetworkError = (e: unknown) =>
  e instanceof TypeError ||
  (e instanceof DOMException && (e.name === 'AbortError' || e.name === 'TimeoutError')) ||
  (isObj(e) && (e.name === 'AbortError' || e.name === 'TimeoutError'))

/**
 * Looks a barcode up in Open Food Facts.
 * - HTTP 404, any other non-2xx, or `status: 0` -> `not_found`.
 * - A network error (fetch `TypeError`), abort (timeout or the caller's `signal`) -> `offline`.
 *   A 2xx body that is not JSON (e.g. a gym Wi-Fi captive portal) is also treated as offline.
 */
export async function lookupBarcode(
  code: string,
  fetchFn: typeof fetch = fetch,
  /** Lets the caller cancel, e.g. when the owner taps "Enter manually" while waiting. */
  signal?: AbortSignal,
): Promise<LookupResult> {
  const normalized = normalizeBarcode(code)
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(normalized)}.json?fields=${FIELDS}`
  const controller = new AbortController()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', () => controller.abort(), { once: true })
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    let res: Response
    try {
      res = await fetchFn(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
    } catch (e) {
      if (isNetworkError(e)) return { status: 'offline' }
      throw e
    }
    if (!res.ok) return { status: 'not_found' }

    let body: unknown
    try {
      body = await res.json()
    } catch (e) {
      if (e instanceof SyntaxError || isNetworkError(e)) return { status: 'offline' }
      throw e
    }
    if (!isObj(body) || body.status === 0 || !isObj(body.product)) return { status: 'not_found' }

    const draft = mapOffProduct(normalized, body.product) ?? emptyDraft(normalized, body.product)
    return { status: 'found', draft }
  } finally {
    clearTimeout(timer)
  }
}
