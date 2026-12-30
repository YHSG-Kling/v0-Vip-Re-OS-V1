#!/usr/bin/env tsx
/**
 * WAVE 160 F5 — AD PUBLISHING AND AD-SPEND FALSE SUCCESS (rebuilt 2026-12-30 after the container change). Drives the real
 * functions in memory (counted provider stubs, no network).
 *   a. live only on the provider's serving readback; j. a person-approved launch is switched on once; o. pause at the provider
 *   with a readback; p. no status write re-queues or fakes a pause; q. only a releasing seat launches.
 * NOT covered (not rebuilt): the social-publisher and podcast items (d-h, k, l, t) of the lost guard.
 * Run: npm run test:wave160-f5      Red at base: W160F5_ROOT=<tree of 7bdd21065>
 * Evidence label: SIMULATED. BLIND SPOTS: no provider was called; the database is in memory (no CHECK constraints or RLS).
 */
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { randomBytes, randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W160F5_ROOT || join(fileURLToPath(new URL(".", import.meta.url)), "..")
const AT_BASE = !!process.env.W160F5_ROOT
const ONLY = process.env.W160F5_ONLY ?? ""
process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("base64")

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(JSON.stringify(detail)).slice(0, 400)}`}`) }
}

// ── counted seams ───────────────────────────────────────────────────────────
type Call = { via: "gateway" | "graphPost" | "graphGet"; method: string; path: string; body: any; query?: any }
const G = globalThis as any
G.__F5 = { session: null, svc: null, calls: [] as Call[], gateway: null as any, graph: null as any, seq: 0 }
const S = "globalThis.__F5"
const real = (rel: string) => JSON.stringify(pathToFileURL(join(ROOT, rel)).href)
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/storage/buckets": "export async function uploadBufferToBucket(p){ (globalThis.__F5.uploads ||= []).push(p); return { ok: true, url: 'https://example.test/' + p.path } }",
  "@/lib/supabase/service": `export const createServiceClient = () => ${S}.svc`,
  "next/server": "export const NextResponse = { json: (b, i) => ({ status: (i && i.status) || 200, body: b }) }",
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'c' } } }; export async function recordCronStartAction(){ return { success: true } }; export async function recordCronSuccessAction(){ return { success: true } }; export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, p){ return await p }",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){ return { inserted: true } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/brand-compliance": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "@/lib/video/youtube-publish": "export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'public' } }; export async function recordYouTubePublishOnAsset(){ return { ok: true } }; export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } }",
  "@/lib/marketing/humanize-final": "export async function recordDoorPublication(){ return { ok: true } }; export async function checkDistributionPublication(){ return { ok: true } }",
  "@/lib/agents/asset-manager-actions": "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }; export async function executeAssetManagerAction(){}",
  "@/lib/agents/marketing-agent-actions": "export async function executeAction(){}",
  "@/lib/kernel/resolve-user-office": `export * from ${real("lib/kernel/resolve-user-office.ts")}; export async function resolveViewerHierarchy(){ return { ok: true, scope: { kind: 'brokerage' }, tier: null } }`,
  "@/lib/providers/meta/client": `export async function graphPost(t, path, body){ const s = ${S}; s.calls.push({ via: 'graphPost', method: 'POST', path: path.join('/'), body }); return s.graph('POST', path.join('/'), body) }
export async function graphGet(t, path, params){ const s = ${S}; s.calls.push({ via: 'graphGet', method: 'GET', path: path.join('/'), body: params }); return s.graph('GET', path.join('/'), params) }`,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(r){ const s = ${S}; const c = { via: 'gateway', method: r.method || 'POST', path: r.url || r.path, body: r.body, query: r.query }; s.calls.push(c); return { headers: {}, ...(await s.gateway(c)) } }; export async function loadProviderHealth(){ return null }`,
  "@/lib/agentic-os/connector-registry": `export const VENDOR_CONTRACTS = { google_ads: { baseUrl: "https://googleads.googleapis.com/v20" } }`,
  // the launcher and the ingest get the REAL Meta and Google connectors, and a fixture credential
  "./connectors/registry": `import { metaConnector } from ${real("lib/ads/connectors/meta.ts")}; import { googleConnector } from ${real("lib/ads/connectors/google.ts")};
export const getConnector = (p) => p === 'google' ? googleConnector : metaConnector; export async function loadConnectorCredential(){ return { accessToken: 'tok', accountId: '1234567890', config: { developer_token: 'dev' }, brokerageId: 'brk1' } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export const unstable_cache = (f) => f; export function unstable_noStore(){}",
  "@/lib/supabase/server": `export const createClient = async () => ${S}.svc; export const createServerClient = createClient`,
  "@/lib/identity/get-agent-context": `export const getAgentContext = async () => ${S}.session`,
  "@/lib/auth/require-caller": `export * from ${real("lib/auth/require-caller.ts")}; export const getStaffAgentContext = async () => ${S}.session`,
  "@/lib/ads/connection-status": `export * from ${real("lib/ads/connection-status.ts")}; export async function isAdPlatformConnected(){ return { connected: true } }`,
  "@/lib/billing/billing-access": `export * from ${real("lib/billing/billing-access.ts")}; export async function mayUseFeature(){ return { allowed: true } }`,
  "@/lib/connections/resolve-scoped": `export * from ${real("lib/connections/resolve-scoped.ts")}; export async function resolveScopedConnection(){ return { apiKey: 'k', accountId: 'show-1', config: {} } }`,
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return { success: true } }",
  "./creative-fatigue-runner": "export async function recordAdPerformanceSnapshot(){ return true }; export async function detectCreativeFatigue(){ return { flagged: false } }",
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const stub = STUBS[spec]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = (rel: string): Promise<any> => import(pathToFileURL(join(ROOT, rel)).href)
const src = (rel: string) => stripComments(readFileSync(join(ROOT, rel), "utf8"))
const calls = (): Call[] => G.__F5.calls
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const { log, warn, error } = console
  console.log = console.warn = console.error = () => {}
  try { return await fn() } finally { Object.assign(console, { log, warn, error }) }
}
function db(seed: Record<string, Row[]>): MemClient {
  const svc = memSupabase(seed, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  // the in-memory client has no head/count select (the launch door counts approved creatives): add it here
  const from = (svc as any).from.bind(svc)
  ;(svc as any).from = (table: string) => {
    const b = from(table), select = b.select
    b.select = (c?: string, o?: { count?: string }) => {
      select.call(b, c)
      if (o?.count) { const then = b.then.bind(b); b.then = (ok: any, no: any) => then((r: any) => ok({ ...r, count: r.data?.length ?? 0 }), no) }
      return b
    }
    return b
  }
  ;(svc as any).auth = { getUser: async () => ({ data: { user: { id: G.__F5.session?.userId } }, error: null }) }
  G.__F5.svc = svc; G.__F5.calls = []
  return svc
}
const seats = (): { users: Row[]; brokerages: Row[] } => ({
  users: [
    { id: "u1", brokerage_id: "brk1", user_type: "broker", platform_role: null },
    { id: "ag-seat", brokerage_id: "brk1", user_type: "agent", platform_role: null },
    { id: "isa-ai", brokerage_id: "brk1", user_type: "broker", platform_role: null },
    { id: "elsewhere", brokerage_id: "brk2", user_type: "broker", platform_role: null },
  ],
  brokerages: [{ id: "brk1", name: "Fixture Realty", ai_isa_system_user_id: "isa-ai", logo_url: "https://example.test/brokerage-logo.png" }],
})
// FIXTURE MOVED (OI-W160-13): a real PNG, so the logo can be composited onto it
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAMgAAAB4CAIAAAA48Cq8AAAACXBIWXMAAAPoAAAD6AG1e1JrAAACa0lEQVR4nO2UAQnAQACEFt8sy/KhVmJDdggmOOUu7hMtwNsZXG3aAnxwLoVVWKewiuD85V97LN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN8BixSW74BFCst3wCKF5TtgkcLyHbBIYfkOWKSwfAcsUli+AxYpLN/BJIXlO2CRwvIdsEhh+Q5YpLB8ByxSWL4DFiks3wGLFJbvgEUKy3fAIoXlO2CRwvIdsEhh+Q5Y5AHlFM9n929PJQAAAABJRU5ErkJggg==", "base64")
const MP4 = Buffer.from("0000001866747970", "hex")

// ── shared Meta / Google fakes ──────────────────────────────────────────────
const meta = { campaign: "PAUSED", ad: "CAMPAIGN_PAUSED", readFails: false, imageFails: false, bytes: PNG, activateFails: false, inReview: false, pauseFails: false, pauseIgnored: false }
G.__F5.graph = async (method: string, path: string, body?: any) => {
  const ok = (data: unknown) => ({ ok: true, status: 200, data, error: null })
  if (method === "GET" && body?.fields === "id") return ok({ data: [{ id: path.endsWith("/ads") ? "ad-1" : "set-1" }] })
  if (method === "POST" && body?.status === "PAUSED" && !path.includes("act_")) {
    if (meta.pauseFails) return { ok: false, status: 500, data: { error: { message: "Graph is unavailable" } }, error: "Graph is unavailable" }
    if (!meta.pauseIgnored) Object.assign(meta, { campaign: "PAUSED", ad: "CAMPAIGN_PAUSED" })
    return ok({ success: true })
  }
  if (method === "POST" && body?.status === "ACTIVE") {
    if (meta.activateFails) return { ok: false, status: 400, data: { error: { message: "Payment method missing" } }, error: "Payment method missing" }
    Object.assign(meta, { campaign: "ACTIVE", ad: meta.inReview ? "PENDING_REVIEW" : "ACTIVE" })
    return ok({ success: true })
  }
  if (method === "GET") {
    if (meta.readFails) return { ok: false, status: 500, data: null, error: "Graph error" }
    if (path.endsWith("/ads")) return ok({ data: [{ effective_status: meta.ad }] })
    if (path.endsWith("/insights")) return ok({ data: [] })
    return ok({ effective_status: meta.campaign })
  }
  if (path.endsWith("/adimages")) return meta.imageFails ? { ok: false, status: 400, data: null, error: "bad image" } : ok({ images: { bytes: { hash: "HASH123" } } })
  return ok({ id: `obj-${++G.__F5.seq}` })
}
const google = { status: "PAUSED", geoHits: 1, approval: "APPROVED", pauseIgnored: false }
const googleGateway = async (c: Call) => {
  if (c.method === "GET") return { ok: true, status: 200, data: meta.bytes }
  if (c.path === "/geoTargetConstants:suggest") {
    const hit = { geoTargetConstant: { resourceName: "geoTargetConstants/1015", name: "Destin", canonicalName: "Destin,Florida,United States", targetType: "City" } }
    return { ok: true, status: 200, data: { geoTargetConstantSuggestions: Array.from({ length: google.geoHits }, () => hit) } }
  }
  if (c.path.endsWith("searchStream") && c.body.query.includes("resource_name")) return { ok: true, status: 200, data: [{ results: [{ campaign: { resourceName: "customers/1/campaigns/2" }, adGroup: { resourceName: "customers/1/adGroups/3" }, adGroupAd: { resourceName: "customers/1/adGroupAds/4" } }] }] }
  if (c.body?.mutateOperations?.[0]?.campaignOperation?.update) { const to = c.body.mutateOperations[0].campaignOperation.update.status; if (!(google.pauseIgnored && to === "PAUSED")) google.status = to; return { ok: true, status: 200, data: {} } }
  if (c.path.endsWith("searchStream") && /FROM campaign WHERE/.test(c.body.query) && c.body.query.includes("campaign.status")) return { ok: true, status: 200, data: [{ results: [{ campaign: { status: google.status } }] }] }
  if (c.path.endsWith("searchStream")) return { ok: true, status: 200, data: [{ results: c.body.query.includes("ad_group_ad") ? [{ campaign: { status: google.status }, adGroup: { status: google.status }, adGroupAd: { status: google.status, policySummary: { approvalStatus: google.approval } } }] : [] }] }
  const kinds: Record<string, string> = { campaignBudgetOperation: "campaignBudgetResult", campaignOperation: "campaignResult", adGroupOperation: "adGroupResult", adGroupAdOperation: "adGroupAdResult", campaignCriterionOperation: "campaignCriterionResult", adGroupCriterionOperation: "adGroupCriterionResult" }
  return { ok: true, status: 200, data: { mutateOperationResponses: (c.body.mutateOperations ?? []).map((o: any, i: number) => ({ [kinds[Object.keys(o)[0]]]: { resourceName: `customers/1234567890/x/${200 + i}` } })) } }
}
// RULE CHANGED (wave 160 KW review P1-1): a Google campaign launches only with an APPROVED keyword plan, so the Google campaign
// fixtures carry one. No assertion changed.
const approvedPlan = () => ({ platform: "google", version: 1, approved_version: 1 })
const googleInput = (over: Row = {}) => ({
  platform: "google", objective: "leads", campaignName: "12 Harbor Lane", dailyBudgetUsd: 25, brokerageName: "Fixture Realty",
  creative: { headline: "Harbor Lane 3-bed", primaryText: "A bright 3-bed near the water.", description: "Tour it with Fixture Realty.", destinationUrl: "https://example.test/h", mediaAssetUrl: "https://cdn.example.test/a.png", approvedHeadlines: ["Tour Harbor Lane", "Near the water in Destin"] },
  targeting: { locations: [{ city: "Destin", state: "FL" }], keywordGroups: [{ name: "Homes in Destin", keywords: [{ text: "homes for sale destin", match: "PHRASE" }] }], negativeKeywords: ["jobs", "rent"] }, specialAdCategory: "HOUSING", ...over,
})
const metaInput = () => ({
  platform: "facebook", objective: "traffic", campaignName: "12 Harbor Lane", dailyBudgetUsd: 25, brokerageName: "Fixture Realty",
  creative: { logoUrl: "https://example.test/logo.png", headline: "Harbor Lane", primaryText: "A bright 3-bed from Fixture Realty.", mediaAssetUrl: "https://cdn.example.test/a.png", destinationUrl: "https://example.test/h" },
  targeting: { locations: [{ city: "Destin" }] },
})

async function main() {
  console.log(`wave160-f5-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)
  // the approved image is read with fetch before anything is created
  globalThis.fetch = (async () => (meta.imageFails ? new Response("no", { status: 404 }) : new Response(meta.bytes))) as typeof fetch
  const M = await load("lib/ads/ad-manager.ts")
  const { publishLaunchingCampaigns } = await load("lib/ads/launch-assembler.ts")
  const { ingestAdPerformance } = await load("lib/ads/ad-performance-ingest.ts")
  const P = await load("lib/ads/connectors/ad-payload.ts")
  const world = (platform: "facebook" | "google", over: Row = {}) => {
    const structure = platform === "google" ? P.buildGoogleAdStructure(googleInput()) : P.buildMetaAdStructure(metaInput())
    Object.assign(meta, { campaign: "PAUSED", ad: "CAMPAIGN_PAUSED", readFails: false, imageFails: false, bytes: PNG, activateFails: false, inReview: false, pauseFails: false, pauseIgnored: false })
    Object.assign(google, { approval: "APPROVED", pauseIgnored: false, status: "PAUSED" }); G.__F5.gateway = googleGateway
    return db({ ad_campaigns: [{ id: "c1", brokerage_id: "brk1", platform, status: "launching", daily_budget: 25, lifetime_budget: null, start_date: null, end_date: null, targeting_config: { assembled_ad: structure, launch_approved_by: "u1" }, ...over }], agent_action_ledger: [], ad_creative_variations: [], ad_performance: [], ad_manager_actions: [], ...seats() })
  }
  const row = (svc: MemClient) => svc.tables.ad_campaigns[0]
  const publish = async (svc: MemClient) => { await quiet(() => publishLaunchingCampaigns("brk1", svc)); return svc }
  const ingest = (svc: MemClient) => quiet(() => ingestAdPerformance("brk1", svc))
  const switchOns = () => calls().filter((c) => (c.via === "graphPost" && c.body?.status === "ACTIVE") || c.body?.mutateOperations?.[0]?.campaignOperation?.update?.status === "ENABLED").length

  for (const platform of ["facebook", "google"] as const) {
    console.log(`\n[a/j] ${platform}`)
    let svc = await publish(world(platform, { targeting_config: undefined }))
    svc = world(platform); row(svc).targeting_config.launch_approved_by = null; await publish(svc)
    check("created paused with no person's approval → 'paused', never 'live', nothing switched on", row(svc).status === "paused" && row(svc).targeting_config.provider_activation === "awaiting" && switchOns() === 0, row(svc))
    svc = await publish(world(platform))
    check("positive: a person-approved launch is switched on and 'live' on the readback", row(svc).status === "live" && switchOns() > 0, row(svc))
    const n = switchOns(); await publish(svc)
    check("a second sweep switches nothing on again", switchOns() === n, n)
    svc = world(platform, { daily_budget: 40 }); await publish(svc)
    check("budget on the card differs from what was sent → held, not switched on", row(svc).status === "paused" && row(svc).targeting_config.activation_step === "held" && switchOns() === 0, row(svc))
    svc = world(platform); if (platform === "google") google.approval = "REVIEW_IN_PROGRESS"; else meta.inReview = true
    await publish(svc)
    check("switched on but still in review → not 'live'", row(svc).status === "paused", row(svc))
    if (platform === "google") google.approval = "APPROVED"; else meta.ad = "ACTIVE"
    await ingest(svc)
    check("the platform reports it serving → 'live'", row(svc).status === "live", row(svc))

    console.log(`[o] ${platform} pause`)
    let out: any = await quiet(() => M.pauseAdCampaignAtProvider?.("brk1", "c1", svc) ?? Promise.resolve({ status: "absent" }))
    check("pause: paused at the platform and read back", out.status === "succeeded" && row(svc).status === "paused" && !!row(svc).targeting_config.provider_pause_confirmed_at, { out, row: row(svc) })
    svc = await publish(world(platform)); if (platform === "google") google.pauseIgnored = true; else meta.pauseIgnored = true
    out = await quiet(() => M.pauseAdCampaignAtProvider?.("brk1", "c1", svc) ?? Promise.resolve({ status: "absent" }))
    check("adverse: the platform did not take the pause → not called paused", out.status === "failed" && row(svc).status === "live" && !!row(svc).targeting_config.pause_failed, { out, row: row(svc) })
  }

  console.log("\n[p/q] doors")
  const C = await load("lib/ads/ad-creator.ts")
  let svc = world("facebook", { status: "approved" })
  G.__F5.session = { isAuthenticated: true, userId: "u1", brokerageId: "brk1", userType: "broker" }
  for (const s of ["launching", "live"]) {
    const r: any = await quiet(() => C.updateCampaignStatus("", "c1", "", s))
    check(`no status write may set '${s}'`, !r.success && row(svc).status === "approved", { r, status: row(svc).status })
  }
  for (const [who, why] of [["ag-seat", /broker/], ["isa-ai", /AI seat/]] as const) {
    G.__F5.session = { isAuthenticated: true, userId: who, brokerageId: "brk1", userType: who === "ag-seat" ? "agent" : "broker" }
    const r: any = await quiet(() => C.launchAdCampaign("", "c1", ""))
    check(`${who} cannot release spend`, !r.success && why.test(r.error ?? "") && row(svc).status === "approved", { r, status: row(svc).status })
  }

  console.log("\n[u] levels: the account's owner releases; brokerage pays unless a team or agent chose to")
  const acct = (id: string, owner_type: string, owner_id: string) => ({ id, brokerage_id: "brk1", platform: "facebook", owner_type, owner_id, account_id: id, access_token: "tok", config: {}, is_active: true, test_status: "pass" })
  const lw = (tc: Row, tier = "brokerage") => {
    const w = world("facebook", { status: "approved", agent_user_id: "ag-seat", team_id: "t1", targeting_config: tc })
    w.tables.platform_credentials = [acct("house", "brokerage", "brk1"), acct("teamacct", "team", "t1"), acct("own", "agent", "ag-seat")]
    w.tables.teams = [{ id: "t1", brokerage_id: "brk1", team_lead_id: "lead1" }, { id: "t2", brokerage_id: "brk1", team_lead_id: "lead2" }]
    w.tables.brokerages[0].plan_tier = tier
    w.tables.users.push({ id: "lead1", brokerage_id: "brk1", user_type: "team_lead" }, { id: "lead2", brokerage_id: "brk1", user_type: "team_lead" })
    return w
  }
  for (const [label, tc, tier, account, releasers] of [
    ["agent on a team, nothing chosen", {}, "brokerage", "house", ["u1"]],
    ["team chose to pay", { pay_from_team: "t1" }, "brokerage", "teamacct", ["lead1"]],
    // RULE MOVED BY THE OWNER (OI-W160-12): an agent's own choice inside a brokerage charges the agent. Control: "agent on a team, nothing chosen".
    ["agent payer inside a brokerage", { pay_from_own: "ag-seat" }, "brokerage", "own", ["ag-seat"]],
    ["team tenant: agent's own account", { pay_from_own: "ag-seat" }, "team", "own", ["ag-seat"]],
    ["solo tenant typed agent", {}, "solo_agent", "own", ["ag-seat"]],
  ] as const) {
    const got: string[] = []
    let paid = ""
    for (const who of ["ag-seat", "lead1", "lead2", "u1"]) {
      const w = lw({ ...tc }, tier)
      const a: any = await quiet(() => M.adSpendAuthority?.(w, "brk1", who, w.tables.ad_campaigns[0]) ?? Promise.resolve({}))
      if (a.mayRelease) got.push(who)
      paid = w.tables.platform_credentials.find((r: Row) => r.owner_type === a.account?.owner_type)?.id ?? ""
    }
    check(`${label} → pays ${account}, released by ${releasers.join(",")}`, paid === account && got.join() === releasers.join(), { paid, got })
  }
  {
    // an agent payer exists only outside a brokerage tenant (owner hold); no team on the campaign, so the change lands on the house account
    const w = lw({ pay_from_own: "ag-seat" }, "team"); w.tables.ad_campaigns[0].team_id = null
    await quiet(() => M.requestAdLaunchApproval?.("brk1", "c1", "u1", w, "the agent") ?? Promise.resolve(null))
    const open = () => w.tables.ad_manager_actions.filter((r: Row) => r.status === "proposed")
    check("request is addressed to the one payer", open().length === 1 && open()[0].action_input.release_user_id === "ag-seat", w.tables.ad_manager_actions)
    delete w.tables.ad_campaigns[0].targeting_config.pay_from_own
    await quiet(() => M.settleAdLaunchRequests?.(w, "brk1", "c1") ?? Promise.resolve())
    check("payer changed → closed and filed again, not stuck", open().length === 1 && !open()[0].action_input.release_user_id && w.tables.ad_manager_actions.length === 2, w.tables.ad_manager_actions)
  }
  {
    const w = lw({}, "solo_agent"); w.tables.platform_credentials = []; w.tables.notifications = []
    w.tables.brokerages[0].plan_tier = "solo_agent"; w.tables.users = [{ id: "ag-seat", brokerage_id: "brk1", user_type: "agent" }]
    // the launch door: a solo tenant's one user presses Launch with nothing connected
    await quiet(() => M.launchCampaignAsApprover?.("brk1", "c1", "ag-seat", w) ?? Promise.resolve(null))
    check("solo tenant typed agent: the connect task has a recipient", w.tables.notifications.some((r: Row) => r.user_id === "ag-seat"), w.tables.notifications)
  }

  console.log("\n[x] after launch: watch and auto-pause; resume only on the releaser's press")
  const NOW = new Date()
  const loopWorld = async (spend: number) => {
    const w = await publish(world("facebook", { daily_budget: 25 }))
    w.tables.ad_campaigns[0].targeting_config.launched_at = NOW.toISOString()
    w.tables.ad_campaigns[0].targeting_config.provider_status = { state: "active", review: null, read_at: NOW.toISOString() }
    w.tables.ad_performance = [{ id: "p1", ad_campaign_id: "c1", brokerage_id: "brk1", spend, leads: 0, captured_at: NOW.toISOString() }]
    w.tables.notifications = []; w.tables.listings = []
    return w
  }
  const watch = (w: MemClient, deps: Row = {}) => quiet(() => M.watchLiveAdCampaigns?.(w, "brk1", NOW, { checkUrl: async () => ({ ok: true }), ...deps }) ?? Promise.resolve({ paused: -1 }))
  {
    let w = await loopWorld(10); let r: any = await watch(w)
    check("positive control: a healthy ad is left running", r.paused === 0 && row(w).status === "live", { r, row: row(w) })
    w = await loopWorld(90); r = await watch(w)
    check("over the approved daily spend → paused at the platform, payer told, one ledger row", r.paused === 1 && row(w).status === "paused" && !!row(w).targeting_config.auto_pause && w.tables.notifications.length > 0, { r, row: row(w) })
    const told = () => w.tables.notifications.filter((x: Row) => x.title === "We paused your ad").length
    const n = told(); r = await watch(w)
    check("duplicate tick: nothing paused or told twice", n > 0 && r.paused === 0 && told() === n, { r, n })
    const req = w.tables.ad_manager_actions.filter((a: Row) => a.action_input?.kind === "resume")
    check("resume is proposed once, not switched on by itself", req.length === 1 && req[0].status === "proposed" && row(w).status === "paused", req)
    w = await loopWorld(0); w.tables.ad_performance = []; row(w).targeting_config.provider_status = { read_error: "down", read_at: NOW.toISOString() }
    r = await watch(w)
    check("unreadable: 'could not check', never read as fine", r.unchecked === 1 && w.tables.notifications.some((x: Row) => /could not check/i.test(x.title)), { r, notes: w.tables.notifications })
  }

  console.log("\n[b/c] Google sends keywords, locations and copy, or nothing; Meta carries the approved image, or nothing")
  for (const [label, over, ok] of [
    ["positive: complete", {}, true], ["no keywords", { keywordGroups: [] }, false], ["no city or state", { locations: [] }, false],
  ] as const) {
    Object.assign(google, { approval: "APPROVED", status: "PAUSED" }); G.__F5.gateway = googleGateway
    const structure = P.buildGoogleAdStructure(googleInput())
    Object.assign(structure, over)
    const before = calls().length
    const { googleConnector } = await load("lib/ads/connectors/google.ts")
    const r: any = await quiet(() => googleConnector.publishCampaign({ structure, cred: { accessToken: "t", accountId: "123", config: { developer_token: "d" }, brokerageId: "brk1" } }))
    const made = calls().slice(before).flatMap((c) => c.body?.mutateOperations ?? [])
    check(`google ${label}`, r.ok === ok && (ok ? ["adGroupCriterionOperation", "campaignCriterionOperation", "adGroupAdOperation"].every((k) => made.some((o: Row) => k in o)) : made.length === 0), { r, made: made.length })
  }
  {
    const s = P.buildGoogleAdStructure(googleInput())
    check("negatives are sent as negative criteria, ZIP and demographics never", s.negativeKeywords.length > 0 && !JSON.stringify(s).match(/32459|"age|gender|"zip/i), s)
  }
  for (const [label, url, imageFails, ok] of [["positive: approved image", "https://cdn.example.test/a.png", false, true], ["no image", null, false, false], ["image unreadable", "https://cdn.example.test/a.png", true, false]] as const) {
    Object.assign(meta, { imageFails, bytes: PNG })
    const structure = P.buildMetaAdStructure(metaInput())
    structure.media.url = url
    const before = calls().length
    const { metaConnector } = await load("lib/ads/connectors/meta.ts")
    const r: any = await quiet(() => metaConnector.publishCampaign({ structure, cred: { accessToken: "t", accountId: "9", config: {}, brokerageId: "brk1" } }))
    const posts = calls().slice(before).filter((c) => c.via === "graphPost")
    check(`meta ${label}`, r.ok === ok && (ok ? posts.some((c) => c.body?.object_story_spec?.link_data?.image_hash) : !posts.some((c) => /campaigns/.test(String(c.path ?? c.url ?? "")))), { r, posts: posts.length })
  }

  console.log("\n[y] agent may pay (RULE MOVED BY THE OWNER, OI-W160-12)")
  for (const tier of ["brokerage", "multi_location", "team", "solo_agent"] as const) {
    const w = lw({}, tier); w.tables.ad_campaigns[0].created_by = "ag-seat"
    const who = { brokerageId: "brk1", userId: "ag-seat" }
    const o: any = await quiet(() => M.adPayerOptions?.(w, who, "c1") ?? Promise.resolve({}))
    const b: any = await quiet(() => M.adPayerOptions?.(w, { brokerageId: "brk1", userId: "u1" }, "c1") ?? Promise.resolve({}))
    const r: any = await quiet(() => M.setAdPayerChoice?.(w, who, "c1", true) ?? Promise.resolve({}))
    check(`${tier}: offered to the agent only, and accepted`, o.own === true && b.own === false && r.success === true && w.tables.ad_campaigns[0].targeting_config.pay_from_own === "ag-seat", { o, b, r })
  }
  {
    const w = lw({ auto_kind: "new_listing" }); w.tables.ad_campaigns[0].created_by = "ag-seat"
    const who = { brokerageId: "brk1", userId: "ag-seat" }
    const o: any = await quiet(() => M.adPayerOptions?.(w, who, "c1") ?? Promise.resolve({}))
    const r: any = await quiet(() => M.setAdPayerChoice?.(w, who, "c1", true) ?? Promise.resolve({}))
    const a: any = await quiet(() => M.adSpendAuthority?.(w, "brk1", "u1", w.tables.ad_campaigns[0]) ?? Promise.resolve({}))
    check("an automatic campaign is not offered, refuses the choice and charges the brokerage", o.own === false && r.success === false && a.account?.owner_type === "brokerage" && a.mayRelease === true, { o, r, a })
    w.tables.ad_campaigns[0].targeting_config.pay_from_own = "ag-seat"
    const bad: any = await quiet(() => M.adSpendAuthority?.(w, "brk1", "u1", w.tables.ad_campaigns[0]) ?? Promise.resolve({}))
    check("a payer mark that does not fit refuses; it is not re-labelled", !bad.mayRelease && !bad.account && /does not match/.test(bad.reason ?? ""), bad)
  }
  {
    const w = lw({ pay_from_own: "ag-seat" }); w.tables.platform_credentials = w.tables.platform_credentials.filter((r: Row) => r.id !== "own")
    const a: any = await quiet(() => M.adSpendAuthority?.(w, "brk1", "ag-seat", w.tables.ad_campaigns[0]) ?? Promise.resolve({}))
    const b: any = await quiet(() => M.adSpendAuthority?.(w, "brk1", "u1", w.tables.ad_campaigns[0]) ?? Promise.resolve({}))
    check("no connected account: the agent is asked to connect; no other card, no broker release", !a.account && /Connect your own/.test(a.reason ?? "") && b.mayRelease === false, { a, b })
  }
  {
    const w = world("facebook", { status: "approved", agent_user_id: "ag-seat", created_by: "ag-seat", campaign_name: "12 Harbor Lane", objective: "traffic", targeting_config: { pay_from_own: "ag-seat", locations: [{ city: "Destin", state: "FL" }], page_id: "p1", lead_form_id: "f1" } })
    w.tables.platform_credentials = [acct("house", "brokerage", "brk1"), acct("own", "agent", "ag-seat")]
    w.tables.ad_creative_variations = [{ id: "v1", brokerage_id: "brk1", ad_campaign_id: "c1", approval_status: "approved", headline: "12 Harbor Lane", primary_text: "Presented by Fixture Realty. For sale: 12 Harbor Lane, Destin.", destination_url: "https://example.test/listing/12-harbor-lane", media_asset_url: "https://example.test/home.png" }]
    G.__F5.client = w
    const broker: any = await quiet(() => M.launchCampaignAsApprover?.("brk1", "c1", "u1") ?? Promise.resolve({}))
    const refused = w.tables.ad_campaigns[0].status === "approved"
    const mine: any = await quiet(() => M.launchCampaignAsApprover?.("brk1", "c1", "ag-seat") ?? Promise.resolve({}))
    const c = w.tables.ad_campaigns[0]
    check("agent-paid in a brokerage: the broker cannot release it; the agent launches it on the agent's account",
      refused && broker.status !== "succeeded" && mine.status === "succeeded" && c.targeting_config.payer?.owner_type === "agent" && c.targeting_config.payer?.credential_id === "own", { broker, mine, payer: c.targeting_config.payer, s: c.status })
    const C3 = await load("lib/ads/connection-status.ts")
    const reach: any = await quiet(() => C3.adCampaignReach?.(w, "brk1", "u1") ?? Promise.resolve(() => false))
    await publish(w)
    const paused: any = await quiet(() => M.pauseAdCampaignAtProvider?.("brk1", "c1") ?? Promise.resolve({}))
    check("the broker reaches it and pauses it", reach(c) === true && paused.status === "succeeded", paused)
  }
  console.log("\n[z] weekly search terms: proposed, approved in one press by the payer, expiring")
  {
    const w = await publish(world("google"))
    const c = () => w.tables.ad_campaigns[0]
    c().targeting_config = { ...c().targeting_config, listing_id: "l1", launched_at: new Date().toISOString(), provider_status: { state: "enabled", review: "approved", read_at: new Date().toISOString() }, ad_plan: { version: 1, channel: { groups: [{ tier: "homes_like_it", keywords: [{ text: "homes for sale in destin" }] }], negatives: ["rent", "jobs"] }, copy: { headlines: [], descriptions: [] } } }
    w.tables.listings = [{ id: "l1", brokerage_id: "brk1", status: "active", address: "12 Harbor Lane", city: "Destin", state: "FL", public_remarks: "" }]
    w.tables.ad_performance = [{ id: "p1", ad_campaign_id: "c1", brokerage_id: "brk1", spend: 5, leads: 0, captured_at: new Date().toISOString() }]
    w.tables.notifications = []
    const realGateway = G.__F5.gateway
    G.__F5.gateway = async (call: any) => call.body?.query?.includes("search_term_view")
      ? { ok: true, status: 200, data: [{ results: [["destin condo for rent", 2, 3, 0], ["harbor lane destin house", 3, 9, 1], ["christian homes destin", 9, 40, 0], ["homes for sale in destin", 30, 60, 2]].map(([t, clicks, cost, conv]) => ({ searchTermView: { searchTerm: t }, metrics: { clicks, costMicros: Number(cost) * 1e6, conversions: conv } })) }] }
      : call.body?.query?.includes("FROM ad_group WHERE") ? { ok: true, status: 200, data: [{ results: [{ adGroup: { resourceName: "customers/1/adGroups/3" } }] }] } : realGateway(call)
    const tick = () => quiet(() => M.watchLiveAdCampaigns?.(w, "brk1", new Date(), { checkUrl: async () => ({ ok: true }) }) ?? Promise.resolve(null))
    await tick(); await tick()
    const req = () => w.tables.ad_manager_actions.filter((a: Row) => a.action_input?.kind === "keywords")
    const q = req()[0]?.action_input ?? {}
    check("one proposal a week: the rental search is a negative, the converting one a keyword, the fair-housing one neither", req().length === 1 && q.negatives?.join() === "destin condo for rent" && q.add?.join() === "harbor lane destin house", req())
    const before = calls().length
    const changed = () => calls().slice(before).filter((x) => x.body?.mutateOperations?.some((o: Row) => o.campaignCriterionOperation || o.adGroupCriterionOperation)).length
    check("nothing changes before the press", changed() === 0)
    G.__F5.client = w
    await quiet(() => M.executeAdManagerAction?.(req()[0]?.id, "ag-seat") ?? Promise.resolve(null))
    check("a seat that does not pay cannot approve it, and it stays waiting", changed() === 0 && req()[0]?.status === "proposed", req()[0])
    await quiet(() => M.executeAdManagerAction?.(req()[0]?.id, "u1") ?? Promise.resolve(null))
    check("the payer's one press sends it", changed() === 1 && req()[0]?.status === "succeeded", req()[0])
    w.tables.ad_manager_actions.push({ id: "old", brokerage_id: "brk1", action_type: "scale_ad_creative", status: "proposed", proposed_at: new Date(Date.now() - 20 * 86_400_000).toISOString(), action_input: { campaign_id: "c1", kind: "keywords" } })
    await quiet(() => M.settleAdLaunchRequests?.(w, "brk1") ?? Promise.resolve())
    check("an unanswered proposal expires", w.tables.ad_manager_actions.find((a: Row) => a.id === "old").status === "skipped")
    G.__F5.gateway = realGateway
  }
  console.log("\n[meta] a paused ad's disapproval clears or closes; it never sits")
  {
    const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
    const paused = async (days: number) => {
      const w = await publish(world("facebook"))
      const c = w.tables.ad_campaigns[0]
      c.status = "paused"; c.targeting_config = { ...c.targeting_config, provider_activation: null, auto_pause: { kind: "disapproved", why: "the ad platform disapproved the ad", at: at(days) } }
      w.tables.notifications = []; w.tables.ad_performance = []
      return w
    }
    const { metaConnector } = await load("lib/ads/connectors/meta.ts")
    Object.assign(meta, { campaign: "PAUSED", ad: "DISAPPROVED" })
    const st: any = await quiet(() => metaConnector.fetchStatus({ campaignExternalId: "1", cred: { accessToken: "t", accountId: "9", config: {}, brokerageId: "brk1" } }))
    check("a paused campaign's disapproved ad is still reported", st.ok && st.review === "disapproved", st)
    let w = await paused(1); Object.assign(meta, { ad: "DISAPPROVED" })
    await quiet(() => M.watchLiveAdCampaigns?.(w, "brk1", new Date()) ?? Promise.resolve(null))
    check("still disapproved: no resume offered", !w.tables.ad_manager_actions.some((a: Row) => a.action_input?.kind === "resume") && w.tables.ad_campaigns[0].status === "paused", { a: w.tables.ad_manager_actions, s: w.tables.ad_campaigns[0].status, p: w.tables.ad_campaigns[0].targeting_config.provider_status })
    w = await paused(20); Object.assign(meta, { ad: "PENDING_REVIEW" })
    await quiet(() => M.watchLiveAdCampaigns?.(w, "brk1", new Date()) ?? Promise.resolve(null))
    check("never approved in 14 days: closed and told, not left paused", w.tables.ad_campaigns[0].status === "ended" && w.tables.notifications.length > 0, w.tables.ad_campaigns[0])
    w = await paused(1)
    await quiet(() => M.watchLiveAdCampaigns?.(w, "brk1", new Date()) ?? Promise.resolve(null))
    check("positive: approved again → resume offered once", w.tables.ad_manager_actions.filter((a: Row) => a.action_input?.kind === "resume").length === 1, w.tables.ad_manager_actions)
  }

  console.log("\n[probe-money] tenant tier x payer choice: which account pays, and which seats may release (18)")
  const releasersOf = async (tc: Row, tier: string, only?: string) => {
    const got: string[] = []
    let paid = ""
    for (const who of ["ag-seat", "lead1", "lead2", "u1"]) {
      const w = lw({ ...tc }, tier)
      if (only) w.tables.platform_credentials = w.tables.platform_credentials.filter((r: Row) => r.id === only)
      const a: any = await quiet(() => M.adSpendAuthority?.(w, "brk1", who, w.tables.ad_campaigns[0]) ?? Promise.resolve({}))
      if (a.mayRelease) got.push(who)
      paid = w.tables.platform_credentials.find((r: Row) => r.owner_type === a.account?.owner_type)?.id ?? paid
    }
    return { paid, got: got.join() }
  }
  const choices: Record<string, Row> = { nothing: {}, team: { pay_from_team: "t1" }, own: { pay_from_own: "ag-seat" } }
  for (const [tier, choice, account, releasers] of [
    ["brokerage", "nothing", "house", "u1"], ["brokerage", "team", "teamacct", "lead1"], ["brokerage", "own", "own", "ag-seat"], // RULE MOVED BY THE OWNER (OI-W160-12)
   
    ["team", "nothing", "teamacct", "lead1"], ["team", "team", "teamacct", "lead1"], ["team", "own", "own", "ag-seat"],
    ["solo_agent", "nothing", "own", "ag-seat"], ["solo_agent", "team", "own", "ag-seat"], ["solo_agent", "own", "own", "ag-seat"],
  ] as const) {
    const r = await releasersOf(choices[choice], tier)
    check(`probe-money ${tier}/${choice}: pays ${account}`, r.paid === account, r)
    check(`probe-money ${tier}/${choice}: released by ${releasers} only`, r.got === releasers, r)
  }
  console.log("\n[OI-W160-3] a solo tenant's agent releases that tenant's own account; never inside a brokerage tenant")
  check("solo-agent tenant, house account: its agent may release", (await releasersOf({}, "solo_agent", "house")).got.split(",").includes("ag-seat"))
  check("brokerage tenant, house account: an agent may not release (the broker does)", (await releasersOf({}, "brokerage", "house")).got === "u1")

  console.log("\n[recovered r3-r6] payer never falls through; reach; approval panel; daily reminder; listing page")
  const C2 = await load("lib/ads/connection-status.ts")
  {
    const two = lw({}, "solo_agent"); two.tables.platform_credentials = [acct("a1", "agent", "someone"), acct("a2", "agent", "other")]
    const r: any = await quiet(() => M.adSpendAuthority?.(two, "brk1", "ag-seat", two.tables.ad_campaigns[0]))
    check("[1] two other people's cards: neither is charged, a connection is asked for", !r.account, r.account)
    const w = lw({}, "brokerage")
    const reach: any = async (who: string) => { const f = await quiet(() => C2.adCampaignReach?.(w, "brk1", who) ?? Promise.resolve(() => true)).catch(() => () => false); return [{ agent_user_id: "ag-seat", team_id: "t1" }, { agent_user_id: "x", team_id: "t2" }].map(f as any).join() }
    check("[9] agent sees own; the team's lead sees the team's; the other lead and a stranger do not; the broker sees all",
      (await reach("ag-seat")) === "true,false" && (await reach("lead1")) === "true,false" && (await reach("lead2")) === "false,true" && (await reach("u1")) === "true,true" && (await reach("elsewhere")) === "false,false")
    w.tables.platform_credentials[0].account_name = "Fixture Realty Ads"
    const mine: any = await quiet(() => M.adDecisionBrief?.(w, { brokerageId: "brk1", userId: "ag-seat" }, "c1") ?? Promise.resolve(null))
    const other: any = await quiet(() => M.adDecisionBrief?.(w, { brokerageId: "brk1", userId: "lead2" }, "c1") ?? Promise.resolve(null))
    check("[10] panel facts: account by name, not yours to approve, checks computed (and can fail)", mine?.accountName === "Fixture Realty Ads" && mine?.mayApprove === false && mine?.checks?.some((c: Row) => !c.ok) && other === null, { mine, other })
    await quiet(() => M.requestAdLaunchApproval?.("brk1", "c1", "ag-seat", w, "your broker") ?? Promise.resolve(null))
    const q = w.tables.ad_manager_actions.find((a: Row) => a.status === "proposed"); w.tables.notifications = []
    if (q) q.proposed_at = new Date(Date.now() - 2 * 86_400_000).toISOString()
    for (let i = 0; i < 2; i++) await quiet(() => M.settleAdLaunchRequests?.(w, "brk1") ?? Promise.resolve())
    check("[10] the person it waits for is reminded once a day", w.tables.notifications.filter((n: Row) => n.title === "Still waiting for your approval" && n.user_id === "u1").length === 1, w.tables.notifications)
    process.env.NEXT_PUBLIC_APP_URL = "https://example.test"
    const AD = await load("lib/ads/ad-destination.ts")
    w.tables.listings = [{ id: "l1", brokerage_id: "brk1", status: "active", slug: "12-harbor-lane", deleted_at: null }]; w.tables.listing_landing_pages = []
    const url: any = await quiet(() => AD.resolveAdDestination(w, { brokerageId: "brk1", listingId: "l1", attribution: { utmSource: "google", adCampaignId: "c1" } }))
    check("[8] no landing page: the listing's own page, tag kept", String(url).startsWith("https://example.test/listing/12-harbor-lane?") && String(url).includes("utm_source=google") && String(url).includes("ad_campaign_id=c1"), url)
  }

  console.log("\n[tag] every ad destination carries ad_campaign_id (what paid lead routing reads)")
  {
    const AD = await load("lib/ads/ad-destination.ts")
    const has = (u: unknown, id = "c1") => { try { return new URL(String(u)).searchParams.get("ad_campaign_id") === id } catch { return false } }
    const kept: any = AD.tagAdDestination?.("https://example.test/p?lp=a&utm_source=mine", "c1", { utmSource: "google" })
    check("an existing query string is kept, and the tag added", has(kept) && String(kept).includes("lp=a") && String(kept).includes("utm_source=mine"), kept)
    check("control: an untagged link is seen as untagged", !has("https://example.test/p?utm_campaign=c1"))
    for (const platform of ["google", "facebook"] as const) {
      const w = world(platform, { status: "approved", campaign_name: "12 Harbor Lane", objective: platform === "google" ? "leads" : "traffic", targeting_config: { locations: [{ city: "Destin", state: "FL" }], page_id: "p1", ad_plan: { approved_at: new Date().toISOString(), channel: { groups: [], negatives: [] }, copy: { headlines: ["a", "b", "c"], descriptions: ["d", "e"] } } } })
      w.tables.ad_creative_variations = [{ id: "v1", brokerage_id: "brk1", ad_campaign_id: "c1", approval_status: "approved", headline: "h", primary_text: "p", destination_url: "https://example.test/listing/12-harbor-lane", media_asset_url: "https://example.test/h.png" }]
      const LA = await load("lib/ads/launch-assembler.ts")
      const out: any = await quiet(() => LA.assembleAdFromCampaign("c1", w))
      const sent = platform === "google" ? out?.input?.creative?.destinationUrl : out?.input?.creative?.destinationUrl
      const st: any = out?.ok ? P.assembleAd(out.input) : null
      const final = platform === "google" ? st?.google?.ad?.final_urls?.[0] : st?.meta?.adCreative?.object_story_spec?.link_data?.link
      check(`${platform}: the link sent to the platform carries the tag`, has(sent) && has(final), { sent, final, e: out?.error, v: st?.validation })
    }
    const CG: any = await load("lib/ads/chatgpt-campaign.ts")
    check("chatgpt: its link builder writes the tag", /tagAdDestination\(u\.toString\(\), campaignId\)/.test(stripComments(readFileSync(join(ROOT, "lib/ads/chatgpt-campaign.ts"), "utf8"))) && !!CG)
    process.env.NEXT_PUBLIC_APP_URL = "https://example.test"
    const w = world("facebook"); w.tables.brokerage_brand_settings = [{ brokerage_id: "brk1", website_url: "acme.test" }]; w.tables.listings = []; w.tables.listing_landing_pages = []
    const site: any = await quiet(() => AD.resolveAdDestination(w, { brokerageId: "brk1", attribution: { adCampaignId: "c1" } }))
    check("the advertiser's own site is tagged too", has(site), site)
  }

  console.log("\n[logo] OI-W160-13: a picture ad carries the team's or brokerage's logo; none on file holds it")
  {
    const LA = await load("lib/ads/launch-assembler.ts")
    const mk = (over: Row) => {
      const w = world("facebook", { status: "approved", campaign_name: "12 Harbor Lane", objective: "traffic", targeting_config: { locations: [{ city: "Destin", state: "FL" }], page_id: "p1" }, ...over })
      w.tables.ad_creative_variations = [{ id: "v1", brokerage_id: "brk1", ad_campaign_id: "c1", approval_status: "approved", headline: "h", primary_text: "p", destination_url: "https://example.test/listing/x", media_asset_url: "https://example.test/h.png" }]
      w.tables.teams = [{ id: "t1", brokerage_id: "brk1", team_lead_id: "lead1", logo_url: "https://example.test/team-logo.png" }]
      w.tables.agents = [{ id: "a1", user_id: "member", brokerage_id: "brk1", team_id: "t1", is_active: true }]
      return w
    }
    const logoOf = async (over: Row) => { const out: any = await quiet(() => LA.assembleAdFromCampaign("c1", mk(over))); return out?.ok ? (P.assembleAd(out.input) as any).meta?.media?.logoUrl : out?.error }
    const team = await logoOf({ team_id: "t1" }), member = await logoOf({ agent_user_id: "member" }), house = await logoOf({ agent_user_id: "u1" })
    check("a team ad, and an agent on a team, carry the team logo", String(team).endsWith("/team-logo.png") && String(member).endsWith("/team-logo.png"), { team, member })
    check("a brokerage ad carries the brokerage logo", String(house).endsWith("/brokerage-logo.png"), house)
    const bare = mk({ status: "draft" }); delete bare.tables.brokerages[0].logo_url
    const held: any = await quiet(() => LA.assembleAdFromCampaign("c1", bare))
    G.__F5.session = { isAuthenticated: true, userId: "u1", brokerageId: "brk1", userType: "broker" }
    const C4 = await load("lib/ads/ad-creator.ts")
    const approve: any = await quiet(() => C4.updateCampaignStatus("", "c1", "", "approved"))
    check("no logo on file: held at approval and at launch with 'add your logo'", !held.ok && /Add your logo/.test(held.error ?? "") && !approve.success && /Add your logo/.test(approve.error ?? "") && bare.tables.ad_campaigns[0].status === "draft", { held, approve })
    const w = world("facebook")
    await publish(w)
    const sent = calls().find((c) => c.path?.endsWith("/adimages"))?.body?.bytes
    // the plate itself: a 64x45 white-bordered mark, 16px in from the bottom right of the 200x120 picture
    const sharp = (await import("sharp")).default
    const px = async (x: number, y: number) => Array.from(await sharp(Buffer.from(String(sent ?? ""), "base64")).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer()).join()
    const seen = sent ? { plate: await px(122, 61), elsewhere: await px(10, 10) } : null
    check("the uploaded picture carries the white logo plate, and is otherwise the approved one", seen?.plate === "255,255,255" && seen?.elsewhere === "136,170,204", seen)
  }

  console.log("\n[seal] the Google Ads developer token is sealed at rest and opens to itself")
  {
    process.env.SECRETS_ENCRYPTION_KEY = "0".repeat(64)
    const C5 = await load("lib/security/secret-crypto.ts")
    const R = await load("lib/ads/connectors/registry.ts")
    const sealedRow = (v: string) => C5.isEncrypted(v) && C5.decryptSecret(v) === "dev-token-fixture"
    const read = async (stored: string) => {
      const w = world("google"); w.tables.platform_credentials = [{ id: "g", brokerage_id: "brk1", platform: "google_ads", owner_type: "brokerage", owner_id: "brk1", account_id: "1", access_token: "tok", config: { developer_token: stored }, is_active: true }]
      const c: any = await quiet(() => R.loadConnectorCredential("brk1", "google_ads", w))
      return c?.config?.developer_token
    }
    const stored = C5.encryptSecret("dev-token-fixture")
    check("a sealed row is sealed and the connector reads the token", sealedRow(stored) && (await read(stored)) === "dev-token-fixture", { read: await read(stored) })
    check("an older plaintext row still reads", (await read("dev-token-fixture")) === "dev-token-fixture")
    check("control: a plaintext value is seen as not sealed", !sealedRow("dev-token-fixture"))
    const route = stripComments(readFileSync(join(ROOT, "app/api/integrations/oauth/[provider]/route.ts"), "utf8"))
    check("the one writer seals it", /developer_token: encryptSecret\(process\.env\.GOOGLE_ADS_DEVELOPER_TOKEN/.test(route))
  }

  console.log("\n[fair] one screen on every ad text: generation, edit, approval, publish")
  {
    const K = await load("lib/ads/ad-plan.ts")
    const BAD = ["Great For Bachelors", "A safe area away from the inner city crowd.", "Perfect for families with kids", "Ideal for a Christian family", "No immigrants"]
    const why = async (t: string) => (await (K.adFairHousingReason?.(t) ?? Promise.resolve(null))) as string | null // never quiet() in parallel: it would leave the console muted
    check("the two review phrases, familial status, religion and national origin are refused", (await Promise.all(BAD.map(why))).every((r) => r?.startsWith("Fair housing")), await Promise.all(BAD.map(why)))
    check("control: 'walking distance to the beach' and 'family room' pass", (await why("Walking distance to the beach")) === null && (await why("Family room with a view")) === null)
    const w = world("google", { status: "draft", objective: "leads", agent_user_id: "ag-seat", campaign_name: "Harbor", targeting_config: { listing_id: "l1" } })
    w.tables.listings = [{ id: "l1", brokerage_id: "brk1", address: "12 Harbor Lane", city: "Destin", state: "FL", bedrooms: 3, bathrooms: 2, property_type: "single_family", has_pool: false, public_remarks: "" }]
    w.tables.notifications = []
    const who = { brokerageId: "brk1", userId: "ag-seat", userType: "agent" }
    const made: any = await quiet(() => K.proposeAdPlan(w, who, "c1", {}, { ai: async () => ({ keywords: [], headlines: BAD.slice(0, 2), descriptions: BAD.slice(2) }) }))
    const lines = JSON.stringify(made.plan?.copy ?? {})
    const told = () => w.tables.notifications.filter((n: Row) => /Fair housing/.test(n.title)).length
    check("generation: none of them reach the plan, and a person is told", made.ok && !BAD.some((t) => lines.includes(t)) && told() > 0, { lines, n: told() })
    const from = made.plan?.copy.headlines[0]
    const edits: any[] = []
    for (const to of BAD.filter((t) => t.length <= 30)) edits.push(await quiet(() => K.editAdPlan(w, who, "c1", made.plan.version, { line: { kind: "headlines", from, to } })))
    for (const to of BAD) edits.push(await quiet(() => K.editAdPlan(w, who, "c1", made.plan.version, { line: { kind: "descriptions", from: made.plan.copy.descriptions[1], to } })))
    check("a person's edit is refused with 'Fair housing'", edits.every((e) => !e.ok && /^Fair housing/.test(e.error)), edits.map((e) => e.error))
    const good: any = await quiet(() => K.editAdPlan(w, who, "c1", made.plan.version, { line: { kind: "descriptions", from: made.plan.copy.descriptions[1], to: "Walking distance to the beach. Family room." } }))
    check("control: a lawful edit is saved", good.ok === true, good.error)
    // a line that reached storage another way is caught at approval and at publish
    const stored = w.tables.ad_campaigns[0].targeting_config.ad_plan
    stored.copy.headlines[1] = "Great For Bachelors"
    const appr: any = await quiet(() => K.approveAdPlan(w, who, "c1", stored.version, async () => ({ success: true })))
    check("approval refuses a stored line", !appr.ok && /Fair housing/.test(appr.error), appr.error)
    for (const [label, over] of [["refused", { headline: "Great For Bachelors" }], ["clean", { headline: "Harbor Lane Home" }]] as const) {
      const p = world("facebook", { status: "approved", campaign_name: "Harbor", targeting_config: {} })
      p.tables.ad_creative_variations = [{ id: "v1", brokerage_id: "brk1", ad_campaign_id: "c1", approval_status: "approved", primary_text: "See the home.", description: null, ...over }]
      p.tables.notifications = []
      p.tables.platform_credentials = [acct("house", "brokerage", "brk1")]
      const r: any = await quiet(() => M.launchCampaignAsApprover?.("brk1", "c1", "u1", p) ?? Promise.resolve({}))
      const fair = /Fair housing/.test(r.result?.reason ?? "")
      check(`publish: a headline is scanned (${label})`, label === "refused" ? r.status === "skipped" && fair && p.tables.notifications.length > 0 : !fair, r)
    }
  }

  console.log("\n[fair-tv] ChatGPT and TV copy")
  {
    const CG2 = await load("lib/ads/chatgpt-campaign.ts"), TV = await load("lib/ads/ctv-campaign.ts")
    for (const [name, bad] of [["Great For Bachelors", true], ["Walking distance to the beach", false]] as const) {
      const w = world("facebook"); w.tables.notifications = []; w.tables.listings = [{ id: "l1", brokerage_id: "brk1", address: "12 Harbor Lane", city: "Destin", state: "FL", zip: "32541", bedrooms: 3, bathrooms: 2, list_price: 500000, property_type: "single_family", photos: [], agent_id: null }]
      w.tables.ad_campaigns = []; w.tables.listing_landing_pages = []
      const a: any = await quiet(() => CG2.stageChatgptCampaign({ brokerageId: "brk1", agentUserId: "u1", listingId: "l1", campaignName: name, client: w }))
      const t: any = await quiet(() => TV.stageCtvCampaign({ brokerageId: "brk1", agentUserId: "u1", listingId: "l1", dailyBudgetCents: 5000, targeting: {}, campaignName: name, client: w }))
      const fa = /^Fair housing/.test(a.error ?? ""), ft = /^Fair housing/.test(t.error ?? "")
      check(bad ? "ChatGPT and TV refuse the typed words and tell a person" : "control: lawful words are not refused for fair housing", bad ? fa && ft && w.tables.ad_campaigns.length === 0 && w.tables.notifications.length > 0 : !fa && !ft, { a: a.error, t: t.error })
    }
  }

  console.log("\n[r9] hard patterns, warnings pass; creative approval, TV script and fork; the ChatGPT picture carries the plate")
  {
    const K = await load("lib/ads/ad-plan.ts"), C9 = await load("lib/ads/ad-creator.ts"), TV = await load("lib/ads/ctv-campaign.ts"), CG9 = await load("lib/ads/chatgpt-campaign.ts")
    const say = async (list: string[]) => { const out: Array<string | null> = []; for (const t of list) out.push((await K.adFairHousingReason(t)) as string | null); return out }
    const hard = await say(["Great for bachelors", "A safe area away from the inner city crowd.", "Ideal for empty nesters", "Perfect for young professionals", "Great for Hindus"]) // RULE CHANGED (r10, integrator): "away from the downtown crowd" is geographic seclusion; it moved to the r10 control
    check("occupant preference and coded steering are hard refusals", hard.every((r) => r?.startsWith("Fair housing")), hard)
    const fine = await say(["Wheelchair accessible", "Home on a quiet street", "Bachelor apartment near the pier", "Great for a bachelor apartment", "Family room with a view", "Mother-in-law suite", "Good schools nearby", "Private beach away from the tourist crowds"])
    check("control: features, neutral facts and warnings pass", fine.every((r) => r === null), fine)
    const { scanPublicCopy } = await load("lib/kernel/marketing/public-copy-rewrite.ts")
    const gs = await scanPublicCopy("Good schools nearby", "ad")
    check("'good schools' passes as a warning", gs.ok && gs.findings.some((f: Row) => f.severity === "medium"), gs)

    G.__F5.session = { isAuthenticated: true, userId: "u1", brokerageId: "brk1", userType: "broker" }
    for (const bad of [true, false]) {
      const w = world("facebook", { status: "draft", targeting_config: {} }); w.tables.notifications = []
      w.tables.ad_creative_variations = [{ id: "v1", brokerage_id: "brk1", ad_campaign_id: "c1", approval_status: "draft", headline: bad ? "Great For Bachelors" : "Harbor Lane Home", primary_text: "See the home.", description: null }]
      const r: any = await quiet(() => C9.approveCreativeVariation("", "v1", ""))
      const fair = /^Fair housing/.test(r.error ?? "")
      check(bad ? "creative approval refuses a fair-housing line and tells a person" : "control: a lawful creative is not refused for fair housing",
        bad ? fair && w.tables.ad_creative_variations[0].approval_status === "draft" && w.tables.notifications.length > 0 : !fair, r)
    }
    for (const bad of [true, false]) {
      const script = bad ? "Great for bachelors. Come see it." : "Good schools nearby. Come see it."
      const w = world("facebook"); w.tables.notifications = []
      w.tables.ai_video_projects = [{ id: "vp1", brokerage_id: "brk1", title: "Harbor", status: "completed", video_url: "https://example.test/v.mp4", script_content: script }]
      w.tables.ad_campaigns = [{ id: "tv1", brokerage_id: "brk1", platform: "vibe_ctv", status: "draft", campaign_name: "Harbor", targeting_config: { zips: ["32541"], video_project_id: "vp1" } }]
      const s1: any = await quiet(() => TV.stageCtvCampaign({ brokerageId: "brk1", agentUserId: "u1", videoProjectId: "vp1", dailyBudgetCents: 5000, targeting: { cities: ["Destin"] }, client: w }))
      const f: any = await quiet(() => TV.forkCtvCampaignToCompliantGeography({ campaignId: "tv1", brokerageId: "brk1", actorUserId: "u1", targeting: { cities: ["Destin"] }, client: w }))
      const fs1 = /^Fair housing/.test(s1.error ?? ""), ff = /^Fair housing/.test(f.reason ?? "")
      check(bad ? "TV: a spoken script with a hard flag is refused at staging and at the fork" : "control: a script with only a warning is not refused", bad ? fs1 && ff && w.tables.ad_campaigns.length === 1 : !fs1 && !ff, { s1: s1.error, f: f.reason })
    }
    const w = world("facebook"); w.tables.ad_campaigns = []; w.tables.listing_landing_pages = []; w.tables.notifications = []
    w.tables.brokerage_brand_settings = [{ brokerage_id: "brk1", website_url: "acme.test" }]
    w.tables.listings = [{ id: "l1", brokerage_id: "brk1", address: "12 Harbor Lane", city: "Destin", state: "FL", zip: "32541", bedrooms: 3, bathrooms: 2, list_price: 500000, property_type: "single_family", photos: [], primary_photo_url: "https://cdn.example.test/a.png", agent_id: null }]
    G.__F5.uploads = []
    const staged: any = await quiet(() => CG9.stageChatgptCampaign({ brokerageId: "brk1", agentUserId: "u1", listingId: "l1", client: w }))
    const sharp = (await import("sharp")).default
    const up = G.__F5.uploads[0]?.buffer
    const plate = up ? Array.from(await sharp(up).extract({ left: 122, top: 61, width: 1, height: 1 }).removeAlpha().raw().toBuffer()).join() : null
    check("ChatGPT: the card, the CSV and the package carry the picture with the logo plate", plate === "255,255,255" && /ad-branded/.test(staged.package?.imageUrl ?? "") && staged.package?.bulkUploadCsv.includes("ad-branded") && /ad-branded/.test(w.tables.ad_creative_variations?.find((c: Row) => c.ad_campaign_id === staged.package?.campaignId)?.media_asset_url ?? ""), { plate, e: staged.error, u: staged.package?.imageUrl })
  }

  console.log("\n[r10] no logo: no picture at all; plain seclusion is not steering")
  {
    const CG = await load("lib/ads/chatgpt-campaign.ts"), K = await load("lib/ads/ad-plan.ts")
    const w = world("facebook"); w.tables.ad_campaigns = []; w.tables.listing_landing_pages = []; w.tables.notifications = []; delete w.tables.brokerages[0].logo_url
    w.tables.brokerage_brand_settings = [{ brokerage_id: "brk1", website_url: "acme.test" }]
    w.tables.listings = [{ id: "l1", brokerage_id: "brk1", address: "12 Harbor Lane", city: "Destin", state: "FL", zip: "32541", bedrooms: 3, bathrooms: 2, list_price: 500000, property_type: "single_family", photos: [], primary_photo_url: "https://cdn.example.test/a.png", agent_id: null }]
    const r: any = await quiet(() => CG.stageChatgptCampaign({ brokerageId: "brk1", agentUserId: "u1", listingId: "l1", client: w }))
    const cr = w.tables.ad_creative_variations?.find((c: Row) => c.ad_campaign_id === r.package?.campaignId)
    G.__F5.session = { isAuthenticated: true, userId: "u1", brokerageId: "brk1", userType: "broker" }
    const C10 = await load("lib/ads/ad-creator.ts")
    const held: any = await quiet(() => C10.approveCreativeVariation("", cr?.id, ""))
    check("no logo: the creative, the CSV and the card carry no image, and the ad is held", r.success && !cr?.media_asset_url && !r.package.imageUrl && !r.package.bulkUploadCsv.includes("cdn.example.test") && !r.package.checklist.join().includes("cdn.example.test") && !held.success && /Add your logo/.test(held.error ?? ""), { e: r.error, u: r.package?.imageUrl, held: held.error })
    const why = async (t: string) => (await K.adFairHousingReason(t)) as string | null
    const coded = [await why("Far away from the urban crowd"), await why("Away from that crowd"), await why("Away from the section 8 crowd"), await why("A safe area away from the inner city crowd.")]
    check("coded 'away from the ... crowd' is refused", coded.every((x) => x?.startsWith("Fair housing")), coded)
    const plain = [await why("Tucked away from the city crowds, steps to the bay."), await why("Away from the tourist crowds"), await why("Homes away from the downtown crowd")]
    check("control: plain geographic seclusion passes", plain.every((x) => x === null), plain)
  }

  console.log("\n[chatgpt-logo/seat] ChatGPT ad held without a logo; a team lead reaches only their team")
  {
    const C6 = await load("lib/ads/ad-creator.ts")
    for (const logo of [false, true]) {
      const w = world("facebook", { status: "draft", platform: "chatgpt", agent_user_id: "u1", targeting_config: {} })
      if (!logo) delete w.tables.brokerages[0].logo_url
      w.tables.ad_creative_variations = [{ id: "v1", brokerage_id: "brk1", ad_campaign_id: "c1", approval_status: "draft", headline: "Just listed", primary_text: "See the home.", description: null }]
      G.__F5.session = { isAuthenticated: true, userId: "u1", brokerageId: "brk1", userType: "broker" }
      const r: any = await quiet(() => C6.approveCreativeVariation("", "v1", ""))
      const s2: any = await quiet(() => C6.updateCampaignStatus("", "c1", "", "approved"))
      check(logo ? "control: with a logo the ChatGPT ad is not held for one" : "ChatGPT ad with no logo is held at approval",
        logo ? !/Add your logo/.test(r.error ?? "") && s2.success === true : !r.success && /Add your logo/.test(r.error ?? "") && !s2.success && w.tables.ad_creative_variations[0].approval_status === "draft", { r, s2 })
    }
    const K = await load("lib/ads/ad-plan.ts")
    const w = world("google", { status: "draft", objective: "leads", agent_user_id: "ag-seat", targeting_config: {} })
    w.tables.users.push({ id: "lead1", brokerage_id: "brk1", user_type: "team_lead" }, { id: "lead2", brokerage_id: "brk1", user_type: "team_lead" })
    w.tables.teams = [{ id: "t1", brokerage_id: "brk1", team_lead_id: "lead1" }, { id: "t2", brokerage_id: "brk1", team_lead_id: "lead2" }]
    w.tables.team_members = [{ team_id: "t1", agent_id: "a1", brokerage_id: "brk1", is_active: true }]
    w.tables.agents = [{ id: "a1", user_id: "ag-seat", brokerage_id: "brk1" }]
    w.tables.ad_manager_actions = [{ id: "p1", brokerage_id: "brk1", status: "proposed", rationale: "x", action_input: { campaign_id: "c1", kind: "keywords" } }]
    const edit = async (u: string) => ((await quiet(() => K.editAdPlan(w, { brokerageId: "brk1", userId: u, userType: "team_lead" }, "c1", 1, {}))) as any).error as string
    check("another team's lead cannot edit the plan; this team's lead reaches it (control)", /another agent/.test(await edit("lead2")) && !/another agent/.test(await edit("lead1")), [await edit("lead2"), await edit("lead1")])
    const items = async (u: string) => (((await quiet(() => M.adLoopItems?.(w, "brk1", u, "c1") ?? Promise.resolve([]))) as any[]) ?? []).length
    check("waiting items show only to a seat that reaches the campaign", (await items("lead2")) === 0 && (await items("lead1")) === 1 && (await items("elsewhere")) === 0)
    w.tables.brokerages[0].logo_url = "https://example.test/brokerage-logo.png"
    w.tables.teams[0].logo_url = "https://example.test/team-logo.png"; w.tables.agents[0].team_id = "t1"; w.tables.platform_credentials = []
    const brief: any = await quiet(() => M.adDecisionBrief?.(w, { brokerageId: "brk1", userId: "ag-seat" }, "c1") ?? Promise.resolve(null))
    check("the approval panel shows the team logo the ad will carry", String(brief?.logo).endsWith("/team-logo.png"), brief?.logo)
  }
  console.log(`\nwave160-f5: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
void main()
