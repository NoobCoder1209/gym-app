/** OCR output: the text, and every word with its confidence (0–100) and a running line index. */
export type OcrResult = { text: string; words: { text: string; confidence: number; line: number }[] }
export type OcrFailure = { error: 'offline_first_use' | 'failed' }
export type OcrProgress = { stage: 'download' | 'read'; progress: number }

type Worker = {
  recognize: (image: HTMLCanvasElement, options: object, output: { blocks: true }) => Promise<{ data: { text: string; blocks?: Block[] | null } }>
  terminate: () => Promise<unknown>
}
type Block = { paragraphs?: { lines?: { words?: { text: string; confidence: number }[] }[] }[] }
type CreateWorker = (
  langs: string[],
  oem: number,
  options: { workerPath: string; corePath: string; workerBlobURL: boolean; logger: (m: { status: string; progress: number }) => void },
) => Promise<Worker>

/** Set after the first successful read: the reader (worker, core, language data) is cached. */
export const OCR_READY_KEY = 'gym:ocr-ready'
const LOAD_TIMEOUT_MS = 90_000
const READ_TIMEOUT_MS = 30_000
/** Tesseract's LSTM-only engine, which the `best_int` models need. */
const OEM_LSTM_ONLY = 1

const base = `${import.meta.env.BASE_URL}tesseract/${__TESSERACT_VERSION__}/`

class Timeout extends Error {}

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Timeout()), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

function ready(): boolean {
  try {
    return localStorage.getItem(OCR_READY_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Step-based progress for the first-use download (Tesseract's own byte progress is unreliable
 * when files come from a cache), then the read itself.
 */
function progressOf(m: { status: string; progress: number }): OcrProgress | null {
  const p = Math.max(0, Math.min(1, m.progress || 0))
  switch (m.status) {
    case 'loading tesseract core':
      return { stage: 'download', progress: 0.1 + 0.2 * p }
    case 'initializing tesseract':
      return { stage: 'download', progress: 0.3 }
    case 'loading language traineddata':
      return { stage: 'download', progress: 0.35 + 0.55 * p }
    case 'initializing api':
      return { stage: 'download', progress: 0.95 }
    case 'recognizing text':
      return { stage: 'read', progress: p }
    default:
      return null
  }
}

/** Flattens Tesseract v7 `blocks → paragraphs → lines → words`, numbering lines as it goes. */
function flatten(blocks: Block[] | null | undefined): OcrResult['words'] {
  const words: OcrResult['words'] = []
  let line = 0
  for (const b of blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      for (const l of p.lines ?? []) {
        for (const w of l.words ?? []) words.push({ text: w.text, confidence: w.confidence, line })
        line++
      }
    }
  }
  return words
}

/**
 * Reads a nutrition label on the phone with Tesseract.js (Bulgarian + English). The worker and
 * the core come from the app itself; the language data downloads once and is then cached. The
 * worker is always terminated afterwards, to give its memory back.
 */
export async function readLabel(
  image: HTMLCanvasElement,
  onProgress?: (p: OcrProgress) => void,
  deps?: { createWorker?: CreateWorker },
): Promise<OcrResult | OcrFailure> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false && !ready()) return { error: 'offline_first_use' }
  let stage: 'load' | 'read' = 'load'
  let worker: Worker | undefined
  let creating: Promise<Worker> | undefined
  try {
    const createWorker: CreateWorker =
      deps?.createWorker ?? ((await import('tesseract.js')).createWorker as unknown as CreateWorker)
    onProgress?.({ stage: 'download', progress: 0 })
    creating = createWorker(['bul', 'eng'], OEM_LSTM_ONLY, {
      workerPath: `${base}worker.min.js`,
      corePath: base,
      workerBlobURL: false,
      logger: (m) => {
        const p = progressOf(m)
        if (p) onProgress?.(p)
      },
    })
    worker = await within(creating, LOAD_TIMEOUT_MS)
    stage = 'read'
    onProgress?.({ stage: 'read', progress: 0 })
    const { data } = await within(worker.recognize(image, {}, { blocks: true }), READ_TIMEOUT_MS)
    onProgress?.({ stage: 'read', progress: 1 })
    try {
      localStorage.setItem(OCR_READY_KEY, '1')
    } catch {
      // only affects the size note next time
    }
    return { text: data.text ?? '', words: flatten(data.blocks) }
  } catch (e) {
    if (!worker && creating) {
      // Loading timed out: if the worker turns up later, shut it down.
      void creating.then((w) => w.terminate()).catch(() => {})
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { error: 'offline_first_use' }
    // Before the first successful read, a load failure means the files couldn't be downloaded.
    if (stage === 'load' && !(e instanceof Timeout) && !ready()) return { error: 'offline_first_use' }
    return { error: 'failed' }
  } finally {
    if (worker) await worker.terminate().catch(() => {})
  }
}
