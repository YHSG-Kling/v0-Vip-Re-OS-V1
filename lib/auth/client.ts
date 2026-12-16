/**
 * lib/auth/client.ts — CLIENT-ONLY barrel.
 *
 * Safe to import in Client Components ("use client").
 * Do NOT import from this file in Server Components or Route Handlers.
 *
 * For server-side auth utilities (getUserBrokerages, hasCapability, etc.)
 * import from "@/lib/auth" instead.
 *
 * Canonical import paths for auth in Client Components:
 *   import { useAuth }      from "@/lib/auth/client"  — hook
 * The provider is not re-exported here — see the TOMBSTONE below.
 */

// ─── CANONICAL HOOK ───────────────────────────────────────────────────────────
export { useAuth } from "./useAuth"
export type { AuthState } from "./useAuth"

// ─── PROVIDER ─────────────────────────────────────────────────────────────────
// TOMBSTONE (wave 159 round QZ, lane QB, 2026-12-16): `export { AuthProvider } from "@/contexts/AuthContext"` stood here.
// The shim it named is deleted; AuthProvider now lives in its only consumer, app/components/providers.tsx:27 (moved
// byte-for-byte). Nothing imported AuthProvider through this barrel, and nothing imports this barrel at all.

// ─── CLIENT-SIDE PERMISSIONS ──────────────────────────────────────────────────
export type { UserRole } from "./permissions-client"
export { getClientUserRole, clientHasCapability, clientIsAdmin } from "./permissions-client"
