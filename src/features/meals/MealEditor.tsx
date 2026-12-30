import { useMemo, useState } from 'react'
import { parseAmount, parseNutrient } from '../../core/amount'
import { newId } from '../../core/id'
import { formatInt } from '../../core/format'
import { defaultGrams, mealTotals } from '../../core/meal'
import type { Food, Meal, Nutrients } from '../../core/types'
import { db } from '../../db/db'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { foodName } from '../shared/foodText'
import { CloseIcon, PlusIcon } from '../shared/icons'
import { MacroFigures, StackedBar } from '../shared/MacroBars'
import { kcalTextFromMacros } from '../shared/kcal'
import { MACROS } from '../shared/macros'
import { Button, Chip, Sheet, TextField } from '../shared/ui'
import { StaleBanner } from '../shared/StaleBanner'
import { useRemoteChange } from '../shared/useRemoteChange'
import { useLoad } from '../shared/useLoad'
import { FoodPicker } from './FoodPicker'

type Row = { key: number; foodId: string; grams: string }

let rowKey = 0

const SCALES = [0.5, 1.5, 2]

const PORTION = 100
const KEYS: (keyof Nutrients)[] = ['kcal', 'protein', 'carbs', 'fat', 'fibre']
const EMPTY: Record<keyof Nutrients, string> = {
  kcal: '',
  protein: '',
  carbs: '',
  fat: '',
  fibre: '',
}

/**
 * Typed totals: kcal is required, an empty macro counts as 0 (people often know kcal and protein
 * only). Day targets are stricter: an empty target is invalid there. Null when anything is invalid.
 */
function parseTotals(v: Record<keyof Nutrients, string>): Nutrients | null {
  const out = {} as Nutrients
  for (const k of KEYS) {
    if (v[k].trim() === '' && k !== 'kcal') {
      out[k] = 0
      continue
    }
    const n = parseNutrient(v[k])
    if (n === null) return null
    out[k] = n
  }
  return out
}

const round1 = (n: number) => Math.round(n * 10) / 10

function totalsText(n: Nutrients): Record<keyof Nutrients, string> {
  return {
    kcal: String(Math.round(n.kcal)),
    protein: String(round1(n.protein)),
    carbs: String(round1(n.carbs)),
    fat: String(round1(n.fat)),
    fibre: String(round1(n.fibre)),
  }
}

/** Grams as an editable string: whole numbers stay whole, otherwise one decimal. */
const gramsText = (g: number) => String(Math.round(g * 10) / 10)

/**
 * Build a meal from foods with a portion each, or type its totals in. Totals update live as
 * amounts change, before anything is saved.
 *
 * A typed-totals meal (`entered`) is stored as one 100 g item of a hidden food (`mealId` set)
 * with a 100 g "portion" unit. `enteredFood` is that food, loaded by the page with the meal.
 */
type MealEditorProps = {
  meal?: Meal
  enteredFood?: Food
  onSaved?: (meal: Meal) => void
}

/** The meal editor, guarded against saving over a copy a sync changed while it was open. */
export function MealEditor(props: MealEditorProps) {
  const [loaded, setLoaded] = useState({ meal: props.meal, enteredFood: props.enteredFood })
  const [version, setVersion] = useState(0)
  const keys = [
    ...(loaded.meal ? [`meal:${loaded.meal.id}`] : []),
    ...(loaded.enteredFood ? [`food:${loaded.enteredFood.id}`] : []),
  ]
  const [changed, reset] = useRemoteChange(keys)
  // Also caught on save: a change made before this editor subscribed (or in another tab).
  const [staleOnSave, setStaleOnSave] = useState(false)
  const stale = changed || staleOnSave
  async function reload() {
    const meal = loaded.meal ? await mealsRepo.get(loaded.meal.id) : undefined
    const foodId = meal?.entered ? meal.items[0]?.foodId : undefined
    const enteredFood = foodId ? await foodsRepo.get(foodId) : undefined
    setLoaded({ meal: meal ?? loaded.meal, enteredFood })
    setVersion((v) => v + 1)
    setStaleOnSave(false)
    reset()
  }
  return (
    <>
      {stale && <StaleBanner onReload={() => void reload()} />}
      <MealEditorFields
        key={version}
        {...props}
        meal={loaded.meal}
        enteredFood={loaded.enteredFood}
        blocked={stale}
        onStale={() => setStaleOnSave(true)}
      />
    </>
  )
}

function MealEditorFields({
  meal,
  enteredFood,
  onSaved,
  blocked,
  onStale,
}: MealEditorProps & { blocked: boolean; onStale: () => void }) {
  const [name, setName] = useState(meal?.name ?? '')
  // A typed-totals meal has no real food rows; "Build from foods" starts with an empty list.
  const [rows, setRows] = useState<Row[]>(() =>
    meal?.entered
      ? []
      : (meal?.items ?? []).map((i) => ({
          key: ++rowKey,
          foodId: i.foodId,
          grams: gramsText(i.grams),
        })),
  )
  const [picking, setPicking] = useState(false)
  const [extraFoods, setExtraFoods] = useState<Food[]>([])
  const [saving, setSaving] = useState(false)
  const [mode, setMode] = useState<'foods' | 'totals'>(meal?.entered ? 'totals' : 'foods')
  const [typed, setTyped] = useState(() => (meal?.entered && enteredFood ? totalsText(enteredFood.per100) : EMPTY))
  // A saved meal's kcal was set on purpose; a new one follows its macros until kcal is typed.
  const [kcalManual, setKcalManual] = useState(Boolean(meal?.entered && enteredFood))

  // Foods referenced by the meal, including soft-deleted ones, so old meals still add up.
  const ids = meal?.entered ? [] : (meal?.items ?? []).map((i) => i.foodId)
  const { data: loaded } = useLoad(async () => {
    const found = await Promise.all(ids.map((id) => foodsRepo.get(id)))
    return found.filter((f): f is Food => f !== undefined)
  }, ids)

  const foods = useMemo(() => {
    const m = new Map<string, Food>()
    for (const f of [...(loaded ?? []), ...extraFoods]) m.set(f.id, f)
    return m
  }, [loaded, extraFoods])

  function setTypedField(key: keyof Nutrients, value: string) {
    // Typing kcal switches to manual. Clearing it goes back to calculated; the value is filled in
    // when the field loses focus (filling it while the owner is still typing would fight them).
    const manual = key === 'kcal' ? value.trim() !== '' : kcalManual
    setKcalManual(manual)
    setTyped((t) => {
      const next = { ...t, [key]: value }
      if (manual || key === 'kcal') return next
      const auto = kcalTextFromMacros(next, 0)
      return auto === null ? next : { ...next, kcal: auto }
    })
  }

  function fillKcalIfEmpty() {
    if (kcalManual || typed.kcal.trim() !== '') return
    const auto = kcalTextFromMacros(typed, 0)
    if (auto) setTyped((t) => ({ ...t, kcal: auto }))
  }

  const typedTotals = parseTotals(typed)

  const parsed = rows.map((r) => ({ ...r, value: parseAmount(r.grams) }))
  const builtTotals = mealTotals(
    parsed.flatMap((r) => (r.value === null ? [] : [{ foodId: r.foodId, grams: r.value }])),
    foods,
  )
  const totals = mode === 'totals' ? (typedTotals ?? { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }) : builtTotals
  // Turning a typed-totals meal into a food-built one needs at least one food, or saving would
  // throw the typed totals away for an empty meal.
  const replacingTotals = mode === 'foods' && Boolean(meal?.entered)
  const valid =
    name.trim() !== '' &&
    (mode === 'totals'
      ? typedTotals !== null
      : parsed.every((r) => r.value !== null) && (!replacingTotals || parsed.length > 0))

  function switchMode(next: 'foods' | 'totals') {
    if (next === mode) return
    if (next === 'totals' && rows.length > 0) {
      // Start from what the foods add up to; kcal is the foods' own kcal, so it is kept as set.
      setTyped(totalsText(builtTotals))
      setKcalManual(true)
    }
    setMode(next)
  }

  function add(food: Food) {
    setExtraFoods((fs) => [...fs, food])
    setRows((rs) => [...rs, { key: ++rowKey, foodId: food.id, grams: gramsText(defaultGrams(food)) }])
    setPicking(false)
  }

  function scale(factor: number) {
    setRows((rs) =>
      rs.map((r) => {
        const g = parseAmount(r.grams)
        return g === null ? r : { ...r, grams: gramsText(g * factor) }
      }),
    )
  }

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    try {
      const mealId = meal?.id ?? newId()
      const saved = await db.transaction('rw', db.foods, db.meals, db.dayTypes, async () => {
        // Never save over a newer copy than the one this editor opened.
        if (meal) {
          const stored = await db.meals.get(meal.id)
          if (stored && stored.updatedAt !== meal.updatedAt) return null
        }
        if (mode === 'totals') {
          // Keep any fields the editor does not show, and bring the food back if it was deleted.
          const { deletedAt: _deleted, ...existing } = enteredFood ?? ({} as Partial<Food>)
          void _deleted
          const food = await foodsRepo.put({
            source: 'manual',
            ...existing,
            name: name.trim(),
            per: 'g',
            per100: typedTotals!,
            units: [{ label: 'portion', grams: PORTION }],
            mealId,
          })
          return mealsRepo.put({ id: mealId, name: name.trim(), items: [{ foodId: food.id, grams: PORTION }], entered: true })
        }
        // Built from foods: a former typed-totals meal no longer needs its hidden food.
        if (meal?.entered && enteredFood && enteredFood.deletedAt === undefined) await foodsRepo.remove(enteredFood.id)
        return mealsRepo.put({
          id: mealId,
          name: name.trim(),
          items: parsed.map((r) => ({ foodId: r.foodId, grams: r.value! })),
        })
      })
      if (!saved) {
        onStale()
        return
      }
      onSaved?.(saved)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <TextField
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Chicken and rice"
        autoComplete="off"
      />

      <div className="rounded-2xl bg-raised p-4">
        <div data-testid="meal-total" className="flex items-baseline gap-1.5">
          <b className="text-[34px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">
            {formatInt(totals.kcal)}
          </b>{' '}
          <span className="text-[15px] font-medium text-muted">kcal</span>
        </div>
        <div className="mt-3">
          <StackedBar value={totals} height={8} />
        </div>
        <div className="mt-2.5">
          <MacroFigures value={totals} />
        </div>
      </div>

      <div className="flex gap-2" role="group" aria-label="How to set the totals">
        <Chip on={mode === 'foods'} onClick={() => switchMode('foods')}>
          Build from foods
        </Chip>
        <Chip on={mode === 'totals'} onClick={() => switchMode('totals')}>
          Enter totals
        </Chip>
      </div>

      {mode === 'totals' ? (
        <div>
          <div className="grid grid-cols-2 gap-3">
            {KEYS.map((k) => {
              const m = MACROS.find((x) => x.key === k)
              return (
                <TextField
                  key={k}
                  label={m?.label ?? 'kcal'}
                  dot={m?.color}
                  suffix={m ? 'g' : undefined}
                  inputMode="decimal"
                  placeholder={m ? '0' : 'Filled from macros'}
                  value={typed[k]}
                  onChange={(e) => setTypedField(k, e.target.value)}
                  onBlur={k === 'kcal' ? fillKcalIfEmpty : undefined}
                  className={m ? '' : 'col-span-2'}
                />
              )
            })}
          </div>
          <p className="mt-2 text-[12px] text-muted">
            For the whole meal, as one portion. kcal fills in from the macros unless you type your own.
          </p>
          {rows.length > 0 && (
            <p className="mt-2 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[13px]">
              Saving replaces the foods in this meal.
            </p>
          )}
        </div>
      ) : (
        <div>
          {replacingTotals && (
            <p className="mb-3 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[13px]">
              Saving replaces the totals you entered.
            </p>
          )}
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-[13px] font-bold text-secondary">Foods</h2>
            {rows.length > 0 && (
              <div className="flex gap-1">
                {SCALES.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-label={`Scale ×${f}`}
                    onClick={() => scale(f)}
                    className="min-h-11 rounded-[10px] bg-chip px-2.5 text-[13px] font-semibold"
                  >
                    ×{f}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ul>
            {parsed.map((r) => {
              const food = foods.get(r.foodId)
              const label = food ? `${foodName(food)}${food.deletedAt ? ' (deleted)' : ''}` : 'Missing food'
              const kcal = food && !food.deletedAt && r.value !== null ? (food.per100.kcal * r.value) / 100 : 0
              return (
                <li key={r.key} className="flex min-h-14 items-center gap-2 border-b border-divider py-2">
                  <div className="min-w-0 flex-1">
                    <div className={`truncate font-semibold ${food?.deletedAt ? 'text-muted' : ''}`}>{label}</div>
                    <div className="text-[12px] text-muted tabular-nums">{formatInt(kcal)} kcal</div>
                  </div>
                  <div
                    className={`flex min-h-11 w-24 items-center rounded-xl border bg-chip px-2.5 ${
                      r.value === null ? 'border-warn' : 'border-transparent focus-within:border-accent'
                    }`}
                  >
                    <input
                      aria-label={`${label} amount`}
                      inputMode="decimal"
                      value={r.grams}
                      onChange={(e) =>
                        setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, grams: e.target.value } : x)))
                      }
                      className="w-full min-w-0 bg-transparent text-right tabular-nums outline-none"
                    />
                    <span className="ml-1 text-[13px] text-muted">{food?.per ?? 'g'}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${label}`}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    className="flex size-11 items-center justify-center text-muted"
                  >
                    <CloseIcon size={18} />
                  </button>
                </li>
              )
            })}
          </ul>
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-line font-semibold text-secondary"
          >
            <PlusIcon size={16} />
            Add food
          </button>
        </div>
      )}

      <Button disabled={!valid || saving || blocked} onClick={() => void save()} className="w-full">
        Save meal
      </Button>

      {picking && (
        <Sheet label="Add food" onClose={() => setPicking(false)}>
          <h2 className="mb-3 text-[19px] font-bold">Add food</h2>
          <FoodPicker onPick={add} />
        </Sheet>
      )}
    </div>
  )
}
