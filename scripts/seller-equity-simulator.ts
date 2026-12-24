#!/usr/bin/env tsx
/**
 * scripts/seller-equity-simulator.ts   (npm run test:seller-equity)
 * ─────────────────────────────────────────────────────────────────────────────
 * SELLER EQUITY & NET-PROCEEDS — proves the seller-side analogue of the buyer affordability tool:
 * value − selling costs − mortgage payoff = what they actually keep. Honest (gross-only until the
 * balance is known, never a fabricated payoff) and warm (never a cold/scary number). Reuses the
 * canonical computeNetProceeds math, so it agrees with the interactive net sheet. Pure: no I/O.
 */
import {
  estimateSellerNetProceeds, clientEquityFraming,
} from "../lib/seller-equity/equity-estimate"

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean) => { if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; fails.push(n); console.log(`  ✗ ${n}`) } }

function main() {
  console.log("\n[Net proceeds — value − commission − payoff − taxes − HOA − other]")
  // $600k value, $300k balance, a 6% commission THE CALLER SUPPLIES ($36k), transfer taxes $3k and other closing costs $6k THE CALLER
  // SUPPLIES (a quote), no HOA. net = 600k − 36k − 300k − 3k − 6k = 255k.
  // WAVE 158 (158F): these two figures were the invented 0.5% / 1% defaults. They are now INPUTS, so the fixture passes them.
  const e = estimateSellerNetProceeds({ estimatedValue: 600_000, mortgageBalance: 300_000, commissionRate: 0.06, transferTaxes: 3_000, otherClosingCosts: 6_000 })
  check("selling costs = commission + taxes + other (45k)", e.sellingCosts === 45_000)
  check("gross equity = value − balance (300k)", e.grossEquity === 300_000)
  check("net proceeds = 255k (reuses canonical net math)", e.netProceeds === 255_000)
  check("supplied closing costs → closingCostsIncluded true", e.closingCostsIncluded === true)
  // WAVE 158 (158F): NO closing-cost figures supplied → none is invented (was 0.5% + 1% = 9k on 600k), and the estimate says so.
  const noCosts = estimateSellerNetProceeds({ estimatedValue: 600_000, mortgageBalance: 300_000, commissionRate: 0.06 })
  check("no closing costs supplied → taxes/other NOT priced (0), closingCostsIncluded false, net 264k", noCosts.breakdown.taxes === 0 && noCosts.breakdown.other === 0 && noCosts.closingCostsIncluded === false && noCosts.netProceeds === 264_000)
  check("partial estimate → the framing line says BEFORE closing costs", /BEFORE[^.]*closing costs/.test(clientEquityFraming(noCosts).line))
  check("positive control: a complete estimate does not say BEFORE", !/BEFORE/.test(clientEquityFraming(e).line))
  check("mortgageKnown = true", e.mortgageKnown === true)
  // WAVE 157 (157R.1, ruling D02): there is no default commission rate — none supplied → NOT priced, and the estimate says so.
  const noRate = estimateSellerNetProceeds({ estimatedValue: 600_000, mortgageBalance: 300_000 })
  // WAVE 158 (158F): 291k → 300k. The 9k of invented 0.5% / 1% closing costs is no longer deducted.
  check("no commission rate supplied → commission NOT priced (0), commissionIncluded false, net excludes it (300k)", noRate.breakdown.commission === 0 && noRate.commissionIncluded === false && noRate.netProceeds === 300_000 && e.commissionIncluded === true)

  console.log("\n[Honest — no fabricated payoff when the balance isn't on file]")
  const noBal = estimateSellerNetProceeds({ estimatedValue: 600_000, mortgageBalance: null, commissionRate: 0.06 })
  check("net proceeds is null until the seller adds their balance", noBal.netProceeds === null)
  check("gross equity is null too (we don't guess)", noBal.grossEquity === null)
  // WAVE 158 (158F): 45k → 36k. Only the supplied commission; no invented closing costs.
  check("still shows selling costs (the supplied commission)", noBal.sellingCosts === 36_000)
  check("mortgageKnown = false", noBal.mortgageKnown === false)

  console.log("\n[Tunable assumptions]")
  const lowComm = estimateSellerNetProceeds({ estimatedValue: 600_000, mortgageBalance: 300_000, commissionRate: 0.05 })
  check("lower commission → higher net", (lowComm.netProceeds ?? 0) > (e.netProceeds ?? 0))
  const withHoa = estimateSellerNetProceeds({ estimatedValue: 600_000, mortgageBalance: 300_000, commissionRate: 0.06, transferTaxes: 3_000, otherClosingCosts: 6_000, hoaDuesMonthly: 400 })
  check("HOA proration reduces net by ~400", (e.netProceeds ?? 0) - (withHoa.netProceeds ?? 0) === 400)

  console.log("\n[Warm, them-first framing — never a cold/scary number]")
  check("positive net → celebratory + routes to agent", (() => { const f = clientEquityFraming(e); return f.tone === "good" && /agent/i.test(f.line) })())
  check("unknown balance → invites adding it (neutral, not alarming)", (() => { const f = clientEquityFraming(noBal); return f.tone === "neutral" && /mortgage/i.test(f.label) })())
  const underwater = estimateSellerNetProceeds({ estimatedValue: 300_000, mortgageBalance: 320_000 })
  check("negative net → 'map your options', never scary/red", (() => { const f = clientEquityFraming(underwater); return f.tone === "neutral" && /options|strategy|where you want/i.test(f.line) })())

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(` RESULT: ${pass} passed, ${fail} failed`)
  if (fail > 0) { console.log(" ❌ SELLER_EQUITY_FAIL"); process.exit(1) }
  console.log(" ✅ SELLER_EQUITY_PASS — sellers see what they'd actually keep; honest + warm; reuses the canonical net math")
}

main()
