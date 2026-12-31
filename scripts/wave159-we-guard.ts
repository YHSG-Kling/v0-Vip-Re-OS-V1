/**
 * scripts/wave159-we-guard.ts (npm run test:wave159-we)
 *
 * WAVE 159 ROUND QZ, screen pass 9 — FIX LANE WE (the second round on the phone screens). The independent reviewer's pass-9
 * scores (scores-p9/score-W1.md) put telephone-settings at 18 (Correctness 3, Task 3) and admin-phone-settings at 20. This guard
 * holds each fix to the RULE the code enforces — through the product's own exports (the presence-board kernel, the purchase
 * door's spend rule, the test-call readiness rule, the Connect intro) and its own components rendered with react-dom/server.
 * Source is read, comment-blanked (scripts/strip-comments.ts), only where nothing renders: a server page's heading and labels,
 * a server action's step-owner phrase, a non-exported label table, and the chain registration.
 *
 *   T. WEBSITE AND TELEPHONE   no sentence says a number is in use while the brokerage has none; while the next number is free the
 *                              summary says how many can be added, with no refusal beside it, and the spending cap sits behind one
 *                              disclosure until it decides something (judgeTelephoneSpend reads it only for a paid, priced number);
 *                              ONE filled control at rest; one destination, one name ("Pick your main number"), drawn only for the
 *                              seat the purchase door admits; the texting step is an action, and who acts is said apart from it and
 *                              names the seat the business-registration door admits; the main number is put first, once, with
 *                              nothing hidden or disabled; the brokerage is named once in the header; carriers' terms are plain
 *                              words; the secondary buttons have a border that reads as a control.
 *   V. PHONE & ISA VOICE       one visible page title; one heading for the voice step; "Use this voice" whole at every width; the
 *                              number search is ONE exclusive choice; the no-price sentence only where the next number is beyond
 *                              the plan, naming who sets the price; the test card lists EVERYTHING the test waits for (the
 *                              readiness rule's own list); one filled button in the pick panel; plain words for carriers' and
 *                              platform terms.
 *
 * Every NEGATIVE is red at 6725515b5 and green after; every POSITIVE CONTROL holds on both trees and proves the finder still
 * recognizes what it was written for.
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-we-guard.ts
 * Elsewhere:      W159WE_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-we-guard.ts
 * Last lines:     N passed, M failed · WAVE159_WE_PASS | WAVE159_WE_FAIL · BLIND SPOTS
 * Writes nothing. Calls no provider, database or network (fetch is refused; every server action the components import is a stub).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159WE_ROOT || process.cwd()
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

// ── seams (installed BEFORE any product module loads) — the lane WA / VB harness ─────────────────────────────────────────
const G = globalThis as any
G.__WE = { React: null as any }
const S = "globalThis.__WE"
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
/** Comment-blanked source: a tombstone or a "was …" comment is never read as live copy (CLAUDE.md §2). */
const code = (p: string) => blankComments(raw(p))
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
const between = (html: string, from: string, to: string | null) => { const a = html.indexOf(from); if (a < 0) return ""; const b = to ? html.indexOf(to, a + from.length) : -1; return html.slice(a, b < 0 ? undefined : b) }
const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).filter(Boolean)

// ── finders (each has a positive control below) ────────────────────────────────────────────────────────────────────────
/** A sentence that puts calls and texts on ONE number of the brokerage's — a claim that the number exists. */
const CLAIMS_A_NUMBER = /\b(?:use|uses|using|keep using|on|from)\s+the\s+(?:brokerage's\s+)?(?:platform-managed\s+|main\s+)?number\b(?!s)/i
/** Words that refuse the next number. */
const REFUSAL = /\b(?:none can be bought|is refused|refused|no price set|cannot be bought)\b/i
/** A control drawn FILLED (the primary look): the champagne / midnight fills of this board, or the shadcn default Button fill. */
const filledControls = (html: string) => [...html.matchAll(/<(a|button)\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/\1>/g)]
  .filter((m) => /\bbg-(?:vip-midnight|vip-champagne|primary)\b/.test(m[2])).map((m) => visible(m[3]))
/** Carriers' and platform terms a person does not need on these screens. */
const JARGON = /\bA2P\b|\b10DLC\b|\bport yours\b|\bSTIR\/SHAKEN\b|\battested\b|\bPlatform-managed\b|\(BYO\)|\bmetered\b/i
/** A link whose text names the person who acts (the action and the person run together). */
const PERSON_WORDS = /\b(?:owner|broker|admin|officer|carriers?|support|—)\b|—/i

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const OWNER = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
const LEAD = { userId: "u-lead", brokerageId: "brk-1", userType: "team_lead", scope: { kind: "teams", aggregate: false, locationIds: [], teamIds: ["team-1"] }, tenantAdmin: true, finance: false }
const VOICES = [
  { id: "v-rachel", name: "Rachel", description: "Warm, professional female", gender: "female", accent: "American" },
  { id: "v-domi", name: "Domi", description: "Confident, energetic female", gender: "female", accent: "American" },
  { id: "v-sam", name: "Sam", description: "Approachable, neutral male", gender: "male", accent: "American" },
]

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE WE GUARD  root: ${AT_OTHER_ROOT ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WE.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // The purchase door's own spend rule (lib/billing/phone-plan-resolve.ts judgeTelephoneSpend, PURE) decides every fixture's
  // next number — the fixtures never assert a verdict the door would not reach.
  const PR = await load("lib/billing/phone-plan-resolve.ts")
  const judge = fn(PR, "judgeTelephoneSpend")
  const plan = (p: { included: number; active: number; overage: number | null; cap: number | null; max?: number | null }) => ({
    includedNumbers: p.included, activeNumbers: p.active, maxNumbers: p.max ?? null, overageNumberCents: p.overage,
    next: judge ? judge({ activeNumbers: p.active, includedNumbers: p.included, overageNumberCents: p.overage, capCents: p.cap }) : null,
  })
  const facts = (o: { included?: number; active?: number; overage?: number | null; cap?: number | null; numbers?: any[]; brokerage?: any } = {}) => {
    const a = { included: o.included ?? 100, active: o.active ?? 0, overage: o.overage === undefined ? null : o.overage, cap: o.cap === undefined ? null : o.cap }
    return {
      brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId: "u-own", ...(o.brokerage ?? {}) },
      offices: [{ id: "off-1", name: "Harbor Office", officeCode: "HQ", status: "active", headUserId: "u-head" }],
      teams: [{ id: "team-1", name: "Bayside Team", publicSlug: null, locationId: "off-1", leadUserId: "u-lead" }],
      agents: [
        { id: "ag-1", userId: "u-a1", name: "Ava Agent", publicSlug: "ava", locationId: null, teamId: "team-1" },
        { id: "ag-2", userId: "u-a2", name: "Ben Agent", publicSlug: "ben", locationId: "off-1", teamId: null },
      ],
      names: { "u-own": "Dana Owner", "u-head": "Hal Head", "u-lead": "Lena Lead" },
      numbers: o.numbers ?? [], domains: [], requests: [],
      allowance: plan(a), capCents: a.cap, officeNumbersSwitchedOn: true,
    }
  }

  // ═══ T. WEBSITE AND TELEPHONE ═════════════════════════════════════════════════════════════════════════════════════════
  section("T · telephone-settings: no number claimed while none exists; the plan said by its rule; one primary; who acts, apart")
  const TC = await load("lib/kernel/tenant-creation.ts")
  const build = fn(TC, "buildPresenceBoard")
  const boardFor = async (actor: any, f: any) => (build ? quiet(() => build(f, actor)) : null)
  const FREE = facts()                                                   // 0 of 100 in use, no price beyond, no cap (the review's state)
  const LIMIT_NOPRICE = facts({ included: 5, active: 5 })                // the plan's numbers all in use, no price beyond
  const LIMIT_PRICED = facts({ included: 5, active: 5, overage: 300 })  // the plan's numbers all in use, $3.00 beyond, no cap
  const MAIN_LIVE = facts({ active: 1, numbers: [{ id: "n-1", phone: "+15125550100", scope: "brokerage", agentUserId: null, teamId: null, locationId: null }] })
  const own = await boardFor(OWNER, FREE), lead = await boardFor(LEAD, FREE)
  const ownLimit = await boardFor(OWNER, LIMIT_NOPRICE), ownPriced = await boardFor(OWNER, LIMIT_PRICED), ownMain = await boardFor(OWNER, MAIN_LIVE)
  const YW = await load("app/components/settings/YourWebsiteCard.tsx")
  const Board = YW.WebsiteTelephoneBoard
  const BR = await load("lib/branding/business-registration.ts")
  const regPath = typeof BR.BUSINESS_REGISTRATION_SETTINGS_PATH === "string" ? BR.BUSINESS_REGISTRATION_SETTINGS_PATH : "/settings/branding#business-registration"
  const numberBlocker = typeof BR.REGISTRATION_NUMBER_BLOCKER === "string" ? BR.REGISTRATION_NUMBER_BLOCKER : ""
  // The step-owner phrase the texting view is given (app/actions/settings/public-site-links.ts — a server action, so its phrase
  // is read from comment-blanked source; on a tree that inlined it, the inline literal is read).
  const psl = code("app/actions/settings/public-site-links.ts")
  const tenantStepOwner = /TENANT_STEP_OWNER\s*=\s*"([^"]+)"/.exec(psl)?.[1] ?? /stepOwner:[^\n]*?:\s*"([^"]+)"\s*,\s*\n\s*nextHref/.exec(psl)?.[1] ?? ""
  const labels = code("lib/voice/carrier-registration-loop.ts")
  const restrictedLabel = /RESTRICTED:\s*"([^"]+)"/.exec(labels)?.[1] ?? ""
  const texting = { tone: "action", label: restrictedLabel, reason: "Nothing can be filed with the carriers yet — 2 things are missing.", needs: [numberBlocker, "EIN"], stepOwner: tenantStepOwner, nextHref: regPath }
  const html = (b: any, t: any = texting) => (Board && b?.lines ? render(h(Board, { view: { ok: true, board: b, texting: t, textingError: null }, beside: null })) : "")
  const ownHtml = html(own), leadHtml = html(lead), limitHtml = html(ownLimit), pricedHtml = html(ownPriced), mainHtml = html(ownMain)
  // The plan summary: the paragraph right under the "Numbers and spending" heading — found the same way on both trees.
  const summaryOf = (s: string) => visible(/<h2 id="telephone-plan"[^>]*>Numbers and spending<\/h2>\s*<p\b[^>]*>([\s\S]*?)<\/p>/.exec(s)?.[1] ?? "")
  check("W0 POSITIVE CONTROL — the purchase door's rule loads, and the board builds and renders for the finance seat and a team lead in all four plan states",
    !!judge && [own, lead, ownLimit, ownPriced, ownMain].every((b) => !!b?.lines) && [ownHtml, leadHtml, limitHtml, pricedHtml, mainHtml].every((x) => /Website and telephone/.test(x)) && !!summaryOf(ownHtml),
    judge ? (own?.__threw ?? (Board ? summaryOf(ownHtml) : absent(`WebsiteTelephoneBoard ${YW.__err ?? ""}`))) : absent(`judgeTelephoneSpend ${PR.__err ?? ""}`))

  // W1 — the Connect intro on /settings/phone, while the brokerage has no number.
  const TT = await load("lib/voice/twilio-tenancy.ts")
  const intro = fn(TT, "phoneConnectionIntro")
  const introNone = intro ? [intro({ statusOk: true, scope: "brokerage", connectReady: false, numbers: 0 }), intro({ statusOk: true, scope: "agent", connectReady: false, numbers: 0 })] : []
  check("W1 POSITIVE CONTROL — the claim finder flags the old intro (\"calls and texts use the brokerage's platform-managed number\")",
    CLAIMS_A_NUMBER.test("Optional. Without any setup, calls and texts use the brokerage's platform-managed number.") && !CLAIMS_A_NUMBER.test("calls and texts go out on the brokerage's numbers — then the main number."))
  check("W1 NEGATIVE (red at base: \"use the brokerage's platform-managed number\" beside \"0 of 100 included numbers in use\") — with no number, the intro claims no number is in use and says nothing is dialed or texted until there is one",
    introNone.length === 2 && introNone.every((s: string) => typeof s === "string" && !CLAIMS_A_NUMBER.test(s) && /\bno number yet\b/i.test(s) && /\bnothing is (?:dialed|sent|texted)\b/i.test(s)),
    intro ? introNone : absent(`phoneConnectionIntro ${TT.__err ?? ""}`))
  const phonePage = code("app/settings/phone/page.tsx")
  check("W1 NEGATIVE — /settings/phone hands the intro the brokerage's number count (so the sentence is chosen by the page's state)",
    /phoneConnectionIntro\(\{[^}]*\bnumbers\s*:/.test(phonePage), /phoneConnectionIntro\([^)]*\)/.exec(phonePage)?.[0] ?? "phoneConnectionIntro call not found")

  // W2 — the "not set up" message and outcome claim no number and carry no developer path.
  const notSetUp: string = typeof TT.TWILIO_CONNECT_NOT_SET_UP === "string" ? TT.TWILIO_CONNECT_NOT_SET_UP : ""
  const byo = code("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
  const outcome = /not_set_up:\s*"([^"]*)"/.exec(byo)?.[1] ?? ""
  const PATH = /→|\bAdvanced\b/
  check("W2 POSITIVE CONTROL — the finders flag the old message (a number claimed; a menu path \"Phone & ISA Voice → Advanced → …\")",
    CLAIMS_A_NUMBER.test("Until then, calls and texts use the brokerage's platform-managed number.") && PATH.test("under Phone & ISA Voice → Advanced → Bring your own Twilio.")
      && CLAIMS_A_NUMBER.test("Calls and texts keep using the platform-managed number."))
  check("W2 NEGATIVE (red at base) — the not-set-up message and the not-set-up outcome claim no number and print no menu path; both say calls and texts go out on the brokerage's own numbers",
    !!notSetUp && !!outcome && [notSetUp, outcome].every((s) => !CLAIMS_A_NUMBER.test(s) && !PATH.test(s) && /\b[Cc]alls and texts\b[^.]*\bbrokerage's own numbers\b/.test(s)),
    { notSetUp, outcome })

  // W3 — the summary says the rule that decides the next number, and only that.
  const free = (a: any) => Math.max(0, a.includedNumbers - a.activeNumbers)
  const ownSum = summaryOf(ownHtml), leadSum = summaryOf(leadHtml), limitSum = summaryOf(limitHtml), pricedSum = summaryOf(pricedHtml)
  check("W3 POSITIVE CONTROL — the refusal finder flags the old summary (\"… no price set, so none can be bought. No monthly telephone spending cap is set, so a paid number is refused.\")",
    REFUSAL.test("0 of 100 included numbers in use. Numbers beyond those have no price set, so none can be bought. No monthly telephone spending cap is set, so a paid number is refused."))
  check("W3 NEGATIVE (red at base: a card reading \"you cannot get a number\" beside \"0 of 100 included\") — while the door says the next number is free, the summary leads with how many can be added (the finance seat: \"You can add N\"; others: \"N more … included\") and says no refusal",
    FREE.allowance.next?.paid === false && FREE.allowance.next?.allowed === true
      && new RegExp(`^You can add ${free(FREE.allowance)} more numbers? at no extra cost\\b`).test(ownSum) && !REFUSAL.test(ownSum)
      && new RegExp(`^${free(FREE.allowance)} more numbers? (?:is|are) included at no extra cost\\b`).test(leadSum) && !/\bYou can add\b/.test(leadSum) && !REFUSAL.test(leadSum),
    { next: FREE.allowance.next, ownSum, leadSum })
  check("W3 POSITIVE (holds on both trees) — once the plan's numbers are all in use the summary says the door's refusal: no price → none can be bought; a price and no cap → a paid number is refused",
    LIMIT_NOPRICE.allowance.next?.allowed === false && /\bnone can be bought\b/.test(limitSum)
      && LIMIT_PRICED.allowance.next?.capRequired === true && /\$3\.00 a month\b/.test(pricedSum) && /\bno monthly telephone spending cap is set\b/i.test(pricedSum) && /\brefused\b/.test(pricedSum),
    { limitSum, pricedSum })
  const OVER = await load("lib/billing/phone-plan.ts")
  const over = fn(OVER, "numberOverageSentence")
  check("W3 NEGATIVE (red at base: \"no price set\" with no next step) — the no-price sentence says who sets the price (platform support), on both pages; the priced one is unchanged",
    !!over && /\bno price set\b/.test(over(null)) && /\bplatform support\b/i.test(over(null)) && /\bplatform support\b/i.test(limitSum) && over(300) === "Each number beyond those is $3.00 a month.",
    over ? { null: over(null), limitSum } : absent("numberOverageSentence"))

  // W4 — the cap sits where it decides something.
  const CAP_INPUT = /<input[^>]*id="telephone-spend-cap"/
  check("W4 POSITIVE CONTROL — the closed view drops a field held in a disclosure, and keeps one shown open",
    !CAP_INPUT.test(closedView('<details><summary>Cap</summary><input id="telephone-spend-cap"/></details>')) && CAP_INPUT.test(closedView('<div><input id="telephone-spend-cap"/></div>')))
  check("W4 NEGATIVE (red at base: the cap form sat open beside \"0 of 100 included\") — while the next number is free the cap is behind one disclosure (still settable), and once a paid, priced number needs it, it shows open",
    own?.telephone?.capApplies === false && CAP_INPUT.test(ownHtml) && !CAP_INPUT.test(closedView(ownHtml)) && /data-testid="telephone-cap-later"/.test(ownHtml)
      && ownPriced?.telephone?.capApplies === true && CAP_INPUT.test(closedView(pricedHtml)),
    { freeApplies: own?.telephone?.capApplies, freeOpen: CAP_INPUT.test(closedView(ownHtml)), pricedApplies: ownPriced?.telephone?.capApplies, pricedOpen: CAP_INPUT.test(closedView(pricedHtml)) })

  // W5 — one primary at rest.
  check("W5 POSITIVE CONTROL — the fill finder sees the old filled \"Save cap\" and row link, and not an outlined one",
    filledControls('<button type="submit" class="inline-flex rounded-md bg-vip-midnight px-3">Save cap</button><a class="rounded-md bg-vip-midnight" href="/x">Go to phone settings</a><button class="border border-vip-ink/60 bg-white">Create website</button>').length === 2)
  const ownFilled = filledControls(closedView(ownHtml))
  check("W5 NEGATIVE (red at base: four filled buttons competing) — on the board at rest (no form open, no domain proof pending) the finance seat sees ONE filled control, and it is \"Pick your main number\"",
    ownFilled.length === 1 && ownFilled[0] === "Pick your main number", ownFilled)

  // W6 — one destination, one name; drawn only for the seat the door admits.
  const mainLine = (b: any) => (b?.lines ?? []).find((l: any) => l.owner === "tenant" && l.channel === "telephone")
  const mainHref = String(mainLine(own)?.nextHref ?? "").replace(/&/g, "&amp;")
  const linksTo = (s: string, href: string) => [...closedView(s).matchAll(new RegExp(`<a\\b[^>]*href="${esc(href)}"[^>]*>([\\s\\S]*?)<\\/a>`, "g"))].map((m) => visible(m[1]))
  const ownMainLinks = mainHref ? linksTo(ownHtml, mainHref) : []
  check("W6 POSITIVE CONTROL — the main number is not answering, so the board links to its step (the finder sees the hero's link)",
    mainLine(own)?.state !== "live" && ownMainLinks.length >= 1, { line: mainLine(own)?.state, links: ownMainLinks })
  // PIN MOVED (wave 159 round QZ, lane WG) — same rule: every link to the main number's step carries the one name "Pick your main
  // number". It asked for two such links (the hero's and the Brokerage card's); lane WG made the hero the ONE place the action is
  // offered (one button per action), so the count is one or more, every one of them so named.
  check("W6 NEGATIVE (red at base: \"Pick your main number\" in the hero and \"Go to phone settings\" on the Brokerage card, one destination) — every link to the main number's step carries the one name \"Pick your main number\"",
    ownMainLinks.length >= 1 && ownMainLinks.every((t) => t === "Pick your main number"), ownMainLinks)
  check("W6 NEGATIVE (red at base: the gold button was drawn for every viewer) — the gold \"Pick your main number\" is drawn only for the seat the purchase door admits (board.canSetCap); a team lead, who requests a number, is not shown it",
    own?.canSetCap === true && lead?.canSetCap === false && filledControls(closedView(leadHtml)).every((t) => t !== "Pick your main number") && !/Pick your main number/.test(visible(between(leadHtml, "<header", "</header>"))),
    { leadFilled: filledControls(closedView(leadHtml)) })

  // W7 — the texting step is an action; who acts is said apart from it, and is the seat the door admits.
  const textingSec = between(ownHtml, 'aria-labelledby="texting"', "</section>")
  const regLinks = [...textingSec.matchAll(new RegExp(`<a\\b[^>]*href="${esc(regPath.replace(/&/g, "&amp;"))}"[^>]*>([\\s\\S]*?)<\\/a>`, "g"))].map((m) => visible(m[1]))
  const holderOf = (s: string, words: string) => { const i = s.indexOf(words); if (i < 0) return ""; const open = s.lastIndexOf("<p", i); const close = s.indexOf("</p>", i); return open < 0 || close < 0 ? "" : s.slice(open, close) }
  const whoHolder = holderOf(textingSec, "Who acts next")
  check("W7 POSITIVE CONTROL — the person-in-link finder flags the old line (\"Next step: Compliance officer or brokerage owner Complete business registration\" — one element) and passes a bare action",
    PERSON_WORDS.test("Compliance officer or brokerage owner Complete business registration") && !PERSON_WORDS.test("Complete business registration"))
  check("W7 NEGATIVE (red at base: the person and the action ran together in one \"Next step:\" line) — the registration step is a link that names only the action, and who acts is its own line, holding no link",
    regLinks.length === 1 && !PERSON_WORDS.test(regLinks[0]) && !!whoHolder && /Who acts next:/.test(visible(whoHolder)) && !/<a\b/.test(whoHolder) && visible(whoHolder).includes(tenantStepOwner),
    { regLinks, who: visible(whoHolder) })
  // THE RULE: the business-registration door (app/actions/settings/business-registration.ts gate) admits the finance seat —
  // resolveBrokerageFinanceAdmin over BROKERAGE_FINANCE_ADMIN_USER_TYPES. The phrase names that seat's roles and nobody it refuses.
  const gate = code("app/actions/settings/business-registration.ts")
  const RU = await load("lib/auth/resolve-user-role.ts")
  const financeRoles: string[] = RU.BROKERAGE_FINANCE_ADMIN_USER_TYPES instanceof Set ? [...RU.BROKERAGE_FINANCE_ADMIN_USER_TYPES] : []
  const ROLE_WORD: Record<string, RegExp> = { broker_owner: /\bowner\b/i, broker: /\bbroker\b/i, broker_admin: /\badmin\b/i, admin: /\badmin\b/i }
  check("W7 POSITIVE CONTROL — the business-registration door still gates on the finance seat, and the seat's roles are read (and leave the compliance officer out)",
    /resolveBrokerageFinanceAdmin\(/.test(gate) && financeRoles.length > 0 && !financeRoles.includes("compliance_officer") && financeRoles.includes("broker_owner"),
    financeRoles.length ? { financeRoles } : absent(`BROKERAGE_FINANCE_ADMIN_USER_TYPES ${RU.__err ?? ""}`))
  check("W7 NEGATIVE (red at base: \"Compliance officer or brokerage owner\", a seat the door refuses) — who acts next on the registration names the finance seat's roles and never the compliance officer, on every step-owner phrase of the texting view",
    !!tenantStepOwner && financeRoles.filter((r) => ROLE_WORD[r]).every((r) => ROLE_WORD[r].test(tenantStepOwner)) && !/compliance/i.test(tenantStepOwner)
      && ![...psl.matchAll(/stepOwner:[^\n]*/g)].some((m) => /compliance/i.test(m[0])),
    { tenantStepOwner, stepOwnerLines: [...psl.matchAll(/stepOwner:[^\n]*/g)].map((m) => m[0].slice(0, 200)) })

  // W8 — the main number first, once; nothing hidden or disabled.
  const ORDER = /data-testid="presence-order"/
  const firstGroupAt = (s: string) => { const m = /<h2 id="presence-(?:location|team|agent)"/.exec(s); return m ? m.index : -1 }
  const rowBuyLinks = (s: string) => [...closedView(s).matchAll(/<a\b[^>]*>Add a number<\/a>/g)].map((m) => m[0])
  const expectedBuys = (own?.lines ?? []).filter((l: any) => l.owner !== "tenant" && l.channel === "telephone" && l.state !== "live" && (l.actions ?? []).includes("buy_number")).length
  check("W8 POSITIVE CONTROL — the order-note finder counts a specimen, and the board's own lines hold office/team/agent numbers to buy",
    count('<p data-testid="presence-order">x</p>', ORDER) === 1 && expectedBuys > 0, { expectedBuys })
  check("W8 NEGATIVE (red at base: a dozen identical \"Add a number\" with no priority while the main number is missing) — while the main number is not answering, one note puts it first, said once, above the first office/team/agent list",
    count(ownHtml, ORDER) === 1 && ownHtml.search(ORDER) > -1 && firstGroupAt(ownHtml) > ownHtml.search(ORDER),
    { notes: count(ownHtml, ORDER), noteAt: ownHtml.search(ORDER), firstGroupAt: firstGroupAt(ownHtml) })
  check("W8 POSITIVE (lane WA's T5 kept) — and nothing is hidden or disabled for it: every office/team/agent \"Add a number\" is still in sight and none is disabled; the note goes once the main number answers, and is not shown to a seat that cannot pick it",
    rowBuyLinks(ownHtml).length === expectedBuys && rowBuyLinks(ownHtml).every((a) => !/\b(?:disabled|aria-disabled)\b/.test(a)) && count(mainHtml, ORDER) === 0 && mainLine(ownMain)?.state === "live" && count(leadHtml, ORDER) === 0,
    { links: rowBuyLinks(ownHtml).length, expectedBuys, mainLive: mainLine(ownMain)?.state, mainNotes: count(mainHtml, ORDER), leadNotes: count(leadHtml, ORDER) })

  // W9 — the brokerage named once in the header.
  const headerText = (s: string) => visible(between(s, "<header", "</header>"))
  check("W9 POSITIVE CONTROL — the name counter sees the old header twice (\"Settings · Harbor Test Realty\" … \"Harbor Test Realty's websites …\")",
    count(visible("<header><p>Settings · Harbor Test Realty</p><h1>Website and telephone</h1><p>Harbor Test Realty's websites, numbers and domains</p></header>"), /Harbor Test Realty/) === 2)
  check("W9 NEGATIVE (red at base: the brokerage named in the eyebrow and again in the hero sentence) — the header names the brokerage once, beside \"Settings\"",
    count(headerText(ownHtml), new RegExp(esc(own?.brokerageName ?? "Harbor Test Realty"))) === 1 && /Settings · Harbor Test Realty/.test(headerText(ownHtml)), headerText(ownHtml))

  // W10 — carriers' terms in plain words.
  check("W10 POSITIVE CONTROL — the jargon finder flags \"(A2P 10DLC)\", \"port yours\", \"STIR/SHAKEN\" and \"Platform-managed\"",
    ["Carriers require it (A2P 10DLC)", "pick a local number or port yours", "Caller ID verification (STIR/SHAKEN)", "Platform-managed"].every((s) => JARGON.test(s)))
  check("W10 NEGATIVE (red at base: \"(A2P 10DLC)\", \"port yours\" and the state \"Restricted\" on the board) — the board says none of the carriers' terms, and the texting state says what is held back",
    !!restrictedLabel && restrictedLabel !== "Restricted" && /\btext/i.test(restrictedLabel) && !JARGON.test(visible(ownHtml)) && !JARGON.test(numberBlocker) && visible(ownHtml).includes(restrictedLabel),
    { restrictedLabel, numberBlocker, jargon: JARGON.exec(visible(ownHtml))?.[0] ?? null })

  // W11 — the secondary buttons read as controls.
  const SECONDARY = /<button\b[^>]*class="([^"]*)"[^>]*>(?:Create website|Request a number|Add a domain)<\/button>/g
  const secondary = [...ownHtml.matchAll(SECONDARY), ...leadHtml.matchAll(SECONDARY)].map((m) => m[1])
  const faint = (c: string) => !/\bborder\b/.test(c) || /\bborder-vip-sand\b/.test(c) || !/\bborder-vip-ink\b/.test(c)
  check("W11 POSITIVE CONTROL — the faint-border finder flags the old ghost button (\"border border-vip-sand\")",
    faint("inline-flex min-h-9 items-center rounded-md border border-vip-sand px-3 text-xs font-medium text-vip-ink hover:border-vip-blue disabled:opacity-50"))
  check("W11 NEGATIVE (red at base: \"Create website\" drawn with the sand rule, near-invisible) — every secondary button on the board is bordered in ink, not sand",
    secondary.length > 0 && secondary.every((c) => !faint(c)), secondary)

  // ═══ V. PHONE & ISA VOICE ═════════════════════════════════════════════════════════════════════════════════════════════
  section("V · admin-phone-settings: one title, one voice heading, whole labels, one exclusive search choice, the full test list")
  const PC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const Client = PC.PhoneSettingsClient
  const settings = { autoProvisionPhoneNumbers: false, defaultIsaVoiceId: null, twilioSubaccountSid: null, brokerageName: "Harbor Test Realty", canChangeSettings: true }
  const allowanceOf = (p: { included: number; active: number; overage: number | null }) => {
    const v = judge ? judge({ activeNumbers: p.active, includedNumbers: p.included, overageNumberCents: p.overage, capCents: null }) : { paid: false, allowed: true, reason: null }
    return { tier: "brokerage", activeNumbers: p.active, includedNumbers: p.included, maxNumbers: null, nextBilling: v.paid ? "overage" : "included",
      nextMonthlyOverageCents: v.paid ? p.overage : 0, overageNumberCents: p.overage, canAddNumber: !!v.allowed, ...(v.allowed ? {} : { capReason: v.reason ?? "refused" }) }
  }
  const FREE_A = allowanceOf({ included: 100, active: 0, overage: null }), LIMIT_A = allowanceOf({ included: 5, active: 5, overage: null })
  const page = (a: any) => (Client ? render(h(Client, { initialSettings: settings, genericVoices: VOICES, allowanceStatus: a, isaVoiceConsent: null })) : "")
  const freePage = page(FREE_A), limitPage = page(LIMIT_A)
  const step = (s: string, n: number) => between(s, `aria-label="Step ${n}`, `aria-label="Step ${n + 1}`)
  const step1 = step(freePage, 1), step4 = between(freePage, 'aria-label="Step 4', 'data-testid="ai-call-checks"')
  check("V0 POSITIVE CONTROL — Phone & ISA Voice renders, and steps 1 and 4 are found",
    !!step1 && /Find local numbers/.test(step1) && !!step4 && /Choose the AI calling voice/.test(step4), Client ? visible(step4).slice(0, 200) : absent(`PhoneSettingsClient ${PC.__err ?? ""}`))

  // V1 — one visible page title (the shell's top bar prints it; the page's own H1 stays for screen readers and the outline).
  const adminPage = code("app/dashboard/admin/phone-settings/page.tsx")
  const h1 = /<h1\b([^>]*)>([\s\S]*?)<\/h1>/.exec(adminPage)
  const shown = (attrs: string) => !/className="[^"]*\bsr-only\b/.test(attrs)
  check("V1 POSITIVE CONTROL — the finder reads the old heading as shown",
    shown(' className="text-2xl font-bold flex items-center gap-2"') && !shown(' className="sr-only"'))
  check("V1 NEGATIVE (red at base: \"Phone & ISA Voice\" printed by the top bar and again directly under it) — the page's own H1 is kept for screen readers and not printed a second time",
    !!h1 && !shown(h1[1]) && /Phone &amp; ISA Voice/.test(h1[2]), h1 ? h1[1] : "no h1")

  // V2 — one heading for the voice step.
  check("V2 POSITIVE CONTROL — the title counter sees a card title", count('<div data-slot="card-title">Default AI calling voice</div>', /data-slot="card-title"/) === 1)
  check("V2 NEGATIVE (red at base: \"Choose the AI calling voice\" and, directly under it, \"Default AI calling voice\") — the voice step has ONE heading",
    count(step4, /data-slot="card-title"/) === 0 && count(visible(step4), /Choose the AI calling voice/) === 1, { cardTitles: count(step4, /data-slot="card-title"/) })

  // V3 — "Use this voice" whole at every width.
  const CUT = /class="[^"]*\bsm:hidden\b[^"]*"|class="[^"]*\bhidden sm:inline\b[^"]*"/
  const useButtons = [...step4.matchAll(/<button\b[^>]*aria-label="Use [^"]+ as the AI calling voice"[^>]*>([\s\S]*?)<\/button>/g)].map((m) => ({ text: visible(m[1]), inner: m[1] }))
  check("V3 POSITIVE CONTROL — the finder flags the old 390 label (\"Use\" below sm, \"Use this voice\" above)",
    CUT.test('<span class="sm:hidden">Use</span><span class="hidden sm:inline">Use this voice</span>'))
  check("V3 NEGATIVE (red at base: a bare \"Use\" at 390) — every voice's button says \"Use this voice\" at every width, and the rows wrap rather than cut it",
    useButtons.length > 0 && useButtons.every((b) => b.text === "Use this voice" && !CUT.test(b.inner)) && !CUT.test(step4) && /<li\b[^>]*class="[^"]*\bflex-wrap\b/.test(step4),
    useButtons.map((b) => b.inner.slice(0, 120)))

  // V4 — the number search is one exclusive choice.
  const inputFor = (s: string, words: string) => { const i = s.indexOf(words); if (i < 0) return ""; const at = s.lastIndexOf("<input", i); return at < 0 ? "" : /<input\b[^>]*>/.exec(s.slice(at))?.[0] ?? "" }
  const exclusive = (s: string) => {
    const exact = inputFor(s, "Exact area code only"), toll = inputFor(s, "toll-free numbers")
    const nameOf = (x: string) => /\bname="([^"]+)"/.exec(x)?.[1] ?? null
    return !!exact && !!toll && /type="radio"/.test(exact) && /type="radio"/.test(toll) && !!nameOf(exact) && nameOf(exact) === nameOf(toll)
  }
  check("V4 POSITIVE CONTROL — the finder reads the old pair as NOT exclusive (two checkboxes, both tickable) and a shared radio group as exclusive",
    !exclusive('<label><input type="checkbox" data-testid="exact-area-code-only"/>Exact area code only — no nearby or toll-free numbers</label><label><input type="checkbox"/>Also show toll-free numbers</label>')
      && exclusive('<label><input type="radio" name="k"/>Local and toll-free numbers</label><label><input type="radio" name="k"/>Exact area code only</label>'))
  check("V4 NEGATIVE (red at base: \"Exact area code only — no … toll-free numbers\" and \"Also show toll-free numbers\" both tickable) — the search's options are ONE radio group, so no two can contradict each other",
    exclusive(step1) && count(between(step1, 'data-testid="number-search-kind"', "</fieldset>") || step1, /type="checkbox"/) === 0,
    { exact: inputFor(step1, "Exact area code only"), toll: inputFor(step1, "toll-free numbers") })

  // V5 — the no-price sentence where the next number is beyond the plan.
  // PIN MOVED (wave 159 round QZ, lane WG) — same rule: at the plan's included count the page says none can be bought; while the
  // next number is included, step 1 says no refusal. The plan line was read by its old class (12px grey); lane WG set helper text
  // at 14px and draws the line only where it decides something (the next number beyond the plan) — while the next number is
  // included, the badges say it ("N of M included in use", "Next number: included"). So the line is found by its own testid (or the
  // old class), and the included state is read from the step's own words.
  const planLine = (s: string) => visible(/<p\b[^>]*(?:data-testid="number-plan-line"|class="text-xs text-muted-foreground")[^>]*>Numbers inside your plan are included\.([\s\S]*?)<\/p>/.exec(s)?.[1] ?? "")
  check("V5 POSITIVE (holds on both trees) — at the plan's included count (the door: next number paid, no price), the page says no price is set and none can be bought",
    LIMIT_A.nextBilling === "overage" && /\bnone can be bought\b/.test(planLine(limitPage)), planLine(limitPage))
  check("V5 NEGATIVE (red at base: \"no price set, so none can be bought\" beside \"0 of 100 included in use\") — while the next number is included the plan line says no refusal",
    FREE_A.nextBilling === "included" && /Next number: included/.test(visible(step1)) && !REFUSAL.test(planLine(freePage)) && !REFUSAL.test(visible(step1)), planLine(freePage) || visible(step1).slice(0, 200))

  // V6 — the test card lists everything the test waits for: the readiness rule's own list.
  const A2 = await load("lib/voice/a2p-registration.ts")
  const assess = fn(A2, "assessPhoneTestReadiness")
  // FIXTURE MOVED (wave 160 F6 review, citing the integrator's ruling that an approved campaign covers a local number only once
  // that number is in its sender pool): the approved line now carries its Twilio record and the pool that holds it.
  const local = [{ phone_number: "+15125550100", twilio_number_sid: "PN-we-local" }], toll = [{ phone_number: "+18885550100" }]
  const NONE = {}, LOCAL_OK = { campaign_sid: "CM1", campaign_status: "VERIFIED", attached_number_sids: ["PN-we-local"] }, BOTH_OK = { ...LOCAL_OK, tollfree_status: "TWILIO_APPROVED" }
  const r0 = assess ? assess(NONE, []) : null, rLocal = assess ? assess(LOCAL_OK, []) : null, rBoth = assess ? assess(BOTH_OK, []) : null
  const PT = await load("app/dashboard/admin/phone-settings/phone-test-card.tsx")
  const Outstanding = PT.PhoneTestOutstanding
  const listed = (r: any) => (Outstanding && r ? [...render(h(Outstanding, { readiness: { ...r, numbers: [] } })).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => visible(m[1])) : [])
  check("V6 POSITIVE CONTROL — the readiness rule still refuses: no number is not ready, and a local number with nothing approved is not ready (the lane reason still names 10dlc)",
    !!assess && r0?.ready === false && assess(NONE, local).ready === false && /10dlc/.test(String(assess(NONE, local).reason)) && assess(BOTH_OK, local).ready === true,
    assess ? { r0, withLocal: assess(NONE, local) } : absent(`assessPhoneTestReadiness ${A2.__err ?? ""}`))
  const regItem = (s: string) => /\bregist|\bverification\b/i.test(s)
  check("V6 NEGATIVE (red at base: the card listed only the missing number while the test also waits for the registration approval) — with no number, the card lists the number AND, whenever a number would still be refused, its registration approval; once every lane is approved, only the number",
    !!Outstanding && listed(r0).length >= 2 && listed(r0).some((s) => /\bphone number\b/i.test(s)) && (assess(NONE, local).ready || listed(r0).some(regItem))
      && (assess(LOCAL_OK, toll).ready || listed(rLocal).some(regItem)) && assess(BOTH_OK, local).ready && assess(BOTH_OK, toll).ready && listed(rBoth).length === 1 && !listed(rBoth).some(regItem),
    { none: listed(r0), localApproved: listed(rLocal), both: listed(rBoth), err: PT.__err })
  check("V6 NEGATIVE — with numbers, every lane the test waits for is listed (one item per blocked lane)",
    !!assess && (() => { const r = assess(NONE, [...local, ...toll]); return r.lanes.filter((l: any) => !l.registered).length === (r.outstanding ?? []).length && (r.outstanding ?? []).length === 2 })(),
    assess ? assess(NONE, [...local, ...toll]).outstanding : null)

  // V7 — one filled button in the pick panel.
  const step1Filled = filledControls(step1)
  check("V7 POSITIVE CONTROL — the fill finder sees the old filled \"Pick a local number\" beside \"Find local numbers\"",
    filledControls('<button data-slot="button" class="inline-flex bg-primary text-primary-foreground">Pick a local number</button><button data-slot="button" class="bg-primary">Find local numbers</button>').length === 2)
  check("V7 NEGATIVE (red at base: the selected path drawn as a second primary button) — step 1 has ONE filled button, the search itself; pick or port is a pressed/unpressed choice",
    // PIN MOVED (wave 159 round QZ, lane WI) — same rule: porting stays the unpressed second path; its tab says "move".
    step1Filled.length === 1 && step1Filled[0] === "Find local numbers" && /aria-pressed="true"[^>]*>Pick a local number/.test(step1) && /aria-pressed="false"[^>]*>Move my number instead/.test(step1),
    step1Filled)

  // V8 — plain words for carriers' and platform terms.
  const checksText = visible(between(freePage, 'data-testid="ai-call-checks"', "</ul>"))
  const credLabels = /CRED_TIER_LABEL[^=]*=\s*\{([\s\S]*?)\}/.exec(adminPage)?.[1] ?? ""
  const byoDesc = visible(/<CardDescription[^>]*>([\s\S]*?)<\/CardDescription>/.exec(byo)?.[1] ?? "")
  const AC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const a2pHtml = typeof AC.A2pRegistrationCard === "function" ? render(h(AC.A2pRegistrationCard)) : ""
  const jargonIn = { checks: JARGON.exec(checksText)?.[0] ?? null, creds: JARGON.exec(credLabels)?.[0] ?? null, page: JARGON.exec(adminPage.replace(/CRED_TIER_LABEL[^=]*=\s*\{[\s\S]*?\}/, ""))?.[0] ?? null, byo: /platform-managed/i.exec(byoDesc)?.[0] ?? null, a2p: JARGON.exec(visible(a2pHtml))?.[0] ?? null }
  check("V8 POSITIVE CONTROL — the checks list, the bring-your-own card's description and the registration card are all found (rendered or read)",
    !!checksText && !!byoDesc && /\bcarriers?\b/i.test(visible(a2pHtml)) && !!credLabels, { checks: checksText.slice(0, 80), byo: byoDesc.slice(0, 80), a2p: visible(a2pHtml).slice(0, 120) || absent(`A2pRegistrationCard ${AC.__err ?? ""}`) })
  check("V8 NEGATIVE (red at base: \"STIR/SHAKEN\", \"properly attested\", \"Platform-managed\", \"metered\", \"(A2P 10DLC)\" on screen) — the checks, the usage line, the numbers label, the bring-your-own card and the registration card say plain words; the carriers' terms survive only as tooltips",
    Object.values(jargonIn).every((v) => v === null) && /title="Carriers call this STIR\/SHAKEN"/.test(freePage) && /title="Carriers call this A2P 10DLC registration"/.test(a2pHtml),
    jargonIn)

  // ═══ registration ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("R · the chain runs this guard")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return null } })()
  check("R1 NEGATIVE (red at base) — package.json defines test:wave159-we and the guard chain runs it exactly once",
    pkg?.scripts?.["test:wave159-we"] === "tsx scripts/wave159-we-guard.ts" && count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-we(?![\w-])/) === 1,
    { script: pkg?.scripts?.["test:wave159-we"], runs: count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-we(?![\w-])/) })

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_WE_PASS" : "WAVE159_WE_FAIL"}${AT_OTHER_ROOT ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (390/1440), wrapping and border contrast are judged from")
  console.log("  classes and element order, not measured; the board is judged on five fixtures (finance seat and team lead at 0 of 100; the")
  console.log("  finance seat at its plan's limit with and without a price; the main number live), not every role or plan state; \"one filled")
  console.log("  control at rest\" excludes a pending domain proof's Check and the buttons of an open form; the page H1, the numbers label, the")
  console.log("  step-owner phrase, the texting label table and the bring-your-own card's description are read from comment-blanked source")
  console.log("  (server page / server action / non-exported table), not rendered; the shell top bar that prints the title is shared shell")
  console.log("  and is not rendered here; the test card's list is the readiness rule's own, rendered alone, not after a live action call;")
  console.log("  no database, no provider, no live schema.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_WE_FAIL (threw)`); process.exit(1) })
