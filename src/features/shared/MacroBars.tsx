import { formatInt } from '../../core/format'
import type { Nutrients } from '../../core/types'
import { MACROS } from './macros'

/**
 * One bar with all four macros side by side, sized by the kcal each provides. With `targetKcal`,
 * the rest of the bar is the kcal still left, so the bar fills up over the day.
 */
export function StackedBar({ value, targetKcal, height = 10 }: { value: Nutrients; targetKcal?: number; height?: number }) {
  const segments = MACROS.map((m) => ({ ...m, flex: Math.max(0, value[m.key] * m.kcalPerGram) }))
  const rest = targetKcal === undefined ? 0 : Math.max(0, targetKcal - value.kcal)
  const empty = segments.every((s) => s.flex === 0) && rest === 0
  return (
    <div className="flex gap-[3px]" style={{ height }} aria-hidden="true">
      {segments.map(
        (s) =>
          s.flex > 0 && (
            <i
              key={s.key}
              className="rounded-[3px] transition-[flex-grow] duration-200"
              style={{ flexGrow: s.flex, flexBasis: 0, background: s.color }}
            />
          ),
      )}
      {(rest > 0 || empty) && (
        <i className="rounded-[3px] bg-[#262a30] transition-[flex-grow] duration-200" style={{ flexGrow: rest || 1, flexBasis: 0 }} />
      )}
    </div>
  )
}

/** Thin stripe showing what a meal is made of. */
export function MacroStripe({ value, className = 'w-[110px]' }: { value: Nutrients; className?: string }) {
  const segments = MACROS.slice(0, 3).map((m) => ({ ...m, flex: Math.max(0, value[m.key] * m.kcalPerGram) }))
  if (segments.every((s) => s.flex === 0)) return null
  return (
    <div className={`mt-[5px] flex h-[3px] gap-0.5 ${className}`} aria-hidden="true">
      {segments.map(
        (s) => s.flex > 0 && <i key={s.key} className="rounded-sm" style={{ flexGrow: s.flex, flexBasis: 0, background: s.color }} />,
      )}
    </div>
  )
}

/** Four macro figures: "98 g" over "of 160 protein", or "98 g" over "protein" without targets. */
export function MacroFigures({ value, targets }: { value: Nutrients; targets?: Nutrients }) {
  return (
    <dl className="grid grid-cols-4 gap-1 text-[11px] text-muted">
      {MACROS.map((m) => (
        <div key={m.key}>
          <dt className="sr-only">{m.label}</dt>
          <dd>
            <b className="block text-[15px] font-bold text-text tabular-nums">{formatInt(value[m.key])} g</b>
            <span className="block">
              {targets ? `of ${formatInt(targets[m.key])} ` : ''}
              {m.label.toLowerCase()}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Stacked bar plus the four figures, reused by Today and the meal editor. */
export function MacroBars({ value, targets }: { value: Nutrients; targets?: Nutrients }) {
  return (
    <div>
      <StackedBar value={value} targetKcal={targets?.kcal} />
      <div className="mt-2.5">
        <MacroFigures value={value} targets={targets} />
      </div>
    </div>
  )
}
