/**
 * WAVE 159 · round QZ · lane QE — coaching that creates the missing course, knowledge from recurring questions, team help.
 *
 * GATES (directive §7):
 *   QZ19  Coaching measures the agent's bottleneck; when no adequate course exists, the arbiter AUTHORS one through the existing
 *         Academy pipeline WITH THE MANAGERS (the Recruiting Manager responsible, the domain manager's records as source material,
 *         told through the manager feed): objectives, lessons, a scenario exercise, a quiz and the Academy's pass mark; held at
 *         'pending_review' for a reviewer in the brokerage (never auto-published, never required, never CE); approved through the
 *         existing door; adopted by the waiting moments (course link, enrollment, a notice); completed only by a graded pass;
 *         awarded once by the reactor (m968's once-only lock, a fixture shim here); OUTCOME FEEDBACK — the course's measured
 *         record decides whether it keeps leading, and a weak one goes back to its reviewers.
 *   RA11  A recurring customer question → one deduped knowledge draft, ANSWERED from the tenant's verified help base when it
 *         holds a confident answer (quoted, versioned, pending review), else the agents whose own contacts asked are TASKED to
 *         write it (anonymous askers → the reviewers). A refused help-base read is never "no answer".
 *   QZ20  Team help: a team lead reads the coaching of the agents on the teams they lead (topics and progress, no client data);
 *         an agent and a team author SCOPED knowledge; a buyer saves an outside listing by link and asks to tour it.
 *   ZD3   The fixes: the course link opens a route that exists; American spelling in the touched strings; the buyer home does
 *         not call rule-ordered matches "AI picks"; the approval door is a compare-and-set that counts its rows.
 *
 * DOORS DRIVEN (real exports over scripts/in-memory-supabase.ts): routeTeachableMoment, recordMomentFeedback,
 * listMyCoachingMoments, runAgentCoaching, listTeamCoachingMoments (lib/kernel/agent-coaching.ts); approveLearningModuleAction,
 * rejectLearningModuleAction (app/actions/learning-modules-approvals.ts); submitModuleQuiz (app/actions/academy-learning.ts);
 * awardLifecycleMilestones (lib/gamification/lifecycle-awards.ts — the reactor hook, fed the event the quiz door emitted);
 * considerCustomerQuestion (lib/customer-intelligence/website-question-topics.ts); createKnowledgeDraftAction
 * (app/actions/learning-modules.ts); saveHomeFromLink, requestExternalShowing (lib/portal/saved-homes.ts); approverFor
 * (lib/kernel/approval-authority.ts) to DERIVE who should be asked. Stubbed: the Supabase clients (in-memory, session seat),
 * the model and the mailer (counted), the kernel emit (captured, then handed to the reactor hook), next/cache, next/headers.
 *
 * A NEGATIVE proves nothing where the door it judges does not exist: such a check is HELD red until the door exists.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qe-guard.ts
 * Red at base:  cd <base tree> && W159QE_ROOT=. NODE_OPTIONS=--max-old-space-size=3072 npx tsx <abs path to this file>
 * Renders:     W159QE_DUMP=<dir outside the tree> keeps the doors' outputs for scripts/wave159-qe-screens.ts (refused inside it).
 * Writes nothing inside the repo tree.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import { stripComments, blankComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QE_ROOT ? resolve(process.env.W159QE_ROOT) : process.cwd()
/** Optional: W159QE_DUMP=<dir OUTSIDE the tree> keeps what the doors returned, so scripts/wave159-qe-screens.ts can render the
 *  real outputs (no hand-made plans). Unset (the default, and in the chain) = nothing is written anywhere. */
const DUMP = process.env.W159QE_DUMP ? resolve(process.env.W159QE_DUMP) : null
if (DUMP && (DUMP === ROOT || DUMP.startsWith(`${ROOT}/`))) throw new Error("W159QE_DUMP must be outside the tree under test")
const dump = (name: string, v: unknown) => { if (!DUMP) return; mkdirSync(DUMP, { recursive: true }); writeFileSync(join(DUMP, `${name}.json`), JSON.stringify(v ?? null, null, 2)) }
let passed = 0, failed = 0
const DOORS: Record<string, boolean> = { QZ19: false, RA11: false, QZ20: false, ZD3: false }
function check(name: string, ok: boolean, detail?: unknown) {
  const gate = /^(QZ19|RA11|QZ20|ZD3) NEGATIVE/.exec(name)?.[1]
  if (gate && !DOORS[gate]) { detail = `HELD: the ${gate} doors do not exist at this tree, so this absence is not evidence (${ok ? "it would have passed by absence" : "it also fails on its own reading"})`; ok = false }
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 420)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(f: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(f), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const declares = (file: string, name: string) => new RegExp(`(^|[^A-Za-z0-9_$.])function\\s+${name}\\s*[(<]`).test(stripComments(raw(file)))
const ENUM_OR_UUID = /\b[a-z]+_[a-z_]+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/

// ── fixed clock and people ──────────────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000
const T0 = new Date("2026-12-02T12:00:00.000Z")
const at = (d: number) => new Date(T0.getTime() + d * DAY)
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-0000159e0e00`.slice(0, 36)
const B1 = u("b", 1), B2 = u("b", 2), T1 = u("7", 1), T2 = u("7", 2)
const U = { ann: u("a", 1), cal: u("a", 2), dee: u("a", 3), bea: u("a", 4), bo: u("a", 5), tess: u("a", 6), xan: u("a", 7), yui: u("a", 8) }
const AG = { ann: u("e", 1), cal: u("e", 2), dee: u("e", 3), bea: u("e", 4), bo: u("e", 5), yui: u("e", 8) }
const C = { sam: u("c", 1), pat: u("c", 2), lone: u("c", 3), oz: u("c", 4) }
const TPL = u("f", 1)
const OUTLINE = u("d", 1), PERSON_DRAFT = u("d", 2)

interface WorldOpts { showings?: boolean; outline?: boolean; personDraft?: boolean; refuse?: Record<string, string>; knowledge?: Row[] }
function world(o: WorldOpts = {}): MemClient {
  const usr = (id: string, b: string, type: string, team: string | null, first: string) => ({ id, brokerage_id: b, user_type: type, platform_role: null, team_id: team, location_id: null, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}@example.test`, created_at: "2026-01-01T00:00:00.000Z" })
  const ag = (id: string, user: string, b: string, team: string | null, first: string) => ({ id, user_id: user, brokerage_id: b, team_id: team, location_id: null, is_active: true, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}.agent@example.test` })
  const showing = (n: number, agentId: string) => ({ id: u("8", n), brokerage_id: B1, agent_id: agentId, status: "scheduled", scheduled_at: "2026-11-01T15:00:00.000Z", completed_at: null, feedback: null, rating: null, buyer_interest_level: null })
  return memSupabase({
    brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U.bo } } }, { id: B2, name: "Other Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U.xan } } }],
    users: [usr(U.ann, B1, "agent", T1, "Ann"), usr(U.cal, B1, "agent", T1, "Cal"), usr(U.dee, B1, "agent", null, "Dee"), usr(U.bea, B1, "agent", T2, "Bea"), usr(U.bo, B1, "broker", null, "Bo"), usr(U.tess, B1, "team_lead", T1, "Tess"), usr(U.xan, B2, "broker", null, "Xan"), usr(U.yui, B2, "agent", null, "Yui")],
    agents: [ag(AG.ann, U.ann, B1, T1, "Ann"), ag(AG.cal, U.cal, B1, T1, "Cal"), ag(AG.dee, U.dee, B1, null, "Dee"), ag(AG.bea, U.bea, B1, T2, "Bea"), ag(AG.bo, U.bo, B1, null, "Bo"), ag(AG.yui, U.yui, B2, null, "Yui")],
    teams: [{ id: T1, brokerage_id: B1, name: "Team One", team_lead_id: U.tess, location_id: null, deleted_at: null, created_at: "2026-01-01T00:00:00.000Z" }, { id: T2, brokerage_id: B1, name: "Team Two", team_lead_id: null, location_id: null, deleted_at: null, created_at: "2026-01-01T00:00:00.000Z" }],
    locations: [], team_members: [], role_assignments: [], user_role_assignments: [], agent_mentor_relationships: [],
    contacts: [
      { id: C.sam, contact_id: u("c", 11), brokerage_id: B1, agent_id: AG.ann, first_name: "Sam", last_name: "Buyerson", email: "sam@example.test", deleted_at: null },
      { id: C.pat, contact_id: u("c", 12), brokerage_id: B1, agent_id: AG.bea, first_name: "Pat", last_name: "Asker", email: "pat@example.test", deleted_at: null },
      { id: C.lone, contact_id: u("c", 13), brokerage_id: B1, agent_id: null, first_name: "Lee", last_name: "Unassigned", email: "lee@example.test", deleted_at: null },
      { id: C.oz, contact_id: u("c", 14), brokerage_id: B2, agent_id: AG.yui, first_name: "Oz", last_name: "Other", email: "oz@example.test", deleted_at: null },
    ],
    learning_modules: [
      ...(o.outline ? [{ id: OUTLINE, brokerage_id: B1, team_id: null, title: "Showing requests that wait too long — course outline", summary: "Outline", body: "# outline\n\n## Lesson 1", status: "draft", gap_tags: ["moment:delayed_showing", "common_issue"], stage_tags: [], audience_roles: ["agent"], quiz_questions: [], authored_by: null, is_ai_generated: false, required: false, display_priority: 0, view_count: 0 }] : []),
      ...(o.personDraft ? [{ id: PERSON_DRAFT, brokerage_id: B1, team_id: null, title: "Bea's notes on seller expectations", summary: "Mine", body: "# My draft\n\nStill writing.", status: "draft", gap_tags: ["moment:seller_expectations"], stage_tags: [], audience_roles: ["agent"], quiz_questions: [], authored_by: U.bea, is_ai_generated: false, required: false, display_priority: 0, view_count: 0 }] : []),
    ],
    learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: o.knowledge ?? [], help_topics_kb: [],
    template_marketplace: [{ id: TPL, template_name: "Price objection reply script", template_type: "script", template_body: "Ask what they are comparing the price to, then show the three closest recent sales.", brokerage_id: B1, author_user_id: U.bo, visibility: "brokerage_only", rating: 4.6, usage_count: 12, metadata: {} }],
    showings: o.showings ? [showing(1, AG.ann), showing(2, AG.ann), showing(3, AG.cal), showing(4, AG.cal), showing(5, AG.dee), showing(6, AG.dee), showing(7, AG.bea), showing(8, AG.bea)] : [],
    showing_feedback: [], transaction_deadlines: [], transaction_documents: [], contact_consent_events: [], transactions: [], tours: [], offers: [], calendar_events: [],
    buyer_fatigue_scores: [], agent_retention_scores: [], agent_client_messages: [], mentor_sessions: [], tasks: [], notifications: [], manager_signals: [],
    agent_action_ledger: [], agent_points_log: [], agent_certifications: [], call_coaching_insights: [], ai_tool_usage: [], content_topic_bank: [],
    saved_properties: [], showing_requests: [], kernel_events: [], relationship_edges: [], journey_stage_progress: [], client_portal_activity: [],
  }, { uuidIds: true, stampCreatedAt: true, refuse: o.refuse ?? {} })
}

// ── the seams (before any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QE = {
  mem: null as MemClient | null, seat: null as string | null, model: 0, mail: 0, net: 0, events: [] as Row[], foreign: new Set<string>(), wrap: null as null | ((m: any) => any),
  sess: () => {
    const base = Object.assign(G.__QE.mem, {
      auth: { getUser: async () => ({ data: { user: G.__QE.seat ? { id: G.__QE.seat, email: `${G.__QE.seat.slice(0, 8)}@example.test`, user_metadata: {} } : null }, error: null }) },
      rpc: async (name: string, args: Row) => {
        // FIXTURE SHIM for public.award_agent_points_once (m968): one row per agent / reason / reference.
        const m = G.__QE.mem as MemClient
        if (name !== "award_agent_points_once") return { data: null, error: { message: `could not find the function public.${name}`, code: "PGRST202" } }
        const log = (m.tables.agent_points_log ??= [])
        if (log.some((r) => r.agent_id === args.p_agent_id && r.reason === args.p_reason && (r.reference_id ?? null) === (args.p_reference_id ?? null))) return { data: { already_awarded: true }, error: null }
        const brokerage = (m.tables.agents ?? []).find((a) => a.id === args.p_agent_id)?.brokerage_id ?? null
        if (!brokerage) return { data: null, error: { message: "agent not found", code: "P0001" } }
        const id = `log-${log.length + 1}`
        log.push({ id, agent_id: args.p_agent_id, brokerage_id: brokerage, points: args.p_points, reason: args.p_reason, reference_type: args.p_reference_type, reference_id: args.p_reference_id })
        return { data: { already_awarded: false, brokerage_id: brokerage, points_added: args.p_points, new_total: log.length, log_id: id }, error: null }
      },
    })
    return G.__QE.wrap ? G.__QE.wrap(base) : base
  },
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const ROOT_URL = pathToFileURL(ROOT.endsWith("/") ? ROOT : `${ROOT}/`).href
const MODEL = "globalThis.__QE.model++"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__QE.sess() }; export async function createServerClient(){ return globalThis.__QE.sess() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__QE.sess() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${MODEL}; return { text: "{}" } }; export async function generateObjectRouted(){ ${MODEL}; return { object: {} } }; export async function streamTextRouted(){ ${MODEL}; return { textStream: (async function*(){ yield 'x' })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${MODEL}; return { data: null } }; export async function generateAIText(){ ${MODEL}; return { text: 'stub' } }; export async function generateChatResponse(){ ${MODEL}; return { text: 'stub' } }; export async function generateAIObject(){ ${MODEL}; return { success: true, object: {} } }; export function bookedGenerateObject(){ return async () => { ${MODEL}; return { object: {} } } }`,
  "lib/providers/dispatch.ts": "export async function dispatchEmail(){ globalThis.__QE.mail++; return { ok: true, sent: true, success: true } }; export async function dispatchSms(){ globalThis.__QE.mail++; return { ok: true, sent: true, success: true } }",
  "lib/education/skill-freshness-radar.ts": "export async function loadAgentCompetency(){ return { gaps: [] } }",
  "lib/portal/journey-milestone-events.ts": "export async function emitJourneyCompletionEvents(){ return { emitted: [], errors: [] } }",
  // The kernel emit is CAPTURED; the guard hands the captured event to the reactor's award hook, as the reactor does.
  "lib/kernel/emit.ts": "export async function emitKernelEvent(i){ globalThis.__QE.events.push(i); return { ok: true, id: 'evt-' + globalThis.__QE.events.length, deduped: false } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
    const r = next(spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith("file:") && !path.includes("/node_modules/") && /\/(app|lib|components|hooks)\//.test(path) && !path.startsWith(ROOT_URL)) G.__QE.foreign.add(path)
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: `data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`)}`, shortCircuit: true }
  },
})
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE/.test(k)) delete process.env[k]
// A coaching moment's state is sealed under a subkey of this key; a fixture value, not a secret.
process.env.SECRETS_ENCRYPTION_KEY = "qe-guard-test-key-not-a-secret-0123456789abcdef"
;(globalThis as any).fetch = async () => { G.__QE.net++; throw new Error("network disabled in the 159QE proof") }

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`    (could not load ${p}: ${(e as Error).message.slice(0, 160)})`); return {} } }
const fn = (mod: any, name: string): ((...a: any[]) => Promise<any>) => (typeof mod?.[name] === "function" ? mod[name] : async () => { throw new Error(`${name} does not exist at this tree`) })
const rows = (t: string): Row[] => (G.__QE.mem.tables[t] ?? []) as Row[]
const svc = () => G.__QE.sess() as MemClient
function fresh(seat: string | null, o: WorldOpts = {}): MemClient {
  G.__QE.mem = world(o); G.__QE.seat = seat; G.__QE.model = 0; G.__QE.mail = 0; G.__QE.net = 0; G.__QE.events = []; G.__QE.wrap = null
  return G.__QE.sess() as MemClient
}
const sit = (seat: string | null) => { G.__QE.seat = seat }
const writes = (table: string) => ((G.__QE.mem as any).writes ?? []).filter((w: any) => w.table === table)
/** The route file a link opens: `/academy/module/<id>` → app/academy/module/[id]/page.tsx (the last segment is the id). */
const routeFileFor = (link: string) => join(ROOT, "app", ...link.split("/").filter(Boolean).slice(0, -1), "[id]", "page.tsx")

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function main() {
  console.log(`wave159-qe guard — tree under test: ${ROOT}`)
  const ACF = "lib/kernel/agent-coaching.ts", WQF = "lib/customer-intelligence/website-question-topics.ts"
  const AC = await load(ACF)
  const WQ = await load(WQF)
  const LMA = await load("app/actions/learning-modules-approvals.ts")
  const ACAD = await load("app/actions/academy-learning.ts")
  const LA = await load("lib/gamification/lifecycle-awards.ts")
  const QUIZ = await load("lib/academy/quiz.ts")
  const AA = await load("lib/kernel/approval-authority.ts")
  const REG = await load("lib/kernel/manager-registry.ts")
  DOORS.QZ19 = declares(ACF, "authorCoachingCourse") && typeof AC.adoptPublishedCoachingCourse === "function"
  DOORS.RA11 = declares(WQF, "verifiedFaqAnswer") && declares(WQF, "askForAnswer")
  DOORS.QZ20 = typeof AC.listTeamCoachingMoments === "function"
  DOORS.ZD3 = DOORS.QZ19
  section("door detector · positive control")
  check("positive control: the door detector sees a function this tree surely declares (routeTeachableMoment), and not a made-up one", declares(ACF, "routeTeachableMoment") && !declares(ACF, "noSuchDoorQe159"))

  const route = fn(AC, "routeTeachableMoment"), feedback = fn(AC, "recordMomentFeedback"), list = fn(AC, "listMyCoachingMoments")
  const approve = fn(LMA, "approveLearningModuleAction"), reject = fn(LMA, "rejectLearningModuleAction")
  const passMark = typeof QUIZ.resolveCoursePassingScore === "function" ? QUIZ.resolveCoursePassingScore(null) : NaN
  const parseQuiz = (q: unknown) => (typeof QUIZ.parseQuizQuestions === "function" ? QUIZ.parseQuizQuestions(q) : []) as Array<{ correct_idx: number }>
  const reviewersOf = async (b: string) => { const r = (await drive(() => fn(AA, "approverFor")({ brokerageId: b, assetKind: "publication", scope: {}, client: svc() }))).r as any; return new Set<string>(r?.ok ? r.permittedUserIds : []) }
  const managers = REG.MANAGERS ?? {}

  // ── QZ19 POSITIVE · the arbiter authors the missing course with the managers ──────────────────────────────────────
  section("QZ19 POSITIVE · a measured bottleneck with no course → one substantive course, authored with the managers, held for review")
  fresh(null)
  const r1 = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", now: T0 }))).r as any
  const authored = rows("learning_modules").filter((m) => (m.gap_tags ?? []).includes("moment:pricing_objection"))
  const course = authored[0] ?? {}
  const quiz = parseQuiz(course.quiz_questions)
  const body = String(course.body ?? "")
  const lessons = (body.match(/^## /gm) ?? []).length
  check("QZ19 POSITIVE the moment is raised and ONE course is written for it, linked from the moment", r1?.ok === true && authored.length === 1 && r1.plan?.courseDraftId === course.id, { ok: r1?.ok, n: authored.length, link: r1?.plan?.courseDraftId })
  check("QZ19 POSITIVE the course is substantive: objectives, three lessons with teaching text (the third a practice scenario), a self-check", /What you'll be able to do/.test(body) && lessons >= 4 && /## Practice: /.test(body) && /Key takeaways/.test(body) && body.length > 3000, { lessons, length: body.length })
  check("QZ19 POSITIVE the quiz has at least three valid questions, each with a marked answer, and the Academy's pass mark applies", quiz.length >= 3 && quiz.every((q) => Number.isInteger(q.correct_idx)) && passMark === 80 && new RegExp(`pass mark ${passMark}%`).test(String(course.summary ?? "")), { q: quiz.length, passMark, summary: course.summary })
  const resp = managers.recruiting_manager?.label, dom = managers.listing_concierge?.label
  check("QZ19 POSITIVE it is made WITH THE MANAGERS: the registry's responsible manager and the domain manager are named as its makers and source", !!resp && !!dom && body.includes(`Prepared by the ${resp}`) && body.includes(`source material from the ${dom}`), { resp, dom })
  check("QZ19 POSITIVE the tenant's own proven script is a cited source (its name, rating and use count, quoted)", body.includes(`"Price objection reply script" (rated 4.6, used 12 times)`) && body.includes("> Ask what they are comparing the price to"), body.slice(body.indexOf("proven script") - 40, body.indexOf("proven script") + 200))
  check("QZ19 POSITIVE the arbiter's receipt names the responsible manager as the actor", rows("agent_action_ledger").some((l) => l.action === "coaching.course.author" && (l.actor_manager_key === "recruiting_manager" || JSON.stringify(l).includes("recruiting_manager"))), rows("agent_action_ledger").map((l) => l.action))
  const sig = rows("manager_signals").find((s) => s.entity_id === course.id)
  check("QZ19 POSITIVE the domain manager is told through the manager feed (from the Recruiting Manager, about this course)", !!sig && sig.from_manager === "recruiting_manager" && sig.to_manager === "listing_concierge" && (sig.status ?? "open") === "open" && sig.consumed_at == null, sig ?? rows("manager_signals"))
  const expected = await reviewersOf(B1)
  const asked = new Set(rows("notifications").filter((n) => n.type === "academy.course_review_requested" && n.entity_id === course.id).map((n) => n.user_id))
  check("QZ19 POSITIVE every reviewer the authority names for a brokerage publication is asked once (derived from approverFor, not a list here)", expected.size > 0 && asked.size === expected.size && [...expected].every((x) => asked.has(x)), { expected: [...expected], asked: [...asked] })
  check("QZ19 POSITIVE the plan says a course is on the way and waiting for a reviewer, in words a person reads", r1?.plan?.course === null && r1?.plan?.pendingCourse?.state === "waiting_review" && !ENUM_OR_UUID.test(r1?.plan?.pendingCourse?.sentence ?? "x_y"), r1?.plan?.pendingCourse)
  dump("plan-pending", r1?.plan); dump("course-row", course)
  check("QZ19 NEGATIVE it is HELD: pending_review, not published, not required, no certificate, no model author, nobody assigned", course.status === "pending_review" && !course.published_at && course.required === false && course.is_ai_generated === false && course.authored_by == null && rows("learning_assignments").length === 0 && rows("agent_certifications").length === 0, course)
  check("QZ19 NEGATIVE it is not continuing-education credit and does not certify legal accuracy — and says so in its text", /not continuing-education credit/.test(body) && /does not certify legal or contract accuracy/.test(body))
  check("QZ19 NEGATIVE no model, mailer or network call wrote or sent it", G.__QE.model === 0 && G.__QE.mail === 0 && G.__QE.net === 0, { model: G.__QE.model, mail: G.__QE.mail, net: G.__QE.net })
  check("QZ19 NEGATIVE the agent who raised it is not asked to review their own course", !asked.has(U.ann), [...asked])
  const r2 = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.cal, kind: "pricing_objection", now: T0 }))).r as any
  check("QZ19 NEGATIVE a second agent's sighting reuses the SAME course (idempotent per tenant + kind) and asks nobody twice", r2?.plan?.courseDraftId === course.id && rows("learning_modules").filter((m) => (m.gap_tags ?? []).includes("moment:pricing_objection")).length === 1 && rows("notifications").filter((n) => n.type === "academy.course_review_requested").length === asked.size, { id: r2?.plan?.courseDraftId })
  const otherTenant = (await drive(() => route(svc(), { brokerageId: B2, agentUserId: U.yui, kind: "pricing_objection", now: T0 }))).r as any
  const b2course = rows("learning_modules").filter((m) => m.brokerage_id === B2)
  check("QZ19 NEGATIVE another tenant gets ITS OWN course, never this tenant's (and none of this tenant's script)", otherTenant?.ok === true && b2course.length === 1 && otherTenant.plan?.courseDraftId === b2course[0]?.id && !String(b2course[0]?.body ?? "").includes("Price objection reply script"), { id: otherTenant?.plan?.courseDraftId })

  // ── QZ19 · the old outline is upgraded; a person's draft is left alone; a refused read writes nothing ────────────────
  section("QZ19 · an earlier empty outline is UPGRADED in place; a person's draft is untouched; a refused catalog read writes nothing")
  fresh(null, { outline: true, personDraft: true })
  const up = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "delayed_showing", now: T0 }))).r as any
  const o = rows("learning_modules").find((m) => m.id === OUTLINE) ?? {}
  check("QZ19 POSITIVE the empty outline becomes the substantive course (same row, now with a quiz, pending review)", up?.plan?.courseDraftId === OUTLINE && o.status === "pending_review" && parseQuiz(o.quiz_questions).length >= 3 && rows("learning_modules").filter((m) => (m.gap_tags ?? []).includes("moment:delayed_showing")).length === 1, { id: up?.plan?.courseDraftId, status: o.status })
  const before = JSON.stringify(rows("learning_modules").find((m) => m.id === PERSON_DRAFT))
  const pd = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "seller_expectations", now: T0 }))).r as any
  check("QZ19 NEGATIVE a person's own draft on the topic is never overwritten or duplicated (it is reported, not replaced)", JSON.stringify(rows("learning_modules").find((m) => m.id === PERSON_DRAFT)) === before && rows("learning_modules").filter((m) => (m.gap_tags ?? []).includes("moment:seller_expectations")).length === 1 && pd?.plan?.courseDraftId === PERSON_DRAFT, pd?.plan?.courseDraftId)
  fresh(null, { refuse: { learning_modules: "permission denied (fixture)" } })
  const refused = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", now: T0 }))).r as any
  check("QZ19 NEGATIVE a refused course-catalog read writes no course and asks no reviewer (the moment still stands, with no course claimed)", writes("learning_modules").length === 0 && rows("notifications").length === 0 && refused?.ok === true && refused.plan?.courseDraftId === null, { lm: writes("learning_modules").length, plan: refused?.plan?.courseDraftId })
  check("positive control: the write log records the moment's own insert (so 'no course write' above is a reading, not a blind log)", writes("tasks").some((w: any) => w.op === "insert"), writes("tasks").length)

  // ── QZ19 · the approval door, adoption, completion, award ──────────────────────────────────────────────────────────
  section("QZ19 · only an allowed reviewer approves; the waiting moments adopt it; a graded pass completes it; the award lands once")
  fresh(null)
  const a1 = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", now: T0 }))).r as any
  const a2 = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.cal, kind: "pricing_objection", now: T0 }))).r as any
  const cid = a1?.plan?.courseDraftId as string
  await drive(() => feedback(svc(), { brokerageId: B1, userId: U.ann, momentId: a1?.plan?.momentId, event: "accepted", now: T0 }))
  const status = () => rows("learning_modules").find((m) => m.id === cid)?.status
  sit(U.ann); const byAgent = (await drive(() => approve(cid))).r as any
  sit(U.tess); const byLead = (await drive(() => approve(cid))).r as any
  sit(U.xan); const byOther = (await drive(() => approve(cid))).r as any
  check("QZ19 NEGATIVE an agent, a team lead (team reach only) and another tenant's broker cannot approve the brokerage-wide course", byAgent?.ok === false && byLead?.ok === false && byOther?.ok === false && status() === "pending_review", { byAgent, byLead, byOther })
  // A reviewer decides between this door's read and its write: the write must not land on a row that moved.
  G.__QE.wrap = (m: any) => new Proxy(m, { get(t, p) { const v = (t as any)[p]; if (p !== "from") return typeof v === "function" ? v.bind(t) : v; return (table: string) => { const b = t.from(table); if (table !== "learning_modules") return b; return new Proxy(b, { get(bt, bp) { const bv = (bt as any)[bp]; if (bp === "update") return (...args: any[]) => { const row = rows("learning_modules").find((x) => x.id === cid); if (row) row.status = "rejected"; return bv.apply(bt, args) }; return typeof bv === "function" ? bv.bind(bt) : bv } }) } } })
  sit(U.bo); const raced = (await drive(() => approve(cid))).r as any
  G.__QE.wrap = null
  check("QZ19 NEGATIVE an approval whose module was decided by someone else mid-flight changes nothing and says so (compare-and-set, rows counted)", raced?.ok === false && status() === "rejected", { raced, status: status() })
  { const r0 = rows("learning_modules").find((x) => x.id === cid); if (r0) r0.status = "pending_review" }
  sit(U.bo)
  const queue = (await drive(() => fn(LMA, "listPendingApprovalModulesAction")())).r as any
  check("QZ19 POSITIVE the course reaches the reviewer's queue (the approvals page's own reader), with its body to read", queue?.ok === true && (queue.rows ?? []).some((q: Row) => q.id === cid && String(q.body ?? "").length > 3000), queue?.ok === false ? queue : (queue?.rows ?? []).map((q: Row) => q.id))
  dump("approvals", queue?.rows ?? [])
  const ok = (await drive(() => approve(cid))).r as any
  const pub = rows("learning_modules").find((m) => m.id === cid) ?? {}
  check("QZ19 POSITIVE the tenant's owner of record approves it: published, with who and when", ok?.ok === true && pub.status === "published" && pub.approved_by === U.bo && !!pub.published_at, ok)
  const again = (await drive(() => reject(cid, "Second thoughts after publishing."))).r as any
  check("QZ19 NEGATIVE a published course cannot be rejected by the review door afterwards (it stays published)", again?.ok === false && status() === "published", again)
  const enrolled = rows("learning_assignments").filter((x) => x.module_id === cid)
  const ready = rows("notifications").filter((n) => n.type === "coaching.course_ready" && n.entity_id === cid)
  check("QZ19 POSITIVE approval ADOPTS it: the agent who accepted is enrolled once, and both waiting agents are told once", enrolled.length === 1 && enrolled[0].agent_user_id === U.ann && enrolled[0].status === "open" && ready.length === 2 && new Set(ready.map((n) => n.user_id)).size === 2, { enrolled: enrolled.length, ready: ready.map((n) => n.user_id) })
  check("QZ19 NEGATIVE the agent who has not accepted is told but NOT enrolled (accepting stays their choice)", !enrolled.some((x) => x.agent_user_id === U.cal) && ready.some((n) => n.user_id === U.cal))
  const plans = ((await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r ?? []) as any[]
  const pa = plans.find((p) => p.momentId === a1?.plan?.momentId)
  check("QZ19 POSITIVE the agent's plan now carries the course, enrolled, with its quiz and pass mark, and it LEADS (no mentor is assigned)", pa?.course?.moduleId === cid && pa.course.enrolled === true && pa.course.passingScore === passMark && pa.course.questions >= 3 && pa.lead === "course" && pa.pendingCourse === null, pa && { course: pa.course, lead: pa.lead })
  check("ZD3 POSITIVE the course link opens a route that exists in this tree (it was a link to a page that did not exist)", !!pa?.course?.link && existsSync(routeFileFor(pa.course.link)), pa?.course?.link)
  dump("plan-course", pa)
  sit(U.ann)
  const opened = (await drive(() => fn(ACAD, "getModuleForLearner")(cid))).r as any
  check("QZ19 POSITIVE the agent opens it through that route's own reader: the lessons, the quiz without its answers, the pass mark", opened?.ok === true && opened.module.questionCount >= 3 && opened.module.passingScore === passMark && opened.module.questions.every((q: Row) => !("correct_idx" in q)) && String(opened.module.body ?? "").includes("## Practice: "), opened?.ok === false ? opened : opened?.module && { n: opened.module.questionCount, pass: opened.module.passingScore })
  dump("learner-module", opened?.module ?? null)
  const correct = parseQuiz(pub.quiz_questions).map((q) => q.correct_idx)
  const wrongAnswers = Object.fromEntries(correct.map((c, i) => [i, (c + 1) % 3]))
  const rightAnswers = Object.fromEntries(correct.map((c, i) => [i, c]))
  sit(U.ann)
  const fail = (await drive(() => fn(ACAD, "submitModuleQuiz")(cid, wrongAnswers))).r as any
  check("QZ19 NEGATIVE a failing quiz completes nothing and emits nothing", fail?.passed !== true && G.__QE.events.length === 0 && !rows("learning_assignments").some((x) => x.module_id === cid && x.status === "completed"), { fail, events: G.__QE.events.length })
  const pass = (await drive(() => fn(ACAD, "submitModuleQuiz")(cid, rightAnswers))).r as any
  const ev = G.__QE.events.find((e: Row) => e.entityId === cid)
  check("QZ19 POSITIVE a graded pass completes it and emits the completion event for the reactor", !!pass && pass.ok !== false && !!ev && rows("learning_assignments").some((x) => x.module_id === cid && x.status === "completed"), { pass: pass && { ok: pass.ok, score: pass.score ?? pass.grade?.score }, events: G.__QE.events.map((e: Row) => e.event) })
  const award = fn(LA, "awardLifecycleMilestones")
  const w1 = (await drive(() => award(svc(), { event: ev?.event, brokerageId: B1, entityType: ev?.entityType, entityId: ev?.entityId, metadata: ev?.metadata }, T0))).r as any
  const w2 = (await drive(() => award(svc(), { event: ev?.event, brokerageId: B1, entityType: ev?.entityType, entityId: ev?.entityId, metadata: ev?.metadata }, T0))).r as any
  const logRows = rows("agent_points_log").filter((r) => r.reference_id === cid && r.agent_id === AG.ann)
  check("QZ19 POSITIVE the reactor's award lands ONCE for the pass; the replay is declined (m968's lock — a shim here)", (w1?.awarded ?? []).length === 1 && (w2?.awarded ?? []).length === 0 && logRows.length === 1, { w1, w2, rows: logRows.length })
  const fin = (((await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r ?? []) as any[]).find((p) => p.momentId === a1?.plan?.momentId)
  check("QZ19 POSITIVE the moment settles to completed from the persisted pass (not from a view or a click)", fin?.state === "completed", fin?.state)
  void a2

  // ── QZ19 OUTCOME FEEDBACK · what helped decides ────────────────────────────────────────────────────────────────────
  const outcomeRun = async (improve: boolean) => {
    fresh(null, { showings: true })
    const run = fn(AC, "runAgentCoaching")
    await drive(() => run(B1, { now: T0 }, svc()))
    const cidS = rows("learning_modules").find((m) => (m.gap_tags ?? []).includes("moment:delayed_showing"))?.id as string
    sit(U.bo); await drive(() => approve(cidS))
    const mod = rows("learning_modules").find((m) => m.id === cidS) ?? {}
    const answers = Object.fromEntries(parseQuiz(mod.quiz_questions).map((q, i) => [i, q.correct_idx]))
    for (const who of [U.ann, U.cal, U.dee]) {
      const m = (((await drive(() => list(svc(), { brokerageId: B1, userId: who }))).r ?? []) as any[]).find((p) => p.kind === "delayed_showing")
      if (m) await drive(() => feedback(svc(), { brokerageId: B1, userId: who, momentId: m.momentId, event: "accepted", now: T0 }))
      sit(who); await drive(() => fn(ACAD, "submitModuleQuiz")(cidS, answers))
    }
    await drive(() => run(B1, { now: at(1) }, svc()))
    if (improve) for (const s of rows("showings")) { s.completed_at = at(2).toISOString(); s.status = "completed" }
    await drive(() => run(B1, { now: at(17) }, svc()))
    // Bea had the same moment and has NOT taken the course: her plan is where "does it still lead?" is decided (a course an agent
    // already passed never leads for them — that is the ladder's own rule).
    const plan = (((await drive(() => list(svc(), { brokerageId: B1, userId: U.bea }))).r ?? []) as any[]).find((p) => p.kind === "delayed_showing")
    return { cidS, plan, revisions: rows("notifications").filter((n) => n.type === "academy.course_revision_suggested" && n.entity_id === cidS) }
  }
  section("QZ19 OUTCOME FEEDBACK · a course measured as not helping stops leading and goes back to its reviewers; one that helped keeps leading")
  const weak = await outcomeRun(false)
  check("QZ19 POSITIVE three agents measured after passing it, none improved: the plan carries the record and says the count once (in the lead reason, not again in the why list)", weak.plan?.courseRecord?.measured === 3 && weak.plan.courseRecord.improved === 0 && weak.plan.courseRecord.weak === true && /0 of 3 agents/.test(weak.plan.leadReason ?? "") && !(weak.plan.why ?? []).some((w: string) => /measured after passing/.test(w)), weak.plan && { record: weak.plan.courseRecord, why: weak.plan.why, reason: weak.plan.leadReason })
  check("QZ19 NEGATIVE a course that has not moved the numbers no longer LEADS the plan (it stays open, and the reason gives the count)", weak.plan?.lead !== "course" && /helped 0 of 3 agents measured after passing it/.test(weak.plan?.leadReason ?? "") && !!weak.plan?.course, weak.plan && { lead: weak.plan.lead, reason: weak.plan.leadReason })
  check("QZ19 POSITIVE its reviewers are asked to revise it, once each", weak.revisions.length > 0 && new Set(weak.revisions.map((n) => n.user_id)).size === weak.revisions.length, weak.revisions.length)
  dump("plan-weak", weak.plan)
  const good = await outcomeRun(true)
  check("QZ19 POSITIVE (control) the same course measured as HELPING keeps leading and asks for no revision", good.plan?.courseRecord?.improved === 3 && good.plan.courseRecord.weak === false && good.plan.lead === "course" && good.revisions.length === 0 && (good.plan.why ?? []).some((w: string) => /Of 3 agents in your brokerage measured after passing .*, 3 improved\./.test(w)), good.plan && { record: good.plan.courseRecord, lead: good.plan.lead, revisions: good.revisions.length, why: good.plan.why })

  // ── RA11 · a recurring question → answered from verified knowledge, or the agents are asked ───────────────────────
  dump("plan-good", good.plan)
  const Q = "What does the builder warranty cover on a new home?"
  const consider = fn(WQ, "considerCustomerQuestion")
  const deps = (keys: string[]) => ({ readQuestions: async () => ({ rows: keys.map((k, i) => ({ askerKey: k, content: Q, createdAt: `2026-11-${String(10 + i).padStart(2, "0")}T12:00:00.000Z`, channel: "portal" as const })) }), intake: async () => ({ ok: true, inserted: 1, merged: 0, excluded: [] }), openRepair: async () => null })
  const floor = Number(WQ?.QUESTION_TOPIC_FLOOR?.minDistinctAskers ?? 3)
  const askers = [`c:${C.sam}`, `c:${C.pat}`, ...Array.from({ length: Math.max(0, floor - 2) }, (_, i) => `s:anon-${i}`)]
  section("RA11 · nothing verified → a blank draft, and the agents whose OWN contacts asked are each asked to write it")
  fresh(null)
  const n1 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(askers)))).r as any
  const faq = rows("learning_modules").find((m) => (m.gap_tags ?? []).some((t: string) => t.startsWith("faq:"))) ?? {}
  const faqTasks = rows("tasks").filter((t) => t.source === "faq_answer_request")
  check("RA11 POSITIVE one draft is written, its answer blank (nothing invented), and it says nothing verified answers it", n1?.faqDraft?.status === "created" && faq.status === "draft" && /the answer is not written yet/.test(String(faq.body ?? "")) && (n1.faqDraft.answered ?? null) === null, n1?.faqDraft)
  check("RA11 POSITIVE the agents of the contacts who asked (Ann's Sam, Bea's Pat) each get ONE task to write the answer", faqTasks.length === 2 && new Set(faqTasks.map((t) => t.assigned_to_agent_id)).size === 2 && faqTasks.every((t) => [AG.ann, AG.bea].includes(t.assigned_to_agent_id)), faqTasks.map((t) => t.assigned_to_agent_id))
  check("RA11 NEGATIVE no task names who asked or quotes them (no contact name, id or question text from a customer)", faqTasks.every((t) => !/Sam|Pat|Buyerson|Asker/.test(`${t.title} ${t.description}`) && !String(t.description).includes(C.sam) && !String(t.description).includes(C.pat)), faqTasks.map((t) => t.description))
  check("RA11 POSITIVE the anonymous askers reach the reviewers (an in-app notice each, from the authority's roster)", rows("notifications").filter((n) => n.type === "knowledge.faq_answer_needed").length > 0, rows("notifications").map((n) => n.type))
  dump("faq-blank", faq); dump("faq-tasks", faqTasks)
  const n2 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: at(1) }, deps([...askers, `c:${C.lone}`])))).r as any
  check("RA11 NEGATIVE a re-ask is the same draft and asks no agent twice", n2?.faqDraft?.status === "existing" && rows("tasks").filter((t) => t.source === "faq_answer_request").length === 2, n2?.faqDraft)
  const title = String(faq.title ?? "")
  section("RA11 · a VERIFIED answer exists → the draft quotes it, names its source and version, and goes to review")
  const ART = u("9", 1)
  const verified = { id: ART, brokerage_id: B1, title, excerpt: "Workmanship one year, systems two, structure ten.", content: "Most new-construction builder warranties cover workmanship and materials for one year, the home's systems for two and the structure for ten. Ask for the written warranty before closing, read what it excludes, and book your own inspection before the final walk-through.", status: "published", updated_at: "2026-10-15T00:00:00.000Z" }
  fresh(null, { knowledge: [verified] })
  const v1 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(askers)))).r as any
  const vd = rows("learning_modules").find((m) => (m.gap_tags ?? []).some((t: string) => t.startsWith("faq:"))) ?? {}
  check("RA11 POSITIVE the draft carries the verified answer word for word, its source and version, and waits for a reviewer", v1?.faqDraft?.answered?.id === ART && vd.status === "pending_review" && String(vd.body ?? "").includes(verified.content) && String(vd.body ?? "").includes("version of 2026-10-15") && vd.authored_by == null && vd.is_ai_generated === false, { answered: v1?.faqDraft?.answered, status: vd.status })
  check("RA11 POSITIVE the reviewers are told an answer is ready; no agent is tasked (there is nothing to write)", rows("notifications").filter((n) => n.type === "knowledge.faq_answer_review").length > 0 && rows("tasks").filter((t) => t.source === "faq_answer_request").length === 0)
  dump("faq-verified", vd)
  check("RA11 NEGATIVE no model wrote or paraphrased it", G.__QE.model === 0 && G.__QE.net === 0)
  fresh(null, { knowledge: [{ ...verified, id: u("9", 2), brokerage_id: B2 }] })
  const v2 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(askers)))).r as any
  check("RA11 NEGATIVE another tenant's article is never quoted as this tenant's answer", (v2?.faqDraft?.answered ?? null) === null && !String(rows("learning_modules").find((m) => (m.gap_tags ?? []).some((t: string) => t.startsWith("faq:")))?.body ?? "").includes(verified.content), v2?.faqDraft)
  fresh(null, { knowledge: [verified], refuse: { knowledge_articles: "permission denied (fixture)" } })
  const v3 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(askers)))).r as any
  const v3t = rows("tasks").filter((t) => t.source === "faq_answer_request")
  check("RA11 NEGATIVE a refused help-base read is never 'answered' — the draft stays blank and the task says it could not be checked", (v3?.faqDraft?.answered ?? null) === null && v3t.length > 0 && v3t.every((t) => /could not be checked/.test(String(t.description))), { faq: v3?.faqDraft, tasks: v3t.map((t) => t.description) })
  check("positive control: with the same article readable, the confident match IS found (so the refusal above is the reason, not the ranker)", v1?.faqDraft?.answered?.id === ART)

  // ── QZ20 · team help, scoped knowledge, buyer shopping ─────────────────────────────────────────────────────────────
  section("QZ20 · a team lead steps in: their team's coaching, topics and progress, never a client's detail")
  fresh(null)
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", sourceRef: C.sam, now: T0 }))
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.cal, kind: "low_conversion", now: T0 }))
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.bea, kind: "pricing_objection", now: T0 }))
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.dee, kind: "missed_document", now: T0 }))
  const team = (await drive(() => fn(AC, "listTeamCoachingMoments")(svc(), { brokerageId: B1, leadUserId: U.tess }))).r as any
  const names = (team?.rows ?? []).map((r: any) => r.agentName)
  dump("team", team)
  check("QZ20 POSITIVE the lead of Team One sees Ann's and Cal's coaching, with where each course stands", team?.ok === true && team.teams === 1 && names.length === 2 && names.some((n: string) => n.startsWith("Ann")) && names.some((n: string) => n.startsWith("Cal")) && team.rows.some((r: any) => r.pendingCourse?.state === "waiting_review"), team)
  check("QZ20 NEGATIVE the lead does not see another team's agent (Bea) or an agent on no team (Dee)", !names.some((n: string) => /^Bea|^Dee/.test(n)), names)
  check("QZ20 NEGATIVE no client detail travels: no contact id, client name, evidence pointer or share in what the lead reads", !JSON.stringify(team ?? {}).includes(C.sam) && !/Sam|Buyerson|sharedClients|sourceRef/.test(JSON.stringify(team ?? {})), team)
  const notLead = (await drive(() => fn(AC, "listTeamCoachingMoments")(svc(), { brokerageId: B1, leadUserId: U.ann }))).r as any
  const crossTenant = (await drive(() => fn(AC, "listTeamCoachingMoments")(svc(), { brokerageId: B2, leadUserId: U.tess }))).r as any
  check("QZ20 NEGATIVE someone who leads no team reads nothing, and a lead's id in another tenant reads nothing", notLead?.ok === true && notLead.teams === 0 && notLead.rows.length === 0 && crossTenant?.ok === true && crossTenant.rows.length === 0, { notLead, crossTenant })
  G.__QE.mem = world({ refuse: { teams: "permission denied (fixture)" } })
  const blindTeam = (await drive(() => fn(AC, "listTeamCoachingMoments")(svc(), { brokerageId: B1, leadUserId: U.tess }))).r as any
  check("QZ20 NEGATIVE a refused teams read is an error said in words — never 'your team has nothing open'", blindTeam?.ok === false && /could not be read/.test(blindTeam.error ?? "") && !ENUM_OR_UUID.test(blindTeam.error ?? ""), blindTeam)

  section("QZ20 · an agent and a team author SCOPED knowledge (tenant and team from the session, never the body)")
  fresh(U.ann)
  const LM = await load("app/actions/learning-modules.ts")
  const mk = fn(LM, "createKnowledgeDraftAction")
  const k1 = (await drive(() => mk({ title: "How I prepare for a price conversation", body: "Pull the three closest recent sales, note what differs, and ask what the client is comparing to before giving a view.", brokerageId: B2, teamId: T2 } as any))).r as any
  const kr = rows("learning_modules").find((m) => m.id === k1?.id) ?? {}
  dump("ann-article", kr)
  check("QZ20 POSITIVE Ann's article is her team's draft, authored by her, in her brokerage", k1?.ok === true && k1.teamScoped === true && kr.team_id === T1 && kr.authored_by === U.ann && kr.brokerage_id === B1 && kr.status === "draft", { k1, team: kr.team_id })
  check("QZ20 NEGATIVE a tenant or team named in the body is ignored (the session decides)", kr.brokerage_id !== B2 && kr.team_id !== T2, kr)
  sit(U.dee)
  const k2 = (await drive(() => mk({ title: "Document checklist habits", body: "Open each active deal's checklist on Monday, name who owes each item and by when, and follow up the same day an item is overdue." }))).r as any
  check("QZ20 POSITIVE an agent on no team writes a brokerage-wide draft (still a draft for a reviewer)", k2?.ok === true && k2.teamScoped === false && rows("learning_modules").find((m) => m.id === k2.id)?.status === "draft", k2)

  section("QZ20 · buyer shopping beyond the brokerage's listings: save a home by link, ask to tour it")
  fresh(null)
  const SH = await load("lib/portal/saved-homes.ts")
  const ctx = { brokerageId: B1, contactId: C.sam, ownerUserId: U.ann }
  const link = "https://www.zillow.com/homedetails/8-Link-Ln-Pace-FL-32571/1_zpid/"
  const saved = (await drive(() => fn(SH, "saveHomeFromLink")(svc(), ctx, link, { lookup: async () => ({ found: false }), now: T0 }))).r as any
  const sp = rows("saved_properties").find((r) => r.id === saved?.savedId) ?? {}
  const calls: Row[] = []
  const door = async (facts: Row, caller: Row) => { calls.push({ facts, caller }); return { success: true, data: { id: "sr-1" } } }
  const tour = (await drive(() => fn(SH, "requestExternalShowing")(svc(), { ...ctx, agentId: AG.ann }, { source: sp.source, externalId: sp.external_property_id }, { requestShowing: door, now: T0 }))).r as any
  check("QZ20 POSITIVE the buyer's outside listing is saved from the link, and the tour request reaches the showing door with its address", saved?.ok === true && !!sp.external_property_id && tour?.ok === true && calls.length === 1 && /8 Link Ln/i.test(JSON.stringify(calls[0]?.facts ?? {})), { saved, tour, calls: calls.length })
  const stranger = (await drive(() => fn(SH, "requestExternalShowing")(svc(), { brokerageId: B2, contactId: C.oz, ownerUserId: U.yui, agentId: AG.yui }, { source: sp.source, externalId: sp.external_property_id }, { requestShowing: door, now: T0 }))).r as any
  check("QZ20 NEGATIVE another tenant's buyer cannot tour this buyer's saved home (nothing is requested)", stranger?.ok === false && calls.length === 1, stranger)
  check("QZ20 NEGATIVE no provider, model or network call was made to save or tour it", G.__QE.model === 0 && G.__QE.net === 0)

  // ── ZD3 fixes read from source ─────────────────────────────────────────────────────────────────────────────────────
  section("ZD3 · the person-facing words")
  const BRITISH = /\b(practise|practised|enrol|enrols|enrolment|behaviour|analysed|colour|labelled)\b/i
  check("positive control: the spelling scan recognises the defect it was written for", BRITISH.test("practise is practice") && BRITISH.test("Accept and enrol") && !BRITISH.test("Accept and enroll"))
  const strings = (f: string) => (blankComments(raw(f)).match(/"[^"\n]*"|`[^`]*`|>[^<>{}\n]+</g) ?? []).join("\n")
  const spellingHits = ["lib/kernel/agent-coaching.ts", "app/dashboard/coaching/coaching-dashboard-client.tsx"].flatMap((f) => (strings(f).match(new RegExp(BRITISH.source, "gi")) ?? []).map((m) => `${f}: ${m}`))
  check("ZD3 NEGATIVE the coaching strings a person reads use American spelling (practice, enroll, behavior, analyzed)", spellingHits.length === 0, spellingHits)
  const bh = blankComments(raw("app/portal/[contactId]/buyer-home.tsx"))
  check("positive control: the buyer-home scan reads the file (its persona journey text is present)", /Your Search Is Set/.test(bh))
  check("ZD3 NEGATIVE the buyer home does not call date-ordered saved-search matches 'AI picks'", !/AI Picks|AI picks/.test(bh), (bh.match(/[^\n]*AI [Pp]icks[^\n]*/g) ?? []).slice(0, 3))
  // QZ20 "no invented … preferences": the writer guidance (getPersonaMessagingGuidelines, defaulting to first_time_buyer) was
  // printed to every buyer as "Focus: neighborhood safety" and "This home is perfect for …". Code tokens are read from
  // STRIPPED source, so the tombstones naming the survivor do not count as call sites (CLAUDE.md §2).
  const WRITER_GUIDE = /\bgetPersonaMessagingGuidelines\s*\(|\bpersonaGuidelines\.(examplePhrases|emphasisOn)\b|>\s*Focus( area)?:/
  check("positive control: the writer-guidance finder recognizes the call and the 'Focus:' line, and the guidance itself still exists", WRITER_GUIDE.test("const g = getPersonaMessagingGuidelines('first_time_buyer')") && WRITER_GUIDE.test('<p className="x">Focus: {personaEmphasis}</p>') && declares("lib/buyer-search/persona-inference.ts", "getPersonaMessagingGuidelines"))
  const portalPersona = ["app/portal/[contactId]/buyer-home.tsx", "app/portal/[contactId]/learn/page.tsx"].filter((f) => WRITER_GUIDE.test(stripComments(raw(f))))
  check("QZ20 NEGATIVE the buyer home and the buyer's learn page print no writer guidance as the buyer's own focus (no preference they never stated)", portalPersona.length === 0 && raw("app/portal/[contactId]/learn/page.tsx").length > 0, portalPersona)
  check("QZ20 POSITIVE the buyer home still says what this person's situation needs, from their own persona (PortalPersonaGuide via the education panel)", /<MilestoneEducationPanel[^>]*view="buyer"/.test(stripComments(raw("app/portal/[contactId]/buyer-home.tsx"))) && /What we will focus on for you/.test(raw("app/components/portal/milestone-education-panel.tsx")))

  // ── stubs and provenance ───────────────────────────────────────────────────────────────────────────────────────────
  section("STUBS AND PROVENANCE")
  check("every product module was loaded from the tree under test (none from another checkout)", G.__QE.foreign.size === 0, [...G.__QE.foreign].slice(0, 5))
  check("no network call anywhere in this proof", G.__QE.net === 0, G.__QE.net)
}

main().catch((e) => { failed++; console.log(`  ✗ the guard itself threw: ${(e as Error)?.stack ?? e}`) }).finally(() => {
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QE_PASS" : "WAVE159_QE_FAIL")
  console.log("BLIND SPOTS")
  for (const b of [
    "Evidence class SIMULATED: an in-memory database with the live column names; no live row was read or written, no SQL applied.",
    "award_agent_points_once is a fixture shim (one row per agent / reason / reference); its real once-only lock is m968's, proven by its own guard.",
    "The kernel emit is captured, not run: the guard hands the captured event to the reactor's award hook itself, as lib/kernel/event-reactor.ts does.",
    "approverFor decides who is asked to review; actor SELECTION among them (availability, workload) is lane QA's and is not judged here.",
    "The playbook text is fixed in code and compliance-first; whether it fits a given brokerage's practice is the reviewer's call, which this cannot measure.",
    "Outcome feedback is measured with the delayed-showing detector only; kinds with no metric (pricing, negotiation, expectations) are 'not measured' and never weaken a course.",
    "Inbox evidence and persona ranking are driven by test:wave159-zd3 (P7, LT, P11, PF); this guard does not repeat them.",
    "Renders are judged separately (scripts/preview); these checks read the doors' outputs and the source text only.",
  ]) console.log(`  · ${b}`)
  process.exit(failed === 0 ? 0 : 1)
})
