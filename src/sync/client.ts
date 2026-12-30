import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL || undefined
const anonKey: string | undefined = import.meta.env.VITE_SUPABASE_ANON_KEY || undefined

/**
 * Browsers refuse a keepalive request once the keepalive bodies in flight pass 64 KB, so only
 * bodies up to about 48 KB (headers and other requests need room too) get the flag.
 */
const KEEPALIVE_MAX_BYTES = 48 * 1024
const encoder = new TextEncoder()
let keepalive = 0

/**
 * Runs `fn` with `keepalive: true` on its requests, so a push started as iOS hides the app can
 * still finish after the page is frozen.
 */
export async function withKeepalive<T>(fn: () => Promise<T>): Promise<T> {
  keepalive++
  try {
    return await fn()
  } finally {
    keepalive--
  }
}

const syncFetch: typeof fetch = (input, init) => {
  const body = init?.body
  const small =
    body === undefined || body === null || (typeof body === 'string' && encoder.encode(body).byteLength <= KEEPALIVE_MAX_BYTES)
  return keepalive > 0 && small ? fetch(input, { ...init, keepalive: true }) : fetch(input, init)
}

/**
 * The Supabase client, or null when this build has no project configured (sync off).
 * Only the public Project URL and anon/publishable key are ever used; row-level security on the
 * server is what keeps the data private.
 */
export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
        global: { fetch: syncFetch },
      })
    : null

export function syncConfigured(): boolean {
  return supabase !== null
}
