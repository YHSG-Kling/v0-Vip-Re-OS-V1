/**
 * scripts/wave159-vb-guard.ts (npm run test:wave159-vb)
 *
 * WAVE 159 ROUND QZ, screen pass 8 — FIX LANE VB. The independent reviewer's pass-7 scores (scores-p7/score-T3.md) failed
 * telephone-settings (21) and admin-phone-settings (21). This guard holds each fix to its RULE through the product's own exports
 * (the presence board kernel, the phone-settings server actions driven on a fake database) and its own components rendered with
 * react-dom/server. Source is read only where a server page cannot be rendered here, and then comment-blanked
 * (scripts/strip-comments.ts) so a tombstone is never a call site.
 *
 *   T. WEBSITE AND TELEPHONE   who MAY BUY is told to buy: the brokerage's finance seat (the purchase door's own gate) is offered
 *                              "Add a number" for an office, team or agent it runs — never "Request a number; the brokerage admin
 *                              buys it" — and the link carries whose number it is, honoured on Phone & ISA Voice only when the
 *                              viewer's own board offers that buy; everyone else still requests. The eyebrow names the brokerage.
 *                              The cap field and "Save cap" share one row. A step every row repeats is said once above the list.
 *   V. PHONE & ISA VOICE       every voice is one compact row with Preview and "Use this voice", or a "Selected" mark on the one
 *                              calls use (the platform's standard voice while nothing is chosen); a viewer the writer would refuse
 *                              sees the controls off; the save is the existing writer, now counted; the amber checks card carries
 *                              no doubled padding; the content column names the brokerage; step 1 buys FOR the owner it was sent.
 *
 * Every NEGATIVE is red on this lane's tree before its change (d98c45103) and green after; every POSITIVE CONTROL holds on both
 * and proves the finder still recognizes what it was written for.
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-vb-guard.ts
 * Elsewhere:      W159VB_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-vb-guard.ts
 * Last lines:     N passed, M failed · WAVE159_VB_PASS | WAVE159_VB_FAIL · BLIND SPOTS
 * Writes nothing. Calls no provider, database or network (fetch is refused; every server action the components import is a stub,
 * except the two phone-settings actions driven on a fake database, whose provider modules are stubs).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159VB_ROOT || process.cwd()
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

// ── a fake database: reads AND counted updates (update … eq … select returns the rows it changed) ───────────────────────────
type Tables = Record<string, any[]>
function fakeDb(tables: Tables, opts: { refuse?: string } = {}) {
  const from = (table: string) => {
    const ops: any[] = []
    let single: "maybe" | null = null, patch: Record<string, unknown> | null = null, selected = false
    const exec = () => {
      if (opts.refuse === table) return { data: null, error: { message: "permission denied", code: "42501" } }
      let rows = tables[table] ?? []
      for (const [op, col, a] of ops) if (op === "eq") rows = rows.filter((r) => r[col] === a)
      if (patch) { for (const r of rows) Object.assign(r, patch); return { data: selected ? rows.map((r) => ({ id: r.id })) : null, error: null } }
      const out = rows.map((r) => ({ ...r }))
      if (single === "maybe") return { data: out[0] ?? null, error: null }
      return { data: out, error: null }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        if (prop === "maybeSingle") return () => { single = "maybe"; return b }
        return (...args: any[]) => {
          if (prop === "update") patch = args[0] ?? {}
          else if (prop === "select" && patch) selected = true
          else ops.push([prop, ...args])
          return b
        }
      },
    })
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }) } }
}

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__VB = { React: null as any, db: null as any, ctx: null as any, wctx: null as any }
const S = "globalThis.__VB"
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
  "next/navigation": `export function redirect(u){ throw new Error("NEXT_REDIRECT " + u) } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  // The two phone-settings actions run for real (below); what they reach beyond the database is a seam.
  "@/lib/platform/acting-context": `export async function resolveActingContext(){ return ${S}.ctx } export async function resolveWriteContextForTenant(){ return ${S}.wctx }`,
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_m, fn){ return fn() } export async function withActionLedger(_m, fn){ return fn() }",
  "@/lib/voice/number-provisioning": "export async function provisionNumber(){ throw new Error('no purchase in proof') } export async function searchAvailableNumbers(){ throw new Error('no provider in proof') } export async function suggestLocalNumbers(){ throw new Error('no provider in proof') } export async function attachOwnedNumber(){ throw new Error('no provider in proof') }",
  "@/lib/billing/phone-plan-resolve": "export async function readTenantNumberProvisioning(){ throw new Error('not in proof') } export async function readTelephoneSpend(){ throw new Error('not in proof') } export function parseTelephoneSpendCap(){ return null } export const TELEPHONE_SPEND_CAP_KEY = 'telephone_spend_cap_cents'",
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
    const url = String(r?.url ?? "")
    const path = url.split("?")[0]
    // An action module the COMPONENTS import is a stub; the one this guard drives is loaded with "?real" and runs as written.
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path) && !url.includes("?real")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string, query = ""): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
/** Comment-blanked source: a tombstone naming the old shape is not a call site (CLAUDE.md §2). Strings are kept — copy is judged. */
const code = (p: string) => blankComments(raw(p))
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ")
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const absent = (what: string) => `${what} did not load or is absent here`
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const fn = (mod: any, name: string) => (typeof mod?.[name] === "function" ? mod[name] : null)
/** The markup with every <details> block removed — what a person sees before opening anything. */
const closedView = (html: string) => {
  let out = html
  for (let i = 0; i < 50 && /<details\b/.test(out); i++) out = out.replace(/<details\b(?:(?!<details\b)[\s\S])*?<\/details>/, "")
  return out
}
/** The slice of markup between one marker and the next marker of the same attribute. */
const sliceAt = (html: string, attr: string, value: string) => {
  const at = html.indexOf(`${attr}="${value}"`); if (at < 0) return ""
  const end = html.indexOf(`${attr}=`, at + attr.length + 2)
  return html.slice(at, end < 0 ? undefined : end)
}
/** The body of a top-level function in comment-blanked source, from its signature to the next top-level `export`. */
const fnBody = (src: string, name: string) => {
  const at = src.search(new RegExp(`export async function ${name}\\b`)); if (at < 0) return ""
  const next = src.indexOf("\nexport ", at + 10)
  return src.slice(at, next < 0 ? undefined : next)
}

// ── the board fixture: a brokerage, two offices, a team, four agents ──────────────────────────────────────────────────────
const facts = (over: Record<string, unknown> = {}) => ({
  brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId: "u-own" },
  offices: [
    { id: "off-1", name: "Harbor Office", officeCode: "HQ", status: "active", headUserId: "u-head" },
    { id: "off-2", name: "Cedar Office", officeCode: "CE", status: "active", headUserId: null },
  ],
  teams: [{ id: "team-1", name: "Bayside Team", publicSlug: "bayside", locationId: "off-1", leadUserId: "u-lead" }],
  agents: [
    { id: "ag-1", userId: "u-a1", name: "Ava Agent", publicSlug: "ava", locationId: null, teamId: "team-1" },
    { id: "ag-2", userId: "u-a2", name: "Ben Agent", publicSlug: "ben", locationId: "off-1", teamId: null },
    { id: "ag-3", userId: "u-a3", name: "Cal Agent", publicSlug: "cal", locationId: "off-2", teamId: null },
    { id: "ag-4", userId: "u-lead", name: "Lena Lead", publicSlug: "lena", locationId: null, teamId: "team-1" },
  ],
  names: { "u-own": "Dana Owner", "u-head": "Hal Head", "u-lead": "Lena Lead" },
  numbers: [], domains: [], requests: [],
  allowance: { includedNumbers: 5, activeNumbers: 0, maxNumbers: null, overageNumberCents: null, next: { paid: false, allowed: true, perNumberCents: null, capRequired: false, capCents: null, projectedMonthlyCents: 0 } },
  capCents: null, officeNumbersSwitchedOn: true,
  ...over,
})
const OWNER = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
const LEAD = { userId: "u-lead", brokerageId: "brk-1", userType: "team_lead", scope: { kind: "teams", aggregate: false, locationIds: [], teamIds: ["team-1"] }, tenantAdmin: true, finance: false }
const HEAD = { userId: "u-head", brokerageId: "brk-1", userType: "broker", scope: { kind: "offices", aggregate: false, locationIds: ["off-1"], teamIds: [] }, tenantAdmin: true, finance: true }
const REQUEST_WORDS = /the brokerage admin buys it/

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE VB GUARD  root: ${AT_OTHER_ROOT ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__VB.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ T. WEBSITE AND TELEPHONE ═════════════════════════════════════════════════════════════════════════════════════════
  section("T · telephone-settings: the buyer is told to buy; the eyebrow names the brokerage; the cap and its button together; a shared step said once")
  const TC = await load("lib/kernel/tenant-creation.ts")
  const build = fn(TC, "buildPresenceBoard")
  const target = fn(TC, "presenceBuyTarget")
  const boardFor = (actor: any, over: Record<string, unknown> = {}) => (build ? build(facts(over), actor) : null)
  const line = (b: any, owner: string, id: string, channel = "telephone") => (b?.lines ?? []).find((l: any) => l.owner === owner && l.ownerId === id && l.channel === channel) ?? null
  const own = await quiet(() => boardFor(OWNER))
  const lead = await quiet(() => boardFor(LEAD))
  const head = await quiet(() => boardFor(HEAD))

  check("T0 POSITIVE CONTROL — the board builds on both trees and names the brokerage, both offices and every agent",
    !!own?.lines && own.brokerageName === "Harbor Test Realty" && !!line(own, "location", "off-1") && !!line(own, "location", "off-2") && ["ag-1", "ag-2", "ag-3", "ag-4"].every((a) => !!line(own, "agent", a)),
    own?.__threw ?? (build ? (own?.lines ?? []).map((l: any) => `${l.owner}/${l.channel}`) : absent(`buildPresenceBoard ${TC.__err ?? ""}`)))
  const buyLines = ["location:off-1", "location:off-2", "team:team-1", "agent:ag-1", "agent:ag-2", "agent:ag-3", "agent:ag-4"].map((k) => { const [o, i] = k.split(":"); return line(own, o, i) })
  // PIN MOVED (wave 159 round QZ, lane WL) — same rule; the step owner who IS the viewer (by user id) now reads "You".
  check("T1 NEGATIVE (red before: the owner read \"Request a number; the brokerage admin buys it\" on rows that named the owner) — the finance seat is offered the BUY on every office, team and agent number it runs: \"buy_number\", never \"request_number\", the step says to add a number, and its owner is the buyer",
    buyLines.length === 7 && buyLines.every((l: any) => !!l && l.actions?.includes("buy_number") && !l.actions?.includes("request_number") && !REQUEST_WORDS.test(l.nextStep ?? "") && /^Add a number on Phone & ISA Voice/.test(l.nextStep ?? "") && l.stepOwner === "You or an admin"),
    buyLines.map((l: any) => l && `${l.ownerName}: [${l.actions}] ${l.nextStep} — ${l.stepOwner}`))
  check("T1 NEGATIVE — the buy link says WHOSE number it is: Phone & ISA Voice's number search with ?for=<office|team|agent>:<id>",
    line(own, "location", "off-1")?.nextHref === "/dashboard/admin/phone-settings?for=location:off-1#pick-a-number" && line(own, "agent", "ag-2")?.nextHref === "/dashboard/admin/phone-settings?for=agent:ag-2#pick-a-number",
    [line(own, "location", "off-1")?.nextHref, line(own, "agent", "ag-2")?.nextHref])
  check("T2 POSITIVE CONTROL (holds on both trees) — a team lead, who may not buy, still REQUESTS: their team's number and their own carry \"request_number\" and the request words, and they cannot set the cap",
    (line(lead, "team", "team-1")?.actions ?? []).includes("request_number") && REQUEST_WORDS.test(line(lead, "team", "team-1")?.nextStep ?? "")
      && (line(lead, "agent", "ag-4")?.actions ?? []).includes("request_number") && !(line(lead, "agent", "ag-1")?.actions ?? []).includes("buy_number") && lead?.canSetCap === false,
    lead?.__threw ?? [line(lead, "team", "team-1"), line(lead, "agent", "ag-4")].map((l: any) => l && `${l.ownerName}: [${l.actions}] ${l.nextStep}`))
  check("T3 NEGATIVE — an office's broker (finance seat, one office) is offered the buy only inside that office's reach, and never sees the other office",
    (line(head, "location", "off-1")?.actions ?? []).includes("buy_number") && (line(head, "team", "team-1")?.actions ?? []).includes("buy_number") && (line(head, "agent", "ag-2")?.actions ?? []).includes("buy_number")
      && !line(head, "location", "off-2") && !line(head, "agent", "ag-3"),
    head?.__threw ?? (head?.lines ?? []).filter((l: any) => l.channel === "telephone").map((l: any) => `${l.ownerName}: [${l.actions}]`))
  const blocked = await quiet(() => boardFor(OWNER, { allowance: { includedNumbers: 1, activeNumbers: 1, maxNumbers: null, overageNumberCents: 300, next: { paid: true, allowed: false, perNumberCents: 300, capRequired: true, capCents: null, projectedMonthlyCents: 300 } } }))
  const bl = line(blocked, "agent", "ag-2")
  check("T4 NEGATIVE — while the purchase door would refuse (a paid number with no monthly cap), no buy is offered and the step says what comes first, still never \"ask the admin\"",
    !!bl && (bl.actions ?? []).length === 0 && /^Set a monthly telephone spending cap under Numbers and spending, then add a number\.$/.test(bl.nextStep ?? "") && !REQUEST_WORDS.test(bl.nextStep ?? "") && bl.nextHref === null,
    bl && `[${bl.actions}] ${bl.nextStep} → ${bl.nextHref}`)
  const req = await quiet(() => boardFor(OWNER, { requests: [{ id: "pr_1", channel: "telephone", owner: "agent", owner_id: "ag-2", state: "pending", area_code: "512", requested_by_user_id: "u-a2", requested_at: "2026-12-20T00:00:00Z" }] }))
  const rl = line(req, "agent", "ag-2")
  check("T5 NEGATIVE — a number someone already REQUESTED is bought by the finance seat for that agent (the same link), not sent to a page that buys the brokerage's own number",
    !!rl && rl.state === "pending" && (rl.actions ?? []).includes("buy_number") && rl.nextHref === "/dashboard/admin/phone-settings?for=agent:ag-2#pick-a-number" && /area code 512/.test(rl.status ?? ""),
    rl && `${rl.status} [${rl.actions}] ${rl.nextStep} → ${rl.nextHref}`)
  const tOk = target ? target(own, "agent:ag-2") : null
  const tOff = target ? target(own, "location:off-1") : null
  check("T6 NEGATIVE — Phone & ISA Voice honours ?for= ONLY from the viewer's own board offering that buy: the name is the board's, the purchase names the owner, an office's search is anchored on it",
    tOk?.ok === true && tOk.name === "Ben Agent" && JSON.stringify(tOk.purchase) === JSON.stringify({ agentId: "ag-2" }) && tOk.searchNearLocationId === null
      && tOff?.ok === true && tOff.name === "Harbor Office" && JSON.stringify(tOff.purchase) === JSON.stringify({ locationId: "off-1" }) && tOff.searchNearLocationId === "off-1",
    target ? [tOk, tOff] : absent(`presenceBuyTarget ${TC.__err ?? ""}`))
  check("T6 NEGATIVE — and refuses every other link in words: a viewer who may not buy (team lead), an owner the viewer does not reach, the brokerage itself, a malformed id; no link at all is no target",
    !!target && target(lead, "team:team-1")?.ok === false && target(head, "location:off-2")?.ok === false && target(own, "tenant:brk-1")?.ok === false
      && target(own, "agent:../x")?.ok === false && /belongs to the brokerage/.test(target(own, "agent:nope")?.error ?? "") && target(own, "") === null && target(own, undefined) === null,
    target ? [target(lead, "team:team-1"), target(head, "location:off-2"), target(own, "tenant:brk-1")] : absent("presenceBuyTarget"))

  const YW = await load("app/components/settings/YourWebsiteCard.tsx")
  const Board = YW.WebsiteTelephoneBoard
  const html = (b: any) => (Board && b?.lines ? render(h(Board, { view: { ok: true, board: b, texting: null, textingError: null }, beside: null })) : "")
  const ownHtml = html(own)
  const leadHtml = html(lead)
  check("T7 POSITIVE CONTROL — the board renders on both trees (it names Harbor Office and Ava Agent)",
    /Harbor Office/.test(visible(ownHtml)) && /Ava Agent/.test(visible(ownHtml)), Board ? visible(ownHtml).slice(0, 200) : absent(`WebsiteTelephoneBoard ${YW.__err ?? ""}`))
  const eyebrow = /<p[^>]*tracking-\[0\.18em\][^>]*>([\s\S]*?)<\/p>/.exec(ownHtml)?.[1] ?? ""
  check("T8 NEGATIVE (red before: the eyebrow said only \"Settings\") — the eyebrow names the session's brokerage, as the sibling settings pages do",
    visible(eyebrow) === "Settings · Harbor Test Realty", visible(eyebrow))
  const closed = closedView(ownHtml)
  check("T9 NEGATIVE — before anything is opened, every office, team and agent row of the owner's (2 + 1 + 4) offers \"Add a number\" (named for each owner to a screen reader, linked with the owner) and none offers \"Request a number\"",
    /<a[^>]*href="\/dashboard\/admin\/phone-settings\?for=location:off-1#pick-a-number"[^>]*aria-label="Add a number for Harbor Office"[^>]*>Add a number<\/a>/.test(closed)
      && /aria-label="Add a number for Bayside Team"/.test(closed) && count(closed, />Add a number<\/a>/) === 7 && !/>Request a number</.test(closed),
    { add: count(closed, />Add a number<\/a>/), request: count(closed, />Request a number</) })
  check("T9 SHAPE (holds on both trees — the base has no buy line to draw one for) — a buy line draws no empty actions row beside its link (the buy is the link, not a button)",
    !/<div class="flex flex-wrap items-end gap-2 pt-1"><\/div>/.test(ownHtml) && /<div class="flex flex-wrap items-end gap-2 pt-1"><\/div>/.test('<div class="flex flex-wrap items-end gap-2 pt-1"></div>'), count(ownHtml, /<div class="flex flex-wrap items-end gap-2 pt-1"><\/div>/))
  check("T9 POSITIVE CONTROL — the team lead's rows still offer \"Request a number\" and no buy link (the finder sees the request button)",
    />Request a number</.test(closedView(leadHtml)) && !/\?for=/.test(leadHtml), { request: count(closedView(leadHtml), />Request a number</) })
  const agentsList = sliceAt(closed, "data-presence-rows", "agent")
  const shared = /data-presence-shared-step="agent"[^>]*>([\s\S]*?)<\/p>/.exec(closed)?.[1] ?? ""
  // PIN MOVED (wave 159 round QZ, lane WI) — same rule (T10, T11): a shared step said once, each row's own step once. An office's,
  // team's or agent's step is optional (the sender ladder falls back), so it is led "Optional …" instead of "Next step …".
  check("T10 NEGATIVE (red before: every row repeated one sentence) — when every agent row leads with the same step by the same person, it is said ONCE above the list and the rows keep only their buttons",
    /^Optional for each of these agents: Add a number on Phone & ISA Voice/.test(visible(shared)) && /You or an admin/.test(visible(shared))
      && count(visible(agentsList), /(?:Next step|Optional):/) === 0 && count(agentsList, />Add a number<\/a>/) === 4,
    { shared: visible(shared), rowSteps: count(visible(agentsList), /(?:Next step|Optional):/), buttons: count(agentsList, />Add a number<\/a>/) })
  check("T10 NO-LOSS CONTROL (holds on both trees) — and nothing is lost: each agent row still holds its telephone line's full next step under its Details",
    ["Ava Agent", "Ben Agent", "Cal Agent", "Lena Lead"].every((who) => visible(sliceAt(ownHtml, "data-presence-row", who)).includes(line(own, "agent", (own?.lines ?? []).find((l: any) => l.ownerName === who)?.ownerId ?? "")?.nextStep ?? "∅")))
  // PIN MOVED (wave 159 round QZ, lane WL) — same rule, held on a viewer whose rows still differ: the team lead's own row and
  // their teammate's now both read "You" (said once, which is the rule above), so the differing pair is an office broker who
  // requests: a teammate's step is the team lead's, their own office agent's is "You".
  const headAsks = await quiet(() => boardFor({ ...HEAD, finance: false }))
  const leadHtmlDiffer = html(headAsks)
  const leadAgents = closedView(sliceAt(leadHtmlDiffer, "data-presence-rows", "agent"))
  check("T11 POSITIVE CONTROL (holds on both trees) — rows whose steps differ (the team lead's own line and a teammate's) each keep their own ONE next step, and no shared line is drawn",
    count(leadAgents, /data-presence-row="/) >= 2 && count(visible(leadAgents), /(?:Next step|Optional):/) === count(leadAgents, /data-presence-row="/) && !/data-presence-shared-step="agent"/.test(leadHtmlDiffer), { steps: count(visible(leadAgents), /(?:Next step|Optional):/) })
  check("T12 NEGATIVE (red before: \"Save cap\" sat beside the label's text, ~80px from the field) — the cap field and its button share ONE row, the label above them and tied to the field",
    /<label[^>]*for="telephone-spend-cap"[^>]*>Monthly telephone spending cap \(\$\)<\/label>\s*<div class="[^"]*\bflex\b[^"]*\bgap-2\b[^"]*"[^>]*>\s*<input[^>]*id="telephone-spend-cap"[^>]*\/?>\s*<button[^>]*type="submit"[^>]*>Save cap<\/button>\s*<\/div>/.test(ownHtml),
    /Monthly telephone spending cap[\s\S]{0,600}/.exec(ownHtml)?.[0])
  check("T12 POSITIVE CONTROL — the row finder rejects the old shape (the field inside the label, the button beside the label)",
    !/<label[^>]*for="telephone-spend-cap"[^>]*>Monthly telephone spending cap \(\$\)<\/label>\s*<div class="[^"]*\bflex\b/.test('<form class="mt-3 flex flex-wrap items-end gap-2"><label class="text-xs">Monthly telephone spending cap ($)<input class="mt-1 block w-32"/></label><button type="submit">Save cap</button></form>'))

  // ═══ V. PHONE & ISA VOICE ═════════════════════════════════════════════════════════════════════════════════════════════
  section("V · admin-phone-settings: a visible choice and a selected mark, compact rows, the writer counted, the checks card tight, the brokerage named")
  const PC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const Client = PC.PhoneSettingsClient
  const VOICES = [
    { id: "v-rachel", name: "Rachel", description: "Warm, professional female", gender: "female", accent: "American" },
    { id: "v-sarah", name: "Sarah", description: "Soft, reassuring female", gender: "female", accent: "American" },
    { id: "v-adam", name: "Adam", description: "Deep, steady male", gender: "male", accent: "American" },
    { id: "v-sam", name: "Sam", description: "Approachable, neutral male", gender: "male", accent: "American" },
  ]
  const settings = (over: Record<string, unknown> = {}) => ({ autoProvisionPhoneNumbers: false, defaultIsaVoiceId: null, twilioSubaccountSid: null, brokerageName: "Harbor Test Realty", canChangeSettings: true, ...over })
  const page = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => (Client ? render(h(Client, { initialSettings: settings(over), genericVoices: VOICES, allowanceStatus: null, isaVoiceConsent: null, ...props })) : "")
  const none = page()
  check("V0 POSITIVE CONTROL — the page renders on both trees and lists every voice with its Preview",
    VOICES.every((v) => visible(none).includes(v.name)) && VOICES.every((v) => none.includes(`aria-label="Preview ${v.name}"`)), Client ? visible(none).slice(0, 200) : absent(`PhoneSettingsClient ${PC.__err ?? ""}`))
  const useCount = (s: string) => VOICES.filter((v) => new RegExp(`<button[^>]*aria-label="Use ${v.name} as the AI calling voice"[^>]*>[\\s\\S]*?Use this voice`).test(s)).length
  const selectedRows = (s: string) => [...s.matchAll(/<li[^>]*data-voice-selected="true"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => visible(m[1]))
  check("V1 NEGATIVE (red before: nine cards with only \"Preview\", no visible choice, no selected state) — with nothing chosen, the platform's standard voice is the ONE row marked Selected and every voice offers \"Use this voice\"",
    selectedRows(none).length === 1 && /^Platform standard voice/.test(selectedRows(none)[0] ?? "") && /Selected$/.test(selectedRows(none)[0] ?? "") && useCount(none) === VOICES.length,
    { selected: selectedRows(none), use: useCount(none) })
  const noneStatus = { voiceId: null, voiceKind: "none", consentState: "not_needed", speaksOnCalls: true, refusalMessage: null, neutralVoiceLabel: null, allowedUses: [], useLabels: {}, wording: { version: "v1", attestation: "I attest.", approval: "Approved." }, provider: { provider: "p", product: "x", kind: "k", url: "https://example.invalid", statement: null, usable: false, heldReason: "held" } }
  // PIN MOVED (wave 159 round QZ, lane YG — OI-P9-5): the panel now shows only when a consent is needed for something this
  // seat can do, so it is read here with recording open (usable); the rule held is unchanged — panel and list agree.
  const noneWithPanel = page({}, { isaVoiceConsent: { ...noneStatus, provider: { ...noneStatus.provider, usable: true } } })
  const panel = visible(/data-testid="isa-voice-consent"[^>]*>([\s\S]*?)<\/div>/.exec(noneWithPanel)?.[1] ?? "")
  check("V1 NEGATIVE (red before: the panel said \"No ISA voice is selected\" beside the voices) — with nothing chosen, the consent panel and the list say the SAME thing: the platform standard voice is selected",
    /The platform standard voice is selected/.test(panel) && !/No ISA voice is selected/.test(panel) && /^Platform standard voice/.test(selectedRows(noneWithPanel)[0] ?? ""), panel.slice(0, 240))
  const chosen = page({ defaultIsaVoiceId: "v-adam" })
  check("V2 NEGATIVE — with a voice chosen, THAT row is the one marked Selected (no Use on it) and the standard voice offers Use",
    selectedRows(chosen).length === 1 && /^Adam/.test(selectedRows(chosen)[0] ?? "") && useCount(chosen) === VOICES.length - 1 && /aria-label="Use Platform standard voice as the AI calling voice"/.test(chosen),
    { selected: selectedRows(chosen), use: useCount(chosen) })
  const clone = page({ defaultIsaVoiceId: "v-clone-xyz" })
  check("V2 NEGATIVE — a recorded (cloned) voice that is not in the list is still shown as the Selected one, never \"nothing selected\"",
    selectedRows(clone).length === 1 && /^Your recorded voice/.test(selectedRows(clone)[0] ?? "") && !/v-clone-xyz/.test(visible(clone)), selectedRows(clone))
  const locked = page({ canChangeSettings: false })
  const useButtons = [...locked.matchAll(/<button[^>]*aria-label="Use [^"]+ as the AI calling voice"[^>]*>/g)].map((m) => m[0])
  check("V3 NEGATIVE — a viewer the writer would refuse sees every Use control off and the reason, and can still preview",
    useButtons.length === VOICES.length && useButtons.every((b) => /\bdisabled=""/.test(b)) && /Only the brokerage owner, a broker or an admin can change the calling voice/.test(visible(locked)) && VOICES.every((v) => locked.includes(`aria-label="Preview ${v.name}"`)),
    { buttons: useButtons.length, disabled: useButtons.filter((b) => /disabled=""/.test(b)).length })
  const items = [...none.matchAll(/<li[^>]*data-voice-selected="[^"]*"[^>]*>/g)].map((m) => m[0])
  check("V4 NEGATIVE (red before: nine full-width stacked cards at 390, a full-width Preview under each) — each voice is ONE compact row (name, Preview, Use) in one or two columns, no full-width button",
    items.length === VOICES.length + 1 && items.every((li) => /\bflex\b/.test(li) && /\bitems-center\b/.test(li)) && /<ul[^>]*class="grid gap-2 sm:grid-cols-2"[^>]*data-testid="isa-voice-list"/.test(none)
      && !/<button[^>]*class="[^"]*\bw-full\b[^"]*"[^>]*aria-label="Preview/.test(none),
    { rows: items.length, fullWidthPreview: /w-full mt-2/.test(none) })
  check("V4 POSITIVE CONTROL — the full-width finder sees the old Preview button", /<button[^>]*class="[^"]*\bw-full\b[^"]*"[^>]*aria-label="Preview/.test('<button class="w-full mt-2 h-7 text-xs" aria-label="Preview Rachel">'))
  const checksCard = /<div[^>]*data-slot="card"[^>]*>(?:(?!data-slot="card")[\s\S])*?Checked automatically on every AI call/.exec(none)?.[0] ?? ""
  const checksClass = /class="([^"]*)"/.exec(checksCard)?.[1] ?? ""
  check("V5 NEGATIVE (red before: the Card's own py-6 and gap-6 on top of the content's p-4 — empty bands above and below the text) — the checks card carries only its content's padding",
    !!checksCard && /\bpy-0\b/.test(checksClass) && !/\bpy-6\b/.test(checksClass) && /\bgap-0\b/.test(checksClass), checksClass || "card not found")
  const forOffice = page({}, { buyFor: { ok: true, owner: "location", ownerId: "off-1", name: "Harbor Office", purchase: { locationId: "off-1" }, searchNearLocationId: "off-1" } })
  check("V6 NEGATIVE — sent from Website and telephone to buy an office's number, step 1 says whose number it is and offers the brokerage's own instead",
    /Get a number for Harbor Office/.test(visible(forOffice)) && /This number is for Harbor Office — it becomes that office's line when you add it\./.test(visible(forOffice)) && /Buy one for the brokerage instead/.test(visible(forOffice)),
    visible(forOffice).slice(0, 300))
  const refusedLink = page({}, { buyFor: { ok: false, error: "The number this link was for is no longer waiting for you to buy it (it may be set up already). A number bought below belongs to the brokerage." } })
  check("V6 NEGATIVE — a link that is not honoured is SAID, and step 1 stays the brokerage's main number",
    /no longer waiting for you to buy it/.test(visible(refusedLink)) && /Get your main number/.test(visible(refusedLink)) && !/This number is for/.test(visible(refusedLink)), visible(refusedLink).slice(0, 300))
  check("V6 NEGATIVE (red before: \"an admin buys it in step 1 and assigns it below with Add a number you already own\" — that door refuses a number already bought for the brokerage) — the automatic-numbers card says how a requested number is really bought: for the agent, from their row",
    /an admin buys it for them there: “Add a number” on the agent's row opens step 1 for that agent\./.test(visible(none)) && !/assigns it below/.test(visible(none)),
    /When off, agents[^.]*\.[^.]*\./.exec(visible(none))?.[0])
  const psc = code("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  check("V6 NEGATIVE — the owner rides to the ONE purchase door and the office anchors the search (comment-blanked source: the buy is a click, not renderable here)",
    /purchaseBrokerageNumberAction\(\{\s*phoneNumber,\s*\.\.\.\(buyingFor \? buyingFor\.purchase : \{\}\)\s*\}\)/.test(psc) && /suggestLocalNumbersAction\(\{[^}]*locationId: buyingFor\?\.searchNearLocationId/.test(psc),
    { purchase: /purchaseBrokerageNumberAction\([^)]*\)/.exec(psc)?.[0] })

  // The two server actions, driven for real on a fake database (the page's other writes' gate: tenant from the session, the
  // finance roster, a read-only act-as grant refused; every read and write's { data, error } read; the update counted).
  const PP = await load("app/actions/phone-provisioning.ts", "?real")
  const getSettings = fn(PP, "getBrokeragePhoneSettings")
  const update = fn(PP, "updateBrokeragePhoneSettings")
  const tables = () => ({ brokerages: [{ id: "brk-1", name: "Harbor Test Realty", auto_provision_phone_numbers: false, default_isa_voice_id: null, twilio_subaccount_sid: null }, { id: "brk-2", name: "Ridge Realty", default_isa_voice_id: "v-x" }] })
  const ctx = (userType: string, over: Record<string, unknown> = {}) => ({ ok: true, userId: "u-1", agentId: null, brokerageId: "brk-1", userType, isImpersonating: false, impersonatorUserId: null, actorUserId: "u-1", readOnly: false, db: null, ...over })
  const asOwner = async (userType: string, over: Record<string, unknown> = {}, refuse?: string) => { G.__VB.db = fakeDb(tables(), { refuse }); G.__VB.ctx = ctx(userType, over); return quiet(() => getSettings!()) }
  const sOwn = getSettings ? await asOwner("broker_owner") : null
  const sLead = getSettings ? await asOwner("team_lead") : null
  const sRO = getSettings ? await asOwner("broker_owner", { readOnly: true }) : null
  const sRefused = getSettings ? await asOwner("broker_owner", {}, "brokerages") : undefined
  check("V7 POSITIVE CONTROL — the settings read runs on both trees and returns the session brokerage's voice and toggle",
    sOwn?.defaultIsaVoiceId === null && sOwn?.autoProvisionPhoneNumbers === false, getSettings ? sOwn : absent(`getBrokeragePhoneSettings ${PP.__err ?? ""}`))
  check("V7 NEGATIVE — it names the session's brokerage and says who may change it by the WRITER's rule: the owner yes; a team lead and a read-only act-as grant no",
    sOwn?.brokerageName === "Harbor Test Realty" && sOwn?.canChangeSettings === true && sLead?.canChangeSettings === false && sRO?.canChangeSettings === false,
    { own: sOwn, lead: sLead?.canChangeSettings, readOnly: sRO?.canChangeSettings })
  check("V7 NEGATIVE (CLAUDE.md §3) — a refused read is \"unavailable\", never the platform default dressed as the brokerage's choice",
    sRefused === null, sRefused)
  const runUpdate = async (userType: string, brokerageId: string, voice: string | null) => {
    const t = tables(); G.__VB.db = fakeDb(t); G.__VB.wctx = { ...ctx(userType), brokerageId }
    const r = await quiet(() => update!({ defaultIsaVoiceId: voice }))
    return { r, t }
  }
  const okRun = update ? await runUpdate("broker_owner", "brk-1", "v-adam") : null
  const leadRun = update ? await runUpdate("team_lead", "brk-1", "v-adam") : null
  const goneRun = update ? await runUpdate("broker_owner", "brk-gone", "v-adam") : null
  check("V8 POSITIVE CONTROL — the existing writer saves the chosen voice on the session's brokerage (and only there) on both trees",
    okRun?.r?.success === true && okRun.t.brokerages[0].default_isa_voice_id === "v-adam" && okRun.t.brokerages[1].default_isa_voice_id === "v-x",
    update ? okRun?.r : absent("updateBrokeragePhoneSettings"))
  check("V8 POSITIVE CONTROL — and refuses a role outside the finance seat, writing nothing",
    leadRun?.r?.success === false && leadRun.t.brokerages[0].default_isa_voice_id === null, leadRun?.r)
  check("V8 NEGATIVE (red before: an update that matched no row resolved as \"saved\") — an update that changes no brokerage row is refused in words, so no voice is marked Selected that was never stored",
    goneRun?.r?.success === false && /not found — nothing was changed/.test(goneRun?.r?.error ?? ""), goneRun?.r)

  const pageSrc = code("app/dashboard/admin/phone-settings/page.tsx")
  check("V9 NEGATIVE (red before: only the sidebar named the brokerage) — the content column names the session's brokerage (comment-blanked page source: a server page is not rendered here)",
    /data-testid="phone-settings-scope"[^>]*>\s*For the whole of \{settings\.brokerageName \?\? "your brokerage"\}/.test(pageSrc), /For the whole[^\n]*/.exec(pageSrc)?.[0])
  check("V9 NEGATIVE — the page honours ?for= only through presenceBuyTarget fed by the viewer's own board, and hands the verdict to step 1",
    /presenceBuyTarget\(await getWebsiteTelephoneBoardAction\(\)/.test(pageSrc) && /buyFor=\{buyFor\}/.test(pageSrc) && !/purchaseBrokerageNumberAction/.test(pageSrc),
    /const buyFor[^\n]*/.exec(pageSrc)?.[0])
  check("V9 POSITIVE CONTROL — the page finder is blind to a comment naming the call (a tombstone is not a call site)",
    !/presenceBuyTarget\(await getWebsiteTelephoneBoardAction\(\)/.test(blankComments("// const buyFor = presenceBuyTarget(await getWebsiteTelephoneBoardAction() …\nconst x = 1")))

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_VB_PASS" : "WAVE159_VB_FAIL"}${AT_OTHER_ROOT ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (390/1440), wrapping and the 80px gap are judged from")
  console.log("  classes and element order, not measured; the purchase itself is a click (its wiring is judged from comment-blanked source;")
  console.log("  the door's owner checks are lib/voice/number-provisioning.ts's own and are not re-run here); the server page")
  console.log("  (admin/phone-settings/page.tsx) is judged from comment-blanked source; the two server actions run on a fake database with")
  console.log("  the session, the ledger and the provider modules as seams — no RLS, no live schema.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_VB_FAIL (threw)`); process.exit(1) })
