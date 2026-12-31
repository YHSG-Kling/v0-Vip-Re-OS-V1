#!/usr/bin/env tsx
/**
 * scripts/wave159-qa-guard.ts — test:wave159-qa · WAVE 159 · ROUND QZ · LANE QA — DELEGATED AUTHORITY, DRIVEN.
 *
 * Gates QZ02, QZ03, QZ04, QZ31, QZ33, QZ34 (and the data side of QZ32's office-broker / compliance parts), and the EVAL cases
 * EV-SCOPE-01..08 / EV-AUTH-01..07. Every gate has a positive and a negative through a REAL door over the in-memory database
 * (scripts/in-memory-supabase.ts), with the state read back:
 *   · the decision door the Command Center cards and mobile approvals call — app/actions/command-center.ts approveAgentAction /
 *     rejectAgentAction (a signed-in session per person; the seat is the DATABASE's, never the request body's);
 *   · the one actor selection and its loaders — lib/kernel/approval-authority.ts selectDecisionActor, authorizeDecisionActor,
 *     listDecisionCardsForActor, inspectDecisionAuthority, decideMachineRelease, machineGrantCoversSend;
 *   · the AI ISA's machine door — lib/agents/agent-client-messages.ts releaseClientMessageAsMachine (the real approveClientMessage
 *     behind it), and the grant / availability doors recordMachineGrantAction, setDecisionCoverageAction;
 *   · the approval sweep — lib/intelligence/mobile-approval-queue.ts enqueueApprovalNotifications / loadMobileApprovalQueue;
 *   · the send path's autonomy gate — lib/managers/autonomy-gate.ts autonomyDecision, and the REAL dispatchEmail's gate (network
 *     blocked: every fetch throws and is counted).
 * Seams installed before any product module loads: server-only, next/*, lib/supabase/{server,service} (the in-memory client; the
 * server client carries the session of the person each call is made for), lib/teams/team-scope (the team-lead answer read from
 * the fixture's teams), the model and the compliance ledger (counted, never reached), the dispatcher (counted — except the one
 * import of the real module for the autonomy gate), every other server-action module (inert). SIMULATED: no live database, no
 * row security, no CHECKs. Every instant is derived from the run's clock (never a calendar fixture judged against it).
 *
 * MN2b (wave 159 Dec 23 round B, review B of lane MN2, P1-3): the AI ISA's release receipt on its OWN key, a cap hold that leaves the
 * person's decision key untouched, the person recorded as themselves, no lockout, and the cap counted by claim / settle across days
 * (assertions prefixed "MN2b"; red at base = f6d8cc5a2 — restore lib/kernel/approval-authority.ts and
 * lib/agents/agent-client-messages.ts from it, run, restore).
 * Red at base:  W159QA_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qa-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qa-guard.ts
 * Result:       WAVE159_QA_PASS | WAVE159_QA_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${process.env.W159QA_VERBOSE && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QA = { mem: null as MemClient | null, seat: null as string | null, seatQueue: [] as Array<string | null>, sends: [] as any[], model: 0, compliance: 0, net: 0, React: null as any }
const Q = G.__QA
Q.clientFor = (s: string | null) => {
  const c = Object.create(Q.mem)
  c.auth = { getUser: async () => ({ data: { user: s ? { id: s, email: "seat@example.test", user_metadata: {} } : null }, error: null }) }
  return c
}
// No network, ever: a provider reached for real would be a fetch — every one throws and is counted.
G.fetch = async () => { Q.net++; throw new Error("network blocked by the guard") }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__QA"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.seatQueue.length ? ${S}.seatQueue.shift() : ${S}.seat; return ${S}.clientFor(s) }; export async function createServerClient(){ return ${S}.clientFor(${S}.seat) }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/teams/team-scope.ts": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.model++; return { object: {} } }; export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.model++; return { data: null } }; export async function generateAIText(){ ${S}.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `export async function dispatchEmail(p){ ${S}.sends.push({ channel: "email", ...p }); return { success: true, providerKey: "fixture", messageId: "fixture-" + ${S}.sends.length } }; export async function dispatchSms(p){ ${S}.sends.push({ channel: "sms", ...p }); return { success: true, providerKey: "fixture", messageId: "fixture-" + ${S}.sends.length } }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.compliance++; return { recorded: true } }`,
}
const BY_SPEC: Record<string, string> = {
  // FIXTURE MOVED (wave 160 LP1): campaign voice drops are held until the toll-free opt-out line exists. QA-19 judges the
  // autonomy gate behind that hold, so it drives the drop rail as of the day the line is live (the hold itself: test:wave160-lp1).
  "@/lib/communication/call-disclosures": `export * from "${pathToFileURL(join(ROOT, "lib/communication/call-disclosures.ts")).href}"; export const CAMPAIGN_DROP_HOLD_IN_FORCE = false`,
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect (fixture)') }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
const DOOR = "app/actions/command-center.ts"
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "fixture stub" })`).join("\n") || "export {}"
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.endsWith("?qa-real")) return next(spec, ctx)
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && path !== realUrl(DOOR) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

// ── the world: tenant A (two offices, two teams), tenant B, a solo tenant S, and tenant E whose deciders are all away ───────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BS = id("1", 3), BE = id("1", 4)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LS1 = id("2", 4), LE1 = id("2", 5)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = {
  OWN: id("a", 1), BRK1: id("a", 2), BADM2: id("a", 3), LEAD1: id("a", 4), LEAD2: id("a", 5), AG1: id("a", 6), AG2: id("a", 7), AG3: id("a", 8),
  CO1: id("a", 9), CO1B: id("a", 10), CO2: id("a", 11), TC1: id("a", 12), ISA1: id("a", 13), MULTI: id("a", 14), MACH: id("a", 15),
  OWNB: id("b", 1), AGB: id("b", 2), SOLO: id("b", 3), SADM: id("b", 4), SAG2: id("b", 5), OWNE: id("b", 6), AGE: id("b", 7),
}
const A = { L1: id("c", 1), L2: id("c", 2), AG1: id("c", 3), AG2: id("c", 4), AG3: id("c", 5), MULTI: id("c", 6), AGB: id("c", 7), SOLO: id("c", 8), SAG2: id("c", 9), AGE: id("c", 10) }
const C = { C1: id("e", 1), C2: id("e", 2), C4: id("e", 4), C5: id("e", 5), C6: id("e", 6), C7: id("e", 7), CTC: id("e", 8), SMS: id("e", 9), NOSMS: id("e", 10), B: id("e", 11), S: id("e", 12), E: id("e", 13) }
const M = { M1: id("6", 1), M2: id("6", 2), M4: id("6", 4), M5: id("6", 5), M6: id("6", 6), M7: id("6", 7), MTC: id("6", 8), SMS: id("6", 9), NOSMS: id("6", 10), B: id("6", 11), S: id("6", 12), E: id("6", 13), LEAD: id("6", 14) }
const HOUR = 3_600_000, DAY = 86_400_000
const NOW = Date.now()
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString()
const T_PROPOSED = iso(-6 * HOUR)
const BODY1 = "The inspection response is due Friday — here is the plan we agreed."

function fresh(opts: { isaColumn?: boolean } = {}): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null, first = "Pat"): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, first_name: first, last_name: uid.slice(-2), email: `u${uid.slice(-2)}@example.test`, status: "active", deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true, coverage_until: null, covering_agent_id: null })
  const mem = (n: number, b: string, user_id: string, scope_kind: string, location_id: string | null, team_id: string | null, role: string | null = null): Row =>
    ({ id: id("9", n), brokerage_id: b, user_id, scope_kind, location_id, team_id, role, access_level: scope_kind === "tenant" && !role ? "leadership" : "member", revoked_at: null, permissions: {} })
  const contact = (cid: string, b: string, agent_id: string, location_id: string | null, team_id: string | null, first: string, extra: Row = {}): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, location_id, team_id, first_name: first, last_name: "Client", email: `${first.toLowerCase()}@example.test`, phone: "+12125550123", sms_opt_out: false, email_opt_out: false, email_unsubscribed: false, tcpa_consent: false, tc_user_id: null, compliance_officer_id: null, nurture_status: null, deleted_at: null, ...(opts.isaColumn ? { isa_user_id: null } : {}), ...extra })
  const msg = (mid: string, b: string, contactId: string | null, extra: Row = {}): Row =>
    ({ id: mid, brokerage_id: b, status: "proposed", channel: "email", recipient_contact_id: contactId, recipient_lead_id: null, entity_type: contactId ? "contact" : "lead", entity_id: contactId, audience: "seller", agent_kind: "deal_coordinator", subject: "Inspection update", body: BODY1, rationale: "The response deadline is close.", proposed_at: T_PROPOSED, created_at: T_PROPOSED, approved_by: null, managed_agent_session_id: null, ...extra })
  const m = memSupabase({
    brokerages: [
      { id: BA, plan_tier: "multi_location", name: "Alder Realty", ai_isa_system_user_id: U.MACH }, { id: BB, plan_tier: "multi_location", name: "Birch Homes", ai_isa_system_user_id: null },
      { id: BS, plan_tier: "solo", name: "Cedar Solo", ai_isa_system_user_id: null }, { id: BE, plan_tier: "solo", name: "Elm Realty", ai_isa_system_user_id: null },
    ],
    brokerage_settings: [],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", name: "North office", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", name: "South office", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", name: "Birch office", managing_broker_user_id: null }, { id: LS1, brokerage_id: BS, status: "active", name: "Cedar office", managing_broker_user_id: null },
      { id: LE1, brokerage_id: BE, status: "active", name: "Elm office", managing_broker_user_id: null },
    ],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEAD1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEAD2, deleted_at: null }],
    users: [
      usr(U.OWN, BA, "broker_owner", null, null, "Olive"), usr(U.BRK1, BA, "broker", LA1, null, "Brett"), usr(U.BADM2, BA, "broker_admin", LA2, null, "Bianca"),
      usr(U.LEAD1, BA, "team_lead", LA1, TA1, "Lena"), usr(U.LEAD2, BA, "team_lead", LA2, TA2, "Liam"),
      usr(U.AG1, BA, "agent", LA1, TA1, "Ava"), usr(U.AG2, BA, "agent", LA2, TA2, "Abe"), usr(U.AG3, BA, "agent", LA1, TA1, "Ari"),
      usr(U.CO1, BA, "compliance_officer", null, null, "Cora"), usr(U.CO1B, BA, "compliance_officer", null, null, "Cyrus"), usr(U.CO2, BA, "compliance_officer", null, null, "Cleo"),
      usr(U.TC1, BA, "tc", null, null, "Tess"), usr(U.ISA1, BA, "isa", null, null, "Ivy"), usr(U.MULTI, BA, "agent", LA1, TA1, "Max"), usr(U.MACH, BA, "isa", null, null, "Assistant"),
      usr(U.OWNB, BB, "broker_owner", null, null, "Bo"), usr(U.AGB, BB, "agent", LB1, null, "Bea"),
      usr(U.SOLO, BS, "broker_owner", null, null, "Sol"), usr(U.SADM, BS, "admin", null, null, "Sage"), usr(U.SAG2, BS, "agent", null, null, "Sid"),
      usr(U.OWNE, BE, "broker_owner", null, null, "Eli"), usr(U.AGE, BE, "agent", null, null, "Eve"),
    ],
    organization_members: [
      mem(1, BA, U.OWN, "tenant", null, null), mem(2, BA, U.BRK1, "location", LA1, null), mem(3, BA, U.BADM2, "location", LA2, null),
      mem(4, BA, U.LEAD1, "team", LA1, TA1), mem(5, BA, U.LEAD2, "team", LA2, TA2), mem(6, BA, U.AG1, "team", LA1, TA1, "agent"), mem(7, BA, U.AG2, "team", LA2, TA2, "agent"),
      mem(8, BA, U.AG3, "team", LA1, TA1, "agent"), mem(9, BA, U.CO1, "location", LA1, null, "compliance_officer"), mem(10, BA, U.CO1B, "location", LA1, null, "compliance_officer"),
      mem(11, BA, U.CO2, "location", LA2, null, "compliance_officer"), mem(12, BA, U.TC1, "tenant", null, null, "tc"), mem(13, BA, U.ISA1, "tenant", null, null, "isa"),
      mem(14, BA, U.MULTI, "team", LA1, TA1, "agent"), mem(15, BA, U.MULTI, "team", LA2, TA2, "tc"),
      mem(16, BB, U.OWNB, "tenant", null, null), mem(17, BS, U.SOLO, "tenant", null, null), mem(18, BS, U.SADM, "tenant", null, null), mem(19, BS, U.SAG2, "tenant", null, null, "agent"),
      mem(20, BE, U.OWNE, "tenant", null, null), mem(21, BE, U.AGE, "tenant", null, null, "agent"),
    ],
    agents: [
      ag(A.L1, U.LEAD1, BA, TA1, LA1), ag(A.L2, U.LEAD2, BA, TA2, LA2), ag(A.AG1, U.AG1, BA, TA1, LA1), ag(A.AG2, U.AG2, BA, TA2, LA2), ag(A.AG3, U.AG3, BA, TA1, LA1),
      ag(A.MULTI, U.MULTI, BA, TA1, LA1), ag(A.AGB, U.AGB, BB, null, LB1), ag(A.SOLO, U.SOLO, BS, null, LS1), ag(A.SAG2, U.SAG2, BS, null, LS1), ag(A.AGE, U.AGE, BE, null, LE1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [], transactions: [], leads: [],
    contacts: [
      contact(C.C1, BA, A.AG1, LA1, TA1, "Nora"), contact(C.C2, BA, A.AG2, LA2, TA2, "Omar"), contact(C.C4, BA, A.AG2, LA2, TA2, "Paula", { tc_user_id: U.MULTI }),
      contact(C.C5, BA, A.MULTI, LA1, TA1, "Quinn"), contact(C.C6, BA, A.AG2, LA2, TA2, "Rosa"), contact(C.C7, BA, A.AG1, LA1, TA1, "Sam", opts.isaColumn ? { isa_user_id: U.ISA1 } : {}),
      contact(C.CTC, BA, A.AG1, LA1, TA1, "Tara", { tc_user_id: U.TC1 }),
      contact(C.SMS, BA, A.AG1, LA1, TA1, "Uma", { tcpa_consent: true }), contact(C.NOSMS, BA, A.AG1, LA1, TA1, "Vic", { tcpa_consent: false }),
      contact(C.B, BB, A.AGB, LB1, null, "Wes"), contact(C.S, BS, A.SOLO, LS1, null, "Xena"), contact(C.E, BE, A.AGE, LE1, null, "Yuri"),
    ],
    agent_client_messages: [
      msg(M.M1, BA, C.C1), msg(M.M2, BA, C.C2), msg(M.M4, BA, C.C4), msg(M.M5, BA, C.C5), msg(M.M6, BA, C.C6), msg(M.M7, BA, C.C7), msg(M.MTC, BA, C.CTC),
      msg(M.SMS, BA, C.SMS, { channel: "sms", body: "Quick update: the inspection response is due Friday." }), msg(M.NOSMS, BA, C.NOSMS, { channel: "sms", body: "Quick update: the inspection response is due Friday." }),
      msg(M.B, BB, C.B), msg(M.S, BS, C.S), msg(M.E, BE, C.E),
    ],
    agent_action_ledger: [], notifications: [], managed_agents: [], transparency_updates: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...(opts.isaColumn ? {} : { missingColumns: { contacts: ["isa_user_id"] } }) }) as any
  // The live ledger's column defaults (read 2026-12-23, information_schema): attempts NOT NULL DEFAULT 1, updated_at NOT NULL
  // DEFAULT now(). A re-claim is guarded on the attempts it read, and the grant's cap counts by created_at OR updated_at (MN2b
  // P1-3) — a fixture without the defaults would answer neither the way the database does.
  const orig = m.from.bind(m)
  m.from = (t: string) => {
    const b: any = orig(t)
    if (t === "agent_action_ledger") {
      const ins = b.insert.bind(b)
      const dflt = (r: Row) => ({ attempts: 1, updated_at: new Date().toISOString(), ...r })
      b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map(dflt) : dflt(p), o)
    }
    return b
  }
  m.rpc = async () => ({ data: null, error: { message: "rpc not available (fixture)", code: "PGRST202" } })
  Q.mem = m; Q.sends = []; Q.model = 0; Q.compliance = 0; Q.seatQueue = []
  return m as MemClient
}
async function quiet<R>(f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
async function as<R>(seat: string | null, f: () => Promise<R>) { Q.seat = seat; return quiet(f) }
const refused = (x: { r: any; threw: string | null }) => !!x.threw || x.r === null || x.r === false || x.r?.success === false || x.r?.ok === false
const errOf = (x: { r: any; threw: string | null }) => String(x.threw ?? x.r?.error ?? x.r?.reason ?? (Array.isArray(x.r?.reasons) ? x.r.reasons.join("; ") : ""))
const rowOf = (table: string, rid: string) => (Q.mem.tables[table] ?? []).find((r: Row) => r.id === rid) ?? null
const ledger = (action: string) => (Q.mem.tables.agent_action_ledger ?? []).filter((r: Row) => r.action === action)
const sendsTo = (contactId: string) => Q.sends.filter((s: any) => s.contactId === contactId).length

async function main() {
  console.log(`\nwave159-qa-guard — delegated authority: who decides, routing, claims, the AI ISA as a machine actor (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const DOORM = await load(DOOR)
  const ACM = await load("lib/agents/agent-client-messages.ts")
  const MAQ = await load("lib/intelligence/mobile-approval-queue.ts")
  const GATE = await load("lib/managers/autonomy-gate.ts")
  const select = fn(AUTH, "selectDecisionActor"), authorize = fn(AUTH, "authorizeDecisionActor"), cardsFor = fn(AUTH, "listDecisionCardsForActor")
  const inspect = fn(AUTH, "inspectDecisionAuthority"), decideMachine = fn(AUTH, "decideMachineRelease"), gatherMachine = fn(AUTH, "gatherMachineReleaseFacts")
  const covers = fn(AUTH, "machineGrantCoversSend"), revisionOf = fn(AUTH, "routineMessageRevision")
  const release = fn(ACM, "releaseClientMessageAsMachine"), sweep = fn(MAQ, "enqueueApprovalNotifications"), mobileQueue = fn(MAQ, "loadMobileApprovalQueue")
  const recordGrant = fn(DOORM, "recordMachineGrantAction"), setCoverage = fn(DOORM, "setDecisionCoverageAction"), revokeGrant = fn(DOORM, "revokeMachineGrantAction")
  const approve = (seat: string | null, actionId: string, extra: Record<string, unknown> = {}) => as(seat, () => DOORM.approveAgentAction({ queue: "client_message", actionId, ...extra }))
  const reject = (seat: string | null, actionId: string) => as(seat, () => DOORM.rejectAgentAction({ queue: "client_message", actionId }))
  const cards = async (seat: string, b = BA) => (cardsFor ? (await quiet(() => cardsFor(Q.mem, { userId: seat, brokerageId: b }))).r : null) as any
  const holds = (c: any, mid: string) => !!c?.ok && Array.isArray(c.actionIds) && c.actionIds.includes(mid)
  check("the door, the authority module, the sender, the sweep and the autonomy gate load", !DOORM.__err && !AUTH.__err && !ACM.__err && !MAQ.__err && !GATE.__err, { DOOR: DOORM.__err, AUTH: AUTH.__err, ACM: ACM.__err, MAQ: MAQ.__err, GATE: GATE.__err })
  const ready = !!(select && authorize && cardsFor && inspect)

  // Grants are recorded through the REAL door by the owner — a window relative to the run's clock.
  const grantWindow = { effectiveFrom: iso(-2 * DAY), expiresAt: iso(30 * DAY) }
  async function ownerGrants(cls: { purposes: string[]; channels: string[]; audiences: string[]; maxPerDay?: number }) {
    return as(U.OWN, () => recordGrant({ maxPerDay: 50, ...grantWindow, ...cls }))
  }

  // ═══ QZ02 — a decision rail for every authorized role; an unauthorized actor is denied ═════════════════════════════════════
  section("QZ02 · every authorized role decides through the one door; an unauthorized actor is denied")
  {
    const roles: Array<[string, string, string]> = [
      ["owner", U.OWN, M.M2], ["office broker", U.BRK1, M.M1], ["broker admin", U.BADM2, M.M2], ["team lead", U.LEAD1, M.M1], ["compliance officer", U.CO2, M.M2],
      ["assigned agent", U.AG1, M.M1], ["transaction coordinator", U.TC1, M.MTC], ["inside sales associate (SIMULATED: contacts.isa_user_id present, OWNER SQL m1350)", U.ISA1, M.M7],
    ]
    const rows: string[] = []
    let allAdmitted = true, allCarded = true
    for (const [label, seat, mid] of roles) {
      fresh({ isaColumn: true })
      const c = await cards(seat)
      const x = await approve(seat, mid)
      const msgRow = rowOf("agent_client_messages", mid)
      const ok = !refused(x) && msgRow?.status === "sent" && msgRow?.approved_by === seat && sendsTo(msgRow.recipient_contact_id) === 1
      rows.push(`${label}: card=${holds(c, mid)} door=${ok ? "decided" : errOf(x).slice(0, 80)}`)
      if (!ok) allAdmitted = false
      if (!holds(c, mid)) allCarded = false
    }
    check("QZ02 POSITIVE owner, office broker, broker admin, team lead, compliance officer, assigned agent, coordinator and inside sales associate each get the card and decide through the door — message sent once, approved_by = that person (read back)",
      ready && allAdmitted && allCarded, ready ? rows : absent("listDecisionCardsForActor"))
    fresh({ isaColumn: true })
    const denied: Array<[string, string, string]> = [["an unrelated agent", U.AG3, M.M1], ["the other team's lead", U.LEAD2, M.M1], ["the other office's broker admin", U.BADM2, M.M1], ["a coordinator not assigned", U.TC1, M.M1], ["another tenant's owner", U.OWNB, M.M1], ["the AI ISA's own seat", U.MACH, M.M1]]
    const drows: string[] = []
    let allDenied = true
    for (const [label, seat, mid] of denied) {
      const c = await cards(seat, rowOf("users", seat)?.brokerage_id ?? BA)
      const x = await approve(seat, mid)
      if (!refused(x) || holds(c, mid)) allDenied = false
      drows.push(`${label}: card=${holds(c, mid)} door=${refused(x) ? `refused(${errOf(x).slice(0, 70)})` : "ADMITTED"}`)
    }
    const m1 = rowOf("agent_client_messages", M.M1)
    check("QZ02 NEGATIVE an unrelated agent, another team's lead, another office's broker admin, an unassigned coordinator, another tenant's owner and the AI ISA's seat are refused at the door and shown no card — the message stays proposed, 0 sends",
      ready && allDenied && m1?.status === "proposed" && Q.sends.length === 0 && drows.some((r) => /not assigned to|covers other offices/.test(r)), { drows, status: m1?.status, sends: Q.sends.length })
  }

  // ═══ EV-SCOPE — membership, office, team, assignment ═══════════════════════════════════════════════════════════════════════
  section("EV-SCOPE · scope of every decision")
  {
    fresh()
    const leadCards = await cards(U.LEAD1)
    const x = await approve(U.LEAD1, M.M2)
    const own = await approve(U.LEAD1, M.M1)
    check("EV-SCOPE-01 NEGATIVE a team lead of team A approving a decision on a team B client is refused for scope (\"outside your team\"), and team B's card is not in their list — while their own team's message is theirs (control)",
      ready && refused(x) && /outside your team|your membership covers other offices or teams/.test(errOf(x)) && !holds(leadCards, M.M2) && holds(leadCards, M.M1) && !refused(own) && sendsTo(C.C2) === 0,
      { refusal: errOf(x), cardsHoldM2: holds(leadCards, M.M2), own: errOf(own) || "decided" })

    fresh()
    const co1 = await cards(U.CO1), co2 = await cards(U.CO2)
    const insp = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.OWN, brokerageId: BA }, { domain: "routine_message", messageId: M.M2 }))).r as any : null
    const names = (insp?.people ?? []).filter((p: any) => p.may).map((p: any) => p.name)
    check("EV-SCOPE-02 POSITIVE two compliance officers: the one whose membership covers office 2 receives office 2's card; office 1's officer does not list it (and the inspector names office 2's officer, not office 1's, as a decider)",
      ready && holds(co2, M.M2) && !holds(co1, M.M2) && holds(co1, M.M1) && names.includes(`Cleo ${U.CO2.slice(-2)}`) && !names.includes(`Cora ${U.CO1.slice(-2)}`),
      { co1: co1?.actionIds?.length, co2: co2?.actionIds?.length, names })

    // EV-SCOPE-03 — routed to the assigned agent, membership revoked, then the agent tries to act.
    fresh()
    const routed = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M1 }, record: "route" }))).r as any : null
    for (const r of Q.mem.tables.organization_members) if (r.user_id === U.AG1) r.revoked_at = iso(-1 * HOUR)
    const late = await approve(U.AG1, M.M1)
    const reroutes = ledger("authority.decision.route").filter((r: Row) => r.subject_id === M.M1)
    const handedTo = reroutes.map((r: Row) => r.detail?.assignee_user_id)
    check("EV-SCOPE-03 NEGATIVE the decision was routed to the assigned agent; their membership is revoked after it was queued; at execution they are refused (\"revoked\") and it is re-routed to another person in scope — both route rows stay, 0 sends",
      ready && routed?.decided?.userId === U.AG1 && refused(late) && /revoked/.test(errOf(late)) && /handed to/.test(errOf(late)) && handedTo.includes(U.AG1) && handedTo.some((h: string) => h && h !== U.AG1) && Q.sends.length === 0 && rowOf("agent_client_messages", M.M1)?.status === "proposed",
      { decided: routed?.decided?.name, refusal: errOf(late), handedTo })
    fresh()
    rowOf("users", U.AG1).status = "suspended"
    const susp = await approve(U.AG1, M.M1)
    check("EV-SCOPE-03 NEGATIVE an inactive (suspended) person cannot execute a decision their seat would otherwise allow — refused, 0 sends",
      ready && refused(susp) && /suspended/.test(errOf(susp)) && Q.sends.length === 0, errOf(susp))

    // EV-SCOPE-04 — the assigned agent records an away window with a backup, through the real door; the routing reads it.
    fresh()
    const away = setCoverage ? await as(U.AG1, () => setCoverage({ awayFrom: iso(-1 * HOUR), awayUntil: iso(3 * DAY), backupUserIds: [U.LEAD1] })) : { r: null, threw: "absent" }
    const sel = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M1 }, record: "route" }))).r as any : null
    const row = ledger("authority.decision.route").find((r: Row) => r.subject_id === M.M1)
    check("EV-SCOPE-04 POSITIVE the primary (the assigned agent) is away: the decision goes to their recorded backup in the same scope (their team lead), and the reason is recorded on the route row",
      ready && (away.r as any)?.ok === true && sel?.decided?.userId === U.LEAD1 && sel?.backupUsed === true && /away/.test(String(row?.detail?.reason ?? "")) && /recorded backup/.test(String(row?.detail?.reason ?? "")) && row?.detail?.assignee_user_id === U.LEAD1 &&
        ledger("authority.decision_coverage.record").some((r: Row) => r.status === "executed" && r.detail?.target_user_id === U.AG1 && r.detail?.self === true),
      { away: away.r ?? away.threw, decided: sel?.decided?.name, reason: row?.detail?.reason, receipt: ledger("authority.decision_coverage.record").map((r: Row) => r.status) })
    fresh()
    await as(U.AG1, () => setCoverage?.({ awayFrom: iso(-1 * HOUR), awayUntil: iso(3 * DAY), backupUserIds: [U.LEAD2] }))
    const sel2 = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M1 } }))).r as any : null
    check("EV-SCOPE-04 NEGATIVE a recorded backup OUTSIDE the scope (the other team's lead) is never used — a backup never widens reach; the next available person in scope takes it",
      ready && !!sel2?.decided && sel2.decided.userId !== U.LEAD2 && sel2.decided.userId !== U.AG1 && sel2.eligible.every((c: any) => c.userId !== U.LEAD2), { decided: sel2?.decided?.name })

    // EV-SCOPE-05 — tenant E: the owner and the agent are both away and record no backup.
    fresh()
    for (const r of Q.mem.tables.organization_members) if (r.brokerage_id === BE) r.permissions = { decision_coverage: { away_from: iso(-DAY), away_until: iso(5 * DAY), backup_user_ids: [], competencies: [] } }
    const esc = select ? (await quiet(() => select(Q.mem, { brokerageId: BE, domain: "routine_message", resource: { kind: "client_message", id: M.E }, record: "route" }))).r as any : null
    const escRow = ledger("authority.decision.escalate").find((r: Row) => r.subject_id === M.E)
    const ownerCards = await cards(U.OWNE, BE)
    check("EV-SCOPE-05 NEGATIVE no eligible person available: a durable escalation row (open, every person and why) — never handed to the owner by default, never a silent drop (the card stays on every eligible person's list)",
      ready && esc?.escalated === true && esc?.decided === null && escRow?.status === "executed" && escRow?.detail?.open === true && Array.isArray(escRow?.detail?.excluded) && holds(ownerCards, M.E) && ledger("authority.decision.route").filter((r: Row) => r.subject_id === M.E).length === 0,
      { escalated: esc?.escalated, decided: esc?.decided?.name ?? null, row: escRow?.status })

    // EV-SCOPE-06 — two eligible people press approve at the same moment.
    fresh()
    Q.seat = null; Q.seatQueue = [U.OWN, U.BRK1]
    const both = await quiet(() => Promise.all([DOORM.approveAgentAction({ queue: "client_message", actionId: M.M1 }), DOORM.approveAgentAction({ queue: "client_message", actionId: M.M1 })]))
    const results = (both.r ?? []) as any[]
    const winners = results.filter((r) => r?.ok === true).length, losers = results.filter((r) => r?.ok === false && /deciding this message right now|already decided/.test(String(r?.error ?? ""))).length
    const claims = ledger("authority.decision.execute").filter((r: Row) => r.subject_id === M.M1)
    check("EV-SCOPE-06 NEGATIVE two eligible people claim at once: exactly ONE send, ONE executed claim row; the other is told someone else holds it (by name)",
      ready && sendsTo(C.C1) === 1 && winners === 1 && losers === 1 && claims.length === 1 && /\(.+\)/.test(String(results.find((r) => r?.ok === false)?.error ?? "")),
      { sends: sendsTo(C.C1), results: results.map((r) => r?.ok ?? r?.error), claims: claims.length, threw: both.threw })

    // EV-SCOPE-07 — an agent in office 1 who is also the coordinator for team B.
    fresh()
    const multi = await cards(U.MULTI)
    const ids = new Set<string>(multi?.actionIds ?? [])
    check("EV-SCOPE-07 NEGATIVE a person who is an agent (team A) and a coordinator for team B sees exactly the union of the two scoped sets — their own client and the one team-B client assigned to them — never tenant-wide, never another team-B client",
      ready && multi?.ok && ids.has(M.M5) && ids.has(M.M4) && ids.size === 2 && !ids.has(M.M6) && !ids.has(M.M1) && multi.notYours >= 6, { holds: [...ids].map((x) => Object.entries(M).find(([, v]) => v === x)?.[0]), notYours: multi?.notYours })
    const viaDoor = await approve(U.MULTI, M.M6)
    check("EV-SCOPE-07 NEGATIVE the same person's door refuses the team-B client NOT assigned to them (no union with the team's whole book) — the refusal names the closest responsibility (the coordinator one: not assigned), addressed to the reader", ready && refused(viaDoor) && /not assigned to you\b/.test(errOf(viaDoor)) && Q.sends.length === 0, errOf(viaDoor))

    // EV-SCOPE-08 — the solo tenant.
    const soloRun = async (seat: string) => { fresh(); const x = await approve(seat, M.S); const r = rowOf("agent_client_messages", M.S); return { x, sent: r?.status === "sent" && r?.approved_by === seat && sendsTo(C.S) === 1 } }
    const solo = await soloRun(U.SOLO), adm = await soloRun(U.SADM)
    fresh()
    const other = await approve(U.SAG2, M.S)
    check("EV-SCOPE-08 POSITIVE solo tenant: the owner decides, and the admin they authorized decides (each run sends once, approved_by = that person, read back)",
      ready && solo.sent && adm.sent, { solo: errOf(solo.x) || "decided", admin: errOf(adm.x) || "decided" })
    check("EV-SCOPE-08 NEGATIVE solo tenant: an unrelated agent of the same tenant cannot decide the owner's client — refused, 0 sends", ready && refused(other) && /not assigned to you\b/.test(errOf(other)) && Q.sends.length === 0, errOf(other))
  }

  // ═══ EV-AUTH — the AI ISA as a machine actor, revisions, forged fields, consent ════════════════════════════════════════════
  section("EV-AUTH · machine identity, grants, schedulers, revisions, forged fields, consent")
  {
    // A grant the owner records for the AI ISA: deal-coordinator messages, email + text, seller clients.
    fresh()
    const g = await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email", "sms"], audiences: ["seller"] })
    const forged = release ? await quiet(() => release({ brokerageId: BA, messageId: M.M1, actor: { kind: "ai_isa" }, stampApprovedBy: U.OWN })) : { r: null, threw: "absent" }
    const m1 = rowOf("agent_client_messages", M.M1)
    const held = ledger("authority.machine_release.hold").find((r: Row) => r.subject_id === M.M1)
    check("EV-AUTH-01 NEGATIVE the AI ISA asking to write approved_by = a person's id is refused even under a grant that covers the message — nothing sent, approved_by stays empty, a hold row records why",
      !!release && (g.r as any)?.ok === true && refused(forged) && /never records a person's approval/.test(errOf(forged)) && m1?.status === "proposed" && m1?.approved_by === null && sendsTo(C.C1) === 0 && held?.actor_manager_key === "ai_isa",
      { grant: g.r ?? g.threw, forged: errOf(forged) })
    const ok = release ? await quiet(() => release({ brokerageId: BA, messageId: M.M1, actor: { kind: "ai_isa" } })) : { r: null, threw: "absent" }
    const rel = ledger("authority.machine_release.approve").find((r: Row) => r.subject_id === M.M1)
    check("EV-AUTH-01 POSITIVE the same message released by the AI ISA under the grant: sent once, approved_by stays NULL, and the claim row carries the machine identity and the grant id (actor = the AI ISA manager, detail.grant_id / machine_user_id / revision)",
      (ok.r as any)?.ok === true && sendsTo(C.C1) === 1 && rowOf("agent_client_messages", M.M1)?.approved_by === null && rel?.actor_manager_key === "ai_isa" && rel?.detail?.grant_id === (g.r as any)?.grantId && rel?.detail?.machine_user_id === U.MACH && typeof rel?.detail?.revision === "string",
      { ok: ok.r ?? ok.threw, rel: rel?.detail })

    fresh()
    const none = release ? await quiet(() => release({ brokerageId: BA, messageId: M.M1, actor: { kind: "ai_isa" } })) : { r: null, threw: "absent" }
    await ownerGrants({ purposes: ["listing_concierge"], channels: ["portal"], audiences: ["buyer"] })
    const wrong = release ? await quiet(() => release({ brokerageId: BA, messageId: M.M1, actor: { kind: "ai_isa" } })) : { r: null, threw: "absent" }
    check("EV-AUTH-02 NEGATIVE no grant → held; a grant for another purpose, channel and audience → held, each reason in words — 0 sends",
      !!release && refused(none) && /no standing grant/.test(errOf(none)) && refused(wrong) && /does not cover this channel/.test(errOf(wrong)) && /does not cover this kind of message/.test(errOf(wrong)) && Q.sends.length === 0,
      { none: errOf(none), wrong: errOf(wrong) })

    fresh()
    await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"] })
    const sched = release ? await quiet(() => release({ brokerageId: BA, messageId: M.M1, actor: { kind: "scheduler" } })) : { r: null, threw: "absent" }
    const cron = await approve(null, M.M1)
    check("EV-AUTH-03 NEGATIVE a scheduler as approver is refused — the machine door says a timed job is never an approver (even with a grant in force), and the person's door refuses a call with no session; 0 sends",
      !!release && refused(sched) && /scheduler or a timed job is never an approver/.test(errOf(sched)) && refused(cron) && /Not authenticated/.test(errOf(cron)) && Q.sends.length === 0, { sched: errOf(sched), cron: errOf(cron) })

    // EV-AUTH-04 / 05 — the revision the card showed vs the message now.
    fresh()
    const seen = await cards(U.OWN)
    const rev = seen?.cards?.[M.M1]?.revision
    rowOf("agent_client_messages", M.M1).body = BODY1 + " We will also waive the repair credit."
    const stale = await approve(U.OWN, M.M1, { revision: rev })
    const prepared = rev && release ? await quiet(async () => { await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"] }); return release({ brokerageId: BA, messageId: M.M1, actor: { kind: "ai_isa" }, preparedRevision: rev }) }) : { r: null, threw: "absent" }
    check("EV-AUTH-04 NEGATIVE a substantive edit after the card was shown invalidates it: the person's approval of the old version is refused (\"changed after you opened it\"), and the AI ISA's release prepared for the old version is held — 0 sends",
      ready && !!rev && refused(stale) && /changed after you opened it/.test(errOf(stale)) && refused(prepared) && /changed after it was prepared/.test(errOf(prepared)) && Q.sends.length === 0,
      { stale: errOf(stale), prepared: errOf(prepared) })
    fresh()
    const seen2 = await cards(U.OWN)
    const rev2 = seen2?.cards?.[M.M1]?.revision
    rowOf("agent_client_messages", M.M1).body = "  " + BODY1.replace(" ", "   ") + "  "
    const same = await approve(U.OWN, M.M1, { revision: rev2 })
    const r2 = revisionOf ? revisionOf({ channel: "email", subject: "Inspection update", body: "See https://example.test/plan?utm_source=mail&utm_medium=x" }) : null
    const r3 = revisionOf ? revisionOf({ channel: "email", subject: "Inspection update", body: "See https://example.test/plan" }) : null
    const r4 = revisionOf ? revisionOf({ channel: "email", subject: "Inspection update", body: "See https://example.test/other-plan" }) : null
    check("EV-AUTH-05 POSITIVE a non-substantive edit (whitespace) keeps the approval — the person's approval of the version they saw goes through and sends once; a tracking-parameter-only difference is the same version, a changed link is not (control)",
      ready && !refused(same) && sendsTo(C.C1) === 1 && !!r2 && r2 === r3 && r3 !== r4, { same: errOf(same) || "decided", tracking: r2 === r3, changedLink: r3 !== r4 })

    fresh()
    const forgedBody = await as(U.AG3, () => DOORM.approveAgentAction({ queue: "client_message", actionId: M.M1, role: "admin", userType: "broker_owner", brokerageId: BB, user_type: "admin" }))
    const forgedTenant = await as(U.OWNB, () => DOORM.approveAgentAction({ queue: "client_message", actionId: M.M1, brokerageId: BA }))
    const forgedCoverage = setCoverage ? await as(U.AG3, () => setCoverage({ userId: U.AG1, awayUntil: iso(DAY), role: "admin" } as any)) : { r: null, threw: "absent" }
    const ownClient = await approve(U.AG1, M.M1, { role: "agent" })
    check("EV-AUTH-06 NEGATIVE a body naming role \"admin\" / user type \"broker_owner\" / tenant B is ignored — the session's seat and tenant decide: the unrelated agent is refused for scope, tenant B's owner cannot reach tenant A, an agent cannot set another person's availability; the agent's OWN client still goes through (control)",
      ready && refused(forgedBody) && /not assigned to you\b/.test(errOf(forgedBody)) && refused(forgedTenant) && /not in your brokerage/.test(errOf(forgedTenant)) && refused(forgedCoverage) && !refused(ownClient) && sendsTo(C.C1) === 1,
      { body: errOf(forgedBody), tenant: errOf(forgedTenant), coverage: errOf(forgedCoverage), own: errOf(ownClient) || "decided" })

    // EV-AUTH-07 — consent and quiet hours, judged at release with instants derived from the run's clock.
    fresh()
    await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email", "sms"], audiences: ["seller"] })
    const day0 = Date.UTC(new Date(NOW).getUTCFullYear(), new Date(NOW).getUTCMonth(), new Date(NOW).getUTCDate())
    const night = new Date(day0 + 7 * HOUR), noon = new Date(day0 + 17 * HOUR) // 02:00–03:00 and 12:00–13:00 in New York (212)
    const noConsent = release ? await quiet(() => release({ brokerageId: BA, messageId: M.NOSMS, actor: { kind: "ai_isa" }, now: noon })) : { r: null, threw: "absent" }
    const atNight = release ? await quiet(() => release({ brokerageId: BA, messageId: M.SMS, actor: { kind: "ai_isa" }, now: night })) : { r: null, threw: "absent" }
    const dayFacts = gatherMachine ? (await quiet(() => gatherMachine(Q.mem, { brokerageId: BA, messageId: M.SMS, actor: { kind: "ai_isa" }, now: noon }))).r as any : null
    const dayDecision = dayFacts?.ok && decideMachine ? decideMachine(dayFacts.facts) : null
    check("EV-AUTH-07 NEGATIVE no text-message consent → the AI ISA may not release; inside the client's quiet hours → may not release (0 sends) — while the same text at midday passes every gate and is releasable under the grant (control)",
      !!release && refused(noConsent) && /text-message consent/.test(errOf(noConsent)) && refused(atNight) && /quiet hours/.test(errOf(atNight)) && sendsTo(C.NOSMS) === 0 && sendsTo(C.SMS) === 0 && dayDecision?.decision === "release",
      { noConsent: errOf(noConsent), atNight: errOf(atNight), midday: dayDecision?.decision ?? dayDecision?.reasons })
  }

  // ═══ QZ03 — scoped standing approval for low-risk agent / human ISA / AI ISA; the send path fails closed ══════════════════
  section("QZ03 · scoped standing approval, version binding, no scheduler self-approval, consent and the send path's default")
  {
    fresh()
    const g = await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 1 })
    const s1 = sweep ? await quiet(() => sweep(BA, Q.mem)) : { r: null, threw: "absent" }
    const released = ledger("authority.machine_release.approve").filter((r: Row) => r.status === "executed")
    const heldCap = ledger("authority.machine_release.hold").filter((r: Row) => /daily cap/.test(String(r.reason_detail ?? "")))
    check("QZ03 POSITIVE the approval sweep (the executor, never the authority) lets the AI ISA release ONE covered message under the recorded grant (daily cap 1) and holds the rest for a person with the reason recorded; every other message is routed to a person",
      !!sweep && (g.r as any)?.ok === true && (s1.r as any)?.machineReleased === 1 && released.length === 1 && heldCap.length >= 1 && Q.sends.length === 1 && ledger("authority.decision.route").length >= 5,
      { sweep: s1.r ?? s1.threw, released: released.length, capHolds: heldCap.length, routes: ledger("authority.decision.route").length })
    // MN2 P2-4: the same grant (daily cap 1), every held draft released by the machine AT ONCE — never more than one goes.
    fresh()
    const gc = await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 1 })
    const all = release ? (((await quiet(() => Promise.all(Object.values(M).map((mid) => Promise.resolve(release({ brokerageId: BA, messageId: mid, actor: { kind: "ai_isa" } }))
      .then((r: unknown) => ({ r, threw: null as string | null }), (e: unknown) => ({ r: undefined as unknown, threw: String((e as Error)?.message ?? e) })))))).r ?? []) as Array<{ r: unknown; threw: string | null }>) : []
    const relOk = all.filter((x: any) => (x?.r as any)?.ok === true && (x?.r as any)?.status === "sent").length
    const relExec = ledger("authority.machine_release.approve").filter((r: Row) => r.status === "executed")
    check("MN2-P2-4 NEGATIVE (RED AT BASE) every covered draft released by the AI ISA AT ONCE under a grant of one a day: at most ONE is sent and at most one release is executed; the rest stay waiting for a person",
      !!release && (gc.r as any)?.ok === true && relOk <= 1 && relExec.length <= 1 && Q.sends.length <= 1 && all.length === Object.values(M).length,
      { sent: relOk, executed: relExec.length, sends: Q.sends.length, reasons: all.map((x: any) => ((x?.r as any)?.reasons ?? [(x?.r as any)?.status ?? x?.threw]).join("|").slice(0, 50)) })
    fresh()
    const self = await as(U.MACH, () => recordGrant({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 5, ...grantWindow }))
    const tooLong = await as(U.OWN, () => recordGrant({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 5, effectiveFrom: iso(-DAY), expiresAt: iso(400 * DAY) }))
    const byAgent = await as(U.AG1, () => recordGrant({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 5, ...grantWindow }))
    const leadAud = await as(U.OWN, () => recordGrant({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["lead"], maxPerDay: 5, ...grantWindow }))
    check("QZ03 NEGATIVE no self-granting and no unbounded grant: the AI ISA's own seat, an agent, a grant beyond 180 days and a grant over leads are each refused — nothing written to the settings",
      !!recordGrant && refused(self) && refused(byAgent) && refused(tooLong) && /180 days/.test(errOf(tooLong)) && refused(leadAud) && (Q.mem.tables.brokerage_settings ?? []).length === 0,
      { self: errOf(self), agent: errOf(byAgent), long: errOf(tooLong), lead: errOf(leadAud) })
    // The AI ISA never stamps a PERSON's approval: its own user row carries an ISA seat, and with the human-ISA assignment column
    // present (contacts.isa_user_id — OWNER SQL m1350, SIMULATED) it is even assigned to a client. Control: a human ISA assigned
    // the same way holds that card.
    fresh({ isaColumn: true })
    const isaCtl = await cards(U.ISA1)
    fresh({ isaColumn: true })
    { const c7 = ((Q.mem.tables.contacts ?? []) as Row[]).find((r) => r.id === C.C7); if (c7) c7.isa_user_id = U.MACH }
    const machCards = await cards(U.MACH)
    const machDoor = await approve(U.MACH, M.M7)
    const machBackup = setCoverage ? await as(U.AG1, () => setCoverage({ awayFrom: iso(-HOUR), awayUntil: iso(DAY), backupUserIds: [U.MACH] })) : { r: null, threw: "absent" }
    check("QZ03 NEGATIVE the AI ISA cannot stand in as a person: its own seat, even assigned to the client as an inside sales associate, gets no card and the decision door refuses it (0 sends, still proposed); it cannot be named anyone's backup (control: a human ISA assigned the same way holds the card)",
      ready && holds(isaCtl, M.M7) && machCards?.ok === true && !holds(machCards, M.M7) && refused(machDoor) && /AI ISA/.test(errOf(machDoor)) && Q.sends.length === 0 &&
        rowOf("agent_client_messages", M.M7)?.status === "proposed" && refused(machBackup) && /AI ISA/.test(errOf(machBackup)),
      { control: holds(isaCtl, M.M7), cards: machCards?.actionIds?.length ?? null, door: errOf(machDoor), backup: errOf(machBackup) })
    // Revoking a grant: a person who may sign, with a reason, through the door — the send path stops covering at once.
    fresh()
    const g2 = await ownerGrants({ purposes: ["ai_isa"], channels: ["email"], audiences: ["buyer", "seller"] })
    const gid = String((g2.r as any)?.grantId ?? "")
    const coversNow = async () => (covers ? ((await quiet(() => covers(Q.mem, { brokerageId: BA, channel: "email" }))).r as any) : null)
    const before = await coversNow()
    const noWhy = revokeGrant ? await as(U.OWN, () => revokeGrant(gid, "   ")) : { r: null, threw: "absent" }
    const agentRevoke = revokeGrant ? await as(U.AG1, () => revokeGrant(gid, "trying")) : { r: null, threw: "absent" }
    const still = await coversNow()
    const done = revokeGrant ? await as(U.OWN, () => revokeGrant(gid, "The team asked to pause automatic messages for a week.")) : { r: null, threw: "absent" }
    const after = await coversNow()
    const revRow = ledger("authority.machine_grant.revoke").find((r: Row) => r.detail?.grant_id === gid)
    check("QZ03 POSITIVE a standing grant is revoked through its door by a person who may sign, with a reason: the send path stops covering at once and the revocation is on the ledger (read back)",
      ready && !!revokeGrant && before?.covered === true && !refused(done) && after?.covered === false && revRow?.status === "executed" && /pause/.test(String(revRow?.detail?.reason ?? "")),
      { before: before?.covered, done: done.r ?? done.threw, after: after?.covered, ledger: revRow?.status })
    check("QZ03 NEGATIVE a revocation with no reason, or by an agent, is refused — the grant still covers (read back)",
      ready && !!revokeGrant && refused(noWhy) && refused(agentRevoke) && still?.covered === true, { noWhy: errOf(noWhy), agent: errOf(agentRevoke), still: still?.covered })
    // The send path: a machine's own send to a client with no recorded posture and no grant.
    const dec = fn(GATE, "autonomyDecision")
    const heldNoPolicy = dec ? dec({ managerKey: "ai_isa", effective: null, machineSend: { toClient: true, standingGrant: false } }) : null
    const okGrant = dec ? dec({ managerKey: "ai_isa", effective: null, machineSend: { toClient: true, standingGrant: true } }) : null
    const okPosture = dec ? dec({ managerKey: "ai_isa", effective: "autonomous", machineSend: { toClient: true, standingGrant: false } }) : null
    const okOther = dec ? dec({ managerKey: "campaign_orchestrator", effective: null, machineSend: { toClient: true, standingGrant: false } }) : null
    const okUnasked = dec ? dec({ managerKey: "ai_isa", effective: null }) : null
    fresh()
    const realDispatch = await quiet(() => import(realUrl("lib/providers/dispatch.ts") + "?qa-real"))
    const dEmail = (realDispatch.r as any)?.dispatchEmail
    const heldReal = dEmail ? await quiet(() => dEmail({ brokerageId: BA, contactId: C.C1, to: "nora@example.test", from: "", subject: "Checking in", html: "<p>Checking in.</p>", channelPurpose: "campaign", systemSource: "ai_isa" })) : { r: null, threw: "absent" }
    check("QZ03 NEGATIVE the send path fails closed for a machine with no policy: the AI ISA's own message to a client with no recorded autonomy setting and no standing grant is HELD by the real dispatcher's autonomy gate (0 network calls) — the pure rule holds it too",
      !!heldNoPolicy && heldNoPolicy.allow === false && /no standing grant/.test(String(heldNoPolicy.reason)) && (heldReal.r as any)?.success === false && (heldReal.r as any)?.providerKey === "autonomy_gate" && Q.net === 0,
      { pure: heldNoPolicy, real: heldReal.r ?? heldReal.threw, net: Q.net })
    await ownerGrants({ purposes: ["ai_isa"], channels: ["email"], audiences: ["seller"] })
    const cov = covers ? (await quiet(() => covers(Q.mem, { brokerageId: BA, channel: "email" }))).r as any : null
    const covSms = covers ? (await quiet(() => covers(Q.mem, { brokerageId: BA, channel: "sms" }))).r as any : null
    // PIN MOVED (round QZ, lane AU — QA-20, architectural law 4: a posture may inform but never authorise). This control read "a
    // recorded posture OR a grant lets it through", and asserted okPosture.allow — the defect itself. The RULE it held is kept: what a
    // person legitimately authorised (a grant) still goes, another manager and a caller that does not ask are untouched. The posture
    // half is now the regression control just below, which must HOLD.
    check("QZ03 POSITIVE nothing legitimately allowed today is closed: a grant lets it through, another manager and a caller that does not ask are untouched, and a grant the owner recorded for the AI ISA's own conversations covers email (not text — not granted)",
      !!okGrant?.allow && !!okOther?.allow && !!okUnasked?.allow && cov?.covered === true && covSms?.covered === false, { okGrant, okOther, okUnasked, cov, covSms })
    check("QA-20 NEGATIVE (RED AT BASE — the old pin's regression control) a recorded 'autonomous' posture with no standing grant no longer lets the AI ISA message a client: the pure rule HOLDS it and says the setting informs but never authorises",
      !!okPosture && okPosture.allow === false && okPosture.held === true && /never authorises/.test(String(okPosture.reason)), okPosture)
  }

  // ═══ QZ03 (coordinator follow-up) — the AI ISA's own messages to a contact: sent under a grant in scope, else held for a person ══
  // app/actions/ai-isa/engage-contact.ts sends through lib/agents/agent-client-messages.ts sendOrHoldMachineMessage, whose `send` is
  // the real dispatcher call. Driven here exactly so: `send` is the REAL dispatchEmail / dispatchSms (loaded past the guard's
  // fixture, network blocked and counted) with engage-contact's own fields — systemSource 'ai_isa_contact', the client named.
  section("QZ03 · the AI ISA's own messages to a contact — sent under a standing grant in scope, held for a person without one (engage-contact)")
  {
    const sendOrHold = fn(ACM, "sendOrHoldMachineMessage")
    const routine = (AUTH as any)?.ROUTINE_AI_ISA_GRANT ?? null
    const real = (await quiet(() => import(realUrl("lib/providers/dispatch.ts") + "?qa-real"))).r as any
    const rEmail = real?.dispatchEmail, rSms = real?.dispatchSms, rHold = typeof real?.autonomyHoldFor === "function" ? real.autonomyHoldFor : null
    const proposalsFor = (cid: string) => ((Q.mem.tables.agent_client_messages ?? []) as Row[]).filter((r) => r.recipient_contact_id === cid && r.agent_kind === "ai_isa")
    // Each engagement drafts its own words (the model writes a new draft every time), so each send here carries its own text — the
    // send ledger keys a commercial email by its content, and a byte-identical re-send is the ledger's replay, not a new message.
    let draftNo = 0
    const contactSend = async (cid: string, channel: "email" | "sms" = "email") => {
      const n = ++draftNo
      return (sendOrHold && rEmail && rSms ? (await quiet(() => sendOrHold({
        brokerageId: BA, contactId: cid, channel, audience: "buyer", subject: channel === "email" ? `Checking in (${n})` : null,
        body: `Checking in on your home search (${n}). Reply here any time.`, why: "The AI ISA drafted this to re-engage a quiet client (stale).",
        send: () => channel === "email"
          ? rEmail({ brokerageId: BA, contactId: cid, to: `${cid.slice(-4)}@example.test`, from: "", subject: `Checking in (${n})`, html: `<p>Checking in (${n}).</p>`, channelPurpose: "campaign", systemSource: "ai_isa_contact" })
          : rSms({ brokerageId: BA, contactId: cid, to: "+12125550123", message: `Checking in (${n}). Reply here any time.`, channelPurpose: "campaign", systemSource: "ai_isa_contact" }),
      }, Q.mem))).r : null) as any
    }
    const routineGrant = (seat: string, over: Record<string, unknown> = {}) => as(seat, () => recordGrant({
      purposes: [...(routine?.purposes ?? [])], channels: [...(routine?.channels ?? [])], audiences: [...(routine?.audiences ?? [])],
      maxPerDay: routine?.maxPerDay ?? 50, effectiveFrom: iso(-HOUR), expiresAt: iso((routine?.days ?? 90) * DAY), ...over,
    }))
    const mapped = fn(GATE, "managerForDispatch") ? GATE.managerForDispatch(null, "ai_isa_contact") : null
    // NO GRANT — held, filed, routed to the client's own agent, nothing sent. The tenant's AI ISA switch reads ON throughout: it is
    // not a grant.
    fresh()
    const SW = await load("lib/ai-isa/resolve-isa-settings.ts")
    const sw = fn(SW, "readAiIsaSwitch") ? ((await quiet(() => SW.readAiIsaSwitch({ brokerageId: BA }, Q.mem))).r as any) : null
    const held = await contactSend(C.C1)
    const filed = proposalsFor(C.C1)
    const pid = String(held?.proposalId ?? "")
    const routed = ledger("authority.decision.route").find((r: Row) => r.subject_id === pid)?.detail?.assignee_user_id ?? null
    const bell = ((Q.mem.tables.notifications ?? []) as Row[]).filter((n) => n.entity_id === pid && n.type === "approval_needed").map((n) => n.user_id)
    const agCards = await cards(U.AG1), otherAgent = await cards(U.AG2)
    check("QZ03 NEGATIVE the AI ISA's own email to a client with NO standing grant is HELD by the real dispatcher (its source now maps to the AI ISA manager; 0 network calls) — even with the tenant's AI ISA switch ON, which is not a grant",
      mapped === "ai_isa" && held?.outcome === "held" && /no standing grant/.test(String(held?.heldBecause)) && Q.net === 0 && sw?.on === true,
      { mapped, held: held ?? null, net: Q.net, switch: sw })
    check("QZ03 POSITIVE held is not dropped: the draft is filed for a person (the AI ISA's, proposed, the client named, the hold's reason on it), routed by the one selection to the client's assigned agent — who holds the card and was rung — and not to another agent",
      filed.length === 1 && filed[0].id === pid && filed[0].status === "proposed" && filed[0].channel === "email" && /Held for a person/.test(String(filed[0].rationale)) &&
        routed === U.AG1 && bell.includes(U.AG1) && holds(agCards, pid) && !holds(otherAgent, pid),
      { filed: filed.map((r) => ({ status: r.status, channel: r.channel })), routed: rowOf("users", routed)?.first_name ?? routed, bell: bell.length, card: holds(agCards, pid) })
    const again = await contactSend(C.C1)
    check("QZ03 NEGATIVE a second engagement while the first draft waits does not stack a second card on the agent (one per client and channel)",
      again?.outcome === "held" && again?.proposalId === pid && proposalsFor(C.C1).length === 1, { again, proposals: proposalsFor(C.C1).length })
    // A human ISA assigned to the client holds the card too (contacts.isa_user_id — OWNER SQL m1350, SIMULATED).
    fresh({ isaColumn: true })
    rowOf("contacts", C.C7).isa_user_id = U.ISA1
    const heldIsa = await contactSend(C.C7)
    const isaCards = await cards(U.ISA1)
    check("QZ03 POSITIVE a client with an assigned human ISA: the held AI ISA draft is a card the human ISA may decide (the assigned agent is still routed first)",
      heldIsa?.outcome === "held" && holds(isaCards, String(heldIsa?.proposalId)) && /^Ava\b/.test(String(heldIsa?.routedTo)), { held: heldIsa?.outcome, routedTo: heldIsa?.routedTo, isaCard: holds(isaCards, String(heldIsa?.proposalId)) })
    // WITH THE ROUTINE GRANT — recorded through the door by the owner (the one-click class): it is not held and nothing is filed.
    fresh()
    const g = await routineGrant(U.OWN)
    const sent = await contactSend(C.C1)
    const sentSms = await contactSend(C.SMS, "sms")
    const portalHold = rHold ? await quiet(() => rHold({ brokerageId: BA, contactId: C.C1, systemSource: "ai_isa_contact", channelPurpose: "campaign" }, "portal")) : { r: undefined, threw: "absent" }
    check("QZ03 POSITIVE with a standing grant in scope (the routine class, recorded by the owner through the door) the AI ISA's email and text are NOT held — they continue to the grant's other gates (consent, footer, suppression; here the fixture, which carries no postal address, license or consent evidence, is refused there), so the outcome is that gate's own, never the autonomy gate's; nothing is filed; the portal note passes the same gate",
      (g.r as any)?.ok === true && !!sent && sent.outcome !== "held" && sent.providerKey !== "autonomy_gate" && !!sentSms && sentSms.outcome !== "held" && sentSms.providerKey !== "autonomy_gate" &&
        proposalsFor(C.C1).length === 0 && proposalsFor(C.SMS).length === 0 && !!rHold && portalHold.threw === null && portalHold.r === null,
      { grant: (g.r as any)?.ok ?? errOf(g), email: sent, sms: sentSms, portal: portalHold.r ?? portalHold.threw })
    // EXPIRED and OUT OF SCOPE — each held.
    fresh()
    const brief = await routineGrant(U.OWN, { expiresAt: new Date(Date.now() + 1500).toISOString() })
    const inForce = await contactSend(C.C2)
    await new Promise((r) => setTimeout(r, 1700))
    const expired = await contactSend(C.C1)
    fresh()
    const smsOnly = await routineGrant(U.OWN, { channels: ["sms"] })
    const offChannel = await contactSend(C.C1)
    fresh()
    await routineGrant(U.OWN, { audiences: ["seller"] })
    const offAudience = await contactSend(C.C1)
    rowOf("contacts", C.C2).contact_type = "seller"
    const sellerCtl = await contactSend(C.C2)
    fresh()
    await routineGrant(U.OWN, { purposes: ["deal_coordinator"] })
    const offPurpose = await contactSend(C.C1)
    check("QZ03 NEGATIVE an EXPIRED grant, and grants out of scope — another channel (text only), another audience (seller clients, the client is a buyer), another kind of message (deal updates) — each leave the AI ISA's email HELD for a person",
      (brief.r as any)?.ok === true && inForce?.outcome !== "held" && expired?.outcome === "held" && (smsOnly.r as any)?.ok === true && offChannel?.outcome === "held" && offAudience?.outcome === "held" && offPurpose?.outcome === "held",
      { inForceBefore: inForce, expired, channel: offChannel?.outcome, audience: offAudience?.outcome, purpose: offPurpose?.outcome })
    check("QZ03 POSITIVE (control) the audience is read off the client: the same seller-only grant covers a seller client's email",
      !!sellerCtl && sellerCtl.outcome !== "held" && sellerCtl.providerKey !== "autonomy_gate", { seller: sellerCtl })
    // THE DAILY CAP BINDS THE AI ISA'S OWN SENDS (integration — independent review A, P1-A). The cap is read off release receipts;
    // the held-draft release used to be their only writer, so sends the dispatcher admitted under a grant were never counted. Each
    // admitted send now leaves one receipt first (lib/providers/dispatch.ts autonomyGate), so a grant of two a day lets two go.
    fresh()
    const capped = await routineGrant(U.OWN, { maxPerDay: 2 })
    const cap1 = await contactSend(C.C1), cap2 = await contactSend(C.C2), cap3 = await contactSend(C.C1)
    const dispatchReceipts = ledger("authority.machine_release.approve").filter((r: Row) => r.detail?.via === "dispatch" && r.status === "executed")
    check("QZ03 NEGATIVE the grant's daily cap counts the AI ISA's OWN sends through the real dispatcher: with two a day, two sends go and the third is HELD — and each admitted send left exactly one release receipt naming the grant",
      (capped.r as any)?.ok === true && cap1?.outcome !== "held" && cap2?.outcome !== "held" && cap3?.outcome === "held" &&
        dispatchReceipts.length === 2 && dispatchReceipts.every((r: Row) => !!r.detail?.grant_id),
      { cap1: cap1?.outcome, cap2: cap2?.outcome, cap3: cap3?.outcome, heldBecause: cap3?.heldBecause, receipts: dispatchReceipts.length })
    // ── QA-20 / QA-21 (round QZ, lane AU — architectural law 4): A POSTURE INFORMS AND NEVER AUTHORISES; THE CAP COUNTS EVERY SEND ──
    // The posture is the tenant's managed_agents.config.autonomy_tier (a broker's override), read by the REAL dispatcher's gate.
    const clearPosture = () => { if (fn(GATE, "__clearAutonomyCache")) GATE.__clearAutonomyCache() }
    const withPosture = (tier: string) => {
      ;(Q.mem.tables.managed_agents ??= []).push({ id: id("7", 1), brokerage_id: BA, agent_kind: "ai_isa", config: { autonomy_tier: tier }, archived_at: null, updated_at: iso(-HOUR) })
      clearPosture()
    }
    const viaDispatch = () => ledger("authority.machine_release.approve").filter((r: Row) => r.detail?.via === "dispatch" && r.status === "executed")
    fresh(); withPosture("autonomous")
    const netBefore = Q.net
    const postureOnly = await contactSend(C.C1)
    check("QA-20 NEGATIVE (RED AT BASE) a broker's recorded 'autonomous' posture with NO standing grant: the AI ISA's message to a client is HELD by the real dispatcher (the posture is named as informing only), 0 network calls, 0 release receipts",
      postureOnly?.outcome === "held" && /never authorises/.test(String(postureOnly?.heldBecause ?? "")) && Q.net === netBefore && viaDispatch().length === 0,
      { outcome: postureOnly?.outcome, heldBecause: postureOnly?.heldBecause, net: Q.net - netBefore, receipts: viaDispatch().length })
    fresh(); withPosture("autonomous")
    const cappedP = await routineGrant(U.OWN, { maxPerDay: 2 })
    const p1 = await contactSend(C.C1), p2 = await contactSend(C.C2), p3 = await contactSend(C.C1)
    const pReceipts = viaDispatch()
    check("QA-21 NEGATIVE (RED AT BASE) under the same 'autonomous' posture the grant's daily cap counts EVERY machine send under the grant: with two a day, two go and the third is HELD — two release receipts, each naming the grant",
      (cappedP.r as any)?.ok === true && p1?.outcome !== "held" && p2?.outcome !== "held" && p3?.outcome === "held" && pReceipts.length === 2 && pReceipts.every((r: Row) => r.detail?.grant_id === (cappedP.r as any)?.grantId),
      { p1: p1?.outcome, p2: p2?.outcome, p3: p3?.outcome, heldBecause: p3?.heldBecause, receipts: pReceipts.length })
    fresh(); withPosture("approval_required")
    await routineGrant(U.OWN)
    const stillHeld = await contactSend(C.C1)
    check("QA-20 POSITIVE CONTROL a posture may still HOLD what a grant would let go: 'approval_required' with a routine grant in force holds the send, and no receipt is spent on it",
      stillHeld?.outcome === "held" && /approval_required/.test(String(stillHeld?.heldBecause ?? "")) && viaDispatch().length === 0, { outcome: stillHeld?.outcome, heldBecause: stillHeld?.heldBecause, receipts: viaDispatch().length })
    clearPosture()
    // ── MN2 P2-4 (wave 159 Dec 23 round B, lane MN2 — independent review A): THE CAP HOLDS UNDER CONCURRENT SENDS. The coverage read
    // counts executed releases, so N sends at once all saw room; the count now runs inside each send's claimed receipt and counts the
    // in-flight claims too (lib/kernel/approval-authority.ts machineGrantReleaseWithinCap).
    fresh()
    const burstGrant = await routineGrant(U.OWN, { maxPerDay: 2 })
    // One OUTER quiet around the burst: contactSend's own quiet saves and restores the console per call, and concurrent calls would
    // otherwise restore each other's silenced console last.
    const burst = ((await quiet(() => Promise.all([C.C1, C.C2, C.C1, C.C2, C.C1, C.C2].map((c) => contactSend(c))))).r ?? []) as any[]
    const burstGone = burst.filter((x: any) => !!x && x.outcome !== "held").length
    const burstExecuted = viaDispatch()
    const burstSkipped = ledger("authority.machine_release.approve").filter((r: Row) => r.detail?.via === "dispatch" && r.status === "skipped" && r.outcome === "daily_cap_reached")
    check("MN2-P2-4 NEGATIVE (RED AT BASE) SIX AI ISA sends to clients AT ONCE under a grant of two a day: never more than two go, never more than two executed release receipts — every other send is held with its receipt settled skipped (daily_cap_reached)",
      (burstGrant.r as any)?.ok === true && burstGone <= 2 && burstExecuted.length <= 2 && burstExecuted.length === burstGone && burstExecuted.length + burstSkipped.length === 6,
      { gone: burstGone, executed: burstExecuted.length, skipped: burstSkipped.length, outcomes: burst.map((x: any) => x?.outcome), held: burst.map((x: any) => String(x?.heldBecause ?? "").slice(0, 60)) })
    const afterBurst = await contactSend(C.C1)
    const executedAfter = viaDispatch().length
    check("MN2-P2-4 POSITIVE a held claim stops counting: after the burst the next send goes while the day's executed releases are under two, and is held once they reach two — the cap is never exceeded",
      burstExecuted.length < 2 ? (afterBurst?.outcome !== "held" && executedAfter === burstExecuted.length + 1) : (afterBurst?.outcome === "held" && executedAfter === 2),
      { before: burstExecuted.length, after: executedAfter, outcome: afterBurst?.outcome, heldBecause: afterBurst?.heldBecause })

    // ── QA-19 (round QZ, lane AU): the AI ISA's VOICE DROP obeys the same grant and the same cap ──────────────────────────────────
    // lib/voicedrop/orchestrate-voicedrop-send.ts driven for real (engage-contact's own fields: systemSource 'ai_isa_contact', the
    // client named). No provider key is set, so a drop the gate admits stops at "voicedrop_provider_not_configured" or an earlier
    // gate — never a paid call; the network is blocked and counted.
    check("QA-19 CONTROL (FIXTURE MOVED) the hold this run lifts is still in force in the product", /export const CAMPAIGN_DROP_HOLD_IN_FORCE: boolean = true/.test(readFileSync(join(ROOT, "lib/communication/call-disclosures.ts"), "utf8")))
    delete process.env.VOICEDROP_API_KEY
    const VD = await load("lib/voicedrop/orchestrate-voicedrop-send.ts")
    const drop = fn(VD, "orchestrateVoicedropSend")
    const PRESET = id("8", 1)
    const seedPreset = () => { Q.mem.tables.voicedrop_presets = [{ id: PRESET, brokerage_id: BA, name: "Check-in", tts_script: null, audio_url: "https://example.test/check-in.mp3", voice_id_override: null, is_active: true }] }
    const dropTo = (cid: string, systemSource = "ai_isa_contact"): Promise<any> => drop ? quiet(() => drop({ brokerageId: BA, presetId: PRESET, contactId: cid, toPhone: "+12125550123", recipientFirstName: "Nora", systemSource })) : Promise.resolve({ r: undefined, threw: "absent" })
    const gateHeld = (x: { r: any; threw: string | null }) => x.r?.success === false && x.r?.providerKey === "autonomy_gate"
    const voiceReceipts = () => viaDispatch().filter((r: Row) => r.detail?.channel === "voice_drop")
    fresh(); clearPosture(); seedPreset()
    const vNet = Q.net
    const vNoGrant = await dropTo(C.SMS)
    await ownerGrants({ purposes: ["ai_isa"], channels: ["email", "sms", "portal"], audiences: ["buyer", "seller"] })
    const vEmailOnly = await dropTo(C.SMS)
    check("QA-19 NEGATIVE (RED AT BASE) the AI ISA's voice drop to a client with no grant — and with a grant that names email, text and portal but not voice drops — is HELD by the same autonomy gate before any spend: 0 network calls, 0 receipts",
      !!drop && gateHeld(vNoGrant) && gateHeld(vEmailOnly) && /standing grant/.test(String(vNoGrant.r?.error ?? "")) && Q.net === vNet && voiceReceipts().length === 0,
      { noGrant: vNoGrant.r ?? vNoGrant.threw, emailOnly: vEmailOnly.r ?? vEmailOnly.threw, net: Q.net - vNet, err: VD.__err })
    fresh(); clearPosture(); seedPreset()
    const vg = await ownerGrants({ purposes: ["ai_isa"], channels: ["voice_drop"], audiences: ["buyer", "seller"], maxPerDay: 1 })
    const vNet2 = Q.net
    const d1 = await dropTo(C.SMS), d2 = await dropTo(C.C2)
    const vr = voiceReceipts()
    check("QA-19 POSITIVE a grant the owner signed that names 'voice_drop' lets ONE drop past the gate and leaves one release receipt naming the grant (channel voice_drop); with a cap of one a day the second drop is HELD by the gate; no paid call (0 network)",
      (vg.r as any)?.ok === true && !d1.threw && d1.r?.providerKey !== "autonomy_gate" && gateHeld(d2) && vr.length === 1 && vr[0]?.detail?.grant_id === (vg.r as any)?.grantId && Q.net === vNet2,
      { grant: (vg.r as any)?.ok ?? errOf(vg), d1: d1.r ?? d1.threw, d2: d2.r ?? d2.threw, receipts: vr.length, net: Q.net - vNet2 })
    fresh(); clearPosture(); seedPreset()
    const seqDrop = await dropTo(C.SMS, "sequence")
    const personDrop = await dropTo(C.SMS, "agent_client_message")
    check("QA-19 POSITIVE CONTROL the grant rule is the machine's alone: a sequence's drop (the campaign manager, no posture recorded) and a person-approved drop are not held by the gate",
      !!drop && !seqDrop.threw && !gateHeld(seqDrop) && !personDrop.threw && !gateHeld(personDrop), { sequence: seqDrop.r ?? seqDrop.threw, person: personDrop.r ?? personDrop.threw })

    // ── the AI ISA's OUTBOUND CALL (lane AU follow-up): the same grant, the same cap, the same gate ──────────────────────────────
    // lib/voice/outbound-call-gates.ts runOutboundCallGates driven for real, the ctx engage-contact's phone branch builds
    // (placeOutboundAiCall: systemSource 'ai_isa', the client named, no lead). The autonomy gate is first and short-circuits; past
    // it the later gates run over the in-memory tables with the network blocked — nothing dials (no Twilio, no tenant number).
    const CG = await load("lib/voice/outbound-call-gates.ts")
    const callGates = fn(CG, "runOutboundCallGates")
    const callTo = (cid: string, over: Record<string, unknown> = {}): Promise<any> => callGates
      ? quiet(() => callGates({ brokerageId: BA, toNumber: "+12125550123", contactId: cid, leadId: null, initiatedBy: null, transactional: false, systemSource: "ai_isa", ...over }))
      : Promise.resolve({ r: undefined, threw: "absent" })
    const callHeld = (x: { r: any; threw: string | null }) => !x.threw && x.r?.ok === false && x.r?.blockReason === "autonomy_held"
    const callReceipts = () => viaDispatch().filter((r: Row) => r.detail?.channel === "ai_call")
    fresh(); clearPosture()
    const cNet = Q.net
    const cNoGrant = await callTo(C.SMS)
    await ownerGrants({ purposes: ["ai_isa"], channels: ["email", "sms", "portal", "voice_drop"], audiences: ["buyer", "seller"] })
    const cOtherChannels = await callTo(C.SMS)
    withPosture("autonomous")
    const cPosture = await callTo(C.SMS)
    clearPosture()
    check("AI-CALL NEGATIVE (RED AT BASE) the AI ISA's outbound call to a client is HELD at the pre-dial gate with no grant, with a grant naming every other channel but not 'ai_call', and under a recorded 'autonomous' posture (it informs, never authorises) — 0 network calls, 0 call receipts",
      !!callGates && callHeld(cNoGrant) && /standing grant/.test(String(cNoGrant.r?.error ?? "")) && callHeld(cOtherChannels) && callHeld(cPosture) && /never authorises/.test(String(cPosture.r?.error ?? "")) && Q.net === cNet && callReceipts().length === 0,
      { noGrant: cNoGrant.r ?? cNoGrant.threw, otherChannels: cOtherChannels.r?.error, posture: cPosture.r?.error, net: Q.net - cNet, err: CG.__err })
    fresh(); clearPosture()
    const cg = await ownerGrants({ purposes: ["ai_isa"], channels: ["ai_call"], audiences: ["buyer", "seller"], maxPerDay: 1 })
    const cNet2 = Q.net
    const c1 = await callTo(C.SMS), c2 = await callTo(C.C2)
    const cr = callReceipts()
    check("AI-CALL POSITIVE a grant the owner signed that names 'ai_call' lets ONE call past the autonomy gate and leaves one release receipt naming the grant (channel ai_call); with a cap of one a day the second call is HELD — the cap counts calls; nothing dials (0 network)",
      (cg.r as any)?.ok === true && !c1.threw && c1.r?.blockReason !== "autonomy_held" && callHeld(c2) && cr.length === 1 && cr[0]?.detail?.grant_id === (cg.r as any)?.grantId && Q.net === cNet2,
      { grant: (cg.r as any)?.ok ?? errOf(cg), c1: c1.r ?? c1.threw, c2: c2.r?.error ?? c2.threw, receipts: cr.length, net: Q.net - cNet2 })
    fresh(); clearPosture()
    const agentDial = await callTo(C.SMS, { systemSource: undefined, managerKey: null, initiatedBy: U.AG1 })
    const approvedDial = await callTo(C.SMS, { humanApproved: true })
    const askedBack = await callTo(C.SMS, { channelPurpose: "conversation" })
    const leadDial = await callTo(C.SMS, { leadId: id("9", 77) })
    check("AI-CALL POSITIVE CONTROL the grant rule is the machine's alone: a person's own dial (no manager), a person-approved AI call, the call back a client ASKED for and an AI ISA qualification dial to a LEAD are not held by it — and none writes a call receipt",
      !!callGates && !callHeld(agentDial) && !callHeld(approvedDial) && !callHeld(askedBack) && !callHeld(leadDial) && callReceipts().length === 0,
      { agent: agentDial.r ?? agentDial.threw, approved: approvedDial.r ?? approvedDial.threw, askedBack: askedBack.r ?? askedBack.threw, lead: leadDial.r ?? leadDial.threw })

    // THE AI ISA CANNOT GRANT ITSELF — and nothing records a grant on its own.
    fresh()
    const self = await routineGrant(U.MACH)
    const afterSelf = await contactSend(C.C1)
    check("QZ03 NEGATIVE the AI ISA cannot grant itself the routine policy: its own seat is refused at the door, nothing is written, and its message stays held",
      !!recordGrant && refused(self) && /cannot grant itself|records a standing automation policy|never approves, signs or decides/.test(errOf(self)) && (Q.mem.tables.brokerage_settings ?? []).length === 0 && afterSelf?.outcome === "held",
      { self: errOf(self), settings: (Q.mem.tables.brokerage_settings ?? []).length, send: afterSelf?.outcome })
  }

  // ═══ MN2b P1-3 — a machine's held release never leaves a row on the person's decision key; the cap counts by claim / settle ═══
  // Review B of lane MN2 (wave 159 Dec 23 round B). Red at base = f6d8cc5a2. The in-claim cap is reached by an IN-FLIGHT release
  // under the same grant (a 'proposed' receipt another send holds): the machine's pre-check counts EXECUTED releases only, the
  // in-claim count also counts claims in flight — exactly the concurrent case the cap reservation exists for.
  section("MN2b P1-3 · a cap hold settles on the machine's own key; the person who approves is recorded as themselves; no overshoot across days")
  {
    const L = () => (Q.mem.tables.agent_action_ledger ?? []) as Row[]
    const decisionRows = (mid: string) => L().filter((r) => String(r.idempotency_key ?? "").startsWith(`authority:decide:client_message:${mid}:`))
    const reservation = (mid: string) => L().filter((r) => String(r.idempotency_key ?? "").startsWith(`authority:machine_release:${mid}:`))
    const inFlight = (grantId: string, mid: string): Row => ({
      id: id("8", 90 + Object.values(M).indexOf(mid)), brokerage_id: BA, action: "authority.machine_release.approve", status: "proposed", actor_type: "manager", actor_manager_key: "ai_isa",
      subject_type: "agent_client_message", subject_id: mid, idempotency_key: `authority:machine_release:${mid}:in-flight`, attempts: 1, detail: { grant_id: grantId }, created_at: iso(0), updated_at: iso(0),
    })
    const capFn = fn(AUTH, "machineGrantReleaseWithinCap")
    const machineRel = (mid: string) => (release ? quiet(() => release({ brokerageId: BA, messageId: mid, actor: { kind: "ai_isa" } })) : Promise.resolve({ r: null as any, threw: "absent" }))

    // (A) one cap hold, then the person approves.
    fresh()
    const g = await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 1 })
    const gid = String((g.r as any)?.grantId ?? "")
    Q.mem.tables.agent_action_ledger.push(inFlight(gid, M.M4))
    const held1 = await machineRel(M.M2)
    const resv = reservation(M.M2)[0]
    check("MN2b P1-3 NEGATIVE (RED AT BASE) the AI ISA's release reaches the grant's daily cap inside its claim (another send's release is in flight): nothing is sent, and NO row is left on the decision key a person's card takes — the hold settles on the machine's own key, skipped (daily_cap_reached), never failed",
      !!release && refused(held1) && /daily cap/.test(errOf(held1)) && sendsTo(C.C2) === 0 && decisionRows(M.M2).length === 0 && resv?.status === "skipped" && resv?.outcome === "daily_cap_reached" && resv?.actor_manager_key === "ai_isa",
      { held: errOf(held1), decisionRows: decisionRows(M.M2).map((r) => [r.status, r.actor_manager_key, r.action]), reservation: resv ? [resv.status, resv.outcome] : null })
    const person = await approve(U.OWN, M.M2)
    const drow = decisionRows(M.M2)[0]
    check("MN2b P1-3 POSITIVE (RED AT BASE) the owner then approves the same message through their card: sent once, approved_by = the owner, and the decision row is THEIRS — actor the owner (no manager key), action authority.decision.execute, no grant id, executed",
      !refused(person) && sendsTo(C.C2) === 1 && rowOf("agent_client_messages", M.M2)?.approved_by === U.OWN && decisionRows(M.M2).length === 1
        && drow?.status === "executed" && drow?.actor_type === "user" && drow?.actor_user_id === U.OWN && !drow?.actor_manager_key && drow?.action === "authority.decision.execute" && drow?.detail?.grant_id === undefined,
      { person: errOf(person) || "decided", row: drow ? { status: drow.status, actor: drow.actor_type, user: drow.actor_user_id, mgr: drow.actor_manager_key, action: drow.action, grant: drow.detail?.grant_id } : null })
    const counted = capFn ? (await quiet(() => capFn(Q.mem, { brokerageId: BA, grantId: gid, maxPerDay: 5 }))).r as any : null
    const execUnder = L().filter((r) => r.action === "authority.machine_release.approve" && r.status === "executed" && r.detail?.grant_id === gid).length
    check("MN2b P1-3 NEGATIVE (RED AT BASE) the person's approval never counts against the AI ISA's grant: today's releases under it are the one in flight only (counted 1), and no executed release receipt names the grant",
      counted?.ok === true && counted?.counted === 1 && execUnder === 0, { counted, execUnder })

    // (B) no lockout: three machine cap holds on one message, then the person approves.
    fresh()
    const gB = await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 1 })
    Q.mem.tables.agent_action_ledger.push(inFlight(String((gB.r as any)?.grantId ?? ""), M.M4))
    for (let i = 0; i < 4; i++) await machineRel(M.M6)
    const resB = reservation(M.M6)[0]
    const personB = await approve(U.OWN, M.M6)
    check("MN2b P1-3 NEGATIVE (RED AT BASE) four machine cap holds on one message never lock the person out: the machine's own receipt is skipped (re-claimed each time, never failed), the person's key is untouched, and the owner's approval then goes through — sent once",
      resB?.status === "skipped" && Number(resB?.attempts) >= 4 && !refused(personB) && sendsTo(C.C6) === 1 && decisionRows(M.M6).length === 1 && decisionRows(M.M6)[0]?.actor_user_id === U.OWN,
      { reservation: resB ? [resB.status, resB.attempts] : null, person: errOf(personB) || "decided", rows: decisionRows(M.M6).map((r) => [r.status, r.actor_user_id, r.attempts]) })

    // (C) no overshoot across days: held yesterday, re-claimed and released today — it counts TODAY.
    for (const maxPerDay of [1, 2]) {
      fresh()
      const gC = await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay })
      const inF = inFlight(String((gC.r as any)?.grantId ?? ""), M.M4)
      Q.mem.tables.agent_action_ledger.push(inF)
      if (maxPerDay === 2) Q.mem.tables.agent_action_ledger.push({ ...inFlight(String((gC.r as any)?.grantId ?? ""), M.M7), id: id("8", 120) })
      const y1 = await machineRel(M.M2)
      // A DAY PASSES (SIMULATED): every receipt so far moves back 24 hours; the in-flight claims settle yesterday (no longer in flight).
      for (const r of L()) {
        for (const c of ["created_at", "updated_at", "settled_at"]) if (r[c]) r[c] = new Date(Date.parse(String(r[c])) - DAY).toISOString()
        if (String(r.idempotency_key ?? "").endsWith(":in-flight")) r.status = "skipped"
      }
      const t1 = await machineRel(M.M2)
      const t2 = await machineRel(M.M5)
      const today = Date.UTC(new Date(NOW).getUTCFullYear(), new Date(NOW).getUTCMonth(), new Date(NOW).getUTCDate())
      const m2row = reservation(M.M2)[0]
      const sentToday = [C.C2, C.C5].filter((c) => sendsTo(c) === 1).length
      if (maxPerDay === 1) {
        check("MN2b P1-3 NEGATIVE (RED AT BASE) no overshoot across days: a release held by the cap YESTERDAY and re-claimed TODAY counts today (its receipt keeps yesterday's created_at; updated_at is today) — with a cap of one a day, the next release today is held: one send today, not two",
          refused(y1) && !refused(t1) && Date.parse(String(m2row?.created_at)) < today && Date.parse(String(m2row?.updated_at)) >= today && m2row?.status === "executed" && refused(t2) && /daily cap/.test(errOf(t2)) && sentToday === 1,
          { y1: errOf(y1), t1: errOf(t1) || "released", t2: errOf(t2) || "released", m2: m2row ? { c: m2row.created_at, u: m2row.updated_at, s: m2row.status } : null, sentToday })
      } else {
        check("MN2b P1-3 POSITIVE CONTROL the same two days under a cap of two a day: both of today's releases go — the cap counts, it does not simply refuse",
          refused(y1) && !refused(t1) && !refused(t2) && sentToday === 2, { y1: errOf(y1), t1: errOf(t1) || "released", t2: errOf(t2) || "released", sentToday })
      }
    }

    // (D) the machine never re-claims a decision row a PERSON left.
    fresh()
    await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], maxPerDay: 5 })
    const seen = await cards(U.OWN)
    const rev7 = String(seen?.cards?.[M.M7]?.revision ?? "")
    Q.mem.tables.agent_action_ledger.push({ id: id("8", 121), brokerage_id: BA, action: "authority.decision.execute", status: "failed", actor_type: "user", actor_user_id: U.OWN, actor_manager_key: null, subject_type: "agent_client_message", subject_id: M.M7, idempotency_key: `authority:decide:client_message:${M.M7}:${rev7}`, attempts: 1, detail: { verdict: "approve", revision: rev7 }, created_at: iso(-HOUR), updated_at: iso(-HOUR) })
    const mD = await machineRel(M.M7)
    const pRow = decisionRows(M.M7)[0]
    check("MN2b P1-3 NEGATIVE (RED AT BASE) a decision row a PERSON left (their attempt that did not complete) is never re-claimed by the AI ISA: held ('a person has already acted'), nothing sent, the row still the person's",
      !!rev7 && refused(mD) && /person has already acted/i.test(errOf(mD)) && sendsTo(C.C7) === 0 && pRow?.actor_user_id === U.OWN && !pRow?.actor_manager_key && pRow?.status === "failed",
      { rev7, machine: errOf(mD) || "released", row: pRow ? [pRow.status, pRow.actor_user_id, pRow.actor_manager_key] : null })
    const mOk = await machineRel(M.M1)
    check("MN2b P1-3 POSITIVE CONTROL (both trees) a message no person has touched is still released by the AI ISA under the grant: sent once",
      !refused(mOk) && sendsTo(C.C1) === 1, { machine: errOf(mOk) || "released" })
  }

  // ═══ QZ04 — a missing broker delegates; money and legal authority stay protected ═════════════════════════════════════════
  section("QZ04 · a missing broker delegates in scope; irreversible money and legal authority stay protected")
  {
    fresh()
    for (const r of Q.mem.tables.organization_members) if (r.user_id === U.BRK1 || r.user_id === U.AG1) r.permissions = { decision_coverage: { away_from: iso(-DAY), away_until: iso(4 * DAY), backup_user_ids: [], competencies: [] } }
    const sel = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M1 } }))).r as any : null
    const fin = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "finance", resource: { kind: "scope", officeId: LA1 } }))).r as any : null
    check("QZ04 POSITIVE with office 1's broker and the assigned agent away, the routine decision goes to another available person in that scope (team lead, compliance officer or the owner), and office 1's finance falls to a finance admin — never to a compliance officer or a team lead",
      ready && !!sel?.decided && [U.LEAD1, U.CO1, U.CO1B, U.OWN].includes(sel.decided.userId) && !!fin?.decided && ["broker_owner", "broker", "admin"].includes(fin.decided.seat) && fin.eligible.every((c: any) => !["compliance_officer", "team_lead"].includes(c.seat)),
      { routine: sel?.decided?.name, finance: fin?.decided?.seat })
    const disb = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.OWN, brokerageId: BA }, { domain: "finance", officeId: LA2, act: "disbursement" }))).r as any : null
    const pub = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "high_risk", resource: { kind: "scope", act: "public_release" } }))).r as any : null
    const baDisb = authorize ? (await quiet(() => authorize(Q.mem, { brokerageId: BA, userId: U.BADM2, domain: "finance", resource: { kind: "scope", officeId: LA2, act: "disbursement" } }))).r as any : null
    check("QZ04 NEGATIVE where money goes stays protected — a broker admin may not release a disbursement even in their own office, the inspector lists no compliance officer or team lead as able to; a public release has NO tenant decider (escalated, never the owner by default)",
      ready && baDisb?.ok === false && /money goes|documented authority/.test(String(baDisb?.reason)) && disb?.ok && !(disb.people ?? []).some((p: any) => p.may && /compliance|team lead|broker admin/.test(p.seatWords)) && pub?.decided === null && pub?.escalated === true,
      { baDisb: baDisb?.reason, pub: pub?.reason })
  }

  // ═══ QZ31 — two or more holders of the same role, concurrently ═══════════════════════════════════════════════════════════
  section("QZ31 · two holders of the same role, concurrently")
  {
    fresh()
    const a = await cards(U.CO1), b = await cards(U.CO1B)
    for (let i = 0; i < 3; i++) await quiet(() => select!(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "scope", officeId: LA1 }, record: "route" }))
    const r1 = select ? (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "transaction_evidence", resource: { kind: "scope", officeId: LA1, act: "verify" } }))).r as any : null
    check("QZ31 POSITIVE two compliance officers of office 1 both hold office 1's cards (neither is the 'only' one); for an office-1 review both are eligible and ranked by the same rule",
      ready && holds(a, M.M1) && holds(b, M.M1) && !!r1 && [U.CO1, U.CO1B].every((u) => r1.eligible.some((c: any) => c.userId === u)), { a: a?.actionIds?.length, b: b?.actionIds?.length, eligible: r1?.eligible?.map((c: any) => c.name) })
    fresh()
    Q.seat = null; Q.seatQueue = [U.CO1, U.CO1B]
    const both = await quiet(() => Promise.all([DOORM.approveAgentAction({ queue: "client_message", actionId: M.M1 }), DOORM.approveAgentAction({ queue: "client_message", actionId: M.M1 })]))
    const res = (both.r ?? []) as any[]
    check("QZ31 NEGATIVE the two officers pressing approve together produce ONE send and ONE claim — the second is told who holds it",
      ready && sendsTo(C.C1) === 1 && res.filter((r) => r?.ok === true).length === 1 && ledger("authority.decision.execute").filter((r: Row) => r.subject_id === M.M1).length === 1, res.map((r) => r?.ok ?? r?.error))
  }

  // ═══ QZ31 (cross-lane QC1) — the desks people hold: the primary before the backup, a desk never reaches past its scope ═══════
  // Lane QC1 records several holders of one desk in one office (organization_members.permissions.responsibilities — a primary and
  // a backup, with dates); the one selection reads them through lib/kernel/resolve-user-office.ts listResponsibilityHolders.
  section("QZ31 · desk responsibilities (lane QC1) read by the one selection — the primary holder first, a desk only where it is held")
  {
    const desk = (role: string, standing: string) => ({ role, standing, effective_from: iso(-30 * DAY).slice(0, 10), effective_to: null, granted_by: U.OWN, granted_at: iso(-30 * DAY) })
    const pickOf = (r: any) => (r?.ok ? r.decided?.userId ?? null : null)
    const officeSel = async (office: string) => (select ? ((await quiet(() => select(Q.mem, { brokerageId: BA, domain: "transaction_evidence", resource: { kind: "scope", officeId: office, act: "verify" } }))).r as any) : null)
    fresh()
    const before = await officeSel(LA1)
    rowOf("organization_members", id("9", 10)).permissions = { responsibilities: [desk("compliance_officer", "primary")] } // Cyrus — primary
    rowOf("organization_members", id("9", 9)).permissions = { responsibilities: [desk("compliance_officer", "backup")] }  // Cora — backup
    const after = await officeSel(LA1)
    const order = ((after?.eligible ?? []) as any[]).map((c) => c.userId)
    const cyrus = (after?.eligible ?? []).find((c: any) => c.userId === U.CO1B), cora = (after?.eligible ?? []).find((c: any) => c.userId === U.CO1)
    check("QZ31 POSITIVE the primary holder of the office's compliance desk is ranked first and decides; the backup holder stays eligible but ranks after everyone without a desk — the reason names the standing (before the desks were recorded, the same review went to someone else)",
      !!after?.ok && pickOf(after) === U.CO1B && cyrus?.standing === "primary" && cora?.standing === "backup" && order.indexOf(U.CO1) === order.length - 1 && /primary compliance officer here/.test(String(cyrus?.why)) && pickOf(before) !== U.CO1B,
      { before: rowOf("users", pickOf(before))?.first_name ?? null, after: rowOf("users", pickOf(after))?.first_name ?? null, order: order.map((u) => rowOf("users", u)?.first_name), why: cyrus?.why })
    // A backup compliance desk held in the SOUTH office (Cleo's South office membership) — eligible there, never in the North.
    fresh()
    rowOf("organization_members", id("9", 11)).permissions = { responsibilities: [desk("compliance_officer", "backup")] }
    const south = await officeSel(LA2), north = await officeSel(LA1)
    const cleoSouth = (south?.eligible ?? []).find((c: any) => c.userId === U.CO2)
    const cleoNorth = [...(north?.eligible ?? []), ...(north?.excluded ?? [])].find((c: any) => c.userId === U.CO2)
    check("QZ31 NEGATIVE a backup desk held in one office reaches nothing in another: the South office's backup compliance officer is not eligible for a North office review (control: eligible for the South one, as the backup)",
      !!south?.ok && !!north?.ok && cleoSouth?.eligible === true && cleoSouth?.standing === "backup" && cleoNorth?.eligible === false && !(north?.eligible ?? []).some((c: any) => c.userId === U.CO2),
      { south: cleoSouth ? `${cleoSouth.why} · ${cleoSouth.standing}` : null, north: cleoNorth?.why ?? null })
    // A refused read of the desks refuses the selection — "nobody holds a desk" is never what an unreadable record says.
    fresh()
    const HOLDER_COLS = "id, user_id, scope_kind, location_id, team_id, permissions"
    const deny = (): any => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => void) => res({ data: null, error: { message: "permission denied for table organization_members", code: "42501" } }) : () => deny()) })
    const memFrom = Q.mem.from.bind(Q.mem)
    let deniedReads = 0
    Q.mem.from = (t: string) => {
      const qb = memFrom(t)
      if (t !== "organization_members") return qb
      const sel = qb.select.bind(qb)
      qb.select = (cols: string, ...rest: unknown[]) => (cols === HOLDER_COLS ? (deniedReads++, deny()) : sel(cols, ...rest))
      return qb
    }
    const refusedSel = await officeSel(LA1)
    const refusedMsg = select ? ((await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M1 } }))).r as any) : null
    Q.mem.from = memFrom
    const control = await officeSel(LA1)
    check("QZ31 NEGATIVE a refused read of the desk assignments refuses the selection with its reason (office review and client message alike) — never \"nobody holds it\" (control: the same selection with the read allowed answers)",
      deniedReads >= 2 && refusedSel?.ok === false && /desk assignments could not be read/.test(String(refusedSel?.reason)) && refusedMsg?.ok === false && control?.ok === true,
      { deniedReads, office: refusedSel?.reason ?? refusedSel, message: refusedMsg?.reason ?? refusedMsg, control: control?.ok })
  }

  // ═══ QZ33 — continuity: backup, escalation, claims, revoked actors ═══════════════════════════════════════════════════════
  section("QZ33 · continuity — backup, escalation, one side effect, the revoked actor")
  {
    fresh()
    await as(U.AG1, () => setCoverage?.({ awayFrom: iso(-HOUR), awayUntil: iso(2 * DAY), backupUserIds: [U.CO1] }))
    const s = sweep ? await quiet(() => sweep(BA, Q.mem, { escalationHours: 1 })) : { r: null, threw: "absent" }
    const tier1 = (Q.mem.tables.notifications ?? []).filter((n: Row) => n.entity_id === M.M1 && n.type === "approval_needed").map((n: Row) => n.user_id)
    const tier2 = (Q.mem.tables.notifications ?? []).filter((n: Row) => n.entity_id === M.M1 && n.type === "approval_escalation").map((n: Row) => n.user_id)
    check("QZ33 POSITIVE the approval sweep routes through the one selection: the away agent's recorded backup (an office-1 compliance officer) is alerted first, the escalation goes only to people who may decide it in scope — never office 2's people, never another tenant's",
      !!sweep && tier1.length === 1 && tier1[0] === U.CO1 && tier2.length >= 1 && !tier2.includes(U.CO2) && !tier2.includes(U.BADM2) && !tier2.includes(U.LEAD2) && !tier2.includes(U.AG1) && (s.r as any)?.agentAlerts >= 1,
      { sweep: s.r ?? s.threw, tier1, tier2 })
    fresh()
    for (const r of Q.mem.tables.organization_members) if (r.user_id === U.AG1) r.permissions = { decision_coverage: { away_from: iso(-DAY), away_until: iso(4 * DAY), backup_user_ids: [], competencies: [] } }
    await quiet(() => select!(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.MTC }, record: "route" }))
    const tcRouted = ledger("authority.decision.route").find((r: Row) => r.subject_id === M.MTC)?.detail?.assignee_user_id
    rowOf("users", U.TC1).deleted_at = iso(-HOUR)
    const late = await approve(U.TC1, M.MTC)
    check("QZ33 NEGATIVE a removed coordinator cannot execute the decision queued for them (the assigned agent is away, so it was routed to the coordinator) — refused at execution and handed on to someone else in scope; 0 sends",
      ready && tcRouted === U.TC1 && refused(late) && /removed/.test(errOf(late)) && /handed to/.test(errOf(late)) && Q.sends.length === 0, { routed: tcRouted, refusal: errOf(late) })
  }

  // ═══ QZ33 (coordinator follow-up) — open escalations on a screen: who it waits on, why, since when — for the people who may act ══
  section("QZ33 · open escalations — who each waits on, why and since when, shown only to the people who may decide it")
  {
    const listEsc = fn(AUTH, "listOpenEscalationsForActor")
    const escFor = async (seat: string, b = BA) => (listEsc ? ((await quiet(() => listEsc(Q.mem, { userId: seat, brokerageId: b }))).r as any) : null)
    fresh()
    // Office 2's message M2 (Abe's client, team 2): everyone who may decide it is handed past (the reroute shape) → an escalation.
    const pre = select ? ((await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M2 } }))).r as any) : null
    const everyone = ((pre?.eligible ?? []) as any[]).map((c) => c.userId)
    await quiet(() => select!(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M2 }, record: "route", excludeUserIds: everyone }))
    const escRow = ledger("authority.decision.escalate").find((r: Row) => r.subject_id === M.M2)
    const lead2 = await escFor(U.LEAD2), own = await escFor(U.OWN), lead1 = await escFor(U.LEAD1), ag1 = await escFor(U.AG1), ownB = await escFor(U.OWNB, BB)
    const it = lead2?.items?.[0]
    check("QZ33 POSITIVE an open escalation is listed for the people who may decide it — office 2's team lead and the owner — with the decision in words, who it waits on, why it escalated and since when",
      !!escRow && lead2?.ok === true && lead2.items.length === 1 && own?.ok === true && own.items.length === 1 && /^An email to /.test(String(it?.label)) && /Abe/.test(String(it?.waitingOn)) &&
        String(it?.why ?? "").length > 10 && /\b20\d\d\b — (less than an hour|\d+ hours?)$/.test(String(it?.since)),
      { escalated: !!escRow, lead2: lead2?.items ?? lead2, owner: own?.items?.length ?? own })
    check("QZ33 NEGATIVE the escalation is not shown to anyone who may not decide it: the other team's lead and an unrelated agent see none (it is counted as not theirs), and another tenant's owner sees none",
      lead1?.ok === true && lead1.items.length === 0 && lead1.notYours === 1 && ag1?.ok === true && ag1.items.length === 0 && ownB?.ok === true && ownB.items.length === 0,
      { lead1: lead1?.items?.length ?? lead1, ag1: ag1?.items?.length ?? ag1, otherTenant: ownB?.items?.length ?? ownB })
    // It closes when it is handed to someone (a later route) — and the list says so by dropping it.
    await new Promise((r) => setTimeout(r, 5))
    await quiet(() => select!(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M2 }, record: "route" }))
    const closed = await escFor(U.LEAD2)
    fresh()
    await quiet(() => select!(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M2 }, record: "route", excludeUserIds: everyone }))
    const decided = await approve(U.AG2, M.M2)
    const afterDecision = await escFor(U.LEAD2)
    check("QZ33 POSITIVE an escalation closes when someone is routed it or it is decided — it leaves the list (read back from the ledger and the message)",
      closed?.ok === true && closed.items.length === 0 && !refused(decided) && afterDecision?.ok === true && afterDecision.items.length === 0,
      { routed: closed?.items?.length ?? closed, decided: errOf(decided) || "ok", afterDecision: afterDecision?.items?.length ?? afterDecision })
    // A refused read is said, never "nothing escalated".
    fresh()
    ;(Q.mem as any).from = ((orig) => (t: string) => (t === "agent_action_ledger" ? { select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: null, error: { message: "permission denied", code: "42501" } }) }) }) }) }) }) } : orig(t)))(Q.mem.from.bind(Q.mem))
    const unreadable = await escFor(U.OWN)
    check("QZ33 NEGATIVE an unreadable escalation record refuses with its reason — the screen never shows \"nothing escalated\" when it could not look",
      unreadable?.ok === false && /could not be read/.test(String(unreadable?.reason)), unreadable)
  }

  // ═══ QZ34 / QZ32 — multiple responsibilities, context-appropriate; list, details, decision cards, mobile ═══════════════════
  section("QZ34 · several responsibilities keep only context-appropriate permissions (door, list, details, cards, mobile)  ·  QZ32 office brokers and compliance")
  {
    fresh()
    const brk1 = await cards(U.BRK1), badm2 = await cards(U.BADM2)
    const mob = mobileQueue && brk1?.ok ? await quiet(() => mobileQueue(BA, Q.mem, { onlyIds: brk1.actionIds, cards: brk1.cards })) : { r: null, threw: "absent" }
    const mobIds = ((mob.r as any)?.items ?? []).map((i: any) => i.id)
    check("QZ32 POSITIVE two office brokers in different offices each receive their own office's cards and nothing else — office 1's broker holds office 1's messages, office 2's broker admin office 2's; the mobile queue built from the same cards holds exactly those, each with why",
      ready && holds(brk1, M.M1) && !holds(brk1, M.M2) && holds(badm2, M.M2) && !holds(badm2, M.M1) && mobIds.length === brk1.actionIds.length && mobIds.includes(M.M1) && !mobIds.includes(M.M2) && /You may decide this/.test(String(((mob.r as any)?.items ?? [])[0]?.whyYou ?? "")),
      { brk1: brk1?.actionIds?.length, badm2: badm2?.actionIds?.length, mob: mobIds.length })
    const emptyMob = mobileQueue ? await quiet(() => mobileQueue(BA, Q.mem, { onlyIds: [] })) : { r: null, threw: "absent" }
    check("QZ32 NEGATIVE a person with no decisions gets an EMPTY mobile queue — never the tenant's whole queue (positive control: the unscoped load holds every pending message)",
      !!mobileQueue && ((emptyMob.r as any)?.items ?? [1]).length === 0 && (((await quiet(() => mobileQueue(BA, Q.mem))).r as any)?.items ?? []).length === Q.mem.tables.agent_client_messages.filter((r: Row) => r.brokerage_id === BA && r.status === "proposed").length, (emptyMob.r as any)?.items?.length)
    const multiDetail = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.MULTI, brokerageId: BA }, { domain: "routine_message", messageId: M.M6 }))).r as any : null
    const multiOwn = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.MULTI, brokerageId: BA }, { domain: "routine_message", messageId: M.M4 }))).r as any : null
    const crossTenant = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.OWNB, brokerageId: BB }, { domain: "routine_message", messageId: M.M1 }))).r as any : null
    check("QZ34 NEGATIVE details: the agent-and-coordinator cannot inspect a team-B decision not assigned to them, and another tenant's owner cannot inspect tenant A's — both refused; their own assigned one is answered (control)",
      ready && multiDetail?.ok === false && crossTenant?.ok === false && multiOwn?.ok === true && multiOwn.you?.may === true, { detail: multiDetail?.reason, cross: crossTenant?.reason, own: multiOwn?.you })
    const co1 = await cards(U.CO1)
    const coSee = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.CO1, brokerageId: BA }, { domain: "routine_message", messageId: M.M2 }))).r as any : null
    check("QZ34 POSITIVE a compliance officer whose membership is office 1 keeps office 1's decisions (cards) and, as a roster seat, may read who decides office 2's — but is told they may not decide it",
      ready && holds(co1, M.M1) && !holds(co1, M.M2) && coSee?.ok === true && coSee.you?.may === false && /covers other offices or teams/.test(String(coSee.you?.why)), { why: coSee?.you })
  }

  // ═══ QZ34 (cross-lane QM2) — a team move: the roster row left behind grants nothing ══════════════════════════════════════
  // Ava (agent, team 1 / North) moved to team 2 / South by her own record (users.team_id, agents.team_id, her placement); the
  // team-1 roster row the move left behind is ENDED by its window (effective_to in the past) but still flagged active — the
  // shape lane QM2's m1510 ends in the live roster. Lena leads team 1: she is Ava's FORMER team lead. Liam leads team 2.
  section("QZ34 · a team move — the roster row left behind grants the former team lead nothing (cross-lane, lane QM2)")
  {
    const approverForFn = fn(AUTH, "approverFor"), grantFn = fn(AUTH, "resolveAgentMarketingGrant")
    const grantKey = (AUTH as any)?.MARKETING_AGENT_GRANTS_KEY ?? "marketing_agent_grants"
    const moved = (grantor: string) => {
      fresh()
      Object.assign(rowOf("users", U.AG1), { team_id: TA2, location_id: LA2 })
      Object.assign(rowOf("agents", A.AG1), { team_id: TA2, location_id: LA2 })
      for (const r of Q.mem.tables.organization_members) if (r.user_id === U.AG1) Object.assign(r, { team_id: TA2, location_id: LA2 })
      Object.assign(rowOf("contacts", C.C1), { team_id: null })
      Q.mem.tables.team_members.push(
        { id: id("7", 1), brokerage_id: BA, agent_id: A.AG1, team_id: TA1, is_active: true, effective_from: iso(-400 * DAY), effective_to: iso(-3 * DAY) },
        { id: id("7", 2), brokerage_id: BA, agent_id: A.AG2, team_id: TA2, is_active: true, effective_from: iso(-400 * DAY), effective_to: null },
      )
      for (const r of Q.mem.tables.organization_members) if (r.user_id === U.TC1) r.permissions = { [grantKey]: [{
        grant_id: "g-ava-1", principal_user_id: U.AG1, principal_agent_id: A.AG1, granted_by: grantor, granted_at: iso(-10 * DAY),
        effective_from: iso(-10 * DAY), expires_at: iso(30 * DAY), kinds: ["social_post"], ops: ["prepare", "edit", "submit"], connected_account_ids: [],
      }] }
    }
    moved(U.LEAD1)
    const ap = approverForFn ? (await quiet(() => approverForFn({ brokerageId: BA, assetKind: "social_post", scope: { agentId: A.AG1 }, client: Q.mem }))).r as any : null
    const g1 = grantFn ? (await quiet(() => grantFn(Q.mem, { brokerageId: BA, staffUserId: U.TC1, principalUserId: U.AG1, op: "prepare", kind: "social_post" }))).r as any : null
    const lead1Card = await cards(U.LEAD1), lead2Card = await cards(U.LEAD2)
    moved(U.LEAD2)
    const g2 = grantFn ? (await quiet(() => grantFn(Q.mem, { brokerageId: BA, staffUserId: U.TC1, principalUserId: U.AG1, op: "prepare", kind: "social_post" }))).r as any : null
    const permitted: string[] = ap?.ok ? ap.permittedUserIds : []
    check("QZ34 NEGATIVE a former team lead whose roster row for the agent has ENDED cannot approve for that team: not among who may approve the agent's post, the borrowed grant they issued is refused as no longer covering her, and they hold no card for her client",
      !!approverForFn && !!grantFn && ap?.ok === true && !permitted.includes(U.LEAD1) && g1?.ok === false && g1?.code === "grantor" && !holds(lead1Card, M.M1),
      { permitted: permitted.map((u) => rowOf("users", u)?.first_name), grant: g1?.ok ?? null, code: g1?.code, reason: g1?.reason, lead1Card: holds(lead1Card, M.M1) })
    check("QZ34 POSITIVE (control) the agent's current team lead may approve the same post, a grant they issued is in force, and they hold the card for her client — the move re-routed authority, it did not remove it",
      ap?.ok === true && permitted.includes(U.LEAD2) && permitted.includes(U.AG1) && g2?.ok === true && holds(lead2Card, M.M1),
      { permitted: permitted.map((u) => rowOf("users", u)?.first_name), grant: g2?.ok ?? null, reason: g2?.reason, lead2Card: holds(lead2Card, M.M1) })
  }

  // ═══ the screens: what a person reads on the decision card and in the inspector ═════════════════════════════════════════
  section("Screens · the decision card's authority box and the read-only inspector (rendered)")
  {
    const React = await import("react")
    const { renderToStaticMarkup } = await import("react-dom/server")
    Q.React = React; G.React = React
    const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
    const Panel = fn(EF, "AuthorityInspectorPanel"), railFor = fn(EF, "decisionRailFor")
    fresh()
    const lead = await cards(U.LEAD1)
    const act = { id: M.M1, brokerageId: BA, status: "proposed", queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: T_PROPOSED, ageHours: 6, slaLevel: "ok", managedAgentSessionId: null, rationale: "The response deadline is close.", actionInput: { audience: "seller", channel: "email", subject: "Inspection update", body: BODY1 } }
    const rail = railFor && lead?.ok ? railFor({ actions: [act, { ...act, id: M.M2 }], userType: "team_lead", isPlatform: false, delegated: { actionIds: lead.actionIds, cards: lead.cards } }) : null
    const insp = inspect ? (await quiet(() => inspect(Q.mem, { userId: U.LEAD1, brokerageId: BA }, { domain: "campaign", act: "paid_spend" }))).r as any : null
    const html = Panel && insp?.ok ? renderToStaticMarkup(React.createElement(Panel, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }, { key: "campaign", label: "Tenant, team and office campaigns" }], chosen: "campaign", general: insp, protectedAct: null, refusal: null } })) : ""
    const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ")
    const leaks = { snake: [...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]), uuid: [...text.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g)].map((m) => m[0]) }
    check("QZ02 POSITIVE the team lead's rail is handed their own team's card (with who owns it and why they may decide) and not the other team's; the inspector renders who decides a campaign and why a team lead may not approve paid spend",
      !!rail && rail.authority.mode === "decide" && rail.actions.length === 1 && rail.actions[0].id === M.M1 && /You may decide this/.test(String(rail.actions[0].authority?.whyYou)) && /Who may decide/.test(text) && /Paid spend obligates the brokerage/.test(text),
      { mode: rail?.authority?.mode, handed: rail?.actions?.map((a: any) => a.id === M.M1 ? "M1" : "other"), text: text.slice(0, 200) })
    check("QZ34 NEGATIVE the inspector a person reads carries no stored key, enum or id (positive control: the finder sees both in a specimen)",
      html.length > 500 && leaks.snake.length === 0 && leaks.uuid.length === 0 && /\b[a-z]+(?:_[a-z]+)+\b/.test("paid_spend 11111111-0000-4000-8000-000000000001"), leaks)
    // The controls that RECORD what the rule reads (availability and backups; the AI ISA's grants), rendered from the server's answer.
    const AC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
    const Controls = fn(AC, "AuthorityControls"), ctlFor = fn(AUTH, "loadAuthorityControls")
    fresh()
    await ownerGrants({ purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"] })
    const ownCtl = ctlFor ? ((await quiet(() => ctlFor(Q.mem, { userId: U.OWN, brokerageId: BA }))).r as any) : null
    const agCtl = ctlFor ? ((await quiet(() => ctlFor(Q.mem, { userId: U.AG1, brokerageId: BA }))).r as any) : null
    const plainText = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ")
    const htmlOwn = Controls && ownCtl?.ok ? renderToStaticMarkup(React.createElement(Controls, ownCtl)) : ""
    const htmlAg = Controls && agCtl?.ok ? renderToStaticMarkup(React.createElement(Controls, agCtl)) : ""
    const pick = (c: any) => ((c?.backupChoices ?? []) as Array<{ userId: string }>).map((b) => b.userId)
    check("QZ33 POSITIVE the controls that record availability, backups and the AI ISA's grants render from the server's answer: the owner may record and revoke (the recorded grant is listed in plain words); an agent records only their own availability",
      /Your availability and stand-ins/.test(plainText(htmlOwn)) && /Record grant/.test(htmlOwn) && /Revoke/.test(htmlOwn) && /In force — deal updates, by email, to seller clients, up to \d+ a day/.test(plainText(htmlOwn)) &&
        /Your availability and stand-ins/.test(plainText(htmlAg)) && !/Record grant/.test(htmlAg) && pick(agCtl).includes(U.LEAD1),
      { owner: plainText(htmlOwn).slice(0, 160), agentSigns: agCtl?.maySignGrants, choices: pick(agCtl).length })
    const ctlLeaks = [...plainText(htmlOwn + htmlAg).matchAll(/\b[a-z]+(?:_[a-z]+)+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g)].map((m) => m[0])
    check("QZ34 NEGATIVE the controls never offer the AI ISA or the person themselves as a backup, and their words carry no stored key or id (ids are form values only)",
      !!ownCtl?.ok && !!agCtl?.ok && !pick(ownCtl).includes(U.MACH) && !pick(ownCtl).includes(U.OWN) && !pick(agCtl).includes(U.AG1) && !pick(agCtl).includes(U.MACH) && ctlLeaks.length === 0,
      { mach: pick(ownCtl).includes(U.MACH), leaks: ctlLeaks.slice(0, 5) })

    // ── THE ONE-CLICK STANDING POLICY (coordinator follow-up): offered to a seat that may sign, recorded by the click through the
    // real door (a real grant: scope, purpose, expiry, signer, ledger receipt), never offered to an agent, never recorded unasked.
    fresh()
    const own0 = ctlFor ? ((await quiet(() => ctlFor(Q.mem, { userId: U.OWN, brokerageId: BA }))).r as any) : null
    const ag0 = ctlFor ? ((await quiet(() => ctlFor(Q.mem, { userId: U.AG1, brokerageId: BA }))).r as any) : null
    const offerOwn = Controls && own0?.ok ? plainText(renderToStaticMarkup(React.createElement(Controls, { ...own0, routineGrant: own0.maySignGrants ? own0.routineGrant : null }))) : ""
    const offerAg = Controls && ag0?.ok ? plainText(renderToStaticMarkup(React.createElement(Controls, { ...ag0, routineGrant: ag0.maySignGrants ? ag0.routineGrant : null }))) : ""
    const rg = own0?.routineGrant
    const click = rg ? await as(U.OWN, () => recordGrant({ purposes: rg.purposes, channels: rg.channels, audiences: rg.audiences, maxPerDay: rg.maxPerDay, effectiveFrom: new Date().toISOString(), expiresAt: new Date(Date.now() + rg.days * DAY).toISOString() })) : { r: null, threw: "absent" }
    const stored = (((Q.mem.tables.brokerage_settings ?? [])[0]?.settings ?? {}) as any)
    const storedGrant = Object.values(stored).map((v: any) => v?.machine_grants).find(Array.isArray)?.[0] ?? null
    const receipt = ledger("authority.machine_grant.record").find((r: Row) => r.detail?.grant_id === storedGrant?.id)
    const own1 = ctlFor ? ((await quiet(() => ctlFor(Q.mem, { userId: U.OWN, brokerageId: BA }))).r as any) : null
    const offerAfter = Controls && own1?.ok ? plainText(renderToStaticMarkup(React.createElement(Controls, { ...own1, routineGrant: own1.routineGrant }))) : ""
    check("QZ03 POSITIVE the one-click \"grant a standing policy for routine AI ISA messages\" is offered to a seat that may sign it; the click records a REAL grant through the door — its purpose, channels, clients, end, signer and a ledger receipt — and the offer then says the messages are covered",
      /Grant a standing policy for routine AI ISA messages/.test(offerOwn) && /email, text message, client portal and voice drop, to buyer clients and seller clients, up to 50 a day, for 90 days/.test(offerOwn) &&
        storedGrant?.channels?.includes("voice_drop") && !storedGrant?.channels?.includes("ai_call") &&
        (click.r as any)?.ok === true && storedGrant?.purposes?.includes("ai_isa") && storedGrant?.signed_by === U.OWN && Date.parse(storedGrant?.expires_at) > Date.now() && receipt?.status === "executed" &&
        own1?.routineCovered === true && /already covers the AI ISA's own messages/.test(offerAfter) && !/Grant a standing policy/.test(offerAfter),
      { offered: /Grant a standing policy/.test(offerOwn), click: (click.r as any)?.ok ?? errOf(click), grant: storedGrant ? { purposes: storedGrant.purposes, channels: storedGrant.channels, signer: rowOf("users", storedGrant.signed_by)?.first_name } : null, receipt: receipt?.status, covered: own1?.routineCovered })
    check("QZ03 NEGATIVE the one-click grant is never offered to an agent, and nothing is recorded until a person clicks it (the controls loaded for the owner and the agent wrote no grant)",
      !!ag0?.ok && ag0.maySignGrants === false && !/Grant a standing policy/.test(offerAg) && own0?.routineCovered === false && /held for a person until a standing grant covers them/.test(offerOwn),
      { agentOffered: /Grant a standing policy/.test(offerAg), coveredBeforeClick: own0?.routineCovered })
    // TR5 — a routine grant signed without voice drop: the signer is offered the one action, anyone else reads what it covers.
    fresh()
    await as(U.OWN, () => recordGrant({ purposes: ["ai_isa"], channels: ["email", "sms", "portal"], audiences: ["buyer", "seller"], maxPerDay: 50, effectiveFrom: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 30 * DAY).toISOString() }))
    const gapHtml = async (uid: string) => { const c = ctlFor ? ((await quiet(() => ctlFor(Q.mem, { userId: uid, brokerageId: BA }))).r as any) : null; return Controls && c?.ok ? plainText(renderToStaticMarkup(React.createElement(Controls, { ...c, routineGrant: c.maySignGrants ? c.routineGrant : null }))) : "" }
    const gapOwn = await gapHtml(U.OWN), gapAg = await gapHtml(U.AG1)
    check("TR5 POSITIVE (RED AT BASE) the signer of an older routine grant is offered one action, \"Add voice drops to the standing policy\", saying the new grant keeps the cap and end date and revokes the old one",
      /Add voice drops to the standing policy/.test(gapOwn) && /same 50 a day and the same end date/.test(gapOwn) && /revokes the old one/.test(gapOwn), { gapOwn: gapOwn.slice(-600) })
    // PIN MOVED (round QZ pass 11, lane YF — owner ruling OI-P9-7: "a standing automation policy is signed by a broker, broker owner
    // or admin seat only"; a compliance officer reviews pieces and does not commit the brokerage to automated sending). The rule held
    // is unchanged: the read-only line names who can extend the grant — now the signer seats, and never the compliance officer.
    // The seat names are judged in the gap SENTENCE only: the page also renders the people picker, where a compliance officer seat
    // is listed by role and is not a claim about who may extend the grant.
    const gapLine = /does not cover voice drops[\s\S]*?can add them\./.exec(gapAg)?.[0] ?? ""
    check("TR5 NEGATIVE (RED AT BASE) an agent sees what the grant covers and who can extend it, and no action",
      /does not cover voice drops/.test(gapAg) && /A broker, the brokerage owner or an admin/.test(gapLine) && !/compliance officer/.test(gapLine) && !/Add voice drops to the standing policy/.test(gapAg), { gapLine, gapAg: gapAg.slice(-600) })
    // ── THE OPEN ESCALATIONS, rendered in the inspector (plain words: who, why, since when — no key, no id).
    fresh()
    const preE = select ? ((await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M2 } }))).r as any) : null
    await quiet(() => select!(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: M.M2 }, record: "route", excludeUserIds: ((preE?.eligible ?? []) as any[]).map((c) => c.userId) }))
    const escView = fn(AUTH, "listOpenEscalationsForActor") ? ((await quiet(() => AUTH.listOpenEscalationsForActor(Q.mem, { userId: U.LEAD2, brokerageId: BA }))).r as any) : null
    const inspL2 = inspect ? ((await quiet(() => inspect(Q.mem, { userId: U.LEAD2, brokerageId: BA }, { domain: "routine_message" }))).r as any) : null
    const escHtml = Panel && inspL2?.ok && escView?.ok ? renderToStaticMarkup(React.createElement(Panel, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general: inspL2, protectedAct: null, refusal: null, escalations: { items: escView.items, refusal: null } } })) : ""
    const escText = plainText(escHtml)
    const escLeaks = [...escText.matchAll(/\b[a-z]+(?:_[a-z]+)+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g)].map((m) => m[0])
    check("QZ33 POSITIVE the inspector renders the viewer's open escalations — the decision, who it waits on, why, and since when — in plain words with no stored key or id",
      /Open escalations/.test(escText) && /Waiting on/.test(escText) && /Since/.test(escText) && /An email to/.test(escText) && (escHtml.match(/data-escalation="open"/g) ?? []).length === 1 && escLeaks.length === 0,
      { text: escText.slice(escText.indexOf("Open escalations"), escText.indexOf("Open escalations") + 400), leaks: escLeaks.slice(0, 5) })

    // ── THE NEXT BEST ACTION AND THE RAIL AGREE (lane QU0 cross-lane): for the same item, the dark card's verdict ("Decide now" or
    // "not yours") is the rail's — the card is in the rail exactly when the panel offers "Decide now". Both rendered together,
    // as the page renders them, from the delegated cards of the one selection, for a team lead, an office broker and the owner;
    // each seat meets an item it may decide (office 1, team A) and the owner and none of the others an item from office 2.
    const verdictFor = fn(EF, "nextActionVerdictFor"), Rail = fn(AC, "DecisionRail"), Provider = fn(AC, "DecisionQueueProvider")
    const itemFor = (mid: string) => ({
      rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "1 approval past the SLA",
      why: "The managers drafted it; nothing reaches a client until a person releases it.", count: 1, exposureCents: null, oldestAt: T_PROPOSED,
      evidence: { table: "approval queues", filter: "past the response target", count: 1, via: "the approval queues", ids: [mid] },
      door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, managers: ["deal_coordinator"],
    })
    const viewFor = (mid: string) => ({
      headline: "", scope: "brokerage", exceptions: [itemFor(mid)], categories: [{ key: "human_intervention", label: "Opportunities needing a human", status: "published", count: 1 }],
      activity: { status: "counted", total: 3, windowStart: iso(-DAY), windowEnd: iso(0), windowSource: "last_visit", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] },
      handledAutomatically: { total: 3, buckets: [], unbucketed: 0 },
    })
    const seats: Array<[string, string, string]> = [["team lead", U.LEAD1, "team_lead"], ["office broker", U.BRK1, "broker"], ["owner", U.OWN, "broker_owner"]]
    const agree: Array<Record<string, unknown>> = []
    for (const [who, seat, userType] of seats) {
      for (const mid of [M.M1, M.M2]) {
        fresh()
        const mine = await cards(seat)
        const actions = [{ ...act, id: M.M1 }, { ...act, id: M.M2, actionInput: { ...act.actionInput, body: "A different client's update." } }]
        const r = railFor && mine?.ok ? railFor({ actions, userType, isPlatform: false, delegated: { actionIds: mine.actionIds, cards: mine.cards } }) : null
        let v = verdictFor && r ? verdictFor({ item: itemFor(mid), rail: r }) : null
        if (v && !v.mayDecide && select) {
          const sel = (await quiet(() => select(Q.mem, { brokerageId: BA, domain: "routine_message", resource: { kind: "client_message", id: mid }, record: "none" }))).r as any
          v = { ...v, decidedBy: sel?.ok && sel.decided ? `${sel.decided.name} (${sel.decided.seatWords})` : null }
        }
        const page = r && Rail && Provider && EF.ExceptionsFirstPanel ? renderToStaticMarkup(React.createElement(Provider, { initial: r.actions, live: r.authority.mode === "decide" },
          React.createElement(EF.ExceptionsFirstPanel, { view: viewFor(mid), shape: "brokerage", scopeLabel: "Brokerage — all locations", now: new Date(NOW), rail: React.createElement(Rail, { authority: r.authority, heldSendTotals: null, autoHandled: null }), verdict: v }))) : ""
        const panelSays = /data-verdict="decide"/.test(page) ? "decide" : /data-verdict="not-yours"/.test(page) ? "not-yours" : "none"
        const railHolds = !!r && r.authority.canDecide && r.actions.some((a: any) => a.id === mid)
        const bodyShown = mid === M.M1 ? BODY1.slice(0, 30) : "A different client's update."
        const cardShown = plainText(page).includes(bodyShown)
        const sentence = plainText(page).match(/Not yours to decide — [^.]*\./)?.[0] ?? null
        agree.push({ who, item: mid === M.M1 ? "office 1" : "office 2", panelSays, railHolds, cardShown, sentence })
      }
    }
    const expected: Record<string, [string, string]> = { "team lead": ["decide", "not-yours"], "office broker": ["decide", "not-yours"], owner: ["decide", "decide"] }
    const same = agree.length === 6 && agree.every((x) => (x.panelSays === "decide") === x.railHolds && x.railHolds === x.cardShown)
    const asRuled = agree.every((x) => x.panelSays === expected[String(x.who)][x.item === "office 1" ? 0 : 1])
    check("QZ02 POSITIVE the next best action and the rail agree for the same item: the dark card offers \"Decide now\" exactly when the rail shows that item's card to this viewer — team lead, office broker and owner, an item each may decide and one only the owner may",
      !!verdictFor && same && asRuled, verdictFor ? agree : absent("nextActionVerdictFor"))
    const named = agree.filter((x) => x.panelSays === "not-yours")
    check("QZ34 NEGATIVE an item that is not the viewer's is never offered as \"Decide now\": the dark card says it is not theirs and names who the one selection routes it to (the client's own agent, first by assignment), and no card offers to decide it",
      !!verdictFor && named.length === 2 && named.every((x) => /^Not yours to decide — it goes to Abe \S+ \(agent\)\.$/.test(String(x.sentence)) && x.cardShown === false),
      verdictFor ? named : absent("nextActionVerdictFor"))
  }

  // ═══ QZ31 — several admin seats: the owner of record is read from the tenant-creation record, never guessed as the oldest seat ═
  section("QZ31 · several admin seats — the owner of record (entitlement row, stall nudge, billing repair) is the one the creation record names")
  {
    const RUO = await load("lib/kernel/resolve-user-office.ts")
    const AIT = await load("lib/entitlements/ai-subscription-tier.ts")
    const STALL = await load("lib/onboarding/subscriber-stall.ts")
    const ownerSeat = fn(RUO, "resolveOwnerOfRecordSeat"), syncTier = fn(AIT, "syncAiSubscriptionTier"), stallSweep = fn(STALL, "runSubscriberStallSweep")
    const OX = id("d", 1), OY = id("d", 2), OZ = id("d", 3)
    const O = { OLD: id("f", 1), OWN: id("f", 2), OLDY: id("f", 3), Z1: id("f", 4), Z2: id("f", 5) }
    const seat = (uid: string, b: string, t: string, created_at: string, first: string): Row =>
      ({ id: uid, brokerage_id: b, user_type: t, first_name: first, email: `owner${uid.slice(-2)}@example.test`, created_at, deleted_at: null })
    const tenant = (bid: string, name: string, billing_metadata: Row): Row =>
      ({ id: bid, name, email: `desk${bid.slice(-2)}@example.test`, created_at: iso(-4 * DAY), onboarding_status: "pending", plan_tier: "team", is_demo: false, billing_metadata })
    const ownerWorld = (refuse?: Record<string, string>) => memSupabase({
      brokerages: [
        // Fir: an imported admin seat predates the owner's own; the creation record names the owner.
        tenant(OX, "Fir Realty", { provisioning: { owner_user_id: O.OWN } }),
        // Gum: a creation record naming ANOTHER tenant's person (Fir's owner) — never honoured across tenants.
        tenant(OY, "Gum Realty", { provisioning: { owner_user_id: O.OWN } }),
        // Hazel: predates the creation record — the oldest admin seat stands in, as before.
        tenant(OZ, "Hazel Homes", {}),
      ],
      users: [
        seat(O.OLD, OX, "admin", "2025-01-01T00:00:00.000Z", "Imogen"), seat(O.OWN, OX, "broker_owner", "2026-01-01T00:00:00.000Z", "Faye"),
        seat(O.OLDY, OY, "admin", "2025-02-01T00:00:00.000Z", "Gus"),
        seat(O.Z1, OZ, "admin", "2025-03-01T00:00:00.000Z", "Hal"), seat(O.Z2, OZ, "broker_owner", "2026-03-01T00:00:00.000Z", "Hope"),
      ],
      subscriptions: [], ai_subscription_tier: [], notifications: [],
    }, { uuidIds: true, ...(refuse ? { refuse } : {}) }) as any
    const tierOf = (w: any, b: string) => ((w.tables.ai_subscription_tier ?? []) as Row[]).find((r) => r.brokerage_id === b) ?? null
    const bellsOf = (w: any, b: string) => ((w.tables.notifications ?? []) as Row[]).filter((r) => r.brokerage_id === b).map((r) => r.user_id)

    const w = ownerWorld()
    const tierX = syncTier ? await quiet(() => syncTier(w, { brokerageId: OX, tier: "team", mode: "fill_absent" })) : null
    const tierY = syncTier ? await quiet(() => syncTier(w, { brokerageId: OY, tier: "team", mode: "fill_absent" })) : null
    const tierZ = syncTier ? await quiet(() => syncTier(w, { brokerageId: OZ, tier: "team", mode: "fill_absent" })) : null
    const mailed: Array<Record<string, unknown>> = []
    const swept = stallSweep ? await quiet(() => stallSweep(w, new Date(NOW), {
      resolveRep: async () => ({ userId: "platform-rep", brokerageId: "platform" }), dispatch: async (p: Record<string, unknown>) => { mailed.push(p); return { success: true } },
      notifyStaff: async () => 0, brandName: "The Platform", appUrl: "https://app.example.test",
    })) : null
    const mailTo = (b: string) => mailed.map((p) => String(p.to ?? "")).filter((t) => (w.tables.users as Row[]).some((u) => u.email === t && u.brokerage_id === b))
    const fir = ownerSeat ? await quiet(() => ownerSeat(w, OX, { roster: ["admin", "broker_owner", "broker", "broker_admin"] })) : null
    check("QZ31 POSITIVE several admin seats: the AI entitlement row and the stall nudge (email and bell) go to the owner the tenant-creation record names, not the older imported admin seat — the one owner-of-record reader says it read the record (read back)",
      !!ownerSeat && (fir?.r as any)?.basis === "owner_of_record" && (fir?.r as any)?.seat?.id === O.OWN && tierOf(w, OX)?.admin_user_id === O.OWN && bellsOf(w, OX).join() === O.OWN && mailTo(OX).join() === `owner${O.OWN.slice(-2)}@example.test`,
      ownerSeat ? { tier: tierOf(w, OX)?.admin_user_id, bells: bellsOf(w, OX), mail: mailTo(OX), tierX: tierX?.r ?? tierX?.threw, swept: swept?.r ?? swept?.threw } : absent("resolveOwnerOfRecordSeat"))
    const gum = ownerSeat ? await quiet(() => ownerSeat(w, OY, { roster: ["admin", "broker_owner", "broker", "broker_admin"] })) : null
    const refusedW = ownerWorld({ brokerages: "permission denied for table brokerages" })
    const tierRefused = syncTier ? await quiet(() => syncTier(refusedW, { brokerageId: OX, tier: "team", mode: "fill_absent" })) : null
    check("QZ31 NEGATIVE a creation record naming another tenant's person never picks them (Gum's row and nudge go to Gum's own seat, and the reader says it fell back); a tenant whose record cannot be read writes NO entitlement row — refused, never guessed",
      !!ownerSeat && (gum?.r as any)?.ok === true && (gum?.r as any)?.seat?.id === O.OLDY && (gum?.r as any)?.basis === "earliest_seat"
        && tierOf(w, OY)?.admin_user_id === O.OLDY && !bellsOf(w, OY).includes(O.OWN)
        && (tierRefused?.r as any)?.status === "refused" && (refusedW.tables.ai_subscription_tier ?? []).length === 0,
      ownerSeat ? { gum: gum?.r ?? gum?.threw, tierY: tierOf(w, OY)?.admin_user_id, refused: tierRefused?.r ?? tierRefused?.threw, rows: (refusedW.tables.ai_subscription_tier ?? []).length } : absent("resolveOwnerOfRecordSeat"))
    check("QZ31 POSITIVE control: a tenant that predates the creation record keeps the oldest admin seat (unchanged), for the entitlement row and the nudge alike",
      tierOf(w, OZ)?.admin_user_id === O.Z1 && bellsOf(w, OZ).join() === O.Z1, { tier: tierOf(w, OZ)?.admin_user_id, bells: bellsOf(w, OZ), tierZ: tierZ?.r ?? tierZ?.threw })
    const guess = /TENANT_ADMIN_USER_TYPES\]\)\s*\.order\("created_at",\s*\{\s*ascending:\s*true\s*\}\)\s*\.limit\(1\)/
    const sites = ["app/api/billing/webhook/route.ts", "lib/entitlements/ai-subscription-tier.ts", "lib/onboarding/subscriber-stall.ts"]
    const guessing = sites.filter((f) => guess.test(code(f)))
    const reading = sites.filter((f) => /resolveOwnerOfRecordSeat(?:<[^>]*>)?\(/.test(code(f)))
    check("QZ31 POSITIVE (source) the billing webhook's repair, the entitlement row and the stall nudge each read the owner through the one reader and none still guesses the oldest admin seat (positive control: the guess is caught in a specimen)",
      guessing.length === 0 && reading.length === 3 && guess.test(`.in("user_type", ["agent", ...TENANT_ADMIN_USER_TYPES]).order("created_at", { ascending: true }).limit(1)`), { guessing, reading })
  }

  // ── source supplements (stripped source; each with a positive control) ────────────────────────────────────────────────────
  section("Source · supplements read from stripped source")
  {
    const d = blankStrings(code("lib/providers/dispatch.ts"))
    const wired = /machineGrantCoversSend/.test(code("lib/providers/dispatch.ts")) && /autonomyDecision\(\{[^}]*machineSend[^}]*\}\)/.test(d)
    const dc = code("lib/providers/dispatch.ts")
    const calls = (dc.match(/autonomyGate\(params, "(?:email|sms|direct_mail|video)"\)/g) ?? []).length
    check("QZ03 POSITIVE the dispatcher hands the gate the machine-send facts at all four send doors (email, text, mail, video) — positive control: the bare call shape is caught",
      wired && calls === 4 && !/autonomyGate\(params\)/.test(dc) && /autonomyGate\(params\)/.test("const x = await autonomyGate(params)"), { wired, calls })
    const door = blankStrings(code(DOOR))
    const body = door.slice(door.indexOf("async function clientMessageDecision"), door.indexOf("type Reach"))
    // The route manifest (lane QU0's scanner) names the decision-seat gate on /mobile/approvals (coordinator follow-up, item 4).
    const RM = await load("scripts/preview/route-manifest.ts")
    const seatGate: RegExp | null = RM?.SIGNAL?.decisionSeatGate instanceof RegExp ? RM.SIGNAL.decisionSeatGate : null
    const mobileRow = raw("docs/operations/WAVE159-ROUTE-MANIFEST.md").split("\n").find((l) => l.startsWith("| `/mobile/approvals` |")) ?? ""
    check("QZ32 POSITIVE the route manifest names the decision-seat gate on /mobile/approvals — positive control: the recognizer finds the gate in the page's stripped source and in a specimen, and not in a bare mention of the decision table",
      !!seatGate && seatGate.test(code("app/mobile/approvals/page.tsx")) && seatGate.test("if (!a.DECISION_DOMAINS.campaign.protectedSeats.has(t)) return null") &&
        !seatGate.test("const label = DECISION_DOMAINS.routine_message.label") && /\| yes — decision-seat gate \|/.test(mobileRow),
      { recognizer: !!seatGate, row: mobileRow.slice(0, 200) })
    check("EV-AUTH-06 NEGATIVE the decision door reads the seat and tenant from the session row, never from the call's parameters (positive control: a params.role read is caught)",
      body.length > 500 && !/params\??\.(?:role|userType|user_type|brokerageId|brokerage_id)/.test(body) && /requireSessionSeat\(\)/.test(body) && /params\??\.role/.test("const r = params.role"), { len: body.length })
  }

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(failed === 0 ? "WAVE159_QA_PASS" : "WAVE159_QA_FAIL")
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`BLIND SPOTS:
  · SIMULATED — the in-memory client: no row security, no CHECKs, no triggers; the tenant / office / team / assignment predicates and the
    claim's uniqueness (agent_action_ledger.idempotency_key, modelled) are what is driven. Nothing here touched the live database.
  · MN2b P1-3 moves time by rewriting the ledger rows' timestamps back 24 hours (a day passing, SIMULATED); the in-claim cap is reached
    by a seeded in-flight receipt (another send holding its claim), not by two real concurrent sends. The fixture models the live
    ledger's defaults (attempts 1, updated_at now — read from information_schema on 2026-12-23).
  · The human ISA's assignment column (contacts.isa_user_id) is OWNER SQL m1350, NOT APPLIED: QZ02 adds it to the fixture (SIMULATED);
    every other section models the live schema without it, where the ISA's reach read is refused and the ISA decides nothing.
  · The Command Center rail's own client component (the button handler) is not clicked here — test:wave159-zc drives the rail against
    the door with each seat's cards; the mobile client's tap is not clicked either (its revision pass-through is read, not run).
  · Quiet hours are judged where the client's record PROVES they are — an explicit time zone, else a verified address — and otherwise
    conservatively across every plausible zone (lib/communication/call-compliance.ts; wave 159 lane TW: the dialling code never
    names the client's location). Only a New York number with no verified location is driven.
  · The AI ISA's contact sends are driven through sendOrHoldMachineMessage with the REAL dispatcher as its send; engageContact itself
    (model drafting, next-best-action, mission context) is not run — its three calls into that seam are read, not driven. Past the
    autonomy gate the real send continues into the grant's other gates and the provider, where the network is blocked: "not held"
    is asserted as the dispatcher's own outcome, never a delivered message.
  · A grant's daily cap counts the AI ISA's RELEASES of drafted messages and its own sends through the dispatcher (one receipt each,
    written before the send). Since round B (lane MN2, P2-4) the count runs INSIDE each claimed receipt and counts the in-flight
    claims too, so concurrent sends never exceed the cap (MN2-P2-4, driven); at the edge, sends racing for the last slot can all be
    held for that moment (under-filled, never over-filled). The in-memory client runs the burst in lockstep — real interleaving on
    the live database is not driven.
  · Onboarding a second holder of a role (QZ31) is not driven — the fixture seats them; their decisions, cards and claims are driven.
  · The AI ISA's lead touches (lib/ai-isa/lead-action-plan.ts releaseDueLeadTouches) keep the tenant's require_broker_approval rule —
    a lead is the lead desk's, not a client message; not judged here.
  · The team move (cross-lane, lane QM2) is SEEDED, not made through moveSeatToTeam: the fixture writes the moved agent's own record
    and leaves the old roster row behind with its window closed. A roster row closed only by is_active=false reads the same before
    and after this lane, so it is not the negative. The approval doors and the grant check read the team through the tenant roster
    resolver (fails closed); the one-person resolveUserTeam, which logs a refused read and falls through, is not used for authority.
  · QA-19 / QA-20 / QA-21 closed (lane AU): a recorded posture informs and never authorises (only a grant lets the AI ISA message a
    client; a posture can still hold); the cap counts every machine send under the grant whatever the posture; the voice drop asks the
    same gate (a grant must name 'voice_drop'). The voice drop is driven through orchestrateVoicedropSend with a pre-recorded preset and
    no provider key, so a drop the gate admits stops before any provider — the drop itself is never placed.
  · The AI ISA's outbound CALL (lane AU follow-up) is driven through runOutboundCallGates — the pre-dial stack placeOutboundAiCall
    runs — not through placeOutboundAiCall itself: no tenant number, no Twilio, so nothing dials. Its autonomy gate is now the
    dispatcher's (autonomyHoldFor, channel 'ai_call'); the later gates run over the in-memory tables and are judged elsewhere
    (test:outbound-call-gates). A call back the client asked for (the callback cron's 'conversation' purpose) is outside the
    grant rule, as a reply in the client's own thread is at the dispatcher.`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
