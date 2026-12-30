import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { formatInt } from '../../core/format'
import { lookupBarcode, type FoodDraft } from '../../core/off'
import { hasCyrillic } from '../../core/translate'
import { translateName } from '../../translate/translate'
import { entryTotals } from '../../core/nutrition'
import type { Food } from '../../core/types'
import { dayLogsRepo } from '../../db/dayLogs'
import { foodsRepo } from '../../db/foods'
import { FoodForm, type FoodFormInitial } from '../foods/FoodForm'
import { FoodRows, SearchBox } from '../foods/FoodList'
import { ChevronLeft, CloseIcon, PlusIcon, ScanIcon } from '../shared/icons'
import { Sheet } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { PortionSheet } from '../today/PortionSheet'
import { useToday } from '../today/useToday'
import type { ScannerError } from './BarcodeScanner'

// The label reader (capture, preprocessing, parser, OCR glue) loads only when it's used.
const LabelFlow = lazy(() => import('./LabelFlow').then((m) => ({ default: m.LabelFlow })))

// The decoder is large; load it only when the camera opens.
const BarcodeScanner = lazy(() => import('./BarcodeScanner').then((m) => ({ default: m.BarcodeScanner })))

const SOURCE_LIBRARY = 'From your foods'
const SOURCE_OFF = 'From the barcode, saved to your foods'
const SOURCE_SAVED = 'Saved to your foods'
const SOURCE_LABEL = 'Read from the label, saved to your foods'

type Step =
  | { kind: 'home' }
  | { kind: 'camera'; error?: ScannerError }
  | { kind: 'looking'; code: string }
  | { kind: 'form'; initial?: FoodFormInitial; notice?: string }
  | { kind: 'label'; initial?: FoodFormInitial }
  | { kind: 'portion'; food: Food; source: string; lastGrams?: number }
  | { kind: 'target'; food: Food; grams: number }

function AltButtons({ onManual, onLabel }: { onManual: () => void; onLabel: () => void }) {
  return (
    <div className="mt-3 flex gap-2">
      <button type="button" onClick={onLabel} className="min-h-11 flex-1 rounded-xl bg-chip text-[13px] font-semibold">
        Photo of label
      </button>
      <button type="button" onClick={onManual} className="min-h-11 flex-1 rounded-xl bg-chip text-[13px] font-semibold">
        Enter manually
      </button>
    </div>
  )
}

function CameraOverlay({
  error,
  onDetected,
  onError,
  onManual,
  onClose,
}: {
  error?: ScannerError
  onDetected: (code: string) => void
  onError: (e: ScannerError) => void
  onManual: () => void
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black text-text" role="dialog" aria-modal="true" aria-label="Scan a barcode">
      {!error && (
        <Suspense fallback={<p className="absolute inset-x-0 top-1/3 text-center text-[13px] text-muted">Starting the camera</p>}>
          <BarcodeScanner onDetected={onDetected} onError={onError} />
        </Suspense>
      )}
      {!error && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-[32%] h-[110px] rounded-[18px] shadow-[0_0_0_999px_rgba(0,0,0,.45)]">
          <div className="absolute inset-0 rounded-[18px] border-[3px] border-white" />
          <div className="absolute inset-x-3 top-1/2 h-0.5 bg-accent shadow-[0_0_12px_var(--color-accent)]" />
        </div>
      )}
      <div
        className="absolute inset-x-0 top-0 flex justify-between px-[18px]"
        style={{ paddingTop: 'calc(18px + env(safe-area-inset-top))' }}
      >
        <button
          type="button"
          aria-label="Close camera"
          onClick={onClose}
          className="flex size-11 items-center justify-center rounded-full bg-sheet/80"
        >
          <CloseIcon size={18} />
        </button>
      </div>
      <div className="absolute inset-x-0 top-[calc(32%+130px)] px-8 text-center text-[13px]">
        {error === 'denied'
          ? 'The camera is blocked. Allow camera access for this app in Settings, or enter the food by hand.'
          : error === 'unavailable'
            ? 'The camera could not start. Enter the food by hand instead.'
            : 'Hold the barcode inside the frame'}
      </div>
      <div
        className="absolute inset-x-0 bottom-0 px-[18px]"
        style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={onManual}
          className="min-h-12 w-full rounded-[14px] bg-sheet/90 text-[15px] font-bold"
        >
          Enter manually
        </button>
      </div>
    </div>
  )
}

/** Scan tab, "Search first" layout: search the library, scan a barcode, or enter a food by hand. */
export function ScanPage() {
  const navigate = useNavigate()
  const { log, dayType, totals, actions } = useToday()
  const [step, setStep] = useState<Step>({ kind: 'home' })
  const [q, setQ] = useState('')
  const { data } = useLoad(async () => {
    const [foods, eaten] = await Promise.all([foodsRepo.search(q), dayLogsRepo.lastEatenDates()])
    return { foods, eaten }
  }, [q])
  const results = data?.foods
  const recent = q.trim()
    ? [...(results ?? [])].sort((a, b) => a.name.localeCompare(b.name))
    : [...(results ?? [])]
        .sort((a, b) => {
          // Last eaten first, then the most recently saved.
          const da = data?.eaten.get(a.id) ?? ''
          const db = data?.eaten.get(b.id) ?? ''
          return da === db ? b.updatedAt - a.updatedAt : db.localeCompare(da)
        })
        .slice(0, 6)

  // Every new flow bumps this, so a slow lookup cannot pull the owner back to a screen they left.
  const lookupId = useRef(0)
  const lookupAbort = useRef<AbortController | null>(null)
  const go = (next: Step) => {
    lookupId.current++
    lookupAbort.current?.abort()
    lookupAbort.current = null
    setStep(next)
  }
  useEffect(() => () => lookupAbort.current?.abort(), [])

  async function openPortion(food: Food, source: string, id = lookupId.current) {
    const lastGrams = await dayLogsRepo.lastGramsFor(food.id)
    if (id !== lookupId.current) return
    setStep({ kind: 'portion', food, source, lastGrams })
  }

  async function onDetected(code: string) {
    go({ kind: 'looking', code })
    const id = lookupId.current
    const abort = new AbortController()
    lookupAbort.current = abort
    const stale = () => id !== lookupId.current

    const known = await foodsRepo.byBarcode(code)
    if (stale()) return
    if (known) return openPortion(known, SOURCE_LIBRARY, id)

    const r = await lookupBarcode(code, undefined, abort.signal)
    if (stale()) return
    if (r.status === 'found') {
      // A product whose only name is Bulgarian gets an English one, within the same "Looking up"
      // step (3 s at most). On timeout the Bulgarian name is saved; a later edit retries.
      let draft = r.draft
      if (hasCyrillic(draft.name) && (!draft.nameOriginal || draft.nameOriginal === draft.name)) {
        const en = await translateName(draft.name, undefined, { timeoutMs: 3_000 })
        if (stale()) return
        if (en) draft = { ...draft, name: en, nameOriginal: draft.nameOriginal ?? draft.name }
      }
      const saved = await foodsRepo.put(draft)
      if (stale()) return
      if (draft.incomplete) {
        // Keep the incomplete flag on the form so it asks the owner to check the values.
        setStep({ kind: 'form', initial: { ...saved, incomplete: true } })
        return
      }
      return openPortion(saved, SOURCE_OFF, id)
    }
    const draft: Partial<FoodDraft> = { barcode: code, source: 'manual' }
    setStep({
      kind: 'form',
      initial: draft,
      notice: r.status === 'offline' ? 'No connection. Enter it manually' : "Not in the food database. Enter it once and it's saved",
    })
  }

  async function add(food: Food, grams: number, entryId?: string) {
    if (entryId) await actions.addToEntry(entryId, food, grams)
    else await actions.addAdhoc(food, grams)
    navigate('/')
  }

  function confirmPortion(food: Food, grams: number) {
    const planned = log?.entries.filter((e) => e.planned) ?? []
    if (planned.length === 0) void add(food, grams)
    else setStep({ kind: 'target', food, grams })
  }

  const home = () => go({ kind: 'home' })
  const manual = () => go({ kind: 'form', initial: { source: 'manual' } })

  if (step.kind === 'label') {
    const initial = step.initial
    return (
      <Suspense fallback={<p className="px-5 pt-5 text-[14px] text-muted">Opening the label reader…</p>}>
        <LabelFlow
          initial={initial}
          onBack={home}
          onManual={() => go({ kind: 'form', initial: initial ?? { source: 'manual' } })}
          onSaved={(food) => void openPortion(food, SOURCE_LABEL)}
        />
      </Suspense>
    )
  }

  if (step.kind === 'form') {
    return (
      <>
        <header className="px-5 pt-5">
          <button
            type="button"
            onClick={home}
            className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 pr-3 text-[15px] font-semibold text-accent"
          >
            <ChevronLeft size={20} />
            Add food
          </button>
          <h1 className="text-[28px] leading-tight font-extrabold tracking-[-0.03em]">
            {step.initial?.id ? 'Check food' : 'New food'}
          </h1>
        </header>
        <div className="px-5 pt-4 pb-6">
          {/* A barcode that found nothing, or a product without nutrients: read them off the pack. */}
          {(step.initial?.barcode || step.initial?.incomplete) && (
            <button
              type="button"
              onClick={() => go({ kind: 'label', initial: step.initial })}
              className="mb-4 min-h-11 w-full rounded-xl bg-chip text-[14px] font-semibold"
            >
              Photo of label
            </button>
          )}
          <FoodForm
            initial={step.initial}
            notice={step.notice}
            onSaved={(food) => void openPortion(food, SOURCE_SAVED)}
          />
        </div>
      </>
    )
  }

  const kcalLeftNow = totals && dayType ? Math.round(dayType.targets.kcal) - Math.round(totals.eaten.kcal) : 0

  return (
    <div className="px-5 pt-5 pb-4">
      <h1 className="text-[28px] leading-tight font-extrabold tracking-[-0.03em]">Add food</h1>
      <div className="mt-3">
        <SearchBox value={q} onChange={setQ} />
      </div>

      {!q.trim() && (
        <button
          type="button"
          onClick={() => go({ kind: 'camera' })}
          className="mt-3.5 flex h-[130px] w-full flex-col items-center justify-center gap-2 rounded-[20px] border border-border bg-raised font-bold transition-transform active:scale-[0.99]"
        >
          <ScanIcon size={40} className="text-accent" />
          Scan a barcode
          <span className="text-[12px] font-medium text-muted">Opens the camera full screen</span>
        </button>
      )}

      {results && (recent.length > 0 || q.trim()) && (
        <>
          <h2 className="mt-3 mb-1 text-[12px] text-muted">{q.trim() ? 'Your foods' : 'Recent'}</h2>
          <FoodRows foods={recent} onPick={(f) => void openPortion(f, SOURCE_LIBRARY)} />
          {q.trim() && recent.length === 0 && <p className="py-3 text-[14px] text-muted">No food matches that.</p>}
        </>
      )}

      <AltButtons onManual={manual} onLabel={() => go({ kind: 'label' })} />

      {step.kind === 'camera' && (
        <CameraOverlay
          error={step.error}
          onDetected={(code) => void onDetected(code)}
          onError={(error) => setStep({ kind: 'camera', error })}
          onManual={manual}
          onClose={home}
        />
      )}

      {step.kind === 'looking' && (
        <Sheet label="Looking up the barcode" onClose={home}>
          <p className="text-[15px] font-semibold">Looking up {step.code}</p>
          <p className="mt-1 text-[13px] text-muted">Checking your foods, then the food database.</p>
          <button
            type="button"
            onClick={() => go({ kind: 'form', initial: { barcode: step.code, source: 'manual' } })}
            className="mt-4 min-h-12 w-full rounded-[14px] bg-chip text-[15px] font-bold"
          >
            Enter manually
          </button>
        </Sheet>
      )}

      {step.kind === 'portion' && (
        <PortionSheet
          food={step.food}
          source={step.source}
          kcalLeftNow={kcalLeftNow}
          eaten={totals?.eaten}
          targetKcal={dayType?.targets.kcal}
          lastGrams={step.lastGrams}
          onClose={home}
          onConfirm={(grams) => confirmPortion(step.food, grams)}
        />
      )}

      {step.kind === 'target' && (
        <Sheet label="Add to which meal?" onClose={home}>
          <h2 className="text-[19px] font-bold">Add to which meal?</h2>
          <ul className="mt-2">
            {log?.entries
              .filter((e) => e.planned)
              .map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => void add(step.food, step.grams, e.id)}
                    className="flex min-h-12 w-full items-center justify-between border-b border-divider py-2.5 text-left"
                  >
                    <span className="font-semibold">{e.name}</span>
                    <span className="text-[13px] text-muted tabular-nums">{formatInt(entryTotals(e).kcal)} kcal</span>
                  </button>
                </li>
              ))}
            <li>
              <button
                type="button"
                onClick={() => void add(step.food, step.grams)}
                className="flex min-h-12 w-full items-center gap-2 py-2.5 text-left font-semibold text-accent"
              >
                <PlusIcon size={16} />
                Extra (not planned)
              </button>
            </li>
          </ul>
        </Sheet>
      )}
    </div>
  )
}
