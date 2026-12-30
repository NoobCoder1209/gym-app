/** Deep checks for stored records, shared by backup restore and sync. */

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const
const DAY_TYPES = new Set(['training', 'rest'])
const DATE = /^\d{4}-\d{2}-\d{2}$/

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const isPositive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const isNutrients = (v: unknown) =>
  isObj(v) && NUTRIENTS.every((k) => typeof v[k] === 'number' && Number.isFinite(v[k]) && (v[k] as number) >= 0)

export class InvalidRecordError extends Error {
  name = 'InvalidRecordError'
}

function check(ok: boolean, what: string): void {
  if (!ok) throw new InvalidRecordError(`The backup has a broken ${what}. Nothing was changed.`)
}

export function list(value: unknown, what: string): unknown[] {
  check(Array.isArray(value), `${what} list`)
  return value as unknown[]
}

const optionalText = (v: unknown) => v === undefined || typeof v === 'string'
const optionalNumber = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v))

export function checkFood(f: unknown) {
  check(isObj(f) && isText(f.id) && typeof f.name === 'string' && isNutrients(f.per100), 'food')
  const food = f as Record<string, unknown>
  check(food.per === 'g' || food.per === 'ml', 'food')
  check(food.mealId === undefined || isText(food.mealId), 'food')
  check(optionalNumber(food.deletedAt), 'food')
  check(optionalText(food.nameOriginal) && optionalText(food.barcode), 'food')
  for (const u of list(food.units, 'food units')) check(isObj(u) && typeof u.label === 'string' && isPositive(u.grams), 'food unit')
}

export function checkMeal(m: unknown) {
  check(isObj(m) && isText(m.id) && typeof m.name === 'string', 'meal')
  check((m as Record<string, unknown>).entered === undefined || (m as Record<string, unknown>).entered === true, 'meal')
  for (const i of list((m as Record<string, unknown>).items, 'meal items')) check(isObj(i) && isText(i.foodId) && isPositive(i.grams), 'meal item')
}

export function checkDayType(d: unknown) {
  check(isObj(d) && DAY_TYPES.has(d.id as string) && isNutrients(d.targets), 'day type')
  check((d as Record<string, unknown>).kcalManual === undefined || (d as Record<string, unknown>).kcalManual === true, 'day type')
  for (const id of list((d as Record<string, unknown>).mealIds, 'day type meals')) check(isText(id), 'day type meal')
}

export function checkDayLog(l: unknown) {
  check(isObj(l) && typeof l.date === 'string' && DATE.test(l.date) && DAY_TYPES.has(l.dayType as string), 'day')
  check(optionalNumber((l as Record<string, unknown>).deletedAt), 'day')
  const targets = (l as Record<string, unknown>).targets
  check(targets === undefined || isNutrients(targets), 'day targets')
  for (const e of list((l as Record<string, unknown>).entries, 'day entries')) {
    check(isObj(e) && isText(e.id) && typeof e.name === 'string', 'day entry')
    check(typeof (e as Record<string, unknown>).planned === 'boolean' && typeof (e as Record<string, unknown>).ticked === 'boolean', 'day entry')
    for (const i of list((e as Record<string, unknown>).items, 'day entry items')) {
      check(isObj(i) && isText(i.itemId) && isText(i.foodId) && typeof i.foodName === 'string' && isPositive(i.grams) && isNutrients(i.per100), 'day entry item')
    }
  }
  const session = (l as Record<string, unknown>).session
  if (session !== undefined) {
    check(isObj(session) && isText(session.sessionId) && typeof session.name === 'string', 'day session')
    const exercises = list((session as Record<string, unknown>).exercises, 'day session exercises')
    for (const x of exercises) {
      checkExercise(x)
      check(typeof (x as Record<string, unknown>).done === 'boolean', 'day session exercise')
    }
    checkUniqueIds(exercises, 'day session exercises')
  }
}

const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0

/** Structural only: the editor's 1–20 sets and 1–100 reps are limits of the UI, not of the data. */
function checkExercise(x: unknown) {
  check(isObj(x) && isText(x.id) && typeof x.name === 'string' && isCount(x.sets) && isCount(x.reps), 'exercise')
}

export function checkSession(s: unknown) {
  check(isObj(s) && isText(s.id) && typeof s.name === 'string', 'training session')
  check(optionalNumber((s as Record<string, unknown>).deletedAt), 'training session')
  const exercises = list((s as Record<string, unknown>).exercises, 'session exercises')
  exercises.forEach(checkExercise)
  checkUniqueIds(exercises, 'session exercises')
}

/** Exercises are matched by id (ticks, "Update from session"), so an id may appear only once. */
function checkUniqueIds(items: unknown[], what: string) {
  const ids = items.map((x) => (x as { id: string }).id)
  check(new Set(ids).size === ids.length, what)
}

export function checkSchedule(w: unknown) {
  check(isObj(w) && w.id === 'week', 'weekly schedule')
  const days = list((w as Record<string, unknown>).days, 'weekly schedule days')
  check(days.length === 7 && days.every((d) => d === null || isText(d)), 'weekly schedule')
}

const CHECKS = {
  food: checkFood,
  meal: checkMeal,
  dayType: checkDayType,
  dayLog: checkDayLog,
  session: checkSession,
  schedule: checkSchedule,
} as const

/** Whether a record from another source (sync) passes the same checks as a backup record. */
export function isValidRecord(kind: keyof typeof CHECKS, data: unknown): boolean {
  try {
    CHECKS[kind](data)
    return true
  } catch {
    return false
  }
}

