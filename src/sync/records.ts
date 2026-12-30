import { Dexie, type Table } from 'dexie'
import { isValidRecord } from '../db/validate'
import { db as defaultDb, type GymDb } from '../db/db'
import { followTodayTargets } from '../db/followToday'
import type { DayType } from '../core/types'
import { emitRemoteChanges } from './events'
import { notifyLocalChange, SYNC_SOURCE } from './signal'

export type RecordKind = 'food' | 'meal' | 'dayType' | 'dayLog' | 'session' | 'schedule'
export type SyncRecord = { kind: RecordKind; id: string; data: unknown; updatedAt: number }

export const RECORD_KINDS: RecordKind[] = ['food', 'meal', 'dayType', 'dayLog', 'session', 'schedule']

export const keyOf = (kind: RecordKind, id: string) => `${kind}:${id}`

type Stored = { updatedAt: number } & Record<string, unknown>

function tableOf(db: GymDb, kind: RecordKind): Table<Stored, string> {
  const t = {
    food: db.foods,
    meal: db.meals,
    dayType: db.dayTypes,
    dayLog: db.dayLogs,
    session: db.sessions,
    schedule: db.schedule,
  }[kind]
  return t as unknown as Table<Stored, string>
}

/** The key field of each kind: day logs are keyed by date. */
export const keyField = (kind: RecordKind) => (kind === 'dayLog' ? 'date' : 'id')


/** Every local record, soft-deleted ones included. */
export async function localRecords(db: GymDb = defaultDb): Promise<SyncRecord[]> {
  const out: SyncRecord[] = []
  for (const kind of RECORD_KINDS) {
    const field = keyField(kind)
    for (const row of await tableOf(db, kind).toArray()) {
      out.push({ kind, id: String(row[field]), data: row, updatedAt: row.updatedAt })
    }
  }
  return out
}

/** JSON with sorted keys: Postgres jsonb reorders keys, so plain JSON.stringify can't compare. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${stableJson(x)}`).join(',')}}`
  }
  return JSON.stringify(v)
}

const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b)

/**
 * Writes remote records that win over the local copy, in one transaction:
 * - no local copy, or the remote `updatedAt` is newer (an untouched local record has 0, so any
 *   real remote copy beats it), or
 * - a tie where the data differs (the server keeps its copy on a tie, so the device follows).
 * Written records are marked synced at the remote `updatedAt`. Records that fail validation are
 * skipped. Returns how many were written and tells open screens which ones.
 */
export async function applyRemote(recs: SyncRecord[], db: GymDb = defaultDb): Promise<number> {
  const changed: string[] = []
  const dayTypes: DayType[] = []
  let restamped = false
  await db.transaction('rw', [db.foods, db.meals, db.dayTypes, db.dayLogs, db.sessions, db.schedule, db.syncMeta, db.syncState], async () => {
    const tx = Dexie.currentTransaction as unknown as { source?: string }
    tx.source = SYNC_SOURCE
    for (const r of recs) {
      if (!RECORD_KINDS.includes(r.kind) || typeof r.updatedAt !== 'number') continue
      const field = keyField(r.kind)
      const data = { ...(r.data as Record<string, unknown>), [field]: r.id, updatedAt: r.updatedAt }
      if (!isValidRecord(r.kind, data)) {
        console.warn('Skipped an invalid synced record', r.kind, r.id)
        continue
      }
      const table = tableOf(db, r.kind)
      const local = await table.get(r.id)
      const wins = !local || r.updatedAt > local.updatedAt || (r.updatedAt === local.updatedAt && !same(local, data))
      if (!wins) continue
      await table.put(data as Stored)
      await db.syncMeta.put({ key: keyOf(r.kind, r.id), updatedAt: r.updatedAt })
      changed.push(keyOf(r.kind, r.id))
      if (r.kind === 'dayType') dayTypes.push(data as unknown as DayType)
    }
    // After the whole batch (today's log may be in it too): today follows its day type's targets.
    for (const d of dayTypes) if (await followTodayTargets(d, db)) restamped = true
  })
  // A restamped today is this device's edit, and this transaction is marked as sync's: ask for a push.
  if (restamped) notifyLocalChange()
  emitRemoteChanges(changed)
  return changed.length
}
