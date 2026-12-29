#!/usr/bin/env tsx
/**
 * scripts/wave159-r1-fq13-guard.ts — test:wave159-r1-fq13 · WAVE 159 · ROUND QZ · FIX LANE R1 (snapshots FQ1 + FQ3, finished).
 *
 * The reviewer (round QZ, scores S1 and S2) scored the Command Center for the owner, an office broker, a team lead and an agent,
 * the agent's home, the buyer portal's properties page and the seller portal. Every CORRECTNESS fix gets a NEGATIVE here (red on
 * the base tree) and a POSITIVE CONTROL proving the finder still recognizes the defect:
 *   R1  "Who may decide": a team lead / office broker the judge admits for their OWN team or office read "May not" and "You may
 *       not decide this" — lib/kernel/approval-authority.ts DecisionCandidate.within, rendered by exceptions-first-panel.tsx
 *       mayBadge / youLine. Whom the whole question goes to is unchanged.
 *   R2  The one-click AI ISA grant was offered to an office broker whose routine reach is one office, for a grant that covers
 *       every client of the brokerage — machineGrantSignerPermitted (the offer and the record door ask the same question).
 *   R3  The "Handled automatically" area line named the category's checker ("checked by Deal Coordinator") while the hero named
 *       the manager assigned to the same item — areaLine names the assigned manager.
 *   R4  The executive standup printed the raw impact band ("medium") on an SLA-breached approval — execMoveChip.
 *   R5  An owner's empty tenant read "All clear — Nothing needs you right now" at 3 of 15 setup steps — the setup leads the hero.
 *   R6  A team lead's hero read "All clear" above areas nobody checked for the team — "N clear · M not checked for your team".
 *   R7  A scoped seat's policy-decisions card said the ledger "came back clean" — it says what was not checked.
 *   R8  The review rail was headed "Waiting on a broker" above "… is yours to decide" — "Decisions for you", one decider named.
 *   R9  The acting-as log printed "No one assumed …" when the read was refused — a refused read is said.
 *   R10 The agent's Today's focus said "nothing stuck or overdue" beside "1 Tasks overdue", and "0 Deals at risk" beside a deal
 *       at health 67 — the stuck metrics answer the stuck question, and at-risk is counted by the one health band.
 *   R11 The AI-off reason printed twice in engineer words — plainAiOffLine; "Task requires attention" — taskDueWords; the
 *       invented market pulse ("Review your active pipeline…"); the approvals banner beside the brief that already lists them.
 *   R12 Buyer portal: a $758,000 home badged "77% match" / crowned "Best fit for you" under a $640,000 budget — homeFitForBuyer
 *       withholds the score outside the buyer's own criteria; a home with no photo was a grey box — a titled cover.
 *   R13 POST /api/portal/escalate admitted anyone ("allow unauthenticated too") and queued an AI callback for any contactId the
 *       body named — it is gated by requireContactAccess on the session.
 *   R14 Seller portal: "0 views · 0 showings · 0 inquiries" from a rollup nobody wrote, beside "buyers are seeing it" — a count
 *       nobody took says "Not measured"; quick links to empty pages only when there is something there.
 *
 * Driven through the REAL functions and components over the in-memory database (scripts/in-memory-supabase.ts) and
 * react-dom/server. Seams (registerHooks, before any product module loads): server-only, next/*, the supabase clients (the
 * in-memory client; auth.getUser answers the seat of each call), the model router, every dispatcher, the kernel event emitter,
 * the approvals aggregator, the callback-task writer (counted), every server-action module (inert stubs). SIMULATED: no live
 * database, no row security, no CHECK / FK, no provider, no send.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-r1-fq13-guard.ts
 * Red at base:  W159R1FQ13_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-r1-fq13-guard.ts
 * Result:       WAVE159_R1FQ13_PASS | WAVE159_R1FQ13_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159R1FQ13_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
const VERBOSE = process.env.W159R1FQ13_VERBOSE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${VERBOSE && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__R1 = { mem: null as MemClient | null, seat: null as string | null, React: null as any, calls: { model: 0, sends: 0, emit: 0, lifecycle: 0, callbacks: 0 } }
const F = G.__R1
/** The in-memory client as the SEAT of this call sees it: auth.getUser answers the seat. */
F.client = () => {
  const m = F.mem as MemClient
  const c: any = Object.create(m)
  const seat = F.seat as string | null
  const email = seat ? ((m.tables.users ?? []).find((u: Row) => u.id === seat)?.email ?? `${seat.slice(0, 4)}@staff.example.test`) : null
  c.auth = { getUser: async () => ({ data: { user: seat ? { id: seat, email, user_metadata: {}, app_metadata: {} } : null }, error: seat ? null : { message: "no session" } }) }
  c.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modeled (refused, not faked)`, code: "42883" } })
  return c
}
G.fetch = async () => { throw new Error("network blocked by the guard") }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__R1"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.client() }; export async function createServerClient(){ return ${S}.client() }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.client() }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }; export async function generateObjectRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }; export async function streamTextRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.calls.model++; return { data: null } }; export async function generateAIText(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.calls.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${S}.calls.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${S}.calls.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${S}.calls.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${S}.calls.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${S}.calls.lifecycle++; return { success: true } }`,
  "lib/kernel/approval-queue-aggregator.ts": `export async function pendingApprovalsForViewer(){ return { ok: true, items: [] } }`,
  "lib/ai-isa/callback-task.ts": `export async function createCallbackTask(){ ${S}.calls.callbacks++; return { ok: true, taskId: 'cb-' + ${S}.calls.callbacks } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/server": "export class NextResponse { static json(body, init){ return { status: init?.status ?? 200, body, json: async () => body } } static redirect(u){ return { status: 307, body: null, location: String(u) } } static next(){ return { status: 200, body: null } } }; export class NextRequest {}; export function after(){}; export function userAgent(){ return {} }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect (fixture) ' + u) }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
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
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const src = (p: string, blank = false) => { const f = join(ROOT, p); const s = existsSync(f) ? stripComments(readFileSync(f, "utf8")) : ""; return blank ? blankStrings(s) : s }

// ── the world: tenant A (two offices, two teams), tenant B, one buyer contact ────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = { OWN: id("a", 1), BRK1: id("a", 2), BADM2: id("a", 3), LEAD1: id("a", 4), LEAD2: id("a", 5), AG1: id("a", 6), AG2: id("a", 7), CO1: id("a", 9), OWNB: id("b", 1), CU1: id("d", 1) }
const A = { L1: id("c", 1), L2: id("c", 2), AG1: id("c", 3), AG2: id("c", 4), BRK1: id("c", 6) }
const C1 = id("e", 1)
const NAME: Record<string, [string, string]> = {
  [U.OWN]: ["Olive", "Owner"], [U.BRK1]: ["Marcus", "Ellery"], [U.BADM2]: ["Sam", "Okafor"], [U.LEAD1]: ["Lena", "Shore"], [U.LEAD2]: ["Darius", "Kemp"],
  [U.AG1]: ["Ava", "Reed"], [U.AG2]: ["Mina", "Sorensen"], [U.CO1]: ["Cora", "Lin"], [U.OWNB]: ["Bo", "Other"], [U.CU1]: ["Dana", "Buyer"],
}
const today = new Date().toISOString().split("T")[0]
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().split("T")[0]

function fresh(extra: Record<string, Row[]> = {}): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, team_role: null, first_name: NAME[uid][0], last_name: NAME[uid][1], email: `${uid.slice(0, 4)}@staff.example.test`, status: "active", deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true, coverage_until: null, covering_agent_id: null })
  const mem = (n: number, b: string, user_id: string, scope_kind: string, location_id: string | null, team_id: string | null, role: string | null = null): Row =>
    ({ id: id("9", n), brokerage_id: b, user_id, scope_kind, location_id, team_id, role, access_level: scope_kind === "tenant" && !role ? "leadership" : "member", revoked_at: null, permissions: {} })
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Larkhaven Realty", ai_isa_system_user_id: null, billing_metadata: {} }, { id: BB, plan_tier: "multi_location", name: "Birch Homes", ai_isa_system_user_id: null, billing_metadata: {} }],
    brokerage_settings: [],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", name: "Harbor Office", managing_broker_user_id: null },
      { id: LA2, brokerage_id: BA, status: "active", name: "Cedar Hills office", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEAD1, deleted_at: null, name: "Coastline Collective" },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEAD2, deleted_at: null, name: "Ridge Team" },
    ],
    users: [
      usr(U.OWN, BA, "broker_owner"), usr(U.BRK1, BA, "broker", LA1), usr(U.BADM2, BA, "broker_admin", LA2),
      usr(U.LEAD1, BA, "team_lead", LA1, TA1), usr(U.LEAD2, BA, "team_lead", LA2, TA2),
      usr(U.AG1, BA, "agent", LA1, TA1), usr(U.AG2, BA, "agent", LA2, TA2), usr(U.CO1, BA, "compliance_officer"),
      usr(U.OWNB, BB, "broker_owner"), { ...usr(U.CU1, BA, "contact"), email: "dana.buyer@client.example.test" },
    ],
    organization_members: [
      mem(1, BA, U.OWN, "tenant", null, null), mem(2, BA, U.BRK1, "location", LA1, null), mem(3, BA, U.BADM2, "location", LA2, null),
      mem(4, BA, U.LEAD1, "team", LA1, TA1), mem(5, BA, U.LEAD2, "team", LA2, TA2), mem(6, BA, U.AG1, "team", LA1, TA1, "agent"), mem(7, BA, U.AG2, "team", LA2, TA2, "agent"),
      mem(9, BA, U.CO1, "location", LA1, null, "compliance_officer"), mem(12, BB, U.OWNB, "tenant", null, null),
    ],
    agents: [ag(A.L1, U.LEAD1, BA, TA1, LA1), ag(A.L2, U.LEAD2, BA, TA2, LA2), ag(A.AG1, U.AG1, BA, TA1, LA1), ag(A.AG2, U.AG2, BA, TA2, LA2), ag(A.BRK1, U.BRK1, BA, null, LA1)],
    contacts: [{ id: C1, contact_id: id("e", 2), brokerage_id: BA, contact_user_id: U.CU1, email: "dana.buyer@client.example.test", first_name: "Dana", last_name: "Buyer", agent_id: A.AG1, phone: "+15550101004" }],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [], transactions: [], leads: [], agent_client_messages: [],
    agent_action_ledger: [], action_ledger: [], notifications: [], lifecycle_events: [], managed_agents: [], impersonation_sessions: [], agent_vacation_coverage: [],
    portal_contact_invites: [], tasks: [], ai_daily_briefings: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true }) as any
  F.mem = m
  for (const k of Object.keys(F.calls)) F.calls[k] = 0
  return m as MemClient
}
async function as<R>(seat: string | null, f: () => Promise<R>): Promise<{ r: any; threw: string | null }> {
  F.seat = seat
  const e = console.error, w = console.warn, l = console.log, i = console.info
  if (!VERBOSE) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x).slice(0, 300) } }
  finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
/** Visible text: tags (and so their attributes — a tooltip is not visible text) removed, entities decoded. */
const plainText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()

async function main() {
  console.log(`\nwave159-r1-fq13-guard — command centers, agent home, buyer and seller portals (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  F.React = React; G.React = React
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `<render-threw>${String((x as Error)?.message ?? x).slice(0, 200)}</render-threw>` } finally { console.error = e } }
  const h = React.createElement

  const AUTH = await load("lib/kernel/approval-authority.ts")
  const EXC = await load("lib/kernel/exceptions-first.ts")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
  const PD = await load("app/dashboard/admin/command-center/policy-decisions-panel.tsx")
  const AAL = await load("app/dashboard/admin/command-center/acting-as-log.tsx")
  const CS = await load("lib/onboarding/critical-setup.ts")
  check("the authority kernel, the exceptions panel, the board, the policy and acting-as cards and the setup registry load",
    !AUTH.__err && !EXC.__err && !EF.__err && !CC.__err && !PD.__err && !AAL.__err && !CS.__err,
    { AUTH: AUTH.__err, EXC: EXC.__err, EF: EF.__err, CC: CC.__err, PD: PD.__err, AAL: AAL.__err, CS: CS.__err })
  const NOW = new Date("2026-12-16T00:00:00Z")
  const compose = fn(EXC, "composeExceptionsFirst"), ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const CATS: Record<string, { teamNarrowable?: boolean }> = EXC.EXCEPTION_CATEGORIES ?? {}
  const counted = (total: number) => ({ status: "counted", total, windowStart: "2026-12-15T00:00:00.000Z", windowEnd: "2026-12-16T00:00:00.000Z", windowSource: "default_24h", denominator: "agent_action_ledger rows", buckets: [], unbucketed: 0, blindSpots: [] })
  const allPublished = Object.fromEntries(ORDER.map((k) => [k, { status: "published", items: [] }]))
  const PanelEF = fn(EF, "ExceptionsFirstPanel")
  const panelText = (view: any, extra: Record<string, unknown> = {}) => (PanelEF && view ? plainText(render(h(PanelEF, { view, shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...extra }))) : "")

  // ═══ R1 — the inspector: "May decide · within their scope" ══════════════════════════════════════════════════════════════
  section("R1 · \"Who may decide\" admits a team lead and an office broker for their OWN team or office — never \"May not\" beside a rule that names them")
  {
    const inspect = fn(AUTH, "inspectDecisionAuthority")
    const insp = async (seat: string) => { fresh(); return inspect ? (await as(seat, () => inspect(F.client(), { userId: seat, brokerageId: BA }, { domain: "routine_message" }))).r as any : null }
    const Panel = fn(EF, "AuthorityInspectorPanel")
    const shown = (g: any) => (Panel && g?.ok ? plainText(render(h(Panel, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general: g, protectedAct: null, refusal: null } }))) : "")
    const lead = await insp(U.LEAD1), brk = await insp(U.BRK1), own = await insp(U.OWN)
    const leadText = shown(lead), brkText = shown(brk), ownText = shown(own)
    check("R1 POSITIVE CONTROL the owner may decide the whole question and reads \"You may decide this —\" (the finder reads the you-line)",
      own?.ok === true && own.you?.may === true && /You may decide this —/.test(ownText), { you: own?.you, text: ownText.slice(0, 200) })
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K4; the review, office broker: two labelled cases). Whom to ask
    // about the rest is said in its own row now — "Rest of the brokerage: It would go to Olive Owner (owner) — ask them about anything
    // outside …" — not as a second sentence of "You". The rule held here is unchanged: where they DO decide, whom to ask about the
    // rest, and never "You may not decide this".
    const askedAboutRest = /Ask Olive Owner[^.]*? about the rest of the brokerage/.test(leadText) || (/Rest of the brokerage/.test(leadText) && /It would go to Olive Owner[^.]*? — ask them about anything outside /.test(leadText))
    check("R1 NEGATIVE the Coastline Collective team lead is told where they DO decide (\"You may decide this for …\") and whom to ask about the rest — never \"You may not decide this\"",
      lead?.ok === true && lead.you?.may === false && !!lead.you?.within && /You may decide this for /.test(leadText) && askedAboutRest && !/You may not decide this/.test(leadText),
      { you: lead?.you, askWho: lead?.askWho, text: leadText.slice(0, 400) })
    check("R1 NEGATIVE the Harbor office broker likewise (\"You may decide this for clients in your office\") and their own row badge reads \"May decide · …\", never \"May not\"",
      brk?.ok === true && brk.you?.may === false && /You may decide this for /.test(brkText) && /May decide · /.test(brkText) && !/You may not decide this/.test(brkText),
      { you: brk?.you, text: brkText.slice(0, 500) })
    check("R1 POSITIVE the whole question still goes to the owner for both — the within answer widens nobody's whole-brokerage reach",
      /Olive Owner/.test(String(lead?.askWho)) && /Olive Owner/.test(String(brk?.askWho)) && lead?.you?.may === false && brk?.you?.may === false, { lead: lead?.askWho, brk: brk?.askWho })
  }

  // ═══ R2 — the grant offer asks the record door's question ═══════════════════════════════════════════════════════════════
  section("R2 · the one-click AI ISA grant (it covers every client of the brokerage) is offered only to a seat whose routine reach is the whole brokerage")
  {
    const ctlFor = fn(AUTH, "loadAuthorityControls")
    const ctl = async (seat: string) => { fresh(); return ctlFor ? (await as(seat, () => ctlFor(F.client(), { userId: seat, brokerageId: BA }))).r as any : null }
    const own = await ctl(U.OWN), brk = await ctl(U.BRK1)
    check("R2 POSITIVE CONTROL the owner may sign the grant (the finder sees an offer it judges)", own?.ok !== false && own?.maySignGrants === true, { ok: own?.ok, may: own?.maySignGrants, reason: own?.reason })
    check("R2 NEGATIVE the Harbor office broker (routine reach: one office) is NOT offered a grant that covers the whole brokerage",
      !!brk && brk.ok !== false && brk.maySignGrants === false, { ok: brk?.ok, may: brk?.maySignGrants, reason: brk?.reason })
    const signer = fn(AUTH, "machineGrantSignerPermitted")
    fresh()
    const why = signer ? (await as(U.BRK1, () => signer(F.client(), BA, U.BRK1))).r as any : null
    check("R2 POSITIVE the refusal says why in words (a standing grant covers every client of the brokerage)", why?.ok === false && /covers every client of the brokerage/.test(String(why.reason)), why ?? absent("machineGrantSignerPermitted"))
    const door = src("app/actions/command-center.ts", true)
    const asksSame = (s: string) => /machineGrantSignerPermitted\(/.test(s)
    check("R2 POSITIVE the record door (recordMachineGrantAction) asks the same question", asksSame(door))
    check("R2 positive control: the door scan fails a door that asks only the seat", !asksSame(door.replace(/machineGrantSignerPermitted\(/g, "standingPolicySignerPermitted(")))
  }

  // ═══ R3 / R5 / R6 — the hero and its area lines ═════════════════════════════════════════════════════════════════════════
  section("R3 · the area line names the manager the hero names · R5 · unfinished setup leads, never \"All clear\" · R6 · a team's unchecked areas are never \"clear\"")
  {
    const item = { key: "human_intervention:dana", category: "human_intervention", severity: "high", title: "Reply to Dana's question about the inspection", why: "A client asked and nobody answered.", count: 1, exposureCents: null, oldestAt: "2026-12-14T00:00:00.000Z", evidence: { table: "agent_client_messages", filter: "status=pending", count: 1, via: "Command Center clientDecisions" }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, managers: ["campaign_orchestrator"] }
    const v = compose ? compose({ scope: "brokerage", activity: counted(7), readings: { ...allPublished, human_intervention: { status: "published", items: [item] } } }) : null
    const t = panelText(v)
    const line = (t.match(/Decisions needing a person: 1 above · [^·]*?(?= [A-Z][a-z]+ [a-z]+:| Campaign overspend| Agent capacity|$)/) ?? [""])[0]
    check("R3 POSITIVE CONTROL the hero names the manager assigned to the item (Campaign Orchestrator), not the category's checker",
      /Campaign Orchestrator/.test(t), t.slice(0, 300))
    check("R3 NEGATIVE the \"Handled automatically\" area line names the SAME manager (\"assigned to Campaign Orchestrator\") — never \"checked by Deal Coordinator\" for that item",
      /Decisions needing a person: 1 above · assigned to Campaign Orchestrator/.test(t) && !/Decisions needing a person: 1 above · checked by Deal Coordinator/.test(t), line || t.slice(t.indexOf("Decisions needing a person"), t.indexOf("Decisions needing a person") + 160))

    const clear = compose ? compose({ scope: "brokerage", activity: counted(0), readings: allPublished }) : null
    const setup = { done: 3, total: 15, next: { title: "Add the markets you work", why: "New leads stop arriving until a market is set.", href: "/dashboard/settings/lead-markets", label: "Open lead markets" } }
    const noSetup = panelText(clear)
    const withSetup = panelText(clear, { setup })
    check("R5 POSITIVE CONTROL with setup finished (no setup given) the empty tenant's hero reads \"Nothing needs you right now\" — the finder sees the words it judges",
      /Nothing needs you right now/.test(noSetup), noSetup.slice(0, 200))
    check("R5 NEGATIVE at 3 of 15 setup steps the hero leads with \"Finish setup — 3 of 15 done\" and the next step's button — never \"All clear\" / \"Nothing needs you right now\"",
      /Finish setup — 3 of 15 done/.test(withSetup) && /Next: Add the markets you work\./.test(withSetup) && /Open lead markets/.test(withSetup) && !/All clear/i.test(withSetup) && !/Nothing needs you right now/.test(withSetup),
      withSetup.slice(0, 400))
    const lead = fn(EF, "setupLeadFor"), readiness = fn(CS, "composeSetupReadiness") && fn(CS, "emptyCriticalSetupFacts") ? CS.composeSetupReadiness({ role: "brokerage_admin", facts: CS.emptyCriticalSetupFacts("brokerage") }) : null
    const sl = lead && readiness ? lead(readiness) : null
    check("R5 POSITIVE the hero's numbers are the checklist's own (setupLeadFor over composeSetupReadiness): done, total and the next step's title",
      !!sl && sl.done === readiness.configuredItems && sl.total === readiness.totalItems && sl.next?.title === readiness.nextGap?.title, sl ?? absent("setupLeadFor"))
    const page = src("app/dashboard/admin/command-center/page.tsx", true)
    const wired = (s: string) => /setup=\{setupLead\}/.test(s) && /setupLeadFor\(setupReadiness\)/.test(s) && /if \(brokerageId && !isSuperadmin && tenantPrincipalView\)/.test(s)
    check("R5 POSITIVE the page hands the hero the setup only for the tenant's principal (seesTenantSetupChecklist), from the same readiness", wired(page))
    check("R5 positive control: the wiring scan fails a page that drops the setup", !wired(page.replace("setup={setupLead}", "")))

    const teamView = compose ? compose({ scope: "team", activity: counted(0), readings: Object.fromEntries(ORDER.map((k) => [k, CATS[k]?.teamNarrowable ? { status: "published", items: [] } : { status: "withheld", reason: "covers the whole brokerage" }])) }) : null
    const withheldN = teamView ? teamView.categories.filter((c: any) => c.status === "withheld").length : 0
    const teamHero = panelText(teamView, { shape: "team", scopeLabel: "Coastline Collective team" })
    check("R6 NEGATIVE the team lead's hero with " + withheldN + " areas not checked for the team never says \"All clear\" — it says how many were checked and how many were not",
      withheldN > 0 && !/All clear/i.test(teamHero) && new RegExp(`\\d+ clear · ${withheldN} not checked for your team`, "i").test(teamHero), teamHero.slice(0, 300))
    check("R6 POSITIVE CONTROL a view where every area was checked does say \"All clear\"", /All clear/i.test(noSetup), noSetup.slice(0, 120))
  }

  // ═══ R4 — the executive standup's chip ══════════════════════════════════════════════════════════════════════════════════
  section("R4 · an SLA-breached approval reads \"Overdue — act today\" in the standup, never the stored band (\"medium\")")
  {
    const plan = { headline: "Two moves this week.", totalKnownImpactCents: 0, moves: [
      { rank: 1, kind: "approval_backlog", title: "Clear Campaign Orchestrator's 2 overdue approvals", managerLabel: "Campaign Orchestrator", manager: "campaign_orchestrator", why: "2 proposals have breached SLA.", impactBand: "medium", urgency: 90, estimatedImpactCents: null, needsHuman: true, entityId: null },
      { rank: 2, kind: "stale_lead", title: "Call back three warm sellers", managerLabel: "Lead Manager", manager: "lead_manager", why: "They asked this week.", impactBand: "medium", urgency: 50, estimatedImpactCents: null, needsHuman: false, entityId: null },
    ] } as any
    plan.oneAsk = plan.moves[0]
    const data = {
      summary: { activeSessions: 0, idleSessions: 0, erroredSessions: 0, pendingApprovals: 0, breachedApprovals: 0, totalSessions: 0 },
      managerBreakdown: [], sessions: [], pendingActions: [], clientDecisions: [], dialBatches: [], managerTalk: [], managerActivity: [], weeklyPnl: [], cronOwners: [], standup: [],
      weeklyExecPlan: plan, exceptionsFirst: null, deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null,
      skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null,
    }
    const Client = fn(CC, "CommandCenterClient")
    const t = Client ? plainText(render(h(Client, { data, scope: "brokerage", scopeLabel: "Whole brokerage", handled: null }))) : ""
    check("R4 POSITIVE CONTROL the finder reads the chip after a move's reason in a specimen", /are overdue\. (medium|high|low)\b/.test(plainText("<p>2 proposals are overdue.</p><span>medium</span>")) && /breached SLA/.test(plainText("<p>2 proposals have breached SLA.</p>")))
    // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review: "breached SLA" is jargon): the move's reason is shown in the page's
    // word ("2 proposals are overdue", command-center-client.tsx plainMoveWhy). The rule is unchanged — the chip after it reads
    // "Overdue — act today", never the bare band — and the old words must not reach the page.
    check("R4 NEGATIVE the breached approval's chip reads \"Overdue — act today\", the other move's \"Medium impact\" — never the bare band",
      /2 proposals are overdue\. Overdue — act today/.test(t) && /They asked this week\. Medium impact/.test(t) && !/are overdue\. (medium|high|low)\b/.test(t) && !/breached SLA/.test(t), t.slice(t.indexOf("Clear Campaign"), t.indexOf("Clear Campaign") + 260))
  }

  // ═══ R7 / R8 / R9 — scoped empties, the review rail, a refused read ═════════════════════════════════════════════════════
  section("R7 · a scoped seat's policy card never says the ledger came back clean · R8 · the review rail names one decider · R9 · a refused read is said")
  {
    const Policy = fn(PD, "PolicyDecisionsPanel")
    const scoped = Policy ? plainText(render(h(Policy, { groups: [], whole: false }))) : ""
    check("R7 POSITIVE CONTROL the finder recognizes the base sentence", /came back clean/.test("everything the kernel judged recently came back clean."))
    check("R7 NEGATIVE a team or office view's empty policy card says what was not checked here — never \"came back clean\"",
      !/came back clean/.test(scoped) && /not checked here/.test(scoped), scoped.slice(0, 300))

    const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail")
    const action = { id: "act-1", queue: "agent_action", managerLabel: "Campaign Orchestrator", manager: "campaign_orchestrator", title: "Spring listing campaign", rationale: "Ready to send.", slaLevel: "breached", createdAt: "2026-12-14T00:00:00.000Z" } as any
    const review = railFor ? railFor({ actions: [action], userType: "team_lead", isPlatform: false }) : null
    const railText = Rail && review ? plainText(render(h(Rail, { authority: review.authority, initial: review.actions }))) : ""
    check("R8 POSITIVE CONTROL the finder recognizes the old heading in a specimen", /Waiting on a broker/.test(plainText("<h2>Waiting on a broker</h2>")))
    check("R8 NEGATIVE the team lead's rail is \"Decisions for you\" with \"Waiting on you: 0\" and \"Waiting on someone else: 1\" — never \"Waiting on a broker\"",
      review?.authority?.mode === "review" && /Decisions for you/.test(railText) && /Waiting on you: 0/.test(railText) && /Waiting on someone else: 1/.test(railText) && !/Waiting on a broker/.test(railText),
      railText.slice(0, 400))
    const other = railFor ? railFor({ actions: [action], userType: "tc", isPlatform: false }) : null
    check("R8 NEGATIVE a coordinator's line (no line of its own) says a card arrives when one is theirs — never \"A broker or the brokerage owner decides it\"",
      !!other && /appears here as a card/.test(other.authority.line) && !/A broker or the brokerage owner decides it/.test(other.authority.line), other?.authority?.line)

    const Log = fn(AAL, "ActingAsLog")
    const refused = Log ? plainText(render(h(Log, { rows: [], refused: true }))) : ""
    const none = Log ? plainText(render(h(Log, { rows: [] }))) : ""
    check("R9 POSITIVE CONTROL an empty read says no one did (the finder sees the \"no one\" sentence)", /no one/i.test(none), none)
    check("R9 NEGATIVE a refused acting-as read says it could not be read — never \"no one\"", /could not be read/.test(refused) && !/no one/i.test(refused), refused)
  }

  // ═══ R10 / R11 — the agent's home ═══════════════════════════════════════════════════════════════════════════════════════
  section("R10 · Today's focus: the stuck question answers with the stuck metrics, at-risk counted by the one band · R11 · one AI-off line, due dates in words, no invented pulse, approvals once")
  {
    const BRIEFS = await load("lib/intelligence/user-type-briefs/index.ts")
    const FOCUS = await load("app/components/shell/todays-focus-card.tsx")
    check("the brief orchestrator and Today's focus load", !BRIEFS.__err && !FOCUS.__err, { BRIEFS: BRIEFS.__err, FOCUS: FOCUS.__err })
    const gen = fn(BRIEFS, "generateUserTypeBrief"), Card = fn(FOCUS, "TodaysFocusCard")
    const brief = async (tasksOverdue: number, health: number) => {
      fresh({
        ai_daily_briefings: [{ id: id("f", 1), user_id: U.AG1, brokerage_id: BA, briefing_date: today, summary: "Two tasks and one deal today.", top_priority_actions: [{ priority: "high", action: "Send the inspection report to the Reeds", context: "Overdue — was due Dec 14" }], hot_leads: [], tasks_overdue: tasksOverdue, deals_at_risk: [], market_pulse: "", generated_at: `${today}T08:00:00.000Z` }],
        transactions: [{ id: id("f", 2), brokerage_id: BA, agent_id: A.AG1, status: "under_contract", health_score: health, deal_name: "157 Tidewater Drive" }],
      })
      return gen ? (await as(U.AG1, () => gen({ userType: "agent", userId: U.AG1, brokerageId: BA }))).r as any : null
    }
    const stuckOf = (b: any) => {
      const html = Card && b ? render(h(Card, { brief: b })) : ""
      return plainText((html.match(/<section[^>]*data-outcome-lens="stuck"[^>]*>([\s\S]*?)<\/section>/) ?? ["", ""])[1])
    }
    const bad = await brief(1, 67), good = await brief(0, 85)
    const badStuck = stuckOf(bad), goodStuck = stuckOf(good)
    const metric = (b: any, label: string) => (b?.metrics ?? []).find((m: any) => m.label === label)?.value
    // PIN MOVED (wave 159 round QZ pass 8, lane VF): the stuck question's empty sentence is shorter — "Nothing in today's brief is
    // reported as stuck or overdue" → "Nothing stuck or overdue". Same control, same NEGATIVE below, on the new words.
    check("R10 POSITIVE CONTROL with nothing overdue and a healthy deal, the stuck question says nothing is stuck (the finder sees the sentence)",
      /Nothing stuck or overdue/.test(goodStuck), goodStuck)
    // PIN MOVED (wave 159 round QZ pass 6, lane TA): a count of 1 takes the singular ("1 Task overdue", "1 Deal at risk" — it read
    // "1 Deals at risk"). Same rule: the count is shown beside the stuck question, never "nothing stuck" next to it.
    check("R10 NEGATIVE with 1 task overdue the stuck question shows \"1 Task overdue\" — never \"Nothing … stuck or overdue\" beside it",
      /1 Task overdue/.test(badStuck) && !/Nothing stuck or overdue/.test(badStuck), { stuck: badStuck, metrics: bad?.metrics })
    check("R10 NEGATIVE a deal in escrow at health 67 is counted: \"Deals at risk\" is 1 (the ring's \"At Risk\" band, shown \"1 Deal at risk\") — never 0 from the AI briefing's own list",
      metric(bad, "Deals at risk") === 1 && /1 Deal at risk/.test(badStuck) && metric(good, "Deals at risk") === 0, { bad: metric(bad, "Deals at risk"), good: metric(good, "Deals at risk") })
    const BAND = await load("lib/transactions/transaction-status.ts") // the band was folded here from lib/transactions/deal-health-band.ts (wave 159 round QZ)
    check("R10 POSITIVE the one band: 67 at risk, 45 critical, 85 healthy, no score unknown (never counted)",
      fn(BAND, "dealHealthBand") ? BAND.dealHealthBand(67) === "at_risk" && BAND.dealHealthBand(45) === "critical" && BAND.dealHealthBand(85) === "healthy" && BAND.dealHealthBand(null) === "unknown" && BAND.dealNeedsAttention(null) === false : false, absent("dealHealthBand"))

    const AIE = await load("lib/ai/ai-error.ts")
    const off = fn(AIE, "plainAiOffLine")
    const infra = off ? off("AI is not configured — the AI gateway API key is missing or invalid") : null
    // Pin moved (wave 159 Dec 22): the wording is now the ONE aiOffNotice sentence; the rule — plain words, never "API key" —
    // is unchanged, and "right now" (a passing outage) must not come back.
    check("R11 NEGATIVE an infrastructure reason is said once in plain words (\"AI planning is turned off for your brokerage…\") — never \"API key\" to an agent",
      typeof infra === "string" && /AI planning is turned off for your brokerage/.test(infra) && !/api key|gateway|right now/i.test(infra), infra ?? absent("plainAiOffLine"))
    check("R11 POSITIVE CONTROL a content error is not rewritten (null: it is shown as given)", !!off && off("The model returned an empty plan") === null)
    const agentPage = src("app/dashboard/agent/page.tsx", true)
    const saysOnce = (s: string) => /plainAiOffLine\(gameplan\.ai_unavailable_reason\)/.test(s)
    check("R11 POSITIVE the gameplan's note omits a reason the Weekly Plan already said (plainAiOffLine)", saysOnce(agentPage))
    const DBG = await load("lib/intelligence/daily-briefing-generator.ts")
    const due = fn(DBG, "taskDueWords")
    check("R11 NEGATIVE a task with no description says when it is due — \"Overdue — was due Dec 14\" / \"Due Dec 17\" / \"No due date set\"",
      !!due && due("2026-12-14", "2026-12-16") === "Overdue — was due Dec 14" && due("2026-12-17", "2026-12-16") === "Due Dec 17" && due(null, "2026-12-16") === "No due date set", absent("taskDueWords"))
    const gen2 = src("lib/intelligence/daily-briefing-generator.ts")
    check("R11 NEGATIVE the briefing's fallback says nothing generic: no \"Task requires attention\", no invented market pulse",
      gen2.length > 1000 && !/Task requires attention/.test(gen2) && !/Review your active pipeline for opportunities/.test(gen2))
    check("R11 positive control: the scan sees the invented pulse in a specimen", /Review your active pipeline for opportunities/.test(`market_pulse: "Review your active pipeline for opportunities."`))
    const once = (s: string) => /\{!userTypeBrief && <ApprovalsBanner \/>\}/.test(s)
    check("R11 NEGATIVE the approvals banner shows only when Today's focus (which lists the approvals) is absent", once(agentPage))
    check("R11 positive control: the scan fails an unconditional banner", !once(agentPage.replace("{!userTypeBrief && <ApprovalsBanner />}", "<ApprovalsBanner />")))
  }

  // ═══ R12 — the buyer's homes against the buyer's own criteria ═══════════════════════════════════════════════════════════
  section("R12 · the buyer portal never calls a home outside the buyer's own budget or areas a fit · a home with no photo is a titled cover")
  {
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const TMP = await load("app/portal/[contactId]/components/TopMatchesPanel.tsx")
    const CMP = await load("app/portal/[contactId]/properties/CompareHomesCard.tsx")
    check("the portal facts, Top Matches and the comparison load", !PF.__err && !TMP.__err && !CMP.__err, { PF: PF.__err, TMP: TMP.__err, CMP: CMP.__err })
    const criteriaOf = fn(PF, "buyerCriteria")
    const criteria = criteriaOf ? criteriaOf({ smartSearches: [{ is_active: true, min_price: 450000, max_price: 640000, cities: ["Port Wren", "Alder Bay"] }] }) : { minPrice: 450000, maxPrice: 640000, budgetSource: "From your saved search", areas: ["Port Wren", "Alder Bay"], areasSource: "From your saved search" }
    const fit = fn(PF, "homeFitForBuyer")
    const over = fit ? fit({ price: 758000, city: "Cedar Hills", score: 77 }, criteria) : null
    const inside = fit ? fit({ price: 610000, city: "Port Wren", score: 70 }, criteria) : null
    check("R12 NEGATIVE a $758,000 home in Cedar Hills under a $640,000 budget for Port Wren / Alder Bay: \"Over your budget by $118k\", \"Outside your areas\", no score shown",
      !!over && over.score === null && over.notes.includes("Over your budget by $118k") && over.notes.includes("Outside your areas"), over ?? absent("homeFitForBuyer"))
    // Pass 12 rescore 3: with MORE than one saved search the ceiling is the union's top, which may be another town's search —
    // the note names its yardstick. The single-search check above is the positive control: one search IS the buyer's budget.
    const two = criteriaOf ? criteriaOf({ smartSearches: [
      { is_active: true, alert_name: "Waterfront watch", max_price: 640000, cities: ["Larkhaven Beach"] },
      { is_active: true, alert_name: "Port Wren 3-bed under $560k", max_price: 560000, cities: ["Port Wren"] }] }) : null
    const lantern = fit && two ? fit({ price: 758000, city: "Port Wren", score: 77 }, two) : null
    const elsewhere = fit && two ? fit({ price: 758000, city: "Alder Bay", score: 77 }, two) : null
    check("R12 NEGATIVE (red at base) a $758,000 Port Wren home under two saved searches is measured against the search naming Port Wren — \"$198k over “Port Wren 3-bed under $560k”\", never \"Over your budget by $118k\" (the $640k search covers Larkhaven Beach only)",
      !!lantern && lantern.score === null && lantern.notes.includes("$198k over “Port Wren 3-bed under $560k”") && !lantern.notes.some((n: string) => /Over your budget/.test(n)), lantern)
    check("R12 NEGATIVE a home in a town no search names, under two searches, names the ceiling it is over: \"$118k over your highest saved-search price ($640k)\"",
      !!elsewhere && elsewhere.score === null && elsewhere.notes.includes("$118k over your highest saved-search price ($640k)") && elsewhere.notes.includes("Outside your areas"), elsewhere)
    check("R12 POSITIVE CONTROL a $610,000 home in Port Wren keeps its 70 and says why it fits", !!inside && inside.score === 70 && inside.reasons.includes("In Port Wren, one of your areas"), inside)
    const brand = { name: "Larkhaven Realty", logoUrl: null, color: "#1F4E79" }
    const match = (over: boolean) => ({ id: over ? "m1" : "m2", property_id: over ? "p1" : "p2", address: over ? "41 Ridge Road" : "9 Heron Way", city: over ? "Cedar Hills" : "Port Wren", state: "CA", list_price: over ? 758000 : 610000, bedrooms: 3, bathrooms: 2, sqft: 1800, match_score: over ? 0.77 : 0.7, match_reasons: ["Close to the price you asked for", "Three bedrooms"], primary_photo_url: null, status: "active", days_on_market: 12, attribution: null })
    const TM = fn(TMP, "TopMatchesPanel")
    const tmHtml = TM ? render(h(TM, { contactId: C1, matches: [match(true), match(false)], criteria, brand })) : ""
    const cards = tmHtml.split(/(?=<div class="rounded-xl border)/).slice(1)
    const overCard = plainText(cards.find((c) => c.includes("41 Ridge Road")) ?? ""), inCard = plainText(cards.find((c) => c.includes("9 Heron Way")) ?? "")
    check("R12 POSITIVE CONTROL Top Matches badges the home inside the criteria \"70% match\" (the finder reads a badge)", /70% match/.test(inCard), inCard.slice(0, 200))
    check("R12 NEGATIVE Top Matches shows the over-budget home's notes, not \"77% match\", and drops the matcher's price reason",
      /Over your budget by \$118k/.test(overCard) && /Outside your areas/.test(overCard) && !/77% match/.test(overCard) && !/Close to the price you asked for/.test(overCard), overCard.slice(0, 300))
    const covers = [...tmHtml.matchAll(/data-home-cover="(\w+)"/g)].map((m) => m[1])
    check("R12 NEGATIVE a home with no photo is a TITLED cover — its address, the tenant's name and initials (\"LR\") — never a grey box with an icon",
      covers.length === 2 && covers.every((c) => c === "titled") && /data-tenant-initials=""[^>]*>LR</.test(tmHtml) && /data-home-cover-title="">41 Ridge Road</.test(tmHtml), { covers, initials: (tmHtml.match(/data-tenant-initials=""[^>]*>(\w+)</) ?? [])[1] })
    const CH = fn(CMP, "CompareHomesCard")
    const saved = (overHome: boolean) => [
      { id: "s1", property_address: overHome ? "41 Ridge Road" : "12 Gull Court", list_price: overHome ? 758000 : 600000, bedrooms: 3, bathrooms: 2, sqft: 1800, ai_match_score: 77, city: overHome ? "Cedar Hills" : "Port Wren" },
      { id: "s2", property_address: "9 Heron Way", list_price: 610000, bedrooms: 3, bathrooms: 2, sqft: 1700, ai_match_score: 70, city: "Port Wren" },
    ]
    const cardOf = (html: string, addr: string) => plainText(html.split(/(?=<div class="@container)/).find((c) => c.includes(`title="${addr}"`)) ?? "")
    const ctl = CH ? render(h(CH, { contactId: C1, savedHomes: saved(false), criteria })) : ""
    const bad = CH ? render(h(CH, { contactId: C1, savedHomes: saved(true), criteria })) : ""
    check("R12 POSITIVE CONTROL with both homes inside the criteria the higher fit (77) is crowned \"Best fit for you\"", /Best fit for you/.test(cardOf(ctl, "12 Gull Court")), cardOf(ctl, "12 Gull Court").slice(0, 300))
    check("R12 NEGATIVE the comparison never crowns the $758,000 home \"Best fit for you\" — it says \"Over your budget by $118k\" and shows no fit score",
      !!cardOf(bad, "41 Ridge Road") && !/Best fit for you/.test(cardOf(bad, "41 Ridge Road")) && /Over your budget by \$118k/.test(cardOf(bad, "41 Ridge Road")) && !/77\/100/.test(cardOf(bad, "41 Ridge Road")),
      cardOf(bad, "41 Ridge Road").slice(0, 300) || plainText(bad).slice(0, 300))
    const TMK = await load("lib/platform/product-brand.ts") // the tenant mark was folded here from lib/branding/tenant-mark.ts (wave 159 round QZ)
    check("R12 POSITIVE the tenant's initials are the one brand-tile rule (product-brand.ts brandTileInitials): \"Larkhaven Realty\" → LR, no name → no letter",
      fn(TMK, "tenantInitials") ? TMK.tenantInitials("Larkhaven Realty") === "LR" && TMK.tenantInitials("") === "" && TMK.tenantInitials("  ") === "" : false, absent("tenantInitials"))
  }

  // ═══ R13 — the portal's "talk to a person" door ═════════════════════════════════════════════════════════════════════════
  section("R13 · POST /api/portal/escalate admits only the contact themselves or staff of the contact's brokerage, on the session")
  {
    const ROUTE = await load("app/api/portal/escalate/route.ts")
    const post = fn(ROUTE, "POST")
    const call = async (seat: string | null) => {
      fresh()
      const x = post ? await as(seat, () => post({ json: async () => ({ contactId: C1 }) } as any)) : { r: null, threw: absent("POST") }
      return { status: x.r?.status ?? null, body: x.r?.body ?? x.threw, callbacks: F.calls.callbacks, notes: (F.mem as MemClient).tables.notifications.length }
    }
    const self = await call(U.CU1), anon = await call(null), other = await call(U.OWNB)
    check("R13 POSITIVE CONTROL the contact themselves reaches their agent: 200, one callback task queued", self.status === 200 && self.callbacks === 1, self)
    check("R13 NEGATIVE with no session the route refuses (401) and queues NO callback and rings no bell", anon.status === 401 && anon.callbacks === 0 && anon.notes === 0, anon)
    check("R13 NEGATIVE another tenant's owner is refused (403) for this contact and nothing is queued", other.status === 403 && other.callbacks === 0 && other.notes === 0, other)
  }

  // ═══ R14 — the seller's counts ══════════════════════════════════════════════════════════════════════════════════════════
  section("R14 · the seller portal never prints a count nobody took as 0, never says \"buyers are seeing it\" on it, links only to pages with something there")
  {
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const LSC = await load("app/components/portal/ListingStatsCard.tsx")
    const Stats = fn(LSC, "ListingStatsCard")
    const listing = { id: "l1", address: "120 Marsh Hawk Lane", list_price: 640000, listing_status: "active", status: "active" }
    const unmeasured = Stats ? plainText(render(h(Stats, { listing, metrics: null, contactId: C1 }))) : ""
    const measured = Stats ? plainText(render(h(Stats, { listing, metrics: { total_views: 12, showing_count: 0, inquiry_count: 0 }, contactId: C1 }))) : ""
    check("R14 POSITIVE CONTROL a measured rollup prints its counts, a measured zero included (\"12 Views\", \"0 Showings\")", /12 Views/.test(measured) && /0 Showings/.test(measured), measured.slice(0, 300))
    // PIN MOVED (wave 159 round QZ, lane YA): the counts nobody took left their tiles — a tile is where a number goes — and are
    // named together in one line ("Views, showings and inquiries are not measured for this listing yet"). The rule is unchanged:
    // each such count is SAID as not measured, and none prints as 0.
    check("R14 NEGATIVE with no rollup written each count is said as not measured — never \"0 Views\"",
      /not measured/i.test(unmeasured) && /\bviews\b/i.test(unmeasured) && /\bshowings\b/i.test(unmeasured) && /\binquiries\b/i.test(unmeasured) && !/\b0 (Views|Showings|Inquiries)\b/.test(unmeasured), unmeasured.slice(0, 300))
    const act = fn(PF, "sellerListingActivity")
    const line = act ? act({ metrics: null, daysOnMarket: 42 }).activeLine : ""
    const zero = act ? act({ metrics: { total_views: 0, showing_count: 0, inquiry_count: 0 }, daysOnMarket: 42 }).activeLine : ""
    check("R14 NEGATIVE the active listing's sentence follows the counts: not measured is said; all-zero says so with what the agent does — never \"buyers are seeing it\"",
      /not measured/.test(line) && /no buyer views, showings or inquiries have been recorded in 42 days/.test(zero) && !/buyers are seeing it/.test(line + zero), { line, zero })
    // Comment-stripped (the hrefs are template literals, so strings stay; the tombstones that name the old links are gone).
    const home = src("app/portal/[contactId]/seller-home.tsx")
    const followsCounts = (s: string) => /whatMeans: activity\.activeLine/.test(s)
    check("R14 POSITIVE the status card's sentence is the activity's (seller-home.tsx)", followsCounts(home))
    const gated = (s: string) => /\{showFeedbackLink && \(\s*<Button[^]*?\/insights`\}/.test(s) && /\{hasOffers && \(\s*<Button[^]*?\/offers`\}/.test(s)
    check("R14 NEGATIVE the quick links to showing feedback and offers appear only when there is a showing / feedback / an offer", gated(home))
    check("R14 positive control: the scan fails unconditional links", !gated(home.replace("{showFeedbackLink && (", "{(").replace("{hasOffers && (", "{(")))
  }

  console.log(`\n${failed === 0 ? "WAVE159_R1FQ13_PASS" : "WAVE159_R1FQ13_FAIL"}`)
  console.log(`${passed} passed, ${failed} failed`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log(`BLIND SPOTS: SIMULATED in-memory database (no row security, CHECK, FK or trigger); react-dom/server renders without effects or layout,
  so the responsive fixes (the float rail, wrapping, touch sizes, the portal tab centering) are NOT judged here — they are listed with
  file:line in the report; the agent brief is driven from a cached day's briefing (the model is blocked), so the AI-written path is
  not exercised; the inspector is judged for the routine-message domain's general question; the escalate route's staff branch is
  judged for another tenant's owner only (the same gate the portal pages use carries its own guards).`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
