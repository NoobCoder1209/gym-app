import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { formatInt } from '../../core/format'
import { mealTotals } from '../../core/meal'
import { db } from '../../db/db'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { ChevronRight, PlusIcon } from '../shared/icons'
import { MacroStripe } from '../shared/MacroBars'
import { Button, ConfirmSheet, PageHeader } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { MealEditor } from './MealEditor'

export function MealListPage() {
  const { data } = useLoad(async () => {
    // Include soft-deleted foods so a meal's total does not drop when a food is deleted.
    const [meals, foods] = await Promise.all([mealsRepo.all(), db.foods.toArray()])
    return { meals: meals.sort((a, b) => a.name.localeCompare(b.name)), foods: new Map(foods.map((f) => [f.id, f])) }
  }, [])

  return (
    <>
      <PageHeader
        title="Meals"
        back={{ to: '/plan', label: 'Plan' }}
        action={
          <Link to="/plan/meals/new" className="flex min-h-11 items-center gap-1 font-bold text-accent">
            <PlusIcon size={18} />
            New
          </Link>
        }
      />
      <div className="px-5 pt-3">
        {data && data.meals.length === 0 && (
          <p className="mt-6 text-center text-[14px] text-muted">No meals yet. A meal is a few foods with set amounts.</p>
        )}
        <ul>
          {data?.meals.map((m) => {
            const t = mealTotals(m.items, data.foods)
            return (
              <li key={m.id}>
                <Link to={`/plan/meals/${m.id}`} className="flex min-h-14 items-center justify-between gap-3 border-b border-divider py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{m.name}</div>
                    <MacroStripe value={t} />
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-[15px] font-bold tabular-nums">
                    {formatInt(t.kcal)}
                    <ChevronRight size={14} className="text-muted" />
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}

export function MealEditPage() {
  const [confirming, setConfirming] = useState(false)
  const { id } = useParams()
  const navigate = useNavigate()
  const isNew = id === undefined
  // The hidden food of a typed-totals meal loads with the meal, so the editor starts with its values.
  const { data } = useLoad(async () => {
    if (isNew) return null
    const meal = await mealsRepo.get(id)
    if (!meal) return null
    const enteredFood = meal.entered && meal.items[0] ? await foodsRepo.get(meal.items[0].foodId) : undefined
    return { meal, enteredFood }
  }, [id])
  const meal = data?.meal

  return (
    <>
      <PageHeader title={isNew ? 'New meal' : 'Edit meal'} back={{ to: '/plan/meals', label: 'Meals' }} />
      <div className="px-5 pt-4 pb-6">
        {(isNew || meal) && (
          <MealEditor
            key={meal?.id ?? 'new'}
            meal={meal}
            enteredFood={data?.enteredFood}
            onSaved={() => navigate('/plan/meals')}
          />
        )}
        {!isNew && data === null && <p className="text-muted">This meal no longer exists.</p>}
        {meal && (
          <Button variant="danger" className="mt-3 w-full" onClick={() => setConfirming(true)}>
            Delete meal
          </Button>
        )}
        {meal && confirming && (
          <ConfirmSheet
            title={`Delete ${meal.name}?`}
            body="Past days keep what you ate. It is removed from your day types."
            confirmLabel="Delete"
            onClose={() => setConfirming(false)}
            onConfirm={async () => {
              await mealsRepo.remove(meal.id)
              navigate('/plan/meals')
            }}
          />
        )}
      </div>
    </>
  )
}
