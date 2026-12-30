import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { localDate } from '../../core/date'
import { BAND_WORDS, dayLabel, daySummary, monthBounds, monthGrid, type Band, type DaySummary } from '../../core/history'
import { WEEKDAYS_SHORT } from '../../core/training'
import type { DayLog, DayTypeId, Nutrients } from '../../core/types'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { onRemoteChanges } from '../../sync/events'
import { ChevronLeft, ChevronRight } from '../shared/icons'
import { PageHeader } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { DayCard } from './DayCard'
import { isRealDate } from './dayText'

const MONTH = /^(\d{4})-(\d{2})$/
const pad = (n: number) => String(n).padStart(2, '0')

/** The local date, re-read when the app comes back into view (it may be a new day). */
function useLocalDate(): string {
  const [today, setToday] = useState(() => localDate())
  useEffect(() => {
    const check = () => document.visibilityState !== 'hidden' && setToday(localDate())
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  return today
}

/** `YYYY-MM` from the URL, if it is a real month that isn't after the current one. */
function validMonth(m: string | null, current: string): string | null {
  const match = m ? MONTH.exec(m) : null
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return null
  return m! <= current ? m : null
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const i = y * 12 + (m - 1) + by
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`
}

const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const formatMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return monthTitle.format(new Date(Date.UTC(y, m - 1, 1)))
}

const FILL: Record<Band, string> = {
  on: 'bg-band-on text-text',
  under: 'bg-band-under text-text',
  over: 'bg-band-over text-text',
  none: 'bg-band-none text-band-none-text',
  future: 'text-line',
}

const LEGEND: { band: Exclude<Band, 'future'>; fill: string }[] = [
  { band: 'on', fill: 'bg-band-on' },
  { band: 'under', fill: 'bg-band-under' },
  { band: 'over', fill: 'bg-band-over' },
  { band: 'none', fill: 'bg-band-none border border-line' },
]

function DayCell({ s, selected, onTap }: { s: DaySummary; selected: boolean; onTap: () => void }) {
  const future = s.band === 'future'
  return (
    <button
      type="button"
      onClick={onTap}
      disabled={future}
      aria-label={dayLabel(s)}
      aria-pressed={future ? undefined : selected}
      aria-current={s.isToday ? 'date' : undefined}
      data-band={s.band}
      className={`relative flex aspect-square min-h-11 min-w-11 flex-col items-center justify-center rounded-[10px] text-[13px] font-bold tabular-nums ${FILL[s.band]} ${
        selected ? 'outline-2 outline-accent' : ''
      } ${s.isToday ? 'underline decoration-2 underline-offset-4' : ''}`}
    >
      {Number(s.date.slice(8))}
      {s.trained && <span data-testid="trained" className="absolute bottom-1 size-1 rounded-full bg-accent" />}
    </button>
  )
}

type MonthData = { month: string; logs: Map<string, DayLog>; fallback: Record<DayTypeId, Nutrients> }

/**
 * Calendar, month grid (cal-a): each day coloured by how close it got to its kcal target, a dot on
 * training days, and the selected day's card. The month and the selected day live in the URL
 * (`?m=YYYY-MM&d=YYYY-MM-DD`), so coming back from a day returns to the same place.
 */
export function CalendarPage() {
  const today = useLocalDate()
  const current = today.slice(0, 7)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const asked = params.get('m')
  const month = validMonth(asked, current) ?? current

  const asksDay = params.get('d')
  // A day that can never be selected (not a date, or after today) is dropped. A day of another
  // month stays: going back to its month selects it again.
  const badDay = asksDay !== null && !(isRealDate(asksDay) && asksDay <= today)

  useEffect(() => {
    if ((asked !== null && asked !== month) || badDay) {
      setParams(
        (p) => {
          if (asked !== null) p.set('m', month)
          if (badDay) p.delete('d')
          return p
        },
        { replace: true },
      )
    }
  }, [asked, month, badDay, setParams])

  const { data, reload } = useLoad<MonthData>(async () => {
    const [y, m] = month.split('-').map(Number)
    const [from, to] = monthBounds(y, m)
    const [logs, training, rest] = await Promise.all([dayLogsRepo.range(from, to), dayTypesRepo.get('training'), dayTypesRepo.get('rest')])
    return { month, logs: new Map(logs.map((l) => [l.date, l])), fallback: { training: training.targets, rest: rest.targets } }
  }, [month])

  // A sync wrote a day of this month, or a day type (targets): load the month again.
  useEffect(
    () =>
      onRemoteChanges((keys) => {
        if (keys.some((k) => k.startsWith('dayType:') || k.startsWith(`dayLog:${month}-`))) reload()
      }),
    [month, reload],
  )

  const selected =
    asksDay && !badDay && asksDay.startsWith(`${month}-`)
      ? asksDay
      : today.startsWith(`${month}-`)
        ? today
        : null

  const shown = data?.month === month ? data : undefined
  const summary = (date: string) => daySummary(shown?.logs.get(date), shown!.fallback, date, today)
  const [y, m] = month.split('-').map(Number)

  const open = (date: string) => navigate(date === today ? '/' : `/calendar/${date}`)
  const tap = (date: string) => {
    if (date === selected) return open(date)
    setParams({ m: month, d: date }, { replace: true })
  }
  const atCurrent = month >= current
  const go = (by: number) => {
    // › on the current month is aria-disabled, not disabled, so focus stays on it: do nothing.
    if (by > 0 && atCurrent) return
    setParams(
      (p) => {
        p.set('m', shiftMonth(month, by))
        return p
      },
      { replace: true },
    )
  }

  return (
    <div className="pb-4">
      <PageHeader title="Calendar" />
      <div className="px-5">
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous month"
            className="-ml-3 flex size-11 items-center justify-center text-accent"
          >
            <ChevronLeft size={22} />
          </button>
          <h2 aria-live="polite" className="text-[16px] font-bold">
            {formatMonth(month)}
          </h2>
          <button
            type="button"
            onClick={() => go(1)}
            aria-disabled={atCurrent || undefined}
            aria-label="Next month"
            className="-mr-3 flex size-11 items-center justify-center text-accent aria-disabled:text-line"
          >
            <ChevronRight size={22} />
          </button>
        </div>

        <div aria-hidden="true" className="mt-1 grid grid-cols-7 gap-1 text-center text-[11px] text-muted">
          {WEEKDAYS_SHORT.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        {/* While a month loads its cells are blank placeholders, so the grid keeps its shape. */}
        <div role="group" aria-label={formatMonth(month)} className="mt-1.5 grid grid-cols-7 gap-1">
          {monthGrid(y, m).map((date, i) =>
            date === null ? (
              <span key={`blank-${i}`} aria-hidden="true" />
            ) : shown ? (
              <DayCell key={date} s={summary(date)} selected={date === selected} onTap={() => tap(date)} />
            ) : (
              <span
                key={date}
                data-testid="loading-cell"
                aria-hidden="true"
                className="aspect-square min-h-11 min-w-11 rounded-[10px] bg-band-none"
              />
            ),
          )}
        </div>

        <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
          {LEGEND.map((l) => (
            <li key={l.band} className="flex items-center gap-1">
              <i aria-hidden="true" className={`inline-block size-2.5 rounded-[3px] ${l.fill}`} />
              {BAND_WORDS[l.band]}
            </li>
          ))}
          <li className="flex items-center gap-1">
            <i aria-hidden="true" className="inline-block size-1.5 rounded-full bg-accent" />
            trained
          </li>
        </ul>

        {shown && selected && <DayCard summary={summary(selected)} onOpen={() => open(selected)} />}
      </div>
    </div>
  )
}
