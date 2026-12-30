import { keyOf, type RecordKind, type SyncRecord } from '../sync/records'
import type { PageKey, Remote, RemoteRow } from '../sync/remote'

/** "2026-12-30T10:00:00.123456+00:00", the shape PostgREST returns for timestamptz. */
export function serverTime(micros: number): string {
  const ms = Math.floor(micros / 1000)
  const iso = new Date(ms).toISOString() // ...T10:00:00.123Z
  return `${iso.slice(0, 23)}${String(micros % 1000).padStart(3, '0')}+00:00`
}

/** Microseconds of a timestamptz string in either the PostgREST shape or `toISOString()`. */
export function micros(ts: string): number {
  const m = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/.exec(ts)
  if (!m) throw new Error(`bad timestamp ${ts}`)
  const frac = (m[2] ?? '').padEnd(6, '0').slice(0, 6)
  return Date.parse(`${m[1]}.${frac.slice(0, 3)}${m[3]}`) * 1000 + Number(frac.slice(3))
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * In-memory stand-in for the Supabase `records` table and `push_records` function: newer
 * `updated_at` wins (a tie keeps the server copy), every row written in one push gets the same
 * server time (Postgres `now()` is the transaction time), and pulls page by keyset on
 * (server_updated_at, kind, id).
 */
export class FakeServer {
  rows = new Map<string, RemoteRow>()
  /** Server clock in microseconds; each push moves it forward. */
  clock = Date.UTC(2026, 11, 30, 10) * 1000
  pushes: SyncRecord[][] = []
  pulls = 0
  /** Throw on the nth push / pull call (1-based). */
  failPush?: { call: number; error: unknown }
  failPull?: { call: number; error: unknown }
  /** Runs after the nth pull call returns its page, e.g. to change a row between pages. */
  afterPull?: (call: number) => void
  /** Makes push wait until the returned promise resolves. */
  pushGate?: Promise<void>

  /** Puts a row as if another device had pushed it at the given server time. */
  seed(rec: SyncRecord, at = this.tick()): void {
    this.rows.set(keyOf(rec.kind, rec.id), { ...rec, data: structuredClone(rec.data), serverUpdatedAt: serverTime(at) })
  }

  tick(by = 1000): number {
    this.clock += by
    return this.clock
  }

  get(kind: RecordKind, id: string): RemoteRow | undefined {
    return this.rows.get(keyOf(kind, id))
  }

  remote(): Remote {
    return {
      push: async (rows) => {
        this.pushes.push(rows)
        if (this.failPush?.call === this.pushes.length) throw this.failPush.error
        if (this.pushGate) await this.pushGate
        const at = this.tick()
        for (const r of rows) {
          const existing = this.get(r.kind, r.id)
          if (existing && existing.updatedAt >= r.updatedAt) continue
          this.seed(r, at)
        }
      },
      pull: async ({ since, after, limit }) => {
        this.pulls++
        const call = this.pulls
        if (this.failPull?.call === call) throw this.failPull.error
        const key = (r: RemoteRow | PageKey) => [micros(r.serverUpdatedAt), r.kind, r.id] as const
        const page = [...this.rows.values()]
          .filter((r) => since === null || micros(r.serverUpdatedAt) >= micros(since))
          .filter((r) => {
            if (!after) return true
            const [t, k, i] = key(r)
            const [at, ak, ai] = key(after)
            return t > at || (t === at && (cmp(k, ak) > 0 || (k === ak && cmp(i, ai) > 0)))
          })
          .sort((a, b) => {
            const [ta, ka, ia] = key(a)
            const [tb, kb, ib] = key(b)
            return ta - tb || cmp(ka, kb) || cmp(ia, ib)
          })
          .slice(0, limit)
          .map((r) => ({ ...r, data: structuredClone(r.data) }))
        this.afterPull?.(call)
        return page
      },
      listAll: async () => [...this.rows.values()].map(({ kind, id, data, updatedAt }) => ({ kind, id, data: structuredClone(data), updatedAt })),
    }
  }
}
