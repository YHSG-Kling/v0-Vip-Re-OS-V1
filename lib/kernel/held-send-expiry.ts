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
