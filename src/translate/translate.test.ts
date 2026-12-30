import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasCyrillic } from '../core/translate'
import { setTranslationEnabled, translateName, translationEnabled } from './translate'

const reply = (translatedText: string, extra: Record<string, unknown> = {}) =>
  vi.fn(async (_url: string) => new Response(JSON.stringify({ responseData: { translatedText }, responseStatus: 200, ...extra }), { status: 200 }))

beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

describe('hasCyrillic', () => {
  it('spots Bulgarian letters', () => {
    expect(hasCyrillic('Овесени бисквити')).toBe(true)
    expect(hasCyrillic('Oat biscuits 2%')).toBe(false)
    expect(hasCyrillic('Kiselo mlyako Верея')).toBe(true)
  })
})

describe('translateName', () => {
  it('asks MyMemory for bg→en with only the name, and caches the answer', async () => {
    const fetchFn = reply('Oat biscuits')
    expect(await translateName('Овесени бисквити', fetchFn as unknown as typeof fetch)).toBe('Oat biscuits')
    const url = new URL(String(vi.mocked(fetchFn).mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe('https://api.mymemory.translated.net/get')
    expect([...url.searchParams.keys()].sort()).toEqual(['langpair', 'q'])
    expect(url.searchParams.get('q')).toBe('Овесени бисквити')
    expect(url.searchParams.get('langpair')).toBe('bg|en')
    expect(localStorage.getItem('gym:tr:овесени бисквити')).toBe('Oat biscuits')
  })

  it('uses the cache without asking again', async () => {
    localStorage.setItem('gym:tr:овесени бисквити', 'Oat biscuits')
    const fetchFn = reply('Something else')
    expect(await translateName('  Овесени Бисквити ', fetchFn as unknown as typeof fetch)).toBe('Oat biscuits')
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('decodes HTML entities', async () => {
    expect(await translateName('Бисквити с мед', reply('Biscuits &amp; honey &#39;classic&#39;') as unknown as typeof fetch)).toBe("Biscuits & honey 'classic'")
  })

  it.each([
    ['an empty answer', reply('')],
    ['the same text back', reply('Овесени бисквити')],
    ['the input in other case', vi.fn(async () => new Response(JSON.stringify({ responseData: { translatedText: 'ОВЕСЕНИ БИСКВИТИ' }, responseStatus: 200 })))],
    ['a MyMemory warning', reply('MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY')],
    ['an INVALID answer', reply('INVALID LANGUAGE PAIR SPECIFIED')],
    ['text still in Cyrillic', reply('Oat бисквити')],
    ['quota finished', reply('Oat biscuits', { quotaFinished: true })],
    ['a non-200 responseStatus', reply('Oat biscuits', { responseStatus: '429' })],
    ['an HTTP error', vi.fn(async () => new Response('nope', { status: 503 }))],
    ['offline', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))],
  ])('keeps the original and caches nothing for %s', async (_name, fetchFn) => {
    expect(await translateName('Овесени бисквити', fetchFn as unknown as typeof fetch)).toBeNull()
    expect(Object.keys(localStorage).filter((k) => k.startsWith('gym:tr:'))).toEqual([])
  })

  it('gives up after the time budget', async () => {
    vi.useFakeTimers()
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    )
    const pending = translateName('Овесени бисквити', fetchFn as unknown as typeof fetch)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await pending).toBeNull()
    const short = translateName('Хляб', fetchFn as unknown as typeof fetch, { timeoutMs: 3_000 })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await short).toBeNull()
  })

  it('caps the text sent at 500 bytes', async () => {
    const fetchFn = reply('Long')
    await translateName('я'.repeat(400), fetchFn as unknown as typeof fetch)
    const q = new URL(String(vi.mocked(fetchFn).mock.calls[0][0])).searchParams.get('q')!
    expect(new TextEncoder().encode(q).length).toBeLessThanOrEqual(500)
  })

  it('sends nothing for a name without Cyrillic, or when the switch is off', async () => {
    const fetchFn = reply('x')
    expect(await translateName('Oat biscuits', fetchFn as unknown as typeof fetch)).toBeNull()
    setTranslationEnabled(false)
    expect(translationEnabled()).toBe(false)
    expect(await translateName('Овесени бисквити', fetchFn as unknown as typeof fetch)).toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
    setTranslationEnabled(true)
    expect(translationEnabled()).toBe(true)
  })
})
