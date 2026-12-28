#!/usr/bin/env tsx
/**
 * scripts/wave159-xb-guard.ts (npm run test:wave159-xb) — WAVE 159 · ROUND QZ · LANE XB.
 *
 * score-F09: buyer-portal-properties (19) and seller-portal (20), both with correctness at 3, because the buyer and seller
 * portals disagreed with the title and lender portals about whether a home is under contract. FIX-LANE-RULES-10 rule 4: find
 * the writer, decide PRODUCT vs FIXTURE, never hide a fact.
 *
 *   A. FIXTURE (scripts/preview/fixtures.ts) — the product keeps these in step, the fixture did not:
 *      · an IN-ESCROW deal with no listing_id is a home outside the tenant's listings (offer-bridge.ts writes listing_id from the
 *        offer), so it never sits at the address of a tenant listing (the seventh deal printed "342 Lantern Point Road" — the
 *        fixture's "one active listing with no contract on it");
 *      · a deal ON a tenant listing carries that listing's seller_contact_id (offer-bridge.ts resolves it from the listing).
 *   B. PRODUCT — the product does NOT keep listing.status in step with a deal created through the compliance gate (lane FQ4
 *      recorded it; the agent's board derives its row from the deal), so the readers show the true state:
 *      · lib/kernel/portal.ts portalListingsInEscrow — gated, tenant-pinned, returns listing ids only;
 *      · lib/portal/saved-homes.ts savedHomeMarketState — the card's market state (row status, or under contract by the deal);
 *      · the buyer's cards, compare columns and coming-soon cards say "Under contract" and lead with asking the agent;
 *      · lib/portal/resolve-seller-context.ts reads the seller's OWN deal through the kernel deal gate (the session read was
 *        empty for a contact), and sellerListingStage makes the seller home's badge and "What this means" — and the seller's
 *        listing page — agree with it.
 *   C. The cheap 4s: the seller's request form folds to one button; the empty card bands; the compare card UNDER the homes it
 *      compares, its "Your fit" row in every column and an outline agent button; the two over-promising subtitles; the narrow
 *      showing button's icon; the odd last card at 768; "N new matches" drawn as the link it is.
 *   D. Registration: the guard chain runs test:wave159-xb exactly once.
 *
 * Red at base:  W159XB_ROOT=<an export of eaed13409> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-xb-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-xb-guard.ts
 * Every NEGATIVE is red at base; every POSITIVE CONTROL is green on both trees. Last lines: N passed, M failed ·
 * WAVE159_XB_PASS | WAVE159_XB_FAIL · BLIND SPOTS. SIMULATED: no database, no network, no browser.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
// PROOF REACH: the modules below load at runtime from W159XB_ROOT; these erased type-only imports state the dependency.
import type {} from "../lib/kernel/portal"
import type {} from "../lib/portal/saved-homes"
import type {} from "../lib/portal/seller-context-presentation"
import type {} from "../lib/portal/resolve-seller-context"
import type {} from "./preview/fixtures"

const ROOT = process.env.W159XB_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed (strings kept: props and class lists ARE strings) — a tombstone is not a use (CLAUDE.md §2). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

type Row = Record<string, any>
const BRK = "00000000-0000-4000-8000-0000000000b1", OTHER_BRK = "00000000-0000-4000-8000-0000000000b2"
const C1 = "00000000-0000-4000-8000-0000000000c1", C2 = "00000000-0000-4000-8000-0000000000c2"
const L = (n: number) => `00000000-0000-4000-8000-00000000010${n}`

// ── seams: modules load from ROOT; Next-only specifiers are stubbed; the gate and the two clients answer from G.__XB ──────────
const G = globalThis as any
G.__XB = { React: null as any, pathname: "/portal/c1/properties", session: null as any, svc: null as any, access: { ok: false } as Row }
const S = "globalThis.__XB"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/image": `export default function Image(p) { return ${S}.React.createElement('img', { src: p.src, alt: p.alt }) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u) { throw new Error('redirect ' + u) }; export function notFound() { throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient() { const c = ${S}.session; if (!c) throw new Error('no session client in this check'); return c }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { const c = ${S}.svc; if (!c) throw new Error('no service client in this check'); return c }`,
  // THE GATE (lib/kernel/portal.ts portalLayoutClient imports it dynamically): admitted or refused as the check sets it.
  "@/lib/portal/require-contact-access": `export async function requireContactAccess(contactId, opts) { return ${S}.access }`,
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
    const parent = String(ctx?.parentURL ?? "")
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    // a COMPONENT's server actions are inert here (nothing is clicked)
    if (/\.tsx$/.test(parent.split("?")[0]) && path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { threw: string }> => {
  const e = console.error; console.error = () => {}
  try { return await f() } catch (x) { return { threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e }
}
/** The street line, normalised ("342 Lantern Point Road, Port Wren" → "342 lantern point road"). */
const street = (a: unknown) => String(a ?? "").split(",")[0].toLowerCase().replace(/\s+/g, " ").trim()

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__XB.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const ESCROW = new Set(["under_contract", "pending", "clear_to_close"]) // lib/transactions/transaction-status.ts TRANSACTION_STATUSES_IN_ESCROW

  // ═══ A. THE FIXTURE ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the fixture keeps listings and deals the way the product's writer does")
  {
    const FX = await load("scripts/preview/fixtures.ts")
    const db = fn(FX, "buildFixtures") ? (FX.buildFixtures() as Record<string, Row[]>) : {}
    const listings = (db.listings ?? []).filter((l) => l.brokerage_id === FX.TENANT)
    const deals = (db.transactions ?? []).filter((t) => t.brokerage_id === FX.TENANT)
    /** An in-escrow deal with NO listing_id that sits at the address of one of the tenant's own listings. */
    const unlinkedOnListing = (ls: Row[], ts: Row[]) => ts.filter((t) => !t.listing_id && ESCROW.has(String(t.status)) && ls.some((l) => street(l.address) === street(t.property_address)))
      .map((t) => `${t.property_address} (${t.status}, no listing_id)`)
    check("A1 POSITIVE CONTROL — the finder flags an unlinked pending deal at a listing's address, and passes one at an outside address",
      unlinkedOnListing([{ address: "342 Lantern Point Road" }], [{ status: "pending", listing_id: null, property_address: "342 Lantern Point Road" }]).length === 1
        && unlinkedOnListing([{ address: "342 Lantern Point Road" }], [{ status: "pending", listing_id: null, property_address: "342 Larkspur Court" }]).length === 0)
    const bad = unlinkedOnListing(listings, deals)
    check(`A1 NEGATIVE (red at base: "342 Lantern Point Road (pending, no listing_id)") — no in-escrow deal outside the tenant's listings carries a tenant listing's address (${deals.length} deals, ${listings.length} listings)`,
      deals.length >= 7 && listings.length >= 8 && bad.length === 0, bad)
    // The writer's rule: a deal ON a listing carries the listing's seller (offer-bridge.ts: seller_contact_id ← listing.seller_contact_id).
    const byId = new Map(listings.map((l) => [l.id, l]))
    const sellerless = deals.filter((t) => t.listing_id && byId.get(t.listing_id)?.seller_contact_id && t.seller_contact_id !== byId.get(t.listing_id)?.seller_contact_id)
      .map((t) => `${t.property_address}: deal seller ${t.seller_contact_id ?? "none"} vs listing seller ${byId.get(t.listing_id)?.seller_contact_id}`)
    const linkedWithSeller = deals.filter((t) => t.listing_id && byId.get(t.listing_id)?.seller_contact_id).length
    check("A2 NEGATIVE (red at base: the deal on 120 Marsh Hawk Lane named no seller) — every deal on a listing that names its seller carries that seller_contact_id",
      linkedWithSeller >= 1 && sellerless.length === 0, { linkedWithSeller, sellerless })
    const helen = FX.PERSONAS?.seller?.contactId
    const helensDeal = deals.find((t) => t.seller_contact_id === helen && ESCROW.has(String(t.status)))
    check("A2 POSITIVE — Helen (the seller persona) is on an in-escrow deal on her own listing, so her portal can read it through clientTransactionFilter",
      !!helensDeal && byId.get(helensDeal.listing_id)?.seller_contact_id === helen, helensDeal ? { addr: helensDeal.property_address, status: helensDeal.status } : "no deal names Helen as seller")
    const lantern = listings.find((l) => street(l.address) === "342 lantern point road")
    check("A3 POSITIVE CONTROL — the fixture's narrative still holds: 342 Lantern Point Road is an ACTIVE tenant listing with no deal linked to it",
      !!lantern && lantern.status === "active" && !deals.some((t) => t.listing_id === lantern.id), lantern ? { status: lantern.status } : "listing absent")
    const grace = deals.find((t) => t.status === "pending" && !t.listing_id)
    check("A3 POSITIVE — the pending outside deal (its loan and title order follow it) is kept, at its own address: nothing was hidden",
      !!grace && !!grace.property_address && (db.title_orders ?? []).some((o) => o.transaction_id === grace.id && o.property_address === grace.property_address), grace?.property_address)
  }

  // ═══ B. THE READERS ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the buyer's and seller's portals read the deal, not only the listing row")
  {
    // B1 — the kernel's one question: which of these listing ids have a deal in escrow.
    const K = await load("lib/kernel/portal.ts")
    const inEscrow = fn(K, "portalListingsInEscrow")
    const svcDeals = () => memSupabase({ transactions: [
      { id: "t1", brokerage_id: BRK, listing_id: L(1), status: "under_contract", purchase_price: 446000, contact_id: C2, deleted_at: null },
      { id: "t2", brokerage_id: BRK, listing_id: L(2), status: "closed", purchase_price: 500000, contact_id: C2, deleted_at: null },
      { id: "t3", brokerage_id: OTHER_BRK, listing_id: L(3), status: "pending", purchase_price: 600000, contact_id: C2, deleted_at: null },
      { id: "t4", brokerage_id: BRK, listing_id: L(4), status: "clear_to_close", purchase_price: 700000, contact_id: C2, deleted_at: "2026-12-01T00:00:00Z" },
      { id: "t5", brokerage_id: BRK, listing_id: L(5), status: "pending", purchase_price: 410000, contact_id: C2, deleted_at: null },
    ] })
    G.__XB.access = { ok: true, brokerageId: BRK, userId: "u1" }
    G.__XB.svc = svcDeals()
    const ask = [L(1), L(2), L(3), L(4), L(5), "not-a-uuid", null]
    const got = inEscrow ? ((await quiet(() => inEscrow(memSupabase({}), C1, ask))) as any) : null
    const ids = got?.ids instanceof Set ? [...got.ids].sort() : null
    check("B1 NEGATIVE (red at base: absent) — portalListingsInEscrow answers the in-escrow listings of the GATE's tenant only (not closed, not deleted, not another tenant's)",
      !!ids && JSON.stringify(ids) === JSON.stringify([L(1), L(5)]) && got.unavailable === false, got ?? absent("portalListingsInEscrow"))
    check("B1 NEGATIVE — it returns listing ids and nothing else: no deal id, price or party crosses (CLAUDE.md §5)",
      !!got && Object.keys(got).sort().join(",") === "ids,unavailable" && !!ids && ids.every((x) => typeof x === "string" && !/^t\d$/.test(x)), got && Object.keys(got))
    G.__XB.access = { ok: false, error: "refused" }
    const refusedGate = inEscrow ? ((await quiet(() => inEscrow(memSupabase({}), C1, [L(1)]))) as any) : null
    G.__XB.access = { ok: true, brokerageId: BRK, userId: "u1" }
    G.__XB.svc = memSupabase({ transactions: [] }, { refuse: { transactions: "permission denied for table transactions" } })
    const refusedRead = inEscrow ? ((await quiet(() => inEscrow(memSupabase({}), C1, [L(1)]))) as any) : null
    check("B1 POSITIVE CONTROL — a refused gate and a refused read both FAIL CLOSED: unavailable, no ids (the card keeps the listing's own status)",
      refusedGate?.unavailable === true && refusedGate.ids?.size === 0 && refusedRead?.unavailable === true && refusedRead.ids?.size === 0, { refusedGate, refusedRead })

    // B2 — the card's market state.
    const SH = await load("lib/portal/saved-homes.ts")
    const market = fn(SH, "savedHomeMarketState")
    const tenantRow = (listing_id: string, status: string | null, deleted_at: string | null = null) => ({ source: "brokerage_listing", listing_id, listings: { status, deleted_at } })
    const escrow = new Set([L(1)])
    const m1 = market ? market(tenantRow(L(1), "active"), escrow) : null
    const m2 = market ? market(tenantRow(L(2), "pending"), escrow) : null
    const m3 = market ? market(tenantRow(L(3), "active"), escrow) : null
    const m4 = market ? market({ source: "rentcast", listing_id: null, listings: null }, escrow) : null
    const m5 = market ? market(tenantRow(L(5), "active", "2026-12-01T00:00:00Z"), escrow) : null
    check("B2 NEGATIVE (red at base: absent) — a saved tenant home whose row says ACTIVE reads \"under contract\" when a deal is in escrow on it; a row already \"pending\" reads the same",
      m1?.underContract === true && m1.words === "under contract" && m2?.underContract === true && m2.words === "under contract", { m1, m2, err: SH.__err ?? (market ? null : absent("savedHomeMarketState")) })
    check("B2 POSITIVE CONTROL — still listed stays still listed; an archived listing is no longer listed; a non-tenant home claims nothing (null)",
      !!market && m3?.status === "active" && m3.underContract === false && m5?.words === "no longer listed" && m4 === null, { m3, m4, m5 })

    // B3 — the seller's stage.
    const SCP = await load("lib/portal/seller-context-presentation.ts")
    const stage = fn(SCP, "sellerListingStage")
    check("B3 NEGATIVE (red at base: absent) — an ACTIVE listing whose seller's deal is in escrow is \"under_contract\" (under_contract, pending and clear_to_close alike)",
      !!stage && stage("active", "under_contract") === "under_contract" && stage("active", "pending") === "under_contract" && stage("active", "clear_to_close") === "under_contract", stage ? null : absent("sellerListingStage"))
    check("B3 POSITIVE CONTROL — no deal (or a closed / lost one) leaves the listing's own status; no listing at all is pre_listing",
      !!stage && stage("active", null) === "active" && stage("coming_soon", "lost") === "coming_soon" && stage(null, null, false) === "pre_listing", null)

    // B4 — resolveSellerContext reads the seller's OWN deal through the deal gate (the session sees none, as live).
    const RS = await load("lib/portal/resolve-seller-context.ts")
    const resolve = fn(RS, "resolveSellerContext")
    const listingRow = { id: L(1), seller_contact_id: C1, brokerage_id: BRK, address: "120 Marsh Hawk Lane", city: "Port Wren", state: "FL", list_price: 389000, status: "active", listing_date: "2026-11-14",
      go_live_date: null, mls_live_date_actual: null, go_live_confirmed_at: null, go_live_confirmed_source: null, mls_live_date_basis: null, mls_live_timezone: null, bedrooms: 3, bathrooms: 2, sqft: 1680, public_remarks: null, primary_photo_url: null }
    const session = () => memSupabase({ contacts: [{ id: C1, first_name: "Helen", last_name: "Castillo", agent_id: "a1" }], listings: [listingRow], listing_metrics: [], transactions: [] })
    const service = (rows: Row[]) => memSupabase({ transactions: rows })
    const deal = (over: Row) => ({ id: "d1", brokerage_id: BRK, listing_id: L(1), contact_id: C2, buyer_contact_id: null, seller_contact_id: C1, status: "under_contract", created_at: "2026-12-01T00:00:00Z", ...over })
    G.__XB.access = { ok: true, brokerageId: BRK, userId: "u-helen" }
    G.__XB.svc = service([deal({})])
    const own = resolve ? ((await quiet(() => resolve(session(), C1))) as any) : null
    check("B4 NEGATIVE (red at base: the session read found no deal) — the seller's own in-escrow deal is found through the kernel deal gate: transactionId and dealStatus",
      own?.transactionId === "d1" && own?.dealStatus === "under_contract" && !own?.dealUnavailable, own ? { transactionId: own.transactionId, dealStatus: own.dealStatus, threw: own.threw } : RS.__err ?? absent("resolveSellerContext"))
    G.__XB.svc = service([deal({ id: "d2", seller_contact_id: null }), deal({ id: "d3", brokerage_id: OTHER_BRK })])
    const others = resolve ? ((await quiet(() => resolve(session(), C1))) as any) : null
    check("B4 NEGATIVE (red at base: no deal read through the gate) — the gated read RAN (dealUnavailable false) and another person's deal on the listing (seller not named) and another tenant's deal are NOT the seller's: no transactionId, no stage",
      !!others && !others.threw && others.dealUnavailable === false && others.transactionId === null && (others.dealStatus ?? null) === null, others)
    G.__XB.svc = memSupabase({ transactions: [] }, { refuse: { transactions: "permission denied for table transactions" } })
    const refused = resolve ? ((await quiet(() => resolve(session(), C1))) as any) : null
    check("B4 POSITIVE CONTROL — a refused deal read is SAID (dealUnavailable), never folded into \"no deal\"",
      !!refused && !refused.threw && refused.dealUnavailable === true && refused.transactionId === null, refused)
    const home = code("app/portal/[contactId]/seller-home.tsx")
    check("B5 NEGATIVE (red at base) — the seller home judges its stage ONCE (sellerListingStage over the deal) and hands it to the status card",
      /listingStatus = sellerListingStage\(context\.listing\?\.status, dashboard\.dealStatus/.test(home) && /<ListingStatsCard[^>]*stage=\{listingStatus\}/.test(home))
    check("B5 POSITIVE CONTROL — the finder sees the base shape (the stage read from the listing row alone)", /listingStatus = context\.listing\?\.status \?\? "pre_listing"/.test('const listingStatus = context.listing?.status ?? "pre_listing"'))
    check("B5 NEGATIVE (red at base) — with an offer in escrow the quiet line does not say \"nothing new yet in offers\", and a refused deal read is named",
      /!inEscrow && "offers"/.test(home) && /dealUnavailable && "sale status"/.test(home))
    const lp = code("app/portal/[contactId]/listing/page.tsx")
    const stageReads = (s: string) => (s.match(/listingStatus=\{listing\.status\}/g) ?? []).length
    check("B5 NEGATIVE (red at base: three cards fed listing.status) — the seller's listing page judges the same one stage and feeds it to its stage cards and its under-contract test",
      /listingStage = sellerListingStage\(listing\.status, context\.dealStatus/.test(lp) && stageReads(lp) === 0 && (lp.match(/listingStatus=\{listingStage\}/g) ?? []).length >= 3 && /isUnderContract = listingStage ===/.test(lp), { stageReads: stageReads(lp) })
    check("B5 POSITIVE CONTROL — the counter finds the base's listing.status feed in a specimen", stageReads("<A listingStatus={listing.status} /><B listingStatus={listing.status} />") === 2)

    // B6 — the status card shows the stage it is given.
    const LSC = await load("app/components/portal/ListingStatsCard.tsx")
    const Stats = fn(LSC, "ListingStatsCard")
    const lst = { id: L(1), address: "120 Marsh Hawk Lane", list_price: 389000, listing_status: "active", status: "active" }
    const uc = Stats ? render(h(Stats, { listing: lst, metrics: null, stage: "under_contract", contactId: C1 })) : ""
    const plain = Stats ? render(h(Stats, { listing: lst, metrics: null, contactId: C1 })) : ""
    check("B6 NEGATIVE (red at base: \"Active\") — handed the under-contract stage, the seller's status card says \"Under Contract\", not \"Active\"",
      /Under Contract/.test(visible(uc)) && !/\bActive\b/.test(visible(uc)), visible(uc).slice(0, 200) || LSC.__err)
    check("B6 POSITIVE CONTROL — with no stage the card still reads the listing's own \"Active\"", /\bActive\b/.test(visible(plain)), visible(plain).slice(0, 200))
    const cardClass = (html: string) => (html.match(/^<div data-slot="card" class="([^"]*)"/) ?? [])[1] ?? ""
    check("B6 NEGATIVE (red at base: py-6 over the content's py-5 — a ~44 px band) — the status card's own vertical padding is 0; its content keeps py-5",
      /\bpy-0\b/.test(cardClass(uc)) && !/\bpy-6\b/.test(cardClass(uc).replace(/\bpy-0\b/, "")) && /data-slot="card-content" class="[^"]*\bpy-5\b/.test(uc), cardClass(uc))
  }

  // ═══ B7. THE BUYER'S CARDS ═════════════════════════════════════════════════════════════════════════════════════════════
  section("B7 · the buyer's cards, compare columns and coming-soon cards say what the board says")
  {
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const verb = PF.SHOWING_REQUEST_VERB ?? "Request a showing"
    const searches = [{ id: "a1", alert_name: "Port Wren 3-bed under $640k", bedrooms_min: 3, bathrooms_min: 2, min_price: 380000, max_price: 640000, zip_codes: null, cities: ["Port Wren"], property_types: null, frequency: "daily", is_active: true, last_run_at: null, last_match_count: 2 }]
    const UC = { status: "pending", words: "under contract", underContract: true }, LIVE = { status: "active", words: "still listed", underContract: false }
    const saved = [
      { id: "s1", listing_id: L(1), source: "brokerage_listing", property_address: "157 Tidewater Drive", city: "Port Wren", list_price: 450500, bedrooms: 4, bathrooms: 2.5, sqft: 1890, ai_match_score: 91, primary_photo_url: null, saved_at: "2026-12-01", market: UC },
      { id: "s2", listing_id: L(6), source: "brokerage_listing", property_address: "342 Lantern Point Road", city: "Port Wren", list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, ai_match_score: 77, primary_photo_url: null, saved_at: "2026-12-02", market: LIVE },
    ]
    const comingSoon = [
      { id: L(2), address: "194 Sandpiper Court", city: "Port Wren", state: "FL", list_price: 512000, bedrooms: 4, bathrooms: 3, sqft: 2100, lifecycle_stage: "COMING_SOON_ACTIVE", under_contract: true },
      { id: L(7), address: "379 Cypress Bend", city: "Port Wren", state: "FL", list_price: 520000, bedrooms: 3, bathrooms: 2, sqft: 2150, lifecycle_stage: "COMING_SOON_PREP", under_contract: false },
    ]
    const DASH = await load("app/components/portal/PersonaPropertiesDashboard.tsx")
    const props = {
      contact: { id: "c1", first_name: "Aisha", last_name: "Morgan", contact_type: "buyer" }, customFields: {}, persona: "first_time_buyer",
      personaConfig: { id: "first_time_buyer", label: "First-time buyer", title: "First-time buyer" }, savedProperties: saved, showings: [], offers: [], propertyAlerts: [],
      propertyInterests: [], contactId: "c1", comingSoonListings: comingSoon, recommendedProperties: [], recommendationPlan: null, portalView: "buyer",
      buyerSmartSearches: searches, buyerInferredPrefs: null, sellerListing: null, brand: null, agentFirstName: "Jordan",
    }
    const html = DASH.default ? render(h(DASH.default, props)) : `NOT LOADED ${DASH.__err}`
    const cards = html.split(/(?=<div data-slot="card")/)
    const cardFor = (addr: string) => cards.filter((c) => c.includes(addr) && !c.includes("Compare your finalists")).sort((a, b) => a.length - b.length)[0] ?? ""
    const tide = cardFor("157 Tidewater Drive"), lantern = cardFor("342 Lantern Point Road")
    /** The card's ask: an <a> marked data-under-contract-ask, to the portal's messages, labelled "Ask Jordan" (attribute order free). */
    const askLink = (html: string) => { const m = html.match(/<a\b[^>]*data-under-contract-ask=""[^>]*>([\s\S]*?)<\/a>/); return !!m && /href="\/portal\/c1\/messages"/.test(m[0]) && /Ask Jordan/.test(visible(m[1])) }
    check("B7 PRECONDITION (green on both) — the buyer dashboard renders (every check below reads its real output)", !html.startsWith("THREW") && !html.startsWith("NOT LOADED") && !!tide && !!lantern, html.slice(0, 300))
    check("B7 NEGATIVE (red at base: \"Request a showing\" and nothing else) — the under-contract home's card says \"Under contract\", why, and leads with asking Jordan (messages)",
      /data-market-status="pending"[^>]*>\s*Under contract/.test(tide) && /data-under-contract-note=""/.test(tide) && askLink(tide) && !visible(tide).includes(verb),
      visible(tide).slice(0, 400))
    check("B7 POSITIVE CONTROL — the still-listed home keeps its showing request and says nothing about a contract", visible(lantern).includes(verb) && !/Under contract|data-under-contract/.test(lantern), visible(lantern).slice(0, 300))
    // WORDING MOVED (pass 12 rescore 3): the heading the banner sits under is "Your saved homes" (was "AI Property Matches").
    const banner = visible(html).match(/Your saved homes.{0,400}/)?.[0] ?? ""
    // WORDING MOVED (pass 12 rescore, 2026-12-28): with a home outside the buyer's budget or areas on screen (342 Lantern Point,
    // no score) "2 homes, each scored" was false; the banner now says the homes matched, which ones get a fit score, and that the
    // others say why — and never "each scored" or "Each is scored" while one of them shows none.
    check("B7 NEGATIVE (red at base) — the matches banner counts the home under contract (\"1 of them is under contract\"), says \"2 saved homes\" (fe-guard B3), and claims no score for the home outside the criteria",
      // WORDING MOVED again (pass 12 rescore 2): "2 saved homes" — the cards are saved homes, not a saved search's finds.
      /1 of them is under contract/.test(banner) && /2 saved homes, each checked against your budget and areas\./.test(banner) && /one outside them says why instead/.test(banner) && !/each scored|Each is scored|matched to your saved searches/.test(banner), banner)
    const soonUc = cardFor("194 Sandpiper Court"), soon = cardFor("379 Cypress Bend")
    check("B7 NEGATIVE (red at base: \"Coming soon\" + an early-showing ask) — a coming-soon listing with a deal in escrow is badged \"Under contract\" and asks the agent",
      /Under contract/.test(visible(soonUc)) && !/Coming soon<\/span>/.test(soonUc) && askLink(soonUc) && !visible(soonUc).includes(verb), visible(soonUc).slice(0, 300))
    check("B7 POSITIVE CONTROL — the other coming-soon listing still reads \"Coming soon\" with its showing ask", /Coming soon/.test(visible(soon)) && visible(soon).includes(verb), visible(soon).slice(0, 300))
    const sub = visible(html).match(/Your home search.{0,120}/)?.[0] ?? ""
    check("B7 NEGATIVE (red at base: \"…and the homes scored against them\") — the search section's subtitle promises no homes it does not hold",
      !!sub && !/scored against them/.test(sub), sub)
    check("B7 POSITIVE CONTROL — the finder sees the old promise in a specimen", /scored against them/.test("Your budget and areas, a search in your own words, and the homes scored against them."))
    // Compare your finalists: drawn by the dashboard UNDER the matched homes (the page hands it over as `compareSlot`).
    const SLOT = h("div", { "data-xb-compare-slot": "" }, "Compare your finalists")
    const withSlot = DASH.default ? render(h(DASH.default, { ...props, compareSlot: SLOT })) : ""
    const slotAt = withSlot.indexOf("data-xb-compare-slot"), lastCardAt = withSlot.lastIndexOf("342 Lantern Point Road"), searchesAt = withSlot.indexOf("Your Saved Searches")
    check("B7 NEGATIVE (red at base: the page drew it above the tabs) — the compare card sits UNDER the matched homes and above the saved searches",
      slotAt > -1 && lastCardAt > -1 && slotAt > withSlot.indexOf("Your saved homes") && slotAt > withSlot.indexOf("data-under-contract-note") && slotAt < searchesAt, { slotAt, lastCardAt, searchesAt })
    const lux = DASH.default ? render(h(DASH.default, { ...props, persona: "luxury_buyer", compareSlot: SLOT })) : ""
    check("B7 POSITIVE — a persona with no matches tab still gets the compare card (above the tabs, as before): nothing is hidden",
      lux.includes("data-xb-compare-slot") && lux.indexOf("data-xb-compare-slot") < lux.indexOf('role="tablist"'), { at: lux.indexOf("data-xb-compare-slot"), tabs: lux.indexOf('role="tablist"') })
    const dashSrc = code("app/components/portal/PersonaPropertiesDashboard.tsx")
    check("B7 NEGATIVE (red at base: the odd last card spanned the row at full width at 768) — it spans the row at one column's width, centred; three columns from lg as before",
      /md:\[&>\*:last-child:nth-child\(odd\)\]:col-span-2 md:\[&>\*:last-child:nth-child\(odd\)\]:w-\[calc\(50%-0\.75rem\)\] md:\[&>\*:last-child:nth-child\(odd\)\]:justify-self-center lg:\[&>\*:last-child:nth-child\(odd\)\]:col-span-1/.test(dashSrc))
    const matchesLink = (withSlot.match(/<a\b[^>]*data-alert-matches-link=""[^>]*>/) ?? [""])[0]
    check("B7 NEGATIVE (red at base: underlined only on hover) — \"N new matches at the last check\" looks like the link it is (TB's link to the alert's homes)",
      /\bunderline\b/.test((matchesLink.match(/class="([^"]*)"/) ?? [])[1] ?? "") && !/hover:underline/.test(matchesLink), matchesLink.slice(0, 240))
    const showingBtn = (lantern.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Request a showing/) ?? [""])[0]
    check("B7 NEGATIVE (red at base) — below 380 px the showing button's calendar icon steps aside (it crowded the label at 360)", /<svg[^>]*class="[^"]*max-\[379px\]:hidden/.test(showingBtn), showingBtn.slice(0, 300))

    // The compare card.
    const CMP = await load("app/portal/[contactId]/properties/CompareHomesCard.tsx")
    const CH = fn(CMP, "CompareHomesCard")
    const criteria = fn(PF, "buyerCriteria") ? PF.buyerCriteria({ smartSearches: searches }) : null
    const cmp = CH ? render(h(CH, { contactId: "c1", savedHomes: saved, criteria })) : ""
    const colOf = (addr: string) => visible(cmp.split(/(?=<div class="@container)/).find((c) => c.includes(`title="${addr}"`)) ?? "")
    const tideCol = colOf("157 Tidewater Drive"), lanternCol = colOf("342 Lantern Point Road")
    check("B7 NEGATIVE (red at base: no row) — the over-budget column carries the \"Your fit\" row too, saying why it has no score (and still no 77/100)",
      /Your fit\s+Outside your budget or areas/.test(lanternCol) && !/77\/100/.test(lanternCol), lanternCol.slice(0, 300) || CMP.__err)
    check("B7 NEGATIVE (red at base) — the under-contract finalist says so in its column", /Under contract/.test(tideCol), tideCol.slice(0, 300))
    check("B7 POSITIVE CONTROL — the home inside the criteria keeps its score (\"Your fit 91/100\")", /Your fit\s+91\/100/.test(tideCol), tideCol.slice(0, 300))
    const take = (cmp.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Get my agent(?:&#x27;|')s take/) ?? [""])[0]
    check("B7 NEGATIVE (red at base: a filled full-width bar) — \"Get my agent's take\" is an outline button", /\bborder\b/.test(take) && /bg-background/.test(take) && !/bg-primary\b/.test(take), take.slice(0, 260))

    // The page wires it: one gated read, the market state on every saved row, the same rows to compare and dashboard.
    const page = code("app/portal/[contactId]/properties/page.tsx")
    check("B8 NEGATIVE (red at base) — the Properties page asks portalListingsInEscrow, stamps savedHomeMarketState on each row, and hands those rows to the compare card (given to the dashboard to draw under the homes) AND the dashboard",
      /portalListingsInEscrow\(supabase, contactId,/.test(page) && /savedHomeMarketState\(row, escrow\.ids\)/.test(page) && /compareSlot=\{showsBuyer && \(savedProperties\?\.length \?\? 0\) >= 2\s*\?\s*<CompareHomesCard[^>]*savedHomes=\{savedHomes/.test(page) && /savedProperties=\{savedHomes\}/.test(page) && /comingSoonListings=\{comingSoonHomes\}/.test(page))
    check("B8 POSITIVE CONTROL — the finder sees the base wiring (the raw rows) in a specimen", /savedProperties=\{savedProperties \|\| \[\]\}/.test("savedProperties={savedProperties || []}") && !/savedProperties=\{savedHomes\}/.test("savedProperties={savedProperties || []}"))
    const pageTokens = tokens("app/portal/[contactId]/properties/page.tsx")
    check("B8 NEGATIVE — the page itself reads NO transactions (the deal read lives behind the kernel gate; client-automation R5)", !/\.from\(\s*"transactions"\s*\)/.test(code("app/portal/[contactId]/properties/page.tsx")) && /portalListingsInEscrow\(/.test(pageTokens))
  }

  // ═══ C. THE SELLER'S PAGE ══════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the seller home: one button for the request form, no empty bands, an intro that says what the panel holds")
  {
    const CAC = await load("app/portal/[contactId]/components/ClientActionCard.tsx")
    const Card = fn(CAC, "ClientActionCard")
    const folded = Card ? render(h(Card, { contactId: C1, audience: "seller", folded: true })) : ""
    const open = Card ? render(h(Card, { contactId: C1, audience: "seller" })) : ""
    check("C1 NEGATIVE (red at base: the open form) — folded, the seller's request card is its heading, one sentence and ONE \"Make a request\" button — no textarea, no price field",
      /data-client-action-folded=""/.test(folded) && /Make a request/.test(visible(folded)) && !/<textarea/.test(folded) && !/Suggested new price/.test(folded), visible(folded).slice(0, 200) || CAC.__err)
    check("C1 POSITIVE CONTROL — unfolded (every other caller) the form is there as before", /<textarea/.test(open) && /Ask for a price review/.test(visible(open)))
    const home = code("app/portal/[contactId]/seller-home.tsx")
    check("C1 NEGATIVE (red at base) — the seller home folds it", /<ClientActionCard[^>]*audience="seller"[^>]*\bfolded\b/.test(home))
    check("C2 NEGATIVE (red at base: py-6 + p-5, gap-6 + pb-3) — \"What this means\" drops the card's own padding; the deal-team and listing-team cards drop the gap",
      /<Card className="py-0">\s*<CardContent className="p-5 space-y-3">/.test(home) && /<DealTeamCard[^>]*className="gap-0"/.test(home) && /<ContactVendorToolkitCard[^>]*className="gap-0"/.test(home))
    const vt = code("app/components/portal/ContactVendorToolkitCard.tsx")
    check("C2 NEGATIVE — the vendor card takes the class (it had no className prop) and keeps its container query (fe-guard C3)", /<Card className=\{className\}>/.test(vt) && /className="@container"/.test(vt))
    const PC = await load("lib/portal/persona-config.ts")
    const intro = String(PC.JOURNEY_PORTAL_GUIDE?.seller?.intro ?? "")
    const PROMISE = /step by step|what you need to do next/i
    check("C3 NEGATIVE (red at base: \"Your plan to sell, step by step …\") — the seller guide's intro promises no steps the panel does not hold", !!intro && !PROMISE.test(intro), intro || PC.__err)
    check("C3 POSITIVE CONTROL — the finder sees the old promise", PROMISE.test("Your plan to sell, step by step — what is happening now, what you need to do next, and what each step means."))
  }

  // ═══ D. REGISTRATION ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · registration")
  {
    const pkg = JSON.parse(raw("package.json") || "{}")
    const chain = String(pkg.scripts?.guard ?? "")
    const runs = (chain.match(/npm run test:wave159-xb(?![\w-])/g) ?? []).length
    check("D1 NEGATIVE (red at base) — test:wave159-xb is a script and the guard chain runs it exactly once", typeof pkg.scripts?.["test:wave159-xb"] === "string" && runs === 1, { runs })
    check("D1 POSITIVE CONTROL — the counter finds one run in a specimen chain and none of a longer name", ("a && npm run test:wave159-xb && b".match(/npm run test:wave159-xb(?![\w-])/g) ?? []).length === 1 && ("npm run test:wave159-xbz".match(/npm run test:wave159-xb(?![\w-])/g) ?? []).length === 0)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE159_XB_FAIL" : "WAVE159_XB_PASS")
  console.log("BLIND SPOTS: no database — row security on transactions is not exercised (the in-memory clients stand in for the session and the service client), and the fixture-backed screens are judged by the re-capture; no browser — the 380 px icon rule and the card padding are class checks; the public listing page and the agent's top-matches / recommendations still read listings.status alone (CROSS-LANE).")
  process.exit(failed ? 1 : 0)
}
main()
