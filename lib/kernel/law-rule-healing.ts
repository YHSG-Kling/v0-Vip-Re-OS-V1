// lib/kernel/law-rule-healing.ts
//
// LAW-RULE SELF-HEALING (wave 138, lane 138C). The weekly regulatory pass (app/api/cron/regulatory-watcher —
// cron owner compliance_officer) runs this after the watcher, per tenant:
//
//   1. JURISDICTIONS — derived from the tenant's own data (brokerages.state, active farm_territories.state,
//      agent_licenses.license_state) through deriveTenantJurisdictions; never a hard-coded place.
//   2. GAP + STALENESS — detectLawRuleGaps over the LAW-RULE REGISTRY (lib/compliance-rules/law-rule-registry.ts,
//      a view over the code gates + state_protected_classes), with verification memory from the ledger.
//   3. RESEARCH — the regulatory watcher's search rail (realRegSearchFetcher, "research" mode through the
//      connector-gateway), entitlement-gated (mayUseAndAfford app.access), METERED (meterVendorSpend →
//      vendor_usage_tracking, system_source law_rule_healing) and COST-CAPPED per pass.
//   4. DRAFT — draftLawRule: deterministic, PRIMARY-cited (.gov / .us), never model-authored; uncited → refused.
//   5. RESOLVE — resolveLawRuleDraft (the owner's rule): a stricter-only, executable, money-free addition is
//      written into state_protected_classes in WARN mode with its citations + evidence; a loosening, a money
//      touch or anything ambiguous becomes an improvement_proposals row (subject_kind law_rule, authority 6 →
//      a human on the tenant admin roster — the compliance officer — decides on the proposals panel).
//   Every act is withActionLedger (compliance.law_rule.*, reason COMPLIANCE_NOTICE) + an audit kernel event.
//
// Tenant: the brokerageId the CRON resolved from its own brokerages read — never a body parameter.

import { applyTenantScope, tenantScope, type TenantScope } from "@/lib/kernel/tenant-scope"
import {
  LAW_RULE_STALE_DAYS,
  buildLawRuleRegistry, deriveTenantJurisdictions, detectLawRuleGaps, draftLawRule, researchQueryFor, resolveLawRuleDraft,
  FEDERAL_JURISDICTION, type LawRule, type LawRuleDraft, type LawRuleFinding, type LawRuleResolution, type StateRuleRow,
} from "@/lib/compliance-rules/law-rule-registry"
import type { RegSearchFetcher } from "@/lib/kernel/regulatory-watcher"
import { HEALING_POLICY_KEY } from "@/lib/kernel/healing-policy"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Svc = any

// TOMBSTONE (wave 139, lane 139F): the per-tenant, per-pass research spend cap (0.10 USD) and call cap (6) moved onto
// the tenant / platform SELF-HEALING POLICY — lib/kernel/healing-policy.ts HEALING_POLICY_DEFAULTS
// (law_rule_research_cap_usd / law_rule_research_max_calls) are the defaults; runLawRuleHealing reads the effective
// caps through loadHealingPolicy (tenant policy under the platform ceiling). The loop is still never unmetered or unbounded.
/** Assumed cost of one research call when the rail does not report one (Tavily advanced ≈ $0.01). */
const RESEARCH_CALL_ESTIMATE_USD = 0.01

const LAW_RULE_ACTION = {
  verify: "compliance.law_rule.verify",
  enable: "compliance.law_rule.enable",
  propose: "compliance.law_rule.propose",
  /** A state finding researched with nothing new: the date it was last looked at, so it waits out the staleness window. */
  research: "compliance.law_rule.research",
} as const

const SYSTEM_SOURCE = "law_rule_healing"

interface LedgerCtx { brokerageId: string; policyKey: string; action: string; actor: { type: "manager"; managerKey: string }; subject: { type: string; id?: string | null; ref?: string | null }; reasonCode: string; reasonDetail: string; idempotencyKey: string; riskClass: string; systemSource: string; detail: Record<string, unknown> }
type LedgerFn = <T>(ctx: LedgerCtx, run: () => Promise<T>, hooks: { settle: (r: T) => { status: "executed" | "failed" | "skipped"; outcome: string; costUsd?: number | null; provider?: string | null }; replay: () => T }, opts?: { client?: unknown }) => Promise<T>

interface LawRuleHealingDeps {
  now?: Date
  search?: RegSearchFetcher
  /** PROOF SEAMS ONLY (scripts/law-rule-healing-guard.ts). The one production caller (app/api/cron/regulatory-watcher)
   *  passes none — scripts/healing-policy-guard.ts proves it — so production caps are always the policy's. */
  budgetUsd?: number
  maxCalls?: number
  /** The resolved self-healing policy (default: loadHealingPolicy — the ONE reader). */
  policy?: import("@/lib/kernel/healing-policy").HealingPolicy
  /** Entitlement (fail closed): default mayUseAndAfford app.access. */
  afford?: (brokerageId: string) => Promise<{ allowed: boolean; reason: string }>
  meter?: (input: { vendorName: string; usageType: string; cost: number; brokerageId: string; systemSource: string; metadata: Record<string, unknown> }) => Promise<boolean>
  propose?: (svc: Svc, input: { brokerageId: string; subjectKind: "law_rule"; subjectKey: string; proposer: "law_rule_healing"; proposedChange: Record<string, unknown>; evidenceRefs: unknown[] }) => Promise<{ ok: boolean; id?: string; existing?: boolean; error?: string }>
  ledger?: LedgerFn
  emit?: (input: { event: string; brokerageId: string; entityType: string; entityId: string | null; metadata: Record<string, unknown>; auditOnly: true; client: unknown }) => Promise<unknown>
}

interface LawRuleHealingResult {
  jurisdictions: string[]
  findings: LawRuleFinding[]
  researched: number
  spentUsd: number
  verified: string[]
  enabledWarn: Array<{ key: string; rowId: string | null }>
  proposed: Array<{ key: string; proposalId: string | null; direction: string; why: string }>
  refused: Array<{ key: string; why: string }>
  refusedRails: string[]
  status: string
}

/** Load the tenant's jurisdictions from its own rows (each rail best-effort; refusals published). THE one loader: the TCPA
 *  gate reads it too (wave 160 LP1). */
export async function loadTenantJurisdictions(svc: Svc, brokerageId: string): Promise<{ jurisdictions: string[]; refusedRails: string[]; unread: boolean }> {
  const refusedRails: string[] = []
  // WAVE 157 (lane 157R.1, ruling D03): the brokerage's state through the ONE canonical reader. When its sources DISAGREE,
  // every candidate is covered here (a stricter pass over more jurisdictions, never a silent pick) and the flag is reported.
  const { readCanonicalBrokerageState } = await import("@/lib/brokerage/get-brokerage-settings")
  const [b, t, l, o, own] = await Promise.all([
    readCanonicalBrokerageState(brokerageId, { client: svc }),
    svc.from("farm_territories").select("state").eq("brokerage_id", brokerageId).eq("is_active", true).limit(500),
    svc.from("agent_licenses").select("license_state").eq("brokerage_id", brokerageId).limit(1000),
    svc.from("locations").select("state, license_state").eq("brokerage_id", brokerageId).eq("status", "active"),
    svc.from("brokerages").select("license_state").eq("id", brokerageId).maybeSingle(),
  ])
  if (o.error) refusedRails.push(`locations: ${o.error.message}`)
  if (own.error) refusedRails.push(`brokerage license state: ${own.error.message}`)
  const offices = (o.data ?? []) as Array<{ state: string | null; license_state: string | null }>
  if (b.readError) refusedRails.push(`brokerages: ${b.readError}`)
  else if (b.flag) refusedRails.push(`brokerage state: ${b.flag}`)
  if (t.error) refusedRails.push(`farm_territories: ${t.error.message}`)
  if (l.error) refusedRails.push(`agent_licenses: ${l.error.message}`)
  const jurisdictions = deriveTenantJurisdictions({
    brokerageState: b.state,
    territoryStates: [...((t.data ?? []) as Array<{ state: string | null }>).map((r) => r.state), ...offices.map((r) => r.state), ...(b.inconsistent ? b.candidates.map((c) => c.value) : [])],
    licenseStates: [...((l.data ?? []) as Array<{ license_state: string | null }>).map((r) => r.license_state), ...offices.map((r) => r.license_state), (own.data as { license_state?: string | null } | null)?.license_state],
  })
  return { jurisdictions, refusedRails, unread: !!(b.readError || t.error || l.error) }
}

/** The registry as THIS tenant sees it: code rules + its jurisdictions' rows + its verification memory (the ledger). */
async function loadLawRuleRegistry(svc: Svc, brokerageId: string, jurisdictions: readonly string[]): Promise<{ ok: true; registry: LawRule[]; researchedAt: Record<string, string> } | { ok: false; error: string }> {
  const states = jurisdictions.filter((j) => j !== FEDERAL_JURISDICTION)
  const rows = states.length ? await svc.from("state_protected_classes").select("*").in("state_code", states).limit(2000) : { data: [], error: null }
  if (rows.error) return { ok: false, error: `state_protected_classes: ${rows.error.message}` }
  const { data: ver, error: verErr } = await svc.from("agent_action_ledger").select("subject_ref, created_at")
    .eq("brokerage_id", brokerageId).eq("action", LAW_RULE_ACTION.verify).eq("status", "executed").order("created_at", { ascending: false }).limit(500)
  if (verErr) return { ok: false, error: `agent_action_ledger: ${verErr.message}` }
  const verifiedAt: Record<string, string> = {}
  for (const v of (ver ?? []) as Array<{ subject_ref: string | null; created_at: string }>) if (v.subject_ref && !verifiedAt[v.subject_ref]) verifiedAt[v.subject_ref] = v.created_at
  const { data: looked, error: lookedErr } = await svc.from("agent_action_ledger").select("subject_ref, created_at")
    .eq("brokerage_id", brokerageId).eq("action", LAW_RULE_ACTION.research).eq("status", "executed").order("created_at", { ascending: false }).limit(1000)
  if (lookedErr) return { ok: false, error: `agent_action_ledger: ${lookedErr.message}` }
  const researchedAt: Record<string, string> = {}
  for (const v of (looked ?? []) as Array<{ subject_ref: string | null; created_at: string }>) if (v.subject_ref && !researchedAt[v.subject_ref]) researchedAt[v.subject_ref] = v.created_at
  return { ok: true, registry: buildLawRuleRegistry((rows.data ?? []) as StateRuleRow[], verifiedAt), researchedAt }
}

/** The state_protected_classes row a WARN auto-enable writes (m744 columns) — the proof asserts the row it lands. */
function warnRowFor(draft: LawRuleDraft, nowIso: string, evidence: Record<string, unknown>): Record<string, unknown> {
  return {
    state_code: draft.jurisdiction, protected_class: draft.name,
    regulation_reference: draft.citations.map((c) => c.title).join("; ").slice(0, 500),
    severity_default: "medium", patterns: draft.patterns, is_active: true,
    rule_scope: draft.scope, source_citations: draft.citations, effective_date: draft.effectiveDate,
    last_verified_at: nowIso, enforcement_mode: "warn", provenance: "law_rule_healing", evidence,
  }
}

/** Run ONE law-rule healing pass for one tenant. Never throws into the cron; every refusal is reported. */
export async function runLawRuleHealing(svc: Svc, brokerageId: string, deps: LawRuleHealingDeps = {}): Promise<LawRuleHealingResult> {
  const unchecked: string[] = []
  const out = await healingPass(svc, brokerageId, deps, unchecked)
  if (unchecked.length) out.status = `could not check: ${unchecked.join("; ")}. ${out.status}`
  return out
}

async function healingPass(svc: Svc, brokerageId: string, deps: LawRuleHealingDeps, unchecked: string[]): Promise<LawRuleHealingResult> {
  const now = deps.now ?? new Date()
  const out: LawRuleHealingResult = { jurisdictions: [], findings: [], researched: 0, spentUsd: 0, verified: [], enabledWarn: [], proposed: [], refused: [], refusedRails: [], status: "" }
  if (!brokerageId) { out.status = "no tenant — nothing run"; return out }

  // Waiting state-rule approvals first: they age whether or not this run finds anything new.
  const swept = (await sweepSharedRuleItems(svc, brokerageId, now)).refusedRails
  out.refusedRails.push(...swept); unchecked.push(...swept)

  const j = await loadTenantJurisdictions(svc, brokerageId)
  out.jurisdictions = j.jurisdictions; out.refusedRails.push(...j.refusedRails)
  if (j.unread) unchecked.push("the states this brokerage works in")
  const reg = await loadLawRuleRegistry(svc, brokerageId, j.jurisdictions)
  // FAIL CLOSED: a registry we cannot read cannot be compared — nothing is drafted or enabled blind.
  if (!reg.ok) { out.refusedRails.push(reg.error); out.status = "registry unreadable — nothing drafted (fail closed)"; return out }
  out.findings = detectLawRuleGaps(reg.registry, j.jurisdictions, now)
  if (out.findings.length === 0) { out.status = "registry current for every tenant jurisdiction"; return out }

  // The autonomy switch (platform god switch and the tenant's pause): off → the loop still observes, escalates and
  // expires (above), and researches, enables and proposes nothing.
  const { autonomyDecision, loadTenantAutonomyHalt } = await import("@/lib/managers/autonomy-gate")
  const { loadPlatformHalt } = await import("@/lib/platform/platform-controls")
  const autonomy = autonomyDecision({ managerKey: "compliance_officer", effective: null, platformHalt: await loadPlatformHalt(svc as never), tenantHalt: await loadTenantAutonomyHalt(brokerageId, svc as never) })
  if (!autonomy.allow) { out.status = `autonomy is off (${autonomy.reason}) — ${out.findings.length} finding(s) reported, nothing researched or enabled`; return out }

  const afford = deps.afford ?? (async (b: string) => {
    const { mayUseAndAfford } = await import("@/lib/billing/billing-access")
    return mayUseAndAfford({ brokerageId: b, capability: "app.access", client: svc })
  })
  const gate = await afford(brokerageId).catch((e: unknown) => ({ allowed: false, reason: `entitlement check threw: ${(e as Error)?.message ?? String(e)}` }))
  if (!gate.allowed) { out.status = `research not entitled (${gate.reason}) — ${out.findings.length} finding(s) reported, nothing researched`; return out }

  const search = deps.search ?? (await import("@/lib/kernel/regulatory-watcher")).realRegSearchFetcher
  const meter = deps.meter ?? (async (input) => (await import("@/lib/vendor-governance/meter-vendor")).meterVendorSpend(input))
  const ledger: LedgerFn = deps.ledger ?? ((await import("@/lib/kernel/action-ledger")).withActionLedger as unknown as LedgerFn)
  const emit = deps.emit ?? (async (input) => (await import("@/lib/kernel/emit")).emitKernelEvent(input))
  const propose = deps.propose ?? (async (client, input) => (await import("@/lib/kernel/improvement-proposals")).proposeImprovement(client, input))
  // Wave 139F — the research caps are the tenant's self-healing policy under the platform ceiling (ONE reader).
  // Unreadable → nothing is researched (fail closed).
  const policy = deps.policy ?? await (await import("@/lib/kernel/healing-policy")).loadHealingPolicy(svc, brokerageId)
  if (!policy.readable) { out.status = `self-healing policy unreadable (${policy.note ?? "no detail"}) — ${out.findings.length} finding(s) reported, nothing researched (fail closed)`; return out }
  const budget = deps.budgetUsd ?? policy.lawRuleResearchCapUsd
  const maxCalls = deps.maxCalls ?? policy.lawRuleResearchMaxCalls
  const week = now.toISOString().slice(0, 10)
  const ctx = (action: string, ref: string, reasonDetail: string, detail: Record<string, unknown>): LedgerCtx => ({
    brokerageId, policyKey: HEALING_POLICY_KEY, action, actor: { type: "manager", managerKey: "compliance_officer" }, subject: { type: "law_rule", ref },
    reasonCode: "COMPLIANCE_NOTICE", reasonDetail: reasonDetail.slice(0, 500), idempotencyKey: `${action}:${brokerageId}:${ref}:${week}`,
    riskClass: "LOW_RISK_WRITE", systemSource: SYSTEM_SOURCE, detail,
  })

  // State findings have their OWN share of the pass: stale federal gates used to take every call. The share is carved
  // out of the tenant's cap, never added to it; a side with fewer findings hands its unused calls to the other.
  const isState = (f: LawRuleFinding) => f.jurisdiction !== FEDERAL_JURISDICTION
  // A state finding looked at with nothing new waits out the same window a verified rule does (federal gates keep
  // their own re-verify cadence).
  const refOf = (f: LawRuleFinding) => f.ruleKey ?? `${f.jurisdiction}.${f.scope}`
  const waiting = (f: LawRuleFinding) => now.getTime() - Date.parse(reg.researchedAt[refOf(f)] ?? "") < LAW_RULE_STALE_DAYS * 86_400_000
  for (const f of out.findings.filter((x) => isState(x) && waiting(x))) out.refused.push({ key: refOf(f), why: `researched ${reg.researchedAt[refOf(f)].slice(0, 10)} with nothing new — next look after ${LAW_RULE_STALE_DAYS} days` })
  const stateQueue = out.findings.filter((f) => isState(f) && !waiting(f)).sort((a, b) => Number(!!a.pending) - Number(!!b.pending))
  const federalQueue = out.findings.filter((f) => !isState(f))
  const passCalls = Math.min(maxCalls, Math.floor((budget + 1e-9) / RESEARCH_CALL_ESTIMATE_USD))
  // ONE call and both sides waiting: they take turns by week (the pass is weekly), so neither side starves.
  const federalTurn = passCalls === 1 && federalQueue.length > 0 && Math.floor(now.getTime() / (7 * 86_400_000)) % 2 === 1
  const stateShare = federalTurn ? 0 : Math.min(stateQueue.length, Math.max(Math.ceil(passCalls / 2), passCalls - federalQueue.length))
  const share = { state: stateShare, federal: passCalls - stateShare }

  for (const finding of [...stateQueue, ...federalQueue]) {
    const side = isState(finding) ? "state" : "federal"
    if (out.researched >= maxCalls) { out.refused.push({ key: finding.ruleKey ?? `${finding.jurisdiction}.${finding.scope}`, why: `research call cap (${maxCalls}) reached this pass` }); continue }
    if (out.spentUsd + RESEARCH_CALL_ESTIMATE_USD > budget + 1e-9) { out.refused.push({ key: finding.ruleKey ?? `${finding.jurisdiction}.${finding.scope}`, why: `research budget $${budget.toFixed(2)} reached this pass` }); continue }
    if (share[side] <= 0) { out.refused.push({ key: finding.ruleKey ?? `${finding.jurisdiction}.${finding.scope}`, why: `this pass's ${side} research budget share is used` }); continue }
    share[side]--
    const query = researchQueryFor(finding)
    const res = await search({ query, brokerageId }).catch(() => ({ answer: null, hits: [], provider: "none" }))
    out.researched++
    if (res.provider === "none") { out.refused.push({ key: finding.ruleKey ?? `${finding.jurisdiction}.${finding.scope}`, why: "research rail unavailable — nothing drafted (nothing fabricated)" }); continue }
    const cost = typeof (res as { cost?: number }).cost === "number" && (res as { cost?: number }).cost! > 0 ? (res as { cost?: number }).cost! : RESEARCH_CALL_ESTIMATE_USD
    out.spentUsd += cost
    await meter({ vendorName: res.provider, usageType: "web_research", cost, brokerageId, systemSource: SYSTEM_SOURCE, metadata: { query, finding: finding.kind, jurisdiction: finding.jurisdiction, scope: finding.scope } }).catch(() => false)

    const drafted = draftLawRule(finding, res.hits ?? [], reg.registry)
    // Nothing new for a state finding → its last-researched date goes on the ledger.
    const nothingNew = async (why: string) => {
      if (side !== "state") return
      await ledger(ctx(LAW_RULE_ACTION.research, refOf(finding), why, { query, provider: res.provider, finding }), async () => true,
        { settle: () => ({ status: "executed", outcome: "nothing_new", costUsd: 0, provider: res.provider }), replay: () => true }, { client: svc })
        .catch((e: unknown) => { out.refusedRails.push((e as Error).message) })
    }
    if (!drafted.ok) { out.refused.push({ key: finding.ruleKey ?? `${finding.jurisdiction}.${finding.scope}`, why: `${drafted.reason}: ${drafted.why}` }); await nothingNew(drafted.why); continue }
    const changes = () => out.verified.length + out.enabledWarn.length + out.proposed.length
    const before = changes(), railsBefore = out.refusedRails.length
    for (const draft of drafted.drafts) {
      const resolution: LawRuleResolution = resolveLawRuleDraft(draft, reg.registry)
      const evidence = { query, provider: res.provider, citations: draft.citations, effective_date: draft.effectiveDate, excerpt: draft.evidence.slice(0, 1500), finding, resolution }
      if (resolution.route === "refused") { out.refused.push({ key: draft.key, why: resolution.why }); continue }
      if (resolution.route === "verify") {
        const ok = await ledger(ctx(LAW_RULE_ACTION.verify, draft.key, resolution.why, evidence), async () => {
          if (draft.targetRowId) {
            const { data, error } = await svc.from("state_protected_classes").update({ last_verified_at: now.toISOString(), source_citations: draft.citations }).eq("id", draft.targetRowId).select("id")
            if (error) throw new Error(`state_protected_classes verify refused: ${error.message}`)
            if (!Array.isArray(data) || data.length !== 1) throw new Error("state_protected_classes verify matched no row")
          }
          return true
        }, { settle: () => ({ status: "executed", outcome: "verified", costUsd: cost, provider: res.provider }), replay: () => true }, { client: svc }).catch((e: unknown) => { out.refusedRails.push((e as Error).message); return false })
        if (ok) out.verified.push(draft.key)
        continue
      }
      if (resolution.route === "auto_enable_warn") {
        // A replayed claim (already enabled this day) returns undefined — counted nowhere, done once.
        const rowId = await ledger<string | null | undefined>(ctx(LAW_RULE_ACTION.enable, draft.key, resolution.why, evidence), async () => {
          const { data, error } = await svc.from("state_protected_classes").insert(warnRowFor(draft, now.toISOString(), evidence)).select("id")
          if (error) throw new Error(`state_protected_classes insert refused: ${error.message}`)
          return ((Array.isArray(data) ? data[0] : data)?.id as string | undefined) ?? null
        }, { settle: (id) => ({ status: id ? "executed" : "failed", outcome: id ? "enabled_warn" : "no_row", costUsd: cost, provider: res.provider }), replay: () => undefined }, { client: svc }).catch((e: unknown) => { out.refusedRails.push((e as Error).message); return undefined })
        if (rowId === undefined) continue
        out.enabledWarn.push({ key: draft.key, rowId })
        await emit({ event: "law_rule.auto_enabled_warn", brokerageId, entityType: "state_protected_class", entityId: rowId, metadata: { key: draft.key, jurisdiction: draft.jurisdiction, scope: draft.scope, citations: draft.citations, why: resolution.why }, auditOnly: true, client: svc }).catch(() => null)
        continue
      }
      // compliance_officer — a human decides (loosening, money, ambiguous).
      const subjectKey = `law_rule:${draft.key}`
      let already = false
      const p = await ledger<string | null | undefined>(ctx(LAW_RULE_ACTION.propose, draft.key, resolution.why, evidence), async () => {
        // A draft no evaluator runs still lands on the survivor — INACTIVE and unverified, so it never reads as covered.
        if (draft.change === "add" && !draft.executable && draft.jurisdiction !== FEDERAL_JURISDICTION) {
          const { data: have, error: readErr } = await svc.from("state_protected_classes").select("id").eq("state_code", draft.jurisdiction).eq("protected_class", draft.name).limit(1)
          if (readErr) throw new Error(`state_protected_classes read refused: ${readErr.message}`)
          if (!(have ?? []).length) {
            const { error } = await svc.from("state_protected_classes").insert({ ...warnRowFor(draft, now.toISOString(), { ...evidence, status: "unverified" }), is_active: false, last_verified_at: null }).select("id")
            if (error) throw new Error(`unverified rule row refused: ${error.message}`)
          }
        }
        const proposal = await propose(svc, { brokerageId, subjectKind: "law_rule", subjectKey, proposer: "law_rule_healing", proposedChange: { draft, direction: resolution.direction, why: resolution.why, summary: `${draft.change} ${draft.scope} rule for ${draft.jurisdiction}: ${draft.name}` }, evidenceRefs: draft.citations })
        if (!proposal.ok) throw new Error(`law-rule proposal not recorded: ${proposal.error ?? "unknown"}`)
        already = proposal.existing === true
        return proposal.id ?? null
      }, { settle: (id) => ({ status: id ? "executed" : "failed", outcome: id ? "proposed_to_compliance_officer" : "no_proposal", costUsd: cost, provider: res.provider }), replay: () => undefined }, { client: svc }).catch((e: unknown) => { out.refusedRails.push((e as Error).message); return undefined })
      if (p === undefined || already) continue
      out.proposed.push({ key: draft.key, proposalId: p, direction: resolution.direction, why: resolution.why })
      await emit({ event: "law_rule.proposed", brokerageId, entityType: "improvement_proposal", entityId: p, metadata: { key: draft.key, direction: resolution.direction, why: resolution.why, citations: draft.citations }, auditOnly: true, client: svc }).catch(() => null)
    }
    // A refused write is not "nothing new": it is retried.
    if (changes() === before && out.refusedRails.length === railsBefore) await nothingNew("no new rule, proposal or verification")
  }
  out.status = `${out.findings.length} finding(s): ${out.verified.length} verified, ${out.enabledWarn.length} enabled (warn), ${out.proposed.length} to the compliance officer, ${out.refused.length} refused; $${out.spentUsd.toFixed(3)} researched`
  return out
}

/**
 * PURE — does applying this draft write a state_protected_classes row? Those rows carry no brokerage_id: one write
 * changes the rule for EVERY tenant in the state, and there is no tenant overlay, so only platform staff apply one.
 */
export function writesSharedStateRule(draft: LawRuleDraft | null | undefined): boolean {
  if (!draft) return false
  return draft.change === "loosen" ? !!draft.targetRowId : draft.change === "add" && draft.executable === true
}

export const PLATFORM_ONLY_RULE_CHANGE = "state rules are shared by every brokerage in the state — only platform staff apply this change (your approval stands as your recommendation)"

/**
 * A compliance officer's APPROVED law-rule proposal, applied through the rule's survivor (state_protected_classes).
 * Called ONLY by lib/kernel/improvement-proposals.ts applyChange (promote / rollback — the human-gated door).
 * An add enables the row in ENFORCE mode (or promotes its warn row); a loosen deactivates the target row.
 * A non-executable draft (a code gate, a scope no evaluator runs) has no row writer: the approval is the review.
 */
export async function applyLawRuleProposal(svc: Svc, brokerageId: string, draft: LawRuleDraft, direction: "promote" | "rollback", by: { platformStaff?: boolean } = {}): Promise<{ writer: string; previous: unknown }> {
  if (!draft || typeof draft !== "object" || !draft.jurisdiction || !Array.isArray(draft.citations) || draft.citations.length === 0) throw new Error("the law-rule proposal carries no cited draft — nothing to apply")
  if (draft.change === "verify") throw new Error("a verification is recorded by the healing loop — nothing to promote")
  // FAIL CLOSED: a caller that did not establish platform staff writes nothing to a shared row.
  if (writesSharedStateRule(draft) && by.platformStaff !== true) throw new Error(PLATFORM_ONLY_RULE_CHANGE)
  if (draft.change === "loosen") {
    if (!draft.targetRowId) throw new Error(`the loosened rule ${draft.targetKey ?? draft.key} is a code gate — a developer changes ${draft.targetKey ?? "it"}; the approval is the review`)
    const { data, error } = await svc.from("state_protected_classes").update({ is_active: direction === "rollback", provenance: "compliance_officer" }).eq("id", draft.targetRowId).select("id")
    if (error) throw new Error(`state_protected_classes refused: ${error.message}`)
    if (!Array.isArray(data) || data.length !== 1) throw new Error("the loosened rule's row is gone — nothing deactivated")
    return { writer: "state_protected_classes.is_active", previous: { is_active: direction === "promote" } }
  }
  if (!draft.executable) throw new Error(`no evaluator runs a ${draft.scope} rule as drafted — the approval is the review; the gate is implemented in code`)
  const { data: have, error: readErr } = await svc.from("state_protected_classes").select("id, enforcement_mode, is_active").eq("state_code", draft.jurisdiction).eq("protected_class", draft.name).limit(1)
  if (readErr) throw new Error(`state_protected_classes read refused: ${readErr.message}`)
  const row = (have ?? [])[0] as { id: string; enforcement_mode?: string | null; is_active?: boolean | null } | undefined
  if (direction === "rollback") {
    if (!row) throw new Error("the enabled rule's row is gone — nothing to roll back")
    const { data, error } = await svc.from("state_protected_classes").update({ is_active: false }).eq("id", row.id).select("id")
    if (error || !Array.isArray(data) || data.length !== 1) throw new Error(`rollback not applied: ${error?.message ?? "matched no row"}`)
    return { writer: "state_protected_classes.is_active", previous: { is_active: true } }
  }
  if (row) {
    const { data, error } = await svc.from("state_protected_classes").update({ enforcement_mode: "enforce", is_active: true, provenance: "compliance_officer", source_citations: draft.citations }).eq("id", row.id).select("id")
    if (error || !Array.isArray(data) || data.length !== 1) throw new Error(`promotion not applied: ${error?.message ?? "matched no row"}`)
    return { writer: "state_protected_classes.enforcement_mode", previous: { enforcement_mode: row.enforcement_mode ?? "enforce", is_active: row.is_active !== false } }
  }
  const ins = { ...warnRowFor(draft, new Date().toISOString(), { approved_by: "compliance_officer", brokerage_id: brokerageId }), enforcement_mode: "enforce", provenance: "compliance_officer" }
  const { data, error } = await svc.from("state_protected_classes").insert(ins).select("id")
  if (error || !(Array.isArray(data) ? data[0] : data)) throw new Error(`rule not written: ${error?.message ?? "no row"}`)
  return { writer: "state_protected_classes.insert", previous: null }
}

// ── THE PLATFORM ITEM (the exception center, lib/kernel/exception-center.ts) ────────────────────────────────────────────
// An APPROVED law-rule change waits on platform staff (a shared state row) or on an engineering change. That wait is ONE
// exception item on the append-only self_heal_events ledger (flow shared_state_rule), read by the platform sentinel on the
// continuity board; no second approval list. It is raised once, escalated once when overdue, and expires with the asker told
// (autonomy loop rules 5 and 6).
export const SHARED_RULE_FLOW = "shared_state_rule"
export const SHARED_RULE_ESCALATE_DAYS = 7
export const SHARED_RULE_EXPIRE_DAYS = 30
const SHARED_RULE_NOTIFY_TRIES = 4
export const NEEDS_ENGINEERING = "needs an engineering change — nothing runs a rule of this kind as drafted, so there is no row to apply; the approval is the review"

type Direction = "promote" | "rollback"
interface SharedItemRow { id: string; brokerage_id: string; subject: string; outcome: string; detail: Record<string, unknown> | null; created_at: string }

/** The one open row per proposal (the latest escalation that no later closer ended). Pure. */
function openSharedItems(rows: SharedItemRow[]): SharedItemRow[] {
  const last = new Map<string, SharedItemRow>()
  for (const r of [...rows].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) last.set(r.subject, r)
  return [...last.values()].filter((r) => r.outcome === "escalated")
}

/** Every ledger row of this flow, paged to the end (a cap would hide waiting rules). THROWS on a refused read. */
export async function loadSharedRuleRows(svc: Svc, scope: { tenant: TenantScope; proposalId?: string }): Promise<SharedItemRow[]> {
  const out: SharedItemRow[] = []
  for (let from = 0; ; from += 1000) {
    let q = svc.from("self_heal_events").select("id, brokerage_id, subject, outcome, detail, created_at").eq("domain", "data_flow").eq("action", SHARED_RULE_FLOW)
    q = applyTenantScope(q, scope.tenant) // a missing tenant id can never read every tenant: the platform queue says platformScope
    if (scope.proposalId) q = q.eq("subject", scope.proposalId)
    const { data, error } = await q.order("created_at", { ascending: true }).range(from, from + 999)
    if (error) throw new Error(`waiting state rules could not be read: ${error.message}`)
    out.push(...((data ?? []) as SharedItemRow[]))
    if ((data ?? []).length < 1000) return out
  }
}

async function appendSharedRow(svc: Svc, brokerageId: string, proposalId: string, outcome: "escalated" | "resolved" | "dismissed", detail: Record<string, unknown>) {
  const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
  const written = await recordSelfHeal(svc, { brokerageId, domain: "data_flow", subject: proposalId, action: SHARED_RULE_FLOW, outcome, detail: { ...detail, flow: SHARED_RULE_FLOW } })
  if (!written) throw new Error(`the waiting item for ${proposalId} was NOT written (self_heal_events refused it)`)
}

/** Raise the item (idempotent: an open item for the same direction is left alone). Returns true when a row was written. */
export async function raiseSharedRuleItem(svc: Svc, input: { brokerageId: string; proposalId: string; draft: LawRuleDraft | null | undefined; direction: Direction; summary?: string | null; askerUserId?: string | null; since?: string | null }): Promise<boolean> {
  const open = openSharedItems(await loadSharedRuleRows(svc, { tenant: tenantScope(input.brokerageId, "law-rule-healing raise"), proposalId: input.proposalId }))[0]
  if (open && open.detail?.direction === input.direction) return false
  const applicable = writesSharedStateRule(input.draft)
  await appendSharedRow(svc, input.brokerageId, input.proposalId, "escalated", {
    direction: input.direction, applicable, summary: input.summary ?? null, asker: input.askerUserId ?? null, since: input.since ?? new Date().toISOString(), stage: "raised",
    reason: `${input.summary ?? "A state rule change"} — ${applicable ? PLATFORM_ONLY_RULE_CHANGE : NEEDS_ENGINEERING}`,
  })
  return true
}

/** Append-only closure of the open item, if there is one. */
export async function closeSharedRuleItem(svc: Svc, brokerageId: string, proposalId: string, closure: "resolved" | "dismissed"): Promise<void> {
  const open = openSharedItems(await loadSharedRuleRows(svc, { tenant: tenantScope(brokerageId, "law-rule-healing close"), proposalId }))[0]
  if (open) await appendSharedRow(svc, brokerageId, proposalId, closure, { direction: open.detail?.direction ?? null })
}

/** Non-null = the change this proposal asks for is already in force, worded for its asker (no tenant is named). THROWS on a refused read. */
async function sameChangeInForce(svc: Svc, brokerageId: string, proposalId: string): Promise<string | null> {
  const { data: mine, error } = await svc.from("improvement_proposals").select("subject_key, proposed_change").eq("id", proposalId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) throw new Error(`the proposal could not be read: ${error.message}`)
  const draft = (mine as { proposed_change?: { draft?: LawRuleDraft } } | null)?.proposed_change?.draft
  if (!draft || !writesSharedStateRule(draft)) return null
  const base = svc.from("state_protected_classes").select("id, is_active, enforcement_mode")
  const { data: rows, error: rErr } = draft.change === "loosen"
    ? await base.eq("id", draft.targetRowId)
    : await base.eq("state_code", draft.jurisdiction).eq("protected_class", draft.name)
  if (rErr) throw new Error(`state_protected_classes could not be read: ${rErr.message}`)
  const row = (rows ?? [])[0] as { is_active?: boolean | null; enforcement_mode?: string | null } | undefined
  const done = draft.change === "loosen" ? row?.is_active === false : !!row && row.is_active !== false && row.enforcement_mode !== "warn"
  if (!done) return null
  const { data: other, error: oErr } = await svc.from("improvement_proposals").select("brokerage_id").eq("subject_kind", "law_rule").eq("subject_key", (mine as { subject_key: string }).subject_key).eq("status", "PROMOTED")
  if (oErr) throw new Error(`applied proposals could not be read: ${oErr.message}`)
  const elsewhere = ((other ?? []) as Array<{ brokerage_id: string }>).some((o) => o.brokerage_id !== brokerageId)
  const state = draft.change === "loosen" ? `"${draft.name}" is switched off` : `"${draft.name}" is enforced`
  return `${elsewhere ? "an equivalent rule approved by another brokerage was applied" : "the same change is already in force"}: ${state} in ${draft.jurisdiction} for every brokerage, so there is nothing left to apply`
}

/**
 * The tenant's waiting state rules, on the healing run's cadence: raise any approval that has no item, escalate an
 * overdue one once to platform staff, and expire one nobody decided, telling whoever asked.
 */
async function sweepSharedRuleItems(svc: Svc, brokerageId: string, now: Date): Promise<{ raised: number; escalated: number; expired: number; refusedRails: string[] }> {
  const out = { raised: 0, escalated: 0, expired: 0, refusedRails: [] as string[] }
  try {
    const { data: approved, error } = await svc.from("improvement_proposals").select("id, proposed_change, decided_at, decided_by")
      .eq("brokerage_id", brokerageId).eq("subject_kind", "law_rule").eq("status", "APPROVED")
    if (error) throw new Error(`approved law-rule proposals could not be read: ${error.message}`)
    const known = new Set((await loadSharedRuleRows(svc, { tenant: tenantScope(brokerageId, "law-rule-healing sweep") })).map((r) => r.subject))
    for (const p of (approved ?? []) as Array<{ id: string; proposed_change: { draft?: LawRuleDraft; summary?: string } | null; decided_at: string | null; decided_by: string | null }>) {
      if (known.has(p.id)) continue
      if (await raiseSharedRuleItem(svc, { brokerageId, proposalId: p.id, draft: p.proposed_change?.draft, direction: "promote", summary: p.proposed_change?.summary, askerUserId: p.decided_by, since: p.decided_at ?? now.toISOString() })) out.raised++
    }
    // A rollback request whose item was never written (refused insert) is raised now.
    const { data: promoted, error: pErr } = await svc.from("improvement_proposals").select("id, proposed_change, evaluation")
      .eq("brokerage_id", brokerageId).eq("subject_kind", "law_rule").eq("status", "PROMOTED")
    if (pErr) throw new Error(`applied law-rule proposals could not be read: ${pErr.message}`)
    const itemRows = await loadSharedRuleRows(svc, { tenant: tenantScope(brokerageId, "law-rule-healing sweep") })
    for (const p of (promoted ?? []) as Array<{ id: string; proposed_change: { draft?: LawRuleDraft; summary?: string } | null; evaluation: { rollback_requested?: { by: string | null; at: string } } | null }>) {
      const asked = p.evaluation?.rollback_requested
      if (!asked || itemRows.some((r) => r.subject === p.id && r.detail?.direction === "rollback")) continue
      if (await raiseSharedRuleItem(svc, { brokerageId, proposalId: p.id, draft: p.proposed_change?.draft, direction: "rollback", summary: p.proposed_change?.summary, askerUserId: asked.by, since: asked.at })) out.raised++
    }
    for (const item of openSharedItems(await loadSharedRuleRows(svc, { tenant: tenantScope(brokerageId, "law-rule-healing sweep") }))) {
      const d = item.detail ?? {}
      const days = (now.getTime() - new Date(String(d.since ?? item.created_at)).getTime()) / 86_400_000
      const summary = String(d.summary ?? "A state rule change")
      const tellAsker = async (title: string, body: string) => {
        if (!d.asker) return
        const { error: nErr } = await svc.from("notifications").insert({ brokerage_id: brokerageId, user_id: d.asker, type: "law_rule.expired", title, body: body.slice(0, 480), entity_type: "improvement_proposal", entity_id: item.subject, channel: "in_app", priority: "medium", is_read: false })
        if (nErr) out.refusedRails.push(`the asker was not told: ${nErr.message}`)
      }
      // Close a waiting approval with its reason: ledgered, rejected through the proposal door, item closed.
      const close = async (why: string, outcome: "expired" | "already_in_force") => {
        const { withActionLedger } = await import("@/lib/kernel/action-ledger")
        return withActionLedger<{ ok: true } | { ok: false; error: string }>(
          { brokerageId, action: "compliance.law_rule.expire", actor: { type: "manager", managerKey: "compliance_officer" }, subject: { type: "improvement_proposal", id: item.subject }, reasonCode: "COMPLIANCE_NOTICE", reasonDetail: why.slice(0, 500), idempotencyKey: `compliance.law_rule.expire:${item.subject}:${String(d.direction)}:${String(d.since)}`, riskClass: "LOW_RISK_WRITE", systemSource: SYSTEM_SOURCE, detail: { direction: d.direction, outcome } },
          async () => {
            if (d.direction !== "promote") { await closeSharedRuleItem(svc, brokerageId, item.subject, "dismissed"); return { ok: true as const } }
            const { decideProposal } = await import("@/lib/kernel/improvement-proposals")
            const r = await decideProposal(svc, { brokerageId, id: item.subject, decision: "reject", actor: { type: "system" }, reason: why })
            return r.ok ? { ok: true as const } : { ok: false as const, error: r.error }
          },
          { settle: (r) => (r.ok ? { status: "executed", outcome } : { status: "failed", outcome: "refused", error: r.error }), replay: (claim) => ({ ok: false as const, error: claim.kind === "replay" ? "already recorded" : `the ledger refused it: ${claim.kind}` }) },
          { client: svc },
        )
      }
      // Another approval of the same change may already be in force: say exactly that.
      const inForce = d.direction === "promote" ? await sameChangeInForce(svc, brokerageId, item.subject) : null
      if (inForce) {
        const r = await close(inForce, "already_in_force")
        if (!r.ok) { out.refusedRails.push(`not closed (${item.subject}): ${r.error}`); continue }
        await tellAsker("Your state rule change is already in force", `${summary} — ${inForce}.`)
        out.expired++
      } else if (days >= SHARED_RULE_EXPIRE_DAYS) {
        const why = `expired: platform staff did not decide it within ${SHARED_RULE_EXPIRE_DAYS} days`
        const r = await close(why, "expired")
        if (!r.ok) { out.refusedRails.push(`expiry refused for ${item.subject}: ${r.error}`); continue }
        await tellAsker("A state rule change expired unapplied", `${summary} — ${why}. This approval changed nothing; approve it again when it can be applied.`)
        out.expired++
      } else if (days >= SHARED_RULE_ESCALATE_DAYS && d.stage !== "overdue") {
        const today = now.toISOString().slice(0, 10)
        if (d.lastTry === today) continue
        const { notifyPlatformStaff } = await import("@/lib/notifications/platform-staff")
        const told = await notifyPlatformStaff(svc as never, { type: "law_rule.waiting", title: "A state rule change is overdue", body: summary, entityType: "improvement_proposal", entityId: item.subject })
        const tries = Number(d.notifyTries ?? 0) + 1
        const waited = `Waiting ${Math.floor(days)} days. ${String(d.reason ?? "")}`
        if (told === 0) out.refusedRails.push(`nobody on the platform could be told about ${item.subject} (try ${tries} of ${SHARED_RULE_NOTIFY_TRIES})`)
        // Marked overdue only when somebody was told, or the tries are used up (then the item says so).
        const overdue = told > 0 || tries >= SHARED_RULE_NOTIFY_TRIES
        await appendSharedRow(svc, brokerageId, item.subject, "escalated", { ...d, notifyTries: tries, lastTry: today, ...(overdue ? { stage: "overdue", reason: told > 0 ? waited : `${waited} Nobody on the platform could be notified.` } : {}) })
        if (overdue) out.escalated++
      }
    }
  } catch (e) {
    out.refusedRails.push((e as Error)?.message ?? String(e))
  }
  return out
}
