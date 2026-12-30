import { useId } from 'react'
import { formatInt } from '../../core/format'
import type { DaySummary } from '../../core/history'
import type { Nutrients } from '../../core/types'
import { StackedBar } from '../shared/MacroBars'
import { longDay, shortDay, trainingLine } from './dayText'

/** Each figure reads "164 of 160 g protein": the value over "of 160 g" over "protein". */
const FIGURES: { key: keyof Nutrients; unit: string; label: string }[] = [
  { key: 'kcal', unit: 'kcal', label: 'kcal' },
  { key: 'protein', unit: 'g', label: 'protein' },
  { key: 'carbs', unit: 'g', label: 'carbs' },
  { key: 'fat', unit: 'g', label: 'fat' },
]

/**
 * The selected day under the grid: X of Y for kcal, protein, carbs and fat (fibre is on the full
 * day), the stacked macro bar, and the session. Tapping it opens the full day.
 */
export function DayCard({ summary, onOpen }: { summary: DaySummary; onOpen: () => void }) {
  const detailId = useId()
  const right = trainingLine(summary)
  const { targets } = summary
  return (
    <div data-testid="day-card" className="mt-4">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${longDay(summary.date)}`}
        aria-describedby={detailId}
        className="block w-full rounded-2xl bg-raised px-4 py-3.5 text-left"
      >
        <span className="flex items-baseline justify-between gap-3">
          <b className="text-[15px] font-bold">{shortDay(summary.date)}</b>
          {right && <span className="truncate text-[12px] font-medium text-muted">{right}</span>}
        </span>
        <span id={detailId} className="block">
          {targets ? (
            <>
              <span className="mt-2.5 block">
                <StackedBar value={summary.eaten} targetKcal={targets.kcal} height={7} />
              </span>
              <span className="mt-2.5 grid grid-cols-4 gap-1 text-[11px] text-muted">
                {FIGURES.map((f) => (
                  <span key={f.key} className="block">
                    <b className="block text-[15px] font-bold text-text tabular-nums">{formatInt(summary.eaten[f.key])}</b>{' '}
                    <span className="block">
                      of <b className="font-bold text-secondary">{formatInt(targets[f.key])}</b>
                      {f.unit === 'kcal' ? '' : ' g'}
                    </span>{' '}
                    <span className="block">{f.label}</span>
                  </span>
                ))}
              </span>
            </>
          ) : (
            <span className="mt-1.5 block text-[13px] text-muted">Nothing logged</span>
          )}
        </span>
      </button>
    </div>
  )
}
