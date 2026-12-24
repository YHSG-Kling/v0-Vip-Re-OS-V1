#!/usr/bin/env tsx
/**
 * scripts/wave159-sc-guard.ts (npm run test:wave159-sc) — WAVE 159 · ROUND QZ · SCREEN PASS 5 · LANE SC.
 * Contacts, Listings, Transactions, Coordinator and Compliance: the defects the independent reviewer saw on the after-1d67
 * captures, each proven gone by DRIVING the product's own modules (the route handler called, the server pages awaited and
 * rendered with react-dom/server, the client components rendered) on the in-memory supabase client
 * (scripts/in-memory-supabase.ts — it RESOLVES a refusal as { data: null, error } exactly as supabase-js does).
 *
 *   C1 "With a portal login" reads the SAME source User Management lists as "Portal clients": the brokerage's users rows of
 *      the portal-client type (lib/portal/portal-clients-read.ts contactsWithPortalLogin). The book counted contacts.has_login
 *      alone and said 0 beside "Portal clients (2)" — live, 4 portal users and not one contact carrying the link stamp.
 *      A refused users read is null ("not counted"), never 0.
 *   C2 the book's subtitle says whose totals they are in words (no "counted server-side"), and no empty state names an
 *      import the screen does not offer.
 *   L1 a listing row takes its status, contract price and "Open the deal" only from a deal the viewer is ON (agentsOnDeal —
 *      the Transactions door's rule and the live row policy); a colleague's deal on the listing no longer reads "Under
 *      Contract · Open the deal" beside a Transactions screen that rightly does not list it.
 *   L2/T1 an expected closing day that has PASSED on an open deal reads as overdue (Listings row; Transactions' strip and
 *      rows), never as a future date — and it no longer drops off "Next closings" silently.
 *   T2 the risk scan's AI-off line is the ONE AI-off notice (names who can turn it on), not "no AI provider is configured".
 *   K1 the coordinator setup card no longer promises "Deals lists the deals assigned to you" / "Open your deals" while no deal
 *      can be assigned (no profile); one card.
 *   P1 the compliance hero's action matches "nothing waiting" ("Check content now" → the AI review box), not "Open the review
 *      queue"; P2 the quiet window's four "nothing" cards fold into one that still states every measurement; P3 a refused
 *      CDA read is said, never drawn as an empty queue.
 *   F1/F2 the financials review card and the Financial Actions say their sentence whole at 390 (no truncate / line clamp;
 *      "See it" wraps under the text); F3 the GCI chart's legend has a row of its own; F4 plain words ("Contribution
 *      margin, year to date"; no P&L lines "above" on an empty screen).
 * Every NEGATIVE is red on the base tree; every one has a POSITIVE CONTROL that is green on both.
 *
 * Red at base:  W159SC_ROOT=<base-qz5> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-sc-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-sc-guard.ts
 * Last lines:   N passed, M failed · WAVE159_SC_PASS | WAVE159_SC_FAIL · BLIND SPOTS
 *
 * SIMULATED: no live database, no row security, no browser. Stubbed with registerHooks (counted, never a product edit):
 * server-only, next/cache, next/headers, next/link, next/navigation; SEAMS (every export answers through G.__Q.over) for the
 * session and service clients, requireAuth, resolveUserTeam; every app/actions module is a stub answering G.__Q.act; heavy
 * client children of the pages are MARKERS. Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159SC_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (the wave159-fq4-guard harness, verbatim in shape) ─────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Q = { React: null as any, act: {} as Record<string, (...a: any[]) => any>, over: {} as Record<string, (...a: any[]) => any> }
G.__Q.seam = (file: string, name: string) => {
  const f = (...a: any[]) => { const o = G.__Q.over[`${file}#${name}`]; return o ? o(...a) : undefined }
  return new Proxy(f, { get: (t: any, k: any) => (typeof k === "symbol" || k in t ? Reflect.get(t, k) : String(k)) })
}
const S = "globalThis.__Q"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('REDIRECT ' + u) }; export function notFound(){ throw new Error('NOT_FOUND') }",
}
function exportNames(file: string | URL): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const p = part.trim()
      if (!p || /^type\s/.test(p)) continue
      names.add((p.split(/\s+as\s+/)[1] ?? p).trim())
    }
  }
  return [...names].filter((n) => n && n !== "default")
}
const actionStub = (file: string | URL) => exportNames(file).map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return f ? f(...a) : ({ ok: false, success: false, error: "guard stub" }) }`).join("\n") || "export {}"
const SEAMS = ["lib/supabase/server.ts", "lib/supabase/service.ts", "lib/kernel/api-auth.ts", "lib/kernel/resolve-user-team.ts"]
const seamStub = (rel: string, file: string | URL) => exportNames(file).map((n) => `export const ${n} = ${S}.seam(${JSON.stringify(rel)}, ${JSON.stringify(n)})`).join("\n") || "export {}"
const marker = (name: string) => `export function ${name}(p) { const R = ${S}.React; return R.createElement('div', { 'data-stub': '${name}' }) }`
const MARKER_FILES: Record<string, string> = {
  "app/dashboard/listings/listings-new-button.tsx": "ListingsNewButton",
  "app/components/dashboard/listings/market-intelligence-panel.tsx": "MarketIntelligencePanel",
  "app/components/dashboard/listings/cma-history-sheet.tsx": "CmaHistorySheet",
  "app/components/dashboard/listings/listing-status-select.tsx": "ListingStatusSelect",
  "app/components/dashboard/listings/mass-cma-button.tsx": "MassCMAButton",
  "app/dashboard/transactions/components/transaction-command-strip.tsx": "TransactionCommandStrip",
  "app/dashboard/transactions/deals-lost-board.tsx": "DealsLostBoard",
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    const parent = String(ctx?.parentURL ?? "")
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    for (const rel of SEAMS) if (path === realUrl(rel)) return { url: dataUrl(seamStub(rel, new URL(path))), shortCircuit: true }
    for (const [f, name] of Object.entries(MARKER_FILES)) if (path === realUrl(f)) return { url: dataUrl(marker(name)), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()
async function quiet<T>(f: () => Promise<T>): Promise<T | { __threw: string }> {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const USER = uuid(0xa1), AGENT = uuid(0xb1), OTHER_AGENT = uuid(0xb2), TENANT = uuid(0xc1), OTHER_TENANT = uuid(0xc2), LISTING = uuid(0xd1)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const dayAhead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
function client(tables: Record<string, Row[]>, refuse: Record<string, string> = {}) {
  const c: any = memSupabase({
    users: [{ id: USER, first_name: "Jordan", last_name: "Reyes", brokerage_id: TENANT, user_type: "agent" }],
    agents: [{ id: AGENT, user_id: USER, brokerage_id: TENANT }],
    brokerages: [{ id: TENANT, name: "Larkhaven Realty Group", logo_url: null }],
    ...tables,
  }, { refuse })
  c.auth = { getUser: async () => ({ data: { user: { id: USER } }, error: null }) }
  return c
}
const DENIED = "permission denied for table"

async function main() {
  console.log(`wave159-sc-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__Q.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any) => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `THREW ${String((x as Error)?.message ?? x).slice(0, 300)}` } finally { console.error = e } }
  const useSession = (c: any) => { G.__Q.over["lib/supabase/server.ts#createClient"] = async () => c; G.__Q.over["lib/supabase/server.ts#createServerClient"] = async () => c }
  G.__Q.over["lib/kernel/resolve-user-team.ts#resolveUserTeam"] = async () => ({ teamId: null })
  const drivePage = async (Page: any, c: any) => {
    useSession(c)
    const el = await quiet(() => Promise.resolve(Page()))
    if (el && typeof el === "object" && "__threw" in (el as any)) return { html: `THREW ${(el as any).__threw}`, text: `THREW ${(el as any).__threw}` }
    const html = render(el)
    return { html, text: visible(html) }
  }

  // ═══ C · CONTACTS ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · /crm — one source for portal logins; the book says whose totals they are; no door that is not there")
  const RT = await load("app/api/contacts/analytics/route.ts")
  check("[load] the contacts analytics route loads from ROOT", typeof RT.GET === "function", RT.__err)
  if (typeof RT.GET === "function") {
    const book = (over: Row[] = []): Row[] => [
      // Helen and Aisha: portal clients (a users row of the portal-client type, same brokerage, same email) — and, as live, NO
      // link stamp on their contact rows.
      { id: uuid(0x101), brokerage_id: TENANT, agent_id: AGENT, email: "helen.castillo@mail.example", contact_user_id: null, has_login: false, status: "active", deleted_at: null },
      { id: uuid(0x102), brokerage_id: TENANT, agent_id: AGENT, email: " Aisha.Morgan@mail.example ", contact_user_id: null, has_login: false, status: "active", deleted_at: null },
      // Not portal clients: one whose email is a STAFF login, one whose email is a portal login in ANOTHER brokerage.
      { id: uuid(0x103), brokerage_id: TENANT, agent_id: AGENT, email: "bianca.ortega@larkhaven.example", contact_user_id: null, has_login: false, status: "qualified", deleted_at: null },
      { id: uuid(0x104), brokerage_id: TENANT, agent_id: AGENT, email: "olivia.bennett@mail.example", contact_user_id: null, has_login: false, status: "active", deleted_at: null },
      ...over,
    ]
    const people: Row[] = [
      { id: uuid(0x201), brokerage_id: TENANT, user_type: "contact", email: "helen.castillo@mail.example" },
      { id: uuid(0x202), brokerage_id: TENANT, user_type: "contact", email: "aisha.morgan@mail.example" },
      { id: uuid(0x203), brokerage_id: TENANT, user_type: "agent", email: "bianca.ortega@larkhaven.example" },
      { id: uuid(0x204), brokerage_id: OTHER_TENANT, user_type: "contact", email: "olivia.bennett@mail.example" },
    ]
    const ask = async (contacts: Row[], svcUsers: Row[], refuseUsers = false) => {
      useSession(client({ contacts }))
      G.__Q.over["lib/kernel/api-auth.ts#requireAuth"] = async () => ({ ok: true, userId: USER, brokerageId: TENANT, agentId: AGENT, userType: "agent" })
      G.__Q.over["lib/supabase/service.ts#createServiceClient"] = () => memSupabase({ users: svcUsers }, { refuse: refuseUsers ? { users: `${DENIED} users` } : {} })
      const res: any = await quiet(() => RT.GET())
      if (res && "__threw" in res) return { threw: res.__threw }
      return (await res.json())?.analytics ?? null
    }
    const a = await ask(book(), people)
    check("C1 NEGATIVE (red at base) — Helen and Aisha hold portal logins (User Management lists them as Portal clients) and their contacts carry no stamp: the book counts 2, not 0; a staff login and another brokerage's portal login with a book contact's email do NOT count",
      a?.with_login === 2, a)
    const refused = await ask(book(), people, true)
    check("C1 NEGATIVE (red at base) — a REFUSED portal-client read is null (\"not counted\"), never a 0 that reads as \"nobody has a login\"",
      refused?.with_login === null && refused?.total === 4, refused)
    const flagged = await ask([{ id: uuid(0x105), brokerage_id: TENANT, agent_id: AGENT, email: "x@mail.example", contact_user_id: null, has_login: true, status: "active", deleted_at: null }], [])
    check("C1 POSITIVE CONTROL — with no portal users, a contact flagged has_login still counts 1 and an unflagged book counts 0 (the finder sees both answers)",
      flagged?.with_login === 1 && (await ask([book()[3]], []))?.with_login === 0, flagged)
    check("C2 NEGATIVE (red at base) — the route says whose book the totals are (an agent: \"own\")", a?.scope === "own", a?.scope ?? null)
  }
  const STRIP = await load("app/crm/components/contacts-analytics-strip.tsx")
  if (typeof STRIP.ContactsAnalyticsStrip === "function") {
    const t = visible(render(h(STRIP.ContactsAnalyticsStrip, {})))
    check("C2 NEGATIVE (red at base) — the book's subtitle is plain words (no \"counted server-side\", no role list); before the scope is known it still says search and tabs don't change the totals",
      !/counted server-side|brokerage-wide for a/.test(t) && /Search and tabs below don.t change these totals/.test(t), t.slice(0, 300))
  } else check("[load] the contacts book strip loads", false, STRIP.__err)
  const stripCode = code("app/crm/components/contacts-analytics-strip.tsx")
  check("C2 NEGATIVE (red at base) — the empty book no longer says \"an empty book, not a failed read\" (developer wording); the own/brokerage lines are both written",
    !/not a failed read/.test(stripCode) && /Totals for your own contacts/.test(stripCode) && /Totals for every contact in your brokerage/.test(stripCode))
  const IA = await load("app/components/shared/intent-affordance.tsx")
  check("C2 NEGATIVE (red at base) — the empty-book prompt and the empty list name no import (My Contacts offers Add Contact only)",
    typeof IA.EMPTY_BOOK_PROMPT === "string" && !/import/i.test(IA.EMPTY_BOOK_PROMPT) && !/import a list/.test(code("app/crm/page.tsx")) && /Add Contact/.test(code("app/crm/page.tsx")), IA.EMPTY_BOOK_PROMPT ?? IA.__err)
  check("C2 POSITIVE CONTROL — the finder flags the base wording", /import/i.test("Nothing here to ask about yet — add or import your first records") && /counted server-side/.test("Everything you are allowed to see, counted server-side"))

  // ═══ L · LISTINGS ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("L · /dashboard/listings — a row follows only a deal the viewer is on; a passed closing day reads overdue")
  const LP = await load("app/dashboard/listings/page.tsx")
  check("[load] the listings page loads from ROOT", typeof LP.default === "function", LP.__err)
  const listing = (over: Row = {}): Row => ({ id: LISTING, agent_id: AGENT, address: "120 Marsh Hawk Lane", city: "Port Wren", state: "FL", list_price: 389000, status: "pending", lifecycle_stage: "UNDER_CONTRACT", bedrooms: 3, bathrooms: 3, sqft: 1680, created_at: daysAgo(60), stage_updated_at: daysAgo(10), showing_count: 0, deleted_at: null, primary_photo_url: null, ...over })
  const deal = (over: Row = {}): Row => ({ id: uuid(0x5001), listing_id: LISTING, agent_id: AGENT, buyer_agent_id: null, seller_agent_id: null, brokerage_id: TENANT, status: "under_contract", purchase_price: 384000, estimated_close_date: dayAhead(12), close_date: null, actual_close_date: null, contract_closing_date: null, deleted_at: null, created_at: daysAgo(4), ...over })
  if (typeof LP.default === "function") {
    const other = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal({ agent_id: OTHER_AGENT })] }))
    check("L1 NEGATIVE (red at base) — a COLLEAGUE's deal on my listing (I am on no side of it) does not drive my row: no \"Open the deal\", no $384,000 contract price; the row says no deal of mine is on Transactions",
      !/Open the deal/.test(other.text) && !/\$384,000/.test(other.text) && /\$389,000/.test(other.text) && /No deal of yours on Transactions yet/.test(other.text), other.text.slice(0, 600))
    const mine = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal()] }))
    const sellerSide = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal({ agent_id: OTHER_AGENT, seller_agent_id: AGENT })] }))
    check("L1 POSITIVE CONTROL — my own deal (agent_id), and a deal where I am the seller's agent, still drive the row (\"Open the deal\" at the contract price)",
      /Open the deal/.test(mine.text) && /\$384,000/.test(mine.text) && /Open the deal/.test(sellerSide.text), { mine: mine.text.slice(0, 300), sellerSide: sellerSide.text.slice(0, 300) })
    const late = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal({ estimated_close_date: dayAhead(-1) })] }))
    check("L2 NEGATIVE (red at base) — an expected close that PASSED yesterday reads \"Expected close … has passed — update the date or close the deal\", not \"closing … (expected)\"",
      /Expected close \S+ has passed — update the date or close the deal/.test(late.text) && !/closing \S+ \(expected\)/.test(late.text), late.text.slice(0, 600))
    check("L2 POSITIVE CONTROL — a close 12 days ahead still reads \"closing … (expected)\" with no overdue line",
      /closing \S+ \(expected\)/.test(mine.text) && !/has passed/.test(mine.text), mine.text.slice(0, 300))
  }

  // ═══ T · TRANSACTIONS ════════════════════════════════════════════════════════════════════════════════════════════════
  section("T · /dashboard/transactions — a passed closing day is overdue; the AI-off line is the one notice")
  const TP = await load("app/dashboard/transactions/page.tsx")
  check("[load] the transactions page loads from ROOT", typeof TP.default === "function", TP.__err)
  const tx = (id: number, over: Row = {}): Row => ({ id: uuid(id), agent_id: AGENT, brokerage_id: TENANT, property_address: "157 Tidewater Drive, Port Wren, FL", deal_type: "seller", status: "under_contract", purchase_price: 446000, close_date: null, estimated_close_date: dayAhead(12), ...over })
  if (typeof TP.default === "function") {
    G.__Q.act.getDealAutopsiesAction = async () => ({ success: true, observations: [] })
    G.__Q.act.getTransactions = async () => ({ success: true, data: [tx(0x6001), tx(0x6002, { property_address: "120 Marsh Hawk Lane, Port Wren, FL", purchase_price: 384000, estimated_close_date: dayAhead(-1) })], scopeKind: "own" })
    const t1 = await drivePage(TP.default, client({ deal_health_scores: [] }))
    check("T1 NEGATIVE (red at base) — an open deal whose expected close passed yesterday is SAID: \"120 Marsh Hawk Lane passed 1 day ago\" in a closing-date-passed line, and its row says the date passed",
      /Closing date passed — update it or close the deal: 120 Marsh Hawk Lane passed 1 day ago/.test(t1.text) && /closing date \S+ passed|passed — update the date/.test(t1.text), t1.text.slice(0, 900))
    check("T1 POSITIVE CONTROL — the deal 12 days out still reads \"157 Tidewater Drive in 12 days\" under Next closing",
      /Next closing: 157 Tidewater Drive in 12 days/.test(t1.text), (/Next closing[^.]{0,80}/.exec(t1.text)?.[0]) ?? t1.text.slice(0, 300))
    check("T2 NEGATIVE (red at base) — with no AI provider the risk scan names who can turn it on (the ONE AI-off notice, with the brokerage), never \"no AI provider is configured\"",
      !/no AI provider is configured/.test(t1.text) && /The AI risk scan is turned off for Larkhaven Realty Group — ask your broker to turn it on/.test(t1.text), (/AI Portfolio Risk Scan[\s\S]{0,300}/.exec(t1.text)?.[0]) ?? t1.text.slice(0, 300))
    check("T2 POSITIVE CONTROL — the finder flags the base sentence", /no AI provider is configured/.test("The AI risk scan is unavailable here — no AI provider is configured."))
  }

  // ═══ K · COORDINATOR ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("K · /dashboard/coordinator — no promise of deals that cannot be assigned yet; one card")
  const co = code("app/dashboard/coordinator/page.tsx")
  const PROMISE = /Until then, Deals lists the deals assigned to you/
  check("K1 POSITIVE CONTROL — the finder flags the base sentence", PROMISE.test("…beside your name. Until then, Deals lists the deals assigned to you."))
  const gate = co.slice(co.indexOf("if (!coordinatorId || !coordinator)"), co.indexOf("THE ONE WORKLOAD READ") > 0 ? co.indexOf("THE ONE WORKLOAD READ") : co.indexOf("getCoordinatorDashboard("))
  check("K1 NEGATIVE (red at base) — the no-profile card no longer promises Deals lists assigned deals, and offers its Deals link only when deals ARE assigned (or to a non-coordinator, whose own deals are there)",
    gate.length > 0 && !PROMISE.test(gate) && /offerDeals\s*=\s*!viewerIsCoordinator\s*\|\|\s*assignedDeals\.length\s*>\s*0/.test(gate) && /\{offerDeals && \(/.test(gate), gate.slice(0, 200))
  check("K1 NEGATIVE (red at base) — one centered card (no two-column grid of unequal cards); the assigned list lives inside it",
    !/lg:grid-cols-2/.test(gate) && /mx-auto max-w-2xl/.test(gate) && (gate.match(/<Card\b/g) ?? []).length === 1, (gate.match(/<Card\b/g) ?? []).length)

  // ═══ P · COMPLIANCE ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("P · /dashboard/compliance — the hero's action fits the state; the quiet window is one card; a refused CDA read is said")
  const CS = await load("app/dashboard/compliance/components/os/compliance-command-strip.tsx")
  if (typeof CS.ComplianceCommandStrip === "function") {
    const un = render(h(CS.ComplianceCommandStrip, { pendingApprovalsCount: 0, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0 }))
    const a = (un.match(/<a[^>]*>/) ?? [""])[0]
    check("P1 NEGATIVE (red at base) — \"Nothing is waiting on you\" is paired with \"Check content now\" (→ the AI Compliance Review box), not \"Open the review queue\"; still the primary button",
      /Nothing is waiting on you/.test(visible(un)) && /Check content now/.test(visible(un)) && !/Open the review queue/.test(visible(un)) && /href="#ai-compliance-review"/.test(a) && /bg-primary/.test(a), { a, text: visible(un).slice(0, 300) })
    const waiting = render(h(CS.ComplianceCommandStrip, { pendingApprovalsCount: 3, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0 }))
    check("P1 POSITIVE CONTROL — with 3 items waiting the action is still \"Review Content\" → #pending", /Review Content/.test(visible(waiting)) && /href="#pending"/.test(waiting))
  } else check("[load] the compliance command strip loads", false, CS.__err)
  check("P1 NEGATIVE (red at base) — the AI Compliance Review card carries the anchor the action lands on", /<Card id="ai-compliance-review"/.test(code("app/dashboard/compliance/components/os/ai-compliance-review-panel.tsx")))
  const cp = code("app/dashboard/compliance/page.tsx")
  // PIN MOVED (wave 159 round QZ, lane TC): the quiet window's one card folded INTO the banner above it (the banner already said
  // "Nothing checked yet"; the card said "Nothing to report yet" under it). Same rule, judged where it now lives: in the quiet
  // window ONE place states the score and the radar (not measured), what is clear and what could not be read, and the separate
  // not-scored card, radar and "Nothing open in" card yield to it. Rendered, not read from source (lane TC's test:wave159-tc P1).
  const foldHtml = typeof CS.ComplianceCommandStrip === "function" ? render(h(CS.ComplianceCommandStrip, { pendingApprovalsCount: 0, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0, quiet: { clear: ["Exceptions", "Audit feed"], unread: ["Document access"] } })) : ""
  const fold = visible(foldHtml)
  check("P2 NEGATIVE (red at base) — in the quiet window ONE card states the score (not scored), the radar (not measured), what is clear and what could not be read; the separate not-scored card, radar and \"Nothing open in\" card yield to it",
    /risk score and the risk radar are not measured/.test(fold) && /Nothing open in: Exceptions · Audit feed/.test(fold) && /Couldn't load: Document access — not counted as clear/.test(fold)
      && /quiet=\{quietWindow \? \{ clear: nothingOpenIn, unread \} : null\}/.test(cp) && !/data-testid="compliance-nothing-to-report"/.test(cp)
      && /\{!quietWindow && <ComplianceRiskRadar/.test(cp) && /\{!quietWindow && \(nothingOpenIn\.length > 0/.test(cp), fold.slice(0, 300))
  check("P2 NEGATIVE (red at base) — the CDA queue is read on the server with the panel's own reader; an empty queue joins \"Nothing open in\", a refused one \"Couldn't load\"; the panel shows only with something in it",
    /listCdasForComplianceReviewAction\(\)/.test(cp) && /\["cda", "Commission disbursement authorizations"\]/.test(cp) && /if \(!cdaQueue\.success\) unread\.push\("Commission disbursement authorizations"\)/.test(cp) && /\{show\.cda && \(/.test(cp) && /id="cda-queue"/.test(cp))
  check("P2 POSITIVE CONTROL — the measurement gates stay: the score card still asks windowReviewed, and the radar still takes measured={windowReviewed …}",
    /riskScore\s*&&\s*windowReviewed\s*&&/.test(cp) && /<ComplianceRiskRadar\s+measured=\{windowReviewed/.test(cp))
  const panel = code("app/dashboard/compliance/components/os/cda-review-panel.tsx")
  const SWALLOW = /if \(res\.success\) setItems\(res\.items\)\s*\n\s*setLoading\(false\)/
  check("P3 POSITIVE CONTROL — the finder flags the base reload that dropped a refusal", SWALLOW.test("    if (res.success) setItems(res.items)\n    setLoading(false)"))
  check("P3 NEGATIVE (red at base) — a refused CDA read sets a failure the panel SAYS (\"We couldn't read the authorizations…\", Try again), never the empty-queue line",
    !SWALLOW.test(panel) && /else setLoadFailed\(true\)/.test(panel) && /loadFailed \? \(/.test(panel) && /We couldn&apos;t read the authorizations waiting for review/.test(panel))

  // ═══ F · FINANCIALS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · /dashboard/financials — the review card and the actions say their sentence whole; the chart legend has its own row")
  const CUT = /\btruncate\b|line-clamp-/
  check("F POSITIVE CONTROL — the finder flags a truncated title and a clamped description", CUT.test('<h3 class="font-semibold truncate">') && CUT.test('<p class="text-xs line-clamp-2">') && !CUT.test('<h3 class="font-semibold break-words">'))
  const FS = await load("app/dashboard/financials/components/os/financial-command-strip.tsx")
  if (typeof FS.FinancialCommandStrip === "function") {
    const html = render(h(FS.FinancialCommandStrip, { role: "broker", periodSummary: { mtdRevenue: 0, pendingCommissions: 0 }, priority: { id: "p", title: "1 item to review", description: "Log December's operating expenses — Nothing has been logged for this month yet.", urgency: "medium", ctaLabel: "See it", ctaHref: "#actions" } }))
    const row = (/<div[^>]*data-priority-row[^>]*>[\s\S]*$/.exec(html) ?? [""])[0]
    const h3 = (html.match(/<h3[^>]*>/) ?? [""])[0]
    const desc = (html.match(/<p[^>]*>Log December/) ?? [""])[0]
    check("F1 NEGATIVE (red at base) — the review card's title and description are not cut (no truncate, no line clamp), and below 640px \"See it\" wraps to its own row (w-full sm:w-auto in a wrapping row)",
      row.length > 0 && /flex-wrap/.test((row.match(/<div[^>]*>/) ?? [""])[0]) && !CUT.test(h3) && !CUT.test(desc) && /<div class="w-full sm:w-auto[^"]*"><a[^>]*href="#actions"/.test(html), { h3, desc })
    check("F1 POSITIVE CONTROL — the card still says its title, its description and its action", /1 item to review/.test(visible(html)) && /Nothing has been logged/.test(visible(html)) && /See it/.test(visible(html)))
  } else check("[load] the financial command strip loads", false, FS.__err)
  const FA = await load("app/dashboard/financials/components/os/financial-action-stack.tsx")
  if (typeof FA.FinancialActionStack === "function") {
    const html = render(h(FA.FinancialActionStack, { actions: [{ id: "a", title: "Record expenses", description: "No expenses are logged this month, so net profit can't be computed yet.", priority: "medium", type: "expense", href: "#e" }] }))
    const p = (html.match(/<p[^>]*>No expenses are logged/) ?? [""])[0]
    check("F2 NEGATIVE (red at base) — a Financial Action's reason is said whole (no line clamp cutting \"net profit can't be…\")", p.length > 0 && !CUT.test(p), p)
  } else check("[load] the financial action stack loads", false, FA.__err)
  const chart = code("app/dashboard/financials/brokerage/pl-trend-chart.tsx")
  check("F3 NEGATIVE (red at base) — the GCI chart's legend is a wrapping row above the plot, not recharts' fixed 36px <Legend> that let \"GCI\" sit on the $60K line",
    !/<Legend\b/.test(chart) && /data-chart-legend/.test(chart) && /flex-wrap/.test(chart) && /"GCI"/.test(chart) && /"Agent payouts"/.test(chart) && /"Company dollar"/.test(chart))
  const books = code("app/dashboard/financials/brokerage/page.tsx"), entry = code("app/dashboard/financials/brokerage/scoped-expense-entry.tsx")
  check("F4 NEGATIVE (red at base) — plain words: \"Contribution margin, year to date\" (not \"Ledger truth\"), and the expense form no longer points at P&L lines \"above\" that an empty screen does not have",
    !/Ledger truth/.test(books) && /Contribution margin, year to date/.test(books) && !/expense lines above/.test(entry) && /feed your monthly P&amp;L once a deal closes/.test(entry))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_SC_PASS" : "WAVE159_SC_FAIL")
  console.log(`BLIND SPOTS: no live database and no row security — C1 proves the route reads the brokerage's portal-client users rows on
  the service client after the session gate and counts the caller's own book against them; the live row policies are not run. The
  transactions page's deal list is the getTransactions stub (its scope is proven by lane QQ's guards); the listings page's deal filter
  is driven with the in-memory client. K1 and P2/P3 read stripped source (the coordinator page is driven by wave159-fp2-guard I6 and
  the compliance page's many actions are not mounted here). No browser: layout at 360–1440 (the coordinator card at 1440, the
  compliance fold at 390) is not measured here — the integrator re-captures the running app.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
