import { useMemo, useState } from 'react'
import { parseAmount } from '../../core/amount'
import { formatInt } from '../../core/format'
import { defaultGrams, mealTotals } from '../../core/meal'
import type { Food, Meal } from '../../core/types'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { foodName } from '../shared/foodText'
import { CloseIcon, PlusIcon } from '../shared/icons'
import { MacroFigures, StackedBar } from '../shared/MacroBars'
import { Button, Sheet, TextField } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { FoodPicker } from './FoodPicker'

type Row = { key: number; foodId: string; grams: string }

let rowKey = 0

const SCALES = [0.5, 1.5, 2]

/** Grams as an editable string: whole numbers stay whole, otherwise one decimal. */
const gramsText = (g: number) => String(Math.round(g * 10) / 10)

/**
 * Build a meal from foods with a portion each. Totals update live as amounts change,
 * before anything is saved.
 */
export function MealEditor({ meal, onSaved }: { meal?: Meal; onSaved?: (meal: Meal) => void }) {
  const [name, setName] = useState(meal?.name ?? '')
  const [rows, setRows] = useState<Row[]>(() =>
    (meal?.items ?? []).map((i) => ({ key: ++rowKey, foodId: i.foodId, grams: gramsText(i.grams) })),
  )
  const [picking, setPicking] = useState(false)
  const [extraFoods, setExtraFoods] = useState<Food[]>([])
  const [saving, setSaving] = useState(false)

  // Foods referenced by the meal, including soft-deleted ones, so old meals still add up.
  const ids = (meal?.items ?? []).map((i) => i.foodId)
  const { data: loaded } = useLoad(async () => {
    const found = await Promise.all(ids.map((id) => foodsRepo.get(id)))
    return found.filter((f): f is Food => f !== undefined)
  }, ids)

  const foods = useMemo(() => {
    const m = new Map<string, Food>()
    for (const f of [...(loaded ?? []), ...extraFoods]) m.set(f.id, f)
    return m
  }, [loaded, extraFoods])

  const parsed = rows.map((r) => ({ ...r, value: parseAmount(r.grams) }))
  const totals = mealTotals(
    parsed.flatMap((r) => (r.value === null ? [] : [{ foodId: r.foodId, grams: r.value }])),
    foods,
  )
  const valid = name.trim() !== '' && parsed.every((r) => r.value !== null)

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
      const saved = await mealsRepo.put({
        ...(meal ? { id: meal.id } : {}),
        name: name.trim(),
        items: parsed.map((r) => ({ foodId: r.foodId, grams: r.value! })),
      })
      onSaved?.(saved)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Chicken and rice" autoComplete="off" />

      <div className="rounded-2xl bg-raised p-4">
        <div data-testid="meal-total" className="flex items-baseline gap-1.5">
          <b className="text-[34px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{formatInt(totals.kcal)}</b>{' '}
          <span className="text-[15px] font-medium text-muted">kcal</span>
        </div>
        <div className="mt-3">
          <StackedBar value={totals} height={8} />
        </div>
        <div className="mt-2.5">
          <MacroFigures value={totals} />
        </div>
      </div>

      <div>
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
                    onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, grams: e.target.value } : x)))}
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

      <Button disabled={!valid || saving} onClick={() => void save()} className="w-full">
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
