import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionsRepo } from '../../db/sessions'
import { resetDb } from '../../test/db'
import { SessionEditor } from './SessionEditor'
import { SessionEditPage, SessionListPage } from './SessionList'

beforeEach(resetDb)

type User = ReturnType<typeof userEvent.setup>

async function addExercise(user: User, n: number, name: string, sets: string, reps: string) {
  await user.click(screen.getByRole('button', { name: 'Add exercise' }))
  await user.type(screen.getByLabelText(`Exercise ${n} name`), name)
  const s = screen.getByLabelText(`Exercise ${n} sets`)
  await user.clear(s)
  await user.type(s, sets)
  const r = screen.getByLabelText(`Exercise ${n} reps`)
  await user.clear(r)
  await user.type(r, reps)
}

describe('SessionEditor', () => {
  it('saves a session with three exercises, in the order shown', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    render(<SessionEditor onSaved={onSaved} />)
    await user.type(screen.getByLabelText('Name'), 'Back')
    await addExercise(user, 1, 'Lat pulldown', '4', '10')
    await addExercise(user, 2, 'Barbell row', '4', '8')
    await addExercise(user, 3, 'Deadlift', '3', '5')
    await user.click(screen.getByRole('button', { name: 'Move Deadlift up' }))
    await user.click(screen.getByRole('button', { name: 'Save session' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())

    const [saved] = await sessionsRepo.all()
    expect(saved.name).toBe('Back')
    expect(saved.exercises.map((e) => [e.name, e.sets, e.reps])).toEqual([
      ['Lat pulldown', 4, 10],
      ['Deadlift', 3, 5],
      ['Barbell row', 4, 8],
    ])
  })

  it('keeps exercise ids through edits and reordering', async () => {
    const user = userEvent.setup()
    const back = await sessionsRepo.put({
      name: 'Back',
      exercises: [
        { id: 'x1', name: 'Row', sets: 4, reps: 8 },
        { id: 'x2', name: 'Pulldown', sets: 3, reps: 10 },
      ],
    })
    render(<SessionEditor session={back} onSaved={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Move Pulldown up' }))
    await user.clear(screen.getByLabelText('Exercise 2 name'))
    await user.type(screen.getByLabelText('Exercise 2 name'), 'Barbell row')
    await user.click(screen.getByRole('button', { name: 'Save session' }))
    await vi.waitFor(async () => expect((await sessionsRepo.get(back.id))?.exercises.map((e) => [e.id, e.name])).toEqual([
      ['x2', 'Pulldown'],
      ['x1', 'Barbell row'],
    ]))
  })

  it.each([
    ['0', '10'],
    ['21', '10'],
    ['3', '0'],
    ['3', '101'],
    ['2,5', '10'],
    ['', '10'],
  ])('disables Save for %s sets × %s reps', async (sets, reps) => {
    const user = userEvent.setup()
    render(<SessionEditor onSaved={() => {}} />)
    await user.type(screen.getByLabelText('Name'), 'Back')
    await addExercise(user, 1, 'Row', '3', '10')
    expect(screen.getByRole('button', { name: 'Save session' })).toBeEnabled()
    const s = screen.getByLabelText('Exercise 1 sets')
    await user.clear(s)
    if (sets) await user.type(s, sets)
    const r = screen.getByLabelText('Exercise 1 reps')
    await user.clear(r)
    await user.type(r, reps)
    expect(screen.getByRole('button', { name: 'Save session' })).toBeDisabled()
  })

  it('removes an exercise', async () => {
    const user = userEvent.setup()
    render(<SessionEditor onSaved={() => {}} />)
    await addExercise(user, 1, 'Row', '3', '10')
    await user.click(screen.getByRole('button', { name: 'Remove Row' }))
    expect(screen.queryByLabelText('Exercise 1 name')).not.toBeInTheDocument()
  })
})

describe('Training sessions pages', () => {
  it('lists sessions with their exercise count', async () => {
    await sessionsRepo.put({ name: 'Back', exercises: [{ id: 'a', name: 'Row', sets: 3, reps: 10 }] })
    render(
      <MemoryRouter>
        <SessionListPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Back')).toBeInTheDocument()
    expect(screen.getByText('1 exercise')).toBeInTheDocument()
  })

  it('asks before deleting a session', async () => {
    const user = userEvent.setup()
    const back = await sessionsRepo.put({ name: 'Back', exercises: [] })
    render(
      <MemoryRouter initialEntries={[`/plan/sessions/${back.id}`]}>
        <Routes>
          <Route path="/plan/sessions/:id" element={<SessionEditPage />} />
          <Route path="/plan/sessions" element={<p>Sessions list</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: 'Delete session' }))
    const sheet = screen.getByRole('dialog', { name: 'Delete Back?' })
    expect(within(sheet).getByText('Days already logged keep it.')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Sessions list')).toBeInTheDocument()
    expect(await sessionsRepo.all()).toEqual([])
  })
})

describe('SessionEditor focus', () => {
  it('keeps focus when a move button becomes disabled', async () => {
    const user = userEvent.setup()
    const back = await sessionsRepo.put({
      name: 'Back',
      exercises: [
        { id: 'x1', name: 'Row', sets: 4, reps: 8 },
        { id: 'x2', name: 'Pulldown', sets: 3, reps: 10 },
      ],
    })
    render(<SessionEditor session={back} onSaved={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Move Pulldown up' }))
    // Pulldown is now first, so its "up" button is disabled: focus moves to its "down" button.
    expect(screen.getByRole('button', { name: 'Move Pulldown up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Pulldown down' })).toHaveFocus()
  })
})

describe('SessionEditor focus in the middle of the list', () => {
  it('puts focus back on the moved row after React reorders it', async () => {
    const back = await sessionsRepo.put({
      name: 'Back',
      exercises: [
        { id: 'x1', name: 'Row', sets: 4, reps: 8 },
        { id: 'x2', name: 'Pulldown', sets: 3, reps: 10 },
        { id: 'x3', name: 'Deadlift', sets: 3, reps: 5 },
      ],
    })
    render(<SessionEditor session={back} onSaved={() => {}} />)
    // Real browsers drop focus when React moves a row's DOM nodes; jsdom keeps it. So check that
    // the editor explicitly focuses the same button on the moved row.
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    fireEvent.click(screen.getByRole('button', { name: 'Move Row down' }))
    expect(screen.getByLabelText('Exercise 2 name')).toHaveValue('Row')
    expect(focus.mock.contexts).toContain(screen.getByRole('button', { name: 'Move Row down' }))

    focus.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Move Deadlift up' }))
    expect(screen.getByLabelText('Exercise 2 name')).toHaveValue('Deadlift')
    expect(focus.mock.contexts).toContain(screen.getByRole('button', { name: 'Move Deadlift up' }))
    focus.mockRestore()
  })
})
