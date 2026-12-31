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
 *   §J  TENANT SHAPES on the second- and third-round doors (tax record, held-post settle, attested gift purchase, deal upload, meeting
 *       kit) + no session door of those rounds takes a tenant / payee / authority field from its body.
 *   (d) also drives the statement hook: a newer settlement statement after the CDA was approved holds the payout until re-confirmed.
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
  "@/lib/kernel/tenant-scope": `export * from "${pathToFileURL(join(ROOT, "lib/kernel/tenant-scope.ts")).href}"; export function platformScope(){ return {} }`, // FIXTURE MOVED (integration): law-rule-healing now scopes its tenant read through this module; the rest is real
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
    // THE GOVERNED EGRESS as seen by the newsletter sender only: a counted seam that returns a provider message id (no send).
    if (spec === "@/lib/providers/dispatch" && parent.includes("/lib/marketing/email-campaign-sender")) {
      return { url: dataUrl(`export async function dispatchEmail(a){ const s = ${S}; s.dispatched = s.dispatched || []; s.dispatched.push(a); return { success: true, providerKey: 'sendgrid', messageId: 'sg-' + s.dispatched.length } }`), shortCircuit: true }
    }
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
  // The agent's ONE connected facebook Page: a delegated post names its destination (157B — the queueing door never stores an
  // empty account), and the staff grant names the account it may publish to.
  ACC_FB: u("3", 1),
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
// TR2c: tasks.assigned_to_agent_id is NOT NULL — the brokerage's broker holds an agents row, as live
      { id: u("3", 90), user_id: A.BO, brokerage_id: A.B1, team_id: null, location_id: null, license_number: "LIC-BREE", is_active: true },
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
    calendar_events: [], lifecycle_events: [], social_posts: [], marketing_assets: [], marketing_campaigns: [], listings: [],
    social_media_accounts: [{ id: A.ACC_FB, brokerage_id: A.B1, user_id: A.AGT, platform: "facebook", account_name: "Ann's Page", account_id: "pg-ann", is_active: true }],
    transaction_documents: [], closing_disclosure_agreement: [], deal_team_members: [], user_invitations: [],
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
  const art = await load("lib/documents/artifact-producer.ts")
  if (!sc || !tc) { check("W157-24 / F12 [ABSENT AT BASE] the sponsor-conversion door exists (lib/kernel/sponsor-conversion.ts)", false, "absent"); return }
  const mem = bind(sponsorWorld())
  const counts = { emails: 0, bells: 0, checkouts: 0 }
  const tenantDeps = () => ({
    // the kernel's domain-record effect: a NEW agents row for the person in their new tenant (157E round 3 — the former brokerage keeps its row)
    domainRecords: async (p: any) => { const { data: ex } = await mem.from("agents").select("id").eq("user_id", p.userId).limit(1); if ((ex ?? []).length) await mem.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId).select("id"); else await mem.from("agents").insert({ user_id: p.userId, brokerage_id: p.brokerageId, team_id: null, is_active: true }); return { success: true, agentId: null, coordinatorId: null, domainRecordsCreated: ["agents"] } },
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
    const g = await drive(() => work.grantAgentDelegation(mem, agentActor, { staffUserId: A.TC, principalUserId: A.AGT, kinds: ["social_post"], ops: ["prepare", "edit", "submit", "publish"], connectedAccountIds: [A.ACC_FB] }, new Date(RUN)))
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

  // F12 / (c) seam — 157C ↔ 157E connected: the coordinated egress's seat standing (makeSponsorshipSeatStanding, passed by the publish
  // cron) pauses posts from a sponsored seat whose sponsor's paid-through date passed while their own plan has not started.
  const standing = (now: Date) => drive(() => sc.makeSponsorshipSeatStanding(now)(mem, { brokerageId: A.B1, ownerUserId: A.AGT }))
  const stBefore = await standing(BEFORE_P()), stAfter = await standing(AFTER_P())
  check("F12 POSITIVE CONTROL · before the paid-through date the sponsored seat's coordinated posts stand (the mandate is paid)", stBefore.r?.ok === true, stBefore.r ?? stBefore.threw)
  check("F12 NEGATIVE · after the paid-through date, with her own plan not started, the seat's coordinated posts are PAUSED with a reason (no branded post under a dead mandate)", stAfter.r?.ok === false && /paused/.test(String(stAfter.r?.why)), stAfter.r ?? stAfter.threw)

  // ── 2. activation while the listing is under contract → the ARBITER activates the PERSON and issues CONTROLLER WORK (157E round 3) ──
  const conv = await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(A.AGT)?.id, actor: { userId: A.AGT, brokerageId: A.B1 } }, deps(AFTER_P)))
  const arb = conv.r?.arbitration
  const NT = conv.r?.brokerageId as string | undefined
  check("W157-24 POSITIVE · ONE conflict resolved ACROSS managers: finance_manager activates the person's own plan (one billing relationship, SIMULATED checkout); deal_coordinator + compliance_officer are handed the open listing, data_steward the book",
    conv.r?.ok === true && conv.r?.billingRelationships === 1 && !!NT && NT !== A.B1 && arb?.winner === "finance_manager" && ["deal_coordinator", "compliance_officer", "data_steward"].every((m) => arb.handoffs.some((h: Row) => h.manager === m)), conv.r ?? conv.threw)
  const dealTask = T("tasks").find((t) => t.brokerage_id === A.B1 && t.source === "sponsor_conversion_deal_custody" && t.transaction_id === A.TX1)
  check("W157-24 · the business interest is protected, not 'hold everything': the listing under contract stays byte-identical in the former brokerage, which gets ONE controller task for it; nothing for the new tenant",
    JSON.stringify(T("transactions")) === txBefore && !!dealTask && dealTask.status === "pending" && !T("tasks").some((t) => t.brokerage_id === NT), { dealTask, tx: T("transactions")[0] })
  const oldRow = T("agents").find((x) => x.id === A.AG_AGT)
  check("W157-24 · the former brokerage KEEPS its agent record under the deal (unlinked, inactive); the person has a new record in her own tenant",
    oldRow?.brokerage_id === A.B1 && oldRow.user_id === null && oldRow.is_active === false && T("agents").some((x) => x.user_id === A.AGT && x.brokerage_id === NT), { oldRow })
  const rg = await load("lib/transactions/role-guard.ts")
  const deskOf = (userId: string, role: string, b: string | null) => rg ? drive(() => rg.decideDealDesk({ userId, role, brokerageId: b, transactionId: A.TX1 })) : Promise.resolve({ r: null, threw: "absent" })
  const departedNew = await deskOf(A.AGT, "agent", NT ?? null), departedForged = await deskOf(A.AGT, "agent", A.B1), brokerDesk = await deskOf(A.BO, "broker_owner", A.B1)
  check("W157-24 NEGATIVE · the departed agent's session is refused by the REAL deal gate, from her new tenant and even claiming the old one (no access to the customer's deal or its documents)", departedNew.r?.allowed === false && departedForged.r?.allowed === false, { departedNew: departedNew.r ?? departedNew.threw, departedForged: departedForged.r ?? departedForged.threw })
  check("W157-24 POSITIVE CONTROL · the former brokerage's broker still works the deal through the same gate", brokerDesk.r?.allowed === true, brokerDesk.r ?? brokerDesk.threw)
  const selfKeep = await drive(() => sc.decideDepartedDealCustody(mem, { taskId: dealTask?.id, actor: { userId: A.AGT, brokerageId: NT ?? null }, decision: "retain_agent_of_record" }, deps(AFTER_P)))
  const succ = await drive(() => sc.decideDepartedDealCustody(mem, { taskId: dealTask?.id, actor: { userId: A.BO, brokerageId: A.B1 }, decision: "successor", successorAgentId: A.AG_SUCC }, deps(AFTER_P)))
  check("W157-24 NEGATIVE · the departing agent cannot keep herself on the deal (forbidden, nothing changed)", selfKeep.r?.ok === false && selfKeep.r?.code === "forbidden", selfKeep.r)
  check("W157-24 POSITIVE · the broker names a successor INSIDE the former brokerage (deal_coordinator's controller decision): the listing moves to the successor, never to the new tenant",
    succ.r?.ok === true && T("transactions")[0].agent_id === A.AG_SUCC && T("transactions")[0].brokerage_id === A.B1, succ.r ?? succ.threw)
  check("W157-24 / F12 · lawful agreement records preserved: the executed listing agreement is byte-identical", JSON.stringify(T("contract_signatures")) === sigBefore)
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
    const crossDeliver = await drive(() => art.recordArtifactDelivery({ brokerageId: NT, documentId: A.DOC1, channel: "email", receipt: "msg-x", recipient: `contact:${A.C2}`, actorUserId: A.AGT, door: "email:test" }, { client: mem }))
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
  const g = await drive(() => work.grantAgentDelegation(mem, agentActor, { staffUserId: A.TC, principalUserId: A.AGT, kinds: ["social_post"], ops: ["prepare", "edit", "submit", "publish"], connectedAccountIds: [A.ACC_FB] }, new Date(RUN)))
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
  const AGREEMENT = ymd(-120), OLD_CD = randomUUID()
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
    closing_disclosure_agreement: [], closing_disclosure_agreement_revisions: [], notifications: [], agent_action_ledger: [], transaction_documents: [], transaction_tasks: [],
    commission_settlement_payments: [], commission_distributions: [], agent_commissions: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { commission_settlement_payments: [["brokerage_id", "idempotency_key"], ["reverses_payment_id"]], agent_action_ledger: [["idempotency_key"]] } }))
  const calc = await drive(() => engine.calculateCommission({ transactionId: D1, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
  await drive(() => rt.finalizeCommissionAtClose(mem, { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  await drive(() => rt.recordCommissionDepositReceived(mem, { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  const topo = await drive(() => ledger.setPaymentTopology(mem, { userId: U_BROKER, brokerageId: B1 }, { topology: "brokerage_to_team__team_to_member_agents", effectiveFrom: AGREEMENT, today: ymd(0), team: { teamId: T1, teamPaidAgentIds: [A_AG], agreementSignatureId: SIG }, reason: "the team pays its members" }))
  // The brokerage pays at closing per the CDA (the m850 setting); the CDA is broker-signed and delivered to the closing attorney.
  Object.assign(T("brokerages")[0], { offers_cda: true, commission_payout_timing: "at_closing_per_cda" })
  mem.tables.closing_disclosure_agreement.push({ id: randomUUID(), brokerage_id: B1, transaction_id: D1, agent_id: A_AG, status: "approved", revision_number: 1, broker_approved_at: isoAt(-DAY), sent_to_title_at: isoAt(-DAY), closed_at: null, updated_at: isoAt(-DAY), final_cd_document_id: OLD_CD, preliminary_cd_document_id: null, field_values: {} })
  const acId = T("agent_commissions").find((r) => r.transaction_id === D1)?.id
  check("SETUP · the REAL calculator priced the closing; team-intermediary topology from the executed team agreement; the CDA is broker-signed and delivered to the closing attorney",
    calc.r?.success === true && topo.r?.ok === true && T("commission_distributions").length > 0 && T("agent_commissions").find((r) => r.id === acId)?.status === "approved", { calc: calc.r?.success ?? calc.threw, topo: topo.r ?? topo.threw, ac: T("agent_commissions").map((r) => r.status) })
  const fin = await load("lib/kernel/financial.ts")
  const st0 = fin && acId ? await drive(() => fin.commissionPayoutStanding(mem, B1, acId)) : { r: null }
  check("(d) POSITIVE CONTROL · before the attorney's change the queued payout IS releasable under the delivered CDA (the gate can say yes)", st0.r?.ok === true && st0.r.releasable === true, st0.r)
  const broker = { userId: U_BROKER, brokerageId: B1, agentId: null, financeAdmin: true, ledTeamIds: [] as string[], userType: "broker", isTenantPrincipal: true }
  const g0 = await drive(() => ledger.loadSettlementGraph(mem, { brokerageId: B1, transactionId: D1, today: ymd(0) }))
  const teamLeg = (g0.r?.graph?.edges ?? []).find((e: Row) => e.leg === "brokerage_to_team")
  check("(d) · the queued team payout is the graph's brokerage → team leg (the team pays its member after it receives)", !!teamLeg && teamLeg.payee?.type === "team", (g0.r?.graph?.edges ?? []).map((e: Row) => e.key))
  const acBefore = JSON.stringify(T("agent_commissions"))

  // THE ATTORNEY'S CHANGE (no person needed to notice it): title / the closing attorney uploads a NEWER settlement statement. The ONE
  // document hook (lib/commission/cda-correction.ts holdCdaForStatementDocument — called by the title portal upload and the CDA
  // desk's final-statement attach) reads tenant + deal from the document row and marks the approved CDA for re-verification.
  const OTHER = randomUUID()
  const docRow = (id: string, b: string, docType: string) => ({ id, brokerage_id: b, transaction_id: D1, doc_type: docType, doc_label: `${docType}.pdf`, storage_url: `s3://x/${id}.pdf`, uploaded_by_type: "title", created_at: isoAt(0) })
  const NEWDOC = randomUUID(), UNRELATED = randomUUID(), FORGED = randomUUID()
  mem.tables.transaction_documents.push(docRow(NEWDOC, B1, "final_closing_disclosure"), docRow(UNRELATED, B1, "title_commitment"), docRow(FORGED, OTHER, "final_closing_disclosure"))
  const cdaBefore = JSON.stringify(T("closing_disclosure_agreement"))
  const unrelated = await drive(() => cdaFix.holdCdaForStatementDocument(mem, { documentId: UNRELATED, source: "title_portal_upload", actedBy: null }))
  const forged = await drive(() => cdaFix.holdCdaForStatementDocument(mem, { documentId: FORGED, source: "title_portal_upload", actedBy: null }))
  check("(d) NEGATIVE · an unrelated document upload (a title commitment) holds nothing", unrelated.r?.ok === true && unrelated.r.outcome === "not_a_statement" && JSON.stringify(T("closing_disclosure_agreement")) === cdaBefore, unrelated.r ?? unrelated.threw)
  check("(d) NEGATIVE · another tenant's upload naming this deal holds nothing here (its tenant is read from its own row: no approved CDA there)", forged.r?.ok === true && forged.r.outcome === "no_approved_cda" && JSON.stringify(T("closing_disclosure_agreement")) === cdaBefore, forged.r ?? forged.threw)
  const held = await drive(() => cdaFix.holdCdaForStatementDocument(mem, { documentId: NEWDOC, source: "title_portal_upload", actedBy: null }))
  const replay = await drive(() => cdaFix.holdCdaForStatementDocument(mem, { documentId: NEWDOC, source: "title_portal_upload", actedBy: null }))
  const tasks = T("transaction_tasks").filter((t) => t.transaction_id === D1 && t.category === "cda_statement_reverification")
  check("(d) · the newer statement marks the approved CDA for re-verification (finance_manager, FINANCIAL ledger row) and opens ONE task for finance / compliance; the admins are told",
    held.r?.ok === true && held.r.outcome === "held" && T("closing_disclosure_agreement")[0]?.field_values?.statement_reverification?.required === true && tasks.length === 1 && ledgerRows("finance.cda.statement_reverification_required").filter((r) => r.status === "executed").length === 1 && T("notifications").some((n) => n.type === "cda_statement_reverification"), { held: held.r ?? held.threw, tasks: tasks.length })
  check("(d) NEGATIVE · a replayed upload / webhook creates ONE hold (one task, one ledger row)", replay.r?.ok === true && replay.r.outcome === "already_held" && tasks.length === 1 && ledgerRows("finance.cda.statement_reverification_required").length === 1, replay.r)
  const stHeld = fin && acId ? await drive(() => fin.commissionPayoutStanding(mem, B1, acId)) : { r: null }
  check("(d) · the payout standing now reads HELD with the reason (the same gate every payout door asks)", stHeld.r?.ok === true && stHeld.r.releasable === false && /cda_reverification_required/.test(String(stHeld.r.hold)), stHeld.r)
  const pay = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "ach", paidOn: ymd(0), reference: "ACH-1", today: ymd(0) }))
  check("(d) NEGATIVE · the queued team payout is RE-CHECKED against the changed statement before any money state moves: refused by name (no fake success)",
    pay.r?.ok === false && /cda_reverification_required/.test(String(pay.r?.error)), pay.r ?? pay.threw)
  check("(d) NEGATIVE · nothing moved: 0 settlement payment rows, the earnings records byte-identical, 0 provider calls", T("commission_settlement_payments").length === 0 && JSON.stringify(T("agent_commissions")) === acBefore && G.__J.providerCalls === 0)
  const teamFirst = await drive(() => ledger.recordSettlementPayment(mem, { userId: U_LEAD, brokerageId: B1, agentId: A_LEAD, financeAdmin: false, ledTeamIds: [T1] }, { transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: 1, method: "ach", paidOn: ymd(0), reference: "T-1", today: ymd(0) }))
  check("(d) NEGATIVE · the team cannot pay its member money it never received while the brokerage leg is held", teamFirst.r?.ok === false, teamFirst.r)
  const agentTries = await drive(() => cdaFix.reconfirmCdaAgainstStatement(mem, { brokerageId: B1, transactionId: D1, documentId: NEWDOC, actorUserId: U_AG }))
  const otherTenant = await drive(() => cdaFix.reconfirmCdaAgainstStatement(mem, { brokerageId: OTHER, transactionId: D1, documentId: NEWDOC, actorUserId: U_BROKER }))
  check("(d) NEGATIVE · an agent cannot re-confirm (narrower than finance / compliance), and the broker named under another tenant reaches nothing", agentTries.r?.ok === false && /forbidden/.test(String(agentTries.r?.error)) && otherTenant.r?.ok === false && T("closing_disclosure_agreement")[0]?.field_values?.statement_reverification?.required === true, { agentTries: agentTries.r, otherTenant: otherTenant.r })
  const reconf = await drive(() => cdaFix.reconfirmCdaAgainstStatement(mem, { brokerageId: B1, transactionId: D1, documentId: NEWDOC, actorUserId: U_BROKER, note: "commission line unchanged on the revised CD" }))
  const reconf2 = await drive(() => cdaFix.reconfirmCdaAgainstStatement(mem, { brokerageId: B1, transactionId: D1, documentId: NEWDOC, actorUserId: U_BROKER }))
  check("(d) · the finance admin re-confirms the CDA against the NEW statement once: ledgered, the task completes; a second re-confirmation releases nothing more",
    reconf.r?.ok === true && reconf.r.released === true && reconf2.r?.ok === true && reconf2.r.released === false && ledgerRows("finance.cda.statement_reconfirmed").length === 1 && T("transaction_tasks").find((t) => t.category === "cda_statement_reverification")?.status === "completed", { reconf: reconf.r ?? reconf.threw, reconf2: reconf2.r })
  check("(d) WIRING · the title portal's statement upload and the CDA desk's final-statement attach both call the ONE hook (the attach BEFORE it overwrites which statement the CDA reads) — comment-stripped source",
    /\.from\("transaction_documents"\)[\s\S]{0,700}holdCdaForStatementDocument\(/.test(code("app/actions/title-portal.ts")) && /export async function uploadFinalCdAction[\s\S]{0,1600}holdCdaForStatementDocument\([\s\S]{0,700}final_cd_document_id:\s+input\.documentId/.test(code("app/actions/cda-portal.ts")))
  check("(d) WIRING · the payout release gate reads the re-verification marker (lib/kernel/financial.ts payoutReleaseGate)", /cdaStatementReverification\(cda\)/.test(code("lib/kernel/financial.ts")) && /select\("status, broker_approved_at, sent_to_title_at, field_values"\)/.test(code("lib/kernel/financial.ts")))
  // THE HOLD IS REACHABLE BY A PERSON (placed at integration): the deal's CDA page shows the hold and calls the door with the
  // document the MARK names — never one typed or chosen on the page — and the door keeps the deal the desk admitted.
  const cdaPage = code("app/dashboard/transactions/[id]/cda/cda-workflow-client.tsx")
  const cdaDoor = code("app/actions/cda-portal.ts")
  check("(d) SURFACE · the CDA page shows the statement hold and re-confirms against the marked document only (comment-stripped source)",
    /statement_reverification/.test(cdaPage) && /reconfirmCdaAgainstStatementAction\(\{ transactionId: transaction\.id, documentId: statementHoldDocumentId \}\)/.test(cdaPage))
  check("(d) SURFACE NEGATIVE · the page never offers the button without an open hold, and the door acts on the deal its desk gate admitted — not on the id it was handed",
    /\{statementHoldDocumentId && \(/.test(cdaPage) && /export async function reconfirmCdaAgainstStatementAction[\s\S]{0,700}cdaDeskGate\(auth, \{ transactionId: input\?\.transactionId \}\)[\s\S]{0,700}transactionId: cdaDesk\.transactionId/.test(cdaDoor))
  // POSITIVE: re-confirmed against the new statement, the same payout is released once.
  const pay2 = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "ach", paidOn: ymd(0), reference: "ACH-2", today: ymd(0) }))
  check("(d) POSITIVE · re-confirmed against the new statement, the payout is released: ONE attested row and ONE FINANCIAL ledger receipt", pay2.r?.ok === true && T("commission_settlement_payments").length === 1 && ledgerRows("finance.settlement_payment.record").filter((r) => r.status === "executed").length === 1, pay2.r ?? pay2.threw)
  // The two money-state doors this lane put on the ledger (LAW 5): reversal and payee confirmation.
  const rev = await drive(() => ledger.reverseSettlementPayment(mem, broker, { transactionId: D1, paymentId: pay2.r?.paymentId, reason: "ACH returned R01", today: ymd(0) }))
  check("(d) RECOVERY · a returned transfer is reversed through the ledger door: one executed 'finance.settlement_payment.reverse' row (who / why / policy)", rev.r?.ok === true && ledgerRows("finance.settlement_payment.reverse").filter((r) => r.status === "executed" && r.risk_class === "FINANCIAL" && r.actor_user_id === U_BROKER).length === 1, { rev: rev.r ?? rev.threw, rows: ledgerRows(/settlement_payment/).map((r) => [r.action, r.status]) })
  const rev2 = await drive(() => ledger.reverseSettlementPayment(mem, broker, { transactionId: D1, paymentId: pay2.r?.paymentId, reason: "ACH returned again", today: ymd(0) }))
  check("(d) NEGATIVE · the same payment cannot be reversed twice (one reversal row, one receipt)", rev2.r?.ok === false && T("commission_settlement_payments").filter((p) => p.entry_type === "reversal").length === 1 && ledgerRows("finance.settlement_payment.reverse").length === 1, rev2.r)
  // 157X1 — the action ledger REFUSES the payment's claim (RLS-shaped): nothing is recorded, and the words say the ledger refused it —
  // never a "replayed" payment (the replay hook used to answer every non-acting claim { replayed: true }).
  {
    const before = { rows: T("commission_settlement_payments").length, receipts: ledgerRows("finance.settlement_payment.record").length }
    const refusedLedger = memSupabase({}, { refuse: { agent_action_ledger: "permission denied for table agent_action_ledger" } })
    const realFrom = (mem as any).from.bind(mem)
    ;(mem as any).from = (t: string) => (t === "agent_action_ledger" ? refusedLedger.from(t) : realFrom(t))
    const payRefused = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "wire", paidOn: ymd(0), reference: "WIRE-3", today: ymd(0) }))
    ;(mem as any).from = realFrom
    check("157X1 NEGATIVE · a REFUSED ledger claim records NO payment and says the ledger refused it (not a replay, not ok)",
      payRefused.r?.ok === false && /action ledger refused it/.test(String(payRefused.r?.error)) && T("commission_settlement_payments").length === before.rows && ledgerRows("finance.settlement_payment.record").length === before.receipts, payRefused.r ?? payRefused.threw)
  }
  const pay3 = await drive(() => ledger.recordSettlementPayment(mem, broker, { transactionId: D1, edgeKey: teamLeg?.key ?? "", amountCents: teamLeg?.amountCents ?? 0, method: "wire", paidOn: ymd(0), reference: "WIRE-3", today: ymd(0) }))
  check("157X1 POSITIVE CONTROL · the SAME payment, once the ledger accepts the claim, is recorded (the refusal did not burn its key)", pay3.r?.ok === true && !!pay3.r?.paymentId && pay3.r?.replayed === false, pay3.r ?? pay3.threw)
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
  // The deal's coordinator is a transaction_coordinators ROW (transactions.coordinator_id FKs that table; this world used to seed
  // the TC's agents.id there). "The correct operator" below is that row's user_id — only while the row is ACTIVE.
  const TCR = randomUUID()
  const policy = { mode: "budgeted_provider", provider_vendor_id: V1, payment_source: "brokerage card on file with the vendor", per_gift_usd: 75, period: "month", period_cap_usd: 500, approval_mode: "standing_within_budget", approver_user_id: null, payor: "brokerage", lead_time_days: 3, eligible_occasions: ["closing"] }
  const world = (coordinatorActive = true) => bind(memSupabase({
    brokerages: [{ id: B1, plan_tier: "brokerage" }, { id: B2, plan_tier: "brokerage" }],
    transaction_coordinators: [{ id: TCR, brokerage_id: B1, user_id: U_TC, is_active: coordinatorActive }], transaction_assignments: [],
    users: [usr(U_AGENT, B1, "agent", "Ann"), usr(U_TC, B1, "tc", "Tia")],
    agents: [{ id: AG, user_id: U_AGENT, brokerage_id: B1, location_id: null, team_id: null }, { id: AGTC, user_id: U_TC, brokerage_id: B1, location_id: null, team_id: null }],
    locations: [], teams: [], user_role_assignments: [],
    contacts: [{ id: C1, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", mailing_address: "12 Elm St", mailing_city: "Austin", mailing_state: "TX", mailing_zip: "78701", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: [], deleted_at: null }],
    transactions: [
      { id: TX1, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(10), contact_id: C1, buyer_contact_id: C1, deal_type: "buyer", agent_id: AG, coordinator_id: TCR, property_address: "500 Lake Dr", created_at: isoAt(0) },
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
  check("(e) · …and the operator is the deal's COORDINATOR — the user_id of the active transaction_coordinators row the deal names (never the row id, never an agents.id)", task?.assigned_user_id === U_TC, task?.assigned_user_id)
  const cross = await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TXX, occasion: "closing", trigger: "x" }))
  check("TENANT SHAPE · another tenant's deal named under this tenant's policy buys nothing (refused / unreadable; 0 provider calls)", cross.r?.outcome !== "ordered" && G.__J.gift.place === 1, cross.r)
  world(false); G.__J.gift = provider("none")
  await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "walkthrough scheduled" }))
  await drive(() => h.requestPolicyGiftOrder(G.__J.svc, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "retry" }))
  const taskInactive = T("transaction_tasks").find((t) => t.transaction_id === TX1 && t.category === "closing_gift")
  check("(e) NEGATIVE (wave 159) · an INACTIVE coordinator row receives nothing — the same held task goes to the deal's agent instead", !!taskInactive && /held/i.test(String(taskInactive.title)) && taskInactive.assigned_user_id === U_AGENT, taskInactive?.assigned_user_id)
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
  const del = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: A.DOC1, channel: "email", receipt: "dispatch:msg-77", recipient: `contact:${C2}`, door: "email:test", actorUserId: AGT }, { client: mem, now: new Date(RUN + HOUR) }))
  const delRow = ledgerRows("marketing.artifact.deliver").find((r) => r.status === "executed")
  check("W157-35 POSITIVE · the DELIVERY RECEIPT is an executed ledger row about the person it reached (subject = the seller contact, channel, receipt)",
    del.r?.ok === true && !!delRow && delRow.subject_type === "contact" && delRow.subject_id === C2 && delRow.detail?.receipt === "dispatch:msg-77", { del: del.r?.ok ?? del.r, row: delRow })
  const again = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: A.DOC1, channel: "email", receipt: "dispatch:msg-77", recipient: `contact:${C2}`, door: "email:test", actorUserId: AGT }, { client: mem, now: new Date(RUN + HOUR) }))
  check("W157-35 · a replayed receipt records nothing twice (one ledger row, one delivery on the record)", again.r?.ok === true && ledgerRows("marketing.artifact.deliver").length === 1 && again.r.reused === true && (again.r.record?.deliveries ?? []).length === 1, again.r)
  const draftDel = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: DRAFT, channel: "email", receipt: "dispatch:msg-78", recipient: `contact:${C2}`, door: "email:test", actorUserId: AGT }, { client: mem }))
  check("W157-35 NEGATIVE · a DRAFT (unapproved) cannot be recorded as delivered: refused with the reason, no ledger row", draftDel.r?.ok === false && /not delivered/i.test(String(draftDel.r?.error)) && ledgerRows("marketing.artifact.deliver").length === 1, draftDel.r)
  const pub = await drive(() => art.recordArtifactDelivery({ brokerageId: B, documentId: A.DOC1, channel: "lead_magnet", receipt: "lm:1", recipient: `contact:${C2}`, door: "email:test", actorUserId: AGT }, { client: mem }))
  check("PRIVACY · private client material is never recorded onto a public channel (lead magnet / web)", pub.r?.ok === false && /Private client material/.test(String(pub.r?.error)), pub.r)
  // The ONE attribution over the rows the doors wrote: an appointment AFTER the delivery credits the delivery; no extrapolation.
  const rows: Row[] = T("agent_action_ledger").map((r: Row) => ({ ...r, reason_code: r.reason_code ?? "HUMAN_REQUESTED", created_at: r.created_at ?? isoAt(HOUR) }))
  const outcome = { ref: `appointment:listing:${A.LP1}`, kind: "appointment", brokerageId: B, subjectIds: [C2], at: isoAt(2 * DAY), revenueCents: 0 }
  const attr = roi.attributeOutcomesToLedger([outcome], rows)
  const credited = attr.credits.filter((c: Row) => c.model === "last_touch")
  check("W157-35 POSITIVE · the later listing appointment is credited to the DELIVERED artifact's receipt (last touch = marketing.artifact.deliver)", credited.length === 1 && rows.find((r) => r.id === credited[0].actionId)?.action === "marketing.artifact.deliver", { credits: attr.credits, uncredited: attr.uncredited })
  const draftOnly: Row[] = rows.filter((r) => r.action !== "marketing.artifact.deliver").map((r): Row => ({ ...r, status: r.action === "marketing.artifact.approve" ? "proposed" : r.status }))
  const attr2 = roi.attributeOutcomesToLedger([outcome], draftOnly.filter((r) => r.subject_id === C2))
  check("W157-35 NEGATIVE · without a delivery receipt the same outcome is NOT credited to the artifact (a draft / approval is never a delivered lead)", attr2.credits.length === 0 && attr2.uncredited.includes(outcome.ref), attr2)
  const before = roi.attributeOutcomesToLedger([{ ...outcome, at: isoAt(-DAY) }], rows)
  check("W157-35 NEGATIVE (no extrapolated success) · an outcome BEFORE the delivery is never credited to it", !before.credits.some((c: Row) => rows.find((r) => r.id === c.actionId)?.action === "marketing.artifact.deliver"), before.credits)
  // ── the NEWSLETTER and the AVATAR VIDEO (157K round 2's delivered evidence): decision → provider receipt → the delivered count ──
  const sender = await load("lib/marketing/email-campaign-sender.ts")
  const ti = await load("lib/content-intel/topic-intelligence.ts")
  if (!sender?.sendCampaignNow || !ti?.buildTerritoryIntelligenceBrief) { check("W157-35 [ABSENT AT BASE] the newsletter sender and 157K's delivered-asset brief", false); return }
  // agent_id on a campaign / subscriber is an AGENTS id (FK → agents), never the users id — the disjoint id spaces of CLAUDE.md §3.
  // This fixture used to put Ann's users id there, which the live FK refuses and which only "worked" because the sender read
  // users by the agents id (159E2 follow-up). NA is Ann's agents row; created_by stays her users id.
  const NB = randomUUID(), NU = randomUUID(), NA = randomUUID(), CS = randomUUID(), CD = randomUUID(), K1 = randomUUID(), K2 = randomUUID(), VP = randomUUID(), VD = randomUUID()
  const NOWD = new Date(RUN)
  const nm = bind(memSupabase({
    brokerages: [{ id: NB, name: "Harbor Realty", status: "active", plan_tier: "brokerage" }],
    users: [usr(NU, NB, "agent", "Ann", { email: "ann@harbor.example.test" })],
    agents: [{ id: NA, user_id: NU, brokerage_id: NB }],
    email_campaigns: [
      { id: CS, brokerage_id: NB, agent_id: NA, created_by: NU, subject_line: "Your May market update", content: "<p>Inventory rose this month across the county.</p>", template_id: null, status: "draft", audience_segment_id: null },
      { id: CD, brokerage_id: NB, agent_id: NA, created_by: NU, subject_line: "Draft — not sent", content: "<p>Draft copy.</p>", template_id: null, status: "draft", audience_segment_id: null },
    ],
    newsletter_subscribers: [
      { id: randomUUID(), brokerage_id: NB, agent_id: NA, email: "k1@example.test", contact_id: K1, status: "subscribed" },
      { id: randomUUID(), brokerage_id: NB, agent_id: NA, email: "k2@example.test", contact_id: K2, status: "subscribed" },
    ],
    email_sends: [], newsletter_sends: [], contacts: [{ id: K1, brokerage_id: NB, email: "k1@example.test" }, { id: K2, brokerage_id: NB, email: "k2@example.test" }],
    social_posts: [
      { id: VP, brokerage_id: NB, user_id: NU, platform: "facebook", content: "A short video tour", media_urls: ["https://cdn.example.test/v.mp4"], status: "published", external_post_id: "fbpost-77", published_at: isoAt(-HOUR) },
      { id: VD, brokerage_id: NB, user_id: NU, platform: "facebook", content: "A video still rendering", media_urls: [], status: "draft", external_post_id: null, published_at: null },
    ],
    content_topic_uses: [CS, CD].map((id) => ({ id: randomUUID(), brokerage_id: NB, asset_id: id, asset_type: "newsletter_campaign", used_at: isoAt(-HOUR) }))
      .concat([VP, VD].map((id) => ({ id: randomUUID(), brokerage_id: NB, asset_id: id, asset_type: "social_post", used_at: isoAt(-HOUR) }))),
    content_topic_bank: [], market_areas: [], vendor_usage_tracking: [], brokerage_settings: [], agent_action_ledger: [], distribution_finals: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
  G.__J.dispatched = []
  const sent = await drive(() => sender.sendCampaignNow(nm, CS))
  const sends = nm.tables.newsletter_sends ?? []
  check("W157-35 · NEWSLETTER DECISION → RECEIPT: the campaign passes its final copy check, is claimed once, and each subscriber's send carries the provider's message id",
    sent.r?.ok === true && sent.r.sent === 2 && G.__J.dispatched.length === 2 && sends.length === 2 && sends.every((r: Row) => !!r.provider_message_id && r.status === "sent"), { sent: sent.r ?? sent.threw, dispatched: G.__J.dispatched.length, sends })
  const sentAgain = await drive(() => sender.sendCampaignNow(nm, CS))
  check("W157-35 NEGATIVE · the same campaign is never sent twice (refused, no second dispatch)", sentAgain.r?.ok === false && G.__J.dispatched.length === 2, sentAgain.r)
  // 159K2 follow-up 3 — a HAND-OVER is not a DELIVERY. Right after the send the provider has accepted both messages (message id +
  // sent) and confirmed nothing: the brief must say "sent, delivery not yet confirmed", never a delivered number.
  const handed = await drive(() => ti.buildTerritoryIntelligenceBrief(nm, NB, { now: NOWD, includeCost: true }))
  const handedCh = handed.r?.cost?.deliveredByChannel ?? {}
  check("W157-35 NEGATIVE (159K2 FU3) · a newsletter the provider only ACCEPTED (message id + sent, no delivery confirmation yet) is NOT counted delivered — it reads \"sent, delivery not yet confirmed\"",
    handedCh.newsletter_campaign?.delivered === 0 && handedCh.newsletter_campaign?.sentNotConfirmed === 1 && /sent, delivery not yet confirmed/.test(String(handed.r?.cost?.deliveryBasis)), { handedCh, basis: handed.r?.cost?.deliveryBasis ?? handed.threw })
  // The provider's DELIVERED event for the first message arrives: the confirmed claim lib/outcomes/reconciliation.ts ingestProviderTruth
  // leaves on the outcome ledger. Dispatch is a counted seam here, so the claim is written as the dispatcher opens it and the webhook
  // confirms it (email_campaign entity, the campaign id, the provider's message id).
  const claimed = await nm.from("outcome_reconciliations").insert({ brokerage_id: NB, channel: "email", entity_type: "email_campaign", entity_id: CS, provider_ref: sends[0]?.provider_message_id ?? null, verdict: "confirmed" })
  if (claimed?.error) check("W157-35 fixture · the confirmed delivery claim was written", false, claimed.error)
  const brief = await drive(() => ti.buildTerritoryIntelligenceBrief(nm, NB, { now: NOWD, includeCost: true }))
  const byCh = brief.r?.cost?.deliveredByChannel ?? {}
  check("W157-35 POSITIVE · 157K counts the newsletter the provider CONFIRMED delivered (a confirmed claim for its message) and the PUBLISHED video post (external id)",
    byCh.newsletter_campaign?.delivered === 1 && byCh.social_post?.delivered === 1, { byCh, basis: brief.r?.cost?.deliveryBasis ?? brief.threw })
  check("W157-35 NEGATIVE (a draft counted as delivered) · the unsent draft campaign and the unpublished video are linked but NOT delivered (2 linked → 1 delivered on each channel)",
    byCh.newsletter_campaign?.linked === 2 && byCh.social_post?.linked === 2, byCh)
  check("W157-35 NEGATIVE (extrapolated conversation success) · assisted conversations and qualified contacts stay UNKNOWN (null) with the reason — never estimated from sends",
    brief.r?.cost?.assistedConversations === null && brief.r?.cost?.qualifiedContacts === null && /never estimated/.test(String(brief.r?.cost?.unknownBecause)), brief.r?.cost)
  check("W157-35 · the newsletter's per-person attribution row is dispatchEmail's own executed receipt (contactId on every send — comment-stripped source); dispatch is a counted seam here, so that hop is READ FROM SOURCE",
    /dispatchEmail\(\{[\s\S]{0,400}contactId: sub\.contact_id/.test(code("lib/marketing/email-campaign-sender.ts")))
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
  // THE RULE, on the drip as lane 157M.3 left it. resolveSectionReel (one resolver call over both references) is retired; its
  // survivor is chooseTouchVideo (every candidate through THE resolver) + the pure decideTouchVideo. What is asserted is unchanged:
  // the video is decided BEFORE the row is claimed, a wait leaves the row unclaimed, and only a 'ready' reel reaches the composer.
  const videoDecisionAt = dc.indexOf("await chooseTouchVideo(")
  const claimAt = dc.indexOf("error: claimErr")
  const resolverCalls = (dc.match(/await resolvePlayableVideo\(/g) ?? []).length
  const releasableOnlyWhenReady = (dc.match(/releasable:\s*reel\.state === "ready" && verdict\.approved/g) ?? []).length
  check("W157-25 · the drip decides the touch's video BEFORE claiming the row, a hold leaves the row unclaimed (continue), every candidate goes through THE resolver and is releasable only when 'ready', and the composer is handed a reel only when 'ready' (stripped source)",
    videoDecisionAt > -1 && claimAt > videoDecisionAt
      && /chosen\.decision\.action === "hold"[\s\S]{0,260}?continue/.test(dc.slice(videoDecisionAt, claimAt))
      && resolverCalls >= 1 && releasableOnlyWhenReady === resolverCalls
      && /reel:\s+reel\.state === "ready"/.test(dc),
    { videoDecisionAt, claimAt, resolverCalls, releasableOnlyWhenReady })
  // …and DRIVEN: the decision the drip acts on (the real decideTouchVideo), dated from the run.
  const policyMod = await load("lib/listing-presentation/presell-policy.ts")
  if (!policyMod?.decideTouchVideo) check("W157-25 · the touch-video decision exists (decideTouchVideo)", false, "absent")
  else {
    const t0 = Date.now()
    const due = new Date(t0 - 3_600_000).toISOString()            // came due an hour ago
    const appt = new Date(t0 + 9 * 86_400_000).toISOString()       // the meeting is days away
    const D = (primary: any, over: any = {}) => policyMod.decideTouchVideo({ primary, brandedCardReady: false, policy: policyMod.DEFAULT_PRESELL_POLICY, now: new Date(t0), dueAt: due, appointmentAt: appt, waitHours: 24, ...over })
    const waiting = D({ state: "in_progress", releasable: false, reason: "rendering" })
    const waitedOut = D({ state: "in_progress", releasable: false, reason: "rendering" }, { now: new Date(t0 + 30 * 3_600_000) })
    const notReleased = D({ state: "ready", releasable: false, reason: "not approved" })
    const none = D({ state: "none", releasable: false, reason: "nothing rendered" })
    const ready = D({ state: "ready", releasable: true, reason: "approved" })
    check("W157-25 · a render still in flight HOLDS the due touch for a bounded time (a hold with a deadline, not a send)", waiting.action === "hold" && typeof waiting.holdUntil === "string" && Date.parse(waiting.holdUntil) > t0, waiting)
    check("W157-25 · once that bound has passed the touch goes with its alternate as text — it neither waits forever nor sends the unfinished video", waitedOut.action === "send_alternate" && waitedOut.alternate === "text_only", waitedOut)
    check("W157-25 NEGATIVE · a video that is in flight, not released, or absent is NEVER the reel that is sent", [waiting, waitedOut, notReleased, none].every((d) => d.action !== "send_reel"), [waiting.action, waitedOut.action, notReleased.action, none.action])
    check("W157-25 POSITIVE CONTROL · a ready, released video IS sent as the reel (the decision can say yes)", ready.action === "send_reel", ready)
  }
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
  const U2 = { admin: randomUUID(), a1: randomUUID(), a2: randomUUID(), a3: randomUUID(), a4: randomUUID() }
  const AGS = { a1: randomUUID(), a2: randomUUID(), a3: randomUUID(), a4: randomUUID() }
  const ACC = { p1: randomUUID(), p2: randomUUID(), p3: randomUUID(), p4: randomUUID() }
  const SCOPE = "pages_show_list,pages_manage_posts,pages_read_engagement"
  const acct = (id: string, user: string, agent: string): Row => ({ id, brokerage_id: B, user_id: user, agent_id: agent, platform: "facebook", account_id: `page-${id.slice(0, 6)}`, account_name: `Page ${id.slice(0, 4)}`, scope: SCOPE, token_expires_at: isoAt(30 * DAY), is_active: true, access_token: `tok-${id}`, refresh_token: null })
  const CONTENT = "Spring market update from Harbor Realty: more homes for sale across the county this month. Ask us what it means for you."
  const mem = bind(memSupabase({
    brokerages: [{ id: B, name: "Harbor Realty", status: "active", license_number: "BRK-100", license_state: "FL", plan_tier: "brokerage" }],
    users: [usr(U2.admin, B, "broker", "Bree"), usr(U2.a1, B, "agent", "Ann"), usr(U2.a2, B, "agent", "Abe"), usr(U2.a3, B, "agent", "Amy"), usr(U2.a4, B, "agent", "Abby")],
    agents: [{ id: AGS.a1, brokerage_id: B, user_id: U2.a1, license_number: "LIC-A1", license_state: "FL" }, { id: AGS.a2, brokerage_id: B, user_id: U2.a2, license_number: "LIC-A2", license_state: "FL" }, { id: AGS.a3, brokerage_id: B, user_id: U2.a3, license_number: "LIC-A3", license_state: "FL" }, { id: AGS.a4, brokerage_id: B, user_id: U2.a4, license_number: "LIC-A4", license_state: "FL" }],
    teams: [], locations: [], user_role_assignments: [],
    social_media_accounts: [acct(ACC.p1, U2.a1, AGS.a1), acct(ACC.p2, U2.a2, AGS.a2), acct(ACC.p3, U2.a3, AGS.a3), acct(ACC.p4, U2.a4, AGS.a4)],
    social_posts: [{ id: SRC, brokerage_id: B, user_id: U2.admin, agent_id: null, platform: "facebook", content: CONTENT, media_urls: [], hashtags: [], approval_status: "approved", approved_by: U2.admin, approved_at: isoAt(-HOUR), status: "published", marketing_campaign_id: CAMP, post_type: "market_update", post_brief: null, created_at: isoAt(-2 * HOUR) }],
    // a4 is a SPONSORED seat whose sponsor's paid-through date has passed and whose own plan has not started (157E's open offer)
    subscriptions: [{ id: randomUUID(), brokerage_id: B, status: "active", cancel_at: null, cancelled_at: null, current_period_start: isoAt(-20 * DAY), current_period_end: isoAt(10 * DAY), created_at: isoAt(-90 * DAY) }],
    sponsor_conversion_offers: [{ id: randomUUID(), brokerage_id: B, subject_user_id: U2.a4, subject_kind: "agent", status: "accepted", paid_through_at: isoAt(-DAY), window_ends_at: isoAt(29 * DAY), cycle_key: "c1" }],
    brokerage_settings: [], agent_action_ledger: [], social_publish_log: [], social_engagement_tracking: [], tenant_policy_versions: [], lifecycle_events: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]], brokerage_settings: [["brokerage_id"]] } }))
  G.__J.calls = []; G.__J.catalog = []
  const as = (x: string | null) => { G.__J.user = x }
  as(U2.admin); await drive(() => actions.setCoordinatedPostingSwitch({ enabled: true, tenantWide: true }))
  for (const [usrId, a] of [[U2.a1, ACC.p1], [U2.a2, ACC.p2], [U2.a3, ACC.p3], [U2.a4, ACC.p4]] as const) { as(usrId); await drive(() => actions.setMyDestinationOptIn({ accountId: a, optIn: true, autoApprove: true })) }
  as(U2.admin); const l = await drive(() => actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } }))
  check("(c) · the administrator launches a tenant-wide campaign: one staged post per opted-in seat (4)", l.r?.ok === true && l.r.staged === 4, l.r ?? l.threw)
  // ONE SEAT DISCONNECTS between the launch and the send.
  mem.tables.social_media_accounts.find((x) => x.id === ACC.p2)!.is_active = false
  as(null)
  for (const r of mem.tables.agent_action_ledger) r.attempts ??= 1
  // The omnipresence planner STAGGERS each destination's time; the tick is judged as if each slot has arrived (157C's guard does the same).
  for (const p of mem.tables.social_posts) if (p.status === "scheduled" && p.post_brief?.source === "coordinated_posting" && Date.parse(p.scheduled_for) > Date.now()) p.scheduled_for = isoAt(-60_000)
  await drive(() => cron.GET(new Request("http://x/api/cron/publish-social-posts")))
  G.__J.cron = false
  const sends = (acc: string) => G.__J.calls.filter((c: Row) => (c.kind === "graphPost" || c.kind === "connector") && c.token === `tok-${acc}`).length
  const kids = mem.tables.social_posts.filter((p) => p.post_brief?.source === "coordinated_posting")
  const dropped = kids.find((k) => k.social_account_id === ACC.p2)
  check("(c) NEGATIVE · the disconnected seat's destination drops: 0 provider calls to it, and its copy carries a reason (no fake success)", sends(ACC.p2) === 0 && dropped?.status !== "published" && !!dropped?.error_message, { st: dropped?.status, why: dropped?.error_message })
  check("(c) POSITIVE · the rest proceed: each remaining seat's Page gets exactly one post", sends(ACC.p1) === 1 && sends(ACC.p3) === 1, G.__J.calls.map((c: Row) => c.token))
  const paused = kids.find((k) => k.social_account_id === ACC.p4)
  check("(c) / F12 NEGATIVE · the sponsored seat whose sponsor's paid-through date passed (own plan not started) is PAUSED at the coordinated egress — 0 calls, the reason on its copy (157C ↔ 157E connected: makeSponsorshipSeatStanding at the cron's call site)",
    sends(ACC.p4) === 0 && paused?.status !== "published" && /sponsored seat has ended/.test(String(paused?.error_message)), { st: paused?.status, why: paused?.error_message })
  const roi = await load("lib/intelligence/roi-ledger.ts")
  if (roi?.attributeOutcomesToLedger) {
    const attr = roi.attributeOutcomesToLedger([{ ref: "reply:x", kind: "reply", brokerageId: B, subjectIds: [randomUUID()], at: isoAt(DAY), revenueCents: 0 }], mem.tables.agent_action_ledger.map((r) => ({ ...r, reason_code: r.reason_code ?? "HUMAN_REQUESTED", created_at: r.created_at ?? isoAt(0) })))
    check("W157-35 NEGATIVE (extrapolated conversation success) · a public post's publish receipt is never credited with a person's reply (no subject match → uncredited)", attr.credits.length === 0 && attr.uncredited.length === 1, attr.credits)
  }
  const receipts = mem.tables.agent_action_ledger.filter((r) => r.action === "marketing.social.publish" && r.status === "executed")
  check("(c) · one receipt each: two executed ledger rows with distinct destination+version keys; none for the dropped seat",
    receipts.length === 2 && new Set(receipts.map((r) => r.idempotency_key)).size === 2 && !receipts.some((r) => String(r.idempotency_key).includes(ACC.p2)), receipts.map((r) => r.idempotency_key))
  check("(c) · the publish cron passes the sponsorship seat standing to the coordinated egress (comment-stripped source)", /coordinatedEgressVerdict\(supabase, post, now, \{ seatStanding: [\s\S]{0,120}makeSponsorshipSeatStanding\(now\)/.test(code("app/api/cron/publish-social-posts/route.ts")))
}

// ═══ §J — TENANT SHAPES on the doors the second and third rounds added ═════════════════════════════════════════════════════════
// For each consequential door: another tenant refused; a narrower scope not widened to tenant-wide admin; a positive control that the
// refusal is the SCOPE (the same door admits the right seat). Model-proposed fields: none of these doors takes a tenant / payee /
// authority field in its input (comment-stripped source, positive control).
async function sectionJ() {
  section("§J · TENANT SHAPES — the second- and third-round doors: another tenant refused, a narrower scope not widened, nothing set by a body field")
  // (1) the settlement tax record (157F round 2) — the session door, driven as three seats.
  const topoActions = await load("app/actions/commission-policy/payout-topology.ts")
  if (topoActions?.setCommissionTaxResponsibilityAction) {
    const B = randomUUID(), X = randomUUID(), UB = randomUUID(), UA = randomUUID(), UX = randomUUID(), TM = randomUUID()
    bind(memSupabase({
      brokerages: [{ id: B }, { id: X }], users: [usr(UB, B, "broker", "Bree"), usr(UA, B, "team_lead", "Lee"), usr(UX, X, "broker", "Xan")],
      agents: [], teams: [{ id: TM, brokerage_id: B, name: "Harbor Team", team_lead_id: UA, deleted_at: null }], brokerage_settings: [], tenant_policy_versions: [], agent_action_ledger: [], user_role_assignments: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { brokerage_settings: [["brokerage_id"]] } }))
    const as = (x: string) => { G.__J.user = x }
    as(UX); const cross = await drive(() => topoActions.setCommissionTaxResponsibilityAction({ teamId: TM, value: "team", effectiveFrom: ymd(0) }))
    as(UA); const narrow = await drive(() => topoActions.setCommissionTaxResponsibilityAction({ teamId: TM, value: "team", effectiveFrom: ymd(0) }))
    as(UB); const ok = await drive(() => topoActions.setCommissionTaxResponsibilityAction({ teamId: TM, value: "team", effectiveFrom: ymd(0) }))
    check("SHAPES · settlement tax record — another tenant's broker naming this team is refused; the team's own lead (narrower than finance admin) is refused", cross.r?.success === false && narrow.r?.success === false, { cross: cross.r ?? cross.threw, narrow: narrow.r ?? narrow.threw })
    check("SHAPES · settlement tax record POSITIVE CONTROL — the tenant's finance admin records it (versioned policy)", ok.r?.success === true, ok.r ?? ok.threw)
    G.__J.user = null
  } else check("SHAPES [ABSENT AT BASE] the settlement tax record door", false)

  // (2) the held-post settle door (157C round 2).
  const cp = await load("lib/social/coordinated-posting.ts")
  if (cp?.settleHeldPublishByPerson) {
    const B = randomUUID(), X = randomUUID(), UO = randomUUID(), UA2 = randomUUID(), UX = randomUUID(), PST = randomUUID()
    bind(memSupabase({
      brokerages: [{ id: B, status: "active" }, { id: X, status: "active" }], users: [usr(UO, B, "agent", "Owen"), usr(UA2, B, "agent", "Ada"), usr(UX, X, "broker", "Xan")],
      agents: [], teams: [], locations: [], user_role_assignments: [], social_media_accounts: [],
      social_posts: [{ id: PST, brokerage_id: B, user_id: UO, platform: "facebook", social_account_id: null, status: "publishing", marketing_campaign_id: null }], agent_action_ledger: [],
    }, { uuidIds: true }))
    const cross = await drive(() => cp.settleHeldPublishByPerson(G.__J.svc, { userId: UX, brokerageId: X, userType: "broker" }, { postId: PST, finding: "absent" }))
    const narrow = await drive(() => cp.settleHeldPublishByPerson(G.__J.svc, { userId: UA2, brokerageId: B, userType: "agent" }, { postId: PST, finding: "absent" }))
    const owner = await drive(() => cp.settleHeldPublishByPerson(G.__J.svc, { userId: UO, brokerageId: B, userType: "agent" }, { postId: PST, finding: "absent" }))
    check("SHAPES · held-post settle — another tenant cannot name the post (not in your workspace); another agent of the same tenant cannot settle someone else's post", /not in your workspace/.test(String(cross.r?.error)) && /Only the post's owner/.test(String(narrow.r?.error)), { cross: cross.r ?? cross.threw, narrow: narrow.r ?? narrow.threw })
    check("SHAPES · held-post settle POSITIVE CONTROL — the owner passes the authority check (refused only because nothing is waiting on a check)", /not waiting on a check/.test(String(owner.r?.error)), owner.r ?? owner.threw)
  } else check("SHAPES [ABSENT AT BASE] the held-post settle door", false)

  // (3) the attested gift purchase (157N round 2).
  const gh = await load("lib/gifting/closing-gift-handoff.ts")
  if (gh?.recordAttestedGiftPurchase) {
    const B = randomUUID(), X = randomUUID(), UA = randomUUID(), TX = randomUUID()
    bind(memSupabase({ brokerages: [{ id: B }, { id: X }], users: [usr(UA, B, "agent", "Ann")], transactions: [{ id: TX, brokerage_id: B, status: "closed", contact_id: null, deleted_at: null }], brokerage_settings: [], client_gifts: [], agent_action_ledger: [], transaction_tasks: [] }, { uuidIds: true }))
    const base = { transactionId: TX, attestedByUserId: UA, vendorName: "Hill Country Baskets", actualCostUsd: 60, purchasedOn: ymd(0), receiptRef: "INV-1" }
    const cross = await drive(() => gh.recordAttestedGiftPurchase(G.__J.svc, { ...base, brokerageId: X }))
    const own = await drive(() => gh.recordAttestedGiftPurchase(G.__J.svc, { ...base, brokerageId: B }))
    check("SHAPES · attested gift purchase — the deal named under another tenant is refused (deal_not_found), nothing booked", cross.r?.outcome === "refused" && cross.r?.code === "deal_not_found" && T("client_gifts").length === 0, cross.r ?? cross.threw)
    console.log("    (gift own:", JSON.stringify(own.r ?? own.threw).slice(0, 200), ")")
    check("SHAPES · attested gift purchase POSITIVE CONTROL — the same deal under its own tenant reaches the deal (refused later for another named reason, not 'not in your account')", own.r?.code !== "deal_not_found", own.r ?? own.threw)
  } else check("SHAPES [ABSENT AT BASE] the attested gift purchase door", false)

  // (4) the deal upload route's decision (157O.1 round 2).
  const add = await load("lib/esign/addendum-signature-request.ts")
  if (add?.uploadAddendumDocumentForDeal) {
    const B = randomUUID(), X = randomUUID(), UA = randomUUID(), UO = randomUUID(), AG1 = randomUUID(), TX = randomUUID()
    bind(memSupabase({ brokerages: [{ id: B }, { id: X }], users: [usr(UA, B, "agent", "Ann"), usr(UO, B, "agent", "Otto")], agents: [{ id: AG1, user_id: UA, brokerage_id: B }], transactions: [{ id: TX, brokerage_id: B, agent_id: AG1, buyer_contact_id: null, seller_contact_id: null, coordinator_id: null }], transaction_assignments: [], transaction_coordinators: [], agent_action_ledger: [], documents: [], transaction_documents: [] }, { uuidIds: true }))
    const file = { name: "addendum.pdf", type: "application/pdf", bytes: new Uint8Array([37, 80, 68, 70]) }
    const cross = await drive(() => add.uploadAddendumDocumentForDeal(G.__J.svc, { userId: UA, brokerageId: X, userType: "agent", teamId: null }, { transactionId: TX, docType: "addendum", file }))
    const narrow = await drive(() => add.uploadAddendumDocumentForDeal(G.__J.svc, { userId: UO, brokerageId: B, userType: "agent", teamId: null }, { transactionId: TX, docType: "addendum", file }))
    const own = await drive(() => add.uploadAddendumDocumentForDeal(G.__J.svc, { userId: UA, brokerageId: B, userType: "agent", teamId: null }, { transactionId: TX, docType: "addendum", file }))
    check("SHAPES · deal upload — the deal named under another tenant is 404 'not on file'; an agent of the same tenant who is not on the deal is refused", cross.r?.ok === false && cross.r?.status === 404 && narrow.r?.ok === false && narrow.r?.status !== 404, { cross: cross.r ?? cross.threw, narrow: narrow.r ?? narrow.threw })
    console.log("    (deal upload own:", JSON.stringify(own.r ?? own.threw).slice(0, 200), "narrow:", JSON.stringify(narrow.r).slice(0, 160), ")")
  check("SHAPES · deal upload POSITIVE CONTROL — the deal's own agent passes the decision (any refusal is past the authority step, not a 403)", own.r?.ok === true || (own.r?.status !== 403 && own.r?.status !== 404), own.r ?? own.threw)
  } else check("SHAPES [ABSENT AT BASE] the deal upload decision", false)

  // (5) the meeting kit (157M.2): read + approve.
  const mk = await load("lib/listing-presentation/meeting-kit.ts")
  if (mk?.readMeetingKit) {
    const mem = bind(sponsorWorld())
    const cross = await drive(() => mk.readMeetingKit({ brokerageId: A.B9, actorUserId: A.X, actorUserType: "agent", presentationId: A.LP1 }, { client: mem }))
    const narrow = await drive(() => mk.readMeetingKit({ brokerageId: A.B1, actorUserId: A.SUCC, actorUserType: "agent", presentationId: A.LP1 }, { client: mem }))
    const own = await drive(() => mk.readMeetingKit({ brokerageId: A.B1, actorUserId: A.AGT, actorUserType: "agent", presentationId: A.LP1 }, { client: mem }))
    check("SHAPES · meeting kit read — another tenant cannot name the presentation; another agent of the same brokerage (no grant, no oversight) is refused", cross.r?.ok === false && /not in your workspace/.test(String(cross.r?.error)) && narrow.r?.ok === false, { cross: cross.r ?? cross.threw, narrow: narrow.r ?? narrow.threw })
    console.log("    (meeting kit own:", JSON.stringify(own.r ?? own.threw).slice(0, 200), "narrow:", JSON.stringify(narrow.r).slice(0, 160), ")")
    check("SHAPES · meeting kit read POSITIVE CONTROL — the principal agent passes the authority step (any refusal names something else)", own.r?.ok === true || (!/not in your workspace/.test(String(own.r?.error)) && String(own.r?.error) !== String(narrow.r?.error)), own.r ?? own.threw)
    const apX = await drive(() => mk.approveMeetingKitPiece({ brokerageId: A.B9, documentId: A.DOC1, approverUserId: A.X, approverUserType: "broker", expectSha256: "a".repeat(64) }, { client: mem }))
    check("SHAPES · meeting kit approve — a piece named under another tenant is refused", apX.r?.ok === false, apX.r ?? apX.threw)
  } else check("SHAPES [ABSENT AT BASE] the meeting kit", false)

  // (6) model-proposed fields: no session door of these rounds takes a tenant / payee / authority field from the body.
  const doors: Array<[string, RegExp]> = [
    ["app/actions/meeting-kit-actions.ts", /export async function (getMeetingKitAction|assembleMeetingKitAction|approveMeetingKitPieceAction)\(([^)]*)\)/g],
    ["app/actions/coordinated-posting.ts", /export async function (settleHeldSocialPost)\(([^)]*)\)/g],
    ["app/actions/portal-site-handoff.ts", /export async function (portalSiteHandoffLinkAction)\(([^)]*)\)/g],
    ["app/actions/closing-gift-policy.ts", /export async function (recordClosingGiftPurchaseAction)\(([^)]*)\)/g],
    ["app/actions/commission-policy/payout-topology.ts", /export async function (setCommissionTaxResponsibilityAction)\(([^)]*)\)/g],
    ["app/actions/cda-portal.ts", /export async function (reconfirmCdaAgainstStatementAction)\(([^)]*)\)/g],
  ]
  const FORBIDDEN = /\b(brokerageId|brokerage_id|tenantId|tenant_id|payeeId|payee_id|approverUserId|actorUserId|userType|role|authority)\s*\??:/
  const seen: string[] = [], bad: string[] = []
  for (const [f, re] of doors) for (const m of code(f).matchAll(re)) { seen.push(m[1]); if (FORBIDDEN.test(m[2])) bad.push(m[1]) }
  check(`SHAPES · model-proposed fields — none of the ${seen.length} new session doors takes a tenant, payee, approver or authority field from its input (they come from the session)`, seen.length >= 8 && bad.length === 0, { seen, bad })
  check("POSITIVE CONTROL · the field finder sees a forbidden field in a specimen signature", FORBIDDEN.test("input: { transactionId: string; brokerageId: string }"))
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
  for (const s of [sectionC, sectionD, sectionA, sectionA2, sectionB, sectionE, sectionF, sectionG, sectionJ, sectionH, sectionI]) {
    try { await s() } catch (e) { check(`${s.name} completed without throwing`, false, (e as Error)?.stack?.slice(0, 600)) }
  }
  console.log("\nBLIND SPOTS")
  console.log("  · SIMULATED: in-memory PostgREST (no RLS, triggers, CHECKs or FK); Stripe, payment, gift, Meta and e-mail are counted seams; no model is called.")
  console.log("  · deliverDueSections is NOT driven end to end (its PostgREST !inner embed is not modelled); the held-part rule is proven on the rows it selects")
  console.log("    ('scheduled' only, asserted on stripped source) and the reel/composer/arbiter it calls are driven one by one.")
  console.log("  · W157-35: the PDF path is driven to attribution; the newsletter is driven to its provider receipt and 157K's delivered count, but its per-person")
  console.log("    attribution row is dispatchEmail's (a counted seam here) — READ FROM SOURCE. The avatar video counts as delivered only as a published post.")
  console.log("  · (d) the statement hook is driven at the library; the title-portal and CDA-desk call sites are proven on stripped source (their session gates are not driven).")
  console.log("  · §J positive controls for the deal upload and the attested gift purchase prove the AUTHORITY step passes; the rest of those doors is their lanes' proof.")
  console.log("  · The personal site link and the contact-capture privacy evidence are READ FROM SOURCE (contact pinned to the session / capture tenant), not driven.")
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed === 0) console.log("WAVE157_J_PASS")
  else { console.log("WAVE157_J_FAIL"); for (const f of fails) console.log(`  - ${f}`); process.exitCode = 1 }
}
main().catch((e) => { console.error(e); process.exit(1) })
