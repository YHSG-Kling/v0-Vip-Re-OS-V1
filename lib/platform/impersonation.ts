// lib/platform/impersonation.ts
//
// STAFF "ACT AS TENANT" — the accountable impersonation core. Platform staff
// (superadmin/support) may enter any tenant and operate the app AS that tenant while
// keeping their own auth identity. An active session record repoints the resolved
// workspace context (getAgentContext) to the target brokerage; every action stays
// stamped with the real staff actor (impersonatorUserId) for a complete audit trail.
//
// Pure isSessionActive is unit-tested; the loader/start/end run on the service client
// (RLS-bypassing) so they can resolve the target's identity that the staff user's own
// RLS scope could never read.

import { createServiceClient } from "@/lib/supabase/service"
import { isPlatformStaffRole, platformStaffCan, resolvePlatformRoleIdentity } from "@/lib/platform/platform-staff-roster"

/** Impersonation auto-expires — a forgotten session must not become a standing backdoor. */
export const IMPERSONATION_TTL_MINUTES = 30

export type ImpersonationMode = "read_only" | "full"

export interface ImpersonationSession {
  id: string
  actorUserId: string
  targetBrokerageId: string
  targetUserId: string | null
  mode: ImpersonationMode
  startedAt: string
  expiresAt: string
  endedAt: string | null
}

/** The effective, impersonation-resolved workspace context getAgentContext spreads. */
export interface EffectiveImpersonation {
  sessionId: string
  impersonatorUserId: string     // the REAL staff actor (for audit/attribution)
  mode: ImpersonationMode
  brokerageId: string
  /** userId to act as: the target user if named, else the staff id (tenant-admin view). */
  userId: string
  userType: string
  agentId: string | null
}

/** PURE: is a session currently active (not ended, not past its expiry)? */
export function isSessionActive(
  s: { ended_at: string | null; expires_at: string },
  now: Date = new Date(),
): boolean {
  if (s.ended_at) return false
  const exp = Date.parse(s.expires_at)
  return Number.isFinite(exp) && exp > now.getTime()
}

type Svc = ReturnType<typeof createServiceClient>

/**
 * Resolve the active impersonation for an authenticated user. Returns null unless the
 * user is genuinely platform staff AND holds an active, non-expired session — a defence
 * in depth so a stale/tampered row can never elevate a non-staff user. When the target
 * names a specific user we resolve their role + agents.id; otherwise we present a
 * tenant-ADMIN view of the target brokerage.
 */
export async function resolveActiveImpersonation(
  authUserId: string,
  staffRole: string,
  client?: Svc,
  now: Date = new Date(),
): Promise<EffectiveImpersonation | null> {
  // Full 4-role roster (round-19 parity — admin/marketing hold the impersonate cap too;
  // capability enforcement happens at grant time, this is the defence-in-depth identity check).
  if (!isPlatformStaffRole(staffRole)) return null
  const svc = client ?? createServiceClient()

  const { data: s } = await svc
    .from("platform_impersonation_sessions")
    .select("id, actor_user_id, target_brokerage_id, target_user_id, mode, expires_at, ended_at")
    .eq("actor_user_id", authUserId)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!s || !isSessionActive(s as any, now)) return null

  const targetUserId: string | null = (s as any).target_user_id
  let userId = authUserId
  let userType = "admin"
  let agentId: string | null = null

  if (targetUserId) {
    const [{ data: tu }, { data: ag }] = await Promise.all([
      svc.from("users").select("user_type").eq("id", targetUserId).maybeSingle(),
      svc.from("agents").select("id").eq("user_id", targetUserId).maybeSingle(),
    ])
    userId = targetUserId
    userType = (tu as any)?.user_type ?? "agent"
    agentId = (ag as any)?.id ?? null
  }

  return {
    sessionId: (s as any).id,
    impersonatorUserId: authUserId,
    mode: (s as any).mode as ImpersonationMode,
    brokerageId: (s as any).target_brokerage_id,
    userId,
    userType,
    agentId,
  }
}

/** Load the caller's active session (for banner/state), or null. */
export async function loadActiveImpersonation(authUserId: string, client?: Svc): Promise<ImpersonationSession | null> {
  const svc = client ?? createServiceClient()
  const { data: s } = await svc
    .from("platform_impersonation_sessions")
    .select("id, actor_user_id, target_brokerage_id, target_user_id, mode, started_at, expires_at, ended_at")
    .eq("actor_user_id", authUserId)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!s || !isSessionActive(s as any)) return null
  return {
    id: (s as any).id,
    actorUserId: (s as any).actor_user_id,
    targetBrokerageId: (s as any).target_brokerage_id,
    targetUserId: (s as any).target_user_id,
    mode: (s as any).mode,
    startedAt: (s as any).started_at,
    expiresAt: (s as any).expires_at,
    endedAt: (s as any).ended_at,
  }
}

/** Begin an impersonation session (ends any prior active one first — one active per actor). */
export async function startImpersonation(params: {
  actorUserId: string
  actorEmail: string | null
  targetBrokerageId: string
  targetUserId?: string | null
  mode?: ImpersonationMode
  reason?: string | null
  ipAddress?: string | null
  userAgent?: string | null
  client?: Svc
}): Promise<{ ok: true; sessionId: string; expiresAt: string } | { ok: false; error: string }> {
  const svc = params.client ?? createServiceClient()
  const expiresAt = new Date(Date.now() + IMPERSONATION_TTL_MINUTES * 60_000).toISOString()

  // End any dangling active session so the partial-unique index never blocks re-entry.
  // A refused close leaves the old session ACTIVE (a grant that outlives its
  // replacement) and the insert below then trips the partial-unique index.
  const { error: closeDanglingErr } = await svc.from("platform_impersonation_sessions")
    .update({ ended_at: new Date().toISOString() })
    .eq("actor_user_id", params.actorUserId).is("ended_at", null)
  if (closeDanglingErr) return { ok: false, error: `Could not end the previous impersonation session: ${closeDanglingErr.message}` }

  const { data, error } = await svc.from("platform_impersonation_sessions").insert({
    actor_user_id:       params.actorUserId,
    actor_email:         params.actorEmail,
    target_brokerage_id: params.targetBrokerageId,
    target_user_id:      params.targetUserId ?? null,
    mode:                params.mode ?? "full",
    reason:              params.reason ?? null,
    ip_address:          params.ipAddress ?? null,
    user_agent:          params.userAgent ?? null,
    expires_at:          expiresAt,
  }).select("id").single()

  if (error || !data) return { ok: false, error: error?.message ?? "Failed to start impersonation" }
  return { ok: true, sessionId: (data as any).id, expiresAt }
}

/** End the caller's active session(s). Idempotent. */
export async function endImpersonation(actorUserId: string, client?: Svc): Promise<{ ok: boolean; endedSessionId: string | null }> {
  const svc = client ?? createServiceClient()
  const { data, error } = await svc.from("platform_impersonation_sessions")
    .update({ ended_at: new Date().toISOString() })
    .eq("actor_user_id", actorUserId).is("ended_at", null)
    .select("id")
  // "Ended" over a refusal would leave a support grant live while the UI says off.
  if (error) {
    console.error(`[impersonation] end refused for ${actorUserId}: ${error.message}`)
    return { ok: false, endedSessionId: null }
  }
  const ended = (data as any[]) ?? []
  return { ok: true, endedSessionId: ended[0]?.id ?? null }
}

/** End ONE session by its id (a rejected break-glass ends the session it was declared on). Counted (CLAUDE.md §3). */
export async function endImpersonationSessionById(sessionId: string, client?: Svc): Promise<{ ok: boolean; ended: number }> {
  const svc = client ?? createServiceClient()
  const { data, error } = await svc.from("platform_impersonation_sessions")
    .update({ ended_at: new Date().toISOString() })
    .eq("id", sessionId).is("ended_at", null)
    .select("id")
  if (error) {
    console.error(`[impersonation] end-by-id refused for ${sessionId}: ${error.message}`)
    return { ok: false, ended: 0 }
  }
  return { ok: true, ended: ((data as any[]) ?? []).length }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE SUPPORT GRANT (wave 159 round Y, lane Y6 — G159-N25, addendum DG-09: "platform staff write a tenant's seller-decision log
// only through a recorded act-as/support grant (reason, duration, tenant, before/after, audience, approvals); break-glass bounded
// + independently reviewed; never self-approval; no bare platform-role blanket write"). Platform READ stays as it is: an active
// session of either mode reads the tenant it names. A WRITE to a tenant's seller-decision log needs, on top of an active FULL
// session, a GRANT for that session — and the grant is nothing but rows on the platform's own audit log (superadmin_audit_log,
// target_type 'impersonation_session', target_id the session; m1401 makes it append-only): no new table, no packet-only column.
//
//   support_grant.approve            a DIFFERENT impersonate-capable staff member approves the session for one purpose, naming
//                                    the audience told of each write and why. Self-approval is refused here and by m1401.
//   support_grant.break_glass        the staff member on the session declares an emergency, alone: a reason of at least
//                                    BREAK_GLASS_REASON_MIN characters, valid BREAK_GLASS_TTL_MINUTES at most (never past the
//                                    session), once per session.
//   support_grant.break_glass_review a DIFFERENT impersonate-capable staff member reviews it — upheld, or rejected (which ends
//                                    the session and voids the break-glass at once).
//
// decideSupportGrant is PURE (the one decision); loadSupportGrantFacts reads the session, its grant rows and each person's
// CURRENT platform role (an approver who has since lost the impersonate capability approves nothing). Fail closed throughout.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** A break-glass grant lasts at most this long from its declaration — and never past its session. */
export const BREAK_GLASS_TTL_MINUTES = 15
/** A break-glass needs a real reason: at least this many characters. */
export const BREAK_GLASS_REASON_MIN = 20
/** An approval, and the session it approves, need a reason of at least this many characters. */
export const SUPPORT_GRANT_REASON_MIN = 10
/** The purposes a support grant is given for (one today: writing a tenant's seller-decision log). */
export const SUPPORT_GRANT_PURPOSES = ["seller_decision_log"] as const
export type SupportGrantPurpose = (typeof SUPPORT_GRANT_PURPOSES)[number]
/** Who is told of each write made under the grant. */
export const SUPPORT_GRANT_AUDIENCES = ["listing_agent", "tenant_admins", "compliance_officer"] as const
export type SupportGrantAudience = (typeof SUPPORT_GRANT_AUDIENCES)[number]
/** The grant's rows on superadmin_audit_log — ONE vocabulary (CLAUDE.md §6). */
export const SUPPORT_GRANT_ACTIONS = {
  approve: "support_grant.approve",
  breakGlass: "support_grant.break_glass",
  review: "support_grant.break_glass_review",
  refused: "support_grant.write_refused",
} as const
export const SUPPORT_GRANT_TARGET_TYPE = "impersonation_session"

export function isSupportGrantAudience(v: unknown): v is SupportGrantAudience {
  return typeof v === "string" && (SUPPORT_GRANT_AUDIENCES as readonly string[]).includes(v)
}

export interface SupportGrantFacts {
  session: {
    id: string; actorUserId: string; targetBrokerageId: string; targetUserId: string | null; mode: string
    reason: string | null; startedAt: string; expiresAt: string; endedAt: string | null
    /** The session actor's CURRENT platform role may still act in a tenant. */
    actorStillCan: boolean
  } | null
  approvals: Array<{ approverUserId: string; approverStillCan: boolean; createdAt: string; purpose: string | null; brokerageId: string | null; sessionActorUserId: string | null; audience: string | null; reason: string | null; expiresAt: string | null }>
  breakGlass: Array<{ declaredBy: string; createdAt: string; purpose: string | null; reason: string | null; audience: string | null; expiresAt: string | null }>
  reviews: Array<{ reviewerUserId: string; reviewerStillCan: boolean; verdict: string | null; createdAt: string }>
}

export type SupportGrantRefusal =
  | "no_session" | "read_only" | "session_expired" | "actor_cannot_impersonate" | "tenant_mismatch" | "reason_missing"
  | "duration_exceeded" | "not_approved" | "self_approved" | "approver_lost_capability" | "break_glass_expired"
  | "break_glass_rejected" | "audience_missing" | "unknown_purpose" | "unreadable"

export type SupportGrantDecision =
  | {
      ok: true; basis: "approved" | "break_glass"; sessionId: string; impersonatorUserId: string; tenantId: string
      targetUserId: string | null; purpose: SupportGrantPurpose; reason: string; audience: SupportGrantAudience
      approverUserId: string | null; validUntil: string; reviewPending: boolean
    }
  | { ok: false; code: SupportGrantRefusal; error: string }

const msOf = (iso: string | null | undefined): number => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? t : NaN }

/**
 * PURE — THE ONE support-grant decision. May the staff member on THIS session write THIS tenant's record for THIS purpose NOW?
 * Read access is not asked here (platform read stays); only a write is.
 */
export function decideSupportGrant(f: SupportGrantFacts & { now: Date; tenantId: string; purpose: string }): SupportGrantDecision {
  const no = (code: SupportGrantRefusal, error: string): SupportGrantDecision => ({ ok: false, code, error })
  if (!(SUPPORT_GRANT_PURPOSES as readonly string[]).includes(f.purpose)) return no("unknown_purpose", "That is not something a support grant is given for.")
  const s = f.session
  const now = f.now.getTime()
  if (!s) return no("no_session", "Platform staff change a tenant's records only inside a support session — enter the tenant first.")
  if (s.endedAt || !(msOf(s.expiresAt) > now)) return no("session_expired", "Your support session has ended — start a new one, with its reason, to make this change.")
  if (s.mode !== "full") return no("read_only", "This support session is read-only — a read-only session never changes a tenant's records.")
  if (!s.actorStillCan) return no("actor_cannot_impersonate", "Your platform role does not include acting in a tenant, so it cannot make this change.")
  if (s.targetBrokerageId !== f.tenantId) return no("tenant_mismatch", "This support session is for a different tenant.")
  if (String(s.reason ?? "").trim().length < SUPPORT_GRANT_REASON_MIN) return no("reason_missing", "This support session was started without a reason — end it and start a new one that says why.")
  const lasted = msOf(s.expiresAt) - msOf(s.startedAt)
  if (!Number.isFinite(lasted) || lasted > IMPERSONATION_TTL_MINUTES * 60_000 + 60_000) return no("duration_exceeded", `A support session lasts at most ${IMPERSONATION_TTL_MINUTES} minutes — this one does not, so it cannot change a tenant's records.`)
  const started = msOf(s.startedAt)

  // ── An independent approval for this session, this tenant and this purpose ──
  const forThis = f.approvals.filter((a) => a.purpose === f.purpose && a.brokerageId === s.targetBrokerageId && a.sessionActorUserId === s.actorUserId && msOf(a.createdAt) >= started - 1_000)
  const independent = forThis.filter((a) => !!a.approverUserId && a.approverUserId !== s.actorUserId)
  const standing = independent.filter((a) => a.approverStillCan)
  const live = standing.filter((a) => msOf(a.expiresAt ?? s.expiresAt) > now && isSupportGrantAudience(a.audience) && String(a.reason ?? "").trim().length >= SUPPORT_GRANT_REASON_MIN)
  if (live.length > 0) {
    const a = live[live.length - 1]
    const validUntil = new Date(Math.min(msOf(a.expiresAt ?? s.expiresAt), msOf(s.expiresAt))).toISOString()
    return { ok: true, basis: "approved", sessionId: s.id, impersonatorUserId: s.actorUserId, tenantId: s.targetBrokerageId, targetUserId: s.targetUserId, purpose: f.purpose as SupportGrantPurpose, reason: String(a.reason).trim(), audience: a.audience as SupportGrantAudience, approverUserId: a.approverUserId, validUntil, reviewPending: false }
  }

  // ── Or ONE break-glass, bounded, not rejected by an independent reviewer ──
  const declared = f.breakGlass.filter((b) => b.declaredBy === s.actorUserId && b.purpose === f.purpose && msOf(b.createdAt) >= started - 1_000)
  const first = declared[0]
  if (first) {
    const independentReviews = f.reviews.filter((r) => !!r.reviewerUserId && r.reviewerUserId !== s.actorUserId && r.reviewerStillCan)
    if (independentReviews.some((r) => r.verdict === "rejected")) return no("break_glass_rejected", "Another staff member reviewed this break-glass and rejected it — nothing more can be changed on this session.")
    if (String(first.reason ?? "").trim().length < BREAK_GLASS_REASON_MIN) return no("reason_missing", `A break-glass needs a reason of at least ${BREAK_GLASS_REASON_MIN} characters.`)
    if (!isSupportGrantAudience(first.audience)) return no("audience_missing", "A break-glass must say who is told of each change.")
    const bound = Math.min(msOf(first.createdAt) + BREAK_GLASS_TTL_MINUTES * 60_000, msOf(first.expiresAt ?? s.expiresAt), msOf(s.expiresAt))
    if (!(bound > now)) return no("break_glass_expired", `A break-glass lasts at most ${BREAK_GLASS_TTL_MINUTES} minutes — it has run out. Ask another staff member to approve the session.`)
    return { ok: true, basis: "break_glass", sessionId: s.id, impersonatorUserId: s.actorUserId, tenantId: s.targetBrokerageId, targetUserId: s.targetUserId, purpose: f.purpose as SupportGrantPurpose, reason: String(first.reason).trim(), audience: first.audience as SupportGrantAudience, approverUserId: null, validUntil: new Date(bound).toISOString(), reviewPending: !independentReviews.some((r) => r.verdict === "upheld") }
  }

  if (forThis.length > 0 && independent.length === 0) return no("self_approved", "A support session cannot be approved by the person on it — another platform staff member must approve it.")
  if (independent.length > 0 && standing.length === 0) return no("approver_lost_capability", "The staff member who approved this session can no longer approve support sessions — ask another to approve it.")
  return no("not_approved", "Changing a tenant's seller decisions from a support session needs another platform staff member's approval of this session (or a recorded break-glass, which is reviewed).")
}

type GrantRow = { action: string; actor_user_id: string | null; created_at: string; details: Record<string, unknown> | null }

/**
 * Read the facts decideSupportGrant judges: the actor's ACTIVE session (one per actor), the grant rows recorded against it, and
 * each approver's / reviewer's — and the actor's own — CURRENT platform role. Fail closed: any refused read is `ok: false`.
 */
export async function loadSupportGrantFacts(svc: Svc, actorUserId: string): Promise<{ ok: true; facts: SupportGrantFacts } | { ok: false; error: string }> {
  const { data: s, error: sErr } = await svc
    .from("platform_impersonation_sessions")
    .select("id, actor_user_id, target_brokerage_id, target_user_id, mode, reason, started_at, expires_at, ended_at")
    .eq("actor_user_id", actorUserId)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (sErr) return { ok: false, error: "The support session could not be read — nothing was changed." }
  if (!s) return { ok: true, facts: { session: null, approvals: [], breakGlass: [], reviews: [] } }
  const row = s as Record<string, any>
  const { data: rows, error: gErr } = await svc
    .from("superadmin_audit_log")
    .select("action, actor_user_id, created_at, details")
    .eq("target_type", SUPPORT_GRANT_TARGET_TYPE)
    .eq("target_id", String(row.id))
    .in("action", [SUPPORT_GRANT_ACTIONS.approve, SUPPORT_GRANT_ACTIONS.breakGlass, SUPPORT_GRANT_ACTIONS.review])
    .order("created_at", { ascending: true })
  if (gErr) return { ok: false, error: "The support grant could not be read — nothing was changed." }
  const grants = (rows ?? []) as GrantRow[]
  const people = [...new Set([actorUserId, ...grants.map((g) => g.actor_user_id).filter((x): x is string => !!x)])]
  const { data: staff, error: uErr } = await svc.from("users").select("id, user_type, platform_role").in("id", people)
  if (uErr) return { ok: false, error: "The platform roles behind this support grant could not be read — nothing was changed." }
  const can = new Map<string, boolean>(((staff ?? []) as Array<{ id: string; user_type: string | null; platform_role: string | null }>)
    .map((u) => [u.id, platformStaffCan(resolvePlatformRoleIdentity(u.user_type, u.platform_role), "impersonate")]))
  const d = (g: GrantRow, k: string): string | null => { const v = (g.details ?? {})[k]; return typeof v === "string" ? v : null }
  return {
    ok: true,
    facts: {
      session: {
        id: String(row.id), actorUserId: String(row.actor_user_id), targetBrokerageId: String(row.target_brokerage_id), targetUserId: row.target_user_id ?? null,
        mode: String(row.mode ?? ""), reason: row.reason ?? null, startedAt: String(row.started_at ?? ""), expiresAt: String(row.expires_at ?? ""), endedAt: row.ended_at ?? null,
        actorStillCan: can.get(actorUserId) === true,
      },
      approvals: grants.filter((g) => g.action === SUPPORT_GRANT_ACTIONS.approve).map((g) => ({
        approverUserId: String(g.actor_user_id ?? ""), approverStillCan: can.get(String(g.actor_user_id ?? "")) === true, createdAt: g.created_at,
        purpose: d(g, "purpose"), brokerageId: d(g, "brokerage_id"), sessionActorUserId: d(g, "session_actor_user_id"), audience: d(g, "audience"), reason: d(g, "reason"), expiresAt: d(g, "expires_at"),
      })),
      breakGlass: grants.filter((g) => g.action === SUPPORT_GRANT_ACTIONS.breakGlass).map((g) => ({
        declaredBy: String(g.actor_user_id ?? ""), createdAt: g.created_at, purpose: d(g, "purpose"), reason: d(g, "reason"), audience: d(g, "audience"), expiresAt: d(g, "expires_at"),
      })),
      reviews: grants.filter((g) => g.action === SUPPORT_GRANT_ACTIONS.review).map((g) => ({
        reviewerUserId: String(g.actor_user_id ?? ""), reviewerStillCan: can.get(String(g.actor_user_id ?? "")) === true, verdict: d(g, "verdict"), createdAt: g.created_at,
      })),
    },
  }
}

/** Load + decide in one call — what a door asks before it writes a tenant's record from a support session. */
export async function resolveSupportGrant(svc: Svc, p: { actorUserId: string; tenantId: string; purpose: SupportGrantPurpose; now?: Date }): Promise<SupportGrantDecision> {
  const loaded = await loadSupportGrantFacts(svc, p.actorUserId)
  if (!loaded.ok) return { ok: false, code: "unreadable", error: loaded.error }
  return decideSupportGrant({ ...loaded.facts, now: p.now ?? new Date(), tenantId: p.tenantId, purpose: p.purpose })
}

/**
 * APPEND one grant row to the platform audit log (insert only — OWNER SQL m1401 makes a support-grant row refuse UPDATE and DELETE,
 * and refuses an approval or review row whose author is the session's own actor). Counted: a row not returned is a row not written.
 */
export async function recordSupportGrantEntry(svc: Svc, e: {
  action: (typeof SUPPORT_GRANT_ACTIONS)[keyof typeof SUPPORT_GRANT_ACTIONS]
  actorUserId: string; actorEmail: string | null; sessionId: string; details: Record<string, unknown>
  ipAddress?: string | null; userAgent?: string | null
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data, error } = await svc.from("superadmin_audit_log").insert({
    action: e.action, actor_user_id: e.actorUserId, actor_email: e.actorEmail, target_type: SUPPORT_GRANT_TARGET_TYPE, target_id: e.sessionId,
    details: e.details, ip_address: e.ipAddress ?? null, user_agent: e.userAgent ?? null,
  }).select("id")
  if (error) return { ok: false, error: "The support grant could not be recorded — nothing was granted." }
  const id = ((data ?? []) as Array<{ id?: string }>)[0]?.id
  if (!id) return { ok: false, error: "The support grant was not recorded — nothing was granted." }
  return { ok: true, id: String(id) }
}
