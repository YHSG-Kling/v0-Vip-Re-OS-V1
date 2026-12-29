#!/usr/bin/env tsx
/**
 * scripts/wave159-zc-guard.ts — test:wave159-zc · WAVE 159 · ROUND Z · LANE ZC (gates Z01, Z02 and the code side of Z22).
 *
 * WHAT IT PROVES, through the REAL product code (never a copy of it):
 *   Z01  the tenant Command Center — the exceptions-first panel with its workspaces strip and the decision rail — renders the
 *        arbiter's decisions as cards that say why (labelled as the manager's reasoning, never as a checked fact), how fresh,
 *        the manager's own confidence, the next step, the owner and the deadline; Approve / Edit / Reject call the ONE existing
 *        door (app/actions/command-center.ts); every workspace tile opens a page that already exists; no control is dead.
 *   Z02  each seat sees its own scope: the rail holds only decisions the seat may act on — cards for the seats the door admits
 *        (driven: the door is CALLED for every seat and must agree with the rail), counts and never a draft for review seats
 *        and platform staff — the workspaces are the seat's own menu (TC and compliance get no Financials; the lead desk only
 *        for its roster), and the loader's queue for an office broker holds that office's work and no other tenant's.
 *   Z22  keyboard access (a focus style on every control, no positive tabindex), real empty / pending / error states, no
 *        horizontal clipping by construction (the numbers and the ranked table size to their own column), no dead control.
 *
 * DRIVEN over the in-memory database (scripts/in-memory-supabase.ts); the session seat is a fixture. Seams, installed before
 * any product module loads: server-only, next/cache, next/headers, next/link, next/navigation; lib/supabase/{server,service}
 * (the in-memory client); lib/teams/team-scope (the team-lead answer read from the fixture's teams); the model, the dispatcher, the action-ledger reservation and the compliance ledger (counted, never
 * reached for real); approveClientMessage / rejectClientMessage (counted); every OTHER server-action module the client file
 * imports is an inert stub (the door under test, app/actions/command-center.ts, is the real one). SIMULATED: no live database,
 * no row security. Fixed instants only — nothing reads the wall clock — and nothing is written to disk.
 *
 * Red at base:  W159ZC_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zc-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zc-guard.ts
 * Last line:    WAVE159_ZC_PASS | WAVE159_ZC_FAIL
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, relative, sep } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZC_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 70)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZC = { mem: null as MemClient | null, seat: null as string | null, React: null as any, acm: [] as unknown[][], rcm: [] as unknown[][], model: 0, dispatch: 0, compliance: 0 }
const Z = G.__ZC
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__ZC"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.mem }; export async function createServerClient(){ return ${S}.mem }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/teams/team-scope.ts": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.model++; return { object: {} } }; export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.model++; return { data: null } }; export async function generateAIText(){ ${S}.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `export async function dispatchEmail(){ ${S}.dispatch++; return { ok: false, error: "fixture: no provider" } }; export async function dispatchSms(){ ${S}.dispatch++; return { ok: false, error: "fixture: no provider" } }`,
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(spec, fn){ return await fn() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.compliance++; return { recorded: true } }`,
  "lib/agents/agent-client-messages.ts": `export async function approveClientMessage(...a){ ${S}.acm.push(a); return { status: "sent", result: {} } }; export async function rejectClientMessage(...a){ ${S}.rcm.push(a); return { ok: true } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect (fixture)') }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
const DOOR = "app/actions/command-center.ts"
/** Every other server-action module: its exported names, as inert async refusals (the client file only needs them to exist). */
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "fixture stub" })`).join("\n") || "export {}"
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
/** tsconfig's aliases: `@/components/*` is app/components first, then components/; every other `@/x` is the repo root. */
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

// ── the world (the 159A0 / 159A0b shape: two tenants, tenant A with two offices) ───────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_AGA1 = id("a", 7), U_AGA2 = id("a", 8)
const U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12), U_STAFF = id("a", 21), U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const C_A1 = id("e", 1), C_A2 = id("e", 2), C_B1 = id("e", 4)
const M_A1 = id("6", 1), M_A2 = id("6", 2), M_B1 = id("6", 3)
const T0 = "2026-11-30T12:00:00.000Z"
const BODY_A1 = "Fixture body A1: the roof flashing quote is attached.", BODY_A2 = "Fixture body A2: the appraisal gap plan.", BODY_B1 = "Fixture body B1: tenant B's private draft."

function fresh(): MemClient {
  const usr = (uid: string, b: string | null, t: string, location_id: string | null = null, team_id: string | null = null, platform_role: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role, location_id, team_id, first_name: `F${uid.slice(-2)}`, last_name: "Fixture", email: `u${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const contact = (cid: string, b: string, agent_id: string, location_id: string, team_id: string, first: string): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, location_id, team_id, first_name: first, last_name: "Client", email: `${first.toLowerCase()}@example.test`, phone: "+15550000000", sms_opt_out: false, email_opt_out: false, deleted_at: null, created_at: T0 })
  const msg = (mid: string, b: string, contactId: string, body: string): Row =>
    ({ id: mid, brokerage_id: b, status: "proposed", channel: "email", recipient_contact_id: contactId, recipient_lead_id: null, entity_type: "contact", entity_id: contactId, audience: "seller", agent_kind: "deal_coordinator", subject: "Update", body, rationale: "Why now: the inspection response is due Friday.", proposed_at: T0, created_at: T0, managed_agent_session_id: null })
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alder Realty" }, { id: BB, plan_tier: "multi_location", name: "Birch Homes" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: null, deleted_at: null }, { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null }],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2), usr(U_LEADA1, BA, "team_lead"),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_COA, BA, "compliance_officer"), usr(U_ISAA, BA, "isa"), usr(U_TCA, BA, "tc"),
      usr(U_STAFF, BA, "admin", null, null, "superadmin"), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [],
    contacts: [contact(C_A1, BA, AGA1, LA1, TA1, "Ann"), contact(C_A2, BA, AGA2, LA2, TA2, "Bob"), contact(C_B1, BB, AGB1, LB1, TB1, "Eve")],
    agent_client_messages: [msg(M_A1, BA, C_A1, BODY_A1), msg(M_A2, BA, C_A2, BODY_A2), msg(M_B1, BB, C_B1, BODY_B1)],
    agent_action_ledger: [],
  }, { uuidIds: true }) as any
  m.auth = { getUser: async () => ({ data: { user: Z.seat ? { id: Z.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) }
  m.rpc = async () => ({ data: null, error: { message: "rpc not available (fixture)", code: "PGRST202" } })
  Z.mem = m; Z.acm = []; Z.rcm = []; Z.model = 0; Z.dispatch = 0; Z.compliance = 0
  return m as MemClient
}
async function as<R>(seat: string | null, f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  Z.seat = seat
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
const refused = (x: { r: any; threw: string | null }) => !!x.threw || x.r === null || x.r === false || x.r?.success === false || x.r?.ok === false
const errOf = (x: { r: any; threw: string | null }) => String(x.threw ?? x.r?.error ?? "")

// ── the rail's fixture actions (fixed instants; ids UUID-shaped so a leak of one into visible text would be seen) ─────────
const NOW = new Date("2026-03-04T12:00:00Z")
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
const A = (o: Record<string, unknown>) => ({ brokerageId: BA, status: "proposed", managedAgentSessionId: null, ...o })
const RAIL_ACTIONS: any[] = [
  A({ id: id("7", 1), queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: ago(30), ageHours: 30, slaLevel: "breached",
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K1): the loader's real shape for a client message — `rationale`
    // is the sentence lib/kernel/command-center.ts composes, and the producer's own reason (agent_client_messages.rationale) rides
    // as `actionInput.briefing`. The card quotes the recorded reason, so the marker is where the loader puts the manager's words.
    rationale: "Why now: Milestone update · deal coordinator drafted a seller update via email — review/edit before it reaches the client.", actionInput: { briefing: "RATIONALE-ONE the seller has not heard from us in four days.", audience: "seller", channel: "email", subject: "Subject one", body: BODY_A1, confidence: 0.82, recipient_contact_id: C_A1, agent_kind: "deal_coordinator" }, compliance: { status: "cleared", findings: [] } }),
  A({ id: id("7", 2), queue: "held_send", actionType: "held_send", managerKey: "ai_isa", managerLabel: "AI ISA", proposedAt: ago(80), ageHours: 80, slaLevel: "breached", status: "expired",
    rationale: "RATIONALE-TWO the conversation moved on.", actionInput: { channel: "sms", to: "Fixture Buyer", body: BODY_A2, expires_at: ago(8), review_window_days: 3, proposed_by: "ai_isa" } }),
  A({ id: id("7", 3), queue: "transaction_task", actionType: "transaction_task", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: ago(3), ageHours: 3, slaLevel: "ok",
    rationale: "RATIONALE-THREE the contingency lapses in five days.", actionInput: { headline: "Financing contingency lapses in 5 days", detail: "Ask the lender.", severity: "high" } }),
  A({ id: id("7", 4), queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: ago(1), ageHours: 1, slaLevel: "ok",
    rationale: "client_message", actionInput: { platform: "instagram", caption: "Open house Sunday." }, compliance: { status: "blocked", findings: ["The recipient revoked this channel."] } }),
]
const VIEW = {
  headline: "", scope: "brokerage",
  activity: { status: "counted", total: 48, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "last_visit", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] },
  exceptions: [{ rank: 1, key: "t1", category: "transaction_at_risk", severity: "critical", title: "123 Example St — closing at risk", why: "The appraisal came in low.", count: 1, exposureCents: 1_250_000, oldestAt: "2026-03-02T12:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Open the deal", href: "/dashboard/transactions" } }],
  categories: [] as any[],
  handledAutomatically: { total: 48, buckets: [], unbucketed: 0 },
}
const MANAGER_KEYS = ["deal_coordinator", "shopping_agent", "listing_concierge", "sphere_of_influence", "campaign_orchestrator", "asset_manager", "ads_manager", "ai_isa", "data_steward", "recruiting_manager", "compliance_officer", "finance_manager", "cron_manager"]
/** What a person reads: the text nodes, plus the attributes a screen reader or a tooltip speaks. */
function visibleText(html: string): string {
  const attrs = [...html.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" ")
  return (html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ") + " " + attrs).replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ")
}
const LEAKS = (t: string) => ({
  snake: [...t.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]),
  uuid: [...t.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g)].map((m) => m[0]),
  managerKey: MANAGER_KEYS.filter((k) => t.includes(k)),
})
const leakFree = (l: ReturnType<typeof LEAKS>) => l.snake.length === 0 && l.uuid.length === 0 && l.managerKey.length === 0
/** The route set: every app/**\/page.tsx as the URL it serves (route groups dropped). */
function routes(): Set<string> {
  const out = new Set<string>()
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== "node_modules" && n !== "api") walk(p) } else if (n === "page.tsx" || n === "page.ts") out.add("/" + relative(join(ROOT, "app"), d).split(sep).filter((s) => !/^\(.*\)$/.test(s)).join("/")) } }
  walk(join(ROOT, "app"))
  return new Set([...out].map((r) => (r === "/" ? "/" : r.replace(/\/$/, ""))))
}

async function main() {
  console.log(`\nwave159-zc-guard — the unified Command Center, the decision rail and the role views (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  Z.React = React; G.React = React
  const h = React.createElement
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
  const NAV = await load("app/config/navigation-config.ts")
  const SEC = await load("lib/security/types.ts")
  const LV = await load("lib/auth/lead-visibility.ts")
  const DOORM = await load(DOOR)
  const railFor = fn(EF, "decisionRailFor"), signalsFor = fn(EF, "workspaceSignals"), handledFor = fn(EF, "handledAutomaticallyFor")
  const workspacesFor = fn(NAV, "commandCenterWorkspaces")
  const Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider")
  const ready = !!(railFor && signalsFor && workspacesFor && Rail && Provider && handledFor)
  check("the panel, the rail, the workspaces and the door load", !EF.__err && !CC.__err && !NAV.__err && !DOORM.__err, { EF: EF.__err, CC: CC.__err, NAV: NAV.__err, DOOR: DOORM.__err })

  const navFor = (userType: string) => NAV.getNavigationForRole(SEC.toCanonicalRoles([userType]))
  const strip = (userType: string, platform: boolean, actions: any[]) => {
    const links = workspacesFor(navFor(userType), { leadDesk: LV.LEAD_DESK_USER_TYPES.has(userType), platform })
    const signals = signalsFor({ actions, exceptions: VIEW.exceptions, setupPct: 80 })
    return { links, strip: { tiles: links.offered.map((w: any) => ({ ...w, signal: signals[w.key] ?? null })), absent: links.absent, platform } }
  }
  const render = (userType: string, platform: boolean, actions: any[], view: any = VIEW) => {
    const rail = railFor({ actions, userType, isPlatform: platform })
    const ws = strip(userType, platform, rail.actions)
    const railNode = h(Rail, { authority: rail.authority, heldSendTotals: null, autoHandled: handledFor(view) })
    const html = renderToStaticMarkup(h(Provider, { initial: rail.actions, live: rail.authority.mode !== "platform" },
      h(EF.ExceptionsFirstPanel, { view, shape: platform ? "platform" : "brokerage", scopeLabel: "Brokerage — all locations", now: NOW, workspaces: ws.strip, rail: railNode })))
    return { rail, html, text: visibleText(html), ws }
  }

  // ═══ Z01 — the tenant Command Center ════════════════════════════════════════════════════════════════════════════════════
  section("Z01 · the tenant Command Center: decisions that act, workspaces that open real pages, no dead control")
  if (!ready) {
    check("Z01 POSITIVE the decision rail renders decision cards with why / freshness / confidence / next step / owner / deadline", false, absent("decisionRailFor / DecisionRail / commandCenterWorkspaces"))
    check("Z01 NEGATIVE no rendered control is dead and no stored key reaches the page", false, absent("the rail"))
  } else {
    const owner = render("broker_owner", false, RAIL_ACTIONS)
    const cards = (owner.html.match(/<article aria-labelledby="decision-/g) ?? []).length
    check("Z01 POSITIVE the owner's rail (section id=\"approval-queue\") opens on the three most urgent cards and offers the rest in one press (\"Show all 4 decisions\")",
      owner.html.includes('id="approval-queue"') && cards === 3 && /Show all 4 decisions/.test(owner.text), { cards })
    // PIN MOVED (wave 159 round QZ pass 9f, lane WH — the review, owner: "Source freshness" and "Confidence: Not scored" are the
    // program's words). The freshness field is labelled "Proposed" and reads the loader's age ("30 hours ago"); an unscored card's
    // confidence says "No estimate given by the manager". The rule is unchanged: every card carries why / next step / deadline /
    // freshness / confidence / owner, freshness is the loader's age (never the model's words), and confidence is the manager's own
    // number or plainly none — never invented. (Whether the unscored row may be left out is owner item OI-P7-5, still open.)
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K1 / K2; the review: "Why, in the manager's words" restated the
    // task on cards where nobody recorded a reason, and "Confidence: No estimate given by the manager" was a row of filler). The rule
    // held here is the decision contract, unchanged where it is a fact the card always has (next step, deadline, freshness, owner —
    // every card), and now exact where it depends on what was recorded: the "Why" block on exactly the cards whose reason was
    // RECORDED (the client message's producer, the held send's gate — 2 of the 3). Never invented, never filler.
    // CONFIDENCE RESTORED (integration, pass 9i): lane WK also counted the Confidence row on only the card with a figure. Whether an
    // unscored card may drop the row is owner item OI-P7-5, OPEN with the held default "The row is shown" — so every card keeps it.
    const fields = ["Next step:", "Deadline", "Proposed", "Confidence", "Owner"]
    const count = (f: string) => owner.text.split(f).length - 1
    check("Z01 POSITIVE every card carries the decision contract — next step, deadline, source freshness, owner; the manager's reasoning (labelled so) on each card whose reason was recorded, and a confidence row on every card (OI-P7-5 held default)",
      fields.every((f) => count(f) >= 3) && count("Why, in the manager's words") === 2 && count("Its reasoning, not a checked fact.") === 2,
      [...fields, "Why, in the manager's words", "Its reasoning, not a checked fact."].map((f) => `${f}:${count(f)}`))
    check("Z01 NEGATIVE a reason the loader COMPOSED is never quoted as the manager's words — the deal task's built sentence and the client message's \"review/edit before it reaches the client\" are not on the page",
      /Financing contingency lapses in 5 days/.test(owner.text) && !/RATIONALE-THREE/.test(owner.text) && !/review\/edit before it reaches the client/.test(owner.text) && /RATIONALE-TWO/.test(owner.text), owner.text.slice(0, 600))
    const firstCard = owner.text.slice(owner.text.indexOf("Why, in the manager's words"))
    check("Z01 POSITIVE the model's reason sits INSIDE the reasoning block (between its caption and 'not a checked fact'), and freshness is the loader's age — never the model's words",
      /Why, in the manager's words RATIONALE-ONE[^]*?Its reasoning, not a checked fact\./.test(firstCard) && /Proposed 30 hours ago/.test(owner.text) && !/Proposed[^.]{0,40}RATIONALE/.test(owner.text) && !/Source freshness/.test(owner.text))
    check("Z01 POSITIVE confidence is the manager's own number when it gave one, and says plainly that none was given when it did not — never invented",
      // RESTORED (integration, pass 9i): the row stays and says so in words — owner item OI-P7-5 is OPEN, held default "The row is shown".
      /Confidence 82%, the manager's own estimate/.test(owner.text) && /Confidence No estimate given by the manager/.test(owner.text) && !/Confidence Not scored/.test(owner.text))
    check("Z01 POSITIVE deadlines and states are explicit — overdue by hours, an expired hold says 'Not sent', a fresh item says when it is due",
      /Deadline 6 hours overdue/.test(owner.text) && /Not sent/.test(owner.text) && /Deadline Window closed; not sent/.test(owner.text) && /Deadline Due in 21 hours/.test(owner.text))
    check("Z01 POSITIVE Approve / Edit / Reject: Edit is offered exactly where the door takes an edited body (the client message, the expired hold) and nowhere else",
      (owner.text.match(/\bEdit\b/g) ?? []).length === 2 && /Approve &amp; send|Approve & send/.test(owner.text) && /Re-draft/.test(owner.text) && /\bResolve\b/.test(owner.text) && (owner.html.match(/>Reject</g) ?? []).length >= 1 && /\bDismiss\b/.test(owner.text))
    // Pin moved with the words (wave 159 round QZ, fix lane FQ1): the rail's own "Handled automatically …: 48" chip repeated the
    // hero's number a third time on one screen; the count is now stated ONCE, in the hero's tile — same assertion, new sentence.
    check("Z01 POSITIVE the auto-approved status is stated (what ran without a person, and over which window)", /Handled automatically 48 Actions since your last visit/.test(owner.text))
    const blocked = render("broker_owner", false, [RAIL_ACTIONS[3]])
    check("Z01 POSITIVE a compliance-blocked item cannot be approved (the button is disabled and the reason is visible text, not a tooltip) — reject still works",
      /<button[^>]*disabled=""[^>]*>Blocked<\/button>/.test(blocked.html) && /Approval is blocked by the compliance check/.test(blocked.text) && />Reject</.test(blocked.html))

    // The door — the buttons call the ONE existing decision door; this lane adds no door.
    const client = blankStrings(code("app/dashboard/admin/command-center/command-center-client.tsx"))
    const clientCode = code("app/dashboard/admin/command-center/command-center-client.tsx")
    const dirFiles = readdirSync(join(ROOT, "app/dashboard/admin/command-center")).filter((f) => /\.tsx?$/.test(f))
    const useServer = dirFiles.filter((f) => /^\s*["']use server["']/.test(code(`app/dashboard/admin/command-center/${f}`)))
    check("Z01 POSITIVE the card's buttons call the existing door — approveAgentAction / rejectAgentAction from app/actions/command-center.ts, with the edited body only for the two queues that take one — and no new door exists beside the page",
      /approveAgentAction\(\{ queue: action\.queue, actionId: action\.id, \.\.\.\(isClientMsg \|\| isExpiredHold \? \{ editedBody \} : \{\}\)(?:, \.\.\.\(action\.authority\?\.revision \? \{ revision: action\.authority\.revision \} : \{\}\))? \}\)/.test(clientCode) &&
        /rejectAgentAction\(\{ queue: action\.queue, actionId: action\.id(?:, \.\.\.\(action\.authority\?\.revision \? \{ revision: action\.authority\.revision \} : \{\}\))? \}\)/.test(clientCode) &&
        /import \{[^}]*approveAgentAction[^}]*rejectAgentAction[^}]*\} from "@\/app\/actions\/command-center"/.test(clientCode) && useServer.length === 0, { useServer })
    // Driven: the door the card calls, with the card's own argument shape, and the state it leaves read back.
    fresh()
    const ap = await as(U_OWNA, () => DOORM.approveAgentAction({ queue: "client_message", actionId: M_A1, editedBody: "Edited by the owner." }))
    const apSend = (Z.acm[0] ?? []) as any[], apSends = Z.acm.length, apReceipt = Z.compliance
    fresh()
    const rj = await as(U_OWNA, () => DOORM.rejectAgentAction({ queue: "client_message", actionId: M_A1 }))
    check("Z01 POSITIVE Approve and Reject, DRIVEN through the door the card calls: the owner's approval reaches the ONE send carrying the edited body, the approver and the session's tenant, and leaves a compliance decision; the rejection reaches the one reject — no model call, no provider",
      (ap.r as any)?.ok === true && apSends === 1 && apSend[0] === M_A1 && apSend[1] === U_OWNA && apSend[2] === "Edited by the owner." && apSend[5]?.brokerageId === BA && apReceipt >= 1 &&
        (rj.r as any)?.ok === true && Z.rcm.length === 1 && (Z.rcm[0] as any[])[0] === M_A1 && Z.model === 0 && Z.dispatch === 0,
      { ap: ap.r ?? ap.threw, apSends, apSend: apSend.slice(0, 3), apReceipt, rj: rj.r ?? rj.threw, rejects: Z.rcm.length })
    // No dead control: every button the rail / card draws has a handler (or is the disabled Blocked state, which is the same handler).
    const railSrc = clientCode.slice(clientCode.indexOf("export function DecisionRail"), clientCode.indexOf("// \"Hear the standup\""))
    const deadButtons = (src: string) => [...src.matchAll(/<(?:button|Button)\b([^>]*)>/g)].filter((m) => !/onClick=/.test(m[1]) && !/type="submit"/.test(m[1])).length
    check("Z01 NEGATIVE no dead control — every <button>/<Button> the rail and its cards draw carries a handler (positive control: a bare <Button>Approve</Button> is caught)",
      railSrc.length > 2000 && deadButtons(railSrc) === 0 && deadButtons(`<Button className="x">Approve</Button>`) === 1, { dead: deadButtons(railSrc), len: railSrc.length })
    const routeSet = routes()
    const hrefs = [...owner.html.matchAll(/<a [^>]*href="([^"#]+)"/g)].map((m) => m[1].split("?")[0])
    const missing = hrefs.filter((x) => x.startsWith("/") && !routeSet.has(x))
    check(`Z01 NEGATIVE no workspace or door link leads nowhere — all ${hrefs.length} links resolve to a page that already exists (no duplicate page was made; positive control: a made-up path is caught)`,
      hrefs.length >= 8 && missing.length === 0 && !routeSet.has("/dashboard/command-center-workspaces"), { missing })
    const leaks = LEAKS(owner.text)
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K1): a content queue's card (this social post — its rationale
    // is a sentence the loader composes) no longer quotes a rationale at all, so the bare key cannot reach it by that road. The rule
    // held here is unchanged — no stored key reaches the page, and where a reason IS quoted a bare key is replaced by plain words —
    // and the replacement is now judged where a reason is still quoted: an agent_actions queue's own rationale (the same bare key on
    // a marketing-asset card).
    const keyed = render("broker_owner", false, [{ ...RAIL_ACTIONS[3], id: id("7", 5), queue: "asset", actionType: "asset_approval" }])
    check("Z01 NEGATIVE no stored key, enum, UUID or manager key reaches the page — the rationale that was a bare key ('client_message') is replaced by plain words (positive control: the finder sees all three in a specimen)",
      leakFree(leaks) && leakFree(LEAKS(blocked.text)) && leakFree(LEAKS(keyed.text)) && !leakFree(LEAKS("queued client_message for deal_coordinator 11111111-0000-4000-8000-000000000001"))
        && /Campaign Orchestrator proposed this\. Its stated reason is not in plain words/.test(keyed.text) && !/client_message/.test(blocked.text), { owner: leaks, blocked: LEAKS(blocked.text), keyed: LEAKS(keyed.text) })
    check("Z01 NEGATIVE user-facing words say 'telephone', never 'telephony'", !/telephony/i.test(owner.text) && !/telephony/i.test(visibleText(clientCode)))
  }

  // ═══ Z02 — the role views ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("Z02 · role views: each seat sees its own scope, and the rail offers only what the seat may decide")
  if (!ready) {
    check("Z02 POSITIVE the rail's authority agrees with the door for every seat", false, absent("decisionRailFor"))
    check("Z02 NEGATIVE platform staff never receive a tenant's draft", false, absent("decisionRailFor"))
    check("Z02 NEGATIVE the workspaces never open a page the seat's menu withholds", false, absent("commandCenterWorkspaces"))
  } else {
    // The rail's authority vs the door, CALLED for every seat (approve M_A1 — an office-1 client's message in tenant A). WAVE 159
    // round QZ (lane QA, owner directive 2026-12-15 §2): WHO decides a routine client message is no longer the approver roster
    // alone — the team lead, the assigned agent and the other in-scope deciders decide too. So the rule held here is the RULE,
    // never a seat list: the rail, handed the seat's own delegated cards by the SAME loader the page calls
    // (listDecisionCardsForActor), offers M_A1 exactly when the door admits the seat. Who is admitted is derived, not pinned.
    const AUTH = await load("lib/kernel/approval-authority.ts")
    const cardsFor = fn(AUTH, "listDecisionCardsForActor")
    const M_A1_ACTION = A({ id: M_A1, queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: T0, ageHours: 1, slaLevel: "ok",
      rationale: "RATIONALE-ONE the seller has not heard from us in four days.", actionInput: { audience: "seller", channel: "email", subject: "Subject one", body: BODY_A1, recipient_contact_id: C_A1, agent_kind: "deal_coordinator" } })
    const seats: Array<[string, string]> = [[U_OWNA, "broker_owner"], [U_BRKA1, "broker"], [U_BRKA2, "broker_admin"], [U_LEADA1, "team_lead"], [U_AGA1, "agent"], [U_COA, "compliance_officer"], [U_ISAA, "isa"], [U_TCA, "tc"]]
    const rows: string[] = []
    let agree = true, admitted = 0, refusedSeats = 0
    for (const [seat, type] of seats) {
      fresh()
      const handed = cardsFor ? await as(null, () => cardsFor(Z.mem, { userId: seat, brokerageId: BA }, { now: new Date(T0) })) : { r: null, threw: null }
      const d = (handed.r as any)?.ok ? { actionIds: (handed.r as any).actionIds, cards: (handed.r as any).cards } : null
      fresh()
      const x = await as(seat, () => DOORM.approveAgentAction({ queue: "client_message", actionId: M_A1 }))
      const doorAdmits = !refused(x)
      const rail = railFor({ actions: [M_A1_ACTION], userType: type, isPlatform: false, delegated: d })
      const railDecides = rail.authority.canDecide && rail.actions.some((a: any) => a.id === M_A1)
      rows.push(`${type}: rail=${railDecides ? "decide" : "review"} door=${doorAdmits ? "admitted" : `refused(${errOf(x).slice(0, 40)})`}`)
      if (railDecides !== doorAdmits) agree = false
      if (doorAdmits) admitted++; else refusedSeats++
    }
    check("Z02 POSITIVE the rail offers Approve / Reject on a message to exactly the seats the decision door admits — the door CALLED for 8 seats, the rail handed each seat's own cards by the loader the page calls (control: the door admits some seats and refuses others, so agreement is not vacuous)",
      agree && admitted >= 2 && refusedSeats >= 2, rows)
    for (const t of ["", "superadmin", "vendor", "contact", "lender"]) {
      if (railFor({ actions: [], userType: t || null, isPlatform: false }).authority.canDecide) { agree = false; rows.push(`${t || "null"} decides`) }
    }
    check("Z02 NEGATIVE fail closed — an unknown, empty, vendor, contact or lender seat reviews and never decides", agree, rows.slice(-5))
    fresh()
    const cross = await as(U_OWNA, () => DOORM.approveAgentAction({ queue: "client_message", actionId: M_B1 }))
    const office = await as(U_BRKA1, () => DOORM.approveAgentAction({ queue: "client_message", actionId: M_A2 }))
    check("Z02 NEGATIVE the door the rail calls refuses another tenant's decision and another office's — 0 sends reached", refused(cross) && refused(office) && /office outside your assignment/.test(errOf(office)) && Z.acm.length === 0, { cross: errOf(cross), office: errOf(office), sends: Z.acm.length })

    // The rail holds ONLY decisions the seat may act on: a seat the door refuses is handed counts, never a card or a draft.
    const DRAFTS = [BODY_A1, BODY_A2, "RATIONALE-ONE", "RATIONALE-TWO", "Fixture Buyer", "Subject one"]
    const owner = render("broker_owner", false, RAIL_ACTIONS)
    check("Z02 POSITIVE a deciding seat (the owner) is handed every in-scope decision as a card — positive control for the review seats' empty rail below",
      owner.rail.actions.length === RAIL_ACTIONS.length && DRAFTS.slice(0, 3).every((d) => owner.html.includes(d)) && (owner.html.match(/<article aria-labelledby="decision-/g) ?? []).length === 3)
    for (const [type, label] of [["compliance_officer", "compliance officer"], ["team_lead", "team lead"], ["broker_admin", "broker admin"], ["agent", "agent"]] as const) {
      const v = render(type, false, RAIL_ACTIONS)
      const leaked = DRAFTS.filter((d) => v.html.includes(d))
      check(`Z02 NEGATIVE a ${label}'s rail is handed NO decision it may not act on — no card, no draft, recipient or reason, no Approve / Edit / Reject — only how many wait on someone else, how many are late and which managers drafted them`,
        v.rail.authority.mode === "review" && v.rail.actions.length === 0 && leaked.length === 0 && !/<article aria-labelledby="decision-/.test(v.html) &&
          !/>(?:Approve &amp; send|Approve|Edit|Reject|Dismiss|Resolve|Re-draft)</.test(v.html) && /Waiting on someone else: 4 · 2 overdue/.test(v.text) && /Deal Coordinator 2/.test(v.text), // PIN MOVED (wave 159 round QZ pass 7, lane UH): how many are late rides on the "Waiting on someone else" chip ("· 2 overdue"), not a red "Overdue: 2" chip under "Waiting on you: 0"
        { mode: v.rail.authority.mode, handed: v.rail.actions.length, leaked })
    }
    const reviewEmpty = render("team_lead", false, [], { ...VIEW, exceptions: [] })
    check("Z02 POSITIVE a review seat with nothing waiting is told so in words (what is counted here, and what ran automatically) — never a blank rail",
      // Pin moved with the words (FQ1): "a broker" named one decider for a count that may be the team lead's, the officer's or
      // the agent's own — the rail now says "someone else" / "anyone". Same assertion: told in words, never a blank rail.
      /Nothing in your scope is waiting on anyone/.test(reviewEmpty.text) && /handled automatically under your rules since your last visit/.test(reviewEmpty.text))
    const plat = render("admin", true, RAIL_ACTIONS)
    const bodies = [BODY_A1, BODY_A2, "RATIONALE-ONE", "Fixture Buyer", "Subject one"]
    check("Z02 NEGATIVE platform staff receive COUNTS, never a tenant's draft: the rail's actions are empty, its markup holds no body, subject, recipient or rationale, and it points to audited act-as",
      plat.rail.actions.length === 0 && plat.rail.authority.mode === "platform" && bodies.every((b) => !plat.html.includes(b)) && /Waiting in tenants 4/.test(plat.text) && /href="\/dashboard\/superadmin\/brokerages"/.test(plat.html),
      { leaked: bodies.filter((b) => plat.html.includes(b)) })

    // The workspaces — the seat's OWN menu, never a page it withholds.
    const offered = (t: string, platform = false) => strip(t, platform, []).links.offered as Array<{ key: string; href: string }>
    const keys = (t: string, platform = false) => offered(t, platform).map((w) => w.key)
    const navHrefs = (t: string) => { const n = navFor(t); const all: string[] = []; const walk = (items: any[] | undefined) => { for (const i of items ?? []) { if (i.href) all.push(String(i.href).split(/[?#]/)[0]); walk(i.children) } }; walk(n.sidebarItems); walk(n.topNavItems); walk(n.mobileBottomNav); walk(n.commandPaletteItems); return new Set(all) }
    const seatsW = ["broker_owner", "broker", "admin", "team_lead", "agent", "tc", "compliance_officer", "isa"]
    const outside = seatsW.flatMap((t) => offered(t).filter((w) => !navHrefs(t).has(w.href)).map((w) => `${t}:${w.href}`))
    check("Z02 POSITIVE every workspace tile is a page already in that seat's own menu (8 seats)", outside.length === 0, outside)
    check("Z02 POSITIVE the owner's strip opens the lead desk, contacts, deals, Marketing Studio, Academy, Financials, Support and Settings — the ten tabs where the menu has them",
      ["leads", "contacts", "deals", "marketing", "academy", "financials", "support", "settings"].every((k) => keys("broker_owner").includes(k)))
    check("Z02 NEGATIVE the coordinator and the compliance officer get no Financials and no lead desk; an agent gets no lead desk (leads belong to the brokerage, CLAUDE.md §5)",
      !keys("tc").includes("financials") && !keys("tc").includes("leads") && !keys("compliance_officer").includes("financials") && !keys("compliance_officer").includes("leads") && !keys("agent").includes("leads") && keys("isa").includes("leads"),
      { tc: keys("tc"), compliance: keys("compliance_officer"), agent: keys("agent"), isa: keys("isa") })
    const fin = (t: string) => offered(t).find((w) => w.key === "financials")?.href ?? null
    check("Z02 NEGATIVE an agent's Financials, when offered, is their own; a team lead's is the team's — never the brokerage's books (/dashboard/financials/brokerage is the owner's and the broker's only)",
      fin("agent") !== "/dashboard/financials/brokerage" && fin("team_lead") === "/dashboard/financials/team" && fin("broker_owner") === "/dashboard/financials/brokerage",
      { agent: fin("agent"), team_lead: fin("team_lead"), owner: fin("broker_owner") })
    check("Z02 NEGATIVE platform staff are offered no tenant workspace (they enter one tenant through audited act-as)", keys("admin", true).length === 0 && /Open Brokerages/.test(plat.text))

    // The loader's queue per seat, driven the way page.tsx drives it (resolveEgressScopeForViewer → loadCommandCenter).
    const EG = await load("lib/kernel/egress-scope.ts")
    const KC = await load("lib/kernel/command-center.ts")
    const queueFor = async (seat: string, userType: string) => {
      fresh()
      const svc = Z.mem
      const x = await as(seat, async () => {
        const vs = await EG.resolveEgressScopeForViewer(svc, { userType, userId: seat, brokerageId: BA })
        const { data: agentRow } = await svc.from("agents").select("location_id, team_id").eq("user_id", seat).eq("brokerage_id", BA).maybeSingle()
        const scope = vs.multiLocation || vs.refusal ? vs.scope : EG.resolveEgressScope({ userType, userId: seat, brokerageId: BA, locationId: agentRow?.location_id ?? null, teamId: agentRow?.team_id ?? null })
        const d = await KC.loadCommandCenter({ brokerageId: BA, scope, limit: 100, viewerUserId: seat })
        return { kind: scope?.kind, ids: (d.pendingActions ?? []).filter((a: any) => a.queue === "client_message").map((a: any) => a.id) }
      })
      return x
    }
    const own = await queueFor(U_OWNA, "broker_owner")
    const off = await queueFor(U_BRKA1, "broker")
    const ownIds: string[] = (own.r as any)?.ids ?? [], offIds: string[] = (off.r as any)?.ids ?? []
    check("Z02 POSITIVE the owner's queue (loadCommandCenter, as the page calls it) holds both offices' client messages", !own.threw && ownIds.includes(M_A1) && ownIds.includes(M_A2), { threw: own.threw, kind: (own.r as any)?.kind, ownIds })
    check("Z02 NEGATIVE the office-1 broker's queue holds office 1's message only — not office 2's, and neither queue ever holds tenant B's",
      !off.threw && offIds.includes(M_A1) && !offIds.includes(M_A2) && !offIds.includes(M_B1) && !ownIds.includes(M_B1), { threw: off.threw, kind: (off.r as any)?.kind, offIds })
  }

  // ═══ Z22 — keyboard, states, clipping (code side) ═══════════════════════════════════════════════════════════════════════
  section("Z22 · keyboard access, loading / empty / error states, no clipping, no dead control (code side)")
  if (!ready) {
    check("Z22 POSITIVE every control shows focus and the rail has real empty / pending / error states", false, absent("the rail"))
    check("Z22 NEGATIVE no positive tabindex and no window-sized grid beside the rail", false, absent("the rail"))
  } else {
    const owner = render("broker_owner", false, RAIL_ACTIONS)
    const controls = [...owner.html.matchAll(/<(a|button|textarea)\b[^>]*>/g)].map((m) => m[0])
    const noFocus = controls.filter((c) => !/focus-visible:|focus:/.test(c))
    check(`Z22 POSITIVE every link, button and text box the panel and rail draw (${controls.length}) declares a visible focus style (positive control: a bare <a> is caught)`,
      controls.length >= 15 && noFocus.length === 0 && [`<a href="/x">`].filter((c) => !/focus-visible:|focus:/.test(c)).length === 1, noFocus.slice(0, 4))
    check("Z22 NEGATIVE no positive tabindex anywhere in the panel or rail (positive control: tabindex=\"2\" is caught)",
      !/tabindex="[1-9]/.test(owner.html) && /tabindex="[1-9]/.test(`<div tabindex="2">`))
    const empty = render("broker_owner", false, [], { ...VIEW, exceptions: [] })
    check("Z22 POSITIVE the empty state says what this is, why it is empty and what happens next — never a blank rail",
      /Nothing is waiting for your decision/.test(empty.text) && /it lands here first, with its reason/.test(empty.text) && /handled automatically under your rules since your last visit/.test(empty.text))
    const clientCode = code("app/dashboard/admin/command-center/command-center-client.tsx")
    check("Z22 POSITIVE a decision in flight is announced: the card is aria-busy, its buttons disable and read 'Recording…', a result is spoken in a polite live region, a refusal is a role=alert sentence, and focus returns to the rail's heading",
      /aria-busy=\{pending\}/.test(clientCode) && /"Recording…"/.test(clientCode) && /role="status" aria-live="polite"/.test(clientCode) && /role="alert"/.test(clientCode) && /headingRef\.current\?\.focus\(\)/.test(clientCode) && /aria-busy="false"/.test(owner.html))
    check("Z22 NEGATIVE the rail is no scroll trap — it flows with the page (no fixed max-height with an inner scroller that a keyboard user cannot reach)",
      !/max-h-\[calc\(100dvh/.test(clientCode) && !/overflow-y-auto px-3 py-4/.test(clientCode))
  }

  // ── source negatives that need no loaded module, so they run — and go RED, not merely absent — on a pre-wave tree ────────
  section("Source · what the page hands the browser, and what sizes the numbers beside the rail (read from stripped source)")
  {
    const page = code("app/dashboard/admin/command-center/page.tsx")
    // PIN MOVED (wave 159 round QZ pass 8, lane VE — test:wave159-ve VE6): the rail also takes `approvalsPage`, the ids the Approvals
    // page's own checks admit this seat to decide there (asked with the SESSION's user, never handed a card). The rule is unchanged:
    // the rail's actions and authority come from the session's seat, and a delegated set from listDecisionCardsForActor(user.id).
    // PIN MOVED (round QZ pass 11, lane YL): the rail also takes `pieces` — the card door's answer per marketing piece, asked with the
    // SESSION seat (lib/kernel/approval-sources.ts pieceDecisionsAtCard). The rule is unchanged.
    check("Z02 NEGATIVE the page hands the board the RAIL's actions, not the loader's (so platform staff's browser never receives the cross-tenant queue) — and the rail's authority, and any delegated cards, come from the SESSION's seat and person (positive control: the bare data={data} hand-off is caught)",
      /data=\{\{ \.\.\.data, pendingActions: rail\.actions \}\}/.test(page) && /decisionRailFor\(\{ actions: data\.pendingActions, userType, isPlatform: isSuperadmin(?:, delegated)?(?:, approvalsPage)?(?:, pieces)? \}\)/.test(page) && (!/delegated(?:, approvalsPage)?(?:, pieces)? \}\)/.test(page) || /listDecisionCardsForActor\(svcA, \{ userId: user\.id, brokerageId \}/.test(page)) && !/<CommandCenterClient\s+data=\{data\}/.test(page) && /<CommandCenterClient\s+data=\{data\}/.test("<CommandCenterClient data={data} />"))
    const panel = code("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
    // PIN MOVED (wave 159 round QZ pass 7, lane UH): the glance row draws three tiles or four (money at risk only when a ranked
    // item carries a dollar figure), so its class is a template literal choosing @2xl:grid-cols-3 or -4 — still container queries,
    // never the window. The finder reads either spelling of the attribute; the assertion below is unchanged.
    const statsUl = panel.match(/<ul className="([^"]*)" aria-label="At a glance"[^>]*>/)?.[1] ?? panel.match(/<ul className=\{`([^`]*)`\} aria-label="At a glance"[^>]*>/)?.[1] ?? ""
    const WINDOW_GRID = /(?:^|\s)(?:lg|md|xl):grid-cols-4(?=\s|$)/
    check("Z22 NEGATIVE no clipping beside the rail: the four numbers and the ranked table size to their own column (container queries), not the window (positive control: the base's lg:grid-cols-4 is caught)",
      !!statsUl && !WINDOW_GRID.test(statsUl) && /@2xl:grid-cols-4/.test(statsUl) && /hidden overflow-x-auto @2xl:block/.test(panel) && WINDOW_GRID.test("grid grid-cols-2 gap-3 lg:grid-cols-4"), { statsUl })
  }

  // ── the tokens (DIRECTIVE §2A): one palette, the contract colours, the display serif ──────────────────────────────────────
  section("Tokens · the contract palette and the display serif live in the ONE stylesheet")
  {
    const css = raw("app/globals.css"), layout = code("app/layout.tsx")
    const CONTRACT: Record<string, string> = { midnight: "#10263a", marine: "#163b50", blue: "#267c96", porcelain: "#f8f7f2", sand: "#ede8dd", champagne: "#c7a66b", ink: "#192b38", success: "#237a66", caution: "#a5662d" }
    const miss = Object.entries(CONTRACT).filter(([k, v]) => !new RegExp(`--vip-${k}:\\s*${v};`, "i").test(css) || !new RegExp(`--color-vip-${k}:\\s*var\\(--vip-${k}\\)`).test(css))
    check("Z01 POSITIVE the nine contract colours are tokens (--vip-* on :root, --color-vip-* in @theme) and the display serif is --font-display, loaded by next/font in the root layout",
      miss.length === 0 && /--font-display:\s*var\(--font-newsreader\)/.test(css) && /Newsreader\(/.test(layout) && /\$\{newsreader\.variable\}/.test(layout), { miss: miss.map(([k]) => k) })
  }

  console.log(`\n${passed} passed, ${failed} failed${fails.length ? ` — ${fails.join(" | ")}` : ""}`)
  console.log(failed === 0 ? "WAVE159_ZC_PASS" : "WAVE159_ZC_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_ZC_FAIL"); process.exit(1) })
