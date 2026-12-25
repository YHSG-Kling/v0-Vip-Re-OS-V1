#!/usr/bin/env tsx
/**
 * scripts/wave159-zd3-guard.ts — WAVE 159 ROUND Z · LANE ZD3: knowledge and coaching that learn, persona portals, one inbox,
 * journeys per tenant shape. DRIVEN through the real doors over the in-memory database. Evidence class: SIMULATED.
 *
 * Gates (each named in the check text; every gate has positives and negatives; a NEGATIVE whose gate's doors do not exist at the
 * tree under test is held RED — an absence there is not evidence):
 *   Z21   a coaching recommendation is THIS agent's: two agents with different numbers get different, evidence-linked advice
 *         (lib/kernel/agent-coaching.ts getAgentWeeklyReport — the dashboard's door); last cycle's focus is re-measured and a
 *         focus that did not move CHANGES APPROACH; the help leads by the safe-failure ladder (assigned mentor → a course with a
 *         quiz → a proven template → ASK), never an invented resource (routeTeachableMoment + listMyCoachingMoments); the outcome
 *         is measured beyond tour-to-offer (a delayed-showing moment raised by the weekly run, accepted, passed by quiz, and
 *         re-measured 15 days later — runAgentCoaching); a mentor share has a REVOKE door (revokeClientShareAction).
 *   RA11  a recurring portal question becomes a knowledge-article DRAFT (lib/customer-intelligence/website-question-topics.ts
 *         considerCustomerQuestion → draftFaqArticle), an allowed publisher reviews it (app/actions/learning-modules.ts
 *         updateLearningModuleAction), it is in the Academy, a graded quiz completes it (lib/academy/course-completion.ts
 *         recordCourseAttempt) and the award lands once (lib/gamification/award-points.ts awardAgentPointsOnce).
 *   RA14  the same journeys per tenant shape: solo agent, team, single-office brokerage, multi-office brokerage, platform funnel
 *         (a fresh tenant's first week and its first value; a platform-scope question publishes nothing).
 *   P7    one inbox: every thread carries its verified outcome and the owning manager's explanation
 *         (app/actions/ai-communication-hub.ts getConversations), read from the obligation the inbound path opens.
 *   P11   an investor with no stated cap rate is ASKED, never shown 7% / "Buy and Hold"; an investor and a first-time buyer in one
 *         ZIP get different results and next steps (app/actions/ai-client-portal.ts getRecommendedProperties); a stated
 *         criterion is saved by the journey task (app/actions/journey-tasks.ts completeTask).
 *   S6    CLAUDE.md §6: the two getBuyerCoaching exports are one function in two layers — under app/ only the session door
 *         (app/actions/buyer-coaching.ts) reaches the engine, and the coaching page goes through the door.
 *   CDA   (integrator request from lane ZA2) the two CDA review screens never show a refusal CODE: every code a CDA door returns
 *         is told in words with a next step (lib/transactions/cda-signing-policy.ts explainCdaRefusal), a database message or a
 *         record id is never shown, a door's own sentence is kept, and the words decide nothing (the doors do not read them).
 *   CL    (phase 2, item 1) a stalled focus learns from THIS agent's own measured record: two agents with the same stalled leak and
 *         the same help on offer get different next plans, each citing its evidence; no record → the standard step, LABELLED;
 *         an unread record is "could not be read", never "no record" (agent-coaching.ts learnedNextPlan / coachingHistoryFor).
 *   FQ    (phase 2, item 2) a published FAQ answer is MEASURED: repeat askers on its topic in the 30 days after against the 30
 *         days before; keep / revise / retire with the sample shown, "no claim" under the floor, "not measurable yet" when too
 *         recent; revise and retire open a repair task for a person and never take the answer down (website-question-topics.ts
 *         faqAnswerVerdict / measureFaqAnswers / reviewFaqAnswerOnQuestion).
 *   LT    (phase 2, item 3) lead threads in the one inbox: a lead's message opens its obligation, settled by what the lead door
 *         decided (lib/communications/inbound-record.ts openLeadObligation); the lead desk sees its scope and an agent only a
 *         lead that reached her through the qualified / positive-intent gate (lib/kernel/communications.ts leadThreadReach);
 *         every thread carries the contact threads' verified outcome (lib/kernel/completion-tracking.ts inboxThreadOutcome) and
 *         a PROPOSED next action from the arbiter's contract (lib/ai-isa/followup-arbiter.ts proposeLeadThreadNextAction) —
 *         the inbox acts on nothing.
 *   PF    (phase 2, item 4) persona portal fit: results are ordered by the persona's STATED goal and constraints, with a question
 *         when one is unknown and never a default goal; a cap rate comes only from a sourced rent figure and is otherwise HELD
 *         with the reason (lib/portal/persona-config.ts planPersonaRecommendations; the rent comes from the one rent reader,
 *         lib/property/rent-estimate.ts estimateMonthlyRentFromComps, and the arithmetic is capRateFromProviderRent).
 *
 * Doors that are module-internal helpers (learnedNextPlan, faqAnswerVerdict, measureFaqAnswers, peerContextFor,
 * coachingHelpLadder, draftFaqArticle) are not exported — so they add no orphan export — and are detected from the
 * comment-stripped source (`declares`, with its own positive control). Every assertion drives the public entry points.
 *
 * Stubbed (counted, never a product edit): server-only; next/cache; next/headers; lib/supabase/server + service (the in-memory
 * client, the session user is the fixture's seat); lib/ai/models + lib/ai/generate (counted — every proof expects ZERO model
 * calls); lib/providers/dispatch (counted — zero sends); lib/education/skill-freshness-radar loadAgentCompetency (no gaps: the
 * competency model is another lane's proof, and an empty evidence set would otherwise rank a gap for everyone);
 * lib/portal/journey-milestone-events emitJourneyCompletionEvents (recorded, not run); lib/property/rentcast
 * searchRentcastRentalListings (counted, answered from fixture rental listings — no provider call); the RentCast eligibility
 * resolver (the real one by default, which finds no platform key, so the rent lane is DARK; a fixture opens it). The database function
 * award_agent_points_once answers PGRST202 (no database functions in memory — the product's fallback lands the award once over a plain
 * award_agent_points adder; the m968 lock is proven live by scripts/wave159-al-guard.ts §RA11). fetch throws.
 * Fixed clock T0 = 2026-12-02T12:00Z for every door that takes one; the doors that read the wall clock (the inbox reader, the
 * mentor-share actions) are given fixtures that do not depend on it (due times in 2001 and 2099). No write inside the repo tree.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zd3-guard.ts
 * Red at base:  cd <a checkout of the base commit> && W159ZD3_ROOT=. NODE_OPTIONS=--max-old-space-size=3072 npx tsx <abs path to this file>
 *               (from INSIDE that tree: an "@/" import resolves through the working directory's tsconfig, and the last check
 *               fails if any product module loaded from outside the tree under test)
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, resolve, relative } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZD3_ROOT ? resolve(process.env.W159ZD3_ROOT) : process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
/** A NEGATIVE proves nothing where the door it judges does not exist (it would pass by absence): held red until the doors exist. */
const DOORS: Record<string, boolean> = { Z21: false, RA11: false, RA14: false, P7: false, P11: false, CDA: false, CL: false, FQ: false, LT: false, PF: false }
function check(name: string, ok: boolean, detail?: unknown) {
  const gate = /^(Z21|RA11|RA14|P7|P11|CDA|CL|FQ|LT|PF) NEGATIVE/.exec(name)?.[1]
  if (gate && !DOORS[gate]) { detail = `HELD: the ${gate} doors do not exist at this tree, so this absence is not evidence (${ok ? "it would have passed by absence" : "it also fails on its own reading"})`; ok = false }
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 420)}`}`) }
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
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** What the doors returned, kept for the component renders (W159ZD3_RENDER_PROPS=<a file OUTSIDE the tree>): the screens are
 *  rendered from these real outputs, never from hand-written props. Unset → nothing is written. */
const DUMP: Record<string, unknown> = {}

// ── fixed clock ─────────────────────────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000
const T0 = new Date("2026-12-02T12:00:00.000Z")
const at = (days: number) => new Date(T0.getTime() + days * DAY)

// ── the people (every id fixed; hex prefixes only) ─────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159d30`.slice(0, 36)
const B1 = u("b", 1), B2 = u("b", 2), B3 = u("b", 3), B4 = u("b", 4)
const T1 = u("7", 1), T2 = u("7", 2)
const L1 = u("6", 1), L2 = u("6", 2)
const U = { ann: u("a", 1), bea: u("a", 2), cal: u("a", 3), dee: u("a", 4), eve: u("a", 5), fay: u("a", 6), mina: u("a", 7), bo: u("a", 8), tess: u("a", 9), ivy: u("a", 10), finn: u("a", 11), xan: u("a", 12), yui: u("a", 13), sol: u("a", 14), nia: u("a", 15) }
const AG = { ann: u("e", 1), bea: u("e", 2), cal: u("e", 3), dee: u("e", 4), eve: u("e", 5), fay: u("e", 6), mina: u("e", 7), bo: u("e", 8), yui: u("e", 13), sol: u("e", 14), nia: u("e", 15) }
const C = { sam: u("c", 1), pat: u("c", 2), ivy: u("c", 3), finn: u("c", 4), otherInv: u("c", 5) }
const COURSE = u("d", 1), COURSE_T2 = u("d", 2), COURSE_OTHER_TENANT = u("d", 3), COURSE_SHOWING = u("d", 4)
const TPL = u("f", 1), TPL_OTHER_TENANT = u("f", 2)
const QUIZ = [{ q: "What do you do first when a client raises a concern?", choices: ["Argue", "Ask what is behind it", "Hang up"], correct_idx: 1, explainer: "Questions first." }]
const CLEAN_BODY = "# Opening the conversation\n\n## Ask before you tell\nStart by asking what the client already knows.\n\n## Close with one next step\nAgree one dated next step."

/** The B2 fixture (and the shapes'): tours / offers / appointments / no-shows / cold contacts in the 90-day window. */
type Book = { tours: number; offers: number; appts: number; noShows: number; stale: number }
const BOOKS: Record<string, Book> = {
  ann: { tours: 20, offers: 1, appts: 10, noShows: 4, stale: 12 },
  bea: { tours: 10, offers: 0, appts: 5, noShows: 2, stale: 9 },
  cal: { tours: 10, offers: 3, appts: 6, noShows: 0, stale: 2 },
  dee: { tours: 8, offers: 2, appts: 6, noShows: 1, stale: 3 },
  eve: { tours: 12, offers: 1, appts: 8, noShows: 3, stale: 6 },
  fay: { tours: 6, offers: 2, appts: 4, noShows: 0, stale: 1 },
  yui: { tours: 30, offers: 0, appts: 20, noShows: 15, stale: 40 },
  sol: { tours: 9, offers: 0, appts: 6, noShows: 3, stale: 7 },
}

interface WorldOpts { shape?: "multi_office" | "single_office"; ownerOfRecord?: boolean; mentor?: boolean; courses?: boolean; templates?: boolean; refuse?: Record<string, string>; showingsOpen?: boolean }
function world(opts: WorldOpts = {}): MemClient {
  const multi = (opts.shape ?? "multi_office") === "multi_office"
  const office = (l: string | null) => (multi ? l : null)
  const usr = (id: string, brokerage: string, type: string, team: string | null, loc: string | null, first: string) => ({ id, brokerage_id: brokerage, user_type: type, platform_role: null, team_id: team, location_id: loc, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}@example.test`, created_at: "2026-01-01T00:00:00.000Z" })
  const ag = (id: string, user: string, brokerage: string, team: string | null, loc: string | null, first: string) => ({ id, user_id: user, brokerage_id: brokerage, team_id: team, location_id: loc, is_active: true, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}.agent@example.test` })
  const roster: Array<[keyof typeof AG, string, string | null, string | null]> = [
    ["ann", B1, T1, office(L1)], ["bea", B1, T2, office(L1)], ["cal", B1, T1, office(L1)], ["dee", B1, null, office(L1)],
    ["eve", B1, null, office(L2)], ["fay", B1, null, office(L2)], ["mina", B1, null, office(L1)], ["bo", B1, null, null],
    ["yui", B2, null, null], ["sol", B3, null, null], ["nia", B4, null, null],
  ]
  const tours: Row[] = [], offers: Row[] = [], cal: Row[] = [], contacts: Row[] = []
  let k = 0
  for (const [name, book] of Object.entries(BOOKS)) {
    const agentId = (AG as Record<string, string>)[name], userId = (U as Record<string, string>)[name]
    const brokerage = roster.find((r) => r[0] === name)?.[1] as string
    for (let i = 0; i < book.tours; i++) tours.push({ id: u("1", ++k), agent_id: agentId, brokerage_id: brokerage, created_at: `2026-11-${String(1 + (i % 27)).padStart(2, "0")}T15:00:00.000Z` })
    for (let i = 0; i < book.offers; i++) offers.push({ id: u("2", ++k), agent_id: agentId, brokerage_id: brokerage, created_at: `2026-11-${String(2 + (i % 26)).padStart(2, "0")}T15:00:00.000Z` })
    for (let i = 0; i < book.appts; i++) cal.push({ id: u("3", ++k), agent_user_id: userId, brokerage_id: brokerage, status: i < book.noShows ? "no_show" : "completed", start_at: `2026-11-${String(3 + (i % 25)).padStart(2, "0")}T16:00:00.000Z` })
    for (let i = 0; i < book.stale; i++) contacts.push({ id: u("4", ++k), contact_id: u("5", k), brokerage_id: brokerage, agent_id: agentId, first_name: "Cold", last_name: `Contact ${i}`, nurture_status: "active", last_contacted_at: "2026-05-01T00:00:00.000Z", deleted_at: null, tags: [`stale_of:${name}`] })
  }
  const showings = opts.showingsOpen ? [1, 2].map((n) => ({ id: u("8", n), brokerage_id: B1, agent_id: AG.ann, status: "scheduled", scheduled_at: "2026-11-01T15:00:00.000Z", completed_at: null, feedback: null, rating: null, buyer_interest_level: null })) : []
  // `zip` is the live listings column (scripts/schema-snapshot.ts); beds / baths vary so the rent lookups group (gate PF).
  const listing = (n: number, price: number, sqft: number, hoa: number, built: number, golive: string, brokerage = B1, beds = 3, baths = 2) => ({ id: u("9", n), brokerage_id: brokerage, status: "active", address: `${n} Fixture Way`, city: "Fixture Bay", state: "FL", zip: "32583", property_type: "Single Family", list_price: price, sqft, hoa_dues: hoa, year_built: built, bedrooms: beds, bathrooms: baths, go_live_date: golive, created_at: `2026-11-${String(10 + n).padStart(2, "0")}T00:00:00.000Z` })
  return memSupabase({
    brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage", billing_metadata: opts.ownerOfRecord === false ? {} : { provisioning: { owner_user_id: U.bo } } }, { id: B2, name: "Other Realty", plan_tier: "brokerage" }, { id: B3, name: "Solo Fixture", plan_tier: "solo_agent" }, { id: B4, name: "New Fixture", plan_tier: "brokerage" }],
    users: [
      usr(U.ann, B1, "agent", T1, office(L1), "Ann"), usr(U.bea, B1, "agent", T2, office(L1), "Bea"), usr(U.cal, B1, "agent", T1, office(L1), "Cal"), usr(U.dee, B1, "agent", null, office(L1), "Dee"),
      usr(U.eve, B1, "agent", null, office(L2), "Eve"), usr(U.fay, B1, "agent", null, office(L2), "Fay"), usr(U.mina, B1, "agent", null, office(L1), "Mina"),
      usr(U.bo, B1, "broker", null, null, "Bo"), usr(U.tess, B1, "team_lead", T1, office(L1), "Tess"),
      usr(U.ivy, B1, "contact", null, null, "Ivy"), usr(U.finn, B1, "contact", null, null, "Finn"),
      usr(U.xan, B2, "broker", null, null, "Xan"), usr(U.yui, B2, "agent", null, null, "Yui"), usr(U.sol, B3, "broker", null, null, "Sol"), usr(U.nia, B4, "agent", null, null, "Nia"),
    ],
    agents: roster.map(([name, b, team, loc]) => ag(AG[name], (U as Record<string, string>)[name], b, team, loc, name)),
    teams: [{ id: T1, brokerage_id: B1, name: "Team One", team_lead_id: U.tess, location_id: office(L1), deleted_at: null }, { id: T2, brokerage_id: B1, name: "Team Two", team_lead_id: null, location_id: office(L1), deleted_at: null }],
    locations: multi ? [{ id: L1, brokerage_id: B1, name: "North Office" }, { id: L2, brokerage_id: B1, name: "South Office" }] : [],
    team_members: [], role_assignments: [],
    agent_mentor_relationships: opts.mentor === false ? [] : [{ id: u("9", 900), brokerage_id: B1, mentor_agent_id: AG.mina, mentee_agent_id: AG.ann, status: "active", end_date: null }],
    contacts: [
      { id: C.sam, contact_id: u("c", 11), brokerage_id: B1, agent_id: AG.ann, first_name: "Sam", last_name: "Buyerson", email: "sam@example.test", buyer_stage: "touring", contact_persona: "first_time_buyer", nurture_status: "active", last_contacted_at: null, deleted_at: null },
      { id: C.pat, contact_id: u("c", 12), brokerage_id: B1, agent_id: AG.bea, first_name: "Pat", last_name: "Sellers", email: "pat@example.test", buyer_stage: "browsing", nurture_status: "active", last_contacted_at: null, deleted_at: null },
      { id: C.ivy, contact_id: u("c", 13), brokerage_id: B1, agent_id: AG.ann, contact_user_id: U.ivy, first_name: "Ivy", last_name: "Investor", email: "ivy@example.test", contact_persona: "investor", budget_min: null, budget_max: null, metadata: {}, nurture_status: "active", last_contacted_at: null, deleted_at: null },
      { id: C.finn, contact_id: u("c", 14), brokerage_id: B1, agent_id: AG.ann, contact_user_id: U.finn, first_name: "Finn", last_name: "Firsttime", email: "finn@example.test", contact_persona: "first_time_buyer", budget_min: null, budget_max: 400000, metadata: {}, nurture_status: "active", last_contacted_at: null, deleted_at: null },
      { id: C.otherInv, contact_id: u("c", 15), brokerage_id: B2, agent_id: AG.yui, first_name: "Oz", last_name: "Other", email: "oz@example.test", contact_persona: "investor", metadata: {}, nurture_status: "active", last_contacted_at: null, deleted_at: null },
      ...contacts,
    ],
    listings: [
      listing(1, 300000, 2000, 0, 1975, "2026-10-03"), listing(2, 350000, 1400, 250, 2019, "2026-11-22", B1, 2, 1), listing(3, 280000, 1600, 50, 1990, "2026-11-12"), listing(4, 450000, 3000, 0, 2005, "2026-11-27", B1, 4, 3),
      listing(5, 100000, 2000, 0, 1960, "2026-10-01", B2), listing(6, 260000, 1300, 300, 1985, "2026-11-05", B1, 5, 1),
    ],
    tours, offers, calendar_events: cal, transactions: [], buyer_fatigue_scores: [], agent_retention_scores: [],
    learning_modules: opts.courses === false ? [] : [
      { id: COURSE, brokerage_id: B1, team_id: null, title: "Answering a price objection", summary: "How to keep a price conversation open.", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U.bo, required: false, display_priority: 5, view_count: 0 },
      { id: COURSE_T2, brokerage_id: B1, team_id: T2, title: "Team Two price objection playbook", summary: "price objection", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U.bea, required: false, display_priority: 9, view_count: 0 },
      { id: COURSE_OTHER_TENANT, brokerage_id: B2, team_id: null, title: "Price objection masterclass", summary: "price objection", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection", "moment:delayed_showing"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U.xan, required: false, display_priority: 9, view_count: 0 },
      { id: COURSE_SHOWING, brokerage_id: B1, team_id: null, title: "Following up after every showing", summary: "Showing feedback the same day.", body: CLEAN_BODY, status: "published", gap_tags: ["moment:delayed_showing"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U.bo, required: false, display_priority: 5, view_count: 0 },
    ],
    learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: [],
    template_marketplace: opts.templates === false ? [] : [
      { id: TPL, template_name: "Price objection reply script", template_type: "script", template_body: "Ask what they are comparing to.", brokerage_id: B1, author_user_id: U.bo, visibility: "brokerage_only", rating: 4.6, usage_count: 12, metadata: {} },
      { id: TPL_OTHER_TENANT, template_name: "Price objection killer", template_type: "script", template_body: "x", brokerage_id: B2, author_user_id: U.xan, visibility: "brokerage_only", rating: 5, usage_count: 99, metadata: {} },
    ],
    showings, showing_feedback: [], transaction_deadlines: [], transaction_documents: [], contact_consent_events: [],
    agent_client_messages: [], mentor_sessions: [], tasks: [], notifications: [], agent_action_ledger: [], agent_points_log: [],
    call_coaching_insights: [], agent_certifications: [], ai_tool_usage: [], client_portal_activity: [], journey_stage_progress: [],
    conversations: [], manager_completions: [], buyer_stage_coaching: [], property_preferences: [], content_topic_bank: [],
  }, { uuidIds: true, stampCreatedAt: true, refuse: opts.refuse ?? {} })
}

// ── the seams (installed BEFORE any app module loads) ───────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZD3 = {
  mem: null as MemClient | null, seat: null as string | null, model: 0, mail: 0, net: 0, journeyEvents: 0, foreign: new Set<string>(),
  rentals: {} as Record<string, number[]>, rentEligibility: null as Row | null, rentCalls: [] as Row[],
  sess: () => Object.assign(G.__ZD3.mem, {
    auth: { getUser: async () => ({ data: { user: G.__ZD3.seat ? { id: G.__ZD3.seat, email: `${G.__ZD3.seat.slice(0, 8)}@example.test`, user_metadata: {} } : null }, error: null }) },
    rpc: async (name: string, args: Row) => {
      // TOMBSTONE (wave 159, lane AL — RA11): a FIXTURE SHIM of public.award_agent_points_once stood here — it re-implemented the
      // once-only lock in memory (one row per agent / reason / reference), so the award's replay-safety was the shim's, not the
      // product's. Survivor of the LOCK: the database function itself, public.award_agent_points_once (supabase/migrations/
      // m968-gamification-awards-come-from-the-server-only.sql, applied live), proven by the rolled-back live probe recorded in
      // scripts/wave159-al-guard.ts §RA11 (two awards with one reference: first=false, second=true, one ledger row; 0 rows left).
      // Here the in-memory client has no database functions: award_agent_points_once answers PGRST202, so the product's own
      // read-then-write fallback (lib/gamification/award-points.ts awardAgentPointsOnce) is what lands the award once; the plain
      // adder below (m484's award_agent_points) only inserts and totals — it knows nothing about "once".
      const m = G.__ZD3.mem as MemClient
      if (name !== "award_agent_points") return { data: null, error: { message: `could not find the function public.${name}`, code: "PGRST202" } }
      const log = (m.tables.agent_points_log ??= [])
      const brokerage = (m.tables.agents ?? []).find((a) => a.id === args.p_agent_id)?.brokerage_id ?? null
      if (!brokerage) return { data: null, error: { message: "agent not found", code: "P0001" } }
      const id = `00000000-0000-4000-8000-${String(log.length + 1).padStart(12, "0")}`
      log.push({ id, agent_id: args.p_agent_id, brokerage_id: brokerage, points: args.p_points, reason: args.p_reason, reference_type: args.p_reference_type, reference_id: args.p_reference_id, created_at: new Date().toISOString() })
      const total = log.filter((r) => r.agent_id === args.p_agent_id).reduce((s, r) => s + Number(r.points), 0)
      return { data: { brokerage_id: brokerage, points_added: args.p_points, new_total: total, log_id: id }, error: null }
    },
  }),
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const ROOT_URL = pathToFileURL(ROOT.endsWith("/") ? ROOT : `${ROOT}/`).href
const MODEL = "globalThis.__ZD3.model++"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__ZD3.sess() }; export async function createServerClient(){ return globalThis.__ZD3.sess() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__ZD3.sess() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${MODEL}; return { text: "{}" } }; export async function generateObjectRouted(){ ${MODEL}; return { object: {} } }; export async function streamTextRouted(){ ${MODEL}; return { textStream: (async function*(){ yield 'x' })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${MODEL}; return { data: null } }; export async function generateAIText(){ ${MODEL}; return { text: 'stub' } }; export async function generateChatResponse(){ ${MODEL}; return { text: 'stub' } }; export async function generateAIObject(){ ${MODEL}; return { success: true, object: {} } }; export function bookedGenerateObject(){ return async () => { ${MODEL}; return { object: {} } } }`,
  "lib/providers/dispatch.ts": "export async function dispatchEmail(){ globalThis.__ZD3.mail++; return { ok: true, sent: true, success: true } }; export async function dispatchSms(){ globalThis.__ZD3.mail++; return { ok: true, sent: true, success: true } }",
  "lib/education/skill-freshness-radar.ts": "export async function loadAgentCompetency(){ return { gaps: [] } }",
  "lib/portal/journey-milestone-events.ts": "export async function emitJourneyCompletionEvents(){ globalThis.__ZD3.journeyEvents++; return { emitted: [], errors: [] } }",
  // Gate PF: the PROVIDER edge of the one rent reader (lib/property/rent-estimate.ts) — counted, fed by the fixture's rental
  // rows, never a network call. The reader's own median / floor / reasons run for real above it.
  "lib/property/rentcast.ts": "export async function searchRentcastRentalListings(p){ const z = globalThis.__ZD3; const f = (p && p.filters) || {}; z.rentCalls.push({ zip: f.zipCode ?? null, beds: f.bedroomsMin ?? null, systemSource: p && p.systemSource || null, brokerageId: p && p.brokerageId || null, contactId: p && p.contactId || null }); const rents = z.rentals[String(f.zipCode) + '|' + String(f.bedroomsMin)] || []; return { success: true, listings: rents.map((r, i) => ({ externalId: 'comp-' + i, address: i + ' Comp Street', city: null, state: null, zip: null, price: r, bedrooms: f.bedroomsMin ?? null, bathrooms: null, squareFeet: null, yearBuilt: null, propertyType: null, daysOnMarket: null, status: 'Active', photoUrl: null, mlsNumber: null, mlsName: null, source: 'rentcast' })) } }",
}
/** Gate PF: the eligibility gate runs FOR REAL (no platform key in this proof → the lane is dark) unless a fixture opens it. */
const ELIGIBILITY_URL = "lib/property/rentcast-eligibility.ts"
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
    // The tree under test must be the tree that LOADS: an "@/" import resolves through the tsconfig of the working directory,
    // so a run pointed at another tree from this one would test this tree's modules under that tree's name. Counted, and judged.
    if (path.startsWith("file:") && !path.includes("/node_modules/") && /\/(app|lib|components|hooks)\//.test(path) && !path.startsWith(ROOT_URL)) G.__ZD3.foreign.add(path)
    if (path === realUrl(ELIGIBILITY_URL)) return { url: `data:text/javascript,${encodeURIComponent(`import * as __real from ${JSON.stringify(realUrl(ELIGIBILITY_URL))}; export * from ${JSON.stringify(realUrl(ELIGIBILITY_URL))}; export async function resolveRentcastEligibility(a){ const f = globalThis.__ZD3.rentEligibility; return f ? f : __real.resolveRentcastEligibility(a) }`)}`, shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: `data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`)}`, shortCircuit: true }
  },
})
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE/.test(k)) delete process.env[k]
// A coaching moment's state is sealed under a subkey of this key (lib/kernel/agent-coaching.ts sealMoment); a fixture value, not a secret.
process.env.SECRETS_ENCRYPTION_KEY = "zd3-guard-test-key-not-a-secret-0123456789abcdef"
;(globalThis as any).fetch = async () => { G.__ZD3.net++; throw new Error("network disabled in the 159ZD3 proof") }

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`    (could not load ${p}: ${(e as Error).message.slice(0, 160)})`); return {} } }
function fresh(seat: string | null, opts: WorldOpts = {}): MemClient {
  G.__ZD3.mem = world(opts); G.__ZD3.seat = seat; G.__ZD3.model = 0; G.__ZD3.mail = 0; G.__ZD3.net = 0; G.__ZD3.journeyEvents = 0
  G.__ZD3.rentals = {}; G.__ZD3.rentEligibility = null; G.__ZD3.rentCalls = []
  return G.__ZD3.sess() as MemClient
}
const sit = (seat: string | null) => { G.__ZD3.seat = seat }
const rows = (t: string): Row[] => (G.__ZD3.mem.tables[t] ?? []) as Row[]
const svc = () => G.__ZD3.sess() as MemClient
const fn = (mod: any, name: string): ((...a: any[]) => Promise<any>) => (typeof mod?.[name] === "function" ? mod[name] : async () => { throw new Error(`${name} does not exist at this tree`) })
const hasFn = (mod: any, name: string) => typeof mod?.[name] === "function"
/** A door that is a module-internal helper (not exported, so it adds no orphan export): present when the comment-stripped
 *  source DECLARES it. Only a door detector — every assertion drives the public entry points. */
const declares = (file: string, name: string) => new RegExp(`(^|[^A-Za-z0-9_$.])function\\s+${name}\\s*[(<]`).test(stripComments(raw(file)))
/** A person never reads a stored key: snake_case words or a uuid in rendered text is a leak. */
const ENUM_OR_UUID = /\b[a-z]+_[a-z_]+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function main() {
  console.log(`wave159-zd3 guard — tree under test: ${ROOT}`)
  const ACF = "lib/kernel/agent-coaching.ts", WQF = "lib/customer-intelligence/website-question-topics.ts"
  const AC = await load(ACF)
  const MS = await load("app/actions/onboarding/mentor-session.ts")
  const PC = await load("lib/portal/persona-config.ts")
  const WQ = await load("lib/customer-intelligence/website-question-topics.ts")
  const SP = await load("lib/transactions/cda-signing-policy.ts")
  DOORS.Z21 = declares(ACF, "coachingHelpLadder") && hasFn(AC, "revokeMentorClientContext") && hasFn(MS, "revokeClientShareAction") && declares(ACF, "peerContextFor")
  DOORS.RA11 = declares(WQF, "draftFaqArticle")
  DOORS.RA14 = declares(ACF, "peerContextFor") && declares(WQF, "draftFaqArticle") && declares(ACF, "coachingHelpLadder")
  // P7's rule moved to the obligation module in phase 2 (one rule for contact AND lead threads); either home is the door.
  DOORS.P7 = /function inboxThreadOutcome\(/.test(stripComments(raw("app/actions/ai-communication-hub.ts")) + stripComments(raw("lib/kernel/completion-tracking.ts")))
  DOORS.P11 = hasFn(PC, "planPersonaRecommendations") && hasFn(PC, "statedInvestorCriteriaFromForm")
  DOORS.CDA = hasFn(SP, "explainCdaRefusal") && hasFn(SP, "cdaMissingDocWords")
  DOORS.CL = declares(ACF, "learnedNextPlan")
  DOORS.FQ = declares(WQF, "faqAnswerVerdict") && declares(WQF, "measureFaqAnswers")
  const ARB = await load("lib/ai-isa/followup-arbiter.ts"), CTK = await load("lib/kernel/completion-tracking.ts")
  DOORS.LT = hasFn(ARB, "proposeLeadThreadNextAction") && hasFn(CTK, "inboxThreadOutcome")
  const RE = await load("lib/property/rent-estimate.ts")
  DOORS.PF = hasFn(PC, "planPersonaRecommendations") && hasFn(RE, "capRateFromProviderRent")
  console.log(`  doors present: ${Object.entries(DOORS).map(([g, v]) => `${g}=${v ? "yes" : "no"}`).join(" ")}`)
  check("door detector positive control: a declared function is seen, a name only in a comment or a longer name is not", declares(ACF, "runAgentCoachingForAgent") && !declares(ACF, "zd3NoSuchDoor") && !declares(ACF, "learnedNextPla") && !new RegExp(`function\\s+zd3Commented\\s*\\(`).test(stripComments("// function zd3Commented() {}\nconst x = 1")))

  await z21Weekly(AC)
  await z21Ladder(AC)
  await z21Revoke(AC, MS)
  await z21Outcome(AC)
  await clLearns(AC)
  await ra11(WQ)
  await fqMeasures(WQ)
  await ra14(AC, WQ)
  await p7()
  await ltLeads(ARB)
  await p11(PC)
  await pfFit(PC, RE)
  await s6()
  await cdaWords(SP)

  section("STUBS AND SIDE EFFECTS")
  check("no model call was made by any door in this proof (every number came from a row)", G.__ZD3.model === 0, G.__ZD3.model)
  check("nothing was sent and no network was touched", G.__ZD3.mail === 0 && G.__ZD3.net === 0, { mail: G.__ZD3.mail, net: G.__ZD3.net })
  check("every product module that loaded came from the tree under test (run from inside it: cd <tree> && W159ZD3_ROOT=. …)", G.__ZD3.foreign.size === 0, [...G.__ZD3.foreign].slice(0, 5))

  const dumpTo = process.env.W159ZD3_RENDER_PROPS
  if (dumpTo) {
    const target = resolve(dumpTo)
    if (target.startsWith(resolve(process.cwd())) || target.startsWith(ROOT)) console.log(`  (render props NOT written: ${target} is inside the tree)`)
    else { writeFileSync(target, JSON.stringify(DUMP, null, 2)); console.log(`  (render props written outside the tree: ${Object.keys(DUMP).join(", ")})`) }
  }
  if (failed > 0) { console.log(`\nFAILED`); for (const f of fails) console.log(`  ✗ ${f}`) }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_ZD3_PASS" : "WAVE159_ZD3_FAIL")
  console.log(`BLIND SPOTS`)
  for (const b of [
    "Evidence class SIMULATED: an in-memory database with the live column names; no live row was read or written, no SQL applied.",
    "The award's once-only LOCK is the database function public.award_agent_points_once (m968, applied live) — proven by the rolled-back live probe in scripts/wave159-al-guard.ts §RA11; here (no database functions in memory) the product's own read-then-write fallback lands the award once, over a plain adder stub.",
    "The competency model (skill-freshness-radar) is stubbed to no gaps, so a competency gap never competes in these briefs.",
    "Some NEGATIVES state invariants that were already true before this lane (tenant isolation, the asker floor): at a tree without this lane's doors they are HELD red — the detail line says which would have passed by absence.",
    "The mentor-share actions and the inbox reader take no clock: the share is granted and read on the wall clock alike, and the obligations' due times are 2001 and 2099, so neither outcome depends on the day this runs.",
    "The platform funnel's signup → seats → billing → first login is lane ZL's (subscriber_journeys); RA14 here drives only this lane's journeys per shape.",
    "Lead threads: the lead door is stubbed (it records exactly as recordInboundLeadMessage does and returns the verdict given) — its classifier and opt-out writer are other lanes' proofs. The proposal never calls the model: an inbox read is not a decision budget.",
    "The inbox outcome reads up to 500 obligations for the threads on screen; a thread with more history shows its worst open one among those.",
    "A FAQ draft is drafted, never answered: whether a person writes a good answer is not measurable here.",
    "Renders are read from source (the chip, the explanation, the moment card); no browser drove these screens in this guard.",
    "CDA: the refusal codes are DERIVED from the doors' comment-stripped source (an `error:` literal that is a code); a code built at run time from a variable (e.g. a provider's reason passed through) is judged only by the unknown-code rule. The two screens' toasts and gate lines are judged from stripped source; the sibling cards on the CDA page (closing verification, concessions, fees, referral, readiness) call other doors and are not in this gate.",
  ]) console.log(`  · ${b}`)
  if (failed > 0) process.exit(1)
}

// ── Z21 · the weekly brief is THIS agent's, and it learns from last cycle ─────────────────────────────────────────────
async function z21Weekly(AC: any) {
  const report = fn(AC, "getAgentWeeklyReport"), runOne = fn(AC, "runAgentCoachingForAgent")
  section("Z21 POSITIVE · two agents, two different evidence-linked briefs (the B2 baseline, through getAgentWeeklyReport)")
  fresh(null)
  const a = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  const b = (await drive(() => report(AG.bea, { now: T0 }, svc()))).r as any
  DUMP.weeklyAnn = a; DUMP.weeklyBea = b
  // The arithmetic (lib/kernel/agent-coaching.ts composeCoachingBrief): Ann cold book 12/5 = 2.40 > tour-to-offer 1+(0.20-0.05)/0.20 = 1.75 >
  // no-shows 0.40/0.25 = 1.60; Bea tour-to-offer 1+(0.20-0)/0.20 = 2.00 > cold book 9/5 = 1.80 > no-shows 1.60 × 5/9. Neither is at or
  // under her office's median, so no peer discount applies.
  check("Z21 POSITIVE the two agents get DIFFERENT top recommendations (the old brief gave both the same focus line)", !!a && !!b && a.top_recommendation !== b.top_recommendation, { a: a?.top_recommendation, b: b?.top_recommendation })
  // PIN MOVED (wave 159 round QZ pass 8, lane VF): the why names the RUNNER-UP it beat ("Chosen over tour to offer (…) because …"),
  // no longer "<Focus> first:". By the arithmetic above Ann's runner-up is tour to offer (so her focus is the cold book) and Bea's
  // is the cold book (so hers is tour to offer) — the same two facts, read through the runner-up each sentence names.
  check("Z21 POSITIVE Ann's focus is her cold book and the brief says why it beat the runner-up", /^Chosen over tour to offer \(/.test(a?.why_this_focus ?? ""), a?.why_this_focus)
  check("Z21 POSITIVE Bea's focus is tour to offer, with her own reason", /^Chosen over cold book \(/.test(b?.why_this_focus ?? ""), b?.why_this_focus)
  check("Z21 POSITIVE each focus carries its evidence, naming where it came from and her office's median", (a?.focus_evidence ?? []).some((e: string) => /office's median/.test(e)) && (b?.focus_evidence ?? []).some((e: string) => /office's median/.test(e)), { a: a?.focus_evidence, b: b?.focus_evidence })
  check("Z21 POSITIVE Bea's small no-show sample is said, not hidden (5 appointments rank lower until there is more)", (await drive(async () => AC.composeCoachingBrief({ agentId: "x", name: "x", ytdGci: 0, closings: 0, activeDeals: 0, avgHealthScore: null, tours: 0, offers: 0, appointments: 5, noShows: 2, staleContacts: 0, lessonsAssigned: 0, lessonsCompleted: 0, educationCompletionPct: null }))).r?.ranked?.[0]?.evidence?.some((e: string) => /Small sample \(5\)/.test(e)) === true)

  section("Z21 POSITIVE · last cycle's focus is re-measured: unchanged → a different approach; moved → it gives way")
  fresh(null)
  const w1 = await drive(() => runOne(AG.ann, B1, { now: T0 }, svc()))
  const stored = rows("agent_client_messages").find((m) => m.entity_id === AG.ann)
  check("Z21 POSITIVE week one's brief is proposed (gated) and RECORDS its focus beside the week tag", !!stored && /focus:cold_book=12\b/.test(String(stored?.rationale ?? "")), stored?.rationale ?? w1)
  const stuck = (await drive(() => report(AG.ann, { now: at(7) }, svc()))).r as any
  DUMP.weeklyAnnStuck = stuck
  check("Z21 POSITIVE week two, the same cold book: the focus stays and CHANGES APPROACH (never the same sentence twice)", /did not move/.test(stuck?.top_recommendation ?? "") && /change the approach/.test(stuck?.top_recommendation ?? ""), stuck?.top_recommendation)
  check("Z21 POSITIVE the stuck focus's evidence names last week's figure and its verdict", (stuck?.focus_evidence ?? []).some((e: string) => /Last focus \(week .*\): 12 then, 12 now \(unchanged\)/.test(e)), stuck?.focus_evidence)
  for (const c of rows("contacts").filter((x) => (x.tags ?? []).includes("stale_of:ann")).slice(0, 8)) c.last_contacted_at = at(6).toISOString()
  const moved = (await drive(() => report(AG.ann, { now: at(7) }, svc()))).r as any
  check("Z21 POSITIVE week two after eight cold contacts were worked: a strength says the last focus moved, and the focus moves on", (moved?.wins ?? []).some((w: string) => /Last focus is moving: cold book went from 12 to 4/.test(w)) && !/^Cold book/.test(moved?.why_this_focus ?? "x"), { wins: moved?.wins, why: moved?.why_this_focus })
  fresh(null, { refuse: { agent_client_messages: "permission denied (fixture)" } })
  const blind = (await drive(() => report(AG.ann, { now: at(7) }, svc()))).r as any
  check("Z21 NEGATIVE a refused read of last week's brief is 'no prior on record' — never 'did not move' and never 'is moving'", !!blind && !/did not move/.test(blind.top_recommendation ?? "") && !(blind.wins ?? []).some((w: string) => /Last focus/.test(w)), blind)
}

// ── Z21 · the safe-failure ladder (mentor → course → template → ask), through routeTeachableMoment ───────────────────
async function z21Ladder(AC: any) {
  const route = fn(AC, "routeTeachableMoment"), list = fn(AC, "listMyCoachingMoments")
  const planFor = async (userId: string, opts: WorldOpts, kind = "pricing_objection") => {
    fresh(null, opts)
    const r = await drive(() => route(svc(), { brokerageId: userId === U.sol ? B3 : userId === U.nia ? B4 : B1, agentUserId: userId, kind, now: T0 }))
    const plans = (await drive(() => list(svc(), { brokerageId: userId === U.sol ? B3 : userId === U.nia ? B4 : B1, userId }))).r as any[] | undefined
    return { routed: r, plan: plans?.[0] }
  }
  section("Z21 POSITIVE · the help leads with the most personal help that EXISTS, with the facts behind it")
  const full = await planFor(U.ann, {})
  check("Z21 POSITIVE Ann (assigned mentor, a course with a quiz, a proven template): the mentor leads and the course backs it", full.plan?.lead === "mentor" && /Mina/.test(full.plan?.leadReason ?? "") && /Answering a price objection/.test(full.plan?.leadReason ?? ""), full.plan && { lead: full.plan.lead, reason: full.plan.leadReason })
  check("Z21 POSITIVE the recommendation links the authorised mentor, the course (quiz, pass mark) and the proven template", full.plan?.mentor?.name?.startsWith("Mina") && full.plan?.course?.moduleId === COURSE && full.plan?.course?.questions >= 1 && full.plan?.template?.id === TPL, full.plan && { m: full.plan.mentor, c: full.plan.course?.moduleId, t: full.plan.template?.id })
  check("Z21 POSITIVE the source evidence is said in words, from the agent's own record (no id, no client detail)", Array.isArray(full.plan?.evidence) && full.plan.evidence.some((e: string) => /Raised from a call you had/.test(e)) && !full.plan.evidence.some((e: string) => ENUM_OR_UUID.test(e)), full.plan?.evidence)
  const noMentor = await planFor(U.ann, { mentor: false })
  check("Z21 POSITIVE no mentor assigned → the course leads, and the reason names what was missing", noMentor.plan?.lead === "course" && /No mentor is assigned/.test(noMentor.plan?.leadReason ?? ""), noMentor.plan && { lead: noMentor.plan.lead, reason: noMentor.plan.leadReason })
  const noCourse = await planFor(U.ann, { mentor: false, courses: false })
  check("Z21 POSITIVE no mentor and no course with a quiz → the proven template leads", noCourse.plan?.lead === "template" && /Price objection reply script/.test(noCourse.plan?.leadReason ?? ""), noCourse.plan && { lead: noCourse.plan.lead, reason: noCourse.plan.leadReason })
  const nothing = await planFor(U.ann, { mentor: false, courses: false, templates: false })
  DUMP.plans = { mentor: full.plan, course: noMentor.plan, template: noCourse.plan, ask: nothing.plan }
  check("Z21 POSITIVE nothing fits → it ASKS what would help (one question), and names no resource", nothing.plan?.lead === "ask" && typeof nothing.plan?.ask === "string" && /What would help most/.test(nothing.plan.ask) && !nothing.plan.mentor && !nothing.plan.course && !nothing.plan.template, nothing.plan && { lead: nothing.plan.lead, ask: nothing.plan.ask })
  check("Z21 NEGATIVE with nothing in the library the plan invents no course, no template and no mentor", nothing.plan?.lead === "ask" && nothing.plan.course === null && nothing.plan.template === null && nothing.plan.mentor === null, nothing.plan)
  const bea = await planFor(U.bea, {})
  check("Z21 NEGATIVE Bea has no mentor relationship: the mentor never leads her plan (no mentor is borrowed from Ann)", !!bea.plan && bea.plan.lead !== "mentor" && bea.plan.mentor === null, bea.plan && { lead: bea.plan.lead, mentor: bea.plan.mentor })
  check("Z21 NEGATIVE another tenant's course and template (rated higher) are never offered", full.plan?.course?.moduleId !== COURSE_OTHER_TENANT && full.plan?.template?.id !== TPL_OTHER_TENANT && noMentor.plan?.course?.moduleId !== COURSE_OTHER_TENANT)
  // Driven through the door (route, then list), not by calling the ladder helper: Ann has no mentor and no template here,
  // and her record says she already PASSED the one course that teaches this. The course must not lead, and the reason says so.
  fresh(null, { mentor: false, templates: false })
  rows("learning_assignments").push({ id: u("9", 951), brokerage_id: B1, module_id: COURSE, agent_user_id: U.ann, status: "completed", completed_at: "2026-11-01T00:00:00.000Z", quiz_score: 95 })
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", now: T0 }))
  const passed = ((await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r as any[] | undefined)?.[0]
  check("Z21 NEGATIVE a course the agent already passed is never the lead (the same course twice is not new help)", !!passed && passed.lead === "ask" && /already passed/.test(passed.leadReason ?? ""), passed && { lead: passed.lead, reason: passed.leadReason, course: passed.course })
  const notPassed = await planFor(U.ann, { mentor: false, templates: false })
  check("Z21 positive control: the same world WITHOUT her pass leads with that course (so the pass is what moved it)", notPassed.plan?.lead === "course" && notPassed.plan?.course?.moduleId === COURSE, notPassed.plan && { lead: notPassed.plan.lead, course: notPassed.plan.course?.moduleId })
}

// ── Z21 · the revoke door on a mentor share ─────────────────────────────────────────────────────────────────────────
async function z21Revoke(AC: any, MS: any) {
  const route = fn(AC, "routeTeachableMoment"), list = fn(AC, "listMyCoachingMoments"), sharedWithMe = fn(AC, "listClientsSharedWithMe")
  const respond = fn(MS, "respondToCoachingMomentAction"), share = fn(MS, "shareClientWithMentorAction"), readCard = fn(MS, "readSharedClientCardAction"), revoke = fn(MS, "revokeClientShareAction")
  section("Z21 · a mentor share can be ENDED early by the agent who gave it, and only by her")
  fresh(U.ann)
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", now: T0 }))
  const momentId = rows("tasks").find((t) => t.source === "coaching_moment")?.id as string
  await drive(() => respond(momentId, "accepted"))
  const granted = (await drive(() => share(momentId, C.sam))).r as any
  sit(U.mina)
  const before = (await drive(() => readCard(momentId, C.sam))).r as any
  sit(U.ann)
  DUMP.sharePlans = (await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r
  sit(U.mina)
  check("Z21 POSITIVE (setup) the share exists and the mentor reads the redacted card", granted?.ok === true && before?.ok === true && before.card?.firstName === "Sam", { granted, before })
  sit(U.bea)
  const byOther = (await drive(() => revoke(momentId, C.sam))).r as any
  sit(U.mina)
  const byMentor = (await drive(() => revoke(momentId, C.sam))).r as any
  const stillThere = (await drive(() => readCard(momentId, C.sam))).r as any
  check("Z21 NEGATIVE another agent cannot end it, and neither can the mentor (the share stands)", byOther?.ok === false && byMentor?.ok === false && stillThere?.ok === true, { byOther, byMentor, stillThere })
  sit(U.ann)
  const ended = (await drive(() => revoke(momentId, C.sam))).r as any
  check("Z21 POSITIVE the agent ends her own share at once (revokedAt stamped)", ended?.ok === true && ended.alreadyEnded === false && typeof ended.revokedAt === "string", ended)
  check("Z21 POSITIVE ending it leaves a receipt naming the moment and the contact", rows("agent_action_ledger").some((r) => r.action === "coaching.mentor_client_context.revoke" && (r.subject_id === C.sam || JSON.stringify(r).includes(C.sam))), rows("agent_action_ledger").map((r) => r.action))
  sit(U.mina)
  const after = (await drive(() => readCard(momentId, C.sam))).r as any
  const listed = (await drive(() => sharedWithMe(svc(), { brokerageId: B1, mentorUserId: U.mina }))).r as any[]
  check("Z21 NEGATIVE after revoke the mentor reads nothing and her list is empty", after?.ok === false && Array.isArray(listed) && listed.length === 0, { after, listed })
  sit(U.ann)
  const plans = (await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r as any[]
  check("Z21 POSITIVE the agent's own moment no longer lists the client as shared", Array.isArray(plans) && (plans[0]?.sharedClients ?? ["x"]).length === 0, plans?.[0]?.sharedClients)
  const again = (await drive(() => revoke(momentId, C.sam))).r as any
  check("Z21 POSITIVE ending it twice says 'already ended' and writes nothing new", again?.ok === true && again.alreadyEnded === true && again.revokedAt === null, again)
  const never = (await drive(() => revoke(momentId, C.pat))).r as any
  check("Z21 NEGATIVE a client never shared on this moment cannot be 'ended' into a record", never?.ok === false, never)
}

// ── Z21 · the outcome is measured beyond tour-to-offer (a delayed-showing moment, end to end) ─────────────────────────
async function z21Outcome(AC: any) {
  const run = fn(AC, "runAgentCoaching"), list = fn(AC, "listMyCoachingMoments"), feedback = fn(AC, "recordMomentFeedback")
  const CC = await load("lib/academy/course-completion.ts")
  const attempt = fn(CC, "recordCourseAttempt")
  const journey = async (refuseAtMeasure: boolean) => {
    fresh(null, { showingsOpen: true })
    await drive(() => run(B1, { now: T0 }, svc()))
    const plans1 = ((await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r ?? []) as any[]
    const m = plans1.find((p) => p.kind === "delayed_showing")
    if (!m) return { m: null as any, final: null as any }
    await drive(() => feedback(svc(), { brokerageId: B1, userId: U.ann, momentId: m.momentId, event: "accepted", now: T0 }))
    const course = rows("learning_modules").find((x) => x.id === m.course?.moduleId)
    await drive(() => attempt(svc(), { brokerageId: B1, userId: U.ann, module: course ?? { id: "none" }, answers: { 0: 1 }, now: T0 }))
    await drive(() => run(B1, { now: at(1) }, svc()))
    for (const s of rows("showings")) { s.completed_at = at(2).toISOString(); s.status = "completed" }
    const measureDb = refuseAtMeasure ? refusing(svc(), "showings") : svc()
    await drive(() => run(B1, { now: at(17) }, measureDb))
    const final = (((await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r ?? []) as any[]).find((p) => p.momentId === m.momentId)
    return { m, final }
  }
  section("Z21 POSITIVE · a delayed-showing moment is raised with its baseline, completed by quiz, and its outcome measured")
  const ok = await journey(false)
  check("Z21 POSITIVE the weekly run raised a delayed-showing moment with its baseline (two showings past their time)", !!ok.m && (ok.m.evidence ?? []).some((e: string) => /Showings past their time with no feedback was 2 when this was raised/.test(e)), ok.m && ok.m.evidence)
  check("Z21 POSITIVE 15 days after the passing quiz, the same detector re-counts: 2 before, 0 after (improved)", /Showings past their time with no feedback: 2 before, 0 after \(improved\)/.test(ok.final?.outcome ?? ""), ok.final?.outcome)
  // Phase 2: that measured moment is now on the record a stalled focus learns from (Ann's cold book stalled since week 49).
  const fed = (await drive(() => fn(AC, "getAgentWeeklyReport")(AG.ann, { now: at(18) }, svc()))).r as any
  check("CL POSITIVE a measured coaching moment is on the record a stalled focus learns from (a course with a mentor check-in, improved)", (fed?.next_plan?.evidence ?? []).some((e: string) => /^An Academy course with a mentor check-in on showing requests that wait too long: showings past their time with no feedback 2 before, 0 after \(improved\)/.test(e)) && fed?.next_plan?.basis === "learned", fed?.next_plan ?? fed?.top_recommendation)
  const blind = await journey(true)
  check("Z21 NEGATIVE a refused showings read at measurement time is 'not enough data' — never 'improved'", !!blind.final && /not enough data to compare yet/.test(blind.final.outcome ?? "") && !/improved/.test(blind.final.outcome ?? ""), blind.final?.outcome)
  check("Z21 POSITIVE the metrics a moment can be measured on reach beyond tour-to-offer (no-shows, cold book, the three detectors)", Array.isArray(AC.MOMENT_OUTCOME_METRICS) && ["noshow_rate", "stale_contacts", "open_delayed_showing", "open_missed_document", "open_expired_consent"].every((k) => AC.MOMENT_OUTCOME_METRICS.includes(k)), AC.MOMENT_OUTCOME_METRICS)
}
/** The same client with one table refused (RLS-shaped), for a read-time refusal mid-journey. */
function refusing(m: MemClient, table: string): MemClient {
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}

// ── CL · coaching LEARNS from this agent's own outcomes (phase 2): a stalled focus switches to what moved THEIR numbers ──
const COURSE_COLD = u("d", 5)
/** A brief as the door records it (lib/kernel/agent-coaching.ts focusToken): week tag, focus, the approach (`via:`) and every
 *  measured leak (`m:`). The round-trip check below proves the door writes exactly this and reads its own writing back. */
let briefSeq = 0
function recordedBrief(agentId: string, brokerage: string, week: string, createdAt: string, focus: string, play: string, snap: string): Row {
  return { id: u("5", 7000 + ++briefSeq), brokerage_id: brokerage, agent_kind: "recruiting_manager", entity_type: "agent", entity_id: agentId, audience: "agent", status: "pending_approval", subject: "Coaching brief", body: "Weekly coaching brief.", channel: "portal",
    rationale: `AGENT COACHING ${week} — agent:${agentId} — strengths 0, leaks 2; gated manager-facing coaching brief. — focus:${focus} — via:${play} — m:${snap}`, created_at: createdAt }
}
/** Ann's record: a course on no-shows did NOT move them; time with her mentor DID move tour to offer; last week's cold book stalled. */
const annRecord = (b = B1) => [
  recordedBrief(AG.ann, b, "2026-W46", "2026-11-11T09:00:00.000Z", "no_shows=0.4", "course", "no_shows=0.4,tour_offer=0.05,cold_book=12"),
  recordedBrief(AG.ann, b, "2026-W47", "2026-11-18T09:00:00.000Z", "tour_offer=0.05", "mentor", "no_shows=0.4,tour_offer=0.05,cold_book=12"),
  recordedBrief(AG.ann, b, "2026-W48", "2026-11-25T09:00:00.000Z", "cold_book=12", "standard", "no_shows=0.4,tour_offer=0.3,cold_book=12"),
]
/** Bea's record is the mirror: time with her mentor did NOT move no-shows; a course DID move tour to offer; the same stall. */
const beaRecord = () => [
  recordedBrief(AG.bea, B1, "2026-W46", "2026-11-11T09:00:00.000Z", "no_shows=0.4", "mentor", "no_shows=0.4,tour_offer=0.05,cold_book=9"),
  recordedBrief(AG.bea, B1, "2026-W47", "2026-11-18T09:00:00.000Z", "tour_offer=0.05", "course", "no_shows=0.4,tour_offer=0.05,cold_book=9"),
  recordedBrief(AG.bea, B1, "2026-W48", "2026-11-25T09:00:00.000Z", "cold_book=9", "standard", "no_shows=0.4,tour_offer=0.3,cold_book=9"),
]
/** The same help for both: Mina mentors Ann AND Bea, a cold-book course with a quiz exists, and Bea's tours convert (cold book is her top leak too). */
function sameHelpForBoth(opts: { beaPassedCourse?: boolean } = {}) {
  rows("agent_mentor_relationships").push({ id: u("9", 901), brokerage_id: B1, mentor_agent_id: AG.mina, mentee_agent_id: AG.bea, status: "active", end_date: null })
  rows("learning_modules").push({ id: COURSE_COLD, brokerage_id: B1, team_id: null, title: "Re-engaging a cold contact", summary: "Follow-up that brings a cold contact back.", body: CLEAN_BODY, status: "published", gap_tags: ["leak:cold_book"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U.bo, required: false, display_priority: 5, view_count: 0 })
  for (let i = 0; i < 3; i++) rows("offers").push({ id: u("2", 9100 + i), agent_id: AG.bea, brokerage_id: B1, created_at: "2026-11-20T15:00:00.000Z" })
  if (opts.beaPassedCourse) rows("learning_assignments").push({ id: u("9", 950), brokerage_id: B1, module_id: COURSE_COLD, agent_user_id: U.bea, status: "completed", completed_at: "2026-11-01T00:00:00.000Z", quiz_score: 100 })
}
async function clLearns(AC: any) {
  const report = fn(AC, "getAgentWeeklyReport"), runOne = fn(AC, "runAgentCoachingForAgent")
  section("CL POSITIVE · two agents, the SAME stalled leak and the same help on offer, different records → different next plans")
  fresh(null)
  sameHelpForBoth()
  rows("agent_client_messages").push(...annRecord(), ...beaRecord())
  const a = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  const b = (await drive(() => report(AG.bea, { now: T0 }, svc()))).r as any
  DUMP.weeklyLearnedAnn = a; DUMP.weeklyLearnedBea = b
  check("CL POSITIVE both agents' cold book stalled, so both briefs change approach (the same starting point)", /^Cold book was last focus too and did not move/.test(a?.top_recommendation ?? "") && /^Cold book was last focus too and did not move/.test(b?.top_recommendation ?? ""), { a: a?.top_recommendation, b: b?.top_recommendation })
  check("CL POSITIVE Ann's next approach is time with her mentor, because her own record shows the mentor moved her numbers", /with Mina Fixture, your mentor/.test(a?.top_recommendation ?? "") && a?.next_plan?.basis === "learned" && /time with your mentor has moved your numbers before/.test(a?.next_plan?.label ?? ""), { top: a?.top_recommendation, plan: a?.next_plan })
  check("CL POSITIVE Ann's plan cites her record: tour to offer 5% → 30% with her mentor, and the course that did not move her no-shows", (a?.next_plan?.evidence ?? []).some((e: string) => /^Time with your mentor on tour to offer: 5% at your week 2026-W47 brief, 30% at week 2026-W48 \(improved\)/.test(e)) && (a?.next_plan?.evidence ?? []).some((e: string) => /^An Academy course on no-shows: 40% .*\(unchanged\)/.test(e)), a?.next_plan?.evidence)
  check("CL POSITIVE Bea's next approach is the cold-book course, because HER record shows a course moved her numbers", /"Re-engaging a cold contact"/.test(b?.top_recommendation ?? "") && b?.next_plan?.basis === "learned" && /an Academy course has moved your numbers before/.test(b?.next_plan?.label ?? ""), { top: b?.top_recommendation, plan: b?.next_plan })
  check("CL POSITIVE Bea's plan cites her record: the course that moved tour to offer, and the mentor time that did not move no-shows", (b?.next_plan?.evidence ?? []).some((e: string) => /^An Academy course on tour to offer: 5% .*30% .*\(improved\)/.test(e)) && (b?.next_plan?.evidence ?? []).some((e: string) => /^Time with your mentor on no-shows: .*\(unchanged\)/.test(e)), b?.next_plan?.evidence)
  // The two briefs' COUNTS differ (12 vs 9 cold contacts), so comparing the whole sentence would pass on the fixed table too (it did
  // at base). The contrast is the APPROACH: both plans learned, their labels differ, and the sentences differ with every digit blanked.
  const noDigits = (t: unknown) => String(t ?? "").replace(/\d+/g, "#")
  check("CL POSITIVE the two next plans differ (the fixed table gave both the same sentence for the same leak)", a?.next_plan?.basis === "learned" && b?.next_plan?.basis === "learned" && a.next_plan.label !== b.next_plan.label && noDigits(a?.top_recommendation) !== noDigits(b?.top_recommendation), { a: a?.next_plan?.label ?? a?.top_recommendation, b: b?.next_plan?.label ?? b?.top_recommendation })
  check("CL POSITIVE the plan and its evidence never show a stored key (no snake_case, no record id)", [a?.top_recommendation, a?.next_plan?.label, ...(a?.next_plan?.evidence ?? []), b?.top_recommendation, b?.next_plan?.label, ...(b?.next_plan?.evidence ?? [])].every((t: unknown) => typeof t === "string" && !ENUM_OR_UUID.test(t)), { a: a?.next_plan, b: b?.next_plan })

  section("CL POSITIVE · with no record, the standard next step is LABELLED as such")
  fresh(null)
  rows("agent_client_messages").push(annRecord()[2])
  const none = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  DUMP.weeklyStandardAnn = none
  check("CL POSITIVE no record but last week's stall: the usual second approach, and the label says it was NOT picked for her", none?.next_plan?.basis === "standard" && /there is no record yet of what has moved your own numbers/.test(none?.next_plan?.label ?? "") && /not one picked for you/.test(none?.next_plan?.label ?? "") && /five warmest cold contacts/.test(none?.top_recommendation ?? ""), none?.next_plan ?? none)

  section("CL POSITIVE · the door writes the record it learns from (round trip through runAgentCoachingForAgent)")
  fresh(null)
  rows("agent_client_messages").push(annRecord()[2])
  await drive(() => runOne(AG.ann, B1, { now: T0 }, svc()))
  const written = rows("agent_client_messages").find((m) => m.entity_id === AG.ann && /^AGENT COACHING 2026-W49/.test(String(m.rationale ?? "")))
  check("CL POSITIVE this week's brief records its approach and every measured leak beside the focus", /focus:cold_book=12 — via:self_alt — m:[a-z_=0-9.,]*cold_book=12/.test(String(written?.rationale ?? "")), written?.rationale)
  const next = (await drive(() => report(AG.ann, { now: at(7) }, svc()))).r as any
  check("CL POSITIVE a week later, still stalled: the routine she ran alone is on her record as 'did not move', and she is offered what she has NOT tried", next?.next_plan?.basis === "untried" && (next?.next_plan?.evidence ?? []).some((e: string) => /^Working on it on your own on cold book: 12 at your week 2026-W48 brief, 12 at week 2026-W49 \(unchanged\)/.test(e)) && !/five warmest cold contacts\. *$/.test(next?.top_recommendation ?? "") && /Mina Fixture/.test(next?.top_recommendation ?? ""), next?.next_plan ?? next)

  section("CL NEGATIVE · no invented help, no borrowed record, and an unread record is never 'no record'")
  fresh(null, { mentor: false })
  rows("agent_client_messages").push(...annRecord())
  const noMentor = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  check("CL NEGATIVE Ann's record favours a mentor, but none is assigned: the plan never sends her to 'your mentor'", !!noMentor?.next_plan && noMentor.next_plan.basis !== "learned" && !/your mentor/.test(noMentor?.top_recommendation ?? "") && noMentor?.next_plan?.play !== "mentor", noMentor?.next_plan ?? noMentor)
  fresh(null)
  sameHelpForBoth({ beaPassedCourse: true })
  rows("agent_client_messages").push(...beaRecord())
  const passed = (await drive(() => report(AG.bea, { now: T0 }, svc()))).r as any
  check("CL NEGATIVE Bea already passed the cold-book course: it is never offered again, even though courses work for her", !!passed?.next_plan && !/Re-engaging a cold contact/.test(passed?.top_recommendation ?? "") && passed?.next_plan?.play !== "course", passed?.next_plan ?? passed)
  fresh(null)
  rows("agent_client_messages").push(annRecord()[2], ...annRecord(B2).slice(0, 2).map((r) => ({ ...r, created_at: String(r.created_at).replace("T09", "T10") })))
  const borrowed = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  check("CL NEGATIVE another tenant's rows under her agent id are not her record: still the labelled standard step", borrowed?.next_plan?.basis === "standard" && (borrowed?.next_plan?.evidence ?? []).length === 0, borrowed?.next_plan ?? borrowed)
  fresh(null, { refuse: { tasks: "permission denied (fixture)" } })
  rows("agent_client_messages").push(...annRecord())
  const unread = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  check("CL NEGATIVE a refused read of her coaching moments: the record is 'could not be read', never 'no record' and never 'picked from your record'", unread?.next_plan?.basis === "standard" && /could not be read this time/.test(unread?.next_plan?.label ?? "") && !/no record yet/.test(unread?.next_plan?.label ?? ""), unread?.next_plan ?? unread)
  check("CL positive control: the same world without the refusal DOES learn from that record (so the refusal, not the fixture, made it standard)", a?.next_plan?.basis === "learned")
}

// ── FQ · the FAQ loop MEASURES (phase 2): a published answer is judged by repeat questions before vs after it went out ──────
const FAQ_PUB = new Date(T0.getTime() - 40 * DAY)
function faqArticle(id: string, topic: string, title: string, publishedAt: Date, opts: { approvedBy?: string | null; status?: string; brokerage?: string } = {}): Row {
  return { id, brokerage_id: opts.brokerage ?? B1, team_id: null, title, summary: "A question your customers asked.", body: CLEAN_BODY, status: opts.status ?? "published", gap_tags: [`faq:${topic}`, "source:customer_questions"], stage_tags: [], audience_roles: ["customer"], channels: ["portal"], quiz_questions: [], authored_by: null, approved_by: opts.approvedBy === undefined ? U.bo : opts.approvedBy, published_at: publishedAt.toISOString(), required: false, display_priority: 0, view_count: 0 }
}
/** Distinct signed-in askers of one question: `before` in the 30 days before publication, `after` in the 30 days after. */
function askedAround(q: string, before: number, after: number, pub = FAQ_PUB, seed = 0) {
  return [
    ...Array.from({ length: before }, (_, i) => ({ askerKey: `c:${u("4", 8000 + seed + i)}`, content: q, createdAt: new Date(pub.getTime() - (2 + i) * DAY).toISOString(), channel: "portal" as const })),
    ...Array.from({ length: after }, (_, i) => ({ askerKey: `c:${u("4", 8500 + seed + i)}`, content: q, createdAt: new Date(pub.getTime() + (2 + i) * DAY).toISOString(), channel: "portal" as const })),
  ]
}
/** A reader that honours the door's window ({since, until}) over one tenant's fixture questions; `refuse` makes it refuse. */
function windowReader(byTenant: Record<string, Array<{ askerKey: string; content: string; createdAt: string; channel: "portal" | "website" }>>, refuse = false) {
  return async (_db: unknown, a: { brokerageId: string; since: string; until?: string }) => refuse ? { error: "permission denied (fixture)" } : ({ rows: (byTenant[a.brokerageId] ?? []).filter((r) => r.createdAt >= a.since && (!a.until || r.createdAt < a.until)) })
}
async function fqMeasures(WQ: any) {
  const consider = fn(WQ, "considerCustomerQuestion"), loop = fn(WQ, "readQuestionLoopMetrics")
  const CC_Q = "What closing costs should a buyer expect?"
  const FAQ_ID = u("d", 30)
  const intake = async () => ({ ok: true, inserted: 0, merged: 1, excluded: [] })
  const repairs = () => rows("tasks").filter((t) => t.source === "knowledge_repair")
  const run = async (before: number, after: number, extra: Array<{ askerKey: string; content: string; createdAt: string; channel: "portal" | "website" }> = [], opts: { approvedBy?: string | null; refuse?: boolean; status?: string; pub?: Date } = {}) => {
    fresh(null)
    rows("learning_modules").push(faqArticle(FAQ_ID, "closing_costs", "What closing costs should I expect, and which ones are usually the buyer's or the seller's?", opts.pub ?? FAQ_PUB, { approvedBy: opts.approvedBy, status: opts.status }))
    const qs = [...askedAround(CC_Q, before, after, opts.pub ?? FAQ_PUB), ...extra]
    const r = (await drive(() => consider(svc(), { brokerageId: B1, text: CC_Q, now: T0 }, { readQuestions: windowReader({ [B1]: qs }, opts.refuse), intake }))).r as any
    return { r, f: r?.faqAnswer ?? null, tasks: repairs(), article: rows("learning_modules").find((m) => m.id === FAQ_ID) }
  }
  section("FQ POSITIVE · the same published answer, different repeat counts after it went out → keep / revise / retire, each with its sample")
  const keep = await run(6, 1)
  check("FQ POSITIVE repeat questions fell from 6 to 1: KEEP, said with the sample", keep.f?.verdict === "keep" && /^Keep: 6 different customers asked in the 30 days before it was published, 1 in the 30 days after\. Repeat questions fell by 83%/.test(keep.f?.explanation ?? ""), keep.f ?? keep.r)
  check("FQ POSITIVE a kept answer opens nothing (no repair task, the answer stays as it is)", keep.tasks.length === 0 && keep.f?.action?.kind === "none" && keep.article?.status === "published", { tasks: keep.tasks.length, action: keep.f?.action })
  const revise = await run(6, 5)
  check("FQ POSITIVE repeat questions barely moved (6 → 5): REVISE, said with the sample", revise.f?.verdict === "revise" && /^Revise: 6 different customers .* 5 in the 30 days after\. Repeat questions did not fall by half/.test(revise.f?.explanation ?? ""), revise.f ?? revise.r)
  const rt = revise.tasks[0]
  check("FQ POSITIVE a revise verdict opens ONE knowledge-repair task for the person who approved the answer, carrying the verdict and its sample", revise.tasks.length === 1 && rt?.assigned_to_agent_id === AG.bo && /was measured: Revise: 6 different customers/.test(String(rt?.description ?? "")) && (rt?.tags ?? []).includes("kb_repair:closing_costs") && revise.f?.action?.kind === "repair_task", rt ?? revise.f)
  check("FQ POSITIVE the open repair holds the theme: the same question is now 'held for repair', not re-published as a topic", revise.r?.status === "held_for_repair" || ((await drive(() => consider(svc(), { brokerageId: B1, text: CC_Q, now: T0 }, { readQuestions: windowReader({ [B1]: askedAround(CC_Q, 6, 5) }), intake }))).r as any)?.status === "held_for_repair", revise.r?.status)
  const retire = await run(6, 10)
  check("FQ POSITIVE repeat questions ROSE (6 → 10): RETIRE, said with the sample", retire.f?.verdict === "retire" && /^Retire: 6 different customers .* 10 in the 30 days after\. Repeat questions rose after it was published/.test(retire.f?.explanation ?? ""), retire.f ?? retire.r)
  check("FQ POSITIVE retire routes to a person (repair task) — the reviewed answer is NOT taken down by the measurement itself", retire.tasks.length === 1 && /was measured: Retire/.test(String(retire.tasks[0]?.description ?? "")) && retire.article?.status === "published", { tasks: retire.tasks.length, status: retire.article?.status })
  const small = await run(3, 0)
  check("FQ POSITIVE three askers before is too small a sample: 'No claim', with the sample and the floor, and nothing opened", small.f?.verdict === "no_claim" && /^No claim: 3 different customers .* 0 in the 30 days after\. At least 5 before are needed/.test(small.f?.explanation ?? "") && small.tasks.length === 0, small.f ?? small.r)
  const early = await run(6, 1, [], { pub: new Date(T0.getTime() - 10 * DAY) })
  check("FQ POSITIVE an answer published 10 days ago is 'not measurable yet', with the date the comparison is ready", early.f?.verdict === "too_early" && /^Not measurable yet: published 10 days ago; the 30-day comparison is ready on 2026-12-22/.test(early.f?.explanation ?? "") && early.tasks.length === 0, early.f)

  section("FQ POSITIVE · the results reader shows every published answer's verdict (a kept answer needs no new question to be seen)")
  fresh(null)
  rows("learning_modules").push(faqArticle(FAQ_ID, "closing_costs", "What closing costs should I expect?", FAQ_PUB), faqArticle(u("d", 31), "inspection", "What does a home inspection cover?", FAQ_PUB))
  const m = (await drive(() => loop(svc(), { brokerageId: B1, now: T0 }, { readQuestions: windowReader({ [B1]: [...askedAround(CC_Q, 6, 1), ...askedAround("What does a home inspection cover?", 5, 5, FAQ_PUB, 100)] }) }))).r as any
  DUMP.questionLoop = m
  const byTitle = (t: string) => (m?.faqAnswers ?? []).find((f: any) => f.title === t)
  check("FQ POSITIVE the reader lists both published answers with their own verdicts (keep 6 → 1, revise 5 → 5)", byTitle("What closing costs should I expect?")?.verdict === "keep" && byTitle("What does a home inspection cover?")?.verdict === "revise", m?.faqAnswers)
  // An ABSENCE (nothing written), so a NEGATIVE held while the FQ doors are absent; it also requires the reader to have produced its
  // verdicts (a reader that never ran writes nothing too). Positive control: the revise case below opens a task the same log sees.
  check("FQ NEGATIVE the reader writes nothing (a results page never opens a task)", (m?.faqAnswers ?? []).length === 2 && rows("tasks").length === 0 && G.__ZD3.mem.writes.filter((w: any) => w.op !== "select").length === 0, G.__ZD3.mem.writes.filter((w: any) => w.op !== "select").map((w: any) => w.table))

  section("FQ NEGATIVE · private questions, other tenants, drafts and refusals never move a verdict")
  const priv = await run(6, 1, Array.from({ length: 6 }, (_, i) => ({ askerKey: `c:${u("4", 8900 + i)}`, content: "What will my closing costs be on my $412,000 purchase at 12 Oak St?", createdAt: new Date(FAQ_PUB.getTime() + (3 + i) * DAY).toISOString(), channel: "portal" as const })))
  check("FQ NEGATIVE six questions about one person's own closing costs after publication are not counted: still keep, 1 after", priv.f?.verdict === "keep" && priv.f?.after === 1, priv.f)
  fresh(null)
  rows("learning_modules").push(faqArticle(FAQ_ID, "closing_costs", "What closing costs should I expect?", FAQ_PUB))
  const other = (await drive(() => consider(svc(), { brokerageId: B1, text: CC_Q, now: T0 }, { readQuestions: windowReader({ [B1]: askedAround(CC_Q, 6, 1), [B2]: askedAround(CC_Q, 0, 20, FAQ_PUB, 300) }), intake }))).r as any
  check("FQ NEGATIVE another tenant's twenty askers after publication do not count against this tenant's answer", other?.faqAnswer?.verdict === "keep" && other?.faqAnswer?.after === 1, other?.faqAnswer)
  const draft = await run(6, 10, [], { status: "draft" })
  check("FQ NEGATIVE an unpublished draft is never measured (no verdict, no task)", draft.f === null && draft.tasks.length === 0, draft.f)
  const refused = await run(6, 10, [], { refuse: true })
  check("FQ NEGATIVE a refused question read gives NO verdict and opens nothing (never zero askers, never 'keep')", refused.f === null && refused.tasks.length === 0, refused.f ?? refused.r)
  const unowned = await run(6, 10, [], { approvedBy: U.xan })
  check("FQ NEGATIVE a retire verdict whose approver has no agent seat here is said ('not routed'), never filed to a stranger", unowned.f?.verdict === "retire" && unowned.f?.action?.kind === "not_routed" && /nobody with an agent seat/.test(unowned.f?.action?.reason ?? "") && unowned.tasks.length === 0, unowned.f?.action)
  check("FQ positive control: the revise case above DID open a task (so 'nothing opened' in these negatives is a reading, not a blind write log)", revise.tasks.length === 1)
}

// ── RA11 · a recurring portal question → a knowledge-article draft → review → Academy → quiz → award ──────────────────
async function ra11(WQ: any) {
  const consider = fn(WQ, "considerCustomerQuestion")
  const floor = Number(WQ?.QUESTION_TOPIC_FLOOR?.minDistinctAskers ?? 3)
  const Q = "What does the builder warranty cover on a new home?"
  const askers = (n: number) => async () => ({ rows: Array.from({ length: n }, (_, i) => ({ askerKey: `c:${u("4", 9000 + i)}`, content: Q, createdAt: `2026-11-${String(10 + i).padStart(2, "0")}T12:00:00.000Z`, channel: "portal" })) })
  const intake = async () => ({ ok: true, inserted: 1, merged: 0, excluded: [] })
  const deps = (n: number) => ({ readQuestions: askers(n), intake, openRepair: async () => null })
  const drafts = (b: string) => rows("learning_modules").filter((m) => m.brokerage_id === b && (m.gap_tags ?? []).includes("faq:new_construction_warranty"))

  section(`RA11 POSITIVE · ${floor} distinct askers → one FAQ draft on the knowledge rail, answer NOT written`)
  fresh(null)
  const r1 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(floor)))).r as any
  const d = drafts(B1)
  check("RA11 POSITIVE the topic is submitted AND the knowledge draft is created (its id returned)", r1?.status === "submitted" && r1?.faqDraft?.status === "created" && d.length === 1 && r1.faqDraft.id === d[0].id, r1)
  check("RA11 positive control: the write log records that draft's insert (so 'no insert' below is a reading, not a blind log)", G.__ZD3.mem.writes.filter((w: any) => w.table === "learning_modules" && w.op === "insert").length === 1, G.__ZD3.mem.writes.map((w: any) => w.table))
  check("RA11 POSITIVE the draft is a draft for customers, authored by nobody, not model-written", d[0]?.status === "draft" && (d[0]?.audience_roles ?? []).includes("customer") && d[0]?.authored_by === null && d[0]?.is_ai_generated === false, d[0])
  check("RA11 POSITIVE the draft carries the authored question and a BLANK answer — nothing invented, no asker's words or ids", /the answer is not written yet/.test(d[0]?.body ?? "") && !/c:/.test(d[0]?.body ?? "") && !(d[0]?.body ?? "").includes(u("4", 9000)), d[0]?.body)
  const r2 = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: at(1) }, deps(floor + 1)))).r as any
  check("RA11 POSITIVE a re-ask is the SAME draft (idempotent per tenant and question)", r2?.faqDraft?.status === "existing" && r2.faqDraft.id === d[0]?.id && drafts(B1).length === 1, r2?.faqDraft)

  section("RA11 NEGATIVE · below the floor, a private question, a refused read and no tenant each draft nothing")
  fresh(null)
  const low = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(floor - 1)))).r as any
  check("RA11 NEGATIVE one fewer asker than the floor drafts nothing", low?.status === "below_floor" && drafts(B1).length === 0, low)
  const mine = (await drive(() => consider(svc(), { brokerageId: B1, text: "Can I afford my payment on 123 Palm Street with my salary?", now: T0 }, deps(floor)))).r as any
  check("RA11 NEGATIVE a question about one person's own money is never a topic and never a draft", mine?.status !== "submitted" && rows("learning_modules").filter((m) => m.status === "draft").length === 0, mine)
  fresh(null, { refuse: { learning_modules: "permission denied (fixture)" } })
  const refused = (await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(floor)))).r as any
  check("RA11 NEGATIVE a refused knowledge read drafts nothing and SAYS so (the topic itself still stands)", refused?.status === "submitted" && refused?.faqDraft?.status === "refused" && G.__ZD3.mem.writes.filter((w: any) => w.table === "learning_modules").length === 0, refused)
  fresh(null)
  const platform = (await drive(() => consider(svc(), { brokerageId: null, text: Q, now: T0 }, deps(floor)))).r as any
  check("RA11 NEGATIVE with no tenant on the session nothing is published or drafted", platform?.status === "refused" && rows("learning_modules").length === 4, platform)

  section("RA11 POSITIVE · an allowed publisher writes the answer and publishes; it is in the Academy; a passed quiz awards once")
  fresh(null)
  await drive(() => consider(svc(), { brokerageId: B1, text: Q, now: T0 }, deps(floor)))
  const draftId = drafts(B1)[0]?.id as string
  const LM = await load("app/actions/learning-modules.ts")
  const update = fn(LM, "updateLearningModuleAction")
  const answer = "# What a builder warranty covers\n\nMost builder warranties cover workmanship for one year, systems for two and structure for ten. Ask for the written warranty before closing and book your own inspection."
  sit(U.ann)
  const byAgent = (await drive(() => update(draftId, { body: answer, quizQuestions: QUIZ, status: "published" }))).r as any
  sit(U.tess)
  const byTeamLead = (await drive(() => update(draftId, { body: answer, quizQuestions: QUIZ, status: "published" }))).r as any
  check("RA11 NEGATIVE an agent, and a team lead (team reach only), cannot publish the brokerage-wide answer", byAgent?.ok === false && byTeamLead?.ok === false && drafts(B1)[0]?.status === "draft", { byAgent, byTeamLead })
  sit(U.bo)
  const byBroker = (await drive(() => update(draftId, { body: answer, quizQuestions: QUIZ, status: "published" }))).r as any
  check("RA11 POSITIVE the tenant's owner of record (an allowed publisher) publishes it with a quiz, and a receipt is left", byBroker?.ok === true && drafts(B1)[0]?.status === "published" && rows("agent_action_ledger").some((r) => r.action === "academy.learning_module.update"), byBroker)
  const AA = await load("app/actions/academy.ts")
  sit(U.ann)
  const academy = ((await drive(() => fn(AA, "getAcademyContent")())).r ?? []) as any[]
  check("RA11 POSITIVE the published answer is in the Academy", academy.some((c) => c.id === draftId), academy.map((c) => c.title))
  const CC = await load("lib/academy/course-completion.ts")
  const attempt = fn(CC, "recordCourseAttempt")
  const mod = drafts(B1)[0]
  const wrong = (await drive(() => attempt(svc(), { brokerageId: B1, userId: U.ann, module: mod, answers: { 0: 0 }, now: T0 }))).r as any
  const right = (await drive(() => attempt(svc(), { brokerageId: B1, userId: U.ann, module: mod, answers: { 0: 1 }, now: T0 }))).r as any
  const twice = (await drive(() => attempt(svc(), { brokerageId: B1, userId: U.ann, module: mod, answers: { 0: 1 }, now: T0 }))).r as any
  check("RA11 NEGATIVE a wrong answer completes nothing", wrong?.ok === true && wrong.completedNow === false, wrong)
  check("RA11 POSITIVE a passing graded attempt completes it once; a second is refused (already passed)", right?.ok === true && right.completedNow === true && twice?.ok === false && twice.code === "already_passed", { right, twice })
  const AP = await load("lib/gamification/award-points.ts")
  const award = fn(AP, "awardAgentPointsOnce")
  const a1 = (await drive(() => award(svc(), { agentId: AG.ann, points: 25, reason: "training_completed", referenceType: "learning_module", once: { referenceId: draftId } }))).r as any
  const a2 = (await drive(() => award(svc(), { agentId: AG.ann, points: 25, reason: "training_completed", referenceType: "learning_module", once: { referenceId: draftId } }))).r as any
  check("RA11 POSITIVE the award lands once and the replay is declined (one ledger row)", a1?.ok === true && !a1.alreadyAwarded && a2?.ok === true && a2.alreadyAwarded === true && rows("agent_points_log").length === 1, { a1, a2 })
}

// ── RA14 · the same journeys per tenant shape ───────────────────────────────────────────────────────────────────────
async function ra14(AC: any, WQ: any) {
  const report = fn(AC, "getAgentWeeklyReport"), route = fn(AC, "routeTeachableMoment"), list = fn(AC, "listMyCoachingMoments"), consider = fn(WQ, "considerCustomerQuestion")
  const others = (agent: keyof typeof AG, pred: (n: string) => boolean) => Object.keys(AG).filter((n) => n !== agent && pred(n)).length
  section("RA14 · SOLO AGENT (one seat, its own brokerage)")
  fresh(null)
  const solo = (await drive(() => report(AG.sol, { now: T0 }, svc()))).r as any
  check("RA14 POSITIVE solo: the brief ranks her own leaks and gives a focus with evidence", !!solo && !!solo.why_this_focus && (solo.focus_evidence ?? []).length > 0, solo)
  check("RA14 NEGATIVE solo: no peer median is quoted — there is no cohort, and other tenants' agents are never one", !!solo && !(solo.focus_evidence ?? []).some((e: string) => /median/.test(e)), solo?.focus_evidence)
  await drive(() => route(svc(), { brokerageId: B3, agentUserId: U.sol, kind: "pricing_objection", now: T0 }))
  const soloPlan = (((await drive(() => list(svc(), { brokerageId: B3, userId: U.sol }))).r ?? []) as any[])[0]
  check("RA14 POSITIVE solo: with no mentor, course or template in her tenant the plan ASKS (another tenant's are not offered)", soloPlan?.lead === "ask" && soloPlan.course === null && soloPlan.template === null, soloPlan && { lead: soloPlan.lead, c: soloPlan.course, t: soloPlan.template })

  section("RA14 · TEAM (a team is a mini brokerage: its course is its own)")
  fresh(null, { mentor: false })
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.bea, kind: "pricing_objection", now: T0 }))
  await drive(() => route(svc(), { brokerageId: B1, agentUserId: U.ann, kind: "pricing_objection", now: T0 }))
  const beaPlan = (((await drive(() => list(svc(), { brokerageId: B1, userId: U.bea }))).r ?? []) as any[])[0]
  const annPlan = (((await drive(() => list(svc(), { brokerageId: B1, userId: U.ann }))).r ?? []) as any[])[0]
  check("RA14 POSITIVE team: Bea (Team Two) is offered a course in her scope and it leads (no mentor)", beaPlan?.lead === "course" && [COURSE, COURSE_T2].includes(beaPlan?.course?.moduleId), beaPlan && { lead: beaPlan.lead, c: beaPlan.course?.moduleId })
  check("RA14 NEGATIVE team: Ann (Team One) is never offered Team Two's course", !!annPlan && annPlan.course?.moduleId !== COURSE_T2, annPlan?.course)

  section("RA14 · SINGLE-OFFICE BROKERAGE (no offices on file: the brokerage is the cohort)")
  fresh(null, { shape: "single_office" })
  const single = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  const singleCohort = others("ann", (n) => !["yui", "sol", "nia"].includes(n))
  check("RA14 POSITIVE single office: Ann's evidence quotes her BROKERAGE's median across the tenant's other agents", (single?.focus_evidence ?? []).some((e: string) => new RegExp(`brokerage's median is .* across ${singleCohort} other agents`).test(e)), { want: singleCohort, got: single?.focus_evidence })
  check("RA14 NEGATIVE single office: no office median is invented when no office is on file", !(single?.focus_evidence ?? []).some((e: string) => /office's median/.test(e)), single?.focus_evidence)

  section("RA14 · MULTI-OFFICE BROKERAGE (the office first, the brokerage when the office is too small)")
  fresh(null)
  const ann = (await drive(() => report(AG.ann, { now: T0 }, svc()))).r as any
  const eve = (await drive(() => report(AG.eve, { now: T0 }, svc()))).r as any
  const annOffice = others("ann", (n) => ["bea", "cal", "dee", "mina"].includes(n))
  check("RA14 POSITIVE multi office: Ann's cold book is compared with HER office only", (ann?.focus_evidence ?? []).some((e: string) => new RegExp(`office's median is .* across ${annOffice} other agents`).test(e)), { want: annOffice, got: ann?.focus_evidence })
  check("RA14 POSITIVE multi office: Eve's office has one other agent, so her cohort falls back to the brokerage", (eve?.focus_evidence ?? []).some((e: string) => /brokerage's median/.test(e)) && !(eve?.focus_evidence ?? []).some((e: string) => /office's median/.test(e)), eve?.focus_evidence)
  const eveTop = (eve?.focus_evidence ?? []).find((e: string) => /brokerage's median/.test(e)) ?? ""
  const n = Number(/across (\d+) other agents/.exec(eveTop)?.[1] ?? -1)
  fresh(null, { ownerOfRecord: false })
  const deps3 = { readQuestions: async () => ({ rows: Array.from({ length: Number(WQ?.QUESTION_TOPIC_FLOOR?.minDistinctAskers ?? 3) }, (_, i) => ({ askerKey: `c:${u("4", 9100 + i)}`, content: "What does the builder warranty cover on a new home?", createdAt: "2026-11-20T12:00:00.000Z", channel: "portal" })) }), intake: async () => ({ ok: true, inserted: 1, merged: 0, excluded: [] }), openRepair: async () => null }
  await drive(() => consider(svc(), { brokerageId: B1, text: "What does the builder warranty cover on a new home?", now: T0 }, deps3))
  const officeDraft = rows("learning_modules").find((m) => m.status === "draft")
  const LM = await load("app/actions/learning-modules.ts")
  sit(U.bo)
  const officeBroker = (await drive(() => fn(LM, "updateLearningModuleAction")(officeDraft?.id ?? "none", { body: "# Answer\n\nA written answer.", quizQuestions: QUIZ, status: "published" }))).r as any
  check("RA14 NEGATIVE multi office: a broker who is not the tenant's owner of record cannot publish the brokerage-wide answer (brokers are per office)", !!officeDraft && officeBroker?.ok === false && officeDraft.status === "draft", officeBroker)
  check("RA14 NEGATIVE multi office: the other tenant's agent is never in a cohort (Eve's brokerage cohort counts only her own tenant)", n > 0 && n <= others("eve", (x) => !["yui", "sol", "nia"].includes(x)), { n, eveTop })

  section("RA14 · PLATFORM FUNNEL (a fresh tenant's first week, then its first value)")
  fresh(null)
  const nia = (await drive(() => report(AG.nia, { now: T0 }, svc()))).r as any
  check("RA14 POSITIVE funnel: a brand-new agent is told honestly there is not enough data yet (no invented figure)", !!nia && /getting started/.test(nia.headline ?? "") && (nia.gaps ?? ["x"]).length === 0, nia)
  const floor = Number(WQ?.QUESTION_TOPIC_FLOOR?.minDistinctAskers ?? 3)
  const Q = "Which contingencies protect a buyer, and how long do they last?"
  const deps = { readQuestions: async () => ({ rows: Array.from({ length: floor }, (_, i) => ({ askerKey: `s:session-${i}`, content: Q, createdAt: "2026-11-20T12:00:00.000Z", channel: "website" })) }), intake: async () => ({ ok: true, inserted: 1, merged: 0, excluded: [] }), openRepair: async () => null }
  const first = (await drive(() => consider(svc(), { brokerageId: B4, text: Q, now: T0 }, deps))).r as any
  check("RA14 POSITIVE funnel: the new tenant's first recurring question becomes ITS first knowledge draft", first?.faqDraft?.status === "created" && rows("learning_modules").some((m) => m.brokerage_id === B4 && m.status === "draft"), first)
  check("RA14 NEGATIVE funnel: no other tenant gets that draft, and a platform-scope question drafts nothing", rows("learning_modules").filter((m) => m.status === "draft").every((m) => m.brokerage_id === B4) && ((await drive(() => consider(svc(), { brokerageId: null, text: Q, now: T0 }, deps))).r as any)?.status === "refused")
}

// ── P7 · one inbox, every thread's verified outcome and why ─────────────────────────────────────────────────────────
async function p7() {
  const HUB = await load("app/actions/ai-communication-hub.ts")
  const get = fn(HUB, "getConversations")
  const V = (n: number) => u("0", n)
  const contact = (id: string, first: string) => ({ id, first_name: first, last_name: "Thread", email: null, phone: null, lifecycle_state: "active_client", lead_score: null, tcpa_consent: true, preferred_channel: "sms", call_stop_flag: false })
  const conv = (n: number, b: string, inbound: boolean) => ({ id: V(n), brokerage_id: b, contact_id: C.sam, type: "sms", unread_count: 0, last_message_at: `2026-11-${String(10 + n).padStart(2, "0")}T12:00:00.000Z`, contacts: contact(C.sam, `T${n}`), agents: null, messages: inbound ? [{ body: "Is it still available?", created_at: "2026-11-20T10:00:00.000Z", direction: "inbound" }, { body: "Yes it is.", created_at: "2026-11-20T10:05:00.000Z", direction: "outbound" }] : [{ body: "Checking in.", created_at: "2026-11-20T10:00:00.000Z", direction: "outbound" }] })
  const mc = (id: number, b: string, n: number, status: string, extra: Row = {}) => ({ id: u("0", 100 + id), brokerage_id: b, kind: "inbound_response", owner_manager: "ai_isa", subject_type: "contact", subject_id: C.sam, what: "Answer the sms that arrived 2026-11-20 10:00 UTC", stage: status === "closed" ? "done" : "awaiting_decision", status, due_at: "2026-11-20T10:15:00.000Z", attempts: 0, detection: null, evidence: [], context: { conversation_id: V(n) }, closed_at: null, created_at: "2026-11-20T10:00:00.000Z", ...extra })
  const seed = (m: MemClient) => {
    m.tables.conversations = [conv(1, B1, true), conv(2, B1, true), conv(3, B1, true), conv(4, B1, true), conv(5, B1, true), conv(6, B1, false), conv(7, B1, true), conv(8, B1, true), conv(9, B2, true)]
    m.tables.manager_completions = [
      mc(1, B1, 1, "closed", { closed_at: "2026-11-20T10:06:00.000Z", closed_by: "delivery_outcome", evidence: [{ kind: "decision", at: "2026-11-20T10:05:00.000Z", source: "agent_action_ledger:inbound.message.respond", ref: "inbound.message.respond:x", outcome: "reply_sent", detail: { reason: "Answered the availability question from the live listing status." } }, { kind: "delivery_outcome", at: "2026-11-20T10:06:00.000Z", source: "outcome_reconciliations", outcome: "delivered" }] }),
      mc(2, B1, 2, "open", { due_at: "2099-01-01T00:00:00.000Z" }),
      mc(3, B1, 3, "stalled", { due_at: "2001-01-01T00:00:00.000Z", detection: "stalled_decision", attempts: 2 }),
      mc(4, B1, 4, "closed", { closed_at: "2026-11-21T10:00:00.000Z", created_at: "2026-11-21T09:00:00.000Z", evidence: [{ kind: "decision", at: "2026-11-21T09:30:00.000Z", source: "agent_action_ledger:inbound.message.respond", outcome: "reply_sent" }] }),
      mc(5, B1, 4, "open", { due_at: "2001-01-01T00:00:00.000Z", created_at: "2026-11-19T09:00:00.000Z" }),
      mc(6, B2, 5, "closed", { closed_at: "2026-11-20T10:06:00.000Z", evidence: [{ kind: "decision", at: "2026-11-20T10:05:00.000Z", source: "agent_action_ledger:inbound.message.respond", outcome: "reply_sent" }] }),
      mc(7, B1, 7, "cancelled"),
      mc(8, B1, 8, "open", { stage: "awaiting_human", due_at: "2099-01-01T00:00:00.000Z" }),
    ]
  }
  section("P7 POSITIVE · every thread in the one inbox carries its outcome and the owning manager's explanation")
  seed(fresh(U.ann))
  const res = (await drive(() => get({ limit: 50 }))).r as any
  DUMP.inbox = res?.conversations
  const by = (n: number) => (res?.conversations ?? []).find((c: any) => c.id === V(n))?.outcome
  check("P7 POSITIVE an answered thread is 'Answered — verified', owned by the AI ISA, with the decision's reason and evidence", by(1)?.status === "verified" && by(1)?.label === "Answered — verified" && by(1)?.owner === "AI ISA" && /availability question/.test(by(1)?.explanation ?? "") && (by(1)?.evidence ?? []).length === 2, by(1))
  check("P7 POSITIVE an obligation not yet due reads 'Awaiting an answer' and says who owes it by when", by(2)?.status === "open" && /AI ISA owes/.test(by(2)?.explanation ?? ""), by(2))
  check("P7 POSITIVE a stalled one reads 'Overdue', names the stall and how often the manager already tried", by(3)?.status === "overdue" && /Stalled decision/i.test(by(3)?.explanation ?? "") && /tried 2 times/.test(by(3)?.explanation ?? ""), by(3))
  check("P7 POSITIVE a thread handed to a person says so", by(8)?.status === "open" && by(8)?.label === "Handed to a person", by(8))
  check("P7 POSITIVE a thread with no inbound owes nothing; a withdrawn obligation says no answer is owed", by(6)?.status === "no_inbound" && by(7)?.status === "withdrawn", { six: by(6), seven: by(7) })
  check("P7 NEGATIVE a newer answered message does not hide an older overdue one on the same thread", by(4)?.status === "overdue", by(4))
  check("P7 NEGATIVE another tenant's closed obligation never marks this tenant's thread answered (it stays 'Not tracked')", by(5)?.status === "untracked" && by(5)?.label === "Not tracked", by(5))
  check("P7 NEGATIVE the other tenant's thread is not in the inbox at all", !(res?.conversations ?? []).some((c: any) => c.id === V(9)))
  const texts = (res?.conversations ?? []).flatMap((c: any) => c.outcome ? [c.outcome.label, c.outcome.explanation, ...(c.outcome.evidence ?? [])] : [])
  check("P7 NEGATIVE no rendered outcome text carries a stored key or an id", texts.length > 0 && !texts.some((t: string) => ENUM_OR_UUID.test(t)), texts.filter((t: string) => ENUM_OR_UUID.test(t)))
  check("P7 positive control: the leak finder sees a stored key and an id when they are there", ENUM_OR_UUID.test("decision — reply_sent") && ENUM_OR_UUID.test(`see ${u("0", 1)}`))
  seed(fresh(U.ann, { refuse: { manager_completions: "permission denied (fixture)" } }))
  const blind = (await drive(() => get({ limit: 50 }))).r as any
  check("P7 NEGATIVE a refused obligation read marks every thread 'Not checked' — none is shown answered", (blind?.conversations ?? []).length > 0 && (blind?.conversations ?? []).every((c: any) => c.outcome?.status === "unknown" && c.outcome?.label === "Not checked"), (blind?.conversations ?? []).map((c: any) => c.outcome?.status))
  const list = stripComments(raw("app/dashboard/communications/inbox/components/ConversationList.tsx")), inbox = stripComments(raw("app/dashboard/communications/inbox/InboxClient.tsx"))
  check("P7 POSITIVE the list renders the outcome chip (label, explanation on hover) and the thread header renders the explanation and evidence", /convo\.outcome\.label/.test(list) && /title=\{convo\.outcome\.explanation\}/.test(list) && /selectedConvo\.outcome\.explanation/.test(inbox) && /selectedConvo\.outcome\.evidence/.test(inbox))
}

// ── LT · lead threads in the one inbox: the brokerage's visibility, the verified outcome, a PROPOSED next action ───────────────
async function ltLeads(ARB: any) {
  const IN = await load("app/actions/inbox.ts")
  const IR = await load("lib/communications/inbound-record.ts")
  const threadsOf = fn(IN, "getLeadInboxThreads"), messagesOf = fn(IN, "getLeadThreadMessages"), process_ = fn(IR, "processInboundCommunication")
  const LD = { q: u("5", 901), raw: u("5", 902), pool: u("5", 903), held: u("5", 904), stop: u("5", 905), team2: u("5", 906), other: u("5", 907) }
  const lead = (id: string, b: string, agent: string | null, lifecycle: string, stage: string | null, first: string, extra: Row = {}) => ({ id, brokerage_id: b, agent_id: agent, contact_id: null, lifecycle_state: lifecycle, lead_stage: stage, first_name: first, last_name: "Lead", email: `${first.toLowerCase()}@example.test`, email_opt_out: false, direct_mail_opt_out: false, dnc_status: false, ai_outreach_paused: false, mailing_address_verified: false, ...extra })
  const seedLeads = (m: MemClient) => {
    m.tables.leads = [
      lead(LD.q, B1, AG.ann, "isa_qualifying", "qualified", "Quinn"),            // qualified, held by Ann's seat
      lead(LD.raw, B1, AG.ann, "raw", "new", "Rory"),                            // NOT qualified, yet carries Ann's seat (an import)
      lead(LD.pool, B1, null, "consented", "new", "Poppy"),                       // positive intent, nobody holds it yet
      lead(LD.held, B1, null, "raw", "new", "Hal"),
      lead(LD.stop, B1, null, "raw", "new", "Sid"),
      lead(LD.team2, B1, AG.bea, "assigned", "qualified", "Tara"),               // Team Two's agent holds it
      lead(LD.other, B2, AG.yui, "assigned", "qualified", "Otto"),               // another tenant
    ]
    m.tables.lead_conversation_history = []; m.tables.isa_outreach_log = []; m.tables.ai_isa_activities = []; m.tables.voice_calls = []; m.tables.manager_completions = []
    m.tables.user_role_assignments = []
  }
  // THE lead door is stubbed (its own classifier is another lane's proof; the real one would spend a model call on "nurtured"):
  // it RECORDS exactly as recordInboundLeadMessage does (lead_conversation_history, direction inbound) and returns the verdict given.
  const door = (verdict: { outcome: string; reason?: string; contactId?: string }) => async (p: any) => {
    if (verdict.outcome !== "duplicate" && !(verdict.outcome === "skipped" && verdict.reason === "empty_body")) {
      rows("lead_conversation_history").push({ id: u("6", 900 + rows("lead_conversation_history").length), lead_id: p.leadId, brokerage_id: p.brokerageId, channel: p.channel, direction: "inbound", message_content: p.body, metadata: { provider_ref: p.providerRef }, occurred_at: p.occurredAt, created_at: p.occurredAt })
    }
    return verdict
  }
  // The inbox reader judges "overdue" on the wall clock, so every due time here is in 2099 (received and decided then): no
  // outcome below depends on the day this runs.
  const LATER = new Date("2099-01-01T12:00:00.000Z")
  const proof = { schedule: async () => ({ scheduled: false, reason: "proof — the timer is not under test" }), now: () => LATER }
  const inbound = (b: string, leadId: string, ref: string, body: string, verdict: { outcome: string; reason?: string }, at = "2099-01-01T11:00:00.000Z") =>
    drive(() => process_({ brokerageId: b, party: { kind: "lead", id: leadId }, channel: "sms", provider: "twilio", providerRef: ref, body, receivedAt: at }, { client: svc(), leadDoor: door(verdict), completions: proof }))
  const leadRows = () => rows("manager_completions").filter((r) => r.subject_type === "lead")

  section("LT POSITIVE · a lead's message opens its obligation, settled by what the lead door decided")
  seedLeads(fresh(U.bo))
  const nurt = (await inbound(B1, LD.q, "SMq1", "maybe, what are prices like near the park?", { outcome: "nurtured", reason: "none" })).r as any
  const held = (await inbound(B1, LD.held, "SMh1", "stop maybe", { outcome: "held_for_review", reason: "possible_opt_out_sms" })).r as any
  const stop = (await inbound(B1, LD.stop, "SMs1", "STOP", { outcome: "opted_out", reason: "channel_opt_out" })).r as any
  await inbound(B1, LD.pool, "SMp1", "yes please call me about the listing", { outcome: "nurtured", reason: "none" })
  const byLead = (id: string) => leadRows().find((r) => r.subject_id === id)
  check("LT POSITIVE an ambiguous lead text opens ONE obligation owned by the AI ISA, still owed an answer (open, awaiting the decision)", nurt?.completion?.status === "open" && byLead(LD.q)?.stage === "awaiting_decision" && byLead(LD.q)?.owner_manager === "ai_isa" && byLead(LD.q)?.kind === "inbound_response" && (byLead(LD.q)?.evidence ?? []).length === 0, { completion: nurt?.completion, row: byLead(LD.q) })
  check("LT POSITIVE a message held for review waits on a person; an opt-out is closed on the door's decision, with its reason", held?.completion?.stage === "awaiting_human" && byLead(LD.held)?.status === "open" && stop?.completion?.status === "closed" && (byLead(LD.stop)?.evidence ?? []).some((e: Row) => e.kind === "decision" && e.outcome === "opted_out" && /asked to stop/.test(e.detail?.reason ?? "")), { held: held?.completion, stop: byLead(LD.stop) })
  const again = (await inbound(B1, LD.q, "SMq1", "maybe, what are prices like near the park?", { outcome: "duplicate", reason: "provider_ref_already_recorded" })).r as any
  const retry = (await inbound(B1, LD.q, "SMq1", "maybe, what are prices like near the park?", { outcome: "nurtured" })).r as any
  check("LT NEGATIVE a retried message opens no second obligation (the duplicate opens none; the same provider reference is the same obligation)", leadRows().filter((r) => r.subject_id === LD.q).length === 1 && again?.completion === null && retry?.completion?.id === byLead(LD.q)?.id, { n: leadRows().filter((r) => r.subject_id === LD.q).length, again: again?.completion })
  const empty = (await inbound(B1, LD.held, "SMe1", "", { outcome: "skipped", reason: "empty_body" })).r as any
  check("LT NEGATIVE nothing recorded → no obligation (an empty message)", empty?.completion === null && leadRows().length === 4, leadRows().length)
  check("LT NEGATIVE the obligation carries ids and channel keys only — never the lead's words", leadRows().length > 0 && !leadRows().some((r) => JSON.stringify(r).includes("prices like near the park")), leadRows().map((r) => r.context))
  check("LT positive control: the body finder sees the words where they are (the recorded message holds them)", rows("lead_conversation_history").some((r) => JSON.stringify(r).includes("prices like near the park")))

  section("LT · who sees a lead thread: the lead desk sees its scope; an agent only a lead that reached them through the gate")
  const titles = (r: any) => (r?.threads ?? []).map((t: any) => t.contact_name).sort().join(",")
  sit(U.bo)
  const desk = (await drive(() => threadsOf({ limit: 50 }))).r as any
  sit(U.ann)
  const ann = (await drive(() => threadsOf({ limit: 50 }))).r as any
  sit(U.bea)
  const bea = (await drive(() => threadsOf({ limit: 50 }))).r as any
  sit(U.xan)
  const xan = (await drive(() => threadsOf({ limit: 50 }))).r as any
  DUMP.leadInbox = desk?.threads
  check("LT POSITIVE contrast: the broker (lead desk) sees every lead thread with a message in the brokerage", desk?.success === true && titles(desk) === "Hal Lead,Poppy Lead,Quinn Lead,Sid Lead", { desk: titles(desk), err: desk?.error })
  check("LT POSITIVE contrast: the agent sees ONLY the qualified lead her seat holds", ann?.success === true && titles(ann) === "Quinn Lead", { ann: titles(ann), err: ann?.error })
  check("LT NEGATIVE an agent never sees a lead her seat holds that was not qualified and showed no positive intent, nor the brokerage's pool", !(ann?.threads ?? []).some((t: any) => [LD.raw, LD.pool, LD.held, LD.stop].includes(t.lead_id)), titles(ann))
  rows("lead_conversation_history").push({ id: u("6", 990), lead_id: LD.raw, brokerage_id: B1, channel: "sms", direction: "inbound", message_content: "who is this", metadata: {}, occurred_at: "2026-12-01T16:00:00.000Z", created_at: "2026-12-01T16:00:00.000Z" })
  sit(U.ann)
  const annRaw = (await drive(() => messagesOf({ leadId: LD.raw }))).r as any
  sit(U.bo)
  const boRaw = (await drive(() => messagesOf({ leadId: LD.raw }))).r as any
  check("LT NEGATIVE opening a lead by its id does not skip the scope: the agent reads nothing of the unqualified lead's thread (the broker does)", (annRaw?.messages ?? []).length === 0 && (boRaw?.messages ?? []).some((m: any) => m.body === "who is this"), { ann: (annRaw?.messages ?? []).length, bo: (boRaw?.messages ?? []).length })
  check("LT NEGATIVE another agent and another tenant's broker see none of these lead threads", (bea?.threads ?? []).every((t: any) => t.lead_id !== LD.q) && (xan?.threads ?? []).length === 0, { bea: titles(bea), xan: titles(xan) })

  section("LT POSITIVE · every lead thread carries its verified outcome (the contact threads' rule) and a PROPOSED next action")
  const th = (id: string) => (desk?.threads ?? []).find((t: any) => t.lead_id === id)
  check("LT POSITIVE an ambiguous text nobody answered reads 'Awaiting an answer' and says the AI ISA owes it", th(LD.q)?.outcome?.status === "open" && th(LD.q)?.outcome?.label === "Awaiting an answer" && /AI ISA owes/.test(th(LD.q)?.outcome?.explanation ?? ""), th(LD.q)?.outcome)
  check("LT POSITIVE a held message reads 'Handed to a person'; an opt-out reads answered on the door's decision, with why", th(LD.held)?.outcome?.label === "Handed to a person" && th(LD.stop)?.outcome?.status === "verified" && /asked to stop/.test(th(LD.stop)?.outcome?.explanation ?? "") && (th(LD.stop)?.outcome?.evidence ?? []).some((e: string) => /recorded with the lead's message/.test(e)), { held: th(LD.held)?.outcome, stop: th(LD.stop)?.outcome })
  check("LT POSITIVE proposals differ by the lead's own facts: a held lead is proposed a reply by email (texts and calls refused, with why); a lead who showed positive intent is proposed the brokerage's assignment", th(LD.q)?.proposal?.action === "Reply by email" && (th(LD.q)?.proposal?.notChosen ?? []).some((n: any) => n.option === "Reply by text message" && /not consented to texts or calls/.test(n.why)) && (th(LD.q)?.proposal?.notChosen ?? []).some((n: any) => /agent/.test(n.option) && /already holds/.test(n.why)) && th(LD.pool)?.proposal?.action === "Hand to an agent through the brokerage's assignment", { q: th(LD.q)?.proposal, pool: th(LD.pool)?.proposal?.action })
  check("LT POSITIVE a thread with a person proposes that person decides; a settled thread proposes waiting", th(LD.held)?.proposal?.action === "A person on the lead desk reviews this thread" && /^Wait/.test(th(LD.stop)?.proposal?.action ?? ""), { held: th(LD.held)?.proposal?.action, stop: th(LD.stop)?.proposal?.action })
  check("LT NEGATIVE the inbox ACTS on nothing: reading the threads sent nothing, called no model and wrote no row", G.__ZD3.mail === 0 && G.__ZD3.model === 0 && G.__ZD3.net === 0 && leadRows().length === 4 && rows("orchestrator_tasks").length === 0 && rows("agent_action_ledger").length === 0, { mail: G.__ZD3.mail, model: G.__ZD3.model, rows: leadRows().length })
  const shown = (desk?.threads ?? []).flatMap((t: any) => [t.outcome?.label, t.outcome?.explanation, ...(t.outcome?.evidence ?? []), t.proposal?.action, ...(t.proposal?.why ?? []), t.proposal?.when, ...(t.proposal?.notChosen ?? []).flatMap((n: any) => [n.option, n.why])]).filter(Boolean)
  check("LT NEGATIVE no lead-thread text a person reads carries a stored key or an id", shown.length > 10 && !shown.some((x: string) => ENUM_OR_UUID.test(x)), shown.filter((x: string) => ENUM_OR_UUID.test(x)))
  const pure = (status: string) => (() => { try { return ARB.proposeLeadThreadNextAction({ brokerageId: B1, lead: { id: LD.q, hasEmail: false, mailingVerified: false, emailOptOut: false, directMailOptOut: false, dnc: false, outreachPaused: false, assigned: true }, handoff: { eligible: false, why: "not yet" }, outcome: { status, label: "x" }, inboundAts: [], lastInbound: null, sendWindow: { startHour: 8, endHour: 21 }, now: T0 }) } catch { return null } })()
  check("LT NEGATIVE with no lawful channel the proposal is a person, never a text or a call; an unchecked thread proposes nothing", pure("open")?.action === "A person on the lead desk reviews this thread" && pure("unknown")?.action === "Nothing proposed" && pure("open")?.decidedBy === "deterministic", { open: pure("open")?.action, unknown: pure("unknown")?.action })

  section("LT NEGATIVE · fail closed")
  seedLeads(fresh(U.bo, { refuse: { manager_completions: "permission denied (fixture)" } }))
  rows("lead_conversation_history").push({ id: u("6", 991), lead_id: LD.held, brokerage_id: B1, channel: "sms", direction: "inbound", message_content: "hello", metadata: {}, occurred_at: "2026-12-01T16:00:00.000Z", created_at: "2026-12-01T16:00:00.000Z" })
  const blind = (await drive(() => threadsOf({ limit: 50 }))).r as any
  check("LT NEGATIVE a refused obligation read marks the lead thread 'Not checked' and proposes nothing on it", (blind?.threads ?? []).length === 1 && blind.threads[0].outcome?.status === "unknown" && blind.threads[0].proposal?.action === "Nothing proposed", blind?.threads?.[0])
  seedLeads(fresh(U.bo, { refuse: { users: "permission denied (fixture)" } }))
  rows("lead_conversation_history").push({ id: u("6", 992), lead_id: LD.held, brokerage_id: B1, channel: "sms", direction: "inbound", message_content: "hello", metadata: {}, occurred_at: "2026-12-01T16:00:00.000Z", created_at: "2026-12-01T16:00:00.000Z" })
  const unver = (await drive(() => threadsOf({ limit: 50 }))).r as any
  check("LT NEGATIVE when the seat cannot be verified no lead thread is shown, and the lane SAYS it was not checked", (unver?.threads ?? []).length === 0 && /could not be verified|could not be checked/.test(unver?.leadLaneBlocked ?? ""), { n: (unver?.threads ?? []).length, blocked: unver?.leadLaneBlocked, err: unver?.error })
  const pageSrc = stripComments(raw("app/dashboard/communications/inbox/InboxClient.tsx"))
  check("LT POSITIVE the thread header renders a lead thread's outcome and the proposal (marked as a proposal); the list shows the blocked-lane notice", !/!isLeadThread && selectedConvo\.outcome/.test(pageSrc) && /selectedConvo\.proposal\.action/.test(pageSrc) && /Nothing is sent until a person acts on it/.test(pageSrc) && /leadLaneNotice/.test(pageSrc))
}

// ── P11 · persona results and the investor's stated criteria ────────────────────────────────────────────────────────
async function p11(PC: any) {
  const ACP = await load("app/actions/ai-client-portal.ts")
  const JT = await load("app/actions/journey-tasks.ts")
  const recommend = fn(ACP, "getRecommendedProperties"), complete = fn(JT, "completeTask")
  section("P11 · an investor with nothing stated is ASKED; an investor and a first-time buyer in one ZIP get different results")
  const empty = (() => { try { return PC.getInvestorCriteria({}) } catch { return null } })()
  check("P11 NEGATIVE an investor who stated nothing is never given a 7% target, a strategy or a portfolio size", !!empty && empty.targetCapRate === null && empty.investmentStrategy === null && empty.portfolioSize === null, empty)
  check("P11 POSITIVE what is missing is listed, so each one is asked", Array.isArray(empty?.missing) && empty.missing.join(",") === "targetCapRate,investmentStrategy,portfolioSize", empty?.missing)
  fresh(U.ivy)
  const inv = (await drive(() => recommend({ contactId: C.ivy, limit: 6 }))).r as any
  sit(U.finn)
  const ftb = (await drive(() => recommend({ contactId: C.finn, limit: 6 }))).r as any
  const ids = (r: any) => (r?.properties ?? []).map((p: any) => p.id).join(",")
  DUMP.investor = inv; DUMP.firstTimeBuyer = ftb
  // PHASE 2 (gate PF) RE-RULED these two phase-1 checks: phase 1 ranked the investor who stated NOTHING by price per square
  // foot — a goal chosen for her. The owner's rule is "ranked by the STATED goals; ask when unknown; never a default goal",
  // so the unstated investor now gets NO goal's order (newest first, said) and is asked her strategy first. The investor /
  // first-time-buyer contrast is kept, with a STATED investor, in pfFit below.
  const newest = (r: any) => ids(r) === [...(r?.properties ?? [])].sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at))).map((p: any) => p.id).join(",")
  check("PF POSITIVE the investor who stated no strategy is NOT ranked for a goal: newest first, and the plan says why", inv?.plan?.lens === "awaiting_goal" && inv?.plan?.goal === null && newest(inv) && ids(inv).split(",").length === 5 && /have not told us your strategy/.test(inv?.plan?.orderedBy ?? ""), { lens: inv?.plan?.lens, ids: ids(inv), o: inv?.plan?.orderedBy })
  check("PF POSITIVE her next step is to state her strategy, and it is the first thing asked (the cap rate and portfolio after it)", inv?.plan?.nextStep?.label === "Tell us your investment strategy" && (inv?.plan?.asks ?? [])[0] === PC.INVESTOR_CRITERIA_ASKS?.investmentStrategy && (inv?.plan?.asks ?? []).length === 3 && /tour/i.test(ftb?.plan?.nextStep?.label ?? ""), { inv: inv?.plan?.nextStep, asks: inv?.plan?.asks, ftb: ftb?.plan?.nextStep })
  check("PF NEGATIVE an unstated investor costs nothing: no rent lookup was made for her and no home carries a cap rate figure", G.__ZD3.rentCalls.length === 0 && (inv?.properties ?? []).length > 0 && (inv?.properties ?? []).every((p: any) => p.cap_rate?.status === "held" && p.cap_rate?.percent === undefined), { calls: G.__ZD3.rentCalls.length, caps: (inv?.properties ?? []).map((p: any) => p.cap_rate) })
  const invText = JSON.stringify({ p: (inv?.properties ?? []).map((p: any) => p.match_reason), s: inv?.plan?.nextStep, o: inv?.plan?.orderedBy })
  check("P11 NEGATIVE nothing shown to the unstated investor asserts a cap rate figure or a strategy she never gave", !/\d+(\.\d+)?%/.test(invText) && !/Buy and Hold/.test(invText) && (inv?.plan?.asks ?? []).includes(PC.INVESTOR_CRITERIA_ASKS?.targetCapRate), invText)
  check("P11 NEGATIVE another tenant's listing never reaches either client", !(inv?.properties ?? []).concat(ftb?.properties ?? []).some((p: any) => p.id === u("9", 5)))
  sit(U.ivy)
  const other = (await drive(() => recommend({ contactId: C.otherInv, limit: 6 }))).r as any
  check("P11 NEGATIVE a client cannot read another tenant's client's recommendations (the contact gate refuses first)", other?.success === false && (other?.properties ?? []).length === 0, other)

  section("P11 · a stated criterion is SAVED by the journey task and changes what she is shown")
  const done = (await drive(() => complete({ contactId: C.ivy, taskId: "criteria", taskName: "Investment criteria", taskType: "investment_criteria", formData: { target_cap_rate: "6.5", investment_strategy: "BRRRR", portfolio_size: "2" } }))).r as any
  const meta = rows("contacts").find((c) => c.id === C.ivy)?.metadata ?? {}
  check("P11 POSITIVE the stated cap rate, strategy and portfolio size are merged onto her record (tenant-pinned, counted)", done?.success === true && meta.target_cap_rate === 6.5 && meta.investment_strategy === "BRRRR" && meta.portfolio_size === 2, { done, meta })
  const after = (await drive(() => recommend({ contactId: C.ivy, limit: 6 }))).r as any
  DUMP.investorStated = after
  check("P11 POSITIVE with a stated target the next step runs the numbers against HER 6.5% and asks nothing more", /6\.5% target/.test(after?.plan?.nextStep?.label ?? "") && (after?.plan?.asks ?? ["x"]).length === 0, after?.plan)
  fresh(U.ivy)
  const garbled = (await drive(() => complete({ contactId: C.ivy, taskId: "criteria", taskName: "Investment criteria", taskType: "investment_criteria", formData: { target_cap_rate: "abc", investment_strategy: "Timeshare", portfolio_size: "-1" } }))).r as any
  check("P11 NEGATIVE a garbled form states nothing: no criterion is written", garbled?.success === true && Object.keys(rows("contacts").find((c) => c.id === C.ivy)?.metadata ?? {}).length === 0, rows("contacts").find((c) => c.id === C.ivy)?.metadata)
  fresh(U.finn)
  const notHers = (await drive(() => complete({ contactId: C.ivy, taskId: "criteria", taskName: "Investment criteria", taskType: "investment_criteria", formData: { target_cap_rate: "9" } }))).r as any
  check("P11 NEGATIVE another client cannot write her criteria (the contact gate refuses)", notHers?.success === false && Object.keys(rows("contacts").find((c) => c.id === C.ivy)?.metadata ?? {}).length === 0, notHers)
}

// ── PF · persona portal fit: the STATED goal orders, a stated constraint partitions, a cap rate only from a sourced rent ──
async function pfFit(PC: any, RE: any) {
  const ACP = await load("app/actions/ai-client-portal.ts")
  const recommend = fn(ACP, "getRecommendedProperties")
  const L = (n: number) => u("9", n)
  const idsOf = (r: any) => (r?.properties ?? []).map((p: any) => p.id)
  const asInvestor = async (meta: Row, opts: { rents?: boolean } = {}) => {
    fresh(U.ivy)
    const c = rows("contacts").find((x) => x.id === C.ivy)!
    c.metadata = meta
    if (opts.rents) {
      G.__ZD3.rentEligibility = { eligible: true, reason: "eligible" }
      // 3 beds: three asking rents (median $2,100); 2 beds: two ($1,900 / $2,000 → $1,950); 4 beds: ONE (too few for a median).
      G.__ZD3.rentals = { "32583|3": [2000, 2100, 2200], "32583|2": [1900, 2000], "32583|4": [3000] }
    }
    return (await drive(() => recommend({ contactId: C.ivy, limit: 6 }))).r as any
  }

  section("PF POSITIVE · the same homes, three STATED strategies → three orders, each naming the goal it serves")
  const hold = await asInvestor({ investment_strategy: "Buy and Hold", target_cap_rate: 4.8, portfolio_size: 1 }, { rents: true })
  const holdCalls = [...G.__ZD3.rentCalls]
  DUMP.pfHold = hold
  const flip = await asInvestor({ investment_strategy: "Fix and Flip", target_cap_rate: 4.8, portfolio_size: 1 }, { rents: true })
  const flipCalls = G.__ZD3.rentCalls.length
  DUMP.pfFlip = flip
  const whole = await asInvestor({ investment_strategy: "Wholesale", portfolio_size: 1 }, { rents: true })
  const wholeCalls = G.__ZD3.rentCalls.length
  check("PF POSITIVE Buy and Hold (target 4.8%): the home that clears the target first, then the homes that cannot be checked, then the ones below it", hold?.plan?.lens === "investor_income" && idsOf(hold).join(",") === [L(3), L(4), L(6), L(1), L(2)].join(",") && /^Ordered for your stated strategy, Buy and Hold \(rental income\): homes that clear your 4\.8% target first/.test(hold?.plan?.orderedBy ?? ""), { ids: idsOf(hold), o: hold?.plan?.orderedBy })
  check("PF POSITIVE Fix and Flip: lowest price per square foot first, then the oldest construction (a different order)", flip?.plan?.lens === "investor_value_add" && idsOf(flip).join(",") === [L(1), L(4), L(3), L(6), L(2)].join(",") && /Fix and Flip \(buying below value and adding value\)/.test(flip?.plan?.orderedBy ?? ""), { ids: idsOf(flip), o: flip?.plan?.orderedBy })
  check("PF POSITIVE Wholesale: the longest time on the market first (a third order, read from each listing's go-live date)", whole?.plan?.lens === "investor_wholesale" && idsOf(whole).join(",") === [L(1), L(6), L(3), L(2), L(4)].join(",") && idsOf(whole).join(",") !== idsOf(flip).join(",") && idsOf(whole).join(",") !== idsOf(hold).join(","), { ids: idsOf(whole) })

  section("PF POSITIVE · a cap rate only from a SOURCED rent, through the one rent reader, labelled, with its arithmetic shown")
  const byId = (r: any, n: number) => (r?.properties ?? []).find((p: any) => p.id === L(n))
  const expected = (median: number, price: number) => Number((((median * 12 - Math.round(median * 12 * 0.45)) / price) * 100).toFixed(2))
  check("PF POSITIVE the 3-bedroom homes share ONE lookup: 4.95% at $280,000 and 4.62% at $300,000, from the $2,100 median of 3 asking rents less the standing 45% operating-cost assumption", byId(hold, 3)?.cap_rate?.status === "sourced" && byId(hold, 3).cap_rate.percent === expected(2100, 280000) && byId(hold, 1)?.cap_rate?.percent === expected(2100, 300000) && /median asking rent of 3 comparable rental listings nearby \(\$2,100 a month\), less the standing 45% operating-cost assumption/.test(byId(hold, 3).cap_rate.basis ?? "") && byId(hold, 3).cap_rate.label === RE.PROVIDER_RENT_LABEL, { l3: byId(hold, 3)?.cap_rate, l1: byId(hold, 1)?.cap_rate?.percent, want: [expected(2100, 280000), expected(2100, 300000)] })
  check("PF POSITIVE the stated target is a constraint each home is checked against, in words", /Clears your 4\.8% target/.test(byId(hold, 3)?.match_reason ?? "") && /Below your 4\.8% target/.test(byId(hold, 1)?.match_reason ?? "") && /cannot be checked without a sourced rent/.test(byId(hold, 4)?.match_reason ?? ""), { l3: byId(hold, 3)?.match_reason, l1: byId(hold, 1)?.match_reason, l4: byId(hold, 4)?.match_reason })
  check("PF POSITIVE a rent the reader will not stand behind is HELD with the reader's own reason (one asking rent is not a market)", byId(hold, 4)?.cap_rate?.status === "held" && /^Cap rate held\. Only 1 comparable rental listing was published/.test(byId(hold, 4).cap_rate.reason ?? ""), byId(hold, 4)?.cap_rate)
  check("PF POSITIVE spend is bounded: 3 lookups for 4 rent queries — the fourth home is HELD and says it was not looked up, never estimated", holdCalls.length === 3 && byId(hold, 6)?.cap_rate?.status === "held" && /At most 3 rent lookups are made for one view/.test(byId(hold, 6).cap_rate.reason ?? ""), { calls: holdCalls.length, l6: byId(hold, 6)?.cap_rate })
  check("PF POSITIVE every lookup is the tenant's, on the portal's investment lane, attributed to this client (and there were lookups: an empty list proves nothing)", holdCalls.length > 0 && holdCalls.every((c) => c.brokerageId === B1 && c.systemSource === "portal_investment_snapshot" && c.contactId === C.ivy), holdCalls)
  check("PF POSITIVE the plan says how its cap rates were sourced, with the provider label a rent must carry", /^3 of these homes have a cap rate from a sourced rent\./.test(hold?.plan?.capRateNote ?? "") && (hold?.plan?.capRateNote ?? "").includes(RE.PROVIDER_RENT_LABEL ?? "∅"), hold?.plan?.capRateNote)

  section("PF NEGATIVE · no invented rent, no spend where the goal is not income, no inferred constraint")
  const dark = await asInvestor({ investment_strategy: "Buy and Hold", target_cap_rate: 4.8, portfolio_size: 1 })
  const darkCalls = G.__ZD3.rentCalls.length
  DUMP.pfDark = dark
  const readerSays = await (async () => { try { return await RE.estimateMonthlyRentFromComps({ brokerageId: B1, city: "Fixture Bay", state: "FL", zip: "32583", bedrooms: 3, systemSource: "portal_investment_snapshot" }) } catch { return null } })()
  const note = String(readerSays?.unavailableNote ?? "∅")
  check("PF NEGATIVE with the rent lane dark (no platform key here) every cap rate is HELD with the reader's own sentence; nothing is sourced, no provider is asked", (dark?.properties ?? []).length === 5 && (dark?.properties ?? []).filter((p: any) => p.id !== L(6)).every((p: any) => p.cap_rate?.status === "held" && (p.cap_rate.reason ?? "").includes(note.slice(1, 60))) && darkCalls === 0 && readerSays?.available === false && /^No home here has a sourced rent yet/.test(dark?.plan?.capRateNote ?? ""), { calls: darkCalls, note: note.slice(0, 120), caps: (dark?.properties ?? []).map((p: any) => p.cap_rate?.reason?.slice(0, 80)) })
  check("PF positive control: the same world with the lane open DOES source a cap rate (so the dark lane, not the fixture, held them)", byId(hold, 3)?.cap_rate?.status === "sourced")
  check("PF NEGATIVE a Fix and Flip and a Wholesale ask no rent and show no cap rate figure (today's rent is not their measure)", flipCalls === 0 && wholeCalls === 0 && [...(flip?.properties ?? []), ...(whole?.properties ?? [])].every((p: any) => p.cap_rate?.status === "held" && p.cap_rate?.percent === undefined) && /^Cap rate not looked up: a Fix and Flip/.test(byId(flip, 1)?.cap_rate?.reason ?? ""), { flipCalls, wholeCalls })
  const odd = await asInvestor({ investment_strategy: "Timeshare" }, { rents: true })
  check("PF NEGATIVE a strategy outside the list is not ranked for (no guessed goal): newest first, it is named back, and the strategy is asked", odd?.plan?.lens === "awaiting_goal" && /You told us "Timeshare", which is not one of the strategies we rank for/.test(odd?.plan?.orderedBy ?? "") && (odd?.plan?.asks ?? [])[0] === PC.INVESTOR_CRITERIA_ASKS?.investmentStrategy && G.__ZD3.rentCalls.length === 0, { o: odd?.plan?.orderedBy, asks: odd?.plan?.asks })

  const unstated = await asInvestor({}, { rents: true })
  check("PF NEGATIVE with the rent lane OPEN, an investor who stated no strategy still costs nothing: no lookup, no figure", G.__ZD3.rentCalls.length === 0 && (unstated?.properties ?? []).every((p: any) => p.cap_rate?.percent === undefined), G.__ZD3.rentCalls.length)

  section("PF · the first-time buyer: a STATED minimum partitions; an inferred one does not; no budget → asked, nothing assumed")
  const ftbWith = async (prefs: Row | null, budget: number | null) => {
    fresh(U.finn)
    const c = rows("contacts").find((x) => x.id === C.finn)!
    c.budget_max = budget
    if (prefs) rows("property_preferences").push({ id: u("8", 700), contact_id: C.finn, brokerage_id: B1, ...prefs })
    return (await drive(() => recommend({ contactId: C.finn, limit: 6 }))).r as any
  }
  const saidBaths = await ftbWith({ inferred_baths_min: 2, criteria_provenance: { minBaths: { source: "said", value: 2, evidence: "at least two bathrooms", channel: "portal", at: "2026-11-30T00:00:00.000Z", reason: null } } }, 400000)
  DUMP.pfFtbSaid = saidBaths
  const inferredBaths = await ftbWith({ inferred_baths_min: 2 }, 400000)
  check("PF POSITIVE a minimum the buyer SAID (two bathrooms) puts the homes that meet it first, and says why the others fall", idsOf(saidBaths).join(",") === [L(3), L(1), L(6), L(2)].join(",") && /^\$120,000 under your \$400,000 budget · 2 bathrooms \(you asked for at least 2\)/.test(byId(saidBaths, 3)?.match_reason ?? "") && /Only 1 bathroom \(you asked for at least 2\)/.test(byId(saidBaths, 6)?.match_reason ?? "") && /\(your budget, your minimum bathrooms\)/.test(saidBaths?.plan?.orderedBy ?? ""), { ids: idsOf(saidBaths), r3: byId(saidBaths, 3)?.match_reason, o: saidBaths?.plan?.orderedBy })
  check("PF NEGATIVE the same minimum only INFERRED does not constrain: newest first within the budget, and no bathroom claim", idsOf(inferredBaths).join(",") === [L(6), L(3), L(2), L(1)].join(",") && !(inferredBaths?.properties ?? []).some((p: any) => /bathrooms/.test(p.match_reason ?? "")), { ids: idsOf(inferredBaths) })
  const inferredBudget = await ftbWith({ inferred_max_price: 300000 }, null)
  DUMP.pfFtbNoBudget = inferredBudget
  check("PF NEGATIVE an inferred budget never filters: a buyer who stated none sees every active home, newest first, and is ASKED her budget (in Search, where what she says is saved)", idsOf(inferredBudget).join(",") === [L(6), L(4), L(3), L(2), L(1)].join(",") && inferredBudget?.plan?.nextStep?.label === "Tell us your budget" && inferredBudget?.plan?.nextStep?.href === `/portal/${C.finn}/search` && (inferredBudget?.plan?.asks ?? []).length === 1 && /have not told us your budget/.test(inferredBudget?.plan?.orderedBy ?? ""), { ids: idsOf(inferredBudget), next: inferredBudget?.plan?.nextStep })
  check("PF positive control: the inferred value IS on her record (so the reader saw it and declined it, not missed it)", rows("property_preferences").some((r) => r.contact_id === C.finn && r.inferred_max_price === 300000))
  check("PF POSITIVE the stated investor and the first-time buyer in one ZIP get different homes in a different order and different next steps", idsOf(hold).join(",") !== idsOf(saidBaths).join(",") && hold?.plan?.lens !== saidBaths?.plan?.lens && hold?.plan?.nextStep?.label !== saidBaths?.plan?.nextStep?.label, { hold: idsOf(hold), ftb: idsOf(saidBaths) })

  check("PF NEGATIVE a list nothing stated shaped is never labelled personalized (the unstated investor, the buyer with no stated budget, an unknown strategy); a stated one is", unstated?.plan?.personalized === false && odd?.plan?.personalized === false && inferredBudget?.plan?.personalized === false && hold?.plan?.personalized === true && saidBaths?.plan?.personalized === true && flip?.plan?.personalized === true, { unstated: unstated?.plan?.personalized, odd: odd?.plan?.personalized, nob: inferredBudget?.plan?.personalized, hold: hold?.plan?.personalized, ftb: saidBaths?.plan?.personalized })
  section("PF NEGATIVE · what a person reads")
  const said = [hold, flip, whole, dark, odd, saidBaths, inferredBudget].flatMap((r: any) => [r?.plan?.orderedBy, r?.plan?.capRateNote, r?.plan?.goal, r?.plan?.nextStep?.label, r?.plan?.nextStep?.why, ...(r?.plan?.asks ?? []), ...(r?.properties ?? []).flatMap((p: any) => [p.match_reason, p.cap_rate?.reason, p.cap_rate?.basis])]).filter((x): x is string => typeof x === "string" && x.length > 0)
  check("PF NEGATIVE no plan text, reason, held reason or basis carries a stored key or an id", said.length > 40 && !said.some((t) => ENUM_OR_UUID.test(t)), said.filter((t) => ENUM_OR_UUID.test(t)).slice(0, 4))
  const dash = stripComments(raw("app/components/portal/PersonaPropertiesDashboard.tsx"))
  check("PF POSITIVE the picked-for-you block renders the asks, the cap-rate note and each home's cap rate (sourced with its basis, or held with its reason)", /recommendationPlan\.asks\.map/.test(dash) && /recommendationPlan\.capRateNote/.test(dash) && /prop\.cap_rate\?\.status === "sourced"/.test(dash) && /prop\.cap_rate\.basis/.test(dash) && /prop\.cap_rate\.reason/.test(dash))
  // The investor layout has no Saved tab: before phase 2 the block lived only there, so the investor's ranking reached no
  // screen. The block must be called INSIDE the investor's Deal Flow tab (between its TabsContent and the next one).
  const deals = dash.indexOf('<TabsContent value="deals"'), nextTab = dash.indexOf("<TabsContent", deals + 1), call = dash.indexOf("renderPickedForYou()", deals)
  check("PF POSITIVE the investor's Deal Flow tab renders the picked-for-you block (her layout has no Saved tab)", deals > 0 && call > deals && call < nextTab, { deals, call, nextTab })
  // One order for one set of questions: the criteria card above the block and the plan's asks both come from the one
  // helper, strategy first (before this the card asked the cap rate first while the plan asked the strategy first).
  const allMissing = ["targetCapRate", "investmentStrategy", "portfolioSize"]
  check("PF POSITIVE the criteria card and the plan ask in ONE order, strategy first: both read investorCriteriaAsks", hasFn(PC, "investorCriteriaAsks") && /investorCriteriaAsks\(investorMissing\)/.test(dash) && JSON.stringify(PC.investorCriteriaAsks?.(allMissing)) === JSON.stringify(unstated?.plan?.asks) && PC.investorCriteriaAsks?.(allMissing)?.[0] === PC.INVESTOR_CRITERIA_ASKS?.investmentStrategy, { helper: hasFn(PC, "investorCriteriaAsks") ? PC.investorCriteriaAsks(allMissing) : null, plan: unstated?.plan?.asks })
}

// ── S6 · the getBuyerCoaching pair: one function, two layers, one path ──────────────────────────────────────────────
function appFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    const s = statSync(p)
    if (s.isDirectory()) { if (e !== "node_modules" && !e.startsWith(".")) appFiles(p, out) }
    else if (/\.(ts|tsx)$/.test(e)) out.push(p)
  }
  return out
}
/** Does this (comment-stripped) source reach the ENGINE's getBuyerCoaching? A static named import, or a dynamic import destructuring it. */
function reachesEngine(stripped: string): boolean {
  const statik = /import\s*\{[^}]*\bgetBuyerCoaching\b[^}]*\}\s*from\s*["']@\/lib\/intelligence\/coaching-engine["']/.test(stripped)
  const dynamic = /\{[^}]*\bgetBuyerCoaching\b[^}]*\}\s*=\s*await\s+import\(\s*["']@\/lib\/intelligence\/coaching-engine["']\s*\)/.test(stripped)
  return statik || dynamic
}
async function s6() {
  section("S6 · CLAUDE.md §6 — under app/ only the session door reaches the buyer-coaching engine")
  check("S6 positive control: a static import of the engine's getBuyerCoaching is recognised", reachesEngine(`import { getBuyerCoaching } from "@/lib/intelligence/coaching-engine"`))
  check("S6 positive control: the door's own dynamic import is recognised", reachesEngine(`const { getBuyerCoaching: coachingSurvivor } = await import("@/lib/intelligence/coaching-engine")`))
  check("S6 positive control: a TOMBSTONE that names the engine is not a call site once comments are stripped", !reachesEngine(stripComments(`// import { getBuyerCoaching } from "@/lib/intelligence/coaching-engine" — removed\nexport const x = 1`)))
  const reach = appFiles(join(ROOT, "app")).filter((f) => reachesEngine(stripComments(readFileSync(f, "utf8")))).map((f) => relative(ROOT, f)).sort()
  check("S6 the ONLY app/ file that reaches the engine is the session door app/actions/buyer-coaching.ts", reach.length === 1 && reach[0] === "app/actions/buyer-coaching.ts", reach)
  const page = stripComments(raw("app/dashboard/coaching/page.tsx"))
  check("S6 the coaching page imports the door and calls it with a contact id (the gate, the receipt, then the survivor)", /import\s*\{\s*getBuyerCoaching\s*\}\s*from\s*["']@\/app\/actions\/buyer-coaching["']/.test(page) && /getBuyerCoaching\(\{\s*contactId:\s*contact\.id\s*\}\)/.test(page))
  check("S6 the tombstone at the old import names the survivor at file:line", /lib\/intelligence\/coaching-engine\.ts:53/.test(raw("app/dashboard/coaching/page.tsx")) && /app\/actions\/buyer-coaching\.ts:36/.test(raw("app/dashboard/coaching/page.tsx")))
  const BC = await load("app/actions/buyer-coaching.ts")
  fresh(U.ann, { refuse: { buyer_stage_coaching: "permission denied (fixture)" } })
  const doorRun = await drive(() => fn(BC, "getBuyerCoaching")({ contactId: C.sam }))
  const door = doorRun.r as any
  check("S6 through the door the page now takes: staff seat → a card, a receipt, and no model call on a refused cache", door?.success === true && !!door.coaching?.coaching_headline && rows("agent_action_ledger").some((r) => r.action === "coaching.buyer_stage_card.load") && G.__ZD3.model === 0, door ?? doorRun.threw)
  sit(U.ivy)
  const asContact = (await drive(() => fn(BC, "getBuyerCoaching")({ contactId: C.sam }))).r as any
  check("S6 the door refuses a contact seat (the agent's playbook is not the buyer's)", asContact?.success === false, asContact)
}

// ── CDA · the review screens tell a refusal in words (integrator request from lane ZA2) ─────────────────────────────────
/** The shapes that put a door's refusal straight in front of a person: a toast or an error setter fed `x.error`. */
function rawRefusalRenders(stripped: string): string[] {
  const direct = /(toast\.(?:error|warning)|set[A-Z]\w*(?:Error|Notice|Message))\(\s*\[?\s*\(?\s*(?:"error"\s+in\s+\w+\s*(?:&&|\?)\s*)?\w+\??\.error\b/g
  const templated = /set[A-Z]\w*(?:Error|Notice|Message)\(\s*`[^`]*\$\{\s*\w+\??\.error\s*\}/g
  return [...stripped.matchAll(direct), ...stripped.matchAll(templated)].map((m) => m[0])
}
async function cdaWords(SP: any) {
  const explain = (step: string, e: unknown) => (hasFn(SP, "explainCdaRefusal") ? SP.explainCdaRefusal(step, e) : { message: String(e ?? ""), next: null })
  const said = (c: { message: string; next: string | null }) => `${c.message} ${c.next ?? ""}`
  section("CDA POSITIVE · every refusal a CDA door returns is told in words, with what to do next")
  const DOOR_FILES = ["app/actions/cda-portal.ts", "app/actions/cda-portal-list.ts", "lib/transactions/role-guard.ts", "lib/commission/closing-verification.ts",
    ...readdirSync(join(ROOT, "lib/transactions")).filter((f) => /^cda-.*\.ts$/.test(f)).map((f) => `lib/transactions/${f}`)]
  const codes = new Set<string>()
  for (const f of DOOR_FILES) {
    if (!existsSync(join(ROOT, f))) continue
    for (const m of stripComments(raw(f)).matchAll(/error:\s*["`]([a-z][a-z0-9_]*)(?=[:"`])/g)) codes.add(m[1])
  }
  check("CDA positive control: the code finder still recognises the codes it was written for (forbidden, agent_signoff_required, cannot_approve_from_status)", codes.has("forbidden") && codes.has("agent_signoff_required") && codes.has("cannot_approve_from_status"), [...codes].slice(0, 8))
  const unknownWords = explain("approve", "zz_no_such_refusal_code").message
  const ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427"
  const spoken = [...codes].sort().map((c) => {
    const input = /^cannot_[a-z_]+_from_status$/.test(c) ? `${c}:submitted` : `${c}: refused_detail ${ID}`
    return { c, copy: explain("approve", input) }
  })
  const leaks = spoken.filter(({ c, copy }) => said(copy).includes(c) || ENUM_OR_UUID.test(said(copy)) || said(copy).includes(ID)).map(({ c, copy }) => `${c} → ${said(copy)}`)
  check(`CDA POSITIVE none of the ${codes.size} refusal codes derived from the CDA doors reaches a person as a code, an id or a snake_case word`, codes.size > 0 && leaks.length === 0, leaks.slice(0, 4))
  const unexplained = spoken.filter(({ copy }) => copy.message === unknownWords || !copy.next && !/already set/.test(copy.message)).map(({ c }) => c)
  check(`CDA POSITIVE each of the ${codes.size} derived codes has its own words and a next step (none falls to the unknown-code sentence)`, codes.size > 0 && unexplained.length === 0, unexplained.slice(0, 8))
  const forb = explain("approve", "forbidden")
  check("CDA POSITIVE 'forbidden' on approval reads as the role it takes and who to ask", /Your role cannot do this step on a CDA\./.test(forb.message) && /compliance officer, a broker or an admin/.test(forb.next ?? ""), forb)
  const st = explain("approve", "cannot_approve_from_status:changes_requested")
  check("CDA POSITIVE a status refusal names where the CDA is, in words ('back with the agent for changes'), and says to refresh", /back with the agent for changes/.test(st.message) && /Refresh/.test(st.next ?? ""), st)
  const file = explain("approve", "closing_file_not_ready: 2 required documents not yet provided — all disclosures and brokerage docs must be on file.")
  check("CDA POSITIVE the closing file's own blocker sentences are kept after the words", /^The closing file is not ready\. 2 required documents not yet provided/.test(file.message), file)
  const door = "Only the brokerage's compliance officer, a broker or an admin can release a disbursement authorization to the closing agent — the deal's agent, coordinator and team lead cannot. Ask one of them to send it."
  check("CDA POSITIVE a refusal the door already wrote as a sentence is kept word for word", explain("send", door).message === door, explain("send", door))
  const md = hasFn(SP, "cdaMissingDocWords") ? SP.cdaMissingDocWords({ document_type: "purchase_agreement", reason: 'Status="pending_signature" — not finalized + signed' }) : ""
  check("CDA POSITIVE a missing-document line of the signature check reads in words ('Purchase agreement: it is pending signature — not finalized and signed')", md === "Purchase agreement: it is pending signature — not finalized and signed", md)

  section("CDA NEGATIVE · no code, no id, no database message — and the words decide nothing")
  const unk = explain("sign", "zz_unheard_of_refusal")
  check("CDA NEGATIVE an unknown code is never shown: the step's own words and a support next step", !said(unk).includes("zz_unheard_of_refusal") && /^The CDA was not signed\./.test(unk.message) && /platform support/.test(unk.next ?? ""), unk)
  const payee = explain("send", `cda_partner_payee_unnamed:${ID},${ID}`)
  check("CDA NEGATIVE an outside-payee refusal carrying partner ids shows no id", !said(payee).includes(ID) && /no name on file/.test(payee.message), payee)
  const db = explain("approve", "new row violates row-level security policy for table \"closing_disclosure_agreement\"")
  check("CDA NEGATIVE a database's own message is replaced by the step's words", !/violates|row-level|closing_disclosure_agreement/.test(said(db)) && /^The CDA was not approved/.test(db.message), db)
  const lower = explain("signature_check", "no CDA row of this deal matched")
  check("CDA NEGATIVE a lower-case technical line (not a door's sentence) is not shown as-is", lower.message !== "no CDA row of this deal matched" && /^The signature check did not run/.test(lower.message), lower)
  const none = explain("override", undefined)
  check("CDA NEGATIVE a refusal with no reason at all still says what did not happen and what to do", /^The manual override was not recorded\./.test(none.message) && !!none.next, none)
  const SCREENS = ["app/dashboard/compliance/components/os/cda-review-panel.tsx", "app/dashboard/transactions/[id]/cda/cda-workflow-client.tsx"]
  check("CDA positive control: the raw-render finder flags the shapes it was written for (a toast fed res.error, a setter fed res?.error, a templated stored.error)",
    rawRefusalRenders(`toast.error("error" in res ? res.error : "x")`).length === 1 && rawRefusalRenders(`setGateError([res?.error ?? "x"])`).length === 1 && rawRefusalRenders("setPrelimError(`Upload failed: ${stored.error}`)").length === 1 && rawRefusalRenders(`toast.error(copy.message)`).length === 0)
  for (const f of SCREENS) {
    const src = stripComments(raw(f))
    const rawShown = rawRefusalRenders(src)
    check(`CDA NEGATIVE ${f.split("/").slice(-1)[0]} puts no door refusal in front of a person unmapped, and reads the words from the policy module`, rawShown.length === 0 && /from\s*["']@\/lib\/transactions\/cda-signing-policy["']/.test(src) && /explainCdaRefusal\(/.test(src), rawShown.slice(0, 3))
  }
  const doorSrc = stripComments(raw("app/actions/cda-portal.ts"))
  check("CDA NEGATIVE the words decide nothing: no CDA door reads them, and the approval verdict is unchanged (an unsigned-off CDA is still refused)",
    !/explainCdaRefusal|cdaRefusalText/.test(doorSrc) && hasFn(SP, "canApproveCda") && SP.canApproveCda({ status: "submitted", agentSignedOff: false, role: "broker" }).error === "agent_signoff_required" && SP.canApproveCda({ status: "submitted", agentSignedOff: true, role: "agent" }).error === "forbidden")
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_ZD3_FAIL\nBLIND SPOTS\n  · the guard itself threw before it finished; nothing after the throw was judged`); process.exit(1) })
