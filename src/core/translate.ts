/** Pure helpers for English food names (the network part lives in src/translate). */

const CYRILLIC = /[\u0400-\u04FF]/u

export function hasCyrillic(s: string): boolean {
  return CYRILLIC.test(s)
}

/** localStorage key of a cached translation: the trimmed, lowercased source text. */
export const cacheKey = (text: string) => `gym:tr:${text.trim().toLocaleLowerCase()}`

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Cuts text to at most `max` UTF-8 bytes, on a character boundary. */
export function capBytes(text: string, max: number): string {
  const enc = new TextEncoder()
  if (enc.encode(text).length <= max) return text
  let out = ''
  for (const ch of text) {
    if (enc.encode(out + ch).length > max) break
    out += ch
  }
  return out
}

/**
 * The English name from a MyMemory `/get` response, or null when it isn't a usable translation:
 * a non-200 status, quota used up, empty, a warning or error text, the input back unchanged, or
 * text still in Cyrillic.
 */
export function readTranslation(input: string, body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const b = body as { responseStatus?: unknown; quotaFinished?: unknown; responseData?: { translatedText?: unknown } }
  if (Number(b.responseStatus) !== 200 || b.quotaFinished === true) return null
  const raw = b.responseData?.translatedText
  if (typeof raw !== 'string') return null
  const text = decodeEntities(raw).trim()
  if (!text || /^(MYMEMORY WARNING|INVALID)/iu.test(text)) return null
  if (text.toLocaleLowerCase() === input.trim().toLocaleLowerCase() || hasCyrillic(text)) return null
  return text
}
