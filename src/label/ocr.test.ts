import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readLabel as read, TESSERACT_BASE } from './ocr'

// The mocks only implement what readLabel uses.
const readLabel = (c: HTMLCanvasElement, p: Parameters<typeof read>[1], deps: { createWorker: unknown }) =>
  read(c, p, deps as Parameters<typeof read>[2])

type Logger = (m: { status: string; progress: number }) => void

const blocks = [
  {
    paragraphs: [
      {
        lines: [
          { words: [{ text: 'Енергия', confidence: 91 }, { text: '363', confidence: 88 }, { text: 'kcal', confidence: 90 }] },
          { words: [{ text: 'Мазнини', confidence: 93 }, { text: '9,8', confidence: 64 }, { text: 'g', confidence: 90 }] },
        ],
      },
    ],
  },
]

function worker(overrides: Partial<{ recognize: () => Promise<unknown> }> = {}) {
  return {
    recognize: vi.fn(async () => ({ data: { text: 'Енергия 363 kcal\nМазнини 9,8 g', blocks } })),
    terminate: vi.fn(async () => {}),
    ...overrides,
  }
}

const canvas = () => document.createElement('canvas')

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
})
afterEach(() => vi.useRealTimers())

describe('readLabel', () => {
  it('loads bul+eng from the app, reports download then read, and flattens the words by line', async () => {
    const w = worker()
    const createWorker = vi.fn(async (_langs: string[], _oem: number, opts: { logger: Logger }) => {
      opts.logger({ status: 'loading tesseract core', progress: 1 })
      opts.logger({ status: 'loading language traineddata', progress: 0.5 })
      return w
    })
    const progress = vi.fn()
    const r = await readLabel(canvas(), progress, { createWorker })
    expect(createWorker).toHaveBeenCalledWith(
      ['bul', 'eng'],
      1,
      expect.objectContaining({
        workerPath: `${TESSERACT_BASE}worker.min.js`,
        corePath: TESSERACT_BASE,
        workerBlobURL: false,
      }),
    )
    expect(w.recognize).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), {}, { blocks: true })
    const stages = progress.mock.calls.map(([p]) => p.stage)
    expect(stages[0]).toBe('download')
    expect(stages.at(-1)).toBe('read')
    expect(stages.indexOf('read')).toBeGreaterThan(stages.lastIndexOf('download'))
    expect(r).toEqual({
      text: 'Енергия 363 kcal\nМазнини 9,8 g',
      words: [
        { text: 'Енергия', confidence: 91, line: 0 },
        { text: '363', confidence: 88, line: 0 },
        { text: 'kcal', confidence: 90, line: 0 },
        { text: 'Мазнини', confidence: 93, line: 1 },
        { text: '9,8', confidence: 64, line: 1 },
        { text: 'g', confidence: 90, line: 1 },
      ],
    })
    expect(w.terminate).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('gym:ocr-ready')).toBe('1')
  })

  it('terminates the worker when reading fails', async () => {
    const w = worker({ recognize: vi.fn(async () => Promise.reject(new Error('boom'))) })
    localStorage.setItem('gym:ocr-ready', '1')
    expect(await readLabel(canvas(), undefined, { createWorker: async () => w })).toEqual({ error: 'failed' })
    expect(w.terminate).toHaveBeenCalledTimes(1)
  })

  it('a language download that fails the way tesseract v7 reports it is offline_first_use at once, and the raw worker is stopped', async () => {
    // v7 never settles createWorker when loading the language data fails: it only calls
    // errorHandler (or throws without one). The Web Worker it spawned must not leak.
    const terminated = vi.fn()
    class FakeWorker {
      terminate = terminated
    }
    vi.stubGlobal('Worker', FakeWorker)
    const createWorker = vi.fn((_langs: string[], _oem: number, opts: { errorHandler: (e: unknown) => void }) => {
      new Worker('worker.min.js')
      setTimeout(() => opts.errorHandler('Network error while fetching bul.traineddata'), 10)
      return new Promise(() => {})
    })
    const started = Date.now()
    expect(await readLabel(canvas(), undefined, { createWorker })).toEqual({ error: 'offline_first_use' })
    expect(Date.now() - started).toBeLessThan(1_000)
    expect(terminated).toHaveBeenCalled()
    // The real Worker is put back after the synchronous createWorker call.
    expect(globalThis.Worker).toBe(FakeWorker)
    vi.unstubAllGlobals()
  })

  it('a load failure after a successful read before is failed', async () => {
    localStorage.setItem('gym:ocr-ready', '1')
    const createWorker = vi.fn((_l: string[], _o: number, opts: { errorHandler: (e: unknown) => void }) => {
      setTimeout(() => opts.errorHandler('Network error'), 0)
      return new Promise(() => {})
    })
    expect(await readLabel(canvas(), undefined, { createWorker })).toEqual({ error: 'failed' })
  })

  it('being offline is offline_first_use without even trying', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    const createWorker = vi.fn(async () => worker())
    expect(await readLabel(canvas(), undefined, { createWorker })).toEqual({ error: 'offline_first_use' })
    expect(createWorker).not.toHaveBeenCalled()
  })

  it('gives up after 90 s of loading, and terminates a worker that turns up late', async () => {
    vi.useFakeTimers()
    let resolve!: (w: ReturnType<typeof worker>) => void
    const createWorker = vi.fn(() => new Promise<ReturnType<typeof worker>>((r) => (resolve = r)))
    const pending = readLabel(canvas(), undefined, { createWorker })
    await vi.advanceTimersByTimeAsync(90_000)
    expect(await pending).toEqual({ error: 'failed' })
    const late = worker()
    resolve(late)
    await vi.advanceTimersByTimeAsync(0)
    expect(late.terminate).toHaveBeenCalled()
  })

  it('gives up after 30 s of recognising', async () => {
    vi.useFakeTimers()
    const w = worker({ recognize: vi.fn(() => new Promise(() => {})) })
    const pending = readLabel(canvas(), undefined, { createWorker: async () => w })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await pending).toEqual({ error: 'failed' })
    expect(w.terminate).toHaveBeenCalled()
  })
})
