#!/usr/bin/env tsx
/**
 * scripts/wave159-yrd-guard.ts   (test:wave159-yrd)   — wave 159, round Y review-repair lane RD (coaching / knowledge)
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * C1   a coaching moment's state (grants, completedAt, mentor, course) lived as plain JSON in tasks.description, which the generic
 *      task editor and (live RLS: tasks_tenant_update FOR UPDATE TO authenticated, tenant-only) any seat can rewrite. Now: updateTask
 *      refuses `description` on machine-owned sources, AND the state is HMAC-sealed per row so a write that reaches the column
 *      another way is not read.
 * C6   readMentorClientContext re-checks that the contact is STILL the granting agent's (contacts.agent_id).
 * C8   an edit to the regulated text of an ALREADY-published module passes the same review gate as publishing.
 * C12  matchTemplate pushes entitlement into the query (a library past 300 rows no longer hides the agent's own templates).
 * C13  accepting a moment is idempotent: a compare-and-set claim and a lookup before the mentor check-in task is created.
 *
 * DRIVEN over scripts/in-memory-supabase.ts through the real doors (updateTask, updateLearningModuleAction,
 * respondToCoachingMomentAction, shareClientWithMentorAction, readSharedClientCardAction, routeTeachableMoment,
 * readMentorClientContext). Stubbed: the session client, the model routers, the provider dispatcher, fetch (COUNTED), Next shims.
 * Source scans read STRIPPED source (scripts/strip-comments.ts).
 *
 * BLIND SPOTS: RLS is not modelled; true parallelism is not modelled (the in-memory client interleaves at await points, which is
 * what the concurrent-accept check exercises); the HMAC key is a test key, so what is proven is "the reader refuses what the key
 * did not sign", not key management.
 */
import { registerHooks } from "node:module"
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import { readFileSync } from "node:fs"
import { createHmac } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159YRD_ROOT ? resolve(process.env.W159YRD_ROOT) : process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const REAL = { warn: console.warn, error: console.error, log: console.log, info: console.info }
let quietDepth = 0 // concurrent drives share ONE silence; the console is restored to the originals when the last one ends
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
  quietDepth++
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally {
    if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log; console.info = REAL.info }
  }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159a40`.slice(0, 36)
const B1 = u("b", 1), B2 = u("b", 2), T1 = u("7", 1)
const U_AGENT = u("a", 1), U_AGENT2 = u("a", 2), U_BROKER = u("a", 5), U_MENTOR = u("a", 7), U_OTHER = u("a", 8), U_TL = u("a", 4)
const AG = { agent: u("e", 1), agent2: u("e", 2), mentor: u("e", 7), broker: u("e", 5), tl: u("e", 4) }
const C1 = u("c", 1), C2 = u("c", 2)
const COURSE = u("d", 1), PUB_BY_AGENT = u("d", 4), PUB_BY_BROKER = u("d", 5), DRAFT_MOD = u("d", 6)
const TPL = u("f", 1), TPL_OTHER_PRIVATE = u("f", 5), TPL_OWN_PRIVATE = u("f", 6)
const QUIZ = [{ q: "What first?", choices: ["Argue", "Ask what they compare to", "Hang up"], correct_idx: 1, explainer: "Questions first." }]
const CLEAN_BODY = "# Opening a buyer consultation\n\n## Ask before you tell\nStart every first meeting by asking what the buyer already knows about the area.\n\n## Close with one next step\nAgree one dated next step before you leave."
const REGULATED_BODY = "# Commission talk\n\nWhen a seller asks about commission, explain that the commission is negotiable and always disclose it in writing before the listing agreement."
const TEST_KEY = "yrd-guard-test-key-not-a-secret-0123456789abcdef"

function world(opts: { bulkOtherTemplates?: number; refuse?: Record<string, string> } = {}): MemClient {
  const usr = (id: string, brokerage: string, type: string, team: string | null, first: string) => ({ id, brokerage_id: brokerage, user_type: type, platform_role: null, team_id: team, location_id: null, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}@example.test`, created_at: "2026-01-01T00:00:00.000Z" })
  const ag = (id: string, user: string, brokerage: string, team: string | null) => ({ id, user_id: user, brokerage_id: brokerage, team_id: team, location_id: null, is_active: true, first_name: "A", last_name: "G", email: `${id.slice(0, 6)}@example.test` })
  const bulk: Row[] = Array.from({ length: opts.bulkOtherTemplates ?? 0 }, (_, i) => ({ id: u("0", i + 1), template_name: `Price objection pricing filler ${i}`, template_type: "script", template_body: "x", brokerage_id: B2, author_user_id: U_OTHER, visibility: "brokerage_only", rating: 5, usage_count: 99, metadata: {} }))
  return memSupabase({
    brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage" }, { id: B2, name: "Other Realty", plan_tier: "brokerage" }],
    users: [usr(U_AGENT, B1, "agent", T1, "Ann"), usr(U_AGENT2, B1, "agent", null, "Bea"), usr(U_BROKER, B1, "broker", null, "Bo"), usr(U_MENTOR, B1, "agent", null, "Mina"), usr(U_OTHER, B2, "agent", null, "Yui"), usr(U_TL, B1, "team_lead", T1, "Tess")],
    agents: [ag(AG.agent, U_AGENT, B1, T1), ag(AG.agent2, U_AGENT2, B1, null), ag(AG.mentor, U_MENTOR, B1, null), ag(AG.broker, U_BROKER, B1, null), ag(AG.tl, U_TL, B1, T1)],
    teams: [{ id: T1, brokerage_id: B1, name: "Team One", team_lead_id: U_TL, location_id: null, deleted_at: null }],
    team_members: [], locations: [], role_assignments: [],
    agent_mentor_relationships: [{ id: u("9", 1), brokerage_id: B1, mentor_agent_id: AG.mentor, mentee_agent_id: AG.agent, status: "active", end_date: null }],
    contacts: [
      { id: C1, contact_id: u("c", 11), brokerage_id: B1, agent_id: AG.agent, first_name: "Sam", last_name: "Buyerson", email: "sam@example.test", phone: "+15555550123", buyer_stage: "touring", deleted_at: null },
      { id: C2, contact_id: u("c", 12), brokerage_id: B1, agent_id: AG.agent2, first_name: "Pat", last_name: "Sellers", email: "pat@example.test", phone: "+15555550177", buyer_stage: "browsing", deleted_at: null },
    ],
    learning_modules: [
      { id: COURSE, brokerage_id: B1, team_id: null, title: "Answering a price objection", summary: "How to keep a price conversation open.", body: CLEAN_BODY, status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U_BROKER, required: false, display_priority: 5, view_count: 0 },
      { id: PUB_BY_AGENT, brokerage_id: B1, team_id: null, title: "A published lesson", summary: "s", body: CLEAN_BODY, status: "published", gap_tags: [], stage_tags: [], audience_roles: ["agent"], quiz_questions: null, authored_by: U_AGENT, required: false, display_priority: 1, view_count: 0 },
      { id: PUB_BY_BROKER, brokerage_id: B1, team_id: null, title: "Broker's published lesson", summary: "s", body: CLEAN_BODY, status: "published", gap_tags: [], stage_tags: [], audience_roles: ["agent"], quiz_questions: null, authored_by: U_BROKER, required: false, display_priority: 1, view_count: 0 },
      { id: DRAFT_MOD, brokerage_id: B1, team_id: null, title: "A draft lesson", summary: "s", body: CLEAN_BODY, status: "draft", gap_tags: [], stage_tags: [], audience_roles: ["agent"], quiz_questions: null, authored_by: U_BROKER, required: false, display_priority: 1, view_count: 0 },
    ],
    learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: [],
    template_marketplace: [
      ...bulk,
      { id: TPL, template_name: "Price objection reply script", template_type: "script", template_body: "Ask.", brokerage_id: B1, author_user_id: U_BROKER, visibility: "brokerage_only", rating: 4.6, usage_count: 12, metadata: {} },
      { id: TPL_OTHER_PRIVATE, template_name: "Price objection private of Bea pricing", template_type: "script", template_body: "x", brokerage_id: B1, author_user_id: U_AGENT2, visibility: "private", rating: 5, usage_count: 50, metadata: {} },
    ],
    plan_tasks: [], showings: [], showing_feedback: [], transactions: [], transaction_deadlines: [], transaction_documents: [], contact_consent_events: [], agent_client_messages: [], mentor_sessions: [],
    tasks: [], notifications: [], agent_action_ledger: [], call_coaching_insights: [], agent_certifications: [], ai_tool_usage: [], feature_usage: [], activities: [], communications: [], messages: [],
  }, { uuidIds: true, stampCreatedAt: true, refuse: opts.refuse ?? {} })
}

const G = globalThis as any
G.__YRD = {
  mem: world() as MemClient, seat: null as string | null, model: 0, net: 0,
  sess: () => { const m = G.__YRD.mem; return Object.assign(m, { auth: { getUser: async () => ({ data: { user: G.__YRD.seat ? { id: G.__YRD.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } }) },
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const MODEL = "globalThis.__YRD.model++"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__YRD.sess() }; export async function createServerClient(){ return globalThis.__YRD.sess() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__YRD.sess() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${MODEL}; return { text: "{}" } }; export async function generateObjectRouted(){ ${MODEL}; return { object: {} } }; export async function streamTextRouted(){ ${MODEL}; return { textStream: (async function*(){ yield 'x' })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${MODEL}; return { data: null } }; export async function generateAIText(){ ${MODEL}; return { text: 'stub' } }; export async function generateChatResponse(){ ${MODEL}; return { text: 'stub' } }; export async function generateAIObject(){ ${MODEL}; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": "export async function dispatchEmail(){ return { ok: true, sent: true, success: true } }; export async function dispatchSms(){ return { ok: true, sent: true, success: true } }",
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
process.env.SECRETS_ENCRYPTION_KEY = TEST_KEY
;(globalThis as any).fetch = async () => { G.__YRD.net++; throw new Error("network disabled in the RD proof") }

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`    (could not load ${p}: ${(e as Error).message.slice(0, 160)})`); return {} } }
function fresh(seat: string | null, opts: Parameters<typeof world>[0] = {}): MemClient {
  G.__YRD.mem = world(opts); G.__YRD.seat = seat; G.__YRD.model = 0; G.__YRD.net = 0
  return G.__YRD.mem as MemClient
}
const sit = (seat: string | null) => { G.__YRD.seat = seat }
const rows = (t: string): Row[] => (G.__YRD.mem.tables[t] ?? []) as Row[]
const svc = () => G.__YRD.mem as MemClient
const fn = (mod: any, name: string): ((...a: any[]) => Promise<any>) => (typeof mod?.[name] === "function" ? mod[name] : async () => { throw new Error(`${name} does not exist at this tree`) })

/** The seal the product writes, recomputed here from the same subkey label — a TEST HELPER to prove what a sealed forgery would still not get. */
async function testSeal(rowId: string, state: unknown): Promise<string> {
  const { derivedSigningKeys } = await import(pathToFileURL(join(ROOT, "lib/security/secret-crypto.ts")).href)
  const json = JSON.stringify(state)
  const sig = createHmac("sha256", derivedSigningKeys("coaching-moment-state:v1")[0]).update(`${rowId}\n${json}`).digest("base64url")
  return `[COACHING_MOMENT]${json}\n[SEAL]${sig}`
}
const stateOf = (taskRow: Row): any => { const t = String(taskRow.description ?? ""); const i = t.indexOf("[COACHING_MOMENT]"); const rest = t.slice(i + 17); const cut = rest.lastIndexOf("\n[SEAL]"); return JSON.parse(cut < 0 ? rest : rest.slice(0, cut)) }
const momentRows = () => rows("tasks").filter((t) => t.source === "coaching_moment")

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function c1c6() {
  const AC = await load("lib/kernel/agent-coaching.ts")
  const MS = await load("app/actions/onboarding/mentor-session.ts")
  const TK = await load("app/actions/tasks.ts")
  const route = fn(AC, "routeTeachableMoment"), listMoments = fn(AC, "listMyCoachingMoments"), readCard = fn(AC, "readMentorClientContext")
  const respond = fn(MS, "respondToCoachingMomentAction"), share = fn(MS, "shareClientWithMentorAction"), readShared = fn(MS, "readSharedClientCardAction")
  const updateTask = fn(TK, "updateTask")

  section("C1 · the generic task editor does not rewrite machine state; the state is sealed")
  fresh(U_AGENT)
  const r = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
  const id = (r.r as any)?.plan?.momentId as string
  check("C1 POSITIVE the door still routes a moment (the sealed write path works)", (r.r as any)?.ok === true && !!id, r)
  const row0 = momentRows()[0]
  check("C1 POSITIVE the stored description carries a seal", /\n\[SEAL\][A-Za-z0-9_-]{20,}$/.test(String(row0?.description ?? "")), String(row0?.description).slice(-60))
  const before = String(row0?.description)
  const up = await drive(() => updateTask({ taskId: id, description: "[COACHING_MOMENT]{\"v\":1}" }))
  check("C1 NEGATIVE updateTask refuses a description change on a coaching_moment task", (up.r as any)?.success === false, up)
  check("C1 NEGATIVE … and the stored state is byte-identical afterwards", String(momentRows()[0]?.description) === before)
  const ti = await drive(() => updateTask({ taskId: id, title: "Renamed by the agent" }))
  check("C1 POSITIVE the same door still edits the title of that task (only the machine column is closed)", (ti.r as any)?.success === true && momentRows()[0]?.title === "Renamed by the agent", ti)
  svc().tables.tasks.push({ id: u("1", 1), brokerage_id: B1, assigned_to_agent_id: AG.agent, source: "ai_callback", title: "Callback", description: "note\n{\"v\":1}", status: "pending" })
  const cb = await drive(() => updateTask({ taskId: u("1", 1), description: "x" }))
  check("C1 NEGATIVE the ai_callback task (JSON note in description) is closed the same way", (cb.r as any)?.success === false && rows("tasks").find((t) => t.id === u("1", 1))?.description === "note\n{\"v\":1}", cb)
  svc().tables.tasks.push({ id: u("1", 2), brokerage_id: B1, assigned_to_agent_id: AG.agent, source: "manual", title: "Call Sam", description: "old", status: "pending" })
  const plain = await drive(() => updateTask({ taskId: u("1", 2), description: "new words" }))
  check("C1 POSITIVE (control) an ordinary task's description is still editable — the refusal is not blanket", (plain.r as any)?.success === true && rows("tasks").find((t) => t.id === u("1", 2))?.description === "new words", plain)

  // legit path end to end
  await drive(() => respond(id, "accepted"))
  sit(U_AGENT)
  const g = await drive(() => share(id, C1))
  sit(U_MENTOR)
  const ok = await drive(() => readShared(id, C1))
  check("C1 POSITIVE accept → share → the assigned mentor reads the redacted card through the sealed state", (g.r as any)?.ok === true && (ok.r as any)?.ok === true && (ok.r as any)?.card?.firstName === "Sam", { g, ok })

  // forgery by direct write (the live RLS lets any tenant seat do this)
  const forge = async (mut: (s: any) => void) => { const row = momentRows()[0]; const s = stateOf(row); mut(s); row.description = `[COACHING_MOMENT]${JSON.stringify(s)}\n[SEAL]${String(row.description).split("\n[SEAL]")[1]}` }
  sit(U_MENTOR)
  const baseline = await drive(() => readShared(id, C2))
  check("C1 NEGATIVE (before any forgery) the mentor has no grant for C2 and is refused", (baseline.r as any)?.ok === false, baseline)
  await forge((s) => { s.grants.push({ contactId: C2, mentorUserId: U_MENTOR, grantedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString(), revokedAt: null }) })
  const forged = await drive(() => readShared(id, C2))
  check("C1 NEGATIVE a grant added by editing the stored JSON (old seal kept) is not honoured: the mentor is refused another agent's client", (forged.r as any)?.ok === false && !JSON.stringify(forged.r).includes("Pat"), forged)
  sit(U_AGENT)
  const gone = await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT }))
  check("C1 NEGATIVE … and a moment whose state no longer verifies is not shown at all (fail closed)", Array.isArray(gone.r) && (gone.r as any[]).length === 0, gone)

  fresh(U_AGENT)
  const r2 = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
  const id2 = (r2.r as any)?.plan?.momentId as string
  const row2 = momentRows()[0]
  const s2 = stateOf(row2); s2.completedAt = new Date().toISOString()
  row2.description = `[COACHING_MOMENT]${JSON.stringify(s2)}\n[SEAL]${String(row2.description).split("\n[SEAL]")[1]}`
  const shown = (await drive(() => listMoments(svc(), { brokerageId: B1, userId: U_AGENT }))).r as any[] | undefined
  check("C1 NEGATIVE setting completedAt by editing the JSON does not render 'Completed' (no passed quiz exists)", !shown?.some((p) => p.state === "completed"), shown?.map((p) => p.state))
  const unsealed = await drive(() => respond(id2, "accepted"))
  check("C1 NEGATIVE a moment with a tampered state cannot be accepted (nothing enrolled, no mentor task)", (unsealed.r as any)?.ok === false && rows("learning_assignments").length === 0 && !rows("tasks").some((t) => t.source === "coaching_mentor_checkin"), unsealed)
  row2.description = `[COACHING_MOMENT]${JSON.stringify(stateOf(row2))}`
  check("C1 NEGATIVE an UNSEALED state (plain JSON, as written before this fix) is refused too", (await drive(() => respond(id2, "viewed"))).r !== undefined && (((await drive(() => respond(id2, "viewed"))).r as any)?.ok === false))

  // a moment's seal does not move to another row
  fresh(U_AGENT)
  const a = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any
  const b = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "low_conversion" }))).r as any
  if (momentRows().length === 2) {
    const [ra, rb] = momentRows()
    rb.description = ra.description
    const moved = await drive(() => respond(b?.plan?.momentId, "viewed"))
    check("C1 NEGATIVE a sealed description copied onto ANOTHER moment row does not verify there", (moved.r as any)?.ok === false, moved)
  } else check("C1 (setup) two moments were routed for the row-binding check", false, { a, b })

  // the recorded mentor: a state sealed with a different recorded mentor than the grant's reader
  section("C1 · the grant must name the moment's recorded mentor (read-side defence, sealed fixture)")
  fresh(U_AGENT)
  const r3 = await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))
  const id3 = (r3.r as any)?.plan?.momentId as string
  {
    const row = momentRows()[0], s = stateOf(row)
    s.grants = [{ contactId: C1, mentorUserId: U_MENTOR, grantedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString(), revokedAt: null }]
    row.description = await testSeal(id3, s)
    const live = await drive(() => readCard(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, momentId: id3, contactId: C1 }))
    check("C1 POSITIVE (control) a correctly sealed grant for the recorded mentor reads", (live.r as any)?.ok === true, live)
    s.mentorUserId = U_OTHER
    row.description = await testSeal(id3, s)
    const wrong = await drive(() => readCard(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, momentId: id3, contactId: C1 }))
    check("C1 NEGATIVE a sealed state whose recorded mentor is someone else does not honour a grant naming this mentor", (wrong.r as any)?.ok === false, wrong)

    section("C6 · the grant ends when the contact is no longer the granting agent's")
    s.mentorUserId = U_MENTOR
    row.description = await testSeal(id3, s)
    const still = await drive(() => readCard(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, momentId: id3, contactId: C1 }))
    check("C6 POSITIVE before reassignment the same grant reads (positive control)", (still.r as any)?.ok === true, still)
    rows("contacts").find((c) => c.id === C1)!.agent_id = AG.agent2
    const moved = await drive(() => readCard(svc(), { brokerageId: B1, mentorUserId: U_MENTOR, momentId: id3, contactId: C1 }))
    check("C6 NEGATIVE after the contact is reassigned to another agent the live grant refuses the read", (moved.r as any)?.ok === false && !JSON.stringify(moved.r).includes("Sam"), moved)
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function c13() {
  const AC = await load("lib/kernel/agent-coaching.ts")
  const MS = await load("app/actions/onboarding/mentor-session.ts")
  const route = fn(AC, "routeTeachableMoment"), respond = fn(MS, "respondToCoachingMomentAction")
  const checkins = () => rows("tasks").filter((t) => t.source === "coaching_mentor_checkin")

  section("C13 · accepting a moment is idempotent")
  fresh(U_AGENT)
  let id = ((await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any)?.plan?.momentId as string
  const one = await drive(() => respond(id, "accepted"))
  check("C13 POSITIVE one accept: enrolled, mentor asked, exactly one check-in task and one assignment", (one.r as any)?.ok === true && checkins().length === 1 && rows("learning_assignments").length === 1, { one, n: checkins().length })
  await drive(() => respond(id, "accepted"))
  check("C13 POSITIVE a repeated accept changes nothing (still 1 task, 1 assignment)", checkins().length === 1 && rows("learning_assignments").length === 1)

  fresh(U_AGENT)
  id = ((await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any)?.plan?.momentId as string
  const both = await Promise.all([drive(() => respond(id, "accepted")), drive(() => respond(id, "accepted"))])
  check("C13 NEGATIVE two CONCURRENT accepts create ONE mentor check-in task", checkins().length === 1, { n: checkins().length, both: both.map((b) => (b.r as any)?.ok) })
  check("C13 NEGATIVE … and one learning assignment", rows("learning_assignments").length === 1, rows("learning_assignments").length)

  fresh(U_AGENT)
  id = ((await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any)?.plan?.momentId as string
  // the crash window: the check-in task was inserted, the moment never recorded mentorTaskId
  svc().tables.tasks.push({ id: u("2", 1), brokerage_id: B1, assigned_to_agent_id: AG.mentor, created_by_agent_id: AG.agent, source: "coaching_mentor_checkin", title: "Check in with Ann", tags: ["coaching_mentor_checkin", "pricing_objection", `moment:${id}`], status: "pending" })
  await drive(() => respond(id, "accepted"))
  check("C13 NEGATIVE a retry after a crash between the task insert and the moment save finds the existing check-in task and creates no second one", checkins().length === 1, checkins().map((c) => c.id))
  // a failed enrolment puts the claim back so the agent can retry
  fresh(U_AGENT, { refuse: { learning_assignments: "boom" } })
  id = ((await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any)?.plan?.momentId as string
  const failed = await drive(() => respond(id, "accepted"))
  check("C13 POSITIVE a refused enrolment is reported, no mentor is asked, and the decision is NOT consumed (retry possible)", (failed.r as any)?.ok === false && checkins().length === 0 && stateOf(momentRows()[0]).decision === null, { failed, decision: stateOf(momentRows()[0]).decision })
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function c12() {
  const AC = await load("lib/kernel/agent-coaching.ts")
  const route = fn(AC, "routeTeachableMoment")
  section("C12 · template entitlement is the query, not a post-filter of 300 arbitrary rows")
  fresh(U_AGENT)
  const small = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any
  check("C12 POSITIVE (control, small library) the tenant's proven template is offered", small?.plan?.template?.id === TPL, small?.plan?.template)
  fresh(U_AGENT, { bulkOtherTemplates: 350 })
  const big = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any
  check("C12 NEGATIVE-DEFECT a library with 350 OTHER-tenant templates ahead of it still offers the agent's own template", big?.plan?.template?.id === TPL, big?.plan?.template)
  check("C12 NEGATIVE another tenant's brokerage_only template is not offered (entitlement still holds)", !String(big?.plan?.template?.id ?? "").startsWith("0000"), big?.plan?.template)
  check("C12 NEGATIVE another agent's PRIVATE template is not offered", big?.plan?.template?.id !== TPL_OTHER_PRIVATE, big?.plan?.template)
  fresh(U_AGENT, { refuse: { template_marketplace: "denied" } })
  const refused = (await drive(() => route(svc(), { brokerageId: B1, agentUserId: U_AGENT, kind: "pricing_objection" }))).r as any
  check("C12 NEGATIVE a refused library read offers no template (could-not-read is not 'no template' nor a guess)", refused?.ok === true && refused.plan.template === null, refused)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function c8() {
  const LM = await load("app/actions/learning-modules.ts")
  const AP = await load("lib/knowledge/article-publication.ts")
  const upd = fn(LM, "updateLearningModuleAction")
  section("C8 · the regulated-text gate also guards an edit to an already-published module")
  check("C8 positive control: the finder sees the regulated text used below", (AP.regulatedReasons?.(REGULATED_BODY) ?? []).length > 0 && (AP.regulatedReasons?.(CLEAN_BODY) ?? ["x"]).length === 0)
  const bodyOf = (id: string) => rows("learning_modules").find((m) => m.id === id)?.body
  fresh(U_BROKER)
  const own = await drive(() => upd(PUB_BY_BROKER, { body: REGULATED_BODY }))
  check("C8 NEGATIVE the author edits their OWN published lesson into regulated text → refused, body unchanged", (own.r as any)?.ok === false && bodyOf(PUB_BY_BROKER) === CLEAN_BODY, own)
  const clean = await drive(() => upd(PUB_BY_BROKER, { body: CLEAN_BODY + "\n\nOne more line." }))
  check("C8 POSITIVE an ordinary edit to a published lesson still goes through", (clean.r as any)?.ok === true && /One more line/.test(String(bodyOf(PUB_BY_BROKER))), clean)
  const other = await drive(() => upd(PUB_BY_AGENT, { body: REGULATED_BODY }))
  check("C8 POSITIVE a non-author broker (a reviewer seat) may edit another author's published lesson into regulated text — the same rule as publishing it", (other.r as any)?.ok === true && bodyOf(PUB_BY_AGENT) === REGULATED_BODY, other)
  const title = await drive(() => upd(PUB_BY_BROKER, { title: "Commission talk for sellers" }))
  check("C8 NEGATIVE a regulated TITLE on the author's own published lesson is refused too", (title.r as any)?.ok === false, title)
  const draft = await drive(() => upd(DRAFT_MOD, { body: REGULATED_BODY }))
  check("C8 POSITIVE (control) a DRAFT's regulated text is not blocked by an edit (only publishing it is gated)", (draft.r as any)?.ok === true && bodyOf(DRAFT_MOD) === REGULATED_BODY, draft)
  const pub = await drive(() => upd(DRAFT_MOD, { status: "published" }))
  check("C8 NEGATIVE publishing that regulated draft as its own author is still refused (existing rule intact)", (pub.r as any)?.ok === false, pub)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
function sources() {
  section("source scans (stripped source; positive control beside each)")
  const strip = (p: string) => blankStrings(stripComments(readFileSync(join(ROOT, p), "utf8")))
  const stripKeepStrings = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))
  const tasks = stripKeepStrings("app/actions/tasks.ts")
  const iUpd = tasks.indexOf("export async function updateTask")
  const body = tasks.slice(iUpd, tasks.indexOf("export async function completeTask"))
  check("C1 updateTask asks isMachineStateTaskSource before its .update(updates)", /isMachineStateTaskSource\(/.test(body) && body.indexOf("isMachineStateTaskSource(") < body.indexOf(".update(updates)"), body.length)
  check("C1 positive control: the scan fails a copy of updateTask with the check removed", !(/isMachineStateTaskSource\(/.test(body.replace(/isMachineStateTaskSource\(/g, "x("))))
  const ac = strip("lib/kernel/agent-coaching.ts")
  const acS = stripKeepStrings("lib/kernel/agent-coaching.ts")
  const decodeLines = ac.split("\n").filter((l) => /decodeMoment\(/.test(l) && !/function decodeMoment/.test(l))
  const withId = (l: string) => /decodeMoment\(.+,\s*[\w.]+\)/.test(l)
  check("C1 every decodeMoment call passes the row id (a seal is row-bound)", decodeLines.length >= 5 && decodeLines.every(withId), decodeLines)
  check("C1 positive control: a call without the id would be caught by the same test", !withId("const s = decodeMoment(r.description)"))
  check("C12 matchTemplate no longer reads template_marketplace with a bare limit(300) (entitlement is in the query)", !/from\("template_marketplace"\)\.select\("[^"]*"\)\.limit\(300\)/.test(acS) && /eq\("visibility", "brokerage_only"\)\.eq\("brokerage_id", brokerageId\)/.test(acS))
  check("C12 positive control: the old shape IS matched by the same pattern", /from\("template_marketplace"\)\.select\("[^"]*"\)\.limit\(300\)/.test(`svc.from("template_marketplace").select("id, x").limit(300)`))
  const lm = stripKeepStrings("app/actions/learning-modules.ts")
  check("C8 updateLearningModuleAction gates on 'will be published' and on text edits", /willBePublished/.test(lm) && /touchesText/.test(lm))
}

let finished = false
// An event loop that drains while a check still awaits (a door that never settles) must read as a failure, never as silence.
process.on("exit", (code) => { if (!finished) { process.stdout.write(`\nWAVE159_YRD_FAIL (the run ended before its last check: ${passed} passed, ${failed} failed)\n`); process.exitCode = code || 1 } })
async function main() {
  console.log(`ROOT ${ROOT}`)
  for (const [name, run] of [["C1+C6", c1c6], ["C13", c13], ["C12", c12], ["C8", c8], ["sources", async () => sources()]] as Array<[string, () => Promise<void>]>) {
    try { await run() } catch (e) { check(`${name} ran to the end`, false, (e as Error).message) }
  }
  finished = true
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? `WAVE159_YRD_PASS ${passed}/0` : "WAVE159_YRD_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_YRD_FAIL (crashed)"); process.exit(1) })
