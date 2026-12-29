import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate } from '../../core/date'
import { lookupBarcode, type FoodDraft } from '../../core/off'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { resetDb } from '../../test/db'
import { nutrients, seedFood } from '../../test/seed'
import { ScanPage } from './ScanPage'

const CODE = '3800123456789'

vi.mock('./BarcodeScanner', () => ({
  BarcodeScanner: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected(CODE)}>
      Fake detect
    </button>
  ),
}))

vi.mock('../../core/off', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/off')>()),
  lookupBarcode: vi.fn(),
}))

const lookup = vi.mocked(lookupBarcode)

const oatsDraft: FoodDraft = {
  name: 'Rolled oats',
  nameOriginal: 'Овесени ядки',
  barcode: CODE,
  per100: nutrients(389, 13, 60, 7, 10),
  per: 'g',
  units: [{ label: 'serving', grams: 40 }],
  source: 'off',
}

beforeEach(async () => {
  await resetDb()
  lookup.mockReset()
})

type User = ReturnType<typeof userEvent.setup>

function renderScan() {
  render(
    <MemoryRouter initialEntries={['/scan']}>
      <Routes>
        <Route path="/" element={<p>Today page</p>} />
        <Route path="/scan" element={<ScanPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function scan(user: User) {
  await user.click(await screen.findByRole('button', { name: /Scan a barcode/ }))
  await user.click(await screen.findByRole('button', { name: 'Fake detect' }))
}

describe('ScanPage', () => {
  it('shows search, the scan tile and the manual fallback', async () => {
    renderScan()
    expect(screen.getByRole('heading', { name: 'Add food' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search your foods')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Scan a barcode/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Photo of label' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Enter manually' })).toBeEnabled()
  })

  it('keeps "Enter manually" visible while the camera is open', async () => {
    const user = userEvent.setup()
    renderScan()
    await user.click(screen.getByRole('button', { name: /Scan a barcode/ }))
    await screen.findByRole('button', { name: 'Fake detect' })
    const camera = screen.getByRole('dialog', { name: 'Scan a barcode' })
    expect(within(camera).getByRole('button', { name: 'Enter manually' })).toBeInTheDocument()
  })

  it('opens the portion sheet for a code already in the library, without the network', async () => {
    const user = userEvent.setup()
    await foodsRepo.put(oatsDraft)
    renderScan()
    await scan(user)
    expect(await screen.findByRole('dialog', { name: 'Add Rolled oats' })).toBeInTheDocument()
    expect(screen.getByText('From your foods')).toBeInTheDocument()
    expect(lookup).not.toHaveBeenCalled()
  })

  it('saves a found product to the library and opens the portion sheet', async () => {
    const user = userEvent.setup()
    lookup.mockResolvedValue({ status: 'found', draft: oatsDraft })
    renderScan()
    await scan(user)
    expect(await screen.findByRole('dialog', { name: 'Add Rolled oats' })).toBeInTheDocument()
    expect(screen.getByText('From the barcode, saved to your foods')).toBeInTheDocument()
    expect((await foodsRepo.byBarcode(CODE))?.name).toBe('Rolled oats')
  })

  it('asks to check an incomplete product before the portion sheet', async () => {
    const user = userEvent.setup()
    lookup.mockResolvedValue({ status: 'found', draft: { ...oatsDraft, incomplete: true } })
    renderScan()
    await scan(user)
    expect(await screen.findByText(/Check these values/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    expect(await screen.findByRole('dialog', { name: 'Add Rolled oats' })).toBeInTheDocument()
    expect((await foodsRepo.all())).toHaveLength(1)
    expect((await foodsRepo.byBarcode(CODE))?.incomplete).toBeUndefined()
  })

  it('opens the form with the barcode when the product is not found', async () => {
    const user = userEvent.setup()
    lookup.mockResolvedValue({ status: 'not_found' })
    renderScan()
    await scan(user)
    expect(await screen.findByText("Not in the food database. Enter it once and it's saved")).toBeInTheDocument()
    expect(screen.getByLabelText('Barcode')).toHaveValue(CODE)
  })

  it('opens the form with the barcode when offline', async () => {
    const user = userEvent.setup()
    lookup.mockResolvedValue({ status: 'offline' })
    renderScan()
    await scan(user)
    expect(await screen.findByText('No connection. Enter it manually')).toBeInTheDocument()
    expect(screen.getByLabelText('Barcode')).toHaveValue(CODE)
  })

  it('adds an ad-hoc entry to today and goes to Today when nothing is planned', async () => {
    const user = userEvent.setup()
    await foodsRepo.put(oatsDraft)
    renderScan()
    await scan(user)
    await user.click(await screen.findByRole('button', { name: 'Add 40 g to today' }))
    expect(await screen.findByText('Today page')).toBeInTheDocument()
    const log = await dayLogsRepo.get(localDate())
    expect(log?.entries.map((e) => [e.name, e.planned, e.items[0].grams])).toEqual([['Rolled oats', false, 40]])
  })

  it('asks which meal to add to when meals are planned', async () => {
    const user = userEvent.setup()
    const oats = await foodsRepo.put(oatsDraft)
    const milk = await seedFood('Milk', nutrients(60))
    const breakfast = await mealsRepo.put({ name: 'Breakfast', items: [{ foodId: milk.id, grams: 200 }] })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [breakfast.id] })
    renderScan()

    await user.type(screen.getByLabelText('Search your foods'), 'овес')
    await user.click(await screen.findByRole('button', { name: /Rolled oats/ }))
    await user.click(await screen.findByRole('button', { name: 'Add 40 g to today' }))
    const ask = await screen.findByRole('dialog', { name: 'Add to which meal?' })
    expect(within(ask).getByRole('button', { name: /Extra \(not planned\)/ })).toBeInTheDocument()
    await user.click(within(ask).getByRole('button', { name: /Breakfast/ }))

    expect(await screen.findByText('Today page')).toBeInTheDocument()
    const log = await dayLogsRepo.get(localDate())
    expect(log?.entries).toHaveLength(1)
    expect(log?.entries[0].items.map((i) => i.foodId)).toEqual([milk.id, oats.id])
  })

  it('enters a food by hand and then picks a portion', async () => {
    const user = userEvent.setup()
    renderScan()
    await user.click(screen.getByRole('button', { name: 'Enter manually' }))
    await user.type(screen.getByLabelText('Name'), 'Banana')
    await user.type(screen.getByLabelText('kcal'), '89')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    expect(await screen.findByRole('dialog', { name: 'Add Banana' })).toBeInTheDocument()
  })

  it('ignores a lookup that finishes after the user moved on', async () => {
    const user = userEvent.setup()
    let resolve!: (r: Awaited<ReturnType<typeof lookupBarcode>>) => void
    let signal: AbortSignal | undefined
    lookup.mockImplementation((_code, _fetch, s) => {
      signal = s
      return new Promise((r) => (resolve = r))
    })
    renderScan()
    await scan(user)
    const sheet = await screen.findByRole('dialog', { name: 'Looking up the barcode' })
    await user.click(within(sheet).getByRole('button', { name: 'Enter manually' }))
    expect(signal?.aborted).toBe(true)

    resolve({ status: 'found', draft: oatsDraft })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByRole('heading', { name: 'New food' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Add Rolled oats' })).not.toBeInTheDocument()
    expect(await foodsRepo.all()).toEqual([])
  })

  it('lists recent foods by when they were last eaten', async () => {
    const rice = await seedFood('Rice', nutrients(130))
    const banana = await seedFood('Banana', nutrients(89))
    await db.foods.update(banana.id, { updatedAt: Date.now() + 60_000 })
    await dayLogsRepo.put({
      date: localDate(),
      dayType: 'training',
      updatedAt: 0,
      entries: [
        { id: 'e1', name: 'Rice', planned: false, ticked: false, items: [{ itemId: 'i1', foodId: rice.id, foodName: 'Rice', grams: 100, per100: rice.per100 }] },
      ],
    })
    renderScan()
    await screen.findByText('Banana')
    const names = screen.getAllByRole('button', { name: /\/ 100 g/ }).map((b) => b.textContent)
    expect(names[0]).toMatch(/^Rice/)
    expect(names[1]).toMatch(/^Banana/)
  })
})

