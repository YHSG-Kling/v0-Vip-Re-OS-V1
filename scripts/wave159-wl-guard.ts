/**
 * scripts/wave159-wl-guard.ts (npm run test:wave159-wl)
 *
 * WAVE 159 ROUND QZ — FIX LANE WL (telephone settings, fifth round; scores-p9/score-W1k.md: 21). Each fix is held to its RULE
 * through the product's own board kernel and component, rendered with react-dom/server.
 *
 * Every NEGATIVE is red at cb87771c9 and green after; every POSITIVE holds on both trees.
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wl-guard.ts
 * Elsewhere:      W159WL_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-wl-guard.ts
 * Writes nothing. Calls no provider, database or network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159WL_ROOT || process.cwd()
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
G.__WL = { React: null as any }
const S = "globalThis.__WL"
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
  console.log(`WAVE 159 ROUND QZ — FIX LANE WL GUARD  root: ${AT_OTHER_ROOT ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WL.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  const TC = await load("lib/kernel/tenant-creation.ts")
  const build = fn(TC, "buildPresenceBoard")
  const YW = await load("app/components/settings/YourWebsiteCard.tsx")
  const Board = YW.WebsiteTelephoneBoard
  const NEEDS = ["Legal business name", "Business type (LLC, corporation, sole proprietor)", "EIN"]
  const texting = { tone: "action", label: "Texting not allowed yet", reason: "Nothing can be filed yet.", needs: NEEDS, stepOwner: "Brokerage owner", nextHref: "/settings/branding#business-registration" }
  const LEAD = { userId: "u-lead", brokerageId: "brk-1", userType: "team_lead", scope: { kind: "teams", aggregate: false, locationIds: [], teamIds: ["team-1"] }, tenantAdmin: true, finance: false }
  const boardOf = async (o: Parameters<typeof facts>[0], actor: any = OWNER) => (build ? await quiet(() => build(facts(o), actor)) : null)
  const html = (b: any) => (Board && b?.lines ? render(h(Board, { view: { ok: true, board: b, texting, textingError: null }, beside: null })) : "")
  const pendingB = await boardOf({}), teamB = await boardOf({ agents: 2 }, LEAD)
  const pend = html(pendingB), lead = html(teamB)
  const introOf = (s: string) => visible(/data-testid="telephone-intro"[^>]*>([\s\S]*?)<\/p>/.exec(s)?.[1] ?? "")
  check("T0 POSITIVE — the board renders for the finance seat and for a team lead", !!introOf(pend) && !!introOf(lead) && /Harbor Office/.test(pend), pend.slice(0, 200) || absent(`board ${YW.__err ?? ""}`))

  // The full stop between who does a step and what happens until then.
  const runOn = /(?:or an admin|assigned|\((?:team lead|office manager|agent|brokerage owner)\)) Until then/
  check("F1 POSITIVE CONTROL — the run-on finder sees the reviewed line", runOn.test("— the owner or an admin Until then the office"))
  check("F1 NEGATIVE (red at base: \"… or an admin Until then …\") — the person a step names ends a sentence before \"Until then\", in the shared line and in a row",
    !runOn.test(visible(pend)) && !runOn.test(visible(lead)) && /\. Until then/.test(visible(pend)), visible(pend).match(/.{60}Until then/g))

  // Where each thing is done.
  const buys = (pendingB?.lines ?? []).filter((l: any) => /Phone & ISA Voice/.test(l.nextStep ?? "")).length
  check("H1 NEGATIVE (red at base: the hero said numbers \"are added from this page\" over \"Add a number on Phone & ISA Voice\") — the finance seat's hero says websites and domains are added here and a number is picked on Phone & ISA Voice",
    buys > 0 && /websites and domains are added here\b/i.test(introOf(pend)) && /pick each number on Phone & ISA Voice/i.test(introOf(pend)) && !/numbers[^.;]*added (?:from|on) this page/i.test(introOf(pend)), introOf(pend))
  check("H2 NEGATIVE — a viewer outside the finance seat is told numbers are requested here and bought by someone else, never that they pick one",
    /websites and domains are added here\b/i.test(introOf(lead)) && /requested here/i.test(introOf(lead)) && /\bbuys each number\b/.test(introOf(lead)) && !/you pick/i.test(introOf(lead)), introOf(lead))
  check("H3 POSITIVE — every role is told nothing is bought until it is confirmed", [pend, lead].every((s) => /nothing is bought until/i.test(introOf(s))))

  // The missing items as a list.
  const list = /data-testid="texting-needs"[\s\S]*?<ul\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/ul>/.exec(pend)
  const items = [...(list?.[2] ?? "").matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => visible(m[1]))
  check("L1 NEGATIVE (red at base: one comma run holding items with commas of their own) — each missing item is its own bullet",
    /\blist-disc\b/.test(list?.[1] ?? "") && JSON.stringify(items) === JSON.stringify(NEEDS), items)

  // Identical rows lay out identically at phone width.
  const rows = pend.split("data-presence-row=").slice(1)
  const acts = rows.flatMap((r) => [...r.matchAll(/<div class="([^"]*)" data-presence-shared-button=/g)].map((m) => m[1]))
  const details = rows.map((r) => /<details class="([^"]*)"/.exec(r)?.[1] ?? "")
  check("R1 NEGATIVE (red at base: \"Add a number\" and \"Details\" shared a line on one office row and stacked on the next) — below sm the action and Details each take a full line",
    acts.length > 0 && details.length > 1 && [...acts, ...details].every((c) => /(?:^| )max-sm:w-full(?: |$)/.test(c)), { acts, details: details.slice(0, 3) })

  // The brokerage name moves as one piece.
  const eyebrow = /data-testid="telephone-eyebrow">([\s\S]*?)<\/p>/.exec(pend)?.[1] ?? ""
  check("I1 NEGATIVE (red at base: the name's last word wrapped alone at 390) — the brokerage name is one inline block in the eyebrow, its words unchanged",
    /<span class="inline-block">Harbor Test Realty<\/span>/.test(eyebrow) && visible(eyebrow) === "Settings · Harbor Test Realty", eyebrow)

  section("chain")
  const guardCmd = String(JSON.parse(raw("package.json") || "{}")?.scripts?.guard ?? "").split("&&").map((s) => s.trim())
  const at = guardCmd.indexOf("npm run test:wave159-wl"), vf = guardCmd.indexOf("npm run test:wave159-vf")
  check("C1 NEGATIVE — the chain runs this guard once, after test:wave159-vf", vf > -1 && at > vf && guardCmd.lastIndexOf("npm run test:wave159-wl") === at, { vf, at })

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_WL_PASS" : "WAVE159_WL_FAIL")
  console.log("BLIND SPOTS: server markup only — no width is measured (the 390 layout and the eyebrow wrap are held by class); effects do not run; the shell is not rendered.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
