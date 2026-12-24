#!/usr/bin/env tsx
/**
 * scripts/wave159-qm2-guard.ts — WAVE 159 · ROUND QZ · LANE QM2. Membership transfer, closed-deal history, stale access.
 * Gates QZ11, QZ12 and QZ36. Every door is DRIVEN over the in-memory client (scripts/in-memory-supabase.ts) through the real
 * product module, and each NEGATIVE sits beside its positive control:
 *
 *   QZ11  a TEAM move ends the old team membership exactly as the office move does. The one writer is
 *         lib/kernel/tenant-creation.ts moveSeatToTeam (placeSeat → revokeScopeMemberships), called by every door that changes a
 *         person's team: lib/kernel/users.ts assignUserToTeam, app/actions/admin/agent-profile.ts updateAgentProfileAction and
 *         app/actions/admin/update-user.ts updateUser. The old team placement is revoked, the roster row is ENDED (its split
 *         terms kept), two concurrent sessions cannot both win, a replay writes nothing, a refused read changes nothing, and the
 *         work queued around the person (delegated sends, the old lead's tasks on their records) is re-checked or rerouted.
 *         An agent who LEAVES (lib/agents/agent-deactivation.ts executeAgentDeactivation — CROSS-LANE from lane QC1): the seat
 *         is switched off WITH the agent row (both or neither), so the canonical seat count (lib/kernel/seat-usage.ts) stops
 *         billing it; every placement is revoked and the roster row ended; the closed deal and its commission stay with them.
 *   QZ36  stale access is gone: after the move the OLD team lead's voice board (get_team_board), lead-desk bell, approval
 *         authority, contact gate, search and list no longer reach the person; the NEW lead's do. A legacy roster row left
 *         active (the historical commission roster) grants no operational access through the voice board or the bell.
 *   QZ12  closed deals and their commission attribution stay with the origin: the adoption rail (brokerage-transfer) keeps closed
 *         and funded deals and every row linked to them, moves open deals under the recorded consent, and writes that agreement
 *         on the migration record; a commission's split row carries the team of record (metadata.team_id) and the team P&L
 *         credits a stamped commission to that team whoever its agent is with now.
 *   157E  (integrator ruling) the departing agent's own-plan offer is reachable WITHOUT a seat: a signed link (the one
 *         purpose-token signer, lib/security/secret-crypto.ts, purpose SPONSOR_OFFER_LINK_PURPOSE) bound to the person, the offer
 *         and the offer's state, expiring with the offer's window. Its landing page (app/own-plan/[token]/page.tsx, public by name,
 *         outside the tenant shell) lets them accept and start their own plan and nothing else. POSITIVE: the suspended agent opens
 *         and accepts through the link, then starts the plan. NEGATIVE: the link reads no tenant record; an expired, reused,
 *         tampered, other-purpose or other-user link is refused; the suspended seat's normal sign-in is still refused.
 *
 * Loaded from W159QM2_ROOT (default: this tree) so the same file run against the base tree shows each NEGATIVE red there.
 * SIMULATED: no live database, no row security, no CHECK / FK, no provider, no model, no send. Every id is fixed. Console
 * output of product code is silenced. Nothing is written inside the repository.
 *
 * Stubbed with registerHooks (counted, never a product edit): server-only, next/cache (revalidations recorded), next/headers,
 * next/navigation; the supabase clients (the in-memory client; auth.getUser answers the seat; rpc refused, never faked); the
 * model router; every dispatcher (e-mail recipients recorded); the kernel event emitter and lifecycle transition; createTenantCore
 * ONLY while a check sets a counted stand-in (every other tenant-creation export is the real one); password sign-in answers as a
 * named user and sign-out is counted. "use client" components are inert stand-ins of the same export names.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-qm2-guard.ts
 * Red at base:  W159QM2_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-qm2-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { randomBytes } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stagedSqlAdmitted } from "./packet-register"

const ROOT = process.env.W159QM2_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
const DEBUG = process.env.W159QM2_DEBUG === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${DEBUG && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
// A throwaway signing key for the one purpose-token signer (lib/security/secret-crypto.ts) — generated here, never printed, never real.
process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("hex")
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
const G = globalThis as any
G.__QM2 = { mem: null as MemClient | null, seat: null as string | null, refuse: null as null | ((table: string, method: string, args: unknown[]) => boolean),
  calls: { model: 0, sends: 0, emit: 0, lifecycle: 0, signOut: 0, tenants: 0 }, revalidated: [] as string[], sentTo: [] as string[],
  /** The own-plan start's new account (lib/kernel/tenant-creation.ts createTenantCore) — a counted stand-in when set, never Stripe. */
  createTenant: null as null | ((svc: unknown, input: Record<string, any>) => Promise<unknown>),
  /** Who a password sign-in authenticates as (app/actions/auth.ts loginUser) — the password itself is never checked here. */
  signInAs: null as string | null }
type Refusal = { data: null; error: { message: string; code: string } }
const REFUSAL: Refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
/** The live partial unique index organization_members_active_scope_key — ONE active row per (tenant, user, scope, office, team) —
 *  which the in-memory client cannot express (its `unique` option skips null key columns, and the index is partial on
 *  revoked_at IS NULL). An INSERT of a second active row of one scope key resolves 23505, exactly as PostgREST answers it, so two
 *  sessions placing one person race the way they race live (lib/kernel/tenant-creation.ts grantMembership reads 23505 back). */
const activeScopeDuplicate = (table: string, method: string, args: unknown[]): Refusal | null => {
  if (table !== "organization_members" || method !== "insert") return null
  const rows = (Array.isArray(args[0]) ? args[0] : [args[0]]) as Row[]
  const live = ((G.__QM2.mem as MemClient).tables.organization_members ?? []) as Row[]
  const k = (r: Row) => [r.brokerage_id, r.user_id, r.scope_kind, r.location_id ?? null, r.team_id ?? null].join("|")
  return rows.some((r) => live.some((x) => !x.revoked_at && k(x) === k(r)))
    ? { data: null, error: { message: 'duplicate key value violates unique constraint "organization_members_active_scope_key"', code: "23505" } } : null
}
/** The in-memory client for the signed-in seat. A refusal rule turns ONE query (by table + method + arguments) into a resolved
 *  refusal, exactly as supabase-js resolves one — the rest of the database answers normally. */
G.__QM2.base = () => {
  const m = G.__QM2.mem as MemClient
  const client: any = m as any
  client.auth = { getUser: async () => ({ data: { user: G.__QM2.seat ? { id: G.__QM2.seat, email: "seat@example.test", user_metadata: {}, app_metadata: {} } : null }, error: G.__QM2.seat ? null : { message: "no session" } }),
    signInWithPassword: async () => (G.__QM2.signInAs ? { data: { user: { id: G.__QM2.signInAs, email: "seat@example.test" }, session: {} }, error: null } : { data: { user: null, session: null }, error: { message: "Invalid login credentials" } }),
    signOut: async () => { G.__QM2.calls.signOut++; return { error: null } } }
  if (typeof client.rpc !== "function") client.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  const userRule = G.__QM2.refuse as null | ((t: string, k: string, a: unknown[]) => boolean)
  const realFrom = m.from.bind(m)
  return new Proxy(client, { get: (t, k) => (k !== "from" ? t[k] : (table: string) => {
    const b: any = realFrom(table)
    let refused: Refusal | null = null
    // The unique index is judged when the statement RUNS (`then`), not when `.insert()` is chained: `await` reaches a thenable a
    // microtask later, and a concurrent session's insert can land in between — exactly the window the live index closes.
    let insertArgs: unknown[] | null = null
    const verdict = (): Refusal | null => refused ?? (insertArgs ? activeScopeDuplicate(table, "insert", insertArgs) : null)
    const p: any = new Proxy(b, { get: (bt, bk) => {
      if (bk === "then") return (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => { const v = verdict(); return v ? Promise.resolve(v).then(res, rej) : bt.then(res, rej) }
      if (bk === "maybeSingle" || bk === "single") return async () => { const v = verdict(); return v ?? bt[bk]() }
      const v = bt[bk]
      if (typeof v !== "function") return v
      return (...args: unknown[]) => { if (userRule && userRule(table, String(bk), args)) refused = REFUSAL; if (bk === "insert") insertArgs = args; const r = v.apply(bt, args); return r === bt ? p : r }
    } })
    return p
  }) })
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const C = "globalThis.__QM2.calls"
const OVERRIDE: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__QM2.base() }; export async function createServerClient(){ return globalThis.__QM2.base() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__QM2.base() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${C}.model++; return { text: 'stub', usage: {} } }; export async function generateObjectRouted(){ ${C}.model++; return { object: {}, usage: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${C}.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${C}.sends } }; export async function dispatchEmail(p){ globalThis.__QM2.sentTo.push(String(p?.to ?? '')); return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${C}.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${C}.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${C}.lifecycle++; return { success: true } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
  // Only createTenantCore is routed (when a check sets G.__QM2.createTenant): every other export is the real module's.
  "lib/kernel/tenant-creation.ts": `import { createTenantCore as __realCTC } from ${JSON.stringify(pathToFileURL(join(process.env.W159QM2_ROOT || process.cwd(), "lib/kernel/tenant-creation.ts")).href)}; export async function createTenantCore(s, i){ const f = globalThis.__QM2.createTenant; if (f) { ${C}.tenants++; return f(s, i) } return __realCTC(s, i) }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(p, t){ globalThis.__QM2.revalidated.push(String(p) + (t ? ':' + t : '')) }; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function redirect(u){ throw new Error('REDIRECT:' + u) }; export function notFound(){ throw new Error('NOT_FOUND') }; export function useRouter(){ return {} }; export function usePathname(){ return '' }; export function useSearchParams(){ return new URLSearchParams() }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
/** A "use client" module is a boundary a server module only REFERENCES: replaced by inert components of the same export names. */
function clientStub(file: string): string | null {
  let src = ""
  try { src = readFileSync(file, "utf8") } catch { return null }
  if (!/^\s*["']use client["']/.test(stripComments(src))) return null
  const names = new Set<string>()
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
  // …and an export LIST (`export { Button, buttonVariants }`, `export { X as Y }`) — the shadcn components export that way.
  for (const m of stripComments(src).matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && /^[A-Za-z_$][\w$]*$/.test(n) && n !== "default") names.add(n) }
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
    const parent = String(ctx?.parentURL ?? "").split("?")[0]
    const aliased = spec.startsWith("@/components/") ? (aliasPath(`app/${spec.slice(2)}`) ?? aliasPath(spec.slice(2))) : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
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
const src = (p: string) => { const f = join(ROOT, p); return existsSync(f) ? readFileSync(f, "utf8") : "" }

// ── ids (fixed, uuid-shaped) ────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3), TA3 = id("3", 4)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6), U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_COA = id("a", 10)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGB1 = id("c", 7)
const C_A1 = id("e", 1), C_L1 = id("e", 2), C_B1 = id("e", 4)
const TM_OLD = id("7", 1), TM_A2 = id("7", 2)
const TK_MOVER = id("8", 1), TK_LEADOWN = id("8", 2), TK_DONE = id("8", 3)
const SP_SELF = id("9", 1), SP_DELEG = id("9", 2), GONE_PIECE = id("9", 3)
const NOW = new Date("2026-06-15T12:00:00.000Z")
const V0 = "2026-01-01T00:00:00.000Z"

const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, team_role: null, status: "active", deleted_at: null, email: `${uid.slice(0, 4)}@example.test`, first_name: `First${uid.slice(-2)}`, last_name: "Person", created_at: V0 })
const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
const om = (n: number, uid: string, b: string, scope_kind: string, location_id: string | null, team_id: string | null, access_level = "member"): Row =>
  ({ id: id("6", n), brokerage_id: b, user_id: uid, scope_kind, location_id, team_id, access_level, role: null, source: "provisioning", revoked_at: null, evidence: {}, created_at: V0 })

/** Two tenants; tenant A has offices 1 and 2, team 1 (office 1, lead 1), team 2 (office 2, lead 2) and team 3 (office 1, no lead).
 *  Agent 1 is on team 1 by every fact: users.team_id, agents.team_id, an office-1 + team-1 placement and an ACTIVE roster row
 *  (split 70). The old lead holds an open task on agent 1's contact, one on their own contact, and a completed one. Agent 1 has a
 *  post they scheduled themselves and a delegated one whose approved piece no longer exists. */
function teamWorld(): MemClient {
  return memSupabase({
    brokerages: [{ id: BA, name: "Tenant A", plan_tier: "multi_location", status: "active" }, { id: BB, name: "Tenant B", plan_tier: "multi_location", status: "active" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", name: "North", seat_cap: null }, { id: LA2, brokerage_id: BA, status: "active", name: "South", seat_cap: null }, { id: LB1, brokerage_id: BB, status: "active", name: "West", seat_cap: null }],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null, created_at: "2025-01-01T00:00:00.000Z", name: "Team One" },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null, created_at: "2025-02-01T00:00:00.000Z", name: "Team Two" },
      { id: TA3, brokerage_id: BA, location_id: LA1, team_lead_id: null, deleted_at: null, created_at: "2025-03-01T00:00:00.000Z", name: "Team Three" },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null, created_at: "2025-01-01T00:00:00.000Z", name: "Team Bee" },
    ],
    users: [usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_LEADA1, BA, "team_lead", LA1), usr(U_LEADA2, BA, "team_lead", LA2), usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2),
      usr(U_COA, BA, "compliance_officer"), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1)],
    organization_members: [
      om(1, U_OWNA, BA, "tenant", null, null, "leadership"), om(2, U_COA, BA, "tenant", null, null, "leadership"), om(3, U_OWNB, BB, "tenant", null, null, "leadership"),
      om(4, U_BRKA1, BA, "location", LA1, null, "leadership"),
      om(5, U_LEADA1, BA, "location", LA1, null), om(6, U_LEADA1, BA, "team", null, TA1, "leadership"),
      om(7, U_LEADA2, BA, "location", LA2, null), om(8, U_LEADA2, BA, "team", null, TA2, "leadership"),
      om(9, U_AGA1, BA, "location", LA1, null), om(10, U_AGA1, BA, "team", null, TA1),
      om(11, U_AGA2, BA, "location", LA2, null), om(12, U_AGA2, BA, "team", null, TA2),
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [
      { id: TM_OLD, brokerage_id: BA, agent_id: AGA1, team_id: TA1, role: "member", is_active: true, effective_from: "2025-06-01", effective_to: null, split_percent: 70, source_of_funds: "agent" },
      { id: TM_A2, brokerage_id: BA, agent_id: AGA2, team_id: TA2, role: "member", is_active: true, effective_from: "2025-06-01", effective_to: null, split_percent: 80, source_of_funds: "agent" },
    ],
    contacts: [
      { id: C_A1, contact_id: id("e", 11), brokerage_id: BA, agent_id: AGA1, team_id: TA1, location_id: LA1, first_name: "Avery", last_name: "One", email: "a1@example.test", deleted_at: null },
      { id: C_L1, contact_id: id("e", 12), brokerage_id: BA, agent_id: AGA_L1, team_id: TA1, location_id: LA1, first_name: "Lee", last_name: "Lead", email: "l1@example.test", deleted_at: null },
      { id: C_B1, contact_id: id("e", 14), brokerage_id: BB, agent_id: AGB1, team_id: TB1, location_id: LB1, first_name: "Casey", last_name: "Bee", email: "b1@example.test", deleted_at: null },
    ],
    tasks: [
      { id: TK_MOVER, brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_A1, transaction_id: null, listing_id: null, status: "pending", title: "Call Avery back", updated_at: V0 },
      { id: TK_LEADOWN, brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_L1, transaction_id: null, listing_id: null, status: "pending", title: "Lead's own follow-up", updated_at: V0 },
      { id: TK_DONE, brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_A1, transaction_id: null, listing_id: null, status: "completed", title: "Done already", updated_at: V0 },
    ],
    social_posts: [
      { id: SP_SELF, brokerage_id: BA, user_id: U_AGA1, status: "scheduled", post_brief: null, social_account_id: null },
      { id: SP_DELEG, brokerage_id: BA, user_id: U_AGA1, status: "scheduled", social_account_id: null,
        post_brief: { source: "delegated_marketing", delegation_asset_id: GONE_PIECE, delegation_version: "v1", delegation_scheduled_by: U_LEADA1, delegation_grant_id: null, principal_user_id: U_AGA1 } },
    ],
    marketing_assets: [], newsletter_campaigns: [], listings: [], transactions: [], leads: [], relationship_edges: [], agent_action_ledger: [], action_ledger: [],
    notifications: [], user_role_assignments: [], brokerage_settings: [], activities: [], lifecycle_events: [], impersonation_sessions: [], transaction_assignments: [],
    transaction_coordinators: [], managed_agent_sessions: [], agent_commission_profiles: [],
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
}

type Drive = { r: any; writes: Array<{ table: string; op: string; matched: number }>; calls: Record<string, number> }
/** A fresh world (unless `keep`), the seat signed in, the call made quietly; what it wrote and called is returned beside its result. */
async function drive(seat: string | null, f: () => Promise<any>, opts: { world?: () => MemClient; prep?: (t: Record<string, Row[]>) => void; refuse?: (table: string, method: string, args: unknown[]) => boolean; keep?: boolean } = {}): Promise<Drive> {
  if (!opts.keep) G.__QM2.mem = (opts.world ?? teamWorld)()
  G.__QM2.seat = seat; G.__QM2.refuse = opts.refuse ?? null; G.__QM2.revalidated = []; G.__QM2.sentTo = []
  for (const k of Object.keys(G.__QM2.calls)) G.__QM2.calls[k] = 0
  if (opts.prep) opts.prep((G.__QM2.mem as MemClient).tables)
  const before = ((G.__QM2.mem as MemClient).writes ?? []).length
  const e = console.error, w = console.warn, l = console.log, i = console.info
  if (!DEBUG) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  let r: any
  try { r = await f() } catch (x) { r = { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i; G.__QM2.refuse = null }
  const writes = ((G.__QM2.mem as MemClient).writes ?? []).slice(before).map((x: any) => ({ table: x.table, op: x.op, matched: x.matched }))
  return { r, writes, calls: { ...G.__QM2.calls } }
}
const T = (t: string): Row[] => ((G.__QM2.mem as MemClient).tables[t] ?? []) as Row[]
const wrote = (d: Drive, table?: string) => d.writes.filter((w) => (!table || w.table === table) && w.matched > 0).length
const errOf = (r: any): string => String(r?.error ?? r?.message ?? r?.__threw ?? "")
const ENGLISH = (s: string) => s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)
const user = (uid: string) => T("users").find((u) => u.id === uid)
const agentRow = (aid: string) => T("agents").find((a) => a.id === aid)
const placements = (uid: string, kind: "team" | "location") => T("organization_members").filter((r) => r.user_id === uid && r.scope_kind === kind && !r.revoked_at)
const revokedPlacement = (n: number) => T("organization_members").find((r) => r.id === id("6", n))
const tmOld = () => T("team_members").find((r) => r.id === TM_OLD)
const ledger = (action: string) => T("agent_action_ledger").filter((r) => r.action === action)
/** THE MOVED STATE, all of it: both team columns, one team placement on the target, the office that follows, the roster row ENDED
 *  with its split terms kept. `office` null = the target team names no office (or a clear). */
function movedState(uid: string, aid: string, to: string | null, office: string | null): { ok: boolean; why: Row } {
  const u = user(uid), a = agentRow(aid), teams = placements(uid, "team").map((r) => r.team_id), offices = placements(uid, "location").map((r) => r.location_id), tm = tmOld()
  const why = { users_team: u?.team_id ?? null, agents_team: a?.team_id ?? null, team_placements: teams, office_placements: offices, office_of_record: u?.location_id ?? null, roster: tm ? { active: tm.is_active, to: tm.effective_to, split: tm.split_percent } : null }
  const ok = (u?.team_id ?? null) === to && (a?.team_id ?? null) === to
    && JSON.stringify(teams) === JSON.stringify(to ? [to] : [])
    && (!office || (u?.location_id === office && offices.length > 0 && offices.every((o) => o === office)))
    && tm?.is_active === false && /^\d{4}-\d{2}-\d{2}$/.test(String(tm?.effective_to ?? "")) && tm?.split_percent === 70
  return { ok, why }
}

// ── the transfer world (brokerage-identity-guard's rail fixture, trimmed, on fixed ids) ───────────────────────────────────────
const TT = id("f", 1), TS = id("f", 2), TA = id("f", 3), TO = id("f", 4), TISA = id("f", 5)
const TX_CLOSED = id("d", 1), TX_FUNDED = id("d", 2), TX_OPEN = id("d", 3), TX_NULL = id("d", 4)
const OF_C = id("d", 11), OF_O = id("d", 12), TK_C = id("d", 21), TK_O = id("d", 22), CTV_C = id("d", 31), OOM_C = id("d", 41), DOC_C = id("d", 51), CS_C = id("d", 61), AC_C = id("d", 71)

async function main() {
  console.log(`wave159-qm2-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const TC = await load("lib/kernel/tenant-creation.ts")
  const USR = await load("lib/kernel/users.ts")
  const AP = await load("app/actions/admin/agent-profile.ts")
  const UU = await load("app/actions/admin/update-user.ts")
  const CACC = await load("lib/auth/contact-access.ts")
  const SRS = await load("lib/search/scoped-record-search.ts")
  const UTT = await load("lib/ai-isa/user-type-tools.ts")
  const LV = await load("lib/auth/lead-visibility.ts")
  const AA = await load("lib/kernel/approval-authority.ts")
  const BT = await load("lib/kernel/brokerage-transfer.ts")
  const FK = await load("lib/kernel/financial.ts")
  const TPL = await load("lib/finance/team-pl-writer.ts")
  const TXS = await load("lib/transactions/transaction-status.ts")
  check("[load] every door this guard drives loads from ROOT",
    typeof USR.assignUserToTeam === "function" && typeof AP.updateAgentProfileAction === "function" && typeof UU.updateUser === "function" && typeof CACC.assertCanActOnContact === "function"
    && typeof SRS.searchScopedRecords === "function" && typeof UTT.USER_TYPE_SEAT_TOOL_BUILDERS?.get_team_board === "function" && typeof LV.leadDeskRecipientUserIds === "function"
    && typeof AA.approverFor === "function" && typeof BT.requestBrokerageTransfer === "function" && typeof FK.createCommissionRecord === "function" && typeof TPL.runTeamPnl === "function")
  const hasMover = typeof TC.moveSeatToTeam === "function"
  const mv = (to: string | null, over: Row = {}) => () => hasMover
    ? TC.moveSeatToTeam(G.__QM2.base(), { brokerageId: BA, userId: U_AGA1, toTeamId: to, actorUserId: U_OWNA, via: "qm2_guard", ...over }, { now: NOW })
    : Promise.resolve({ __absent: "moveSeatToTeam" })
  const assign = (uid: string, to: string) => () => USR.assignUserToTeam({ userId: uid, teamId: to, brokerageId: BA, callerUserId: U_OWNA })
  const profile = (to: string | null, expected?: string | null) => () => AP.updateAgentProfileAction({ targetUserId: U_AGA1, teamId: to, ...(expected !== undefined ? { expectedTeamId: expected } : {}) })
  const updateUser = (updates: Row) => () => UU.updateUser({ userId: U_AGA1, updates })

  // ═══ QZ11 · THE ONE TEAM MOVE ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("QZ11 · a team move ends the old team membership exactly as the office move does — through every door")
  {
    G.__QM2.mem = teamWorld()
    check("QZ11 POSITIVE CONTROL the world: agent 1 is on team 1 by every fact — both columns, one office-1 and one team-1 placement, an ACTIVE roster row (split 70)",
      user(U_AGA1)?.team_id === TA1 && agentRow(AGA1)?.team_id === TA1 && placements(U_AGA1, "team").length === 1 && placements(U_AGA1, "location").length === 1 && tmOld()?.is_active === true)
    check("QZ11 POSITIVE CONTROL the moved-state finder rejects the unmoved world (it cannot pass by accident)", !movedState(U_AGA1, AGA1, TA2, LA2).ok)

    const k = await drive(U_OWNA, mv(TA2))
    const st = movedState(U_AGA1, AGA1, TA2, LA2)
    check("QZ11 POSITIVE the one team move (moveSeatToTeam): both team columns name team 2, ONE team placement (team 2), the office follows (office 2 of record and placed)",
      k.r?.ok === true && k.r?.replay === false && st.ok, { r: k.r, ...st.why })
    const oldTeam = revokedPlacement(10), oldOffice = revokedPlacement(9)
    check("QZ11 NEGATIVE the old team-1 placement and the office-1 placement are REVOKED (stamped), not deleted — with the move as evidence",
      !!oldTeam?.revoked_at && !!oldOffice?.revoked_at && oldTeam?.revoked_by_user_id === U_OWNA && /reassigned/.test(String(((oldTeam?.evidence as Row)?.revoked as Row)?.reason ?? "")), { oldTeam, oldOffice })
    check("QZ11 NEGATIVE the old team's roster row is ENDED (is_active false, effective_to stamped) and its split terms are KEPT (70) — the row is history, never deleted",
      tmOld()?.is_active === false && /^\d{4}-\d{2}-\d{2}$/.test(String(tmOld()?.effective_to)) && tmOld()?.split_percent === 70 && k.r?.rosterEnded === 1 && !k.writes.some((w) => w.table === "team_members" && w.op === "delete"),
      { tm: tmOld(), rosterEnded: k.r?.rosterEnded })
    check("QZ11 NEGATIVE no roster row is INVENTED on the new team (new split terms are an agreement, recorded at Team → Members)",
      !T("team_members").some((r) => r.agent_id === AGA1 && r.team_id === TA2))
    const mvRow = ledger("team.member.move")[0]
    check("QZ11 POSITIVE evidence (law 5): ONE team.member.move ledger row, executed, naming who, from, to and the roster row it ended",
      ledger("team.member.move").length === 1 && mvRow?.status === "executed" && (mvRow?.detail as Row)?.from_team_id === TA1 && (mvRow?.detail as Row)?.to_team_id === TA2
        && JSON.stringify((mvRow?.detail as Row)?.roster_rows_to_end) === JSON.stringify([TM_OLD]), mvRow ? { s: mvRow.status, d: mvRow.detail, o: mvRow.outcome } : "no row")

    const door1 = await drive(U_OWNA, assign(U_AGA1, TA2))
    const s1 = movedState(U_AGA1, AGA1, TA2, LA2)
    check("QZ11 NEGATIVE (door: lib/kernel/users.ts assignUserToTeam) the old team placement and the roster row END, the new placement is granted",
      door1.r?.success === true && s1.ok, { r: door1.r, ...s1.why })

    const door2 = await drive(U_OWNA, profile(TA2))
    const s2 = movedState(U_AGA1, AGA1, TA2, LA2)
    check("QZ11 NEGATIVE (door: app/actions/admin/agent-profile.ts updateAgentProfileAction) the old team placement and the roster row END",
      door2.r?.ok === true && s2.ok, { r: door2.r, ...s2.why })
    check("QZ11 POSITIVE the profile door says what happened in plain words (the roster membership ended, the split terms kept) and refreshes the team and dashboard views",
      /roster membership on the old team was ended/.test(String(door2.r?.note ?? "")) && ENGLISH(String(door2.r?.note ?? "")) && G.__QM2.revalidated.includes("/dashboard/team") && G.__QM2.revalidated.includes("/dashboard:layout"),
      { note: door2.r?.note, revalidated: G.__QM2.revalidated })

    const door3 = await drive(U_OWNA, updateUser({ team_id: TA2 }))
    const s3 = movedState(U_AGA1, AGA1, TA2, LA2)
    check("QZ11 NEGATIVE (door: app/actions/admin/update-user.ts updateUser) the old team placement and the roster row END, and the team and dashboard views refresh",
      door3.r?.success === true && s3.ok && G.__QM2.revalidated.includes("/dashboard/team") && G.__QM2.revalidated.includes("/dashboard:layout"), { r: door3.r, ...s3.why, revalidated: G.__QM2.revalidated })

    const cross = await drive(U_OWNA, updateUser({ team_id: TB1 }))
    check("QZ11 NEGATIVE (tenant from the SESSION) updateUser naming ANOTHER tenant's team is refused in words; the person's team is unchanged and nothing is written",
      cross.r?.success !== true && /not a team of this workspace/.test(errOf(cross.r)) && ENGLISH(errOf(cross.r)) && user(U_AGA1)?.team_id === TA1 && wrote(cross, "users") === 0 && wrote(cross, "organization_members") === 0,
      { r: cross.r, team: user(U_AGA1)?.team_id, writes: cross.writes })

    const same = await drive(U_OWNA, assign(U_AGA1, TA3))
    const teamsSame = placements(U_AGA1, "team").map((r) => r.team_id), officesSame = placements(U_AGA1, "location").map((r) => r.location_id)
    check("QZ11 NEGATIVE a move between two teams of ONE office ends the old team placement (the office rule alone kept both); the office placement stays",
      same.r?.success === true && JSON.stringify(teamsSame) === JSON.stringify([TA3]) && JSON.stringify(officesSame) === JSON.stringify([LA1]) && tmOld()?.is_active === false,
      { r: same.r, teamsSame, officesSame, tm: tmOld() })

    const clear = await drive(U_OWNA, profile(null))
    check("QZ11 NEGATIVE a CLEAR (no team) ends every team placement and the roster row — the agent is on no team by any fact",
      clear.r?.ok === true && user(U_AGA1)?.team_id === null && agentRow(AGA1)?.team_id === null && placements(U_AGA1, "team").length === 0 && tmOld()?.is_active === false,
      { r: clear.r, team: user(U_AGA1)?.team_id, placements: placements(U_AGA1, "team"), tm: tmOld() })

    const lead = await drive(U_OWNA, assign(U_LEADA1, TA2))
    check("QZ11 NEGATIVE a person who LEADS another team is refused in words (the lead link outranks every other team fact) — nothing written",
      lead.r?.success !== true && /leads another team/.test(errOf(lead.r)) && ENGLISH(errOf(lead.r)) && user(U_LEADA1)?.team_id === null && placements(U_LEADA1, "team").map((r) => r.team_id).join() === TA1 && wrote(lead, "users") === 0,
      { r: lead.r, writes: lead.writes })

    const held = await drive(U_OWNA, mv(TA2), { refuse: (t, k) => t === "team_members" && k === "select" })
    check("QZ11 NEGATIVE (fail closed) the roster cannot be read → the move is refused in words and NOTHING is written (not even a ledger row)",
      held.r?.ok === false && held.r?.code === "read_refused" && /nothing was changed/.test(errOf(held.r)) && wrote(held) === 0 && user(U_AGA1)?.team_id === TA1,
      { r: held.r, writes: held.writes })

    const half = await drive(U_OWNA, mv(TA2), { refuse: (t, k) => t === "organization_members" && k === "update" })
    const halfSaid = half.r?.ok === false && half.r?.code === "incomplete" && /Save it again to finish/.test(errOf(half.r)) && ENGLISH(errOf(half.r))
    const finish = await drive(U_OWNA, mv(TA2), { keep: true })
    check("QZ11 POSITIVE a failure AFTER the commit point is said in words (incomplete), and the same move run again FINISHES it — every step converges",
      halfSaid && finish.r?.ok === true && movedState(U_AGA1, AGA1, TA2, LA2).ok, { half: half.r, finish: finish.r, ...movedState(U_AGA1, AGA1, TA2, LA2).why })
  }

  section("QZ11 · two concurrent sessions, a stale screen, and a replay")
  {
    const both = await drive(U_OWNA, () => Promise.all([profile(TA2, TA1)(), profile(TA3, TA1)()]))
    const rs = Array.isArray(both.r) ? both.r : []
    const winners = rs.filter((r: any) => r?.ok === true), losers = rs.filter((r: any) => r?.ok !== true)
    const winnerTeam = user(U_AGA1)?.team_id
    check("QZ11 NEGATIVE two editors move one agent at once from the same screen (team 1 → 2 and team 1 → 3): exactly ONE wins, the other is refused in words",
      winners.length === 1 && losers.length === 1 && /Someone else changed this person's team/.test(errOf(losers[0])) && ENGLISH(errOf(losers[0])), { rs })
    check("QZ11 NEGATIVE after the race the agent holds ONE team placement — the winner's — and both team columns agree with it",
      (winnerTeam === TA2 || winnerTeam === TA3) && agentRow(AGA1)?.team_id === winnerTeam && JSON.stringify(placements(U_AGA1, "team").map((r) => r.team_id)) === JSON.stringify([winnerTeam]),
      { winnerTeam, agent: agentRow(AGA1)?.team_id, placements: placements(U_AGA1, "team") })

    const k2 = await drive(U_OWNA, () => Promise.all([mv(TA2, { expectedFromTeamId: TA1 })(), mv(TA3, { expectedFromTeamId: TA1 })()]))
    const kr = Array.isArray(k2.r) ? k2.r : []
    check("QZ11 NEGATIVE (kernel) the same race at moveSeatToTeam: one ok, one moved_concurrently; one executed move on the ledger",
      kr.filter((r: any) => r?.ok === true).length === 1 && kr.filter((r: any) => r?.code === "moved_concurrently").length === 1 && ledger("team.member.move").filter((r) => r.status === "executed").length === 1,
      { kr, ledger: ledger("team.member.move").map((r) => r.status) })

    const same = await drive(U_OWNA, () => Promise.all([mv(TA2)(), mv(TA2)()]))
    check("QZ11 POSITIVE two sessions making the SAME move both succeed and the work is done once (one team placement, one roster row ended)",
      Array.isArray(same.r) && same.r.every((r: any) => r?.ok === true) && movedState(U_AGA1, AGA1, TA2, LA2).ok && T("team_members").filter((r) => r.agent_id === AGA1 && r.is_active === false).length === 1,
      { r: same.r, ...movedState(U_AGA1, AGA1, TA2, LA2).why })

    await drive(U_OWNA, profile(TA2))
    const stale = await drive(U_OWNA, profile(TA3, TA1), { keep: true })
    check("QZ11 NEGATIVE a STALE screen (it still shows team 1 after the agent moved to team 2) cannot overwrite the move: refused in words, nothing written",
      stale.r?.ok !== true && /Someone else changed this person's team/.test(errOf(stale.r)) && user(U_AGA1)?.team_id === TA2 && wrote(stale, "users") === 0 && wrote(stale, "organization_members") === 0,
      { r: stale.r, team: user(U_AGA1)?.team_id, writes: stale.writes })

    await drive(U_OWNA, mv(TA2))
    const movesBefore = ledger("team.member.move").length
    const again = await drive(U_OWNA, mv(TA2), { keep: true })
    check("QZ11 NEGATIVE (replay) the same move again is a REPLAY: zero writes of any kind, no second ledger row",
      again.r?.ok === true && again.r?.replay === true && again.writes.length === 0 && ledger("team.member.move").length === movesBefore, { r: again.r, writes: again.writes })
    await drive(U_OWNA, assign(U_AGA1, TA2))
    const doorAgain = await drive(U_OWNA, assign(U_AGA1, TA2), { keep: true })
    check("QZ11 NEGATIVE (replay, door) assignUserToTeam called again for the same team writes nothing and emits no second event",
      doorAgain.r?.success === true && wrote(doorAgain) === 0 && doorAgain.calls.emit === 0, { r: doorAgain.r, writes: doorAgain.writes, emit: doorAgain.calls.emit })
  }

  section("QZ11 · the work queued around the person: delegated sends re-checked, the old lead's tasks on their records rerouted")
  {
    const d = await drive(U_OWNA, assign(U_AGA1, TA2))
    const task = (tid: string) => T("tasks").find((t) => t.id === tid)
    const post = (pid: string) => T("social_posts").find((p) => p.id === pid)
    check("QZ11 NEGATIVE the OLD lead's open task on the agent's contact leaves the old lead — rerouted to the NEW team's lead",
      d.r?.success === true && task(TK_MOVER)?.assigned_to_agent_id === AGA_L2, { task: task(TK_MOVER) })
    check("QZ11 POSITIVE CONTROL the old lead's task on THEIR OWN contact and a completed task stay where they were",
      task(TK_LEADOWN)?.assigned_to_agent_id === AGA_L1 && task(TK_DONE)?.assigned_to_agent_id === AGA_L1)
    check("QZ11 NEGATIVE a delegated post still scheduled in the agent's name is re-checked NOW and returned to the agent (draft), with a notice to them",
      post(SP_DELEG)?.status === "draft" && T("notifications").some((n) => n.user_id === U_AGA1 && /returned to you/.test(String(n.title ?? ""))), { post: post(SP_DELEG), notes: T("notifications").map((n) => [n.user_id, n.title]) })
    check("QZ11 POSITIVE CONTROL the post the agent scheduled THEMSELVES is not delegated work and stays scheduled", post(SP_SELF)?.status === "scheduled")
    const re = ledger("membership.queue.recheck")
    check("QZ11 POSITIVE evidence: the queue recheck is one executed ledger row whose outcome counts what it did (returned 1, tasks 1)",
      re.length === 1 && re[0].status === "executed" && re[0].outcome === "seat_live_team_move:returned=1,tasks=1", re.map((r) => [r.status, r.outcome]))
    await drive(U_OWNA, assign(U_AGA1, TA3))
    check("QZ11 POSITIVE a move onto a team with NO lead hands the old lead's task on the agent's record back to the agent who owns the record",
      task(TK_MOVER)?.assigned_to_agent_id === AGA1, task(TK_MOVER))

    // QZ11 × the owner's "multiple people may hold the same role": WHICH lead takes the task is the one actor selection's call
    // (selectDecisionActor narrowed to team-lead seats), judged by the canonical reach — a team's lead is teams.team_lead_id
    // (CLAUDE.md §4), so a second person whose SEAT is team_lead but who does not lead this team is not its lead.
    const U_LEADA2B = id("a", 20), AGA_L2B = id("c", 20)
    const secondSeat = (away: boolean) => (t: Record<string, Row[]>) => {
      t.users.push(usr(U_LEADA2B, BA, "team_lead", LA2, TA2))
      t.organization_members.push(om(20, U_LEADA2B, BA, "location", LA2, null), om(21, U_LEADA2B, BA, "team", null, TA2, "leadership"))
      t.agents.push(ag(AGA_L2B, U_LEADA2B, BA, TA2, LA2))
      if (away) {
        const m = t.organization_members.find((r) => r.id === id("6", 8))!
        m.permissions = { decision_coverage: { away_until: "2099-01-01T00:00:00.000Z" } }
      }
    }
    const both = await drive(U_OWNA, assign(U_AGA1, TA2), { prep: secondSeat(false) })
    check("QZ11 POSITIVE CONTROL a second team-lead SEAT on the new team does not make them its lead: the selection picks the team's lead",
      both.r?.success === true && task(TK_MOVER)?.assigned_to_agent_id === AGA_L2, { task: task(TK_MOVER), r: both.r })
    const awayRun = await drive(U_OWNA, assign(U_AGA1, TA2), { prep: secondSeat(true) })
    check("QZ11 NEGATIVE the new team's lead is AWAY (recorded coverage) and nobody else leads that team: the task goes to the agent who owns the record — never to the away lead, the other team-lead seat or the old lead",
      awayRun.r?.success === true && task(TK_MOVER)?.assigned_to_agent_id === AGA1, { task: task(TK_MOVER), r: awayRun.r })
  }

  section("QZ11 · an agent who LEAVES: the seat and the membership end in one step; their closed-deal history stays (CROSS-LANE from QC1)")
  {
    const DEA = await load("lib/agents/agent-deactivation.ts")
    const SU = await load("lib/kernel/seat-usage.ts")
    const TX_A1C = id("d", 101), TX_A1O = id("d", 102), AC_A1 = id("d", 103), CS_A1 = id("d", 104)
    /** Agent 1 has a CLOSED deal (with its commission and split rows, team of record team 1) and an IN-FLIGHT one. */
    const withHistory = (t: Record<string, Row[]>) => {
      t.transactions.push({ id: TX_A1C, brokerage_id: BA, agent_id: AGA1, contact_id: C_A1, status: "closed", close_date: "2026-05-20" },
        { id: TX_A1O, brokerage_id: BA, agent_id: AGA1, contact_id: C_A1, status: "under_contract" })
      t.agent_commissions = [{ id: AC_A1, brokerage_id: BA, agent_id: AGA1, transaction_id: TX_A1C, gross_commission: 5000, close_date: "2026-05-20" }]
      t.commission_splits = [{ id: CS_A1, brokerage_id: BA, agent_id: AGA1, transaction_id: TX_A1C, metadata: { team_id: TA1, team_source: "user" } }]
    }
    const leave = () => DEA.executeAgentDeactivation(G.__QM2.base(), { brokerageId: BA, agentId: AGA1, userId: U_AGA1, successorAgentId: AGA2, agentBookDisposition: "reassign", actorUserId: U_OWNA })
    const seats = () => SU.resolveSeatUsage(G.__QM2.base(), BA)
    const holders = (r: any): string[] => (Array.isArray(r?.seatHolderIds) ? r.seatHolderIds : [])
    const active = (uid: string) => T("organization_members").filter((r) => r.user_id === uid && !r.revoked_at)

    const s0 = await drive(null, seats, { prep: withHistory })
    check("QZ11 POSITIVE CONTROL before the agent leaves, the canonical seat count (resolveSeatUsage) counts agent 1 as a billed seat",
      s0.r?.ok === true && holders(s0.r).includes(U_AGA1), { ok: s0.r?.ok, holders: holders(s0.r) })
    const gone = await drive(U_OWNA, leave, { prep: withHistory })
    const after = await drive(null, seats, { keep: true })
    check("QZ11 NEGATIVE an agent who leaves (executeAgentDeactivation) is no longer a seat: users.status is switched off WITH the agent row, the seat count drops them (no longer billed), and every placement and the roster row ends",
      gone.r?.ok === true && gone.r?.agentDeactivated === true && gone.r?.seatEnded === true && user(U_AGA1)?.status === "suspended" && agentRow(AGA1)?.is_active === false
        && after.r?.ok === true && !holders(after.r).includes(U_AGA1) && active(U_AGA1).length === 0 && tmOld()?.is_active === false && tmOld()?.split_percent === 70,
      { r: gone.r && { ok: gone.r.ok, deact: gone.r.agentDeactivated, seat: gone.r.seatEnded, refused: gone.r.moveRefusals, threw: gone.r.__threw }, status: user(U_AGA1)?.status, holders: holders(after.r), placements: active(U_AGA1).map((r) => r.scope_kind), roster: tmOld() })
    const tx = (tid: string) => T("transactions").find((r) => r.id === tid)
    check("QZ11 POSITIVE the CLOSED deal keeps its agent and tenant, and its commission and split rows (team of record) are untouched; only the in-flight deal moved to the successor",
      tx(TX_A1C)?.agent_id === AGA1 && tx(TX_A1C)?.brokerage_id === BA && T("agent_commissions").find((r) => r.id === AC_A1)?.agent_id === AGA1
        && ((T("commission_splits").find((r) => r.id === CS_A1)?.metadata as Row)?.team_id === TA1) && tx(TX_A1O)?.agent_id === AGA2,
      { closed: tx(TX_A1C), open: tx(TX_A1O)?.agent_id })
    const agentHeld = await drive(U_OWNA, leave, { prep: withHistory, refuse: (t, k) => t === "agents" && k === "update" })
    check("QZ11 NEGATIVE (both or neither) the agent row cannot be switched off → the seat is put BACK on (never a billed seat with no agent, never an off seat with a working agent), and the result says so in words",
      agentHeld.r?.agentDeactivated === false && user(U_AGA1)?.status === "active" && agentRow(AGA1)?.is_active === true && /the seat was left on/.test(String(agentHeld.r?.seatNotEnded ?? "")) && ENGLISH(String(agentHeld.r?.seatNotEnded ?? "")),
      { r: agentHeld.r && { deact: agentHeld.r.agentDeactivated, why: agentHeld.r.seatNotEnded }, status: user(U_AGA1)?.status })
    const AG_OWN = id("c", 9)
    const ownerStops = await drive(U_OWNA, () => DEA.executeAgentDeactivation(G.__QM2.base(), { brokerageId: BA, agentId: AG_OWN, userId: U_OWNA, successorAgentId: AGA2, agentBookDisposition: "reassign", actorUserId: U_OWNA }),
      { prep: (t) => { t.agents.push(ag(AG_OWN, U_OWNA, BA, null, null)) } })
    check("QZ11 POSITIVE (no over-correction) the OWNER's own agent row ends (they stop producing) but they keep their seat, their sign-in and their workspace placement — only a seat that exists because the person produces ends",
      ownerStops.r?.agentDeactivated === true && agentRow(AG_OWN)?.is_active === false && user(U_OWNA)?.status === "active" && !revokedPlacement(1)?.revoked_at && ownerStops.r?.seatEnded !== true,
      { r: ownerStops.r && { deact: ownerStops.r.agentDeactivated, seat: ownerStops.r.seatEnded, kept: ownerStops.r.seatKeptFor }, status: user(U_OWNA)?.status, placement: revokedPlacement(1)?.revoked_at })
    const seatHeld = await drive(U_OWNA, leave, { prep: withHistory, refuse: (t, k) => t === "users" && k === "update" })
    check("QZ11 NEGATIVE (fail closed) the seat cannot be switched off → the agent row is NOT deactivated either, and the result says why",
      seatHeld.r?.agentDeactivated === false && agentRow(AGA1)?.is_active === true && user(U_AGA1)?.status === "active" && /could not be switched off/.test(String(seatHeld.r?.seatNotEnded ?? "")),
      { r: seatHeld.r && { deact: seatHeld.r.agentDeactivated, why: seatHeld.r.seatNotEnded }, agent: agentRow(AGA1)?.is_active })
  }

  // ═══ 157E · THE OWN-PLAN OFFER WITHOUT A SEAT (integrator ruling on the 157E open item) ══════════════════════════════════════
  section("157E (integrator ruling) · the departing agent's own-plan offer opens WITHOUT a seat — a signed, expiring link bound to the person and the offer")
  {
    const SC = await load("lib/kernel/sponsor-conversion.ts")
    const ACT = await load("app/actions/sponsor-conversion.ts")
    const AUTH = await load("app/actions/auth.ts")
    const CRYPTO = await load("lib/security/secret-crypto.ts")
    const AUTHC = await load("app/constants/auth.ts")
    const PAGE = await load("app/own-plan/[token]/page.tsx")
    const fn = (m: any, k: string) => typeof m?.[k] === "function"
    const DAY = 86_400_000, REAL = Date.now()
    const OFFER = id("5", 1), OFFER_B = id("5", 2), TEAM_OFFER = id("5", 3), NEW_B = id("1", 9), TX_HIST = id("d", 201), SUB = id("4", 1)
    // The purpose's one spelling is the signer's export; the literal is only the fallback at base, where that export is absent.
    const PURPOSE = String(CRYPTO.SPONSOR_OFFER_LINK_PURPOSE ?? "sponsor-conversion-offer-link:v1")
    const offerRow = (oid: string, uid: string, kind: "agent" | "team", paidThrough: number, status = "offered", seatIds: string[] = [uid]): Row => {
      const pt = new Date(paidThrough).toISOString(), we = new Date(paidThrough + 30 * DAY).toISOString()
      return { id: oid, brokerage_id: BA, payer_subscription_id: SUB, subject_user_id: uid, subject_kind: kind, team_id: kind === "team" ? TA1 : null, cycle_key: `${SUB}:2026-01-01#1`,
        trigger: "sponsorship_removed", paid_through_at: pt, window_ends_at: we, status, offered_tier: "solo_agent", terms_digest: `digest-${oid.slice(-4)}`,
        terms: { version: 1, sponsor: { brokerage_id: BA, name: "Tenant A" }, kind, subject_name: kind === "team" ? "Team One" : "Agent One", tier: "solo_agent", tier_label: "Solo Agent",
          seats: seatIds.length, seat_cap: 2, seat_user_ids: seatIds, price: { configured: true, custom_priced: false, monthly_cents: 9900, annual_cents: 99000, setup_fee_cents: null, currency: "usd" },
          paid_through_at: pt, effective_at: pt, window_ends_at: we, window_days: 30, charge_statement: "Nothing is charged unless you accept these exact terms and then pay on the checkout page.",
          continues: ["Your own profile"], needs_permission: [], stays_with_brokerage: ["Client records"], licence_note: null, controller_deadline_note: "" },
        consent: null, holds: null, decided_at: null, converted_brokerage_id: null, converted_subscription_id: null, created_at: V0, updated_at: V0 }
    }
    /** Agent 1 has LEFT (sponsorship removed): the seat is switched off, the agent row inactive, an own-plan offer open, and the
     *  former brokerage still holds their closed deal at a named address and their client — the records the link must never reach. */
    const departed = (paidThrough: number, status = "offered") => (t: Record<string, Row[]>) => {
      user(U_AGA1)!.status = "suspended"; agentRow(AGA1)!.is_active = false
      t.sponsor_conversion_offers = [offerRow(OFFER, U_AGA1, "agent", paidThrough, status), offerRow(OFFER_B, U_AGA2, "agent", paidThrough),
        offerRow(TEAM_OFFER, U_LEADA1, "team", paidThrough, "offered", [U_LEADA1, U_AGA1, U_AGA2])]
      t.transactions.push({ id: TX_HIST, brokerage_id: BA, agent_id: AGA1, contact_id: C_A1, status: "closed", close_date: "2026-05-20", property_address: "12 Hidden Lane" })
      t.subscriptions = [{ id: SUB, brokerage_id: BA, status: "active", current_period_end: new Date(paidThrough).toISOString(), cancel_at: null, tier_id: null }]
      t.sequence_enrollments = []
    }
    const LEAKS = ["Avery", "a1@example.test", "12 Hidden Lane", TX_HIST, C_A1, BA, U_AGA2, U_LEADA1, AGA1, AGA2]
    const leaked = (x: unknown) => { const j = JSON.stringify(x ?? null); return LEAKS.filter((v) => j.includes(v)) }
    const mint = (claims: Record<string, string>, ttlSeconds: number, at = REAL, purpose = PURPOSE): string | null =>
      fn(CRYPTO, "signPurposeToken") ? CRYPTO.signPurposeToken(purpose, claims, { ttlSeconds, now: at }) : null
    /** A link carrying the claims the kernel's minter signs ({ u, o, s } — lib/kernel/sponsor-conversion.ts sponsorOfferLink, not
     *  exported), living until the offer's window end. The kernel's OWN minting is held by source (157E-L2) and driven at the
     *  acceptance, whose 'accepted' link the kernel mints and e-mails (157E-P3). */
    const link = (status: "offered" | "accepted", oid = OFFER, uid = U_AGA1, paidThrough = REAL - DAY): string | null =>
      mint({ u: uid, o: oid, s: status }, Math.floor((paidThrough + 30 * DAY - REAL) / 1000))
    const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }
    const redirectOf = (d: Drive): string => (/^REDIRECT:(.*)$/.exec(String(d.r?.__threw ?? "")) ?? [])[1] ?? ""
    const offer = (oid = OFFER) => T("sponsor_conversion_offers").find((r) => r.id === oid)
    const view = (token: string | null) => fn(ACT, "getSponsorOfferByLinkAction") ? ACT.getSponsorOfferByLinkAction(String(token ?? "")) : Promise.resolve({ __absent: "getSponsorOfferByLinkAction" })
    const respond = (o: Record<string, string>) => fn(ACT, "respondToSponsorOfferByLinkAction") ? ACT.respondToSponsorOfferByLinkAction(form(o)) : Promise.resolve({ __absent: "respondToSponsorOfferByLinkAction" })
    const start = (token: string | null) => fn(ACT, "startSponsorOwnPlanByLinkAction") ? ACT.startSponsorOwnPlanByLinkAction(form({ token: String(token ?? "") })) : Promise.resolve({ __absent: "startSponsorOwnPlanByLinkAction" })
    const render = (token: string | null, searchParams: Record<string, string> = {}) =>
      fn(PAGE, "default") ? PAGE.default({ params: Promise.resolve({ token: String(token ?? "") }), searchParams: Promise.resolve(searchParams) }) : Promise.resolve({ __absent: "app/own-plan/[token]/page.tsx" })
    /** Every string a rendered tree carries (text and string props), and every <form> with its action and fields. */
    const walk = (node: any, out: { text: string[]; forms: Array<{ action: unknown; fields: Record<string, string> }> } = { text: [], forms: [] }) => {
      if (node == null || typeof node === "boolean") return out
      if (typeof node === "string" || typeof node === "number") { out.text.push(String(node)); return out }
      if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
      if (typeof node === "object" && node.props) {
        if (node.type === "form") {
          const fields: Record<string, string> = {}
          const inputs = (n: any): void => { if (n == null || typeof n !== "object") return; if (Array.isArray(n)) { n.forEach(inputs); return } if (n.type === "input" && n.props?.name) fields[n.props.name] = String(n.props.value ?? ""); inputs(n.props?.children) }
          inputs(node.props.children)
          out.forms.push({ action: node.props.action, fields })
        }
        for (const [k, v] of Object.entries(node.props)) { if (k === "children") walk(v, out); else if (typeof v === "string") out.text.push(v) }
      }
      return out
    }
    G.__QM2.createTenant = async (svc: any, input: Record<string, any>) => {
      const ad = input.adoptExistingOwner as { userId: string }
      ;(G.__QM2.mem as MemClient).tables.brokerages.push({ id: NEW_B, name: String(input.brokerageName), plan_tier: String(input.tier), status: "active" })
      const { data, error } = await svc.from("users").update({ brokerage_id: NEW_B }).eq("id", ad.userId).is("brokerage_id", null).select("id")
      if (error || (data ?? []).length !== 1) return { ok: false, error: "the account could not be anchored" }
      ;(G.__QM2.mem as MemClient).tables.agents.push(ag(id("c", 99), ad.userId, NEW_B, null, null))
      return { ok: true, brokerageId: NEW_B, subscriptionId: id("4", 9), checkoutUrl: "https://checkout.stripe.example.test/own-plan" }
    }

    // ── the link itself: the one signer, a named ceiling, bound claims ──
    const t30 = mint({ u: U_AGA1, o: OFFER, s: "offered" }, 30 * 86_400)
    check("157E-L1 the offer link is the ONE purpose-token signer's (lib/security/secret-crypto.ts), allowed past the hour by a NAMED ceiling: a 30-day link mints, one past 396 days does not, every other purpose keeps the one-hour ceiling, and an inherited key ('constructor') is no ceiling",
      !!t30 && mint({}, 397 * 86_400) === null && mint({}, 3601, REAL, "p:test") === null && mint({}, 3600, REAL, "p:test") !== null && mint({}, 30 * 86_400, REAL, "constructor") === null,
      { t30: !!t30 })
    const L0 = link("offered")
    const claims = fn(SC, "verifySponsorOfferLink") ? SC.verifySponsorOfferLink(L0, new Date(REAL)) : null
    const scSrc = stripComments(src("lib/kernel/sponsor-conversion.ts"))
    check("157E-L2 the kernel's minter binds the link to the person's user id, the offer id and the offer's state, living until the offer's own window end (stripped source); the verifier hands those three back and refuses the link once that window has passed",
      /signPurposeToken\(SPONSOR_OFFER_LINK_PURPOSE,\s*\{\s*u:\s*offer\.subject_user_id,\s*o:\s*offer\.id,\s*s:\s*offer\.status\s*\}/.test(scSrc)
        && /const ttlSeconds = Math\.floor\(\(Date\.parse\(offer\.window_ends_at\) - now\.getTime\(\)\) \/ 1000\)/.test(scSrc)
        && !!L0 && claims?.userId === U_AGA1 && claims?.offerId === OFFER && claims?.state === "offered"
        && SC.verifySponsorOfferLink(L0, new Date(REAL + 30 * DAY + 60_000)) === null && SC.verifySponsorOfferLink(L0, new Date(REAL + 28 * DAY)) !== null,
      { claims })
    check("157E-L3 the issuance e-mail carries the signed link to the landing page outside the tenant shell (stripped source), and the shell link remains only as the no-key fallback",
      /sponsorOfferLink\(\{\s*id:\s*offerId,\s*subject_user_id:\s*d\.subjectUserId,\s*status:\s*"offered"/.test(src("lib/kernel/sponsor-conversion.ts") && stripComments(src("lib/kernel/sponsor-conversion.ts")))
        && /token \? `\$\{base\}\$\{SPONSOR_OFFER_LINK_ROUTE\}\/\$\{token\}` : `\$\{base\}\/dashboard\/admin\/billing\?offer=/.test(stripComments(src("lib/kernel/sponsor-conversion.ts"))))
    check("157E-L4 the landing route is PUBLIC by name (no session read, no 307 to /login) and is not under the tenant shell; the shell stays protected",
      fn(AUTHC, "classifyProxyPath") && AUTHC.classifyProxyPath(`/own-plan/${L0 ?? "x.y"}`) === "public" && AUTHC.classifyProxyPath("/dashboard/admin/billing") === "protected"
        && existsSync(join(ROOT, "app/own-plan/[token]/page.tsx")) && !existsSync(join(ROOT, "app/dashboard/own-plan")),
      fn(AUTHC, "classifyProxyPath") ? AUTHC.classifyProxyPath(`/own-plan/${L0 ?? "x.y"}`) : "absent")

    // ── POSITIVE: the suspended agent opens the offer through the link and accepts ──
    const pt = REAL - DAY
    const opened = await drive(null, () => view(L0), { prep: departed(pt) })
    const t = opened.r?.terms
    check("157E-P1 POSITIVE the SUSPENDED agent (no seat, no session) opens their offer through the link: its terms come back — the plan, the price, the start date, the terms digest to agree to",
      user(U_AGA1)?.status === "suspended" && opened.r?.ok === true && t?.state === "offered" && t?.tierLabel === "Solo Agent" && t?.price?.monthlyCents === 9900 && t?.termsDigest === `digest-${OFFER.slice(-4)}` && t?.startsAt === new Date(pt).toISOString(),
      opened.r)
    const touched = new Set<string>()
    await drive(null, () => view(L0), { prep: departed(pt), refuse: (table) => { touched.add(table); return false } })
    check("157E-N1 NEGATIVE the same link reads NO tenant record: the one table it touches is the offer, and what it returns carries none of the former brokerage's client, deal, address, ids or other people (positive control: the raw offer row and the world DO carry them)",
      opened.r?.ok === true && [...touched].join(",") === "sponsor_conversion_offers" && leaked(opened.r).length === 0
        && leaked(T("sponsor_conversion_offers")).length > 0 && leaked(T("contacts")).includes("Avery"),
      { touched: [...touched], leaked: leaked(opened.r) })
    const pageD = await drive(null, () => render(L0), { prep: departed(pt) })
    const pg = walk(pageD.r)
    const acceptForm = pg.forms.find((f) => f.fields.decision === "accept")
    check("157E-P2 POSITIVE the landing page renders the offer for the link — the terms and an accept form carrying the link and the terms digest, a decline form, and no tenant record anywhere on it",
      !pageD.r?.__absent && !pageD.r?.__threw && pg.text.some((s) => /Solo Agent/.test(s)) && !!acceptForm && acceptForm.fields.token === L0 && acceptForm.fields.termsDigest === `digest-${OFFER.slice(-4)}`
        && acceptForm.action === ACT.respondToSponsorOfferByLinkAction && pg.forms.some((f) => f.fields.decision === "decline") && leaked(pg.text).length === 0,
      { absent: pageD.r?.__absent, threw: pageD.r?.__threw, forms: pg.forms.map((f) => f.fields), leaked: leaked(pg.text) })
    const pageSrc = stripComments(src("app/own-plan/[token]/page.tsx"))
    check("157E-N2 NEGATIVE the page reads no session and no table of its own (stripped source): its one read and its two writes are the link doors",
      pageSrc.length > 0 && !/\.from\(|createClient|createServiceClient|getUser|cookies\(/.test(pageSrc) && /getSponsorOfferByLinkAction\(/.test(pageSrc) && /action=\{respondToSponsorOfferByLinkAction\}/.test(pageSrc) && /action=\{startSponsorOwnPlanByLinkAction\}/.test(pageSrc))
    const accepted = await drive(null, () => respond({ token: String(L0), decision: "accept", termsDigest: `digest-${OFFER.slice(-4)}`, billingCycle: "monthly" }), { prep: departed(pt) })
    const next = /^\/own-plan\/([^?]+)\?done=accepted&emailed=1$/.exec(redirectOf(accepted))?.[1] ?? ""
    const nextClaims = next && fn(SC, "verifySponsorOfferLink") ? SC.verifySponsorOfferLink(decodeURIComponent(next)) : null
    // The KERNEL minted this one (lib/kernel/sponsor-conversion.ts respondToSponsorOfferByLink → sponsorOfferLink): its binding and
    // its life are the kernel's, not the guard's.
    const nextLives = !!next && SC.verifySponsorOfferLink(decodeURIComponent(next), new Date(REAL + 28 * DAY)) !== null
      && SC.verifySponsorOfferLink(decodeURIComponent(next), new Date(REAL + 29 * DAY + 60_000)) === null
    check("157E-P3 POSITIVE the suspended agent ACCEPTS through the link: the offer is accepted on these terms with the link recorded as the channel and the person as the actor; the kernel mints the start link bound to the same person and offer in the 'accepted' state, living until the offer's window end, e-mails it to their own address, and the page moves to it",
      offer()?.status === "accepted" && (offer()?.consent as Row)?.channel === "offer_link" && (offer()?.consent as Row)?.user_id === U_AGA1 && (offer()?.consent as Row)?.terms_digest === `digest-${OFFER.slice(-4)}`
        && accepted.calls.sends === 1 && G.__QM2.sentTo[0] === user(U_AGA1)?.email && nextClaims?.state === "accepted" && nextClaims?.offerId === OFFER && nextClaims?.userId === U_AGA1 && nextLives,
      { redirect: redirectOf(accepted), status: offer()?.status, consent: offer()?.consent, sends: accepted.calls.sends })
    check("157E-N3 NEGATIVE accepting opened NO tenant door: the seat is still switched off and still in the former brokerage, and nothing outside the offer, the evidence ledger and the payer's notice was written",
      // Anchored on the acceptance having happened (its offer write): with no acceptance there is nothing to judge.
      wrote(accepted, "sponsor_conversion_offers") === 1 && user(U_AGA1)?.status === "suspended" && user(U_AGA1)?.brokerage_id === BA
        && accepted.writes.every((w) => ["sponsor_conversion_offers", "agent_action_ledger", "action_ledger", "notifications"].includes(w.table)),
      { tables: [...new Set(accepted.writes.map((w) => w.table))] })
    const signInStill = await drive(null, () => { G.__QM2.signInAs = U_AGA1; return AUTH.loginUser("agent@example.test", "irrelevant") }, { keep: true })
    G.__QM2.signInAs = null
    check("157E-N4 NEGATIVE the suspended seat's normal sign-in is still refused and signed straight back out after the link was used — it lands in no tenant",
      // Anchored on the link having been used (the offer is accepted): the refusal must hold AFTER it, not merely before.
      offer()?.status === "accepted" && signInStill.r?.success === false && /deactivated/.test(String(signInStill.r?.error ?? "")) && signInStill.calls.signOut === 1, signInStill.r)
    const reused = await drive(null, () => respond({ token: String(L0), decision: "decline" }), { keep: true })
    const reusedView = await drive(null, () => view(L0), { keep: true })
    check("157E-N5 NEGATIVE the REUSED link is refused: the decided offer cannot be decided again through it (it now reads 'already used', with no terms), and nothing is written",
      /\?e=link_used$/.test(redirectOf(reused)) && wrote(reused) === 0 && offer()?.status === "accepted" && reusedView.r?.ok === false && reusedView.r?.code === "link_used" && !reusedView.r?.terms,
      { redirect: redirectOf(reused), view: reusedView.r })

    // ── POSITIVE: the 'accepted' link starts the plan; the seat lands in the person's own account, never the old tenant ──
    const nextTok = decodeURIComponent(next)
    const started = await drive(null, () => start(nextTok), { keep: true })
    const oldPlacements = T("organization_members").filter((r) => r.user_id === U_AGA1 && r.brokerage_id === BA && !r.revoked_at)
    check("157E-P4 POSITIVE the 'accepted' link STARTS the own plan: on to Stripe's hosted checkout, the offer converted, the seat in the person's NEW account and switched back on there — and every placement in the former brokerage revoked",
      redirectOf(started) === "https://checkout.stripe.example.test/own-plan" && started.calls.tenants === 1 && offer()?.status === "converted" && offer()?.converted_brokerage_id === NEW_B
        && user(U_AGA1)?.brokerage_id === NEW_B && user(U_AGA1)?.status === "active" && oldPlacements.length === 0,
      { redirect: redirectOf(started), threw: started.r?.__threw, status: offer()?.status, user: user(U_AGA1) && { b: user(U_AGA1)!.brokerage_id, s: user(U_AGA1)!.status }, old: oldPlacements.length })
    const startedAgain = await drive(null, () => start(nextTok), { keep: true })
    check("157E-N6 NEGATIVE the start link REUSED is refused ('already used'): no second account, no second billing relationship",
      /\?e=link_used$/.test(redirectOf(startedAgain)) && startedAgain.calls.tenants === 0 && wrote(startedAgain) === 0, redirectOf(startedAgain))
    const signedIn = await drive(null, () => { G.__QM2.signInAs = U_AGA1; return AUTH.loginUser("agent@example.test", "irrelevant") }, { keep: true })
    G.__QM2.signInAs = null
    check("157E-P5 POSITIVE once their own plan has started, the person's normal sign-in works — and lands in their own account, outside the former brokerage",
      signedIn.r?.success === true && user(U_AGA1)?.brokerage_id === NEW_B && user(U_AGA1)?.brokerage_id !== BA, signedIn.r)

    // ── NEGATIVE: expired, other-user, tampered and other-purpose links are refused; a link is not a session ──
    const expired = mint({ u: U_AGA1, o: OFFER, s: "offered" }, 60, REAL - 2 * 3_600_000)
    const fresh = mint({ u: U_AGA1, o: OFFER, s: "offered" }, 60)
    const exp = await drive(null, () => respond({ token: String(expired), decision: "accept", termsDigest: `digest-${OFFER.slice(-4)}` }), { prep: departed(pt) })
    const expView = await drive(null, () => view(expired), { keep: true })
    const freshView = await drive(null, () => view(fresh), { keep: true })
    check("157E-N7 NEGATIVE an EXPIRED link is refused — no read, no write (positive control: the same claims minted now open the offer)",
      !!expired && /\?e=link_invalid$/.test(redirectOf(exp)) && wrote(exp) === 0 && offer()?.status === "offered" && expView.r?.ok === false && expView.r?.code === "link_invalid" && freshView.r?.ok === true,
      { redirect: redirectOf(exp), view: expView.r, control: freshView.r?.ok })
    const otherUser = mint({ u: U_AGA2, o: OFFER, s: "offered" }, 3600)
    const other = await drive(null, () => respond({ token: String(otherUser), decision: "decline" }), { prep: departed(pt) })
    const otherView = await drive(null, () => view(otherUser), { keep: true })
    const otherOwn = await drive(null, () => view(link("offered", OFFER_B, U_AGA2)), { keep: true })
    check("157E-N8 NEGATIVE an OTHER USER's link is refused on this offer — no terms, no write (positive control: their own link opens their own offer)",
      !!otherUser && /\?e=not_your_offer$/.test(redirectOf(other)) && wrote(other) === 0 && offer()?.status === "offered" && otherView.r?.code === "not_your_offer" && !otherView.r?.terms && otherOwn.r?.ok === true,
      { redirect: redirectOf(other), view: otherView.r, control: otherOwn.r?.ok })
    const tampered = L0 ? `${L0.slice(0, -2)}${L0.slice(-2) === "AA" ? "BB" : "AA"}` : null
    const otherPurpose = mint({ u: U_AGA1, o: OFFER, s: "offered" }, 300, REAL, "voice-whisper-bridge-answer:v1")
    const tamp = await drive(null, () => view(tampered), { prep: departed(pt) })
    const purp = await drive(null, () => view(otherPurpose), { keep: true })
    check("157E-N9 NEGATIVE a TAMPERED link and a token minted for ANOTHER purpose with the same claims are refused",
      tamp.r?.code === "link_invalid" && purp.r?.code === "link_invalid" && !!otherPurpose, { tampered: tamp.r, otherPurpose: purp.r })
    const sessionDoor = await drive(null, () => (fn(ACT, "getMySponsorConversionOffersAction") ? ACT.getMySponsorConversionOffersAction() : { __absent: true }), { prep: departed(pt) })
    const linkDoors = (() => { const a = stripComments(src("app/actions/sponsor-conversion.ts")); const at = a.indexOf("const linkPage"); return at < 0 ? "" : a.slice(at) })()
    check("157E-N10 NEGATIVE the link is not a session: with no sign-in the session doors answer nothing, and the link doors read no session, take no id from the caller and verify the link before anything else",
      sessionDoor.r?.ok === false && (sessionDoor.r?.offers ?? []).length === 0 && linkDoors.length > 0 && !/session\(\)|getUser|createClient\(\)/.test(linkDoors)
        && (linkDoors.match(/const link = verifySponsorOfferLink\(token\)\s*\n\s*if \(!link\) return/g) ?? []).length === 3 && !/form\.get\("(offerId|userId|brokerageId)"\)/.test(linkDoors),
      { session: sessionDoor.r, doors: linkDoors.length })
    const offeredStart = await drive(null, () => start(L0), { prep: departed(pt) })
    check("157E-N11 NEGATIVE the decide link cannot START a plan (it names the 'offered' state): no account, no write",
      /\?e=not_accepted$/.test(redirectOf(offeredStart)) && offeredStart.calls.tenants === 0 && wrote(offeredStart) === 0, redirectOf(offeredStart))
    const early = await drive(null, () => start(link("accepted", OFFER, U_AGA1, REAL + 10 * DAY)), { prep: departed(REAL + 10 * DAY, "accepted") })
    const earlyView = await drive(null, () => view(link("accepted", OFFER, U_AGA1, REAL + 10 * DAY)), { keep: true })
    check("157E-N12 NEGATIVE before the paid-through date the start link starts nothing (the seat stays put, still switched off) — and the link stays usable for that date",
      /\?e=wait$/.test(redirectOf(early)) && early.calls.tenants === 0 && user(U_AGA1)?.brokerage_id === BA && user(U_AGA1)?.status === "suspended" && offer()?.status === "accepted"
        && earlyView.r?.ok === true && earlyView.r?.terms?.canStart === false,
      { redirect: redirectOf(early), view: earlyView.r?.terms?.canStart })

    // ── decline, and a TEAM offer's link shows no roster ──
    const declined = await drive(null, () => respond({ token: String(L0), decision: "decline" }), { prep: departed(pt) })
    const declinedPage = await drive(null, () => render(L0, { done: "declined" }), { keep: true })
    check("157E-P6 POSITIVE declining through the link records the decline (nothing charged) and the page says so; the link is then spent",
      offer()?.status === "declined" && (offer()?.consent as Row)?.channel === "offer_link" && /done=declined$/.test(redirectOf(declined)) && walk(declinedPage.r).text.some((s) => /You declined/.test(s)),
      { redirect: redirectOf(declined), status: offer()?.status })
    const teamLink = link("offered", TEAM_OFFER, U_LEADA1)
    const teamView = await drive(null, () => view(teamLink), { prep: departed(pt) })
    check("157E-N13 NEGATIVE a TEAM offer's link shows the team's terms and NOT its roster: no member id, no brokerage id (positive control: the stored offer lists the members)",
      teamView.r?.ok === true && teamView.r?.terms?.kind === "team" && leaked(teamView.r).filter((v) => v !== U_LEADA1).length === 0 && !JSON.stringify(teamView.r).includes(U_LEADA1)
        && ((offer(TEAM_OFFER)?.terms as Row)?.seat_user_ids as string[] ?? []).includes(U_AGA2),
      { leaked: leaked(teamView.r) })
    G.__QM2.createTenant = null
  }

  // ═══ QZ36 · STALE ACCESS ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("QZ36 · after the move the OLD lead's voice board, bell, approvals, gate and search drop the agent; the NEW lead's have it")
  {
    const board = (lead: string) => async () => {
      const t = UTT.USER_TYPE_SEAT_TOOL_BUILDERS.get_team_board({ seat: "team_lead", brokerageId: BA, userId: lead, vendorId: null, titleDealIds: [] })
      const out = await t.execute({}, { toolCallId: "qm2", messages: [] })
      return (Array.isArray(out?.members) ? out.members : []).map((m: Row) => String(m.agentId))
    }
    const viaDoor = async (seat: string, f: () => Promise<any>) => { await drive(U_OWNA, assign(U_AGA1, TA2)); return drive(seat, f, { keep: true }) }
    /** The LEGACY state m1510 cleans: the agent moved by both columns before this lane, the old roster row left ACTIVE. */
    const legacy = (t: Record<string, Row[]>) => {
      const a = t.agents.find((x) => x.id === AGA1); if (a) a.team_id = TA2
      const u = t.users.find((x) => x.id === U_AGA1); if (u) { u.team_id = TA2; u.location_id = LA2 }
    }

    const b0 = await drive(U_LEADA1, board(U_LEADA1))
    check("QZ36 POSITIVE CONTROL before the move, team 1's lead hears agent 1 on their spoken team board (get_team_board)", Array.isArray(b0.r) && b0.r.includes(AGA1), b0.r)
    const b1 = await viaDoor(U_LEADA1, board(U_LEADA1))
    check("QZ36 NEGATIVE (voice) after the move, the OLD lead's spoken board no longer lists agent 1", Array.isArray(b1.r) && !b1.r.includes(AGA1), b1.r)
    const b2 = await viaDoor(U_LEADA2, board(U_LEADA2))
    check("QZ36 POSITIVE (voice) the NEW lead's spoken board lists agent 1", Array.isArray(b2.r) && b2.r.includes(AGA1), b2.r)
    const b3 = await drive(U_LEADA1, board(U_LEADA1), { prep: legacy })
    check("QZ36 NEGATIVE (the historical roster grants no access) with the old roster row still ACTIVE (moved before this lane), the old lead's board does not list agent 1",
      Array.isArray(b3.r) && !b3.r.includes(AGA1) && T("team_members").find((r) => r.id === TM_OLD)?.is_active === true, b3.r)

    const bell = () => LV.leadDeskRecipientUserIds(G.__QM2.base(), BA, { preferAgentId: AGA1 })
    const n0 = await drive(null, bell)
    check("QZ36 POSITIVE CONTROL before the move, a lead worked by agent 1 pages team 1's lead", Array.isArray(n0.r) && n0.r.includes(U_LEADA1) && !n0.r.includes(U_LEADA2), n0.r)
    const n1 = await viaDoor(null as never, bell)
    check("QZ36 NEGATIVE (bell) after the move it pages the NEW lead and not the old one", Array.isArray(n1.r) && n1.r.includes(U_LEADA2) && !n1.r.includes(U_LEADA1), n1.r)
    const n2 = await drive(null, bell, { prep: legacy })
    check("QZ36 NEGATIVE (the historical roster grants no access) with the old roster row still ACTIVE, the bell pages the new lead, not the old one",
      Array.isArray(n2.r) && n2.r.includes(U_LEADA2) && !n2.r.includes(U_LEADA1), n2.r)

    const approver = () => AA.approverFor({ brokerageId: BA, assetKind: "social_post", scope: { agentId: AGA1 }, client: G.__QM2.base() })
    const a0 = await drive(null, approver)
    check("QZ36 POSITIVE CONTROL before the move, team 1's lead is a permitted approver (oversight) of agent 1's post", a0.r?.ok === true && a0.r.permittedUserIds.includes(U_LEADA1), a0.r)
    const a1 = await viaDoor(null as never, approver)
    check("QZ36 NEGATIVE (decision) after the move the OLD lead is no longer a permitted approver of agent 1's work; the agent and the brokerage still are",
      a1.r?.ok === true && !a1.r.permittedUserIds.includes(U_LEADA1) && a1.r.permittedUserIds.includes(U_AGA1) && a1.r.permittedUserIds.includes(U_OWNA), a1.r)

    const gate = (cid: string) => () => CACC.assertCanActOnContact(cid, { intent: "read" })
    const g1 = await viaDoor(U_LEADA1, gate(C_A1))
    const g2 = await viaDoor(U_LEADA2, gate(C_A1))
    check("QZ36 NEGATIVE (gate; held from lane ZA2) after the move the old lead's next request on the agent's contact is refused; the new lead's is admitted",
      g1.r?.ok !== true && g2.r?.ok === true, { old: g1.r, neu: g2.r })
    const search = (seat: string) => () => SRS.searchScopedRecords(G.__QM2.base(), { userId: seat, brokerageId: BA, userType: "team_lead", platformRole: null }, "example")
    const ids = (r: any): string[] => (Array.isArray(r?.contacts) ? r.contacts : []).map((h: Row) => String(h.id))
    const s1 = await viaDoor(U_LEADA1, search(U_LEADA1)), s2 = await viaDoor(U_LEADA2, search(U_LEADA2))
    check("QZ36 NEGATIVE (search; held from lane ZA2) after the move the old lead's search no longer finds the agent's contact; the new lead's does",
      !ids(s1.r).includes(C_A1) && ids(s2.r).includes(C_A1), { old: ids(s1.r), neu: ids(s2.r) })
  }

  // ═══ QZ12 · CLOSED DEALS STAY WITH THE ORIGIN ══════════════════════════════════════════════════════════════════════════════
  section("QZ12 · the adoption rail keeps closed deals (and every row linked to them) in the origin; open deals move under the recorded consent")
  {
    const families: Array<{ table: string }> = Array.isArray(BT.TRANSFER_DATA_FAMILIES) ? BT.TRANSFER_DATA_FAMILIES : []
    const transferWorld = (): MemClient => {
      const seed: Record<string, Row[]> = {
        brokerages: [
          { id: TT, name: "Harbor Realty", plan_tier: "brokerage", status: "active", deleted_at: null, archived_at: null, ai_isa_system_user_id: null },
          { id: TS, name: "Harbor Realty", plan_tier: "solo_agent", status: "active", deleted_at: null, archived_at: null, ai_isa_system_user_id: TISA },
        ],
        users: [
          { id: TA, email: "max@harbor.test", brokerage_id: TT, user_type: "broker_owner", platform_role: null, first_name: "Max", last_name: "Ng", team_id: null },
          { id: TO, email: "dana@solo.test", brokerage_id: TS, user_type: "admin", platform_role: null, first_name: "Dana", last_name: "Lee", team_id: null },
          { id: TISA, email: "isa@solo.test", brokerage_id: TS, user_type: "isa", platform_role: "ai_isa_system", first_name: "ISA", last_name: "", team_id: null },
        ],
        agents: [{ id: "ag-o", user_id: TO, brokerage_id: TS, team_id: null }],
        teams: [],
        user_role_assignments: [{ id: "ura-o", user_id: TO, role: "admin", brokerage_id: TS }],
        subscriptions: [
          { id: "sub-t", brokerage_id: TT, status: "active", stripe_subscription_id: "sub_T", stripe_customer_id: "cus_T", trial_end: null, current_period_end: "2026-11-01", created_at: "2026-01-01" },
          { id: "sub-s", brokerage_id: TS, status: "trialing", stripe_subscription_id: null, stripe_customer_id: null, trial_end: "2026-10-28", current_period_end: "2026-10-28", created_at: "2026-10-01" },
        ],
        brokerage_transfer_requests: [], agent_action_ledger: [], notifications: [], lifecycle_events: [],
        commission_splits: [{ id: CS_C, brokerage_id: TS, transaction_id: TX_CLOSED, agent_id: "ag-o", metadata: {} }],
        agent_commissions: [{ id: AC_C, brokerage_id: TS, transaction_id: TX_CLOSED, agent_id: "ag-o", gross_commission: 9000 }],
      }
      for (const f of families) seed[f.table] = seed[f.table] ?? []
      seed.transactions.push(
        { id: TX_CLOSED, brokerage_id: TS, agent_id: "ag-o", status: "closed", offer_id: OF_C },
        { id: TX_FUNDED, brokerage_id: TS, agent_id: "ag-o", status: "funded", offer_id: null },
        { id: TX_OPEN, brokerage_id: TS, agent_id: "ag-o", status: "active", offer_id: OF_O },
        { id: TX_NULL, brokerage_id: TS, agent_id: "ag-o", offer_id: null },
      )
      seed.offers.push({ id: OF_C, brokerage_id: TS, transaction_id: TX_CLOSED }, { id: OF_O, brokerage_id: TS, transaction_id: TX_OPEN })
      seed.tasks.push({ id: TK_C, brokerage_id: TS, transaction_id: TX_CLOSED }, { id: TK_O, brokerage_id: TS, transaction_id: TX_OPEN })
      seed.contract_term_versions.push({ id: CTV_C, brokerage_id: TS, transaction_id: null, offer_id: OF_C })
      seed.outside_offer_messages.push({ id: OOM_C, brokerage_id: TS, offer_id: OF_C })
      seed.documents.push({ id: DOC_C, brokerage_id: TS, transaction_id: TX_CLOSED })
      seed.contacts.push({ id: "ct-s", brokerage_id: TS, agent_id: "ag-o" })
      return memSupabase(seed, { uuidIds: true })
    }
    const deps = (svc: MemClient) => ({
      now: () => NOW,
      assignUserToBrokerage: async (p: Row) => {
        await svc.from("users").update({ brokerage_id: p.brokerageId }).eq("id", p.userId)
        await svc.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId)
        await svc.from("user_role_assignments").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId)
        return { success: true }
      },
      assignRole: async (p: Row) => {
        await svc.from("users").update({ user_type: p.newRole }).eq("id", p.userId)
        await svc.from("user_role_assignments").upsert({ user_id: p.userId, role: p.newRole, brokerage_id: p.brokerageId, team_id: p.teamId ?? null }, { onConflict: "user_id,role" })
        return { success: true }
      },
      domainRecords: async () => ({ success: true, agentId: "ag", coordinatorId: null, domainRecordsCreated: [] }),
      seatGate: async () => ({ allowed: true, reason: "within_limit", message: null }),
      mayUseAndAfford: async () => ({ allowed: true, reason: "ok" }),
      readiness: async () => ({ ready: true, blockers: [], checkedAt: NOW.toISOString() }),
      emit: async () => ({}),
      notifyAdmins: async () => 1,
      notifyStaff: async () => 1,
    })
    const where = (t: string, rid: string) => T(t).find((r) => r.id === rid)?.brokerage_id
    const adopt = async () => {
      const svc = G.__QM2.mem as MemClient
      const req = await BT.requestBrokerageTransfer(svc, { targetBrokerageId: TT, initiatedByUserId: TA, subjectEmail: "dana@solo.test", targetRole: "agent", reason: "Welcome aboard" }, deps(svc))
      if (!req?.ok) return { stage: "request", req }
      const consent = await BT.recordBrokerageTransferConsent(svc, { requestId: req.request.id, actor: { userId: TO, brokerageId: TS, kind: "subject" }, decision: "consent", statement: "I, Dana Lee, consent to moving my workspace into Harbor Realty.", channel: "settings_ui" }, deps(svc))
      return { stage: "consent", consent, requestId: req.request.id }
    }
    const run = await drive(null, adopt, { world: transferWorld })
    const reqRow = T("brokerage_transfer_requests")[0]
    check("QZ12 POSITIVE CONTROL the adoption ran to completion through the real rail (request → the owner's consent → migration)",
      run.r?.stage === "consent" && run.r?.consent?.ok === true && run.r?.consent?.migration?.ok === true && reqRow?.status === "completed", { r: run.r, status: reqRow?.status, last: reqRow?.migration?.last_error })
    check("QZ12 NEGATIVE the CLOSED deal and the FUNDED deal stay in the origin workspace (never re-homed)",
      where("transactions", TX_CLOSED) === TS && where("transactions", TX_FUNDED) === TS, { closed: where("transactions", TX_CLOSED), funded: where("transactions", TX_FUNDED) })
    check("QZ12 NEGATIVE every row linked to the closed deal stays with it: its offer, its task, its document, its offer's term history and email loop",
      where("offers", OF_C) === TS && where("tasks", TK_C) === TS && where("documents", DOC_C) === TS && where("contract_term_versions", CTV_C) === TS && where("outside_offer_messages", OOM_C) === TS,
      { offer: where("offers", OF_C), task: where("tasks", TK_C), doc: where("documents", DOC_C), ctv: where("contract_term_versions", CTV_C), oom: where("outside_offer_messages", OOM_C) })
    check("QZ12 POSITIVE the open deal, its offer and task, a deal with no status, and the person's contact MOVE to the adopting brokerage",
      where("transactions", TX_OPEN) === TT && where("offers", OF_O) === TT && where("tasks", TK_O) === TT && where("transactions", TX_NULL) === TT && where("contacts", "ct-s") === TT)
    check("QZ12 POSITIVE the commission records keyed to the closed deal (commission_splits, agent_commissions) are untouched in the origin — attribution preserved",
      where("commission_splits", CS_C) === TS && where("agent_commissions", AC_C) === TS && !families.some((f) => /^commission_|^agent_commissions$/.test(f.table)))
    const deals = reqRow?.migration?.deals as Row | undefined
    check("QZ12 POSITIVE (open deals travel only with recorded agreement) the migration record names the open deal that moved and the consent it moved under (who, when, how), and counts what stayed",
      !!deals && deals.retained_closed === 2 && Array.isArray(deals.open_deal_ids) && deals.open_deal_ids.includes(TX_OPEN) && (deals.agreement as Row)?.consent_by === TO && (deals.agreement as Row)?.consent_channel === "settings_ui" && !!(deals.agreement as Row)?.consent_at
        && (deals.retained_children as Row)?.offers === 1 && (deals.retained_children as Row)?.tasks === 1, deals ?? "no deals record")

    // The retained families are DERIVED from the schema cache: a family naming a deal (or an offer) by a column must be listed.
    const byTx: string[] = [...(BT.TRANSFER_DEAL_CHILDREN_BY_TRANSACTION ?? [])], byOffer: string[] = [...(BT.TRANSFER_DEAL_CHILDREN_BY_OFFER ?? [])]
    const snap = SCHEMA_SNAPSHOT as Record<string, readonly string[]>
    const naming = (s: Record<string, readonly string[]>, col: string) => families.map((f) => f.table).filter((t) => t !== "transactions" && (s[t] ?? []).includes(col)).sort()
    check("QZ12 NEGATIVE every transfer family that names a deal by transaction_id (schema cache) is retained with a closed deal — none missing, none invented",
      byTx.length > 0 && JSON.stringify(naming(snap, "transaction_id")) === JSON.stringify([...byTx].sort()), { derived: naming(snap, "transaction_id"), listed: byTx })
    check("QZ12 NEGATIVE every transfer family that names an offer by offer_id is retained with a closed deal's offer — none missing, none invented",
      byOffer.length > 0 && JSON.stringify(naming(snap, "offer_id")) === JSON.stringify([...byOffer].sort()), { derived: naming(snap, "offer_id"), listed: byOffer })
    check("QZ12 POSITIVE CONTROL the deriver sees a family that gains a transaction_id column (planted cache)", naming({ ...snap, contacts: [...(snap.contacts ?? []), "transaction_id"] }, "transaction_id").includes("contacts"))
    const closedSet = [...(BT.TRANSFER_RETAINED_DEAL_STATUSES ?? [])]
    const vocab = ((CHECK_VOCABULARIES as Record<string, Record<string, readonly string[]>>).transactions?.status ?? []) as readonly string[]
    check("QZ12 POSITIVE the retained statuses ARE the boards' closed column (one vocabulary) and every one is a value the database stores",
      closedSet.length > 0 && JSON.stringify(closedSet) === JSON.stringify(TXS.PIPELINE_COLUMN_STATUSES?.closed ?? null) && closedSet.every((s) => vocab.includes(s)), { closedSet, vocab })
  }

  section("QZ12 · a commission carries its team of record; the team P&L credits it there whoever the agent is with now")
  {
    const CTX = { userId: U_OWNA, agentId: null, brokerageId: BA, userType: "broker_owner", isTenantPrincipal: true }
    const DX1 = id("d", 81), DX2 = id("d", 82)
    const withDeals = (t: Record<string, Row[]>) => {
      t.transactions.push({ id: DX1, brokerage_id: BA, agent_id: AGA1, status: "closed", close_date: "2026-06-10", contract_date: "2026-05-01" },
        { id: DX2, brokerage_id: BA, agent_id: AGA1, status: "closed", close_date: "2026-06-12", contract_date: "2026-05-05" })
      t.agent_commissions = t.agent_commissions ?? []; t.commission_splits = t.commission_splits ?? []
    }
    const file = (deal: string) => () => FK.createCommissionRecord({ ctx: CTX, agentId: AGA1, transactionId: deal, grossCommission: 10000, splitPercentage: 70, closeDate: "2026-06-10" })
    const stampOn = (deal: string) => (T("commission_splits").find((s) => s.transaction_id === deal)?.metadata ?? {}) as Row
    const c0 = await drive(U_OWNA, file(DX1), { prep: withDeals })
    check("QZ12 POSITIVE a commission filed while agent 1 is on team 1 carries team 1 as its team of record (the split row's metadata, from the one precedence rule)",
      c0.r?.success === true && stampOn(DX1).team_id === TA1 && stampOn(DX1).team_source === "user", { r: c0.r?.error ?? c0.r?.success, meta: stampOn(DX1) })
    await drive(U_OWNA, assign(U_AGA1, TA2), { keep: true })
    const c1 = await drive(U_OWNA, file(DX2), { keep: true })
    check("QZ12 NEGATIVE after the move a new commission carries team 2, and the earlier one still says team 1 (a later move never re-attributes it)",
      c1.r?.success === true && stampOn(DX2).team_id === TA2 && stampOn(DX1).team_id === TA1, { meta1: stampOn(DX1), meta2: stampOn(DX2) })

    // ── MN2 P2-1 (wave 159 Dec 23 round B, lane MN2 — independent review A): a commission filed while the agent is on NO team is
    // stamped "no team" (metadata.team_id = null), so a later move cannot read it as unrecorded and pay the new team.
    const DX3 = id("d", 84)
    const noTeam = (t: Record<string, Row[]>) => {
      withDeals(t)
      t.transactions.push({ id: DX3, brokerage_id: BA, agent_id: AGA1, status: "closed", close_date: "2026-06-14", contract_date: "2026-05-07" })
      const a = t.agents.find((x) => x.id === AGA1); if (a) a.team_id = null
      const u = t.users.find((x) => x.id === U_AGA1); if (u) u.team_id = null
      const tm = t.team_members.find((x) => x.id === TM_OLD); if (tm) { tm.is_active = false; tm.effective_to = "2026-05-31" }
    }
    const hasKey = (o: Row, k: string) => Object.prototype.hasOwnProperty.call(o, k)
    const c2 = await drive(U_OWNA, file(DX3), { prep: noTeam })
    const meta3 = stampOn(DX3)
    check("MN2-P2-1 POSITIVE (RED AT BASE) a commission filed while the agent is on NO team carries an explicit no-team stamp: metadata.team_id = null, team_source 'none' (the base wrote no key, which reads as 'no record')",
      c2.r?.success === true && hasKey(meta3, "team_id") && meta3.team_id === null && meta3.team_source === "none", { r: c2.r?.error ?? c2.r?.success, meta: meta3 })
    const ROSTER_READ = "team_id, is_active, effective_from, effective_to"
    const c3 = await drive(U_OWNA, file(DX3), { prep: noTeam, refuse: (t, k, a) => t === "team_members" && k === "select" && String(a?.[0]) === ROSTER_READ })
    const meta4 = stampOn(DX3)
    check("MN2-P2-1 NEGATIVE (fail closed) when the roster read behind the answer is REFUSED the commission is still filed but NOT stamped 'no team' — no team_id key at all: an unknown is never recorded as no team",
      c3.r?.success === true && !hasKey(meta4, "team_id"), { r: c3.r?.error ?? c3.r?.success, meta: meta4 })
    check("MN2-P2-1 POSITIVE CONTROL the refusal rule reaches the resolver's roster read (the refused run differs from the clean one only in the stamp)",
      c2.r?.success === true && c3.r?.success === true && hasKey(meta3, "team_id") && !hasKey(meta4, "team_id"), { clean: meta3, refused: meta4 })

    const pnlWorld = (t: Record<string, Row[]>) => {
      withDeals(t)
      const a = t.agents.find((x) => x.id === AGA1); if (a) a.team_id = TA2
      const u = t.users.find((x) => x.id === U_AGA1); if (u) u.team_id = TA2
      const tm = t.team_members.find((x) => x.id === TM_OLD); if (tm) { tm.is_active = false; tm.effective_to = "2026-06-11" }
      t.agent_commissions = [
        { id: id("d", 91), brokerage_id: BA, agent_id: AGA1, transaction_id: DX1, gross_commission: 10000, agent_commission: 7000, net_to_agent: 7000, close_date: "2026-06-10" },
        { id: id("d", 92), brokerage_id: BA, agent_id: AGA1, transaction_id: DX2, gross_commission: 6000, agent_commission: 4200, net_to_agent: 4200, close_date: "2026-06-12" },
        { id: id("d", 93), brokerage_id: BA, agent_id: AGA2, transaction_id: id("d", 83), gross_commission: 3000, agent_commission: 2400, net_to_agent: 2400, close_date: "2026-06-05" },
      ]
      t.commission_splits = [
        { id: id("d", 94), brokerage_id: BA, transaction_id: DX1, agent_id: AGA1, metadata: { team_id: TA1, team_source: "user" } },
        { id: id("d", 95), brokerage_id: BA, transaction_id: DX2, agent_id: AGA1, metadata: { team_id: TA2, team_source: "user" } },
        // MN2 P2-1: a commission AGA2 (team 2's roster member) closed while on NO team, stamped so — team 2 is never credited it.
        { id: id("d", 96), brokerage_id: BA, transaction_id: id("d", 85), agent_id: AGA2, metadata: { team_id: null, team_source: "none" } },
      ]
      t.agent_commissions.push({ id: id("d", 97), brokerage_id: BA, agent_id: AGA2, transaction_id: id("d", 85), gross_commission: 5000, agent_commission: 4000, net_to_agent: 4000, close_date: "2026-06-06" })
      t.team_earnings = []; t.team_performance = []
    }
    const p = await drive(null, () => TPL.runTeamPnl(G.__QM2.base(), { brokerageId: BA, now: NOW }), { prep: pnlWorld })
    const gross = (team: string) => T("team_earnings").find((r) => r.team_id === team)?.gross_commission
    check("QZ12 NEGATIVE team 1 keeps the commission its agent closed while on team 1 (10,000), although the agent has moved and team 1's roster row is ended",
      gross(TA1) === 10000, { team1: gross(TA1), r: p.r })
    check("QZ12 POSITIVE team 2 is credited the commission closed after the move (6,000) plus its roster member's unstamped one (3,000) — the roster still decides an unstamped commission",
      gross(TA2) === 9000, { team2: gross(TA2) })
    check("MN2-P2-1 NEGATIVE (RED AT BASE) a commission its roster member closed while on NO team (stamped team_id null, 5,000) is credited to NO team — team 2's 9,000 is unchanged, and no team's P&L carries it",
      gross(TA2) === 9000 && gross(TA1) === 10000 && !T("team_earnings").some((r) => r.gross_commission === 5000 || r.gross_commission === 14000), { team1: gross(TA1), team2: gross(TA2) })
    const refused = await drive(null, () => TPL.runTeamPnl(G.__QM2.base(), { brokerageId: BA, now: NOW }), { prep: pnlWorld, refuse: (t, k) => t === "commission_splits" && k === "select" })
    check("QZ12 NEGATIVE (fail closed) with the team stamps unreadable the P&L writes NOTHING (never a zero over a refusal)",
      T("team_earnings").length === 0 && wrote(refused, "team_earnings") === 0, { rows: T("team_earnings").length })
  }

  section("QZ11 / QZ12 · the survivors (stripped source supplements the driven checks) and the owner packets")
  {
    // The door FUNCTION, not the file: lib/kernel/users.ts also provisions (a new seat's first team, the team tier's owner anchor),
    // which is not a move. A body runs from its `export async function NAME(` to the next top-level export.
    const body = (s: string, name: string) => { const i = s.indexOf(`export async function ${name}(`); if (i < 0) return ""; const j = s.indexOf("\nexport ", i + 10); return s.slice(i, j < 0 ? undefined : j) }
    const doors: Array<[string, string]> = [["lib/kernel/users.ts", "assignUserToTeam"], ["app/actions/admin/agent-profile.ts", "updateAgentProfileAction"], ["app/actions/admin/update-user.ts", "updateUser"]]
    const rawTeamWrite = /\.update\(\s*\{[^}]*\bteam_id\s*:|\bpatch\.team_id\s*=/
    for (const [f, fn] of doors) {
      const s = body(stripComments(src(f)), fn)
      check(`QZ11 NEGATIVE ${f} ${fn} reaches the one mover (moveSeatToTeam) and writes no team column on its own`, s.length > 0 && /\bmoveSeatToTeam\(/.test(s) && !rawTeamWrite.test(s), { found: s.length > 0, mover: /\bmoveSeatToTeam\(/.test(s), raw: (s.match(rawTeamWrite) ?? [])[0] })
    }
    check("QZ11 POSITIVE CONTROL the raw-write finder sees a planted `.update({ team_id: x })` and a planted `patch.team_id = x`",
      rawTeamWrite.test(`svc.from("users").update({ team_id: x }).eq("id", u)`) && rawTeamWrite.test(`if (x) patch.team_id = x`))
    const sponsor = stripComments(src("lib/kernel/sponsor-conversion.ts"))
    check("QZ11 NEGATIVE (brokerage-to-brokerage, source supplement) a sponsored seat's conversion ENDS its former tenant's roster rows (pinned to that tenant, counted), and says so when refused",
      /from\("team_members"\)\.update\(\{ is_active: false, effective_to:[^}]*\}\)\s*\.eq\("brokerage_id", offer\.brokerage_id\)\.eq\("agent_id", oldAgent\.id\)\.eq\("is_active", true\)\.select\("id"\)/.test(sponsor)
        && /team membership at your former brokerage could not be closed/.test(sponsor))
    const mig = (n: string) => { const dir = join(ROOT, "supabase/migrations"); const f = existsSync(dir) ? readdirSync(dir).find((x) => x.startsWith(`${n}-`)) : undefined; return { f, sql: f ? readFileSync(join(dir, f), "utf8") : "" } }
    const code = (sql: string) => sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
    const m1510 = mig("m1510"), m1511 = mig("m1511")
    const docText = src("docs/operations/WAVE159-OWNER-SQL-PACKETS.md")
    const sectionOf = (n: string) => { const i = docText.indexOf(`## Packet — ${n}:`); if (i < 0) return ""; const j = docText.indexOf("\n## ", i + 5); return docText.slice(i, j < 0 ? undefined : j) }
    const shaped = (m: { sql: string }, n: string) => {
      const lines = m.sql.split("\n"), s = sectionOf(n)
      // The head is read through stagedSqlAdmitted (NOT APPLIED, or the owner's stamp once applied) — never pinned to one waypoint (CLAUDE.md §2).
      return stagedSqlAdmitted(m.sql) && lines[1] === "-- round QZ, lane QM2" && /^BEGIN;$/m.test(code(m.sql)) && /^COMMIT;$/m.test(code(m.sql)) && /-- ROLLBACK/.test(m.sql)
        && ["Who runs it", "BEFORE readback", "The change", "AFTER readback", "Rollback", "**Code waiting on this packet:** none"].every((x) => s.includes(x)) && /\bPositive\b/.test(s) && /\bNegative\b/.test(s)
    }
    check("QZ11 m1510 (OWNER SQL, NOT APPLIED) is shaped as a packet: the exact header, the lane line, one transaction, a rollback, and its owner section with every required part",
      shaped(m1510, "m1510"), m1510.f ?? "missing")
    check("QZ11 m1510 ends (never deletes) stale ACTIVE roster rows — a departed agent's among them — copies each into a service-only evidence table first (row security on, no session privilege), and is idempotent",
      /CREATE TABLE IF NOT EXISTS public\.team_members_ended_by_m1510/.test(code(m1510.sql)) && /ENABLE ROW LEVEL SECURITY/.test(code(m1510.sql)) && /REVOKE ALL ON public\.team_members_ended_by_m1510 FROM anon, authenticated/.test(code(m1510.sql))
        && /SET is_active = false/.test(code(m1510.sql)) && !/DELETE FROM public\.team_members/i.test(code(m1510.sql)) && /ON CONFLICT \(team_member_id\) DO NOTHING/.test(code(m1510.sql))
        && /WHEN a\.is_active = false THEN 's5_agent_switched_off'/.test(code(m1510.sql)))
    const statusList = ((code(m1511.sql).match(/OLD\.status IN \(([^)]*)\)/) ?? [])[1] ?? "").split(",").map((x) => x.trim().replace(/'/g, "")).filter(Boolean)
    check("QZ12 m1511 (OWNER SQL; stamped once applied) is shaped as a packet and refuses re-homing exactly the boards' closed statuses (derived, not restated)",
      shaped(m1511, "m1511") && JSON.stringify(statusList) === JSON.stringify(TXS.PIPELINE_COLUMN_STATUSES?.closed ?? null) && /BEFORE UPDATE OF brokerage_id ON public\.transactions/.test(code(m1511.sql)) && /SET search_path = public, pg_temp/.test(code(m1511.sql)),
      { f: m1511.f ?? "missing", statusList })
  }

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(failed === 0 ? "WAVE159_QM2_PASS" : "WAVE159_QM2_FAIL")
  console.log(`\nBLIND SPOTS: SIMULATED throughout (in-memory client; no row security, CHECK or FK; no live database, provider, model or send).`)
  console.log(`  · Concurrency is two promises over one in-memory client: the compare-and-set on users.team_id is the commit point here and in`)
  console.log(`    PostgREST (one UPDATE … WHERE team_id = from), but two real connections are not exercised.`)
  console.log(`  · The commission waterfall (lib/commission/waterfall/08-team-split.ts) is not judged here: since wave 159 Dec 23 (lane MN) it`)
  console.log(`    pays the deal's TEAM OF RECORD (this stamp first) and holds an unresolvable one — test:wave159-mn proves it.`)
  console.log(`  · Roster rows left ACTIVE before this lane still steer approverFor (it reads team_members) until owner packet m1510 runs and`)
  console.log(`    lane QA's decision-actor selection lands; the new lead is not yet added to an agent asset's permitted approvers (CROSS-LANE QA).`)
  console.log(`  · The delegated post here is returned because its piece is gone; a live grant ended by the move is judged by the same`)
  console.log(`    execution-time verdict (lib/marketing/agent-delegated-work.ts), whose grant reader is lane QA's to move onto precedence.`)
  console.log(`  · The sponsored conversion's roster end is proven by stripped source, not driven; the adoption rail leaves the adopted`)
  console.log(`    workspace's team_members rows with that workspace's teams (teams move as a unit; no roster row is judged stale there).`)
  console.log(`  · A retained closed deal keeps its contact_id / listing_id although that contact and listing move; an owner-authorized`)
  console.log(`    follows_parent child that names a closed deal moves under the owner's authorization; relationship_edges are not retained.`)
  console.log(`  · A same-day move back to an earlier team replays the queue recheck's idempotency key (the second recheck reports, not acts).`)
  console.log(`  · The offer link is SIGNED, not encrypted: whoever holds it can read the user id and offer id it names (never a tenant record).`)
  console.log(`    Single use is per STATE (no token store): a link is spent once the offer leaves the state it names. The account's new`)
  console.log(`    workspace is a counted stand-in for createTenantCore here (no Stripe); the landing page is walked as a tree, not rendered.`)
  console.log(`  · Starting the own plan lifts the seat-off for trigger sponsorship_removed only, and only from the seat-off value: a staff`)
  console.log(`    suspension of the same person shares that value (users.status 'suspended') and is lifted with it in the NEW account.`)
  console.log(`  · An agent who LEAVES: the seat-off and the agents write are two statements with a compensating write between them, not one`)
  console.log(`    transaction; a refused compensation is reported in words for an admin, not retried. Turning the seat back on is the`)
  console.log(`    seat-gated reactivation already in place, and it does NOT re-place the office / team memberships the departure revoked.`)
  console.log(`  · The seat count is driven through resolveSeatUsage as this tree has it; lane QC1's active-member count lands in its own lane.`)
  console.log(`  · The provisioning repair in lib/kernel/users.ts still writes agents.team_id without ending an old team (not a move door).`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_QM2_FAIL"); process.exit(1) })
