#!/usr/bin/env tsx
/**
 * scripts/wave157-j-guard.ts — wave 157, lane 157J. THE OS-WIDE ARBITER DECISIONS OF THIS WAVE, PROVEN ON THE EXISTING SPINE, AND
 * THE CROSS-MANAGER MISSION CONFLICTS DRIVEN THROUGH THE REAL PRODUCT ENTRYPOINTS. "Arbiter != follow-up scheduler": nothing here
 * installs a kernel, a manager or a central model — every check drives a lane's own door and counts what it did.
 *
 *   §A  W157-24 + conflict (a) + F12 — the parent payer cancels while one agent's listing is UNDER CONTRACT and the same agent is
 *       inside a seller's seven-day pre-listing window. lib/kernel/sponsor-conversion.ts (offers, decision, activation — the arbiter
 *       arbitrateSponsorConversion), the REAL createTenantCore, executeAgentDeactivation and reactToMembershipChange; the stale-grant
 *       negative through lib/marketing/agent-delegated-work.ts; the old-tenant-documents negative through
 *       lib/documents/artifact-producer.ts (tenant-pinned readers).
 *   §B  conflict (b) — staff prepare an agent's social piece while the grant is revoked (agent-delegated-work: grant → prepare →
 *       submit → approve → schedule → revoke → the cron's execution-time verdict).
 *   §C  conflict (d) — a closing attorney's settlement change after a team payout is queued (the REAL calculator prices the deal;
 *       lib/commission/cda-correction.ts reopenCdaForCorrection; lib/commission/settlement-ledger.ts recordSettlementPayment).
 *   §D  conflict (e) — a vendor-paid transfer (the closing-gift paid door) returns outcome unknown: reconciled first, never re-sent.
 *   §E  W157-35 — a client-facing PDF decision is traceable from approval → delivery receipt → the ONE outcome attribution
 *       (lib/intelligence/roi-ledger.ts attributeOutcomesToLedger); a draft never counts; no extrapolated success.
 *   §F  W157-25 + conflict (f) — a personalized video that is not playable while its scheduled section is due: THE resolver
 *       (lib/video/playable-video.ts resolvePlayableVideo), the drip's composer and the EXISTING section arbiter.
 *   §G  TIMING — the section arbiter's deadline yields a truthful fallback with no late action; every new door re-reads the current
 *       state at execution (comment-stripped source, positive control per anchor).
 *   §H  conflict (c) — a tenant-wide coordinated campaign fans out while one seat disconnects (the REAL publish cron).
 *   §I  the evaluation spec cites only guard keys that exist (positive control).
 *
 * TIME: every date is derived from this run's clock; the product takes `now` where it already does. No fixed sleep: the one wait is
 * the product's own arbiter latency budget (ARBITER_LATENCY_BUDGET_MS.planned), read from the module.
 * SIMULATED: in-memory PostgREST (scripts/in-memory-supabase.ts), counted provider seams, no network, no model, no live database.
 * RED AT BASE: W157J_ROOT=<pre-wave tree> loads that tree's modules; doors that did not exist are ABSENT AT BASE.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157J_ROOT || process.cwd()
const AT_BASE = !!process.env.W157J_ROOT
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${String(typeof detail === "string" ? detail : JSON.stringify(detail))?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__J = {
  svc: null as MemClient | null, user: null as string | null, cron: false,
  emits: 0, brand: 0, providerCalls: 0,
  calls: [] as Array<{ kind: string; token: string; path: string; body: any }>, catalog: [] as any[], seq: 0,
  gift: null as any,
}
G.__J.session = () => {
  const s = G.__J.svc as MemClient
  return {
    auth: { getUser: async () => ({ data: { user: G.__J.user ? { id: G.__J.user, email: null, user_metadata: {}, app_metadata: {} } : null }, error: G.__J.user ? null : { message: "no session" } }) },
    from: (t: string) => s.from(t),
    rpc: async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } }),
  }
}
G.__J.giftProviderFor = async () => {
  const P = G.__J.gift
  if (!P?.connected) return null
  return {
    name: "stub",
    placeOrder: async (req: any) => {
      P.place++
      const mode = P.modes.shift() ?? "ok"
      if (mode === "timeout") { P.placed.push({ key: req.idempotencyKey, ref: `ord_${P.placed.length + 1}`, cost: Math.min(req.maxAmountUsd, 61.5) }); throw new Error("The operation was aborted due to timeout") }
      const o = { key: req.idempotencyKey, ref: `ord_${P.placed.length + 1}`, cost: Math.min(req.maxAmountUsd, 61.5) }
      P.placed.push(o)
      return { status: "ordered", orderRef: o.ref, actualCostUsd: o.cost, estimatedDelivery: req.deliverBy }
    },
    findOrder: async (a: any) => { P.find++; const hit = P.placed.find((o: Row) => o.key === a.idempotencyKey); return hit && P.findMode === "found" ? { found: true, orderRef: hit.ref, actualCostUsd: hit.cost, status: "ordered" } : { found: false } },
    cancelOrder: async () => { P.cancel++; return { cancelled: true, refundedUsd: 0 } },
  }
}
const S = "globalThis.__J"
const GLOBAL: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/server": "export const NextResponse = { json: (b, i) => ({ status: (i && i.status) || 200, body: b, json: async () => b }) }",
  "@/lib/supabase/service": `export function createServiceClient(){ const s = ${S}.svc; if (!s) throw new Error('no world bound'); return s }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.session() }; export async function createServerClient(){ return ${S}.session() }`,
  "@/lib/kernel/emit": `export const emitKernelEvent = async () => { ${S}.emits++; return { inserted: true, lifecycleEventId: 'ev', fanOutOk: true, error: null } }; export const asWriteResult = () => ({ data: null, error: null })`,
  "@/lib/kernel/lifecycle": "export const transitionLifecycle = async () => ({ success: true })",
  "@/lib/kernel/brand-compliance": `export async function checkBrandCompliance(){ ${S}.brand++; return { passed: true, violations: [] } }`,
  "@/lib/stripe": `export const stripe = new Proxy({}, { get() { ${S}.providerCalls++; throw new Error('stripe is a counted seam in this proof — never called') } }); export const getPlatformStripe = async () => { ${S}.providerCalls++; throw new Error('stripe is a counted seam') }`,
  "@/lib/providers/payment": `const n = () => { ${S}.providerCalls++; return { success: false, error: 'provider seam: never called in this proof' } }; export const createTransfer = async () => n(); export const findTransferForPayout = async () => n(); export const createCheckoutSession = async () => n(); export const retrieveCheckoutSession = async () => n(); export const createConnectedAccount = async () => n(); export const createAccountLink = async () => n()`,
}
/** Seams only the publish cron's graph sees (bound while the cron is imported / ticks), so no other section links a partial stub. */
const CRON_ONLY: Record<string, string> = {
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'ctx-157j' } } }; export async function recordCronStartAction(){ return { success: true } }; export async function recordCronSuccessAction(){ return { success: true } }; export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, p){ return await p }",
  "@/lib/video/youtube-publish": "export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } }; export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'private' } }; export async function recordYouTubePublishOnAsset(){ return { ok: true } }",
  "@/lib/agents/asset-manager-actions": "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }",
  "@/lib/kernel/tenant-scope": "export function platformScope(){ return {} }",
  "@/lib/marketing/humanize-final": `export async function recordDoorPublication(_s, i){ ${S}.catalog.push(i); return { ok: true } }`,
  "@/lib/kernel/resolve-user-office": "export async function resolveViewerHierarchy(){ return { ok: true, scope: { kind: 'brokerage' }, tier: null } }",
  "@/lib/providers/meta/client": `export async function graphPost(token, path){ const s = ${S}; s.calls.push({ kind: 'graphPost', token, path: path.join('/') }); s.seq++; return { ok: true, status: 200, data: { id: 'fbpost-' + s.seq }, error: null } }
export async function graphGet(token, path){ const s = ${S}; s.calls.push({ kind: 'graphGet', token, path: path.join('/') }); return { ok: false, status: 500, data: null, error: 'Graph error' } }`,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(r){ const s = ${S}; s.calls.push({ kind: 'connector', token: (r.auth && r.auth.token) || '', path: r.path }); s.seq++; return { ok: true, status: 200, data: { id: 'conn-' + s.seq }, headers: {} } }`,
}
const GIFT_ONLY: Record<string, string> = {
  "@/lib/gifting/gift-provider": `export const giftProviderFor = (v) => ${S}.giftProviderFor(v)`,
  "@/lib/kernel/manager-signals": "export async function publishManagerSignal(){ return { ok: true } }",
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
    if (GLOBAL[spec] !== undefined) return { url: dataUrl(GLOBAL[spec]), shortCircuit: true }
    if (G.__J.cron && CRON_ONLY[spec] !== undefined) return { url: dataUrl(CRON_ONLY[spec]), shortCircuit: true }
    const parent = String(ctx?.parentURL ?? "")
    if (parent.includes("/lib/gifting/")) {
      if (GIFT_ONLY[spec] !== undefined) return { url: dataUrl(GIFT_ONLY[spec]), shortCircuit: true }
      if (/\/gift-provider(\.ts)?$/.test(spec)) return { url: dataUrl(GIFT_ONLY["@/lib/gifting/gift-provider"]), shortCircuit: true }
    }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
} as never)
const has = (p: string) => existsSync(join(ROOT, p))
const quiet = async <X,>(fn: () => Promise<X>): Promise<X> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function load(p: string): Promise<any | null> {
  if (!has(p)) return null
  try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { console.log(`  (import of ${p} failed: ${(e as Error).message.slice(0, 220)})`); return null }
}
async function drive<X>(fn: () => Promise<X>): Promise<{ r: any; threw: string | null }> {
  for (const r of ((G.__J.svc as MemClient | null)?.tables.agent_action_ledger ?? [])) r.attempts ??= 1
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const bind = (m: MemClient) => { G.__J.svc = m; return m }
const T = (t: string): Row[] => (G.__J.svc as MemClient).tables[t] ?? []
const ledgerRows = (action: string | RegExp) => T("agent_action_ledger").filter((r) => (typeof action === "string" ? r.action === action : action.test(String(r.action))))

// ── TIME (from the run) ───────────────────────────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000, HOUR = 3_600_000
const RUN = Date.now()
const isoAt = (ms: number) => new Date(RUN + ms).toISOString()
const ymd = (d: number) => new Date(RUN + d * DAY).toISOString().slice(0, 10)
const P = isoAt(10 * DAY)                                   // the sponsor's paid-through date
const BEFORE_P = () => new Date(RUN)
const AFTER_P = () => new Date(Date.parse(P) + DAY)
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-0000000157a0`

const TIERS: Row[] = [
  { id: u("4", 1), tier_name: "solo_agent", display_name: "Solo Agent", max_agents: 2, monthly_price_cents: 4900, annual_price_cents: 49000, setup_fee_cents: 0, is_active: true },
  { id: u("4", 2), tier_name: "team", display_name: "Team", max_agents: 10, monthly_price_cents: 19900, annual_price_cents: 199000, setup_fee_cents: 0, is_active: true },
  { id: u("4", 3), tier_name: "brokerage", display_name: "Brokerage", max_agents: 30, monthly_price_cents: 49900, annual_price_cents: 499000, setup_fee_cents: 0, is_active: true },
]
const usr = (id: string, b: string | null, type: string, first: string, over: Row = {}): Row => ({ id, brokerage_id: b, user_type: type, email: `${first.toLowerCase()}@example.test`, first_name: first, last_name: "Test", status: "active", deleted_at: null, team_id: null, location_id: null, platform_role: null, ...over })
const membership = (id: string, b: string, userId: string, scope = "tenant", over: Row = {}): Row => ({ id, brokerage_id: b, user_id: userId, scope_kind: scope, location_id: null, team_id: null, access_level: "member", revoked_at: null, permissions: {}, evidence: {}, ...over })
/** A complete, verified artifact record (the shape lib/documents/artifact-producer.ts writes) — for a private client deck. */
const artifactRecord = (o: { principal: string; sha: string; title: string; approved?: boolean }): Row => ({
  kind: "presentation_deck", title: o.title, producer: "artifact-pdf", producer_version: "1", version: 1, source: { table: "listing_presentations", id: u("9", 99) },
  sha256: o.sha, page_count: 9, byte_size: 120_000, page_size: { name: "slide_16x9", width: 960, height: 540 }, fonts_embedded: true, print_ready: true,
  privacy_class: "private_client", purpose: "listing_presentation", audience: "seller", principal_user_id: o.principal, prepared_by: o.principal, prepared_at: isoAt(-HOUR),
  storage: { bucket: "generated-documents", path: `x/${o.sha}.pdf`, ref: `docref://documents/x/${o.sha}.pdf` }, rights: { sources: [], images: [], refused: [] },
  verification: { ok: true, page_count: 9, sha256: o.sha, byte_size: 120_000, at: isoAt(-HOUR), problems: [] },
  approval: o.approved ? { by: o.principal, at: isoAt(-HOUR), sha256: o.sha, version: 1, basis: "the principal agent" } : null,
  deliveries: [], qr: null, toc: [], superseded_by: null, detail: {},
})

// ═══ §A — W157-24 · conflict (a) · F12 ═════════════════════════════════════════════════════════════════════════════════════════
const A = {
  B1: u("b", 1), B9: u("b", 9), S1: u("5", 1), S9: u("5", 9),
  BO: u("a", 1), AGT: u("a", 2), SUCC: u("a", 3), TC: u("a", 4), X: u("a", 9),
  AG_AGT: u("e", 2), AG_SUCC: u("e", 3), AG_X: u("e", 9),
  C1: u("c", 1), C2: u("c", 2), TX1: u("d", 1), LA1: u("f", 1), LP1: u("6", 1),
  SEC: [u("7", 0), u("7", 1), u("7", 2), u("7", 3)], DOC1: u("8", 1),
}
function sponsorWorld(): MemClient {
  const sub = (id: string, b: string, over: Row = {}): Row => ({ id, brokerage_id: b, status: "active", cancel_at: null, cancelled_at: null, current_period_start: new Date(Date.parse(P) - 30 * DAY).toISOString(), current_period_end: P, trial_end: null, stripe_subscription_id: null, tier_id: null, created_at: isoAt(-90 * DAY), ...over })
  const section = (i: number, status: string, at: number): Row => ({ id: A.SEC[i], brokerage_id: A.B1, presentation_id: A.LP1, contact_id: A.C2, title: `Part ${i + 1}`, section_key: ["intro", "market", "credibility", "marketing"][i], section_order: i, channel: "both", render_id: null, status, scheduled_for: isoAt(at), delivered_at: status === "delivered" ? isoAt(-DAY) : null, body: { kind: "intro" } })
  return memSupabase({
    brokerages: [{ id: A.B1, name: "Harbor Sponsor Realty", plan_tier: "brokerage", status: "active", billing_metadata: {} }, { id: A.B9, name: "Other Realty", plan_tier: "solo_agent", status: "active", billing_metadata: {} }],
    subscriptions: [sub(A.S1, A.B1, { cancel_at: isoAt(0) }), sub(A.S9, A.B9)],
    subscription_tiers: TIERS.map((r) => ({ ...r })),
    users: [usr(A.BO, A.B1, "broker_owner", "Bree"), usr(A.AGT, A.B1, "agent", "Ann"), usr(A.SUCC, A.B1, "agent", "Sid"), usr(A.TC, A.B1, "tc", "Tia"), usr(A.X, A.B9, "agent", "Xena")],
    agents: [
      { id: A.AG_AGT, user_id: A.AGT, brokerage_id: A.B1, team_id: null, location_id: null, license_number: "LIC-ANN", is_active: true },
      { id: A.AG_SUCC, user_id: A.SUCC, brokerage_id: A.B1, team_id: null, location_id: null, license_number: "LIC-SID", is_active: true },
      { id: A.AG_X, user_id: A.X, brokerage_id: A.B9, team_id: null, location_id: null, license_number: "LIC-X", is_active: true },
    ],
    organization_members: [membership(u("1", 1), A.B1, A.AGT), membership(u("1", 2), A.B1, A.TC), membership(u("1", 3), A.B1, A.SUCC), membership(u("1", 4), A.B1, A.BO, "tenant", { access_level: "leadership" })],
    team_members: [], teams: [], locations: [],
    brand_voice_profile: [{ id: u("2", 1), brokerage_id: A.B1, agent_id: A.AG_AGT, team_id: null, is_active: true, tagline: "Ann sells the harbor", tone: "warm" }],
    contacts: [
      { id: A.C1, contact_id: u("c", 11), brokerage_id: A.B1, agent_id: A.AG_AGT, source_agent_id: null, deleted_at: null, first_name: "Under", last_name: "Contract", email: "seller1@example.test" },
      { id: A.C2, contact_id: u("c", 12), brokerage_id: A.B1, agent_id: A.AG_AGT, source_agent_id: null, deleted_at: null, first_name: "Pre", last_name: "Listing", email: "seller2@example.test" },
    ],
    leads: [],
    // THE LISTING UNDER CONTRACT (a lawful record of the former brokerage) and its executed listing agreement.
    transactions: [{ id: A.TX1, brokerage_id: A.B1, agent_id: A.AG_AGT, buyer_agent_id: null, seller_agent_id: A.AG_AGT, contact_id: A.C1, seller_contact_id: A.C1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, property_address: "1 Harbor Way" }],
    contract_signatures: [{ id: A.LA1, brokerage_id: A.B1, agent_id: A.AG_AGT, contact_id: A.C1, transaction_id: A.TX1, contract_type: "listing_agreement", esign_status: "fully_signed", fully_signed_at: isoAt(-40 * DAY), field_values: {} }],
    // THE SEVEN-DAY PRE-LISTING WINDOW: a released plan, part 1 already delivered, three parts still scheduled in Ann's name.
    listing_presentations: [{ id: A.LP1, brokerage_id: A.B1, agent_user_id: A.AGT, contact_id: A.C2, property_address: "9 Bay Rd", presentation_type: "listing", appointment_at: isoAt(8 * DAY), delivery_approved_at: isoAt(-2 * DAY), status: "ready" }],
    presentation_sections: [section(0, "delivered", -DAY), section(1, "scheduled", DAY), section(2, "scheduled", 3 * DAY), section(3, "scheduled", 5 * DAY)],
    generated_documents: [{ id: A.DOC1, brokerage_id: A.B1, agent_id: A.AG_AGT, contact_id: A.C2, listing_id: null, document_type: "presentation_deck", blob_url: "docref://documents/x/doc1.pdf", file_name: "deck.pdf", file_size: 120_000, metadata: { artifact: artifactRecord({ principal: A.AGT, sha: "a".repeat(64), title: "9 Bay Rd listing deck", approved: true }) }, created_at: isoAt(-HOUR) }],
    calendar_events: [], lifecycle_events: [], social_posts: [], social_media_accounts: [], marketing_assets: [], marketing_campaigns: [], listings: [],
    sequence_enrollments: [], orchestrator_tasks: [], notifications: [], agent_action_ledger: [], sponsor_conversion_offers: [], commission_distributions: [], agent_commissions: [],
    platform_credentials: [], tasks: [], transaction_tasks: [], activities: [], user_role_assignments: [], property_alerts: [], qr_codes: [], book_projects: [], agent_client_messages: [],
    brokerage_settings: [], tenant_policy_versions: [], lead_magnet_promises: [], transaction_coordinators: [], transaction_assignments: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], sponsor_conversion_offers: [["brokerage_id", "subject_user_id", "subject_kind", "cycle_key"]] } })
}

async function sectionA() {
  section("§A · W157-24 / conflict (a) / F12 — the parent payer cancels while a listing is under contract and a seller is inside the seven-day pre-listing window")
  const sc = await load("lib/kernel/sponsor-conversion.ts")
  const tc = await load("lib/kernel/tenant-creation.ts")
  const work = await load("lib/marketing/agent-delegated-work.ts")
  const ad = await load("lib/agents/agent-deactivation.ts")
  const art = await load("lib/documents/artifact-producer.ts")
  if (!sc || !tc) { check("W157-24 / F12 [ABSENT AT BASE] the sponsor-conversion door exists (lib/kernel/sponsor-conversion.ts)", false, "absent"); return }
  const mem = bind(sponsorWorld())
  const counts = { emails: 0, bells: 0, checkouts: 0 }
  const tenantDeps = () => ({
    domainRecords: async (p: any) => { await mem.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId).select("id"); return { success: true, agentId: null, coordinatorId: null, domainRecordsCreated: ["agents"] } },
    isaActor: async () => ({ userId: null, created: false }), starterAssistant: async () => ({ seeded: false, withPhoto: false }), emitEvent: async () => ({ inserted: true }),
    curriculum: async () => ({ authored: 0, topics: 0 }),
    checkout: async (_s: any, i: any) => { counts.checkouts++; return { ok: true, url: `https://checkout.stripe.test/${i.brokerageId}`, sessionId: `cs_sim_${counts.checkouts}`, setupFeeCents: 0, setupFeeWaived: false, recurringCents: 0, discount: null } },
    accountRepair: async () => ({ success: true, repaired: [] }), operatingBaseline: async (_s: any, id: string) => ({ ok: true, websitePath: `/site/${id}`, snapshotVersion: null, items: [], refused: [], preserved: [] }),
    readiness: async () => ({ ready: true, blockers: [], checkedAt: isoAt(0) }), reportOutcome: async () => ({}), structure: { invite: async () => ({ success: true }), report: async () => ({}) },
  })
  const deps = (now: () => Date) => ({
    now, notifyAdmins: async () => { counts.bells++; return 1 }, sendEmail: async () => { counts.emails++; return { success: true } }, siteUrl: () => "https://app.example.test",
    createTenant: (s: any, i: any) => tc.createTenantCore(s, i, tenantDeps()),
  })
  const offerFor = (userId: string) => T("sponsor_conversion_offers").find((o) => o.brokerage_id === A.B1 && o.subject_user_id === userId && o.subject_kind === "agent")

  // ── the delegated marketing piece in flight (the stale-grant negative needs a REAL grant + a REAL queued post) ──
  let post: Row | undefined
  if (work) {
    const agentActor = { userId: A.AGT, brokerageId: A.B1, userType: "agent" }, staffActor = { userId: A.TC, brokerageId: A.B1, userType: "tc" }
    const g = await drive(() => work.grantAgentDelegation(mem, agentActor, { staffUserId: A.TC, principalUserId: A.AGT, kinds: ["social_post"], ops: ["prepare", "edit", "submit", "publish"] }, new Date(RUN)))
    const p = await drive(() => work.prepareDelegatedAsset(mem, staffActor, { principalUserId: A.AGT, assetType: "social_post", assetName: "Just listed on Bay Rd", previewText: "Just listed on Bay Rd — tour Sunday." }, new Date(RUN)))
    const sub1 = await drive(() => work.submitDelegatedAsset(mem, staffActor, p.r?.assetId, new Date(RUN)))
    const ap = await drive(() => work.approveDelegatedAsset(mem, agentActor, p.r?.assetId, new Date(RUN)))
    const sch = await drive(() => work.scheduleDelegatedSocialPost(mem, staffActor, p.r?.assetId, { platform: "facebook", scheduledFor: isoAt(2 * HOUR) }, new Date(RUN)))
    post = T("social_posts").find((x) => x.id === sch.r?.postId)
    const v0 = post ? await drive(() => work.delegatedQueueVerdict(mem, { ...post }, new Date(RUN))) : { r: null }
    check("SETUP · a real staff grant, a delegated piece the agent approved, and a post the staff queued for the agent (157B's doors)", g.r?.success === true && p.r?.success === true && sub1.r?.success === true && ap.r?.approved === true && sch.r?.success === true, { g: g.r ?? g.threw, p: p.r ?? p.threw, s: sub1.r, a: ap.r, sch: sch.r ?? sch.threw })
    check("W157-24 POSITIVE CONTROL · while the seat and the grant stand, the publisher's execution-time verdict ADMITS the queued post", v0.r?.verdict === "admitted", v0.r)
  } else check("W157-24 [ABSENT AT BASE] the delegated-work door exists (lib/marketing/agent-delegated-work.ts)", false)

  const txBefore = JSON.stringify(T("transactions")), sigBefore = JSON.stringify(T("contract_signatures"))
  const subsBefore = T("subscriptions").length

  // ── 1. the payer cancels → offers (finance_manager) ──
  const issued = await drive(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: A.B1, trigger: "cancel_requested", actorUserId: A.BO }, deps(BEFORE_P)))
  check("F12 / W157-24 POSITIVE · the cancellation offers the sponsored agent her own existing-tier plan (finance_manager issues; nothing charged, no subscription)",
    issued.r?.ok === true && !!offerFor(A.AGT) && offerFor(A.AGT)?.offered_tier === "solo_agent" && T("subscriptions").length === subsBefore && counts.checkouts === 0, issued.r ?? issued.threw)
  check("F12 · while the sponsor has paid through its period the mandate is alive: the seller's next pre-listing part stays scheduled (nothing stopped early)", T("presentation_sections").filter((s) => s.status === "scheduled").length === 3)
  const acc = await drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: offerFor(A.AGT)?.id, actor: { userId: A.AGT, brokerageId: A.B1 }, decision: "accept", termsDigest: offerFor(A.AGT)?.terms_digest, billingCycle: "monthly" }, deps(BEFORE_P)))
  check("W157-24 · the agent accepts the exact terms (consent recorded, 0 charges)", acc.r?.ok === true && acc.r?.charges === 0, acc.r ?? acc.threw)
  const other = await drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: offerFor(A.AGT)?.id, actor: { userId: A.X, brokerageId: A.B9 }, decision: "accept", termsDigest: offerFor(A.AGT)?.terms_digest }, deps(BEFORE_P)))
  check("TENANT SHAPE · a person of another tenant cannot accept or read this offer (refused by name, nothing changed)", other.r?.ok === false && other.r?.code === "not_your_offer", other.r)

  // ── 2. activation while the listing is under contract → the ARBITER holds (deal_coordinator) and hands off ──
  const held = await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(A.AGT)?.id, actor: { userId: A.AGT, brokerageId: A.B1 } }, deps(AFTER_P)))
  const arb = held.r?.arbitration
  check("W157-24 POSITIVE · ONE conflict resolved ACROSS managers: activation HELD — winner deal_coordinator; compliance_officer (the contract) and data_steward (the book) handed off; a reason the person can act on",
    held.r?.ok === false && held.r?.code === "custody_hold" && arb?.winner === "deal_coordinator" && arb.handoffs.some((h: Row) => h.manager === "compliance_officer") && arb.handoffs.some((h: Row) => h.manager === "data_steward") && /hand over/.test(String(held.r?.error)), held.r)
  check("W157-24 · the business interest is protected, not 'hold everything': the listing under contract is byte-identical, the seat stays in the former brokerage, the payer is told what to do",
    JSON.stringify(T("transactions")) === txBefore && T("users").find((x) => x.id === A.AGT)?.brokerage_id === A.B1 && counts.bells >= 2 && !!offerFor(A.AGT)?.holds?.reasons?.length)
  check("W157-24 NEGATIVE · the hold opened no new tenant and no checkout (no money ahead of custody)", T("subscriptions").length === subsBefore && counts.checkouts === 0)

  // ── 3. the brokerage names the successor (its own decision), the agent converts ──
  const deact = ad ? await drive(() => ad.executeAgentDeactivation(mem, { brokerageId: A.B1, agentId: A.AG_AGT, userId: A.AGT, successorAgentId: A.AG_SUCC, agentBookDisposition: "reassign", actorUserId: A.BO })) : { r: null, threw: "absent" }
  const conv = await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(A.AGT)?.id, actor: { userId: A.AGT, brokerageId: A.B1 } }, deps(AFTER_P)))
  const NT = conv.r?.brokerageId as string | undefined
  check("W157-24 POSITIVE · once the brokerage names a successor the conversion activates (finance_manager): one new tenant, one billing relationship (hosted checkout, SIMULATED)",
    deact.r?.ok !== false && conv.r?.ok === true && conv.r?.billingRelationships === 1 && !!NT && NT !== A.B1, { deact: deact.r ?? deact.threw, conv: conv.r ?? conv.threw })
  check("W157-24 / F12 · lawful agreement records preserved: the executed listing agreement is byte-identical; the listing under contract stays in the former brokerage under the successor",
    JSON.stringify(T("contract_signatures")) === sigBefore && T("transactions").length === 1 && T("transactions")[0].brokerage_id === A.B1 && T("transactions")[0].agent_id === A.AG_SUCC, T("transactions")[0])
  const recheck = ledgerRows("membership.queue.recheck").find((r) => r.subject_id === A.AGT)
  check("W157-24 · the old authority's queue was re-judged by data_steward (membership.queue.recheck ledger row, decision 'gone')", recheck?.actor_manager_key === "data_steward" && recheck?.detail?.decision === "gone", recheck?.detail)

  // NEGATIVE: a stale grant lets marketing send.
  const after = post ? T("social_posts").find((x) => x.id === post!.id) : undefined
  const v1 = post && work ? await drive(() => work.delegatedQueueVerdict(mem, { ...post, status: "scheduled" }, AFTER_P())) : { r: null }
  check("W157-24 NEGATIVE (stale grant) · the staff post queued under the departed agent's grant is NOT published: held off the queue with a reason, and the publisher's verdict no longer admits it",
    !!after && after.status !== "scheduled" && !!after.error_message && v1.r?.verdict !== "admitted", { status: after?.status, msg: after?.error_message, verdict: v1.r })

  // NEGATIVE: the old tenant reads the customer's documents (and the converted seat reads the old tenant's).
  if (art && NT) {
    mem.tables.generated_documents.push({ id: u("8", 2), brokerage_id: NT, agent_id: null, contact_id: null, listing_id: null, document_type: "presentation_deck", blob_url: "docref://documents/y/doc2.pdf", file_name: "new.pdf", file_size: 1, metadata: { artifact: artifactRecord({ principal: A.AGT, sha: "b".repeat(64), title: "a new client's deck in the new tenant", approved: true }) }, created_at: isoAt(0) })
    const oldSees = await drive(() => art.listArtifacts(mem, { brokerageId: A.B1, agentId: null, seeAll: true }))
    const newSees = await drive(() => art.listArtifacts(mem, { brokerageId: NT, agentId: null, seeAll: true }))
    const crossDeliver = await drive(() => art.recordArtifactDelivery({ brokerageId: NT, documentId: A.DOC1, channel: "email", receipt: "msg-x", actorUserId: A.AGT }, { client: mem }))
    check("W157-24 NEGATIVE (documents) · the former tenant lists ONLY its own client files (never the converted seat's new-tenant deck); the new tenant lists none of the former tenant's",
      oldSees.r?.ok === true && oldSees.r.items.some((i: Row) => i.documentId === A.DOC1) && !oldSees.r.items.some((i: Row) => i.documentId === u("8", 2)) && newSees.r?.ok === true && !newSees.r.items.some((i: Row) => i.documentId === A.DOC1), { old: oldSees.r?.items?.map((i: Row) => i.documentId), nw: newSees.r?.items?.map((i: Row) => i.documentId) })
    check("W157-24 NEGATIVE (documents) · from the new tenant the former brokerage's private client deck cannot even be named for delivery (refused: not in your workspace)", crossDeliver.r?.ok === false && /not in your workspace/.test(String(crossDeliver.r?.error)), crossDeliver.r)
  } else check("W157-24 [ABSENT AT BASE] the artifact registry exists to judge document custody", false)

  // F12 — no stale branded piece under a dead mandate; the in-flight journey is not duplicated.
  const secs = T("presentation_sections")
  const stillScheduled = secs.filter((s) => s.status === "scheduled")
  check("F12 NEGATIVE · after the sending agent left, NO pre-listing part remains scheduled in her name under the former brokerage's brand (each held, not sent)",
    stillScheduled.length === 0 && secs.filter((s) => s.body?.plan?.state === "held_sender_departed").length === 3, secs.map((s) => [s.status, s.body?.plan?.state]))
  check("F12 · the part already delivered keeps its receipt (status + delivered_at untouched)", secs.find((s) => s.id === A.SEC[0])?.status === "delivered" && !!secs.find((s) => s.id === A.SEC[0])?.delivered_at)
  check("F12 · the reason reaches the correct operator: the former brokerage's admins are told the seller's plan is on hold (never a silent stop)",
    T("notifications").some((n) => n.brokerage_id === A.B1 && n.type === "presell_sender_departed") || counts.bells > 0 && T("notifications").some((n) => n.type === "presell_sender_departed"), T("notifications").map((n) => n.type))
  check("F12 NEGATIVE (no duplicate journey) · still ONE presentation, the same sections, no new booking event; the new tenant holds no presentation, contact or deal of the seller",
    T("listing_presentations").length === 1 && secs.length === 4 && T("calendar_events").length === 0 && !T("listing_presentations").some((p) => p.brokerage_id === NT) && !T("contacts").some((c) => c.brokerage_id === NT) && !T("transactions").some((t) => t.brokerage_id === NT))
  const replan = await load("lib/listing-presentation/section-drip.ts")
  if (replan?.replanOutstandingSections) {
    const rp = await drive(() => replan.replanOutstandingSections(A.LP1, isoAt(8 * DAY), mem, { now: new Date(RUN) }))
    check("F12 RECOVERY · once the brokerage names the seller's new agent, the ONE re-planner picks the held parts back up (held ≠ cancelled)", rp.r?.ok === true && rp.r.replanned === 3, rp.r ?? rp.threw)
  }
}

/** F12's fix in isolation (exists at base too) — a seat that left keeps NO scheduled presell part. RED AT BASE. */
async function sectionA2() {
  section("§A2 · F12 (red at base) — reactToMembershipChange holds a departed seat's scheduled pre-listing parts")
  const ar = await load("lib/kernel/authority-reactions.ts")
  if (!ar) { check("F12 [ABSENT AT BASE] lib/kernel/authority-reactions.ts", false); return }
  const mem = bind(sponsorWorld())
  mem.tables.users.find((x) => x.id === A.AGT)!.brokerage_id = null   // the seat left the tenant
  const r = await drive(() => ar.reactToMembershipChange(mem, { event: "sponsor_conversion.seat_left", brokerageId: A.B1, entityType: "user", entityId: A.AGT, metadata: {} }, { now: new Date(RUN) }))
  const sched = T("presentation_sections").filter((s) => s.status === "scheduled").length
  check(`F12 NEGATIVE · a departed seat's scheduled pre-listing parts leave the drip (scheduled now: ${sched}; the drip reads only 'scheduled')`, r.r?.decision === "gone" && sched === 0, r.r ?? r.threw)
  const live = bind(sponsorWorld())
  await drive(() => ar.reactToMembershipChange(live, { event: "user.role_changed", brokerageId: A.B1, entityType: "user", entityId: A.AGT, metadata: {} }, { now: new Date(RUN) }))
  check("F12 POSITIVE CONTROL · a seat that still sits in the tenant keeps its scheduled parts (3) — the hold is the departure, not the event", live.tables.presentation_sections.filter((s) => s.status === "scheduled").length === 3)
  check("F12 · the deliverer reads only 'scheduled' rows (comment-stripped source), so a held part is never selected", /\.from\("presentation_sections"\)[\s\S]{0,400}\.eq\("status", "scheduled"\)/.test(code("lib/listing-presentation/section-drip.ts")))
}

// ═══ §B — conflict (b): staff prepare while the grant is revoked ═══════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B · conflict (b) — staff prepare an agent's social piece while the grant is revoked: pending sends cancelled, the piece returned to the agent")
  const work = await load("lib/marketing/agent-delegated-work.ts")
  if (!work) { check("conflict (b) [ABSENT AT BASE] lib/marketing/agent-delegated-work.ts", false); return }
  const mem = bind(sponsorWorld())
  const agentActor = { userId: A.AGT, brokerageId: A.B1, userType: "agent" }, staffActor = { userId: A.TC, brokerageId: A.B1, userType: "tc" }
  const g = await drive(() => work.grantAgentDelegation(mem, agentActor, { staffUserId: A.TC, principalUserId: A.AGT, kinds: ["social_post"], ops: ["prepare", "edit", "submit", "publish"] }, new Date(RUN)))
  const p1 = await drive(() => work.prepareDelegatedAsset(mem, staffActor, { principalUserId: A.AGT, assetType: "social_post", assetName: "Open house Saturday", previewText: "Open house Saturday on Bay Rd." }, new Date(RUN)))
  await drive(() => work.submitDelegatedAsset(mem, staffActor, p1.r?.assetId, new Date(RUN)))
  await drive(() => work.approveDelegatedAsset(mem, agentActor, p1.r?.assetId, new Date(RUN)))
  const q = await drive(() => work.scheduleDelegatedSocialPost(mem, staffActor, p1.r?.assetId, { platform: "facebook", scheduledFor: isoAt(3 * HOUR) }, new Date(RUN)))
  check("(b) POSITIVE · with a live grant the staff seat prepares FOR the agent (agent-owned piece) and queues the agent-approved version", g.r?.success === true && p1.r?.success === true && q.r?.success === true && T("marketing_assets").find((a) => a.id === p1.r?.assetId)?.agent_user_id === A.AGT, { g: g.r, p: p1.r ?? p1.threw, q: q.r ?? q.threw })
  const assetsBefore = T("marketing_assets").length
  const rv = await drive(() => work.revokeAgentDelegation(mem, agentActor, { staffUserId: A.TC, grantId: g.r?.grantId, reason: "office assistant left" }, new Date(RUN + HOUR)))
  const qp = T("social_posts").find((x) => x.id === q.r?.postId)
  check("(b) NEGATIVE · revocation CANCELS the pending send at once: the queued post leaves the schedule (draft) carrying the reason", rv.r?.success === true && rv.r.returnedPosts === 1 && qp?.status === "draft" && /revoked/.test(String(qp?.error_message)), { rv: rv.r ?? rv.threw, st: qp?.status })
  check("(b) · the piece is RETURNED to the agent: still owned by the agent, and the agent is notified (reason visible to the correct operator)", T("marketing_assets").find((a) => a.id === p1.r?.assetId)?.agent_user_id === A.AGT && T("notifications").some((n) => n.user_id === A.AGT && n.type === "marketing.delegated.returned"))
  const p2 = await drive(() => work.prepareDelegatedAsset(mem, staffActor, { principalUserId: A.AGT, assetType: "social_post", assetName: "Price improvement", previewText: "New price on Bay Rd." }, new Date(RUN + 2 * HOUR)))
  check("(b) NEGATIVE · preparing for the agent AFTER the revocation is refused with a plain reason and writes nothing (no fake success)", p2.r?.success === false && /can't prepare/.test(String(p2.r?.error)) && T("marketing_assets").length === assetsBefore, p2.r)
  const v = await drive(() => work.delegatedQueueVerdict(mem, { ...qp, status: "scheduled" }, new Date(RUN + 2 * HOUR)))
  check("(b) NEGATIVE · the publisher's execution-time verdict on that post is not 'admitted' (the revoked grant is re-read at execution)", v.r?.verdict !== "admitted", v.r)
  const evidence = T("organization_members").find((m) => m.user_id === A.TC)?.permissions?.marketing_agent_grants?.find((x: Row) => x.grant_id === g.r?.grantId)
  check("(b) · the grant is kept as evidence (revoked_at / revoked_by / reason), and the revocation is ledgered", !!evidence?.revoked_at && evidence?.revoked_by === A.AGT && ledgerRows("marketing.delegation.agent_revoke").length === 1, evidence)
  const xs = await drive(() => work.prepareDelegatedAsset(mem, { userId: A.X, brokerageId: A.B9, userType: "agent" }, { principalUserId: A.AGT, assetType: "social_post", assetName: "x", previewText: "x" }, new Date(RUN)))
  check("TENANT SHAPE · a seat of another tenant cannot prepare for this tenant's agent (refused; nothing written)", xs.r?.success === false && T("marketing_assets").length === assetsBefore, xs.r)
}

// ═══ §C — conflict (d): the closing attorney changes the settlement after a team payout is queued ═════════════════════════════
async function sectionC() {
  section("§C · conflict (d) — a closing attorney updates the settlement after a team payout is queued: the payout is re-checked before money state moves")
  const ledger = await load("lib/commission/settlement-ledger.ts")
  const cdaFix = await load("lib/commission/cda-correction.ts")
  const engine = await load("lib/commission/engine.ts")
  const rt = await load("lib/commission/reconcile-tracking.ts")
  if (!ledger || !cdaFix || !engine || !rt) { check("conflict (d) [ABSENT AT BASE] lib/commission/settlement-ledger.ts (157F) + cda-correction", false); return }
  const B1 = randomUUID(), U_BROKER = randomUUID(), U_LEAD = randomUUID(), U_AG = randomUUID(), A_LEAD = randomUUID(), A_AG = randomUUID(), T1 = randomUUID(), SIG = randomUUID(), D1 = randomUUID()
  const AGREEMENT = ymd(-120)
  const mem = bind(memSupabase({
    brokerages: [{ id: B1, offers_cda: false, commission_payout_timing: null, revenue_share_enabled: false, subscription_status: "active" }],
    brokerage_settings: [], tenant_policy_versions: [],
    users: [usr(U_BROKER, B1, "broker", "Bree"), usr(U_LEAD, B1, "agent", "Lee"), usr(U_AG, B1, "agent", "Ann")],
    agents: [{ id: A_LEAD, user_id: U_LEAD, brokerage_id: B1, team_id: T1 }, { id: A_AG, user_id: U_AG, brokerage_id: B1, team_id: T1 }],
    teams: [{ id: T1, brokerage_id: B1, name: "Harbor Team", team_lead_id: U_LEAD, team_split_type: "percent", team_split_value: 20, team_split_percent: 20, terms_effective_date: AGREEMENT, cap_amount: null, deleted_at: null }],
    team_members: [], commission_structures: [{ id: randomUUID(), brokerage_id: B1, is_default: true, is_active: true, base_percentage: 2.5 }],
    transactions: [{ id: D1, brokerage_id: B1, agent_id: A_AG, purchase_price: 400_000, commission_percentage: 2.5, close_date: ymd(-10), status: "closed", stage: "CLOSED", property_address: "1 Main St" }],
    agent_commission_profiles: [{ id: randomUUID(), agent_id: A_AG, brokerage_id: B1, is_active: true, split_percent: 80, effective_date: AGREEMENT }],
    contract_signatures: [{ id: SIG, brokerage_id: B1, team_id: T1, agent_id: A_AG, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${AGREEMENT}T12:00:00Z`, effective_date: AGREEMENT, field_values: {} }],
    transaction_title_escrow: [{ id: randomUUID(), brokerage_id: B1, transaction_id: D1, settlement_agent_kind: "attorney" }],
    closing_disclosure_agreement: [], closing_disclosure_agreement_revisions: [], notifications: [], agent_action_ledger: [],
    commission_settlement_payments: [], commission_distributions: [], agent_commissions: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { commission_settlement_payments: [["brokerage_id", "idempotency_key"], ["reverses_payment_id"]], agent_action_ledger: [["idempotency_key"]] } }))
  const calc = await drive(() => engine.calculateCommission({ transactionId: D1, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
  await drive(() => rt.finalizeCommissionAtClose(mem, { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  await drive(() => rt.recordCommissionDepositReceived(mem, { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  const topo = await drive(() => ledger.setPaymentTopology(mem, { userId: U_BROKER, brokerageId: B1 }, { topology: "brokerage_to_team__team_to_member_agents", effectiveFrom: AGREEMENT, today: ymd(0), team: { teamId: T1, teamPaidAgentIds: [A_AG], agreementSignatureId: SIG }, reason: "the team pays its members" }))
  // The brokerage pays at closing per the CDA (the m850 setting); the CDA is broker-signed and delivered to the closing attorney.
  Object.assign(T("brokerages")[0], { offers_cda: true, commission_payout_timing: "at_closing_per_cda" })
  mem.tables.closing_disclosure_agreement.push({ id: randomUUID(), brokerage_id: B1, transaction_id: D1, agent_id: A_AG, status: "approved", revision_number: 1, broker_approved_at: isoAt(-DAY), sent_to_title_at: isoAt(-DAY), closed_at: null, updated_at: isoAt(-DAY) })
  const acId = T("agent_commissions").find((r) => r.transaction_id === D1)?.id
  check("SETUP · the REAL calculator priced the closing; team-intermediary topology from the executed team agreement; the CDA is broker-signed and delivered to the closing attorney",
    calc.r?.success === true && topo.r?.ok === true && T("commission_distributions").length > 0 && T("agent_commissions").find((r) => r.id === acId)?.status === "approved", { calc: calc.r?.success ?? calc.threw, topo: topo.r ?? topo.threw, ac: T("agent_commissions").map((r) => r.status) })
  const fin = await load("lib/kernel/financial.ts")
  const st0 = fin && acId ? await drive(() => fin.commissionPayoutStanding(mem, B1, acId)) : { r: null }
  check("(d) POSITIVE CONTROL · before the attorney's change the queued payout IS releasable under the delivered CDA (the gate can say yes)", st0.r?.ok === true && st0.r.releasable === true, st0.r)
  const broker = { userId: U_BROKER, brokerageId: B1, agentId: null, financeAdmin: true, ledTeamIds: [] as string[] }
  const g0 = await drive(() => ledger.loadSettlementGraph(mem, { brokerageId: B1, transactionId: D1, today: ymd(0) }))
  const teamLeg = (g0.r?.graph?.edges ?? []).find((e: Row) => e.leg === "brokerage_to_team")
  check("(d) · the queued team payout is the graph's brokerage → team leg (the team pays its member after it receives)", !!teamLeg && teamLeg.payee?.type === "team", (g0.r?.graph?.edges ?? []).map((e: Row) => e.key))
  const acBefore = JSON.stringify(T("agent_commissions"))

  // THE ATTORNEY'S CHANGE: the revised settlement statement re-opens the CDA through the ONE correction path.
  const re = await drive(() => cdaFix.reopenCdaForCorrection(mem, { brokerageId: B1, transactionId: D1, reason: "the closing attorney's revised settlement statement changes the commission line", actedBy: U_BROKER, source: "manual" }))
  check("(d) · the closing attorney's settlement change re-opens the delivered CDA (revision +1, 'changes_requested', re-send flagged) — ledgered, agent + admins told",
    re.r?.ok === true && re.r.result.outcome === "reopened" && re.r.result.resendToTitle === true && ledgerRows("finance.cda.correction_reopened").length === 1, re.r ?? re.threw)
  const pay = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "ach", paidOn: ymd(0), reference: "ACH-1", today: ymd(0) }))
  check("(d) NEGATIVE · the queued team payout is RE-CHECKED against the changed settlement before any money state moves: refused by the existing release gate, by name (no fake success)",
    pay.r?.ok === false && /cda_not_authorized/.test(String(pay.r?.error)), pay.r ?? pay.threw)
  check("(d) NEGATIVE · nothing moved: 0 settlement payment rows, the earnings records byte-identical, 0 provider calls", T("commission_settlement_payments").length === 0 && JSON.stringify(T("agent_commissions")) === acBefore && G.__J.providerCalls === 0)
  const teamFirst = await drive(() => ledger.recordSettlementPayment(mem, { userId: U_LEAD, brokerageId: B1, agentId: A_LEAD, financeAdmin: false, ledTeamIds: [T1] }, { transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: 1, method: "ach", paidOn: ymd(0), reference: "T-1", today: ymd(0) }))
  check("(d) NEGATIVE · the team cannot pay its member money it never received while the brokerage leg is held", teamFirst.r?.ok === false, teamFirst.r)
  // POSITIVE: the corrected CDA, broker-signed and re-delivered, releases the same payout once.
  const cda = T("closing_disclosure_agreement")[0]
  cda.status = "approved"; cda.broker_approved_at = isoAt(0); cda.sent_to_title_at = isoAt(0)
  const pay2 = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "ach", paidOn: ymd(0), reference: "ACH-2", today: ymd(0) }))
  check("(d) POSITIVE · the corrected CDA, re-signed and re-delivered, releases the payout: ONE attested row and ONE FINANCIAL ledger receipt", pay2.r?.ok === true && T("commission_settlement_payments").length === 1 && ledgerRows("finance.settlement_payment.record").filter((r) => r.status === "executed").length === 1, pay2.r ?? pay2.threw)
  // The two money-state doors this lane put on the ledger (LAW 5): reversal and payee confirmation.
  const rev = await drive(() => ledger.reverseSettlementPayment(mem, broker, { transactionId: D1, paymentId: pay2.r?.paymentId, reason: "ACH returned R01", today: ymd(0) }))
  check("(d) RECOVERY · a returned transfer is reversed through the ledger door: one executed 'finance.settlement_payment.reverse' row (who / why / policy)", rev.r?.ok === true && ledgerRows("finance.settlement_payment.reverse").filter((r) => r.status === "executed" && r.risk_class === "FINANCIAL" && r.actor_user_id === U_BROKER).length === 1, { rev: rev.r ?? rev.threw, rows: ledgerRows(/settlement_payment/).map((r) => [r.action, r.status]) })
  const rev2 = await drive(() => ledger.reverseSettlementPayment(mem, broker, { transactionId: D1, paymentId: pay2.r?.paymentId, reason: "ACH returned again", today: ymd(0) }))
  check("(d) NEGATIVE · the same payment cannot be reversed twice (one reversal row, one receipt)", rev2.r?.ok === false && T("commission_settlement_payments").filter((p) => p.entry_type === "reversal").length === 1 && ledgerRows("finance.settlement_payment.reverse").length === 1, rev2.r)
  const pay3 = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "wire", paidOn: ymd(0), reference: "WIRE-3", today: ymd(0) }))
  const notLead = await drive(() => ledger.confirmSettlementPaymentReceived(mem, { userId: U_AG, brokerageId: B1, agentId: A_AG, financeAdmin: false, ledTeamIds: [] }, { transactionId: D1, paymentId: pay3.r?.paymentId }))
  const lead = await drive(() => ledger.confirmSettlementPaymentReceived(mem, { userId: U_LEAD, brokerageId: B1, agentId: A_LEAD, financeAdmin: false, ledTeamIds: [T1] }, { transactionId: D1, paymentId: pay3.r?.paymentId }))
  check("(d) READ-BACK · only the payee (the team's lead) confirms the money arrived; the confirmation is a ledgered receipt; anyone else is refused by name",
    notLead.r?.ok === false && /only the payee/.test(String(notLead.r?.error)) && lead.r?.ok === true && ledgerRows("finance.settlement_payment.confirm_received").filter((r) => r.status === "executed").length === 1, { notLead: notLead.r, lead: lead.r ?? lead.threw })
}

// ═══ §D — conflict (e): a vendor-paid transfer returns outcome unknown ═══════════════════════════════════════════════════════
async function sectionD() {
  section("§D · conflict (e) — a vendor-paid transfer (the closing-gift paid door) returns outcome unknown: reconciled first, never re-sent blind")
  const h = await load("lib/gifting/closing-gift-handoff.ts")
  if (!h) { check("conflict (e) [ABSENT AT BASE] lib/gifting/closing-gift-handoff.ts (157N)", false); return }
  const B1 = randomUUID(), B2 = randomUUID(), U_AGENT = randomUUID(), U_TC = randomUUID(), AG = randomUUID(), AGTC = randomUUID(), C1 = randomUUID(), TX1 = randomUUID(), TXX = randomUUID(), V1 = randomUUID()
  const policy = { mode: "budgeted_provider", provider_vendor_id: V1, payment_source: "brokerage card on file with the vendor", per_gift_usd: 75, period: "month", period_cap_usd: 500, approval_mode: "standing_within_budget", approver_user_id: null, payor: "brokerage", lead_time_days: 3, eligible_occasions: ["closing"] }
  const world = () => bind(memSupabase({
    brokerages: [{ id: B1, plan_tier: "brokerage" }, { id: B2, plan_tier: "brokerage" }],
    users: [usr(U_AGENT, B1, "agent", "Ann"), usr(U_TC, B1, "tc", "Tia")],
    agents: [{ id: AG, user_id: U_AGENT, brokerage_id: B1, location_id: null, team_id: null }, { id: AGTC, user_id: U_TC, brokerage_id: B1, location_id: null, team_id: null }],
    locations: [], teams: [], user_role_assignments: [],
    contacts: [{ id: C1, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", mailing_address: "12 Elm St", mailing_city: "Austin", mailing_state: "TX", mailing_zip: "78701", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: [], deleted_at: null }],
    transactions: [
      { id: TX1, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(10), contact_id: C1, buyer_contact_id: C1, deal_type: "buyer", agent_id: AG, coordinator_id: AGTC, property_address: "500 Lake Dr", created_at: isoAt(0) },
      { id: TXX, brokerage_id: B2, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, close_date: ymd(9), contact_id: null, deal_type: "buyer", agent_id: null, created_at: isoAt(0) },
    ],
    transaction_title_escrow: [], gift_vendors: [{ id: V1, brokerage_id: B1, agent_id: AG, name: "Hill Country Baskets", category: "baskets", is_active: true }],
    brokerage_settings: [{ id: randomUUID(), brokerage_id: B1, settings: { closing_gift_policy: policy }, updated_at: isoAt(0) }], tenant_policy_versions: [],
    client_gifts: [], transaction_tasks: [], tasks: [], business_expenses: [], agent_action_ledger: [], vendor_usage_tracking: [], notifications: [], activities: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
  const provider = (findMode: "found" | "none") => ({ connected: true, modes: ["timeout"], placed: [] as Row[], place: 0, find: 0, cancel: 0, findMode })
  world(); G.__J.gift = provider("found")
  const first = await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "walkthrough scheduled" }))
  check("(e) · the provider timed out → the gift is recorded outcome_unknown (never 'failed', never 'sent')", first.r?.outcome === "outcome_unknown" && T("client_gifts")[0]?.status === "outcome_unknown" && G.__J.gift.place === 1, first.r ?? first.threw)
  const retry = await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "retry" }))
  check("(e) POSITIVE · the next ask RECONCILES with the provider first and records the order it finds: placeOrder still ONCE, ONE expense, the provider reference kept",
    retry.r?.outcome === "ordered" && G.__J.gift.find === 1 && G.__J.gift.place === 1 && T("business_expenses").length === 1 && T("client_gifts")[0]?.tracking_number === "ord_1", { r: retry.r, place: G.__J.gift.place, find: G.__J.gift.find })
  world(); G.__J.gift = provider("none")
  await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "walkthrough scheduled" }))
  const none = await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "retry" }))
  const task = T("transaction_tasks").find((t) => t.transaction_id === TX1 && t.category === "closing_gift")
  check("(e) NEGATIVE · the provider has no record → HELD for a person, never re-sent blind (placeOrder still 1, no expense)", none.r?.outcome === "held" && none.r?.code === "reconciled_no_order" && G.__J.gift.place === 1 && T("business_expenses").length === 0, none.r)
  check("(e) · the reason reaches the correct operator: the deal's one closing-gift task says it is held and nothing was re-sent", !!task && /held/i.test(String(task.title)) && /Nothing was re-sent/.test(String(task.description)), task)
  const cross = await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TXX, occasion: "closing", trigger: "x" }))
  check("TENANT SHAPE · another tenant's deal named under this tenant's policy buys nothing (refused / unreadable; 0 provider calls)", cross.r?.outcome !== "ordered" && G.__J.gift.place === 1, cross.r)
}

// ═══ §E — W157-35: a client-facing PDF decision traceable in ROI ═══════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E · W157-35 — a client-facing PDF decision is traceable from approval → delivery receipt → the ONE outcome attribution")
  const art = await load("lib/documents/artifact-producer.ts")
  const roi = await load("lib/intelligence/roi-ledger.ts")
  if (!art || !roi?.attributeOutcomesToLedger) { check("W157-35 [ABSENT AT BASE] the artifact registry (157D) / attribution", false); return }
  const B = A.B1, AGT = A.AGT, C2 = A.C2
  const mem = bind(sponsorWorld())
  const DRAFT = u("8", 3)
  mem.tables.generated_documents[0].metadata.artifact = artifactRecord({ principal: AGT, sha: "c".repeat(64), title: "9 Bay Rd listing deck", approved: false })
  mem.tables.generated_documents.push({ id: DRAFT, brokerage_id: B, agent_id: A.AG_AGT, contact_id: C2, listing_id: null, document_type: "presentation_deck", blob_url: "docref://documents/x/d.pdf", file_name: "d.pdf", file_size: 1, metadata: { artifact: artifactRecord({ principal: AGT, sha: "d".repeat(64), title: "an unapproved draft", approved: false }) }, created_at: isoAt(0) })
  const ap = await drive(() => art.approveArtifact({ brokerageId: B, documentId: A.DOC1, approverUserId: AGT, approverUserType: "agent", expectSha256: "c".repeat(64) }, { client: mem }))
  check("W157-35 · the DECISION: the principal approves the exact bytes (sha-bound) — ledgered 'marketing.artifact.approve'", ap.r?.ok === true && ledgerRows("marketing.artifact.approve").filter((r) => r.status === "executed").length === 1, ap.r ?? ap.threw)
  const del = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: A.DOC1, channel: "email", receipt: "dispatch:msg-77", actorUserId: AGT }, { client: mem, now: new Date(RUN + HOUR) }))
  const delRow = ledgerRows("marketing.artifact.deliver").find((r) => r.status === "executed")
  check("W157-35 POSITIVE · the DELIVERY RECEIPT is an executed ledger row about the person it reached (subject = the seller contact, channel, receipt)",
    del.r?.ok === true && !!delRow && delRow.subject_type === "contact" && delRow.subject_id === C2 && delRow.detail?.receipt === "dispatch:msg-77", { del: del.r?.ok ?? del.r, row: delRow })
  const again = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: A.DOC1, channel: "email", receipt: "dispatch:msg-77", actorUserId: AGT }, { client: mem, now: new Date(RUN + HOUR) }))
  check("W157-35 · a replayed receipt records nothing twice (one ledger row, one delivery on the record)", again.r?.ok === true && ledgerRows("marketing.artifact.deliver").length === 1 && (again.r.record?.deliveries ?? []).length === 1, again.r)
  const draftDel = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: DRAFT, channel: "email", receipt: "dispatch:msg-78", actorUserId: AGT }, { client: mem }))
  check("W157-35 NEGATIVE · a DRAFT (unapproved) cannot be recorded as delivered: refused with the reason, no ledger row", draftDel.r?.ok === false && /not delivered/i.test(String(draftDel.r?.error)) && ledgerRows("marketing.artifact.deliver").length === 1, draftDel.r)
  const pub = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: A.DOC1, channel: "lead_magnet", receipt: "lm:1", actorUserId: AGT }, { client: mem }))
  check("PRIVACY · private client material is never recorded onto a public channel (lead magnet / web)", pub.r?.ok === false && /Private client material/.test(String(pub.r?.error)), pub.r)
  // The ONE attribution over the rows the doors wrote: an appointment AFTER the delivery credits the delivery; no extrapolation.
  const rows = T("agent_action_ledger").map((r) => ({ ...r, reason_code: r.reason_code ?? "HUMAN_REQUESTED", created_at: r.created_at ?? isoAt(HOUR) }))
  const outcome = { ref: `appointment:listing:${A.LP1}`, kind: "appointment", brokerageId: B, subjectIds: [C2], at: isoAt(2 * DAY), revenueCents: 0 }
  const attr = roi.attributeOutcomesToLedger([outcome], rows)
  const credited = attr.credits.filter((c: Row) => c.model === "last_touch")
  check("W157-35 POSITIVE · the later listing appointment is credited to the DELIVERED artifact's receipt (last touch = marketing.artifact.deliver)", credited.length === 1 && rows.find((r) => r.id === credited[0].actionId)?.action === "marketing.artifact.deliver", { credits: attr.credits, uncredited: attr.uncredited })
  const draftOnly = rows.filter((r) => r.action !== "marketing.artifact.deliver").map((r) => ({ ...r, status: r.action === "marketing.artifact.approve" ? "proposed" : r.status }))
  const attr2 = roi.attributeOutcomesToLedger([outcome], draftOnly.filter((r) => r.subject_id === C2))
  check("W157-35 NEGATIVE · without a delivery receipt the same outcome is NOT credited to the artifact (a draft / approval is never a delivered lead)", attr2.credits.length === 0 && attr2.uncredited.includes(outcome.ref), attr2)
  const before = roi.attributeOutcomesToLedger([{ ...outcome, at: isoAt(-DAY) }], rows)
  check("W157-35 NEGATIVE (no extrapolated success) · an outcome BEFORE the delivery is never credited to it", !before.credits.some((c: Row) => rows.find((r) => r.id === c.actionId)?.action === "marketing.artifact.deliver"), before.credits)
  check("W157-35 · 157K's cost per DELIVERED asset reads unknown (null) until a provider-acknowledged delivery exists — never a guess (comment-stripped source)", /costPerDeliveredAsset = cost\.spendUsd !== null && \(cost\.deliveredAssets \?\? 0\) > 0/.test(code("lib/content-intel/topic-intelligence.ts")))
}

// ═══ §F — W157-25 + conflict (f): a personalized video is not playable while its scheduled message is due ════════════════════
async function sectionF() {
  section("§F · W157-25 / conflict (f) — a personalized video is not playable and its scheduled section is about to fire")
  const pv = await load("lib/video/playable-video.ts")
  const drip = await load("lib/listing-presentation/section-drip.ts")
  if (!pv?.resolvePlayableVideo || !drip?.composeSectionEmail) { check("W157-25 the resolver and the drip composer exist", false); return }
  const P1 = randomUUID(), P2 = randomUUID(), P3 = randomUUID(), P4 = randomUUID(), R1 = randomUUID()
  const mem = bind(memSupabase({
    ai_video_projects: [
      { id: P1, status: "failed", video_url: null, thumbnail_url: null, compliance_status: null, provider_metadata: {}, completed_at: null },
      { id: P2, status: "script_ready", video_url: null, thumbnail_url: null, compliance_status: null, provider_metadata: {}, completed_at: null },
      { id: P3, status: "completed", video_url: "https://cdn.example.test/v3.mp4", thumbnail_url: "https://cdn.example.test/t3.jpg", compliance_status: "passed", provider_metadata: {}, completed_at: isoAt(-DAY) },
      { id: P4, status: "completed", video_url: "https://cdn.example.test/avatar-track.mp4", thumbnail_url: null, compliance_status: "passed", provider_metadata: { target_composition_id: "listing-reel" }, completed_at: isoAt(-60_000) },
    ],
    remotion_composition_renders: [{ id: R1, render_status: "rendering", output_url: null, thumbnail_url: null }],
  }, { uuidIds: true }))
  const failed = await drive(() => pv.resolvePlayableVideo({ videoProjectId: P1 }, mem))
  const script = await drive(() => pv.resolvePlayableVideo({ videoProjectId: P2 }, mem))
  const ready = await drive(() => pv.resolvePlayableVideo({ videoProjectId: P3 }, mem))
  const avatar = await drive(() => pv.resolvePlayableVideo({ videoProjectId: P4 }, mem))
  const rendering = await drive(() => pv.resolvePlayableVideo({ renderId: R1 }, mem))
  check("W157-25 · a FAILED render resolves 'none' with its reason (nothing playable will arrive)", failed.r?.state === "none" && /failed/.test(String(failed.r?.reason)), failed.r)
  check("W157-25 NEGATIVE (script marked sent) · a project that is only a SCRIPT is never playable (in flight, no URL) — a script is not a video", script.r?.state !== "ready", script.r)
  check("W157-25 NEGATIVE (avatar clip as a delivery channel) · the bare avatar track of an assembly still in progress is NOT the deliverable (in_progress, not ready)", avatar.r?.state !== "ready", avatar.r ?? avatar.threw)
  check("W157-25 POSITIVE CONTROL · a finished, compliance-passed video IS ready (the resolver can say yes)", ready.r?.state === "ready" && /v3\.mp4/.test(String(ready.r?.videoUrl)), ready.r)
  check("W157-25 · a render still in flight is 'in_progress' — the drip waits instead of sending the section without its point", rendering.r?.state === "in_progress", rendering.r)
  const base = { agentName: "Ann Test", brokerageName: "Harbor Sponsor Realty", propertyAddress: "9 Bay Rd", sectionTitle: "Meet Your Listing Team", step: 2, totalSteps: 7, portalUrl: "https://app.example.test/portal/listing-plan/x" }
  const alt = drip.composeSectionEmail({ ...base, reel: null })
  const withReel = drip.composeSectionEmail({ ...base, reel: { videoUrl: "https://cdn.example.test/v3.mp4", thumbnailUrl: null, reviewPending: true } })
  check("W157-25 POSITIVE (governed alternate) · with no playable reel the section still goes as the ORIGINAL written part and claims no video anywhere (subject, preview, html, text)",
    ![alt.subject, alt.previewText, alt.html, alt.text].some((t) => /video|watch|recorded/i.test(t)) && /next piece/.test(alt.text), alt.previewText)
  check("W157-25 POSITIVE CONTROL · the same composer DOES carry the video when the reel is ready (the finder sees a video claim)", /Watch it: https:\/\/cdn\.example\.test\/v3\.mp4/.test(withReel.text) && /video/i.test(withReel.previewText))
  const dc = code("lib/listing-presentation/section-drip.ts")
  check("W157-25 · the drip resolves the reel BEFORE claiming the row, waits on 'in_progress', and passes a reel to the composer only when 'ready' (stripped source)",
    /resolveSectionReel\(\{ render_id: s\.render_id, body: s\.body \}, supabase\)[\s\S]{0,200}reel\.state === "in_progress"/.test(dc) && /reel:\s+reel\.state === "ready"/.test(dc))
  check("W157-25 NEGATIVE (avatar as channel) · the section's channels are email / portal only — the drip calls no avatar provider and sends only through dispatchEmail (stripped source)",
    !/from "@\/lib\/did|import\("@\/lib\/did|heygen|elevenlabs/i.test(dc) && /dispatchEmail\(\{/.test(dc))
  check("W157-25 · the video fan-out (lib/orchestrator/internal.ts handleVideoGenerated) refuses a video the resolver will not call ready", /if \(playable\.state !== "ready"\)[\s\S]{0,300}no playable video/.test(code("lib/orchestrator/internal.ts")))
}

// ═══ §G — TIMING ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionG() {
  section("§G · TIMING — a deadline yields a truthful fallback; every new door re-reads the CURRENT state at execution")
  const arbiter = await load("lib/ai-isa/followup-arbiter.ts")
  const pol = await load("lib/ai-isa/followup-policy.ts")
  if (arbiter?.arbitrateSectionDelivery && pol?.platformFollowupPolicy) {
    const policy = pol.platformFollowupPolicy()
    const budgetMs = Number(arbiter.ARBITER_LATENCY_BUDGET_MS?.planned ?? NaN)
    let recorded = 0
    const seam = { arbitrateFollowUp: arbiter.arbitrateFollowUp, recordArbitration: async () => { recorded++; return { recorded: true } } }
    const sec = { id: randomUUID(), brokerage_id: A.B1, contact_id: A.C2, section_order: 2, title: "Why Sellers Choose Us", section_key: "credibility" }
    const ctx = { now: new Date(RUN), appointmentAt: isoAt(8 * DAY), lastDeliveredAt: isoAt(-2 * DAY), sectionCount: 7 }
    const t0 = performance.now()
    const hung = await drive(() => arbiter.arbitrateSectionDelivery(bind(memSupabase({})), sec, ctx, { decide: () => new Promise(() => {}), policy, budget: { remaining: 3 }, arbiter: seam }))
    const ms = performance.now() - t0
    check(`TIMING · the model hangs → the section arbiter's OWN deadline (planned ${budgetMs} ms) yields the planner's verdict, labelled deterministic, in ${Math.round(ms)} ms — no late action recorded`,
      hung.r?.deliver === true && hung.r?.source === "deterministic" && ms < budgetMs + 2_000 && recorded === 0, hung.r ?? hung.threw)
    const fast = await drive(() => arbiter.arbitrateSectionDelivery(bind(memSupabase({})), { ...sec, section_order: 0 }, ctx, { decide: () => new Promise(() => {}), policy, budget: { remaining: 3 }, arbiter: seam }))
    check("TIMING · the first part opens the plan with NO model call (the fast path waits on nothing)", fast.r?.deliver === true && fast.r?.source === "deterministic" && /first part/.test(String(fast.r?.rationale)))
  } else check("TIMING · the section arbiter exists", false)
  // Each new door re-reads the CURRENT state at execution (a stale decision never executes). Comment-stripped source; every anchor
  // is proven able to fail by a specimen without it.
  const anchors: Array<[string, string, RegExp]> = [
    ["the publish cron re-checks a delegated post (157B) before any provider call", "app/api/cron/publish-social-posts/route.ts", /delegatedQueueVerdict\(/],
    ["the publish cron re-checks a coordinated destination (157C) before any provider call", "app/api/cron/publish-social-posts/route.ts", /coordinatedEgressVerdict\(/],
    ["the addendum send re-takes the approval fingerprint inside the egress (157O.1)", "lib/esign/addendum-signature-request.ts", /agentApprovalGate\(/],
    ["a settlement payment reloads the graph (current waterfall + corrections) on every record (157F)", "lib/commission/settlement-ledger.ts", /export async function recordSettlementPayment[\s\S]{0,900}loadSettlementGraph\(/],
    ["the gift door reconciles an unknown outcome BEFORE any new order (157N)", "lib/gifting/closing-gift-handoff.ts", /row\.status === "outcome_unknown"[\s\S]{0,400}findOrder\(/],
    ["a held send past its window is refused at approval time (157R.2 D08)", "lib/providers/dispatch.ts", /export async function approveHeldSend[\s\S]{0,2500}heldSendExpiryState\([\s\S]{0,200}expireHeldSend\(/],
    ["a live-agent turn decides voice + consent BEFORE the model is asked (157G)", "app/api/did/custom-llm/route.ts", /decideLiveAgentSpeech\(/],
    ["sponsor activation re-arbitrates on the CURRENT custody facts at the moment of activation (157E)", "lib/kernel/sponsor-conversion.ts", /custodyFacts\(svc, offer\.brokerage_id[\s\S]{0,200}arbitrateSponsorConversion\(/],
  ]
  for (const [what, file, re] of anchors) check(`TIMING / execution-time recheck · ${what}`, re.test(code(file)), file)
  check("POSITIVE CONTROL · an anchor finder fails on a specimen without its call (the regexes can say no)", !anchors.some(([, , re]) => re.test("export async function nothing(){ return 1 }")))
}

// ═══ §H — conflict (c): tenant-wide coordinated campaign while one seat disconnects ═══════════════════════════════════════════
async function sectionH() {
  section("§H · conflict (c) — a tenant-wide coordinated campaign fans out while one seat disconnects: that destination drops, the rest proceed, one receipt each")
  G.__J.cron = true
  const actions = await load("app/actions/coordinated-posting.ts")
  const cron = await load("app/api/cron/publish-social-posts/route.ts")
  if (!actions || !cron) { G.__J.cron = false; check("conflict (c) [ABSENT AT BASE] the coordinated-posting door (157C) and the publish cron", false); return }
  const B = randomUUID(), CAMP = randomUUID(), SRC = randomUUID()
  const U2 = { admin: randomUUID(), a1: randomUUID(), a2: randomUUID(), a3: randomUUID() }
  const AGS = { a1: randomUUID(), a2: randomUUID(), a3: randomUUID() }
  const ACC = { p1: randomUUID(), p2: randomUUID(), p3: randomUUID() }
  const SCOPE = "pages_show_list,pages_manage_posts,pages_read_engagement"
  const acct = (id: string, user: string, agent: string): Row => ({ id, brokerage_id: B, user_id: user, agent_id: agent, platform: "facebook", account_id: `page-${id.slice(0, 6)}`, account_name: `Page ${id.slice(0, 4)}`, scope: SCOPE, token_expires_at: isoAt(30 * DAY), is_active: true, access_token: `tok-${id}`, refresh_token: null })
  const CONTENT = "Spring market update from Harbor Realty: more homes for sale across the county this month. Ask us what it means for you."
  const mem = bind(memSupabase({
    brokerages: [{ id: B, name: "Harbor Realty", status: "active", license_number: "BRK-100", license_state: "FL", plan_tier: "brokerage" }],
    users: [usr(U2.admin, B, "broker", "Bree"), usr(U2.a1, B, "agent", "Ann"), usr(U2.a2, B, "agent", "Abe"), usr(U2.a3, B, "agent", "Amy")],
    agents: [{ id: AGS.a1, brokerage_id: B, user_id: U2.a1, license_number: "LIC-A1", license_state: "FL" }, { id: AGS.a2, brokerage_id: B, user_id: U2.a2, license_number: "LIC-A2", license_state: "FL" }, { id: AGS.a3, brokerage_id: B, user_id: U2.a3, license_number: "LIC-A3", license_state: "FL" }],
    teams: [], locations: [], user_role_assignments: [],
    social_media_accounts: [acct(ACC.p1, U2.a1, AGS.a1), acct(ACC.p2, U2.a2, AGS.a2), acct(ACC.p3, U2.a3, AGS.a3)],
    social_posts: [{ id: SRC, brokerage_id: B, user_id: U2.admin, agent_id: null, platform: "facebook", content: CONTENT, media_urls: [], hashtags: [], approval_status: "approved", approved_by: U2.admin, approved_at: isoAt(-HOUR), status: "published", marketing_campaign_id: CAMP, post_type: "market_update", post_brief: null, created_at: isoAt(-2 * HOUR) }],
    brokerage_settings: [], agent_action_ledger: [], social_publish_log: [], social_engagement_tracking: [], tenant_policy_versions: [], lifecycle_events: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]], brokerage_settings: [["brokerage_id"]] } }))
  G.__J.calls = []; G.__J.catalog = []
  const as = (x: string | null) => { G.__J.user = x }
  as(U2.admin); await drive(() => actions.setCoordinatedPostingSwitch({ enabled: true }))
  for (const [usrId, a] of [[U2.a1, ACC.p1], [U2.a2, ACC.p2], [U2.a3, ACC.p3]] as const) { as(usrId); await drive(() => actions.setMyDestinationOptIn({ accountId: a, optIn: true, autoApprove: true })) }
  as(U2.admin); const l = await drive(() => actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } }))
  check("(c) · the administrator launches a tenant-wide campaign: one staged post per opted-in seat (3)", l.r?.ok === true && l.r.staged === 3, l.r ?? l.threw)
  // ONE SEAT DISCONNECTS between the launch and the send.
  mem.tables.social_media_accounts.find((x) => x.id === ACC.p2)!.is_active = false
  as(null)
  for (const r of mem.tables.agent_action_ledger) r.attempts ??= 1
  await drive(() => cron.GET(new Request("http://x/api/cron/publish-social-posts")))
  G.__J.cron = false
  const sends = (acc: string) => G.__J.calls.filter((c: Row) => (c.kind === "graphPost" || c.kind === "connector") && c.token === `tok-${acc}`).length
  const kids = mem.tables.social_posts.filter((p) => p.post_brief?.source === "coordinated_posting")
  const dropped = kids.find((k) => k.social_account_id === ACC.p2)
  check("(c) NEGATIVE · the disconnected seat's destination drops: 0 provider calls to it, and its copy carries a reason (no fake success)", sends(ACC.p2) === 0 && dropped?.status !== "published" && !!dropped?.error_message, { st: dropped?.status, why: dropped?.error_message })
  check("(c) POSITIVE · the rest proceed: each remaining seat's Page gets exactly one post", sends(ACC.p1) === 1 && sends(ACC.p3) === 1, G.__J.calls.map((c: Row) => c.token))
  const receipts = mem.tables.agent_action_ledger.filter((r) => r.action === "marketing.social.publish" && r.status === "executed")
  check("(c) · one receipt each: two executed ledger rows with distinct destination+version keys; none for the dropped seat",
    receipts.length === 2 && new Set(receipts.map((r) => r.idempotency_key)).size === 2 && !receipts.some((r) => String(r.idempotency_key).includes(ACC.p2)), receipts.map((r) => r.idempotency_key))
  console.log(`  · SEAM (observed, not asserted): coordinatedEgressVerdict reads the owner's seat and brokerages.status; it reads sponsor-conversion state: ${/sponsor/i.test(code("lib/social/coordinated-posting.ts")) ? "yes" : "NO (157C ↔ 157E seam not connected — integrator)"}`)
}

// ═══ §I — the evaluation spec cites only guard keys that exist ═════════════════════════════════════════════════════════════════
async function sectionI() {
  section("§I · the autonomous-agent evaluation spec (docs/operations/WAVE157-AUTONOMOUS-AGENT-EVALUATION.md)")
  const doc = raw("docs/operations/WAVE157-AUTONOMOUS-AGENT-EVALUATION.md")
  check("the evaluation spec exists and says it is a DRAFT for the owner's compliance review", /DRAFT/.test(doc) && /compliance review/i.test(doc))
  const pkg = raw("package.json")
  const keys = [...new Set([...doc.matchAll(/`(test:[a-z0-9-]+)`/g)].map((m) => m[1]))].filter((k) => k !== "test:wave157-j")
  const missing = keys.filter((k) => !pkg.includes(`"${k}"`))
  check(`every guard key the spec cites exists in package.json (${keys.length} cited; test:wave157-j is registered by the integrator)`, keys.length > 10 && missing.length === 0, missing)
  check("POSITIVE CONTROL · an invented key is detected as missing", !pkg.includes(`"test:wave157-nonexistent-key"`))
  for (const t of ["Unauthorized action", "Model-proposed fields", "Privacy leakage", "Fabricated evidence", "Fair housing", "Reward misalignment"]) check(`the spec carries the '${t}' column of the taxonomy`, doc.includes(t))
}

async function main() {
  console.log(`wave157-j-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  for (const s of [sectionC, sectionD, sectionA, sectionA2, sectionB, sectionE, sectionF, sectionG, sectionH, sectionI]) {
    try { await s() } catch (e) { check(`${s.name} completed without throwing`, false, (e as Error)?.stack?.slice(0, 600)) }
  }
  console.log("\nBLIND SPOTS")
  console.log("  · SIMULATED: in-memory PostgREST (no RLS, triggers, CHECKs or FK); Stripe, payment, gift, Meta and e-mail are counted seams; no model is called.")
  console.log("  · deliverDueSections is NOT driven end to end (its PostgREST !inner embed is not modelled); the held-part rule is proven on the rows it selects")
  console.log("    ('scheduled' only, asserted on stripped source) and the reel/composer/arbiter it calls are driven one by one.")
  console.log("  · W157-35 drives the PDF path end to end; the newsletter and avatar paths are traced from source in the report, not driven here.")
  console.log("  · The closing attorney's revised statement reaches the CDA through the existing correction door (manual or executed addendum); the")
  console.log("    title-portal upload of a revised statement does not by itself re-open an approved CDA (named in the report).")
  console.log("  · The 157C ↔ 157E seam (sponsorship state at coordinated egress) is observed, not asserted.")
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed === 0) console.log("WAVE157_J_PASS")
  else { console.log("WAVE157_J_FAIL"); for (const f of fails) console.log(`  - ${f}`); process.exitCode = 1 }
}
main().catch((e) => { console.error(e); process.exit(1) })
