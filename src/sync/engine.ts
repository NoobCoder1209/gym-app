import { db as defaultDb, type GymDb } from '../db/db'
import { getSession, markExpired, onSignOut, type SessionStatus } from './auth'
import { supabase } from './client'
import { applyRemote, keyOf, localRecords, type SyncRecord } from './records'
import { RemoteError, supabaseRemote, type PageKey, type Remote } from './remote'

export type SyncResult =
  | { status: 'ok'; pushed: number; pulled: number }
  | { status: 'off' | 'signed_out' | 'offline' | 'expired' }
  | { status: 'error'; message: string }

const PUSH_BATCH = 200
const PULL_PAGE = 500
/** Each pull starts this far before the cursor: a transaction that began earlier may commit later. */
const PULL_OVERLAP_MS = 5 * 60_000

/** Moves a timestamptz string back by `ms`. Microseconds beyond ms are dropped: it's a lower bound. */
function earlier(ts: string, ms: number): string {
  const t = Date.parse(ts.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isNaN(t) ? ts : new Date(t - ms).toISOString()
}

type Deps = {
  db: GymDb
  remote: () => Remote | null
  status: () => SessionStatus
  onExpired?: () => void
}

/** Forgets what was synced and where pulling stopped. Local data stays. */
export async function clearSyncState(db: GymDb = defaultDb): Promise<void> {
  await db.transaction('rw', db.syncMeta, db.syncState, async () => {
    await db.syncMeta.clear()
    await db.syncState.clear()
  })
}

/** Thrown inside a sync that a sign-out overtook, so it stops without writing sync state. */
class Cancelled extends Error {}

export function createSyncEngine({ db, remote, status, onExpired }: Deps) {
  let inflight: Promise<SyncResult> | null = null
  /** Bumped by `reset`; a sync started under an older generation must not write sync state. */
  let generation = 0

  function guard(gen: number): void {
    if (gen !== generation) throw new Cancelled()
  }

  async function pull(server: Remote, gen: number): Promise<number> {
    const cursor = (await db.syncState.get('pullCursor'))?.value
    const since = typeof cursor === 'string' ? earlier(cursor, PULL_OVERLAP_MS) : null
    let after: PageKey | null = null
    let pulled = 0
    for (;;) {
      const page = await server.pull({ since, after, limit: PULL_PAGE })
      guard(gen)
      if (page.length === 0) break
      pulled += await applyRemote(page, db)
      const last = page[page.length - 1]
      guard(gen)
      // The raw string keeps the server's microseconds.
      await db.syncState.put({ name: 'pullCursor', value: last.serverUpdatedAt })
      if (page.length < PULL_PAGE) break
      after = { serverUpdatedAt: last.serverUpdatedAt, kind: last.kind, id: last.id }
    }
    return pulled
  }

  async function push(server: Remote, gen: number): Promise<number> {
    const meta = new Map((await db.syncMeta.toArray()).map((m) => [m.key, m.updatedAt]))
    // Records the owner never touched (updatedAt 0: seeded day types, an untouched day) stay local.
    const pending = new Map<string, SyncRecord>()
    for (const r of await localRecords(db)) {
      if (r.updatedAt > 0 && meta.get(keyOf(r.kind, r.id)) !== r.updatedAt) pending.set(keyOf(r.kind, r.id), r)
    }
    const rows = [...pending.values()]
    let pushed = 0
    for (let i = 0; i < rows.length; i += PUSH_BATCH) {
      const batch = rows.slice(i, i + PUSH_BATCH)
      await server.push(batch)
      guard(gen)
      // Marks the value that was sent, not what is stored now: an edit made meanwhile is pushed next time.
      await db.syncMeta.bulkPut(batch.map((r) => ({ key: keyOf(r.kind, r.id), updatedAt: r.updatedAt })))
      pushed += batch.length
    }
    return pushed
  }

  async function run(pushOnly: boolean): Promise<SyncResult> {
    const server = remote()
    if (!server) return { status: 'off' }
    const s = status()
    if (s === 'off') return { status: 'off' }
    if (s === 'signed_out' || s === 'expired') return { status: s }
    const gen = generation
    try {
      // Pull first: on a new phone the server's data must land before anything local is pushed.
      const pulled = pushOnly ? 0 : await pull(server, gen)
      const pushed = await push(server, gen)
      guard(gen)
      await db.syncState.put({ name: 'lastSyncedAt', value: Date.now() })
      return { status: 'ok', pushed, pulled }
    } catch (e) {
      if (e instanceof Cancelled) return { status: 'signed_out' }
      if (e instanceof RemoteError) {
        if (e.reason === 'expired') {
          onExpired?.()
          return { status: 'expired' }
        }
        if (e.reason === 'offline') return { status: 'offline' }
        return { status: 'error', message: e.message }
      }
      if (e instanceof TypeError) return { status: 'offline' }
      return { status: 'error', message: e instanceof Error ? e.message : String(e) }
    }
  }

  /** One sync at a time: a call while one runs gets the running one. */
  function syncNow(opts: { pushOnly?: boolean } = {}): Promise<SyncResult> {
    if (!inflight) {
      inflight = run(Boolean(opts.pushOnly)).finally(() => {
        inflight = null
      })
    }
    return inflight
  }

  /**
   * For sign-out: stops a running sync from writing more sync state, waits for it, then forgets
   * what was synced and the pull cursor. Local data stays.
   */
  async function reset(): Promise<void> {
    generation++
    await inflight?.catch(() => {})
    await clearSyncState(db)
  }

  return { syncNow, reset }
}

const appRemote = supabase ? supabaseRemote(supabase) : null

/** The app's sync engine, on the app database and the configured Supabase project. */
export const appSync = createSyncEngine({
  db: defaultDb,
  remote: () => appRemote,
  status: () => getSession().status,
  onExpired: markExpired,
})

export const syncNow = appSync.syncNow

onSignOut(() => appSync.reset())
