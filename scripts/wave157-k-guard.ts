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
 * §B  W157-27 ONE CHARGED REQUEST PER SUBJECT — concurrent Versium appends for one person collapse to one call and one booking
 *     (positive control: two people → two calls). Canary: a cached sold comp costs 0 additional queries (requestPropertyComparables).
 * §C  W157-27 / D04 NO DORMANT PROVIDER AT ANY DOOR — the PeopleData transport makes ZERO requests while the platform account is dormant
 *     (positive control + parity: activation flipped IN THE TEST ONLY → the same call goes out and the unique profile returns); every
 *     PeopleData door reaches only that transport (stripped-source census, positive control); the ONE BatchData gate refuses every
 *     billed platform purpose (DNC, the unique compliance scrub, is kept); the valuation backup skips the dormant BatchData.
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
 * BLIND SPOTS (published): chargedSingleFlight and RentCast's single-flight are process-local (separate serverless instances can each
 * buy once); the BatchData census counts importers of the transport that do not pass the gate (scraper-lane / registry files) and
 * prints them — they are not driven here; DNC scrubs still reach the dormant BatchData account (a compliance capability no other
 * provider sells — owner decision); the winner's rate comes from social_engagement_tracking while the baseline view aggregates
 * social_media_analytics (two tables of the tenant's own measurement); newsletter / video / blog deliveries are not counted as delivered.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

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
  "lib/agentic-os/connector-gateway.ts": "export async function callConnector(req){ globalThis.__K.gateway.push(req); await new Promise((r) => setTimeout(r, 5)); if (req.connector === 'peopledata') return { ok: true, status: 200, data: { status: 'valid' }, error: null }; return { ok: true, status: 200, data: { price: 400000, priceRangeLow: 380000, priceRangeHigh: 420000, comparables: [{ formattedAddress: '1 Comp St', price: 395000, squareFootage: 1800, bedrooms: 3, bathrooms: 2, removedDate: '2026-10-01', distance: 0.3, correlation: 0.95 }] }, error: null } }; export async function loadProviderHealth(){ return { state: 'healthy', routeAround: false, reason: 'fixture' } }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(e){ globalThis.__K.usage.push(e); return { success: true } }",
  "lib/vendor-governance/meter-vendor.ts": "export async function meterVendorSpend(m){ globalThis.__K.usage.push(m); return true }",
}
// The chooser itself is REAL; the test may flip a provider's activation (and only in the test) to prove the parity of a held door.
OVERRIDE["lib/ai-isa/property-lookup-rail.ts"] = `import * as __r from ${JSON.stringify(realUrl("lib/ai-isa/property-lookup-rail.ts"))}; export function decidePrePull(n){ const f = globalThis.__K.flip; return __r.decidePrePull(f ? { ...n, activation: { ...(n.activation ?? __r.PROVIDER_ACTIVATION), ...f } } : n) }`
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
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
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
  const dormant = rail.decidePrePull({ capability: "person_profile", materialFields: ["profile"], providers: ["peopledata"], ...ok })
  check("W157-27 NEGATIVE a dormant platform provider (PeopleData) → held at the account step", dormant.stage === "held" && dormant.failedCheck === "account_owner", dormant)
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
  section("§B W157-27 — one charged request per subject; a cached sold comp costs nothing")
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  let calls = 0
  const booked: any[] = []
  const call = async (output: string) => { calls++; await new Promise((r) => setTimeout(r, 15)); return { ok: true, status: 200, data: { versium: { match_counts: { [output]: 1 }, results: [{ "Email Address": "owner@example.com" }] } } } }
  const deps = { call: call as any, meter: async (m: any) => { booked.push(m) }, checkBudget: async () => ({ allowed: true }), allocationPolicy: async () => ({ enrichment_max_usd_per_decision: 10 }), providerHealth: async () => ({ state: "healthy", routeAround: false, reason: "fixture" }), highValueEnvelope: async () => ({ allowed: false, reason: "fixture" }) }
  const req = (first: string) => ({ brokerageId: B1, stage: "lead" as const, identity: { firstName: first, lastName: "Owner", address: "1 Main St", city: "Austin", state: "TX", zip: "78701" }, hasEmail: false, hasPhone: false, systemSource: "w157k" })
  const [x, y] = await Promise.all([rail.runVersiumContactLeg(req("Ana"), deps), rail.runVersiumContactLeg(req("Ana"), deps)])
  check("W157-27 NEGATIVE two concurrent appends for ONE person → ONE Versium call and ONE booking (no duplicate paid call)", calls === 1 && booked.filter((b) => b.vendorName === "versium").length === 1, { calls, booked: booked.length, x: x.skipped, y: y.skipped })
  check("…both callers get the answer; the joiner reports cost 0", x.emails.length === 1 && y.emails.length === 1 && Math.min(x.cost, y.cost) === 0)
  calls = 0; booked.length = 0
  await Promise.all([rail.runVersiumContactLeg(req("Ana"), deps), rail.runVersiumContactLeg(req("Bea"), deps)])
  check("POSITIVE CONTROL: two different people → two calls", calls === 2, calls)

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
async function sectionC() {
  section("§C W157-27 / D04 — no dormant provider is reached at any door; unique capabilities are kept behind the hold")
  const pdl = await load("lib/external/peopledata-client.ts")
  G.__K.pdl = []; G.__K.gateway = []; G.__K.flip = null
  const held = await safe(() => pdl.skipTraceWithPeopleData({ name: "Ana Owner", email: "ana@example.com" }))
  check("W157-27 NEGATIVE the dormant platform PeopleData makes ZERO requests at its transport, and the door is told why (never a fabricated 'no match')", G.__K.pdl.length === 0 && "threw" in (held as any) && /held/i.test((held as any).threw), { calls: G.__K.pdl.length, held })
  const v = await safe(() => pdl.validateEmailViaPeopleData("ana@example.com"))
  check("W157-27 NEGATIVE the email-validation door makes zero requests and books $0", (G.__K.gateway as any[]).filter((r) => r.connector === "peopledata").length === 0 && (v as any).data === null && (v as any).cost === 0 && typeof (v as any).held === "string", v)
  G.__K.flip = { peopledata: { state: "active" } }
  const live = await safe(() => pdl.skipTraceWithPeopleData({ name: "Ana Owner", email: "ana@example.com" }))
  const v2 = await safe(() => pdl.validateEmailViaPeopleData("ana@example.com"))
  G.__K.flip = null
  check("POSITIVE CONTROL + PARITY: activation flipped IN THE TEST ONLY → the same door makes one request and returns PeopleData's unique employment profile", G.__K.pdl.length === 1 && (live as any).data?.currentEmployer === "Acme Fixtures", { calls: G.__K.pdl.length, live })
  check("…and email validation goes out once", (G.__K.gateway as any[]).filter((r) => r.connector === "peopledata").length === 1 && (v2 as any).data?.status === "valid", v2)

  // Door census: every PeopleData door reaches only the gated transport.
  const files: string[] = []
  const walk = (dir: string) => { const p = join(ROOT, dir); if (!existsSync(p)) return; for (const e of readdirSync(p, { withFileTypes: true })) { if (e.name === "node_modules" || e.name.startsWith(".")) continue; const rel = `${dir}/${e.name}`; if (e.isDirectory()) walk(rel); else if (/\.(ts|tsx)$/.test(e.name)) files.push(rel) } }
  walk("app"); walk("lib")
  const SDK = /from\s+["']@\/lib\/providers\/peopledata\/client["']|import\(\s*["']@\/lib\/providers\/peopledata\/client["']\s*\)/
  const sdkImporters = files.filter((f) => SDK.test(stripComments(raw(f)))).sort()
  check("the PeopleData SDK adapter is reached ONLY through the gated transport (lib/external/peopledata-client.ts)", JSON.stringify(sdkImporters) === JSON.stringify(["lib/external/peopledata-client.ts"]), sdkImporters)
  check("POSITIVE CONTROL: the census recognises a direct SDK import in a fixture", SDK.test(`const { enrichPerson } = await import("@/lib/providers/peopledata/client")`))
  const DOOR = /\bskipTraceWithPeopleData\b|\bPeopleDataClient\b|\bvalidateEmailViaPeopleData\b/
  const doors = files.filter((f) => f !== "lib/external/peopledata-client.ts" && DOOR.test(stripComments(raw(f))))
  const transport = stripComments(raw("lib/external/peopledata-client.ts"))
  const gatedBeforeKey = (fn: string, sink: string) => { const body = transport.slice(transport.indexOf(`export async function ${fn}(`)); const g = body.indexOf("peopleDataHold("), k = body.indexOf(sink); return g > -1 && k > -1 && g < k }
  check(`every PeopleData door (${doors.length} files: quick actions, deal investigator, contact enrichment, validation, re-scrape, MCP, drains …) ends at a transport that asks the chooser BEFORE the platform key is used`, doors.length > 0 && gatedBeforeKey("skipTraceWithPeopleData", "enrichPerson(PEOPLEDATA_API_KEY") && gatedBeforeKey("validateEmailViaPeopleData", "callConnector"), { doors })
  check("POSITIVE CONTROL: the ordering test fails on a fixture that uses the key first", (() => { const fx = "export async function f(){ enrichPerson(PEOPLEDATA_API_KEY); peopleDataHold() }"; return !(fx.indexOf("peopleDataHold(") < fx.indexOf("enrichPerson(PEOPLEDATA_API_KEY")) })())

  // BatchData — the ONE gate.
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  const permissive = { batchDataTier: "lean", batchDataOptedIn: true }
  const acq = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "acquisition" }, { policy: permissive })
  const st = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "skip_trace" }, { policy: permissive })
  const val = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "valuation", afterRentcastMiss: "no_record" }, { policy: permissive })
  check("W157-27 NEGATIVE the ONE BatchData gate refuses every billed platform purpose while the account is dormant (acquisition incl. the drain's property-dataset step, skip trace, valuation backup)", !acq.allowed && !st.allowed && !val.allowed && /dormant/.test(acq.reason), { acq, st, val })
  const dnc = await rail.resolveBatchDataAccess({ purpose: "dnc" })
  check("the DNC / TCPA scrub — a compliance capability only BatchData sells — is KEPT (never refused by a spend or license policy)", dnc.allowed === true)
  const lic = await rail.resolveBatchDataAccess({ brokerageId: B1, purpose: "acquisition" }, { policy: permissive, activation: { batchdata: { state: "active" } } })
  check("POSITIVE CONTROL: once licensed, the same gate admits the acquisition pull", lic.allowed === true, lic)
  const orch = stripComments(raw("lib/lead-pipeline/enrichment-orchestrator.ts"))
  check("the drain's property-dataset step asks that gate (purpose acquisition) before its BatchData request", orch.indexOf("resolveBatchDataAccess({ brokerageId, purpose: 'acquisition' })") > -1 && orch.indexOf("resolveBatchDataAccess({ brokerageId, purpose: 'acquisition' })") < orch.indexOf("enrichPropertyDatasetsBatchData("))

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
  check("W157-27 NEGATIVE a failing RentCast does NOT fall over to the dormant BatchData — skipped with its license reason, zero requests", fetched === 0 && !dormantRun.providersTried.includes("batchdata") && dormantRun.skipped.some((s: any) => s.provider === "batchdata" && /license/.test(s.reason)), dormantRun)
  const licensedRun = await pc.requestPropertyValuation({ brokerageId: B1, address: "1 Main St, Austin, TX 78701" }, vdeps({ rentcast: { state: "active" }, batchdata: { state: "active" } }) as any)
  check("POSITIVE CONTROL (parity): licensed, the backup answers exactly as before", fetched === 1 && licensedRun.valuation?.source === "batchdata", licensedRun)

  // Published census: platform BatchData importers that do not pass the gate (scraper lane / registry) — counted, not driven.
  const BD = /from\s+["']@\/lib\/external\/batchdata-client["']|import\(\s*["']@\/lib\/external\/batchdata-client["']\s*\)/
  const bdImporters = files.filter((f) => BD.test(stripComments(raw(f))))
  const ungated = bdImporters.filter((f) => !/resolveBatchDataAccess\(/.test(stripComments(raw(f))))
  console.log(`  · census (published, not asserted): ${bdImporters.length} importers of the BatchData transport; ${ungated.length} do not call the gate themselves: ${ungated.join(", ")}`)
}

// ═══ §D ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const sources = (b: string) => [{ id: `sys-${b}`, brokerage_id: b, source_type: "manual", is_active: true, label: "system", source_config: { system_writer: "topic_intake" } }]
function winnerWorld(opts: { baseline?: boolean; refuseBaseline?: boolean } = {}) {
  const post = (id: string, b: string, over: Record<string, unknown> = {}) => ({ id, brokerage_id: b, user_id: b === B1 ? USER1 : USER2, agent_id: AG1, platform: "linkedin", post_type: "custom", content: "How do property taxes change after you buy a home? Here is what to expect in the first year.", status: "published", external_post_id: `ext-${id}`, published_at: daysAgo(5), created_at: daysAgo(6), post_brief: null, ...over })
  const eng = (id: string, b: string, inter: number, imp: number, at = daysAgo(1)) => ({ id: `e-${id}-${at}`, brokerage_id: b, social_post_id: id, likes_count: inter, comments_count: 0, shares_count: 0, impressions_count: imp, captured_at: at })
  const W = u("1", 1), N1 = u("1", 2), DRAFT = u("1", 3), UNACK = u("1", 4), OTHER = u("1", 5)
  G.__K.mem = memSupabase({
    social_posts: [post(W, B1), post(N1, B1, { content: "A short note on closing day checklists for buyers." }), post(DRAFT, B1, { status: "draft", external_post_id: null }), post(UNACK, B1, { external_post_id: null }), post(OTHER, B2)],
    social_engagement_tracking: [eng(W, B1, 10, 500, daysAgo(3)), eng(W, B1, 40, 500), eng(N1, B1, 5, 500), eng(DRAFT, B1, 900, 1000), eng(UNACK, B1, 900, 1000), eng(OTHER, B2, 900, 1000)],
    social_post_baselines_28d: opts.baseline === false ? [] : [{ brokerage_id: B1, platform: "linkedin", post_type: "custom", posts_measured: 8, engagement_rate: "0.02" }, { brokerage_id: B2, platform: "linkedin", post_type: "custom", posts_measured: 8, engagement_rate: "0.5" }],
    content_topic_sources: [...sources(B1), ...sources(B2)],
    content_topic_bank: [],
  }, opts.refuseBaseline ? { refuse: { social_post_baselines_28d: "permission denied (fixture)" } } : {})
  return { W, N1, DRAFT, UNACK, OTHER }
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
  check("W157-26 POSITIVE one winner (its LATEST capture 40/500 = 0.08 vs the tenant's 0.02 baseline) is filed as ONE own_content_winner topic with its measurement and its author as brand owner", r.status === "measured" && r.winners === 1 && filed.length === 1 && filed[0].raw_data?.own_performance?.source_post_id === ids.W && filed[0].raw_data?.brand_owner_user_id === USER1, { r, filed: filed.map((t) => t.raw_data?.own_performance) })
  const v = (id: string) => r.verdicts.find((x: any) => x.postId === id)
  check("W157-26 NEGATIVE a draft and a 'published' post without a provider acknowledgement are never delivered, so never winners, whatever their counts", !v(ids.DRAFT) && !v(ids.UNACK) && r.deliveredPosts === 2, r.verdicts)
  check("W157-26 NEGATIVE another tenant's post is never read (tenant-pinned)", !v(ids.OTHER) && !topics.some((t) => t.brokerage_id === B2))
  check("the piece below its baseline is measured and not a winner", v(ids.N1)?.start === false)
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
  section("§F W157-26 — data follows outcomes: delivery is the denominator; UNKNOWN before delivery")
  const ti = await load("lib/content-intel/topic-intelligence.ts")
  const P1 = u("4", 1), P2 = u("4", 2)
  const world = (deliveredOne: boolean) => {
    G.__K.mem = memSupabase({
      lead_scraping_markets: [], content_topic_bank: [],
      vendor_usage_tracking: [
        { id: "v1", brokerage_id: B1, vendor_name: "exa", total_cost: 1.5, created_at: daysAgo(2), request_metadata: { system_source: "local_intel" } },
        { id: "v2", brokerage_id: B1, vendor_name: "exa", total_cost: 0.5, created_at: daysAgo(3), request_metadata: { system_source: "local_intel" } },
        { id: "v3", brokerage_id: B1, vendor_name: "exa", total_cost: 0, created_at: daysAgo(3), request_metadata: { system_source: "local_intel" } },
        { id: "v4", brokerage_id: B2, vendor_name: "exa", total_cost: 9, created_at: daysAgo(3), request_metadata: { system_source: "local_intel" } },
      ],
      content_topic_uses: [{ id: "c1", brokerage_id: B1, topic_id: "t1", asset_type: "social_post", asset_id: P1, used_at: daysAgo(2) }, { id: "c2", brokerage_id: B1, topic_id: "t2", asset_type: "social_post", asset_id: P2, used_at: daysAgo(2) }],
      social_posts: [{ id: P1, brokerage_id: B1, status: deliveredOne ? "published" : "draft", external_post_id: deliveredOne ? "ext-1" : null }, { id: P2, brokerage_id: B1, status: "published", external_post_id: null }],
    })
  }
  world(false)
  const before = await ti.buildTerritoryIntelligenceBrief(G.__K.mem, B1, { now: NOW, includeCost: true })
  check("W157-26 NEGATIVE before delivery evidence exists the topic ROI reader reports cost per DELIVERED asset as UNKNOWN (two drafts / unacknowledged posts are not outcomes)", before.cost?.costPerDeliveredAsset === null && before.cost?.deliveredAssets === 0 && before.cost?.spendUsd === 2, before.cost)
  world(true)
  const after = await ti.buildTerritoryIntelligenceBrief(G.__K.mem, B1, { now: NOW, includeCost: true })
  check("POSITIVE CONTROL: one provider-acknowledged post → cost per delivered asset = $2.00 (spend ÷ 1)", after.cost?.deliveredAssets === 1 && after.cost?.costPerDeliveredAsset === 2, after.cost)
  check("attribution per source counts CHARGED calls only (a $0 booking and another tenant's spend are not charged calls of this tenant)", JSON.stringify(after.cost?.bySource) === JSON.stringify([{ vendor: "exa", chargedCalls: 2, spendUsd: 2 }]), after.cost?.bySource)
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
  for (const [name, f] of [["A", sectionA], ["B", sectionB], ["C", sectionC], ["D", sectionD], ["E", sectionE], ["F", sectionF], ["G", sectionG]] as const) {
    try { await f() } catch (e) { check(`§${name} ran without throwing`, false, e instanceof Error ? `${e.message}\n${e.stack?.split("\n").slice(1, 4).join(" | ")}` : String(e)) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_K_PASS" : "WAVE157_K_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log("BLIND SPOTS: single-flight is process-local; the BatchData census of non-gate importers is printed, not driven; DNC still reaches the dormant BatchData account (unique compliance capability — owner decision); the winner rate (social_engagement_tracking) and the baseline view (social_media_analytics) are two tenant-owned measurements; newsletter / video / blog deliveries are not counted as delivered. SIMULATED: in-memory database, counted seams, no provider, model or send.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
