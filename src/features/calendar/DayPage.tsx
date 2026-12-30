import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router'
import { localDate } from '../../core/date'
import { formatInt } from '../../core/format'
import { daySummary } from '../../core/history'
import type { DayLog } from '../../core/types'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { onRemoteChanges } from '../../sync/events'
import { DAY_TYPE_NAMES } from '../shared/dayTypeNames'
import { StaticEntryRow } from '../shared/DayParts'
import { MacroFigures, StackedBar } from '../shared/MacroBars'
import { PageHeader } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { isRealDate, longDay } from './dayText'

function Message({ title, text, back }: { title: string; text: string; back: string }) {
  return (
    <div className="pb-4">
      <PageHeader title={title} back={{ to: back, label: 'Calendar' }} />
      <p className="px-5 pt-3 text-[15px] text-secondary">{text}</p>
    </div>
  )
}

/** What the day's training was: the session and the exercises done, or rest. */
function TrainingSummary({ log }: { log: DayLog }) {
  const s = log.session
  const card = 'mt-5 rounded-2xl border border-border bg-raised px-4 py-3.5'
  if (!s) {
    return (
      <div data-testid="training" className={card}>
        <b className="text-[17px]">{log.dayType === 'rest' ? 'Rest day' : 'No session'}</b>
      </div>
    )
  }
  const done = s.exercises.filter((e) => e.done).length
  return (
    <div data-testid="training" className={card}>
      <div className="flex items-baseline justify-between gap-3">
        <b className="truncate text-[17px]">{s.name}</b>
        <span className="shrink-0 text-[12px] text-muted">
          {done} of {s.exercises.length} done
        </span>
      </div>
      <ul className="mt-2" aria-label="Exercises">
        {s.exercises.map((e) => (
          <li key={e.id} className="flex items-center gap-2.5 border-b border-divider py-2 text-[14px] last:border-b-0">
            <span
              aria-hidden="true"
              className={`block size-4 shrink-0 rounded-full border-2 ${e.done ? 'border-accent bg-accent' : 'border-line'}`}
            />
            <span className={`min-w-0 flex-1 truncate ${e.done ? '' : 'text-muted'}`}>{e.name}</span>
            <span className="sr-only">{e.done ? 'done' : 'not done'}</span>
            <span className="shrink-0 text-[12px] text-muted tabular-nums">
              {e.sets} × {e.reps}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * A past day, read-only, in the Ledger layout: eaten of target, the stacked bar, the macro
 * figures with fibre, the meals as they were ticked, and the training done. Today opens the Today
 * tab; Back returns to the same month with this day selected.
 */
export function DayPage() {
  const { date = '' } = useParams()
  const today = localDate()
  const real = isRealDate(date)
  const past = real && date < today

  const { data, reload } = useLoad(async () => {
    if (!past) return null
    const [log, training, rest] = await Promise.all([dayLogsRepo.get(date), dayTypesRepo.get('training'), dayTypesRepo.get('rest')])
    return { date, log, fallback: { training: training.targets, rest: rest.targets } }
  }, [date, past])

  useEffect(
    () =>
      onRemoteChanges((keys) => {
        if (keys.some((k) => k === `dayLog:${date}` || k.startsWith('dayType:'))) reload()
      }),
    [date, reload],
  )

  if (date === today) return <Navigate to="/" replace />
  if (!real) return <Message title="Not a day" text="That day doesn't exist." back="/calendar" />
  const back = `/calendar?m=${date.slice(0, 7)}&d=${date}`
  const title = longDay(date)
  if (!past) return <Message title={title} text="That day hasn't happened yet." back={back} />
  if (!data || data.date !== date) return null

  const log = data.log && data.log.deletedAt === undefined ? data.log : undefined
  if (!log) return <Message title={title} text="Nothing logged on this day." back={back} />
  const s = daySummary(log, data.fallback, date, today)
  const targets = s.targets!

  return (
    <div className="pb-4">
      <PageHeader title={title} back={{ to: back, label: 'Calendar' }} />
      <div className="px-5">
        <div className="text-[13px] text-muted">{DAY_TYPE_NAMES[log.dayType]}</div>
        <div data-testid="hero" className="mt-2.5 text-[54px] leading-none font-extrabold tracking-[-0.04em] tabular-nums">
          {formatInt(s.eaten.kcal)}{' '}
          <small className="ml-0.5 text-[17px] font-medium tracking-normal text-muted">of {formatInt(targets.kcal)} kcal</small>
        </div>
        <div className="mt-4">
          <StackedBar value={s.eaten} targetKcal={targets.kcal} />
        </div>
        <div className="mt-2.5">
          <MacroFigures value={s.eaten} targets={targets} />
        </div>

        <h2 id="day-meals" className="mt-4 text-[13px] font-bold text-secondary">
          Meals
        </h2>
        {log.entries.length === 0 ? (
          <p className="py-3 text-[14px] text-muted">No meals on this day.</p>
        ) : (
          <ul aria-labelledby="day-meals">
            {log.entries.map((e) => (
              <StaticEntryRow key={e.id} entry={e} />
            ))}
          </ul>
        )}

        <TrainingSummary log={log} />
      </div>
    </div>
  )
}
