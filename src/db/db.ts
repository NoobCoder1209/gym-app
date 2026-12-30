import { Dexie, type EntityTable, type Transaction } from 'dexie'
import { DEFAULT_TARGETS } from '../core/defaults'
import { notifyLocalChange, SYNC_SOURCE } from '../sync/signal'
import type { DayLog, DayType, Food, Meal, TrainingSession, WeekSchedule } from '../core/types'

export type SyncMeta = { key: string; updatedAt: number }
export type SyncStateRow = { name: string; value: string | number }

/** Defaults shipped in Plan 1 (v0 builds) before kcal was calculated from the macros. */
const OLD_DEFAULT_TARGETS: Partial<Record<DayType['id'], DayType['targets']>> = {
  training: { kcal: 2400, protein: 160, carbs: 280, fat: 70, fibre: 30 },
  rest: { kcal: 2100, protein: 160, carbs: 205, fat: 70, fibre: 30 },
}

export class GymDb extends Dexie {
  foods!: EntityTable<Food, 'id'>
  meals!: EntityTable<Meal, 'id'>
  dayTypes!: EntityTable<DayType, 'id'>
  dayLogs!: EntityTable<DayLog, 'date'>
  sessions!: EntityTable<TrainingSession, 'id'>
  /** One record, id 'week'. */
  schedule!: EntityTable<WeekSchedule, 'id'>
  /** `kind:id` -> the updatedAt last pushed to or pulled from the server. */
  syncMeta!: EntityTable<SyncMeta, 'key'>
  /** Named values for sync: `pullCursor`, `lastSyncedAt`. */
  syncState!: EntityTable<SyncStateRow, 'name'>

  constructor(name = 'gym') {
    super(name)
    // Names are searched in JS (the library is small), so they are not indexed.
    this.version(1).stores({
      foods: 'id, barcode, updatedAt',
      meals: 'id, updatedAt',
      dayTypes: 'id',
      dayLogs: 'date',
    })
    // Plan 2: sync bookkeeping. The four existing tables are unchanged.
    this.version(2)
      .stores({
        syncMeta: 'key',
        syncState: 'name',
      })
      .upgrade(async (tx) => {
        // Plan 1 stamped records the owner never edited (seeded day types, days the app built)
        // with real times. Sync treats `updatedAt: 0` as "never edited", so reset them: otherwise
        // a freshly upgraded device could overwrite real edits made on another one.
        await tx
          .table<DayLog, string>('dayLogs')
          .toCollection()
          .modify((l) => {
            if (!l.touched) l.updatedAt = 0
          })
        await tx
          .table<DayType, string>('dayTypes')
          .toCollection()
          .modify((d) => {
            // Today's defaults, or the ones Plan 1 shipped before kcal followed the macros.
            const candidates = [DEFAULT_TARGETS[d.id], OLD_DEFAULT_TARGETS[d.id]].filter((t) => t !== undefined)
            const isDefault =
              d.mealIds.length === 0 &&
              !d.kcalManual &&
              candidates.some((defaults) =>
                (Object.keys(defaults) as (keyof typeof defaults)[]).every((k) => d.targets[k] === defaults[k]),
              )
            if (isDefault) d.updatedAt = 0
          })
      })

    // Plan 3: training sessions and the weekly schedule.
    this.version(3)
      .stores({
        sessions: 'id, updatedAt',
        schedule: 'id',
      })
      .upgrade(async (tx) => {
        // Older builds skipped records of kinds they didn't know (session, schedule) yet moved the
        // pull cursor past them. Forgetting the cursor forces one full pull, which is idempotent.
        await tx.table('syncState').delete('pullCursor')
      })

    // Any write to the synced tables, by any code path, schedules a push. Writes made by sync
    // itself (applyRemote marks its transaction) don't.
    const changed = (tx: Transaction) => {
      if ((tx as unknown as { source?: string }).source !== SYNC_SOURCE) notifyLocalChange()
    }
    for (const table of [this.foods, this.meals, this.dayTypes, this.dayLogs, this.sessions, this.schedule] as unknown as Dexie.Table[]) {
      table.hook('creating', (_key, _obj, tx) => changed(tx))
      table.hook('updating', (_mods, _key, _obj, tx) => changed(tx))
      table.hook('deleting', (_key, _obj, tx) => changed(tx))
    }
  }
}

export const db = new GymDb()
