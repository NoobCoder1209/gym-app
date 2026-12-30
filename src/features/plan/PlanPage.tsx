import { formatInt } from '../../core/format'
import type { DayType, TrainingSession, WeekSchedule } from '../../core/types'
import { dayTypesRepo } from '../../db/dayTypes'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { scheduleRepo } from '../../db/schedule'
import { sessionsRepo } from '../../db/sessions'
import { Group, PageHeader, RowLink } from '../shared/ui'
import { useLoad } from '../shared/useLoad'

const plural = (n: number, one: string, many = `${one}s`) => `${formatInt(n)} ${n === 1 ? one : many}`

function dayDetail(d: DayType | undefined, liveMealIds: Set<string>): string | undefined {
  if (!d) return undefined
  const meals = d.mealIds.filter((id) => liveMealIds.has(id)).length
  return `${formatInt(d.targets.kcal)} kcal, ${plural(meals, 'meal')}`
}

/** "5 training, 2 rest". A deleted session counts as rest, as it does on the days themselves. */
function weekDetail(week: WeekSchedule, sessions: TrainingSession[]): string {
  if (week.updatedAt === 0) return 'Not set yet'
  const live = new Set(sessions.map((s) => s.id))
  const training = week.days.filter((d) => d !== null && live.has(d)).length
  return `${training} training, ${7 - training} rest`
}

/** Plan tab, "Index" layout: a grouped list where each row opens its own screen. */
export function PlanPage() {
  const { data } = useLoad(async () => {
    const [training, rest, meals, foods, sessions, week] = await Promise.all([
      dayTypesRepo.get('training'),
      dayTypesRepo.get('rest'),
      mealsRepo.all(),
      foodsRepo.all(),
      sessionsRepo.all(),
      scheduleRepo.get(),
    ])
    return { training, rest, meals, foods, sessions, week }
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
          <RowLink to="/plan/schedule" title="Weekly schedule" detail={data && weekDetail(data.week, data.sessions)} />
          <RowLink to="/plan/sessions" title="Training sessions" detail={data && plural(data.sessions.length, 'session')} />
        </Group>
      </div>
    </>
  )
}
