/**
 * scripts/preview/session.ts — fixture-backend auth tokens and the Supabase SSR cookie (wave 159, round Z, lane ZP).
 *
 * The tokens are HS256 JWTs signed with a secret that exists only in this process tree; they are worthless anywhere but
 * the local fixture backend, which is the only party that reads them. No real Supabase key is ever involved.
 * NEVER imported by app/ or lib/.
 */

import { createHmac } from "node:crypto"

/** The secret only the fixture backend knows. Not a Supabase secret — a local test value. */
export const FIXTURE_JWT_SECRET = "preview-fixture-backend-local-only"
/** Stub keys passed to `next dev` on its command line. They are not keys to anything. */
export const STUB_ANON_KEY = "preview-anon-stub"
export const STUB_SERVICE_KEY = "preview-service-stub"

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_")

export function signJwt(claims: Record<string, unknown>): string {
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  const body = b64url(JSON.stringify(claims))
  const sig = b64url(createHmac("sha256", FIXTURE_JWT_SECRET).update(`${head}.${body}`).digest())
  return `${head}.${body}.${sig}`
}

export function verifyJwt(token: string): Record<string, any> | null {
  const parts = token.split(".")
  if (parts.length !== 3) return null
  const sig = b64url(createHmac("sha256", FIXTURE_JWT_SECRET).update(`${parts[0]}.${parts[1]}`).digest())
  if (sig !== parts[2]) return null
  try {
    const claims = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))
    if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) return null
    return claims
  } catch { return null }
}

export interface AuthUserShape {
  id: string
  email: string
  user_metadata?: Record<string, unknown>
  app_metadata?: Record<string, unknown>
}

/** The `/auth/v1/user` body for a fixture user. */
export function authUserJson(u: AuthUserShape): Record<string, unknown> {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: "2026-01-05T15:00:00.000Z",
    phone: "",
    confirmed_at: "2026-01-05T15:00:00.000Z",
    last_sign_in_at: "2026-12-14T13:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"], ...(u.app_metadata ?? {}) },
    user_metadata: u.user_metadata ?? {},
    identities: [],
    created_at: "2026-01-05T15:00:00.000Z",
    updated_at: "2026-12-14T13:00:00.000Z",
    is_anonymous: false,
  }
}

export function mintSession(u: AuthUserShape, ttlSeconds = 60 * 60 * 24 * 7): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000)
  const access_token = signJwt({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", iat: now, exp: now + ttlSeconds, session_id: `preview-${u.id.slice(0, 8)}` })
  return {
    access_token,
    token_type: "bearer",
    expires_in: ttlSeconds,
    expires_at: now + ttlSeconds,
    refresh_token: `preview-refresh-${u.id}`,
    user: authUserJson(u),
  }
}

/** The storage key supabase-js derives from the project URL: `sb-<first host label>-auth-token`. */
export function storageKeyFor(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`
}

/** @supabase/ssr's cookie encoding (cookieEncoding "base64url", MAX_CHUNK_SIZE 3180), chunked exactly as it chunks. */
export function sessionCookies(supabaseUrl: string, session: Record<string, unknown>): Array<{ name: string; value: string }> {
  const key = storageKeyFor(supabaseUrl)
  const value = `base64-${b64url(JSON.stringify(session))}`
  const MAX = 3180
  if (encodeURIComponent(value).length <= MAX) return [{ name: key, value }]
  const out: Array<{ name: string; value: string }> = []
  for (let i = 0, n = 0; i < value.length; i += MAX, n++) out.push({ name: `${key}.${n}`, value: value.slice(i, i + MAX) })
  return out
}
