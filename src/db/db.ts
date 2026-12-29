import { Dexie, type EntityTable } from 'dexie'
import type { DayLog, DayType, Food, Meal } from '../core/types'

export class GymDb extends Dexie {
  foods!: EntityTable<Food, 'id'>
  meals!: EntityTable<Meal, 'id'>
  dayTypes!: EntityTable<DayType, 'id'>
  dayLogs!: EntityTable<DayLog, 'date'>

  constructor(name = 'gym') {
    super(name)
    // Names are searched in JS (the library is small), so they are not indexed.
    this.version(1).stores({
      foods: 'id, barcode, updatedAt',
      meals: 'id, updatedAt',
      dayTypes: 'id',
      dayLogs: 'date',
    })
  }
}

export const db = new GymDb()
