import { cacheKey, capBytes, hasCyrillic, readTranslation } from '../core/translate'

/**
 * English names for Bulgarian foods via MyMemory (free, anonymous, about 5000 characters a day).
 * Only the name is sent. Food names with Cyrillic letters are sent to MyMemory (Translated srl,
 * Italy) over HTTPS; MyMemory sees the name and the IP address and may keep the text. Photos and
 * nutrition values never leave the phone.
 */
const ENDPOINT = 'https://api.mymemory.translated.net/get'
const SWITCH_KEY = 'gym:translate-names'
const MAX_BYTES = 500

/** The Settings switch, per device. On unless turned off. */
export function translationEnabled(): boolean {
  try {
    return localStorage.getItem(SWITCH_KEY) !== '0'
  } catch {
    return true
  }
}

export function setTranslationEnabled(on: boolean): void {
  try {
    localStorage.setItem(SWITCH_KEY, on ? '1' : '0')
  } catch {
    // ignore
  }
}

/**
 * The English for a Bulgarian food name, or null (failure, offline, timeout, a useless answer,
 * no Cyrillic in the name, or the switch off). Successes are cached; failures never are.
 */
export async function translateName(
  bg: string,
  fetchFn: typeof fetch = fetch,
  { timeoutMs = 5_000 }: { timeoutMs?: number } = {},
): Promise<string | null> {
  const text = bg.trim()
  if (!text || !hasCyrillic(text) || !translationEnabled()) return null
  try {
    const hit = localStorage.getItem(cacheKey(text))
    if (hit) return hit
  } catch {
    // no cache: ask
  }
  const q = capBytes(text, MAX_BYTES)
  const url = `${ENDPOINT}?${new URLSearchParams({ q, langpair: 'bg|en' })}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchFn(url, { signal: controller.signal })
    if (!res.ok) return null
    const result = readTranslation(text, await res.json())
    if (result) {
      try {
        localStorage.setItem(cacheKey(text), result)
      } catch {
        // full storage: just don't cache
      }
    }
    return result
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
