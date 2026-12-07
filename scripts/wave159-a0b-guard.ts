#!/usr/bin/env tsx
/**
 * scripts/wave159-a0b-guard.ts — WAVE 159 · LANE 159A0b: the confirmed twelve (§7.1 items 1–5, 7–12), the secrets findings
 * (§7.2) and this lane's candidate rows.
 *
 * DRIVES THE REAL DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159A0B_ROOT (default: this
 * tree) so the same file run against the pre-wave tree (W159A0B_ROOT=<base>) shows each negative case ADMITTED there — the
 * driven negative control. The world: 2 tenants × 2 offices × 2 teams (the 159A0 world), plus a solo, a team-tier and a
 * no-tier tenant for the principal rule. Seats: tenant owner (a recorded leadership grant), office-1 broker, office-2 broker
 * admin, two team leads, three agents, compliance officer, isa, coordinator, vendor, contact, a broker with no brokerage,
 * platform staff — and the other tenant's owner, broker, lead, agent and compliance officer.
 *
 * Every changed door has a POSITIVE authorized call and a NEGATIVE cross-scope call, and the negative counts what it reached:
 * the model (lib/ai/models, lib/ai/generate), the provider/mailer (lib/providers/dispatch), the action ledger reservation
 * (lib/kernel/action-ledger ledgerSessionAction), the compliance ledger, the backend the door exists to reach, and every write
 * the in-memory database recorded. Case ids (A0B-nn) are the ledger's test-case column.
 *
 * SEAMS (counted; never a product edit; installed before any product module loads): server-only, next/cache, next/headers;
 * lib/supabase/server + lib/supabase/service (the in-memory client, a session seat); lib/teams/team-scope leadsAgentsTeam (a
 * fixture, as 159A0's guard); the model, dispatch, ledger-reservation and compliance-ledger seams; and, where a door's own
 * gate is what is under test, the backend behind it (named per section). A stub module re-exports the REAL file and replaces
 * only the names listed, so every other export is the product's own. SIMULATED: no live database, no row security, no CHECK
 * or FK. No clock, no random id is asserted: every id is fixed. Writes only to the in-memory database — nothing on disk.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0b-guard.ts
 * Red at base:  W159A0B_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0b-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159A0B_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 60)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__B = {
  mem: null as MemClient | null, seat: null as string | null, refuse: null as string | null,
  model: 0, dispatch: 0, ledger: [] as string[], compliance: 0, acm: [] as unknown[][], rcm: [] as unknown[][], acmStub: true,
  structure: 0, isa: 0, lifecycle: 0, activation: 0, reopen: 0, reconfirm: 0, search: 0, upload: [] as Row[], storage: [] as string[],
  heldItems: null as Row[] | null, promo: 0, advance: 0, advanced: [] as unknown[], reads: [] as string[],
}
const B = G.__B
/** The service client: the in-memory database, or the same client with ONE table refused (a refused read — CLAUDE.md §3). */
B.db = () => {
  const m = B.mem as MemClient
  const table = B.refuse as string | null
  if (!table) return m
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__B"
/** Stubs by RESOLVED FILE: each re-exports the real module and replaces only the names below (`__real` is the real module). */
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.db() }; export async function createServerClient(){ return ${S}.db() }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.db() }`,
  "lib/teams/team-scope.ts": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  // THE MODEL — counted; a provider is never reached.
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.model++; return { object: {} } }; export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.model++; return { data: null } }; export async function generateAIText(){ ${S}.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.model++; return { success: true, object: {} } }`,
  // THE PROVIDER / MAILER — counted; nothing leaves.
  "lib/providers/dispatch.ts": `export async function dispatchEmail(){ ${S}.dispatch++; return { ok: false, error: "fixture: no provider" } }; export async function dispatchSms(){ ${S}.dispatch++; return { ok: false, error: "fixture: no provider" } }`,
  // THE ACTION RESERVATION — counted and passed through (the action's own body runs; the ledger row is the real one's business).
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(spec, fn){ ${S}.ledger.push(String(spec?.action ?? "")); return await fn() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.compliance++; return { recorded: true } }`,
  // The send behind a client-message approval: recorded (and stubbed while the DOOR is under test; the real one runs for the pin).
  "lib/agents/agent-client-messages.ts": `import * as __real from ${JSON.stringify(realUrl("lib/agents/agent-client-messages.ts") + "?real=1")}; export async function approveClientMessage(...a){ ${S}.acm.push(a); return ${S}.acmStub ? { status: "sent", result: {} } : __real.approveClientMessage(...a) }; export async function rejectClientMessage(...a){ ${S}.rcm.push(a); return ${S}.acmStub ? { ok: true } : __real.rejectClientMessage(...a) }`,
  "lib/kernel/command-center.ts": `import * as __real from ${JSON.stringify(realUrl("lib/kernel/command-center.ts") + "?real=1")}; export async function loadHeldSendQueue(...a){ const items = ${S}.heldItems; return items ? { ok: true, items, totals: { listed: items.length, held: items.length, dueToExpire: 0, expired: 0 } } : __real.loadHeldSendQueue(...a) }`,
  "lib/commission/cda-correction.ts": `export async function reopenCdaForCorrection(){ ${S}.reopen++; return { ok: false, error: "fixture: correction reached" } }; export async function reconfirmCdaAgainstStatement(){ ${S}.reconfirm++; return { ok: false, error: "fixture: reconfirm reached" } }`,
  "lib/brokerage/get-default-commission-structure.ts": `export async function getDefaultCommissionStructure(){ ${S}.structure++; return { splitDecimal: 0.7 } }`,
  "lib/ai-isa/resolve-isa-settings.ts": `export async function resolveIsaSettings(){ ${S}.isa++; return { fixture: "isa policy" } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${S}.lifecycle++; return { success: false, error: "fixture: lifecycle reached" } }`,
  "lib/listings/listing-activation-gate.ts": `export async function assertListingActivationAllowed(){ ${S}.activation++; return { allowed: false, reason: "fixture: activation gate reached", refusals: [] } }`,
  "lib/listings/listing-compliance-loop.ts": `export async function runListingComplianceLoop(){ return { ok: true } }`,
  "lib/buyer-search/search-engine.ts": `export async function searchPropertiesCore(p){ ${S}.search++; ${S}.searchTenant = p?.brokerageId ?? "absent"; return { success: false, error: "fixture: search reached" } }`,
  "lib/voice/elevenlabs-tts.ts": `export async function synthesizeSpeech(){ return { success: true, audioBuffer: Buffer.from("fixture-audio") } }`,
  // A0B-23: the paid promo render behind cut_promo, and the stage engine behind kernel_resolve — counted, never run.
  "lib/video/listing-promo-reactor.ts": `export async function dispatchListingPromoVideo(){ ${S}.promo++; return { ok: true, status: "queued" } }`,
  "lib/transactions/stage-progression.ts": `export async function advanceStage(p){ ${S}.advance++; ${S}.advanced.push(p?.transactionId ?? null); return { success: true, newStage: p?.targetStage ?? null } }`,
  "lib/storage/buckets.ts": `export async function uploadBufferToBucket(p){ ${S}.upload.push({ bucket: p.bucket, path: p.path, signedTtlSeconds: p.signedTtlSeconds, public: p.public }); return { ok: true, url: "https://signed.example/storage/v1/object/sign/" + p.bucket + "/" + p.path + "?token=fixture" } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.includes("?real=1")) return next(spec, ctx)
    const r = next(spec.startsWith("@/") ? realUrl(spec.slice(2)) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
delete process.env.ELEVENLABS_API_KEY
delete process.env.ADMIN_MAINTENANCE_KEY
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }

// ── the world ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BS = id("1", 3), BN = id("1", 4), BT = id("1", 5)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3), TB2 = id("3", 4), TT1 = id("3", 5)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9), U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12)
const U_VENA = id("a", 13), U_CONA = id("a", 14), U_NOBRK = id("a", 20), U_STAFF = id("a", 21)
const U_OWNB = id("b", 1), U_BRKB1 = id("b", 2), U_LEADB1 = id("b", 3), U_AGB1 = id("b", 4), U_COB = id("b", 5)
const U_S_AG = id("5", 1), U_S_CON = id("5", 2), U_S_VEN = id("5", 3), U_N_AG = id("5", 4), U_T_LEAD = id("5", 5), U_T_AG = id("5", 6)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6)
const AGB1 = id("c", 7), AGB_L1 = id("c", 8)
const DA1 = id("d", 1), DA2 = id("d", 2), DB1 = id("d", 7)
const C_A1 = id("e", 1), C_A2 = id("e", 2), C_A3 = id("e", 3), C_B1 = id("e", 4), C_A_NONE = id("e", 5)
const M_A1 = id("6", 1), M_A2 = id("6", 2), M_B1 = id("6", 3), M_A1R = id("6", 4)
const H_A1 = id("7", 1), H_A2 = id("7", 2), H_NONE = id("7", 3)
const DOC_A1 = id("8", 1), DOC_A2 = id("8", 2), DOC_B1 = id("8", 3)
const V_A = id("9", 11), V_LA = id("9", 12), V_B = id("9", 13), R_A = id("9", 21), R_B = id("9", 22)
const EM_A1 = id("f", 1), EM_A2 = id("f", 2), EM_B1 = id("f", 3), NL_A2 = id("f", 4)
const L_A1 = id("4", 1), L_A2 = id("4", 2), L_B1 = id("4", 3), O_A1 = id("4", 11), O_A2 = id("4", 12), O_B1 = id("4", 13)
const PLA_A1 = id("4", 21), PLA_A2 = id("4", 22), PLA_B1 = id("4", 23), TT_A1 = id("4", 31), TT_A2 = id("4", 32)
const P_A1 = id("4", 41), P_A_NOC = id("4", 42), P_B1 = id("4", 43), GS_A = id("4", 51), GAP_A1 = id("4", 61)
const SIG_A1 = id("4", 71), SIG_A2 = id("4", 72), SIG_B1 = id("4", 73), SEQ_A = id("4", 81), REC_A = id("4", 91)
const SMTP_SECRET = "fixture-smtp-SECRET-7731", CRM_SECRET = "fixture-crm-SECRET-4402"
const T0 = "2026-11-30T12:00:00.000Z"

function world(): MemClient {
  const usr = (uid: string, b: string | null, t: string, location_id: string | null = null, team_id: string | null = null, platform_role: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role, location_id, team_id, first_name: `F${uid.slice(-2)}`, last_name: "Fixture", email: `u${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const deal = (did: string, b: string, agent_id: string | null): Row => ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null })
  const contact = (cid: string, b: string, agent_id: string | null, location_id: string | null, team_id: string | null, first: string): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, location_id, team_id, first_name: first, last_name: "Client", email: `${first.toLowerCase()}@example.test`, phone: "+15550000000", contact_user_id: null, deleted_at: null, created_at: T0 })
  const msg = (mid: string, b: string, contactId: string): Row =>
    ({ id: mid, brokerage_id: b, status: "proposed", channel: "portal", recipient_contact_id: contactId, recipient_lead_id: null, entity_type: "contact", entity_id: contactId, audience: "client", agent_kind: "sphere_of_influence", subject: "Update", body: "Hello from your agent.", created_at: T0 })
  return memSupabase({
    brokerages: [
      { id: BA, plan_tier: "multi_location", name: "Alder Realty" }, { id: BB, plan_tier: "multi_location", name: "Birch Homes" },
      { id: BS, plan_tier: "solo_agent", name: "Solo Shop" }, { id: BN, plan_tier: null, name: "No Tier" }, { id: BT, plan_tier: "team", name: "Team Shop" },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null }, { id: LB2, brokerage_id: BB, status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: U_LEADB1, deleted_at: null }, { id: TB2, brokerage_id: BB, location_id: LB2, team_lead_id: null, deleted_at: null },
      { id: TT1, brokerage_id: BT, location_id: null, team_lead_id: U_T_LEAD, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2),
      usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"), usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2),
      usr(U_AGA3, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"), usr(U_ISAA, BA, "isa"), usr(U_TCA, BA, "tc"), usr(U_VENA, BA, "vendor"), usr(U_CONA, BA, "contact"),
      usr(U_NOBRK, null, "broker"), usr(U_STAFF, BA, "admin", null, null, "superadmin"),
      usr(U_OWNB, BB, "broker_owner"), usr(U_BRKB1, BB, "broker", LB1), usr(U_LEADB1, BB, "team_lead"), usr(U_AGB1, BB, "agent", LB1, TB1), usr(U_COB, BB, "compliance_officer"),
      usr(U_S_AG, BS, "agent"), usr(U_S_CON, BS, "contact"), usr(U_S_VEN, BS, "vendor"), usr(U_N_AG, BN, "agent"), usr(U_T_LEAD, BT, "team_lead"), usr(U_T_AG, BT, "agent"),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2),
      ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1), ag(AGB_L1, U_LEADB1, BB, TB1, LB1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], activities: [], notifications: [],
    transactions: [deal(DA1, BA, AGA1), deal(DA2, BA, AGA2), deal(DB1, BB, AGB1)],
    contacts: [
      contact(C_A1, BA, AGA1, LA1, TA1, "Ann"), contact(C_A2, BA, AGA2, LA2, TA2, "Bob"), contact(C_A3, BA, AGA3, LA1, null, "Cal"),
      contact(C_A_NONE, BA, null, null, null, "Dee"), contact(C_B1, BB, AGB1, LB1, TB1, "Eve"),
    ],
    agent_client_messages: [msg(M_A1, BA, C_A1), msg(M_A2, BA, C_A2), msg(M_B1, BB, C_B1), msg(M_A1R, BA, C_A1)],
    agent_action_ledger: [
      { id: H_A1, brokerage_id: BA, action: "comms.decision.wait", status: "pending", detail: { held_send: { params: { contactId: C_A1 } } }, created_at: T0 },
      { id: H_A2, brokerage_id: BA, action: "comms.decision.wait", status: "pending", detail: { held_send: { params: { contactId: C_A2 } } }, created_at: T0 },
    ],
    transaction_documents: [
      { id: DOC_A1, brokerage_id: BA, transaction_id: DA1, doc_type: "inspection_report" }, { id: DOC_A2, brokerage_id: BA, transaction_id: DA2, doc_type: "inspection_report" },
      { id: DOC_B1, brokerage_id: BB, transaction_id: DB1, doc_type: "inspection_report" },
    ],
    closing_disclosure_agreement: [],
    vendors: [
      { id: V_A, brokerage_id: BA, category: "inspector", name: "Inspect A", user_id: U_VENA }, { id: V_LA, brokerage_id: BA, category: "lender", name: "Lend A", user_id: null },
      { id: V_B, brokerage_id: BB, category: "inspector", name: "Inspect B", user_id: null },
    ],
    vendor_reviews: [
      { id: R_A, brokerage_id: BA, vendor_id: V_A, moderation_status: "published", flag_count: 0 }, { id: R_B, brokerage_id: BB, vendor_id: V_B, moderation_status: "published", flag_count: 0 },
    ],
    vendor_review_flags: [],
    email_campaigns: [
      { id: EM_A1, brokerage_id: BA, agent_id: AGA1, campaign_name: "A1", subject_line: "s", status: "draft", approval_status: "pending", created_at: "2026-11-30T10:00:00.000Z", updated_at: T0 },
      { id: EM_A2, brokerage_id: BA, agent_id: AGA2, campaign_name: "A2", subject_line: "s", status: "draft", approval_status: "pending", created_at: "2026-11-30T11:00:00.000Z", updated_at: T0 },
      { id: EM_B1, brokerage_id: BB, agent_id: AGB1, campaign_name: "B1", subject_line: "s", status: "draft", approval_status: "pending", created_at: T0, updated_at: T0 },
    ],
    newsletter_campaigns: [{ id: NL_A2, brokerage_id: BA, agent_id: AGA2, campaign_name: "N", subject_line: "s", status: "draft", approval_status: "pending_review", created_at: T0 }],
    listings: [
      { id: L_A1, brokerage_id: BA, agent_id: AGA1, address: "1 Alder Way", seller_contact_id: C_A1, status: "active", list_price: 500000 },
      { id: L_A2, brokerage_id: BA, agent_id: AGA2, address: "2 Alder Way", seller_contact_id: C_A2, status: "active", list_price: 600000 },
      { id: L_B1, brokerage_id: BB, agent_id: AGB1, address: "9 Birch St", seller_contact_id: C_B1, status: "active", list_price: 700000 },
    ],
    offers: [
      { id: O_A1, brokerage_id: BA, listing_id: L_A1, agent_id: AGA1, status: "submitted", offer_type: "purchase", offer_price: 490000, seller_viewed_at: null },
      { id: O_A2, brokerage_id: BA, listing_id: L_A2, agent_id: AGA2, status: "submitted", offer_type: "purchase", offer_price: 590000, seller_viewed_at: null },
      { id: O_B1, brokerage_id: BB, listing_id: L_B1, agent_id: AGB1, status: "submitted", offer_type: "purchase", offer_price: 690000, seller_viewed_at: null },
    ],
    predictive_listing_actions: [
      { id: PLA_A1, brokerage_id: BA, agent_id: AGA1, status: "pending_review" }, { id: PLA_A2, brokerage_id: BA, agent_id: AGA2, status: "pending_review" },
      { id: PLA_B1, brokerage_id: BB, agent_id: AGB1, status: "pending_review" },
    ],
    transaction_tasks: [{ id: TT_A1, brokerage_id: BA, transaction_id: DA1, status: "pending" }, { id: TT_A2, brokerage_id: BA, transaction_id: DA2, status: "pending" }],
    unified_lead_profile: [
      { id: P_A1, brokerage_id: BA, contact_id: C_A1, lead_status: "new" }, { id: P_A_NOC, brokerage_id: BA, contact_id: null, lead_status: "new" },
      { id: P_B1, brokerage_id: BB, contact_id: C_B1, lead_status: "new" },
    ],
    global_settings: [{ id: GS_A, brokerage_id: BA, app_name: "Alder Realty", smtp_host: "smtp.example.test", smtp_password: SMTP_SECRET, ghl_api_key: CRM_SECRET }],
    income_forecast_gap_analysis: [{ id: GAP_A1, agent_id: AGA1, ytd_gci_cents: 12_345_600, annual_goal_cents: 30_000_000, projected_year_end_cents: 20_000_000, gap_to_goal_cents: 10_000_000, weighted_30_cents: 1_000_000, computed_at: T0 }],
    income_gap_recommended_actions: [],
  }, { uuidIds: true })
}
/** A fresh database with the session, rpc and storage seams; counters reset. */
function fresh(): MemClient {
  const m = world() as any
  m.auth = { getUser: async () => ({ data: { user: B.seat ? { id: B.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) }
  m.rpc = async () => ({ data: null, error: { message: "rpc not available (fixture)", code: "PGRST202" } })
  const bucket = (b: string) => ({
    upload: async (p: string) => { B.storage.push(`upload ${b}/${p}`); return { data: { path: p }, error: null } },
    getPublicUrl: (p: string) => { B.storage.push(`getPublicUrl ${b}/${p}`); return { data: { publicUrl: `https://public.example/${b}/${p}` } } },
    createSignedUrl: async (p: string) => { B.storage.push(`createSignedUrl ${b}/${p}`); return { data: { signedUrl: `https://signed.example/${b}/${p}?token=f` }, error: null } },
  })
  m.storage = { from: bucket, getBucket: async (b: string) => ({ data: { id: b, public: false }, error: null }) }
  B.mem = m; B.refuse = null; B.model = 0; B.dispatch = 0; B.ledger = []; B.compliance = 0; B.acm = []; B.rcm = []; B.acmStub = true
  B.structure = 0; B.isa = 0; B.lifecycle = 0; B.activation = 0; B.reopen = 0; B.reconfirm = 0; B.search = 0; B.upload = []; B.storage = []; B.heldItems = null
  B.promo = 0; B.advance = 0; B.advanced = []; B.reads = []
  return m as MemClient
}
const T = (t: string): Row[] => ((B.mem as MemClient).tables[t] ?? []) as Row[]
const row = (t: string, rid: string): Row | undefined => T(t).find((r) => r.id === rid)
const wrote = (table?: string) => (B.mem as MemClient).writes.filter((w) => (!table || w.table === table) && w.matched > 0).length
const svc = () => B.db()
/** Run a door as a session seat (null = nobody); never throws. */
async function as<R>(seat: string | null, f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  B.seat = seat
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
const refused = (x: { r: any; threw: string | null }) => !!x.threw || x.r === null || x.r === false || x.r?.success === false || x.r?.ok === false
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

async function main() {
  console.log(`\nwave159-a0b-guard — the confirmed twelve, the secrets, the candidate rows (modules from ${AT_BASE ? ROOT : "this tree"})`)

  // ═══ A0B-01 / 02 / 03 — §7.1 item 1: cross-tenant approve-and-send ════════════════════════════════════════════════════════
  section("A0B-01..03 · §7.1 item 1 — the client-message and held-send decisions (app/actions/command-center.ts → lib/agents/agent-client-messages.ts)")
  {
    const CC = await load("app/actions/command-center.ts")
    check("command-center loads", !CC.__err, CC.__err)
    const approve = (queue: string, actionId: string) => CC.approveAgentAction({ queue, actionId })
    const reject = (queue: string, actionId: string) => CC.rejectAgentAction({ queue, actionId })
    fresh(); let x = await as(U_OWNA, () => approve("client_message", M_B1))
    check("A0B-02a NEG (cross-tenant) — tenant A's owner approving tenant B's client message is refused, and the send, the claim and the compliance ledger are never reached",
      refused(x) && B.acm.length === 0 && B.compliance === 0 && row("agent_client_messages", M_B1)?.status === "proposed", { x, acm: B.acm.length, compliance: B.compliance })
    fresh(); x = await as(U_BRKA1, () => approve("client_message", M_A2))
    check("A0B-02b NEG (cross-office) — the office-1 broker approving a message to an office-2 agent's client is refused before the send (0 sends, 0 ledger rows)",
      refused(x) && B.acm.length === 0 && B.compliance === 0 && /office outside your assignment/.test(String(x.r && (x.r as any).error)), { x, acm: B.acm.length })
    fresh(); x = await as(U_BRKA1, () => approve("client_message", M_A1))
    check("A0B-02c POS — the office-1 broker approves a message to an office-1 agent's client: the send is reached once, PINNED to the session tenant",
      !refused(x) && B.acm.length === 1 && JSON.stringify(B.acm[0]?.[5]) === JSON.stringify({ brokerageId: BA }), { x, acm: B.acm.map((a) => a[5]) })
    fresh(); x = await as(U_OWNA, () => approve("client_message", M_A2))
    check("A0B-02d POS — the tenant owner (leadership grant) approves the office-2 message", !refused(x) && B.acm.length === 1, x)
    fresh(); x = await as(U_BRKA1, () => reject("client_message", M_A2))
    check("A0B-02e NEG — the office-1 broker's REJECT of the office-2 message is refused before the ledger row and the reject", refused(x) && B.rcm.length === 0 && B.compliance === 0, { x, rcm: B.rcm.length })
    fresh(); x = await as(U_NOBRK, () => approve("client_message", M_A1))
    check("A0B-02f NEG — a broker with NO brokerage approves nothing (fail closed — it skipped every tenant check before)", refused(x) && B.acm.length === 0, x)
    fresh(); x = await as(U_AGA1, () => approve("client_message", M_A1))
    check("A0B-02g NEG — an agent seat is not an approver here (unchanged rule)", refused(x) && B.acm.length === 0, x)

    // A0B-01 — the floor: the real claim, pinned.
    const ACM = await load("lib/agents/agent-client-messages.ts")
    const realApprove = fn(ACM, "approveClientMessage"), realReject = fn(ACM, "rejectClientMessage")
    fresh(); B.acmStub = false
    let y = await as(U_OWNA, () => realApprove(M_B1, U_OWNA, undefined, svc(), undefined, { brokerageId: BA }))
    check("A0B-01a NEG — approveClientMessage pinned to tenant A claims NOTHING of tenant B's message (no write, no send, still proposed)",
      (y.r as any)?.status === "failed" && row("agent_client_messages", M_B1)?.status === "proposed" && wrote("agent_client_messages") === 0 && B.dispatch === 0, { y, status: row("agent_client_messages", M_B1)?.status, writes: wrote("agent_client_messages") })
    y = await as(U_OWNA, () => realApprove(M_A1, U_OWNA, undefined, svc(), undefined, { brokerageId: "" }))
    check("A0B-01b NEG — a pin with no tenant claims nothing", (y.r as any)?.status === "failed" && row("agent_client_messages", M_A1)?.status === "proposed", y)
    y = await as(U_OWNA, () => realReject(M_B1, U_OWNA, svc(), undefined, { brokerageId: BA }))
    check("A0B-01c NEG — rejectClientMessage pinned to tenant A rejects nothing of tenant B's", (y.r as any)?.ok === false && row("agent_client_messages", M_B1)?.status === "proposed", { y, status: row("agent_client_messages", M_B1)?.status })
    y = await as(U_OWNA, () => realReject(M_A1R, U_OWNA, svc(), undefined, { brokerageId: BA }))
    check("A0B-01d POS — the same pin rejects tenant A's own message", (y.r as any)?.ok === true && row("agent_client_messages", M_A1R)?.status === "rejected", { y, status: row("agent_client_messages", M_A1R)?.status })

    // A0B-03 — the held send.
    fresh(); x = await as(U_BRKA1, () => approve("held_send", H_A2))
    check("A0B-03a NEG — the office-1 broker releasing a held message to an office-2 agent's client is refused before the ledger reservation and the dispatch",
      refused(x) && B.ledger.length === 0 && B.dispatch === 0, { x, ledger: B.ledger, dispatch: B.dispatch })
    fresh(); x = await as(U_BRKA1, () => approve("held_send", H_A1))
    check("A0B-03b POS — the office-1 broker's release of the office-1 hold reaches the ledger reservation", B.ledger.length >= 1, { x, ledger: B.ledger })
    const held = [
      { id: H_A1, status: "held", actionInput: { recipient_contact_id: C_A1, agent_kind: null } },
      { id: H_A2, status: "held", actionInput: { recipient_contact_id: C_A2, agent_kind: null } },
      { id: H_NONE, status: "held", actionInput: { agent_kind: null } },
    ]
    fresh(); B.heldItems = held; const pb = await as(U_BRKA1, () => CC.listHeldSendPageAction({ offset: 0 }))
    fresh(); B.heldItems = held; const po = await as(U_OWNA, () => CC.listHeldSendPageAction({ offset: 0 }))
    const ids = (p: any) => ((p?.r?.items ?? []) as Row[]).map((i) => i.id).sort()
    check("A0B-03c NEG (candidate row listHeldSendPageAction :310) — the office-1 broker's page holds ONLY the office-1 client's hold (not office 2's, not the hold that names no client), and its totals count what it holds",
      JSON.stringify(ids(pb)) === JSON.stringify([H_A1]) && (pb.r as any)?.totals?.listed === 1, { got: ids(pb), totals: (pb.r as any)?.totals })
    check("A0B-03d POS — the tenant owner's page holds all three", ids(po).length === 3, ids(po))
  }

  // ═══ A0B-04 — §7.1 item 2: cross-tenant payout hold ═════════════════════════════════════════════════════════════════════
  section("A0B-04 · §7.1 item 2 — holdCdaForStatementDocument reads the document only inside the session tenant and the admitted deal")
  {
    const CDA = await load("lib/commission/cda-correction.ts")
    const hold = fn(CDA, "holdCdaForStatementDocument")
    check("holdCdaForStatementDocument loads", !!hold, CDA.__err)
    if (hold) {
      fresh(); const a = await as(U_AGA1, () => hold(svc(), { documentId: DOC_B1, source: "cda_final_statement_attach", actedBy: U_AGA1, scope: { brokerageId: BA, transactionId: DA1 } }))
      check("A0B-04a NEG (cross-tenant) — tenant B's settlement document named from tenant A's desk is NOT READ: 'no_document', nothing written",
        (a.r as any)?.ok === true && (a.r as any)?.outcome === "no_document" && wrote() === 0, { a, writes: wrote() })
      fresh(); const b = await as(U_AGA1, () => hold(svc(), { documentId: DOC_A2, source: "cda_final_statement_attach", actedBy: U_AGA1, scope: { brokerageId: BA, transactionId: DA1 } }))
      check("A0B-04b NEG (cross-deal) — a document of ANOTHER deal of the same tenant is not read from this deal's desk", (b.r as any)?.outcome === "no_document", b)
      fresh(); const c = await as(U_AGA1, () => hold(svc(), { documentId: DOC_A1, source: "cda_final_statement_attach", actedBy: U_AGA1, scope: { brokerageId: BA, transactionId: DA1 } }))
      check("A0B-04c POS — the deal's own document IS read (an inspection report is 'not_a_statement' — read, judged, nothing held)", (c.r as any)?.outcome === "not_a_statement", c)
      fresh(); const d = await as(U_AGA1, () => hold(svc(), { documentId: DOC_A1, source: "x", actedBy: U_AGA1, scope: { brokerageId: "" } }))
      check("A0B-04d NEG — a scope with no tenant reads nothing", (d.r as any)?.ok === false, d)
    }
    const portal = stripComments(raw("app/actions/cda-portal.ts"))
    check("A0B-04e — the desk's final-statement attach (uploadFinalCdAction) passes the SESSION tenant and the ADMITTED deal as the scope",
      /holdCdaForStatementDocument\(svcFor\(\) as never, \{[^}]*?scope:\s*\{\s*brokerageId:\s*auth\.brokerageId,\s*transactionId:\s*cdaDesk\.transactionId\s*\}/.test(portal), "scope not passed")
    check("POSITIVE CONTROL — the finder recognises the base call (no scope) as missing it", !/holdCdaForStatementDocument\(svcFor\(\) as never, \{[^}]*?scope:/.test(`const held = await holdCdaForStatementDocument(svcFor() as never, { documentId: input.documentId, source: "cda_final_statement_attach", actedBy: auth.userId })`))
  }

  // ═══ A0B-22 — candidate rows requestCdaCorrectionAction (:1296) / reconfirmCdaAgainstStatementAction (:2624) ═════════════════
  section("A0B-22 · candidate rows — the CDA desk's correction and re-confirm doors ask the OFFICE-AWARE deal desk (159A0) before the body")
  {
    const CP = await load("app/actions/cda-portal.ts")
    check("cda-portal loads", !CP.__err, CP.__err)
    fresh(); let x = await as(U_BRKA1, () => CP.requestCdaCorrectionAction({ transactionId: DA2, reason: "wrong split" }))
    check("A0B-22a NEG (cross-office) — the office-1 broker reopening an office-2 deal's CDA is refused at the desk; the correction body is never reached", refused(x) && B.reopen === 0 && /not_on_deal_desk/.test(String((x.r as any)?.error)), { x, reopen: B.reopen })
    fresh(); x = await as(U_BRKA1, () => CP.requestCdaCorrectionAction({ transactionId: DA1, reason: "wrong split" }))
    check("A0B-22b POS — the office-1 broker on an office-1 deal reaches the correction", B.reopen === 1, { x, reopen: B.reopen })
    fresh(); x = await as(U_BRKA1, () => CP.reconfirmCdaAgainstStatementAction({ transactionId: DA2, documentId: DOC_A2 }))
    check("A0B-22c NEG (cross-office) — the office-1 broker re-confirming an office-2 deal's CDA is refused at the desk; the re-confirm is never reached", refused(x) && B.reconfirm === 0, { x, reconfirm: B.reconfirm })
    fresh(); x = await as(U_BRKA2, () => CP.reconfirmCdaAgainstStatementAction({ transactionId: DA2, documentId: DOC_A2 }))
    check("A0B-22d POS — the office-2 broker admin on the office-2 deal reaches the re-confirm", B.reconfirm === 1, { x, reconfirm: B.reconfirm })
    fresh(); x = await as(U_OWNA, () => CP.requestCdaCorrectionAction({ transactionId: DB1, reason: "x" }))
    check("A0B-22e NEG (cross-tenant) — another tenant's deal is not on this desk", refused(x) && B.reopen === 0, x)
  }

  // ═══ A0B-05 — §7.1 item 3: cross-tenant review flag ═════════════════════════════════════════════════════════════════════
  section("A0B-05 · §7.1 item 3 — flagVendorReview flags only a review of the caller's own brokerage")
  {
    const VM = await load("app/actions/vendor-marketplace.ts")
    check("vendor-marketplace loads", !VM.__err, VM.__err)
    fresh(); let x = await as(U_AGA1, () => VM.flagVendorReview(R_B, "fake"))
    check("A0B-05a NEG (cross-tenant) — a tenant-A agent flagging tenant B's review is refused: no flag row, the review unchanged, no ledger reservation",
      refused(x) && T("vendor_review_flags").length === 0 && row("vendor_reviews", R_B)?.moderation_status === "published" && wrote("vendor_reviews") === 0 && B.ledger.length === 0, { x, flags: T("vendor_review_flags").length, ledger: B.ledger })
    fresh(); x = await as(U_AGA1, () => VM.flagVendorReview(R_A, "fake"))
    check("A0B-05b POS — the same agent flags their own tenant's review (one flag row, stamped with their tenant)",
      !refused(x) && T("vendor_review_flags").length === 1 && T("vendor_review_flags")[0]?.brokerage_id === BA, { x, flags: T("vendor_review_flags") })
    fresh(); x = await as(U_NOBRK, () => VM.flagVendorReview(R_A, "fake"))
    check("A0B-05c NEG — a seat with no brokerage flags nothing (fail closed)", refused(x) && T("vendor_review_flags").length === 0, x)
  }

  // ═══ A0B-06 / 07 — §7.1 items 4, 5: the two reads ═══════════════════════════════════════════════════════════════════════
  section("A0B-06 · §7.1 item 4 — calculateAgentBilling: the session tenant, and reach over the agent, before the commission structure")
  {
    const MP = await load("app/actions/multi-persona.ts")
    check("multi-persona loads", !MP.__err, MP.__err)
    const bill = (agentId: string, brokerageId: string) => MP.calculateAgentBilling({ agentId, brokerageId, billingPeriodStart: "2026-01-01", billingPeriodEnd: "2026-12-31" })
    fresh(); let x = await as(null, () => bill(AGA1, BA))
    check("A0B-06a NEG — with NO session the structure is never read (0 reads)", refused(x) && B.structure === 0, { x, structure: B.structure })
    fresh(); x = await as(U_OWNA, () => bill(AGB1, BB))
    check("A0B-06b NEG (cross-tenant) — tenant A's owner naming tenant B's agent and brokerage is refused (0 reads)", refused(x) && B.structure === 0, { x, structure: B.structure })
    fresh(); x = await as(U_AGA2, () => bill(AGA1, BA))
    check("A0B-06c NEG — another agent of the same tenant cannot read this agent's split (0 reads)", refused(x) && B.structure === 0, { x, structure: B.structure })
    fresh(); x = await as(U_BRKA1, () => bill(AGA2, BA))
    check("A0B-06d NEG (cross-office) — the office-1 broker cannot read an office-2 agent's billing", refused(x) && B.structure === 0, x)
    fresh(); const own = await as(U_AGA1, () => bill(AGA1, BA)); const s1 = B.structure
    fresh(); const lead = await as(U_LEADA1, () => bill(AGA1, BA)); const s2 = B.structure
    fresh(); const brk = await as(U_BRKA1, () => bill(AGA1, BA)); const s3 = B.structure
    check("A0B-06e POS — the agent themself, their team lead and their office's broker each read it (structure read once each; the tenant is the session's)",
      !refused(own) && !refused(lead) && !refused(brk) && s1 === 1 && s2 === 1 && s3 === 1 && (own.r as any)?.brokerageId === BA, { own, lead: lead.threw, brk: brk.threw, s1, s2, s3 })
  }
  section("A0B-07 · §7.1 item 5 — getAIISASettings: the session's own tenant (or platform staff), before the policy resolution")
  {
    const IS = await load("app/actions/ai-isa-settings.ts")
    check("ai-isa-settings loads", !IS.__err, IS.__err)
    fresh(); let x = await as(null, () => IS.getAIISASettings(BA))
    check("A0B-07a NEG — no session: refused, the policy is never resolved", refused(x) && B.isa === 0, { x, isa: B.isa })
    fresh(); x = await as(U_OWNA, () => IS.getAIISASettings(BB))
    check("A0B-07b NEG (cross-tenant) — tenant A's owner asking for tenant B's ISA policy is refused (0 resolutions)", refused(x) && B.isa === 0, { x, isa: B.isa })
    fresh(); x = await as(U_AGA1, () => IS.getAIISASettings(BA))
    check("A0B-07c POS — a seat of the tenant reads its own tenant's policy (the three ISA pages pass their session brokerage)", !refused(x) && B.isa === 1, { x, isa: B.isa })
    fresh(); x = await as(U_STAFF, () => IS.getAIISASettings(BB))
    check("A0B-07d POS — platform staff (the superadmin identity) read any tenant's policy", !refused(x) && B.isa === 1, { x, isa: B.isa })
  }

  // ═══ A0B-08 / 09 — multi-persona candidate rows ═══════════════════════════════════════════════════════════════════════════
  section("A0B-08/09 · candidate rows — assignLenderToTransaction (:264) and saveClientJourneyPreferences (:1214)")
  {
    const MP = await load("app/actions/multi-persona.ts")
    const assign = (tx: string) => MP.assignLenderToTransaction({ transactionId: tx, vendorId: V_LA })
    fresh(); let x = await as(U_AGA2, () => assign(DA1))
    check("A0B-08a NEG — an agent attaching a lender to a COLLEAGUE's deal is refused before the ledger reservation and every write", refused(x) && B.ledger.length === 0 && wrote() === 0, { x, ledger: B.ledger, writes: wrote() })
    fresh(); x = await as(U_BRKA1, () => assign(DA2))
    check("A0B-08b NEG (cross-office) — the office-1 broker on an office-2 deal is refused", refused(x) && B.ledger.length === 0, x)
    fresh(); x = await as(U_VENA, () => assign(DA1))
    check("A0B-08c NEG — a vendor seat is refused", refused(x) && B.ledger.length === 0, x)
    fresh(); x = await as(U_OWNA, () => assign(DB1))
    check("A0B-08d NEG (cross-tenant) — another tenant's deal is not found", refused(x) && B.ledger.length === 0, x)
    fresh(); x = await as(U_AGA1, () => assign(DA1))
    check("A0B-08e POS — the deal's own agent reaches the reservation (the desk admits them)", B.ledger.includes("transaction.lender.assign"), { x, ledger: B.ledger })
    const save = (cid: string) => MP.saveClientJourneyPreferences({ contactId: cid, mustHaveFeatures: ["garage"] })
    fresh(); x = await as(U_AGA2, () => save(C_A1))
    check("A0B-09a NEG — another agent of the tenant writing a client's journey preferences is refused before the reservation and the write", refused(x) && B.ledger.length === 0 && wrote() === 0, { x, ledger: B.ledger })
    fresh(); x = await as(U_BRKA1, () => save(C_A2))
    check("A0B-09b NEG (cross-office) — the office-1 broker on an office-2 client is refused", refused(x) && B.ledger.length === 0, x)
    fresh(); x = await as(U_AGA1, () => save(C_A1))
    check("A0B-09c POS — the contact's own agent reaches the reservation", B.ledger.includes("portal.journey_preferences.save"), { x, ledger: B.ledger })
  }

  // ═══ A0B-10 / 11 — §7.1 items 7, 8: the approvals queue ═══════════════════════════════════════════════════════════════════
  section("A0B-10 · §7.1 item 7 + candidate row marketingCascade (:846) — the cascade asks the one reach rule over the item's owner")
  {
    const AQ = await load("lib/kernel/approval-queue-aggregator.ts")
    check("approval-queue-aggregator loads", !AQ.__err, AQ.__err)
    const ctx = (uid: string, ut: string, b = BA) => ({ brokerageId: b, agentScopeId: null, reviewerUserId: uid, viewer: { userId: uid, userType: ut } })
    fresh(); let x = await as(U_BRKA1, () => AQ.cascadeApprove(`em:${EM_A2}`, ctx(U_BRKA1, "broker")))
    check("A0B-10a NEG (cross-office) — the office-1 broker approving an office-2 agent's email campaign is refused; nothing written",
      refused(x) && row("email_campaigns", EM_A2)?.approval_status === "pending" && wrote() === 0, { x, st: row("email_campaigns", EM_A2)?.approval_status })
    fresh(); x = await as(U_BRKA1, () => AQ.cascadeApprove(`em:${EM_A1}`, ctx(U_BRKA1, "broker")))
    check("A0B-10b POS — the office-1 broker approves the office-1 agent's campaign", !refused(x) && row("email_campaigns", EM_A1)?.approval_status === "approved", { x, st: row("email_campaigns", EM_A1)?.approval_status })
    fresh(); x = await as(U_CONA, () => AQ.cascadeApprove(`em:${EM_A1}`, ctx(U_CONA, "contact")))
    check("A0B-10c NEG — a CONTACT seat of the tenant (requireAuth admits any users row with a brokerage) approves nothing", refused(x) && row("email_campaigns", EM_A1)?.approval_status === "pending", x)
    fresh(); x = await as(U_BRKA1, () => AQ.cascadeReject(`nl:${NL_A2}`, ctx(U_BRKA1, "broker")))
    check("A0B-10d NEG (marketingCascade) — the office-1 broker rejecting an office-2 newsletter is refused; unchanged", refused(x) && row("newsletter_campaigns", NL_A2)?.approval_status === "pending_review" && wrote() === 0, x)
    fresh(); x = await as(U_BRKA1, () => AQ.cascadeCounterOffer(`of:${O_A2}`, ctx(U_BRKA1, "broker"), { counterPrice: 600000 }))
    check("A0B-10e NEG — the office-1 broker countering an office-2 listing's offer is refused before the counter", refused(x) && wrote() === 0 && row("offers", O_A2)?.status === "submitted", x)
    fresh(); x = await as(U_OWNA, () => AQ.cascadeApprove(`em:${EM_A2}`, ctx(U_OWNA, "broker_owner")))
    check("A0B-10f POS — the tenant owner approves the office-2 campaign", !refused(x) && row("email_campaigns", EM_A2)?.approval_status === "approved", x)
    fresh(); x = await as(U_OWNA, () => AQ.cascadeApprove(`em:${EM_B1}`, ctx(U_OWNA, "broker_owner")))
    check("A0B-10g NEG (cross-tenant) — tenant B's campaign from tenant A's session is not found; unchanged", refused(x) && row("email_campaigns", EM_B1)?.approval_status === "pending", x)
    // The queue the routes list (GET /api/approvals/pending): the viewer's list scope.
    const PR = await load("app/api/approvals/pending/route.ts")
    const list = async (seat: string): Promise<string[]> => { fresh(); const y = await as(seat, async () => { const res = await PR.GET(); return res.json() }); return (((y.r as any)?.items ?? []) as Row[]).filter((i) => String(i.id).startsWith("em:")).map((i) => String(i.id)).sort() }
    if (PR.__err) check("approvals pending route loads", false, PR.__err)
    else {
      const brk = await list(U_BRKA1), own = await list(U_OWNA), con = await list(U_CONA)
      check("A0B-10h NEG — the pending queue of the office-1 broker lists only office 1's item; a CONTACT seat's lists nothing", JSON.stringify(brk) === JSON.stringify([`em:${EM_A1}`]) && con.length === 0, { brk, con })
      check("A0B-10i POS — the tenant owner's queue lists both offices' items", own.length === 2, own)
    }
    const routes = ["app/api/approvals/approve/route.ts", "app/api/approvals/reject/route.ts", "app/api/approvals/counter/route.ts"].map((f) => [f, stripComments(raw(f))] as const)
    const unpassed = routes.filter(([, s]) => !/viewer:\s*\{\s*userId:\s*auth\.userId,\s*userType:\s*auth\.userType\s*\}/.test(s)).map(([f]) => f)
    check("A0B-10j — the approve, reject and counter routes each hand the SESSION seat to the cascade as `viewer`", unpassed.length === 0, unpassed)
  }
  section("A0B-11 · §7.1 item 8 + candidate row approveContentSource (:389) — a null tenant decides nothing; the reach rule decides the rest")
  {
    const AS = await load("lib/kernel/approval-sources.ts")
    check("approval-sources loads", !AS.__err, AS.__err)
    fresh(); let x = await as(U_NOBRK, () => AS.approveContentSource("predictive_listing", PLA_B1, { userId: U_NOBRK, brokerageId: null, isSuperadmin: false }))
    check("A0B-11a NEG (the fail-open) — an approver with a NULL brokerage releasing another tenant's item is refused; unchanged",
      refused(x) && row("predictive_listing_actions", PLA_B1)?.status === "pending_review" && wrote() === 0, { x, st: row("predictive_listing_actions", PLA_B1)?.status })
    fresh(); x = await as(U_NOBRK, () => AS.rejectContentSource("predictive_listing", PLA_B1, { userId: U_NOBRK, brokerageId: null, isSuperadmin: false }))
    check("A0B-11b NEG (the same at :438) — nor reject it", refused(x) && row("predictive_listing_actions", PLA_B1)?.status === "pending_review", x)
    fresh(); x = await as(U_BRKA1, () => AS.approveContentSource("predictive_listing", PLA_A2, { userId: U_BRKA1, brokerageId: BA, isSuperadmin: false, userType: "broker" }))
    check("A0B-11c NEG (cross-office) — the office-1 broker releasing an office-2 agent's item is refused", refused(x) && row("predictive_listing_actions", PLA_A2)?.status === "pending_review", x)
    fresh(); x = await as(U_BRKA1, () => AS.approveContentSource("transaction_smart_task", TT_A2, { userId: U_BRKA1, brokerageId: BA, isSuperadmin: false, userType: "broker" }))
    check("A0B-11d NEG (cross-office, a deal's task) — the office-1 broker completing an office-2 deal's task is refused", refused(x) && row("transaction_tasks", TT_A2)?.status === "pending", x)
    fresh(); x = await as(U_BRKA1, () => AS.approveContentSource("predictive_listing", PLA_A1, { userId: U_BRKA1, brokerageId: BA, isSuperadmin: false, userType: "broker" }))
    check("A0B-11e POS — the office-1 broker releases the office-1 item", !refused(x) && row("predictive_listing_actions", PLA_A1)?.status === "queued", { x, st: row("predictive_listing_actions", PLA_A1)?.status })
    const CC = await load("app/actions/command-center.ts")
    fresh(); x = await as(U_BRKA1, () => CC.approveAgentAction({ queue: "predictive_listing", actionId: PLA_A2 }))
    check("A0B-11f NEG — through the Command Center door: refused, and the compliance ledger records NO decision for the refused attempt", refused(x) && B.compliance === 0 && row("predictive_listing_actions", PLA_A2)?.status === "pending_review", { x, compliance: B.compliance })
  }

  // ═══ A0B-12 / 13 — §7.1 item 9: role from parameters ══════════════════════════════════════════════════════════════════════
  section("A0B-12 · §7.1 item 9 — the listing stage doors judge the SESSION seat's reach, never `params.role`")
  {
    const EE = await load("app/actions/seller-listing/execution-engine.ts")
    check("execution-engine loads", !EE.__err, EE.__err)
    fresh(); let x = await as(U_VENA, () => EE.activateMLS({ listingId: L_A1, mlsNumber: "MLS-1", role: "admin" }))
    check("A0B-12a NEG — a VENDOR seat passing role: \"admin\" does not reach MLS activation (0 gate runs, 0 transitions)", refused(x) && B.activation === 0 && B.lifecycle === 0, { x, activation: B.activation })
    fresh(); x = await as(U_AGA2, () => EE.approveMedia({ listingId: L_A1, role: "team_lead" }))
    check("A0B-12b NEG — another agent passing role: \"team_lead\" cannot approve a colleague's listing media (0 transitions)", refused(x) && B.lifecycle === 0, { x, lifecycle: B.lifecycle })
    fresh(); x = await as(U_BRKA1, () => EE.activateComingSoon({ listingId: L_A2, role: "agent" }))
    // The refusal must be the AUTHORITY's (in its own words), not the stage gate that runs after it — a fixture listing in no
    // stage would otherwise be refused by the stage read and pass this check for the wrong reason.
    check("A0B-12c NEG (cross-office) — the office-1 broker activating an office-2 listing's coming-soon is refused BY AUTHORITY (the office rule's words), 0 transitions",
      refused(x) && B.lifecycle === 0 && /office outside your assignment/.test(String((x.r as any)?.error)), x)
    fresh(); x = await as(U_COA, () => EE.approveOpenHouseMarketing({ listingId: L_A1, role: "agent" }))
    check("A0B-12d NEG — the compliance officer reviews a listing and does not advance it (refused by authority, before the stage read)", refused(x) && B.lifecycle === 0 && /compliance officer reviews/.test(String((x.r as any)?.error)), x)
    fresh(); x = await as(U_LEADA1, () => EE.activateMLS({ listingId: L_A1, mlsNumber: "MLS-1", role: "admin" }))
    check("A0B-12e NEG — the listing agent's team lead is not a brokerage admin: MLS activation refused", refused(x) && B.activation === 0, x)
    fresh(); x = await as(U_AGA1, () => EE.approveMedia({ listingId: L_A1 }))
    check("A0B-12f POS — the listing's own agent reaches the stage transition (no role parameter needed)", B.lifecycle === 1, { x, lifecycle: B.lifecycle })
    fresh(); x = await as(U_BRKA1, () => EE.activateMLS({ listingId: L_A1, mlsNumber: "MLS-1" }))
    check("A0B-12g POS — the office-1 broker (a brokerage admin who reaches the listing's office) reaches the MLS compliance gate", B.activation === 1, { x, activation: B.activation })
  }
  section("A0B-13 · §7.1 item 9 — overrideByRole: the override is the SESSION's, never the request's")
  {
    const GV = await load("app/actions/seller-decision-governance.ts")
    check("seller-decision-governance loads", !GV.__err, GV.__err)
    const cma = (extra: Record<string, unknown>) => GV.evaluateListingCMAQuality({ listingId: L_A1, comparableCount: 1, oldestComparableMonths: 30, maxRadiusMiles: 20, ...extra })
    fresh(); let x = await as(null, () => cma({ overrideByRole: "broker_owner" }))
    check("A0B-13a NEG — with no session, a request naming overrideByRole: \"broker_owner\" is refused (it passed every failing CMA check before)", refused(x) && !(x.r as any)?.data?.overrideBy, x)
    fresh(); x = await as(U_AGA1, () => cma({ overrideByRole: "broker_owner" }))
    check("A0B-13b NEG — an agent's request naming overrideByRole is evaluated WITHOUT the override", (x.r as any)?.success === true && !(x.r as any)?.data?.overrideBy, x)
    fresh(); x = await as(U_AGA1, () => cma({ requestOverride: true }))
    check("A0B-13c NEG — an agent asking for an override is told they may not", refused(x), x)
    fresh(); x = await as(U_OWNA, () => cma({ requestOverride: true }))
    check("A0B-13d POS — the tenant owner's override is recorded as the owner's SESSION seat", (x.r as any)?.success === true && (x.r as any)?.data?.overrideBy === "broker_owner", x)
    fresh(); x = await as(U_AGA1, () => GV.validateListingNetSheetValidity({ listingId: L_A1, generatedAt: T0, overrideByRole: "broker_owner" }))
    check("A0B-13e NEG — validateListingNetSheetValidity discards a request's overrideByRole too", !(x.r as any)?.data?.overrideBy && !(x.r as any)?.data?.overridden, x)
  }

  // ═══ A0B-14 — §7.1 item 10: tenancy principal fails open ══════════════════════════════════════════════════════════════════
  section("A0B-14 · §7.1 item 10 — isTenancyPrincipal answers YES only on a tenant row it read")
  {
    const TP = await load("lib/kernel/tenancy-principal.ts")
    const p = fn(TP, "isTenancyPrincipal")
    check("isTenancyPrincipal loads", !!p, TP.__err)
    if (p) {
      fresh()
      const q = async (userId: string, brokerageId: string, role: string) => (await as(userId, () => p(svc(), { userId, brokerageId, role }))).r
      const neg = { soloContact: await q(U_S_CON, BS, "contact"), soloVendor: await q(U_S_VEN, BS, "vendor"), nullTier: await q(U_N_AG, BN, "agent"), teamAgent: await q(U_T_AG, BT, "agent") }
      check("A0B-14a NEG — a solo shop's CONTACT and VENDOR seats, an agent of a tenant whose tier is unknown, and a team-tier agent who leads nothing are NOT the principal",
        Object.values(neg).every((v) => v === false), neg)
      const refusedRead = (await as(U_S_AG, () => { B.refuse = "brokerages"; return p(svc(), { userId: U_S_AG, brokerageId: BS, role: "agent" }) })).r; B.refuse = null
      check("A0B-14b NEG (fail closed) — a REFUSED tenant read answers NO (it defaulted to 'solo' before)", refusedRead === false, refusedRead)
      const pos = { soloAgent: await q(U_S_AG, BS, "agent"), teamLead: await q(U_T_LEAD, BT, "team_lead"), broker: await q(U_BRKA1, BA, "broker") }
      check("A0B-14c POS — a solo shop's agent, the team tier's lead and a roster broker are principals", Object.values(pos).every((v) => v === true), pos)
    }
  }

  // ═══ A0B-15 — §7.1 item 11: seller offers ═════════════════════════════════════════════════════════════════════════════════
  section("A0B-15 · §7.1 item 11 — seller-offer doors are open only to a seat that reaches the listing's agent")
  {
    const SO = await load("app/actions/seller-offers.ts")
    check("seller-offers loads", !SO.__err, SO.__err)
    fresh(); let x = await as(U_AGA2, () => SO.getOffersForListing(L_A1))
    check("A0B-15a NEG — another agent of the tenant reading a colleague's listing's offers is refused", refused(x), x)
    fresh(); x = await as(U_AGA1, () => SO.getOffersForListing(L_A1))
    check("A0B-15b POS — the listing's own agent reads them", !refused(x), x)
    fresh(); x = await as(U_BRKA1, () => SO.rejectOffer({ offerId: O_A2, listingId: L_A2, reason: "x" }))
    check("A0B-15c NEG (cross-office) — the office-1 broker rejecting an office-2 listing's offer is refused; the offer unchanged", refused(x) && row("offers", O_A2)?.status === "submitted" && wrote("offers") === 0, x)
    fresh(); x = await as(U_AGA2, () => SO.analyzeOffer(O_A1))
    check("A0B-15d NEG — another agent analysing a colleague's offer never reaches the reservation or the model", refused(x) && B.model === 0 && B.ledger.length === 0, { x, model: B.model, ledger: B.ledger })
    fresh(); x = await as(U_VENA, () => SO.getOffersForListing(L_A1))
    check("A0B-15e NEG — a vendor seat of the tenant is refused", refused(x), x)
    fresh(); x = await as(U_AGA2, () => SO.recordSellerView(L_A1))
    check("A0B-15f NEG — another agent cannot stamp 'your seller has seen this offer' on a colleague's listing", wrote("offers") === 0 && T("offers").every((o) => !o.seller_viewed_at), { x, writes: wrote("offers") })
  }

  // ═══ A0B-16 — §7.1 item 12: voice ═════════════════════════════════════════════════════════════════════════════════════════
  section("A0B-16 · §7.1 item 12 + candidate row tenantAdminRefusal (:70) — voice acts on a contact only inside the speaker's tenant and reach")
  {
    const VD = await load("lib/kernel/voice-delegation.ts")
    const cfs = fn(VD, "contactForSpeaker")
    if (!cfs) check("A0B-16a — contactForSpeaker (the one contact read for a speaking seat) exists", false, absent("contactForSpeaker"))
    else {
      fresh()
      const c = async (seat: string, contactId: string) => (await as(seat, () => cfs(svc(), { brokerageId: BA, agentUserId: seat, contactId }, "id"))).r as any
      const r = { own: await c(U_AGA1, C_A1), colleague: await c(U_AGA1, C_A2), foreign: await c(U_AGA1, C_B1), isaUnassigned: await c(U_ISAA, C_A_NONE), agentUnassigned: await c(U_AGA1, C_A_NONE), brk1: await c(U_BRKA1, C_A1), brk1Off2: await c(U_BRKA1, C_A2) }
      check("A0B-16a — contactForSpeaker: POS own client, the office broker over an office-1 client, the lead desk (isa) over an unassigned lead; NEG a colleague's client, an office-2 client for the office-1 broker, another tenant's contact, an unassigned contact for an agent",
        r.own?.ok === true && r.brk1?.ok === true && r.isaUnassigned?.ok === true && r.colleague?.ok === false && r.brk1Off2?.ok === false && r.foreign?.ok === false && r.agentUnassigned?.ok === false, r)
    }
    const TC = await load("lib/voice/team-commands.ts")
    check("team-commands loads", !TC.__err, TC.__err)
    const cmd = (seat: string, name: string, params: Record<string, unknown>) => as(seat, () => TC.dispatchTeamCommand(name, params, { brokerageId: BA, agentUserId: seat }, svc()))
    fresh(); let x = await cmd(U_AGA1, "voice_followup", { contact_id: C_B1, dictation: "Checking in" })
    check("A0B-16b NEG (cross-tenant) — a spoken follow-up naming another tenant's contact id is refused: nothing proposed, no model, no send",
      (x.r as any)?.ok === false && wrote("agent_client_messages") === 0 && B.model === 0 && B.dispatch === 0, { x, writes: wrote("agent_client_messages"), model: B.model })
    fresh(); x = await cmd(U_AGA1, "voice_followup", { contact_id: C_A2, dictation: "Checking in" })
    check("A0B-16c NEG — a spoken follow-up to a COLLEAGUE's client is refused; nothing proposed", (x.r as any)?.ok === false && wrote("agent_client_messages") === 0, x)
    fresh(); x = await cmd(U_AGA1, "find_properties", { contact_id: C_B1, query: "3 bed under 500k in Destin" })
    check("A0B-16d NEG — a buyer search for another tenant's contact never reaches the search engine (0 searches)", (x.r as any)?.ok === false && B.search === 0, { x, search: B.search })
    fresh(); x = await cmd(U_AGA1, "find_properties", { contact_id: C_A1, query: "3 bed under 500k in Destin" })
    check("A0B-16e POS — the agent's own client's search reaches the engine, pinned to the session tenant (brokerageId handed to the contact read)", B.search === 1 && B.searchTenant === BA, { x, search: B.search, tenant: B.searchTenant })
    fresh(); const brk = await cmd(U_BRKA1, "manager_status", {})
    fresh(); const own = await cmd(U_OWNA, "manager_status", {})
    fresh(); const co = await cmd(U_COA, "manager_status", {})
    fresh(); const lead = await cmd(U_LEADA1, "manager_status", {})
    check("A0B-16f NEG (candidate row) — the tenant-wide AI board refuses the office-1 broker and a team lead of a two-office tenant", (brk.r as any)?.ok === false && (lead.r as any)?.ok === false, { brk: brk.r, lead: lead.r })
    check("A0B-16g POS — the tenant owner (grant) and the compliance officer (read) open the board", (own.r as any)?.ok === true && (co.r as any)?.ok === true, { own: own.r ?? own.threw, co: co.r ?? co.threw })
    fresh(); x = await cmd(U_COA, "broker_objective", { objective: "Double listings in Q1" })
    check("A0B-16h NEG — the compliance officer commits no brokerage objective (read-only — refused by the commit gate, in its words)", (x.r as any)?.ok === false && wrote() === 0 && /commits the brokerage/.test(String((x.r as any)?.spoken)), x)
    const route = stripComments(raw("app/api/internal/voice-command/route.ts"))
    const iRefuse = route.search(/if\s*\(\s*brainIntent\s*&&\s*!interpretation\.authority_check\.allowed\s*\)/), iExec = route.search(/const intent: VoiceIntent = brainIntent \?\? "general_query"/)
    check("A0B-16i — the voice-command route returns on a refused authority check BEFORE the intent it would execute is chosen", iRefuse > 0 && iExec > iRefuse, { iRefuse, iExec })
    check("A0B-16j — the spoken equity report names the speaking seat (agentUserId: user.id) so its contact read is reach-judged", /voiceSendEquityReport\(\{\s*brokerageId,\s*agentUserId:\s*user\.id,/.test(route))
  }

  // ═══ A0B-23 — the seven tool-call team-command rows 159A3 handed over (app/api/agent-assistant/tool-call/route.ts :729-737) ═══
  section("A0B-23 · tool-call team commands — a NAME, an ADDRESS or a board is resolved only inside the speaker's tenant AND reach (lib/voice/team-commands.ts)")
  {
    const TC = await load("lib/voice/team-commands.ts")
    check("team-commands loads (A0B-23)", !TC.__err, TC.__err)
    // The client handed to the dispatcher COUNTS every table it is asked for, so "the dossier was never read" is a measurement.
    const counting = () => { const base = B.db(); return new Proxy(base, { get: (t: any, k) => (k === "from" ? (tb: string) => { B.reads.push(tb); return t.from(tb) } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }) }
    const cmd = (seat: string, name: string, params: Record<string, unknown>) => as(seat, () => TC.dispatchTeamCommand(name, params, { brokerageId: BA, agentUserId: seat }, counting()))
    const DOSSIER = ["saved_properties", "tours", "showings", "ai_isa_calls", "marketing_campaign_touchpoints", "recruits"]
    const dossierRead = () => B.reads.filter((t: string) => DOSSIER.includes(t))
    const said = (x: { r: any }) => String(x.r?.spoken ?? "")
    const seed = () => {
      const t = (B.mem as MemClient).tables as Record<string, Row[]>
      t.recruits = [{ id: REC_A, brokerage_id: BA, first_name: "Ann", last_name: "Recruit" }]
      t.campaign_sequences = [{ id: SEQ_A, brokerage_id: BA, name: "Nurture", is_active: true, sequence_type: "nurture" }]
      t.sequence_enrollments = []
      for (const d of t.transactions) d.property_address = d.id === DA1 ? "1 Alder Way" : d.id === DA2 ? "2 Alder Way" : "9 Birch St"
      for (const l of t.listings) l.city = l.brokerage_id === BA ? "Pace" : "Destin"
      t.manager_signals = [
        { id: SIG_A1, brokerage_id: BA, signal_type: "deadline_conflict_finding", status: "open", message: "m", payload: { transaction_id: DA1, deadline_type: "inspection", proposed_date: "2026-12-10", current_date: "2026-12-08" }, created_at: "2026-11-30T09:00:00.000Z" },
        { id: SIG_A2, brokerage_id: BA, signal_type: "stage_advance_candidate", status: "open", message: "m", payload: { transaction_id: DA2, to_stage: "CLEAR_TO_CLOSE" }, created_at: "2026-11-30T10:00:00.000Z" },
        { id: SIG_B1, brokerage_id: BB, signal_type: "stage_advance_candidate", status: "open", message: "m", payload: { transaction_id: DB1, to_stage: "CLEAR_TO_CLOSE" }, created_at: "2026-11-30T11:00:00.000Z" },
      ]
      t.transaction_deadlines = []; t.policy_decisions = []
    }
    const go = () => { fresh(); seed() }

    // team_query (:729) — the whole dossier of a person found by name
    go(); let x = await cmd(U_AGA1, "team_query", { person_query: "Bob" })
    check("A0B-23a NEG (team_query, a colleague's client) — agent A1 asking about agent A2's client by name hears nothing about them: not named, no contact id, and NONE of the dossier tables is read",
      !said(x).includes("Bob Client") && (x.r as any)?.data?.contactId == null && dossierRead().length === 0, { x: x.r ?? x.threw, dossier: dossierRead() })
    go(); x = await cmd(U_BRKA1, "team_query", { person_query: "Bob" })
    check("A0B-23b NEG (team_query, cross-office) — the office-1 broker asking about an office-2 client by name hears nothing about them", !said(x).includes("Bob Client") && (x.r as any)?.data?.contactId == null && dossierRead().length === 0, { x: x.r ?? x.threw, dossier: dossierRead() })
    go(); x = await cmd(U_AGA1, "team_query", { person_query: "Ann" })
    check("A0B-23c NEG (team_query, the talent pipeline) — an agent asking about their own client is NOT told a recruit shares the name (the recruits table is never read for an agent)",
      (x.r as any)?.data?.contactId === C_A1 && !/recruit/i.test(said(x)) && !B.reads.includes("recruits"), { x: x.r ?? x.threw, reads: B.reads })
    go(); const own = await cmd(U_AGA1, "team_query", { person_query: "Ann" }); const brk = await cmd(U_BRKA1, "team_query", { person_query: "Ann" })
    go(); const owner = await cmd(U_OWNA, "team_query", { person_query: "Bob" }); const ownerAnn = await cmd(U_OWNA, "team_query", { person_query: "Ann" })
    go(); const lead2 = await cmd(U_LEADA2, "team_query", { person_query: "Bob" }); const isa = await cmd(U_ISAA, "team_query", { person_query: "Dee" })
    check("A0B-23d POS (team_query) — the agent's own client, the office-1 broker's office-1 client, the owner over an office-2 client (and the recruit line), team lead 2 over team 2's client, the lead desk over an unassigned lead",
      (own.r as any)?.data?.contactId === C_A1 && said(own).includes("Ann Client") && (brk.r as any)?.data?.contactId === C_A1 && (owner.r as any)?.data?.contactId === C_A2
        && /recruit/i.test(said(ownerAnn)) && (lead2.r as any)?.data?.contactId === C_A2 && (isa.r as any)?.data?.contactId === C_A_NONE,
      { own: own.r ?? own.threw, brk: (brk.r as any)?.data?.contactId, owner: (owner.r as any)?.data?.contactId, ownerAnn: said(ownerAnn).slice(-160), lead2: (lead2.r as any)?.data?.contactId, isa: (isa.r as any)?.data?.contactId ?? isa.threw })

    // voice_followup (:733) / start_marketing (:734) — a person found by NAME, then acted on
    go(); x = await cmd(U_AGA1, "voice_followup", { person_query: "Bob", dictation: "Checking in" })
    check("A0B-23e NEG (voice_followup by name) — a follow-up to a colleague's client named aloud: nothing proposed, nothing approved or sent, and the person's dossier is never read",
      (x.r as any)?.ok === false && wrote("agent_client_messages") === 0 && B.acm.length === 0 && B.dispatch === 0 && dossierRead().length === 0, { x: x.r ?? x.threw, writes: wrote("agent_client_messages"), acm: B.acm.length, dossier: dossierRead() })
    go(); x = await cmd(U_AGA1, "voice_followup", { person_query: "Ann", dictation: "Checking in" })
    check("A0B-23f POS (voice_followup by name) — the agent's own client named aloud: the follow-up is proposed and approved as the agent (1 approval), with no dossier read", B.acm.length === 1 && dossierRead().length === 0, { x: x.r ?? x.threw, acm: B.acm.length, dossier: dossierRead() })
    go(); x = await cmd(U_AGA1, "start_marketing", { person_query: "Bob" })
    check("A0B-23g NEG (start_marketing by name) — a colleague's client named aloud is never enrolled (0 enrollment writes) and never read about", (x.r as any)?.ok === false && wrote("sequence_enrollments") === 0 && dossierRead().length === 0, { x: x.r ?? x.threw, writes: wrote("sequence_enrollments"), dossier: dossierRead() })
    go(); x = await cmd(U_AGA1, "start_marketing", { person_query: "Ann" })
    check("A0B-23h POS (start_marketing by name) — the agent's own client is enrolled once", wrote("sequence_enrollments") === 1 && T("sequence_enrollments")[0]?.contact_id === C_A1, { x: x.r ?? x.threw, enrollments: T("sequence_enrollments") })

    // cut_promo (:735) — a listing found by ADDRESS, then a paid render
    go(); x = await cmd(U_AGA1, "cut_promo", { address_query: "2 Alder Way" }); const brkPromo = await cmd(U_BRKA1, "cut_promo", { address_query: "2 Alder Way" }); const coPromo = await cmd(U_COA, "cut_promo", { address_query: "1 Alder Way" })
    check("A0B-23i NEG (cut_promo) — agent A1 and the office-1 broker naming an office-2 agent's listing, and the compliance officer naming any listing, queue NO render (0 dispatches)",
      (x.r as any)?.ok === false && (brkPromo.r as any)?.ok === false && (coPromo.r as any)?.ok === false && B.promo === 0, { a1: said(x), brk: said(brkPromo), co: said(coPromo), promo: B.promo })
    go(); const ownPromo = await cmd(U_AGA1, "cut_promo", { address_query: "1 Alder Way" }); const ownerPromo = await cmd(U_OWNA, "cut_promo", { address_query: "2 Alder Way" })
    check("A0B-23j POS (cut_promo) — the agent's own listing and the owner on an office-2 listing each queue one render (2 dispatches)", (ownPromo.r as any)?.ok === true && (ownerPromo.r as any)?.ok === true && B.promo === 2, { own: said(ownPromo), owner: said(ownerPromo), promo: B.promo })

    // area_query (:730) — FALSE POSITIVE: three counts of the brokerage's own advertised work
    go(); x = await cmd(U_AGA1, "area_query", { area_query: "1 Alder" })
    const areaOut = JSON.stringify(x.r ?? {})
    check("A0B-23k (area_query — FALSE POSITIVE, documented) — the answer is counts of the tenant's own advertised listings: it names no listing, address, agent, contact or deal, and counts nothing of another tenant",
      (x.r as any)?.ok === true && /2 active listings in Pace/.test(said(x)) && ![L_A1, L_A2, L_B1, AGA1, AGA2, C_A1, C_A2, DA1, DA2, "Alder Way", "Birch"].some((v) => areaOut.includes(v)), { x: x.r ?? x.threw })

    // kernel_proposals (:736) / kernel_resolve (:737) — the document kernel's proposals board, and deciding one by rank
    go(); x = await cmd(U_AGA1, "kernel_proposals", {})
    check("A0B-23l NEG (kernel_proposals) — agent A1 hears ONLY the proposal on their own deal (1), never a colleague's deal or its address", (x.r as any)?.data?.count === 1 && !said(x).includes("2 Alder Way") && said(x).includes("1 Alder Way"), { x: x.r ?? x.threw })
    go(); const ownerList = await cmd(U_OWNA, "kernel_proposals", {}); const brk1List = await cmd(U_BRKA1, "kernel_proposals", {}); const lead2List = await cmd(U_LEADA2, "kernel_proposals", {})
    check("A0B-23m POS (kernel_proposals) — the owner hears both of the tenant's (never tenant B's), the office-1 broker office 1's, team lead 2 team 2's",
      (ownerList.r as any)?.data?.count === 2 && !said(ownerList).includes("Birch") && (brk1List.r as any)?.data?.count === 1 && said(brk1List).includes("1 Alder Way") && (lead2List.r as any)?.data?.count === 1 && said(lead2List).includes("2 Alder Way"),
      { owner: (ownerList.r as any)?.data, brk1: (brk1List.r as any)?.data, lead2: (lead2List.r as any)?.data })
    go(); const d1 = await cmd(U_AGA1, "kernel_resolve", { ordinal: 1, decision: "decline" }); const d2 = await cmd(U_AGA1, "kernel_resolve", { ordinal: 2, decision: "decline" })
    check("A0B-23n NEG (kernel_resolve) — agent A1's 'decline number one / two' never reaches the colleague's stage proposal: it stays open, the stage engine is never run",
      row("manager_signals", SIG_A2)?.status === "open" && B.advance === 0, { d1: said(d1), d2: said(d2), sigA2: row("manager_signals", SIG_A2)?.status, advance: B.advance })
    go(); x = await cmd(U_COA, "kernel_resolve", { ordinal: 1, decision: "approve" })
    check("A0B-23o NEG (kernel_resolve) — the compliance officer (read-only) decides nothing: no stage advance, every proposal still open", (x.r as any)?.ok === false && B.advance === 0 && T("manager_signals").every((s) => s.status === "open"), { x: x.r ?? x.threw, advance: B.advance })
    go(); const ownerRes = await cmd(U_OWNA, "kernel_resolve", { ordinal: 1, decision: "approve" })
    const ownerAdv = B.advance, ownerDeal = B.advanced[0]
    go(); const brk2Res = await cmd(U_BRKA2, "kernel_resolve", { ordinal: 1, decision: "approve" })
    check("A0B-23p POS (kernel_resolve) — the owner and the office-2 broker admin each approve the office-2 stage proposal: the stage engine runs once on that deal",
      ownerAdv === 1 && ownerDeal === DA2 && B.advance === 1 && B.advanced[0] === DA2 && row("manager_signals", SIG_A2)?.status === "consumed", { owner: said(ownerRes), brk2: said(brk2Res), ownerAdv, advanced: B.advanced })
  }

  // ═══ A0B-17..21 — §7.2 secrets ═══════════════════════════════════════════════════════════════════════════════════════════
  section("A0B-17 · §7.2 — getGlobalSettings returns a stored secret to no one ('configured: yes/no')")
  {
    const GS = await load("lib/kernel/global-settings.ts")
    check("global-settings loads", !GS.__err, GS.__err)
    fresh(); const x = await as(U_OWNA, () => GS.getGlobalSettings({ userId: U_OWNA }))
    const v = x.r as any, s = JSON.stringify(v ?? {})
    check("A0B-17a POS — the tenant owner reads their settings: the tenant's name intact, each secret reported as configured", v?.app_name === "Alder Realty" && v?.smtp_password_configured === true && v?.ghl_api_key_configured === true, { x: x.threw, keys: Object.keys(v ?? {}) })
    check("A0B-17b NEG — neither stored secret appears anywhere in what is returned (smtp_password and ghl_api_key are null)", !s.includes(SMTP_SECRET) && !s.includes(CRM_SECRET) && v?.smtp_password === null && v?.ghl_api_key === null, { smtp: v?.smtp_password, crm: v?.ghl_api_key })
    check("POSITIVE CONTROL — the finder recognises a leaked secret", JSON.stringify({ smtp_password: SMTP_SECRET }).includes(SMTP_SECRET))
    fresh(); const y = await as(U_AGA1, () => GS.getGlobalSettings({ userId: U_AGA1 }))
    check("A0B-17c NEG — an agent seat reads no settings at all (unchanged gate)", refused(y), y)
  }
  section("A0B-18 · §7.2 — requireAdminMaintenanceAccess admits platform staff only")
  {
    const MA = await load("lib/auth/require-admin-maintenance-access.ts")
    check("require-admin-maintenance-access loads", !MA.__err, MA.__err)
    const gate = async (seat: string | null) => { fresh(); const x = await as(seat, () => MA.requireAdminMaintenanceAccess(new Request("http://localhost/api/migrate/verify"))); const r = x.r as any; return r?.authorized === true ? "authorized" : r?.response?.status ?? x.threw }
    const r = { lead: await gate(U_LEADA1), owner: await gate(U_OWNA), co: await gate(U_COA), brk: await gate(U_BRKA1), staff: await gate(U_STAFF), anon: await gate(null) }
    check("A0B-18a NEG — a tenant's team lead, owner, compliance officer and office broker are refused (403) — platform maintenance is not a tenant's", r.lead === 403 && r.owner === 403 && r.co === 403 && r.brk === 403, r)
    check("A0B-18b POS — platform staff (the superadmin identity) pass; no session is 401", r.staff === "authorized" && r.anon === 401, r)
  }
  section("A0B-19 · §7.2 — requirePermission refuses per its map; every caller family keeps its legitimate path")
  {
    const RB = await load("lib/security/rbac.ts")
    check("rbac loads", !RB.__err, RB.__err)
    const perm = async (seat: string | null, action: string, type: string, rid: string) => { const before = T("activities").length; const x = await as(seat, () => RB.requirePermission(action, type, rid)); return { ok: !x.threw, err: x.threw, audit: T("activities").length - before } }
    fresh()
    const F1 = { ownAgent: await perm(U_AGA1, "edit", "contact", C_A1), officeBroker: await perm(U_BRKA1, "edit", "contact", C_A1), owner: await perm(U_OWNA, "edit", "contact", C_A2),
      colleague: await perm(U_AGA2, "edit", "contact", C_A1), brkOff2: await perm(U_BRKA1, "edit", "contact", C_A2), otherTenant: await perm(U_OWNB, "edit", "contact", C_A1) }
    check("A0B-19a family 1 (\"edit\",\"contact\" — enrichLeadData) POS: the contact's agent, the office broker, the owner; NEG: a colleague, an office-2 contact for the office-1 broker, another tenant's owner — each refusal audited",
      F1.ownAgent.ok && F1.officeBroker.ok && F1.owner.ok && !F1.colleague.ok && !F1.brkOff2.ok && !F1.otherTenant.ok && F1.colleague.audit === 1 && F1.ownAgent.audit === 0, F1)
    const F2 = { co: await perm(U_COA, "view", "contact", C_A2), own: await perm(U_AGA1, "view", "contact", C_A1), colleague: await perm(U_AGA1, "view", "contact", C_A2), vendor: await perm(U_VENA, "view", "contact", C_A1) }
    check("A0B-19b family 2 (\"view\",\"contact\" — ai-chat createChatSession) POS: the compliance officer (read), the contact's agent; NEG: a colleague, a vendor",
      F2.co.ok && F2.own.ok && !F2.colleague.ok && !F2.vendor.ok, F2)
    const F3 = { own: await perm(U_AGA1, "edit", "lead_intelligence", P_A1), colleague: await perm(U_AGA2, "edit", "lead_intelligence", P_A1), noContact: await perm(U_OWNA, "edit", "lead_intelligence", P_A_NOC), foreign: await perm(U_OWNA, "edit", "lead_intelligence", P_B1) }
    check("A0B-19c family 3 (\"edit\",\"lead_intelligence\", a PROFILE id — updateLeadProfile) POS: the profile's contact's agent; NEG: a colleague, a profile naming no contact, another tenant's profile",
      F3.own.ok && !F3.colleague.ok && !F3.noContact.ok && !F3.foreign.ok, F3)
    const F4 = { own: await perm(U_AGA1, "edit", "lead_intelligence", C_A1), colleague: await perm(U_AGA2, "edit", "lead_intelligence", C_A1) }
    check("A0B-19d family 4 (\"edit\",\"lead_intelligence\", a CONTACT id — createUnifiedLeadProfile) POS: the contact's agent; NEG: a colleague", F4.own.ok && !F4.colleague.ok, F4)
    const F5 = { own: await perm(U_AGA1, "edit", "transaction", DA1), colleague: await perm(U_AGA2, "edit", "transaction", DA1), unknown: await perm(U_OWNA, "edit", "listing", L_A1), anon: await perm(null, "view", "contact", C_A1) }
    check("A0B-19e the map's other rows — transaction: the deal's agent POS, a colleague NEG; an UNMAPPED resource type is refused (fail closed); no session throws",
      F5.own.ok && !F5.colleague.ok && !F5.unknown.ok && !F5.anon.ok && /Not authenticated/.test(String(F5.anon.err)), F5)
    // The real callers, driven.
    const LI = await load("app/actions/lead-intelligence.ts")
    if (LI.__err) check("lead-intelligence loads", false, LI.__err)
    else {
      fresh(); let x = await as(U_AGA2, () => LI.updateLeadProfile(P_A1, { temperature: "hot" }))
      check("A0B-19f NEG (caller) — updateLeadProfile by a colleague: refused, the profile unwritten", refused(x) && wrote("unified_lead_profile") === 0 && row("unified_lead_profile", P_A1)?.temperature === undefined, { x, writes: wrote("unified_lead_profile") })
      fresh(); x = await as(U_AGA1, () => LI.updateLeadProfile(P_A1, { temperature: "hot" }))
      check("A0B-19g POS (caller) — updateLeadProfile by the contact's agent writes the triage (temperature 'hot')", row("unified_lead_profile", P_A1)?.temperature === "hot", { x, profile: row("unified_lead_profile", P_A1) })
      fresh(); x = await as(U_AGA2, () => LI.createUnifiedLeadProfile({ contactId: C_A1 }))
      check("A0B-19h NEG (caller) — createUnifiedLeadProfile by a colleague: refused before the model (0 calls) and the write", refused(x) && B.model === 0 && wrote("unified_lead_profile") === 0, { x, model: B.model })
    }
  }
  section("A0B-20 · §7.2 — authorizeForUser: the user, or someone whose reach covers them, inside the caller's own tenant")
  {
    const AF = await load("lib/auth/authorize-for-user.ts")
    check("authorize-for-user loads", !AF.__err, AF.__err)
    fresh()
    const a = async (seat: string, target: string | null) => ((await as(seat, () => AF.authorizeForUser(target))).r as any)?.ok === true
    const pos = { self: await a(U_AGA1, U_AGA1), owner: await a(U_OWNA, U_AGA2), brk1: await a(U_BRKA1, U_AGA1), lead1: await a(U_LEADA1, U_AGA1) }
    check("A0B-20a POS — the user themself, the owner over any agent, the office-1 broker over an office-1 agent, the team-1 lead over a team-1 agent", Object.values(pos).every(Boolean), pos)
    const neg = { otherTenant: await a(U_OWNA, U_AGB1), brk1Off2: await a(U_BRKA1, U_AGA2), lead1Team2: await a(U_LEADA1, U_AGA2), compliance: await a(U_COA, U_AGA1), blank: await a(U_OWNA, null), agent: await a(U_AGA1, U_AGA2) }
    check("A0B-20b NEG — another tenant's user (the owner of A naming B's agent), an office-2 agent for the office-1 broker, a team-2 agent for the team-1 lead, the compliance officer acting for anyone, a request naming no user, an agent for a colleague",
      Object.values(neg).every((v) => v === false), neg)
    const callers = [["app/actions/assistant.ts", "handleAutomationTriggered"], ["app/actions/copilot.ts", "handleCoachingSessionBooked"], ["app/actions/copilot.ts", "generateDailyGameplan"]] as const
    const missing = callers.filter(([f, door]) => { const s = stripComments(raw(f)); const i = s.search(new RegExp(`export\\s+async\\s+function\\s+${door}\\b`)); const j = s.indexOf("\nexport ", i + 10); return i < 0 || !/authorizeForUser\(/.test(s.slice(i, j < 0 ? undefined : j)) }).map(([f, d]) => `${f} ${d}`)
    check("A0B-20c — its three callers each still ask it (the payload's user_id is judged by the rule above)", missing.length === 0, missing)
  }
  section("A0B-21 · §7.2 — runWeekInReview keeps the GCI brief's audio private (signed link, no public URL)")
  {
    const WR = await load("lib/kernel/week-in-review.ts")
    check("week-in-review loads", !WR.__err, WR.__err)
    fresh(); process.env.ELEVENLABS_API_KEY = "fixture-not-a-key"
    const x = await as(null, () => WR.runWeekInReview(svc(), new Date(T0)))
    delete process.env.ELEVENLABS_API_KEY
    const note = T("notifications").find((n) => n.type === "week_in_review")
    check("A0B-21a NEG — no PUBLIC storage call and no getPublicUrl: the audio never lands in a public bucket", B.storage.length === 0, { storage: B.storage })
    check("A0B-21b POS — the audio is stored in the PRIVATE document bucket with a one-hour signed link, and the brief carries it", B.upload.length === 1 && B.upload[0].bucket === "documents" && B.upload[0].signedTtlSeconds === 3600 && /signed\.example/.test(String(note?.body)) && /one hour/.test(String(note?.body)),
      { x: x.threw ?? (x.r as any), upload: B.upload, body: String(note?.body ?? "").slice(-160) })
  }

  // ═══ source rules (comment-stripped) ═════════════════════════════════════════════════════════════════════════════════════
  section("source — no restated roster in the new gates; the gate precedes the service client in the permission callers")
  {
    const ee = stripComments(raw("app/actions/seller-listing/execution-engine.ts"))
    const restated = (s: string) => /\[\s*["'](?:admin|broker|broker_owner|broker_admin|team_lead|compliance_officer)["']\s*,\s*["'](?:admin|broker|broker_owner|broker_admin|team_lead|compliance_officer)["']/.test(s)
    const body = (s: string, n: string) => { const i = s.search(new RegExp(`async function ${n}\\b`)); const j = s.indexOf("\nasync function ", i + 10); const k = s.indexOf("\nexport ", i + 10); const end = [j, k].filter((v) => v > 0).sort((p, q) => p - q)[0]; return i < 0 ? "" : s.slice(i, end) }
    const la = body(ee, "listingAuthority")
    check("execution-engine listingAuthority derives the MLS admin set from TENANT_ADMIN_USER_TYPES by named subtraction (no restated list)", !!la && /TENANT_ADMIN_USER_TYPES/.test(la) && !restated(la), la.slice(0, 160))
    check("POSITIVE CONTROL — the finder recognises a restated list", restated(`if (!["admin", "broker"].includes(role))`))
    const li = stripComments(raw("app/actions/lead-intelligence.ts"))
    const order = (n: string) => { const i = li.search(new RegExp(`export\\s+async\\s+function\\s+${n}\\b`)); const s = li.slice(i, li.indexOf("\nexport ", i + 10)); return { perm: s.indexOf("requirePermission("), svc: s.indexOf("createServiceClient(") } }
    const up = order("updateLeadProfile"), cr = order("createUnifiedLeadProfile")
    check("lead-intelligence: updateLeadProfile and createUnifiedLeadProfile ask requirePermission BEFORE the service client", up.perm > 0 && (up.svc < 0 || up.perm < up.svc) && cr.perm > 0 && (cr.svc < 0 || cr.perm < cr.svc), { up, cr })
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log(`WAVE159_A0B_FAIL — ${fails.slice(0, 12).join(" | ")}`)
  else console.log("WAVE159_A0B_PASS")
  console.log(`BLIND SPOTS: in-memory database (no row security, CHECK or FK; select("…", { count }) is not counted) — SIMULATED. Stubbed
  backends are COUNTED, not run: the model, dispatch, the action-ledger reservation (passed through), the compliance ledger, the
  client-message send (while the door is under test), the CDA correction/re-confirm bodies, the commission structure, the ISA
  policy resolution, the lifecycle transition, the MLS activation gate, the buyer search, TTS, the private upload, the listing reel
  dispatch and the deal-stage advance. The spoken name lookup filters a window of up to 200 name matches by reach (a tenant with more
  same-name contacts than that is not exercised). The held-send queue loader is a fixture (the filter on it is real). lib/teams/team-scope is a fixture. Grant-admitted seats in tenantAdminRefusal
  are not told apart (a granted lead keeps the grant's admission). The voice route and the three approvals routes' viewer hand-off
  are source checks; the brain's authority check itself is test:voice-command-coverage's. A refused attempt's receipt rows (the
  denial audit) are counted only for requirePermission. No live readback.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
