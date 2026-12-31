// lib/journey-conformance/conformance-runner.ts
//
// Makes the Journey-Conformance Monitor LIVE: loads a contact's actual transition history from
// lifecycle_events, builds the legal map + gated states from the CANONICAL BUYER_LIFECYCLE_STATES
// (no re-implementation), replays it through the pure checker, and escalates any violations to the
// Command Center via the inter-manager bus. Read-only audit (it writes nothing on the contact);
// escalation is opt-in so the proof can run without publishing.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { BUYER_LIFECYCLE_STATES } from "@/lib/buyer-lifecycle/lifecycle-definitions"

// TOMBSTONE: lib/journey-conformance/conformance-checker.ts merged here (its one importer); this file is the survivor.
// lib/journey-conformance/conformance-checker.ts
//
// JOURNEY-CONFORMANCE MONITOR — the live-data proof that the AI team provably FOLLOWS its own
// constitutional business process (JOURNEY_PROGRESS_CONTRACT). The legal-transition map +
// hard gates are ENFORCED only by convention today (validateStateTransition validates, callers
// must honor it; admin overrides skip it). NOTHING audits, after the fact, that every entity's
// ACTUAL transition history obeyed the contract. This is that audit — the live-data sibling of the
// governance egress_coverage_audit. It REPLAYS a transition history against the legal order + hard
// gates and reports violations; it does NOT re-implement the state machine (the legal map + gated
// states are passed IN, built from the canonical lifecycle definitions by the runner).
//
// PURE — no I/O. An authorized OVERRIDE is a legal exception (the contract permits it with a reason),
// so it is NOTED, never counted a violation; the absence of one is the violation.

export interface JourneyTransition {
  from: string
  to: string
  at?: string
  /** True when this was an authorized admin/broker override (logged with a reason). */
  override?: boolean
}

type ViolationType = "illegal_transition" | "gate_bypassed"

interface ConformanceViolation {
  type: ViolationType
  from: string
  to: string
  at?: string
  reason: string
}

interface ConformanceResult {
  compliant: boolean
  violations: ConformanceViolation[]
  /** Authorized overrides used (legal exceptions — surfaced for visibility, not violations). */
  overridesUsed: number
  transitionsChecked: number
}

export interface ConformanceConfig {
  /** state → the legal predecessor states (BUYER_LIFECYCLE_STATES[].allowedFrom). */
  legalMap: Record<string, string[]>
  /** states that require the hard gate to have been passed first. */
  gatedStates: Set<string>
  /** the state whose attainment satisfies the gate (e.g. BUYER_FINANCIALLY_VERIFIED). */
  gateSatisfiedState: string
}

/**
 * Pure: replay an ordered transition history against the contract. A transition violates the
 * contract when (a) `to` is not reachable from `from` per the legal map, or (b) `to` is gated and
 * the gate-satisfying state was never reached beforehand. Authorized overrides bypass BOTH checks
 * (a logged exception) but are counted so the broker sees how often the rails were skipped.
 */
export function checkJourneyConformance(
  transitions: JourneyTransition[],
  config: ConformanceConfig,
): ConformanceResult {
  const violations: ConformanceViolation[] = []
  const reached = new Set<string>()
  let overridesUsed = 0

  // Seed with the very first "from" — the entity's starting state.
  if (transitions[0]?.from) reached.add(transitions[0].from)

  for (const t of transitions) {
    if (t.override) {
      overridesUsed++
      reached.add(t.to)
      continue
    }

    // (a) Legal order — only check states we actually have a rule for.
    const legalFrom = config.legalMap[t.to]
    if (legalFrom && !legalFrom.includes(t.from)) {
      violations.push({
        type: "illegal_transition", from: t.from, to: t.to, at: t.at,
        reason: `illegal skip: ${t.to} can only follow [${legalFrom.join(", ")}], not ${t.from}`,
      })
    }

    // (b) Hard gate — the gated state requires the gate-satisfying state to have been reached first.
    if (config.gatedStates.has(t.to) && !reached.has(config.gateSatisfiedState)) {
      violations.push({
        type: "gate_bypassed", from: t.from, to: t.to, at: t.at,
        reason: `hard gate bypassed: reached ${t.to} without first passing ${config.gateSatisfiedState}`,
      })
    }

    reached.add(t.to)
  }

  return { compliant: violations.length === 0, violations, overridesUsed, transitionsChecked: transitions.length }
}


type Svc = ReturnType<typeof createServiceClient>

const GATE_SATISFIED_STATE = "BUYER_FINANCIALLY_VERIFIED"

/** Build the conformance config from the canonical lifecycle definitions (single source of truth). */
function buyerConfig(): ConformanceConfig {
  const legalMap: Record<string, string[]> = {}
  const gatedStates = new Set<string>()
  for (const s of BUYER_LIFECYCLE_STATES) {
    legalMap[s.state] = s.allowedFrom ?? []
    if (s.requiresFinancialVerification) gatedStates.add(s.state)
  }
  return { legalMap, gatedStates, gateSatisfiedState: GATE_SATISFIED_STATE }
}

export interface ConformanceAuditResult extends ConformanceResult {
  contactId: string
  escalated: boolean
}

/** Audit one contact's buyer-journey conformance from its real transition history. */
export async function auditJourneyConformance(
  contactId: string,
  brokerageId: string,
  opts: { escalate?: boolean } = {},
  client?: Svc,
): Promise<ConformanceAuditResult> {
  const svc = client ?? createServiceClient()

  // ENTITY_TYPE MISMATCH (CLAUDE.md §1, lane BC 2026-09-08 hunt 1): the only
  // transitionLifecycle caller in the buyer journey — lib/buyer-lifecycle/lifecycle-logger.ts
  // emitLifecycleTransition — writes entity_type='buyer_lifecycle' (lib/kernel/lifecycle.ts
  // ENTITY_MAP key), never 'contact'. Every other 'contact'-typed write to lifecycle_events
  // in this codebase is a manager-signal / escalation payload on a DIFFERENT table, not a
  // buyer-lifecycle transition. This filter matched zero rows for every contact, so
  // auditJourneyConformance never saw a real transition and journey-conformance-audit
  // (app/api/cron/journey-conformance-audit/route.ts) has been auditing nothing.
  const { data: events } = await svc.from("lifecycle_events")
    .select("event_type, metadata, created_at")
    .eq("entity_type", "buyer_lifecycle").eq("entity_id", contactId)
    .order("created_at", { ascending: true }).limit(500)

  // METADATA KEY MISMATCH (same hunt): transitionLifecycle's own insert (lib/kernel/
  // lifecycle.ts) always writes `metadata: { from_state, to_state, ...callerMetadata }` —
  // buyer-lifecycle-logger's caller-supplied metadata carries triggered_by/source_system/
  // override_reason, never a from_stage/to_stage pair. Filtering on from_stage/to_stage
  // discarded every real row even after the entity_type fix above. from_state/to_state is
  // what is actually on the row for every transitionLifecycle-backed entity type.
  const transitions: JourneyTransition[] = ((events ?? []) as Record<string, any>[])
    .filter((e) => e.metadata?.from_state && e.metadata?.to_state)
    .map((e) => ({
      from: String(e.metadata.from_state),
      to: String(e.metadata.to_state),
      at: e.created_at,
      override: typeof e.event_type === "string" && e.event_type.includes("overridden"),
    }))

  const result = checkJourneyConformance(transitions, buyerConfig())

  let escalated = false
  if (!result.compliant && opts.escalate !== false) {
    try {
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      const r = await publishManagerSignal({
        brokerageId,
        fromManager: "data_steward",
        toManager: "campaign_orchestrator",
        signalType: "journey_conformance_violation",
        message: `${result.violations.length} journey-conformance violation(s) on a buyer contact — the contract's legal order / hard gate was bypassed without an authorized override.`,
        entityType: "contact",
        entityId: contactId,
        payload: { violations: result.violations, overridesUsed: result.overridesUsed },
      }, svc)
      escalated = r.ok
    } catch { /* escalation best-effort */ }
  }

  return { ...result, contactId, escalated }
}
