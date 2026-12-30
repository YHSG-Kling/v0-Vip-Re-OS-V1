#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/law-rule-healing-guard.ts   (npm run test:law-rule-healing) — no network, no DB (in-memory client + seams).
 *
 * WAVE 138 (lane 138C) — LAW-RULE SELF-HEALING + the compliance / coaching capabilities.
 * Owner: compliance_officer. Co-owners named in prose: data_steward (state_protected_classes, the rows the loop
 * writes, and the jurisdiction reads) and recruiting_manager (the agent_coaching_assign capability).
 *
 * WHAT IT ASSERTS (the RULE, never a waypoint):
 *   A  the registry: every code rule declares jurisdiction, primary citations, scope, strictness and an
 *      implementing file that exists; a state row projects with defaults; verification evidence overlays.
 *   B  jurisdictions are DERIVED from tenant rows (brokerage / territory / license states), never listed —
 *      the two modules carry no quoted state code in stripped source (NEGATIVE CONTROL: a planted one is
 *      caught) and both sit in the location-literal census.
 *   C  gap + staleness detection (missing scope; never-verified / old rule stale; POSITIVE CONTROL: a fresh one is not).
 *   D  citations required: an uncited draft is refused at draft AND at resolution; only .gov / .us count.
 *   E  STRICTER-ONLY auto-enable in WARN mode (POSITIVE CONTROL) — the written row is warn / law_rule_healing,
 *      cited, with evidence; ledgered (compliance.law_rule.enable, COMPLIANCE_NOTICE); audit event; research metered.
 *   F  a LOOSENING, a MONEY touch and an AMBIGUOUS draft each become a law_rule proposal (a human) — never a write.
 *   G  the research cost cap and the entitlement gate hold (fail closed); an unreadable registry drafts nothing.
 *   H  no model-authored text reaches a licensed appraiser: the law-rule modules and the two capability workers
 *      import no model helper and touch no vendor table (NEGATIVE CONTROL planted); the appraiser rule still refuses.
 *   I  the proposal kernel: law_rule is owner-level, an uncited draft FAILS evaluation, a manager never promotes it,
 *      a human admin may; approval writes ENFORCE through applyLawRuleProposal; a code-gate loosening is refused.
 *   J  the new capabilities are OWNED and DELEGABLE: registry + owner + worker, the strategy gaps closed, the
 *      latest CHECK definer holds every capability key (derived), voice-withheld, coaching worker tenant-scoped.
 *   K  wiring + registration: the weekly cron runs the loop; its cron owner is compliance_officer; package chain
 *      membership; MAINTENANCE_DOMAINS owner + co-owners in prose.
 *
 * BLIND SPOTS (published): the research rail is faked (no live search is proven here); the evaluator's warn branch
 * is asserted on stripped source (state-fair-housing.ts is server-only); the coaching worker's happy path runs the
 * adaptive development cycle, proven by test:adaptive-development, not re-run here.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join } from "node:path"
import Module from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import {
  CODE_LAW_RULES, LAW_RULE_SCOPES, FEDERAL_JURISDICTION, LAW_RULE_STALE_DAYS, buildLawRuleRegistry,
  deriveTenantJurisdictions, detectLawRuleGaps, isPrimarySourceUrl, draftLawRule, resolveLawRuleDraft, type LawRuleDraft,
} from "../lib/compliance-rules/law-rule-registry"
import { runLawRuleHealing, applyLawRuleProposal } from "../lib/kernel/law-rule-healing"
// The ledger's action grammar (domain.entity.action) — the names the loop writes and its registry reads back.
const LAW_RULE_ACTION = { verify: "compliance.law_rule.verify", enable: "compliance.law_rule.enable", propose: "compliance.law_rule.propose" } as const
import { PROPOSAL_SUBJECT_KINDS, PROPOSERS, PROPOSAL_AUTHORITY, OWNER_AUTHORITY_LEVEL, evaluateImprovement, promotionDecision, promoteProposal } from "../lib/kernel/improvement-proposals"
import { APP_CAPABILITY_REGISTRY, type AppCapability } from "../lib/agentic-os/app-capability-registry"
import { CAPABILITY_MANAGER } from "../lib/agentic-os/capability-ownership"
import { DELEGATION_WORKERS } from "../lib/kernel/manager-delegation"
import { PLATFORM_STRATEGY_LIBRARY } from "../lib/kernel/strategy-library"
import { VOICE_WITHHELD } from "../lib/voice-admin/kernel-command-surface"
import { modelAuthoredToVendorVerdict } from "../lib/vendors/appraiser-independence"
import { MAINTENANCE_DOMAINS, CRON_MANAGER } from "../lib/kernel/manager-registry"

const ROOT = process.cwd()
let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) } else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
const src = (p: string) => readFileSync(join(ROOT, p), "utf8")

// ── the in-memory client (select / eq / in / is / order / limit / insert / update / maybeSingle) ──
type Row = Record<string, any>
function mem(tables: Record<string, Row[]>, refuse: Set<string> = new Set()) {
  let seq = 0
  const writes: Array<{ table: string; op: string; payload: any }> = []
  function from(table: string) {
    const rows = (tables[table] ??= [])
    const filters: Array<(r: Row) => boolean> = []
    let op: "select" | "insert" | "update" = "select", payload: any = null, lim = Infinity, skip = 0
    const exec = async (): Promise<{ data: any; error: any }> => {
      if (refuse.has(table)) return { data: null, error: { message: `refused ${table}` } }
      if (op === "insert") {
        const list = (Array.isArray(payload) ? payload : [payload]).map((p: Row) => ({ id: `row-${++seq}`, created_at: new Date().toISOString(), ...p }))
        rows.push(...list); writes.push({ table, op, payload }); return { data: list, error: null }
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)))
      if (op === "update") { for (const r of hit) Object.assign(r, payload); writes.push({ table, op, payload }); return { data: hit.map((r) => ({ id: r.id })), error: null } }
      return { data: hit.slice(skip, skip + lim), error: null }
    }
    const api: any = {
      select: () => api, order: () => api, limit: (n: number) => { lim = n; return api }, range: (a: number, b: number) => { skip = a; lim = b - a + 1; return api },
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return api },
      in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return api },
      or: () => api,
      is: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return api },
      insert: (p: unknown) => { op = "insert"; payload = p; return api },
      update: (p: unknown) => { op = "update"; payload = p; return api },
      maybeSingle: async () => { const r = await exec(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error } },
      single: async () => api.maybeSingle(),
      then: (res: any, rej: any) => exec().then(res, rej),
    }
    return api
  }
  return { from, tables, writes }
}

// Fixture jurisdiction codes are DELIBERATELY not real states (the rule is derivation, not a list).
const J1 = "QX", J2 = "QY"
const BROKERAGE = "b-1"
const GOV = (p: string) => `https://legislature.example.gov/${p}`

function seams(opts: { hits: (query: string) => Array<{ title: string; url: string; snippet: string }>; afford?: boolean; budgetUsd?: number; maxCalls?: number }) {
  const ledgered: any[] = [], emitted: any[] = [], metered: any[] = [], proposals: any[] = []
  return {
    ledgered, emitted, metered, proposals,
    deps: {
      now: new Date("2026-10-07T12:00:00Z"),
      budgetUsd: opts.budgetUsd, maxCalls: opts.maxCalls,
      afford: async () => ({ allowed: opts.afford !== false, reason: opts.afford === false ? "past_due" : "ok" }),
      search: async ({ query }: { query: string }) => ({ answer: null, hits: opts.hits(query), provider: "tavily", cost: 0.01 }),
      meter: async (i: any) => { metered.push(i); return true },
      propose: async (_svc: unknown, i: any) => { proposals.push(i); return { ok: true, id: `prop-${proposals.length}`, existing: false } },
      ledger: (async (ctx: any, run: () => Promise<any>, hooks: any) => { const r = await run(); ledgered.push({ ctx, settle: hooks.settle(r) }); return r }) as any,
      emit: async (i: any) => { emitted.push(i); return { inserted: true } },
    },
  }
}

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" Law-rule self-healing + compliance / coaching capabilities")
  console.log("══════════════════════════════════════════════════")

  console.log("\nA. the registry")
  check("A1 every code rule declares jurisdiction, ≥1 PRIMARY citation, a known scope, strictness and an existing implementing file",
    CODE_LAW_RULES.length > 0 && CODE_LAW_RULES.every((r) => r.jurisdiction === FEDERAL_JURISDICTION && r.citations.length > 0 && r.citations.every((c) => isPrimarySourceUrl(c.url)) && (LAW_RULE_SCOPES as readonly string[]).includes(r.scope) && !!r.strictness && existsSync(join(ROOT, r.file))),
    CODE_LAW_RULES.filter((r) => !existsSync(join(ROOT, r.file))).map((r) => r.file).join(", "))
  const projected = buildLawRuleRegistry([{ id: "s1", state_code: J1.toLowerCase(), protected_class: "source of income", regulation_reference: "Code §1" }]).find((r) => r.rowId === "s1")!
  check("A2 a pre-m744 state row projects with honest defaults (advertising / enforce / seed / never verified)", projected.jurisdiction === J1 && projected.scope === "advertising" && projected.enforcement === "enforce" && projected.provenance === "seed" && projected.lastVerifiedAt === null && projected.citations.length === 1)
  const withVer = buildLawRuleRegistry([], { "us.advertising.x": "2026-01-01T00:00:00Z", [CODE_LAW_RULES[0].key]: "2026-09-01T00:00:00Z" })
  check("A3 ledger verification evidence overlays a rule's last verified", withVer.find((r) => r.key === CODE_LAW_RULES[0].key)?.lastVerifiedAt === "2026-09-01T00:00:00Z")

  console.log("\nB. jurisdictions are derived, never listed")
  const derived = deriveTenantJurisdictions({ brokerageState: J1.toLowerCase(), territoryStates: [J2, null, "", "not-a-state"], licenseStates: [J1] })
  check("B1 federal + every two-letter state the tenant's own rows name (deduped, sorted, junk dropped)", JSON.stringify(derived) === JSON.stringify([FEDERAL_JURISDICTION, J1, J2]), JSON.stringify(derived))
  check("B2 a tenant with no state data operates under federal law only", JSON.stringify(deriveTenantJurisdictions({})) === JSON.stringify([FEDERAL_JURISDICTION]))
  const QUOTED_CODE = /["'`](A[LKZR]|C[AOT]|DE|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]|DC)["'`]/
  const MODS = ["lib/compliance-rules/law-rule-registry.ts", "lib/kernel/law-rule-healing.ts"]
  const leaks = MODS.filter((m) => QUOTED_CODE.test(stripComments(src(m))))
  check("B3 neither law-rule module carries a quoted state code (stripped source)", leaks.length === 0, leaks.join(", "))
  check("B4 NEGATIVE CONTROL — a planted quoted state code IS caught", QUOTED_CODE.test(stripComments(src(MODS[0]) + `\nconst x = "TX"\n`)))
  const census = stripComments(src("scripts/location-literal-census-guard.ts"))
  check("B5 both modules sit in the location-literal census (test:location-literal-census holds them to zero)", MODS.every((m) => census.includes(`"${m}"`)))
  const heal = stripComments(src("lib/kernel/law-rule-healing.ts"))
  // WAVE 157 (157R.1, ruling D03): the tenant's own state now comes through the ONE canonical reader, on the pass's client.
  check("B6 the loader reads the tenant's own state, active territories and license states", /readCanonicalBrokerageState\(brokerageId, \{ client: svc \}\)/.test(heal) && /from\("farm_territories"\)\.select\("state"\)/.test(heal) && /from\("agent_licenses"\)\.select\("license_state"\)/.test(heal))

  console.log("\nC. gap + staleness detection")
  const now = new Date("2026-10-07T12:00:00Z")
  const fresh = new Date(now.getTime() - 10 * 86_400_000).toISOString()
  const old = new Date(now.getTime() - (LAW_RULE_STALE_DAYS + 5) * 86_400_000).toISOString()
  const reg = buildLawRuleRegistry([
    { id: "r1", state_code: J1, protected_class: "marital status", regulation_reference: "Code §2", last_verified_at: old },
    { id: "r2", state_code: J1, protected_class: "ancestry", regulation_reference: "Code §3", last_verified_at: fresh },
  ], Object.fromEntries(CODE_LAW_RULES.map((r) => [r.key, fresh])))
  const gaps = detectLawRuleGaps(reg, [FEDERAL_JURISDICTION, J1], now)
  check("C1 a state with only advertising rows is MISSING licensing / agency / disclosures", ["licensing", "agency", "disclosures"].every((s) => gaps.some((g) => g.kind === "missing" && g.jurisdiction === J1 && g.scope === s)) && !gaps.some((g) => g.kind === "missing" && g.jurisdiction === J1 && g.scope === "advertising"))
  check("C2 a rule verified longer ago than the window is STALE", gaps.some((g) => g.kind === "stale" && g.ruleKey === "qx.advertising.marital_status"))
  check("C3 POSITIVE CONTROL — a freshly verified rule is NOT stale; verified federal code rules raise nothing", !gaps.some((g) => g.ruleKey === "qx.advertising.ancestry") && !gaps.some((g) => g.jurisdiction === FEDERAL_JURISDICTION))

  console.log("\nD. citations are required")
  const blog = [{ title: "A blog", url: "https://realestate-blog.com/post", snippet: "source of income is protected" }]
  const uncited = draftLawRule({ kind: "missing", jurisdiction: J2, scope: "advertising", why: "" }, blog, reg)
  check("D1 a draft from non-primary hits is REFUSED as uncited", !uncited.ok && uncited.reason === "uncited")
  const fake: LawRuleDraft = { key: "qy.advertising.age", jurisdiction: J2, scope: "advertising", name: "age", change: "add", patterns: [], citations: [], effectiveDate: null, executable: true, touchesMoney: false, evidence: "" }
  check("D2 resolution refuses a draft with no citation (even if it were otherwise stricter)", resolveLawRuleDraft(fake, reg).route === "refused")
  check("D3 only government publishers are primary (.gov / .us); commentary is not", isPrimarySourceUrl(GOV("x")) && isPrimarySourceUrl("https://www.ecfr.gov/x") && isPrimarySourceUrl("https://legis.state.example.us/x") && !isPrimarySourceUrl("https://law.example.com/x") && !isPrimarySourceUrl("javascript:alert(1)") && !isPrimarySourceUrl(null))

  console.log("\nE. stricter-only → auto-enable in WARN mode (positive control)")
  {
    // The federal code rules carry fresh verification memory in the LEDGER (the reader under test), so the one
    // research call this pass allows lands on the state's missing advertising scope.
    const verified = CODE_LAW_RULES.map((r) => ({ brokerage_id: BROKERAGE, action: LAW_RULE_ACTION.verify, status: "executed", subject_ref: r.key, created_at: "2026-10-01T00:00:00Z" }))
    const svc = mem({ brokerages: [{ id: BROKERAGE, state: J1 }], farm_territories: [], agent_licenses: [], state_protected_classes: [], agent_action_ledger: verified })
    const s = seams({ hits: (q) => q.includes(`state ${J1}`) && q.includes("advertising") ? [{ title: "Housing discrimination statute", url: GOV("housing"), snippet: "It is unlawful to discriminate because of source of income. Effective January 1, 2026." }] : [] , maxCalls: 1 })
    const r = await runLawRuleHealing(svc, BROKERAGE, s.deps as any)
    const row = svc.tables.state_protected_classes[0]
    check("E1 the missing advertising rule is drafted from the primary text and written", r.enabledWarn.length === 1 && !!row && row.protected_class === "source of income", JSON.stringify(r.status))
    check("E2 the written row is WARN mode, provenance law_rule_healing, cited, dated literally, with evidence", row?.enforcement_mode === "warn" && row?.provenance === "law_rule_healing" && Array.isArray(row?.source_citations) && row.source_citations[0]?.url === GOV("housing") && row?.effective_date === "2026-01-01" && !!row?.evidence?.query)
    const led = s.ledgered.find((l) => l.ctx.action === LAW_RULE_ACTION.enable)
    check("E3 ledgered: compliance.law_rule.enable by compliance_officer, COMPLIANCE_NOTICE, executed with the research cost", !!led && led.ctx.actor.managerKey === "compliance_officer" && led.ctx.reasonCode === "COMPLIANCE_NOTICE" && led.settle.status === "executed" && led.settle.costUsd === 0.01)
    check("E4 an audit kernel event names the row; the research spend is METERED to the tenant", s.emitted.some((e) => e.event === "law_rule.auto_enabled_warn" && e.auditOnly === true && e.entityId === row?.id) && s.metered.length === 1 && s.metered[0].brokerageId === BROKERAGE && s.metered[0].systemSource === "law_rule_healing")
    check("E5 nothing was proposed (a stricter-only addition needs no human) and the row never enforces", s.proposals.length === 0 && svc.tables.state_protected_classes.every((x) => x.provenance !== "law_rule_healing" || x.enforcement_mode === "warn"))
    const fh = stripComments(src("lib/compliance-rules/state-fair-housing.ts"))
    const warnBranch = /enforcement_mode === "warn"/.test(fh) && /warn \? "low"/.test(fh)
    check("E6 the evaluator flags a warn row at LOW severity (review, never fail) — stripped source", warnBranch)
    check("E7 NEGATIVE CONTROL — the same check fails when the warn cap is removed", !(/warn \? "low"/.test(fh.replace(/warn \? "low"/g, `warn ? "high"`))))
  }

  console.log("\nF. loosening / money / ambiguous → the compliance officer (a human)")
  {
    const svc = mem({ brokerages: [{ id: BROKERAGE, state: J1 }], farm_territories: [], agent_licenses: [], agent_action_ledger: [],
      state_protected_classes: [{ id: "old-1", state_code: J1, protected_class: "marital status", regulation_reference: "Code §2", is_active: true, last_verified_at: null }] })
    const s = seams({ maxCalls: 20, budgetUsd: 1, hits: (q) => {
      if (q.includes("United States federal") && q.includes("wire fraud")) return [{ title: "Safeguards rule", url: "https://www.ecfr.gov/part-314", snippet: "Firms must verify wire payment instructions before releasing escrow funds." }]
      if (q.includes(`state ${J1}`) && q.includes("license law")) return [{ title: "License law", url: GOV("license"), snippet: "Advertising must include the brokerage name." }]
      if (q.includes(`state ${J1}`) && q.includes("advertising")) return [{ title: "Marital status amendment", url: GOV("marital"), snippet: "The marital status provision was repealed." }]
      return []
    } })
    const r = await runLawRuleHealing(svc, BROKERAGE, s.deps as any)
    const by = (pred: (p: any) => boolean) => s.proposals.find(pred)
    check("F1 a LOOSENING (repealed) becomes a law_rule proposal, direction looser — the row is NOT deactivated", !!by((p) => p.subjectKind === "law_rule" && p.proposer === "law_rule_healing" && p.proposedChange.direction === "looser") && svc.tables.state_protected_classes[0].is_active === true)
    check("F2 a MONEY touch (wire / escrow) goes to the human", !!by((p) => p.proposedChange.draft.touchesMoney === true))
    check("F3 an AMBIGUOUS (non-executable) licensing rule goes to the human", !!by((p) => p.proposedChange.draft.scope === "licensing" && p.proposedChange.direction === "ambiguous"))
    check("F4 nothing was auto-enabled on this pass (no stricter-only executable draft), every proposal cites a primary source", r.enabledWarn.length === 0 && s.proposals.length >= 3 && s.proposals.every((p) => p.evidenceRefs.length > 0 && p.evidenceRefs.every((c: any) => isPrimarySourceUrl(c.url))))
    check("F5 each proposal is ledgered compliance.law_rule.propose", s.ledgered.filter((l) => l.ctx.action === LAW_RULE_ACTION.propose).length === s.proposals.length)
  }

  console.log("\nG. cost cap, entitlement, fail closed")
  {
    const base = () => mem({ brokerages: [{ id: BROKERAGE, state: J1 }], farm_territories: [], agent_licenses: [], state_protected_classes: [], agent_action_ledger: [] })
    const s1 = seams({ budgetUsd: 0.02, maxCalls: 50, hits: () => [] })
    const r1 = await runLawRuleHealing(base(), BROKERAGE, s1.deps as any)
    check("G1 the per-pass research budget caps the calls ($0.02 → 2 researched) and the rest are reported", r1.researched === 2 && r1.refused.some((x) => /budget/.test(x.why)), `${r1.researched}`)
    const s2 = seams({ afford: false, hits: () => [] })
    const r2 = await runLawRuleHealing(base(), BROKERAGE, s2.deps as any)
    check("G2 a tenant not entitled researches NOTHING (fail closed) and says why", r2.researched === 0 && /not entitled/.test(r2.status))
    const s3 = seams({ hits: () => [] })
    const r3 = await runLawRuleHealing(mem({ brokerages: [{ id: BROKERAGE, state: J1 }], farm_territories: [], agent_licenses: [], agent_action_ledger: [] }, new Set(["state_protected_classes"])), BROKERAGE, s3.deps as any)
    check("G3 an unreadable registry drafts nothing (fail closed)", r3.researched === 0 && /fail closed/.test(r3.status))
  }

  console.log("\nH. no model-authored text reaches a licensed appraiser")
  const MODEL = /@\/lib\/ai\/(generate|models)|\bgenerateText\b|\bstreamText\b|\bgenerateObject\b/
  const VENDOR = /from\("vendor[a-z_]*"\)|vendor_messages/
  const workers = stripComments(src("lib/kernel/manager-delegation.ts"))
  const wBlock = workers.slice(workers.indexOf("compliance_review: async"), workers.indexOf("export async function workDelegation"))
  const hSrc = [...MODS.map((m) => blankStrings(stripComments(src(m)))), wBlock]
  check("H1 the law-rule modules and the two capability workers import no model helper and touch no vendor table", hSrc.every((t) => !MODEL.test(t) && !VENDOR.test(t)) && wBlock.length > 100)
  check("H2 NEGATIVE CONTROL — a planted model import / vendor write IS caught", MODEL.test(`import { generateText } from "ai"`) && VENDOR.test(`svc.from("vendor_messages")`))
  check("H3 the appraiser rule still refuses model-authored text to an appraiser", modelAuthoredToVendorVerdict({ resolved: true, vendorCategories: ["appraiser"] }).ok === false)

  console.log("\nI. the proposal kernel")
  check("I1 law_rule / law_rule_healing are in the vocabularies and law_rule is owner-level (a human)", (PROPOSAL_SUBJECT_KINDS as readonly string[]).includes("law_rule") && (PROPOSERS as readonly string[]).includes("law_rule_healing") && PROPOSAL_AUTHORITY.law_rule === OWNER_AUTHORITY_LEVEL)
  const evUncited = await evaluateImprovement(null as any, { brokerage_id: BROKERAGE, subject_kind: "law_rule", subject_key: "law_rule:x", proposed_change: { draft: { citations: [{ url: "https://blog.com" }], change: "add" } } } as any)
  const evCited = await evaluateImprovement(null as any, { brokerage_id: BROKERAGE, subject_kind: "law_rule", subject_key: "law_rule:x", proposed_change: { draft: { citations: [{ url: GOV("a") }], change: "add" }, direction: "ambiguous" } } as any)
  check("I2 evaluation FAILS a non-primary-cited draft and leaves a cited one to the human (inconclusive)", evUncited.verdict === "fail" && evCited.verdict === "inconclusive")
  const asManager = promotionDecision({ status: "APPROVED", verdict: "inconclusive", authorityRequired: OWNER_AUTHORITY_LEVEL, actor: { type: "manager", managerKey: "compliance_officer" } as any, gate: { actorAuthority: 5 } as any })
  const asAdmin = promotionDecision({ status: "APPROVED", verdict: "inconclusive", authorityRequired: OWNER_AUTHORITY_LEVEL, actor: { type: "user", userId: "u", isTenantAdmin: true } as any })
  check("I3 a manager never promotes a law rule; a human on the admin roster may", !asManager.allow && asAdmin.allow)
  {
    const svc = mem({ state_protected_classes: [] })
    const draft: LawRuleDraft = { ...fake, citations: [{ title: "Code", url: GOV("c") }] }
    // FIXTURE MOVED (NAT-1): a shared state row is now written only for platform staff; the control is L8.
    const w = await applyLawRuleProposal(svc, BROKERAGE, draft, "promote", { platformStaff: true })
    const row = svc.tables.state_protected_classes[0]
    check("I4 an approved executable add lands in ENFORCE mode stamped compliance_officer", w.writer === "state_protected_classes.insert" && row?.enforcement_mode === "enforce" && row?.provenance === "compliance_officer")
    let threw = ""
    try { await applyLawRuleProposal(svc, BROKERAGE, { ...draft, change: "loosen", targetKey: CODE_LAW_RULES[0].key, targetRowId: undefined }, "promote") } catch (e) { threw = (e as Error).message }
    check("I5 a loosened CODE gate is never auto-applied — the approval is the review", /approval is the review/.test(threw))
  }

  console.log("\nJ. the new capabilities are owned and delegable")
  const NEW: Array<[AppCapability, string]> = [["compliance_review", "compliance_officer"], ["agent_coaching_assign", "recruiting_manager"]]
  check("J1 both are catalogue keys with their owners and a delegation worker each", NEW.every(([c, m]) => !!APP_CAPABILITY_REGISTRY[c] && CAPABILITY_MANAGER[c] === m && typeof DELEGATION_WORKERS[c] === "function"))
  check("J2 compliance_review is READ-ONLY (mutates false); coaching mutates (a learning assignment)", APP_CAPABILITY_REGISTRY.compliance_review.mutates === false && APP_CAPABILITY_REGISTRY.agent_coaching_assign.mutates === true)
  const strat = (k: string) => PLATFORM_STRATEGY_LIBRARY.find((s: any) => s.key === k) as any
  check("J3 the two 137E strategies now NAME the capabilities on their owners' steps — no gap left on those steps",
    strat("compliance_first_marketing")?.steps.some((x: any) => x.manager === "compliance_officer" && x.capabilities.includes("compliance_review") && !x.gap)
    && strat("agent_development_retention")?.steps.some((x: any) => x.manager === "recruiting_manager" && x.capabilities.includes("agent_coaching_assign") && !x.gap))
  const dir = join(ROOT, "supabase/migrations")
  const files = readdirSync(dir).filter((f) => /^m\d+.*\.sql$/.test(f)).sort((a, b) => Number(a.slice(1).split("-")[0]) - Number(b.slice(1).split("-")[0]))
  const latest = (re: RegExp) => { let hit: RegExpExecArray | null = null; for (const f of files) { const m = re.exec(stripComments(readFileSync(join(dir, f), "utf8"))); if (m) hit = m } return hit }
  const capCheck = latest(/manager_delegations_requested_capability_check\s*CHECK \(requested_capability IN \(([^)]*)\)/)
  const capList = capCheck ? [...capCheck[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : []
  check("J4 the LATEST requested_capability CHECK definer holds EVERY catalogue key (derived superset)", (Object.keys(APP_CAPABILITY_REGISTRY) as string[]).every((k) => capList.includes(k)), (Object.keys(APP_CAPABILITY_REGISTRY)).filter((k) => !capList.includes(k)).join(", "))
  const notSelf = latest(/manager_delegations_not_self_check\s*CHECK \(([\s\S]*?)\);/)
  check("J5 the latest not-self CHECK admits the owners' work orders for both", !!notSelf && NEW.every(([c]) => notSelf[1].includes(`'${c}'`)))
  const sk = latest(/improvement_proposals_subject_kind_check\s*CHECK \(subject_kind IN \(([^)]*)\)/), pr = latest(/improvement_proposals_proposer_check\s*CHECK \(proposer IN \(([^)]*)\)/)
  check("J6 the latest improvement_proposals CHECK definers equal the code constants (superset rule)", !!sk && !!pr && JSON.stringify([...sk[1].matchAll(/'([^']+)'/g)].map((x) => x[1])) === JSON.stringify([...PROPOSAL_SUBJECT_KINDS]) && JSON.stringify([...pr[1].matchAll(/'([^']+)'/g)].map((x) => x[1])) === JSON.stringify([...PROPOSERS]))
  check("J7 both are voice-WITHHELD (worked only from an accepted delegation)", NEW.every(([c]) => (VOICE_WITHHELD as readonly string[]).includes(c)))
  {
    const svc = mem({ agents: [{ id: "a-other", user_id: "u2", brokerage_id: "b-2" }] })
    const r = await DELEGATION_WORKERS.agent_coaching_assign!(svc as any, { brokerage_id: BROKERAGE, input_entities: { agentId: "a-other" } } as any, { userId: null })
    const none = await DELEGATION_WORKERS.compliance_review!(svc as any, { brokerage_id: BROKERAGE, input_entities: {} } as any, { userId: null })
    check("J8 the coaching worker reads the agent WITH the delegation's tenant — another tenant's agent is not found", !r.ok && /not found in this brokerage/.test((r as any).reason))
    check("J9 the review worker refuses an empty ask (nothing reviewed blind)", !none.ok)
  }

  console.log("\nK. wiring + registration")
  const cron = stripComments(src("app/api/cron/regulatory-watcher/route.ts"))
  check("K1 the weekly regulatory cron runs the law-rule loop per tenant", /runLawRuleHealing\(supabase, b\.id\)/.test(cron))
  check("K2 the cron's owner is compliance_officer", CRON_MANAGER["/api/cron/regulatory-watcher"] === "compliance_officer")
  const ip = stripComments(src("lib/kernel/improvement-proposals.ts"))
  check("K3 an approved law_rule proposal is applied through applyLawRuleProposal (the human-gated door)", /case "law_rule": \{[\s\S]{0,400}applyLawRuleProposal/.test(ip))
  const pkg = JSON.parse(src("package.json")) as { scripts: Record<string, string> }
  check("K4 package.json registers test:law-rule-healing and the guard chain runs it (membership, never a position)", !!pkg.scripts["test:law-rule-healing"] && new RegExp("npm run test:law-rule-healing(\\s|&|$)").test(pkg.scripts.guard))
  const dom = (MAINTENANCE_DOMAINS as Record<string, any>).law_rule_healing
  check("K5 MAINTENANCE_DOMAINS.law_rule_healing — owner compliance_officer, co-owners named in its prose", !!dom && dom.manager === "compliance_officer" && dom.proof === "test:law-rule-healing" && (dom.coOwners ?? []).every((c: string) => dom.what.includes(c)) && (dom.coOwners ?? []).length === 2)

  await national()

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) { for (const f of failures) console.log(`  - ${f}`); process.exit(1) }
}

// ── NAT-1: the registry works for every state (SIMULATED: in-memory client, injected search) ──
const TX = "TX", FL = "FL" // fixtures, real codes on purpose: the two tenants of the proof
const fedVerified = () => CODE_LAW_RULES.map((r) => ({ brokerage_id: BROKERAGE, action: LAW_RULE_ACTION.verify, status: "executed", subject_ref: r.key, created_at: "2026-10-01T00:00:00Z" }))
const world = (rows: Row[] = [], ledger: Row[] = fedVerified(), refuse = new Set<string>()) => mem({ brokerages: [{ id: BROKERAGE, state: TX }], farm_territories: [], agent_licenses: [], state_protected_classes: rows, agent_action_ledger: ledger }, refuse)

async function national() {
  console.log("\nL. every state (NAT-1)")
  const gaps = detectLawRuleGaps(buildLawRuleRegistry([]), [FEDERAL_JURISDICTION, TX], new Date("2026-10-07T12:00:00Z"))
  check("L1 a state is expected to carry communications, privacy and wire_fraud rules too", ["communications", "privacy", "wire_fraud"].every((s) => gaps.some((g) => g.jurisdiction === TX && g.kind === "missing" && g.scope === s)))

  // Budget share: 8 never-verified federal gates and the state gaps compete for 6 calls.
  const asked: string[] = []
  await runLawRuleHealing(world([], []), BROKERAGE, seams({ maxCalls: 6, budgetUsd: 1, hits: (q) => { asked.push(q); return [] } }).deps as any)
  check("L2 stale federal findings cannot starve the state: each side gets its share of the pass (3 + 3)", asked.filter((q) => q.startsWith(`state ${TX}`)).length === 3 && asked.filter((q) => q.startsWith("United States federal")).length === 3, `${asked.length}`)

  // Communications: a non-executable draft lands as an UNVERIFIED, inactive row and is proposed.
  const svc = world()
  const s = seams({ maxCalls: 20, budgetUsd: 1, hits: (q) => q.startsWith(`state ${TX}`) && q.includes("telemarketing") ? [{ title: "Telephone solicitation chapter", url: GOV("phone"), snippet: "A telephone solicitor may not call a consumer before 9 a.m." }] : [] })
  await runLawRuleHealing(svc, BROKERAGE, s.deps as any)
  const row = svc.tables.state_protected_classes[0]
  check("L3 healing proposes a communications rule for the state", s.proposals.some((p) => p.proposedChange.draft.scope === "communications" && p.proposedChange.draft.jurisdiction === TX))
  check("L4 the draft lands as an inactive row, status unverified, warn, never verified", !!row && row.is_active === false && row.evidence?.status === "unverified" && row.enforcement_mode === "warn" && row.last_verified_at === null && row.rule_scope === "communications", JSON.stringify(row ?? null).slice(0, 160))
  const after = detectLawRuleGaps(buildLawRuleRegistry(svc.tables.state_protected_classes as any), [TX])
  check("L5 …and never reads as covered: the scope is still missing, marked pending", after.some((g) => g.scope === "communications" && g.kind === "missing" && g.pending === true))

  // "tax-exempt": the federal TCPA gate is verified, not loosened.
  const tcpa = CODE_LAW_RULES.find((r) => r.key === "federal.tcpa.consent")!
  const reg = buildLawRuleRegistry([])
  const finding = { kind: "stale" as const, jurisdiction: FEDERAL_JURISDICTION, scope: tcpa.scope, ruleKey: tcpa.key, why: "" }
  const hit = (snippet: string, url = tcpa.citations[1].url) => { const d = draftLawRule(finding, [{ title: "47 CFR 64.1200", url, snippet }], reg); return d.ok ? { d: d.drafts[0], r: resolveLawRuleDraft(d.drafts[0], reg) } : null }
  const real = hit("Calls by a tax-exempt nonprofit organization are exempt from this paragraph. Payment of funds is not required.")
  check("L6 ordinary 64.1200 wording with 'exempt' and the gate's own citation is VERIFIED", real?.d.change === "verify" && real.r.route === "verify", `${real?.d.change}/${real?.r.route}`)
  check("L7 CONTROL — a repeal is still a loosening, and a different page is not the gate's citation", hit("This section was repealed.")?.d.change === "loosen" && hit("Such callers are now exempt.")?.d.change === "loosen" && hit("x", GOV("other"))?.d.citationMatch === false)

  // Tenant isolation: a tenant officer cannot change a shared row; platform staff can.
  const shared = () => world([{ id: "g1", state_code: TX, protected_class: "marital status", is_active: true }])
  const loosen: LawRuleDraft = { key: "tx.advertising.marital_status", jurisdiction: TX, scope: "advertising", name: "marital status", change: "loosen", patterns: [], citations: [{ title: "Code", url: GOV("c") }], effectiveDate: null, executable: true, touchesMoney: false, targetRowId: "g1", evidence: "" }
  const run = async (platformStaff: boolean | undefined) => {
    const w = shared(); let err = ""
    try { await applyLawRuleProposal(w, BROKERAGE, loosen, "promote", { platformStaff }) } catch (e) { err = (e as Error).message }
    return { active: w.tables.state_protected_classes[0].is_active, err }
  }
  const officer = await run(undefined), staff = await run(true)
  check("L8 a tenant approval cannot deactivate a shared class", officer.active === true && /only platform staff/.test(officer.err))
  check("L9 CONTROL — platform staff can", staff.active === false && staff.err === "")
  const proposalRow = { id: "p1", brokerage_id: BROKERAGE, subject_kind: "law_rule", subject_key: "law_rule:x", status: "APPROVED", authority_required: OWNER_AUTHORITY_LEVEL, proposed_change: { draft: loosen }, evaluation: { verdict: "inconclusive" }, evidence_refs: [], proposer: "law_rule_healing" }
  const kw = mem({ improvement_proposals: [proposalRow] })
  const held = await promoteProposal(kw, { brokerageId: BROKERAGE, id: "p1", actor: { type: "user", userId: "u", isTenantAdmin: true, userType: "compliance_officer" } })
  check("L10 the kernel holds the tenant officer's promote BEFORE any ledger claim or write", !held.ok && /only platform staff/.test(held.error) && kw.writes.length === 0, JSON.stringify(held))
  const DOOR = "app/actions/superadmin/state-rules.ts"
  const door = existsSync(join(ROOT, DOOR)) ? stripComments(src(DOOR)) : ""
  const gated = (code: string) => /requirePlatformCapability\("sentinel", \{ requireWrite: true \}\)[\s\S]*requirePlatformStepUp\(\)[\s\S]*platformStaff: true/.test(code)
  check("L11 the platform door takes sentinel WRITE and step-up, and the tenant door never claims platform staff", gated(door) && !/platformStaff/.test(stripComments(src("app/actions/admin/improvement-proposals.ts"))))
  check("L11c CONTROL — the any-staff gate is caught", !gated(`const s = await requirePlatformStaff(); const a = { platformStaff: true }`))

  // Fair housing: fail closed, name the gap, union of property + tenant states.
  let db: ReturnType<typeof mem> = world()
  let sessionFactory: () => unknown = () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) } })
  // The two modules the server-only evaluator reaches for are answered here (the loader tsx's CJS output goes through).
  const load = (Module as any)._load
  ;(Module as any)._load = function (request: string, ...rest: unknown[]) {
    if (/(^|\/)server-only(\/index\.js)?$/.test(request)) return {}
    if (/lib\/supabase\/service(\.ts)?$/.test(request)) return { createServiceClient: () => db }
    if (/lib\/supabase\/server(\.ts)?$/.test(request)) return { createClient: async () => sessionFactory() }
    if (request === "next/cache") return { revalidatePath: () => {}, unstable_cache: (f: unknown) => f }
    return load.call(this, request, ...rest)
  }
  // require(), not import(): the CJS chain is the one the hook sees.
  const req = Module.createRequire(join(ROOT, "scripts", "law-rule-healing-guard.ts"))
  const fh = req("../lib/compliance-rules/state-fair-housing") as typeof import("../lib/compliance-rules/state-fair-housing")
  const engine = req("../lib/compliance-rules/compliance-engine") as typeof import("../lib/compliance-rules/compliance-engine")
  const input = { raw_content: "Three bedroom home. No vouchers.", content_type: "listing_description", brokerage_id: BROKERAGE } as any
  const tx = await fh.evaluateStateProtectedClasses({ content: input.raw_content, brokerageId: BROKERAGE })
  check("L12 a Texas tenant is told 'no state rule on file for TX', not silence", tx.violations?.length === 0 && !!tx.advisories?.includes("no state rule on file for TX: federal classes applied, state classes not yet verified"), JSON.stringify(tx))
  const vTx = await engine.evaluateContentCompliance(input)
  check("L13 the verdict states it and the advisory alone does not fail it", !!vTx.advisories?.length && vTx.required_actions?.includes("state_rules_not_verified") && !vTx.violations?.some((v) => /state_fair/.test(v.rule_name)) && vTx.compliance_status !== "fail", `${vTx.compliance_status}`)
  db = mem({ brokerages: [{ id: "b-fl", state: FL }], farm_territories: [], agent_licenses: [], state_protected_classes: [{ id: "f1", state_code: FL, protected_class: "source of income", regulation_reference: "fixture", severity_default: "high", patterns: ["no vouchers"], is_active: true }] })
  const fl = await fh.evaluateStateProtectedClasses({ content: input.raw_content, brokerageId: "b-fl" })
  check("L14 CONTROL — a Florida tenant with a row is flagged as before and has no advisory", fl.violations?.length === 1 && fl.advisories?.length === 0, JSON.stringify(fl))
  const both = await fh.evaluateStateProtectedClasses({ content: input.raw_content, stateCode: J1, brokerageId: "b-fl" })
  check("L15 the property's state is added to the tenant's states", both.violations?.length === 1 && !!both.advisories?.some((a) => a.includes(J1)))
  db = mem({ brokerages: [{ id: BROKERAGE, state: J2 }], farm_territories: [], agent_licenses: [] }, new Set(["state_protected_classes"]))
  let refusal = ""
  try { await fh.evaluateStateProtectedClasses({ content: "x", brokerageId: BROKERAGE }) } catch (e) { refusal = (e as Error).message }
  const vRef = await engine.evaluateContentCompliance(input)
  check("L16 a refused read refuses (throws; the engine verdict is fail)", /could not be read/.test(refusal) && vRef.compliance_status === "fail", `${refusal} / ${vRef.compliance_status}`)

  // L20 — the door itself, driven with a fake session: the seat decides, and a refusal writes nothing.
  let seat: { user_type: string; platform_role: string } = { user_type: "admin", platform_role: "support" }
  const sessionDb = () => ({
    from: db.from,
    auth: {
      getUser: async () => ({ data: { user: { id: "u-plat", email: "p@example.test", last_sign_in_at: new Date().toISOString() } }, error: null }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" }, error: null }) },
    },
  })
  const world20 = () => mem({
    users: [{ id: "u-plat", ...seat, brokerage_id: null }], brokerages: [{ id: BROKERAGE, state: TX }], platform_capability_overrides: [],
    improvement_proposals: [{ ...proposalRow }], state_protected_classes: [{ id: "g1", state_code: TX, protected_class: "marital status", is_active: true }], agent_action_ledger: [],
  })
  const DOORMOD = req("../app/actions/superadmin/state-rules") as typeof import("../app/actions/superadmin/state-rules")
  sessionFactory = () => sessionDb()
  // A dynamic import() binds these two packages outside the hook, so their exports are swapped on the module objects.
  // The door's own imports include dynamic ones, which Module._load does not see; the resolve hook covers both forms
  // (the scripts/access-matrix-guard.ts pattern).
  Object.assign(globalThis, { __natDb: () => db, __natSession: () => sessionFactory() })
  const HOOKED: Record<string, string> = {
    "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__natDb()",
    "@/lib/supabase/server": "export const createClient = async () => globalThis.__natSession()",
    "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}; export const unstable_cache = (f) => f",
  }
  Module.registerHooks({
    resolve(spec: string, ctx: any, next: any) {
      return HOOKED[spec] !== undefined ? { url: `data:text/javascript,${encodeURIComponent(HOOKED[spec])}`, shortCircuit: true } : next(spec, ctx)
    },
  })
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://fake.local"
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "fake-anon"
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "fake-service"
  const drive = async (platform_role: string) => {
    seat = { user_type: "admin", platform_role }
    db = world20()
    const r = await DOORMOD.applyStateRuleAsPlatformStaffAction(BROKERAGE, "p1", "promote").catch((e: unknown) => ({ ok: false as const, error: (e as Error).message }))
    return { r, writes: db.writes.length, active: db.tables.state_protected_classes[0].is_active }
  }
  for (const role of ["support", "marketing"]) {
    const x = await drive(role)
    check(`L20 a ${role} seat is refused at the door with zero writes`, !x.r.ok && /Forbidden/.test(x.r.error) && x.writes === 0 && x.active === true, JSON.stringify(x))
  }
  const boss = await drive("superadmin")
  check("L20c CONTROL — a superadmin with a fresh session passes the gate and the shared row changes", boss.active === false, JSON.stringify(boss))

  // L21/L22 — the two doors themselves over one fake database (SIMULATED).
  const GATE = req("../lib/kernel/marketing/real-estate-compliance-gate") as typeof import("../lib/kernel/marketing/real-estate-compliance-gate")
  const DISSENT = req("../lib/kernel/manager-dissent") as typeof import("../lib/kernel/manager-dissent")
  const caClass = { id: "c1", state_code: "CA", protected_class: "source of income", is_active: true, regulation_reference: "Cal. Gov. Code 12955", severity_default: "high", patterns: ["no section 8"], rule_scope: "advertising", enforcement_mode: "enforce" }
  const post = async (state: string, content: string, licences: Row[] = [], refuse = new Set<string>()) => {
    db = mem({ brokerages: [{ id: BROKERAGE, state, name: "Fictional Realty", logo_url: "https://example.test/logo.png" }], brokerage_settings: [], farm_territories: [], agent_licenses: licences, state_protected_classes: [caClass] }, refuse)
    return GATE.runComplianceGate({ content, brokerageId: BROKERAGE, authorUserId: "u1", contentType: "newsletter" })
  }
  const CLEAN = "Fictional Realty: updated kitchen, hardwood floors and a large balcony."
  const txPost = await post("TX", CLEAN), caPost = await post("CA", CLEAN)
  check("L21 a clean TX post and a clean CA post get the same review decision", txPost.passed && caPost.passed && txPost.requiresHumanReview === caPost.requiresHumanReview && txPost.requiresHumanReview === false, JSON.stringify({ txPost, caPost }))
  check("L21b TX carries the advisory, to be shown; CA does not", (txPost.advisories ?? []).some((a) => /no state rule on file for TX/.test(a)) && txPost.violations.some((v) => v.rule === "state_rules_not_verified") && (caPost.advisories ?? []).length === 0, JSON.stringify(txPost))
  const stateHit = await post("TX", "Fictional Realty: no Section 8.", [{ brokerage_id: BROKERAGE, license_state: "CA" }])
  check("L21c CONTROL — a real state-class hit still escalates, labelled with ITS state (CA), not the brokerage's (TX)", stateHit.requiresHumanReview && stateHit.violations.some((v) => /^State Fair Housing \(CA, /.test(v.detail)) && !stateHit.violations.some((v) => /State Fair Housing \((TX|the brokerage)/.test(v.detail)), JSON.stringify(stateHit))
  const fed = await post("TX", "Fictional Realty: perfect for a young christian family with no children.")
  check("L21d federal classes still apply in a state with no rule on file", !fed.passed || fed.requiresHumanReview, JSON.stringify(fed))
  const unread = await post("TX", CLEAN, [], new Set(["farm_territories"]))
  check("L21e an unreadable state read still refuses", !unread.passed && unread.violations.some((v) => /could not be checked/.test(v.detail)), JSON.stringify(unread))
  db = mem({ brokerages: [{ id: BROKERAGE, state: "CA" }], brokerage_settings: [], farm_territories: [], agent_licenses: [], state_protected_classes: [caClass],
    agent_client_messages: [{ id: "m1", brokerage_id: BROKERAGE, status: "proposed", agent_kind: "sphere_of_influence", channel: "email", subject: "Fictional unit", body: "Charming 2BR. Sorry, no Section 8 vouchers accepted.", rationale: "", recipient_contact_id: null }] })
  const dissent = await DISSENT.runManagerDissent(BROKERAGE)
  const note = String(db.tables.agent_client_messages[0].rationale)
  check("L22 the client-message dissent names the finding's state (the nightly live text, \"(CA\")", /State Fair Housing \(CA/.test(note) && /DISSENTS/.test(note), JSON.stringify({ dissent, note }))

  // No silent state default (stripped source, with a control).
  const DEFAULTED = /(\?\?|\|\|)\s*["'](FL|TX|Florida)["']/
  const files = ["app/dashboard/listings/[id]/cma/tabs/cma-report-tab.tsx", "app/portal/[contactId]/documents/[documentId]/page.tsx", "app/actions/ai-transaction-coordinator.ts", "app/actions/ai-predictions.ts"]
  const bad = files.filter((f) => DEFAULTED.test(stripComments(src(f))))
  check("L17 no missing state becomes FL / TX in the four named files", bad.length === 0 && DEFAULTED.test(`x.state || "FL"`) && DEFAULTED.test("s ?? 'TX'"), bad.join(", "))
  const ms = stripComments(src("lib/transactions/milestone-service.ts"))
  check("L18 the deadline zone is the property state's, from the one table", /STATE_TO_IANA_TIMEZONE\[/.test(ms) && /property_state/.test(ms) && !/America\/New_York/.test(ms))
  // L19 (the RULE, not a phrase): what the writing prompt says about state coverage is derived from the registry's rows.
  db = mem({ brokerages: [{ id: BROKERAGE, state: "CA" }], brokerage_settings: [], farm_territories: [], agent_licenses: [{ brokerage_id: BROKERAGE, license_state: J1 }], state_protected_classes: [caClass] })
  const line = await (fh as any).stateCoverageLine?.(BROKERAGE)
  const agent = stripComments(src("lib/agents/marketing-agent.ts"))
  check("L19 the coverage line names the states with rows and the states without", /checked for: CA\./.test(line ?? "") && new RegExp(`No state rule on file for: ${J1}`).test(line ?? ""), String(line))
  check("L19b the marketing kickoff carries that line, and no prompt text types a state list of its own", /STATE COVERAGE: \$\{stateCoverage\}/.test(agent) && /await stateCoverageLine\(/.test(agent) && !/Florida etc|Fair Housing \([A-Z]{2}[,)]/.test(agent))

  // L23-L28 — the platform item: one survivor (the exception center), the authority rule, the bounded wait.
  const HEAL = req("../lib/kernel/law-rule-healing") as any
  const PROPS = req("../lib/kernel/improvement-proposals") as typeof import("../lib/kernel/improvement-proposals")
  const EXC = req("../lib/kernel/exception-center") as typeof import("../lib/kernel/exception-center")
  const AUTH = req("../lib/kernel/approval-authority") as any
  const EXCA = req("../app/actions/exception-center") as typeof import("../app/actions/exception-center")
  const officerActor = { type: "user" as const, userId: "u-co", isTenantAdmin: true, userType: "compliance_officer" }
  const add: LawRuleDraft = { ...loosen, key: "tx.advertising.veteran", name: "veteran status", change: "add", targetRowId: undefined, patterns: [] }
  const code: LawRuleDraft = { ...add, key: "tx.communications.hours", scope: "communications", name: "Hours (communications)", executable: false }
  const prop = (id: string, draft: LawRuleDraft, status = "EVALUATED") => ({ ...proposalRow, id, status, proposed_change: { draft, summary: `Fictional change ${id}` } })
  const world23 = (rows: Row[]) => mem({ brokerages: [{ id: BROKERAGE, state: TX }], users: [{ id: "u-br", brokerage_id: BROKERAGE, user_type: "broker" }], improvement_proposals: rows, state_protected_classes: [], agent_action_ledger: [], self_heal_events: [], notifications: [] })
  const open = (w: ReturnType<typeof mem>) => EXC.composeExceptionCenter((w.tables.self_heal_events ?? []).map((r) => ({ id: r.id, subject: r.subject, action: r.action, outcome: r.outcome, detail: r.detail, createdAt: r.created_at })), { maxOpen: 500 }).open
  const ledgerRows = (w: ReturnType<typeof mem>) => (w.tables.agent_action_ledger ?? []).length

  db = world23([prop("p-add", add), prop("p-code", code)])
  const okA = await PROPS.decideProposal(db, { brokerageId: BROKERAGE, id: "p-add", decision: "approve", actor: officerActor })
  const held23 = await PROPS.promoteProposal(db, { brokerageId: BROKERAGE, id: "p-add", actor: officerActor })
  check("L23 the officer's approval is ONE open exception item; the refused apply adds no second one and no ledger row", okA.ok && !held23.ok && open(db).length === 1 && open(db)[0].flow === "shared_state_rule" && ledgerRows(db) === 0, JSON.stringify({ okA, held23, items: open(db) }))
  const hr = AUTH.DECISION_DOMAINS.high_risk
  check("L24 the authority rule is in DECISION_DOMAINS.high_risk and no tenant seat holds it", hr.protectedActs.includes("shared_state_rule") && hr.protectedSeats.size === 0)

  sessionFactory = () => ({ from: db.from, auth: { getUser: async () => ({ data: { user: { id: "u-br" } }, error: null }) } })
  const dismiss = await EXCA.dismissException(open(db)[0]?.eventId ?? "")
  check("L25 the tenant cannot dismiss the platform's item", !dismiss.success && /Platform staff decide/.test(dismiss.error ?? "") && open(db).length === 1, JSON.stringify(dismiss))

  await PROPS.decideProposal(db, { brokerageId: BROKERAGE, id: "p-code", decision: "approve", actor: officerActor })
  const clicks = [] as string[]
  for (let i = 0; i < 2; i++) { const r = await PROPS.promoteProposal(db, { brokerageId: BROKERAGE, id: "p-code", actor: { ...officerActor, platformStaff: true } }); clicks.push(r.ok ? "ok" : r.error) }
  const codeItem = (db.tables.self_heal_events ?? []).find((r) => r.subject === "p-code")
  check("L26 a proposal nothing can apply says it needs an engineering change, offers no apply, and writes no ledger row per click", clicks.every((c) => /needs an engineering change/.test(c)) && codeItem?.detail?.applicable === false && ledgerRows(db) === 0, JSON.stringify({ clicks, codeItem }))

  const applied = await PROPS.promoteProposal(db, { brokerageId: BROKERAGE, id: "p-add", actor: { ...officerActor, userType: "admin", platformStaff: true } })
  check("L27 CONTROL — platform staff apply it and the item closes", applied.ok && !open(db).some((e) => e.subject === "p-add") && db.tables.state_protected_classes.length === 1, JSON.stringify(applied))

  // Expiry and escalation (autonomy loop rules 5 and 6), dated from the approval.
  const at = (days: number) => new Date(Date.parse("2026-10-01T00:00:00Z") + days * 86_400_000)
  db = world23([{ ...prop("p-old", add, "APPROVED"), decided_at: at(0).toISOString(), decided_by: "u-co" }])
  // Through the weekly healing pass itself (research not entitled, so only the waiting items move).
  const run28 = (now: Date) => runLawRuleHealing(db, BROKERAGE, { ...seams({ afford: false, hits: () => [] }).deps, now } as any)
  const items = () => (db.tables.self_heal_events ?? []).filter((r) => r.subject === "p-old")
  await run28(at(1))
  const n1 = items().length
  await run28(at(8)); await run28(at(9))
  check("L28 an unraised approval is raised, escalated ONCE when overdue, and not again", n1 === 1 && items().length === 2 && items()[1].detail.stage === "overdue" && open(db).length === 1 && /Waiting 8 days/.test(open(db)[0]?.reason ?? ""), JSON.stringify(items()))
  const r31 = await run28(at(31))
  const told = (db.tables.notifications ?? []).filter((n) => n.user_id === "u-co" && n.type === "law_rule.expired")
  check("L29 nobody decides → the proposal is rejected, the item closed, and the asker told", db.tables.improvement_proposals[0].status === "REJECTED" && open(db).length === 0 && told.length === 1 && db.tables.state_protected_classes.length === 0, JSON.stringify({ rails: r31.refusedRails, told: told.length }))
  const sentinel = stripComments(src("app/dashboard/superadmin/sentinel/page.tsx")), board = stripComments(src("app/dashboard/superadmin/continuity/page.tsx"))
  check("L30 one list: the Sentinel page has none; the continuity board folds the exception items, counted, with no cap", !/SharedStateRules|StateRuleDecision|improvement_proposals/.test(sentinel) && /composeExceptionCenter/.test(board) && /\{waitingRules\.length\}/.test(board) && !/waitingRules\.slice/.test(board) && /applicable === true/.test(board))

  // G — a video script (the reactor's gate is evaluateOutbound) is held to the state classes too.
  const OUT = req("../lib/kernel/compliance") as typeof import("../lib/kernel/compliance")
  const outbound = async (state: string, content: string, rows: Row[], refuse = new Set<string>()) => {
    db = mem({ brokerages: [{ id: BROKERAGE, state }], brokerage_settings: [], farm_territories: [], agent_licenses: [], state_protected_classes: rows, compliance_events: [] }, refuse)
    return OUT.evaluateOutbound({ actorContext: { brokerageId: BROKERAGE, userId: "u1", role: "system" }, journeyType: "buyer", persona: "move_up" as any, messageType: "email", content }, { client: db as any })
  }
  const vids = (r: { violations: string[] }) => r.violations.filter((v) => v.startsWith("FairHousing"))
  const g1 = await outbound("CA", "Your new home: no Section 8 for this one.", [caClass])
  check("G-1 a state-class phrase in a script is refused with its state", !g1.allowed && vids(g1).some((v) => /State Fair Housing \(CA, /.test(v)), JSON.stringify(g1.violations))
  const g2 = await outbound("CA", "Your new home has updated floors.", [caClass])
  const g3 = await outbound("NV", "Your new home: no Section 8 for this one.", [{ ...caClass, state_code: "NV", enforcement_mode: "warn" }])
  check("G-2 CONTROL — a clean script has no fair-housing finding, and a warn-mode row is shown without blocking", vids(g2).length === 0 && vids(g3).length === 0 && !!(g3 as any).advisories?.some((a: string) => /State Fair Housing \(NV/.test(a)), JSON.stringify({ g2: g2.violations, g3 }))
  const g4 = await outbound("CA", "Your new home has updated floors.", [caClass], new Set(["agent_licenses"]))
  check("G-3 state rules that cannot be read refuse the script", !g4.allowed && vids(g4).some((v) => /could not be checked/.test(v)), JSON.stringify(g4.violations))

  // R3 — the second review's cases.
  const ageRow = { id: "n1", state_code: "NY", protected_class: "age", is_active: true, regulation_reference: "NY Exec. Law 296", severity_default: "high", patterns: [], rule_scope: "advertising" }
  const kidsRow = { ...ageRow, id: "n2", state_code: "NY", patterns: ["(?:no|adults?\\s+only).*(?:children|kids)"] }
  // one state code per row set: the evaluator caches a state's rows.
  const hitsIn = async (state: string, row: Row, content: string) => (await outbound(state, content, [{ ...row, state_code: state }])).violations.filter((v) => /State Fair Housing/.test(v)).length
  const ordinary = ["Ask your agent about it.", "See the open house page.", "Your mortgage message is ready.", "Two-car garage."]
  const found: string[] = []
  for (const [i, t] of ordinary.entries()) {
    db = mem({ brokerages: [{ id: BROKERAGE, state: "WV" }] })
    found.push(...(await outbound("NY", t, [ageRow])).violations.filter((v) => /State Fair Housing/.test(v)).map(() => `${i}:${t}`))
  }
  check("R1 'age' is not found inside agent, page, message, mortgage or garage", found.length === 0, found.join(" | "))
  const sectionRow = { ...caClass, id: "n3", state_code: "NY" }
  const ctl = [await hitsIn("MA", kidsRow, "Adults only, no kids."), await hitsIn("CT", sectionRow, "Sorry, no Section 8.")]
  check("R1c CONTROL — 'adults only, no kids' and 'no Section 8' still block where the row applies", ctl.every((n) => n >= 1), JSON.stringify(ctl))

  // R4 — only a row's patterns block; m1606 (written, not applied) gives the 37 patternless rows their phrases.
  const evalFed = (req("../lib/compliance-rules/rule-evaluators") as typeof import("../lib/compliance-rules/rule-evaluators")).evaluateRegulatoryCompliance
  const sql = src("supabase/migrations/m1606-phrase-patterns-for-the-patternless-state-fair-housing-rows.sql")
  const targets = [...sql.matchAll(/\('([A-Z]{2})','([^']+)'\)/g)].map((m) => ({ state: m[1], cls: m[2] }))
  const phrases = new Map([...sql.matchAll(/\('([^']+)', ARRAY\[(.+)\]::text\[\]\)/g)].map((m) => [m[1], [...m[2].matchAll(/'((?:[^']|'')*)'/g)].map((p) => p[1].replace(/''/g, "'"))]))
  const classes = [...new Set(targets.map((t) => t.cls))]
  const classRows = (state: string, patterned: boolean) => classes.map((cls, i) => ({ id: `${state}${i}`, state_code: state, protected_class: cls, is_active: true, regulation_reference: "fixture", severity_default: "high", patterns: patterned ? phrases.get(cls) ?? [] : [], rule_scope: "advertising" }))
  const sayBlock: Record<string, string[]> = {
    "ancestry": ["No foreigners.", "American-born applicants only.", "English speaking tenants only."],
    "gender identity": ["No transgender.", "No non-binary applicants.", "Cisgender roommates preferred."],
    "sexual orientation": ["Straight couples only.", "No gays.", "No LGBTQ tenants."],
    "age": ["Adults only.", "No seniors.", "Young professionals preferred.", "Under 30 only."],
    "age (40+)": ["No retirees.", "Young applicants only.", "Under 40 preferred.", "No one over 50."],
    "marital status": ["Married couples only.", "No single mothers.", "Singles only."],
    "civil union status": ["No civil union couples.", "Legally married couples only."],
    "military status": ["No military.", "Civilians only.", "Not renting to veterans."],
    "veteran or military": ["No veterans.", "Civilians only.", "Not accepting service members."], "military service": ["No active-duty military.", "Civilians only.", "Not renting to military."], "honorably discharged veteran or military": ["No retired military.", "Civilians only.", "Not accepting veterans."],
    "genetic information": ["No hereditary conditions.", "Genetic screening required."],
    "creed": ["Christian tenants preferred.", "No atheists.", "Must share our faith."],
    "source of income": ["No vouchers.", "No Section 8.", "Section 8 need not apply.", "Employed applicants only.", "Must be employed to apply."],
  }
  const ordinaryCopy = ["The age of the roof is three years.", "A great source of income property.", "Married to the water views.", "Minutes to the military base, no military base noise.", "A 55 and older community with a pool.", "Single-family home, no single-family rentals nearby.", "Adults and children love the park.", "No veterans day closures at the pool.", "Young trees line the Christian Street block.", "Transom windows, no trans fats in the cafe.", "Ask about gender identity, marital status, creed, ancestry, military status and genetic information policies."]
  const on = async (state: string, patterned: boolean, content: string) => { db = mem({ brokerages: [] }); return fh.evaluateStateProtectedClasses({ content, stateCode: state, client: mem({ state_protected_classes: classRows(state, patterned) }) }) }
  check("R4 the packet names 37 rows, and every class it names has at least two phrase patterns, each more than one word", targets.length === 37 && classes.every((c) => (phrases.get(c)?.length ?? 0) >= 2) && [...phrases.values()].flat().every((p) => /\\s|\[- \]/.test(p)), JSON.stringify({ n: targets.length, classes: classes.length, p: phrases.size }))
  const unused = [...phrases.entries()].flatMap(([cls, ps]) => ps.filter((p) => !(sayBlock[cls] ?? []).some((s) => new RegExp(p, "i").test(s))).map((p) => `${cls}: ${p}`))
  check("R4b every new pattern is exercised by a case", phrases.size > 0 && unused.length === 0, unused.join(" | "))
  const missed: string[] = []
  for (const cls of classes) for (const s of sayBlock[cls] ?? [""]) if (!(await on("ND", true, s)).violations.some((v) => v.rule_name === `state_fair_housing_pattern_${cls.replace(/\s+/g, "_")}` && v.severity === "high")) missed.push(`${cls}: ${s}`)
  check("R4c CONTROL — each case blocks under its own class", classes.length > 0 && missed.length === 0, missed.join(" | "))
  const heldR4: string[] = []
  for (const s of ordinaryCopy) for (const [state, patterned] of [["SD", false], ["ND", true]] as const) heldR4.push(...(await on(state, patterned, s)).violations.map((v) => `${state} "${s}" ${v.offending_excerpt}`))
  check("R4d ordinary listing copy is never a violation, before the packet or after it", heldR4.length === 0, heldR4.join(" | "))
  const saidR4 = await on("SD", false, "The age of the roof. A source of income property."), older = await on("ND", true, "A 55 and older community.")
  check("R4e a bare class name and 55-and-older wording are advisories, not 'rules not verified'", saidR4.advisories.filter((a) => /mentions a protected class — review/.test(a)).length === 2 && older.advisories.some((a) => /Older Persons Act/.test(a)) && saidR4.unverified.length === 0 && older.unverified.length === 0, JSON.stringify({ said: saidR4.advisories, older: older.advisories }))
  const active = await on("ND", true, "An active adult community with a clubhouse.")
  check("R4g 'veterans day' is no military block and 'active adult community' is an advisory; the real phrases still block", (await on("ND", true, "No veterans day closures.")).violations.length === 0 && (await on("ND", true, "No veterans.")).violations.length > 0 && active.violations.length === 0 && active.advisories.some((a) => /Older Persons Act/.test(a)) && (await on("ND", true, "Adults only community.")).violations.length > 0)
  const fedR4 = (raw: string) => evalFed({ raw_content: raw, content_type: "listing_description" } as any).map((v) => v.offending_excerpt)
  check("R4h the equal-housing statement and 'active adult community' do not block federally", fedR4("We do not discriminate on the basis of familial status.").length === 0 && fedR4("An active adult community.").length === 0, JSON.stringify([fedR4("We do not discriminate on the basis of familial status."), fedR4("An active adult community.")]))
  check("R4h CONTROL — the discriminatory phrasing still blocks", fedR4("No children.").length > 0 && fedR4("Adults only.").length > 0 && fedR4("An adult community.").length > 0)
  const azRow = { ...ageRow, id: "az1", state_code: "AZ", protected_class: "source of income" }
  db = mem({ brokerages: [{ id: BROKERAGE, state: "AZ", name: "Fictional Realty", logo_url: "https://example.test/logo.png" }], brokerage_settings: [], farm_territories: [], agent_licenses: [], state_protected_classes: [azRow] })
  const mention = await GATE.runComplianceGate({ content: "Fictional Realty: a great source of income property.", brokerageId: BROKERAGE, authorUserId: "u1", contentType: "newsletter" })
  check("R4f at the gate the mention passes, holds nothing, and carries its own rule name", mention.passed && !mention.requiresHumanReview && mention.violations.some((v) => v.rule === "state_class_mention") && !mention.violations.some((v) => v.rule === "state_rules_not_verified" || v.rule === "state_fair_housing"), JSON.stringify(mention))

  const gaRow = { ...caClass, id: "ga1", state_code: "GA" }
  const gateOn = async (listingId: string | null) => {
    db = mem({ brokerages: [{ id: BROKERAGE, state: "WV", name: "Fictional Realty" }], brokerage_settings: [], farm_territories: [], agent_licenses: [], listings: [{ id: "l-ga", brokerage_id: BROKERAGE, state: "GA" }], state_protected_classes: [gaRow] })
    return GATE.runComplianceGate({ content: "Fictional Realty: no Section 8.", brokerageId: BROKERAGE, authorUserId: "u1", contentType: "newsletter", listingId })
  }
  const withListing = await gateOn("l-ga"), withoutListing = await gateOn(null)
  const gaHit = (r: { violations: Array<{ detail: string }> }) => r.violations.some((v) => /^State Fair Housing \(GA, /.test(v.detail))
  check("R2 a Georgia listing applies Georgia's rows at the gate with no Georgia licence or territory", gaHit(withListing) && !gaHit(withoutListing), JSON.stringify(withListing.violations))
  db = mem({ brokerages: [{ id: BROKERAGE, state: "WV" }], brokerage_settings: [], farm_territories: [], agent_licenses: [], listings: [{ id: "l-ga", brokerage_id: BROKERAGE, state: "GA" }], state_protected_classes: [gaRow],
    agent_client_messages: [{ id: "m1", brokerage_id: BROKERAGE, status: "proposed", agent_kind: "sphere_of_influence", channel: "email", subject: "Fictional unit", body: "Sorry, no Section 8.", rationale: "", recipient_contact_id: null, entity_type: "listing", entity_id: "l-ga" }] })
  await DISSENT.runManagerDissent(BROKERAGE)
  check("R2b …and in the client-message dissent", /State Fair Housing \(GA/.test(String(db.tables.agent_client_messages[0].rationale)), String(db.tables.agent_client_messages[0].rationale))

  // R3 — the healing loop.
  const run3 = (now: Date) => runLawRuleHealing(db, BROKERAGE, { ...seams({ afford: false, hits: () => [] }).deps, now } as any)
  const oldItem = (extra: Row[] = [], refuse = new Set<string>()) => mem({ brokerages: [{ id: BROKERAGE, state: TX }], users: extra, improvement_proposals: [{ ...prop("p-old", add, "APPROVED"), decided_at: at(0).toISOString(), decided_by: "u-co" }], state_protected_classes: [], agent_action_ledger: [], self_heal_events: [], notifications: [] }, refuse)
  db = oldItem([], new Set(["self_heal_events"]))
  const unread3 = await run3(at(1))
  check("R3a an unreadable read is said as 'could not check' in the run status", /^could not check: /.test(unread3.status), unread3.status)
  db = oldItem([])
  await run3(at(1))
  for (const d of [8, 15, 22]) await run3(at(d))
  const stages = () => (db.tables.self_heal_events ?? []).map((r) => r.detail.stage)
  const before4 = stages().includes("overdue")
  const last = await run3(at(29))
  check("R3b nobody told → not marked overdue, retried, and capped at 4 tries with the reason on the item", !before4 && stages().filter((x) => x === "overdue").length === 1 && /Nobody on the platform could be notified/.test(open(db)[0]?.reason ?? ""), JSON.stringify({ before4, stages: stages(), rails: last.refusedRails }))
  db = oldItem([{ id: "u-staff", platform_role: "superadmin", brokerage_id: null }])
  await run3(at(1)); await run3(at(8))
  check("R3c a tenantless platform staff seat is told", (db.tables.notifications ?? []).some((n) => n.user_id === "u-staff" && n.brokerage_id === null) && stages().includes("overdue"), JSON.stringify(db.tables.notifications))
  await run3(at(31))
  check("R3d an expiry writes an action-ledger row", (db.tables.agent_action_ledger ?? []).some((r) => r.action === "compliance.law_rule.expire"), JSON.stringify(db.tables.agent_action_ledger?.map((r) => r.action)))
  const refusedWrite = mem({ self_heal_events: [] })
  const failing = { ...refusedWrite, from: (t: string) => t === "self_heal_events" ? Object.assign(refusedWrite.from(t), { insert: () => ({ then: (ok: any) => Promise.resolve({ data: null, error: { message: "refused" } }).then(ok) }) }) : refusedWrite.from(t) }
  let raisedAs = ""
  try { raisedAs = String(await HEAL.raiseSharedRuleItem(failing, { brokerageId: BROKERAGE, proposalId: "p-x", draft: add, direction: "promote" })) } catch (e) { raisedAs = (e as Error).message }
  check("R3e a refused item insert is reported, never read as raised", /NOT written/.test(raisedAs), raisedAs)
  db = mem({ brokerages: [{ id: BROKERAGE, state: TX }], improvement_proposals: [prop("p-rb", add, "PROMOTED")], state_protected_classes: [], agent_action_ledger: [], self_heal_events: [] }, new Set(["self_heal_events"]))
  const askedRb = await PROPS.rollbackProposal(db, { brokerageId: BROKERAGE, id: "p-rb", actor: officerActor })
  db = mem(db.tables)
  await run3(at(1))
  check("R3f a rollback request whose item was refused is raised by the next pass", !askedRb.ok && /weekly pass sends it/.test(askedRb.error) && open(db).length === 1 && db.tables.self_heal_events[0].detail.direction === "rollback", JSON.stringify({ askedRb, items: open(db) }))

  // R4 — the platform rollback door (the board is stripped source; the action it presses is driven in L20).
  const board3 = stripComments(src("app/dashboard/superadmin/continuity/page.tsx"))
  check("R4 the continuity board lists applied shared rules, counted and paged, with a roll-back button", /\.eq\("status", "PROMOTED"\)/.test(board3) && /\{applied\.length\}/.test(board3) && /direction="rollback"/.test(board3) && /\.range\(from, from \+ 999\)/.test(board3))

  // R5 — truthful wording when the same change is already in force.
  db = mem({ brokerages: [{ id: BROKERAGE, state: TX }], improvement_proposals: [{ ...prop("p-b", add, "APPROVED"), subject_key: "law_rule:v", decided_at: at(0).toISOString(), decided_by: "u-co" }, { ...prop("p-a", add, "PROMOTED"), brokerage_id: "b-other", subject_key: "law_rule:v" }],
    state_protected_classes: [{ id: "s1", state_code: TX, protected_class: add.name, is_active: true, enforcement_mode: "enforce" }], agent_action_ledger: [], self_heal_events: [], notifications: [] })
  await run3(at(31))
  const said = (db.tables.notifications ?? []).map((n) => `${n.title} ${n.body}`).join(" ")
  check("R5 the asker is told an equivalent rule was applied, never that the rule is unchanged", /equivalent rule approved by another brokerage was applied/.test(said) && !/unchanged|changed nothing/.test(said) && !/b-other/.test(said), said)

  // R6/R7 — readers (stripped source).
  const approvals = stripComments(src("app/actions/marketing-ai-approvals.ts")), approvalsUi = stripComments(src("app/dashboard/admin/marketing-approvals/marketing-approvals-client.tsx"))
  check("R6 script approvers are shown the state advisories", /row\.state_advisories = await advisoriesFor/.test(approvals) && /r\.state_advisories\.join/.test(approvalsUi))
  const social = stripComments(src("app/dashboard/social/social-dashboard-client.tsx")), writer = stripComments(src("lib/social/create-social-post-draft.ts"))
  check("R7 the draft stores TEXT and the card parses it", /JSON\.stringify\(\{ prompt/.test(writer) && /briefAdvisories\(post\.post_brief\)/.test(social) && /JSON\.parse\(value\)/.test(social))
  check("R7b the deadline list shows the time-zone basis", /time_zone_basis: basisByType/.test(stripComments(src("app/dashboard/transactions/[id]/page.tsx"))) && /d\.time_zone_basis \?/.test(stripComments(src("app/dashboard/transactions/[id]/transaction-detail-client.tsx"))))

  // R8 — AI off.
  db = mem({ brokerages: [{ id: "b-off", state: TX }], farm_territories: [], agent_licenses: [], state_protected_classes: [], agent_action_ledger: [], notifications: [], self_heal_events: [],
    improvement_proposals: [{ ...prop("p-off", add, "APPROVED"), brokerage_id: "b-off", decided_at: at(0).toISOString() }],
    feature_access_overrides: [{ brokerage_id: "b-off", feature_key: (req("../lib/managers/autonomy-gate") as any).TENANT_AUTONOMY_FEATURE_KEY ?? "autonomous_ai", user_id: null, team_id: null, override_type: "disable", disabled_reason: "paused (fixture)" }] })
  const offSeams = seams({ maxCalls: 20, budgetUsd: 1, hits: () => [] })
  const asked8: string[] = []
  const off = await runLawRuleHealing(db, "b-off", { ...offSeams.deps, now: at(1), search: async ({ query }: { query: string }) => { asked8.push(query); return { answer: null, hits: [], provider: "tavily" } } } as any)
  check("R8 with autonomy off: nothing researched or enabled, it says so, and the waiting item is still raised", asked8.length === 0 && /autonomy is off/.test(off.status) && db.tables.state_protected_classes.length === 0 && open(db).length === 1, JSON.stringify({ status: off.status, asked: asked8.length }))

  // D — a deadline in a two-zone state is never late.
  const MS = req("../lib/transactions/milestone-service") as typeof import("../lib/transactions/milestone-service")
  const CAT = req("../lib/transactions/milestone-catalog") as typeof import("../lib/transactions/milestone-catalog")
  const deadlines = async (state: string | null, day: string) => {
    db = mem({ transactions: [{ id: "t1", brokerage_id: BROKERAGE, property_state: state }], transaction_milestones: [], transaction_deadlines: [], calendar_events: [] })
    await MS.ensureRequiredMilestones("t1", BROKERAGE, Object.fromEntries(CAT.deadlineBearingMilestones().map((e) => [e.deadline.termKey, day])))
    const rows = db.tables.calendar_events
    return { at: [...new Set(rows.map((r) => r.start_at))].join(","), zone: rows[0]?.timezone_name, basis: rows[0]?.metadata?.time_zone_basis, n: rows.length }
  }
  const tn = await deadlines("TN", "2027-01-15") // Knoxville is Eastern: 17:00 there is 22:00Z
  check("D-1 a Tennessee deadline with no county fires at 17:00 Eastern, never 18:00 in Knoxville, and says why", tn.n > 0 && tn.at === "2027-01-15T22:00:00.000Z" && tn.basis === "earliest zone in TN; county not on file", JSON.stringify(tn))
  const tx5 = await deadlines("TX", "2027-01-15"), az = await deadlines("AZ", "2027-07-15"), ga = await deadlines("GA", "2027-01-15"), none = await deadlines(null, "2027-01-15")
  check("D-2 the earliest zone is taken per date (TX Central; AZ in summer Mountain daylight)", tx5.at === "2027-01-15T23:00:00.000Z" && az.at === "2027-07-15T23:00:00.000Z", JSON.stringify({ tx5, az }))
  check("D-3 CONTROL — a one-zone state is unlabelled, and an unknown state says so", ga.at === "2027-01-15T22:00:00.000Z" && ga.basis === undefined && none.basis === "state unknown", JSON.stringify({ ga, none }))

  // H — research order.
  const researched: Row[] = []
  const persist = (w: ReturnType<typeof mem>, deps: any, now: Date) => ({ ...deps, now, ledger: async (c: any, run: () => Promise<any>, hooks: any) => { const r = await run(); await w.from("agent_action_ledger").insert({ brokerage_id: c.brokerageId, action: c.action, subject_ref: c.subject.ref, status: hooks.settle(r).status, created_at: now.toISOString() }); return r } })
  const pass = async (w: ReturnType<typeof mem>, now: Date, maxCalls: number) => { const q: string[] = []; await runLawRuleHealing(w, BROKERAGE, persist(w, seams({ maxCalls, budgetUsd: 1, hits: (x) => { q.push(x); return [] } }).deps, now) as any); return q }
  const one = world([], [])
  const w1 = await pass(one, at(0), 1), w2 = await pass(one, at(7), 1)
  const sides = [...w1, ...w2].map((q) => q.startsWith("state ") ? "state" : "federal").sort().join(",")
  check("H-1 with one research call a pass, federal and state take turns", w1.length === 1 && w2.length === 1 && sides === "federal,state", JSON.stringify([w1, w2]))
  const wait = world([])
  const first = await pass(wait, at(0), 20), second = await pass(wait, at(7), 20), later = await pass(wait, at(370), 40)
  const stateAsked = (q: string[]) => q.filter((x) => x.startsWith(`state ${TX}`)).length
  check("H-2 a state finding researched with nothing new waits out the staleness window instead of repeating weekly", stateAsked(first) === 7 && stateAsked(second) === 0 && stateAsked(later) === 7, JSON.stringify([stateAsked(first), stateAsked(second), stateAsked(later)]))
  check("H-3 CONTROL — the federal gates keep their own cadence (verified gates are asked again only when stale)", second.filter((x) => x.startsWith("United States federal")).length === 0 && later.filter((x) => x.startsWith("United States federal")).length > 0)

}

main().catch((e) => { console.error(e); process.exit(1) })
