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
G.__ZD1 = { mem: null as MemClient | null, connector: [] as Row[], fetches: [] as string[], events: [] as Row[], modelCalls: 0 }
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
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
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
  generate: async () => { G.__ZD1.modelCalls++; return draft },
  entitle: async () => ({ allowed: true, reason: "SIMULATED entitlement" }),
  voice: async () => ({ voiceBriefText: "Warm, plain and local.", voiceVersion: "sim-voice-1", themFirstText: "Answer the reader's own question first." }),
  compliance: async () => ({ allowed: true, reason: null }),
  countUse: async () => {},
  approvers: async () => ({ ok: true as const, primaryUserIds: [U_A], permittedUserIds: [U_A] }),
  logUse: async (svc: any, a: { topicId: string; brokerageId: string; assetId: string; agentId: string }) => { const { error } = await svc.from("content_topic_uses").insert({ topic_id: a.topicId, brokerage_id: a.brokerageId, asset_id: a.assetId, asset_type: "social_post", agent_id: a.agentId, used_at: NOW.toISOString() }); return { error: error?.message ?? null } },
})

/** One stored Reddit thread as the LICENSED cron files it (labels and public counts only — no words, no author). */
function thread(o: { key?: string; comp?: string; sub: string; d: number; q?: boolean; eng?: number; license?: boolean; retention?: number; firstObs?: number; owner?: string | null }): Row {
  const n = id().slice(0, 8)
  return {
    id: id(), source_id: RSRC, brokerage_id: o.owner === undefined ? A : o.owner, topic_title: "A reworded community question", value_angle: null, topic_posted_at: ago(o.d), scraped_at: ago(o.d),
    source_url: `https://www.reddit.com/r/${o.sub}/comments/${n}/x/`, status: "fresh", expires_at: ahead(20), categories: ["reddit"], engagement_score: 5, performance_score: 0, geo_relevance: null,
    raw_data: {
      intake: { source_kind: "reddit_thread", rights: "public_read_reworded", first_observed_at: ago(o.firstObs ?? o.d) },
      ...(o.license === false ? {} : { data_license: { license_id: LIC, retention_days: o.retention ?? 30 } }),
      theme_keys: o.key ? [o.key] : [], competitor_keys: o.comp ? [o.comp] : [], subreddit: o.sub, evidence: { value: o.eng ?? 20 },
      ...(o.q ? { consumer_question: "What should we check before making an offer?" } : {}),
    },
  }
}
function storedThreads(): Row[] {
  return [
    // insurance — 4 this week across TWO communities (3 of them questions), 1 the week before → an ACTIONABLE consumer trend
    thread({ key: "insurance", sub: "Pensacola", d: 1, q: true, eng: 40 }), thread({ key: "insurance", sub: "Pensacola", d: 2, q: true, eng: 50 }),
    thread({ key: "insurance", sub: "Pace", d: 3, q: true, eng: 30 }), thread({ key: "insurance", sub: "Pace", d: 4, eng: 60 }), thread({ key: "insurance", sub: "Pensacola", d: 9, eng: 20 }),
    // hoa — 3 this week, ONE community, nothing else saw it → EXPLORATORY
    thread({ key: "hoa", sub: "Destin", d: 1 }), thread({ key: "hoa", sub: "Destin", d: 2 }), thread({ key: "hoa", sub: "Destin", d: 5 }),
    // down payment — 3 this week, one community, CORROBORATED by the tenant's own visitors' questions → actionable
    thread({ key: "down_payment", sub: "Pensacola", d: 1 }), thread({ key: "down_payment", sub: "Pensacola", d: 2 }), thread({ key: "down_payment", sub: "Pensacola", d: 3 }),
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
  - The civic-calendar / chamber / permit / newsletter rungs are modelled as ladder rows with rights; only the rows with a producer run.`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_ZD1_FAIL"); process.exit(1) })
