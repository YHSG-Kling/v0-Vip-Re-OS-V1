/**
 * scripts/wave159-xe-guard.ts (npm run test:wave159-xe)
 *
 * WAVE 159 ROUND QZ, screen pass 10 — FIX LANE XE (settings-users and superadmin-brokerages; scores-p9 F02 and F04).
 *
 *   A. NO DEAD LINK       the departing-agent card offers "Open a case below" only when its own picker can finish a case (an open
 *                         deal AND a brokerage that asked for the agent); with no open deal it says so ONCE.
 *   B. THE LIST IS NEAR   below lg the directory's selects sit behind one "Filters and order" toggle (still submitted), the three
 *                         health counts share one row, and only Apply / Add subscriber are solid buttons.
 *   C. TRUE WORDS         the missing-price line names a revenue total only when there is one, and links to plan pricing only for
 *                         a seat the plans console admits; a scoped viewer is not told seats are priced "for you".
 *
 * Rendered under react-dom/server over the real page and card (the list door, the demo-status door and the platform gate are
 * stubbed). Blind spots: no browser, so no measured heights — the layout checks read the classes that decide them; effects do not
 * run, so the card's loaded case list is seeded through a useState shim (call order: the first state is the list).
 *
 * On the branch:  npm run test:wave159-xe
 * At base:        W159XE_ROOT=<export of eaed13409 inside this tree> npx tsx scripts/wave159-xe-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159XE_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}

const G = globalThis as any
G.__XE = { React: null as any, list: null as any, plans: true, cases: null as any, i: 0 }
const S = "globalThis.__XE"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const noop = (names: string[]) => names.map((n) => `export async function ${n}(){ return { ok: false, error: "not driven" } }`).join(";")
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, ...rest } = p; return R.createElement('a', { ...rest, href: String(href) }, children) }`,
  "next/navigation": `export function redirect(u){ throw new Error("redirect " + u) } export function useRouter(){ return { push(){}, refresh(){} } }`,
  "@/lib/auth/platform-guard": `export async function requirePlatformCapability(c){ return { ok: c === "plans" ? ${S}.plans : true, userId: "u1" } }`,
  "@/app/actions/superadmin/brokerage-management": `export async function listBrokeragesAction(){ return ${S}.list }`,
  "@/app/actions/superadmin/demo-tenant": `export async function getDemoTenantStatusAction(){ return { ok: true, status: { exists: false } } }; ${noop(["createOrResetDemoTenantAction"])}`,
  "@/app/actions/superadmin/impersonation": noop(["enterTenantAction"]),
  "@/app/actions/brokerage-transfer": noop(["getBrokerageAdoptionPanelAction", "requestBrokerageAdoptionAction", "cancelBrokerageAdoptionAction", "retryBrokerageAdoptionAction", "listDealMobilityCasesAction", "openDealMobilityCaseAction", "attestDealMobilityAction", "recordDealMobilityClientAuthorizationAction", "reevaluateDealMobilityCaseAction"]),
}
const CARD = "app/settings/users/brokerage-adoption-card.tsx"
const shim = `const R = globalThis.__XE.React; export default R; export const useEffect = R.useEffect, useTransition = R.useTransition;
export function useState(init) { const s = globalThis.__XE; const k = s.i++; return R.useState(k === 0 ? s.cases : init) }`
function aliasPath(rel: string): string | null {
  for (const base of [ROOT, process.cwd()]) for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(base, c); if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = decodeURIComponent(String(ctx.parentURL ?? ""))
    if (spec === "react" && parent.endsWith(CARD)) return { url: dataUrl(shim), shortCircuit: true }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const rel = spec.startsWith("@/components/") ? aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`) : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return rel ? next(pathToFileURL(rel).href, ctx) : next(spec, ctx)
  },
})

const text = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/\s+/g, " ")
const classOf = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1] ?? ""
const has = (cls: string, c: string) => cls.split(" ").includes(c)

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__XE.React = React; (globalThis as any).React = React
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)

  console.log("\n═══ A · the departing-agent card offers no step it cannot finish ═══")
  const AD = await load(CARD)
  const card = (cases: unknown, choices: unknown) => { G.__XE.cases = cases; G.__XE.i = 0; return renderToStaticMarkup(React.createElement(AD.DealMobilityCard, { choices })) }
  const LINK = /href="#deal-mobility-open"/
  const agent = (destinations: unknown[]) => ({ ok: true, choices: [{ userId: "a1", name: "Ann Agent", deals: [{ id: "d1", label: "12 Harbor Way" }], destinations }] })
  const none = card([], { ok: true, choices: [] })
  check("A1 NEGATIVE (red at base: \"Open a case below\" above \"there is no deal to open a case for\") — no open deal: no link, no \"Open one below\", no second block",
    !LINK.test(none) && !/Open one below|Open a case for one deal/.test(text(none)), text(none))
  check("A2 — …and it says why, once, with what makes a case possible", (text(none).match(/has an open deal/g) ?? []).length === 1 && /No open-deal cases/.test(text(none)) && /transfer request/.test(text(none)), text(none))
  const can = card([], agent([{ id: "b3", name: "Coastline Realty" }]))
  check("A3 POSITIVE CONTROL — with an open deal and a brokerage asking, the link is offered and its target is on the card",
    LINK.test(can) && /id="deal-mobility-open"/.test(can) && /id="mob-deal"/.test(can), text(can))
  const nodest = card([], agent([]))
  check("A4 NEGATIVE (red at base) — an open deal but no brokerage asking: no link; the picker stays and says so", !LINK.test(nodest) && /No brokerage has sent a transfer request for Ann Agent/.test(text(nodest)), text(nodest))
  const unread = card([], { ok: false, error: "refused" })
  check("A5 NEGATIVE (red at base) — unread choices: no link, and the card does not claim there is no open deal", !LINK.test(unread) && !/has an open deal/.test(text(unread)) && /could not be read/.test(text(unread)), text(unread))

  console.log("\n═══ B · the customer list is not buried ═══")
  const Page = (await load("app/dashboard/superadmin/brokerages/page.tsx")).default
  const row = { id: "b1", name: "Quietwater Realty", city: "Bayhollow", state: "FL", plan_tier: "brokerage", health: "attention", health_reasons: [], status: "active", subscription_status: "active", team_member_count: 2, pending_invites: 0, open_incidents: 0, offices: 0, onboarding_status: "completed", quota_status: null, price_on_record: false, mrr_cents: 0, is_demo: false, signup_source: null }
  const directory = async (total: number, plans = true) => {
    G.__XE.plans = plans
    G.__XE.list = { ok: true, rows: [row], page: 1, pageSize: 25, pageCount: 1, incidentCountsCapped: false, healthCounts: { at_risk: 0, attention: 1, healthy: 0 }, totals: { count: 1, total_mrr_cents: total, total_ai_cents: 0, paying_without_price: 2 } }
    return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }))
  }
  const html = await directory(0)
  const toggle = /<input[^>]*id="directory-filters"[^>]*>/.exec(html)?.[0] ?? ""
  const selectLabels = [...html.matchAll(/<label class="([^"]*)"><span[^>]*>[^<]*<\/span><select/g)].map((m) => m[1])
  check("B1 NEGATIVE (red at base: eleven controls before the list) — below lg every select is hidden until the toggle is checked, all ten are still in the form, and lg shows them",
    /type="checkbox"/.test(toggle) && has(classOf(toggle), "peer") && /for="directory-filters"/.test(html) && selectLabels.length === 10 && selectLabels.every((c) => has(c, "hidden") && has(c, "peer-checked:block") && has(c, "lg:block")), { toggle, selectLabels: selectLabels.slice(0, 2), n: selectLabels.length })
  const searchLabel = /<label class="([^"]*)"><span[^>]*>Name, web address/.exec(html)?.[1] ?? ""
  check("B2 POSITIVE CONTROL — the search box is never hidden", !!searchLabel && !has(searchLabel, "hidden"), searchLabel)
  const tiles = /<div class="(grid [^"]*)"><a[^>]*href="[^"]*health=at_risk/.exec(html)?.[1] ?? ""
  check("B3 NEGATIVE (red at base: grid-cols-1 — three stacked tiles on a phone) — the three health counts share one row at every width", has(tiles, "grid-cols-3") && !has(tiles, "grid-cols-1"), tiles)
  const demo = /<button[^>]*>(?:(?!<\/button>).)*Create demo tenant/.exec(html)?.[0] ?? ""
  const apply = /<button[^>]*type="submit"[^>]*>|<button[^>]*>Apply/.exec(html)?.[0] ?? ""
  check("B4 POSITIVE CONTROL — the finder sees a solid button (Apply carries bg-primary)", has(classOf(apply), "bg-primary"), apply)
  check("B5 NEGATIVE (red at base: solid) — the optional demo action is an outline button", !!demo && !has(classOf(demo), "bg-primary") && has(classOf(demo), "border"), demo.slice(0, 300))
  const open = /<a[^>]*aria-label="Open Quietwater Realty"[^>]*>/.exec(html)?.[0] ?? ""
  check("B6 NEGATIVE (red at base: ghost — bare text) — the table's Open action is drawn as a button", has(classOf(open), "border"), open)

  console.log("\n═══ C · the words ═══")
  check("C1 NEGATIVE (red at base: \"the revenue above\" over \"no monthly revenue on record\") — with no total the line names none",
    /no monthly revenue can be totalled for them/.test(text(html)) && !/revenue above/.test(text(html)), text(html).slice(0, 600))
  const some = text(await directory(9900))
  check("C2 POSITIVE CONTROL — with a total on the page the line says the total leaves them out", /the revenue above leaves them out/.test(some), some.slice(0, 600))
  check("C3 NEGATIVE (red at base: plain text) — plan pricing is a link for a seat the plans console admits", /<a[^>]*href="\/dashboard\/superadmin\/plans"[^>]*>Check plan pricing<\/a>/.test(html))
  const noPlans = await directory(0, false)
  check("C4 — and not for a seat it refuses, which is told whose it is", !/href="\/dashboard\/superadmin\/plans"/.test(noPlans) && /role includes plans/.test(text(noPlans)), text(noPlans).slice(0, 600))
  const userSrc = join(ROOT, "app/settings/users/users-management-client.tsx")
  const users = stripComments(readFileSync(userSrc, "utf8"))
  check("C5 NEGATIVE (red at base: a team lead told seats on the brokerage's plan are \"priced for you\") — the custom-priced sentence names the payer for a scoped viewer",
    /priced for \$\{scoped \? payerName : "you"\}/.test(users))

  const chain = String(JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).scripts.guard)
  check("D1 — the guard chain runs this guard exactly once", (chain.match(/test:wave159-xe(?![\w-])/g) ?? []).length === 1)

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_XE_PASS" : "WAVE159_XE_FAIL"}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_XE_FAIL`); process.exit(1) })
