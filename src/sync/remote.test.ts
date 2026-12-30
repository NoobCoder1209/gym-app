import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { RemoteError, supabaseRemote } from './remote'

type Result = { data: unknown; error: { code?: string; message?: string } | null; status: number }

/** Records the PostgREST calls a query builder receives. */
function client(result: Result, rpcResult: Result = { data: 0, error: null, status: 200 }) {
  const calls: [string, ...unknown[]][] = []
  const builder: Record<string, unknown> = {}
  for (const m of ['select', 'or', 'gte', 'order']) {
    builder[m] = (...args: unknown[]) => {
      calls.push([m, ...args])
      return builder
    }
  }
  builder.limit = (...args: unknown[]) => {
    calls.push(['limit', ...args])
    return Promise.resolve(result)
  }
  const c = {
    from: vi.fn((t: string) => {
      calls.push(['from', t])
      return builder
    }),
    rpc: vi.fn(async () => rpcResult),
  }
  return { c: c as unknown as SupabaseClient, calls, rpc: c.rpc }
}

describe('supabaseRemote', () => {
  it('pushes through push_records with p_rows', async () => {
    const { c, rpc } = client({ data: [], error: null, status: 200 })
    await supabaseRemote(c).push([{ kind: 'food', id: 'f1', data: { id: 'f1' }, updatedAt: 5 }])
    expect(rpc).toHaveBeenCalledWith('push_records', { p_rows: [{ kind: 'food', id: 'f1', data: { id: 'f1' }, updated_at: 5 }] })
  })

  it('pulls from a time, ordered by server time, kind and id', async () => {
    const row = { kind: 'food', id: 'f1', data: {}, updated_at: '5', server_updated_at: '2026-12-30T10:00:00.123456+00:00' }
    const { c, calls } = client({ data: [row], error: null, status: 200 })
    const rows = await supabaseRemote(c).pull({ since: '2026-12-30T09:55:00.000Z', after: null, limit: 500 })
    expect(calls).toEqual([
      ['from', 'records'],
      ['select', 'kind,id,data,updated_at,server_updated_at'],
      ['gte', 'server_updated_at', '2026-12-30T09:55:00.000Z'],
      ['order', 'server_updated_at'],
      ['order', 'kind'],
      ['order', 'id'],
      ['limit', 500],
    ])
    expect(rows).toEqual([{ kind: 'food', id: 'f1', data: {}, updatedAt: 5, serverUpdatedAt: row.server_updated_at }])
  })

  it('pages strictly after the last row with a quoted keyset filter', async () => {
    const { c, calls } = client({ data: [], error: null, status: 200 })
    const t = '2026-12-30T10:00:00.123456+00:00'
    await supabaseRemote(c).pull({ since: 'ignored', after: { serverUpdatedAt: t, kind: 'food', id: 'f1' }, limit: 500 })
    expect(calls[2]).toEqual([
      'or',
      `server_updated_at.gt."${t}",and(server_updated_at.eq."${t}",kind.gt."food"),and(server_updated_at.eq."${t}",kind.eq."food",id.gt."f1")`,
    ])
    expect(calls.some(([m]) => m === 'gte')).toBe(false)
  })

  it('maps failures: no network to offline, 401 to expired, others to error', async () => {
    const pull = (status: number, code?: string) =>
      supabaseRemote(client({ data: null, error: { code, message: 'x' }, status }).c).pull({ since: null, after: null, limit: 1 })
    await expect(pull(0)).rejects.toMatchObject({ reason: 'offline' })
    await expect(pull(401)).rejects.toMatchObject({ reason: 'expired' })
    await expect(pull(400, 'PGRST301')).rejects.toMatchObject({ reason: 'expired' })
    await expect(pull(500)).rejects.toMatchObject({ reason: 'error' })
    const { c } = client({ data: [], error: null, status: 200 }, { data: null, error: { code: '42501', message: 'denied' }, status: 403 })
    await expect(supabaseRemote(c).push([])).rejects.toBeInstanceOf(RemoteError)
  })
})
