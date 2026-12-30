import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preprocess } from './preprocess'

type Ctx = {
  drawImage: ReturnType<typeof vi.fn>
  getImageData: (x: number, y: number, w: number, h: number) => ImageData
  putImageData: ReturnType<typeof vi.fn>
}

let lastData: Uint8ClampedArray | null = null
let fill = 200

beforeEach(() => {
  fill = 200
  lastData = null
  const ctx: Ctx = {
    drawImage: vi.fn(),
    getImageData: (_x, _y, w, h) => {
      // A gradient around `fill`, so the contrast stretch has something to do.
      const data = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < w * h; i++) {
        const v = Math.min(255, Math.max(0, fill - 20 + (i % 41)))
        data.set([v, v, v, 255], i * 4)
      }
      return { data, width: w, height: h } as unknown as ImageData
    },
    putImageData: vi.fn((img: ImageData) => {
      lastData = img.data
    }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,THUMB')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const file = () => new File(['x'], 'label.heic', { type: '' })

function stubBitmap(width: number, height: number) {
  const bitmap = { width, height, close: vi.fn() }
  const create = vi.fn(async () => bitmap)
  vi.stubGlobal('createImageBitmap', create)
  return { bitmap, create }
}

describe('preprocess', () => {
  it('scales a 4000×3000 photo to a long side of 2000, honouring EXIF orientation', async () => {
    const { bitmap, create } = stubBitmap(4000, 3000)
    const r = await preprocess(file())
    expect(create).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ imageOrientation: 'from-image' }))
    expect([r.canvas.width, r.canvas.height]).toEqual([2000, 1500])
    expect(r.thumbUrl).toBe('data:image/jpeg;base64,THUMB')
    r.release()
    expect(bitmap.close).toHaveBeenCalled()
    expect([r.canvas.width, r.canvas.height]).toEqual([0, 0])
  })

  it('scales a portrait photo by its height', async () => {
    stubBitmap(3024, 4032)
    const r = await preprocess(file())
    expect([r.canvas.width, r.canvas.height]).toEqual([1500, 2000])
  })

  it('makes it grayscale with stretched contrast, and inverts a dark (white-on-colour) table', async () => {
    stubBitmap(200, 100)
    fill = 200
    await preprocess(file())
    const stats = (d: Uint8ClampedArray) => {
      let min = 255
      let max = 0
      let sum = 0
      for (let i = 0; i < d.length; i += 4) {
        min = Math.min(min, d[i])
        max = Math.max(max, d[i])
        sum += d[i]
      }
      return { min, max, mean: sum / (d.length / 4) }
    }
    const light = lastData!
    expect(light[0]).toBe(light[1])
    expect(stats(light)).toMatchObject({ min: 0, max: 255 })

    fill = 50
    await preprocess(file())
    // Inverted: the dark photo comes out mostly light.
    expect(stats(lastData!).mean).toBeGreaterThan(102)
  })

  it('retries without options when createImageBitmap rejects them', async () => {
    const bitmap = { width: 1000, height: 1000, close: vi.fn() }
    const create = vi.fn(async (_f: Blob, opts?: unknown) => {
      if (opts) throw new TypeError('options not supported')
      return bitmap
    })
    vi.stubGlobal('createImageBitmap', create)
    const r = await preprocess(file())
    expect(create).toHaveBeenCalledTimes(2)
    expect(r.canvas.width).toBe(2000)
  })

  it('falls back to an <img> when there is no createImageBitmap, and revokes its URL on release', async () => {
    vi.stubGlobal('createImageBitmap', undefined)
    const createObjectURL = vi.fn(() => 'blob:photo')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    HTMLImageElement.prototype.decode = vi.fn(async () => undefined)
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(4000)
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(2000)
    const r = await preprocess(file())
    expect([r.canvas.width, r.canvas.height]).toEqual([2000, 1000])
    r.release()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:photo')
  })

  it('rejects a photo it cannot decode', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => Promise.reject(new DOMException('bad', 'InvalidStateError'))))
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() })
    HTMLImageElement.prototype.decode = vi.fn(async () => Promise.reject(new DOMException('bad', 'EncodingError')))
    await expect(preprocess(file())).rejects.toThrow()
  })

  it('gives the bitmap back when the canvas cannot be used', async () => {
    const { bitmap } = stubBitmap(4000, 3000)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    await expect(preprocess(file())).rejects.toThrow()
    expect(bitmap.close).toHaveBeenCalled()
  })
})

