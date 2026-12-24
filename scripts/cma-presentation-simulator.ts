#!/usr/bin/env tsx
/**
 * scripts/cma-presentation-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure-core simulator for the CMA & Listing Presentation engine
 * (app/actions/cma-presentation). The only genuinely PURE, side-effect-free
 * logic in that engine is the per-scenario net-sheet arithmetic. It was
 * extracted to lib/cma/net-sheet-math.ts (computeNetSheetScenario); wave 156
 * (lane 156H, round 4) retired that onto lib/calculators/engine.ts sellerNetScenario;
 * wave 158 (lane 158F follow-up) moved the action's `calculateScenario` onto THE ONE
 * producer of a seller net figure — lib/offers/net-sheet-calc.ts buildSellerNetOptions —
 * with its price points from sellerNetPricePoints. This harness drives exactly that.
 *
 * Everything else in the engine is DB/AI I/O and is NOT unit-simulatable without
 * mocks — so this harness asserts ONLY the pure math, with real assertions, no mocks,
 * no DB. A figure nobody entered is NOT PROVIDED (never $0) and every total says it is
 * BEFORE it.
 *
 * Run:  npx tsx scripts/cma-presentation-simulator.ts
 */

import { buildSellerNetOptions, resolveSellerCommissionTerm, sellerNetPricePoints, type SettlementKnownInput, type SellerNetLineKey, type SellerCommissionTerm } from "../lib/offers/net-sheet-calc"
// WAVE 158 (integration): the engine adapter sellerNetScenario is retired (no product caller after 158F); the two checks that went
// through it now drive the engine's own front door, runCalculator("seller_net_sheet") — the calculateSellerNet path.
import { runCalculator } from "../lib/calculators/engine"

let passed = 0
let failed = 0

function assert(cond: boolean, label: string) {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.error(`  ✗ ${label}`)
  }
}

const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 0.01
type Known = Partial<Record<Exclude<SellerNetLineKey, "commission">, number>>
const agent = (pct: number | null): SellerCommissionTerm => resolveSellerCommissionTerm({ enteredPct: pct, enteredBy: "the agent" })
/** Everything a complete sheet needs beyond what each scenario names: no transfer tax, no taxes / HOA / credits owed. */
const NONE: Known = { transferTax: 0, propertyTaxes: 0, hoa: 0, sellerCredits: 0 }
function sheet(price: number, commission: SellerCommissionTerm, k: Known) {
  const known: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>> = {}
  for (const [key, amount] of Object.entries(k)) known[key as Exclude<SellerNetLineKey, "commission">] = { amount: amount as number, source: { kind: "user_entered", name: `${key} the agent entered` } }
  const r = buildSellerNetOptions({ prices: [{ pricePoint: "target", price, source: "the price the agent entered" }], state: null, commission, known })
  return { ...r.options[0], refusals: r.refusals }
}
const amt = (o: ReturnType<typeof sheet>, k: SellerNetLineKey) => { const f = o.lines.find((l) => l.key === k)?.figure; return f && f.status === "provided" ? f.amount : null }

console.log("CMA Presentation — net-sheet scenarios through the ONE producer\n")

console.log("Scenario 1: $500k, 3% listing example, 3% buyer-broker, $10,000 closing quote, $200k payoff")
{
  const s = sheet(500_000, agent(3), { ...NONE, buyerBrokerComp: 15_000, closingCosts: 10_000, mortgagePayoff: 200_000 })
  assert(near(amt(s, "commission"), 15_000), "listing commission = 3% = $15,000")
  assert(near(amt(s, "buyerBrokerComp"), 15_000), "buyer-broker compensation = 3% = $15,000")
  assert(near(amt(s, "closingCosts"), 10_000), "closing costs = the $10,000 quote")
  assert(near(s.providedDeductions, 240_000), "total costs = $240,000")
  assert(near(s.proceedsBeforeMissing, 260_000), "proceeds = $260,000")
  assert(!s.partial && s.missing.length === 0 && /every line provided/.test(s.proceedsLabel), "nothing missing — the label says every line is provided")
}

console.log("\nScenario 2: MISSING title / settlement quote → not provided, the total is BEFORE it")
{
  const s = sheet(400_000, agent(2.5), { ...NONE, mortgagePayoff: 0 })
  assert(s.lines.some((l) => l.key === "settlementFee" && l.figure.status === "not_provided" && !("amount" in l.figure)), "no closing figure → the settlement line is not provided and carries NO amount (no percent of price is assumed)")
  assert(/BEFORE .*settlement/.test(s.proceedsLabel) && s.partial, `the total is labelled BEFORE it (${s.proceedsLabel})`)
}

console.log("\nScenario 3: ZERO commission and $0 closing are honored, not treated as missing")
{
  const s = sheet(300_000, agent(0), { ...NONE, closingCosts: 0, mortgagePayoff: 0 })
  assert(near(amt(s, "commission"), 0) && near(amt(s, "closingCosts"), 0), "0% commission and $0 closing honored")
  assert(near(s.proceedsBeforeMissing, 300_000) && !s.partial, "proceeds = full sale price, complete")
}

console.log("\nScenario 4: MISSING commission → not provided (no house rate)")
{
  const s = sheet(300_000, resolveSellerCommissionTerm({}), { ...NONE, closingCosts: 3_000, mortgagePayoff: 0 })
  assert(s.missing.includes("commission") && amt(s, "commission") === null && /BEFORE commission/.test(s.proceedsLabel), `the listing commission is not provided and the total is before it (${s.proceedsLabel})`)
}

console.log("\nScenario 5: every cost line is summed; a PRORATION CREDIT adds to the proceeds")
{
  const s = sheet(600_000, agent(3), { transferTax: 0, buyerBrokerComp: 18_000, closingCosts: 1_000, mortgagePayoff: 100_000, propertyTaxes: 2_000, hoa: 500, repairCredits: 3_000, sellerCredits: 4_000, transactionFee: 395, creditsToSeller: 1_200 })
  const expectedTotal = 18_000 + 18_000 + 1_000 + 100_000 + 2_000 + 500 + 3_000 + 4_000 + 395
  assert(near(s.providedDeductions, expectedTotal), `total costs = $${expectedTotal.toLocaleString()}`)
  assert(near(s.providedCredits, 1_200) && s.lines.some((l) => l.key === "creditsToSeller" && l.credit === true), "the proration credit is its own credit line")
  assert(near(s.proceedsBeforeMissing, 600_000 - expectedTotal + 1_200), "proceeds = sale − costs + credits")
}

console.log("\nScenario 6: price points — the CMA range where it exists, else LABELLED illustrations of the typed price; fixed dollars stay fixed")
{
  const typed = sellerNetPricePoints({ typedPrice: 500_000 })
  const lo = typed[0], hi = typed[2]
  assert(lo.price === 475_000 && hi.price === 525_000 && /^Illustration: 5% below/.test(lo.label) && /^Illustration: 5% above/.test(hi.label), "typed only: 475,000 / 525,000, each labelled an illustration of the typed price")
  const cma = sellerNetPricePoints({ cma: { low: 480_000, mid: 505_000, high: 530_000 }, typedPrice: 500_000 })
  assert(cma.map((p) => p.price).join(",") === "480000,505000,530000" && cma.every((p) => p.basis === "cma_range"), "with a CMA range: its own low / mid / high (no multiplier)")
  const c = sheet(lo.price, agent(3), { ...NONE, buyerBrokerComp: Math.round(lo.price * 3) / 100, closingCosts: 10_000, mortgagePayoff: 0 })
  const o = sheet(hi.price, agent(3), { ...NONE, buyerBrokerComp: Math.round(hi.price * 3) / 100, closingCosts: 10_000, mortgagePayoff: 0 })
  assert(near(c.proceedsBeforeMissing, 475_000 - 28_500 - 10_000), "illustration-low proceeds = 436,500")
  assert(near(o.proceedsBeforeMissing, 525_000 - 31_500 - 10_000), "illustration-high proceeds = 483,500")
}

console.log("\nScenario 7: the SIGNED agreement prices the commission; a buyer-broker figure on top of a signed TOTAL is not added twice")
{
  const flat = resolveSellerCommissionTerm({ signed: { ratePct: null, flatAmount: 4_995, label: "Flat fee per listing agreement" } })
  const s = sheet(500_000, flat, { ...NONE, closingCosts: 5_000, mortgagePayoff: 0 })
  assert(near(amt(s, "commission"), 4_995) && near(s.proceedsBeforeMissing, 500_000 - 4_995 - 5_000), "flat signed fee charged as-is")
  const total = resolveSellerCommissionTerm({ signed: { ratePct: 5, flatAmount: null, label: "Total rate per listing agreement", includesBuyerBroker: true } })
  const t = sheet(500_000, total, { ...NONE, buyerBrokerComp: 12_500, closingCosts: 5_000, mortgagePayoff: 0 })
  assert(near(t.providedDeductions, 25_000 + 5_000) && amt(t, "buyerBrokerComp") === null && t.refusals.some((r) => /already includes the buyer-broker share/.test(r)), "signed TOTAL 5% + a typed $12,500 buyer-broker figure → $25,000 once, the typed figure refused and said")
  const pub = runCalculator("seller_net_sheet", { salePrice: 500_000, titleEscrowFees: 5_000, mortgagePayoff: 0, includeTransferTax: "no" }, { audience: "public", agreedCommission: { listingRatePct: null, flatAmount: 4_995, label: "x" } })
  assert(pub.ok === false && pub.refused.some((r) => r.key === "agreedCommission"), "internal commission terms never enter a public estimate (the engine front door refuses; no net)")
}

console.log("\nScenario 8: a payoff nobody provided is NOT zero")
{
  const s = sheet(500_000, agent(3), { ...NONE, closingCosts: 5_000 })
  assert(s.lines.some((l) => l.key === "mortgagePayoff" && l.figure.status === "not_provided") && /BEFORE mortgage payoff/.test(s.proceedsLabel), `blank payoff → not provided, total BEFORE mortgage payoff (${s.proceedsLabel})`)
  const e = runCalculator("seller_net_sheet", { salePrice: 500_000, listingCommissionPct: 3, titleEscrowFees: 5_000, includeTransferTax: "no" }, { audience: "internal" })
  assert(e.ok === true && !e.lines.some((l) => l.key === "mortgagePayoff") && String(e.outputs.notProvided ?? "").split(", ").includes("mortgage payoff") && /BEFORE mortgage payoff/.test(e.headline.label), "the engine front door carries it the same way (no payoff line, no `?? 0`, total BEFORE mortgage payoff)")
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
