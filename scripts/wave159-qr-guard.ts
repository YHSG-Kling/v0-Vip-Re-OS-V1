#!/usr/bin/env tsx
/**
 * scripts/wave159-qr-guard.ts — WAVE 159 · ROUND QZ · LANE QR: a listing's private terms (OWNER SQL m1388, finding R2E-04, P1)
 * and a stored secret (OWNER SQL m1369) are read on the service path behind the reach rule, so neither packet breaks a reader.
 *
 *   §A  THE m1388 CENSUS, RE-DERIVED. Every chain in the tree that would be refused once m1388 Part B takes SELECT on the packet's
 *       restricted columns from the signed-in roles — a select of `*` or of a restricted column, an embed of `listings` by table
 *       name OR by a foreign-key column (`listing:listing_id(*)`), a write that asks for its row back, a restricted column in a
 *       filter, a column list held in a constant (this file's or an imported one) — found by scripts/packet-register.ts
 *       restrictedReadsIn over comment-blanked source, then its CLIENT traced through the syntax tree (makeClientTracer: a
 *       parameter is followed to every call site, through imports, dynamic imports, maps and locals). QZ28: 0 SESSION, 0 UNRESOLVED.
 *   §B  THE m1369 CENSUS, the same way, for the secret columns of the nine tables (snapshot columns minus the packet's GRANT list),
 *       plus every UPSERT that names one (an upsert reads EXCLUDED, which needs SELECT). 0 SESSION; an UNRESOLVED site is allowed
 *       only when it is a PUBLISHED escape below, keyed by file and table (never a line number), with the roots that reach it.
 *   §C  THE SHAPES THE MOVE RESTS ON: LISTING_PUBLIC_COLUMNS is the snapshot's listings columns minus the restricted list, both ways;
 *       the one system reader selects exactly the restricted list; the door's office arm is m1375's seat list.
 *   §D  POSITIVE CONTROLS: the finder, the tracer and the Part B emulation each recognise the defect they exist for (specimens
 *       written to the OS temp dir, never into the repo).
 *   §E  QZ28 DRIVEN through the REAL doors over scripts/in-memory-supabase.ts, the signed-in client EMULATING the packets (a select,
 *       filter, embed or upsert naming a narrowed column — or `*` on a narrowed table — is refused 42501, as PostgreSQL refuses it).
 *       POSITIVES run with the packets ON (the code keeps working after them). NEGATIVES run with the packets OFF — today's grants —
 *       because the finding is that today's code hands the terms to the wrong seat; each says whether it was red at base and why.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 node --conditions=react-server --import tsx scripts/wave159-qr-guard.ts
 * Red at base:  W159QR_ROOT=<pre-lane tree> NODE_OPTIONS=--max-old-space-size=3072 node --conditions=react-server --import tsx scripts/wave159-qr-guard.ts
 * The census helpers come from THIS tree's scripts/ (the instrument); the code judged comes from W159QR_ROOT (default: this tree).
 * Stubbed (counted, never a product edit): server-only, next/cache, next/headers, lib/supabase/{service,server} (the in-memory
 * client), lib/identity/get-agent-context (the session's seat), the connector gateway (counted), the kernel emit / notification
 * engine, the model router, mail dispatch and Stripe. fetch throws. No clock assertion, no random id in an assertion.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import * as PR from "./packet-register"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159QR_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const quiet = async <T,>(f: () => Promise<T>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { ok: false, success: false, __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── the packets, read from the tree judged ───────────────────────────────────────────────────────────────────────────────────
const SNAP = PR.snapshot(ROOT)
const MIGS = PR.migrations(ROOT)
const M1388 = MIGS.find((m) => m.n === 1388) ?? null
const M1369 = MIGS.find((m) => m.n === 1369) ?? null
const M1375 = MIGS.find((m) => m.n === 1375) ?? null
/** Since lane QS split the packet (2026-12-15) the column revoke and its `restricted` list live in m1472; m1388 keeps the door.
 *  A tree from before the split (the round-QZ base) still carries the list in m1388 — read it there, so the base run stays red
 *  for the code, not for a missing file. */
const M1472 = MIGS.find((m) => m.n === 1472) ?? null
const REVOKER = (M1472 && PR.restrictedListOf(M1472.sql) ? M1472 : null) ?? M1388
const TERMS = REVOKER ? PR.restrictedListOf(REVOKER.sql) : null
const SECRETS: Map<string, string[]> = M1369 ? PR.narrowedColumnsOf(M1369.sql, SNAP) : new Map()

/** m1369 sites the tracer cannot follow, PUBLISHED with the roots that reach them (keyed by file + table, never by line). Every
 *  root named builds the service client: lib/intelligence/reaper-net.ts runReaperNet (`client ?? createServiceClient()`, the cron),
 *  the manager-signals cron, lib/kernel/self-healing.ts repairs (handed the engine's service client), the twilio-sms-status webhook
 *  (`onProviderTruth(createServiceClient(), …)`). A NEW unresolved site fails until it is traced or published here with its roots. */
const M1369_ESCAPES: Record<string, string> = {
  "lib/voice/twilio-tenancy.ts#platform_credentials": "resolveTenantTwilioCreds — reached through lib/kernel/manager-signals.ts SIGNAL_HANDLERS (an Object.fromEntries spread), lib/intelligence/reaper-net.ts lanes and lib/kernel/self-healing.ts repairs: cron / worker objects whose client is the service client",
  "lib/social/inbound-social.ts#social_media_accounts": "sendInboundSocialReply — reached through lib/communications/inbound-record.ts inboundCompletionRedrivers(), an object the completion supervisor's roots (the manager-signals cron, the completion-watch workflow, the twilio-sms-status webhook) call with the service client",
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// HARNESS (installed before any product module loads)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__QR = { mem: null as MemClient | null, user: null as Row | null, session: null as Row | null, packets: { m1388: false, m1369: false }, refusedSession: [] as string[], svcReads: [] as string[], refuseSvc: null as string | null, connector: [] as Array<{ token: string | null; path: string }>, fetches: 0 }

/** Split a select list at its top-level commas / drop parenthesised parts (an embed names ANOTHER table's columns). */
const topItems = (list: string): string[] => { const out: string[] = []; let d = 0, from = 0; for (let i = 0; i < list.length; i++) { if (list[i] === "(") d++; else if (list[i] === ")") d = Math.max(0, d - 1); else if (list[i] === "," && d === 0) { out.push(list.slice(from, i)); from = i + 1 } } out.push(list.slice(from)); return out }
const outerOf = (list: string): string => { let d = 0, out = ""; for (const c of list) { if (c === "(") d++; else if (c === ")") d = Math.max(0, d - 1); else if (d === 0) out += c } return out }
const itemName = (item: string): string => item.trim().replace(/^[\w$]+\s*:\s*/, "").replace(/::\w+$/, "").replace(/!.*$/, "").split("->")[0].trim()
/** The columns of `table` the signed-in roles may NOT read while the emulated packets are ON. */
const narrowed = (table: string): string[] => [
  ...(G.__QR.packets.m1388 && TERMS && table === TERMS.table ? TERMS.restricted : []),
  ...(G.__QR.packets.m1369 ? SECRETS.get(table) ?? [] : []),
]
/** Why PostgreSQL would refuse this select of `table` (42501), or null. `*` / an empty select on a narrowed table is refused whole. */
function selectRefusal(table: string, list: string | undefined): string | null {
  const own = narrowed(table)
  const l = list ?? ""
  if (own.length) {
    const items = topItems(outerOf(l)).map((x) => x.trim()).filter(Boolean)
    if (l.trim() === "" || items.some((x) => x === "*")) return `select * on ${table}`
    const hit = own.find((c) => items.some((x) => itemName(x) === c))
    if (hit) return `select ${table}.${hit}`
  }
  for (const e of PR.embedsOf(l, table)) {
    const r = narrowed(e.table)
    if (!r.length) continue
    const inner = topItems(outerOf(e.inner)).map((x) => x.trim()).filter(Boolean)
    if (e.inner.trim() === "" || inner.includes("*")) return `embed ${e.table}(*)`
    const hit = r.find((c) => inner.some((x) => itemName(x) === c))
    if (hit) return `embed ${e.table}.${hit}`
  }
  return null
}
const FILTERS = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "is", "in", "contains", "overlaps", "not", "filter", "order", "match"])
function callRefusal(table: string, method: string, args: unknown[]): string | null {
  if (method === "select") return selectRefusal(table, args[0] as string | undefined)
  const own = narrowed(table)
  if (!own.length) return null
  if (FILTERS.has(method) && typeof args[0] === "string") { const c = itemName(args[0]); return own.includes(c) ? `${method} on ${table}.${c}` : null }
  if (method === "or" && typeof args[0] === "string") { const hit = own.find((c) => new RegExp(`(^|[,(])${c}\\.`).test(args[0] as string)); return hit ? `or on ${table}.${hit}` : null }
  if (method === "upsert") {
    const rows = (Array.isArray(args[0]) ? args[0] : [args[0]]) as Row[]
    const hit = own.find((c) => rows.some((r) => r && typeof r === "object" && c in r))
    return hit ? `upsert of ${table}.${hit} (ON CONFLICT DO UPDATE reads EXCLUDED.${hit})` : null
  }
  return null
}
/** The signed-in client: the in-memory database behind the emulated column privileges, plus the session user.
 * @proofSeam */
G.__QR.session = (): any => {
  const m = G.__QR.mem as MemClient
  const from = (table: string): any => {
    const real = (m as any).from(table)
    let why: string | null = null
    const res = (): any => ({ data: null, error: { code: "42501", message: `permission denied for table ${table} (${why}) — owner packet emulation` } })
    const p: any = new Proxy(real, {
      get(t: any, k: string | symbol) {
        const v = t[k]
        if (typeof v !== "function") return v
        if (k === "then") return (ok: any, ko: any) => (why ? Promise.resolve(res()).then(ok, ko) : v.call(t, ok, ko))
        if (k === "maybeSingle" || k === "single") return async () => (why ? res() : v.call(t))
        return (...args: unknown[]) => {
          const r = callRefusal(table, String(k), args)
          if (r && !why) { why = r; G.__QR.refusedSession.push(r) }
          v.apply(t, args)
          return p
        }
      },
    })
    return p
  }
  return { from, auth: { getUser: async () => ({ data: { user: G.__QR.user }, error: null }) } }
}
/** The service client: unaffected by any grant; every select is recorded; `refuseSvc` refuses one table (a refused read).
 * @proofSeam */
G.__QR.svc = (): any => {
  const m = G.__QR.mem as MemClient
  const refusal = (table: string): any => {
    const res = { data: null, error: { message: `permission denied (fixture refusal of ${table})`, code: "42501" } }
    const chain: any = new Proxy(function () {}, { get: (_t: any, k: string | symbol) => (k === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve(res).then(ok) : k === "maybeSingle" || k === "single" ? async () => res : () => chain), apply: () => chain })
    return chain
  }
  return {
    from: (table: string): any => {
      if (G.__QR.refuseSvc === table) return refusal(table)
      const real = (m as any).from(table)
      const p: any = new Proxy(real, {
        get(t: any, k: string | symbol) {
          const v = t[k]
          if (typeof v !== "function") return v
          if (k === "then" || k === "maybeSingle" || k === "single") return v.bind(t)
          return (...args: unknown[]) => { if (k === "select") G.__QR.svcReads.push(`${table}:${String(args[0] ?? "*")}`); v.apply(t, args); return p }
        },
      })
      return p
    },
  }
}
const S = "globalThis.__QR"
const SESSION_CTX = `export async function getAgentContext(){ const s = ${S}.session_ctx; if (!s) return { isAuthenticated: false }; return { ...s } }; export async function requireSessionAgentId(){ const s = ${S}.session_ctx; return s && s.agentId ? { ok: true, agentId: s.agentId, brokerageId: s.brokerageId, userId: s.userId } : { ok: false, error: 'no agent' } }`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.svc() }; export const createAdminClient = createServiceClient`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.session() }; export { createClient as createServerClient }`,
  "@/lib/identity/get-agent-context": SESSION_CTX,
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(req){ ${S}.connector.push({ token: req?.auth?.token ?? null, path: String(req?.path ?? '') }); return { ok: true, status: 200, data: { showings: [] } } }`,
  "@/lib/ai/models": `const no = async () => { throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export const streamTextRouted = no; export const generateAIResponse = no; export const generateSimpleText = no; export const generatePublicContent = no; export const generateOutboundMessage = no; export const AI_TASK_ROUTING = {}; export function selectModelForTask(){ return 'seam-model' }; export function modelIdentityFor(){ return { provider: 'seam', model: 'seam-model' } }; export class AIFairUseError extends Error {}`,
  "@/lib/providers/dispatch": "export const dispatchEmail = async () => ({ success: false, error: 'mail seam' }); export const dispatchSms = dispatchEmail",
  "@/lib/stripe": "export const stripe = new Proxy({}, { get() { throw new Error('stripe is a seam in the QR guard') } })",
}
/** Modules reached by a RELATIVE import that are stubbed all the same (lib/identity/index.ts re-exports ./get-agent-context). */
const REPLACE_PATH: Record<string, string> = { "lib/identity/get-agent-context.ts": SESSION_CTX }
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "SECRETS_ENCRYPTION_KEY", "NEWSAPI_AI_KEY"]) delete process.env[k]
G.fetch = async () => { G.__QR.fetches++; throw new Error("no network in the QR guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (code: string): string => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  const bases: string[] = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const REPLACE_URL = new Map(Object.entries(REPLACE_PATH).map(([p, code]) => [pathToFileURL(join(ROOT, p)).href, code]))
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
    const rep = REPLACE_URL.get(String(r?.url ?? "").split("?")[0])
    return rep !== undefined ? { url: dataUrl(rep), shortCircuit: true } : r
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e).slice(0, 300) } } }

// ── the world: 2 tenants × 2 offices × 2 teams (the 159F2 world) + a coordinator, an ISA, an admin, and the terms ──────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_COA = id("a", 10), U_VENA = id("a", 13), U_CONA = id("a", 14)
const U_TCA = id("a", 15), U_TCA2 = id("a", 16), U_ISAA = id("a", 17), U_ADMA = id("a", 18)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const L1 = id("d", 1), L2 = id("d", 2), LB = id("d", 7)
const TCR1 = id("5", 1), TX1 = id("5", 2)
const CRED_A = id("6", 1), CRED_B = id("6", 2), TW_A = id("6", 3), PHONE_A = id("6", 4)
const TERM = { L1: { commission_rate: 2.5, seller_walkaway_price: 480000, showing_instructions: "Call the listing agent 24h ahead; lockbox on the side door" }, L2: { commission_rate: 3, seller_walkaway_price: 610000, showing_instructions: "Go and show" } }

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, email: `${uid.slice(0, 4)}@example.test`, deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const listing = (lid: string, b: string, agent_id: string, t: Row): Row => ({ id: lid, brokerage_id: b, agent_id, team_id: null, location_id: null, lifecycle_stage: "MLS_ACTIVE", status: "active", address: "1 Harbor Way", city: "Pace", state: "FL", zip: "32571", list_price: 500000, bedrooms: 3, bathrooms: 2, sqft: 1800, year_built: 1999, property_type: "single_family", public_remarks: "Bright and open.", ...t })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location" }, { id: BB, plan_tier: "multi_location" }],
    locations: [
      { id: LA1, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, name: "Summit Office", status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, name: "Bayview Office", status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2), usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_COA, BA, "compliance_officer"), usr(U_VENA, BA, "vendor"), usr(U_CONA, BA, "contact"),
      usr(U_TCA, BA, "tc"), usr(U_TCA2, BA, "tc"), usr(U_ISAA, BA, "isa"), usr(U_ADMA, BA, "admin", LA1),
      usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], contacts: [],
    transaction_coordinators: [{ id: TCR1, brokerage_id: BA, user_id: U_TCA, is_active: true }],
    transactions: [{ id: TX1, brokerage_id: BA, listing_id: L1, coordinator_id: TCR1, agent_id: AGA1 }],
    transaction_assignments: [],
    listings: [listing(L1, BA, AGA1, TERM.L1), listing(L2, BA, AGA2, TERM.L2), listing(LB, BB, AGB1, { commission_rate: 2, seller_walkaway_price: 300000, showing_instructions: "B side" })],
    listing_media: [], listing_agreements: [], documents: [], compliance_events: [], showings: [],
    platform_credentials: [
      { id: CRED_A, brokerage_id: BA, owner_type: "brokerage", owner_id: BA, platform: "showingtime", api_key: "st-key-a", api_url: null, account_id: null, is_active: true },
      { id: CRED_B, brokerage_id: BB, owner_type: "brokerage", owner_id: BB, platform: "showingtime", api_key: "st-key-b", api_url: null, account_id: null, is_active: true },
      { id: TW_A, brokerage_id: BA, owner_type: "brokerage", owner_id: BA, platform: "twilio_byo", account_id: "AC-tenant-a", access_token: "tw-token-a", is_active: true },
    ],
    // phone_number: the line a call dials from (lane TR — readiness takes the executor's sender decision, which needs a number).
    tenant_phone_numbers: [{ id: PHONE_A, brokerage_id: BA, is_active: true, phone_number: "+13055550100", agent_user_id: null, scope_type: "brokerage", team_id: null, location_id: null }],
    lifecycle_events: [], agent_action_ledger: [], activities: [],
  }, { uuidIds: true })
}
const fresh = (packets: { m1388: boolean; m1369: boolean }): MemClient => {
  G.__QR.mem = world(); G.__QR.packets = packets; G.__QR.refusedSession = []; G.__QR.svcReads = []; G.__QR.refuseSvc = null; G.__QR.connector = []
  return G.__QR.mem as MemClient
}
type Ctx = { userId: string; agentId: string | null; brokerageId: string; userType: string }
const ctx = (userId: string, agentId: string | null, brokerageId: string, userType: string): Ctx => ({ userId, agentId, brokerageId, userType })
const OWN = ctx(U_OWNA, null, BA, "broker_owner"), BRK1 = ctx(U_BRKA1, AGA_BRK1, BA, "broker"), BRK2 = ctx(U_BRKA2, null, BA, "broker_admin")
const LEAD1 = ctx(U_LEADA1, AGA_L1, BA, "team_lead"), AG1 = ctx(U_AGA1, AGA1, BA, "agent"), AG2 = ctx(U_AGA2, AGA2, BA, "agent")
const CO = ctx(U_COA, null, BA, "compliance_officer"), VEN = ctx(U_VENA, null, BA, "vendor"), CON = ctx(U_CONA, null, BA, "contact")
const TC = ctx(U_TCA, null, BA, "tc"), TC2 = ctx(U_TCA2, null, BA, "tc"), ISA = ctx(U_ISAA, null, BA, "isa"), ADM = ctx(U_ADMA, null, BA, "admin"), OWNB = ctx(U_OWNB, null, BB, "broker_owner")
const seat = (c: Ctx): void => {
  G.__QR.user = { id: c.userId }
  G.__QR.session_ctx = { isAuthenticated: true, userId: c.userId, agentId: c.agentId, teamId: null, brokerageId: c.brokerageId, userType: c.userType, role: c.userType, platformRole: null, isImpersonating: false }
}
const asSeat = <R,>(c: Ctx, f: () => Promise<R>): Promise<any> => { seat(c); return quiet(f) }
const refused = (r: any): boolean => !!r && (r.ok === false || r.success === false || !!r.__threw)

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// CENSUS
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
type Traced = { file: string; line: number; table: string; client: string; what: string; verdict: "service" | "session" | "unresolved"; evidence: string[] }
function census(files: string[], tracer: ReturnType<typeof PR.makeClientTracer>, root: string, table: string, cols: string[], withUpserts: boolean): Traced[] {
  const out: Traced[] = []
  for (const f of files) {
    const src = readFileSync(join(root, f), "utf8")
    if (!src.includes(table) && !PR.fkColumnsInto(table).some((c) => src.includes(c))) continue
    const sites: Array<{ line: number; parent: string | null; client: string; what: string }> = PR.restrictedReadsIn(f, src, table, cols, root).map((u) => ({ line: u.line, parent: u.parent, client: u.client, what: `${u.how}/${u.shape}` }))
    if (withUpserts) for (const u of PR.restrictedUpsertsIn(f, src, table, cols)) sites.push({ line: u.line, parent: table, client: u.client, what: `upsert ${u.columns === null ? "non-literal" : u.columns.join(",")}` })
    for (const s of sites) {
      const tr = tracer.traceSite(f, s.line, s.parent)
      out.push({ file: f, line: s.line, table, client: s.client, what: s.what, verdict: PR.traceVerdict(tr), evidence: tr.evidence.filter((e) => !/→ (service|absent)$/.test(e)).slice(0, 6) })
    }
  }
  return out
}
const tally = (xs: Traced[]) => ({ sites: xs.length, files: new Set(xs.map((x) => x.file)).size, service: xs.filter((x) => x.verdict === "service").length, session: xs.filter((x) => x.verdict === "session").length, unresolved: xs.filter((x) => x.verdict === "unresolved").length, regexNonService: xs.filter((x) => x.client !== "service").length })

const CENSUS_H = "Session-client readers of the restricted columns:"
function rowsOfCensus(block: string): Map<string, { sites: number; verdict: string }> | null {
  const lines = block.split("\n")
  const i = lines.findIndex((l) => l.replace(/[*#_]/g, "").trim() === CENSUS_H)
  if (i < 0) return null
  const out = new Map<string, { sites: number; verdict: string }>()
  for (const l of lines.slice(i + 1)) {
    if (/^## /.test(l)) break
    const c = l.split("|").map((x) => x.trim())
    const f = /^`([^`]+)`$/.exec(c[1] ?? "")?.[1]
    if (f && /^\d+$/.test(c[2] ?? "")) out.set(f, { sites: Number(c[2]), verdict: c[5] ?? "" })
  }
  return out
}

async function main(): Promise<void> {
  console.log(`\nwave159-qr-guard — m1388 private terms and m1369 secrets read on the service path (code judged: ${AT_BASE ? ROOT : "this tree"})`)
  const files: string[] = []
  for (const d of PR.CODE_DIRS) PR.walk(ROOT, d, files)
  const t0 = Date.now()
  const tracer = PR.makeClientTracer(ROOT, files)

  // ═══ §A — m1388 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A · m1388 — every reader of a listing's private terms, re-derived and traced to its client")
  check(`A0 the packet and its restricted list are read from the tree's own SQL (${REVOKER ? `m${REVOKER.n}` : "no packet"} \`restricted constant text[]\`, executable lines only), every name a real listings column`,
    !!TERMS && TERMS.table === "listings" && TERMS.restricted.length === 3 && TERMS.restricted.every((c) => SNAP.get("listings")?.has(c)), TERMS)
  const A = TERMS ? census(files, tracer, ROOT, TERMS.table, TERMS.restricted, false) : []
  const a = tally(A)
  console.log(`  · denominator: ${files.length} files under ${PR.CODE_DIRS.join(", ")}; ${a.sites} chain(s) that ask for a restricted column or '*' of listings (direct, embedded, returning, filtered) in ${a.files} file(s)`)
  console.log(`  · by the file's own binding: ${a.sites - a.regexNonService} service, ${a.regexNonService} not provably service in-file; traced: ${a.service} SERVICE, ${a.session} SESSION, ${a.unresolved} UNRESOLVED`)
  for (const x of A.filter((y) => y.verdict !== "service" || y.client !== "service")) console.log(`      ${x.verdict.toUpperCase().padEnd(10)} ${x.file}:${x.line} ${x.what} (in-file: ${x.client})${x.evidence.length ? ` ← ${x.evidence.join(" | ")}` : ""}`)
  check("A1 the census sees code (positive denominator: >1,000 files, and the service-path readers of the terms are counted)", files.length > 1000 && a.sites > 0, { files: files.length, sites: a.sites })
  check(`A2 census (supplements the driven QZ28 rows; RED AT BASE) — 0 chains BREAK under m1388 Part B: no reader of a restricted column or '*' of listings runs on a signed-in client (found ${a.session} SESSION, ${a.unresolved} UNRESOLVED)`,
    a.session === 0 && a.unresolved === 0, A.filter((x) => x.verdict !== "service").map((x) => `${x.file}:${x.line} ${x.what} ${x.verdict}`))
  {
    const doc = raw(PR.PACKETS_DOC)
    const block = PR.packetSections(doc).find((b) => !!REVOKER && b.includes(REVOKER.file)) ?? ""
    const rows = rowsOfCensus(block)
    const derived = new Map<string, Traced[]>()
    for (const x of A.filter((y) => y.client !== "service")) derived.set(x.file, [...(derived.get(x.file) ?? []), x])
    const want = (xs: Traced[]) => (xs.some((x) => x.verdict === "session") ? "BREAKS" : xs.some((x) => x.verdict === "unresolved") ? "UNRESOLVED" : "keeps working")
    const BREAKS = (v: string) => /BREAKS/.test(v) && !/keeps working/.test(v)
    const says = (v: string) => (/keeps working/.test(v) ? "keeps working" : BREAKS(v) ? "BREAKS" : /UNRESOLVED/.test(v) ? "UNRESOLVED" : "(none)")
    const wrong = [...derived].filter(([f, xs]) => says(rows?.get(f)?.verdict ?? "") !== want(xs) || rows?.get(f)?.sites !== xs.length)
      .map(([f, xs]) => `${f}: the trace says ${want(xs)} (${xs.length} site(s)), the table says ${rows?.has(f) ? `${says(rows.get(f)!.verdict)} (${rows.get(f)!.sites})` : "(no row)"}`)
    const stale = [...(rows ?? new Map()).keys()].filter((f) => !derived.has(f))
    const breakRows = [...(rows ?? new Map<string, { sites: number; verdict: string }>()).values()].filter((r) => BREAKS(r.verdict))
    const breakSites = breakRows.reduce((n, r) => n + r.sites, 0)
    check("A3 the packet's census table states, for every file the derivation names, the site count and the verdict the TRACE gives (BREAKS / keeps working / UNRESOLVED) — never one written by hand against the trace — and its bold BREAK line is the table's own sum",
      !!rows && wrong.length === 0 && stale.length === 0 && new RegExp(`\\*\\*${breakSites} sites in ${breakRows.length} files BREAK`).test(block), { rows: rows ? rows.size : null, derived: derived.size, wrong, stale, breakSites })
  }

  // ═══ §B — m1369 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B · m1369 — every reader (and upserter) of a stored secret, re-derived and traced to its client")
  check("B0 the packet's nine tables and their secret columns are derived from its executable GRANT lists against the snapshot (not restated here)",
    SECRETS.size === 9 && [...SECRETS.values()].every((c) => c.length > 0), Object.fromEntries(SECRETS))
  const B: Traced[] = []
  for (const [t, cols] of SECRETS) B.push(...census(files, tracer, ROOT, t, cols, true))
  const b = tally(B)
  console.log(`  · denominator: ${b.sites} chain(s) over ${SECRETS.size} tables (${[...SECRETS.values()].reduce((n, c) => n + c.length, 0)} secret columns) in ${b.files} file(s); traced: ${b.service} SERVICE, ${b.session} SESSION, ${b.unresolved} UNRESOLVED`)
  for (const x of B.filter((y) => y.verdict !== "service")) console.log(`      ${x.verdict.toUpperCase().padEnd(10)} ${x.table} ${x.file}:${x.line} ${x.what}${x.evidence.length ? ` ← ${x.evidence.join(" | ")}` : ""}`)
  check(`B1 census (supplements the driven QZ28 rows; RED AT BASE) — 0 readers or upserters of a secret column run on a signed-in client (found ${b.session} SESSION)`, b.session === 0, B.filter((x) => x.verdict === "session").map((x) => `${x.table} ${x.file}:${x.line} ${x.what}`))
  const newEscapes = B.filter((x) => x.verdict === "unresolved" && !M1369_ESCAPES[`${x.file}#${x.table}`])
  check("B2 every UNRESOLVED site is a PUBLISHED escape (file + table, with the service roots that reach it) — a new one fails until traced or published", newEscapes.length === 0, newEscapes.map((x) => `${x.table} ${x.file}:${x.line} ← ${x.evidence.join(" | ")}`))
  for (const [k, why] of Object.entries(M1369_ESCAPES)) console.log(`  · published escape ${k}${B.some((x) => `${x.file}#${x.table}` === k && x.verdict === "unresolved") ? "" : " (no longer unresolved — this entry can go)"}: ${why}`)
  console.log(`  · the census took ${((Date.now() - t0) / 1000).toFixed(1)} s`)

  // ═══ §C — the shapes ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C · the shapes the move rests on")
  {
    const consts = raw("lib/constants/index.ts")
    const pub = PR.resolveConstText("LISTING_PUBLIC_COLUMNS", stripComments(consts), "lib/constants/index.ts", ROOT)
    const list = (pub ?? "").split(",").map((x) => x.trim()).filter(Boolean)
    const snapCols = [...(SNAP.get("listings") ?? [])]
    const expected = snapCols.filter((c) => !(TERMS?.restricted ?? []).includes(c))
    const extra = list.filter((c) => !expected.includes(c)), missing = expected.filter((c) => !list.includes(c))
    check("C1 LISTING_PUBLIC_COLUMNS (lib/constants) is EXACTLY the snapshot's listings columns minus the packet's restricted list — no restricted name in it, no readable column left out, no duplicate",
      pub !== null && list.length === expected.length && new Set(list).size === list.length && extra.length === 0 && missing.length === 0, { found: pub === null ? "absent" : list.length, expected: expected.length, extra, missing })
    const oversight = stripComments(raw("lib/auth/agent-work-oversight.ts"))
    const sysBody = /export\s+async\s+function\s+readListingPrivateTermsAsSystem\b[\s\S]*?\n\}/.exec(oversight)?.[0] ?? ""
    const sel = /\.from\(\s*"listings"\s*\)\s*\.select\(\s*"([^"]*)"/.exec(sysBody)?.[1] ?? null
    const selCols = (sel ?? "").split(",").map((x) => x.trim()).filter((c) => c && c !== "id").sort()
    check("C2 the ONE system reader (readListingPrivateTermsAsSystem) selects exactly the restricted list (and the id), pinned to the tenant",
      sel !== null && selCols.join() === [...(TERMS?.restricted ?? [])].sort().join() && /\.eq\(\s*"brokerage_id"/.test(sysBody), { sel })
    const officeDecl = /PRIVATE_TERMS_OFFICE_SEATS[^=]*=([^\n]*)/.exec(oversight)?.[1] ?? ""
    const codeSeats = [...officeDecl.matchAll(/===\s*"(\w+)"/g)].map((m) => m[1]).sort()
    const fnBody = M1375 ? /FUNCTION\s+public\.broker_office_reaches_contact\b[\s\S]*?\bAS\s+\$\$([\s\S]*?)\$\$/i.exec(PR.executable(M1375.sql))?.[1] ?? "" : ""
    const sqlSeats = [...(/me\.user_type\s+IN\s*\(([^)]*)\)/i.exec(fnBody)?.[1] ?? "").matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()
    check("C3 the door's office arm admits exactly m1375 broker_office_reaches_contact's seats (`me.user_type IN (…)`) — an admin / broker_admin seat is not an office arm of the packet",
      sqlSeats.length > 0 && codeSeats.join() === sqlSeats.join(), { code: codeSeats, m1375: sqlSeats })
  }

  // ═══ §D — positive controls ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("§D · positive controls: the finder, the tracer and the packet emulation recognise the defect they exist for")
  {
    const tmp = mkdtempSync(join(tmpdir(), "w159qr-"))
    const SPEC: Record<string, string> = {
      "lib/census/cols.ts": `export const PUBLIC_COLS = "id, address, list_price"\nexport const LEAKY_COLS = "id, commission_rate"\n`,
      "lib/census/c1.ts": [
        `import { createClient } from "@/lib/supabase/server"`, `import { PUBLIC_COLS, LEAKY_COLS } from "@/lib/census/cols"`,
        `export async function a(x: string) {`, `  const supabase = await createClient()`,
        `  await supabase.from("listings").select(PUBLIC_COLS)`,
        `  await supabase.from("listings").select(LEAKY_COLS)`,
        "  await supabase.from(\"listings\").select(`id, ${x}`)",
        `  await supabase.from("listings").select("id, " + "showing_instructions")`,
        `  await supabase.from("transactions").select("id, listing:listing_id(*)")`,
        "  return supabase.from(\"listings\").select(`id, ${PUBLIC_COLS}`)", `}`, ``].join("\n"),
      "lib/census/c2.ts": [
        `import { createClient } from "@/lib/supabase/server"`, `import { publicCredentialSelect, CREDENTIAL_STORES } from "@/lib/security/credential-projection"`,
        `export async function b(k: string, row: any) {`, `  const supabase = await createClient()`,
        `  await supabase.from("platform_credentials").select(publicCredentialSelect("id, platform", CREDENTIAL_STORES.platform_credentials))`,
        `  await supabase.from("platform_credentials").select(publicCredentialSelect("id, api_key", CREDENTIAL_STORES.platform_credentials))`,
        `  await supabase.from("platform_credentials").upsert({ id: "x", api_key: k }, { onConflict: "id" })`,
        `  await supabase.from("platform_credentials").insert({ id: "y", api_key: k })`,
        `  await supabase.from("platform_credentials").update({ api_key: k }).eq("id", "y")`,
        `  return supabase.from("platform_credentials").upsert(row)`, `}`, ``].join("\n"),
      "lib/terms/door-a.ts": `export async function readA(db: any, id: string) {\n  return db.from("listings").select("commission_rate").eq("id", id)\n}\n`,
      "app/actions/a-session.ts": `import { createClient } from "@/lib/supabase/server"\nimport { readA } from "@/lib/terms/door-a"\nexport async function pageA(id: string) {\n  const supabase = await createClient()\n  return readA(supabase, id)\n}\n`,
      "lib/terms/door-b.ts": `export async function readB(db: any, id: string) {\n  return db.from("listings").select("commission_rate").eq("id", id)\n}\n`,
      "app/actions/b-service.ts": `import { createServiceClient } from "@/lib/supabase/service"\nimport { readB } from "@/lib/terms/door-b"\nexport async function jobB(id: string) {\n  return readB(createServiceClient(), id)\n}\n`,
      "lib/terms/door-c.ts": `import { createServiceClient } from "@/lib/supabase/service"\nexport async function readC(client?: any) {\n  const svc = client ?? createServiceClient()\n  return svc.from("listings").select("*")\n}\n`,
      "app/actions/c-omitted.ts": `import { readC } from "@/lib/terms/door-c"\nexport async function jobC() {\n  return readC()\n}\n`,
      "lib/terms/door-d.ts": `export async function readD(args: { svc: any; id: string }) {\n  return args.svc.from("listings").select("showing_instructions").eq("id", args.id)\n}\n`,
      "app/actions/d-object.ts": `import { createServiceClient } from "@/lib/supabase/service"\nimport { readD } from "@/lib/terms/door-d"\nexport async function jobD(id: string) {\n  return readD({ svc: createServiceClient(), id })\n}\n`,
      "lib/terms/door-e.ts": `export const READERS = {\n  terms: async (db: any) => db.from("listings").select("seller_walkaway_price"),\n}\n`,
      "app/actions/e-map.ts": `import { createClient } from "@/lib/supabase/server"\nimport { READERS } from "@/lib/terms/door-e"\nexport async function pageE(k: "terms") {\n  const supabase = await createClient()\n  const f = READERS[k]\n  return f(supabase)\n}\n`,
      "lib/terms/door-g.ts": `export async function readG(db: any) {\n  return db.from("listings").select("commission_rate")\n}\n`,
      "app/actions/g-dynamic.ts": `import { createClient } from "@/lib/supabase/server"\nexport async function pageG() {\n  const supabase = await createClient()\n  const { readG } = await import("@/lib/terms/door-g")\n  return readG(supabase)\n}\n`,
      "lib/terms/door-h.ts": `export async function readH(db: any) {\n  return db.from("listings").select("commission_rate")\n}\n`,
      "app/actions/h-escape.ts": `import { readH } from "@/lib/terms/door-h"\nexport function register(run: (f: typeof readH) => void) {\n  run(readH)\n}\n`,
      "lib/terms/door-i.ts": `export async function readI(db: any) {\n  return db.from("listings").select("commission_rate")\n}\n`,
      "app/actions/i-absent.ts": `import { createServiceClient } from "@/lib/supabase/service"\nimport { readI } from "@/lib/terms/door-i"\nexport async function jobI(staff: boolean) {\n  const reader = staff ? createServiceClient() : null\n  return readI(reader)\n}\n`,
      "lib/census/tomb.ts": `// supabase.from("listings").select("*") — TOMBSTONE: moved behind the door (lib/auth/agent-work-oversight.ts)\nexport const x = 1\n`,
    }
    for (const [p, c] of Object.entries(SPEC)) { mkdirSync(dirname(join(tmp, p)), { recursive: true }); writeFileSync(join(tmp, p), c) }
    // The projection helper the census reads through, copied from the tree judged when present (so its literal argument is what it sends).
    const proj = join(ROOT, "lib/security/credential-projection.ts")
    if (existsSync(proj)) { mkdirSync(join(tmp, "lib/security"), { recursive: true }); writeFileSync(join(tmp, "lib/security/credential-projection.ts"), readFileSync(proj, "utf8")) }
    const R = TERMS?.restricted ?? ["commission_rate", "seller_walkaway_price", "showing_instructions"]
    const shapes = (f: string, t: string, cols: string[]) => PR.restrictedReadsIn(f, SPEC[f], t, cols, tmp).map((u) => `${u.how}/${u.shape}`)
    const c1 = shapes("lib/census/c1.ts", "listings", R)
    check("D1 POSITIVE CONTROL (finder) — an imported constant naming a restricted column, a template with an unresolved interpolation (DYNAMIC), a `+` concatenation and a foreign-key-column embed `listing:listing_id(*)` are each caught; an imported public list and a template of it are not",
      c1.join() === "direct/named,direct/dynamic,direct/named,embed/star", c1)
    const pcCols = ["api_key", "access_token", "refresh_token"]
    const c2 = shapes("lib/census/c2.ts", "platform_credentials", pcCols)
    const ups = PR.restrictedUpsertsIn("lib/census/c2.ts", SPEC["lib/census/c2.ts"], "platform_credentials", pcCols).map((u) => u.columns === null ? "non-literal" : u.columns.join("+"))
    check("D2 POSITIVE CONTROL (finder, m1369) — publicCredentialSelect sends its literal (a public list passes, a secret in it is caught); an upsert naming a secret is caught and a non-literal upsert is DYNAMIC; a plain insert / update SET is not a read",
      c2.join() === "direct/named" && ups.join() === "api_key,non-literal", { c2, ups })
    check("D3 POSITIVE CONTROL (finder) — a tombstone naming `.from(\"listings\").select(\"*\")` in a comment is not a read", shapes("lib/census/tomb.ts", "listings", R).length === 0)
    const specFiles = Object.keys(SPEC).concat(existsSync(proj) ? ["lib/security/credential-projection.ts"] : [])
    const tr = PR.makeClientTracer(tmp, specFiles)
    const v = (f: string) => { const u = PR.restrictedReadsIn(f, SPEC[f], "listings", R, tmp)[0]; return u ? PR.traceVerdict(tr.traceSite(f, u.line, u.parent)) : "no-site" }
    const got = { a: v("lib/terms/door-a.ts"), b: v("lib/terms/door-b.ts"), c: v("lib/terms/door-c.ts"), d: v("lib/terms/door-d.ts"), e: v("lib/terms/door-e.ts"), g: v("lib/terms/door-g.ts"), h: v("lib/terms/door-h.ts"), i: v("lib/terms/door-i.ts") }
    check("D4 POSITIVE CONTROL (tracer) — a parameter whose caller holds the signed-in client is SESSION (direct, through a map `MAP[k]`, through a dynamic-import destructure); a service caller, an omitted argument defaulting to `?? createServiceClient()`, an object argument's member and a `cond ? service : null` argument are SERVICE; a function handed away as a callback is UNRESOLVED",
      got.a === "session" && got.e === "session" && got.g === "session" && got.b === "service" && got.c === "service" && got.d === "service" && got.i === "service" && got.h === "unresolved", got)
    rmSync(tmp, { recursive: true, force: true })

    fresh({ m1388: true, m1369: true })
    const s = G.__QR.session()
    const r = async (q: any) => { const x = await q; return x?.error?.code === "42501" ? "refused" : "ok" }
    const em = {
      star: await r(s.from("listings").select("*")), empty: await r(s.from("listings").select()), named: await r(s.from("listings").select("id, commission_rate")),
      filter: await r(s.from("listings").select("id").eq("showing_instructions", "x")), embed: await r(s.from("transactions").select("id, listings(*)")),
      fkEmbed: await r(s.from("transactions").select("id, listing:listing_id(id, seller_walkaway_price)")), pub: await r(s.from("listings").select("id, address, status")),
      secret: await r(s.from("platform_credentials").select("id, api_key")), upsert: await r(s.from("platform_credentials").upsert({ id: CRED_A, api_key: "z" })),
      update: await r(s.from("platform_credentials").update({ api_key: "z" }).eq("id", CRED_A)), presence: await r(s.from("platform_credentials").select("id").not("api_key", "is", null)),
    }
    check("D5 POSITIVE CONTROL (packet emulation) — `*`, an empty select, a restricted column, a filter on one, an embed `listings(*)`, an FK-column embed naming one, a secret column, an upsert of one and a presence filter on one are REFUSED 42501; a public list and a plain UPDATE SET are not",
      em.star === "refused" && em.empty === "refused" && em.named === "refused" && em.filter === "refused" && em.embed === "refused" && em.fkEmbed === "refused" && em.pub === "ok" && em.secret === "refused" && em.upsert === "refused" && em.update === "ok" && em.presence === "refused", em)
  }

  // ═══ §E — QZ28 driven ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E · QZ28 — the doors, driven (POSITIVES with the packets ON; NEGATIVES with today's grants)")
  const W = await load("lib/auth/agent-work-oversight.ts")
  check("the reach module loads", !W.__err, W.__err)
  {
    const door = async (c: Ctx, ids: string[]) => { fresh({ m1388: true, m1369: false }); return asSeat(c, () => W.readListingPrivateTerms(G.__QR.svc(), { userId: c.userId, brokerageId: c.brokerageId }, ids)) }
    const has = (r: any, lid: string) => !!r?.ok && r.terms instanceof Map && r.terms.has(lid)
    const own = await door(AG1, [L1, L2])
    check("QZ28 POSITIVE — the listing's own agent reads its terms through the door (agent 1: L1's rate, walk-away and instructions, exactly as stored)",
      has(own, L1) && own.terms.get(L1).commission_rate === TERM.L1.commission_rate && own.terms.get(L1).seller_walkaway_price === TERM.L1.seller_walkaway_price && own.terms.get(L1).showing_instructions === TERM.L1.showing_instructions, own)
    const lead = await door(LEAD1, [L1, L2]), brk = await door(BRK1, [L1, L2]), ownr = await door(OWN, [L1, L2]), co = await door(CO, [L1, L2]), tc = await door(TC, [L1, L2])
    check("QZ28 POSITIVE — the team lead of the listing's team, the office-1 broker, the tenant owner (leadership), the compliance officer and the coordinator ASSIGNED to L1's deal each read L1's terms",
      has(lead, L1) && has(brk, L1) && has(ownr, L1) && has(co, L1) && has(tc, L1), { lead: lead?.basis && [...lead.basis], brk: brk?.basis && [...brk.basis], ownr: ownr?.basis && [...ownr.basis], co: co?.basis && [...co.basis], tc: tc?.basis && [...tc.basis] })
    check("QZ28 POSITIVE — the owner and the compliance officer reach L2 too (tenant-wide); the team lead, the office-1 broker and the coordinator do not (L2 is another team's, another office's, unassigned)",
      has(ownr, L2) && has(co, L2) && !has(lead, L2) && !has(brk, L2) && !has(tc, L2) && lead.withheld.includes(L2))
    const neg = {
      colleague: await door(AG2, [L1]), brokerAdmin: await door(BRK2, [L1, L2]), admin: await door(ADM, [L1]), tcUnassigned: await door(TC2, [L1]),
      isa: await door(ISA, [L1]), contact: await door(CON, [L1]), vendor: await door(VEN, [L1]), otherTenant: await door(OWNB, [L1]),
    }
    const withheld = (r: any) => !!r?.ok && r.terms.size === 0 && r.withheld.length > 0
    check("QZ28 NEGATIVE (RED AT BASE: the door did not exist, every seat read the columns) — a colleague agent, the office-2 broker admin, an admin seat, an unassigned coordinator, an ISA, a contact, a vendor and the other tenant's owner are each WITHHELD every term (answered, nothing returned)",
      Object.values(neg).every(withheld), Object.fromEntries(Object.entries(neg).map(([k, r]) => [k, r?.__threw ?? (r?.ok ? `${r.terms.size} term(s)` : r?.error)])))
    fresh({ m1388: true, m1369: false }); G.__QR.refuseSvc = "listings"
    const blind = await asSeat(AG1, () => W.readListingPrivateTerms(G.__QR.svc(), { userId: AG1.userId, brokerageId: BA }, [L1]))
    check("QZ28 NEGATIVE (ABSENT AT BASE: no door) — a refused read is a refusal in words (ok: false), never an empty answer that reads as \"no terms\"", blind?.ok === false && typeof blind.error === "string" && blind.error.length > 0, blind)
    const forged = await asSeat(AG1, async () => { fresh({ m1388: true, m1369: false }); return W.readListingPrivateTerms(G.__QR.svc(), { userId: AG1.userId, brokerageId: BB }, [L1, LB]) })
    check("QZ28 NEGATIVE (ABSENT AT BASE: no door — it passes there only because the door throws) — a viewer named into a tenant that is not their seat's is refused (the seat is read inside the tenant, never taken from the caller)", forged?.ok === false || (forged?.ok && forged.terms.size === 0), forged)
  }
  {
    const M = await load("app/actions/mls-check.ts")
    check("the MLS check door loads", !M.__err, M.__err)
    fresh({ m1388: true, m1369: false })
    const ok1 = await asSeat(AG1, () => M.runMlsRuleCheck(L1))
    const termRead = (G.__QR.svcReads as string[]).some((x) => x.startsWith("listings:") && x.includes("showing_instructions"))
    check("QZ28 POSITIVE (RED AT BASE: the session select of showing_instructions is refused under Part B) — agent 1 runs the MLS check on their own listing with the packet ON: ok, the instructions read on the service client", ok1?.ok === true && termRead && !(G.__QR.refusedSession as string[]).length, { ok1: ok1?.ok ?? ok1, refused: G.__QR.refusedSession, termRead })
    fresh({ m1388: false, m1369: false })
    const leak = await asSeat(AG2, () => M.runMlsRuleCheck(L1))
    check("QZ28 NEGATIVE (RED AT BASE: today's grants handed agent 2 the colleague's instructions and a result computed from them) — agent 2 on agent 1's listing is refused in words",
      leak?.ok === false && /private to its agent/.test(String(leak.error ?? "")), leak?.ok === false ? leak.error : "ran the check on a colleague's private instructions")
  }
  {
    const RC = await load("lib/listing-lifecycle/readiness-checker.ts")
    check("the readiness checker loads", !RC.__err, RC.__err)
    fresh({ m1388: true, m1369: false })
    const on = await quiet(() => RC.evaluateReadinessChecks(G.__QR.session(), L1, ["showings_enabled"]))
    check("QZ28 POSITIVE (RED AT BASE: its select of showing_instructions is refused, so an active listing with instructions read as not ready) — showings_enabled PASSES for an active listing with instructions, with the packet ON",
      on?.allPassed === true && on?.results?.[0]?.passed === true, on?.results ?? on)
    fresh({ m1388: true, m1369: false }); G.__QR.mem.tables.listings.find((x: Row) => x.id === L1).showing_instructions = null
    const none = await quiet(() => RC.evaluateReadinessChecks(G.__QR.session(), L1, ["showings_enabled"]))
    fresh({ m1388: true, m1369: false }); G.__QR.refuseSvc = "listings"
    const blind = await quiet(() => RC.evaluateReadinessChecks(G.__QR.session(), L1, ["showings_enabled"]))
    check("QZ28 NEGATIVE (RED AT BASE: the base read a refused read as \"Showing instructions not set\" — a blindness reported as a fact) — no instructions FAILS the check, and a refused read FAILS it in words (never read as present, never as absent)",
      none?.results?.[0]?.passed === false && blind?.results?.[0]?.passed === false && /could not be read/.test(String(blind?.results?.[0]?.reason ?? "")), { none: none?.results, blind: blind?.results })
  }
  {
    const RG = await load("lib/kernel/compliance/representation-gate.ts")
    check("the representation gate loads", !RG.__err, RG.__err)
    fresh({ m1388: true, m1369: false })
    const rev = await quiet(() => RG.loadAndDecideListingRepresentation(G.__QR.session(), { brokerageId: BA, listingId: L1, gate: { allowed: true, refusals: [] } }))
    const rateOnService = (G.__QR.svcReads as string[]).some((x) => x.startsWith("listings:") && x.includes("commission_rate"))
    check("QZ28 POSITIVE (RED AT BASE: the loader's session select of commission_rate is refused, so every review read \"could not run\") — the listing representation review runs with the packet ON, the rate read on the service client",
      rev?.ok === true && rateOnService && !(G.__QR.refusedSession as string[]).length, { ok: rev?.ok, error: rev?.error ?? rev?.__threw, refused: G.__QR.refusedSession })
  }
  {
    const IR = await load("lib/voice/isa-readiness.ts")
    check("the ISA calling-readiness module loads", !IR.__err, IR.__err)
    fresh({ m1388: false, m1369: true })
    const ready = await quiet(() => IR.resolveIsaCallingReadiness(G.__QR.session(), BA))
    check("QZ28 POSITIVE (RED AT BASE — a NEW finding: every ISA page passes the signed-in client, its Twilio read is refused under m1369 and a working brokerage is told \"no Twilio\") — with m1369 ON, a tenant with a number and its own Twilio can place AI calls",
      ready?.canPlaceAiCalls === true && ready?.blocker === null, ready)
    fresh({ m1388: false, m1369: true })
    const noNumber = await quiet(() => IR.resolveIsaCallingReadiness(G.__QR.session(), BB))
    const credsRead = (G.__QR.svcReads as string[]).filter((x) => x.startsWith("platform_credentials:")).length
    check("QZ28 NEGATIVE (control, green at base too) — a tenant whose number the caller's own client cannot read stops at \"no_number\", and its credentials are never read on the service client",
      noNumber?.blocker === "no_number" && credsRead === 0, { noNumber: noNumber?.blocker, credsRead })
  }
  {
    const SS = await load("app/actions/seller-showings.ts")
    check("the seller-showing doors load", !SS.__err, SS.__err)
    fresh({ m1388: true, m1369: true })
    const sync = await asSeat(AG1, () => SS.syncShowingTimeShowings({ listingId: L1, credentialId: CRED_A }))
    const calls = G.__QR.connector as Array<{ token: string | null }>
    check("QZ28 POSITIVE (RED AT BASE: the four ShowingTime doors read api_key on the signed-in client, refused under m1369 → \"not configured\") — agent 1 syncs their own listing with the tenant's credential, both packets ON: success, ShowingTime reached ONCE with that tenant's key",
      sync?.success === true && calls.length === 1 && calls[0].token === "st-key-a" && !(G.__QR.refusedSession as string[]).length, { sync, calls, refused: G.__QR.refusedSession })
    fresh({ m1388: false, m1369: false })
    const foreign = await asSeat(AG1, () => SS.syncShowingTimeShowings({ listingId: L1, credentialId: CRED_B }))
    check("QZ28 NEGATIVE (green at base too: the base compared the row's tenant after reading it; kept here so the service read cannot widen it) — another tenant's credential id is refused, ShowingTime never reached",
      refused(foreign) && (G.__QR.connector as unknown[]).length === 0, foreign)
    fresh({ m1388: false, m1369: false })
    const colleague = await asSeat(AG2, () => SS.syncShowingTimeShowings({ listingId: L1, credentialId: CRED_A }))
    check("QZ28 NEGATIVE (green at base too — lane 159F2's reach) — agent 2 cannot sync agent 1's listing with the tenant's credential: refused, ShowingTime never reached",
      refused(colleague) && (G.__QR.connector as unknown[]).length === 0, colleague)
  }

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(failed === 0 ? "WAVE159_QR_PASS" : "WAVE159_QR_FAIL")
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`BLIND SPOTS:
  · SIMULATED (§E): no live database, no row security, no CHECK. The packets are EMULATED on the signed-in client (a select / filter /
    embed / upsert naming a narrowed column, or '*' on a narrowed table, is refused 42501); the emulation is held by D5, not by Postgres.
  · THE CENSUS (§A, §B) reads string-literal table names: a \`.from(<expression>)\` is not found (the store-driven sweeps that do this run on
    the service client), nor is a PostgREST call made outside supabase-js (an external caller, an edge function's raw fetch) or an
    \`.rpc()\` that returns a restricted column. A column list the scan cannot resolve is counted DYNAMIC, never guessed.
  · THE TRACER follows a client through parameters, imports (static, \`await import()\` destructure, \`(await import()).x\`, namespaces,
    one \`export { } from\` hop), object maps, \`??\`/\`||\`, conditionals and locals. It does NOT follow a function handed away as an argument,
    a class method, an object returned to a caller that is not a named map, \`export *\`, a default export, or a client held in a class
    field: those are UNRESOLVED with their location. It is path-insensitive (a null branch is ABSENT, never SESSION) and does not model
    shadowing. m1388 has no such site; m1369 has the published escapes in §B, every one reached only from roots that build the service client.
  · Pages (offers / showings) and the action-queue composer are judged by the census and the tracer, not driven: their server
    components import the UI. The office arm is driven for a broker of one office and the owner; resolveRecordGateScope's other bases
    (a recorded office grant, a team's office) are the resolver's own proofs (test:wave159-f2 and siblings).
  · The import budget is measured by test:proxy-graph-budget, not here.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); console.log("WAVE159_QR_FAIL"); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) })
