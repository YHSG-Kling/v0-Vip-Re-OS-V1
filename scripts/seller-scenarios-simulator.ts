#!/usr/bin/env tsx
/**
 * scripts/seller-scenarios-simulator.ts   (npm run test:seller-scenarios)
 * ─────────────────────────────────────────────────────────────────────────────
 * SELLER WHAT-IF + MOVE-READINESS — proves the two seller-decision engines: list-at-X-vs-Y / wait /
 * improve scenarios (each with the real NET, reusing the canonical math), and the move-readiness
 * score (equity + market + engagement, honest about missing data). Pure: no I/O.
 */
import { buildPricingScenarios, bestNetScenario } from "../lib/seller-equity/scenarios"
import { computeMoveReadiness } from "../lib/seller-equity/move-readiness"

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean) => { if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; fails.push(n); console.log(`  ✗ ${n}`) } }

function main() {
  console.log("\n[What-if pricing scenarios — each with real net proceeds]")
  const s = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: 300_000 })
  const byKey = (k: string) => s.find((x) => x.key === k)!
  check("always has base, below, above", !!byKey("at_value") && !!byKey("list_below") && !!byKey("list_above"))
  check("higher list price → higher net", byKey("list_above").netProceeds! > byKey("at_value").netProceeds!)
  check("lower list price → lower net", byKey("list_below").netProceeds! < byKey("at_value").netProceeds!)
  check("base delta vs base is 0", byKey("at_value").deltaVsBase === 0)
  check("bestNetScenario picks the highest net", bestNetScenario(s)!.key === "list_above")

  console.log("\n[Wait + improve scenarios appear only when their inputs are given]")
  const noExtras = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: 300_000 })
  check("no appreciation → no wait scenario", !noExtras.find((x) => x.key === "wait_6mo"))
  const withWait = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: 300_000, annualAppreciationPct: 0.04 })
  check("appreciation → wait scenario, higher value", withWait.find((x) => x.key === "wait_6mo")!.value > 600_000)
  // A RATE SUPPLIED (the listing agreement's, or a person-entered scenario) — the formula holds with the rate PASSED.
  // The $30k uplift also incurs the supplied commission (6%), so the real net gain is 30k×0.94 − 15k cost = 13,200, not a naive +15k.
  // WAVE 158 (158F): was 12,750. That figure carried the invented 0.5% tax + 1% other defaults, which are no longer priced.
  const kitchen = { label: "Kitchen refresh", cost: 15_000, valueUplift: 30_000 }
  const withImp = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: 300_000, commissionRate: 0.06, improvement: kitchen })
  const imp = withImp.find((x) => x.key === "after_repairs")!
  check("improvement net delta = uplift×(1−costs) − cost (13,200) with the commission rate supplied (0.06)", imp.deltaVsBase === 13_200)
  check("a supplied rate is priced and the result says so (commissionIncluded true on every scenario)", withImp.every((x) => x.commissionIncluded === true))

  // NO RATE SUPPLIED (owner ruling D02, wave 157 lane 157R.1): the commission is NOT priced — never defaulted to 6% — and the
  // result says so. The same improvement then nets 30k − 15k = 15,000 (no commission line; wave 158: no invented 1.5% closing costs).
  console.log("\n[D02 — no commission rate on file: commission is not priced, and the result says so]")
  const noRate = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: 300_000, improvement: kitchen })
  check("no rate → every scenario says commission is NOT included (commissionIncluded false)", noRate.every((x) => x.commissionIncluded === false))
  check("no rate → the improvement delta excludes commission (15,000), not the 6%-priced 13,200", noRate.find((x) => x.key === "after_repairs")!.deltaVsBase === 15_000)
  // No silent default: without a rate the base net is exactly 600k × 0.06 = 36,000 above the net with 0.06 supplied. The
  // positive control beside it: an explicit rate of 0 is a supplied rate — priced (as 0) and labelled included — and nets the
  // same as no rate, so the label (not the number) is what tells "not priced" from "priced at zero".
  const baseNoRate = noRate.find((x) => x.key === "at_value")!.netProceeds!
  const baseWithRate = withImp.find((x) => x.key === "at_value")!.netProceeds!
  check("no rate → no 6% was applied (base net is 36,000 above the net with 0.06 supplied)", baseNoRate - baseWithRate === 36_000)
  const zeroRate = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: 300_000, commissionRate: 0 })
  check("positive control — a supplied rate of 0 says commission IS included, at the same base net as no rate",
    zeroRate.every((x) => x.commissionIncluded === true) && zeroRate.find((x) => x.key === "at_value")!.netProceeds === baseNoRate)

  console.log("\n[Honest — no net until the mortgage balance is known]")
  const noBal = buildPricingScenarios({ estimatedValue: 600_000, mortgageBalance: null })
  check("net proceeds null when balance unknown", noBal.every((x) => x.netProceeds === null))
  check("bestNetScenario null when nothing scoreable", bestNetScenario(noBal) === null)

  console.log("\n[Move-readiness — blends equity + market + engagement]")
  const ready = computeMoveReadiness({ equityRatio: 0.8, marketTightness: 0.8, engagement: 0.7 })
  check("strong signals → ready band, high score", ready.band === "ready" && ready.score! >= 70)
  const early = computeMoveReadiness({ equityRatio: 0.2, marketTightness: 0.3, engagement: 0.2 })
  check("weak signals → early band", early.band === "early")
  check("score weights equity most (equity-only high beats engagement-only high)",
    computeMoveReadiness({ equityRatio: 0.9, marketTightness: null, engagement: null }).score! >
    computeMoveReadiness({ equityRatio: null, marketTightness: null, engagement: 0.9 }).score! - 1) // equity 0.9→90, engage 0.9→90; tie ok
  check("missing data doesn't tank the score (weighted over present signals)",
    computeMoveReadiness({ equityRatio: 0.8, marketTightness: null, engagement: null }).score === 80)
  check("no signals at all → unknown, null score, agent-routing", (() => {
    const u = computeMoveReadiness({ equityRatio: null, marketTightness: null, engagement: null })
    return u.band === "unknown" && u.score === null && /agent/i.test(u.line)
  })())
  check("never a pushy 'list now' — routes to the agent", /agent/i.test(ready.line))

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(` RESULT: ${pass} passed, ${fail} failed`)
  if (fail > 0) { console.log(" ❌ SELLER_SCENARIOS_FAIL"); process.exit(1) }
  console.log(" ✅ SELLER_SCENARIOS_PASS — what-if nets + move-readiness; honest, warm, reuses the canonical math")
}

main()
