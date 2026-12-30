import { useState } from 'react'
import { Link } from 'react-router'
import { parseAmount } from '../../core/amount'
import { formatInt } from '../../core/format'
import { entryTotals, nutrientsFor, sumNutrients } from '../../core/nutrition'
import { mealTotals } from '../../core/meal'
import type { DayLog, DayType, DayTypeId, LogEntry, Meal, Nutrients } from '../../core/types'
import { db } from '../../db/db'
import { mealsRepo } from '../../db/meals'
import { DAY_TYPE_NAMES } from '../shared/dayTypeNames'
import { PlusIcon } from '../shared/icons'
import { MacroFigures, MacroStripe, StackedBar } from '../shared/MacroBars'
import { Button, ConfirmSheet, Sheet } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { SessionPickerSheet } from '../training/SessionPicker'
import { exerciseCount } from '../training/text'
import { useToday, type TodayActions } from './useToday'

const dateLine = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

function formatDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return dateLine.format(new Date(y, m - 1, d))
}

/** Rounds eaten and target first, so the hero always matches "X eaten of Y" exactly. */
function Hero({ eaten, target }: { eaten: number; target: number }) {
  const diff = Math.round(target) - Math.round(eaten)
  const isOver = diff < 0
  return (
    <div data-testid="hero" className="mt-2.5 text-[54px] leading-none font-extrabold tracking-[-0.04em] tabular-nums">
      <span className={isOver ? 'text-warn' : ''}>{formatInt(Math.abs(diff))}</span>{' '}
      <small className="ml-0.5 text-[17px] font-medium tracking-normal text-muted">{isOver ? 'kcal over' : 'kcal left'}</small>
    </div>
  )
}

function EntryRow({ entry, onToggle, onOpen }: { entry: LogEntry; onToggle: () => void; onOpen: () => void }) {
  const t = entryTotals(entry)
  const done = entry.planned ? entry.ticked : true
  return (
    <li className="grid min-h-12 grid-cols-[22px_1fr_auto] items-center gap-2.5 border-b border-divider">
      {entry.planned ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={entry.ticked}
          aria-label={entry.name}
          onClick={onToggle}
          className="-m-3 flex size-11 items-center justify-center"
        >
          <span
            className={`block size-5 rounded-full border-2 transition-colors ${
              entry.ticked ? 'border-accent bg-accent shadow-[inset_0_0_0_4px_var(--color-bg)]' : 'border-line'
            }`}
          />
        </button>
      ) : (
        <span className="flex size-5 items-center justify-center text-accent" title="Extra, counted as eaten">
          <PlusIcon size={16} strokeWidth={2.6} />
        </span>
      )}
      <button type="button" onClick={onOpen} aria-label={`Options for ${entry.name}`} className="min-w-0 py-2 text-left">
        <div className={`truncate text-[15px] font-semibold ${done ? 'text-muted' : ''}`}>{entry.name}</div>
        <MacroStripe value={t} />
      </button>
      <span className="text-[15px] font-bold tabular-nums">{formatInt(t.kcal)}</span>
    </li>
  )
}

function AmountsSheet({
  entry,
  kcalLeft,
  onSave,
  onClose,
}: {
  entry: LogEntry
  kcalLeft: number
  onSave: (grams: Map<string, number>) => void
  onClose: () => void
}) {
  const [values, setValues] = useState(() => new Map(entry.items.map((i) => [i.itemId, String(i.grams)])))
  const parsed = entry.items.map((i) => ({ item: i, grams: parseAmount(values.get(i.itemId) ?? '') }))
  const valid = parsed.every((p) => p.grams !== null)
  const total = sumNutrients(parsed.map((p) => nutrientsFor(p.item.per100, p.grams ?? 0)))
  const before = entryTotals(entry).kcal
  const counts = entry.ticked || !entry.planned
  const after = counts ? kcalLeft - (total.kcal - before) : kcalLeft

  return (
    <Sheet label="Change amounts" onClose={onClose}>
      <h2 className="text-[19px] font-bold">{entry.name}</h2>
      <p className="mt-0.5 text-[12px] text-muted">Only today changes. The saved meal stays as it is.</p>
      <ul className="mt-3">
        {parsed.map(({ item, grams }) => (
          <li key={item.itemId} className="flex min-h-14 items-center gap-3 border-b border-divider py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{item.foodName}</div>
              <div className="text-[12px] text-muted tabular-nums">{formatInt(nutrientsFor(item.per100, grams ?? 0).kcal)} kcal</div>
            </div>
            <div
              className={`flex min-h-11 w-24 items-center rounded-xl border bg-chip px-2.5 ${
                grams === null ? 'border-warn' : 'border-transparent focus-within:border-accent'
              }`}
            >
              <input
                aria-label={`${item.foodName} amount`}
                inputMode="decimal"
                value={values.get(item.itemId) ?? ''}
                onChange={(e) => setValues((v) => new Map(v).set(item.itemId, e.target.value))}
                className="w-full min-w-0 bg-transparent text-right tabular-nums outline-none"
              />
              <span className="ml-1 text-[13px] text-muted">g</span>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-baseline justify-between rounded-[14px] bg-bg px-3.5 py-3 text-[14px]">
        <span>
          {formatInt(total.kcal)} kcal{counts ? ', then' : ''}
        </span>
        {after >= 0 ? (
          <b className="text-[17px] tabular-nums">{formatInt(after)} left</b>
        ) : (
          <b className="text-[17px] text-warn tabular-nums">{formatInt(-after)} over</b>
        )}
      </div>
      <Button
        className="mt-3.5 w-full"
        disabled={!valid}
        onClick={() => onSave(new Map(parsed.map((p) => [p.item.itemId, p.grams!])))}
      >
        Save amounts
      </Button>
    </Sheet>
  )
}

function SwapSheet({ entry, onPick, onClose }: { entry: LogEntry; onPick: (m: Meal) => void; onClose: () => void }) {
  const { data } = useLoad(async () => {
    const [meals, foods] = await Promise.all([mealsRepo.all(), db.foods.toArray()])
    return { meals, foods: new Map(foods.map((f) => [f.id, f])) }
  }, [])
  const meals = (data?.meals ?? []).filter((m) => m.id !== entry.sourceMealId)
  return (
    <Sheet label="Swap for another meal" onClose={onClose}>
      <h2 className="text-[19px] font-bold">Swap {entry.name}</h2>
      <p className="mt-0.5 text-[12px] text-muted">Only today changes.</p>
      {data && meals.length === 0 && <p className="py-4 text-[14px] text-muted">No other saved meals.</p>}
      <ul className="mt-2">
        {meals.map((m) => {
          const t = mealTotals(m.items, data!.foods)
          return (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onPick(m)}
                className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-divider py-2 text-left"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold">{m.name}</div>
                  <MacroStripe value={t} />
                </div>
                <span className="text-[15px] font-bold tabular-nums">{formatInt(t.kcal)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}

type Open =
  | { kind: 'menu'; entry: LogEntry }
  | { kind: 'amounts'; entry: LogEntry }
  | { kind: 'swap'; entry: LogEntry }
  | { kind: 'remove'; entry: LogEntry }
  | { kind: 'daytype' }
  | { kind: 'session' }
  | { kind: 'replace'; sessionId: string | null }
  | null

function DayTypeSheet({ current, onSwitch, onClose }: { current: DayType; onSwitch: (id: DayTypeId, swap: boolean) => void; onClose: () => void }) {
  const other: DayTypeId = current.id === 'training' ? 'rest' : 'training'
  const otherWord = other === 'rest' ? 'rest-day' : 'training-day'
  return (
    <Sheet label="Switch day type" onClose={onClose}>
      <h2 className="text-[19px] font-bold">Make today a {DAY_TYPE_NAMES[other].toLowerCase()}?</h2>
      <p className="mt-1 text-[14px] text-secondary">
        Targets switch to the {otherWord} ones. Also switch to {otherWord} meals? Meals you've ticked or changed, and extras, stay.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        <Button onClick={() => onSwitch(other, true)}>Yes, use {otherWord} meals</Button>
        <Button variant="secondary" onClick={() => onSwitch(other, false)}>
          No, keep today's meals
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Sheet>
  )
}

function TrainingCard({
  log,
  dayType,
  onChangeSession,
}: {
  log: DayLog
  dayType: DayType
  onChangeSession: () => void
}) {
  const session = log.session
  const card = 'mt-3 flex items-center justify-between gap-3 rounded-2xl border border-border bg-raised px-4 py-3.5'
  const secondary = 'min-h-11 shrink-0 rounded-[11px] bg-chip px-3.5 text-[13px] font-bold'
  if (session) {
    const done = session.exercises.filter((e) => e.done).length
    const total = session.exercises.length
    return (
      <div className={card}>
        <button type="button" onClick={onChangeSession} className="min-w-0 text-left" aria-label={`${session.name}, change today's session`}>
          <b className="block truncate text-[17px]">{session.name}</b>
          <span className="block text-[12px] text-muted">{done > 0 ? `${done} of ${total} done` : exerciseCount(total)}</span>
        </button>
        <Link to="/today/training" className="flex min-h-11 shrink-0 items-center rounded-[11px] bg-accent px-4 text-[13px] font-bold text-white">
          {done > 0 ? 'Continue' : 'Start'}
        </Link>
      </div>
    )
  }
  if (dayType.id === 'rest') {
    return (
      <div className={card}>
        <div className="min-w-0">
          <b className="text-[17px]">Rest day</b>
          <span className="block text-[12px] text-muted">Recovery. Nothing to start today</span>
        </div>
        <button type="button" onClick={onChangeSession} className={secondary}>
          Change today's session
        </button>
      </div>
    )
  }
  return (
    <div className={card}>
      <div className="min-w-0">
        <b className="text-[17px]">No session planned</b>
        <span className="block text-[12px] text-muted">Set your week under Plan, or pick one for today</span>
      </div>
      <button type="button" onClick={onChangeSession} className={secondary}>
        Pick a session
      </button>
    </div>
  )
}

function EntryMenu({
  entry,
  onPick,
  onClose,
}: {
  entry: LogEntry
  onPick: (choice: 'amounts' | 'swap' | 'remove') => void
  onClose: () => void
}) {
  return (
    <Sheet label={`${entry.name} options`} onClose={onClose}>
      <h2 className="mb-3 text-[19px] font-bold">{entry.name}</h2>
      <div className="flex flex-col gap-2">
        <Button variant="secondary" onClick={() => onPick('amounts')}>
          Change amounts
        </Button>
        {entry.planned && (
          <Button variant="secondary" onClick={() => onPick('swap')}>
            Swap for another meal
          </Button>
        )}
        <Button variant="danger" onClick={() => onPick('remove')}>
          Remove from today
        </Button>
      </div>
    </Sheet>
  )
}

function TodayBody({
  log,
  date,
  dayType,
  entries,
  totals,
  actions,
}: {
  log: DayLog
  date: string
  dayType: DayType
  entries: LogEntry[]
  totals: { eaten: Nutrients; planned: Nutrients; left: Nutrients; over: Nutrients }
  actions: TodayActions
}) {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  const target = dayType.targets.kcal

  return (
    <>
      <div className="text-[13px] text-muted">
        {formatDate(date)} ·{' '}
        <button
          type="button"
          onClick={() => setOpen({ kind: 'daytype' })}
          aria-label={`${DAY_TYPE_NAMES[dayType.id]}, change`}
          className="-my-3 py-3 font-semibold text-secondary underline decoration-line decoration-dotted underline-offset-4"
        >
          {DAY_TYPE_NAMES[dayType.id].toLowerCase()}
        </button>
      </div>
      <Hero eaten={totals.eaten.kcal} target={target} />
      <p className="mt-1.5 text-[13px] text-secondary">
        {formatInt(totals.eaten.kcal)} eaten of {formatInt(target)}. Everything planned lands at {formatInt(totals.planned.kcal)}.
      </p>
      <div className="mt-4">
        <StackedBar value={totals.eaten} targetKcal={target} />
      </div>
      <div className="mt-2.5">
        <MacroFigures value={totals.eaten} targets={dayType.targets} />
      </div>

      <h2 className="mt-4 text-[13px] font-bold text-secondary">Meals</h2>
      {entries.length === 0 ? (
        <p className="py-3 text-[14px] text-muted">
          Nothing planned for a {DAY_TYPE_NAMES[dayType.id].toLowerCase()} yet.{' '}
          <Link to={`/plan/days/${dayType.id}`} className="font-semibold text-accent">
            Set default meals
          </Link>
        </p>
      ) : (
        <ul>
          {entries.map((e) => (
            <EntryRow key={e.id} entry={e} onToggle={() => void actions.toggle(e.id)} onOpen={() => setOpen({ kind: 'menu', entry: e })} />
          ))}
        </ul>
      )}
      <Link
        to="/scan"
        className="mt-3 flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-line font-semibold text-secondary"
      >
        <PlusIcon size={16} />
        Add food
      </Link>

      <TrainingCard log={log} dayType={dayType} onChangeSession={() => setOpen({ kind: 'session' })} />

      {open?.kind === 'menu' && (
        <EntryMenu
          entry={open.entry}
          onClose={close}
          onPick={(choice) => {
            setOpen({ kind: choice, entry: open.entry })
          }}
        />
      )}
      {open?.kind === 'amounts' && (
        <AmountsSheet
          entry={open.entry}
          kcalLeft={target - totals.eaten.kcal}
          onClose={close}
          onSave={(grams) => {
            void actions.setEntryAmounts(open.entry.id, grams)
            close()
          }}
        />
      )}
      {open?.kind === 'remove' && (
        <ConfirmSheet
          title={`Remove ${open.entry.name}?`}
          body="Only today changes."
          confirmLabel="Remove"
          onClose={close}
          onConfirm={() => {
            void actions.removeEntry(open.entry.id)
            close()
          }}
        />
      )}
      {open?.kind === 'swap' && (
        <SwapSheet
          entry={open.entry}
          onClose={close}
          onPick={(meal) => {
            void actions.replaceEntry(open.entry.id, meal)
            close()
          }}
        />
      )}
      {open?.kind === 'session' && (
        <SessionPickerSheet
          title="Today's session"
          current={log.session?.sessionId ?? null}
          onClose={close}
          onPick={(id) => {
            const now = log.session?.sessionId ?? null
            if (id === now) return close()
            // Moving between training and rest also swaps the meals nobody has ticked or changed.
            if (log.session?.exercises.some((e) => e.done)) setOpen({ kind: 'replace', sessionId: id })
            else {
              void actions.setTodaySession(id)
              close()
            }
          }}
        />
      )}
      {open?.kind === 'replace' && log.session && (
        <ConfirmSheet
          title={`Replace ${log.session.name}?`}
          body={(() => {
            const n = log.session.exercises.filter((e) => e.done).length
            return n === 1 ? '1 exercise is already done.' : `${n} exercises are already done.`
          })()}
          confirmLabel="Replace"
          onClose={close}
          onConfirm={() => {
            void actions.setTodaySession(open.sessionId)
            close()
          }}
        />
      )}
      {open?.kind === 'daytype' && (
        <DayTypeSheet
          current={dayType}
          onClose={close}
          onSwitch={(id, swap) => {
            void actions.switchDayType(id, swap)
            close()
          }}
        />
      )}
    </>
  )
}

/** Today, "Ledger" layout: calories left as the hero, one stacked macro bar, the meal checklist. */
export function TodayPage() {
  const { log, dayType, totals, actions } = useToday()
  return (
    <div className="px-5 pt-5 pb-4">
      <h1 className="sr-only">Today</h1>
      {log && dayType && totals && (
        <TodayBody log={log} date={log.date} dayType={dayType} entries={log.entries} totals={totals} actions={actions} />
      )}
    </div>
  )
}
