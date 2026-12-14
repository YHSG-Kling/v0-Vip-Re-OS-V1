#!/usr/bin/env tsx
/* eslint-disable @typescript-eslint/no-explicit-any -- in-memory fixtures and fake seams, the repo's proof idiom */
/**
 * scripts/wave159-zd1-guard.ts — WAVE 159, round Z, lane ZD1 (gates Z12, Z13, RA05, RA06, RA07; PUNCHLIST P12, P13, P20).
 * `npm run test:wave159-zd1` · red at base: `W159ZD1_ROOT=<base tree> npx tsx scripts/wave159-zd1-guard.ts`
 *
 * SOURCE-INDEPENDENT TREND INTELLIGENCE, driven through the REAL product entrypoints on scripts/in-memory-supabase.ts:
 *   §A  the purpose-specific rights gate (topic-intake.ts decideTopicUse): ideation vs reproduction vs outreach; deleted source,
 *       TTL, another workspace, a Reddit thread's recorded agreement and its retention, personal details.
 *   §B  the ONE topic-intelligence pass (topic-intelligence.ts runTopicIntelligencePass) over STORED Reddit threads: only lawful
 *       threads are analysed (Z13); every trend carries its signal — velocity with sample, question share, engagement against the
 *       read's own baseline (measured / none), territory match, freshness, corroboration, diversity (RA06).
 *   §C  every pool consumer (topic-bank.ts pickTopics): an exploratory trend and a 2-thread competitor key never reach a writer (P12).
 *   §D  the Reddit cron with NO agreement: ZERO requests, and the source that runs instead is chosen by measured yield (Z13, P20).
 *   §E  trend → original campaign: refurbish-run.ts startTopicRefurbish / executeTopicRefurbishDefault record the campaign's
 *       teaching, artifact, explicit trigger and performance readback; deleted / expired / exploratory / copied → nothing (Z12, RA05).
 *   §F  route by fit to THIS audience (routeTopicEvidence + measureTopicAudience), not by source kind alone (P12).
 *   §G  the license's per-minute limit across PROCESSES (two module instances, one store) (P12).
 *   §H  measured winner refresh (produceOwnContentWinnerTopics): won → one variant on another channel; lost → angle retired;
 *       unmeasured → no claim; generation cap; another workspace never read (RA07, P13).
 *   §I  source choice by measured yield (topic-themes.ts rankTopicSourcesByYield / nextLegalTopicSource) (P20).
 *   §K  (phase 2) P20's LEAD half: the owner-contact waterfall (enrichment-orchestrator.ts processEnrichmentQueue) orders its paid legs
 *       by THIS tenant's measured yield (property-lookup-rail.ts measureContactProviderYield / rankContactRouteByMeasuredYield) — dedup
 *       first, cheaper adequate source first, the dearer one only on a miss and within its cap; two tenants, two orders.
 *   §L  (phase 2) the brief from the trend's OWN evidence (topic-intake.ts composeTrendCampaignBrief): recurring terms, question share,
 *       territory, own clients, the tenant's voice and persona; two trends → materially different briefs; nothing copied.
 *   §M  (phase 2) a first-party ladder producer with no external fetch (search-demand.ts siteSearchDemandProducer over the site's own
 *       search log) feeding the ONE intake with rights on every row; every rung that does not run names its exact owner action.
 *   §N  (phase 2) the refresh's measured result chooses ONE variable — hook, format, channel — or retires the angle; capped,
 *       attributed, and no claim without evidence.
 * Seams (registerHooks — never a patched product file): the service client → the in-memory world; the one egress (callConnector)
 * → a COUNTER; fetch throws; the model → a counted stand-in returning a fixed ORIGINAL draft (SIMULATED — no model is called);
 * entitlement / voice / compliance / approvers → fixed seams. No provider, no network, no live database, nothing written in the repo.
 * Ends with `N passed, M failed`, WAVE159_ZD1_PASS / WAVE159_ZD1_FAIL, then BLIND SPOTS.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZD1_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => blankStrings(stripComments(raw(f)))

// ── the seams ────────────────────────────────────────────────────────────────────────────────
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "APIFY_API_TOKEN", "APIFY_TOKEN", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "NEXT_PUBLIC_APP_URL"]) delete process.env[k]
const G = globalThis as any
G.__ZD1 = { mem: null as MemClient | null, connector: [] as Row[], fetches: [] as string[], events: [] as Row[], modelCalls: 0, prompts: [] as string[],
  // §K — the drain's paid contact legs, SIMULATED and COUNTED (no provider is reached): each answer is set per case.
  drain: { calls: [] as Array<{ provider: string; ref: string | null; cost: number }>, versium: "match" as "match" | "miss", batchdata: "match" as "match" | "miss", bdAllowed: true, meter: [] as Row[] } }
G.fetch = async (input: unknown) => { G.__ZD1.fetches.push(String((input as { url?: string } | null)?.url ?? input)); throw new Error("no network in the ZD1 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes — fatal to nothing */ })
const fileUrl = (rel: string) => pathToFileURL(join(ROOT, rel)).href
const realOr = (rel: string) => existsSync(join(ROOT, rel)) ? `export * from ${JSON.stringify(fileUrl(rel))};` : ""
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__ZD1.mem }; export const createClient = createServiceClient",
  "@/lib/supabase/server": "export async function createClient(){ const G = globalThis.__ZD1; return { auth: { getUser: async () => ({ data: { user: null }, error: null }) }, from: (t) => G.mem.from(t) } }",
  "@/lib/kernel/emit": `${realOr("lib/kernel/emit.ts")} export async function emitKernelEvent(e){ globalThis.__ZD1.events.push(e); return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }`,
  "@/lib/kernel/notification-engine": `${realOr("lib/kernel/notification-engine.ts")} export async function processKernelEvent(){}`,
  // COUNTED single egress — any Reddit listing request lands here; nothing leaves.
  "@/lib/agentic-os/connector-gateway": `${realOr("lib/agentic-os/connector-gateway.ts")} export async function callConnector(req){ globalThis.__ZD1.connector.push(req); return { ok: false, status: 0, error: "SIMULATED — no egress in the ZD1 guard" } }`,
  "@/lib/ai": "export async function generateAIResponse(){ throw new Error('SIMULATED — no model in the ZD1 guard') }",
  // §K: the drain's spend gate admits (the per-leg caps are what §K judges); every other export stays the real one.
  "@/lib/vendor-governance/budget-gate": `${realOr("lib/vendor-governance/budget-gate.ts")} export async function checkVendorBudget(){ return { allowed: true, spent: 0, budget: 100, planTier: 'fixture', degraded: false } }`,
}
// §K — OVERRIDES keyed on the resolved REAL file (the 156G / wave159-t pattern): `export *` keeps every real export, the named
// ones are replaced. The paid legs are COUNTED stand-ins; the route, the ranking and the drain itself are the real code.
const D = "globalThis.__ZD1.drain"
const realUrl = (rel: string) => pathToFileURL(join(ROOT, rel)).href
const OVERRIDE: Record<string, string> = {
  // Both overlapping contact providers LICENSED (the world after a second provider is activated); the legs are counted.
  "lib/ai-isa/property-lookup-rail.ts": `export function licensedContactRoute(r){ return r }
export async function resolveBatchDataAccess(){ return ${D}.bdAllowed ? { allowed: true, reason: 'fixture: under the monthly cap' } : { allowed: false, reason: 'fixture: the monthly BatchData cap is reached' } }
export async function runVersiumContactLeg(p){ const d = ${D}; const hit = d.versium === 'match'; d.calls.push({ provider: 'versium', ref: p?.metadata?.entityId ?? null, cost: hit ? 0.05 : 0 })
  return { answered: hit, phones: [], emails: hit ? ['versium.' + String(p?.metadata?.entityId ?? 'x').slice(-4) + '@example.test'] : [], cost: hit ? 0.05 : 0, skipped: null, demographicsProfile: null, demographicCategories: [], fieldProvenance: {} } }`,
  "lib/external/batchdata-client.ts": `export async function skipTraceBatchDataV3Batch(rows){ const d = ${D}; const hit = d.batchdata === 'match'; d.calls.push({ provider: 'batchdata', ref: rows?.[0]?.ref ?? null, cost: hit ? 0.07 : 0 })
  return { matches: [{ ref: rows?.[0]?.ref, matched: hit, phones: [], emails: hit ? ['batchdata.' + String(rows?.[0]?.ref ?? 'x').slice(-4) + '@example.test'] : [] }], cost: hit ? 0.07 : 0 } }
export async function enrichPropertyDatasetsBatchData(){ return { ok: false, error: 'fixture' } }`,
  "lib/external/peopledata-client.ts": `export async function skipTraceWithPeopleData(p){ ${D}.calls.push({ provider: 'peopledata', ref: null, cost: 0 }); return { data: null, cost: 0 } }`,
  "lib/enrichment/reverse-skip-trace.ts": `export async function reverseSkipTracePerson(p){ ${D}.calls.push({ provider: 'batchdata_reverse', ref: p?.ref ?? null, cost: 0 }); return { status: 'no_match', provider: null, phones: [], emails: [], person: null, costUsd: 0, reason: 'fixture' } }`,
  "lib/external/osint-free.ts": "export async function runFreeOsintLane(){ return { lane: 'osint_free', cost: 0, reachable: true, answered: [], facts: { lat: null, lng: null, areaMedianHomeValueZip: null }, connectors: [], unavailable: [] } }",
  "lib/enrichment/household-financials.ts": "export async function appendModeledCredit(p){ return { profile: p.profile, asked: false, cost: 0, filled: [], skipped: 'fixture' } }",
  "lib/enrichment/online-audience-store.ts": "export async function appendOnlineAudienceForContact(){ return { ok: true } }",
  "lib/vendor-governance/track-vendor-usage.ts": "export async function trackVendorUsageService(){ return { success: true } }",
  "lib/vendor-governance/meter-vendor.ts": `export async function meterVendorSpend(m){ ${D}.meter.push(m); return true }`,
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { success: true } }",
  "lib/data-steward/ai-value-matcher.ts": "export async function aiMatchEnumValues(){ return {} }",
  "lib/osint-client.ts": "export class OSINTClient { async searchPerson(){ return null } }",
  "lib/contact-validation.ts": "export async function validateEmail(){ return null }; export async function validatePhone(){ return null }",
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
    const path = String(r?.url ?? "").split("?")[0]
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    return ov ? { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true } : r
  },
})
const load = async (p: string, instance = ""): Promise<any> => { const f = join(ROOT, p); if (!existsSync(f)) return {}; try { return await import(pathToFileURL(f).href + instance) } catch (e) { return { __err: (e as Error)?.message ?? String(e) } } }
const fn = (mod: any, name: string): any => (mod && typeof mod[name] === "function" ? mod[name] : null)
const REAL = { warn: console.warn, error: console.error, log: console.log, info: console.info }
const quiet = async <T>(f: () => Promise<T> | T): Promise<Awaited<T>> => {
  if (process.env.W159ZD1_DEBUG) return await f()
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } finally { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log; console.info = REAL.info }
}
async function drive<T>(f: () => Promise<T> | T): Promise<{ r: Awaited<T> | undefined; threw: string | null }> {
  try { return { r: await quiet(f), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
async function guarded(name: string, f: () => Promise<void>) {
  try { await f() } catch (e) { check(`${name} — the section ran`, false, (e as Error)?.stack?.split("\n").slice(0, 3).join(" | ") ?? String(e)) }
}
const rows = (mem: MemClient, t: string) => ((mem.tables as Record<string, Row[]>)[t] ?? []) as Row[]
const id = () => randomUUID()

// ── the clock: fixtures are RELATIVE to the run (never a calendar date judged against the wall clock) ──
const NOW = new Date()
const DAY = 86_400_000
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString()
const ahead = (d: number) => new Date(NOW.getTime() + d * DAY).toISOString()

// ── ids (fixtures only — no tenant's identity) ──
const A = id(), B2 = id(), U_A = id(), AG_A = id(), U_B = id(), AG_B = id(), ACC_FB = id(), ACC_LI = id(), ACC_B = id(), RSRC = id(), LIC = id()
const DB_OPTS = { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }
const ORIGINAL_DRAFT = "Flood cover questions keep coming up, so here is a plain checklist: ask your insurer which zone your street sits in, what the deductible is for wind versus water, and how long a new policy takes to start. Bring the answers to your walkthrough. #HomeBuying"
const creativeSeams = (draft: string) => ({
  generate: async (prompt: unknown) => { G.__ZD1.modelCalls++; G.__ZD1.prompts.push(String(prompt ?? "")); return draft },
  entitle: async () => ({ allowed: true, reason: "SIMULATED entitlement" }),
  voice: async () => ({ voiceBriefText: "Warm, plain and local.", voiceVersion: "sim-voice-1", themFirstText: "Answer the reader's own question first." }),
  compliance: async () => ({ allowed: true, reason: null }),
  countUse: async () => {},
  approvers: async () => ({ ok: true as const, primaryUserIds: [U_A], permittedUserIds: [U_A] }),
  logUse: async (svc: any, a: { topicId: string; brokerageId: string; assetId: string; agentId: string }) => { const { error } = await svc.from("content_topic_uses").insert({ topic_id: a.topicId, brokerage_id: a.brokerageId, asset_id: a.assetId, asset_type: "social_post", agent_id: a.agentId, used_at: NOW.toISOString() }); return { error: error?.message ?? null } },
})

/** The REWORDED consumer questions the licensed cron stored (its own rewording — the pool holds no thread text). Different trends,
 *  different questions: §L reads the brief each trend's evidence produces. */
const Q_INSURANCE = ["Does the flood zone change the hurricane deductible on a policy?", "What hurricane deductible should we expect in a flood zone?", "Is wind cover part of the flood policy here?"]
const Q_DOWN_PAYMENT = ["Does the state assistance program help a first purchase?", "Which assistance program can a teacher use?"]
/** One stored Reddit thread as the LICENSED cron files it (labels and public counts only — no words, no author). */
function thread(o: { key?: string; comp?: string; sub: string; d: number; q?: boolean | string; eng?: number; license?: boolean; retention?: number; firstObs?: number; owner?: string | null }): Row {
  const n = id().slice(0, 8)
  return {
    id: id(), source_id: RSRC, brokerage_id: o.owner === undefined ? A : o.owner, topic_title: "A reworded community question", value_angle: null, topic_posted_at: ago(o.d), scraped_at: ago(o.d),
    source_url: `https://www.reddit.com/r/${o.sub}/comments/${n}/x/`, status: "fresh", expires_at: ahead(20), categories: ["reddit"], engagement_score: 5, performance_score: 0, geo_relevance: null,
    raw_data: {
      intake: { source_kind: "reddit_thread", rights: "public_read_reworded", first_observed_at: ago(o.firstObs ?? o.d) },
      ...(o.license === false ? {} : { data_license: { license_id: LIC, retention_days: o.retention ?? 30 } }),
      theme_keys: o.key ? [o.key] : [], competitor_keys: o.comp ? [o.comp] : [], subreddit: o.sub, evidence: { value: o.eng ?? 20 },
      // The reworded consumer question sits where the intake files it (creative_brief — topic-intake.ts creativeBrief).
      ...(o.q ? { creative_brief: { consumer_question: typeof o.q === "string" ? o.q : "What should we check before making an offer?" } } : {}),
    },
  }
}
function storedThreads(): Row[] {
  return [
    // insurance — 4 this week across TWO communities (3 of them questions), 1 the week before → an ACTIONABLE consumer trend
    thread({ key: "insurance", sub: "Pensacola", d: 1, q: Q_INSURANCE[0], eng: 40 }), thread({ key: "insurance", sub: "Pensacola", d: 2, q: Q_INSURANCE[1], eng: 50 }),
    thread({ key: "insurance", sub: "Pace", d: 3, q: Q_INSURANCE[2], eng: 30 }), thread({ key: "insurance", sub: "Pace", d: 4, eng: 60 }), thread({ key: "insurance", sub: "Pensacola", d: 9, eng: 20 }),
    // hoa — 3 this week, ONE community, nothing else saw it → EXPLORATORY
    thread({ key: "hoa", sub: "Destin", d: 1 }), thread({ key: "hoa", sub: "Destin", d: 2 }), thread({ key: "hoa", sub: "Destin", d: 5 }),
    // down payment — 3 this week, one community, CORROBORATED by the tenant's own visitors' questions → actionable
    thread({ key: "down_payment", sub: "Pensacola", d: 1, q: Q_DOWN_PAYMENT[0] }), thread({ key: "down_payment", sub: "Pensacola", d: 2, q: Q_DOWN_PAYMENT[1] }), thread({ key: "down_payment", sub: "Pensacola", d: 3 }),
    // appraisal — 3 this week, two communities, NO public engagement recorded → actionable, engagement labelled "none" (never a number)
    thread({ key: "appraisal", sub: "Pensacola", d: 1, eng: 0 }), thread({ key: "appraisal", sub: "Pace", d: 2, eng: 0 }), thread({ key: "appraisal", sub: "Pace", d: 3, eng: 0 }),
    // "for sale by owner" — a competitor key in TWO threads → a filed competitor-intelligence theme, exploratory, never a writer's
    thread({ comp: "fsbo", sub: "RealEstate", d: 1 }), thread({ comp: "fsbo", sub: "RealEstate", d: 2 }),
    // closing costs — filed WITHOUT a recorded Reddit agreement (the base cron fetched with none) → never analysed
    thread({ key: "closing_costs", sub: "Pensacola", d: 1, license: false }), thread({ key: "closing_costs", sub: "Pace", d: 2, license: false }), thread({ key: "closing_costs", sub: "Pace", d: 3, license: false }),
    // mortgage rates — under an agreement whose 2-day retention has passed → never analysed
    thread({ key: "mortgage_rates", sub: "Pensacola", d: 1, retention: 2, firstObs: 3 }), thread({ key: "mortgage_rates", sub: "Pace", d: 2, retention: 2, firstObs: 4 }), thread({ key: "mortgage_rates", sub: "Pace", d: 3, retention: 2, firstObs: 5 }),
    // another workspace's threads → never reach this tenant
    thread({ key: "property_taxes", sub: "Pensacola", d: 1, owner: B2 }), thread({ key: "property_taxes", sub: "Pace", d: 2, owner: B2 }), thread({ key: "property_taxes", sub: "Pace", d: 3, owner: B2 }), thread({ key: "property_taxes", sub: "Pensacola", d: 4, owner: B2 }),
  ]
}
function trendWorld(extra: Record<string, Row[]> = {}): MemClient {
  const mem = memSupabase({
    brokerages: [{ id: A, status: "active", state: "fl", name: "Harbor Fixture Realty" }, { id: B2, status: "active", state: "fl", name: "Other Fixture Realty" }],
    subscriptions: [{ id: id(), brokerage_id: A, status: "active" }, { id: id(), brokerage_id: B2, status: "active" }],
    users: [
      { id: U_A, brokerage_id: A, user_type: "agent", platform_role: null, status: "active", deleted_at: null, first_name: "Avery", last_name: "Agent", email: null, location_id: null, team_id: null },
      { id: U_B, brokerage_id: B2, user_type: "agent", platform_role: null, status: "active", deleted_at: null, first_name: "Casey", last_name: "Other", email: null, location_id: null, team_id: null },
    ],
    agents: [{ id: AG_A, user_id: U_A, brokerage_id: A, is_active: true, team_id: null, location_id: null }, { id: AG_B, user_id: U_B, brokerage_id: B2, is_active: true, team_id: null, location_id: null }],
    social_media_accounts: [
      { id: ACC_FB, brokerage_id: A, agent_id: AG_A, user_id: U_A, platform: "facebook", is_active: true, account_name: "Avery, Realtor" },
      { id: ACC_LI, brokerage_id: A, agent_id: AG_A, user_id: U_A, platform: "linkedin", is_active: true, account_name: "Avery, Realtor" },
      { id: ACC_B, brokerage_id: B2, agent_id: AG_B, user_id: U_B, platform: "facebook", is_active: true, account_name: "Casey, Realtor" },
    ],
    lead_scraping_markets: [{ id: id(), brokerage_id: A, name: "Pensacola", city: "Pensacola", state: "FL", zip_codes: [], is_active: true }],
    content_topic_sources: [{ id: RSRC, brokerage_id: null, source_type: "reddit", is_active: true, label: "community threads", source_config: {} }],
    content_topic_bank: storedThreads(),
    // three DISTINCT clients asked about a down payment this month (inbound messages — counted themes only, never quoted)
    messages: [1, 2, 3].map((i) => ({ id: id(), brokerage_id: A, contact_id: id(), direction: "inbound", body: `How much of a down payment do we need for our first place? (${i})`, created_at: ago(i) })),
    content_topic_uses: [], agent_action_ledger: [], social_posts: [], repurposed_content_log: [], notifications: [], approval_items: [],
    leads: [], contacts: [], raw_scraped_leads: [], social_media_analytics: [], social_engagement_tracking: [], social_post_baselines_28d: [], superadmin_audit_log: [],
    ...extra,
  } as never, DB_OPTS as never)
  G.__ZD1.mem = mem
  return mem
}
const trendRows = (mem: MemClient, tenant = A) => rows(mem, "content_topic_bank").filter((r) => r.brokerage_id === tenant && r.raw_data?.intake?.source_kind === "topic_intelligence" && String(r.raw_data?.topic_evidence?.theme_key ?? "").startsWith("reddit_trend:"))
const byTheme = (mem: MemClient, key: string) => trendRows(mem).find((r) => r.raw_data?.topic_evidence?.theme_key === `reddit_trend:${key}`) ?? null
const sigOf = (r: Row | null) => (r?.raw_data?.trend_signal ?? r?.raw_data?.topic_evidence?.signal ?? null) as any

async function main() {
  console.log(`  root: ${ROOT}`)
  const intake = await load("lib/content-intel/topic-intake.ts")
  const themes = await load("lib/content-intel/topic-themes.ts")
  const ti = await load("lib/content-intel/topic-intelligence.ts")
  const bank = await load("lib/content-intel/topic-bank.ts")
  const rr = await load("lib/repurpose/refurbish-run.ts")
  for (const [n, m] of [["topic-intake", intake], ["topic-themes", themes], ["topic-intelligence", ti], ["topic-bank", bank], ["refurbish-run", rr]] as const) if (m.__err) console.log(`  (module ${n} did not load: ${String(m.__err).slice(0, 200)})`)

  // ═══ §A · THE PURPOSE-SPECIFIC RIGHTS GATE (§13.1) ═══════════════════════════════════════════════════════════════════════
  await guarded("§A", async () => {
    section("§A · Z12 / Z13 / RA05 — one row, three purposes: ideation, reproduction, outreach")
    const decide = fn(intake, "decideTopicUse")
    const use = (row: Row, purpose: string, tenant: string | null = A) => (decide ? decide(row, { purpose, tenantId: tenant, now: NOW }) : { allowed: null, code: "decideTopicUse absent" })
    const trendRow = { brokerage_id: A, status: "fresh", expires_at: ahead(10), topic_title: "Rising on Reddit: insurance", raw_data: { intake: { source_kind: "topic_intelligence", rights: "public_read_reworded" }, topic_evidence: { theme_key: "reddit_trend:theme_insurance" } } }
    const ideation = use(trendRow, "ideation"), repro = use(trendRow, "reproduction"), outreach = use(trendRow, "outreach")
    check("RA05 POSITIVE · a public, reworded trend may feed IDEATION — an original piece needs no paid content license (rights: public, reworded)", ideation.allowed === true && ideation.rights === "public_read_reworded", ideation)
    check("RA05 NEGATIVE · the same row may NOT be REPRODUCED — its words or artwork are never reused (learn only)", repro.allowed === false && repro.code === "learn_only", repro)
    check("Z13 NEGATIVE · a trend NEVER creates a personal lead — OUTREACH is refused for every row, whatever its rights", outreach.allowed === false && outreach.code === "trend_never_a_lead" && use({ ...trendRow, raw_data: { intake: { rights: "own_content" } } }, "outreach").allowed === false, outreach)
    const own = use({ ...trendRow, raw_data: { intake: { source_kind: "own_content_winner", rights: "own_content" } } }, "reproduction")
    check("POSITIVE CONTROL · the tenant's OWN content may be reproduced (the learn-only refusal is the rights class, not the gate refusing everything)", own.allowed === true, own)
    const deleted = use({ ...trendRow, status: "rejected" }, "ideation")
    const removed = use({ ...trendRow, raw_data: { ...trendRow.raw_data, source_removals: [{ url: "https://www.reddit.com/r/x/comments/1/", disposition: "deleted" }], provenance: [] } }, "ideation")
    check("Z12 NEGATIVE · DELETED SOURCE — a retired row, or one whose every source was removed, is never used", deleted.allowed === false && deleted.code === "source_deleted" && removed.allowed === false && removed.code === "source_deleted", { deleted, removed })
    const expired = use({ ...trendRow, expires_at: ago(1) }, "ideation")
    check("Z12 NEGATIVE · TTL — a row past its time limit is never used", expired.allowed === false && expired.code === "expired", expired)
    const other = use({ ...trendRow, brokerage_id: B2 }, "ideation")
    check("NEGATIVE · ORIGINATING-TENANT SCOPE — another workspace's private row is never copied across workspaces", other.allowed === false && other.code === "other_tenant", other)
    const platformPool = use({ ...trendRow, brokerage_id: null }, "ideation")
    check("POSITIVE CONTROL · the platform's shared pool (no owner) stays usable for ideation", platformPool.allowed === true, platformPool)
    const redditRow = (o: Row = {}) => ({ brokerage_id: A, status: "fresh", expires_at: ahead(10), topic_title: "A reworded community question", raw_data: { intake: { source_kind: "reddit_thread", rights: "public_read_reworded", first_observed_at: ago(1) }, data_license: { license_id: LIC, retention_days: 30 }, ...o } })
    const unlicensed = use({ ...redditRow(), raw_data: { intake: { source_kind: "reddit_thread", rights: "public_read_reworded", first_observed_at: ago(1) } } }, "ideation")
    const pastRetention = use(redditRow({ intake: { source_kind: "reddit_thread", rights: "public_read_reworded", first_observed_at: ago(5) }, data_license: { license_id: LIC, retention_days: 2 } }), "ideation")
    const lawful = use(redditRow(), "ideation")
    check("Z13 NEGATIVE · a stored Reddit thread with NO recorded agreement has no reuse basis — refused", unlicensed.allowed === false && unlicensed.code === "no_recorded_agreement", unlicensed)
    check("Z13 NEGATIVE · a stored Reddit thread past its agreement's RETENTION is refused", pastRetention.allowed === false && pastRetention.code === "past_retention", pastRetention)
    check("Z13 POSITIVE CONTROL · a stored thread under its agreement and inside retention may still be analysed (ideation)", lawful.allowed === true, lawful)
    const pii = use({ ...trendRow, topic_title: "Call Jane at 850-555-0142 about her flood claim" }, "ideation")
    check("NEGATIVE · ANONYMISATION — a topic carrying a person's details is never used, whatever its rights", pii.allowed === false && pii.code === "personal_data", pii)
  })

  // ═══ §B · THE PASS OVER STORED THREADS — LAWFUL ONLY, EVERY TREND WITH ITS SIGNAL ═════════════════════════════════════════
  let world: MemClient | null = null
  await guarded("§B", async () => {
    section("§B · Z13 / RA06 — stored lawful threads analysed; signal quality on every trend (measured vs none labelled)")
    world = trendWorld()
    const pass = fn(ti, "runTopicIntelligencePass")
    const { r: res, threw } = pass ? await drive(() => pass(world, A, { now: NOW, maxIdeas: 0 })) : { r: undefined, threw: "runTopicIntelligencePass absent" }
    const w = world!
    const titles = trendRows(w).map((r) => r.topic_title)
    check("Z13 POSITIVE · the pass analyses the STORED, licensed threads with ZERO Reddit requests — the insurance trend is filed in the ONE pool", !!byTheme(w, "theme_insurance") && G.__ZD1.connector.length === 0 && G.__ZD1.fetches.length === 0, { threw, titles, errors: (res as any)?.errors })
    const ins = sigOf(byTheme(w, "theme_insurance"))
    check("RA06 POSITIVE · the insurance trend is ACTIONABLE on its own evidence: 4 observations against 1 (growth 300%), 2 communities, fresh", ins?.tier === "actionable" && ins?.velocity?.sample === 4 && ins?.velocity?.prior === 1 && ins?.velocity?.growth_pct === 300 && ins?.diversity?.communities === 2 && ins?.freshness?.fresh === true, ins)
    check("RA06 · SIGNAL QUALITY recorded on the row: question frequency 0.75, engagement MEASURED against the read's own baseline (a ratio), the territory matched", ins?.question_frequency === 0.75 && ins?.engagement?.label === "measured" && typeof ins?.engagement?.ratio === "number" && ins?.geo_relevance === "in_territory" && ins?.audience_relevance === "consumer" && ins?.consumer_pool === true, ins && { q: ins.question_frequency, e: ins.engagement, geo: ins.geo_relevance })
    const hoa = sigOf(byTheme(w, "theme_hoa"))
    check("RA06 NEGATIVE · WEAK EVIDENCE — 3 threads in ONE community, nothing else saw it: EXPLORATORY, never a consumer writer's topic (the reason is said)", hoa?.tier === "exploratory" && hoa?.consumer_pool === false && (hoa?.reasons ?? []).some((x: string) => /independent source/.test(x)), hoa && { tier: hoa.tier, reasons: hoa.reasons })
    const fsbo = sigOf(byTheme(w, "competitor_fsbo"))
    check("RA06 NEGATIVE · a 2-thread competitor key ('for sale by owner') is filed as COMPETITOR INTELLIGENCE, exploratory — never a consumer topic (P12)", fsbo?.tier === "exploratory" && fsbo?.audience_relevance === "competitor_intelligence" && fsbo?.consumer_pool === false, fsbo && { tier: fsbo.tier, aud: fsbo.audience_relevance })
    const dp = sigOf(byTheme(w, "theme_down_payment"))
    check("RA06 · CORROBORATION ≥ 2 independent sources — one community + the tenant's own visitors' questions make the down-payment trend actionable", dp?.tier === "actionable" && dp?.corroboration?.independent_sources === 2 && (dp?.corroboration?.sources ?? []).includes("Questions your own visitors and clients ask"), dp && dp.corroboration)
    const assess = fn(themes, "assessTrendSignal")
    const alone = assess ? assess({ claimsTrend: true, competitorOnly: false, current: 3, prior: 0, communities: 1, questionShare: 0, engagementPerObservation: 20, engagementBaseline: 30, engagementBasis: "measured", audienceRelevant: true, geoMatch: true, newestAgeDays: 1, windowDays: 7, corroboratingSources: [] }) : null
    check("POSITIVE CONTROL · the same counts WITHOUT the second source family are only exploratory (the corroboration is what lifted it)", alone?.tier === "exploratory", alone?.tier)
    const appr = sigOf(byTheme(w, "theme_appraisal"))
    check("RA06 · NO ENGAGEMENT INVENTED — threads with no public counts carry engagement label 'none', no per-thread figure and no ratio", appr?.engagement?.label === "none" && appr?.engagement?.per_observation === null && appr?.engagement?.ratio === null, appr?.engagement)
    const stale = assess ? assess({ claimsTrend: true, competitorOnly: false, current: 6, prior: 1, communities: 3, questionShare: 0.5, engagementPerObservation: null, engagementBaseline: null, engagementBasis: "none", audienceRelevant: true, geoMatch: null, newestAgeDays: 9, windowDays: 7, corroboratingSources: [] }) : null
    check("RA06 NEGATIVE · a STALE trend (newest observation outside the window) is HELD, whatever its counts", stale?.tier === "held" && stale?.consumer_pool === false, stale && { tier: stale.tier, reasons: stale.reasons })
    const dropped = (res as any)?.dropped ?? {}
    check("Z13 NEGATIVE · threads filed WITHOUT a recorded agreement are not analysed — no closing-costs trend, 3 counted out", !byTheme(w, "theme_closing_costs") && dropped.reddit_no_recorded_agreement === 3, { dropped, titles })
    check("Z13 NEGATIVE · threads past their agreement's retention are not analysed — no mortgage-rates trend, 3 counted out", !byTheme(w, "theme_mortgage_rates") && dropped.reddit_past_retention === 3, dropped)
    const pure = fn(themes, "redditTrendThemes")
    const ungated = pure ? pure(storedThreads().filter((r) => r.brokerage_id === A), NOW).themes.map((t: any) => t.evidence.theme_key) : []
    check("POSITIVE CONTROL · the SAME rows, counted without the gate, WOULD have made closing-costs and mortgage-rates trends (the gate is what left them out)", ungated.includes("reddit_trend:theme_closing_costs") && ungated.includes("reddit_trend:theme_mortgage_rates"), ungated)
    check("NEGATIVE (CARRIED) · another workspace's threads never reach this tenant (no property-taxes trend for A)", !byTheme(w, "theme_property_taxes"), titles)
    const personWrites = w.writes.filter((x) => ["leads", "contacts", "raw_scraped_leads"].includes(x.table))
    const poolWrites = w.writes.filter((x) => x.table === "content_topic_bank" && x.op === "insert")
    check("Z13 NEGATIVE (CARRIED) · NO PERSONAL LEAD from a trend — zero writes to leads, contacts or raw person records", personWrites.length === 0, personWrites.map((x) => x.table))
    check("POSITIVE CONTROL · the write counter sees the pool inserts the pass made (a blind counter would also read zero)", poolWrites.length >= 4, poolWrites.length)
  })

  // ═══ §C · EVERY POOL CONSUMER — THE ONE PICKER ══════════════════════════════════════════════════════════════════════════
  await guarded("§C", async () => {
    section("§C · P12 / RA06 — every consumer writer (newsletter, podcast, farm mail, video, lead magnet, book) reads through pickTopics")
    const w = world ?? trendWorld()
    G.__ZD1.mem = w
    const pick = fn(bank, "pickTopics")
    const ids = (xs: any[] | undefined) => new Set((xs ?? []).map((x) => x.id))
    const all = pick ? (await drive(() => pick({ brokerageId: A, limit: 25, client: w }))).r as any[] : undefined
    const comp = pick ? (await drive(() => pick({ brokerageId: A, limit: 25, categoriesAny: ["competitor_intel"], client: w }))).r as any[] : undefined
    const ins = byTheme(w, "theme_insurance"), dp = byTheme(w, "theme_down_payment"), hoa = byTheme(w, "theme_hoa"), fsbo = byTheme(w, "competitor_fsbo")
    const got = ids(all)
    check("RA06 POSITIVE · ACTIONABLE trends reach the writers' picker (insurance, down payment)", !!ins && !!dp && got.has(ins.id) && got.has(dp.id), { picked: (all ?? []).map((x) => x.topic_title) })
    check("RA06 NEGATIVE · an EXPLORATORY trend is filed and visible but never handed to a writer (hoa not picked)", !!hoa && !got.has(hoa.id), (all ?? []).map((x) => x.topic_title))
    check("P12 NEGATIVE · the 2-thread competitor key never becomes a writer's theme — not even when the caller asks for competitor intelligence", !!fsbo && !got.has(fsbo.id) && !ids(comp).has(fsbo.id), { all: (all ?? []).map((x) => x.topic_title), comp: (comp ?? []).map((x) => x.topic_title) })
    const thread0 = rows(w, "content_topic_bank").find((r) => r.raw_data?.intake?.source_kind === "reddit_thread" && r.brokerage_id === A && r.raw_data?.data_license)
    const unlic = rows(w, "content_topic_bank").find((r) => r.raw_data?.intake?.source_kind === "reddit_thread" && r.brokerage_id === A && !r.raw_data?.data_license)
    check("Z13 NEGATIVE · a stored thread with no recorded agreement is not handed to any writer; POSITIVE CONTROL: a licensed thread still is", !!unlic && !got.has(unlic.id) && !!thread0 && got.has(thread0.id), { unlicensed: unlic?.id, licensed: thread0?.id })
  })

  // ═══ §D · THE REDDIT CRON WITH NO AGREEMENT — ZERO REQUESTS; THE ALTERNATE CHOSEN BY MEASURED YIELD ════════════════════════
  await guarded("§D", async () => {
    section("§D · Z13 / P20 — no Reddit agreement: zero requests; the source that runs instead follows measured yield")
    const cron = await load("app/api/cron/content-intel-reddit/route.ts")
    const GET = fn(cron, "GET")
    const kindRows = (kind: string, n: number, used: number) => Array.from({ length: n }, (_, i) => ({ id: id(), brokerage_id: A, topic_title: `${kind} ${i}`, status: "fresh", expires_at: ahead(10), scraped_at: ago(2), raw_data: { intake: { source_kind: kind } }, __used: i < used }))
    const run = async (pool: Row[]) => {
      const mem = trendWorld({
        content_topic_sources: [{ id: id(), brokerage_id: A, source_type: "reddit", is_active: true, label: "r/Pensacola", source_config: { subreddit: "Pensacola", window: "week" }, last_run_at: null }],
        content_topic_bank: pool.map(({ __used, ...r }) => r),
        content_topic_uses: pool.filter((r) => r.__used).map((r) => ({ id: id(), brokerage_id: A, topic_id: r.id, asset_id: id(), asset_type: "newsletter_campaign", agent_id: null, used_at: ago(1) })),
        superadmin_audit_log: [],
      })
      G.__ZD1.connector = []
      const prev = process.env.CRON_SECRET
      process.env.CRON_SECRET = "zd1-seam"
      try {
        const out = GET ? await drive(async () => (await (GET(new Request("https://guard.invalid/api/cron/content-intel-reddit", { headers: { authorization: "Bearer zd1-seam" } }) as never)) as Response).json()) : { r: undefined, threw: "the cron did not load" }
        return { body: out.r as any, threw: out.threw, calls: G.__ZD1.connector.length, mem }
      } finally { if (prev === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prev }
    }
    const q = await run([...kindRows("website_question", 6, 4), ...kindRows("local_fact", 6, 1)])
    check("Z13 NEGATIVE · NO RECORDED AGREEMENT → the cron holds with ZERO Reddit requests (CARRIED from round Y; the counter is live: §G sees slot claims)", q.body?.held === true && q.body?.requests === 0 && q.calls === 0, { body: q.body, threw: q.threw })
    check("P20 POSITIVE · the source that runs instead is CHOSEN BY MEASURED YIELD and says so — your visitors' questions (4 of 6 seeded a piece) over local facts (1 of 6)", q.body?.runs_instead?.source === "Questions your own visitors and clients ask" && /chosen by measured yield/.test(String(q.body?.runs_instead?.chosen_by ?? "")), q.body?.runs_instead)
    const l = await run([...kindRows("website_question", 6, 0), ...kindRows("local_fact", 6, 5)])
    check("P20 CONTRAST · when local facts measure better (5 of 6 against 0 of 6), the alternate follows the measurement — not the ladder's fixed order", l.body?.runs_instead?.source === "Local news and community calendars" && /chosen by measured yield/.test(String(l.body?.runs_instead?.chosen_by ?? "")) && l.calls === 0, l.body?.runs_instead)
    const few = await run([...kindRows("website_question", 2, 2)])
    check("P20 NEGATIVE · too few topics to compare → the ladder's static order stands and the reply says so (no yield claimed from 2 topics)", few.body?.runs_instead?.source === "Questions your own visitors and clients ask" && /the ladder's order/.test(String(few.body?.runs_instead?.chosen_by ?? "")), few.body?.runs_instead)
  })

  // ═══ §E · TREND → AN ORIGINAL CAMPAIGN WITH TRIGGER AND READBACK ══════════════════════════════════════════════════════════
  await guarded("§E", async () => {
    section("§E · Z12 / RA05 / RA06 — actionable trend → what it teaches → original Refurbish + omnipresence piece, trigger and readback recorded")
    const w = world ?? trendWorld()
    G.__ZD1.mem = w
    const start = fn(rr, "startTopicRefurbish")
    const ins = byTheme(w, "theme_insurance")
    // the agent who took the topic is its accountable sender (an office claim — the existing rule)
    if (ins) rows(w, "content_topic_uses").push({ id: id(), brokerage_id: A, topic_id: ins.id, asset_id: id(), asset_type: "social_post", agent_id: AG_A, used_at: NOW.toISOString() })
    G.__ZD1.modelCalls = 0
    const res = start && ins ? (await drive(() => start(w, { brokerageId: A, topicId: ins.id, now: NOW }, { creative: creativeSeams(ORIGINAL_DRAFT) }))).r as any : undefined
    const opp = rows(w, "agent_action_ledger").find((r) => r.system_source === "topic_refurbish_starter" && r.subject_id === ins?.id)
    const campaign = opp?.detail?.opportunity?.campaign
    check("Z12 POSITIVE · the actionable trend STARTS the existing Refurbish → omnipresence route (two connected platforms) on the campaign orchestrator's ledger", res?.started === true && res?.route === "both" && opp?.actor_manager_key === "campaign_orchestrator" || (res?.started === true && res?.route === "both" && /campaign_orchestrator/.test(JSON.stringify(opp ?? {}))), { res, opp: opp && { actor: opp.actor_manager_key, src: opp.system_source } })
    check("Z12 · WHAT IT TEACHES + ORIGINAL ANGLE + ARTIFACT recorded before anything is drafted (wholly original, tenant voice, no source wording or artwork)", typeof campaign?.teaches === "string" && /asking about/.test(campaign.teaches) && /wholly original/i.test(campaign?.original_angle ?? "") && /no source wording, no source artwork/.test(campaign?.original_angle ?? "") && campaign?.artifact?.route === "omnipresence", campaign && { teaches: campaign.teaches, angle: campaign.original_angle, artifact: campaign.artifact })
    check("Z12 · OBJECTIVE + AUDIENCE set before anything is drafted: a consideration goal judged on the readback metric, the people asking — and explicitly NOT lead generation", campaign?.objective?.stage === "consideration" && /engagement rate/.test(campaign?.objective?.goal ?? "") && /Not lead generation/.test(campaign?.objective?.not ?? "") && /who are asking about/.test(campaign?.audience ?? ""), campaign && { objective: campaign.objective, audience: campaign.audience })
    check("Z12 · EXPLICIT TRIGGER: an actionable trend with its sample (4) and independent sources (2), evidence labelled", campaign?.trigger?.kind === "actionable_trend" && campaign?.trigger?.tier === "actionable" && campaign?.trigger?.sample === 4 && campaign?.trigger?.independent_sources === 2 && campaign?.trigger?.evidence_label === "measured", campaign?.trigger)
    check("Z12 · PERFORMANCE READBACK set before launch: metric, window, the tenant's own baseline, denominator — and no financial return assumed", /engagement rate/.test(campaign?.readback?.metric ?? "") && campaign?.readback?.window_days === 28 && /your own/.test(campaign?.readback?.baseline ?? "") && /impressions/.test(campaign?.readback?.denominator ?? "") && /no financial return is assumed/.test(campaign?.readback?.claim_rule ?? ""), campaign?.readback)
    check("RA05 · NO PAID CONTENT LICENSE: the opportunity records spend 'none' and the source's rights as public, reworded (ideation only)", opp?.detail?.opportunity?.spend === "none" && opp?.detail?.opportunity?.rights === "public_read_reworded" && opp?.detail?.opportunity?.trend_tier === "actionable", opp?.detail?.opportunity && { spend: opp.detail.opportunity.spend, rights: opp.detail.opportunity.rights })
    const post = rows(w, "social_posts").find((p) => p.post_brief?.topic_id === ins?.id && p.post_brief?.role === "master")
    check("Z12 · THE ARTIFACT: ONE original master PENDING approval carries the campaign's trigger and readback, so the result is read against this plan", post?.approval_status === "pending" && post?.post_brief?.campaign?.trigger === "actionable_trend" && post?.post_brief?.campaign?.readback?.window_days === 28 && Array.isArray(post?.post_brief?.variants_wanted) && post.post_brief.variants_wanted.includes("linkedin"), post && { status: post.approval_status, brief: post.post_brief })
    check("RA06 · NO COPIED TEXT, NO FAKE ENGAGEMENT: the master is the original draft (the stored row holds no source words), and it carries no engagement figure", !!post && /plain checklist/.test(post.content) && !/reworded community question/i.test(post.content) && !("engagement" in (post.post_brief?.campaign ?? {})), post?.content)
    // NEGATIVES on the same door
    const hoa = byTheme(w, "theme_hoa")
    const before = G.__ZD1.modelCalls
    const h = start && hoa ? (await drive(() => start(w, { brokerageId: A, topicId: hoa.id, now: NOW }, { creative: creativeSeams(ORIGINAL_DRAFT) }))).r as any : undefined
    check("RA06 NEGATIVE · an EXPLORATORY trend stays held for research — nothing drafted, no model call, the reason said", h?.started === false && h?.route === "hold" && /exploratory trend/.test(h?.reason ?? "") && G.__ZD1.modelCalls === before && !rows(w, "social_posts").some((p) => p.post_brief?.topic_id === hoa?.id), h)
    const dp = byTheme(w, "theme_down_payment")
    const clone = (o: Row) => { const c = { ...JSON.parse(JSON.stringify(dp)), id: id(), ...o }; rows(w, "content_topic_bank").push(c); return c }
    const gone = dp ? clone({ status: "rejected" }) : null
    const g = start && gone ? (await drive(() => start(w, { brokerageId: A, topicId: gone.id, now: NOW }, { creative: creativeSeams(ORIGINAL_DRAFT) }))).r as any : undefined
    check("Z12 NEGATIVE · DELETED SOURCE — a retired trend row starts nothing (the purpose gate refuses: the source may not be used)", g?.started === false && /may not be used/.test(g?.reason ?? ""), g)
    const removed = dp ? clone({ raw_data: { ...JSON.parse(JSON.stringify(dp.raw_data)), source_removals: [{ disposition: "deleted" }], provenance: [] } }) : null
    const rm = start && removed ? (await drive(() => start(w, { brokerageId: A, topicId: removed.id, now: NOW }, { creative: creativeSeams(ORIGINAL_DRAFT) }))).r as any : undefined
    check("Z12 NEGATIVE · every source REMOVED at origin → dependent content must not start", rm?.started === false && /may not be used/.test(rm?.reason ?? ""), rm)
    const late = dp ? clone({ expires_at: ago(1) }) : null
    const lt = start && late ? (await drive(() => start(w, { brokerageId: A, topicId: late.id, now: NOW }, { creative: creativeSeams(ORIGINAL_DRAFT) }))).r as any : undefined
    check("Z12 NEGATIVE · TTL — an expired trend is CLOSED, never published late (CARRIED)", lt?.started === false && lt?.route === "close", lt)
    const theirs = rows(w, "content_topic_bank").find((r) => r.brokerage_id === B2)
    const tb = start && theirs ? (await drive(() => start(w, { brokerageId: A, topicId: theirs.id, now: NOW }, { creative: creativeSeams(ORIGINAL_DRAFT) }))).r as any : undefined
    check("NEGATIVE · another workspace's row is never reached from this tenant (CARRIED — the read is tenant-pinned)", tb?.started === false && /not in this tenant/.test(tb?.reason ?? ""), tb)
    // NO COPIED TEXT — the writer returns the stored angle verbatim: the originality gate rejects it, nothing is filed
    if (dp) rows(w, "content_topic_uses").push({ id: id(), brokerage_id: A, topic_id: dp.id, asset_id: id(), asset_type: "social_post", agent_id: AG_A, used_at: NOW.toISOString() })
    const copy = start && dp ? (await drive(() => start(w, { brokerageId: A, topicId: dp.id, now: NOW }, { creative: creativeSeams(String(dp.value_angle ?? "")) }))).r as any : undefined
    const copyRow = rows(w, "agent_action_ledger").find((r) => r.system_source === "topic_refurbish_creative" && r.detail?.creative?.topic_id === dp?.id)
    check("RA06 NEGATIVE · NO COPIED TEXT — a draft that repeats the stored source angle is REJECTED as a near copy and nothing is filed", copy?.started === false && copyRow?.detail?.creative?.outcome === "rejected_near_copy" && !rows(w, "social_posts").some((p) => p.post_brief?.topic_id === dp?.id), { copy, outcome: copyRow?.detail?.creative?.outcome })
  })

  // ═══ §F · ROUTE BY FIT TO THIS AUDIENCE ════════════════════════════════════════════════════════════════════════════════
  await guarded("§F", async () => {
    section("§F · P12 — the route follows what THIS audience answered, not the source kind alone")
    const route = fn(ti, "routeTopicEvidence"), measure = fn(ti, "measureTopicAudience")
    const event: Row = { id: "ev-1", topic_title: "Farmers market opens Saturday", status: "fresh", expires_at: ahead(5), categories: [], geo_relevance: { cities: ["Pensacola"] }, raw_data: { intake: { source_kind: "local_fact", freshness: { event_date: ahead(3) } } } }
    const plain = route ? route(event, NOW) : null
    const mem = memSupabase({
      content_topic_uses: [
        ...Array.from({ length: 5 }, (_, i) => ({ id: id(), brokerage_id: A, topic_id: `fl-${i}`, asset_id: id(), asset_type: "direct_mail_postcard", agent_id: null, used_at: ago(10 + i) })),
        ...Array.from({ length: 5 }, (_, i) => ({ id: id(), brokerage_id: A, topic_id: `nl-${i}`, asset_id: id(), asset_type: "newsletter_campaign", agent_id: null, used_at: ago(10 + i) })),
        ...Array.from({ length: 5 }, (_, i) => ({ id: id(), brokerage_id: B2, topic_id: `bn-${i}`, asset_id: id(), asset_type: "newsletter_campaign", agent_id: null, used_at: ago(10 + i) })),
      ],
      content_topic_bank: [
        ...Array.from({ length: 5 }, (_, i) => ({ id: `fl-${i}`, brokerage_id: A, performance_score: i < 4 ? 12 : 0 })),
        ...Array.from({ length: 5 }, (_, i) => ({ id: `nl-${i}`, brokerage_id: A, performance_score: 0 })),
        ...Array.from({ length: 5 }, (_, i) => ({ id: `bn-${i}`, brokerage_id: B2, performance_score: 25 })),
      ],
      social_media_accounts: [{ id: id(), brokerage_id: A, platform: "facebook", is_active: true }],
    } as never, DB_OPTS as never)
    const a = measure ? (await drive(() => measure(mem, A, { now: NOW }))).r as any : null
    const fitted = route && a?.context ? route(event, NOW, a.context) : null
    check("P12 BASELINE · by source kind alone an upcoming local event goes to the newsletter (flyer as the alternate)", plain?.route === "newsletter" && (plain?.alternates ?? []).includes("flyer"), plain)
    check("P12 POSITIVE · measured from THIS tenant's own pieces (4 of 5 flyers answered, 0 of 5 newsletter sections), the same event goes to a FLYER — and the reason says what the audience answered", a?.context?.routeYield?.flyer?.pieces === 5 && a?.context?.routeYield?.flyer?.engaged === 4 && fitted?.route === "flyer" && /your audience answered 4 of your last 5 flyers/.test(fitted?.why ?? ""), { yield: a?.context?.routeYield, fitted })
    const b = measure ? (await drive(() => measure(mem, B2, { now: NOW }))).r as any : null
    check("P12 · TENANT-PINNED: the other workspace's scores never enter this audience (its newsletters stay its own)", (a?.context?.routeYield?.newsletter?.engaged ?? -1) === 0 && b?.context?.routeYield?.newsletter?.engaged === 5, { a: a?.context?.routeYield?.newsletter, b: b?.context?.routeYield?.newsletter })
    const unmeasured = route ? route(event, NOW, { routeYield: { flyer: { pieces: 2, engaged: 2 } }, noPublishingChannel: [], basis: "2 flyers" }) : null
    check("P12 NEGATIVE · too few pieces to compare (2 < 3) → the source's order stands and the reason says no measured response", unmeasured?.route === "newsletter" && /no measured response/.test(unmeasured?.why ?? ""), unmeasured)
    const comp: Row = { id: "ad-1", topic_title: "First-time buyer myths", status: "fresh", expires_at: ahead(5), categories: [], geo_relevance: null, raw_data: { intake: { source_kind: "meta_ad_creative" } } }
    const noAcc = route ? route(comp, NOW, { routeYield: {}, noPublishingChannel: ["refurbish", "omnipresence"], basis: "no active publishing account" }) : null
    check("P12 · a route with no publishing channel is DEMOTED, never dropped — a competitor ad's only route stays Refurbish (idea), prepared for review", noAcc?.route === "refurbish" && /review/.test(noAcc?.why ?? ""), noAcc)
  })

  // ═══ §G · THE RATE WINDOW ACROSS PROCESSES ═══════════════════════════════════════════════════════════════════════════════
  await guarded("§G", async () => {
    section("§G · P12 — the agreement's per-minute limit holds across processes (two module instances, one store)")
    const LICENSE_REF = "ZD1-FIXTURE-REDDIT-0001"
    const audit = (perMinute: number, licenseId = id()): Row[] => {
      const license = { agreementKind: "commercial_data_agreement", agreementReference: LICENSE_REF, counterparty: "Fixture counterparty", signedOn: ago(30), endpoints: ["subreddit_top_listing"], purposes: ["topic_research"], subreddits: ["*"], rateLimitPerMinute: perMinute, retentionDays: 30, deletionPropagationHours: 24, aiUse: "derived_topics_only", effectiveAt: ago(30), expiresAt: null }
      return [
        { id: id(), action: "platform.data_license.reddit.recorded", actor_user_id: id(), actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: ago(30), details: { license_id: licenseId, license, staff_role: "providers" } },
        { id: id(), action: "platform.data_license.reddit.cosigned", actor_user_id: id(), actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: ago(29), details: { license_id: licenseId, staff_role: "security" } },
      ]
    }
    const p1 = await load("lib/content-intel/reddit-scraper.ts", "?process=one")
    const p2 = await load("lib/content-intel/reddit-scraper.ts", "?process=two")
    const distinct = !!p1 && !!p2 && p1 !== p2 && fn(p1, "authorizeRedditCall") !== fn(p2, "authorizeRedditCall")
    const ask = async (mod: any, mem: MemClient) => {
      const load1 = fn(mod, "loadRedditLicenseState"), auth = fn(mod, "authorizeRedditCall")
      if (!load1 || !auth) return { allowed: null, code: "absent" } as any
      const state = await load1(mem)
      return auth({ endpoint: "subreddit_top_listing", purpose: "topic_research", subreddit: "Pensacola", state, client: mem, now: NOW })
    }
    const one = memSupabase({ superadmin_audit_log: audit(1) } as never, DB_OPTS as never)
    const d1 = await ask(p1, one), d2 = await ask(p2, one)
    check("P12 POSITIVE · process one takes the minute's only slot under a 1-a-minute agreement", d1?.allowed === true, d1)
    check("P12 NEGATIVE · process TWO (its own module instance, its own memory) is REFUSED — the window lives in the shared store, not in a process", distinct && d2?.allowed === false && d2?.code === "rate_limited", { distinct, d2 })
    const slots = rows(one, "superadmin_audit_log").filter((r) => /request_slot/.test(String(r.action)))
    check("P12 · each claim is a system row in the license's own store (actor 'system:…', no person), one per request asked", slots.length === 2 && slots.every((r) => /^system:/.test(String(r.actor_email)) && r.actor_user_id === null), slots.map((r) => ({ a: r.action, e: r.actor_email })))
    const sixty = memSupabase({ superadmin_audit_log: audit(60) } as never, DB_OPTS as never)
    const e1 = await ask(p1, sixty), e2 = await ask(p2, sixty)
    check("POSITIVE CONTROL · under a 60-a-minute agreement both processes are admitted (the refusal is the limit, not the second process)", e1?.allowed === true && e2?.allowed === true, { e1: e1?.allowed, e2: e2?.allowed })
    const refusing = memSupabase({ superadmin_audit_log: audit(60) } as never, { ...DB_OPTS } as never)
    const stateR = fn(p1, "loadRedditLicenseState") ? await fn(p1, "loadRedditLicenseState")(refusing) : null
    const blocked = { from: (t: string) => (t === "superadmin_audit_log" ? { insert: () => ({ select: async () => ({ data: null, error: { message: "permission denied" } }) }) } : refusing.from(t)) }
    const r3 = fn(p1, "authorizeRedditCall") && stateR ? await fn(p1, "authorizeRedditCall")({ endpoint: "subreddit_top_listing", purpose: "topic_research", subreddit: "Pensacola", state: stateR, client: blocked, now: NOW }) : null
    check("P12 FAIL CLOSED · a slot that cannot be recorded refuses the request (never 'nobody counted, go ahead')", r3?.allowed === false && r3?.code === "unreadable", r3)
  })

  // ═══ §H · MEASURED WINNER REFRESH — WON / LOST / UNMEASURED / CAPPED / OTHER TENANT ═══════════════════════════════════════
  await guarded("§H", async () => {
    section("§H · RA07 / P13 — the refresh's OWN measured outcome adjusts what happens next, on the campaign orchestrator's ledger")
    const produce = fn(rr, "produceOwnContentWinnerTopics")
    const start = fn(rr, "startTopicRefurbish")
    const exposed = { exposed: { impressions: true, engagements: true } }
    const SPA = id(), T_W = id()
    const pub = (pid: string, o: Row = {}) => ({ id: pid, brokerage_id: A, agent_id: AG_A, user_id: U_A, social_account_id: ACC_FB, platform: "facebook", post_type: "custom", content: "Three checks before you list: fix the gutters, repaint the door, price from this month's sales.", media_urls: [], hashtags: [], status: "published", approval_status: "approved", external_post_id: `fb-${pid.slice(0, 6)}`, published_at: ago(6), created_at: ago(6), updated_at: ago(6), ai_generated: false, post_brief: null, ...o })
    const winnerTopic = { id: T_W, brokerage_id: A, source_id: null, topic_title: "Three checks before you list", status: "used", expires_at: ahead(10), scraped_at: ago(5), categories: [], geo_relevance: null, engagement_score: 50, performance_score: 0, raw_data: { intake: { source_kind: "own_content_winner", rights: "own_content" }, dedup_key: `own_winner:${SPA}`, own_performance: { source_post_id: SPA, measuredRate: 80 / 1200, baselineRate: 0.02, baselineSample: 8, impressions: 1200 }, brand_owner_user_id: U_A, brand_owner_brokerage_id: A } }
    const refreshPost = (rid: string, o: Row = {}) => pub(rid, { content: "Before you list, walk your street like a buyer and fix the first three things you notice. Small fixes read as care.", published_at: ago(2), created_at: ago(2), ai_generated: true, post_brief: { source: "topic_refurbish", role: "master", trigger: "own_winner", topic_id: T_W }, ...o })
    const analytics = (pid: string, imp: number, eng: number, b = A) => ({ id: id(), brokerage_id: b, post_id: pid, platform: "facebook", impressions: imp, engagements: eng, measured_at: ago(1), metadata: exposed })
    const baseline = (b = A) => ({ brokerage_id: b, platform: "facebook", post_type: "custom", posts_measured: 8, engagement_rate: 0.02 })
    const outcomeRows = (mem: MemClient) => rows(mem, "agent_action_ledger").filter((r) => r.system_source === "own_winner_refresh_outcome")
    const pool = (mem: MemClient) => rows(mem, "content_topic_bank")

    // WON
    const R_WIN = id()
    const won = trendWorld({ content_topic_bank: [winnerTopic], social_posts: [pub(SPA), refreshPost(R_WIN)], social_media_analytics: [analytics(SPA, 1200, 80), analytics(R_WIN, 2000, 300)], social_post_baselines_28d: [baseline()] })
    const r1 = produce ? (await drive(() => produce(won, A, { now: NOW }))).r as any : undefined
    const o1 = outcomeRows(won).find((r) => r.subject_id === R_WIN)
    const ro = o1?.detail?.refresh_outcome
    check("RA07 POSITIVE · a REAL measured refresh winner (15% against the tenant's own 2% baseline, 8 posts, 2,000 impressions) is recorded as WON", r1?.refreshOutcomes?.some((x: any) => x.postId === R_WIN && x.verdict === "refresh_won") && ro?.verdict === "refresh_won" && ro?.measured?.refresh_rate === 0.15 && ro?.measured?.baseline_rate === 0.02 && ro?.measured?.baseline_sample === 8 && ro?.measured?.impressions === 2000, { outcomes: r1?.refreshOutcomes, ro })
    check("RA07 · ATTRIBUTION + SAMPLE on the row; NOT SHARED with another office; NO FINANCIAL RETURN assumed (no money figure anywhere in it)", /own social_media_analytics row/.test(ro?.attribution ?? "") && /not shared/.test(ro?.sharing ?? "") && ro?.financial_return === "not assumed" && !/revenue|\$\s?\d|return on|roi\b|gci|commission/i.test(JSON.stringify(ro?.measured ?? {})), ro && { attribution: ro.attribution, sharing: ro.sharing, fin: ro.financial_return })
    check("RA07 · the ledger row is the campaign orchestrator's decision (send_touch) on that refresh post", o1?.outcome === "send_touch" && /decision\.send_touch$/.test(String(o1?.action ?? "")) && /campaign_orchestrator/.test(JSON.stringify(o1 ?? {})), o1 && { outcome: o1.outcome, action: o1.action })
    const variant = pool(won).find((t) => t.raw_data?.dedup_key === `own_winner_variant:${R_WIN}`)
    check("P13 · THE STRATEGY ADJUSTS: ONE variant is filed (generation 2) that keeps the angle and avoids the channel the refresh used", variant?.raw_data?.refresh_strategy?.from === "refresh_won" && variant?.raw_data?.refresh_strategy?.avoid_platform === "facebook" && variant?.raw_data?.refresh_strategy?.generation === 2, variant?.raw_data?.refresh_strategy)
    check("NEGATIVE (CARRIED) · a refresh is still never re-filed as a NEW winner (no own_winner:<refresh> topic)", !pool(won).some((t) => t.raw_data?.dedup_key === `own_winner:${R_WIN}`) && r1?.verdicts?.some((v: any) => v.postId === R_WIN && v.start === false && /never re-filed as a new winner/.test(v.reason)), r1?.verdicts)
    const again = produce ? (await drive(() => produce(won, A, { now: NOW }))).r as any : undefined
    check("RA07 · IDEMPOTENT: measuring again records nothing twice and files no second variant", outcomeRows(won).filter((r) => r.subject_id === R_WIN).length === 1 && pool(won).filter((t) => t.raw_data?.dedup_key === `own_winner_variant:${R_WIN}`).length === 1 && !!again, outcomeRows(won).length)
    // the variant goes to ANOTHER channel (the creative step reads refresh_strategy)
    const v = start && variant ? (await drive(() => start(won, { brokerageId: A, topicId: variant.id, now: NOW }, { creative: creativeSeams("Walk your street the way a buyer would, then handle the first three things you see before the photos. It shows care. #SellingTips") }))).r as any : undefined
    const vPost = rows(won, "social_posts").find((p) => p.post_brief?.topic_id === variant?.id && p.post_brief?.role === "master")
    check("P13 · the variant's master is filed on a DIFFERENT channel than the winning refresh (LinkedIn, not Facebook), pending approval, with its strategy on the brief", v?.started === true && vPost?.platform === "linkedin" && vPost?.approval_status === "pending" && vPost?.post_brief?.refresh_strategy?.avoid_platform === "facebook", { v, platform: vPost?.platform })
    const insPost = world ? rows(world, "social_posts").find((p) => p.post_brief?.role === "master" && p.post_brief?.campaign) : null
    check("POSITIVE CONTROL · without a refresh strategy the master takes the sender's first channel (Facebook) — the channel move is the strategy, not the fixture", insPost?.platform === "facebook", insPost?.platform)

    // LOST
    const R_LOSE = id()
    const lost = trendWorld({ content_topic_bank: [winnerTopic], social_posts: [pub(SPA), refreshPost(R_LOSE)], social_media_analytics: [analytics(SPA, 1200, 80), analytics(R_LOSE, 2000, 10)], social_post_baselines_28d: [baseline()] })
    const r2 = produce ? (await drive(() => produce(lost, A, { now: NOW }))).r as any : undefined
    const o2 = outcomeRows(lost).find((r) => r.subject_id === R_LOSE)?.detail?.refresh_outcome
    check("RA07 / P13 · a refresh that LOST on a real sample (0.5% against 2%, 2,000 impressions) RETIRES the angle: the source winner is not refreshed again", o2?.verdict === "refresh_lost" && o2?.strategy?.action === "retire_angle" && o2?.source_post_id === SPA && r2?.verdicts?.some((x: any) => x.postId === SPA && x.start === false && /retired/.test(x.reason)) && r2?.winners === 0, { o2, verdicts: r2?.verdicts })
    check("RA07 NEGATIVE (CARRIED — the base never filed variants) · a loser yields no variant and no new winner topic", !pool(lost).some((t) => /own_winner_variant:/.test(String(t.raw_data?.dedup_key ?? ""))) && pool(lost).filter((t) => t.raw_data?.dedup_key === `own_winner:${SPA}`).length === 1, pool(lost).map((t) => t.raw_data?.dedup_key))
    const SPC = id()
    const ctl = trendWorld({ social_posts: [pub(SPC)], social_media_analytics: [analytics(SPC, 1200, 80)], social_post_baselines_28d: [baseline()] })
    const rc = produce ? (await drive(() => produce(ctl, A, { now: NOW }))).r as any : undefined
    check("POSITIVE CONTROL · the same winning post with NO losing refresh is still a winner (the retirement is the loss, not the post)", rc?.verdicts?.some((x: any) => x.postId === SPC && x.start === true) && rc?.winners === 1, rc?.verdicts)

    // ABSENT EVIDENCE
    const R_NONE = id()
    const none = trendWorld({ content_topic_bank: [winnerTopic], social_posts: [pub(SPA), refreshPost(R_NONE)], social_media_analytics: [analytics(SPA, 1200, 80)], social_post_baselines_28d: [baseline()] })
    const r3 = produce ? (await drive(() => produce(none, A, { now: NOW }))).r as any : undefined
    check("RA07 NEGATIVE · ABSENT EVIDENCE, NO WINNER CLAIM: an unmeasured refresh is 'inconclusive' — no ledger claim, no variant, nothing retired", r3?.refreshOutcomes?.some((x: any) => x.postId === R_NONE && x.verdict === "inconclusive") && outcomeRows(none).length === 0 && !pool(none).some((t) => /own_winner_variant:/.test(String(t.raw_data?.dedup_key ?? ""))), { outcomes: r3?.refreshOutcomes, ledger: outcomeRows(none).length })

    // GENERATION CAP
    const R_G2 = id()
    const capped = trendWorld({ content_topic_bank: [winnerTopic], social_posts: [pub(SPA), refreshPost(R_G2, { post_brief: { source: "topic_refurbish", role: "master", trigger: "own_winner", topic_id: T_W, refresh_strategy: { from: "refresh_won", generation: 2, avoid_platform: "linkedin" } } })], social_media_analytics: [analytics(SPA, 1200, 80), analytics(R_G2, 2000, 300)], social_post_baselines_28d: [baseline()] })
    await (produce ? drive(() => produce(capped, A, { now: NOW })) : Promise.resolve(null))
    const o4 = outcomeRows(capped).find((r) => r.subject_id === R_G2)
    check("RA07 · BOUNDED LOOP: a generation-2 winner is recorded but makes nothing more (decision do_nothing, strategy hold, no variant)", o4?.outcome === "do_nothing" && o4?.detail?.refresh_outcome?.strategy?.action === "hold" && !pool(capped).some((t) => t.raw_data?.dedup_key === `own_winner_variant:${R_G2}`), o4 && { outcome: o4.outcome, strategy: o4.detail?.refresh_outcome?.strategy })

    // NO PRIVATE CROSS-TENANT DATA
    const SPB = id()
    const cross = trendWorld({ social_posts: [pub(SPB, { brokerage_id: B2, agent_id: AG_B, user_id: U_B, social_account_id: ACC_B })], social_media_analytics: [analytics(SPB, 1000, 400, B2)], social_post_baselines_28d: [baseline(B2)] })
    const r5 = produce ? (await drive(() => produce(cross, A, { now: NOW }))).r as any : undefined
    check("RA07 NEGATIVE (CARRIED) · NO PRIVATE CROSS-TENANT DATA: another workspace's 40% post and its baseline never reach this tenant (unknown, nothing filed)", r5?.status === "unknown" && r5?.deliveredPosts === 0 && !pool(cross).some((t) => String(t.raw_data?.dedup_key ?? "").includes(SPB)), r5 && { status: r5.status, delivered: r5.deliveredPosts })
    const refused = trendWorld({ content_topic_bank: [winnerTopic], social_posts: [pub(SPA), refreshPost(id())], social_media_analytics: [analytics(SPA, 1200, 80)], social_post_baselines_28d: [baseline()] })
    const blockedLedger = new Proxy(refused, { get: (t: any, k) => (k === "from" ? (tb: string) => (tb === "agent_action_ledger" ? { select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { message: "permission denied" } }) }) }) }) } : t.from(tb)) : t[k]) })
    const r6 = produce ? (await drive(() => produce(blockedLedger, A, { now: NOW }))).r as any : undefined
    check("RA07 FAIL CLOSED · earlier outcomes unreadable → no winner is re-filed on a strategy nobody could read (unknown, said)", r6?.status === "unknown" && /could not be read/.test(r6?.reason ?? "") && r6?.filed === 0, r6 && { status: r6.status, reason: r6.reason })
  })

  // ═══ §I · SOURCE CHOICE BY MEASURED YIELD (pure) ═════════════════════════════════════════════════════════════════════════
  await guarded("§I", async () => {
    section("§I · P20 — acquisition source choice by measured yield, with a sample floor")
    const rank = fn(themes, "rankTopicSourcesByYield"), next = fn(themes, "nextLegalTopicSource"), fromKinds = fn(themes, "topicSourceYieldsFromKinds")
    const y = fromKinds ? fromKinds([{ kind: "website_question", filed: 10, used: 2, delivered: null }, { kind: "local_fact", filed: 8, used: 6, delivered: null }, { kind: "reddit_thread", filed: 50, used: 50, delivered: null }]) : []
    const r = rank ? rank(y) : null
    check("P20 POSITIVE · the running source with the best measured yield is chosen (local news and calendars: 6 of 8 seeded a piece, over your visitors' questions at 2 of 10)", r?.choice?.key === "local_news_calendars" && /chosen by measured yield/.test(r?.choice?.why ?? ""), r?.choice)
    check("P20 NEGATIVE · a HELD source is never chosen on yield, however well it measured (Reddit: 50 of 50, held without an agreement)", !!r && !(r.ranked ?? []).some((x: any) => x.key === "reddit_public"), r?.ranked?.map((x: any) => x.key))
    const delivered = rank && fromKinds ? rank(fromKinds([{ kind: "website_question", filed: 10, used: 9, delivered: 6 }, { kind: "local_fact", filed: 10, used: 10, delivered: 1 }])) : null
    check("P20 · DELIVERED beats merely USED where delivery was measured (6 delivered of 10 over 1 of 10, whatever the use counts)", delivered?.choice?.key === "first_party_questions" && delivered?.ranked?.[0]?.basis === "delivered", delivered?.ranked)
    const few = rank && fromKinds ? rank(fromKinds([{ kind: "local_fact", filed: 3, used: 3, delivered: null }])) : null
    const n0 = next ? next("reddit_public") : null, n1 = next && few ? next("reddit_public", fromKinds([{ kind: "local_fact", filed: 3, used: 3, delivered: null }])) : null
    check("P20 NEGATIVE · under the sample floor nothing is chosen on yield, and the static ladder order stands (the same row as with no yields at all)", few?.choice === null && few?.ranked?.[0]?.basis === "too_few" && !!n0 && n1?.key === n0?.key, { few: few?.ranked, n0: n0?.key, n1: n1?.key })
  })

  // ═══ §K · THE LEAD CONTACT WATERFALL BY MEASURED YIELD — THE REAL DRAIN, TWO TENANTS ════════════════════════════════════
  await guarded("§K", async () => {
    section("§K · P20 — the lead's contact source is chosen by THIS tenant's measured yield (cost per verified field, per converted Contact)")
    const orch = await load("lib/lead-pipeline/enrichment-orchestrator.ts")
    const lec = await load("lib/enrichment/lead-enrichment-core.ts")
    const rail = await load("lib/ai-isa/property-lookup-rail.ts")
    check("LOAD the real drain (enrichment-orchestrator) and the real lead queue writer, from ROOT", !orch.__err && !lec.__err && !!fn(orch, "processEnrichmentQueue") && !!fn(lec, "queueLeadEnrichment"), { orch: orch.__err, lec: lec.__err })
    const KA = id(), KB = id(), KC = id()
    /** One provider's measured history for a tenant: n answered leads at `unit` each; `verified` of them verified, `converted` became Contacts. */
    const history = (b: string, provider: "versium" | "batchdata", n: number, verified: number, converted: number, unit: number) => {
      const ledger: Row[] = [], leads: Row[] = []
      for (let i = 0; i < n; i++) {
        const lid = id()
        ledger.push({ id: id(), brokerage_id: b, agent_id: null, lead_id: lid, vendor_name: provider, usage_type: provider === "versium" ? "contact_append" : "skip_trace", units_used: 1, cost_per_unit: unit, total_cost: unit, request_metadata: { answered_by: provider }, created_at: ago(5 + i) })
        leads.push({ id: lid, brokerage_id: b, first_name: "History", last_name: `Lead ${i}`, email: `history.${lid.slice(0, 6)}@example.test`, email_verified: i < verified, contact_id: i < converted ? id() : null, converted_at: null, enrichment_provider: provider === "versium" ? "versium_contact_append" : "batchdata_skip_trace", created_at: ago(20) })
      }
      return { ledger, leads }
    }
    const target = (b: string, o: Row = {}): Row => ({ id: id(), brokerage_id: b, first_name: "Jordan", last_name: "Reyes", email: null, phone: null, address: "100 Fixture Way", city: "Pensacola", state: "FL", zip_code: "32501", contact_id: null, agent_id: null, is_active: true, lifecycle_state: "unconsented", source: "website", last_enriched_at: null, enrichment_profile: {}, enrichment_status: null, created_at: ago(0.01), ...o })
    // Tenant A: Versium's emails verify (8 of 10 at $0.05 → $0.06 each); BatchData's rarely do (2 of 10 at $0.07 → $0.35 each).
    // Tenant B: the reverse (Versium 1 of 10 → $0.50; BatchData 9 of 10 → $0.08). Tenant C: 3 answered each — under the floor.
    const hA = [history(KA, "versium", 10, 8, 3, 0.05), history(KA, "batchdata", 10, 2, 0, 0.07)]
    const hB = [history(KB, "versium", 10, 1, 0, 0.05), history(KB, "batchdata", 10, 9, 4, 0.07)]
    const hC = [history(KC, "versium", 3, 0, 0, 0.05), history(KC, "batchdata", 3, 3, 3, 0.07)]
    let yieldReads: string[] = []
    const drainWorld = (targets: Row[], refuse?: Record<string, string>) => {
      const mem = memSupabase({
        brokerages: [KA, KB, KC].map((b, i) => ({ id: b, name: `Fixture ${i}`, status: "active" })),
        users: [], agents: [], contacts: [],
        leads: [...[...hA, ...hB, ...hC].flatMap((h) => h.leads), ...targets],
        vendor_usage_tracking: [...hA, ...hB, ...hC].flatMap((h) => h.ledger),
        lead_enrichment_queue: [], lifecycle_events: [], manager_signals: [], agent_action_ledger: [], manager_completions: [], automation_errors: [],
        person_identities: [], person_identity_evidence: [], lead_score_history: [], assignment_rules: [], transactions: [], listings: [],
        activities: [], notifications: [], protected_research_attributes: [], contact_consent_events: [], ai_isa_settings: [],
        organization_members: [], teams: [], team_members: [], locations: [],
      } as never, { ...DB_OPTS, ...(refuse ? { refuse } : {}) } as never)
      G.__ZD1.mem = mem
      // COUNT the yield read (the select that names the contact-point columns) — the memo and dedup-first checks read this.
      return new Proxy(mem, { get: (t: any, k) => (k === "from" ? (tb: string) => { const q = t.from(tb); if (tb === "vendor_usage_tracking") { const sel = q.select.bind(q); q.select = (cols: string, ...rest: unknown[]) => { if (/usage_type/.test(String(cols)) && /lead_id/.test(String(cols))) yieldReads.push(String(cols)); return sel(cols, ...rest) } } return q } : t[k]) }) as MemClient
    }
    const prevKey = process.env.BATCHDATA_API_KEY, prevInline = process.env.ENRICHMENT_INLINE_DRAIN
    process.env.BATCHDATA_API_KEY = "fixture-not-a-key"; process.env.ENRICHMENT_INLINE_DRAIN = "off"
    /** Queue the target through the REAL writer, run ONE drain tick for its tenant, return the paid-leg order and the queue row. */
    const run = async (b: string, leads: Row[], o: { versium?: "match" | "miss"; batchdata?: "match" | "miss"; bdAllowed?: boolean; refuse?: Record<string, string> } = {}) => {
      const d = G.__ZD1.drain
      d.calls = []; d.meter = []; d.versium = o.versium ?? "match"; d.batchdata = o.batchdata ?? "match"; d.bdAllowed = o.bdAllowed ?? true
      yieldReads = []
      const mem = drainWorld(leads, o.refuse)
      const queued: any[] = []
      for (const l of leads) queued.push((await drive(() => lec.queueLeadEnrichment({ leadId: l.id, brokerageId: b, triggerType: "lead_captured", supabase: mem, inlineDrain: false }))).r)
      const tick = await drive(() => orch.processEnrichmentQueue(b, { supabase: mem }))
      const q = rows(mem, "lead_enrichment_queue").filter((r) => leads.some((l) => l.id === r.lead_id))
      const paid = d.calls.filter((c: { provider: string }) => c.provider === "versium" || c.provider === "batchdata").map((c: { provider: string }) => c.provider)
      return { queued, tick, q, paid, calls: d.calls.map((c: { provider: string }) => c.provider), lead: rows(mem, "leads").find((r) => r.id === leads[0]?.id), reads: yieldReads.length }
    }
    try {
      const a = await run(KA, [target(KA)], { versium: "match" })
      const aRes = a.q[0]?.enrichment_results ?? {}
      check("P20 POSITIVE · tenant A (Versium $0.06 per verified email against BatchData's $0.35) asks VERSIUM first, the order recorded as MEASURED with its figures on the row", a.paid[0] === "versium" && aRes.route_order === "measured_yield" && /versium \$0\.06 per verified email/.test(String(aRes.route_why ?? "")) && /batchdata \$0\.35/.test(String(aRes.route_why ?? "")), { queued: a.queued, paid: a.paid, res: aRes, threw: a.tick.threw })
      check("P20 · the cheaper ADEQUATE source answered, so the dearer one was never asked (tenant A: no BatchData call, no PeopleData call after a Versium hit — CARRIED: the base asks Versium first for every tenant; the CONTRAST below is the half that moves)", a.paid.join(">") === "versium" && !a.calls.includes("peopledata") && /^versium\./.test(String(a.lead?.email ?? "")), { calls: a.calls, email: a.lead?.email })
      const b = await run(KB, [target(KB)], { batchdata: "match" })
      const bRes = b.q[0]?.enrichment_results ?? {}
      check("P20 CONTRAST · tenant B (BatchData $0.08 per verified email, 9 of 10; Versium $0.50, 1 of 10) asks BATCHDATA first — the same drain, a different source order", b.paid[0] === "batchdata" && bRes.route_order === "measured_yield" && /asks batchdata first/.test(String(bRes.route_why ?? "")) && /^batchdata\./.test(String(b.lead?.email ?? "")), { paid: b.paid, res: bRes, email: b.lead?.email, threw: b.tick.threw })
      check("P20 · tenant B's BatchData answered — Versium (its expensive fallback) was NOT asked", b.paid.join(">") === "batchdata" && !b.calls.includes("versium"), b.calls)
      const miss = await run(KB, [target(KB)], { batchdata: "miss", versium: "match" })
      check("P20 · FALLBACK ONLY WHEN NEEDED: BatchData found nothing for tenant B → Versium is asked next, and its answer is kept", miss.paid.join(">") === "batchdata>versium" && /^versium\./.test(String(miss.lead?.email ?? "")) && miss.q[0]?.status === "completed", { paid: miss.paid, email: miss.lead?.email, status: miss.q[0]?.status })
      const capped = await run(KB, [target(KB)], { bdAllowed: false, versium: "match" })
      check("P20 · WITHIN CAP: tenant B's measured route puts BatchData first, its monthly cap refuses → BatchData is not called and the fallback is asked (each provider keeps its own cap)", capped.paid.join(">") === "versium" && !capped.calls.includes("batchdata") && /^versium\./.test(String(capped.lead?.email ?? "")) && /route batchdata>versium/.test(String(capped.q[0]?.enrichment_results?.note ?? "")), { calls: capped.calls, note: capped.q[0]?.enrichment_results?.note })
      const both = await run(KB, [target(KB)], { batchdata: "miss", versium: "miss" })
      check("P20 · both overlapping sources miss → PeopleData is asked last (owner ruling: 'People Data Labs only when Versium misses' — it is never reordered)", both.calls.join(">") === "batchdata>versium>peopledata", both.calls)
      const c = await run(KC, [target(KC)], { versium: "match" })
      const cRes = c.q[0]?.enrichment_results ?? {}
      check("P20 NEGATIVE · UNDER THE SAMPLE FLOOR (3 answered each, 5 needed) no yield is claimed — the documented price order stands (Versium first) and the row says why", c.paid[0] === "versium" && cRes.route_order === "documented_price" && /under the sample floor/.test(String(cRes.route_why ?? "")), { paid: c.paid, res: cRes })
      const refused = await run(KB, [target(KB)], { batchdata: "match", refuse: { vendor_usage_tracking: "permission denied for table vendor_usage_tracking" } })
      const rRes = refused.q[0]?.enrichment_results ?? {}
      check("P20 FAIL CLOSED · the cost ledger cannot be read → no measurement is invented: documented order (Versium first), the refusal named on the row", refused.paid[0] === "versium" && rRes.route_order === "documented_price" && /refused/.test(String(rRes.route_why ?? "")), { paid: refused.paid, res: rRes })
      const two = await run(KB, [target(KB), target(KB, { first_name: "Morgan" })], { batchdata: "match" })
      check("P20 · the yield is read ONCE per drain for the tenant (two leads queued, one ledger read), and both leads follow it", two.reads === 1 && two.paid.join(">") === "batchdata>batchdata", { reads: two.reads, paid: two.paid })
      const dedup = await run(KB, [target(KB, { email: "already.here@example.test" })])
      check("P20 DEDUP FIRST (CARRIED) · a lead that already holds an email buys nothing — no contact provider is asked", !dedup.paid.length, { calls: dedup.calls })
      check("P20 DEDUP FIRST (CARRIED — the base reads no yield at all; the read-counter control below is what goes red there) · …and no yield is read for it", dedup.reads === 0, dedup.reads)
      check("POSITIVE CONTROL · the read counter sees a yield read (tenant B's measured run read the ledger once)", b.reads === 1, b.reads)
      // The pure ranker, over the real export (no drain): a tie, and PeopleData's slot.
      const rank = fn(rail, "rankContactRouteByMeasuredYield")
      const yieldOf = (p: string, spend: number, ans: number, ver: number, conv: number) => ({ provider: p, spendUsd: spend, chargedCalls: ans, answeredLeads: ans, verifiedFields: ver, convertedContacts: conv, costPerVerifiedFieldUsd: ver ? spend / ver : null, costPerConvertedContactUsd: conv ? spend / conv : null })
      const route = { capability: "owner_contact", providers: ["versium", "batchdata", "peopledata"], reason: "documented" }
      const tie = rank ? rank(route, { brokerageId: KA, windowDays: 90, yields: { versium: yieldOf("versium", 1, 10, 5, 2), batchdata: yieldOf("batchdata", 1, 10, 5, 2) }, blind: null }) : null
      check("P20 · a tie on both measures changes nothing — the documented price order breaks it, and says so", tie?.measured === false && tie?.route?.providers?.join(">") === "versium>batchdata>peopledata" && /tie/.test(tie?.why ?? ""), tie)
      const flip = rank ? rank(route, { brokerageId: KB, windowDays: 90, yields: { versium: yieldOf("versium", 1, 10, 1, 0), batchdata: yieldOf("batchdata", 1, 10, 9, 0), peopledata: yieldOf("peopledata", 0.1, 10, 10, 10) }, blind: null }) : null
      check("P20 · only the overlap moves: PeopleData keeps the last slot even when its own figures look best", flip?.route?.providers?.join(">") === "batchdata>versium>peopledata", flip?.route?.providers)
      const conv = rank ? rank(route, { brokerageId: KB, windowDays: 90, yields: { versium: yieldOf("versium", 1, 10, 4, 1), batchdata: yieldOf("batchdata", 1, 10, 4, 4) }, blind: null }) : null
      check("P20 · equal cost per verified field → cost per CONVERTED Contact decides (BatchData: 4 Contacts for the same spend)", conv?.measured === true && conv?.route?.providers?.[0] === "batchdata", conv?.route?.providers)
    } finally {
      if (prevKey === undefined) delete process.env.BATCHDATA_API_KEY; else process.env.BATCHDATA_API_KEY = prevKey
      if (prevInline === undefined) delete process.env.ENRICHMENT_INLINE_DRAIN; else process.env.ENRICHMENT_INLINE_DRAIN = prevInline
    }
  })

  // ═══ §L · THE BRIEF FROM THE TREND'S OWN EVIDENCE — TWO TRENDS, TWO BRIEFS ═══════════════════════════════════════════════
  await guarded("§L", async () => {
    section("§L · Z12 / RA05 — what a trend teaches and its original angle come from ITS evidence (recurring terms, questions, territory, own clients, voice)")
    const w = world ?? trendWorld()
    const compose = fn(intake, "composeTrendCampaignBrief")
    const ins = byTheme(w, "theme_insurance"), dp = byTheme(w, "theme_down_payment")
    const brief = (row: Row | null, voice?: string) => (compose && row ? compose({ id: row.id, title: row.topic_title, raw_data: row.raw_data, categories: row.categories, geo_relevance: row.geo_relevance }, { route: "omnipresence", why: "" }, voice === undefined ? undefined : { voice }) : null)
    const bi = brief(ins), bd = brief(dp)
    const rec = ins?.raw_data?.topic_evidence?.recurring
    check("Z12 · the trend row RECORDS what its questions keep returning to — single terms only (each in ≥ 2 reworded questions), the question count and the territory community", JSON.stringify(rec?.terms) === JSON.stringify(["flood", "deductible", "hurricane", "policy"]) && rec?.question_threads === 3 && rec?.threads === 4 && JSON.stringify(rec?.places) === JSON.stringify(["Pensacola"]) && (rec?.terms ?? []).every((t: string) => /^[a-z]+$/.test(t)), rec)
    check("Z12 POSITIVE · the insurance brief TEACHES from its evidence: the recurring terms, 3 of the 4 observations were questions, seen in your own territory", /the questions keep returning to flood, deductible, hurricane and policy/.test(bi?.teaches ?? "") && /3 of the 4 observations this week were questions/.test(bi?.teaches ?? "") && /your own territory \(Pensacola\)/.test(bi?.teaches ?? ""), bi?.teaches)
    check("Z12 · its ORIGINAL ANGLE is shaped by the evidence: questions → one short answer per recurring term, in that order, Pensacola specifics", /4 short answers, one each for flood, deductible, hurricane and policy/.test(bi?.original_angle ?? "") && /Pensacola specifics only you can document/.test(bi?.original_angle ?? "") && /no source wording, no source artwork/.test(bi?.original_angle ?? ""), bi?.original_angle)
    check("Z12 CONTRAST · the down-payment brief is built from ITS evidence: its own terms (assistance, program), 2 of 3 questions, and the tenant's own clients asked it too — so it opens with their question", /returning to assistance and program/.test(bd?.teaches ?? "") && /2 of the 3 observations/.test(bd?.teaches ?? "") && /your own visitors and clients asked it too/.test(bd?.teaches ?? "") && /^Open with the question your own clients asked\./.test(bd?.original_angle ?? "") && /2 short answers, one each for assistance and program/.test(bd?.original_angle ?? ""), bd && { teaches: bd.teaches, angle: bd.original_angle })
    const words = (x: string) => new Set(x.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 3))
    const jac = (a: string, b: string) => { const A1 = words(a), B1 = words(b); const inter = [...A1].filter((t) => B1.has(t)).length; return inter / Math.max(1, new Set([...A1, ...B1]).size) }
    const textOf = (b: any) => `${b?.teaches ?? ""} ${b?.original_angle ?? ""} ${b?.proof_needed ?? ""}`
    // What the EVIDENCE contributed: a brief's words minus the composer's own vocabulary. The vocabulary is DERIVED from the product: what the
    // same composer writes for two placeholder rows that exercise every evidence branch (asking + own clients + territory; not asking +
    // outside the territory), with the placeholder tokens (qq…) removed — so connective template words never count as substance, and
    // no hand-kept word list decides what "different" means. Two trends must differ in what is left: subject, terms, place.
    const frameRow = (asking: boolean) => ({ id: "frame", title: "Qqsubject qqtopic", categories: [], geo_relevance: null, raw_data: {
      trend_signal: { claims_trend: true, tier: "rising", question_frequency: asking ? 0.9 : 0.1, corroboration: { independent_sources: 2, sources: asking ? ["your own visitors and clients"] : ["qqsource"] }, velocity: { basis: "qqbasis", current: 3 }, engagement: { label: "none" } },
      topic_evidence: { recurring: { terms: ["qqalpha", "qqbeta"], question_threads: asking ? 2 : 0, threads: 3, communities: ["qqcomm"], places: asking ? ["Qqplace"] : [] } } } })
    const frame = new Set<string>()
    for (const asking of [true, false]) if (compose) for (const t of words(textOf(compose(frameRow(asking), { route: "omnipresence", why: "" })))) if (!t.startsWith("qq")) frame.add(t)
    const evWords = (b: any) => new Set([...words(textOf(b))].filter((t) => !frame.has(t)))
    const ei = evWords(bi), ed = evWords(bd)
    const evOverlap = [...ei].filter((t) => ed.has(t)).length / Math.max(1, new Set([...ei, ...ed]).size)
    const overlap = bi && bd ? jac(textOf(bi), textOf(bd)) : 1
    // The rule: whatever the two briefs share beyond the composer's vocabulary must be something their EVIDENCE shares (the same territory,
    // the same velocity wording) — and each brief carries at least four evidence words the other does not (subject and terms).
    const sharedEv = [...ei].filter((t) => ed.has(t))
    const sharedEvidence = (() => { const a = words(`${ins?.raw_data?.trend_signal?.velocity?.basis ?? ""} ${(ins?.raw_data?.topic_evidence?.recurring?.places ?? []).join(" ")}`); const b = words(`${dp?.raw_data?.trend_signal?.velocity?.basis ?? ""} ${(dp?.raw_data?.topic_evidence?.recurring?.places ?? []).join(" ")}`); return new Set([...a].filter((t) => b.has(t))) })()
    const onlyI = [...ei].filter((t) => !ed.has(t)), onlyD = [...ed].filter((t) => !ei.has(t))
    check(`Z12 CONTRAST · two trends, MATERIALLY different briefs: beyond the composer's own ${frame.size}-word vocabulary, insurance carries ${onlyI.length} evidence words down payment lacks and down payment ${onlyD.length} the other lacks (≥ 4 each); the ${sharedEv.length} they share (${sharedEv.join(", ")}) are all words their evidence itself shares (territory, velocity wording); neither names the other's terms (whole-text overlap ${overlap.toFixed(2)} published, vocabulary included; evidence-word overlap ${(evOverlap * 100).toFixed(0)}%)`, ei.size > 0 && ed.size > 0 && onlyI.length >= 4 && onlyD.length >= 4 && sharedEv.every((t) => sharedEvidence.has(t)) && !/flood|deductible|hurricane/.test(textOf(bd)) && !/assistance|program/.test(textOf(bi)), { sharedEv, sharedEvidence: [...sharedEvidence], onlyI, onlyD })
    // POSITIVE CONTROL for the contrast rule: a composer that ignored the evidence (two briefs, one subject) would share its subject and terms.
    const twin = brief(ins && { ...ins, id: "twin" })
    const eT = evWords(twin)
    check("POSITIVE CONTROL · the contrast rule sees a non-difference — the same trend composed twice leaves ZERO evidence words unique to either side (so it would fail the ≥ 4 rule)", eT.size > 0 && [...ei].filter((t) => !eT.has(t)).length === 0 && [...eT].filter((t) => !ei.has(t)).length === 0)
    const same = brief(ins)
    const es = evWords(same)
    check("POSITIVE CONTROL · the overlap measure sees sameness — the insurance brief against itself shares 100% of its evidence words (deterministic: the same evidence, the same brief)", ei.size > 0 && [...ei].every((t) => es.has(t)) && es.size === ei.size && JSON.stringify(bi) === JSON.stringify(same))
    // NEVER COPIED: no stored question, and no 4-word run of one, appears anywhere in either brief.
    const grams = (x: string) => { const t = x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); return new Set(t.slice(0, Math.max(0, t.length - 3)).map((_, i) => t.slice(i, i + 4).join(" "))) }
    const copied = (b: any) => { const g = grams(JSON.stringify(b ?? {})); return [...Q_INSURANCE, ...Q_DOWN_PAYMENT].filter((q) => [...grams(q)].some((x) => g.has(x))) }
    check("RA06 NEGATIVE · NO COPIED TEXT — not one 4-word run of any stored question appears in either brief (single terms and counts only)", !!bi && !!bd && copied(bi).length === 0 && copied(bd).length === 0, { ins: copied(bi), dp: copied(bd) })
    check("POSITIVE CONTROL · the copy finder flags a brief that carries a stored question", copied({ teaches: `People ask: ${Q_INSURANCE[1]}` }).length === 1)
    // THE TENANT'S VOICE AND PERSONA — read from the sender voice brief the creative step loads; never the sender's name.
    const voiceBrief = "SENDER VOICE BRIEF v-fixture — write AS this sender from the first word.\nSender: Avery Agent · Harbor Fixture Realty (agent voice)\nTone: warm · Formality: casual · Style: short sentences\nWho they write for (their stated audience): first-time buyers relocating for work"
    const bv = brief(ins, voiceBrief)
    check("Z12 · the TENANT'S VOICE shapes the angle and its PERSONA the audience (from its own voice settings) — and the sender's name never enters the brief", /in your voice \(warm, casual, short sentences\)/.test(bv?.original_angle ?? "") && /first-time buyers relocating for work/.test(bv?.audience ?? "") && !/Avery|Harbor Fixture/.test(JSON.stringify(bv ?? {})), bv && { angle: bv.original_angle, audience: bv.audience })
    check("POSITIVE CONTROL · without a voice the angle says 'in your own voice' (the cue is the tenant's settings, not a constant)", /in your own voice/.test(bi?.original_angle ?? "") && !/in your voice \(/.test(bi?.original_angle ?? ""))
    // The writer is steered by it: the creative step's prompt (the counted model stand-in records it) carries the evidence-built angle in the sender's voice.
    const steer = G.__ZD1.prompts.find((p: string) => /flood, deductible, hurricane and policy/.test(p))
    check("Z12 · THE WRITER IS STEERED BY THE EVIDENCE: §E's creative prompt carried the insurance angle (its recurring terms) in the sender's voice (warm, plain and local)", !!steer && /in your voice \(warm, plain and local\)/.test(steer), G.__ZD1.prompts.map((p: string) => p.slice(0, 160)))
  })

  // ═══ §M · A REAL LADDER PRODUCER FROM FIRST-PARTY DATA — THE SITE'S OWN SEARCH LOG, NO EXTERNAL FETCH ════════════════════════
  await guarded("§M", async () => {
    section("§M · Z13 / RA05 — while a platform is held, a first-party producer (the tenant's own site and portal search log) feeds the ONE pool; rights on every row; no fetch")
    const sd = await load("lib/content-intel/search-demand.ts")
    const scan = fn(sd, "runSearchDemandScan"), cron = fn(sd, "runSearchDemandCron")
    check("LOAD · lib/content-intel/search-demand.ts runSearchDemandScan / runSearchDemandCron (the search-demand survivor) and its production intake", !!scan && !!cron && typeof sd.productionTopicIntake === "function", sd.__err)
    if (!scan || !cron) return
    const C1 = id(), C2 = id(), C3 = id(), C4 = id(), D1 = id(), D2 = id(), D3 = id(), C_TEN = id()
    const SECRET = "SECRET-PHRASE call 850-555-0100 at 12 Elm Street"
    const log = (o: { b: string; c: string | null; f: string[]; city?: string; n: number; d: number }) => ({ id: id(), brokerage_id: o.b, contact_id: o.c, created_at: ago(o.d), query_text: `${SECRET} ${o.f.join(" ")}`, extracted_filters: { city: o.city ?? "Pensacola", state: "FL", features: o.f, intent: "browsing" }, result_count: o.n, lead_id: null, metadata: {} })
    const searchLog = (tenantC = false) => [
      log({ b: A, c: C1, f: ["pool"], n: 0, d: 1 }), log({ b: A, c: C1, f: ["pool"], n: 0, d: 2 }), log({ b: A, c: C2, f: ["pool"], n: 0, d: 3 }), log({ b: A, c: C3, f: ["pool"], n: 4, d: 4 }),
      log({ b: A, c: C4, f: ["pool"], n: 2, d: 90 }), // outside the 60-day window → not counted
      log({ b: A, c: C1, f: ["garage"], n: 3, d: 2 }), log({ b: A, c: C2, f: ["garage"], n: 3, d: 3 }), // two people → under the privacy floor
      log({ b: A, c: null, f: ["office"], n: 1, d: 1 }), log({ b: A, c: null, f: ["office"], n: 1, d: 2 }), log({ b: A, c: null, f: ["office"], n: 1, d: 3 }), // no searcher → never counted
      ...[1, 2, 3].map((i) => log({ b: B2, c: id(), f: ["pool"], n: 0, d: i })), // another workspace
      ...(tenantC ? [1, 2, 3].map((i) => log({ b: C_TEN, c: id(), f: ["dock"], n: 1, d: i })) : []),
    ]
    const consented = [D1, D2, D3].map((c, i) => ({ id: id(), brokerage_id: A, contact_id: c, consent_basis: "portal_chat", created_at: ago(i + 1), interpretation: { criteria: { cities: ["Pensacola"], features: ["pool"] } } }))
    const world = (opts: { refuse?: boolean; tenantC?: boolean } = {}) => memSupabase({
      brokerages: [{ id: A, city: "Pensacola", state: "FL" }, { id: B2, city: "Pensacola", state: "FL" }, { id: C_TEN, city: "Destin", state: "FL" }],
      property_search_log: searchLog(opts.tenantC), buyer_criteria_utterances: consented, keyword_intelligence: [], content_topic_bank: [], content_topic_sources: [],
    } as never, { ...DB_OPTS, ...(opts.refuse ? { refuse: { property_search_log: "permission denied" } } : {}) } as never)
    const selects: string[] = []
    const spy = (mem: MemClient) => new Proxy(mem as any, { get(o, k) {
      if (k !== "from") return o[k]
      return (t: string) => { const q = o.from(t); if (t !== "property_search_log") return q; return new Proxy(q, { get(qo: any, qk) { if (qk === "select") return (c: string, ...r: any[]) => { selects.push(String(c)); return qo.select(c, ...r) }; const v = qo[qk]; return typeof v === "function" ? v.bind(qo) : v } }) }
    } })
    const w = world()
    const f0 = G.__ZD1.fetches.length, k0 = G.__ZD1.connector.length
    const r = (await drive(() => quiet(() => scan(spy(w), { brokerageId: A, now: NOW, geo: { city: "Pensacola", state: "FL" } }, { intake: sd.productionTopicIntake })))).r as any
    const site = r?.producers?.find((p: any) => p.producer === "site_search")
    const idea = site?.ideas?.find((i: any) => /pool/i.test(i.title))
    check("Z13 POSITIVE · the site-search producer RAN on the tenant's own log: one idea, 'Homes with a pool in Pensacola', counted by 3 DISTINCT people (the 90-day-old search and another workspace's excluded), first-party rights", site?.status === "ran" && site?.ideas?.length === 1 && /^Homes with a pool in Pensacola/.test(idea?.title ?? "") && idea?.evidence?.value === 3 && idea?.evidence?.unit === "distinct_contacts" && idea?.rights === "first_party", site && { status: site.status, ideas: site.ideas?.map((i: any) => ({ title: i.title, ev: i.evidence })) })
    check("Z13 · its angle comes from the log's own evidence: 3 of the 4 searches found nothing → explain what is actually available and how to widen the search", /Most of these searches found nothing \(3 of 4\)/.test(idea?.angle ?? "") && /4 searches, 3 found nothing/.test(idea?.evidence?.note ?? ""), idea && { angle: idea.angle, note: idea.evidence?.note })
    const bankA = rows(w, "content_topic_bank").filter((x) => x.brokerage_id === A)
    const pool = bankA.filter((x) => /pool/i.test(String(x.topic_title)))
    const prov = (pool[0]?.raw_data?.provenance ?? []) as Row[]
    check("Z13 · ONE topic for the category: the consented statements and the site searches MERGE through the ONE intake (one row, two provenance entries — one per channel)", pool.length === 1 && prov.length === 2 && prov.some((e) => e.evidence?.metric === "site_searches") && prov.some((e) => e.evidence?.metric === "consented_buyer_statements"), { rows: pool.length, prov: prov.map((e) => e.evidence?.metric) })
    check("RA05 · RIGHTS ARE RECORDED ON EVERY ROW: every filed row carries intake rights 'first_party' and every provenance entry its own rights — including the row two channels filed in ONE intake call (the same-call merge used to replace raw_data and drop intake.rights)", bankA.length >= 1 && pool.length === 1 && prov.length === 2 && bankA.every((x) => x.raw_data?.intake?.rights === "first_party" && Array.isArray(x.raw_data?.provenance) && x.raw_data.provenance.every((e: Row) => e.rights === "first_party")), bankA.map((x) => ({ t: x.topic_title, rights: x.raw_data?.intake?.rights, prov: (x.raw_data?.provenance ?? []).map((e: Row) => e.rights) })))
    check("NEGATIVE · the PRIVACY FLOOR: a category only two people searched (garage) is not filed and the report says it was held; searches with no searcher (office) are never counted", !bankA.some((x) => /garage|office/i.test(String(x.topic_title))) && (site?.caveats ?? []).some((c: string) => /held below the 3-person privacy floor/.test(c)) && (site?.caveats ?? []).some((c: string) => /^3 logged searches without a searcher not counted/.test(c)), site?.caveats)
    const leak = (x: unknown) => { const j = JSON.stringify(x ?? null); return j.includes("SECRET-PHRASE") || j.includes("555-0100") || j.includes("12 Elm") || [C1, C2, C3, D1, D2, D3].some((c) => j.includes(c)) }
    check("NEGATIVE · WHAT A VISITOR TYPED IS NEVER READ: the log is selected without query_text, and neither the words, the phone number, the address nor any searcher's id appears in the pool or the scan report", selects.length >= 1 && selects.every((c) => !/query_text|\*/.test(c)) && !leak(bankA) && !leak(r?.producers), { selects })
    check("POSITIVE CONTROL · the leak finder flags a planted copy of the typed words, and the select check flags a select that names query_text", leak({ x: SECRET }) && ["contact_id, query_text"].some((c) => /query_text|\*/.test(c)))
    check("NEGATIVE · another workspace's searches never count here (3, not 6) and it receives no topic from this run", idea?.evidence?.value === 3 && !rows(w, "content_topic_bank").some((x) => x.brokerage_id === B2), { value: idea?.evidence?.value })
    check("Z13 · ZERO EXTERNAL FETCHES: the producer read the tenant's own table only — no network request, no connector call (CARRIED — the base has no producer to fetch)", G.__ZD1.fetches.length === f0 && G.__ZD1.connector.length === k0, { fetches: G.__ZD1.fetches.slice(f0), connector: G.__ZD1.connector.length - k0 })
    // A refused read is the producer's honest status; the other first-party producer still runs.
    const wr = world({ refuse: true })
    const rr2 = (await drive(() => quiet(() => scan(wr, { brokerageId: A, now: NOW, geo: { city: "Pensacola", state: "FL" } }, { intake: sd.productionTopicIntake })))).r as any
    const site2 = rr2?.producers?.find((p: any) => p.producer === "site_search")
    const pool2 = rows(wr, "content_topic_bank").filter((x) => x.brokerage_id === A && /pool/i.test(String(x.topic_title)))
    check("FAIL CLOSED · a refused search-log read is the producer's status ('refused', unknown — not zero); the consented producer still files its topic with ONE provenance entry", site2?.status === "refused" && /unknown, not zero/.test(site2?.reason ?? "") && pool2.length === 1 && (pool2[0]?.raw_data?.provenance ?? []).length === 1, site2 && { status: site2.status, reason: site2.reason })
    // The cron walks a tenant that has ONLY site searches; a refused walk read is said and the rest still run.
    const wc = world({ tenantC: true })
    const cr = (await drive(() => quiet(() => cron(wc, { intake: sd.productionTopicIntake }, NOW)))).r as any
    const dock = rows(wc, "content_topic_bank").filter((x) => x.brokerage_id === C_TEN && /dock/i.test(String(x.topic_title)))
    check("Z13 · the daily walk reaches an office whose ONLY first-party signal is its site's search log (Destin docks filed for that office alone)", !!cr && cr.error === null && dock.length === 1 && dock[0]?.raw_data?.intake?.rights === "first_party", cr && { tenants: cr.tenants, stored: cr.stored, walkRefusals: cr.walkRefusals })
    const wcr = world({ refuse: true, tenantC: true })
    const crr = (await drive(() => quiet(() => cron(wcr, { intake: sd.productionTopicIntake }, NOW)))).r as any
    check("FAIL CLOSED · a refused walk read is SAID (walkRefusals) and the consented office still runs — never an empty success", !!crr && Array.isArray(crr.walkRefusals) && crr.walkRefusals.some((m: string) => /property_search_log read refused/.test(m)) && rows(wcr, "content_topic_bank").some((x) => x.brokerage_id === A), crr && { error: crr.error, walkRefusals: crr.walkRefusals })
    // THE LADDER: the producer is registered on the first-party rung, Reddit's held row resolves to it, and every rung that does not run names its owner action.
    const ladder = (themes.TOPIC_DISCOVERY_LADDER ?? []) as Row[]
    const fpq = ladder.find((x) => x.key === "first_party_questions")
    const nextFn = fn(themes, "nextLegalTopicSource")
    check("Z13 · the ladder's first-party rung is LIVE and names the producer, which the file defines (stripped source); Reddit's held row resolves to that rung", fpq?.status === "live" && /search-demand\.ts siteSearchDemandProducer/.test(String(fpq?.producer)) && /async function siteSearchDemandProducer\(/.test(code("lib/content-intel/search-demand.ts")) && nextFn?.("reddit_public")?.key === "first_party_questions", fpq && { producer: fpq.producer, next: nextFn?.("reddit_public")?.key })
    const SNAKE_WORD = /\b[a-z]+_[a-z_]+\b/
    const missingAction = (rs: Row[]) => rs.filter((x) => x.status !== "live" && !String(x.ownerAction ?? "").trim()).map((x) => x.key)
    const civic = ["civic_agendas", "events_organizations", "permit_dashboards"].map((k) => ladder.find((x) => x.key === k))
    check("Z13 · every rung that does not run today names the EXACT owner action that opens it (plain English, shown on the page)", ladder.length > 0 && missingAction(ladder).length === 0 && ladder.every((x) => !x.ownerAction || !SNAKE_WORD.test(String(x.ownerAction))), { missing: missingAction(ladder) })
    check("Z13 · the civic, chamber and permit rungs say exactly what opens them where they are not running (the city or county feed; the organization's own feed; the city's permit dataset in the open-data registry)", civic.every((x) => !!x) && /city or county's own public events or agenda feed/.test(String(civic[0]?.ownerAction)) && /chamber's/.test(String(civic[1]?.ownerAction)) && /public permit dataset in the open-data registry/.test(String(civic[2]?.ownerAction)), civic.map((x) => x?.ownerAction))
    check("POSITIVE CONTROL · the owner-action rule flags a held rung that names no action", missingAction([...ladder, { key: "planted", status: "owner_held" }]).includes("planted"))
    const page = stripComments(raw("app/dashboard/marketing/content-intel/page.tsx"))
    const card = stripComments(raw("app/dashboard/marketing/seo/components/search-demand-card.tsx"))
    check("Z13 · the ladder page SHOWS each rung's owner action, and the demand card labels the new producer in plain words (never its key)", /\{r\.ownerAction && <span[^>]*>To open it: \{r\.ownerAction\}<\/span>\}/.test(page) && /site_search: "Searches on your own site and portal \(counted, never read\)"/.test(card))
  })

  // ═══ §N · THE MEASURED RESULT CHOOSES HOOK, FORMAT, CHANNEL OR ANGLE — ONE VARIABLE, CAPPED, ATTRIBUTED ════════════════════════
  await guarded("§N", async () => {
    section("§N · P13 / RA07 — a refresh's own measured result chooses WHICH ONE variable the next variant changes (hook, format, channel) or retires the angle; no evidence, no claim")
    const produce = fn(rr, "produceOwnContentWinnerTopics"), start = fn(rr, "startTopicRefurbish")
    check("LOAD · lib/repurpose/refurbish-run.ts produceOwnContentWinnerTopics + startTopicRefurbish", !!produce && !!start, rr.__err)
    if (!produce || !start) return
    const exposed = { exposed: { impressions: true, engagements: true } }
    const pub = (pid: string, o: Row = {}) => ({ id: pid, brokerage_id: A, agent_id: AG_A, user_id: U_A, social_account_id: ACC_FB, platform: "facebook", post_type: "custom", content: "Three checks before you list: fix the gutters, repaint the door, price from this month's sales.", media_urls: [], hashtags: [], status: "published", approval_status: "approved", external_post_id: `fb-${pid.slice(0, 6)}`, published_at: ago(6), created_at: ago(6), updated_at: ago(6), ai_generated: false, post_brief: null, ...o })
    const analytics = (pid: string, imp: number, eng: number) => ({ id: id(), brokerage_id: A, post_id: pid, platform: "facebook", impressions: imp, engagements: eng, measured_at: ago(1), metadata: exposed })
    const bl = (platform: string, rate: number, n: number) => ({ brokerage_id: A, platform, post_type: "custom", posts_measured: n, engagement_rate: rate })
    // One scenario: a source winner (its own measured rate, or none on record) and its refresh measured at 15% against a 2% Facebook baseline.
    const scenario = async (o: { sourceRate: number | null; baselines: Row[]; refreshImp?: number; refreshEng?: number; strategy?: Row | null }) => {
      const SP = id(), TW = id(), R = id()
      const topic = { id: TW, brokerage_id: A, source_id: null, topic_title: "Three checks before you list", status: "used", expires_at: ahead(10), scraped_at: ago(5), categories: [], geo_relevance: null, engagement_score: 50, performance_score: 0, raw_data: { intake: { source_kind: "own_content_winner", rights: "own_content" }, dedup_key: `own_winner:${SP}`, own_performance: { source_post_id: SP, ...(o.sourceRate === null ? {} : { measuredRate: o.sourceRate }), baselineRate: 0.02, baselineSample: 8, impressions: 1200 }, brand_owner_user_id: U_A, brand_owner_brokerage_id: A } }
      const refresh = pub(R, { content: "Before you list, walk your street like a buyer and fix the first three things you notice. Small fixes read as care.", published_at: ago(2), created_at: ago(2), ai_generated: true, post_brief: { source: "topic_refurbish", role: "master", trigger: "own_winner", topic_id: TW, ...(o.strategy ? { refresh_strategy: o.strategy } : {}) } })
      const mem = trendWorld({ content_topic_bank: [topic], social_posts: [pub(SP), refresh], social_media_analytics: [analytics(SP, 1200, 80), ...(o.refreshImp === 0 ? [] : [analytics(R, o.refreshImp ?? 2000, o.refreshEng ?? 300)])], social_post_baselines_28d: o.baselines })
      const res = (await drive(() => quiet(() => produce(mem, A, { now: NOW })))).r as any
      const led = rows(mem, "agent_action_ledger").find((r) => r.system_source === "own_winner_refresh_outcome" && r.subject_id === R)
      const strat = led?.detail?.refresh_outcome?.strategy ?? null
      const variant = rows(mem, "content_topic_bank").find((t) => t.raw_data?.dedup_key === `own_winner_variant:${R}`) ?? null
      let master: Row | null = null, prompt: string | null = null
      if (variant) {
        const p0 = G.__ZD1.prompts.length
        await drive(() => quiet(() => start(mem, { brokerageId: A, topicId: variant.id, now: NOW }, { creative: creativeSeams("Walk your street the way a buyer would, then handle the first three things you see before the photos. It shows care. #SellingTips") })))
        master = rows(mem, "social_posts").find((x) => x.post_brief?.topic_id === variant.id && x.post_brief?.role === "master") ?? null
        prompt = (G.__ZD1.prompts.slice(p0) as string[]).join("\n---\n") || null
      }
      return { res, led, strat, variant, master, prompt, R }
    }
    // HOOK — it beat the baseline but trailed the original (20% vs 15%).
    const hook = await scenario({ sourceRate: 0.2, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.05, 6)] })
    check("P13 · HOOK: the refresh beat the baseline but TRAILED its original (15.0% against 20.0%) → the next variant changes only the hook, on the SAME channel", hook.strat?.adjust === "hook" && hook.strat?.prefer_platform === "facebook" && hook.strat?.keep_angle === true && hook.strat?.keep_format === true && /15\.0% against the original's 20\.0%/.test(String(hook.strat?.evidence)), hook.strat)
    check("P13 · …and the writer is TOLD: the variant's master stays on Facebook and its prompt asks for a NEW opening hook with the same angle", hook.master?.platform === "facebook" && /open with a NEW hook/.test(hook.prompt ?? ""), { platform: hook.master?.platform, prompt: (hook.prompt ?? "").slice(0, 400) })
    // CHANNEL (measured) — it beat its original, and LinkedIn measures higher for this tenant.
    const chan = await scenario({ sourceRate: 0.0667, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.05, 6)] })
    check("P13 · CHANNEL (measured): it beat its original and the tenant's own LinkedIn posts measure higher (5.0%, 6 posts, against 2.0% on Facebook) → only the channel changes, to LinkedIn", chan.strat?.adjust === "channel" && chan.strat?.measured_choice === true && chan.strat?.prefer_platform === "linkedin" && /LinkedIn posts average 5\.0% \(6 posts\) against 2\.0% on Facebook/.test(String(chan.strat?.evidence)) && chan.master?.platform === "linkedin" && !/NEW hook/.test(chan.prompt ?? ""), { strat: chan.strat, platform: chan.master?.platform })
    // FORMAT — it beat its original, and no other measured channel is higher.
    const form = await scenario({ sourceRate: 0.0667, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.01, 6)] })
    check("P13 · FORMAT: it beat its original and Facebook is the tenant's strongest MEASURED channel (LinkedIn 1.0%) → keep angle and channel, change only the format (a short checklist)", form.strat?.adjust === "format" && form.strat?.format_shape === "a short checklist" && form.strat?.prefer_platform === "facebook" && form.master?.platform === "facebook" && /Facebook Post written as a short checklist/.test(form.prompt ?? ""), { strat: form.strat, platform: form.master?.platform, prompt: (form.prompt ?? "").slice(0, 300) })
    check("P13 CONTRAST · the SAME 15% refresh gets three different adjustments from three different measured contexts (hook / channel / format) — the measurement chooses, not a fixed rule", new Set([hook.strat?.adjust, chan.strat?.adjust, form.strat?.adjust]).size === 3 && new Set([hook.master?.platform, chan.master?.platform]).size === 2)
    const rot = await scenario({ sourceRate: 0.0667, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.01, 6)], strategy: { from: "refresh_won", adjust: "format", format_shape: "a short checklist", generation: 1 } })
    check("P13 · a format change never repeats the one just tried: after a checklist the next format is a question-and-answer", rot.strat?.adjust === "format" && rot.strat?.format_shape === "a question-and-answer", rot.strat)
    // NO MEASURED REASON — the documented default, SAID to be a default.
    const dflt = await scenario({ sourceRate: null, baselines: [bl("facebook", 0.02, 8)] })
    check("P13 NEGATIVE · NOTHING MEASURED TO CHOOSE BY (the original's rate not on record, no other channel measured) → the documented default (another channel), recorded as measured_choice false and 'a default, not a finding'", dflt.strat?.adjust === "channel" && dflt.strat?.measured_choice === false && /a default, not a finding/.test(String(dflt.strat?.why)) && dflt.strat?.avoid_platform === "facebook" && dflt.master?.platform === "linkedin", dflt.strat)
    const under = await scenario({ sourceRate: 0.0667, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.09, 2)] })
    check("P13 NEGATIVE · a channel measured on too few posts (LinkedIn 9.0% on 2 posts; the floor is 5) never wins the choice — it reads as unmeasured", under.strat?.adjust === "channel" && under.strat?.measured_choice === false, under.strat)
    // LOST → the ANGLE changes (retired); INCONCLUSIVE → nothing is claimed or adjusted; CAPPED → nothing more is made.
    const lost = await scenario({ sourceRate: 0.0667, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.05, 6)], refreshEng: 10 })
    check("P13 · ANGLE: a refresh that LOST on a real sample changes the angle — retired, no variant", lost.strat?.adjust === "angle" && lost.strat?.action === "retire_angle" && !lost.variant, lost.strat)
    const none = await scenario({ sourceRate: 0.0667, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.05, 6)], refreshImp: 0 })
    const noneOut = (none.res?.refreshOutcomes ?? []).find((x: any) => x.postId === none.R)
    check("RA07 NEGATIVE · NO EVIDENCE, NO CLAIM: an unmeasured refresh is inconclusive — no ledger row, no adjustment, no variant", noneOut?.verdict === "inconclusive" && noneOut?.adjust === null && !none.led && !none.variant, noneOut)
    const cap = await scenario({ sourceRate: 0.2, baselines: [bl("facebook", 0.02, 8), bl("linkedin", 0.05, 6)], strategy: { from: "refresh_won", adjust: "hook", generation: 2, prefer_platform: "facebook" } })
    check("RA07 · STILL CAPPED: a generation-2 winner chooses no adjustment and makes nothing more (hold), even where a hook change would otherwise be chosen", cap.strat?.action === "hold" && cap.strat?.adjust === null && !cap.variant, cap.strat)
    // ATTRIBUTED — the ledger row names the one variable, its evidence, and why a single change keeps the result attributable.
    const ro = chan.led?.detail?.refresh_outcome
    check("RA07 · ATTRIBUTED: the orchestrator's ledger row carries the chosen variable, its evidence and the one-variable attribution rule; the variant topic carries the same strategy (the next measurement knows what changed)", ro?.strategy?.adjust === "channel" && /ONE variable \(strategy\.adjust\)/.test(String(ro?.attribution)) && chan.variant?.raw_data?.refresh_strategy?.adjust === "channel" && chan.variant?.raw_data?.refresh_strategy?.prefer_platform === "linkedin" && chan.master?.post_brief?.refresh_strategy?.adjust === "channel", { attribution: ro?.attribution, variant: chan.variant?.raw_data?.refresh_strategy })
    const shown = [hook, chan, form, dflt, lost].map((x) => String(x.strat?.why ?? "") + " " + String(x.strat?.evidence ?? "")).join("\n")
    check("plain English: the reasons and evidence a person reads name channels as words (LinkedIn, Facebook), never a stored key", [hook, chan, form, dflt, lost].every((x) => !!x.strat?.why) && !/\b[a-z]+_[a-z_]+\b/.test(shown), shown.match(/\b[a-z]+_[a-z_]+\b/)?.[0] ?? null)
  })

  // ═══ §J · STRUCTURE (stripped source) ════════════════════════════════════════════════════════════════════════════════════
  await guarded("§J", async () => {
    section("§J · structure — one pool, one picker, no new manager, no Reddit request from the analysis")
    const pass = code("lib/content-intel/topic-intelligence.ts"), pick = code("lib/content-intel/topic-bank.ts"), run = stripComments(raw("lib/repurpose/refurbish-run.ts"))
    check("the picker asks the ONE purpose gate (topicServesConsumerPool) — every consumer writer inherits it", /topicServesConsumerPool\(/.test(pick))
    check("the pass leaves unlicensed / past-retention threads out through the same gate (decideTopicUse) and makes no Reddit request", /decideTopicUse\(/.test(pass) && !/\bfetch\s*\(|readRedditTopThreads|authorizeRedditCall/.test(pass))
    check("POSITIVE CONTROL · the request finder flags a planted Reddit read and a fetch (and not a comment naming one)", /readRedditTopThreads|\bfetch\s*\(/.test("await readRedditTopThreads({})") && !/readRedditTopThreads/.test(blankStrings(stripComments("// readRedditTopThreads is not called here\nconst x = 1"))))
    const keys = [...run.matchAll(/managerKey:\s*"([a-z_]+)"/g)].map((m) => m[1])
    check("no new manager key (CARRIED): every decision in the refurbish runner is the campaign orchestrator's", keys.length > 0 && keys.every((k) => k === "campaign_orchestrator"), [...new Set(keys)])
  })

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_ZD1_PASS" : "WAVE159_ZD1_FAIL")
  if (failed) console.log(`FAILED: ${fails.join(" | ").slice(0, 2000)}`)
  console.log(`BLIND SPOTS:
  - SIMULATED end to end: in-memory database (no row security, no CHECK, no trigger), the model is a counted stand-in returning a fixed
    draft, entitlement / voice / compliance / approvers are seams; nothing is published, sent or charged.
  - The cross-process window is proven with two MODULE INSTANCES over one store, not two operating-system processes; two truly
    concurrent claims can both be refused (conservative — never over-admitted), which this file does not time.
  - Signal quality uses the counts the licensed cron stores (labels, public counts, communities); it is a product policy (sample,
    sources, growth, freshness), not a statistical test. A thread's question flag is the cron's consumer-question field.
  - The yield choice counts topics filed and used across every owner (counts only); delivery per source is not read, so a 'used'
    yield is not a delivered one — the reply says which. The 60-day read is capped at 2,000 rows.
  - Opt-in cross-office sharing of a winner is NOT built: results stay in the tenant (recorded as 'not shared'); RA07's opt-in half is
    owner-held. No financial figure is computed anywhere, so none is checked beyond its absence.
  - The civic-calendar / chamber / permit rungs RUN where an office opened them (its own feed; a city in the open-data permit registry);
    this file checks the exact owner action each names, not the feeds or the registry themselves. The newsletter rung has no producer.
  - §K (P20, the LEAD half): the paid contact legs are counted stand-ins; "verified" is leads.email_verified only and "converted" is
    leads.contact_id / converted_at. The platform route today asks Versium alone (BatchData and PeopleData are dormant in
    PROVIDER_ACTIVATION), so the measured reorder changes a real order only once a second contact provider is licensed.
  - §L: there is no dedicated brief model door, so the brief is DERIVED deterministically from the stored evidence; the overlap measure
    removes the composer's own vocabulary (derived from placeholder rows), and sharing a territory or velocity wording is allowed.
  - §M: property_search_log is written by the portal's and the CRM's natural-language search; a search an agent runs for a client counts
    as that client's (the log does not say who typed it). Read capped at 2,000 rows per office per 60 days.
  - §N: the format choice rotates through three text shapes the writer can produce; media formats are not offered (no media producer
    for a text master). The hook choice needs the original's own measured rate on its topic row.`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_ZD1_FAIL"); process.exit(1) })
