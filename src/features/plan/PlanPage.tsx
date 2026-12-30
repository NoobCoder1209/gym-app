import { formatInt } from '../../core/format'
import type { DayType } from '../../core/types'
import { dayTypesRepo } from '../../db/dayTypes'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { sessionsRepo } from '../../db/sessions'
import { Group, PageHeader, RowLink } from '../shared/ui'
import { useLoad } from '../shared/useLoad'

const plural = (n: number, one: string, many = `${one}s`) => `${formatInt(n)} ${n === 1 ? one : many}`

function dayDetail(d: DayType | undefined, liveMealIds: Set<string>): string | undefined {
  if (!d) return undefined
  const meals = d.mealIds.filter((id) => liveMealIds.has(id)).length
  return `${formatInt(d.targets.kcal)} kcal, ${plural(meals, 'meal')}`
}

/** Plan tab, "Index" layout: a grouped list where each row opens its own screen. */
export function PlanPage() {
  const { data } = useLoad(async () => {
    const [training, rest, meals, foods, sessions] = await Promise.all([
      dayTypesRepo.get('training'),
      dayTypesRepo.get('rest'),
      mealsRepo.all(),
      foodsRepo.all(),
      sessionsRepo.all(),
    ])
    return { training, rest, meals, foods, sessions }
  }, [])
  const live = new Set(data?.meals.map((m) => m.id))

  return (
    <>
      <PageHeader title="Plan" />
      <div className="px-5 pb-6">
        <Group title="Days">
          <RowLink to="/plan/days/training" title="Training day" detail={dayDetail(data?.training, live)} />
          <RowLink to="/plan/days/rest" title="Rest day" detail={dayDetail(data?.rest, live)} />
        </Group>
        <Group title="Library">
          <RowLink to="/plan/meals" title="Meals" detail={data && `${formatInt(data.meals.length)} saved`} />
          <RowLink to="/plan/foods" title="Foods" detail={data && `${formatInt(data.foods.length)} saved`} />
        </Group>
        <Group title="Training">
          <RowLink to="/plan" title="Weekly schedule" detail="Which day is chest, back, rest" disabled />
          <RowLink to="/plan/sessions" title="Training sessions" detail={data && plural(data.sessions.length, 'session')} />
        </Group>
      </div>
    </>
  )
}
