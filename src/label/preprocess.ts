/** Long side of the image handed to OCR. */
const LONG_SIDE = 2000
const THUMB_SIDE = 480

export type Prepared = {
  /** Grayscale, contrast-stretched, long side 2000 px. */
  canvas: HTMLCanvasElement
  /** A small JPEG of the photo (data URL, so it outlives `release`). */
  thumbUrl: string
  /** Gives the memory back: closes the bitmap, empties the canvas, revokes object URLs. */
  release(): void
}

type Source = { image: CanvasImageSource; width: number; height: number; close(): void }

/** Decodes the photo with its EXIF orientation applied. HEIC from iOS often has an empty type. */
async function decode(file: File): Promise<Source> {
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return { image: b, width: b.width, height: b.height, close: () => b.close() }
    } catch (e) {
      if (e instanceof TypeError) {
        // Older Safari: no options. EXIF is still applied since iOS 13.4.
        try {
          const b = await createImageBitmap(file)
          return { image: b, width: b.width, height: b.height, close: () => b.close() }
        } catch {
          // fall through to <img>
        }
      }
    }
  }
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
  return {
    image: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    close: () => {
      img.src = ''
      URL.revokeObjectURL(url)
    },
  }
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('No 2D canvas')
  return ctx
}

/**
 * Grayscale, then stretch the 2nd–98th percentile to the full range. A dark table with light
 * text (mean under 0.4) is inverted, as Tesseract reads dark on light best. No binarisation.
 */
function enhance(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const img = ctx.getImageData(0, 0, width, height)
  const d = img.data
  const n = width * height
  const hist = new Uint32Array(256)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const o = i * 4
    const y = Math.round(0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2])
    d[o] = y
    hist[y]++
    sum += y
  }
  const at = (q: number) => {
    let acc = 0
    for (let v = 0; v < 256; v++) {
      acc += hist[v]
      if (acc >= q * n) return v
    }
    return 255
  }
  const lo = at(0.02)
  const hi = Math.max(lo + 1, at(0.98))
  const invert = sum / n / 255 < 0.4
  for (let i = 0; i < n; i++) {
    const o = i * 4
    let v = Math.round(((d[o] - lo) * 255) / (hi - lo))
    v = Math.max(0, Math.min(255, v))
    if (invert) v = 255 - v
    d[o] = d[o + 1] = d[o + 2] = v
    d[o + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
}

/** Prepares a label photo for OCR, on the main thread (well under a second on a phone). */
export async function preprocess(file: File): Promise<Prepared> {
  const src = await decode(file)
  const thumb = document.createElement('canvas')
  const canvas = document.createElement('canvas')
  let thumbUrl: string
  try {
    const scale = LONG_SIDE / Math.max(src.width, src.height)
    const width = Math.max(1, Math.round(src.width * scale))
    const height = Math.max(1, Math.round(src.height * scale))

    const tScale = THUMB_SIDE / Math.max(src.width, src.height)
    thumb.width = Math.max(1, Math.round(src.width * tScale))
    thumb.height = Math.max(1, Math.round(src.height * tScale))
    context(thumb).drawImage(src.image, 0, 0, thumb.width, thumb.height)
    thumbUrl = thumb.toDataURL('image/jpeg', 0.75)
    thumb.width = thumb.height = 0

    canvas.width = width
    canvas.height = height
    const ctx = context(canvas)
    ctx.drawImage(src.image, 0, 0, width, height)
    enhance(ctx, width, height)
  } catch (e) {
    // Give everything back before failing: on an iPhone a 12 MP bitmap is a lot of memory.
    src.close()
    thumb.width = thumb.height = 0
    canvas.width = canvas.height = 0
    throw e
  }

  let released = false
  return {
    canvas,
    thumbUrl,
    release() {
      if (released) return
      released = true
      src.close()
      canvas.width = canvas.height = 0
    },
  }
}
