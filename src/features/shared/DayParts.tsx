import { formatInt } from '../../core/format'
import { entryTotals } from '../../core/nutrition'
import type { LogEntry } from '../../core/types'
import { PlusIcon } from './icons'
import { MacroStripe } from './MacroBars'

/** The round tick of a planned meal: filled when ticked. Purely visual. */
export function TickMark({ ticked }: { ticked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`block size-5 rounded-full border-2 transition-colors ${
        ticked ? 'border-accent bg-accent shadow-[inset_0_0_0_4px_var(--color-bg)]' : 'border-line'
      }`}
    />
  )
}

/** The "+" of an extra, eaten outside the plan (always counted). Purely visual. */
export function ExtraMark() {
  return (
    <span aria-hidden="true" className="flex size-5 items-center justify-center text-accent">
      <PlusIcon size={16} strokeWidth={2.6} />
    </span>
  )
}

/** A meal row as it was on that day, nothing to tap: tick (or "+"), name, macro stripe, kcal. */
export function StaticEntryRow({ entry }: { entry: LogEntry }) {
  const t = entryTotals(entry)
  const done = entry.planned ? entry.ticked : true
  return (
    <li className="grid min-h-12 grid-cols-[22px_1fr_auto] items-center gap-2.5 border-b border-divider">
      {entry.planned ? <TickMark ticked={entry.ticked} /> : <ExtraMark />}
      <div className="min-w-0 py-2">
        <div className={`truncate text-[15px] font-semibold ${done ? 'text-muted' : ''}`}>
          {entry.name}
          {' '}
          <span className="sr-only">{entry.planned ? (entry.ticked ? 'eaten' : 'not eaten') : 'extra'}</span>
        </div>
        <MacroStripe value={t} />
      </div>
      <span className="text-[15px] font-bold tabular-nums">{formatInt(t.kcal)}</span>
    </li>
  )
}
