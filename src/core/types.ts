/** Nutrient amounts. On foods these are per 100 g (or per 100 ml). */
export type Nutrients = { kcal: number; protein: number; carbs: number; fat: number; fibre: number }

/** A named portion of a food, e.g. `{ label: 'piece', grams: 50 }`. */
export type FoodUnit = { label: string; grams: number }

export type Food = {
  id: string
  /** Display name, always English. */
  name: string
  /** Name as printed on the pack (e.g. Bulgarian), kept so search matches either language. */
  nameOriginal?: string
  /** Normalised barcode (EAN-13 for UPC-A codes). */
  barcode?: string
  per100: Nutrients
  per: 'g' | 'ml'
  units: FoodUnit[]
  source: 'off' | 'label' | 'manual'
  /** Some values were missing from the source and need checking. */
  incomplete?: boolean
  updatedAt: number
  /** Soft delete marker, for sync. */
  deletedAt?: number
  /** Set on the hidden food behind a typed-totals meal. Such foods stay out of the food library. */
  mealId?: string
}

export type MealItem = { foodId: string; grams: number }

export type Meal = {
  id: string
  name: string
  items: MealItem[]
  updatedAt: number
  deletedAt?: number
  /** Totals typed in by the owner: one item, a same-named food with a 100 g "portion". */
  entered?: true
}

export type DayTypeId = 'training' | 'rest'

export type DayType = {
  id: DayTypeId
  targets: Nutrients
  /** Default meals for this day type, in order. */
  mealIds: string[]
  updatedAt: number
  deletedAt?: number
  /** The owner typed kcal themselves. Otherwise kcal follows the macro targets. */
  kcalManual?: true
}

/** Snapshot of a food portion inside a day log. Later edits to the food do not change it. */
export type LoggedItem = { itemId: string; foodId: string; foodName: string; grams: number; per100: Nutrients }

export type LogEntry = {
  id: string
  name: string
  items: LoggedItem[]
  /** Came from the day type's meal plan. Planned entries count as eaten only when ticked. */
  planned: boolean
  ticked: boolean
  sourceMealId?: string
  /** Changed today (amounts, swapped or added to). Kept when the day type swaps its meals. */
  edited?: boolean
}

export type DayLog = {
  /** Local date, `YYYY-MM-DD`. */
  date: string
  dayType: DayTypeId
  entries: LogEntry[]
  updatedAt: number
  /** Set once the owner changes the day, so an emptied day is not refilled from defaults. */
  touched?: true
  /** Soft delete: set when a restored backup did not have this day. Hidden from history. */
  deletedAt?: number
  /** Today's training session, copied in when the day was built. Absent on rest days. */
  session?: LoggedSession
  /**
   * The day type's targets, copied in when the day was built or switched, and kept in step with
   * the day type until the day is over. History colours past days by it, so later target changes
   * don't recolour them. Absent on days logged before Plan 5.
   */
  targets?: Nutrients
}

export type Exercise = { id: string; name: string; sets: number; reps: number }

export type TrainingSession = {
  id: string
  name: string
  exercises: Exercise[]
  updatedAt: number
  deletedAt?: number
}

/** Monday-first. Each entry is a session id, or null for rest. One record, id 'week'. */
export type WeekSchedule = { id: 'week'; days: (string | null)[]; updatedAt: number }

/** A session's exercise as copied into a day, with whether it's done. */
export type LoggedExercise = Exercise & { done: boolean }

/** Today's session, copied into the day log so later edits to the session don't change it. */
export type LoggedSession = { sessionId: string; name: string; exercises: LoggedExercise[] }
