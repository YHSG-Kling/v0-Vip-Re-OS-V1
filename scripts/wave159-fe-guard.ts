#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave159-fe-guard.ts (npm run test:wave159-fe) — WAVE 159 · ROUND QZ · FIX LANE FE.
 *
 * The buyer portal (Properties), the seller portal and the listing showings page (the canary control), lifted from what an
 * independent reviewer read on the RUNNING app. Every correctness fix is driven through the product's own function or
 * component (react-dom/server), never a copy of it; each NEGATIVE is red at base and carries a POSITIVE CONTROL.
 *
 *   A. NAV       one active tab — the portal root is not "active" on every page under it (activePortalNavHref, PortalNav).
 *   B. BUYER     beds/baths print their numbers · budget and areas are not asked for when the page holds them · one
 *                showing verb · the compare hint names the form's own fields (no "$" under a "%" field) · the canary: no
 *                seller-private column is read and none prints, with a positive control that the scan sees one.
 *   C. SELLER    days on market from the date the line prints (hidden when unknown) · the vendor team follows the stage
 *                (no lender / title under "pre-listing prep") · the status card and "Next for you" lead, the glossary
 *                collapses · empty sections do not render.
 *   D. SHOWINGS  a failed insights read says so (fail closed) · the insights are THIS listing's, in the session tenant
 *                (the real action, driven on a fake database) · the AI cards sit inside the page layout, below the title ·
 *                the feedback empty state does not ask for a completed showing · "Buyer's agent not recorded".
 *   E–H. SC3b    Schedule Showing picks from the agent's contacts (no UUID) · the kiosk names the brokerage and agent ·
 *                "Free guides" lists guides only · a refused public-listing read is "try again", not a 404.
 *   I. SC3c      ONE public listing page: /listing/<key> redirects (query kept) to /listings/<id>, which carries the old
 *                page's extras behind its own gate; nothing draft, archived or unapproved comes through.
 *   J/K. SC3d    a visitor's payment request spends nothing; the showing request rides the one consented intake.
 *   L. SC3e      the public home-value doors: capped, the tenant from the agent's published page (never the body), one
 *                paid valuation per home per tenant per 30 days, and the staff path unchanged.
 *
 * Red at base:  W159FE_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fe-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fe-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FE_PASS | WAVE159_FE_FAIL · BLIND SPOTS
 * Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, stringLiterals } from "./strip-comments"

const ROOT = process.env.W159FE_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed (strings kept: the verbs and select lists ARE strings) — a tombstone naming an old verb is not a use. */
const code = (f: string) => stripComments(raw(f))

// ── the fake database (the action under test reads through it; nothing touches a real one) ──────────────────────────────
type Row = Record<string, any>
type Op = ["eq" | "neq" | "is" | "gt" | "gte" | "lte" | "in" | "ilike", string, unknown]
function fakeDb(tables: Record<string, Row[]>, refuse: ReadonlySet<string> = new Set()) {
  const reads: Array<{ table: string; filters: Op[] }> = []
  const writes: Array<{ table: string; row: Row }> = []
  const from = (table: string) => {
    const filters: Op[] = []
    reads.push({ table, filters })
    let single: "none" | "maybe" | "one" = "none"
    const run = () => {
      if (refuse.has(table)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" } }
      const rows = (tables[table] ?? []).filter((r) => filters.every(([op, col, v]) =>
        op === "eq" ? r[col] === v : op === "ilike" ? String(r[col] ?? "").toLowerCase().includes(String(v).replace(/%/g, "").toLowerCase()) : op === "neq" ? r[col] !== v : op === "is" ? (r[col] ?? null) === v : op === "gt" ? String(r[col]) > String(v) : op === "gte" ? String(r[col]) >= String(v) : op === "lte" ? String(r[col]) <= String(v) : (v as unknown[]).includes(r[col])))
      // The one embed this guard needs: an estimate's own valuation request.
      if (table === "home_value_estimates") for (const r of rows) r.valuation_requests ??= (tables.valuation_requests ?? []).find((v) => v.id === r.valuation_request_id) ?? null
      if (single !== "none") return { data: rows[0] ?? null, error: single === "one" && !rows[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: rows, error: null }
    }
    const b: any = {
      select: () => b, order: () => b, limit: () => b, or: () => b, not: () => b, range: () => b, filter: () => b,
      ilike: (c: string, v: unknown) => { filters.push(["ilike", c, v]); return b },
      neq: (c: string, v: unknown) => { filters.push(["neq", c, v]); return b },
      is: (c: string, v: unknown) => { filters.push(["is", c, v]); return b },
      eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b },
      gt: (c: string, v: unknown) => { filters.push(["gt", c, v]); return b },
      gte: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lte: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      in: (c: string, v: unknown[]) => { filters.push(["in", c, v]); return b },
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      insert: (row: Row) => { writes.push({ table, row }); const id = `new-${table}-${(tables[table] ?? []).length + 1}`; tables[table] = [...(tables[table] ?? []), { id, ...row }]; filters.push(["eq", "id", row.id ?? id]); return b },
      update: (row: Row) => { writes.push({ table, row }); return b },
      upsert: (row: Row) => { writes.push({ table, row }); return b },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    }
    return b
  }
  return { from, reads, writes, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed, except the ONE action driven ────────
const G = globalThis as any
G.__FE = { React: null as any, pathname: "/portal/c1/properties", db: fakeDb({}), actor: null as any, model: 0, ledger: [] as any[], vendors: [] as any[] }
const S = "globalThis.__FE"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map(globalThis.__FE.ip ? [['x-forwarded-for', globalThis.__FE.ip]] : []) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/image": `export default function Image(p) { return ${S}.React.createElement('img', { src: p.src, alt: p.alt }) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }; export function permanentRedirect(u){ throw new Error('redirect:' + u) }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/vendor-marketplace/resolve-contact-vendors": `export function buildVendorAudienceTags(){ return { audienceTags: [], stage: 'listing' } }; export async function resolveContactVendors(){ return ${S}.vendors }`,
}
/** Stubs only for the imports of the ONE action this guard drives (app/actions/ai-showing-management.ts, loaded with ?drive). */
const DRIVE: Record<string, string> = {
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.actor }`,
  "@/lib/ai/models": `export async function generateTextRouted(){ ${S}.model++; return { text: '{"performanceSummary":"Buyers liked the light.","strengths":["Natural light"],"improvements":["Price"],"recommendations":["Ask both agents for feedback"]}' } }`,
  "@/lib/kernel/action-ledger": `export async function ledgerSessionAction(meta, fn){ ${S}.ledger.push(meta); return await fn() }`,
  "@/lib/kernel/agent-identity-resolver": "export async function resolveUserIdToAgentRecord(){ return null }",
  "@/lib/auth/resolve-user-role": "export function isAdminOrBroker(){ return false }",
  "@/lib/db/best-effort": "export async function bestEffort(){ return { ok: true } }",
  "@/lib/errors": "export function handleError(e){ return { success: false, error: String((e && e.message) || e) } }",
  "@/lib/auth/agent-work-oversight": "export async function assertOverseesAgentWork(){ return { ok: false, error: 'not overseen' } }",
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
    const parent = String(ctx?.parentURL ?? "")
    if (parent.includes("ai-showing-management.ts?drive") && DRIVE[spec] !== undefined) return { url: dataUrl(DRIVE[spec]), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    // Sections I: the REAL public listing actions, with the two fire-and-forget writers recorded instead of run.
    if (spec === "@/app/actions/listing-landing") return { url: dataUrl(`export * from "${realUrl("app/actions/listing-landing.ts")}?real"; export async function logLandingSession(p){ ${S}.sessions?.push(p) }; export async function incrementLandingPageViews(id){ ${S}.views?.push(id) }`), shortCircuit: true }
    // Sections J / K: the paid rungs and the intake are counted, never run.
    if (parent.includes("property-lookup-rail.ts") && spec === "@/lib/property/rentcast") return { url: dataUrl(`export async function getRentcastPropertyRecord(){ ${S}.paid.push('rentcast'); return null }; export async function searchRentcastSaleListings(){ ${S}.paid.push('rentcast-listings'); return { success: false, listings: [] } }; export async function peekRentcastPropertyRecord(a){ return ${S}.stored }`), shortCircuit: true }
    if (parent.includes("property-lookup-rail.ts") && spec === "@/lib/property/address-lookup") return { url: dataUrl(`export async function lookupPropertyByAddress(){ ${S}.paid.push('public_records'); return null }; export async function lookupPropertyByAddressDetailed(){ ${S}.paid.push('public_records'); return null }`), shortCircuit: true }
    if (parent.includes("calculators.ts") && spec === "@/lib/identity/get-agent-context") return { url: dataUrl(`export async function getAgentContext(){ return ${S}.seat }`), shortCircuit: true }
    if (parent.includes("listing-landing.ts") && spec === "@/lib/contact-pipeline/contact-capture") return { url: dataUrl(`export * from "${realUrl("lib/contact-pipeline/contact-capture.ts")}?real"; export async function captureConsentedContact(i){ ${S}.intake.push(i); return { ok: true, contactId: 'contact-1' } }; export async function resolveConsentBrand(){ return 'Larkhaven Realty' }`), shortCircuit: true }
    if (parent.includes("listing-landing.ts") && spec === "@/lib/kernel/emit") return { url: dataUrl(`export async function emitKernelEvent(e){ ${S}.events.push(e) }`), shortCircuit: true }
    // Section L: the home-value doors — every paid rung, the intake and the outbound writers are counted, never run.
    if (/app\/actions\/(home-value(-lead)?|property-evaluation)\.ts\?real|calculators\.ts\?real&sc3e/.test(parent)) {
      const stub = (c: string) => ({ url: dataUrl(c), shortCircuit: true })
      if (spec === "@/lib/contact-pipeline/contact-capture") return stub(`export * from "${realUrl("lib/contact-pipeline/contact-capture.ts")}?real"; export async function captureContact(){ return { ok: false } }; export async function captureConsentedContact(i){ ${S}.intake.push(i); return { ok: true, action: 'created', contactId: 'contact-' + ${S}.intake.length, warnings: [] } }; export async function resolveConsentBrand(){ return 'Larkhaven Realty' }`)
      if (spec === "@/lib/cma/ai-cma-orchestrator") return stub(`export async function runAiCma(i){ ${S}.paid.push('cma:' + i.brokerageId); return { estimatedValueLow: 380000, estimatedValueMid: 400000, estimatedValueHigh: 420000, confidenceScore: 0.8, aiNarrative: 'Comparable sales.', disclaimers: [], adjustedComps: [{ comp: { address: '1 A St', salePrice: 400000, sqftLiving: 1800, saleDate: '2026-11-01' } }] } }`)
      if (spec === "@/lib/property/property-evaluation") return stub(`export async function evaluatePropertyValue(i){ ${S}.paid.push('evaluation:' + i.brokerageId); return { estimatedValue: 400000 } }`)
      if (spec === "@/lib/kernel/action-ledger") return stub(`export async function ledgerToolCall(_m, fn){ return await fn() }; export async function ledgerSessionAction(_m, fn){ return await fn() }`)
      if (spec === "@/lib/kernel/emit") return stub(`export async function emitKernelEvent(e){ ${S}.events.push(e); return {} }`)
      if (spec === "@/lib/campaign-sequences/auto-enroll") return stub("export async function autoEnrollContact(){ return {} }")
      if (spec === "@/lib/kernel/portal-value") return stub("export async function pushPortalValueCard(){ return { pushed: true } }")
      if (spec === "@/lib/intelligence/inbound-seller-intent-runner") return stub("export async function publishInboundSellerIntent(){}")
      if (spec === "@/lib/idxbroker-client") return stub("export class IDXBrokerClient { static async forBrokerage(){ return { searchProperties: async () => [] } } }")
      if (spec === "@/lib/ai-isa/property-lookup-rail") return stub("export async function lookupPublicPropertyFacts(){ return null }; export const STORED_FACTS_ONLY = {}")
      if (spec === "@/app/actions/home-value") return next(`${realUrl("app/actions/home-value.ts")}?real`, ctx)
    }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:") || String(r.url ?? "").includes("?real") || spec.includes("?real")) return r
    const url = String(r.url ?? "")
    const path = url.split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && !url.includes("?drive")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string, query = ""): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p) + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

/** The seller-private columns (the canary fixture's fields, scripts/preview/fixtures.ts SELLER_PRIVATE, plus the named terms). */
const SELLER_PRIVATE_COLUMN = /\b(showing_instructions|appointment_notes|access_code|lockbox\w*|seller_(?!contact_id\b)\w+|\w*commission\w*|floor_price|walkaway\w*|minimum_price)\b/

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FE.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const FACTS = await load("app/components/features/portal/portal-facts.ts")
  const FX = await load("scripts/preview/fixtures.ts")
  const CANARY = await load("scripts/preview/canary.ts")
  const CANARIES: readonly string[] = Array.isArray(FX.SELLER_PRIVATE_CANARIES) ? FX.SELLER_PRIVATE_CANARIES : []
  const PRIV: Record<string, any> = FX.SELLER_PRIVATE ?? {}

  // ═══ A. NAV ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the portal nav: ONE active tab, and the cut tabs are signalled")
  {
    const NAV = await load("app/components/features/portal/base/PortalNav.tsx")
    const items = [
      { label: "Home", href: "/portal/c1", icon: "home" }, { label: "Properties", href: "/portal/c1/properties", icon: "building" },
      { label: "My Tours", href: "/portal/c1/showings", icon: "calendar" }, { label: "Offers", href: "/portal/c1/offers", icon: "file-text" },
      { label: "Messages", href: "/portal/c1/messages", icon: "message-circle" }, { label: "Account", href: "/portal/c1/account", icon: "users" },
    ]
    const active = (html: string) => [...html.matchAll(/<a\b[^>]*class="([^"]*)"[^>]*>(?:<svg[\s\S]*?<\/svg>)?([^<]*)<\/a>/g)].filter((m) => /\bborder-primary\b/.test(m[1])).map((m) => m[2].trim())
    const at = (p: string) => { G.__FE.pathname = p; return render(h(NAV.default, { items })) }
    const onProps = NAV.default ? at("/portal/c1/properties") : "", onHome = NAV.default ? at("/portal/c1") : "", onNested = NAV.default ? at("/portal/c1/offers/o9") : ""
    check("A1 NEGATIVE (red at base) — on /portal/c1/properties ONLY Properties is active (base underlined Home too: the root matched every sub-page)",
      !!NAV.default && JSON.stringify(active(onProps)) === JSON.stringify(["Properties"]), NAV.__err ?? active(onProps))
    check("A1 POSITIVE CONTROL — on the root, Home is active; on a nested offer page, Offers is (the finder sees an active tab)",
      JSON.stringify(active(onHome)) === JSON.stringify(["Home"]) && JSON.stringify(active(onNested)) === JSON.stringify(["Offers"]), { onHome: active(onHome), onNested: active(onNested) })
    const pick = fn(NAV, "activePortalNavHref")
    check("A2 the pure rule: the LONGEST matching href wins; a sibling prefix (/properties-x) is not a parent; trailing slashes are ignored; no match → null",
      !!pick && pick(items, "/portal/c1/properties/") === "/portal/c1/properties" && pick(items, "/portal/c1/propertiesx") === "/portal/c1" && pick(items, "/elsewhere") === null,
      pick ? null : absent("activePortalNavHref"))
    check("A3 the active tab is announced (aria-current=\"page\") and the nav is named", /aria-current="page"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Properties/.test(onProps) && /<nav[^>]*aria-label="Portal"/.test(onProps))
    // Round QZ pass 6 (lane TB) moved this pin to the survivor rule: the chevron cue still cut a label under it at 360/390 and the
    // md wrap stacked fifteen tabs in three rows, so cut tabs are now reachable from a "More" menu on ONE row at every width.
    check("A4 cut tabs are reachable: the strip is ONE row at every width (no wrap) and carries the \"More\" control the tabs that do not fit fold into",
      /data-strip-more=""/.test(onProps) && /<a\b[^>]*data-strip-item=""/.test(onProps) && /data-portal-nav-strip=""/.test(onProps) && !/\bmd:flex-wrap\b/.test(onProps))
  }

  // ═══ B. BUYER ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the buyer's Properties page")
  const saved = [
    { id: "s1", property_address: "12 Marsh Hawk Lane", list_price: 389000, bedrooms: 3, bathrooms: 2, sqft: 1840, ai_match_score: 86, primary_photo_url: null, saved_at: "2026-12-01" },
    { id: "s2", property_address: "40 Sandpiper Court", list_price: 452000, bedrooms: 4, bathrooms: 3, sqft: 2210, ai_match_score: 78, primary_photo_url: null, saved_at: "2026-12-02" },
  ]
  // Seller-private values ride on the rows a buyer page receives, as a leak would deliver them — none may print.
  const comingSoon = [{ id: "l7", address: "157 Tidewater Drive", city: "Port Wren", list_price: 515000, bedrooms: 4, bathrooms: 3, sqft: 2400,
    showing_instructions: PRIV.showingInstructions, appointment_notes: PRIV.appointmentNotes, seller_walkaway_price: PRIV.walkawayPrice }]
  const searches = [
    { id: "a1", alert_name: "Beach towns", bedrooms_min: 3, bathrooms_min: 2, min_price: 380000, max_price: 600000, zip_codes: null, cities: ["Larkhaven Beach", "Port Wren"], property_types: null, frequency: "daily", is_active: true, last_run_at: null, last_match_count: 4 },
    { id: "a2", alert_name: "Bayhollow", bedrooms_min: 3, bathrooms_min: 2, min_price: 420000, max_price: 640000, zip_codes: null, cities: ["Bayhollow"], property_types: null, frequency: "daily", is_active: true, last_run_at: null, last_match_count: 2 },
  ]
  const prefs = { inferred_min_price: 400000, inferred_max_price: 555000, inferred_beds_min: 3, inferred_baths_min: 2, inferred_cities: ["Port Wren"], inferred_zip_codes: null, inferred_property_types: null, inferred_must_have_features: null, confidence_score: 0.72 }
  const DASH = await load("app/components/portal/PersonaPropertiesDashboard.tsx")
  const dashProps = {
    contact: { id: "c1", first_name: "Mia", last_name: "Hollis", contact_type: "buyer" }, customFields: {}, persona: "first_time_buyer",
    personaConfig: { id: "first_time_buyer", label: "First-time buyer", title: "First-time buyer" },
    savedProperties: saved, showings: [{ id: "sh1", status: "completed", scheduled_at: "2026-12-08T17:00:00Z", property_address: "157 Tidewater Drive", access_code: PRIV.accessCode, seller_notes: PRIV.sellerNotes }],
    offers: [], propertyAlerts: [], propertyInterests: [], contactId: "c1", comingSoonListings: comingSoon, recommendedProperties: [], recommendationPlan: null,
    portalView: "buyer", buyerSmartSearches: searches, buyerInferredPrefs: prefs, sellerListing: null,
  }
  G.__FE.pathname = "/portal/c1/properties"
  const dash = DASH.default ? render(h(DASH.default, dashProps)) : `NOT LOADED ${DASH.__err}`
  const dashText = visible(dash)
  {
    check("B0 the buyer dashboard renders under react-dom/server (every check below reads its real output)", !dash.startsWith("THREW") && !dash.startsWith("NOT LOADED") && dashText.includes("12 Marsh Hawk Lane"), dash.slice(0, 300))
    const bb = fn(FACTS, "bedsBathsOf")
    /** a unit word with NO number before it ("bd", "ba") once every counted one ("3 bd", "2.5 ba", a search's "3+ bd") is removed */
    const bare = (t: string, unit: string) => new RegExp(`\\b${unit}\\b`).test(t.replace(new RegExp(`\\d+(?:\\.\\d+)?\\+? ${unit}\\b`, "g"), ""))
    check("B1 NEGATIVE (red at base) — every match card prints its bedroom and bathroom COUNT (\"3 bd\", \"2 ba\", \"4 bd\", \"3 ba\"); no bare \"bd\"/\"ba\"",
      /\b3 bd\b/.test(dashText) && /\b2 ba\b/.test(dashText) && /\b4 bd\b/.test(dashText) && /\b3 ba\b/.test(dashText) && !bare(dashText, "bd") && !bare(dashText, "ba"),
      dashText.match(/.{0,20}\b(bd|ba)\b.{0,20}/g)?.slice(0, 6))
    check("B1 POSITIVE CONTROL — the reader takes either spelling, canonical first, and an unknown count stays null (never 0)",
      !!bb && JSON.stringify(bb({ bedrooms: 3, bathrooms: 2.5 })) === '{"beds":3,"baths":2.5}' && JSON.stringify(bb({ beds: "4", baths: 2 })) === '{"beds":4,"baths":2}' && JSON.stringify(bb({ bedrooms: null })) === '{"beds":null,"baths":null}', bb ? null : absent("bedsBathsOf"))
    const sf = fn(FACTS, "buyerSearchFacts")
    const facts = sf ? sf({ smartSearches: searches, inferredPrefs: prefs }) : {}
    check("B2 NEGATIVE (red at base) — \"Target budget\" and \"Preferred areas\" are not ASKED for: the page holds them, and the strip prints them with their source",
      !dashText.includes("Set your budget range") && !dashText.includes("Tell us your preferred neighborhoods") && dashText.includes("$380,000 – $640,000") && dashText.includes("Across your saved searches"),
      dashText.match(/.{0,40}(Set your budget range|preferred neighborhoods|380,000).{0,40}/g))
    const learnedOnly = sf ? sf({ smartSearches: [], inferredPrefs: prefs }) : {}, weak = sf ? sf({ smartSearches: [], inferredPrefs: { ...prefs, confidence_score: 0.3 } }) : {}
    check("B2 POSITIVE CONTROL — saved searches first, else a learned preference above the page's 0.4 threshold, else NOTHING (a widget keeps asking)",
      facts.preferred_areas?.value === "Larkhaven Beach, Port Wren, Bayhollow" && learnedOnly.budget_display?.value === "$400,000 – $555,000" && /Learned/.test(learnedOnly.budget_display?.source ?? "") && Object.keys(weak).length === 0,
      { facts, learnedOnly, weak })
    check("B3 NEGATIVE (red at base) — with results on screen the banner no longer says \"we're analyzing properties for you\"; it says what the results are",
      // WORDING MOVED (pass 12 rescore, 2026-12-28): "2 homes, each scored…" claimed a score for a home that showed none; the
      // banner now says "2 homes matched to your saved searches and preferences", and "Each is scored" only when every one is.
      // WORDING MOVED again (pass 12 rescore 2): the cards are the buyer's saved homes, so the banner says so — "matched to your saved
      // searches" contradicted the saved searches' own counts below it. The rule held: it counts what is on screen and claims no score.
      !/we.re analyzing properties/.test(dashText) && /2 saved homes, each checked against your budget and areas\./.test(dashText) && !/each scored|matched to your saved searches/.test(dashText), dashText.match(/Your saved homes.{0,160}/)?.[0])
    const verb = FACTS.SHOWING_REQUEST_VERB
    const OTHER_VERBS = /Schedule Tour|Schedule a Tour|Request Showing|Book a tour|Schedule a Showing|Schedule Showing|Analyze Deal/
    check("B4 POSITIVE CONTROL — the verb finder sees each old spelling", ["Schedule Tour", "Request Showing", "Book a tour", "Schedule a Showing"].every((v) => OTHER_VERBS.test(`<b>${v}</b>`)))
    check(`B4 NEGATIVE (red at base) — the dashboard names the showing request ONE way ("${verb}") on the match cards and the Coming Soon cards`,
      typeof verb === "string" && (dashText.split(verb).length - 1) >= 3 && !OTHER_VERBS.test(dashText), dashText.match(new RegExp(`.{0,30}(${OTHER_VERBS.source}).{0,10}`, "g"))?.slice(0, 5))
    const verbFiles = ["app/components/portal/PersonaPropertiesDashboard.tsx", "app/portal/[contactId]/properties/[propertyId]/PropertyDetailIntelligenceClient.tsx",
      "app/components/portal/PropertyDetailsView.tsx", "app/portal/[contactId]/showings/page.tsx", "app/portal/[contactId]/assistant/buyer-assistant-client.tsx", "app/components/portal/HelpPageContent.tsx"]
    const stray = verbFiles.flatMap((f) => (code(f).match(new RegExp(OTHER_VERBS.source.replace("|Analyze Deal", ""), "g")) ?? []).map((m) => `${f.split("/").pop()}: ${m}`))
    check("B4 NEGATIVE (red at base) — no other buyer-portal file the reviewer's flow reaches spells it another way (comments excluded: a tombstone is not a use)", stray.length === 0, stray)

    // The compare hint — the engine's labels vs the form's.
    const BP = await load("lib/calculators/buyer-payment.ts")
    const LAF = await load("app/components/calculators/LoanAssumptionsFields.tsx")
    const engineWords = fn(BP, "calculatorNeeds") && fn(BP, "buyerPaymentFor") ? BP.calculatorNeeds(BP.buyerPaymentFor(389000, {})).join("; ") : ""
    check("B5 POSITIVE CONTROL — the ENGINE's words for a blank form do say \"Down payment ($)\" (the defect the hint printed is real)", engineWords.includes("Down payment ($)") && /Enter a value/.test(engineWords), engineWords)
    const hint = fn(LAF, "loanAssumptionsHint") && fn(BP, "buyerPaymentFor") ? LAF.loanAssumptionsHint(BP.buyerPaymentFor(389000, {})) : null
    check("B5 the hint for a blank form names the form's five fields in its own labels, units included, once — no \"Enter a value\"",
      typeof hint === "string" && ["Down payment (%)", "Interest rate (%)", "Loan term (years)", "Property-tax rate (%/yr)", "Insurance ($/yr)"].every((l) => hint.includes(l)) && !hint.includes("Enter a value") && !hint.includes("Down payment ($)"),
      hint ?? absent("loanAssumptionsHint"))
    const half = LAF.loanAssumptionsHint && BP.buyerPaymentFor ? LAF.loanAssumptionsHint(BP.buyerPaymentFor(389000, { downPaymentPct: "10", ratePct: "6.5", termYears: "30" })) : null
    const bad = LAF.loanAssumptionsHint && BP.buyerPaymentFor ? LAF.loanAssumptionsHint(BP.buyerPaymentFor(389000, { downPaymentPct: "140" })) : null
    check("B5 …only what is still missing is named, and a refusal is said against the form's label (\"Down payment (%) must be a percent…\")",
      typeof half === "string" && !half.includes("Down payment") && half.includes("Insurance ($/yr)") && typeof bad === "string" && bad.startsWith("Down payment (%) must be"), { half, bad })
    const CMP = await load("app/portal/[contactId]/properties/CompareHomesCard.tsx")
    const cmp = CMP.CompareHomesCard ? render(h(CMP.CompareHomesCard, { contactId: "c1", savedHomes: saved })) : `NOT LOADED ${CMP.__err}`
    const cmpText = visible(cmp)
    check("B5 NEGATIVE (red at base) — the compare card under a blank form prints NO dollar unit beside the percent field (\"Down payment ($)\") and no \"Enter a value\"",
      cmpText.includes("Down payment (%)") && !cmpText.includes("Down payment ($)") && !cmpText.includes("Enter a value") && /data-compare-payment-hint/.test(cmp), cmpText.match(/.{0,60}Down payment \(\$\).{0,40}/)?.[0] ?? cmp.slice(0, 200))
    check("B6 layout (compare): one column below 400 px, a column per home from 400 px; label over value in a narrow card; values never break; pills wrap inside",
      /grid-cols-1[^"]*min-\[400px\]:grid-cols-\[repeat\(var\(--compare-cols\),minmax\(0,1fr\)\)\]/.test(cmp) && /--compare-cols:\s*2/.test(cmp)
        && /data-compare-row=""/.test(cmp) && /class="flex flex-col @\[11rem\]:flex-row/.test(cmp) && /font-medium whitespace-nowrap/.test(cmp) && /whitespace-normal/.test(code("app/portal/[contactId]/properties/CompareHomesCard.tsx")),
      cmp.match(/<div class="grid[^"]*"[^>]*>/)?.[0])

    // The canary — seller-private terms never reach the buyer.
    const scan = fn(CANARY, "scanCanaries")
    const leakHits = scan ? scan(CANARIES, dashText + " " + cmpText, dash + cmp) : null
    check(`B7 CANARY NEGATIVE (holds at base too — kept at 0) — fed rows CARRYING the ${CANARIES.length} seller-private tokens (instructions, access code, seller notes, walk-away price), the buyer dashboard and compare card print and send NONE`,
      CANARIES.length >= 8 && Array.isArray(leakHits) && leakHits.length === 0 && dashText.includes("157 Tidewater Drive"), leakHits ?? absent("scanCanaries"))
    const control = scan ? scan(CANARIES, visible(render(h("p", null, PRIV.showingInstructions))), "") : []
    check("B7 CANARY POSITIVE CONTROL — the same render → scan path FINDS a token when a row's instructions are printed", control.length === 1 && control[0]?.token === "KX-4417", control)
    const page = code("app/portal/[contactId]/properties/page.tsx")
    const selectArgs = (src: string) => {
      const consts = new Map([...src.matchAll(/const\s+([A-Z_][A-Z0-9_]*)\s*=\s*\n?\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]))
      return [...src.matchAll(/\.from\(\s*"(\w+)"\s*\)\s*\.select\(\s*(?:"([^"]*)"|([A-Z_][A-Z0-9_]*))/g)].map((m) => ({ table: m[1], cols: m[2] ?? consts.get(m[3] ?? "") ?? `UNRESOLVED ${m[3]}` }))
    }
    const reads = selectArgs(page)
    const leaky = reads.filter((r) => (["listings", "showings", "offers", "showing_requests"].includes(r.table) && (r.cols.trim() === "*" || SELLER_PRIVATE_COLUMN.test(r.cols))) || r.cols.startsWith("UNRESOLVED"))
    check(`B8 CANARY NEGATIVE (holds at base too) — none of the Properties page's ${reads.length} reads of listings / showings / offers / requests asks for \`*\` or a seller-private column`,
      reads.length >= 8 && leaky.length === 0, leaky)
    const specimen = selectArgs('x.from("listings").select("id, address, showing_instructions"); y.from("showings").select("*"); z.from("offers").select("id, seller_net_estimate")')
    check("B8 POSITIVE CONTROL — the read finder flags instructions, a bare *, and a seller_ column in specimens (and leaves seller_contact_id alone)",
      specimen.length === 3 && specimen.every((r) => r.cols.trim() === "*" || SELLER_PRIVATE_COLUMN.test(r.cols)) && !SELLER_PRIVATE_COLUMN.test("id, seller_contact_id"))
    check("B9 the Properties page has its own heading (h1 \"Properties\"), and the dashboard's title is an h2 beneath it (wave 159 lane FQ3: the h2 reads \"Your home search\" — the page carried two titles, \"Properties\" and \"Property Search\")",
      /<h1 className="text-3xl font-bold">Properties<\/h1>/.test(page) && /<h2 class="text-xl font-semibold">Your home search<\/h2>/.test(dash) && !/<h1[^>]*>(?:Property Search|Your home search)/.test(dash))
    check("B10 layout: the portal reserves the launcher's height below the page (nothing sits under \"Call me back\")",
      /data-launcher-clearance=""\s+className=\{agentHasDIDAvatar \? "h-40" : "h-28"\}/.test(code("app/portal/[contactId]/layout.tsx")))
  }

  // ═══ C. SELLER ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the seller's portal")
  {
    const LSC = await load("app/components/portal/ListingStatsCard.tsx")
    const DOM = await load("lib/listings/compute-dom.ts")
    const base = { id: "l1", seller_contact_id: "c2", address: "157 Tidewater Drive", city: "Port Wren", state: "FL", list_price: 515000, status: "active", listing_status: "active",
      listing_date: "2026-11-04", go_live_date: null, dom: null, bedrooms: 4, bathrooms: 3, square_feet: 2400, description: null, primary_photo_url: null }
    const card = (l: any) => (LSC.ListingStatsCard ? render(h(LSC.ListingStatsCard, { listing: l, metrics: null, contactId: "c2" })) : `NOT LOADED ${LSC.__err}`)
    const unknown = visible(card(base))
    check("C1 NEGATIVE (red at base) — with no live date recorded the line prints the listed date and NO day count (base: \"Listed Nov 4, 2026 · 0 days on market\" on Dec 16)",
      unknown.includes("Listed Nov 4, 2026") && !/days? on market/.test(unknown), unknown.match(/.{0,40}(Listed|on market).{0,40}/g))
    const live = { ...base, go_live_date: "2026-11-04" }
    const days = fn(DOM, "computeDaysOnMarketForListing") ? DOM.computeDaysOnMarketForListing(live).days : null
    const known = visible(card(live))
    check("C1 POSITIVE CONTROL — with a live date the card prints THAT date and the count taken from it (compute-dom's own number, basis said)",
      typeof days === "number" && days > 0 && known.includes("On the market since Nov 4, 2026 (planned date)") && known.includes(`${days} days on market`), { days, line: known.match(/.{0,60}on market.{0,10}/)?.[0] })
    const svt = fn(FACTS, "sellerVendorTeam")
    const vendors = [{ id: "v1", name: "Harborline Lending", category: "lender" }, { id: "v2", name: "Keystone Title & Escrow", category: "title" }, { id: "v3", name: "Lumen Coastal Photography", category: "photographer" }]
    const prep = svt ? svt("pre_listing", vendors) : null, sale = svt ? svt("active", vendors) : null
    check("C2 the vendor team follows the stage: before listing it is the PREP team without lender / title; once active it is the listing team with every pro",
      !!prep && prep.title === "Pre-Listing Vendor Team" && prep.vendors.map((v: any) => v.id).join() === "v3" && !!sale && sale.title === "Your Listing Team" && sale.vendors.length === 3,
      svt ? { prep: prep?.vendors.map((v: any) => v.name), sale: sale?.title } : absent("sellerVendorTeam"))
    const VTC = await load("app/components/portal/ContactVendorToolkitCard.tsx")
    G.__FE.db = fakeDb({ contacts: [{ id: "c2", brokerage_id: "b1", team_id: null, contact_type: "seller", contact_persona: null, buyer_stage: null }] })
    G.__FE.vendors = vendors
    const vcard = async (status: string | null) => { if (!VTC.ContactVendorToolkitCard) return `NOT LOADED ${VTC.__err}`; try { return render(await VTC.ContactVendorToolkitCard({ contactId: "c2", portalView: "seller", listingStatus: status })) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 200)}` } }
    const activeCard = visible(await vcard("active")), prepCard = visible(await vcard("pre_listing"))
    check("C2 NEGATIVE (red at base) — an ACTIVE listing's card is not \"Pre-Listing Vendor Team\"; a pre-listing card lists no lender or title company; categories read as words (\"Lender\", not \"lender\")",
      activeCard.includes("Your Listing Team") && !activeCard.includes("Pre-Listing") && /\bLender\b/.test(activeCard) && !/(^|\s)lender(\s|$)/.test(activeCard)
        && prepCard.includes("Pre-Listing Vendor Team") && !prepCard.includes("Harborline") && !prepCard.includes("Keystone") && prepCard.includes("Lumen Coastal Photography"),
      { activeCard: activeCard.slice(0, 220), prepCard: prepCard.slice(0, 220) })
    const vsrc = code("app/components/portal/ContactVendorToolkitCard.tsx")
    check("C3 layout: vendor names are not truncated, and two columns appear only when the CARD is wide (container query, no viewport md:grid-cols-2)",
      /className="@container"/.test(vsrc) && /@md:grid-cols-2/.test(vsrc) && !/[^@]md:grid-cols-2/.test(vsrc) && !/font-medium[^"]*truncate[^"]*">\s*\{v\.name/.test(vsrc))
    const home = code("app/portal/[contactId]/seller-home.tsx")
    const at = (s: string) => home.indexOf(s)
    check("C4 NEGATIVE (red at base) — the listing status card LEADS (before the glossary panel), with one \"Next for you\" line right under it",
      at("<ListingStatsCard") > -1 && at("data-next-for-you") > at("<ListingStatsCard") && at("<MilestoneEducationPanel") > at("data-next-for-you"), { stats: at("<ListingStatsCard"), next: at("data-next-for-you"), glossary: at("<MilestoneEducationPanel") })
    const MEP = await load("app/components/portal/milestone-education-panel.tsx")
    const PC = await load("lib/portal/persona-config.ts")
    const exp = fn(PC, "resolvePortalExperience") ? PC.resolvePortalExperience({ contactType: "seller", persona: null, view: "seller" }) : null
    const guide = MEP.PortalPersonaGuide && exp ? render(h(MEP.PortalPersonaGuide, { experience: exp })) : `NOT LOADED ${MEP.__err}`
    check("C5 NEGATIVE (red at base) — the glossary is collapsed behind \"Words you will hear\" (a <details>: one tap opens it, the terms stay in the page)",
      /<details[^>]*data-portal-glossary=""/.test(guide) && /<summary[\s\S]*Words you will hear[\s\S]*<\/summary>\s*<dl/.test(guide) && !/<details[^>]*\sopen/.test(guide), guide.slice(0, 300))
    check("C6 NEGATIVE (red at base) — empty sections do not render: no \"No messages yet\" / \"Vendor assignments will appear here\" cards; feedback, offers and market position render only with content",
      !home.includes("No messages yet") && !home.includes("Vendor assignments will appear here") && /\{hasFeedback && \(/.test(home) && /\{hasOffers && \(/.test(home) && /\{hasMarketPosition && \(/.test(home) && /data-quiet-sections/.test(home))
    check("C6 POSITIVE CONTROL — a vendor read that FAILED still renders (a refused read never reads as \"nothing yet\")", /showVendorAssignments = !!vendorError \|\|/.test(home))
  }

  // ═══ D. SHOWINGS (the canary-control page) ══════════════════════════════════════════════════════════════════════════
  section("D · the listing showings page")
  {
    // ShowingIntelligenceCard + showingIntelligenceState MOVED into the client layout (wave 159 QZ lane FK, import budget).
    const SIC = await load("app/dashboard/listings/[id]/showings/showings-client.tsx")
    const stateOf = fn(SIC, "showingIntelligenceState")
    const failedRead = { success: false, error: "AI_GATEWAY_API_KEY is not set" }
    const html = (r: any) => (SIC.ShowingIntelligenceCard ? visible(render(h(SIC.ShowingIntelligenceCard, { result: r, listingId: "l1" }))) : "")
    check("D1 NEGATIVE (red at base) — a FAILED insights read says \"Showing intelligence is unavailable right now\", never the empty line (fail closed)",
      html(failedRead).includes("Showing intelligence is unavailable right now") && !/builds as/.test(html(failedRead)) && stateOf?.(failedRead).kind === "unavailable" && stateOf?.(null).kind === "unavailable",
      stateOf ? html(failedRead) : absent("showingIntelligenceState in showings-client.tsx"))
    check("D1 POSITIVE CONTROL — a successful read with no showings IS the empty line; with showings the card prints the action's own keys",
      stateOf?.({ success: true, insights: { totalShowings: 0 } }).kind === "empty" && /builds as showings and feedback come in/.test(html({ success: true, insights: { totalShowings: 0 } }))
        && /2 showings · 1 completed · 1 with feedback/.test(html({ success: true, insights: { totalShowings: 2, completedShowings: 1, feedbackReceived: 1, performanceSummary: "Buyers liked the light.", strengths: ["Natural light"] } }))
        && html({ success: true, insights: { totalShowings: 2, completedShowings: 1, feedbackReceived: 1, performanceSummary: "Buyers liked the light." } }).includes("Buyers liked the light."))
    const linkHtml = SIC.ShowingIntelligenceCard ? render(h(SIC.ShowingIntelligenceCard, { result: { success: true, insights: { totalShowings: 0 } }, listingId: "l1" })) : ""
    check("D2 \"View showings\" goes to THIS listing's list, not the global /showings", /href="\/dashboard\/listings\/l1\/showings#showings-list"/.test(linkHtml) && !/href="\/showings"/.test(linkHtml))

    // The action itself, driven: agent AG1 has 1 showing on listing L1 and 2 on L2 (tenant B1); L3 belongs to tenant B2.
    const B1 = "11111111-1111-4111-8111-111111111111", B2 = "22222222-2222-4222-8222-222222222222", AG1 = "33333333-3333-4333-8333-333333333333"
    const L1 = "44444444-4444-4444-8444-444444444444", L2 = "55555555-5555-4555-8555-555555555555", L3 = "66666666-6666-4666-8666-666666666666"
    const tables = {
      listings: [{ id: L1, brokerage_id: B1 }, { id: L2, brokerage_id: B1 }, { id: L3, brokerage_id: B2 }],
      showings: [
        { id: "s1", agent_id: AG1, brokerage_id: B1, listing_id: L1, scheduled_date: "2026-12-08", status: "completed", showing_feedback_requests: [] },
        { id: "s2", agent_id: AG1, brokerage_id: B1, listing_id: L2, scheduled_date: "2026-12-09", status: "completed", showing_feedback_requests: [] },
        { id: "s3", agent_id: AG1, brokerage_id: B1, listing_id: L2, scheduled_date: "2026-12-10", status: "scheduled", showing_feedback_requests: [] },
      ],
    }
    G.__FE.actor = { isAuthenticated: true, brokerageId: B1, userId: "77777777-7777-4777-8777-777777777777", agentId: AG1, userType: "agent" }
    const ASM = await load("app/actions/ai-showing-management.ts", "?drive")
    const insights = fn(ASM, "getAIShowingInsights")
    const range = { start: "2026-11-16", end: "2026-12-16" }
    const drive = async (args: any[], refuse: string[] = []) => { G.__FE.db = fakeDb(tables, new Set(refuse)); G.__FE.model = 0; G.__FE.ledger = []; try { return { r: await insights!(...args), model: G.__FE.model, db: G.__FE.db } } catch (e) { return { r: { threw: String(e) }, model: G.__FE.model, db: G.__FE.db } } }
    const whole = insights ? await drive([AG1, range]) : null
    check("D3 POSITIVE CONTROL — the action, driven on the fake database, counts the agent's whole book when no listing is named (3 showings, one model call)",
      whole?.r?.success === true && whole.r.insights?.totalShowings === 3 && whole.model === 1, whole ? whole.r : absent("getAIShowingInsights (driven)") + ` ${ASM.__err ?? ""}`)
    const scoped = insights ? await drive([AG1, range, { listingId: L1 }]) : null
    check("D3 NEGATIVE (red at base) — named listing L1, the insights count ONLY L1's showings (1, not the agent's 3) and the ledger records the listing",
      scoped?.r?.success === true && scoped.r.insights?.totalShowings === 1 && G.__FE.ledger.some((m: any) => m?.detail?.listing_id === L1), scoped?.r)
    const foreign = insights ? await drive([AG1, range, { listingId: L3 }]) : null
    check("D4 NEGATIVE (red at base) — a listing in ANOTHER tenant is refused before any showing is read or any model is called (tenant from the session)",
      foreign?.r?.success === false && foreign.model === 0 && !foreign.db.reads.some((x: any) => x.table === "showings"), foreign ? { r: foreign.r, model: foreign.model } : null)
    const tenantRead = scoped?.db.reads.find((x: any) => x.table === "listings")
    check("D4 …the listing check reads the SESSION's brokerage (B1), not a value the caller supplied",
      !!tenantRead && tenantRead.filters.some(([op, c, v]: Op) => op === "eq" && c === "brokerage_id" && v === B1), tenantRead?.filters)
    const refused = insights ? await drive([AG1, range, { listingId: L1 }], ["showings"]) : null
    check("D5 NEGATIVE (red at base) — a REFUSED showings read is a failure (success:false), never \"0 showings\" (base: success:true, totalShowings 0)",
      refused?.r?.success === false && refused.model === 0, refused?.r)
    const badId = insights ? await drive([AG1, range, { listingId: "not-a-uuid" }]) : null
    check("D5 …a malformed listing id is refused up front", badId?.r?.success === false && /listing/i.test(String(badId.r.error)), badId?.r)
    const pg = code("app/dashboard/listings/[id]/showings/page.tsx")
    check("D6 the page asks for THIS listing's insights (listing's agent, { listingId }) and renders no card outside the padded layout",
      /getAIShowingInsights\(\s*insightsAgentId,[^)]*\{\s*listingId\s*\}\s*\)/.test(pg) && /return \(\s*<ShowingsClient/.test(pg) && /intelligence=\{/.test(pg))
    // The client layout, rendered: the AI cards sit below the title inside the p-6 gutter; the agent fallback; the feedback empty state.
    const SC = await load("app/dashboard/listings/[id]/showings/showings-client.tsx")
    const done = { id: "sh1", status: "completed", scheduled_date: "2026-12-08", scheduled_time: "17:00", buyer_agent_name: null, buyer_agent_email: null, buyer_agent_phone: null }
    const client = SC.default ? render(h(SC.default, {
      listing: { id: "l1", address: "157 Tidewater Drive", city: "Port Wren", state: "FL", agent_id: AG1, lifecycle_stage: "active", showing_instructions: PRIV.showingInstructions },
      brokerageId: B1, agentUserId: AG1, mode: { mode: "manual" }, initialRequests: [], initialShowings: [done], analytics: null, feedbackCards: [],
      intelligence: SIC.ShowingIntelligenceCard ? h(SIC.ShowingIntelligenceCard, { result: failedRead, listingId: "l1" }) : h("div", { "data-showing-intelligence": "x" }),
    })) : `NOT LOADED ${SC.__err}`
    const iTitle = client.indexOf("<h1"), iAi = client.indexOf("data-showing-intelligence"), iGutter = client.indexOf('class="flex flex-col gap-6 p-6"')
    check("D6 NEGATIVE (red at base) — rendered, the intelligence card sits INSIDE the padded layout and BELOW the page title",
      iGutter > -1 && iTitle > iGutter && iAi > iTitle, { iGutter, iTitle, iAi, err: SC.__err })
    const cText = visible(client)
    check("D7 NEGATIVE (red at base) — beside a completed showing the feedback panel does not say \"Complete showings\"; it names the completed one and Collect Feedback",
      !/Complete showings to see/.test(cText) && /1 completed showing, no feedback collected yet/.test(cText) && /Collect Feedback/.test(cText), cText.match(/Feedback Summary.{0,140}/)?.[0])
    const FSP = await load("app/components/dashboard/listings/showings/feedback-summary-panel.tsx")
    check("D7 POSITIVE CONTROL — with NO completed showing the panel still says analytics come once showings are completed",
      fn(FSP, "feedbackEmptyLine")?.(0)?.includes("once showings are completed") === true && fn(FSP, "feedbackEmptyLine")?.(2)?.startsWith("2 completed showings") === true)
    check("D8 NEGATIVE (red at base) — an unrecorded buyer's agent reads \"Buyer's agent not recorded\", never a person called \"Unknown Agent\"",
      cText.includes("Buyer's agent not recorded") && !cText.includes("Unknown Agent"), cText.match(/.{0,30}(Unknown Agent|not recorded).{0,30}/)?.[0])
    check("D8 POSITIVE CONTROL — a recorded buyer's agent prints by name",
      SC.default ? visible(render(h(SC.default, { listing: { id: "l1", address: "157 Tidewater Drive", city: null, state: null, agent_id: AG1, lifecycle_stage: "active", showing_instructions: null }, brokerageId: B1, agentUserId: AG1, mode: { mode: "manual" }, initialRequests: [], initialShowings: [{ ...done, buyer_agent_name: "Rosa Kim" }], analytics: null, feedbackCards: [] }))).includes("Rosa Kim") : false)
    check("D9 the canary control still sees what it hunts: the agent's own showings page receives the listing's instructions (positive control kept intact)",
      /showing_instructions: showingInstructions/.test(pg))
  }

  // ═══ E–H. LANE SC3b (the residuals lane SC3 named) ══════════════════════════════════════════════════════════════════
  section("E · Schedule Showing picks a buyer from the agent's contacts")
  {
    const SC = await load("app/dashboard/listings/[id]/showings/showings-client.tsx")
    const src = code("app/dashboard/listings/[id]/showings/showings-client.tsx")
    const asksForId = (t: string) => /Buyer Contact ID|Contact UUID/.test(t)
    check("E1 NEGATIVE (red at base) — the dialog no longer asks the agent to type a contact UUID", !!src && !asksForId(src))
    check("E1 POSITIVE CONTROL — the finder sees the old field", asksForId('<Label htmlFor="contact-id">Buyer Contact ID</Label>') && asksForId('placeholder="Contact UUID..."'))
    const PL = await load("app/components/dashboard/listings/showings/confirmed-showings-list.tsx")
    const P = PL.ShowingContactPicker
    const base = { error: null, query: "", selected: null, onQuery() {}, onSelect() {} }
    const mia = { id: "con-pk-1", first_name: "Mia", last_name: "Hollis", email: "mia@example.test", phone: null }
    const list = P ? render(h(P, { ...base, contacts: [mia] })) : ""
    check("E2 POSITIVE (red at base) — the dialog's picker lists a contact by name and email, keyed on contacts.id (the column createShowing reads)",
      /data-contact-id="con-pk-1"/.test(list) && visible(list).includes("Mia Hollis") && visible(list).includes("mia@example.test")
        && /<ShowingContactPicker\b/.test(src) && /contactId: contact\.id\b/.test(src) && /\.eq\("id", params\.contactId\)/.test(code("app/actions/showings.ts")),
      P ? list.slice(0, 300) : absent("ShowingContactPicker"))
    const refused = P ? visible(render(h(P, { ...base, contacts: [], error: "permission denied" }))) : ""
    const empty = P ? visible(render(h(P, { ...base, contacts: [] }))) : ""
    check("E3 a REFUSED read says so and is never drawn as \"no contacts\"; a real empty book says it has none",
      refused.includes("could not be read") && !refused.includes("no contacts yet") && empty.includes("You have no contacts yet"), { refused, empty })
    check("E4 the list is the session-gated getContacts (agent sees own contacts only) — no lead reader on the page",
      /getContacts\(\{ search: contactQuery/.test(src) && !/from "@\/app\/actions\/(leads?|crm)\b/.test(src)
        && /userType === "agent" && agentId\) \{\s*query = query\.eq\("agent_id", agentId\)/.test(code("app/actions/contacts.ts")))
  }

  section("F · the open-house kiosk says who receives the details")
  {
    const K = await load("app/open-house/[eventId]/signin/sign-in-kiosk.tsx")
    const event = { id: "e1", title: "Open house", propertyAddress: "12 Marsh Hawk Lane", eventDate: "2026-12-27", brokerageName: "Larkhaven Realty", agent: { displayName: "Rosa Kim", photoUrl: null }, branding: null }
    const text = K.SignInKiosk ? visible(render(h(K.SignInKiosk, { event }))) : ""
    const onlyAgent = (t: string) => /used only by/i.test(t)
    check("F1 NEGATIVE (red at base) — the kiosk no longer says the details are used only by the agent", !!text && !onlyAgent(text), K.__err ?? text.slice(-300))
    check("F1 POSITIVE CONTROL — the finder sees the old line", onlyAgent("Your info is kept private and used only by Rosa Kim."))
    check("F2 POSITIVE (red at base) — it names the brokerage the consent names, and its agent",
      text.includes("Your details go to Larkhaven Realty and its agent Rosa Kim."), K.__err ?? text.slice(-300))
  }

  section("G · the public website's \"Free guides\" are guides")
  {
    const SITE = await load("app/site/[slug]/page.tsx")
    const form = (slug: string, name: string, magnet_type: string) => ({ slug, name, magnet_type, brokerage_id: "b1", is_active: true })
    const siteWith = async (forms: Row[]) => {
      G.__FE.db = fakeDb({ brokerages: [{ id: "b1", slug: "larkhaven", name: "Larkhaven Realty", status: "active", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }], lead_capture_forms: forms })
      try { return render(await SITE.default({ params: Promise.resolve({ slug: "larkhaven" }), searchParams: Promise.resolve({}) })) } catch (e) { return `THREW ${String((e as Error)?.message ?? e)}` }
    }
    const html = SITE.default ? await siteWith([form("ask", "Ask us about a home", "generic_form"), form("open", "Open house RSVP", "open_house"), form("value", "Home value report", "home_valuation"), form("buy", "First-home guide", "buyer_guide")]) : ""
    const list = html.match(/Free guides<\/h2>[\s\S]*?<\/ul>/)?.[0] ?? ""
    check("G1 POSITIVE CONTROL — a guide form is listed under Free guides (the finder reads the real list)", list.includes("First-home guide"), SITE.__err ?? html.slice(0, 300))
    check("G1 NEGATIVE (red at base) — the contact form, the RSVP form and the valuation form are not listed as guides",
      !!list && !list.includes("Ask us about a home") && !list.includes("Open house RSVP") && !list.includes("Home value report"), visible(list))
    check("G2 POSITIVE — the valuation form still opens from its own button", /href="[^"]*value"[^>]*>\s*Get my home evaluation/.test(html))
    G.__FE.db = fakeDb({ brokerages: [{ id: "b1", slug: "larkhaven", name: "Larkhaven Realty", status: "active" }], lead_capture_forms: [] }) // the same site, no logo
    const bare = await SITE.default({ params: Promise.resolve({ slug: "larkhaven" }), searchParams: Promise.resolve({}) }).then(render, (e: unknown) => String(e))
    check("OI-W160-13 control — the same site with no logo on file is held", /This page is on hold/.test(bare), bare.slice(0, 200))
    const none = SITE.default ? await siteWith([form("ask", "Ask us about a home", "generic_form")]) : ""
    check("G2 NEGATIVE (red at base) — with only a contact form there is no \"Free guides\" section", !!none && !none.startsWith("THREW") && !none.includes("Free guides"), none.slice(0, 200))
  }

  section("H · /listings/<id>: a refused read is not \"not found\"")
  {
    const PG = await load("app/listings/[listingId]/page.tsx")
    const id = "44444444-4444-4444-8444-444444444444"
    const tables = { listings: [{ id, brokerage_id: "b1", status: "active", address: "12 Marsh Hawk Lane", city: "Port Wren", state: "FL", zip: "32000", list_price: 389000, agent_id: null }], brokerages: [{ id: "b1", name: "Larkhaven Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }] }
    const open = async (refuse: string[] = [], at = id) => {
      G.__FE.db = fakeDb(tables, new Set(refuse))
      const quiet = console.error
      console.error = () => {}
      try {
        const el = await PG.default({ params: Promise.resolve({ listingId: at }) })
        const meta = await PG.generateMetadata({ params: Promise.resolve({ listingId: at }) })
        return { text: visible(render(el)), title: String(meta?.title), threw: "" }
      } catch (e) { return { text: "", title: "", threw: String((e as Error)?.message ?? e) } } finally { console.error = quiet }
    }
    const ok = PG.default ? await open() : null
    check("H1 POSITIVE CONTROL — a readable public listing renders its street", !!ok && ok.text.includes("12 Marsh Hawk Lane"), PG.__err ?? ok)
    const refused = PG.default ? await open(["listings"]) : null
    check("H2 NEGATIVE (red at base) — a REFUSED listing read is not a 404 and is not titled \"Listing Not Found\"",
      !!refused && refused.threw === "" && refused.title !== "Listing Not Found", PG.__err ?? refused)
    check("H2 POSITIVE (red at base) — it says the listing could not be loaded and offers Try again, printing nothing of the row",
      !!refused && refused.text.includes("This listing could not be loaded") && refused.text.includes("Try again") && !refused.text.includes("Marsh Hawk"), refused)
    const gone = PG.default ? await open([], "55555555-5555-4555-8555-555555555555") : null
    check("H3 a listing confirmed absent is still not found", gone?.threw === "notFound", gone)
  }

  section("I · one public listing page: /listing/<key> redirects to /listings/<id>, which carries what the old page had")
  {
    const PG = await load("app/listings/[listingId]/page.tsx")
    const OLD = await load("app/listing/[slug]/page.tsx")
    const LL = await load("app/actions/listing-landing.ts", "?real")
    const uid = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
    const ACT = uid(1), DRAFT = uid(2), ARCH = uid(3), SIM = uid(4), SIMDRAFT = uid(5), FOREIGN = uid(6), SOON = uid(7), LP = uid(8), ALONE = uid(9)
    const listing = (id: string, more: Row = {}): Row => ({ id, brokerage_id: "b1", status: "active", deleted_at: null, address: "12 Marsh Hawk Lane", city: "Port Wren", state: "FL", zip: "32000", list_price: 389000, bedrooms: 3, bathrooms: 2, agent_id: null, mls_number: null, slug: null, go_live_date: null, ...more })
    const media = (listing_id: string, file: string, ok: boolean): Row => ({ id: file, listing_id, brokerage_id: "b1", media_type: "photo", file_url: `https://cdn.example.test/${file}`, is_approved: ok, approval_required: true, sort_order: ok ? 2 : 1 })
    const page = (id: string, listing_id: string | null, slug: string, headline: string): Row => ({ id, listing_id, slug, status: "published", brokerage_id: "b1", view_count: 0, content: { headline, body: "Walk to the dunes." } })
    const tables = {
      listings: [listing(ACT, { mls_number: "PW100", slug: "12-marsh-hawk-lane-11111111" }), listing(DRAFT, { status: "draft", slug: "draft-home", mls_number: "PW200", address: "9 Hidden Court" }),
        listing(ARCH, { slug: "archived-home", deleted_at: "2026-01-01", address: "3 Gone Way" }), listing(SIM, { address: "40 Sandpiper Court", mls_number: "PW400" }),
        listing(SIMDRAFT, { status: "draft", address: "77 Unlisted Loop" }), listing(FOREIGN, { brokerage_id: "b2", address: "5 Other Brokerage Road" }),
        listing(SOON, { status: "coming_soon", zip: "99999", address: "1 Secret Street" })],
      listing_media: [media(ACT, "approved.jpg", true), media(ACT, "unapproved.jpg", false), media(SIM, "sim-unapproved.jpg", false), media(SIM, "sim-approved.jpg", true)],
      listing_landing_pages: [page(LP, ACT, "harbor-launch", "Sunrise on the water"), page(uid(8).replace(/^8/, "a"), DRAFT, "draft-launch", "Not yet public"), page(ALONE, null, "open-invite", "Come see what is next")],
      brokerages: [{ id: "b1", name: "Larkhaven Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }],
      lead_capture_forms: [{ slug: "ask", name: "Ask us", magnet_type: "generic_form", brokerage_id: "b1", is_active: true }, { slug: "buy", name: "First-home guide", magnet_type: "buyer_guide", brokerage_id: "b1", is_active: true }],
    }
    const quietly = async (f: () => any): Promise<any> => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await f() } finally { console.error = e; console.warn = w } }
    const fresh = (refuse: string[] = []) => { G.__FE.db = fakeDb(tables, new Set(refuse)); G.__FE.sessions = []; G.__FE.views = [] }
    /** follow /listing/<key>: the redirect target, or the refusal word */
    const old = async (slug: string, query: Record<string, string> = {}, refuse: string[] = []) => quietly(async () => {
      fresh(refuse)
      try { const el = await OLD.default({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) }); return `RENDERED ${visible(render(el)).slice(0, 80)}` } catch (e) { return String((e as Error)?.message ?? e) }
    })
    const open = async (id: string, query: Record<string, string> = {}) => quietly(async () => {
      fresh()
      try {
        const props = { params: Promise.resolve({ listingId: id }), searchParams: Promise.resolve(query) }
        const el = await PG.default(props), html = render(el)
        return { html, text: visible(html), meta: await PG.generateMetadata(props), sessions: [...G.__FE.sessions], views: [...G.__FE.views], threw: "" }
      } catch (e) { return { html: "", text: "", meta: null as any, sessions: [] as any[], views: [] as any[], threw: String((e as Error)?.message ?? e) } }
    })
    for (const [kind, key] of [["MLS number", "PW100"], ["listing slug", "12-marsh-hawk-lane-11111111"], ["listing id", ACT]] as const) {
      const to = await old(key)
      check(`I1 POSITIVE (red at base) — /listing/<${kind}> permanently redirects to /listings/<id>`, to === `redirect:/listings/${ACT}`, to)
    }
    const utm = await old("harbor-launch", { utm_source: "seller-share", utm_campaign: "spring", qr_source: "yard sign" })
    check("I2 POSITIVE (red at base) — the landing-page slug redirects with utm_* and qr_source intact, plus the page to show",
      utm === `redirect:/listings/${ACT}?utm_source=seller-share&utm_campaign=spring&qr_source=yard+sign&lp=harbor-launch`, utm)
    const landed = await open(ACT, { utm_source: "seller-share", utm_campaign: "spring", qr_source: "yard sign", lp: "harbor-launch" })
    check("I3 POSITIVE (red at base) — the survivor prints that page's landing content and counts its view",
      landed.text.includes("Sunrise on the water") && landed.text.includes("Walk to the dunes.") && JSON.stringify(landed.views) === JSON.stringify([LP]), landed.threw || landed.text.slice(0, 200))
    check("I3 POSITIVE (red at base) — the same analytics writer receives the UTM and QR values",
      landed.sessions.length === 1 && landed.sessions[0].listingId === ACT && landed.sessions[0].utmSource === "seller-share" && landed.sessions[0].utmCampaign === "spring" && landed.sessions[0].qrSource === "yard sign", landed.sessions)
    check("I4 POSITIVE (red at base) — JSON-LD, canonical, OpenGraph image and Twitter card, on the APPROVED photo",
      /"@type":"RealEstateListing"/.test(landed.html.replace(/\s/g, "")) && /BreadcrumbList/.test(landed.html)
        && String(landed.meta?.alternates?.canonical).endsWith(`/listings/${ACT}`) && landed.meta?.openGraph?.images?.[0]?.url?.endsWith("/approved.jpg") && landed.meta?.twitter?.card === "summary_large_image",
      landed.meta)
    check("I5 NEGATIVE — an unapproved photo appears nowhere: not in the page, its tags or its JSON-LD",
      !!landed.html && !landed.html.includes("unapproved.jpg") && !JSON.stringify(landed.meta).includes("unapproved.jpg") && landed.html.includes("approved.jpg"))
    check("I5 NEGATIVE (red at base) — similar listings are public, same-brokerage homes only, with approved photos only",
      landed.text.includes("40 Sandpiper Court") && !landed.text.includes("77 Unlisted Loop") && !landed.text.includes("5 Other Brokerage Road") && !landed.html.includes("sim-unapproved") && landed.html.includes("sim-approved"), landed.text.match(/Similar.{0,200}/)?.[0])
    fresh()
    const sims = LL.getSimilarListings ? await quietly(() => LL.getSimilarListings(ACT)).catch(() => []) : []
    check("I5 POSITIVE CONTROL — the similar-homes reader does find the public neighbour (the finder sees a row)", sims.length === 1 && sims[0].id === SIM, sims)
    for (const key of ["draft-home", "PW200", DRAFT, "archived-home", "draft-launch", "no-such-home"]) {
      const to = await old(key)
      check(`I6 NEGATIVE — /listing/${key === DRAFT ? "<draft id>" : key} is not found (draft, archived or absent: no redirect, nothing printed)`, to === "notFound", to)
    }
    const direct = await open(DRAFT)
    check("I6 NEGATIVE — the draft's id page is not found either", direct.threw === "notFound", direct.threw || direct.text.slice(0, 100))
    const refusedOld = await old("PW100", {}, ["listings"])
    check("I7 NEGATIVE (red at base) — a REFUSED lookup is an error, never \"not found\"", /lookup refused/.test(refusedOld), refusedOld)
    const forged = await open(SIM, { lp: "harbor-launch" })
    check("I8 NEGATIVE — ?lp= naming ANOTHER listing's page shows nothing of it", !!forged.text && !forged.text.includes("Sunrise on the water") && forged.views.length === 0, forged.threw)
    const plain = await open(ACT)
    // Wave 159 round QZ (lane SE): the two forms are ONE contact card — "Request a showing" or "Ask a question", one form and
    // one consent block on the page at a time (was: a "Request More Information" section and a "Schedule a Showing" card, each
    // with the whole consent wall). Both requests are still offered; the page carries exactly one consent component.
    const consentBlocks = (plain.html.match(/data-consent-component=/g) ?? []).length
    // PIN MOVED (wave 159 round QZ, lane WJ): WAS the "Property Details" heading. That section now lists only facts the tiles do not
    // show and is absent when there are none (this fixture has none); the home's own content is held by its tiles.
    check("I9 CONTROL — the id page of a public listing keeps its own content (street, price, both requests: a showing and a question) with ONE consent block, and shows no landing block",
      ["12 Marsh Hawk Lane", "$389,000", "Request a showing", "Ask a question", "Bedrooms"].every((t) => plain.text.includes(t)) && consentBlocks === 1 && !/data-landing-content/.test(plain.html),
      plain.threw || { consentBlocks, text: plain.text.slice(0, 200) })
    const soon = await open(SOON)
    check("I10 a Coming Soon listing gets none of the merged extras (no payment card, no similar homes), and its JSON-LD names no withheld street",
      !!soon.text && !/Similar Listings Nearby/.test(soon.text) && !/monthly payment/i.test(soon.text) && !soon.html.includes("1 Secret Street") && !JSON.stringify(soon.meta).includes("1 Secret Street"), soon.threw || soon.text.match(/.{0,40}Secret.{0,40}/)?.[0])
    const aloneTo = await old("open-invite")
    const alone = await open(ALONE)
    check("I11 (red at base) — a published page with no listing redirects to its own id on the survivor and renders there",
      aloneTo === `redirect:/listings/${ALONE}` && alone.text.includes("Come see what is next"), { aloneTo, threw: alone.threw })

    const abs = "12 Marsh Hawk Lane, Port Wren, FL 32000 — $389,000 · Larkhaven Realty"
    check("I16 (red at base) — the tab, OpenGraph and Twitter titles are \"<page words> · <tenant>\", absolute",
      landed.meta?.title?.absolute === abs && landed.meta?.openGraph?.title === abs && landed.meta?.twitter?.title === abs && landed.meta?.openGraph?.siteName === "Larkhaven Realty", landed.meta?.title)
    fresh()
    const hidden = PG.generateMetadata ? await quietly(async () => PG.generateMetadata({ params: Promise.resolve({ listingId: DRAFT }) })) : null
    check("I16 NEGATIVE (red at base) — a draft names no tenant and no street, and sets its own description", hidden?.title?.absolute === "Listing Not Found" && !!hidden.description && !/Larkhaven|Hidden Court/.test(JSON.stringify(hidden)), hidden)
    check("I16 CONTROL — the public listing's tags do carry the tenant (the finder sees the name)", /Larkhaven/.test(JSON.stringify(landed.meta)))
    check("I16 — no request header is read for it", !/next\/headers/.test(code("app/listings/[listingId]/page.tsx")))

    const landingSrc = code("app/actions/listing-landing.ts")
    const sessionReadOfListings = (t: string) => /export async function getListingBySlug/.test(t)
    check("I12 NEGATIVE (red at base) — the session-client public reader is gone", !!landingSrc && !sessionReadOfListings(landingSrc))
    check("I12 POSITIVE CONTROL — the finder sees it", sessionReadOfListings("export async function getListingBySlug(slug: string) {}"))
    const door = landingSrc.slice(landingSrc.indexOf("export async function submitShowingRequest"))
    check("I13 (red at base) — the public showing request is gated, runs on the service client and names its brokerage (NOT NULL live)",
      /landingDoor\("listing-showing-request"/.test(door) && !/await createClient\(\)/.test(door) && /brokerage_id: listing\.brokerage_id,\s*contact_id: contactId/.test(door))
    const links = ["app/sitemap.ts", "app/site/[slug]/page.tsx", "app/team/[slug]/page.tsx", "app/llms.txt/route.ts"]
    const oldLink = /`(\$\{base\})?\/listing\/\$\{|href=\{o\.slug \? `\/listing\//
    check("I14 NEGATIVE (red at base) — sitemap, tenant and team sites and llms.txt link to /listings/<id> directly", links.every((f) => code(f).includes("/listings/${") && !oldLink.test(code(f))), links.filter((f) => oldLink.test(code(f))))
    check("I14 POSITIVE CONTROL — the finder sees an old link", oldLink.test("url: `${base}/listing/${l.id}`"))
    const LLMS = await load("app/llms.txt/route.ts")
    fresh()
    const txt = LLMS.GET ? await quietly(async () => (await LLMS.GET()).text()) : ""
    check("I15 (red at base) — llms.txt calls a contact form a contact form, and a guide a guide",
      /Ask us\]\([^)]*\): Contact form from/.test(txt) && /First-home guide\]\([^)]*\): Free home-buying guide/.test(txt) && !/Free generic form/.test(txt), txt.match(/.*(Ask us|First-home).*/g))
  }

  section("J · the payment card: a visitor's request never reaches a paid provider")
  {
    const CALC = await load("app/actions/calculators.ts", "?real")
    const L1 = "11111111-2222-4333-8444-555555555555"
    const tables = () => ({ listings: [{ id: L1, brokerage_id: "b1", status: "active", deleted_at: null, address: "12 Marsh Hawk Lane", city: "Port Wren", state: "FL", zip: "32000", list_price: 389000, hoa_dues: 210 }], saved_properties: [] as Row[] })
    const loan = { downPaymentPct: 20, ratePct: 6, termYears: 30, annualInsurance: 1800 }
    const ask = async (seat: any, stored: any = null, more: Record<string, unknown> = {}) => {
      G.__FE.db = fakeDb(tables()); G.__FE.paid = []; G.__FE.stored = stored; G.__FE.seat = seat
      const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
      try { const r: any = await CALC.calculatePropertyPayment({ listingSlug: L1, loan: { ...loan, ...more } }); return { r, paid: [...G.__FE.paid], writes: G.__FE.db.writes.map((x: any) => x.table) } }
      catch (x) { return { r: { threw: String((x as Error)?.message ?? x) } as any, paid: [...G.__FE.paid], writes: [] as string[] } }
      finally { console.error = e; console.warn = w }
    }
    const nobody = { isAuthenticated: false, userId: "", brokerageId: null, userType: "" }
    const staff = { isAuthenticated: true, userId: "u1", brokerageId: "b1", userType: "agent" }
    const anon = await ask(nobody, null, { propertyTaxRatePct: 1 })
    check("J1 NEGATIVE (red at base) — an anonymous payment request makes ZERO provider calls and writes no cost or usage row", !!anon.r?.success && anon.paid.length === 0 && anon.writes.length === 0, anon)
    const outsider = await ask({ ...staff, brokerageId: "b2" }, null, { propertyTaxRatePct: 1 })
    const portal = await ask({ ...staff, userType: "client" }, null, { propertyTaxRatePct: 1 })
    check("J1 NEGATIVE (red at base) — nor does another brokerage's seat, or a signed-in client of this one", outsider.paid.length === 0 && portal.paid.length === 0 && !!portal.r?.success, { outsider: outsider.paid, portal: portal.paid })
    check("J2 POSITIVE — stored facts render the figures: the listing's price and HOA, the visitor's entered loan and tax rate, each labelled",
      anon.r?.price === 389000 && anon.r?.outcome?.ok === true && anon.r.outcome.lines.some((l: any) => Math.round(l.amount) === 210) && anon.r.outcome.assumptions.some((a: any) => a.basis === "property_record") && anon.r.outcome.assumptions.some((a: any) => a.basis === "you_entered"), anon.r?.outcome?.assumptions)
    const billed = await ask(nobody, { annualPropertyTax: 4321, taxYear: 2025, hoaMonthly: null, assessedValue: 300000 })
    check("J2 POSITIVE (red at base) — a STORED county record supplies the tax bill, still with no provider call", billed.r?.outcome?.ok === true && billed.r.facts?.annualPropertyTax === 4321 && billed.paid.length === 0, billed.r)
    const bare = await ask(nobody)
    check("J2 — with no tax bill on file the card asks for a rate (no invented figure), and calls nobody", bare.r?.outcome?.ok === false && bare.r.facts?.annualPropertyTax == null && bare.paid.length === 0, bare.r?.outcome)
    check("J2 — and the card says so", /No property-tax bill is on file/.test(raw("app/components/listing-landing/PropertyPaymentCard.tsx")))
    const worker = await ask(staff, null, { propertyTaxRatePct: 1 })
    check("J3 CONTROL — the tenant's own staff still reach the paid rungs as before (the counter sees a provider call)", worker.paid.includes("rentcast"), worker)
    fresh: {
      const RC = await load("lib/property/rentcast.ts")
      let calls = 0; const f = globalThis.fetch; (globalThis as any).fetch = async () => { calls++; throw new Error("no network") }
      G.__FE.db = fakeDb({ cma_comp_supplement_cache: [{ address_key: "rentcast:/properties|9 stored way port wren fl", fetched_on: "9999-12-31", payload: { propertyTaxes: { "2025": { year: 2025, total: 3000 } } } }] })
      const hit = RC.peekRentcastPropertyRecord ? await RC.peekRentcastPropertyRecord("9 Stored Way, Port Wren, FL") : null
      const miss = RC.peekRentcastPropertyRecord ? await RC.peekRentcastPropertyRecord("1 Never Seen Road") : undefined
      globalThis.fetch = f
      check("J4 (red at base) — the stored-record reader returns a stored bill, returns null on a miss, and never touches the network or writes", hit?.annualPropertyTax === 3000 && miss === null && calls === 0 && G.__FE.db.writes.length === 0, { hit, miss, calls })
    }
  }

  section("K · the public showing request goes through the ONE consented intake")
  {
    const LL = await load("app/actions/listing-landing.ts", "?real")
    const CC = await load("lib/kernel/compliance/consent-component.ts")
    const L1 = "11111111-2222-4333-8444-555555555555", HIDDEN = "99999999-2222-4333-8444-555555555555"
    const sent = { c15: true, version: CC.CONSENT_COMPONENT_VERSION, door: "showing_request", rendered_brand: "Larkhaven Realty", service_delivery: true, marketing: {}, offered: {}, ticks: [] }
    const send = async (more: Record<string, unknown> = {}) => {
      G.__FE.db = fakeDb({ listings: [{ id: L1, brokerage_id: "b1", status: "active", deleted_at: null, agent_id: null }, { id: HIDDEN, brokerage_id: "b1", status: "draft", deleted_at: null, agent_id: null }] })
      G.__FE.intake = []; G.__FE.events = []
      const e = console.error; console.error = () => {}
      try {
        const r: any = await LL.submitShowingRequest({ listingId: L1, firstName: "Mia", lastName: "Hollis", email: "mia@example.test", phone: "8505550100", preferredDateTime: "2027-01-05T10:00", consent: sent, ...more })
        return { r, intake: [...G.__FE.intake], events: [...G.__FE.events], rows: G.__FE.db.writes.filter((w: any) => w.table === "showing_requests").map((w: any) => w.row) }
      } catch (x) { return { r: { threw: String((x as Error)?.message ?? x) } as any, intake: [] as any[], events: [] as any[], rows: [] as Row[] } } finally { console.error = e }
    }
    const good = await send({ brokerageId: "b-forged", brokerage_id: "b-forged" })
    check("K1 POSITIVE — the request is recorded, linked to the contact the intake made, in the listing's brokerage",
      good.r?.success === true && good.intake.length === 1 && good.intake[0].brokerageId === "b1" && good.rows.length === 1 && good.rows[0].brokerage_id === "b1" && good.rows[0].contact_id === "contact-1" && good.events[0]?.brokerageId === "b1", good)
    check("K2 NEGATIVE — a body-supplied brokerage is ignored", !JSON.stringify([good.intake, good.rows, good.events]).includes("b-forged") && good.intake.length === 1)
    const scopes = (good.intake[0]?.consents ?? []).filter((c: any) => c.given)
    check("K3 — permission is inquiry-scoped only: no marketing grant from a direct request", scopes.length > 0 && scopes.every((c: any) => c.slot === "service_delivery" && c.purposes.every((p: string) => p === "requested_information" || p === "property_inquiry")), scopes)
    const none = await send({ consent: undefined, tcpaConsent: true })
    check("K3 NEGATIVE (red at base) — no component submission, no capture: the old blanket-consent fallback is gone", none.r?.success === false && none.intake.length === 0 && none.rows.length === 0, none.r)
    const hidden = await send({ listingId: HIDDEN })
    check("K4 NEGATIVE — a listing that is not public is refused: nothing captured, nothing written", hidden.r?.success === false && hidden.intake.length === 0 && hidden.rows.length === 0, hidden.r)
    let last: any = null, accepted = 0
    for (let i = 0; i < 25; i++) { last = await send(); if (last.r?.success) accepted++ }
    check("K5 NEGATIVE (red at base) — over the public forms' rate cap (20 per 10 minutes per connection) the request is refused and nothing is captured",
      accepted < 20 && accepted > 0 && last.r?.success === false && last.intake.length === 0 && last.rows.length === 0, { accepted, last: last.r })
  }

  section("L · the public home-value doors: capped, the published page's tenant, one paid valuation per home per 30 days")
  {
    const HV = await load("app/actions/home-value.ts", "?real")
    const LEAD = await load("app/actions/home-value-lead.ts", "?real")
    const EV = await load("app/actions/property-evaluation.ts", "?real")
    const CALC = await load("app/actions/calculators.ts", "?real&sc3e")
    const agents = () => [{ id: "a1", public_slug: "sam", brokerage_id: "b1", user_id: "u1", is_active: true }]
    const world = (more: Record<string, Row[]> = {}) => ({ agents: agents(), brokerages: [{ id: "b1", slug: "larkhaven", status: "active", state: "FL", deleted_at: null }], home_value_page_configs: [] as Row[], ...more })
    let ips = 0
    const drive = async <T,>(tables: Record<string, Row[]>, run: () => Promise<T>, opts: { ip?: string; refuse?: string[] } = {}) => {
      G.__FE.db = fakeDb(tables, new Set(opts.refuse)); G.__FE.ip = opts.ip ?? `10.0.0.${++ips}`
      G.__FE.intake = []; G.__FE.events = []; G.__FE.paid = []; G.__FE.seat = { isAuthenticated: false }
      const { error: e, warn: w } = console; console.error = () => {}; console.warn = () => {}
      let r: any
      try { r = await run() } catch (x) { r = { threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w }
      const rows = (t: string) => G.__FE.db.writes.filter((x: any) => x.table === t).map((x: any) => x.row)
      return { r, paid: [...G.__FE.paid] as string[], intake: [...G.__FE.intake] as any[], writes: G.__FE.db.writes.length as number, requests: rows("valuation_requests"), estimates: rows("home_value_estimates") }
    }
    const ask = (more: Record<string, unknown> = {}) => () => HV.submitHomeValueRequest({ propertyAddress: "9 Stored Way", city: "Port Wren", state: "FL", zipCode: "32500", bedrooms: 3, bathrooms: 2, squareFeet: 1800, yearBuilt: 1999, condition: "good", firstName: "Mia", lastName: "Hollis", email: "mia@example.test", phone: "8505550100", agentSlug: "sam", tcpaConsent: true, ...more })
    const nothing = (x: { r: any; paid: string[]; intake: any[]; writes: number }) => x.r?.success === false && x.paid.length === 0 && x.intake.length === 0 && x.writes === 0

    const store = world()
    const first = await drive(store, ask())
    check("L1 POSITIVE — a first request: one consented intake, ONE paid valuation, request and estimate in the page owner's tenant",
      first.r?.success === true && first.intake.length === 1 && first.intake[0].brokerageId === "b1" && first.intake[0].ownerAgentId === "a1" && JSON.stringify(first.paid) === '["cma:b1"]' && first.requests[0]?.brokerage_id === "b1" && first.estimates[0]?.estimated_value_mid === 400000, first)
    const again = await drive(store, ask({ propertyAddress: "9 stored way.", firstName: "Noa", email: "noa@example.test" }))
    check("L2 NEGATIVE (red at base) — the same home again inside 30 days: ZERO provider calls, the figures are linked to the new request with the ORIGINAL expiry",
      again.r?.success === true && again.paid.length === 0 && again.estimates.length === 1 && again.estimates[0].estimated_value_mid === 400000 && again.estimates[0].expires_at === first.estimates[0]?.expires_at && again.estimates[0].valuation_request_id !== first.estimates[0]?.valuation_request_id, again)
    check("L2 POSITIVE — and the new person is still recorded: their own consented intake and request", again.intake.length === 1 && again.intake[0].email === "noa@example.test" && again.requests.length === 1, again)
    const row = (more: Row): Row => ({ id: "e0", brokerage_id: "b1", property_address: "9 Stored Way", estimated_value_low: 1, estimated_value_mid: 2, estimated_value_high: 3, methodology: "ai_cma", expires_at: "9999-01-01", valuation_requests: { city: "Port Wren", state: "FL", zip_code: "32500" }, ...more })
    const misses: Array<[string, Row]> = [["expired", row({ expires_at: "2000-01-01" })], ["another tenant's", row({ brokerage_id: "b2" })], ["another unit", row({ property_address: "9 Stored Way Apt 2" })], ["another ZIP", row({ valuation_requests: { zip_code: "99999" } })]]
    const missed: string[] = []
    for (const [name, r] of misses) if ((await drive(world({ home_value_estimates: [r] }), ask())).paid.length !== 1) missed.push(name)
    check("L2 CONTROL — an expired row, another tenant's, another unit and another ZIP are NOT reused (the lookup can miss)", missed.length === 0, missed)
    const hit = await drive(world({ home_value_estimates: [row({})] }), ask())
    check("L2 CONTROL — a matching unexpired row IS reused (the seeded-row shape the misses vary)", hit.paid.length === 0 && hit.estimates[0]?.estimated_value_mid === 2, hit)
    const blind = await drive(world(), ask(), { refuse: ["home_value_estimates"] })
    check("L2 NEGATIVE (red at base) — a refused reuse lookup spends nothing (fail closed)", blind.r?.success === false && blind.paid.length === 0, blind.r)
    // Integration review (2026-12-24, P2): the fallback figure is the submitter's square feet times a flat rate, not a valuation.
    const guess = await drive(world({ home_value_estimates: [row({ methodology: "sqft_regional_average" })] }), ask())
    check("L2 NEGATIVE — a fallback guess is NOT reused as a valuation: the next request pays for a real one", guess.r?.success === true && guess.paid.length === 1 && guess.estimates[0]?.estimated_value_mid !== 2, guess)

    const forged = await drive(world(), ask({ brokerageId: "b-forged" }))
    check("L3 NEGATIVE — a body brokerage beside the slug changes nothing", forged.r?.success === true && !JSON.stringify([forged.intake, forged.requests, forged.estimates, forged.paid]).includes("b-forged"), forged)
    const bodyOnly = await drive(world(), ask({ agentSlug: undefined, brokerageId: "b1" }))
    check("L3 NEGATIVE (red at base) — a body brokerage with no agent page names no tenant: refused, no write, no provider call", nothing(bodyOnly), bodyOnly)
    // Integration review (2026-12-24, P1): the page builder published `?agent=<user id>` until this wave, and those links are
    // embedded on agents' sites. The user id names the same agent row and passes the same opt-in; a body tenant still names nothing.
    const UID = "0a0a0a0a-1b1b-4c2c-8d3d-4e4e4e4e4e4e"
    const legacy = await drive(world({ agents: [{ ...agents()[0], user_id: UID }] }), ask({ agentSlug: UID, brokerageId: "b-forged" }))
    check("L3 POSITIVE — a builder link carrying the agent's user id still reaches that agent's page, billed to their tenant", legacy.r?.success === true && JSON.stringify(legacy.paid) === '["cma:b1"]' && !JSON.stringify([legacy.intake, legacy.requests]).includes("b-forged"), legacy)
    const stranger = await drive(world({ agents: [{ ...agents()[0], user_id: UID }] }), ask({ agentSlug: "0a0a0a0a-1b1b-4c2c-8d3d-ffffffffffff", brokerageId: "b1" }))
    check("L3 NEGATIVE — a uuid that is no agent's user id opens nothing", nothing(stranger), stranger)
    const builder = code("app/dashboard/tools/home-value/page.tsx")
    check("L3 — the page builder publishes the agent's public slug when they have one (else their user id)", /select\("id, brokerage_id, user_id, public_slug"\)[\s\S]*const agentSlug = agentRow\.public_slug \|\| agentRow\.user_id/.test(builder))

    const unknown = await drive(world(), ask({ agentSlug: "nobody", brokerageId: "b1" }))
    const archived = await drive(world({ brokerages: [{ id: "b1", slug: "larkhaven", status: "archived", deleted_at: null }] }), ask())
    const unpublished = await drive(world({ brokerages: [{ id: "b1", slug: null, status: "active", deleted_at: null }], home_value_page_configs: [{ agent_id: "a1", is_active: false }] }), ask())
    const inactive = await drive(world({ agents: [{ ...agents()[0], is_active: false }] }), ask())
    check("L4 NEGATIVE (red at base) — no opt-in (unknown slug, archived tenant, page off and no site, deactivated agent): refused, no write, no provider call",
      [unknown, archived, unpublished, inactive].every(nothing), { unknown: unknown.r, archived: archived.r, unpublished: unpublished.r, inactive: inactive.r })
    const pageOnly = await drive(world({ brokerages: [{ id: "b1", slug: null, status: "active", deleted_at: null }], home_value_page_configs: [{ agent_id: "a1", is_active: true }] }), ask())
    check("L4 POSITIVE CONTROL — an active page config alone opts the tenant in", pageOnly.r?.success === true && pageOnly.paid.length === 1, pageOnly.r)
    // Integration (2026-12-24): is_active had a reader and no writer (test:opposite-missing 1b) — the builder now writes it
    // ("Page is live"), and an agent's pause wins over the tenant's published site; an unreadable config refuses.
    const paused = await drive(world({ home_value_page_configs: [{ agent_id: "a1", is_active: false }] }), ask())
    const pausedBlind = await drive(world({ home_value_page_configs: [{ agent_id: "a1", is_active: true }] }), ask(), { refuse: ["home_value_page_configs"] })
    check("L4 NEGATIVE — a page the agent paused is refused even though the tenant has a published site; so is an unreadable config", nothing(paused) && nothing(pausedBlind), { paused: paused.r, blind: pausedBlind.r })
    check("L4 — the builder writes the switch: savePageConfig stores is_active and getPageConfig reads it back", /is_active: config\.isActive !== false/.test(code("app/actions/home-value.ts")) && /isActive: data\.is_active !== false/.test(code("app/actions/home-value.ts")) && /set\("isActive", v\)/.test(code("app/dashboard/tools/home-value/HomeValuePageBuilderClient.tsx")))

    const burst = async (run: (i: number) => () => Promise<any>, ip: string) => { let ok = 0, last: any = null; for (let i = 0; i < 11; i++) { last = await drive(world(), run(i), { ip }); if (last.r && !last.r.threw && last.r.success !== false) ok++ } return { ok, last } }
    const flood = await burst(() => ask(), "203.0.113.1")
    check("L5 NEGATIVE (red at base) — the 11th request from one connection in 10 minutes is refused: nothing written or spent (10 were served)", flood.ok === 10 && nothing(flood.last), { ok: flood.ok, last: flood.last?.r })
    const lead = () => () => LEAD.captureHomeValueLead({ agentId: "a1", brokerageId: "b1", agentUserId: "u1", fullName: "Mia Hollis", email: "mia@example.test", consentToContact: true, property: { address: "9 Stored Way", city: "Port Wren", state: "FL", estimatedValue: null } })
    const leadFlood = await burst(lead, "203.0.113.2")
    check("L5 NEGATIVE (red at base) — the branded page's lead capture has the same cap", leadFlood.ok === 10 && leadFlood.last.intake.length === 0 && leadFlood.last.writes === 0, { ok: leadFlood.ok, last: leadFlood.last?.r })
    // Integration (2026-12-24, PR review): the lead form posts the open page's agents row, and matching that row was its whole
    // check — a paused page still took leads while the estimate door refused. It now asks the page's opt-in by agent id.
    const leadOk = await drive(world(), lead())
    check("L4 POSITIVE — the lead form of a page that is out records the homeowner in the page owner's tenant", leadOk.r?.success === true && leadOk.intake.length === 1 && leadOk.intake[0].brokerageId === "b1", leadOk.r)
    const leadPaused = await drive(world({ home_value_page_configs: [{ agent_id: "a1", is_active: false }] }), lead())
    const leadInactive = await drive(world({ agents: [{ ...agents()[0], is_active: false }] }), lead())
    const leadArchived = await drive(world({ brokerages: [{ id: "b1", slug: "larkhaven", status: "archived", deleted_at: null }] }), lead())
    const leadBlind = await drive(world({ home_value_page_configs: [{ agent_id: "a1", is_active: true }] }), lead(), { refuse: ["home_value_page_configs"] })
    check("L4 NEGATIVE (red at base) — the lead form of a PAUSED page, a deactivated agent, an archived tenant or an unreadable config records nothing",
      [leadPaused, leadInactive, leadArchived, leadBlind].every(nothing), { paused: leadPaused.r, inactive: leadInactive.r, archived: leadArchived.r, blind: leadBlind.r })
    const leadForged = await drive(world(), () => LEAD.captureHomeValueLead({ agentId: "a1", brokerageId: "b2", agentUserId: "u1", fullName: "Mia Hollis", email: "mia@example.test", consentToContact: true, property: { address: "9 Stored Way", city: "Port Wren", state: "FL", estimatedValue: null } }))
    check("L4 NEGATIVE — the page's agent filed under another brokerage id records nothing", nothing(leadForged), leadForged.r)

    const evaluate = (more: Record<string, unknown>) => () => EV.evaluatePropertyAction({ address: "9 Stored Way", city: "Port Wren", state: "FL", ...more })
    const shown = await drive(world(), evaluate({ agentSlug: "sam" }))
    const byId = await drive(world(), evaluate({ agentId: "a1" }))
    check("L6 POSITIVE — the branded page's evaluation runs, billed to the slug's tenant", JSON.stringify(shown.paid) === '["evaluation:b1"]', shown)
    check("L6 NEGATIVE (red at base) — an agents.id from the browser opens nothing: no model or rent call", !!byId.r?.threw && byId.paid.length === 0, byId)
    let evals = 0, lastEval: any = null
    for (let i = 0; i < 11; i++) { lastEval = await drive(world(), evaluate({ agentSlug: "sam" }), { ip: "203.0.113.3" }); evals += lastEval.paid.length }
    check("L6 NEGATIVE (red at base) — and it is capped: 10 evaluations per connection per 10 minutes", evals === 10 && !!lastEval.r?.threw, { evals, last: lastEval.r })

    const calc = (w: Record<string, Row[]>, seat: unknown) => drive(w, async () => { G.__FE.seat = seat; return CALC.calculateHomeValue("9 Stored Way", { agentSlug: "sam", state: "FL" }) })
    const dead = await calc(world({ brokerages: [{ id: "b1", slug: null, status: "active", deleted_at: null }] }), { isAuthenticated: false })
    check("L7 NEGATIVE (red at base) — the calculator's anonymous lane takes the same opt-in: nothing published, no comp pull", dead.r?.success === false && dead.paid.length === 0, dead)
    const desk = await calc(world({ brokerages: [] }), { isAuthenticated: true, brokerageId: "b9", userId: "u9", teamId: null, userType: "agent" })
    check("L7 CONTROL — the staff valuation path is unchanged: the session's tenant, no public page needed", JSON.stringify(desk.paid) === '["cma:b9"]', desk)
    G.__FE.ip = undefined
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_FE_PASS" : "WAVE159_FE_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (360/390/1440), the nav's measured scroll cue and the")
  console.log("  launcher overlap are judged by their classes, not by pixels; the seller home (an async server page with ~20 reads) is read")
  console.log("  as stripped source for its ORDER and gating, its parts are rendered; the insights action is driven on a fake database")
  console.log("  (filters applied: eq / gt / gte / lte / in / ilike), not the live one; the canary render scan covers the components this lane changed.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_FE_FAIL`); process.exit(1) })
