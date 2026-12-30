#!/usr/bin/env tsx
/**
 * WAVE 160 KW — the AI-written Google keyword plan (lib/ads/ad-plan.ts): tiers, match types, negatives, never-bid, 3-5 per
 * group, copy limits, the disclosure (N5), place names are not features (N6), fair housing, one-press approval.
 * Run: npm run test:wave160-kw   Red at base: W160F5_ROOT=<tree of 7bdd21065>
 * Evidence label: SIMULATED. BLIND SPOTS: the model and Google are stubs; the database is in memory; the screen is not judged here.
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
  brokerages: [{ id: "brk1", name: "Fixture Realty", ai_isa_system_user_id: "isa-ai" }],
})
const PNG = Buffer.from("89504e470d0a1a0a0000", "hex")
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
// FIXTURE MOVED (wave 160 KW review P1-1): a Google campaign launches only with an APPROVED keyword plan, so the Google campaign
// fixtures carry one. No assertion changed.
const approvedPlan = () => ({ platform: "google", version: 1, approved_version: 1 })
const googleInput = (over: Row = {}) => ({
  platform: "google", objective: "leads", campaignName: "12 Harbor Lane", dailyBudgetUsd: 25, brokerageName: "Fixture Realty",
  creative: { headline: "Harbor Lane 3-bed", primaryText: "A bright 3-bed near the water.", description: "Tour it with Fixture Realty.", destinationUrl: "https://example.test/h", mediaAssetUrl: "https://cdn.example.test/a.png", approvedHeadlines: ["Tour Harbor Lane", "Near the water in Destin"] },
  targeting: { locations: [{ city: "Destin", state: "FL" }], keywordGroups: [{ name: "Homes in Destin", keywords: [{ text: "homes for sale destin", match: "PHRASE" }] }], negativeKeywords: ["jobs", "rent"] }, specialAdCategory: "HOUSING", ...over,
})
const metaInput = () => ({
  platform: "facebook", objective: "traffic", campaignName: "12 Harbor Lane", dailyBudgetUsd: 25, brokerageName: "Fixture Realty",
  creative: { headline: "Harbor Lane", primaryText: "A bright 3-bed from Fixture Realty.", mediaAssetUrl: "https://cdn.example.test/a.png", destinationUrl: "https://example.test/h" },
  targeting: { locations: [{ city: "Destin" }] },
})

async function main() {
  console.log(`wave160-kw-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)
  const K: any = await load("lib/ads/ad-plan.ts").catch(() => null)
  if (!K?.proposeAdPlan) { check("the ad-plan spine exists", false, "lib/ads/ad-plan.ts is absent"); console.log(`\nwave160-kw: ${passed} passed, ${failed} failed`); process.exit(1) }
  const facts = { listingId: "l1", address: "12 Harbor Lane", city: "Destin", state: "FL", bedrooms: 3, bathrooms: 2, price: 450000, propertyType: "single_family", hasPool: true, remarks: "Near Bayview Drive and Lake Wales.", brandName: "Dana Fixture", brokerageName: "Fixture Realty" }
  const bad = [
    { text: "christian homes destin", tier: "homes_like_it", reason: "x" }, { text: "zillow destin", tier: "homes_like_it", reason: "x" },
    { text: "homes for sale 32541", tier: "homes_like_it", reason: "x" }, { text: "destin waterfront homes", tier: "features", reason: "x" },
  ]
  const ai = { keywords: [{ text: "destin pool homes", tier: "features", reason: "has a pool" }, ...bad], headlines: ["Perfect For Young Families", "Waterfront Living Now", "Pool Home In Destin"], descriptions: ["Call today!"] }
  // the plan is composed through the product's own door (proposeAdPlan), with the AI answer handed in
  const seeded = (f: any) => db({
    ad_campaigns: [{ id: "c1", brokerage_id: "brk1", platform: "google", status: "draft", campaign_name: "x", daily_budget: 25, agent_user_id: "n", team_id: null, targeting_config: { listing_id: "l1" } }],
    listings: [{ id: "l1", brokerage_id: "brk1", address: f.address, city: f.city, state: f.state, bedrooms: f.bedrooms, bathrooms: f.bathrooms, list_price: f.price, property_type: f.propertyType, has_pool: f.hasPool, public_remarks: f.remarks }],
    brokerages: [{ id: "brk1", name: f.brokerageName }], // FIXTURE MOVED: the reach rule reads the acting seat (u1, the broker) from users; a real session always has that row.
    users: [{ id: "n", brokerage_id: "brk1", first_name: f.brandName.split(" ")[0], last_name: f.brandName.split(" ").slice(1).join(" ") }, { id: "u1", brokerage_id: "brk1", user_type: "broker" }],
  })
  const boss = { brokerageId: "brk1", userId: "u1", userType: "broker" }
  const compose = async (f: any, answer: any) => (await quiet(() => K.proposeAdPlan(seeded(f), boss, "c1", {}, { ai: async () => answer })) as any).plan
  const p = await compose(facts, ai)
  const words = p.channel.groups.flatMap((g: any) => g.keywords.map((k: any) => k.text))
  check("positive: the AI's clean keyword is kept, ranked in its tier, with a reason", words.includes("destin pool homes"), words)
  check("fair-housing, portal, ZIP and unrecorded-feature keywords are dropped", !words.some((w: string) => /christian|zillow|32541|waterfront/.test(w)), words)
  check("every ad group holds 3 to 5 keywords, ranked 1 upward", p.channel.groups.length >= 3 && p.channel.groups.every((g: any) => g.keywords.length >= 3 && g.keywords.length <= 5) && p.channel.groups[0].tier === "this_home", p.channel.groups.map((g: any) => [g.tier, g.keywords.length]))
  check("address searches are exact, category searches are phrase", p.channel.groups[0].keywords.every((k: any) => k.match === "EXACT") && p.channel.groups[1].keywords.every((k: any) => k.match === "PHRASE"))
  check("always-on negatives and never-bid names are on the plan", ["jobs", "rent"].every((n) => p.channel.negatives.includes(n)) && p.channel.neverBid.includes("zillow"))
  check("copy is inside Google's limits and steers nobody", p.copy.headlines.length >= 3 && p.copy.headlines.every((h: string) => h.length <= 30) && p.copy.descriptions.every((d: string) => d.length <= 90) && !p.copy.headlines.some((h: string) => /famil|waterfront/i.test(h)) && p.copy.headlines.includes("Pool Home In Destin"), p.copy)
  const nw = seeded(facts)
  const first: any = await quiet(() => K.proposeAdPlan(nw, boss, "c1", {}, { ai: async () => ai }))
  const lake: any = await quiet(() => K.editAdPlan(nw, boss, "c1", first.plan.version, { add: "homes near lake wales" }))
  const water: any = await quiet(() => K.editAdPlan(nw, boss, "c1", lake.plan.version, { add: "waterfront home destin" }))
  check("N6: a street or lake name is not a feature claim", lake.ok === true && water.ok === false && /waterfront/.test(water.error), { lake: lake.error, water: water.error })
  const long = "The Very Long Licensed Brokerage Name Of The Emerald Coast And Panhandle Properties Group, LLC"
  const line = K.presentedBy(long)
  check("N5: a long licensed name keeps 'Presented by' inside 90 characters", long.length > 76 && line.startsWith("Presented by The Very Long") && line.length <= 90, line)
  const s = (await load("lib/ads/connectors/ad-payload.ts")).buildGoogleAdStructure(googleInput({ creative: { ...googleInput().creative, headlines: p.copy.headlines, descriptions: [line, ...p.copy.descriptions.slice(1)] } }))
  check("the disclosure is pinned on the ad sent", s.ad.responsive_search_ad.descriptions[0].pinned_field === "DESCRIPTION_1", s.ad)

  const world = () => db({
    ad_campaigns: [{ id: "c1", brokerage_id: "brk1", platform: "google", status: "draft", campaign_name: "Harbor", daily_budget: 25, agent_user_id: "ag-seat", team_id: null, targeting_config: { listing_id: "l1" } }],
    listings: [{ id: "l1", brokerage_id: "brk1", address: "12 Harbor Lane", city: "Destin", state: "FL", bedrooms: 3, bathrooms: 2, list_price: 450000, property_type: "single_family", has_pool: true, public_remarks: "" }],
    ad_creative_variations: [{ id: "v0", ad_campaign_id: "c1", brokerage_id: "brk1", destination_url: "https://example.test/h", approval_status: "draft" }], ...seats(),
  })
  const agent = { brokerageId: "brk1", userId: "ag-seat", userType: "agent" }
  const w = world()
  const r: any = await quiet(() => K.proposeAdPlan(w, agent, "c1", {}, { ai: async () => { throw new Error("AI off") } }))
  check("AI unavailable: the rules core still writes the plan and says so", r.ok && r.plan.channel.groups.length >= 3 && !!r.plan.ai_note, r)
  const other: any = await quiet(() => K.proposeAdPlan(world(), { ...agent, userId: "someone" }, "c1", {}, { ai: async () => ai }))
  check("another agent cannot open or change it", !other.ok, other)
  const no: any = await quiet(() => K.editAdPlan(w, agent, "c1", 1, { add: "adults only homes destin" }))
  check("a typed fair-housing search is refused with the reason", !no.ok && /Fair housing/.test(no.error), no)
  // the Studio door's contract: the one approval rule, then the write (the live door also runs the outbound compliance gate)
  const { decideContentPieceApproval } = await load("lib/kernel/approval-authority.ts")
  const door = (userId: string, userType: string) => async (id: string) => {
    const d = await decideContentPieceApproval({ brokerageId: "brk1", viewer: { userId, userType }, kind: "ad_creative", id, decision: "approve", client: w as never })
    if (!d.ok) return { success: false, error: d.reason }
    await w.from("ad_creative_variations").update({ approval_status: "approved" }).eq("id", id)
    return { success: true }
  }
  const stale: any = await quiet(() => K.approveAdPlan(w, agent, "c1", 9, door("ag-seat", "agent")))
  check("approving a version that is not on screen is refused", !stale.ok, stale)
  const early: any = await quiet(() => K.approveAdPlan(w, agent, "c1", 1, door("ag-seat", "agent")))
  await quiet(() => K.approveAdPlan(w, agent, "c1", 1, door("ag-seat", "agent")))
  check("a seat that may not approve the ad is told who does; one draft waits, nothing approved", !early.ok && /broker/i.test(early.error) && w.tables.ad_campaigns[0].status === "draft" && w.tables.ad_creative_variations.filter((v: Row) => v.generated_from === "ad_plan").length === 1, early)
  const yes: any = await quiet(() => K.approveAdPlan(w, { brokerageId: "brk1", userId: "u1", userType: "broker" }, "c1", 1, door("u1", "broker")))
  const c = w.tables.ad_campaigns[0]
  check("one press: plan approved, ad lines an approved creative, campaign approved", yes.ok && c.status === "approved" && !!c.targeting_config.ad_plan.approved_at && w.tables.ad_creative_variations.some((v: Row) => v.generated_from === "ad_plan" && v.approval_status === "approved"), { yes, c })
  const { assembleAdFromCampaign } = await load("lib/ads/launch-assembler.ts")
  const P = await load("lib/ads/connectors/ad-payload.ts")
  const asm: any = await quiet(() => assembleAdFromCampaign("c1", w))
  const out = asm.ok ? P.assembleAd(asm.input) : null
  check("what launches is the approved plan", !!out?.validation.ready && out.google.keywordGroups.length === c.targeting_config.ad_plan.channel.groups.length, { v: out?.validation, n: out?.google?.keywordGroups?.length, want: c.targeting_config.ad_plan.channel.groups.length })
  {
    const f = { listingId: "l1", address: "4 Lakeview Dr", city: "Destin", state: "FL", bedrooms: 3, bathrooms: 2, price: 1, propertyType: "single_family", hasPool: false, remarks: "Home on Lakeview Dr in Christian Village.", brandName: "Jordan Vale", brokerageName: "Fixture Realty" }
    const plan = await compose(f, { keywords: ["lakefront homes destin", "homes in christian village", "destin lakefront house"].map((text) => ({ text, tier: "features", reason: "x" })), headlines: ["Lakefront Living", "Christian Village Homes"], descriptions: [] })
    const words = JSON.stringify([plan.channel.groups, plan.copy]).toLowerCase()
    check("[7] a street name does not license lakefront, and a subdivision name cannot smuggle a religion", !words.includes("lakefront") && !words.includes("christian"), plan.copy.headlines)
  }
  console.log(`\nwave160-kw: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
void main()
