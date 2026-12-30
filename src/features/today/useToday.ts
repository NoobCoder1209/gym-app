import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localDate } from '../../core/date'
import {
  addAdhoc,
  addToEntry,
  buildDayLog,
  removeEntry,
  replaceEntry,
  setEntryAmounts,
  setEntryGrams,
  refreshSession,
  switchDayType,
  toggleEntry,
  toggleExercise,
} from '../../core/day'
import { plannedFor, sessionDiffers } from '../../core/training'
import { dayTotals, remaining } from '../../core/nutrition'
import type { DayLog, DayType, DayTypeId, Food, Meal, TrainingSession } from '../../core/types'
import { db } from '../../db/db'
import { stamp } from '../../db/stamp'
import { onRemoteChanges } from '../../sync/events'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'
import { scheduleRepo } from '../../db/schedule'
import { sessionsRepo } from '../../db/sessions'
import { sessionChange } from '../../db/todaySession'

async function foodMap(): Promise<Map<string, Food>> {
  return new Map((await db.foods.toArray()).map((f) => [f.id, f]))
}

async function sessionMap(): Promise<Map<string, TrainingSession>> {
  return new Map((await db.sessions.toArray()).map((s) => [s.id, s]))
}

async function build(date: string, dayType: DayType, session: TrainingSession | null): Promise<DayLog> {
  const [meals, foods] = await Promise.all([mealsRepo.all(), foodMap()])
  return buildDayLog(date, dayType, meals, foods, session)
}

/** What the weekly schedule says this date should be. */
async function planned(date: string) {
  const [schedule, sessions] = await Promise.all([scheduleRepo.get(), sessionMap()])
  return plannedFor(schedule, date, sessions)
}

async function loadDay(date: string): Promise<{ log: DayLog; dayType: DayType }> {
  const plan = await planned(date)
  let log = await dayLogsRepo.getOrCreate(date, async () => build(date, await dayTypesRepo.get(plan.dayType), plan.session))
  // While the owner hasn't touched the day, it follows the schedule and the default meals: a new
  // schedule (maybe from another device), or default meals set up after the day was created.
  if (!log.touched) {
    const wanted = await dayTypesRepo.get(plan.dayType)
    const offSchedule =
      log.dayType !== plan.dayType ||
      (log.session?.sessionId ?? null) !== (plan.session?.id ?? null) ||
      // The same session, edited (maybe on another device) before the owner started the day.
      (log.session !== undefined && plan.session !== null && sessionDiffers(log.session, plan.session))
    const needsMeals = log.entries.length === 0 && wanted.mealIds.length > 0
    if (offSchedule || needsMeals) {
      const rebuilt = await build(date, wanted, plan.session)
      if (offSchedule || rebuilt.entries.length > 0) {
        // Still untouched: a server copy of this day (another device) must win over it.
        const next = { ...rebuilt, updatedAt: 0 }
        if (await dayLogsRepo.putUntouched(next, log)) log = (await dayLogsRepo.get(date)) ?? next
        else log = (await dayLogsRepo.get(date)) ?? log
      }
    }
  }
  const dayType = await dayTypesRepo.get(log.dayType)
  // An untouched day follows its day type's targets (edited since, maybe on another device).
  if (!log.touched && JSON.stringify(log.targets) !== JSON.stringify(dayType.targets)) {
    const next = { ...log, targets: { ...dayType.targets } }
    if (await dayLogsRepo.putUntouched(next, log)) log = (await dayLogsRepo.get(date)) ?? next
    else log = (await dayLogsRepo.get(date)) ?? log
  }
  return { log, dayType }
}

/** Milliseconds until just after the next local midnight. */
function msToMidnight(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
  return Math.max(1000, next.getTime() - now.getTime())
}

/**
 * Today's log, its day type and live totals. Loads or creates today's log, and switches to the
 * new date when the app comes back into view (or stays open) past midnight.
 */
export function useToday() {
  const [date, setDate] = useState(() => localDate())
  const [state, setState] = useState<{ log: DayLog; dayType: DayType } | null>(null)
  const current = useRef<DayLog | null>(null)
  const dateRef = useRef(date)
  const loading = useRef<Promise<unknown> | null>(null)
  // Bumped by every commit, so a load that started before an edit can't put back the older day.
  const edits = useRef(0)

  useEffect(() => {
    const check = () => setDate(localDate())
    const onVisible = () => document.visibilityState !== 'hidden' && check()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
    const timer = setTimeout(check, msToMidnight())
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', check)
      clearTimeout(timer)
    }
  }, [date])

  // Reload when a sync writes today's log, a day type, a meal, a session or the schedule.
  const [reloads, setReloads] = useState(0)
  useEffect(
    () =>
      onRemoteChanges((keys) => {
        const relevant = (k: string) =>
          k === `dayLog:${dateRef.current}` ||
          k === 'schedule:week' ||
          k.startsWith('dayType:') ||
          k.startsWith('meal:') ||
          k.startsWith('session:')
        if (keys.some(relevant)) {
          setReloads((n) => n + 1)
        }
      }),
    [],
  )

  useEffect(() => {
    let live = true
    dateRef.current = date
    // Never apply edits to the previous day's log while the new one loads.
    if (current.current?.date !== date) current.current = null
    const startedAt = edits.current
    const p = loadDay(date).then((s) => {
      if (edits.current !== startedAt && current.current?.date === s.log.date) return
      if (s.log.date === dateRef.current && (live || current.current?.date !== s.log.date)) current.current = s.log
      if (live) setState(s)
    })
    loading.current = p
    return () => {
      live = false
    }
  }, [date, reloads])

  /**
   * Applies an action to the day. The screen updates at once from the copy in memory, then the
   * action runs again on the stored log inside a transaction, so a day a sync (or another tab)
   * changed meanwhile is built on, never overwritten with a stale copy.
   */
  const commit = useCallback(async (fn: (log: DayLog) => DayLog, dayType?: DayType) => {
    const mem = current.current
    if (!mem) return
    edits.current++
    const optimistic: DayLog = { ...fn(mem), touched: true }
    current.current = optimistic
    setState((s) => (s ? { log: optimistic, dayType: dayType ?? s.dayType } : s))
    const saved = await db.transaction('rw', db.dayLogs, async () => {
      const stored = (await db.dayLogs.get(mem.date)) ?? mem
      // Unchanged since the screen loaded it: keep the optimistic result, so new entry ids
      // (a meal swap) stay the same and the rows on screen don't remount.
      const unchanged =
        stored.dayType === mem.dayType &&
        JSON.stringify(stored.entries) === JSON.stringify(mem.entries) &&
        JSON.stringify(stored.session) === JSON.stringify(mem.session) &&
        JSON.stringify(stored.targets) === JSON.stringify(mem.targets)
      const base = unchanged ? optimistic : fn(stored)
      const next: DayLog = { ...base, touched: true, updatedAt: stamp(stored) }
      await db.dayLogs.put(next)
      return next
    })
    if (current.current?.date === saved.date) {
      current.current = saved
      setState((s) => (s && s.log.date === saved.date ? { log: saved, dayType: dayType ?? s.dayType } : s))
    }
  }, [])

  const apply = useCallback(
    async (fn: (log: DayLog) => DayLog, dayType?: DayType) => {
      // During the first load or a day rollover, wait for the day instead of dropping the action.
      for (let i = 0; i < 3 && (!current.current || current.current.date !== dateRef.current); i++) {
        await loading.current
      }
      await commit(fn, dayType)
    },
    [commit],
  )

  const actions = useMemo(
    () => ({
      toggle: (entryId: string) => apply((l) => toggleEntry(l, entryId)),
      addAdhoc: (food: Food, grams: number) => apply((l) => addAdhoc(l, food, grams)),
      addToEntry: (entryId: string, food: Food, grams: number) => apply((l) => addToEntry(l, entryId, food, grams)),
      setEntryGrams: (entryId: string, itemId: string, grams: number) =>
        apply((l) => setEntryGrams(l, entryId, itemId, grams)),
      setEntryAmounts: (entryId: string, grams: Map<string, number>) => apply((l) => setEntryAmounts(l, entryId, grams)),
      removeEntry: (entryId: string) => apply((l) => removeEntry(l, entryId)),
      replaceEntry: async (entryId: string, meal: Meal) => {
        const foods = await foodMap()
        await apply((l) => replaceEntry(l, entryId, meal, foods))
      },
      toggleExercise: (exerciseId: string) => apply((l) => toggleExercise(l, exerciseId)),
      /** Brings today's copy up to date with the edited session (done exercises are kept). */
      refreshSession: async () => {
        const id = current.current?.session?.sessionId
        const session = id ? await sessionsRepo.get(id) : undefined
        if (!session || session.deletedAt !== undefined) return
        await apply((l) => refreshSession(l, session))
      },
      /** Today's training: a session id makes it a training day with that session, null a rest day. */
      setTodaySession: async (sessionId: string | null) => {
        const { fn, dayType } = await sessionChange(sessionId)
        await apply(fn, dayType)
      },
      switchDayType: async (id: DayTypeId, swapMeals: boolean) => {
        const [dayType, meals, foods] = await Promise.all([dayTypesRepo.get(id), mealsRepo.all(), foodMap()])
        await apply((l) => switchDayType(l, dayType, swapMeals, meals, foods), dayType)
      },
    }),
    [apply],
  )

  const totals = useMemo(() => {
    if (!state) return null
    const t = dayTotals(state.log)
    return { ...t, ...remaining(state.dayType.targets, t.eaten) }
  }, [state])

  return { log: state?.log ?? null, dayType: state?.dayType ?? null, totals, actions }
}

export type TodayActions = ReturnType<typeof useToday>['actions']
