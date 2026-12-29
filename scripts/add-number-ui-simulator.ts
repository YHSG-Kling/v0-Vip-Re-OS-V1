// scripts/add-number-ui-simulator.ts   (npm run test:add-number-ui)
// ─────────────────────────────────────────────────────────────────────────────
// ADD-A-NUMBER SURFACE — proves the AI-call settings can CREATE a new phone
// number (the named gap: "no way to create a new #"). The provisioning backend
// (the plan-allowance-gated provisionNumber core) already existed; this wires the
// tenant-facing search → purchase UI to it, broker-gated, with the bundle-vs-
// overage allowance shown before the buy and an HONEST not-configured path (no
// faked candidates, no faked purchase).

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

console.log("\n── tenant actions: allowance status → search → purchase ──")
{
  const a = src("app/actions/phone-provisioning.ts")
  check("all three actions exist",
    a.includes("export async function getPhoneAllowanceStatusAction") &&
    a.includes("export async function searchBrokerageNumbersAction") &&
    a.includes("export async function purchaseBrokerageNumberAction"))
  check("search + purchase are broker/admin gated",
    (a.match(/isBrokerRole\(ctx\.userType\)/g) ?? []).length >= 2)
  // RESTATED TO THE RULE (wave 155, lane 155R27; CLAUDE.md §2): the status card resolves the SAME plan verdict READ ONLY —
  // readTenantNumberProvisioning, the verdict without the platform incident (a refused purchase raises it). Read on
  // comment-blanked source: the name in a comment is not a call (this check used to pass on any mention).
  const aCode = blankComments(a)
  const statusBody = aCode.slice(aCode.indexOf("export async function getPhoneAllowanceStatusAction"), aCode.indexOf("export async function getTenantPhoneMeterAction"))
  check("allowance status resolves through the plan verdict, READ ONLY (readTenantNumberProvisioning — never the incident-raising evaluateTenantNumberProvisioning)",
    /\breadTenantNumberProvisioning\s*\(/.test(statusBody) && !/\bevaluateTenantNumberProvisioning\s*\(/.test(statusBody))
  check("purchase runs the ONE provisioning core with the plan allowance ENFORCED",
    a.includes("enforceTenantAllowance: true") && a.includes("provisionNumber("))
  check("purchase reports the billing disposition (included vs metered overage)",
    a.includes("billing: result.billing") && a.includes("monthlyOverageCents"))
  check("an agent-scoped buy verifies the agent belongs to the caller's brokerage",
    a.includes("Agent belongs to a different brokerage"))
  check("search is honest about a not-configured carrier (never fakes candidates)",
    a.includes("notConfigured"))
}

console.log("\n── the AI-call settings UI exposes Add-a-Number ──")
{
  const ui = src("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  // Pin updated (wave 159 round QZ, lane SD): the search is no longer a separate "Add a Number" card — it is the Pick path of
  // the one step-1 card (pick-or-port-card.tsx pickPanel). Same rule: the page renders the number search.
  check("renders the number search (the Pick path of the one step-1 card)",
    ui.includes("pickPanel={numberSearch}") && ui.includes('id="pick-a-number"') && ui.includes("Find local numbers"))
  check("wires search + purchase + allowance refresh",
    ui.includes("searchBrokerageNumbersAction") &&
    ui.includes("purchaseBrokerageNumberAction") &&
    ui.includes("getPhoneAllowanceStatusAction"))
  check("shows the plan allowance (included vs overage) before buying",
    ui.includes("included in use") && ui.includes("Next number"))
  check("blocks the search UI at the hard cap with the plan reason",
    ui.includes("!allowance.canAddNumber") && ui.includes("capReason"))
  // Wave 152 (lane 152A, owner: tenant-friendly copy, "brokerage" only when the tenant IS one): the wording moved from
  // "Telephony isn't connected for your brokerage" to "Phone service isn't connected for your account" — assert the RULE (an
  // honest not-connected message on the page, never the brokerage-payer phrasing), not the old sentence.
  check("surfaces the honest not-connected carrier message",
    /\bisn't connected\b/.test(ui) && !/isn't connected for your brokerage/.test(ui))

  const page = src("app/dashboard/admin/phone-settings/page.tsx")
  check("the page loads allowance status and passes it to the client",
    page.includes("getPhoneAllowanceStatusAction") && page.includes("allowanceStatus={allowanceStatus}"))
}

console.log(`\n RESULT: ${passed} passed, ${failed} failed`)
if (failed > 0) { console.log(" ❌ ADD_NUMBER_UI_FAIL"); process.exit(1) }
console.log(" ✅ ADD_NUMBER_UI_PASS — brokers can create a number from AI-call settings, plan-allowance-gated")
