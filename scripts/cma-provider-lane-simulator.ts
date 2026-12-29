#!/usr/bin/env tsx
/**
 * scripts/cma-provider-lane-simulator.ts   (tsx scripts/cma-provider-lane-simulator.ts)
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CMA PROVIDER LANE — WHO SERVES WHICH SIDE, AND WHAT A PROVIDER'S OWN
 * ESTIMATE IS ALLOWED TO BECOME.
 *
 * OWNER, VERBATIM:
 *   "rentcast is how we make available mls info if the tenant doesn't have
 *    idxbroker setup and we use perplexity for under contract or pending
 *    property listings which rentcast doesn't hold. this comps searching was
 *    already established and then we use the current years state appraiser
 *    guidelines for adjustments. getting a cma is very complicated and rentcast
 *    does ovver an avm which can be argued but a possible baseline."
 *
 * Four claims live in that paragraph, and this proof stands over all four.
 *
 *   P1  SOURCING PRECEDENCE. A tenant who has connected their OWN IDX Broker
 *       account is not billed for the platform's RentCast — not for the active
 *       side and not for the sold side. The decision is made BEFORE the pull.
 *
 *   P2  PERPLEXITY NEVER REACHES THE CLOSED SET. The AI gap-fill exists for the
 *       pending/active sides RentCast structurally cannot serve. Closed sales
 *       are the ONLY input to the dollar range, so an AI-sourced sale price
 *       would not degrade the estimate — it would BECOME it. The proof feeds a
 *       gap-filler that RETURNS closed comps anyway and requires that none of
 *       them survive.
 *
 *   P3  THE AVM IS A BASELINE, NEVER THE ANSWER. RentCast's automated valuation
 *       is carried, labelled, and structurally separated from the value
 *       conclusion. It never becomes estimatedValueMid, it never becomes
 *       cma_reports.recommended_price, and an empty comp set is NOT rescued by
 *       an available AVM — a CMA with no closed sale still produces no range.
 *
 *   P4  A MISSING BASELINE READS AS MISSING. Refused, suppressed, unreachable or
 *       simply absent → `available: false`, `value: null`, and a plain sentence.
 *       Never 0, never a silently omitted line.
 *
 * ── HOW THIS PROOF IS BUILT ─────────────────────────────────────────────────
 * TWO LAYERS, and the first one is the one that matters.
 *
 *   BEHAVIOUR — the REAL `sourceCompsForCma` and `runAiCma` are executed. Only
 *   the lane's EDGES are stubbed (the RentCast client, the eligibility gate, the
 *   IDX client, the Perplexity finder, the rate table, the narrative model), so
 *   what is asserted is what the production functions actually do with a given
 *   provider state — not what their source text looks like. `server-only` is a
 *   build marker that throws outside a React Server Component, so it and the
 *   edge modules are redirected through `registerHooks` to stubs that dispatch
 *   via globalThis, which is what lets one cached module graph be re-aimed per
 *   scenario.
 *
 *   CONSTRUCT — a small number of facts a behaviour test cannot see: that
 *   `app/actions/ai-cma.ts` writes `recommended_price` from the comp-bounded
 *   pricing strategy and never from the AVM, and that the range computation
 *   never reads the baseline.
 *
 * ── NEGATIVE CONTROLS ───────────────────────────────────────────────────────
 * Each control writes the real defect into the real file and re-runs the WHOLE
 * behaviour layer IN A CHILD PROCESS — a fresh module graph, because these are
 * runtime assertions and a patched file cannot be re-imported into a cached
 * one. The patch is verified to have applied (a find-string that silently stops
 * matching is theatre), the child is required to EXIT NON-ZERO, and the file is
 * restored and re-verified by sha256.
 *
 * ── WHAT THIS PROOF DELIBERATELY ONLY WARNS ABOUT ───────────────────────────
 * The owner said "the CURRENT YEARS state appraiser guidelines". The adjustment
 * math is deterministic and that IS asserted. The YEAR is not implemented at
 * all — see the findings printed at the end. Those are reported as ⚠ FINDINGS
 * rather than failures because the fix is a schema + seed decision outside this
 * lane, and a proof that fails for a defect nobody in this lane can fix teaches
 * the next reader to ignore it.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { stripComments } from "./strip-comments"

const ROOT = process.cwd()
const CHILD = process.env.CPL_SIM_CHILD === "1"
const ASSERT_ONLY = CHILD || process.argv.includes("--assert-only")

const raw = (p: string) => readFileSync(join(ROOT, p), "utf8")
const sha = (p: string) => createHash("sha256").update(raw(p)).digest("hex")
/** Comment-stripped source. Load-bearing: these files quote their own defects. */
const code = (p: string) => stripComments(raw(p))

const F = {
  comps: "lib/cma/comp-provider.ts",
  orch: "lib/cma/ai-cma-orchestrator.ts",
  readers: "lib/property/rentcast.ts",
  rates: "lib/cma/state-adjustment-rates.ts",
  // lane 86F: the CMA writer (cma_reports / cma_comparables / cma_price_adjustments) moved
  // to the server-only core the autonomous chain can run; the rule follows the WRITER.
  action: "lib/cma/ai-cma-report.ts",
}

let pass = 0
const failures: string[] = []
const findings: string[] = []
function check(name: string, ok: boolean, detail?: string): boolean {
  if (ok) { pass++; console.log(`  ✓ ${name}`) }
  else { failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
  return ok
}
function finding(name: string, detail: string): void {
  findings.push(`${name} — ${detail}`)
  console.log(`  ⚠ FINDING ${name}`)
}

// ─────────────────────────────────────────────────────────────────────────────
// MODULE INTERCEPTION — so the REAL comp sourcing and the REAL orchestrator run
// ─────────────────────────────────────────────────────────────────────────────
const STUBS: Record<string, string> = {
  "@/lib/property/rentcast":
    "export const getRentcastAvmAndComps = (...a) => globalThis.__CPL.getRentcastAvmAndComps(...a);" +
    // RENTCAST_USD_PER_REQUEST is a plain re-exported constant (wave 70), never
    // stubbed via a spy — RENTCAST_COMPS_COST_CENTS is derived from it at
    // MODULE LOAD time in comp-provider.ts, so the stub's value must be the
    // SAME 0.074 the real module declares (W4d below asserts the real file
    // still says so) or the derived constant silently drifts from what W4a checks.
    "export const RENTCAST_USD_PER_REQUEST = 0.074",
  "@/lib/property/rentcast-eligibility":
    "export const resolveRentcastEligibility = (...a) => globalThis.__CPL.resolveRentcastEligibility(...a)",
  "@/lib/vendor-governance/usage-logger":
    "export const logVendorUsage = (...a) => globalThis.__CPL.logVendorUsage(...a)",
  "@/lib/vendor-governance/meter-vendor":
    "export const meterVendorSpend = (...a) => globalThis.__CPL.meterVendorSpend(...a)",
  "./comp-supplement-cache":
    "export const getCachedCompSupplement = (...a) => globalThis.__CPL.getCachedCompSupplement(...a);" +
    "export const setCachedCompSupplement = (...a) => globalThis.__CPL.setCachedCompSupplement(...a)",
  "@/lib/idxbroker-client":
    "export const IDXBrokerClient = { forBrokerage: (...a) => globalThis.__CPL.idxForBrokerage(...a) }",
  "./perplexity-comp-finder":
    "export const findCompsViaPerplexity = (...a) => globalThis.__CPL.findCompsViaPerplexity(...a);" +
    "export const PERPLEXITY_COMP_SEARCH_COST_USD = 0.01",
  "@/lib/ai/models":
    "export const generateTextRouted = (...a) => globalThis.__CPL.generateTextRouted(...a)",
  "@/lib/supabase/service":
    "export const createServiceClient = (...a) => globalThis.__CPL.createServiceClient(...a)",
}

registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true }
    const stub = STUBS[spec]
    if (stub) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(spec, ctx)
  },
})

// ─────────────────────────────────────────────────────────────────────────────
// THE WORLD each scenario configures
// ─────────────────────────────────────────────────────────────────────────────
const isoDaysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10)

/** A RentCast comparable as lib/property/rentcast-normalize hands it over. */
function rcComp(over: Record<string, any> = {}): any {
  return {
    address: `${Math.round(Math.random() * 9000)} Provider Way`,
    sale_price: 600_000,
    square_feet: 2000,
    bedrooms: 3,
    bathrooms: 2,
    lot_size_acres: 0.25,
    year_built: 2005,
    days_on_market: 20,
    price_per_sqft: 300,
    correlation: 0.9,
    distance_miles: 0.4,
    listed_date: null,
    last_seen_date: null,
    removed_date: null,
    ...over,
  }
}

/** A ScoredComp as the Perplexity finder hands it over. */
function aiComp(status: "closed" | "pending" | "active", price: number): any {
  return {
    address: `${Math.round(Math.random() * 9000)} Web Search Blvd`,
    status,
    salePrice: price,
    saleDate: isoDaysAgo(30),
    sqftLiving: 2000, bedrooms: 3, fullBaths: 2, halfBaths: 0,
    garageSpaces: null, hasPool: null, isWaterfront: null, hasView: null,
    lotSizeAcres: null, yearBuilt: 2005, conditionGrade: null,
    basementFinished: null, isNewConstruction: null, isGated: null,
    daysOnMarket: 10, pricePerSqft: null, similarityScore: 0.5,
    citation: "https://example.com/listing", distanceMiles: null,
    sourceProvider: "perplexity",
    priceBasis: status === "closed" ? "closed_sale" : "list_price",
  }
}

// `effective_year` is part of every row because the rate reader now RESOLVES A
// VINTAGE: it selects the column and bounds the read with `.lte("effective_year",
// year)` taken from the CMA's own date. A fixture row with no year is a row the
// production resolver correctly refuses to quote as any year's guidance. See
// scripts/appraiser-guidelines-simulator.ts, which owns that behaviour.
const RATE_ROWS = [
  { state: "US", adjustment_type: "sqft_living", rate_basis: "pct_of_comp_price", typical_rate_low: 0.0001, typical_rate_mid: 0.0002, typical_rate_high: 0.0004, unit: "per sqft", notes: null, source: "US default", effective_year: 2024 },
  { state: "US", adjustment_type: "bedroom", rate_basis: "pct_of_comp_price", typical_rate_low: 0.01, typical_rate_mid: 0.02, typical_rate_high: 0.03, unit: "per bed", notes: null, source: "US default", effective_year: 2024 },
  { state: "US", adjustment_type: "time_market_trend", rate_basis: "pct_of_comp_price", typical_rate_low: 0.001, typical_rate_mid: 0.003, typical_rate_high: 0.006, unit: "per month", notes: null, source: "US default", effective_year: 2024 },
]

interface World {
  eligibility: any
  rentcast: { comps: any[]; avm: { value: number | null; rangeLow: number | null; rangeHigh: number | null }; avmAvailable: boolean; avmUnavailableReason: string | null }
  idxConfigured: boolean
  idxRows: any[]
  ai: any
  /** Wave 92 — the WIDENED RentCast supplement's answer (a call carrying maxRadiusMiles); absent →
   *  the first pull's answer is repeated. */
  rentcastWide?: any
  /** Wave 92 — the same-day supplement cache's answer for this scenario. */
  cache?: any
  /** Spies. */
  rentcastCalls: any[]
  aiCalls: any[]
  ledger: any[]
  cacheWrites: any[]
  eligibilityCalls: any[]
}

let W: World

function eligible(): any {
  return {
    eligible: true, reason: "eligible",
    idx: { status: "not_connected" }, platformKeyPresent: true,
    budget: { checked: true, degraded: false },
    detail: "RentCast is eligible for this tenant.",
  }
}
function tenantHasIdx(): any {
  return {
    eligible: false, reason: "tenant_has_idx", idxOwnerType: "brokerage",
    idx: { status: "credential_found", ownerType: "brokerage" }, platformKeyPresent: true,
    budget: { checked: false, degraded: false },
    detail: "RentCast was not called: this tenant has connected their own IDX Broker credentials at brokerage scope.",
  }
}

function budgetExhausted(): any {
  return {
    eligible: false, reason: "budget_exhausted",
    idx: { status: "not_connected" }, platformKeyPresent: true,
    budget: { checked: true, degraded: false },
    detail: "RentCast was not called: this brokerage is over its monthly vendor budget, so the paid property-data tier is paused for the rest of the billing month.",
  }
}

function newWorld(over: Partial<World> = {}): World {
  return {
    eligibility: eligible(),
    rentcast: { comps: [], avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "no_estimate" },
    idxConfigured: false,
    idxRows: [],
    ai: null,
    rentcastCalls: [], aiCalls: [], ledger: [], cacheWrites: [], eligibilityCalls: [],
    ...over,
  }
}

;(globalThis as any).__CPL = {
  // Wave 92 (lane 92B): the gate's readKind rule — a tenant-IDX verdict suppresses only a
  // SALE-LISTINGS read; a property-data read (comparables) is eligible. The REAL resolver's rule is
  // proved in scripts/rentcast-platform-guard.ts; this stub mirrors it so the REAL comp sourcing is
  // exercised under it, and records the readKind the caller asked with (P1i asserts it).
  resolveRentcastEligibility: async (args: any) => {
    W.eligibilityCalls.push(args)
    if (args?.readKind === "property_data" && W.eligibility?.reason === "tenant_has_idx") return eligible()
    return W.eligibility
  },
  getRentcastAvmAndComps: async (args: any) => {
    W.rentcastCalls.push(args)
    const answer = args?.maxRadiusMiles != null && W.rentcastWide ? W.rentcastWide : W.rentcast
    // wave 156 (156I r5): the real read now SAYS whether it billed (paidRequest); a stub that answered was a billed request
    // unless it answered with a provider error (RentCast does not bill an error) — the CMA books cost from this field only.
    return { ...answer, eligibility: W.eligibility, paidRequest: answer?.avmUnavailableReason !== "provider_error" }
  },
  logVendorUsage: async (row: any) => { W.ledger.push(row); return null },
  meterVendorSpend: async (row: any) => { W.ledger.push(row); return true },
  // Wave 92 — the RentCast widened supplement's same-day cache, driven per scenario (P5).
  getCachedCompSupplement: async () => W.cache ?? { hit: false, payload: null, costCents: 0 },
  setCachedCompSupplement: async (...a: any[]) => { W.cacheWrites.push(a) },
  idxForBrokerage: async () => ({
    isConfigured: () => W.idxConfigured,
    searchActiveListings: async () => W.idxRows,
  }),
  findCompsViaPerplexity: async (input: any) => {
    W.aiCalls.push(input)
    return W.ai ?? {
      closedComps: [], pendingComps: [], activeComps: [], citations: [],
      searchQuery: "", rawAnalysis: "", arvMode: false, droppedUnusableRows: 0,
    }
  },
  generateTextRouted: async () => ({ text: "NARRATIVE" }),
  createServiceClient: () => {
    // The rate read is `.select(…).in("state", […]).lte("effective_year", year)`;
    // the terminal call is the one that resolves.
    const q: any = {
      select: () => q,
      in: () => q,
      lte: async (_col: string, year: number) => ({
        data: RATE_ROWS.filter((r) => r.effective_year <= year),
        error: null,
      }),
    }
    return { from: () => q }
  },
}

const SUBJECT = {
  address: "1 Subject St", city: "Tampa", state: "FL", zip: "33601",
  propertyType: "single_family" as const,
  sqftLiving: 2000, bedrooms: 3, fullBaths: 2, halfBaths: 0, yearBuilt: 2005,
}

// ─────────────────────────────────────────────────────────────────────────────
// BEHAVIOUR LAYER
// ─────────────────────────────────────────────────────────────────────────────
async function behaviourLayer(): Promise<void> {
  const { sourceCompsForCma, PROVIDER_AVM_BASELINE_LABEL } = await import("../lib/cma/comp-provider")
  const { runAiCma } = await import("../lib/cma/ai-cma-orchestrator")

  const source = (over: any = {}) =>
    sourceCompsForCma({
      brokerageId: "b1", agentUserId: "u1", teamId: null,
      address: SUBJECT.address, city: SUBJECT.city, state: SUBJECT.state, zip: SUBJECT.zip,
      subject: SUBJECT, propertyType: SUBJECT.propertyType,
      systemSource: "ai_cma", contactId: "contact-42", ...over,
    })

  // ── P1 · PRECEDENCE — re-anchored wave 92 (lane 92B) to the owner's ruling (2026-10-01): "use
  // rentcast as much as possible regarding … comparable … this is supposed to run for the full
  // platform." The tenant's own IDX feed still wins the side it can SUBSTITUTE for (active /
  // pending); the SOLD side — which IDX cannot serve — is RentCast's for EVERY tenant.
  console.log("\n[P1 · sourcing precedence — tenant IDX wins active/pending; RentCast serves the sold side for every tenant]")
  W = newWorld({
    eligibility: tenantHasIdx(),
    rentcast: {
      comps: [rcComp({ removed_date: isoDaysAgo(35) }), rcComp({ removed_date: isoDaysAgo(65) }), rcComp({ removed_date: isoDaysAgo(95) })],
      avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "no_estimate",
    },
    idxConfigured: true,
    idxRows: [
      { address: "10 IDX Ln", city: "Tampa", state: "FL", price: 610_000, bedrooms: 3, bathrooms: 2, squareFeet: 2000, yearBuilt: 2006, daysOnMarket: 5, status: "Active", mlsNumber: "M1" },
      { address: "12 IDX Ln", city: "Tampa", state: "FL", price: 625_000, bedrooms: 3, bathrooms: 2, squareFeet: 2050, yearBuilt: 2004, daysOnMarket: 9, status: "Active", mlsNumber: "M2" },
      { address: "14 IDX Ln", city: "Tampa", state: "FL", price: 640_000, bedrooms: 3, bathrooms: 2, squareFeet: 2100, yearBuilt: 2007, daysOnMarket: 2, status: "Pending", mlsNumber: "M3" },
    ],
  })
  let r = await source()
  check("P1a a tenant with their OWN IDX feed STILL has the RentCast comparable pull issued (sold side)",
    W.rentcastCalls.length === 1, `rentcast called ${W.rentcastCalls.length}×`)
  check("P1b the provenance says RentCast was eligible and queried, and that the tenant owns an IDX feed",
    r.provenance.rentcastEligibility === "eligible" && r.provenance.tenantOwnsIdx === true
      && r.provenance.rentcastConfigured === true,
    JSON.stringify({ reason: r.provenance.rentcastEligibility, owns: r.provenance.tenantOwnsIdx }))
  check("P1c the active side is served by the tenant's IDX feed",
    r.provenance.activeProvider === "idxbroker" && r.activeComps.length === 2)
  check("P1d the closed side is RentCast's — 3 sold, the value range has a basis",
    r.closedComps.length === 3 && r.provenance.soldProvider === "rentcast")
  check("P1e the one RentCast request is booked on the CMA's cost estimate",
    r.provenance.estimatedCostCents > 0, `cents=${r.provenance.estimatedCostCents}`)
  check("P1i the comp sourcing asks the gate as a PROPERTY-DATA read (the IDX substitute rule is for sale-listing searches)",
    W.eligibilityCalls.some((a) => a?.readKind === "property_data"), JSON.stringify(W.eligibilityCalls.map((a) => a?.readKind)))

  // ── P1f · precedence the other way — no tenant IDX → RentCast serves ──────
  W = newWorld({
    rentcast: {
      comps: [rcComp({ removed_date: isoDaysAgo(40) }), rcComp({ removed_date: isoDaysAgo(70) }), rcComp({ removed_date: isoDaysAgo(100) }),
              rcComp({ last_seen_date: isoDaysAgo(2), sale_price: 615_000 })],
      avm: { value: 612_000, rangeLow: 585_000, rangeHigh: 640_000 }, avmAvailable: true, avmUnavailableReason: null,
    },
  })
  r = await source()
  check("P1f with no tenant IDX, RentCast serves the closed side and the pull IS issued — ONCE (the mix was met, so no widened supplement)",
    W.rentcastCalls.length === 1 && r.provenance.soldProvider === "rentcast" && r.closedComps.length === 3
      && r.provenance.rentcastSupplementSoldCount === 0)
  check("P1g the CMA lane is what the vendor ledger records — not the client's default lane",
    W.rentcastCalls[0]?.systemSource === "ai_cma", `systemSource=${W.rentcastCalls[0]?.systemSource}`)
  check("P1h the contact the CMA is for reaches the ledger, so a charge is traceable past the tenant",
    W.rentcastCalls[0]?.contactId === "contact-42", `contactId=${W.rentcastCalls[0]?.contactId}`)

  // ── P3/P4 · THE AVM BASELINE, when it is available ────────────────────────
  console.log("\n[P3 · the AVM is a labelled baseline, never the recommendation]")
  const avail = r.provenance.avmBaseline
  check("P3a the baseline is carried with its provider and its fixed non-conclusion label",
    avail.available === true && avail.value === 612_000 && avail.provider === "rentcast"
      && avail.kind === "provider_automated_estimate" && avail.label === PROVIDER_AVM_BASELINE_LABEL,
    JSON.stringify(avail))
  check("P3b the label itself says out loud that it is NOT the value conclusion or the list price",
    /not this analysis's value conclusion/i.test(avail.label) && /recommended list price/i.test(avail.label))
  check("P3c the provenance notes state the baseline's status in the report's own words",
    r.provenance.notes.some((n) => /BASELINE FOR COMPARISON ONLY/.test(n)))
  // The strongest available form of "the AVM is free": run the SAME world twice,
  // once with the baseline published and once without, and require the call
  // count and the booked spend to be identical. A second lookup — the obvious
  // way to implement this feature — would show up here as an extra call and an
  // extra 15 cents.
  const withAvmCalls = W.rentcastCalls.length
  const withAvmCents = r.provenance.estimatedCostCents
  const savedRentcast = W.rentcast
  W.rentcastCalls = []
  W.rentcast = { ...savedRentcast, avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "no_estimate" }
  const noBaseline = await source()
  check("P3d reading the AVM costs NO second provider call and NO second charge",
    withAvmCalls === 1 && W.rentcastCalls.length === 1
      && withAvmCents === noBaseline.provenance.estimatedCostCents,
    `withAvm={calls:${withAvmCalls},cents:${withAvmCents}} without={calls:${W.rentcastCalls.length},cents:${noBaseline.provenance.estimatedCostCents}}`)
  W.rentcast = savedRentcast
  W.rentcastCalls = []

  const cma = await runAiCma({ mode: "standard", brokerageId: "b1", agentUserId: "u1", subject: SUBJECT })
  check("P3e runAiCma surfaces the baseline on its OWN field, separate from the range",
    cma.providerAvmBaseline.value === 612_000 && cma.providerAvmBaseline.available === true)
  check("P3f the value conclusion is derived from the COMPS and is not the AVM",
    cma.estimatedValueMid > 0 && cma.estimatedValueMid !== 612_000
      && cma.estimatedValueLow !== 612_000 && cma.estimatedValueHigh !== 612_000,
    `mid=${cma.estimatedValueMid}`)
  check("P3g the seller-facing disclaimers carry the baseline AND its non-conclusion status",
    cma.disclaimers.some((d) => /BASELINE FOR COMPARISON ONLY/.test(d) && /recommended list price/i.test(d)))

  // ── P3h · an available AVM does NOT rescue an empty closed set ────────────
  W = newWorld({
    rentcast: {
      comps: [], // provider served no comparable at all
      avm: { value: 750_000, rangeLow: 700_000, rangeHigh: 800_000 }, avmAvailable: true, avmUnavailableReason: null,
    },
  })
  const noComps = await runAiCma({ mode: "standard", brokerageId: "b1", subject: SUBJECT })
  check("P3h a CMA with NO closed comparable still produces NO range, even with an AVM in hand",
    noComps.estimatedValueMid === 0 && noComps.estimatedValueLow === 0 && noComps.estimatedValueHigh === 0
      && noComps.providerAvmBaseline.value === 750_000,
    `mid=${noComps.estimatedValueMid}`)
  check("P3i …and the caller's refusal condition (adjustedComps===0 || mid<=0) still fires",
    noComps.adjustedComps.length === 0)

  // ── P4 · a missing baseline reads as missing, never as zero ───────────────
  console.log("\n[P4 · a refused or absent baseline reads as absent — never 0, never silent]")
  // Re-anchored wave 92: a tenant-IDX verdict no longer suppresses a property-data read, so the
  // DELIBERATE non-call this scenario needs is the budget pause (still a decision, not an outage).
  W = newWorld({ eligibility: budgetExhausted(), idxConfigured: true, idxRows: [] })
  r = await source()
  let b = r.provenance.avmBaseline
  check("P4a suppressed provider → available:false, value NULL (not 0), reason present",
    b.available === false && b.value === null && b.rangeLow === null && b.rangeHigh === null
      && typeof b.unavailableNote === "string" && b.unavailableNote.length > 0,
    JSON.stringify(b))
  check("P4b the reason names the DELIBERATE suppression rather than a provider outage",
    /over its monthly vendor budget/i.test(b.unavailableNote ?? ""))
  check("P4c the absence is stated in the notes rather than silently omitted",
    r.provenance.notes.some((n) => /No provider AVM baseline is available/.test(n)))

  W = newWorld({
    rentcast: {
      comps: [rcComp({ removed_date: isoDaysAgo(30) }), rcComp({ removed_date: isoDaysAgo(60) }), rcComp({ removed_date: isoDaysAgo(90) })],
      avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "no_estimate",
    },
  })
  const noAvm = await runAiCma({ mode: "standard", brokerageId: "b1", subject: SUBJECT })
  b = noAvm.providerAvmBaseline
  check("P4d provider answered with no estimate → still available:false / value NULL",
    b.available === false && b.value === null && /published no automated valuation/i.test(b.unavailableNote ?? ""))
  check("P4e the range is unaffected by the missing baseline",
    noAvm.estimatedValueMid > 0 && noAvm.adjustedComps.length === 3)
  check("P4f the disclaimers SAY there is no baseline instead of omitting the line",
    noAvm.disclaimers.some((d) => /No provider automated valuation \(AVM\) baseline is shown/.test(d)))

  W = newWorld({
    rentcast: {
      comps: [rcComp({ removed_date: isoDaysAgo(30) })],
      avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "provider_error",
    },
  })
  r = await source()
  check("P4g a FAILED lookup is not reported as 'the property has no value'",
    r.provenance.avmBaseline.available === false
      && /lookup failure, not a statement/i.test(r.provenance.avmBaseline.unavailableNote ?? ""))

  // ── P5 · THE WIDENED RENTCAST SUPPLEMENT (wave 92, lane 92B) ──────────────
  // Replaced the BatchData comps-dataset supplement: when the first pull leaves the SOLD side
  // short, RentCast's own comparable search is asked ONCE more with wider bounds; a same-day cache
  // hit costs nothing; a failed widened request is never cached.
  console.log("\n[P5 · the sold-side supplement is RentCast's WIDENED search — never BatchData]")
  W = newWorld({
    rentcast: {
      comps: [rcComp({ address: "1 First Pull Rd", removed_date: isoDaysAgo(40) })],
      avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "no_estimate",
    },
    rentcastWide: {
      comps: [rcComp({ address: "1 First Pull Rd", removed_date: isoDaysAgo(40) }), rcComp({ address: "2 Wide Rd", removed_date: isoDaysAgo(150) }),
              rcComp({ address: "3 Wide Rd", removed_date: isoDaysAgo(250) }), rcComp({ address: "4 Too Old Rd", removed_date: isoDaysAgo(500) })],
      avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "no_estimate",
    },
  })
  r = await source()
  const wideCall = W.rentcastCalls[1]
  check("P5a a short sold side triggers EXACTLY one widened RentCast request (25 comps, 3 mi, 365 days)",
    W.rentcastCalls.length === 2 && wideCall?.limit === 25 && wideCall?.maxRadiusMiles === 3 && wideCall?.daysOld === 365,
    JSON.stringify(wideCall))
  check("P5b the widened rows fill the sold side to the minimum — de-duplicated by address, the >12-month row refused",
    r.closedComps.length === 3 && r.provenance.rentcastSupplementSoldCount === 2
      && !r.closedComps.some((c) => /Too Old/.test(c.address)) && r.provenance.soldWindowWidened === true,
    JSON.stringify({ n: r.closedComps.length, supp: r.provenance.rentcastSupplementSoldCount }))
  check("P5c every supplement row is a RentCast provider record (never BatchData, never AI)",
    r.closedComps.every((c) => c.sourceProvider === "rentcast"))
  check("P5d the successful widened answer is cached for the day (one write, tagged rentcast)",
    W.cacheWrites.length === 1 && W.cacheWrites[0]?.[1]?.via === "rentcast")
  // The stubbed Perplexity gap-fill (active/pending, 1¢ — PERPLEXITY_COMP_SEARCH_COST_USD 0.01) is
  // booked beside the two RentCast requests when it ran; it is subtracted so this asserts RentCast.
  const gapFillCents = r.provenance.aiGapFillAttempted ? 1 : 0
  check("P5e both RentCast requests are on the CMA's cost estimate (2 × RentCast's per-request price)",
    Math.abs(r.provenance.estimatedCostCents - gapFillCents - 2 * 7.4) < 0.01, `cents=${r.provenance.estimatedCostCents} gapFill=${gapFillCents}`)

  const firstPull = W.rentcast
  W = newWorld({
    rentcast: firstPull,
    cache: { hit: true, costCents: 7, payload: { via: "rentcast", comps: [rcComp({ address: "8 Cached Rd", removed_date: isoDaysAgo(60) }), rcComp({ address: "9 Cached Rd", removed_date: isoDaysAgo(80) })] } },
  })
  r = await source()
  check("P5f a same-day cache HIT fills the shortfall with NO second request",
    W.rentcastCalls.length === 1 && r.closedComps.length === 3 && W.cacheWrites.length === 0)

  W = newWorld({
    rentcast: firstPull,
    rentcastWide: { comps: [], avm: { value: null, rangeLow: null, rangeHigh: null }, avmAvailable: false, avmUnavailableReason: "provider_error" },
  })
  r = await source()
  check("P5g a FAILED widened request is never cached and the shortfall is stated",
    W.rentcastCalls.length === 2 && W.cacheWrites.length === 0 && r.closedComps.length === 1
      && r.provenance.notes.some((n) => /widened comparable search was tried/.test(n)))

  W = newWorld({ eligibility: budgetExhausted() })
  r = await source()
  check("P5h a budget-paused tenant gets NO supplement request either (the gate governs both pulls)",
    W.rentcastCalls.length === 0)

  // ── P2 · PERPLEXITY NEVER REACHES THE CLOSED SET ──────────────────────────
  console.log("\n[P2 · the AI gap-fill cannot reach the closed set — asserted against a finder that TRIES]")
  W = newWorld({
    rentcast: {
      comps: [rcComp({ removed_date: isoDaysAgo(30) })], // one closed, nothing live
      avm: { value: 600_000, rangeLow: null, rangeHigh: null }, avmAvailable: true, avmUnavailableReason: null,
    },
    // The finder RETURNS closed comps regardless of what it was asked for. This
    // is the adversarial case: the guard must be the caller's, not the finder's.
    ai: {
      closedComps: [aiComp("closed", 999_000), aiComp("closed", 998_000)],
      pendingComps: [aiComp("pending", 650_000)],
      activeComps: [aiComp("active", 640_000), aiComp("active", 645_000)],
      citations: ["https://example.com/a"],
      searchQuery: "", rawAnalysis: "", arvMode: false, droppedUnusableRows: 0,
    },
  })
  r = await source()
  check("P2a the gap-fill was actually attempted (otherwise the rest proves nothing)",
    r.provenance.aiGapFillAttempted === true && W.aiCalls.length === 1)
  check("P2b the finder was asked for ZERO closed comps",
    W.aiCalls[0]?.want?.closed === 0, JSON.stringify(W.aiCalls[0]?.want))
  check("P2c not one AI-sourced row reached the CLOSED set, though the finder offered two",
    r.closedComps.every((c) => c.sourceProvider !== "perplexity") && r.closedComps.length === 1)
  check("P2d 'sold' never appears on aiGapFilledSlots",
    !r.provenance.aiGapFilledSlots.includes("sold" as any)
      && r.provenance.aiGapFilledSlots.includes("active")
      && r.provenance.aiGapFilledSlots.includes("pending"))
  check("P2e the pending/active sides WERE filled — the gap-fill is live, not disabled",
    r.pendingComps.length === 1 && r.activeComps.length === 2
      && r.pendingComps[0].sourceProvider === "perplexity")
  check("P2f the closed-side refusal is stated as a REFUSAL, not left as an absence",
    r.provenance.notes.some((n) => /was NOT gap-filled by AI web search — deliberately/.test(n)))

  const gapCma = await runAiCma({ mode: "standard", brokerageId: "b1", subject: SUBJECT })
  check("P2g the range still rests only on the provider-verified closed sale",
    gapCma.adjustedComps.length === 1
      && gapCma.adjustedComps.every((a) => a.comp.sourceProvider === "rentcast"))
  check("P2h the disclaimers lead with the unverified rows rather than burying them",
    gapCma.disclaimers.slice(0, 3).some((d) => /NOT ALL COMPARABLES CAME FROM A DATA PROVIDER/.test(d)))

  // ── The adjustment stage is deterministic (owner: state appraiser rates) ──
  console.log("\n[E · the state appraiser rates are applied deterministically]")
  W = newWorld({
    rentcast: {
      comps: [rcComp({ removed_date: isoDaysAgo(30), sale_price: 600_000, square_feet: 1800 }),
              rcComp({ removed_date: isoDaysAgo(45), sale_price: 610_000, square_feet: 1900 }),
              rcComp({ removed_date: isoDaysAgo(60), sale_price: 620_000, square_feet: 2100 })],
      avm: { value: 601_000, rangeLow: null, rangeHigh: null }, avmAvailable: true, avmUnavailableReason: null,
    },
  })
  const a1 = await runAiCma({ mode: "standard", brokerageId: "b1", subject: SUBJECT })
  W.rentcastCalls = []
  const a2 = await runAiCma({ mode: "standard", brokerageId: "b1", subject: SUBJECT })
  check("E1 the same comps + the same rates produce the SAME adjusted prices (no model in the math)",
    JSON.stringify(a1.adjustedComps.map((a) => a.adjustedPrice)) ===
    JSON.stringify(a2.adjustedComps.map((a) => a.adjustedPrice))
      && a1.estimatedValueMid === a2.estimatedValueMid)
  check("E2 every adjustment line carries the rate it used and the basis it used it on",
    a1.adjustedComps.every((a) => a.adjustments.every((adj: any) =>
      typeof adj.rateUsed === "number" && typeof adj.rateBasis === "string" && typeof adj.amount === "number")))
  check("E3 the narrative model is told the figures are computed, not its to revise",
    /applied DETERMINISTICALLY/.test(raw(F.orch)))
}

// ─────────────────────────────────────────────────────────────────────────────
// CONSTRUCT LAYER — the facts a behaviour test cannot see
// ─────────────────────────────────────────────────────────────────────────────
function constructLayer(): void {
  console.log("\n[construct · what the persistence lane is allowed to write]")
  const action = code(F.action)

  // The cma_reports insert payload, isolated so a mention elsewhere in the file
  // cannot pass for a binding.
  const insAt = action.indexOf('.from("cma_reports")')
  const payload = insAt === -1 ? "" : action.slice(insAt, insAt + 2500)
  const recLine = /recommended_price:\s*([^\n,]+)/.exec(payload)?.[1]?.trim() ?? ""
  check("C1 cma_reports.recommended_price is written from the comp-bounded pricing strategy",
    /pricingStrategy\./.test(recLine), `recommended_price: ${recLine || "(not found)"}`)
  check("C2 …and NOTHING in that insert payload binds a column to the AVM baseline",
    payload.length > 0 && !/avm/i.test(payload))
  check("C3 the price range columns are the comp-derived ones",
    /price_range_low:\s*pricingStrategy\./.test(payload) && /price_range_high:\s*pricingStrategy\./.test(payload))

  const orch = code(F.orch)
  // The range computation region: from the closed-comp adjustment through the
  // confidence score. The baseline must not be readable anywhere inside it.
  const from = orch.indexOf("const adjustedPrices")
  const to = orch.indexOf("const confidenceScore")
  const mathRegion = from !== -1 && to > from ? orch.slice(from, to + 400) : ""
  check("C4 the value range + confidence math never reads the AVM baseline",
    mathRegion.length > 0 && !/avmBaseline|providerAvmBaseline/.test(mathRegion))
  check("C5 estimatedValueLow/Mid/High are bound to the comp-derived low/mid/high",
    /estimatedValueLow:\s*Math\.round\(low\)/.test(orch) &&
    /estimatedValueMid:\s*Math\.round\(mid\)/.test(orch) &&
    /estimatedValueHigh:\s*Math\.round\(high\)/.test(orch))

  const comps = code(F.comps)
  check("C6 AI_GAP_FILL_SLOTS admits active + pending and excludes sold, as data",
    /AI_GAP_FILL_SLOTS[^=]*=\s*\[\s*"active"\s*,\s*"pending"\s*\]/.test(comps))
  check("C7 the gap-fill request hard-codes closed:0 rather than relying on the finder's default",
    /want:\s*PerplexityCompSlotRequest\s*=\s*\{\s*closed:\s*0\s*,/.test(comps))

  const readers = code(F.readers)
  // ONE pull site for the comps+AVM call: two would be two prices for one question.
  const compsLookups = (readers.match(/usageType:\s*"comps_lookup"/g) ?? []).length
  const avmComps = (readers.match(/endpoint:\s*"\/avm\/value\(comps\)"/g) ?? []).length
  check("C8 there is exactly ONE comps pull site, so the AVM cannot be billed twice",
    compsLookups === 1 && avmComps === 1, `comps_lookup=${compsLookups} endpoints=${avmComps}`)
  // WAVE 156 (156I r6): the thin reader is DELETED (orphan doctrine, third case) — no second comps entry may exist beside the
  // combined pull; comparables are asked through lib/avm/provider-chain.ts requestPropertyComparables. The rule (no second
  // implementation of the comps pull) is unchanged and now reads: the name is gone and its tombstone names the survivor.
  check("C9 no second comps entry beside the combined pull: getRentcastComps is gone and its tombstone names requestPropertyComparables",
    !/export async function getRentcastComps\b/.test(readers) && /TOMBSTONE[^\n]*`getRentcastComps`[\s\S]{0,600}?requestPropertyComparables/.test(raw(F.readers)))
  check("C10 a parsed AVM figure is never allowed to be 0 — non-positive resolves to null",
    /function parseAvmValue[\s\S]{0,400}?v\s*>\s*0\s*\?\s*v\s*:\s*null/.test(readers))
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 70 → WAVE 92 — RentCast primary AND supplement, the same-day cache skips
// the billed request, and the cost constant is DERIVED.
//
// Wave 70 owner: "comps for sold were being pulled from rentcast … I guess it
// wouldn't hurt to also add comps from batchdata … without high costs."
// Wave 92 owner (2026-10-01): "use rentcast as much as possible regarding …
// comparable" · "batchdata is to be used more for scrapping leads." The BatchData
// comps-dataset supplement is RETIRED; the supplement is RentCast's own widened
// comparable search. STATIC checks on STRIPPED source (§2) — the behaviour of the
// supplement is P5 above; these hold the SHAPE (order, guard, cache) with a
// positive control each.
// ─────────────────────────────────────────────────────────────────────────────
function wave70Layer(): void {
  console.log("\n[wave 70→92 · RentCast primary + widened supplement, same-day cache, derived cost, no BatchData]")
  const comps = code(F.comps)
  const GUARD = "if (closedComps.length < REQUIRED_SOLD_COMPS && rentcastEligibility.eligible)"

  // ── W1: the first RentCast pull precedes the supplement guard ──
  // WAVE 156 (156I r3): the pull asks THE comparables capability (lib/avm/provider-chain.ts requestPropertyComparables, LAW 3);
  // the rule — the first pull precedes the supplement guard — is unchanged, only the call it names moved.
  const rentcastPullIdx = comps.indexOf('avmPull = (await (await import("@/lib/avm/provider-chain")).requestPropertyComparables(')
  const guardIdx = comps.indexOf(GUARD)
  check("W1 the first RentCast pull precedes the widened-supplement guard",
    rentcastPullIdx !== -1 && guardIdx !== -1 && rentcastPullIdx < guardIdx, `pull=${rentcastPullIdx} guard=${guardIdx}`)
  {
    const reversed = `${GUARD} { }\navmPull = (await (await import("@/lib/avm/provider-chain")).requestPropertyComparables(`
    const a = reversed.indexOf('avmPull = (await (await import("@/lib/avm/provider-chain")).requestPropertyComparables('), b = reversed.indexOf(GUARD)
    check("W1-positive-control the ordering check correctly fails on a reversed-order fixture", !(a !== -1 && b !== -1 && a < b))
  }

  // ── W2: the widened request sits inside the short-mix guard ──
  const wideIdx = comps.indexOf("maxRadiusMiles: RENTCAST_SUPPLEMENT_RADIUS_MILES")
  check("W2 the widened RentCast request is reachable only from inside the short-mix guard",
    wideIdx !== -1 && guardIdx !== -1 && wideIdx > guardIdx)
  check("W2b the guard tests closedComps.length against REQUIRED_SOLD_COMPS AND the same eligibility verdict",
    comps.includes(GUARD))
  check("W2-positive-control an unguarded widened call has no guard to be reachable from",
    "await getRentcastAvmAndComps({ maxRadiusMiles: RENTCAST_SUPPLEMENT_RADIUS_MILES })".indexOf(GUARD) === -1)

  // ── W3: the same-day cache is checked first; a hit never calls the provider ──
  const cacheIdx = comps.indexOf("const cached = await getCachedCompSupplement(")
  check("W3a the cache is checked before the widened request", cacheIdx !== -1 && wideIdx !== -1 && cacheIdx < wideIdx)
  const hitStart = comps.indexOf("if (cached.hit && cached.payload) {")
  const hitElse = comps.indexOf("} else {", hitStart)
  const hitBranch = hitStart !== -1 && hitElse !== -1 ? comps.slice(hitStart, hitElse) : ""
  check("W3b the cache-HIT branch never calls the provider", hitBranch.length > 0 && !/getRentcastAvmAndComps\(/.test(hitBranch), `hit length=${hitBranch.length}`)
  check("W3c a successful widened answer is cached, tagged rentcast",
    /setCachedCompSupplement\(fullAddress,\s*\{\s*comps:\s*wideRows,\s*via:\s*"rentcast"\s*\}/.test(comps))
  {
    const rawSrc = raw(F.comps)
    const failIdx = rawSrc.indexOf('if (wide.avmUnavailableReason === "provider_error" && wideRows.length === 0) {')
    const failEnd = rawSrc.indexOf("} else {", failIdx)
    const failBlock = failIdx !== -1 && failEnd !== -1 ? rawSrc.slice(failIdx, failEnd) : ""
    check("W3d a transient widened FAILURE is never cached", failBlock.length > 0 && /NOT cached/.test(failBlock) && !/setCachedCompSupplement\(/.test(failBlock))
  }
  {
    const broken = `if (cached.hit && cached.payload) {\n  wideRows = (await getRentcastAvmAndComps({ address })).comps\n} else {`
    const st = broken.indexOf("if (cached.hit && cached.payload) {"), en = broken.indexOf("} else {", st)
    const br = st !== -1 && en !== -1 ? broken.slice(st, en) : ""
    check("W3-positive-control the hit-branch check correctly fails when the fixture calls the provider",
      !(br.length > 0 && !/getRentcastAvmAndComps\(/.test(br)))
  }

  // ── W4: the cost constant is DERIVED from RENTCAST_USD_PER_REQUEST ──
  check("W4a RENTCAST_COMPS_COST_CENTS is derived from RENTCAST_USD_PER_REQUEST, not a bare literal",
    /const RENTCAST_COMPS_COST_CENTS = RENTCAST_USD_PER_REQUEST \* 100/.test(comps))
  check("W4b RENTCAST_USD_PER_REQUEST is IMPORTED from lib/property/rentcast, not redeclared here",
    /import \{ RENTCAST_USD_PER_REQUEST \} from "@\/lib\/property\/rentcast"/.test(comps))
  check("W4c the retired literal (15) no longer appears as the cost-cents assignment",
    !/const RENTCAST_COMPS_COST_CENTS = 15\b/.test(comps))
  check("W4d RENTCAST_USD_PER_REQUEST itself is 0.074 (7.4¢/request) at its declaration — the real source",
    /export const RENTCAST_USD_PER_REQUEST = 0\.074/.test(code(F.readers)))

  // ── W5: no BatchData anywhere in the comp lane (wave 92) ──
  const BD = /@\/lib\/external\/batchdata-|comparableProperty(?:Count|Preview|Page)\(|fetchBatchDataComps\(|vendorName:\s*"batchdata"/
  check("W5 the comp lane imports and calls NO BatchData module (stripped source)", !BD.test(comps))
  check("W5-positive-control the same finder flags the retired BatchData pre-flight",
    BD.test(`const preflight = await comparablePropertyCount({ address: fullAddress })`) && BD.test(`import { x } from "@/lib/external/batchdata-mcp"`))
}

// ─────────────────────────────────────────────────────────────────────────────
// FINDINGS — reported, deliberately not failed. See the header.
// ─────────────────────────────────────────────────────────────────────────────
function findingsLayer(): void {
  console.log("\n[findings · reported, not failed — the fix is outside this lane]")
  const rates = code(F.rates)
  const reader = rates.slice(rates.indexOf("export async function getStateAdjustmentRates"))

  if (!/effective_year/.test(reader)) {
    finding(
      "the 'current year' in 'current years state appraiser guidelines' is not resolved anywhere",
      "lib/cma/state-adjustment-rates.ts getStateAdjustmentRates selects and filters on `state` only. " +
      "`state_appraiser_adjustment_rates.effective_year` exists on the live table, every live row is 2024, " +
      "and the column is never read — so the rates in use are two years stale and nothing on the report says which vintage they are. " +
      "The table's UNIQUE (state, adjustment_type, rate_basis) also makes it impossible to seed a 2026 row alongside the 2024 one, " +
      "so the owner's requirement is currently unimplementable without a schema change.",
    )
  }
  if (/rateOverride\?:\s*number/.test(rates) && !/apply\([^)]*,[^)]*,[^)]*,[^)]*,[^)]*\)/.test(rates)) {
    finding(
      "computeCompAdjustments accepts a rateOverride that no call site ever passes",
      "lib/cma/state-adjustment-rates.ts — `apply()` takes a 5th `rateOverride` parameter and every one of the " +
      "fourteen call sites passes four arguments, so `rate.mid` is always used. The typical_rate_low / _high columns " +
      "are loaded, formatted into the prompt, and never reach the math.",
    )
  }
  if (/Apply each within the low-high range based on comp similarity/.test(raw(F.rates))) {
    finding(
      "the prompt instructs the model to select a rate the model is not allowed to select",
      "lib/cma/state-adjustment-rates.ts formatRatesForPrompt tells the model 'Apply each within the low-high range " +
      "based on comp similarity', but the adjustments are already computed deterministically at rate.mid before the " +
      "model sees anything. A documented behaviour with no code behind it.",
    )
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// NEGATIVE CONTROLS — defect written in, the whole behaviour layer re-run in a
// CHILD process (fresh module graph), child required to exit non-zero.
// ─────────────────────────────────────────────────────────────────────────────
/** `also` (wave 156, 156I r3): a SECOND patch applied with the first — for a rule that is now held in two places (defence in
 *  depth), where planting the defect in one place alone correctly stays green. Both are restored. */
interface Control { file: string; find: string; replace: string; also?: { file: string; find: string; replace: string } }

function controlled(label: string, c: Control): void {
  const before = raw(c.file)
  const beforeSha = sha(c.file)
  const after = before.replace(c.find, c.replace)
  if (after === before) {
    console.log(`  ✗ NEGATIVE CONTROL ${label} — PATCH DID NOT APPLY; proves nothing`)
    failures.push(`negative control did not apply: ${label}`)
    return
  }
  const alsoBefore = c.also ? raw(c.also.file) : null
  const alsoAfter = c.also && alsoBefore !== null ? alsoBefore.replace(c.also.find, c.also.replace) : null
  if (c.also && alsoAfter === alsoBefore) {
    console.log(`  ✗ NEGATIVE CONTROL ${label} — SECOND PATCH DID NOT APPLY; proves nothing`)
    failures.push(`negative control did not apply: ${label} (second patch)`)
    return
  }
  writeFileSync(join(ROOT, c.file), after)
  if (c.also && alsoAfter !== null) writeFileSync(join(ROOT, c.also.file), alsoAfter)
  let wentRed = false
  try {
    const run = spawnSync("npx", ["tsx", "scripts/cma-provider-lane-simulator.ts", "--assert-only"], {
      cwd: ROOT, encoding: "utf8", env: { ...process.env, CPL_SIM_CHILD: "1" },
    })
    wentRed = run.status !== 0
  } finally {
    writeFileSync(join(ROOT, c.file), before)
    if (c.also && alsoBefore !== null) writeFileSync(join(ROOT, c.also.file), alsoBefore)
    if (sha(c.file) !== beforeSha) {
      console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
      failures.push(`FAILED TO RESTORE ${c.file}`)
      return
    }
  }
  console.log(wentRed
    ? `  ✓ NEGATIVE CONTROL ${label} — went RED as required`
    : `  ✗ NEGATIVE CONTROL ${label} — STAYED GREEN with the defect present`)
  if (!wentRed) failures.push(`negative control stayed green: ${label}`)
}

// ─────────────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  if (!CHILD) console.log("CMA PROVIDER LANE — precedence, the closed set, and the AVM baseline\n")

  await behaviourLayer()
  constructLayer()
  wave70Layer()
  if (!CHILD) findingsLayer()

  if (!ASSERT_ONLY) {
    console.log("\nNEGATIVE CONTROLS")

    // 1. The headline: an AI web search admitted to the closed set.
    controlled("the AI gap-fill allowed to fill the CLOSED slot", {
      file: F.comps,
      find: `export const AI_GAP_FILL_SLOTS: readonly CompSlot[] = ["active", "pending"] as const`,
      replace: `export const AI_GAP_FILL_SLOTS: readonly CompSlot[] = ["active", "pending", "sold"] as const`,
    })

    // 2. The finder asked for closed comps — the request side of the same defect.
    controlled("the gap-fill request asking for closed comps", {
      file: F.comps,
      find: `const want: PerplexityCompSlotRequest = { closed: 0, active: wantActive, pending: wantPending }`,
      replace: `const want: PerplexityCompSlotRequest = { closed: 3, active: wantActive, pending: wantPending }`,
    })

    // 3. The AVM becomes the value conclusion — the failure this feature invites.
    controlled("the AVM baseline promoted into the value conclusion", {
      file: F.orch,
      find: `    estimatedValueMid: Math.round(mid),`,
      replace: `    estimatedValueMid: Math.round(sourced.provenance.avmBaseline.value ?? mid),`,
    })

    // 4. A missing baseline rendered as 0 instead of as missing.
    controlled("a missing AVM baseline defaulting to 0 instead of null", {
      file: F.comps,
      find: `    available: false,
    value: null,`,
      replace: `    available: false,
    value: 0 as any,`,
    })

    // 5. The eligibility gate bypassed — RentCast spent on a tenant who owns IDX.
    controlled("the RentCast pull issued without asking the eligibility gate", {
      file: F.comps,
      find: `  if (rentcastEligibility.eligible) {
    avmPull = (await (await import("@/lib/avm/provider-chain")).requestPropertyComparables({`,
      replace: `  if (true) {
    avmPull = (await (await import("@/lib/avm/provider-chain")).requestPropertyComparables({`,
      // wave 156 (156I r3): the comparables capability asks the SAME gate again — the defect is a pull with NEITHER asked.
      also: { file: "lib/avm/provider-chain.ts", find: "    if (!eligibility.eligible) return await empty(", replace: "    if (false) return await empty(" },
    })

    // 6. The CMA's spend filed under a lane that did not spend.
    controlled("the CMA comp pull losing its vendor-ledger lane", {
      file: F.comps,
      find: `      systemSource: req.systemSource ?? DEFAULT_COMP_SYSTEM_SOURCE,
      contactId: req.contactId ?? null,`,
      replace: `      contactId: req.contactId ?? null,`,
    })

    // 7. The contact attribution dropped — an accepted parameter with no reader,
    //    which is the defect class this wave was sent to find.
    controlled("the CMA's contact attribution dropped before the ledger", {
      file: F.comps,
      find: `      contactId: req.contactId ?? null,
    })`,
      replace: `    })`,
    })

    // 8. The baseline's label stripped — a bare number on a seller's screen.
    controlled("the baseline label emptied so nothing marks it as a non-conclusion", {
      file: F.comps,
      find: `export const PROVIDER_AVM_BASELINE_LABEL =`,
      replace: `export const PROVIDER_AVM_BASELINE_LABEL: string = ""; const _UNUSED_LABEL =`,
    })

    // 9. WAVE 92 (was wave 70's BatchData guard) — the widened supplement guard
    //    loses its "the first pull left it short" condition, so a second request
    //    is paid even when RentCast alone met the sold mix (P1f / P3d go red).
    controlled("the widened-supplement guard dropping its short-mix condition", {
      file: F.comps,
      find: `if (closedComps.length < REQUIRED_SOLD_COMPS && rentcastEligibility.eligible) {`,
      replace: `if (rentcastEligibility.eligible) {`,
    })

    // 10. WAVE 92 — the cache-hit branch reverts to paying for the widened request
    //     anyway, defeating the same-day cache (P5f goes red).
    controlled("the cache-hit branch paying for the widened request instead of skipping it", {
      file: F.comps,
      find: `      if (cached.hit && cached.payload) {
        wideRows = cached.payload.comps`,
      replace: `      if (cached.hit && cached.payload) {
        wideRows = (await getRentcastAvmAndComps({ brokerageId: req.brokerageId, address: fullAddress, limit: 25, maxRadiusMiles: 3 })).comps`,
    })

    // 11. WAVE 92 — the comp sourcing asks the gate as a sale-listings read again,
    //     so a tenant-IDX verdict suppresses the SOLD side once more (P1 goes red).
    controlled("the comp sourcing dropping its property-data read kind", {
      file: F.comps,
      find: `    readKind: "property_data",`,
      replace: ``,
    })
  }

  if (findings.length && !CHILD) {
    console.log(`\nFINDINGS (${findings.length}) — reported, not failed:`)
    for (const f of findings) console.log(`  ⚠ ${f}`)
  }

  console.log("")
  if (failures.length) {
    console.log(`FAILED (${failures.length} of ${pass + failures.length} assertions)`)
    for (const f of failures) console.log(`  · ${f}`)
    process.exit(1)
  }
  console.log(
    `PASSED (${pass} assertions) — a tenant's own IDX feed outranks RentCast on the active side while RentCast serves every tenant's sold side, ` +
    `no AI web search reaches the closed set the range is computed from, and the provider's AVM ` +
    `is a labelled baseline that never becomes the recommendation and never reads as zero when it is absent`,
  )
}

main().catch((e) => { console.error(e); process.exit(1) })
