import type { DayTypeId, LoggedSession, TrainingSession, WeekSchedule } from './types'

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * 0 = Monday … 6 = Sunday for a local date string. Computed from the date's own parts in UTC,
 * so time zones and daylight saving can't shift it. Throws on a malformed or impossible date.
 */
export function weekdayIndex(date: string): number {
  const m = DATE.exec(date)
  if (!m) throw new Error(`Not a YYYY-MM-DD date: ${date}`)
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, mo - 1, d))
  // Date.UTC rolls 2026-02-31 over into March: a date that changed doesn't exist.
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) {
    throw new Error(`Not a real date: ${date}`)
  }
  return (t.getUTCDay() + 6) % 7
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const live = (s: TrainingSession | undefined): s is TrainingSession => s !== undefined && s.deletedAt === undefined

/** The session scheduled on that date's weekday. Null for rest, or a deleted or missing session. */
export function sessionFor(
  schedule: WeekSchedule,
  date: string,
  sessions: Map<string, TrainingSession>,
): TrainingSession | null {
  const id = schedule.days[weekdayIndex(date)]
  const s = id ? sessions.get(id) : undefined
  return live(s) ? s : null
}

/**
 * What a new day should be. While the week was never set (`updatedAt` 0) every day stays a
 * training day with no session, as before Plan 3. Otherwise a session means training, and rest
 * (or a deleted session) means rest.
 */
export function plannedFor(
  schedule: WeekSchedule,
  date: string,
  sessions: Map<string, TrainingSession>,
): { dayType: DayTypeId; session: TrainingSession | null } {
  if (schedule.updatedAt === 0) return { dayType: 'training', session: null }
  const session = sessionFor(schedule, date, sessions)
  return { dayType: session ? 'training' : 'rest', session }
}

/** A copy of the session for one day, with nothing done yet. */
export function snapshotSession(s: TrainingSession): LoggedSession {
  return {
    sessionId: s.id,
    name: s.name,
    exercises: s.exercises.map((e) => ({ id: e.id, name: e.name, sets: e.sets, reps: e.reps, done: false })),
  }
}

/** Whether the session was edited after the day copied it (name, exercises, their order). */
export function sessionDiffers(logged: LoggedSession, s: TrainingSession): boolean {
  const plan = (xs: { id: string; name: string; sets: number; reps: number }[]) =>
    JSON.stringify(xs.map(({ id, name, sets, reps }) => [id, name, sets, reps]))
  return logged.name !== s.name || plan(logged.exercises) !== plan(s.exercises)
}
