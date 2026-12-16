#!/usr/bin/env tsx
/**
 * scripts/wave159-fh-guard.ts (npm run test:wave159-fh) — WAVE 159 · ROUND QZ · LANE FH.
 * Contacts (/crm), Listings (/dashboard/listings) and Transactions (/dashboard/transactions), their empty and error states.
 *
 * WHAT IT PROVES, by DRIVING the product's own page modules (react-dom/server over the awaited server page) on the in-memory
 * supabase client (scripts/in-memory-supabase.ts — it RESOLVES a refusal as { data: null, error } exactly as supabase-js does):
 *
 *   L · LISTINGS fail closed. L1 a refused `listings` read renders ONE failure card ("We couldn't load your listings just now."
 *       · "Nothing has been changed." · "Try again") and none of the empty-tenant board: no "0 total", no zero tiles, no
 *       "create your first", no New-Listing call to action, no Market Intelligence card. L2 a refused `agents` read is a
 *       failure, never "Finishing your account setup". L3 a refused `offers` read is a PARTIAL failure: the listing renders and
 *       the board says offers are unavailable. L4 an active listing with no stage date is left OUT of Avg Days on Market
 *       ("—"), never averaged in as a real 0. POSITIVE CONTROLS: a successful read renders the listing (no failure card), the
 *       empty tenant renders the TRUE empty state (no failure card), a refused-nothing agents read with no row still says
 *       "Finishing your account setup", a listing WITH a stage date is averaged.
 *   T · TRANSACTIONS fail closed. T1 `getTransactions` answering { success: false } renders ONE failure card and none of the
 *       empty pipeline (no "0 total", no "$0.0M", no "No active transactions", no create buttons, no risk scan, no lost-deals
 *       board). T2 a refused `agents` read is a failure. T3 the status chip and the tiles agree through ONE vocabulary: an
 *       under_contract deal is labelled "Under Contract" (never the "Active" fallback) and is counted an open deal; the
 *       pipeline volume is its price. T4 a refused `deal_health_scores` read is PARTIAL: At Risk reads "—", the rows say
 *       health is unavailable. T5 the lost-deals board says a refusal in plain words (no raw database text). POSITIVE
 *       CONTROLS: a successful empty read renders "No transactions yet" with "$0" (no failure card); closed deals are not open.
 *   C · CONTACTS. C1 the count line under the H1 is a count only when the read succeeded (contactsCountLabel, driven) and the
 *       page wires it; C2 the failure card says it in plain words with a real Try-again button and the raw database text is
 *       rendered by neither the list nor the book strip; C3 one contact-type spelling (tabs, chip, book) — CONTACT_TYPE_LABELS;
 *       C4 the contact header shows BOTH phones when both are listed (owner ruling), driven through ContactHeaderCard.
 *
 * Red at base:  W159FH_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fh-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fh-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FH_PASS | WAVE159_FH_FAIL · BLIND SPOTS
 *
 * SIMULATED: no live database, no row security, no browser (client effects do not run — the CRM page's client-side read
 * states are proven through the module they render, plus a stripped-source wiring check). Stubbed with registerHooks (counted,
 * never a product edit): server-only, next/cache, next/headers, next/link, next/navigation; @/lib/supabase/server and
 * @/lib/supabase/client (the in-memory client + auth.getUser answering the seat); resolveUserTeam (not under test); every
 * app/actions module (a failing stub) except getTransactions and getDealAutopsiesAction, which answer the shapes those
 * actions document (app/actions/transactions.ts:36-90, app/actions/deal-autopsies.ts:49-74); and six heavy client children of
 * the pages (the New-Listing wizard button, the Market Intelligence card, the CMA sheet, the status picker, the CMA scan
 * button, the transactions command strip) as MARKERS, so a check can see whether the page drew them. Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159FH_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FH = { React: null as any, client: null as any, tx: null as any, autopsies: null as any }
const S = "globalThis.__FH"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const marker = (name: string) => `export function ${name}(p) { const R = ${S}.React; return R.createElement('div', { 'data-stub': '${name}' }) }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/crm'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.client }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.client }`,
  "@/lib/kernel/resolve-user-team": "export async function resolveUserTeam(){ return { teamId: null } }",
}
/** Heavy client children → markers (the decision under test is the PAGE's: does it draw them). */
const MARKER_FILES: Record<string, string> = {
  "app/dashboard/listings/listings-new-button.tsx": "ListingsNewButton",
  "app/components/dashboard/listings/market-intelligence-panel.tsx": "MarketIntelligencePanel",
  "app/components/dashboard/listings/cma-history-sheet.tsx": "CmaHistorySheet",
  "app/components/dashboard/listings/listing-status-select.tsx": "ListingStatusSelect",
  "app/components/dashboard/listings/mass-cma-button.tsx": "MassCMAButton",
  "app/dashboard/transactions/components/transaction-command-strip.tsx": "TransactionCommandStrip",
  // An ASYNC server component: react-dom/server's synchronous renderer cannot wait for it, so the PAGE renders it as a
  // marker and T5 drives the real one directly (imported with a `?real` query, which this hook lets through).
  "app/dashboard/transactions/deals-lost-board.tsx": "DealsLostBoard",
}
const ACTION_OVERRIDES: Record<string, string> = {
  "app/actions/transactions.ts": `export const getTransactions = async () => ${S}.tx`,
  "app/actions/deal-autopsies.ts": `export const getDealAutopsiesAction = async () => ${S}.autopsies ?? { success: true, observations: [] }`,
}
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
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
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (!String(r.url ?? "").includes("?real")) for (const [f, name] of Object.entries(MARKER_FILES)) if (path === realUrl(f)) return { url: dataUrl(marker(name)), shortCircuit: true }
    for (const [f, src] of Object.entries(ACTION_OVERRIDES)) if (path === realUrl(f)) return { url: dataUrl(src), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string, query = ""): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p) + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").trim()

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const USER = "00000000-0000-4000-8000-0000000000a1", AGENT = "00000000-0000-4000-8000-0000000000b1", TENANT = "00000000-0000-4000-8000-0000000000c1"
const LISTING = "00000000-0000-4000-8000-0000000000d1"
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const dayAhead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
function world(o: { listings?: Row[]; offers?: Row[]; health?: Row[]; refuse?: Record<string, string>; noAgent?: boolean } = {}) {
  const c: any = memSupabase({
    agents: o.noAgent ? [] : [{ id: AGENT, user_id: USER, brokerage_id: TENANT }],
    users: [{ id: USER, first_name: "Jordan", last_name: "Reyes", brokerage_id: TENANT }],
    brokerages: [{ id: TENANT, name: "Larkhaven Realty Group", logo_url: null }],
    listings: o.listings ?? [],
    offers: o.offers ?? [],
    deal_health_scores: o.health ?? [],
  }, { refuse: o.refuse ?? {} })
  c.auth = { getUser: async () => ({ data: { user: { id: USER } }, error: null }) }
  return c
}
const activeListing = (over: Row = {}): Row => ({ id: LISTING, agent_id: AGENT, address: "157 Tidewater Drive", city: "Port Wren", state: "FL", list_price: 450500, status: "active", lifecycle_stage: "ACTIVE", bedrooms: 4, bathrooms: 2.5, sqft: 1890, created_at: daysAgo(20), stage_updated_at: null, showing_count: 0, deleted_at: null, ...over })
const DENIED = "permission denied for table"

async function main() {
  console.log(`wave159-fh-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FH.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
    const e = console.error, w = console.warn, l = console.log
    console.error = () => {}; console.warn = () => {}; console.log = () => {}
    try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
  }
  /** Await the server page, then render the tree it returns. Text is what a person reads; html keeps the markers. */
  const drive = async (Page: any, client: any): Promise<{ html: string; text: string }> => {
    G.__FH.client = client
    const el = await quiet(() => Promise.resolve(Page()))
    if (el && typeof el === "object" && "__threw" in (el as any)) return { html: `THREW ${(el as any).__threw}`, text: `THREW ${(el as any).__threw}` }
    let html = ""
    const e = console.error; console.error = () => {}
    try { html = renderToStaticMarkup(el as any) } catch (x) { html = `THREW ${String((x as Error)?.message ?? x).slice(0, 300)}` } finally { console.error = e }
    return { html, text: visible(html) }
  }

  // ═══ L · LISTINGS ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("L · /dashboard/listings — a refused read is said, never drawn as the empty board")
  const LP = await load("app/dashboard/listings/page.tsx")
  check("[load] the listings page module loads from ROOT", typeof LP.default === "function", LP.__err)
  if (typeof LP.default === "function") {
    const failCard = (t: string) => /We couldn.t load your listings just now/.test(t) && /Nothing has been changed/.test(t) && /Try again/.test(t)
    const r1 = await drive(LP.default, world({ listings: [activeListing()], refuse: { listings: `${DENIED} listings` } }))
    const leaks = [
      /0 total/.test(r1.text) && "\"0 total\"",
      /No listings found|no listings yet/i.test(r1.text) && "the empty-board copy",
      /Create (your first )?Listing|create your first/i.test(r1.text) && "a create-your-first call to action",
      /data-stub="ListingsNewButton"/.test(r1.html) && "the New Listing button",
      /data-stub="MarketIntelligencePanel"/.test(r1.html) && "the Market Intelligence card",
      /Active Listings|Avg Days on Market/.test(r1.text) && "the zero tiles",
    ].filter(Boolean)
    check("L1 NEGATIVE — a REFUSED listings read renders one failure card (couldn't load · nothing changed · Try again) and none of the empty board",
      failCard(r1.text) && leaks.length === 0, { failCard: failCard(r1.text), leaks, text: r1.text.slice(0, 400) })
    const r1b = await drive(LP.default, world({ listings: [activeListing()] }))
    check("L1 POSITIVE CONTROL — the same page with the read ANSWERED renders the listing and no failure card",
      /157 Tidewater Drive/.test(r1b.text) && !failCard(r1b.text) && /1 total/.test(r1b.text), r1b.text.slice(0, 400))
    const r1c = await drive(LP.default, world({ listings: [] }))
    check("L1 POSITIVE CONTROL — the empty tenant (read answered, no rows) renders the TRUE empty state, not the failure card",
      /no listings yet|No listings found/i.test(r1c.text) && !failCard(r1c.text) && /0 total/.test(r1c.text), r1c.text.slice(0, 400))

    const r2 = await drive(LP.default, world({ listings: [activeListing()], refuse: { agents: `${DENIED} agents` } }))
    check("L2 NEGATIVE — a REFUSED agents read is a failure card, never \"Finishing your account setup\"",
      failCard(r2.text) && !/Finishing your account setup/.test(r2.text), r2.text.slice(0, 300))
    const r2b = await drive(LP.default, world({ noAgent: true }))
    check("L2 POSITIVE CONTROL — an answered agents read with NO row still says \"Finishing your account setup\" (m348 rule kept)",
      /Finishing your account setup/.test(r2b.text) && !failCard(r2b.text), r2b.text.slice(0, 300))

    const r3 = await drive(LP.default, world({ listings: [activeListing()], offers: [{ id: "o1", listing_id: LISTING, status: "submitted" }], refuse: { offers: `${DENIED} offers` } }))
    check("L3 NEGATIVE — a REFUSED offers read is a partial failure: the listing renders AND the board says offers are unavailable",
      /157 Tidewater Drive/.test(r3.text) && /Offers unavailable/i.test(r3.text) && !failCard(r3.text), r3.text.slice(0, 500))
    const r3b = await drive(LP.default, world({ listings: [activeListing()], offers: [{ id: "o1", listing_id: LISTING, status: "submitted" }] }))
    check("L3 POSITIVE CONTROL — an answered offers read shows the listing's offer, and no \"unavailable\" notice",
      /1 [Oo]ffer/.test(r3b.text) && !/Offers unavailable/i.test(r3b.text), r3b.text.slice(0, 500))

    const domTile = (html: string) => { const m = /Avg Days on Market<\/p><p[^>]*>([^<]*)</.exec(html); return m ? m[1].trim() : null }
    const r4 = await drive(LP.default, world({ listings: [activeListing({ stage_updated_at: null })] }))
    check("L4 NEGATIVE — an active listing with NO stage date is left out of Avg Days on Market (\"—\"), never averaged in as 0",
      domTile(r4.html) === "—", { tile: domTile(r4.html) })
    const r4b = await drive(LP.default, world({ listings: [activeListing({ stage_updated_at: daysAgo(10) })] }))
    check("L4 POSITIVE CONTROL — a listing WITH a stage date 10 days ago is averaged (the finder reads the tile)", domTile(r4b.html) === "10", { tile: domTile(r4b.html) })
    const r4c = await drive(LP.default, world({ listings: [] }))
    check("L4 NEGATIVE — zero listings: Avg Days on Market reads \"—\" (a fabricated 0 sat beside Total Volume's \"—\")", domTile(r4c.html) === "—", { tile: domTile(r4c.html) })

    // L5 — identity: the row shows the listing's own photo where one is on file (a generic house sat where it belongs).
    const PHOTO = "https://photos.example.test/157-tidewater.jpg"
    const r5 = await drive(LP.default, world({ listings: [activeListing({ primary_photo_url: PHOTO })] }))
    check("L5 NEGATIVE — a listing with a photo on file shows THAT photo on its row (primary_photo_url is read and drawn)",
      r5.html.includes(`src="${PHOTO}"`), r5.html.match(/<img[^>]*>/g) ?? "no <img> on the board")
    const r5b = await drive(LP.default, world({ listings: [activeListing({ primary_photo_url: null })] }))
    check("L5 POSITIVE CONTROL — with no photo on file the row still renders (the house glyph, no broken <img>)",
      /157 Tidewater Drive/.test(r5b.text) && !/<img\b/.test(r5b.html), r5b.html.match(/<img[^>]*>/g) ?? "")

    // L6 — the screen's name leads: the H1 "My Listings" (the nav item's words) comes BEFORE the action strip.
    const h1At = r1b.html.search(/<h1\b/), stripAt = r1b.html.indexOf(`href="/dashboard/listings/analytics"`)
    const h1Text = /<h1[^>]*>([^<]*)</.exec(r1b.html)?.[1] ?? null
    check("L6 NEGATIVE — the page title is \"My Listings\" and it renders before the toolbar (it was \"Listing Command Center\", under five wrapping actions)",
      h1Text === "My Listings" && h1At >= 0 && stripAt >= 0 && h1At < stripAt, { h1Text, h1At, stripAt })
    check("L6 POSITIVE CONTROL — the finder sees both the H1 and the toolbar on the answered board", h1At >= 0 && stripAt >= 0, { h1At, stripAt })
  }

  // ═══ T · TRANSACTIONS ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("T · /dashboard/transactions — a refused read is said; the chip and the tiles speak one vocabulary")
  const TP = await load("app/dashboard/transactions/page.tsx")
  check("[load] the transactions page module loads from ROOT", typeof TP.default === "function", TP.__err)
  const deal = (id: string, status: string, price: number, over: Row = {}): Row => ({ id, agent_id: AGENT, brokerage_id: TENANT, property_address: `${id} Tidewater Drive`, deal_type: "seller", status, purchase_price: price, close_date: null, estimated_close_date: null, ...over })
  const THREE = [
    deal("157", "under_contract", 649000, { estimated_close_date: dayAhead(14) }),
    deal("675", "closed", 389900, { close_date: dayAhead(-40), actual_close_date: dayAhead(-40) }),
    deal("416", "closed", 362500, { close_date: dayAhead(-290), actual_close_date: dayAhead(-290) }),
  ]
  if (typeof TP.default === "function") {
    const failCard = (t: string) => /We couldn.t load your transactions just now/.test(t) && /Nothing has been changed/.test(t) && /Try again/.test(t)
    G.__FH.tx = { success: false, error: "Your transactions could not be read right now. Try again in a moment.", data: [] }
    G.__FH.autopsies = { success: true, observations: [] }
    const t1 = await drive(TP.default, world())
    const leaks = [
      /0 total/.test(t1.text) && "\"0 total\"",
      /\$0\.0M/.test(t1.text) && "\"$0.0M\"",
      /No (active )?transactions/.test(t1.text) && "the empty-pipeline copy",
      /Create from Contact|Convert from Offer|convert an accepted offer/i.test(t1.text) && "create buttons",
      /Scan my open deals/.test(t1.text) && "the risk-scan button",
      (/data-stub="DealsLostBoard"/.test(t1.html) || /autopsied|reviewed|Deals Lost|Lost deals/.test(t1.text)) && "the lost-deals board",
      /Active Deals|Open Deals|At Risk/.test(t1.text) && "the zero tiles",
    ].filter(Boolean)
    check("T1 NEGATIVE — getTransactions answering { success: false } renders one failure card and none of the empty pipeline",
      failCard(t1.text) && leaks.length === 0, { failCard: failCard(t1.text), leaks, text: t1.text.slice(0, 400) })
    G.__FH.tx = { success: true, data: [] }
    const t1b = await drive(TP.default, world())
    check("T1 POSITIVE CONTROL — an answered EMPTY read renders the true empty state, no failure card",
      /No (active )?transactions/.test(t1b.text) && !failCard(t1b.text), t1b.text.slice(0, 500))
    const volEmpty = (/Pipeline Volume<\/p><p[^>]*>([^<]*)</.exec(t1b.html) ?? [])[1]?.trim() ?? null
    check("T1 NEGATIVE — an empty pipeline's volume reads \"$0\", not \"$0.0M\"", volEmpty === "$0", { volEmpty })

    G.__FH.tx = { success: true, data: THREE }
    const t2 = await drive(TP.default, world({ refuse: { agents: `${DENIED} agents` } }))
    check("T2 NEGATIVE — a REFUSED agents read is a failure card, never \"Finishing your account setup\"",
      failCard(t2.text) && !/Finishing your account setup/.test(t2.text), t2.text.slice(0, 300))
    const t2b = await drive(TP.default, world({ noAgent: true }))
    check("T2 POSITIVE CONTROL — an answered agents read with NO row still says \"Finishing your account setup\"", /Finishing your account setup/.test(t2b.text), t2b.text.slice(0, 300))

    const t3 = await drive(TP.default, world())
    const tile = (html: string, label: string) => { const m = new RegExp(`${label}</p><p[^>]*>([^<]*)<`).exec(html); return m ? m[1].trim() : null }
    const openTile = tile(t3.html, "(?:Active|Open) Deals"), volTile = tile(t3.html, "Pipeline Volume")
    const chips = [...t3.html.matchAll(/data-slot="badge"[^>]*>([^<]*)</g)].map((m) => m[1].trim())
    check("T3 NEGATIVE — the under_contract deal is labelled \"Under Contract\" (never the \"Active\" fallback) and the open-deal tile counts it (1, $649K)",
      chips.includes("Under Contract") && !chips.includes("Active") && openTile === "1" && volTile === "$649K", { chips, openTile, volTile })
    check("T3 POSITIVE CONTROL — the chip finder reads the labels: the closed deals carry \"Closed\" (both layouts)", chips.filter((c) => c === "Closed").length >= 2, chips)

    // T4 runs on a deal BOTH trees count as open (status pending), so its positive control is a control at base too.
    G.__FH.tx = { success: true, data: [...THREE, deal("212", "pending", 512000, { estimated_close_date: dayAhead(20) })] }
    const t4 = await drive(TP.default, world({ health: [{ transaction_id: "212", overall_score: 40, risk_level: "high", scored_at: daysAgo(1) }], refuse: { deal_health_scores: `${DENIED} deal_health_scores` } }))
    const atRisk = (html: string) => { const m = /At Risk<\/p><p[^>]*>([^<]*)</.exec(html); return m ? m[1].trim() : null }
    check("T4 NEGATIVE — a REFUSED health read is partial: At Risk reads \"—\" (never 0) and the deals say health is unavailable",
      atRisk(t4.html) === "—" && /Health scores unavailable/i.test(t4.text) && /212 Tidewater Drive/.test(t4.text), { atRisk: atRisk(t4.html) })
    const t4b = await drive(TP.default, world({ health: [{ transaction_id: "212", overall_score: 40, risk_level: "high", scored_at: daysAgo(1) }] }))
    check("T4 POSITIVE CONTROL — an answered health read counts the high-risk open deal (At Risk 1)", atRisk(t4b.html) === "1", { atRisk: atRisk(t4b.html) })
  }
  const DLB = await load("app/dashboard/transactions/deals-lost-board.tsx", "?real")
  if (typeof DLB.DealsLostBoard === "function") {
    G.__FH.autopsies = { success: false, error: `${DENIED} deal_autopsy_observations` }
    const el = await quiet(() => DLB.DealsLostBoard())
    const text = visible(renderToStaticMarkup(el as any))
    check("T5 NEGATIVE — the lost-deals board says a refused read in plain words: no raw database text",
      !/permission denied/i.test(text) && /couldn.t load|could not be read/i.test(text), text.slice(0, 300))
    G.__FH.autopsies = { success: true, observations: [] }
    const ok = visible(renderToStaticMarkup((await DLB.DealsLostBoard()) as any))
    check("T5 POSITIVE CONTROL — an answered empty read is the empty board, not the refusal", !/couldn.t load|could not be read/i.test(ok) && /0 (reviewed|autopsied)/.test(ok), ok.slice(0, 300))
  } else check("[load] the lost-deals board loads", false, DLB.__err)

  // ═══ C · CONTACTS ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · /crm — a refused read is not a count; one plain sentence; one type spelling; both phones")
  const STRIP = await load("app/crm/components/contacts-analytics-strip.tsx")
  const page = code("app/crm/page.tsx"), strip = code("app/crm/components/contacts-analytics-strip.tsx")
  // C1 — the count line. Driven through the helper the page renders, plus the wiring on stripped source.
  const countLabel = STRIP.contactsCountLabel
  check("C1 NEGATIVE — the count line under a REFUSED read is not a number (\"0 contacts\" sat under two failure panels)",
    typeof countLabel === "function" && !/\d/.test(countLabel({ loading: false, error: "x", count: 0 })), typeof countLabel === "function" ? countLabel({ loading: false, error: "x", count: 0 }) : AT_BASE ? "ABSENT AT BASE (contactsCountLabel)" : "contactsCountLabel did not load")
  check("C1 POSITIVE CONTROL — an answered read is counted (9 → \"9 contacts\", 1 → \"1 contact\", 0 → \"0 contacts\")",
    typeof countLabel === "function" && countLabel({ loading: false, error: null, count: 9 }) === "9 contacts" && countLabel({ loading: false, error: null, count: 1 }) === "1 contact" && countLabel({ loading: false, error: null, count: 0 }) === "0 contacts")
  const countIgnoresError = (src: string) => /`\$\{displayedContacts\.length\} contact/.test(src) && !/contactsCountLabel\(/.test(src)
  check("C1 NEGATIVE — the CRM header renders its count through contactsCountLabel (the base printed `${n} contacts` whatever the error)",
    !countIgnoresError(page) && /contactsCountLabel\(\{\s*loading,\s*error,\s*count:\s*displayedContacts\.length\s*\}\)/.test(page))
  check("C1 POSITIVE CONTROL — the finder recognizes the base header", countIgnoresError("{loading ? \"Loading...\" : `${displayedContacts.length} contact${displayedContacts.length !== 1 ? \"s\" : \"\"}`}"))
  // C2 — plain words, a real button, no raw text.
  const rendersRawError = (src: string) => /\{error && \(\s*<div[^>]*>\s*\{error\}/.test(src) || /reading of your book: \{error\}/.test(src)
  check("C2 NEGATIVE — neither the list nor the book strip renders the raw reason; both render ContactsReadFailure",
    !rendersRawError(page) && !rendersRawError(strip) && /\{error && !loading && \(\s*<ContactsReadFailure\b/.test(page) && /<ContactsReadFailure\b/.test(strip))
  check("C2 POSITIVE CONTROL — the finder recognizes both base shapes",
    rendersRawError(`{error && (\n<div className="p-4">\n{error}\n<button>Retry</button></div>)}`) && rendersRawError(`No number below is a reading of your book: {error}`))
  if (typeof STRIP.ContactsReadFailure === "function") {
    const html = renderToStaticMarkup(h(STRIP.ContactsReadFailure, { title: "We couldn't load your contacts just now.", onRetry: () => {} }))
    const t = visible(html)
    check("C2 the failure card says it plainly (couldn't load · nothing changed) with a real <button> \"Try again\" (it was an underlined word)",
      /We couldn't load your contacts just now\./.test(t) && /Nothing has been changed/.test(t) && /<button[^>]*>(?:<svg[\s\S]*?<\/svg>)?\s*Try again\s*<\/button>/.test(html) && /role="alert"/.test(html), html.slice(0, 400))
  } else check("C2 the failure card exists", false, AT_BASE ? "ABSENT AT BASE (ContactsReadFailure)" : STRIP.__err)
  // C3 — one spelling of each contact type.
  const TYPES = await load("lib/contact-types.ts")
  const ownSpelling = (src: string) => /"Buyers and Sellers"/.test(src) || /CONTACT_TYPE_LABELS\[t\]\s*\+\s*"s"/.test(src)
  check("C3 NEGATIVE — the CRM type tabs carry no spelling of their own (\"Buyers and Sellers\", hand-made plurals) — they say CONTACT_TYPE_LABELS",
    !ownSpelling(page) && /\{t === "all" \? "All Contacts" : CONTACT_TYPE_LABELS\[t\]\}/.test(page))
  check("C3 POSITIVE CONTROL — the finder recognizes the base tab labels", ownSpelling(`{t === "all" ? "All Contacts" : t === "both" ? "Buyers and Sellers" : CONTACT_TYPE_LABELS[t] + "s"}`))
  check("C3 NEGATIVE — the book's \"By type\" breakdown labels its keys with contactTypeLabel (it printed the raw key \"Both\")",
    /<Breakdown label="By type" counts=\{analytics\.by_type\} labelFor=\{contactTypeLabel\}/.test(strip) && typeof TYPES.contactTypeLabel === "function" && TYPES.contactTypeLabel("both") === TYPES.CONTACT_TYPE_LABELS?.both)
  check("C3 POSITIVE CONTROL — the one label is the chip's label (contactTypeLabel(\"both\") = CONTACT_TYPE_LABELS.both = \"Buyer and Seller\")", TYPES.CONTACT_TYPE_LABELS?.both === "Buyer and Seller" && /contactTypeLabel\(contact\.contact_type\)/.test(page))
  // C4 — both phones (owner ruling), driven through the header card.
  const CHC = await load("app/crm/components/contact-header-card.tsx")
  if (typeof CHC.ContactHeaderCard === "function") {
    const props = (contact: Row) => ({ contact, agentId: AGENT, brokerageId: TENANT, aiPilotLevel: null, onAIPilotChange() {}, onAddNote() {}, onSendSMS() {}, onSendEmail() {}, onChannelToggle: async () => {} })
    const draw = (contact: Row) => { const e = console.error; console.error = () => {}; try { return visible(renderToStaticMarkup(h(CHC.ContactHeaderCard, props(contact)))) } catch (x) { return `THREW ${String((x as Error)?.message ?? x).slice(0, 200)}` } finally { console.error = e } }
    const both = draw({ id: "c1", first_name: "Mateo", last_name: "Hollis", phone: "(555) 012-3037", phone_secondary: "(555) 019-8800" })
    check("C4 NEGATIVE — a contact with two phones listed shows BOTH on the contact header (owner ruling)", /\(555\) 012-3037/.test(both) && /\(555\) 019-8800/.test(both), both.slice(0, 300))
    const one = draw({ id: "c1", first_name: "Mateo", last_name: "Hollis", phone: "(555) 012-3037", phone_secondary: "(555) 012-3037" })
    check("C4 POSITIVE CONTROL — the primary phone renders; the same number listed twice is shown once", /\(555\) 012-3037/.test(one) && (one.match(/\(555\) 012-3037/g) ?? []).length === 1 && !/\(2nd\)/.test(one), one.slice(0, 300))
  } else check("[load] the contact header card loads", false, CHC.__err)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FH_PASS" : "WAVE159_FH_FAIL")
  console.log(`BLIND SPOTS: no browser — the CRM page's client effects do not run, so its read states are proven through the helpers it
  renders (contactsCountLabel, ContactsReadFailure) plus a stripped-source wiring check, not by mounting the page; layout (wrapping,
  stacking, truncation at 360–1440) is not measured here — the integrator re-captures the running app; getTransactions and
  getDealAutopsiesAction are stubbed with the shapes they document (their own reads are proven by their lanes' guards); six heavy
  client children are markers; the "Try again" links are not followed.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
