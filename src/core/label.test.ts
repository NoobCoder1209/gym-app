import { describe, expect, it } from 'vitest'
import { energyUnit, parseLabel, type OcrText } from './label'

const files = import.meta.glob<string>('./__fixtures__/labels/*', { query: '?raw', import: 'default', eager: true })

/** A `.txt` fixture: every word gets confidence 95. A `.json` fixture is `{ text, words }`. */
function fixture(name: string): OcrText {
  const raw = files[`./__fixtures__/labels/${name}`]
  if (raw === undefined) throw new Error(`No fixture ${name}`)
  if (name.endsWith('.json')) return JSON.parse(raw) as OcrText
  return fromText(raw)
}

function fromText(text: string): OcrText {
  const words = text
    .split('\n')
    .flatMap((l, line) => l.split(/\s+/).filter(Boolean).map((t) => ({ text: t, confidence: 95, line })))
  return { text, words }
}

const parse = (name: string) => parseLabel(fixture(name))
const checks = (r: ReturnType<typeof parseLabel>) => [...r.check].sort()

describe('parseLabel fixtures', () => {
  it('Bulgarian label', () => {
    const r = parse('bg-simple.txt')
    expect(r.per).toBe('g')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, carbs: 58, fibre: 6.1, protein: 11 })
    expect(checks(r)).toEqual([])
    expect(r.found).toBe(5)
  })

  it('English label', () => {
    const r = parse('en-simple.txt')
    expect(r.values).toEqual({ kcal: 404, fat: 15, carbs: 57, fibre: 3.1, protein: 7.4 })
    expect(checks(r)).toEqual([])
  })

  it('Bulgarian and English on the same lines, with dash sub-lines', () => {
    const r = parse('mixed.txt')
    expect(r.values).toEqual({ kcal: 442, fat: 21, carbs: 55, fibre: 2.5, protein: 6 })
  })

  it('kJ only: kcal = kJ ÷ 4.184, to one decimal, marked check; missing fibre is check', () => {
    const r = parse('kj-only.txt')
    expect(r.values.kcal).toBe(363.3)
    expect(r.values.fibre).toBeUndefined()
    expect(checks(r)).toEqual(['fibre', 'kcal'])
  })

  it('two columns with headers: the per-100 column', () => {
    const r = parse('two-columns.txt')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, carbs: 58, protein: 11, fibre: 6.1 })
    expect(checks(r)).toEqual([])
  })

  it('two columns without a header: the first number, marked check', () => {
    const r = parse('two-columns-no-header.txt')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, carbs: 58, protein: 11 })
    expect(checks(r)).toEqual(['carbs', 'fat', 'fibre', 'kcal', 'protein'])
  })

  it('"<0,5 g" is 0.5, marked check', () => {
    const r = parse('less-than.txt')
    expect(r.values).toEqual({ kcal: 41, fat: 0.5, carbs: 4.7, protein: 3.4, fibre: 0.5 })
    expect(checks(r)).toEqual(['fat', 'fibre'])
  })

  it('fixes O, l, I and S inside numbers only', () => {
    const r = parse('ocr-noise.txt')
    expect(r.values).toEqual({ kcal: 363, fat: 9.5, carbs: 58, protein: 11, fibre: 6.1 })
  })

  it('nothing readable', () => {
    const r = parse('nothing.txt')
    expect(r.values).toEqual({})
    expect(r.found).toBe(0)
    expect(checks(r)).toEqual(['carbs', 'fat', 'fibre', 'kcal', 'protein'])
  })

  it('"Мазнини 9,8 g, от които наситени 1,2 g" on one line is fat 9.8', () => {
    const r = parse('of-which-same-line.txt')
    expect(r.values.fat).toBe(9.8)
    expect(r.values.carbs).toBe(58)
  })

  it('"kJ/kcal 1520/363" and "363 kcal / 1520 kJ" are assigned by unit', () => {
    expect(parse('paired-kj-kcal.txt').values.kcal).toBe(363)
    expect(parse('paired-kcal-first.txt').values.kcal).toBe(363)
  })

  it('"1 520 кДж / 363 ккал" with Cyrillic units and a thousands space', () => {
    const r = parse('thousands.txt')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, protein: 11 })
    expect(r.check.has('kcal')).toBe(false)
  })

  it('ignores percentages and reference-intake lines', () => {
    const r = parse('percent-ri.txt')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, protein: 11 })
  })

  it('a label word with the number on the next line, marked check', () => {
    const r = parse('next-line-number.txt')
    expect(r.values.fat).toBe(9.8)
    expect(r.check.has('fat')).toBe(true)
    expect(r.values.protein).toBe(11)
  })

  it('"traces" / "следи" is 0, marked check', () => {
    const r = parse('traces.txt')
    expect(r.values).toEqual({ kcal: 30, fat: 0, protein: 0 })
    expect(r.check.has('fat')).toBe(true)
    expect(r.check.has('protein')).toBe(true)
  })

  it('"100 мл" and "per 100 ml" make it per ml', () => {
    const bg = parse('ml.txt')
    expect(bg.per).toBe('ml')
    expect(bg.values).toEqual({ kcal: 43, fat: 0, carbs: 10.6, protein: 0 })
    expect(parse('ml-en.txt').per).toBe('ml')
    expect(parse('ml-en.txt').values.kcal).toBe(43)
  })

  it('a word read with low confidence is check', () => {
    const r = parse('low-confidence.json')
    expect(r.values.fat).toBe(9.8)
    expect(r.check.has('fat')).toBe(true)
    expect(r.check.has('kcal')).toBe(false)
  })

  it('kcal far from what the macros add up to marks every field involved', () => {
    const r = parse('mismatch.txt')
    expect(checks(r)).toEqual(['carbs', 'fat', 'fibre', 'kcal', 'protein'])
  })
})

describe('parseLabel review focus', () => {
  const one = (text: string) => parseLabel(fromText(text))

  it('"Енергия 1520 kJ / 363 kcal" → kcal 363', () => {
    expect(one('Енергия 1520 kJ / 363 kcal').values.kcal).toBe(363)
  })

  it('"Енергия 1520 kJ" → kcal 363.3, check', () => {
    const r = one('Енергия 1520 kJ')
    expect(r.values.kcal).toBe(363.3)
    expect(r.check.has('kcal')).toBe(true)
  })

  it('saturates on the next line never replace fat', () => {
    expect(one('Мазнини 9,8 g\nот които наситени 1,2 g').values.fat).toBe(9.8)
  })

  it('"Белтъци <0,5 g" → 0.5, check', () => {
    const r = one('Белтъци <0,5 g')
    expect(r.values.protein).toBe(0.5)
    expect(r.check.has('protein')).toBe(true)
  })

  it('"100 ml" → per ml', () => {
    expect(one('100 ml').per).toBe('ml')
  })

  it('kcal 363 against macros adding up to 376.4 (3.7% off) is not a mismatch', () => {
    const r = one('Енергия 363 kcal\nБелтъци 11 g\nВъглехидрати 58 g\nМазнини 9,8 g\nВлакнини 6,1 g')
    expect([...r.check]).toEqual([])
  })

  it('never throws on odd input', () => {
    expect(() => parseLabel({ text: '', words: [] })).not.toThrow()
    expect(() => parseLabel({ text: '%%% <<< ,,, 1/ /2 kJ/kcal', words: [] })).not.toThrow()
  })
})

describe('real OCR output', () => {
  it('browser Tesseract: "1520 К.) / 363 кса!" is still kcal 363, and "ад" is not a number', () => {
    const r = parse('real-chromium.json')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, carbs: 58, fibre: 6.1, protein: 11 })
    expect(r.per).toBe('g')
    // Protein was read with confidence 69.
    expect(r.check.has('protein')).toBe(true)
    expect(r.check.has('kcal')).toBe(false)
  })

  it('Node Tesseract: "9" in the unit position is g, and Latin "OT которые" still cuts "of which"', () => {
    const r = parse('real-node.txt')
    expect(r.values).toEqual({ kcal: 363, fat: 9.8, carbs: 58, fibre: 6.1, protein: 11 })
    expect(r.per).toBe('g')
    expect([...r.check]).toEqual([])
  })
})

describe('energyUnit', () => {
  it.each([
    ['kJ', 'kj'],
    ['KJ', 'kj'],
    ['kj', 'kj'],
    ['k)', 'kj'],
    ['K)', 'kj'],
    ['K.)', 'kj'],
    ['К.)', 'kj'],
    ['кЈ', 'kj'],
    ['кДж', 'kj'],
    ['кдж', 'kj'],
    ['kcal', 'kcal'],
    ['Kcal', 'kcal'],
    ['ккал', 'kcal'],
    ['кса!', 'kcal'],
    ['kca|', 'kcal'],
    ['kcaI', 'kcal'],
    ['kca1', 'kcal'],
    ['ксаl', 'kcal'],
    ['g', null],
    ['9', null],
    ['/', null],
    ['ад', null],
  ])('%s → %s', (token, unit) => {
    expect(energyUnit(token)).toBe(unit)
  })
})

describe('energy without readable units', () => {
  const one = (text: string) => parseLabel(fromText(text))

  it('two numbers about 4.184 apart: the smaller is kcal, marked check', () => {
    const r = one('Енергия 1520 ?? / 363 ??')
    expect(r.values.kcal).toBe(363)
    expect(r.check.has('kcal')).toBe(true)
    expect(one('Energy 363 / 1520').values.kcal).toBe(363)
  })

  it('one number under 1000 is kcal; 1000 or more is kJ', () => {
    expect(one('Енергия 363').values.kcal).toBe(363)
    const r = one('Енергия 1520')
    expect(r.values.kcal).toBe(363.3)
    expect(r.check.has('kcal')).toBe(true)
  })

  it('a 9 in the unit position is g, never a number', () => {
    expect(one('на 100 g\nВъглехидрати 58 9').values.carbs).toBe(58)
    expect(one('100 9\nМазнини 9,8 9').values.fat).toBe(9.8)
    expect(one('Мазнини 9 g').values.fat).toBe(9)
  })

  it('"oт", "Oт" and "OT" cut "of which" like "от"', () => {
    for (const w of ['OT', 'oт', 'Oт']) {
      expect(one(`Мазнини 9,8 g, ${w} които наситени 1,2 g`).values.fat).toBe(9.8)
      expect(one(`Мазнини 9,8 g\n${w} които наситени 1,2 g`).values.fat).toBe(9.8)
    }
  })
})

describe('review fixes', () => {
  it('energy with its values on the next line(s)', () => {
    expect(parse('energy-next-line.txt').values.kcal).toBe(363)
    expect(parse('energy-two-lines.txt').values.kcal).toBe(363)
    expect(parse('energy-two-lines.txt').values.fat).toBe(9.8)
  })

  it('a pending field skips sub-lines (saturates, sugars) and stops at salt', () => {
    expect(parse('pending-sub-line.txt').values.fat).toBe(9.8)
    expect(parse('pending-salt.txt').values.fibre).toBeUndefined()
  })

  it('with the per-100 column second, "4 9" is two numbers and 9 is the value', () => {
    const r = parse('portion-first.txt')
    expect(r.values.fat).toBe(9)
    expect(r.check.has('fat')).toBe(false)
  })

  it('1009 kJ is a value, not a "100 g" header', () => {
    const r = parseLabel(fromText('на 100 g\nЕнергия 1009 kJ / 241 kcal'))
    expect(r.values.kcal).toBe(241)
    const r2 = parseLabel(fromText('Енергия 1009 kJ'))
    expect(r2.values.kcal).toBeCloseTo(241.2, 1)
  })

  it('"9" read for "g" in both columns still gives the per-100 value', () => {
    const r = parseLabel(fromText('на порция 30 g на 100 g\nМазнини 1,2 9 4 9'))
    expect(r.values.fat).toBe(4)
    expect(r.check.has('fat')).toBe(false)
    const r2 = parseLabel(fromText('на порция 30 g на 100 g\nМазнини 1,2 9 4,0 9'))
    expect(r2.values.fat).toBe(4)
  })

  it('a word that only contains "сол" does not end a pending field', () => {
    const r = parseLabel(fromText('Влакнини\nсолен 3 g'))
    expect(r.values.fibre).toBe(3)
  })

  it('a column beyond the numbers on a line is unsure', () => {
    const r = parseLabel(fromText('на порция 30 g на 100 g\nМазнини 4 g'))
    expect(r.values.fat).toBe(4)
    expect(r.check.has('fat')).toBe(true)
  })

  it('no ratio guess when the line says kcal: "Енергия (kcal) 480 120" is 480', () => {
    expect(parse('energy-kcal-hint.txt').values.kcal).toBe(480)
  })

  it('reference-intake words only cut a line that has a value or a header', () => {
    expect(parse('ri-header.txt').per).toBe('ml')
    expect(parse('ri-header.txt').values.kcal).toBe(43)
    expect(parse('ri-inline.txt').values).toEqual({ fat: 9.8, kcal: 363 })
  })
})
