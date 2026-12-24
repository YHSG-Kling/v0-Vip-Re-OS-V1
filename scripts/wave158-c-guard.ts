#!/usr/bin/env tsx
/**
 * scripts/wave158-c-guard.ts — wave 158, lane 158C. THE FIELD-LEVEL PROVIDER CATALOG, PRICE, WATERFALL AND BUDGET ARBITER.
 *
 * Owner (2026-12-03): "the capability that batchdata had should be using versium or datafiniti. versium provides Mortgage,
 * equity, foreclosure and deed detail and is cheaper. there should be a waterfall and arbitor should be involved because
 * batchdata i believe is more expesive than versium reach. the providers should be ranked on capability and cost". The
 * reviewer's caution the owner forwarded: test deed, lien and foreclosure fields individually — never assume parity.
 *
 * Every rule DRIVES the real product module from ROOT: decideFieldProvider / decidePlatformProviderUse (pure), the field leg
 * runPropertyLienStatusLeg over the REAL paid-egress door (runPaidEgress → withActionLedger → meterVendorSpend) on the in-memory
 * client (scripts/in-memory-supabase.ts), with the two provider transports injected as COUNTED stubs and globalThis.fetch a
 * counted refusal (no network: a fetch is a failure). String scans read comment-stripped source and carry a positive control.
 *
 *   §T25  a true Versium match — the mortgage fields go to Versium, bought ONCE, with the candidate price + price version, the
 *         actual charge and the provenance flag on the vendor ledger; a household-level match is not counted usable.
 *   §T26  the foreclosure field Versium lacks goes to a PROVEN, LICENSED alternate (BatchData, with simulated owner records) or
 *         comes back `unknown` (today) — never a Versium value; held_license without the License; AI use held (§32).
 *   §T27  the Datafiniti count / schema calls are free (no budget, no approval); an expensive query is held without approval.
 *   §T28  a BatchData-unique field is priced and used once; a timeout is `outcome_unknown` and never re-sent; D04 per field.
 *   §T29  RentCast is chosen for a valuation / property record by SPECIALTY (the quality the question needs), not a static rank.
 *   §T30  the 50,000-contact simulation is deterministic, seeded and network-free, and reports cost per USABLE match; the pilot is
 *         owner-held with a BLANK dollar cap.
 *   §S    surfaces: the Command Center card, the tenant-safe summary, the License spelling, no fixed vendor default.
 *
 * RED AT BASE: W158C_ROOT=<base tree>. The exports did not exist there — every check that needs one fails ("absent at base").
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const WT = process.cwd()
const ROOT = process.env.W158C_ROOT || WT
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 300)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__C = { mem: null as MemClient | null, fetches: 0 }
G.fetch = async () => { G.__C.fetches++; throw new Error("network is a counted refusal in this proof") }
delete process.env.VERSIUM_API_KEY
delete process.env.BATCHDATA_API_KEY
delete process.env.DATAFINITI_API_TOKEN
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__C.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__C.mem }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return {}; return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(fn: () => Promise<T> | T): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(async () => fn()), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── fixture world (deterministic ids; dates derived from one fixed instant, never the wall clock) ────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000158`
const B1 = u("b", 1), B2 = u("b", 2)
const C1 = u("c", 1), C2 = u("c", 2), C3 = u("c", 3), C4 = u("c", 4)
const NOW = new Date(Date.UTC(2026, 11, 3, 15, 0, 0))
function world(): MemClient {
  const mem = memSupabase({
    brokerages: [{ id: B1, name: "Alpha", subscription_tier: "growth", status: "active" }, { id: B2, name: "Beta", subscription_tier: "growth", status: "active" }],
    agent_action_ledger: [], vendor_usage_tracking: [], vendor_budgets: [], brokerage_settings: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  ;(mem as any).rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  return mem
}
const T = (t: string) => ((G.__C.mem as MemClient).tables[t] ?? []) as Row[]

/** A COUNTED Versium `financial` transport — the response shape of GET /v2/demographic. */
function versiumStub(opts: { individual?: boolean; timeout?: boolean } = {}) {
  const s = { calls: 0, outputs: [] as string[] }
  const call = async (output: string, _q: Record<string, string>) => {
    s.calls++; s.outputs.push(output)
    if (opts.timeout) return { ok: false, status: null, data: null, error: "The operation was aborted due to timeout" }
    return { ok: true, status: 200, data: { versium: { match_counts: { financial: 1 }, results: [{ "Individual Level Match": opts.individual === false ? "No" : "Yes", "Mortgage Purchase Amount": "$312,000", "Mortgage Purchase Date": "20190614", "Loan to Value": "64%", "Mortgage Purchase Loan Type": "Conventional" }] } } }
  }
  return { s, call }
}
/** A COUNTED BatchData property transport (enrichPropertyDatasetsBatchData's result shape). */
function batchStub(opts: { timeout?: boolean } = {}) {
  const s = { calls: 0, datasets: [] as string[][] }
  const call = async (_a: string, ds: readonly string[]) => {
    s.calls++; s.datasets.push([...ds])
    if (opts.timeout) return { ok: false, equityPercent: null, estimatedValue: null, mortgageBalance: null, foreclosureStatus: null, lastDeedType: null, ownerOccupied: null, cost: 0, error: "timeout" }
    return { ok: true, equityPercent: 41, estimatedValue: 480000, mortgageBalance: 210000, foreclosureStatus: "Notice of Default", lastDeedType: null, ownerOccupied: true, ownerNames: ["Pat Owner"], cost: 0.05 }
  }
  return { s, call }
}
const ADDR = { line: "12 Harbor Way, Destin, FL 32541", address: "12 Harbor Way", city: "Destin", state: "FL", zip: "32541" }
const OWNER = { first: "Pat", last: "Owner" }
const BD_RIGHTS = { batchdata: { embeddedSaas: "permitted" as const } }
const BD_PROOF = { "batchdata:property.search:foreclosure_status": { attempts: 200, usable: 9, provenOn: "2026-12-03", source: "guard fixture (simulated pilot)" } }

async function main() {
  console.log(`wave158-c-guard — ROOT=${ROOT}${process.env.W158C_ROOT ? "  (RED-AT-BASE RUN)" : ""}`)
  G.__C.mem = world()
  const rail = await quiet(() => load("lib/ai-isa/property-lookup-rail.ts"))
  const pilot = await quiet(() => load("lib/providers/provider-pilot.ts"))
  const decide = (req: Record<string, unknown>) => (typeof rail.decideFieldProvider === "function" ? rail.decideFieldProvider(req) : null)
  const leg = async (req: Record<string, unknown>, deps: Record<string, unknown>) => (typeof rail.runPropertyLienStatusLeg === "function" ? rail.runPropertyLienStatusLeg({ systemSource: "wave158c_guard", now: NOW, entity: { type: "contact", id: C1 }, address: ADDR, owner: OWNER, ...req }, deps) : null)
  const lost = (d: any, p: string) => (d?.candidates ?? []).find((c: any) => c.provider === p && c.verdict === "lost")?.lostBecause ?? ""

  // ═══ §T25 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§T25  a true Versium match, priced on the ledger")
  const dM = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: B1, subjectTenantId: B1 })
  check("T25 POSITIVE the arbiter sends mortgage_original_amount to Versium (`financial`, Mortgage Purchase Amount) with every candidate recorded",
    dM?.outcome === "buy" && dM?.chosen?.provider === "versium" && /Mortgage Purchase Amount/.test(dM?.reasons?.[0] ?? "") && (dM?.candidates ?? []).length >= 3, dM && { o: dM.outcome, c: dM.candidates?.map((c: any) => c.provider) })
  check("T25 POSITIVE the losing candidates say WHY: BatchData's mortgage field is dataset-level only (no sample proof); Datafiniti is dormant pending rights / absent adapter",
    /dataset \/ quick-list level/.test(lost(dM, "batchdata")) && /adapter|dormant pending rights/.test(lost(dM, "datafiniti")), dM?.candidates)
  check("T25 POSITIVE the ladder records all 8 steps with steps 1–7 passed", (dM?.ladder ?? []).length === 8 && dM.ladder.slice(0, 7).every((s: any) => s.verdict === "pass"))
  check("T25 POSITIVE the chosen Versium value carries `unknown` provenance (recorded vs modeled is not documented) — a confidence flag, not parity",
    dM?.chosen?.provenance === "unknown" && /not parity/.test(dM?.reasons?.[0] ?? ""))
  const v1 = versiumStub()
  const r1: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, missingFields: ["mortgage_original_amount", "mortgage_origination_date", "loan_to_value"] }, { versiumCall: v1.call }))).r
  const vRows = T("vendor_usage_tracking").filter((r) => r.vendor_name === "versium")
  const arb = (vRows[0]?.request_metadata ?? {}).arbitration ?? {}
  check("T25 POSITIVE the leg buys ONE Versium `financial` append for the three fields it won (one call, not one per field)", v1.s.calls === 1 && v1.s.outputs[0] === "financial" && r1?.versium?.fields?.length === 3, { calls: v1.s.calls, r: r1?.versium })
  check("T25 POSITIVE the vendor ledger row carries the candidate price + its price version, the actual charge, the cost basis, the License basis and the provenance",
    vRows.length === 1 && arb.candidate_unit_usd === 0.05 && /versium\.com\/pricing@2026-12-03/.test(String(arb.price_version)) && arb.actual_charge_usd === 0.05 && arb.cost_basis === "documented" && arb.provenance === "unknown" && typeof arb.license_basis === "string" && JSON.stringify(arb.fields) === JSON.stringify(["mortgage_original_amount", "mortgage_origination_date", "loan_to_value"]),
    { rows: vRows.length, arb })
  check("T25 POSITIVE an individual-level match makes all three fields usable on the receipt", JSON.stringify(arb.usableFields) === JSON.stringify(["mortgage_original_amount", "mortgage_origination_date", "loan_to_value"]))
  check("T25 POSITIVE the paid call left an action-ledger receipt (executed) under its idempotency key", T("agent_action_ledger").some((r) => r.action === "enrichment.versium.mortgage_facts" && r.status === "executed" && r.idempotency_key === r1?.charges?.[0]?.idempotencyKey))
  const r1b: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, missingFields: ["mortgage_original_amount"] }, { versiumCall: v1.call }))).r
  check("T25 NEGATIVE the same subject asked again inside 30 days is NOT bought twice (no second call, no second ledger row)", v1.s.calls === 1 && T("vendor_usage_tracking").filter((r) => r.vendor_name === "versium").length === 1 && /already_bought/.test(r1b?.versium?.skipped ?? ""), r1b?.versium)
  const v2 = versiumStub({ individual: false })
  await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "contact", id: C2 }, address: { ...ADDR, line: "14 Harbor Way, Destin, FL 32541", address: "14 Harbor Way" }, missingFields: ["mortgage_original_amount"] }, { versiumCall: v2.call }))
  const hh = T("vendor_usage_tracking").filter((r) => r.vendor_name === "versium").map((r) => r.request_metadata?.arbitration).find((a: any) => a?.match_level === "household")
  check("T25 NEGATIVE a household-level match is charged but counted NOT usable (no field in usableFields)", !!hh && Array.isArray(hh.usableFields) && hh.usableFields.length === 0, hh)
  const dNoTenant = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: null })
  const dCross = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: B1, subjectTenantId: B2 })
  check("T25 NEGATIVE no session tenant → refused; a subject of another tenant → refused (nothing bought either way)", dNoTenant?.outcome === "refused" && dCross?.outcome === "refused")
  const dCache = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: B1, cache: { verified: true, ageDays: 3, maxAgeDays: 30, ownerTenantId: B2, provider: "versium" } })
  check("T25 NEGATIVE another tenant's cached Versium purchase is NOT reused (cross-tenant cache needs the License; Versium's is unknown) — the field is bought for this tenant instead",
    dCache?.outcome === "buy" && /does not permit cross-tenant reuse/.test((dCache?.reasons ?? []).join(" ")))

  // ═══ §T26 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§T26  foreclosure: a proven licensed alternate, or unknown")
  const dF = decide({ field: "foreclosure_status", purpose: "tenant_record_enrichment", requestTenantId: B1, subjectTenantId: B1 })
  check("T26 POSITIVE today the foreclosure field comes back UNKNOWN — Versium does not document it, BatchData's claim is dataset-level with no sample proof, RentCast / Datafiniti do not document it",
    dF?.outcome === "unknown" && dF?.chosen === null && /not documented/.test(lost(dF, "versium")) && /sample test/.test(lost(dF, "batchdata")) && /not documented/.test(lost(dF, "rentcast")), dF?.candidates)
  check("T26 POSITIVE the tenant sentence says it is left blank rather than guessed (no provider, no price)", /left blank rather than guessed/.test(dF?.customerMessage ?? "") && !/versium|batchdata|rentcast|datafiniti|\$/i.test(dF?.customerMessage ?? "x"))
  const b0 = batchStub()
  const rF: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "contact", id: C3 }, missingFields: ["foreclosure_status"] }, { batchDataEnrich: b0.call }))).r
  check("T26 POSITIVE through the leg, an unknown foreclosure field buys NOTHING (0 BatchData calls, no ledger row)", b0.s.calls === 0 && rF?.decisions?.[0]?.outcome === "unknown" && !T("vendor_usage_tracking").some((r) => r.vendor_name === "batchdata"), { calls: b0.s.calls, d: rF?.decisions?.[0]?.outcome })
  const dFproof = decide({ field: "foreclosure_status", purpose: "tenant_record_enrichment", requestTenantId: B1, sampleProof: BD_PROOF })
  check("T26 NEGATIVE a sample-proven BatchData field WITHOUT the License is held_license, citing the terms (§2.1 internal use / §6.25 no resale)", dFproof?.outcome === "held_license" && /embeddedSaas prohibited/.test(lost(dFproof, "batchdata")) && /batchdata\.io\/terms-of-service/.test(lost(dFproof, "batchdata")), dFproof?.candidates)
  const dFok = decide({ field: "foreclosure_status", purpose: "tenant_record_enrichment", requestTenantId: B1, sampleProof: BD_PROOF, contractedRights: BD_RIGHTS })
  check("T26 POSITIVE with the owner's recorded License + a sample proof (SIMULATED owner records), the foreclosure field goes to BatchData — the proven, licensed alternate",
    dFok?.outcome === "buy" && dFok?.chosen?.provider === "batchdata" && dFok?.chosen?.provenance === "recorded")
  const dFai = decide({ field: "foreclosure_status", purpose: "ai_processing", requestTenantId: B1, sampleProof: BD_PROOF, contractedRights: BD_RIGHTS })
  check("T26 NEGATIVE an AI-processing use of BatchData data is held_license until a written §32 approval is recorded (aiProcessing prohibited)", dFai?.outcome === "held_license" && /aiProcessing prohibited/.test(lost(dFai, "batchdata")))
  const dFgate = decide({ field: "foreclosure_status", purpose: "tenant_record_enrichment", requestTenantId: B1, sampleProof: BD_PROOF, contractedRights: BD_RIGHTS, refusedBy: { batchdata: "tier off" } })
  check("T26 NEGATIVE the ONE BatchData gate's refusal removes BatchData (refused by its gate) → unknown", dFgate?.outcome === "unknown" && /refused by its gate: tier off/.test(lost(dFgate, "batchdata")))
  const dDeedBd = decide({ field: "deed_transfer", purpose: "tenant_record_enrichment", requestTenantId: B1, providers: ["batchdata"], contractedRights: BD_RIGHTS, sampleProof: { "batchdata:property.search:deed_transfer": { attempts: 200, usable: 150, provenOn: "x", source: "fixture" } } })
  check("T26 NEGATIVE a BatchData deed that needs the History (Deed) ADD-ON is never bought silently (add-on not held)", dDeedBd?.outcome === "unknown" && /add-on "History \(Deed\)" \(\$500\/month\)/.test(lost(dDeedBd, "batchdata")), dDeedBd?.candidates)

  // ═══ §T27 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§T27  Datafiniti count / schema free; an expensive query held")
  const DF_ON = { ...(rail.PROVIDER_ACTIVATION ?? {}), datafiniti: { state: "active" } }
  const dCount = decide({ field: "record_count", purpose: "tenant_record_enrichment", requestTenantId: B1, activation: DF_ON, budgetAllowed: null, approval: { thresholdUsd: 0, approved: false } })
  check("T27 POSITIVE the Datafiniti count (df_count) is a FREE call: $0 planned, no budget read and no approval needed even with the budget unreadable and a $0 threshold",
    dCount?.outcome === "free_call" && dCount?.plannedUsd === 0 && dCount?.chosen?.provider === "datafiniti", dCount && { o: dCount.outcome, r: dCount.reasons })
  const schemaRow = (rail.PROVIDER_FIELD_CATALOG ?? []).find((r: any) => r.id === "datafiniti:mcp.df_get_schema:dataset_schema")
  check("T27 POSITIVE df_get_schema is catalogued free and VERIFIED (charged on: never)", schemaRow?.price?.amountUsd === 0 && schemaRow?.price?.chargedOn === "never" && schemaRow?.evidence?.status === "verified")
  const dCountToday = decide({ field: "record_count", purpose: "tenant_record_enrichment", requestTenantId: B1 })
  check("T27 NEGATIVE today (no Datafiniti account / rights on record) even the free count is not made — dormant pending rights", dCountToday?.outcome !== "free_call" && /dormant pending rights/.test(lost(dCountToday, "datafiniti")))
  const dDfPaid = decide({ field: "involuntary_lien", purpose: "tenant_record_enrichment", requestTenantId: B1, activation: DF_ON, catalog: (rail.PROVIDER_FIELD_CATALOG ?? []).map((r: any) => (r.provider === "datafiniti" ? { ...r, adapter: "dormant" } : r)) })
  check("T27 NEGATIVE a PAID Datafiniti record is never bought: its price is unverified (pricing page 404)", dDfPaid?.outcome !== "buy" && /price not verified/.test(lost(dDfPaid, "datafiniti")), dDfPaid?.candidates)
  const dBig = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: B1, estimatedRecords: 10_000, budgetAllowed: true, approval: { thresholdUsd: 100, approved: false } })
  const dBigOk = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: B1, estimatedRecords: 10_000, budgetAllowed: true, approval: { thresholdUsd: 100, approved: true } })
  check("T27 NEGATIVE an expensive query (10,000 records ≈ $500 planned) above the $100 approval threshold is HELD without a recorded approval", dBig?.outcome === "held_budget" && dBig?.plannedUsd === 0 && /approval threshold/.test(dBig?.reasons?.join(" ") ?? ""), dBig && { o: dBig.outcome, r: dBig.reasons })
  check("T27 POSITIVE the same query with the approval recorded is planned at $500", dBigOk?.outcome === "buy" && dBigOk?.plannedUsd === 500)
  const dBudgetNull = decide({ field: "mortgage_original_amount", purpose: "tenant_record_enrichment", requestTenantId: B1, budgetAllowed: null })
  check("T27 NEGATIVE an unreadable budget fails CLOSED for a paid field (held_budget)", dBudgetNull?.outcome === "held_budget")
  const dfp = code("lib/lead-pipeline/datafiniti-people-producer.ts")
  const iCount = dfp.indexOf("countDatafinitiPeople("), iPaid = dfp.indexOf("paidPullApproval(")
  check("T27 POSITIVE the Datafiniti producer counts (free) BEFORE its paid-pull approval gate (survivor, unchanged)", iCount > 0 && iPaid > iCount, { iCount, iPaid })

  // ═══ §T28 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§T28  a BatchData-unique field, priced and used once")
  const b1 = batchStub()
  const legDeps = { batchDataEnrich: b1.call, contractedRights: BD_RIGHTS, sampleProof: BD_PROOF }
  const rB: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "contact", id: C4 }, address: { ...ADDR, line: "20 Bay St, Destin, FL 32541", address: "20 Bay St" }, missingFields: ["foreclosure_status", "mortgage_original_amount"] }, { ...legDeps, versiumCall: versiumStub().call }))).r
  const bRows = T("vendor_usage_tracking").filter((r) => r.vendor_name === "batchdata")
  const bArb = bRows[0]?.request_metadata?.arbitration ?? {}
  check("T28 POSITIVE BatchData is asked ONLY for the field it alone covers (foreclosure); the mortgage field goes to the active Versium (BatchData redundant there — D04 per field)",
    JSON.stringify(rB?.batchdata?.fields) === JSON.stringify(["foreclosure_status"]) && JSON.stringify(rB?.versium?.fields) === JSON.stringify(["mortgage_original_amount"]), { bd: rB?.batchdata?.fields, v: rB?.versium?.fields })
  check("T28 POSITIVE ONE BatchData call with the INCLUDED datasets only (no deed / valuation / demographic add-on)", b1.s.calls === 1 && JSON.stringify(b1.s.datasets[0]) === JSON.stringify(["core", "mortgage-liens", "foreclosure", "owner"]), b1.s)
  check("T28 POSITIVE the ledger row prices it: candidate $0.01 / record (batchdata.io/pricing@2026-12-03 Growth) beside the actual charge the transport reported ($0.05) — the gap is visible, not hidden",
    bRows.length === 1 && bArb.candidate_unit_usd === 0.01 && /batchdata\.io\/pricing@2026-12-03/.test(String(bArb.price_version)) && bArb.actual_charge_usd === 0.05 && JSON.stringify(bArb.usableFields) === JSON.stringify(["foreclosure_status"]), bArb)
  await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "contact", id: C4 }, address: { ...ADDR, line: "20 Bay St, Destin, FL 32541", address: "20 Bay St" }, missingFields: ["foreclosure_status"] }, legDeps))
  check("T28 NEGATIVE the same subject's foreclosure field is NOT bought twice (still one BatchData call, one ledger row)", b1.s.calls === 1 && T("vendor_usage_tracking").filter((r) => r.vendor_name === "batchdata").length === 1)
  const bT = batchStub({ timeout: true })
  const rT1: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "contact", id: C2 }, address: { ...ADDR, line: "30 Gulf Dr, Destin, FL 32541", address: "30 Gulf Dr" }, missingFields: ["foreclosure_status"] }, { ...legDeps, batchDataEnrich: bT.call }))).r
  const rT2: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "contact", id: C2 }, address: { ...ADDR, line: "30 Gulf Dr, Destin, FL 32541", address: "30 Gulf Dr" }, missingFields: ["foreclosure_status"] }, { ...legDeps, batchDataEnrich: bT.call }))).r
  check("T28 NEGATIVE a TIMEOUT is settled outcome_unknown on the action ledger and the retry is NOT re-sent (one transport call across two asks)",
    bT.s.calls === 1 && (rT1?.outcomeUnknown ?? []).length === 1 && /outcome_unknown/.test(rT2?.batchdata?.skipped ?? "") && T("agent_action_ledger").some((r) => r.action === "enrichment.batchdata.property_lien_status" && r.status === "unknown"),
    { calls: bT.s.calls, a: rT1?.outcomeUnknown, b: rT2?.batchdata?.skipped })
  const vT = versiumStub({ timeout: true })
  const rVT: any = (await drive(() => leg({ brokerageId: B1, subjectTenantId: B1, entity: { type: "lead", id: C3 }, address: { ...ADDR, line: "40 Gulf Dr, Destin, FL 32541", address: "40 Gulf Dr" }, missingFields: ["loan_to_value"] }, { versiumCall: vT.call }))).r
  check("T28 NEGATIVE a Versium transport timeout (returned, not thrown) is also outcome_unknown, never booked", (rVT?.outcomeUnknown ?? []).length === 1 && !T("vendor_usage_tracking").some((r) => r.request_metadata?.arbitration?.fields?.[0] === "loan_to_value"), rVT?.versium)
  const d04 = typeof rail.decidePlatformProviderUse === "function" ? rail.decidePlatformProviderUse("batchdata", "property_lien_status") : null
  const d04m = typeof rail.decidePlatformProviderUse === "function" ? rail.decidePlatformProviderUse("batchdata", "property_lien_status", undefined, ["mortgage_original_amount"]) : null
  check("T28 POSITIVE D04 per field: BatchData stays UNIQUE for the lien capability as a whole (foreclosure is its alone) even with Versium on the route row", d04?.classification === "unique_pending_owner" && (rail.CONTACT_PROVIDER_ROUTES?.property_lien_status ?? []).some((e: any) => e.provider === "versium"), d04)
  check("T28 NEGATIVE asked for the mortgage field alone, BatchData is REDUNDANT (Versium serves it)", d04m?.classification === "redundant" && (d04m?.servedBy ?? []).includes("versium"), d04m)

  // ═══ §T29 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§T29  RentCast by specialty, not by a static rank")
  const dV = decide({ field: "home_value", purpose: "valuation", requestTenantId: B1 })
  check("T29 POSITIVE a valuation goes to RentCast's AVM (point estimate); Versium's cheaper Home Market Value loses because it is MODELED, not because of a rank",
    dV?.outcome === "buy" && dV?.chosen?.provider === "rentcast" && /modeled; valuation needs point estimate/.test(lost(dV, "versium")), dV?.candidates)
  const dVrec = decide({ field: "home_value", purpose: "tenant_record_enrichment", requestTenantId: B1 })
  check("T29 NEGATIVE the SAME field for a record-enrichment purpose (which accepts a modeled value) goes to the cheaper Versium — the purpose decides, not the vendor", dVrec?.chosen?.provider === "versium", dVrec?.chosen)
  const cheaperAvm = [...(rail.PROVIDER_FIELD_CATALOG ?? []), { ...((rail.PROVIDER_FIELD_CATALOG ?? []).find((r: any) => r.id === "rentcast:avm.value:home_value") ?? {}), id: "fixture:avm:home_value", provider: "peopledata", price: { ...(((rail.PROVIDER_FIELD_CATALOG ?? []).find((r: any) => r.id === "rentcast:avm.value:home_value") ?? {}).price ?? {}), amountUsd: 0.01 } }]
  const dVcheap = decide({ field: "home_value", purpose: "valuation", requestTenantId: B1, catalog: cheaperAvm, activation: { ...(rail.PROVIDER_ACTIVATION ?? {}), peopledata: { state: "active" } }, contractedRights: { peopledata: { embeddedSaas: "permitted" } } })
  check("T29 POSITIVE CONTROL — a (fixture) cheaper point-estimate AVM would beat RentCast: the rank is cost among the specialty-fit, never a fixed order", dVcheap?.chosen?.provider === "peopledata" && (dVcheap?.candidates ?? []).some((c: any) => c.provider === "rentcast" && c.verdict === "fallback"), dVcheap?.candidates)
  const dP = decide({ field: "property_attributes", purpose: "tenant_record_enrichment", requestTenantId: B1 })
  check("T29 POSITIVE the property record goes to RentCast (the one active provider documenting it)", dP?.chosen?.provider === "rentcast")
  const fnBody = (() => { const s = rail.decideFieldProvider ? code("lib/ai-isa/property-lookup-rail.ts") : ""; const i = s.indexOf("export function decideFieldProvider("); return i < 0 ? "" : s.slice(i, s.indexOf("\nexport function tenantSafeArbitrationSummary", i)) })()
  const VENDOR_LITERAL = /["'`](versium|batchdata|rentcast|datafiniti)["'`]/
  check("T29 POSITIVE the arbiter names NO vendor: its body carries no provider string literal (stripped source)", fnBody.length > 1000 && !VENDOR_LITERAL.test(fnBody), fnBody.length)
  check("T29 CONTROL — that finder sees a vendor literal", VENDOR_LITERAL.test(`if (p === "batchdata") return`))

  // ═══ §T30 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§T30  the 50,000-contact simulation + the owner-held pilot")
  const fetchBefore = G.__C.fetches
  const simA = typeof pilot.simulateFieldArbitration === "function" ? pilot.simulateFieldArbitration() : null
  const simB = typeof pilot.simulateFieldArbitration === "function" ? pilot.simulateFieldArbitration() : null
  const simC = typeof pilot.simulateFieldArbitration === "function" ? pilot.simulateFieldArbitration({ seed: 7 }) : null
  const sc = simA?.scenarios?.[0]
  check("T30 POSITIVE 50,000 contacts, network calls 0 (and the fetch counter did not move)", simA?.contacts === 50_000 && simA?.networkCalls === 0 && G.__C.fetches === fetchBefore)
  check("T30 POSITIVE deterministic: the same seed gives byte-identical results", !!simA && JSON.stringify(simA) === JSON.stringify(simB))
  check("T30 CONTROL — a different seed gives different numbers (the seed is really used)", !!simC && JSON.stringify(simC?.scenarios) !== JSON.stringify(simA?.scenarios))
  const total = sc ? Object.values(sc.decisions as Record<string, number>).reduce((a, b) => a + b, 0) : 0
  check("T30 POSITIVE every contact × field was decided by the arbiter (50,000 × 8 decisions) and cost per USABLE match is reported, labelled SIMULATED",
    total === 400_000 && typeof sc?.costPerUsableMatchUsd === "number" && sc.costPerUsableMatchUsd > 0 && /SIMULATED/.test(simA?.label ?? ""), { total, cpu: sc?.costPerUsableMatchUsd })
  check("T30 POSITIVE the arithmetic holds: cost per usable = spend ÷ usable matches", !!sc && Math.abs(sc.costPerUsableMatchUsd - Math.round((sc.spendUsd / sc.usableMatches) * 1e4) / 1e4) < 1e-4)
  check("T30 NEGATIVE an unpriced provider (Datafiniti) is never bought in the simulation; BatchData is not bought under today's terms", !!sc && !("datafiniti" in sc.providerCalls) && !("batchdata" in sc.providerCalls), sc?.providerCalls)
  const pd = pilot.FIELD_PILOT_DESIGN
  check("T30 POSITIVE the bounded pilot is OWNER-HELD with a BLANK dollar cap (null) and approved=false", !!pd && pd.dollarCapUsd === null && pd.approved === false && /OWNER-HELD/.test(pd.status))
  check("T30 POSITIVE the pilot names the owner actions that must precede it (Versium terms, BatchData §6.25 + §32, Datafiniti price, the cap)", !!pd && pd.ownerActionsBefore.some((a: string) => /§32/.test(a)) && pd.ownerActionsBefore.some((a: string) => /dollar cap/.test(a)))

  // ═══ §S ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§S  surfaces, money discipline, no fixed default")
  const page = code("app/dashboard/superadmin/connector-healing/page.tsx")
  const iGate = page.indexOf('requirePlatformCapability("providers")'), iArb = page.indexOf("decideFieldProvider("), iSim = page.indexOf("simulateFieldArbitration(")
  check("S POSITIVE the Platform Command Center (connector-healing) shows the field arbiter, the catalog and the simulation — after the providers gate", iGate > 0 && iArb > iGate && iSim > iGate && /PROVIDER_FIELD_CATALOG\.map/.test(page))
  const summary = typeof rail.tenantSafeArbitrationSummary === "function" ? rail.tenantSafeArbitrationSummary([dM, dF, dFproof, dV].filter(Boolean)) : null
  const sumText = JSON.stringify(summary ?? {})
  check("S POSITIVE the tenant-safe summary counts outcomes and carries no provider name, price or License detail", !!summary && summary.byOutcome?.buy === 2 && !/versium|batchdata|rentcast|datafiniti|\$\d|terms-of-service/i.test(sumText), summary)
  check("S CONTROL — that finder sees a provider name", /versium|batchdata|rentcast|datafiniti|\$\d|terms-of-service/i.test(JSON.stringify({ x: "Versium $0.05" })))
  check("S POSITIVE the tenant enrichment panel reads the tenant-safe decision counts", /lien_status_decisions/.test(code("app/dashboard/admin/data-health/enrichment-backlog-panel.tsx")))
  const msgs = Object.values(((dF as any) && rail.decideFieldProvider) ? ["held_license", "unknown"].map((o) => decide({ field: "foreclosure_status", purpose: o === "held_license" ? "marketing_outreach" : "tenant_record_enrichment", requestTenantId: B1, marketingConsent: null })?.customerMessage) : [])
  check("S POSITIVE user-facing copy says \"License\", never \"licence\"", msgs.some((m) => /License/.test(String(m))) && !msgs.some((m) => /licence/.test(String(m))), msgs)
  const orch = code("lib/lead-pipeline/enrichment-orchestrator.ts")
  const BD_DEFAULT = /enrichPropertyDatasetsBatchData\(\s*propertyAddress\s*\)/
  check("S NEGATIVE \"BatchData by default\" is gone: the drain's property step no longer buys a full BatchData record for every row — it calls the field leg", !BD_DEFAULT.test(orch) && /runPropertyLienStatusLeg\(/.test(orch) && /lienStatusFieldsMissing\(/.test(orch))
  check("S CONTROL — that finder sees the old default call", BD_DEFAULT.test(`await enrichPropertyDatasetsBatchData(propertyAddress)`))
  check("S POSITIVE the ONE BatchData gate still runs before the property request (157K shape kept)", /resolveBatchDataAccess\(\{ brokerageId, purpose: 'acquisition', capability: 'property_lien_status' \}\)/.test(orch) && orch.indexOf("capability: 'property_lien_status'") < orch.indexOf("enrichPropertyDatasetsBatchData("))
  const meterInStep = (() => { const i = orch.indexOf("runPropertyLienStatusLeg("); const j = orch.indexOf("result.succeeded++", i); return i > 0 && j > i ? orch.slice(i, j) : "" })()
  check("S NEGATIVE the step no longer books its own second meterVendorSpend (the leg books once, under its key)", meterInStep.length > 0 && !/meterVendorSpend\(/.test(meterInStep))
  check("S POSITIVE the property write carries the tenant predicate and counts what it matched", /\.update\(patch\)\.eq\('id', entityId\)\.eq\('brokerage_id', brokerageId\)\.select\('id'\)/.test(orch))
  const routeRow = rail.CONTACT_PROVIDER_ROUTES?.property_lien_status ?? []
  check("S POSITIVE the stale \"no active provider sells mortgage facts\" premise is corrected on the route row (Versium listed, wave-158 evidence comment)", routeRow[0]?.provider === "versium" && /premise "no active provider sells mortgage facts" was FALSE/.test(raw("lib/ai-isa/property-lookup-rail.ts")))
  check("S POSITIVE owner-liftable policy rows exist and are EMPTY today (contracted rights, sample proof, held add-ons)",
    !!rail.PROVIDER_CONTRACTED_RIGHTS && Object.keys(rail.PROVIDER_CONTRACTED_RIGHTS).length === 0 && !!rail.PROVIDER_FIELD_SAMPLE_PROOF && Object.keys(rail.PROVIDER_FIELD_SAMPLE_PROOF).length === 0 && !!rail.PROVIDER_HELD_ADD_ONS && Object.keys(rail.PROVIDER_HELD_ADD_ONS).length === 0)
  const cat: any[] = rail.PROVIDER_FIELD_CATALOG ?? []
  const vNo = ["foreclosure_status", "deed_transfer", "open_mortgage_balance", "equity_estimate"].map((f) => cat.find((r) => r.provider === "versium" && r.field === f)?.evidence?.status)
  check("S POSITIVE reviewer's caution, field by field: Versium foreclosure / deed / open balance / equity are each recorded UNVERIFIED (never assumed)", vNo.every((s) => s === "unverified"), vNo)
  const bdP = ["foreclosure_status", "involuntary_lien", "deed_transfer", "dnc_flag"].map((f) => cat.find((r) => r.provider === "batchdata" && r.field === f)?.evidence?.status)
  check("S POSITIVE BatchData's dataset-level fields are PARTIAL (exact keys not public), not verified", bdP.every((s) => s === "partial"), bdP)
  check("S NEGATIVE no catalog price is a guess: every unverified price is null", cat.length > 30 && cat.filter((r) => r.price.status !== "verified").every((r) => r.price.amountUsd === null))
  check("S POSITIVE 0 network calls across every drive", G.__C.fetches === 0, G.__C.fetches)

  console.log(`\n${"═".repeat(72)}\nWAVE 158C FIELD ARBITER — (root: ${ROOT === WT ? "worktree" : ROOT})`)
  if (failed > 0) for (const f of fails) console.log(`  · ${f}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_C_PASS" : "WAVE158_C_FAIL")
  console.log("BLIND SPOTS: the in-memory client has no row security / CHECK / FK; rpc is refused (the budget gate's degraded fail-open path is what runs); the provider transports are stubs shaped from the documented responses (no live call was made — BatchData's exact JSON keys are unverified); the Datafiniti producer's free count is a stripped-source order check here (driven end to end by its own guard); the simulation's hit / usable rates are assumptions, not measurements; the orchestrator's Step 6f is source-checked, not driven (the leg it calls is driven); the UI is source-checked, not rendered.")
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE158_C_FAIL"); process.exit(1) })
