/**
 * System 5.3: CMA & Listing Presentation Governance Engine
 * Server Actions (Public API)
 * 
 * Provides server actions for:
 * - Decision state evaluation
 * - CMA quality checking
 * - Net sheet validity checking
 * - Presentation readiness
 * - Decision reversal validation
 * - Event logging
 * 
 * This is GOVERNANCE ONLY - no execution logic
 */

"use server"

import { evaluateDecisionReadiness, isDecisionReady, validateDecisionReversal, type DecisionReadinessInput } from "@/lib/seller-decision-governance/decision-readiness-engine"
import { evaluateCMAQuality, deriveCMAQualityFromEvents, type CMAQualityInput } from "@/lib/seller-decision-governance/cma-quality-evaluator"
import { validateNetSheetValidity, deriveNetSheetValidityFromEvents, emitNetSheetExpirationWarning, type NetSheetValidityInput } from "@/lib/seller-decision-governance/net-sheet-validator"
import { evaluatePresentationReadiness, derivePresentationReadinessFromEvents } from "@/lib/seller-decision-governance/presentation-readiness"
import { logDecisionTransition, logCMAQualityVerified, logNetSheetEvent, logPresentationEvent, logDecisionReversal, queryDecisionHistory, type DecisionTransitionEvent, type DecisionReversalEvent } from "@/lib/seller-decision-governance/decision-logger"
import { getAllStates, getMilestoneStates, getStateDefinition, type SellerDecisionState } from "@/lib/seller-decision-governance/decision-state-definitions"
import { isValidUUID } from "@/lib/validations"
import { createClient } from "@/lib/supabase/server"
import { readRoleGrants } from "@/lib/auth/role-grants"

/** WAVE 155 (lane 155R12): ONE action-ledger receipt per user-initiated write, through the one helper (lib/kernel/action-ledger.ts
 *  ledgerSessionAction) with NO key — recording only, so a second save runs again and leaves a second receipt. Tenant and actor are
 *  the SESSION's (each caller resolves them). The helper answers `{ success, error }` WITHOUT running only when it refused the
 *  claim; callers here read their own result shape, so only that refusal maps through `refused` — a run's value is returned as is.
 *  A caller with NO tenant (platform staff) has no valid receipt row: never invented (CLAUDE.md §4) — it runs exactly as before. */
async function withReceipt<T, R>(rc: { brokerageId: string | null; userId: string; agentId?: string | null; action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> }, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!rc.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: rc.brokerageId, action: rc.action, actor: { type: "user", userId: rc.userId, agentId: rc.agentId ?? null }, subject: rc.subject, riskClass: rc.riskClass, reasonCode: "HUMAN_REQUESTED", detail: rc.detail ?? null }, () => { ran = true; return run() })
  return ran ? out as T : refused((out as { error?: string }).error ?? "The action was not recorded, so it did not run.")
}
import {
  isBrokerageFinanceAdmin,
  isBrokerageFinanceAdminGrantRole,
  type UserRole,
} from "@/lib/auth/resolve-user-role"

// ─── THE ACTOR IS RESOLVED HERE, NEVER ACCEPTED ──────────────────────────────
//
// Every action in this file used to take the acting role as an ARGUMENT. The one
// live caller (offers-manager-client) passed the string literal "agent" at all
// three of them, from a component that already held the real role in a prop — so
// a broker_owner's override was recorded as an agent's, and a client could have
// named any role it liked. An audit trail whose subject is supplied by the thing
// being audited is not an audit trail.
//
// These helpers derive the actor from the SESSION. `user_type` is the seat and a
// role GRANT adds capability on top of it (owner ruling), so both halves are
// read — the same two halves public.is_brokerage_finance_admin() reads, which is
// why the grant is PINNED to the caller's own brokerage exactly as the SQL pins
// it. A grant administering a different brokerage authorises nothing.
/**
 * WAVE 159 ROUND Y (lane Y6, G159-N25 — addendum DG-09, Dec 9 precedence: "platform READ stays; platform WRITE to tenant seller
 * decisions needs the grant"). A platform staff member inside an ACTIVE support session (lib/platform/impersonation.ts
 * resolveActiveImpersonation — the ONE act-as resolver getAgentContext also uses; no second one) is the session's seat in the
 * session's tenant: the named user's (a grant walks that account and never exceeds it), or, for a tenant-level session, the
 * tenant view (`tenantLevel`). `actAs` says so; every decision-log WRITE below then also needs the support grant
 * (requireLogWriter). A platform role with NO session stays its own home seat, exactly as before — there is no blanket write.
 */
type ActAs = { sessionId: string; impersonatorUserId: string; mode: string; tenantLevel: boolean }
type Caller = { userId: string; brokerageId: string | null; userType: UserRole; actAs?: ActAs | null; platformStaff?: boolean }

async function requireCaller(): Promise<{ ok: true; caller: Caller } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  // DESTRUCTURE THE ERROR: supabase-js RESOLVES a refused query, so `data` alone
  // reports "RLS denied this read" as "this user has no row" — which would then
  // be stamped into the audit trail as user_type 'agent'.
  const { data: u, error } = await supabase
    .from("users").select("user_type, brokerage_id, platform_role").eq("id", user.id).maybeSingle()
  if (error) return { ok: false, error: `Could not read the caller's profile: ${error.message}` }
  if (!u) return { ok: false, error: "Unauthorized" }
  // Platform staff are named by users.platform_role alone (CLAUDE.md §4) — a row without one is never asked about a session.
  const platformRole = (u as { platform_role?: string | null }).platform_role ?? null
  const { resolvePlatformRoleIdentity } = await import("@/lib/platform/platform-staff-roster")
  const resolvedRole: unknown = platformRole ? resolvePlatformRoleIdentity(u.user_type ?? null, platformRole) : null
  const staffRole = typeof resolvedRole === "string" && resolvedRole ? resolvedRole : null
  if (staffRole) {
    const { resolveActiveImpersonation } = await import("@/lib/platform/impersonation")
    const imp = await resolveActiveImpersonation(user.id, staffRole)
    if (imp && typeof imp.sessionId === "string" && typeof imp.brokerageId === "string" && imp.brokerageId) {
      return {
        ok: true,
        caller: {
          userId: imp.userId, brokerageId: imp.brokerageId, userType: (imp.userType || "admin") as UserRole, platformStaff: true,
          actAs: { sessionId: imp.sessionId, impersonatorUserId: imp.impersonatorUserId, mode: imp.mode, tenantLevel: imp.userId === user.id },
        },
      }
    }
  }
  return {
    ok: true,
    caller: {
      userId: user.id,
      brokerageId: u.brokerage_id ?? null,
      userType: (u.user_type || "agent") as UserRole,
      actAs: null,
      platformStaff: !!staffRole,
    },
  }
}

type GrantOk = Extract<import("@/lib/platform/impersonation").SupportGrantDecision, { ok: true }>
/** The seller's OWN answers — recorded by the listing's agent, who heard them; never from a support session (Y6, N25). */
const SELLER_OWN_OUTCOMES: ReadonlySet<string> = new Set(["SELLER_DECISION_DECLINED", "SELLER_DECISION_DEFERRED"])

/**
 * THE WRITE HALF (wave 159 round Y, lane Y6, G159-N25). A caller NOT in a support session passes (their seat's reach was asked by
 * requireListingCaller). A caller IN one also needs: a FULL session; a write that is not the seller's own answer, a reversal of
 * one, or an override of a check (a support session never approves for the brokerage or speaks for the seller); and the SUPPORT
 * GRANT for this session, tenant and purpose (decideSupportGrant — another staff member's approval, or a bounded break-glass;
 * never self-approval). Every refusal of a support-session write leaves one row on the platform audit log. Fail closed.
 */
async function requireLogWriter(
  caller: Caller,
  listingId: string,
  door: string,
  what: { override?: boolean; outcome?: string | null; reversal?: boolean } = {},
): Promise<{ ok: true; grant: GrantOk | null } | { ok: false; error: string }> {
  const act = caller.actAs
  if (!act) return { ok: true, grant: null }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const impersonation = await import("@/lib/platform/impersonation")
  const refuse = async (code: string, error: string): Promise<{ ok: false; error: string }> => {
    const logged = await impersonation.recordSupportGrantEntry(svc, {
      action: impersonation.SUPPORT_GRANT_ACTIONS.refused, actorUserId: act.impersonatorUserId, actorEmail: null, sessionId: act.sessionId,
      details: { purpose: "seller_decision_log", brokerage_id: caller.brokerageId, listing_id: listingId, door, refused: code, acting_for_user_id: act.tenantLevel ? null : caller.userId },
    })
    if (!logged.ok) console.error(`[seller-decision] a REFUSED support-session write (${door}, ${code}) on listing ${listingId} left no audit row: ${logged.error}`)
    return { ok: false, error }
  }
  if (act.mode !== "full") return refuse("read_only", "This support session is read-only — it reads the tenant's seller decisions but never changes them.")
  if (what.override || what.reversal || (what.outcome && SELLER_OWN_OUTCOMES.has(what.outcome))) {
    return refuse("seller_or_brokerage_act", "Declining, deferring or reversing a seller's decision, or overriding one of its checks, is the seller's answer or the brokerage's authority — the listing's agent or the brokerage records it, never a support session.")
  }
  if (!caller.brokerageId) return refuse("no_tenant", "Choose the tenant to act in first — a support session names one.")
  const grant = await impersonation.resolveSupportGrant(svc, { actorUserId: act.impersonatorUserId, tenantId: caller.brokerageId, purpose: "seller_decision_log" })
  if (!grant.ok) return refuse(grant.code, grant.error)
  if (grant.sessionId !== act.sessionId) return refuse("session_changed", "Your support session changed while this was being saved — nothing was changed. Try again.")
  return { ok: true, grant }
}

/**
 * A support-session write's evidence: what the listing's decision log said BEFORE (its latest seller entry), and the grant that
 * permitted it — carried on the new entry (`acted_as`) and on the receipt. Not exported (a "use server" export is an endpoint).
 */
async function supportWriteEvidence(caller: Caller, grant: GrantOk, listingId: string, after: { activity_type: string; summary: Record<string, unknown> }): Promise<{ ok: true; actedAs: Record<string, unknown>; before: Record<string, unknown> | null } | { ok: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { data: prior, error } = await createServiceClient().from("activities").select("activity_type, metadata, created_at")
    .eq("listing_id", listingId).eq("brokerage_id", String(caller.brokerageId)).ilike("activity_type", "seller.%")
    .order("created_at", { ascending: false }).limit(1)
  if (error) return { ok: false, error: "The listing's decision log could not be read, so nothing was changed. Try again in a moment." }
  const last = ((prior ?? []) as Array<{ activity_type: string; metadata: Record<string, unknown> | null; created_at: string }>)[0] ?? null
  const before = last ? { activity_type: last.activity_type, to_state: (last.metadata ?? {}).to_state ?? null, created_at: last.created_at } : null
  return {
    ok: true,
    before,
    actedAs: {
      support_session_id: grant.sessionId, impersonator_user_id: grant.impersonatorUserId, acting_for_user_id: caller.actAs?.tenantLevel ? null : caller.userId,
      grant_basis: grant.basis, approver_user_id: grant.approverUserId, grant_reason: grant.reason, audience: grant.audience, grant_valid_until: grant.validUntil,
      review_pending: grant.reviewPending, before, after,
    },
  }
}

/** Tell the grant's AUDIENCE of a support-session write (in-app). Its loss is reported to the caller, never swallowed. */
async function tellAudience(caller: Caller, grant: GrantOk, listingId: string, what: string): Promise<string | null> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const tenant = String(caller.brokerageId)
  let recipients: string[] = []
  if (grant.audience === "listing_agent") {
    const { data: l, error: lErr } = await svc.from("listings").select("agent_id").eq("id", listingId).eq("brokerage_id", tenant).maybeSingle()
    const agentId = (l as { agent_id?: string | null } | null)?.agent_id ?? null
    if (lErr) return "The change was made, but the listing's agent could not be told right now."
    if (agentId) {
      const { data: a, error: aErr } = await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", tenant).maybeSingle()
      if (aErr) return "The change was made, but the listing's agent could not be told right now."
      const uid = (a as { user_id?: string | null } | null)?.user_id
      if (uid) recipients = [uid]
    }
  } else {
    const seats = grant.audience === "compliance_officer" ? ["compliance_officer"] : ["broker_owner", "broker", "broker_admin", "admin"]
    const { data: us, error: uErr } = await svc.from("users").select("id").eq("brokerage_id", tenant).in("user_type", seats)
    if (uErr) return "The change was made, but the people to tell could not be read right now."
    recipients = ((us ?? []) as Array<{ id: string }>).map((x) => x.id)
  }
  if (recipients.length === 0) return "The change was made, but nobody in the chosen audience could be found to tell."
  const { error } = await svc.from("notifications").insert(recipients.map((user_id) => ({
    user_id, brokerage_id: tenant, type: "support_session_change", channel: "in_app", priority: "high", entity_type: "listing", entity_id: listingId,
    title: "Platform support changed a seller-decision record",
    body: `${what} — recorded by platform support under ${grant.basis === "approved" ? "an approved support session" : "a break-glass that is being reviewed"}. Reason: ${grant.reason}`,
  })))
  return error ? "The change was made, but the people to tell could not be notified right now." : null
}

/**
 * WAVE 159 (lane 159F1, finding R2A-12): WHOSE LISTING. The decision log and its history are the listing's record; the five log
 * writers checked only "signed in" and the history read checked nothing, so any seat (an agent on another agent's listing, a broker
 * of another office, a vendor or contact seat — or another tenant's, by listing id) wrote the seller's decision trail and read it.
 * The reach is the one the listing doors already ask (app/actions/listings.ts requireListingReach): the listing read INSIDE the
 * session tenant, a coordinator only on a listing of a deal ASSIGNED to them (assertAssignedWork, OC-5), everyone else the ONE
 * oversight rule over the listing's agent (assertOverseesAgentWork). Asked BEFORE the receipt, the read or the write. Fail closed.
 */
async function requireListingInReach(caller: Caller, listingId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!caller.brokerageId) {
    // Y6 (N25): platform staff reach a tenant's listings only by entering that tenant (a support session) — said in plain words.
    return { ok: false, error: caller.platformStaff ? "Choose the tenant to act in first — platform staff open a tenant's listings from a support session." : "Your account is not linked to a brokerage yet." }
  }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: row, error } = await svc.from("listings").select("id, agent_id").eq("id", listingId).eq("brokerage_id", caller.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "Could not verify this listing. Nothing was read or changed." }
  if (!row) return { ok: false, error: "Listing not found" }
  // Y6 (N25): a TENANT-LEVEL support session is the tenant view — the session's tenant pinned above is its whole reach (platform
  // READ stays). A session naming a user falls through to THAT user's own reach below. A write also needs the grant (requireLogWriter).
  if (caller.actAs?.tenantLevel) return { ok: true }
  const viewer = { userId: caller.userId, brokerageId: caller.brokerageId, userType: String(caller.userType ?? "") }
  const { toCanonicalRole } = await import("@/lib/security/types")
  const { assertAssignedWork, assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  if (toCanonicalRole(viewer.userType) === "tc") {
    const assigned = await assertAssignedWork(svc as never, viewer, { kind: "listing", id: listingId })
    return assigned.ok ? { ok: true } : { ok: false, error: assigned.error }
  }
  const reach = await assertOverseesAgentWork(svc as never, viewer, { agentId: (row as { agent_id?: string | null }).agent_id ?? null }, "listing")
  return reach.ok ? { ok: true } : { ok: false, error: reach.error }
}

/** requireCaller, then the listing's reach — the one gate every decision-log door below stands on (lane 159F1). */
async function requireListingCaller(listingId: string): Promise<{ ok: true; caller: Caller } | { ok: false; error: string }> {
  const auth = await requireCaller()
  if (!auth.ok) return auth
  const reach = await requireListingInReach(auth.caller, listingId)
  return reach.ok ? auth : { ok: false, error: reach.error }
}

/**
 * THE PLAN of one decision-log write (wave 159 round Y, lane Y6). Each door then writes its OWN receipt (withReceipt, its own
 * action — test:ledger-receipts-customer1 reads it at the door) with what this returns. Outside a support session: exactly as
 * before — the receipt in the seat's name, the logger on the caller's own client, no extra detail. Inside one (a grant in hand
 * from requireLogWriter): the BEFORE read, the receipt in the accountable human's name (the staff member) carrying before → after
 * and the grant, the logger on the service client (the grant was just decided; the entry carries `acted_as`); the door then tells
 * the grant's audience (tellAudience). Not exported (never an endpoint).
 */
type DecisionWritePlan = { ok: true; client: unknown; actedAs: Record<string, unknown> | null; actorUserId: string; detail: (d?: Record<string, unknown>) => Record<string, unknown> | undefined }
async function decisionWritePlan(caller: Caller, grant: GrantOk | null, listingId: string, after: { activity_type: string; summary: Record<string, unknown> }): Promise<DecisionWritePlan | { ok: false; error: string }> {
  if (!grant) return { ok: true, client: undefined, actedAs: null, actorUserId: caller.userId, detail: (d) => d }
  const ev = await supportWriteEvidence(caller, grant, listingId, after)
  if (!ev.ok) return ev
  const { createServiceClient } = await import("@/lib/supabase/service")
  return {
    ok: true, client: createServiceClient(), actedAs: ev.actedAs, actorUserId: grant.impersonatorUserId,
    detail: (d) => ({ ...(d ?? {}), support_session: ev.actedAs, before: ev.before, after: { activity_type: after.activity_type, ...after.summary } }),
  }
}
/** After a support-session write: tell the grant's audience; a loss is a warning to the caller, never swallowed. */
const toldAudience = async (caller: Caller, grant: GrantOk | null, listingId: string, words: string): Promise<string | null> => (grant ? tellAudience(caller, grant, listingId, words) : null)

const withActedAs = (metadata: Record<string, any> | undefined, actedAs: Record<string, unknown> | null): Record<string, any> | undefined =>
  actedAs ? { ...(metadata ?? {}), acted_as: actedAs } : metadata

/**
 * The role this caller may override a seller-decision gate WITH, or null.
 *
 * A governance override here suppresses a failing check on the CMA and the net
 * sheet — the two documents the seller's money decision rests on — so m472 puts
 * it in the BROKERAGE-WIDE MONEY tier, which holds team_lead out. That judgement
 * lives in exactly one place (BROKERAGE_FINANCE_ADMIN_USER_TYPES); this function
 * only decides WHICH of the caller's two identities satisfies it.
 *
 * Returns the qualifying role rather than a boolean, because the qualifying role
 * is what gets written to the audit trail: an admin-by-grant overrode as 'admin',
 * and recording their user_type 'agent' instead would be a false record.
 */
async function resolveOverrideRole(
  caller: Caller,
): Promise<{ ok: true; role: UserRole | null } | { ok: false; error: string }> {
  // Y6 (N25): an override is the BROKERAGE's own authority — a support session never exercises it, whatever seat it acts in.
  if (caller.actAs) return { ok: false, error: "Overriding a seller-decision check is the brokerage's own authority — a support session never makes one." }
  // The pure half first — no I/O for the callers this already answers.
  if (isBrokerageFinanceAdmin({ user_type: caller.userType })) {
    return { ok: true, role: caller.userType }
  }
  // No tenant of their own → no grant can be pinned to one. Same as the SQL.
  if (!caller.brokerageId) return { ok: true, role: null }

  const supabase = await createClient()
  // NEVER .maybeSingle(): user_role_assignments is UNIQUE on (user_id, role), not
  // on user_id, and the second seat this exists to admit holds three grants.
  const res = await readRoleGrants(supabase, caller.userId)
  if (!res.ok) return { ok: false, error: res.error }

  const qualifying = res.grants.find(
    (g) => g.brokerage_id === caller.brokerageId && isBrokerageFinanceAdminGrantRole(g.role),
  )
  return { ok: true, role: qualifying ? (qualifying.role as UserRole) : null }
}

/**
 * Evaluate if listing is ready for a target decision state
 */
// The engine's own input type, MINUS the field a client may not assert.
//
// `overrideByRole` is not an input any more: the client says only WHETHER it is
// asking for an override, and the server decides with what authority. Taking the
// engine's type and subtracting one field keeps ONE definition of the rest of the
// shape — restating it is how the `broker_owner` gap opened here in the first
// place (a narrower union assigns cleanly to a wider one, so that one failed
// silently rather than at the compiler, refusing broker_owner at this boundary
// while the engine admitted them).
export async function evaluateSellerDecisionReadiness(
  input: Omit<DecisionReadinessInput, "overrideByRole"> & { requestOverride?: boolean },
) {
  try {
    if (!isValidUUID(input.listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }

    const { requestOverride, ...engineInput } = input
    let overrideByRole: UserRole | undefined

    if (requestOverride) {
      const auth = await requireCaller()
      if (!auth.ok) return { success: false, error: auth.error }
      const resolved = await resolveOverrideRole(auth.caller)
      // A REFUSED grant read is reported as a refusal, never as "not authorised" —
      // that would deny a legitimate finance admin for the wrong reason, invisibly.
      if (!resolved.ok) return { success: false, error: resolved.error }
      if (!resolved.role) {
        return {
          success: false,
          error:
            "Not authorised to override a seller-decision gate. Overriding the CMA or net-sheet " +
            "check is a brokerage-wide financial authority (broker, broker owner or admin).",
        }
      }
      overrideByRole = resolved.role
    }

    const result = await evaluateDecisionReadiness({ ...engineInput, overrideByRole })

    return {
      success: true,
      data: result,
    }
  } catch (error) {
    console.error("[v0] Error evaluating decision readiness:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Check if seller decision is ready (quick check for DECISION_READY state)
 */
export async function checkSellerDecisionReady(listingId: string) {
  try {
    if (!isValidUUID(listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    
    const ready = await isDecisionReady(listingId)
    
    return {
      success: true,
      data: { isReady: ready },
    }
  } catch (error) {
    console.error("[v0] Error checking decision ready:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Evaluate CMA quality
 */
// Takes the evaluator's OWN input type rather than restating it.
//
// This signature used to spell the shape out inline, and its `overrideByRole`
// union omitted `broker_owner` while CMAQualityInput's included it. One
// vocabulary, two copies, and only one of them got widened when the override
// became a real authority test (isBrokerageFinanceAdmin now judges this value) —
// so the person who OWNS the brokerage could not be recorded as the overrider of
// their own brokerage's CMA. Importing the type makes that class of drift
// impossible rather than merely fixed.
//
// WAVE 159 (lane 159A0b, §7.1 item 9): the CLIENT no longer names the overrider. This door had no session gate at all and
// handed the request's `overrideByRole` to the evaluator, which suppresses every failing CMA check when that value is a
// finance-admin seat — so any caller, signed in or not, passed overrideByRole: "broker_owner" and the seller's CMA read as
// passing. Now a session is required, any `overrideByRole` in the request is DISCARDED, and an override is asked for with
// `requestOverride` and resolved from the SESSION by resolveOverrideRole — exactly as evaluateSellerDecisionReadiness does.
async function sessionOverrideRole(
  requestOverride: boolean | undefined,
): Promise<{ ok: true; role: UserRole | undefined; caller: Caller } | { ok: false; error: string }> {
  const auth = await requireCaller()
  if (!auth.ok) return { ok: false, error: auth.error }
  if (!requestOverride) return { ok: true, role: undefined, caller: auth.caller }
  const resolved = await resolveOverrideRole(auth.caller)
  if (!resolved.ok) return { ok: false, error: resolved.error }
  if (!resolved.role) {
    return {
      ok: false,
      error: "Not authorised to override a seller-decision gate. Overriding the CMA or net-sheet check is a brokerage-wide financial authority (broker, broker owner or admin).",
    }
  }
  return { ok: true, role: resolved.role, caller: auth.caller }
}

export async function evaluateListingCMAQuality(input: Omit<CMAQualityInput, "overrideByRole"> & { requestOverride?: boolean }) {
  try {
    if (!isValidUUID(input.listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    const { requestOverride, ...rest } = input
    delete (rest as { overrideByRole?: unknown }).overrideByRole
    const override = await sessionOverrideRole(requestOverride)
    if (!override.ok) return { success: false, error: override.error }

    // If no CMA data provided, derive from events
    let cmaInput: CMAQualityInput = { ...rest, overrideByRole: override.role }
    if (!rest.comparableCount) {
      const derived = await deriveCMAQualityFromEvents(input.listingId)
      if (derived) {
        cmaInput = { ...rest, ...derived, overrideByRole: override.role }
      }
    }
    
    const result = await evaluateCMAQuality(cmaInput)
    
    return {
      success: true,
      data: result,
    }
  } catch (error) {
    console.error("[v0] Error evaluating CMA quality:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

// CONSOLIDATED AWAY — checkCMAReady(listingId).
//
// Named survivor: app/actions/seller-decision-governance.ts:evaluateListingCMAQuality —
// same module, same argument, already wired at
// app/dashboard/listings/[id]/offers/components/seller-decision-readiness-card.tsx:190.
//
// This is a merge and the port is a no-op by construction. lib/seller-decision-governance
// /cma-quality-evaluator.ts:isCMAReady IS `deriveCMAQualityFromEvents(listingId)` then
// `evaluateCMAQuality(input)` then `.isReady` — the survivor runs exactly those two steps
// and returns the whole result: isReady PLUS qualityScore, the four per-threshold checks,
// and the engine's own violations and warnings. The deleted wrapper's single boolean is a
// field of the survivor's return value, which is why the card had to invent causes
// ("comparable analysis may be missing or outdated") that no engine ever stated.

/**
 * Validate net sheet validity
 */
// Same as above: the validator's own input type, not a second copy of it.
export async function validateListingNetSheetValidity(input: Omit<NetSheetValidityInput, "overrideByRole"> & { requestOverride?: boolean }) {
  try {
    if (!isValidUUID(input.listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    // WAVE 155 (lane 155R12): no session gate stood here (a public endpoint writing an audit row); the siblings' exact gate.
    // WAVE 159 (lane 159A0b, §7.1 item 9): the request's `overrideByRole` is discarded — the override is the SESSION's.
    const { requestOverride, ...rest } = input
    delete (rest as { overrideByRole?: unknown }).overrideByRole
    const override = await sessionOverrideRole(requestOverride)
    if (!override.ok) return { success: false, error: override.error }
    const auth = { caller: override.caller }
    // WAVE 159 (lane 159X2, X2-11 — 159F1 OPEN): the listing gate the five decision-log doors stand on (requireListingCaller's
    // reach half, requireListingInReach — the listing read inside the SESSION tenant; a coordinator only on an assigned deal's
    // listing; everyone else the ONE oversight rule over its agent). This door read the listing's net-sheet events and WROTE the
    // expiry warning for any listing id — another agent's, another office's, another tenant's. Asked before either. Fail closed.
    const listingReach = await requireListingInReach(auth.caller, input.listingId)
    if (!listingReach.ok) return { success: false, error: listingReach.error }

    // If no net sheet data provided, derive from events
    let netSheetInput: NetSheetValidityInput = { ...rest, overrideByRole: override.role }
    if (!rest.generatedAt) {
      const derived = await deriveNetSheetValidityFromEvents(input.listingId)
      if (derived) {
        netSheetInput = { ...rest, ...derived, overrideByRole: override.role }
      }
    }
    
    const result = validateNetSheetValidity(netSheetInput)
    
    // Emit expiration warning if needed. Y6 (N25): a support session READS this (platform read stays) but its automatic warning is
    // a write to the tenant's decision log — left for the tenant's own people to raise, never emitted from a support session.
    if (result.isValid && result.daysRemaining <= 7 && !auth.caller.actAs) {
      await withReceipt({ brokerageId: auth.caller.brokerageId, userId: auth.caller.userId, action: "seller.net_sheet.warn_expiring", subject: { type: "listing", id: input.listingId }, riskClass: "LOW_RISK_WRITE", detail: { days_remaining: result.daysRemaining } }, () => emitNetSheetExpirationWarning(input.listingId, result.daysRemaining), () => undefined)
    }
    
    return {
      success: true,
      data: result,
    }
  } catch (error) {
    console.error("[v0] Error validating net sheet:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

// CONSOLIDATED AWAY — checkNetSheetValid(listingId).
//
// Named survivor: app/actions/seller-decision-governance.ts:validateListingNetSheetValidity —
// same module, same argument, already wired at
// app/dashboard/listings/[id]/offers/components/seller-decision-readiness-card.tsx:191.
//
// lib/seller-decision-governance/net-sheet-validator.ts:isNetSheetValid IS
// `deriveNetSheetValidityFromEvents` then `validateNetSheetValidity` then `.isValid`. The
// survivor runs the same two steps, returns isValid PLUS isExpired, daysRemaining and the
// validator's warnings, and does one thing more the wrapper never did: when the sheet is
// inside its last seven days it emits seller.net_sheet.expiration_warning. Deleting the
// wrapper removes a boolean; nothing that only the wrapper could do exists.

/**
 * Evaluate presentation readiness
 */
export async function evaluateListingPresentationReadiness(listingId: string) {
  try {
    if (!isValidUUID(listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    
    const input = await derivePresentationReadinessFromEvents(listingId)
    if (!input) {
      return {
        success: false,
        error: "No presentation data found",
      }
    }
    
    const result = evaluatePresentationReadiness(input)
    
    return {
      success: true,
      data: result,
    }
  } catch (error) {
    console.error("[v0] Error evaluating presentation readiness:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

// CONSOLIDATED AWAY — checkPresentationReady(listingId).
//
// Named survivor: app/actions/seller-decision-governance.ts:evaluateListingPresentationReadiness —
// same module, same argument, already wired at
// app/dashboard/listings/[id]/offers/components/seller-decision-readiness-card.tsx:192.
//
// lib/seller-decision-governance/presentation-readiness.ts:isPresentationReady IS
// `derivePresentationReadinessFromEvents` then `evaluatePresentationReadiness` then
// `.presentationReady`. The survivor returns that flag PLUS videoReady, the three
// per-condition checks and the engine's warnings — and it keeps "no presentation data
// found" distinct from "not ready", which the deleted wrapper collapsed into a plain
// false. The distinction is the point: one is a finding about the listing, the other is
// the engine saying it could not evaluate.

/**
 * Validate decision reversal
 */
export async function validateSellerDecisionReversal(input: {
  listingId: string
  currentDecisionState: SellerDecisionState
  currentListingStage: string
}) {
  try {
    if (!isValidUUID(input.listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    
    const result = validateDecisionReversal(
      input.currentDecisionState,
      input.currentListingStage
    )
    
    return {
      success: true,
      data: result,
    }
  } catch (error) {
    console.error("[v0] Error validating decision reversal:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Log decision state transition
 */
// authority_role is SUBTRACTED, not accepted — see requireCaller's header. The
// one live caller passed the literal "agent" from a component holding the real
// role in a prop, so every transition in this audit trail claimed an agent made
// it. The seat is now stamped from the session.
export async function logSellerDecisionTransition(input: Omit<DecisionTransitionEvent, "authority_role">) {
  try {
    if (!isValidUUID(input.listing_id)) {
      return { success: false, error: "Invalid listing ID" }
    }

    const auth = await requireListingCaller(input.listing_id)
    if (!auth.ok) return { success: false, error: auth.error }
    // Y6 (N25): a support session also needs the grant, and never records the seller's own answer or an override.
    const may = await requireLogWriter(auth.caller, input.listing_id, "logSellerDecisionTransition", { override: !!input.override_flag, outcome: input.to_state })
    if (!may.ok) return { success: false, error: may.error }

    // RELAY THE REAL ANSWER. This used to `await` a void and then assert
    // { success: true } — the loggers swallowed both the listing read and the
    // insert, so the action reported a written audit row over an RLS refusal.
    const plan = await decisionWritePlan(auth.caller, may.grant, input.listing_id, { activity_type: "seller.decision.transition", summary: { from_state: input.from_state ?? null, to_state: input.to_state } })
    if (!plan.ok) return { success: false, error: plan.error }
    const wrote = await withReceipt({ brokerageId: auth.caller.brokerageId, userId: plan.actorUserId, action: "seller.decision.log_transition", subject: { type: "listing", id: input.listing_id }, riskClass: "LOW_RISK_WRITE", detail: plan.detail() }, () => logDecisionTransition({ ...input, authority_role: auth.caller.userType, metadata: withActedAs(input.metadata, plan.actedAs) }, plan.client), (error) => ({ ok: false as const, error }))
    if (!wrote.ok) return { success: false, error: wrote.error }

    const warning = await toldAudience(auth.caller, may.grant, input.listing_id, `The listing's seller-decision step was recorded as ${String(input.to_state).replace(/^SELLER_/, "").replace(/_/g, " ").toLowerCase()}`)
    return warning ? { success: true, warning } : { success: true }
  } catch (error) {
    console.error("[v0] Error logging decision transition:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Log CMA quality verification
 */
export async function logCMAQuality(input: {
  listing_id: string
  comparable_count: number
  oldest_comparable_months: number
  max_radius_miles: number
  quality_score: number
  // Wave 159 round Y review (C5): approved_by_role is SUBTRACTED, not accepted — it is stamped from the session's seat below
  // (as authority_role is on logSellerDecisionTransition), so a caller cannot claim a role that did not approve.
  metadata?: Record<string, any>
}) {
  try {
    if (!isValidUUID(input.listing_id)) {
      return { success: false, error: "Invalid listing ID" }
    }
    // WAVE 155 (lane 155R12): no session gate stood here (a public endpoint writing an audit row); the siblings' exact gate.
    const auth = await requireListingCaller(input.listing_id)
    if (!auth.ok) return { success: false, error: auth.error }
    const may = await requireLogWriter(auth.caller, input.listing_id, "logCMAQuality")
    if (!may.ok) return { success: false, error: may.error }

    const plan = await decisionWritePlan(auth.caller, may.grant, input.listing_id, { activity_type: "seller.cma.quality_verified", summary: { comparable_count: input.comparable_count, quality_score: input.quality_score } })
    if (!plan.ok) return { success: false, error: plan.error }
    const wrote = await withReceipt({ brokerageId: auth.caller.brokerageId, userId: plan.actorUserId, action: "seller.cma_quality.log", subject: { type: "listing", id: input.listing_id }, riskClass: "LOW_RISK_WRITE", detail: plan.detail({ comparable_count: input.comparable_count, quality_score: input.quality_score }) }, () => logCMAQualityVerified({ ...input, approved_by_role: auth.caller.userType, metadata: withActedAs(input.metadata, plan.actedAs) }, plan.client), (error) => ({ ok: false as const, error }))
    if (!wrote.ok) return { success: false, error: wrote.error }

    const warning = await toldAudience(auth.caller, may.grant, input.listing_id, "The listing's market analysis quality was recorded")
    return warning ? { success: true, warning } : { success: true }
  } catch (error) {
    console.error("[v0] Error logging CMA quality:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Log net sheet event
 */
export async function logNetSheetActivity(input: {
  listing_id: string
  event_type: "generated" | "expired" | "expiration_warning" | "regenerated"
  days_remaining?: number
  validity_days?: number
  metadata?: Record<string, any>
}) {
  try {
    if (!isValidUUID(input.listing_id)) {
      return { success: false, error: "Invalid listing ID" }
    }
    // WAVE 155 (lane 155R12): no session gate stood here (a public endpoint writing an audit row); the siblings' exact gate.
    const auth = await requireListingCaller(input.listing_id)
    if (!auth.ok) return { success: false, error: auth.error }
    const may = await requireLogWriter(auth.caller, input.listing_id, "logNetSheetActivity")
    if (!may.ok) return { success: false, error: may.error }

    const plan = await decisionWritePlan(auth.caller, may.grant, input.listing_id, { activity_type: `seller.net_sheet.${input.event_type}`, summary: { event_type: input.event_type } })
    if (!plan.ok) return { success: false, error: plan.error }
    const wrote = await withReceipt({ brokerageId: auth.caller.brokerageId, userId: plan.actorUserId, action: "seller.net_sheet.log_event", subject: { type: "listing", id: input.listing_id }, riskClass: "LOW_RISK_WRITE", detail: plan.detail({ event_type: input.event_type }) }, () => logNetSheetEvent({ ...input, metadata: withActedAs(input.metadata, plan.actedAs) }, plan.client), (error) => ({ ok: false as const, error }))
    if (!wrote.ok) return { success: false, error: wrote.error }

    const warning = await toldAudience(auth.caller, may.grant, input.listing_id, "A net sheet event was recorded on the listing")
    return warning ? { success: true, warning } : { success: true }
  } catch (error) {
    console.error("[v0] Error logging net sheet event:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Log presentation event
 */
export async function logPresentationActivity(input: {
  listing_id: string
  event_type: "assembled" | "video_ready" | "drip_started" | "drip_paused"
  metadata?: Record<string, any>
}) {
  try {
    if (!isValidUUID(input.listing_id)) {
      return { success: false, error: "Invalid listing ID" }
    }
    // WAVE 155 (lane 155R12): no session gate stood here (a public endpoint writing an audit row); the siblings' exact gate.
    const auth = await requireListingCaller(input.listing_id)
    if (!auth.ok) return { success: false, error: auth.error }
    const may = await requireLogWriter(auth.caller, input.listing_id, "logPresentationActivity")
    if (!may.ok) return { success: false, error: may.error }

    const plan = await decisionWritePlan(auth.caller, may.grant, input.listing_id, { activity_type: "seller.presentation", summary: { event_type: input.event_type } })
    if (!plan.ok) return { success: false, error: plan.error }
    const wrote = await withReceipt({ brokerageId: auth.caller.brokerageId, userId: plan.actorUserId, action: "seller.presentation.log_event", subject: { type: "listing", id: input.listing_id }, riskClass: "LOW_RISK_WRITE", detail: plan.detail({ event_type: input.event_type }) }, () => logPresentationEvent({ ...input, metadata: withActedAs(input.metadata, plan.actedAs) }, plan.client), (error) => ({ ok: false as const, error }))
    if (!wrote.ok) return { success: false, error: wrote.error }

    const warning = await toldAudience(auth.caller, may.grant, input.listing_id, "A listing presentation event was recorded")
    return warning ? { success: true, warning } : { success: true }
  } catch (error) {
    console.error("[v0] Error logging presentation event:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Log decision reversal
 */
// Same subtraction as logSellerDecisionTransition, and for the same reason: the
// reversal's authority_role was the literal "agent" at its one call site.
export async function logSellerDecisionReversal(input: Omit<DecisionReversalEvent, "authority_role">) {
  try {
    if (!isValidUUID(input.listing_id)) {
      return { success: false, error: "Invalid listing ID" }
    }

    const auth = await requireListingCaller(input.listing_id)
    if (!auth.ok) return { success: false, error: auth.error }
    // Y6 (N25): reversing a seller's decision is never a support session's act — refused (and recorded) even with a grant.
    const may = await requireLogWriter(auth.caller, input.listing_id, "logSellerDecisionReversal", { reversal: true })
    if (!may.ok) return { success: false, error: may.error }

    const wrote = await withReceipt({ brokerageId: auth.caller.brokerageId, userId: auth.caller.userId, action: "seller.decision.log_reversal", subject: { type: "listing", id: input.listing_id }, riskClass: "LOW_RISK_WRITE" }, () => logDecisionReversal({ ...input, authority_role: auth.caller.userType }), (error) => ({ ok: false as const, error }))
    if (!wrote.ok) return { success: false, error: wrote.error }

    return { success: true }
  } catch (error) {
    console.error("[v0] Error logging decision reversal:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Query decision history for a listing
 */
export async function getSellerDecisionHistory(listingId: string, limit = 50) {
  try {
    if (!isValidUUID(listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    
    // Lane 159F1 (R2A-12): the listing's reach first — the history is the seller's decision trail, not a public read.
    const auth = await requireListingCaller(listingId)
    if (!auth.ok) return { success: false, error: auth.error }
    // Y6 (N25): platform READ stays — a support session of either mode reads the trail of a listing its tenant holds (pinned
    // above) on the service client; everyone else reads on their own client exactly as before.
    let readClient: unknown = undefined
    if (auth.caller.actAs) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      readClient = createServiceClient()
    }
    const history = await queryDecisionHistory(listingId, Math.max(1, Math.min(100, Math.floor(Number(limit) || 50))), readClient)
    
    return {
      success: true,
      data: history,
    }
  } catch (error) {
    console.error("[v0] Error querying decision history:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Get all decision state definitions
 */
export async function getSellerDecisionStates() {
  try {
    const states = getAllStates()
    
    return {
      success: true,
      data: states,
    }
  } catch (error) {
    console.error("[v0] Error getting decision states:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Get milestone decision states
 */
export async function getMilestoneDecisionStates() {
  try {
    const states = getMilestoneStates()
    
    return {
      success: true,
      data: states,
    }
  } catch (error) {
    console.error("[v0] Error getting milestone states:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}

/**
 * Get state definition
 */
export async function getDecisionStateDefinition(state: SellerDecisionState) {
  try {
    const definition = getStateDefinition(state)
    
    if (!definition) {
      return { success: false, error: "State not found" }
    }
    
    return {
      success: true,
      data: definition,
    }
  } catch (error) {
    console.error("[v0] Error getting state definition:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }
  }
}
