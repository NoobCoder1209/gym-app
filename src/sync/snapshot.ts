import { getSession } from './auth'
import { supabase } from './client'
import type { SyncRecord } from './records'
import { supabaseRemote } from './remote'

/**
 * Every record on the server, for a restore that must replace the server's data too. Null when
 * sync is off or this device is signed out (then a restore only changes this device). Throws a
 * `RemoteError` when signed in but the server can't be reached, or the session expired.
 */
export async function serverSnapshot(): Promise<SyncRecord[] | null> {
  if (!supabase) return null
  const { status } = getSession()
  if (status === 'off' || status === 'signed_out') return null
  if (status === 'expired') {
    const { RemoteError } = await import('./remote')
    throw new RemoteError('expired', 'Session expired')
  }
  return supabaseRemote(supabase).listAll()
}
