"use server"

/**
 * app/actions/document-kernel-review.ts
 *
 * THE HUMAN'S SIDE OF THE DOCUMENT KERNEL — the amber proposals the
 * kernel raises on the manager bus become one-click decisions on the
 * Command Center feed. The actual writes live in
 * lib/documents/kernel-review-core.ts (+ autonomy-ratchet.ts), SHARED
 * with the voice admin's kernel_resolve verb — two front-ends, one
 * resolution path, zero drift. These wrappers own cookie auth + roles:
 *
 *   resolveDeadlineConflictAction / approveStageAdvanceAction /
 *   dismissStageCandidateAction — agent/tc/broker/admin.
 *   resolveAutonomyRatchetAction — broker/admin ONLY (granting the
 *   kernel standing autonomy is brokerage policy, not deal work).
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import {
  resolveDeadlineConflictCore,
  approveStageAdvanceCore,
  dismissStageCandidateCore,
} from "@/lib/documents/kernel-review-core"
import { resolveAutonomyRatchetCore } from "@/lib/documents/autonomy-ratchet"
import { toCanonicalRole } from "@/lib/security/types"

const REVIEW_ROLES = new Set(["agent", "tc", "broker", "admin", "super_admin"])
const GRANT_ROLES = new Set(["broker", "admin", "super_admin"])

/**
 * WAVE 159 (lane A2): REVIEW_ROLES is a ROLE set, not reach — it admits an agent and a coordinator on every proposal in the
 * tenant, and a broker on every office's. A proposal about a deal is a deal action: the ONE deal desk
 * (lib/transactions/role-guard.ts decideDealDesk — the deal's agent, its team lead, an office admin of its office, the owner, a
 * coordinator) decides, asked with the session seat BEFORE the core runs or the ledger is written. A proposal that names no deal
 * is tenant-wide work: only a seat whose oversight is the whole tenant may act on it. The refusal is English.
 */
async function deskForSignal(actor: { userId: string; brokerageId: string; role: string }, signalId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!signalId) return { ok: false, error: "That proposal could not be found." }
  const svc = createServiceClient()
  const { data: sig, error } = await svc.from("manager_signals").select("id, payload").eq("id", signalId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The proposal could not be read — nothing was changed. Try again in a moment." }
  if (!sig) return { ok: false, error: "That proposal could not be found in your brokerage." }
  const transactionId = (sig as { payload?: { transaction_id?: unknown } | null }).payload?.transaction_id
  if (transactionId) {
    const { decideDealDesk } = await import("@/lib/transactions/role-guard")
    const desk = await decideDealDesk({ userId: actor.userId, role: actor.role, brokerageId: actor.brokerageId, transactionId: String(transactionId) })
    if (!desk.allowed) return { ok: false, error: desk.reason }
    // OC-5 (owner, wave 159 resume): a coordinator works only the deals explicitly assigned to them — never every deal of the
    // tenant. The ONE assignment resolver (lib/auth/agent-work-oversight.ts assertAssignedWork) decides; fail closed.
    if (toCanonicalRole(actor.role) === "tc") {
      const { assertAssignedWork } = await import("@/lib/auth/agent-work-oversight")
      const assigned = await assertAssignedWork(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.role }, { kind: "deal", id: String(transactionId) })
      if (!assigned.ok) return { ok: false, error: assigned.error }
    }
    return { ok: true }
  }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.role }, { agentId: null }, "proposal")
  return reach.ok ? { ok: true } : { ok: false, error: reach.error }
}

async function loadActor(allowed: Set<string>): Promise<
  | { ok: true; userId: string; brokerageId: string; role: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Not authenticated" }
  const { data: row } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()
  // user_type, never legacy users.role — both the local sets and the principal
  // gate are user_type vocabulary; live users.role holds title-cased junk.
  const role = String((row as any)?.user_type ?? "")
  if (!row?.brokerage_id) return { ok: false, error: "No brokerage" }
  if (allowed.has(role)) return { ok: true, userId: user.id, brokerageId: (row as any).brokerage_id, role }

  // TIER PARITY (owner rule: every tenancy shape gets the SAME trust system —
  // nobody signs up to discover governance belongs to an org chart they don't
  // have). Only the GRANT authority widens; the review set already covers
  // agents. ONE shared rule: lib/kernel/tenancy-principal.
  if (allowed === GRANT_ROLES) {
    const { isTenancyPrincipal } = await import("@/lib/kernel/tenancy-principal")
    const brokerageId = (row as any).brokerage_id as string
    if (await isTenancyPrincipal(createServiceClient() as any, { userId: user.id, brokerageId, role })) {
      return { ok: true, userId: user.id, brokerageId, role }
    }
  }
  return { ok: false, error: "Not permitted to review kernel proposals" }
}

export async function resolveDeadlineConflictAction(input: {
  signalId: string
  adopt: boolean
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const actor = await loadActor(REVIEW_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  const reach = await deskForSignal(actor, input.signalId)
  if (!reach.ok) return { ok: false, error: reach.error }
  return ledgered(actor, { action: "transaction.deadline_conflict.resolve", subject: { type: "manager_signal", id: input.signalId }, riskClass: "LEGAL", detail: { adopt: input.adopt } }, async () => {
  return resolveDeadlineConflictCore(createServiceClient() as any, actor, input)
  })
}

export async function approveStageAdvanceAction(input: {
  signalId: string
}): Promise<{ ok: boolean; message?: string; blockers?: string[]; error?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const actor = await loadActor(REVIEW_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  const reach = await deskForSignal(actor, input.signalId)
  if (!reach.ok) return { ok: false, error: reach.error }
  return approveStageAdvanceCore(createServiceClient() as any, actor, input)
}

export async function dismissStageCandidateAction(input: {
  signalId: string
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const actor = await loadActor(REVIEW_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  const reach = await deskForSignal(actor, input.signalId)
  if (!reach.ok) return { ok: false, error: reach.error }
  return ledgered(actor, { action: "transaction.stage_candidate.dismiss", subject: { type: "manager_signal", id: input.signalId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  return dismissStageCandidateCore(createServiceClient() as any, actor, input)
  })
}

export async function resolveAutonomyRatchetAction(input: {
  signalId: string
  grant: boolean
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const actor = await loadActor(GRANT_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  return ledgered(actor, { action: "document.autonomy_ratchet.resolve", subject: { type: "manager_signal", id: input.signalId }, riskClass: "LOW_RISK_WRITE", detail: { grant: input.grant } }, async () => {
  return resolveAutonomyRatchetCore(createServiceClient() as any, actor, input)
  })
}

// ── THE EARNED AUTONOMY LEDGER — what the broker granted, with the evidence
//    behind it and every act since; plus one-click revoke. You can't fully
//    trust what you can't see and take back. ──────────────────────────────

export interface EarnedGrant {
  shape: string
  managerKey: string
  /** the policy row that recorded the broker's grant decision. */
  grantedAt: string | null
  /** consecutive approvals the grant was earned on (from the proposal payload). */
  earnedOn: number | null
  /** autonomous acts recorded under this grant since. */
  actsSince: number
}

export async function listEarnedAutonomyAction(): Promise<{
  ok: boolean
  grants?: EarnedGrant[]
  error?: string
}> {
  const actor = await loadActor(GRANT_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  const svc = createServiceClient()

  const { loadDocKernelGrants, loadMarketingGrants } = await import("@/lib/documents/autonomy-ratchet")
  const [docGrants, mktGrants] = await Promise.all([
    loadDocKernelGrants(svc as any, actor.brokerageId),
    loadMarketingGrants(svc as any, actor.brokerageId),
  ])
  const shapes: Array<{ shape: string; managerKey: string }> = [
    ...[...docGrants].map((shape) => ({ shape, managerKey: "deal_coordinator" })),
    ...[...mktGrants].map((shape) => ({ shape, managerKey: "campaign_orchestrator" })),
  ]
  if (shapes.length === 0) return { ok: true, grants: [] }

  // Evidence per shape from the SAME policy ledger every decision lives on.
  const { data: grantRows } = await svc.from("policy_decisions")
    .select("target_id, created_at, evidence_json, recommended_action")
    .eq("brokerage_id", actor.brokerageId)
    .eq("target_type", "autonomy_grant")
    .in("recommended_action", ["autonomy_granted", "autonomy_revoked"])
    .order("created_at", { ascending: false })
    .limit(500)
  const latestGrantByShape = new Map<string, { at: string }>()
  for (const r of ((grantRows ?? []) as any[])) {
    if (r.recommended_action !== "autonomy_granted") continue
    if (!latestGrantByShape.has(r.target_id)) latestGrantByShape.set(r.target_id, { at: r.created_at })
  }

  const { data: actRows } = await svc.from("policy_decisions")
    .select("evidence_json")
    .eq("brokerage_id", actor.brokerageId)
    .in("recommended_action", ["auto_adopted_granted", "auto_tracked_granted", "auto_approved_by_grant"])
    .limit(2000)
  const actsByShape = new Map<string, number>()
  for (const r of ((actRows ?? []) as any[])) {
    const s = r.evidence_json?.granted_shape ? String(r.evidence_json.granted_shape) : null
    if (!s) continue
    actsByShape.set(s, (actsByShape.get(s) ?? 0) + 1)
  }

  // The approvals each grant was earned on — from the consumed proposal's payload.
  const { data: proposals } = await svc.from("manager_signals")
    .select("payload")
    .eq("brokerage_id", actor.brokerageId)
    .eq("signal_type", "autonomy_ratchet_proposal")
    .eq("status", "consumed")
    .limit(200)
  const earnedByShape = new Map<string, number>()
  for (const r of ((proposals ?? []) as any[])) {
    const s = r.payload?.shape ? String(r.payload.shape) : null
    const a = Number(r.payload?.approvals ?? NaN)
    if (s && Number.isFinite(a)) earnedByShape.set(s, a)
  }

  return {
    ok: true,
    grants: shapes.map(({ shape, managerKey }) => ({
      shape,
      managerKey,
      grantedAt: latestGrantByShape.get(shape)?.at ?? null,
      earnedOn: earnedByShape.get(shape) ?? null,
      actsSince: actsByShape.get(shape) ?? 0,
    })),
  }
}

// ── THE POLICY-DECISION LEDGER — every amber/red verdict the kernel recorded,
//    grouped by deal, with the reasons and who has to approve. READ-ONLY on
//    purpose: resolve buttons live on the Command Center signals feed, which is
//    keyed by manager_signals ids — a policy_decisions.id is a ledger entry,
//    not a resolvable signal, so a button here would have nothing to act on. ──

export interface PolicyDecisionRow {
  id: string
  createdAt: string
  transactionId: string | null
  documentId: string | null
  targetType: string
  targetId: string
  decision: string
  reasons: string[]
  recommendedAction: string | null
  /** null renders "No approval required" — only 'tc'/'agent' are ever written. */
  requiredApproverRole: string | null
  /** batched resolution — documents(document_type, created_at). */
  documentType: string | null
  documentCreatedAt: string | null
}

export interface PolicyDecisionGroup {
  /** null = the unattached / marketing & policy bucket (newsletter /
   *  social_post / autonomy_grant / ai_identity rows carry no transaction). */
  transactionId: string | null
  label: string
  rows: PolicyDecisionRow[]
}

export async function listPolicyDecisionsAction(): Promise<{
  ok: boolean
  groups?: PolicyDecisionGroup[]
  error?: string
}> {
  // REVIEW_ROLES, not GRANT_ROLES: the TC named in required_approver_role must
  // be able to see their own queue, and 'tc' is only in the review set.
  const actor = await loadActor(REVIEW_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  const svc = createServiceClient()

  const { data: rows, error } = await svc
    .from("policy_decisions")
    .select("id, created_at, transaction_id, document_id, target_type, target_id, decision, reasons_json, recommended_action, required_approver_role")
    .eq("brokerage_id", actor.brokerageId)
    .in("decision", ["amber", "red"])
    .order("created_at", { ascending: false })
    .limit(100)
  // §3 — a refused read is a refusal, never an empty ledger.
  if (error) return { ok: false, error: error.message }

  // WAVE 159 (lane A2): the ledger shows only the decisions this seat may work. A deal's decision follows the deal desk's rule,
  // answered for the whole list at once by the one list scope (lib/auth/agent-work-oversight.ts) over each deal's agent; a
  // coordinator sees the decisions of the deals explicitly ASSIGNED to them (OC-5 — the scope's kind "assigned", judged by the
  // deal's id; this list used to show a coordinator every deal of the tenant). A decision with no deal is tenant-wide work.
  // Fail closed.
  let list = (rows ?? []) as any[]
  {
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listScope = await resolveAgentWorkListScope(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.role })
    if (!listScope.ok) return { ok: false, error: listScope.error }
    const scope = listScope.scope
    if (scope.kind !== "tenant") {
      const dealIds = Array.from(new Set(list.map((r) => r.transaction_id).filter(Boolean))) as string[]
      const agentOfDeal = new Map<string, string | null>()
      if (dealIds.length > 0) {
        const { data: deals, error: dErr } = await svc.from("transactions").select("id, agent_id").eq("brokerage_id", actor.brokerageId).in("id", dealIds)
        if (dErr) return { ok: false, error: "The deals behind these decisions could not be read — the ledger is held until they can." }
        for (const d of (deals ?? []) as Array<{ id: string; agent_id: string | null }>) agentOfDeal.set(d.id, d.agent_id ?? null)
      }
      list = list.filter((r) => {
        if (!r.transaction_id) return false
        if (!agentOfDeal.has(r.transaction_id)) return false
        const agentId = agentOfDeal.get(r.transaction_id) ?? null
        return agentWorkInListScope(scope, { brokerageId: actor.brokerageId, agentId, record: { kind: "deal", id: r.transaction_id } })
      })
    }
  }

  // Batched, tenant-anchored resolution (the command-center name-map pattern).
  const txIds = Array.from(new Set(list.map((r) => r.transaction_id).filter(Boolean)))
  const docIds = Array.from(new Set(list.map((r) => r.document_id).filter(Boolean)))
  const [{ data: txs }, { data: docs }] = await Promise.all([
    txIds.length > 0
      ? svc.from("transactions").select("id, property_address").eq("brokerage_id", actor.brokerageId).in("id", txIds)
      : Promise.resolve({ data: [] as any[] }),
    docIds.length > 0
      ? svc.from("documents").select("id, document_type, created_at").eq("brokerage_id", actor.brokerageId).in("id", docIds)
      : Promise.resolve({ data: [] as any[] }),
  ])
  const txAddr = new Map(((txs ?? []) as any[]).map((t) => [t.id, t.property_address ?? null]))
  const docById = new Map(((docs ?? []) as any[]).map((d) => [d.id, d]))

  const toRow = (r: any): PolicyDecisionRow => {
    const doc = r.document_id ? docById.get(r.document_id) : null
    return {
      id: r.id,
      createdAt: r.created_at,
      transactionId: r.transaction_id ?? null,
      documentId: r.document_id ?? null,
      targetType: String(r.target_type ?? ""),
      targetId: String(r.target_id ?? ""),
      decision: String(r.decision ?? ""),
      // reasons_json is jsonb holding a FLAT string[] — coerce before mapping,
      // a scalar or object there must not crash the ledger.
      reasons: Array.isArray(r.reasons_json) ? r.reasons_json.map((x: unknown) => String(x)) : [],
      recommendedAction: r.recommended_action ?? null,
      requiredApproverRole: r.required_approver_role ?? null,
      documentType: doc?.document_type ?? null,
      documentCreatedAt: doc?.created_at ?? null,
    }
  }

  // Group by transaction, newest-first within the group order of arrival;
  // no-transaction rows share one bucket.
  const groupMap = new Map<string, PolicyDecisionGroup>()
  for (const r of list) {
    const key = r.transaction_id ?? "__unattached__"
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        transactionId: r.transaction_id ?? null,
        label: r.transaction_id
          ? txAddr.get(r.transaction_id) ?? "Transaction"
          : "Unattached — marketing & policy",
        rows: [],
      })
    }
    groupMap.get(key)!.rows.push(toRow(r))
  }

  return { ok: true, groups: Array.from(groupMap.values()) }
}

export async function revokeAutonomyGrantAction(input: {
  shape: string
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const actor = await loadActor(GRANT_ROLES)
  if (!actor.ok) return { ok: false, error: actor.error }
  return ledgered(actor, { action: "document.autonomy_grant.revoke", subject: { type: "autonomy_grant", ref: input.shape }, riskClass: "LOW_RISK_WRITE", detail: { shape: input.shape } }, async () => {
  const svc = createServiceClient()

  const { writeAutonomyGrant } = await import("@/lib/documents/autonomy-ratchet")
  const w = await writeAutonomyGrant(svc as any, { brokerageId: actor.brokerageId, shape: input.shape, grant: false })
  if (!w.ok) return { ok: false, error: w.error ?? "Revoke failed" }

  const { recordPolicyDecision } = await import("@/lib/documents/policy-decisions")
  await recordPolicyDecision(svc as any, {
    brokerageId: actor.brokerageId,
    targetType: "autonomy_grant",
    targetId: input.shape,
    verdict: {
      decision: "green",
      reasons: [`broker revoked autonomy on ${input.shape} — the shape returns to human approval`],
      recommendedAction: "autonomy_revoked",
      requiredApproverRole: null,
    },
    evidence: { revoked_by_user_id: actor.userId, shape: input.shape },
  })
  return { ok: true, message: `Revoked — ${input.shape.replace(/_/g, " ")} is back to human approval.` }
  })
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
