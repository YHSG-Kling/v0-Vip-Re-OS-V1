/**
 * scripts/wave159-tf-guard.ts (npm run test:wave159-tf)
 *
 * WAVE 159 ROUND QZ, screen pass 6 — FIX LANE TF. The independent reviewer's pass-5 scores (scores-p5/score-S6.md) failed
 * telephone-settings, campaigns-ads, onboarding, communications and intelligence; this guard holds each fix to its RULE,
 * through the product's own exports and its own components rendered with react-dom/server, and — only where a screen is too
 * large to render here (the Ads Manager client) — through comment-blanked source (scripts/strip-comments.ts).
 *
 *   T. TELEPHONE      the intro promises the Connect button only when Connect can start (never "unavailable", never setup
 *                     text); the card on Settings draws no box of its own; ONE number-overage sentence on both phone pages;
 *                     offices, teams and agents are one row each with the ONE required next step.
 *   A. ADS            the status tabs are the cards' badges — they sum to All, Ended has a tab, a campaign on a disconnected
 *                     account is not counted "Live"; spend to the cent; Approve says why it is off; the whole ad copy.
 *   O. ONBOARDING     idle is measured from the start date before any step (a day-1 agent "just started"); the summary's
 *                     parts add up to the whole; each row opens that agent; the progress door is offered once.
 *   C. COMMS          an active enrollment with every step sent reads "Completed" (no Pause / Skip, not "active"); unread tone
 *                     collapses to one line with no duplicate list; Reply is secondary; the page names itself.
 *   I. INTELLIGENCE   two columns; the duplicate exception card is gone; the high-priority cards are marked; one bordered
 *                     "Investigate" link per card; a prediction label that repeats the title says when instead.
 *
 * Every NEGATIVE is red at base (the tree before this lane) and green on the branch; every POSITIVE CONTROL holds on both and
 * proves the finder still sees what it was written for.
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tf-guard.ts
 * At base:        W159TF_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tf-guard.ts
 * Last lines:     N passed, M failed · WAVE159_TF_PASS | WAVE159_TF_FAIL · BLIND SPOTS
 * Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159TF_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

// ── the fake database (reads only; every filter the onboarding page uses) ─────────────────────────────────────────────
type Tables = Record<string, any[]>
function fakeDb(tables: Tables, opts: { user?: any } = {}) {
  const from = (table: string) => {
    const ops: any[] = []
    let single: "single" | "maybe" | null = null, head = false, write = false
    const exec = () => {
      if (write) return { data: null, error: null, count: null }
      let rows = (tables[table] ?? []).map((r) => ({ ...r }))
      for (const [op, col, a] of ops) {
        if (op === "eq") rows = rows.filter((r) => r[col] === a)
        else if (op === "neq") rows = rows.filter((r) => r[col] !== a)
        else if (op === "in") rows = rows.filter((r) => (a as any[]).includes(r[col]))
        else if (op === "is") rows = rows.filter((r) => (r[col] ?? null) === a)
      }
      const lim = ops.find((o) => o[0] === "limit")
      if (lim) rows = rows.slice(0, lim[1])
      if (head) return { data: null, error: null, count: rows.length }
      if (single === "maybe") return rows.length > 1 ? { data: null, error: { message: "multiple rows", code: "PGRST116" } } : { data: rows[0] ?? null, error: null }
      if (single === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not one row", code: "PGRST116" } }
      return { data: rows, error: null, count: rows.length }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        if (prop === "maybeSingle") return () => { single = "maybe"; return b }
        if (prop === "single") return () => { single = "single"; return b }
        return (...args: any[]) => {
          ops.push([prop, ...args])
          if (prop === "select" && args[1]?.head) head = true
          if (["insert", "update", "upsert", "delete"].includes(prop)) write = true
          return b
        }
      },
    })
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: opts.user ?? null }, error: null }) } }
}

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__TF = { React: null as any, db: null as any }
const S = "globalThis.__TF"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const SREF = (name: string, body: string) =>
  `export const ${name} = Object.assign(${body}, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${name}" })`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db } export async function createServerClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "next/headers": `export async function headers(){ return new Map() } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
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
/** Comment-blanked source: a tombstone naming the old shape is not a call site (CLAUDE.md §2). Strings are kept — the copy IS
 *  what several checks judge. */
const code = (p: string) => blankComments(raw(p))
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ")
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const fn = (mod: any, name: string) => (typeof mod?.[name] === "function" ? mod[name] : null)
/** The markup with every <details> block removed — what a person sees before opening anything. */
const closedView = (html: string) => {
  let out = html
  for (let i = 0; i < 50 && /<details\b/.test(out); i++) out = out.replace(/<details\b(?:(?!<details\b)[\s\S])*?<\/details>/, "")
  return out
}
const noop = async () => {}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id(1), U_OWN = id(11), U_A1 = id(12), U_A2 = id(13), A1 = id(21), A2 = id(22)
const DEV = /TWILIO_[A-Z_]{3,}|\/api\/[a-z]/
const UNAVAILABLE = /isn't available|is not available|not available yet|unavailable/i

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE TF GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__TF.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ T. TELEPHONE SETTINGS ════════════════════════════════════════════════════════════════════════════════════════════
  section("T · telephone-settings: one statement of where Connect stands, no nested boxes, one overage sentence, one row per owner")
  {
    check("T0 POSITIVE CONTROL — the finders see an env-var name, an API route and the word \"unavailable\", and pass plain copy",
      DEV.test("set TWILIO_CONNECT_APP_SID") && DEV.test("/api/webhooks/twilio-connect") && UNAVAILABLE.test("Connecting your own Twilio account isn't available yet")
        && !DEV.test("The platform still has to finish connecting Twilio") && !UNAVAILABLE.test("You can connect a Twilio account of your own below"))
    const TT = await load("lib/voice/twilio-tenancy.ts")
    const intro = fn(TT, "phoneConnectionIntro")
    const notReady = intro ? intro({ statusOk: true, scope: "brokerage", connectReady: false }) : absent("phoneConnectionIntro")
    const notReadyAgent = intro ? intro({ statusOk: true, scope: "agent", connectReady: false }) : ""
    const ready = intro ? intro({ statusOk: true, scope: "agent", connectReady: true }) : ""
    // PIN MOVED (wave 159 round QZ, lane WE): the default was named as "the brokerage's platform-managed number" — a number the
    // screen's brokerage did not have. Same rule — the intro NAMES THE DEFAULT — asserted on what the default is: the brokerage's
    // numbers, down to its main number (lib/voice/twilio-tenancy.ts pickTelephoneLine), with no claim that one is in use.
    check("T1 NEGATIVE (red at base: the intro promised \"connect a Twilio account of your own below\" over a notice saying that step is not finished) — while Connect cannot start, the intro promises no button, names the default, and never calls Connect unavailable",
      typeof notReady === "string" && !/connect a Twilio account of your own below/i.test(notReady) && !/connect a Twilio account of your own below/i.test(notReadyAgent)
        && /\bbrokerage's numbers\b[^.]*\bmain number\b/.test(notReady) && /\bbrokerage's numbers\b[^.]*\bmain number\b/.test(notReadyAgent) && !/use the brokerage's platform-managed number/.test(notReady + notReadyAgent)
        && /Other text providers/.test(notReady) && !UNAVAILABLE.test(notReady + notReadyAgent) && !DEV.test(notReady + notReadyAgent),
      { notReady, notReadyAgent })
    check("T1 NEGATIVE — once Connect can start, the intro offers it (\"You can connect a Twilio account of your own below\")",
      /You can connect a Twilio account of your own below/.test(ready) && /your calls and texts/.test(ready), ready)
    const page = code("app/settings/phone/page.tsx")
    check("T2 NEGATIVE (red at base: three hard-coded intros, none reading the Connect state) — the page's intro is that rule, fed whether Connect can start; the card is drawn bare inside the page's own section",
      /phoneConnectionIntro\(\{[^}]*connectReady:\s*telephone\.ok && telephone\.connectConfigured/.test(page) && !/You can connect a Twilio account of your own below/.test(page)
        && /<TelephoneConnectCard[\s\S]{0,400}\bbare\b[\s\S]{0,40}\/>/.test(page),
      page.slice(page.indexOf("Your phone connection"), page.indexOf("Your phone connection") + 500))
    check("T2 POSITIVE (SD A6 kept) — the other text providers still sit behind one disclosure", /<details[\s\S]{0,400}Other text providers — Telnyx or Bandwidth/.test(page))

    const TB = await load("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
    const Card = TB.TelephoneConnectCard
    const view = (extra: any = {}) => ({ owner: "agent", ownerLabel: "Your own account", teamId: null, connected: false, method: null, accountSidLast4: null, revokedAt: null,
      payer: "The brokerage's platform-managed bill", access: "Only you", fromNumber: null, numbers: [], lines: [] /* FIXTURE MOVED (wave 160 F6): the view carries per-line registration */, registration: null, usage: "No calls or texts yet", canManage: true, ...extra })
    const msg = typeof TT.TWILIO_CONNECT_NOT_SET_UP === "string" ? TT.TWILIO_CONNECT_NOT_SET_UP : "The platform still has to finish connecting Twilio."
    const bareHtml = Card ? render(h(Card, { views: [view()], connectConfigured: false, notSetUpMessage: msg, outcome: null, bare: true })) : ""
    check("T3 NEGATIVE (red at base: the column held the card's box, an amber box inside it and a box per account) — on Settings the card draws no box of its own, the not-set-up notice is a ruled line, and the account's billing rows open on demand",
      /data-telephone-connect="bare"/.test(bareHtml) && !/data-slot="card"/.test(bareHtml) && !/bg-amber-50/.test(bareHtml) && /data-telephone-connect="not-set-up"/.test(bareHtml)
        && /<details\b/.test(bareHtml) && !/<details open/.test(bareHtml) && count(visible(bareHtml), /platform still has to finish connecting Twilio/) === 1,
      Card ? bareHtml.slice(0, 500) : absent(`TelephoneConnectCard ${TB.__err ?? ""}`))
    check("T3 NEGATIVE — while Connect cannot start, nothing on the card tells the person to \"Connect a Twilio account\" (no command over the notice)",
      !!Card && !/Connect a Twilio account you already have/.test(visible(bareHtml)) && !/<button[^>]*>Connect your Twilio account/.test(bareHtml), visible(bareHtml).slice(0, 400))
    const boxed = Card ? render(h(Card, { views: [view()], connectConfigured: true, notSetUpMessage: null, outcome: null })) : ""
    check("T4 POSITIVE CONTROL — on the admin page (not bare) with Connect configured, the card is a Card and offers the Connect button",
      /data-slot="card"/.test(boxed) && /<button[^>]*>Connect your Twilio account<\/button>/.test(boxed), boxed.slice(0, 300))
    const connected = Card ? render(h(Card, { views: [view({ connected: true, method: "connect", accountSidLast4: "1234" })], connectConfigured: true, notSetUpMessage: null, outcome: null, bare: true })) : ""
    check("T4 NEGATIVE — a connected account's rows (payer, sender, registration) are open, since they are what the person manages",
      /<details open/.test(connected) && /account ending 1234/.test(visible(connected)), connected.slice(0, 300))
    check("T5 owner ruling — no render of the card calls Connect unavailable or prints developer setup text",
      !!Card && !UNAVAILABLE.test(visible(bareHtml + boxed + connected)) && !DEV.test(visible(bareHtml + boxed + connected)))

    const PP = await load("lib/billing/phone-plan.ts")
    const over = fn(PP, "numberOverageSentence")
    // PIN MOVED (wave 159 round QZ, lane WE): the no-price sentence gained whom to ask (the review: it "exposes internal pricing
    // setup with no next step"). Same rule — ONE sentence from the plan's own price: no price → it says none can be bought; a
    // price → that price, exactly — and it now also names who sets the price. The priced half stays an exact match.
    check("T6 NEGATIVE (red at base: \"beyond that they're metered overage\" on one page, \"no price set, so none can be bought\" on the other) — ONE sentence, read from the plan's overage price",
      !!over && /^Numbers beyond those have no price set\b[^.]*\bnone can be bought\b/.test(over(null)) && /\bplatform support\b/i.test(over(null)) && over(150) === "Each number beyond those is $1.50 a month.",
      over ? [over(null), over(150)] : absent("numberOverageSentence"))
    const psc = code("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
    const OVERAGE_WORDS = /metered overage/
    check("T6 POSITIVE CONTROL — the overage finder sees the old wording", OVERAGE_WORDS.test("Numbers within your plan are included; beyond that they're metered overage."))
    check("T6 NEGATIVE — both phone pages speak that sentence: Phone & ISA Voice twice (search, auto-provision), the Website and telephone board once, from the allowance's own price",
      !OVERAGE_WORDS.test(psc) && count(psc, /numberOverageSentence\(allowance\.overageNumberCents\)/) === 2
        && /numberOverageSentence\(a\.overageNumberCents\)/.test(code("lib/kernel/tenant-creation.ts"))
        && /overageNumberCents:\s*v\.allowance\.overageNumberCents/.test(code("app/actions/phone-provisioning.ts")),
      { metered: OVERAGE_WORDS.test(psc), calls: count(psc, /numberOverageSentence\(/) })

    const TC = await load("lib/kernel/tenant-creation.ts")
    const build = fn(TC, "buildPresenceBoard")
    const facts = {
      brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId: "u-own" },
      offices: [{ id: "off-1", name: "Downtown", officeCode: "DT", status: "active", headUserId: "u-head" }],
      teams: [{ id: "team-1", name: "Bayside Team", publicSlug: null, locationId: "off-1", leadUserId: null }],
      agents: [
        { id: "ag-1", userId: "u-a1", name: "Ava Agent", publicSlug: null, locationId: "off-1", teamId: "team-1" },
        { id: "ag-2", userId: "u-a2", name: "Ben Agent", publicSlug: "ben", locationId: "off-1", teamId: null },
        { id: "ag-3", userId: "u-a3", name: "Cal Agent", publicSlug: "cal", locationId: "off-1", teamId: null },
      ],
      names: { "u-own": "Dana Owner", "u-head": "Hal Head" },
      numbers: [], domains: [], requests: [], allowance: null, capCents: null, officeNumbersSwitchedOn: true,
    }
    const actor = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
    const board = build ? await quiet(() => build(facts, actor)) : null
    const YW = await load("app/components/settings/YourWebsiteCard.tsx")
    const Board = YW.WebsiteTelephoneBoard
    const boardHtml = Board && board?.lines ? render(h(Board, { view: { ok: true, board, texting: null, textingError: null }, beside: null })) : ""
    const agentLines = (who: string) => (board?.lines ?? []).filter((l: any) => l.owner === "agent" && l.ownerName === who)
    // The ONE required step a row should lead with, derived from the board itself (never hard-coded): the first line that is
    // neither live nor the optional domain, and has something to do.
    const expected = (who: string) => agentLines(who).find((l: any) => l.state !== "live" && !(l.channel === "domain" && l.state === "not_set_up") && (l.nextStep || l.actions?.length || l.nextHref))
    const rowOf = (html: string, who: string) => { const at = html.indexOf(`data-presence-row="${who}"`); if (at < 0) return ""; const end = html.indexOf("data-presence-row=", at + 20); return html.slice(at, end < 0 ? undefined : end) }
    check("T7 POSITIVE CONTROL — the board renders on both trees from buildPresenceBoard (it names Ava Agent and the Brokerage)",
      /Ava Agent/.test(visible(boardHtml)) && /Harbor Test Realty/.test(visible(boardHtml)), board?.__threw ?? (Board ? visible(boardHtml).slice(0, 200) : absent(`WebsiteTelephoneBoard ${YW.__err ?? ""}`)))
    check("T8 NEGATIVE (red at base: twelve full cards, each repeating every line's next step) — offices, teams and agents are ONE row each in one list, not a card per owner",
      /data-presence-rows="agent"/.test(boardHtml) && /data-presence-rows="team"/.test(boardHtml) && /data-presence-rows="location"/.test(boardHtml)
        && count(boardHtml, /<article\b/) === new Set((board?.lines ?? []).filter((l: any) => l.owner === "tenant").map((l: any) => l.ownerId)).size,
      { articles: count(boardHtml, /<article\b/), rows: count(boardHtml, /data-presence-row="/) })
    // PIN MOVED (wave 159 round QZ, lane WI) — same rule: one lead line per row, the first gap that is not the domain. An agent's
    // gaps all have a fallback, so the line leads "Optional:" instead of "Next step:".
    const rows = ["Ava Agent", "Ben Agent", "Cal Agent"].map((who) => {
      const row = closedView(rowOf(boardHtml, who)), e = expected(who)
      return { who, steps: count(visible(row), /(?:Next step|Optional):/), leads: e ? visible(row).includes(`Optional: ${e.nextStep ?? e.status}`) : /Everything required is set up/.test(visible(row)), channel: e?.channel ?? null }
    })
    check("T8 NEGATIVE — before anything is opened, each agent's row shows exactly ONE next step, the required one (never the optional domain); the rest sits under that row's Details",
      rows.every((r) => r.steps <= 1 && r.leads && r.channel !== "domain") && rows.some((r) => r.steps === 1), rows)
    check("T8 NEGATIVE — and nothing is lost: every line's next step is still in that row's markup (inside its Details)",
      ["Ava Agent", "Ben Agent"].every((who) => agentLines(who).filter((l: any) => l.nextStep).every((l: any) => visible(rowOf(boardHtml, who)).includes(l.nextStep))),
      ["Ava Agent", "Ben Agent"].map((who) => agentLines(who).map((l: any) => `${l.channel}:${l.state}`)))
    const strip = code("app/components/settings/SettingsSidebar.tsx")
    check("T9 POSITIVE (NOT A DEFECT evidence for \"the settings tab strip is cut off at AI\") — the phone strip scrolls sideways, fades at its edge and centres the lit section",
      /overflow-x-auto/.test(strip) && /mask-image:linear-gradient\(to_right/.test(strip) && /strip\.scrollLeft\s*=/.test(strip))
  }

  // ═══ A. ADS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · campaigns-ads: tabs that are the cards' badges and sum to All, spend to the cent, the reason Approve is off, full copy")
  {
    const AT = await load("lib/ads/ad-creator-types.ts")
    const tabs = fn(AT, "adCampaignStatusTabs"), key = fn(AT, "adCampaignFilterKey"), spend = fn(AT, "adSpendLabel")
    const notice = fn(AT, "adCampaignAccountNotice"), cta = fn(AT, "adCallToActionLabel")
    check("A0 POSITIVE CONTROL — the rule the tabs follow: a live campaign on an account that is not connected carries the badge \"Account disconnected\"; on a confirmed account it carries none",
      notice?.({ status: "live", platform: "meta", accountTruth: "not_configured", lastResultAt: null })?.badge === "Account disconnected"
        && notice?.({ status: "live", platform: "meta", accountTruth: "confirmed", lastResultAt: null }) === null)
    check("A0 POSITIVE CONTROL (the CTA label formatter, lane TF's shared piece) — provider tokens read as words, plain text passes through",
      cta?.("SIGN_UP") === "Sign up" && cta?.("LEARN_MORE") === "Learn more" && cta?.("Book a tour") === "Book a tour" && cta?.(null) === null,
      cta ? [cta("SIGN_UP"), cta("LEARN_MORE")] : absent("adCallToActionLabel"))
    // The reviewed screen: All (5) over Draft 1 + Live 2 + Paused 1 + an Ended campaign with no tab, Meta not connected.
    const reviewed = [
      { status: "draft", platform: "meta", accountTruth: "not_configured" },
      { status: "live", platform: "meta", accountTruth: "not_configured" },
      { status: "live", platform: "meta", accountTruth: "not_configured" },
      { status: "paused", platform: "meta", accountTruth: "not_configured" },
      { status: "ended", platform: "meta", accountTruth: "not_configured" },
    ]
    const t = tabs ? tabs(reviewed, "all") : null
    const by = (k: string) => t?.find((x: any) => x.key === k)
    const sumParts = (t ?? []).filter((x: any) => x.key !== "all").reduce((n: number, x: any) => n + x.count, 0)
    check("A1 NEGATIVE (red at base: \"All (5)\" over tabs adding to 4, and no Ended tab) — every campaign is in exactly one tab, so the tabs add up to All, and Ended has its own",
      !!t && by("all")?.count === 5 && sumParts === 5 && by("ended")?.count === 1 && by("ended")?.label === "Ended" && by("draft")?.count === 1,
      t ?? absent("adCampaignStatusTabs"))
    check("A2 NEGATIVE (red at base: \"Live (2)\" counted two cards marked \"Account disconnected\") — a campaign whose account is not connected is counted under the badge its card shows, never as Live",
      !!t && !by("live") && by("account_disconnected")?.count === 3 && by("account_disconnected")?.label === "Account disconnected"
        && key?.({ status: "live", platform: "meta", accountTruth: "saved_unconfirmed" }) === "account_unconfirmed",
      t)
    const ok = tabs ? tabs([{ status: "live", platform: "meta", accountTruth: "confirmed" }, { status: "paused", platform: "google", accountTruth: "confirmed" }, { status: "approved", platform: "meta", accountTruth: "confirmed" }], "ended") : null
    check("A2 NEGATIVE — on a confirmed account a running campaign is Live; empty tabs are left out, except the one selected",
      !!ok && ok.find((x: any) => x.key === "live")?.count === 1 && ok.find((x: any) => x.key === "paused")?.count === 1 && ok.find((x: any) => x.key === "ended")?.count === 0 && !ok.find((x: any) => x.key === "draft"),
      ok)
    check("A3 NEGATIVE (red at base: \"$207.9 spent\") — spend is to the cent, in the KPI row's own format",
      spend?.(207.9) === "$207.90" && spend?.(1234.5) === "$1,234.50" && spend?.(null) === "$0.00", spend ? [spend(207.9), spend(1234.5)] : absent("adSpendLabel"))
    const cl = code("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    check("A4 NEGATIVE — the Ads Manager draws its tabs, its filter and its spend from those rules (no per-status count of its own, no bare toLocaleString spend)",
      /adCampaignStatusTabs\(/.test(cl) && /filterKeyOf\(c\) !== statusFilter/.test(cl) && /\{adSpendLabel\(campaignSpend\)\} spent/.test(cl)
        && !/toLocaleString\(\)\} spent/.test(cl) && !/c\.status === "draft"\)\.length/.test(cl),
      { tabs: /adCampaignStatusTabs\(/.test(cl), spend: /adSpendLabel\(/.test(cl) })
    check("A5 NEGATIVE (red at base: a disabled Approve with a hover-only reason) — the reason is on the screen, tied to the button",
      /data-approve-reason/.test(cl) && /Approve is off until one of the variations below is approved/.test(cl) && /aria-describedby=\{!hasApprovedCreatives \? `approve-why-\$\{campaign\.id\}`/.test(cl) && !/title=\{!hasApprovedCreatives/.test(cl))
    const copyAt = cl.indexOf("{creative.primary_text}")
    check("A6 NEGATIVE (red at base: approved copy cut at two lines) — the whole ad copy is shown",
      copyAt > 0 && !/line-clamp/.test(cl.slice(copyAt - 220, copyAt)), cl.slice(copyAt - 220, copyAt))
    check("A7 NEGATIVE (red at base: variations in a fixed 3-column grid leaving the right third empty; a tab alone on a second row at 390) — variations fill the width and the tabs are an even grid on a phone",
      /grid-cols-\[repeat\(auto-fit,minmax\(min\(100%,18rem\),1fr\)\)\]/.test(cl) && /<TabsList className="grid h-auto w-full grid-cols-2/.test(cl))
    check("A8 POSITIVE CONTROL — the launch path is untouched: a platform counts as connected only on a CONFIRMED connection, and Launch still goes through launchAdCampaign (its server-side precheck)",
      /connected: truth === "confirmed"/.test(cl) && /await launchAdCampaign\(userId, campaignId, brokerageId\)/.test(cl))

    // The Ads Manager itself, rendered (the same seams scripts/wave159-sf-guard.ts uses): the reviewed screen's five campaigns,
    // Meta not connected.
    const AD = await load("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const Client = AD.AdsDashboardClient
    const LONG = "Thinking of selling in the spring? Join our free seminar on pricing, staging and timing — we walk through three recent sales on your street and what moved them. Seats are limited, so reserve yours today."
    const camp = (n: number, status: string, variations: any[] = []) => ({ id: `c${n}`, campaign_name: `Campaign ${n}`, platform: "facebook", objective: "leads", status, daily_budget: 25, lifetime_budget: null,
      start_date: null, end_date: null, targeting_config: null, created_at: "2026-11-01T00:00:00Z", ad_creative_variations: variations })
    const variation = (id: string, approval_status: string) => ({ id, variation_name: "A", headline: "Spring seller seminar", primary_text: LONG, description: null, call_to_action: "SIGN_UP", media_asset_url: null, destination_url: null, approval_status })
    const five = [camp(1, "draft", [variation("v1", "pending")]), camp(2, "live", [variation("v2", "approved")]), camp(3, "live"), camp(4, "paused"), camp(5, "ended")]
    const truth = Object.fromEntries(five.map((c) => [c.id, "not_configured"]))
    const perf = [{ id: "p1", ad_campaign_id: "c2", creative_variation_id: null, impressions: 1200, clicks: 30, ctr: 2.5, spend: 207.9, conversions: 0, leads: 3, cost_per_lead: null, revenue_attributed: null, captured_at: "2026-12-10T12:00:00Z" }]
    const adsHtml = Client ? render(h(Client, {
      userId: "u1", brokerageId: "b1", userRole: "broker_owner", agentName: "Dana", campaigns: five, performanceData: perf, audiences: [],
      adConnections: [{ platform: "facebook", connected: false, truth: "not_configured", accountId: null }, { platform: "google_ads", connected: false, truth: "not_configured", accountId: null }],
      campaignAccountTruth: truth,
    })) : ""
    const adsText = visible(adsHtml)
    const tabCounts = [...adsText.matchAll(/\b(Draft|Pending review|Approved|Launching|Live|Paused|Account disconnected|Account not confirmed|Ended|Failed|Other) \((\d+)\)/g)].map((m) => [m[1], Number(m[2])] as const)
    check("A9 POSITIVE CONTROL — the Ads Manager renders on both trees (it lists the five campaigns and the All tab)",
      /All \(5\)/.test(adsText) && /Campaign 5/.test(adsText), /^THREW/.test(adsHtml) ? adsHtml : adsText.slice(0, 300) || absent(`AdsDashboardClient ${AD.__err ?? ""}`))
    check("A9 NEGATIVE (rendered; red at base: Draft 1 + Approved 0 + Live 2 + Paused 1 under All (5), no Ended) — the drawn tabs add up to All, Ended is one of them, and nothing on a disconnected account is counted Live",
      tabCounts.reduce((n, [, c]) => n + c, 0) === 5 && tabCounts.some(([l, c]) => l === "Ended" && c === 1) && !tabCounts.some(([l]) => l === "Live") && tabCounts.some(([l, c]) => l === "Account disconnected" && c === 3),
      tabCounts)
    check("A10 NEGATIVE (rendered; red at base: \"$207.9 spent\", a disabled Approve with no reason, the copy cut at two lines) — spend to the cent, the reason under Approve, the whole ad copy",
      /\$207\.90 spent/.test(adsText) && /Approve is off until one of the variations below is approved/.test(adsText) && /aria-describedby="approve-why-c1"/.test(adsHtml)
        && adsText.includes(LONG) && !/<p class="[^"]*line-clamp[^"]*">Thinking of selling/.test(adsHtml),
      { spend: adsText.match(/\$[\d,.]+ spent/g), reason: /Approve is off/.test(adsText), clamp: /line-clamp[^"]*">Thinking of selling/.test(adsHtml) })
  }

  // ═══ O. ONBOARDING ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("O · onboarding: a day-1 agent is not stalled, the summary adds up, rows open the agent, one progress door")
  {
    const OR = await load("lib/onboarding/onboarding-roster.ts")
    const stalled = fn(OR, "isOnboardingStalled")
    const NOW = new Date("2026-12-20T12:00:00Z")
    const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()
    check("O1 POSITIVE CONTROL — the stall rule still fires: no step and no start on record is stalled (a person looks); last step 8 days ago is stalled; 1 day ago is not",
      !!stalled && stalled("in_progress", null, NOW) === true && stalled("in_progress", ago(8), NOW) === true && stalled("in_progress", ago(1), NOW) === false && stalled("completed", null, NOW) === false)
    check("O2 NEGATIVE (red at base: \"day 1 · stalled, no step completed yet\") — before any step, idle is measured from the start date: started today is not stalled, started 10 days ago is",
      !!stalled && stalled("in_progress", null, NOW, 7, ago(0).slice(0, 10)) === false && stalled("in_progress", null, NOW, 7, ago(10).slice(0, 10)) === true,
      stalled ? [stalled("in_progress", null, NOW, 7, ago(0).slice(0, 10)), stalled("in_progress", null, NOW, 7, ago(10).slice(0, 10))] : absent("isOnboardingStalled"))
    const summary = fn(OR, "onboardingRosterSummary")
    check("O3 NEGATIVE (red at base: \"7 agents onboarding · 7 complete\") — the summary's parts are disjoint and add up: finished + in progress (+ paused) = agents",
      summary?.({ totalAgents: 7, completedCount: 7, inProgressCount: 0, stalledCount: 0 }) === "7 agents · 7 finished · 0 in progress"
        && summary?.({ totalAgents: 3, completedCount: 1, inProgressCount: 1, stalledCount: 1 }) === "3 agents · 1 finished · 1 in progress (1 stalled) · 1 paused",
      summary ? summary({ totalAgents: 7, completedCount: 7, inProgressCount: 0, stalledCount: 0 }) : absent("onboardingRosterSummary"))

    const mod = await load("app/dashboard/onboarding/page.tsx")
    const today = new Date().toISOString().slice(0, 10)
    const world = (onboarding: any[]) => fakeDb({
      users: [
        { id: U_OWN, brokerage_id: B1, user_type: "broker_owner", first_name: "Dana", last_name: "Whitfield", email: "dana@example.test" },
        { id: U_A1, brokerage_id: B1, user_type: "agent", first_name: "Jordan", last_name: "Reyes", email: "jordan@example.test" },
        { id: U_A2, brokerage_id: B1, user_type: "agent", first_name: "Priya", last_name: "Shah", email: "priya@example.test" },
      ],
      brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      agents: [{ id: A1, user_id: U_A1, brokerage_id: B1, created_at: "2026-11-01" }, { id: A2, user_id: U_A2, brokerage_id: B1, created_at: "2026-11-02" }],
      agent_onboarding: onboarding,
    }, { user: { id: U_OWN, email: "dana@example.test" } })
    const run = async (db: any): Promise<string> => {
      G.__TF.db = db
      const el = await quiet(() => mod.default?.({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))
      return el?.__threw ? `THREW ${el.__threw}` : render(h("main", null, el))
    }
    const html = mod.default ? await run(world([
      { id: id(701), agent_id: A1, user_id: U_A1, brokerage_id: B1, status: "in_progress", completion_percentage: 0, current_day: 1, start_date: today, certified_at: null },
      { id: id(702), agent_id: A2, user_id: U_A2, brokerage_id: B1, status: "completed", completion_percentage: 100, current_day: 30, start_date: "2026-01-05", certified_at: "2026-02-10T15:00:00Z" },
    ])) : absent("onboarding page")
    const text = visible(html)
    check("O4 POSITIVE CONTROL — with records, the roster renders both agents (the finder is not blind to rows)", /Jordan Reyes/.test(text) && /Priya Shah/.test(text), text.slice(0, 300))
    // PIN MOVED (wave 159 round QZ, lane UD): "day 1" now names the curriculum day ("curriculum day 1 of 7"), and a finished row
    // reads started-then-finished with its day count. The rules held are unchanged: the day-1 agent "just started" and is not
    // stalled; a finished row says when the agent started and finished.
    // PIN MOVED (pass 12, lane AD): the unit is "lesson" (not a calendar day) and a new agent reads "started <date>", not "just started".
    check("O4 NEGATIVE (red at base: a day-1 agent read \"stalled\" and was counted stalled) — the day-1 agent reads \"started\", and nothing on the page says stalled",
      /Jordan Reyes[\s\S]{0,40}0% complete · lesson 1 of 7 · started/.test(text) && !/stalled/i.test(text), text.slice(0, 600))
    check("O5 NEGATIVE (red at base: rows showed only percent and day) — a finished agent's row says when they finished and started; the summary's parts add up",
      /Priya Shah[\s\S]{0,20}100% complete · started Jan 5, 2026 · finished Feb 10, 2026/.test(text) && /2 agents · 1 finished · 1 in progress/.test(text), text.slice(0, 600))
    check("O6 NEGATIVE (red at base: rows were plain text under a primary \"See agent onboarding progress\") — each row opens that agent's record, and the full table is one secondary door",
      new RegExp(`href="/dashboard/onboarding/admin/agents/${A1}"`).test(html) && new RegExp(`href="/dashboard/onboarding/admin/agents/${A2}"`).test(html)
        && count(text, /Open detailed progress/) === 1 && !/See agent onboarding progress/.test(text),
      { rowLinks: count(html, /href="\/dashboard\/onboarding\/admin\/agents\/0/), door: count(text, /Open detailed progress/) })
    check("O7 NEGATIVE (red at base: the right side of the page was blank at 1440) — the roster sits beside what it adds up to (average progress, finished this month, days to finish)",
      /data-onboarding-totals/.test(html) && /Average progress/.test(text) && /Finished this month/.test(text) && /xl:grid-cols-\[minmax\(0,2fr\)_minmax\(0,1fr\)\]/.test(html))
  }

  // ═══ C. COMMUNICATIONS ════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · communications: an enrollment with every step sent is Completed, unread tone is one line, Reply is secondary, the page names itself")
  {
    const SE = await load("app/dashboard/communications/components/os/sequence-execution-panel.tsx")
    const enr = (name: string, currentStep: number, totalSteps: number, status = "active") => ({ id: `e-${name}`, contactName: name, contactId: `k-${name}`, sequenceName: "Buyer nurture", sequenceId: "s1", currentStep, totalSteps, status })
    const seq = SE.SequenceExecutionPanel ? render(h(SE.SequenceExecutionPanel, { enrollments: [enr("Helen Castillo", 3, 3), enr("Owen Park", 1, 3)], onPause: noop, onResume: noop, onSkipStep: noop, onRemove: noop, onViewSequence: () => {} })) : ""
    const helen = (() => { const at = seq.indexOf("Helen Castillo"); return at < 0 ? "" : seq.slice(at, seq.indexOf("Owen Park") > at ? seq.indexOf("Owen Park") : undefined) })()
    check("C1 POSITIVE CONTROL — an enrollment with steps left still offers Pause (the finder sees the control it removes)",
      count(seq, /<button[^>]*>(?:<svg[\s\S]*?<\/svg>)?\s*Pause\s*<\/button>/) >= 1 && /Owen Park/.test(visible(seq)), visible(seq).slice(0, 300))
    check("C1 NEGATIVE (red at base: \"Step 3 of 3 · 100%\" beside \"active\", Pause and Skip, counted in \"N active\") — every step sent reads Completed, offers no Pause or Skip, and is not counted active",
      /Completed/.test(visible(helen)) && /3 of 3 steps sent/.test(visible(helen)) && !/Pause/.test(visible(helen)) && !/aria-label="Skip/.test(helen)
        && /\b1 active\b/.test(visible(seq)) && !/\b2 active\b/.test(visible(seq)) && /1 completed/.test(visible(seq)),
      visible(seq).slice(0, 500) || absent(`SequenceExecutionPanel ${SE.__err ?? ""}`))

    const SU = await load("app/dashboard/communications/components/os/sentiment-urgency-panel.tsx")
    const item = (i: number, sentiment: any) => ({ id: `s${i}`, contactName: `Contact ${i}`, contactId: `k${i}`, sentiment, urgency: sentiment ? "medium" : null, trend: "stable", lastMessage: `Hello ${i}`, requiresAction: true })
    const none = SU.SentimentUrgencyPanel ? visible(render(h(SU.SentimentUrgencyPanel, { items: [item(1, null), item(2, null)], onViewConversation: () => {}, onPrioritize: () => {} }))) : ""
    check("C2 POSITIVE CONTROL — read messages are listed with their tone (the finder sees rows)",
      SU.SentimentUrgencyPanel && /Contact 1/.test(visible(render(h(SU.SentimentUrgencyPanel, { items: [item(1, "positive")], onViewConversation: () => {}, onPrioritize: () => {} })))))
    check("C2 NEGATIVE (red at base: three \"—\" tiles, then the two Response Pressure messages again, each \"Tone not analyzed\") — with no message read for tone the card is one line: no tiles, no list",
      /Not analyzed/.test(none) && count(none, /Tone not analyzed/) === 1 && !/Contact 1|Contact 2/.test(none) && !/Critical|Needs attention|—/.test(none) && /Response Pressure/.test(none),
      none.slice(0, 400) || absent(`SentimentUrgencyPanel ${SU.__err ?? ""}`))
    const mixed = SU.SentimentUrgencyPanel ? visible(render(h(SU.SentimentUrgencyPanel, { items: [item(1, "negative"), item(2, "positive"), item(3, null), item(4, null), item(5, null)], onViewConversation: () => {}, onPrioritize: () => {} }))) : ""
    check("C3 NEGATIVE — with some read, only the read ones are listed and the rest are counted once",
      /Contact 1/.test(mixed) && /Contact 2/.test(mixed) && !/Contact [345]\b/.test(mixed) && /3 more messages/.test(mixed), mixed.slice(0, 400))

    const RP = await load("app/dashboard/communications/components/os/response-pressure-panel.tsx")
    const rp = RP.ResponsePressurePanel ? render(h(RP.ResponsePressurePanel, { items: [{ id: "r1", contactName: "Person 1", channel: "sms", preview: "Still available?", waitingHours: 12, urgency: null, sentiment: null, contactId: "k1", conversationId: "c1" }], onReply: () => {}, onGenerateResponse: () => {}, onMarkRead: () => {} })) : ""
    const replyBtn = rp.match(/<button[^>]*aria-label="Reply to Person 1"[^>]*>/)?.[0] ?? rp.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*?Reply(?:(?!<\/button>)[\s\S])*?<\/button>/)?.[0] ?? ""
    check("C4 NEGATIVE (red at base: a dark primary Reply on every row competing with \"New Message\") — Reply is the secondary style",
      /bg-secondary/.test(replyBtn) && !/bg-primary/.test(replyBtn), replyBtn || absent(`ResponsePressurePanel ${RP.__err ?? ""}`))
    const nav = code("app/config/navigation-config.ts"), osClient = code("app/dashboard/communications/communications-os-client.tsx"), commPage = code("app/dashboard/communications/page.tsx")
    check("C5 NEGATIVE (red at base: no heading in the body, and the title \"Communications OS\") — the page names itself in words a person uses, in its menu, its title and its body",
      count(nav, /label: 'All communications', href: '\/dashboard\/communications'/) === 2 && !/'Communications OS'/.test(nav) && /title: "All communications"/.test(commPage)
        && /<h1[^>]*>All communications<\/h1>/.test(osClient),
      { nav: count(nav, /All communications/), h1: /<h1/.test(osClient) })
    const fx = await load("scripts/preview/fixtures.ts")
    const db = typeof fx.buildFixtures === "function" ? await quiet(() => fx.buildFixtures()) : null
    const steps: any[] = db?.campaign_sequence_steps ?? [], enrolls: any[] = db?.sequence_enrollments ?? []
    const stuck = enrolls.filter((e) => e.status === "active" && e.current_step >= steps.filter((s) => s.sequence_id === e.sequence_id && s.is_active !== false).length)
    check("C6 NEGATIVE / FIXTURE (red at base: an ACTIVE enrollment at 3 of 3 sent — a state the executor never leaves; current_step is the last step SENT) — every active fixture enrollment has a step left to send",
      enrolls.length > 0 && stuck.length === 0, { enrollments: enrolls.length, stuck: stuck.map((e) => [e.current_step, e.sequence_id]) })
  }

  // ═══ I. INTELLIGENCE ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("I · intelligence: two columns, no duplicate exception, the high-priority cards marked, one bordered Investigate")
  {
    const BP = await load("app/dashboard/intelligence/components/os/behavior-patterns-panel.tsx")
    const pat = (n: number, extra: any = {}) => ({ id: `p${n}`, patternName: "Offer imminent", patternSlug: "offer-imminent", entityType: "contact", entityId: `c${n}`, entityName: `Olivia ${n}`,
      confidence: 0.6, status: "active", recommendedAction: "Call today", predictedEvent: "offer_imminent", predictionLabel: "Offer imminent", predictedWithinDays: 7, ...extra })
    const one = BP.BehaviorPatternsPanel ? render(h(BP.BehaviorPatternsPanel, { patterns: [pat(1)] })) : ""
    check("I1 POSITIVE CONTROL — a label that says something the title does not is printed in words (SA G5's case)",
      /Likely to make an offer within 7 days/.test(visible(BP.BehaviorPatternsPanel ? render(h(BP.BehaviorPatternsPanel, { patterns: [pat(1, { patternName: "Offer likely", predictionLabel: "Likely to make an offer" })] })) : "")))
    check("I1 NEGATIVE (red at base: \"Offer imminent\" then \"Offer imminent within 7 days\") — a label that only repeats the title says when instead",
      /Expected within 7 days/.test(visible(one)) && !/Offer imminent within 7 days/.test(visible(one)) && !/offer_imminent/.test(visible(one)), visible(one).slice(0, 300) || absent(`BehaviorPatternsPanel ${BP.__err ?? ""}`))
    check("I2 NEGATIVE (red at base: a ghost button nested inside a link — no visible boundary, a button inside an anchor) — Investigate is ONE anchor drawn as a bordered button",
      /<a\b[^>]*class="[^"]*\bborder\b[^"]*"[^>]*data-pattern-action="investigate"[^>]*>|<a\b[^>]*data-pattern-action="investigate"[^>]*class="[^"]*\bborder\b/.test(one)
        && !/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<button/.test(one) && count(one, /data-pattern-action="investigate"/) === 1,
      one.slice(one.indexOf("Acknowledge") - 200, one.indexOf("Acknowledge") + 900))
    const two = BP.BehaviorPatternsPanel ? render(h(BP.BehaviorPatternsPanel, { patterns: [pat(1, { highPriority: false }), pat(2, { confidence: 0.9, highPriority: true }), pat(3, { confidence: 0.8, highPriority: true })] })) : ""
    check("I3 NEGATIVE (red at base: \"2 high priority\" naming no card) — the two high-priority cards carry the mark, first, and the count is theirs",
      count(two, /data-high-priority="true"/) === 2 && count(visible(two), /\bHigh priority\b/) === 2 && /2 high priority — marked below/.test(visible(two))
        && two.indexOf('data-high-priority="true"') < two.indexOf("Olivia 1"),
      visible(two).slice(0, 400))
    const unchecked = BP.BehaviorPatternsPanel ? visible(render(h(BP.BehaviorPatternsPanel, { patterns: [], checked: false }))) : ""
    const unknown = BP.BehaviorPatternsPanel ? visible(render(h(BP.BehaviorPatternsPanel, { patterns: [], checked: null }))) : ""
    const clear = BP.BehaviorPatternsPanel ? visible(render(h(BP.BehaviorPatternsPanel, { patterns: [] }))) : ""
    check("I4 POSITIVE CONTROL — after a check, no pattern reads as the all-clear", /No active patterns detected/.test(clear), clear.slice(0, 200))
    check("I4 NEGATIVE (red at base: the green all-clear for a brokerage the detector never reviewed) — \"Not checked yet\" / \"could not be read\", never the all-clear",
      !/No active patterns detected/.test(unchecked) && /Not checked yet/.test(unchecked) && !/No active patterns detected/.test(unknown) && /could not be read/.test(unknown), { unchecked, unknown })

    const IC = await load("app/dashboard/intelligence/intelligence-os-client.tsx")
    const props = {
      trustCapitalScore: null, totalValueDelivered: null, exceptionsChecked: true, activePatternCount: 3, highPriorityPatterns: 2,
      accuracyStats: { correct: 0, incorrect: 0, pending: 0, accuracy_rate: 0 },
      patterns: [pat(1, { highPriority: false }), pat(2, { confidence: 0.9, highPriority: true }), pat(3, { confidence: 0.85, highPriority: true })],
      leaderboardRankings: [{ rank: 1, agentId: "a1", agentName: "Jordan Reyes", points: 300, tier: "Bronze", metricValue: 300 }],
      currentUserRank: null, periodLabel: "This month",
      aiQualityMetrics: { thisWeekMetrics: { totalFeedback: 0, positiveRate: 0, avgRating: 0, editedResponses: 0, rejectedResponses: 0 }, weekOverWeekChange: { positiveRate: 0, avgRating: 0 }, recentIssues: [] },
      teamMembers: [], totalAgents: 0, averageActivityScore: 0, pointsData: null, recentBadges: [], nextBadgeProgress: null, pointDrivers: [], operationalInsights: [], brokerageId: "b1",
    }
    const ov = IC.IntelligenceOSClient ? render(h(IC.IntelligenceOSClient, props)) : ""
    check("I5 POSITIVE CONTROL — the overview renders on both trees (it lists the patterns and the month's top agent)", /Olivia 2/.test(visible(ov)) && /Jordan Reyes/.test(visible(ov)), visible(ov).slice(0, 200) || absent(`IntelligenceOSClient ${IC.__err ?? ""}`))
    check("I5 NEGATIVE (red at base: the first high-confidence card repeated as an \"Exception Patterns\" item labelled \"0m ago\") — no duplicate exception card",
      !/Exception Patterns/.test(visible(ov)) && !/\b0m ago\b/.test(visible(ov)) && count(visible(ov), /Olivia 2/) === 1, visible(ov).slice(0, 400))
    const grids = [...ov.matchAll(/<div class="(grid [^"]*)"/g)].map((m) => decode(m[1])).filter((c) => /lg:grid-cols-/.test(c))
    check("I6 NEGATIVE (red at base: three columns ending at ~540, ~985 and far below) — two columns, the patterns wide on the left; still one column below lg, children may shrink (SA G8)",
      grids.length === 1 && /lg:grid-cols-\[minmax\(0,3fr\)_minmax\(0,2fr\)\]/.test(grids[0]) && !/lg:grid-cols-3\b/.test(grids[0]) && /\bgrid-cols-1\b/.test(grids[0]) && grids[0].includes("[&>*]:min-w-0"),
      grids)
    check("I6 NEGATIVE — the high-priority filter and the marks are the page's one verdict (no second confidence rule in the client)",
      /p\.highPriority === true/.test(code("app/dashboard/intelligence/intelligence-os-client.tsx")) && !/confidence >= 0\.(?:75|8)/.test(code("app/dashboard/intelligence/intelligence-os-client.tsx"))
        && /highPriority: isHighPriority\(p\)/.test(code("app/dashboard/intelligence/page.tsx")))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_TF_PASS" : "WAVE159_TF_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (390/1440), wrapping, scrolling and overlap are judged")
  console.log("  from classes, not measured; the Ads Manager client (2,400+ lines, server actions) is judged from comment-blanked source,")
  console.log("  its rules through their exports; the onboarding page runs on a fake database (reads only); <details> content is in the")
  console.log("  markup whether open or not, so \"before anything is opened\" removes <details> blocks from the markup (closedView).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_TF_FAIL (threw)`); process.exit(1) })
