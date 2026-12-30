import { useEffect, useMemo, useRef, useState } from 'react'
import { parseAmount, parseNutrient } from '../../core/amount'
import { kcalFromMacros } from '../../core/nutrition'
import { hasCyrillic } from '../../core/translate'
import { translateName } from '../../translate/translate'
import { kcalTextFromMacros } from '../shared/kcal'
import type { FoodDraft } from '../../core/off'
import type { Food, Nutrients } from '../../core/types'
import { foodsRepo } from '../../db/foods'
import { PlusIcon, CloseIcon } from '../shared/icons'
import { MACROS } from '../shared/macros'
import { Button, Chip, Sheet, TextField } from '../shared/ui'
import { StaleBanner } from '../shared/StaleBanner'
import { useRemoteChange } from '../shared/useRemoteChange'

/**
 * `updatedAt` of an existing food is the version being edited; saving over a newer one is refused.
 * `per100` may be partial (a label photo): missing values show empty, not 0.
 */
export type FoodFormInitial = Omit<Partial<FoodDraft>, 'per100'> & {
  per100?: Partial<Nutrients>
  id?: string
  updatedAt?: number
}

type UnitRow = { key: number; label: string; grams: string }

const NUTRIENT_FIELDS: { key: keyof Nutrients; label: string; dot?: string }[] = [
  { key: 'kcal', label: 'kcal' },
  ...MACROS.map((m) => ({ key: m.key, label: m.label, dot: m.color })),
]

const toText = (n: number | undefined) => (n === undefined ? '' : String(n))

let unitKey = 0

/**
 * Create or edit a food. Nutrients are per 100 g (or ml). kcal is required; an empty macro
 * counts as 0, and anything that does not parse (negative, letters) disables saving.
 */
type FoodFormProps = {
  initial?: FoodFormInitial
  /** Message shown above the form, e.g. why the scanner sent the owner here. */
  notice?: string
  onSaved: (food: Food) => void
  submitLabel?: string
  /** Values read from a label photo (blue border). */
  readFields?: ReadonlySet<keyof Nutrients>
  /** Read values it's unsure about (amber border, "· check"). */
  checkFields?: ReadonlySet<keyof Nutrients>
  /** The label photo: a thumbnail, and the full size for tap-to-view. */
  photo?: { thumb: string; full?: string }
}

/**
 * The food form, plus a guard: if a sync changes this food while it's open, saving is blocked
 * until the owner reloads the newer copy, so an older edit never silently overwrites it.
 */
export function FoodForm(props: FoodFormProps) {
  const [initial, setInitial] = useState(props.initial)
  const [version, setVersion] = useState(0)
  const id = initial?.id
  const [changed, reset] = useRemoteChange(id ? [`food:${id}`] : [])
  // Also caught on save: a change made before this form subscribed (or in another tab).
  const [staleOnSave, setStaleOnSave] = useState(false)
  const stale = changed || staleOnSave
  async function reload() {
    if (!id) return
    const latest = await foodsRepo.get(id)
    if (latest) setInitial(latest)
    setVersion((v) => v + 1)
    setStaleOnSave(false)
    reset()
  }
  return (
    <>
      {stale && <StaleBanner onReload={() => void reload()} />}
      <FoodFormFields key={version} {...props} initial={initial} blocked={stale} onStale={() => setStaleOnSave(true)} />
    </>
  )
}

function FoodFormFields({
  initial,
  notice,
  onSaved,
  submitLabel = 'Save food',
  blocked,
  onStale,
  readFields,
  checkFields,
  photo,
}: FoodFormProps & { blocked: boolean; onStale: () => void }) {
  // Marks clear as the owner edits a value: they've looked at it.
  const [tones, setTones] = useState(() => {
    const t = new Map<keyof Nutrients, 'read' | 'check'>()
    for (const k of readFields ?? []) t.set(k, 'read')
    for (const k of checkFields ?? []) t.set(k, 'check')
    return t
  })
  const [viewing, setViewing] = useState(false)
  const [name, setName] = useState(initial?.name ?? '')
  const [nameOriginal, setNameOriginal] = useState(initial?.nameOriginal ?? '')
  const [translatedFrom, setTranslatedFrom] = useState<string | null>(null)
  // What the fields hold now, read after the translation's await (the closure holds blur-time values).
  const nameNow = useRef(name)
  const originalNow = useRef(nameOriginal)
  useEffect(() => {
    nameNow.current = name
  }, [name])
  useEffect(() => {
    originalNow.current = nameOriginal
  }, [nameOriginal])

  /**
   * On leaving Name: a Bulgarian name gets an English one, the Bulgarian kept as the original.
   * Only while the original is empty or the same text, so an edit after that is final. Never on
   * save: saving doesn't wait for the network.
   */
  async function translateOnBlur() {
    const bg = name.trim()
    const original = nameOriginal
    if (!hasCyrillic(bg) || (original.trim() !== '' && original.trim() !== bg)) return
    const en = await translateName(bg)
    // The owner may have kept typing meanwhile: then their text wins, in either field.
    if (!en || nameNow.current.trim() !== bg) return
    setName(en)
    if (originalNow.current === original) setNameOriginal(bg)
    setTranslatedFrom(bg)
  }
  const [barcode, setBarcode] = useState(initial?.barcode ?? '')
  const [per, setPer] = useState<'g' | 'ml'>(initial?.per ?? 'g')
  // A label's kcal (scanned or edited food) is kept. A new food, or a scanned product that came
  // without an energy value, gets kcal from its macros until the owner types one.
  const startAuto =
    initial?.per100?.kcal === undefined ||
    (initial.incomplete === true &&
      initial.per100.kcal === 0 &&
      kcalFromMacros({ protein: 0, carbs: 0, fat: 0, fibre: 0, ...initial.per100 }) > 0)
  const [values, setValues] = useState<Record<keyof Nutrients, string>>(() => {
    const v = {
      kcal: toText(initial?.per100?.kcal),
      protein: toText(initial?.per100?.protein),
      carbs: toText(initial?.per100?.carbs),
      fat: toText(initial?.per100?.fat),
      fibre: toText(initial?.per100?.fibre),
    }
    const auto = startAuto ? kcalTextFromMacros(v, 1) : null
    return auto ? { ...v, kcal: auto } : v
  })
  const [units, setUnits] = useState<UnitRow[]>(() =>
    (initial?.units ?? []).map((u) => ({ key: ++unitKey, label: u.label, grams: String(u.grams) })),
  )
  const [kcalManual, setKcalManual] = useState(!startAuto)
  const [saving, setSaving] = useState(false)

  function setField(key: keyof Nutrients, value: string) {
    setTones((t) => {
      if (!t.has(key)) return t
      const next = new Map(t)
      next.delete(key)
      return next
    })
    // Typing kcal switches to manual. Clearing it goes back to calculated; the value is filled in
    // when the field loses focus (filling it while the owner is still typing would fight them).
    const manual = key === 'kcal' ? value.trim() !== '' : kcalManual
    setKcalManual(manual)
    setValues((v) => {
      const next = { ...v, [key]: value }
      if (manual || key === 'kcal') return next
      const auto = kcalTextFromMacros(next, 1)
      return auto === null ? next : { ...next, kcal: auto }
    })
  }

  function fillKcalIfEmpty() {
    if (kcalManual || values.kcal.trim() !== '') return
    const auto = kcalTextFromMacros(values, 1)
    if (auto) setValues((v) => ({ ...v, kcal: auto }))
  }

  const parsed = useMemo(() => {
    const per100 = {} as Nutrients
    const invalid = new Set<keyof Nutrients>()
    for (const { key } of NUTRIENT_FIELDS) {
      const raw = values[key]
      // Empty macros mean 0 (labels often skip fibre); targets treat empty as invalid instead.
      if (raw.trim() === '' && key !== 'kcal') {
        per100[key] = 0
        continue
      }
      const n = parseNutrient(raw)
      if (n === null) invalid.add(key)
      else per100[key] = n
    }
    const unitErrors = new Set<number>()
    const parsedUnits = []
    for (const u of units) {
      if (!u.label.trim() && !u.grams.trim()) continue
      const g = parseAmount(u.grams)
      if (!u.label.trim() || g === null) unitErrors.add(u.key)
      else parsedUnits.push({ label: u.label.trim(), grams: g })
    }
    return { per100, invalid, unitErrors, units: parsedUnits }
  }, [values, units])

  const canSave =
    name.trim() !== '' && parsed.invalid.size === 0 && parsed.unitErrors.size === 0 && !saving && !blocked

  async function save() {
    if (!canSave) return
    setSaving(true)
    try {
      if (initial?.id && initial.updatedAt !== undefined) {
        const stored = await foodsRepo.get(initial.id)
        if (stored && stored.updatedAt !== initial.updatedAt) {
          onStale()
          return
        }
      }
      const food = await foodsRepo.put({
        ...(initial?.id ? { id: initial.id } : {}),
        name: name.trim(),
        ...(nameOriginal.trim() ? { nameOriginal: nameOriginal.trim() } : {}),
        ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
        per100: parsed.per100,
        per,
        units: parsed.units,
        source: initial?.source ?? 'manual',
      })
      onSaved(food)
    } finally {
      setSaving(false)
    }
  }

  const unitWord = per === 'ml' ? 'ml' : 'g'

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      {notice && <p className="rounded-xl bg-raised px-3.5 py-3 text-[14px] text-secondary">{notice}</p>}
      {initial?.incomplete && (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-3 text-[14px] text-text">
          {initial.source === 'label'
            ? 'Values with an amber border were hard to read. Check them against the label.'
            : 'Check these values. Some were missing from the food database and are set to 0.'}
        </p>
      )}
      {photo && (
        <button
          type="button"
          aria-label="View the photo full size"
          onClick={() => photo.full && setViewing(true)}
          className="block h-24 w-full overflow-hidden rounded-[14px] bg-raised"
        >
          <img src={photo.thumb} alt="Your label photo" className="size-full object-cover" />
        </button>
      )}
      {viewing && photo?.full && (
        <Sheet label="Label photo" onClose={() => setViewing(false)}>
          <img src={photo.full} alt="The label photo, full size" className="w-full rounded-xl" />
        </Sheet>
      )}

      <TextField
        label="Name"
        hint={translatedFrom ? `Translated from ${translatedFrom}` : 'In English'}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setTranslatedFrom(null)
        }}
        onBlur={() => void translateOnBlur()}
        autoComplete="off"
      />
      <TextField
        label="Original name"
        hint="As printed on the pack, so search finds either"
        value={nameOriginal}
        onChange={(e) => setNameOriginal(e.target.value)}
        autoComplete="off"
      />

      <div>
        <div className="mb-1.5 text-[13px] font-semibold text-secondary">Values per</div>
        <div className="flex gap-1.5">
          <Chip on={per === 'g'} onClick={() => setPer('g')}>
            100 g
          </Chip>
          <Chip on={per === 'ml'} onClick={() => setPer('ml')}>
            100 ml
          </Chip>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {NUTRIENT_FIELDS.map((f) => (
          <TextField
            key={f.key}
            label={f.label}
            dot={f.dot}
            suffix={f.key === 'kcal' ? undefined : 'g'}
            inputMode="decimal"
            placeholder={f.key === 'kcal' ? 'From the label, or filled from macros' : '0'}
            invalid={parsed.invalid.has(f.key) && values[f.key] !== ''}
            value={values[f.key]}
            onChange={(e) => setField(f.key, e.target.value)}
            onBlur={f.key === 'kcal' ? fillKcalIfEmpty : undefined}
            className={f.key === 'kcal' ? 'col-span-2' : ''}
            tone={tones.get(f.key)}
          />
        ))}
      </div>
      {(readFields || checkFields) && (
        <div className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-3 rounded-[4px] border-[1.5px] border-read" />
            read from label
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-3 rounded-[4px] border-[1.5px] border-carbs" />
            not sure, check it
          </span>
        </div>
      )}

      <div>
        <div className="mb-1.5 text-[13px] font-semibold text-secondary">Units</div>
        <div className="flex flex-col gap-2">
          {units.map((u) => (
            <div key={u.key} className="flex items-center gap-2">
              <input
                aria-label="Unit name"
                placeholder="piece"
                value={u.label}
                onChange={(e) => setUnits((all) => all.map((x) => (x.key === u.key ? { ...x, label: e.target.value } : x)))}
                className={`min-h-11 min-w-0 flex-1 rounded-xl border bg-chip px-3 outline-none ${
                  parsed.unitErrors.has(u.key) && !u.label.trim() ? 'border-warn' : 'border-transparent focus:border-accent'
                }`}
              />
              <span className="text-muted">=</span>
              <div
                className={`flex min-h-11 w-28 items-center rounded-xl border bg-chip px-3 ${
                  parsed.unitErrors.has(u.key) && u.label.trim() ? 'border-warn' : 'border-transparent focus-within:border-accent'
                }`}
              >
                <input
                  aria-label="Unit grams"
                  inputMode="decimal"
                  placeholder="50"
                  value={u.grams}
                  onChange={(e) =>
                    setUnits((all) => all.map((x) => (x.key === u.key ? { ...x, grams: e.target.value } : x)))
                  }
                  className="w-full min-w-0 bg-transparent outline-none"
                />
                <span className="text-[13px] text-muted">{unitWord}</span>
              </div>
              <button
                type="button"
                aria-label={`Remove unit ${u.label}`.trim()}
                onClick={() => setUnits((all) => all.filter((x) => x.key !== u.key))}
                className="flex size-11 items-center justify-center rounded-xl text-muted"
              >
                <CloseIcon size={18} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setUnits((all) => [...all, { key: ++unitKey, label: '', grams: '' }])}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-line font-semibold text-secondary"
          >
            <PlusIcon size={16} />
            Add unit
          </button>
        </div>
      </div>

      <TextField
        label="Barcode"
        inputMode="numeric"
        value={barcode}
        onChange={(e) => setBarcode(e.target.value)}
        autoComplete="off"
      />

      <Button type="submit" disabled={!canSave} className="mt-1 w-full">
        {submitLabel}
      </Button>
    </form>
  )
}
