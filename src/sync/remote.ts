import type { SupabaseClient } from '@supabase/supabase-js'
import type { RecordKind, SyncRecord } from './records'

/** A record as stored on the server, with the server's write time (raw timestamptz string). */
export type RemoteRow = SyncRecord & { serverUpdatedAt: string }
/** Keyset position for paging: the last row of the previous page. */
export type PageKey = { serverUpdatedAt: string; kind: RecordKind; id: string }

/** What the sync engine needs from the server. The Supabase version is below; tests use a fake. */
export type Remote = {
  push(rows: SyncRecord[]): Promise<void>
  /** Rows with server time ≥ `since`, after `after` in (server_updated_at, kind, id) order. */
  pull(opts: { since: string | null; after: PageKey | null; limit: number }): Promise<RemoteRow[]>
  /** Every row (for a restore that must replace the server's data). */
  listAll(): Promise<SyncRecord[]>
}

export type RemoteFailure = 'offline' | 'expired' | 'error'

export class RemoteError extends Error {
  readonly reason: RemoteFailure
  constructor(reason: RemoteFailure, message: string) {
    super(message)
    this.name = 'RemoteError'
    this.reason = reason
  }
}

type PostgrestFailure = { error: { code?: string; message?: string } | null; status: number }

function failure({ error, status }: PostgrestFailure): RemoteError {
  const message = error?.message ?? `HTTP ${status}`
  // postgrest-js reports a network failure as status 0 instead of throwing.
  if (status === 0) return new RemoteError('offline', message)
  if (status === 401 || error?.code === 'PGRST301' || error?.code === 'PGRST303') return new RemoteError('expired', message)
  return new RemoteError('error', message)
}

/** A value inside a PostgREST `or=(...)` filter, quoted so `:`, `.`, `,` and `+` are safe. */
const quote = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

type Row = { kind: RecordKind; id: string; data: unknown; updated_at: number; server_updated_at: string }

const COLUMNS = 'kind,id,data,updated_at,server_updated_at'

export function supabaseRemote(client: SupabaseClient): Remote {
  return {
    async push(rows) {
      const p_rows = rows.map((r) => ({ kind: r.kind, id: r.id, data: r.data, updated_at: r.updatedAt }))
      const res = await client.rpc('push_records', { p_rows })
      if (res.error) throw failure(res)
    },

    async pull({ since, after, limit }) {
      let q = client.from('records').select(COLUMNS)
      if (after) {
        // Keyset: strictly after the last row seen, so rows sharing one server time are never
        // skipped or read twice, however many there are.
        const t = quote(after.serverUpdatedAt)
        const k = quote(after.kind)
        q = q.or(
          `server_updated_at.gt.${t},` +
            `and(server_updated_at.eq.${t},kind.gt.${k}),` +
            `and(server_updated_at.eq.${t},kind.eq.${k},id.gt.${quote(after.id)})`,
        )
      } else if (since) {
        q = q.gte('server_updated_at', since)
      }
      const res = await q.order('server_updated_at').order('kind').order('id').limit(limit)
      if (res.error) throw failure(res)
      return ((res.data ?? []) as Row[]).map((r) => ({
        kind: r.kind,
        id: r.id,
        data: r.data,
        updatedAt: Number(r.updated_at),
        serverUpdatedAt: r.server_updated_at,
      }))
    },

    async listAll() {
      const out: SyncRecord[] = []
      let after: PageKey | null = null
      for (;;) {
        const page: RemoteRow[] = await this.pull({ since: null, after, limit: 1000 })
        out.push(...page.map(({ kind, id, data, updatedAt }) => ({ kind, id, data, updatedAt })))
        if (page.length < 1000) return out
        const last = page[page.length - 1]
        after = { serverUpdatedAt: last.serverUpdatedAt, kind: last.kind, id: last.id }
      }
    },
  }
}
