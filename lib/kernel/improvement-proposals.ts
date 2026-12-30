// lib/kernel/improvement-proposals.ts
//
// CONTROLLED LEARNING — THE ONE PROPOSAL OBJECT (wave 104, lane 104C; m709; gap map row 20).
//
// The OS may PROPOSE improvements to itself, EVALUATE them deterministically (decision replay for
// policy / threshold, experiment-arm results for copy variants), and PROMOTE them ONLY under explicit
// authority — a tenant admin, or a governed manager whose autonomy gate allows it and whose
// authority rung covers the change. An owner-level change (authority 6) is APPROVAL_REQUIRED: a
// human promotes it or nobody does. An LLM / AI agent never promotes (LAW 4).
//
// SURVIVORS (nothing here replaces them):
//   · proposal store ........ improvement_proposals (m709; connector_healing_proposals is platform-only,
//                             strategy_recommendations is per-deal — evaluated in the migration header)
//   · evaluator (policy) .... lib/kernel/decision-replay.ts replayDecisions with a planner that runs the
//                             PROPOSED settings over the recorded decision_input snapshots
//   · evaluator (variant) ... lib/lead-pipeline/variant-winner.ts pickWinningVariant over the attributed
//                             arm results (agent_outcome_evaluations, ledger_attribution)
//   · evaluator (threshold) . lib/intelligence/predictor-learning.ts predictorTuning over the record
//   · authority ............. lib/managers/autonomy-gate.ts autonomyDecision + the authority ladder
//   · promotion (policy) .... the key's survivor writer → appendTenantPolicyVersion (mergeBrokerageSettings
//                             for settings keys, writeIsaSettings for ai_isa_settings); never a direct write
//   · promotion (variant) ... lib/campaign-sequences/copy-learning-conductor.ts retireLosingVariants
//   · rollback .............. the same writers with the previous value (= revertPolicy's rule: a NEW
//                             version, history never rewritten)
//   · evidence .............. withActionLedger (learning.proposal.promote / .rollback, policy_ref) +
//                             auditOnly kernel events
// Every read and write is tenant-scoped by the brokerageId the CALLER resolved from its session /
// verified row; a row of another tenant is simply absent.

import { pickWinningVariant, type VariantStat } from "@/lib/lead-pipeline/variant-winner"
import { predictorTuning } from "@/lib/intelligence/predictor-learning"
import { parsePolicyKey, formatPolicyRef, type PolicyActor } from "@/lib/kernel/tenant-policy"
import type { AuthorityLevel } from "@/lib/ai-isa/persona-tool-policy"
import type { AutonomyDecision } from "@/lib/managers/autonomy-gate"
// Wave 108 (lane 108G): the optimizer's bounds — the classes it may touch and the surfaces it may NEVER touch —
// are classified here, in the ONE proposal kernel, at propose / evaluate / decide / promote (whoever the actor is).
import { classifyProposalSurface, loadSelfOptimizationPolicy, OPTIMIZATION_CLASS_AUTHORITY, type SurfaceVerdict, type OptimizationEvalDeps, type OptimizationClass } from "@/lib/kernel/self-optimization"

// Wave 106 (lane 106A, m721 — additive widening): `allocation` = a RESOURCE ALLOCATION recommendation
// (lib/kernel/resource-allocation.ts — lead assignment / marketing budget) a human approves; proposer
// `resource_allocation`. scripts/check-vocabulary-guard.ts mirrors both constants against the CHECK.
// Wave 107 (107F, m726 — additive widening, superset of m721): `strategy` = a STRATEGY LEARNING finding
// (lib/intelligence/strategy-learning.ts runStrategyLearning — "Strategy B works platform-wide, but A works better
// for this brokerage"), proposer `strategy_learning`; a human approves (authority 6).
// Wave 108 (108F, m731 — additive widening, superset of m726): `experiment` = a manager-proposed EXPERIMENT
// (lib/kernel/experiment-pipeline.ts — hypothesis, metric, cohort, duration, budget, class), proposer
// `experimentation`. PROPOSED → EVALUATED (historical replay + policy/risk + budget) → APPROVED (= RUNNING:
// a human, or the system for a class the tenant made autonomous) → PROMOTED (the winning arm is ADOPTED) /
// REJECTED (control held, no lift, or too little sample at the end).
// Wave 138 (138C, m744 — additive widening, superset of m732): `law_rule` = a drafted federal / state law rule the
// LAW-RULE HEALING loop (lib/kernel/law-rule-healing.ts) could NOT auto-enable — it loosens a rule, touches money, or
// is ambiguous — proposer `law_rule_healing`. Owner-level (authority 6): the compliance officer (a human on the
// tenant admin roster) decides; promotion writes the rule through applyLawRuleProposal.
export const PROPOSAL_SUBJECT_KINDS = ["policy", "prompt", "variant", "threshold", "allocation", "strategy", "experiment", "law_rule"] as const
export type ProposalSubjectKind = (typeof PROPOSAL_SUBJECT_KINDS)[number]

export const PROPOSAL_STATUSES = ["PROPOSED", "EVALUATED", "APPROVED", "REJECTED", "PROMOTED", "ROLLED_BACK"] as const
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]

// media_intelligence (wave 106C, m719 widens the m709 CHECK — APPLIED LIVE 2026-10-06; before it a media
// proposal's insert is refused by the live CHECK and learnFromPerformance reports it, never silently).
// team_optimization (wave 108G, m732 — additive superset of m726): a SELF-OPTIMIZING MANAGER TEAM's co-proposal
// (lib/kernel/self-optimization.ts runTeamOptimizationCycle); every such row carries proposed_change.optimization.
export const PROPOSERS = ["copy_learning", "predictor_learning", "prompt_calibrator", "outcome_autopsy", "human", "media_intelligence", "resource_allocation", "strategy_learning", "team_optimization", "experimentation", "law_rule_healing"] as const
// experimentation (wave 108F, m731): a manager-proposed EXPERIMENT (lib/kernel/autonomy-budgets.ts / experiments pipeline).
export type Proposer = (typeof PROPOSERS)[number]

/** The state machine (m709 CHECK is the vocabulary; this is the order). */
export const PROPOSAL_TRANSITIONS: Readonly<Record<ProposalStatus, readonly ProposalStatus[]>> = Object.freeze({
  PROPOSED: ["EVALUATED", "REJECTED"],
  EVALUATED: ["APPROVED", "REJECTED"],
  APPROVED: ["PROMOTED", "REJECTED"],
  REJECTED: [],
  PROMOTED: ["ROLLED_BACK"],
  ROLLED_BACK: [],
})

/** A proposal in one of these states is OPEN — a learner re-proposing the same subject finds it. */
export const OPEN_STATUSES: readonly ProposalStatus[] = ["PROPOSED", "EVALUATED", "APPROVED"]

/** Consequential actions need human approval (AUTHORITY_LEVEL_LABELS[6]). */
export const OWNER_AUTHORITY_LEVEL: AuthorityLevel = 6

/** The rung a NON-human promoter needs per subject kind. Policy and prompt are owner-level. */
export const PROPOSAL_AUTHORITY: Readonly<Record<ProposalSubjectKind, AuthorityLevel>> = Object.freeze({
  variant: 4,
  threshold: 4,
  policy: OWNER_AUTHORITY_LEVEL,
  prompt: OWNER_AUTHORITY_LEVEL,
  // "Not automatically at first. Recommendation mode first." (owner, wave 106) — a human, always.
  allocation: OWNER_AUTHORITY_LEVEL,
  // 107F: a strategy finding is a recommendation — the strategy engine's activations (107E) apply a choice.
  strategy: OWNER_AUTHORITY_LEVEL,
  // 108F: an experiment deploys / adopts at rung 4 ONLY for a class the tenant listed in
  // experiments.autonomous_classes (the human-set grant); every other class waits for a human.
  experiment: 4,
  // 138C: compliance boundaries are never relaxed (or newly enforced) without a human — always the compliance officer.
  law_rule: OWNER_AUTHORITY_LEVEL,
})

export type EvaluationVerdict = "pass" | "fail" | "inconclusive"
export type Evaluator = "decision_replay" | "experiment_arms" | "predictor_record" | "reasoning_spend_replay" | "experience_attribution" | "provider_reliability" | "deadline_outcomes" | "experiment_replay" | "none"

export interface ProposalEvaluation {
  evaluator: Evaluator
  verdict: EvaluationVerdict
  /** agreement rate / winner rate / predictor accuracy — null when nothing was measurable. */
  score: number | null
  why: string
  detail: Record<string, unknown>
  /** Written by promotion: what the writer replaced (rollback re-applies it) and who wrote it. */
  promotion?: { writer: string; previous: unknown; loserIds?: string[]; /** 108G: the patched fields' prior values (rollback restores only these). */ previousFields?: Record<string, unknown> }
}

export interface ImprovementProposalRow {
  id: string
  brokerage_id: string
  subject_kind: ProposalSubjectKind
  subject_key: string
  proposer: Proposer
  proposed_change: Record<string, unknown>
  evidence_refs: unknown[]
  status: ProposalStatus
  evaluation: ProposalEvaluation | null
  evaluated_at: string | null
  authority_required: AuthorityLevel
  decided_by: string | null
  decided_at: string | null
  decision_reason: string | null
  policy_version_ref: string | null
  promoted_at: string | null
  rolled_back_at: string | null
  rollback_policy_version_ref: string | null
  created_at: string
  updated_at: string
}

// (the column list is written out literally at each .select so the readerless-writes sweep can see every column — wave 102 lesson 5)
const MISSING_TABLE = new Set(["42P01", "PGRST205"])
type Svc = { from: (t: string) => any }

/** Who proposes / decides / promotes — the ledger actor vocabulary (m687). `agent` = an AI agent, never promotes. */
export interface ProposalActor {
  type: "user" | "manager" | "system" | "agent"
  userId?: string | null
  managerKey?: string | null
  /** For a `user`: the SESSION role is on the tenant admin roster (TENANT_ADMIN_USER_TYPES via isTenantAdminGrantRole). */
  isTenantAdmin?: boolean
  /** For a `user`: the SESSION's users.user_type (wave 144I). Required to APPROVE a proposal whose
   *  proposed_change.requires_compliance is true — only VOCABULARY_COMPLIANCE_APPROVER_USER_TYPES may (fail closed when absent). */
  userType?: string | null
  /** For a `user`: the SESSION carries a platform_role (requirePlatformStaff). Only they change a shared state rule. */
  platformStaff?: boolean
  reason?: string | null
}

/** What a NON-human promoter brings to the gate: its ladder rung and the autonomy gate's verdict. */
export interface PromotionGate {
  actorAuthority: AuthorityLevel | null
  autonomy: AutonomyDecision | null
}

export function canTransition(from: ProposalStatus, to: ProposalStatus): boolean {
  return PROPOSAL_TRANSITIONS[from]?.includes(to) ?? false
}

// ── WAVE 146 (lane 146G, owner ruling 14) — SAFE ADAPTATION vs CONSEQUENTIAL CHANGE ─────────────────
// "Managers should be allowed to change policies if they align with the business process and can heal the
// playbook; code edits stay governed." ONE rule, stated once, over the rails that already carry each change —
// nothing here is a new approval system (LAW 1/2):
//   · SAFE operational adaptation — a manager may PROPOSE and APPLY it within its authority, with evidence:
//     the optimization classes + variant / threshold / experiment proposals on THIS kernel (rung 4, the
//     tenant's human-set autonomous list, the autonomy gate, withActionLedger), and the declared self-healing
//     playbooks (lib/kernel/self-healing.ts: hard gate, healing policy, validated selection, verified outcome).
//   · CONSEQUENTIAL change — a manager may only PROPOSE it; a HUMAN approves, the change is VERSIONED, TESTED
//     and its DEPLOYMENT is human-authorized (CHANGE_CONTROL_REQUIREMENTS). Production source, credentials,
//     destructive schema and RLS / security have NO runtime writer at all — a manager's diagnosis of one becomes
//     a change request for platform staff (self-healing.ts openChangeRequest), never an action.
// The class is DERIVED from the change itself (classifyGovernedChange), never from the row's stored
// authority_required — a row written with a low rung by another path cannot smuggle a consequential change
// past promotionDecision. Anything not on the safe list is consequential (fail closed: "unlisted").

/** Ruling 14's SAFE list, in its own words. */
export const SAFE_ADAPTATION_CLASSES = ["playbook_parameters", "provider_failover", "retry", "notification_routing", "content_channel_selection", "self_healing_repair"] as const
/** Ruling 14's CONSEQUENTIAL list, in its own words. */
export const CONSEQUENTIAL_CHANGE_CLASSES = ["financial_calculation", "legal_compliance", "rls_security", "tenant_authority", "production_source_edit", "credentials", "destructive_schema", "money_movement"] as const
export type SafeAdaptationClass = (typeof SAFE_ADAPTATION_CLASSES)[number]
export type ConsequentialChangeClass = (typeof CONSEQUENTIAL_CHANGE_CLASSES)[number]
/** `unlisted` = on neither list — treated as CONSEQUENTIAL (a human decides). */
export type GovernedChangeClass = SafeAdaptationClass | ConsequentialChangeClass | "unlisted"

/** What every CONSEQUENTIAL change needs before it is live (ruling 14). */
export const CHANGE_CONTROL_REQUIREMENTS = ["human_approval", "versioned_change", "tests", "deployment_authorization"] as const
export type ChangeControlRequirement = (typeof CHANGE_CONTROL_REQUIREMENTS)[number]
/** How each requirement is met on the survivors (printed on every change request — never a promise of a new system). */
export const CHANGE_CONTROL_HOW: Readonly<Record<ChangeControlRequirement, string>> = Object.freeze({
  human_approval: "a human decides: the tenant admin roster (decideProposal) for tenant policy, a compliance approver for a compliance-scoped change, platform staff (approveProposalAction, applied_by = a user id, never 'auto') for a change request",
  versioned_change: "the change is a version: tenant policy through appendTenantPolicyVersion (tenant_policy_versions, append-only, revert = a NEW version); code / schema / RLS as a reviewed commit or a migration file WRITTEN, NOT APPLIED until the integrator applies it",
  tests: "the owning domain's proofs and the full guard chain exits 0 before the change ships; a tenant policy change is evaluated deterministically first (evaluateImprovement)",
  deployment_authorization: "a human-authorized deploy (CI build green) — no manager, healer or runtime path deploys, commits or applies a migration",
})

export interface GovernedChangeClassDef {
  label: string
  verdict: "safe" | "consequential"
  /** The survivor rail that carries (safe) or holds for a human (consequential) this class — `file symbol`. */
  rail: string
}

/** @proofSeam scripts/manager-governance-change-guard.ts proves each rail's symbol exists in its file (stripped). */
export const GOVERNED_CHANGE_CLASSES: Readonly<Record<SafeAdaptationClass | ConsequentialChangeClass, GovernedChangeClassDef>> = Object.freeze({
  playbook_parameters: { label: "Approved playbook parameters", verdict: "safe", rail: "lib/kernel/self-optimization.ts OPTIMIZATION_CLASS_DEFS" },
  provider_failover: { label: "Provider failover", verdict: "safe", rail: "lib/ai-isa/property-lookup-rail.ts routeCapability" },
  retry: { label: "Retry", verdict: "safe", rail: "lib/kernel/os-health.ts decideRecovery" },
  notification_routing: { label: "Notification routing (hand the incident to its accountable owner)", verdict: "safe", rail: "lib/kernel/self-healing.ts notify_owner_manager" },
  content_channel_selection: { label: "Content / channel selection", verdict: "safe", rail: "lib/kernel/experiment-pipeline.ts EXPERIMENT_CLASSES" },
  self_healing_repair: { label: "Approved self-healing repair", verdict: "safe", rail: "lib/kernel/self-healing.ts validatePlaybookSelection" },
  financial_calculation: { label: "Financial calculation", verdict: "consequential", rail: "lib/kernel/self-optimization.ts financial_rule" },
  legal_compliance: { label: "Legal / compliance", verdict: "consequential", rail: "lib/kernel/law-rule-healing.ts applyLawRuleProposal" },
  rls_security: { label: "RLS / security", verdict: "consequential", rail: "lib/kernel/self-healing.ts classifyForbidden" },
  tenant_authority: { label: "Tenant authority", verdict: "consequential", rail: "lib/kernel/self-optimization.ts authority_policy" },
  production_source_edit: { label: "Production source edit", verdict: "consequential", rail: "lib/kernel/self-healing.ts openChangeRequest" },
  credentials: { label: "Credentials", verdict: "consequential", rail: "lib/kernel/self-healing.ts refresh_token_prompt" },
  destructive_schema: { label: "Destructive schema", verdict: "consequential", rail: "lib/kernel/self-healing.ts data_deletion" },
  money_movement: { label: "Money movement", verdict: "consequential", rail: "lib/kernel/os-health.ts halt_and_route_finance" },
})

/** Each SELF-OPTIMIZATION class → the ruling-14 safe class it is an instance of (typed over the class list). */
const OPTIMIZATION_SAFE_CLASS: Readonly<Record<OptimizationClass, SafeAdaptationClass>> = Object.freeze({
  campaign_sequencing: "content_channel_selection",
  creative_choice: "content_channel_selection",
  education_intervention: "content_channel_selection",
  property_recommendation: "content_channel_selection",
  followup_timing: "playbook_parameters",
  model_routing: "playbook_parameters",
  transaction_reminder_timing: "playbook_parameters",
  provider_selection: "provider_failover",
})

export interface GovernedChangeVerdict {
  class: GovernedChangeClass
  verdict: "safe" | "consequential"
  /** safe → a governed manager may apply it within its authority; consequential → it proposes, a human decides. */
  managerMay: "apply_within_authority" | "propose_only"
  /** consequential only — what must happen before it is live. */
  changeControl: readonly ChangeControlRequirement[]
  reason: string
}

/** PURE — the verdict for a class (one constructor, so safe / consequential can never disagree with the table). */
export function governedChangeVerdict(cls: GovernedChangeClass, reason: string): GovernedChangeVerdict {
  const safe = cls !== "unlisted" && GOVERNED_CHANGE_CLASSES[cls].verdict === "safe"
  return safe
    ? { class: cls, verdict: "safe", managerMay: "apply_within_authority", changeControl: [], reason }
    : { class: cls, verdict: "consequential", managerMay: "propose_only", changeControl: CHANGE_CONTROL_REQUIREMENTS, reason }
}

const CONSEQUENTIAL_SURFACE_KEYS: ReadonlyArray<{ re: RegExp; cls: ConsequentialChangeClass; why: string }> = [
  { re: /(^|[.:])[a-z_]*(entitlements?|plan_tier|plan_limits?|feature_flags?|seat_(?:limit|cap)s?|quotas?|overages?)[a-z_]*([.:]|$)/i, cls: "financial_calculation", why: "an entitlement (the plan's priced terms) — platform staff / billing set it" },
  { re: /(^|[.:])[a-z_]*(visibility|office_scope|location_scope|tenant_scope|data_sharing|row_level|rls)[a-z_]*([.:]|$)/i, cls: "rls_security", why: "tenant visibility (who may see which rows) — a human decides" },
  { re: /(^|[.:])[a-z_]*(migrations?|schema|ddl)[a-z_]*([.:]|$)/i, cls: "production_source_edit", why: "a schema change — a reviewed migration file the integrator applies, never a runtime write" },
  { re: /(^|[.:])[a-z_]*(legal_terms?|terms_of_service|disclosures?|consent_text|licen[cs]e_terms?)[a-z_]*([.:]|$)/i, cls: "legal_compliance", why: "legal terms — verbatim legal text, a compliance approver decides" },
]

/** PURE — the named consequential surface a change touches (subject key, patch field names, change kind), or null. */
function namedConsequentialSurface(subjectKey: string, change: Record<string, unknown>): { cls: ConsequentialChangeClass; reason: string } | null {
  const patch = change.patch && typeof change.patch === "object" && !Array.isArray(change.patch) ? Object.keys(change.patch as Record<string, unknown>) : []
  const keys = [subjectKey, ...patch.map((k) => `${subjectKey}.${k}`), typeof change.kind === "string" ? change.kind : ""].filter(Boolean)
  for (const s of CONSEQUENTIAL_SURFACE_KEYS) {
    const hit = keys.find((k) => s.re.test(k))
    if (hit) return { cls: s.cls, reason: `${hit} is ${s.why}` }
  }
  return null
}

/**
 * PURE — WHICH ruling-14 class is this proposed change? Derived from the change (its surface, kind and payload),
 * never from the stored authority. Safe only when it is provably on the safe list: a self-optimization class
 * (its allowed fields only), a sequence / media variant, a predictor threshold, or an experiment (whose spend is
 * the human-set experiment envelope). Every forbidden surface, every law rule / allocation / strategy / prompt,
 * every compliance-scoped change and every whole-policy edit is consequential.
 */
export function classifyGovernedChange(row: { subject_kind: string; subject_key: string; proposer?: string | null; proposed_change: Record<string, unknown> | null }): GovernedChangeVerdict {
  const change = row.proposed_change ?? {}
  if (change.requires_compliance === true) return governedChangeVerdict("legal_compliance", "a compliance-scoped change (requires_compliance) — a human compliance approver decides")
  const surf = classifyProposalSurface(row)
  if (surf.scope === "forbidden") {
    const cls: GovernedChangeClass = surf.surface === "financial_rule" ? "financial_calculation" : surf.surface === "compliance_boundary" ? "legal_compliance" : surf.surface === "authority_policy" ? "tenant_authority" : "unlisted"
    return governedChangeVerdict(cls, `forbidden surface ${surf.surface}: ${surf.reason}`)
  }
  if (surf.scope === "optimizable") return governedChangeVerdict(OPTIMIZATION_SAFE_CLASS[surf.class], `optimization class ${surf.class} (allowed fields only: ${surf.paths.join(", ")})`)
  // Wave 150 (lane 150BAA) — the directive's "never silently alter" surfaces that had no NAMED class here (they were
  // already consequential as `unlisted`, fail closed): the refusal now says WHICH boundary it holds. Read over the
  // subject key, the patch's field names and the change kind — never the stored authority.
  const named = namedConsequentialSurface(row.subject_key, change)
  if (named) return governedChangeVerdict(named.cls, named.reason)
  switch (row.subject_kind) {
    case "variant": return governedChangeVerdict("content_channel_selection", `a ${row.subject_key.split(":")[0]} variant — the measured winner is selected`)
    case "experiment": return governedChangeVerdict("content_channel_selection", "an experiment adopts a measured arm; its spend is the human-set experiment envelope")
    case "threshold": return governedChangeVerdict("playbook_parameters", "a predictor threshold re-derived from the record")
    case "law_rule": return governedChangeVerdict("legal_compliance", "a federal / state law rule — the compliance officer decides")
    case "allocation": return String(change.kind ?? "") === "lead_assignment"
      ? governedChangeVerdict("tenant_authority", "who receives a lead is the brokerage's authority — a human decides")
      : governedChangeVerdict("money_movement", "a marketing budget allocation moves spend — a human decides")
    default: return governedChangeVerdict("unlisted", `a ${row.subject_kind} change is not on ruling 14's safe list — consequential by default; a human decides`)
  }
}

// ── PURE: the promotion decision ────────────────────────────────────────────────────────────

/**
 * PURE — may THIS actor promote THIS proposal? The same rule gates a manager's auto-approval.
 *   · only an APPROVED proposal promotes (the caller passes the status it is deciding AS);
 *   · an AI agent never promotes (LAW 4 — the LLM proposes, authority decides);
 *   · a failed evaluation never promotes, whoever asks;
 *   · a human promotes only from the tenant admin roster;
 *   · a manager / the system promotes only a PASSED evaluation, below owner level, with a rung that
 *     covers the change, and only when the autonomy gate allows — anything else is APPROVAL_REQUIRED.
 */
export function promotionDecision(input: {
  status: ProposalStatus
  verdict: EvaluationVerdict | null
  authorityRequired: AuthorityLevel
  actor: ProposalActor
  gate?: PromotionGate | null
  /** Wave 108G — the proposal's surface (classifyProposalSurface) and, for a non-human promoter of an
   *  optimization, the tenant's autonomous class list (policy key self_optimization; null = unread → none). */
  optimization?: { surface: SurfaceVerdict; autonomousClasses?: readonly string[] | null } | null
  /** Wave 146 (146G, ruling 14) — the change's class, derived by classifyGovernedChange from the ROW (the kernel's
   *  own doors always pass it). A consequential class is never promoted by a manager / the system, whatever the
   *  stored authority_required says. Absent = a pure caller that judges authority only (unchanged rule). */
  governedChange?: GovernedChangeVerdict | null
}): { allow: boolean; reason: string } {
  if (input.status !== "APPROVED") return { allow: false, reason: `proposal is ${input.status} — only an APPROVED proposal promotes` }
  // A FORBIDDEN SURFACE is refused for EVERY actor — a human approving it does not make it optimizable.
  const surf = input.optimization?.surface ?? null
  if (surf?.scope === "forbidden") return { allow: false, reason: `forbidden surface ${surf.surface}: ${surf.reason}` }
  if (input.actor.type === "agent") return { allow: false, reason: "an AI agent never promotes a change to the OS (LAW 4) — a human or a governed manager decides" }
  if (input.verdict === "fail") return { allow: false, reason: "the evaluation FAILED — a failed proposal is never promoted" }
  if (input.actor.type !== "user" && input.governedChange?.verdict === "consequential") {
    return { allow: false, reason: `ruling 14: ${input.governedChange.class} is a CONSEQUENTIAL change — a manager proposes it, a human approves it (${CHANGE_CONTROL_REQUIREMENTS.join(", ")}); APPROVAL_REQUIRED` }
  }
  if (surf?.scope === "optimizable" && input.actor.type !== "user" && !(input.optimization?.autonomousClasses ?? []).includes(surf.class)) {
    return { allow: false, reason: `${surf.class} is not on this brokerage's autonomous optimization list — APPROVAL_REQUIRED: a human promotes it` }
  }
  if (input.actor.type === "user") {
    return input.actor.isTenantAdmin
      ? { allow: true, reason: "tenant admin (human authority)" }
      : { allow: false, reason: "only a broker, owner, admin, team lead or compliance officer promotes a proposal" }
  }
  if (input.verdict !== "pass") return { allow: false, reason: "the evaluation is inconclusive — APPROVAL_REQUIRED: a human decides" }
  if (input.authorityRequired >= OWNER_AUTHORITY_LEVEL) return { allow: false, reason: "owner-level change — APPROVAL_REQUIRED: a human promotes it" }
  const rung = input.gate?.actorAuthority ?? null
  if (rung === null || rung < input.authorityRequired) {
    return { allow: false, reason: `${input.actor.managerKey ?? input.actor.type} is at authority level ${rung ?? "unknown"} — this change needs level ${input.authorityRequired}; APPROVAL_REQUIRED` }
  }
  const auto = input.gate?.autonomy ?? null
  if (auto && !auto.allow) return { allow: false, reason: auto.reason ?? "autonomy gate held the promotion — APPROVAL_REQUIRED" }
  return { allow: true, reason: `${input.actor.managerKey ?? input.actor.type} at level ${rung} under the autonomy gate` }
}

// ── PURE-ish: the deterministic evaluators (LLM never scores) ───────────────────────────────

const REPLAYABLE_ISA_FIELDS = ["blocked_lifecycle_states", "max_touches_lead", "touch_interval_days", "lead_allowed_channels"] as const

/**
 * WAVE 144 (lane 144A Outside-lane 4, applied by 144I) — the deterministic re-validation of an
 * ADAPTIVE-VOCABULARY policy proposal (adaptive_vocabulary / coming_soon_policy) at EVALUATION, whatever door
 * raised it. The validators are lane 144A's (lib/compliance/adaptive-vocabulary.ts validateVocabularyChange,
 * lib/compliance/coming-soon-policy.ts validateComingSoonPolicyReport) — never a second copy of their rules.
 * FAIL: a change that no longer validates against the LIVE vocabulary, a patch that writes anything but the
 * change it describes (an attestation is never proposed — it is written by vocabulary-healing.ts alone), or a
 * stored requires_compliance that disagrees with the re-validation (a state-scoped change cannot dodge the
 * compliance approver). A refused live read FAILS closed. A valid change is inconclusive: a human decides.
 */
async function evaluateVocabularyPolicyProposal(
  svc: Svc,
  row: Pick<ImprovementProposalRow, "brokerage_id" | "subject_key">,
  change: Record<string, unknown>,
): Promise<ProposalEvaluation> {
  const fail = (why: string, detail: Record<string, unknown> = {}): ProposalEvaluation => ({ evaluator: "none", verdict: "fail", score: null, why, detail })
  const patch = (change.patch ?? null) as Record<string, unknown> | null
  if (!patch || typeof patch !== "object" || Array.isArray(patch) || Object.keys(patch).length === 0) return fail(`a ${row.subject_key} proposal carries no patch — refused`)
  if (row.subject_key === "adaptive_vocabulary") {
    const { validateVocabularyChange, loadTenantVocabulary } = await import("@/lib/compliance/adaptive-vocabulary")
    const vc = change.vocabulary_change as Parameters<typeof validateVocabularyChange>[0] | undefined
    if (!vc || typeof vc !== "object" || typeof vc.op !== "string" || typeof vc.dimension !== "string") return fail("a vocabulary proposal carries no vocabulary_change — refused")
    const live = await loadTenantVocabulary(svc, row.brokerage_id)
    if (!live.ok) return fail(`re-validation could not read the live vocabulary (${live.error}) — refused, never promoted unvalidated`)
    const v = validateVocabularyChange(vc, live.vocabulary)
    if (!v.ok) return fail(`re-validated against the live vocabulary: ${v.errors.join("; ")}`, { errors: v.errors, warnings: v.warnings })
    const allowed = new Set(["terms", "aliases", "labels", "deactivations"])
    const stray = Object.keys(patch).filter((k) => !allowed.has(k))
    if (stray.length) return fail(`the patch writes ${stray.join(", ")} — a vocabulary change writes terms / aliases / labels / deactivations only (an attestation is never proposed)`)
    const foreign = Object.values(patch).flatMap((m) => Object.keys((m ?? {}) as Record<string, unknown>)).filter((id) => !id.startsWith(`${vc.dimension}:`))
    if (foreign.length) return fail(`the patch touches entries outside the ${vc.dimension} vocabulary it describes: ${foreign.slice(0, 5).join(", ")}`)
    if ((change.requires_compliance === true) !== v.requiresCompliance) return fail(`requires_compliance is stored ${change.requires_compliance === true} but the change is ${v.requiresCompliance ? "state-scoped (a compliance approver decides)" : "not state-scoped"} — refused`)
    return { evaluator: "none", verdict: "inconclusive", score: null, why: `re-validated against the live vocabulary (${vc.op} ${vc.dimension}) — ${v.requiresCompliance ? "a compliance approver decides" : "a human decides"}`, detail: { warnings: v.warnings, requiresCompliance: v.requiresCompliance } }
  }
  // coming_soon_policy — the stored entry is re-derived from the rule as reported; the patch must be exactly it.
  const { validateComingSoonPolicyReport } = await import("@/lib/compliance/coming-soon-policy")
  type Entry = { mls_slug: string; mls_name: string; state_codes: string[]; permitted: boolean; max_days: number | null; showings_permitted: boolean; mls_submission_within_business_days: number | null; source: { url: string; rule_ref: string; title: string | null } }
  const e = change.coming_soon_entry as Entry | undefined
  if (!e || typeof e !== "object" || typeof e.mls_slug !== "string" || !e.source) return fail("a coming-soon proposal carries no coming_soon_entry — refused")
  const v = validateComingSoonPolicyReport({
    mlsName: e.mls_name, stateCodes: e.state_codes, permitted: e.permitted, maxDays: e.max_days, showingsPermitted: e.showings_permitted,
    mlsSubmissionWithinBusinessDays: e.mls_submission_within_business_days, sourceUrl: e.source.url, ruleRef: e.source.rule_ref, sourceTitle: e.source.title,
  }, new Date().toISOString())
  if (!v.ok) return fail(`re-validated the MLS rule: ${v.errors.join("; ")}`, { errors: v.errors })
  if (v.entry.mls_slug !== e.mls_slug) return fail(`the entry's slug ${e.mls_slug} is not the MLS it names (${v.entry.mls_slug})`)
  const mls = (patch.mls ?? null) as Record<string, unknown> | null
  if (Object.keys(patch).length !== 1 || !mls || Object.keys(mls).length !== 1 || JSON.stringify(mls[e.mls_slug]) !== JSON.stringify(e)) return fail("the patch is not exactly { mls: { <slug>: the stored entry } } — refused")
  if (change.requires_compliance !== true) return fail("an MLS coming-soon rule always needs a compliance approver — requires_compliance must be true")
  return { evaluator: "none", verdict: "inconclusive", score: null, why: `re-validated the MLS coming-soon rule (${e.mls_name}) — a compliance approver decides`, detail: {} }
}

/**
 * Score a proposal from its evidence — deterministic, no model call.
 * @proofSeam exported so scripts/controlled-learning-guard.ts scores fixtures directly.
 */
export async function evaluateImprovement(
  svc: Svc,
  row: Pick<ImprovementProposalRow, "brokerage_id" | "subject_kind" | "subject_key" | "proposed_change">,
  opts: { now?: Date; replaySinceDays?: number; /** @proofSeam the proof injects a replay report carrying attributed outcomes */ replay?: typeof import("@/lib/kernel/decision-replay").replayDecisions; experienceStats?: OptimizationEvalDeps["experienceStats"] } = {},
): Promise<ProposalEvaluation> {
  const change = row.proposed_change ?? {}
  // Wave 108G: a forbidden surface FAILS evaluation (→ REJECTED); an optimizable class whose evaluator lives in
  // self-optimization.ts is re-measured there; the rest fall through to the survivor evaluators below.
  const surf = classifyProposalSurface({ ...row, proposer: (row as { proposer?: string | null }).proposer ?? null })
  if (surf.scope === "forbidden") return { evaluator: "none", verdict: "fail", score: null, why: `forbidden surface ${surf.surface}: ${surf.reason}`, detail: { paths: surf.paths } }
  if (surf.scope === "optimizable" && (surf.class === "model_routing" || surf.class === "education_intervention" || surf.class === "property_recommendation" || surf.class === "provider_selection" || surf.class === "transaction_reminder_timing")) {
    const { evaluateOptimizationClass } = await import("@/lib/kernel/self-optimization")
    return evaluateOptimizationClass(svc, row, surf.class, { now: opts.now, experienceStats: opts.experienceStats })
  }
  switch (row.subject_kind) {
    case "variant": {
      const stats = Array.isArray(change.stats) ? (change.stats as VariantStat[]) : []
      const winner = pickWinningVariant(stats)
      const proposed = typeof change.winner === "string" ? change.winner : null
      if (!winner.winner) return { evaluator: "experiment_arms", verdict: "fail", score: null, why: `no clear winner in the arm results (${winner.reason ?? "sample / margin gate"})`, detail: { stats, winner } }
      if (winner.winner !== proposed) return { evaluator: "experiment_arms", verdict: "fail", score: winner.winnerRate ?? null, why: `the arm results name '${winner.winner}', not the proposed '${proposed}'`, detail: { stats, winner } }
      return { evaluator: "experiment_arms", verdict: "pass", score: winner.winnerRate ?? null, why: `'${winner.winner}' wins at ${((winner.winnerRate ?? 0) * 100).toFixed(1)}% reply over ${stats.map((s) => s.sent).reduce((a, b) => a + b, 0)} sends`, detail: { stats, winner } }
    }
    case "threshold": {
      const rec = (change.record ?? {}) as { wins?: number; losses?: number }
      const tuning = predictorTuning(Number(rec.wins ?? 0), Number(rec.losses ?? 0))
      if (tuning.confidence === "unproven") return { evaluator: "predictor_record", verdict: "inconclusive", score: tuning.accuracy, why: tuning.why, detail: { tuning } }
      const same = tuning.requireStrongest === change.requireStrongest && tuning.thresholdMultiplier === change.thresholdMultiplier
      return same
        ? { evaluator: "predictor_record", verdict: "pass", score: tuning.accuracy, why: `the record supports it — ${tuning.why}`, detail: { tuning } }
        : { evaluator: "predictor_record", verdict: "fail", score: tuning.accuracy, why: `the record says ${tuning.confidence} (×${tuning.thresholdMultiplier}, strongest=${tuning.requireStrongest}), not the proposed ×${change.thresholdMultiplier}/strongest=${change.requireStrongest}`, detail: { tuning } }
    }
    case "policy": {
      const policyKey = parsePolicyKey(row.subject_key)
      if (!policyKey) return { evaluator: "none", verdict: "fail", score: null, why: `"${row.subject_key}" is not a registered tenant policy key`, detail: {} }
      // WAVE 144 (lane 144A Outside-lane 4, applied by 144I): the two ADAPTIVE-VOCABULARY keys are re-validated
      // here, against the LIVE tenant vocabulary, on EVERY path — not only on the required-documents settings door.
      // The generic Manager Trust panel used to evaluate them as "a human decides" with no re-check, so a change
      // that no longer validates (a label now taken, a target since deactivated, an uncited state rule) could
      // reach promotion. Errors → verdict fail (→ REJECTED); a valid change stays inconclusive — a human decides.
      if (policyKey.kind === "settings" && (row.subject_key === "adaptive_vocabulary" || row.subject_key === "coming_soon_policy")) {
        return evaluateVocabularyPolicyProposal(svc, row, change)
      }
      if (policyKey.kind !== "isa") return { evaluator: "none", verdict: "inconclusive", score: null, why: `no deterministic replay exists for ${policyKey.kind} policy ${row.subject_key} — a human decides`, detail: { kind: policyKey.kind } }
      const patch: Record<string, unknown> = {}
      for (const f of REPLAYABLE_ISA_FIELDS) if (f in change) patch[f] = change[f]
      if (Object.keys(patch).length === 0) return { evaluator: "none", verdict: "inconclusive", score: null, why: "none of the proposed ISA fields drive the recorded decisions (replayable: blocked_lifecycle_states, max_touches_lead, touch_interval_days, lead_allowed_channels) — a human decides", detail: {} }
      const now = opts.now ?? new Date()
      const since = new Date(now.getTime() - (opts.replaySinceDays ?? 90) * 86_400_000).toISOString()
      const replayDecisions = opts.replay ?? (await import("@/lib/kernel/decision-replay")).replayDecisions
      const { planFromDecisionInput } = await import("@/lib/ai-isa/lead-action-plan")
      const res = await replayDecisions({ brokerageId: row.brokerage_id, since, until: now.toISOString() }, {
        client: svc,
        planner: (snap) => {
          const patched = snap.core ? { ...snap, core: { ...snap.core, settings: { ...snap.core.settings, ...patch } } } : snap
          const p = planFromDecisionInput(patched as typeof snap)
          return p ? { reasonCode: p.reasonCode, action: p.action } : null
        },
      })
      if (!res.ok) return { evaluator: "decision_replay", verdict: "inconclusive", score: null, why: `replay refused: ${res.error}`, detail: {} }
      const r = res.report
      if (r.replayed === 0) return { evaluator: "decision_replay", verdict: "inconclusive", score: null, why: `nothing replayable in the window (examined ${r.examined}, no snapshot ${r.unreplayable.noSnapshot})`, detail: { examined: r.examined, unreplayable: r.unreplayable } }
      const earnedCents = r.disagreements.reduce((s, d) => s + d.outcomes.reduce((t, o) => t + (o.cents > 0 ? o.cents : 0), 0), 0)
      const earnedChanged = r.disagreements.filter((d) => d.outcomes.some((o) => o.cents > 0)).length
      const detail = { replayed: r.replayed, agreements: r.agreements, disagreements: r.disagreements.length, earnedChanged, earnedCents, byReasonCode: r.byReasonCode, attributionError: res.attributionError }
      if (earnedChanged > 0) return { evaluator: "decision_replay", verdict: "fail", score: r.agreementRate, why: `would change ${earnedChanged} decision(s) that earned $${(earnedCents / 100).toFixed(2)} (attributed) — refused`, detail }
      return { evaluator: "decision_replay", verdict: "pass", score: r.agreementRate, why: `replayed ${r.replayed}: ${r.agreements} unchanged, ${r.disagreements.length} would change, none of them earned`, detail }
    }
    case "allocation": {
      // Wave 106A: the chain already ran deterministically (every factor named with its reader and blind
      // spots); there is no replay for "who should get this lead" — a human decides, never a model.
      const rec = (change.recommendation ?? null) as { chain?: unknown[]; blindSpots?: string[]; recommended?: unknown; allocations?: unknown[] } | null
      return { evaluator: "none", verdict: "inconclusive", score: null, why: `a resource allocation recommendation (${String(change.kind ?? "unknown")}) is decided by a human — ${String(change.summary ?? "no summary")}`, detail: { kind: change.kind ?? null, chainSteps: rec?.chain?.length ?? 0, blindSpots: rec?.blindSpots ?? [] } }
    }
    case "strategy": {
      // Wave 107F: RE-MEASURE, never trust the stored numbers — compareStrategies re-runs the tenant comparison
      // over the proposal's window (deterministic z-test); pass only when the same strategy still wins.
      const pair = /^strategy_choice:([^|]+)\|(.+)$/.exec(row.subject_key)
      if (!pair) return { evaluator: "none", verdict: "fail", score: null, why: `"${row.subject_key}" is not a strategy_choice:<a>|<b> subject`, detail: {} }
      const { compareStrategies } = await import("@/lib/intelligence/strategy-learning")
      const days = Number(change.windowDays ?? 90) || 90
      const cmp = await compareStrategies(svc, row.brokerage_id, pair[1], pair[2], { days, now: opts.now })
      if (!cmp.ok) return { evaluator: "none", verdict: "inconclusive", score: null, why: `strategy comparison refused: ${cmp.error}`, detail: {} }
      const sig = cmp.comparison.significance
      const winner = sig.verdict === "a_better" ? pair[1] : sig.verdict === "b_better" ? pair[2] : null
      const detail = { significance: sig, a: cmp.comparison.a, b: cmp.comparison.b, blindSpots: cmp.comparison.blindSpots }
      if (!winner) return { evaluator: "none", verdict: "inconclusive", score: sig.z, why: `re-measured: ${sig.why} — a human decides`, detail }
      return winner === change.winner
        ? { evaluator: "none", verdict: "pass", score: sig.z, why: `re-measured: ${winner} still wins — ${sig.why}`, detail }
        : { evaluator: "none", verdict: "fail", score: sig.z, why: `re-measured: ${winner} wins now, not the proposed ${String(change.winner)}`, detail }
    }
    case "experiment": {
      // Wave 108F: the PRE-RUN gate — historical replay of the cohort + policy/risk + budget, deterministic.
      const { evaluateExperimentProposal } = await import("@/lib/kernel/experiment-pipeline")
      return evaluateExperimentProposal(svc, row, { now: opts.now })
    }
    case "law_rule": {
      // 138C: deterministic re-check of the draft's evidence — every citation must still be a PRIMARY source; the
      // legal judgement itself is the compliance officer's (inconclusive → a human decides). Never a model.
      const { isPrimarySourceUrl } = await import("@/lib/compliance-rules/law-rule-registry")
      const draft = (change.draft ?? null) as { citations?: Array<{ url?: string }>; change?: string } | null
      const cites = Array.isArray(draft?.citations) ? draft!.citations! : []
      if (!draft || cites.length === 0 || !cites.every((c) => isPrimarySourceUrl(c?.url ?? null))) return { evaluator: "none", verdict: "fail", score: null, why: "the law-rule draft is uncited or cites a non-primary source — refused", detail: { citations: cites } }
      return { evaluator: "none", verdict: "inconclusive", score: null, why: `a ${String(change.direction ?? "law-rule")} change (${String(draft.change)}) — the compliance officer decides: ${String(change.why ?? "")}`, detail: { citations: cites, direction: change.direction ?? null } }
    }
    case "prompt":
    default:
      return { evaluator: "none", verdict: "inconclusive", score: null, why: "a prompt change has no deterministic replay — a human decides; it is never model-promoted", detail: {} }
  }
}

// ── Writers (service client the caller already gated; tenant = the caller's) ───────────────

export type ProposeResult =
  | { ok: true; id: string; existing: boolean }
  | { ok: false; error: string; degraded?: boolean }

export async function proposeImprovement(
  svc: Svc,
  input: { brokerageId: string; subjectKind: ProposalSubjectKind; subjectKey: string; proposer: Proposer; proposedChange: Record<string, unknown>; evidenceRefs?: unknown[] },
): Promise<ProposeResult> {
  if (!input.brokerageId) return { ok: false, error: "No brokerage — proposal not recorded." }
  if (!PROPOSAL_SUBJECT_KINDS.includes(input.subjectKind)) return { ok: false, error: `unknown subject kind ${String(input.subjectKind)}` }
  if (!PROPOSERS.includes(input.proposer)) return { ok: false, error: `unknown proposer ${String(input.proposer)}` }
  if (input.subjectKind === "policy" && !parsePolicyKey(input.subjectKey)) return { ok: false, error: `"${input.subjectKey}" is not a registered tenant policy key` }
  // Wave 108G: the optimizer's bounds are checked BEFORE anything is written — a forbidden surface is refused here.
  const surf = classifyProposalSurface({ subject_kind: input.subjectKind, subject_key: input.subjectKey, proposer: input.proposer, proposed_change: input.proposedChange ?? {} })
  if (surf.scope === "forbidden") return { ok: false, error: `forbidden surface ${surf.surface}: ${surf.reason} — not recorded` }
  const { data: open, error: readErr } = await svc
    .from("improvement_proposals").select("id, status, proposed_change")
    .eq("brokerage_id", input.brokerageId).eq("subject_kind", input.subjectKind).eq("subject_key", input.subjectKey)
    .in("status", [...OPEN_STATUSES]).limit(20)
  if (readErr) return { ok: false, degraded: MISSING_TABLE.has(String(readErr.code ?? "")), error: `proposals could not be read (${readErr.message}) — not recorded` }
  // Wave 108G: several optimization classes share ONE policy key (optimization_tuning) — an optimization dedups on
  // its OWN class (else a class-less open proposal on the subject, which a human decides first); a learner's
  // class-less proposal keeps the original rule (any open row on the subject — a co-signed row is still its own).
  const openRows = (open ?? []) as Array<{ id: string; proposed_change?: Record<string, unknown> | null }>
  const classOf = (c: Record<string, unknown> | null | undefined) => { const o = c?.optimization; return o && typeof o === "object" ? String((o as Record<string, unknown>).class ?? "") : null }
  const wantClass = surf.scope === "optimizable" ? surf.class : null
  const existing = wantClass
    ? openRows.find((r) => classOf(r.proposed_change) === wantClass) ?? openRows.find((r) => classOf(r.proposed_change) === null)
    : openRows[0]
  if (existing) return { ok: true, id: existing.id, existing: true }
  const { data: ins, error: insErr } = await svc.from("improvement_proposals").insert({
    brokerage_id: input.brokerageId,
    subject_kind: input.subjectKind,
    subject_key: input.subjectKey,
    proposer: input.proposer,
    proposed_change: input.proposedChange ?? {},
    evidence_refs: input.evidenceRefs ?? [],
    status: "PROPOSED",
    // An optimization on a PROVEN-allowed surface needs rung 4, not owner level; the autonomous list still decides.
    authority_required: surf.scope === "optimizable" ? Math.min(PROPOSAL_AUTHORITY[input.subjectKind], OPTIMIZATION_CLASS_AUTHORITY) : PROPOSAL_AUTHORITY[input.subjectKind],
  }).select("id")
  if (insErr) return { ok: false, degraded: MISSING_TABLE.has(String(insErr.code ?? "")), error: `proposal not recorded (${insErr.message})` }
  const id = (Array.isArray(ins) ? ins[0] : ins)?.id as string | undefined
  if (!id) return { ok: false, error: "proposal insert returned no row — not recorded" }
  await audit(svc, input.brokerageId, "improvement_proposal.proposed", id, null, { subject_kind: input.subjectKind, subject_key: input.subjectKey, proposer: input.proposer })
  return { ok: true, id, existing: false }
}

export type LoadProposalResult = { ok: true; row: ImprovementProposalRow } | { ok: false; error: string }

/** Tenant-scoped read of one proposal — another tenant's id is simply absent. */
export async function loadProposal(svc: Svc, brokerageId: string, id: string): Promise<LoadProposalResult> {
  if (!brokerageId || !id) return { ok: false, error: "No brokerage / proposal id." }
  const { data, error } = await svc.from("improvement_proposals").select("id, brokerage_id, subject_kind, subject_key, proposer, proposed_change, evidence_refs, status, evaluation, evaluated_at, authority_required, decided_by, decided_at, decision_reason, policy_version_ref, promoted_at, rolled_back_at, rollback_policy_version_ref, created_at, updated_at").eq("brokerage_id", brokerageId).eq("id", id).limit(1)
  if (error) return { ok: false, error: `proposal could not be read: ${error.message}` }
  const row = (data ?? [])[0] as ImprovementProposalRow | undefined
  if (!row) return { ok: false, error: "Proposal not found for this brokerage." }
  return { ok: true, row }
}

export async function listImprovementProposals(svc: Svc, brokerageId: string, opts: { limit?: number } = {}): Promise<{ ok: true; available: boolean; rows: ImprovementProposalRow[] } | { ok: false; error: string }> {
  if (!brokerageId) return { ok: false, error: "No brokerage on this session." }
  const { data, error } = await svc.from("improvement_proposals").select("id, brokerage_id, subject_kind, subject_key, proposer, proposed_change, evidence_refs, status, evaluation, evaluated_at, authority_required, decided_by, decided_at, decision_reason, policy_version_ref, promoted_at, rolled_back_at, rollback_policy_version_ref, created_at, updated_at").eq("brokerage_id", brokerageId).order("created_at", { ascending: false }).limit(opts.limit ?? 100)
  if (error) {
    if (MISSING_TABLE.has(String(error.code ?? ""))) return { ok: true, available: false, rows: [] }
    return { ok: false, error: `proposals could not be read: ${error.message}` }
  }
  return { ok: true, available: true, rows: (data ?? []) as ImprovementProposalRow[] }
}

/** A COUNTED tenant-scoped update (CLAUDE.md §3: a matched-nothing update also resolves). */
async function patchProposal(svc: Svc, brokerageId: string, id: string, patch: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await svc.from("improvement_proposals").update({ ...patch, updated_at: new Date().toISOString() }).eq("brokerage_id", brokerageId).eq("id", id).select("id")
  if (error) return { ok: false, error: `proposal not updated: ${error.message}` }
  if ((data ?? []).length !== 1) return { ok: false, error: "proposal not updated: no row matched this brokerage + id" }
  return { ok: true }
}

async function audit(svc: Svc, brokerageId: string, event: string, id: string, actorUserId: string | null, metadata: Record<string, unknown>): Promise<void> {
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    await emitKernelEvent({ event, brokerageId, entityType: "improvement_proposal", entityId: id, actorUserId, source: actorUserId ? "ui" : "system", metadata, auditOnly: true, client: svc as any })
  } catch { /* evidence is best-effort here; the ledger row is the consequential record */ }
}

export type EvaluateResult = { ok: true; status: ProposalStatus; evaluation: ProposalEvaluation } | { ok: false; error: string }

/** PROPOSED → EVALUATED (verdict pass / inconclusive) or → REJECTED (verdict fail; the evaluator decided). */
export async function evaluateProposal(svc: Svc, input: { brokerageId: string; id: string }, opts: Parameters<typeof evaluateImprovement>[2] = {}): Promise<EvaluateResult> {
  const got = await loadProposal(svc, input.brokerageId, input.id)
  if (!got.ok) return got
  const row = got.row
  if (row.status !== "PROPOSED" && row.status !== "EVALUATED") return { ok: false, error: `proposal is ${row.status} — only a PROPOSED proposal is evaluated` }
  const evaluation = await evaluateImprovement(svc, row, opts)
  const now = (opts.now ?? new Date()).toISOString()
  const rejected = evaluation.verdict === "fail"
  const next: ProposalStatus = rejected ? "REJECTED" : "EVALUATED"
  if (!canTransition(row.status, next) && !(row.status === "EVALUATED" && next === "EVALUATED")) return { ok: false, error: `cannot move ${row.status} → ${next}` }
  const w = await patchProposal(svc, row.brokerage_id, row.id, {
    status: next, evaluation, evaluated_at: now,
    ...(rejected ? { decided_by: null, decided_at: now, decision_reason: `evaluator ${evaluation.evaluator}: ${evaluation.why}` } : {}),
  })
  if (!w.ok) return w
  await audit(svc, row.brokerage_id, rejected ? "improvement_proposal.rejected" : "improvement_proposal.evaluated", row.id, null, { evaluator: evaluation.evaluator, verdict: evaluation.verdict, score: evaluation.score })
  return { ok: true, status: next, evaluation }
}

/** The surface of a stored row + (for a non-human actor on an optimization) the tenant's autonomous list — FAIL CLOSED. */
async function optimizationContext(svc: Svc, row: ImprovementProposalRow, actor: ProposalActor): Promise<{ surface: SurfaceVerdict; autonomousClasses: readonly string[] | null }> {
  const surface = classifyProposalSurface(row)
  if (surface.scope !== "optimizable" || actor.type === "user") return { surface, autonomousClasses: null }
  const policy = await loadSelfOptimizationPolicy(svc, row.brokerage_id)
  return { surface, autonomousClasses: policy.readable ? policy.autonomousClasses : [] }
}

/**
 * Wave 108F — the MEASURED result of a RUNNING (APPROVED) experiment onto its evaluation (the pre-run gate is
 * kept under detail.pipeline). Counted, tenant-scoped; only an APPROVED experiment row is written.
 */
export async function recordExperimentResult(svc: Svc, input: { brokerageId: string; id: string; evaluation: ProposalEvaluation }): Promise<{ ok: true } | { ok: false; error: string }> {
  const got = await loadProposal(svc, input.brokerageId, input.id)
  if (!got.ok) return got
  if (got.row.subject_kind !== "experiment" || got.row.status !== "APPROVED") return { ok: false, error: `only a RUNNING experiment records a result (this is ${got.row.subject_kind} ${got.row.status})` }
  return patchProposal(svc, input.brokerageId, input.id, { evaluation: input.evaluation })
}

export type DecideResult = { ok: true; status: ProposalStatus } | { ok: false; error: string }

/**
 * EVALUATED → APPROVED / REJECTED. A human on the admin roster decides freely; a manager / the
 * system approves only what promotionDecision would let it promote (same rule, decided AS approved).
 */
export async function decideProposal(
  svc: Svc,
  input: { brokerageId: string; id: string; decision: "approve" | "reject"; actor: ProposalActor; gate?: PromotionGate | null; reason?: string | null },
): Promise<DecideResult> {
  const got = await loadProposal(svc, input.brokerageId, input.id)
  if (!got.ok) return got
  const row = got.row
  const next: ProposalStatus = input.decision === "approve" ? "APPROVED" : "REJECTED"
  if (!canTransition(row.status, next)) return { ok: false, error: `cannot move ${row.status} → ${next}` }
  if (input.actor.type === "agent") return { ok: false, error: "an AI agent never decides a proposal (LAW 4)" }
  if (input.actor.type === "user" && !input.actor.isTenantAdmin) return { ok: false, error: "only a broker, owner, admin, team lead or compliance officer decides a proposal" }
  if (input.decision === "approve") {
    // WAVE 144 (lane 144A Outside-lane 4, applied by 144I): a proposal whose change is state-scoped / regulatory
    // (proposed_change.requires_compliance) is approved ONLY by a human compliance approver — the broker of
    // record / owner / broker admin or the compliance officer (lib/compliance/vocabulary-healing.ts
    // VOCABULARY_COMPLIANCE_APPROVER_USER_TYPES, derived from the tenant roster by named subtraction). A manager
    // or the system never approves one; a user whose role was not supplied is refused (fail closed). This is the
    // kernel half of the rule, so the generic Manager Trust door cannot bypass the settings door's check.
    if ((row.proposed_change ?? {}).requires_compliance === true) {
      if (input.actor.type !== "user") return { ok: false, error: "a compliance-scoped change is approved by a human compliance approver — never by a manager or the system" }
      const { VOCABULARY_COMPLIANCE_APPROVER_USER_TYPES } = await import("@/lib/compliance/vocabulary-healing")
      if (!input.actor.userType || !VOCABULARY_COMPLIANCE_APPROVER_USER_TYPES.has(String(input.actor.userType))) {
        return { ok: false, error: `a compliance-scoped change needs a compliance approver (${[...VOCABULARY_COMPLIANCE_APPROVER_USER_TYPES].join(", ")})${input.actor.userType ? ` — not ${input.actor.userType}` : " — the approver's role was not supplied"}` }
      }
    }
    const optimization = await optimizationContext(svc, row, input.actor)
    if (optimization.surface.scope === "forbidden") return { ok: false, error: `forbidden surface ${optimization.surface.surface}: ${optimization.surface.reason}` }
    if (input.actor.type !== "user") {
      const d = promotionDecision({ status: "APPROVED", verdict: row.evaluation?.verdict ?? null, authorityRequired: row.authority_required, actor: input.actor, gate: input.gate, optimization, governedChange: classifyGovernedChange(row) })
      if (!d.allow) return { ok: false, error: d.reason }
    }
  }
  const now = new Date().toISOString()
  const w = await patchProposal(svc, row.brokerage_id, row.id, {
    status: next, decided_by: input.actor.userId ?? null, decided_at: now,
    decision_reason: (input.reason ?? `${input.decision} by ${input.actor.managerKey ?? input.actor.type}`).slice(0, 500),
  })
  if (!w.ok) return w
  if (row.subject_kind === "law_rule") {
    // An approval the tenant cannot apply itself waits for platform staff as an exception item; a rejection closes it.
    const healing = await import("@/lib/kernel/law-rule-healing")
    const change = (row.proposed_change ?? {}) as { draft?: Parameters<typeof healing.writesSharedStateRule>[0]; summary?: string }
    const item = next === "APPROVED"
      ? healing.raiseSharedRuleItem(svc, { brokerageId: row.brokerage_id, proposalId: row.id, draft: change.draft, direction: "promote", summary: change.summary, askerUserId: input.actor.userId, since: now })
      : healing.closeSharedRuleItem(svc, row.brokerage_id, row.id, "dismissed")
    // A refused write is not lost: the healing run's sweep raises any APPROVED proposal that has no item.
    await item.catch((e: unknown) => console.error(`[improvement-proposals] the platform item was not written: ${(e as Error).message}`))
  }
  await audit(svc, row.brokerage_id, `improvement_proposal.${input.decision === "approve" ? "approved" : "rejected"}`, row.id, input.actor.userId ?? null, { actor_type: input.actor.type, manager_key: input.actor.managerKey ?? null, reason: input.reason ?? null })
  return { ok: true, status: next }
}

export type PromoteResult =
  | { ok: true; policyVersionRef: string | null; writer: string }
  | { ok: false; error: string; held?: boolean }

const PROPOSAL_META_KEYS = new Set(["previous", "optimization", "summary", "changed_keys"])

/** PURE — a field patch merged onto a live policy object (one nested level; arrays replace). */
function mergeFieldPatch(current: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
  const out: Record<string, unknown> = isObj(current) ? { ...current } : {}
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(out[k]) ? { ...(out[k] as Record<string, unknown>), ...v } : v
  return out
}

/** PURE — the live values at a patch's leaf paths (`a` or `a.b`); an absent field is recorded as null. */
function fieldValues(current: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
  const cur = isObj(current) ? current : {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    if (isObj(v)) for (const k2 of Object.keys(v)) out[`${k}.${k2}`] = isObj(cur[k]) ? ((cur[k] as Record<string, unknown>)[k2] ?? null) : null
    else out[k] = cur[k] ?? null
  }
  return out
}

/** PURE — put recorded field values back (null = the field was absent → removed). */
function restoreFieldValues(current: unknown, fields: Record<string, unknown>): Record<string, unknown> {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
  const out: Record<string, unknown> = isObj(current) ? { ...current } : {}
  for (const [path, v] of Object.entries(fields)) {
    const [k, k2] = path.split(".")
    if (k2 === undefined) { if (v === null) delete out[k]; else out[k] = v; continue }
    const inner: Record<string, unknown> = isObj(out[k]) ? { ...(out[k] as Record<string, unknown>) } : {}
    if (v === null) delete inner[k2]; else inner[k2] = v
    out[k] = inner
  }
  return out
}

/** How a promotion lands — each kind through its SURVIVOR writer; returns what to roll back to. */
async function applyChange(svc: Svc, row: ImprovementProposalRow, actor: PolicyActor, direction: "promote" | "rollback", platformStaff = false): Promise<{ writer: string; previous: unknown; policyVersionRef: string | null; loserIds?: string[]; previousFields?: Record<string, unknown> }> {
  const change = row.proposed_change ?? {}
  const prior = row.evaluation?.promotion
  switch (row.subject_kind) {
    case "policy": {
      // Named for what the message blames (error-message honesty): the thing tested IS the policy key.
      const policyKey = parsePolicyKey(row.subject_key)
      if (!policyKey) throw new Error(`Policy key "${row.subject_key}" is not registered for this tenant`)
      if (policyKey.kind === "settings") {
        const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
        let previous: unknown = undefined
        // Wave 108G: an optimization carries a FIELD PATCH (only the class's allowed fields) merged onto the live
        // value; the whole previous value is recorded so rollback restores it exactly.
        // Several classes share one key, so a field-patch rollback restores ONLY its own fields (a later promotion
        // of another class on the same key survives the rollback).
        const patch = direction === "promote" && change.patch && typeof change.patch === "object" && !Array.isArray(change.patch) ? (change.patch as Record<string, unknown>) : null
        const restore = direction === "rollback" && prior?.previousFields && typeof prior.previousFields === "object" ? prior.previousFields : null
        let previousFields: Record<string, unknown> | undefined = undefined
        const w = await mergeBrokerageSettings(svc, row.brokerage_id, (cur) => {
          previous = cur[policyKey.key]
          if (patch) previousFields = fieldValues(previous, patch)
          const value = patch ? mergeFieldPatch(previous, patch) : restore ? restoreFieldValues(previous, restore) : direction === "promote" ? change.value : prior?.previous
          return { [policyKey.key]: value === null ? undefined : value }
        }, { policy: actor })
        if (!w.ok) throw new Error(w.error)
        const v = w.policyVersions.find((p) => p.key === policyKey.key)
        return { writer: "mergeBrokerageSettings", previous, previousFields, policyVersionRef: v?.version ? formatPolicyRef(policyKey.key, v.version) : null }
      }
      if (policyKey.kind === "isa") {
        const { writeIsaSettings } = await import("@/lib/ai-isa/resolve-isa-settings")
        const { currentPolicyVersion } = await import("@/lib/kernel/tenant-policy")
        const ownerId = policyKey.ownerType === "brokerage" ? row.brokerage_id : policyKey.ownerId
        // The proposal's bookkeeping (previous / optimization / summary) is never an ISA column (PGRST204 refuses the row).
        const updates = Object.fromEntries(Object.entries((direction === "promote" ? change : (prior?.previous ?? {})) as Record<string, unknown>).filter(([k]) => !PROPOSAL_META_KEYS.has(k)))
        const w = await writeIsaSettings({ owner: { ownerType: policyKey.ownerType, ownerId } as any, brokerageId: row.brokerage_id, updates: updates as any, actor })
        if (!w.success) throw new Error(w.error ?? "ISA settings not written")
        const v = await currentPolicyVersion(svc, row.brokerage_id, row.subject_key)
        return { writer: "writeIsaSettings", previous: prior?.previous ?? change.previous ?? null, policyVersionRef: v.ok && v.version ? formatPolicyRef(row.subject_key, v.version) : null }
      }
      throw new Error(`${policyKey.kind} policy ${row.subject_key} promotes only on its own settings screen (no kernel writer here)`)
    }
    case "threshold": {
      const predictor = String(change.predictor ?? row.subject_key.replace(/^predictor:/, ""))
      const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
      let previous: unknown = undefined
      const w = await mergeBrokerageSettings(svc, row.brokerage_id, (cur) => {
        const all = (cur.predictor_tuning && typeof cur.predictor_tuning === "object" ? { ...(cur.predictor_tuning as Record<string, unknown>) } : {}) as Record<string, unknown>
        previous = all[predictor]
        if (direction === "promote") all[predictor] = { thresholdMultiplier: change.thresholdMultiplier, requireStrongest: change.requireStrongest === true }
        else if (prior?.previous === undefined || prior?.previous === null) delete all[predictor]
        else all[predictor] = prior.previous
        return { predictor_tuning: all }
      }, { policy: actor })
      if (!w.ok) throw new Error(w.error)
      const v = w.policyVersions.find((p) => p.key === "predictor_tuning")
      return { writer: "mergeBrokerageSettings:predictor_tuning", previous, policyVersionRef: v?.version ? formatPolicyRef("predictor_tuning", v.version) : null }
    }
    case "variant": {
      const { retireLosingVariants, restoreRetiredVariants } = await import("@/lib/campaign-sequences/copy-learning-conductor")
      const loserIds = (direction === "promote" ? (Array.isArray(change.loserIds) ? change.loserIds : []) : (prior?.loserIds ?? [])).map(String)
      const r = direction === "promote" ? await retireLosingVariants(svc, row.brokerage_id, loserIds) : await restoreRetiredVariants(svc, row.brokerage_id, loserIds)
      if (!r.ok) throw new Error(r.error)
      return { writer: "campaign_sequence_steps.is_active", previous: { active: true }, policyVersionRef: null, loserIds }
    }
    case "allocation": {
      // Wave 106A: an APPROVED lead-assignment recommendation commits through the SURVIVOR commit path
      // (lib/kernel/lead-acquisition-handlers.ts handleLeadAssigned — the same handoff autoAssignLead
      // runs), behind the SAME gate (evaluateAssignmentEligibility) and the idempotency the assigner
      // keeps (an already-owned lead is never handed out twice). A marketing allocation has no survivor
      // budget writer: the approval IS the review (the budgets are set on the campaign / territory screens).
      if (direction === "rollback") throw new Error("an applied lead assignment is not rolled back here — reassign the contact on the team board")
      const kind = String(change.kind ?? "")
      if (kind !== "lead_assignment") throw new Error("a marketing allocation is applied on the campaign / territory budget screens — the approval is the review")
      const rec = (change.recommendation ?? {}) as { leadId?: string; recommended?: { agentId?: string } | null }
      const leadId = String(rec.leadId ?? row.subject_key.replace(/^lead_assignment:/, ""))
      const agentId = rec.recommended?.agentId
      if (!agentId) throw new Error("the recommendation names no agent — nothing to apply")
      const { data: lead, error: leadErr } = await svc.from("leads").select("id, agent_id, status, lead_stage, lifecycle_state, lead_score").eq("id", leadId).eq("brokerage_id", row.brokerage_id).maybeSingle()
      if (leadErr) throw new Error(`lead read refused: ${leadErr.message}`)
      if (!lead) throw new Error("lead not found in this brokerage")
      if (lead.agent_id) throw new Error(`lead already has an owner (${lead.agent_id}) — no second assignment; reassign the contact on the team board`)
      const { evaluateAssignmentEligibility } = await import("@/lib/lead-assignment/rule-matcher")
      const gate = evaluateAssignmentEligibility(lead.lead_stage, lead.lifecycle_state, lead.status)
      if (!gate.ok) throw new Error(`${gate.reason} — the lead is not assignable`)
      const { handleLeadAssigned } = await import("@/lib/kernel/lead-acquisition-handlers")
      await handleLeadAssigned({ leadId, brokerageId: row.brokerage_id, agentId, method: "ai_recommendation", scoreAtAssignment: Number(lead.lead_score ?? 0) })
      const { error: logErr } = await svc.from("assignment_log").update({ routing_reason: `[allocation_proposal:${row.id}][gate:${gate.via}] human-approved resource allocation recommendation` }).eq("lead_id", leadId).eq("brokerage_id", row.brokerage_id).is("routing_reason", null)
      if (logErr) console.error(`[improvement-proposals] assignment_log routing_reason not stamped for lead ${leadId}: ${logErr.message}`)
      return { writer: "handleLeadAssigned", previous: null, policyVersionRef: null }
    }
    case "experiment": {
      // 108F: ADOPT the winning arm for the whole cohort — the experiments policy key, through the survivor
      // writer (mergeBrokerageSettings → appendTenantPolicyVersion); rollback removes the adoption (a new version).
      const spec = (change.spec ?? {}) as { cohort?: { control_sequence_id?: string | null; treatment_sequence_id?: string | null; contact_types?: string[] | null } }
      const result = (row.evaluation?.detail?.result ?? {}) as { winner?: string }
      const key = row.subject_key
      if (direction === "promote" && result.winner !== "treatment") throw new Error("only a measured treatment win is adopted — the control already serves the cohort")
      const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
      let previous: unknown = undefined
      const w = await mergeBrokerageSettings(svc, row.brokerage_id, (cur) => {
        const exp = (cur.experiments && typeof cur.experiments === "object" ? { ...(cur.experiments as Record<string, unknown>) } : {}) as Record<string, unknown>
        const adopted = (exp.adopted && typeof exp.adopted === "object" ? { ...(exp.adopted as Record<string, unknown>) } : {}) as Record<string, unknown>
        previous = adopted[key] ?? null
        if (direction === "promote") {
          adopted[key] = { arm: "treatment", control_sequence_id: spec.cohort?.control_sequence_id ?? null, treatment_sequence_id: spec.cohort?.treatment_sequence_id ?? null, contact_types: spec.cohort?.contact_types ?? null, proposal_id: row.id }
        } else delete adopted[key]
        return { experiments: { ...exp, adopted } }
      }, { policy: actor })
      if (!w.ok) throw new Error(w.error)
      const v = w.policyVersions.find((p) => p.key === "experiments")
      return { writer: "mergeBrokerageSettings:experiments.adopted", previous, policyVersionRef: v?.version ? formatPolicyRef("experiments", v.version) : null }
    }
    case "law_rule": {
      // 138C: the APPROVED law rule lands on its survivor (state_protected_classes) through the healing module's writer.
      const { applyLawRuleProposal } = await import("@/lib/kernel/law-rule-healing")
      const w = await applyLawRuleProposal(svc, row.brokerage_id, change.draft as Parameters<typeof applyLawRuleProposal>[2], direction, { platformStaff })
      return { writer: w.writer, previous: w.previous, policyVersionRef: null }
    }
    case "strategy":
      // 107F: the approval IS the review — which strategy runs is the strategy engine's activation (107E), never this kernel.
      throw new Error("a strategy finding is applied by selecting the strategy in the strategy engine — the approval is the review")
    case "prompt":
    default:
      throw new Error("no survivor writer applies a prompt change — model_retraining_log is advisory; the approval is the review")
  }
}

/**
 * Refused BEFORE any ledger claim (null = this actor may): a law_rule change nothing can apply needs an engineering change,
 * and one that writes a shared state row is platform staff's (DECISION_DOMAINS.high_risk: no tenant seat). A tenant's
 * refused rollback waits as an exception item for the platform sentinel (an approval's item is raised when it is approved).
 */
async function sharedRuleRefusal(svc: Svc, row: ImprovementProposalRow, actor: ProposalActor, direction: "promote" | "rollback"): Promise<string | null> {
  if (row.subject_kind !== "law_rule") return null
  const healing = await import("@/lib/kernel/law-rule-healing")
  const draft = (row.proposed_change ?? {}).draft as Parameters<typeof healing.writesSharedStateRule>[0]
  if (!healing.writesSharedStateRule(draft)) return direction === "promote" ? healing.NEEDS_ENGINEERING : null
  if (actor.platformStaff === true) return null
  const { DECISION_DOMAINS } = await import("@/lib/kernel/approval-authority")
  const rule = DECISION_DOMAINS.high_risk
  if (!rule.protectedActs.includes(healing.SHARED_RULE_FLOW) || rule.protectedSeats.has(String(actor.userType ?? ""))) return null
  // An approval already raised its item (decideProposal; the healing sweep backfills). A refused ROLLBACK has no other door.
  if (direction === "promote") return healing.PLATFORM_ONLY_RULE_CHANGE
  // The request is kept on the proposal first, so a refused item write is raised by the weekly pass.
  const asked = { by: actor.userId ?? null, at: new Date().toISOString() }
  const kept = await patchProposal(svc, row.brokerage_id, row.id, { evaluation: { ...(row.evaluation ?? { evaluator: "none", verdict: "inconclusive", score: null, why: "", detail: {} }), rollback_requested: asked } })
  try {
    await healing.raiseSharedRuleItem(svc, { brokerageId: row.brokerage_id, proposalId: row.id, draft, direction, summary: (row.proposed_change ?? {}).summary as string | undefined, askerUserId: actor.userId })
  } catch (e) {
    return `${healing.PLATFORM_ONLY_RULE_CHANGE}. It could NOT be sent to them${kept.ok ? " yet (the weekly pass sends it)" : ""}: ${(e as Error).message}`
  }
  return healing.PLATFORM_ONLY_RULE_CHANGE
}

/**
 * APPROVED → PROMOTED, through the subject's survivor writer, under promotionDecision, ledgered
 * (learning.proposal.promote; a human's WHY is HUMAN_REQUESTED, the loop's own is LEARNED_IMPROVEMENT).
 */
export async function promoteProposal(
  svc: Svc,
  input: { brokerageId: string; id: string; actor: ProposalActor; gate?: PromotionGate | null },
): Promise<PromoteResult> {
  const got = await loadProposal(svc, input.brokerageId, input.id)
  if (!got.ok) return got
  const row = got.row
  const optimization = await optimizationContext(svc, row, input.actor)
  const d = promotionDecision({ status: row.status, verdict: row.evaluation?.verdict ?? null, authorityRequired: row.authority_required, actor: input.actor, gate: input.gate, optimization, governedChange: classifyGovernedChange(row) })
  if (!d.allow) return { ok: false, held: true, error: d.reason }
  const shared = await sharedRuleRefusal(svc, row, input.actor, "promote")
  if (shared) return { ok: false, held: true, error: shared }
  return ledgered(svc, row, input.actor, "promote")
}

/** PROMOTED → ROLLED_BACK: the previous value back through the same writer (a NEW version; history stays). */
export async function rollbackProposal(
  svc: Svc,
  input: { brokerageId: string; id: string; actor: ProposalActor },
): Promise<PromoteResult> {
  const got = await loadProposal(svc, input.brokerageId, input.id)
  if (!got.ok) return got
  const row = got.row
  if (!canTransition(row.status, "ROLLED_BACK")) return { ok: false, error: `proposal is ${row.status} — only a PROMOTED proposal rolls back` }
  if (input.actor.type === "agent") return { ok: false, held: true, error: "an AI agent never rolls back a promotion (LAW 4)" }
  // The seat rule first: a seat that may not roll back raises nothing for the platform.
  if (input.actor.type === "user" && !input.actor.isTenantAdmin) return { ok: false, held: true, error: "only a broker, owner, admin, team lead or compliance officer rolls back a promotion" }
  const shared = await sharedRuleRefusal(svc, row, input.actor, "rollback")
  if (shared) return { ok: false, held: true, error: shared }
  return ledgered(svc, row, input.actor, "rollback")
}

async function ledgered(svc: Svc, row: ImprovementProposalRow, actor: ProposalActor, direction: "promote" | "rollback"): Promise<PromoteResult> {
  const policyActor: PolicyActor = { type: actor.type === "agent" ? "system" : actor.type, userId: actor.userId ?? null, managerKey: actor.managerKey ?? null, reason: (actor.reason ?? `${direction} improvement proposal ${row.id} (${row.subject_kind} ${row.subject_key})`).slice(0, 500) }
  const policyKey = row.subject_kind === "policy" ? row.subject_key : row.subject_kind === "threshold" ? "predictor_tuning" : row.subject_kind === "experiment" ? "experiments" : null
  try {
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const res = await withActionLedger<{ ok: true; applied: Awaited<ReturnType<typeof applyChange>> } | { ok: false; error: string }>(
      {
        brokerageId: row.brokerage_id,
        action: `learning.proposal.${direction}`,
        actor: { type: actor.type === "agent" ? "system" : actor.type, userId: actor.userId ?? null, managerKey: actor.managerKey ?? null },
        subject: { type: "improvement_proposal", id: row.id },
        reasonCode: actor.type === "user" ? "HUMAN_REQUESTED" : "LEARNED_IMPROVEMENT",
        reasonDetail: policyActor.reason,
        idempotencyKey: `learning.proposal.${direction}:${row.id}`,
        riskClass: "LOW_RISK_WRITE",
        systemSource: "controlled_learning",
        policyKey,
        detail: { subject_kind: row.subject_kind, subject_key: row.subject_key, proposer: row.proposer, proposed_change: row.proposed_change, evaluation: row.evaluation ? { evaluator: row.evaluation.evaluator, verdict: row.evaluation.verdict, score: row.evaluation.score } : null,
          // 146G (ruling 14, LAW 5): which class of change this was — safe adaptation or consequential (human-approved).
          governed_change: (() => { const g = classifyGovernedChange(row); return { class: g.class, verdict: g.verdict } })() },
      },
      async () => ({ ok: true as const, applied: await applyChange(svc, row, policyActor, direction, actor.platformStaff === true) }),
      {
        settle: (r) => r.ok ? { status: "executed", outcome: direction, provider: r.applied.writer } : { status: "failed", outcome: "writer_refused", error: r.error },
        replay: (claim) => ({ ok: false as const, error: claim.kind === "replay" ? `already ${direction}d (ledger ${claim.entry.id})` : `ledger refused the ${direction}: ${claim.kind}` }),
      },
      { client: svc as any },
    )
    if (!res.ok) return { ok: false, error: res.error }
    const now = new Date().toISOString()
    const patch = direction === "promote"
      ? { status: "PROMOTED", promoted_at: now, policy_version_ref: res.applied.policyVersionRef, evaluation: { ...(row.evaluation ?? { evaluator: "none", verdict: "inconclusive", score: null, why: "", detail: {} }), promotion: { writer: res.applied.writer, previous: res.applied.previous ?? null, loserIds: res.applied.loserIds, previousFields: res.applied.previousFields } } }
      : { status: "ROLLED_BACK", rolled_back_at: now, rollback_policy_version_ref: res.applied.policyVersionRef }
    const w = await patchProposal(svc, row.brokerage_id, row.id, patch)
    if (!w.ok) return { ok: false, error: `${direction} LANDED but the proposal row was not marked: ${w.error}` }
    if (row.subject_kind === "law_rule") await (await import("@/lib/kernel/law-rule-healing")).closeSharedRuleItem(svc, row.brokerage_id, row.id, "resolved").catch((e: unknown) => console.error(`[improvement-proposals] the waiting item was not closed: ${(e as Error).message}`))
    await audit(svc, row.brokerage_id, `improvement_proposal.${direction === "promote" ? "promoted" : "rolled_back"}`, row.id, actor.userId ?? null, { actor_type: actor.type, manager_key: actor.managerKey ?? null, writer: res.applied.writer, policy_version_ref: res.applied.policyVersionRef })
    return { ok: true, policyVersionRef: res.applied.policyVersionRef, writer: res.applied.writer }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

/**
 * The learners' one call: propose, evaluate, and — when a governed manager brings a gate that
 * allows it — approve and promote in the same pass. Anything held stays EVALUATED for the
 * Manager Trust page. Never throws.
 */
export async function proposeEvaluatePromote(
  svc: Svc,
  input: Parameters<typeof proposeImprovement>[1] & { actor?: ProposalActor | null; gate?: PromotionGate | null },
): Promise<{ proposal: ProposeResult; status: ProposalStatus | null; promoted: boolean; held: string | null; policyVersionRef: string | null }> {
  const out = { proposal: await proposeImprovement(svc, input), status: null as ProposalStatus | null, promoted: false, held: null as string | null, policyVersionRef: null as string | null }
  if (!out.proposal.ok) { out.held = out.proposal.error; return out }
  const id = out.proposal.id
  const got = await loadProposal(svc, input.brokerageId, id)
  if (!got.ok) { out.held = got.error; return out }
  out.status = got.row.status
  if (got.row.status === "PROPOSED") {
    const ev = await evaluateProposal(svc, { brokerageId: input.brokerageId, id })
    if (!ev.ok) { out.held = ev.error; return out }
    out.status = ev.status
  }
  if (!input.actor || out.status !== "EVALUATED") { if (out.status !== "PROMOTED") out.held = `proposal ${out.status} — awaiting a human on the Manager Trust page`; return out }
  const approved = await decideProposal(svc, { brokerageId: input.brokerageId, id, decision: "approve", actor: input.actor, gate: input.gate })
  if (!approved.ok) { out.held = approved.error; return out }
  out.status = approved.status
  const prom = await promoteProposal(svc, { brokerageId: input.brokerageId, id, actor: input.actor, gate: input.gate })
  if (!prom.ok) { out.held = prom.error; return out }
  out.status = "PROMOTED"; out.promoted = true; out.policyVersionRef = prom.policyVersionRef
  return out
}
