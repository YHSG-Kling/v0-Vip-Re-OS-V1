#!/usr/bin/env tsx
/**
 * scripts/wave160-b0-guard.ts — wave 160, Batch 0 ("truth before features", the owner's 2026-12-28 Professional Outcome
 * directive §4/§7): four places where the product reported an outcome it did not produce, and the methodology files the
 * directive installs.
 *
 *   A  home value — the no-comps fallback is ONE flat $200/sqft; every sentence a homeowner reads (result card badge, portal
 *      card, report email, stored narrative) says "flat … not a rate from sales in your area", never "regional average"
 *   B  X (Twitter) — a post whose photos or video cannot be attached is not a success and no text-only tweet goes out (it
 *      went out as text alone and returned success); a text-only post is unchanged (control)
 *   C  Google Ads — budget, campaign, ad group and ad go in ONE atomic mutate linked by temporary resource names, and ok needs
 *      all three results back; a missing ad group/ad, a display build, or a provider refusal is not ok (it sent budget +
 *      campaign only and returned ok)
 *   D  CDA email — the body never names a document it does not carry; since lane F4 it links the CDA itself (it said the
 *      approved CDA "is ready for the closing")
 *   E  methodology — CLAUDE.md §9, the skill, a builder role and a read-only reviewer role exist and point at each other
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave160-b0-guard.ts
 * Red at base:  W160B0_ROOT=<the wave-159 certified tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave160-b0-guard.ts
 * Harness: node module hooks; the connector gateway, the Meta client, the action ledger and the connector registry are stubbed
 * (nothing leaves the process — no network, no database). Evidence label: SIMULATED.
 *
 * BLIND SPOTS (published beside the numbers): no provider was called — Google's acceptance of the four-operation mutate and X's
 * refusal semantics are from their published API references, not a sandbox run (no credentials in this environment); the
 * home-value narrative inside app/actions/home-value.ts and the CDA sentence are read from stripped source, not by driving
 * submitHomeValueRequest or sendCdaToTitle; the result card's badge is read from source, not rendered.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W160B0_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams: the gateway records every call and answers from a scripted reply; nothing else leaves the process ─────────────────
type Call = { connector: string; path: string; body: any }
const G = globalThis as any
G.__B0 = { calls: [] as Call[], reply: { ok: true, data: {} } as any }
const S = "globalThis.__B0"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(a){ ${S}.calls.push({ connector: a.connector, path: a.path, body: a.body }); return typeof ${S}.reply === "function" ? ${S}.reply(a) : ${S}.reply }; export async function loadProviderHealth(){ return null }`,
  "@/lib/agentic-os/connector-registry": `export const VENDOR_CONTRACTS = { google_ads: { baseUrl: "https://googleads.googleapis.com/v20" } }`,
  "@/lib/providers/meta/client": "export async function graphPost(){ return { ok: false, error: 'guard stub' } }",
  "@/lib/kernel/action-ledger": "export async function withActionLedger(_a, fn){ return fn() }; export function isTimeoutLike(){ return false }",
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.startsWith("@/")) { for (const ext of ["", ".ts", ".tsx", "/index.ts"]) { const p = join(ROOT, spec.slice(2) + ext); if (ext !== "" || /\.[tj]sx?$/.test(p)) { if (existsSync(p)) return next(pathToFileURL(p).href, ctx) } } }
    return next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }

/** The defect's own words — a positive control proves the finder still sees them. */
const saysRegionalAverage = (s: string) => /regional average/i.test(s)
const saysFlatRate = (s: string) => /flat \$200 per square foot/.test(s) && /(not a rate from sales in your area|does not come from sales in your area)/.test(s)

async function main() {
  console.log(`wave160-b0-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  section("A  home value: the no-comps range says it is one flat rate, not a regional one")
  check("[control] the finder sees the defect's words in a specimen", saysRegionalAverage("so this range uses a regional average price per square foot") && !saysRegionalAverage("a flat $200 per square foot"))
  const HV = "app/actions/home-value.ts", CARD = "app/components/portal/HomeValueReportCard.tsx", BADGE = "app/components/home-value/ValuationResultCard.tsx", MAIL = "lib/home-value/report-email.ts"
  for (const f of [HV, CARD, BADGE, MAIL]) {
    const src = code(f)
    check(`${f}: readable, and no string a homeowner reads calls the fallback a "regional average"`, src.length > 0 && !saysRegionalAverage(src), src.length ? (src.match(/[^"`]*regional average[^"`]*/i) ?? [""])[0] : "absent")
  }
  const hv = code(HV)
  // STRICTER ASSERTION (wave 160 F6 review, integrator ruling: never show a flat-rate figure; no provider answer → no number).
  // These two checks read the flat-rate constants, which are deleted. The control: the finder still sees the old arithmetic.
  const flatArithmetic = (s: string) => /squareFeet\s*\*\s*(200|pricePerSqft|FLAT_STARTING_RATE_PER_SQFT)/.test(s)
  check("[control] the finder sees the old flat-rate arithmetic in a specimen", flatArithmetic("const mid = propertyData.squareFeet * pricePerSqft"))
  check("home-value.ts: no square-feet times a flat rate; the fallback is the valuation chain", !flatArithmetic(hv) && !/FLAT_STARTING_RATE_PER_SQFT|FLAT_RATE_NARRATIVE/.test(hv) && /requestPropertyValuation\(/.test(hv))
  check("HomeValueReportCard: the portal sentence names the flat rate", saysFlatRate(code(CARD)))
  check("ValuationResultCard: the badge reads \"Flat-rate starting point\" (it read \"Regional Average\")", /"Flat-rate starting point"/.test(code(BADGE)) && !/"Regional Average"/.test(code(BADGE)))
  const mail = await load(MAIL)
  if (mail.__err || typeof mail.composeHomeValueReportEmail !== "function") check("report-email loads", false, mail.__err ?? "no composeHomeValueReportEmail")
  else {
    // FIXTURE: listingAppointmentUrl is a required input of composeHomeValueReportEmail; without it the composer threw before section D could run.
    const base = { firstName: "Dana", propertyAddress: "12 Harbor Lane", estimatedValueLow: 360000, estimatedValueMid: 400000, estimatedValueHigh: 440000, confidenceScore: 35, marketTrend: "stable", aiNarrative: null, reportUrl: "https://example.test/r/1", agentName: "Sam Ortiz", listingAppointmentUrl: "https://example.test/book" }
    const flat = mail.composeHomeValueReportEmail({ ...base, methodology: "sqft_regional_average", compsCount: 0 })
    const flatText = `${flat?.html ?? ""}\n${flat?.text ?? ""}`
    check("the report EMAIL for a no-comps range says flat $200, not from sales in the area — and never \"regional average\"", saysFlatRate(flatText.replace(/<[^>]+>/g, "")) && !saysRegionalAverage(flatText))
    const cma = mail.composeHomeValueReportEmail({ ...base, methodology: "ai_cma", compsCount: 4, confidenceScore: 78 })
    const cmaText = `${cma?.html ?? ""}\n${cma?.text ?? ""}`
    check("[control] a comparable-sales range keeps its own sentence and never borrows the flat-rate one", /comparable sales/i.test(cmaText) && !/flat \$200/.test(cmaText))
  }

  section("B  X (Twitter): media that cannot be attached is never dropped; text alone is unchanged")
  const pub = await load("lib/social/publisher.ts")
  if (pub.__err || typeof pub.publishToSocialPlatform !== "function") check("publisher loads", false, pub.__err ?? "no publishToSocialPlatform")
  else {
    // FIXTURE MOVED (wave 160, lane PUB brief item 1): X media upload is now connected, so a post with photos is no longer
    // refused outright. The rule this section holds is unchanged — when the media cannot be attached, nothing is sent as a
    // success and no text-only tweet goes out. scripts/wave160-pub-guard.ts §1 holds the attached-media journey.
    G.__B0.calls = []; G.__B0.reply = { ok: false, error: "403 forbidden" }
    const withMedia = await pub.publishToSocialPlatform("twitter", { content: "Just listed: 12 Harbor Lane", mediaUrls: ["https://cdn.example.test/front.jpg"], accessToken: "tok", accountId: "acct" })
    check("a post WITH photos whose media cannot be sent is not reported as published", withMedia?.success === false, withMedia)
    check("…and no tweet was created (no text-only substitute)", !G.__B0.calls.some((c: Call) => c.path === "2/tweets"), G.__B0.calls)
    check("…and the refusal says nothing was posted", /Nothing was posted/.test(String(withMedia?.error ?? "")), withMedia)
    G.__B0.reply = { ok: true, data: { data: { id: "1800000000000000001" } } }
    G.__B0.calls = []
    const textOnly = await pub.publishToSocialPlatform("twitter", { content: "Open house Saturday 1–3", accessToken: "tok", accountId: "acct" })
    check("[control] a text-only post still publishes once, with its X id", textOnly?.success === true && textOnly?.externalPostId === "1800000000000000001" && G.__B0.calls.length === 1 && G.__B0.calls[0].path === "2/tweets" && G.__B0.calls[0].body?.text === "Open house Saturday 1–3", { textOnly, calls: G.__B0.calls })
    G.__B0.calls = []; G.__B0.reply = { ok: false, error: "403 forbidden" }
    const refused = await pub.publishToSocialPlatform("twitter", { content: "Open house Saturday 1–3", accessToken: "tok", accountId: "acct" })
    check("[control] a provider refusal of a text post is still a failure, not a success", refused?.success === false && /403/.test(String(refused?.error ?? "")))
  }

  section("C  Google Ads: the campaign travels with its ad group and ad, atomically, or not at all")
  const payload = await load("lib/ads/connectors/ad-payload.ts")
  const google = await load("lib/ads/connectors/google.ts")
  if (payload.__err || google.__err || typeof payload.buildGoogleAdStructure !== "function" || !google.googleConnector) check("ad payload + Google connector load", false, payload.__err ?? google.__err)
  else {
    const input = (objective: string) => ({ platform: "google", objective, campaignName: "12 Harbor Lane — Buyers", dailyBudgetUsd: 25, creative: { headline: "Harbor Lane 3-bed", primaryText: "A bright 3-bed near the water.", description: "Tour it this weekend.", destinationUrl: "https://example.test/12-harbor" }, // FIXTURE MOVED (wave 160 ADS): a Google campaign is sent only with its approved keywords and a city or state.
      targeting: { locations: [{ city: "Destin", state: "FL" }], keywordGroups: [{ name: "Homes", keywords: [{ text: "homes for sale destin", match: "PHRASE" }] }] }, specialAdCategory: "HOUSING" })
    const cred = { accessToken: "tok", accountId: "123-456-7890", config: { developer_token: "dev" }, brokerageId: "b-1" }
    const all = { ok: true, data: { mutateOperationResponses: [
      { campaignBudgetResult: { resourceName: "customers/1234567890/campaignBudgets/111" } },
      { campaignResult: { resourceName: "customers/1234567890/campaigns/222" } },
      { adGroupResult: { resourceName: "customers/1234567890/adGroups/333" } },
      { adGroupAdResult: { resourceName: "customers/1234567890/adGroupAds/333~444" } },
      { adGroupCriterionResult: { resourceName: "customers/1234567890/adGroupCriteria/333~555" } },
      { campaignCriterionResult: { resourceName: "customers/1234567890/campaignCriteria/222~666" } },
    ], geoTargetConstantSuggestions: [{ geoTargetConstant: { resourceName: "geoTargetConstants/1", name: "Destin", canonicalName: "Destin,Florida,United States" } }] } }
    const mutates = () => G.__B0.calls.filter((c: Call) => !!c.body?.mutateOperations)
    G.__B0.calls = []; G.__B0.reply = all
    const ok = await google.googleConnector.publishCampaign({ structure: payload.buildGoogleAdStructure(input("leads")), cred })
    const ops: any[] = mutates()[0]?.body?.mutateOperations ?? []
    check("a search campaign publishes with its external campaign id when Google returns all four results", ok?.ok === true && ok?.externalCampaignId === "222", ok)
    // stricter assertion (wave 160 ADS): the location and the keywords travel in the SAME atomic mutate.
    check("…in ONE mutate: budget, campaign, location, ad group, ad, keyword", mutates().length === 1 && ops.length === 6 && !!ops[0]?.campaignBudgetOperation && !!ops[1]?.campaignOperation && !!ops[2]?.campaignCriterionOperation && !!ops[3]?.adGroupOperation && !!ops[4]?.adGroupAdOperation && !!ops[5]?.adGroupCriterionOperation, ops.map((o) => Object.keys(o)[0]))
    check("…linked by temporary resource names (budget -1 → campaign -2 → ad group -3 → ad)", ops[1]?.campaignOperation?.create?.campaignBudget === "customers/1234567890/campaignBudgets/-1" && ops[1]?.campaignOperation?.create?.resourceName === "customers/1234567890/campaigns/-2" && ops[3]?.adGroupOperation?.create?.campaign === "customers/1234567890/campaigns/-2" && ops[4]?.adGroupAdOperation?.create?.adGroup === "customers/1234567890/adGroups/-3")
    check("…and the ad is created PAUSED, carrying the responsive search ad and the landing page", ops[4]?.adGroupAdOperation?.create?.status === "PAUSED" && !!ops[4]?.adGroupAdOperation?.create?.ad?.responsive_search_ad && ops[4]?.adGroupAdOperation?.create?.ad?.final_urls?.[0] === "https://example.test/12-harbor")
    G.__B0.calls = []; G.__B0.reply = { ok: true, data: { ...all.data, mutateOperationResponses: all.data.mutateOperationResponses.filter((r: any) => !r.adGroupAdResult) } }
    const noAd = await google.googleConnector.publishCampaign({ structure: payload.buildGoogleAdStructure(input("leads")), cred })
    check("ADVERSE: an answer without the ad is not ok, and says what is missing", noAd?.ok === false && /\bad\b/.test(String(noAd?.error ?? "")), noAd)
    G.__B0.calls = []; G.__B0.reply = all
    const s = payload.buildGoogleAdStructure(input("leads")); delete s.adGroup
    const partial = await google.googleConnector.publishCampaign({ structure: s, cred })
    check("ADVERSE: a structure without its ad group is refused before any call", partial?.ok === false && G.__B0.calls.length === 0, { partial, calls: G.__B0.calls.length })
    const display = await google.googleConnector.publishCampaign({ structure: payload.buildGoogleAdStructure(input("awareness")), cred })
    check("ADVERSE: a display build (no responsive display ad exists) is refused before any call", display?.ok === false && /display/i.test(String(display?.error ?? "")) && G.__B0.calls.length === 0, display)
    G.__B0.reply = (a: any) => a.body?.mutateOperations ? { ok: false, status: 400, errorBody: { error: { message: "RESPONSIVE_SEARCH_AD: too few descriptions" } } } : all
    const refusedAd = await google.googleConnector.publishCampaign({ structure: payload.buildGoogleAdStructure(input("leads")), cred })
    check("ADVERSE: Google's refusal comes back as not ok with Google's own message", refusedAd?.ok === false && /too few descriptions/.test(String(refusedAd?.error ?? "")), refusedAd)
    const noCred = await google.googleConnector.publishCampaign({ structure: payload.buildGoogleAdStructure(input("leads")), cred: { ...cred, config: {} } })
    check("[control] no developer token → refused as not connected, unchanged", noCred?.ok === false && /not connected/.test(String(noCred?.error ?? "")))
  }

  section("D  CDA email: it states the figures and says the signed document is not attached")
  const cda = code("app/actions/cda-portal.ts")
  const claimsDocument = (s: string) => /The approved CDA for this transaction is ready for the closing/.test(s)
  check("[control] the finder sees the old sentence in a specimen", claimsDocument("<p>The approved CDA for this transaction is ready for the closing.</p>"))
  check("cda-portal.ts: readable, and the email no longer says the approved CDA is ready for the closing", cda.length > 0 && !claimsDocument(cda))
  // Lane F4: the email now carries the document as a secure link, so the rule is "never names a document it does not carry".
  check("…and it links the CDA document it names", /href="\$\{escapeHtmlFull\(cdaLink!\.url\)\}"/.test(cda))
  check("[control] the portal delivery still refuses without the signed PDF (unchanged)", /no_signed_cda_pdf: generate the filled CDA PDF before delivering it to the title portal/.test(cda))

  section("E  methodology: CLAUDE.md §9, the skill and the two roles")
  const claude = raw("CLAUDE.md"), skill = raw(".claude/skills/vipos-professional-outcomes/SKILL.md")
  const builder = raw(".claude/agents/vipos-outcome-builder.md"), reviewer = raw(".claude/agents/vipos-outcome-reviewer.md")
  check("CLAUDE.md carries §9 and points at the skill and both roles", /^## 9\. Professional outcomes/m.test(claude) && claude.includes(".claude/skills/vipos-professional-outcomes/SKILL.md") && claude.includes(".claude/agents/vipos-outcome-builder.md") && claude.includes(".claude/agents/vipos-outcome-reviewer.md"))
  check("CLAUDE.md §1–§8 are still there (the rule is additive)", ["## 1. The orphan doctrine", "## 2. Measurement discipline", "## 3. The live database", "## 4. Tenancy and identity", "## 5. Product rulings", "## 6. One vocabulary", "## 7. Verification before claiming", "## 8. CI"].every((h) => claude.includes(h)))
  const front = (s: string) => (s.match(/^---\n([\s\S]*?)\n---/) ?? ["", ""])[1]
  check("the skill has a name and a description", /^name:\s*vipos-professional-outcomes\s*$/m.test(front(skill)) && /^description:\s*\S/m.test(front(skill)))
  check("the builder role has a name, a description and its tools", /^name:\s*vipos-outcome-builder\s*$/m.test(front(builder)) && /^tools:.*\bEdit\b/m.test(front(builder)))
  check("the reviewer role cannot edit or write (it reviews; it does not repair what it judges)", /^name:\s*vipos-outcome-reviewer\s*$/m.test(front(reviewer)) && /^tools:/m.test(front(reviewer)) && !/^tools:.*\b(Edit|Write|NotebookEdit)\b/m.test(front(reviewer)))

  console.log(`\n${failed === 0 ? "WAVE160_B0_PASS" : "WAVE160_B0_FAIL"} — ${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
