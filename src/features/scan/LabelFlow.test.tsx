import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Food } from '../../core/types'
import { foodsRepo } from '../../db/foods'
import { resetDb } from '../../test/db'
import { LabelFlow } from './LabelFlow'

const label = vi.hoisted(() => ({
  pickPhoto: vi.fn(),
  preprocess: vi.fn(),
  readLabel: vi.fn(),
  release: vi.fn(),
}))
vi.mock('../../label/capture', () => ({ pickPhoto: label.pickPhoto }))
vi.mock('../../label/preprocess', () => ({ preprocess: label.preprocess }))
vi.mock('../../label/ocr', () => ({ readLabel: label.readLabel, OCR_READY_KEY: 'gym:ocr-ready' }))

/** OCR output where every word has confidence 95, except the ones named. */
function ocr(text: string, low: string[] = []) {
  const words = text
    .split('\n')
    .flatMap((l, line) => l.split(/\s+/).filter(Boolean).map((t) => ({ text: t, confidence: low.includes(t) ? 50 : 95, line })))
  return { text, words }
}

const LABEL = 'Хранителна стойност на 100 g\nЕнергия 1520 kJ / 363 kcal\nМазнини 9,8 g\nВъглехидрати 58 g\nВлакнини 6,1 g\nБелтъци 11 g'

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  vi.clearAllMocks()
  label.pickPhoto.mockResolvedValue(new File(['x'], 'label.jpg'))
  label.preprocess.mockResolvedValue({ canvas: document.createElement('canvas'), thumbUrl: 'data:image/jpeg;base64,THUMB', release: label.release })
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() })
})

function renderFlow(props: Partial<Parameters<typeof LabelFlow>[0]> = {}) {
  const onSaved = vi.fn<(f: Food) => void>()
  render(<LabelFlow onSaved={onSaved} onManual={vi.fn()} onBack={vi.fn()} {...props} />)
  return onSaved
}

describe('LabelFlow', () => {
  it('offers the camera and Photos', async () => {
    renderFlow()
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose from Photos' })).toBeInTheDocument()
  })

  it('reads the label into the form, marks read and unsure values, and saves a label food', async () => {
    const user = userEvent.setup()
    label.readLabel.mockImplementation(async (_c, onProgress) => {
      onProgress?.({ stage: 'download', progress: 0.5 })
      onProgress?.({ stage: 'read', progress: 1 })
      return ocr(LABEL, ['6,1'])
    })
    const onSaved = renderFlow()
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    expect(label.pickPhoto).toHaveBeenCalledWith(true)

    expect(await screen.findByRole('heading', { name: 'Check the label' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Your label photo' })).toHaveAttribute('src', 'data:image/jpeg;base64,THUMB')
    expect(screen.getByLabelText('kcal')).toHaveValue('363')
    expect(screen.getByLabelText('Fat')).toHaveValue('9.8')
    expect(screen.getByLabelText('Fat').closest('[data-tone]')).toHaveAttribute('data-tone', 'read')
    expect(screen.getByLabelText('Fibre').closest('[data-tone]')).toHaveAttribute('data-tone', 'check')
    expect(screen.getByText('· check')).toBeInTheDocument()
    expect(screen.getByText('read from label')).toBeInTheDocument()
    expect(screen.getByText('not sure, check it')).toBeInTheDocument()
    expect(screen.getByText('Values with an amber border were hard to read. Check them against the label.')).toBeInTheDocument()
    // Review focus 5: the big canvas and bitmap are given back once the form is open.
    expect(label.release).toHaveBeenCalled()

    await user.type(screen.getByLabelText('Name'), 'Oat biscuits')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    const food = onSaved.mock.calls[0][0]
    expect(food.source).toBe('label')
    expect(food.per100).toEqual({ kcal: 363, protein: 11, carbs: 58, fat: 9.8, fibre: 6.1 })
    expect(food.incomplete).toBeUndefined()
  })

  it('shows the size note while downloading the reader the first time only', async () => {
    const user = userEvent.setup()
    let release!: () => void
    label.readLabel.mockImplementation(async (_c, onProgress) => {
      onProgress?.({ stage: 'download', progress: 0.3 })
      await new Promise<void>((r) => (release = r))
      return ocr(LABEL)
    })
    renderFlow()
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    expect(await screen.findByText('Downloading the label reader (about 6 MB, once)…')).toBeInTheDocument()
    release()
    await screen.findByRole('heading', { name: 'Check the label' })
  })

  it('carries the barcode over from a scan that found nothing', async () => {
    const user = userEvent.setup()
    label.readLabel.mockResolvedValue(ocr(LABEL))
    const onSaved = renderFlow({ initial: { barcode: '3800123456789', source: 'manual' } })
    await user.click(screen.getByRole('button', { name: 'Choose from Photos' }))
    expect(label.pickPhoto).toHaveBeenCalledWith(false)
    await screen.findByRole('heading', { name: 'Check the label' })
    await user.type(screen.getByLabelText('Name'), 'Biscuits')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onSaved.mock.calls[0][0].barcode).toBe('3800123456789')
  })

  it('fills the saved food of an Open Food Facts product with no nutrients, without a duplicate', async () => {
    const user = userEvent.setup()
    const off = await foodsRepo.put({ name: 'Хляб', per100: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'off', incomplete: true, barcode: '3800000000001' })
    label.readLabel.mockResolvedValue(ocr(LABEL))
    const onSaved = renderFlow({ initial: off })
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    await screen.findByRole('heading', { name: 'Check the label' })
    expect(screen.getByLabelText('Name')).toHaveValue('Хляб')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onSaved.mock.calls[0][0].id).toBe(off.id)
    expect(await foodsRepo.all()).toHaveLength(1)
    expect((await foodsRepo.get(off.id))?.per100.kcal).toBe(363)
  })

  it('opens an empty form with a notice when nothing could be read', async () => {
    const user = userEvent.setup()
    label.readLabel.mockResolvedValue(ocr('~~ ..::\nil lI'))
    renderFlow()
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    expect(await screen.findByText("Couldn't read the label. Try again in better light, or type the values.")).toBeInTheDocument()
    expect(screen.getByLabelText('kcal')).toHaveValue('')
    expect(screen.getByLabelText('Fat')).toHaveValue('')
  })

  it('says so when the reader needs a connection the first time', async () => {
    const user = userEvent.setup()
    const onManual = vi.fn()
    label.readLabel.mockResolvedValue({ error: 'offline_first_use' })
    renderFlow({ onManual })
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    expect(await screen.findByText('The label reader needs a connection the first time. Enter it manually for now.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enter manually' }))
    expect(onManual).toHaveBeenCalled()
    expect(label.release).toHaveBeenCalled()
  })

  it('says so when the photo cannot be opened', async () => {
    const user = userEvent.setup()
    label.preprocess.mockRejectedValueOnce(new DOMException('bad', 'EncodingError'))
    renderFlow()
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    expect(await screen.findByText("Couldn't open that photo. Try another one.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeInTheDocument()
  })

  it('does nothing when the owner cancels the picker', async () => {
    const user = userEvent.setup()
    label.pickPhoto.mockResolvedValueOnce(null)
    renderFlow()
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    expect(label.preprocess).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeInTheDocument()
  })

  it('shows the full photo when the thumbnail is tapped', async () => {
    const user = userEvent.setup()
    label.readLabel.mockResolvedValue(ocr(LABEL))
    renderFlow()
    await user.click(screen.getByRole('button', { name: 'Take photo' }))
    await user.click(await screen.findByRole('button', { name: 'View the photo full size' }))
    const sheet = screen.getByRole('dialog', { name: 'Label photo' })
    expect(within(sheet).getByRole('img')).toHaveAttribute('src', 'blob:photo')
  })
})
