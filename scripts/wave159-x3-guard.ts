#!/usr/bin/env tsx
/**
 * scripts/wave159-x3-guard.ts — WAVE 159 · LANE 159X3: the leftovers of repair lanes F4, F5, B and E1 (identity, public and
 * outbound doors). Each fixed row is DRIVEN through the real exported door over scripts/in-memory-supabase.ts, loaded from
 * W159X3_ROOT (default: this tree) so the same file run against the unfixed tree shows which cases were admitted there.
 * Providers are SIMULATED AND COUNTED: Meta's audience upload (graphPost), BatchData, the carrier lookup, the model, the invite
 * dispatcher and global fetch (every request recorded; nothing leaves the process). No live database, no paid call, no outbound
 * message.
 *
 *   X3-01 (R2C-11)   lib/kernel/tenant-creation.ts createTenantCore — an existing sign-in with no tenant is not re-pinned to a new
 *                    tenant by whoever types its e-mail; only its own session (adoptExistingOwner) anchors it.
 *   X3-02 (R2C-12)   app/actions/isa-phone-numbers.ts, lib/voice/sms-inbound.ts, lib/voice/number-provisioning.ts — ONE stored
 *                    spelling of a number (lib/ads/connectors/pii.ts normalizePhoneE164) on write and on lookup.
 *   X3-03 (R2C-13)   lib/kernel/agent-onboarding.ts completeAISessionStep — a quiz step completes only on a stored passing attempt;
 *                    a self-reported quizScore is never written.
 *   X3-04 (R2C-14)   constant-time compares on the platform secret in the action doors; the scrape-test spend gate.
 *   X3-05 (R2D-P2e)  lib/agentic-os/connector-gateway.ts — the host rule at FETCH time, on resolved addresses and on every hop.
 *   X3-06 (R2D-P2j)  app/api/cron/audience-sync-runner — an ad-audience upload needs a recorded basis; another tenant's member is
 *                    never uploaded; the run says how many were left out and why.
 *   X3-07 (159B)     app/actions/admin/invitations.ts resendInvitationAction — the create door's role rule, one function.
 *   X3-08 (159B)     app/actions/ai-showing-management.ts aiAnalyzeShowingFeedback — the lead-score refusal is read and reported.
 *   X3-09 / X3-10    the DSAR response period is one figure; the re-acceptance banner links only to routes that exist.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-x3-guard.ts
 * Red at base:  W159X3_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-x3-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159X3_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 70)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
/** Comment- and string-blanked source (CLAUDE.md §2 — a tombstone or a specimen is not a call site). */
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }
const quiet = async <T,>(f: () => Promise<T>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__X3 = {
  db: null as any, user: null as Row | null, ctx: null as Row | null, creds: null as Row | null,
  graph: [] as Array<Record<string, unknown>>, batchdata: 0, carrier: 0, model: 0, redispatch: 0, inviteMember: 0, fetches: [] as string[],
  modelText: "{}",
}
const S = "globalThis.__X3"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.db }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.db; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/identity/get-agent-context.ts": `export async function getAgentContext(){ return ${S}.ctx ?? { isAuthenticated: false, userId: null, agentId: null, brokerageId: null } }`,
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(_c, run){ return run() }; export async function withActionLedger(_c, run){ return run() }`,
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){}",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; return { text: ${S}.modelText } }; export async function generateObjectRouted(){ ${S}.model++; return { object: {} } }; export function selectModelForTask(){ return { model: 'fixture' } }`,
  "lib/providers/meta/client.ts": `export async function graphPost(token, path, body){ ${S}.graph.push({ path, body }); const n = body?.payload?.data?.length ?? 0; return { ok: true, status: 200, data: { num_received: n, num_invalid_entries: 0 } } }`,
  "lib/kernel/cron-logging.ts": "export async function decideCronRun(){ return { held: false, decision: 'run' } }",
  "lib/external/batchdata-client.ts": `export class BatchDataClient { async getMotivatedSellerData(){ ${S}.batchdata++; return [] } }`,
  "lib/voice/twilio-tenancy.ts": `export async function resolveTenantTwilioCreds(){ return ${S}.creds }; export async function ensureTenantSubaccount(){ return null }`,
  "lib/providers/twilio/client.ts": `export async function findIncomingPhoneNumber(){ ${S}.carrier++; return { ok: true, data: { sid: 'PN' + '0'.repeat(32) } } }; export async function searchAvailableLocalNumbers(){ ${S}.carrier++; return { ok: false } }; export async function purchaseIncomingPhoneNumber(){ ${S}.carrier++; return { ok: false } }; export async function releaseIncomingPhoneNumber(){ ${S}.carrier++; return { ok: false } }`,
  "lib/auth/agent-work-oversight.ts": `export async function resolveAgentWorkListScope(_s, c){ return { ok: true, scope: { kind: c.userType === 'broker_owner' ? 'tenant' : 'team', canWrite: c.userType !== 'compliance_officer', brokerageId: c.brokerageId } } }; export function agentWorkInListScope(scope, row){ return scope.kind === 'tenant' && (!row.brokerageId || row.brokerageId === scope.brokerageId) }`,
  "lib/kernel/users.ts": `export async function redispatchInvitation(){ ${S}.redispatch++; return { ok: true, dispatched: true } }; export async function inviteTenantMember(){ ${S}.inviteMember++; return { success: true, userId: 'u-new', agentId: null } }; export async function seatSubjectForEmail(){ return null }; export async function emitUserProvisionedEvent(){}; export async function provisionTenantOwner(){ throw new Error('provisionTenantOwner is passed as a dep in the 159X3 guard') }; export async function createOrRepairUserDomainRecords(){ return { success: true, agentId: null } }`,
  "lib/kernel/seat-usage.ts": "export async function seatGate(){ return { allowed: true } }; export async function setLicensedProducerExemption(){ return { ok: true } }",
  "lib/onboarding/state-machine.ts": "export async function advanceBrokerageOnboarding(){ return { ok: true } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    return r
  },
})
// fetch: counted and answered from a tiny route table; anything unlisted throws (no network).
const FEED_XML = `<?xml version="1.0"?><rss><channel><item><title>Rates ease</title><link>https://news.example.test/a</link></item></channel></rss>`
G.fetch = async (url: string) => {
  const u = String(url)
  G.__X3.fetches.push(u)
  if (u.startsWith("http://93.184.216.34/feed")) return new Response(FEED_XML, { status: 200, headers: { "content-type": "application/rss+xml" } })
  if (u.startsWith("http://93.184.216.34/moved")) return new Response("", { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } })
  if (u.startsWith("http://169.254.169.254/") || u.startsWith("http://127.0.0.1")) return new Response("SECRET-METADATA", { status: 200 })
  throw new Error(`SIMULATED: no network in the 159X3 guard (${u})`)
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "BATCHDATA_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors */ })
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String(e) } } }

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const U_OWNA = id("a", 1), U_LEADA = id("a", 2), U_COA = id("a", 3), U_AGA = id("a", 4), U_FREE = id("a", 9)
const AG_A = id("c", 1)
/** Wraps a fake client so every builder in a chain (from → select → eq → …) passes through `hook(name, builder)`; a hook that
 *  returns undefined leaves the call as it is. Used to answer the two shapes the fake does not speak. */
function hookChain(client: any, hook: (name: string, b: any, table: string) => ((...a: any[]) => any) | undefined): any {
  const wrap = (b: any, table: string): any => new Proxy(b, { get: (t, k) => {
    const h = typeof k === "string" ? hook(k, t, table) : undefined
    if (h) return h
    const v = t[k]
    if (typeof v !== "function" || k === "then") return typeof v === "function" ? v.bind(t) : v
    return (...a: any[]) => { const r = v.apply(t, a); return r && typeof r === "object" && typeof r.eq === "function" ? wrap(r, table) : r }
  } })
  return new Proxy(client, { get: (t, k) => k === "from" ? (tb: string) => wrap(t.from(tb), tb) : t[k] })
}
const minted = (m: MemClient): number => m.writes.filter((w) => w.table === "brokerages" && w.op === "insert").length
const user = (uid: string, b: string | null, t: string, email: string): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, email, team_id: null, deleted_at: null })

async function main() {
  // ════ X3-01 R2C-11 ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-01 (R2C-11) createTenantCore — an existing sign-in with no tenant is not re-pinned by whoever types its e-mail")
  const tc = await load("lib/kernel/tenant-creation.ts")
  if (typeof tc.createTenantCore !== "function") check("tenant-creation loads", false, tc.__err)
  else {
    const tcWorld = (authUser: boolean | "down"): MemClient => {
      const m = memSupabase({ subscription_tiers: [{ id: "tier-solo", tier_name: "solo_agent", is_active: true }], brokerages: [], users: [user(U_FREE, null, "agent", "dana@solo.test")] }, { uuidIds: true })
      ;(m as any).auth = { admin: { getUserById: async (uid: string) => authUser === "down" ? (() => { throw new Error("identity backend down") })() : authUser && uid === U_FREE ? { data: { user: { id: uid } }, error: null } : { data: { user: null }, error: { status: 404, message: "User not found" } } } }
      return m
    }
    let owners = 0
    const deps = { provisionOwner: async () => { owners++; return { success: false, userId: null, agentId: null, teamId: null, inviteSent: false, error: "stop here (fixture)" } }, domainRecords: async () => ({ success: false, agentId: null, error: "stop here (fixture)" }) }
    const input = (over: Row = {}) => ({ brokerageName: "Dana Realty", adminEmail: "dana@solo.test", adminFirstName: "Dana", adminLastName: "Lee", tier: "solo_agent", tierId: "tier-solo", brokerageOnPlatform: false, teamOnPlatform: false, signupSource: "self_serve", billing: { mode: "trial", trialDays: 14 }, callerUserId: null, ...over })
    const w1 = tcWorld(true); G.__X3.db = w1
    const r1 = await quiet(() => tc.createTenantCore(w1, input(), deps))
    check("A1 NEGATIVE a self-serve signer typing an existing sign-in's e-mail is told to sign in — no brokerage minted, no owner provisioned",
      r1?.ok === false && /sign in/i.test(String(r1?.error ?? "")) && minted(w1) === 0 && owners === 0, { r1, minted: minted(w1), owners })
    const w2 = tcWorld(true); G.__X3.db = w2; owners = 0
    const r2 = await quiet(() => tc.createTenantCore(w2, input({ callerUserId: id("f", 1) }), deps))
    check("A2 NEGATIVE platform staff creating a tenant for that e-mail does not re-pin the existing sign-in either", r2?.ok === false && minted(w2) === 0 && owners === 0, r2)
    const w3 = tcWorld("down"); G.__X3.db = w3; owners = 0
    const r3 = await quiet(() => tc.createTenantCore(w3, input(), deps))
    check("A3 NEGATIVE an identity check that cannot run refuses (fail closed)", r3?.ok === false && minted(w3) === 0, r3)
    const w4 = tcWorld(true); G.__X3.db = w4
    await quiet(() => tc.createTenantCore(w4, input({ callerUserId: U_FREE, adoptExistingOwner: { userId: U_FREE, userType: "agent" } }), deps))
    check("A4 POSITIVE the user's OWN session (adoptExistingOwner, the signed-in tenant-less agent) gets past the guard — the brokerage insert runs (the fixture then stops the owner step)", minted(w4) === 1, { minted: minted(w4) })
    const w5 = tcWorld(false); G.__X3.db = w5; owners = 0
    await quiet(() => tc.createTenantCore(w5, input(), deps))
    check("A5 POSITIVE a users row with no sign-in behind it (a stale orphan) keeps its existing path to the owner provisioning", minted(w5) === 1 && owners === 1, { owners, minted: minted(w5) })
  }

  // ════ X3-02 R2C-12 ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-02 (R2C-12 rest) one stored spelling of a phone number, on write and on lookup")
  const isa = await load("app/actions/isa-phone-numbers.ts")
  const smsIn = await load("lib/voice/sms-inbound.ts")
  const np = await load("lib/voice/number-provisioning.ts")
  if (typeof isa.createIsaPhoneNumber !== "function" || typeof smsIn.resolveTenantByOwnNumber !== "function" || typeof np.attachOwnedNumber !== "function") check("phone modules load", false, isa.__err ?? smsIn.__err ?? np.__err)
  else {
    const phoneWorld = (rows: Row[] = []) => memSupabase({ users: [user(U_OWNA, BA, "broker_owner", "owner@a.test")], tenant_phone_numbers: rows }, { uuidIds: true })
    const pw = phoneWorld(); G.__X3.db = pw; G.__X3.user = { id: U_OWNA }; G.__X3.creds = { authToken: "SIMULATED" }
    const reg = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "(512) 555-0199", numberSource: "byoc_twilio" }))
    const stored = (pw.tables.tenant_phone_numbers ?? [])[0]?.phone_digits
    check("B1 the 10-digit form typed at the ISA door is stored in the one spelling (country code + number)", reg?.success === true && stored === "15125550199", { reg, stored })
    const routed = await quiet(() => smsIn.resolveTenantByOwnNumber(pw, "+15125550199"))
    check("B2 POSITIVE a text to that number (Twilio sends +1…) routes to its workspace", routed?.brokerageId === BA, routed)
    const unknown = await quiet(() => smsIn.resolveTenantByOwnNumber(pw, "+15125550100"))
    check("B3 NEGATIVE a number nobody registered routes nowhere", unknown === null, unknown)
    const taken = phoneWorld([{ id: "tpn-b", brokerage_id: BB, phone_number: "+15125550123", phone_digits: "15125550123", is_active: true, scope_type: "brokerage" }])
    G.__X3.db = taken; G.__X3.carrier = 0
    const att = await quiet(() => np.attachOwnedNumber(taken, { brokerageId: BA, phoneNumber: "512-555-0123", scopeType: "brokerage", source: "manually_added", eventSource: "x3" }))
    check("B4 NEGATIVE another workspace's number typed WITHOUT its country code is refused at the attach door before any carrier call",
      att?.ok === false && /already in use/i.test(String(att?.error ?? "")) && G.__X3.carrier === 0 && (taken.tables.tenant_phone_numbers ?? []).length === 1, { att, carrier: G.__X3.carrier })
    G.__X3.user = null
  }

  // ════ X3-03 R2C-13 ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-03 (R2C-13) completeAISessionStep — a quiz step completes only on the server's stored, graded attempt")
  const onb = await load("lib/kernel/agent-onboarding.ts")
  if (typeof onb.completeAISessionStep !== "function") check("agent-onboarding loads", false, onb.__err)
  else {
    const QZ = "quiz-1", STEP = "step-quiz"
    const onbWorld = (attempts: Row[]) => memSupabase({
      users: [user(U_AGA, BA, "agent", "agent@a.test")],
      agents: [{ id: AG_A, user_id: U_AGA, brokerage_id: BA }],
      agent_onboarding: [{ id: "onb-1", brokerage_id: BA, agent_id: AG_A, user_id: U_AGA, status: "in_progress", completion_percentage: 0, current_day: 1, certification_achieved: false, certified_at: null }],
      onboarding_steps: [{ id: STEP, brokerage_id: null, day_number: 1, step_order: 1, step_key: "fair_housing_quiz", step_name: "Fair housing", required: true }],
      agent_step_completions: [],
      onboarding_quizzes: [{ id: QZ, step_id: STEP, quiz_name: "Fair housing", passing_score: 80, questions: [{ id: "q1", question: "?", correctAnswer: "b" }] }],
      agent_quiz_attempts: attempts,
    }, { uuidIds: true })
    const w = onbWorld([]); G.__X3.db = w
    const neg = await quiet(() => onb.completeAISessionStep({ userId: U_AGA, agentId: AG_A, stepId: STEP, data: { quizScore: 100 } }))
    const negRows = (w.tables.agent_step_completions ?? []).filter((r: Row) => r.step_id === STEP)
    check("C1 NEGATIVE a self-reported quizScore of 100 with no stored attempt completes nothing and certifies nothing",
      !!neg?.__threw && negRows.length === 0 && w.tables.agent_onboarding[0].certification_achieved === false, { neg, negRows, onb: w.tables.agent_onboarding[0] })
    const w2 = onbWorld([{ id: "att-1", brokerage_id: BA, agent_id: AG_A, quiz_id: QZ, score: 50, passed: false, attempt_number: 1 }]); G.__X3.db = w2
    const neg2 = await quiet(() => onb.completeAISessionStep({ userId: U_AGA, agentId: AG_A, stepId: STEP, data: { quizScore: 100 } }))
    check("C2 NEGATIVE a stored FAILING attempt (50 < 80) does not complete the step, whatever the browser claims", !!neg2?.__threw && (w2.tables.agent_step_completions ?? []).length === 0, neg2)
    const w3 = onbWorld([{ id: "att-2", brokerage_id: BA, agent_id: AG_A, quiz_id: QZ, score: 90, passed: true, attempt_number: 1 }]); G.__X3.db = w3
    const pos = await quiet(() => onb.completeAISessionStep({ userId: U_AGA, agentId: AG_A, stepId: STEP, data: { quizScore: 7 } }))
    const row = (w3.tables.agent_step_completions ?? [])[0]
    check("C3 POSITIVE a stored passing attempt completes the step and certifies — and the browser's quizScore (7) is not written",
      !pos?.__threw && row?.completed === true && row?.quiz_score === undefined && w3.tables.agent_onboarding[0].certification_achieved === true, { pos, row })
  }

  // ════ X3-04 R2C-14 ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-04 (R2C-14 rest) the platform secret is compared in constant time; the scrape-test spend door has the spend gate")
  const SECRET_DOORS = ["app/actions/lead-intelligence.ts", "app/actions/buyer-offer/submit-to-compliance.ts", "app/actions/ai-isa/accept-handoff.ts", "app/actions/ai-isa/initiate-engagement.ts", "app/actions/ai-isa/handle-inbound-email.ts", "app/actions/ai-isa/initiate-contact-engagement.ts", "app/api/admin/health-status/route.ts"]
  const plainCompare = (src: string) => /\b\w*[sS]ecret\w*\s*(?:===|!==)\s*\w*[sS]ecret\b/.test(src)
  for (const f of SECRET_DOORS) {
    const src = code(f)
    check(`D1 ${f}: the secret is compared through secretsEqual, never === / !== (stripped source)`, src.length > 0 && /secretsEqual\(/.test(src) && !plainCompare(src))
  }
  check("D1 [control] the plain-compare finder recognises the old shape (this check can fail)", plainCompare("opts.internalSecret === cronSecret") && !plainCompare("secretsEqual(opts.internalSecret, cronSecret)"))
  const ct = await load("lib/security/constant-time.ts")
  check("D2 the one comparer answers right and wrong and refuses an empty expected secret", ct.secretsEqual?.("s3cret", "s3cret") === true && ct.secretsEqual?.("s3creX", "s3cret") === false && ct.secretsEqual?.("", "") === false)
  const st = await load("app/api/admin/scrape-test/route.ts")
  if (typeof st.GET !== "function") check("scrape-test route loads", false, st.__err)
  else {
    process.env.CRON_SECRET = "SIMULATED-cron-secret"
    const mkt = (spent: number) => memSupabase({ lead_scraping_markets: [{ id: "mkt-1", brokerage_id: BA, name: "Austin", city: "Austin", state: "TX", zip_codes: [], counties: [], enabled_sources: ["batchdata_motivated"], monthly_budget_usd: 50, spend_this_month: spent, is_active: true }] })
    const call = () => st.GET(new Request("https://app.example.test/api/admin/scrape-test?marketId=mkt-1&source=batchdata_motivated", { headers: { authorization: "Bearer SIMULATED-cron-secret" } }) as any)
    G.__X3.db = mkt(50); G.__X3.batchdata = 0
    const over = await quiet(call)
    check("D3 NEGATIVE a territory that has used its month's budget gets no paid BatchData pull (refused before the provider)", over?.status === 402 && G.__X3.batchdata === 0, { status: over?.status, batchdata: G.__X3.batchdata })
    G.__X3.db = mkt(10); G.__X3.batchdata = 0
    const under = await quiet(call)
    check("D4 POSITIVE a territory with budget left still previews (one simulated pull)", under?.status === 200 && G.__X3.batchdata === 1, { status: under?.status, batchdata: G.__X3.batchdata })
    delete process.env.CRON_SECRET
  }

  // ════ X3-05 R2D-P2e ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-05 (R2D-P2e) the feed FETCH re-applies the host rule — address, resolved name and every redirect hop")
  const gw = await load("lib/agentic-os/connector-gateway.ts")
  G.__X3.db = memSupabase({ api_response_logs: [] })
  if (typeof gw.callConnector !== "function") check("connector gateway loads", false, gw.__err)
  else {
    const rss = (url: string) => gw.callConnector({ connector: "rss", url, method: "GET", auth: { style: "none" }, responseType: "text", retry: false })
    G.__X3.fetches = []
    const meta = await quiet(() => rss("http://169.254.169.254/latest/meta-data/"))
    check("E1 NEGATIVE a feed URL naming the cloud-metadata address is never requested", meta?.ok === false && G.__X3.fetches.length === 0, { meta, fetches: G.__X3.fetches })
    G.__X3.fetches = []
    const hop = await quiet(() => rss("http://93.184.216.34/moved"))
    check("E2 NEGATIVE a public feed that REDIRECTS to a private address is refused at the hop — the private address is never requested",
      hop?.ok === false && !G.__X3.fetches.some((u: string) => u.startsWith("http://169.254.")) && !String(hop?.data ?? "").includes("SECRET"), { hop, fetches: G.__X3.fetches })
    G.__X3.fetches = []
    const ok = await quiet(() => rss("http://93.184.216.34/feed"))
    check("E3 POSITIVE a public feed is fetched (one simulated request)", ok?.ok === true && String(ok?.data ?? "").includes("Rates ease") && G.__X3.fetches.length === 1, { ok: ok?.ok, fetches: G.__X3.fetches })
    check("E4 the save door and the fetch apply ONE rule — sources.ts calls the gateway's publicFetchUrlRefusal (stripped source)",
      typeof gw.publicFetchUrlRefusal === "function" && /publicFetchUrlRefusal\(/.test(code("app/actions/content-intel/sources.ts")) && gw.publicFetchUrlRefusal("http://10.0.0.5/feed") !== null && gw.publicFetchUrlRefusal("https://www.housingwire.com/feed") === null)
  }

  // ════ X3-06 R2D-P2j ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-06 (R2D-P2j) audience-sync-runner — a recorded basis or no upload; never another tenant's member")
  const runner = await load("app/api/cron/audience-sync-runner/route.ts")
  if (typeof runner.GET !== "function") check("audience runner loads", false, runner.__err)
  else {
    process.env.CRON_SECRET = "SIMULATED-cron-secret"; process.env.META_APP_ID = "app"; process.env.META_APP_SECRET = "SIMULATED"
    const C_FLAG = id("e", 1), C_REC = id("e", 2), C_REP = id("e", 3), C_B = id("e", 4)
    const contact = (cid: string, b: string, email: string): Row => ({ id: cid, brokerage_id: b, email, phone: null, first_name: "Pat", last_name: "Doe", nurture_status: "active", tcpa_consent: true, dnc_status: false, email_opt_out: false, email_unsubscribed: false, sms_opt_out: false, sms_unsubscribed: false, phone_opt_out: false, call_stop_flag: false, direct_mail_opt_out: false, opt_out_channels: [] })
    const member = (mid: string, b: string, cid: string): Row => ({ id: mid, brokerage_id: b, audience_id: "aud-a", contact_id: cid, lead_id: null, consent_snapshot: { tcpa_consent: true }, sync_status: "pending", synced_at: null, added_at: "2026-12-01T00:00:00Z" })
    const m = memSupabase({
      audience_members: [member("m-flag", BA, C_FLAG), member("m-rec", BA, C_REC), member("m-rep", BA, C_REP), member("m-b", BB, C_B)],
      facebook_custom_audiences: [{ id: "aud-a", brokerage_id: BA, external_audience_id: "fb-aud-1" }],
      contacts: [contact(C_FLAG, BA, "flag@x.test"), contact(C_REC, BA, "record@x.test"), contact(C_REP, BA, "client@x.test"), contact(C_B, BB, "other@x.test")],
      contact_consent_events: [
        { id: "ce-1", brokerage_id: BA, contact_id: C_REC, consent_type: "email", consented: true, channels: ["email"], purposes: ["real_estate_services"], created_at: "2026-11-01T00:00:00Z", evidence: {} },
        { id: "ce-2", brokerage_id: BB, contact_id: C_B, consent_type: "email", consented: true, channels: ["email"], purposes: ["real_estate_services"], created_at: "2026-11-01T00:00:00Z", evidence: {} },
      ],
      privacy_acceptances: [],
      transactions: [{ id: "tx-1", brokerage_id: BA, status: "active", contact_id: C_REP, buyer_contact_id: null, seller_contact_id: null }],
      buyer_broker_agreements: [], listing_agreements: [], audience_sync_runs: [],
    })
    // The aged re-sync read uses `.lt` inside `.or`, which the fake does not speak: answered as "nothing aged" (the pending half is driven).
    G.__X3.db = hookChain(m, (name, b) => name === "or" ? (expr: string) => (String(expr).includes(".lt.") ? b.eq("id", "__none__") : b.or(expr)) : undefined)
    G.__X3.graph = []
    const res = await quiet(() => runner.GET(new Request("https://app.example.test/api/cron/audience-sync-runner", { headers: { authorization: "Bearer SIMULATED-cron-secret" } }) as any))
    const body = res && typeof res.json === "function" ? await res.json() : res
    const uploadedRows = G.__X3.graph.reduce((n: number, g: any) => n + (g.body?.payload?.data?.length ?? 0), 0)
    const status = (mid: string) => (m.tables.audience_members.find((r: Row) => r.id === mid) ?? {}).sync_status
    check("F1 NEGATIVE a member admitted on the tcpa_consent tick box alone (no consent record, no representation) is NOT uploaded — left out, counted, removed",
      status("m-flag") === "removed" && body?.left_out?.no_recorded_basis === 1, { status: status("m-flag"), left_out: body?.left_out })
    check("F2 NEGATIVE another workspace's member is never uploaded to this workspace's audience (tenant compared, counted)", status("m-b") === "removed" && body?.left_out?.tenant_mismatch === 1, { status: status("m-b"), left_out: body?.left_out })
    check("F3 POSITIVE members with a recorded basis — their own e-mail marketing consent record, and an active representation — are uploaded (2 rows to the simulated Meta call)",
      uploadedRows === 2 && status("m-rec") === "synced" && status("m-rep") === "synced", { uploadedRows, rec: status("m-rec"), rep: status("m-rep"), body })
    check("F4 the run's answer says WHY members were left out (plain words, beside the counts)", typeof body?.left_out?.why === "string" && /tick box/.test(body.left_out.why))
    delete process.env.CRON_SECRET; delete process.env.META_APP_ID; delete process.env.META_APP_SECRET
  }

  // ════ X3-07 159B ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-07 (159B) the invitation RESEND door asks the create door's role rule (one function, two callers)")
  const inv = await load("app/actions/admin/invitations.ts")
  const iu = await load("app/actions/admin/invite-user.ts")
  if (typeof inv.resendInvitationAction !== "function" || typeof iu.inviteUser !== "function") check("invitation doors load", false, inv.__err ?? iu.__err)
  else {
    const invWorld = () => memSupabase({
      users: [user(U_OWNA, BA, "broker_owner", "owner@a.test"), user(U_LEADA, BA, "team_lead", "lead@a.test"), user(U_COA, BA, "compliance_officer", "co@a.test")],
      teams: [], brokerages: [{ id: BA, plan_tier: "brokerage", billing_metadata: {} }],
      user_invitations: [
        { id: "inv-broker", brokerage_id: BA, email: "b@x.test", user_type: "broker", status: "expired", invited_by: U_LEADA, team_id: null },
        { id: "inv-agent", brokerage_id: BA, email: "a@x.test", user_type: "agent", status: "expired", invited_by: U_LEADA, team_id: null },
      ],
      activities: [],
    })
    G.__X3.db = invWorld(); G.__X3.redispatch = 0; G.__X3.user = { id: U_LEADA }
    const r1 = await quiet(() => inv.resendInvitationAction("inv-broker"))
    check("G1 NEGATIVE a team lead re-sending a BROKER's invitation (one they had sent) is refused with the create door's own words — nothing dispatched",
      r1?.ok === false && /team leads cannot assign role 'broker'/.test(String(r1?.error ?? "")) && G.__X3.redispatch === 0, { r1, redispatch: G.__X3.redispatch })
    G.__X3.inviteMember = 0
    const c1 = await quiet(() => iu.inviteUser({ email: "b2@x.test", firstName: "B", lastName: "Two", userType: "broker" }))
    check("G2 the CREATE door refuses the same seat with the same sentence (one rule)", c1?.success === false && /team leads cannot assign role 'broker'/.test(String(c1?.error ?? "")) && G.__X3.inviteMember === 0, c1)
    G.__X3.db = invWorld(); G.__X3.redispatch = 0
    const r2 = await quiet(() => inv.resendInvitationAction("inv-agent"))
    check("G3 POSITIVE the same team lead re-sends an AGENT's invitation (one simulated dispatch)", r2?.ok === true && G.__X3.redispatch === 1, { r2, redispatch: G.__X3.redispatch })
    G.__X3.db = invWorld(); G.__X3.redispatch = 0; G.__X3.user = { id: U_OWNA }
    const r3 = await quiet(() => inv.resendInvitationAction("inv-broker"))
    check("G4 POSITIVE the tenant owner re-sends the broker's invitation", r3?.ok === true && G.__X3.redispatch === 1, r3)
    G.__X3.user = null
  }

  // ════ X3-08 159B ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-08 (159B) aiAnalyzeShowingFeedback reads the adjust_lead_score refusal and reports it by value")
  const sm = await load("app/actions/ai-showing-management.ts")
  if (typeof sm.aiAnalyzeShowingFeedback !== "function") check("ai-showing-management loads", false, sm.__err)
  else {
    const FB = id("9", 1)
    const showingWorld = (rpcError: string | null) => {
      const m = memSupabase({ showing_feedback_requests: [{ id: FB, brokerage_id: BA }] })
      const rpcs: Row[] = []
      const fixed = { id: FB, brokerage_id: BA, showings: { contact_id: id("e", 9), listings: { address: "1 Elm St", list_price: 500000 }, contacts: { id: id("e", 9) }, showing_feedback: [{ rating: 5, comments: "Loved it" }] } }
      // The nested embed (showings → listings / contacts / showing_feedback) is answered whole; the fake does not join.
      const chained = hookChain(m, (name, _b, table) => table === "showing_feedback_requests" && (name === "single" || name === "maybeSingle") ? async () => ({ data: fixed, error: null }) : undefined)
      const client = new Proxy(chained, { get: (t, k) => k === "rpc" ? async (fn: string, args: Row) => { rpcs.push({ fn, args }); return rpcError ? { data: null, error: { message: rpcError, code: "42501" } } : { data: null, error: null } } : t[k] })
      return { client, rpcs }
    }
    G.__X3.ctx = { isAuthenticated: true, userId: U_AGA, agentId: AG_A, brokerageId: BA }
    G.__X3.modelText = JSON.stringify({ interestLevel: "high", interestScore: 80 })
    const refused = showingWorld("permission denied for function adjust_lead_score"); G.__X3.db = refused.client
    const a1 = await quiet(() => sm.aiAnalyzeShowingFeedback(FB))
    check("H1 NEGATIVE a refused score write is REPORTED (leadScore.adjusted false, the refusal named) — not swallowed as success",
      refused.rpcs.length === 1 && a1?.leadScore?.adjusted === false && /not updated/.test(String(a1?.leadScore?.error ?? "")), { a1, rpcs: refused.rpcs.length })
    const okw = showingWorld(null); G.__X3.db = okw.client
    const a2 = await quiet(() => sm.aiAnalyzeShowingFeedback(FB))
    check("H2 POSITIVE an accepted score write is reported as adjusted", okw.rpcs.length === 1 && a2?.success === true && a2?.leadScore?.adjusted === true, a2)
    G.__X3.ctx = null
  }

  // ════ X3-09 / X3-10 ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("X3-09 / X3-10 one DSAR response period; the re-acceptance banner links only to routes that exist")
  {
    const form = readFileSync(join(ROOT, "app/privacy/request/dsar-form.tsx"), "utf8")
    const formDays = Number((stripComments(form).match(/const RESPONSE_DAYS = (\d+)/) ?? [])[1])
    const trig = existsSync(join(ROOT, "supabase/migrations/m582-the-dsar-45-day-clock-lives-in-a-trigger-the-repo-never-recorded.sql")) ? readFileSync(join(ROOT, "supabase/migrations/m582-the-dsar-45-day-clock-lives-in-a-trigger-the-repo-never-recorded.sql"), "utf8") : ""
    const trigDays = Number((trig.match(/received_at \+ interval '(\d+) days'/) ?? [])[1])
    check("I1 the form's response period equals the due-date trigger's (derived from both, not pinned)", Number.isFinite(formDays) && formDays > 0 && formDays === trigDays, { formDays, trigDays })
    const routeExists = (href: string): boolean => {
      const path = href.split(/[?#]/)[0]
      if (path === "" ) return true
      const dir = join(ROOT, "app", path)
      return existsSync(join(dir, "page.tsx")) || existsSync(join(dir, "page.ts"))
    }
    const hrefsIn = (f: string): string[] => [...readFileSync(join(ROOT, f), "utf8").matchAll(/(?:href=|_HREF\s*=\s*)["'](\/[^"']*|#[^"']*)["']/g)].map((x) => x[1])
    const banner = ["app/components/layout/tos-reacceptance-banner.tsx", "app/components/forms/ConsentBoxes.tsx"].flatMap(hrefsIn)
    const legal = await load("lib/legal/subscription-agreement.ts")
    const docHref = typeof legal.legalDocumentHref === "function" ? legal.legalDocumentHref({ key: "terms_of_service", versionLabel: "v1" }) : "/missing"
    const all = [...banner, docHref]
    check("J1 every legal link the banner and the sign-up boxes render resolves to a route that exists (/legal by exact version)", all.length > 0 && all.every(routeExists), all.filter((h) => !routeExists(h)))
    check("J1 [control] the route finder recognises a route that does not exist (/terms, /cookies, /accessibility)", !routeExists("/terms") && !routeExists("/cookies") && !routeExists("/accessibility") && routeExists("/legal"))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: the DNS-rebinding leg is judged on resolved addresses before the request; a resolver answer that changes between the check and the connect is not modelled. The audience runner's aged re-sync read is answered as empty (the fake does not speak .lt inside .or). Carrier proof that a workspace owns a number is a provider call and is not driven. The scrape-test route is driven; the session twin's gate is the same function.")
  console.log(failed === 0 ? "WAVE159_X3_PASS" : "WAVE159_X3_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.log(`guard crashed: ${(e as Error)?.stack ?? e}`); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_X3_FAIL"); process.exit(1) })
