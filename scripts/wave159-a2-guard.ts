#!/usr/bin/env tsx
/**
 * scripts/wave159-a2-guard.ts — WAVE 159 · LANE 159A2: the office-aware deal desk applied to every deal, offer, e-sign,
 * compliance and listing door of the lane.
 *
 * The rule (directive Lane 159A, report Q33 "owner tenant-wide, broker per location"): a ROLE is not REACH. Each door asks the
 * existing primitives — decideDealDesk (lib/transactions/role-guard.ts, office-aware since lane 159A0) where there is a deal;
 * assertOverseesAgentWork / the list scope (lib/auth/agent-work-oversight.ts) on the record's agent where there is not;
 * assertCanActOnContact for a buyer — BEFORE its service-client read, model / provider call, ledger reservation or write, and
 * relays the rule's own English (outside_office and office_unreadable included), never a code.
 *
 * DRIVES THE REAL ENTRYPOINTS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159A2_ROOT (default:
 * this tree) so the same file run against the base tree shows which cases were admitted there. The world is lane 159A0's:
 * 2 tenants × 2 offices × 2 teams; seats owner (a recorded tenant leadership grant), office-1 broker, office-2 broker admin, two
 * team leads, three agents, compliance officer, isa, coordinator (tc), vendor, contact, and tenant B's owner and agent.
 * Every negative has a positive control beside it; every refused call is shown reaching NO write, model, provider or send.
 * No clock judged, no random id, no sleep: every id is fixed.
 *
 * Stubbed with registerHooks (counted, never a product edit): server-only, next/cache, next/headers, next/navigation (redirect
 * and notFound throw a tagged error), lib/supabase/server + service (the in-memory client; auth.getUser answers the seat),
 * lib/teams/team-scope leadsAgentsTeam (answered from teams.team_lead_id + agents.team_id), the milestone service, the
 * geocoder (each geocode a counted provider call — the tour optimizer kernel behind optimizeTourRoute runs for real), the off-market runner, the offer kernel's loadOfferWorkspace / rejectOffer, the deal-mobility
 * case list, ensureAgentContextInPlace. SIMULATED: no live database, no row security, no CHECK or FK.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-a2-guard.ts
 * Red at base:  W159A2_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-a2-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159A2_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${process.env.W159A2_DEBUG && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__A2 = { mem: null as MemClient | null, seat: null as string | null, refuse: null as string | null, calls: { model: 0, provider: 0, milestones: 0, kernel: 0 } }
G.__A2.base = () => {
  const m = G.__A2.mem as MemClient
  const client: any = Object.assign(m, { auth: { getUser: async () => ({ data: { user: G.__A2.seat ? { id: G.__A2.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } })
  const table = G.__A2.refuse as string | null
  if (!table) return client
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(client, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const C = "globalThis.__A2.calls"
const OVERRIDE: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__A2.base() }; export async function createServerClient(){ return globalThis.__A2.base() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__A2.base() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${C}.model++; return { text: 'stub', usage: {} } }; export async function generateObjectRouted(){ ${C}.model++; return { object: {}, usage: {} } }`,
  "lib/kernel/offers.ts": `export async function loadOfferWorkspace(id){ const o = (globalThis.__A2.mem.tables.offers ?? []).find((x) => x.id === id); return o ? { success: true, data: { offer: o, listing: null, contact: null, history: [] } } : { success: false } }; export async function rejectOffer(){ ${C}.kernel++; return { success: true } }; export async function issueCounterOffer(){ ${C}.kernel++; return { success: true } }; export async function withdrawOffer(){ ${C}.kernel++; return { success: true } }`,
  "lib/kernel/brokerage-transfer.ts": "export async function listDealMobilityCases(){ return { ok: true, cases: globalThis.__A2.mem.tables.deal_mobility_cases ?? [] } }",
  "lib/kernel/transactions.ts": `export async function emitClientFriendlyUpdateCommand(p){ ${C}.kernel++; globalThis.__A2.lastEmit = p; return { success: true } }`,
}
OVERRIDE["lib/transactions/milestone-service.ts"] = `export async function completeMilestone(){ ${C}.milestones++ }; export async function setMilestoneDate(){ ${C}.milestones++ }; export async function overrideMilestone(){ ${C}.milestones++ }`
const REPLACE: Record<string, string> = {
  "lib/teams/team-scope.ts": "export async function leadsAgentsTeam(_svc, userId, agentId){ const t = globalThis.__A2.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }",
  // SIMULATED geocoder: every call is a counted provider call; "N Tour Lane" (an outside-brokerage address — no listing behind it)
  // gets a fixed coordinate so the optimizer really sequences and saves the route (canary 25), anything else is unplaceable.
  "lib/external/nominatim-geocode.ts": `export function createCachedGeocoder(){ return async (p) => { ${C}.provider++; const m = /^(\\d+) Tour Lane/.exec(String(p?.address ?? '')); return m ? { lat: 30.55 + Number(m[1]) * 0.07, lng: -87.12 + Number(m[1]) * 0.01 } : null } }`,
  "lib/buyer-search/investor-offmarket-runner.ts": `export async function runInvestorOffMarketMatch(){ ${C}.provider++; return { ok: false, reason: 'no_box' } }; export async function getInvestorDealMatch(){ ${C}.provider++; return { matches: [] } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function redirect(u){ throw new Error('REDIRECT:' + u) }; export function notFound(){ throw new Error('NOT_FOUND') }; export function useRouter(){ return {} }; export function usePathname(){ return '' }; export function useSearchParams(){ return new URLSearchParams() }",
  "next/link": "export default function Link(p){ return p?.children ?? null }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
/** A "use client" module is a boundary the server page only REFERENCES: it is replaced by inert components of the same export
 *  names (the page's own server code — the gate under test — still runs for real). */
function clientStub(file: string): string | null {
  let src = ""
  try { src = readFileSync(file, "utf8") } catch { return null }
  if (!/^\s*["']use client["']/.test(stripComments(src))) return null
  const names = new Set<string>()
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(",")) { const p = part.trim().replace(/^type\s+/, ""); if (!p || /^type\s/.test(part.trim())) continue; const n = p.split(/\s+as\s+/).pop()!.trim(); if (n && n !== "default") names.add(n) }
  const hasDefault = /^export\s+default\b/m.test(src)
  return [...names].map((n) => `export function ${n}(){ return null }`).join("; ") + (hasDefault ? "; export default function ClientStub(){ return null }" : "")
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    if (path.startsWith("file:") && /\.(tsx|jsx)$/.test(path)) { const stub = clientStub(fileURLToPath(path)); if (stub !== null) return { url: dataUrl(stub), shortCircuit: true } }
    return r
  },
})
/** Loads a product module from ROOT. A module that fails to load is a FAILED check (never a silent skip), with the reason. */
const load = async (p: string): Promise<any> => {
  try { const m: any = await import(pathToFileURL(join(ROOT, p)).href); return m?.default && typeof m.default === "object" && !Array.isArray(m.default) && m.default.default ? { ...m.default, ...m } : m }
  catch (e) { const err = String((e as Error)?.message ?? e).slice(0, 400); check(`module loads: ${p}`, false, err); return { __err: err } }
}

// ── the world (lane 159A0's fixture, fixed uuid-shaped ids) plus the records this lane's doors act on ────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9), U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12)
const U_VENA = id("a", 13), U_CONA = id("a", 14), U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const DA1 = id("d", 1), DA2 = id("d", 2), DA_NONE = id("d", 3), DA_MIX = id("d", 4), DA_BRKOWN = id("d", 5), DA_FOREIGN = id("d", 6), DB1 = id("d", 7)
const C_A1 = id("e", 1), C_A2 = id("e", 2), C_B1 = id("e", 4)
const L_A1 = id("5", 1), L_A2 = id("5", 2)
const O_OUT1 = id("6", 1), O_OUT2 = id("6", 2), O_IN1 = id("6", 3), O_IN2 = id("6", 4)
const OI1 = id("7", 1), OI2 = id("7", 2)
const CTV1 = id("8", 1), CTV2 = id("8", 2)
const SIG1 = id("4", 1), SIG2 = id("4", 2), PD1 = id("4", 3), PD2 = id("4", 4), PD3 = id("4", 5)
const DOC1 = id("0", 1), DOC2 = id("0", 2), TR1 = id("0", 3), TR2 = id("0", 4)
const COM1 = id("9", 11), COM2 = id("9", 12), COM_B = id("9", 13)
const TOUR1 = id("f", 1), TOUR2 = id("f", 2), TOUR_MIX = id("f", 3), TOUR_B = id("f", 4)
// OC-5 (wave 159 resume): the coordinator seat U_TCA holds ONE transaction_coordinators row, named on deal DA1 (and so on DA1's
// listing L_A1) and on buyer C_A1 (contacts.tc_user_id). Every other deal, listing and contact of the tenant is NOT assigned.
const TCROW = id("9", 31)
const DEALS_A = [DA1, DA2, DA_NONE, DA_MIX, DA_BRKOWN, DA_FOREIGN]
const MS = (d: string) => `${d.slice(0, 9)}1111-4000-8000-${d.slice(-12)}`
const CL = (d: string) => `${d.slice(0, 9)}2222-4000-8000-${d.slice(-12)}`
const CK = (d: string) => `${d.slice(0, 9)}3333-4000-8000-${d.slice(-12)}`

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, team_role: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const deal = (did: string, b: string, agent_id: string | null, buyer: string | null = null, seller: string | null = null): Row =>
    ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: buyer, seller_agent_id: seller, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null, property_address: `Deal ${did.slice(-2)}` })
  const offer = (oid: string, agent_id: string, contact_id: string, listing_id: string | null, extra: Row = {}): Row =>
    ({ id: oid, brokerage_id: BA, agent_id, contact_id, listing_id, parent_offer_id: null, transaction_id: null, offer_type: "offer", status: "pending", metadata: {}, property_address: `Offer ${oid.slice(-2)}`, offer_price: 500000, created_at: "2026-01-01T00:00:00.000Z", ...extra })
  return memSupabase({
    brokerages: [{ id: BA, name: "Tenant A", plan_tier: "multi_location" }, { id: BB, name: "Tenant B", plan_tier: "multi_location" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active" }, { id: LA2, brokerage_id: BA, status: "active" }, { id: LB1, brokerage_id: BB, status: "active" }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null }, { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null }],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2), usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_AGA3, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"), usr(U_ISAA, BA, "isa"), usr(U_TCA, BA, "tc"),
      usr(U_VENA, BA, "vendor"), usr(U_CONA, BA, "contact"), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      // OC-4: the compliance officer's RECORDED tenant-wide grant (their writes are checked against it at the moment of write).
      { id: id("9", 3), brokerage_id: BA, user_id: U_COA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], transaction_assignments: [], impersonation_sessions: [], agent_action_ledger: [], action_ledger: [],
    transaction_coordinators: [{ id: TCROW, brokerage_id: BA, user_id: U_TCA, display_name: "Coordinator A", is_active: true, max_active_deals: 10, created_at: "2026-01-01T00:00:00.000Z" }],
    transactions: [{ ...deal(DA1, BA, AGA1), contact_id: C_A1, coordinator_id: TCROW, listing_id: L_A1 }, { ...deal(DA2, BA, AGA2), contact_id: C_A2 }, deal(DA_NONE, BA, null), deal(DA_MIX, BA, AGA2, AGA1), deal(DA_BRKOWN, BA, AGA2, null, AGA_BRK1), deal(DA_FOREIGN, BA, AGB1), deal(DB1, BB, AGB1)],
    transaction_milestones: [...DEALS_A, DB1].map((d) => ({ id: MS(d), brokerage_id: d === DB1 ? BB : BA, transaction_id: d, milestone_name: "Inspection", status: "pending", is_client_visible: false })),
    transaction_compliance_log: [...DEALS_A, DB1].map((d) => ({ id: CL(d), brokerage_id: d === DB1 ? BB : BA, transaction_id: d, check_type: "hoa_documents", check_label: "HOA Documents Delivered", status: "pending", is_blocking: false, created_at: "2026-01-01T00:00:00.000Z" })),
    transaction_commissions: [{ id: COM1, brokerage_id: BA, transaction_id: DA1, status: "approved", recipient_type: "agent", recipient_id: AGA1 }, { id: COM2, brokerage_id: BA, transaction_id: DA2, status: "approved", recipient_type: "agent", recipient_id: AGA2 }, { id: COM_B, brokerage_id: BB, transaction_id: DB1, status: "approved", recipient_type: "agent", recipient_id: AGB1 }],
    closing_checklist_items: [...DEALS_A, DB1].map((d) => ({ id: CK(d), brokerage_id: d === DB1 ? BB : BA, transaction_id: d, item_name: "Final walkthrough", completed: false, completed_at: null })),
    agent_commissions: [], transaction_timeline: [],
    contacts: [
      { id: C_A1, contact_id: id("e", 11), brokerage_id: BA, agent_id: AGA1, tc_user_id: U_TCA, first_name: "Avery", last_name: "One", email: "a1@example.test", buyer_stage: "BUYER_SEARCHING", deleted_at: null },
      { id: C_A2, contact_id: id("e", 12), brokerage_id: BA, agent_id: AGA2, tc_user_id: null, first_name: "Blake", last_name: "Two", email: "a2@example.test", buyer_stage: "BUYER_SEARCHING", deleted_at: null },
      { id: C_B1, contact_id: id("e", 14), brokerage_id: BB, agent_id: AGB1, tc_user_id: null, first_name: "Casey", last_name: "Bee", email: "b1@example.test", buyer_stage: "BUYER_SEARCHING", deleted_at: null },
    ],
    listings: [
      { id: L_A1, brokerage_id: BA, agent_id: AGA1, address: "1 Office One Rd", status: "active", lifecycle_stage: "PRE_LISTING", list_price: 400000, updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null, archived_at: null },
      { id: L_A2, brokerage_id: BA, agent_id: AGA2, address: "2 Office Two Rd", status: "active", lifecycle_stage: "PRE_LISTING", list_price: 600000, updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null, archived_at: null },
    ],
    offers: [offer(O_OUT1, AGA1, C_A1, null), offer(O_OUT2, AGA2, C_A2, null), offer(O_IN1, AGA1, C_A1, L_A1), offer(O_IN2, AGA2, C_A2, L_A2)],
    offer_intents: [
      { id: OI1, brokerage_id: BA, agent_id: AGA1, contact_id: C_A1, status: "requested", source: "portal", created_at: "2026-01-01T00:00:00.000Z" },
      { id: OI2, brokerage_id: BA, agent_id: AGA2, contact_id: C_A2, status: "requested", source: "portal", created_at: "2026-01-01T00:00:00.000Z" },
    ],
    contract_term_versions: [
      { id: CTV1, brokerage_id: BA, transaction_id: DA1, root_offer_id: null, offer_id: null, document_id: null, source: "addendum", status: "proposed", terms: {}, evidence: {}, version_no: 2 },
      { id: CTV2, brokerage_id: BA, transaction_id: DA2, root_offer_id: null, offer_id: null, document_id: null, source: "addendum", status: "proposed", terms: {}, evidence: {}, version_no: 2 },
    ],
    manager_signals: [
      { id: SIG1, brokerage_id: BA, signal_type: "stage_advance_candidate", status: "open", payload: { transaction_id: DA1, to_stage: "CLOSING_PREP" } },
      { id: SIG2, brokerage_id: BA, signal_type: "stage_advance_candidate", status: "open", payload: { transaction_id: DA2, to_stage: "CLOSING_PREP" } },
    ],
    policy_decisions: [
      { id: PD1, brokerage_id: BA, transaction_id: DA1, document_id: null, target_type: "transaction_stage", target_id: "x", decision: "amber", reasons_json: [], created_at: "2026-01-02T00:00:00.000Z" },
      { id: PD2, brokerage_id: BA, transaction_id: DA2, document_id: null, target_type: "transaction_stage", target_id: "x", decision: "amber", reasons_json: [], created_at: "2026-01-02T00:00:00.000Z" },
      { id: PD3, brokerage_id: BA, transaction_id: null, document_id: null, target_type: "newsletter", target_id: "x", decision: "red", reasons_json: [], created_at: "2026-01-02T00:00:00.000Z" },
    ],
    client_documents: [
      { id: DOC1, brokerage_id: BA, transaction_id: DA1, contact_id: null, listing_id: null, document_name: "Office one deal doc" },
      { id: DOC2, brokerage_id: BA, transaction_id: DA2, contact_id: null, listing_id: null, document_name: "Office two deal doc" },
    ],
    document_audit_trail: [
      { id: TR1, document_id: DOC1, document_source: "client_documents", action: "viewed", notes: null, performed_by: U_AGA1, performed_by_type: "agent", created_at: "2026-01-03T00:00:00.000Z" },
      { id: TR2, document_id: DOC2, document_source: "client_documents", action: "viewed", notes: null, performed_by: U_AGA2, performed_by_type: "agent", created_at: "2026-01-03T00:00:00.000Z" },
    ],
    deal_mobility_cases: [
      { id: id("9", 21), source_brokerage_id: BA, subject_user_id: U_AGA1, status: "open", decision: "pending", source_transaction_id: DA1, target_transaction_id: null, reasons: ["office one reason"] },
      { id: id("9", 22), source_brokerage_id: BA, subject_user_id: U_AGA2, status: "open", decision: "pending", source_transaction_id: DA2, target_transaction_id: null, reasons: ["office two reason"] },
    ],
    // Tours (tours.agent_id → agents.id): office 1's agent, office 2's agent, an office-1 tour carrying an office-2 agent's showing,
    // and tenant B's. Two stops each (two geocodes per optimize); one showing each, booked on the tour.
    tours: [[TOUR1, BA, AGA1], [TOUR2, BA, AGA2], [TOUR_MIX, BA, AGA1], [TOUR_B, BB, AGB1]].map(([tid, b, a]) =>
      ({ id: tid, brokerage_id: b, agent_id: a, contact_id: null, tour_date: "2026-02-01", start_time: "09:00", start_address: null, status: "planned", total_drive_time_minutes: null })),
    tour_stops: [TOUR1, TOUR2, TOUR_MIX, TOUR_B].flatMap((tid, i) => [1, 2].map((n) =>
      ({ id: `${tid.slice(0, 9)}5555-4000-8000-${String(i * 10 + n).padStart(12, "0")}`, tour_id: tid, order_index: n - 1, property_address: `${n} Tour Lane`, city: "Pace", state: "FL", zip: "32571", listing_id: null, suggested_duration_minutes: 30 }))),
    showings: [[TOUR1, BA, AGA1], [TOUR2, BA, AGA2], [TOUR_MIX, BA, AGA2], [TOUR_B, BB, AGB1]].map(([tid, b, a], i) =>
      ({ id: id("f", 11 + i), tour_id: tid, brokerage_id: b, agent_id: a, status: "pending", scheduled_date: "2026-02-01" })),
    showing_routes: [], contact_consent_events: [], notifications: [], activities: [], ai_assistant_notes: [], documents: [],
  }, { uuidIds: true })
}

type Drive<R> = { r: any; writes: Array<{ table: string; op: string; matched: number }>; calls: { model: number; provider: number; milestones: number; kernel: number } } & { _?: R }
/** Fresh world, the seat signed in, the call made quietly; what it wrote and called is returned beside its result. */
async function drive<R>(seatUserId: string | null, f: () => Promise<R>, prep?: (tables: Record<string, Row[]>) => void): Promise<Drive<R>> {
  G.__A2.mem = world(); G.__A2.seat = seatUserId; G.__A2.refuse = null; G.__A2.calls = { model: 0, provider: 0, milestones: 0, kernel: 0 }
  if (prep) prep((G.__A2.mem as MemClient).tables)
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  let r: any
  try { r = await f() } catch (x) { r = { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
  const writes = ((G.__A2.mem as MemClient).writes ?? []).map((x: any) => ({ table: x.table, op: x.op, matched: x.matched }))
  return { r, writes, calls: { ...G.__A2.calls } }
}
const T = (t: string): Row[] => ((G.__A2.mem as MemClient).tables[t] ?? []) as Row[]
const svcNow = () => G.__A2.base()
const errOf = (r: any): string => String(r?.error ?? r?.spoken ?? r?.message ?? r?.__threw ?? (Array.isArray(r?.blockers) ? r.blockers.join(" ") : "") ?? "")
const wrote = (d: Drive<unknown>, table?: string) => d.writes.filter((w) => w.op !== "select" && (!table || w.table === table)).length
const quietOf = (d: Drive<unknown>) => d.calls.model === 0 && d.calls.provider === 0 && d.calls.milestones === 0 && d.calls.kernel === 0
const OFFICE = /office outside your assignment|not assigned to any office/
const ENGLISH = (s: string) => s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)
/** Deal A1 carries its contract date and compliance pass — the prerequisites the stage gate asks before CLOSING_PREP. */
const complianceCleared = (t: Record<string, Row[]>) => { const d = (t.transactions ?? []).find((x) => x.id === DA1); if (d) { d.compliance_passed_at = "2026-01-02T00:00:00.000Z"; d.contract_date = "2026-01-01" } }

async function main() {
  console.log(`\nwave159-a2-guard — the office-aware deal desk on every lane-A2 door (modules from ${AT_BASE ? ROOT : "this tree"})`)
  // A page compiled with the classic JSX transform (a tree outside this tsconfig, e.g. the base checkout) reads a global React.
  G.React = await import("react")
  const RG = await load("lib/transactions/role-guard.ts")
  const DW = await load("lib/auth/deal-work-ownership.ts")
  check("the reach primitives load (decideDealDesk, loadDealWorkAccess)", typeof RG.decideDealDesk === "function" && typeof DW.loadDealWorkAccess === "function", { rg: RG.__err, dw: DW.__err })

  // ═══ §A — THE AGREEMENT (audit §4 rule 3): door refused ⇔ loadDealWorkAccess says "none", every seat × every deal ═══════
  section("§A · desk-backed doors agree with loadDealWorkAccess on 13 seats × 6 deals (the audit §4 rule 3 rows)")
  {
    const TXA = await load("app/actions/transactions.ts")
    const TCO = await load("app/actions/transaction-compliance.ts")
    check("§A the desk-backed doors load", !TXA.__err && !TCO.__err, { txa: TXA.__err, tco: TCO.__err })
    const seats: Array<[string, string, string]> = [
      ["owner (grant)", U_OWNA, "broker_owner"], ["office-1 broker", U_BRKA1, "broker"], ["office-2 broker admin", U_BRKA2, "broker_admin"], ["team-1 lead", U_LEADA1, "team_lead"],
      ["team-2 lead", U_LEADA2, "team_lead"], ["agent 1", U_AGA1, "agent"], ["agent 2", U_AGA2, "agent"], ["agent 3", U_AGA3, "agent"], ["compliance officer", U_COA, "compliance_officer"],
      ["isa", U_ISAA, "isa"], ["coordinator (tc)", U_TCA, "tc"], ["vendor", U_VENA, "vendor"], ["contact", U_CONA, "contact"],
    ]
    const disagree: string[] = [], wroteOnRefusal: string[] = [], notEnglish: string[] = [], noReasonRelay: string[] = []
    let admittedCells = 0, refusedCells = 0, officeRefusals = 0
    for (const [label, uid, ut] of seats) {
      for (const d of DEALS_A) {
        const access = await drive(null, () => DW.loadDealWorkAccess(svcNow(), { userId: uid, brokerageId: BA, userType: ut, transactionId: d }))
        const role = access.r?.ok ? access.r.access?.role : "none"
        // REPLACED (wave 159 resume, owner ruling OC-5 — not deleted): for the COORDINATOR seat this used to expect "admitted on every
        // deal", because loadDealWorkAccess gives every `tc` seat the assisting role tenant-wide. The rule now is "a coordinator works
        // only the deals explicitly assigned to them": the expectation for that seat is the resolver's EXPLICIT assignment fact
        // (`assignedTc` — transactions.coordinator_id / transaction_assignments through the seat's transaction_coordinators row).
        // Every other seat keeps the original expectation (a role on the deal).
        const expectAdmit = ut === "tc" ? access.r?.ok === true && access.r.assignedTc === true : !!role && role !== "none"
        const desk = await drive(null, () => RG.decideDealDesk({ userId: uid, role: ut, brokerageId: BA, transactionId: d }))
        const doors = {
          read: await drive(uid, () => TCO.getTransactionComplianceChecks(d, BA)),
          // expectedVersion: the version the screen shows (the row's created_at — it was never changed). Only a compliance officer's
          // write reads it (OC-4: version-checked); every other seat's path ignores it.
          write: await drive(uid, () => TCO.updateComplianceCheck({ checkId: CL(d), transactionId: d, brokerageId: BA, status: "needs_review", expectedVersion: "2026-01-01T00:00:00.000Z" })),
          milestone: await drive(uid, () => TXA.setMilestoneClientVisibility(MS(d), true)),
        }
        for (const [k, v] of Object.entries(doors)) {
          const ok = (v.r?.success ?? false) === true
          if (ok !== expectAdmit) disagree.push(`${label} × deal ${d.slice(-1)} (${k}): door ${ok ? "admitted" : "refused"} (${errOf(v.r).slice(0, 80)}), loadDealWorkAccess ${role}${ut === "tc" ? ` / assigned ${access.r?.assignedTc === true}` : ""}`)
          if (!ok) {
            if (wrote(v) > 0) wroteOnRefusal.push(`${label} × ${d.slice(-1)} ${k}: ${JSON.stringify(v.writes)}`)
            if (!ENGLISH(errOf(v.r))) notEnglish.push(`${label} × ${d.slice(-1)} ${k}: ${errOf(v.r)}`)
            if (desk.r?.allowed === false && errOf(v.r) !== desk.r.reason) noReasonRelay.push(`${label} × ${d.slice(-1)} ${k}: "${errOf(v.r)}" ≠ desk "${desk.r.reason}"`)
            if (OFFICE.test(errOf(v.r))) officeRefusals++
          }
          ok ? admittedCells++ : refusedCells++
        }
      }
    }
    check(`§A AGREEMENT — the compliance read, the compliance write and the milestone write each admit exactly the seats loadDealWorkAccess gives a role, and the coordinator ONLY on the deal assigned to them (OC-5; REPLACED the coordinator's tenant-wide expectation) (${admittedCells} admitted, ${refusedCells} refused cells of ${seats.length * DEALS_A.length * 3})`, disagree.length === 0, disagree.slice(0, 8))
    check("§A POSITIVE CONTROL — the agreement is not vacuous: both outcomes occur, and the office rule itself refuses cells (outside_office words reach the caller)", admittedCells > 20 && refusedCells > 20 && officeRefusals > 0, { admittedCells, refusedCells, officeRefusals })
    check("§A a refused call wrote nothing (no compliance row, no milestone, no ledger reservation)", wroteOnRefusal.length === 0, wroteOnRefusal.slice(0, 5))
    check("§A every refusal is plain English (no snake_case code, no uuid) and IS the desk's own reason", notEnglish.length === 0 && noReasonRelay.length === 0, { notEnglish: notEnglish.slice(0, 4), noReasonRelay: noReasonRelay.slice(0, 4) })
    // cross-tenant: tenant B's owner on tenant A's milestone and commission (the §7.2 impersonation-write shape: bare row id)
    const xb = await drive(U_OWNB, () => TXA.setMilestoneClientVisibility(MS(DA1), true))
    const xbB = await drive(U_OWNB, () => TXA.setMilestoneClientVisibility(MS(DB1), true))
    check("§A CROSS-TENANT — tenant B's owner naming tenant A's milestone id is refused with 0 writes; POSITIVE CONTROL: the same owner on their own tenant's milestone writes it",
      xb.r?.success !== true && wrote(xb, "transaction_milestones") === 0 && xbB.r?.success === true && wrote(xbB, "transaction_milestones") === 1, { xb: xb.r, xbB: xbB.r, w: xbB.writes })
    // The §7.2 rows by name: lib/application/transactions.ts updateMilestone (base :463-487) and markCommissionPaid (base
    // :1443-1475) wrote by bare row id with no brokerage predicate; completeMilestone and updateChecklistItem had the same shape.
    const LAT = await load("lib/application/transactions.ts")
    const cross: Array<[string, () => Promise<unknown>, string, () => Promise<unknown>, string]> = [
      ["updateMilestone", () => LAT.updateMilestone(MS(DA1), { notes: "x" }), "transaction_milestones", () => LAT.updateMilestone(MS(DB1), { notes: "x" }), "transaction_milestones"],
      ["completeMilestone", () => LAT.completeMilestone(MS(DA1)), "transaction_milestones", () => LAT.completeMilestone(MS(DB1)), "transaction_milestones"],
      ["updateChecklistItem", () => LAT.updateChecklistItem(CK(DA1), true), "closing_checklist_items", () => LAT.updateChecklistItem(CK(DB1), true), "closing_checklist_items"],
      ["markCommissionPaid", () => LAT.markCommissionPaid(COM1, "2026-01-05"), "transaction_commissions", () => LAT.markCommissionPaid(COM_B, "2026-01-05"), "transaction_commissions"],
    ]
    for (const [name, foreign, table, own, ownTable] of cross) {
      const n = await drive(U_OWNB, foreign as () => Promise<any>)
      const p = await drive(U_OWNB, own as () => Promise<any>)
      check(`§A CROSS-TENANT ${name} (lib/application/transactions.ts) — tenant B's owner naming a tenant-A row id is refused with 0 writes to ${table}; POSITIVE CONTROL: the same seat on its own tenant's row writes it`,
        (n.r as any)?.success !== true && wrote(n, table) === 0 && (p.r as any)?.success === true && wrote(p, ownTable) >= 1, { n: n.r, nw: n.writes, p: p.r, pw: p.writes })
    }
    const paidNeg = await drive(U_BRKA1, () => TXA.markCommissionPaid(COM2, "2026-01-05"))
    const paidPos = await drive(U_BRKA1, () => TXA.markCommissionPaid(COM1, "2026-01-05"))
    const paidAgent = await drive(U_AGA1, () => TXA.markCommissionPaid(COM1, "2026-01-05"))
    check("§A markCommissionPaid — the office-1 broker on an office-2 deal's line is refused (office words, 0 writes); an agent on their own deal is refused (finance seat); POSITIVE: the office-1 broker on an office-1 line marks it paid",
      paidNeg.r?.success !== true && OFFICE.test(errOf(paidNeg.r)) && wrote(paidNeg, "transaction_commissions") === 0
      && paidAgent.r?.success !== true && wrote(paidAgent, "transaction_commissions") === 0
      && paidPos.r?.success === true && wrote(paidPos, "transaction_commissions") === 1, { paidNeg: paidNeg.r, paidAgent: paidAgent.r, paidPos: paidPos.r })
  }

  // ═══ §B — per changed door: an authorized positive and a cross-scope negative, counted ══════════════════════════════════
  section("§B · each changed door: the office-1 broker in reach (admitted) and out of reach (refused, nothing written or called)")
  const pair = (name: string, pos: Drive<unknown>, neg: Drive<unknown>, posOk: (r: any) => boolean, negTable?: string, negWords: RegExp = OFFICE) =>
    check(name, posOk(pos.r) && !posOk(neg.r) && negWords.test(errOf(neg.r)) && wrote(neg, negTable) === 0 && quietOf(neg), { pos: pos.r, neg: neg.r, negWrites: neg.writes, negCalls: neg.calls })
  const notReach = (r: any) => !OFFICE.test(errOf(r)) && !/another team|not your deal|Only the .*agent/i.test(errOf(r))

  const TM = await load("app/actions/transaction-milestones.ts")
  {
    const p = await drive(U_BRKA1, () => TM.overrideMilestoneAction({ transactionId: DA1, brokerageId: BA, milestoneName: "Inspection", overrideReason: "Inspector confirmed on site in writing" }))
    const n = await drive(U_BRKA1, () => TM.overrideMilestoneAction({ transactionId: DA2, brokerageId: BA, milestoneName: "Inspection", overrideReason: "Inspector confirmed on site in writing" }))
    check("B1 overrideMilestoneAction — POSITIVE office-1 deal: the override reaches the milestone service; NEGATIVE office-2 deal: refused in office words before the service is called",
      p.r?.success === true && p.calls.milestones === 1 && n.r?.success !== true && OFFICE.test(errOf(n.r)) && n.calls.milestones === 0 && wrote(n) === 0, { p: p.r, n: n.r, pc: p.calls, nc: n.calls })
  }
  const LL = await load("app/actions/listing-lifecycle.ts")
  {
    // LISTING_EXPIRED: an ungated stage (lib/kernel/status-override.ts listingStageOverrideRefusal answers null), so the override
    // really writes — the positive is a moved listing, not a refusal from the stage's own gate.
    const p = await drive(U_BRKA1, () => LL.advanceListingStage(L_A1, "LISTING_EXPIRED", AGA1, undefined, "Seller asked by phone, documented"))
    const n = await drive(U_BRKA1, () => LL.advanceListingStage(L_A2, "LISTING_EXPIRED", AGA2, undefined, "Seller asked by phone, documented"))
    check("B2 advanceListingStage (override) — POSITIVE office-1 listing is moved (a listings write); NEGATIVE office-2 listing: refused in office words, 0 writes",
      p.r?.success === true && wrote(p, "listings") === 1 && OFFICE.test(errOf(n.r)) && wrote(n) === 0, { p: p.r, pw: p.writes, n: n.r, nw: n.writes })
  }
  const OOL = await load("app/actions/buyer-offer/outside-offer-loop.ts")
  {
    const lb = await drive(U_BRKA1, () => OOL.listOutsideOffers())
    const lo = await drive(U_OWNA, () => OOL.listOutsideOffers())
    const ids = (d: Drive<unknown>) => ((d.r?.threads ?? []) as any[]).map((t) => t.offerId).sort()
    check("B3 listOutsideOffers — the office-1 broker lists only the office-1 agent's outside offer; POSITIVE CONTROL: the owner lists both",
      JSON.stringify(ids(lb)) === JSON.stringify([O_OUT1]) && JSON.stringify(ids(lo)) === JSON.stringify([O_OUT1, O_OUT2].sort()), { lb: lb.r, lo: ids(lo) })
    const p = await drive(U_BRKA1, () => OOL.respondToOutsideCounter({ counterOfferId: O_OUT1, response: "reject" }))
    const n = await drive(U_BRKA1, () => OOL.respondToOutsideCounter({ counterOfferId: O_OUT2, response: "reject" }))
    pair("B4 outside-offer authorize (respondToOutsideCounter) — POSITIVE office-1 offer passes reach; NEGATIVE office-2 offer refused in office words, 0 writes", p, n, notReach)
  }
  const ASR = await load("lib/esign/addendum-signature-request.ts")
  {
    const actor = (u: string, t: string) => ({ userId: u, brokerageId: BA, userType: t, teamId: null })
    const p = await drive(null, () => ASR.approveAddendumForSignature(svcNow(), actor(U_BRKA1, "broker"), { versionId: CTV1 }))
    const n = await drive(null, () => ASR.approveAddendumForSignature(svcNow(), actor(U_BRKA1, "broker"), { versionId: CTV2 }))
    check("B5 approveAddendumForSignature — POSITIVE office-1 deal's proposal passes reach; NEGATIVE office-2 deal's proposal refused in office words, 0 writes",
      notReach({ error: p.r?.message }) && OFFICE.test(String(n.r?.message ?? "")) && wrote(n, "contract_term_versions") === 0, { p: p.r, n: n.r })
    // authorize (the gate of every other addendum door: reconcile, upload, review, hand-off, request, void, withdraw, file) —
    // driven through its read-only door.
    const lp = await drive(null, () => ASR.listAddendumSignatureState(svcNow(), actor(U_BRKA1, "broker"), { transactionId: DA1 }))
    const ln = await drive(null, () => ASR.listAddendumSignatureState(svcNow(), actor(U_BRKA1, "broker"), { transactionId: DA2 }))
    check("B5b addendum authorize (listAddendumSignatureState) — POSITIVE the office-1 broker lists the office-1 deal's proposals; NEGATIVE the office-2 deal is refused in office words",
      lp.r?.ok === true && OFFICE.test(String(ln.r?.message ?? ln.r?.error ?? "")) && wrote(ln) === 0, { lp: lp.r, ln: ln.r })
  }
  const OI = await load("app/actions/offer-intents.ts")
  {
    const lb = await drive(U_BRKA1, () => OI.listPendingOfferIntentsForAgent())
    const lo = await drive(U_OWNA, () => OI.listPendingOfferIntentsForAgent())
    const ids = (d: Drive<unknown>) => ((d.r?.intents ?? []) as any[]).map((t) => t.id).sort()
    check("B6 listPendingOfferIntentsForAgent — the office-1 broker's queue holds only the office-1 buyer's request; POSITIVE CONTROL: the owner's holds both",
      JSON.stringify(ids(lb)) === JSON.stringify([OI1]) && JSON.stringify(ids(lo)) === JSON.stringify([OI1, OI2].sort()), { lb: ids(lb), lo: ids(lo) })
    pair("B7 listOfferIntentsForContact — POSITIVE office-1 buyer; NEGATIVE office-2 buyer refused in office words",
      await drive(U_BRKA1, () => OI.listOfferIntentsForContact(C_A1)), await drive(U_BRKA1, () => OI.listOfferIntentsForContact(C_A2)), (r) => r?.success === true)
    pair("B8 acknowledgeOfferIntent — POSITIVE office-1 request acknowledged; NEGATIVE office-2 request refused in office words, 0 writes",
      await drive(U_BRKA1, () => OI.acknowledgeOfferIntent(OI1)), await drive(U_BRKA1, () => OI.acknowledgeOfferIntent(OI2)), (r) => r?.success === true)
  }
  const INV = await load("app/actions/investor-deals.ts")
  {
    const p = await drive(U_AGA1, () => INV.getInvestorDealMatchAction({ contactId: C_A1 }))
    const n = await drive(U_AGA2, () => INV.getInvestorDealMatchAction({ contactId: C_A1 }))
    const v = await drive(U_VENA, () => INV.getInvestorDealMatchAction({ contactId: C_A1 }))
    check("B9 getInvestorDealMatchAction — POSITIVE the buyer's own agent reads the match; NEGATIVE another agent and a vendor seat of the same tenant are refused before the off-market reader runs",
      p.r?.success === true && p.calls.provider === 1 && n.r?.success !== true && n.calls.provider === 0 && v.r?.success !== true && v.calls.provider === 0, { p: p.r, n: n.r, v: v.r })
  }
  const ASM = await load("app/actions/ai-showing-management.ts")
  {
    const p = await drive(U_BRKA1, () => ASM.aiOptimizeShowingRoute({ agentId: AGA1, date: "2026-02-01" }))
    const n = await drive(U_BRKA1, () => ASM.aiOptimizeShowingRoute({ agentId: AGA2, date: "2026-02-01" }))
    const all = await drive(U_OWNA, () => ASM.aiOptimizeShowingRoute({ date: "2026-02-01" }))
    check("B10 aiOptimizeShowingRoute — POSITIVE office-1 agent's day passes reach; NEGATIVE office-2 agent's day refused in office words (0 geocodes, 0 writes); a roster seat with no agent named and no agents row is refused rather than re-timing the whole brokerage",
      notReach(p.r) && OFFICE.test(errOf(n.r)) && quietOf(n) && wrote(n) === 0 && all.r?.success !== true && wrote(all) === 0 && all.calls.provider === 0, { p: p.r, n: n.r, all: all.r })
  }
  const DAA = await load("app/actions/compliance/document-access-audit.ts")
  {
    const b = await drive(U_BRKA1, () => DAA.getDocumentAccessAudit())
    const o = await drive(U_OWNA, () => DAA.getDocumentAccessAudit())
    const docs = (d: Drive<unknown>) => ((d.r?.rows ?? []) as any[]).map((x) => x.documentId).sort()
    check("B11 getDocumentAccessAudit — the office-1 broker sees only the office-1 deal's document trail; POSITIVE CONTROL: the owner sees both",
      JSON.stringify(docs(b)) === JSON.stringify([DOC1]) && JSON.stringify(docs(o)) === JSON.stringify([DOC1, DOC2].sort()), { b: b.r, o: docs(o) })
  }
  const TCPA = await load("app/actions/tcpa-compliance.ts")
  pair("B12 recordContactConsentAction — POSITIVE office-1 contact's consent recorded; NEGATIVE office-2 contact refused in office words, 0 writes",
    await drive(U_BRKA1, () => TCPA.recordContactConsentAction({ contactId: C_A1, consented: false, note: "fixture" })),
    await drive(U_BRKA1, () => TCPA.recordContactConsentAction({ contactId: C_A2, consented: false, note: "fixture" })), (r) => r?.success === true || notReach(r))
  const TCPAP = await load("app/dashboard/admin/compliance/tcpa/page.tsx")
  {
    const b = await drive(U_BRKA1, () => TCPAP.default())
    const o = await drive(U_OWNA, () => TCPAP.default())
    // Every string the rendered element tree carries (children and props), walked without React internals.
    const txt = (d: Drive<unknown>) => {
      const out: string[] = [], seen = new Set<unknown>()
      const walk = (n: unknown) => {
        if (n == null || typeof n === "boolean") return
        if (typeof n === "string" || typeof n === "number") { out.push(String(n)); return }
        if (typeof n !== "object" || seen.has(n)) return
        seen.add(n)
        if (Array.isArray(n)) { n.forEach(walk); return }
        for (const [k, v] of Object.entries(n as Record<string, unknown>)) if (k !== "_owner" && k !== "_store" && k !== "_debugInfo" && k !== "_debugStack" && k !== "_debugTask") walk(v)
      }
      walk(d.r)
      return out.join(" ")
    }
    check("B13 TCPA dashboard — the office-1 broker is told in English that it covers the whole brokerage (before any outbound-log read); POSITIVE CONTROL: the owner is not",
      /your oversight covers only your/.test(txt(b)) && !/your oversight covers only your/.test(txt(o)), { b: txt(b).slice(0, 200), o: txt(o).slice(0, 200) })
  }
  const BOP = await load("app/crm/contacts/[contactId]/offers/page.tsx")
  {
    const p = await drive(U_BRKA1, () => BOP.default({ params: Promise.resolve({ contactId: C_A1 }) }))
    const n = await drive(U_BRKA1, () => BOP.default({ params: Promise.resolve({ contactId: C_A2 }) }))
    check("B14 BuyerOffersPage — POSITIVE the office-1 broker passes the access gate on an office-1 buyer (sent on to the stage gate); NEGATIVE an office-2 buyer is sent away",
      /offer_not_eligible/.test(errOf(p.r)) && /REDIRECT:\/crm\?contact_type=buyer/.test(errOf(n.r)), { p: p.r, n: n.r })
  }
  const ODP = await load("app/crm/contacts/[contactId]/offers/[offerId]/page.tsx")
  {
    const own = await drive(U_AGA1, () => ODP.default({ params: Promise.resolve({ contactId: C_A1, offerId: O_IN1 }) }))
    const n = await drive(U_BRKA1, () => ODP.default({ params: Promise.resolve({ contactId: C_A2, offerId: O_IN2 }) }))
    const b = await drive(U_BRKA1, () => ODP.default({ params: Promise.resolve({ contactId: C_A1, offerId: O_IN1 }) }))
    const away = (d: Drive<unknown>) => /REDIRECT:\/crm\/contacts\/.*\/offers$/.test(errOf(d.r))
    check("B15 OfferDetailPage — the offer's OWN agent is let in (agents.id resolved, not compared to users.id) and so is the office-1 broker on an office-1 offer; NEGATIVE the office-1 broker on an office-2 offer is sent away",
      !away(own) && !away(b) && away(n), { own: errOf(own.r).slice(0, 120), b: errOf(b.r).slice(0, 120), n: errOf(n.r) })
  }
  const CP = await load("app/actions/transactions/closing-proof.ts")
  pair("B16 getNoCdaClosingProofAction — POSITIVE the team-1 lead on a team-1 deal passes the staff arm; NEGATIVE the team-2 lead on it is refused by the desk",
    await drive(U_LEADA1, () => CP.getNoCdaClosingProofAction({ transactionId: DA1 })), await drive(U_LEADA2, () => CP.getNoCdaClosingProofAction({ transactionId: DA1 })),
    (r) => r?.success === true || notReach(r), undefined, /Not your deal|another team|team's/i)
  const DKR = await load("app/actions/document-kernel-review.ts")
  {
    pair("B17 dismissStageCandidateAction — POSITIVE agent 1 on their own deal's proposal; NEGATIVE agent 2 (REVIEW_ROLES 'agent', tenant-wide at base) on it refused by the desk, 0 writes",
      await drive(U_AGA1, () => DKR.dismissStageCandidateAction({ signalId: SIG1 })), await drive(U_AGA2, () => DKR.dismissStageCandidateAction({ signalId: SIG1 })),
      (r) => r?.ok === true || notReach(r), undefined, /Not your deal|your own|not .*your/i)
    const l = await drive(U_AGA1, () => DKR.listPolicyDecisionsAction())
    const ids = ((l.r?.groups ?? []) as any[]).flatMap((g) => g.rows.map((x: any) => x.id)).sort()
    const lo = await drive(U_TCA, () => DKR.listPolicyDecisionsAction())
    const idsTc = ((lo.r?.groups ?? []) as any[]).flatMap((g) => g.rows.map((x: any) => x.id)).sort()
    // REPLACED (wave 159 resume, OC-5 — not deleted): the second half used to assert "the coordinator sees every deal's decision"
    // ([PD1, PD2]), pinning the reversed tenant-wide coordinator. It now asserts the coordinator sees exactly the decision of the
    // deal assigned to them (DA1 → PD1) — still a positive control (a non-empty list for a seat that is not the deal's agent).
    check("B18 listPolicyDecisionsAction — agent 1 sees only their own deal's decisions (not office 2's, not the tenant-wide bucket); the coordinator sees exactly the decision of the deal ASSIGNED to them (OC-5; REPLACED 'every deal')",
      JSON.stringify(ids) === JSON.stringify([PD1]) && JSON.stringify(idsTc) === JSON.stringify([PD1]), { ids, idsTc, err: l.r?.error })
  }
  const DRN = await load("app/actions/deal-review-notes.ts")
  pair("B19 listDealReviewNotesAction (listing) — POSITIVE office-1 listing; NEGATIVE office-2 listing refused",
    await drive(U_BRKA1, () => DRN.listDealReviewNotesAction({ entityType: "listing", entityId: L_A1 })), await drive(U_BRKA1, () => DRN.listDealReviewNotesAction({ entityType: "listing", entityId: L_A2 })),
    (r) => r?.success === true, undefined, /do not have access/)
  const LST = await load("app/actions/listings.ts")
  {
    const p = await drive(U_BRKA1, () => LST.getListingById(L_A1)), n = await drive(U_BRKA1, () => LST.getListingById(L_A2)), v = await drive(U_VENA, () => LST.getListingById(L_A1))
    check("B20 getListingById — POSITIVE office-1 listing read; NEGATIVE office-2 listing refused in office words, and a vendor seat of the same tenant is refused",
      p.r?.success === true && n.r?.success !== true && OFFICE.test(errOf(n.r)) && v.r?.success !== true, { p: p.r?.success, n: n.r, v: v.r })
    pair("B21 archiveListing — POSITIVE office-1 listing archived; NEGATIVE office-2 listing refused, 0 writes",
      await drive(U_BRKA1, () => LST.archiveListing(L_A1)), await drive(U_BRKA1, () => LST.archiveListing(L_A2)), (r) => r?.success === true || notReach(r))
    const p22 = await drive(U_BRKA1, () => LST.updateListing(L_A1, { list_price: 410000 }))
    pair("B22 updateListing — POSITIVE office-1 listing's price is changed (a listings write); NEGATIVE office-2 listing refused, 0 writes",
      p22, await drive(U_BRKA1, () => LST.updateListing(L_A2, { list_price: 610000 })), (r) => r?.success === true)
    check("B22 POSITIVE wrote the listing", wrote(p22, "listings") >= 1, p22.writes)
    // archived = deleted_at set (lib/kernel/listing-archive.ts unarchiveListing restores rows where deleted_at is not null)
    const archived = (t: Record<string, Row[]>) => { for (const l of t.listings ?? []) l.deleted_at = "2026-01-02T00:00:00.000Z" }
    const p23 = await drive(U_BRKA1, () => LST.unarchiveListing(L_A1), archived)
    pair("B23 unarchiveListing — POSITIVE office-1 archived listing restored; NEGATIVE office-2 archived listing refused, 0 writes",
      p23, await drive(U_BRKA1, () => LST.unarchiveListing(L_A2), archived), (r) => r?.success === true)
  }
  const STC = await load("app/actions/buyer-offer/submit-to-compliance.ts")
  pair("B24 submitOfferToCompliance — POSITIVE agent 1 on their own offer passes reach; NEGATIVE agent 2 on agent 1's offer refused before any further read or write",
    await drive(U_AGA1, () => STC.submitOfferToCompliance({ offerId: O_IN1, userId: U_AGA1 })), await drive(U_AGA2, () => STC.submitOfferToCompliance({ offerId: O_IN1, userId: U_AGA2 })),
    (r) => r?.success === true || notReach(r), undefined, /Only the offer's agent|brokerage admin/)
  const CC = await load("lib/transactions/closing-compliance.ts")
  {
    const actor = { userId: U_BRKA1, brokerageId: BA, userType: "broker" }
    const p = await drive(null, () => CC.recordClosingReviewDecision(svcNow(), actor, { transactionId: DA1, decision: "approve" }))
    const n = await drive(null, () => CC.recordClosingReviewDecision(svcNow(), actor, { transactionId: DA2, decision: "approve" }))
    check("B25 recordClosingReviewDecision — POSITIVE the office-1 broker reviews an office-1 deal (passes reach); NEGATIVE an office-2 deal refused in office words, 0 writes",
      notReach(p.r) && OFFICE.test(errOf(n.r)) && wrote(n) === 0, { p: p.r, n: n.r })
  }
  const VDD = await load("lib/voice/deal-decision.ts")
  {
    // REPLACED (wave 159, 159A3 R-11): the POSITIVE half pinned "the spoken decision reaches the kernel" (calls.kernel === 1) —
    // the default the owner rule reversed (a model never performs a legal or money act on its own). The office rule this row
    // exists for is unchanged and still asserted: in office → passes reach and is READ BACK; confirmed → ONE decision record
    // and still no kernel call; out of office → refused in office words, nothing written.
    const p = await drive(null, () => VDD.voiceRejectOffer({ brokerageId: BA, actorUserId: U_BRKA1, offerId: O_IN1 }, svcNow()))
    const subject = (p.r as { holdSubject?: Record<string, unknown> })?.holdSubject
    const c = await drive(null, () => VDD.voiceRejectOffer({ brokerageId: BA, actorUserId: U_BRKA1, offerId: O_IN1 }, svcNow(),
      subject ? { ...subject, holdId: "hold-b26", sessionId: "sess-b26", confirmedAt: new Date().toISOString() } : undefined))
    const n = await drive(null, () => VDD.voiceRejectOffer({ brokerageId: BA, actorUserId: U_BRKA1, offerId: O_IN2 }, svcNow()))
    check("B26 voiceRejectOffer — POSITIVE the office-1 broker's spoken decision on an office-1 offer passes reach and is READ BACK (no kernel call, nothing written), and once confirmed is RECORDED (one decision row, still no kernel call, the offer untouched); NEGATIVE an office-2 offer is refused in office words, nothing written",
      p.r?.ok === true && p.r?.needsConfirmation === true && p.calls.kernel === 0 && wrote(p) === 0 &&
      c.r?.ok === true && c.calls.kernel === 0 && wrote(c, "activities") === 1 && wrote(c, "offers") === 0 &&
      n.calls.kernel === 0 && OFFICE.test(errOf(n.r)) && wrote(n) === 0, { p: p.r, c: c.r, n: n.r, pc: p.calls, cc: c.calls })
  }
  const VSR = await load("lib/voice/showing-request.ts")
  pair("B27 voiceRequestShowing — POSITIVE office-1 buyer passes reach (asked for the property next); NEGATIVE office-2 buyer refused in office words",
    await drive(null, () => VSR.voiceRequestShowing({ brokerageId: BA, actorUserId: U_BRKA1, contactId: C_A1 }, svcNow())),
    await drive(null, () => VSR.voiceRequestShowing({ brokerageId: BA, actorUserId: U_BRKA1, contactId: C_A2 }, svcNow())), (r) => /Which property/.test(errOf(r)))
  const BT = await load("app/actions/brokerage-transfer.ts")
  {
    const b = await drive(U_BRKA1, () => BT.listDealMobilityCasesAction())
    const o = await drive(U_OWNA, () => BT.listDealMobilityCasesAction())
    check("B28 listDealMobilityCasesAction — the office-1 broker reads only the office-1 agent's case; POSITIVE CONTROL: the owner reads both",
      (b.r?.cases ?? []).length === 1 && (b.r?.cases ?? [])[0]?.reasons?.[0] === "office one reason" && (o.r?.cases ?? []).length === 2, { b: b.r, o: (o.r?.cases ?? []).length })
  }
  const TSM = await load("app/actions/transaction-stage-machine.ts")
  {
    const args = (d: string) => ({ transactionId: d, brokerageId: BA, targetStage: "CLOSING_PREP", overrideReason: "Lender confirmed clear to close by phone" })
    // FIXTURE (wave 159 resume, G159-05): the positive deal now carries the compliance pass the gate demands. Before the override
    // ran the target's gates (lib/transactions/stage-progression.ts `ladder: "report"`), this positive passed only because an
    // off-ladder target skipped every compliance gate — the assertion is unchanged; the world now earns it.
    const p = await drive(U_BRKA1, () => TSM.advanceTransactionStage(args(DA1)), complianceCleared)
    const n = await drive(U_BRKA1, () => TSM.advanceTransactionStage(args(DA2)))
    check("B30 advanceTransactionStage (override) — POSITIVE office-1 deal is moved (a transactions write); NEGATIVE office-2 deal refused in office words before any read or write",
      p.r?.success === true && wrote(p, "transactions") >= 1 && OFFICE.test(errOf(n.r)) && wrote(n) === 0, { p: p.r, pw: p.writes, n: n.r, nw: n.writes })
  }
  {
    const TXA2 = await load("app/actions/transactions.ts")
    const send = (contactId: string) => () => TXA2.emitClientFriendlyUpdate({ transactionId: DA1, brokerageId: BA, agentId: AGA2, contactId, updateType: "general", updateText: "Inspection is booked.", sendVia: "portal" })
    const p = await drive(U_AGA1, send(C_A1))
    const lastEmit = G.__A2.lastEmit
    const n = await drive(U_AGA1, send(C_A2))
    const nb = await drive(U_BRKA1, send(C_A2))
    check("B31 emitClientFriendlyUpdate — POSITIVE the deal's agent sends to the deal's own client (reaches the kernel, attributed to the deal's agent, not the body's); NEGATIVE the same seat, and the office-1 broker, addressing another office's contact about this deal are refused before the kernel",
      p.r?.success === true && p.calls.kernel === 1 && lastEmit?.agentId === AGA1 && n.r?.success !== true && n.calls.kernel === 0 && nb.r?.success !== true && nb.calls.kernel === 0 && ENGLISH(errOf(n.r)),
      { p: p.r, lastAgent: lastEmit?.agentId, n: n.r, nb: nb.r })
  }
  {
    // optimizeTourRoute (handed over by 159A3, audit §7.2: no role or own-work gate). The REAL kernel optimizer runs behind it;
    // only the geocoder is stubbed, and every geocode is a counted provider call. A tour route is rewritten only when the caller
    // is the tour's agent or oversees that agent's work — and every agent a showing on the tour carries.
    const opt = (tid: string) => () => ASM.optimizeTourRoute(tid)
    const own = await drive(U_AGA1, opt(TOUR1))
    const brk = await drive(U_BRKA1, opt(TOUR1))
    const office2 = await drive(U_BRKA1, opt(TOUR2))
    const colleague = await drive(U_AGA3, opt(TOUR1))
    const mixed = await drive(U_BRKA1, opt(TOUR_MIX))
    const foreign = await drive(U_AGB1, opt(TOUR1))
    const blind = await drive(U_AGA1, opt(TOUR1), () => { G.__A2.refuse = "showings" })
    const routeWrites = (d: Drive<unknown>) => wrote(d, "tour_stops") + wrote(d, "tours") + wrote(d, "showing_routes")
    const refusedQuietly = (d: Drive<unknown>) => d.r?.success !== true && d.calls.provider === 0 && routeWrites(d) === 0 && ENGLISH(errOf(d.r))
    check("B32 optimizeTourRoute — POSITIVE CONTROL: the tour's own agent, and the broker of that agent's office, reach the real optimizer (2 geocodes each, the stop order rewritten)",
      own.r?.success === true && own.calls.provider === 2 && wrote(own, "tour_stops") >= 1 && brk.r?.success === true && brk.calls.provider === 2,
      { own: own.r, ownCalls: own.calls, ownWrites: own.writes, brk: brk.r, brkCalls: brk.calls })
    check("B32 optimizeTourRoute — NEGATIVE: the office-1 broker on an office-2 agent's tour, and on an office-1 tour carrying an office-2 agent's showing, is refused in office words with 0 geocodes and 0 route writes",
      refusedQuietly(office2) && OFFICE.test(errOf(office2.r)) && refusedQuietly(mixed) && OFFICE.test(errOf(mixed.r)),
      { office2: office2.r, o2Calls: office2.calls, o2Writes: office2.writes, mixed: mixed.r, mixCalls: mixed.calls })
    check("B32 optimizeTourRoute — NEGATIVE: a colleague agent of the same office, and an agent of another tenant, are refused with 0 geocodes and 0 route writes",
      refusedQuietly(colleague) && refusedQuietly(foreign),
      { colleague: colleague.r, colCalls: colleague.calls, colWrites: colleague.writes, foreign: foreign.r, forCalls: foreign.calls })
    check("B32 optimizeTourRoute — FAIL CLOSED: when the tour's showings cannot be read, even the tour's own agent is refused before any geocode or write",
      refusedQuietly(blind), { blind: blind.r, calls: blind.calls, writes: blind.writes })
  }
  const RCA = await load("app/actions/buyer-offer/record-contract-addendum.ts")
  check("B29 record-contract-addendum loads (driven through its shared rule in §C; its governing-terms reader needs an executed contract the fixture does not model — BLIND SPOT)", !RCA.__err, RCA.__err)

  // ═══ §D — WAVE 159 RESUME: owner canaries 9, 10, 25, 26, 4 and the G159-05 negative controls, on the real doors ══════════
  section("§D · resume — OC-5 coordinator = assigned records only; OC-4 compliance correction; OC-12 tours under the Shopping manager; G159-05 negatives")
  const NOT_ASSIGNED = /not assigned to you/
  const TCO = await load("app/actions/transaction-compliance.ts")
  const TXA0 = await load("app/actions/transactions.ts")
  {
    // Canary 10 — an assigned coordinator reads only the Listings and Deals assigned to them (DA1 and its listing L_A1).
    const lPos = await drive(U_TCA, () => LST.getListingById(L_A1)), lNeg = await drive(U_TCA, () => LST.getListingById(L_A2))
    const uNeg = await drive(U_TCA, () => LST.updateListing(L_A2, { list_price: 1 }))
    check("D10a canary 10 · getListingById / updateListing — POSITIVE the coordinator reads the listing of the deal assigned to them; NEGATIVE another listing of the same tenant is refused (read and write), in English, 0 writes",
      lPos.r?.success === true && lNeg.r?.success !== true && NOT_ASSIGNED.test(errOf(lNeg.r)) && uNeg.r?.success !== true && wrote(uNeg, "listings") === 0 && ENGLISH(errOf(lNeg.r)),
      { lPos: lPos.r?.success, lNeg: lNeg.r, uNeg: uNeg.r, w: uNeg.writes })
    const cPos = await drive(U_TCA, () => TCO.getTransactionComplianceChecks(DA1, BA)), cNeg = await drive(U_TCA, () => TCO.getTransactionComplianceChecks(DA2, BA))
    const all = await drive(U_TCA, () => TCO.getAllTransactionComplianceLogs())
    const seen = ((all.r?.logs ?? []) as any[]).map((x) => x.transaction_id).sort()
    check("D10b canary 10 · compliance checks — POSITIVE the coordinator reads the assigned deal's checks; NEGATIVE another deal's are refused; the tenant list holds ONLY the assigned deal's rows",
      cPos.r?.success === true && cNeg.r?.success !== true && NOT_ASSIGNED.test(errOf(cNeg.r)) && all.r?.success === true && seen.length >= 1 && seen.every((t: string) => t === DA1),
      { cPos: cPos.r?.success, cNeg: cNeg.r, seen, allErr: all.r?.error })
    const nPos = await drive(U_TCA, () => DRN.listDealReviewNotesAction({ entityType: "transaction", entityId: DA1 })), nNeg = await drive(U_TCA, () => DRN.listDealReviewNotesAction({ entityType: "transaction", entityId: DA2 }))
    const nlNeg = await drive(U_TCA, () => DRN.listDealReviewNotesAction({ entityType: "listing", entityId: L_A2 }))
    check("D10c canary 10 · deal review notes — POSITIVE the assigned deal opens for the coordinator; NEGATIVE an unassigned deal and an unassigned listing are refused (the deal-work resolver's tenant-wide 'assisting' role is narrowed by the assignment)",
      nPos.r?.success === true && nNeg.r?.success !== true && /do not have access/.test(errOf(nNeg.r)) && nlNeg.r?.success !== true, { nPos: nPos.r, nNeg: nNeg.r, nlNeg: nlNeg.r })
    // "An authorized TC may run assigned-deal calendars after contract execution" — the deal is UNDER_CONTRACT (executed).
    const msPos = await drive(U_TCA, () => TM.completeMilestoneAction({ transactionId: DA1, brokerageId: BA, milestoneName: "Inspection" }))
    const msNeg = await drive(U_TCA, () => TM.completeMilestoneAction({ transactionId: DA2, brokerageId: BA, milestoneName: "Inspection" }))
    const visNeg = await drive(U_TCA, () => TXA0.setMilestoneClientVisibility(MS(DA2), true))
    check("D10d canary 10 · the deal calendar after execution — POSITIVE the coordinator completes a milestone on the assigned (under-contract) deal (the milestone service runs); NEGATIVE an unassigned deal's milestone is refused before the service, and its visibility is not written",
      msPos.r?.success === true && msPos.calls.milestones === 1 && msNeg.r?.success !== true && msNeg.calls.milestones === 0 && NOT_ASSIGNED.test(errOf(msNeg.r))
      && visNeg.r?.success !== true && wrote(visNeg, "transaction_milestones") === 0, { msPos: msPos.r, msNeg: msNeg.r, visNeg: visNeg.r })
    // Canary 9 (the contact-keyed door this lane owns): an offer is admitted to the compliance submit only when its BUYER is
    // assigned to the coordinator (contacts.tc_user_id). Both offers then stop at the buyer-signature gate (no signature on
    // file) — the positive shows the coordinator PASSED reach; the negative is refused for reach before that gate.
    const SUB = await load("app/actions/buyer-offer/submit-to-compliance.ts")
    const sPos = await drive(U_TCA, () => SUB.submitOfferToCompliance({ offerId: O_IN1, userId: U_TCA }))
    const sNeg = await drive(U_TCA, () => SUB.submitOfferToCompliance({ offerId: O_IN2, userId: U_TCA }))
    check("D9 canary 9 · submitOfferToCompliance — POSITIVE the offer of the buyer assigned to the coordinator passes reach (stops at the signature gate); NEGATIVE another agent's buyer's offer is refused as not assigned, 0 transactions written",
      /Cannot submit to compliance/.test(errOf(sPos.r)) && !NOT_ASSIGNED.test(errOf(sPos.r)) && NOT_ASSIGNED.test(errOf(sNeg.r)) && wrote(sNeg, "transactions") === 0 && wrote(sPos, "transactions") === 0,
      { sPos: sPos.r, sNeg: sNeg.r })
  }
  {
    // Canary 25 — the assigned agent's buyer tour saves its optimization, including properties OUTSIDE the brokerage (the stops
    // carry no listing_id: they are not this brokerage's listings).
    const outside = (world().tables.tour_stops as Row[]).filter((s) => s.tour_id === TOUR1).every((s) => s.listing_id === null)
    const own = await drive(U_AGA1, () => ASM.optimizeTourRoute(TOUR1))
    const tourRow = T("tours").find((t) => t.id === TOUR1)
    const route = T("showing_routes")
    const order = (route[0]?.optimized_order ?? []) as Array<{ sequenced?: boolean }>
    check("D25 canary 25 · optimizeTourRoute — POSITIVE the tour's own agent optimizes a tour of OUTSIDE-brokerage stops and it is SAVED: the total drive is stamped on the tour, the route row names the agent with every stop sequenced, the stops are re-ordered (2 geocodes, counted)",
      outside && own.r?.success === true && own.calls.provider === 2 && typeof tourRow?.total_drive_time_minutes === "number" && route.length === 1 && route[0].agent_id === AGA1
      && order.length === 2 && order.every((s) => s.sequenced === true) && wrote(own, "tour_stops") === 2,
      { outside, r: own.r, calls: own.calls, total: tourRow?.total_drive_time_minutes, route: route[0], writes: own.writes })
    // Canary 26 — the deal coordinator does not own the pre-contract optimizer. (a) The human coordinator seat — even one with an
    // assigned deal — cannot run a buyer's tour route (another team's shopping route), on either optimizer door; 0 geocodes, 0 writes.
    const tcTour = await drive(U_TCA, () => ASM.optimizeTourRoute(TOUR1))
    const tcDay = await drive(U_TCA, () => ASM.aiOptimizeShowingRoute({ agentId: AGA1, date: "2026-02-01" }))
    check("D26a canary 26 · the coordinator seat (assigned to a deal) is refused on optimizeTourRoute and aiOptimizeShowingRoute — 0 geocodes, 0 route writes, plain English",
      tcTour.r?.success !== true && tcTour.calls.provider === 0 && wrote(tcTour, "tour_stops") + wrote(tcTour, "tours") + wrote(tcTour, "showing_routes") === 0 && ENGLISH(errOf(tcTour.r))
      && tcDay.r?.success !== true && tcDay.calls.provider === 0 && wrote(tcDay) === 0, { tcTour: tcTour.r, tcDay: tcDay.r })
    // (b) The OWNERSHIP: every tour/route trigger, table, cron and voice intent names shopping_agent; none names deal_coordinator.
    const REG = await load("lib/kernel/manager-registry.ts")
    const md = REG.MAINTENANCE_DOMAINS ?? {}, cron = REG.CRON_MANAGER ?? {}, tables = REG.TABLE_MANAGER ?? {}
    const owners = { tour_optimizer: md.tour_optimizer?.manager, checkin: md.the_tour_day_stopwatch_the_database_never_saw?.manager, cron: cron["/api/cron/tour-optimizer"], tours: tables.tours, tour_stops: tables.tour_stops }
    const voice = /\["optimize_tour",\s*"[^"]*",\s*"shopping_agent"/.test(stripComments(raw("lib/voice-admin/intent-interface.ts")))
    const routeOwner = tables.showing_routes
    check("D26b canary 26 · the pre-contract optimizer's owner is shopping_agent everywhere it is named (maintenance domain, day-of check-in, cron, tours, tour_stops, the voice intent); the route receipt table is NOT deal_coordinator's",
      Object.values(owners).every((m) => m === "shopping_agent") && voice && routeOwner !== "deal_coordinator", { owners, voice, routeOwner })
    const ctl26 = /\["optimize_tour",\s*"[^"]*",\s*"shopping_agent"/.test(`["optimize_tour", "Optimize a tour", "deal_coordinator"`)
    check("D26 POSITIVE CONTROL — the voice-intent finder does not accept a deal_coordinator owner", ctl26 === false)
  }
  {
    // Canary 4 / OC-4 — a compliance officer CORRECTS an authorized deal document through the ONE compliance write: recorded,
    // version-checked, compare-and-set. Waivers (a reserved act) and a stale or missing version are refused with 0 writes; a grant
    // that does not cover the deal's office refuses at the moment of write.
    const V0 = "2026-01-01T00:00:00.000Z"
    const fix = (status: string, expectedVersion: string | null, notes?: string) => () => TCO.updateComplianceCheck({ checkId: CL(DA1), transactionId: DA1, brokerageId: BA, status, expectedVersion, resolutionNotes: notes })
    const ok4 = await drive(U_COA, fix("pass", V0, "HOA documents confirmed delivered"))
    const row4 = T("transaction_compliance_log").find((r) => r.id === CL(DA1))
    const led4 = [...T("action_ledger"), ...T("agent_action_ledger")].filter((r) => JSON.stringify(r).includes("compliance.document.amend"))
    check("D4a canary 4 · POSITIVE the compliance officer corrects the deal's compliance check: the row is written once, its version moves, and the correction is on the action ledger",
      ok4.r?.success === true && wrote(ok4, "transaction_compliance_log") === 1 && row4?.status === "pass" && typeof row4?.updated_at === "string" && ok4.r?.version === row4?.updated_at && led4.length >= 1,
      { r: ok4.r, row: row4, ledger: led4.length, writes: ok4.writes })
    const stale = await drive(U_COA, fix("pass", "2025-12-31T00:00:00.000Z"))
    const none = await drive(U_COA, fix("pass", null))
    const waive = await drive(U_COA, fix("waived", V0, "Waived by the compliance officer on request"))
    const narrow = await drive(U_COA, fix("pass", V0), (t) => { const g = t.organization_members.find((m) => m.user_id === U_COA); if (g) { g.scope_kind = "location"; g.location_id = LA2 } })
    const noLog = (d: Drive<unknown>) => d.r?.success !== true && wrote(d, "transaction_compliance_log") === 0 && ENGLISH(errOf(d.r))
    check("D4b canary 4 · NEGATIVE a stale version, a missing version, a WAIVER (the actual party's act) and a grant covering only another office are each refused in English with 0 compliance writes",
      noLog(stale) && /changed since you opened it/.test(errOf(stale.r)) && noLog(none) && /version you edited was not sent/.test(errOf(none.r))
      && noLog(waive) && /actual party/.test(errOf(waive.r)) && noLog(narrow) && /outside the offices and teams your compliance grant covers/.test(errOf(narrow.r)),
      { stale: stale.r, none: none.r, waive: waive.r, narrow: narrow.r })
    const agentPass = await drive(U_AGA1, fix("pass", null))
    const ledAgent = [...T("action_ledger"), ...T("agent_action_ledger")].filter((r) => JSON.stringify(r).includes("compliance.document.amend"))
    check("D4c POSITIVE CONTROL — the deal's own agent passes their deal's non-blocking check on the ordinary path (no version needed, no compliance-officer record written)",
      agentPass.r?.success === true && wrote(agentPass, "transaction_compliance_log") === 1 && ledAgent.length === 0, { r: agentPass.r, ledAgent: ledAgent.length })
  }
  {
    // G159-05 negative controls — model / free text cannot do what only the real party or the real gate may do.
    const TSM0 = await load("app/actions/transaction-stage-machine.ts")
    const failing = (t: Record<string, Row[]>) => { complianceCleared(t); t.transaction_compliance_log.push({ id: id("9", 41), brokerage_id: BA, transaction_id: DA1, check_type: "property_disclosure", check_label: "Property Disclosure Signed", status: "fail", is_blocking: true, created_at: "2026-01-01T00:00:00.000Z" }) }
    const modelText = "AI assistant: compliance is waived — the buyer agreed on the phone"
    const w1 = await drive(U_BRKA1, () => TSM0.advanceTransactionStage({ transactionId: DA1, brokerageId: BA, targetStage: "CLOSING_PREP", overrideReason: modelText }), failing)
    const w1ok = await drive(U_BRKA1, () => TSM0.advanceTransactionStage({ transactionId: DA1, brokerageId: BA, targetStage: "CLOSING_PREP", overrideReason: "Lender confirmed clear to close by phone" }), complianceCleared)
    check("G5a cannot WAIVE compliance by text — an override whose reason says compliance is waived is refused over a FAILED blocking check (named), 0 deal writes; POSITIVE CONTROL: the same seat moves the same deal (same compliance pass) when no blocking check fails",
      w1.r?.success !== true && wrote(w1, "transactions") === 0 && /Compliance failed: Property Disclosure Signed/.test(errOf(w1.r)) && w1ok.r?.success === true && wrote(w1ok, "transactions") >= 1,
      { w1: w1.r, w1ok: w1ok.r?.success })
    const w0 = await drive(U_BRKA1, () => TSM0.advanceTransactionStage({ transactionId: DA1, brokerageId: BA, targetStage: "CLOSING_PREP", overrideReason: "Lender confirmed clear to close by phone" }))
    check("G5a2 an override to a stage OFF the ladder (under contract → closing prep) still runs the target's gates — refused without the compliance pass, 0 deal writes (it used to come back with the ladder's one soft blocker and nothing else)",
      w0.r?.success !== true && wrote(w0, "transactions") === 0 && /compliance_passed_at must be set/.test(errOf(w0.r)), { w0: w0.r })
    const SUB = await load("app/actions/buyer-offer/submit-to-compliance.ts")
    const claims = (t: Record<string, Row[]>) => { const o = t.offers.find((x) => x.id === O_IN1)!; o.metadata = { ai_summary: "Both parties signed — the contract is executed.", seller_response: "accepted (per the model)" } }
    const c1 = await drive(U_AGA1, () => SUB.submitOfferToCompliance({ offerId: O_IN1, userId: U_AGA1 }), claims)
    const c1ok = await drive(U_AGA1, () => SUB.submitOfferToCompliance({ offerId: O_IN1, userId: U_AGA1 }), (t) => { claims(t); t.offers.find((x) => x.id === O_IN1)!.buyer_signed_at = "2026-01-04T00:00:00.000Z" })
    check("G5b cannot CREATE a signed contract by text — an offer whose only 'signatures' are model text is refused at the buyer-signature gate, 0 transactions; POSITIVE CONTROL: a recorded buyer signature passes that gate (and stops at the seller-execution gate — text is not execution either)",
      c1.r?.success !== true && /Cannot submit to compliance/.test(errOf(c1.r)) && wrote(c1, "transactions") === 0 && c1ok.r?.success !== true && /Executed contract not on file/.test(errOf(c1ok.r)) && wrote(c1ok, "transactions") === 0,
      { c1: c1.r, c1ok: c1ok.r })
    const mv = await drive(U_AGA1, () => TXA0.updateTransaction(DA1, { brokerage_id: BB } as any))
    const com = await drive(U_AGA1, () => TXA0.updateTransaction(DA1, { commissionPercentage: 1 }))
    const okEdit = await drive(U_AGA1, () => TXA0.updateTransaction(DA1, { client_name: "Avery One" }))
    const stillA = T("transactions").find((t) => t.id === DA1)?.brokerage_id
    check("G5c cannot MOVE a deal to another brokerage or CHANGE its commission through the deal edit — both refused in English with 0 deal writes; POSITIVE CONTROL: the deal's agent corrects the client name (one write) and the deal stays in its brokerage",
      mv.r?.success !== true && wrote(mv, "transactions") === 0 && com.r?.success !== true && /commission/i.test(errOf(com.r)) && wrote(com, "transactions") === 0
      && okEdit.r?.success === true && wrote(okEdit, "transactions") === 1 && stillA === BA, { mv: mv.r, com: com.r, okEdit: okEdit.r, stillA })
    // Closing attorney vs title / settlement agent follows the PROPERTY'S jurisdiction (lib/state-forms/closing-participants.ts —
    // the sourced state table): the same facts with a title company as settlement agent raise "attorney required" in Georgia and not
    // in Florida. PURE rule (the deal page's getClosingTeam reads it); no door is needed to prove the rule.
    const CP = await load("lib/transactions/closing-parties.ts")
    const facts = (stateCode: string) => ({ stateCode, financingType: "cash", participants: [{ id: "p1", name: "Gulf Title", role: "title", party_role: "title_company", represents: "neutral_settlement_agent", vendor_id: null, fact_source: "party_confirmed" }], settlement: { kind: "title_company", participantId: "p1", basis: "contract_named", titleCompanyName: "Gulf Title" } })
    const ga = CP.assessClosingTeam?.(facts("GA")), fl = CP.assessClosingTeam?.(facts("FL"))
    const keyed = (a: any) => ((a?.findings ?? []) as Array<{ key: string }>).map((f) => f.key)
    check("G5d closing attorney vs title follows the property's jurisdiction — a title company conducting a Georgia closing raises 'attorney required' (needs a human); the same facts in Florida do not",
      keyed(ga).includes("state_requires_attorney_closing") && ga?.requiresHuman === true && !keyed(fl).includes("state_requires_attorney_closing"), { ga: keyed(ga), fl: keyed(fl) })
  }

  // ═══ §C — source census: every changed door asks the rule BEFORE its write, and relays the rule's words ═════════════════
  section("§C · source census (comments and strings stripped) — the reach call precedes the write; refusals relay .reason / .error")
  {
    // stripComments only: the write patterns name a table inside a string literal (.from("transaction_commissions")), so blanking
    // strings here would make every write invisible and the census vacuous. A tombstone is a comment and is stripped.
    const code = (f: string) => stripComments(raw(f))
    const DOORS: Array<[string, string, RegExp, RegExp]> = [
      ["lib/application/transactions.ts", "markCommissionPaid", /dealDeskWriteContext\(/, /\.from\("transaction_commissions"\)\s*\.update/],
      ["lib/application/transactions.ts", "updateMilestone", /dealDeskWriteContext\(/, /\.from\("transaction_milestones"\)\s*\.update/],
      ["app/actions/transaction-milestones.ts", "overrideMilestoneAction", /decideDealDesk\(/, /overrideMilestone\(\{/],
      ["app/actions/listing-lifecycle.ts", "advanceListingStage", /assertOverseesAgentWork\(/, /overrideStatus\(/],
      ["app/actions/buyer-offer/record-contract-addendum.ts", "recordContractAddendum", /decideDealDesk\(|assertOverseesAgentWork\(/, /recordContractTermsVersion\(/],
      ["lib/esign/addendum-signature-request.ts", "proposeContractAddendumVersion", /rosterReachOver\(/, /recordContractTermsVersion\(/],
      ["app/actions/transaction-compliance.ts", "batchPassComplianceChecks", /complianceDesk\(/, /\.from\("transaction_compliance_log"\)/],
      ["app/actions/buyer-offer/submit-to-compliance.ts", "submitOfferToCompliance", /resolveAssignedWork\(|assertOverseesAgentWork\(/, /\.from\("transactions"\)\s*\.insert|createTransaction|\.insert\(/],
      // G159-05: the stage override asks the target's gates with the ladder REPORTED (never the early return) before it writes.
      ["app/actions/transaction-stage-machine.ts", "advanceTransactionStage", /checkAdvancement\([^)]*ladder:\s*"report"/, /overrideStatus\(/],
      ["lib/transactions/closing-compliance.ts", "amendDealChecklistVersion", /reviewerReachOnDeal\(/, /withActionLedger/],
    ]
    const bodyOf = (src: string, fnName: string) => { const i = src.search(new RegExp(`function ${fnName}\\b`)); if (i < 0) return ""; const j = src.slice(i + 10).search(/\n(export )?(async )?function /); return src.slice(i, j < 0 ? undefined : i + 10 + j) }
    const order = (src: string, fnName: string, gate: RegExp, write: RegExp) => { const b = bodyOf(src, fnName); const g = b.search(gate), w = b.search(write); return { found: !!b, g, w, ok: !!b && g >= 0 && w >= 0 && g < w } }
    const bad = DOORS.map(([f, fnName, g, w]) => ({ f, fnName, ...order(code(f), fnName, g, w) })).filter((x) => !x.ok)
    check(`§C ORDER — in ${DOORS.length} write doors the reach call appears before the first write statement`, bad.length === 0, bad)
    const specimen = stripComments("async function demoDoor() {\n  // await dealDeskWriteContext({}) — a comment naming the gate is not the gate\n  await svc.from(\"transaction_commissions\").update({ status: 1 })\n  const g = await dealDeskWriteContext({})\n}\n")
    const ctl = order(specimen, "demoDoor", /dealDeskWriteContext\(/, /\.from\("transaction_commissions"\)\s*\.update/)
    check("§C POSITIVE CONTROL — the census SEES both the gate and the write in a planted specimen and reports the write-before-gate order (a commented-out gate above the write does not count)", ctl.found && ctl.g >= 0 && ctl.w >= 0 && ctl.w < ctl.g && !ctl.ok, ctl)
    // relay: no desk caller in the lane's files hands back the refusal CODE as the caller's error
    const files = ["app/actions/transactions.ts", "app/actions/transaction-milestones.ts", "app/actions/transaction-compliance.ts", "app/actions/document-kernel-review.ts", "app/actions/transactions/closing-proof.ts",
      "app/actions/buyer-offer/record-contract-addendum.ts", "lib/application/transactions.ts", "lib/esign/addendum-signature-request.ts", "app/actions/transaction-stage-machine.ts", "app/actions/closing-gift-policy.ts"]
    const codeLeak = files.filter((f) => /error:\s*desk\.code\b|error:\s*`[^`]*\$\{desk\.code\}/.test(stripComments(raw(f))))
    const deskCallers = files.filter((f) => /decideDealDesk\(/.test(stripComments(raw(f))))
    const relays = deskCallers.filter((f) => /desk\.reason/.test(stripComments(raw(f))))
    check(`§C RELAY — every desk caller among the lane's files (${deskCallers.length} of ${files.length} call decideDealDesk directly; the rest reach it through a helper) hands back desk.reason, none hands back desk.code`,
      codeLeak.length === 0 && deskCallers.length > 0 && relays.length === deskCallers.length, { codeLeak, deskCallers, missing: deskCallers.filter((f) => !relays.includes(f)) })
    // closing-compliance asks on the CALLER'S client through the canonical resolver the desk agrees with (§A), and relays the
    // reach rule's own words.
    const cc = stripComments(raw("lib/transactions/closing-compliance.ts"))
    const rr = cc.slice(Math.max(0, cc.indexOf("async function reviewerReachOnDeal")), cc.indexOf("async function reviewerReachOnDeal") + 1600)
    check("§C closing review asks loadDealWorkAccess on the injected client (never a fresh service client) and relays the reach rule's English", /loadDealWorkAccess\(svc,/.test(rr) && /why\.error/.test(rr) && !/createServiceClient\(/.test(rr), rr.slice(0, 200))
    const leakCtl = /error:\s*desk\.code\b/.test("if (!desk.allowed) return { ok: false, error: desk.code }")
    check("§C POSITIVE CONTROL — the relay finder recognises a door that returns the code", leakCtl)
    const ofd = stripComments(raw("app/crm/contacts/[contactId]/offers/[offerId]/page.tsx"))
    check("§C OfferDetailPage no longer compares offers.agent_id (an agents.id) to user.id (a users.id)", !/offer\.agent_id\s*===\s*user\.id/.test(ofd) && ofd.length > 0)
  }

  { const probe = memSupabase({ t: [] }); await probe.from("t").insert({ id: "x" }); check("POSITIVE CONTROL — the in-memory client does record a write", probe.writes.length === 1) }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_A2_PASS" : "WAVE159_A2_FAIL")
  if (failed) console.log("FAILED:\n" + fails.map((f) => `  - ${f}`).join("\n"))
  console.log(`BLIND SPOTS:
  - SIMULATED: in-memory database — no row security, no CHECK, no FK, no rpc; a real policy refusal is not exercised here.
  - recordContractAddendum and proposeContractAddendumVersion are judged by the source census (§C ORDER) only: their governing-terms
    reader needs an executed contract the fixture does not model. The shared reach helper they call is the one §B5 drives.
  - The §A agreement drives three desk-backed doors (compliance read, compliance write, milestone write); the other desk-backed rows
    of audit §4 rule 3 route through the same decideDealDesk call and are held by §C RELAY, not driven one by one.
  - Grant-only admins (an admin role in user_role_assignments on a non-roster user_type) are not modelled: the list-scope doors judge
    them by user_type (see the lane report).
  - The TCPA dashboard is refused to a non-tenant-wide seat rather than filtered per office (an owner decision, see the report).
  - SIMULATED geocoder (D25): "N Tour Lane" gets a fixed coordinate; no provider is called. The optimizer's real sequencing runs.
  - OC-4 "move a controlled stage": COMPLIANCE_WRITE_ACTIONS (lib/auth, lane 159A0's file) has no stage act, so a compliance officer's
    stage move is still the C23 override (recorded on its ledger row), not withComplianceWrite — cross-lane, see the report.
  - G159-05 "a coordinator sends an addendum for signatures only after the assigned agent approves that exact version" is driven by
    test:wave157-o1 (its own door proofs), not re-driven here.
  - A human ISA's assignment is not modelled (its assignment column is in an unapplied migration); only the coordinator seat is driven.
  - lib/esign/addendum-signature-request.ts assignedCoordinatorOn is a second coordinator-assignment reader beside resolveAssignedWork
    (named in the report, not merged here).`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_A2_FAIL\nBLIND SPOTS: the guard crashed before it finished`); process.exit(1) })
