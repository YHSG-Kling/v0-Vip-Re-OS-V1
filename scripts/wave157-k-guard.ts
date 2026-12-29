#!/usr/bin/env tsx
/**
 * scripts/wave157-k-guard.ts — wave 157, lane 157K. ECONOMIC INGENUITY: THE EXISTING PROVIDERS AND TOPIC SYSTEMS DO MORE.
 *
 * Owned acceptance tests: W157-26 (topic pool winner → helpful fresh ORIGINAL content; never a copied caption, a stale event or false
 * engagement proof) and W157-27 (provider economics check cache, budget, right, freshness and tenant; never a duplicate paid call or a
 * dormant provider in a fallback). Every section DRIVES product entrypoints on scripts/in-memory-supabase.ts with COUNTED seams
 * (node:module registerHooks). No provider, model, database or send is reached. Everything here is SIMULATED.
 *
 * §A  W157-27 THE ONE CHOOSER'S ORDER — decidePrePull (lib/ai-isa/property-lookup-rail.ts) asks PRE_PULL_CHECK_ORDER: cached answer,
 *     same-tenant subject, prior purchase, source currentness, jurisdiction, account owner, quota, contracted right, marginal value.
 *     Each check failing alone stops the purchase and is named; two failing checks report the EARLIER one; all passing buys the
 *     cheapest licensed provider (positive control).
 * §B  W157-27 ONE CHARGED REQUEST PER SUBJECT — concurrent Versium appends for one person collapse to one call and one booking inside
 *     one instance, AND across two SEPARATE module instances sharing one in-memory database (the real runPaidEgress + action ledger,
 *     unique idempotency key: the second instance finds the first one's in-flight claim, later asks find its receipt). Positive
 *     control: another person → another call. Canary: a cached sold comp costs 0 additional queries (requestPropertyComparables).
 * §C  W157-27 / D04 (as ruled: "keep proven unique capabilities, no dormant failover") — decidePlatformProviderUse classifies every
 *     billed purpose from the route table: UNIQUE purposes (list pulls, the property-dataset step, DNC, the person profile, email
 *     validation) keep making their one call while the owner's license confirmation is pending; REDUNDANT purposes (skip traces,
 *     valuation, property facts) never reach the dormant provider and the person reads a plain sentence; survivorDoors "closed"
 *     (flipped IN THE TEST ONLY) refuses the unique ones; a tenant's OWN key still makes its call; exactly one file releases the
 *     BatchData key and one uses the PeopleData key; the census of the transport's importers is printed (real calls vs types).
 * §D  W157-26 / D05 A MEASURED OWN WINNER → an ORIGINAL refresh — produceOwnContentWinnerTopics builds the input from delivered
 *     (provider-acknowledged) posts, the latest engagement capture and the tenant's own baseline; a draft, an unacknowledged post or
 *     another tenant's post is never a winner; no evidence = "unknown"; the starter starts the filed topic as own_winner.
 * §E  W157-26 TOPIC CANARIES — a 75-day-old community post is refused as stale where its window is 60 days; a competitor agent-joining
 *     post is excluded; a caption is stripped; an event cancellation returns the scheduled derived post to draft; every route links to
 *     an existing page.
 * §F  W157-26 / outcomes — the topic ROI reader reports cost per DELIVERED asset as UNKNOWN before delivery evidence exists, then a
 *     number once one post carries a provider acknowledgement; charged calls are attributed per source.
 * §G  The decision table docs/operations/WAVE157-OPPORTUNITY-DECISIONS.md: at most five rows, each naming code that exists.
 *
 * RED AT BASE: W157K_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=4096 npx tsx --conditions=react-server scripts/wave157-k-guard.ts
 *
 * BLIND SPOTS (published): the cross-process claim covers the Versium contact append; RentCast's join is in-process (its 30-day payload
 * cache is shared once a read COMPLETES; two instances reading the same address at the same instant can each buy once); the deterministic
 * key's window boundary (a subject asked across a window edge is two windows); the 11 real-call importers of the BatchData transport are
 * decided at the key (one release point, census-proven), not each driven here; the winner and its baseline both read
 * social_media_analytics, whose rows the view includes even when a metric was zero-filled (the post side refuses those, the baseline
 * side cannot tell); situational reels, plan items and direct mail have no delivery evidence and are listed as not measured.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W157K_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2), USER1 = u("a", 1), USER2 = u("a", 2), AG1 = u("e", 1)
const NOW = new Date() // run-derived; every date below is relative to it
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()

// ═══ seams ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__K = {
  B1, 
  mem: memSupabase({}) as MemClient, gateway: [] as any[], pdl: [] as any[], usage: [] as any[], flip: null as null | Record<string, { state: string }>,
}
process.env.RENTCAST_API_KEY = "fixture-not-a-key"
process.env.PEOPLEDATA_API_KEY = "fixture-not-a-key"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__K.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__K.mem }",
  // The PeopleData SDK adapter and the connector gateway — COUNTED; no provider is reached.
  "lib/providers/peopledata/client.ts": "export async function enrichPerson(key, p){ globalThis.__K.pdl.push(p); return { ok: true, data: { status: 200, likelihood: 9, data: { id: 'pdl-1', full_name: 'ana owner', first_name: 'ana', last_name: 'owner', emails: [{ address: 'ana@example.com' }], phone_numbers: [], job_company_name: 'Acme Fixtures', job_title: 'engineer' } } } }",
  "lib/agentic-os/connector-gateway.ts": "export async function callConnector(req){ globalThis.__K.gateway.push(req); await new Promise((r) => setTimeout(r, 5)); if (req.connector === 'peopledata') return { ok: true, status: 200, data: { status: 'valid' }, error: null }; if (req.connector === 'rentcast' && String(req.path) === '/properties') return { ok: true, status: 200, data: [{ formattedAddress: String(req.query?.address ?? ''), city: 'Austin', state: 'TX', zipCode: '78701', bedrooms: 3, bathrooms: 2, squareFootage: 1800, yearBuilt: 1990, propertyType: 'Single Family', lastSaleDate: '2015-06-01T00:00:00.000Z', lastSalePrice: 310000, ownerOccupied: true, owner: { names: ['Fixture Owner'], mailingAddress: { formattedAddress: '1 Mail St, Austin, TX 78701' } } }], error: null }; return { ok: true, status: 200, data: { price: 400000, priceRangeLow: 380000, priceRangeHigh: 420000, comparables: [{ formattedAddress: '1 Comp St', price: 395000, squareFootage: 1800, bedrooms: 3, bathrooms: 2, removedDate: '2026-10-01', distance: 0.3, correlation: 0.95 }] }, error: null } }; export async function loadProviderHealth(){ return { state: 'healthy', routeAround: false, reason: 'fixture' } }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(e){ globalThis.__K.usage.push(e); return { success: true } }",
  "lib/vendor-governance/meter-vendor.ts": "export async function meterVendorSpend(m){ globalThis.__K.usage.push(m); return true }",
  // §H: the lead-intelligence door's territory read (one active Austin territory for B1) — the door's own gates run unchanged.
  "lib/lead-pipeline/scrape-territories.ts": "export async function resolveActiveScrapeTerritories(){ return { noOp: false, reason: 'fixture', activeBrokerageIds: [globalThis.__K.B1], territories: [{ id: 't-austin', brokerage_id: globalThis.__K.B1, city: 'Austin', state: 'TX', zip_codes: ['78701'], is_active: true }] } }",
}
// The chooser itself is REAL; the test may flip a provider's activation (and only in the test) to prove the parity of a held door.
// The flip changes ONE provider's declaration (activation, or survivorDoors "closed") for both the chooser and the one rule the key
// resolvers ask. "?inst=N" loads a SEPARATE instance of the real rail (its own in-process join) — the two-instance proof in §B.
const RAIL_OVERRIDE = (target: string) => `import * as __r from ${JSON.stringify(target)}; export function decidePrePull(n){ const f = globalThis.__K.flip; return __r.decidePrePull(f ? { ...n, activation: { ...(n.activation ?? __r.PROVIDER_ACTIVATION), ...f } } : n) }; export const decidePlatformProviderUse = typeof __r.decidePlatformProviderUse === "function" ? (p, c, a) => { const f = globalThis.__K.flip; return __r.decidePlatformProviderUse(p, c, f ? { ...(a ?? __r.PROVIDER_ACTIVATION), ...f } : a) } : undefined`
OVERRIDE["lib/ai-isa/property-lookup-rail.ts"] = RAIL_OVERRIDE(realUrl("lib/ai-isa/property-lookup-rail.ts"))
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    const q = String(r.url ?? "").includes("?") ? `?${String(r.url).split("?")[1]}` : ""
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov) + q)}; ${ov === "lib/ai-isa/property-lookup-rail.ts" ? RAIL_OVERRIDE(realUrl(ov) + q) : OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
const safe = async <T>(f: () => Promise<T>): Promise<T | { threw: string }> => { try { return await f() } catch (e) { return { threw: e instanceof Error ? e.message : String(e) } } }

// ═══ §A ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A W157-27 — the one chooser asks nine questions in order, and names the first that stops a purchase")
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  const ORDER = ["cached_answer", "same_tenant_subject", "prior_purchase", "source_currentness", "jurisdiction", "account_owner", "quota", "contracted_right", "marginal_value"]
  check("W157-27 PRE_PULL_CHECK_ORDER is exported in the ratified order (cache → tenant → prior purchase → currentness → jurisdiction → account → quota → right → value)", JSON.stringify(rail.PRE_PULL_CHECK_ORDER) === JSON.stringify(ORDER), rail.PRE_PULL_CHECK_ORDER)
  const base = { capability: "owner_contact", materialFields: ["email"], providers: ["versium"] }
  const ok = { requestTenantId: B1, subjectTenantId: B1, priorPurchase: null, currentness: { requiredWithinDays: 180, providerLagDays: 30 }, jurisdiction: { state: "TX" }, quota: { remaining: 10 }, budgetAllowed: true, contractedRight: true, marginalValueUsd: 5 }
  const d = (over: Record<string, unknown>) => rail.decidePrePull({ ...base, ...ok, ...over })
  const all = d({})
  check("W157-27 POSITIVE CONTROL: every check passing buys the cheapest licensed provider and the receipt shows nine passes", all.stage === "buy" && all.buy[0]?.provider === "versium" && all.failedCheck === null && Array.isArray(all.checks) && all.checks.every((c: any) => c.verdict === "pass"), all)
  const cached = d({ held: { email: { verified: true, ageDays: 3 } } })
  check("cached usable answer → $0 reuse, nothing bought", cached.stage === "reuse_own_record" && cached.buy.length === 0)
  const cases: Array<[string, Record<string, unknown>, string, string]> = [
    ["W157-27 NEGATIVE another tenant's subject is REFUSED (never looked up across tenants)", { subjectTenantId: B2 }, "same_tenant_subject", "refused"],
    ["W157-27 NEGATIVE a tenant-less paid request is REFUSED", { requestTenantId: null }, "same_tenant_subject", "refused"],
    ["source currentness: the provider lags beyond what the question needs → held", { currentness: { requiredWithinDays: 30, providerLagDays: 120 } }, "source_currentness", "held"],
    ["source currentness unknown → held (never bought and shown as current)", { currentness: { requiredWithinDays: 30, providerLagDays: null } }, "source_currentness", "held"],
    ["jurisdiction unknown → held", { jurisdiction: { state: null } }, "jurisdiction", "held"],
    ["jurisdiction where the capability cannot answer truthfully (non-disclosure) → held", { jurisdiction: { state: "TX", restricted: ["TX"], why: "sale prices are not public record" } }, "jurisdiction", "held"],
    ["W157-27 NEGATIVE a tenant-owned account with no active connection → held; the platform account is never charged instead", { accountOwner: "tenant", tenantConnection: null }, "account_owner", "held"],
    ["W157-27 NEGATIVE quota reached → held", { quota: { remaining: 0 } }, "quota", "held"],
    ["quota unreadable → held (fail closed)", { quota: { remaining: null } }, "quota", "held"],
    ["W157-27 NEGATIVE over budget → held", { budgetAllowed: false }, "quota", "held"],
    ["W157-27 NEGATIVE no contracted right for this use → held", { contractedRight: false }, "contracted_right", "held"],
    ["contracted right unknown → held until read", { contractedRight: null }, "contracted_right", "held"],
    ["marginal value below the purchase → held (the cheaper truth is not to buy)", { marginalValueUsd: 0.001 }, "marginal_value", "held"],
  ]
  for (const [name, over, check_, stage] of cases) {
    const r = d(over)
    check(name, r.stage === stage && r.failedCheck === check_ && r.buy.length === 0, { stage: r.stage, failedCheck: r.failedCheck })
  }
  const dormant = rail.decidePrePull({ capability: "owner_contact", materialFields: ["email"], providers: ["peopledata"], ...ok })
  check("W157-27 NEGATIVE a dormant platform provider asked for a REDUNDANT capability (PeopleData contact points — Versium serves them) → held at the account step", dormant.stage === "held" && dormant.failedCheck === "account_owner" && dormant.reasons.some((r: string) => /served by the active versium/.test(r)), dormant)
  const unique = rail.decidePrePull({ capability: "person_profile", materialFields: ["profile"], providers: ["peopledata"], ...ok })
  check("W157-27 POSITIVE the same dormant provider asked for its UNIQUE capability (the person profile) is bought as before, and the decision line says the license is pending with the owner", unique.stage === "buy" && unique.buy[0]?.provider === "peopledata" && unique.reasons.some((r: string) => /license confirmation pending with the owner/.test(r)), unique)
  const closedU = rail.decidePrePull({ capability: "person_profile", materialFields: ["profile"], providers: ["peopledata"], ...ok, activation: { peopledata: { state: "dormant_survivor", survivorDoors: "closed" } } })
  check("W157-27 CONTROL: with survivorDoors \"closed\" (test only) the unique purpose is refused at the contracted-right check with the license reason", closedU.stage === "held" && closedU.failedCheck === "contracted_right", closedU)
  const tenantOwn = rail.decidePrePull({ capability: "person_profile", materialFields: ["profile"], providers: ["peopledata"], ...ok, accountOwner: "tenant", tenantConnection: { active: true } })
  check("POSITIVE CONTROL: the same provider on the TENANT's own active account is bought (its terms, its bill)", tenantOwn.stage === "buy" && tenantOwn.buy[0]?.provider === "peopledata", tenantOwn)
  const mine = d({ priorPurchase: { tenantId: B1, ageDays: 10, ttlDays: 180, scope: "tenant_private" } })
  const theirs = d({ priorPurchase: { tenantId: B2, ageDays: 10, ttlDays: 180, scope: "tenant_private" } })
  const publicFact = d({ priorPurchase: { tenantId: B2, ageDays: 10, ttlDays: 30, scope: "public_property" } })
  const expired = d({ priorPurchase: { tenantId: B1, ageDays: 400, ttlDays: 180, scope: "tenant_private" } })
  check("prior purchase by THIS tenant inside its window → reused at $0", mine.stage === "already_purchased" && mine.buy.length === 0)
  check("W157-27 NEGATIVE another tenant's private purchase is NEVER reused (it is bought for this tenant or not at all)", theirs.stage === "buy")
  check("a platform-paid PUBLIC property fact is reused across tenants inside its window; an expired one is not", publicFact.stage === "already_purchased" && expired.stage === "buy")
  const two = d({ subjectTenantId: B2, quota: { remaining: 0 }, contractedRight: false })
  const two2 = d({ currentness: { requiredWithinDays: 1, providerLagDays: 9 }, contractedRight: false })
  check("ORDER: two failing checks report the EARLIER one (tenant before quota and right; currentness before right)", two.failedCheck === "same_tenant_subject" && two2.failedCheck === "source_currentness", [two.failedCheck, two2.failedCheck])
}

// ═══ §B ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B W157-27 — one charged request per subject, inside one instance AND across instances; a cached sold comp costs nothing")
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  let calls = 0
  const booked: any[] = []
  const call = async (output: string) => { calls++; await new Promise((r) => setTimeout(r, 15)); return { ok: true, status: 200, data: { versium: { match_counts: { [output]: 1 }, results: [{ "Email Address": "owner@example.com" }] } } } }
  const passEgress = async (_d: unknown, run: () => Promise<any>, judge: (r: any) => { ok: boolean; costUsd?: number }) => { const result = await run(); const j = judge(result); return { ran: true, result, ok: j.ok, costUsd: j.costUsd ?? 0, booked: false } }
  const deps = (over: Record<string, unknown> = {}) => ({ call: call as any, meter: async (m: any) => { booked.push(m) }, checkBudget: async () => ({ allowed: true }), allocationPolicy: async () => ({ enrichment_max_usd_per_decision: 10 }), providerHealth: async () => ({ state: "healthy", routeAround: false, reason: "fixture" }), highValueEnvelope: async () => ({ allowed: false, reason: "fixture" }), egress: passEgress, ...over })
  const req = (first: string) => ({ brokerageId: B1, stage: "lead" as const, identity: { firstName: first, lastName: "Owner", address: "1 Main St", city: "Austin", state: "TX", zip: "78701" }, hasEmail: false, hasPhone: false, systemSource: "w157k" })
  const [x, y] = await Promise.all([rail.runVersiumContactLeg(req("Ana"), deps()), rail.runVersiumContactLeg(req("Ana"), deps())])
  check("W157-27 NEGATIVE two concurrent appends for ONE person in one instance → ONE Versium call and ONE booking", calls === 1 && booked.filter((b) => b.vendorName === "versium").length === 1, { calls, booked: booked.length, x: x.skipped, y: y.skipped })
  check("…both callers get the answer; the joiner reports cost 0", x.emails.length === 1 && y.emails.length === 1 && Math.min(x.cost, y.cost) === 0)
  calls = 0; booked.length = 0
  await Promise.all([rail.runVersiumContactLeg(req("Ana"), deps()), rail.runVersiumContactLeg(req("Bea"), deps())])
  check("POSITIVE CONTROL: two different people → two calls", calls === 2, calls)

  // ACROSS PROCESSES — two SEPARATE module instances of the rail (each its own in-process join), ONE shared in-memory database, the REAL
  // runPaidEgress + action ledger (agent_action_ledger unique on the idempotency key, as live).
  check("the deterministic key is the same for the same subject in two instances (key order, case and blanks normalised) and differs per tenant", (() => {
    const k = (b: string, s: Record<string, unknown>) => rail.paidLookupKey?.({ brokerageId: b, provider: "versium", purpose: "contact_append:email", subject: s, windowDays: 180, now: NOW })
    return typeof rail.paidLookupKey === "function" && k(B1, { firstName: "Ana", lastName: "Owner" }) === k(B1, { lastName: " owner ", firstName: "ANA", city: "" }) && k(B1, { firstName: "Ana" }) !== k(B2, { firstName: "Ana" })
  })())
  // Wave 159 (lane QD): a paid data purchase now needs an APPROVED CAP (no cap ⇒ no paid call), so the tenants carry a priced plan tier.
  G.__K.mem = memSupabase({ agent_action_ledger: [], brokerages: [{ id: B1, plan_tier: "brokerage" }, { id: B2, plan_tier: "brokerage" }] }, { unique: { agent_action_ledger: [["idempotency_key"]] } })
  const inst = (n: number) => import(`${pathToFileURL(join(ROOT, "lib/ai-isa/property-lookup-rail.ts")).href}?inst=${n}`)
  const i1 = await inst(1)
  const i2 = await inst(2)
  calls = 0; booked.length = 0
  const realDeps = () => { const d: Record<string, unknown> = deps(); delete d.egress; return d }
  const [p1, p2] = await Promise.all([i1.runVersiumContactLeg(req("Cy"), realDeps()), i2.runVersiumContactLeg(req("Cy"), realDeps())])
  check("W157-27 NEGATIVE two INSTANCES buying the same person at once → ONE charged call; the other finds the first one's in-flight claim and buys nothing", i1 !== i2 && calls === 1 && booked.length === 1 && [p1, p2].filter((p) => /in_flight_elsewhere|already_bought/.test(p.skipped ?? "")).length === 1, { calls, booked: booked.length, p1: p1.skipped, p2: p2.skipped })
  const later = await i2.runVersiumContactLeg(req("Cy"), realDeps())
  check("…a later ask from either instance inside the window finds the RECEIPT and buys nothing (replay)", calls === 1 && /already_bought/.test(later.skipped ?? ""), later.skipped)
  const other = await i2.runVersiumContactLeg(req("Dee"), realDeps())
  check("POSITIVE CONTROL: another person is one more charged call", calls === 2 && other.answered === true, { calls, other: other.skipped })

  // CANARY — a cached sold comp costs 0 additional queries.
  const pc = await load("lib/avm/provider-chain.ts")
  const el = await load("lib/property/rentcast-eligibility.ts")
  G.__K.mem = memSupabase({ platform_settings: [{ id: true, provider_request_caps: null }], vendor_usage_tracking: [] })
  G.__K.gateway = []; G.__K.usage = []
  try { el.resetRentcastPlatformCapState?.() } catch { /* base */ }
  const rc = () => (G.__K.gateway as any[]).filter((r) => r.connector === "rentcast").length
  const ask = (address: string) => pc.requestPropertyComparables({ brokerageId: B1, address, systemSource: "w157k" })
  const first = await ask("500 Sold St, Austin, TX 78701")
  const afterFirst = rc()
  const second = await ask("500 Sold St, Austin, TX 78701")
  check("CANARY: a cached sold comp costs 0 additional queries (the second ask for the same subject is answered without a request)", afterFirst === 1 && rc() === 1 && second.paidRequest === false && second.pull.comps.length >= 1, { afterFirst, total: rc(), paid: [first.paidRequest, second.paidRequest] })
  await ask("600 Other St, Austin, TX 78701")
  check("POSITIVE CONTROL: a different address is one more request", rc() === 2, rc())
}

// ═══ §C ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const CLOSED = { state: "dormant_survivor", survivorDoors: "closed" }
const PLAIN = (m: unknown) => typeof m === "string" && m.length > 0 && !/batchdata|peopledata|people data|dormant|licen|survivor|D04|platform account/i.test(m)
async function sectionC() {
  section("§C W157-27 / D04 — unique capabilities keep working (license pending), redundant ones never reach a dormant provider, one key release")
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  const use = (p: string, c: string, a?: Record<string, unknown>) => rail.decidePlatformProviderUse?.(p, c, a)
  check("the one rule exists (decidePlatformProviderUse)", typeof rail.decidePlatformProviderUse === "function")
  if (typeof rail.decidePlatformProviderUse !== "function") return
  const table: Array<[string, string, string]> = [
    ["batchdata", "motivated_seller_list", "unique_pending_owner"], ["batchdata", "property_lien_status", "unique_pending_owner"], ["batchdata", "dnc_tcpa", "unique_pending_owner"],
    ["batchdata", "owner_contact", "redundant"], ["batchdata", "reverse_contact", "redundant"], ["batchdata", "property_valuation", "redundant"], ["batchdata", "property_facts", "redundant"],
    ["peopledata", "person_profile", "unique_pending_owner"], ["peopledata", "email_validation", "unique_pending_owner"], ["peopledata", "owner_contact", "redundant"], ["peopledata", "reverse_contact", "redundant"],
  ]
  const got = table.map(([p, c]) => use(p, c)?.classification)
  check("W157-27 the classification, derived from the route table: list pulls, the property-dataset step, DNC, the person profile and email validation are UNIQUE; skip traces, valuation and property facts are REDUNDANT", JSON.stringify(got) === JSON.stringify(table.map((t) => t[2])), table.map((t, i) => `${t[0]}/${t[1]}=${got[i]}`))
  check("…a redundant purpose names the active provider that serves it; a unique one says the license confirmation is pending with the owner", use("batchdata", "owner_contact").servedBy.includes("versium") && /license confirmation pending with the owner/.test(use("batchdata", "motivated_seller_list").reason))
  check("W157-27 CONTROL: flipping survivorDoors to \"closed\" IN THE TEST refuses the unique purpose too", use("batchdata", "motivated_seller_list", { batchdata: CLOSED }).allowed === false && use("peopledata", "person_profile", { peopledata: CLOSED }).classification === "closed")

  // PeopleData — the transport.
  const pdl = await load("lib/external/peopledata-client.ts")
  G.__K.pdl = []; G.__K.gateway = []; G.__K.flip = null
  const profile = await safe(() => pdl.skipTraceWithPeopleData({ name: "Ana Owner", email: "ana@example.com", capability: "person_profile" }))
  check("W157-27 POSITIVE a UNIQUE purpose (the person / employment profile) makes its ONE call exactly as before (license pending)", G.__K.pdl.length === 1 && (profile as any).data?.currentEmployer === "Acme Fixtures", { calls: G.__K.pdl.length, profile })
  const contact = await safe(() => pdl.skipTraceWithPeopleData({ name: "Ana Owner", email: "ana@example.com", capability: "owner_contact" }))
  check("W157-27 NEGATIVE a REDUNDANT purpose (contact points — Versium serves them) never reaches the dormant PeopleData: zero requests", G.__K.pdl.length === 1 && "threw" in (contact as any), { calls: G.__K.pdl.length, contact })
  check("…and the person sees a plain sentence — no provider name, no 'dormant', no licensing detail", PLAIN((contact as any).threw), (contact as any).threw)
  const v = await safe(() => pdl.validateEmailViaPeopleData("ana@example.com"))
  check("email validation (UNIQUE on the routed stack) keeps working: one request", (G.__K.gateway as any[]).filter((r) => r.connector === "peopledata").length === 1 && (v as any).data?.status === "valid", v)
  G.__K.flip = { peopledata: CLOSED }
  const closedProfile = await safe(() => pdl.skipTraceWithPeopleData({ name: "Ana Owner", email: "ana@example.com", capability: "person_profile" }))
  const closedEmail = await safe(() => pdl.validateEmailViaPeopleData("ana@example.com"))
  G.__K.flip = null
  check("W157-27 CONTROL: survivorDoors \"closed\" (test only) refuses the unique profile and the validation with zero requests", G.__K.pdl.length === 1 && "threw" in (closedProfile as any) && (closedEmail as any).data === null && (G.__K.gateway as any[]).filter((r) => r.connector === "peopledata").length === 1, { closedProfile, closedEmail })

  // BatchData — the ONE gate.
  const permissive = { batchDataTier: "lean", batchDataOptedIn: true }
  const acq = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "acquisition" }, { policy: permissive })
  const lien = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "acquisition", capability: "property_lien_status" }, { policy: permissive })
  const dnc = await rail.resolveBatchDataAccess({ purpose: "dnc" })
  check("W157-27 POSITIVE the UNIQUE BatchData purposes work as before — list pulls (investor buy-box / off-market / acquisition), the drain's property-dataset step, DNC — and the decision line says the license is pending with the owner", acq.allowed && lien.allowed && dnc.allowed && /license confirmation pending/.test(acq.reason), { acq, lien, dnc })
  const st = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "skip_trace" }, { policy: permissive })
  const val = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "valuation", afterRentcastMiss: "no_record" }, { policy: permissive })
  check("W157-27 NEGATIVE the REDUNDANT purposes (skip trace → Versium, valuation → RentCast) never reach the dormant account — with a plain sentence", !st.allowed && !val.allowed && PLAIN(st.reason) && PLAIN(val.reason) && /versium/i.test(st.detail ?? ""), { st, val })
  const closedAcq = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "acquisition" }, { policy: permissive, activation: { batchdata: CLOSED } })
  check("W157-27 CONTROL: survivorDoors \"closed\" (test only) refuses the unique acquisition pull", closedAcq.allowed === false, closedAcq)
  const orch = stripComments(raw("lib/lead-pipeline/enrichment-orchestrator.ts"))
  check("the drain's property-dataset step asks that gate for property_lien_status before its BatchData request", /resolveBatchDataAccess\(\{ brokerageId, purpose: 'acquisition', capability: 'property_lien_status' \}\)/.test(orch) && orch.indexOf("capability: 'property_lien_status'") < orch.indexOf("enrichPropertyDatasetsBatchData("))

  // The BatchData transport releases the platform key through the same rule; a tenant's OWN key is untouched.
  process.env.BATCHDATA_API_KEY = "fixture-not-a-key"
  const bd = await load("lib/external/batchdata-client.ts")
  const bdCalls = () => (G.__K.gateway as any[]).filter((r) => String(r.connector).startsWith("batchdata"))
  G.__K.gateway = []
  const trace = await bd.skipTraceBatchDataV3Batch([{ ref: "r1", address: "1 Main St", city: "Austin", state: "TX", zip: "78701" }])
  check("W157-27 NEGATIVE the platform skip trace (redundant) makes ZERO BatchData requests at the transport; rows come back unmatched at $0", bdCalls().length === 0 && trace.cost === 0 && trace.matches[0]?.matched === false, { calls: bdCalls().length })
  const fb = await bd.fetchBatchDataPropertyFallback("1 Main St, Austin, TX 78701", {})
  check("…the valuation backup (redundant) makes zero requests", bdCalls().length === 0 && fb.ok === false, fb.error)
  await safe(() => bd.fetchMotivatedSellers({ state: "TX", limit: 1 }))
  check("W157-27 POSITIVE the platform motivated-seller pull (unique) makes its ONE request as before", bdCalls().length === 1 && bdCalls()[0].auth?.token === "fixture-not-a-key", bdCalls().map((c) => c.connector))
  G.__K.flip = { batchdata: CLOSED }; G.__K.gateway = []
  const closedPull = await safe(() => bd.fetchMotivatedSellers({ state: "TX", limit: 1 }))
  await safe(() => bd.fetchMotivatedSellers({ state: "TX", limit: 1, apiKey: "tenant-own-key", brokerageId: B1 }))
  G.__K.flip = null
  check("CONTROL: closed (test only) refuses the platform pull with a plain sentence and zero requests …", bdCalls().filter((c) => c.auth?.token !== "tenant-own-key").length === 0 && "threw" in (closedPull as any) && PLAIN((closedPull as any).threw), closedPull)
  check("POSITIVE CONTROL: …while a tenant's OWN key (its account, its bill) still makes its request", bdCalls().filter((c) => c.auth?.token === "tenant-own-key").length === 1, bdCalls().map((c) => c.auth?.token))
  const mcp = await load("lib/external/batchdata-mcp.ts")
  check("MCP tools are classified by what they buy (DNC / TCPA / line type and the buy-box unique; skip trace, lookups and comps redundant)", ["check_dnc_status", "verify_phone", "investor_buybox_preview", "skip_trace_property", "lookup_property", "comparable_property"].map((t) => mcp.batchDataMcpToolUse?.(t)).join(",") === "dnc_tcpa,dnc_tcpa,motivated_seller_list,owner_contact,property_facts,property_valuation")
  const mcpHeld = await mcp.callBatchDataMcp("skip_trace_property", {})
  check("…and a redundant MCP tool is refused before any connection, with a plain sentence", mcpHeld.ok === false && PLAIN(mcpHeld.error), mcpHeld)

  // ONE place the platform key is released: the token resolver is called only inside lib/external/batchdata-tokens.ts; the PeopleData
  // key value only inside its transport, after the hold.
  const files: string[] = []
  const walk = (dir: string) => { const p = join(ROOT, dir); if (!existsSync(p)) return; for (const e of readdirSync(p, { withFileTypes: true })) { if (e.name === "node_modules" || e.name.startsWith(".")) continue; const rel = `${dir}/${e.name}`; if (e.isDirectory()) walk(rel); else if (/\.(ts|tsx)$/.test(e.name)) files.push(rel) } }
  walk("app"); walk("lib")
  const TOKEN = /\bresolveBatchDataToken\(/
  // round 3: a raw env read used AS a key (token / key / apiKey = process.env.BATCHDATA_…) counts too — the seller-signal probe and the
  // admin credential test held one until wave 157 round 3.
  const RAW_KEY = /\b(?:token|key|apiKey)\s*[:=]\s*process\.env\.BATCHDATA_(?:API_KEY|MCP_AUTH|SKIP_TRACE_TOKEN|LISTING_TOKEN|BATCHRANK_TOKEN)\b/
  const tokenUsers = files.filter((f) => TOKEN.test(blankStrings(stripComments(raw(f)))) || RAW_KEY.test(stripComments(raw(f))))
  check("POSITIVE CONTROL: the census recognises a raw env key used as a bearer token", RAW_KEY.test(`auth: { style: "bearer", token: process.env.BATCHDATA_API_KEY ?? "" }`))
  check("W157-27 exactly ONE file resolves a platform BatchData key (lib/external/batchdata-tokens.ts — platformBatchDataKey asks the one rule)", JSON.stringify(tokenUsers) === JSON.stringify(["lib/external/batchdata-tokens.ts"]), tokenUsers)
  check("POSITIVE CONTROL: the census recognises a direct token read in a fixture", TOKEN.test(`const t = resolveBatchDataToken("search")`))
  const PDLKEY = /enrichPerson\(\s*PEOPLEDATA_API_KEY|value:\s*PEOPLEDATA_API_KEY/
  const pdlKeyUsers = files.filter((f) => PDLKEY.test(stripComments(raw(f))))
  const transport = stripComments(raw("lib/external/peopledata-client.ts"))
  const gatedBeforeKey = (fn: string, sink: string) => { const body = transport.slice(transport.indexOf(`export async function ${fn}(`)); const g = body.indexOf("peopleDataHold("), k = body.indexOf(sink); return g > -1 && k > -1 && g < k }
  check("W157-27 exactly ONE file uses the PeopleData key, and only after the hold", JSON.stringify(pdlKeyUsers) === JSON.stringify(["lib/external/peopledata-client.ts"]) && gatedBeforeKey("skipTraceWithPeopleData", "enrichPerson(PEOPLEDATA_API_KEY") && gatedBeforeKey("validateEmailViaPeopleData", "callConnector"), pdlKeyUsers)
  const SDK = /from\s+["']@\/lib\/providers\/peopledata\/client["']|import\(\s*["']@\/lib\/providers\/peopledata\/client["']\s*\)/
  check("the PeopleData SDK adapter is reached only through that transport", JSON.stringify(files.filter((f) => SDK.test(stripComments(raw(f))))) === JSON.stringify(["lib/external/peopledata-client.ts"]))
  const DOOR = /\bskipTraceWithPeopleData\(\s*\{/g
  const undeclared = files.filter((f) => f !== "lib/external/peopledata-client.ts").flatMap((f) => { const src = stripComments(raw(f)); return [...src.matchAll(DOOR)].filter((m) => !/capability:/.test(src.slice(m.index!, m.index! + 900).split("})")[0])).map(() => f) })
  check("every PeopleData door states what it buys (capability) so the one rule can decide it", undeclared.length === 0, undeclared)

  // The 13 importers that did not call the gate themselves: which import types / constants only, which make real calls (all of which
  // now go through a transport function that asks platformBatchDataKey — proven above by the one-file token census).
  const BD = /from\s+["']@\/lib\/external\/batchdata-client["']|import\(\s*["']@\/lib\/external\/batchdata-client["']\s*\)/
  const REAL = /\b(fetchMotivatedSellers|searchProperties|fetchIncrementalPropertySearch|lookupBatchDataPropertiesByIds|enrichPropertyDatasetsBatchData|skipTraceBatchDataV3Batch|reverseSkipTraceBatchData|fetchBatchDataPropertyFallback|fetchBatchRankPropensity|createSmartSearchSubscription|deleteSmartSearchSubscription|listSmartSearchSubscriptions|fetchBatchDataWalletBalance|fetchBatchDataWalletConsumptionReport|reconcileBatchDataWalletSpend)\s*\(/
  const ungated = files.filter((f) => BD.test(stripComments(raw(f))) && !/resolveBatchDataAccess\(/.test(stripComments(raw(f))))
  console.log(`  · census: ${ungated.length} importers of the BatchData transport do not call the gate themselves — real calls (decided at the key): ${ungated.filter((f) => REAL.test(stripComments(raw(f)))).join(", ")} · types/constants only: ${ungated.filter((f) => !REAL.test(stripComments(raw(f)))).join(", ")}`)

  const pc = await load("lib/avm/provider-chain.ts")
  let fetched = 0
  const vdeps = (activation?: Record<string, { state: string }>) => ({
    providerHealth: async (k: string) => ({ state: k === "rentcast" ? "failing" : "healthy", routeAround: k === "rentcast", reason: "fixture" }),
    eligibility: async () => ({ eligible: true, overBudget: false }),
    rentcast: async () => ({ value: null, rangeLow: null, rangeHigh: null, outcome: "error", eligibility: { reason: null } }),
    fallback: { access: async () => ({ allowed: true, reason: "fixture" }), fetch: async () => { fetched++; return { ok: true, found: true, facts: null, valuation: { value: 490000, rangeLow: 470000, rangeHigh: 515000 }, comps: [], cost: 0.05, error: null } }, meter: async () => null, cache: null },
    tenantProviderSkips: async () => [],
    ...(activation ? { activation } : {}),
  })
  const dormantRun = await pc.requestPropertyValuation({ brokerageId: B1, address: "1 Main St, Austin, TX 78701" }, vdeps() as any)
  check("W157-27 NEGATIVE a failing RentCast does NOT fall over to the dormant BatchData (valuation is redundant) — zero requests", fetched === 0 && !dormantRun.providersTried.includes("batchdata") && dormantRun.skipped.some((s: any) => s.provider === "batchdata"), dormantRun)
  const licensedRun = await pc.requestPropertyValuation({ brokerageId: B1, address: "1 Main St, Austin, TX 78701" }, vdeps({ rentcast: { state: "active" }, batchdata: { state: "active" } }) as any)
  check("POSITIVE CONTROL (parity): licensed, the backup answers exactly as before", fetched === 1 && licensedRun.valuation?.source === "batchdata", licensedRun)
}

// ═══ §D ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const sources = (b: string) => [{ id: `sys-${b}`, brokerage_id: b, source_type: "manual", is_active: true, label: "system", source_config: { system_writer: "topic_intake" } }]
function winnerWorld(opts: { baseline?: boolean; refuseBaseline?: boolean } = {}) {
  const post = (id: string, b: string, over: Record<string, unknown> = {}) => ({ id, brokerage_id: b, user_id: b === B1 ? USER1 : USER2, agent_id: AG1, platform: "linkedin", post_type: "custom", content: "How do property taxes change after you buy a home? Here is what to expect in the first year.", status: "published", external_post_id: `ext-${id}`, published_at: daysAgo(5), created_at: daysAgo(6), post_brief: null, ...over })
  const eng = (id: string, b: string, inter: number, imp: number, at = daysAgo(1)) => ({ id: `e-${id}-${at}`, brokerage_id: b, social_post_id: id, likes_count: inter, comments_count: 0, shares_count: 0, impressions_count: imp, captured_at: at })
  // social_media_analytics — the baseline view's own table and definition (engagements ÷ impressions), one row per post (analytics-sync).
  const sma = (id: string, b: string, engagements: number, impressions: number, exposed = true, at = daysAgo(1)) => ({ id: `a-${id}`, brokerage_id: b, post_id: id, platform: "linkedin", engagements, impressions, measured_at: at, metadata: { source: "analytics_sync", exposed: { impressions: exposed, engagements: exposed, clicks: false } } })
  const W = u("1", 1), N1 = u("1", 2), DRAFT = u("1", 3), UNACK = u("1", 4), OTHER = u("1", 5), DISAGREE = u("1", 6), ONLY_TRACK = u("1", 7), ZERO_FILLED = u("1", 8), STALE = u("1", 9)
  G.__K.mem = memSupabase({
    social_posts: [post(W, B1), post(N1, B1, { content: "A short note on closing day checklists for buyers." }), post(DRAFT, B1, { status: "draft", external_post_id: null }), post(UNACK, B1, { external_post_id: null }), post(OTHER, B2), post(DISAGREE, B1), post(ONLY_TRACK, B1), post(ZERO_FILLED, B1), post(STALE, B1)],
    social_media_analytics: [sma(W, B1, 40, 500), sma(N1, B1, 5, 500), sma(DRAFT, B1, 900, 1000), sma(UNACK, B1, 900, 1000), sma(OTHER, B2, 900, 1000), sma(DISAGREE, B1, 6, 500), sma(ZERO_FILLED, B1, 0, 0, false), sma(STALE, B1, 400, 500, true, daysAgo(40))],
    // social_engagement_tracking — a DIFFERENT definition (likes + comments + shares ÷ impressions_count): for DISAGREE it reads a winner
    // (0.08), for ONLY_TRACK it is the only measurement. Neither may decide against the analytics baseline.
    social_engagement_tracking: [eng(W, B1, 40, 500), eng(DISAGREE, B1, 40, 500), eng(ONLY_TRACK, B1, 400, 500)],
    social_post_baselines_28d: opts.baseline === false ? [] : [{ brokerage_id: B1, platform: "linkedin", post_type: "custom", posts_measured: 8, engagement_rate: "0.02" }, { brokerage_id: B2, platform: "linkedin", post_type: "custom", posts_measured: 8, engagement_rate: "0.5" }],
    content_topic_sources: [...sources(B1), ...sources(B2)],
    content_topic_bank: [],
  }, opts.refuseBaseline ? { refuse: { social_post_baselines_28d: "permission denied (fixture)" } } : {})
  return { W, N1, DRAFT, UNACK, OTHER, DISAGREE, ONLY_TRACK, ZERO_FILLED, STALE }
}

async function sectionD() {
  section("§D W157-26 / D05 — a MEASURED own winner starts an ORIGINAL refresh; nothing else is called a winner")
  const idea = await load("lib/repurpose/refurbish-idea.ts")
  const verdict = (own: Record<string, unknown>) => idea.refurbishTriggerVerdict({ kind: "own_winner", own })
  const win = verdict({ measuredRate: 0.08, baselineRate: 0.02, baselineSample: 8, impressions: 500 })
  check("W157-26 POSITIVE a delivered piece measured 4× its own baseline (8 posts, 500 impressions) starts as tenant-owned original material", win.start === true && win.rights === "tenant_owned" && win.sourceKind === "own_asset", win)
  const unknowns = [verdict({ measuredRate: 0.08, baselineRate: null, baselineSample: 8, impressions: 500 }), verdict({ measuredRate: null, baselineRate: 0.02, baselineSample: 8, impressions: 500 }), verdict({ measuredRate: 0.08, baselineRate: 0.02, baselineSample: null, impressions: 500 })]
  check("W157-26 NEGATIVE an unknown result, baseline or sample never starts (no false engagement proof)", unknowns.every((r: any) => r.start === false && /unknown/.test(r.reason)), unknowns)
  check("…too few baseline posts, too little reach, or below the lift never starts", [verdict({ measuredRate: 0.08, baselineRate: 0.02, baselineSample: 2, impressions: 500 }), verdict({ measuredRate: 0.08, baselineRate: 0.02, baselineSample: 8, impressions: 20 }), verdict({ measuredRate: 0.025, baselineRate: 0.02, baselineSample: 8, impressions: 500 })].every((r: any) => r.start === false))

  const run = await load("lib/repurpose/refurbish-run.ts")
  check("the measured-winner producer exists (produceOwnContentWinnerTopics)", typeof run.produceOwnContentWinnerTopics === "function")
  if (typeof run.produceOwnContentWinnerTopics !== "function") return
  const ids = winnerWorld()
  const r = await run.produceOwnContentWinnerTopics(G.__K.mem, B1, { now: NOW })
  const topics = (G.__K.mem.tables.content_topic_bank ?? []) as any[]
  const filed = topics.filter((t) => t.brokerage_id === B1 && t.raw_data?.intake?.source_kind === "own_content_winner")
  check("W157-26 POSITIVE one winner (analytics 40/500 = 0.08 vs the tenant's 0.02 baseline, SAME table and definition) is filed as ONE own_content_winner topic with its measurement, its definition and its author as brand owner", r.status === "measured" && r.winners === 1 && filed.length === 1 && filed[0].raw_data?.own_performance?.source_post_id === ids.W && filed[0].raw_data?.brand_owner_user_id === USER1, { r, filed: filed.map((t) => t.raw_data?.own_performance) })
  const v = (id: string) => r.verdicts.find((x: any) => x.postId === id)
  check("W157-26 NEGATIVE a draft and a 'published' post without a provider acknowledgement are never delivered, so never winners, whatever their counts", !v(ids.DRAFT) && !v(ids.UNACK) && r.deliveredPosts === 6, r.verdicts)
  check("W157-26 NEGATIVE another tenant's post is never read (tenant-pinned)", !v(ids.OTHER) && !topics.some((t) => t.brokerage_id === B2))
  check("the piece below its baseline is measured and not a winner", v(ids.N1)?.start === false)
  check("LIKE WITH LIKE: the stored measurement names the baseline's own definition (SUM(engagements) ÷ SUM(impressions), social_media_analytics, 28 days)", /SUM\(engagements\)/.test(String(filed[0]?.raw_data?.own_performance?.definition ?? "")))
  check("LIKE WITH LIKE NEGATIVE: where the two sources DISAGREE (tracking says 0.08, analytics 0.012) the baseline's definition decides — not a winner, and the verdict says the sources disagree", v(ids.DISAGREE)?.start === false && /different definition/.test(v(ids.DISAGREE)?.reason ?? ""), v(ids.DISAGREE))
  check("…a post measured ONLY in social_engagement_tracking is UNKNOWN, never compared across definitions (control: the same numbers in analytics would decide)", v(ids.ONLY_TRACK)?.start === false && /unknown/.test(v(ids.ONLY_TRACK)?.reason ?? ""), v(ids.ONLY_TRACK))
  check("…a zero-filled measurement (the platform did not expose it) and one older than the 28-day window are UNKNOWN, never a number", /did not expose/.test(v(ids.ZERO_FILLED)?.reason ?? "") && /unknown/.test(v(ids.STALE)?.reason ?? ""), [v(ids.ZERO_FILLED), v(ids.STALE)])
  winnerWorld({ baseline: false })
  const none = await run.produceOwnContentWinnerTopics(G.__K.mem, B1, { now: NOW })
  check("W157-26 NEGATIVE before a baseline exists the reader says UNKNOWN and files nothing", none.status === "unknown" && none.filed === 0 && (G.__K.mem.tables.content_topic_bank ?? []).length === 0, none)
  winnerWorld({ refuseBaseline: true })
  const refused = await run.produceOwnContentWinnerTopics(G.__K.mem, B1, { now: NOW })
  check("a refused baseline read is UNKNOWN with its reason — never 'no winner'", refused.status === "unknown" && /could not be read/.test(refused.reason), refused)

  // The filed topic starts through the EXISTING starter as own_winner (execute counted; the creative gates are the existing step's).
  winnerWorld()
  await run.produceOwnContentWinnerTopics(G.__K.mem, B1, { now: NOW })
  const topic = (G.__K.mem.tables.content_topic_bank as any[]).find((t) => t.raw_data?.intake?.source_kind === "own_content_winner")
  const executed: any[] = []
  const started = await run.startTopicRefurbish(G.__K.mem, { brokerageId: B1, topicId: topic?.id, now: NOW, territory: "none" }, { connectedPlatforms: async () => ["linkedin"], record: async () => ({ recorded: true }), execute: async (_s: any, a: any) => { executed.push(a); return { started: true, reason: "fixture creative" } } })
  check("W157-26 POSITIVE the starter starts it as own_winner with tenant-owned rights, WITHOUT a territory (first-party), one creative execution", started.started === true && started.trigger === "own_winner" && executed.length === 1 && executed[0].rights === "own_content", { started, executed })
  const t2 = { ...topic, id: u("2", 1), raw_data: { ...topic.raw_data, own_performance: { ...topic.raw_data.own_performance, baselineRate: null } } }
  ;(G.__K.mem.tables.content_topic_bank as any[]).push(t2)
  const heldT = await run.startTopicRefurbish(G.__K.mem, { brokerageId: B1, topicId: t2.id, now: NOW, territory: "none" }, { connectedPlatforms: async () => ["linkedin"], record: async () => ({ recorded: true }), execute: async () => { executed.push("x"); return { started: true, reason: "" } } })
  check("W157-26 NEGATIVE a stored winner whose measurement is incomplete is held at the trigger (the verdict re-checks; nothing executes)", heldT.started === false && /never assumed/.test(heldT.reason) && executed.length === 1, heldT)
  const counted: string[] = []
  await run.runTopicRefurbishPass(memSupabase({ content_topic_bank: [] }), B1, { now: NOW, territory: "none" }, { winners: async (_s: any, b: string) => { counted.push(b); return { status: "unknown", deliveredPosts: 0, measuredPosts: 0, winners: 0, filed: 0, reason: "fixture", verdicts: [], errors: [] } } })
  check("the daily refurbish pass runs the winner producer for its tenant first (the trigger is wired, not dormant)", counted.length === 1 && counted[0] === B1, counted)
}

// ═══ §E ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E W157-26 — topic canaries: stale, competitor noise, captions, cancelled events, real destinations")
  const intake = await load("lib/content-intel/topic-intake.ts")
  G.__K.mem = memSupabase({ content_topic_sources: sources(B1), content_topic_bank: [] })
  const idea = (title: string, publishedDays: number, brief: Record<string, unknown> = {}) => ({ sourceKind: "community_post", title, observedAt: NOW.toISOString(), publishedAt: daysAgo(publishedDays), evidence: { kind: "unknown" }, rights: "public_read_reworded", brief })
  const stale = await intake.intakeTopicIdeas(G.__K.mem, { brokerageId: B1, ideas: [idea("What should first-time buyers ask about closing costs?", 75)], now: NOW })
  check("CANARY: a 75-day-old public post is NOT filed as live interest where its window is shorter (community posts: 60 days) — refused stale_source", stale.inserted === 0 && stale.excluded.some((e: any) => e.reason === "stale_source"), stale)
  const fresh = await intake.intakeTopicIdeas(G.__K.mem, { brokerageId: B1, ideas: [idea("How long does a home inspection usually take?", 20, { caption: "copied caption text from the source post" })], now: NOW })
  const row = (G.__K.mem.tables.content_topic_bank as any[])[0]
  check("POSITIVE CONTROL: a 20-day-old post is stored", fresh.inserted === 1, fresh)
  check("W157-26 NEGATIVE a source caption is never stored (stripped before the row; nothing to copy)", fresh.strippedFields >= 1 && !JSON.stringify(row?.raw_data ?? {}).includes("copied caption text"), { stripped: fresh.strippedFields })
  const joining = intake.classifyTopicExclusion({ title: "Please welcome our newest agent to the team!" })
  const brand = intake.classifyTopicExclusion({ title: "We are the #1 brokerage in town — celebrating 20 years" })
  const ok = intake.classifyTopicExclusion({ title: "What does an appraisal gap mean for buyers?" })
  check("W157-26 NEGATIVE a competitor agent-joining or brand-only announcement is excluded; a consumer question is not (control)", joining.excluded && joining.reason === "competitor_agent_joining" && brand.excluded && !ok.excluded, { joining, brand, ok })

  const ti = await load("lib/content-intel/topic-intelligence.ts")
  const dests = ti.TOPIC_ROUTE_DESTINATIONS ?? {}
  const pageOf = (href: string) => existsSync(join(ROOT, "app", href.replace(/^\//, ""), "page.tsx"))
  const routes = Object.keys(ti.TOPIC_ROUTE_EXECUTORS ?? {})
  check("every topic route links to an EXISTING page where the tenant acts on it (Command Center, newsletters, studio, education video, blog) + the campaign bundles", routes.length > 0 && routes.every((r) => dests[r] && pageOf(dests[r].href)) && typeof ti.TOPIC_CAMPAIGN_BUNDLES_HREF === "string" && pageOf(ti.TOPIC_CAMPAIGN_BUNDLES_HREF), dests)
  check("POSITIVE CONTROL: the page test fails for a route that does not exist", !pageOf("/dashboard/no-such-page"))
  const winnerRoute = ti.routeTopicEvidence({ id: "t", topic_title: "x", status: "fresh", expires_at: new Date(NOW.getTime() + 86_400_000).toISOString(), categories: [], geo_relevance: null, raw_data: { intake: { source_kind: "own_content_winner" }, evidence: { kind: "measured" }, independent_observations: 1 } }, NOW)
  check("an own winner routes to Refurbish (omnipresence the alternate) with the Command Center as its destination", winnerRoute.route === "refurbish" && winnerRoute.alternates.includes("omnipresence") && winnerRoute.destination?.href === "/dashboard/admin/command-center", winnerRoute)

  // CANARY — an event cancellation invalidates scheduled copy (lib/newsletter/local-events.ts runLocalEventsPass → correctEvent → holdDerivedDrafts).
  const LE = await load("lib/newsletter/local-events.ts")
  const key = "src-lib:uid-fair"
  const le = { source_event_key: key, start_date: daysAgo(-10).slice(0, 10), status: "scheduled" }
  const topicId = u("3", 1), postId = u("3", 2), otherPost = u("3", 3)
  // memSupabase reads one `->>` level: the nested path is mirrored on the row under its own key.
  G.__K.mem = memSupabase({
    content_topic_bank: [{ id: topicId, brokerage_id: B1, topic_title: "Fall Book Fair", status: "fresh", source_url: "https://library.example.gov/events/fair", raw_data: { local_event: le, dedup_key: "evt" }, "raw_data->local_event": le }],
    content_topic_uses: [{ id: u("3", 4), brokerage_id: B1, topic_id: topicId, asset_type: "social_post", asset_id: postId }],
    social_posts: [{ id: postId, brokerage_id: B1, status: "scheduled", approval_status: "approved" }, { id: otherPost, brokerage_id: B1, status: "scheduled", approval_status: "approved" }],
  })
  const src = { id: "src-lib", brokerageId: B1, label: "Library", sourceClass: "library_calendar", access: "publisher_syndication_feed", url: "https://library.example.gov/events.ics", rights: { termsNote: "public calendar feed offered for syndication", recordedBy: USER1, recordedAt: daysAgo(30), licenseRef: null }, territory: { city: "Springfield", state: "IL", zip: null }, lastRunAt: null }
  const ev = { sourceEventKey: "uid-fair", url: "https://library.example.gov/events/fair", title: "Fall Book Fair", location: { kind: "physical", venue: "Main Library", city: "Springfield", state: "IL", zip: "62701", virtualUrl: null }, start: { date: le.start_date, time: "10:00", timeZone: "America/Chicago" }, end: null, status: "canceled" }
  const res = await LE.runLocalEventsPass(G.__K.mem, B1, { now: NOW, onlyExtra: true, extraEvents: [{ source: src, events: [ev] }], intake: async () => ({ ok: true, inserted: 0, merged: 0, excluded: [], rows: [], strippedFields: 0, sameObservation: 0, errors: [] }), retire: async () => ({ ok: true, retired: 0, kept: 0, error: null }), ledger: async (_c: any, run: any) => run(), inTerritory: async () => () => true, screen: async () => () => null })
  const posts = G.__K.mem.tables.social_posts as any[]
  check("CANARY: an event cancellation invalidates scheduled copy — the derived scheduled post returns to draft with the reason; an unrelated post is untouched (control)", res.corrections === 1 && posts.find((p) => p.id === postId)?.status === "draft" && /event_canceled/.test(String(posts.find((p) => p.id === postId)?.error_message)) && posts.find((p) => p.id === otherPost)?.status === "scheduled", { res: { corrections: res.corrections, errors: res.errors }, posts })
}

// ═══ §F ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionF() {
  section("§F W157-26 — data follows outcomes: delivery (provider evidence, per channel) is the denominator; UNKNOWN before delivery")
  const ti = await load("lib/content-intel/topic-intelligence.ts")
  const P1 = u("4", 1), P2 = u("4", 2), N1 = u("4", 3), N2 = u("4", 4), BL1 = u("4", 5), BL2 = u("4", 6), R1 = u("4", 7), OTHER = u("4", 8)
  // 159K2 follow-up 3: `confirmed` = the email provider CONFIRMED N1's delivery (a confirmed claim on the outcome ledger, counted
  // through lib/outcomes/reconciliation.ts countCampaignDeliveryEvidence). An accepted-only send (message id, status sent) is a
  // hand-over, not a delivery — world(true, false) is that case.
  const world = (delivered: boolean, confirmed: boolean = delivered) => {
    G.__K.mem = memSupabase({
      lead_scraping_markets: [], content_topic_bank: [],
      vendor_usage_tracking: [
        { id: "v1", brokerage_id: B1, vendor_name: "exa", total_cost: 1.5, created_at: daysAgo(2), request_metadata: { system_source: "local_intel" } },
        { id: "v2", brokerage_id: B1, vendor_name: "exa", total_cost: 0.5, created_at: daysAgo(3), request_metadata: { system_source: "local_intel" } },
        { id: "v3", brokerage_id: B1, vendor_name: "exa", total_cost: 0, created_at: daysAgo(3), request_metadata: { system_source: "local_intel" } },
        { id: "v4", brokerage_id: B2, vendor_name: "exa", total_cost: 9, created_at: daysAgo(3), request_metadata: { system_source: "local_intel" } },
      ],
      content_topic_uses: [
        { id: "c1", brokerage_id: B1, topic_id: "t1", asset_type: "social_post", asset_id: P1, used_at: daysAgo(2) }, { id: "c2", brokerage_id: B1, topic_id: "t2", asset_type: "social_post", asset_id: P2, used_at: daysAgo(2) },
        { id: "c3", brokerage_id: B1, topic_id: "t1", asset_type: "newsletter_campaign", asset_id: N1, used_at: daysAgo(2) }, { id: "c4", brokerage_id: B1, topic_id: "t2", asset_type: "newsletter_campaign", asset_id: N2, used_at: daysAgo(2) },
        { id: "c5", brokerage_id: B1, topic_id: "t1", asset_type: "blog_post", asset_id: BL1, used_at: daysAgo(2) }, { id: "c6", brokerage_id: B1, topic_id: "t2", asset_type: "blog_post", asset_id: BL2, used_at: daysAgo(2) },
        { id: "c7", brokerage_id: B1, topic_id: "t1", asset_type: "situational_reel", asset_id: R1, used_at: daysAgo(2) },
      ],
      social_posts: [{ id: P1, brokerage_id: B1, status: delivered ? "published" : "draft", external_post_id: delivered ? "ext-1" : null }, { id: P2, brokerage_id: B1, status: "published", external_post_id: null }],
      // N1: the provider accepted a send (message id) when `delivered`; N2: queued only, never accepted. Another tenant's send never counts.
      newsletter_sends: [
        { id: "s1", brokerage_id: B1, campaign_id: N1, status: delivered ? "sent" : "queued", provider_message_id: delivered ? "msg-1" : null },
        { id: "s2", brokerage_id: B1, campaign_id: N2, status: "queued", provider_message_id: null },
        { id: "s3", brokerage_id: B2, campaign_id: N2, status: "sent", provider_message_id: "msg-other" },
      ],
      // The provider's delivered event for msg-1 (confirmed when `confirmed`, still pending otherwise); another tenant's CONFIRMED
      // claim on N2 never makes this tenant's N2 delivered.
      outcome_reconciliations: [
        ...(delivered ? [{ id: "oc1", brokerage_id: B1, channel: "email", entity_type: "newsletter_campaign", entity_id: N1, provider_ref: "msg-1", verdict: confirmed ? "confirmed" : "pending" }] : []),
        { id: "oc2", brokerage_id: B2, channel: "email", entity_type: "newsletter_campaign", entity_id: N2, provider_ref: "msg-other", verdict: "confirmed" },
      ],
      // BL1: published with a public address when `delivered`; BL2: "published" with no address — not delivered.
      blog_posts: [{ id: BL1, brokerage_id: B1, publish_status: delivered ? "published" : "draft", published_at: delivered ? daysAgo(1) : null, slug: "first-year-taxes", wordpress_post_id: null }, { id: BL2, brokerage_id: B1, publish_status: "published", published_at: daysAgo(1), slug: null, wordpress_post_id: null }],
      social_media_analytics: [], podcast_episodes: [], newsletter_video_renders: [], agent_action_ledger: [], other: [{ id: OTHER }],
    })
  }
  world(false)
  const before = await ti.buildTerritoryIntelligenceBrief(G.__K.mem, B1, { now: NOW, includeCost: true })
  check("W157-26 NEGATIVE before delivery evidence exists the topic ROI reader reports cost per DELIVERED asset as UNKNOWN (drafts, queued sends, unacknowledged posts and address-less blogs are not outcomes)", before.cost?.costPerDeliveredAsset === null && before.cost?.deliveredAssets === 0 && before.cost?.spendUsd === 2, before.cost)
  world(true)
  const after = await ti.buildTerritoryIntelligenceBrief(G.__K.mem, B1, { now: NOW, includeCost: true })
  const bc = after.cost?.deliveredByChannel ?? {}
  check("W157-26 delivered counts EVERY channel with provider evidence: a post with its external id, a newsletter whose delivery the email provider CONFIRMED, a blog published at a public address — 3 delivered, cost per delivered asset $0.67", after.cost?.deliveredAssets === 3 && after.cost?.costPerDeliveredAsset === 0.67 && bc.social_post?.delivered === 1 && bc.newsletter_campaign?.delivered === 1 && bc.blog_post?.delivered === 1, after.cost)
  check("…a channel with no delivery evidence (situational reel) is LISTED as not measured — never a silent zero", JSON.stringify(after.cost?.unmeasuredChannels) === JSON.stringify([{ channel: "situational_reel", linked: 1 }]) && /not measured: situational_reel/.test(after.cost?.deliveryBasis ?? ""), after.cost?.unmeasuredChannels)
  check("NEGATIVE: another tenant's accepted send AND its confirmed delivery claim never make this tenant's campaign delivered", bc.newsletter_campaign?.linked === 2 && bc.newsletter_campaign?.delivered === 1)
  // 159K2 follow-up 3 — the hand-over is not a delivery: N1 accepted by the provider (message id, status sent), its claim still pending.
  world(true, false)
  const handedOnly = await ti.buildTerritoryIntelligenceBrief(G.__K.mem, B1, { now: NOW, includeCost: true })
  const hc = handedOnly.cost?.deliveredByChannel ?? {}
  check("NEGATIVE (159K2 FU3): a newsletter the email provider only ACCEPTED (message id, status sent, no confirmation) is NOT delivered — it reads \"sent, delivery not yet confirmed\" and the delivered denominator stays 2", hc.newsletter_campaign?.delivered === 0 && hc.newsletter_campaign?.sentNotConfirmed === 1 && handedOnly.cost?.deliveredAssets === 2 && /sent, delivery not yet confirmed/.test(handedOnly.cost?.deliveryBasis ?? ""), handedOnly.cost)
  check("attribution per source counts CHARGED calls only (a $0 booking and another tenant's spend are not charged calls of this tenant)", JSON.stringify(after.cost?.bySource) === JSON.stringify([{ vendor: "exa", chargedCalls: 2, spendUsd: 2 }]), after.cost?.bySource)
}

// ═══ §H ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionH() {
  section("§H W157-27 / D04 round 3 — a REDUNDANT purpose goes to the provider that serves it (RentCast's record); one charge across instances")
  const pc = await load("lib/avm/provider-chain.ts")
  check("the property-facts capability exists (requestPropertyFacts)", typeof pc.requestPropertyFacts === "function")
  if (typeof pc.requestPropertyFacts !== "function") return
  const el = await load("lib/property/rentcast-eligibility.ts")
  const fresh = () => {
    G.__K.mem = memSupabase({ platform_settings: [{ id: true, provider_request_caps: null }], vendor_usage_tracking: [], agent_action_ledger: [], cma_comp_supplement_cache: [], property_intelligence: [] }, { unique: { agent_action_ledger: [["idempotency_key"]] } })
    G.__K.gateway = []; G.__K.usage = []
    try { el.resetRentcastPlatformCapState?.() } catch { /* base */ }
  }
  const rc = () => (G.__K.gateway as any[]).filter((r) => r.connector === "rentcast" && /propert/.test(String(r.path))).length
  const bdc = () => (G.__K.gateway as any[]).filter((r) => String(r.connector).startsWith("batchdata")).length
  fresh()
  const wanted = ["propertyType", "bedrooms", "bathrooms", "squareFeet", "yearBuilt", "lastSaleDate", "ownerOccupied", "estimatedValue", "mortgageBalance", "equityPercent"]
  const a1 = await pc.requestPropertyFacts({ brokerageId: B1, address: "700 Record St, Austin, TX 78701", wanted, systemSource: "w157k" })
  check("W157-27 POSITIVE the redundant property-facts purpose GOES TO RentCast's record: ONE request on a cache miss, the facts come back, ZERO to the dormant BatchData", rc() === 1 && bdc() === 0 && a1.provider === "rentcast" && a1.facts?.bedrooms === 3 && a1.facts?.ownerOccupied === true && a1.notAvailable === null, { rc: rc(), bd: bdc(), a1 })
  check("…the fields only the dormant dataset had (mortgage, equity) and the separate valuation are listed as NOT AVAILABLE with a reason — never blank-as-zero, never a guess", ["estimatedValue", "mortgageBalance", "equityPercent"].every((f) => a1.unavailable.some((u: any) => u.field === f && /not available|separate valuation/.test(u.reason))) && !("mortgageBalance" in (a1.facts ?? {})), a1.unavailable)
  check("…and the chooser's receipt shows the nine checks were asked (tenant, quota and budget passed; RentCast bought)", a1.decision?.stage === "buy" && a1.decision.buy[0]?.provider === "rentcast" && a1.decision.checks.find((c: any) => c.check === "same_tenant_subject")?.verdict === "pass")
  const a2 = await pc.requestPropertyFacts({ brokerageId: B2, address: "700 Record St, Austin, TX 78701", wanted, systemSource: "w157k" })
  check("W157-27 a second ask for the same address (another tenant — a public property fact) costs ZERO additional requests (the shared cache first)", rc() === 1 && a2.facts?.bedrooms === 3, rc())
  const held = await pc.requestPropertyFacts({ brokerageId: B1, address: "701 Record St, Austin, TX 78701", wanted }, { eligibility: async () => ({ eligible: false, overBudget: true, reason: "budget_exhausted" }) })
  const noTenant = await pc.requestPropertyFacts({ brokerageId: null, address: "702 Record St, Austin, TX 78701", wanted })
  check("the plain sentence is kept ONLY for a chooser refusal (over budget, no tenant): zero requests, no provider name", rc() === 1 && held.notAvailable && noTenant.notAvailable && PLAIN(held.notAvailable) && held.decision?.failedCheck === "quota", { held: held.notAvailable, failed: held.decision?.failedCheck })

  // The door, driven end to end: lead intelligence's property-intelligence action (the cron actor; the territory read stubbed by data).
  process.env.CRON_SECRET = "w157k-fixture-secret"
  const li = await safe(() => load("app/actions/lead-intelligence.ts"))
  if ("threw" in (li as any)) { check("lead intelligence loads", false, li); return }
  const door = await safe(() => (li as any).enrichPropertyIntelligence({ address: "703 Record St", city: "Austin", state: "TX", zip: "78701" }, { internalSecret: "w157k-fixture-secret", brokerageId: B1 }))
  const row = ((G.__K.mem.tables.property_intelligence ?? []) as any[]).find((r) => r.property_address === "703 Record St")
  check("W157-27 POSITIVE the property-intelligence DOOR (driven): the person sees RentCast's facts, the row says where they came from, the estimated value is unknown (listed), BatchData is never asked", (door as any).success === true && row?.bedrooms === 3 && JSON.stringify(row?.data_sources) === JSON.stringify(["rentcast"]) && row?.estimated_value === null && (door as any).unavailable?.some((u: any) => u.field === "estimatedValue") && bdc() === 0 && rc() === 2, { door, row, rc: rc(), bd: bdc() })
  const liSrc = stripComments(raw("app/actions/lead-intelligence.ts"))
  const body = (name: string) => { const i = liSrc.indexOf(`function ${name}(`); return i < 0 ? "" : liSrc.slice(i, liSrc.indexOf("\nasync function ", i + 10) > -1 ? liSrc.indexOf("\nasync function ", i + 10) : i + 6000) }
  check("the ownership and behaviour doors ask requestPropertyFacts and no BatchData address lookup remains in the file (stripped source)", /requestPropertyFacts\(/.test(body("enrichWithPropertyOwnership")) && /mortgage_data: \{ available: false/.test(body("enrichWithPropertyOwnership")) && (liSrc.match(/requestPropertyFacts\(/g) ?? []).length >= 3 && !/searchByAddress\(|searchByName\(|new BatchDataClient\(/.test(liSrc), { calls: (liSrc.match(/requestPropertyFacts\(/g) ?? []).length })

  // ONE CHARGE ACROSS INSTANCES FOR RENTCAST: two SEPARATE module instances of lib/property/rentcast.ts (own in-memory cache and own
  // in-process join), one shared in-memory database (the action ledger + the shared provider-payload cache).
  fresh()
  const r1 = await import(`${pathToFileURL(join(ROOT, "lib/property/rentcast.ts")).href}?inst=1`)
  const r2 = await import(`${pathToFileURL(join(ROOT, "lib/property/rentcast.ts")).href}?inst=2`)
  const [x1, x2] = await Promise.all([r1.getRentcastPropertyDetailWithOutcome({ brokerageId: B1, address: "800 Twin St, Austin, TX 78701" }), r2.getRentcastPropertyDetailWithOutcome({ brokerageId: B2, address: "800 Twin St, Austin, TX 78701" })])
  check("W157-27 NEGATIVE two INSTANCES reading the same address at the same instant → ONE RentCast request; the other finds the claim and reads the shared cache", r1 !== r2 && rc() === 1 && x1.detail?.bedrooms === 3 && x2.detail?.bedrooms === 3, { rc: rc(), x1: x1.outcome, x2: x2.outcome })
  const claims = ((G.__K.mem.tables.agent_action_ledger ?? []) as any[]).filter((r) => r.action === "property.rentcast.read")
  check("…the claim sits on agent_action_ledger (one row, platform-scoped key, settled executed at the request price)", claims.length === 1 && /^paid_lookup:platform:rentcast:property_record:/.test(claims[0].idempotency_key) && claims[0].status === "executed", claims.map((c) => [c.idempotency_key, c.status]))
  await r2.getRentcastPropertyDetailWithOutcome({ brokerageId: B2, address: "801 Other St, Austin, TX 78701" })
  check("POSITIVE CONTROL: another address is one more request", rc() === 2, rc())

  // THE WINDOW EDGE (both providers): a receipt from the PREVIOUS key window that is still inside the currentness counts as bought.
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  const subj = { firstName: "Eve", lastName: "Owner", address: "1 Main St", city: "Austin", state: "TX", zip: "78701" }
  const cur = rail.paidLookupKey({ brokerageId: B1, provider: "versium", purpose: "contact_append:email", subject: subj, windowDays: 180 })
  const prev = String(cur).replace(/:w(\d+)$/, (_m: string, n: string) => `:w${Number(n) - 1}`)
  // Wave 159 (lane QD): the tenant carries a priced plan tier — a paid purchase needs an approved cap.
  const seedPrev = (ageDays: number) => { fresh(); (G.__K.mem.tables as any).brokerages = [{ id: B1, plan_tier: "brokerage" }]; (G.__K.mem.tables.agent_action_ledger as any[]).push({ id: u("9", 1), brokerage_id: B1, action: "enrichment.versium.contact_append", idempotency_key: prev, status: "executed", settled_at: daysAgo(ageDays), created_at: daysAgo(ageDays) }) }
  let vcalls = 0
  const vcall = async (output: string) => { vcalls++; return { ok: true, status: 200, data: { versium: { match_counts: { [output]: 1 }, results: [{ "Email Address": "eve@example.com" }] } } } }
  const vdeps = { call: vcall as any, meter: async () => undefined, checkBudget: async () => ({ allowed: true }), allocationPolicy: async () => ({ enrichment_max_usd_per_decision: 10 }), providerHealth: async () => ({ state: "healthy", routeAround: false, reason: "fixture" }), highValueEnvelope: async () => ({ allowed: false, reason: "fixture" }) }
  seedPrev(3)
  const edge = await rail.runVersiumContactLeg({ brokerageId: B1, stage: "lead", identity: subj, hasEmail: false, hasPhone: false, systemSource: "w157k" }, vdeps)
  check("W157-27 the window edge: a person bought 3 days ago under the PREVIOUS window's key is not bought again in this window (the currentness decides, not the calendar bucket)", vcalls === 0 && /already_bought/.test(edge.skipped ?? ""), edge.skipped)
  seedPrev(400)
  await rail.runVersiumContactLeg({ brokerageId: B1, stage: "lead", identity: subj, hasEmail: false, hasPhone: false, systemSource: "w157k" }, vdeps)
  check("POSITIVE CONTROL: a previous-window receipt OLDER than the currentness does not block a fresh purchase", vcalls === 1, vcalls)
  fresh()
  ;(G.__K.mem.tables.agent_action_ledger as any[]).push({ id: u("9", 2), brokerage_id: B1, action: "property.rentcast.read", idempotency_key: "paid_lookup:platform:rentcast:property_record:abcd:w41", status: "executed", settled_at: daysAgo(2), created_at: daysAgo(2) })
  check("…the same rule for RentCast's claim key (priorWindowReceiptCurrent, the cache's 30-day currentness)", (await rail.priorWindowReceiptCurrent("paid_lookup:platform:rentcast:property_record:abcd:w42", 30)) === true && (await rail.priorWindowReceiptCurrent("paid_lookup:platform:rentcast:property_record:abcd:w42", 1)) === false)
}

// ═══ §G ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionG() {
  section("§G the decision table — at most five opportunities, each with source, right, cost and destination implemented")
  const doc = raw("docs/operations/WAVE157-OPPORTUNITY-DECISIONS.md")
  check("docs/operations/WAVE157-OPPORTUNITY-DECISIONS.md exists", doc.length > 0)
  const table = doc.split("\n").filter((l) => /^\|\s*O\d\s*\|/.test(l))
  check("at most five implemented opportunity rows (O1…O5)", table.length >= 1 && table.length <= 5, table.length)
  const symbols = [...doc.matchAll(/`([\w./-]+\.tsx?)\s+([A-Za-z_][\w]*)`/g)].map((m) => ({ file: m[1], sym: m[2] }))
  const missing = symbols.filter((s) => !new RegExp(`\\b${s.sym}\\b`).test(stripComments(raw(s.file))))
  check(`every code reference in the table names a symbol that exists in its file (${symbols.length} references; no dummy code)`, symbols.length >= 5 && missing.length === 0, missing)
  check("POSITIVE CONTROL: the reference test fails for an invented symbol", !/\bnoSuchSymbolW157\b/.test(stripComments(raw("lib/ai-isa/property-lookup-rail.ts"))))
  check("ideas without source access are marked RESEARCH ONLY", /RESEARCH ONLY/.test(doc))
}

async function main() {
  for (const [name, f] of [["A", sectionA], ["B", sectionB], ["C", sectionC], ["D", sectionD], ["E", sectionE], ["F", sectionF], ["H", sectionH], ["G", sectionG]] as const) {
    try { await f() } catch (e) { check(`§${name} ran without throwing`, false, e instanceof Error ? `${e.message}\n${e.stack?.split("\n").slice(1, 4).join(" | ")}` : String(e)) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_K_PASS" : "WAVE157_K_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log("BLIND SPOTS: the cross-process claim covers the Versium append (RentCast joins in-process; its cache is shared after a read completes); a window edge splits one subject into two windows; the BatchData transport's 11 real-call importers are decided at the one key release (census), not each driven; the baseline view cannot tell zero-filled rows; reels / plan items / direct mail are 'not measured'. SIMULATED: in-memory database, counted seams, no provider, model or send.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
