"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { getAgentContext } from "@/lib/identity/get-agent-context"
// WAVE 152 (lane 152E): THE OVERRIDE RULE for a compliance row (pure — lib/transactions/closing-compliance-core.ts) and the tenant
// roster the override authority is DERIVED from (never retyped — CLAUDE.md §4).
import { decideComplianceCheckChange } from "@/lib/transactions/closing-compliance-core"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { toCanonicalRole } from "@/lib/security/types"

/**
 * WHO MAY OVERRIDE a blocking / computed compliance check — the authority requireOverrideActor (lib/kernel/portal-auth.ts) holds for
 * every gate override: the tenant admin roster MINUS team_lead (a team lead runs a team's board, not the brokerage's legal and
 * financial approval). Derived by named subtraction from the ONE roster. Module-private ("use server": every export is an endpoint).
 */
const COMPLIANCE_OVERRIDE_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead"))

/**
 * WAVE 159 (lane A2): every door below took the tenant from the session and then let ANY seat of the tenant — an agent on
 * another agent's deal, a broker of another office, a vendor seat — read, seed, pass or waive that deal's compliance checks on the
 * service client. A deal's compliance checklist is a deal action: the ONE deal desk (lib/transactions/role-guard.ts
 * decideDealDesk — office-aware) is asked with the session seat BEFORE any service-client read or write, and its refusal is
 * relayed in English. Not exported (a "use server" export is a public endpoint).
 */
async function complianceDesk(ctx: { userId?: string | null; brokerageId?: string | null; userType?: string | null }, transactionId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ctx.userId || !ctx.brokerageId) return { ok: false, error: "Not authenticated" }
  const { decideDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await decideDealDesk({ userId: ctx.userId, role: String(ctx.userType ?? ""), brokerageId: ctx.brokerageId, transactionId })
  if (!desk.allowed) return { ok: false, error: desk.reason }
  // OC-5 (owner, wave 159 resume): a coordinator works only the deals explicitly assigned to them — the ONE assignment resolver
  // (lib/auth/agent-work-oversight.ts assertAssignedWork) decides, never "every deal of the tenant". Fail closed.
  if (toCanonicalRole(String(ctx.userType ?? "")) === "tc") {
    const { assertAssignedWork } = await import("@/lib/auth/agent-work-oversight")
    const assigned = await assertAssignedWork(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { kind: "deal", id: transactionId })
    if (!assigned.ok) return { ok: false, error: assigned.error }
  }
  return { ok: true }
}

/**
 * WAVE 159 · ROUND Z · LANE ZA2 (punch list P3): IS THE SESSION'S PERSON AN AGENT ON THIS DEAL? Their agents.id values in the
 * session tenant (agents.user_id — never users.id, CLAUDE.md §3) against the ONE definition of the deal's agents
 * (lib/transactions/role-guard.ts agentsOnDeal: agent_id, buyer_agent_id, seller_agent_id). Asked only before a row that holds
 * the closing is cleared. FAIL CLOSED: a read that is refused answers `ok: false` and the door changes nothing. Not exported.
 */
async function sessionAgentOnDeal(
  svc: ReturnType<typeof createServiceClient>,
  ctx: { userId: string; brokerageId: string },
  transactionId: string,
): Promise<{ ok: true; onDeal: boolean } | { ok: false }> {
  const { data: deal, error: dealErr } = await svc.from("transactions").select("agent_id, buyer_agent_id, seller_agent_id")
    .eq("id", transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (dealErr || !deal) return { ok: false }
  const { agentsOnDeal } = await import("@/lib/transactions/role-guard")
  const onDeal = agentsOnDeal(deal as { agent_id?: string | null; buyer_agent_id?: string | null; seller_agent_id?: string | null })
  if (onDeal.length === 0) return { ok: true, onDeal: false }
  const { data: own, error: ownErr } = await svc.from("agents").select("id").eq("user_id", ctx.userId).eq("brokerage_id", ctx.brokerageId)
  if (ownErr) return { ok: false }
  const mine = new Set(((own ?? []) as Array<{ id: string }>).map((a) => a.id))
  return { ok: true, onDeal: onDeal.some((agentId) => mine.has(agentId)) }
}

/** The row version a compliance officer edits (OC-4): the check's last change, or its creation when it was never changed. */
const checkVersionOf = (row: { updated_at?: string | null; created_at?: string | null }): string | null => row.updated_at ?? row.created_at ?? null

/** The deal timeline's activity type for an evidence submission — ONE spelling, written by submitComplianceEvidence and read below. */
const EVIDENCE_SUBMITTED_ACTIVITY = "compliance_evidence_submitted"

/**
 * WAVE 159 · ROUND QZ · LANE QQ (QZ05): WHO SUBMITTED EVIDENCE for this check — the users.id of every evidence entry on the deal
 * timeline that names it (written by submitComplianceEvidence below). Tenant- and deal-pinned; a refused read is `ok: false` and
 * the caller changes nothing (fail closed — "nobody checked" never reads as "nobody submitted"). Not exported ("use server").
 */
async function evidenceSubmittersOf(
  svc: ReturnType<typeof createServiceClient>,
  at: { brokerageId: string; transactionId: string; checkId: string },
): Promise<{ ok: true; userIds: Set<string> } | { ok: false }> {
  // WAVE 159 · ROUND QZ · FIX LANE FP3 (A-P2-11): THE DURABLE RECORD IS THE ACTION LEDGER. The timeline entry this read alone
  // trusted is written AFTER the submission, best-effort (a sentinel write that may fail and leave no row), and the row's
  // checked_by names only the LATEST submitter — so a person whose evidence was followed by someone else's, or whose timeline echo
  // did not land, could verify their own evidence. Every submission is receipted BEFORE its write lands, on the one action ledger
  // (`compliance.evidence.submit`, actor_user_id, subject = the deal, detail.check_id), so the submitters are read from there
  // AND from the timeline (an older submission may have only the timeline). A claim that failed or was skipped wrote nothing and
  // is not a submission; one proposed or unknown may have landed and counts. Both reads paged to the end (the ONE pager); either
  // refused → `ok: false`, and the caller refuses the verify.
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const [timeline, ledger] = await Promise.all([
    readRosterPages<{ performed_by?: string | null; metadata?: { check_id?: string | null } | null }>((from, to) => svc.from("transaction_timeline").select("id, performed_by, metadata")
      .eq("transaction_id", at.transactionId).eq("brokerage_id", at.brokerageId).eq("activity_type", EVIDENCE_SUBMITTED_ACTIVITY)
      .order("id", { ascending: true }).range(from, to)),
    readRosterPages<{ actor_user_id?: string | null; detail?: { check_id?: string | null } | null }>((from, to) => svc.from("agent_action_ledger").select("id, actor_user_id, detail")
      .eq("brokerage_id", at.brokerageId).eq("action", "compliance.evidence.submit").eq("subject_type", "transaction").eq("subject_id", at.transactionId)
      .eq("detail->>check_id", at.checkId).in("status", ["executed", "proposed", "unknown"])
      .order("id", { ascending: true }).range(from, to)),
  ])
  if (!timeline.ok || !ledger.ok) return { ok: false }
  const userIds = new Set<string>()
  for (const r of timeline.rows) {
    if (r.metadata?.check_id === at.checkId && r.performed_by) userIds.add(r.performed_by)
  }
  for (const r of ledger.rows) {
    if (r.detail?.check_id === at.checkId && r.actor_user_id) userIds.add(r.actor_user_id)
  }
  return { ok: true, userIds }
}

/**
 * OC-4 (owner, wave 159 resume — "a compliance officer is NOT read-only"): a compliance officer CORRECTS a deal's compliance check
 * through the ONE compliance write (lib/auth/agent-work-oversight.ts withComplianceWrite): their CURRENT grant is checked against
 * THIS deal, the version they edited must be the row's version now, the write is a compare-and-set on that version and counted,
 * and the act is recorded on the action ledger before it lands. A WAIVER is the actual party's act (`regulated_waiver`, a reserved
 * act) — refused for this seat, never written. Not exported.
 */
async function complianceOfficerCheckWrite(
  svc: ReturnType<typeof createServiceClient>,
  ctx: { userId: string; brokerageId: string; userType: string | null | undefined },
  input: { transactionId: string; row: { id: string; updated_at?: string | null; created_at?: string | null }; toStatus: string; expectedVersion: string | null | undefined; patch: Record<string, unknown>; reason?: string | null },
): Promise<{ ok: true; version: string } | { ok: false; error: string }> {
  const { withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
  const current = checkVersionOf(input.row)
  const stamped = new Date().toISOString()
  const done = await withComplianceWrite<{ version: string }>(
    svc as any,
    ctx,
    {
      act: input.toStatus === STATUS_WAIVED ? "regulated_waiver" : "amend_compliance_document",
      target: { kind: "deal", transactionId: input.transactionId },
      record: { table: "transaction_compliance_log", id: input.row.id },
      expectedVersion: input.expectedVersion, currentVersion: current, reason: input.reason ?? null,
    },
    async ({ expectedVersion }) => {
      let q = svc.from("transaction_compliance_log").update({ ...input.patch, updated_at: stamped })
        .eq("id", input.row.id).eq("transaction_id", input.transactionId).eq("brokerage_id", ctx.brokerageId)
      // Compare-and-set on the version the officer edited: the column that carried it must still hold it.
      q = input.row.updated_at ? q.eq("updated_at", expectedVersion) : q.is("updated_at", null).eq("created_at", expectedVersion)
      const { data, error } = await q.select("id")
      if (error) return { error: "The compliance check could not be saved right now — nothing was changed. Try again in a moment." }
      return { rows: (data ?? []).length, result: { version: stamped } }
    },
  )
  return done.ok ? { ok: true, version: done.result.version } : { ok: false, error: done.error }
}

// ─── COMPLIANCE CHECK DEFINITIONS ────────────────────────────────────────────
// These checks are seeded when a transaction advances to INSPECTION stage

const TRANSACTION_COMPLIANCE_CHECKS = [
  { check_type: "lead_paint_disclosure", check_label: "Lead Paint Disclosure", is_blocking: true },
  { check_type: "property_disclosure", check_label: "Property Disclosure Signed", is_blocking: true },
  { check_type: "agency_disclosure", check_label: "Agency Disclosure", is_blocking: true },
  { check_type: "earnest_money_receipt", check_label: "Earnest Money Receipt Confirmed", is_blocking: true },
  { check_type: "trid_timing", check_label: "TRID Timing Verified", is_blocking: true },
  { check_type: "hoa_documents", check_label: "HOA Documents Delivered", is_blocking: false },
  { check_type: "inspection_period", check_label: "Inspection Period Disclosed", is_blocking: false },
  { check_type: "wire_fraud_disclosure", check_label: "Wire Fraud Warning Acknowledged", is_blocking: true },
]

// ─── SEED COMPLIANCE CHECKS ─────────────────────────────────────────────────────

/**
 * Seeds transaction compliance checks when stage advances to INSPECTION.
 * Inserts rows into transaction_compliance_log table.
 *
 * wave 68C (CLAUDE.md §4 IDOR audit): `brokerageId` used to come straight from
 * the caller into a SERVICE-role query/insert with only a UUID-shape check —
 * any authenticated caller could seed (and later read/update) compliance rows
 * under an arbitrary tenant. Tenant now comes from the SESSION; the parameter
 * is accepted for call-site compatibility and otherwise ignored.
 */
export async function seedTransactionComplianceChecks(
  transactionId: string,
  _brokerageId: string
): Promise<{ success: boolean; inserted: number; error?: string }> {
  if (!isValidUUID(transactionId)) return { success: false, inserted: 0, error: "Invalid transaction ID" }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, inserted: 0, error: "Not authenticated" }
  const brokerageId = ctx.brokerageId
  const desk = await complianceDesk(ctx, transactionId)
  if (!desk.ok) return { success: false, inserted: 0, error: desk.error }

  const supabase = createServiceClient()

  // Get current user for audit
  const user = { id: ctx.userId }

  // Check for existing checks to avoid duplicates
  const { data: existing } = await supabase
    .from("transaction_compliance_log")
    .select("check_type")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", brokerageId)

  const existingTypes = new Set((existing ?? []).map((r: { check_type: string }) => r.check_type))

  const checksToInsert = TRANSACTION_COMPLIANCE_CHECKS
    .filter(c => !existingTypes.has(c.check_type))
    .map(check => ({
      transaction_id: transactionId,
      brokerage_id: brokerageId,
      check_type: check.check_type,
      check_label: check.check_label,
      is_blocking: check.is_blocking,
      status: "pending",
      created_at: new Date().toISOString(),
    }))

  if (checksToInsert.length === 0) {
    return { success: true, inserted: 0 }
  }

  const { error } = await supabase.from("transaction_compliance_log").insert(checksToInsert)

  if (error) {
    console.error("[transaction-compliance] Failed to seed compliance checks:", error)
    return { success: false, inserted: 0, error: error.message }
  }

  // Log timeline entry
  await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
    transaction_id: transactionId,
    brokerage_id: brokerageId,
    activity_type: "compliance_checks_seeded",
    description: `${checksToInsert.length} compliance checks created for review`,
    performed_by: user?.id,
    metadata: { check_count: checksToInsert.length },
    created_at: new Date().toISOString(),
  }), { table: "transaction_timeline", flow: "transaction_timeline_write", reason: "timeline echo of compliance checks already inserted (checked above)" })

  return { success: true, inserted: checksToInsert.length }
}

// ─── COMPLIANCE STATUS TYPE ──────────────────────────────────────────────────────
// Status values are normalized to: pending, pass, fail, waived, needs_review
// These match the actual values stored in the Supabase transaction_compliance_log table

export type ComplianceCheckStatus = "pending" | "pass" | "fail" | "waived" | "needs_review"

// Status constants for writes (normalized)
const STATUS_PASS = "pass"
const STATUS_FAIL = "fail"
const STATUS_PENDING = "pending"
const STATUS_WAIVED = "waived"
const STATUS_NEEDS_REVIEW = "needs_review"

// wave 68C (CLAUDE.md §4 IDOR audit): `params.brokerageId` used to flow straight
// into the SERVICE-role `.eq("brokerage_id", …)` below with only a UUID-shape
// check — any authenticated caller could target another tenant's compliance
// check by id + transaction id. Tenant now comes from the SESSION; the
// parameter is accepted for call-site compatibility and otherwise ignored.
export async function updateComplianceCheck(params: {
  checkId: string
  transactionId: string
  brokerageId: string
  status: ComplianceCheckStatus
  resolutionNotes?: string
  failureReason?: string
  /** OC-4: the version of the check the compliance officer edited (its updated_at, else created_at, as the list returned it). */
  expectedVersion?: string | null
}): Promise<{ success: boolean; error?: string; version?: string }> {
  if (!isValidUUID(params.checkId)) return { success: false, error: "Invalid check ID" }
  if (!isValidUUID(params.transactionId)) return { success: false, error: "Invalid transaction ID" }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Not authenticated" }
  }
  const brokerageId = ctx.brokerageId
  const user = { id: ctx.userId }
  const desk = await complianceDesk(ctx, params.transactionId)
  if (!desk.ok) return { success: false, error: desk.error }

  const supabase = createServiceClient()

  // Get current check for context (a refused read is said, never read as "not found")
  const { data: check, error: checkErr } = await supabase
    .from("transaction_compliance_log")
    .select("id, check_type, check_label, status, is_blocking, checked_by, updated_at, created_at")
    .eq("id", params.checkId)
    .eq("transaction_id", params.transactionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (checkErr) return { success: false, error: "The compliance check could not be read right now — nothing was changed. Try again in a moment." }
  if (!check) {
    return { success: false, error: "Compliance check not found" }
  }

  // WAVE 152 (lane 152E — "only an authorized, reasoned, audited human override; no approve all; never falsely certify"): a check the
  // closing comparison COMPUTES is cleared only by the comparison; a WAIVER of it — or of any blocking check — is an override that
  // needs the override authority and a written reason, and leaves evidence. The rule is pure (decideComplianceCheckChange).
  // WAVE 159 · ROUND Z · LANE ZA2 (P3): clearing a row that holds the closing asks whether the session's person is an agent on this
  // deal (their earnings ride the close — the self-approval shape N09 refuses). Only asked where it can matter; a refused read
  // changes nothing (fail closed).
  const clears = params.status === STATUS_PASS || params.status === STATUS_WAIVED
  let actorIsDealAgent = false
  if (clears) {
    const own = await sessionAgentOnDeal(supabase, { userId: String(user.id ?? ""), brokerageId }, params.transactionId)
    if (!own.ok) return { success: false, error: "Nothing was changed: we could not confirm whether you are an agent on this deal right now. Try again in a moment." }
    actorIsDealAgent = own.onDeal
  }
  // WAVE 159 · ROUND QZ · LANE QQ (QZ05 — no self-certification): verifying a BLOCKING row is a reviewer's act (the override roster
  // — the tenant admin roster minus team_lead), and never the act of the person who SUBMITTED its evidence. Who submitted is read
  // from the row (a row in review names its submitter in checked_by), from the action ledger's `compliance.evidence.submit`
  // receipts for this check and from the deal timeline's evidence entries (evidenceSubmittersOf — fix lane FP3); a refused read
  // changes nothing (fail closed). Asked only where it can matter (a pass of a blocking row).
  const mayReview = COMPLIANCE_OVERRIDE_USER_TYPES.has(String(ctx.userType ?? "").toLowerCase())
  let actorSubmittedEvidence = false
  if (params.status === STATUS_PASS && check.is_blocking === true) {
    const submitted = await evidenceSubmittersOf(supabase, { brokerageId, transactionId: params.transactionId, checkId: params.checkId })
    if (!submitted.ok) return { success: false, error: "Nothing was changed: we could not confirm who submitted this check's evidence right now. Try again in a moment." }
    actorSubmittedEvidence = submitted.userIds.has(String(user.id ?? ""))
      || (check.status === STATUS_NEEDS_REVIEW && (check as { checked_by?: string | null }).checked_by === user.id)
  }
  const decision = decideComplianceCheckChange({
    checkType: String(check.check_type ?? ""), isBlocking: check.is_blocking === true, toStatus: params.status,
    actorMayOverride: mayReview, reason: params.resolutionNotes ?? null,
    actorIsDealAgent, actorMayReview: mayReview, actorSubmittedEvidence,
  })
  if (!decision.ok) {
    // LAW 5: a refused attempt to clear one's own deal's blocking row is evidence — who tried, which check, from → to, and the rule
    // that refused it (plane "closing", verdict "blocked" → DENY). The row is the attempt's only write; the check is untouched.
    if (decision.code === "deal_agent_self_clear" || decision.code === "evidence_self_verify") {
      const { recordNonAction, governanceRecord } = await import("@/lib/kernel/action-ledger")
      const rec = await recordNonAction({
        brokerageId, domain: "compliance", decision: "do_nothing",
        actor: { type: "user", userId: user.id },
        subject: { type: "transaction", id: params.transactionId, ref: String(check.check_type ?? params.checkId) },
        reasonCode: "HUMAN_REQUESTED", riskClass: "LEGAL", systemSource: "compliance_self_clear_refused",
        reasonDetail: `refused: ${decision.code === "evidence_self_verify" ? "the person who submitted its evidence" : "an agent on this deal"} asked to mark the blocking check "${String(check.check_label ?? check.check_type ?? "")}" ${params.status}`.slice(0, 500),
        detail: {
          check_id: params.checkId, check_type: check.check_type, check_label: check.check_label, from: check.status, to: params.status, user_type: ctx.userType, blocking: check.is_blocking,
          governance: governanceRecord({
            plane: "closing", verdict: "blocked", scope: { brokerageId, userId: user.id }, actor: { type: "user", id: user.id },
            entity: { type: "transaction_compliance_log", id: params.checkId, version: checkVersionOf(check as { updated_at?: string | null; created_at?: string | null }) },
            objective: `compliance.check.${params.status}`, policyConstraints: [decision.code === "evidence_self_verify" ? "decideComplianceCheckChange: the submitter of a blocking check's evidence never verifies it" : "decideComplianceCheckChange: a deal's own agent never clears its blocking compliance check"],
            rationale: decision.reason, trustClass: "authorized_human",
          }),
        },
      }, { client: supabase as never })
      if (!rec.recorded) console.error("[transaction-compliance] the refused self-clear was not recorded on the action ledger:", rec.error ?? "unknown")
    }
    return { success: false, error: `Nothing was changed: ${decision.reason}.` }
  }

  const previousStatus = check.status

  // Update the check
  const updateData: Record<string, unknown> = {
    status: params.status,
    checked_by: user.id,
    checked_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  // Normalize writes: pass/fail
  if (params.status === STATUS_PASS || params.status === STATUS_WAIVED) {
    updateData.resolved_by = user.id
    updateData.resolved_at = new Date().toISOString()
    updateData.resolution_notes = decision.override ? `OVERRIDE by ${ctx.userType}: ${String(params.resolutionNotes ?? "").trim()}` : (params.resolutionNotes ?? null)
  }

  if (params.status === STATUS_FAIL) {
    updateData.failure_reason = params.failureReason ?? null
  }

  const write = async (): Promise<{ updated: number; error: string | null }> => {
    const { data: upd, error: updateError } = await supabase
      .from("transaction_compliance_log")
      .update(updateData)
      .eq("id", params.checkId)
      .eq("transaction_id", params.transactionId)
      .eq("brokerage_id", brokerageId)
      .select("id")
    return { updated: (upd ?? []).length, error: updateError?.message ?? null }
  }

  let wrote: { updated: number; error: string | null }
  let officerVersion: string | undefined
  if (toCanonicalRole(String(ctx.userType ?? "")) === "compliance_officer") {
    // OC-4: the compliance officer's correction — grant-checked on this deal, version-checked, compare-and-set, ledgered first.
    const { updated_at: _stampedBelow, ...patch } = updateData
    const officer = await complianceOfficerCheckWrite(supabase, { userId: String(user.id ?? ""), brokerageId, userType: ctx.userType }, {
      transactionId: params.transactionId, row: check as { id: string; updated_at?: string | null; created_at?: string | null },
      toStatus: params.status, expectedVersion: params.expectedVersion, patch, reason: params.resolutionNotes ?? null,
    })
    if (!officer.ok) return { success: false, error: officer.error }
    wrote = { updated: 1, error: null }
    officerVersion = officer.version
  } else if (decision.override) {
    // LAW 5: the override is the consequential act — who, why (the written reason), what check, from → to.
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    wrote = await withActionLedger<{ updated: number; error: string | null }>(
      {
        brokerageId,
        action: "compliance.check.override",
        actor: { type: "user", userId: user.id },
        subject: { type: "transaction", id: params.transactionId, ref: String(check.check_type ?? params.checkId) },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: String(params.resolutionNotes ?? "").trim().slice(0, 500),
        riskClass: "LEGAL",
        systemSource: "compliance_override",
        idempotencyKey: `compliance-override:${brokerageId}:${params.checkId}:${String(check.status)}->${params.status}:${new Date().toISOString().slice(0, 16)}`,
        detail: { check_id: params.checkId, check_type: check.check_type, check_label: check.check_label, from: previousStatus, to: params.status, user_type: ctx.userType, blocking: check.is_blocking },
      },
      write,
      {
        settle: (r) => r.error ? { status: "failed", outcome: "refused", error: r.error } : r.updated === 1 ? { status: "executed", outcome: "overridden" } : { status: "failed", outcome: "no_row", error: "the override matched no row" },
        replay: (claim) => ({ updated: 0, error: claim.kind === "refused" ? `the override could not be recorded on the action ledger (${claim.error}) — nothing was changed` : "this override was just recorded — refresh to see it" }),
      },
    )
  } else {
    wrote = await write()
  }

  if (wrote.error) {
    return { success: false, error: wrote.error }
  }
  // An UPDATE that matches nothing also resolves (CLAUDE.md §3) — the row is gone or the tenant predicate refused.
  if (wrote.updated === 0) return { success: false, error: "The compliance check was not updated — it no longer exists on this transaction." }

  // A waived computed check settles its own corrective request (and only that one).
  if (decision.override) {
    try {
      const { completeCorrectionRequests } = await import("@/lib/transactions/closing-compliance")
      await completeCorrectionRequests(supabase, { brokerageId, transactionId: params.transactionId, checkLabels: [String(check.check_label ?? "")], completedBy: user.id })
    } catch (err) {
      console.error("[transaction-compliance] the overridden check's corrective request was not settled:", (err as Error)?.message ?? err)
    }
  }

  // Create timeline entry for compliance change (normalized status)
  await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
    transaction_id: params.transactionId,
    brokerage_id: brokerageId,
    activity_type: "compliance_check_updated",
    description: `Compliance check "${check.check_label}" updated: ${previousStatus} -> ${params.status}`,
    performed_by: user.id,
    metadata: {
      check_id: params.checkId,
      check_type: check.check_type,
      previous_status: previousStatus,
      new_status: params.status, // normalized: pass/fail
      is_blocking: check.is_blocking,
      resolution_notes: params.resolutionNotes,
      failure_reason: params.failureReason,
    },
    created_at: new Date().toISOString(),
  }), { table: "transaction_timeline", flow: "transaction_timeline_write", reason: "timeline echo of a compliance update already written (checked above)" })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  revalidatePath("/dashboard/compliance")

  return officerVersion ? { success: true, version: officerVersion } : { success: true }
}

// ─── CAN PROCEED TO CLOSING PREP ────────────────────────────────────────────────

/**
 * Checks if a transaction can proceed to CLOSING_PREP stage.
 * Filters by valid statuses from Supabase: pending, pass, fail, waived, needs_review
 * 
 * ALLOWED to proceed: status = "pass" or "waived"
 * BLOCKED from proceeding: status = "fail", "pending", or "needs_review" (for blocking checks)
 */
// wave 68C (CLAUDE.md §4 IDOR audit): see seedTransactionComplianceChecks above
// — tenant now comes from the SESSION, not the caller-supplied parameter.
export async function canProceedToClosingPrep(
  transactionId: string,
  _brokerageId: string
): Promise<{ allowed: boolean; blockers: string[] }> {
  if (!isValidUUID(transactionId)) return { allowed: false, blockers: ["Invalid transaction ID"] }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { allowed: false, blockers: ["Not authenticated"] }
  const brokerageId = ctx.brokerageId
  const desk = await complianceDesk(ctx, transactionId)
  if (!desk.ok) return { allowed: false, blockers: [desk.error] }

  const supabase = createServiceClient()

  // Get all blocking compliance checks - filter by valid statuses from database
  const { data: blockingChecks, error } = await supabase
    .from("transaction_compliance_log")
    .select("id, check_type, check_label, status, is_blocking, failure_reason")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", brokerageId)
    .eq("is_blocking", true)
    // Only consider valid statuses stored in Supabase
    .in("status", [STATUS_PASS, STATUS_FAIL, STATUS_PENDING, STATUS_WAIVED, STATUS_NEEDS_REVIEW])

  if (error) {
    console.error("[transaction-compliance] Failed to fetch compliance checks:", error)
    return { allowed: false, blockers: ["Failed to verify compliance status"] }
  }

  const blockers: string[] = []

  for (const check of blockingChecks ?? []) {
    // "fail" status blocking checks prevent CLOSING_PREP
    if (check.status === STATUS_FAIL) {
      blockers.push(
        `Compliance failed: ${check.check_label}${check.failure_reason ? ` - ${check.failure_reason}` : ""}`
      )
    }
    // "pending" status blocking checks also prevent CLOSING_PREP
    if (check.status === STATUS_PENDING) {
      blockers.push(`Compliance pending: ${check.check_label}`)
    }
    // "needs_review" status blocking checks also prevent CLOSING_PREP
    if (check.status === STATUS_NEEDS_REVIEW) {
      blockers.push(`Compliance needs review: ${check.check_label}`)
    }
    // "pass" and "waived" statuses are allowed - no action needed
  }

  return {
    allowed: blockers.length === 0,
    blockers,
  }
}

// ─── GET TRANSACTION COMPLIANCE CHECKS ──────────────────────────────────────────

// wave 68C (CLAUDE.md §4 IDOR audit): see seedTransactionComplianceChecks above
// — tenant now comes from the SESSION, not the caller-supplied parameter.
export async function getTransactionComplianceChecks(
  transactionId: string,
  _brokerageId: string
): Promise<{
  success: boolean
  checks: Array<{
    id: string
    check_type: string
    check_label: string
    status: string
    is_blocking: boolean
    checked_at: string | null
    checked_by: string | null
    resolved_at: string | null
    resolved_by: string | null
    resolution_notes: string | null
    failure_reason: string | null
    created_at: string
  }>
  error?: string
}> {
  if (!isValidUUID(transactionId)) return { success: false, checks: [], error: "Invalid transaction ID" }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, checks: [], error: "Not authenticated" }
  const brokerageId = ctx.brokerageId
  const desk = await complianceDesk(ctx, transactionId)
  if (!desk.ok) return { success: false, checks: [], error: desk.error }

  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("transaction_compliance_log")
    .select("*")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", brokerageId)
    .order("is_blocking", { ascending: false })
    .order("created_at", { ascending: true })

  if (error) {
    return { success: false, checks: [], error: error.message }
  }

  return { success: true, checks: data ?? [] }
}

// ─── GET ALL TRANSACTION COMPLIANCE LOGS (FOR DASHBOARD) ────────────────────────

export async function getAllTransactionComplianceLogs(filters?: {
  status?: string
  isBlocking?: boolean
  limit?: number
}): Promise<{
  success: boolean
  logs: Array<{
    id: string
    transaction_id: string
    brokerage_id: string
    check_type: string
    check_label: string
    status: string
    is_blocking: boolean
    checked_at: string | null
    checked_by: string | null
    resolved_at: string | null
    failure_reason: string | null
    created_at: string
    transaction?: {
      property_address: string
      stage: string
      agent_id: string
    }
  }>
  error?: string
}> {
  const serverClient = await createClient()
  const { data: { user } } = await serverClient.auth.getUser()

  if (!user) {
    return { success: false, logs: [], error: "Not authenticated" }
  }

  // Get user's brokerage
  const { data: profile } = await serverClient
    .from("users")
    .select("brokerage_id, user_type, role")
    .eq("id", user.id)
    .maybeSingle()

  if (!profile?.brokerage_id) {
    return { success: false, logs: [], error: "No brokerage found" }
  }

  const supabase = createServiceClient()

  // WAVE 159 (lane A2): this read every compliance check of the tenant for ANY seat of the tenant. It now follows the deal
  // desk's rule for the whole list at once: the one list scope (lib/auth/agent-work-oversight.ts) over each check's deal agent;
  // a coordinator sees the checks of the deals explicitly ASSIGNED to them (OC-5 — scope kind "assigned", judged by the deal's
  // id; this list used to show a coordinator every deal of the tenant); a seat that oversees no agent's records sees none.
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listScope = await resolveAgentWorkListScope(supabase, { userId: user.id, brokerageId: profile.brokerage_id as string, userType: profile.user_type as string | null })
  if (!listScope.ok) return { success: false, logs: [], error: listScope.error }
  const scope = listScope.scope
  if (scope.kind === "none" || scope.kind === "lead_desk") {
    return { success: false, logs: [], error: "Your seat does not oversee any deal's compliance checks." }
  }

  let query = supabase
    .from("transaction_compliance_log")
    .select(`
      *,
      transaction:transactions(property_address, stage, agent_id)
    `)
    .eq("brokerage_id", profile.brokerage_id)
    .order("created_at", { ascending: false })

  if (filters?.status) {
    query = query.eq("status", filters.status)
  }

  if (filters?.isBlocking !== undefined) {
    query = query.eq("is_blocking", filters.isBlocking)
  }

  if (filters?.limit) {
    query = query.limit(filters.limit)
  } else {
    query = query.limit(100)
  }

  const { data, error } = await query

  if (error) {
    return { success: false, logs: [], error: error.message }
  }

  const logs = (data ?? []) as Array<{ transaction_id?: string | null; transaction?: { agent_id?: string | null } | null }>
  const visible = scope.kind === "tenant"
    ? logs
    : logs.filter((r) => agentWorkInListScope(scope, { brokerageId: profile.brokerage_id as string, agentId: r.transaction?.agent_id ?? null, record: { kind: "deal", id: r.transaction_id ?? null } }))
  return { success: true, logs: visible as any[] }
}

// ─── BATCH UPDATE COMPLIANCE CHECK ──────────────────────────────────────────────

// wave 68C (CLAUDE.md §4 IDOR audit): see seedTransactionComplianceChecks above
// — tenant now comes from the SESSION, not the caller-supplied parameter.
export async function batchPassComplianceChecks(params: {
  checkIds: string[]
  transactionId: string
  brokerageId: string
  resolutionNotes?: string
  /** OC-4: a compliance officer's batch carries the version of each check they saw (check id → updated_at, else created_at). */
  expectedVersions?: Record<string, string | null | undefined>
}): Promise<{ success: boolean; updated: number; refused?: Array<{ id: string; label: string; reason: string }>; error?: string }> {
  if (!isValidUUID(params.transactionId)) return { success: false, updated: 0, error: "Invalid transaction ID" }
  if (!params.checkIds.length) return { success: true, updated: 0 }

  const serverClient = await createClient()
  const { data: { user } } = await serverClient.auth.getUser()

  if (!user) {
    return { success: false, updated: 0, error: "Not authenticated" }
  }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, updated: 0, error: "Not authenticated" }
  }
  const brokerageId = ctx.brokerageId
  const desk = await complianceDesk(ctx, params.transactionId)
  if (!desk.ok) return { success: false, updated: 0, error: desk.error }

  const supabase = createServiceClient()

  // WAVE 152 (lane 152E — "no indiscriminate 'approve all'"): read what was selected FIRST. A check the closing comparison computes
  // and any BLOCKING check never ride in a batch (decideComplianceCheckChange) — each is named back as refused, so the reviewer
  // opens it on its own; only non-blocking manual review items are passed together.
  const { data: rows, error: readErr } = await supabase
    .from("transaction_compliance_log")
    .select("id, check_type, check_label, is_blocking, status, updated_at, created_at")
    .in("id", params.checkIds)
    .eq("transaction_id", params.transactionId)
    .eq("brokerage_id", brokerageId)
  if (readErr) return { success: false, updated: 0, error: "The selected checks could not be read right now — nothing was changed. Try again in a moment." }
  const refused: Array<{ id: string; label: string; reason: string }> = []
  const passable: string[] = []
  type BatchRow = { id: string; check_type: string | null; check_label: string | null; is_blocking: boolean | null; updated_at?: string | null; created_at?: string | null }
  for (const r of (rows ?? []) as BatchRow[]) {
    const d = decideComplianceCheckChange({ checkType: String(r.check_type ?? ""), isBlocking: r.is_blocking === true, toStatus: STATUS_PASS, actorMayOverride: false, batch: true })
    if (d.ok) passable.push(r.id)
    else refused.push({ id: r.id, label: String(r.check_label ?? r.check_type ?? r.id), reason: d.reason })
  }
  if (passable.length === 0) return { success: true, updated: 0, refused }

  // OC-4: a compliance officer passes each selected check through the ONE compliance write — one version-checked, ledgered,
  // compare-and-set write per check (never one unversioned bulk update); a check whose version they did not send, or that changed
  // since they saw it, is named back as refused.
  if (toCanonicalRole(String(ctx.userType ?? "")) === "compliance_officer") {
    const stamp = new Date().toISOString()
    let updatedByOfficer = 0
    for (const r of (rows ?? []) as BatchRow[]) {
      if (!passable.includes(r.id)) continue
      const w = await complianceOfficerCheckWrite(supabase, { userId: user.id, brokerageId, userType: ctx.userType }, {
        transactionId: params.transactionId, row: r, toStatus: STATUS_PASS, expectedVersion: params.expectedVersions?.[r.id] ?? null,
        patch: { status: STATUS_PASS, checked_by: user.id, checked_at: stamp, resolved_by: user.id, resolved_at: stamp, resolution_notes: params.resolutionNotes ?? null },
        reason: params.resolutionNotes ?? null,
      })
      if (w.ok) updatedByOfficer++
      else refused.push({ id: r.id, label: String(r.check_label ?? r.check_type ?? r.id), reason: w.error })
    }
    if (updatedByOfficer > 0) {
      await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
        transaction_id: params.transactionId, brokerage_id: brokerageId, activity_type: "compliance_batch_pass",
        description: `${updatedByOfficer} compliance check${updatedByOfficer === 1 ? "" : "s"} marked as pass by the compliance officer${refused.length ? ` (${refused.length} refused)` : ""}`,
        performed_by: user.id, metadata: { refused_ids: refused.map((r) => r.id), status: STATUS_PASS, compliance_write: true }, created_at: stamp,
      }), { table: "transaction_timeline", flow: "transaction_timeline_write", reason: "timeline echo of compliance-officer passes already written (counted above)" })
    }
    revalidatePath(`/dashboard/transactions/${params.transactionId}`)
    revalidatePath("/dashboard/compliance")
    return { success: true, updated: updatedByOfficer, refused }
  }

  // Normalize writes: use "pass" — counted (CLAUDE.md §3: an UPDATE that matches nothing also resolves)
  const { data: passed, error } = await supabase
    .from("transaction_compliance_log")
    .update({
      status: STATUS_PASS,
      checked_by: user.id,
      checked_at: new Date().toISOString(),
      resolved_by: user.id,
      resolved_at: new Date().toISOString(),
      resolution_notes: params.resolutionNotes ?? null,
      updated_at: new Date().toISOString(),
    })
    .in("id", passable)
    .eq("transaction_id", params.transactionId)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (error) {
    return { success: false, updated: 0, refused, error: error.message }
  }
  const updated = (passed ?? []).length

  // Log timeline entry
  await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
    transaction_id: params.transactionId,
    brokerage_id: brokerageId,
    activity_type: "compliance_batch_pass",
    description: `${updated} compliance check${updated === 1 ? "" : "s"} marked as pass${refused.length ? ` (${refused.length} refused — computed or blocking checks are reviewed one at a time)` : ""}`,
    performed_by: user.id,
    metadata: { check_ids: passable, refused_ids: refused.map((r) => r.id), status: STATUS_PASS },
    created_at: new Date().toISOString(),
  }), { table: "transaction_timeline", flow: "transaction_timeline_write", reason: "timeline echo of a batch pass already written (checked above)" })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  revalidatePath("/dashboard/compliance")

  return { success: true, updated, refused }
}

// ─── SUBMIT EVIDENCE FOR A COMPLIANCE ITEM ──────────────────────────────────────
//
// WAVE 159 · ROUND QZ · LANE QQ (gate QZ05). Owner (verbatim): "agents should be able to provide any blocking closing compliance
// item as well as the transaction coordinator since they work with the deals contacts directly". Directive §2: "Assigned agent and
// TC may supply, correct, upload and submit any blocking item; assigned authorized reviewer may mark verified when policy permits.
// Compliance can read/write/save all tenant deals including post-close within its grant. Distinguish submitting evidence from
// independently attesting disputed or legally material facts. No self-certification of fabricated or incomplete evidence;
// auto-pass objectively verified matching items."
//
// THE DOOR. Who: the deal desk (complianceDesk above — the deal's agent on any side, their team lead, the office's broker, the
// coordinator the deal is ASSIGNED to, the compliance officer inside their grant). What: evidence for ONE item — a document already
// in THIS deal's file (a deal upload, transaction_documents; or a scanned deal-file document, documents) and/or a written note —
// never the verdict. Then exactly one of:
//   · VERIFIED BY RULE (pass): the evidence is a scanned deal-file document the pure rule (lib/transactions/closing-compliance-core.ts
//     decideEvidenceAutoVerify) proves IS the item — the matching classification read with high confidence, final, not replaced,
//     fully signed where it carries signatures. Recorded as the rule's verification (resolved_by stays empty — no person attested).
//   · IN REVIEW (needs_review): everything else. checked_by names the submitter; a reviewer (the compliance officer or a broker who
//     is not on the deal — updateComplianceCheck) verifies it, and the submitter is refused if they try (no self-certification).
// Never: a computed row (it re-checks from the documents), a row already verified or waived, a document from another deal or
// tenant. Works after the deal closes — a post-close item can still be supplied, and the close gate (closing-proof, canProceedToClosingPrep)
// still holds any blocking row in review. Ledgered (law 5: compliance.evidence.submit), compare-and-set on the row's status, counted.
const EVIDENCE_NOTE_MIN_CHARS = 20

export async function submitComplianceEvidence(params: {
  checkId: string
  transactionId: string
  /** A document already in THIS deal's file. `source` "deal_upload" (default) = the deal page's uploads (transaction_documents);
   *  "deal_file" = the scanned deal-file document (documents) the closing checks read. */
  documentId?: string | null
  source?: "deal_upload" | "deal_file"
  /** What the evidence shows, in the submitter's words (at least 20 characters when no document is attached). */
  note?: string | null
}): Promise<{ success: boolean; error?: string; status?: "pass" | "needs_review"; verifiedByRule?: boolean; message?: string }> {
  if (!isValidUUID(params.checkId)) return { success: false, error: "Invalid check ID" }
  if (!isValidUUID(params.transactionId)) return { success: false, error: "Invalid transaction ID" }
  if (params.documentId && !isValidUUID(params.documentId)) return { success: false, error: "That document could not be found on this deal." }
  const note = String(params.note ?? "").trim()
  if (!params.documentId && note.length < EVIDENCE_NOTE_MIN_CHARS) {
    return { success: false, error: `Attach a document from this deal, or describe the evidence in at least ${EVIDENCE_NOTE_MIN_CHARS} characters.` }
  }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false, error: "Not authenticated" }
  const brokerageId = ctx.brokerageId
  const userId = ctx.userId
  const desk = await complianceDesk(ctx, params.transactionId)
  if (!desk.ok) return { success: false, error: desk.error }

  const supabase = createServiceClient()
  const { data: check, error: checkErr } = await supabase
    .from("transaction_compliance_log")
    .select("id, check_type, check_label, status, is_blocking")
    .eq("id", params.checkId).eq("transaction_id", params.transactionId).eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (checkErr) return { success: false, error: "The compliance check could not be read right now — nothing was changed. Try again in a moment." }
  if (!check) return { success: false, error: "Compliance check not found" }
  const row = check as { id: string; check_type: string | null; check_label: string | null; status: string | null; is_blocking: boolean | null }
  const label = String(row.check_label ?? "this item")
  const { isComputedComplianceCheck, decideEvidenceAutoVerify } = await import("@/lib/transactions/closing-compliance-core")
  if (isComputedComplianceCheck(String(row.check_type ?? ""))) {
    return { success: false, error: `"${label}" is checked from the deal's documents — upload the corrected or executed document to the deal and it re-checks on its own.` }
  }
  if (row.status === STATUS_PASS || row.status === STATUS_WAIVED) {
    return { success: false, error: `"${label}" is already ${row.status === STATUS_PASS ? "verified" : "waived"} — there is nothing to submit.` }
  }

  // The evidence document must already be in THIS deal's file, in this tenant (never another deal's or another tenant's).
  const rd = await import("@/lib/compliance/required-documents")
  let documentFact: Parameters<typeof decideEvidenceAutoVerify>[0]["document"] = null
  let documentWords: string | null = null
  if (params.documentId) {
    if ((params.source ?? "deal_upload") === "deal_file") {
      const { data: doc, error: docErr } = await supabase.from("documents")
        .select("id, transaction_id, classification, classification_confidence, status, signature_completeness, metadata")
        .eq("id", params.documentId).eq("brokerage_id", brokerageId).maybeSingle()
      if (docErr) return { success: false, error: "The document could not be read right now — nothing was changed. Try again in a moment." }
      const d = doc as { transaction_id?: string | null; classification?: string | null; classification_confidence?: string | null; status?: string | null; signature_completeness?: unknown; metadata?: unknown } | null
      if (!d || d.transaction_id !== params.transactionId) return { success: false, error: "That document is not in this deal's file." }
      documentFact = {
        classification: d.classification ?? null, classificationConfidence: d.classification_confidence ?? null, status: d.status ?? null,
        superseded: rd.isSupersededDocument(d.metadata), signatureBearing: rd.classificationCarriesSignatures(d.classification ?? null),
        signatureCompleteness: d.signature_completeness ?? null,
      }
      documentWords = rd.documentClassificationLabel(d.classification ?? null)
    } else {
      const { data: up, error: upErr } = await supabase.from("transaction_documents")
        .select("id, transaction_id, doc_label, doc_type, status")
        .eq("id", params.documentId).eq("brokerage_id", brokerageId).maybeSingle()
      if (upErr) return { success: false, error: "The document could not be read right now — nothing was changed. Try again in a moment." }
      const u = up as { transaction_id?: string | null; doc_label?: string | null; doc_type?: string | null; status?: string | null } | null
      if (!u || u.transaction_id !== params.transactionId) return { success: false, error: "That document is not in this deal's file." }
      if (u.status === "rejected" || u.status === "missing" || u.status === "requested") return { success: false, error: "That document was not uploaded yet, or was rejected — attach the document itself." }
      documentWords = String(u.doc_label ?? "").trim() || "a deal upload"
    }
  }

  // The deterministic verifier — or, failing it, a reviewer. Never the submitter's own say-so.
  const auto = decideEvidenceAutoVerify({ checkType: String(row.check_type ?? ""), document: documentFact })
  const stamp = new Date().toISOString()
  const evidenceWords = [documentWords ? `document: ${documentWords}` : null, note ? `note: ${note}` : null].filter(Boolean).join("; ")
  const toStatus: "pass" | "needs_review" = auto.verified ? STATUS_PASS : STATUS_NEEDS_REVIEW
  const patch: Record<string, unknown> = {
    status: toStatus, checked_by: userId, checked_at: stamp, updated_at: stamp,
    resolution_notes: (auto.verified ? `Verified by rule (${auto.reason}). Evidence submitted — ${evidenceWords}` : `Evidence submitted for review — ${evidenceWords}`).slice(0, 2000),
  }
  if (auto.verified) { patch.resolved_by = null; patch.resolved_at = stamp } else { patch.resolved_by = null; patch.resolved_at = null }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const wrote = await withActionLedger<{ updated: number; error: string | null }>(
    {
      brokerageId,
      action: "compliance.evidence.submit",
      actor: { type: "user", userId, agentId: ctx.agentId ?? null },
      subject: { type: "transaction", id: params.transactionId, ref: String(row.check_type ?? params.checkId) },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `evidence for "${label}" — ${auto.verified ? "verified by rule" : "sent for review"}`.slice(0, 500),
      riskClass: "LEGAL",
      systemSource: "compliance_evidence",
      idempotencyKey: `compliance-evidence:${brokerageId}:${params.checkId}:${userId}:${String(row.status)}->${toStatus}:${stamp.slice(0, 16)}`,
      detail: {
        check_id: params.checkId, check_type: row.check_type, check_label: row.check_label, from: row.status, to: toStatus, blocking: row.is_blocking === true,
        user_type: ctx.userType, document_id: params.documentId ?? null, document_source: params.documentId ? (params.source ?? "deal_upload") : null,
        note: note || null, verified_by_rule: auto.verified, rule_reason: auto.reason,
      },
    },
    async () => {
      // Compare-and-set on the status the submitter saw (a concurrent review is never overwritten), counted (CLAUDE.md §3).
      const q = supabase.from("transaction_compliance_log").update(patch)
        .eq("id", params.checkId).eq("transaction_id", params.transactionId).eq("brokerage_id", brokerageId)
      const { data, error } = await (row.status === null ? q.is("status", null) : q.eq("status", row.status)).select("id")
      return { updated: (data ?? []).length, error: error ? "The evidence could not be saved right now — nothing was changed. Try again in a moment." : null }
    },
    {
      settle: (r) => r.error ? { status: "failed", outcome: "refused", error: r.error } : r.updated === 1 ? { status: "executed", outcome: toStatus } : { status: "failed", outcome: "no_row", error: "the check changed before the evidence was saved" },
      replay: (claim) => ({ updated: 0, error: claim.kind === "refused" ? "The evidence could not be recorded, so nothing was changed. Try again in a moment." : "This evidence was just submitted — refresh to see it." }),
    },
  )
  if (wrote.error) return { success: false, error: wrote.error }
  if (wrote.updated === 0) return { success: false, error: `"${label}" changed while you were submitting — refresh and try again.` }

  await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
    transaction_id: params.transactionId,
    brokerage_id: brokerageId,
    activity_type: EVIDENCE_SUBMITTED_ACTIVITY,
    description: auto.verified ? `Evidence for "${label}" verified by rule` : `Evidence for "${label}" submitted for review`,
    performed_by: userId,
    metadata: { check_id: params.checkId, check_type: row.check_type, previous_status: row.status, new_status: toStatus, document_id: params.documentId ?? null, verified_by_rule: auto.verified },
    created_at: stamp,
  }), { table: "transaction_timeline", flow: "transaction_timeline_write", reason: "timeline echo of evidence already written (counted above) — the submitter record the reviewer rule reads" })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  revalidatePath("/dashboard/compliance")
  return {
    success: true, status: toStatus, verifiedByRule: auto.verified,
    message: auto.verified ? `"${label}" is verified — the attached document proves it.` : `"${label}" is with a reviewer now — the compliance officer or a broker who is not on the deal verifies it.`,
  }
}
