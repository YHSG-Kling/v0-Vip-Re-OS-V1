/**
 * scripts/wave159-wi-guard.ts (npm run test:wave159-wi)
 *
 * WAVE 159 ROUND QZ, screen pass 9 — FIX LANE WI (the fourth round on the phone screens; scores-p9/score-W1g.md: telephone-
 * settings 19 with Task 3, admin-phone-settings 21). Each fix is held to its RULE through the product's own exports and
 * components rendered with react-dom/server; the one compiler rule is run through Next's own SWC.
 *
 *   T. WEBSITE AND TELEPHONE   an office, team or agent step says it is optional and what happens until then; the gap count says
 *                              they are optional; their number controls are quiet until the main number answers; the required
 *                              row carries a link with the hero button's name; the compiled order note keeps its space; office
 *                              websites are explained; no side-by-side card pair; one-line rows; a long roster is folded to a
 *                              counted line with every row inside.
 *   V. PHONE & ISA VOICE       automatic filing explained in step 2 only; "move" is the one verb; plain words for when the test
 *                              opens; the checks box at body size; Preview and "Use this voice" share one row.
 *
 * Every NEGATIVE is red at 5149687c2 and green after; every POSITIVE holds on both trees.
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wi-guard.ts
 * Elsewhere:      W159WI_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wi-guard.ts
 * Writes nothing. Calls no provider, database or network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159WI_ROOT || process.cwd()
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
G.__WI = { React: null as any }
const S = "globalThis.__WI"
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
const hrefLinks = (s: string, name: RegExp) => [...s.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>|<button\b[^>]*>([\s\S]*?)<\/button>/g)].filter((m) => name.test(visible(m[1] ?? m[2] ?? ""))).map((m) => m[0])
const boxed = (el: string) => /class="[^"]*(?<![\w:-])(?:border|bg-vip-midnight|bg-vip-champagne)(?![\w-])/.test(el)

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const OWNER = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
const AGENT_NAMES = ["Ava", "Ben", "Cal", "Dee", "Eli", "Fay", "Gus"]
const facts = (o: { agents?: number; offices?: boolean; mainLive?: boolean } = {}) => ({
  brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId: "u-own" },
  offices: o.offices === false ? [] : [{ id: "off-1", name: "Harbor Office", officeCode: "HQ", status: "active", headUserId: "u-head" }],
  teams: [{ id: "team-1", name: "Bayside Team", publicSlug: null, locationId: null, leadUserId: "u-lead" }],
  agents: AGENT_NAMES.slice(0, o.agents ?? 2).map((n, i) => ({ id: `ag-${i}`, userId: `u-a${i}`, name: `${n} Agent`, publicSlug: n.toLowerCase(), locationId: null, teamId: null })),
  names: { "u-own": "Dana Owner", "u-head": "Hal Head", "u-lead": "Lena Lead" },
  numbers: o.mainLive ? [{ phone: "+15125550100", scope: "brokerage", locationId: null, teamId: null, agentUserId: null }] : [],
  domains: [], requests: [],
  allowance: { includedNumbers: 100, activeNumbers: o.mainLive ? 1 : 0, maxNumbers: null, overageNumberCents: null, next: { paid: false, allowed: true, reason: null } },
  capCents: null, officeNumbersSwitchedOn: true,
})

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE WI GUARD  root: ${AT_OTHER_ROOT ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WI.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  section("T · telephone-settings: optional said as optional, quiet until the main number, compact and folded")
  const TC = await load("lib/kernel/tenant-creation.ts")
  const build = fn(TC, "buildPresenceBoard")
  const YW = await load("app/components/settings/YourWebsiteCard.tsx")
  const Board = YW.WebsiteTelephoneBoard
  const texting = { tone: "action", label: "Texting not allowed yet", reason: "Nothing can be filed yet.", needs: ["EIN"], stepOwner: "Brokerage owner", nextHref: "/settings/branding#business-registration" }
  const boardOf = async (o: Parameters<typeof facts>[0]) => (build ? await quiet(() => build(facts(o), OWNER)) : null)
  const html = (b: any) => (Board && b?.lines ? render(h(Board, { view: { ok: true, board: b, texting, textingError: null }, beside: h("div", { "data-testid": "wi-beside" }, "own") })) : "")
  const pendingB = await boardOf({}), liveB = await boardOf({ mainLive: true }), longB = await boardOf({ agents: 7 }), noOfficeB = await boardOf({ offices: false })
  const pend = html(pendingB), live = html(liveB), long = html(longB)
  const nonTenant = (s: string) => between(s, 'id="presence-location"', null)
  check("T0 POSITIVE — the board renders for the finance seat with a pending main number, a live one, seven agents and no office",
    /Harbor Office/.test(pend) && /Bayside Team/.test(pend) && /Gus Agent/.test(long) && !!noOfficeB?.lines && !/Harbor Office/.test(html(noOfficeB))
      && (pendingB?.lines ?? []).some((l: any) => l.owner === "tenant" && l.channel === "telephone" && l.state !== "live"), pend.slice(0, 200) || absent(`board ${YW.__err ?? ""}`))

  // T1 — optional, and what happens until then.
  const sharedPs = [...pend.matchAll(/data-presence-shared-channel="telephone"[^>]*>([\s\S]*?)(?=<span class="(?:mt-1 )?block"|<\/p>)/g)].map((m) => visible(m[1]))
  const ownSteps = [...nonTenant(pend).matchAll(/<p class="text-vip-ink">([\s\S]*?)<\/p>/g)].map((m) => visible(m[1]))
  check("T1 NEGATIVE (red at base: \"Next step for each of these offices: Add a number\" over numbers the sender ladder does not need) — no office, team or agent step is called \"Next step\"; each leads with optional",
    !/Next step/.test(visible(nonTenant(pend))) && /Next step:/.test(visible(between(pend, 'id="presence-tenant"', 'id="presence-location"'))) && ownSteps.length > 0 && ownSteps.every((t) => !/Next step/.test(t)) && /Optional[ :]/.test(visible(nonTenant(pend))),
    ownSteps.slice(0, 4))
  check("T1 NEGATIVE — every shared or row telephone step says what happens until then, down to the main number (and that it is still to be picked)",
    sharedPs.length > 0 && sharedPs.every((t) => /Until then\b.*\bmain number \(still to be picked\)/.test(t))
      && [...nonTenant(live).matchAll(/data-presence-shared-channel="telephone"[\s\S]*?<\/p>/g)].every((m) => /Until then\b.*\bmain number\b/.test(visible(m[0])) && !/still to be picked/.test(m[0])),
    sharedPs)

  // T2 — the gap count.
  const hero = visible(between(pend, "<header", "</header>"))
  check("T2 NEGATIVE (red at base: \"Websites and numbers not set up: N\" read as outstanding work) — when every one of them is an office's, team's or agent's, the count says they are optional",
    (pendingB?.counts?.not_set_up ?? 0) > (pendingB?.optionalNotSetUp ?? 0) && /Websites and numbers[^:]*optional[^:]*:\s*\d/.test(hero), hero.slice(0, 400))

  // T3 — quiet until the main number answers.
  const NUM = /^Add a number$/
  const pendBtns = hrefLinks(nonTenant(pend), NUM), liveBtns = hrefLinks(nonTenant(live), NUM)
  check("T3 POSITIVE — the box finder flags an outlined control, and once the main number answers the number controls are outlined again",
    boxed('<a class="inline-flex rounded-md border border-vip-ink/60" href="/x">Add a number</a>') && !boxed('<a class="text-sm underline" href="/x">Add a number</a>') && liveBtns.length > 0 && liveBtns.every(boxed), liveBtns.length)
  check("T3 NEGATIVE (red at base: a dozen boxed \"Add a number\" buttons while \"The main number comes first\") — while the main number is not answering they are quiet text links, all still there",
    pendBtns.length > 0 && pendBtns.length === liveBtns.length && pendBtns.every((b) => !boxed(b)), { pending: pendBtns.length, boxed: pendBtns.filter(boxed).length })

  // T4 — the required row carries the action.
  const brokerage = closedView(between(pend, "<article", "</article>"))
  const rowLink = hrefLinks(brokerage, /^Pick your main number$/)
  check("T4 NEGATIVE (red at base: the Brokerage Telephone row stated a step and offered nothing, beside a domain row that did) — the required row carries a link named like the hero's button, not a second button",
    rowLink.length === 1 && !boxed(rowLink[0]) && hrefLinks(between(pend, "<header", "</header>"), /^Pick your main number$/).filter(boxed).length === 1
      && !hrefLinks(between(live, "<article", "</article>"), /^Pick your main number$/).length, { rowLink })

  // T5 — the compiled space.
  const swc: any = await (async () => { try { const m: any = await import("next/dist/build/swc/index.js"); const s = m.default ?? m; await s.loadBindings?.(); return s } catch (e) { return { __err: String(e).slice(0, 200) } } })()
  const compile = async (src: string): Promise<string> => (await quiet(async () => (await swc.transform(src, { jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } } } })).code)) as string
  const specimen = await compile("export const A = () => <p><b>first.</b> Office and agent numbers are optional: a person\n  calls from their team&apos;s number.</p>")
  const compiled = await compile(raw("app/components/settings/YourWebsiteCard.tsx"))
  const spaced = (out: string) => /comes first\."\s*\}\),\s*(?:" ",|" Office)/.test(out)
  check("T5 POSITIVE CONTROL — Next's compiler drops the space in the specimen (multi-line text holding an entity)",
    typeof specimen === "string" && /"Office and agent numbers/.test(specimen), specimen?.toString().slice(0, 300) ?? swc.__err)
  check("T5 NEGATIVE (red at base: the page read \"The main number comes first.Office, team…\") — the compiled component keeps a space after the bold sentence",
    typeof compiled === "string" && spaced(compiled), /comes first[\s\S]{0,120}/.exec(String(compiled))?.[0])

  // T6 — where office websites come from.
  const introOf = (s: string) => visible(/data-testid="telephone-intro"[^>]*>([\s\S]*?)<\/p>/.exec(s)?.[1] ?? "")
  // PIN MOVED (wave 159 round QZ, lane WL) — same rule (the intro says an office page is the brokerage website narrowed to that
  // office, only when an office page is live), in plain words.
  check("T6 NEGATIVE (red at base: offices showed \"Website: Live\" with no word of where it came from) — the intro says an office website is the brokerage website for that office (the board's ?office= address), and says nothing of offices when there are none",
    /\?office=/.test(String((pendingB?.lines ?? []).find((l: any) => l.owner === "location" && l.channel === "website")?.address ?? "")) && /office's page is your brokerage website filtered to that office/i.test(introOf(pend)) && !!introOf(html(noOfficeB)) && !/office's page|office website/i.test(introOf(html(noOfficeB))),
    introOf(pend))

  // T7 — no side-by-side pair that leaves a hole.
  const gridOf = (s: string, marker: string) => { const i = s.indexOf(marker); const at = s.lastIndexOf('<div class="grid', i); return /class="([^"]*)"/.exec(s.slice(at, at + 200))?.[1] ?? "" }
  const topGrid = gridOf(pend, 'aria-labelledby="telephone-plan"'), mid = gridOf(pend, "<article")
  check("T7 NEGATIVE (red at base: two cards of unequal height side by side, twice, leaving blank holes at 1440) — the cards stack in one column",
    !!topGrid && !!mid && !/grid-cols-/.test(topGrid) && !/grid-cols-/.test(mid) && /data-testid="wi-beside"/.test(pend), { topGrid, mid })

  // T8 — one-line rows.
  const rowOf = (s: string, who: string) => { const at = s.indexOf(`data-presence-row="${who}"`); if (at < 0) return ""; const end = s.indexOf("data-presence-row=", at + 20); return s.slice(at, end < 0 ? undefined : end) }
  const row = rowOf(live, "Ava Agent")
  const line = /^[^>]*>\s*<div class="([^"]*)"><h3/.exec(row)?.[1] ?? ""
  check("T8 NEGATIVE (red at base: name, button and Details stacked, each row using a third of the width) — name, chips, the action and Details sit in one wrapping line; opened Details takes the full width",
    /\bflex\b/.test(line) && /\bflex-wrap\b/.test(line) && /\bitems-center\b/.test(line) && /data-presence-shared-button/.test(row) && /<details class="[^"]*\bopen:w-full\b/.test(row)
      && /<\/details><\/div><\/li>/.test(row), { line, row: row.slice(0, 300) })

  // T9 — a long roster folded.
  const fold = /<details\b[^>]*data-presence-fold[^>]*>\s*<summary\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/summary>/.exec(long)
  const foldText = visible(fold?.[2] ?? "")
  check("T9 NEGATIVE (red at base: nine-plus near-identical blocks, always open) — seven agents fold to one line counted from the board (websites, own numbers), a 44px target, every row still inside; a short list stays open",
    !!fold && /\bmin-h-11\b/.test(fold[1]) && /^7 agents · websites live · none has its own number$/.test(foldText) && AGENT_NAMES.every((n) => long.includes(`data-presence-row="${n} Agent"`))
      && !closedView(long).includes('data-presence-row="Ava Agent"') && !/data-presence-fold/.test(pend) && closedView(pend).includes('data-presence-row="Ava Agent"'), { foldText })

  section("V · admin-phone-settings: said once in step 2, one verb, plain words, body size, one row of voice buttons")
  const PC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const Client = PC.PhoneSettingsClient
  const settings = { autoProvisionPhoneNumbers: false, defaultIsaVoiceId: null, twilioSubaccountSid: null, brokerageName: "Harbor Test Realty", canChangeSettings: true }
  const VOICES = [{ id: "v-rachel", name: "Rachel", description: "Warm, professional female", gender: "female", accent: "American" }]
  const page = Client ? render(h(Client, { initialSettings: settings, genericVoices: VOICES, allowanceStatus: null, isaVoiceConsent: null })) : ""
  const s1 = visible(between(page, 'aria-label="Step 1', 'aria-label="Step 2').replace(/^[^>]*>/, "")), s2 = visible(between(page, 'aria-label="Step 2', 'aria-label="Step 3').replace(/^[^>]*>/, ""))
  check("V1 NEGATIVE (red at base: step 1's intro and step 2's body both explained the automatic filing) — step 1 says nothing about filing; step 2 says it, with both conditions",
    !!s1 && !/registration files|we file/i.test(s1) && /\bnumber\b[^.]*\bbusiness details\b[^.]*\bautomatically\b/i.test(s2), { s1: s1.slice(0, 300), s2: s2.slice(0, 300) })

  const PORT = /\bport(?:s|ed|ing)?\b(?!-out)/i
  const card = code("app/dashboard/admin/phone-settings/pick-or-port-card.tsx") + code("app/dashboard/admin/phone-settings/agent-port-in-card.tsx")
  // Words a person reads: JSX text and string literals holding a space (identifiers, ids and import paths hold none).
  const words = (src: string) => [...src.matchAll(/>([^<>{}=;()]*(?:\([^<>{}=;()]*\)[^<>{}=;()]*)*)</g), ...src.matchAll(/"([^"\n]* [^"\n]*)"|`([^`\n]* [^`\n]*)`/g)].map((m) => (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, " ")).filter(Boolean)
  const NP = await load("lib/voice/number-port-in.ts")
  const describe = fn(NP, "describePortIn")
  const records = ["in-review", "waiting-for-signature", "in-progress", "completed", "canceled"].map((status) => ({ sid: "s", status, numbers: [{ phone: "+15125550101", status, landed: status === "completed" }], repEmail: "a@b.example", targetDate: "2027-01-10", signatureUrl: null }))
  const heads = describe ? records.map((r) => { try { const d = describe(r); return `${d.headline} ${d.nextStep}` } catch (e) { return `THREW ${String(e)}` } }) : []
  check("V2 POSITIVE CONTROL — the verb finder flags the old tab and headline, not the carrier's \"port-out PIN\" nor an identifier",
    PORT.test("Port my number instead") && PORT.test("Ported and live") && !PORT.test("your carrier calls it a port-out PIN") && !PORT.test("portNumbers") && words('<b>Request the port</b>').some((w) => PORT.test(w)) && heads.length === 5 && !heads.some((t) => t.startsWith("THREW")), heads)
  check("V2 NEGATIVE (red at base: \"port\" in step 1 and its tab, \"move your existing one here\" in steps 2 and 3) — moving a number is said with one verb, \"move your number\": the tab, the form, the status lines and the blockers",
    !words(card).some((w) => PORT.test(w)) && /Move my number instead/.test(page) && !PORT.test(s1) && !heads.some((t) => PORT.test(t))
      && [code("lib/branding/business-registration.ts"), code("lib/voice/a2p-registration.ts"), code("lib/voice/carrier-registration-loop.ts")].every((src) => /move your number here/.test(src) && !/move your existing one here/.test(src)),
    { card: words(card).filter((w) => PORT.test(w)), heads: heads.filter((t) => PORT.test(t)) })

  const PT = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const test = typeof PT.PhoneTestCard === "function" ? visible(render(h(PT.PhoneTestCard))) : ""
  check("V3 NEGATIVE (red at base: \"approved for every kind of number you have\") — when the test opens is said in plain words: the carriers' approval of texting",
    /registration is approved by the phone carriers/i.test(test) && !/every kind of number/i.test(test), test.slice(0, 250))

  const checks = /data-testid="ai-call-checks"[^>]*>\s*<div\b[^>]*class="([^"]*)"/.exec(page)?.[1] ?? ""
  check("V4 NEGATIVE (red at base: 12px brown on cream) — the checks box is body size",
    /\btext-sm\b/.test(checks) && !/\btext-xs\b/.test(checks), checks)

  const rachel = /<li\b[^>]*data-voice-selected="false"[^>]*>([\s\S]*?)<\/li>/.exec(page)?.[1] ?? ""
  check("V5 NEGATIVE (red at base: Preview beside the name and \"Use this voice\" wrapped onto a row of its own at 390) — the two buttons are one unit",
    /<div class="[^"]*\bflex\b[^"]*"[^>]*data-voice-actions[^>]*><button\b[^>]*aria-label="Preview Rachel"[\s\S]*?<\/button><button\b[^>]*aria-label="Use Rachel as the AI calling voice"/.test(rachel), rachel.slice(-500))
  const src = raw("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  check("V6 POSITIVE (owner-held consent wording, byte-identical on both trees)",
    ["Agent clones are off until consent is recorded — every call uses a stock AI voice.", "Recording a custom voice opens once spoken consent can be recorded.", "and it needs no consent."].every((s) => src.includes(s))
      && src.includes("which covers the states that require everyone&apos;s consent."))

  section("R · the chain runs this guard")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return null } })()
  check("R1 NEGATIVE (red at base) — package.json defines test:wave159-wi and the guard chain runs it exactly once",
    pkg?.scripts?.["test:wave159-wi"] === "tsx scripts/wave159-wi-guard.ts" && count(String(pkg?.scripts?.guard ?? ""), /npm run test:wave159-wi(?![\w-])/) === 1,
    { script: pkg?.scripts?.["test:wave159-wi"] })

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_WI_PASS" : "WAVE159_WI_FAIL"}${AT_OTHER_ROOT ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: react-dom/server, no browser — widths, wrapping and heights are judged from the classes, not measured; one")
  console.log("  fixture for the finance seat only; effects do not run (the port form and the test card's readiness are not rendered — the")
  console.log("  form's words are read from comment-blanked source); the shell is not rendered; no database, provider or live schema.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_WI_FAIL (threw)`); process.exit(1) })
