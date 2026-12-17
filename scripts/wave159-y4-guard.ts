#!/usr/bin/env tsx
/**
 * scripts/wave159-y4-guard.ts   (test:wave159-y4)   — wave 159, round Y, lane 159Y4
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * G159-N10  COACHING MOMENTS — an authorized mentor, an Academy course with a quiz, a proven template; why it fits, the next
 *           action, the link; enrolment and the mentor's check-in only when the AGENT accepts; no client private data to a
 *           coach without existing access PLUS the agent's own grant; no credit for display; a moment with no course has ONE
 *           course AUTHORED for review (wave 159 QZ19 — it was an outline drafted on the third sighting), never published here.
 * G159-N14  KNOWLEDGE ARTICLES — an entitled agent or team drafts, edits their own draft and submits; tenant rules decide
 *           who reviews before it is tenant-public; a team's article never reaches another team or the whole tenant unless
 *           the owning broker widened it; sharing across tenants is opt-in, published, and sanitized.
 *
 * DRIVEN over scripts/in-memory-supabase.ts. SIMULATED — stubbed only: the session client (which user is signed in), the model
 * routers, the provider dispatcher, global fetch (COUNTED; nothing leaves the process), and the Next shims. Every door under
 * test is the real product door: writeCallCoachingInsights (the moment emission), respondToCoachingMomentAction,
 * shareClientWithMentorAction, readSharedClientCardAction, createKnowledgeDraftAction, updateOwnKnowledgeDraftAction,
 * submitKnowledgeForReviewAction, approveLearningModuleAction, publishLearningModuleAction, shareKnowledgeAcrossTenantsAction,
 * withdrawKnowledgeShareAction, createKnowledgeArticle, updateKnowledgeArticle, updateLearningModuleAction and the Academy
 * composer (pickLearningModulesForActor) that a learner's reading goes through.
 *
 * RED AT BASE: `cd <a checkout of the base commit> && W159Y4_ROOT=. npx tsx <this file>` — the moment doors and the knowledge
 * actions do not exist there (every N10/N14 POSITIVE is red), and the three leaks this lane closes are LIVE there (a team
 * module published through the article channel becomes a tenant-wide knowledge_articles row; any staff seat publishes straight
 * into the knowledge base; a team lead approves regulated text).
 *
 * EVERY ABSENCE HAS A POSITIVE CONTROL: "no knowledge_articles row" is asserted next to a flow that DOES create one; "no award"
 * next to a finder that is shown to see a planted award write; "no client detail" next to a scan that is shown to see a planted
 * one; "no draft" next to the threshold that does draft.
 *
 * BLIND SPOTS: RLS is not modelled (the in-memory client admits every row); the cron sweep (runAgentCoaching → moments from
 * weekly stats → adaptation notifications) is covered by its pure parts (momentKindsFromCallFacts, adaptationBrief), not run
 * end to end here; only the tour_offer_rate outcome metric exists, so no "improved" verdict is asserted for any other kind; the
 * tenant's review POLICY is role-based (no settings key), so what is proven is the floor, not a tenant-configurable rule.
 */
import { registerHooks } from "node:module"
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159Y4_ROOT ? resolve(process.env.W159Y4_ROOT) : process.cwd()
let passed = 0, failed = 0
/** A NEGATIVE proves nothing where the door it judges does not exist (it would pass by absence): it is held red until the gate's doors exist. */
const DOORS: Record<string, boolean> = { N10: true, N14: true }
function check(name: string, ok: boolean, detail?: unknown) {
  const gate = /^(N10|N14) NEGATIVE/.exec(name)?.[1]
  if (gate && !DOORS[gate] && !/red at base/.test(name)) { ok = false; detail = "the gate's doors do not exist at this tree, so this absence is not evidence" }
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── the people ──────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159a40`.slice(0, 36)
const B1 = u("b", 1), B2 = u("b", 2)
const T1 = u("7", 1), T2 = u("7", 2)
const U_AGENT = u("a", 1), U_AGENT2 = u("a", 2), U_AGENT3 = u("a", 3), U_TL = u("a", 4), U_BROKER = u("a", 5), U_CO = u("a", 6), U_MENTOR = u("a", 7)
const U_OTHER_BROKER = u("a", 8), U_OTHER_AGENT = u("a", 9), U_CONTACT_SEAT = u("a", 10)
const AG = { agent: u("e", 1), agent2: u("e", 2), agent3: u("e", 3), tl: u("e", 4), mentor: u("e", 7), other: u("e", 9), broker: u("e", 5) }
const C1 = u("c", 1), C2 = u("c", 2)
const COURSE = u("d", 1), COURSE_OTHER_TENANT = u("d", 2), COURSE_OTHER_TEAM = u("d", 3)
const TPL = u("f", 1), TPL_OTHER_TENANT = u("f", 2), TPL_UNPROVEN = u("f", 3), TPL_GLOBAL = u("f", 4)
const QUIZ = [{ q: "What do you do first when a seller says the price is too high?", choices: ["Argue", "Ask what they are comparing to", "Hang up"], correct_idx: 1, explainer: "Questions first." }]
const CLEAN_BODY = "# Opening a buyer consultation\n\n## Ask before you tell\nStart every first meeting by asking what the buyer already knows about the area.\n\n## Close with one next step\nAgree one dated next step before you leave."
const REGULATED_BODY = "# Commission talk\n\nWhen a seller asks about commission, explain that the commission is negotiable and always disclose it in writing before the listing agreement."

function world(opts: { courses?: boolean; templates?: boolean; mentorStatus?: string; refuse?: Record<string, string> } = {}): MemClient {
  const withCourses = opts.courses !== false, withTemplates = opts.templates !== false
  const usr = (id: string, brokerage: string, type: string, team: string | null, first: string) => ({ id, brokerage_id: brokerage, user_type: type, platform_role: null, team_id: team, location_id: null, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}@example.test`, created_at: "2026-01-01T00:00:00.000Z" })
  const ag = (id: string, user: string, brokerage: string, team: string | null) => ({ id, user_id: user, brokerage_id: brokerage, team_id: team, location_id: null, is_active: true, first_name: "A", last_name: "G", email: `${id.slice(0, 6)}@example.test` })
  return memSupabase({
    brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage" }, { id: B2, name: "Other Realty", plan_tier: "brokerage" }],
    users: [
      usr(U_AGENT, B1, "agent", T1, "Ann"), usr(U_AGENT2, B1, "agent", T2, "Bea"), usr(U_AGENT3, B1, "agent", T1, "Cal"),
      usr(U_TL, B1, "team_lead", T1, "Tess"), usr(U_BROKER, B1, "broker", null, "Bo"), usr(U_CO, B1, "compliance_officer", null, "Cora"),
      usr(U_MENTOR, B1, "agent", null, "Mina"), usr(U_OTHER_BROKER, B2, "broker", null, "Xan"), usr(U_OTHER_AGENT, B2, "agent", null, "Yui"),
      usr(U_CONTACT_SEAT, B1, "contact", null, "Cam"),
    ],
    agents: [ag(AG.agent, U_AGENT, B1, T1), ag(AG.agent2, U_AGENT2, B1, T2), ag(AG.agent3, U_AGENT3, B1, T1), ag(AG.tl, U_TL, B1, T1), ag(AG.mentor, U_MENTOR, B1, null), ag(AG.broker, U_BROKER, B1, null), ag(AG.other, U_OTHER_AGENT, B2, null)],
    teams: [{ id: T1, brokerage_id: B1, name: "Team One", team_lead_id: U_TL, location_id: null, deleted_at: null }, { id: T2, brokerage_id: B1, name: "Team Two", team_lead_id: null, location_id: null, deleted_at: null }],
    team_members: [], locations: [], role_assignments: [],
    agent_mentor_relationships: [{ id: u("9", 1), brokerage_id: B1, mentor_agent_id: AG.mentor, mentee_agent_id: AG.agent, status: opts.mentorStatus ?? "active", end_date: null }],
    contacts: [
      { id: C1, contact_id: u("c", 11), brokerage_id: B1, agent_id: AG.agent, first_name: "Sam", last_name: "Buyerson", email: "sam.buyerson@example.test", phone: "+15555550123", buyer_stage: "touring", deleted_at: null },
      { id: C2, contact_id: u("c", 12), brokerage_id: B1, agent_id: AG.agent2, first_name: "Pat", last_name: "Sellers", email: "pat@example.test", phone: "+15555550177", buyer_stage: "browsing", deleted_at: null },
    ],
    learning_modules: [
      ...(withCourses ? [
        { id: COURSE, brokerage_id: B1, team_id: null, title: "Answering a price objection", summary: "How to keep a price conversation open.", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U_BROKER, required: false, display_priority: 5, view_count: 0 },
        // a BETTER-scoring course in ANOTHER tenant and one in ANOTHER team — neither may be offered to Ann
        { id: COURSE_OTHER_TENANT, brokerage_id: B2, team_id: null, title: "Price objection masterclass pricing objection", summary: "price pricing objection", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U_OTHER_BROKER, required: false, display_priority: 9, view_count: 0 },
        { id: COURSE_OTHER_TEAM, brokerage_id: B1, team_id: T2, title: "Team Two price objection playbook pricing", summary: "price pricing objection too high", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U_AGENT2, required: false, display_priority: 9, view_count: 0 },
      ] : []),
    ],
    learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: [],
    template_marketplace: withTemplates ? [
      { id: TPL, template_name: "Price objection reply script", template_type: "script", template_body: "Ask what they are comparing to.", brokerage_id: B1, author_user_id: U_BROKER, visibility: "brokerage_only", rating: 4.6, usage_count: 12, metadata: {} },
      { id: TPL_OTHER_TENANT, template_name: "Price objection killer pricing", template_type: "script", template_body: "x", brokerage_id: B2, author_user_id: U_OTHER_BROKER, visibility: "brokerage_only", rating: 5, usage_count: 99, metadata: {} },
      { id: TPL_UNPROVEN, template_name: "Price objection draft pricing", template_type: "script", template_body: "x", brokerage_id: B1, author_user_id: U_BROKER, visibility: "brokerage_only", rating: 3, usage_count: 1, metadata: {} },
      { id: TPL_GLOBAL, template_name: "Opener script for buyer meetings", template_type: "playbook", template_body: "Ask before you tell.", brokerage_id: B2, author_user_id: U_OTHER_BROKER, visibility: "global", rating: 4.8, usage_count: 20, metadata: {} },
    ] : [],
    plan_tasks: [], showings: [], showing_feedback: [], transactions: [], transaction_deadlines: [], transaction_documents: [], contact_consent_events: [], agent_client_messages: [], mentor_sessions: [],
    tasks: [], notifications: [], agent_action_ledger: [], call_coaching_insights: [], agent_certifications: [],
    ai_tool_usage: [], feature_usage: [], activities: [], communications: [], messages: [],
  }, { uuidIds: true, stampCreatedAt: true, refuse: opts.refuse ?? {} })
}

// ── the seams (installed BEFORE any app module loads) ───────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y4 = {
  mem: world() as MemClient, seat: null as string | null, model: 0, mail: 0, net: 0,
  sess: () => {
    const m = G.__Y4.mem
    return Object.assign(m, { auth: { getUser: async () => ({ data: { user: G.__Y4.seat ? { id: G.__Y4.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } })
  },
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const MODEL = "globalThis.__Y4.model++"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__Y4.sess() }; export async function createServerClient(){ return globalThis.__Y4.sess() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__Y4.sess() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${MODEL}; return { text: "{}" } }; export async function generateObjectRouted(){ ${MODEL}; return { object: {} } }; export async function streamTextRouted(){ ${MODEL}; return { textStream: (async function*(){ yield 'x' })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${MODEL}; return { data: null } }; export async function generateAIText(){ ${MODEL}; return { text: 'stub' } }; export async function generateChatResponse(){ ${MODEL}; return { text: 'stub' } }; export async function generateAIObject(){ ${MODEL}; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": "export async function dispatchEmail(){ globalThis.__Y4.mail++; return { ok: true, sent: true, success: true } }; export async function dispatchSms(){ globalThis.__Y4.mail++; return { ok: true, sent: true, success: true } }",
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
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: `data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`)}`, shortCircuit: true }
  },
})
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE/.test(k)) delete process.env[k]
// Wave 159 round Y review (C1): a coaching moment's state is sealed under a subkey of this key (lib/kernel/agent-coaching.ts sealMoment); with none configured no moment can be written or read.
process.env.SECRETS_ENCRYPTION_KEY = "y4-guard-test-key-not-a-secret-0123456789abcdef"
;(globalThis as any).fetch = async () => { G.__Y4.net++; throw new Error("network disabled in the 159Y4 proof") }

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`    (could not load ${p}: ${(e as Error).message.slice(0, 160)})`); return {} } }
function fresh(seat: string | null, opts: Parameters<typeof world>[0] = {}): MemClient {
  G.__Y4.mem = world(opts); G.__Y4.seat = seat; G.__Y4.model = 0; G.__Y4.mail = 0; G.__Y4.net = 0
  return G.__Y4.mem as MemClient
}
const sit = (seat: string | null) => { G.__Y4.seat = seat }
const rows = (t: string): Row[] => (G.__Y4.mem.tables[t] ?? []) as Row[]
const svc = () => G.__Y4.mem as MemClient
const fn = (mod: any, name: string): ((...a: any[]) => Promise<any>) => (typeof mod?.[name] === "function" ? mod[name] : async () => { throw new Error(`${name} does not exist at this tree`) })
const hasFn = (mod: any, name: string) => typeof mod?.[name] === "function"

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function pureRules(AP: any, AC: any) {
  section("0 · THE PURE RULES (positive control beside every absence)")
  const sync = <T,>(name: string, ...a: any[]): T | null => { try { return typeof AP?.[name] === "function" ? AP[name](...a) : null } catch { return null } }
  const pos = sync<string[]>("regulatedReasons", REGULATED_BODY)
  check("POS regulatedReasons finds commission text (the finder sees the defect it was written for)", Array.isArray(pos) && pos.length > 0, pos)
  check("POS regulatedReasons finds fair-housing steering", (sync<string[]>("regulatedReasons", "This is a perfect fit for families without kids, an adults-only street.") ?? []).length > 0)
  check("NEG regulatedReasons: an ordinary lesson is not flagged", (sync<string[]>("regulatedReasons", CLEAN_BODY) ?? ["x"]).length === 0)
  const samples: Array<[string, string]> = [
    ["an email address", "Write me at sam.buyerson@example.test"], ["a phone number", "Call 850-555-0123 tonight"], ["a street address", "The listing at 123 Palm Street went fast"],
    ["a dollar figure (confidential pricing)", "We sold it for $425,000 cash"], ["a net-sheet, payoff or walk-away figure", "Her net sheet showed the payoff"],
    ["a copyright notice or quoted third-party text", "© 2024 Some Publisher. All rights reserved"], ["a Social Security or account number", "SSN 123-45-6789"],
  ]
  for (const [why, text] of samples) {
    const s = sync<{ ok: boolean; blocked: string[] }>("scanForCrossTenantShare", text)
    check(`POS cross-tenant scan blocks ${why}`, !!s && s.ok === false && s.blocked.includes(why), s)
  }
  check("NEG cross-tenant scan passes a clean lesson", sync<{ ok: boolean }>("scanForCrossTenantShare", CLEAN_BODY)?.ok === true)
  check("scan never returns a 'cleaned' text — it has no redact output at all", Object.keys(sync<object>("scanForCrossTenantShare", "x $5") ?? { x: 1 }).sort().join(",") === "blocked,ok")
  const rr = (m: any, a: any) => sync<string | null>("reviewRefusal", m, a)
  check("NEG a team lead alone cannot decide regulated text", typeof rr({ regulated: true, authoredBy: "x" }, { userId: U_TL, userType: "team_lead" }) === "string")
  check("NEG an author cannot decide their own regulated text (even a broker)", typeof rr({ regulated: true, authoredBy: U_BROKER }, { userId: U_BROKER, userType: "broker" }) === "string")
  check("POS a broker who is not the author may decide regulated text", rr({ regulated: true, authoredBy: U_AGENT }, { userId: U_BROKER, userType: "broker" }) === null)
  check("POS a compliance officer who is not the author may decide regulated text", rr({ regulated: true, authoredBy: U_AGENT }, { userId: U_CO, userType: "compliance_officer" }) === null)
  check("POS a team lead may decide an ordinary (non-regulated) lesson", rr({ regulated: false, authoredBy: U_AGENT }, { userId: U_TL, userType: "team_lead" }) === null)
  const ab = (v: number, body = "# Overview\nsecret sentence one.\n## Price at $400,000\nsecret two.\n## Closing\nsecret three") => sync<{ angle: string; outline: string[]; keepOut: string[] }>("adaptationBrief", { title: "Handling a lowball", body, views: v })
  check("NEG no adaptation brief below the high-performer bar", ab(1) === null)
  const hi = ab(500)
  check("POS a high performer gets an ORIGINAL-adaptation brief (angle + outline + keep-out)", !!hi && hi.angle.length > 20 && hi.outline.length >= 1 && hi.keepOut.length >= 2, hi)
  check("the brief carries headings only: no body sentence, no heading with a figure", !!hi && !/secret/.test(JSON.stringify(hi)) && !hi.outline.some((h) => /\$/.test(h)), hi)
  const kinds = (o: string[]) => (typeof AC?.momentKindsFromCallFacts === "function" ? AC.momentKindsFromCallFacts({ objections: o }) : null)
  check("POS a price objection on a call is a pricing_objection moment", JSON.stringify(kinds(["The price is too high"])) === JSON.stringify(["pricing_objection"]), kinds(["The price is too high"]))
  check("NEG no objections, or ones about nothing teachable, route no moment", Array.isArray(kinds([])) && kinds([]).length === 0 && Array.isArray(kinds(["I need to ask my sister"])) && kinds(["I need to ask my sister"]).length === 0)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const AWARD_TABLE = /point|badge|achievement|reward|xp|gamif|certificat|leaderboard/i
const awardWrites = (writes: Array<{ table: string; op: string }>) => writes.filter((w) => AWARD_TABLE.test(w.table))

async function n10() {
  const CC = await load("lib/voice/call-coaching.ts")
  const AC = await load("lib/kernel/agent-coaching.ts")
  const MS = await load("app/actions/onboarding/mentor-session.ts")
  const route = fn(AC, "routeTeachableMoment"), listMoments = fn(AC, "listMyCoachingMoments"), grant = fn(AC, "grantMentorClientContext"), readCard = fn(AC, "readMentorClientContext")
  const respond = fn(MS, "respondToCoachingMomentAction"), share = fn(MS, "shareClientWithMentorAction"), readShared = fn(MS, "readSharedClientCardAction")
  const emit = fn(CC, "writeCallCoachingInsights")
  const facts = { objections: ["The price is too high for this neighbourhood"], coachingScore: 50 }
  DOORS.N10 = hasFn(AC, "routeTeachableMoment") && hasFn(AC, "listMyCoachingMoments") && hasFn(AC, "grantMentorClientContext") && hasFn(AC, "readMentorClientContext") && hasFn(AC, "listClientsSharedWithMe")
    && hasFn(MS, "respondToCoachingMomentAction") && hasFn(MS, "shareClientWithMentorAction") && hasFn(MS, "readSharedClientCardAction")

  section("N10 POSITIVE · a call's price objection becomes a coaching moment: mentor + quiz-bearing course + proven template, why, next action, links")
  {
    fresh(U_AGENT)
    const e = await drive(() => emit(svc(), { callAnalysisId: u("5", 1), brokerageId: B1, agentId: AG.agent, facts }))
    check("N10 POSITIVE the call insights are written and the moment emission ran (the real writeCallCoachingInsights door)", (e.r as any)?.written > 0, e)
    const tasks = rows("tasks").filter((t) => t.source === "coaching_moment")
    check("N10 POSITIVE exactly one moment task, for THIS agent, tagged with its kind", tasks.length === 1 && tasks[0].assigned_to_agent_id === AG.agent && (tasks[0].tags ?? []).includes("pricing_objection"), tasks.map((t) => ({ a: t.assigned_to_agent_id, tags: t.tags })))
    const plans = (await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT }))).r as any[] | undefined
    const p = plans?.[0]
    check("N10 POSITIVE the agent's list holds the plan (state shown)", !!p && p.state === "shown", p)
    check("N10 POSITIVE it names an authorized mentor (the assigned, active, same-tenant one) with the mentorship link", p?.mentor?.name?.startsWith("Mina") && /mentorship/.test(p?.mentor?.link ?? ""), p?.mentor)
    check("N10 POSITIVE it names the Academy course THIS agent may take (own tenant, tenant-wide) with a quiz and a pass mark", p?.course?.moduleId === COURSE && p.course.questions >= 1 && p.course.passingScore > 0 && /quiz/i.test(p.course.completion), p?.course)
    check("N10 POSITIVE it names the PROVEN template (rated >= 4, used >= 3) the agent is entitled to", p?.template?.id === TPL && p.template.rating >= 4 && p.template.uses >= 3, p?.template)
    check("N10 POSITIVE it says WHY it fits (>= 3 reasons: the moment, the course, the mentor/template) and gives ONE next action", Array.isArray(p?.why) && p.why.length >= 3 && typeof p?.nextAction === "string" && p.nextAction.length > 10, p?.why)
    check("N10 POSITIVE nothing is enrolled and nobody is asked until the agent accepts (0 assignments, 0 mentor tasks)", rows("learning_assignments").length === 0 && rows("tasks").filter((t) => t.source === "coaching_mentor_checkin").length === 0)
    check("N10 POSITIVE the plan declares clientDataShared:false and the stored moment carries none of the caller's words", p?.clientDataShared === false && !/neighbourhood/i.test(JSON.stringify(rows("tasks"))), rows("tasks")[0]?.description)
    check("N10 POSITIVE the routing left a receipt (agent_action_ledger coaching.moment.route)", rows("agent_action_ledger").some((r) => r.action === "coaching.moment.route"), rows("agent_action_ledger").map((r) => r.action))
    const again = await drive(() => emit(svc(), { callAnalysisId: u("5", 2), brokerageId: B1, agentId: AG.agent, facts }))
    check("N10 POSITIVE a second call with the same objection inside the window is the SAME moment, not a second nudge", rows("tasks").filter((t) => t.source === "coaching_moment").length === 1, again)

    // — feedback loop: viewed → accepted
    const id = tasks[0]?.id as string
    const mark = svc().writes.length
    const v = await drive(() => respond(id, "viewed"))
    check("N10 POSITIVE viewed is recorded (state viewed)", (v.r as any)?.ok === true && (v.r as any)?.state === "viewed", v)
    check("N10 NEGATIVE viewing enrols nobody, asks nobody and writes nothing but the moment (+ its receipt)", rows("learning_assignments").length === 0 && svc().writes.slice(mark).every((w) => w.table === "tasks" || w.table === "agent_action_ledger"), svc().writes.slice(mark).map((w) => `${w.op}:${w.table}`))
    sit(U_AGENT2)
    const stranger = await drive(() => respond(id, "accepted"))
    check("N10 NEGATIVE another agent cannot accept someone else's moment", (stranger.r as any)?.ok === false, stranger)
    sit(U_OTHER_BROKER)
    const foreign = await drive(() => respond(id, "accepted"))
    check("N10 NEGATIVE another tenant's seat cannot accept it (tenant comes from the session)", (foreign.r as any)?.ok === false, foreign)
    sit(U_AGENT)
    const mark2 = svc().writes.length
    const a = await drive(() => respond(id, "accepted"))
    check("N10 POSITIVE accepted → enrolled in the course and the mentor asked", (a.r as any)?.ok === true && (a.r as any)?.enrolled === true && (a.r as any)?.mentorAsked === true, a)
    const asg = rows("learning_assignments")
    check("N10 POSITIVE one learning_assignments row: this agent, this course, open (not completed)", asg.length === 1 && asg[0].module_id === COURSE && asg[0].agent_user_id === U_AGENT && asg[0].status === "open" && !asg[0].completed_at, asg)
    const mt = rows("tasks").filter((t) => t.source === "coaching_mentor_checkin")
    check("N10 POSITIVE the mentor gets one check-in TASK that names the agent and the topic", mt.length === 1 && mt[0].assigned_to_agent_id === AG.mentor && /Check in with Ann/.test(mt[0].title ?? "") && /pricing objections/.test(mt[0].title ?? ""), mt)
    check("N10 NEGATIVE the mentor's task carries NO client information (no contact name, email, phone, id)", !/Sam|Buyerson|example\.test|5555550123/.test(JSON.stringify(mt)) && !String(JSON.stringify(mt)).includes(C1), mt)
    check("N10 NEGATIVE accepting awards NOTHING (no points / badge / certification write)", awardWrites(svc().writes.slice(mark2)).length === 0, svc().writes.slice(mark2).map((w) => w.table))
    check("positive control: the award finder DOES see a planted award write", awardWrites([{ table: "agent_points", op: "insert" }, { table: "tasks", op: "insert" }]).length === 1)
    check("N10 NEGATIVE accepting a moment logs NO mentor session — the held-session award (logMentorSession) cannot fire on an accept, a view or a scheduling", !svc().writes.slice(mark2).some((w) => w.table === "mentor_sessions") && rows("mentor_sessions").length === 0, svc().writes.slice(mark2).map((w) => w.table))
    await drive(() => respond(id, "accepted")); await drive(() => respond(id, "ignored"))
    check("N10 NEGATIVE a decision is once-only: accepting again or then ignoring changes nothing (1 assignment, 1 mentor task)", rows("learning_assignments").length === 1 && rows("tasks").filter((t) => t.source === "coaching_mentor_checkin").length === 1)

    // — completion only from persisted, graded evidence
    const st = async () => ((await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT }))).r as any[] | undefined)?.[0]?.state
    check("N10 NEGATIVE enrolled and viewed is NOT completed", (await st()) === "accepted")
    const ar = rows("learning_assignments")[0] ?? {}
    Object.assign(ar, { quiz_score: 95 })
    check("N10 NEGATIVE a score with no completion record is NOT completed", (await st()) === "accepted")
    Object.assign(ar, { status: "completed", completed_at: new Date().toISOString(), quiz_score: null })
    check("N10 NEGATIVE 'completed' with no graded quiz score is NOT completed", (await st()) === "accepted")
    Object.assign(ar, { quiz_score: 90 })
    check("N10 POSITIVE a persisted completed + dated + graded attempt completes the moment", (await st()) === "completed", await st())
  }

  section("N10 POSITIVE/NEGATIVE · ignore closes the moment and asks nobody")
  {
    fresh(U_AGENT)
    const r = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
    const id = (r.r as any)?.plan?.momentId as string
    check("N10 POSITIVE the door routes a moment on its own (a detector other than calls can use it)", (r.r as any)?.ok === true && !!id, r)
    const x = await drive(() => respond(id, "ignored"))
    check("N10 POSITIVE ignored → state ignored, the task is cancelled", (x.r as any)?.ok === true && (x.r as any)?.state === "ignored" && rows("tasks").find((t) => t.id === id)?.status === "cancelled", x)
    check("N10 NEGATIVE ignoring enrols nobody and asks no mentor", rows("learning_assignments").length === 0 && rows("tasks").filter((t) => t.source === "coaching_mentor_checkin").length === 0)
  }

  section("N10 NEGATIVE · no client private data to a coach without existing access PLUS the agent's own grant")
  {
    fresh(U_AGENT)
    const r = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
    const id = (r.r as any)?.plan?.momentId as string
    await drive(() => respond(id, "accepted"))
    sit(U_MENTOR)
    const noGrant = await drive(() => readShared(id, C1))
    check("N10 NEGATIVE the assigned mentor, with NO grant, is refused the client (existing relationship is not enough)", (noGrant.r as any)?.ok === false && !String(JSON.stringify(noGrant.r)).includes("Sam"), noGrant)
    sit(U_AGENT2)
    const otherAgentsContact = await drive(() => share(id, C2))
    check("N10 NEGATIVE another agent cannot even try to share a client through someone else's moment", (otherAgentsContact.r as any)?.ok === false, otherAgentsContact)
    sit(U_AGENT)
    const notMine = await drive(() => share(id, C2))
    check("N10 NEGATIVE the agent cannot share a client that is NOT theirs (the contact gate / ownership refuses it)", (notMine.r as any)?.ok === false, notMine)
    sit(U_CONTACT_SEAT)
    const contactSeat = await drive(() => share(id, C1))
    check("N10 NEGATIVE a contact/client seat cannot grant", (contactSeat.r as any)?.ok === false, contactSeat)
    sit(U_AGENT)
    const g = await drive(() => share(id, C1))
    check("N10 POSITIVE the agent shares ONE of their own clients with a time-boxed grant", (g.r as any)?.ok === true && typeof (g.r as any)?.expiresAt === "string", g)
    sit(U_MENTOR)
    const ok = await drive(() => readShared(id, C1))
    const card = (ok.r as any)?.card
    check("N10 POSITIVE with the grant the mentor reads a REDACTED card (first name + stage)", (ok.r as any)?.ok === true && card?.firstName === "Sam" && card?.stage === "touring", ok)
    check("N10 NEGATIVE the card carries no last name, email, phone or id", !/Buyerson|example\.test|5555550123/.test(JSON.stringify(card)) && !String(JSON.stringify(card)).includes(C1), card)
    const other = await drive(() => readShared(id, C2))
    check("N10 NEGATIVE the grant is for THAT contact only — another contact is refused", (other.r as any)?.ok === false, other)
    for (const [who, label] of [[U_BROKER, "a broker who is not the mentor"], [U_TL, "the agent's team lead"], [U_OTHER_BROKER, "another tenant's broker"]] as Array<[string, string]>) {
      sit(who)
      const x = await drive(() => readShared(id, C1))
      check(`N10 NEGATIVE ${label} cannot read the shared card`, (x.r as any)?.ok === false, x)
    }
    const later = new Date(Date.now() + 15 * 86_400_000)
    const expired = await drive(() => readCard(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, momentId: id, contactId: C1, now: later }))
    check("N10 NEGATIVE the grant EXPIRES on its own (15 days later the same read is refused)", (expired.r as any)?.ok === false, expired)
    const soon = new Date(Date.now() + 2 * 86_400_000)
    const still = await drive(() => readCard(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, momentId: id, contactId: C1, now: soon }))
    check("positive control: two days later the grant still reads (the expiry check is not vacuously refusing)", (still.r as any)?.ok === true, still)
    const listShared = fn(AC, "listClientsSharedWithMe")
    const mine = (await drive(() => listShared(svc(), { brokerageId: B1, mentorUserId: U_MENTOR }))).r as any[] | undefined
    check("N10 POSITIVE the mentor's own screen lists the live share (moment + contact id, the agent's name, the topic)", mine?.length === 1 && mine[0].contactId === C1 && mine[0].agentName.startsWith("Ann") && /pricing/.test(mine[0].topic), mine)
    check("N10 NEGATIVE the list carries no client name, email or phone", !/Sam|Buyerson|example\.test|5555550123/.test(String(JSON.stringify(mine))), mine)
    check("N10 NEGATIVE nobody but the mentor sees the list (a broker's list is empty)", ((await drive(() => listShared(svc(), { brokerageId: B1, mentorUserId: U_BROKER }))).r as any[] | undefined)?.length === 0)
    check("N10 NEGATIVE an expired share is no longer listed", ((await drive(() => listShared(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, now: later }))).r as any[] | undefined)?.length === 0)
    void grant
  }
  {
    fresh(U_AGENT, { mentorStatus: "cancelled" })
    const r = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
    check("N10 NEGATIVE a CANCELLED mentor relationship offers no mentor and creates no mentor task on accept", (r.r as any)?.plan?.mentor === null, (r.r as any)?.plan?.mentor)
    await drive(() => respond((r.r as any)?.plan?.momentId, "accepted"))
    check("N10 NEGATIVE … and no check-in task exists", rows("tasks").filter((t) => t.source === "coaching_mentor_checkin").length === 0)
  }

  section("N10 NEGATIVE · what may be offered: own tenant, own team, proven only")
  {
    fresh(U_AGENT)
    const r = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
    const p = (r.r as any)?.plan
    check("N10 NEGATIVE a better-scoring course of ANOTHER tenant is not offered", p?.course?.moduleId !== COURSE_OTHER_TENANT && p?.course?.moduleId === COURSE, p?.course)
    check("N10 NEGATIVE a better-scoring course of ANOTHER team is not offered", p?.course?.moduleId !== COURSE_OTHER_TEAM, p?.course)
    check("N10 NEGATIVE ANOTHER tenant's brokerage-only template is not offered; an UNPROVEN one (rated 3, used once) is not offered", p?.template?.id === TPL, p?.template)
    check("positive control: the same agent IS offered the tenant-wide course and the proven template (so the exclusions above are not an empty catalog)", p?.course?.moduleId === COURSE && p?.template?.id === TPL)
  }

  // WAVE 159 round QZ (lane QE, QZ19): the owner's ruling "if there is no course then the arbiter creates it with the help of the
  // managers" retired the three-sighting floor and the empty outline. This section asserted that WAYPOINT ("two sightings draft
  // nothing", "the draft has no quiz"); it now asserts the RULE: no adequate course → ONE substantive course, held for a reviewer,
  // reused by every later sighting, never published or assigned by the arbiter. The full chain is test:wave159-qe (QZ19).
  section("N10 · NO course → the arbiter AUTHORS one course for review, never published or assigned (QZ19)")
  {
    fresh(U_AGENT, { courses: false, templates: false })
    const plans: any[] = []
    plans.push((await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r)
    const drafts = rows("learning_modules")
    check("N10 POSITIVE the first sighting with no course has the arbiter author ONE course, linked from the moment", drafts.length === 1 && plans[0]?.plan?.courseDraftId === drafts[0]?.id, { n: drafts.length, id: plans[0]?.plan?.courseDraftId })
    const d = drafts[0] ?? {}
    check("N10 NEGATIVE the course is HELD: pending_review, not published, no model author, tagged with its moment — and completable (a quiz)", d.status === "pending_review" && !d.published_at && d.is_ai_generated === false && (d.gap_tags ?? []).includes("moment:pricing_objection") && Array.isArray(d.quiz_questions) && d.quiz_questions.length >= 3, d)
    check("N10 NEGATIVE nothing was published or assigned from it (0 channel publications, 0 knowledge articles, 0 assignments)", rows("learning_module_channel_publications").length === 0 && rows("knowledge_articles").length === 0 && rows("learning_assignments").length === 0)
    for (const uid of [U_AGENT2, U_AGENT3, U_TL]) plans.push((await drive(() => route(svc(), { brokerageId: B1, agentUserId: uid, kind: "pricing_objection" }))).r)
    check("N10 POSITIVE every later sighting reuses the SAME course (idempotent per tenant + moment)", rows("learning_modules").length === 1 && plans.every((p) => p?.plan?.courseDraftId === d.id), { n: rows("learning_modules").length, ids: plans.map((p) => p?.plan?.courseDraftId) })
    check("N10 NEGATIVE the moment offers no course yet (none is approved) — it says the course is waiting for a reviewer", plans[2]?.plan?.course === null && plans[2]?.plan?.pendingCourse?.state === "waiting_review", { course: plans[2]?.plan?.course, pending: plans[2]?.plan?.pendingCourse })
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const mod = (o: Row): Row => ({ id: u("d", 50 + Math.floor(Math.random() * 40)), brokerage_id: B1, team_id: null, title: "Opening a buyer consultation", summary: "A short opener.", body: CLEAN_BODY, status: "draft", gap_tags: [], stage_tags: [], audience_roles: ["agent"], quiz_questions: null, authored_by: U_AGENT, required: false, display_priority: 1, view_count: 0, channels: [], ...o })

async function n14() {
  const LM = await load("app/actions/learning-modules.ts")
  const AP = await load("app/actions/learning-modules-approvals.ts")
  const KS = await load("app/actions/knowledge/search.ts")
  const CO = await load("lib/learning-router/composer.ts")
  const draft = fn(LM, "createKnowledgeDraftAction"), editOwn = fn(LM, "updateOwnKnowledgeDraftAction"), submit = fn(LM, "submitKnowledgeForReviewAction")
  const publish = fn(LM, "publishLearningModuleAction"), shareX = fn(LM, "shareKnowledgeAcrossTenantsAction"), withdraw = fn(LM, "withdrawKnowledgeShareAction"), updMod = fn(LM, "updateLearningModuleAction")
  const approve = fn(AP, "approveLearningModuleAction")
  const createArt = fn(KS, "createKnowledgeArticle"), updateArt = fn(KS, "updateKnowledgeArticle")
  const pick = fn(CO, "pickLearningModulesForActor")
  DOORS.N14 = ["createKnowledgeDraftAction", "updateOwnKnowledgeDraftAction", "submitKnowledgeForReviewAction", "shareKnowledgeAcrossTenantsAction", "withdrawKnowledgeShareAction"].every((n) => hasFn(LM, n))
  const reads = async (userId: string) => (await drive(() => pick({ supabase: svc(), actorKind: "agent", actorId: userId, limit: 50 }))).r as Array<{ id: string }> | undefined

  section("N14 POSITIVE · an agent drafts, edits their own draft, submits; a reviewer approves; their team learns from it")
  {
    fresh(U_AGENT)
    const d = await drive(() => draft({ title: "Opening a buyer consultation", body: CLEAN_BODY, teamId: T2, brokerageId: B2 } as any))
    const id = (d.r as any)?.id as string
    check("N14 POSITIVE the agent saves a DRAFT (door: createKnowledgeDraftAction)", (d.r as any)?.ok === true && !!id, d)
    const row = () => rows("learning_modules").find((m) => m.id === id) ?? {}
    check("N14 POSITIVE the team comes from the SESSION (the body's teamId:T2 / brokerageId:B2 were ignored): team T1, tenant B1, author = the agent, status draft", row().team_id === T1 && row().brokerage_id === B1 && row().authored_by === U_AGENT && row().status === "draft", row())
    check("N14 POSITIVE the draft left a receipt (knowledge.article.draft)", rows("agent_action_ledger").some((r) => r.action === "knowledge.article.draft"))
    const e = await drive(() => editOwn(id, { body: CLEAN_BODY + "\n\n## One more tip\nSend a recap within the hour." }))
    check("N14 POSITIVE the owner edits their own draft", (e.r as any)?.ok === true && /One more tip/.test(row().body ?? ""), e)
    for (const [who, label] of [[U_AGENT2, "another agent"], [U_TL, "the team lead"], [U_BROKER, "the broker"]] as Array<[string, string]>) {
      sit(who)
      const x = await drive(() => editOwn(id, { body: "overwritten by someone else, long enough to pass the length check" }))
      check(`N14 NEGATIVE ${label} cannot edit the author's draft through the author door`, (x.r as any)?.ok === false && !/overwritten/.test(row().body ?? ""), x)
    }
    sit(U_CONTACT_SEAT)
    const cs = await drive(() => draft({ title: "A client writing an article", body: CLEAN_BODY }))
    check("N14 NEGATIVE a client (contact) seat cannot draft an article", (cs.r as any)?.ok === false, cs)
    sit(U_AGENT)
    const s = await drive(() => submit(id))
    check("N14 POSITIVE the author submits it: pending_review, not regulated, the reviewer named", (s.r as any)?.ok === true && (s.r as any)?.regulated === false && row().status === "pending_review" && /team lead/.test((s.r as any)?.reviewer ?? ""), s)
    const e2 = await drive(() => editOwn(id, { body: "edited after submission to dodge the reviewer, long enough to pass the check" }))
    check("N14 NEGATIVE after submitting, the author can no longer edit it under the reviewer", (e2.r as any)?.ok === false, e2)
    sit(U_AGENT3)
    check("N14 NEGATIVE before approval a teammate is not offered it", !(await reads(U_AGENT3))?.some((m) => m.id === id))
    sit(U_AGENT)
    const self = await drive(() => approve(id))
    check("N14 NEGATIVE the author (an agent seat) cannot approve their own article", (self.r as any)?.ok === false && row().status === "pending_review", self)
    sit(U_AGENT2)
    check("N14 NEGATIVE an agent of ANOTHER team cannot approve it either", ((await drive(() => approve(id))).r as any)?.ok === false)
    sit(U_TL)
    const ap = await drive(() => approve(id))
    check("N14 POSITIVE the author's team lead approves an ordinary team lesson", (ap.r as any)?.ok === true && row().status === "published" && row().approved_by === U_TL && row().team_id === T1, ap)
    // The Academy composer pushes a lesson on a matched signal or when it is universal; the reviewer offers this one to the
    // whole team through the existing editor (audience cleared), and the composer's team scope does the rest.
    const widen = await drive(() => updMod(id, { audienceRoles: [] }))
    check("the team lead (in reach of the team) opens the lesson's audience through the existing editor", (widen.r as any)?.ok === true && row().team_id === T1, widen)
    const mates = await reads(U_AGENT3)
    check("N14 POSITIVE a learner on the SAME team is offered it through the Academy composer", !!mates?.some((m) => m.id === id), mates?.map((m) => m.id))
    const other = await reads(U_AGENT2)
    check("N14 NEGATIVE an agent on ANOTHER team is not offered it", Array.isArray(other) && !other.some((m) => m.id === id), other?.map((m) => m.id))
    const stranger = await reads(U_OTHER_AGENT)
    check("N14 NEGATIVE an agent of ANOTHER tenant is not offered it", !(stranger ?? []).some((m) => m.id === id), stranger?.map((m) => m.id))
    check("positive control: the composer DOES offer the same agent's own team its lesson (so the exclusions are not an empty reader)", !!mates?.some((m) => m.id === id))
    check("N14 NEGATIVE opt-in: nothing was shared outside the brokerage by approving (0 marketplace rows with this source)", !rows("template_marketplace").some((t) => t.template_type === "knowledge_article"))
  }

  section("N14 POSITIVE/NEGATIVE · a TEAM's article never reaches the whole tenant through the article channel")
  {
    fresh(U_TL)
    const tm = mod({ id: u("d", 60), team_id: T1, status: "published", authored_by: U_AGENT })
    const wide = mod({ id: u("d", 61), team_id: null, status: "published", authored_by: U_BROKER, title: "Brokerage-wide opener" })
    rows("learning_modules").push(tm, wide)
    const teamArticle = await drive(() => publish(tm.id, ["article"]))
    check("N14 NEGATIVE the team lead cannot publish a TEAM lesson through the article channel (red at base: it becomes a tenant-wide knowledge_articles row)", (teamArticle.r as any)?.ok === false && rows("knowledge_articles").length === 0 && rows("learning_module_channel_publications").length === 0, { r: teamArticle.r, kb: rows("knowledge_articles").length })
    const teamBlog = await drive(() => publish(tm.id, ["blog", "portal_lesson"]))
    check("N14 NEGATIVE … nor through the blog channel in a mixed publish (the whole publish is refused, not half of it)", (teamBlog.r as any)?.ok === false && rows("knowledge_articles").length === 0 && rows("learning_module_channel_publications").length === 0, teamBlog)
    sit(U_BROKER)
    const byBroker = await drive(() => publish(tm.id, ["article"]))
    check("N14 NEGATIVE even the broker is held: a team lesson reaches the tenant's knowledge base only once the team is cleared on the lesson", (byBroker.r as any)?.ok === false && rows("knowledge_articles").length === 0, byBroker)
    sit(U_TL)
    const portal = await drive(() => publish(tm.id, ["portal_lesson"]))
    check("N14 POSITIVE the team-safe channel (portal lesson) still publishes a team lesson", (portal.r as any)?.ok === true && rows("learning_module_channel_publications").length === 1 && rows("knowledge_articles").length === 0, portal)
    sit(U_BROKER)
    const pub = await drive(() => publish(wide.id, ["article", "portal_lesson"]))
    check("N14 POSITIVE a brokerage-wide lesson published by the broker fans out to the knowledge base AND the portal lesson", (pub.r as any)?.ok === true && (pub.r as any)?.results?.every((x: any) => x.status === "published") && rows("knowledge_articles").length === 1 && rows("learning_module_channel_publications").filter((x) => x.module_id === wide.id).length === 2, { r: pub.r, kb: rows("knowledge_articles").length })
    check("N14 POSITIVE the knowledge article is the tenant's (chat FAQ retrieval reads knowledge_articles by tenant)", rows("knowledge_articles")[0]?.brokerage_id === B1)
    const cleared = await drive(() => updMod(tm.id, { teamId: null } as any))
    const afterClear = await drive(() => publish(tm.id, ["article"]))
    check("N14 POSITIVE once the owning broker CLEARS the team, the article channel is open for that lesson", (cleared.r as any)?.ok === true && (afterClear.r as any)?.ok === true && rows("knowledge_articles").length === 2, { cleared: cleared.r, after: afterClear.r })
  }

  section("N14 NEGATIVE · straight into the knowledge base is a reviewer's act (the Knowledge Base screen's own door)")
  {
    const input = (extra: Row = {}) => ({ title: "Escrow basics", slug: `escrow-basics-${Math.random().toString(36).slice(2, 7)}`, content: CLEAN_BODY, excerpt: "short", category: "general", ...extra })
    fresh(U_AGENT)
    const asDraft = await drive(() => createArt(input({ status: "draft" })))
    check("positive control: an agent CAN save a knowledge article as a DRAFT through the same door", !asDraft.threw && rows("knowledge_articles").length === 1 && rows("knowledge_articles")[0].status === "draft", asDraft)
    const before = rows("knowledge_articles").length
    const pubAgent = await drive(() => createArt(input({ status: "published" })))
    check("N14 NEGATIVE an AGENT cannot create a PUBLISHED knowledge article (red at base: any staff seat could)", !!pubAgent.threw && rows("knowledge_articles").length === before, pubAgent)
    sit(U_TL)
    const pubTl = await drive(() => createArt(input({ status: "published" })))
    check("N14 NEGATIVE a TEAM LEAD cannot either", !!pubTl.threw && rows("knowledge_articles").length === before, pubTl)
    const draftId = rows("knowledge_articles")[0]?.id as string
    sit(U_AGENT)
    const upAgent = await drive(() => updateArt(draftId, { status: "published" }))
    check("N14 NEGATIVE an agent cannot flip a draft to published (updateKnowledgeArticle)", !!upAgent.threw && rows("knowledge_articles")[0].status === "draft", upAgent)
    sit(U_BROKER)
    const pubBroker = await drive(() => createArt(input({ status: "published" })))
    check("N14 POSITIVE a broker publishes a (non-regulated) article directly", !pubBroker.threw && rows("knowledge_articles").filter((a) => a.status === "published").length === 1, pubBroker)
    const regBroker = await drive(() => createArt(input({ status: "published", title: "Commission talk", content: REGULATED_BODY })))
    check("N14 NEGATIVE a broker cannot publish REGULATED text they wrote themselves", !!regBroker.threw, regBroker)
  }

  section("N14 NEGATIVE · REGULATED text needs a tenant-wide reviewer who is not the author")
  {
    fresh(U_AGENT)
    const d = await drive(() => draft({ title: "Talking about commission", body: REGULATED_BODY }))
    const id = (d.r as any)?.id as string
    const s = await drive(() => submit(id))
    check("N14 POSITIVE submitting regulated text FLAGS it with its reasons and names a broker/administrator/compliance reviewer", (s.r as any)?.regulated === true && (s.r as any)?.reasons?.length >= 1 && /compliance officer/.test((s.r as any)?.reviewer ?? ""), s)
    sit(U_TL)
    // seeded directly so the leak is judged on the approval door itself (it exists at base; the draft door does not)
    const regTeam = mod({ id: u("d", 71), team_id: T1, status: "pending_review", authored_by: U_AGENT, title: "Talking about commission", body: REGULATED_BODY })
    rows("learning_modules").push(regTeam)
    const tlSeeded = await drive(() => approve(regTeam.id))
    check("N14 NEGATIVE the team lead cannot approve a team's regulated lesson on the approval door (red at base: the lead approved anything of their team)", (tlSeeded.r as any)?.ok === false && rows("learning_modules").find((m) => m.id === regTeam.id)?.status === "pending_review", tlSeeded)
    const tl = await drive(() => approve(id))
    check("N14 NEGATIVE the team lead cannot approve regulated text (red at base: a lead approved anything of their team)", (tl.r as any)?.ok === false && rows("learning_modules").find((m) => m.id === id)?.status === "pending_review", tl)
    const tlEdit = await drive(() => updMod(id, { status: "published" } as any))
    check("N14 NEGATIVE … nor publish it through the module editor", (tlEdit.r as any)?.ok === false && rows("learning_modules").find((m) => m.id === id)?.status === "pending_review", tlEdit)
    sit(U_BROKER)
    const brokerOwn = mod({ id: u("d", 70), team_id: null, status: "pending_review", authored_by: U_BROKER, title: "Broker on commission", body: REGULATED_BODY })
    rows("learning_modules").push(brokerOwn)
    const own = await drive(() => approve(brokerOwn.id))
    check("N14 NEGATIVE a broker cannot approve their OWN regulated article", (own.r as any)?.ok === false && rows("learning_modules").find((m) => m.id === brokerOwn.id)?.status === "pending_review", own)
    const pubOwn = await drive(() => publish(brokerOwn.id, ["portal_lesson"]))
    check("N14 NEGATIVE … nor publish it through the publisher", (pubOwn.r as any)?.ok === false, pubOwn)
    sit(U_BROKER)
    const byBroker = await drive(() => approve(id))
    check("N14 POSITIVE a broker who is not the author approves the agent's regulated article — team lead refusal was about the seat, not the text", (byBroker.r as any)?.ok === true && rows("learning_modules").find((m) => m.id === id)?.status === "published", byBroker)
  }

  section("N14 · CROSS-TENANT sharing is opt-in, published, sanitized (N14 NEGATIVE)")
  {
    fresh(U_BROKER)
    const clean = mod({ id: u("d", 80), team_id: null, status: "published", authored_by: U_AGENT, approved_by: U_BROKER, title: "Opening a buyer consultation", body: CLEAN_BODY })
    const pii = mod({ id: u("d", 81), team_id: null, status: "published", authored_by: U_AGENT, approved_by: U_BROKER, title: "How we won the Palm deal", body: "We sold 123 Palm Street for $425,000. Call Sam at 850-555-0123 or sam@example.test for the story." })
    const unpub = mod({ id: u("d", 82), team_id: null, status: "pending_review", authored_by: U_AGENT })
    const team = mod({ id: u("d", 83), team_id: T1, status: "published", authored_by: U_AGENT, approved_by: U_TL })
    const regSelf = mod({ id: u("d", 84), team_id: null, status: "published", authored_by: U_BROKER, approved_by: U_BROKER, title: "Commission notes", body: REGULATED_BODY })
    rows("learning_modules").push(clean, pii, unpub, team, regSelf)
    check("N14 NEGATIVE opt-in: with nothing chosen, nothing is in the shared library", rows("template_marketplace").filter((t) => t.template_type === "knowledge_article").length === 0)
    const marketBefore = rows("template_marketplace").length
    const refusals: Array<[string, string, (r: any) => boolean]> = [
      [pii.id, "text with a street address, a dollar figure, a phone and an email is refused whole and says what to remove", (r) => r?.ok === false && Array.isArray(r.blocked) && r.blocked.length >= 3],
      [unpub.id, "an UNPUBLISHED article is refused", (r) => r?.ok === false],
      [team.id, "a TEAM's article is refused until the team is cleared", (r) => r?.ok === false],
      [regSelf.id, "regulated text with no independent reviewer on record is refused", (r) => r?.ok === false],
    ]
    for (const [mid, label, okf] of refusals) {
      const x = await drive(() => shareX(mid))
      check(`N14 NEGATIVE ${label}`, okf(x.r) && rows("template_marketplace").length === marketBefore, x)
    }
    for (const [who, label] of [[U_AGENT, "an agent seat"], [U_TL, "a team lead"], [U_OTHER_BROKER, "ANOTHER tenant's broker (the module id is not theirs)"], [U_CONTACT_SEAT, "a client seat"]] as Array<[string, string]>) {
      sit(who)
      const x = await drive(() => shareX(clean.id))
      check(`N14 NEGATIVE ${label} cannot share the clean article outside the brokerage`, (x.r as any)?.ok === false && rows("template_marketplace").length === marketBefore, x)
    }
    sit(U_BROKER)
    const ok = await drive(() => shareX(clean.id))
    const t = rows("template_marketplace").find((r) => r.template_type === "knowledge_article")
    check("N14 POSITIVE a tenant-wide seat opts a clean, published, team-less article IN: one global shared row", (ok.r as any)?.ok === true && !!t && t.visibility === "global" && t.template_name === clean.title, { ok: ok.r, t })
    check("N14 POSITIVE the shared row records the source, the person who opted in, and that it was sanitized", t?.metadata?.source_module_id === clean.id && t?.metadata?.opted_in_by === U_BROKER && t?.metadata?.sanitized === true, t?.metadata)
    check("N14 NEGATIVE the shared row carries no client or contact data (the scan over the stored body is clean)", !/@|\$|\d{3}-\d{3}-\d{4}/.test(JSON.stringify(t ?? {})), t)
    check("N14 POSITIVE the opt-in left a receipt (knowledge.article.share_cross_tenant)", rows("agent_action_ledger").some((r) => r.action === "knowledge.article.share_cross_tenant"))
    const again = await drive(() => shareX(clean.id))
    check("N14 POSITIVE sharing twice updates the one shared row (no duplicates)", (again.r as any)?.ok === true && rows("template_marketplace").filter((r) => r.template_type === "knowledge_article").length === 1, again)
    sit(U_AGENT)
    const wd = await drive(() => withdraw(clean.id))
    check("N14 NEGATIVE an agent cannot withdraw the share", (wd.r as any)?.ok === false && rows("template_marketplace").find((r) => r.template_type === "knowledge_article")?.visibility === "global", wd)
    sit(U_BROKER)
    const w2 = await drive(() => withdraw(clean.id))
    check("N14 POSITIVE the broker opts back out: the shared copy is no longer global", (w2.r as any)?.ok === true && rows("template_marketplace").find((r) => r.template_type === "knowledge_article")?.visibility === "private", w2)
  }
  check("no model, mailer or network call at any N14 door", G.__Y4.model === 0 && G.__Y4.mail === 0 && G.__Y4.net === 0, { model: G.__Y4.model, mail: G.__Y4.mail, net: G.__Y4.net })
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// FOLLOW-UP 1 — the three evidence detectors (delayed_showing, expired_consent, missed_document), driven through the REAL weekly
// sweep (runAgentCoaching → runMomentSweep → detectors → routeTeachableMoment). `now` is the real clock; every seeded time is an
// OFFSET from it (never a calendar date).
const DAY = 86_400_000
const iso = (now: Date, offsetDays: number) => new Date(now.getTime() + offsetDays * DAY).toISOString()
const dayOnly = (now: Date, offsetDays: number) => iso(now, offsetDays).slice(0, 10)
const kindTasks = (kind: string) => rows("tasks").filter((t) => t.source === "coaching_moment" && (t.tags ?? []).includes(kind))

async function evidenceDetectors() {
  const AC = await load("lib/kernel/agent-coaching.ts")
  const run = fn(AC, "runAgentCoaching"), listMoments = fn(AC, "listMyCoachingMoments")
  const sweep = async (now: Date) => (await drive(() => run(B1, { now }, svc()))).r as { errors: string[]; moments?: { raised: number; errors: string[] } } | undefined
  const base = (now: Date) => ({ brokerage_id: B1, created_at: iso(now, -30) })
  const showing = (now: Date, o: Row): Row => ({ id: u("5", 40 + Math.floor(Math.random() * 50)), brokerage_id: B1, agent_id: AG.agent, status: "scheduled", scheduled_at: iso(now, -5), completed_at: null, feedback: null, rating: null, buyer_interest_level: null, ...o })

  section("N10 · DETECTOR delayed_showing — a showing past its window with no completion, no outcome and no feedback")
  {
    const now = new Date()
    fresh(U_AGENT)
    const s1 = showing(now, { id: u("5", 31) })
    rows("showings").push(s1)
    const r = await sweep(now)
    const mine = kindTasks("delayed_showing")
    check("N10 POSITIVE a showing 5 days past with nothing recorded raises ONE delayed_showing moment for ITS agent, evidence = the showing id", mine.length === 1 && mine[0].assigned_to_agent_id === AG.agent && String(mine[0].description).includes(s1.id), { n: mine.length, errors: r?.errors })
    const p = (((await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT }))).r as any[]) ?? []).find((m) => m.kind === "delayed_showing")
    check("N10 POSITIVE it carries why it fits and one next action, offers the agent's course/mentor/template exactly as every moment does, and is not yet decided", !!p && p.why.length >= 1 && /showing/i.test(p.nextAction) && p.state === "shown" && p.clientDataShared === false, p)
    check("N10 POSITIVE the sweep reports it raised (moments.raised >= 1)", (r?.moments?.raised ?? 0) >= 1, r?.moments)
    await sweep(now)
    check("N10 POSITIVE running the sweep again the same week does not nudge twice", kindTasks("delayed_showing").length === 1)

    fresh(U_AGENT)
    rows("showings").push(
      showing(now, { id: u("5", 32), status: "completed", completed_at: iso(now, -4) }),
      showing(now, { id: u("5", 33) }),
      showing(now, { id: u("5", 34), scheduled_at: iso(now, -0.04) }),
      showing(now, { id: u("5", 35), status: "cancelled" }),
      showing(now, { id: u("5", 36), rating: 4 }),
      showing(now, { id: u("5", 37), buyer_interest_level: "like_it" }),
      showing(now, { id: u("5", 38), brokerage_id: B2 }),
    )
    rows("showing_feedback").push({ id: u("5", 60), showing_id: u("5", 33), brokerage_id: B1 })
    await sweep(now)
    check("N10 NEGATIVE completed, cancelled, rated, interest-recorded, feedback-answered, too-recent and another tenant's showings raise NO delayed_showing moment", kindTasks("delayed_showing").length === 0, kindTasks("delayed_showing").length)
  }

  section("N10 · DETECTOR missed_document — a deadline past due whose document is not on file")
  {
    const now = new Date()
    const T = u("6", 1)
    fresh(U_AGENT)
    rows("transactions").push({ id: T, brokerage_id: B1, agent_id: AG.agent2 })
    rows("transaction_deadlines").push({ id: u("6", 11), brokerage_id: B1, transaction_id: T, deadline_type: "inspection", deadline_date: dayOnly(now, -3), status: "pending", source_document_id: null, extension_date: null })
    rows("transaction_documents").push({ id: u("6", 21), brokerage_id: B1, transaction_id: T, doc_type: "inspection_report", status: "requested" })
    const r = await sweep(now)
    const mine = kindTasks("missed_document")
    check("N10 POSITIVE a past-due deadline with its document still requested raises a missed_document moment for the DEAL'S agent (not the first agent in the roster)", mine.length === 1 && mine[0].assigned_to_agent_id === AG.agent2, { n: mine.length, to: mine[0]?.assigned_to_agent_id, errors: r?.errors })
    const p = (((await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT2 }))).r as any[]) ?? []).find((m) => m.kind === "missed_document")
    check("N10 POSITIVE it says why and gives one next action", !!p && p.why.length >= 1 && /document|checklist/i.test(p.nextAction), p)

    fresh(U_AGENT)
    const T2 = u("6", 2), T3 = u("6", 3), T4 = u("6", 4), T5 = u("6", 5), T6 = u("6", 6), T7 = u("6", 7)
    rows("transactions").push(...[T2, T3, T4, T5, T6].map((id) => ({ id, brokerage_id: B1, agent_id: AG.agent })), { id: T7, brokerage_id: B2, agent_id: AG.other })
    rows("transaction_deadlines").push(
      { id: u("6", 12), brokerage_id: B1, transaction_id: T2, deadline_type: "x", deadline_date: dayOnly(now, 4), status: "pending", extension_date: null, source_document_id: null },
      { id: u("6", 13), brokerage_id: B1, transaction_id: T3, deadline_type: "x", deadline_date: dayOnly(now, -3), status: "completed", extension_date: null, source_document_id: null },
      { id: u("6", 14), brokerage_id: B1, transaction_id: T4, deadline_type: "x", deadline_date: dayOnly(now, -3), status: "pending", extension_date: null, source_document_id: u("6", 24) },
      { id: u("6", 15), brokerage_id: B1, transaction_id: T5, deadline_type: "x", deadline_date: dayOnly(now, -3), status: "pending", extension_date: null, source_document_id: null },
      { id: u("6", 16), brokerage_id: B1, transaction_id: T6, deadline_type: "x", deadline_date: dayOnly(now, -9), status: "extended", extension_date: dayOnly(now, 3), source_document_id: null },
      { id: u("6", 17), brokerage_id: B2, transaction_id: T7, deadline_type: "x", deadline_date: dayOnly(now, -3), status: "pending", extension_date: null, source_document_id: null },
    )
    rows("transaction_documents").push(
      { id: u("6", 22), brokerage_id: B1, transaction_id: T2, doc_type: "d", status: "requested" },
      { id: u("6", 24), brokerage_id: B1, transaction_id: T4, doc_type: "d", status: "approved" },
      { id: u("6", 26), brokerage_id: B1, transaction_id: T6, doc_type: "d", status: "requested" },
      { id: u("6", 27), brokerage_id: B2, transaction_id: T7, doc_type: "d", status: "requested" },
    )
    await sweep(now)
    check("N10 NEGATIVE a future deadline, a completed one, one whose own document is approved, one past due with nothing owed on the deal, one EXTENDED to a future date, and another tenant's raise NO missed_document moment", kindTasks("missed_document").length === 0, kindTasks("missed_document").map((t) => t.assigned_to_agent_id))
  }

  section("N10 · DETECTOR expired_consent — the consent door says withdrawn or opted out, for a contact the agent works")
  {
    const now = new Date()
    const consent = (o: Row): Row => ({ id: u("8", 40 + Math.floor(Math.random() * 50)), brokerage_id: B1, contact_id: C1, consent_type: "email", consented: true, channels: ["email"], purposes: ["real_estate_services"], created_at: iso(now, -20), ...o })
    fresh(U_AGENT)
    Object.assign(rows("contacts")[0], { last_contacted_at: iso(now, -5) })
    rows("contact_consent_events").push(consent({}), consent({ consent_type: "email_unsubscribe", consented: false, channels: [], purposes: [], created_at: iso(now, -2) }))
    const r = await sweep(now)
    const mine = kindTasks("expired_consent")
    check("N10 POSITIVE a contact the agent contacted 5 days ago whose newest consent row is a WITHDRAWAL raises an expired_consent moment for THEIR agent", mine.length === 1 && mine[0].assigned_to_agent_id === AG.agent && String(mine[0].description).includes(C1), { n: mine.length, errors: r?.errors })
    const p = (((await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT }))).r as any[]) ?? []).find((m) => m.kind === "expired_consent")
    check("N10 POSITIVE it says why and tells the agent to renew through the consent form, not by text or call", !!p && /consent form/i.test(p.nextAction), p?.nextAction)
    check("N10 NEGATIVE the moment names no contact (no name, email, phone) — only the agent's own evidence pointer", !/Sam|Buyerson|example\.test|5555550123/.test(JSON.stringify(p)), p)

    fresh(U_AGENT)
    Object.assign(rows("contacts")[0], { last_contacted_at: iso(now, -5), tcpa_consent: true })
    Object.assign(rows("contacts")[1], { last_contacted_at: iso(now, -5) })
    rows("contact_consent_events").push(consent({}))
    await sweep(now)
    check("N10 NEGATIVE a contact with a live consent on the ledger, and one with NO ledger row (a bare tcpa flag is not a record), raise no expired_consent moment", kindTasks("expired_consent").length === 0, kindTasks("expired_consent").length)

    fresh(U_AGENT)
    Object.assign(rows("contacts")[0], { last_contacted_at: iso(now, -90) })
    rows("contact_consent_events").push(consent({}), consent({ consent_type: "email_unsubscribe", consented: false, channels: [], purposes: [], created_at: iso(now, -2) }))
    await sweep(now)
    check("N10 NEGATIVE a withdrawn contact the agent has NOT contacted inside 30 days is not the agent's moment", kindTasks("expired_consent").length === 0)

    fresh(U_AGENT, { refuse: { contact_consent_events: "permission denied" } })
    Object.assign(rows("contacts")[0], { last_contacted_at: iso(now, -5) })
    const bad = await sweep(now)
    check("N10 NEGATIVE an UNREADABLE consent record raises nothing and SAYS it could not look (never 'no lapse', never a guess)", kindTasks("expired_consent").length === 0 && (bad?.errors ?? []).some((e) => /consent record could not be read/.test(e)), bad?.errors)
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// FOLLOW-UP 2 — the template marketplace: tenant from the SESSION, search text is data.
async function marketplace() {
  const AC2 = await load("app/actions/academy.ts")
  const list = fn(AC2, "getMarketplaceTemplates"), clone = fn(AC2, "cloneTemplate")
  const ids = async (f?: Row) => (((await drive(() => list(f))).r as Array<{ id: string }> | undefined) ?? []).map((t) => t.id)
  const tenantTight = typeof AC2?.getMarketplaceTemplates === "function"

  section("N10 · TEMPLATE MARKETPLACE — another tenant's brokerage_only template is never listed or cloned; the search is not filter syntax")
  fresh(U_AGENT)
  const mine = await ids()
  check("N10 POSITIVE the session's tenant sees its own brokerage_only template and every global one", mine.includes(TPL) && mine.includes(TPL_GLOBAL) && mine.includes(TPL_UNPROVEN), mine)
  check("N10 NEGATIVE … and NOT another tenant's brokerage_only template (red at base: the filter was `visibility in (global, brokerage_only)` and RLS alone kept the rest out)", tenantTight && !mine.includes(TPL_OTHER_TENANT), mine)
  sit(U_OTHER_BROKER)
  const theirs = await ids()
  check("N10 POSITIVE the other tenant sees its own brokerage_only template and the global one", theirs.includes(TPL_OTHER_TENANT) && theirs.includes(TPL_GLOBAL), theirs)
  check("N10 NEGATIVE … and not this tenant's brokerage_only templates", tenantTight && !theirs.includes(TPL) && !theirs.includes(TPL_UNPROVEN), theirs)
  sit(null)
  const anon = await drive(() => list())
  check("N10 NEGATIVE with no session the list holds no brokerage_only template at all (global only)", tenantTight && !anon.threw && !((anon.r as Array<{ id: string }>) ?? []).some((t) => t.id === TPL || t.id === TPL_OTHER_TENANT), anon)
  sit(U_AGENT)
  const found = await ids({ searchQuery: "Price objection reply" })
  check("N10 POSITIVE a plain search finds the tenant's template by name", found.includes(TPL) && !found.includes(TPL_GLOBAL), found)
  const injected = await drive(() => list({ searchQuery: "zzz,visibility.eq.global,x" }))
  check("N10 NEGATIVE a search with a comma and a filter term in it is DATA: it matches nothing instead of rewriting the filter (red at base: the raw text became `visibility.eq.global`)", tenantTight && !injected.threw && Array.isArray(injected.r) && (injected.r as unknown[]).length === 0, injected)
  const paren = await drive(() => list({ searchQuery: "a),template_name.ilike.%" }))
  check("N10 NEGATIVE … and a bracket / percent in the search cannot widen it either", tenantTight && !paren.threw && Array.isArray(paren.r) && (paren.r as unknown[]).length === 0, paren)
  const own = await drive(() => clone(TPL_OTHER_TENANT))
  check("N10 NEGATIVE cloning ANOTHER tenant's brokerage_only template by its id is 'not found' and writes no playbook (red at base)", (own.r as any)?.error === "Template not found" && rows("plan_tasks").length === 0, own)
  const ok = await drive(() => clone(TPL))
  check("N10 POSITIVE the session's own tenant's template clones into ITS tenant (stamped with the session's brokerage)", (ok.r as any)?.success === true && rows("plan_tasks").length === 1 && rows("plan_tasks")[0].brokerage_id === B1, ok)
  const glob = await drive(() => clone(TPL_GLOBAL))
  check("N10 POSITIVE a global template clones too (positive control for the refusal above)", (glob.r as any)?.success === true && rows("plan_tasks").length === 2, glob)
}

async function main() {
  console.log(`ROOT ${ROOT}`)
  const AP = await load("lib/knowledge/article-publication.ts")
  const AC = await load("lib/kernel/agent-coaching.ts")
  // a section that crashes is a failure with its message — never a silent stop that hides the sections after it
  for (const [name, run] of [["pure rules", () => pureRules(AP, AC)], ["N10", n10], ["N10 detectors", evidenceDetectors], ["N10 marketplace", marketplace], ["N14", n14]] as Array<[string, () => Promise<void>]>) {
    try { await run() } catch (e) { check(`${name} ran to the end`, false, (e as Error).message) }
  }
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "✅ WAVE159_Y4_PASS — coaching moments route help the agent accepts, no client data moves without a grant, and knowledge articles stay with their team until a reviewer and the owner widen them" : "❌ WAVE159_Y4_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("❌ WAVE159_Y4_FAIL (crashed)"); process.exit(1) })
