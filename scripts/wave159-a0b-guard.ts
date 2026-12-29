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
  structure: 0, isa: 0, lifecycle: 0, activation: 0, reopen: 0, reconfirm: 0, search: 0, upload: [] as Row[], storage: [] as string[], objects: new Set<string>(),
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
  // The stage engine — counted; it answers success only where a section turns `lifecycleOk` on (A0B-27's approvals).
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${S}.lifecycle++; return ${S}.lifecycleOk ? { success: true } : { success: false, error: "fixture: lifecycle reached" } }`,
  "lib/listings/listing-activation-gate.ts": `export async function assertListingActivationAllowed(){ ${S}.activation++; return { allowed: false, reason: "fixture: activation gate reached", refusals: [] } }`,
  "lib/listings/listing-compliance-loop.ts": `export async function runListingComplianceLoop(){ return { ok: true } }`,
  "lib/buyer-search/search-engine.ts": `export async function searchPropertiesCore(p){ ${S}.search++; ${S}.searchTenant = p?.brokerageId ?? "absent"; return { success: false, error: "fixture: search reached" } }`,
  "lib/voice/elevenlabs-tts.ts": `export async function synthesizeSpeech(){ return { success: true, audioBuffer: Buffer.from("fixture-audio") } }`,
  // A0B-23: the paid promo render behind cut_promo, and the stage engine behind kernel_resolve — counted, never run.
  "lib/video/listing-promo-reactor.ts": `export async function dispatchListingPromoVideo(){ ${S}.promo++; return { ok: true, status: "queued" } }`,
  "lib/transactions/stage-progression.ts": `export async function advanceStage(p){ ${S}.advance++; ${S}.advanced.push(p?.transactionId ?? null); return { success: true, newStage: p?.targetStage ?? null } }`,
  // The private upload — recorded. Like the real one: a signed link only when a lifetime is asked for, else the object's
  // docref:// reference (lib/storage/buckets.ts returns toDocumentRef when no signedTtlSeconds is given). Like Storage, an
  // upload with upsert OFF onto an object that already exists is refused (R-12): the object is never overwritten.
  "lib/storage/buckets.ts": `export async function uploadBufferToBucket(p){ const k = String(p.bucket) + "/" + String(p.path); const clash = p.upsert === false && ${S}.objects.has(k); ${S}.upload.push({ bucket: p.bucket, path: p.path, signedTtlSeconds: p.signedTtlSeconds, public: p.public, upsert: p.upsert, stored: !clash }); if (clash) return { ok: false, error: "The resource already exists (fixture: upsert off)" }; ${S}.objects.add(k); return p.signedTtlSeconds ? { ok: true, url: "https://signed.example/storage/v1/object/sign/" + p.bucket + "/" + p.path + "?token=fixture" } : { ok: true, url: "docref://" + p.bucket + "/" + String(p.path).split("/").map(encodeURIComponent).join("/") } }`,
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
// WAVE 159 RESUME — the Lead Desk (OC-15 / OC-17), the voice board (OC-8) and the weekly brief (OC-9).
const LD_A1 = id("4", 101), LD_A2 = id("4", 102), LD_B1 = id("4", 103), P_A_LEAD = id("4", 44), P_B_LEAD = id("4", 45), P_A_ASG = id("4", 46)
const DG_A1 = id("4", 111), DG_A2 = id("4", 112), DG_A3 = id("4", 113), DG_A4 = id("4", 114), DG_A5 = id("4", 115), DG_AX = id("4", 116), DG_B1 = id("4", 117)
const GD_BOOK = id("4", 121), M_LEAD_A1 = id("4", 131), ISA_SET_A = id("4", 141)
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
      { id: P_A1, brokerage_id: BA, contact_id: C_A1, lead_status: "new" }, { id: P_A_NOC, brokerage_id: BA, contact_id: null, lead_id: null, lead_status: "new" },
      { id: P_B1, brokerage_id: BB, contact_id: C_B1, lead_status: "new" },
      // A profile whose subject is still a LEAD (OC-15/OC-17): the Lead Desk's record, judged by the lead rule.
      { id: P_A_LEAD, brokerage_id: BA, contact_id: null, lead_id: LD_A1, lead_status: "new" }, { id: P_B_LEAD, brokerage_id: BB, contact_id: null, lead_id: LD_B1, lead_status: "new" },
      // A raw lead's profile naming neither a contact nor a lead row, assigned to a team-1 agent (agents.id) — still the Lead Desk's.
      { id: P_A_ASG, brokerage_id: BA, contact_id: null, lead_id: null, assigned_agent_id: AGA1, lead_status: "new" },
    ],
    global_settings: [{ id: GS_A, brokerage_id: BA, app_name: "Alder Realty", smtp_host: "smtp.example.test", smtp_password: SMTP_SECRET, ghl_api_key: CRM_SECRET }],
    // brokerage_id: NOT NULL on the live table (information_schema read 2026-12-07); runWeekInReview pins its gap read to the
    // agent's tenant since wave 159 lane 159C follow-up 4, so the row carries the tenant every live row carries.
    income_forecast_gap_analysis: [{ id: GAP_A1, agent_id: AGA1, brokerage_id: BA, ytd_gci_cents: 12_345_600, annual_goal_cents: 30_000_000, projected_year_end_cents: 20_000_000, gap_to_goal_cents: 10_000_000, weighted_30_cents: 1_000_000, computed_at: T0 }],
    income_gap_recommended_actions: [],
  // `B.m1350Missing` (A0B-28): the live shape while OWNER SQL m1350 is NOT applied — contacts.isa_user_id does not exist.
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...(B.m1350Missing ? { missingColumns: { contacts: ["isa_user_id"] } } : {}) })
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
  B.structure = 0; B.isa = 0; B.lifecycle = 0; B.activation = 0; B.reopen = 0; B.reconfirm = 0; B.search = 0; B.upload = []; B.storage = []; B.objects = new Set(); B.heldItems = null
  B.promo = 0; B.advance = 0; B.advanced = []; B.reads = []; B.lifecycleOk = false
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
/** The Lead Desk's rows (added per section, so no earlier case sees a lead): two of tenant A's unassigned, AI-ISA-owned leads
 *  (LD_A1 already greeted, LD_A2 not yet) and one of tenant B's. */
const leadRow = (lid: string, b: string, extra: Row = {}): Row => ({
  id: lid, brokerage_id: b, agent_id: null, contact_id: null, first_name: "Lia", last_name: "Lead", email: `lia${lid.slice(-3)}@example.test`,
  phone: null, email_verified: true, email_opt_out: false, direct_mail_opt_out: false, is_active: true, ai_isa_owner: true,
  lifecycle_state: "unconsented", lead_stage: "new", first_touched_at: null, first_touch_channel: null, ai_outreach_paused: false,
  dnc_status: null, enrichment_profile: {}, last_enriched_at: null, duplicate_of_lead_id: null, duplicate_of_contact_id: null, created_at: T0, ...extra,
})
function seedLeads() {
  const t = (B.mem as MemClient).tables as Record<string, Row[]>
  t.leads = [leadRow(LD_A1, BA, { first_touched_at: T0, first_touch_channel: "email" }), leadRow(LD_A2, BA), leadRow(LD_B1, BB)]
  t.lead_enrichment_queue = []; t.ai_isa_settings = []; t.isa_outreach_log = []; t.lead_conversation_history = []; t.vendor_usage_tracking = []
}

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
      !refused(x) && B.acm.length === 1 && JSON.stringify(B.acm[0]?.[5]) === JSON.stringify({ brokerageId: BA }), { x, acm: B.acm.map((a: unknown[]) => a[5]) })
    fresh(); x = await as(U_OWNA, () => approve("client_message", M_A2))
    check("A0B-02d POS — the tenant owner (leadership grant) approves the office-2 message", !refused(x) && B.acm.length === 1, x)
    fresh(); x = await as(U_BRKA1, () => reject("client_message", M_A2))
    check("A0B-02e NEG — the office-1 broker's REJECT of the office-2 message is refused before the ledger row and the reject", refused(x) && B.rcm.length === 0 && B.compliance === 0, { x, rcm: B.rcm.length })
    fresh(); x = await as(U_NOBRK, () => approve("client_message", M_A1))
    check("A0B-02f NEG — a broker with NO brokerage approves nothing (fail closed — it skipped every tenant check before)", refused(x) && B.acm.length === 0, x)
    // WAVE 159 round QZ (lane QA): the owner-ratified delegated-authority rule (directive §2 / QZ02 — "show decision cards to
    // eligible team lead, broker admin, compliance officer, assigned agent, TC and human ISA") replaced "an agent seat never
    // approves": an agent decides a routine message to a client ASSIGNED to them, and nothing else. The negative stays — an
    // unrelated agent of the SAME office is refused before the send — and the assigned agent is its control.
    fresh(); x = await as(U_AGA3, () => approve("client_message", M_A1))
    const agentOwn = await (async () => { fresh(); const y = await as(U_AGA1, () => approve("client_message", M_A1)); return { y, acm: B.acm.length } })()
    check("A0B-02g NEG — an agent decides only a client assigned to them: an unrelated agent of the same office is refused for scope (0 sends); the assigned agent decides it once (control)",
      refused(x) && /not assigned to you/.test(String((x.r as any)?.error)) && !refused(agentOwn.y) && agentOwn.acm === 1, { unrelated: x, own: agentOwn })
    fresh()
    // A message to a LEAD (never a contact) is lead work: THE lead rule decides it (lib/auth/lead-visibility.ts leadIdInScope —
    // the seat's lead-desk scope, then the one lead read inside the session tenant), not command-center's approver list.
    const leadMsg = (mid: string, leadId: string) => (T("agent_client_messages") as Row[]).push({ id: mid, brokerage_id: BA, status: "proposed", channel: "email", audience: "lead", recipient_lead_id: leadId, recipient_contact_id: null, entity_type: "lead", entity_id: leadId, agent_kind: "ai_isa", subject: "Hello", body: "A note from the team.", created_at: T0 })
    const M_LEAD_AX = id("4", 132)
    fresh(); seedLeads(); leadMsg(M_LEAD_A1, LD_A1); x = await as(U_BRKA1, () => approve("client_message", M_LEAD_A1))
    check("A0B-02h POS — a broker approves tenant A's message to tenant A's own lead: the lead rule admits it and the send is reached once, pinned to the session tenant",
      !refused(x) && B.acm.length === 1 && JSON.stringify(B.acm[0]?.[5]) === JSON.stringify({ brokerageId: BA }), { x, acm: B.acm.map((a: unknown[]) => a[5]) })
    fresh(); seedLeads(); leadMsg(M_LEAD_AX, LD_B1); x = await as(U_OWNA, () => approve("client_message", M_LEAD_AX))
    const crossLead = x
    fresh(); seedLeads(); leadMsg(M_LEAD_A1, LD_A1); B.refuse = "leads"; x = await as(U_OWNA, () => approve("client_message", M_LEAD_A1)); B.refuse = null
    check("A0B-02i NEG — a tenant-A message naming tenant B's lead is refused ('not in your brokerage'), and a refused lead read refuses ('could not be read'): 0 sends, 0 ledger rows each",
      refused(crossLead) && /not in your brokerage/.test(String((crossLead.r as any)?.error)) && refused(x) && /could not be read/.test(String((x.r as any)?.error)) && B.acm.length === 0 && B.compliance === 0,
      { crossLead, x, acm: B.acm.length })
    {
      const ccSrc = stripComments(raw("app/actions/command-center.ts"))
      const LEADS_READ = /\bfrom\s*\(\s*["'`]leads["'`]\s*\)/
      check("A0B-02j SOURCE (+ positive control) — command-center reads no `leads` row itself and asks leadIdInScope; the finder sees the old shape",
        !LEADS_READ.test(ccSrc) && /\bleadIdInScope\s*\(/.test(ccSrc) && LEADS_READ.test(`svc.from("leads").select("id")`), { leadsRead: LEADS_READ.test(ccSrc) })
      // The approver seats are DERIVED from the canonical money tier (CLAUDE.md §4), never a hand-typed roster: no string-literal
      // list of two or more seat names remains in the file. Positive control: the finder sees the list that stood here.
      const SEATS = new Set(["admin", "broker", "broker_owner", "broker_admin", "team_lead", "compliance_officer", "isa", "superadmin"])
      const typedRosters = (s: string) => [...s.matchAll(/\[\s*((?:["'][a-z_]+["']\s*,?\s*)+)\]/g)]
        .map((m) => [...m[1].matchAll(/["']([a-z_]+)["']/g)].map((x) => x[1])).filter((v) => v.filter((w) => SEATS.has(w)).length >= 2)
      // The door and the Command Center's approve buttons read ONE constant, derived in resolve-user-role from the money tier.
      const rurSrc = stripComments(raw("lib/auth/resolve-user-role.ts"))
      const catSrc = stripComments(raw("lib/marketing/content-catalog.ts"))
      check("A0B-02k SOURCE (+ positive control) — command-center's approver seats are AGENT_ACTION_APPROVER_USER_TYPES, derived from BROKERAGE_FINANCE_ADMIN_USER_TYPES by named subtraction and read by the catalog's buttons too; no hand-typed seat roster remains in either file",
        typedRosters(ccSrc).length === 0 && /\bAGENT_ACTION_APPROVER_USER_TYPES\.has\(role\)/.test(ccSrc) &&
          /AGENT_ACTION_APPROVER_USER_TYPES[^=]*=\s*new Set\(\s*\[\.\.\.BROKERAGE_FINANCE_ADMIN_USER_TYPES\]\.filter/.test(rurSrc) &&
          /\bAGENT_ACTION_APPROVER_USER_TYPES\.has\(viewer\.userType\)/.test(catSrc) && !/COMMAND_CENTER_APPROVER_TYPES/.test(catSrc) &&
          typedRosters(`if (!["admin", "broker", "broker_owner"].includes(role))`).length === 1,
        typedRosters(ccSrc))
    }
    // WAVE 159 round QZ (lane QA): these seats now decide a routine client message WITHIN their scope (the delegated-authority
    // rule, lib/kernel/approval-authority.ts authorizeDecisionActor — owner-ratified directive §2 / QZ02). Each is held to its
    // scope: the office-2 broker admin and the OTHER team's lead are refused for scope (0 sends); the lead of the agent's own team
    // and the compliance officer (no membership on record, so the seat's own reach decides) each decide it once.
    for (const [seat, label, admitted, why] of [[U_BRKA2, "an office-2 broker_admin", false, /outside your office|covers other offices/], [U_LEADA2, "the other team's team_lead", false, /outside your team|covers other offices or teams/],
      [U_LEADA1, "the agent's own team_lead", true, null], [U_COA, "a compliance_officer", true, null]] as const) {
      fresh(); x = await as(seat, () => approve("client_message", M_A1))
      check(admitted ? `A0B-02l POS — ${label} decides a routine message in their scope once (delegated authority, wave 159 QZ02)` : `A0B-02l NEG — ${label} is refused for scope: the decision is outside what they cover, 0 sends`,
        admitted ? !refused(x) && B.acm.length === 1 : refused(x) && B.acm.length === 0 && !!why && why.test(String((x.r as any)?.error)), x)
    }
    fresh(); x = await as(U_STAFF, () => approve("client_message", M_A1))
    check("A0B-02l POS — an admin seat (here platform staff whose user_type is admin) still passes the approver-seat gate (whatever the office rule then decides, it is not 'Not authorized to approve')",
      !/Not authorized to approve/.test(String((x.r as any)?.error ?? "")) && x.threw === null, x)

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
    // A CAMPAIGN (`em:`) is decided through the SESSION routes, which hand the campaign's own door (updateEmailCampaign) to the
    // cascade — the queue module never imports that cookie-session action (it is also reached from crons). So the campaign
    // cases below drive the real routes (POST /api/approvals/approve|reject) as the signed-in seat.
    const AP = await load("app/api/approvals/approve/route.ts"), RJ = await load("app/api/approvals/reject/route.ts")
    check("approvals approve / reject routes load", !AP.__err && !RJ.__err, AP.__err ?? RJ.__err)
    const viaRoute = async (mod: any, body: Record<string, unknown>) => {
      const res = await mod.POST(new Request("http://localhost/api/approvals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))
      const j = (await res.json()) as { success?: boolean; error?: string }
      return j?.success === true ? j : { success: false as const, error: j?.error, status: res.status }
    }
    fresh(); let x: { r: any; threw: string | null } = await as(U_BRKA1, () => viaRoute(AP, { id: `em:${EM_A2}` }))
    check("A0B-10a NEG (cross-office) — the office-1 broker approving an office-2 agent's email campaign is refused; nothing written",
      refused(x) && row("email_campaigns", EM_A2)?.approval_status === "pending" && wrote() === 0, { x, st: row("email_campaigns", EM_A2)?.approval_status })
    fresh(); x = await as(U_BRKA1, () => viaRoute(AP, { id: `em:${EM_A1}` }))
    check("A0B-10b POS — the office-1 broker approves the office-1 agent's campaign", !refused(x) && row("email_campaigns", EM_A1)?.approval_status === "approved", { x, st: row("email_campaigns", EM_A1)?.approval_status })
    fresh(); x = await as(U_CONA, () => viaRoute(AP, { id: `em:${EM_A1}` }))
    check("A0B-10c NEG — a CONTACT seat of the tenant (requireAuth admits any users row with a brokerage) approves nothing", refused(x) && row("email_campaigns", EM_A1)?.approval_status === "pending", x)
    fresh(); x = await as(U_BRKA1, () => AQ.cascadeReject(`nl:${NL_A2}`, ctx(U_BRKA1, "broker")))
    check("A0B-10d NEG (marketingCascade) — the office-1 broker rejecting an office-2 newsletter is refused; unchanged", refused(x) && row("newsletter_campaigns", NL_A2)?.approval_status === "pending_review" && wrote() === 0, x)
    fresh(); x = await as(U_BRKA1, () => AQ.cascadeCounterOffer(`of:${O_A2}`, ctx(U_BRKA1, "broker"), { counterPrice: 600000 }))
    check("A0B-10e NEG — the office-1 broker countering an office-2 listing's offer is refused before the counter", refused(x) && wrote() === 0 && row("offers", O_A2)?.status === "submitted", x)
    fresh(); x = await as(U_OWNA, () => viaRoute(AP, { id: `em:${EM_A2}` }))
    check("A0B-10f POS — the tenant owner approves the office-2 campaign", !refused(x) && row("email_campaigns", EM_A2)?.approval_status === "approved", x)
    fresh(); x = await as(U_OWNA, () => viaRoute(AP, { id: `em:${EM_B1}` }))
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
    // REPLACED (wave 159 resume, owner ruling OC-4): this case pinned "the compliance officer reviews a listing and does not
    // advance it" on approveOpenHouseMarketing — the default OC-4 reverses (they APPROVE a listing's marketing, A0B-27). The rule
    // that stands is that they never take a listing LIVE: asserted here on the coming-soon door, refused by the authority in its
    // own words before the stage read.
    fresh(); x = await as(U_COA, () => EE.activateComingSoon({ listingId: L_A1, role: "agent" }))
    check("A0B-12d NEG (replaced for OC-4) — the compliance officer does not take a listing live: coming-soon activation refused by authority (its own words, before the stage read), 0 transitions", refused(x) && B.lifecycle === 0 && /does not take a listing live|does not act on it as a party/.test(String((x.r as any)?.error)) /* 159F2: either the authority's words or the ONE reach rule's deal-act refusal, which now answers first */, x)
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
    // REPLACED (wave 159 resume, owner ruling OC-8). A0B-16f used to assert the board REFUSED the office-1 broker and a team lead
    // — this lane's earlier safe default, which the owner reversed. The RULE now: every voice seat opens it, cut to its reach
    // (the cuts themselves are A0B-24's canaries 27/28).
    check("A0B-16f POS (REPLACED — OC-8) — the office-1 broker and a team lead of a two-office tenant now open the board, cut to their office / team",
      (brk.r as any)?.ok === true && (brk.r as any)?.data?.scope === "offices" && (lead.r as any)?.ok === true && (lead.r as any)?.data?.scope === "teams", { brk: brk.r ?? brk.threw, lead: lead.r ?? lead.threw })
    check("A0B-16g POS — the tenant owner (grant) and the compliance officer (read) open the WHOLE board (tenant reach)",
      (own.r as any)?.ok === true && (own.r as any)?.data?.scope === "tenant" && (co.r as any)?.ok === true && (co.r as any)?.data?.scope === "tenant", { own: own.r ?? own.threw, co: co.r ?? co.threw })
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

  // ═══ A0B-24 — OC-8: the voice manager board, open to every voice seat and cut to its reach (owner canaries 27, 28) ═══════
  section("A0B-24 · OC-8 — manager_status opens to the owner, office brokers, team leads, agents and the lead desk, each cut to their reach (canaries 27, 28)")
  {
    const TC = await load("lib/voice/team-commands.ts")
    check("team-commands loads (A0B-24)", !TC.__err, TC.__err)
    const dg = (did: string, b: string, status: string, ie: Record<string, unknown>): Row => ({
      id: did, mission_id: null, brokerage_id: b, requesting_manager: "ai_isa", assigned_manager: "deal_coordinator", requested_capability: "deal.review",
      objective: "review", input_entities: ie, required_output: null, authority: null, budget: null, spent_usd: 0, spent_tokens: 0, deadline: null,
      status, result: null, evidence: null, state_changed_at: T0, completed_at: null, created_at: T0, updated_at: T0,
    })
    // Tenant A: a deal in office 1 / team 1 (DA1), a deal in office 2 / team 2 (DA2, escalated), an agentless contact (the lead
    // desk's), a subject-less tenant item, a lead, and an item naming TENANT B's deal; tenant B: its own deal. Two client messages
    // went out (office 1's and office 2's) for the activity half.
    const seedBoard = () => {
      const t = (B.mem as MemClient).tables as Record<string, Row[]>
      t.manager_delegations = [dg(DG_A1, BA, "REQUESTED", { transactionId: DA1 }), dg(DG_A2, BA, "ESCALATED", { transactionId: DA2 }), dg(DG_A3, BA, "REQUESTED", { contactId: C_A_NONE }),
        dg(DG_A4, BA, "REQUESTED", {}), dg(DG_A5, BA, "REQUESTED", { leadId: LD_A1 }), dg(DG_AX, BA, "REQUESTED", { transactionId: DB1 }), dg(DG_B1, BB, "REQUESTED", { transactionId: DB1 })]
      seedLeads()
      for (const m of t.agent_client_messages) if (m.id === M_A1 || m.id === M_A2 || m.id === M_B1) { m.status = "sent"; m.sent_at = T0 }
    }
    // Every table the board asks for is recorded (B.reads), so "no clone, consent, recording or spend was read" is a measurement.
    const counting = () => { const base = B.db(); return new Proxy(base, { get: (t: any, k) => (k === "from" ? (tb: string) => { B.reads.push(tb); return t.from(tb) } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }) }
    const PROTECTED = ["agent_voice_profiles", "agent_voice_consents", "agent_did_consents", "voice_clone_training", "voice_calls", "ai_tool_usage", "vendor_usage_tracking", "meter_readings"]
    let protectedReads: string[] = []
    const board = async (seat: string, b: string = BA, params: Record<string, unknown> = {}) => {
      fresh(); seedBoard()
      const x = await as(seat, () => TC.dispatchTeamCommand("manager_status", params, { brokerageId: b, agentUserId: seat }, counting()))
      protectedReads.push(...B.reads.filter((tb: string) => PROTECTED.includes(tb)))
      return x
    }
    const d = (x: { r: any; threw: string | null }) => ({ ok: x.r?.ok, scope: x.r?.data?.scope, open: x.r?.data?.open, attention: x.r?.data?.attention, spoken: x.threw ?? String(x.r?.spoken ?? "").slice(0, 120) })
    const owner = await board(U_OWNA), co = await board(U_COA), ownerB = await board(U_OWNB, BB)
    check("A0B-24a POS (canary 27) — the tenant owner opens the WHOLE board: all six of tenant A's open items, the escalated one flagged, tenant B's never counted",
      (owner.r as any)?.ok === true && (owner.r as any)?.data?.scope === "tenant" && (owner.r as any)?.data?.open === 6 && (owner.r as any)?.data?.attention === 1, d(owner))
    check("A0B-24b POS — the compliance officer reads the whole board (tenant reach, read); tenant B's owner reads only tenant B's one item",
      (co.r as any)?.data?.open === 6 && (ownerB.r as any)?.ok === true && (ownerB.r as any)?.data?.open === 1, { co: d(co), ownerB: d(ownerB) })
    const brk1 = await board(U_BRKA1), brk2 = await board(U_BRKA2), lead1 = await board(U_LEADA1), ag1 = await board(U_AGA1), isa = await board(U_ISAA)
    check("A0B-24c POS (canary 28) — the office-1 broker hears office 1's deal, the agentless contact and the lead (3; the office-2 deal, the subject-less item and the tenant-B id are cut); the office-2 broker admin hears office 2's (3, the escalated one flagged)",
      (brk1.r as any)?.data?.scope === "offices" && (brk1.r as any)?.data?.open === 3 && (brk1.r as any)?.data?.attention === 0 && (brk2.r as any)?.data?.open === 3 && (brk2.r as any)?.data?.attention === 1, { brk1: d(brk1), brk2: d(brk2) })
    check("A0B-24d POS (canary 28) — team lead 1 hears team 1's deal and the lead desk's contact (2 — an unassigned lead is the brokerage's, not a team's); agent A1 hears only their own deal (1); the lead desk hears the agentless contact and the lead (2)",
      (lead1.r as any)?.data?.scope === "teams" && (lead1.r as any)?.data?.open === 2 && (ag1.r as any)?.data?.scope === "own" && (ag1.r as any)?.data?.open === 1 && (isa.r as any)?.ok === true && (isa.r as any)?.data?.open === 2,
      { lead1: d(lead1), ag1: d(ag1), isa: d(isa) })
    const ven = await board(U_VENA), con = await board(U_CONA)
    check("A0B-24e NEG — a vendor and a contact (no oversight of anyone's work) are refused the board, in words", (ven.r as any)?.ok === false && (con.r as any)?.ok === false && /oversees none|couldn't/.test(String((ven.r as any)?.spoken)), { ven: d(ven), con: d(con) })
    fresh(); seedBoard(); B.refuse = "transactions"
    const blind = await as(U_BRKA1, () => TC.dispatchTeamCommand("manager_status", {}, { brokerageId: BA, agentUserId: U_BRKA1 }, svc()))
    check("A0B-24f NEG (fail closed) — when whose deal an item is cannot be read, the office broker's board is REFUSED, not read out unfiltered", (blind.r as any)?.ok === false && (blind.r as any)?.data?.open === undefined, d(blind))
    const xt = await board(U_OWNB, BA)
    check("A0B-24g NEG (cross-tenant) — tenant B's owner naming tenant A's brokerage hears nothing of it (their seat is not in that tenant)", (xt.r as any)?.ok === false && (xt.r as any)?.data?.open === undefined, d(xt))
    const actOwner = await board(U_OWNA, BA, { manager: "sphere of influence" }), actBrk1 = await board(U_BRKA1, BA, { manager: "sphere of influence" }), actAg2 = await board(U_AGA2, BA, { manager: "sphere of influence" })
    const recent = (x: { r: any }) =>((x.r?.data?.recent ?? []) as Array<{ subject?: { id?: string } }>).map((a) => a.subject?.id ?? null)
    check("A0B-24h (activity half) — naming a manager: the owner hears both offices' released client messages; the office-1 broker only office 1's (Ann); agent A2 only their own (Bob)",
      recent(actOwner).length === 2 && recent(actBrk1).length === 1 && recent(actBrk1)[0] === C_A1 && recent(actAg2).length === 1 && recent(actAg2)[0] === C_A2,
      { owner: recent(actOwner), brk1: recent(actBrk1), ag2: recent(actAg2), err: actOwner.threw ?? (actOwner.r as any)?.spoken?.slice(0, 160) })
    // OC-1 (lane 159A0's owner of record): the tenant-creation record names an owner who holds NO recorded leadership grant yet —
    // they open the whole board anyway (never locked out waiting for a row); a second broker_owner the record does NOT name, with
    // no grant and no office, gets no tenant reach (the type alone never suffices).
    const U_OWNR = id("a", 30), U_OWNX = id("a", 31)
    const boardOfRecord = async (seat: string) => {
      fresh(); seedBoard()
      const t = (B.mem as MemClient).tables as Record<string, Row[]>
      t.users.push({ ...t.users.find((u) => u.id === U_OWNA)!, id: U_OWNR }, { ...t.users.find((u) => u.id === U_OWNA)!, id: U_OWNX })
      const ba = t.brokerages.find((r) => r.id === BA)!
      ba.billing_metadata = { provisioning: { owner_user_id: U_OWNR } }
      const x = await as(seat, () => TC.dispatchTeamCommand("manager_status", {}, { brokerageId: BA, agentUserId: seat }, counting()))
      protectedReads.push(...B.reads.filter((tb: string) => PROTECTED.includes(tb)))
      return x
    }
    const rec = await boardOfRecord(U_OWNR), claim = await boardOfRecord(U_OWNX)
    check("A0B-24j POS (OC-1, canary 27) — the owner OF RECORD with no recorded grant opens the whole board (tenant scope, all six items)",
      (rec.r as any)?.ok === true && (rec.r as any)?.data?.scope === "tenant" && (rec.r as any)?.data?.open === 6, d(rec))
    check("A0B-24j NEG (OC-1) — a broker_owner the record does not name, with no grant and no office, is NOT tenant-wide (never all six items)",
      (claim.r as any)?.data?.scope !== "tenant" && (claim.r as any)?.data?.open !== 6, d(claim))
    check("A0B-24i — across every board above, not one voice-clone, consent, recording or spend table was read", protectedReads.length === 0, protectedReads)
    check("POSITIVE CONTROL — the read finder recognises a protected table", ["manager_delegations", "agent_voice_profiles"].filter((tb) => PROTECTED.includes(tb)).length === 1)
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
    seedLeads()
    const F3 = { own: await perm(U_AGA1, "edit", "lead_intelligence", P_A1), colleague: await perm(U_AGA2, "edit", "lead_intelligence", P_A1), noSubject: await perm(U_OWNA, "edit", "lead_intelligence", P_A_NOC), foreign: await perm(U_OWNA, "edit", "lead_intelligence", P_B1) }
    // REPLACED (wave 159 resume, owner rulings OC-15 / OC-17, and the coordinator's follow-up: "a Lead by definition names no
    // contact until it is promoted"). A0B-19c used to assert that a profile naming NO CONTACT was refused to everyone — this lane's
    // earlier default, which also turned test:ledger-receipts-acquisition red (an owner triaging a raw lead's profile). The RULE
    // now: the contact gate judges a profile that names a contact (this case); a profile that names none is the LEAD DESK's — the
    // owner (a tenant-wide lead-desk seat) triages the bare raw-lead profile, and the seats off the desk are refused (A0B-19n).
    check("A0B-19c family 3 (\"edit\",\"lead_intelligence\", a PROFILE id — updateLeadProfile) POS: the profile's contact's agent, and the owner on a raw lead's profile naming NO contact and NO lead (REPLACED: was refused — the Lead Desk works it); NEG: a colleague, another tenant's profile",
      F3.own.ok && !F3.colleague.ok && F3.noSubject.ok && F3.noSubject.audit === 0 && !F3.foreign.ok, F3)
    {
      const RL = {
        isa: await perm(U_ISAA, "edit", "lead_intelligence", P_A_NOC), lead1Asg: await perm(U_LEADA1, "edit", "lead_intelligence", P_A_ASG), ownerAsg: await perm(U_OWNA, "edit", "lead_intelligence", P_A_ASG),
        agentNoc: await perm(U_AGA1, "edit", "lead_intelligence", P_A_NOC), agentAsg: await perm(U_AGA1, "edit", "lead_intelligence", P_A_ASG), colleagueNoc: await perm(U_AGA2, "edit", "lead_intelligence", P_A_NOC),
        foreignOwnerNoc: await perm(U_OWNB, "edit", "lead_intelligence", P_A_NOC), foreignAgentAsg: await perm(U_AGB1, "edit", "lead_intelligence", P_A_ASG),
        lead1Pool: await perm(U_LEADA1, "edit", "lead_intelligence", P_A_NOC), lead2Asg: await perm(U_LEADA2, "edit", "lead_intelligence", P_A_ASG), coNoc: await perm(U_COA, "edit", "lead_intelligence", P_A_NOC),
      }
      check("A0B-19n POS (a raw lead's profile — no contact, no lead row) — the AI ISA seat on the unassigned profile, team lead 1 on the profile assigned to their team's agent, and the owner on it are admitted (the Lead Desk)",
        RL.isa.ok && RL.lead1Asg.ok && RL.ownerAsg.ok, { isa: RL.isa, lead1Asg: RL.lead1Asg, ownerAsg: RL.ownerAsg })
      check("A0B-19n NEG — an agent outside the lead desk (on the unassigned profile AND on the one assigned to them: agents see contacts only), another agent, tenant B's owner and tenant B's agent (another tenant's seat), team lead 1 on the brokerage's unassigned pool, team lead 2 on team 1's profile, and the compliance officer (off the lead desk) are refused — each refusal audited",
        !RL.agentNoc.ok && !RL.agentAsg.ok && !RL.colleagueNoc.ok && !RL.foreignOwnerNoc.ok && !RL.foreignAgentAsg.ok && !RL.lead1Pool.ok && !RL.lead2Asg.ok && !RL.coNoc.ok
        && [RL.agentNoc, RL.agentAsg, RL.foreignOwnerNoc, RL.lead1Pool].every((x) => x.audit === 1),
        { agentNoc: RL.agentNoc, agentAsg: RL.agentAsg, colleagueNoc: RL.colleagueNoc, foreignOwnerNoc: RL.foreignOwnerNoc, foreignAgentAsg: RL.foreignAgentAsg, lead1Pool: RL.lead1Pool, lead2Asg: RL.lead2Asg, coNoc: RL.coNoc })
      B.refuse = "users"
      const blindSeat = await perm(U_OWNA, "edit", "lead_intelligence", P_A_NOC)
      B.refuse = null
      check("A0B-19n NEG (fail closed) — when the seat cannot be read, the raw lead's profile is refused, not waved through", !blindSeat.ok, blindSeat)
    }
    const LP = { owner: await perm(U_OWNA, "edit", "lead_intelligence", P_A_LEAD), isa: await perm(U_ISAA, "edit", "lead_intelligence", P_A_LEAD), brk1: await perm(U_BRKA1, "edit", "lead_intelligence", P_A_LEAD),
      agent: await perm(U_AGA1, "edit", "lead_intelligence", P_A_LEAD), lead1: await perm(U_LEADA1, "edit", "lead_intelligence", P_A_LEAD), co: await perm(U_COA, "edit", "lead_intelligence", P_A_LEAD),
      foreignOwner: await perm(U_OWNB, "edit", "lead_intelligence", P_A_LEAD), foreignProfile: await perm(U_OWNA, "edit", "lead_intelligence", P_B_LEAD) }
    check("A0B-19i POS (OC-15/17 — the Lead Desk on a LEAD's profile) — the owner, the AI ISA seat and the office broker (lead-desk seats) are admitted",
      LP.owner.ok && LP.isa.ok && LP.brk1.ok && LP.owner.audit === 0, { owner: LP.owner, isa: LP.isa, brk1: LP.brk1 })
    check("A0B-19j NEG — an agent (agents see contacts only), team lead 1 (an unassigned lead is the brokerage's, not a team's), the compliance officer (off the lead desk), tenant B's owner, and tenant A's owner naming tenant B's lead profile are refused — each refusal audited",
      !LP.agent.ok && !LP.lead1.ok && !LP.co.ok && !LP.foreignOwner.ok && !LP.foreignProfile.ok && LP.agent.audit === 1, { agent: LP.agent, lead1: LP.lead1, co: LP.co, foreignOwner: LP.foreignOwner, foreignProfile: LP.foreignProfile })
    B.refuse = "leads"
    const blindLead = await perm(U_OWNA, "edit", "lead_intelligence", P_A_LEAD)
    B.refuse = null
    check("A0B-19k NEG (fail closed) — when the lead row cannot be read, the owner is refused, not waved through", !blindLead.ok && /could not be read/.test(String(blindLead.err)), blindLead)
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
      fresh(); seedLeads(); x = await as(U_ISAA, () => LI.updateLeadProfile(P_A_LEAD, { temperature: "warm" }))
      check("A0B-19l POS (caller, OC-17) — the AI ISA seat triages a LEAD's profile on the Lead Desk (temperature 'warm' written)", row("unified_lead_profile", P_A_LEAD)?.temperature === "warm", { x, profile: row("unified_lead_profile", P_A_LEAD) })
      fresh(); seedLeads(); x = await as(U_AGA1, () => LI.updateLeadProfile(P_A_LEAD, { temperature: "hot" }))
      check("A0B-19m NEG (caller) — an agent writing a LEAD's profile is refused and nothing is written (agents see contacts only)", refused(x) && wrote("unified_lead_profile") === 0, { x, writes: wrote("unified_lead_profile") })
      fresh(); seedLeads(); x = await as(U_OWNA, () => LI.updateLeadProfile(P_A_NOC, { temperature: "hot" }))
      check("A0B-19o POS (caller — test:ledger-receipts-acquisition's shape) — the owner triages a raw lead's profile that names no contact and no lead (temperature 'hot' written)", row("unified_lead_profile", P_A_NOC)?.temperature === "hot", { x, profile: row("unified_lead_profile", P_A_NOC) })
      fresh(); seedLeads(); const xa = await as(U_AGA1, () => LI.updateLeadProfile(P_A_NOC, { temperature: "hot" }))
      const wAgent = wrote("unified_lead_profile")
      fresh(); seedLeads(); const xb = await as(U_OWNB, () => LI.updateLeadProfile(P_A_NOC, { temperature: "hot" }))
      check("A0B-19o NEG (caller) — an agent outside the lead desk and tenant B's owner writing that raw lead's profile are refused, and nothing is written",
        refused(xa) && wAgent === 0 && refused(xb) && wrote("unified_lead_profile") === 0 && row("unified_lead_profile", P_A_NOC)?.temperature === undefined, { xa, xb, wAgent, writes: wrote("unified_lead_profile") })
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
  section("A0B-21 · §7.2 + OC-9 — the GCI brief's audio: private, a 48-hour door for its recipient only, revocable at once (canaries 30, 31)")
  {
    const WR = await load("lib/kernel/week-in-review.ts"), SD = await load("lib/storage/signed-doc-url.ts"), RR = await load("lib/auth/resolve-user-role.ts")
    check("week-in-review and the document door load", !WR.__err && !SD.__err && !RR.__err, WR.__err ?? SD.__err ?? RR.__err)
    fresh(); (B.mem as MemClient).tables.generated_documents = []
    process.env.ELEVENLABS_API_KEY = "fixture-not-a-key"
    const x = await as(null, () => WR.runWeekInReview(svc(), new Date(T0)))
    delete process.env.ELEVENLABS_API_KEY
    const note = T("notifications").find((n) => n.type === "week_in_review")
    const body = String(note?.body ?? "")
    const brief = T("generated_documents").find((g) => g.document_type === SD.WEEK_REVIEW_AUDIO_DOCUMENT_TYPE)
    const href = (/\/api\/documents\/open\?ref=[^\s"'<>]+/.exec(body) ?? [""])[0]
    check("A0B-21a NEG — no PUBLIC storage call and no getPublicUrl: the audio never lands in a public bucket", B.storage.length === 0, { storage: B.storage })
    // REPLACED (wave 159 resume, owner ruling OC-9). A0B-21b used to assert a ONE-HOUR signed storage link in the brief — this
    // lane's earlier default, which the owner reversed to 48 hours, revocable. The RULE now: no storage link is minted at upload
    // and none is sent; the brief is registered for its recipient and the notification carries only the sign-in door.
    const hours = (SD.WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS ?? 0) / 3600
    check("A0B-21b POS (REPLACED — OC-9) — the audio is stored privately WITHOUT a storage link, registered once for agent A1 in tenant A (issued at this run), and the brief carries only the sign-in door, saying the window from the one constant",
      B.upload.length === 1 && B.upload[0].bucket === "documents" && B.upload[0].signedTtlSeconds === undefined && !!brief && brief.brokerage_id === BA && brief.agent_id === AGA1
        && (brief.metadata as any)?.issued_at === T0 && (brief.metadata as any)?.revoked_at === null && !!href && body.includes(`for ${hours} hours`) && !/https?:\/\//.test(body) && !/token=/.test(body),
      { x: x.threw ?? (x.r as any), upload: B.upload, brief, body: body.slice(-200) })
    check("A0B-21c — the one window constant is the owner's 48 hours, and no storage-link ceiling was raised to carry it (the 1-hour ceiling stands)", hours === 48 && SD.DOC_LINK_TTL_CEILING_SECONDS === 3600, { hours, ceiling: SD.DOC_LINK_TTL_CEILING_SECONDS })

    // The door, driven: the real openDocumentReference, the real seat / tenant / path checks, permissive general rules (so the brief's
    // own rule is what decides), a counted signer, and a clock DERIVED from the issue time and the one constant.
    const issued = Date.parse(T0), W = (SD.WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS ?? 0) * 1000, HOUR = 3_600_000
    const signs: number[] = []
    const userTypeOf = (u: string) => String(T("users").find((r) => r.id === u)?.user_type ?? "")
    const rules = { dealRead: async () => ({ ok: true, read: true }), partnerLane: async () => ({ ok: true, granted: true }), tenantAdminUserTypes: RR.TENANT_ADMIN_USER_TYPES,
      financeReaderUserTypes: RR.TENANT_ADMIN_USER_TYPES, clientVisibleDealDocument: () => true }
    const sealer = { seal: (s: string) => "sealed:" + Buffer.from(s).toString("base64"), open: (s: string) => (s.startsWith("sealed:") ? Buffer.from(s.slice(7), "base64").toString() : null), isSealed: (s: string) => s.startsWith("sealed:") }
    // The door's legacy-URL fallback asks PostgREST `.like()`, which the in-memory client spells `.ilike()` (same % / _ grammar):
    // a chain-preserving wrapper maps the one onto the other, nothing else changes.
    const withLike = (c: any): any => {
      const wrapB = (bld: any): any => new Proxy(bld, { get: (t: any, k) => (k === "like" ? (col: string, p: string) => wrapB(t.ilike(col, p)) : k === "then" ? t.then.bind(t) : typeof t[k] === "function" ? (...a: unknown[]) => { const r = t[k](...a); return r === t ? wrapB(t) : r } : t[k]) })
      return new Proxy(c, { get: (t: any, k) => (k === "from" ? (tb: string) => wrapB(t.from(tb)) : typeof t[k] === "function" ? t[k].bind(t) : t[k]) })
    }
    const open = async (seat: string | null, at: number, b: string = BA, grant?: string, h: string = href) => {
      const deps = { actor: async () => (seat ? { ok: true, actor: { userId: seat, brokerageId: b, userType: userTypeOf(seat) } } : { ok: false, reason: "unauthenticated" }), db: withLike(svc()), rules, sealer,
        sign: async (bk: string, p: string, ttl: number) => { signs.push(ttl); return { ok: true, url: `https://signed.example/${bk}/${p}?ttl=${ttl}`, ttlSeconds: ttl } }, now: () => new Date(at) }
      return (await as(seat, () => SD.openDocumentReference(deps, h, grant))).r as any
    }
    const at47 = issued + W - HOUR, at49 = issued + W + HOUR
    signs.length = 0
    const r47 = await open(U_AGA1, at47)
    check("A0B-21d POS (canary 30) — the recipient opens the brief one hour before the window closes (47 h): one 5-minute storage link is minted, nothing longer",
      r47?.status === 302 && signs.length === 1 && signs[0] === SD.DOC_VIEW_TTL_SECONDS && r47?.ttlSeconds === SD.DOC_VIEW_TTL_SECONDS, { r47, signs })
    signs.length = 0
    const r49 = await open(U_AGA1, at49)
    check("A0B-21e NEG (canary 30) — the same recipient one hour after the window closes (49 h): not available, no link minted", r49?.status === 404 && signs.length === 0, { r49, signs })
    signs.length = 0
    const others = { owner: await open(U_OWNA, at47), colleague: await open(U_AGA2, at47), brk1: await open(U_BRKA1, at47), co: await open(U_COA, at47), foreignOwner: await open(U_OWNB, at47, BB), anon: await open(null, at47) }
    check("A0B-21f NEG — inside the window, nobody but the recipient opens it: the owner, a colleague, the office broker, the compliance officer (owner-private finance is not a roster's), tenant B's owner, and no session (401) — 0 links minted",
      others.owner?.status === 404 && others.colleague?.status === 404 && others.brk1?.status === 404 && others.co?.status === 404 && others.foreignOwner?.status === 404 && others.anon?.status === 401 && signs.length === 0,
      Object.fromEntries(Object.entries(others).map(([k, v]) => [k, v?.status])))
    // A share grant (the only way an outside recipient opens anything) cannot open it: no share purpose lists the brief. Positive
    // control: the same grant path opens a BOOK row in the same tenant, so the 404 is the brief's rule and not a broken path.
    const t = (B.mem as MemClient).tables as Record<string, Row[]>
    const bookRef = SD.toDocumentRef("documents", `${BA}/books/book-1.pdf`)
    t.generated_documents.push({ id: GD_BOOK, brokerage_id: BA, agent_id: AGA1, document_type: "book", blob_url: bookRef, metadata: {}, transaction_id: null, contact_id: null })
    const briefRef = SD.parseDocumentRef(href) ? SD.toDocumentRef(SD.parseDocumentRef(href).bucket, SD.parseDocumentRef(href).path) : ""
    const grants = ["appraiser_packet", "lead_magnet", "market_report", "book", "client_presentation"].map((p) => SD.mintDocumentShareGrant(sealer, { ref: briefRef, purpose: p, brokerageId: BA, rowId: brief?.id ?? "", now: new Date(at47) }))
    signs.length = 0
    // One at a time: `as` silences the console for the call's duration, so concurrent calls would leave it silenced.
    const viaGrant: any[] = []
    for (const g of grants as any[]) viaGrant.push(g?.ok ? await open(null, at47, BA, g.grant) : { status: "unminted" })
    const bookGrant = SD.mintDocumentShareGrant(sealer, { ref: bookRef, purpose: "book", brokerageId: BA, rowId: GD_BOOK, now: new Date(at47) })
    const saveHref = href
    const bookOpen = await (async () => { const deps = { actor: async () => ({ ok: false, reason: "unauthenticated" }), db: withLike(svc()), rules, sealer, sign: async (bk: string, p: string, ttl: number) => ({ ok: true, url: `https://signed.example/${bk}/${p}`, ttlSeconds: ttl }), now: () => new Date(at47) }
      return (await as(null, () => SD.openDocumentReference(deps, SD.documentOpenHref(bookRef), (bookGrant as any).grant))).r as any })()
    check("A0B-21g NEG — every generated-document share grant naming the brief (5 purposes, valid seal, in the window) is refused: 404, no link minted; POSITIVE CONTROL: a book grant opens the book (302)",
      viaGrant.every((v: any) => v?.status === 404) && signs.length === 0 && bookOpen?.status === 302 && saveHref === href, { viaGrant: viaGrant.map((v: any) => v?.status), book: bookOpen?.status })

    // Revocation: only the recipient, at once, counted; the door refuses on the very next click.
    const NA = await load("app/actions/notifications.ts")
    check("notifications actions load", !NA.__err, NA.__err)
    const writesOnBriefs = () => (B.mem as MemClient).writes.filter((w) => w.table === "generated_documents" && w.matched > 0).length
    const w0 = writesOnBriefs()
    const notMine = { colleague: await as(U_AGA2, () => NA.revokeWeekReviewAudioLinkAction(href)), owner: await as(U_OWNA, () => NA.revokeWeekReviewAudioLinkAction(href)), foreign: await as(U_OWNB, () => NA.revokeWeekReviewAudioLinkAction(href)) }
    check("A0B-21h NEG (canary 31) — a colleague, the tenant owner and tenant B's owner cannot revoke agent A1's brief: refused in the same words as a missing brief, nothing written, the brief still open",
      Object.values(notMine).every((v) => refused(v)) && writesOnBriefs() === w0 && !(row("generated_documents", brief?.id ?? "")?.metadata as any)?.revoked_at,
      Object.fromEntries(Object.entries(notMine).map(([k, v]) => [k, (v.r as any)?.error ?? v.threw])))
    // LAW 5 evidence (follow-up): the revoke runs under withActionLedger. A refused attempt did nothing, so no row claims it.
    const REVOKE_ACTION = "document.week_review_link.revoke"
    const revokeRows = (docId?: string) => T("agent_action_ledger").filter((l) => l.action === REVOKE_ACTION && (!docId || l.subject_id === docId))
    check("A0B-21s NEG (evidence) — the three refused revokes (colleague, tenant owner, tenant B's owner) leave NO ledger row claiming a revoke",
      revokeRows().length === 0, revokeRows())
    const mine = await as(U_AGA1, () => NA.revokeWeekReviewAudioLinkAction(href))
    const revokedAt = (row("generated_documents", brief?.id ?? "")?.metadata as any)?.revoked_at
    signs.length = 0
    const afterRevoke = await open(U_AGA1, issued + HOUR)
    check("A0B-21i POS + NEG (canary 31) — the recipient revokes it (one counted write), and one hour into the 48 the door already refuses: 404, no link minted",
      (mine.r as any)?.success === true && writesOnBriefs() === w0 + 1 && !!revokedAt && afterRevoke?.status === 404 && signs.length === 0, { mine: mine.r ?? mine.threw, revokedAt, afterRevoke, signs })
    // The recipient's revoke left ONE ledger row: who (the session's own human, no acting-as), which brief (the document id —
    // never the URL or its token), which rule (OC-9), what happened (executed / revoked), claimed once per brief.
    const lr = revokeRows(brief?.id ?? "")
    const l0 = (lr[0] ?? {}) as Row
    const det = (l0.detail ?? {}) as Record<string, unknown>
    const l0Snap = JSON.stringify(l0)
    const leakText = JSON.stringify(revokeRows())
    const briefPath = SD.parseDocumentRef(href)?.path ?? "\u0000"
    check("A0B-21t POS (evidence) — the recipient's revoke leaves exactly ONE ledger row: actor = the session's human (user, agent A1), subject = the brief's document id, rule = the recipient revokes their own link (OC-9), outcome executed / revoked; the row carries no URL, path or token",
      revokeRows().length === 1 && lr.length === 1 && l0.brokerage_id === BA && l0.actor_type === "user" && l0.actor_user_id === U_AGA1 && l0.actor_agent_id === AGA1
        && l0.subject_type === "generated_document" && l0.subject_id === brief?.id && (l0.subject_ref ?? null) === null
        && l0.status === "executed" && l0.outcome === "revoked" && l0.reason_code === "HUMAN_REQUESTED"
        && /OC-9/.test(String(det.permitted_by ?? "")) && det.session_user_id === U_AGA1 && det.acting_as === false && det.document_id === brief?.id
        && !!l0.idempotency_key && String(l0.idempotency_key).includes(String(brief?.id ?? "?"))
        && !leakText.includes(briefPath) && !/docref|\/api\/documents\/open|week-review\//.test(leakText),
      { rows: revokeRows() })
    const again = await as(U_AGA1, () => NA.revokeWeekReviewAudioLinkAction(href))
    check("A0B-21j — revoking again is idempotent (success, no second write)", (again.r as any)?.success === true && writesOnBriefs() === w0 + 1, again.r ?? again.threw)
    const lr2 = revokeRows()
    check("A0B-21u (evidence) — the second revoke REPLAYS the claimed row: still ONE ledger row, unchanged (executed / revoked, one attempt), and the brief's revoked_at did not move",
      lr2.length === 1 && !!l0.id && JSON.stringify(lr2[0]) === l0Snap && lr2[0].status === "executed" && lr2[0].outcome === "revoked"
        && (row("generated_documents", brief?.id ?? "")?.metadata as any)?.revoked_at === revokedAt,
      { rows: lr2, revokedAt: (row("generated_documents", brief?.id ?? "")?.metadata as any)?.revoked_at })
    // ═══ R-12 (independent review, HYPOTHESIS — driven): a revoked brief must never come back, for another 48 hours or ever ═══
    // REPLACED A0B-21k. It asserted that re-registering the same week's object RE-ISSUES the same row with a fresh window, and it
    // did so right after the recipient had REVOKED that row — so it pinned the defect R-12 names (the UPDATE wrote
    // `revoked_at: null` and a new `issued_at`). The rule now (OC-9): revocation is terminal for the issued link; a re-issue is a
    // NEW record on a NEW object (new id, new 48-hour window), and no write touches an issued record's revoked_at or issued_at.
    // Driven through the real RUN (the register is module-private): the week's notification — the run's skip key — is MISSING
    // (its insert was refused, or it was deleted) and the run comes round again. To land the re-run on the SAME object the
    // revoked record names, the run's token generator is pinned to that issue's token for the one run.
    const tb = (B.mem as MemClient).tables as Record<string, Row[]>
    const tokenOf = (r: string) => (/-([0-9a-f]{32})\.mp3$/.exec(SD.parseDocumentRef(r)?.path ?? "") ?? [])[1] ?? ""
    const asUuid = (t: string) => `${t.slice(0, 8)}-${t.slice(8, 12)}-${t.slice(12, 16)}-${t.slice(16, 20)}-${t.slice(20)}`
    const rerunOnto = async (at: number, token: string | null) => {
      tb.notifications = (tb.notifications ?? []).filter((n) => n.type !== "week_in_review")
      const c = globalThis.crypto as any
      const orig = c.randomUUID
      if (token) c.randomUUID = () => asUuid(token)
      process.env.ELEVENLABS_API_KEY = "fixture-not-a-key"
      try { return await as(null, () => WR.runWeekInReview(svc(), new Date(at))) } finally { delete process.env.ELEVENLABS_API_KEY; c.randomUUID = orig }
    }
    const noteBody = () => String(T("notifications").find((n) => n.type === "week_in_review")?.body ?? "")
    const metaNow = () => JSON.stringify(row("generated_documents", brief?.id ?? "")?.metadata ?? null)
    const namingOld = () => T("generated_documents").filter((g) => g.blob_url === briefRef).length
    const oldMeta = metaNow()
    const oldPath = SD.parseDocumentRef(briefRef)?.path ?? ""
    // (a) the object is still stored: Storage refuses the overwrite (upsert off), so the run sends the text brief only.
    B.upload = []
    const reA = await rerunOnto(issued + 2 * HOUR, tokenOf(briefRef))
    const upA = B.upload[0] ?? {}
    const bodyA = noteBody()
    signs.length = 0
    const reOpenA = await open(U_AGA1, issued + 2 * HOUR + 60_000)
    check("A0B-21k NEG (REPLACED — R-12) — a re-run forced onto the SAME issued object: Storage refuses the overwrite (upsert off) and the run sends the text brief only (no listen link); the revoked record keeps its revoked_at and ORIGINAL issued_at, no second row names it, and its URL stays dead (404, no link minted)",
      !!oldPath && upA.path === oldPath && upA.stored === false && bodyA.length > 0 && !/\/api\/documents\/open/.test(bodyA)
        && metaNow() === oldMeta && namingOld() === 1 && reOpenA?.status === 404 && signs.length === 0,
      { reA: reA.threw ?? (reA.r as any), upA, bodyA: bodyA.slice(-160), meta: metaNow(), reOpenA: reOpenA?.status, signs })
    // (b) the object is gone from storage (a clean-up removed it) and a re-run lands on that name again: the upload goes through
    // and the REGISTER refuses — a record already names the object, and no write re-issues an issued record.
    B.objects.delete(`documents/${oldPath}`)
    B.upload = []
    const reB = await rerunOnto(issued + 2 * HOUR + 10 * 60_000, tokenOf(briefRef))
    const upB = B.upload[0] ?? {}
    const bodyB = noteBody()
    signs.length = 0
    const reOpenB = await open(U_AGA1, issued + 2 * HOUR + 11 * 60_000)
    check("A0B-21k2 NEG (R-12) — the same with the object gone from storage, so the upload goes through: the REGISTER refuses (a record already names that object) — text brief only, the revoked record unchanged, one row naming it, its URL dead (404, no link minted)",
      upB.path === oldPath && upB.stored === true && bodyB.length > 0 && !/\/api\/documents\/open/.test(bodyB)
        && metaNow() === oldMeta && namingOld() === 1 && reOpenB?.status === 404 && signs.length === 0,
      { reB: reB.threw ?? (reB.r as any), upB, bodyB: bodyB.slice(-160), meta: metaNow(), reOpenB: reOpenB?.status, signs })

    // The run's own re-issue path, unforced: three hours after the first issue the run comes round again with the notification
    // missing. Real runWeekInReview, real register, real door.
    const rerunAt = issued + 3 * HOUR
    B.upload = []
    const rerun = await rerunOnto(rerunAt, null)
    const rerunUploads = [...B.upload]
    const body2 = String(T("notifications").find((n) => n.type === "week_in_review")?.body ?? "")
    const href2 = (/\/api\/documents\/open\?ref=[^\s"'<>]+/.exec(body2) ?? [""])[0]
    const ref2 = SD.parseDocumentRef(href2) ? SD.toDocumentRef(SD.parseDocumentRef(href2).bucket, SD.parseDocumentRef(href2).path) : ""
    const briefs = T("generated_documents").filter((g) => g.document_type === SD.WEEK_REVIEW_AUDIO_DOCUMENT_TYPE && g.agent_id === AGA1)
    const brief2 = briefs.find((g) => g.id !== brief?.id)
    const oldNow = row("generated_documents", brief?.id ?? "")
    signs.length = 0
    const oldAfter = await open(U_AGA1, rerunAt + HOUR)
    const oldSigns = signs.length
    signs.length = 0
    const newAfter = await open(U_AGA1, rerunAt + HOUR, BA, undefined, href2)
    check("A0B-21l NEG (R-12, the hypothesis driven) — issue → revoke → the run's re-issue path: the REVOKED link stays dead an hour after the re-run (404, no link minted); the old record keeps revoked_at and its original issued_at",
      oldAfter?.status === 404 && oldSigns === 0 && !!(oldNow?.metadata as any)?.revoked_at && (oldNow?.metadata as any)?.issued_at === T0,
      { oldAfter: oldAfter?.status, oldSigns, oldMeta: oldNow?.metadata, rerun: rerun.threw ?? (rerun.r as any) })
    check("A0B-21l POS — the re-run issues a NEW record on a NEW object (new id, its own reference, issued at the re-run, not revoked) and its link opens for the recipient (302)",
      !!brief2 && brief2.id !== brief?.id && !!ref2 && ref2 !== briefRef && brief2.blob_url === ref2 && (brief2.metadata as any)?.issued_at === new Date(rerunAt).toISOString()
        && !(brief2.metadata as any)?.revoked_at && newAfter?.status === 302 && briefs.length === 2,
      { brief2, ref2, briefRef, newAfter: newAfter?.status, n: briefs.length })
    signs.length = 0
    const others2 = { colleague: await open(U_AGA2, rerunAt + HOUR, BA, undefined, href2), owner: await open(U_OWNA, rerunAt + HOUR, BA, undefined, href2), brk1: await open(U_BRKA1, rerunAt + HOUR, BA, undefined, href2), foreignOwner: await open(U_OWNB, rerunAt + HOUR, BB, undefined, href2), anon: await open(null, rerunAt + HOUR, BA, undefined, href2) }
    check("A0B-21l NEG — a second listener on the NEW link is refused: a colleague, the tenant owner, the office broker, tenant B's owner (404) and no session (401) — 0 links minted",
      others2.colleague?.status === 404 && others2.owner?.status === 404 && others2.brk1?.status === 404 && others2.foreignOwner?.status === 404 && others2.anon?.status === 401 && signs.length === 0,
      Object.fromEntries(Object.entries(others2).map(([k, v]) => [k, v?.status])))

    // The NEW record's window runs from ITS OWN original issue, by the one constant — and a later register cannot move it.
    const W2 = (SD.WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS ?? 0) * 1000
    const n47 = await open(U_AGA1, rerunAt + W2 - HOUR, BA, undefined, href2)
    // Just before the close, a run lands on the new object's name again (object cleaned out of storage, so the upload goes
    // through and the register is what answers): it must not extend the window.
    B.objects.delete(`documents/${SD.parseDocumentRef(ref2)?.path ?? ""}`)
    const ext = await rerunOnto(rerunAt + W2 - 30 * 60_000, tokenOf(ref2))
    const extBody = noteBody()
    const n49 = await open(U_AGA1, rerunAt + W2 + HOUR, BA, undefined, href2)
    check("A0B-21m — the new link opens at 47 h of ITS issue and is refused at 49 h; a run landing on it again just before the close is refused at the register (text brief only) and does not move its issued_at (no extension)",
      n47?.status === 302 && !/\/api\/documents\/open/.test(extBody) && extBody.length > 0 && (row("generated_documents", brief2?.id ?? "")?.metadata as any)?.issued_at === new Date(rerunAt).toISOString()
        && T("generated_documents").filter((g) => g.blob_url === ref2).length === 1 && n49?.status === 404,
      { n47: n47?.status, ext: ext.threw ?? (ext.r as any), extBody: extBody.slice(-160), n49: n49?.status })

    // Cannot be guessed or extended: the object name carries a per-issue random token, the door URL carries no signature to
    // replay, and the storage link the door mints never outlives the 48-hour window (clamped to the seconds left).
    const guessed = SD.documentOpenHref(SD.toDocumentRef("documents", `week-review/${BA}/${AGA1}-${(oldNow?.metadata as any)?.iso_week ?? ""}.mp3`))
    signs.length = 0
    const guessOpen = await open(U_AGA1, rerunAt + HOUR, BA, undefined, guessed)
    const guessSigns = signs.length
    signs.length = 0
    const lastMinute = await open(U_AGA1, rerunAt + W2 - 60_000, BA, undefined, href2)
    const tenBefore = await open(U_AGA1, rerunAt + W2 - 10 * 60_000, BA, undefined, href2)
    check("A0B-21n — the URL cannot be guessed or extended: each issue's object carries its own 128-bit token (two issues, two tokens); the predictable name (tenant / agent / week) opens nothing; the door URL carries no signature, token or expiry to replay; a link minted 60 s before the close lives 60 s, one minted 10 minutes before lives the usual 5 minutes",
      tokenOf(briefRef).length === 32 && tokenOf(ref2).length === 32 && tokenOf(briefRef) !== tokenOf(ref2) && guessOpen?.status === 404 && guessSigns === 0
        && !/token=|signature=|[?&](exp|sig|expires)=/i.test(href2) && lastMinute?.status === 302 && signs[0] === 60 && tenBefore?.status === 302 && signs[1] === SD.DOC_VIEW_TTL_SECONDS,
      { briefRef, ref2, guessOpen: guessOpen?.status, href2, signs })

    // Revocation is terminal for the OBJECT the URL names: even if some other writer put a second, open row on the revoked
    // object, the door does not re-open it. Positive control: that same open row, alone, opens (so the 404 is the revocation).
    const GD_DUP = id("4", 161)
    tb.generated_documents.push({ id: GD_DUP, brokerage_id: BA, agent_id: AGA1, document_type: SD.WEEK_REVIEW_AUDIO_DOCUMENT_TYPE, blob_url: briefRef,
      metadata: { source: "week_in_review", issued_at: new Date(rerunAt).toISOString(), revoked_at: null }, transaction_id: null, contact_id: null })
    signs.length = 0
    const dupOpen = await open(U_AGA1, rerunAt + HOUR)
    const dupSigns = signs.length
    const revokedRow = tb.generated_documents.find((g) => g.id === brief?.id)
    tb.generated_documents = tb.generated_documents.filter((g) => g.id !== brief?.id)
    const dupAlone = await open(U_AGA1, rerunAt + HOUR)
    if (revokedRow) tb.generated_documents.push(revokedRow)
    tb.generated_documents = tb.generated_documents.filter((g) => g.id !== GD_DUP)
    check("A0B-21o NEG (+ positive control) — a second OPEN row on the revoked object does not re-open it (404, no link minted); the same row with no revoked record beside it opens (302)",
      dupOpen?.status === 404 && dupSigns === 0 && dupAlone?.status === 302, { dupOpen: dupOpen?.status, dupSigns, dupAlone: dupAlone?.status })

    // Where the bytes live: the PRIVATE `documents` bucket (live: public = false; no storage policy names it — LIVE READ in the
    // report), under week-review/<tenant>/, one object per issue, never overwritten — never the public media bucket.
    const up = rerunUploads[0] ?? {}
    check("A0B-21p — the re-run stored its bytes in the private document bucket under week-review/<tenant>/, as a NEW object (upsert off — a revoked object is never overwritten), with no storage link and no public flag; no public storage call",
      rerunUploads.length === 1 && up.stored === true && up.bucket === "documents" && up.public === undefined && up.upsert === false && up.signedTtlSeconds === undefined
        && String(up.path ?? "").startsWith(`week-review/${BA}/${AGA1}-`) && /-[0-9a-f]{32}\.mp3$/.test(String(up.path ?? "")) && B.storage.length === 0,
      { upload: rerunUploads, storage: B.storage })
    // The window runs from the ORIGINAL issue, driven through the real door: a record inserted at T0 (created_at) whose
    // metadata.issued_at some later writer moved forward 24 h still closes 48 h after its insert. Positive control: the same
    // record with no insert time beside it reads the moved value and opens at that hour (so the 404 is the original-issue rule).
    const GD_MOVED = id("4", 162)
    const movedRef = SD.toDocumentRef("documents", `week-review/${BA}/${AGA1}-W-${"a".repeat(32)}.mp3`)
    const movedHref = SD.documentOpenHref(movedRef)
    const movedMeta = { source: "week_in_review", issued_at: new Date(issued + 24 * HOUR).toISOString(), revoked_at: null }
    tb.generated_documents.push({ id: GD_MOVED, brokerage_id: BA, agent_id: AGA1, document_type: SD.WEEK_REVIEW_AUDIO_DOCUMENT_TYPE, blob_url: movedRef,
      created_at: T0, metadata: movedMeta, transaction_id: null, contact_id: null })
    const mv47 = await open(U_AGA1, issued + W - HOUR, BA, undefined, movedHref)
    signs.length = 0
    const mv49 = await open(U_AGA1, issued + W + HOUR, BA, undefined, movedHref)
    const mv49Signs = signs.length
    const movedRow = tb.generated_documents.find((g) => g.id === GD_MOVED)
    if (movedRow) delete movedRow.created_at
    const mv49NoInsert = await open(U_AGA1, issued + W + HOUR, BA, undefined, movedHref)
    tb.generated_documents = tb.generated_documents.filter((g) => g.id !== GD_MOVED)
    check("A0B-21q — the window is measured from the record's ORIGINAL issue (the earlier of issued_at and its insert time) by the one constant, at the real door: an issued_at moved forward does not extend it (302 at 47 h of the insert, 404 and no link at 49 h); POSITIVE CONTROL: without the insert time the moved value opens at 49 h",
      mv47?.status === 302 && mv49?.status === 404 && mv49Signs === 0 && mv49NoInsert?.status === 302,
      { mv47: mv47?.status, mv49: mv49?.status, mv49Signs, mv49NoInsert: mv49NoInsert?.status })    // Source: no write in the register touches an existing record; positive control on the retired re-issue.
    const wr = stripComments(raw("lib/kernel/week-in-review.ts"))
    const regStart = wr.search(/\basync function registerWeekReviewAudio\b/), regEnd = wr.search(/\bexport async function revokeWeekReviewAudioLink\b/)
    const regBody = regStart >= 0 && regEnd > regStart ? wr.slice(regStart, regEnd) : ""
    const UPDATE = /\.update\(/, UPSERT_ON = /upsert:\s*true/
    check("A0B-21r SOURCE (+ positive control) — registerWeekReviewAudio is insert-only (no .update) and the run uploads with upsert off; the same finders see the retired re-issue and the retired overwrite",
      regBody.length > 0 && !UPDATE.test(regBody) && !UPSERT_ON.test(wr)
        && UPDATE.test(`await svc.from("generated_documents").update({ metadata }).eq("id", prior.id)`) && UPSERT_ON.test(`uploadBufferToBucket({ upsert: true })`),
      { hasUpdate: /\.update\(/.test(regBody), upsertTrue: /upsert:\s*true/.test(wr) })

    // ── The revoke's evidence when a staff member acts as the recipient, and when the ledger refuses (CLAUDE.md §1 law 5) ──
    const briefFixture = (gid: string, tok: string) => {
      const ref = SD.toDocumentRef("documents", `week-review/${BA}/${AGA1}-W-${tok}.mp3`)
      tb.generated_documents.push({ id: gid, brokerage_id: BA, agent_id: AGA1, document_type: SD.WEEK_REVIEW_AUDIO_DOCUMENT_TYPE, blob_url: ref,
        created_at: new Date(rerunAt).toISOString(), metadata: { source: "week_in_review", issued_at: new Date(rerunAt).toISOString(), revoked_at: null }, transaction_id: null, contact_id: null })
      return SD.documentOpenHref(ref)
    }
    const GD_ACT = id("4", 163), hrefAct = briefFixture(GD_ACT, "b".repeat(32))
    const act = (await as(null, () => WR.revokeWeekReviewAudioLink(svc(), { userId: U_AGA1, actorUserId: U_STAFF, brokerageId: BA }, hrefAct, new Date(rerunAt + HOUR)))).r as any
    const la = revokeRows(GD_ACT)
    const ad = (la[0]?.detail ?? {}) as Record<string, unknown>
    signs.length = 0
    const actOpen = await open(U_AGA1, rerunAt + 2 * HOUR, BA, undefined, hrefAct)
    check("A0B-21v POS (evidence, acting-as) — a staff member acting as the recipient revokes: the ledger row's actor is the REAL staff member (no agent id), with the session user and acting_as in detail; the brief records the staff member as revoked_by; the link is dead (404)",
      act?.ok === true && act?.ledgered === true && la.length === 1 && la[0].actor_user_id === U_STAFF && (la[0].actor_agent_id ?? null) === null
        && ad.session_user_id === U_AGA1 && ad.acting_as === true && la[0].status === "executed" && la[0].outcome === "revoked"
        && (row("generated_documents", GD_ACT)?.metadata as any)?.revoked_by === U_STAFF && actOpen?.status === 404 && signs.length === 0,
      { act, rows: la, meta: row("generated_documents", GD_ACT)?.metadata, actOpen: actOpen?.status })

    // DECIDED: a ledger that refuses does NOT keep the link alive. The revoke only removes access to the requester's own brief and
    // is idempotent (re-read; an already-revoked brief is left as it is; R-12 made revocation terminal), so it is applied and
    // reported done, and the missing ledger row is said on the brief itself (who, when, which rule, why the ledger has no row).
    const GD_LR = id("4", 164), hrefLr = briefFixture(GD_LR, "c".repeat(32))
    B.refuse = "agent_action_ledger"
    const lrRes = await as(U_AGA1, () => NA.revokeWeekReviewAudioLinkAction(hrefLr))
    B.refuse = null
    const lrMeta = { ...((row("generated_documents", GD_LR)?.metadata ?? {}) as Record<string, unknown>) }
    signs.length = 0
    const lrOpen = await open(U_AGA1, rerunAt + 2 * HOUR, BA, undefined, hrefLr)
    check("A0B-21w (ledger refused — the revoke still happens) — the recipient's revoke is applied and reported done; no ledger row is claimed; the brief itself records who revoked, the rule (OC-9) and that the ledger did not record it; the link is dead (404, no link minted)",
      (lrRes.r as any)?.success === true && revokeRows(GD_LR).length === 0 && !!lrMeta.revoked_at && lrMeta.revoked_by === U_AGA1 && /OC-9/.test(String(lrMeta.revoked_rule ?? ""))
        && /ledger did not record/.test(String(lrMeta.revoke_unledgered ?? "")) && lrOpen?.status === 404 && signs.length === 0,
      { r: lrRes.r ?? lrRes.threw, meta: lrMeta, rows: revokeRows(GD_LR), lrOpen: lrOpen?.status })
    // Idempotent and safe to keep: once the ledger answers, a retry claims the row, finds the brief already revoked, writes nothing
    // to the brief and settles the row skipped / already_revoked — the evidence catches up, the brief is unchanged.
    const w1 = writesOnBriefs()
    const lrAgain = await as(U_AGA1, () => NA.revokeWeekReviewAudioLinkAction(hrefLr))
    const lrRows = revokeRows(GD_LR)
    check("A0B-21w2 (the ledger answers again) — the retry claims ONE row and settles it skipped / already_revoked; the brief is not written again (its record is unchanged)",
      (lrAgain.r as any)?.success === true && lrRows.length === 1 && lrRows[0].status === "skipped" && lrRows[0].outcome === "already_revoked"
        && writesOnBriefs() === w1 && JSON.stringify(row("generated_documents", GD_LR)?.metadata) === JSON.stringify(lrMeta),
      { r: lrAgain.r ?? lrAgain.threw, rows: lrRows, meta: row("generated_documents", GD_LR)?.metadata })
    tb.generated_documents = tb.generated_documents.filter((g) => g.id !== GD_ACT && g.id !== GD_LR)
  }

  // ═══ A0B-25 — OC-17: each new lead is auto-enriched once, tenant-scoped, under the spend ceiling (owner canary 20) ═════════
  section("A0B-25 · OC-17 — queueLeadEnrichment (the one writer every lead-create door calls): once, idempotent, tenant-scoped, under the ceiling (canary 20)")
  {
    const LE = await load("lib/enrichment/lead-enrichment-core.ts")
    check("lead-enrichment-core loads", !LE.__err, LE.__err)
    const q = (leadId: string, brokerageId: string) => as(null, () => LE.queueLeadEnrichment({ leadId, brokerageId, triggerType: "lead_captured", inlineDrain: false }))
    fresh(); seedLeads()
    const first = await q(LD_A2, BA), second = await q(LD_A2, BA)
    const rows = T("lead_enrichment_queue").filter((r) => r.lead_id === LD_A2)
    check("A0B-25a POS (canary 20) — a new lead in tenant A is queued for enrichment once (one pending row, stamped with tenant A)",
      (first.r as any)?.queued === true && rows.length === 1 && rows[0].brokerage_id === BA && rows[0].status === "pending", { first: first.r ?? first.threw, rows })
    check("A0B-25b NEG (no second paid pull on replay) — the same lead captured again is refused 'already queued'; still one row", (second.r as any)?.queued === false && (second.r as any)?.reason === "already_queued" && rows.length === 1, second.r ?? second.threw)
    const cross = await q(LD_A2, BB)
    check("A0B-25c NEG (no cross-tenant enrichment) — tenant B naming tenant A's lead is refused 'not found'; no row for tenant B", (cross.r as any)?.queued === false && (cross.r as any)?.reason === "not_found" && T("lead_enrichment_queue").filter((r) => r.brokerage_id === BB).length === 0, cross.r ?? cross.threw)
    fresh(); seedLeads()
    // Over the ceiling: this month's vendor spend for tenant A far past any tier budget (dated far ahead, so no real clock decides it).
    ;(B.mem as MemClient).tables.vendor_usage_tracking = [{ id: id("4", 151), brokerage_id: BA, total_cost: 1_000_000, request_metadata: {}, created_at: "2999-01-01T00:00:00.000Z" }]
    const over = await q(LD_A2, BA), overB = await q(LD_B1, BB)
    check("A0B-25d NEG (spend ceiling) — tenant A over its vendor budget queues nothing ('budget', 0 rows); tenant B, under its own, still queues its lead (the ceiling is per tenant)",
      (over.r as any)?.reason === "budget" && T("lead_enrichment_queue").filter((r) => r.brokerage_id === BA).length === 0 && (overB.r as any)?.queued === true, { over: over.r ?? over.threw, overB: overB.r ?? overB.threw })
    // The create doors call the one writer (comment-stripped source): the raw→lead pipeline's event, and the two direct doors.
    const doors = [["lib/kernel/event-reactor.ts", /queueLeadEnrichment/], ["lib/kernel/crm.ts", /queueLeadEnrichment/], ["lib/lead-promotion/lead-promoter.ts", /queueLeadEnrichment/]] as const
    const unhooked = doors.filter(([f, re]) => !re.test(stripComments(raw(f)))).map(([f]) => f)
    check("A0B-25e — the three lead-create doors each call queueLeadEnrichment (the auto-enrich hook; no second writer)", unhooked.length === 0, unhooked)
    check("POSITIVE CONTROL — the hook finder does not read a comment as a call", !/queueLeadEnrichment/.test(stripComments("// queueLeadEnrichment(x)\nconst a = 1")))

    // DRIVING THE DOOR (integrator, lane 159H's API): a lead created through the governed direct door (lib/kernel/crm.ts
    // createLeadOnlyRecordForAcquisitionSource — the lead door that emits no kernel event, so it carries the ONE direct hook
    // queueLeadEnrichmentBestEffort; the raw pipeline's door emits RAW_RECORD_PROMOTED and the reactor enqueues instead). The
    // hook is fire-and-forget, so the case waits for the queue row (bounded; no clock).
    const CRM = await load("lib/kernel/crm.ts")
    check("the kernel CRM lead door loads", !CRM.__err, CRM.__err)
    const settle = async (pred: () => boolean) => { for (let i = 0; i < 200 && !pred(); i++) await new Promise((r) => setImmediate(r)) }
    const door = (b: string, email: string) => as(null, () => CRM.createLeadOnlyRecordForAcquisitionSource({ first_name: "Rae", last_name: "Lead", email, brokerage_id: b, source: "brokerage_mailbox" }))
    const qRows = (leadId: string) => T("lead_enrichment_queue").filter((r) => r.lead_id === leadId)
    fresh(); seedLeads()
    const made = await door(BA, "rae.one@example.test")
    const newLead = String((made.r as any)?.data?.leadId ?? "")
    await settle(() => !!newLead && qRows(newLead).length > 0)
    check("A0B-25f POS (canary 20, the door) — a lead created at the governed lead door is created AND queued for enrichment exactly once, stamped with the tenant the door was given (tenant A)",
      (made.r as any)?.success === true && !!row("leads", newLead) && qRows(newLead).length === 1 && qRows(newLead)[0].brokerage_id === BA, { made: made.r ?? made.threw, q: newLead ? qRows(newLead) : null })
    const replay = await as(null, () => LE.queueLeadEnrichment({ leadId: newLead, brokerageId: BA, triggerType: "lead_captured", inlineDrain: false }))
    const crossDoor = await as(null, () => LE.queueLeadEnrichment({ leadId: newLead, brokerageId: BB, triggerType: "lead_captured", inlineDrain: false }))
    check("A0B-25g NEG — a replay of that lead's capture queues nothing new ('already_queued', still 1 row); tenant B naming the lead's id is refused ('not_found', no tenant-B row)",
      (replay.r as any)?.queued === false && (replay.r as any)?.reason === "already_queued" && qRows(newLead).length === 1
      && (crossDoor.r as any)?.queued === false && (crossDoor.r as any)?.reason === "not_found" && T("lead_enrichment_queue").filter((r) => r.brokerage_id === BB).length === 0,
      { replay: replay.r ?? replay.threw, cross: crossDoor.r ?? crossDoor.threw })
    fresh(); seedLeads()
    ;(B.mem as MemClient).tables.vendor_usage_tracking = [{ id: id("4", 152), brokerage_id: BA, total_cost: 1_000_000, request_metadata: {}, created_at: "2999-01-01T00:00:00.000Z" }]
    const capped = await door(BA, "rae.two@example.test")
    const cappedLead = String((capped.r as any)?.data?.leadId ?? "")
    await settle(() => false)
    check("A0B-25h NEG (spend ceiling, the door) — tenant A over its ceiling: the lead is STILL created, and its enrichment is held (0 queue rows — nothing for the drain to buy)",
      (capped.r as any)?.success === true && !!row("leads", cappedLead) && qRows(cappedLead).length === 0 && B.model === 0, { capped: capped.r ?? capped.threw, q: cappedLead ? qRows(cappedLead) : null })
    {
      // One job, one system: the direct door emits no lead-create event (so the reactor cannot enqueue it a second time), and
      // the raw door enqueues only through its event (no direct call beside it).
      const crmSrc = stripComments(raw("lib/kernel/crm.ts"))
      const at = crmSrc.indexOf("async function createLeadOnlyRecordForAcquisitionSource")
      const body = at < 0 ? "" : crmSrc.slice(at, crmSrc.indexOf("\n}\n", at))
      const pp = stripComments(raw("lib/lead-pipeline/pipeline-processor.ts"))
      const EVT = /KernelEvent\.(LEAD_CAPTURED|RAW_RECORD_PROMOTED)/
      check("A0B-25i SOURCE (+ positive control) — exactly one enqueue per create door: the direct door calls the hook and emits no lead-create event; the raw door emits RAW_RECORD_PROMOTED and calls no hook itself",
        body.length > 0 && /queueLeadEnrichment/.test(body) && !EVT.test(body) && EVT.test(pp) && !/queueLeadEnrichment/.test(pp) && EVT.test("event: KernelEvent.LEAD_CAPTURED,"),
        { hook: /queueLeadEnrichment/.test(body), evt: EVT.test(body), ppEvt: EVT.test(pp), ppHook: /queueLeadEnrichment/.test(pp) })
    }
  }

  // ═══ A0B-26 — OC-15: the AI ISA works every eligible lead unless the tenant turns it off; OFF stops new ISA outbound ═══════
  section("A0B-26 · OC-15 — the AI ISA owns eligible leads by default; the tenant's switch OFF stops every new AI-ISA outbound (canaries 19, 59)")
  {
    const RS = await load("lib/ai-isa/resolve-isa-settings.ts"), LP = await load("lib/ai-isa/lead-action-plan.ts"), IE = await load("app/actions/ai-isa/initiate-engagement.ts")
    check("ISA settings, lead plan and the first-touch door load", !RS.__err && !LP.__err && !IE.__err, RS.__err ?? LP.__err ?? IE.__err)
    const setSwitch = (on: boolean | null) => {
      const t = (B.mem as MemClient).tables as Record<string, Row[]>
      t.ai_isa_settings = on === null ? [] : [{ id: ISA_SET_A, owner_type: "brokerage", brokerage_id: BA, team_id: null, agent_id: null, is_active: on, require_broker_approval: false, elevenlabs_voice_id: null, settings: {} }]
      t.agent_client_messages.push({ id: M_LEAD_A1, brokerage_id: BA, status: "proposed", channel: "email", audience: "lead", recipient_lead_id: LD_A1, recipient_contact_id: null, entity_type: "lead", entity_id: LD_A1, agent_kind: "ai_isa", subject: "Hello", body: "A note from the team.", proposed_at: T0, created_at: T0 })
    }
    const NOW = new Date(Date.parse(T0) + 3 * 86_400_000)
    const world19 = (on: boolean | null) => { fresh(); seedLeads(); setSwitch(on) }
    // Canary 19 — default ON: no tenant row resolves to the default, and the default works the lead.
    world19(null)
    const def = (await as(null, () => RS.resolveIsaSettingsResult({ brokerageId: BA }))).r as any
    check("A0B-26a POS (canary 19) — a tenant that never touched the switch resolves to the default, and the default is ON (the AI ISA owns its eligible leads)", def?.status === "default" && def?.settings?.enabled === true, def)
    const advOn = await as(null, () => LP.advanceLeadActionPlans({ brokerageId: BA, now: NOW, supabase: svc() }))
    check("A0B-26b POS (canary 19) — with the switch at its default the plan sweep WORKS the ISA-owned lead (it is examined; no 'switch is OFF' refusal)",
      ((advOn.r as any)?.examined ?? 0) >= 1 && !((advOn.r as any)?.warnings ?? []).some((w: string) => /OFF/.test(w)), advOn.r ?? advOn.threw)
    world19(false)
    const advOff = await as(null, () => LP.advanceLeadActionPlans({ brokerageId: BA, now: NOW, supabase: svc() }))
    check("A0B-26c NEG (canary 19) — the tenant turns its AI ISA OFF: the plan sweep examines nothing and says why", ((advOff.r as any)?.examined ?? -1) === 0 && ((advOff.r as any)?.warnings ?? []).some((w: string) => /OFF/.test(w)), advOff.r ?? advOff.threw)
    // Canary 59 — OFF stops new outbound at every door: the planned touch, and the first touch.
    world19(false)
    const relOff = await as(null, () => LP.releaseDueLeadTouches({ brokerageId: BA, now: NOW, supabase: svc(), arbiterDecide: async () => ({ decision: "release_now" }) }))
    check("A0B-26d NEG (canary 59) — OFF: the due ISA touch is STAGED for a human ('isa_disabled'), never approved or sent (0 approvals, 0 dispatches), still 'proposed'",
      (relOff.r as any)?.staged === 1 && (relOff.r as any)?.decisions?.[0]?.code === "isa_disabled" && B.acm.length === 0 && B.dispatch === 0 && row("agent_client_messages", M_LEAD_A1)?.status === "proposed", { r: relOff.r ?? relOff.threw, acm: B.acm.length })
    world19(false)
    const ftOff = await as(U_ISAA, () => IE.initiateAIISAEngagement(LD_A2))
    check("A0B-26e NEG (canary 59) — OFF: the first touch (speed-to-lead's and the ISA console's door) refuses 'stop:isa_disabled' before any model, compliance or provider call (0 / 0 / 0) and logs no outreach",
      (ftOff.r as any)?.reason === "stop:isa_disabled" && B.model === 0 && B.dispatch === 0 && B.compliance === 0 && wrote("isa_outreach_log") === 0, { r: ftOff.r ?? ftOff.threw, model: B.model, dispatch: B.dispatch })
    world19(true); B.refuse = "ai_isa_settings"
    const ftBlind = await as(U_ISAA, () => IE.initiateAIISAEngagement(LD_A2))
    const relBlind = await as(null, () => LP.releaseDueLeadTouches({ brokerageId: BA, now: NOW, supabase: svc(), arbiterDecide: async () => ({ decision: "release_now" }) }))
    B.refuse = null
    check("A0B-26f NEG (fail closed) — when the switch cannot be read, the first touch refuses ('stop:isa_settings_unreadable') and the due touch is staged ('settings_unreadable'): 0 sends",
      (ftBlind.r as any)?.reason === "stop:isa_settings_unreadable" && (relBlind.r as any)?.decisions?.[0]?.code === "settings_unreadable" && B.acm.length === 0 && B.dispatch === 0, { ft: ftBlind.r ?? ftBlind.threw, rel: relBlind.r ?? relBlind.threw })
    world19(true)
    const relOn = await as(null, () => LP.releaseDueLeadTouches({ brokerageId: BA, now: NOW, supabase: svc(), arbiterDecide: async () => ({ decision: "release_now" }) }))
    const ftOn = await as(U_ISAA, () => IE.initiateAIISAEngagement(LD_A2))
    const relGate = (relOn.r as any)?.decisions?.[0]?.gate ?? (relOn.r as any)?.decisions?.[0]?.code
    // Past the switch, each door is decided by its NEXT gate (here the content checks stage / stop the fixture's copy) — which
    // is the point: ON hands the lead to the ordinary gates; it does not by itself send anything.
    check("A0B-26g POS (canary 59 control) — ON (auto-send allowed): the same due touch passes the master switch (gate 'authorised'), and the first touch passes it too — it goes on to pick its channel (email) and meet the next gate",
      relGate === "authorised" && (ftOn.r as any)?.channel === "email" && !/^stop:isa_/.test(String((ftOn.r as any)?.reason ?? "")), { rel: relOn.r ?? relOn.threw, ft: ftOn.r ?? ftOn.threw })
    // Canary 59 on the CONTACT side — the AI ISA's re-engagement engine (the stale-contact cron, speed-to-lead's contact path, the
    // follow-up arbiter) obeys the same tenant switch.
    const EC = await load("app/actions/ai-isa/engage-contact.ts")
    check("the contact-side AI ISA engine loads", !EC.__err, EC.__err)
    const engage = () => as(null, () => EC.engageContact({ contactId: C_A1, brokerageId: BA, reason: "stale" }))
    world19(false); const ecOff = await engage(); const offCounts = { model: B.model, dispatch: B.dispatch, compliance: B.compliance, log: wrote("isa_outreach_log") }
    world19(true); B.refuse = "ai_isa_settings"; const ecBlind = await engage(); const blindCounts = { model: B.model, dispatch: B.dispatch }; B.refuse = null
    world19(true); const ecOn = await engage()
    check("A0B-26h NEG (canary 59, the contact side) — OFF: the AI ISA's contact re-engagement refuses 'stop:isa_disabled' before any model, compliance or provider call (0 / 0 / 0) and logs no outreach; an unreadable switch refuses 'stop:isa_settings_unreadable' (0 sends); ON passes the switch and meets its next gate",
      (ecOff.r as any)?.reason === "stop:isa_disabled" && offCounts.model === 0 && offCounts.dispatch === 0 && offCounts.compliance === 0 && offCounts.log === 0
      && (ecBlind.r as any)?.reason === "stop:isa_settings_unreadable" && blindCounts.dispatch === 0
      && ecOn.threw === null && !!ecOn.r && !/^stop:isa_/.test(String((ecOn.r as any)?.reason ?? "")),
      { off: ecOff.r ?? ecOff.threw, offCounts, blind: ecBlind.r ?? ecBlind.threw, on: ecOn.r ?? ecOn.threw })
  }

  // ═══ A0B-27 — OC-4: the compliance officer approves within their grant, through the one recorded compliance write ══════════
  section("A0B-27 · OC-4 — the compliance officer APPROVES and DECIDES within their granted scope (the one recorded, version-checked write); reserved acts stay the parties'")
  {
    const EE = await load("app/actions/seller-listing/execution-engine.ts"), AQ = await load("lib/kernel/approval-queue-aggregator.ts")
    check("execution-engine and approval-queue-aggregator load", !EE.__err && !AQ.__err, EE.__err ?? AQ.__err)
    // A compliance officer GRANTED office 1 (organization_members, the 159A0 grant shape), added per case so no earlier case sees
    // them; the tenant has two offices, so the ungranted officer (U_COA) has no write scope at all. Every listing of tenant A is
    // put at `stage` (the version the approval applies to), and the stage engine answers success.
    const U_COG = id("a", 33)
    const granted = (stage: string) => {
      fresh()
      const t = (B.mem as MemClient).tables as Record<string, Row[]>
      t.users.push({ ...(row("users", U_COA) as Row), id: U_COG })
      t.organization_members.push({ id: id("9", 33), brokerage_id: BA, user_id: U_COG, scope_kind: "location", location_id: LA1, team_id: null, access_level: "leadership", revoked_at: null })
      for (const l of t.listings) if (l.brokerage_id === BA) l.lifecycle_stage = stage
      B.lifecycleOk = true
    }
    const cl = () => T("agent_action_ledger").filter((r) => String(r.action ?? "").startsWith("compliance."))
    const entry = (sid: string) => cl().find((r) => r.subject_id === sid)
    // ── the listing's marketing (execution-engine: approveMedia, approveOpenHouseMarketing) ──
    granted("MEDIA_CAPTURE"); let x = await as(U_COG, () => EE.approveMedia({ listingId: L_A1 }))
    let e = entry(L_A1)
    check("A0B-27a POS (G159-01) — the officer granted office 1 APPROVES an office-1 listing's media: one stage transition, audited first and settled (compliance.campaign.approve, the officer, the listing, keyed on the stage version MEDIA_CAPTURE, executed / applied)",
      !refused(x) && B.lifecycle === 1 && !!e && e.action === "compliance.campaign.approve" && e.actor_user_id === U_COG && e.status === "executed" && e.outcome === "applied" && /vMEDIA_CAPTURE$/.test(String(e.idempotency_key)),
      { x, lifecycle: B.lifecycle, e })
    granted("MLS_READY"); x = await as(U_COG, () => EE.approveOpenHouseMarketing({ listingId: L_A1 }))
    e = entry(L_A1)
    check("A0B-27b POS — the same officer approves the office-1 listing's open-house marketing (from MLS_READY): one transition, one settled audit row keyed vMLS_READY",
      !refused(x) && B.lifecycle === 1 && !!e && e.status === "executed" && /vMLS_READY$/.test(String(e.idempotency_key)), { x, lifecycle: B.lifecycle, e })
    // RULE MOVED BY THE OWNER (2026-12-28: "a compliance officer role should have grants to the brokerages marketing studio").
    // 27c and 27d refused a listing's MEDIA approval outside the officer's office grant, and with no grant at all. Approving a
    // listing's marketing is the brokerage's marketing, which the ROLE now holds (lib/auth/agent-work-oversight.ts placeInGrant,
    // COMPLIANCE_MARKETING_ACTS); it is still the one audited, version-checked compliance write. 27e (stale) and 27g (taking a
    // listing live — not marketing, reserved) below stay refused.
    granted("MEDIA_CAPTURE"); x = await as(U_COG, () => EE.approveMedia({ listingId: L_A2 }))
    e = entry(L_A2)
    check("A0B-27c POS (owner, 2026-12-28) — the office-1 officer APPROVES an OFFICE-2 listing's media: one transition, one settled audit row (compliance.campaign.approve) whose basis is the brokerage's marketing",
      !refused(x) && B.lifecycle === 1 && !!e && e.action === "compliance.campaign.approve" && e.status === "executed" && cl().length === 1, { x, lifecycle: B.lifecycle, e })
    granted("MEDIA_CAPTURE"); x = await as(U_COA, () => EE.approveMedia({ listingId: L_A1 }))
    e = entry(L_A1)
    check("A0B-27d POS (owner, 2026-12-28) — a compliance officer with NO recorded grant in a two-office tenant approves a listing's media: one transition, one settled audit row",
      !refused(x) && B.lifecycle === 1 && !!e && e.actor_user_id === U_COA && e.status === "executed" && cl().length === 1, { x, lifecycle: B.lifecycle, e })
    granted("MEDIA_APPROVED"); x = await as(U_COG, () => EE.approveMedia({ listingId: L_A1 }))
    check("A0B-27e NEG (stale version) — the listing has moved past MEDIA_CAPTURE: the approval is a version conflict, said so; 0 transitions, 0 audit rows",
      refused(x) && B.lifecycle === 0 && cl().length === 0 && /changed since you opened it/.test(String((x.r as any)?.error)), x)
    granted("MEDIA_CAPTURE"); B.lifecycleOk = false; x = await as(U_COG, () => EE.approveMedia({ listingId: L_A1 }))
    e = entry(L_A1)
    check("A0B-27f NEG (the transition fails) — the stage engine refuses: the approval is refused and its audit row settles FAILED, never 'applied'",
      refused(x) && !!e && e.status === "failed" && e.outcome === "write_refused", { x, e })
    granted("MEDIA_CAPTURE"); x = await as(U_COG, () => EE.activateMLS({ listingId: L_A1, mlsNumber: "MLS-1" }))
    check("A0B-27g NEG (reserved to the listing's people) — even granted, the officer does not take a listing live: MLS activation refused in words, 0 gate runs, 0 transitions",
      refused(x) && B.activation === 0 && B.lifecycle === 0 && /does not take a listing live|does not act on it as a party/.test(String((x.r as any)?.error)) /* 159F2: either the authority's words or the ONE reach rule's deal-act refusal, which now answers first */, x)
    granted("MEDIA_CAPTURE"); x = await as(U_AGA1, () => EE.approveMedia({ listingId: L_A1 }))
    check("A0B-27h POS (unchanged) — the listing's own agent approves its media by their reach, not through the compliance write (1 transition, 0 compliance audit rows)",
      !refused(x) && B.lifecycle === 1 && cl().length === 0, { x, cl: cl().length })
    // ── the approvals queue (lib/kernel/approval-queue-aggregator cascade — what /api/approvals/approve|reject call) ──
    const qctx = (uid: string, ut: string, version: string | null) => ({ brokerageId: BA, agentScopeId: null, reviewerUserId: uid, viewer: { userId: uid, userType: ut }, expectedVersion: version })
    // REPLACED (wave 159 resume, integrator item 3 — one campaign approval path): 27i/27j/27k pinned the queue's OWN campaign
    // write, versioned on `approval_status` ('pending'). The queue now hands a campaign to its one door (app/actions/
    // email-campaigns.ts updateEmailCampaign, lane 159A3), whose version is the campaign's `updated_at` as opened — the item
    // carries it as `version`. The rules asserted are the same (grant, version, one audit row, refusals in words); the version is
    // the campaign door's, and a non-approver seat is added to the negatives.
    const V = T0 // every fixture campaign's updated_at — the version the reviewer opened
    // Driven through the real session routes (they hand the campaign's door to the cascade — see A0B-10).
    const AP = await load("app/api/approvals/approve/route.ts"), RJ = await load("app/api/approvals/reject/route.ts")
    const viaRoute = async (mod: any, body: Record<string, unknown>) => {
      const res = await mod.POST(new Request("http://localhost/api/approvals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))
      const j = (await res.json()) as { success?: boolean; error?: string }
      return j?.success === true ? j : { success: false as const, error: j?.error, status: res.status }
    }
    const approveEm = (cid: string, version: string | null) => viaRoute(AP, version === null ? { id: `em:${cid}` } : { id: `em:${cid}`, version })
    granted("MEDIA_CAPTURE"); x = await as(U_COG, () => approveEm(EM_A1, V))
    e = entry(EM_A1)
    check("A0B-27i POS (G159-18) — the granted officer APPROVES an office-1 agent's email campaign from the approvals queue through the campaign's own door: approved, audited once (keyed on the updated_at they opened), settled applied",
      !refused(x) && row("email_campaigns", EM_A1)?.approval_status === "approved" && !!e && e.action === "compliance.campaign.approve" && e.actor_user_id === U_COG && e.status === "executed"
      && String(e.idempotency_key).endsWith(`:v${V}`) && cl().length === 1, { x, st: row("email_campaigns", EM_A1)?.approval_status, e, n: cl().length })
    granted("MEDIA_CAPTURE"); x = await as(U_COG, () => viaRoute(RJ, { id: `em:${EM_A1}`, version: V, reason: "Fair-housing wording in line 2" }))
    e = entry(EM_A1)
    check("A0B-27j POS — the officer CORRECTS course by rejecting it instead: rejected, the reason on the audit row",
      !refused(x) && row("email_campaigns", EM_A1)?.approval_status === "rejected" && !!e && /Fair-housing/.test(String(e.reason_detail)), { x, e })
    const q = {
      office2: (granted("MEDIA_CAPTURE"), await as(U_COG, () => approveEm(EM_A2, V))),
      office2St: row("email_campaigns", EM_A2)?.approval_status,
      noVersion: (granted("MEDIA_CAPTURE"), await as(U_COG, () => approveEm(EM_A1, null))),
      noVersionSt: row("email_campaigns", EM_A1)?.approval_status,
      stale: (granted("MEDIA_CAPTURE"), await as(U_COG, () => approveEm(EM_A1, "2026-11-29T09:00:00.000Z"))),
      staleSt: row("email_campaigns", EM_A1)?.approval_status,
      oldSpelling: (granted("MEDIA_CAPTURE"), await as(U_COG, () => approveEm(EM_A1, "pending"))),
      oldSpellingSt: row("email_campaigns", EM_A1)?.approval_status,
      ungranted: (granted("MEDIA_CAPTURE"), await as(U_COA, () => approveEm(EM_A1, V))),
      ungrantedSt: row("email_campaigns", EM_A1)?.approval_status,
      nonApprover: (granted("MEDIA_CAPTURE"), await as(U_AGA3, () => approveEm(EM_A1, V))),
      nonApproverSt: row("email_campaigns", EM_A1)?.approval_status,
      foreign: (granted("MEDIA_CAPTURE"), await as(U_COG, () => approveEm(EM_B1, V))),
      foreignSt: row("email_campaigns", EM_B1)?.approval_status,
      audited: cl().length,
    }
    const err = (y: { r: any; threw: string | null }) => String(y.r?.error ?? y.threw ?? "")
    // RULE MOVED BY THE OWNER (2026-12-28: "a compliance officer role should have grants to the brokerages marketing studio"): the
    // office-2 item and the officer with no grant were refused here; a campaign is the brokerage's marketing, which the ROLE holds,
    // so both now APPROVE (27k-owner below). Every other refusal in this canary is unchanged.
    check("A0B-27k NEG — the queue refuses, in words, and changes nothing: no version sent; a stale version; the queue's old 'pending' spelling (not the campaign's version); a NON-APPROVER seat (another office-1 agent); tenant B's item",
      refused(q.noVersion) && q.noVersionSt === "pending" && /version you edited was not sent/.test(err(q.noVersion))
      && refused(q.stale) && q.staleSt === "pending" && /changed since you opened it/.test(err(q.stale))
      && refused(q.oldSpelling) && q.oldSpellingSt === "pending"
      && refused(q.nonApprover) && q.nonApproverSt === "pending"
      && refused(q.foreign) && q.foreignSt === "pending" && q.audited === 0, q)
    check("A0B-27k POS (owner, 2026-12-28) — from the queue, the office-1 officer approves an OFFICE-2 agent's campaign and an officer with NO grant approves an office-1 campaign: both approved through the campaign's one door",
      !refused(q.office2) && q.office2St === "approved" && !refused(q.ungranted) && q.ungrantedSt === "approved", q)
    {
      // ONE PATH: the queue writes no campaign row itself and asks the campaign's door; positive control on the old shape.
      // The door is HANDED IN by the two session routes; the queue module (reached from crons too) never imports the
      // cookie-session action itself — that import is what made a cron path reach it (sessionless-use-server-census).
      const aq = stripComments(raw("lib/kernel/approval-queue-aggregator.ts"))
      const OWN_WRITE = /updateApprovalStatus\(\s*["']email_campaigns["']|from\(\s*["']email_campaigns["']\s*\)\s*\.update\(/
      const IMPORTS_ACTION = /["']@\/app\/actions\/email-campaigns["']/
      const routesHandIn = ["app/api/approvals/approve/route.ts", "app/api/approvals/reject/route.ts"]
        .filter((f) => { const s = stripComments(raw(f)); return !(/import\s*\{\s*updateEmailCampaign\s*\}\s*from\s*["']@\/app\/actions\/email-campaigns["']/.test(s) && /campaignDoor:\s*updateEmailCampaign\b/.test(s)) })
      check("A0B-27o SOURCE (+ positive control) — the approvals queue decides a campaign only through the door the session routes hand it (updateEmailCampaign): no own email_campaigns write, no import of the cookie-session action, both routes hand it in; the finder sees the retired writer and the old import",
        !OWN_WRITE.test(aq) && !IMPORTS_ACTION.test(aq) && /ctx\.campaignDoor\s*\(/.test(aq) && routesHandIn.length === 0
          && OWN_WRITE.test(`return updateApprovalStatus("email_campaigns", "email")`) && IMPORTS_ACTION.test(`await import("@/app/actions/email-campaigns")`),
        { ownWrite: OWN_WRITE.test(aq), importsAction: IMPORTS_ACTION.test(aq), routesHandIn })
    }
    // A0B-27p — a caller that is not one of those routes (a cron, a lib caller, a system caller) decides no campaign.
    {
      granted("MEDIA_CAPTURE")
      const noDoor = await as(U_OWNA, () => AQ.cascadeApprove(`em:${EM_A1}`, qctx(U_OWNA, "broker_owner", V)))
      const noSeat = await as(null, () => AQ.cascadeApprove(`em:${EM_A1}`, { brokerageId: BA, agentScopeId: null, reviewerUserId: U_OWNA }))
      check("A0B-27p NEG — without the door the session routes hand in (any other caller), and with no signed-in seat, the queue decides no campaign: refused in words, unchanged, nothing audited",
        refused(noDoor) && refused(noSeat) && /campaign's own door/.test(String((noDoor.r as any)?.error)) && row("email_campaigns", EM_A1)?.approval_status === "pending"
          && wrote("email_campaigns") === 0 && cl().length === 0, { noDoor, noSeat })
    }
    granted("MEDIA_CAPTURE"); const ofx = await as(U_COG, () => AQ.cascadeApprove(`of:${O_A1}`, qctx(U_COG, "compliance_officer", "submitted")))
    const ctr = await as(U_COG, () => AQ.cascadeCounterOffer(`of:${O_A1}`, qctx(U_COG, "compliance_officer", "submitted"), { counterPrice: 480000 }))
    check("A0B-27l NEG (reserved acts) — an offer decision and a counter are the actual parties' (a signed contract): refused BY NAME, the offer untouched, nothing audited",
      refused(ofx) && /actual party/.test(err(ofx)) && refused(ctr) && /actual party/.test(err(ctr)) && row("offers", O_A1)?.status === "submitted" && wrote("offers") === 0 && cl().length === 0, { ofx, ctr })
    granted("MEDIA_CAPTURE"); x = await as(U_OWNA, () => approveEm(EM_A2, null))
    check("A0B-27m POS (unchanged) — the tenant owner decides by their reach, with no version and no compliance audit row",
      !refused(x) && row("email_campaigns", EM_A2)?.approval_status === "approved" && cl().length === 0, { x, cl: cl().length })
    const pages = ["app/approvals/page.tsx", "app/dashboard/admin/approvals/page.tsx"].map((f) => [f, stripComments(raw(f))] as const)
    // REPLACED with 27i–27k: the pages sent `item.status`; they now send the item's own version (a campaign's updated_at) and
    // fall back to `status` for every other source — and the feed carries that version on each campaign item.
    const SENT = /version:\s*item\.version\s*\?\?\s*item\.status/g
    const unsent = pages.filter(([, s]) => (s.match(SENT) ?? []).length < 2).map(([f]) => f)
    const routes = ["app/api/approvals/approve/route.ts", "app/api/approvals/reject/route.ts"].filter((f) => !/expectedVersion:\s*typeof body\.version === "string"/.test(stripComments(raw(f))))
    const feedCarries = /version:\s*String\(\s*row\.updated_at/.test(stripComments(raw("lib/kernel/approval-queue-aggregator.ts")))
    check("A0B-27n — the two approvals pages send the version the reviewer opened (`item.version ?? item.status`, approve and reject), the feed carries a campaign's updated_at as that version, and both routes hand it to the cascade",
      unsent.length === 0 && routes.length === 0 && feedCarries, { unsent, routes, feedCarries })
    check("POSITIVE CONTROL — the version finder does not read a comment as the hand-off", (stripComments("// version: item.version ?? item.status\n// version: item.version ?? item.status").match(SENT) ?? []).length === 0)
  }

  // ═══ A0B-28 — OC-5: a coordinator / human ISA works only what is ASSIGNED to them, at this lane's voice doors ═══════════════
  section("A0B-28 · OC-5 — the coordinator and the human ISA hear and act on ONLY the contacts, listings and deals assigned to them (the voice doors)")
  {
    const VD = await load("lib/kernel/voice-delegation.ts"), TC = await load("lib/voice/team-commands.ts")
    check("voice-delegation and team-commands load (A0B-28)", !VD.__err && !TC.__err, VD.__err ?? TC.__err)
    const cfs = fn(VD, "contactForSpeaker")
    const TCR_A = id("4", 151)
    const dg = (did: string, status: string, ie: Record<string, unknown>, b = BA): Row => ({
      id: did, mission_id: null, brokerage_id: b, requesting_manager: "ai_isa", assigned_manager: "deal_coordinator", requested_capability: "deal.review",
      objective: "review", input_entities: ie, required_output: null, authority: null, budget: null, spent_usd: 0, spent_tokens: 0, deadline: null,
      status, result: null, evidence: null, state_changed_at: T0, completed_at: null, created_at: T0, updated_at: T0,
    })
    // The coordinator U_TCA is assigned office 2's deal DA2 (transactions.coordinator_id → their transaction_coordinators row),
    // the listing it names (L_A2) and agent A2's client Bob (contacts.tc_user_id) — nothing of office 1. The human ISA is
    // assigned agent A1's client Ann (contacts.isa_user_id — present only when m1350 is applied). The proposals board and the
    // manager board carry one item on each office's deal, the lead desk's contact, a lead and a subject-less tenant item.
    const assign = (m1350Applied = true) => {
      B.m1350Missing = !m1350Applied
      fresh(); seedLeads()
      const t = (B.mem as MemClient).tables as Record<string, Row[]>
      t.transaction_coordinators = [{ id: TCR_A, user_id: U_TCA, brokerage_id: BA, is_active: true }]
      for (const d of t.transactions) {
        d.property_address = d.id === DA1 ? "1 Alder Way" : d.id === DA2 ? "2 Alder Way" : "9 Birch St"
        if (d.id === DA2) { d.coordinator_id = TCR_A; d.listing_id = L_A2 }
      }
      for (const c of t.contacts) { c.tc_user_id = c.id === C_A2 ? U_TCA : null; c.isa_user_id = c.id === C_A1 ? U_ISAA : null }
      t.recruits = []; t.transaction_deadlines = []; t.policy_decisions = []
      t.manager_signals = [
        { id: SIG_A1, brokerage_id: BA, signal_type: "deadline_conflict_finding", status: "open", message: "m", payload: { transaction_id: DA1, deadline_type: "inspection", proposed_date: "2026-12-10", current_date: "2026-12-08" }, created_at: "2026-11-30T09:00:00.000Z" },
        { id: SIG_A2, brokerage_id: BA, signal_type: "stage_advance_candidate", status: "open", message: "m", payload: { transaction_id: DA2, to_stage: "CLEAR_TO_CLOSE" }, created_at: "2026-11-30T10:00:00.000Z" },
      ]
      t.manager_delegations = [dg(DG_A1, "REQUESTED", { transactionId: DA1 }), dg(DG_A2, "ESCALATED", { transactionId: DA2 }), dg(DG_A3, "REQUESTED", { contactId: C_A_NONE }),
        dg(DG_A4, "REQUESTED", {}), dg(DG_A5, "REQUESTED", { leadId: LD_A1 }), dg(DG_AX, "REQUESTED", { listingId: L_A2 })]
    }
    const c = async (seat: string, contactId: string) => (await as(seat, () => cfs(svc(), { brokerageId: BA, agentUserId: seat, contactId }, "id"))).r as any
    const cmd = (seat: string, name: string, params: Record<string, unknown>) => as(seat, () => TC.dispatchTeamCommand(name, params, { brokerageId: BA, agentUserId: seat }, svc()))
    const said = (x: { r: any; threw: string | null }) => String(x.r?.spoken ?? x.threw ?? "")
    if (!cfs) check("A0B-28a — contactForSpeaker exists", false, absent("contactForSpeaker"))
    else {
      assign()
      const tc = { asg: await c(U_TCA, C_A2), other: await c(U_TCA, C_A1), foreign: await c(U_TCA, C_B1) }
      check("A0B-28a POS + NEG (contactForSpeaker) — the coordinator acts on the contact ASSIGNED to them (agent A2's client); another agent's client is refused in words ('isn't assigned to you'); another tenant's contact is never reached",
        tc.asg?.ok === true && tc.other?.ok === false && /isn't assigned to you/.test(String(tc.other?.spoken)) && tc.foreign?.ok === false, tc)
    }
    assign(); const tqAsg = await cmd(U_TCA, "team_query", { person_query: "Bob" }), tqOther = await cmd(U_TCA, "team_query", { person_query: "Ann" })
    check("A0B-28b (team_query by name) — the coordinator hears about their assigned contact (Bob) and NOT about an unassigned client (Ann: not named, no contact id)",
      (tqAsg.r as any)?.data?.contactId === C_A2 && (tqOther.r as any)?.data?.contactId == null && !said(tqOther).includes("Ann Client"), { asg: (tqAsg.r as any)?.data?.contactId ?? said(tqAsg), other: said(tqOther).slice(0, 160) })
    assign(); const kp = await cmd(U_TCA, "kernel_proposals", {})
    check("A0B-28c NEG (kernel_proposals — REPLACES this lane's earlier 'a coordinator works every deal of the tenant', OC-5) — the coordinator hears only the proposal on the deal ASSIGNED to them (1 — office 2's), never office 1's",
      (kp.r as any)?.data?.count === 1 && said(kp).includes("2 Alder Way") && !said(kp).includes("1 Alder Way"), { kp: kp.r ?? kp.threw })
    assign(); const kr = await cmd(U_TCA, "kernel_resolve", { ordinal: 1, decision: "approve" })
    check("A0B-28d POS (kernel_resolve) — the coordinator's 'approve number one' is the assigned deal's proposal: the stage engine runs once, on that deal (DA2); office 1's proposal stays open",
      B.advance === 1 && B.advanced[0] === DA2 && row("manager_signals", SIG_A1)?.status === "open", { kr: said(kr), advance: B.advance, advanced: B.advanced })
    assign(); const bd = await cmd(U_TCA, "manager_status", {})
    check("A0B-28e (manager_status) — the coordinator's board holds only the items about their assigned deal and listing (2, the escalated one flagged) — never office 1's deal, the lead desk's contact, the lead or the subject-less tenant item",
      (bd.r as any)?.ok === true && (bd.r as any)?.data?.scope === "assigned" && (bd.r as any)?.data?.open === 2 && (bd.r as any)?.data?.attention === 1, { bd: bd.r ?? bd.threw })
    if (cfs) {
      assign(false)
      const isaNo = { agentContact: await c(U_ISAA, C_A1), pool: await c(U_ISAA, C_A_NONE) }
      const isaTq = await cmd(U_ISAA, "team_query", { person_query: "Ann" })
      check("A0B-28f NEG (the human ISA while OWNER SQL m1350 is NOT applied — the live shape, OWNER-HELD) — an agent's contact is refused IN WORDS ('not recorded yet … owner action pending'), a by-name lookup is refused the same way (never a tenant list); the lead desk's unassigned contact stays theirs",
        isaNo.agentContact?.ok === false && /not recorded yet/.test(String(isaNo.agentContact?.spoken)) && isaNo.pool?.ok === true && (isaTq.r as any)?.ok === false && /not recorded yet/.test(said(isaTq)),
        { isaNo, isaTq: said(isaTq).slice(0, 200) })
      assign(true)
      const isaYes = { asg: await c(U_ISAA, C_A1), other: await c(U_ISAA, C_A2) }
      check("A0B-28g POS (after the owner applies m1350 — SIMULATED: the column present in the fixture) — the ISA acts on the contact assigned to them and is refused another agent's in words",
        isaYes.asg?.ok === true && isaYes.other?.ok === false && /isn't assigned to you/.test(String(isaYes.other?.spoken)), isaYes)
      assign(); B.refuse = "transaction_coordinators"
      const blindC = await c(U_TCA, C_A2), blindQ = await cmd(U_TCA, "kernel_proposals", {})
      B.refuse = null
      check("A0B-28h NEG (fail closed) — when the coordinator's assignments cannot be read, the contact is refused in words and the proposals board is refused (never the tenant's list)",
        blindC?.ok === false && /could not be read/.test(String(blindC?.spoken)) && (blindQ.r as any)?.ok === false && (blindQ.r as any)?.data?.count === undefined, { blindC, blindQ: said(blindQ) })
    }
    B.m1350Missing = false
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
  denial audit) are counted only for requirePermission. No live readback.
  RESUME (OC-8/9/15/17): the board's protected-table count sees only reads through the client handed to the dispatcher (a module
  that opens its own service client is not counted). The document door runs with PERMISSIVE general rules (deal read, partner lane,
  client visibility all yes) so the brief's own rule is what decides; the in-memory client's ilike stands in for PostgREST like; the
  share-grant sealer is a fixture (base64, no secret). The 47 h / 49 h clock is derived from the issue time and the one constant.
  Lead enrichment is driven at its one writer (queueLeadEnrichment, inline drain off — no provider runs); the three create doors'
  hook is a comment-stripped source check, and the provider waterfall the drain will call (lane 159H's entry) is NOT exercised.
  The AI ISA ON path proves the master switch passes; what the first touch does after it (model, compliance, send) is SIMULATED
  by the counted seams and not asserted. Contact-side ISA re-engagement (engageContact) reads the same tenant switch (A0B-26h);
  what it does past the switch with the switch ON is not asserted beyond "no stop:isa_ refusal".
  RESUME (OC-4/OC-5): the compliance write runs the REAL action ledger (lib/kernel/action-ledger withActionLedger) over the in-memory
  agent_action_ledger with its UNIQUE idempotency_key modelled; the stage engine behind a listing approval is a counted stub that
  answers success only in A0B-27. The compare-and-set races (a row that changes between the door's read and its write) are 159A0's
  canary 4, not re-run here. Every section but A0B-28f models OWNER SQL m1350 as APPLIED (contacts.isa_user_id present); live it is
  NOT applied — A0B-28f is the live shape (missingColumns), A0B-28g the simulated after. The deal desk (lib/transactions/role-guard)
  still admits a coordinator on every deal; only this lane's voice lists are cut to the assignment.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
