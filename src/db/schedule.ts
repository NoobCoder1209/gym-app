import type { WeekSchedule } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

/** All rest, never set (`updatedAt: 0`), so any schedule from another device wins over it. */
const seed = (): WeekSchedule => ({ id: 'week', days: [null, null, null, null, null, null, null], updatedAt: 0 })

function checkIndex(i: number): void {
  if (!Number.isInteger(i) || i < 0 || i > 6) throw new RangeError(`Weekday index out of range: ${i}`)
}

/** Reads the week inside the caller's transaction (which must include db.schedule). */
async function stored(): Promise<WeekSchedule> {
  return (await db.schedule.get('week')) ?? seed()
}

async function write(change: (days: (string | null)[]) => (string | null)[]): Promise<WeekSchedule> {
  return db.transaction('rw', db.schedule, async () => {
    const current = await db.schedule.get('week')
    const base = current ?? seed()
    const week: WeekSchedule = { id: 'week', days: change([...base.days]), updatedAt: stamp(current) }
    await db.schedule.put(week)
    return week
  })
}

export const scheduleRepo = {
  /**
   * The weekly schedule. Not written when missing: the seed is returned as is, so reading it never
   * opens a write (callers may read it inside their own transactions).
   */
  get(): Promise<WeekSchedule> {
    return stored()
  },

  /** Sets one weekday (0 = Monday) to a session id, or null for rest. */
  async setDay(index: number, sessionId: string | null): Promise<WeekSchedule> {
    checkIndex(index)
    return write((days) => {
      days[index] = sessionId
      return days
    })
  },

  /** Swaps two weekdays. */
  async swap(a: number, b: number): Promise<WeekSchedule> {
    checkIndex(a)
    checkIndex(b)
    return write((days) => {
      ;[days[a], days[b]] = [days[b], days[a]]
      return days
    })
  },
}
