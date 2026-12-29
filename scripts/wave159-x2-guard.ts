#!/usr/bin/env tsx
/**
 * scripts/wave159-x2-guard.ts — WAVE 159 · LANE 159X2: the leftovers of lanes 159F1, 159F2 and 159F3 (X2-01 … X2-12), each held
 * through its REAL exported door over the in-memory database (scripts/in-memory-supabase.ts).
 *
 * Loaded from W159X2_ROOT (default: this tree), so the same file run against the pre-lane tree shows which cases were red there.
 * The world is lane 159F3's (2 tenants × 2 offices × 2 teams, the same seats), plus the deals, showings, tours, an open house, a
 * vendor with available earnings, two vendor bills and the assistant sessions the X2 doors need.
 *
 * Every model, mailer, invitation sender, payment and voice seam is SIMULATED and COUNTED (G.__X2.calls): a refused call must leave
 * each at zero. Every negative has a positive beside it. Every text rule reads comment-stripped source (scripts/strip-comments.ts)
 * and carries a positive control. The action ledger is REAL (lib/kernel/action-ledger.ts over the in-memory agent_action_ledger), so
 * a receipt the brief asks for is a row this guard counts.
 *
 * Stubbed (counted, never a product edit): server-only; next/cache; next/headers; lib/supabase/service + server (the in-memory client
 * + the session user); lib/identity/get-agent-context and lib/identity (the session's seat); lib/teams/team-scope leadsAgentsTeam;
 * lib/ai/models (the model); lib/providers/dispatch (the mailer — answers G.__X2.mail, a provider message id or a refusal);
 * lib/providers/outbound-sender resolveOutboundSender; lib/kernel/communications/assemble-email; lib/communications/send-invitation
 * sendOpenHouseInvitation (answers G.__X2.invite per contact); lib/stripe and lib/providers/payment (throw / refuse, counted);
 * lib/kernel/emit and lib/kernel/notification-engine (no fan-out); and, for the assistant's tool-call route, the voice / provider
 * seams lane 159A3's guard replaces (an auto stub per real export list). fetch throws and is counted.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-x2-guard.ts
 * Red at base:  W159X2_ROOT=<pre-lane tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-x2-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159X2_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 40)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))
const quiet = async (f: () => Promise<unknown>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { success: false, ok: false, __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
type Calls = { model: number; dispatch: number; dispatchTo: string[]; invite: number; invited: string[]; payment: number; fetches: number; auto: number }
const zero = (): Calls => ({ model: 0, dispatch: 0, dispatchTo: [], invite: 0, invited: [], payment: 0, fetches: 0, auto: 0 })
G.__X2 = {
  mem: null as MemClient | null, session: null as Row | null, user: null as Row | null, calls: zero(),
  /** What the mailer answers: a provider message id (sent) or a refusal (not sent). */
  mail: { success: true, messageId: "SIMULATED-MSG-1" } as Row,
  /** Per contact: the invitation sender's answer (default: sent with a message id). */
  invite: {} as Record<string, Row>,
  ret: {} as Record<string, unknown>,
}
const S = "globalThis.__X2"
G.__X2.hit = (mod: string, name: string, args: unknown[]): unknown => {
  G.__X2.calls.auto++
  const r = G.__X2.ret[`${mod}#${name}`]
  return typeof r === "function" ? (r as (...a: unknown[]) => unknown)(...args) : r
}
const real = (rel: string): string | null => { const p = join(ROOT, rel); return existsSync(p) ? pathToFileURL(p).href : null }
/** A module whose named exports are replaced and whose others stay real (when the real file exists in the tree under test). */
const overlay = (rel: string, body: string): string => { const r = real(rel); return r ? `export * from ${JSON.stringify(r)}; ${body}` : body }
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ const h = new Map([["user-agent", "wave159-x2-guard"]]); return { get: (k) => h.get(String(k).toLowerCase()) ?? null, has: (k) => h.has(String(k).toLowerCase()) } }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ const m = ${S}.mem; return new Proxy(m, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.user }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) } : t[k] }) }; export { createClient as createServerClient }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.session ? { ...${S}.session } : { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }; export async function requireSessionAgentId(){ const s = ${S}.session; return s && s.agentId ? { ok: true, agentId: s.agentId, brokerageId: s.brokerageId, userId: s.userId } : { ok: false, error: "no agent" } }`,
  "@/lib/teams/team-scope": overlay("lib/teams/team-scope.ts", `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`),
  "@/lib/ai/models": overlay("lib/ai/models.ts", `export async function generateTextRouted(){ ${S}.calls.model++; return { text: '{"emailSubject":"Your showing","emailBody":"See you there","smsMessage":"See you there"}' } }; export async function generateObjectRouted(){ ${S}.calls.model++; return { object: {} } }`),
  "@/lib/providers/dispatch": overlay("lib/providers/dispatch.ts", `export async function dispatchEmail(p){ ${S}.calls.dispatch++; ${S}.calls.dispatchTo.push(String(p?.to ?? "")); return { providerKey: "simulated", ...${S}.mail } }; export async function dispatchSms(){ ${S}.calls.dispatch++; return { success: false, error: "sms seam" } }; export async function dispatchDirectMail(){ ${S}.calls.dispatch++; return { success: false, error: "mail seam" } }`),
  "@/lib/providers/outbound-sender": overlay("lib/providers/outbound-sender.ts", `export async function resolveOutboundSender(){ return { address: "desk@example.test", name: "Desk", source: "platform_env" } }`),
  "@/lib/kernel/communications/assemble-email": overlay("lib/kernel/communications/assemble-email.ts", `export async function assembleEmail(p){ return { html: String(p?.bodyHtml ?? ""), footerState: {} } }`),
  "@/lib/communications/send-invitation": overlay("lib/communications/send-invitation.ts", `export async function sendOpenHouseInvitation(p){ ${S}.calls.invite++; ${S}.calls.invited.push(String(p?.contactId)); const r = ${S}.invite[String(p?.contactId)]; return r ?? { success: true, email: { delivered: true, messageId: "SIMULATED-INV-" + String(p?.contactId).slice(-2) } } }`),
  "@/lib/stripe": `export const stripe = new Proxy({}, { get() { ${S}.calls.payment++; throw new Error("stripe is a seam in the 159X2 guard") } })`,
  "@/lib/providers/payment": overlay("lib/providers/payment.ts", `const no = async () => { ${S}.calls.payment++; return { success: false, error: "payment seam" } }; export const createTransfer = no; export const createCheckoutSession = no; export const retrieveCheckoutSession = no; export const findTransferForPayout = async () => ({ ok: false })`),
  "@/lib/kernel/emit": overlay("lib/kernel/emit.ts", `export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }`),
  "@/lib/kernel/notification-engine": overlay("lib/kernel/notification-engine.ts", `export async function processKernelEvent(){}`),
}
STUBS["@/lib/identity"] = overlay("lib/identity/index.ts", `export { getAgentContext } from "@/lib/identity/get-agent-context"`)
/** The voice / provider seams of the assistant's tool-call route (lane 159A3's list, minus the ledger, the model and the mailer, which
 *  are this guard's own counted seams): each export of the real file becomes a counted stand-in answering G.__X2.ret[mod#name]. */
const AUTO_STUBS = [
  "@/lib/kernel/ai-sentinel", "@/lib/voice/voice-bus", "@/lib/kernel/tenant-config-reads", "@/lib/elevenlabs/conv-ai", "@/lib/usage/check-cap",
  "@/lib/usage/log-media-usage", "@/lib/voice/voice-resolver", "@/lib/marketing/email-campaign-sender", "@/lib/billing/billing-access",
  "@/lib/kernel/improvement-proposals", "@/lib/ai-isa/voice-dial-batch", "@/app/actions/ai-content-generation", "@/lib/voice-admin/intent-interface-live",
  "@/lib/kernel/team-query",
]
const DEFAULT_RET: Record<string, unknown> = {
  "@/lib/billing/billing-access#mayUseFeature": async () => ({ allowed: true }),
  "@/lib/kernel/ai-sentinel#runSentinelOnInbound": async () => ({ tier: "legal" }),
  "@/lib/kernel/tenant-config-reads#evaluateTenantOutbound": async () => ({ allowed: true, violations: [] }),
}
function exportNames(file: string): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !/^type\s/.test(part.trim())) names.add(n) }
  return [...names]
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY", "CRON_SECRET", "ELEVENLABS_API_KEY"]) delete process.env[k]
G.fetch = async () => { G.__X2.calls.fetches++; throw new Error("no network in the 159X2 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (c: string): string => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const autoCache: Record<string, string> = {}
function autoStub(spec: string): string | null {
  if (autoCache[spec]) return autoCache[spec]
  const p = aliasPath(spec.slice(2))
  if (!p) return null
  autoCache[spec] = exportNames(p).map((n) => `export const ${n} = (...a) => ${S}.hit(${JSON.stringify(spec)}, ${JSON.stringify(n)}, a)`).join("\n") + "\nexport default {}"
  return autoCache[spec]
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (AUTO_STUBS.includes(spec)) { const c = autoStub(spec); if (c !== null) return { url: dataUrl(c), shortCircuit: true } }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a && a.endsWith(".tsx")) return next(pathToFileURL(a).href, ctx)
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 400) } } }
const fn = (m: any, n: string): ((...a: any[]) => Promise<any>) | null => (m && typeof m[n] === "function" ? m[n] : null)

// ── the world: lane 159F3's 2 tenants × 2 offices × 2 teams (fixed uuid-shaped ids), plus the X2 records ───────────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9), U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12)
const U_VENA = id("a", 13), U_CONA = id("a", 14)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const C_A1 = id("e", 1), C_A2 = id("e", 2), C_A3 = id("e", 3), C_B1 = id("e", 4), C_SELF = id("e", 5)
const LS_A1 = id("8", 1), LS_A2 = id("8", 2), LS_B1 = id("8", 3)
const Q_A1 = id("7", 1), Q_A2 = id("7", 2)
const DL_A1 = id("5", 1), DL_A2 = id("5", 2), DL_DOC = id("5", 21), DOC_DL = id("5", 22), DOC_CL = id("5", 23)
const SH_A1 = id("6", 1), SH_A2 = id("6", 2), TR_A1 = id("6", 3), TR_A2 = id("6", 4), OH_A1 = id("6", 5)
const VEN1 = id("d", 1), ERN1 = id("d", 2), INV_DRAFT = id("d", 3), INV_SUB = id("d", 4), INV_DISPUTED = id("d", 5)
const SS_CO = id("f", 1), SS_A1 = id("f", 2)
const DL_C1 = id("5", 11), DL_C2 = id("5", 12), DL_C3 = id("5", 13), DL_CB = id("5", 14), DL_OLD = id("5", 15)
const TODAY = new Date().toISOString().slice(0, 10)
const LIST_PRICE = 600000, FLAT_FEE = 12345

function seed(): Record<string, Row[]> {
  const usr = (uid: string, b: string | null, t: string | null, location_id: string | null = null, team_id: string | null = null, email: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, email: email ?? `seat-${uid.slice(-2)}@example.test`, first_name: `Seat${uid.slice(-2)}`, last_name: "Seat", deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const contact = (cid: string, b: string, agent_id: string, extra: Row = {}): Row => ({ id: cid, contact_id: id("9", Number.parseInt(cid.slice(-2), 10)), brokerage_id: b, agent_id, team_id: null, location_id: null, tc_user_id: null, isa_user_id: null, contact_user_id: null, email: `client-${cid.slice(-2)}@example.test`, first_name: "Client", last_name: cid.slice(-2), contact_type: "buyer", dnc_status: false, email_opt_out: false, isa_reengage_allowed: true, ai_outreach_paused: false, deleted_at: null, ...extra })
  const showing = (sid: string, agent_id: string, listing_id: string, contact_id: string): Row => ({
    id: sid, brokerage_id: BA, agent_id, listing_id, contact_id, status: "scheduled", scheduled_date: "2026-12-20", scheduled_time: "10:00", confirmed_at: null,
    // The bare embeds (`listings(*)`, `contacts(*)`) the door selects ride on the row: the in-memory client projects `*` as the whole row.
    listings: { id: listing_id, address: "12 Elm Street", city: "Austin", state: "TX" },
    contacts: { id: contact_id, first_name: "Client", email: `client-${contact_id.slice(-2)}@example.test` },
    showing_feedback_requests: [],
  })
  return {
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alpha Realty" }, { id: BB, plan_tier: "multi_location", name: "Beta Homes" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", name: "Harbor" }, { id: LA2, brokerage_id: BA, status: "active", name: "Summit" }, { id: LB1, brokerage_id: BB, status: "active", name: "Bayview" }],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2), usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_AGA3, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"), usr(U_ISAA, BA, "isa"), usr(U_TCA, BA, "tc"),
      usr(U_VENA, BA, "vendor"), usr(U_CONA, BA, "contact", null, null, "the-client@example.test"),
      usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("9", 81), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 82), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      // Owner ruling 2026-12-09 (addendum §2D, gate G159-N13 — wave 159 round Y, lane Y6): in a two-office tenant the compliance
      // officer works deals inside a RECORDED jurisdiction, so the officer is granted office 1 (Harbor), where DL_A1 sits. X2-05d
      // proves the same officer is refused office 2's deal.
      { id: id("9", 83), brokerage_id: BA, user_id: U_COA, scope_kind: "location", location_id: LA1, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], portal_contact_invites: [],
    contacts: [
      contact(C_A1, BA, AGA1, { team_id: TA1, location_id: LA1 }), contact(C_A2, BA, AGA2, { team_id: TA2, location_id: LA2 }), contact(C_A3, BA, AGA3, { location_id: LA1 }),
      contact(C_B1, BB, AGB1), contact(C_SELF, BA, AGA1, { contact_user_id: U_CONA, email: "the-client@example.test", team_id: TA1, location_id: LA1 }),
    ],
    leads: [],
    listings: [
      { id: LS_A1, brokerage_id: BA, agent_id: AGA1, seller_contact_id: C_A1, list_price: LIST_PRICE, state: "TX", status: "active", deleted_at: null },
      { id: LS_A2, brokerage_id: BA, agent_id: AGA2, seller_contact_id: C_A2, list_price: null, state: "TX", status: "active", deleted_at: null },
      { id: LS_B1, brokerage_id: BB, agent_id: AGB1, seller_contact_id: C_B1, list_price: 700000, state: "TX", status: "active", deleted_at: null },
    ],
    listing_agreements: [{ id: id("8", 9), listing_id: LS_A1, brokerage_id: BA, commission_is_flat_fee: true, commission_flat_amount: FLAT_FEE, listing_commission_rate: null, buyer_commission_rate: null, total_commission_rate: null, fully_executed_at: "2026-11-01T00:00:00.000Z", has_commission_adjustment: false, seller_transaction_fee: 0, created_at: "2026-11-01T00:00:00.000Z" }],
    qr_codes: [
      { id: Q_A1, brokerage_id: BA, agent_id: AGA1, created_by_user_id: U_AGA1, label: "Elm St", slug: "elm", target_url: "https://example.test/elm", purpose: "open_house", scan_count: 7, lead_count: 3, is_active: true, expires_at: null },
      { id: Q_A2, brokerage_id: BA, agent_id: AGA2, created_by_user_id: U_AGA2, label: "Pine Rd", slug: "pine", target_url: "https://example.test/pine", purpose: "open_house", scan_count: 2, lead_count: 1, is_active: true, expires_at: null },
    ],
    transactions: [
      { id: DL_A1, brokerage_id: BA, agent_id: AGA1, buyer_agent_id: null, seller_agent_id: null, listing_id: LS_A1, contact_id: C_A1 },
      { id: DL_A2, brokerage_id: BA, agent_id: AGA2, buyer_agent_id: null, seller_agent_id: null, listing_id: LS_A2, contact_id: C_A2 },
      // X2-13: this month's closed deals — one with a recorded commission, two (closed, funded) with none; another tenant's closed
      // deal with none, and one of ours that closed last year with none (neither may be counted).
      { id: DL_C1, brokerage_id: BA, agent_id: AGA1, status: "closed", close_date: TODAY },
      { id: DL_C2, brokerage_id: BA, agent_id: AGA1, status: "closed", close_date: TODAY },
      { id: DL_C3, brokerage_id: BA, agent_id: AGA2, status: "funded", close_date: TODAY },
      { id: DL_CB, brokerage_id: BB, agent_id: AGB1, status: "closed", close_date: TODAY },
      { id: DL_OLD, brokerage_id: BA, agent_id: AGA1, status: "closed", close_date: "2025-01-15" },
      // X2-12e: a LIVE deal of agent 1 whose packet is attached to the deal only (no contact, no listing).
      { id: DL_DOC, brokerage_id: BA, agent_id: AGA1, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "under_contract", stage: null },
    ],
    documents: [
      { id: DOC_DL, brokerage_id: BA, contact_id: null, listing_id: null, transaction_id: DL_DOC, document_type: "offer", status: "draft", state_code: "TX", content: { fields: {} }, metadata: {} },
      // …and a packet attached only to agent 1's CLOSED deal (DL_C1): every seat on it reads it; nobody works it any more.
      { id: DOC_CL, brokerage_id: BA, contact_id: null, listing_id: null, transaction_id: DL_C1, document_type: "offer", status: "draft", state_code: "TX", content: { fields: {} }, metadata: {} },
    ],
    agent_commissions: [{ id: id("5", 19), brokerage_id: BA, agent_id: AGA1, transaction_id: DL_C1, gross_commission: 9000, close_date: TODAY, status: "pending" }],
    compliance_flags: [],
    showings: [showing(SH_A1, AGA1, LS_A1, C_A1), showing(SH_A2, AGA2, LS_A2, C_A2)],
    showing_communications: [],
    tours: [
      { id: TR_A1, brokerage_id: BA, agent_id: AGA1, contact_id: C_A1, tour_date: "2026-12-21", status: "planned" },
      { id: TR_A2, brokerage_id: BA, agent_id: AGA2, contact_id: C_A2, tour_date: "2026-12-22", status: "planned" },
    ],
    open_house_events: [{ id: OH_A1, brokerage_id: BA, agent_id: AGA1, listing_id: LS_A1, event_date: "2026-12-27", status: "scheduled" }],
    open_house_invitations: [],
    vendors: [{ id: VEN1, brokerage_id: BA, user_id: U_VENA, name: "Harbor Inspections", category: "inspector", sponsor_location_id: LA1, stripe_account_id: null, w9_status: null, is_active: true, access_level: "standard" }],
    vendor_earnings: [{ id: ERN1, vendor_id: VEN1, brokerage_id: BA, invoice_id: null, gross_amount: 500, platform_fee: 0, net_amount: 500, status: "available" }],
    vendor_payouts: [],
    vendor_invoices: [
      { id: INV_DRAFT, brokerage_id: BA, vendor_id: VEN1, status: "draft", billed_to: "brokerage", total_amount: 300, transaction_id: null, line_items: [] },
      { id: INV_SUB, brokerage_id: BA, vendor_id: VEN1, status: "submitted", billed_to: "brokerage", total_amount: 420, transaction_id: null, line_items: [] },
      { id: INV_DISPUTED, brokerage_id: BA, vendor_id: VEN1, status: "disputed", billed_to: "brokerage", total_amount: 99, transaction_id: null, line_items: [] },
    ],
    vendor_contact_assignments: [],
    agent_assistant_sessions: [
      { id: SS_CO, user_id: U_COA, brokerage_id: BA, agent_id: null, conversation_id: "conv-co-a", tool_call_count: 0, ended_at: null, started_at: "2999-01-01T00:00:00.000Z" },
      { id: SS_A1, user_id: U_AGA1, brokerage_id: BA, agent_id: AGA1, conversation_id: "conv-a1", tool_call_count: 0, ended_at: null, started_at: "2999-01-01T00:00:00.000Z" },
    ],
    agent_assistant_tool_calls: [], transparency_updates: [], lifecycle_events: [], agent_action_ledger: [], ai_tool_usage: [], activities: [], automation_errors: [], compliance_events: [],
  }
}
const fresh = (): MemClient => {
  G.__X2.mem = memSupabase(seed(), { uuidIds: true }); G.__X2.calls = zero()
  G.__X2.mail = { success: true, messageId: "SIMULATED-MSG-1" }; G.__X2.invite = {}; G.__X2.ret = { ...DEFAULT_RET }
  return G.__X2.mem as MemClient
}
fresh()
const T = (t: string): Row[] => ((G.__X2.mem as MemClient).tables[t] ?? []) as Row[]
const mark = (): number => (G.__X2.mem as MemClient).writes.length
/** Mutations since `from` that changed a row, on every table except the action ledger (a refusal's receipt is allowed). */
const recordWrites = (from: number): number => (G.__X2.mem as MemClient).writes.slice(from).filter((w) => w.table !== "agent_action_ledger" && w.matched > 0).length
const spent = (c: Calls): number => c.model + c.dispatch + c.invite + c.payment + c.fetches
const ledger = (action: string): Row[] => T("agent_action_ledger").filter((r) => String(r.action ?? "") === action)

type Seat = { label: string; userId: string; userType: string; brokerageId: string | null; agentId: string | null; email?: string }
const seat = (label: string, userId: string, userType: string, brokerageId: string | null, agentId: string | null, email?: string): Seat => ({ label, userId, userType, brokerageId, agentId, email })
const OWN = seat("owner", U_OWNA, "broker_owner", BA, null), BRK1 = seat("office-1 broker", U_BRKA1, "broker", BA, AGA_BRK1), BRK2 = seat("office-2 broker admin", U_BRKA2, "broker_admin", BA, null)
const AG1 = seat("agent 1", U_AGA1, "agent", BA, AGA1), AG2 = seat("agent 2", U_AGA2, "agent", BA, AGA2)
const CO = seat("compliance officer", U_COA, "compliance_officer", BA, null), VEN = seat("vendor", U_VENA, "vendor", BA, null)
/** Run `f` signed in as `s` (null = nobody). `keepWorld` keeps the rows of the previous call (a second act on the same world). */
async function as(s: Seat | null, f: () => Promise<unknown>, opts: { keepWorld?: boolean } = {}): Promise<{ r: any; c: Calls; w: number }> {
  if (!opts.keepWorld) fresh(); else G.__X2.calls = zero()
  G.__X2.session = s ? { userId: s.userId, agentId: s.agentId, brokerageId: s.brokerageId, teamId: null, userType: s.userType, role: s.userType, isAuthenticated: true, isImpersonating: false, impersonationMode: null, impersonatorUserId: null } : null
  G.__X2.user = s ? { id: s.userId, email: s.email ?? `seat-${s.userId.slice(-2)}@example.test` } : null
  const m = mark()
  try { const r = await quiet(f); return { r, c: { ...G.__X2.calls }, w: recordWrites(m) } } finally { G.__X2.session = null; G.__X2.user = null }
}
const refused = (x: { r: any }): boolean => !!x.r && (x.r.success === false || x.r.ok === false || x.r.allowed === false) && !x.r.__threw
const quietRefusal = (x: { r: any; c: Calls; w: number }): boolean => refused(x) && spent(x.c) === 0 && x.w === 0
const brief = (x: { r: any; c: Calls; w: number }): Row => ({ r: x.r, spent: spent(x.c), writes: x.w })
/** A route's NextResponse, read as { status, body }. */
const routeResult = async (res: any): Promise<{ status: number; body: any }> => {
  if (!res || res.__threw || typeof res.json !== "function") return { status: 0, body: res }
  return { status: Number(res.status), body: await res.json() }
}

async function main(): Promise<void> {
  console.log(`\nwave159-x2-guard — the F1/F2/F3 leftovers, each through its real door (modules from ${AT_BASE ? ROOT : "this tree"})`)

  // ═══ X2-01 — the ISA follow-up route's direct path ═══════════════════════════════════════════════════════════════════════
  section("X2-01 · POST /api/contacts/send-isa-email — the direct (no linked lead) path asks the ONE contact write rule")
  {
    const RT = await load("app/api/contacts/send-isa-email/route.ts")
    const post = fn(RT, "POST")
    check("X2-01a the route loads", !!post, RT.__err)
    const send = (s: Seat, contactId: string) => as(s, async () => routeResult(await post!({ json: async () => ({ contactId, channel: "email" }) } as never)))
    const other = await send(AG1, C_A2), ven = await send(VEN, C_A2), co = await send(CO, C_A2)
    const notSent = (x: { r: any; c: Calls; w: number }): boolean => x.r?.status === 403 && x.r?.body?.success === false && x.c.dispatch === 0 && x.w === 0
    check("X2-01b NEGATIVE (red at base) — agent 1 on agent 2's contact, a vendor seat and the compliance officer are refused (403, in words) before the e-mail is assembled: 0 dispatches, nothing written",
      [other, ven, co].every(notSent), [other, ven, co].map(brief))
    const own = await send(AG2, C_A2)
    check("X2-01c POSITIVE — the contact's own agent sends: ONE dispatch, to that contact's address", own.r?.status === 200 && own.c.dispatch === 1 && own.c.dispatchTo[0] === `client-${C_A2.slice(-2)}@example.test`, brief(own))
  }

  // ═══ X2-02 — the stale queue's AI ISA pause / resume ═════════════════════════════════════════════════════════════════════
  section("X2-02 · disableReengagementForContact / resumeReengagementForContact — reach first, then ONE receipt per act")
  {
    const ST = await load("app/dashboard/stale/actions.ts")
    const pause = fn(ST, "disableReengagementForContact"), resume = fn(ST, "resumeReengagementForContact")
    check("X2-02a the stale queue doors load", !!pause && !!resume, ST.__err)
    const p2 = await as(AG2, () => pause!(C_A1))
    const p2Rows = ledger("contact.ai_isa.pause").length
    const r2 = await as(AG2, () => resume!(C_A1))
    const r2Rows = ledger("contact.ai_isa.resume").length
    check("X2-02b NEGATIVE — agent 2 can neither pause nor resume agent 1's contact: refused, the contact row untouched, and NO pause / resume receipt (a refused seat leaves no claim)",
      refused(p2) && p2.w === 0 && p2Rows === 0 && refused(r2) && r2.w === 0 && r2Rows === 0, { p2: brief(p2), p2Rows, r2: brief(r2), r2Rows })
    const p1 = await as(AG1, () => pause!(C_A1))
    const pauseRows = ledger("contact.ai_isa.pause")
    const row = T("contacts").find((c) => c.id === C_A1) ?? {}
    check("X2-02c POSITIVE (red at base: the pause left no receipt) — the contact's own agent pauses it: the switch is off and ONE contact.ai_isa.pause ledger row names the contact and the acting human",
      p1.r?.success === true && row.isa_reengage_allowed === false && pauseRows.length === 1 && JSON.stringify(pauseRows[0]).includes(C_A1) && JSON.stringify(pauseRows[0]).includes(U_AGA1), { r: p1.r, rows: pauseRows.length, allowed: row.isa_reengage_allowed })
    const r1 = await as(AG1, () => resume!(C_A1), { keepWorld: true })
    const resumeRows = ledger("contact.ai_isa.resume")
    const row2 = T("contacts").find((c) => c.id === C_A1) ?? {}
    check("X2-02d POSITIVE (red at base: the resume called the switch directly) — the same agent turns it back on through the ONE re-arm door: the switch is on and ONE contact.ai_isa.resume receipt",
      r1.r?.success === true && row2.isa_reengage_allowed === true && resumeRows.length === 1, { r: r1.r, rows: resumeRows.length, allowed: row2.isa_reengage_allowed })
  }

  // ═══ X2-03 — the kernel QR preview ═══════════════════════════════════════════════════════════════════════════════════════
  section("X2-03 · lib/kernel/marketing.ts previewQrAsset — the gate lives in the kernel function, for every caller")
  {
    const MK = await load("lib/kernel/marketing.ts")
    const qr = fn(MK, "previewQrAsset")
    check("X2-03a the kernel function loads", !!qr, MK.__err)
    const q = (s: Seat | null, qrCodeId: string) => as(s, () => qr!({ qrCodeId, brokerageId: BA }))
    const ag2 = await q(AG2, Q_A1), ven = await q(VEN, Q_A1), anon = await q(null, Q_A1), foreign = await q(seat("tenant B owner", U_OWNB, "broker_owner", BB, null), Q_A1)
    const noCounts = (x: { r: any }): boolean => refused(x) && x.r?.data?.scanCount === undefined
    check("X2-03b NEGATIVE (red at base) — called DIRECTLY (no bridge), agent 2, a vendor seat, an anonymous caller and another tenant's owner naming tenant A get no scan or lead counts for agent 1's code",
      [ag2, ven, anon, foreign].every(noCounts), [ag2, ven, anon, foreign].map((x) => x.r))
    const own = await q(AG1, Q_A1), brk = await q(BRK1, Q_A1)
    check("X2-03c POSITIVE — the code's agent and their office's broker read its counts", own.r?.success === true && own.r.data?.scanCount === 7 && brk.r?.success === true && brk.r.data?.leadCount === 3, { own: own.r, brk: brk.r })
  }

  // ═══ X2-04 — the compliance officer's review reach on the books, listings and vendor grants ════════════════════════════════
  section("X2-04 · act \"deal\" — the compliance officer READS the books and the listings, and never acts on them")
  {
    const FK = await load("lib/kernel/financial.ts")
    const books = fn(FK, "assertBooksReach")
    check("X2-04a the books gate loads", !!books, FK.__err)
    const ctx = (s: Seat): Row => ({ userId: s.userId, agentId: s.agentId, brokerageId: BA, userType: s.userType, platformRole: null })
    const coWrite = await as(CO, () => books!(G.__X2.mem, ctx(CO), { pinned: true, agentId: AGA1 }, "commission", { act: "deal" }))
    const coTeamWrite = await as(CO, () => books!(G.__X2.mem, ctx(CO), { teamId: TA1 }, "commission entry", { act: "deal" }))
    check("X2-04b NEGATIVE (red at base) — the compliance officer is refused a WRITE to agent 1's books (act \"deal\"), by agent and by team, in words",
      refused(coWrite) && refused(coTeamWrite) && /compliance|review/i.test(String(coWrite.r?.error ?? "")), { coWrite: coWrite.r, coTeamWrite: coTeamWrite.r })
    const coRead = await as(CO, () => books!(G.__X2.mem, ctx(CO), { pinned: true, agentId: AGA1 }, "commission"))
    const ownWrite = await as(OWN, () => books!(G.__X2.mem, ctx(OWN), { pinned: true, agentId: AGA1 }, "commission", { act: "deal" }))
    check("X2-04c POSITIVE — the compliance officer still READS the same books; the owner WRITES them", coRead.r?.ok === true && ownWrite.r?.ok === true, { coRead: coRead.r, ownWrite: ownWrite.r })
    const fkCode = code("lib/kernel/financial.ts")
    // The one READ of the books (loadCommissionDistributions — a list, asked as review) is excluded by its function's span; every
    // other books-gate call in a kernel command is a write.
    const readStart = fkCode.indexOf("export async function loadCommissionDistributions")
    const readEnd = readStart >= 0 ? fkCode.indexOf("export async function", readStart + 10) : -1
    const inRead = (at: number): boolean => readStart >= 0 && at > readStart && at < readEnd
    const writeCallers = [...fkCode.matchAll(/assertBooksReach\(supabase,[^\n]*\n?/g)].filter((m) => !inRead(m.index ?? 0)).map((m) => m[0])
    const unmarked = writeCallers.filter((c) => !/act:\s*"deal"/.test(c))
    // Every assertBooksReach call in the kernel's COMMANDS (supabase-client calls) is a write; the one read (loadCommissionDistributions)
    // passes `svc`/`db`. The rule, not a count: no command call goes without act "deal".
    check("X2-04d every books-gate call in the kernel's write commands asks act \"deal\" (comment-stripped; red at base)", writeCallers.length > 0 && unmarked.length === 0, { calls: writeCallers.length, unmarked: unmarked.map((u) => u.slice(0, 120)) })
    check("X2-04d POSITIVE CONTROL — the finder flags an unmarked command call", [`const reach = await assertBooksReach(supabase, ctx, { agentId }, "commission")\n`].filter((c) => !/act:\s*"deal"/.test(c)).length === 1)

    const LS = await load("app/actions/listings.ts")
    const archive = fn(LS, "archiveListing")
    check("X2-04e the listing doors load", !!archive, LS.__err)
    const coArch = await as(CO, () => archive!(LS_A1))
    check("X2-04f NEGATIVE (red at base) — the compliance officer cannot take agent 1's listing off the market: refused, the listing untouched",
      refused(coArch) && coArch.w === 0 && (T("listings").find((l) => l.id === LS_A1) ?? {}).deleted_at == null, brief(coArch))
    const agArch = await as(AG1, () => archive!(LS_A1))
    check("X2-04g POSITIVE — the listing's own agent archives it", agArch.r?.success === true && agArch.w > 0, brief(agArch))

    const VA = await load("app/actions/vendor-contact-access.ts")
    const grant = fn(VA, "assignVendorToContactAction")
    check("X2-04h the vendor grant door loads", !!grant, VA.__err)
    const coGrant = await as(CO, () => grant!({ vendorId: VEN1, contactId: C_A1, scope: "pii_basic" }))
    check("X2-04i NEGATIVE — the compliance officer cannot open agent 1's client to a vendor: refused, no assignment row (the grant roster already excludes the seat; the reach now asks act \"deal\" as well)",
      refused(coGrant) && T("vendor_contact_assignments").length === 0, brief(coGrant))
    const agGrant = await as(AG1, () => grant!({ vendorId: VEN1, contactId: C_A1, scope: "pii_basic" }))
    check("X2-04j POSITIVE — the contact's own agent grants the vendor access: one assignment row", agGrant.r?.ok === true && T("vendor_contact_assignments").length === 1, brief(agGrant))
    const grantCode = code("app/actions/vendor-contact-access.ts")
    const grantAsksDeal = (s: string): boolean => { const i = s.indexOf("async function assignVendorToContactAction"); const j = s.indexOf("async function revokeVendorContactAccessAction"); return i >= 0 && j > i && /assertOverseesAgentWork\([\s\S]{0,300}?"contact",\s*\{\s*act:\s*"deal"\s*\}\)/.test(s.slice(i, j)) }
    check("X2-04k the grant's reach asks act \"deal\" (comment-stripped; red at base)", grantAsksDeal(grantCode))
    check("X2-04k POSITIVE CONTROL — the finder refuses the review-reach call", !grantAsksDeal(`export async function assignVendorToContactAction(){ await assertOverseesAgentWork(svc as never, viewer, { agentId }, "contact") } export async function revokeVendorContactAccessAction(){}`))
  }

  // ═══ X2-05 — the deal desk's act ═════════════════════════════════════════════════════════════════════════════════════════
  section("X2-05 · lib/transactions/role-guard.ts decideDealDesk — a party / money act refuses the compliance officer's review reach")
  {
    const RG = await load("lib/transactions/role-guard.ts")
    const desk = fn(RG, "decideDealDesk"), require_ = fn(RG, "requireDealDesk")
    check("X2-05a the deal desk loads", !!desk && !!require_, RG.__err)
    const d = (s: Seat, tx: string, act?: "review" | "deal") => as(s, () => desk!({ userId: s.userId, role: s.userType, brokerageId: BA, transactionId: tx, ...(act ? { act } : {}) }))
    const coDeal = await d(CO, DL_A1, "deal"), coReq = await as(CO, () => require_!(DL_A1, undefined, { act: "deal" }))
    check("X2-05b NEGATIVE (red at base) — the compliance officer asking act \"deal\" is refused with code compliance_review, in words; requireDealDesk carries the act through",
      coDeal.r?.allowed === false && coDeal.r.code === "compliance_review" && String(coDeal.r.reason ?? "").length > 10 && coReq.r?.ok === false && coReq.r.code === "compliance_review", { coDeal: coDeal.r, coReq: coReq.r })
    const coReview = await d(CO, DL_A1), ownDeal = await d(OWN, DL_A1, "deal"), agDeal = await d(AG1, DL_A1, "deal"), ag2Deal = await d(AG2, DL_A1, "deal")
    check("X2-05c POSITIVE (red at base: via was \"seat\") — a review act still admits the compliance officer, now marked via compliance_review; the owner and the deal's agent pass act \"deal\"; agent 2 is still not on the deal",
      coReview.r?.allowed === true && coReview.r.via === "compliance_review" && ownDeal.r?.allowed === true && agDeal.r?.allowed === true && ag2Deal.r?.allowed === false, { coReview: coReview.r, ownDeal: ownDeal.r, agDeal: agDeal.r, ag2Deal: ag2Deal.r })
    const coFar = await d(CO, DL_A2)
    check("X2-05d NEGATIVE (Dec 9 §2D, G159-N13 — red at base: admitted tenant-wide) — the same officer, granted office 1, is refused office 2's deal on a review act (outside_office), the office-1 deal admitted above (positive control)",
      coFar.r?.allowed === false && coFar.r.code === "outside_office" && coReview.r?.allowed === true, { coFar: coFar.r })
    // The converted callers (each a party or money act) ask act "deal" — held in comment-stripped source, one rule per file.
    const callers: Array<[string, RegExp]> = [
      ["lib/esign/addendum-signature-request.ts", /decideDealDesk\(\{[^}]*act:\s*"deal"/],
      ["app/actions/buyer-offer/record-contract-addendum.ts", /decideDealDesk\(\{[^}]*act:\s*"deal"/],
      ["app/actions/ai-financial-management.ts", /requireDealDesk\(params\.transactionId,\s*undefined,\s*\{\s*act:\s*"deal"\s*\}\)/],
    ]
    const missing = callers.filter(([f, re]) => !re.test(code(f))).map(([f]) => f)
    const finAct = (code("app/actions/ai-financial-management.ts").match(/requireDealDesk\(params\.transactionId,\s*undefined,\s*\{\s*act:\s*"deal"\s*\}\)/g) ?? []).length
    check("X2-05d the party / money callers ask act \"deal\" (the e-sign addendum, the recorded addendum, the commission and the deposit; earnest money stays a review act — test:deal-desk pins it, OWNER QUESTION) — comment-stripped; red at base",
      missing.length === 0 && finAct >= 2, { missing, finAct })
    check("X2-05d POSITIVE CONTROL — the finder refuses a desk call with no act", !callers[0][1].test(`await decideDealDesk({ userId, role, brokerageId, transactionId })`) && callers[0][1].test(`await decideDealDesk({ userId, role, brokerageId, transactionId, act: "deal" })`))
  }

  // ═══ X2-06 — sent means sent ═════════════════════════════════════════════════════════════════════════════════════════════
  section("X2-06 · aiSendShowingConfirmation / sendOpenHouseInvites — 'sent' only when the ONE dispatcher returned a message id")
  {
    const SM = await load("app/actions/ai-showing-management.ts")
    const confirm = fn(SM, "aiSendShowingConfirmation")
    check("X2-06a the showing doors load", !!confirm, SM.__err)
    const ag2 = await as(AG2, () => confirm!(SH_A1)), co = await as(CO, () => confirm!(SH_A1)), ven = await as(VEN, () => confirm!(SH_A1))
    check("X2-06b NEGATIVE (red at base) — agent 2, the compliance officer and a vendor seat cannot send agent 1's showing confirmation: refused BEFORE the model, 0 model calls, 0 sends, no communication row",
      [ag2, co, ven].every(quietRefusal) && T("showing_communications").length === 0, [ag2, co, ven].map(brief))
    fresh()
    G.__X2.mail = { success: false, error: "SIMULATED: the buyer is suppressed" }
    const refusedSend = await as(AG1, () => confirm!(SH_A1), { keepWorld: true })
    const failedRow = T("showing_communications")[0] ?? {}
    const showingAfterRefusal = T("showings").find((s) => s.id === SH_A1) ?? {}
    check("X2-06c NEGATIVE (red at base: it wrote 'sent' with NO dispatch) — when the dispatcher refuses, the door says NOT sent with the reason, the row is 'failed' with no sent_at, and the showing is NOT marked confirmed",
      refusedSend.r?.success === false && refusedSend.r?.notSent === true && /NOT sent/.test(String(refusedSend.r?.error)) && /suppressed/.test(String(refusedSend.r?.error)) && refusedSend.c.dispatch === 1
      && failedRow.status === "failed" && failedRow.sent_at == null && showingAfterRefusal.status !== "confirmed", { r: refusedSend.r, row: { s: failedRow.status, at: failedRow.sent_at }, showing: showingAfterRefusal.status, dispatch: refusedSend.c.dispatch })
    const sent = await as(AG1, () => confirm!(SH_A1))
    const sentRow = T("showing_communications")[0] ?? {}
    check("X2-06d POSITIVE — the showing's agent sends it: ONE dispatch to the buyer, a 'sent' row with sent_at, and the showing confirmed",
      sent.r?.success === true && sent.c.dispatch === 1 && sent.c.dispatchTo[0] === `client-${C_A1.slice(-2)}@example.test` && sentRow.status === "sent" && !!sentRow.sent_at && (T("showings").find((s) => s.id === SH_A1) ?? {}).status === "confirmed", { r: sent.r, row: sentRow.status, dispatch: sent.c.dispatch })

    const OH = await load("app/actions/open-house.ts")
    const invite = fn(OH, "sendOpenHouseInvites")
    check("X2-06e the open-house invitation door loads", !!invite, OH.__err)
    fresh()
    G.__X2.invite[C_SELF] = { success: true, email: { delivered: false, error: "SIMULATED: no marketing consent" } }
    const inv = await as(AG1, () => invite!(OH_A1), { keepWorld: true })
    const rows = T("open_house_invitations")
    const a1 = rows.find((r) => r.contact_id === C_A1) ?? {}, self = rows.find((r) => r.contact_id === C_SELF) ?? {}
    check("X2-06f NEGATIVE (red at base: every row was written sent_at=now with NO send) — the contact the sender refused stays 'queued' with no sent_at and is counted notSent",
      inv.r?.notSent === 1 && self.status === "queued" && self.sent_at == null && !self.message_id, { r: inv.r, self })
    check("X2-06g POSITIVE — each staged invitation goes through THE invitation sender (2 calls); the one it delivered reads 'sent' with its message id; sent = 1; the event moves to marketing",
      inv.r?.success === true && inv.r.sent === 1 && inv.c.invite === 2 && a1.status === "sent" && !!a1.sent_at && String(a1.message_id ?? "").startsWith("SIMULATED-INV") && (T("open_house_events")[0] ?? {}).status === "marketing", { r: inv.r, a1, invite: inv.c.invite })
    // X2-06i (integrator, 2026-12-08): every column the door writes EXISTS on the live table. The row carried `agent_id`, which
    // public.open_house_invitations does not have (catalog read 2026-12-08; scripts/schema-snapshot.ts), so PostgREST refused the
    // whole upsert (PGRST204) — this in-memory client accepts any column, so nothing here had noticed.
    const liveCols = new Set(SCHEMA_SNAPSHOT.open_house_invitations ?? [])
    const absentCols = (rs: Row[]): string[] => [...new Set(rs.flatMap((r) => Object.keys(r)))].filter((k) => !liveCols.has(k))
    check("X2-06i every column the invitation rows carry is a live column of open_house_invitations (red at base: agent_id)", liveCols.size > 0 && rows.length > 0 && absentCols(rows).length === 0, absentCols(rows))
    check("X2-06i POSITIVE CONTROL — the finder names a column the table does not have", absentCols([{ event_id: "e", agent_id: "a" }]).join(",") === "agent_id")
    fresh()
    G.__X2.invite[C_A1] = { success: false, error: "SIMULATED: suppressed" }; G.__X2.invite[C_SELF] = { success: false, error: "SIMULATED: suppressed" }
    const none = await as(AG1, () => invite!(OH_A1), { keepWorld: true })
    check("X2-06h NEGATIVE — when nothing was delivered the door reports failure in words, sent = 0, and the event does NOT move to marketing",
      none.r?.success === false && (none.r.sent ?? 0) === 0 && (T("open_house_events")[0] ?? {}).status === "scheduled", { r: none.r, ev: (T("open_house_events")[0] ?? {}).status })
  }

  // ═══ X2-07 — the tour book and the showing insights ══════════════════════════════════════════════════════════════════════
  section("X2-07 · getTours / getAIShowingInsights — another agent's book is the ONE reach rule's")
  {
    const SM = await load("app/actions/ai-showing-management.ts")
    const tours = fn(SM, "getTours"), insights = fn(SM, "getAIShowingInsights")
    check("X2-07a the doors load", !!tours && !!insights, SM.__err)
    const ids = (x: { r: any }): string[] => ((x.r?.tours ?? []) as Row[]).map((t) => String(t.id))
    const brkOther = await as(BRK1, () => tours!(AGA2)), brkAll = await as(BRK1, () => tours!())
    check("X2-07b NEGATIVE (red at base) — the office-1 broker naming agent 2 (office 2) is refused; with no agent named, their list holds no office-2 tour",
      refused(brkOther) && !ids(brkOther).includes(TR_A2) && !ids(brkAll).includes(TR_A2), { brkOther: brkOther.r, brkAll: ids(brkAll) })
    const brkOwn = await as(BRK1, () => tours!(AGA1)), ownerAll = await as(OWN, () => tours!()), ag1 = await as(AG1, () => tours!())
    check("X2-07c POSITIVE — the office-1 broker reads agent 1's tours (and sees them in the unnamed list); the owner sees both offices; agent 1 reads their own",
      ids(brkOwn).includes(TR_A1) && ids(brkAll).includes(TR_A1) && ids(ownerAll).includes(TR_A1) && ids(ownerAll).includes(TR_A2) && ids(ag1).join() === TR_A1, { brkOwn: ids(brkOwn), brkAll: ids(brkAll), ownerAll: ids(ownerAll), ag1: ids(ag1) })
    const ag2 = await as(AG2, () => insights!(AGA1)), brk2 = await as(BRK2, () => insights!(AGA1)), anon = await as(null, () => insights!(AGA1))
    check("X2-07d NEGATIVE (red at base) — agent 2, the office-2 broker admin and an anonymous caller read no insights on agent 1's showings: refused, 0 model calls",
      [ag2, brk2, anon].every((x) => refused(x) && x.c.model === 0), [ag2, brk2, anon].map(brief))
    const own = await as(AG1, () => insights!(AGA1)), brk1 = await as(BRK1, () => insights!(AGA1))
    check("X2-07e POSITIVE — agent 1 and their office's broker get the insights (one model call each)", own.r?.success === true && own.c.model === 1 && brk1.r?.success === true && brk1.c.model === 1, { own: brief(own), brk1: brief(brk1) })
  }

  // ═══ X2-08 — the seller portal's figures ═════════════════════════════════════════════════════════════════════════════════
  section("X2-08 · shareNetSheetToPortal — the seller's portal prints the SERVER's figures, never the browser's")
  {
    const NS = await load("app/actions/cma-presentation/net-sheet-calculator.ts")
    const share = fn(NS, "shareNetSheetToPortal")
    check("X2-08a the share door loads", !!share, NS.__err)
    const FORGED = { estimatedSalePrice: 987654, mortgagePayoff: 111111, agentCommission: 1, closingCosts: 2, estimatedNet: 876543, proceedsLabel: "Guaranteed proceeds" }
    const own = await as(AG1, () => share!({ listingId: LS_A1, contactId: C_A1, netSheetData: FORGED }))
    const msg = String((T("transparency_updates")[0] ?? {}).message ?? "")
    const meta = JSON.stringify((T("transparency_updates")[0] ?? {}).metadata ?? null)
    const forgedShown = (s: string): boolean => /987,654|876,543|111,111|Guaranteed/.test(s)
    check("X2-08b NEGATIVE (red at base) — none of the browser's figures (price, net, payoff, label) reaches the seller's message or is stored on the row; the payoff and closing costs print \"not estimated\"",
      own.r?.success === true && msg.length > 0 && !forgedShown(msg) && !forgedShown(meta) && /Closing costs: not estimated/.test(msg) && /Mortgage payoff: not estimated/.test(msg), { msg, meta: meta.slice(0, 300) })
    check("X2-08c POSITIVE — the message carries the listing's own list price and the EXECUTED agreement's flat commission, recomputed on the server",
      /\$600,000/.test(msg) && /Commission: \$12,345/.test(msg), msg)
    const noPrice = await as(AG2, () => share!({ listingId: LS_A2, contactId: C_A2, netSheetData: FORGED }))
    const msg2 = String((T("transparency_updates")[0] ?? {}).message ?? "")
    check("X2-08d NEGATIVE — a listing with no list price prints every figure \"not estimated\" (never the browser's, never $0)",
      noPrice.r?.success === true && !forgedShown(msg2) && !/\$0\b/.test(msg2) && (msg2.match(/not estimated/g) ?? []).length >= 3, msg2)
    check("X2-08 POSITIVE CONTROL — the finder recognises a browser figure", forgedShown("Based on a sale price of $987,654") && !forgedShown("Based on the list price of $600,000"))
  }

  // ═══ X2-09 — the offline payout's receipt ════════════════════════════════════════════════════════════════════════════════
  section("X2-09 · initiateVendorPayout — a payout by check / Cash App / manual record leaves ONE ledger row")
  {
    const VP = await load("app/actions/vendor-payments.ts")
    const payout = fn(VP, "initiateVendorPayout")
    check("X2-09a the payout door loads", !!payout, VP.__err)
    const brk2 = await as(BRK2, () => payout!({ vendorId: VEN1, amount: 500, method: "check" }))
    check("X2-09b NEGATIVE — the office-2 broker admin (not the vendor's sponsoring office) records nothing: refused, no payout row, no offline-payout receipt",
      refused(brk2) && T("vendor_payouts").length === 0 && ledger("vendor.payout.record_offline").length === 0, brief(brk2))
    const own = await as(OWN, () => payout!({ vendorId: VEN1, amount: 500, method: "check", note: "check #1001" }))
    const pay = T("vendor_payouts")[0] ?? {}
    const rec = ledger("vendor.payout.record_offline")
    check("X2-09c POSITIVE (red at base: no ledger row) — the owner records a check payout: one payout row, and ONE vendor.payout.record_offline ledger row keyed to that payout, settled executed",
      own.r?.success === true && T("vendor_payouts").length === 1 && rec.length === 1 && JSON.stringify(rec[0]).includes(String(pay.id)) && /executed/.test(JSON.stringify(rec[0])) && own.c.payment === 0, { r: own.r, rec: rec.map((x) => ({ a: x.action, s: x.status, o: x.outcome })) })
    const again = await as(OWN, () => payout!({ vendorId: VEN1, amount: 500, method: "check" }), { keepWorld: true })
    check("X2-09d NEGATIVE — the same earnings cannot be recorded twice: the second request is refused, still one payout row and one receipt",
      refused(again) && T("vendor_payouts").length === 1 && ledger("vendor.payout.record_offline").length === 1, brief(again))
  }

  // ═══ X2-10 — only a submitted bill is payable ════════════════════════════════════════════════════════════════════════════
  section("X2-10 · markInvoicePaid — a draft (or disputed) bill mints no payable claim")
  {
    const VP = await load("app/actions/vendor-payments.ts")
    const paid = fn(VP, "markInvoicePaid")
    check("X2-10a the door loads", !!paid, VP.__err)
    const draft = await as(OWN, () => paid!({ invoiceId: INV_DRAFT }))
    const disputed = await as(OWN, () => paid!({ invoiceId: INV_DISPUTED }))
    check("X2-10b NEGATIVE (red at base) — marking a DRAFT bill paid is refused in words: the bill stays draft and NO vendor earnings row is minted; a disputed bill likewise",
      refused(draft) && draft.w === 0 && /not been submitted/.test(String(draft.r?.error)) && refused(disputed) && disputed.w === 0 && /disputed/.test(String(disputed.r?.error)), { draft: brief(draft), disputed: brief(disputed) })
    const sub = await as(OWN, () => paid!({ invoiceId: INV_SUB }))
    const earned = T("vendor_earnings").filter((e) => e.invoice_id === INV_SUB)
    check("X2-10c POSITIVE — a SUBMITTED bill is marked paid and mints ONE available earnings row for its total",
      sub.r?.success === true && (T("vendor_invoices").find((i) => i.id === INV_SUB) ?? {}).status === "paid" && earned.length === 1 && Number(earned[0].net_amount) === 420, { r: sub.r, earned })
  }

  // ═══ X2-11 — the net-sheet validity check ════════════════════════════════════════════════════════════════════════════════
  section("X2-11 · validateListingNetSheetValidity — whose listing, before the read and the warning write")
  {
    const SD = await load("app/actions/seller-decision-governance.ts")
    const validate = fn(SD, "validateListingNetSheetValidity")
    check("X2-11a the door loads", !!validate, SD.__err)
    const expiring = { listingId: LS_A1, generatedAt: new Date(Date.now() - 25 * 86400000), validityDays: 30 }
    const ag2 = await as(AG2, () => validate!(expiring)), ven = await as(VEN, () => validate!(expiring))
    check("X2-11b NEGATIVE (red at base) — agent 2 and a vendor seat get no validity verdict on agent 1's listing and write no expiry warning",
      [ag2, ven].every((x) => refused(x) && x.w === 0 && !x.r?.data), [ag2, ven].map(brief))
    const own = await as(AG1, () => validate!(expiring))
    check("X2-11c POSITIVE — the listing's own agent gets the verdict (valid, a few days left) and the expiry warning is written",
      own.r?.success === true && own.r.data?.isValid === true && Number(own.r.data?.daysRemaining) <= 7 && own.w >= 1, brief(own))
  }

  // ═══ X2-12 — the assistant's write tools ═════════════════════════════════════════════════════════════════════════════════
  section("X2-12 · the assistant's tool-call route — a WRITE tool asks act \"deal\" at subject reach")
  {
    const TC = await load("app/api/agent-assistant/tool-call/route.ts")
    check("X2-12a the route loads", fn(TC, "POST") !== null, TC.__err)
    process.env.AGENT_ASSISTANT_TOOL_SECRET = "fixture-secret"
    const call = (conversation: string, tool: string, parameters: Row) => as(null, async () => {
      const res = await TC.POST({ headers: new Map([["x-elevenlabs-tool-secret", "fixture-secret"]]), json: async () => ({ conversation_id: conversation, tool_name: tool, parameters }) } as never)
      return routeResult(res)
    })
    const denied = (): Row | undefined => T("agent_assistant_tool_calls").find((x) => (x.tool_output as Row | null)?.governance?.stage === "subject_reach")
    const coConfirm = await call("conv-co-a", "confirm_buyer_financials", { contact_id: C_A1 })
    const coConfirmDenied = denied()
    const coReassign = await call("conv-co-a", "reassign_contact", { contact_id: C_A1, to_agent_id: AGA2 })
    const coReassignDenied = denied()
    check("X2-12b NEGATIVE (red at base) — the compliance officer's assistant calling a WRITE tool on agent 1's client (confirm a buyer's financials; reassign the contact) is denied AT SUBJECT REACH, the denial audited, the contact untouched",
      !!coConfirmDenied && !!coReassignDenied && (T("contacts").find((c) => c.id === C_A1) ?? {}).agent_id === AGA1, { coConfirm: coConfirm.r?.body, coReassign: coReassign.r?.body })
    const coRead = await call("conv-co-a", "get_contact_details", { contact_id: C_A1 })
    const coReadDenied = denied()
    const agConfirm = await call("conv-a1", "confirm_buyer_financials", { contact_id: C_A1 })
    const agConfirmDenied = denied()
    check("X2-12c POSITIVE — the compliance officer's READ tool on the same client passes subject reach (the review reach); agent 1's own write tool on their client is not denied at subject reach",
      !coReadDenied && coRead.r?.body?.result?.contact_id === C_A1 && !agConfirmDenied, { coRead: coRead.r?.body, agConfirm: agConfirm.r?.body })
    const rc = code("app/api/agent-assistant/tool-call/route.ts")
    const actFromTool = (s: string): boolean => { const i = s.indexOf("async function preflightSubjectReach"); return i >= 0 && /riskClassForTool\(toolName\)\s*===\s*"READ"\s*\?\s*"review"\s*:\s*"deal"/.test(s.slice(i, i + 4000)) }
    check("X2-12d the preflight's act comes from the tool's own risk class (comment-stripped; red at base)", actFromTool(rc))
    check("X2-12d POSITIVE CONTROL — the finder needs the derivation inside the preflight", !actFromTool(`async function preflightSubjectReach(){ const act = "review" }`) && actFromTool(`async function preflightSubjectReach(){ const act = riskClassForTool(toolName) === "READ" ? "review" : "deal" }`))

    // X2-12e — the DOCUMENT → DEAL branch (a packet attached to a deal only) asks the same act: review → `read`, write → `assist`.
    // The seats that reach this branch holding `read` without `assist` are the people on a CLOSED deal (the deal desk's own rule:
    // assist is for a live deal) — the compliance officer's review reach is stopped earlier by the persona gate for this tool.
    const fieldsOf = (docId: string): unknown => JSON.stringify((T("documents").find((d) => d.id === docId) as Row | undefined)?.content ?? null)
    const closedBefore = fieldsOf(DOC_CL)
    const agClosedFill = await call("conv-a1", "fill_form_field", { document_id: DOC_CL, field_name: "earnest_money", value: "5000" })
    const agClosedFillDenied = denied()
    check("X2-12e NEGATIVE (red at base) — agent 1 filling a field on a packet attached ONLY to their CLOSED deal is denied AT SUBJECT REACH in words (they read the deal; nobody works a closed deal), the denial audited, the packet untouched",
      !!agClosedFillDenied && /review that document's deal/.test(JSON.stringify(agClosedFillDenied?.tool_output ?? agClosedFill.r?.body ?? "")) && fieldsOf(DOC_CL) === closedBefore, { agClosedFill: agClosedFill.r?.body })
    const coFill = await call("conv-co-a", "fill_form_field", { document_id: DOC_DL, field_name: "earnest_money", value: "5000" })
    check("X2-12e NEGATIVE — the compliance officer's assistant filling the live deal's packet is refused (by the persona gate first), the packet untouched",
      !!coFill.r?.body?.result?.error || !!coFill.r?.body?.error, { coFill: coFill.r?.body })
    const coFormRead = await call("conv-co-a", "read_form_status", { document_id: DOC_DL })
    const coFormReadDenied = denied()
    const agFill = await call("conv-a1", "fill_form_field", { document_id: DOC_DL, field_name: "earnest_money", value: "5000" })
    const agFillDenied = denied()
    check("X2-12e POSITIVE — the compliance officer's READ tool on the live deal's packet passes subject reach; agent 1, who leads the LIVE deal, is not denied at subject reach when filling it",
      !coFormReadDenied && !agFillDenied, { coFormRead: coFormRead.r?.body, agFill: agFill.r?.body })
    const docBranchActAware = (s: string): boolean => { const i = s.indexOf("for (const id of documentIds)"); return i >= 0 && /act === "review" \? deal\.access\.capabilities\.read : deal\.access\.capabilities\.assist/.test(s.slice(i, i + 2500)) }
    check("X2-12f the document → deal branch picks the capability from the act (comment-stripped)", docBranchActAware(rc))
    check("X2-12f POSITIVE CONTROL — the finder fails on the read-only form", !docBranchActAware(`for (const id of documentIds) { r = deal.ok && deal.access.capabilities.read ? { ok: true } : no }`))
  }

  // ═══ X2-13 — the brokerage GCI total says what is not in it ═══════════════════════════════════════════════════════════════
  section("X2-13 · getBrokerageStats — the total stays recorded commissions only, and the closed deals with none are counted in words")
  {
    const AG = await load("app/actions/agents.ts")
    const stats = fn(AG, "getBrokerageStats")
    check("X2-13a the door loads", !!stats, AG.__err)
    const LEAK = await load("lib/finance/commission-leak-policy.ts")
    const sentence = fn(LEAK, "closedWithoutCommissionNote") as unknown as ((n: unknown) => string | null) | null
    const two = sentence ? sentence(2) : null
    const own = await as(OWN, () => stats!())
    check("X2-13b POSITIVE (red at base) — the owner's total is the RECORDED commission only ($9,000: never a price × rate for the two unrecorded deals), and the door counts the 2 closed deals of this tenant and month with no commission recorded, worded by lane 159C's ONE sentence",
      own.r?.monthlyGCI === 9000 && own.r?.closedWithoutCommission === 2 && !!two && own.r?.closedWithoutCommissionNote === two && /2 closed deals have no commission recorded/.test(String(own.r?.closedWithoutCommissionNote)), { r: own.r, two })
    check("X2-13c NEGATIVE — the other tenant's closed deal and last year's are NOT counted (the count is exactly 2, not 3 or 4); nothing written",
      own.r?.closedWithoutCommission === 2 && own.w === 0, { count: own.r?.closedWithoutCommission, w: own.w })
    fresh()
    for (const dl of [DL_C2, DL_C3]) (G.__X2.mem as MemClient).tables.agent_commissions.push({ id: id("5", 20 + Number(dl.slice(-1))), brokerage_id: BA, transaction_id: dl, gross_commission: 1000, close_date: TODAY, status: "pending" })
    const all = await as(OWN, () => stats!(), { keepWorld: true })
    check("X2-13d NEGATIVE — when every closed deal has a commission recorded there is nothing to say: count 0, no sentence (and the total is the recorded $11,000)",
      all.r?.closedWithoutCommission === 0 && all.r?.closedWithoutCommissionNote === null && all.r?.monthlyGCI === 11000, all.r)
    G.__X2.mem = memSupabase(seed(), { uuidIds: true, refuse: { transactions: "permission denied for table transactions" } })
    const blind = await as(OWN, () => stats!(), { keepWorld: true })
    check("X2-13e NEGATIVE (fail closed) — an unreadable deals table never reads as \"none missing\": the count is null, no sentence, and the read is named degraded",
      blind.r?.closedWithoutCommission === null && blind.r?.closedWithoutCommissionNote === null && (blind.r?.degraded ?? []).includes("closedWithoutCommission"), blind.r)
    const ac = code("app/actions/agents.ts")
    const secondSentence = (s: string): boolean => /no commission recorded/.test(s)
    check("X2-13f ONE SENTENCE — app/actions/agents.ts writes no copy of the wording; it calls the survivor (comment-stripped)",
      ac.length > 0 && !secondSentence(ac) && /commission-leak-policy/.test(ac) && /closedWithoutCommissionNote/.test(ac))
    check("X2-13f POSITIVE CONTROL — the finder recognises a copied sentence", secondSentence("`${n} closed deals have no commission recorded`"))
    const page = code("app/dashboard/brokerage/page.tsx")
    check("X2-13g the brokerage page shows the sentence beside the GCI total (comment-stripped)", /brokerageStats\.closedWithoutCommissionNote/.test(page))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log(`WAVE159_X2_FAIL — ${fails.slice(0, 14).join(" | ")}`)
  else console.log("WAVE159_X2_PASS")
  console.log(`BLIND SPOTS: in-memory database (no row security, CHECK, FK, trigger or generated column) — SIMULATED; no live readback; every
  model, mailer, invitation, payment and voice seam is a counted stub (a positive proves the door REACHES the seam and records what the
  seam answered, not what a provider would answer); the showing's embeds ride on the row (the in-memory client ignores PostgREST embeds),
  so the users(...) embed the door selects — showings.agent_id references agents, not users (OPEN) — is not exercised; X2-05's converted
  callers are held by stripped source plus the desk itself, not driven one by one; X2-04's twelve kernel write commands are held by the
  gate (driven) plus stripped source, not driven one by one; the tool-call route's document→deal branch is not act-aware (OPEN) and is not
  driven; act-as (impersonation) grants are not driven here; the import budget is measured by test:proxy-graph-budget, not here.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
