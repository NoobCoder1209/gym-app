import { useEffect, useRef, useState } from 'react'
import { parseLabel } from '../../core/label'
import type { Food, Nutrients } from '../../core/types'
import { pickPhoto } from '../../label/capture'
import { OCR_READY_KEY, readLabel, type OcrProgress } from '../../label/ocr'
import { preprocess } from '../../label/preprocess'
import { FoodForm, type FoodFormInitial } from '../foods/FoodForm'
import { ChevronLeft } from '../shared/icons'
import { Button } from '../shared/ui'

type Step =
  | { kind: 'pick'; error?: string }
  | { kind: 'reading'; progress: OcrProgress }
  | { kind: 'offline' }
  | {
      kind: 'form'
      initial: FoodFormInitial
      read: Set<keyof Nutrients>
      check: Set<keyof Nutrients>
      notice?: string
      thumb: string
    }

const firstUse = () => {
  try {
    return localStorage.getItem(OCR_READY_KEY) !== '1'
  } catch {
    return true
  }
}

/**
 * "Photo of label": take or pick a photo of the nutrition table, read it on the phone, and fill
 * the food form (label-a), marking what was read and what to check. `initial` carries what is
 * already known: a barcode from a scan that found nothing, or a saved Open Food Facts product with
 * no nutrients (then that same food is filled in, not duplicated).
 */
export function LabelFlow({
  initial,
  onSaved,
  onManual,
  onBack,
}: {
  initial?: FoodFormInitial
  onSaved: (food: Food) => void
  onManual: () => void
  onBack: () => void
}) {
  const [step, setStep] = useState<Step>({ kind: 'pick' })
  // The full-size photo for tap-to-view, owned here and revoked when the flow closes.
  const [fullUrl, setFullUrl] = useState<string>()
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => () => {
    if (fullUrl) URL.revokeObjectURL(fullUrl)
  }, [fullUrl])

  async function take(camera: boolean) {
    const file = await pickPhoto(camera)
    if (!file || !live.current) return
    let prepared: Awaited<ReturnType<typeof preprocess>>
    setStep({ kind: 'reading', progress: { stage: 'download', progress: 0 } })
    try {
      prepared = await preprocess(file)
    } catch {
      setStep({ kind: 'pick', error: "Couldn't open that photo. Try another one." })
      return
    }
    try {
      const result = await readLabel(prepared.canvas, (progress) => live.current && setStep({ kind: 'reading', progress }))
      if (!live.current) return
      if ('error' in result) {
        if (result.error === 'offline_first_use') {
          setStep({ kind: 'offline' })
          return
        }
        setStep(formStep(prepared.thumbUrl, null))
        return
      }
      setFullUrl(URL.createObjectURL(file))
      setStep(formStep(prepared.thumbUrl, parseLabel(result)))
    } finally {
      // Give the big canvas and the decoded photo back as soon as the text is read.
      prepared.release()
    }
  }

  function formStep(thumb: string, parsed: ReturnType<typeof parseLabel> | null): Step {
    const base: FoodFormInitial = { ...initial, source: 'label' }
    if (!parsed || parsed.found === 0) {
      return {
        kind: 'form',
        initial: { ...base, per100: {}, incomplete: undefined },
        read: new Set(),
        check: new Set(),
        notice: "Couldn't read the label. Try again in better light, or type the values.",
        thumb,
      }
    }
    const read = new Set((Object.keys(parsed.values) as (keyof Nutrients)[]).filter((k) => !parsed.check.has(k)))
    // Missing values are marked too; kcal stays marked if it ends up filled from the macros.
    const check = new Set(parsed.check)
    return {
      kind: 'form',
      initial: { ...base, per: parsed.per, per100: parsed.values, incomplete: check.size > 0 ? true : undefined },
      read,
      check,
      thumb,
    }
  }

  const header = (title: string, sub?: string) => (
    <header className="px-5 pt-5">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 pr-3 text-[15px] font-semibold text-accent"
      >
        <ChevronLeft size={20} />
        Add food
      </button>
      <h1 className="text-[28px] leading-tight font-extrabold tracking-[-0.03em]">{title}</h1>
      {sub && <p className="text-[13px] text-muted">{sub}</p>}
    </header>
  )

  if (step.kind === 'form') {
    return (
      <>
        {header('Check the label', "Read from your photo. Fix anything that's wrong.")}
        <div className="px-5 pt-3 pb-6">
          <FoodForm
            initial={step.initial}
            notice={step.notice}
            readFields={step.read}
            checkFields={step.check}
            photo={{ thumb: step.thumb, full: fullUrl }}
            onSaved={onSaved}
          />
        </div>
      </>
    )
  }

  if (step.kind === 'reading') {
    const pct = Math.round(step.progress.progress * 100)
    return (
      <>
        {header('Reading the label')}
        <div className="px-5 pt-4" role="status">
          <p className="text-[14px] text-secondary">
            {step.progress.stage === 'download' && firstUse()
              ? 'Downloading the label reader (about 6 MB, once)…'
              : step.progress.stage === 'download'
                ? 'Starting the label reader…'
                : 'Reading the label…'}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#262a30]" aria-hidden="true">
            <i className="block h-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </>
    )
  }

  if (step.kind === 'offline') {
    return (
      <>
        {header('Photo of label')}
        <div className="px-5 pt-4">
          <p className="rounded-xl bg-raised px-3.5 py-3 text-[14px] text-secondary">
            The label reader needs a connection the first time. Enter it manually for now.
          </p>
          <Button className="mt-3 w-full" onClick={onManual}>
            Enter manually
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      {header('Photo of label', 'Photograph the nutrition table. It is read on your phone.')}
      <div className="flex flex-col gap-2 px-5 pt-4">
        {step.error && (
          <p role="alert" className="rounded-xl bg-raised px-3.5 py-3 text-[14px] text-warn">
            {step.error}
          </p>
        )}
        <Button onClick={() => void take(true)}>Take photo</Button>
        <Button variant="secondary" onClick={() => void take(false)}>
          Choose from Photos
        </Button>
        <Button variant="ghost" onClick={onManual}>
          Enter manually
        </Button>
      </div>
    </>
  )
}
