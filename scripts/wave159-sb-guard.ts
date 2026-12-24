#!/usr/bin/env tsx
/**
 * scripts/wave159-sb-guard.ts — wave 159, round QZ pass 5, lane SB (studio, studio-editor, buyer-portal properties, shopping).
 *
 *   A. ONE sideways tab strip behaviour (useActiveTabStrip in app/components/ui/tabs.tsx) for the studio and the portal nav, and the
 *      capture driver puts a strip back where the page put it (it zeroed every strip, so both open tabs were photographed off-screen).
 *   B. The studio: no chip for an empty stage; an unstated-status deck is filed "Draft, status not recorded".
 *   C. The editor's print check lists what to fix FIRST; panel and fold measurements sit behind "Panel sizes".
 *   D. Offers: a seller counter shows its own figures on the card face (never invented); a buyer request shows its list price.
 *   E. The buyer portal: the saved-search count says what it counts; the matched homes lead their tab.
 *
 * Run:  npm run test:wave159-sb    Base: W159SB_ROOT=<base tree> … — every NEGATIVE is RED there, every POSITIVE CONTROL green on both.
 * SIMULATED: no database, no network; pure functions and source read through scripts/strip-comments.ts.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
// PROOF REACH: the modules below load at runtime from W159SB_ROOT; these erased type-only imports state the dependency.
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/marketing/content-catalog"
import type {} from "../app/dashboard/offers/outside-offer-threads"

const ROOT = process.env.W159SB_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
const aliasPath = (rel: string): string | null => {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "server-only") return { url: dataUrl("export {}"), shortCircuit: true }
    // the offers screen's server actions are inert: only its pure sentence is run
    if (spec.startsWith("@/app/actions/") && String(ctx?.parentURL ?? "").includes("outside-offer-threads")) {
      const file = aliasPath(spec.slice(2))
      if (file) {
        const names = [...readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)].map((m) => m[1])
        return { url: dataUrl(names.map((n) => `export const ${n} = async () => ({ success: false })`).join("\n") || "export {}"), shortCircuit: true }
      }
    }
    const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return next(a ? pathToFileURL(a).href : spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }

async function main() {
  console.log("\n═══ A · one tab-strip behaviour ═══")
  const tabs = code("app/components/ui/tabs.tsx"), nav = code("app/components/features/portal/base/PortalNav.tsx"), studio = code("app/dashboard/marketing/studio/marketing-studio-client.tsx")
  // Round QZ pass 6 (lane TB) moved these two pins to the survivor: the ONE strip behaviour is now useTabStripFit + TabStripMore
  // (a cut label under a chevron was still a cut label), and the rule they hold is unchanged — one behaviour, used by both, with
  // no strip code of their own; the active tab is always shown and a tab that does not fit is reachable from a named control.
  const uses = (s: string) => /useTabStripFit\(\{/.test(s) && /<TabStripMore\b/.test(s) && !/\.scrollLeft = |\.scrollTo\(|\.hidden = /.test(s)
  check("A1 NEGATIVE · the studio and the portal nav use the ONE hook and menu, with no strip code of their own", uses(studio) && uses(nav))
  check("A2 NEGATIVE · the hook always shows the active item and folds the rest into a named More control", /function useTabStripFit\b/.test(tabs) && /function fitStripItems\b/.test(tabs) && /keep\.add\(activeIndex\)/.test(tabs) && /data-strip-more=""/.test(tabs) && /aria-label=\{`\$\{label\}: /.test(tabs))
  const zeroes = (s: string) => /he\.scrollLeft > 0\) he\.scrollLeft = 0/.test(s)
  const cap = code("scripts/preview/capture.ts")
  check("A3 POSITIVE CONTROL · the finder recognises the zeroing statement", zeroes("if (he.scrollLeft > 0) he.scrollLeft = 0"))
  check("A4 NEGATIVE · the capture driver restores each strip to where the page left it, never to 0", !zeroes(cap) && /__pvScroll/.test(cap))

  console.log("\n═══ B · the studio ═══")
  const ccc = code("app/dashboard/marketing/studio/components/content-command-center.tsx")
  check("B1 NEGATIVE · a stage with nothing in it has no chip", /const stripStages = stages\.filter\(\(s\) => \(stageCount\.get\(s\.stage\) \?\? 0\) > 0 \|\| stage === s\.stage\)/.test(ccc) && !/MAIN_STAGES/.test(ccc))
  const CAT = await load("lib/marketing/content-catalog.ts")
  const life = CAT.contentCatalogProofSeam?.catalogLifecycle
  const deck = life?.({ status: "outcome_unknown", receipts: [], scheduledAt: null, artifact: "slide_deck", channels: [] }, "2026-12-24T00:00:00Z")
  check("B2 NEGATIVE · the unstated-status deck agrees with its Draft heading", deck?.stage === "draft" && deck?.label === "Draft, status not recorded", deck ?? CAT.__err)
  check("B3 POSITIVE CONTROL · a piece with a channel and no receipt stays unknown", life?.({ status: "outcome_unknown", receipts: [], scheduledAt: null, channels: ["email"] }, "2026-12-24T00:00:00Z")?.stage === "unknown")

  console.log("\n═══ C · the editor's print check ═══")
  const DD = await load("lib/design-studio/design-document.ts")
  const BRAND = { brokerageName: "Tidewater Lane Realty LLC", displayName: "Tidewater Lane Homes", agentName: "Rowan Pike", phone: "(555) 013-4400", website: "tidewater.example", tagline: null, licenseLine: "License # SA-0077112 (FL)", brokerageLicenseLine: null, primary: "#123d5a", secondary: "#d8c08a", accent: "#2e8a7a", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null }
  const html = (DD.DESIGN_TEMPLATES ?? []).map((x: any) => DD.printQaPanelHtml(x.build(), BRAND) as string).find((h: string) => h.includes("Folds:") && h.includes("data-qa-code")) ?? ""
  check("C1 POSITIVE CONTROL · a tri-fold's print check has findings and fold measurements", html.length > 0, DD.__err)
  check("C2 NEGATIVE · the findings come before the folded previews, and the measurements sit under \"Panel sizes\"",
    html.indexOf("data-qa-code") > 0 && html.indexOf("data-qa-code") < html.indexOf("Folded previews") && /<summary[^>]*>Panel sizes<\/summary><p[^>]*>Outside:/.test(html))
  const ed = code("app/dashboard/marketing/studio/components/design-studio-editor.tsx")
  check("C3 NEGATIVE · an empty photo slot on the canvas offers its step", /data-chrome type="button" onClick=\{\(\) => \{ setSel\(\[l\.id\]\); setPanel\("photos"\) \}\}/.test(ed))
  check("C4 NEGATIVE · the export check leads the right panel, and the title field has a keyboard ring", ed.indexOf('id="ds-export-check"') < ed.indexOf('<PanelSection title="Page">') && /focus-visible:ring-vip-champagne`\} \/>/.test(ed))

  console.log("\n═══ D · offers ═══")
  const OT = await load("app/dashboard/offers/outside-offer-threads.tsx")
  const fnLine = OT.outsideOfferProofSeam?.sellerCounterLine
  const line = (t: any): string => (typeof fnLine === "function" ? fnLine(t) : `absent ${OT.__err ?? ""}`)
  const terms = { price: 527500, priorPrice: 512000, closingDate: "2027-02-02", earnest: 15000, priorEarnest: 10000, respondBy: null }
  const full = line(terms)
  check("D1 NEGATIVE · the card states the counter from the offer rows: price, what the buyer offered, changed earnest, closing", full === "Seller countered $527,500 (your buyer offered $512,000) · earnest money $15,000 (was $10,000) · closes Feb 2, 2027", full)
  check("D2 NEGATIVE · with no price on the record it invents none", line({ ...terms, price: null }) === "Seller countered — open History for terms" && line(null) === "Seller countered — open History for terms", line(null))
  check("D3 NEGATIVE · an unchanged price is said to be unchanged, and a response deadline shows only when the row has one", /price unchanged at \$512,000/.test(line({ ...terms, price: 512000 })) && !/respond by/.test(full) && /respond by Jan 3, 2027/.test(line({ ...terms, respondBy: "2027-01-03T17:00:00Z" })))
  check("D4 NEGATIVE · the chain reader selects the terms the card states, and the card mounts the sentence", /metadata, offer_price, closing_date, earnest_money, response_deadline"/.test(code("lib/offers/outside-offer-loop.ts")) && /sellerCounterLine\(thread\.headTerms(?:, [\w.?]+)?\)/.test(code("app/dashboard/offers/outside-offer-threads.tsx")))
  const oi = code("app/actions/offer-intents.ts")
  check("D5 NEGATIVE · a request carries its brokerage listing's list price, read inside the tenant, and the row prints it or says why not",
    /from\("listings"\)\.select\("id, list_price"\)\.eq\("brokerage_id", brokerageId\)/.test(oi) && /data-request-price=""/.test(code("app/components/offer/buyer-offer-requests-list.tsx")))

  console.log("\n═══ E · the buyer portal ═══")
  const dash = code("app/components/portal/PersonaPropertiesDashboard.tsx")
  check("E1 NEGATIVE · the saved-search count says it is what the last check found new", !/\} recent matches/.test(dash) && /at the last check/.test(dash))
  const tab = dash.slice(dash.indexOf('<TabsContent value="matches"'))
  check("E2 NEGATIVE · the matched homes lead their tab, above the saved searches", tab.indexOf("matchHomes.map(") > 0 && tab.indexOf("matchHomes.map(") < tab.indexOf("Your Saved Searches"))
  check("E3 POSITIVE CONTROL · the saved searches and learned preferences are still on the page", tab.includes("Your Saved Searches") && tab.includes("AI Learned Your Preferences"))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE159_SB_FAIL" : "WAVE159_SB_PASS")
  console.log("BLIND SPOTS: no browser — the strip's scroll, the canvas button's position and the card padding are judged by the re-capture; no database, so the price reads are source-checked.")
  process.exit(failed ? 1 : 0)
}
main()
