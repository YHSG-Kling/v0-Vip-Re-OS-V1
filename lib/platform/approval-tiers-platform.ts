/**
 * lib/platform/approval-tiers-platform.ts — the PLATFORM half of D22 (moved verbatim out of lib/kernel/approval-tiers.ts,
 * wave 157, lane 157P; tombstone there).
 *
 * WHY A SEPARATE MODULE. lib/kernel/approval-tiers.ts is the D22 table and the PURE decision, and it runs TENANT acts on the
 * existing action ledger. A platform act's decision and receipt are superadmin_audit_log rows through the platform's ONE evidence
 * door (recordPlatformEvidence, lib/platform/platform-evidence.ts — re-exported by staff-action-gate.ts), and its initiator is read through requirePlatformCapability
 * (lib/platform/require-capability.ts, capability-overrides.ts). Living in one module, every TENANT page that runs a tenant act
 * (the CRM page, through app/actions/communications.ts) compiled the platform staff gate it never calls. Now a tenant caller imports
 * lib/kernel/approval-tiers.ts runTenantUnderApprovalTier and reaches no platform staff module; a platform door imports this one.
 *
 * WHAT IS HERE (each body unchanged): runUnderApprovalTier — THE ONE DOOR HELPER for any registered path; a TENANT path is handed to
 * runTenantUnderApprovalTier (the same branch it always took), everything else takes the platform branch below; recordPlatform;
 * the in-process at-most-once claim; platformSessionInitiator; governPlatformSessionAct.
 */

import {
  D22_APPROVAL_PATHS, decideApprovalTier, recheckApprovalDecision, runTenantUnderApprovalTier, approvalNotDoneText,
  type ApprovalDecision, type ApprovalInitiator, type ApprovalRequest, type GovernedResult,
} from "@/lib/kernel/approval-tiers"
import type { PlatformCapability } from "@/lib/platform/platform-staff-roster"

type Db = { from: (table: string) => any }

/** The record of a PLATFORM decision / receipt (superadmin_audit_log through the platform evidence door). The evidence door is
 *  imported from its own module, never through staff-action-gate.ts: a sessionless caller (the credential-refresh cron) records
 *  here and must not reach the module that builds the cookie client (test:sessionless-use-server-census). */
async function recordPlatform(decision: ApprovalDecision, action: string, extra: Record<string, unknown>, client?: Db): Promise<{ ok: boolean; error?: string }> {
  const { recordPlatformEvidence } = await import("@/lib/platform/platform-evidence")
  return recordPlatformEvidence({
    actorUserId: decision.initiator.kind === "session_user" ? decision.initiator.id : null,
    actorEmail: decision.initiator.kind === "session_user" ? null : `${decision.initiator.kind}:${decision.initiator.id ?? "-"}`,
    action, targetType: "d22_platform_act", targetId: decision.subject.id,
    details: { approval: decision, idempotency_key: decision.idempotencyKey, policy_ref: decision.policyRef, ...extra },
  }, { client })
}

/** The platform decisions already executed in this process (bounded; see runUnderApprovalTier). */
const EXECUTED_PLATFORM_DECISIONS = new Set<string>()

/**
 * THE ONE DOOR HELPER: decide → record the decision → re-check at execution (a fresh request from `recheck`, else the same one at
 * a fresh clock) → run at most once → record the receipt with the actual result. A refusal / hold / escalation runs nothing and is
 * recorded; the caller returns `error` (plain words) to the person.
 *   platform scope — decision and receipt are superadmin_audit_log rows (`d22.approval.decided` / `d22.approval.executed`); a second
 *                    execution of the same decision is refused (claimed in process — a platform decision is consumed in the call).
 *   tenant scope   — runTenantUnderApprovalTier (lib/kernel/approval-tiers.ts): the decision is an agent_action_ledger row on the
 *                    approval plane; the run goes through withActionLedger carrying that row as the ArbiterDecisionRef.
 */
export async function runUnderApprovalTier<T>(
  req: ApprovalRequest,
  run: () => Promise<T>,
  opts: { client?: Db; recheck?: () => Promise<ApprovalRequest>; summarize?: (r: T) => Record<string, unknown>; succeeded?: (r: T) => boolean } = {},
): Promise<GovernedResult<T>> {
  const spec = D22_APPROVAL_PATHS[req.path]
  const platform = !spec || spec.scope !== "tenant"
  if (!platform) return runTenantUnderApprovalTier(req, run, opts)

  const decision = decideApprovalTier(req)
  const says = approvalNotDoneText
  const rec = await recordPlatform(decision, "d22.approval.decided", {}, opts.client)
  if (decision.outcome !== "allow") return { ok: false, decision, error: says(decision) }
  // FAIL CLOSED: a decision that could not be recorded does not execute (no evidence, no act).
  if (!rec.ok) return { ok: false, decision: { ...decision, outcome: "refuse", reason: "decision_not_recorded" }, error: `Not done — the decision could not be recorded (${rec.error ?? "refused"}), so nothing ran.` }
  const fresh = opts.recheck ? await opts.recheck() : { ...req, now: new Date() }
  const re = recheckApprovalDecision(decision, fresh)
  if (re.outcome !== "allow") { await recordPlatform(re, "d22.approval.decided", { recheck: true }, opts.client); return { ok: false, decision: re, error: says(re) } }
  // AT MOST ONCE. A platform decision is never persisted for a later execution: it is made and consumed inside this one call (a
  // `needs_review` escalation is not executable — the person's own later act is a NEW decision). So a decision key is claimed here,
  // in process, before the run; a second execution of the same decision is refused. (The receipt in superadmin_audit_log names the
  // key; it is deliberately not READ here — reading the audit log would make the census credit its steward as the act's owner.)
  if (EXECUTED_PLATFORM_DECISIONS.has(decision.idempotencyKey)) return { ok: false, decision: { ...decision, outcome: "refuse", reason: "already_executed" }, error: "Not done — this decision already executed once." }
  EXECUTED_PLATFORM_DECISIONS.add(decision.idempotencyKey)
  if (EXECUTED_PLATFORM_DECISIONS.size > 5000) EXECUTED_PLATFORM_DECISIONS.delete(EXECUTED_PLATFORM_DECISIONS.values().next().value as string)
  const result = await run()
  const ok = opts.succeeded ? opts.succeeded(result) : true
  await recordPlatform(decision, "d22.approval.executed", { outcome: ok ? "executed" : "failed", result: opts.summarize ? opts.summarize(result) : null }, opts.client)
  return { ok: true, result, decision }
}

/**
 * A platform-staff initiator AS THE GATE SEES IT NOW — requirePlatformCapability (code map + the superadmin override layer), so a
 * role an override downgraded to read-only reads `access: "read"`. null = not staff for that capability. Called by the door before the
 * decision and AGAIN at execution (the re-check re-reads the authority; a revoked or downgraded grant refuses).
 */
async function platformSessionInitiator(capability: PlatformCapability): Promise<Extract<ApprovalInitiator, { kind: "session_user" }> | null> {
  const { requirePlatformCapability } = await import("@/lib/platform/require-capability")
  const g = await requirePlatformCapability(capability)
  if (!g.ok || !g.userId) return null
  return { kind: "session_user", userId: g.userId, verifiedBy: `requirePlatformCapability(${capability})`, capability, access: g.access ?? null }
}

/** A platform act by the signed-in staff member: the decision, the re-check (authority re-read), the run and the receipt. */
export async function governPlatformSessionAct<T>(
  path: string,
  subject: { type: string; id: string | null },
  run: () => Promise<T>,
  opts: { client?: Db; summarize?: (r: T) => Record<string, unknown>; succeeded?: (r: T) => boolean; suggestion?: ApprovalRequest["suggestion"] } = {},
): Promise<GovernedResult<T>> {
  const spec = D22_APPROVAL_PATHS[path]
  const capability = spec?.authority.kind === "platform_capability" ? spec.authority.capability : null
  const initiatorNow = async (): Promise<ApprovalInitiator> =>
    (capability ? await platformSessionInitiator(capability) : null) ?? { kind: "session_user", userId: "unverified", verifiedBy: "no platform capability", capability: null, access: null }
  const req: ApprovalRequest = { path, initiator: await initiatorNow(), scope: { brokerageId: null }, subject, suggestion: opts.suggestion ?? null, now: new Date() }
  return runUnderApprovalTier(req, run, { ...opts, recheck: async () => ({ ...req, initiator: await initiatorNow(), now: new Date() }) })
}
