/**
 * scripts/wave159-wg-guard.ts (npm run test:wave159-wg)
 *
 * WAVE 159 ROUND QZ, screen pass 9 — FIX LANE WG (the third round on the phone screens). The independent reviewer's pass-9
 * scores (scores-p9/score-W1e.md) put telephone-settings and admin-phone-settings at 19 each, Task 3 on both: actions offered in
 * several places, per-card repetition, counts repeated, detail above the first step. This guard holds each fix to the RULE of
 * the page's shape — through the product's own exports (the presence-board kernel) and its own components rendered with
 * react-dom/server. Source is read, comment-blanked (scripts/strip-comments.ts), only where nothing renders here: the two
 * server pages and the chain registration.
 *
 *   T. WEBSITE AND TELEPHONE   one button per action (the hero's "Pick your main number" is the one link to that step); a step
 *                              every row says alike is said once per section (the Teams' number step); the hero's gap count is
 *                              not called "required" (pickTelephoneLine falls back to the main number); the order note states
 *                              that fallback rather than pointing at a button; the website and domain links are named for what
 *                              they do; a line's cost repeats no count; "nothing is bought until …"; the cards take their
 *                              natural height, the sibling pages' card edge, 44px disclosures and a full-contrast optional pill;
 *                              the phone connection is one line with the routing and each provider behind a disclosure.
 *   V. PHONE & ISA VOICE       the four steps come first and this month's usage follows them, collapsed; the intro does not
 *                              restate the step headings; each usage figure is shown once (the number count in step 1) and the
 *                              texts meter says what it counts; the plan line only where it decides something; "Run / resume
 *                              registration" only where a press changes something; the brand's step markers and selected voice;
 *                              44px radio rows, switch and disclosure; 14px helper text; the cloned-voice pause said once; the
 *                              test card does not describe itself.
 *
 * Every NEGATIVE is red at 3e4df0ece and green after; every POSITIVE CONTROL holds on both trees and proves the finder still
 * recognizes what it was written for.
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wg-guard.ts
 * Elsewhere:      W159WG_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wg-guard.ts
 * Last lines:     N passed, M failed · WAVE159_WG_PASS | WAVE159_WG_FAIL · BLIND SPOTS
 * Writes nothing. Calls no provider, database or network (fetch is refused; every server action the components import is a stub).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159WG_ROOT || process.cwd()
const AT_OTHER_ROOT = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

// ── seams (installed BEFORE any product module loads) — the lane WA / VB / WE harness ────────────────────────────────────
const G = globalThis as any
G.__WG = { React: null as any }
const S = "globalThis.__WG"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const SREF = (name: string, body: string) =>
  `export const ${name} = Object.assign(${body}, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${name}" })`
const NO_DB = `new Proxy({}, { get(){ throw new Error("no database in proof") } })`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${NO_DB} }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${NO_DB} } export async function createServerClient(){ return ${NO_DB} }`,
  "@/lib/supabase/client": `export function createClient(){ return ${NO_DB} }`,
  "next/headers": `export async function headers(){ return new Map() } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ throw new Error("NEXT_REDIRECT " + u) } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
}
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const src = readFileSync(file, "utf8")
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => SREF(n, `async () => ({ ok: false, success: false, error: "guard stub" })`)).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const path = String(r?.url ?? "").split("?")[0]
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
/** Comment-blanked source: a tombstone or a "was …" comment is never read as live code (CLAUDE.md §2). */
const code = (p: string) => blankComments(raw(p))
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ")
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const absent = (what: string) => `${what} did not load or is absent here`
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const countText = (s: string, words: string) => (words ? s.split(words).length - 1 : 0)
const fn = (mod: any, name: string) => (typeof mod?.[name] === "function" ? mod[name] : null)
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** The markup with every <details> block removed — what a person sees before opening anything. */
const closedView = (html: string) => {
  let out = html
  for (let i = 0; i < 50 && /<details\b/.test(out); i++) out = out.replace(/<details\b(?:(?!<details\b)[\s\S])*?<\/details>/, "")
  return out
}
const between = (html: string, from: string, to: string | null) => { const a = html.indexOf(from); if (a < 0) return ""; const b = to ? html.indexOf(to, a + from.length) : -1; return html.slice(a, b < 0 ? undefined : b) }
/** Every `<a>` to one href, by its visible text (closed view: what is offered before anything is opened). */
const linksTo = (s: string, href: string) => [...closedView(s).matchAll(new RegExp(`<a\\b[^>]*href="${esc(href)}"[^>]*>([\\s\\S]*?)<\\/a>`, "g"))].map((m) => visible(m[1]))
/** The class of every <summary> — a disclosure's tap target. */
const summaryClasses = (html: string) => [...html.matchAll(/<summary\b[^>]*class="([^"]*)"/g)].map((m) => m[1])
const is44 = (cls: string) => /\bmin-h-11\b/.test(cls)
/** A card edge as strong as the sibling settings pages' Card: the theme border and a shadow, never the sand rule. */
const cardEdge = (cls: string) => /\bborder-border\b/.test(cls) && /\bshadow-sm\b/.test(cls) && !/\bborder-vip-sand\b/.test(cls)
const classOf = (html: string, marker: string) => { const i = html.indexOf(marker); if (i < 0) return ""; const open = html.lastIndexOf("<", i); return /class="([^"]*)"/.exec(html.slice(open, html.indexOf(">", i) + 1))?.[1] ?? "" }
/** A path printed as a link's text ("/site/harbor-test") instead of what the link does. */
const PATH_TEXT = /^\/[\w\-/]+$/
/** The word that overclaims a gap: "required". */
const REQUIRED = /\brequired\b/i

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const OWNER = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
const LEAD = { userId: "u-lead", brokerageId: "brk-1", userType: "team_lead", scope: { kind: "teams", aggregate: false, locationIds: [], teamIds: ["team-1"] }, tenantAdmin: true, finance: false }
const VOICES = [
  { id: "v-rachel", name: "Rachel", description: "Warm, professional female", gender: "female", accent: "American" },
  { id: "v-sam", name: "Sam", description: "Approachable, neutral male", gender: "male", accent: "American" },
]
/** Two teams with no website and no number, led by different people — the review's Teams section. */
const facts = (o: { included?: number; active?: number } = {}) => ({
  brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId: "u-own" },
  offices: [{ id: "off-1", name: "Harbor Office", officeCode: "HQ", status: "active", headUserId: "u-head" }],
  teams: [
    { id: "team-1", name: "Bayside Team", publicSlug: null, locationId: "off-1", leadUserId: "u-lead" },
    { id: "team-2", name: "Harbor Point Team", publicSlug: null, locationId: "off-1", leadUserId: "u-lead2" },
  ],
  agents: [
    { id: "ag-1", userId: "u-a1", name: "Ava Agent", publicSlug: "ava", locationId: null, teamId: "team-1" },
    { id: "ag-2", userId: "u-a2", name: "Ben Agent", publicSlug: "ben", locationId: "off-1", teamId: null },
  ],
  names: { "u-own": "Dana Owner", "u-head": "Hal Head", "u-lead": "Lena Lead", "u-lead2": "Theo Lead" },
  numbers: [], domains: [], requests: [],
  allowance: { includedNumbers: o.included ?? 100, activeNumbers: o.active ?? 0, maxNumbers: null, overageNumberCents: null, next: { paid: false, allowed: true, reason: null } },
  capCents: null, officeNumbersSwitchedOn: true,
})

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE WG GUARD  root: ${AT_OTHER_ROOT ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WG.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ T. WEBSITE AND TELEPHONE ═════════════════════════════════════════════════════════════════════════════════════════
  section("T · telephone-settings: one place per action, said once per section, no overclaim, links named for what they do")
  const TC = await load("lib/kernel/tenant-creation.ts")
  const build = fn(TC, "buildPresenceBoard")
  const PR = await load("lib/billing/phone-plan-resolve.ts")
  const judge = fn(PR, "judgeTelephoneSpend")
  const F = facts()
  if (judge) (F.allowance as any).next = judge({ activeNumbers: 0, includedNumbers: 100, overageNumberCents: null, capCents: null })
  const own = build ? await quiet(() => build(F, OWNER)) : null
  const lead = build ? await quiet(() => build(F, LEAD)) : null
  const YW = await load("app/components/settings/YourWebsiteCard.tsx")
  const Board = YW.WebsiteTelephoneBoard
  const texting = { tone: "action", label: "Texting not allowed yet", reason: "Nothing can be filed with the carriers yet.", needs: ["A phone number", "EIN"], stepOwner: "Brokerage owner, broker or admin", nextHref: "/settings/branding#business-registration" }
  const html = (b: any) => (Board && b?.lines ? render(h(Board, { view: { ok: true, board: b, texting, textingError: null }, beside: null })) : "")
  const ownHtml = html(own), leadHtml = html(lead)
  check("T0 POSITIVE CONTROL — the board builds from buildPresenceBoard and renders for the finance seat and a team lead, with two teams lacking a website and a number",
    !!own?.lines && !!lead?.lines && /Website and telephone/.test(ownHtml) && /Harbor Point Team/.test(visible(ownHtml))
      && (own?.lines ?? []).filter((l: any) => l.owner === "team" && l.channel !== "domain" && l.state !== "live").length === 4,
    own?.__threw ?? (Board ? visible(ownHtml).slice(0, 200) : absent(`WebsiteTelephoneBoard ${YW.__err ?? ""}`)))

  // T1 — one place per action: the main number's step.
  const mainLine = (own?.lines ?? []).find((l: any) => l.owner === "tenant" && l.channel === "telephone")
  const mainHref = String(mainLine?.nextHref ?? "").replace(/&/g, "&amp;")
  const mainLinks = mainHref ? linksTo(ownHtml, mainHref) : []
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule, one BUTTON per action: the hero's. The required row may repeat it only as
  // a text link with the same name (FIX-LANE-RULES-9g 3).
  const mainButtons = [...closedView(ownHtml).matchAll(/<a\b[^>]*>/g)].filter((m) => m[0].includes(`href="${mainHref}"`) && /\bbg-vip-/.test(m[0])).length
  check("T1 POSITIVE CONTROL — the link finder counts both links of a specimen that offers one step twice (hero + card)",
    linksTo(`<header><a href="${mainHref || "/x"}">Pick your main number</a></header><ul><li><a class="row" href="${mainHref || "/x"}">Pick your main number</a></li></ul>`, mainHref || "/x").length === 2)
  check("T1 NEGATIVE (red at base: \"Pick your main number\" in the hero and again on the Brokerage card's Telephone line) — the main number's step is offered in ONE place, the hero's button",
    !!mainHref && mainLine?.state !== "live" && mainButtons === 1 && mainLinks.length >= 1 && mainLinks.every((t) => t === "Pick your main number")
      && /Pick your main number/.test(visible(between(ownHtml, "<header", "</header>"))) && !!mainLine?.nextStep && visible(ownHtml).includes(mainLine.nextStep),
    { mainLinks, mainButtons, mainState: mainLine?.state })

  // T2 — said once per section: the Teams' number step.
  const closed = closedView(ownHtml)
  const teamSection = between(closed, 'id="presence-team"', "</section>")
  const teamPhone = (own?.lines ?? []).filter((l: any) => l.owner === "team" && l.channel === "telephone")
  const phoneStep = String(teamPhone[0]?.nextStep ?? "∅")
  const rowOf = (s: string, who: string) => { const at = s.indexOf(`data-presence-row="${who}"`); if (at < 0) return ""; const end = s.indexOf("data-presence-row=", at + 20); return s.slice(at, end < 0 ? undefined : end) }
  check("T2 POSITIVE CONTROL — both teams' number steps are the same words by the same person (the repetition the review counted), and the sentence counter sees a specimen's two copies",
    teamPhone.length === 2 && teamPhone.every((l: any) => l.nextStep === teamPhone[0].nextStep && l.stepOwner === teamPhone[0].stepOwner)
      && countText(`Telephone: ${phoneStep} … Telephone: ${phoneStep}`, phoneStep) === 2,
    teamPhone.map((l: any) => ({ step: l.nextStep, who: l.stepOwner })))
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule: one lead line per team row; it reads "Optional:" now.
  const teamRows = ["Bayside Team", "Harbor Point Team"].map((who) => ({ who, nextSteps: count(visible(rowOf(teamSection, who)), /(?:Next step|Optional):/), add: count(rowOf(teamSection, who), />Add a number<\/a>/), website: visible(rowOf(teamSection, who)).includes(String((own?.lines ?? []).find((l: any) => l.ownerName === who && l.channel === "website")?.nextStep ?? "∅")) }))
  check("T2 NEGATIVE (red at base: each team card repeated \"Add a number on Phone & ISA Voice … — Dana Owner … or an admin\") — a step every team row says alike is said ONCE above the list; each row keeps ONE \"Next step\" (its website) and its own \"Add a number\"",
    countText(visible(teamSection), phoneStep) === 1 && teamRows.every((r) => r.nextSteps === 1 && r.add === 1 && r.website),
    { said: countText(visible(teamSection), phoneStep), teamRows })

  // T3 — the hero's gap count is not called "required".
  const hero = visible(between(ownHtml, "<header", "</header>"))
  const gaps = own ? own.counts.not_set_up - own.optionalNotSetUp : -1
  check("T3 POSITIVE CONTROL — the overclaim finder flags the old chip (\"Not set up, required: 13\") and the ladder still falls back to the main line (no line of its own is required to call or text)",
    REQUIRED.test("Not set up, required: 13") && !REQUIRED.test("Websites and numbers not set up: 13") && /\?\?\s*lines\.find\(\(n\) => brokerageLine\(n\) && !n\.location_id\)/.test(code("lib/voice/twilio-tenancy.ts")))
  check("T3 NEGATIVE (red at base: \"Not set up, required: N\" over numbers the sender ladder does not need) — the hero says what is not set up (websites and numbers, with the count) and never calls it required",
    gaps > 0 && !REQUIRED.test(hero) && new RegExp(`Websites and numbers[^:]*:\\s*${gaps}\\b`).test(hero) && /Optional domains not added:/.test(hero), hero.slice(0, 400))

  // T4 — the order note is the rule, not a pointer.
  const order = visible(/data-testid="presence-order"[^>]*>([\s\S]*?)<\/p>/.exec(ownHtml)?.[1] ?? "")
  const after = order.slice(Math.max(0, order.search(/\boptional\b/i)))
  // A pointer at a button elsewhere on the page ("… above", or the button's own name) rather than the rule itself.
  const pointsAtButton = (s: string) => /\babove\b/i.test(s) || /Pick your main number/.test(s)
  check("T4 POSITIVE CONTROL — the note is drawn in this fixture (the main number is not answering and the finance seat may pick it), and the pointer finder flags the base sentence",
    order.length > 0 && pointsAtButton("Start with the main number (Pick your main number, above). Numbers for the offices, teams and agents below do not have to wait for it.")
      && !pointsAtButton("The main number comes first. Office, team and agent numbers are optional."),
    order)
  check("T4 NEGATIVE (red at base: \"Start with the main number (Pick your main number, above)\") — the note says the office, team and agent numbers are optional and the fallback order (team, then office, then the main number), and points at no button",
    /\boptional\b/i.test(order) && after.indexOf("team") > -1 && after.indexOf("team") < after.indexOf("office") && after.indexOf("office") < after.indexOf("main number") && !pointsAtButton(order),
    order)

  // T5 — links named for what they do; no raw path for the website.
  const siteLine = (own?.lines ?? []).find((l: any) => l.owner === "tenant" && l.channel === "website")
  const domainLine = (own?.lines ?? []).find((l: any) => l.owner === "tenant" && l.channel === "domain")
  const siteLinks = siteLine?.address ? linksTo(ownHtml, siteLine.address) : []
  const domainLinks = domainLine?.nextHref ? linksTo(ownHtml, String(domainLine.nextHref).replace(/&/g, "&amp;")) : []
  check("T5 POSITIVE CONTROL — the path finder flags a link whose text is the raw address, and the brokerage website is live at a path",
    PATH_TEXT.test("/site/larkhaven-realty") && !PATH_TEXT.test("View your website") && siteLine?.state === "live" && /^\//.test(String(siteLine?.address ?? "")))
  check("T5 NEGATIVE (red at base: the link text was \"/site/harbor-test\", and the domain step's link said \"Go to branding settings\") — the website link reads \"View your website\", the domain step's link \"Connect a domain\", and no status prints the website's raw path",
    siteLinks.length >= 1 && siteLinks.every((t) => t === "View your website") && domainLinks.length === 1 && domainLinks[0] === "Connect a domain"
      && !(own?.lines ?? []).some((l: any) => l.channel !== "website" && siteLine?.address && String(l.status).includes(siteLine.address)),
    { siteLinks, domainLinks, domainStatus: domainLine?.status })

  // T6 — a count is shown once: the telephone lines' cost repeats no count.
  const phoneLines = (own?.lines ?? []).filter((l: any) => l.channel === "telephone")
  const summary = visible(/<h2 id="telephone-plan"[^>]*>Numbers and spending<\/h2>\s*<p\b[^>]*>([\s\S]*?)<\/p>/.exec(ownHtml)?.[1] ?? "")
  check("T6 POSITIVE CONTROL — Numbers and spending still says the plan's count (the one place it is said), and the count finder flags the base line's cost",
    /\b100\b/.test(summary) && /\d/.test("Included in your plan (0 of 100 included numbers in use).") && !/\d/.test("Included in your plan."), summary)
  check("T6 NEGATIVE (red at base: \"Cost: Included in your plan (0 of 100 included numbers in use).\" on every number line beside the same count in the summary) — while a number is included, a line's cost carries no count",
    phoneLines.length > 0 && phoneLines.every((l: any) => !/\d/.test(String(l.spend))) && count(visible(ownHtml), /included numbers in use/) <= 1,
    phoneLines.map((l: any) => l.spend))

  // T7 — what is confirmed first: buying, not changing.
  const leadHero = visible(between(leadHtml, "<header", "</header>"))
  check("T7 POSITIVE CONTROL — a team or agent website is still made by one click (\"Create website\" on the row, no confirming step), and the overclaim finder flags the base sentence",
    />Create website<\/button>/.test(ownHtml) && /one click/.test(visible(ownHtml))
      && /\bbought or changed\b/i.test("nothing is bought or changed until you confirm it") && /\bnothing is bought until\b/i.test("nothing is bought until you confirm it"))
  check("T7 NEGATIVE (red at base: \"nothing is bought or changed until you confirm it\" beside \"Create the team website — one click\") — every role is told nothing is BOUGHT until it is confirmed, and is not told nothing is changed",
    /\bnothing is bought until\b/i.test(hero) && /\bnothing is bought until\b/i.test(leadHero) && !/\bbought or changed\b/i.test(hero + leadHero), { hero, leadHero })

  // T8 — the board's shape at 1440 and 390: natural height, card edges, 44px disclosures, a full-contrast optional pill.
  const planCls = classOf(ownHtml, 'aria-labelledby="telephone-plan"'), textCls = classOf(ownHtml, 'aria-labelledby="texting"')
  const gridAt = ownHtml.lastIndexOf("<div", ownHtml.indexOf('aria-labelledby="telephone-plan"'))
  const gridCls = /class="([^"]*)"/.exec(ownHtml.slice(gridAt, ownHtml.indexOf(">", gridAt) + 1))?.[1] ?? ""
  const rowsCls = [...ownHtml.matchAll(/<ul\b[^>]*class="([^"]*)"[^>]*data-presence-rows=/g)].map((m) => m[1])
  const brokerageCls = /<article\b[^>]*class="([^"]*)"/.exec(ownHtml)?.[1] ?? ""
  const pill = /<li\b[^>]*class="([^"]*)"[^>]*>Optional domains not added/.exec(ownHtml)?.[1] ?? ""
  check("T8 POSITIVE CONTROL — the edge, target and stretch finders flag the old classes (the sand rule, a 16px summary, a stretched grid, a 60% pill)",
    !cardEdge("rounded-lg border border-vip-sand bg-white p-4") && cardEdge("rounded-lg border border-border bg-white p-4 shadow-sm") && !is44("cursor-pointer py-2 text-xs") && is44("min-h-11 py-3")
      && !/\blg:items-start\b/.test("grid gap-4 lg:grid-cols-2") && /\/60\b|\/80\b/.test("rounded-full border border-vip-blue/60 px-3 py-1 text-vip-porcelain/80"))
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule, no card stretched past its content: stacked (one column) satisfies it too.
  check("T8 NEGATIVE (red at base: \"Numbers and spending\" stretched ~160px below its content, faint sand borders, ~16px \"Details for …\" targets, the optional pill drawn as if disabled) — the two top cards take their natural height; every card has the sibling pages' edge; every disclosure is a 44px target; the optional pill is full contrast",
    (!/\blg:grid-cols-2\b/.test(gridCls) || /\blg:items-start\b/.test(gridCls)) && cardEdge(planCls) && cardEdge(textCls) && cardEdge(brokerageCls) && rowsCls.length === 3 && rowsCls.every(cardEdge)
      && summaryClasses(ownHtml).length > 0 && summaryClasses(ownHtml).every(is44) && !!pill && !/\/60\b|\/80\b/.test(pill),
    { gridCls, planCls, textCls, brokerageCls, rowsCls, summaries: summaryClasses(ownHtml).filter((c) => !is44(c)), pill })

  // T9 — the phone connection: one line, the routing and each provider behind a disclosure.
  const phonePage = code("app/settings/phone/page.tsx")
  const detailsRanges = [...phonePage.matchAll(/<details\b[\s\S]*?<\/details>/g)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length])
  const inDetails = (i: number) => i >= 0 && detailsRanges.some(([a, b]) => i > a && i < b)
  const introAt = phonePage.indexOf("phoneConnectionIntro(")
  const ownHead = between(phonePage, ">Your phone connection</h2>", "<details").slice(">Your phone connection</h2>".length)
  const TB = await load("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
  const ConnectCard = TB.TelephoneConnectCard
  const view = (extra: any = {}) => ({ owner: "agent", ownerLabel: "Your own account", teamId: null, connected: false, method: null, accountSidLast4: null, revokedAt: null, lines: [], // FIXTURE MOVED (wave 160 LV-COMMS): the view carries each line's registration
   
    payer: "The brokerage's bill", access: "Only you", fromNumber: null, numbers: [], registration: null, usage: "No calls or texts yet", canManage: true, ...extra })
  const bareHtml = ConnectCard ? render(h(ConnectCard, { views: [view()], connectConfigured: false, notSetUpMessage: "The platform still has to finish connecting Twilio.", outcome: null, bare: true })) : ""
  const bareOpen = ConnectCard ? render(h(ConnectCard, { views: [view({ connected: true, method: "connect", accountSidLast4: "1234" })], connectConfigured: true, notSetUpMessage: null, outcome: null, bare: true })) : ""
  check("T9 POSITIVE CONTROL — the disclosure finder places a specimen call inside <details> and the page still calls the routing intro and draws the card bare",
    (() => { const s = "<details><summary>x</summary>{phoneConnectionIntro({})}</details>"; const m = /<details\b[\s\S]*?<\/details>/.exec(s)!; const i = s.indexOf("phoneConnectionIntro("); return i > m.index && i < m.index + m[0].length })()
      && introAt > -1 && /<TelephoneConnectCard[\s\S]{0,400}\bbare\b/.test(phonePage) && /data-telephone-connect="bare"/.test(bareHtml))
  check("T9 NEGATIVE (red at base: a dense paragraph naming Twilio Connect, its token, Telnyx and Bandwidth, then \"Telephone — your own Twilio account\" over \"Your own account\") — under \"Your phone connection\" the column says one line; the routing order and each provider sit behind their own 44px disclosure, closed until something is connected",
    inDetails(introAt) && count(visible(ownHead.replace(/\{[^}]*\}/g, " ")), /[.!?](?:\s|$)/) === 1
      && /^<details\b[^>]*data-telephone-connect="bare"/.test(bareHtml) && !/<details open/.test(bareHtml.slice(0, 200)) && /^<details open/.test(bareOpen)
      && !/<h3\b/.test(bareHtml) && summaryClasses(bareHtml).length >= 2 && summaryClasses(bareHtml).every(is44)
      && [...phonePage.matchAll(/<summary\b[^>]*className="([^"]*)"/g)].every((m) => is44(m[1])),
    { introInDetails: inDetails(introAt), head: visible(ownHead.replace(/\{[^}]*\}/g, " ")).slice(0, 200), bare: bareHtml.slice(0, 260) })

  // ═══ V. PHONE & ISA VOICE ═════════════════════════════════════════════════════════════════════════════════════════════
  section("V · admin-phone-settings: the steps first, each figure once, buttons only where they act, the brand, 44px, said once")
  const PC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const Client = PC.PhoneSettingsClient
  const settings = { autoProvisionPhoneNumbers: false, defaultIsaVoiceId: null, twilioSubaccountSid: null, brokerageName: "Harbor Test Realty", canChangeSettings: true }
  const allowanceOf = (p: { included: number; active: number }) => {
    const v = judge ? judge({ activeNumbers: p.active, includedNumbers: p.included, overageNumberCents: null, capCents: null }) : { paid: false, allowed: true, reason: null }
    return { tier: "brokerage", activeNumbers: p.active, includedNumbers: p.included, maxNumbers: null, nextBilling: v.paid ? "overage" : "included",
      nextMonthlyOverageCents: v.paid ? null : 0, overageNumberCents: null, canAddNumber: !!v.allowed, ...(v.allowed ? {} : { capReason: v.reason ?? "refused" }) }
  }
  const FREE_A = allowanceOf({ included: 100, active: 0 }), LIMIT_A = allowanceOf({ included: 5, active: 5 })
  const noClone = { voiceId: null, voiceKind: "none", consentState: "not_needed", speaksOnCalls: true, refusalMessage: null, neutralVoiceLabel: null, allowedUses: [], useLabels: {}, wording: { version: "v1", attestation: "I attest.", approval: "APPROVED" }, provider: { provider: "p", product: "x", kind: "k", url: "https://example.invalid", statement: null, usable: false, heldReason: "held" } }
  const PROBE = "wg-usage-probe"
  const page = (a: any, extra: Record<string, unknown> = {}) => (Client ? render(h(Client, { initialSettings: settings, genericVoices: VOICES, allowanceStatus: a, isaVoiceConsent: noClone, usage: h("div", { "data-testid": PROBE }, "usage"), ...extra })) : "")
  const freePage = page(FREE_A), limitPage = page(LIMIT_A)
  const step = (s: string, n: number) => between(s, `aria-label="Step ${n}`, `aria-label="Step ${n + 1}`)
  const step1 = step(freePage, 1), step4 = between(freePage, 'aria-label="Step 4', 'data-testid="ai-call-checks"')
  check("V0 POSITIVE CONTROL — Phone & ISA Voice renders, steps 1 and 4 are found, and the checks card follows step 4",
    !!step1 && /Find local numbers/.test(step1) && !!step4 && /Choose the AI calling voice/.test(step4) && freePage.indexOf('aria-label="Step 4') < freePage.indexOf('data-testid="ai-call-checks"'),
    Client ? visible(step4).slice(0, 200) : absent(`PhoneSettingsClient ${PC.__err ?? ""}`))

  // V1 — the steps first; this month's usage after them, collapsed.
  const adminPage = code("app/dashboard/admin/phone-settings/page.tsx")
  const ret = adminPage.slice(adminPage.lastIndexOf("return (", adminPage.indexOf("<PhoneSettingsClient")))
  const beforeSteps = between(ret, "</header>", "<PhoneSettingsClient")
  const READS_USAGE = /\busageRes\.usage\b|\bphoneMeter\.|monthLabel\(/
  const usageBlock = between(adminPage, 'data-testid="phone-usage-month"', "</details>")
  const usageOpen = adminPage.slice(adminPage.lastIndexOf("<details", adminPage.indexOf('data-testid="phone-usage-month"')), adminPage.indexOf('data-testid="phone-usage-month"'))
  check("V1 POSITIVE CONTROL — the usage-read finder sees the base page's strip (\"Voice usage — {monthLabel(usageRes.usage.month)}\")",
    READS_USAGE.test('<p className="text-sm font-semibold">Voice usage — {monthLabel(usageRes.usage.month)}</p>') && !READS_USAGE.test("<PhoneSettingsClient />"))
  check("V1 NEGATIVE (red at base: \"Voice usage\" and \"Plan allowance\", cards of zeros, sat above step 1) — nothing between the intro and the steps reads usage; the usage is ONE closed disclosure the client places after step 4, before the checks card, with every figure still in it",
    !!beforeSteps && !READS_USAGE.test(beforeSteps) && /usage=\{usage\}/.test(adminPage) && !!usageOpen && !/\bopen\b/.test(usageOpen)
      && /monthLabel\(usageRes\.usage\.month\)/.test(adminPage) && /monthLabel\(meterRes\.month\)/.test(adminPage) && /usageRes\.usage\.callCount/.test(usageBlock) && /usageRes\.usage\.totalCostCents/.test(usageBlock)
      && /phoneMeter\.voiceMinutes/.test(usageBlock) && /phoneMeter\.smsSegments/.test(usageBlock) && /data-testid="phone-meter-texts-source"/.test(usageBlock)
      && freePage.indexOf(PROBE) > freePage.indexOf('aria-label="Step 4') && freePage.indexOf(PROBE) < freePage.indexOf('data-testid="ai-call-checks"'),
    { beforeSteps: beforeSteps.slice(0, 200), probeAt: freePage.indexOf(PROBE), step4At: freePage.indexOf('aria-label="Step 4'), checksAt: freePage.indexOf('data-testid="ai-call-checks"') })

  // V2 — the intro does not restate the step headings.
  const intro = visible((/data-testid="phone-settings-scope"[^>]*>([\s\S]*?)<\/p>/.exec(adminPage)?.[1] ?? "").replace(/\{[^}]*\}/g, "Harbor Test Realty"))
  const headings = [...freePage.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => visible(m[1]).toLowerCase())
  check("V2 POSITIVE CONTROL — the four step headings are found, and the base intro's run-on list is caught by them",
    headings.length >= 4 && headings.some((t) => /main number/.test(t)) && /main number/.test("in this order: 1 get your main number, 2 business texting registration"))
  check("V2 NEGATIVE (red at base: \"in this order: 1 get your main number, 2 business texting registration, 3 a test call, 4 the AI calling voice\" above those four headings) — the intro is one sentence and repeats no step heading",
    !!intro && count(intro, /[.!?](?:\s|$)/) === 1 && !headings.some((t) => t && intro.toLowerCase().includes(t.replace(/^get /, ""))) && /Harbor Test Realty/.test(intro),
    { intro, headings })

  // V3 — each usage figure once; the texts meter says what it counts.
  const lineHas = (s: string, guard: RegExp, figure: string) => s.split("\n").filter((l) => l.includes(figure)).every((l) => guard.test(l)) && s.includes(figure)
  check("V3 POSITIVE CONTROL — the guard finder flags an unguarded figure (the base strip printed n(usageRes.usage.activeNumbers) on its own)",
    !lineHas('<span>{n(usageRes.usage.activeNumbers)}</span>', /!allowanceStatus/, "n(usageRes.usage.activeNumbers)") && lineHas("{!allowanceStatus && <dd>{n(usageRes.usage.activeNumbers)}</dd>}", /!allowanceStatus/, "n(usageRes.usage.activeNumbers)"))
  check("V3 NEGATIVE (red at base: \"0 numbers\", \"0 / 100 numbers\" and \"0 of 100 included in use\" — one count three times; \"0 min\" and \"0 / 50,000 min\" one value twice) — the number count is printed in the usage only when step 1 has no allowance to show it, and the bare minutes only when the plan meter is not read",
    lineHas(adminPage, /!allowanceStatus/, "n(usageRes.usage.activeNumbers)") && lineHas(adminPage, /!allowanceStatus/, "n(phoneMeter.activeNumbers)") && lineHas(adminPage, /!hasMeter/, "n(usageRes.usage.minutes)")
      && count(visible(step1), /\b0 of 100 included in use\b/) === 1,
    { step1: visible(step1).slice(0, 200) })
  check("V3 NEGATIVE (red at base: \"8 / 100,000 texts\" above \"Texting not allowed yet\") — the texts meter is labelled with what it counts: texts sent or received",
    /Texts sent or received[\s\S]{0,300}n\(phoneMeter\.smsSegments\)/.test(adminPage) && !/n\(phoneMeter\.smsSegments\)\}<\/span>\s*<span[^>]*>\s*\/\s*\{n\(phoneMeter\.includedSmsSegments\)\} texts/.test(adminPage),
    /[^\n]*n\(phoneMeter\.smsSegments\)[^\n]*/.exec(adminPage)?.[0]?.trim().slice(0, 240))

  // V4 — the plan line only where it decides something.
  const PLAN = "Numbers inside your plan are included."
  check("V4 POSITIVE (holds on both trees) — at the plan's limit the plan line still says none can be bought",
    LIMIT_A.nextBilling === "overage" && visible(step(limitPage, 1)).includes(PLAN) && /\bnone can be bought\b/.test(visible(step(limitPage, 1))), visible(step(limitPage, 1)).slice(0, 300))
  check("V4 NEGATIVE (red at base: \"Numbers inside your plan are included.\" beside \"0 of 100 included in use\" and \"Next number: included\") — while the next number is included, the badges are the one statement",
    FREE_A.nextBilling === "included" && !visible(step1).includes(PLAN) && /Next number: included/.test(visible(step1)), visible(step1).slice(0, 300))

  // V5 — "Run / resume registration" only where a press changes something.
  const AC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const a2pHtml = typeof AC.A2pRegistrationCard === "function" ? render(h(AC.A2pRegistrationCard)) : ""
  const a2pSrc = code("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const RUN = /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Run \/ resume registration(?:(?!<\/button>)[\s\S])*<\/button>/
  check("V5 POSITIVE CONTROL — the button finder sees a specimen's disabled \"Run / resume registration\", and the card still holds that label and its refusal while a blocker stands",
    RUN.test('<button data-slot="button" disabled="">Run / resume registration</button>') && /Run \/ resume registration/.test(a2pSrc) && /disabled=\{busy \|\| !profileSaved \|\| blockers\.length > 0\}/.test(a2pSrc) && /carriers/.test(visible(a2pHtml)))
  const canRun = /const canRun\s*=\s*([^\n]*)/.exec(a2pSrc)?.[1] ?? ""
  check("V5 NEGATIVE (red at base: a greyed \"Run / resume registration\" with no reason, under \"we file it with the carriers for you\") — before the state is read the card offers no run button; it is offered only once the filing is halted or needs action AND nothing blocks it",
    !!a2pHtml && !RUN.test(a2pHtml) && /\bhalted\b/.test(canRun) && /"ACTION_REQUIRED"/.test(canRun) && /\bprofileSaved\b/.test(canRun) && /blockers\.length === 0/.test(canRun) && /\{canRun && <Button\b/.test(a2pSrc),
    { canRun, rendered: RUN.exec(a2pHtml)?.[0] ?? null })

  // V6 — the brand's step markers and selected voice; 14px hints.
  const markers = [...freePage.matchAll(/<span\b[^>]*class="([^"]*\brounded-full\b[^"]*)"[^>]*>([1-4])<\/span>/g)].map((m) => ({ n: m[2], cls: m[1] }))
  const selected = /<li\b[^>]*class="([^"]*)"[^>]*data-voice-selected="true"|<li\b[^>]*data-voice-selected="true"[^>]*class="([^"]*)"/.exec(step4)
  const selectedCls = selected ? (selected[1] ?? selected[2] ?? "") : ""
  const selectedRow = /<li\b[^>]*data-voice-selected="true"[^>]*>([\s\S]*?)<\/li>/.exec(step4)?.[1] ?? /<li\b[^>]*class="[^"]*"[^>]*data-voice-selected="true"[^>]*>([\s\S]*?)<\/li>/.exec(step4)?.[1] ?? ""
  const OFF_BRAND = /\b(?:bg|border|text)-(?:blue|purple)-\d{2,3}\b/
  const hint = /<h2\b[^>]*>Get your main number<\/h2>\s*<p\b[^>]*class="([^"]*)"/.exec(step1)?.[1] ?? ""
  check("V6 POSITIVE CONTROL — the off-brand finder flags the old marker and selected card (blue-600, purple-500/50/600) and four markers are found",
    OFF_BRAND.test("rounded-full bg-blue-600 text-white") && OFF_BRAND.test("border-purple-500 bg-purple-50") && !OFF_BRAND.test("bg-vip-midnight text-vip-champagne") && markers.length === 4, markers)
  check("V6 NEGATIVE (red at base: blue step circles and a saturated purple \"Selected\" card beside the navy and gold) — the step markers and the selected voice are the brand's midnight and champagne, and the step hint is 14px",
    markers.every((m) => !OFF_BRAND.test(m.cls) && /\bbg-vip-midnight\b/.test(m.cls) && /\btext-vip-champagne\b/.test(m.cls)) && !!selectedCls && !OFF_BRAND.test(selectedCls) && /\bvip-midnight\b/.test(selectedCls)
      && /Selected/.test(visible(selectedRow)) && !OFF_BRAND.test(selectedRow) && /\btext-sm\b/.test(hint) && !/\btext-xs\b/.test(hint),
    { markers: markers.map((m) => m.cls), selectedCls, hint })

  // V7 — 44px targets: the radio rows, the pick/port switch (stacked at 390), the Advanced summary.
  const radios = [...step1.matchAll(/<label\b[^>]*class="([^"]*)"[^>]*>\s*<input\b[^>]*type="radio"/g)].map((m) => m[1])
  const sw = /<div\b[^>]*class="([^"]*)"[^>]*data-testid="pick-or-port-switch"/.exec(step1)?.[1] ?? ""
  const swButtons = [...between(step1, 'data-testid="pick-or-port-switch"', "</div>").matchAll(/<button\b[^>]*class="([^"]*)"/g)].map((m) => m[1])
  const adv = summaryClasses(between(freePage, 'data-testid="ai-call-checks"', null))
  check("V7 POSITIVE CONTROL — three radio rows, the switch with its two halves, and the Advanced summary are found",
    radios.length === 3 && !!sw && swButtons.length === 2 && adv.length >= 1, { radios: radios.length, sw, swButtons: swButtons.length, adv: adv.length })
  check("V7 NEGATIVE (red at base: ~16px radio targets, a switch wrapping to two cramped lines at 390, a one-line summary) — every radio row and both switch halves are 44px; the switch stacks full width below sm and sits side by side from sm; the Advanced summary is 44px",
    radios.every(is44) && /\bflex-col\b/.test(sw) && /\bw-full\b/.test(sw) && /\bsm:flex-row\b/.test(sw) && swButtons.every(is44) && adv.every(is44),
    { radios, sw, swButtons, adv })

  // V8 — the cloned-voice pause said once.
  const PAUSED = "Recording a cloned voice is paused"
  check("V8 POSITIVE CONTROL — the sentence counter sees the base's three statements of one pause in a specimen",
    countText(`Agent clones are off until consent is recorded — every call uses a stock AI voice. ${PAUSED}: the spoken-consent step it needs is not switched on yet. Recording a custom voice opens once spoken consent can be recorded.`, PAUSED) === 1)
  check("V8 NEGATIVE (red at base: the pause stated three times in step 4, one naming the build's state) — with consent not yet recordable, step 4 says what calls use once and when recording opens once, and nothing about a step not switched on",
    countText(visible(step4), PAUSED) === 0 && !/not switched on yet/.test(visible(step4))
      && countText(visible(step4), "Agent clones are off until consent is recorded — every call uses a stock AI voice.") === 1
      && countText(visible(step4), "Recording a custom voice opens once spoken consent can be recorded.") === 1,
    visible(step4).slice(0, 600))

  // V9 — the test card does not describe itself.
  const PT = await load("app/dashboard/admin/phone-settings/phone-test-card.tsx")
  const testHtml = typeof PT.PhoneTestCard === "function" ? render(h(PT.PhoneTestCard)) : ""
  const SELF = /\bthis card says\b/i
  check("V9 POSITIVE CONTROL — the self-description finder flags the old sentence, and the card still says when the test opens",
    SELF.test("until then this card says what is still outstanding") && /business texting registration is approved/.test(visible(testHtml)), visible(testHtml).slice(0, 200) || absent(`PhoneTestCard ${PT.__err ?? ""}`))
  check("V9 NEGATIVE (red at base: \"until then this card says what is still outstanding\") — the test card says what it does, not what the card says",
    !!testHtml && !SELF.test(visible(testHtml)), visible(testHtml).slice(0, 300))

  // ═══ registration ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("R · the chain runs this guard")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return null } })()
  check("R1 NEGATIVE (red at base) — package.json defines test:wave159-wg and the guard chain runs it exactly once",
    pkg?.scripts?.["test:wave159-wg"] === "tsx scripts/wave159-wg-guard.ts" && count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-wg(?![\w-])/) === 1,
    { script: pkg?.scripts?.["test:wave159-wg"], runs: count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-wg(?![\w-])/) })

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_WG_PASS" : "WAVE159_WG_FAIL"}${AT_OTHER_ROOT ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (390/1440), wrapping, heights and border contrast are")
  console.log("  judged from the classes that decide them, not measured; the board is judged on one fixture (one office, two teams with no")
  console.log("  website and no number, two agents) for the finance seat and a team lead, not every role or plan state; effects do not run,")
  console.log("  so the registration card is judged before its state loads plus its `canRun` rule from comment-blanked source, not in each")
  console.log("  of its four states; the two server pages (admin/phone-settings, settings/phone) are read from comment-blanked source, so the")
  console.log("  usage disclosure's figures are judged by their guards in source, not rendered with live meters; the shell (tab strip, header")
  console.log("  icons) is CROSS-LANE and not rendered here; no database, no provider, no live schema.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_WG_FAIL (threw)`); process.exit(1) })
