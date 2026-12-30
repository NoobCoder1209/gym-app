import { newId } from './id'
import { snapshotSession } from './training'
import type { DayLog, DayType, Food, LogEntry, LoggedItem, Meal, TrainingSession } from './types'

const live = <T extends { deletedAt?: number }>(x: T | undefined): x is T => x !== undefined && x.deletedAt === undefined

function snapshot(food: Food, grams: number): LoggedItem {
  return { itemId: newId(), foodId: food.id, foodName: food.name, grams, per100: { ...food.per100 } }
}

/** Snapshot of a meal's items. Missing or deleted foods are skipped. */
function mealItems(meal: Meal, foods: Map<string, Food>): LoggedItem[] {
  return meal.items.flatMap((i) => {
    const f = foods.get(i.foodId)
    return live(f) ? [snapshot(f, i.grams)] : []
  })
}

function plannedEntry(meal: Meal, foods: Map<string, Food>): LogEntry {
  return { id: newId(), name: meal.name, items: mealItems(meal, foods), planned: true, ticked: false, sourceMealId: meal.id }
}

function plannedEntries(dayType: DayType, meals: Meal[], foods: Map<string, Food>): LogEntry[] {
  const byId = new Map(meals.map((m) => [m.id, m]))
  return dayType.mealIds.flatMap((id) => {
    const m = byId.get(id)
    return live(m) ? [plannedEntry(m, foods)] : []
  })
}

const withEntries = (log: DayLog, entries: LogEntry[]): DayLog => ({ ...log, entries })

const mapEntry = (log: DayLog, entryId: string, fn: (e: LogEntry) => LogEntry): DayLog =>
  withEntries(
    log,
    log.entries.map((e) => (e.id === entryId ? fn(e) : e)),
  )

/**
 * A new day: one planned, unticked entry per default meal of the day type, in order.
 * Items are snapshots, so later edits to meals or foods do not change this day.
 * Missing or deleted meals and foods are skipped.
 */
export function buildDayLog(
  date: string,
  dayType: DayType,
  meals: Meal[],
  foods: Map<string, Food>,
  session?: TrainingSession | null,
): DayLog {
  const log: DayLog = {
    date,
    dayType: dayType.id,
    entries: plannedEntries(dayType, meals, foods),
    updatedAt: Date.now(),
    targets: { ...dayType.targets },
  }
  if (session) log.session = snapshotSession(session)
  return log
}

export function toggleEntry(log: DayLog, entryId: string): DayLog {
  return mapEntry(log, entryId, (e) => ({ ...e, ticked: !e.ticked }))
}

/** Food eaten outside the plan. It counts as eaten immediately. */
export function addAdhoc(log: DayLog, food: Food, grams: number): DayLog {
  const entry: LogEntry = { id: newId(), name: food.name, items: [snapshot(food, grams)], planned: false, ticked: false }
  return withEntries(log, [...log.entries, entry])
}

/**
 * Adds a food to an existing entry, e.g. an extra yogurt with breakfast. Food you add counts now,
 * so the entry is ticked.
 */
export function addToEntry(log: DayLog, entryId: string, food: Food, grams: number): DayLog {
  return mapEntry(log, entryId, (e) => ({ ...e, items: [...e.items, snapshot(food, grams)], ticked: true, edited: true }))
}

export function setEntryGrams(log: DayLog, entryId: string, itemId: string, grams: number): DayLog {
  return setEntryAmounts(log, entryId, new Map([[itemId, grams]]))
}

/** Sets several item amounts of one entry at once (itemId -> grams). */
export function setEntryAmounts(log: DayLog, entryId: string, grams: Map<string, number>): DayLog {
  return mapEntry(log, entryId, (e) => {
    const changed = e.items.some((i) => grams.has(i.itemId) && grams.get(i.itemId) !== i.grams)
    return {
      ...e,
      edited: e.edited || changed || undefined,
      items: e.items.map((i) => (grams.has(i.itemId) ? { ...i, grams: grams.get(i.itemId)! } : i)),
    }
  })
}

/** Swap today's entry for another saved meal. It stays planned (or not) and needs ticking again. */
export function replaceEntry(log: DayLog, entryId: string, meal: Meal, foods: Map<string, Food>): DayLog {
  return mapEntry(log, entryId, (e) => ({
    ...e,
    name: meal.name,
    items: mealItems(meal, foods),
    sourceMealId: meal.id,
    ticked: false,
    edited: true,
  }))
}

export function removeEntry(log: DayLog, entryId: string): DayLog {
  return withEntries(
    log,
    log.entries.filter((e) => e.id !== entryId),
  )
}

/**
 * Switch today between training and rest. With `swapMeals`, planned entries not yet ticked or
 * changed are replaced by the new day type's meals; ticked, edited and ad-hoc entries stay. A new
 * meal that is already on the day as a kept entry is not added twice.
 */
export function switchDayType(
  log: DayLog,
  dayType: DayType,
  swapMeals: boolean,
  meals: Meal[],
  foods: Map<string, Food>,
): DayLog {
  const next: DayLog = { ...log, dayType: dayType.id, targets: { ...dayType.targets } }
  // A rest day has no session, unless the owner already started it (then the ticks stay).
  if (dayType.id === 'rest' && next.session && !next.session.exercises.some((e) => e.done)) delete next.session
  if (!swapMeals) return next
  const kept = log.entries.filter((e) => e.ticked || e.edited || !e.planned)
  const keptMeals = new Set(kept.filter((e) => e.planned).map((e) => e.sourceMealId))
  const added = plannedEntries(dayType, meals, foods).filter((e) => !keptMeals.has(e.sourceMealId))
  return { ...next, entries: [...kept, ...added] }
}

/**
 * Changes today's training: a session makes it a training day with a fresh copy of that session;
 * null makes it a rest day with no session. Meals follow `switchDayType` (swapped when asked).
 */
export function setTodaySession(
  log: DayLog,
  session: TrainingSession | null,
  targetDayType: DayType,
  meals: Meal[],
  foods: Map<string, Food>,
  swapMeals: boolean,
): DayLog {
  const next = switchDayType({ ...log, session: undefined }, targetDayType, swapMeals, meals, foods)
  delete next.session
  if (session) next.session = snapshotSession(session)
  return next
}

const mapSession = (log: DayLog, fn: (s: NonNullable<DayLog['session']>) => DayLog['session']): DayLog =>
  log.session ? { ...log, session: fn(log.session) } : log

/** Ticks or unticks one exercise of today's session. */
export function toggleExercise(log: DayLog, exerciseId: string): DayLog {
  return mapSession(log, (s) => ({
    ...s,
    exercises: s.exercises.map((e) => (e.id === exerciseId ? { ...e, done: !e.done } : e)),
  }))
}

/**
 * Brings today's copy up to date with the edited session, matched by exercise id: the order and
 * the name follow the session; exercises already done stay exactly as logged; undone ones take
 * the session's values; new ones are added. A removed exercise stays (at the end) only if done.
 */
export function refreshSession(log: DayLog, session: TrainingSession): DayLog {
  return mapSession(log, (s) => {
    const logged = new Map(s.exercises.map((e) => [e.id, e]))
    const inSession = new Set(session.exercises.map((e) => e.id))
    const exercises = session.exercises.map((e) => {
      const before = logged.get(e.id)
      return before?.done ? before : { id: e.id, name: e.name, sets: e.sets, reps: e.reps, done: false }
    })
    const removedDone = s.exercises.filter((e) => !inSession.has(e.id) && e.done)
    return { ...s, name: session.name, exercises: [...exercises, ...removedDone] }
  })
}
