#!/usr/bin/env tsx
/**
 * scripts/wave159-fa-guard.ts — test:wave159-fa · WAVE 159 · ROUND QZ · FIX LANE FA — THE COMMAND CENTER, BY ROLE.
 *
 * The reviewer (round QZ, score A) scored the Command Center for the owner, an office broker and a team lead. Every CORRECTNESS
 * finding gets a NEGATIVE here (red on the base tree) and a POSITIVE CONTROL proving the finder still recognizes the defect:
 *   FA1  "Who may decide → The people, and why" listed other offices' and teams' people to an office broker and a team lead —
 *        lib/kernel/approval-authority.ts inspectDecisionAuthority now lists the viewer's LENS (resolveAgentWorkListScope from
 *        the session) plus whom their decisions escalate to; a lens that cannot be resolved lists nobody (fail closed).
 *   FA2  The announcement composer offered an office broker no office and a team lead nothing — app/actions/communications.ts
 *        listAnnouncementTeamsAction / notifyBrokerageAgentsAction: an office broker their office(s) (default: their office), a
 *        team lead their own team (teams.team_lead_id), the owner the whole brokerage + every office + every team. The send
 *        stays the authority: an office or team outside the seat's reach is refused and nothing is written.
 *   FA3  Activity counts disagreed (hero "0 activities", standup "4 manager actions in 24h", feed "No manager actions recorded
 *        yet") — every surface prints the ONE ledger count (handledAutomaticallyFor) for the same window.
 *   FA4  The status tiles (0 running / 0 idle / 0 errored) disagreed with "Managers on duty" — both count ONE roster
 *        (command-center-client.tsx managersOnDuty, judged through the rendered board).
 *   FA5  The grant offer promised "up to 50 a day, for 90 days" while the form started at 20 and 30 — the form starts at the
 *        offer's own numbers (ROUTINE_AI_ISA_GRANT through loadAuthorityControls).
 *   FA6  "… review this office's work" in the whole-brokerage view — the compliance officer's reason names the scope the
 *        decision covers.
 *   FA7  The office broker's board: "could not be read" beside "deliberately not shown", four "Unknown" tiles, and "Open the
 *        approval queue" with nothing to decide — one sentence, the seat's own pages, no empty door.
 * And the substance / identity items that carry a checkable rule: the hero sentence, the setup checklist's plain language and
 * its one-string count line, the twin's blind spots, the one ask printed once, plurals, the scope by name, the tenant's name,
 * and "Ask <name>" when the viewer may not decide.
 *
 * Driven through the REAL functions and components over the in-memory database (scripts/in-memory-supabase.ts) and
 * react-dom/server. Seams (registerHooks, before any product module loads): server-only, next/*, the supabase clients (the
 * in-memory client; auth.getUser answers the seat of each call), the model router, every dispatcher, the kernel event emitter and
 * lifecycle transition (counted, never reached for real), every server-action module except app/actions/communications.ts
 * (inert stubs). SIMULATED: no live database, no row security, no CHECK / FK, no provider, no send.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fa-guard.ts
 * Red at base:  W159FA_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fa-guard.ts
 * Result:       WAVE159_FA_PASS | WAVE159_FA_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159FA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
const VERBOSE = process.env.W159FA_VERBOSE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${VERBOSE && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name.slice(0, 100)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FA = { mem: null as MemClient | null, seat: null as string | null, refuse: null as null | ((table: string, method: string, args: unknown[]) => boolean), React: null as any,
  calls: { model: 0, sends: 0, emit: 0, lifecycle: 0, compliance: 0 } }
const F = G.__FA
const REFUSAL = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
/** The in-memory client as the SEAT of this call sees it: auth.getUser answers the seat; `refuse` (a per-call rule) turns one
 *  read into a refusal — the shape supabase-js resolves with, never a throw. */
F.client = () => {
  const m = F.mem as MemClient
  const c: any = Object.create(m)
  c.auth = { getUser: async () => ({ data: { user: F.seat ? { id: F.seat, email: `${String(F.seat).slice(0, 4)}@staff.example.test`, user_metadata: {}, app_metadata: {} } : null }, error: F.seat ? null : { message: "no session" } }) }
  c.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modeled (refused, not faked)`, code: "42883" } })
  const rule = F.refuse as null | ((t: string, k: string, a: unknown[]) => boolean)
  if (!rule) return c
  const realFrom = m.from.bind(m)
  c.from = (table: string) => {
    const b: any = realFrom(table)
    let refused = false
    const p: any = new Proxy(b, { get: (bt, bk) => {
      if (bk === "then") return refused ? (res: (v: unknown) => unknown) => res(REFUSAL) : bt.then.bind(bt)
      if (bk === "maybeSingle" || bk === "single") return refused ? async () => REFUSAL : bt[bk].bind(bt)
      const v = bt[bk]
      if (typeof v !== "function") return v
      return (...args: unknown[]) => { if (rule(table, String(bk), args)) refused = true; const r = v.apply(bt, args); return r === bt ? p : r }
    } })
    return p
  }
  return c
}
G.fetch = async () => { throw new Error("network blocked by the guard") }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__FA"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.client() }; export async function createServerClient(){ return ${S}.client() }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.client() }`,
  "lib/teams/team-scope.ts": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.calls.model++; return { text: "stub", usage: {} } }; export async function generateObjectRouted(){ ${S}.calls.model++; return { object: {}, usage: {} } }; export async function streamTextRouted(){ ${S}.calls.model++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.calls.model++; return { data: null } }; export async function generateAIText(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.calls.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${S}.calls.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${S}.calls.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.calls.compliance++; return { recorded: true } }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${S}.calls.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${S}.calls.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${S}.calls.lifecycle++; return { success: true } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect (fixture) ' + u) }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
/** The one server-action module driven for real; every other one is an inert stub (a client board imports several). */
const REAL_ACTIONS = new Set([realUrl("app/actions/communications.ts")])
function actionStub(file: URL): string {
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
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && !REAL_ACTIONS.has(path) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

// ── the world: tenant A (two offices, two teams, three compliance officers), tenant B ───────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = {
  OWN: id("a", 1), BRK1: id("a", 2), BADM2: id("a", 3), LEAD1: id("a", 4), LEAD2: id("a", 5), AG1: id("a", 6), AG2: id("a", 7), AG3: id("a", 8),
  CO1: id("a", 9), CO2: id("a", 10), COT: id("a", 11), OWNB: id("b", 1), AGB: id("b", 2),
}
const A = { L1: id("c", 1), L2: id("c", 2), AG1: id("c", 3), AG2: id("c", 4), AG3: id("c", 5), BRK1: id("c", 6), AGB: id("c", 7) }
const NAME: Record<string, [string, string]> = {
  [U.OWN]: ["Olive", "Owner"], [U.BRK1]: ["Marcus", "Ellery"], [U.BADM2]: ["Sam", "Okafor"], [U.LEAD1]: ["Lena", "Shore"], [U.LEAD2]: ["Darius", "Kemp"],
  [U.AG1]: ["Ava", "Reed"], [U.AG2]: ["Mina", "Sorensen"], [U.AG3]: ["Wes", "Halloran"], [U.CO1]: ["Cora", "Lin"], [U.CO2]: ["Cleo", "Park"], [U.COT]: ["Grace", "Halvorsen"],
  [U.OWNB]: ["Bo", "Other"], [U.AGB]: ["Bea", "Other"],
}
const nameOf = (uid: string) => NAME[uid].join(" ")
/** People whose office is Cedar Hills (office 2) / team 2 — never in office 1's or team 1's lens. */
const OFFICE2 = [U.BADM2, U.LEAD2, U.AG2, U.CO2].map(nameOf)

function fresh(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, team_role: null, first_name: NAME[uid][0], last_name: NAME[uid][1], email: `${uid.slice(0, 4)}@staff.example.test`, status: "active", deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true, coverage_until: null, covering_agent_id: null })
  const mem = (n: number, b: string, user_id: string, scope_kind: string, location_id: string | null, team_id: string | null, role: string | null = null): Row =>
    ({ id: id("9", n), brokerage_id: b, user_id, scope_kind, location_id, team_id, role, access_level: scope_kind === "tenant" && !role ? "leadership" : "member", revoked_at: null, permissions: {} })
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alder Realty", ai_isa_system_user_id: null, billing_metadata: {} }, { id: BB, plan_tier: "multi_location", name: "Birch Homes", ai_isa_system_user_id: null, billing_metadata: {} }],
    brokerage_settings: [],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", name: "Harbor Office", managing_broker_user_id: null },
      { id: LA2, brokerage_id: BA, status: "active", name: "Cedar Hills office", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", name: "Birch office", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEAD1, deleted_at: null, name: "Coastline Collective" },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEAD2, deleted_at: null, name: "Ridge Team" },
    ],
    users: [
      usr(U.OWN, BA, "broker_owner"), usr(U.BRK1, BA, "broker", LA1), usr(U.BADM2, BA, "broker_admin", LA2),
      usr(U.LEAD1, BA, "team_lead", LA1, TA1), usr(U.LEAD2, BA, "team_lead", LA2, TA2),
      usr(U.AG1, BA, "agent", LA1, TA1), usr(U.AG2, BA, "agent", LA2, TA2), usr(U.AG3, BA, "agent", LA1),
      usr(U.CO1, BA, "compliance_officer"), usr(U.CO2, BA, "compliance_officer"), usr(U.COT, BA, "compliance_officer"),
      usr(U.OWNB, BB, "broker_owner"), usr(U.AGB, BB, "agent", LB1),
    ],
    organization_members: [
      mem(1, BA, U.OWN, "tenant", null, null), mem(2, BA, U.BRK1, "location", LA1, null), mem(3, BA, U.BADM2, "location", LA2, null),
      mem(4, BA, U.LEAD1, "team", LA1, TA1), mem(5, BA, U.LEAD2, "team", LA2, TA2), mem(6, BA, U.AG1, "team", LA1, TA1, "agent"), mem(7, BA, U.AG2, "team", LA2, TA2, "agent"),
      mem(8, BA, U.AG3, "location", LA1, null, "agent"), mem(9, BA, U.CO1, "location", LA1, null, "compliance_officer"), mem(10, BA, U.CO2, "location", LA2, null, "compliance_officer"),
      mem(11, BA, U.COT, "tenant", null, null, "compliance_officer"), mem(12, BB, U.OWNB, "tenant", null, null),
    ],
    agents: [
      ag(A.L1, U.LEAD1, BA, TA1, LA1), ag(A.L2, U.LEAD2, BA, TA2, LA2), ag(A.AG1, U.AG1, BA, TA1, LA1), ag(A.AG2, U.AG2, BA, TA2, LA2), ag(A.AG3, U.AG3, BA, null, LA1),
      ag(A.BRK1, U.BRK1, BA, null, LA1), ag(A.AGB, U.AGB, BB, null, LB1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [], transactions: [], leads: [], contacts: [], agent_client_messages: [],
    agent_action_ledger: [], action_ledger: [], notifications: [], lifecycle_events: [], managed_agents: [], transparency_updates: [], impersonation_sessions: [], agent_vacation_coverage: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }) as any
  F.mem = m; F.refuse = null
  for (const k of Object.keys(F.calls)) F.calls[k] = 0
  return m as MemClient
}
async function as<R>(seat: string | null, f: () => Promise<R>, refuse: null | ((t: string, k: string, a: unknown[]) => boolean) = null): Promise<{ r: any; threw: string | null }> {
  F.seat = seat; F.refuse = refuse
  const e = console.error, w = console.warn, l = console.log, i = console.info
  if (!VERBOSE) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x).slice(0, 300) } }
  finally { console.error = e; console.warn = w; console.log = l; console.info = i; F.refuse = null }
}
const errOf = (x: { r: any; threw: string | null }) => String(x.threw ?? x.r?.error ?? x.r?.reason ?? x.r?.__missing ?? "")
const ids = (rows: unknown): string[] => (Array.isArray(rows) ? (rows as Array<{ id?: string }>).map((r) => String(r?.id ?? "")) : [])
const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join()
/** Visible text: tags (and so their attributes — a tooltip is not visible text) removed, entities decoded. */
const plainText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()
const SNAKE = /\b[a-z]+(?:_[a-z]+)+\b/g

async function main() {
  console.log(`\nwave159-fa-guard — the Command Center by role (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  F.React = React; G.React = React
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `<render-threw>${String((x as Error)?.message ?? x).slice(0, 200)}</render-threw>` } finally { console.error = e } }
  const h = React.createElement

  const AUTH = await load("lib/kernel/approval-authority.ts")
  const COMM = await load("app/actions/communications.ts")
  const EXC = await load("lib/kernel/exceptions-first.ts")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
  const CS = await load("lib/onboarding/critical-setup.ts")
  const METER = await load("app/components/onboarding/critical-setup-meter.tsx")
  const WORDS = await load("app/components/layout/plain-label.ts") // namedScopeLabel + basisOnce MOVED here from ./words.ts (wave 159 QZ lane FK, import budget)
  check("the authority kernel, the announcement door, the panel, the board, the setup registry and its meter load",
    !AUTH.__err && !COMM.__err && !EXC.__err && !EF.__err && !CC.__err && !CS.__err && !METER.__err,
    { AUTH: AUTH.__err, COMM: COMM.__err, EXC: EXC.__err, EF: EF.__err, CC: CC.__err, CS: CS.__err, METER: METER.__err })
  const inspect = fn(AUTH, "inspectDecisionAuthority")
  const insp = async (seat: string, input: Record<string, unknown>, refuse: null | ((t: string, k: string, a: unknown[]) => boolean) = null) => {
    fresh()
    return inspect ? (await as(seat, () => inspect(F.client(), { userId: seat, brokerageId: BA }, { domain: "routine_message", ...input }), refuse)).r as any : null
  }
  const names = (r: any): string[] => ((r?.people ?? []) as Array<{ name: string }>).map((p) => p.name)

  // ═══ FA1 — the inspector's people are the viewer's lens ═════════════════════════════════════════════════════════════════
  section("FA1 · \"Who may decide → The people, and why\" lists the viewer's own office or team and whom it escalates to — never another office's people")
  {
    const outsiders = (list: string[], who: string[]) => list.filter((n) => who.includes(n))
    const owner = await insp(U.OWN, {})
    const brk = await insp(U.BRK1, {})
    const lead = await insp(U.LEAD1, {})
    check("FA1 POSITIVE CONTROL the owner's roster holds the other office's people — the finder sees the shape it judges (Sam Okafor, Darius Kemp, Mina Sorensen, Cleo Park)",
      owner?.ok === true && outsiders(names(owner), OFFICE2).length >= 2, { owner: names(owner), ok: owner?.ok, reason: owner?.reason })
    check("FA1 NEGATIVE the Harbor office broker is shown NO Cedar Hills person — their office's people and the people its decisions go up to (the owner) only",
      brk?.ok === true && outsiders(names(brk), OFFICE2).length === 0 && names(brk).includes(nameOf(U.OWN)) && brk.lens?.kind === "scoped",
      { people: names(brk), lens: brk?.lens, reason: brk?.reason })
    check("FA1 NEGATIVE the Coastline Collective team lead is shown no Cedar Hills person and not the Harbor agent who is on no team (Wes Halloran) — their team and whom it escalates to",
      lead?.ok === true && outsiders(names(lead), [...OFFICE2, nameOf(U.AG3)]).length === 0 && names(lead).includes(nameOf(U.OWN)) && lead.lens?.kind === "scoped",
      { people: names(lead), lens: lead?.lens, reason: lead?.reason })
    // FAIL CLOSED: the lens's roster read refused → nobody is listed, and the inspection says so (never the whole roster).
    const blind = await insp(U.BRK1, {}, (t, k) => t === "users" && k === "or")
    check("FA1 NEGATIVE (fail closed) when the office broker's lens cannot be read, nobody is listed and the reason is said — never the whole roster",
      blind?.ok === true && names(blind).length === 0 && blind.lens?.kind === "withheld" && /not listed/.test(String(blind.lens?.words)),
      { people: names(blind), lens: blind?.lens, ok: blind?.ok, reason: blind?.reason })
    // Rendered: the scoped note is said beside the list, and the list renders without another office's name.
    const Panel = fn(EF, "AuthorityInspectorPanel")
    const html = Panel && brk?.ok ? render(h(Panel, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general: brk, protectedAct: null, refusal: null } })) : ""
    const text = plainText(html)
    check("FA1 POSITIVE the rendered inspector says whose people it shows (\"People in other offices and teams are not listed\") and names no Cedar Hills person",
      /People in other offices and teams are not listed/.test(text) && OFFICE2.every((n) => !text.includes(n)), text.slice(0, 300))
    // "You may not decide this" names who does: Ask <name>.
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K4): a seat that decides only its own part now reads two
    // labelled cases, "You" (its part) and "Rest of the brokerage" ("It would go to Olive Owner (owner) — ask them about anything
    // outside clients in your office."). The rule is unchanged — told why in words, and whom to ask, by name — and it is read in
    // either wording: the old "Ask Olive Owner …" sentence, or the second row naming Olive Owner and telling the broker to ask them.
    const askedByName = /Ask Olive Owner/.test(text) || (/Rest of the brokerage/.test(text) && /It would go to Olive Owner[^.]*— ask them about anything outside /.test(text))
    check("FA1b POSITIVE the office broker who may not decide a brokerage-wide question is told why in words and whom to ask (\"Ask Olive Owner …\")",
      brk?.ok === true && brk.you?.may === false && /whole brokerage/.test(String(brk.you?.why)) && /Olive Owner/.test(String(brk.askWho)) && askedByName,
      { you: brk?.you, askWho: brk?.askWho, text: text.slice(text.indexOf("You may"), text.indexOf("You may") + 400) })
  }

  // ═══ FA6 — the compliance officer's reason names the scope ══════════════════════════════════════════════════════════════
  section("FA6 · the whole-brokerage view never says a compliance officer \"reviews this office's work\"")
  {
    const why = (r: any, who: string) => String(((r?.people ?? []) as Array<{ name: string; why: string }>).find((p) => p.name === who)?.why ?? "")
    const general = await insp(U.OWN, {})
    const office = await insp(U.OWN, { officeId: LA1 })
    check("FA6 POSITIVE CONTROL for one office the tenant-wide compliance officer is said to review \"this office's work\" — the finder sees the words it judges",
      /this office's work/.test(why(office, nameOf(U.COT))), why(office, nameOf(U.COT)))
    check("FA6 NEGATIVE in the whole-brokerage view (no office named) Grace Halvorsen reviews \"the whole brokerage's work\" — never \"this office's work\"",
      general?.ok === true && !/this office's work/.test(why(general, nameOf(U.COT))) && /whole brokerage's work/.test(why(general, nameOf(U.COT))), why(general, nameOf(U.COT)))
  }

  // ═══ FA2 — announcements: the audiences the seat may reach, its own scope by default ═════════════════════════════════════
  section("FA2 · the announcement audience: an office broker's office, a team lead's own team, the owner's brokerage — offered and enforced")
  {
    const list = fn(COMM, "listAnnouncementTeamsAction"), send = fn(COMM, "notifyBrokerageAgentsAction")
    const listAs = async (seat: string) => { fresh(); return (await as(seat, () => list!())).r as any }
    const sendAs = async (seat: string, input: Record<string, unknown>) => {
      fresh()
      const before = (F.mem as MemClient).tables.notifications.length
      const x = await as(seat, () => send!({ subject: "Friday meeting", body: "Moved to 9am.", priority: "medium", ...input }))
      const rows = (F.mem as MemClient).tables.notifications.slice(before) as Row[]
      return { x, to: rows.map((r) => String(r.user_id)) }
    }
    const brk = list ? await listAs(U.BRK1) : null
    check("FA2 NEGATIVE the Harbor office broker is offered their OFFICE (by name) and its team, defaulting to the office — never the whole brokerage, never Cedar Hills",
      !!brk && brk.ok === true && brk.brokerage === false && same(ids(brk.offices), [LA1]) && (brk.offices ?? [])[0]?.name === "Harbor Office" && same(ids(brk.teams), [TA1]) && brk.defaultAudience === `office:${LA1}`,
      brk ?? absent("listAnnouncementTeamsAction"))
    const lead = list ? await listAs(U.LEAD1) : null
    check("FA2 NEGATIVE the Coastline Collective team lead (not the tenancy principal on this tier) is offered their own team and defaults to it — never \"no one you can announce to\"",
      !!lead && lead.ok === true && lead.brokerage === false && same(ids(lead.teams), [TA1]) && ids(lead.offices).length === 0 && lead.defaultAudience === `team:${TA1}`, lead)
    const own = list ? await listAs(U.OWN) : null
    check("FA2 POSITIVE the owner is offered the whole brokerage, every office and every team, defaulting to the whole brokerage",
      !!own && own.ok === true && own.brokerage === true && same(ids(own.offices), [LA1, LA2]) && same(ids(own.teams), [TA1, TA2]) && own.defaultAudience === "brokerage", own)
    const agent = list ? await listAs(U.AG1) : null
    check("FA2 NEGATIVE an agent who leads no team is offered nothing", !!agent && agent.ok === true && ids(agent.teams).length === 0 && ids(agent.offices).length === 0 && agent.brokerage === false, agent)
    // The send stays the authority.
    const office1 = { ids: [U.BRK1, U.LEAD1, U.AG1, U.AG3] }
    const outsideHarbor = [U.BADM2, U.LEAD2, U.AG2, U.OWN, U.OWNB, U.AGB]
    if (send) {
      const okOffice = await sendAs(U.BRK1, { scope: "office", officeId: LA1 })
      check("FA2 POSITIVE the office broker's office announcement reaches Harbor's people (its agents, its team lead) and nobody in Cedar Hills or another tenant",
        okOffice.x.r?.ok === true && okOffice.x.r.scope === "office" && office1.ids.filter((u) => u !== U.BRK1).every((u) => okOffice.to.includes(u)) && okOffice.to.every((u) => !outsideHarbor.includes(u)),
        { r: okOffice.x.r ?? errOf(okOffice.x), to: okOffice.to.map((u) => NAME[u]?.[0] ?? u) })
      const otherOffice = await sendAs(U.BRK1, { scope: "office", officeId: LA2 })
      check("FA2 NEGATIVE the office broker's announcement to Cedar Hills is refused in words and nothing is written",
        otherOffice.x.r?.ok === false && /outside the offices you oversee/.test(errOf(otherOffice.x)) && otherOffice.to.length === 0, { e: errOf(otherOffice.x), to: otherOffice.to.length })
      const okTeam = await sendAs(U.LEAD1, { scope: "team", teamId: TA1 })
      check("FA2 POSITIVE the team lead's announcement to their own team is delivered to the team (Ava Reed) and nobody outside it",
        okTeam.x.r?.ok === true && okTeam.x.r.scope === "team" && okTeam.to.includes(U.AG1) && okTeam.to.every((u) => ![U.AG2, U.AG3, U.BADM2, U.LEAD2].includes(u)),
        { r: okTeam.x.r ?? errOf(okTeam.x), to: okTeam.to.map((u) => NAME[u]?.[0] ?? u) })
      const otherTeam = await sendAs(U.LEAD1, { scope: "team", teamId: TA2 })
      const wide = await sendAs(U.LEAD1, { scope: "brokerage" })
      check("FA2 NEGATIVE the team lead's announcement to another team, or to the whole brokerage, is refused and nothing is written",
        otherTeam.x.r?.ok === false && otherTeam.to.length === 0 && wide.x.r?.ok === false && /whole-brokerage/i.test(errOf(wide.x)) && wide.to.length === 0,
        { team: errOf(otherTeam.x), wide: errOf(wide.x) })
      const agentSend = await sendAs(U.AG1, { scope: "team", teamId: TA1 })
      check("FA2 NEGATIVE an agent who leads no team is refused and nothing is written", agentSend.x.r?.ok === false && agentSend.to.length === 0, errOf(agentSend.x))
    } else check("FA2 the send door loads", false, absent("notifyBrokerageAgentsAction"))
    // The composer's list is the server's answer (comment- and string-blind source scan for the code tokens; QQ's rule kept).
    const composer = stripComments(existsSync(join(ROOT, "app/dashboard/admin/command-center/team-announcement-composer.tsx")) ? readFileSync(join(ROOT, "app/dashboard/admin/command-center/team-announcement-composer.tsx"), "utf8") : "")
    const followsServer = (src: string) => /r\.defaultAudience/.test(src) && /r\.offices/.test(src) && /listAnnouncementTeamsAction\(\)/.test(src)
    check("FA2 POSITIVE the composer selects the server's default audience and lists the server's offices", followsServer(composer))
    check("FA2 positive control: the scan fails a composer that ignores the server's default", !followsServer(composer.replace(/r\.defaultAudience/g, "null")))
  }

  // ═══ FA3 / FA4 — one count per window, one roster for the tiles ═════════════════════════════════════════════════════════
  section("FA3 · the hero, the standup and the feed print ONE count of what ran, for the same window · FA4 · the tiles count the roster they sit beside")
  const counted = (total: number, buckets: Array<{ key: string; label: string; count: number }> = []) =>
    ({ status: "counted", total, windowStart: "2026-12-15T00:00:00.000Z", windowEnd: "2026-12-16T00:00:00.000Z", windowSource: "default_24h", denominator: "agent_action_ledger rows", buckets: buckets.map((b) => ({ ...b, byStatus: {} })), unbucketed: 0, blindSpots: [] })
  const compose = fn(EXC, "composeExceptionsFirst"), ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const allPublished = Object.fromEntries(ORDER.map((k) => [k, { status: "published", items: [] }]))
  const view7 = compose ? compose({ scope: "brokerage", activity: counted(7, [{ key: "campaign_orchestrator", label: "Campaign Orchestrator", count: 7 }]), readings: allPublished }) : null
  const handled = fn(EF, "handledAutomaticallyFor") ? EF.handledAutomaticallyFor(view7) : null
  const plan = { headline: "One move needs you this week.", totalKnownImpactCents: 0, moves: [
    { rank: 1, kind: "approval_backlog", title: "Approve the spring listing campaign", managerLabel: "Campaign Orchestrator", manager: "campaign_orchestrator", why: "It has waited two days.", impactBand: "high", estimatedImpactCents: null, needsHuman: true, entityId: null },
    { rank: 2, kind: "stale_lead", title: "Call back three warm sellers", managerLabel: "Lead Manager", manager: "lead_manager", why: "They asked this week.", impactBand: "medium", estimatedImpactCents: null, needsHuman: false, entityId: null },
  ] } as any
  plan.oneAsk = plan.moves[0]
  const baseData = (over: Record<string, unknown> = {}) => ({
    summary: { activeSessions: 0, idleSessions: 0, erroredSessions: 0, pendingApprovals: 0, breachedApprovals: 0, totalSessions: 0 },
    managerBreakdown: [{ key: "campaign_orchestrator", label: "Campaign Orchestrator", count: 2, breached: 0 }],
    sessions: [], pendingActions: [], clientDecisions: [], dialBatches: [], managerTalk: [], managerActivity: [], weeklyPnl: [], cronOwners: [],
    standup: [{ manager: "campaign_orchestrator", label: "Campaign Orchestrator", activity_24h: 4, needs_human: 1, reaped_24h: 0, headline: "Two campaigns are drafted." }],
    weeklyExecPlan: plan, exceptionsFirst: view7, deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null,
    skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null,
    ...over,
  })
  const Client = fn(CC, "CommandCenterClient"), PanelEF = fn(EF, "ExceptionsFirstPanel")
  const boardHtml = (data: any, extra: Record<string, unknown> = {}) => (Client ? render(h(Client, { data, scope: "brokerage", scopeLabel: "Whole brokerage", handled, ...extra })) : "")
  const heroHtml = PanelEF && view7 ? render(h(PanelEF, { view: view7, shape: "brokerage", scopeLabel: "Whole brokerage", now: new Date("2026-12-16T00:00:00Z") })) : ""
  const board = boardHtml(baseData())
  // The finder: every "Handled automatically — <count>" summary on the page, and the feed's sentence.
  const handledLines = (html: string) => [...html.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/g)].map((m) => plainText(m[1])).filter((t) => t.startsWith("Handled automatically")).map((t) => t.replace(/^Handled automatically\s*[—-]\s*/, "").split(" · ")[0].trim())
  const feedText = (html: string) => plainText((html.match(/<section[^>]*aria-label="What the managers did"[^>]*>([\s\S]*?)<\/section>/) ?? ["", ""])[1])
  // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review, owner: "Handled automatically" twice, a glance tile AND the
  // accordion's title). The accordion is titled for what it holds ("What ran, and what was checked"); the glance tile is the one
  // "Handled automatically" — so the hero's count is read from that tile (its figure and its hint) as well as from any summary
  // that still starts with the phrase. The rule is unchanged: every count of the window on the page is the SAME count.
  const tileLines = (html: string) => [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => plainText(m[1])).filter((t) => /^Handled automatically \S/.test(t)).map((t) => t.replace(/^Handled automatically\s+/, "").replace(/^([\d,]+) Actions /, "$1 actions ").trim())
  check("FA3 POSITIVE CONTROL the tile finder reads a glance tile's figure and hint as one count (\"7 actions in the last 24 hours\")",
    JSON.stringify(tileLines('<ul aria-label="At a glance"><li><p>Handled automatically</p><p>7</p><p>Actions in the last 24 hours</p></li></ul>')) === JSON.stringify(["7 actions in the last 24 hours"]))
  const lines = [...handledLines(heroHtml), ...tileLines(heroHtml), ...handledLines(board)]
  check("FA3 POSITIVE CONTROL the finder reads a disagreeing pair as two counts (\"7 actions …\" vs \"4 manager actions in 24h …\")",
    new Set([...handledLines("<summary>Handled automatically — 7 actions in the last 24 hours</summary>"), ...handledLines("<summary>Handled automatically — 4 manager actions in 24h across 1 manager</summary>")]).size === 2)
  // PIN MOVED (wave 159 round QZ pass 7, lane UH): the standup's summary no longer restates "Handled automatically — …" (the
  // review counted the phrase three times on one screen); the board states the count ONCE, in the standup's own line. The rule is
  // unchanged — every count of the window on the page is the SAME count — so the hero's summary must read 7 and the board's line
  // must read 7, never the standup's own 4.
  check("FA3 NEGATIVE the hero's \"Handled automatically\" and the standup's line print the SAME count for the same window — \"7 actions in the last 24 hours\" / \"7 actions recorded in the last 24 hours\" — never the standup's own 4",
    lines.length >= 1 && new Set(lines).size === 1 && lines[0] === "7 actions in the last 24 hours" && /\b7 actions recorded in the last 24 hours\b/.test(plainText(board)) && !/4 manager actions/.test(plainText(board)), { lines })
  const feed = feedText(board)
  check("FA3 NEGATIVE the empty \"What the managers did\" feed says what the one count says — never \"No manager actions recorded yet\" beside 7 counted actions",
    /7 actions ran in the last 24 hours/.test(feed) && !/No manager actions recorded yet/.test(feed), feed)
  check("FA3 NEGATIVE the standup card prints that manager's share of the one count (\"7 recorded actions\"), not its own 24-hour tally (4)",
    /7 recorded actions/.test(plainText(board)) && !/\b4 in 24h\b|\b4 manager actions\b/.test(plainText(board)), plainText(board).slice(0, 400))
  // FA4 — the roster (command-center-client.tsx managersOnDuty, an in-file helper: judged through what the board renders).
  const sessions = [{ id: "s1", agentKind: "campaign_orchestrator", status: "running" }, { id: "s2", agentKind: "not_a_manager", status: "idle" }, { id: "s3", agentKind: "lead_manager", status: "terminated" }]
  const tilesBoard = boardHtml(baseData({ sessions, summary: { activeSessions: 1, idleSessions: 1, erroredSessions: 0, pendingApprovals: 2, breachedApprovals: 0, totalSessions: 3 } }))
  const tile = (label: string) => { const t = plainText(tilesBoard); const m = t.match(new RegExp(`(\\d+) ${label}`)); return m ? Number(m[1]) : null }
  const sectionCount = (tilesBoard.match(/data-on-duty=/g) ?? []).length
  // Each card's markup runs from its data-on-duty attribute to the next card's (a Badge nests its own element, so no lazy </div>).
  const dutyAt = [...tilesBoard.matchAll(/data-on-duty="([^"]+)"/g)]
  const dutyCards = dutyAt.map((m, i) => {
    const from = m.index! + m[0].length
    const until = i + 1 < dutyAt.length ? tilesBoard.lastIndexOf("<", dutyAt[i + 1].index!) : (() => { const e = tilesBoard.indexOf("</section>", from); return e < 0 ? from + 3000 : e })()
    return { key: m[1], text: plainText(tilesBoard.slice(from, until).replace(/^[^>]*>/, "").replace(/<[^>]*$/, "")).slice(0, 160) }
  })
  check("FA4 POSITIVE the one roster lists the manager with pending work AND a live session once (2 pending · 1 running), a live session of no registered manager under \"Other AI sessions\", and not an ended session",
    dutyCards.length === 2 && dutyCards.some((c) => c.key === "campaign_orchestrator" && /\b2 pending\b/.test(c.text) && /1 running/.test(c.text)) && dutyCards.some((c) => c.key === "other" && /Other AI sessions/.test(c.text) && /1 idle/.test(c.text)) && !dutyCards.some((c) => c.key === "lead_manager"),
    dutyCards)
  // PIN MOVED (wave 159 round QZ pass 7, lane UH): the five summary tiles were deleted (they restated the roster and the
  // approvals — tombstone in command-center-client.tsx). The rule — the roster is counted ONCE, from the sessions — now reads: the
  // section lists the 2, NO tile restates it, and the 1 running session is stated on the section's own card.
  check("FA4 NEGATIVE the \"Managers on duty\" section is the one roster (2 listed); no \"Managers on duty\" or \"Running now\" tile restates it, and the running session is on the section's card (1 running)",
    tile("Managers on duty") === null && sectionCount === 2 && tile("Running now") === null && dutyCards.some((c) => c.key === "campaign_orchestrator" && /1 running/.test(c.text)), { tile: tile("Managers on duty"), listed: sectionCount, running: tile("Running now") })
  check("FA4 positive control: the tile finder reads a number beside its label in a specimen", (() => { const t = plainText("<div>3</div><div>Managers on duty</div>"); return /(\d+) Managers on duty/.test(t) })())

  // ═══ FA5 — the grant form starts at the offer's numbers ═════════════════════════════════════════════════════════════════
  section("FA5 · the grant panel's form starts at the numbers its one-click offer promises")
  {
    const ctlFor = fn(AUTH, "loadAuthorityControls"), Controls = fn(CC, "AuthorityControls")
    fresh()
    const ctl = ctlFor ? (await as(U.OWN, () => ctlFor(F.client(), { userId: U.OWN, brokerageId: BA }))).r as any : null
    const props = ctl?.ok ? { me: ctl.me, backupChoices: ctl.backupChoices, maySignGrants: ctl.maySignGrants, grants: ctl.grants, purposeChoices: ctl.purposeChoices, routineGrant: ctl.maySignGrants ? ctl.routineGrant : null, routineCovered: ctl.routineCovered } : null
    const html = Controls && props ? render(h(Controls, props)) : ""
    const numbers = [...html.matchAll(/<input[^>]*type="number"[^>]*>/g)].map((m) => Number((m[0].match(/value="(\d+)"/) ?? [])[1]))
    const promise = plainText(html).match(/up to (\d+) a day, for (\d+) days/)
    check("FA5 POSITIVE CONTROL the owner may sign and is offered the routine grant in words (\"up to N a day, for M days\") beside a two-number form",
      !!props?.maySignGrants && !!promise && numbers.length === 2, { promise: promise?.[0], numbers, ok: ctl?.ok, reason: ctl?.reason })
    check("FA5 NEGATIVE the form's two numbers ARE the offer's (50 a day, 90 days) — not 20 and 30",
      !!promise && numbers[0] === Number(promise[1]) && numbers[1] === Number(promise[2]) && numbers[0] === props?.routineGrant?.maxPerDay && numbers[1] === props?.routineGrant?.days, { promise: promise?.slice(1), numbers })
  }

  // ═══ FA7 — the office broker's board ════════════════════════════════════════════════════════════════════════════════════
  section("FA7 · an office broker's board says ONCE that the exception checks cover the whole brokerage, links their own pages, and offers no empty queue")
  {
    const narrow = compose ? compose({ scope: "narrow", activity: { status: "refused", reason: "an office / agent scope carries no ledger narrowing yet", windowStart: "x", windowEnd: "y", windowSource: "default_24h", denominator: "agent_action_ledger rows" },
      readings: Object.fromEntries(ORDER.map((k) => [k, { status: "withheld", reason: "an office / agent scope sees its own queue below, not the brokerage's exceptions" }])) }) : null
    const ws = { tiles: [{ key: "deals", label: "Deals", href: "/dashboard/transactions", destination: "Deals", blurb: "", signal: null }, { key: "people", label: "Agents", href: "/dashboard/admin/agents", destination: "Agents", blurb: "", signal: null }], absent: [], platform: false }
    const office = (q: number) => (PanelEF && narrow ? plainText(render(h(PanelEF, { view: narrow, shape: "office_broker", scopeLabel: "Harbor Office", now: new Date("2026-12-16T00:00:00Z"), workspaces: ws, queueWaiting: q }))) : "")
    const empty = office(0), waiting = office(2)
    check("FA7 NEGATIVE with nothing to decide, no \"Open the approval queue\"; no \"could not be read\" beside \"not shown\"; no \"Unknown\" tiles — one plain sentence and the seat's own pages",
      // PIN MOVED, RULE KEPT (wave 159 round QZ, lane FR-A — the review asked for this plainer sentence): still one sentence
      // saying the checks are brokerage-wide and clear nothing for one office.
      /These checks look at the whole brokerage, so they cannot clear one office yet\./.test(empty) && !/Open the approval queue/.test(empty) && !/could not be read/.test(empty) && !/\bUnknown\b/.test(empty) && /Deals/.test(empty), empty.slice(0, 600))
    check("FA7 POSITIVE (control) with decisions waiting, the queue door is offered and says how many", /Open the approval queue \(2 decisions waiting\)/.test(waiting), waiting.slice(0, 300))
  }

  // ═══ SUBSTANCE / IDENTITY — rules with a check ══════════════════════════════════════════════════════════════════════════
  section("B · the hero sentence, the one ask, blind spots, plurals, the setup checklist, the scope and the tenant by name")
  {
    const v0 = compose ? compose({ scope: "brokerage", activity: counted(0), readings: allPublished }) : null
    check("B1 the hero reads \"Nothing ran in the last 24 hours. Nothing needs you.\" — never \"0 activities occurred … You need to care about 0\"",
      v0?.headline?.startsWith("Nothing ran in the last 24 hours. Nothing needs you.") === true && !/activities occurred|care about/.test(String(v0?.headline)), v0?.headline)
    const t = plainText(board)
    const titleCount = (t.match(/Approve the spring listing campaign/g) ?? []).length
    // PIN MOVED (wave 159 round QZ pass 9b, lane WF): the one ask's mark reads "Needs you first" (the other moves' "needs you",
    // first — the review counted "The one ask" as jargon). The rule is unchanged: the ask is printed ONCE, marked on its move.
    check("B2 the one ask is printed ONCE — marked on its ranked move — and the standup heading carries no emoji",
      titleCount === 1 && (t.match(/Needs you first/g) ?? []).length === 1 && !/The one ask/.test(t) && !/🎯/.test(board), { titleCount, asks: (t.match(/Needs you first/g) ?? []).length })
    const twin = boardHtml(baseData({ brokerageTwin: { at: "2026-12-15T08:00:00.000Z", blindSpots: ["agent_action_ledger development.competency.update", "loadAgentCompetency", "slice ads_manager withheld"], workforce: { thresholdsSource: "policy", agents: [], totals: {}, territories: [] } } }))
    const twinText = plainText(twin)
    check("B3 the twin's blind spots are a plain sentence; the identifiers ride only in the tooltip (positive control: they are in the markup)",
      /not recorded yet/.test(twinText) && !/agent_action_ledger|loadAgentCompetency|ads_manager/.test(twinText) && /loadAgentCompetency/.test(twin), twinText.slice(twinText.indexOf("Brokerage twin"), twinText.indexOf("Brokerage twin") + 300))
    const skill = plainText(boardHtml(baseData({ skillBoard: { scored: 1, needRefresh: 0, unproven: 1, sharp: 0, agents: [{ agentId: "a1", name: "Ava Reed", worst: "untested", areas: ["Product & process knowledge"] }], competency: { scored: 1, withGaps: 1, topGap: null, agents: [] } } })))
    check("B4 one agent is \"1 agent\", never \"1 agents\" (skill board count and competency line)", /\b1 agent\b/.test(skill) && !/\b1 agents\b/.test(skill), skill.slice(skill.indexOf("Skill freshness"), skill.indexOf("Skill freshness") + 300))
    // The setup checklist: plain words, a link that names where it goes, and one-string counts.
    const readiness = fn(CS, "composeSetupReadiness") && fn(CS, "emptyCriticalSetupFacts") ? CS.composeSetupReadiness({ role: "brokerage_admin", facts: CS.emptyCriticalSetupFacts("brokerage") }) : null
    const Meter = fn(METER, "CriticalSetupMeter")
    const meter = Meter && readiness ? render(h(Meter, { readiness, heading: "Finish your setup" })) : ""
    const meterText = plainText(meter)
    const jargon = [...meterText.matchAll(SNAKE)].map((m) => m[0]).concat((meterText.match(/Engine 2|no-ops|row\b|canonical/g) ?? []))
    check("B5 POSITIVE CONTROL the jargon finder sees a table name in a specimen", [..."the lead_scraping_markets row".matchAll(SNAKE)].length === 1)
    check("B5 the owner's setup checklist names no table, column, engine or pipeline — every step in plain words", meter.length > 500 && jargon.length === 0, jargon.slice(0, 8))
    const countP = (meter.match(/<p[^>]*>(\d+(?:<!-- -->)? of (?:<!-- -->)?\d+[^<]*)<\/p>/) ?? [])[1] ?? ""
    check("B6 the setup count line is ONE string (no element boundary inside \"N of M …\" to swallow a space) and reads \"0 of 15 setup steps done\"",
      !!countP && !countP.includes("<!--") && /^0 of \d+ setup steps done/.test(countP), countP)
    const linkWords = [...meter.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/g)].map((m) => plainText(m[1]))
    check("B7 every setup link names where it goes — none is a bare \"Set up\"", linkWords.length > 0 && linkWords.every((w) => w !== "Set up" && /^Open |^Add /.test(w)), linkWords.slice(0, 6))
    const named = fn(WORDS, "namedScopeLabel")
    check("B8 the scope is said by NAME — \"Harbor Office\", \"Coastline Collective team\" — and an unnamed id falls back to the vocabulary's words, never the id",
      !!named && named({ kind: "location", officeIds: [LA1], teamIds: [] }, { [LA1]: "Harbor Office" }, "One office") === "Harbor Office"
        && named({ kind: "team", officeIds: [], teamIds: [TA1] }, { [TA1]: "Coastline Collective" }, "My team") === "Coastline Collective team"
        && named({ kind: "location", officeIds: [LA1], teamIds: [] }, {}, "One office") === "One office", absent("namedScopeLabel"))
    const once = fn(WORDS, "basisOnce")
    check("B9 the \"Showing:\" reasons say the team's name once (the label carries it): \"leads Coastline Collective; team leadership of Coastline Collective\" → \"this team\"",
      !!once && once(["leads Coastline Collective", "team leadership of Coastline Collective"], ["Coastline Collective"], "team").every((w: string) => !w.includes("Coastline")), absent("basisOnce"))
    const heroNamed = PanelEF && view7 ? plainText(render(h(PanelEF, { view: view7, shape: "brokerage", scopeLabel: "Whole brokerage", now: new Date("2026-12-16T00:00:00Z"), tenantName: "Alder Realty" }))) : ""
    check("B10 the masthead names the tenant (\"Alder Realty\")", /Alder Realty/.test(heroNamed), heroNamed.slice(0, 160))
    // A guard that cannot see the page is no guard: the page wires what the components above were judged on.
    const page = blankStrings(stripComments(existsSync(join(ROOT, "app/dashboard/admin/command-center/page.tsx")) ? readFileSync(join(ROOT, "app/dashboard/admin/command-center/page.tsx"), "utf8") : ""))
    const wired = (src: string) => /handled=\{handledAutomaticallyFor\(data\.exceptionsFirst\)\}/.test(src) && /queueWaiting=\{rail\.actions\.length\}/.test(src) && /tenantName=\{tenantName\}/.test(src) && /namedScopeLabel\(/.test(src)
    check("B11 the page hands the board the one count (handled), the panel the queue size and the tenant name, and names the scope (namedScopeLabel)", wired(page))
    check("B11 positive control: the wiring scan fails a page that drops the one count", !wired(page.replace("handled={handledAutomaticallyFor(data.exceptionsFirst)}", "")))
  }

  console.log(`\n${failed === 0 ? "WAVE159_FA_PASS" : "WAVE159_FA_FAIL"}`)
  console.log(`${passed} passed, ${failed} failed`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log(`BLIND SPOTS: SIMULATED in-memory database (no row security, CHECK, FK or trigger); react-dom/server renders without effects or layout, so the
  responsive fixes (stacking at 360/390, wrapping, whitespace-nowrap) are NOT judged here — they are listed with file:line in the report; the
  roster lens is judged for the routine-message domain's general question (the same lens code serves every domain); the office-level
  exception checks themselves do not exist yet (the panel says so — that is the finding's "say it plainly" half, not the "scope it" half).`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
