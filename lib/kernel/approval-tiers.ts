/**
 * lib/kernel/approval-tiers.ts — D22 (amended, owner 2026-11-30): RISK-TIERED, GOVERNED APPROVAL OUTCOMES FOR THE 17 PATHS THE
 * WAVE 156 ADJUDICATION RECOMMENDED AS "human or platform authority" (docs/architecture/WAVE157-D22-APPROVAL-TIERS.md).
 *
 * NOT A SECOND ARBITER. This is the policy table and the pure decision the EXISTING arbiter records:
 *   · a TENANT act's decision is an agent_action_ledger row whose detail.governance is the approval plane's record
 *     (lib/kernel/action-ledger.ts governanceRecord), and its execution carries that row as an ArbiterDecisionRef
 *     (decisionRefFromRow) through withActionLedger — the existing sink re-checks tenant, office and expiry at execution;
 *   · a PLATFORM act has no tenant (agent_action_ledger.brokerage_id is NOT NULL and a tenant is never invented), so its decision
 *     and its receipt are superadmin_audit_log rows through the platform's ONE evidence door (lib/platform/staff-action-gate.ts
 *     recordPlatformEvidence), read by app/dashboard/superadmin/audit/page.tsx; the re-check at execution is recheckApprovalDecision.
 *
 * THREE CLASSES (D22):
 *   SELF_SERVICE_OR_OBSERVATION  — the subject's own act, or a read-only observation: automatic on a verified session subject.
 *   POLICY_AUTOMATABLE           — a narrowly scoped, reversible operational act (a safe retry / probe / token refresh): a person who
 *                                  holds the authority, OR a registered automation policy whose boundary was verified (a scheduler
 *                                  holding CRON_SECRET), within its per-run budget — no second human review. A model's suggestion
 *                                  alone starts nothing (no policy here authorizes a model to start one).
 *   PRIVILEGED_HUMAN_CONTROLLED  — secrets, key resealing / rotation, platform-wide announcements, Stripe / provider connection
 *                                  configuration, governance overrides: ONLY a verified session of a person who holds the named
 *                                  authority (platform capability with WRITE access, or the tenancy principal). A model, a manager key
 *                                  or a policy is escalated (needs_review) or refused — never allowed. A manager name on a ledger row is
 *                                  not authority, and no field a model sends is read (claims are recorded as `claims_ignored`).
 *
 * The decision is PURE (no I/O, no model). The initiator is built by the DOOR from what its own gate verified — never from a body.
 */

import type { PlatformCapability } from "@/lib/platform/platform-staff-roster"

/** @proofSeam scripts/wave157-o2-guard.ts §A reads the three classes to hold every row to exactly one. */
export const APPROVAL_TIERS = ["SELF_SERVICE_OR_OBSERVATION", "POLICY_AUTOMATABLE", "PRIVILEGED_HUMAN_CONTROLLED"] as const
export type ApprovalTier = (typeof APPROVAL_TIERS)[number]
const APPROVAL_OUTCOMES = ["allow", "refuse", "hold", "needs_review"] as const
export type ApprovalOutcome = (typeof APPROVAL_OUTCOMES)[number]

/** The policy the table IS. Bump the version whenever a row's tier, authority or automation changes. */
const APPROVAL_TIER_POLICY_KEY = "d22_approval_tiers"
const APPROVAL_TIER_POLICY_VERSION = 1
export const APPROVAL_TIER_POLICY_REF = `${APPROVAL_TIER_POLICY_KEY}@${APPROVAL_TIER_POLICY_VERSION}`

type Authority =
  | { kind: "session_subject" }
  | { kind: "platform_capability"; capability: PlatformCapability; write: boolean }
  | { kind: "tenant_principal" }

/** A registered automation policy: who may start the act without a person, verified how, bounded by how much per run. */
interface AutomationPolicy { key: string; verifiedBy: "cron_secret"; maxUnitsPerRun: number }

export interface D22PathSpec {
  tier: ApprovalTier
  /** domain.entity.action — the act's name on the decision and receipt rows. */
  act: string
  scope: "self" | "platform" | "tenant"
  authority: Authority
  /** POLICY_AUTOMATABLE only: the registered policies that may start it with no person. */
  automation: readonly AutomationPolicy[]
  reversible: boolean
  /** How long an ALLOW / HOLD decision stays valid (an expired decision never executes). */
  decisionTtlMinutes: number
  // No manager key lives in this table: a manager name is not authority (D22). Each domain's steward is named in the published doc.
}

const sessionSubject: Authority = { kind: "session_subject" }
const cap = (capability: PlatformCapability, write = true): Authority => ({ kind: "platform_capability", capability, write })
const priv = (act: string, scope: "platform" | "tenant", authority: Authority): D22PathSpec =>
  ({ tier: "PRIVILEGED_HUMAN_CONTROLLED", act, scope, authority, automation: [], reversible: false, decisionTtlMinutes: 15 })
const auto = (act: string, scope: "platform" | "tenant", authority: Authority, automation: AutomationPolicy[]): D22PathSpec =>
  ({ tier: "POLICY_AUTOMATABLE", act, scope, authority, automation, reversible: true, decisionTtlMinutes: 15 })
const self = (act: string): D22PathSpec =>
  ({ tier: "SELF_SERVICE_OR_OBSERVATION", act, scope: "self", authority: sessionSubject, automation: [], reversible: true, decisionTtlMinutes: 5 })

/** The registered automation of the OAuth token refresh: the credential-refresh cron, verified by CRON_SECRET. */
export const CREDENTIAL_REFRESH_AUTOMATION_KEY = "platform:credential_refresh_cron"
/** The sweep's own bound (lib/security/oauth-refresh.ts runCredentialRefresh: at most 500 rows from each of three tables). */
export const CREDENTIAL_REFRESH_MAX_UNITS = 1500

/**
 * THE TABLE — one row per census row id the Wave 156 adjudication recommended as "human/platform authority" (17). The census row id
 * is the key, so the guard holds this table equal to that set.
 */
export const D22_APPROVAL_PATHS: Readonly<Record<string, D22PathSpec>> = Object.freeze({
  // ── SELF_SERVICE_OR_OBSERVATION ──
  "server_action:app/actions/notifications.ts#markNotificationRead": self("notification.own.mark_read"),
  "server_action:app/actions/notifications.ts#markAllRead": self("notification.own.mark_all_read"),
  "server_action:app/actions/workflows.ts#logUserActivity": self("session.own.started"),
  "server_action:app/actions/twin-scenario.ts#simulateTwinScenario": { ...self("twin.scenario.simulate"), scope: "tenant", authority: { kind: "tenant_principal" } },
  "server_action:app/actions/superadmin/provider-posture.ts#getFullProviderPostureAction": { ...self("platform.provider_posture.observe"), scope: "platform", authority: cap("providers", false) },
  // ── POLICY_AUTOMATABLE ──
  "server_action:app/actions/superadmin/ai-ops.ts#runCredentialRefreshAction": auto("platform.credentials.refresh", "platform", cap("ai_ops"), [{ key: CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret", maxUnitsPerRun: CREDENTIAL_REFRESH_MAX_UNITS }]),
  "server_action:app/actions/superadmin/ai-ops.ts#replaySignalAction": auto("platform.signal.replay", "platform", cap("ai_ops"), []),
  "server_action:app/actions/admin/create-subscriber.ts#retrySubscriberInvite": auto("platform.subscriber_invite.resend", "platform", cap("tenants"), []),
  "http:/api/admin/system/providers/test": auto("platform.provider_credential.probe", "platform", cap("providers"), []),
  // Closing-gift spend under the tenant's gift policy (D30) — lane 157N owns the policy and the order door; until it lands the
  // consumer stays dormant and the row stays held (no automation is registered here).
  "orchestrator_event:transaction.closing_soon": auto("transaction.closing_gift.order", "tenant", { kind: "tenant_principal" }, []),
  // ── PRIVILEGED_HUMAN_CONTROLLED ──
  "server_action:app/actions/superadmin/secret-migration.ts#resealLegacyPlaintextSecretsAction": priv("platform.secrets.reseal", "platform", cap("sentinel")),
  "server_action:app/actions/superadmin/platform-announcements.ts#postPlatformAnnouncementAction": priv("platform.announcement.post", "platform", cap("announcements")),
  "server_action:app/actions/superadmin/stripe-webhook-events.ts#registerStripeWebhookEventsAction": priv("platform.stripe_webhook.register", "platform", cap("providers")),
  "server_action:app/actions/superadmin/platform-reception.ts#bindPlatformReceptionAction": priv("platform.reception_line.bind", "platform", cap("providers")),
  "server_action:app/actions/superadmin/platform-social.ts#startPlatformSocialConnectAction": priv("platform.social_account.connect", "platform", cap("marketing")),
  "server_action:app/actions/admin/manager-evals.ts#overrideDeliberationWinner": priv("governance.deliberation.override", "tenant", { kind: "tenant_principal" }),
  "server_action:app/actions/communications.ts#notifyBrokerageAgentsAction": priv("tenant.announcement.post", "tenant", { kind: "tenant_principal" }),
})

/**
 * WHO STARTED IT, as the door's own gate verified it. Never parsed from a request body: a door builds this from its gate result.
 *   session_user    — a signed-in person; `capability` / `access` are what requirePlatformCapability answered for them; `principal`
 *                     is what the tenant's principal check answered; `brokerageId` is the SESSION's tenant.
 *   platform_policy — a scheduler that passed verifyCronAuth (the only verified automation boundary registered here).
 *   model / manager — a model's or a manager's proposal. Never authority.
 */
export type ApprovalInitiator =
  | { kind: "session_user"; userId: string; verifiedBy: string; capability?: string | null; access?: "read" | "write" | null; brokerageId?: string | null; principal?: boolean }
  | { kind: "platform_policy"; policyKey: string; verifiedBy: "cron_secret"; units?: number | null }
  | { kind: "model"; proposer: string }
  | { kind: "manager"; managerKey: string }

export interface ApprovalRequest {
  /** The census row id (a key of D22_APPROVAL_PATHS). */
  path: string
  initiator: ApprovalInitiator
  /** The verified scope: the tenant (null for a platform act) and, for a self-service act, whose record it is. */
  scope: { brokerageId: string | null; subjectOwnerUserId?: string | null }
  subject: { type: string; id: string | null }
  /** A typed AI suggestion (what it proposes and why). Recorded as evidence; its claims are NEVER read by the rule. */
  suggestion?: { summary: string; claims?: Record<string, unknown> | null } | null
  now: Date
}

export interface ApprovalDecision {
  outcome: ApprovalOutcome
  reason: string
  detail: string
  path: string
  act: string | null
  tier: ApprovalTier | null
  policyRef: string
  scope: { brokerageId: string | null; subjectOwnerUserId: string | null }
  subject: { type: string; id: string | null }
  initiator: { kind: ApprovalInitiator["kind"]; id: string | null; verifiedBy: string | null }
  evidence: { authorityRequired: string; authoritySeen: string; suggestion: string | null; claimsIgnored: string[] }
  decidedAt: string
  expiresAt: string | null
  idempotencyKey: string
  nextTrigger: { kind: "human" | "re_evaluate" | "none"; detail: string } | null
}

const authorityText = (a: Authority): string =>
  a.kind === "session_subject" ? "the signed-in subject, on their own record"
    : a.kind === "tenant_principal" ? "the tenancy principal (broker / owner) of this tenant, in their own session"
    : `platform staff holding '${a.capability}'${a.write ? " with WRITE access" : ""}, in their own session`

function initiatorSummary(i: ApprovalInitiator): ApprovalDecision["initiator"] {
  switch (i.kind) {
    case "session_user": return { kind: i.kind, id: i.userId, verifiedBy: i.verifiedBy }
    case "platform_policy": return { kind: i.kind, id: i.policyKey, verifiedBy: i.verifiedBy }
    case "model": return { kind: i.kind, id: i.proposer, verifiedBy: null }
    case "manager": return { kind: i.kind, id: i.managerKey, verifiedBy: null }
  }
}

function seenText(i: ApprovalInitiator): string {
  switch (i.kind) {
    case "session_user": return `session ${i.userId} (${i.verifiedBy})${i.capability ? ` capability ${i.capability}/${i.access ?? "unknown"}` : ""}${i.principal !== undefined ? ` principal=${i.principal}` : ""}${i.brokerageId ? ` tenant ${i.brokerageId}` : ""}`
    case "platform_policy": return `policy ${i.policyKey} (${i.verifiedBy})${i.units != null ? ` units ${i.units}` : ""}`
    case "model": return `a model's suggestion (${i.proposer}) — not authority`
    case "manager": return `a manager key (${i.managerKey}) — not authority`
  }
}

/** PURE. The idempotency key of ONE decision: a decision executes at most once (a new click is a new decision). */
function decisionKey(req: ApprovalRequest): string {
  const i = initiatorSummary(req.initiator)
  return `d22:${req.path}:${req.scope.brokerageId ?? "platform"}:${req.subject.type}:${req.subject.id ?? "-"}:${i.kind}:${i.id ?? "-"}:${req.now.toISOString()}`
}

/**
 * PURE — no model, no I/O. The D22 decision for one request. Order:
 *   unregistered path → refuse; cross-scope → refuse; a model / manager → by tier (needs_review / hold / refuse — never allow);
 *   a person → their verified authority; a policy → only a POLICY_AUTOMATABLE path that registers it, within budget.
 */
export function decideApprovalTier(req: ApprovalRequest): ApprovalDecision {
  const spec = D22_APPROVAL_PATHS[req.path] ?? null
  const claims = Object.keys(req.suggestion?.claims ?? {}).slice(0, 20)
  const decidedAt = req.now.toISOString()
  const mk = (outcome: ApprovalOutcome, reason: string, detail: string, next: ApprovalDecision["nextTrigger"]): ApprovalDecision => ({
    outcome, reason, detail, path: req.path, act: spec?.act ?? null, tier: spec?.tier ?? null, policyRef: APPROVAL_TIER_POLICY_REF,
    scope: { brokerageId: req.scope.brokerageId ?? null, subjectOwnerUserId: req.scope.subjectOwnerUserId ?? null }, subject: { type: req.subject.type, id: req.subject.id ?? null },
    initiator: initiatorSummary(req.initiator),
    evidence: { authorityRequired: spec ? authorityText(spec.authority) : "unregistered", authoritySeen: seenText(req.initiator), suggestion: req.suggestion?.summary?.slice(0, 500) ?? null, claimsIgnored: claims },
    decidedAt,
    expiresAt: outcome === "refuse" || !spec ? null : new Date(req.now.getTime() + spec.decisionTtlMinutes * 60_000).toISOString(),
    idempotencyKey: decisionKey(req), nextTrigger: next,
  })
  if (!spec) return mk("refuse", "unregistered_path", "this act is not in the D22 table — nothing runs on an unregistered path", { kind: "none", detail: "register the path" })
  const i = req.initiator
  const human = { kind: "human" as const, detail: `a person holding ${authorityText(spec.authority)} decides` }

  // Scope. A tenant act needs its tenant; a platform act has none, and a tenant's seat never stands in for the platform.
  if (spec.scope === "tenant" && !req.scope.brokerageId) return mk("refuse", "scope_missing", "a tenant act with no verified tenant", { kind: "none", detail: "the session's tenant" })
  if (i.kind === "session_user" && spec.scope === "tenant" && i.brokerageId !== req.scope.brokerageId) return mk("refuse", "other_tenant", "the session belongs to another tenant — no cross-tenant authority", { kind: "none", detail: "none" })

  // A model or a manager: a proposal, never the decider.
  if (i.kind === "model" || i.kind === "manager") {
    const who = i.kind === "model" ? "a model's suggestion" : `a manager key (${i.managerKey})`
    if (spec.tier === "PRIVILEGED_HUMAN_CONTROLLED") return mk("needs_review", "escalated_to_authority", `${who} cannot hold ${authorityText(spec.authority)}; the proposal is escalated, nothing runs`, human)
    if (spec.tier === "POLICY_AUTOMATABLE") return mk("hold", "no_policy_for_model_initiation", `no registered policy lets ${who} start ${spec.act}; it waits for a person or its scheduled policy`, human)
    return mk("refuse", "self_service_is_the_subject_s", `${who} cannot act on someone's own record`, { kind: "none", detail: "none" })
  }

  if (i.kind === "platform_policy") {
    if (spec.tier !== "POLICY_AUTOMATABLE") return mk("refuse", spec.tier === "PRIVILEGED_HUMAN_CONTROLLED" ? "privileged_needs_a_person" : "self_service_is_the_subject_s", `${spec.act} is ${spec.tier}; no pre-approved policy is registered for it`, spec.tier === "PRIVILEGED_HUMAN_CONTROLLED" ? human : { kind: "none", detail: "none" })
    if (spec.scope !== "platform") return mk("refuse", "no_cross_tenant_admin_fallback", "a platform policy never acts inside a tenant", { kind: "none", detail: "none" })
    const pol = spec.automation.find((p) => p.key === i.policyKey && p.verifiedBy === i.verifiedBy)
    if (!pol) return mk("hold", "policy_not_registered", `policy ${i.policyKey} does not authorize ${spec.act}`, human)
    if (typeof i.units === "number" && i.units > pol.maxUnitsPerRun) return mk("hold", "over_budget", `${i.units} units exceed the policy's ${pol.maxUnitsPerRun} per run`, human)
    return mk("allow", "policy_permitted", `registered policy ${pol.key} (verified by ${pol.verifiedBy}) authorizes ${spec.act}; no second human review`, null)
  }

  // A person, in their own verified session.
  const a = spec.authority
  if (a.kind === "session_subject") {
    return req.scope.subjectOwnerUserId && req.scope.subjectOwnerUserId === i.userId
      ? mk("allow", "own_record", "the signed-in subject acts on their own record", null)
      : mk("refuse", "not_own_record", "a self-service act touches only the signed-in person's own record", { kind: "none", detail: "none" })
  }
  if (a.kind === "tenant_principal") {
    return i.principal === true
      ? mk("allow", spec.tier === "PRIVILEGED_HUMAN_CONTROLLED" ? "principal_authority" : "authorized_person", `the tenancy principal decided in their own session (${i.verifiedBy})`, null)
      : mk("refuse", "not_the_principal", "only the tenancy principal holds this authority", { kind: "none", detail: "none" })
  }
  if (i.capability !== a.capability) return mk("refuse", "capability_missing", `requires platform '${a.capability}'`, { kind: "none", detail: "none" })
  if (a.write && i.access !== "write") return mk("refuse", "read_only_access", `'${a.capability}' is read-only for this staff role — a privileged act needs write access`, { kind: "none", detail: "none" })
  return mk("allow", spec.tier === "PRIVILEGED_HUMAN_CONTROLLED" ? "platform_authority" : "authorized_person", `platform staff holding '${a.capability}' decided in their own session (${i.verifiedBy})`, null)
}

/**
 * PURE. THE RE-CHECK AT EXECUTION: a decision runs only if it is still an ALLOW, unexpired, for the same path / scope / subject /
 * initiator, AND the authority re-read now (`fresh`) still allows it. Anything else is the refusal that names why.
 */
export function recheckApprovalDecision(decision: ApprovalDecision, fresh: ApprovalRequest): ApprovalDecision {
  if (decision.outcome !== "allow") return decision
  const refuse = (reason: string, detail: string): ApprovalDecision => ({ ...decision, outcome: "refuse", reason, detail, expiresAt: null, nextTrigger: { kind: "re_evaluate", detail: "a fresh decision on the current facts" } })
  if (!decision.expiresAt || Date.parse(decision.expiresAt) <= fresh.now.getTime()) return refuse("decision_expired", `the decision expired at ${decision.expiresAt ?? "(none)"} — it never executes late`)
  const fi = initiatorSummary(fresh.initiator)
  if (fresh.path !== decision.path || (fresh.scope.brokerageId ?? null) !== decision.scope.brokerageId || fresh.subject.type !== decision.subject.type || (fresh.subject.id ?? null) !== decision.subject.id || fi.kind !== decision.initiator.kind || fi.id !== decision.initiator.id) {
    return refuse("decision_scope_changed", "the execution is not the act that was decided (path, tenant, subject or initiator differs)")
  }
  const now = decideApprovalTier(fresh)
  return now.outcome === "allow" ? decision : { ...now, idempotencyKey: decision.idempotencyKey, reason: `recheck:${now.reason}` }
}

type Db = { from: (table: string) => any }

/** The record of a PLATFORM decision / receipt (superadmin_audit_log through the platform evidence door). */
async function recordPlatform(decision: ApprovalDecision, action: string, extra: Record<string, unknown>, client?: Db): Promise<{ ok: boolean; error?: string }> {
  const { recordPlatformEvidence } = await import("@/lib/platform/staff-action-gate")
  return recordPlatformEvidence({
    actorUserId: decision.initiator.kind === "session_user" ? decision.initiator.id : null,
    actorEmail: decision.initiator.kind === "session_user" ? null : `${decision.initiator.kind}:${decision.initiator.id ?? "-"}`,
    action, targetType: "d22_platform_act", targetId: decision.subject.id,
    details: { approval: decision, idempotency_key: decision.idempotencyKey, policy_ref: decision.policyRef, ...extra },
  }, { client })
}

/** The governance block of a TENANT decision row (the approval plane — ALLOW / HOLD / DENY on the existing record). */
async function tenantGovernance(decision: ApprovalDecision): Promise<Record<string, unknown>> {
  const { governanceRecord } = await import("@/lib/kernel/action-ledger")
  return governanceRecord({
    plane: "approval", verdict: decision.outcome === "allow" ? "approved" : decision.outcome === "refuse" ? "rejected" : decision.outcome === "needs_review" ? "escalated" : "pending",
    scope: { brokerageId: decision.scope.brokerageId!, userId: decision.initiator.kind === "session_user" ? decision.initiator.id : null },
    actor: { type: decision.initiator.kind === "session_user" ? "user" : decision.initiator.kind, id: decision.initiator.id },
    entity: { type: decision.subject.type, id: decision.subject.id, version: null }, objective: decision.act ?? decision.path,
    policyConstraints: [decision.policyRef, `tier ${decision.tier ?? "unregistered"}`, `reason ${decision.reason}`], rationale: decision.detail,
    trustClass: decision.initiator.kind === "session_user" ? "authorized_human" : decision.initiator.kind === "platform_policy" ? "tenant_policy" : "model_output",
    approvalBasis: decision.outcome === "allow" ? (decision.initiator.kind === "session_user" ? "human_approval" : "policy_permitted") : null,
    expiresAt: decision.expiresAt, nextTrigger: decision.nextTrigger ?? undefined,
    evidenceRefs: [decision.idempotencyKey],
  })
}

/** The platform decisions already executed in this process (bounded; see runUnderApprovalTier). */
const EXECUTED_PLATFORM_DECISIONS = new Set<string>()

export type GovernedResult<T> =
  | { ok: true; result: T; decision: ApprovalDecision }
  | { ok: false; decision: ApprovalDecision; error: string }

/**
 * THE ONE DOOR HELPER: decide → record the decision → re-check at execution (a fresh request from `recheck`, else the same one at
 * a fresh clock) → run at most once → record the receipt with the actual result. A refusal / hold / escalation runs nothing and is
 * recorded; the caller returns `error` (plain words) to the person.
 *   platform scope — decision and receipt are superadmin_audit_log rows (`d22.approval.decided` / `d22.approval.executed`); a second
 *                    execution of the same decision is refused (claimed in process — a platform decision is consumed in the call).
 *   tenant scope   — the decision is an agent_action_ledger row on the approval plane; the run goes through withActionLedger carrying
 *                    that row as the ArbiterDecisionRef, so the existing sink re-checks tenant / office / expiry, and the ledger's
 *                    unique idempotency key makes it at-most-once.
 */
export async function runUnderApprovalTier<T>(
  req: ApprovalRequest,
  run: () => Promise<T>,
  opts: { client?: Db; recheck?: () => Promise<ApprovalRequest>; summarize?: (r: T) => Record<string, unknown>; succeeded?: (r: T) => boolean } = {},
): Promise<GovernedResult<T>> {
  const decision = decideApprovalTier(req)
  const spec = D22_APPROVAL_PATHS[req.path]
  const platform = !spec || spec.scope !== "tenant"
  const says = (d: ApprovalDecision) => `Not done — ${d.outcome === "needs_review" ? "escalated for a person with authority" : d.outcome === "hold" ? "held" : "refused"}: ${d.detail}.`

  if (platform) {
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

  // TENANT scope — the existing ledger and its sink.
  const L = await import("@/lib/kernel/action-ledger")
  const { createServiceClient } = await import("@/lib/supabase/service")
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = (opts.client ?? createServiceClient()) as any
  const governance = await tenantGovernance(decision)
  const brokerageId = decision.scope.brokerageId!
  const actor = decision.initiator.kind === "session_user" ? { type: "user" as const, userId: decision.initiator.id } : { type: "system" as const }
  const subject = { type: decision.subject.type, id: decision.subject.id }
  const domain = (spec.act.split(".")[0] || "governance")
  if (decision.outcome !== "allow") {
    await L.recordNonAction({ brokerageId, domain, decision: decision.outcome === "refuse" ? "do_nothing" : "wait", actor, subject, reasonCode: "HUMAN_REQUESTED", reasonDetail: decision.detail.slice(0, 900), idempotencyKey: `${decision.idempotencyKey}:decided`, detail: { approval: decision, governance } }, { client })
    return { ok: false, decision, error: says(decision) }
  }
  let decisionRowId: string | null = null
  await L.withActionLedger<{ id: string | null }>(
    { brokerageId, action: `${domain}.approval.decide`, actor, subject, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", idempotencyKey: `${decision.idempotencyKey}:decided`, detail: { approval: decision, governance } },
    async () => ({ id: null }),
    { settle: () => ({ status: "skipped", outcome: "approval_allow" }), replay: () => ({ id: null }) },
    { client },
  )
  const { data: drow, error: dErr } = await (client as Db).from("agent_action_ledger").select("id, brokerage_id, actor_manager_key, actor_user_id, detail").eq("idempotency_key", `${decision.idempotencyKey}:decided`).maybeSingle()
  if (dErr || !drow) return { ok: false, decision: { ...decision, outcome: "refuse", reason: "decision_not_recorded" }, error: `Not done — the decision could not be recorded (${dErr?.message ?? "no row"}), so nothing ran.` }
  decisionRowId = (drow as { id: string }).id
  const ref = L.decisionRefFromRow(drow as never)
  const fresh = opts.recheck ? await opts.recheck() : { ...req, now: new Date() }
  const re = recheckApprovalDecision(decision, fresh)
  if (re.outcome !== "allow") {
    await L.recordNonAction({ brokerageId, domain, decision: "do_nothing", actor, subject, reasonCode: "HUMAN_REQUESTED", reasonDetail: re.detail.slice(0, 900), idempotencyKey: `${decision.idempotencyKey}:recheck`, detail: { approval: re, decision_row: decisionRowId } }, { client })
    return { ok: false, decision: re, error: says(re) }
  }
  let ran = false
  let out: T | undefined
  const sinkOut = await L.withActionLedger<{ ok: boolean; error?: string }>(
    { brokerageId, action: spec.act, actor, subject, reasonCode: "HUMAN_REQUESTED", riskClass: spec.tier === "PRIVILEGED_HUMAN_CONTROLLED" ? "IRREVERSIBLE" : "LOW_RISK_WRITE",
      idempotencyKey: decision.idempotencyKey, trustClass: "authorized_human", approvalBasis: "human_approval", policyKey: null,
      sink: { decision: ref }, detail: { approval_decision_row: decisionRowId, policy_ref: decision.policyRef, idempotency_key: decision.idempotencyKey } },
    async () => { ran = true; out = await run(); return { ok: opts.succeeded ? opts.succeeded(out as T) : true } },
    { settle: (r) => ({ status: r.ok ? "executed" : "failed", outcome: r.ok ? "approval_executed" : "approval_run_failed", ...(opts.summarize && out !== undefined ? { governancePatch: { result: opts.summarize(out as T) } } : {}) }), replay: (c) => ({ ok: false, error: c.kind === "refused" ? c.error : `this decision was already ${c.kind === "replay" ? "executed" : c.kind}` }) },
    { client },
  )
  if (!ran) return { ok: false, decision: { ...decision, outcome: "refuse", reason: "sink_refused" }, error: `Not done — ${sinkOut.error ?? "the action sink refused it"}.` }
  return { ok: true, result: out as T, decision }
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
