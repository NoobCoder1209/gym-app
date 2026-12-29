import { afterEach, describe, expect, it, vi } from 'vitest'
import full from './__fixtures__/off-full.json'
import kjOnly from './__fixtures__/off-kj-only.json'
import { lookupBarcode, mapOffProduct, normalizeBarcode } from './off'

type FetchFn = typeof fetch

const respond = (body: unknown, init: { ok?: boolean; status?: number } = {}): FetchFn =>
  vi.fn(async () => ({ ok: init.ok ?? true, status: init.status ?? 200, json: async () => body }) as Response)

afterEach(() => {
  vi.useRealTimers()
})

describe('normalizeBarcode', () => {
  it('turns a 12-digit UPC-A into EAN-13 with a leading 0', () => {
    expect(normalizeBarcode('012345678905')).toBe('0012345678905')
  })

  it('leaves other codes as they are', () => {
    expect(normalizeBarcode('3800123456789')).toBe('3800123456789')
    expect(normalizeBarcode('96385074')).toBe('96385074')
    expect(normalizeBarcode(' 3800123456789 ')).toBe('3800123456789')
  })
})

describe('mapOffProduct', () => {
  it('maps a complete product', () => {
    const d = mapOffProduct('3800123456789', full.product)
    expect(d).not.toBeNull()
    expect(d!.name).toBe('Rolled oats')
    expect(d!.nameOriginal).toBe('Овесени ядки')
    expect(d!.barcode).toBe('3800123456789')
    expect(d!.per100).toEqual({ kcal: 389, protein: 13, carbs: 60, fat: 7, fibre: 10 })
    expect(d!.per).toBe('g')
    expect(d!.units).toContainEqual({ label: 'serving', grams: 40 })
    expect(d!.source).toBe('off')
    expect(d!.incomplete).toBeFalsy()
  })

  it('derives kcal from kJ, zeroes missing fibre and marks the food incomplete', () => {
    const d = mapOffProduct('3800987654321', kjOnly.product)!
    expect(d.per100.kcal).toBeCloseTo(239, 0)
    expect(d.per100.fibre).toBe(0)
    expect(d.per100.protein).toBe(6)
    expect(d.incomplete).toBe(true)
  })

  it('falls back to generic energy_100g (kJ) when neither kcal nor kJ is given', () => {
    const d = mapOffProduct('1', { product_name: 'X', nutriments: { energy_100g: 1000, proteins_100g: 1, carbohydrates_100g: 1, fat_100g: 1, fiber_100g: 1 } })!
    expect(d.per100.kcal).toBeCloseTo(239, 0)
  })

  it('uses product_name when there is no English name, and keeps the Bulgarian one as original', () => {
    const d = mapOffProduct('1', { ...full.product, product_name_en: undefined, product_name: 'Oats' })!
    expect(d.name).toBe('Oats')
    expect(d.nameOriginal).toBe('Овесени ядки')
  })

  it('falls back to the Bulgarian name when there is no English or generic name', () => {
    const d = mapOffProduct('1', { ...full.product, product_name_en: '', product_name: undefined })!
    expect(d.name).toBe('Овесени ядки')
    expect(d.nameOriginal).toBe('Овесени ядки')
  })

  it('has no nameOriginal without a Bulgarian name', () => {
    const d = mapOffProduct('1', { product_name: 'Oats', nutriments: full.product.nutriments })!
    expect(d.nameOriginal).toBeUndefined()
  })

  it.each([
    [{ product_quantity_unit: 'ml', quantity: '500 g' }, 'ml'],
    [{ product_quantity_unit: 'l' }, 'ml'],
    [{ product_quantity_unit: 'g', quantity: '1 l' }, 'g'],
    [{ quantity: '0,5 л' }, 'ml'],
    [{ quantity: '330 ml' }, 'ml'],
    [{ quantity: '1L' }, 'ml'],
    [{ quantity: '500 мл' }, 'ml'],
    [{ quantity: '400 g' }, 'g'],
    [{ quantity: 'Natural' }, 'g'],
    [{}, 'g'],
  ])('detects liquids from %j as %s', (extra, per) => {
    const d = mapOffProduct('1', { product_name: 'X', nutriments: full.product.nutriments, ...extra })!
    expect(d.per).toBe(per)
  })

  it('returns null without nutriments', () => {
    expect(mapOffProduct('1', { product_name: 'X' })).toBeNull()
    expect(mapOffProduct('1', null)).toBeNull()
    expect(mapOffProduct('1', 'nope')).toBeNull()
  })
})

describe('mapOffProduct edge cases', () => {
  const macros = { proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0, fiber_100g: 0 }

  it('keeps a Cyrillic product_name as nameOriginal when there is no _bg field', () => {
    const d = mapOffProduct('1', { product_name: 'Бисквити', nutriments: { 'energy-kcal_100g': 450, ...macros } })
    expect(d?.nameOriginal).toBe('Бисквити')
  })

  it('treats empty nutriments as zeros and incomplete', () => {
    const d = mapOffProduct('1', { product_name: 'X', nutriments: {} })
    expect(d?.per100).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 })
    expect(d?.incomplete).toBe(true)
  })

  it('keeps a 0 kcal drink with all macros complete', () => {
    const d = mapOffProduct('1', { product_name: 'Cola Zero', nutriments: { 'energy-kcal_100g': 0, ...macros } })
    expect(d?.per100.kcal).toBe(0)
    expect(d?.incomplete).toBeFalsy()
  })

  it('parses decimal-comma strings and rejects negatives', () => {
    const d = mapOffProduct('1', { product_name: 'X', nutriments: { 'energy-kcal_100g': '120', proteins_100g: '2,5', carbohydrates_100g: -3, fat_100g: 1, fiber_100g: 0 } })
    expect(d?.per100.protein).toBe(2.5)
    expect(d?.per100.carbs).toBe(0)
    expect(d?.incomplete).toBe(true)
  })

  it('detects volume with the EU estimate mark', () => {
    expect(mapOffProduct('1', { product_name: 'X', quantity: '500 ml ℮', nutriments: {} })?.per).toBe('ml')
    expect(mapOffProduct('1', { product_name: 'X', quantity: '330 ml e', nutriments: {} })?.per).toBe('ml')
  })
})

describe('lookupBarcode', () => {
  it('returns found with a mapped draft and requests the normalised code', async () => {
    const fetchFn = respond(full)
    const r = await lookupBarcode('012345678905', fetchFn)
    expect(r.status).toBe('found')
    if (r.status === 'found') {
      expect(r.draft.name).toBe('Rolled oats')
      expect(r.draft.barcode).toBe('0012345678905')
    }
    const url = String(vi.mocked(fetchFn).mock.calls[0][0])
    expect(url).toContain('/api/v2/product/0012345678905.json')
    expect(url).toContain('product_quantity_unit')
  })

  it('returns not_found for a 404 with status 0', async () => {
    const r = await lookupBarcode('1', respond({ status: 0 }, { ok: false, status: 404 }))
    expect(r).toEqual({ status: 'not_found' })
  })

  it('returns not_found for a 200 body with status 0', async () => {
    expect(await lookupBarcode('1', respond({ status: 0 }))).toEqual({ status: 'not_found' })
  })

  it('returns not_found for other non-2xx responses', async () => {
    expect(await lookupBarcode('1', respond({}, { ok: false, status: 503 }))).toEqual({ status: 'not_found' })
  })

  it('returns offline when fetch throws a TypeError', async () => {
    const fetchFn: FetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await lookupBarcode('1', fetchFn)).toEqual({ status: 'offline' })
  })

  it('returns offline when a 200 body is not JSON (e.g. a captive portal page)', async () => {
    const fetchFn: FetchFn = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token <')
          },
        }) as unknown as Response,
    )
    expect(await lookupBarcode('1', fetchFn)).toEqual({ status: 'offline' })
  })

  it('returns offline after a 6 s timeout', async () => {
    vi.useFakeTimers()
    const fetchFn: FetchFn = vi.fn(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const pending = lookupBarcode('1', fetchFn)
    await vi.advanceTimersByTimeAsync(5_999)
    expect(vi.mocked(fetchFn)).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toEqual({ status: 'offline' })
  })

  it('returns found with zeros and incomplete when the product has no nutriments', async () => {
    const r = await lookupBarcode('3800000000001', respond({ status: 1, product: { product_name_bg: 'Хляб' } }))
    expect(r.status).toBe('found')
    if (r.status === 'found') {
      expect(r.draft.name).toBe('Хляб')
      expect(r.draft.nameOriginal).toBe('Хляб')
      expect(r.draft.per100).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 })
      expect(r.draft.incomplete).toBe(true)
      expect(r.draft.barcode).toBe('3800000000001')
      expect(r.draft.source).toBe('off')
    }
  })
})

describe('lookupBarcode cancellation', () => {
  it('aborts the request when the caller signal aborts', async () => {
    let seen: AbortSignal | undefined
    const fetchFn: FetchFn = vi.fn(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          seen = init?.signal ?? undefined
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const caller = new AbortController()
    const pending = lookupBarcode('1', fetchFn, caller.signal)
    caller.abort()
    expect(await pending).toEqual({ status: 'offline' })
    expect(seen?.aborted).toBe(true)
  })
})
