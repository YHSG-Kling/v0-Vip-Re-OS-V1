"use server"

// app/actions/superadmin/impersonation.ts
// ─────────────────────────────────────────────────────────────────────────────
// STAFF "ACT AS TENANT" — enter/exit a tenant as platform staff (GoHighLevel model).
// Gated to platform staff (superadmin/support). Every enter + exit is written to
// superadmin_audit_log (actor = the real staff member, target = the tenant), and each
// session auto-expires. While a session is active, getAgentContext resolves the target
// tenant's workspace context (see lib/platform/impersonation.ts).

import { createServiceClient } from "@/lib/supabase/service"
import { requirePlatformStaff, requirePlatformCapability, requirePlatformStepUp } from "@/lib/auth/platform-guard"
import {
  startImpersonation, endImpersonation, loadActiveImpersonation, endImpersonationSessionById, isSessionActive,
  loadSupportGrantFacts, decideSupportGrant, recordSupportGrantEntry, isSupportGrantAudience,
  SUPPORT_GRANT_ACTIONS, SUPPORT_GRANT_TARGET_TYPE, SUPPORT_GRANT_REASON_MIN, BREAK_GLASS_REASON_MIN, BREAK_GLASS_TTL_MINUTES,
  loadTenantAccessGrant,
  type ImpersonationMode, type SupportGrantAudience,
} from "@/lib/platform/impersonation"
import { platformStaffCan, forgedIdentityFieldsIn, FORGED_IDENTITY_REFUSAL } from "@/lib/platform/platform-staff-roster"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

async function audit(actorUserId: string, actorEmail: string, action: string, targetId: string, details: Record<string, unknown>) {
  try {
    const svc = createServiceClient()
    const h = await headers()
    await svc.from("superadmin_audit_log").insert({
      actor_user_id: actorUserId, actor_email: actorEmail, action, target_type: "brokerage", target_id: targetId,
      details, ip_address: h.get("x-forwarded-for") ?? h.get("x-real-ip"), user_agent: h.get("user-agent"),
    })
  } catch (err) { console.error("[impersonation audit] failed:", err) }
}

export interface ActiveImpersonation {
  active: boolean
  sessionId?: string
  targetBrokerageId?: string
  targetBrokerageName?: string
  targetUserId?: string | null
  /** Resolved display name when the session targets a specific USER (user-granular). */
  targetUserName?: string | null
  mode?: ImpersonationMode
  expiresAt?: string
  /** WAVE 159 ROUND Y (Y6, N25): whether this session may CHANGE the tenant's seller decisions, in plain words (reading needs no grant). */
  grant?: { canWrite: boolean; basis: "approved" | "break_glass" | null; validUntil: string | null; words: string; reviewPending: boolean; breakGlassUsed: boolean }
  /** Other staff members' FULL sessions waiting on this viewer (impersonate-capable staff only): approve one, or review its break-glass. */
  queue?: SupportGrantQueueItem[]
}

export interface SupportGrantQueueItem {
  sessionId: string
  actorEmail: string | null
  tenantName: string | null
  sessionReason: string | null
  expiresAt: string
  /** "needs_approval" — no approval yet; "needs_review" — a break-glass nobody independent has reviewed yet. */
  waitingFor: "needs_approval" | "needs_review"
  breakGlassReason: string | null
}

/** Enter a tenant — begin an audited impersonation session.
 *
 *  LANDING ROUTE: `redirectTo` is where the staff member should land. Staff/agent
 *  targets go through /dashboard (the entry router resolves their role route). A
 *  user_type='contact' target is a PORTAL CLIENT — their workspace is
 *  /portal/[contactId], so we resolve their contact row (contact_user_id link
 *  first, then email within the tenant) and land the impersonator THERE.
 *
 *  THE REASON IS THE CASE (wave 159 round QZ, lane QP, gate QZ06). The god console used to send a hard-coded reason —
 *  "god-console enter" (enter-tenant-button.tsx), "god-console view-as-user" / "god-console enter-as-user"
 *  (tenant-users-panel.tsx) — so every session row's "stated reason" said nothing about why anyone walked the account.
 *  On a CUSTOMER's workspace the body's reason is now ignored: the door requires the caller's own live tenant read grant
 *  (`grantId`, lib/platform/impersonation.ts:loadTenantAccessGrant) and writes the session reason FROM it — the purpose,
 *  the case and the note recorded when the grant was opened. A FULL (write-capable) session on a customer's workspace also
 *  needs STEP-UP (lib/auth/platform-guard.ts:requirePlatformStepUp). A DEMO workspace (brokerages.is_demo true) is a
 *  showroom: no grant, no step-up, but a stated reason of at least SUPPORT_GRANT_REASON_MIN characters. */
export async function enterTenantAction(params: {
  brokerageId: string
  targetUserId?: string | null
  mode?: ImpersonationMode
  reason?: string
  /** The caller's own live tenant read grant on this brokerage (required for a customer's workspace). */
  grantId?: string | null
}): Promise<{ ok: boolean; error?: string; expiresAt?: string; redirectTo?: string }> {
  const auth = await requirePlatformStaff()
  if (!auth.ok) return auth
  if (forgedIdentityFieldsIn(params).length) return { ok: false, error: FORGED_IDENTITY_REFUSAL }
  if (!params.brokerageId) return { ok: false, error: "Target brokerage required" }

  const svc = createServiceClient()
  const { data: brk, error: brkErr } = await svc.from("brokerages").select("id, name, is_demo").eq("id", params.brokerageId).maybeSingle()
  if (brkErr) return { ok: false, error: "Could not read that workspace right now. Nothing was opened; try again." }
  if (!brk) return { ok: false, error: "Brokerage not found" }
  // WAVE 159 ROUND Y (addendum DG-09, "role-appropriate tenant selection"; finding of lane Y6): entering a customer's
  // workspace opens its people and records, so it is a support act — the `impersonate` capability (support, admin,
  // superadmin; lib/platform/platform-staff-roster.ts CAPS). A demo workspace (brokerages.is_demo, set only by
  // lib/platform/demo-tenant-provisioning.ts) is a showroom any platform staff seat may tour, marketing included.
  // Only an explicit true is a demo: a missing or null flag is a customer's workspace (fail closed).
  if (!platformStaffCan(auth.role, "impersonate") && (brk as any).is_demo !== true) {
    return { ok: false, error: "Opening a customer's workspace is a support act, and your platform role may tour demo workspaces only. Nothing was opened." }
  }
  const mode: ImpersonationMode = params.mode === "read_only" ? "read_only" : "full"
  let reason: string
  let grantEvidence: Record<string, unknown> = {}
  if ((brk as any).is_demo === true) {
    reason = (params.reason ?? "").trim()
    if (reason.length < SUPPORT_GRANT_REASON_MIN) return { ok: false, error: `Say why you are touring this demo workspace (at least ${SUPPORT_GRANT_REASON_MIN} characters). Nothing was opened.` }
  } else {
    const live = await loadTenantAccessGrant(svc, { grantId: params.grantId ?? null, actorUserId: auth.userId, brokerageId: params.brokerageId })
    if (!live.ok) return { ok: false, error: `${live.error} Acting as someone in a customer's workspace starts from a recorded support case.` }
    if (mode === "full") {
      const stepUp = await requirePlatformStepUp()
      if (!stepUp.ok) return { ok: false, error: stepUp.error }
    }
    reason = `${live.grant.purposeLabel} · ${live.grant.caseLabel} · ${live.grant.note}`.slice(0, 600)
    grantEvidence = { grant_id: live.grant.id, purpose: live.grant.purpose, case_kind: live.grant.caseKind, case_id: live.grant.caseId }
  }
  // A named target user must actually belong to the target tenant.
  let redirectTo = "/dashboard"
  if (params.targetUserId) {
    const { data: tu } = await svc.from("users").select("id, brokerage_id, user_type, email").eq("id", params.targetUserId).maybeSingle()
    if (!tu || (tu as any).brokerage_id !== params.brokerageId) return { ok: false, error: "Target user is not in that tenant" }
    if ((tu as any).user_type === "contact") {
      // Portal client — land on THEIR portal. contact_user_id is the canonical
      // link (stamped by ensureContactPortalUser); email+brokerage is the fallback
      // for pre-backfill rows.
      const { data: byLink } = await svc.from("contacts")
        .select("id").eq("contact_user_id", params.targetUserId).eq("brokerage_id", params.brokerageId)
        .is("deleted_at", null).limit(1).maybeSingle()
      let contactId: string | null = (byLink as any)?.id ?? null
      if (!contactId && (tu as any).email) {
        const { data: byEmail } = await svc.from("contacts")
          .select("id").ilike("email", (tu as any).email).eq("brokerage_id", params.brokerageId)
          .is("deleted_at", null).limit(1).maybeSingle()
        contactId = (byEmail as any)?.id ?? null
      }
      if (contactId) redirectTo = `/portal/${contactId}`
      // No contact row resolvable → honest fallback to /dashboard (entry router).
    }
  }
  const h = await headers()
  const started = await startImpersonation({
    actorUserId: auth.userId, actorEmail: auth.email,
    targetBrokerageId: params.brokerageId, targetUserId: params.targetUserId ?? null,
    mode, reason,
    ipAddress: h.get("x-forwarded-for") ?? h.get("x-real-ip"), userAgent: h.get("user-agent"),
    client: svc,
  })
  if (!started.ok) return { ok: false, error: started.error }

  await audit(auth.userId, auth.email, "impersonation.enter", params.brokerageId, {
    session_id: started.sessionId, target_user_id: params.targetUserId ?? null, mode,
    reason, expires_at: started.expiresAt, brokerage_name: (brk as any).name,
    redirect_to: redirectTo, ...grantEvidence,
  })
  revalidatePath("/dashboard")
  return { ok: true, expiresAt: started.expiresAt, redirectTo }
}

/** Exit the current tenant — end the active impersonation session. */
export async function exitTenantAction(): Promise<{ ok: boolean; error?: string }> {
  const auth = await requirePlatformStaff()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const active = await loadActiveImpersonation(auth.userId, svc)
  const ended = await endImpersonation(auth.userId, svc)
  if (!ended.ok) return { ok: false, error: "Could not end the impersonation session — it is still active." }
  if (active) {
    await audit(auth.userId, auth.email, "impersonation.exit", active.targetBrokerageId, {
      session_id: ended.endedSessionId ?? active.id, target_user_id: active.targetUserId,
    })
  }
  revalidatePath("/dashboard")
  return { ok: true }
}

/** The caller's active impersonation (for the banner + entry-button state). */
export async function getActiveImpersonationAction(): Promise<ActiveImpersonation> {
  const auth = await requirePlatformStaff()
  if (!auth.ok) return { active: false }
  const svc = createServiceClient()
  // WAVE 159 ROUND Y (Y6, N25): the sessions of OTHER staff waiting on this viewer — only a staff role that may act in a tenant
  // approves or reviews one (the same `impersonate` capability), and never their own.
  const queue = platformStaffCan(auth.role, "impersonate") ? await supportGrantQueue(svc, auth.userId) : []
  const s = await loadActiveImpersonation(auth.userId, svc)
  if (!s) return { active: false, queue }
  const grant = await grantWords(svc, auth.userId, s.targetBrokerageId)
  const [{ data: brk }, { data: tu }] = await Promise.all([
    svc.from("brokerages").select("name").eq("id", s.targetBrokerageId).maybeSingle(),
    s.targetUserId
      ? svc.from("users").select("first_name, last_name, email").eq("id", s.targetUserId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  // User-granular sessions name the target USER in the banner (name falls back to email).
  const targetUserName = tu
    ? ([(tu as any).first_name, (tu as any).last_name].filter(Boolean).join(" ") || (tu as any).email || null)
    : null
  return {
    active: true, sessionId: s.id, targetBrokerageId: s.targetBrokerageId,
    targetBrokerageName: (brk as any)?.name ?? null, targetUserId: s.targetUserId, targetUserName,
    mode: s.mode, expiresAt: s.expiresAt, grant, queue,
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE SUPPORT GRANT DOORS (wave 159 round Y, lane Y6 — G159-N25, addendum DG-09). The decision is lib/platform/impersonation.ts
// decideSupportGrant; these two doors only RECORD its inputs on the platform audit log, each gated by the `impersonate`
// capability re-read on this call (requirePlatformCapability), and each refusing the one thing the rule forbids: a person
// approving or reviewing their own session. Their caller is the staff banner (app/components/layout/impersonation-banner.tsx).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** ANOTHER staff member's decision on a session: approve it for changing the tenant's seller decisions, or review its break-glass. */
export async function decideSupportGrantAction(params: {
  sessionId: string
  decision: "approve" | "uphold" | "reject"
  reason: string
  audience?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const auth = await requirePlatformCapability("impersonate")
  if (!auth.ok) return { ok: false, error: "Only platform staff who may act in a tenant approve or review a support session." }
  const reason = String(params.reason ?? "").trim()
  if (reason.length < SUPPORT_GRANT_REASON_MIN) return { ok: false, error: `Say why, in at least ${SUPPORT_GRANT_REASON_MIN} characters — it is kept with your decision.` }
  if (!["approve", "uphold", "reject"].includes(String(params.decision))) return { ok: false, error: "Choose approve, uphold or reject." }
  const svc = createServiceClient()
  const { data: s, error } = await svc.from("platform_impersonation_sessions")
    .select("id, actor_user_id, actor_email, target_brokerage_id, target_user_id, mode, reason, started_at, expires_at, ended_at")
    .eq("id", String(params.sessionId ?? "")).maybeSingle()
  if (error) return { ok: false, error: "The support session could not be read — nothing was recorded." }
  if (!s) return { ok: false, error: "That support session was not found." }
  const sess = s as Record<string, any>
  // NEVER SELF-APPROVAL — and never a self-review of one's own break-glass.
  if (sess.actor_user_id === auth.userId) return { ok: false, error: "You cannot approve or review your own support session — another platform staff member must." }
  if (!isSessionActive({ ended_at: sess.ended_at ?? null, expires_at: String(sess.expires_at ?? "") })) return { ok: false, error: "That support session has already ended." }
  if (sess.mode !== "full") return { ok: false, error: "That support session is read-only — it changes nothing, so there is nothing to approve." }
  const h = await headers()
  const where = { ipAddress: h.get("x-forwarded-for") ?? h.get("x-real-ip"), userAgent: h.get("user-agent") }
  if (params.decision === "approve") {
    if (!isSupportGrantAudience(params.audience)) return { ok: false, error: "Choose who is told of each change made under this approval." }
    const wrote = await recordSupportGrantEntry(svc, {
      action: SUPPORT_GRANT_ACTIONS.approve, actorUserId: auth.userId, actorEmail: auth.email, sessionId: String(sess.id), ...where,
      details: { purpose: "seller_decision_log", brokerage_id: sess.target_brokerage_id, session_actor_user_id: sess.actor_user_id, target_user_id: sess.target_user_id ?? null, audience: params.audience as SupportGrantAudience, reason, expires_at: sess.expires_at, session_reason: sess.reason ?? null },
    })
    if (!wrote.ok) return { ok: false, error: wrote.error }
    revalidatePath("/dashboard")
    return { ok: true }
  }
  // A REVIEW needs a break-glass on that session to review.
  const facts = await loadSupportGrantFacts(svc, String(sess.actor_user_id))
  if (!facts.ok) return { ok: false, error: facts.error }
  if (facts.facts.session?.id !== String(sess.id) || facts.facts.breakGlass.length === 0) return { ok: false, error: "No break-glass was declared on that session, so there is nothing to review." }
  const wrote = await recordSupportGrantEntry(svc, {
    action: SUPPORT_GRANT_ACTIONS.review, actorUserId: auth.userId, actorEmail: auth.email, sessionId: String(sess.id), ...where,
    details: { purpose: "seller_decision_log", brokerage_id: sess.target_brokerage_id, session_actor_user_id: sess.actor_user_id, verdict: params.decision === "uphold" ? "upheld" : "rejected", reason },
  })
  if (!wrote.ok) return { ok: false, error: wrote.error }
  if (params.decision === "reject") {
    // A rejected break-glass ENDS the session at once (decideSupportGrant also refuses any further write on it).
    const ended = await endImpersonationSessionById(String(sess.id), svc)
    if (!ended.ok) return { ok: false, error: "The rejection was recorded, but the session could not be ended right now — it can no longer change anything; end it again in a moment." }
  }
  revalidatePath("/dashboard")
  return { ok: true }
}

/**
 * BREAK-GLASS — the staff member ON a full session declares an emergency, alone. Bounded: once per session, a reason of at least
 * BREAK_GLASS_REASON_MIN characters, at most BREAK_GLASS_TTL_MINUTES and never past the session; reviewed afterwards by another
 * staff member (decideSupportGrantAction), whose rejection ends the session.
 */
export async function declareBreakGlassAction(params: { reason: string; audience: string }): Promise<{ ok: boolean; error?: string; validUntil?: string }> {
  const auth = await requirePlatformCapability("impersonate")
  if (!auth.ok) return { ok: false, error: "Only platform staff who may act in a tenant can declare a break-glass." }
  const reason = String(params.reason ?? "").trim()
  if (reason.length < BREAK_GLASS_REASON_MIN) return { ok: false, error: `A break-glass needs a reason of at least ${BREAK_GLASS_REASON_MIN} characters — it is reviewed by another staff member.` }
  if (!isSupportGrantAudience(params.audience)) return { ok: false, error: "Choose who is told of each change made under the break-glass." }
  const svc = createServiceClient()
  const facts = await loadSupportGrantFacts(svc, auth.userId)
  if (!facts.ok) return { ok: false, error: facts.error }
  const sess = facts.facts.session
  if (!sess) return { ok: false, error: "Enter the tenant first — a break-glass belongs to a support session." }
  if (sess.mode !== "full") return { ok: false, error: "This support session is read-only — a read-only session never changes a tenant's records." }
  if (facts.facts.breakGlass.length > 0) return { ok: false, error: "A break-glass was already declared on this session — end it and start a new one, or ask another staff member to approve it." }
  const validUntil = new Date(Math.min(Date.now() + BREAK_GLASS_TTL_MINUTES * 60_000, Date.parse(sess.expiresAt))).toISOString()
  const h = await headers()
  const wrote = await recordSupportGrantEntry(svc, {
    action: SUPPORT_GRANT_ACTIONS.breakGlass, actorUserId: auth.userId, actorEmail: auth.email, sessionId: sess.id,
    ipAddress: h.get("x-forwarded-for") ?? h.get("x-real-ip"), userAgent: h.get("user-agent"),
    details: { purpose: "seller_decision_log", brokerage_id: sess.targetBrokerageId, session_actor_user_id: sess.actorUserId, target_user_id: sess.targetUserId, audience: params.audience, reason, expires_at: validUntil, review: "pending" },
  })
  if (!wrote.ok) return { ok: false, error: wrote.error }
  revalidatePath("/dashboard")
  return { ok: true, validUntil }
}

/** The grant's state for the staff member's OWN session, in words (not exported: never an endpoint). */
async function grantWords(svc: ReturnType<typeof createServiceClient>, actorUserId: string, tenantId: string): Promise<NonNullable<ActiveImpersonation["grant"]>> {
  const loaded = await loadSupportGrantFacts(svc, actorUserId)
  if (!loaded.ok) return { canWrite: false, basis: null, validUntil: null, words: loaded.error, reviewPending: false, breakGlassUsed: false }
  const decided = decideSupportGrant({ ...loaded.facts, now: new Date(), tenantId, purpose: "seller_decision_log" })
  const breakGlassUsed = loaded.facts.breakGlass.length > 0
  if (!decided.ok) return { canWrite: false, basis: null, validUntil: null, words: decided.error, reviewPending: false, breakGlassUsed }
  return {
    canWrite: true, basis: decided.basis, validUntil: decided.validUntil, reviewPending: decided.reviewPending, breakGlassUsed,
    words: decided.basis === "approved" ? "Approved by another staff member to change this tenant's seller decisions." : "Break-glass: you may change this tenant's seller decisions for a few minutes; another staff member will review it.",
  }
}

/** Other staff members' active FULL sessions that wait on an approval or on a break-glass review (not exported). */
async function supportGrantQueue(svc: ReturnType<typeof createServiceClient>, viewerUserId: string): Promise<SupportGrantQueueItem[]> {
  const nowIso = new Date().toISOString()
  const { data: sessions, error } = await svc.from("platform_impersonation_sessions")
    .select("id, actor_user_id, actor_email, target_brokerage_id, reason, mode, expires_at, ended_at")
    .is("ended_at", null).gt("expires_at", nowIso).eq("mode", "full").neq("actor_user_id", viewerUserId)
    .order("started_at", { ascending: false }).limit(20)
  if (error || !sessions?.length) return []
  const ids = (sessions as Array<{ id: string }>).map((x) => x.id)
  const [{ data: rows }, { data: brks }] = await Promise.all([
    svc.from("superadmin_audit_log").select("action, actor_user_id, target_id, details").eq("target_type", SUPPORT_GRANT_TARGET_TYPE).in("target_id", ids),
    svc.from("brokerages").select("id, name").in("id", (sessions as Array<{ target_brokerage_id: string }>).map((x) => x.target_brokerage_id)),
  ])
  const names = new Map(((brks ?? []) as Array<{ id: string; name: string | null }>).map((b) => [b.id, b.name]))
  const grantRows = (rows ?? []) as Array<{ action: string; actor_user_id: string | null; target_id: string; details: Record<string, unknown> | null }>
  const out: SupportGrantQueueItem[] = []
  for (const s of sessions as Array<Record<string, any>>) {
    const mine = grantRows.filter((g) => g.target_id === s.id)
    const approved = mine.some((g) => g.action === SUPPORT_GRANT_ACTIONS.approve && g.actor_user_id && g.actor_user_id !== s.actor_user_id)
    const glass = mine.find((g) => g.action === SUPPORT_GRANT_ACTIONS.breakGlass)
    const reviewed = mine.some((g) => g.action === SUPPORT_GRANT_ACTIONS.review && g.actor_user_id && g.actor_user_id !== s.actor_user_id)
    const base = { sessionId: String(s.id), actorEmail: s.actor_email ?? null, tenantName: names.get(s.target_brokerage_id) ?? null, sessionReason: s.reason ?? null, expiresAt: String(s.expires_at) }
    if (glass && !reviewed) out.push({ ...base, waitingFor: "needs_review", breakGlassReason: typeof glass.details?.reason === "string" ? (glass.details.reason as string) : null })
    else if (!approved && !glass) out.push({ ...base, waitingFor: "needs_approval", breakGlassReason: null })
  }
  return out
}
