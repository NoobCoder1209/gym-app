import { describe, expect, it } from 'vitest'
import {
  addAdhoc,
  addToEntry,
  buildDayLog,
  removeEntry,
  replaceEntry,
  setEntryAmounts,
  setEntryGrams,
  refreshSession,
  setTodaySession,
  switchDayType,
  toggleEntry,
  toggleExercise,
} from './day'
import { dayTotals } from './nutrition'
import type { DayType, Food, Meal, Nutrients, TrainingSession } from './types'

const n = (kcal: number): Nutrients => ({ kcal, protein: 0, carbs: 0, fat: 0, fibre: 0 })

const food = (id: string, kcal: number, extra: Partial<Food> = {}): Food => ({
  id,
  name: id,
  per100: n(kcal),
  per: 'g',
  units: [],
  source: 'manual',
  updatedAt: 0,
  ...extra,
})

const meal = (id: string, items: [string, number][], extra: Partial<Meal> = {}): Meal => ({
  id,
  name: id,
  items: items.map(([foodId, grams]) => ({ foodId, grams })),
  updatedAt: 0,
  ...extra,
})

const dayType = (id: 'training' | 'rest', mealIds: string[]): DayType => ({
  id,
  targets: n(id === 'training' ? 2400 : 2100),
  mealIds,
  updatedAt: 0,
})

const oats = food('oats', 400)
const rice = food('rice', 130)
const chicken = food('chicken', 165)
const yogurt = food('yogurt', 100)
const foods = new Map([oats, rice, chicken, yogurt].map((f) => [f.id, f]))

const breakfast = meal('breakfast', [['oats', 100]])
const lunch = meal('lunch', [
  ['rice', 200],
  ['chicken', 150],
])
const snack = meal('snack', [['yogurt', 200]])
const restLunch = meal('rest-lunch', [['chicken', 200]])
const meals = [breakfast, lunch, snack, restLunch]

const training = dayType('training', ['breakfast', 'lunch', 'snack'])
const rest = dayType('rest', ['breakfast', 'rest-lunch'])

describe('buildDayLog', () => {
  it('makes one planned, unticked entry per default meal, in order', () => {
    const log = buildDayLog('2026-12-30', training, meals, foods)
    expect(log.date).toBe('2026-12-30')
    expect(log.dayType).toBe('training')
    expect(log.entries.map((e) => [e.name, e.planned, e.ticked, e.sourceMealId])).toEqual([
      ['breakfast', true, false, 'breakfast'],
      ['lunch', true, false, 'lunch'],
      ['snack', true, false, 'snack'],
    ])
    expect(log.entries[1].items.map((i) => [i.foodName, i.grams, i.per100.kcal])).toEqual([
      ['rice', 200, 130],
      ['chicken', 150, 165],
    ])
    expect(new Set(log.entries.flatMap((e) => e.items.map((i) => i.itemId))).size).toBe(4)
  })

  it('snapshots items, so later meal or food edits do not change the log', () => {
    const editableLunch = meal('lunch', [['rice', 200]])
    const editableRice = food('rice', 130)
    const log = buildDayLog('2026-12-30', dayType('training', ['lunch']), [editableLunch], new Map([['rice', editableRice]]))
    editableLunch.items[0].grams = 999
    editableRice.per100.kcal = 999
    expect(log.entries[0].items[0].grams).toBe(200)
    expect(log.entries[0].items[0].per100.kcal).toBe(130)
  })

  it('skips missing or deleted meals and foods', () => {
    const deletedMeal = meal('gone', [['rice', 100]], { deletedAt: 1 })
    const withMissingFood = meal('mixed', [
      ['rice', 100],
      ['nope', 50],
      ['old', 50],
    ])
    const old = food('old', 50, { deletedAt: 1 })
    const log = buildDayLog(
      '2026-12-30',
      dayType('training', ['gone', 'missing', 'mixed']),
      [deletedMeal, withMissingFood],
      new Map([
        ['rice', rice],
        ['old', old],
      ]),
    )
    expect(log.entries.map((e) => e.name)).toEqual(['mixed'])
    expect(log.entries[0].items.map((i) => i.foodId)).toEqual(['rice'])
  })
})

describe('day edits', () => {
  const base = () => buildDayLog('2026-12-30', training, meals, foods)

  it('toggleEntry ticks and unticks', () => {
    const log = base()
    const id = log.entries[0].id
    const ticked = toggleEntry(log, id)
    expect(ticked.entries[0].ticked).toBe(true)
    expect(log.entries[0].ticked).toBe(false)
    expect(toggleEntry(ticked, id).entries[0].ticked).toBe(false)
  })

  it('addAdhoc adds an unplanned entry named after the food, counted as eaten', () => {
    const log = addAdhoc(base(), yogurt, 150)
    const e = log.entries.at(-1)!
    expect(e.planned).toBe(false)
    expect(e.name).toBe('yogurt')
    expect(e.items[0].grams).toBe(150)
    expect(dayTotals(log).eaten.kcal).toBe(150)
  })

  it('addToEntry appends a food to a planned entry', () => {
    const log = base()
    const next = addToEntry(log, log.entries[0].id, yogurt, 50)
    expect(next.entries[0].items.map((i) => i.foodId)).toEqual(['oats', 'yogurt'])
    expect(next.entries).toHaveLength(3)
  })

  it('setEntryGrams changes one item and the totals', () => {
    const log = base()
    const lunchEntry = log.entries[1]
    const next = setEntryGrams(log, lunchEntry.id, lunchEntry.items[0].itemId, 250)
    expect(next.entries[1].items.map((i) => i.grams)).toEqual([250, 150])
    expect(dayTotals(next).planned.kcal - dayTotals(log).planned.kcal).toBeCloseTo(65)
  })

  it('replaceEntry swaps a planned meal, keeps planned and resets ticked', () => {
    const start = base()
    const ticked = toggleEntry(start, start.entries[0].id)
    expect(dayTotals(ticked).eaten.kcal).toBe(400)

    const swapped = replaceEntry(ticked, start.entries[0].id, snack, foods)
    const e = swapped.entries[0]
    expect(e.name).toBe('snack')
    expect(e.sourceMealId).toBe('snack')
    expect(e.planned).toBe(true)
    expect(e.ticked).toBe(false)
    expect(dayTotals(swapped).eaten.kcal).toBe(0)
    expect(dayTotals(swapped).planned.kcal).toBe(dayTotals(start).planned.kcal - 400 + 200)
  })

  it('removeEntry drops an entry', () => {
    const log = addAdhoc(base(), yogurt, 100)
    expect(removeEntry(log, log.entries.at(-1)!.id).entries).toHaveLength(3)
  })
})

describe('switchDayType', () => {
  it('keeps ticked and ad-hoc entries and replaces the rest with rest-day meals', () => {
    let log = buildDayLog('2026-12-30', training, meals, foods)
    log = toggleEntry(log, log.entries[0].id) // breakfast eaten
    log = addAdhoc(log, yogurt, 100) // ad-hoc snack

    const next = switchDayType(log, rest, true, meals, foods)
    expect(next.dayType).toBe('rest')
    expect(next.entries.map((e) => [e.name, e.planned, e.ticked])).toEqual([
      ['breakfast', true, true],
      ['yogurt', false, false],
      ['rest-lunch', true, false],
    ])
  })

  it('without swapping meals only changes the day type', () => {
    const log = buildDayLog('2026-12-30', training, meals, foods)
    const next = switchDayType(log, rest, false, meals, foods)
    expect(next.dayType).toBe('rest')
    expect(next.entries).toEqual(log.entries)
  })
})

describe('review fixes', () => {
  const base = () => buildDayLog('2026-12-30', training, meals, foods)

  it('adding a food to an unticked planned meal ticks it, so it counts now', () => {
    const log = base()
    const next = addToEntry(log, log.entries[2].id, oats, 50)
    expect(next.entries[2].ticked).toBe(true)
    expect(next.entries[2].edited).toBe(true)
    expect(dayTotals(next).eaten.kcal).toBe(200 + 200)
  })

  it('a meal with an added food survives a swap to rest-day meals', () => {
    const log = base()
    const next = switchDayType(addToEntry(log, log.entries[2].id, oats, 50), rest, true, meals, foods)
    expect(next.entries.map((e) => e.name)).toEqual(['snack', 'breakfast', 'rest-lunch'])
  })

  it('setEntryGrams and replaceEntry mark the entry edited, and edited entries survive a swap', () => {
    const log = base()
    const lunchEntry = log.entries[1]
    const changed = setEntryGrams(log, lunchEntry.id, lunchEntry.items[0].itemId, 250)
    expect(changed.entries[1].edited).toBe(true)
    const replaced = replaceEntry(log, log.entries[2].id, restLunch, foods)
    expect(replaced.entries[2].edited).toBe(true)

    const swapped = switchDayType(changed, rest, true, meals, foods)
    expect(swapped.entries.map((e) => [e.name, e.ticked])).toEqual([
      ['lunch', false],
      ['breakfast', false],
      ['rest-lunch', false],
    ])
  })

  it('setEntryAmounts changes several items at once', () => {
    const log = base()
    const e = log.entries[1]
    const next = setEntryAmounts(
      log,
      e.id,
      new Map([
        [e.items[0].itemId, 100],
        [e.items[1].itemId, 50],
      ]),
    )
    expect(next.entries[1].items.map((i) => i.grams)).toEqual([100, 50])
    expect(next.entries[1].edited).toBe(true)
  })

  it('setEntryAmounts with unchanged amounts does not mark the entry edited', () => {
    const log = base()
    const e = log.entries[1]
    const same = new Map(e.items.map((i) => [i.itemId, i.grams] as [string, number]))
    expect(setEntryAmounts(log, e.id, same).entries[1].edited).toBeFalsy()
  })
})

describe('the day and its training session', () => {
  const back = (): TrainingSession => ({
    id: 'back',
    name: 'Back',
    exercises: [
      { id: 'e1', name: 'Row', sets: 4, reps: 8 },
      { id: 'e2', name: 'Pulldown', sets: 3, reps: 10 },
    ],
    updatedAt: 1,
  })

  it('buildDayLog snapshots the session; editing the session later leaves the day alone', () => {
    const session = back()
    const log = buildDayLog('2026-12-29', training, meals, foods, session)
    expect(log.session?.name).toBe('Back')
    expect(log.session?.exercises.map((e) => [e.name, e.done])).toEqual([
      ['Row', false],
      ['Pulldown', false],
    ])
    session.name = 'Back and biceps'
    session.exercises.push({ id: 'e3', name: 'Curl', sets: 3, reps: 12 })
    expect(log.session?.name).toBe('Back')
    expect(log.session?.exercises).toHaveLength(2)
    expect(buildDayLog('2026-12-30', rest, meals, foods, null).session).toBeUndefined()
  })

  it('setTodaySession(null) makes the day a rest day with no session', () => {
    const log = buildDayLog('2026-12-29', training, meals, foods, back())
    const next = setTodaySession(log, null, rest, meals, foods, true)
    expect(next.dayType).toBe('rest')
    expect(next.session).toBeUndefined()
    expect(next.entries.map((e) => e.name)).toEqual(['breakfast', 'rest-lunch'])
  })

  it('setTodaySession with a session makes it a training day with that session', () => {
    const log = buildDayLog('2026-12-30', rest, meals, foods, null)
    const next = setTodaySession(log, back(), training, meals, foods, false)
    expect(next.dayType).toBe('training')
    expect(next.session?.sessionId).toBe('back')
    expect(next.entries).toEqual(log.entries)
  })

  it('switching to rest drops a session nobody started, and keeps one that was started', () => {
    const log = buildDayLog('2026-12-29', training, meals, foods, back())
    expect(switchDayType(log, rest, false, meals, foods).session).toBeUndefined()
    const started = { ...log, session: { ...log.session!, exercises: log.session!.exercises.map((e, i) => ({ ...e, done: i === 0 })) } }
    expect(switchDayType(started, rest, false, meals, foods).session?.exercises[0].done).toBe(true)
  })
})

describe('the gym checklist', () => {
  const session = (exercises: [string, string][], name = 'Back'): TrainingSession => ({
    id: 'back',
    name,
    exercises: exercises.map(([id, n]) => ({ id, name: n, sets: 3, reps: 10 })),
    updatedAt: 1,
  })
  const base = () =>
    buildDayLog('2026-12-29', training, meals, foods, session([['a', 'Row'], ['b', 'Pulldown'], ['c', 'Deadlift']]))

  it('toggleExercise ticks and unticks one exercise', () => {
    const log = toggleExercise(base(), 'b')
    expect(log.session?.exercises.map((e) => e.done)).toEqual([false, true, false])
    expect(toggleExercise(log, 'b').session?.exercises[1].done).toBe(false)
  })

  it('refreshSession keeps done exercises, follows the new order, drops removed undone ones, appends new ones', () => {
    let log = toggleExercise(base(), 'a') // Row done
    log = toggleExercise(log, 'c') // Deadlift done
    const edited = session(
      [
        ['b', 'Lat pulldown'],
        ['a', 'Barbell row'],
        ['d', 'Face pull'],
      ],
      'Back day',
    )
    // Deadlift (c) was removed from the session but is done: it stays, at the end. Nothing undone was removed here.
    const next = refreshSession(log, edited)
    expect(next.session?.name).toBe('Back day')
    expect(next.session?.exercises.map((e) => [e.id, e.name, e.done])).toEqual([
      ['b', 'Lat pulldown', false],
      ['a', 'Row', true],
      ['d', 'Face pull', false],
      ['c', 'Deadlift', true],
    ])
  })

  it('refreshSession drops a removed exercise that was not done', () => {
    const next = refreshSession(base(), session([['a', 'Row']]))
    expect(next.session?.exercises.map((e) => e.id)).toEqual(['a'])
  })
})

describe('targets snapshot', () => {
  it('buildDayLog copies the day type\'s targets into the day', () => {
    const log = buildDayLog('2026-12-30', training, meals, foods)
    expect(log.targets).toEqual(training.targets)
    expect(log.targets).not.toBe(training.targets)
  })

  it('switchDayType and setTodaySession take the new day type\'s targets', () => {
    const log = buildDayLog('2026-12-30', training, meals, foods)
    expect(switchDayType(log, rest, false, meals, foods).targets).toEqual(rest.targets)
    expect(switchDayType(log, rest, true, meals, foods).targets).toEqual(rest.targets)
    const back: TrainingSession = { id: 's', name: 'Back', exercises: [], updatedAt: 0 }
    expect(setTodaySession(switchDayType(log, rest, false, meals, foods), back, training, meals, foods, true).targets).toEqual(training.targets)
    expect(setTodaySession(log, null, rest, meals, foods, true).targets).toEqual(rest.targets)
  })
})
