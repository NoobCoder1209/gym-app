import { useState, type CSSProperties } from 'react'
import { parseAmount } from '../../core/amount'
import { formatAmount, formatInt } from '../../core/format'
import { defaultGrams, MIN_PORTION_GRAMS } from '../../core/meal'
import { maxGramsThatFit, nutrientsFor, sumNutrients, ZERO } from '../../core/nutrition'
import type { Food, Nutrients } from '../../core/types'
import { foodName } from '../shared/foodText'
import { StackedBar } from '../shared/MacroBars'
import { Chip, Sheet } from '../shared/ui'

const MIN_GRAMS = MIN_PORTION_GRAMS

type UnitOption = { key: string; label: string; grams: number; base: boolean }

const roundUp = (n: number, step: number) => Math.ceil(n / step) * step
const qtyText = (n: number) => String(Math.round(n * 100) / 100)

/**
 * "A. Slider" portion sheet. The amount is entered in the selected unit (grams = qty × unit grams).
 * A green mark on the track shows the most that still fits today's calories, and the
 * "Left after this" box updates live before anything is added.
 */
export function PortionSheet({
  food,
  kcalLeftNow,
  eaten,
  targetKcal,
  lastGrams,
  source,
  onConfirm,
  onClose,
}: {
  food: Food
  kcalLeftNow: number
  /** Eaten so far today, for the day's stacked bar. */
  eaten?: Nutrients
  targetKcal?: number
  /** Last portion logged for this food, offered as a preset. */
  lastGrams?: number
  /** Where the food came from, e.g. "From your foods". */
  source?: string
  onConfirm: (grams: number) => void
  onClose: () => void
}) {
  const baseLabel = food.per === 'ml' ? 'ml' : 'g'
  const options: UnitOption[] = [
    { key: 'base', label: food.per === 'ml' ? 'ml' : 'grams', grams: 1, base: true },
    ...food.units.map((u, i) => ({ key: `u${i}`, label: u.label, grams: u.grams, base: false })),
  ]
  // A serving smaller than the 5 g minimum (e.g. a sweetener) starts in grams instead.
  const serving = options.find((o) => !o.base && o.label.toLowerCase() === 'serving' && o.grams >= MIN_GRAMS)
  const [unitKey, setUnitKey] = useState(serving?.key ?? 'base')
  const [qty, setQty] = useState(serving ? '1' : qtyText(defaultGrams(food)))
  const unit = options.find((o) => o.key === unitKey) ?? options[0]

  const parsedQty = parseAmount(qty)
  const grams = parsedQty === null ? null : Math.round(parsedQty * unit.grams * 10) / 10
  const valid = grams !== null && grams >= MIN_GRAMS
  const portion = valid ? nutrientsFor(food.per100, grams) : ZERO
  const after = kcalLeftNow - portion.kcal
  const fits = maxGramsThatFit(food.per100, kcalLeftNow)

  // Slider range in grams: twice the default portion, stretched so the fit mark is on the track.
  const base = 2 * defaultGrams(food)
  let maxGrams = Math.max(base, Number.isFinite(fits) ? Math.min(fits * 1.25, 3000) : 0, grams ?? 0)
  maxGrams = roundUp(maxGrams, 50)
  const step = unit.base ? 5 : 0.5
  const sliderMin = unit.base ? MIN_GRAMS : 0.5
  const sliderMax = Math.max(sliderMin + step, roundUp(maxGrams / unit.grams, step))
  const sliderValue = Math.min(sliderMax, Math.max(sliderMin, parsedQty ?? sliderMin))
  const pct = ((sliderValue - sliderMin) / (sliderMax - sliderMin)) * 100
  const fitQty = Number.isFinite(fits) ? fits / unit.grams : null
  const fitPct = fitQty === null ? null : ((fitQty - sliderMin) / (sliderMax - sliderMin)) * 100

  function pickUnit(o: UnitOption) {
    // Keep the same grams when switching units, rounded to the new unit's step.
    const g = grams ?? defaultGrams(food)
    setUnitKey(o.key)
    setQty(qtyText(o.base ? Math.max(MIN_GRAMS, Math.round(g)) : Math.max(0.5, Math.round((g / o.grams) * 2) / 2)))
  }

  function setGrams(g: number) {
    setUnitKey('base')
    setQty(qtyText(g))
  }

  const plural = parsedQty !== null && parsedQty !== 1 && !/s$/i.test(unit.label)
  const unitWord = unit.base ? baseLabel : `${unit.label}${plural ? 's' : ''}`

  return (
    <Sheet label={`Add ${foodName(food)}`} onClose={onClose}>
      <div className="flex items-baseline justify-between gap-3">
        <b className="min-w-0 truncate text-[19px]">{foodName(food)}</b>
        <span className="shrink-0 text-[12px] text-muted tabular-nums">
          {formatInt(food.per100.kcal)} kcal / 100 {baseLabel}
        </span>
      </div>
      {source && <div className="mt-0.5 text-[12px] text-muted">{source}</div>}

      <div className="no-scrollbar -mx-[18px] mt-3.5 flex gap-1.5 overflow-x-auto px-[18px] pb-0.5">
        {options.map((o) => (
          <Chip key={o.key} on={o.key === unitKey} onClick={() => pickUnit(o)}>
            {o.base ? o.label : `${o.label} ${formatInt(o.grams)} ${baseLabel}`}
          </Chip>
        ))}
        {lastGrams !== undefined && (
          <Chip onClick={() => setGrams(lastGrams)}>
            Last time {formatAmount(lastGrams)} {baseLabel}
          </Chip>
        )}
      </div>

      <div className="mt-3.5 flex items-baseline gap-1.5">
        <input
          aria-label="Amount"
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          onFocus={(e) => e.target.select()}
          className={`min-w-0 bg-transparent text-[46px] leading-none font-extrabold tracking-[-0.03em] tabular-nums outline-none ${
            valid ? '' : 'text-warn'
          }`}
          style={{ fontSize: 46, width: `${Math.max(1, qty.length) * 0.95}ch` }}
        />
        <span className="text-[16px] text-muted tabular-nums">
          {unitWord}
          {!unit.base && grams !== null && ` · ${formatAmount(grams)} ${baseLabel}`} · {formatInt(portion.kcal)} kcal
        </span>
      </div>

      <div className="relative mt-2.5">
        <input
          type="range"
          aria-label="Amount slider"
          min={sliderMin}
          max={sliderMax}
          step={step}
          value={sliderValue}
          onChange={(e) => setQty(qtyText(Number(e.target.value)))}
          className="range relative z-[1]"
          style={{ '--pct': `${pct}%` } as CSSProperties}
        />
        {fitPct !== null && fitPct >= 0 && fitPct <= 100 && (
          <i
            aria-hidden="true"
            className="pointer-events-none absolute top-1.5 z-0 h-[18px] w-0.5 bg-fibre"
            style={{ left: `calc(12px + (100% - 24px) * ${fitPct / 100} - 1px)` }}
          />
        )}
      </div>
      {!Number.isFinite(fits) ? (
        <p className="mt-1.5 flex min-h-11 items-center text-[12px] text-fibre">No limit</p>
      ) : fits >= MIN_GRAMS ? (
        <button
          type="button"
          onClick={() => setGrams(fits)}
          className="mt-1.5 flex min-h-11 items-center text-left text-[12px] text-fibre"
        >
          Up to {formatInt(fits)} {baseLabel} fits today
        </button>
      ) : (
        <p className="mt-1.5 flex min-h-11 items-center text-[12px] text-warn">Nothing more fits today</p>
      )}

      <div data-testid="left-after" className="mt-2 rounded-[14px] bg-bg px-3.5 py-3">
        <div className="flex items-baseline justify-between text-[14px]">
          <span>Left after this</span>
          {after >= 0 ? (
            <b className="text-[17px] tabular-nums">{formatInt(after)} kcal</b>
          ) : (
            <b className="text-[17px] text-warn tabular-nums">{formatInt(-after)} kcal over</b>
          )}
        </div>
        {eaten && (
          <div className="mt-2.5">
            <StackedBar value={sumNutrients([eaten, portion])} targetKcal={targetKcal} height={8} />
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={!valid}
        onClick={() => valid && onConfirm(grams)}
        className="mt-3.5 min-h-12 w-full rounded-[14px] bg-accent p-3.5 text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-40"
      >
        {valid ? `Add ${formatAmount(grams)} ${baseLabel} to today` : `Enter at least ${MIN_GRAMS} ${baseLabel}`}
      </button>
    </Sheet>
  )
}
