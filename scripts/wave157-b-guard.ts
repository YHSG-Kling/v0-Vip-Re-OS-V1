#!/usr/bin/env tsx
/**
 * scripts/wave157-b-guard.ts — wave 157, lane 157B. OFFICE STAFF PREPARE MARKETING FOR ONE AGENT (solo tenants included).
 *
 * Owner, 2026-11-30: "the office staff should be able to prepare marketing for an individual agent in case that brokerage or
 * team offers that service. a solo agent can also have office staff preparing the marketing." D06 · D16 · D20.
 *
 * DRIVEN on the in-memory client (scripts/in-memory-supabase.ts) through the REAL product doors:
 *   app/actions/marketing-studio.ts   createAsset({ forAgentUserId }) · approveAsset · rejectAsset · editDelegatedMarketingAsset ·
 *                                     submitDelegatedMarketingAsset · requestDelegatedMarketingEdits · scheduleDelegatedMarketingPost ·
 *                                     getDelegatedMarketingWork
 *   lib/marketing/campaign-registry.ts grantMarketingDelegation({ actsFor: "agent" }) · revokeMarketingDelegation · getAgentMarketingDelegations
 *   lib/marketing/agent-delegated-work.ts delegatedQueueVerdict — the function the publisher cron calls at egress (the cron route itself
 *                                     is held by a stripped-source rule with a positive control; its other seams are many)
 *   lib/kernel/approval-authority.ts  resolveAgentMarketingGrant · decideMarketingApproval (spend authority)
 *
 * ACCEPTANCE TESTS OWNED: W157-01, W157-02, W157-03 (directive table) + the lane's driven tests (directive line 243).
 * RED AT BASE: W157B_ROOT=<base tree> runs the same checks against the starting commit.
 * Stubs (counted, never product logic): the session (getAgentContext), the studio feature gate (mayUseFeature), the brand-compliance
 * checker (checkBrandCompliance — counted pass), AI / kernel-event / QR modules createAsset's file imports but this path never calls.
 * The real-estate / fair-housing gate (runComplianceGate) is REAL.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157B_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2), B3 = u("b", 3)
// B1 — a SOLO tenant: the owner-agent, a TC helper, a second agent, a contact
const U_SOLO = u("a", 1), U_HELP = u("a", 2), U_B1A2 = u("a", 3), U_CONTACT = u("a", 4)
// B2 — a brokerage with two offices: broker-owner, two agents (L1 / L2), office marketing staff (L1 / L2), team lead, TC, compliance
const U_BROKER = u("a", 11), U_A1 = u("a", 12), U_A2 = u("a", 13), U_MKT = u("a", 14), U_MKT2 = u("a", 15), U_LEAD = u("a", 16), U_TC = u("a", 17), U_CO = u("a", 18)
const U_X = u("a", 21) // B3
const AG_SOLO = u("e", 1), AG_B1A2 = u("e", 2), AG_A1 = u("e", 12), AG_A2 = u("e", 13), AG_LEAD = u("e", 16), AG_X = u("e", 21)
const L1 = u("1", 1), L2 = u("1", 2), T1 = u("2", 1)
const C_A1 = u("c", 1), C_A2 = u("c", 2)
const G_MKT2 = u("9", 2)

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__B = { mem: null as MemClient | null, seat: null as string | null, brandChecks: 0 }
G.__B.cookie = () => Object.assign(G.__B.mem as MemClient, { auth: { getUser: async () => ({ data: { user: G.__B.seat ? { id: G.__B.seat } : null }, error: null }) } })
G.__B.service = () => Object.assign(G.__B.mem as MemClient, { auth: { getUser: async () => ({ data: { user: null }, error: null }) } })
G.__B.ctx = () => {
  const m = G.__B.mem as MemClient
  const user = G.__B.seat ? (m.tables.users ?? []).find((r: Row) => r.id === G.__B.seat) : null
  const agent = user ? (m.tables.agents ?? []).find((a: Row) => a.user_id === user.id) : null
  return user
    ? { isAuthenticated: true, userId: user.id, agentId: agent?.id ?? null, brokerageId: user.brokerage_id, userType: user.user_type, isImpersonating: false }
    : { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: "agent", isImpersonating: false }
}
const never = (what: string) => `new Proxy({}, { get(_, k) { if (k === 'then') return undefined; return () => { throw new Error('${what} is not on this path') } } })`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__B.cookie() }; export async function createServerClient(){ return globalThis.__B.cookie() }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__B.service() }",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__B.ctx()",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__B.ctx()",
  "@/lib/billing/billing-access": "export async function mayUseFeature(){ return { allowed: true } }",
  "@/lib/kernel/0.1-feature-access": "export async function incrementFeatureUsage(){ return null }; export async function canAccessFeature(){ return { allowed: true } }",
  "@/lib/kernel/brand-compliance": "export async function checkBrandCompliance(){ globalThis.__B.brandChecks++; return { passed: true, violations: [] } }",
  "@/lib/ai/models": `export const generateAIResponse = ${never("AI generation")}`,
  "@/lib/kernel/compliance": "export async function evaluateOutbound(){ throw new Error('evaluateOutbound is not on this path') }",
  "@/lib/kernel/lifecycle": "export async function transitionLifecycle(){ throw new Error('lifecycle is not on this path') }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return null }",
  "@/lib/kernel/events": "export const KernelEvent = new Proxy({}, { get(_, k) { return String(k) } })",
  "@/lib/marketing/qr-asset-linker": "export async function linkQrToAsset(){}; export async function unlinkQrFromAsset(){}; export async function getAssetQrLinks(){}; export async function getQrCodePerformance(){}; export async function listAvailableQrCodes(){ return [] }",
  "@/lib/platform/acting-context": "export async function resolveWriteContext(){ throw new Error('not on this path') }; export function decideClaimedTenant(){ return null }; export async function resolveActingContext(){ throw new Error('not on this path') }",
  "@/lib/marketing/tracked-qr": "export async function renderQrPng(){ throw new Error('not on this path') }; export const isQrDestinationType = () => false; export const isQrPurpose = () => false",
  "@/lib/marketing/qr-governance": "export async function mintGovernedQr(){ throw new Error('not on this path') }",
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
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return {}; return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <X,>(fn: () => Promise<X>): Promise<X> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<any> {
  try { return await quiet(fn) } catch (e) { return { success: false, threw: (e as Error)?.message ?? String(e) } }
}
const call = (mod: any, name: string, ...args: unknown[]) => drive(async () => {
  if (typeof mod?.[name] !== "function") return { success: false, absent: `${name} does not exist in this tree` }
  return mod[name](...args)
})

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const RUN = new Date()
const iso = (ms: number) => new Date(RUN.getTime() + ms).toISOString()
const SCHEMA = raw("scripts/schema-snapshot.ts")
const COLS: Record<string, Set<string>> = {}
for (const m of SCHEMA.matchAll(/^\s{2}([a-z_0-9]+): \[([^\]]*)\]/gm)) COLS[m[1]] = new Set([...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]))
const PRODUCT_TABLES = ["marketing_assets", "social_posts", "organization_members", "notifications"]

function world(): MemClient {
  const user = (id: string, b: string, t: string, first: string, extra: Row = {}) => ({ id, brokerage_id: b, user_type: t, first_name: first, last_name: "Test", status: "active", deleted_at: null, location_id: null, email: `${first.toLowerCase()}@example.test`, platform_role: null, ...extra })
  const mem = (id: string, b: string, userId: string, scope: string, extra: Row = {}) => ({ id, brokerage_id: b, user_id: userId, scope_kind: scope, location_id: null, team_id: null, access_level: "member", revoked_at: null, permissions: {}, ...extra })
  return memSupabase({
    brokerages: [{ id: B1, name: "Shore Solo", plan_tier: "solo_agent", billing_metadata: {} }, { id: B2, name: "Big Brokerage", plan_tier: "brokerage", billing_metadata: {} }, { id: B3, name: "Other Co", plan_tier: "solo_agent", billing_metadata: {} }],
    users: [
      user(U_SOLO, B1, "admin", "Sam"), user(U_HELP, B1, "tc", "Hana"), user(U_B1A2, B1, "agent", "Bo"), user(U_CONTACT, B1, "contact", "Carl"),
      user(U_BROKER, B2, "broker_owner", "Bree"), user(U_A1, B2, "agent", "Ann", { location_id: L1 }), user(U_A2, B2, "agent", "Abe", { location_id: L2 }),
      user(U_MKT, B2, "admin", "Mia", { location_id: L1 }), user(U_MKT2, B2, "admin", "Max", { location_id: L2 }), user(U_LEAD, B2, "team_lead", "Lee", { location_id: L1 }),
      user(U_TC, B2, "tc", "Tia", { location_id: L1 }), user(U_CO, B2, "compliance_officer", "Cy"), user(U_X, B3, "agent", "Xena"),
    ],
    agents: [
      { id: AG_SOLO, user_id: U_SOLO, brokerage_id: B1, is_active: true, team_id: null }, { id: AG_B1A2, user_id: U_B1A2, brokerage_id: B1, is_active: true, team_id: null },
      { id: AG_A1, user_id: U_A1, brokerage_id: B2, is_active: true, team_id: T1 }, { id: AG_A2, user_id: U_A2, brokerage_id: B2, is_active: true, team_id: null },
      { id: AG_LEAD, user_id: U_LEAD, brokerage_id: B2, is_active: true, team_id: T1 }, { id: AG_X, user_id: U_X, brokerage_id: B3, is_active: true, team_id: null },
    ],
    locations: [{ id: L1, brokerage_id: B2, name: "North", status: "active", managing_broker_user_id: null }, { id: L2, brokerage_id: B2, name: "South", status: "active", managing_broker_user_id: null }],
    teams: [{ id: T1, brokerage_id: B2, name: "Team North", team_lead_id: U_LEAD, location_id: L1, deleted_at: null, tagline: null, branding_override: null }],
    team_members: [{ id: u("3", 1), brokerage_id: B2, team_id: T1, agent_id: AG_A1, is_active: true }, { id: u("3", 2), brokerage_id: B2, team_id: T1, agent_id: AG_LEAD, is_active: true }],
    organization_members: [
      mem(u("4", 1), B1, U_SOLO, "tenant", { access_level: "leadership" }), mem(u("4", 2), B1, U_HELP, "tenant"),
      mem(u("4", 11), B2, U_BROKER, "tenant", { access_level: "leadership" }), mem(u("4", 12), B2, U_MKT, "location", { location_id: L1 }),
      mem(u("4", 13), B2, U_MKT2, "location", { location_id: L2, permissions: { marketing_agent_grants: [{ grant_id: G_MKT2, principal_user_id: U_A2, principal_agent_id: AG_A2, granted_by: U_BROKER, granted_at: iso(-3600e3), effective_from: iso(-3600e3), expires_at: null, kinds: ["graphic", "social_post"], ops: ["prepare", "edit", "submit"] }] } }),
      mem(u("4", 14), B2, U_LEAD, "team", { team_id: T1 }), mem(u("4", 17), B2, U_CO, "tenant", { access_level: "leadership" }), mem(u("4", 15), B2, U_A1, "location", { location_id: L1 }), mem(u("4", 16), B2, U_A2, "location", { location_id: L2 }),
    ],
    brand_voice_profile: [
      { id: u("5", 1), brokerage_id: B1, agent_id: null, team_id: null, is_active: true, tagline: "Shore Solo Realty", tone: "warm" },
      { id: u("5", 2), brokerage_id: B1, agent_id: AG_SOLO, team_id: null, is_active: true, tagline: "Sam sells the shore", tone: "playful" },
      { id: u("5", 3), brokerage_id: B2, agent_id: null, team_id: null, is_active: true, tagline: "Big Brokerage — everywhere", tone: "formal" },
      { id: u("5", 4), brokerage_id: B2, agent_id: AG_A1, team_id: null, is_active: true, tagline: "Ann knows the north side", tone: "friendly" },
    ],
    contacts: [{ id: C_A1, contact_id: u("c", 11), brokerage_id: B2, agent_id: AG_A1, first_name: "Pat" }, { id: C_A2, contact_id: u("c", 12), brokerage_id: B2, agent_id: AG_A2, first_name: "Quinn" }],
    marketing_assets: [
      // a piece already prepared for agent A2 (office South) by office South's staff — office North's staff must never see or touch it
      { id: u("6", 2), brokerage_id: B2, agent_user_id: U_A2, created_by: U_MKT2, asset_type: "graphic", asset_name: "Abe open house", preview_text: "Open house Sunday", approval_status: "pending", visibility_scope: "agent", cost_usd: 4.2,
        metadata: { delegation: { grant_id: G_MKT2, membership_id: u("4", 13), principal_user_id: U_A2, principal_agent_id: AG_A2, preparer_user_id: U_MKT2, preparer_name: "Max Test", tenant_id: B2, scope_kind: "location", office_id: L2, team_id: null, state: "draft", version: null, approvals: [], history: [] } } },
      // a piece of the solo tenant's SECOND agent prepared by someone else — the helper holds no grant for Bo
      { id: u("6", 3), brokerage_id: B1, agent_user_id: U_B1A2, created_by: U_B1A2, asset_type: "graphic", asset_name: "Bo flyer", preview_text: "Bo's flyer", approval_status: "pending", visibility_scope: "agent",
        metadata: { delegation: { grant_id: u("9", 9), membership_id: u("4", 99), principal_user_id: U_B1A2, principal_agent_id: AG_B1A2, preparer_user_id: U_SOLO, preparer_name: "Sam Test", tenant_id: B1, scope_kind: "tenant", office_id: null, team_id: null, state: "draft", version: null, approvals: [], history: [] } } },
    ],
    marketing_campaigns: [], listings: [], social_posts: [], social_media_accounts: [], notifications: [], agent_action_ledger: [], brokerage_settings: [],
    user_role_assignments: [], transaction_coordinators: [], transactions: [], transaction_assignments: [], marketing_asset_qr_links: [], tenant_policy_versions: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
}
function fresh(seat: string | null) { G.__B.mem = world(); G.__B.seat = seat; G.__B.brandChecks = 0 }
const as = (seat: string) => { G.__B.seat = seat }
const T = (t: string): Row[] => (G.__B.mem as MemClient).tables[t] ?? []
const asset = (id: string) => T("marketing_assets").find((r) => r.id === id)
const assetsFor = (userId: string) => T("marketing_assets").filter((r) => r.agent_user_id === userId)
/** every column the product wrote into a table must exist in the live schema cache (an absent column is PGRST204 — the whole row refused) */
function unknownColumns(): string[] {
  const out: string[] = []
  for (const t of PRODUCT_TABLES) for (const r of T(t)) for (const k of Object.keys(r)) if (COLS[t] && !COLS[t].has(k) && !["cost_usd"].includes(k)) out.push(`${t}.${k}`)
  return [...new Set(out)]
}

async function main() {
  console.log(`wave157-b-guard — ROOT=${ROOT}`)
  const studio = await quiet(() => load("app/actions/marketing-studio.ts"))
  const registry = await quiet(() => load("lib/marketing/campaign-registry.ts"))
  const work = await quiet(() => load("lib/marketing/agent-delegated-work.ts"))
  const aa = await quiet(() => load("lib/kernel/approval-authority.ts"))
  const bv = await quiet(() => load("lib/kernel/brand-voice.ts"))
  const sg = await quiet(() => load("lib/kernel/seat-usage.ts"))

  // ═══ W157-01 — SOLO AGENT + PERMITTED HELPER ══════════════════════════════════════════════════════════════════════════
  section("W157-01 · a solo agent authorizes an office helper to prepare a branded flyer; the helper cannot touch another agent")
  fresh(U_SOLO)
  const g1 = await call(registry, "grantMarketingDelegation", { memberUserId: U_HELP, actsFor: "agent", principalUserId: U_SOLO, kinds: ["graphic", "social_post"] })
  check("W157-01 POS · the solo agent grants the TC helper (an EXISTING staff type) delegated authoring for themself", g1?.success === true && typeof g1?.grantId === "string", g1)
  const memHelp = T("organization_members").find((m) => m.user_id === U_HELP)
  const stored = memHelp?.permissions?.marketing_agent_grants?.[0]
  check("W157-01 POS · the grant records tenant scope, principal, staff, grantor, kinds, authoring ops only, effective + expiry", !!stored && stored.principal_user_id === U_SOLO && stored.granted_by === U_SOLO && JSON.stringify(stored.ops) === JSON.stringify(["prepare", "edit", "submit"]) && typeof stored.effective_from === "string" && "expires_at" in stored && memHelp?.scope_kind === "tenant", stored)
  check("W157-01 · the grant is on the action ledger", T("agent_action_ledger").some((r) => r.action === "marketing.delegation.agent_grant"), T("agent_action_ledger").map((r) => r.action))

  as(U_HELP)
  const flyer = await call(studio, "createAsset", { forAgentUserId: U_SOLO, assetType: "graphic", assetName: "Spring flyer", previewText: "Beach cottage, open Saturday. Call today.", assetUrl: "https://cdn.example.test/flyer.png" })
  const fl = flyer?.asset?.id ? asset(flyer.asset.id) : null
  check("W157-01 POS · the helper prepares a flyer FOR the agent in the existing studio door (createAsset)", flyer?.success === true && !!fl, flyer)
  const brief = bv.loadSenderVoiceBrief ? await quiet(() => bv.loadSenderVoiceBrief(G.__B.service(), { brokerageId: B1, agentUserId: U_SOLO, agentId: AG_SOLO }, { cache: false })) : null
  check("W157-01 POS · the piece is the AGENT's: owner = agent, preparer = helper, the agent's tagline + voice version, 'From <agent>'", !!fl && fl.agent_user_id === U_SOLO && fl.created_by === U_HELP && fl.brand?.tagline === "Sam sells the shore" && fl.brand?.voice_version === brief?.version && fl.brand?.public_attribution === "From Sam Test", fl ? { owner: fl.agent_user_id, by: fl.created_by, brand: fl.brand } : null)
  const dm = fl?.metadata?.delegation
  check("W157-01 POS · the record carries principal, preparer, tenant, scope, grant reference and an (unset) approval version", !!dm && dm.principal_user_id === U_SOLO && dm.preparer_user_id === U_HELP && dm.tenant_id === B1 && dm.scope_kind === "tenant" && dm.grant_id === g1?.grantId && dm.state === "draft" && "version" in dm, dm)
  check("W157-01 CONTROL · the brokerage base tagline is NOT what the agent's piece carries (the agent overlay won)", fl?.brand?.tagline !== "Shore Solo Realty", fl?.brand)

  const before = T("marketing_assets").length
  const other = await call(studio, "createAsset", { forAgentUserId: U_B1A2, assetType: "graphic", assetName: "Not mine", previewText: "x" })
  check("W157-01 NEG · the helper CANNOT prepare for a different agent (no grant) — refused, nothing written", other?.success === false && T("marketing_assets").length === before && assetsFor(U_HELP).length === 0, { other, rows: T("marketing_assets").length - before })
  const editOther = await call(studio, "editDelegatedMarketingAsset", u("6", 3), { previewText: "hijacked" })
  check("W157-01 NEG · the helper CANNOT edit a different agent's piece — refused, the text unchanged", editOther?.success === false && asset(u("6", 3))?.preview_text === "Bo's flyer", { editOther, text: asset(u("6", 3))?.preview_text })
  const editOwn = await call(studio, "editDelegatedMarketingAsset", flyer?.asset?.id, { previewText: "Beach cottage, open Saturday 10-2." })
  check("W157-01 CONTROL · the same helper CAN edit the agent's piece the grant covers (the refusal above is the grant, not a broken door)", editOwn?.success === true && asset(flyer?.asset?.id)?.preview_text === "Beach cottage, open Saturday 10-2.", editOwn)
  const kindOut = await call(studio, "createAsset", { forAgentUserId: U_SOLO, assetType: "newsletter", assetName: "News", previewText: "x" })
  check("W157-01 NEG · a kind the grant does not cover (newsletter) is refused", kindOut?.success === false && /cover/.test(String(kindOut?.error)), kindOut)

  // no invented user type: a seat with a type outside the existing roster is refused, and the live vocabulary has no new type
  as(U_SOLO)
  const toContact = await call(registry, "grantMarketingDelegation", { memberUserId: U_CONTACT, actsFor: "agent", principalUserId: U_SOLO })
  const realStaff = sg.seatGate ? await quiet(() => sg.seatGate(G.__B.service(), B1, "tc")) : null
  const realProducer = sg.seatGate ? await quiet(() => sg.seatGate(G.__B.service(), B1, "agent")) : null
  check("W157-01 NEG · a contact seat cannot be granted (only an existing staff seat) — refused, and the refusal shows the REAL plan seat constraint", toContact?.success === false && !!toContact?.seatConstraint && toContact.seatConstraint.staffSeat.allowed === realStaff?.allowed && toContact.seatConstraint.producerSeat.allowed === realProducer?.allowed, { toContact, realStaff: realStaff?.reason, realProducer: realProducer?.reason })
  check("W157-01 · D06 the staff-seat message is the seat gate's own verdict (a TC never takes a plan seat) — no fabricated upgrade", realStaff?.reason === "not_a_seat" && /does not use one of your plan's seats/.test(String(toContact?.seatConstraint?.staffSeat?.message)), toContact?.seatConstraint)
  const vocab = raw("scripts/check-vocabularies.ts").match(/^\s{2}users: \{[\s\S]*?user_type: \[([^\]]*)\]/m)?.[1] ?? ""
  const baseVocab = ["admin", "agent", "broker", "broker_admin", "broker_owner", "compliance_officer", "contact", "isa", "support", "system", "tc", "team_lead", "vendor"]
  const types = [...vocab.matchAll(/"([^"]+)"/g)].map((x) => x[1])
  check("W157-01 NEG · no user type was invented: users.user_type is exactly the existing 13 (no office_staff / assistant type)", types.length === 13 && baseVocab.every((t) => types.includes(t)), types)
  const lane = ["lib/marketing/agent-delegated-work.ts", "lib/kernel/approval-authority.ts", "app/actions/marketing-studio.ts", "lib/marketing/campaign-registry.ts"].map((f) => stripComments(raw(f))).join("\n")
  const invented = /["'](office_staff|marketing_assistant|office_assistant|assistant)["']/
  check("W157-01 NEG · no product source of this lane names an invented seat type literal", !invented.test(lane), lane.match(invented)?.[0])
  check("POSITIVE CONTROL · that rule sees an invented type literal in a specimen", invented.test(`const t = "office_staff"`))

  // ═══ W157-02 — BROKERAGE OFFICE STAFF FOR A SELECTED AGENT ════════════════════════════════════════════════════════════
  section("W157-02 · brokerage marketing staff prepare for a SELECTED agent; nothing of another office, team, contact or commission")
  fresh(U_BROKER)
  const g2 = await call(registry, "grantMarketingDelegation", { memberUserId: U_MKT, actsFor: "agent", principalUserId: U_A1 })
  check("W157-02 POS · the broker-owner (whose hierarchy covers the agent) grants office North's staff authoring for agent Ann", g2?.success === true, g2)
  const gPub = await call(registry, "grantMarketingDelegation", { memberUserId: U_MKT, actsFor: "agent", principalUserId: U_A1, ops: ["prepare", "edit", "submit", "publish"] })
  check("W157-02 NEG · D16 the broker cannot add PUBLISH on the agent's behalf — a separate authorization only the agent gives", gPub?.success === false && /only the agent/i.test(String(gPub?.error)), gPub)
  const gWrongOffice = await call(registry, "grantMarketingDelegation", { memberUserId: U_MKT, actsFor: "agent", principalUserId: U_A2 })
  check("W157-02 NEG · office North's staff cannot be granted for office South's agent (their placement does not include the agent)", gWrongOffice?.success === false && /office or team/.test(String(gWrongOffice?.error)), gWrongOffice)
  as(U_A2)
  const selfByOther = await call(registry, "grantMarketingDelegation", { memberUserId: U_TC, actsFor: "agent", principalUserId: U_A1 })
  check("W157-02 NEG · a different agent cannot grant anyone authority over Ann's marketing", selfByOther?.success === false, selfByOther)

  as(U_MKT)
  const camp = await call(studio, "createAsset", { forAgentUserId: U_A1, assetType: "social_post", assetName: "Ann — just listed", previewText: "Just listed on the north side. Tour this weekend.", contactId: C_A1 })
  const cp = camp?.asset?.id ? asset(camp.asset.id) : null
  check("W157-02 POS · the staff prepares an individually branded piece for the selected agent (Ann's tagline, 'From Ann Test', office L1)", camp?.success === true && cp?.agent_user_id === U_A1 && cp?.brand?.tagline === "Ann knows the north side" && cp?.brand?.public_attribution === "From Ann Test" && cp?.metadata?.delegation?.office_id === L1, cp ? { brand: cp.brand, d: cp.metadata?.delegation } : camp)
  check("W157-02 NEG · never the wrong brand: the piece does not carry the brokerage base tagline", cp?.brand?.tagline !== "Big Brokerage — everywhere", cp?.brand)
  const n0 = T("marketing_assets").length
  const otherContact = await call(studio, "createAsset", { forAgentUserId: U_A1, assetType: "social_post", assetName: "x", previewText: "x", contactId: C_A2 })
  check("W157-02 NEG · the staff cannot attach an unrelated agent's contact (Abe's contact) to Ann's piece — refused, nothing written", otherContact?.success === false && T("marketing_assets").length === n0, otherContact)
  const forA2 = await call(studio, "createAsset", { forAgentUserId: U_A2, assetType: "graphic", assetName: "x", previewText: "x" })
  check("W157-02 NEG · the staff cannot prepare for another office's agent (no grant) — refused", forA2?.success === false && T("marketing_assets").length === n0, forA2)
  const list = await call(studio, "getDelegatedMarketingWork")
  const seen = [...(list?.asPreparer ?? []), ...(list?.asPrincipal ?? []), ...(list?.asTeamLead ?? [])]
  check("W157-02 POS · the staff's work list shows the piece they may work on (Ann's)", list?.success === true && seen.some((r: any) => r.id === camp?.asset?.id) && (list?.canPrepareFor ?? []).map((p: any) => p.userId).join() === U_A1, list)
  check("W157-02 NEG · the staff's list shows NOTHING of office South (Abe's piece), and no cost / commission / secret field", !seen.some((r: any) => r.id === u("6", 2)) && seen.every((r: any) => !("cost_usd" in r) && !Object.keys(r).some((k) => /commission|gci|payout|token|secret/i.test(k))), seen.map((r: any) => ({ id: r.id, keys: Object.keys(r) })))
  as(U_MKT2)
  const list2 = await call(studio, "getDelegatedMarketingWork")
  check("CONTROL · office South's staff (who holds Abe's grant) DOES see Abe's piece — the exclusion above is scope, not an empty reader", (list2?.asPreparer ?? []).some((r: any) => r.id === u("6", 2)), list2)
  as(U_LEAD)
  const leadList = await call(studio, "getDelegatedMarketingWork")
  check("W157-02 · the team lead sees their team member's delegated piece (Ann), not another office's (Abe)", (leadList?.asTeamLead ?? []).some((r: any) => r.id === camp?.asset?.id) && !(leadList?.asTeamLead ?? []).some((r: any) => r.id === u("6", 2)), leadList)
  as(U_X)
  const xList = await call(studio, "getDelegatedMarketingWork")
  const xEdit = await call(studio, "editDelegatedMarketingAsset", camp?.asset?.id, { previewText: "cross-tenant" })
  check("W157-02 NEG · another tenant sees none of it and cannot edit it", [...(xList?.asPreparer ?? []), ...(xList?.asPrincipal ?? []), ...(xList?.asTeamLead ?? [])].length === 0 && xEdit?.success === false && asset(camp?.asset?.id)?.preview_text !== "cross-tenant", { xList, xEdit })
  check("W157-02 · every column the delegated path wrote exists in the live schema cache (no PGRST204 row refusal)", unknownColumns().length === 0, unknownColumns())

  // ═══ W157-03 — SUBMIT → APPROVE, VERSION, SEPARATION, SPEND ═══════════════════════════════════════════════════════════
  section("W157-03 · the agent approves the prepared piece with true identity; an old approval never survives an edit; a TC never approves spend")
  // (continues in the W157-02 world: Ann's piece prepared by Mia)
  as(U_MKT)
  const pid = camp?.asset?.id
  const early = await call(studio, "approveAsset", pid)
  check("W157-03 NEG · the PREPARER (an admin seat who could otherwise approve) cannot approve their own piece", early?.success === false && asset(pid)?.approval_status === "pending", early)
  const sub = await call(studio, "submitDelegatedMarketingAsset", pid)
  check("W157-03 POS · the preparer submits; the agent is notified", sub?.success === true && T("notifications").some((n) => n.user_id === U_A1 && n.type === "marketing.delegated.submitted" && n.entity_id === pid), { sub, n: T("notifications") })
  const self2 = await call(studio, "approveAsset", pid)
  check("W157-03 NEG · after submission the preparer still cannot approve (draft / approver separation)", self2?.success === false && asset(pid)?.approval_status === "pending", self2)
  as(U_A1)
  const annList = await call(studio, "getDelegatedMarketingWork")
  const annRow = (annList?.asPrincipal ?? []).find((r: any) => r.id === pid)
  check("W157-03 POS · the agent sees the piece with its true identity: privately 'Prepared by Mia Test', to customers 'From Ann Test'", annRow?.preparedBy === "Mia Test" && annRow?.publicAttribution === "From Ann Test" && annRow?.state === "submitted", annRow)
  const appr = await call(studio, "approveAsset", pid)
  const ap = asset(pid)
  check("W157-03 POS · the agent approves: approved, stamped at the submitted version, brand + fair-housing gates ran", appr?.success === true && ap?.approval_status === "approved" && ap?.metadata?.delegation?.state === "approved" && ap?.metadata?.approval?.fingerprint === ap?.metadata?.delegation?.version && G.__B.brandChecks >= 1, { appr, st: ap?.approval_status, gates: G.__B.brandChecks })
  as(U_MKT)
  const ed = await call(studio, "editDelegatedMarketingAsset", pid, { previewText: "Just listed on the north side. Price improved!" })
  const ae = asset(pid)
  check("W157-03 NEG · an edit after approval makes the old approval STALE: status back to pending, state draft", ed?.success === true && ed?.approvalsInvalidated === true && ae?.approval_status === "pending" && ae?.metadata?.delegation?.state === "draft", { ed, st: ae?.approval_status, state: ae?.metadata?.delegation?.state })
  as(U_A1)
  const reuse = await call(studio, "approveAsset", pid)
  const sched0 = await call(studio, "scheduleDelegatedMarketingPost", pid, { platform: "facebook", scheduledFor: iso(3600e3) })
  check("W157-03 NEG · the old approval cannot be used: approving the unsubmitted edit is refused and nothing can be queued", reuse?.success === false && sched0?.success === false && T("social_posts").length === 0 && asset(pid)?.approval_status === "pending", { reuse, sched0 })
  as(U_MKT); await call(studio, "submitDelegatedMarketingAsset", pid)
  as(U_A1)
  const appr2 = await call(studio, "approveAsset", pid)
  check("CONTROL · re-submitted, the agent's approval of the NEW version holds (the refusal above is the version rule)", appr2?.success === true && asset(pid)?.approval_status === "approved", appr2)
  // configurable review (D20): the tenant requires compliance review — the agent's approval alone no longer completes it
  as(U_BROKER)
  const pol = await call(registry, "setDelegatedMarketingReview", ["compliance"])
  as(U_MKT); await call(studio, "editDelegatedMarketingAsset", pid, { previewText: "Just listed — north side, tour Sunday." }); await call(studio, "submitDelegatedMarketingAsset", pid)
  as(U_A1)
  const a3 = await call(studio, "approveAsset", pid)
  check("W157-03 POS · D20 configurable review: with compliance review required, the agent's approval records but does not complete it", pol?.success === true && a3?.success === true && a3?.approved === false && (a3?.missingReviews ?? []).includes("compliance") && asset(pid)?.approval_status === "pending", { pol, a3 })
  as(U_TC)
  const tcA = await call(studio, "approveAsset", pid)
  check("W157-03 NEG · a TC with no assignment on this piece cannot satisfy the review", tcA?.success === false && asset(pid)?.approval_status === "pending", tcA)
  as(U_CO)
  const coA = await call(studio, "approveAsset", pid)
  check("W157-03 POS · the compliance officer's review completes it", coA?.success === true && coA?.approved === true && asset(pid)?.approval_status === "approved", coA)
  // spend: compliance / TC power over transaction documents is NOT a marketing spend right
  if (aa.loadMarketingApproverFacts && aa.decideMarketingApproval) {
    const scope = { brokerageId: B2, ownerUserId: U_A1, teamId: null, ownerLocationId: L1, ownerTeamIds: [T1], actsFor: null, contactId: C_A1, transactionId: null }
    G.__B.mem.tables.contacts.find((c: Row) => c.id === C_A1).tc_user_id = U_TC
    const tcFacts = await quiet(() => aa.loadMarketingApproverFacts(G.__B.service(), { userId: U_TC, brokerageId: B2, userType: "tc" }))
    const brFacts = await quiet(() => aa.loadMarketingApproverFacts(G.__B.service(), { userId: U_BROKER, brokerageId: B2, userType: "broker_owner" }))
    check("W157-03 NEG · an ASSIGNED TC (content approver for this contact) is refused SPEND authority", aa.decideMarketingApproval(tcFacts, scope, "content_brand").ok === true && aa.decideMarketingApproval(tcFacts, scope, "spend_publication").ok === false)
    check("CONTROL · the commerce admin over the office holds spend authority (the refusal is the rule, not a dead decider)", aa.decideMarketingApproval(brFacts, scope, "spend_publication").ok === true)
  } else check("W157-03 spend authority decider present", false, "approval-authority not loadable")

  // request edits / reject carry a reason the preparer sees; generated marketing passes the EXISTING fair-housing gate
  fresh(U_SOLO)
  await call(registry, "grantMarketingDelegation", { memberUserId: U_HELP, actsFor: "agent", principalUserId: U_SOLO, kinds: ["graphic"] })
  as(U_HELP)
  const fh = await call(studio, "createAsset", { forAgentUserId: U_SOLO, assetType: "graphic", assetName: "Bad copy", previewText: "Perfect for young couples, no kids please." })
  await call(studio, "submitDelegatedMarketingAsset", fh?.asset?.id)
  as(U_SOLO)
  const fhA = await call(studio, "approveAsset", fh?.asset?.id)
  check("W157-03 NEG · a delegated piece that fails the EXISTING fair-housing gate (runComplianceGate, real) cannot be approved", fhA?.success === false && /compliance/i.test(String(fhA?.error)) && asset(fh?.asset?.id)?.approval_status === "pending", fhA)
  const re = await call(studio, "requestDelegatedMarketingEdits", fh?.asset?.id, "Remove the familial-status language.")
  check("W157-03 POS · the agent requests edits with a reason; the preparer is told the reason", re?.success === true && asset(fh?.asset?.id)?.metadata?.delegation?.state === "changes_requested" && T("notifications").some((n) => n.user_id === U_HELP && /familial-status/.test(String(n.body))), re)
  const rj = await call(studio, "rejectAsset", fh?.asset?.id, "Not this one.")
  check("W157-03 POS · the agent rejects with a reason (approval_status rejected, reason kept for the preparer)", rj?.success === true && asset(fh?.asset?.id)?.approval_status === "rejected" && asset(fh?.asset?.id)?.metadata?.rejection_reason === "Not this one.", rj)
  as(U_HELP)
  const selfRej = await call(studio, "rejectAsset", fh?.asset?.id, "x")
  check("W157-03 NEG · the preparer cannot review their own piece", selfRej?.success === false, selfRej)

  // ═══ DRIVEN TESTS (directive line 243) — queue, stale grants, tenant moves ══════════════════════════════════════════════
  section("Driven · removed staff cannot publish a scheduled post; tenant cancellation leaks no draft; the cron checks at execution")
  // the solo agent adds PUBLISH (only the agent may), the helper queues an approved flyer, then the helper is removed
  fresh(U_SOLO)
  const gp = await call(registry, "grantMarketingDelegation", { memberUserId: U_HELP, actsFor: "agent", principalUserId: U_SOLO, ops: ["prepare", "edit", "submit", "publish"], kinds: ["graphic"] })
  as(U_HELP)
  const f2 = await call(studio, "createAsset", { forAgentUserId: U_SOLO, assetType: "graphic", assetName: "Flyer 2", previewText: "Cottage open Saturday.", assetUrl: "https://cdn.example.test/f2.png" })
  await call(studio, "submitDelegatedMarketingAsset", f2?.asset?.id)
  as(U_SOLO); const f2a = await call(studio, "approveAsset", f2?.asset?.id)
  as(U_HELP)
  const q1 = await call(studio, "scheduleDelegatedMarketingPost", f2?.asset?.id, { platform: "facebook", scheduledFor: iso(2 * 3600e3) })
  const post = T("social_posts").find((p) => p.id === q1?.postId)
  check("POS · with the agent's separate publish authorization the helper queues the approved flyer FOR the agent (grant + version named)", gp?.success === true && f2a?.success === true && q1?.success === true && post?.user_id === U_SOLO && post?.agent_id === AG_SOLO && post?.status === "scheduled" && post?.post_brief?.delegation_grant_id === gp?.grantId && typeof post?.post_brief?.delegation_version === "string", { gp, f2a, q1, post })
  const q1b = await call(studio, "scheduleDelegatedMarketingPost", f2?.asset?.id, { platform: "facebook", scheduledFor: iso(2 * 3600e3) })
  check("POS · queueing the same version to the same platform again returns the same post (no duplicate)", q1b?.success === true && q1b?.reused === true && T("social_posts").length === 1, q1b)
  check("POS · the agent's public attribution — not the helper's name — is what the post carries", !String(post?.content ?? "").includes("Hana") && asset(f2?.asset?.id)?.brand?.public_attribution === "From Sam Test")
  const svc = G.__B.service()
  const v0 = work.delegatedQueueVerdict ? await quiet(() => work.delegatedQueueVerdict(svc, post)) : null
  check("CONTROL · at execution, with the grant live and the version approved, the cron admits the post", v0?.verdict === "admitted", v0)
  // the staff seat is suspended (removed from service)
  G.__B.mem.tables.users.find((r: Row) => r.id === U_HELP).status = "suspended"
  const v1 = work.delegatedQueueVerdict ? await quiet(() => work.delegatedQueueVerdict(svc, post)) : null
  const pAfter = T("social_posts").find((p) => p.id === q1?.postId)
  check("NEG · REMOVED / SUSPENDED staff cannot publish a scheduled post: the cron returns it to the agent (draft + notice), never publishes", v1?.verdict === "returned" && pAfter?.status === "draft" && T("notifications").some((n) => n.user_id === U_SOLO && n.type === "marketing.delegated.returned"), { v1, status: pAfter?.status })
  // an unreadable check holds — never "nobody checked → publish"
  G.__B.mem.tables.users.find((r: Row) => r.id === U_HELP).status = "active"
  if (pAfter) pAfter.status = "scheduled"
  const held = memSupabase({ ...G.__B.mem.tables }, { refuse: { organization_members: "permission denied for table organization_members" } })
  const vH = work.delegatedQueueVerdict ? await quiet(() => work.delegatedQueueVerdict(held, post)) : null
  check("NEG · a refused grant read HOLDS the post (unverified, still scheduled) — fail closed", vH?.verdict === "unverified" && T("social_posts").find((p) => p.id === q1?.postId)?.status === "scheduled", vH)
  // the grant expires
  const memH = T("organization_members").find((m) => m.user_id === U_HELP)
  const live: Row = memH?.permissions?.marketing_agent_grants?.find((x: Row) => x.grant_id === gp?.grantId) ?? {}
  live.expires_at = iso(-60e3)
  const v2 = work.delegatedQueueVerdict ? await quiet(() => work.delegatedQueueVerdict(svc, post)) : null
  check("NEG · an EXPIRED grant returns the queued post to the agent", v2?.verdict === "returned" && /expired/.test(String(v2?.why)), v2)
  // revocation through the door sweeps the queue at once and keeps the evidence
  live.expires_at = null
  const pr = T("social_posts").find((p) => p.id === q1?.postId); if (pr) pr.status = "scheduled"
  as(U_SOLO)
  const rv = await call(registry, "revokeMarketingDelegation", { memberUserId: U_HELP, actsFor: "agent", grantId: gp?.grantId, reason: "helper left" })
  const ev = T("organization_members").find((m) => m.user_id === U_HELP)?.permissions?.marketing_agent_grants?.find((x: Row) => x.grant_id === gp?.grantId)
  check("NEG · revoking the grant returns its queued post to the agent immediately; the grant entry is KEPT with revoked_at / by / reason", rv?.success === true && rv?.returnedPosts === 1 && T("social_posts").find((p) => p.id === q1?.postId)?.status === "draft" && ev?.revoked_by === U_SOLO && ev?.revoke_reason === "helper left" && typeof ev?.revoked_at === "string", { rv, ev })
  as(U_HELP)
  const after = await call(studio, "editDelegatedMarketingAsset", f2?.asset?.id, { previewText: "still here?" })
  check("NEG · after revocation every write by the former helper is refused at the door", after?.success === false, after)
  // an edit after approval also returns a queued post (an old approval never rides an edit)
  fresh(U_SOLO)
  const gq = await call(registry, "grantMarketingDelegation", { memberUserId: U_HELP, actsFor: "agent", principalUserId: U_SOLO, ops: ["prepare", "edit", "submit", "publish"], kinds: ["graphic"] })
  as(U_HELP); const f3 = await call(studio, "createAsset", { forAgentUserId: U_SOLO, assetType: "graphic", assetName: "Flyer 3", previewText: "Open Sunday." }); await call(studio, "submitDelegatedMarketingAsset", f3?.asset?.id)
  as(U_SOLO); await call(studio, "approveAsset", f3?.asset?.id)
  const q3 = await call(studio, "scheduleDelegatedMarketingPost", f3?.asset?.id, { platform: "instagram", scheduledFor: iso(3600e3) })
  as(U_HELP); await call(studio, "editDelegatedMarketingAsset", f3?.asset?.id, { previewText: "Open Sunday and Monday." })
  check("NEG · an edit after the post was queued returns the post to the agent (the approved version is gone)", gq?.success === true && q3?.success === true && T("social_posts").find((p) => p.id === q3?.postId)?.status === "draft", T("social_posts"))
  // tenant cancellation / the agent leaves for another tenant: no draft leaks to the new owner, the old staff loses the agent
  fresh(U_SOLO)
  await call(registry, "grantMarketingDelegation", { memberUserId: U_HELP, actsFor: "agent", principalUserId: U_SOLO, kinds: ["graphic"] })
  as(U_HELP); const f4 = await call(studio, "createAsset", { forAgentUserId: U_SOLO, assetType: "graphic", assetName: "Draft before the move", previewText: "draft" })
  const solo = G.__B.mem.tables.users.find((r: Row) => r.id === U_SOLO); solo.brokerage_id = B3
  G.__B.mem.tables.agents.find((r: Row) => r.id === AG_SOLO).brokerage_id = B3
  const helperList = await call(studio, "getDelegatedMarketingWork")
  as(U_SOLO); const movedList = await call(studio, "getDelegatedMarketingWork")
  as(U_X); const xl = await call(studio, "getDelegatedMarketingWork")
  check("NEG · after the agent leaves the tenant the helper's grant is dead (no agent to prepare for, nothing listed)", f4?.success === true && (helperList?.canPrepareFor ?? []).length === 0 && (helperList?.asPreparer ?? []).length === 0, helperList)
  check("NEG · tenant cancellation does not leak drafts to another owner: the new tenant's seats see none of the old tenant's drafts", [...(movedList?.asPrincipal ?? []), ...(xl?.asPrincipal ?? []), ...(xl?.asPreparer ?? [])].length === 0 && asset(f4?.asset?.id)?.brokerage_id === B1, { movedList, xl })

  // ═══ SOURCE RULES (stripped source, positive controls) ═════════════════════════════════════════════════════════════════
  section("Source · the publisher cron asks the execution-time check BEFORE it publishes; one resolver, not a twin")
  const cron = stripComments(raw("app/api/cron/publish-social-posts/route.ts"))
  const iCheck = cron.indexOf("delegatedQueueVerdict(")
  const iPublish = cron.indexOf("publishToSocialPlatform(")
  check("the publisher cron calls delegatedQueueVerdict for each post before publishToSocialPlatform", iCheck > 0 && iPublish > 0 && iCheck < iPublish, { iCheck, iPublish })
  const spec = stripComments("// delegatedQueueVerdict(svc, post)\nawait publishToSocialPlatform(x)")
  check("POSITIVE CONTROL · a commented-out call does not count (stripped source)", spec.indexOf("delegatedQueueVerdict(") < 0)
  const aaSrc = stripComments(raw("lib/kernel/approval-authority.ts"))
  const resolvers = (stripComments(raw("lib/marketing/agent-delegated-work.ts")) + aaSrc).match(/export async function resolve\w*Grant\w*\(/g) ?? []
  check("ONE grant resolver (resolveAgentMarketingGrant, in the wave-155 delegation module) — no second resolver beside it", resolvers.length === 1 && /export async function resolveAgentMarketingGrant\(/.test(aaSrc), resolvers)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_B_FAIL" : "WAVE157_B_PASS")
  if (failed) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`BLIND SPOTS: in-memory database (SIMULATED) — row security, the live CHECKs and PostgREST JSON-path filters are modeled, not exercised;
  the publisher cron is source-checked + its delegatedQueueVerdict driven, not the whole route; checkBrandCompliance is a counted pass stub;
  the seat gate runs on the in-memory catalogue (its producer verdict is compared to a direct seatGate call, not to live numbers);
  covered artifact kinds = marketing_assets.asset_type minus qr; the queue covered is social_posts only (send / spend ops are recorded on the
  grant but no send or spend door consumes them in this lane); a grantor who later loses authority does not by itself end a grant.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
