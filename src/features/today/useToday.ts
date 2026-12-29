import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localDate } from '../../core/date'
import {
  addAdhoc,
  addToEntry,
  buildDayLog,
  removeEntry,
  replaceEntry,
  setEntryGrams,
  switchDayType,
  toggleEntry,
} from '../../core/day'
import { dayTotals, remaining } from '../../core/nutrition'
import type { DayLog, DayType, DayTypeId, Food, Meal } from '../../core/types'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'

/** Default day type for a new day, until Plan 3 drives it from the weekly schedule. */
const DEFAULT_DAY_TYPE: DayTypeId = 'training'

async function foodMap(): Promise<Map<string, Food>> {
  return new Map((await db.foods.toArray()).map((f) => [f.id, f]))
}

async function loadDay(date: string): Promise<{ log: DayLog; dayType: DayType }> {
  const log = await dayLogsRepo.getOrCreate(date, async () => {
    const [dayType, meals, foods] = await Promise.all([dayTypesRepo.get(DEFAULT_DAY_TYPE), mealsRepo.all(), foodMap()])
    return buildDayLog(date, dayType, meals, foods)
  })
  return { log, dayType: await dayTypesRepo.get(log.dayType) }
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

  useEffect(() => {
    let live = true
    // Never apply edits to the previous day's log while the new one loads.
    if (current.current?.date !== date) current.current = null
    void loadDay(date).then((s) => {
      if (!live) return
      current.current = s.log
      setState(s)
    })
    return () => {
      live = false
    }
  }, [date])

  const commit = useCallback(async (next: DayLog, dayType?: DayType) => {
    current.current = next
    setState((s) => (s ? { log: next, dayType: dayType ?? s.dayType } : s))
    await dayLogsRepo.put(next)
  }, [])

  const apply = useCallback(
    async (fn: (log: DayLog) => DayLog) => {
      const log = current.current
      if (log) await commit(fn(log))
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
      removeEntry: (entryId: string) => apply((l) => removeEntry(l, entryId)),
      replaceEntry: async (entryId: string, meal: Meal) => {
        const foods = await foodMap()
        await apply((l) => replaceEntry(l, entryId, meal, foods))
      },
      switchDayType: async (id: DayTypeId, swapMeals: boolean) => {
        const [dayType, meals, foods] = await Promise.all([dayTypesRepo.get(id), mealsRepo.all(), foodMap()])
        const log = current.current
        if (log) await commit(switchDayType(log, dayType, swapMeals, meals, foods), dayType)
      },
    }),
    [apply, commit],
  )

  const totals = useMemo(() => {
    if (!state) return null
    const t = dayTotals(state.log)
    return { ...t, ...remaining(state.dayType.targets, t.eaten) }
  }, [state])

  return { log: state?.log ?? null, dayType: state?.dayType ?? null, totals, actions }
}

export type TodayActions = ReturnType<typeof useToday>['actions']
