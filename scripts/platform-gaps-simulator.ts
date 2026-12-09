#!/usr/bin/env tsx
/**
 * scripts/platform-gaps-simulator.ts — the last control-plane gaps: revenue
 * TREND (pure MRR/churn rollup over paid invoices), ToS acceptance (required
 * checkbox, versioned durable record, idempotent), and the reel's optional
 * platform-screenshot Ken Burns layer (image-backed engagement, honest fallback).
 */
import { rollupRevenueAnalytics } from "../lib/platform/revenue-analytics"
import { composeProductVideoSpec } from "../lib/platform/product-content"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
let passed = 0, failed = 0
const failures: string[] = []
function check(n: string, c: boolean, d?: string) { if (c) { passed++; console.log(`  ✓ ${n}`) } else { failed++; failures.push(n + (d ? ` — ${d}` : "")); console.log(`  ✗ ${n}${d ? ` — ${d}` : ""}`) } }
function report() { console.log(`\n RESULT: ${passed} passed, ${failed} failed`); if (failed) { failures.forEach(f => console.log(`   - ${f}`)); process.exit(1) } console.log(" ✅ PLATFORM_GAPS_PASS") }
async function main() {
  const now = new Date("2026-07-15T00:00:00Z")
  const inv = [
    { amount_cents: 10000, status: "paid", paid_at: "2026-07-02T00:00:00Z", invoice_date: "2026-07-02" },
    { amount_cents: 5000, status: "paid", paid_at: "2026-06-10T00:00:00Z", invoice_date: "2026-06-10" },
    { amount_cents: 9999, status: "open", paid_at: null, invoice_date: "2026-07-03" },
  ]
  const subs = [{ status: "active", cancelled_at: null }, { status: "trialing", cancelled_at: null }, { status: "cancelled", cancelled_at: "2026-06-01T00:00:00Z" }]
  const r = rollupRevenueAnalytics(inv, subs, 6, now)
  check("MRR = collected money this month (open invoices EXCLUDED)", r.currentMrrCents === 10000)
  check("MoM growth = (100-50)/50 = 100%", Math.round(r.momGrowth * 100) === 100)
  check("6 months bucketed, oldest→newest", r.months.length === 6 && r.months[5].month === "2026-07" && r.months[4].paidCents === 5000)
  check("churn = 1 cancelled / (1 active + 1 cancelled) = 50%; counts right", Math.round(r.churnRate * 100) === 50 && r.activeCount === 1 && r.trialingCount === 1)
  check("empty inputs → zeroed, no divide-by-zero", (() => { const e = rollupRevenueAnalytics([], [], 3, now); return e.currentMrrCents === 0 && e.churnRate === 0 && e.months.length === 3 })())

  const subsPage = readFileSync(join(process.cwd(), "app/dashboard/superadmin/subscriptions/page.tsx"), "utf8")
  check("revenue trend rendered on the subscriptions page", /loadRevenueAnalytics/.test(subsPage) && /Revenue trend/.test(subsPage))
  const signup = readFileSync(join(process.cwd(), "app/get-started/trial-funnel-form.tsx"), "utf8")
  check("signup REQUIRES ToS checkbox + records acceptance of the CURRENT version before provisioning",
    /tosAccepted/.test(signup) && /recordTosAcceptanceAction/.test(signup) && /getCurrentTosVersionAction/.test(signup) && /disabled=\{isPending \|\| !tosAccepted\}/.test(signup))
  const tosAct = readFileSync(join(process.cwd(), "app/actions/public/tos-acceptance.ts"), "utf8")
  // WAVE 159 ROUND Y (lane Y9, DG-04): the rule was "idempotent per (email, version)" — an upsert on that pair, which let the
  // signed-in banner OVERWRITE a person's earlier receipt. The rule now is APPEND-ONLY: the acceptance file inserts and never
  // upserts (read from comment-stripped source, so a tombstone naming the old upsert does not count). The behaviour — a repeat keeps
  // the earlier receipt unchanged, v1 and v2 are two receipts — is driven in scripts/wave159-y9-guard.ts N18.
  const tosCode = stripComments(tosAct)
  check("acceptance is append-only (inserts, never upserts) + captures IP/UA",
    !/\.upsert\(/.test(tosCode) && /from\("platform_tos_acceptances"\)\.insert\(/.test(tosCode) && /x-forwarded-for/.test(tosCode))
  check("POSITIVE CONTROL: the append-only rule rejects the old upsert shape",
    /\.upsert\(/.test(`svc.from("platform_tos_acceptances").upsert(row, { onConflict: "email,tos_version" })`))
  const reel = readFileSync(join(process.cwd(), "remotion/ProductPromoReel.tsx"), "utf8")
  check("reel: optional Ken Burns platform-screenshot slideshow with honest grid fallback",
    /imageUrls\?/.test(reel) && /KenBurnsShot/.test(reel) && /\(imageUrls \?\? \[\]\)\.length > 0/.test(reel))
  const spec = composeProductVideoSpec("ai_team", "vertical", undefined, null, ["https://cdn.example.com/shot1.png"])
  check("video spec threads imageUrls into the composition props", (spec.inputProps as any).imageUrls?.length === 1)

  // TOMBSTONE (wave 159 round Y, lane Y9 — DG-04): a live probe here upserted two "vTEST" receipts on (email, tos_version) into the
  // legal acceptance store, asserted ONE row (idempotent) and deleted it. All three steps contradict the rule now in force: a repeat
  // is its own receipt, the conflict target is dropped by owner SQL packet m1408, and once m1408 is applied a receipt can never be
  // deleted (its trigger refuses DELETE) — so the probe would leave legal evidence it could not clean up. Its survivors: the
  // append-only behaviour driven in scripts/wave159-y9-guard.ts N18 (in memory, the live unique index modelled), and m1408's own
  // AFTER readback (two receipts of one version insert; UPDATE and DELETE are refused), run by the owner inside a ROLLBACK.
  report()
}
main().catch((e) => { console.error(e); process.exit(1) })
