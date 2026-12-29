#!/usr/bin/env tsx
/**
 * scripts/wave159-tb-guard.ts (npm run test:wave159-tb) — WAVE 159 · ROUND QZ · PASS 6 · LANE TB.
 *
 * The four screens of scores-p5 S2 that lane TB owns, and the narrow-width tab strip (app/components/ui/tabs.tsx):
 *   A. SHOPPING (the outside-offer card): the counter card NAMES its buyer — the thread reads the buyer's contact inside the
 *      session tenant and the card, its status, its terms sentence and its buttons speak the name; one "start an offer" label.
 *   B. CANARY-CONTROL (a listing's showings page): one sentence where the capture read "turn it on.The showings"; the buyer's
 *      agent can be RECORDED (a gated, counted door — none existed); the feedback card has no blank band; the top bar names
 *      "Showings" under My Listings and the page carries its own trail back to the listing; the notices follow the work; ONE
 *      explanation of what is off (the sentiment panel's second "AI isn't set up" line is gone).
 *   C. PRESENTATION: a listed home's presentation offers to LINK ITS SELLER (never "Book the listing appointment"), through a door
 *      that derives the seller from the tenant's listing (driven against an in-memory tenant); the cover carries the listing's
 *      own photo; Present is the primary action; the note sits under the deck on one line; a slide strip fills the blank band.
 *   D. BUYER-PORTAL-PROPERTIES: the matched homes come before coming-soon, the budget cards and the search box; "N new matches"
 *      opens those homes; the "Try:" chips are the buyer's own search first and never steer (fair-housing scanner).
 *   E. THE TAB STRIP: ONE row at every width, whole tabs only, the active one always shown, the rest under "More"
 *      (fitStripItems / useTabStripFit / TabStripMore) — used by the portal nav and the studio; useActiveTabStrip retired.
 *
 * Red at base:  W159TB_ROOT=<the round-QZ pass-6 base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tb-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tb-guard.ts
 * Every NEGATIVE is red at base; every POSITIVE CONTROL is green on both trees. Last lines: N passed, M failed · WAVE159_TB_PASS |
 * WAVE159_TB_FAIL · BLIND SPOTS. SIMULATED: no database, no network, no browser.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
// PROOF REACH: the modules below load at runtime from W159TB_ROOT; these erased type-only imports state the dependency.
import type {} from "../app/components/ui/tabs"
import type {} from "../app/components/features/portal/portal-facts"
import type {} from "../lib/listing-presentation/presell-policy"
import type {} from "../app/actions/presentations-list"

const ROOT = process.env.W159TB_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only (CLAUDE.md §2). */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers are stubbed; a COMPONENT's server actions are inert ───────────────────
const G = globalThis as any
G.__TB = { React: null as any, pathname: "/portal/c1/properties", session: null as null | (() => unknown), svc: null as null | (() => unknown) }
const S = "globalThis.__TB"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u) { throw new Error('redirect ' + u) }; export function notFound() { throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient() { const f = ${S}.session; if (!f) throw new Error('no session client in this check'); return f() }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { const f = ${S}.svc; if (!f) throw new Error('no service client in this check'); return f() }`,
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
    // a COMPONENT's server actions are inert here (nothing is clicked); an action the guard loads itself is the real one
    if (/\.tsx$/.test(parent.split("?")[0]) && path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__TB.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ A. SHOPPING ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · shopping — the counter card names its buyer; one 'start an offer' label")
  {
    const OT = await load("app/dashboard/offers/outside-offer-threads.tsx")
    const seam = OT.outsideOfferProofSeam ?? {}
    const line = typeof seam.sellerCounterLine === "function" ? seam.sellerCounterLine : null
    const terms = { price: 527500, priorPrice: 512000, closingDate: "2027-02-02", earnest: 15000, priorEarnest: 10000, respondBy: null }
    check("A1 NEGATIVE (red at base: \"your buyer offered\") — the counter sentence names the buyer: \"(Aisha offered $512,000)\"",
      !!line && /^Seller countered \$527,500 \(Aisha offered \$512,000\)/.test(line(terms, "Aisha")), line ? line(terms, "Aisha") : OT.__err ?? absent("sellerCounterLine"))
    check("A1 POSITIVE CONTROL — with no name the sentence still reads \"your buyer\" (the finder sees the unnamed form)",
      !!line && /\(your buyer offered \$512,000\)/.test(line(terms)), line ? line(terms) : OT.__err ?? "sellerCounterLine absent")
    const label = typeof seam.offerBuyerLabel === "function" ? seam.offerBuyerLabel : null
    check("A2 NEGATIVE (red at base: no buyer line) — the card's buyer line: unlinked is said, a refused name read is said, a named buyer is labeled",
      !!label && label({ contactId: null, name: null, firstName: null, nameError: null }) === "Buyer: not linked to this offer"
        && /^Buyer: the buyer is not among your brokerage's contacts — $/.test(label({ contactId: "c1", name: null, firstName: null, nameError: "the buyer is not among your brokerage's contacts" }))
        && label({ contactId: "c1", name: "Aisha Morgan", firstName: "Aisha", nameError: null }) === "Buyer: ",
      label ? null : absent("offerBuyerLabel"))
    const threads = code("app/dashboard/offers/outside-offer-threads.tsx")
    check("A3 NEGATIVE (red at base) — the card mounts the buyer line, links the buyer's contact, and its buttons and status speak the first name",
      /data-offer-buyer=""/.test(threads) && /offerBuyerLabel\(thread\.buyer\)/.test(threads) && /href=\{`\/crm\/contacts\/\$\{/.test(threads)
        && /\{buyerFirst \?\? "Buyer"\} accepts/.test(threads) && /sellerCounterLine\(thread\.headTerms, buyerFirst\)/.test(threads))
    const loop = tokens("app/actions/buyer-offer/outside-offer-loop.ts"), loopCode = code("app/actions/buyer-offer/outside-offer-loop.ts")
    check("A4 NEGATIVE (red at base) — the thread reads the buyer's NAME inside the SESSION tenant (contacts.id, brokerage-pinned) and READS the error",
      /\.from\("contacts"\)\.select\("id, first_name, last_name"\)\.eq\("brokerage_id", caller\.brokerageId\)\.in\("id", buyerIds\)/.test(loopCode)
        && /buyerReadError/.test(loop) && /contact_id/.test(loopCode))
    const RL = await load("app/components/offer/buyer-offer-requests-list.tsx")
    const start = fn(RL, "startOfferLabel")
    check("A5 NEGATIVE (red at base: \"Start Offer\" on the card, \"Start an offer\" in the header) — one label, naming whose offer it starts",
      !!start && start("Aisha Morgan") === "Start offer for Aisha" && start(null) === "Start an offer" && start("  ") === "Start an offer"
        && /\{startOfferLabel\(intent\.contact_name\)\}/.test(code("app/components/offer/buyer-offer-requests-list.tsx")) && !/>\s*Start Offer\s*</.test(code("app/components/offer/buyer-offer-requests-list.tsx")),
      start ? null : RL.__err ?? absent("startOfferLabel"))
  }

  // ═══ B. CANARY-CONTROL ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · a listing's showings page — one sentence, a way to record the buyer's agent, a trail back, the work first")
  {
    const SC = await load("app/dashboard/listings/[id]/showings/showings-client.tsx")
    const off = fn(SC, "showingIntelligenceOffLine")
    const s = off ? String(off(false)) : ""
    check("B1 NEGATIVE (red at base: two text nodes the capture joined as \"turn it on.The showings\") — the off notice is ONE sentence string, spaced",
      !!off && /\. The showings, feedback and seller sentiment on this page work without it\.$/.test(s) && !/\.[A-Z]/.test(s), off ? s : SC.__err ?? absent("showingIntelligenceOffLine"))
    check("B1 POSITIVE CONTROL — the joined-text finder sees the defect it was written for", /\.[A-Z]/.test("turn it on.The showings"))
    const act = code("app/actions/seller-showings.ts")
    const door = /export async function recordShowingBuyerAgent\([\s\S]*?\n\}/.exec(act)?.[0] ?? ""
    check("B2 NEGATIVE (red at base: no writer) — recordShowingBuyerAgent: session caller, showing pinned to the SESSION tenant, the listing's reach (deal), never overwrites, COUNTED",
      /const auth = await requireCaller\(\)/.test(door) && /\.from\("showings"\)\.select\("id, listing_id, buyer_agent_name"\)\.eq\("id", params\.showingId\)\.eq\("brokerage_id", auth\.brokerageId\)/.test(door)
        && /showingListingReach\(auth, listingId, "deal"\)/.test(door) && /\.is\("buyer_agent_name", null\)/.test(door) && /\.select\("id, buyer_agent_name/.test(door)
        && /!updated \|\| updated\.length === 0/.test(door) && !/params\.brokerageId|brokerageId: params/.test(door), door.slice(0, 200) || absent("recordShowingBuyerAgent"))
    const list = code("app/components/dashboard/listings/showings/confirmed-showings-list.tsx")
    check("B3 NEGATIVE (red at base: \"Buyer's agent not recorded\" with no way to record it) — the row offers \"Add buyer's agent\" and saves through that door",
      /data-add-buyer-agent=""/.test(list) && /recordShowingBuyerAgent\(\{/.test(list) && /Add buyer&apos;s agent|Add buyer's agent/.test(list))
    const NAV = await load("app/config/navigation-config.ts")
    const items = NAV.NAVIGATION_BY_ROLE?.agent?.sidebarItems ?? []
    const crumbs = fn(NAV, "breadcrumbsFor") ? NAV.breadcrumbsFor("/dashboard/listings/0b2f6c1e-1111-4a4a-9c9c-1234567890ab/showings", items, ["agent"]) : []
    check("B4 NEGATIVE (red at base: \"My Listings\") — a listing's Showings page ends on \"Showings\", under My Listings as a LINK",
      crumbs[crumbs.length - 1]?.label === "Showings" && !crumbs[crumbs.length - 1]?.href && crumbs.some((c: any) => c.href === "/dashboard/listings"), crumbs)
    const pres = fn(NAV, "breadcrumbsFor") ? NAV.breadcrumbsFor("/dashboard/listings/presentations/p-42", items, ["agent"]) : []
    const listing = fn(NAV, "breadcrumbsFor") ? NAV.breadcrumbsFor("/dashboard/listings/l-7", items, ["agent"]) : []
    check("B4 POSITIVE CONTROL — a presentation still ends on \"Listing presentations\" and a listing's own page on the listings item (a `*` covers one segment only)",
      pres[pres.length - 1]?.label === "Listing presentations" && listing[listing.length - 1]?.label === "My Listings"
        && !(fn(NAV, "breadcrumbsFor") && NAV.breadcrumbsFor("/dashboard/listings/showings", items, ["agent"]).some((c: any) => c.label === "Showings")), { pres, listing })
    const client = code("app/dashboard/listings/[id]/showings/showings-client.tsx")
    const trail = client.indexOf('data-showings-trail=""'), work = client.indexOf("<ConfirmedShowingsList"), notes = client.indexOf('data-showings-ai=""')
    check("B5 NEGATIVE (red at base: the notices stacked above the work, no way back to the listing) — the page's trail links its listing, and the setup notes come AFTER the showings",
      trail > 0 && work > trail && notes > work && /href=\{`\/dashboard\/listings\/\$\{/.test(client.slice(trail, trail + 900)), { trail, work, notes })
    const fb = code("app/components/dashboard/listings/showings/feedback-summary-panel.tsx")
    check("B6 NEGATIVE (red at base: the empty feedback card stretched to its row, a blank band) — the empty card sizes to its content",
      /className="h-fit gap-0" data-feedback-summary="empty"/.test(fb))
    const sent = code("app/dashboard/listings/[id]/showings/seller-sentiment-panel.tsx")
    check("B7 NEGATIVE (red at base: a second explanation — \"AI isn't set up, so themes are matched by keyword\") — one explanation of what is off; the empty window is one line",
      !/AI isn(?:'|&apos;)t set up, so themes are matched by keyword/.test(sent) && /data-seller-sentiment="empty-window"/.test(sent))
  }

  // ═══ C. PRESENTATION ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the presentation — a listed home links ITS seller; the cover photo; Present first; the note under the deck; a slide strip")
  {
    const PP = await load("lib/listing-presentation/presell-policy.ts")
    const state = fn(PP, "presentationSellerLinkState")
    const listed = state ? state({ listing: { id: "l-1" }, seller: { id: "c-helen", name: "Helen Castillo" } }) : null
    check("C1 NEGATIVE (red at base: \"Book the listing appointment\" for an Active home with its seller on the listing) — the next step links THAT seller",
      !!listed && listed.next.kind === "link_seller" && listed.next.label === "Link Helen Castillo" && /Helen Castillo, the seller on this listing/.test(listed.note) && !/Book the listing appointment/.test(JSON.stringify(listed)),
      listed ?? PP.__err ?? absent("presentationSellerLinkState"))
    const none = state ? state({ listing: null, seller: null }) : null, noSeller = state ? state({ listing: { id: "l-2" }, seller: null }) : null
    check("C2 NEGATIVE (red at base: absent) — no listing: still the appointment, in the calendar; a listing with no seller: add the seller ON the listing",
      !!none && none.next.kind === "href" && none.next.href === "/dashboard/calendar" && none.next.label === "Book the listing appointment"
        && !!noSeller && noSeller.next.kind === "href" && noSeller.next.href === "/dashboard/listings/l-2", { none, noSeller })
    const match = fn(PP, "matchPresentationListing"), photo = fn(PP, "listingCoverPhoto")
    const rows = [
      { id: "a", address: "120 Marsh Hawk Lane", city: "Port Wren" }, { id: "b", address: "120 Marsh Hawk Ln.", city: "Bayhollow" },
      { id: "c", address: "157 Tidewater Drive", city: "Port Wren" }, { id: "d", address: "1200 Marsh Hawk Lane", city: "Port Wren" },
    ]
    check("C3 NEGATIVE (red at base: absent) — the listing an address names: the street line in one spelling, the city splits a tie, a tie it cannot split is NO match",
      !!match && match(rows, "120 Marsh Hawk Lane, Port Wren, FL")?.id === "a" && match(rows, "120 Marsh Hawk Lane, Bayhollow, FL")?.id === "b"
        && match(rows, "120 Marsh Hawk Lane") === null && match(rows, "157 Tidewater Dr, Port Wren")?.id === "c" && match(rows, "Marsh Hawk Lane") === null,
      match ? null : absent("matchPresentationListing"))
    // C3b (Vercel review on 7a0297fef): a LONE street match in another city is a different home. Before, matchPresentationListing returned
    // any single street match whatever city the address named, so "123 Main St, Springfield" linked the only "123 Main St" — in Shelbyville.
    const lone = [{ id: "s", address: "123 Main St", city: "Shelbyville" }, { id: "n", address: "77 Pier Road", city: null }]
    const oldMatch = (rs: any[], a: string) => {   // NEGATIVE CONTROL: the base rule, re-stated — a single street match wins regardless of city
      const [st] = a.split(",").map((x) => x.trim()); const k = (l: string | null) => String(l ?? "").toLowerCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean).join(" ")
      const same = rs.filter((r) => k(r.address) === k(st)); return same.length === 1 ? same[0] : null
    }
    check("C3b NEGATIVE (red at base: a lone street match in another city linked) — a named city must agree; a listing with no city cannot confirm one; with no city named a lone street match still counts",
      !!match && match(lone, "123 Main St, Springfield, IL") === null && match(lone, "123 Main St, Shelbyville, IL")?.id === "s" && match(lone, "123 Main St")?.id === "s"
        && match(lone, "77 Pier Road, Port Wren") === null && match(lone, "77 Pier Road")?.id === "n",
      match ? { springfield: match(lone, "123 Main St, Springfield, IL") } : absent("matchPresentationListing"))
    check("C3b POSITIVE CONTROL — the re-stated base rule DOES link Springfield to Shelbyville's listing, so C3b would see the defect",
      oldMatch(lone, "123 Main St, Springfield, IL")?.id === "s")
    check("C4 NEGATIVE (red at base: absent) — the cover's photo is the listing's own (https or same-origin, never the placeholder, never http)",
      !!photo && photo({ primary_photo_url: "https://cdn.test/a.jpg", photos: [] }) === "https://cdn.test/a.jpg" && photo({ primary_photo_url: null, photos: [{ url: "/craftsman-style-home.jpg" }] }) === "/craftsman-style-home.jpg"
        && photo({ primary_photo_url: "/placeholder.jpg", photos: ["http://x.test/a.jpg"] }) === null && photo(null) === null && photo({ primary_photo_url: "//evil.test/a.jpg" }) === null,
      photo ? null : absent("listingCoverPhoto"))

    // the linking door, driven against an in-memory tenant (the session client and the service client are the same rows)
    const B1 = "b1000000-0000-4000-8000-000000000001", B2 = "b2000000-0000-4000-8000-000000000002"
    const AG = "a1000000-0000-4000-8000-000000000001", OTHER = "a1000000-0000-4000-8000-000000000002", ADMIN = "a1000000-0000-4000-8000-000000000003"
    const P1 = "e1000000-0000-4000-8000-000000000001", P2 = "e1000000-0000-4000-8000-000000000002", P3 = "e1000000-0000-4000-8000-000000000003", P4 = "e1000000-0000-4000-8000-000000000004"
    const HELEN = "c1000000-0000-4000-8000-000000000001", OTHERS_SELLER = "c1000000-0000-4000-8000-000000000005"
    const P5 = "e1000000-0000-4000-8000-000000000005"
    const seed = () => memSupabase({
      users: [{ id: AG, brokerage_id: B1, user_type: "agent" }, { id: OTHER, brokerage_id: B1, user_type: "agent" }, { id: ADMIN, brokerage_id: B1, user_type: "broker" }],
      // agents.id ≠ users.id (CLAUDE.md §3): the listing names its agent by agents.id, the door crosses from the session user via agents.user_id
      agents: [{ id: "ag-1", user_id: AG, brokerage_id: B1 }, { id: "ag-2", user_id: OTHER, brokerage_id: B1 }],
      listing_presentations: [
        { id: P1, brokerage_id: B1, contact_id: null, property_address: "120 Marsh Hawk Lane, Port Wren, FL", agent_user_id: AG, presentation_type: "listing" },
        { id: P2, brokerage_id: B2, contact_id: null, property_address: "120 Marsh Hawk Lane, Port Wren, FL", agent_user_id: AG, presentation_type: "listing" },
        { id: P3, brokerage_id: B1, contact_id: null, property_address: "120 Marsh Hawk Lane, Port Wren, FL", agent_user_id: AG, presentation_type: "buyer_consultation" },
        { id: P4, brokerage_id: B1, contact_id: null, property_address: "9 Nowhere Road, Port Wren, FL", agent_user_id: AG, presentation_type: "listing" },
        { id: P5, brokerage_id: B1, contact_id: null, property_address: "44 Heron Bend, Port Wren, FL", agent_user_id: AG, presentation_type: "listing" },
      ],
      listings: [
        { id: "l-1", brokerage_id: B1, address: "120 Marsh Hawk Lane", city: "Port Wren", status: "active", seller_contact_id: HELEN, agent_id: "ag-1", primary_photo_url: null, photos: [], deleted_at: null },
        { id: "l-5", brokerage_id: B1, address: "44 Heron Bend", city: "Port Wren", status: "active", seller_contact_id: OTHERS_SELLER, agent_id: "ag-2", primary_photo_url: null, photos: [], deleted_at: null },
        { id: "l-9", brokerage_id: B2, address: "120 Marsh Hawk Lane", city: "Port Wren", status: "active", seller_contact_id: "c9", primary_photo_url: null, photos: [], deleted_at: null },
      ],
      contacts: [{ id: HELEN, brokerage_id: B1, first_name: "Helen", last_name: "Castillo" }, { id: OTHERS_SELLER, brokerage_id: B1, first_name: "Marta", last_name: "Okafor" }],
    })
    const ACT = await load("app/actions/presentations-list.ts")
    const link = fn(ACT, "linkPresentationToListingSeller")
    const as = async (db: any, userId: string, id: string) => {
      G.__TB.session = () => Object.assign(db, { auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) } })
      G.__TB.svc = () => db
      try { return await link(id) } catch (e) { return { success: false, error: `THREW ${(e as Error).message}` } } finally { G.__TB.session = null; G.__TB.svc = null }
    }
    if (link) {
      const db = seed()
      const ok = await as(db, AG, P1)
      const row = db.tables.listing_presentations.find((r: any) => r.id === P1)
      check("C5 NEGATIVE (red at base: no door) — DRIVEN: the presenting agent links the listing's OWN seller (derived server-side), named back",
        ok.success === true && ok.sellerName === "Helen Castillo" && row?.contact_id === HELEN, { ok, contact: row?.contact_id })
      const again = await as(db, AG, P1)
      const cross = await as(db, AG, P2)
      const buyer = await as(db, AG, P3)
      const nolisting = await as(db, AG, P4)
      const db2 = seed()
      const stranger = await as(db2, OTHER, P1)
      const admin = await as(db2, ADMIN, P1)
      check("C6 NEGATIVE (red at base: no door) — DRIVEN refusals: never re-pointed, never another tenant's, never a buyer consultation, no listing → no link, another agent refused; a tenant admin may",
        again.success === false && /already linked/.test(again.error) && cross.success === false && /not found in your brokerage/.test(cross.error)
          && buyer.success === false && /buyer consultation/.test(buyer.error) && nolisting.success === false && /No listing with a seller/.test(nolisting.error)
          && stranger.success === false && /presenting agent or a brokerage admin/.test(stranger.error) && admin.success === true
          && db.tables.listing_presentations.filter((r: any) => r.contact_id).length === 1 && db.tables.listing_presentations.find((r: any) => r.id === P2)?.contact_id === null,
        { again, cross, buyer, nolisting, stranger, admin })
      const raced = seed()
      raced.tables.listing_presentations.find((r: any) => r.id === P1)!.contact_id = null
      const origFrom = raced.from.bind(raced)
      ;(raced as any).from = (t: string) => { if (t === "listing_presentations") { const b = origFrom(t); const u = b.update.bind(b); b.update = (p: any) => { raced.tables.listing_presentations.find((r: any) => r.id === P1)!.contact_id = "someone-else"; return u(p) }; return b } return origFrom(t) }
      // C6b (Vercel review on 7a0297fef): the lookup runs on the service client, so it sees every listing in the tenant. AG presents
      // 44 Heron Bend, which is OTHER's listing: before, AG attached OTHER's seller and was told "Marta Okafor".
      const db3 = seed()
      const poach = await as(db3, AG, P5)
      const adminLinks = await as(db3, ADMIN, P5)
      const db4 = seed()
      db4.tables.agents.length = 0                        // NEGATIVE CONTROL: no agent row for the caller → refused, never a pass
      const noAgent = await as(db4, AG, P1)
      check("C6b NEGATIVE (red at base: another agent's seller linked and named) — DRIVEN: a non-admin links only a seller from THEIR OWN listing (agents.user_id crossed), the name is never returned, a tenant admin still may",
        poach.success === false && /belongs to another agent/.test(poach.error) && !JSON.stringify(poach).includes("Okafor")
          && adminLinks.success === true && adminLinks.sellerName === "Marta Okafor" && noAgent.success === false && /another agent/.test(noAgent.error)
          && db4.tables.listing_presentations.find((r: any) => r.id === P1)?.contact_id === null,
        { poach, adminLinks, noAgent })
      const lost = await as(raced, AG, P1)
      check("C7 NEGATIVE (red at base: no door) — DRIVEN: an update that matches NOTHING (the row changed under it) is said, never success",
        lost.success === false && /changed since you opened it/.test(lost.error) && raced.tables.listing_presentations.find((r: any) => r.id === P1)?.contact_id === "someone-else", lost)
    } else {
      check("C5 NEGATIVE (red at base: no door) — DRIVEN: the presenting agent links the listing's OWN seller", false, ACT.__err ?? absent("linkPresentationToListingSeller"))
      check("C6 NEGATIVE (red at base: no door) — DRIVEN refusals", false, absent("linkPresentationToListingSeller"))
      check("C7 NEGATIVE (red at base: no door) — DRIVEN: a zero-row update is said", false, absent("linkPresentationToListingSeller"))
    }

    const PV = await load("app/dashboard/listings/presentations/[id]/presentation-viewer.tsx")
    const pres = {
      id: P1, propertyAddress: "120 Marsh Hawk Lane, Port Wren, FL", state: "FL", appointmentAt: null, builtAt: "2026-12-01T10:00:00Z",
      cmaSnapshot: { low: 600000, mid: 650000, high: 700000, confidence: 0.7, narrative: "" }, netSheet: [], marketingPlan: null,
      slideDeck: [{ title: "Pricing Your Home", layout: "title", content: { propertyAddress: "120 Marsh Hawk Lane, Port Wren, FL", subtitle: "Strategy" } }, { title: "What it is worth", layout: "value-range", content: {} }, { title: "Next steps", layout: "next-steps", content: { steps: [] } }],
      packetDocumentId: null, status: "built", agentName: "Jordan Reyes", brokerageName: "Larkhaven Realty Group", presentationType: "listing",
      sellerShareUrl: null, sellerShareNote: "This presentation isn't linked to Helen Castillo, the seller on this listing, so no private link can be sent yet.", sellerLinkLabel: "Link Helen Castillo",
      listingId: "l-1", coverPhotoUrl: "https://cdn.test/marsh-hawk.jpg",
    }
    const html = PV.default ? render(h(PV.default, { presentation: pres })) : ""
    const noPhoto = PV.default ? render(h(PV.default, { presentation: { ...pres, coverPhotoUrl: null } })) : ""
    check("C8 NEGATIVE (red at base: no photo on the cover) — RENDERED: the cover draws the listing's photo; with none, \"Add a cover photo\" opens the listing's media",
      /data-cover-photo="[^"]*"[^>]*>[\s\S]*?<img[^>]*src="https:\/\/cdn\.test\/marsh-hawk\.jpg"/.test(html) && !/data-cover-photo="/.test(noPhoto) && /href="\/dashboard\/listings\/l-1\/media"[^>]*>[\s\S]*?Add a cover photo/.test(noPhoto),
      html.slice(0, 300) || PV.__err || absent("PresentationViewer"))
    const present = /<button[^>]*data-present=""[^>]*>|<button(?=[^>]*data-present="")[^>]*>/.exec(html)?.[0] ?? ""
    const next = [...html.matchAll(/<button[^>]*>(?:(?!<\/button>)[\s\S])*?Next(?:(?!<\/button>)[\s\S])*?<\/button>/g)].map((m) => m[0])[0] ?? ""
    check("C9 NEGATIVE (red at base: Present an outline button, Next the filled one) — RENDERED: Present is the filled primary, Next is the outline",
      /\bbg-primary\b/.test(present) && !/\bborder bg-background\b/.test(present) && /\bborder bg-background\b/.test(next) && !/\bbg-primary text-primary-foreground\b/.test(next), { present: present.slice(0, 200), next: next.slice(0, 200) })
    const navAt = html.indexOf("data-slide-nav"), noteAt = html.indexOf("data-presentation-note"), headAt = html.indexOf("data-presentation-header")
    check("C10 NEGATIVE (red at base: a three-line note above the deck) — RENDERED: the private-link note sits UNDER the deck, and offers \"Link Helen Castillo\"",
      navAt > 0 && noteAt > navAt && !html.slice(headAt, html.indexOf("data-slide-card")).includes("seller on this listing") && /data-link-seller=""[^>]*>[\s\S]*?Link Helen Castillo/.test(html), { navAt, noteAt })
    const strip = /<ol[^>]*data-slide-strip[^>]*>([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? ""
    check("C11 NEGATIVE (red at base: a blank band under Back / Next) — RENDERED: a strip of every slide, the current one marked",
      (strip.match(/<li>/g) ?? []).length === 3 && /aria-current="step"[^>]*>[\s\S]*?Pricing Your Home/.test(strip) && /What it is worth/.test(visible(strip)), strip.slice(0, 300))
    const page = code("app/dashboard/listings/presentations/[id]/page.tsx")
    check("C12 NEGATIVE (red at base) — the page reads the listing the address names ON THE SESSION CLIENT and passes its photo and the seller's next step",
      /loadPresentationListing\(supabase, \{ brokerage_id: pres\.brokerage_id/.test(page) && /coverPhotoUrl:\s+listingCoverPhoto\(facts\.listing\)/.test(page) && /presentationSellerLinkState\(facts\)/.test(page))
  }

  // ═══ D. BUYER PORTAL — PROPERTIES ══════════════════════════════════════════════════════════════════════════════════════
  section("D · buyer-portal-properties — the homes first, the count opens them, the chips are the buyer's own and never steer")
  {
    const FH = await load("lib/buyer-search/fair-housing.ts")
    const scan = fn(FH, "scanFairHousing")
    check("D1 POSITIVE CONTROL — the fair-housing scanner flags the chip the reviewer read (\"3 bedroom near good schools under $400k\") and a family-friendly steer",
      !!scan && scan("3 bedroom near good schools under $400k").flagged.length > 0 && scan("Family-friendly with parks nearby").flagged.length > 0, FH.__err)
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const sugg = fn(PF, "buyerSearchSuggestions")
    const search = { is_active: true, bedrooms_min: 3, min_price: 380000, max_price: 560000, cities: ["Port Wren", "Bayhollow"] }
    const mine = sugg ? sugg({ persona: null, searches: [search, { is_active: true, bedrooms_min: null, min_price: 450000, max_price: 640000, cities: ["Larkhaven Beach"] }] }) : []
    const reloc = sugg ? sugg({ persona: "relocating_buyer", searches: [] }) : []
    const inv = sugg ? sugg({ persona: "investor", searches: [], targetCapRate: 7 }) : []
    const dollars = (q: string) => [...q.matchAll(/\$(\d+(?:\.\d+)?)(k|M)/g)].map((m) => Number(m[1]) * (m[2] === "M" ? 1e6 : 1e3))
    check("D2 NEGATIVE (red at base: a steering chip with a figure the buyer never gave) — the chips are the buyer's OWN searches first, worded as a query",
      mine[0] === "3 bedroom in Port Wren under $560k" && mine[1] === "Homes in Larkhaven Beach under $640k" && mine.length <= 4, mine.length ? mine : PF.__err ?? absent("buyerSearchSuggestions"))
    check("D3 NEGATIVE (red at base: absent) — no chip steers (every one passes the scanner) and no chip names a price outside the buyer's own ceilings",
      !!scan && !!sugg && [...mine, ...reloc, ...inv].every((q: string) => scan(q).flagged.length === 0) && mine.every((q: string) => dollars(q).every((d) => d === 560000 || d === 640000))
        && reloc.length > 0 && !reloc.some((q: string) => /school|family/i.test(q)) && inv[0] === "Investment property with 7% cap rate", { mine, reloc, inv })
    const dash = code("app/components/portal/PersonaPropertiesDashboard.tsx")
    check("D4 NEGATIVE (red at base: the inline persona list) — the search box asks the one rule, and the inline list is gone",
      /buyerSearchSuggestions\(\{ persona, searches: buyerSmartSearches, targetCapRate \}\)/.test(dash) && !/near good schools/.test(dash))
    check("D5 NEGATIVE (red at base: \"6 new matches\" was plain text) — the count OPENS the alert's own page, which lists those homes",
      /<Link href=\{`\/portal\/\$\{contactId\}\/alerts\/\$\{search\.id\}`\}[^>]*data-alert-matches-link=""[^>]*>\s*\{search\.last_match_count\} new/.test(dash) && existsSync(join(ROOT, "app/portal/[contactId]/alerts/[alertId]/page.tsx")))
    const tabsAt = dash.indexOf("<Tabs ref={tabsRef}"), comingAt = dash.indexOf("comingSoonListings.length > 0 &&"), searchAt = dash.indexOf('"Your home search"'), sellerAt = dash.indexOf("{sellerListing && (")
    check("D6 NEGATIVE (red at base: compare, coming soon, budget cards and the search box came first) — the matched homes lead: the tabs come before coming soon and the search",
      tabsAt > 0 && comingAt > tabsAt && searchAt > tabsAt && sellerAt > 0 && sellerAt < tabsAt, { sellerAt, tabsAt, comingAt, searchAt })
    check("D6 POSITIVE CONTROL — the finder sees every block it orders (seller card, tabs, coming soon, search heading)", sellerAt > 0 && tabsAt > 0 && comingAt > 0 && searchAt > 0, { sellerAt, tabsAt, comingAt, searchAt })
  }

  // ═══ E. THE TAB STRIP ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the narrow tab strip — one row, whole tabs, the active one always, the rest under More")
  {
    const TB = await load("app/components/ui/tabs.tsx")
    const fit = fn(TB, "fitStripItems")
    const r1 = fit ? fit([80, 80, 80, 80, 80], 0, 300, 60, 4) : null
    const r2 = fit ? fit([80, 80, 80], 4, 400, 60, 1) : null
    const r3 = fit ? fit([90, 300, 90], 0, 200, 60, 1) : null
    const r4 = fit ? fit([100, 100, 100], 10, 310, 60, -1) : null
    check("E1 NEGATIVE (red at base: absent) — fitStripItems: what fits is shown whole and in order, the ACTIVE item always, the rest folded; all-fit folds nothing",
      !!r1 && JSON.stringify(r1) === JSON.stringify({ visible: [0, 1, 4], hidden: [2, 3] }) && JSON.stringify(r2) === JSON.stringify({ visible: [0, 1, 2], hidden: [] })
        && JSON.stringify(r3) === JSON.stringify({ visible: [1], hidden: [0, 2] }) && JSON.stringify(r4) === JSON.stringify({ visible: [0, 1], hidden: [2] }),
      { r1, r2, r3, r4, err: fit ? undefined : TB.__err ?? absent("fitStripItems") })
    const tabsSrc = tokens("app/components/ui/tabs.tsx")
    check("E2 NEGATIVE (red at base: the sideways strip with chevron cues) — the old hook is RETIRED (tombstoned), the survivor exported",
      !/function useActiveTabStrip\b|function TabStripCues\b/.test(tabsSrc) && /function useTabStripFit\b/.test(tabsSrc) && /function TabStripMore\b/.test(tabsSrc)
        && /useActiveTabStrip/.test(raw("app/components/ui/tabs.tsx")) && /TOMBSTONE/.test(raw("app/components/ui/tabs.tsx")))
    const trig = TB.Tabs ? render(h(TB.Tabs, { value: "lab" }, h(TB.TabsList, null, h(TB.TabsTrigger, { value: "lab" }, "Content Lab")))) : ""
    check("E3 NEGATIVE (red at base: a trigger carried no value the More menu could open) — RENDERED: a tab names its value", /role="tab"[^>]*data-value="lab"|data-value="lab"[^>]*role="tab"/.test(trig), trig.slice(0, 300))
    G.__TB.pathname = "/portal/c1/properties"
    const NAV = await load("app/components/features/portal/base/PortalNav.tsx")
    const items = ["Home", "Properties", "My Tours", "Offers", "Documents", "Smart Search", "Messages", "Account"].map((label, i) => ({ label, href: i === 0 ? "/portal/c1" : `/portal/c1/p${i}`, icon: "home" }))
    items[1].href = "/portal/c1/properties"
    const nav = NAV.default ? render(h(NAV.default, { items })) : ""
    check("E4 NEGATIVE (red at base: chevron cues below md, three rows from md) — RENDERED: ONE row (no wrap), each tab a strip item, a More control, no chevron cue",
      /data-portal-nav-strip=""/.test(nav) && !/\bmd:flex-wrap\b/.test(nav) && (nav.match(/<a\b[^>]*data-strip-item=""/g) ?? []).length === items.length
        && /<button[^>]*data-strip-more=""[^>]*hidden=""|<button[^>]*hidden=""[^>]*data-strip-more=""/.test(nav) && !/data-portal-nav-cue/.test(nav) && !/Show more tabs/.test(nav), nav.slice(0, 400) || NAV.__err)
    check("E4 POSITIVE CONTROL — the active tab is still the one page (aria-current) — the finder reads the rendered strip", /aria-current="page"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Properties/.test(nav))
    const studio = code("app/dashboard/marketing/studio/marketing-studio-client.tsx"), navSrc = code("app/components/features/portal/base/PortalNav.tsx")
    check("E5 NEGATIVE (red at base) — the studio and the portal nav use the ONE behaviour (below md for the studio, a grid from md) and pick through More",
      /useTabStripFit\(\{[^}]*below: 768/.test(studio) && /<TabStripMore\b[\s\S]{0,400}setActiveTab\(t\.value\)/.test(studio) && !/TabStripCues|useActiveTabStrip/.test(blankStrings(studio))
        && /useTabStripFit\(\{/.test(navSrc) && /<TabStripMore\b/.test(navSrc) && !/TabStripCues|useActiveTabStrip/.test(blankStrings(navSrc)))
    check("E6 NEGATIVE (red at base) — the More control sits OUTSIDE the tablist (a tablist holds tabs only)",
      /<\/TabsList>\s*<TabStripMore\b/.test(studio))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed ? "WAVE159_TB_FAIL" : "WAVE159_TB_PASS"}`)
  console.log([
    "BLIND SPOTS: no browser — the strip's measured widths (useTabStripFit's DOM reads, ResizeObserver, fonts), the cover's photo crop",
    "and every layout are judged by the re-capture, not here; the strip's arithmetic is the pure fitStripItems. The linking door is",
    "DRIVEN on an in-memory client (scripts/in-memory-supabase.ts), so row security is not run — the door's own tenant pin and seat",
    "check are what is proven. recordShowingBuyerAgent, the buyer read in outside-offer-loop and the page's reads are proven by",
    "stripped source, not driven. The fixture's listings carry no photos and its alerts no result rows (FIXTURE notes in 159TB.md).",
  ].join("\n"))
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); console.log("WAVE159_TB_FAIL"); process.exit(1) })
