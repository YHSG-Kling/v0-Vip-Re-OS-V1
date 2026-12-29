import { createBrowserClient } from '@supabase/ssr'

let clientInstance: ReturnType<typeof createBrowserClient> | null = null

function getClientInstance() {
  if (clientInstance) return clientInstance
  
  // Environment variables must be accessed at runtime, not build time
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  
  if (!url || !key) {
    throw new Error(
      'Missing Supabase environment variables. Ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set.'
    )
  }
  
  clientInstance = createBrowserClient(url, key)
  return clientInstance
}

// Lazy proxy — resolves the real client only when a property is accessed.
// Keeps `next build` static page collection working without env vars set.
export const supabase = new Proxy({} as ReturnType<typeof createBrowserClient>, {
  get(_target, prop) {
    const inst = getClientInstance() as any
    const v = inst[prop]
    return typeof v === 'function' ? v.bind(inst) : v
  },
})

export { supabase as default }

// Export createClient as alias for compatibility — always returns the singleton
export const createClient = () => getClientInstance()

// ─── folded from services/supabase.ts, wave 159 round QZ: one module per domain / import cap ─────────────────────────────────
// TOMBSTONE: services/supabase.ts is gone. It was a 25-line second path to THIS singleton ("Re-export the singleton Supabase
// client to avoid multiple GoTrueClient instances" — CLAUDE.md §1 law 2, one canonical path). What only it had moved here,
// unchanged: getSupabase (app/api/migrate/verify/route.ts) and isSupabaseConfigured (lib/auth/useAuth.ts). Its `supabase` was
// this file's `supabase` re-exported (survivor: `supabase` above), and its createBrowserClient() returned createClient() — the
// same singleton, with no caller anywhere — so its survivor is lib/supabase/client.ts:35 createClient (in this file the name createBrowserClient
// stays the @supabase/ssr factory's).
export function getSupabase() {
  return supabase
}

export const isSupabaseConfigured = () => {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    (typeof window !== "undefined" && (window as any).ENV?.NEXT_PUBLIC_SUPABASE_URL)

  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    (typeof window !== "undefined" && (window as any).ENV?.NEXT_PUBLIC_SUPABASE_ANON_KEY)

  return !!(supabaseUrl && supabaseAnonKey)
}
