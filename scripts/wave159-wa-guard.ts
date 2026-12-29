/**
 * scripts/wave159-wa-guard.ts (npm run test:wave159-wa)
 *
 * WAVE 159 ROUND QZ, screen pass 9 — FIX LANE WA. The independent reviewer's pass-8 scores (scores-p8/score-U2.md) failed
 * telephone-settings (21, Correctness 3) and admin-phone-settings (21). Both Correctness findings were copy that promised what the
 * code does not do. This guard holds each fix to the RULE the code enforces, through the product's own exports (the presence board
 * kernel, the carrier-registration filer's plan) and its own components rendered with react-dom/server. Source is read only for the
 * chain registration.
 *
 *   T. WEBSITE AND TELEPHONE   the hero credits the subscription with the ONE thing provisioning makes — the brokerage website — and
 *                              only while that website is live; never a number or a domain. It says who adds a number BY ROLE: the
 *                              finance seat (board.canSetCap, the purchase door's own gate) picks it; anyone else requests it. The
 *                              rows' step links are the secondary style beside the page's one primary action. Every REQUIRED gap
 *                              of a row is visible before Details is opened (a team with no website and no number shows both), and
 *                              no row offers one action twice. The spending-cap field shows as a field.
 *   V. PHONE & ISA VOICE       step 1 says registration files on its own only once there is a number AND the business details are
 *                              complete — exactly carrierTickPlan's rule, which is driven here. Step 1 has one title and says its
 *                              explanation once. "Exact area code only" is a checkbox option, not a grey button. Voice descriptions
 *                              wrap instead of being cut off.
 *
 * Every NEGATIVE is red on this lane's tree before its change (f555f443b) and green after; every POSITIVE CONTROL holds on both
 * and proves the finder still recognizes what it was written for.
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wa-guard.ts
 * Elsewhere:      W159WA_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wa-guard.ts
 * Last lines:     N passed, M failed · WAVE159_WA_PASS | WAVE159_WA_FAIL · BLIND SPOTS
 * Writes nothing. Calls no provider, database or network (fetch is refused; every server action the components import is a stub).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"

const ROOT = process.env.W159WA_ROOT || process.cwd()
const AT_OTHER_ROOT = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__WA = { React: null as any }
const S = "globalThis.__WA"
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
    // Every server action a component imports is a stub: nothing here reaches a database or a provider.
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
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ")
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const absent = (what: string) => `${what} did not load or is absent here`
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const fn = (mod: any, name: string) => (typeof mod?.[name] === "function" ? mod[name] : null)
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** The markup with every <details> block removed — what a person sees before opening anything. */
const closedView = (html: string) => {
  let out = html
  for (let i = 0; i < 50 && /<details\b/.test(out); i++) out = out.replace(/<details\b(?:(?!<details\b)[\s\S])*?<\/details>/, "")
  return out
}
/** One office / team / agent row's markup: from its data-presence-row marker to the next row marker (or the end of its list). */
const rowOf = (html: string, who: string) => {
  const at = html.indexOf(`data-presence-row="${who}"`); if (at < 0) return ""
  const ends = [html.indexOf("data-presence-row=", at + 20), html.indexOf("data-presence-rows=", at + 20), html.indexOf("</ul></section>", at)].filter((i) => i > 0)
  return html.slice(at, ends.length ? Math.min(...ends) : undefined)
}
/** The hero's paragraph: the <p> right after the page's <h1> (found the same way on both trees). */
const heroOf = (html: string) => visible(/<h1[^>]*>Website and telephone<\/h1>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "")
const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).filter(Boolean)

// ── the board fixture: a brokerage, an office, a team with NO website, two agents ─────────────────────────────────────────
const facts = (over: Record<string, any> = {}) => ({
  brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId: "u-own", ...(over.brokerage ?? {}) },
  offices: [{ id: "off-1", name: "Harbor Office", officeCode: "HQ", status: "active", headUserId: "u-head" }],
  teams: [{ id: "team-1", name: "Bayside Team", publicSlug: null, locationId: "off-1", leadUserId: "u-lead" }],
  agents: [
    { id: "ag-1", userId: "u-a1", name: "Ava Agent", publicSlug: "ava", locationId: null, teamId: "team-1" },
    { id: "ag-2", userId: "u-a2", name: "Ben Agent", publicSlug: "ben", locationId: "off-1", teamId: null },
  ],
  names: { "u-own": "Dana Owner", "u-head": "Hal Head", "u-lead": "Lena Lead" },
  numbers: [], domains: [], requests: [],
  allowance: { includedNumbers: 5, activeNumbers: 0, maxNumbers: null, overageNumberCents: null, next: { paid: false, allowed: true, perNumberCents: null, capRequired: false, capCents: null, projectedMonthlyCents: 0 } },
  capCents: null, officeNumbersSwitchedOn: true,
  ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== "brokerage")),
})
const OWNER = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
const LEAD = { userId: "u-lead", brokerageId: "brk-1", userType: "team_lead", scope: { kind: "teams", aggregate: false, locationIds: [], teamIds: ["team-1"] }, tenantAdmin: true, finance: false }

/** A line is a REQUIRED gap of its row when it is not live, is not the optional domain, and has something to do — derived from the
 *  board itself, the same rule the row uses (never a hard-coded list). */
const requiredGap = (l: any) => l.state !== "live" && !(l.channel === "domain" && l.state === "not_set_up") && (!!l.nextStep || (l.actions ?? []).length > 0 || !!l.nextHref)

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE WA GUARD  root: ${AT_OTHER_ROOT ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WA.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ T. WEBSITE AND TELEPHONE ═════════════════════════════════════════════════════════════════════════════════════════
  section("T · telephone-settings: the hero says what subscribing made, for the role; secondary row links; every required gap in sight; the cap field visible")
  const TC = await load("lib/kernel/tenant-creation.ts")
  const build = fn(TC, "buildPresenceBoard")
  const boardFor = async (actor: any, over: Record<string, any> = {}) => (build ? quiet(() => build(facts(over), actor)) : null)
  const own = await boardFor(OWNER)
  const lead = await boardFor(LEAD)
  const noSite = await boardFor(OWNER, { brokerage: { slug: null } })
  const YW = await load("app/components/settings/YourWebsiteCard.tsx")
  const Board = YW.WebsiteTelephoneBoard
  const html = (b: any) => (Board && b?.lines ? render(h(Board, { view: { ok: true, board: b, texting: null, textingError: null }, beside: null })) : "")
  const ownHtml = html(own), leadHtml = html(lead), noSiteHtml = html(noSite)
  const ownHero = heroOf(ownHtml), leadHero = heroOf(leadHtml), noSiteHero = heroOf(noSiteHtml)

  check("T0 POSITIVE CONTROL — the board builds and renders on both trees, and the hero paragraph is found under the page's heading",
    !!own?.lines && !!lead?.lines && !!ownHero && !!leadHero && !!noSiteHero && /Bayside Team/.test(visible(ownHtml)),
    own?.__threw ?? (Board ? { ownHero, leadHero, noSiteHero } : absent(`WebsiteTelephoneBoard ${YW.__err ?? ""} / buildPresenceBoard ${TC.__err ?? ""}`)))

  // THE RULE (provisioning, lib/kernel/tenant-operating-baseline.ts "website" + summarizePresencePlan purchases 0): what the
  // subscription is credited with is the brokerage website and nothing else on this page — never a number, a domain, a team's or an
  // agent's website. The brokerage's own name is taken out first (a name may hold "Team").
  const subscriptionClaims = (hero: string, name: string) => sentences(hero.split(name).join("the brokerage")).filter((s) => /subscri/i.test(s))
  const creditsOnlyTheWebsite = (hero: string, name: string) => subscriptionClaims(hero, name).every((s) => /\bwebsite\b/i.test(s) && !/\b(numbers?|domains?|team|agents?|telephone)\b/i.test(s))
  check("T1 POSITIVE CONTROL — the finder flags the old hero sentence (\"websites, numbers and domains — set up when you subscribed\")",
    !creditsOnlyTheWebsite("Harbor Test Realty's websites, numbers and domains — set up when you subscribed. Showing: the whole brokerage.", "Harbor Test Realty"))
  check("T1 NEGATIVE (red at base: \"websites, numbers and domains — set up when you subscribed\" over \"0 of 5 included numbers in use\") — the hero credits the subscription with the brokerage website ONLY, for every role, while no number is live",
    (own?.lines ?? []).every((l: any) => l.channel !== "telephone" || l.state !== "live")
      && creditsOnlyTheWebsite(ownHero, own?.brokerageName ?? "") && creditsOnlyTheWebsite(leadHero, lead?.brokerageName ?? ""),
    { own: subscriptionClaims(ownHero, own?.brokerageName ?? ""), lead: subscriptionClaims(leadHero, lead?.brokerageName ?? "") })
  const siteLine = (b: any) => (b?.lines ?? []).find((l: any) => l.owner === "tenant" && l.channel === "website")
  const claimsMade = /\b(created|set up when|was set up|were set up|already (?:live|set up))\b/i
  check("T2 NEGATIVE (red at base) — while the brokerage website is NOT live (no address minted yet), the hero claims nothing was made and says the website is not live yet",
    !!noSite?.lines && siteLine(noSite)?.state !== "live" && !claimsMade.test(noSiteHero) && /not live yet/i.test(noSiteHero),
    { state: siteLine(noSite)?.state, hero: noSiteHero })
  check("T2 POSITIVE CONTROL — with the website live, the board says so (the state the hero's credit is drawn from)", siteLine(own)?.state === "live", siteLine(own))
  // Who adds a number, BY ROLE: board.canSetCap is the purchase door's own gate (the brokerage's finance seat — buildPresenceBoard).
  check("T3 NEGATIVE (red at base: one sentence for every role) — the finance seat is told it picks the numbers; a viewer outside it (a team lead) is told to request one and that someone else buys it — never that they pick it",
    own?.canSetCap === true && /\byou pick\b/i.test(ownHero) && lead?.canSetCap === false && !/\byou pick\b/i.test(leadHero) && /\brequest(?:ed|s)?\b/i.test(leadHero) && /\bbuys?\b/i.test(leadHero),
    { ownCap: own?.canSetCap, ownHero, leadCap: lead?.canSetCap, leadHero })
  // PIN MOVED (wave 159 round QZ, lane WG) — same rule, "nothing is bought until it is confirmed", told to every role. "or changed"
  // overclaimed: a team or agent website is made by one click ("Create website" → mintPresenceWebsite, no second step), so the
  // hero now says "bought" only; the sentence may carry "or changed" or not.
  const confirmFirst = /\bnothing (?:here )?is bought(?: or changed)? until\b/i
  check("T3 POSITIVE (kept, holds on both trees) — every role is still told that nothing is bought until it is confirmed",
    confirmFirst.test(ownHero) && confirmFirst.test(leadHero), { ownHero, leadHero })

  // Secondary row links. The expected set is derived from the board: every office / team / agent required gap that is a buy.
  const closed = closedView(ownHtml)
  const rowLists = [...closed.matchAll(/data-presence-rows="(?:location|team|agent)"[\s\S]*?<\/ul>\s*(?=<\/section>)/g)].map((m) => m[0]).join("\n")
  const rowLinks = [...rowLists.matchAll(/<a\b[^>]*>Add a number<\/a>/g)].map((m) => m[0])
  const expectedBuys = (own?.lines ?? []).filter((l: any) => l.owner !== "tenant" && l.channel === "telephone" && requiredGap(l) && (l.actions ?? []).includes("buy_number")).length
  const isPrimary = (a: string) => /\bbg-vip-midnight\b/.test(a)
  check("T4 POSITIVE CONTROL — the primary-style finder sees the old dark row link", isPrimary('<a href="/x" class="inline-flex min-h-9 items-center rounded-md bg-vip-midnight px-3 text-xs">Add a number</a>'))
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule: a row's "Add a number" is never a primary. While the main number is not
  // answering it is a quieter underlined text link; after that, the outlined secondary.
  check("T4 NEGATIVE (red at base: nine dark \"Add a number\" buttons competing with the gold \"Pick your main number\") — every row's \"Add a number\" is the outlined secondary style; the main-number action stays the one primary",
    expectedBuys > 0 && rowLinks.length === expectedBuys && rowLinks.every((a) => !isPrimary(a) && /\b(?:border|underline)\b/.test(a)) && /Pick your main number/.test(visible(ownHtml)),
    { expected: expectedBuys, found: rowLinks.length, primary: rowLinks.filter(isPrimary).length })

  // Every required gap in sight, each action once.
  const owners = new Map<string, { name: string; lines: any[] }>()
  for (const l of own?.lines ?? []) if (l.owner !== "tenant") { const k = `${l.owner}:${l.ownerId}`; if (!owners.has(k)) owners.set(k, { name: l.ownerName, lines: [] }); owners.get(k)!.lines.push(l) }
  const sharedText = (kind: string) => visible(new RegExp(`data-presence-shared-step="${kind}"[^>]*>([\\s\\S]*?)<\\/p>`).exec(closed)?.[1] ?? "")
  const gapsSeen = [...owners.values()].map((o) => {
    const fullRow = rowOf(ownHtml, o.name), closedRow = visible(closedView(fullRow)), closedMarkup = closedView(fullRow)
    const kind = o.lines[0]?.owner
    const gaps = o.lines.filter(requiredGap)
    return {
      who: o.name,
      gaps: gaps.map((l: any) => l.channel),
      said: gaps.every((l: any) => closedRow.includes(l.nextStep ?? l.status) || sharedText(kind).includes(l.nextStep ?? l.status)),
      linked: gaps.filter((l: any) => l.nextHref).every((l: any) => closedMarkup.includes(`href="${l.nextHref.replace(/&/g, "&amp;")}"`)),
      once: gaps.filter((l: any) => l.nextHref).every((l: any) => count(fullRow, new RegExp(`href="${esc(l.nextHref.replace(/&/g, "&amp;"))}"`)) === 1),
    }
  })
  const team = gapsSeen.find((g) => g.who === "Bayside Team")
  check("T5 NEGATIVE (red at base: a team row read \"Telephone: Not set up\" and gave only the website step) — every REQUIRED gap of every office, team and agent row is said and linked before Details is opened; the team with no website and no number shows both",
    !!team && team.gaps.includes("website") && team.gaps.includes("telephone") && gapsSeen.length === owners.size && owners.size > 0 && gapsSeen.every((g) => g.said && g.linked),
    gapsSeen)
  check("T5 POSITIVE (kept, holds on both trees) — and no row offers one action twice: each step's link appears once in its row, Details included",
    gapsSeen.length > 0 && gapsSeen.every((g) => g.once), gapsSeen.map((g) => ({ who: g.who, once: g.once })))
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule: at most one lead line per row. A row's own step leads "Optional:" now.
  check("T5 POSITIVE CONTROL (lane TF holds on both trees) — each row still LEADS with at most one \"Next step:\" line",
    [...owners.values()].every((o) => count(visible(closedView(rowOf(ownHtml, o.name))), /(?:Next step|Optional):/) <= 1), [...owners.values()].map((o) => count(visible(closedView(rowOf(ownHtml, o.name))), /(?:Next step|Optional):/)))

  const capInput = /<input[^>]*id="telephone-spend-cap"[^>]*>/.exec(ownHtml)?.[0] ?? ""
  check("T6 NEGATIVE (red at base: a near-invisible border and no placeholder) — the spending-cap field shows an example and a border darker than the sand rule",
    !!capInput && /\bplaceholder="[^"]+"/.test(capInput) && /\bborder\b/.test(capInput) && !/\bborder-vip-sand\b/.test(capInput), capInput || "cap input not found")

  // ═══ V. PHONE & ISA VOICE ═════════════════════════════════════════════════════════════════════════════════════════════
  section("V · admin-phone-settings: step 1 says the filer's own rule, one title, a checkbox option, descriptions that wrap")
  // The filer's rule, driven: carrierTickPlan (lib/voice/carrier-registration-loop.ts) — the hourly tick and the human resume both
  // run it — files nothing without a number, and nothing with a number while the business profile is incomplete.
  const CR = await load("lib/voice/carrier-registration-loop.ts")
  const plan = fn(CR, "carrierTickPlan")
  const num = [{ phone_number: "+15125550100", twilio_number_sid: "PN0000000000000000000000000000000a" }]
  const pNoProfile = plan ? await quiet(() => plan({}, num, false)) : null
  const pNoNumber = plan ? await quiet(() => plan({}, [], true)) : null
  const pBoth = plan ? await quiet(() => plan({}, num, true)) : null
  check("V0 POSITIVE CONTROL — the filer files once there is a number AND a complete business profile (the finder sees a filing)",
    pBoth?.run10dlc === true, plan ? pBoth : absent(`carrierTickPlan ${CR.__err ?? ""}`))
  check("V0 THE RULE — with a number but an incomplete business profile it files nothing, and with a profile but no number it files nothing",
    pNoProfile?.run10dlc === false && pNoProfile?.runTollfree === false && pNoNumber?.run10dlc === false && pNoNumber?.runTollfree === false, { pNoProfile, pNoNumber })

  const PC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const Client = PC.PhoneSettingsClient
  const VOICES = [
    { id: "v-rachel", name: "Rachel", description: "Warm, professional female", gender: "female", accent: "American" },
    { id: "v-domi", name: "Domi", description: "Confident, energetic female", gender: "female", accent: "American" },
    { id: "v-sam", name: "Sam", description: "Approachable, neutral male", gender: "male", accent: "American" },
  ]
  const settings = { autoProvisionPhoneNumbers: false, defaultIsaVoiceId: null, twilioSubaccountSid: null, brokerageName: "Harbor Test Realty", canChangeSettings: true }
  const page = Client ? render(h(Client, { initialSettings: settings, genericVoices: VOICES, allowanceStatus: null, isaVoiceConsent: null })) : ""
  const step1 = (() => { const a = page.indexOf('aria-label="Step 1'); const b = page.indexOf('aria-label="Step 2', a + 1); return a < 0 ? "" : page.slice(a, b < 0 ? undefined : b) })()
  const step1Text = visible(step1.replace(/^[^>]*>/, ""))
  const steps12 = visible(page.slice(page.indexOf('aria-label="Step 1'), page.indexOf('aria-label="Step 3')).replace(/^[^>]*>/, ""))
  check("V1 POSITIVE CONTROL — the page renders on both trees and step 1 holds the number search",
    !!step1 && /Find local numbers/.test(step1Text) && /Pick a local number/.test(step1Text), Client ? step1Text.slice(0, 300) : absent(`PhoneSettingsClient ${PC.__err ?? ""}`))
  // A sentence that says registration happens by itself must carry the filer's second condition: the business details.
  const automatic = /\b(automatic(?:ally)?|on its own|by itself|files itself)\b/i
  const unconditional = (text: string) => sentences(text).filter((s) => /regist/i.test(s) && automatic.test(s) && !/\bbusiness (?:details|profile|registration details)\b/i.test(s))
  check("V2 POSITIVE CONTROL — the finder flags both old sentences (\"starts on its own once a number exists\"; \"we register your business with the carriers automatically\")",
    unconditional("Business texting registration starts on its own once a number exists.").length === 1
      && unconditional("Either way we register your business with the carriers automatically and unlock the phone test the moment they approve.").length === 1)
  check("V2 NEGATIVE (red at base: step 1 promised registration on its own once a number exists, while step 2 listed EIN, business type and two URLs still needed) — every step-1 sentence that says registration happens by itself names both of the filer's conditions: a number and the business details",
    // PIN MOVED (wave 159 round QZ, lane WI) — same rule: a sentence promising automatic filing names both conditions. It is now
    // said once, in step 2's card (not also in step 1's hint), so the sentence that names them is looked for in steps 1 and 2.
    !!step1Text && unconditional(steps12).length === 0 && sentences(steps12).some((s) => /regist/i.test(s) && automatic.test(s) && /\bnumber\b/i.test(s) && /\bbusiness details\b/i.test(s)),
    unconditional(step1Text))
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule: one title, and the port path said once. It is now said with the one
  // verb, "move your number" ("port" was the carriers' word).
  check("V3 NEGATIVE (red at base: the card repeated step 1's heading and its explanation inside it) — step 1 has ONE title (no card title of its own) and says \"port the number your clients already call\" once",
    !!step1 && count(step1, /data-slot="card-title"/) === 0 && count(step1Text, /move your number, the one your clients already call/i) === 1,
    { cardTitles: count(step1, /data-slot="card-title"/), said: count(step1Text, /move your number, the one your clients already call/i) })
  const exactButton = /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Exact area code only(?:(?!<\/button>)[\s\S])*<\/button>/
  check("V4 POSITIVE CONTROL — the button finder sees the old grey \"Exact area code only\" button",
    exactButton.test('<button data-slot="button" class="border bg-background" disabled="">Exact area code only</button>'))
  // PIN MOVED (wave 159 round QZ, lane WE): the checkbox became a radio in ONE group with the toll-free choice (the review: two
  // checkboxes that could contradict each other). Same rule — "Exact area code only" is an option the person ticks, never a
  // grey button, and there is ONE search button — asserted on the option input, checkbox or radio (test:wave159-we W6 holds the
  // one-group rule).
  check("V4 NEGATIVE (red at base: a grey-filled button that read as disabled) — \"Exact area code only\" is an option (a checkbox or a radio) beside the toll-free one, and there is ONE search button",
    !exactButton.test(step1) && /<label\b[^>]*>\s*<input\b[^>]*type="(?:checkbox|radio)"[^>]*>\s*Exact area code only/.test(step1) && count(step1, /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?Find local numbers/) === 1,
    /Exact area code only[^<]*/.exec(step1)?.[0] ?? "not found")
  const descClass = (d: string) => new RegExp(`<p class="([^"]*)"[^>]*>${esc(d)}</p>`).exec(page)?.[1] ?? null
  check("V5 POSITIVE CONTROL — every voice's description is found in the list on both trees", VOICES.every((v) => descClass(v.description) !== null), VOICES.map((v) => descClass(v.description)))
  check("V5 NEGATIVE (red at base: \"Confident, energetic fem…\" at 390) — no voice description is cut off: none carries truncate, so each wraps",
    VOICES.every((v) => { const c = descClass(v.description); return c !== null && !/\btruncate\b/.test(c) }), VOICES.map((v) => descClass(v.description)))

  // ═══ registration ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("R · the chain runs this guard")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return null } })()
  check("R1 NEGATIVE (red at base) — package.json defines test:wave159-wa and the guard chain runs it exactly once",
    pkg?.scripts?.["test:wave159-wa"] === "tsx scripts/wave159-wa-guard.ts" && count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-wa(?![\w-])/) === 1,
    { script: pkg?.scripts?.["test:wave159-wa"], runs: count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-wa(?![\w-])/) })

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_WA_PASS" : "WAVE159_WA_FAIL"}${AT_OTHER_ROOT ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (390/1440), wrapping and border contrast are judged")
  console.log("  from classes and element order, not measured; the hero is judged by its rule on three boards (finance seat, team lead,")
  console.log("  no website yet), not on every role or plan state; the filer's rule is carrierTickPlan's (the hourly tick and the resume run")
  console.log("  it) — kickCarrierRegistration at purchase refuses an incomplete profile too, but is not driven here; the exact-area-code")
  console.log("  click (which search runs) is a client event and is not driven; no database, no provider, no live schema.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_WA_FAIL (threw)`); process.exit(1) })
