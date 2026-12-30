/**
 * State-specific fair housing protected-class evaluator.
 *
 * The federal Fair Housing Act covers 7 classes. State laws often add more
 * (CA source of income, NY arrest record, MA marital status, etc.). This
 * module loads the active protected classes for a brokerage's state and
 * extends the existing rule-evaluators.ts federal check.
 *
 * Cache: state_protected_classes is reference data; cached in-process for
 * 5 minutes to keep the eval path cheap.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import type { RuleViolation } from "./rule-evaluators"
import { deriveTenantJurisdictions, FEDERAL_JURISDICTION } from "./law-rule-registry"

interface StateClassRow {
  protected_class:      string
  regulation_reference: string
  severity_default:     "low" | "medium" | "high" | "critical"
  patterns:             string[]
  // m744 (wave 138C law-rule registry) — read through select("*") so the evaluator keeps working before the
  // migration is applied (an absent column is simply undefined: scope advertising, mode enforce).
  rule_scope?:          string | null
  enforcement_mode?:    string | null
}

const cache = new Map<string, { rows: StateClassRow[]; expiresAt: number }>()
const CACHE_TTL_MS = 5 * 60 * 1000

async function loadStateClasses(stateCode: string, db: ReturnType<typeof createServiceClient> = createServiceClient()): Promise<StateClassRow[]> {
  const upper = stateCode.toUpperCase()
  const cached = cache.get(upper)
  if (cached && cached.expiresAt > Date.now()) return cached.rows

  // FAIL CLOSED: supabase-js RESOLVES refusals. An unreadable table is not "no rule" — throw, and cache nothing.
  const { data, error } = await db
    .from("state_protected_classes")
    .select("*")
    .eq("state_code", upper)
    .eq("is_active", true)
  if (error) throw new Error(`state fair-housing rules for ${upper} could not be read: ${error.message}`)
  const rows = (data ?? []) as StateClassRow[]
  cache.set(upper, { rows, expiresAt: Date.now() + CACHE_TTL_MS })
  return rows
}

/** The advisory for a state with no class rows: the silence is said out loud, never read as a pass. */
function noStateRuleAdvisory(state: string): string {
  return `no state rule on file for ${state}: federal classes applied, state classes not yet verified`
}

/**
 * Run state-specific protected-class checks against content, for the PROPERTY's state AND every state the tenant
 * operates in (loadTenantJurisdictions — the registry's own derivation). THROWS when a read is refused: each caller
 * refuses in its own vocabulary. A state with no advertising row returns an advisory, not a violation.
 */
export async function evaluateStateProtectedClasses(params: {
  content:      string
  stateCode?:   string | null
  brokerageId?: string | null
  /** A caller that already holds a gate client (lib/kernel/compliance.ts evaluateOutbound) reads through it. */
  client?: unknown
}): Promise<{ violations: RuleViolation[]; advisories: string[] }> {
  const db = () => (params.client ?? createServiceClient()) as ReturnType<typeof createServiceClient>
  let tenantStates: string[] = []
  if (params.brokerageId) {
    const { loadTenantJurisdictions } = await import("@/lib/kernel/law-rule-healing")
    const j = await loadTenantJurisdictions(db(), params.brokerageId)
    if (j.unread) throw new Error(`the states this brokerage works in could not be read: ${j.refusedRails.join("; ")}`)
    tenantStates = j.jurisdictions
  }
  const states = deriveTenantJurisdictions({ brokerageState: params.stateCode, territoryStates: tenantStates }).filter((s) => s !== FEDERAL_JURISDICTION)
  if (states.length === 0) return { violations: [], advisories: ["state unknown: federal classes applied, state classes not checked"] }
  const violations: RuleViolation[] = []
  const advisories: string[] = []
  for (const state of states) {
    const classes = await loadStateClasses(state, db())
    if (!classes.some((c) => (c.rule_scope ?? "advertising") === "advertising")) advisories.push(noStateRuleAdvisory(state))
    violations.push(...violationsFor(params.content, state, classes))
  }
  return { violations, advisories }
}

/**
 * What a writing prompt may say about state coverage for THIS brokerage, derived from the registry's rows — never
 * typed into a prompt. An unreadable read says so (the gate itself still refuses on its own).
 */
export async function stateCoverageLine(brokerageId: string): Promise<string> {
  const db = createServiceClient()
  try {
    const { loadTenantJurisdictions } = await import("@/lib/kernel/law-rule-healing")
    const j = await loadTenantJurisdictions(db, brokerageId)
    if (j.unread) throw new Error(j.refusedRails.join("; "))
    const covered: string[] = [], uncovered: string[] = []
    for (const state of j.jurisdictions.filter((s) => s !== FEDERAL_JURISDICTION)) {
      const classes = await loadStateClasses(state, db)
      ;(classes.some((c) => (c.rule_scope ?? "advertising") === "advertising") ? covered : uncovered).push(state)
    }
    if (!covered.length && !uncovered.length) return "State Fair Housing classes: this brokerage's state is unknown, so only the federal classes are checked."
    return `State Fair Housing classes checked for: ${covered.join(", ") || "no state"}.${uncovered.length ? ` No state rule on file for: ${uncovered.join(", ")} — only the federal classes are checked there; say it is not verified.` : ""}`
  } catch (e) {
    return `State Fair Housing coverage could not be read (${(e as Error)?.message ?? String(e)}) — treat every state as not verified.`
  }
}

function violationsFor(content: string, stateCode: string, classes: StateClassRow[]): RuleViolation[] {
  const violations: RuleViolation[] = []
  for (const c of classes) {
    // WARN mode (m744): a rule the law-rule healing loop auto-enabled (lib/kernel/law-rule-healing.ts) FLAGS at
    // low severity — review, never a fail and never a block — until a compliance officer promotes it to enforce.
    const warn = c.enforcement_mode === "warn"
    const sev: RuleViolation["severity"] = warn ? "low" : c.severity_default === "critical" ? "high" : c.severity_default
    const tag = warn ? " [warn mode — auto-enabled from cited law, pending compliance-officer review]" : ""
    // 1. A row with NO patterns: the class name as a whole phrase ("age" is not found in "agent", "page", "garage" or
    //    "mortgage"). A row that has patterns is matched by them alone. Fair-housing (advertising) rows only; another
    //    scope's row names a rule, not a class.
    const words = c.protected_class.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")
    const namesClass = new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, "iu")
    if ((c.rule_scope ?? "advertising") === "advertising" && !(c.patterns ?? []).length && namesClass.test(content)) {
      violations.push({
        state_code:           stateCode,
        rule_category:        "regulatory",
        rule_name:            `state_fair_housing_${c.protected_class.replace(/\s+/g, "_")}`,
        severity:             sev,
        description:          `Content references "${c.protected_class}" — a state-protected class under ${c.regulation_reference}.${tag}`,
        offending_excerpt:    c.protected_class,
        suggested_fix:        "Rewrite to describe property features instead of demographic categories.",
        regulation_reference: c.regulation_reference,
      })
    }

    // 2. Pattern-based detection (state-specific phrasings like "no Section 8")
    for (const pat of c.patterns ?? []) {
      try {
        const re = new RegExp(pat, "gi")
        const matches = content.match(re)
        if (matches && matches.length > 0) {
          violations.push({
            state_code:           stateCode,
            rule_category:        "regulatory",
            rule_name:            `state_fair_housing_pattern_${c.protected_class.replace(/\s+/g, "_")}`,
            severity:             sev,
            description:          `Phrase "${matches[0]}" violates ${c.protected_class} protections in ${stateCode}.${tag}`,
            offending_excerpt:    matches[0],
            suggested_fix:        "Remove or rephrase to focus on property features.",
            regulation_reference: c.regulation_reference,
          })
        }
      } catch (err) {
        // Invalid regex — skip and continue
        console.warn("[state-fair-housing] invalid pattern:", pat, err)
      }
    }
  }

  return violations
}

// The canonical advisory formatter lives in the pure (non-server-only) sibling so simulators
// and client paths can reuse it; re-exported here for callers already importing from this module.
export { formatStateFairHousingAdvisory } from "./state-fair-housing-format"

/**
 * Resolve the state for a brokerage (the gate's label for a finding;
 * the classes that apply come from evaluateStateProtectedClasses). Returns null when brokerage has no state.
 */
export async function resolveBrokerageState(brokerageId: string): Promise<string | null> {
  // WAVE 157 (lane 157R.1, ruling D03): the ONE canonical reader (account record canonical, settings candidates flagged) —
  // this used to read brokerages.state on its own, the third spelling of "the brokerage's state". Never throws.
  try {
    const { readCanonicalBrokerageState } = await import("@/lib/brokerage/get-brokerage-settings")
    return (await readCanonicalBrokerageState(brokerageId, { client: createServiceClient() })).state
  } catch {
    return null
  }
}
