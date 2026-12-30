import type { Nutrients } from './types'

/** What the parser reads: OCR text and words with confidence (0–100) and a line index. */
export type OcrText = { text: string; words: { text: string; confidence: number; line: number }[] }

export type ParsedLabel = {
  per: 'g' | 'ml'
  values: Partial<Nutrients>
  /** Fields to check: low OCR confidence, derived (kJ, "<", traces, next line), missing, or kcal off from the macros. */
  check: Set<keyof Nutrients>
  /** How many fields have a value. */
  found: number
}

type Field = keyof Nutrients
const FIELDS: Field[] = ['kcal', 'protein', 'carbs', 'fat', 'fibre']

/** Under this OCR word confidence a value is marked check. */
const MIN_CONFIDENCE = 70
/** kcal and the macros may differ by this much before every field involved is marked check. */
const MISMATCH = 0.15
const KJ_PER_KCAL = 4.184

/** Label words, matched at the start of a line (after an optional dash), longest first. */
const KEYWORDS: [string, Field][] = (
  [
    ['хранителни влакнини', 'fibre'],
    ['енергийна стойност', 'kcal'],
    ['carbohydrates', 'carbs'],
    ['carbohydrate', 'carbs'],
    ['въглехидрати', 'carbs'],
    ['протеини', 'protein'],
    ['влакнини', 'fibre'],
    ['мазнини', 'fat'],
    ['белтъци', 'protein'],
    ['protein', 'protein'],
    ['енергия', 'kcal'],
    ['energy', 'kcal'],
    ['fibre', 'fibre'],
    ['fiber', 'fibre'],
    ['фибри', 'fibre'],
    ['kcal', 'kcal'],
    ['ккал', 'kcal'],
    ['fat', 'fat'],
  ] as [string, Field][]
).sort((a, b) => b[0].length - a[0].length)

/** "от" as OCR may read it: Cyrillic or Latin look-alikes (OT, oт, Oт). */
const OT = '[оoОO][тtТT]'
const OF_WHICH = new RegExp(`(${OT} които|${OT} тях|в т\\.\\s?ч\\.|of which)`, 'iu')
const OF_WHICH_START = new RegExp(`^\\s*[-–]?\\s*(${OT} които|${OT} тях|в т\\.\\s?ч\\.|of which)`, 'iu')
const SUB_LINE = /^\s*[-–]\s*(наситени|захари|saturates|sugars)/iu
const REFERENCE = /((?<![a-zа-я])ri(?![a-zа-я])|reference|референт|(?<![a-zа-я])рд(?![a-zа-я])|прием)/iu
const HEADER_100 = /(?:^|[^\d])100\s*(g|г|ml|мл)(?![a-zа-я])/iu
const PORTION = /(порция|portion|serving)/iu
const TRACES = /(следи|traces)/iu
const ENERGY_UNIT = '(?:kj|кдж|kcal|ккал)'
/** A number, with a thousands space only right before an energy unit ("1 520 kJ"). */
const NUMBER = new RegExp(
  `(<\\s*)?(\\d{1,3}(?:[ \\u00a0]\\d{3})+(?=\\s*${ENERGY_UNIT})|\\d+(?:[.,]\\d+)?)\\s*(%|kj|кдж|kcal|ккал|mg|мг|ml|мл|g|г)?`,
  'giu',
)
const PAIRED_KJ_FIRST = /(kj|кдж)\s*\/\s*(kcal|ккал)\s*:?\s*(\d[\d ]*(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/iu
const PAIRED_KCAL_FIRST = /(kcal|ккал)\s*\/\s*(kj|кдж)\s*:?\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d[\d ]*(?:[.,]\d+)?)/iu

type Token = { text: string; confidence: number; start: number; end: number }
type Line = { text: string; tokens: Token[] }
type Num = { value: number; unit: string; less: boolean; confidence: number }

/** O→0, l/I→1, S→5, but only in the numeric start of a token that contains a digit ("1OO", "9,S", "l1g"). */
function fixDigits(t: string): string {
  const m = /^(<?[\dOoIlS.,]+)(.*)$/u.exec(t)
  if (!m || !/\d/.test(m[1])) return t
  const digits = m[1].replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5')
  return digits + m[2]
}

/** Cyrillic letters that OCR returns for their Latin look-alikes in units ("кса!" for "kcal"). */
const LOOKALIKES: Record<string, string> = { к: 'k', К: 'K', с: 'c', С: 'C', а: 'a', А: 'A', о: 'o', О: 'O', е: 'e', Е: 'E', р: 'p', Р: 'P', х: 'x', Х: 'X', ј: 'j', Ј: 'J' }

/**
 * Classifies an energy unit as OCR may read it: kJ (kJ, KJ, k), K.), кЈ, кДж) or kcal (kcal,
 * ккал, and a last letter misread as !, |, 1 or I: "кса!", "kca|"). Anything else is null.
 */
export function energyUnit(token: string): 'kj' | 'kcal' | null {
  const raw = token.trim().replace(/[,;:]+$/, '')
  if (/^кдж$/iu.test(raw) || /^ккал$/iu.test(raw)) return /ж$/iu.test(raw) ? 'kj' : 'kcal'
  const t = [...raw].map((c) => LOOKALIKES[c] ?? c).join('').toLowerCase()
  if (/^k\.?[j)]\.?$/.test(t)) return 'kj'
  if (/^kca[l!|1i]$/.test(t)) return 'kcal'
  return null
}

const NUMERIC = /^<?\d+(?:[.,]\d+)?$/

/**
 * Cleans one line's tokens before parsing: energy units are made canonical ("К.)" → "kJ"), and a
 * lone "9" right after a number is the unit "g" misread ("58 9" → "58 g"), never a number.
 */
function normaliseTokens(texts: string[]): string[] {
  const out: string[] = []
  for (const raw of texts) {
    let t = raw
    const unit = energyUnit(t)
    if (unit) t = unit === 'kj' ? 'kJ' : 'kcal'
    else {
      // A unit glued to its number: "363кса!" → "363kcal".
      const m = /^(<?\d+(?:[.,]\d+)?)(\D.*)$/u.exec(t)
      const glued = m ? energyUnit(m[2]) : null
      if (m && glued) t = m[1] + (glued === 'kj' ? 'kJ' : 'kcal')
    }
    if (t === '9' && out.length > 0 && NUMERIC.test(out[out.length - 1])) t = 'g'
    out.push(t)
  }
  return out
}

function lines(ocr: OcrText): Line[] {
  const byLine = new Map<number, { text: string; confidence: number }[]>()
  if (ocr.words.length > 0) {
    for (const w of ocr.words) {
      if (!byLine.has(w.line)) byLine.set(w.line, [])
      byLine.get(w.line)!.push({ text: w.text, confidence: w.confidence })
    }
  } else {
    ocr.text.split('\n').forEach((l, i) =>
      byLine.set(
        i,
        l
          .split(/\s+/)
          .filter(Boolean)
          .map((t) => ({ text: t, confidence: 100 })),
      ),
    )
  }
  return [...byLine.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, words]) => {
      let text = ''
      const tokens: Token[] = []
      const cleaned = normaliseTokens(words.map((w) => fixDigits(w.text)))
      for (const [i, w] of words.entries()) {
        const t = cleaned[i]
        if (text) text += ' '
        tokens.push({ text: t, confidence: w.confidence, start: text.length, end: text.length + t.length })
        text += t
      }
      return { text, tokens }
    })
}

const toNumber = (s: string) => Number(s.replace(/[ \u00a0]/g, '').replace(',', '.'))
const round1 = (n: number) => Math.round(n * 10) / 10

function confidenceAt(line: Line, start: number, end: number): number {
  const hit = line.tokens.filter((t) => t.end > start && t.start < end)
  return hit.length ? Math.min(...hit.map((t) => t.confidence)) : 100
}

function numbers(line: Line, from: number, to: number): Num[] {
  const out: Num[] = []
  const part = line.text.slice(from, to)
  NUMBER.lastIndex = 0
  for (let m = NUMBER.exec(part); m; m = NUMBER.exec(part)) {
    const unit = (m[3] ?? '').toLowerCase()
    if (unit === '%') continue
    const value = toNumber(m[2])
    if (!Number.isFinite(value)) continue
    const start = from + m.index
    out.push({ value, unit, less: Boolean(m[1]), confidence: confidenceAt(line, start, start + m[0].length) })
  }
  return out
}

const isKj = (u: string) => u === 'kj' || u === 'кдж'
const isKcal = (u: string) => u === 'kcal' || u === 'ккал'

/**
 * Reads nutrients per 100 g/ml from OCR text of a Bulgarian or English label. Pure and never
 * throws: anything it can't read is simply missing (and marked check).
 */
export function parseLabel(ocr: OcrText): ParsedLabel {
  const values: Partial<Nutrients> = {}
  const check = new Set<Field>()
  let per: 'g' | 'ml' = 'g'
  try {
    let column: number | null = null
    let pending: { field: Field; left: number } | null = null

    const set = (field: Field, value: number, unsure: boolean) => {
      if (values[field] !== undefined) return // the first match wins
      values[field] = value
      if (unsure) check.add(field)
    }

    /** The per-100 value from a list of numbers in column order. */
    const pick = (list: Num[]): { n: Num; unsure: boolean } | null => {
      if (list.length === 0) return null
      if (list.length === 1) return { n: list[0], unsure: false }
      if (column !== null && list[column]) return { n: list[column], unsure: false }
      return { n: list[0], unsure: true } // two columns, no header: take the first, check it
    }

    for (const line of lines(ocr)) {
      let text = line.text
      const lower = text.toLowerCase()
      if (REFERENCE.test(lower)) continue
      if (SUB_LINE.test(lower) || OF_WHICH_START.test(lower)) continue

      // A header: "на 100 g", "per 100 ml", maybe with a portion column too.
      const header = HEADER_100.exec(lower)
      let offset = 0
      if (header) {
        if (/^(ml|мл)$/iu.test(header[1])) per = 'ml'
        const portion = PORTION.exec(lower)
        if (portion) column = header.index < portion.index ? 0 : 1
        // "Per 100 ml: Energy 43 kcal": the label word follows the header.
        offset = header.index + header[0].length
        const rest = text.slice(offset).replace(/^\s*[:\-–]?\s*/, '')
        offset = text.length - rest.length
      }

      // Cut at "of which": "Мазнини 9,8 g, от които наситени 1,2 g" is about fat only.
      const cut = OF_WHICH.exec(text)
      const end = cut ? cut.index : text.length

      const head = text.slice(offset).toLowerCase().replace(/^\s*[-–•]\s*/, '')
      const lead = text.slice(offset).length - head.length + offset
      const kw = KEYWORDS.find(([k]) => head.startsWith(k))
      if (!kw) {
        if (pending) {
          const n = numbers(line, lead, end).find((x) => x.unit !== '%')
          if (n) {
            set(pending.field, n.less ? n.value : n.value, true)
            pending = null
          } else if (--pending.left <= 0) pending = null
        }
        continue
      }
      pending = null
      const [, field] = kw
      const from = lead + kw[0].length
      text = text.slice(0, end)

      if (field === 'kcal') {
        const segment = text.slice(from)
        const paired = PAIRED_KJ_FIRST.exec(segment) ?? PAIRED_KCAL_FIRST.exec(segment)
        if (paired) {
          const kcal = PAIRED_KJ_FIRST.exec(segment) ? toNumber(paired[4]) : toNumber(paired[3])
          set('kcal', kcal, confidenceAt(line, from, end) < MIN_CONFIDENCE)
          continue
        }
        const list = numbers(line, from, end)
        const kcals = list.filter((n) => isKcal(n.unit))
        const kjs = list.filter((n) => isKj(n.unit))
        const plain = list.filter((n) => !n.unit)
        const chosen = pick(kcals)
        if (chosen) {
          set('kcal', chosen.n.value, chosen.unsure || chosen.n.confidence < MIN_CONFIDENCE)
          continue
        }
        // Units missing or unreadable: two values about 4.184 apart are kJ and kcal, the smaller kcal.
        const pair = [...kjs, ...plain].slice(0, 2).map((n) => n.value)
        if (pair.length === 2) {
          const [small, big] = [Math.min(...pair), Math.max(...pair)]
          if (small > 0 && big / small >= 3.9 && big / small <= 4.5) {
            set('kcal', small, true)
            continue
          }
        }
        if (pick(kjs)) set('kcal', round1(pick(kjs)!.n.value / KJ_PER_KCAL), true)
        else if (pick(plain)) {
          // One bare number: kcal when it's a plausible kcal value, otherwise kJ.
          const v = pick(plain)!.n.value
          set('kcal', v < 1000 ? v : round1(v / KJ_PER_KCAL), true)
        } else pending = { field, left: 2 }
        continue
      }

      const segment = text.slice(from)
      if (TRACES.test(segment) && numbers(line, from, end).length === 0) {
        set(field, 0, true)
        continue
      }
      const list = numbers(line, from, end).filter((n) => !isKj(n.unit) && !isKcal(n.unit))
      const chosen = pick(list)
      if (!chosen) {
        pending = { field, left: 2 }
        continue
      }
      set(field, chosen.n.value, chosen.unsure || chosen.n.less || chosen.n.confidence < MIN_CONFIDENCE)
    }

    // kcal far from what the macros add up to: something was misread; check all involved.
    const { kcal, protein, carbs, fat, fibre } = values
    if (kcal !== undefined && protein !== undefined && carbs !== undefined && fat !== undefined && kcal > 0) {
      const calc = protein * 4 + carbs * 4 + fat * 9 + (fibre ?? 0) * 2
      if (Math.abs(calc - kcal) / kcal > MISMATCH) {
        for (const f of ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as Field[]) if (values[f] !== undefined) check.add(f)
      }
    }
  } catch {
    // Never throw on odd OCR output: keep whatever was read.
  }
  for (const f of FIELDS) if (values[f] === undefined) check.add(f)
  return { per, values, check, found: FIELDS.filter((f) => values[f] !== undefined).length }
}
