/**
 * lib/kernel/held-send-expiry.ts — WAVE 157 (lane 157R.2, owner ruling D08 / acceptance test W157-32).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * THE REVIEW WINDOW OF A HELD OUTBOUND MESSAGE. Owner: "Unapproved messages do not vanish or auto-send; durable expiration and a
 * visible repair/reapproval path; 30 days is initial policy default, configurable under restrictions."
 *
 * The policy is ONE registered, versioned tenant policy key — `held_send_expiry` { days } in brokerage_settings.settings
 * (lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS), written only through mergeBrokerageSettings with the session actor
 * (app/actions/command-center.ts setHeldSendExpiryDaysAction). The RESTRICTION: a whole number of days in [7, 90]; anything else
 * stored reads as the clamped value or the 30-day default, and says which. The READERS: lib/providers/dispatch.ts (approveHeldSend
 * refuses a hold past the window; expireHeldSend / expireAgedHeldSends record the expiry) and lib/kernel/command-center.ts
 * loadHeldSendActions (the approval queue shows each hold's window, and an expired hold as expired — never drops it).
 *
 * Pure functions plus one tenant-pinned read. No clock of its own: every caller passes the `now` it already holds.
 */

/** The registered tenant policy key. */
export const HELD_SEND_EXPIRY_POLICY_KEY = "held_send_expiry"
/** Owner ruling D08: the initial policy default. */
export const HELD_SEND_EXPIRY_DEFAULT_DAYS = 30
/** The restriction a tenant's value is held to. */
export const HELD_SEND_EXPIRY_MIN_DAYS = 7
export const HELD_SEND_EXPIRY_MAX_DAYS = 90
/** The decline_reason an unreviewed hold closes with at the end of its window. */
export const HELD_SEND_EXPIRED_UNREVIEWED = "expired_unreviewed"
const DAY_MS = 86_400_000

export type HeldSendExpirySource = "default" | "tenant" | "clamped" | "default_unreadable"

/** PURE — the tenant's stored value held to the restriction. Anything unusable is the default (and says which). */
export function resolveHeldSendExpiryDays(raw: unknown): { days: number; source: "default" | "tenant" | "clamped" } {
  const v = raw && typeof raw === "object" ? (raw as { days?: unknown }).days : raw
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { days: HELD_SEND_EXPIRY_DEFAULT_DAYS, source: "default" }
  const days = Math.min(HELD_SEND_EXPIRY_MAX_DAYS, Math.max(HELD_SEND_EXPIRY_MIN_DAYS, n))
  return { days, source: days === n ? "tenant" : "clamped" }
}

/** The tenant's window (brokerage_settings.settings.held_send_expiry), tenant-pinned. A refused read is the default, NAMED. */
export async function loadHeldSendExpiryPolicy(svc: { from: (t: string) => any }, brokerageId: string): Promise<{ days: number; source: HeldSendExpirySource }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) {
    console.error(`[held-send-expiry] policy unreadable for ${brokerageId} — the ${HELD_SEND_EXPIRY_DEFAULT_DAYS}-day default applies:`, error.message)
    return { days: HELD_SEND_EXPIRY_DEFAULT_DAYS, source: "default_unreadable" }
  }
  const settings = ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {}) as Record<string, unknown>
  return resolveHeldSendExpiryDays(settings.held_send_expiry)
}

/** PURE — where a hold stands against its window. Expired AT (held + days), never before. */
export function heldSendExpiryState(heldAt: string | null | undefined, now: Date, days: number): { expired: boolean; expiresAt: string | null; ageDays: number | null } {
  const t = heldAt ? Date.parse(heldAt) : NaN
  if (!Number.isFinite(t)) return { expired: false, expiresAt: null, ageDays: null }
  const at = t + days * DAY_MS
  return { expired: now.getTime() >= at, expiresAt: new Date(at).toISOString(), ageDays: Math.floor((now.getTime() - t) / DAY_MS) }
}

/** The closures of a hold a person may still REPAIR: it was never sent and no person said no (a decline is final). */
const REPAIRABLE_CLOSURES: ReadonlySet<string> = new Set([HELD_SEND_EXPIRED_UNREVIEWED, "expired", "superseded"])
export function isRepairableHeldSendClosure(closure: string | null | undefined): boolean {
  return !!closure && REPAIRABLE_CLOSURES.has(closure)
}

// ─── THE QUEUE IS DEFINED BY STATE, NOT BY A LOOK-BACK (wave 157, 157R.2 round 2 — integrator item 1) ────────────────────────────
// Round 1 read open holds back 91 days and the newest 200 recorded expiries, and the sweep re-read the same oldest 500 rows every
// run — three silent caps on the thing D08 forbids. Now every held send of a tenant is walked page by page (keyset on id, no
// lower bound in time) and classified by its OWN ledger keys, so a hold is listed until it is released, declined, or expired and
// then repaired / dismissed — however old.

/** Rows per page of the walk (keyset pages; the walk itself has no limit). */
export const HELD_SEND_SCAN_PAGE = 1000
/** How many expiries one sweep run records; the rest carry on next run and are COUNTED, never reported done. */
export const HELD_SEND_SWEEP_LIMIT = 500
const PROPOSE_ACTIONS = ["comms.sms.propose", "comms.email.propose"]

export type HeldSendHoldRow = { id: string; created_at?: string | null; detail?: Record<string, any> | null; [k: string]: unknown }

/** PURE — is this ledger row a held outbound send that kept its envelope? */
export function isHeldSendRow(r: { detail?: Record<string, any> | null }): boolean {
  return !!r.detail?.held_send && PROPOSE_ACTIONS.includes(String(r.detail?.proposed_action ?? ""))
}

/**
 * Walk EVERY held send of one tenant (keyset pages on id; no time bound). `createdAtOrBefore` narrows to holds at least that old.
 * A refused page stops the walk and is returned as an error (the caller fails closed and says so — never a short list read as whole).
 */
export async function walkHeldSendHolds(
  svc: { from: (t: string) => any }, brokerageId: string, cols: string,
  onPage: (rows: HeldSendHoldRow[]) => Promise<void> | void,
  opts: { createdAtOrBefore?: string | null } = {},
): Promise<{ ok: true; scanned: number } | { ok: false; error: string; scanned: number }> {
  let after: string | null = null
  let scanned = 0
  for (;;) {
    let q = svc.from("agent_action_ledger").select(cols).eq("brokerage_id", brokerageId).eq("action", "comms.decision.wait")
    if (opts.createdAtOrBefore) q = q.lte("created_at", opts.createdAtOrBefore)
    if (after) q = q.gt("id", after)
    const { data, error } = await q.order("id", { ascending: true }).limit(HELD_SEND_SCAN_PAGE)
    if (error) return { ok: false, error: error.message, scanned }
    const page = (data ?? []) as HeldSendHoldRow[]
    scanned += page.length
    await onPage(page.filter(isHeldSendRow))
    if (page.length < HELD_SEND_SCAN_PAGE) return { ok: true, scanned }
    after = String(page[page.length - 1].id)
  }
}

export interface HeldSendState { closure: string | null; approvalId: string | null; released: boolean; resolution: "repaired" | "dismissed" | null }

/**
 * Batch-classify holds by their OWN keys (`<tenant>:held_send_decline|approval|repair|dismiss:<hold>`) and, for an approved hold,
 * whether its release went out (the propose row keyed `…:release:<approval id>`, executed). Tenant-pinned. Refused → error.
 */
export async function classifyHeldSends(svc: { from: (t: string) => any }, brokerageId: string, holdIds: readonly string[]): Promise<{ ok: true; states: Map<string, HeldSendState> } | { ok: false; error: string }> {
  const states = new Map<string, HeldSendState>(holdIds.map((id) => [id, { closure: null, approvalId: null, released: false, resolution: null }]))
  const kinds = ["decline", "approval", "repair", "dismiss"] as const
  for (let i = 0; i < holdIds.length; i += 100) {
    const ids = holdIds.slice(i, i + 100)
    const keys = ids.flatMap((id) => kinds.map((k) => `${brokerageId}:held_send_${k}:${id}`))
    const { data, error } = await svc.from("agent_action_ledger").select("id, idempotency_key, detail").eq("brokerage_id", brokerageId).in("idempotency_key", keys)
    if (error) return { ok: false, error: error.message }
    for (const r of (data ?? []) as Array<{ id: string; idempotency_key?: string | null; detail?: Record<string, unknown> | null }>) {
      const m = /:held_send_(decline|approval|repair|dismiss):(.+)$/.exec(String(r.idempotency_key ?? ""))
      const s = m ? states.get(m[2]) : undefined
      if (!m || !s) continue
      if (m[1] === "decline") s.closure = String(r.detail?.decline_reason ?? "declined")
      else if (m[1] === "approval") s.approvalId = r.id
      else s.resolution = m[1] === "repair" ? "repaired" : "dismissed"
    }
  }
  const approved = [...states.values()].filter((s) => s.approvalId)
  for (let i = 0; i < approved.length; i += 50) {
    const chunk = approved.slice(i, i + 50)
    const { data, error } = await svc.from("agent_action_ledger").select("idempotency_key").eq("brokerage_id", brokerageId).in("action", PROPOSE_ACTIONS).eq("status", "executed")
      .or(chunk.map((s) => `idempotency_key.ilike.%:release:${s.approvalId}`).join(","))
    if (error) return { ok: false, error: error.message }
    const keys = ((data ?? []) as Array<{ idempotency_key?: string | null }>).map((r) => String(r.idempotency_key ?? ""))
    for (const s of chunk) if (keys.some((k) => k.endsWith(`:release:${s.approvalId}`))) s.released = true
  }
  return { ok: true, states }
}

/** PURE — still in the queue: open (not closed, not released), or expired-unreviewed and not yet repaired / dismissed. */
export function heldSendIsListed(s: HeldSendState): boolean {
  if (s.closure === null) return !s.released
  return s.closure === HELD_SEND_EXPIRED_UNREVIEWED && s.resolution === null
}
