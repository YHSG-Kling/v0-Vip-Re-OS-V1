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
import { isPlatformStaffRole, platformStaffCan, resolvePlatformRoleIdentity, type PlatformCapability } from "@/lib/platform/platform-staff-roster"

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

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// TENANT READ GRANT — platform support diagnoses a customer's business WITHOUT acting as anyone (wave 159 round QZ, lane QP,
// gate QZ06; EVAL-SPEC EV-PRIV-01..05).
//
// The act-as session above walks the account AS a person; most support questions need no such thing — "why can't this agent
// see that lead", "why did the invoice fail", "which listing is this decision log about". So reading a tenant from the god
// console is its own recorded act: a staff member opens a GRANT that names a PURPOSE (a closed vocabulary) and a CASE (an open
// ticket the tenant filed with the platform, a platform finding, a system error of that tenant, or an outside reference typed in
// and labelled unverified). Every page view under it appends a VIEW row naming the grant, purpose and case — no audit row, no
// view (fail closed). A grant is the opener's own, for one tenant, for TENANT_ACCESS_TTL_MINUTES, and is read-only: writes
// still need the role gate and, for the sensitive ones, step-up (lib/auth/platform-guard.ts:requirePlatformStepUp).
//
// Rows live on superadmin_audit_log (no new table): action tenant_access.grant | tenant_access.view | tenant_access.end and
// tenant_directory.view, target_type 'brokerage'. OWNER SQL m1500 makes them append-only (NOT APPLIED; the code holds the rule
// by only ever inserting). Survivor of the hard-coded act-as reasons ("god-console enter", "god-console view-as-user"): an
// act-as on a customer's workspace now carries this grant's purpose and case (app/actions/superadmin/impersonation.ts).
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export const TENANT_ACCESS_TTL_MINUTES = 60
export const TENANT_ACCESS_NOTE_MIN = 10
/** The most rows any one support list returns. A request for more is refused, not truncated: there is no bulk export here. */
export const SUPPORT_VIEW_ROW_CAP = 25
export const TENANT_ACCESS_ACTIONS = {
  grant: "tenant_access.grant",
  view: "tenant_access.view",
  end: "tenant_access.end",
  directory: "tenant_directory.view",
} as const
export const TENANT_ACCESS_TARGET_TYPE = "brokerage"

export const TENANT_ACCESS_PURPOSES = ["troubleshoot", "billing_question", "security_review", "onboarding_help", "data_question"] as const
export type TenantAccessPurpose = (typeof TENANT_ACCESS_PURPOSES)[number]
export const TENANT_ACCESS_PURPOSE_LABELS: Record<TenantAccessPurpose, string> = {
  troubleshoot: "Troubleshoot a problem the customer reported",
  billing_question: "Answer a billing question",
  security_review: "Security or privacy review",
  onboarding_help: "Help with setup",
  data_question: "Explain the customer's data",
}
export const TENANT_ACCESS_CASE_KINDS = ["support_ticket", "platform_finding", "system_error", "customer_contact"] as const
export type TenantAccessCaseKind = (typeof TENANT_ACCESS_CASE_KINDS)[number]
export const TENANT_ACCESS_CASE_LABELS: Record<TenantAccessCaseKind, string> = {
  support_ticket: "Support ticket the customer filed",
  platform_finding: "Platform finding about this customer",
  system_error: "System error in this customer's account",
  customer_contact: "Outside reference (phone call or e-mail)",
}

/** What a support view is made of, and which platform capability reads each part (lib/platform/platform-staff-roster.ts CAPS). */
export const TENANT_ACCESS_SECTIONS = ["overview", "people", "structure", "work", "seller_decisions", "billing", "providers", "errors", "compare"] as const
export type TenantAccessSection = (typeof TENANT_ACCESS_SECTIONS)[number]
const SECTION_CAPS: Record<TenantAccessSection, PlatformCapability[]> = {
  overview: ["tenants"], people: ["tenants"], structure: ["tenants"], work: ["tenants"], seller_decisions: ["tenants"], compare: ["tenants"],
  billing: ["billing", "support"],
  providers: ["support", "providers", "ai_ops"],
  errors: ["support", "providers", "ai_ops"],
}
export const TENANT_ACCESS_SECTION_LABELS: Record<TenantAccessSection, string> = {
  overview: "Overview", people: "People", structure: "Offices and teams", work: "Deals, listings and contacts", seller_decisions: "Seller decision log",
  billing: "Billing", providers: "Connected services", errors: "Errors and incidents", compare: "What a user sees",
}
export function tenantSectionsFor(role: string | null | undefined): TenantAccessSection[] {
  return TENANT_ACCESS_SECTIONS.filter((s) => SECTION_CAPS[s].some((c) => platformStaffCan(role, c)))
}

export interface TenantAccessGrant {
  id: string
  actorUserId: string
  brokerageId: string
  purpose: TenantAccessPurpose
  purposeLabel: string
  caseKind: TenantAccessCaseKind
  caseKindLabel: string
  caseId: string
  caseLabel: string
  note: string
  grantedAt: string
  expiresAt: string
}
export type TenantAccessDecision =
  | { ok: true; grant: TenantAccessGrant }
  | { ok: false; code: "no_grant" | "other_actor" | "other_tenant" | "no_purpose" | "no_case" | "expired" | "ended" | "unreadable"; error: string }

export interface TenantAccessGrantRow {
  id: string
  action: string | null
  actor_user_id: string | null
  target_type: string | null
  target_id: string | null
  created_at: string | null
  details: Record<string, unknown> | null
}

const isPurpose = (v: unknown): v is TenantAccessPurpose => typeof v === "string" && (TENANT_ACCESS_PURPOSES as readonly string[]).includes(v)
const isCaseKind = (v: unknown): v is TenantAccessCaseKind => typeof v === "string" && (TENANT_ACCESS_CASE_KINDS as readonly string[]).includes(v)

/** PURE: may THIS staff member read THIS tenant under THIS grant, now? Every refusal is a sentence, never a code. Module-private:
 *  its only callers are loadTenantAccessGrant and findLiveTenantAccessGrant below, which every door goes through. */
function decideTenantAccessGrant(f: { row: TenantAccessGrantRow | null; ended: boolean; actorUserId: string; brokerageId: string; now: Date }): TenantAccessDecision {
  const no = (code: Exclude<TenantAccessDecision, { ok: true }>["code"], error: string): TenantAccessDecision => ({ ok: false, code, error })
  const r = f.row
  if (!r || r.action !== TENANT_ACCESS_ACTIONS.grant || r.target_type !== TENANT_ACCESS_TARGET_TYPE) {
    return no("no_grant", "Open a support case for this brokerage first. Its records are shown only once a purpose and a case are on the record.")
  }
  if (r.actor_user_id !== f.actorUserId) return no("other_actor", "That support access was opened by another staff member. Open your own with the case you are working.")
  if (r.target_id !== f.brokerageId) return no("other_tenant", "That support access is for a different brokerage. Nothing was shown.")
  const d = r.details ?? {}
  if (!isPurpose(d.purpose)) return no("no_purpose", "That support access names no purpose, so it cannot open this brokerage's records.")
  const caseId = typeof d.case_id === "string" ? d.case_id.trim() : ""
  if (!isCaseKind(d.case_kind) || !caseId) return no("no_case", "That support access names no case, so it cannot open this brokerage's records.")
  if (f.ended) return no("ended", "That support access was closed. Open it again with the case to keep reading.")
  const exp = typeof d.expires_at === "string" ? Date.parse(d.expires_at) : NaN
  if (!Number.isFinite(exp) || exp <= f.now.getTime()) {
    return no("expired", `That support access has expired (each one lasts ${TENANT_ACCESS_TTL_MINUTES} minutes). Open it again with the case to keep reading.`)
  }
  return {
    ok: true,
    grant: {
      id: r.id, actorUserId: f.actorUserId, brokerageId: f.brokerageId,
      purpose: d.purpose, purposeLabel: TENANT_ACCESS_PURPOSE_LABELS[d.purpose],
      caseKind: d.case_kind, caseKindLabel: TENANT_ACCESS_CASE_LABELS[d.case_kind],
      caseId, caseLabel: typeof d.case_label === "string" && d.case_label ? d.case_label : TENANT_ACCESS_CASE_LABELS[d.case_kind],
      note: typeof d.note === "string" ? d.note : "",
      grantedAt: String(r.created_at ?? ""), expiresAt: new Date(exp).toISOString(),
    },
  }
}

/** PURE: the request to OPEN a grant — a known purpose, a known case kind, a case reference and a note of at least TENANT_ACCESS_NOTE_MIN characters. */
export function validateTenantAccessRequest(input: { purpose?: unknown; caseKind?: unknown; caseRef?: unknown; note?: unknown }):
  | { ok: true; value: { purpose: TenantAccessPurpose; caseKind: TenantAccessCaseKind; caseRef: string; note: string } }
  | { ok: false; error: string } {
  if (!isPurpose(input.purpose)) return { ok: false, error: "Choose why you need to look: a purpose is recorded with every support access." }
  if (!isCaseKind(input.caseKind)) return { ok: false, error: "Choose the kind of case you are working: a case is recorded with every support access." }
  const caseRef = typeof input.caseRef === "string" ? input.caseRef.trim() : ""
  if (!caseRef) return { ok: false, error: "Name the case you are working: pick the ticket, finding or error, or type the outside reference." }
  const note = typeof input.note === "string" ? input.note.trim() : ""
  if (note.length < TENANT_ACCESS_NOTE_MIN) return { ok: false, error: `Say in a sentence what you are checking (at least ${TENANT_ACCESS_NOTE_MIN} characters). It is kept with the access record.` }
  return { ok: true, value: { purpose: input.purpose, caseKind: input.caseKind, caseRef, note: note.slice(0, 500) } }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const words = (s: unknown) => String(s ?? "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim()

/**
 * Prove the CASE belongs to the tenant before a grant names it. A ticket must be one this tenant filed with the PLATFORM
 * (lane tenant_to_platform) and still open; a finding must be proposed or approved; an error open or under investigation.
 * An outside reference cannot be checked here, so it is accepted only in a plain shape and labelled unverified.
 */
export async function verifyTenantAccessCase(svc: Svc, p: { brokerageId: string; caseKind: TenantAccessCaseKind; caseRef: string }):
  Promise<{ ok: true; caseId: string; caseLabel: string } | { ok: false; error: string }> {
  if (p.caseKind === "customer_contact") {
    const ref = p.caseRef.trim()
    if (ref.length < 6 || ref.length > 80 || !/^[A-Za-z0-9 #._:/-]+$/.test(ref)) {
      return { ok: false, error: "An outside reference is 6 to 80 letters, digits, spaces or # . _ : / - (for example a call log number)." }
    }
    return { ok: true, caseId: ref, caseLabel: `Outside reference ${ref} (not verified in this system)` }
  }
  if (!UUID_RE.test(p.caseRef)) return { ok: false, error: "Pick the case from this brokerage's open cases." }
  if (p.caseKind === "support_ticket") {
    const { data, error } = await svc.from("support_tickets").select("id, subject, status, lane, brokerage_id").eq("id", p.caseRef).eq("brokerage_id", p.brokerageId).maybeSingle()
    if (error) return { ok: false, error: "The support ticket could not be read. Nothing was opened." }
    const t = data as { subject?: string | null; status?: string | null; lane?: string | null } | null
    if (!t || t.lane !== "tenant_to_platform") return { ok: false, error: "That ticket is not one this brokerage filed with the platform. Nothing was opened." }
    if (t.status !== "open" && t.status !== "in_progress") return { ok: false, error: "That ticket is closed. Reopen it, or name the open case you are working." }
    return { ok: true, caseId: p.caseRef, caseLabel: `Ticket: ${words(t.subject) || "untitled"}` }
  }
  if (p.caseKind === "platform_finding") {
    const { data, error } = await svc.from("platform_sentinel_actions").select("id, title, status, brokerage_id").eq("id", p.caseRef).eq("brokerage_id", p.brokerageId).maybeSingle()
    if (error) return { ok: false, error: "The platform finding could not be read. Nothing was opened." }
    const f = data as { title?: string | null; status?: string | null } | null
    if (!f) return { ok: false, error: "That finding is not about this brokerage. Nothing was opened." }
    if (f.status !== "proposed" && f.status !== "approved") return { ok: false, error: "That finding is already dismissed or done. Name the open case you are working." }
    return { ok: true, caseId: p.caseRef, caseLabel: `Finding: ${words(f.title) || "untitled"}` }
  }
  const { data, error } = await svc.from("automation_errors").select("id, workflow_name, status, brokerage_id").eq("id", p.caseRef).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The system error could not be read. Nothing was opened." }
  const e = data as { workflow_name?: string | null; status?: string | null } | null
  if (!e) return { ok: false, error: "That error is not this brokerage's. Nothing was opened." }
  if (e.status !== "open" && e.status !== "investigating") return { ok: false, error: "That error is already resolved or dismissed. Name the open case you are working." }
  return { ok: true, caseId: p.caseRef, caseLabel: `Error in ${words(e.workflow_name) || "an automation"}` }
}

/** The open cases a grant may name for this tenant, newest first, at most SUPPORT_VIEW_ROW_CAP of each. Reads only titles. */
export async function listTenantAccessCases(svc: Svc, brokerageId: string): Promise<{ ok: true; cases: Array<{ kind: TenantAccessCaseKind; id: string; label: string; openedAt: string | null }> } | { ok: false; error: string }> {
  const [t, f, e] = await Promise.all([
    svc.from("support_tickets").select("id, subject, status, created_at").eq("brokerage_id", brokerageId).eq("lane", "tenant_to_platform").in("status", ["open", "in_progress"]).order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
    svc.from("platform_sentinel_actions").select("id, title, status, created_at").eq("brokerage_id", brokerageId).in("status", ["proposed", "approved"]).order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
    svc.from("automation_errors").select("id, workflow_name, status, created_at").eq("brokerage_id", brokerageId).in("status", ["open", "investigating"]).order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
  ])
  if (t.error || f.error || e.error) return { ok: false, error: "This brokerage's open cases could not be read. Type an outside reference instead, or try again." }
  type R = { id: string; subject?: string | null; title?: string | null; workflow_name?: string | null; created_at?: string | null }
  return {
    ok: true,
    cases: [
      ...((t.data ?? []) as R[]).map((r) => ({ kind: "support_ticket" as const, id: r.id, label: `Ticket: ${words(r.subject) || "untitled"}`, openedAt: r.created_at ?? null })),
      ...((f.data ?? []) as R[]).map((r) => ({ kind: "platform_finding" as const, id: r.id, label: `Finding: ${words(r.title) || "untitled"}`, openedAt: r.created_at ?? null })),
      ...((e.data ?? []) as R[]).map((r) => ({ kind: "system_error" as const, id: r.id, label: `Error in ${words(r.workflow_name) || "an automation"}`, openedAt: r.created_at ?? null })),
    ],
  }
}

/** Load + decide in one call — what every support-view door asks before it reads a tenant. Fail closed on an unreadable row. */
export async function loadTenantAccessGrant(svc: Svc, p: { grantId: string | null | undefined; actorUserId: string; brokerageId: string; now?: Date }): Promise<TenantAccessDecision> {
  const now = p.now ?? new Date()
  if (!p.grantId || !UUID_RE.test(p.grantId)) return decideTenantAccessGrant({ row: null, ended: false, actorUserId: p.actorUserId, brokerageId: p.brokerageId, now })
  const { data, error } = await svc.from("superadmin_audit_log").select("id, action, actor_user_id, target_type, target_id, created_at, details").eq("id", p.grantId).maybeSingle()
  if (error) return { ok: false, code: "unreadable", error: "The support access record could not be read. Nothing was shown." }
  const { data: ends, error: endErr } = await svc.from("superadmin_audit_log").select("id, details")
    .eq("action", TENANT_ACCESS_ACTIONS.end).eq("target_type", TENANT_ACCESS_TARGET_TYPE).eq("target_id", p.brokerageId).eq("actor_user_id", p.actorUserId)
    .order("created_at", { ascending: false }).limit(200)
  if (endErr) return { ok: false, code: "unreadable", error: "The support access record could not be read. Nothing was shown." }
  const ended = ((ends ?? []) as Array<{ details?: Record<string, unknown> | null }>).some((r) => (r.details ?? {}).grant_id === p.grantId)
  return decideTenantAccessGrant({ row: (data as TenantAccessGrantRow | null) ?? null, ended, actorUserId: p.actorUserId, brokerageId: p.brokerageId, now })
}

/** The caller's newest LIVE grant on this tenant, if any — so a page reload keeps the access the staff member already opened. */
export async function findLiveTenantAccessGrant(svc: Svc, p: { actorUserId: string; brokerageId: string; now?: Date }): Promise<TenantAccessDecision> {
  const now = p.now ?? new Date()
  const { data, error } = await svc.from("superadmin_audit_log").select("id, action, actor_user_id, target_type, target_id, created_at, details")
    .eq("action", TENANT_ACCESS_ACTIONS.grant).eq("target_type", TENANT_ACCESS_TARGET_TYPE).eq("target_id", p.brokerageId).eq("actor_user_id", p.actorUserId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (error) return { ok: false, code: "unreadable", error: "The support access record could not be read. Nothing was shown." }
  if (!data) return decideTenantAccessGrant({ row: null, ended: false, actorUserId: p.actorUserId, brokerageId: p.brokerageId, now })
  return loadTenantAccessGrant(svc, { grantId: String((data as { id: string }).id), actorUserId: p.actorUserId, brokerageId: p.brokerageId, now })
}

/** APPEND one tenant-access row (grant, view, end, directory view). Counted: a row not returned is a row not written. */
export async function recordTenantAccessEntry(svc: Svc, e: {
  action: (typeof TENANT_ACCESS_ACTIONS)[keyof typeof TENANT_ACCESS_ACTIONS]
  actorUserId: string; actorEmail: string | null; brokerageId: string | null; details: Record<string, unknown>
  ipAddress?: string | null; userAgent?: string | null
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data, error } = await svc.from("superadmin_audit_log").insert({
    action: e.action, actor_user_id: e.actorUserId, actor_email: e.actorEmail,
    target_type: e.brokerageId ? TENANT_ACCESS_TARGET_TYPE : "platform", target_id: e.brokerageId,
    details: e.details, ip_address: e.ipAddress ?? null, user_agent: e.userAgent ?? null,
  }).select("id")
  if (error) return { ok: false, error: "The access record could not be written, so nothing is shown. Try again." }
  const id = ((data ?? []) as Array<{ id?: string }>)[0]?.id
  if (!id) return { ok: false, error: "The access record was not written, so nothing is shown. Try again." }
  return { ok: true, id: String(id) }
}

// ── What a support payload may carry (pure) ──────────────────────────────────────────────────────────────────────────────
// Provider secrets and payment instruments never reach a support view: a key that names one is replaced, and so is any value
// shaped like one wherever it sits (a Stripe or Twilio credential pasted into a free-text metadata blob is still a credential).
const SECRET_KEY_RE = /(secret|password|passwd|api_?key|private_?key|signing_?key|credential|auth_?code|(access|refresh|auth|bearer|session|id|api)_?token|^token$|_sid$|^sid$|stripe_|payment_method|card_?(number|last4|brand|exp)|^card$|iban|routing_?number|account_?number|bank_?account|cvc|cvv)/i
// A credential-shaped TOKEN anywhere inside a string (a Stripe or Twilio id pasted into a note is still that id). Prefix ids must
// carry a digit, so a status word such as "in_progress" or "sub_account" is never taken for one; a 13-19 digit run is hidden
// only when it passes the card checksum (Luhn), so an ordinary long number stays readable.
const SECRET_TOKEN_RE = /\b(?:(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+|(?:pm|cus|sub|in|pi|ch|card|ba|src|seti|acct|re|tok)_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}|(?:AC|SK|PN|MG)[0-9a-f]{32}|xox[abp]-[A-Za-z0-9-]{8,}|ghp_[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_.-]+|\d(?:[ -]?\d){12,18})\b/g
function passesLuhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return digits.length >= 13 && sum % 10 === 0
}
export const REDACTED_MARK = "[hidden]"
const UUID_IN_TEXT_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
export function redactSupportPayload<T>(value: T): { value: T; redacted: string[] } {
  const redacted: string[] = []
  const walk = (v: unknown, path: string): unknown => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`))
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        const p = path ? `${path}.${k}` : k
        if (SECRET_KEY_RE.test(k) && x !== null && x !== undefined && x !== "" && typeof x !== "boolean") { redacted.push(p); out[k] = REDACTED_MARK; continue }
        out[k] = walk(x, p)
      }
      return out
    }
    if (typeof v === "string") {
      let hit = false
      // A record id is not a card: digit groups inside a uuid ("11111111-0000-4000-…") can pass the checksum by chance.
      const uuidSpans = [...v.matchAll(UUID_IN_TEXT_RE)].map((u) => [u.index ?? 0, (u.index ?? 0) + u[0].length] as const)
      const cleaned = v.replace(SECRET_TOKEN_RE, (m: string, offset: number) => {
        const digits = m.replace(/[ -]/g, "")
        if (/^\d+$/.test(digits) && (!passesLuhn(digits) || uuidSpans.some(([a, b]) => offset >= a && offset + m.length <= b))) return m
        hit = true
        return REDACTED_MARK
      })
      if (hit) { redacted.push(path || "(value)"); return cleaned }
    }
    return v
  }
  return { value: walk(value, "") as T, redacted }
}

// ── Tenant health (pure) — the directory's one-word answer to "is this customer OK?" ─────────────────────────────────────
export type TenantHealth = "healthy" | "attention" | "at_risk"
export const TENANT_HEALTH_LABELS: Record<TenantHealth, string> = { healthy: "Healthy", attention: "Needs attention", at_risk: "At risk" }
// The parameter is `tenant` (a brokerages row's status), never `t`: this file also binds `t` to a support_tickets row
// (:568), and a one-letter name shared across functions reads as that table to a name-based vocabulary scanner.
/** The health reason a billed customer with no monthly price on record carries (wave 159 round QZ, lane FJ). */
export const PRICE_MISSING_REASON = "Paying, but no price on record"
export function tenantHealthOf(tenant: {
  status: string | null; subscriptionStatus: string | null; quotaStatus: string | null
  openIncidents: number; setupComplete: boolean; peopleCount: number
  /** WAVE 159 round QZ (lane FJ): the customer is billed (an active or past-due subscription) but no monthly price is on record
   *  for its plan. The directory used to print $0.00 beside "Paying" and call the tenant healthy — an anomaly an operator must see. */
  priceMissing?: boolean
}): { level: TenantHealth; reasons: string[] } {
  const risk: string[] = [], watch: string[] = []
  if (tenant.priceMissing) watch.push(PRICE_MISSING_REASON)
  if (tenant.status === "suspended") risk.push("Suspended")
  if (tenant.status === "cancelled" || tenant.status === "archived") risk.push("No longer a paying customer")
  if (tenant.subscriptionStatus === "past_due") risk.push("Payment past due")
  if (tenant.quotaStatus === "blocked") risk.push("AI allowance used up")
  if (tenant.openIncidents >= 3) risk.push(`${tenant.openIncidents} open incidents`)
  else if (tenant.openIncidents > 0) watch.push(tenant.openIncidents === 1 ? "1 open incident" : `${tenant.openIncidents} open incidents`)
  if (tenant.quotaStatus === "warning") watch.push("AI allowance nearly used")
  if (tenant.subscriptionStatus === "paused") watch.push("Billing paused")
  if (!tenant.setupComplete) watch.push("Setup not finished")
  if (tenant.peopleCount === 0) watch.push("No one has joined yet")
  if (risk.length) return { level: "at_risk", reasons: [...risk, ...watch] }
  if (watch.length) return { level: "attention", reasons: watch }
  return { level: "healthy", reasons: [] }
}
