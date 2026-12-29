import { render, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BarcodeScanner } from './BarcodeScanner'

const decodeFromStream = vi.fn()

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromStream = decodeFromStream
  },
}))

function fakeStream() {
  const track = { stop: vi.fn() }
  return { stream: { getTracks: () => [track] } as unknown as MediaStream, track }
}

function mockGetUserMedia(impl: () => Promise<MediaStream>) {
  const getUserMedia = vi.fn(impl)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  return getUserMedia
}

afterEach(() => {
  decodeFromStream.mockReset()
  vi.restoreAllMocks()
})

describe('BarcodeScanner', () => {
  it('reports a denied camera', async () => {
    mockGetUserMedia(() => Promise.reject(new DOMException('no', 'NotAllowedError')))
    const onError = vi.fn()
    render(<BarcodeScanner onDetected={() => {}} onError={onError} />)
    await waitFor(() => expect(onError).toHaveBeenCalledWith('denied'))
    expect(decodeFromStream).not.toHaveBeenCalled()
  })

  it('reports a camera that cannot start', async () => {
    mockGetUserMedia(() => Promise.reject(new DOMException('busy', 'NotReadableError')))
    const onError = vi.fn()
    render(<BarcodeScanner onDetected={() => {}} onError={onError} />)
    await waitFor(() => expect(onError).toHaveBeenCalledWith('unavailable'))
  })

  it('stops the camera when unmounted before it started (StrictMode)', async () => {
    const streams: ReturnType<typeof fakeStream>[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    mockGetUserMedia(async () => {
      const s = fakeStream()
      streams.push(s)
      await gate
      return s.stream
    })
    decodeFromStream.mockResolvedValue({ stop: vi.fn() })
    const { unmount } = render(
      <StrictMode>
        <BarcodeScanner onDetected={() => {}} />
      </StrictMode>,
    )
    unmount()
    release()
    await waitFor(() => expect(streams.every((s) => s.track.stop.mock.calls.length > 0)).toBe(true))
    expect(decodeFromStream).not.toHaveBeenCalled()
  })

  it('reports a code once and stops its own tracks', async () => {
    const { stream, track } = fakeStream()
    mockGetUserMedia(async () => stream)
    const controls = { stop: vi.fn() }
    decodeFromStream.mockImplementation(async (_s, _v, cb) => {
      cb({ getText: () => '3800123456789' }, undefined, controls)
      cb({ getText: () => '3800123456789' }, undefined, controls)
      return controls
    })
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(1))
    expect(onDetected).toHaveBeenCalledWith('3800123456789')
    expect(track.stop).toHaveBeenCalled()
  })
})
