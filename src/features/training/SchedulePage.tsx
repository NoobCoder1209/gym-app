import { useEffect, useRef, useState } from 'react'
import { localDate } from '../../core/date'
import { setTodaySession } from '../../core/day'
import { formatInt } from '../../core/format'
import { WEEKDAYS, WEEKDAYS_SHORT, weekdayIndex } from '../../core/training'
import type { DayType, TrainingSession, WeekSchedule } from '../../core/types'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'
import { scheduleRepo } from '../../db/schedule'
import { stamp } from '../../db/stamp'
import { onRemoteChanges } from '../../sync/events'
import { Button, PageHeader, Sheet } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { SessionOptions } from './SessionPicker'
import { exerciseCount } from './text'
import { useDragSwap } from './useDragSwap'

type Slot = { session: TrainingSession | null; deleted: boolean }

function slotOf(id: string | null, sessions: Map<string, TrainingSession>): Slot {
  if (!id) return { session: null, deleted: false }
  const s = sessions.get(id)
  return s && s.deletedAt === undefined ? { session: s, deleted: false } : { session: null, deleted: true }
}

const slotName = (slot: Slot) => slot.session?.name ?? (slot.deleted ? 'Rest (session deleted)' : 'Rest')

/** Writes a schedule change into a day the owner already started (they asked to). */
async function applyToToday(date: string, sessionId: string | null): Promise<void> {
  const session = sessionId ? ((await db.sessions.get(sessionId)) ?? null) : null
  const live = session && session.deletedAt === undefined ? session : null
  const [dayType, meals, foods] = await Promise.all([
    dayTypesRepo.get(live ? 'training' : 'rest'),
    mealsRepo.all(),
    db.foods.toArray().then((fs) => new Map(fs.map((f) => [f.id, f]))),
  ])
  await db.transaction('rw', db.dayLogs, async () => {
    const stored = await db.dayLogs.get(date)
    if (!stored) return
    const next = setTodaySession(stored, live, dayType, meals, foods, stored.dayType !== dayType.id)
    await db.dayLogs.put({ ...next, touched: true, updatedAt: stamp(stored) })
  })
}

/** Plan › Weekly schedule ("week-a"): Monday to Sunday, hold and drag to swap, tap to change. */
export function SchedulePage() {
  const today = localDate()
  const todayIndex = weekdayIndex(today)
  const [reloads, setReloads] = useState(0)
  const { data } = useLoad(async () => {
    const [week, sessions, training, rest] = await Promise.all([
      scheduleRepo.get(),
      db.sessions.toArray(),
      dayTypesRepo.get('training'),
      dayTypesRepo.get('rest'),
    ])
    const live = sessions.filter((s) => s.deletedAt === undefined).sort((a, b) => a.name.localeCompare(b.name))
    return { week, all: new Map(sessions.map((s) => [s.id, s])), live, training, rest }
  }, [reloads])
  useEffect(
    () =>
      onRemoteChanges((keys) => {
        if (keys.some((k) => k === 'schedule:week' || k.startsWith('session:') || k.startsWith('dayType:'))) {
          setReloads((n) => n + 1)
        }
      }),
    [],
  )

  const [editing, setEditing] = useState<number | null>(null)
  const [announce, setAnnounce] = useState('')
  const [todayToast, setTodayToast] = useState<{ sessionId: string | null; name: string } | null>(null)
  const rowEls = useRef<(HTMLButtonElement | null)[]>([])
  const returnFocus = useRef<number | null>(null)

  useEffect(() => {
    if (editing === null && returnFocus.current !== null) {
      rowEls.current[returnFocus.current]?.focus()
      returnFocus.current = null
    }
  }, [editing, data])

  async function afterChange(week: WeekSchedule, changed: number[], message: string) {
    setAnnounce(message)
    setReloads((n) => n + 1)
    // The schedule never rewrites a day already started; offer to, when today changed.
    if (!changed.includes(todayIndex) || !data) return
    const log = await dayLogsRepo.get(today)
    const slot = slotOf(week.days[todayIndex], data.all)
    if (log?.touched && (log.session?.sessionId ?? null) !== (slot.session?.id ?? null)) {
      setTodayToast({ sessionId: slot.session?.id ?? null, name: slotName(slot) })
    }
  }

  async function swap(a: number, b: number) {
    if (!data) return
    const week = await scheduleRepo.swap(a, b)
    const name = (i: number) => slotName(slotOf(week.days[i], data.all))
    await afterChange(week, [a, b], `${WEEKDAYS[a]} is now ${name(a)}, ${WEEKDAYS[b]} is now ${name(b)}`)
  }

  async function setDay(i: number, sessionId: string | null) {
    if (!data) return
    const week = await scheduleRepo.setDay(i, sessionId)
    await afterChange(week, [i], `${WEEKDAYS[i]} is now ${slotName(slotOf(sessionId, data.all))}`)
  }

  const drag = useDragSwap(7, (a, b) => void swap(a, b))

  if (!data) return <PageHeader title="Weekly schedule" back={{ to: '/plan', label: 'Plan' }} />

  const slots = data.week.days.map((id) => slotOf(id, data.all))
  const close = () => setEditing(null)

  return (
    <>
      <PageHeader title="Weekly schedule" back={{ to: '/plan', label: 'Plan' }} />
      <div className="px-5 pb-6">
        <p className="text-[13px] text-muted">Hold and drag to swap days, or tap a day to change it</p>
        <ul className="mt-2.5">
          {slots.map((slot, i) => {
            const { row, handle } = drag.bind(i)
            const isToday = i === todayIndex
            const dayType: DayType = slot.session ? data.training : data.rest
            const label = [WEEKDAYS[i], isToday ? 'today' : null, slotName(slot), slot.session ? exerciseCount(slot.session.exercises.length) : null]
              .filter(Boolean)
              .join(', ')
            return (
              <li key={i}>
                <button
                  type="button"
                  {...row}
                  ref={(el) => {
                    row.ref(el)
                    rowEls.current[i] = el
                  }}
                  aria-label={label}
                  onClick={() => {
                    returnFocus.current = i
                    setEditing(i)
                  }}
                  className="schedule-row flex min-h-14 w-full touch-pan-y items-center gap-3 border-b border-divider py-2.5 text-left select-none data-[dragging]:relative data-[dragging]:z-10 data-[dragging]:rounded-xl data-[dragging]:bg-raised data-[dragging]:shadow-[0_10px_30px_rgba(0,0,0,.45)] data-[over]:rounded-xl data-[over]:bg-[#1d2a40]/60 motion-safe:transition-transform motion-safe:data-[dragging]:scale-[1.02]"
                >
                  <span className={`w-[42px] shrink-0 text-[13px] font-bold ${isToday ? 'text-accent' : 'text-secondary'}`}>
                    {WEEKDAYS_SHORT[i]}
                    {isToday && <span className="block text-[10px] font-bold text-accent">today</span>}
                  </span>
                  <span
                    {...handle}
                    className={`schedule-chip touch-pan-y rounded-[10px] px-[11px] py-1.5 text-[13px] font-bold select-none ${
                      slot.session
                        ? isToday
                          ? 'bg-[#1d2a40] text-[#8fb3ec]'
                          : 'bg-chip'
                        : 'border-[1.5px] border-dashed border-line text-secondary'
                    }`}
                  >
                    {slotName(slot)}
                  </span>
                  <span className="ml-auto shrink-0 text-right text-[12px] text-muted tabular-nums">
                    {formatInt(dayType.targets.kcal)} kcal
                    {slot.session && <span className="block">{exerciseCount(slot.session.exercises.length)}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        {todayToast && (
          <div role="alert" className="mt-4 rounded-xl border border-border bg-raised px-3.5 py-3">
            <p className="text-[14px]">Today's log already started, so it keeps its session.</p>
            <div className="mt-2 flex gap-2">
              <Button
                className="flex-1"
                onClick={async () => {
                  await applyToToday(today, todayToast.sessionId)
                  setAnnounce(`Today is now ${todayToast.name}`)
                  setTodayToast(null)
                }}
              >
                Apply to today
              </Button>
              <Button variant="ghost" className="flex-1" onClick={() => setTodayToast(null)}>
                Keep today
              </Button>
            </div>
          </div>
        )}
        <p role="status" aria-live="polite" className="sr-only">
          {announce}
        </p>
      </div>

      {editing !== null && (
        <Sheet label={WEEKDAYS[editing]} onClose={close}>
          <h2 className="text-[19px] font-bold">{WEEKDAYS[editing]}</h2>
          <h3 className="mt-3 text-[13px] font-bold text-secondary">Pick a session</h3>
          <SessionOptions
            sessions={data.live}
            current={slots[editing].session?.id ?? null}
            onPick={(id) => {
              const i = editing
              close()
              void setDay(i, id)
            }}
          />
          <h3 className="mt-4 text-[13px] font-bold text-secondary">Swap with…</h3>
          <ul>
            {slots.map((slot, j) =>
              j === editing ? null : (
                <li key={j}>
                  <button
                    type="button"
                    aria-label={`Swap with ${WEEKDAYS[j]}, ${slotName(slot)}`}
                    onClick={() => {
                      const i = editing
                      close()
                      void swap(i, j)
                    }}
                    className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-divider py-2.5 text-left"
                  >
                    <span className="font-semibold">{WEEKDAYS[j]}</span>
                    <span className="text-[13px] text-muted">{slotName(slot)}</span>
                  </button>
                </li>
              ),
            )}
          </ul>
        </Sheet>
      )}
    </>
  )
}
