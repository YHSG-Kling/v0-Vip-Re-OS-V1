// lib/security/public-rate-limit.ts
// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC-SURFACE RATE LIMITER — the keep-one throttle for the handful of
// UNAUTHENTICATED write surfaces (self-serve signup, the public funnel's
// coupon check, the embed widget's session mint + chat). Webhooks don't need
// it (signature-gated); portal OTP doesn't need it (Supabase Auth applies its
// own OTP rate limits); authenticated surfaces are gated by auth + usage caps.
//
// HONESTY NOTE — PER-INSTANCE ONLY: this is a fixed-window counter in process
// memory. On serverless (Vercel) each warm instance keeps its own counters, so
// the real ceiling is (limit × concurrent instances) and a cold start resets
// the window. That is the honest, dependency-free posture for beta: it stops
// tight abuse loops (one client hammering one instance) and costs nothing.
// A DISTRIBUTED limiter (Upstash/Redis or a Postgres counter) is the stated
// v2 when signup volume justifies a shared ledger. No values are logged; keys
// are IPs or opaque session tokens, kept only in memory for the window.
//
// Zero deps, no env vars, no DB. Used by:
//   - app/actions/auth/signup-brokerage.ts   (per-IP, tight)
//   - app/get-started/actions.ts             (per-IP coupon probing)
//   - app/api/widget/session/route.ts        (per-IP session mint)
//   - app/api/widget/message/route.ts        (per-session-token LLM spend)

import "server-only"
import { headers } from "next/headers"

export interface PublicRateVerdict {
  allowed: boolean
  /** Seconds until the window resets — for Retry-After / friendly copy. */
  retryAfterSeconds: number
}

interface WindowEntry {
  count: number
  resetAt: number
}

// One shared map across all surfaces; keys are namespaced by surface.
const windows = new Map<string, WindowEntry>()

// Bounded memory: past this size, drop expired entries; if still over, drop
// oldest-reset first. Public abuse can't balloon a serverless instance's heap.
const MAX_ENTRIES = 5000

function prune(now: number): void {
  if (windows.size < MAX_ENTRIES) return
  for (const [k, v] of windows) {
    if (v.resetAt <= now) windows.delete(k)
  }
  if (windows.size >= MAX_ENTRIES) {
    const oldest = [...windows.entries()].sort((a, b) => a[1].resetAt - b[1].resetAt)
    for (const [k] of oldest.slice(0, Math.ceil(MAX_ENTRIES / 10))) windows.delete(k)
  }
}

/**
 * Fixed-window check. `surface` namespaces the counter ("signup", "widget-message"),
 * `key` is the caller identity (IP or opaque session token).
 * Returns allowed=false once `limit` calls have landed inside `windowMs`.
 */
export function checkPublicRateLimit(
  surface: string,
  key: string,
  opts: { limit: number; windowMs: number },
): PublicRateVerdict {
  const now = Date.now()
  const mapKey = `${surface}:${key}`
  const entry = windows.get(mapKey)

  if (!entry || now > entry.resetAt) {
    prune(now)
    windows.set(mapKey, { count: 1, resetAt: now + opts.windowMs })
    return { allowed: true, retryAfterSeconds: 0 }
  }

  if (entry.count >= opts.limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) }
  }

  entry.count++
  return { allowed: true, retryAfterSeconds: 0 }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE PUBLIC-DOOR DECISION (wave 155, lane 155R18 — the decisions lane 155R5 established, named once).
// A door a visitor must reach without signing in is never put behind a login wall. It decides from two facts, in this order,
// BEFORE the caller writes or spends anything:
//   1. the per-surface CAP (checkPublicRateLimit above) — evaluated first, so a flood never reaches the database read;
//   2. the TENANT'S OWN OPT-IN, read by the caller's `optIn` function: a row the tenant itself published (an event, a blog
//      post, a landing page, a publicly visible listing), a sealed one-time credential the tenant issued (an intake token, a
//      collaborator token, a widget-minted session id), or the live tenant a public slug names. The read returns the tenant
//      it proves (the brokerage of THAT row — never a body field) and the basis in words, or null.
// Fail closed: no opt-in, a tenant-less opt-in on a tenant door, or a read that throws → refused. Only the platform's OWN
// funnel (no tenant exists) passes `platform: true`. The verdict carries the proven tenant so the write uses it.
export interface PublicDoorOptIn {
  /** The tenant the opt-in row proves (that row's brokerage_id). Null only on the platform's own funnel. */
  brokerageId: string | null
  /** What was read, in words — e.g. "open_house_events.is_published". */
  basis: string
  /** The platform's own public funnel (no tenant exists). Never set on a tenant's door. */
  platform?: boolean
}
export type PublicDoorVerdict =
  | { allowed: true; brokerageId: string | null; basis: string; retryAfterSeconds: 0 }
  | { allowed: false; reason: "rate_limited" | "not_opted_in"; status: 404 | 429; retryAfterSeconds: number; basis: string | null }

export async function decidePublicDoor(input: {
  surface: string
  callerKey: string
  cap: { limit: number; windowMs: number }
  optIn: () => Promise<PublicDoorOptIn | null>
}): Promise<PublicDoorVerdict> {
  const rate = checkPublicRateLimit(input.surface, input.callerKey || "unknown", input.cap)
  if (!rate.allowed) return { allowed: false, reason: "rate_limited", status: 429, retryAfterSeconds: rate.retryAfterSeconds, basis: null }
  let o: PublicDoorOptIn | null = null
  try { o = await input.optIn() } catch { o = null }
  if (!o || !o.basis || (!o.brokerageId && o.platform !== true)) {
    return { allowed: false, reason: "not_opted_in", status: 404, retryAfterSeconds: 0, basis: o?.basis ?? null }
  }
  return { allowed: true, brokerageId: o.brokerageId ?? null, basis: o.basis, retryAfterSeconds: 0 }
}

/** The caller IP from a route handler's own request headers (no `headers()` call — a route already holds its request). */
export function callerIpFrom(h: { get(name: string): string | null }): string {
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown"
}

/**
 * Best-effort caller IP for server actions / route handlers behind Vercel's
 * proxy. Falls back to "unknown" (still throttled — as ONE shared bucket —
 * rather than unthrottled) when no forwarding header exists.
 */
export async function publicCallerIp(): Promise<string> {
  try {
    const h = await headers()
    const fwd = h.get("x-forwarded-for")
    if (fwd) return fwd.split(",")[0]!.trim()
    return h.get("x-real-ip")?.trim() || "unknown"
  } catch {
    return "unknown"
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE HOME-VALUE DOORS (wave 159 round QZ, lane SC3e). The home value tool is a lead magnet, so it stays sessionless — but
// its paid rungs (comps, model narrative, rent comps) are billed to a tenant, so every public home-value door caps the
// caller and takes the tenant from what the tenant PUBLISHED under the agent's public handle, never from the body.

/** The lead-form cap (app/actions/listing-landing.ts FORM_CAP is the same idea at a listing's own number). */
export const HOME_VALUE_PUBLIC_CAP = { limit: 10, windowMs: 10 * 60_000 }

type PublicReader = { from(table: string): any }

/**
 * `agents.public_slug` → that agent's brokerage, when the tenant has the page out: the agent's active home-value page config,
 * or the brokerage's published site (/site/<slug>: a live, unarchived brokerage with a slug). No slug, a deactivated agent,
 * a dead tenant or a refused read → null (decidePublicDoor refuses).
 * `{ agentId, brokerageId, agentUserId }` asks the same question of the page already open in the homeowner's browser (its lead
 * form posts the page's agents row): the agent row is found by id instead of by slug, it must carry exactly that brokerage_id
 * and user_id (the posted ids are a consistency key against the row read here, never a grant), and every later rule is the
 * same one.
 */
export async function homeValuePageOptIn(svc: PublicReader, page: string | { agentId: string; brokerageId: string; agentUserId: string } | null | undefined): Promise<(PublicDoorOptIn & { brokerageId: string; agentId: string; agentUserId: string | null }) | null> {
  const posted = page && typeof page === "object" ? page : null
  const byId = posted ? posted.agentId.trim() : ""
  const slug = byId ? "" : (typeof page === "string" ? page : "").trim()
  if (!byId && !slug) return null
  let { data: agent, error: agentError } = byId
    ? await svc.from("agents").select("id, user_id, brokerage_id, is_active").eq("id", byId).maybeSingle()
    : await svc.from("agents").select("id, user_id, brokerage_id, is_active").eq("public_slug", slug).maybeSingle()
  // Until 2026-12-24 the page builder (app/dashboard/tools/home-value/page.tsx) published `?agent=<the agent's user id>`, and
  // those links are copied and embedded on agents' own sites. A uuid that names no public slug is read as that agent's user
  // id — the same agent row, the same opt-in below, and still never a tenant from the request body.
  if (!byId && !agentError && !agent && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)) {
    ;({ data: agent, error: agentError } = await svc.from("agents").select("id, user_id, brokerage_id, is_active").eq("user_id", slug).maybeSingle())
  }
  if (agentError) console.error("[home-value] public page agent read refused:", agentError.message)
  if (agentError || !agent?.brokerage_id || agent.is_active === false) return null
  if (posted && (agent.brokerage_id !== posted.brokerageId || agent.user_id !== posted.agentUserId)) return null
  const { data: brokerage, error: brokerageError } = await svc.from("brokerages").select("id, slug, status").eq("id", agent.brokerage_id).is("deleted_at", null).maybeSingle()
  if (brokerageError) console.error("[home-value] public page brokerage read refused:", brokerageError.message)
  if (brokerageError || !brokerage || brokerage.status === "archived") return null
  const { data: config, error: configError } = await svc.from("home_value_page_configs").select("is_active").eq("agent_id", agent.id).maybeSingle()
  if (configError) console.error("[home-value] public page config read refused:", configError.message)
  // The agent paused their page in the builder (is_active written by savePageConfig): that wins over the tenant's site. An
  // unreadable config could be hiding a pause, so it refuses too (fail closed).
  if (configError || config?.is_active === false) return null
  const basis = config?.is_active === true ? "home_value_page_configs.is_active" : brokerage.slug ? "brokerages published site (/site/<slug>)" : null
  if (!basis) return null
  return { brokerageId: agent.brokerage_id, agentId: agent.id, agentUserId: agent.user_id ?? null, basis }
}
