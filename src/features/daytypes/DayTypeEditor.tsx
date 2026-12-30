import { useEffect, useMemo, useRef, useState } from 'react'
import { parseAmount, parseNutrient } from '../../core/amount'
import { formatInt } from '../../core/format'
import { mealTotals } from '../../core/meal'
import { kcalFromMacros } from '../../core/nutrition'
import type { DayType, DayTypeId, Food, Meal, Nutrients } from '../../core/types'
import { dayTypesRepo } from '../../db/dayTypes'
import { db } from '../../db/db'
import { mealsRepo } from '../../db/meals'
import { CloseIcon, DownIcon, PlusIcon, UpIcon } from '../shared/icons'
import { MacroStripe } from '../shared/MacroBars'
import { MACROS } from '../shared/macros'
import { Button, Sheet, TextField } from '../shared/ui'
import { StaleBanner } from '../shared/StaleBanner'
import { useRemoteChange } from '../shared/useRemoteChange'
import { useLoad } from '../shared/useLoad'

const FIELDS: { key: keyof Nutrients; label: string; dot?: string }[] = [
  { key: 'kcal', label: 'kcal' },
  ...MACROS.map((m) => ({ key: m.key, label: m.label, dot: m.color })),
]

/**
 * kcal implied by the macro fields, or null if any macro does not parse. Unlike foods and typed
 * meal totals, an empty macro target is not 0 here: a target must be set on purpose.
 */
function macroKcalOf(t: Record<keyof Nutrients, string>): number | null {
  const macros = MACROS.map((m) => parseNutrient(t[m.key]))
  if (macros.some((n) => n === null)) return null
  const [protein, carbs, fat, fibre] = macros as number[]
  return Math.round(kcalFromMacros({ protein, carbs, fat, fibre }))
}

function Form({
  dayType,
  meals,
  foods,
  blocked,
  onStale,
}: {
  dayType: DayType
  meals: Meal[]
  foods: Map<string, Food>
  blocked: boolean
  onStale: () => void
}) {
  /** updatedAt of the version on screen: the one opened, then the one last saved. */
  const base = useRef(dayType.updatedAt)
  const [targets, setTargets] = useState<Record<keyof Nutrients, string>>(() => ({
    kcal: String(dayType.targets.kcal),
    protein: String(dayType.targets.protein),
    carbs: String(dayType.targets.carbs),
    fat: String(dayType.targets.fat),
    fibre: String(dayType.targets.fibre),
  }))
  // kcal follows the macros unless the owner set one. Records saved before the `kcalManual` flag
  // existed count as set by hand when their kcal differs from the macros, so nothing is
  // overwritten silently. Such records show their kcal plus a "Use X" button.
  const [kcalManual, setKcalManual] = useState(() => {
    const calc = macroKcalOf(targets)
    return dayType.kcalManual ?? (calc !== null && calc !== dayType.targets.kcal)
  })
  const live = useMemo(() => new Map(meals.map((m) => [m.id, m])), [meals])
  const [mealIds, setMealIds] = useState(() => dayType.mealIds.filter((id) => live.has(id)))
  const [adding, setAdding] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')

  useEffect(() => {
    if (status !== 'saved') return
    const t = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(t)
  }, [status])

  const parsed = {} as Nutrients
  const invalid = new Set<keyof Nutrients>()
  for (const f of FIELDS) {
    // kcal must be a real target; macro targets may be 0.
    const n = f.key === 'kcal' ? parseAmount(targets[f.key]) : parseNutrient(targets[f.key])
    if (n === null) invalid.add(f.key)
    else parsed[f.key] = n
  }
  const macroKcal = macroKcalOf(targets)

  function setField(key: keyof Nutrients, value: string) {
    // Typing kcal switches to manual. Clearing it goes back to calculated; the value is filled in
    // when the field loses focus (filling it while the owner is still typing would fight them).
    const manual = key === 'kcal' ? value.trim() !== '' : kcalManual
    setKcalManual(manual)
    edit(() =>
      setTargets((t) => {
        const next = { ...t, [key]: value }
        if (manual || key === 'kcal') return next
        const auto = macroKcalOf(next)
        return auto === null ? next : { ...next, kcal: String(auto) }
      }),
    )
  }

  function fillKcalIfEmpty() {
    if (kcalManual || targets.kcal.trim() !== '') return
    const auto = macroKcalOf(targets)
    if (auto !== null) setTargets((t) => ({ ...t, kcal: String(auto) }))
  }

  const edit = (fn: () => void) => {
    fn()
    setStatus('idle')
  }

  function move(i: number, by: -1 | 1) {
    edit(() =>
      setMealIds((ids) => {
        const next = [...ids]
        ;[next[i], next[i + by]] = [next[i + by], next[i]]
        return next
      }),
    )
  }

  async function save() {
    if (invalid.size) return
    setStatus('saving')
    const { kcalManual: _old, ...rest } = dayType
    void _old
    const saved = await db.transaction('rw', [db.dayTypes, db.dayLogs], async () => {
      // Never save over a newer copy than the one this editor opened (or last saved).
      const stored = await db.dayTypes.get(dayType.id)
      if (stored && stored.updatedAt !== base.current) return false
      await dayTypesRepo.put({ ...rest, targets: parsed, mealIds, ...(kcalManual ? { kcalManual: true as const } : {}) })
      base.current = (await db.dayTypes.get(dayType.id))?.updatedAt ?? base.current
      return true
    })
    if (!saved) {
      setStatus('idle')
      onStale()
      return
    }
    setStatus('saved')
  }

  const available = meals.filter((m) => !mealIds.includes(m.id))

  return (
    <div className="flex flex-col gap-4">
      <section>
        <h2 className="mb-2 text-[13px] font-bold text-secondary">Daily targets</h2>
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map((f) => (
            <TextField
              key={f.key}
              label={f.label}
              dot={f.dot}
              suffix={f.key === 'kcal' ? undefined : 'g'}
              inputMode="decimal"
              invalid={invalid.has(f.key)}
              value={targets[f.key]}
              onChange={(e) => setField(f.key, e.target.value)}
              onBlur={f.key === 'kcal' ? fillKcalIfEmpty : undefined}
              className={f.key === 'kcal' ? 'col-span-2' : ''}
            />
          ))}
        </div>
        {!kcalManual && macroKcal === null ? (
          <p className="mt-2 text-[12px] text-muted">Fill in every macro to calculate kcal.</p>
        ) : !kcalManual ? (
          <p className="mt-2 text-[12px] text-muted">
            Calculated from your macros: 4 kcal per gram of protein and carbs, 9 for fat, 2 for fibre. Type a kcal to set
            it yourself.
          </p>
        ) : (
          macroKcal !== null &&
          macroKcal !== parsed.kcal && (
            <div className="mt-2 flex items-center justify-between gap-3 text-[12px] text-muted">
              <span>Your macros add up to {formatInt(macroKcal)} kcal.</span>
              <button
                type="button"
                className="min-h-11 rounded-lg px-3 font-semibold text-accent"
                onClick={() => {
                  setKcalManual(false)
                  edit(() => setTargets((t) => ({ ...t, kcal: String(macroKcal) })))
                }}
              >
                Use {formatInt(macroKcal)}
              </button>
            </div>
          )
        )}
      </section>

      <section>
        <h2 className="mb-1 text-[13px] font-bold text-secondary">Default meals</h2>
        {mealIds.length === 0 && <p className="py-3 text-[14px] text-muted">No meals yet. Today starts empty.</p>}
        <ol>
          {mealIds.map((id, i) => {
            const m = live.get(id)!
            const t = mealTotals(m.items, foods)
            return (
              <li key={id} className="flex min-h-14 items-center gap-1 border-b border-divider py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{m.name}</div>
                  <MacroStripe value={t} />
                </div>
                <span className="mr-1 text-[15px] font-bold tabular-nums">{formatInt(t.kcal)}</span>
                <button
                  type="button"
                  aria-label={`Move ${m.name} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  className="flex size-11 items-center justify-center text-muted disabled:opacity-30"
                >
                  <UpIcon size={18} />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${m.name} down`}
                  disabled={i === mealIds.length - 1}
                  onClick={() => move(i, 1)}
                  className="flex size-11 items-center justify-center text-muted disabled:opacity-30"
                >
                  <DownIcon size={18} />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => edit(() => setMealIds((ids) => ids.filter((x) => x !== id)))}
                  className="flex size-11 items-center justify-center text-muted"
                >
                  <CloseIcon size={18} />
                </button>
              </li>
            )
          })}
        </ol>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-line font-semibold text-secondary"
        >
          <PlusIcon size={16} />
          Add meal
        </button>
      </section>

      <Button disabled={invalid.size > 0 || status === 'saving' || blocked} onClick={() => void save()} className="w-full">
        Save
      </Button>
      <p role="status" className="-mt-2 h-5 text-center text-[13px] text-fibre">
        {status === 'saved' ? 'Saved' : ''}
      </p>

      {adding && (
        <Sheet label="Add meal" onClose={() => setAdding(false)}>
          <h2 className="mb-2 text-[19px] font-bold">Add meal</h2>
          {available.length === 0 && (
            <p className="py-4 text-[14px] text-muted">
              {meals.length ? 'Every saved meal is already on this day.' : 'No saved meals yet. Create one under Plan, Meals.'}
            </p>
          )}
          <ul>
            {available.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => {
                    edit(() => setMealIds((ids) => [...ids, m.id]))
                    setAdding(false)
                  }}
                  className="flex min-h-12 w-full items-center justify-between border-b border-divider py-2.5 text-left"
                >
                  <span className="font-semibold">{m.name}</span>
                  <span className="text-[13px] text-muted tabular-nums">{formatInt(mealTotals(m.items, foods).kcal)} kcal</span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  )
}

/** Targets and default meals for one day type. */
export function DayTypeEditor({ id }: { id: DayTypeId }) {
  const [changed, reset] = useRemoteChange([`dayType:${id}`])
  // Also caught on save: a change made before this editor subscribed (or in another tab).
  const [staleOnSave, setStaleOnSave] = useState(false)
  const stale = changed || staleOnSave
  const [version, setVersion] = useState(0)
  const { data } = useLoad(async () => {
    // All food records, so a typed-totals meal (its food is hidden from the library) still adds up.
    const [dayType, meals, foods] = await Promise.all([dayTypesRepo.get(id), mealsRepo.all(), db.foods.toArray()])
    return { dayType, meals, foods: new Map(foods.map((f) => [f.id, f])) }
  }, [id, version])
  if (!data || data.dayType.id !== id) return null
  return (
    <>
      {stale && (
        <StaleBanner
          onReload={() => {
            setVersion((v) => v + 1)
            setStaleOnSave(false)
            reset()
          }}
        />
      )}
      <Form
        key={`${id}-${data.dayType.updatedAt}`}
        dayType={data.dayType}
        meals={data.meals}
        foods={data.foods}
        blocked={stale}
        onStale={() => setStaleOnSave(true)}
      />
    </>
  )
}
