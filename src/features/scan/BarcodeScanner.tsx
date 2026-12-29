import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { useEffect, useRef } from 'react'

export type ScannerError = 'denied' | 'unavailable'

const hints = new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
])

/**
 * Live rear-camera preview that reports the first EAN/UPC code it reads. The camera stream
 * stops after a detection and on unmount.
 */
export function BarcodeScanner({ onDetected, onError }: { onDetected: (code: string) => void; onError?: (e: ScannerError) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const handlers = useRef({ onDetected, onError })
  useEffect(() => {
    handlers.current = { onDetected, onError }
  })

  useEffect(() => {
    const el = video.current
    if (!el) return
    let controls: IScannerControls | undefined
    let stopped = false
    const stop = () => {
      stopped = true
      controls?.stop()
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      handlers.current.onError?.('unavailable')
      return
    }

    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 })
    reader
      .decodeFromConstraints(
        { audio: false, video: { facingMode: { ideal: 'environment' } } },
        el,
        (result, _err, c) => {
          if (!result || stopped) return
          stopped = true
          c.stop()
          handlers.current.onDetected(result.getText())
        },
      )
      .then((c) => {
        controls = c
        if (stopped) c.stop()
      })
      .catch((e: unknown) => {
        if (stopped) return
        const name = e instanceof Error ? e.name : ''
        handlers.current.onError?.(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      })

    return stop
  }, [])

  return <video ref={video} className="absolute inset-0 size-full object-cover" muted playsInline autoPlay />
}
