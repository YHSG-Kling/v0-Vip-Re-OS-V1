#!/usr/bin/env tsx
/**
 * scripts/wave157-r1-guard.ts — wave 157, lane 157R.1. FOUR OWNER RULINGS (D02, D03, D10, D11), DRIVEN.
 *
 * §A  D02 — THE SELLER NET SHEET. computeInternalSellerNet (lib/calculators/artifact.ts) and its one door calculateSellerNet
 *     (app/actions/calculators.ts) are DRIVEN: the agent, the team lead and oversight price with the brokerage's term on file; an
 *     EXPLICITLY ASSIGNED TC prices for its deal (red at base: refused); an unassigned / deal-less TC and every non-preparer seat is
 *     refused without the terms being read; with NO term on file an entered figure is a LABELLED scenario input (red at base:
 *     refused) and nothing entered is "Enter a value" — never a 6% default. The assignment fact is driven through
 *     loadDealWorkAccess on the in-memory client (assignedTc, absent at base).
 * §B  D03 — THE BROKERAGE'S STATE. decideCanonicalBrokerageState / readCanonicalBrokerageState / resolveTransactionJurisdiction
 *     (lib/brokerage/get-brokerage-settings.ts) DRIVEN on every source combination (absent at base); generateDocumentChecklist
 *     (app/actions/ai-contract-review.ts) DRIVEN: the PROPERTY's state decides the checklist whatever the browser claims, and a deal
 *     with no state anywhere is refused before the model (red at base: the browser's "FL" reached the model). Source rules (with
 *     controls): no routed caller reads `brokerages.state` on its own any more; the duplicate reader file is gone, tombstoned.
 * §C  D10 — CANCELLING A BUYER'S AGREEMENT. cancelBBAAction (app/actions/buyer-broker-agreements.ts) DRIVEN for seven seats:
 *     another agent and another team's lead are refused with the row untouched (red at base: cancelled); the agreement's agent,
 *     its team lead and the broker may; another tenant's row is "not found". The PostgREST door: m1180 narrows bba_tenant_write.
 * §D  D11 — SERVICING vs PROMOTIONAL AUTHORITY. evaluateOutboundCompliance DRIVEN: a represented contact with no consent gets a
 *     servicing text, never a campaign text. orchestrateSmsPresetSend (the campaign bundle's SMS) DRIVEN with dispatchSms as a
 *     counted seam: the purpose it hands the gate is now "campaign" (red at base: "conversation" — the agreement cleared it).
 *     dispatchSms's own pass-through of the purpose into the gate is held by a stripped-source rule (ALREADY TRUE at base).
 *
 * RED AT BASE: W157R1_ROOT=<base tree> runs the same checks against the pre-wave commit.
 * BLIND SPOTS (published): all data is the in-memory client (SIMULATED) — no live row, no live policy; m1180 is checked as TEXT,
 * not applied. dispatchSms is not driven end to end (its provider, ledger, budget and de-conflict seams are many); its pass-through
 * is a source rule and the wire-level TCPA gate (lib/communication/tcpa-gate.ts, which still requires contacts.tcpa_consent for every
 * non-transactional text) is not exercised here. Live disagreement between brokerages.state and the settings values is NOT re-read
 * (no database in a lane): Wave 156's "three of four" is quoted, not re-measured. Readers of the office ADDRESS state (marketing
 * copy, mailers, markets — ~30 selects of `city, state`) are not routed: they describe where the office is, not a jurisdiction.
 */
import { existsSync, readFileSync, statSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157R1_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const U_BROKER = u("a", 1), U_AG_A = u("a", 2), U_AG_B = u("a", 3), U_LEAD_A = u("a", 4), U_LEAD_C = u("a", 5), U_CO = u("a", 6), U_X = u("a", 7), U_TC = u("a", 8), U_TC2 = u("a", 9)
const AG_A = u("e", 1), AG_B = u("e", 2), AG_LEAD_A = u("e", 3), AG_LEAD_C = u("e", 4), AG_X = u("e", 5)
const TEAM_A = u("7", 1), TEAM_C = u("7", 2)
const BBA_A = u("3", 1), BBA_X = u("3", 2)
const TX1 = u("d", 1), TX2 = u("d", 2), TX3 = u("d", 3)
const TC1 = u("8", 1), TC2 = u("8", 2)
const C1 = u("1", 1), C2 = u("1", 2)

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__R = { mem: null as MemClient | null, seat: null as string | null, ledger: 0, model: [] as string[], sms: [] as any[], terms: "on_file" as "on_file" | "none" | "broken" }
G.__R.cookie = () => {
  const m = G.__R.mem as MemClient
  return Object.assign(m, { auth: { getUser: async () => ({ data: { user: G.__R.seat ? { id: G.__R.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } })
}
G.__R.ctx = () => {
  const m = G.__R.mem as MemClient
  const user = G.__R.seat ? (m.tables.users ?? []).find((r: Row) => r.id === G.__R.seat) : null
  const agent = user ? (m.tables.agents ?? []).find((a: Row) => a.user_id === user.id) : null
  return user
    ? { isAuthenticated: true, userId: user.id, agentId: agent?.id ?? null, brokerageId: user.brokerage_id, userType: user.user_type, role: user.user_type, isImpersonating: false }
    : { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: "", role: "", isImpersonating: false }
}
G.__R.terms_read = 0
G.__R.structure = async () => {
  G.__R.terms_read++
  if (G.__R.terms === "none") throw new Error("[commission-resolver] No default commission structure found for brokerage x. Configure a default commission structure before running commission calculations.")
  if (G.__R.terms === "broken") throw new Error("connection reset by peer")
  return { grossRateDecimal: 0.0275, resolvedFrom: "brokerage_default", resolvedGrossRateDecimal: 0.0275 }
}
G.__R.leads = async (_svc: unknown, userId: string, agentId: string) => {
  const m = G.__R.mem as MemClient
  const led = (m.tables.teams ?? []).find((t: Row) => t.team_lead_id === userId)
  const ag = (m.tables.agents ?? []).find((a: Row) => a.id === agentId)
  return { ok: true, leads: !!led && !!ag && ag.team_id === led.id, ledTeamId: led?.id ?? null }
}

const LEDGER_STUB = [
  "export async function ledgerSessionAction(_c, run){ globalThis.__R.ledger++; return run() }",
  "export async function withActionLedger(_c, run){ globalThis.__R.ledger++; return run() }",
  "export async function ledgerToolCall(_c, run){ return run() }",
  "export async function releaseStaleClaim(){}", // FIXTURE MOVED (wave 160 TZC): dispatch.ts imports the claim-lease release
  "export function governanceRecord(){ return {} }; export async function recordNonAction(){ return null }; export function decisionRefFromRow(){ return null }",
  "export function isAiIsaSystemSource(s){ return typeof s === 'string' && s.startsWith('ai_isa') }",
  "export function settleDispatchResult(){ return { status: 'executed', outcome: 'ok' } }; export function replayDispatchResult(){ return { success: false } }",
].join("\n")
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__R.cookie() }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__R.mem }",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__R.ctx()",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__R.ctx()",
  "@/lib/kernel/action-ledger": LEDGER_STUB,
  "@/lib/brokerage/get-default-commission-structure": "export async function getDefaultCommissionStructure(b){ return globalThis.__R.structure(b) }",
  "@/lib/teams/team-scope": "export async function leadsAgentsTeam(s, u, a){ return globalThis.__R.leads(s, u, a) }",
  "@/lib/transactions/role-guard": "export async function requireDealDesk(){ return { ok: true } }; export function agentsOnDeal(t){ return [t.agent_id, t.buyer_agent_id, t.seller_agent_id].filter(Boolean) }",
  "@/lib/ai/generate": "export async function generateAIJSON(){ globalThis.__R.model.push('json'); return {} }; export function bookedGenerateObject(){ return async (a) => { globalThis.__R.model.push(String(a?.prompt ?? '')); return { object: { requiredDocuments: [], optionalDocuments: [], upcomingDeadlines: [] } } } }",
  "@/lib/ai/resolve-model": "export function resolveModel(m){ return m }",
  "@/lib/ai/models": [
    "export async function generateTextRouted(){ globalThis.__R.model.push('text'); return { text: '' } }",
    "export async function generateObjectRouted(){ globalThis.__R.model.push('object'); return { object: {} } }",
    "export async function streamTextRouted(){ throw new Error('model seam') }; export async function generateSimpleText(){ return '' }; export async function generatePublicContent(){ return '' }; export async function generateOutboundMessage(){ return '' }; export async function generateAIResponse(){ return { content: '' } }",
    "export function selectModelForTask(){ return { model: 'seam', provider: 'seam' } }; export function modelIdentityFor(){ return null }; export const AI_TASK_ROUTING = {}; export class AIFairUseError extends Error {}",
  ].join("\n"),
  "@/lib/ai": "export async function generateAIJSON(){ globalThis.__R.model.push('json'); return {} }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_a, run){ return typeof run === 'function' ? run() : { error: null } }",
  "@/lib/integrations/resolve-esign-provider": "export async function resolveESignProviderForActor(){ return null }",
  "@/lib/providers/dispatch": "export async function dispatchSms(p){ globalThis.__R.sms.push(p); return { success: false, providerKey: 'counted_seam', error: 'not sent (proof seam)' } }",
  "@/lib/branding/resolve-brand-context": "export async function resolveBrandContext(){ return { agentName: 'Ann', displayName: 'Ann', brokerageName: 'Alpha Realty' } }",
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
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const tryLoad = async (p: string): Promise<any> => { try { return await quiet(() => load(p)) } catch (e) { console.log(`  · ${p} could not be loaded here: ${(e as Error)?.message?.slice(0, 200)}`); return {} } }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const USERS: Row[] = [
  { id: U_BROKER, brokerage_id: B1, user_type: "broker" },
  { id: U_AG_A, brokerage_id: B1, user_type: "agent" },
  { id: U_AG_B, brokerage_id: B1, user_type: "agent" },
  { id: U_LEAD_A, brokerage_id: B1, user_type: "agent" }, // leads team A by the FACT (teams.team_lead_id), typed agent — the live shape
  { id: U_LEAD_C, brokerage_id: B1, user_type: "team_lead" }, // leads ANOTHER team
  { id: U_CO, brokerage_id: B1, user_type: "compliance_officer" },
  { id: U_X, brokerage_id: B2, user_type: "broker" },
  { id: U_TC, brokerage_id: B1, user_type: "tc" },
  { id: U_TC2, brokerage_id: B1, user_type: "tc" },
  { id: u("a", 10), brokerage_id: B1, user_type: "contact" }, // the buyer on BBA_A (contact C1)
  { id: u("a", 11), brokerage_id: B1, user_type: "contact" }, // another portal contact (C3)
]
const U_BUYER = u("a", 10), U_BUYER2 = u("a", 11), C3 = u("1", 3)
const AGENTS: Row[] = [
  { id: AG_A, user_id: U_AG_A, brokerage_id: B1, team_id: TEAM_A },
  { id: AG_B, user_id: U_AG_B, brokerage_id: B1, team_id: TEAM_C },
  { id: AG_LEAD_A, user_id: U_LEAD_A, brokerage_id: B1, team_id: TEAM_A },
  { id: AG_LEAD_C, user_id: U_LEAD_C, brokerage_id: B1, team_id: TEAM_C },
  { id: AG_X, user_id: U_X, brokerage_id: B2, team_id: null },
]
function world(extra: Record<string, Row[]> = {}): MemClient {
  return memSupabase({
    users: USERS.map((r) => ({ ...r })), agents: AGENTS.map((r) => ({ ...r })),
    brokerages: [{ id: B1, state: "FL" }, { id: B2, state: "TX" }], global_settings: [],
    teams: [{ id: TEAM_A, brokerage_id: B1, team_lead_id: U_LEAD_A }, { id: TEAM_C, brokerage_id: B1, team_lead_id: U_LEAD_C }],
    buyer_broker_agreements: [
      { id: BBA_A, brokerage_id: B1, agent_id: AG_A, buyer_contact_id: C1, status: "active", cancelled_at: null, cancelled_by: null, cancellation_reason: null },
      { id: BBA_X, brokerage_id: B2, agent_id: AG_X, buyer_contact_id: C2, status: "active", cancelled_at: null, cancelled_by: null, cancellation_reason: null },
    ],
    transactions: [
      { id: TX1, brokerage_id: B1, agent_id: AG_A, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", property_state: "TX", contact_id: null, buyer_contact_id: null, seller_contact_id: null },
      { id: TX2, brokerage_id: B1, agent_id: AG_A, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", property_state: null, contact_id: null, buyer_contact_id: null, seller_contact_id: null },
      { id: TX3, brokerage_id: B2, agent_id: AG_X, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", property_state: null, contact_id: null, buyer_contact_id: null, seller_contact_id: null },
    ],
    transaction_coordinators: [{ id: TC1, brokerage_id: B1, user_id: U_TC, is_active: true }, { id: TC2, brokerage_id: B1, user_id: U_TC2, is_active: true }],
    transaction_assignments: [{ id: u("9", 1), brokerage_id: B1, transaction_id: TX1, coordinator_id: TC1, is_primary: true }],
    user_role_assignments: [], transaction_documents: [], state_compliance_requirements: [],
    contacts: [], listing_agreements: [], offers: [], compliance_events: [], communication_compliance_log: [], sms_presets: [], marketing_campaigns: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true })
}
function fresh(seat: string | null, extra: Record<string, Row[]> = {}) { G.__R.mem = world(extra); G.__R.seat = seat; G.__R.ledger = 0; G.__R.model = []; G.__R.sms = []; G.__R.terms = "on_file"; G.__R.terms_read = 0 }
const T = (t: string): Row[] => (G.__R.mem as MemClient).tables[t] ?? []

const NET = { salePrice: 500000, mortgagePayoff: 200000, titleEscrowFees: 3000, includeTransferTax: "no" }
const lineOf = (o: any, k: string) => o?.lines?.find((l: any) => l.key === k)?.amount

// ═══ §A — D02 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A · D02 — who prepares the seller net sheet, and from which figures")
  const A = await tryLoad("lib/calculators/artifact.ts")
  if (typeof A.computeInternalSellerNet !== "function") { check("D02 computeInternalSellerNet is loadable", false); return }
  let loads = 0
  const onFile = async () => { loads++; return { listingRatePct: 2.75, flatAmount: null, label: "2.75% — the brokerage's default commission structure" } }
  const none = async () => { loads++; return null }
  const S = (userType: string) => ({ userId: U_AG_A, brokerageId: B1, userType })

  // positives — the preparers
  const ag = await A.computeInternalSellerNet({ inputs: NET }, S("agent"), { loadAgreedCommission: onFile })
  check("W157-D02 POS: the AGENT prices from the term on file — basis brokerage_agreement, 2.75% of $500,000 = $13,750",
    ag.success && ag.outcome.ok && lineOf(ag.outcome, "listingCommission") === 13750 && ag.outcome.assumptions.some((a: any) => a.basis === "brokerage_agreement"), ag)
  const lead = await A.computeInternalSellerNet({ inputs: NET }, S("team_lead"), { loadAgreedCommission: onFile })
  const oversight = await Promise.all(["broker", "broker_owner", "broker_admin", "admin", "compliance_officer"].map((t) => A.computeInternalSellerNet({ inputs: NET }, S(t), { loadAgreedCommission: onFile })))
  check("W157-D02 POS: the team LEAD and authorized OVERSIGHT (broker, broker_owner, broker_admin, admin, compliance_officer) may prepare it",
    lead.success && oversight.every((r: any) => r.success && r.outcome.ok), [lead.success, oversight.map((r: any) => r.success)])
  let assignCalls = 0
  const assigned = async (a: any) => { assignCalls++; return { ok: true, assigned: a.transactionId === TX1 && a.userId === U_TC } }
  const tc = await A.computeInternalSellerNet({ inputs: NET, transactionId: TX1 }, { userId: U_TC, brokerageId: B1, userType: "tc" }, { loadAgreedCommission: onFile, isAssignedToDeal: assigned })
  check("W157-D02 POS (red at base): an EXPLICITLY ASSIGNED TC prepares the net sheet for ITS deal ($13,750 from the term on file)",
    tc.success === true && tc.outcome?.ok && lineOf(tc.outcome, "listingCommission") === 13750 && assignCalls === 1, tc)

  // negatives — who may not
  const before = loads
  const tcNoDeal = await A.computeInternalSellerNet({ inputs: NET }, { userId: U_TC, brokerageId: B1, userType: "tc" }, { loadAgreedCommission: onFile, isAssignedToDeal: assigned })
  const tcOther = await A.computeInternalSellerNet({ inputs: NET, transactionId: TX1 }, { userId: U_TC2, brokerageId: B1, userType: "tc" }, { loadAgreedCommission: onFile, isAssignedToDeal: assigned })
  const tcBroken = await A.computeInternalSellerNet({ inputs: NET, transactionId: TX1 }, { userId: U_TC, brokerageId: B1, userType: "tc" }, { loadAgreedCommission: onFile, isAssignedToDeal: async () => ({ ok: false, error: "read refused" }) })
  check("W157-D02 NEG: a TC with NO deal named, a TC NOT assigned to the deal, and a TC whose assignment cannot be read are refused — the terms are never read",
    tcNoDeal.success === false && tcOther.success === false && /not assigned/i.test(tcOther.error) && tcBroken.success === false && loads === before, { tcNoDeal, tcOther, tcBroken, loads, before })
  const seats = ["vendor", "contact", "lender", "isa", "support", "system", ""]
  const refused = await Promise.all(seats.map((t) => A.computeInternalSellerNet({ inputs: NET }, S(t), { loadAgreedCommission: onFile })))
  const anon = await A.computeInternalSellerNet({ inputs: NET }, { userId: null, brokerageId: null, userType: null }, { loadAgreedCommission: onFile })
  check("W157-D02 NEG: a vendor, contact, lender-typed, ISA, support, system or typeless seat and a signed-out caller are refused WITHOUT the terms being read",
    refused.every((r: any) => r.success === false) && anon.success === false && loads === before, refused.map((r: any) => r.success))

  // the figures — no term on file
  const scen = await A.computeInternalSellerNet({ inputs: { ...NET, listingCommissionPct: 5 } }, S("agent"), { loadAgreedCommission: none })
  const sa = scen.outcome?.assumptions?.find((a: any) => a.key === "listingCommissionPct")
  check("W157-D02 POS (red at base): NO term on file + an entered 5% → priced as a LABELLED scenario input ($25,000; basis scenario_input; the note says it is not a contractual term)",
    // WAVE 158 (158F, owner ruling "commission rate should only be for an example"): the wording moved from "scenario input, not a
    // contractual term" to "an example you entered, not an agreed rate". The RULE (labelled, priced only as entered) is unchanged.
    scen.success && scen.outcome.ok && lineOf(scen.outcome, "listingCommission") === 25000 && sa?.basis === "scenario_input" && /an example you entered/i.test(sa?.display ?? "") && scen.outcome.notes.some((n: string) => /not an agreed rate/.test(n)), scen)
  const blank = await A.computeInternalSellerNet({ inputs: NET }, S("agent"), { loadAgreedCommission: none })
  const blob = JSON.stringify(blank)
  check("W157-D02 NEG (red at base): NO term on file and NOTHING entered → the engine asks ('No commission term is on file — enter … as a scenario input'); no amount, no 6% ($30,000) anywhere",
    // WAVE 158 (158F): wording "No commission term is on file" → "No signed listing agreement is on file" (the brokerage default is no longer a term).
    blank.success === true && blank.outcome?.ok === false && blank.outcome.missing.some((m: any) => m.key === "listing_commission" && /No signed listing agreement is on file/.test(m.message)) && !/30000/.test(blob), blank)
  const ignored = await A.computeInternalSellerNet({ inputs: { ...NET, listingCommissionPct: 6 } }, S("agent"), { loadAgreedCommission: onFile })
  check("W157-D02 NEG: with a term ON FILE an entered figure never displaces it (2.75% → $13,750, not 6% → $30,000), and the sheet says so",
    // WAVE 158 (158F): the injected term now stands for the deal's SIGNED agreement, and the note names it so.
    ignored.success && lineOf(ignored.outcome, "listingCommission") === 13750 && ignored.outcome.notes.some((n: string) => /signed listing agreement's commission was used/.test(n)), ignored)
  const broken = await A.computeInternalSellerNet({ inputs: { ...NET, listingCommissionPct: 5 } }, S("agent"), { loadAgreedCommission: async () => { throw new Error("connection reset by peer") } })
  check("W157-D02 NEG: a term that could not be READ (not 'none on file') refuses — fail closed, the scenario figure is NOT used", broken.success === false && /could not be read/.test(broken.error), broken)
  // RESTATED (wave 158). These checks drove agreedCommissionOnFile, the reader that mapped the BROKERAGE's default commission
  // structure onto a seller's net sheet. The owner's wave 158 ruling ended that mapping and the reader is retired (tombstone:
  // lib/calculators/agreed-commission.ts, top). The RULES they held are unchanged and are now driven on what survives: the
  // fail-closed arm on signedCommissionForDeal (the one reader a net-sheet door prices with), and "a refused read is not 'none
  // configured'" on the resolver itself, which the commission engine still reads.
  const AC = await tryLoad("lib/calculators/agreed-commission.ts")
  if (typeof AC.signedCommissionForDeal === "function") {
    const prevMem = G.__R.mem
    const noDeal = await AC.signedCommissionForDeal(B1, null, 500_000)
    G.__R.mem = memSupabase({ transactions: [], listing_agreements: [] })
    const unknownDeal = await quiet(() => AC.signedCommissionForDeal(B1, u("t", 99), 500_000))
    G.__R.mem = memSupabase({ transactions: [] }, { missingTables: ["transactions"] })
    let rethrew = ""; try { await quiet(() => AC.signedCommissionForDeal(B1, u("t", 99), 500_000)) } catch (e) { rethrew = (e as Error).message }
    G.__R.mem = prevMem
    check("D02 signedCommissionForDeal: no deal named → null and a deal with no listing → null (none on file); a REFUSED deal read is re-thrown, never 'none on file' (POSITIVE CONTROL for the fail-closed arm)",
      noDeal === null && unknownDeal === null && /could not be read/.test(rethrew), { noDeal, unknownDeal, rethrew })
    check("D02 the brokerage-default reader is RETIRED: neither the light module nor the artifact module exports agreedCommissionOnFile / agreedCommissionFromStructure",
      AC.agreedCommissionOnFile === undefined && AC.agreedCommissionFromStructure === undefined && A.agreedCommissionOnFile === undefined && A.agreedCommissionFromStructure === undefined)
  } else check("D02 signedCommissionForDeal exists (absent at base)", false)

  // ROUND 2 (item 5): A REFUSED READ IS NOT "NONE CONFIGURED" — the REAL resolver (loaded by path; only its client is a seam).
  const RES = await tryLoad("lib/brokerage/get-default-commission-structure.ts")
  if (typeof RES.getDefaultCommissionStructure === "function") {
    const NOT_CONFIGURED = /^\[commission-resolver\] No (default commission structure found|commission rate configured)/
    G.__R.mem = memSupabase({ commission_structures: [], agent_commission_profiles: [] }, { missingTables: ["commission_structures"] })
    let refusedThrew = ""
    try { await quiet(() => RES.getDefaultCommissionStructure(B1)) } catch (e) { refusedThrew = (e as Error).message }
    const refusedSheet = await A.computeInternalSellerNet({ inputs: { ...NET, listingCommissionPct: 5 } }, S("agent"), { loadAgreedCommission: async (b: string) => { await RES.getDefaultCommissionStructure(b); return null } })
    check("W157-D02 R5 NEG (red at base): a REFUSED commission-structure read (stubbed 42P01) is NOT 'none configured' — the resolver says it could not be read, and a sheet whose loader hits that refusal refuses with a plain message; the 5% scenario is NOT used",
      /could not be read/.test(refusedThrew) && !NOT_CONFIGURED.test(refusedThrew) && refusedSheet.success === false && /could not be read/.test(refusedSheet.error ?? ""), { refusedThrew, refusedSheet })
    G.__R.mem = memSupabase({ commission_structures: [], agent_commission_profiles: [] })
    let emptyThrew = ""
    try { await quiet(() => RES.getDefaultCommissionStructure(B1)) } catch (e) { emptyThrew = (e as Error).message }
    check("W157-D02 R5 POS (control): a SUCCESSFUL, EMPTY read is the resolver's own 'nothing configured' refusal — a different message from a refused read", NOT_CONFIGURED.test(emptyThrew) && !/could not be read/.test(emptyThrew), emptyThrew)
  } else check("D02 R5 the real resolver is loadable", false)

  // ROUND 2 (item 3): the assigned TC reaches the sheet FROM THE DEAL PAGE (stripped source; the gate stays in the action).
  const dealClient = stripComments(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx"))
  const card = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/dashboard/transactions/[id]/deal-net-sheet-card.tsx"); if (i < 0) return raw("app/dashboard/transactions/[id]/deal-net-sheet-card.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx")))
  check("W157-D02 R3 (absent at base): the deal page renders the net sheet card with the deal's id, and the card calls calculateSellerNet with transactionId (the action re-checks the assignment)",
    /<DealNetSheetCard[^>]*transactionId=\{transaction\.id\}/.test(dealClient) && /calculateSellerNet\(\{[\s\S]{0,400}transactionId: props\.transactionId/.test(card))
  const art = raw("lib/calculators/artifact.ts"), eng = raw("lib/calculators/engine.ts")
  check("D02 LABEL STABLE (cross-lane 157M.2 prints it): the exact scenario wording is unchanged",
    // WAVE 158 (158F, owner ruling): the wording is now the example wording; 158H prints it. Pinned to the new text.
    art.includes("No signed listing agreement is on file: the listing commission is an example you entered, not an agreed rate.") && eng.includes("— an example you entered, not an agreed rate"))

  // ROUND 3 (integrator, from lane 157M.2): THE LISTING PRESENTATION'S NET SHEET — no product-supplied 6%.
  const LPB = await tryLoad("lib/workflow/intelligence/listing-presentation-builder.ts")
  if (typeof LPB.resolveNetSheetCommission === "function" && typeof LPB.computeNetSheet === "function") {
    // WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). These asserts pinned the BROKERAGE's
    // default structure as the presentation's "term on file" (2.75% → $13,750, basis brokerage_agreement) and the old scenario
    // wording. A house default is not a seller's agreement: the builder no longer reads it. The RULE kept: no product-supplied
    // rate; an entered figure is priced only as a labelled example of the named person; none entered → not priced and the
    // proceeds say BEFORE commission. Prices are the CMA's own low / mid / high (lane 158F, scripts/wave158-f-guard.ts holds more).
    const scen = LPB.resolveNetSheetCommission(5, "Dana Agent")
    const none = LPB.resolveNetSheetCommission(null, "Dana Agent")
    const rows = (t: any) => LPB.computeNetSheet({ low: 480000, mid: 500000, high: 520000 }, "TX", t)
    const tgt = (t: any) => rows(t).find((r: any) => r.pricePoint === "target")
    check("W157-D02 LPB POS: none signed + a PERSON-entered 5% → priced and LABELLED an example that named person entered (5% of $500,000 = $25,000)", scen.basis === "scenario_not_agreed" && tgt(scen).estimatedCommission === 25000 && tgt(scen).commissionLabel === "5% — an example Dana Agent entered, not an agreed rate", tgt(scen))
    const n = tgt(none)
    check("W157-D02 LPB NEG (red at base): nothing entered → NO commission priced (null, not $30,000 at 6%), the totals SAY they exclude it and the proceeds are BEFORE commission",
      none.basis === "not_provided" && n.estimatedCommission === null && n.totalsExcludeCommission === true && /BEFORE[^—]*commission/.test(n.proceedsLabel ?? ""), n)
    check("W157-D02 LPB NEG: the builder takes no brokerage-terms loader (a house default cannot reach it)", LPB.resolveNetSheetCommission.length <= 2 && !/agreedCommissionOnFile|getDefaultCommissionStructure/.test(stripComments(raw("lib/workflow/intelligence/listing-presentation-builder.ts"))))
  } else check("W157-D02 LPB the presentation's commission rule exists (absent at base — the builder priced a hard-coded 6%)", false)
  const lpbSrc = stripComments(raw("lib/workflow/intelligence/listing-presentation-builder.ts"))
  check("W157-D02 LPB (red at base): the builder no longer carries `const commission = 0.06` and prices through resolveNetSheetCommission", !/const commission = 0\.06/.test(lpbSrc) && /computeNetSheet\(\s*\{\s*low: cma\.estimatedValueLow, mid: cma\.estimatedValueMid, high: cma\.estimatedValueHigh \}, input\.state, resolveNetSheetCommission\(/.test(lpbSrc)) // WAVE 158 (158F): the call now passes the CMA's range, not mid × multipliers

  // ROUND 3: THE LITERAL-COMMISSION-DEFAULT FINDER (comment-stripped source of app/ + lib/).
  const lit = commissionLiteralSites()
  const unjustified = lit.hits.filter((h) => !COMMISSION_LITERAL_JUSTIFIED.some((j) => h.file === j.file && j.frag.test(h.text)))
  console.log(`  · commission-literal finder: pattern ${COMMISSION_LITERAL_PATTERN} on a line within 3 lines of /${COMMISSION_ID.source}/i; denominator ${lit.denominator} lines in ${lit.files} files; ${lit.hits.length} hits, ${lit.hits.length - unjustified.length} justified`)
  check(`W157-D02 FINDER NEG (red at base): no UNJUSTIFIED literal commission default remains in product source (${unjustified.length} unjustified)`, unjustified.length === 0, unjustified.map((h) => `${h.file}:${h.line} ${h.text.slice(0, 90)}`))
  const planted = commissionLiteralLines("x.ts", "const listingFee = 1\nconst commission = 0.06\nconst x = commissionRate ?? 3\nlabel: `Commission (6%)`")
  check("…POSITIVE CONTROL: the finder sees a planted `commission = 0.06`, a `?? 3` default and a `6%` label (3 of 3)", planted.length === 3, planted)

  // the door, end to end
  const calc = await tryLoad("app/actions/calculators.ts")
  if (typeof calc.calculateSellerNet === "function") {
    const base = { homeValue: 500000, mortgageBalance: 200000, location: "Miami", state: "FL", brokerageId: B1, titleEscrowFees: 3000, transferTaxAmount: 0 }
    fresh(U_AG_A); G.__R.terms = "none"
    const d1 = await drive(() => calc.calculateSellerNet({ ...base, listingCommissionPct: 5 }))
    check("W157-D02 DOOR POS (red at base): calculateSellerNet with NO structure configured and a 5% scenario → success; the assumption is labelled a scenario input",
      d1.r?.success === true && JSON.stringify(d1.r).includes("25000") && (d1.r.assumptions ?? []).some((a: any) => a.basis === "scenario_input"), d1)
    fresh(U_AG_A); G.__R.terms = "none"
    const d2 = await drive(() => calc.calculateSellerNet(base))
    // WAVE 158 (158F): wording "No commission term is on file" → "No signed listing agreement is on file".
    check("W157-D02 DOOR NEG: …with nothing entered it refuses and ASKS for the figure — no guessed commission", d2.r?.success === false && /No signed listing agreement is on file/.test(d2.r?.error ?? "") && !/30000/.test(JSON.stringify(d2.r)), d2)
    // WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"): these two asserts pinned the BROKERAGE's
    // default structure as the door's "term on file" (2.75% → $13,750, one terms read). A house default is not a seller's agreement.
    // The rule they held is kept on the survivor: the deal's EXECUTED listing agreement prices the sheet, and an entered figure never
    // displaces it; with no agreement, an entered 6% is priced only as a labelled example and the house default is never read.
    const L1 = u("e", 1)
    const signedWorld = { transactions: [{ id: TX1, brokerage_id: B1, agent_id: AG_A, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", property_state: "TX", contact_id: null, buyer_contact_id: null, seller_contact_id: null, listing_id: L1, purchase_price: 500000 }],
      listing_agreements: [{ id: u("e", 2), brokerage_id: B1, listing_id: L1, listing_commission_rate: 2.75, buyer_commission_rate: null, total_commission_rate: null, commission_is_flat_fee: false, commission_flat_amount: null, fully_executed_at: "2026-01-05T00:00:00Z" }] }
    fresh(U_AG_A, signedWorld)
    const d3 = await drive(() => calc.calculateSellerNet({ ...base, listingCommissionPct: 6, transactionId: TX1 }))
    check("D02 DOOR POS (control): with the deal's EXECUTED agreement the door prices 2.75% → $13,750 from it (the entered 6% does not displace it), and the brokerage default is never read", d3.r?.success === true && JSON.stringify(d3.r).includes("13750") && !JSON.stringify(d3.r).includes("30000") && G.__R.terms_read === 0, d3)
    fresh(U_AG_A)
    const d3b = await drive(() => calc.calculateSellerNet({ ...base, listingCommissionPct: 6 }))
    check("W158-F DOOR NEG: with the brokerage structure configured but NO signed agreement, an entered 6% is priced only as a labelled example ($30,000, basis scenario_input) and the structure is never read", d3b.r?.success === true && JSON.stringify(d3b.r).includes("30000") && (d3b.r.assumptions ?? []).some((a: any) => a.basis === "scenario_input") && G.__R.terms_read === 0, d3b)
    fresh(U_TC, signedWorld)
    const d4 = await drive(() => calc.calculateSellerNet({ ...base, transactionId: TX1 }))
    fresh(U_TC2, signedWorld)
    const d5 = await drive(() => calc.calculateSellerNet({ ...base, transactionId: TX1 }))
    check("W157-D02 DOOR (red at base): the ASSIGNED TC prices TX1 through the real assignment reader; the TC NOT assigned to TX1 is refused with 0 terms reads",
      d4.r?.success === true && d5.r?.success === false && /not assigned/i.test(d5.r?.error ?? "") && G.__R.terms_read === 0, { d4: d4.r?.success ?? d4.threw, d5: d5.r ?? d5.threw })
    fresh(U_X)
    const d6 = await drive(() => calc.calculateSellerNet({ ...base, brokerageId: B1 }))
    check("D02 DOOR NEG: another tenant's seat naming this brokerage is refused (the session's tenant, never the body's)", d6.r?.success === false, d6.r)
  } else check("D02 calculateSellerNet is loadable", false)

  // the assignment fact (the ONE deal roster reader)
  const W = await tryLoad("lib/auth/deal-work-ownership.ts")
  if (typeof W.loadDealWorkAccess === "function") {
    fresh(null)
    const m = G.__R.mem
    const a1 = await W.loadDealWorkAccess(m, { userId: U_TC, brokerageId: B1, userType: "tc", transactionId: TX1 })
    const a2 = await W.loadDealWorkAccess(m, { userId: U_TC2, brokerageId: B1, userType: "tc", transactionId: TX1 })
    // OWNER RULING OC-5 (wave 159 resume, lane 159A0, 2026-12-07) REPLACES the positive control "a bare `tc` seat still holds the
    // assisting_tc ROLE": a coordinator works only the deals ASSIGNED to it, so the role now follows the assignment fact too.
    check("W157-D02 (absent at base): loadDealWorkAccess reports the EXPLICIT assignment — the assigned TC true and holding the assisting_tc role; a bare `tc` seat false and holding NO role on the deal (OC-5: assigned only)",
      a1.ok && a1.assignedTc === true && a1.access.roles.includes("assisting_tc") && a2.ok && a2.assignedTc === false && a2.access.role === "none", { a1: a1.assignedTc, a1roles: a1.access?.roles, a2: a2.assignedTc, roles: a2.access?.roles })
  }
}

// ═══ §B — D03 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B · D03 — one verified canonical brokerage state; the property's state decides forms")
  const S = await tryLoad("lib/brokerage/get-brokerage-settings.ts")
  if (typeof S.decideCanonicalBrokerageState !== "function") { check("W157-D03 the canonical reader exists (absent at base)", false); }
  else {
    const d = S.decideCanonicalBrokerageState
    const clean = d({ record: "fl", primaryState: "FL", complianceStateCode: null })
    const clash = d({ record: "FL", primaryState: "GA", complianceStateCode: "Georgia" })
    const settingsOnly = d({ record: null, primaryState: "TX", complianceStateCode: "TX" })
    const settingsClash = d({ record: null, primaryState: "TX", complianceStateCode: "NM" })
    const nothing = d({ record: null, primaryState: null, complianceStateCode: null })
    const err = d({ record: "FL", primaryState: null, complianceStateCode: null, readError: "permission denied" })
    check("W157-D03 POS: record + agreeing settings → FL from the account record, no flag", clean.state === "FL" && clean.source === "brokerage_record" && !clean.inconsistent && clean.flag === null, clean)
    check("W157-D03 NEG: record FL vs settings GA → the account record (FL) is canonical, the answer is INCONSISTENT and the flag names BOTH values — never a silent pick",
      clash.state === "FL" && clash.inconsistent && /FL/.test(clash.flag ?? "") && /GA/.test(clash.flag ?? "") && clash.candidates.length === 3, clash)
    check("W157-D03: no account state + one agreeing settings value → that value, labelled source 'settings' and flagged for verification", settingsOnly.state === "TX" && settingsOnly.source === "settings" && /verified/.test(settingsOnly.flag ?? ""), settingsOnly)
    check("W157-D03 NEG: no account state + DISAGREEING settings → NO state is picked (null, inconsistent, flagged)", settingsClash.state === null && settingsClash.inconsistent && /no state was picked/.test(settingsClash.flag ?? ""), settingsClash)
    check("D03: nothing anywhere → null, no flag; a refused account read → null with the error (nothing assumed)", nothing.state === null && nothing.flag === null && err.state === null && err.readError === "permission denied", { nothing, err })
    fresh(null, { global_settings: [{ brokerage_id: B1, additional_settings: { primary_state: "GA", compliance_levels: { state_code: "GA" } } }] })
    const live = await quiet(() => S.readCanonicalBrokerageState(B1, { client: G.__R.mem }))
    const other = await quiet(() => S.readCanonicalBrokerageState(B2, { client: G.__R.mem }))
    check("W157-D03 DRIVEN reader: B1 (record FL, settings GA) reads FL + inconsistent; B2 (record TX, no settings) reads TX clean — each tenant's own rows",
      live.state === "FL" && live.inconsistent === true && other.state === "TX" && other.inconsistent === false, { live, other })
    const refusing = { from: (t: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (t === "brokerages" ? { data: null, error: { message: "permission denied" } } : { data: null, error: null }) }) }) }) }
    const r = await quiet(() => S.readCanonicalBrokerageState(B1, { client: refusing }))
    check("D03 FAIL CLOSED: a refused brokerages read is reported (readError), never read as 'no state'", r.state === null && /permission denied/.test(r.readError ?? ""), r)
    const j1 = S.resolveTransactionJurisdiction({ propertyState: "Texas", brokerage: live })
    const j2 = S.resolveTransactionJurisdiction({ propertyState: null, brokerage: live })
    const j3 = S.resolveTransactionJurisdiction({ propertyState: null, brokerage: nothing })
    check("W157-D03 POS: the PROPERTY's state decides (Texas → TX over the brokerage's FL, no flag); with none, the brokerage's canonical state is used AND labelled (with its inconsistency); with neither, null",
      j1.state === "TX" && j1.source === "property" && j1.flag === null && j2.state === "FL" && j2.source === "brokerage_account" && /GA/.test(j2.flag ?? "") && j3.state === null, { j1, j2, j3 })
  }

  // the forms door, driven
  const R = await tryLoad("app/actions/ai-contract-review.ts")
  if (typeof R.generateDocumentChecklist === "function") {
    fresh(U_AG_A)
    const c1 = await drive(() => R.generateDocumentChecklist({ transactionId: TX1, transactionType: "purchase", state: "FL" }))
    check("W157-D03 FORMS POS (red at base): a deal whose PROPERTY is in TX gets a TX checklist even when the browser claims FL",
      c1.r?.success === true && G.__R.model.length === 1 && /transaction in TX\./.test(G.__R.model[0]) && !/transaction in FL\./.test(G.__R.model[0]), { r: c1.r ?? c1.threw, prompt: G.__R.model[0]?.slice(0, 120) })
    fresh(U_AG_A, { brokerages: [{ id: B1, state: null }, { id: B2, state: "TX" }] })
    const c2 = await drive(() => R.generateDocumentChecklist({ transactionId: TX2, transactionType: "purchase", state: "FL" }))
    check("W157-D03 FORMS NEG (red at base): no property state and no brokerage state → refused BEFORE the model (0 calls) — the browser's FL is never used",
      c2.r?.success === false && /no property state/i.test(c2.r?.error ?? "") && G.__R.model.length === 0, { r: c2.r ?? c2.threw, model: G.__R.model.length })
    fresh(U_AG_A)
    const c3 = await drive(() => R.generateDocumentChecklist({ transactionId: TX2, transactionType: "purchase" }))
    check("D03 FORMS: no property state → the brokerage's canonical state (FL) is used, server-side", c3.r?.success === true && /transaction in FL\./.test(G.__R.model[0] ?? ""), { r: c3.r ?? c3.threw })
  } else check("D03 generateDocumentChecklist is loadable", false)

  // source rules (comment-stripped)
  const routed = ["lib/compliance-rules/state-fair-housing.ts", "lib/kernel/milestone-calendar-bridge.ts", "lib/kernel/law-rule-healing.ts", "lib/offers/closing-cost-accuracy.ts", "app/actions/buyer-closing-costs.ts", "app/actions/documents.ts"]
  const own = /from\(\s*["']brokerages["']\s*\)\s*\.select\(\s*["']state["']\s*\)/
  const ownReaders = routed.filter((f) => own.test(stripComments(raw(f)).replace(/\s+/g, " ")))
  check(`W157-D03 NEG (red at base): none of the ${routed.length} routed callers reads brokerages.state on its own — each asks the canonical reader (${routed.length - ownReaders.length}/${routed.length})`,
    ownReaders.length === 0 && routed.every((f) => /readCanonicalBrokerageState|dealJurisdiction/.test(stripComments(raw(f)))), ownReaders)
  check("…POSITIVE CONTROL: the rule catches the old spelling (multi-line select)", own.test(`svc .from("brokerages") .select("state") .eq("id", b)`))
  const mcb = stripComments(raw("lib/kernel/milestone-calendar-bridge.ts"))
  check("W157-D03 NEG (red at base): the calendar bridge no longer picks `brokerages.state ?? settings.primary_state` silently", !/\?\?\s*settings\.primary_state/.test(mcb) && /readCanonicalBrokerageState/.test(mcb))
  check("…POSITIVE CONTROL", /\?\?\s*settings\.primary_state/.test("state: (b?.state ?? null) ?? settings.primary_state,"))
  const client = stripComments(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx"))
  check("W157-D03 NEG (red at base): the deal page no longer fills a missing state with a hard-coded 'FL'", !/\|\|\s*['"]FL['"]/.test(client))
  check("…POSITIVE CONTROL", /\|\|\s*['"]FL['"]/.test("return m?.[1] || 'FL'"))
  const idx = raw("lib/brokerage/index.ts")
  check("W157-D03: the duplicate reader file is gone and its tombstone names the survivor at lib/brokerage/get-brokerage-settings.ts (CLAUDE.md §1)",
    !existsSync(join(ROOT, "lib/brokerage/get-required-state.ts")) && /TOMBSTONE[\s\S]{0,600}readCanonicalBrokerageState at\s*\/\/?\s*lib\/brokerage\/get-brokerage-settings\.ts|TOMBSTONE[\s\S]{0,600}readCanonicalBrokerageState at[\s\S]{0,40}lib\/brokerage\/get-brokerage-settings\.ts/.test(idx) && !/from "\.\/get-required-state"/.test(stripComments(idx)))

  // ROUND 2 (item 2): THE DISAGREEMENT IS SHOWN TO THE PERSON WHO CAN FIX IT, AND ONE ACTION MAKES THEM AGREE.
  const GS = await tryLoad("app/actions/settings/global-settings-actions.ts")
  if (typeof GS.alignBrokerageStateSettingsAction === "function" && typeof GS.getBrokerageStateAgreementAction === "function") {
    const disagree = { global_settings: [{ id: u("6", 1), brokerage_id: B1, additional_settings: { primary_state: "GA", compliance_levels: { state: true, state_code: "GA" }, widget_scope: { owner_type: "brokerage" } } }, { id: u("6", 2), brokerage_id: B2, additional_settings: { primary_state: "NM" } }] }
    fresh(U_AG_A, disagree)
    const seen = await drive(() => GS.getBrokerageStateAgreementAction())
    check("W157-D03 R2 POS (absent at base): the settings card reads the canonical value (FL, account record), each disagreeing candidate WITH its source, and offers the one action",
      seen.r?.ok && seen.r.agreement.state === "FL" && seen.r.agreement.inconsistent && seen.r.agreement.canAlign && seen.r.agreement.candidates.some((c: any) => c.value === "GA" && /Workspace settings/.test(c.label)) && seen.r.agreement.candidates.some((c: any) => c.value === "FL" && /account record/.test(c.label)), seen.r ?? seen.threw)
    const before = JSON.stringify(T("global_settings"))
    const agentTry = await drive(() => GS.alignBrokerageStateSettingsAction())
    check("W157-D03 R2 NEG: an AGENT seat cannot change the brokerage's settings — refused, settings untouched", agentTry.r?.ok === false && JSON.stringify(T("global_settings")) === before, agentTry.r ?? agentTry.threw)
    G.__R.seat = U_BROKER
    const aligned = await drive(() => GS.alignBrokerageStateSettingsAction())
    const s1 = T("global_settings").find((r) => r.brokerage_id === B1)?.additional_settings
    const s2 = T("global_settings").find((r) => r.brokerage_id === B2)?.additional_settings
    check("W157-D03 R2 POS: the broker's one action makes the settings agree with the ACCOUNT RECORD (FL) — other keys kept, the account record unchanged, the other tenant's settings untouched",
      aligned.r?.ok === true && aligned.r.state === "FL" && s1?.primary_state === "FL" && s1?.compliance_levels?.state_code === "FL" && s1?.compliance_levels?.state === true && s1?.widget_scope?.owner_type === "brokerage"
      && T("brokerages").find((b) => b.id === B1)?.state === "FL" && s2?.primary_state === "NM", { aligned: aligned.r ?? aligned.threw, s1, s2 })
    const after = await drive(() => GS.getBrokerageStateAgreementAction())
    check("W157-D03 R2: after the action the card has nothing to flag (consistent, no action offered)", after.r?.ok && !after.r.agreement.inconsistent && !after.r.agreement.canAlign, after.r)
    fresh(U_BROKER, { brokerages: [{ id: B1, state: null }, { id: B2, state: "TX" }], global_settings: [{ id: u("6", 3), brokerage_id: B1, additional_settings: { primary_state: "GA" } }] })
    const noRecord = await drive(() => GS.alignBrokerageStateSettingsAction())
    check("D03 R2 NEG: with NO account state the action refuses (it never promotes a settings value to canonical) and writes nothing", noRecord.r?.ok === false && T("global_settings")[0].additional_settings.primary_state === "GA", noRecord.r)
  } else check("W157-D03 R2 the settings actions exist (absent at base)", false)
  const form = stripComments(raw("app/components/settings/GeneralSettingsForm.tsx"))
  check("W157-D03 R2 (absent at base): the Brokerage Info card (where the state is edited) renders the disagreement notice", /<BrokerageStateAgreementNotice\b/.test(form))
  const crv = stripComments(raw("app/actions/ai-contract-review.ts"))
  check("D03 R2: the contract-review results say which state was used and where it came from (jurisdiction label returned)", /jurisdiction: forms\.label/.test(crv) && (crv.match(/jurisdiction: forms\.label/g) ?? []).length >= 2)
}

// ═══ §C — D10 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C · D10 — one agent cannot cancel another agent's buyer agreement")
  const M = await tryLoad("app/actions/buyer-broker-agreements.ts")
  if (typeof M.cancelBBAAction !== "function") { check("D10 cancelBBAAction is loadable", false); return }
  const cancel = async (seat: string, id = BBA_A) => { fresh(seat); const r = await drive(() => M.cancelBBAAction({ agreementId: id, reason: "Buyer withdrew in writing" })); const row = T("buyer_broker_agreements").find((x) => x.id === id); return { r: r.r ?? r.threw, status: row?.status, by: row?.cancelled_by, ledger: G.__R.ledger } }
  const own = await cancel(U_AG_A)
  check("W157-D10 POS: the agreement's OWN agent cancels it — status cancelled, cancelled_by the agent, one LEGAL receipt", own.r?.ok === true && own.status === "cancelled" && own.by === U_AG_A && own.ledger === 1, own)
  const other = await cancel(U_AG_B)
  check("W157-D10 NEG (red at base): ANOTHER agent of the same brokerage is refused — the row stays active, no receipt claimed", other.r?.ok === false && /another agent/.test(other.r?.error ?? "") && other.status === "active" && other.by === null && other.ledger === 0, other)
  const otherLead = await cancel(U_LEAD_C)
  check("W157-D10 NEG (red at base): the lead of ANOTHER team (seat team_lead) is refused — leading a team is not leading this agent", otherLead.r?.ok === false && otherLead.status === "active" && otherLead.ledger === 0, otherLead)
  const lead = await cancel(U_LEAD_A)
  check("W157-D10 POS: the lead of the agent's OWN team (by the teams.team_lead_id fact, seat typed agent) may cancel", lead.r?.ok === true && lead.status === "cancelled", lead)
  const broker = await cancel(U_BROKER)
  check("W157-D10 POS: brokerage oversight (broker) may cancel", broker.r?.ok === true && broker.status === "cancelled", broker)
  const co = await cancel(U_CO)
  check("D10 NEG: a compliance officer does not cancel a client's contract (refused at the seat roster)", co.r?.ok === false && co.status === "active", co)
  const xt = await cancel(U_X, BBA_A)
  check("W157-D10 NEG: another TENANT's broker naming this agreement gets 'not found' and writes nothing", xt.r?.ok === false && xt.status === "active", xt)
  const xo = await cancel(U_AG_A, BBA_X)
  check("D10 NEG: this tenant's agent naming another tenant's agreement — not found, that row untouched", xo.r?.ok === false && T("buyer_broker_agreements").find((x) => x.id === BBA_X)?.status === "active", xo)
  const G2 = await tryLoad("lib/buyer-broker/gate.ts")
  if (typeof G2.buyerAgreementCancelDecision === "function") {
    const ov = new Set(["broker", "broker_owner", "broker_admin", "admin"])
    const f = (o: any) => G2.buyerAgreementCancelDecision({ sameTenantRowFound: true, isAgreementAgent: false, userType: "agent", leadsAgreementAgentsTeam: false, ...o }, ov)
    check("D10 PURE rule: own agent / oversight / own team lead → allowed; anyone else and a missing row → refused", f({ isAgreementAgent: true }).ok && f({ userType: "broker" }).ok && f({ leadsAgreementAgentsTeam: true }).ok && !f({}).ok && !f({ userType: "team_lead" }).ok && !f({ sameTenantRowFound: false, isAgreementAgent: true }).ok)
  } else check("W157-D10 the cancel decision exists (absent at base)", false)

  // ROUND 2 (item 4): THE PARTIES — the buyer asks to cancel from the portal; a REQUEST, routed, visible, never a one-click void.
  if (typeof M.requestBuyerAgreementCancellationAction === "function") {
    const people = {
      contacts: [
        { id: C1, contact_id: u("4", 1), brokerage_id: B1, contact_user_id: U_BUYER, email: "buyer@example.test", agent_id: AG_A },
        { id: C3, contact_id: u("4", 3), brokerage_id: B1, contact_user_id: U_BUYER2, email: "other@example.test", agent_id: AG_B },
        { id: C2, contact_id: u("4", 2), brokerage_id: B2, contact_user_id: null, email: "x@example.test", agent_id: AG_X },
      ],
      activities: [], notifications: [], portal_contact_invites: [],
    }
    const ask = (seat: string, contactId: string, agreementId = BBA_A) => drive(() => M.requestBuyerAgreementCancellationAction({ contactId, agreementId, reason: "We are moving out of state." }))
    fresh(U_BUYER, people)
    const r1 = await ask(U_BUYER, C1)
    const acts = T("activities"), notes = T("notifications")
    const agr = T("buyer_broker_agreements").find((x) => x.id === BBA_A)
    check("W157-D10 R4 POS (absent at base): the BUYER asks to cancel their own agreement — one pending request records who (portal user + contacts.id), when and the reason; the agreement STAYS active",
      r1.r?.ok === true && acts.length === 1 && acts[0].status === "pending" && acts[0].entity_id === BBA_A && acts[0].contact_id === C1 && acts[0].metadata?.requested_by_user_id === U_BUYER && /moving out of state/.test(acts[0].description) && !!acts[0].metadata?.requested_at && agr?.status === "active", { r: r1.r ?? r1.threw, acts })
    check("W157-D10 R4 POS: the agreement's AGENT and the brokerage's oversight are notified (agents.user_id crossed, not agents.id)",
      notes.some((n) => n.user_id === U_AG_A) && notes.some((n) => n.user_id === U_BROKER) && notes.every((n) => n.brokerage_id === B1 && n.type === "buyer_agreement_cancellation_requested") && !notes.some((n) => n.user_id === U_AG_B), notes.map((n) => n.user_id))
    const seen = await drive(() => M.getMyBuyerAgreementCancellationRequestAction({ contactId: C1, agreementId: BBA_A }))
    const again = await ask(U_BUYER, C1)
    check("W157-D10 R4: the buyer SEES the pending request; asking again records nothing new (one request, one set of notices)", seen.r?.ok && !!seen.r.request && again.r?.ok === true && again.r.existing === true && T("activities").length === 1 && T("notifications").length === notes.length, { seen: seen.r, again: again.r })
    G.__R.seat = U_AG_A
    const done = await drive(() => M.cancelBBAAction({ agreementId: BBA_A, reason: "Buyer's written release received" }))
    check("W157-D10 R4: the agreement ends only through the existing termination flow (the agent's cancel), which CLOSES the buyer's request", done.r?.ok === true && T("activities")[0].status === "completed" && T("buyer_broker_agreements").find((x) => x.id === BBA_A)?.status === "cancelled", { done: done.r, act: T("activities")[0]?.status })
    fresh(U_BUYER2, people)
    const other1 = await ask(U_BUYER2, C1)
    const other2 = await ask(U_BUYER2, C3)
    check("W157-D10 R4 NEG: a DIFFERENT portal contact is refused on another buyer's portal, and on their own portal cannot reach another buyer's agreement — nothing recorded, no notice",
      other1.r?.ok === false && other2.r?.ok === false && T("activities").length === 0 && T("notifications").length === 0, { other1: other1.r, other2: other2.r })
    fresh(U_AG_A, people)
    const imp = await ask(U_AG_A, C1)
    check("W157-D10 R4 NEG: an AGENT acting as the buyer (staff of the tenant on the buyer's portal) is refused — only the buyer themselves may ask", imp.r?.ok === false && T("activities").length === 0, imp.r)
    fresh(U_BUYER, people)
    const xt = await ask(U_BUYER, C1, BBA_X)
    check("W157-D10 R4 NEG: another TENANT's agreement named from the buyer's own portal — not found, nothing recorded", xt.r?.ok === false && T("activities").length === 0, xt.r)
  } else check("W157-D10 R4 the buyer's cancellation request door exists (absent at base)", false)

  // the PostgREST door — m1180 (text; not applied)
  const mig = stripComments(raw("supabase/migrations/m1180-one-agent-cannot-write-another-agents-buyer-agreement.sql").replace(/--[^\n]*/g, ""))
  const narrows = (sql: string) => {
    const m = /ALTER POLICY bba_tenant_write ON public\.buyer_broker_agreements\s+USING\s*\(([\s\S]*?)\)\s*WITH CHECK\s*\(([\s\S]*)\)\s*;/.exec(sql)
    if (!m) return false
    const arm = (s: string) => /'agent'::text/.test(s) && /agent_id\s*=\s*public\.current_user_agent_id\(\)/.test(s) && /public\.agent_team_id\(agent_id\)\s*=\s*public\.current_user_led_team_id\(\)/.test(s) && !/'team_lead'::text,\s*'agent'::text\]\)\)\)\)\s*$/.test(s.trim())
    return arm(m[1]) && arm(m[2])
  }
  check("W157-D10 (absent at base): m1180 narrows bba_tenant_write — an agent / team_lead seat writes only its own agreement or its led team's, in USING and in WITH CHECK", narrows(mig))
  const m781 = raw("supabase/migrations/m781-legacy-superadmin-user-type-arms-leave-the-live-policies.sql")
  const m781stmt = /ALTER POLICY bba_tenant_write[\s\S]*?;\n/.exec(m781)?.[0] ?? ""
  check("…POSITIVE CONTROL: m781's statement (any agent, any row of the tenant) FAILS the rule", m781stmt.length > 0 && !narrows(m781stmt))
}

// ═══ §D — D11 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D · D11 — a signed agreement supports servicing texts, not campaign texts")
  const CC = await tryLoad("lib/kernel/communication-compliance.ts")
  const contact = { id: C1, brokerage_id: B1, tcpa_consent: false, dnc_status: false, sms_opt_out: false, call_stop_flag: false, phone_opt_out: false, email_opt_out: false, opt_out_channels: [], state: "FL", status: "active" }
  const repr = { contacts: [contact] }
  const gate = async (purpose: string | undefined, withRep = true) => {
    fresh(null, withRep ? repr : { contacts: [contact], buyer_broker_agreements: [] })
    return (await drive(() => CC.evaluateOutboundCompliance({ contact, channel: "sms", content: "Hi", actorContext: { brokerageId: B1, actorType: "system" }, ...(purpose ? { channelPurpose: purpose } : {}) }))).r
  }
  if (typeof CC.evaluateOutboundCompliance === "function") {
    const camp = await gate("campaign"), upd = await gate("update"), conv = await gate("conversation"), tr = await gate("transactional")
    check("W157-D11 NEG: a represented contact (active buyer agreement) with NO consent — a CAMPAIGN text is blocked (no_tcpa_consent)", camp?.allowed === false && camp?.primaryReason === "no_tcpa_consent", camp)
    check("W157-D11 POS: …while a SERVICING text (update / conversation / transactional) to the same contact is still cleared by the representation", upd?.allowed === true && conv?.allowed === true && tr?.allowed === true, [upd?.allowed, conv?.allowed, tr?.allowed])
    const none = await gate("update", false)
    check("D11 POSITIVE CONTROL: with NO representation the same servicing text is blocked — the representation is what cleared it", none?.allowed === false, none)
  } else check("D11 evaluateOutboundCompliance is loadable", false)

  // the campaign path: the bundle's SMS preset → dispatchSms (counted seam)
  const P = await tryLoad("lib/sms/orchestrate-sms-preset-send.ts")
  if (typeof P.orchestrateSmsPresetSend === "function") {
    fresh(null, { ...repr, sms_presets: [{ id: u("5", 1), brokerage_id: B1, name: "Spring push", body: "Hi {{first_name}}, homes are moving!", is_active: true }] })
    await drive(() => P.orchestrateSmsPresetSend({ brokerageId: B1, presetId: u("5", 1), contactId: C1, toPhone: "+13055550100", systemSource: "crm_contact_bundle_send" }))
    const sent = G.__R.sms[0]
    // the purpose dispatchSms hands the gate = the REAL channelPurposeFor (lib/providers/dispatch.ts, loaded by path — only its
    // `@/lib/providers/dispatch` specifier is the counted seam above) applied to the params the preset sender passed.
    const DISP = await tryLoad("lib/providers/dispatch.ts")
    const purposeAtGate = typeof DISP.channelPurposeFor === "function" && sent ? DISP.channelPurposeFor(sent) : null
    check("W157-D11 NEG (red at base): the campaign bundle's SMS preset states channelPurpose 'campaign' to dispatchSms (unstated, 'crm_contact_bundle_send' inferred to 'conversation')",
      G.__R.sms.length === 1 && sent?.channelPurpose === "campaign", { sent: sent && { channelPurpose: sent.channelPurpose, systemSource: sent.systemSource }, purposeAtGate })
    if (typeof CC.evaluateOutboundCompliance === "function") {
      const atGate = await gate(purposeAtGate)
      check("W157-D11 NEG (red at base): …so at the dispatch gate the signed agreement does NOT clear that campaign text for an unconsented contact", atGate?.allowed === false, { purposeAtGate, atGate })
    }
  } else check("D11 orchestrateSmsPresetSend is loadable", false)

  // dispatchSms passes the purpose INTO the gate (ALREADY TRUE at base) — stripped source, with a control
  const disp = stripComments(raw("lib/providers/dispatch.ts"))
  const smsBody = (() => { const i = disp.indexOf("export async function dispatchSms("); const j = disp.indexOf("\nexport ", i + 10); return i < 0 ? "" : disp.slice(i, j) })()
  // Round 2: the purpose handed over is smsChannelPurpose(params) (stated, else campaign); at base it was channelPurposeFor(params).
  const passes = (s: string) => /evaluateOutboundCompliance\(\{[\s\S]{0,400}channel:\s*"sms"[\s\S]{0,300}channelPurpose:\s*(?:channelPurposeFor|smsChannelPurpose)\(params\)/.test(s)
  check("W157-D11 (ALREADY TRUE at base): dispatchSms hands evaluateOutboundCompliance the send's purpose", passes(smsBody))
  check("…POSITIVE CONTROL: a call without the purpose fails the rule", !passes(`evaluateOutboundCompliance({ contact: recipient, channel: "sms", content: params.message, actorContext: {} })`))
  const vd = stripComments(raw("lib/voicedrop/orchestrate-voicedrop-send.ts"))
  check("W157-D11 NEG (red at base): the bundle's ringless voicemail (a call) states channelPurpose 'campaign' to the kernel gate", /evaluateOutbound\(\{[\s\S]{0,500}channelPurpose:\s*"campaign"/.test(vd))
  // ROUND 2 (item 1): EVERY PRODUCTION SMS CALLER STATES ITS PURPOSE; AN UNSTATED PURPOSE IS NEVER THE PERMISSIVE ONE.
  const found = smsCallSites()
  const unstated = found.sites.filter((s) => !s.states)
  console.log(`  · SMS door call sites (app/ + lib/, comment-stripped, object-literal argument): ${found.sites.length}; pass-through seams (argument not a literal): ${found.passThrough.length} (${found.passThrough.join(", ")})`)
  check(`W157-D11 R1 NEG (red at base): every production call of the SMS door states channelPurpose — ${found.sites.length - unstated.length}/${found.sites.length}`, found.sites.length >= 20 && unstated.length === 0, unstated.map((s) => s.at))
  const ctl = sitesIn("x.ts", `await dispatchSms({ to: p, message: m, systemSource: "x" })\nawait deps.dispatchSms({ ...common, message: b, channelPurpose: "campaign" })`)
  check("…POSITIVE CONTROL: the finder flags a call with no purpose and passes one that states it", ctl.length === 2 && ctl[0].states === false && ctl[1].states === true, ctl)
  const DSP = await tryLoad("lib/providers/dispatch.ts")
  const AR = await tryLoad("lib/kernel/compliance/active-representation.ts")
  check("W157-D11 R1 NEG (absent at base): a NEW caller that passes no purpose is judged as PROMOTIONAL (smsChannelPurpose → campaign), whatever its system source",
    typeof DSP.smsChannelPurpose === "function" && DSP.smsChannelPurpose({ systemSource: "inbox_reply" }) === "campaign" && DSP.smsChannelPurpose({ channelPurpose: "update" }) === "update")
  check("W157-D11 R1 NEG (red at base): at the gate an UNSTATED purpose is not covered by a representation", typeof AR.representationConsentCovers === "function" && AR.representationConsentCovers(undefined) === false && AR.representationConsentCovers("update") === true)
  if (typeof CC.evaluateOutboundCompliance === "function") {
    const un = await gate(undefined), sv = await gate("update")
    check("W157-D11 R1 DRIVEN: a represented contact with no consent — an UNSTATED text is blocked (red at base) while a stated SERVICING text still goes (control)", un?.allowed === false && sv?.allowed === true, { un: un?.allowed, sv: sv?.allowed })
  }
  const callGates = stripComments(raw("lib/voice/outbound-call-gates.ts"))
  check("D11 CALL DOOR: the one outbound call gate stack has NO representation shortcut (consent is the TCPA gate's, unstated or not)", /enforceTCPACompliance\(/.test(callGates) && !/hasActiveRepresentation|representationConsentCovers/.test(callGates))
  check("…POSITIVE CONTROL", /hasActiveRepresentation/.test("consent = c.tcpa || await hasActiveRepresentation(svc, id, b)"))

  const ar = stripComments(raw("lib/kernel/compliance/active-representation.ts"))
  check("D11: the servicing purposes the representation may cover are exactly conversation, update, transactional — never campaign", /REPRESENTATION_SERVICING_PURPOSES[^=]*=\s*new Set<ChannelPurpose>\(\["conversation", "update", "transactional"\]\)/.test(ar))
}

// ── the literal-commission-default finder (comment-stripped; CLAUDE.md §2) ────────────────────────────────────────────────
// A HIT is a line, within 3 lines of a commission / split-rate identifier, that puts 0.06 / 0.03 / 0.025 / 6 / 3 / 2.5 in a
// default or assignment position (after =, :, ??, ||) or prints "6%" / "3%" / "2.5%". The denominator is every line inside such a
// window. BLIND SPOTS: a rate built by arithmetic (`6 / 100`), held in a differently named constant far from the word, or
// fetched from a JSON fixture is not seen; `.split(` (the string method) is excluded from the identifier.
const COMMISSION_ID = /commission|\bsplit(?:_?(?:percent|pct|rate|decimal))\w*|agent_?split/i
const COMMISSION_LITERAL_PATTERN = /(?:=|:|\?\?|\|\|)\s*\(?\s*(?:0\.06|0\.03|0\.025|6|3|2\.5)(?![\w.%])|(?<![\w.])(?:6|3|2\.5)\s*%/
/** Each remaining hit, JUSTIFIED (file + the fragment it matches). Everything else fails the check. */
const COMMISSION_LITERAL_JUSTIFIED: Array<{ file: string; frag: RegExp; why: string }> = [
  { file: "lib/platform/demo-tenant.ts", frag: /commission_percentage: 3/, why: "the labelled DEMO tenant's fixture deals (is_demo), never a real tenant's figure" },
  { file: "lib/training/objection-scenarios.ts", frag: /Why should I pay you 6%/, why: "a role-play line a seller SAYS in objection training — dialogue, not a price" },
  { file: "lib/workflow/intake/voice-to-bba.ts", frag: /commissionPercentage: 2\.5 not "2\.5%"/, why: "a number-FORMAT instruction to the intake parser (write 2.5, not \"2.5%\"); sets no value" },
  { file: "app/actions/listing-video.ts", frag: /variants: 3/, why: "window noise: a variant count, not a rate" },
  { file: "app/api/cron/publish-social-posts/route.ts", frag: /max: 3/, why: "window noise: a batch size" },
  { file: "lib/kernel/manager-registry.ts", frag: /proof: "test:/, why: "registry prose describing proofs (a string), not a computed rate" },
  { file: "lib/kernel/platform-skill-examples.ts", frag: /authority_requirement: 3/, why: "window noise: an authority level" },
  { file: "lib/kernel/strategy-library.ts", frag: /recommended: 3|cadenceDays: 3/, why: "window noise: an authority level / a cadence" },
]
function commissionLiteralLines(file: string, src: string): Array<{ file: string; line: number; text: string }> {
  const L = stripComments(src).split("\n"), out: Array<{ file: string; line: number; text: string }> = []
  for (let i = 0; i < L.length; i++) if (COMMISSION_ID.test(L.slice(Math.max(0, i - 3), i + 1).join(" ")) && COMMISSION_LITERAL_PATTERN.test(L[i])) out.push({ file, line: i + 1, text: L[i].trim() })
  return out
}
function commissionLiteralSites(): { hits: Array<{ file: string; line: number; text: string }>; denominator: number; files: number } {
  const hits: Array<{ file: string; line: number; text: string }> = []
  let denominator = 0, files = 0
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(rel); continue }
      if (!/\.(ts|tsx)$/.test(e.name)) continue
      const src = readFileSync(join(ROOT, rel), "utf8")
      if (!COMMISSION_ID.test(src)) continue
      files++
      const L = stripComments(src).split("\n")
      for (let i = 0; i < L.length; i++) if (COMMISSION_ID.test(L.slice(Math.max(0, i - 3), i + 1).join(" "))) denominator++
      hits.push(...commissionLiteralLines(rel, src))
    }
  }
  walk("app"); walk("lib")
  return { hits, denominator, files }
}

// ── the SMS-door call-site finder (comment-stripped; CLAUDE.md §2) ────────────────────────────────────────────────────────
// A call site is `dispatchSms(` / `deps.dispatchSms(` / `dispatch.dispatchSms(` / the sphere's `sendSms(` alias with an OBJECT
// LITERAL argument; it "states" its purpose when that literal (balanced braces) names `channelPurpose:`. A call whose argument is
// not a literal (`dispatchSms(p as never)` — a seam forwarding its caller's object) is listed as a pass-through, not judged.
// BLIND SPOT: a purpose carried inside a spread variable (`{ ...common }`) is not seen — every such site here names it inline.
function sitesIn(file: string, src: string): Array<{ at: string; states: boolean }> {
  const s = stripComments(src)
  const out: Array<{ at: string; states: boolean }> = []
  const re = /\b(?:dispatchSms|sendSms)\(\s*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    const open = s.indexOf("{", m.index)
    let depth = 0, i = open
    for (; i < s.length; i++) { const ch = s[i]; if (ch === "{") depth++; else if (ch === "}") { depth--; if (depth === 0) break } }
    const body = s.slice(open, i + 1)
    out.push({ at: `${file}:${s.slice(0, m.index).split("\n").length}`, states: /\bchannelPurpose\s*:/.test(body) })
  }
  return out
}
function smsCallSites(): { sites: Array<{ at: string; states: boolean }>; passThrough: string[] } {
  const sites: Array<{ at: string; states: boolean }> = [], passThrough: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(rel); continue }
      if (!/\.(ts|tsx)$/.test(e.name) || rel === "lib/providers/dispatch.ts") continue
      const src = readFileSync(join(ROOT, rel), "utf8")
      if (!/dispatchSms|sendSms\(/.test(src)) continue
      sites.push(...sitesIn(rel, src))
      const s = stripComments(src)
      for (const p of s.matchAll(/\b(?:dispatchSms|sendSms)\((?!\s*\{)(?!\s*\))(?!params)([^)\n]{0,40})/g)) {
        if (/export|function|async \(|=>/.test(s.slice(Math.max(0, (p.index ?? 0) - 40), p.index))) continue
        passThrough.push(`${rel}:${s.slice(0, p.index).split("\n").length}`)
      }
    }
  }
  walk("app"); walk("lib")
  return { sites, passThrough }
}

async function main() {
  console.log(`wave157-r1-guard — tree: ${ROOT}`)
  await sectionA()
  await sectionB()
  await sectionC()
  await sectionD()
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(failed === 0 ? "WAVE157_R1_PASS" : "WAVE157_R1_FAIL")
  console.log("BLIND SPOTS: in-memory data only (SIMULATED); m1180 checked as text, not applied; dispatchSms not driven end to end (pass-through is a source rule) and the wire TCPA gate is not exercised; live state disagreement not re-measured; office-address state readers not routed; the SMS finder cannot see a purpose carried only in a spread variable; the buyer cancellation request is recorded on activities (no dedicated table) and its notices are in-app only.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
