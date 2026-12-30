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
  switchDayType,
  toggleEntry,
} from '../../core/day'
import { dayTotals, remaining } from '../../core/nutrition'
import type { DayLog, DayType, DayTypeId, Food, Meal } from '../../core/types'
import { db } from '../../db/db'
import { stamp } from '../../db/stamp'
import { onRemoteChanges } from '../../sync/events'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'

/** Default day type for a new day, until Plan 3 drives it from the weekly schedule. */
const DEFAULT_DAY_TYPE: DayTypeId = 'training'

async function foodMap(): Promise<Map<string, Food>> {
  return new Map((await db.foods.toArray()).map((f) => [f.id, f]))
}

async function build(date: string, dayType: DayType): Promise<DayLog> {
  const [meals, foods] = await Promise.all([mealsRepo.all(), foodMap()])
  return buildDayLog(date, dayType, meals, foods)
}

async function loadDay(date: string): Promise<{ log: DayLog; dayType: DayType }> {
  let log = await dayLogsRepo.getOrCreate(date, async () => build(date, await dayTypesRepo.get(DEFAULT_DAY_TYPE)))
  const dayType = await dayTypesRepo.get(log.dayType)
  // First run: the day was created before any default meals existed. Fill it in now.
  if (!log.touched && log.entries.length === 0 && dayType.mealIds.length > 0) {
    const rebuilt = await build(date, dayType)
    if (rebuilt.entries.length > 0) {
      // Still untouched: a server copy of this day (another device) must win over it.
      const next = { ...rebuilt, updatedAt: 0 }
      if (await dayLogsRepo.putUntouched(next, log)) log = next
      else log = (await dayLogsRepo.get(date)) ?? log
    }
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

  // Reload when a sync writes today's log, a day type or a meal (Today shows all of them).
  const [reloads, setReloads] = useState(0)
  useEffect(
    () =>
      onRemoteChanges((keys) => {
        if (keys.some((k) => k === `dayLog:${dateRef.current}` || k.startsWith('dayType:') || k.startsWith('meal:'))) {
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
        stored.dayType === mem.dayType && JSON.stringify(stored.entries) === JSON.stringify(mem.entries)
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
