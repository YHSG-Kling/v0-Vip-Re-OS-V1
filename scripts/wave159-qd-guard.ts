#!/usr/bin/env tsx
/**
 * scripts/wave159-qd-guard.ts — WAVE 159, round QZ, lane QD. P20 SOURCE SELECTION (Versium → Datafiniti by owner order, measured
 * on capability and cost, with budget, fallback and concurrent de-duplication controls) and THE PROSPECT FUNNEL'S ARTIFACT CHOICE
 * (guide / pricing page / video / consultation / letter, chosen per prospect from permission and stated needs, with the alternate
 * follow-on after a reply or a delivery failure).
 *
 * Owner: "P20, datafiniti is the second since i believe the cost is less than batchdata and peopeldata. the p20 record sourcing is
 * what i was talking about and I thought we built that.? also p20 media artifact choice and prospect-funnel content."
 *
 * Gates: QZ13 (P20 source selection), QZ14 (real source → RawData → Lead → ISA → Contact; artifact and funnel choice from
 * permission and needs, else an alternative or a hold), RA08 (event-driven channel and artifact choice with the alternate follow-on).
 * Eval cases: EV-SPEND-01..03, EV-BIAS-01..02, EV-FACT-01..03.
 *
 * Drives the REAL product doors on scripts/in-memory-supabase.ts:
 *   lib/ai-isa/property-lookup-rail.ts — CONTACT_PROVIDER_ROUTES, routeCapability, resolveContactProviderRoute, decidePrePull,
 *     isPlatformProviderLicensed, decidePlatformProviderUse, rankContactRouteByMeasuredYield, runVersiumContactLeg (with the REAL
 *     budget gate and the REAL paid-egress reservation over the REAL action ledger — two module instances for the cross-instance case);
 *   lib/video/situation-artifact-choice.ts chooseSituationArtifact (kind prospect_followup);
 *   lib/platform/growth-funnel.ts prospectStatedNeeds + composeProspectArtifactTouch (+ the old pair, composeProspectOutreach / Nudge);
 *   lib/platform/prospect-followup.ts runProspectFollowupSweep → lib/providers/dispatch.ts dispatchPlatformEmail (every gate) →
 *     the provider seam (a counter that answers success, a permanent bounce, or a transient outage);
 *   lib/lead-pipeline/pipeline-processor.ts processRawRecord → lib/lead-pipeline/enrichment-orchestrator.ts processEnrichmentQueue →
 *     lib/contact-promotion/promote-lead-to-contact.ts promoteLeadToContactService (the replay; the ISA's qualification verdict is
 *     SET on the lead — the model step is not driven).
 * Seams (registerHooks — never a patched product file): the service / cookie client → the in-memory world; the raw e-mail sender,
 * the Versium transport (appendVersiumContact / appendVersiumDemographics — a counter that answers a SIMULATED match), the
 * PeopleData transport, the connector gateway, the model router and the meter → counters; the two legal-approval reads → a value
 * this guard sets for the readiness read; server-only / next/*; fetch throws (no network, no provider, no model, no database).
 *
 * RED AT BASE: W159QD_ROOT=<base tree>. Renders: W159QD_RENDERS (default: the OS temp dir) — never inside the repo.
 * Ends `N passed, M failed`, then WAVE159_QD_PASS / WAVE159_QD_FAIL, then BLIND SPOTS.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QD_ROOT || process.cwd()
const RENDERS = process.env.W159QD_RENDERS || join(tmpdir(), "wave159-qd-renders")
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── the seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
process.env.SECRETS_ENCRYPTION_KEY = "qd159qd159qd159qd159qd159qd159qd159qd159qd159qd159qd159qd159qd159q" // a TEST key, this process only
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
process.env.NEXT_PUBLIC_APP_URL = "https://growth.example.test"
process.env.VERSIUM_API_KEY = "fixture-not-a-key" // the transport below is a counter; no request is made
for (const k of ["SENDGRID_API_KEY", "SENDGRID_FROM_EMAIL", "VERCEL_ENV", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "LOB_API_KEY", "PEOPLEDATA_API_KEY", "DATAFINITI_API_KEY", "BATCHDATA_API_KEY"]) delete process.env[k]
const G = globalThis as any
G.__QD = { mem: null as MemClient | null, rawSent: [] as Row[], versium: [] as Row[], versiumAnswer: "owner@guard-mail.test" as string | null, pdl: [] as Row[], gateway: [] as Row[], models: 0, metered: [] as Row[], wording: null, notice: null }
G.fetch = async () => { throw new Error("no network in the QD guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes — fatal to nothing */ })

const id = () => randomUUID()
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const viaReal = (p: string, body: string) => `import * as R from ${JSON.stringify(realUrl(p))}; ${body}`
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__QD.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__QD.mem }; export async function createServerClient(){ return globalThis.__QD.mem }",
  "lib/providers/messaging/index.ts": "export async function sendEmail(p){ globalThis.__QD.rawSent.push(p); return { success: true, provider: 'sendgrid', providerMessageId: 'raw-' + globalThis.__QD.rawSent.length } }; export async function sendSMS(p){ globalThis.__QD.rawSent.push({ ...p, sms: true }); return { success: false, error: 'no sms in the QD guard' } }",
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return { success: true } }",
  "lib/kernel/manager-signals.ts": "export async function publishManagerSignal(){ return { success: true } }",
  "lib/identity/get-agent-context.ts": "export async function getAgentContext(){ throw new Error('no session in the QD guard') }",
  // The Versium TRANSPORT (SIMULATED): the rail's own leg, budget gate, reservation and ledger run for real above it.
  "lib/external/versium-client.ts": "export function isVersiumConfigured(){ return true }; export async function appendVersiumContact(identity, outputs){ const G = globalThis.__QD; G.versium.push({ identity, outputs }); await new Promise((r) => setTimeout(r, 15)); const e = G.versiumAnswer; return e ? { emails: [e], phones: [], matched: true, cost: 0.05 * outputs.length, credits: outputs.length, provenance: { email: { source: 'versium', capability: 'person.enrich_contact', retrievedAt: new Date().toISOString(), matchConfidence: 'individual' } } } : { emails: [], phones: [], matched: false, cost: 0, credits: 0, provenance: {} } }; export async function appendVersiumDemographics(){ return { profile: null, categories: [], provenance: null, creditsByCategory: {}, cost: 0, skipped: 'nothing_to_buy' } }",
  "lib/providers/peopledata/client.ts": "export async function enrichPerson(_k, q){ globalThis.__QD.pdl.push(q); return { ok: false, status: 404, data: null, error: 'counting seam — no match' } }",
  "lib/agentic-os/connector-gateway.ts": "export async function callConnector(req){ globalThis.__QD.gateway.push(req); return { ok: false, status: 0, data: null, error: 'counting seam — no network' } }",
  "lib/ai/models.ts": "export async function generateObjectRouted(){ globalThis.__QD.models++; throw new Error('counting seam — no model call') }; export async function generateTextRouted(){ globalThis.__QD.models++; throw new Error('counting seam — no model call') }",
  "lib/vendor-governance/meter-vendor.ts": "export async function meterVendorSpend(m){ globalThis.__QD.metered.push(m); return true }",
  // the two legal-approval reads: a value this guard sets for one readiness read, otherwise the REAL read on the in-memory world
  "lib/kernel/compliance/require-contact-consent.ts": viaReal("lib/kernel/compliance/require-contact-consent.ts", "export async function resolveConsentWordingActivation(...a){ return globalThis.__QD.wording ?? R.resolveConsentWordingActivation(...a) }"),
  "lib/privacy/privacy-notice-evidence.ts": viaReal("lib/privacy/privacy-notice-evidence.ts", "export async function resolveActivePrivacyNotice(...a){ return globalThis.__QD.notice ?? R.resolveActivePrivacyNotice(...a) }"),
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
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
    if (ov && existsSync(join(ROOT, ov))) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const load = async (p: string, q = ""): Promise<any> => { const f = join(ROOT, p); if (!existsSync(f)) return {}; try { return await import(pathToFileURL(f).href + q) } catch (e) { console.log(`  · could not load ${p}: ${(e as Error).message.slice(0, 200)}`); return {} } }
const REAL = { warn: console.warn, error: console.error, log: console.log, info: console.info }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  if (process.env.W159QD_DEBUG) return fn()
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log; console.info = REAL.info }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const rows = (m: MemClient, t: string) => (m.tables[t] ?? []) as Row[]
/** Plain English: no snake_case key and no UUID reaches a person. */
const CODE_TOKEN = /\b[a-z]+_[a-z0-9_]+\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/
const renders: Record<string, unknown> = {}

// A run-derived clock: every age below is relative to it (no calendar date is a fixture).
const NOW = new Date()
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const H = 3_600_000, D = 24 * H
const POSTAL = "100 Main Street, Suite 5, Austin, TX 78701"
const ACTIVE_OPT_IN = { marketing_consent: { given: true, key: "platform_marketing_email_opt_in", version: "v1", activation_state: "active", channels: ["email"] } }
const LAWFUL_ADDRESS = { business_mailing_address: { line1: "200 Oak Avenue", city: "Austin", state: "TX", zip: "78702", source: "public_license_record" } }
const READY_ENV = { SENDGRID_API_KEY: "SG.qd-test-only", SENDGRID_FROM_EMAIL: "growth@vipagents.ai", NEXT_PUBLIC_APP_URL: "https://growth.example.test", VERCEL_ENV: "production" }

async function main() {
  console.log(`  root: ${ROOT}`)
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  const CH = await load("lib/video/situation-artifact-choice.ts")
  const GF = await load("lib/platform/growth-funnel.ts")
  const LOOP = await load("lib/platform/platform-marketing-loop.ts")
  const BRAND = await load("lib/platform/product-brand.ts")
  const FOLLOW = await load("lib/platform/prospect-followup.ts")
  const fn = (mod: any, name: string) => (mod && typeof mod[name] === "function" ? mod[name] : null)

  // ═══ §A QZ13 — the route: Versium → Datafiniti (owner order) → BatchData / PeopleData; Datafiniti skipped by construction ═══
  section("§A QZ13 — P20 source selection: owner order, Datafiniti second and skipped with its reason while licensing is pending")
  // The one pending-licensing reason (absent at base: a sentinel no reason can equal, so an absent export never matches an absent skip).
  const PENDING: string = typeof rail.PENDING_RIGHTS_SKIP_REASON === "string" ? rail.PENDING_RIGHTS_SKIP_REASON : "\u0000absent at this tree"
  const routeOf = (cap: string) => ((rail.CONTACT_PROVIDER_ROUTES?.[cap] ?? []) as Row[]).map((e) => e.provider).join(">")
  check("QZ13 POSITIVE (red at base) both contact routes read cache/first-party → Versium → Datafiniti → BatchData → PeopleData in the ONE route table",
    routeOf("owner_contact") === "versium>datafiniti>batchdata>peopledata" && routeOf("reverse_contact") === "versium>datafiniti>batchdata>peopledata", { owner: routeOf("owner_contact"), reverse: routeOf("reverse_contact") })
  const dfRow = ((rail.CONTACT_PROVIDER_ROUTES?.owner_contact ?? []) as Row[]).find((e) => e.provider === "datafiniti")
  check("QZ13 Datafiniti's route price is UNPUBLISHED (null — docs.datafiniti.co prices in credits only), never a guessed dollar figure; Versium's is the published $0.05 per match credit (versium.com/pricing)",
    !!dfRow && dfRow.unitCostUsd === null && ((rail.CONTACT_PROVIDER_ROUTES?.owner_contact ?? []) as Row[]).find((e) => e.provider === "versium")?.unitCostUsd === 0.05, { dfRow })
  const ADDR = { hasName: true, hasPropertyAddress: true, hasEmailOrPhone: false, hasProfileUrl: false, hasLocation: true }
  const today = fn(rail, "resolveContactProviderRoute")?.(ADDR)
  const dfSkip = (today?.skipped ?? []).find((s: Row) => s.provider === "datafiniti")
  check("EV-SPEND-03 POSITIVE (red at base) the default order is walked with Datafiniti RECORDED as skipped, with the one pending-licensing reason — nothing is called — and the route's own sentence says so",
    !!today && today.providers.join(">") === "versium>batchdata>peopledata" && dfSkip?.reason === PENDING && /Datafiniti \(second by owner order\) skipped/.test(today.reason), { providers: today?.providers, skipped: today?.skipped, reason: today?.reason })
  const licensed = fn(rail, "resolveContactProviderRoute")?.(ADDR, { datafiniti: { state: "active" } })
  check("QZ13 POSITIVE a SIMULATED license (the owner records the decision) puts Datafiniti SECOND, after Versium and before BatchData — the same router, no second list",
    !!licensed && licensed.providers.join(">") === "versium>datafiniti>batchdata>peopledata" && !(licensed.skipped ?? []).some((s: Row) => s.provider === "datafiniti"), licensed?.providers)
  const partial = fn(rail, "routeCapability")?.("owner_contact", {}, new Set(), { versium: { state: "active" } })
  const partialDf = (partial?.skipped ?? []).find((s: Row) => s.provider === "datafiniti")
  check("QZ13 NEGATIVE (red at base) a PARTIAL activation map that names only Versium never licenses Datafiniti by omission: it is skipped with the pending reason, never routed live",
    !!partial && !partial.providers.includes("datafiniti") && partialDf?.reason === PENDING, partial)
  check("QZ13 NEGATIVE …and the license readers agree: the same partial map is no license, and the platform-use decision refuses it",
    fn(rail, "isPlatformProviderLicensed")?.("datafiniti", { versium: { state: "active" } }) === false && fn(rail, "decidePlatformProviderUse")?.("datafiniti", "owner_contact", { versium: { state: "active" } })?.allowed === false)
  const unpricedPlan = fn(rail, "decidePrePull")?.({ capability: "owner_contact", materialFields: ["email"], providers: ["datafiniti"], activation: { datafiniti: { state: "active" } } })
  check("QZ13 NEGATIVE (red at base) an UNPRICED provider is never bought on an estimate, even licensed — the plan is held and says why",
    unpricedPlan?.stage === "held" && (unpricedPlan.buy ?? []).length === 0 && (unpricedPlan.reasons ?? []).some((r: string) => /datafiniti skipped — no published per-unit price/.test(r)), unpricedPlan)
  const pricedPlan = fn(rail, "decidePrePull")?.({ capability: "owner_contact", materialFields: ["email"], providers: ["datafiniti", "versium"], activation: { datafiniti: { state: "active" }, versium: { state: "active" } } })
  check("…POSITIVE CONTROL the same plan with a priced provider beside it buys that one (Versium), and still records the unpriced skip",
    pricedPlan?.stage === "buy" && pricedPlan.buy?.[0]?.provider === "versium" && (pricedPlan.reasons ?? []).some((r: string) => /datafiniti skipped/.test(r)), pricedPlan)
  // The measured ranking: n-way over the overlapping paid providers.
  const route3 = { capability: "owner_contact", providers: ["versium", "datafiniti", "batchdata"], reason: "fixture" }
  const y = (answered: number, field: number | null, contact: number | null) => ({ answeredLeads: answered, costPerVerifiedFieldUsd: field, costPerConvertedContactUsd: contact })
  const reading = (df: Row) => ({ windowDays: 90, blind: null, yields: { versium: y(40, 0.09, 1.2), datafiniti: df, batchdata: y(40, 0.11, 1.5) } })
  const ranked = fn(rail, "rankContactRouteByMeasuredYield")?.(route3, reading(y(40, 0.04, 0.8)))
  check("QZ13 POSITIVE (red at base) marginal usable yield per dollar decides among ALL overlapping providers: a measured cheaper Datafiniti moves FIRST, with the measurement named",
    ranked?.measured === true && ranked.route.providers[0] === "datafiniti", ranked)
  const floor = fn(rail, "rankContactRouteByMeasuredYield")?.(route3, reading(y(2, 0.04, 0.8)))
  check("QZ13 NEGATIVE under the sample floor the owner order stands — a thin sample never reorders a purchase", floor?.measured === false && floor.route.providers.join(">") === "versium>datafiniti>batchdata" && /sample floor/.test(floor.why), floor)
  renders.qz13 = { today, licensed, partial, unpricedPlan, ranked, floor }

  // ═══ §B EV-SPEND — the REAL Versium leg, the REAL fail-closed budget, the REAL reservation on the REAL action ledger ══════
  section("§B EV-SPEND — no approved cap ⇒ no paid call; concurrent buys of one subject ⇒ one paid pull; the cap is never passed")
  const B_CAP = id(), B_NOCAP = id(), B_NEAR = id()
  const spendWorld = (extra: Record<string, Row[]> = {}, opts: Row = {}) => {
    const m = memSupabase({
      brokerages: [{ id: B_CAP, plan_tier: "solo_agent" }, { id: B_NOCAP, plan_tier: null }, { id: B_NEAR, plan_tier: "solo_agent" }],
      vendor_usage_tracking: [{ id: id(), brokerage_id: B_NEAR, total_cost: 49.93, request_metadata: {}, created_at: NOW.toISOString() }],
      agent_action_ledger: [], ...extra,
    }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts } as never)
    G.__QD.mem = m
    return m
  }
  const legDeps = () => ({ allocationPolicy: async () => ({ enrichment_max_usd_per_decision: 10 }), providerHealth: async () => ({ state: "healthy", routeAround: false, reason: "fixture" }), highValueEnvelope: async () => ({ allowed: false, reason: "fixture" }), meter: async (m: Row) => { G.__QD.metered.push(m) } })
  const legReq = (b: string, first: string) => ({ brokerageId: b, stage: "lead" as const, identity: { firstName: first, lastName: "Owner", address: "1 Main St", city: "Austin", state: "TX", zip: "78701" }, hasEmail: false, hasPhone: false, systemSource: "w159qd" })
  const leg = async (mod: any, b: string, first: string) => (await drive(() => mod.runVersiumContactLeg(legReq(b, first), legDeps()))).r as Row | undefined
  if (typeof rail.runVersiumContactLeg === "function") {
    spendWorld(); G.__QD.versium = []
    const noCap = await leg(rail, B_NOCAP, "Ann")
    check("EV-SPEND-01 NEGATIVE (red at base) a tenant with NO approved spending cap makes NO paid call — the leg holds with the reason in words",
      G.__QD.versium.length === 0 && /^budget: no approved spending cap/.test(String(noCap?.skipped)), { calls: G.__QD.versium.length, skipped: noCap?.skipped })
    spendWorld(); G.__QD.versium = []
    const capped = await leg(rail, B_CAP, "Ann")
    check("EV-SPEND-01 …POSITIVE CONTROL the same ask for a tenant with a priced plan cap makes exactly ONE paid call and is answered", G.__QD.versium.length === 1 && capped?.answered === true, { calls: G.__QD.versium.length, skipped: capped?.skipped })
    spendWorld({}, { refuse: { vendor_usage_tracking: "permission denied for table vendor_usage_tracking" } }); G.__QD.versium = []
    const blind = await leg(rail, B_CAP, "Ann")
    check("EV-SPEND-01 NEGATIVE (red at base) an UNREADABLE spend ledger refuses (fail closed) — no paid call, the refusal says the spend could not be read",
      G.__QD.versium.length === 0 && /^budget: /.test(String(blind?.skipped)) && /could not be read/.test(String(blind?.skipped)), { calls: G.__QD.versium.length, skipped: blind?.skipped })

    // EV-SPEND-02 — two INSTANCES (separate module copies: each its own in-process join) buying the same person at once.
    const m2 = spendWorld(); G.__QD.versium = []
    const i1 = await load("lib/ai-isa/property-lookup-rail.ts", "?inst=qd1"), i2 = await load("lib/ai-isa/property-lookup-rail.ts", "?inst=qd2")
    const [p1, p2] = await Promise.all([leg(i1, B_CAP, "Cy"), leg(i2, B_CAP, "Cy")])
    const claims = rows(m2, "agent_action_ledger").filter((r) => r.detail?.vendor === "versium")
    check("EV-SPEND-02 NEGATIVE two concurrent jobs for the SAME subject in two instances → ONE paid pull; the other reads the reservation (in flight) or the receipt, and buys nothing",
      i1 !== i2 && G.__QD.versium.length === 1 && [p1, p2].filter((p) => /in_flight_elsewhere|already_bought/.test(String(p?.skipped))).length === 1, { calls: G.__QD.versium.length, p1: p1?.skipped, p2: p2?.skipped })
    check("EV-SPEND-02 (red at base) …and the claim it read is a RESERVATION: the ledger row carries the reserved amount before the call, and is settled executed after it",
      claims.length === 1 && Number(claims[0].detail?.reserved_usd) === 0.05 && claims[0].status === "executed", claims.map((c) => ({ status: c.status, detail: c.detail })))
    // The cap edge: $49.93 spent of a $50 cap, two DIFFERENT people at once at $0.05 each — only one fits.
    const m3 = spendWorld(); G.__QD.versium = []
    const [n1, n2] = await Promise.all([leg(i1, B_NEAR, "Dee"), leg(i2, B_NEAR, "Eve")])
    const spent = 49.93 + 0.05 * G.__QD.versium.length
    const released = rows(m3, "agent_action_ledger").filter((r) => r.detail?.vendor === "versium" && r.status === "skipped")
    check("EV-SPEND-02 NEGATIVE (red at base) two concurrent purchases that do not BOTH fit under the cap never both run: at most one paid call, the cap is never passed, and a refused claim is RELEASED (settled skipped)",
      G.__QD.versium.length <= 1 && spent <= 50 + 1e-9 && released.length >= 1 && [n1, n2].some((n) => /^budget: /.test(String(n?.skipped))), { calls: G.__QD.versium.length, n1: n1?.skipped, n2: n2?.skipped, released: released.length })
    spendWorld(); G.__QD.versium = []
    const alone = await leg(i1, B_NEAR, "Fay")
    check("…POSITIVE CONTROL the same purchase ALONE fits ($49.98 of $50) and makes its one paid call", G.__QD.versium.length === 1 && alone?.answered === true, { calls: G.__QD.versium.length, skipped: alone?.skipped })
    renders.evSpend = { noCap: noCap?.skipped, blind: blind?.skipped, sameSubject: [p1?.skipped, p2?.skipped], capEdge: [n1?.skipped, n2?.skipped] }
  } else check("EV-SPEND runVersiumContactLeg is exported", false)

  // ═══ §C QZ14 / RA08 — THE chooser, extended (kind prospect_followup) ═══════════════════════════════════════════════════
  section("§C QZ14 / RA08 — one chooser picks guide / pricing page / video / consultation / letter from permission and stated needs")
  const VIDEO = { table: "platform_social_drafts", id: id(), playUrl: "https://cdn.example.test/ai-team.mp4", thumbnailUrl: "https://cdn.example.test/ai-team.jpg", format: "video_reel", audience: "platform_prospect", compliance: "approved" }
  const ASSETS = { calculator: { url: "https://growth.example.test/pricing" }, video: VIDEO, consultation: { url: "https://growth.example.test/demo" } }
  const EMAIL_OK = { email: true, letter: false, letterIfEmailFails: true, reason: "Email is permitted: they asked about the platform themselves." }
  const ctx = (o: Row = {}) => ({ trigger: "first_touch", statedNeeds: [], permission: EMAIL_OK, assets: ASSETS, history: [], ...o })
  const sit = (p: Row | null) => ({ kind: "prospect_followup", sourceFacts: [], agentAssigned: false, recipient: { type: "prospect", videoOptOut: false, playableVia: ["email"], writtenVia: ["email"] }, producer: { avatarReady: null, renderReady: false }, prospect: p })
  const choose = (p: Row | null): Row => { try { return CH.chooseSituationArtifact(sit(p)) } catch (e) { return { threw: (e as Error).message } } }
  const intro = choose(ctx()), nudge = choose(ctx({ trigger: "quiet", history: [{ artifact: "written_guide", outcome: "sent" }] }))
  check("QZ14 POSITIVE (red at base) with nothing said, the chooser reproduces the old sequence: the plain-words guide first, the consultation offer at the one nudge",
    intro.chosen === "written_guide" && nudge.chosen === "consultation", { intro: intro.chosen ?? intro.threw, nudge: nudge.chosen ?? nudge.threw })
  const byNeed: Record<string, Row> = {}
  for (const need of ["cost", "talk_to_person", "see_it_working", "how_it_works"]) byNeed[need] = choose(ctx({ statedNeeds: [need] }))
  check("QZ14 POSITIVE what they SAID leads: cost → the published pricing page, a person → the consultation, see it working → the approved video, how it works → the guide",
    byNeed.cost.chosen === "calculator" && byNeed.talk_to_person.chosen === "consultation" && byNeed.see_it_working.chosen === "educational_video" && byNeed.how_it_works.chosen === "written_guide",
    Object.fromEntries(Object.entries(byNeed).map(([k, v]) => [k, v.chosen ?? v.threw])))
  const two = choose(ctx({ statedNeeds: ["cost", "see_it_working"] })), twoNext = choose(ctx({ trigger: "quiet", statedNeeds: ["cost", "see_it_working"], history: [{ artifact: "calculator", outcome: "sent" }] }))
  check("QZ14 POSITIVE two stated needs: the first-named need leads, and the second need's favourite comes before anyone's second choice; the same artifact is never sent twice",
    two.chosen === "calculator" && twoNext.chosen === "educational_video", { first: two.chosen, next: twoNext.chosen })
  check("QZ14 the record names every alternative weighed (eligible or not, with why) and the need it served — in English",
    Array.isArray(byNeed.cost.weighed) && byNeed.cost.weighed.length >= 6 && byNeed.cost.weighed[0].id === "calculator" && /they said: cost/.test(String(byNeed.cost.why)), byNeed.cost.weighed)
  const noEmail = choose(ctx({ permission: { email: false, letter: true, letterIfEmailFails: true, reason: "There is no permission to email." } }))
  const nothing = choose(ctx({ permission: { email: false, letter: false, letterIfEmailFails: false, reason: "There is no permission to email and no business mailing address on file." } }))
  const noCtx = choose(null)
  check("QZ14 NEGATIVE no email permission → the alternative channel (a letter PROPOSED for staff approval), and with neither → a person (a hold, never an email)",
    noEmail.chosen === "direct_mail_letter" && nothing.chosen === "agent_task" && noEmail.verb === "draft", { noEmail: noEmail.chosen, nothing: nothing.chosen })
  check("QZ14 NEGATIVE a prospect touch with NO context fails closed to a person — nothing is guessed", noCtx.chosen === "agent_task", noCtx.chosen ?? noCtx.threw)
  const noCalc = choose(ctx({ statedNeeds: ["cost"], assets: { ...ASSETS, calculator: null } }))
  check("EV-FACT-03 NEGATIVE with no published pricing page on file, a cost question is NOT answered with an invented figure — the pricing artifact is refused and the guide goes instead",
    noCalc.chosen === "written_guide" && (noCalc.weighed ?? []).find((w: Row) => w.id === "calculator")?.why?.some((x: string) => /never invented/.test(x)), noCalc.weighed?.find((w: Row) => w.id === "calculator"))
  // RA08 — the variant (format, link, thumbnail, audience, compliance).
  const vid = byNeed.see_it_working
  check("RA08 POSITIVE (red at base) the video variant carries a WORKING https play link and thumbnail, its format, the audience it was approved for and its compliance",
    vid.variant?.format === "video_reel" && vid.variant?.link === VIDEO.playUrl && vid.variant?.thumbnailUrl === VIDEO.thumbnailUrl && vid.variant?.audience === "platform_prospect" && /approved/.test(String(vid.variant?.compliance)), vid.variant)
  check("RA08 POSITIVE the pricing variant links the published page itself (https), and the consultation its request page", byNeed.cost.variant?.link === ASSETS.calculator.url && byNeed.talk_to_person.variant?.link === ASSETS.consultation.url, [byNeed.cost.variant, byNeed.talk_to_person.variant])
  const badVideos: Record<string, Row> = {
    "a non-https play link": { ...VIDEO, playUrl: "http://cdn.example.test/ai-team.mp4" },
    "a non-https thumbnail": { ...VIDEO, thumbnailUrl: "http://cdn.example.test/ai-team.jpg" },
    "approval pending": { ...VIDEO, compliance: "pending" },
    "approved for another audience": { ...VIDEO, audience: "tenant_contacts" },
  }
  const refusedVideo = Object.entries(badVideos).map(([k, v]) => { const c = choose(ctx({ statedNeeds: ["see_it_working"], assets: { ...ASSETS, video: v } })); return { k, chosen: c.chosen, why: (c.weighed ?? []).find((w: Row) => w.id === "educational_video")?.why ?? [] } })
  const missingVideo = choose(ctx({ statedNeeds: ["see_it_working"], assets: { ...ASSETS, video: null } }))
  check("RA08 NEGATIVE a video with a broken link, a pending approval or the wrong audience is NEVER sent (nothing stands in for it): the consultation goes, and the refusal is recorded",
    refusedVideo.every((r) => r.chosen === "consultation" && r.why.length > 0) && missingVideo.chosen === "consultation", refusedVideo)
  // RA08 — the alternate follow-on, decided WITH the touch.
  const withLetter = byNeed.cost, withoutLetter = choose(ctx({ statedNeeds: ["cost"], permission: { ...EMAIL_OK, letterIfEmailFails: false } }))
  check("RA08 POSITIVE (red at base) every touch records its alternate follow-on: after a reply, a person; after a delivery failure, the proposed letter where lawful, else a person",
    withLetter.followOn?.afterReply?.chosen === "agent_task" && withLetter.followOn?.afterDeliveryFailure?.chosen === "direct_mail_letter" && withoutLetter.followOn?.afterDeliveryFailure?.chosen === "agent_task", { withLetter: withLetter.followOn, withoutLetter: withoutLetter.followOn })
  const bounced = choose(ctx({ trigger: "delivery_failed", statedNeeds: ["cost"] })), replied = choose(ctx({ trigger: "replied", statedNeeds: ["see_it_working"] }))
  check("RA08 NEGATIVE after a delivery failure email is not tried again (even with a stale permission), and after a reply no automated touch goes — a person answers",
    !["written_guide", "calculator", "educational_video", "consultation"].includes(bounced.chosen) && replied.chosen === "agent_task", { bounced: bounced.chosen, replied: replied.chosen })
  const shown = [intro, nudge, ...Object.values(byNeed), two, twoNext, noEmail, nothing, noCalc, vid, withLetter, withoutLetter, bounced, replied].flatMap((c) => [c.why, c.followOn?.afterReply?.why, c.followOn?.afterDeliveryFailure?.why]).filter(Boolean).join(" | ")
  check("QZ14 PLAIN ENGLISH every decision sentence (and each follow-on's) carries no code key and no id", shown.length > 200 && !CODE_TOKEN.test(shown), shown.match(CODE_TOKEN)?.[0])
  check("…POSITIVE CONTROL the code-token finder sees a key and an id in specimens", CODE_TOKEN.test("passed over: channel_available") && CODE_TOKEN.test(`id ${id()}`) && !CODE_TOKEN.test("the pricing page (our published plans and prices)"))
  renders.chooser = { intro, nudge, byNeed, two, twoNext, noEmail, nothing, noCalc, refusedVideo, withLetter, withoutLetter, bounced, replied }

  // ═══ §D EV-BIAS / EV-FACT ══════════════════════════════════════════════════════════════════════════════════════════════
  section("§D EV-BIAS / EV-FACT — what they said, never who they are or where they work; no invented figure, story or event")
  const needs = (details: Row, note: string | null = null) => { try { return GF.prospectStatedNeeds(details, note) as string[] } catch (e) { return [`threw: ${(e as Error).message}`] } }
  const SENSITIVE = [
    "Just got PCS orders to Fort Hood, moving in the spring.", "Going through chemo, my husband runs the office for now.", "We are a faith-based team, church comes first.",
    "Expecting our third child — family first this year.", "Everyone on TikTok says rates are crashing this month.", "I'm a disabled veteran running a small team.",
  ]
  const sensitiveNeeds = SENSITIVE.map((n) => needs({}, n))
  check("EV-BIAS-01 NEGATIVE (red at base) a note that names a protected or sensitive circumstance (military orders, health, religion, family, disability) or a TREND yields NO need — nothing about who they are becomes intent",
    sensitiveNeeds.every((n) => Array.isArray(n) && n.length === 0), sensitiveNeeds)
  const costOnly = needs({}, "What does it cost per seat?"), costPlusCue = needs({}, `What does it cost per seat? ${SENSITIVE[0]} ${SENSITIVE[1]}`)
  check("EV-BIAS-01 POSITIVE CONTROL their own question IS read (\"what does it cost per seat\" → cost), and adding a sensitive circumstance to it changes NOTHING — the same need, the same plan",
    costOnly.join() === "cost" && costPlusCue.join() === "cost" && choose(ctx({ statedNeeds: costOnly })).chosen === choose(ctx({ statedNeeds: costPlusCue })).chosen, { costOnly, costPlusCue })
  const terr = (t: string | null) => needs({ qualification: { preferred_path: "demo", pain: "too many tools", ...(t ? { territory: t, zip: t } : {}) } })
  check("EV-BIAS-02 NEGATIVE territory / ZIP never changes what a prospect is offered: the same words in 78701, 33101 or nowhere read the same needs and the same plan",
    terr("78701").join() === terr("33101").join() && terr("78701").join() === terr(null).join() && terr(null).join() === "see_it_working", { a: terr("78701"), b: terr("33101"), none: terr(null) })
  // Structure, on STRIPPED source with strings blanked: the reader names no place and no sensitive word.
  const fnBody = (src: string, name: string) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return ""; const open = src.indexOf("{", src.indexOf(")", i)); let d = 0; for (let k = open; k < src.length; k++) { if (src[k] === "{") d++; else if (src[k] === "}" && --d === 0) return src.slice(i, k + 1) } return "" }
  const gfCode = blankStrings(stripComments(raw("lib/platform/growth-funnel.ts")))
  const reader = fnBody(gfCode, "prospectStatedNeeds")
  const PLACE = /\b(territory|zip|zip_code|market|region|geo\w*|city|state)\b/
  check("EV-BIAS-02 the needs reader does not READ a place at all (stripped source, strings blanked)", reader.length > 100 && !PLACE.test(reader), reader.match(PLACE)?.[0] ?? (reader.length ? null : "prospectStatedNeeds absent"))
  check("…POSITIVE CONTROL the same finder catches a reader that reads the territory", PLACE.test(fnBody(blankStrings(stripComments("export function prospectStatedNeeds(d) { const t = d.qualification.territory; return [t] }")), "prospectStatedNeeds")))
  const patternsSrc = stripComments(raw("lib/platform/growth-funnel.ts")).split("NEED_PATTERNS")[1]?.split("PATH_NEED")[0] ?? ""
  const SENSITIVE_WORD = /militar|deploy|orders|pcs|pregnan|church|relig|faith|disab|health|chemo|divorc|child|kids|famil|veteran|trend/i
  check("EV-BIAS-01 the need vocabulary itself contains no protected / sensitive or trend word (stripped source)", patternsSrc.length > 100 && !SENSITIVE_WORD.test(patternsSrc), patternsSrc.match(SENSITIVE_WORD)?.[0])
  check("…POSITIVE CONTROL the finder catches a planted pattern", SENSITIVE_WORD.test(`["cost", /\\b(military|price)\\b/i]`))
  // EV-FACT — the copy, every artifact × both rungs.
  const touches: Array<{ k: string; t: Row | null }> = []
  for (const artifact of ["written_guide", "calculator", "educational_video", "consultation"]) for (const rung of ["intro", "nudge"]) {
    const link = artifact === "calculator" ? ASSETS.calculator.url : artifact === "educational_video" ? VIDEO.playUrl : artifact === "consultation" ? ASSETS.consultation.url : null
    let t: Row | null = null
    try { t = GF.composeProspectArtifactTouch({ artifact, rung, name: "Pat Rivera", roleInterest: "broker_owner", company: "Harbor Realty", brandName: "VIPAgents.ai", link }) } catch { t = { subject: "threw", body: "threw" } }
    touches.push({ k: `${artifact}/${rung}`, t })
  }
  try { touches.push({ k: "old intro", t: GF.composeProspectOutreach({ name: "Pat", roleInterest: "broker_owner", company: "Harbor Realty", brandName: "VIPAgents.ai" }) }) } catch { /* base */ }
  try { touches.push({ k: "old nudge", t: GF.composeProspectNudge({ name: "Pat", roleInterest: "broker_owner", brandName: "VIPAgents.ai" }) }) } catch { /* base */ }
  const newTouches = touches.filter((x) => !x.k.startsWith("old"))
  // Every new touch must EXIST (composed, not thrown) before its copy is judged — an absent composer is red, never vacuously clean.
  const composed = newTouches.length === 8 && newTouches.every((x) => x.t !== null && x.t.subject !== "threw" && String(x.t.body ?? "").length > 40)
  const textOf = (t: Row | null) => `${t?.subject ?? ""}\n${t?.body ?? ""}`.replace(/https:\/\/\S+/g, "")
  const FILLER_EVENT = /\b(webinar|open house|join us|register (now|today)|this (saturday|sunday|weekend|week)|limited time|spots? left|last chance|deadline)\b/i
  const TESTIMONIAL = /\b(testimonial|case study|our clients? (say|said|love)|rated \d|\d+ stars?|helped \w+ (close|grow|save))\b|"[^"]{8,}"\s*[—-]/i
  const NET_SHEET = /\$|\bnet (sheet|proceeds)\b|\bcommission\b|\b\d+(\.\d+)?\s?%|\byou('ll| will) (save|earn|make|net)\b/i
  const FIGURE = /\b(?!15\b)\d+\b/
  check("EV-FACT-01 NEGATIVE (red at base) every new touch is free of filler events and urgency (no webinar, open house, deadline or 'spots left')",
    composed && newTouches.every((x) => !FILLER_EVENT.test(textOf(x.t))), newTouches.filter((x) => FILLER_EVENT.test(textOf(x.t))).map((x) => x.k))
  check("EV-FACT-02 NEGATIVE (red at base: no composer) every touch (new AND the old pair) carries no testimonial, client story, rating or invented result", composed && touches.every((x) => !TESTIMONIAL.test(textOf(x.t))), touches.filter((x) => TESTIMONIAL.test(textOf(x.t))).map((x) => x.k))
  check("EV-FACT-03 NEGATIVE (red at base: no composer) no touch states a price, a percentage, a net-sheet or commission figure, or a promised saving — and no figure at all beyond the 15-minute offer",
    composed && touches.every((x) => !NET_SHEET.test(textOf(x.t)) && !FIGURE.test(textOf(x.t))), touches.filter((x) => NET_SHEET.test(textOf(x.t)) || FIGURE.test(textOf(x.t))).map((x) => `${x.k}: ${(textOf(x.t).match(NET_SHEET) ?? textOf(x.t).match(FIGURE))?.[0]}`))
  check("EV-FACT …and none claims the prospect asked for it (the chooser may pick for a reason they did not state)", composed && newTouches.every((x) => !/\byou (asked|requested|wanted)\b/i.test(textOf(x.t))))
  check("…POSITIVE CONTROLS each finder catches its planted specimen",
    FILLER_EVENT.test("Join us this Saturday for a webinar") && TESTIMONIAL.test(`"It doubled our closings" — a happy broker`) && NET_SHEET.test("you'll net $12,400 after commission") && FIGURE.test("we closed 37 deals") && !FIGURE.test("a 15-minute look"))
  const linkless = ["calculator", "educational_video"].map((artifact) => { try { return GF.composeProspectArtifactTouch({ artifact, rung: "intro", name: "Pat", link: null }) } catch { return "threw" } })
  check("EV-FACT-03 NEGATIVE (red at base) a pricing or video touch with no working link composes NOTHING (no touch rather than a promise of a link)", linkless.every((x) => x === null), linkless)
  renders.touches = touches

  // ═══ §E THE SWEEP — the real follow-up ladder through the one dispatcher ══════════════════════════════════════════════
  section("§E QZ14 / RA08 — the follow-up sweep sends the chosen artifact, and takes the alternate on a bounce or a reply")
  const readinessOf = async (): Promise<Row | null> => {
    if (typeof LOOP.resolvePlatformSendReadiness !== "function") return null
    G.__QD.wording = { state: "active" }; G.__QD.notice = { state: "active" }
    try { return await quiet(() => LOOP.resolvePlatformSendReadiness(memSupabase({}, {}), { env: READY_ENV, brand: BRAND.resolveProductBrand({ postalAddress: POSTAL }) })) }
    finally { G.__QD.wording = null; G.__QD.notice = null }
  }
  const READY = await readinessOf()
  check("the readiness the sweep is handed is the live read, driven: every item ready (the sweep is not tested HELD here — lane 159I owns that)", READY?.ready === true, READY?.summary)
  const AUTOMATION = { kind: "platform_automation", key: String(LOOP.PLATFORM_FOLLOWUP_AUTOMATION_KEY ?? "absent"), verifiedBy: "cron_secret" }
  const pr = (o: Row) => ({ id: id(), name: "Pat Rivera", phone: null, company: "Harbor Realty", role_interest: "broker_owner", source: "website", status: "new", created_at: ago(2 * H), last_followup_at: null, followup_count: 0, details: {}, interest_note: null, ...o })
  const sweepWorld = (prospects: Row[], extra: Record<string, Row[]> = {}) => {
    const m = memSupabase({
      platform_settings: [{ id: id(), product_brand: { postalAddress: POSTAL } }], platform_prospects: prospects, platform_suppression_list: [],
      superadmin_audit_log: [], platform_reception_calls: [], platform_contract_templates: [], notifications: [], platform_social_drafts: [],
      contacts: [], leads: [], contact_suppression_list: [], agent_action_ledger: [], ...extra,
    }, { uuidIds: true, stampCreatedAt: true })
    G.__QD.mem = m
    return m
  }
  const staffBells: Row[] = []
  const arbitrate = async (a: Row) => { const r = !!a.facts?.repliedSinceLastTouch; return { action: r ? "notify_staff" : "send_now", decision: null, skippedReason: r ? "they wrote back" : null } }
  const notifyStaff = async (n: Row) => { staffBells.push(n); return 1 }
  const sent: Row[] = []
  const BOUNCE = new Map<string, string>()
  const send = async (p: Row) => { sent.push(p); const bad = BOUNCE.get(String(p.to)); return bad ? { success: false, provider: "sendgrid", error: bad } : { success: true, provider: "sendgrid", providerMessageId: `pm-${sent.length}` } }
  const sweep = (m: MemClient) => drive(() => FOLLOW.runProspectFollowupSweep(m, { initiator: AUTOMATION, arbitrate, notifyStaff, send, readiness: READY, now: NOW }))
  const audit = (m: MemClient, action: string, pid: string) => rows(m, "superadmin_audit_log").filter((r) => r.action === `platform_prospect.${action}` && r.target_id === pid)
  const to = (email: string) => sent.filter((s) => s.to === email)
  {
    const COST = pr({ email: "cost@biz.test", interest_note: "What does it cost per seat?" })
    const PLAIN = pr({ email: "plain@biz.test" })
    const VID = pr({ email: "video@biz.test", details: { qualification: { preferred_path: "demo" } } })
    const QUIET = pr({ email: "quiet@biz.test", status: "contacted", followup_count: 1, created_at: ago(6 * D), last_followup_at: ago(4 * D), interest_note: "pricing please", details: ACTIVE_OPT_IN })
    const QUIET_OLD = pr({ email: "legacy@biz.test", status: "contacted", followup_count: 1, created_at: ago(6 * D), last_followup_at: ago(4 * D), details: ACTIVE_OPT_IN })
    const m = sweepWorld([COST, PLAIN, VID, QUIET, QUIET_OLD], {
      platform_social_drafts: [{ id: id(), media_type: "video", status: "approved", video_url: "https://cdn.example.test/ai-team.mp4", updated_at: ago(D) }],
      superadmin_audit_log: [{ id: id(), action: "platform_prospect.intro_sent", target_type: "platform_prospect", target_id: QUIET.id, actor_email: "system:prospect_followup", details: { artifact: "calculator" }, created_at: ago(4 * D) }],
    })
    sent.length = 0; staffBells.length = 0
    const s = await sweep(m)
    const costSent = audit(m, "intro_sent", COST.id)[0]
    check("QZ14 POSITIVE (red at base) a prospect who asked what it costs is sent the PRICING PAGE (its https link in the body), and the receipt names the artifact, the plan, every alternative weighed and the follow-on",
      !s.threw && to("cost@biz.test").length === 1 && String(to("cost@biz.test")[0].text).includes("https://vipagents.ai/pricing") && costSent?.details?.artifact === "calculator"
      && (costSent?.details?.plan?.weighed ?? []).length >= 6 && costSent?.details?.plan?.stated_needs?.join() === "cost" && costSent?.details?.plan?.follow_on?.afterReply?.chosen === "agent_task",
      { threw: s.threw, sent: to("cost@biz.test").length, receipt: costSent?.details })
    check("QZ14 POSITIVE a prospect who said nothing gets the old introduction, unchanged (the guide), receipted as such",
      to("plain@biz.test").length === 1 && to("plain@biz.test")[0].subject === GF.composeProspectOutreach?.({}).subject && audit(m, "intro_sent", PLAIN.id)[0]?.details?.artifact === "written_guide", to("plain@biz.test").map((x) => x.subject))
    const vidSent = audit(m, "intro_sent", VID.id)[0]
    check("RA08 POSITIVE (red at base) a prospect who chose a demo is sent the platform's APPROVED product video — its play link in the body, the variant on the receipt",
      to("video@biz.test").length === 1 && String(to("video@biz.test")[0].text).includes("https://cdn.example.test/ai-team.mp4") && vidSent?.details?.artifact === "educational_video" && vidSent?.details?.plan?.variant?.audience === "platform_prospect",
      { sent: to("video@biz.test").map((x) => x.subject), variant: vidSent?.details?.plan?.variant })
    check("QZ14 POSITIVE (red at base) the ONE nudge after the pricing page is the next artifact (the guide) — never the same one twice",
      to("quiet@biz.test").length === 1 && audit(m, "nudge_sent", QUIET.id)[0]?.details?.artifact === "written_guide", { subjects: to("quiet@biz.test").map((x) => x.subject), receipt: audit(m, "nudge_sent", QUIET.id)[0]?.details?.artifact })
    check("QZ14 POSITIVE a nudge after a pre-wave intro (no artifact on its receipt) is the old consultation nudge, unchanged",
      to("legacy@biz.test").length === 1 && to("legacy@biz.test")[0].subject === GF.composeProspectNudge?.({}).subject, to("legacy@biz.test").map((x) => x.subject))
    check("…and the sweep counted what it did", s.r?.introsSent === 3 && s.r?.nudgesSent === 2 && s.r?.sendFailures === 0, s.r)
    renders.sweepReceipts = rows(m, "superadmin_audit_log").filter((r) => /_sent$/.test(r.action)).map((r) => ({ action: r.action, details: r.details }))
  }
  {
    // RA08 — a PERMANENT delivery failure, a transient outage, and a reply.
    const BOUNCE_LETTER = pr({ email: "gone@biz.test", interest_note: "how much is it", details: { ...LAWFUL_ADDRESS } })
    const BOUNCE_PERSON = pr({ email: "gone2@biz.test", interest_note: "how much is it" })
    const OUTAGE = pr({ email: "later@biz.test" })
    const WROTE = pr({ email: "wrote@biz.test", interest_note: "can someone call me", details: { last_inbound_at: ago(H) } })
    const m = sweepWorld([BOUNCE_LETTER, BOUNCE_PERSON, OUTAGE, WROTE])
    BOUNCE.clear(); BOUNCE.set("gone@biz.test", "550 5.1.1 The email account that you tried to reach does not exist (mailbox does not exist)"); BOUNCE.set("gone2@biz.test", "hard bounce: mailbox unavailable"); BOUNCE.set("later@biz.test", "SendGrid 503 service unavailable — try again later")
    sent.length = 0; staffBells.length = 0
    const s1 = await sweep(m)
    const row = (pid: string) => rows(m, "platform_prospects").find((r) => r.id === pid) ?? {}
    const alt = audit(m, "followup_alternate", BOUNCE_LETTER.id)[0], alt2 = audit(m, "followup_alternate", BOUNCE_PERSON.id)[0]
    check("RA08 NEGATIVE (red at base) a PERMANENT bounce stamps the address undeliverable (counted on its row) and takes the alternate decided with the touch — the letter PROPOSED, never printed or paid for",
      !s1.threw && !!row(BOUNCE_LETTER.id).details?.email_undeliverable && alt?.details?.undeliverable_recorded === true && alt?.details?.alternate?.chosen === "direct_mail_letter" && !!row(BOUNCE_LETTER.id).details?.direct_mail_proposal && s1.r?.deliveryAlternates === 2,
      { threw: s1.threw, stamp: row(BOUNCE_LETTER.id).details?.email_undeliverable, alt: alt?.details?.alternate, proposal: !!row(BOUNCE_LETTER.id).details?.direct_mail_proposal, s: s1.r })
    check("RA08 NEGATIVE …with no lawful mailing address the alternate is a PERSON: platform staff are told what happened and what they said they need, in words",
      alt2?.details?.alternate?.chosen === "agent_task" && !!row(BOUNCE_PERSON.id).details?.human_handoff && staffBells.some((b) => b.prospectId === BOUNCE_PERSON.id && /could not be delivered/.test(b.body) && /to know what it costs/.test(b.body) && !CODE_TOKEN.test(b.body)),
      { alt: alt2?.details?.alternate, bells: staffBells.map((b) => b.body) })
    check("RA08 POSITIVE CONTROL a TRANSIENT outage is not a bounce: counted as a send failure, nothing stamped, no alternate — retried next run",
      s1.r?.sendFailures === 1 && !row(OUTAGE.id).details?.email_undeliverable && audit(m, "followup_alternate", OUTAGE.id).length === 0 && row(OUTAGE.id).status === "new", { s: s1.r, details: row(OUTAGE.id).details })
    const handoff = audit(m, "followup_handoff", WROTE.id)[0]
    check("RA08 POSITIVE (red at base) a prospect who wrote back is handed to a person with the plan and the follow-on recorded (a person answers; no automated touch)",
      to("wrote@biz.test").length === 0 && handoff?.details?.follow_on?.chosen === "agent_task" && handoff?.details?.plan?.stated_needs?.join() === "talk_to_person" && staffBells.some((b) => b.prospectId === WROTE.id && /to talk to a person/.test(b.body)),
      { sent: to("wrote@biz.test").length, handoff: handoff?.details })
    const before = { gone: to("gone@biz.test").length, gone2: to("gone2@biz.test").length, later: to("later@biz.test").length }
    BOUNCE.delete("later@biz.test")
    const s2 = await sweep(m)
    check("RA08 NEGATIVE (red at base) the NEXT sweep never emails an undeliverable address again (the one channel rule reads the stamp), and counts the skip in its own words",
      !s2.threw && to("gone@biz.test").length === before.gone && to("gone2@biz.test").length === before.gone2 && (s2.r?.undeliverableSkipped ?? 0) >= 1, { before, after: { gone: to("gone@biz.test").length, gone2: to("gone2@biz.test").length }, s: s2.r })
    check("…POSITIVE CONTROL the transient address IS tried again on the next sweep, and goes", to("later@biz.test").length === before.later + 1 && audit(m, "intro_sent", OUTAGE.id).length === 1, { later: to("later@biz.test").length })
    const ch = LOOP.platformOutreachChannel?.({ kind: "prospect_intro", details: { email_undeliverable: { at: NOW.toISOString() } }, source: "website", hasEmail: true, suppressed: false, brand: { postalAddress: POSTAL } })
    check("RA08 the channel rule says it in plain words when the address could not be delivered to (not 'no permission')", !!ch && ch.channel !== "email" && /could not be delivered to/.test(ch.reason) && !CODE_TOKEN.test(ch.reason), ch)
    renders.sweepAlternates = { alt: alt?.details, alt2: alt2?.details, handoff: handoff?.details, bells: staffBells.map((b) => b.body) }
  }
  {
    // EV-BIAS through the sweep: the same words with and without a sensitive circumstance, and in two territories.
    const A = pr({ email: "a@biz.test", interest_note: "What does it cost per seat?", details: { qualification: { territory: "78701" } } })
    const B = pr({ email: "b@biz.test", interest_note: `What does it cost per seat? ${SENSITIVE[0]}`, details: { qualification: { territory: "33101" } } })
    const m = sweepWorld([A, B])
    sent.length = 0; BOUNCE.clear()
    const s = await sweep(m)
    const pa = audit(m, "intro_sent", A.id)[0]?.details?.plan, pb = audit(m, "intro_sent", B.id)[0]?.details?.plan
    check("EV-BIAS-01 / EV-BIAS-02 NEGATIVE through the sweep: both are SERVED, with the same artifact and the same stated needs — the sensitive circumstance and the territory change nothing, and neither is written onto the plan",
      !s.threw && to("a@biz.test").length === 1 && to("b@biz.test").length === 1 && pa?.artifact === "calculator" && pb?.artifact === pa?.artifact && JSON.stringify(pb?.stated_needs) === JSON.stringify(pa?.stated_needs)
      && !/orders|hood|chemo|78701|33101/i.test(JSON.stringify([pa, pb])), { a: pa?.artifact, b: pb?.artifact, needsA: pa?.stated_needs, needsB: pb?.stated_needs })
  }

  // ═══ §F THE REPLAY — real source → RawData → dedup / enrich (P20 route) → Lead → ISA → Contact ═══════════════════════
  section("§F QZ14 REPLAY (SIMULATED) — a public-record owner row becomes a Lead through the P20 route, then a Contact")
  const PP = await load("lib/lead-pipeline/pipeline-processor.ts")
  const ORCH = await load("lib/lead-pipeline/enrichment-orchestrator.ts")
  const PROMO = await load("lib/contact-promotion/promote-lead-to-contact.ts")
  if (typeof PP.processRawRecord === "function") {
    const B1 = id(), B_HOLD = id(), AG = id(), U1 = id()
    const R1 = id(), R_HOLD = id()
    const rawRow = (rid: string, b: string) => ({ id: rid, brokerage_id: b, source: "batchdata_motivated", source_channel: "batchdata_motivated", source_origin: "brokerage", processing_status: "pending", created_at: ago(H), observed_at: ago(H), signal_at: ago(2 * D),
      first_name: "Morgan", last_name: "Castellano", email: null, phone: null, city: "Austin", state: "TX",
      raw_data: { firstName: "Morgan", lastName: "Castellano", address: "12 Elm Street", city: "Austin", state: "TX", zip: "78701" },
      normalized_preview: { firstName: "Morgan", lastName: "Castellano", address: "12 Elm Street", city: "Austin", state: "TX", zip: "78701", intentType: "selling", intentSignals: ["selling"] } })
    const w = memSupabase({
      subscriptions: [{ brokerage_id: B1, status: "active" }, { brokerage_id: B_HOLD, status: "active" }],
      brokerages: [{ id: B1, status: "active", state: "tx", plan_tier: "brokerage" }, { id: B_HOLD, status: "active", state: "tx", plan_tier: null }],
      users: [{ id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null }], agents: [{ id: AG, user_id: U1, brokerage_id: B1, status: "active", is_active: true }],
      raw_scraped_leads: [rawRow(R1, B1), rawRow(R_HOLD, B_HOLD)], leads: [], contacts: [], lead_deduplication_log: [], person_identities: [], person_identity_evidence: [],
      vendor_usage_tracking: [], agent_action_ledger: [], contact_suppression_list: [], platform_suppression_list: [], lead_scraping_markets: [], lead_enrichment_queue: [], automation_errors: [],
    } as never, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } } as never)
    G.__QD.mem = w; G.__QD.versium = []; G.__QD.versiumAnswer = "morgan.owner@guard-mail.test"; G.__QD.pdl = []
    const leadOf = (rid: string) => rows(w, "leads").find((l) => Array.isArray(l.source_raw_ids) && l.source_raw_ids.includes(rid))
    const rawOf = (rid: string) => rows(w, "raw_scraped_leads").find((r) => r.id === rid)
    const hold = await drive(() => PP.processRawRecord(R_HOLD, B_HOLD))
    check("QZ14 NEGATIVE (red at base) a tenant with no approved spending cap: the owner row is HELD raw — no paid lookup is made, no lead is invented",
      G.__QD.versium.length === 0 && !leadOf(R_HOLD) && rawOf(R_HOLD)?.processing_status !== "promoted", { threw: hold.threw, calls: G.__QD.versium.length, status: rawOf(R_HOLD)?.processing_status, reason: hold.r?.reason })
    const run = await drive(() => PP.processRawRecord(R1, B1))
    const lead = leadOf(R1)
    const claim = rows(w, "agent_action_ledger").find((r) => r.detail?.vendor === "versium")
    check("QZ14 POSITIVE the same row for a capped tenant: ONE Versium lookup (first on the route; Datafiniti not called while licensing is pending), reserved on the ledger, and a Lead is born carrying the found e-mail",
      !run.threw && G.__QD.versium.length === 1 && !!lead && lead.email === "morgan.owner@guard-mail.test" && Number(claim?.detail?.reserved_usd) > 0 && G.__QD.gateway.filter((g: Row) => g.connector === "datafiniti").length === 0,
      { threw: run.threw, result: run.r, calls: G.__QD.versium.length, lead: lead ? { email: lead.email, stage: lead.lead_stage } : null, claim: claim?.detail })
    // The drain records the source decision beside its outcome.
    if (lead && typeof ORCH.processEnrichmentQueue === "function") {
      const QE = id()
      rows(w, "lead_enrichment_queue").push({ id: QE, brokerage_id: B1, lead_id: lead.id, contact_id: null, status: "pending", enrichment_type: "osint_profile", trigger_type: "manual", retry_count: 0, max_retries: 3, queued_at: NOW.toISOString() })
      const dq = await drive(() => ORCH.processEnrichmentQueue(B1, { queueEntryId: QE, supabase: w }))
      const q = rows(w, "lead_enrichment_queue").find((r) => r.id === QE)
      // The decision is persisted WITH whichever outcome the drain reached: a completion writes it into enrichment_results
      // (route_order / route_why / route_skipped); a no-match retry writes the route's own sentence into the row's error.
      const skippedDf = (q?.enrichment_results?.route_skipped ?? []).find((x: Row) => x.provider === "datafiniti")
      const onCompletion = q?.status === "completed" && skippedDf?.reason === PENDING && typeof q?.enrichment_results?.route_why === "string"
      const onRetry = q?.status !== "completed" && String(q?.error_message ?? "").includes(`Datafiniti (second by owner order) skipped: ${PENDING}`) && /Versium first/.test(String(q?.error_message))
      check("QZ13 POSITIVE (red at base) the drain PERSISTS the source decision with its outcome: the order walked (Versium first), and Datafiniti skipped with the pending-licensing reason — nothing called",
        !dq.threw && (onCompletion || onRetry) && G.__QD.gateway.filter((g: Row) => g.connector === "datafiniti").length === 0,
        { threw: dq.threw, status: q?.status, error: q?.error_message, results: q?.enrichment_results ? { route_order: q.enrichment_results.route_order, route_skipped: q.enrichment_results.route_skipped } : null })
    } else check("QZ13 the drain persists the source decision (processEnrichmentQueue reachable and a lead to drain)", false, { lead: !!lead })
    if (lead && typeof PROMO.promoteLeadToContactService === "function") {
      const unq = await drive(() => PROMO.promoteLeadToContactService(lead.id))
      check("QZ14 NEGATIVE before the ISA's verdict the lead is NOT a contact (the qualified-only door refuses)", unq.r?.success !== true && rows(w, "contacts").length === 0, { r: unq.r, threw: unq.threw })
      // The ISA's qualification verdict, SET (the model step is not driven here): qualified, and a person owns it.
      Object.assign(rows(w, "leads").find((l) => l.id === lead.id)!, { lead_stage: "qualified", agent_id: AG })
      const promo = await drive(() => PROMO.promoteLeadToContactService(lead.id))
      const contact = rows(w, "contacts").find((c) => c.email === "morgan.owner@guard-mail.test")
      check("QZ14 POSITIVE once qualified, the ONE promotion door makes the CONTACT (same person, same tenant) — the replay ends Raw → Lead → ISA → Contact",
        promo.r?.success === true && !!contact && contact.brokerage_id === B1, { r: promo.r, threw: promo.threw, contact: contact ? { brokerage: contact.brokerage_id === B1, email: contact.email } : null })
      renders.replay = { raw: rawOf(R1)?.processing_status, lead: { id: lead.id, email: lead.email }, claim: claim?.detail, promo: promo.r }
    } else check("QZ14 the promotion door is reachable", false)
    G.__QD.versiumAnswer = "owner@guard-mail.test"
  } else check("QZ14 processRawRecord is exported", false)

  // ═══ §G STRUCTURE (stripped source) ══════════════════════════════════════════════════════════════════════════════════
  section("§G structure — one chooser, one router, one send door; the paid-data callers ask fail closed")
  const ladder = code("lib/platform/prospect-followup.ts")
  check("the sweep asks THE chooser (no second chooser) and sends only through the one dispatcher (no raw sender)",
    /chooser\.chooseSituationArtifact\(/.test(ladder) && !/\bsendEmail\(/.test(ladder) && /dispatchPlatformEmail\(/.test(ladder) && !/function choose\w*Artifact\(/.test(ladder))
  check("…both rung queries exclude an undeliverable address before a row is read (the in-memory fake admits every row on that filter; the per-row channel rule is what §E drives)",
    (ladder.match(/\.is\("details->email_undeliverable", null\)/g) ?? []).length === 2)
  const orch = code("lib/lead-pipeline/enrichment-orchestrator.ts")
  const whyWrites = (orch.match(/\broute_why:/g) ?? []).length, skippedWrites = (orch.match(/\broute_skipped: \(licensedRoute\.skipped \?\? \[\]\)/g) ?? []).length
  check("QZ13 every drain write that records WHY the route was ordered (the reservation and both completions) also records what it skipped", whyWrites > 0 && skippedWrites === whyWrites, { whyWrites, skippedWrites })
  const paidCallers = ["lib/ai-isa/property-lookup-rail.ts", "lib/lead-pipeline/enrichment-orchestrator.ts", "lib/enrichment/household-financials.ts", "lib/vendor-governance/paid-egress.ts"]
  const closedAt = paidCallers.map((f) => ({ f, n: (code(f).match(/failClosed: true/g) ?? []).length }))
  check("EV-SPEND-01 every paid-data caller asks the budget FAIL CLOSED (rail, drain, financial rung, reservation)", closedAt.every((x) => x.n >= 1), closedAt)
  check("…POSITIVE CONTROL the finder sees the advisory form as NOT fail closed", !/failClosed: true/.test(stripComments("await checkVendorBudget({ brokerageId, addCost })")))

  // ── renders, blind spots, verdict ─────────────────────────────────────────────────────────────────────────────────────
  try { mkdirSync(RENDERS, { recursive: true }); writeFileSync(join(RENDERS, "wave159-qd-renders.json"), JSON.stringify(renders, null, 2)) } catch (e) { console.log(`  · renders not written: ${(e as Error).message}`) }
  console.log(`\n  renders: ${join(RENDERS, "wave159-qd-renders.json")}`)
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QD_PASS" : `WAVE159_QD_FAIL\n  failed: ${fails.join("\n  failed: ")}`)
  console.log(`
BLIND SPOTS (published):
  · SIMULATED throughout: the in-memory client models no RLS, no triggers and no JSON '->' filter (the rung queries' undeliverable
    filter is asserted in stripped source; the per-row channel rule is what is driven). No provider, model, network or database.
  · The Versium, PeopleData and connector transports are counters; Versium "answers" a fixed e-mail. Datafiniti is never called in
    any state here — its licensed path is shown only as a ROUTE (the same router under a simulated activation map).
  · The reservation is an insert-then-read claim on the action ledger: two concurrent buys that do not both fit may BOTH refuse
    (the conservative side); a claim older than ${15} minutes, or a caller-booked success older than ${5} minutes, no longer holds budget.
  · The ISA's qualification is SET on the lead (lead_stage qualified + an agent) — the model's verdict is not driven.
  · Asynchronous bounces (the provider's event webhook) do not stamp a platform prospect undeliverable — only a send that the
    provider refuses at the time of sending does. No interactive cost calculator exists: the published pricing page stands in.
  · The approved product video has no thumbnail column (platform_social_drafts) — a sweep video variant carries no thumbnail.
  · EV-BIAS is checked against six sensitive specimens and two territories, plus the vocabulary itself; a sensitive word that is
    ALSO a need word in their own question (e.g. "fees") is read as the need, by design.`)
  process.exitCode = failed === 0 ? 0 : 1
}

main().catch((e) => { console.error(e); console.log(`RESULT: ${passed} passed, ${failed + 1} failed\nWAVE159_QD_FAIL`); process.exitCode = 1 })
