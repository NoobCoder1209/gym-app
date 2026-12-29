import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { useEffect, useRef } from 'react'

export type ScannerError = 'denied' | 'unavailable'

const hints = new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
])

/**
 * Live rear-camera preview that reports the first EAN/UPC code it reads. We open the camera
 * ourselves, so the stream is stopped after a detection and on unmount, including when React
 * StrictMode unmounts before the camera finished starting.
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
    let stopped = false
    let stream: MediaStream | undefined
    let controls: IScannerControls | undefined
    const stopAll = () => {
      stopped = true
      controls?.stop()
      stream?.getTracks().forEach((t) => t.stop())
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      handlers.current.onError?.('unavailable')
      return
    }

    void (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } })
        stream = s
        if (stopped) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 })
        const c = await reader.decodeFromStream(s, el, (result) => {
          if (!result || stopped) return
          stopAll()
          handlers.current.onDetected(result.getText())
        })
        controls = c
        if (stopped) c.stop()
      } catch (e) {
        stream?.getTracks().forEach((t) => t.stop())
        if (stopped) return
        const name = typeof e === 'object' && e !== null && 'name' in e ? String(e.name) : ''
        handlers.current.onError?.(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      }
    })()

    return stopAll
  }, [])

  return <video ref={video} className="absolute inset-0 size-full object-cover" muted playsInline autoPlay />
}
