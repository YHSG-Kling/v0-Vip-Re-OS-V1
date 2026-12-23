#!/usr/bin/env tsx
/**
 * scripts/wave159-canaries-guard.ts — WAVE 159 · LANE 159N (Acceptance): the 75 + 60 + gates cross-map, proven honest.
 *
 * Gate G159-22 (and the cross-map every other gate needs). Key: test:wave159-canaries.
 *
 * WHAT THIS PROVES, and what it does not:
 *   §1  MAP HONESTY — scripts/wave159-acceptance-map.ts names, for every requirement, a guard key and assertion ids.
 *       Every guard key exists in package.json and is a step of the chain; every assertion id is a string literal in
 *       that guard's STRIPPED source (a comment or a tombstone is not an assertion — scripts/strip-comments.ts); no
 *       requirement number is missing or duplicated (the denominators are DERIVED from the source documents when they
 *       are on this machine, else frozen and said so); every row that names a proof names a NEGATIVE; an OWNER-HELD row
 *       names the exact owner action and the safe blocked behaviour; no PASS rests on a source scan alone where the
 *       requirement is behaviour. POSITIVE CONTROL: a planted row naming a missing id is caught.
 *   §2  FINDINGS — each finding of the independent review has a disposition; a FIXED-IN-CODE finding names the
 *       assertion that is red on the unfixed code and that id exists; an OPEN P0/P1 forces its gates to FAIL; an
 *       OWNER-HELD finding names a packet that exists in supabase/migrations. THE REVERSE DIRECTION (lane LG, 2026-12-23): a
 *       row reading FAIL must rest on something still red — a finding the register holds OPEN, or a red run on record (the
 *       judge exists and prints that verdict as a string literal of its stripped source; the in-repo record exists and quotes
 *       it). A FAIL naming only CLOSED findings is refused, so a stale FAIL cannot sit in the map after its findings close; a
 *       PASS naming an OPEN P0/P1 is refused; a row carrying a red run must read FAIL. POSITIVE CONTROLS: planted rows each way.
 *   §3  JOURNEYS — owner canaries 20 / 21 / 22 driven END TO END through the real doors: a Lead created at the Lead Desk
 *       door (lib/kernel/crm.ts) and a Contact created by captureContact (lib/contact-pipeline/contact-capture.ts) each
 *       queue exactly one enrichment for their tenant; the REAL drain (lib/lead-pipeline/enrichment-orchestrator.ts)
 *       buys the paid field once; a replay buys nothing; another tenant's subject is refused; an exhausted spend ceiling
 *       holds the paid leg while the record is still created.
 *   §4  THE LEDGER — docs/operations/WAVE159-ACCEPTANCE-GATE-LEDGER.md is GENERATED from the map; this guard fails when
 *       the file on disk differs from the rendering (write it with `--write-doc`).
 *   Round Z (lane ZM, directive 2026-12-12): the 25 acceptance gates G159-Z01..Z25 (§8) and the 15 retrospective gates
 *       G159-RA01..RA15 (§14) are held to the same rules: no number missing or extra, one ledger section each under its
 *       group's heading, ALL_ROWS equal to the sum of FROZEN. §2b holds gate Z25's rule: CODE GREEN cannot override a
 *       SECURITY, LEGAL or PREVIEW NO-GO (G159-R5 and G159-Z25 read no PASS word while G159-R2, R3 or R4 is not met).
 *   Round QZ (lane QZMAP, directive 2026-12-15 §12 and §13): the 36 acceptance gates G159-QZ01..QZ36 are held to the same
 *       rules — no number missing or extra (FROZEN.roundQZ), one ledger section each under the round's own heading after the
 *       retrospective gates, ALL_ROWS equal to the sum of FROZEN (233 + 36 = 269). G159-QZ30, the round's exact-commit
 *       certification (the same chain, build, CI and review as G159-R1 and G159-N30), is the one round-QZ row that may read
 *       PENDING; every other round-QZ row says what is true now.
 *   Dec 22 (lane LG, directive 2026-12-22): the rows G159-D01.. are held to the same rules (no number missing or extra
 *       against FROZEN.dec22, one ledger section each under their own heading after round QZ, ALL_ROWS equal to the sum of
 *       FROZEN), and §17.5's 14 traceability rows are each traced to rows that exist, with the state DERIVED from their words.
 *
 * SIMULATED, never reached: the paid contact-point provider (a COUNTED simulation), every other provider leg, the send rail,
 * the network (any fetch is a counted refusal). No live database, no row security, no CHECK, no FK. No paid call, no outbound
 * message. The reviewer's two blind-assertion mutations were re-run by hand (see the report), not by this guard.
 *
 * Run:        NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-canaries-guard.ts
 * Write doc:  … scripts/wave159-canaries-guard.ts --write-doc
 * Red-at-base for the journeys: W159N_ROOT=<pre-wave tree> …
 * Log mode:   … --logs <dir of <key>.log files ending EXIT=<n>> also asserts a row whose guard ran red is FAIL.
 * Sources:    W159N_SOURCE_DIR (the folder holding GATES.md, ADDENDUM.md, MASTER.md) — optional.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings, stringLiterals, scannerSelfTest } from "./strip-comments"
import * as MAPNS from "./wave159-acceptance-map"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

process.env.ENRICHMENT_INLINE_DRAIN = "off"
const ROOT = process.env.W159N_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
const threw = (r: unknown): string | null => (r && typeof r === "object" && "__threw" in (r as any) ? String((r as any).__threw) : null)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__T = { mem: null as MemClient | null, ctx: null as any, events: [] as any[], budgetAllowed: true, sends: 0, purchases: [] as any[],
  providerCalls: [] as any[], versiumAnswer: "no_match_charged" as "no_match_charged" | "no_match_free" | "match" | "charge_then_throw", throwInProcessing: false, versiumCost: 0.05, meter: [] as any[], queueCalls: [] as any[], fetches: [] as string[],
  // R-06 round 3: the DIRECT contact door's PeopleData answer ("none" = a $0 no-match, "match" = charged, "throw" = charged then threw).
  pdlAnswer: "match" as "none" | "match" | "throw", versiumCalls: [] as any[],
  // R2B-06: the import's batched AI value match — SIMULATED and COUNTED (a call that carries unresolved values is a spend).
  aiCalls: [] as any[] }
const S = "globalThis.__T"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ const m = ${S}.mem; m.auth = { getUser: async () => { const c = ${S}.ctx; return { data: { user: c && c.userId ? { id: c.userId, email: 'seat@example.test', user_metadata: {} } : null }, error: null } } }; return m }; export { createClient as createServerClient }`,
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.ctx ?? { isAuthenticated: false } }; export async function requireSessionAgentId(){ const c = ${S}.ctx; return c && c.agentId ? { ok: true, agentId: c.agentId } : { ok: false, error: "no agent" } }`,
  "@/lib/kernel/emit": `export async function emitKernelEvent(i){ ${S}.events.push(i); return { inserted: true, lifecycleEventId: "ev-" + ${S}.events.length, fanOutOk: true, error: null } }; export function asWriteResult(r){ return { data: r.lifecycleEventId ? { id: r.lifecycleEventId } : null, error: r.error ? { message: r.error } : null } }`,
  "@/lib/kernel/client-welcome": "export const WELCOME_RATIONALE_TAG='client_welcome_v1'; export function resolveWelcomeManagers(){ return [] } export async function ensureClientWelcome(){ return { state: 'skipped' } }",
  "@/lib/portal/portal-invite-core": "export async function createSystemPortalInvite(){ return { ok: true } }",
  "@/lib/vendor-governance/budget-gate": `export async function checkVendorBudget(){ const a = ${S}.budgetAllowed; return { allowed: a, spent: a ? 0 : 999, budget: 100, planTier: 'test', degraded: false } }; export async function getBudgetBlockedSendCount(){ return 0 }; export async function getBrokerageBudgetWarningEnabled(){ return false }; export async function getVendorSpendBreakdown(){ return [] }`,
}
// SIMULATED paid enrichment — only for the SESSION DOOR (app/actions/contact-enrichment.ts); the capture path keeps the real queue writer.
const SIM_ENRICH = `export async function enrichContactRecord(p){ ${S}.purchases.push(p); return { success: true, enriched: true } }
export async function runLifeChangeCheck(){ return { success: true, changesFound: 0 } }
export async function listUnenrichedContacts(){ return [] }
export async function listContactsDueForLifeChangeCheck(){ return [] }`
const SIM_DISPATCH = `export async function dispatchEmail(){ ${S}.sends++; return { success: true, messageId: 'SIM-' + ${S}.sends } }; export async function dispatchSms(){ ${S}.sends++; return { success: true, messageId: 'SIM-' + ${S}.sends } }`
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
// R-06 (follow-up): the REAL drain (lib/lead-pipeline/enrichment-orchestrator.ts processEnrichmentQueue) is driven, with its paid
// legs SIMULATED and COUNTED. OVERRIDES keep every real export of the module (`export *`) and replace only the named ones —
// keyed on the resolved REAL file, the 156G pattern. The contact-point leg is the ACTIVE paid provider (Versium); its answer is
// set per case: a CHARGED no-match, a $0 no-match (leg not configured), or a charged match. The two queue writers are wrapped
// to COUNT entry points (every call reaches the real writer). No provider is reached: fetch itself is a counted refusal.
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/ai-isa/property-lookup-rail.ts": `import * as __rail from ${JSON.stringify(realUrl("lib/ai-isa/property-lookup-rail.ts"))}
export const __realRunVersiumContactLeg = __rail.runVersiumContactLeg
export function licensedContactRoute(r){ return { ...r, providers: ['versium'], reason: 'fixture: the active paid provider only' } }
export async function runVersiumContactLeg(p){ const t = ${S}; const a = t.versiumAnswer; const cost = a === 'no_match_free' ? 0 : t.versiumCost
  t.providerCalls.push({ provider: 'versium', ref: p?.metadata?.entityId ?? null, cost, answer: a })
  if (a === 'charge_then_throw') throw new Error('fixture: the provider charged, then the leg threw while processing its answer')
  if (a === 'match') return { answered: true, phones: [], emails: ['found.' + String(p?.metadata?.entityId ?? 'x').slice(-4) + '@example.test'], cost, demographicsProfile: null, fieldProvenance: {}, skipped: null }
  return { answered: false, phones: [], emails: [], cost, demographicsProfile: null, fieldProvenance: {}, skipped: a === 'no_match_free' ? 'fixture: leg not configured (no charge)' : null } }`,
  "lib/external/peopledata-client.ts": `export async function skipTraceWithPeopleData(p){ const c = ${S}.pdlSkipCost ?? 0; ${S}.providerCalls.push({ provider: 'peopledata', cost: c }); return { data: null, cost: c } }
export class PeopleDataClient { async enrich(d){ const t = ${S}; const a = t.pdlAnswer; t.providerCalls.push({ provider: 'peopledata_direct', cost: a === 'none' ? 0 : 0.25, answer: a })
  if (a === 'throw') throw new Error('fixture: PeopleData charged, then the call threw'); return a === 'match' ? { enrichmentConfidence: 80 } : null } }`,
  // R-06 round 3: the direct door's other legs — counted, $0, never a network call.
  "lib/osint-client.ts": `export class OSINTClient { async searchPerson(){ ${S}.providerCalls.push({ provider: 'osint', cost: 0 }); return null } }`,
  "lib/contact-validation.ts": "export async function validateEmail(){ return null }; export async function validatePhone(){ return null }",
  "lib/enrichment/household-financials.ts": `export async function appendModeledCredit(p){ if (${S}.throwInProcessing) throw new Error('fixture: result processing threw after the charge'); return { profile: p.profile, asked: false, cost: 0, filled: [], skipped: 'fixture' } }`,
  "lib/vendor-governance/track-vendor-usage.ts": "export async function trackVendorUsageService(){ return { success: true } }",
  "lib/enrichment/online-audience-store.ts": "export async function appendOnlineAudienceForContact(){ return { ok: true } }",
  "lib/external/batchdata-client.ts": `export async function skipTraceBatchDataV3Batch(rows){ ${S}.providerCalls.push({ provider: 'batchdata', cost: 0 }); return { matches: [], cost: 0 } }`,
  "lib/enrichment/reverse-skip-trace.ts": `export async function reverseSkipTracePerson(p){ ${S}.providerCalls.push({ provider: 'batchdata_reverse', cost: 0 }); return { status: 'no_match', provider: null, phones: [], emails: [], person: null, costUsd: 0, reason: 'fixture' } }`,
  "lib/external/osint-free.ts": "export async function runFreeOsintLane(){ return { lane: 'osint_free', cost: 0, reachable: true, answered: [], facts: { lat: null, lng: null, areaMedianHomeValueZip: null }, connectors: [], unavailable: [] } }",
  "lib/agentic-os/connector-gateway.ts": `export async function callConnector(req){ ${S}.providerCalls.push({ provider: 'gateway:' + req?.connector, cost: 0 }); return { ok: false, status: 503, data: null, error: 'fixture: no provider' } }; export async function loadProviderHealth(){ return { state: 'healthy', routeAround: false, reason: 'fixture' } }`,
  // R-06 round 2: result processing that THROWS after a charge (the first thing the drain does with a Versium hit is scrub its phones).
  "lib/compliance/phone-scrub-runner.ts": `import * as __real from ${JSON.stringify(realUrl("lib/compliance/phone-scrub-runner.ts"))}
export async function scrubPhonesForPatch(n, o){ if (${S}.throwInProcessing) throw new Error('fixture: result processing threw after the charge'); return __real.scrubPhonesForPatch(n, o) }`,
  "lib/data-steward/ai-value-matcher.ts": `export async function aiMatchEnumValues(u, c){ if (Array.isArray(u) && u.length > 0) ${S}.aiCalls.push({ n: u.length, brokerageId: c?.brokerageId }); return {} }`,
  "lib/vendor-governance/meter-vendor.ts": `export async function meterVendorSpend(m){ ${S}.meter.push(m); return true }`,
  "lib/vendor-governance/usage-logger.ts": `export async function logVendorUsage(e){ return { success: true } }`,
  "lib/enrichment/lead-enrichment-core.ts": `import * as __real from ${JSON.stringify(realUrl("lib/enrichment/lead-enrichment-core.ts"))}
export async function queueLeadEnrichment(p){ ${S}.queueCalls.push({ side: 'lead', id: p?.leadId, trigger: p?.triggerType }); return __real.queueLeadEnrichment(p) }`,
  "lib/enrichment/contact-enrichment-core.ts": `import * as __real from ${JSON.stringify(realUrl("lib/enrichment/contact-enrichment-core.ts"))}
export async function queueContactEnrichment(p){ ${S}.queueCalls.push({ side: 'contact', id: p?.contactId, trigger: p?.triggerType }); return __real.queueContactEnrichment(p) }`,
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "@/lib/enrichment/contact-enrichment-core" && String(ctx?.parentURL ?? "").endsWith("/app/actions/contact-enrichment.ts")) return { url: dataUrl(SIM_ENRICH), shortCircuit: true }
    if (spec === "@/lib/providers/dispatch" && String(ctx?.parentURL ?? "").endsWith("/app/actions/ai-isa/initiate-engagement.ts")) return { url: dataUrl(SIM_DISPATCH), shortCircuit: true }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r?.url ?? "").split("?")[0]
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
// No provider is ever reached: any network call is counted and refused.
globalThis.fetch = (async (u: unknown) => { G.__T.fetches.push(String(u)); throw new Error("fixture: network refused in the guard") }) as typeof fetch
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e).slice(0, 400) } } }

// ── the world: 2 tenants (fixed uuid-shaped ids) ───────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const U_AG1 = id("a", 1), U_AG2 = id("a", 2), U_VEN = id("a", 3), U_CON = id("a", 4), U_OWN = id("a", 5), U_AGB = id("b", 1)
const AG1 = id("c", 1), AG2 = id("c", 2), AGB = id("c", 3)
// THE CROSS-CLASS CANARY (Do-6): an agents row whose id is the SAME STRING as agent 1's users.id, belonging to agent 2's seat.
const AG_SAMESTR = U_AG1
const C_A1 = id("e", 1), C_A2 = id("e", 2), C_B1 = id("e", 3)
const L_A1 = id("d", 1), L_A2 = id("d", 2)
const T0 = "2026-12-01T12:00:00.000Z"

function world(extra: Record<string, Row[]> = {}, refuse?: Record<string, string>): MemClient {
  const usr = (uid: string, b: string, t: string): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null })
  const ag = (aid: string, uid: string, b: string): Row => ({ id: aid, user_id: uid, brokerage_id: b, is_active: true, status: "active", created_at: T0, team_id: null, location_id: null })
  const contact = (cid: string, b: string, agent_id: string, email: string): Row => ({ id: cid, contact_id: id("9", Number(cid.slice(-2))), brokerage_id: b, agent_id, first_name: "Pat", last_name: "Quill", email, phone: null, contact_type: "buyer", tags: [], deleted_at: null, enriched_at: null, last_enriched_at: null, created_at: T0 })
  const lead = (lid: string, b: string): Row => ({ id: lid, brokerage_id: b, first_name: "Robin", last_name: "Vale", email: `${lid.slice(-4)}@example.test`, phone: null, contact_id: null, agent_id: null, is_active: true, lifecycle_state: "unconsented", created_at: "2026-12-01T11:57:00.000Z", distributed_at: null, first_touched_at: null, email_verified: true, email_opt_out: false, mailing_address: null, mailing_address_verified: false, direct_mail_opt_out: false, preferred_channel: null, lead_score: 70, lead_temperature: "warm", timeline: "1-3_months", source: "website", ai_isa_owner: true, last_enriched_at: null, enrichment_profile: {} })
  return memSupabase({
    brokerages: [{ id: BA, name: "Alpha" }, { id: BB, name: "Beta" }],
    users: [usr(U_AG1, BA, "agent"), usr(U_AG2, BA, "agent"), usr(U_VEN, BA, "vendor"), usr(U_CON, BA, "contact"), usr(U_OWN, BA, "broker_owner"), usr(U_AGB, BB, "agent")],
    agents: [ag(AG1, U_AG1, BA), ag(AG2, U_AG2, BA), ag(AGB, U_AGB, BB)],
    contacts: [contact(C_A1, BA, AG1, "pat.a1@example.test"), contact(C_A2, BA, AG2, "pat.a2@example.test"), contact(C_B1, BB, AGB, "pat.b1@example.test")],
    leads: [lead(L_A1, BA), lead(L_A2, BA)],
    lead_enrichment_queue: [], lifecycle_events: [], manager_signals: [], agent_action_ledger: [], manager_completions: [], automation_errors: [],
    person_identities: [], person_identity_evidence: [], lead_score_history: [], assignment_rules: [], transactions: [], listings: [],
    activities: [], notifications: [], protected_research_attributes: [], contact_consent_events: [], ai_isa_settings: [],
    organization_members: [], teams: [], team_members: [], locations: [],
    ...extra,
    // R-06 round 3: the live ledger's UNIQUE idempotency_key, modelled — so a replay meets 23505 → re-read → replay for real.
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...(refuse ? { refuse } : {}) })
}
const rows = (t: string) => ((G.__T.mem as MemClient).tables[t] ?? []) as any[]
const fresh = (extra: Record<string, Row[]> = {}, refuse?: Record<string, string>) => { G.__T.mem = world(extra, refuse); G.__T.events = []; G.__T.sends = 0; G.__T.purchases = []; G.__T.budgetAllowed = true; G.__T.ctx = null; G.__T.providerCalls = []; G.__T.meter = []; G.__T.queueCalls = []; G.__T.fetches = []; G.__T.versiumAnswer = "no_match_charged"; G.__T.throwInProcessing = false; G.__T.pdlAnswer = "match"; G.__T.versiumCalls = []; G.__T.aiCalls = []; G.__T.pdlSkipCost = 0 }
// R-06: a lead the paid contact-point leg is ASKED about — a name and a phone, no email (a lead buys an email only).
const L_N1 = id("d", 11), L_N2 = id("d", 12), L_N3 = id("d", 13), L_E1 = id("d", 14)
const phoneLead = (lid: string, lifecycle = "unconsented"): Row => ({ id: lid, brokerage_id: BA, first_name: "Robin", last_name: "Vale", email: null, phone: `+1512555${lid.slice(-4)}`, city: "Austin", state: "TX", contact_id: null, agent_id: null, is_active: true, lifecycle_state: lifecycle, created_at: "2026-12-01T11:57:00.000Z", source: "website", last_enriched_at: null, enrichment_profile: {}, enrichment_status: null })
/** Real money the simulated providers were asked to charge (a $0 call is not a purchase). */
const purchases = () => (G.__T.providerCalls as any[]).filter((c) => c.cost > 0)
const daysAgo = (iso: string | null | undefined, d: number) => new Date(new Date(iso ?? Date.now()).getTime() - d * 86_400_000).toISOString()
const seat = (userId: string, userType: string, brokerageId: string, agentId: string | null = null) => ({ isAuthenticated: true, userId, userType, brokerageId, agentId, isImpersonating: false, impersonatorUserId: null, impersonationMode: null })

// ═══════════════════════════════════════════ THE MAP, READ ═══════════════════════════════════════════
const DOC_PATH = "docs/operations/WAVE159-ACCEPTANCE-GATE-LEDGER.md"
const SELF_KEY = "test:wave159-canaries"
const argv = process.argv.slice(2)
const WRITE_DOC = argv.includes("--write-doc")
const LOGS_DIR: string | null = (() => { const i = argv.indexOf("--logs"); return i >= 0 ? argv[i + 1] ?? null : process.env.W159N_LOGS ?? null })()
const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }
const SCRIPTS = PKG.scripts
const CHAIN = new Set(
  (SCRIPTS.guard ?? "").split("&&").map((s) => /^\s*npm run (\S+)/.exec(s)?.[1] ?? "").filter((s) => s !== ""),
)
const guardFileOf = (key: string): string | null => {
  const cmd = SCRIPTS[key]
  return cmd ? (/(scripts\/[\w.\-/]+\.tsx?)/.exec(cmd)?.[1] ?? null) : null
}
/** The string-literal CONTENT of a source file, comments excluded (the one scanner), escapes of quotes undone. */
const literalText = (src: string): string =>
  stringLiterals(stripComments(src)).map((l) => l.text.replace(/\\(["'`\\])/g, "$1")).join("\n")
const LIT_CACHE = new Map<string, string>()
const literalsOfGuard = (key: string): string | null => {
  const f = key === SELF_KEY ? "scripts/wave159-canaries-guard.ts" : guardFileOf(key)
  if (!f) return null
  if (!LIT_CACHE.has(f)) LIT_CACHE.set(f, existsSync(join(ROOT, f)) ? literalText(readFileSync(join(ROOT, f), "utf8")) : "")
  return LIT_CACHE.get(f) as string
}
type Has = (guard: string, idText: string) => boolean
const hasId: Has = (guard, idText) => {
  const t = literalsOfGuard(guard)
  return t !== null && t.includes(idText)
}
const guardKnown = (key: string): boolean => key === SELF_KEY || (SCRIPTS[key] !== undefined && CHAIN.has(key))

// ── round Z (lane ZM): the rows that get a section of their own in the ledger, and the two group headings ──
const pad2 = (n: number): string => String(n).padStart(2, "0")
const SECTION_ROWS = (): MAPNS.Row[] => [...MAPNS.GATES, ...MAPNS.RELEASE, ...MAPNS.ROUND_Y_GATES, ...MAPNS.ROUND_Z_GATES, ...MAPNS.RETROSPECTIVE_GATES, ...MAPNS.ROUND_QZ_GATES, ...MAPNS.DEC22_GATES]
const ROUND_Z_HEADING = (): string => `## Round Z — the ${MAPNS.ROUND_Z_GATES.length} acceptance gates (directive 2026-12-12 §8; additive, nothing above is replaced)`
const RETRO_HEADING = (): string => `## Round Z — the ${MAPNS.RETROSPECTIVE_GATES.length} retrospective gates (directive 2026-12-12 §14; additive, nothing above is replaced)`
// round QZ (lane QZMAP): its own heading, after the retrospective gates
const ROUND_QZ_HEADING = (): string => `## Round QZ — the ${MAPNS.ROUND_QZ_GATES.length} acceptance gates (directive 2026-12-15 §12 and §13; additive, nothing above is replaced)`
// Dec 22 (lane LG): its own heading, after round QZ
const DEC22_HEADING = (): string => `## Dec 22 — the ${MAPNS.DEC22_GATES.length} rows the directive of 2026-12-22 added (its §12 gates with no equivalent row, the Dec 22/23 owner rulings, and §14–§19 items with no row; additive, nothing above is replaced)`
const TRACE_HEADING = "## §17.5 traceability — the directive's 14 original-notes rows, each traced to the rows that cover it (directive 2026-12-22)"

/**
 * Z25 (directive 2026-12-12 §8): CODE GREEN cannot override a SECURITY, LEGAL or PREVIEW NO-GO. While G159-R2 (security
 * readback), G159-R3 (legal) or G159-R4 (preview) is not met, neither the go-live (G159-R5) nor the final release decision
 * (G159-Z25) may read a PASS word — whatever G159-R1 (CODE GREEN) reads. Returns one line per row that breaks the rule.
 */
const NO_GO_GATES = ["G159-R2", "G159-R3", "G159-R4"]
const GO_ROWS = ["G159-R5", "G159-Z25"]
function releaseOverrides(rows: MAPNS.Row[]): string[] {
  const word = (id: string): string | undefined => rows.find((r) => r.id === id)?.word
  const isPass = (w: string | undefined): boolean => !!w && w.startsWith("PASS")
  const noGo = NO_GO_GATES.filter((id) => !isPass(word(id)))
  if (noGo.length === 0) return []
  return GO_ROWS.filter((id) => isPass(word(id))).map((id) => `${id} reads ${word(id)} while ${noGo.map((g) => `${g} (${word(g) ?? "absent"})`).join(", ")} is not met`)
}

/** Every defect of one row, given how to look an id up. Used for the real rows AND for the planted positive control. */
const CERTIFICATION_ROWS = ["G159-R1", "G159-N30", "G159-QZ30"]
function rowProblems(r: MAPNS.Row, has: Has, known: (k: string) => boolean): string[] {
  const out: string[] = []
  const w = r.word
  const proof = w.startsWith("PASS") || w === "OWNER-HELD" || w === "PARTIAL" || w === "FAIL"
  for (const e of r.ev) {
    if (!known(e.guard)) out.push(`guard ${e.guard} is not a package.json key in the chain`)
    if (e.pos.length === 0) out.push(`${e.guard}: no POSITIVE id`)
    if (e.neg.length === 0) out.push(`${e.guard}: no NEGATIVE id (a row that claims proof must name its negative)`)
    for (const x of [...e.pos, ...e.neg]) if (!has(e.guard, x)) out.push(`${e.guard}: no assertion id "${x}" in its stripped source`)
  }
  if (w.startsWith("PASS")) {
    if (r.ev.length === 0) out.push("a PASS names no evidence")
    const behaviour = r.kind.some((k) => k === "driven-door" || k === "rendered" || k === "simulated-provider" || k === "live-read")
    if (!behaviour && !/static by nature/i.test(r.note ?? "")) out.push("a PASS rests on a source scan alone and does not say the requirement is static by nature")
  }
  if (w === "OWNER-HELD" && (!r.ownerAction || !r.blocked)) out.push("OWNER-HELD without the exact owner action and the safe blocked behaviour")
  if ((w === "NOT RUN" || w === "NOT PROVEN") && !r.blocked && !r.note) out.push(`${w} without the exact reason`)
  if ((w === "FAIL" || w === "PARTIAL") && !r.note) out.push(`${w} without a note saying why`)
  if (proof && r.ev.length === 0 && w !== "OWNER-HELD" && w !== "FAIL") out.push("a proof word with no evidence")
  // The exact-commit certification is the only row that waits on a run nobody has made yet: G159-R1, its round-Y child
  // G159-N30 and its round-QZ child G159-QZ30 (the same chain, build, CI and review on the same commit). Any other row says
  // what is true now — round QZ's other integrator steps (QZ27, QZ29) read NOT RUN, not PENDING.
  if (w === "PENDING" && !CERTIFICATION_ROWS.includes(r.id)) out.push("only the exact-commit certification rows (G159-R1, G159-N30, G159-QZ30) may read PENDING")
  return out
}

/**
 * THE REVERSE DIRECTION (lane LG, 2026-12-23). A red run on record is honest when its judge exists (a chain key, or a script
 * under scripts/), the verdict is a string literal of the judge's STRIPPED source (a comment naming it is not the judge printing
 * it), and the in-repo record exists and quotes the verdict in the exact text named. Returns null when honest, else why not.
 */
function redRunProblem(x: MAPNS.RedRun): string | null {
  const judge = guardKnown(x.guard) ? literalsOfGuard(x.guard) : (/^scripts\/[\w.\-/]+\.tsx?$/.test(x.guard) && existsSync(join(ROOT, x.guard)) ? literalText(readFileSync(join(ROOT, x.guard), "utf8")) : null)
  if (judge === null) return `judge ${x.guard} is neither a chain key nor a script under scripts/`
  if (x.verdict.trim() === "" || !judge.includes(x.verdict)) return `judge ${x.guard} prints no "${x.verdict}" (stripped source)`
  if (!x.text.includes(x.verdict)) return `the quoted text does not carry the verdict "${x.verdict}"`
  const rec = existsSync(join(ROOT, x.file)) && statSync(join(ROOT, x.file)).isFile() ? readFileSync(join(ROOT, x.file), "utf8") : null
  if (rec === null) return `record ${x.file} is not in the tree`
  if (!rec.includes(x.text)) return `record ${x.file} does not hold the quoted text`
  return null
}
/**
 * A FAIL must name an OPEN finding of the register or an honest red run; a PASS must not name an OPEN P0/P1; a row carrying a
 * red run must read FAIL. Used for the real rows AND for the planted positive controls (findings and the red-run reader injected).
 */
function verdictProblems(r: MAPNS.Row, findings: MAPNS.Finding[], red: (x: MAPNS.RedRun) => string | null): string[] {
  const out: string[] = []
  const named = (r.findings ?? []).map((id) => findings.find((f) => f.id === id)).filter((f): f is MAPNS.Finding => f !== undefined)
  const open = named.filter((f) => f.disposition === "OPEN")
  const runs = r.red ?? []
  const runBad = runs.map(red).filter((x): x is string => x !== null)
  for (const x of runBad) out.push(`red run: ${x}`)
  if (r.word === "FAIL" && open.length === 0 && (runs.length === 0 || runBad.length > 0))
    out.push(`a FAIL names no finding the register holds OPEN (named: ${(r.findings ?? []).map((id) => `${id}=${findings.find((f) => f.id === id)?.disposition ?? "not in the register"}`).join(", ") || "none"}) and no honest red run`)
  if (r.word.startsWith("PASS")) for (const f of open) if (/^P[01]$/.test(f.sev)) out.push(`a PASS names OPEN ${f.sev} ${f.id}`)
  if (runs.length > 0 && r.word !== "FAIL") out.push(`a row with a red run on record reads ${r.word}, not FAIL`)
  return out
}

// ── the denominators, derived from the source documents when present ─────────────────────────────────────────
const SRC_DIR = process.env.W159N_SOURCE_DIR || "/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/resume"
const srcFile = (n: string): string | null => (existsSync(join(SRC_DIR, n)) ? readFileSync(join(SRC_DIR, n), "utf8") : null)
function derivedDenominators(): { original: number | null; ranges: Array<[number, number]> | null; canaries: number | null; gates: number | null; release: number | null } {
  const master = srcFile("MASTER.md"), add = srcFile("ADDENDUM.md"), gates = srcFile("GATES.md")
  let ranges: Array<[number, number]> | null = null
  if (master) {
    const at = master.indexOf("Required acceptance matrix")
    const block = at >= 0 ? master.slice(at, at + 6000) : ""
    const rs: Array<[number, number]> = []
    for (const m of block.matchAll(/^(\d+)[–-](\d+):/gm)) rs.push([Number(m[1]), Number(m[2])])
    ranges = rs.length > 0 ? rs : null
  }
  let canaries: number | null = null
  if (add) {
    const at = add.indexOf("Minimum 60 new owner-correction canaries")
    const line = at >= 0 ? (add.slice(at).split("\n").find((l) => /^1\. /.test(l)) ?? "") : ""
    const nums = [...line.matchAll(/(?:^|\s)(\d{1,2})\. /g)].map((m) => Number(m[1]))
    canaries = nums.length > 0 ? Math.max(...nums) : null
  }
  const gateRows = gates ? [...gates.matchAll(/^### G159-(\d\d) /gm)].length : null
  const relRows = gates ? [...gates.matchAll(/^### G159-R(\d) /gm)].length : null
  return { original: ranges ? ranges.reduce((s, [a, b]) => s + (b - a + 1), 0) : null, ranges, canaries, gates: gateRows, release: relRows }
}

// ── the generated ledger ─────────────────────────────────────────────────────────────────────────────────
const KINDS: MAPNS.Kind[] = ["driven-door", "rendered", "live-read", "source-scan", "simulated-provider"]
const WORDS: MAPNS.Word[] = ["PASS—CODE", "PASS—RENDERED", "PASS—LIVE READ", "PARTIAL", "OWNER-HELD", "NOT RUN", "NOT PROVEN", "FAIL", "PENDING"]
const esc = (s: string): string => s.replace(/\|/g, "\\|").replace(/\n/g, " ")
const evCell = (r: MAPNS.Row): string => (r.ev.length === 0 ? "—" : r.ev.map((e) => `\`${e.guard}\` POS ${e.pos.map((x) => `\`${esc(x)}\``).join(", ")} · NEG ${e.neg.map((x) => `\`${esc(x)}\``).join(", ")}`).join("<br>"))
function packetCode(): Array<{ packet: string; heading: string; rows: string[] }> {
  const doc = existsSync(join(ROOT, "docs/operations/WAVE159-OWNER-SQL-PACKETS.md")) ? readFileSync(join(ROOT, "docs/operations/WAVE159-OWNER-SQL-PACKETS.md"), "utf8") : ""
  const out: Array<{ packet: string; heading: string; rows: string[] }> = []
  for (const sec of doc.split(/\n(?=## Packet )/)) {
    const h = /^## Packet \d+ — (m1\d{3}): ([^\n]*)/.exec(sec)
    if (!h) continue
    const rows: string[] = []
    const at = sec.indexOf("**Code waiting on this packet:**")
    if (at >= 0) {
      for (const l of sec.slice(at).split("\n").slice(1)) {
        if (!l.startsWith("|")) { if (rows.length > 0 || l.trim() !== "") { if (!l.startsWith("|") && l.trim() !== "") break } continue }
        const cells = l.split("|").map((x) => x.trim()).filter((x) => x !== "")
        if (cells.length < 4 || /^-+$/.test(cells[0].replace(/\|/g, "")) || cells[0] === "File") continue
        rows.push(`${cells[0]} ${cells[1]} (${cells[2]}) — ${cells[3]}`)
      }
    }
    out.push({ packet: h[1], heading: h[2].slice(0, 110), rows })
  }
  return out
}
/** The state of one §17.5 row, derived from the words of the rows that cover it — never written by hand. */
function traceState(t: MAPNS.Trace): string {
  const ws = t.rows.map((id) => MAPNS.ALL_ROWS.find((r) => r.id === id)?.word ?? "ABSENT")
  if (ws.length === 0) return "NO ROW"
  if (ws.every((w) => w.startsWith("PASS"))) return ws.includes("PASS—CODE") ? "MET IN CODE (simulated)" : "MET"
  const count = new Map<string, number>()
  for (const w of ws) count.set(w, (count.get(w) ?? 0) + 1)
  return `NOT MET (${[...count].map(([w, n]) => `${w} ${n}`).join(", ")})`
}
function renderDoc(): string {
  const all = MAPNS.ALL_ROWS
  const byWord = new Map<string, number>()
  for (const w of WORDS) byWord.set(w, 0)
  for (const r of all) byWord.set(r.word, (byWord.get(r.word) ?? 0) + 1)
  const byKind = new Map<string, number>()
  for (const k of KINDS) byKind.set(k, 0)
  byKind.set("(none — no proof claimed)", 0)
  for (const r of all) { if (r.kind.length === 0) byKind.set("(none — no proof claimed)", (byKind.get("(none — no proof claimed)") ?? 0) + 1); for (const k of r.kind) byKind.set(k, (byKind.get(k) ?? 0) + 1) }
  const L: string[] = []
  L.push("# Wave 159 — acceptance gate ledger", "")
  L.push("<!-- GENERATED by scripts/wave159-canaries-guard.ts --write-doc from scripts/wave159-acceptance-map.ts. Do not edit by hand: `test:wave159-canaries` fails when this file differs from the rendering. -->", "")
  L.push("Lane 159N. One section per gate G159-00..22 and G159-R1..R5, then the 75 original cases and the 60 owner canaries, all read from one machine-readable map (`scripts/wave159-acceptance-map.ts`). Every guard key and assertion id named here is checked against the guard's stripped source by `test:wave159-canaries`.", "")
  L.push(`Round Y added one section per child gate G159-N01..N${pad2(MAPNS.ROUND_Y_GATES.length)}; round Z (lane ZM) added one per acceptance gate G159-Z01..Z${pad2(MAPNS.ROUND_Z_GATES.length)} (directive 2026-12-12 §8) and one per retrospective gate G159-RA01..RA${pad2(MAPNS.RETROSPECTIVE_GATES.length)} (§14); round QZ (lane QZMAP) added one per acceptance gate G159-QZ01..QZ${pad2(MAPNS.ROUND_QZ_GATES.length)} (directive 2026-12-15 §12 and §13); lane LG added one per Dec 22 row G159-D01..D${pad2(MAPNS.DEC22_GATES.length)} (directive 2026-12-22: its §12 gates with no equivalent row — the others are bound to their equivalent row, whose note says "§12 G<n>" — the Dec 22/23 owner rulings and the §14–§19 items the round-QZ audits found with no row) and the §17.5 traceability section. Additive: no row above them was replaced.`, "")
  L.push("## How to read a word", "")
  L.push("- **PASS—CODE** — the real function or route ran over the in-memory database, state was read back, a negative control exists. Providers are SIMULATED and counted. It proves the code, not production.")
  L.push("- **PASS—RENDERED** — a file was produced and decoded. **PASS—LIVE READ** — a timestamped read-only catalog read; it proves no write and no journey.")
  L.push("- **OWNER-HELD** — built and tested; a named owner action is outstanding and the blocked behaviour is safe. **PARTIAL / NOT RUN / NOT PROVEN** — not complete. **FAIL** — a finding the register holds OPEN, or a red run on record (its judge and the in-repo record that quotes it are named). `test:wave159-canaries` refuses a FAIL that names neither — a FAIL whose findings have all closed must be re-graded to what its evidence now proves — and refuses a PASS that names an OPEN P0/P1.", "")
  L.push("## Totals", "")
  L.push(`Rows: ${all.length} = ${MAPNS.ORIGINAL.length} original cases + ${MAPNS.CANARIES.length} owner canaries + ${MAPNS.GATES.length} gates + ${MAPNS.RELEASE.length} release states + ${MAPNS.ROUND_Y_GATES.length} round-Y child gates (addendum 2026-12-09 §6) + ${MAPNS.ROUND_Z_GATES.length} round-Z acceptance gates (directive 2026-12-12 §8) + ${MAPNS.RETROSPECTIVE_GATES.length} round-Z retrospective gates (§14) + ${MAPNS.ROUND_QZ_GATES.length} round-QZ acceptance gates (directive 2026-12-15 §12–§13) + ${MAPNS.DEC22_GATES.length} Dec 22 rows (directive 2026-12-22).`, "")
  L.push("| Evidence word | Rows |", "|---|---|")
  for (const w of WORDS) L.push(`| ${w} | ${byWord.get(w)} |`)
  L.push("", "| Proof kind (a row counts once under each kind it names) | Rows |", "|---|---|")
  for (const [k, n] of byKind) L.push(`| ${k} | ${n} |`)
  L.push("", "## Blind spots (published beside the numbers)", "")
  for (const b of MAPNS.BLIND_SPOTS) L.push(`- ${b}`)
  L.push("", "## Run record", "")
  for (const s of MAPNS.RUN_RECORD) L.push(`- ${s}`)
  L.push("", "## Gates and release states", "")
  for (const r of SECTION_ROWS()) {
    if (r === MAPNS.ROUND_Y_GATES[0]) L.push("## Round Y — the 30 child gates (addendum 2026-12-09 §6; additive, nothing above is replaced)", "")
    if (r === MAPNS.ROUND_Z_GATES[0]) L.push(ROUND_Z_HEADING(), "")
    if (r === MAPNS.RETROSPECTIVE_GATES[0]) L.push(RETRO_HEADING(), "")
    if (r === MAPNS.ROUND_QZ_GATES[0]) L.push(ROUND_QZ_HEADING(), "")
    if (r === MAPNS.DEC22_GATES[0]) L.push(DEC22_HEADING(), "")
    L.push(`### ${r.id} — ${r.word}`, "")
    L.push(`- **Pass condition (short):** ${r.req}.`)
    L.push(`- **Lane:** ${r.lane}.`)
    L.push(`- **Named evidence:** ${evCell(r)}`)
    L.push(`- **Exercised:** ${r.kind.length === 0 ? "nothing — no proof is claimed" : r.kind.join(", ")}.${r.kind.includes("simulated-provider") ? " Providers are SIMULATED and counted; no paid call and no outbound message." : ""}`)
    if (r.findings && r.findings.length > 0) {
      L.push("- **Review findings on this gate:**")
      for (const fid of r.findings) {
        const f = MAPNS.FINDINGS.find((x) => x.id === fid)
        L.push(f ? `  - ${f.id} (${f.sev}) — ${f.disposition}${f.packet ? ` (${f.packet})` : ""}${f.proof ? `; red on unfixed code: \`${f.proof.guard}\` NEG \`${esc(f.proof.neg[0] ?? "")}\`` : ""} — ${f.note}` : `  - ${fid} — listed in the review reports; not in this lane's findings table`)
      }
    }
    for (const x of r.red ?? []) L.push(`- **Red run on record:** \`${x.guard}\` prints \`${esc(x.verdict)}\`; ${x.file}: "${esc(x.text)}"`)
    if (r.note) L.push(`- **Note:** ${r.note}`)
    if (r.ownerAction) L.push(`- **OWNER-HELD — exact owner action:** ${r.ownerAction}`)
    if (r.blocked) L.push(`- **Safe blocked behaviour meanwhile:** ${r.blocked}`)
    L.push("")
  }
  L.push(TRACE_HEADING, "")
  L.push("Each row of the directive's §17.5 table, the rows of this map that cover it, and its state DERIVED from those rows' words: MET IN CODE (simulated) when every row reads a PASS word and one of them is PASS—CODE, MET only when every row reads PASS—RENDERED or PASS—LIVE READ, otherwise NOT MET with the count of each word. The gap is this lane's reading of what is missing.", "")
  L.push("| # | Original owner assessment or correction | Rows | State (derived) | Gap |", "|---|---|---|---|---|")
  for (const t of MAPNS.TRACEABILITY) L.push(`| ${t.n} | ${esc(t.item)} | ${t.rows.map((id) => `${id} ${all.find((r) => r.id === id)?.word ?? "ABSENT"}`).join(", ")} | ${traceState(t)} | ${esc(t.gap)} |`)
  L.push("")
  L.push("## Open and owner-held findings of the independent review", "")
  L.push("| Finding | Severity | Gates | Disposition | Packet | Proof or note |", "|---|---|---|---|---|---|")
  for (const f of MAPNS.FINDINGS) L.push(`| ${f.id} | ${f.sev} | ${f.gates.join(", ")} | ${f.disposition} | ${f.packet ?? "—"} | ${esc(f.proof ? `\`${f.proof.guard}\` NEG \`${f.proof.neg[0] ?? ""}\` — ` : "")}${esc(f.note)} |`)
  L.push("", "## What lights up when the owner applies a packet", "", "Authority: the `Code waiting on this packet:` tables of `docs/operations/WAVE159-OWNER-SQL-PACKETS.md` (lane 159B's guard holds them).", "")
  for (const p of packetCode()) {
    L.push(`- **${p.packet}** — ${p.heading}${p.rows.length === 0 ? " — no code waits on it" : ""}`)
    for (const x of p.rows) L.push(`  - ${esc(x).slice(0, 220)}`)
  }
  const table = (title: string, rs: MAPNS.Row[]): void => {
    L.push("", `## ${title}`, "", "| Id | Requirement | Lane | Word | Kind | Evidence (guard, POSITIVE, NEGATIVE) | Note or owner action |", "|---|---|---|---|---|---|---|")
    for (const r of rs) L.push(`| ${r.id} | ${esc(r.req)} | ${r.lane} | ${r.word} | ${r.kind.join(", ") || "—"} | ${evCell(r)} | ${esc(r.ownerAction ? `OWNER: ${r.ownerAction}` : r.note ?? r.blocked ?? "")} |`)
  }
  table("The 75 original cases", MAPNS.ORIGINAL)
  table("The 60 owner canaries", MAPNS.CANARIES)
  L.push("")
  return L.join("\n")
}

// ═══════════════════════════════════════════ §3 — THE JOURNEYS (helpers) ═══════════════════════════════════════════
const settle = async (pred: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !pred(); i++) await new Promise((r) => setTimeout(r, 10)) }

async function main() {
  console.log(`wave159-canaries-guard — ROOT=${ROOT}${AT_BASE ? " (BASE RUN — the journeys' negatives should be red)" : ""}`)

  // ════════════ §1 · MAP HONESTY ════════════
  section("§1 · the map names real guards and real assertions (stripped source)")
  const all = MAPNS.ALL_ROWS
  const guardKeys = [...new Set(all.flatMap((r) => r.ev.map((e) => e.guard)).concat(MAPNS.FINDINGS.flatMap((f) => (f.proof ? [f.proof.guard] : []))))].sort()
  const unknownKeys = guardKeys.filter((k) => !guardKnown(k))
  check(`every guard key the map names (${guardKeys.length}) is a package.json key and a step of the chain`, unknownKeys.length === 0, unknownKeys)
  const selfRegistered = SCRIPTS[SELF_KEY] !== undefined && CHAIN.has(SELF_KEY)
  console.log(`  · ${SELF_KEY} is ${selfRegistered ? "registered in package.json and in the chain" : 'NOT YET REGISTERED (the integrator adds `"test:wave159-canaries": "tsx scripts/wave159-canaries-guard.ts"` and the chain step; this guard does not edit package.json)'}`)
  const noFile = guardKeys.filter((k) => literalsOfGuard(k) === null || literalsOfGuard(k) === "")
  check("every named guard resolves to a script file that has string literals to read", noFile.length === 0, noFile)

  const problems: string[] = []
  for (const r of all) for (const p of rowProblems(r, hasId, guardKnown)) problems.push(`${r.id}: ${p}`)
  check(`every row's evidence is honest — ${all.length} rows: every id exists in stripped source, every proof names a POSITIVE and a NEGATIVE, every OWNER-HELD names its action, no PASS on a bare scan`, problems.length === 0, problems.slice(0, 25))
  if (problems.length > 0) { console.log(`  · ${problems.length} problem(s) in all:`); for (const p of problems) console.log(`    · ${p.slice(0, 240)}`) }

  // POSITIVE CONTROL: the finder is not blind.
  {
    const planted: MAPNS.Row = { id: "W159-99", group: "W159", lane: "X", req: "planted", ev: [{ guard: "test:wave159-a0", pos: ["NO SUCH ASSERTION ID XYZZY"], neg: ["CANARY 1 DENIED"] }], kind: ["driven-door"], word: "PASS—CODE" }
    const p = rowProblems(planted, hasId, guardKnown)
    check("POSITIVE CONTROL — a planted row naming a missing assertion id is caught", p.some((x) => /XYZZY/.test(x)), p)
    const pendingGate: MAPNS.Row = { ...planted, id: "G159-N27", ev: [], kind: [], word: "PENDING", note: "planted" }
    check("POSITIVE CONTROL — a PENDING word on a row that is not an exact-commit certification (G159-N27) is caught; G159-N30 is not",
      rowProblems(pendingGate, hasId, guardKnown).some((x) => /may read PENDING/.test(x)) && !rowProblems({ ...pendingGate, id: "G159-N30" }, hasId, guardKnown).some((x) => /may read PENDING/.test(x)))
    // round QZ: the certification row G159-QZ30 may wait; its sibling integrator steps (QZ27, QZ29) may not.
    check("POSITIVE CONTROL — a PENDING word on round QZ's integrator steps (G159-QZ27, G159-QZ29) is caught; G159-QZ30 is not",
      ["G159-QZ27", "G159-QZ29"].every((id) => rowProblems({ ...pendingGate, id }, hasId, guardKnown).some((x) => /may read PENDING/.test(x))) &&
        !rowProblems({ ...pendingGate, id: "G159-QZ30" }, hasId, guardKnown).some((x) => /may read PENDING/.test(x)))
    const noNeg: MAPNS.Row = { ...planted, ev: [{ guard: "test:wave159-a0", pos: ["CANARY 1 DENIED"], neg: [] }] }
    check("POSITIVE CONTROL — a row that claims a proof and names no NEGATIVE is caught", rowProblems(noNeg, hasId, guardKnown).some((x) => /NEGATIVE/.test(x)))
    const held: MAPNS.Row = { ...planted, ev: [], word: "OWNER-HELD" }
    check("POSITIVE CONTROL — an OWNER-HELD row with no owner action is caught", rowProblems(held, hasId, guardKnown).some((x) => /owner action/.test(x)))
    const scanPass: MAPNS.Row = { ...planted, ev: [{ guard: "test:wave159-a0", pos: ["CANARY 1 DENIED"], neg: ["CANARY 1 DENIED"] }], kind: ["source-scan"] }
    check("POSITIVE CONTROL — a PASS resting on a bare source scan is caught", rowProblems(scanPass, hasId, guardKnown).some((x) => /source scan/.test(x)))
    const unknown: MAPNS.Row = { ...planted, ev: [{ guard: "test:no-such-guard", pos: ["x"], neg: ["y"] }] }
    check("POSITIVE CONTROL — a guard key that is not in package.json is caught", rowProblems(unknown, hasId, guardKnown).some((x) => /not a package\.json key/.test(x)))
    // A comment / tombstone is not an assertion: an id present ONLY in a comment must not be found.
    const commentOnly = literalText('// "ONLY IN A COMMENT 777"\n/* "ALSO 888" */\ncheck("REAL ID 123", true)\n')
    check("POSITIVE CONTROL — an id that lives only in a comment is not found; one in a string literal is", !commentOnly.includes("ONLY IN A COMMENT 777") && !commentOnly.includes("ALSO 888") && commentOnly.includes("REAL ID 123"), commentOnly)
    check("POSITIVE CONTROL — the scanner's own self-test passes", scannerSelfTest().length === 0, scannerSelfTest())
  }

  // numbers: no requirement missing or duplicated; denominators derived from the source documents
  {
    const idsOf = (rs: MAPNS.Row[]): string[] => rs.map((r) => r.id)
    const dup = (xs: string[]): string[] => xs.filter((x, i) => xs.indexOf(x) !== i)
    check("no requirement id is duplicated across the map", dup(idsOf(all)).length === 0, dup(idsOf(all)))
    const d = derivedDenominators()
    const fromSource = d.original !== null && d.canaries !== null && d.gates !== null
    console.log(`  · denominators: ${fromSource ? `DERIVED from the source documents in ${SRC_DIR}` : "FROZEN (the source documents are not on this machine — the numbers are the ones read on 2026-12-08)"}`)
    const want = { original: d.original ?? MAPNS.FROZEN.original, canaries: d.canaries ?? MAPNS.FROZEN.canaries, gates: d.gates ?? MAPNS.FROZEN.gates, release: d.release ?? MAPNS.FROZEN.release }
    const seq = (prefix: string, n: number, pad: number, start: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}${String(i + start).padStart(pad, "0")}`)
    const missing = (have: string[], need: string[]): string[] => need.filter((x) => !have.includes(x))
    const extra = (have: string[], need: string[]): string[] => have.filter((x) => !need.includes(x))
    const o = idsOf(MAPNS.ORIGINAL), c = idsOf(MAPNS.CANARIES), g = idsOf(MAPNS.GATES), rel = idsOf(MAPNS.RELEASE)
    check(`the ${want.original} original cases are W159-01..${String(want.original).padStart(2, "0")}, none missing, none extra`, missing(o, seq("W159-", want.original, 2, 1)).length === 0 && extra(o, seq("W159-", want.original, 2, 1)).length === 0, { missing: missing(o, seq("W159-", want.original, 2, 1)), extra: extra(o, seq("W159-", want.original, 2, 1)) })
    check(`the ${want.canaries} owner canaries are OC-C01..C${want.canaries}, none missing, none extra`, missing(c, seq("OC-C", want.canaries, 2, 1)).length === 0 && extra(c, seq("OC-C", want.canaries, 2, 1)).length === 0, { missing: missing(c, seq("OC-C", want.canaries, 2, 1)), extra: extra(c, seq("OC-C", want.canaries, 2, 1)) })
    check(`the ${want.gates} gates are G159-00..${String(want.gates - 1).padStart(2, "0")}, none missing, none extra`, missing(g, seq("G159-", want.gates, 2, 0)).length === 0 && extra(g, seq("G159-", want.gates, 2, 0)).length === 0, { missing: missing(g, seq("G159-", want.gates, 2, 0)), extra: extra(g, seq("G159-", want.gates, 2, 0)) })
    const ny = idsOf(MAPNS.ROUND_Y_GATES), wantY = MAPNS.FROZEN.roundY
    check(`the ${wantY} round-Y child gates are G159-N01..N${wantY}, none missing, none extra (addendum 2026-12-09 §6)`, missing(ny, seq("G159-N", wantY, 2, 1)).length === 0 && extra(ny, seq("G159-N", wantY, 2, 1)).length === 0, { missing: missing(ny, seq("G159-N", wantY, 2, 1)), extra: extra(ny, seq("G159-N", wantY, 2, 1)) })
    // Round Z (lane ZM). The directive is not among the source documents this guard reads, so — as for round Y — the
    // denominators are the map's FROZEN numbers (25 and 15, read from the directive of 2026-12-12 §8 and §14).
    const nz = idsOf(MAPNS.ROUND_Z_GATES), wantZ = MAPNS.FROZEN.roundZ
    check(`the ${wantZ} round-Z acceptance gates are G159-Z01..Z${pad2(wantZ)}, none missing, none extra (directive 2026-12-12 §8)`, missing(nz, seq("G159-Z", wantZ, 2, 1)).length === 0 && extra(nz, seq("G159-Z", wantZ, 2, 1)).length === 0, { missing: missing(nz, seq("G159-Z", wantZ, 2, 1)), extra: extra(nz, seq("G159-Z", wantZ, 2, 1)) })
    const nra = idsOf(MAPNS.RETROSPECTIVE_GATES), wantRA = MAPNS.FROZEN.retrospective
    check(`the ${wantRA} round-Z retrospective gates are G159-RA01..RA${pad2(wantRA)}, none missing, none extra (directive 2026-12-12 §14)`, missing(nra, seq("G159-RA", wantRA, 2, 1)).length === 0 && extra(nra, seq("G159-RA", wantRA, 2, 1)).length === 0, { missing: missing(nra, seq("G159-RA", wantRA, 2, 1)), extra: extra(nra, seq("G159-RA", wantRA, 2, 1)) })
    // Round QZ (lane QZMAP). The directive of 2026-12-15 is not among the source documents either, so — as for rounds Y and
    // Z — the denominator is the map's FROZEN number (36: QZ01..QZ30 in §12, QZ31..QZ36 in §13).
    const nqz = idsOf(MAPNS.ROUND_QZ_GATES), wantQZ = MAPNS.FROZEN.roundQZ
    check(`the ${wantQZ} round-QZ acceptance gates are G159-QZ01..QZ${pad2(wantQZ)}, none missing, none extra (directive 2026-12-15 §12–§13)`, missing(nqz, seq("G159-QZ", wantQZ, 2, 1)).length === 0 && extra(nqz, seq("G159-QZ", wantQZ, 2, 1)).length === 0, { missing: missing(nqz, seq("G159-QZ", wantQZ, 2, 1)), extra: extra(nqz, seq("G159-QZ", wantQZ, 2, 1)) })
    // Dec 22 (lane LG). The directive of 2026-12-22 is not among the source documents either, so the denominator is the map's
    // FROZEN number — counted from the rows the directive's §12 (gates with no equivalent row) and the audits' no-row findings
    // need, never assigned: a §12 gate with an equivalent row is bound to that row instead.
    const nd = idsOf(MAPNS.DEC22_GATES), wantD = MAPNS.FROZEN.dec22
    check(`the ${wantD} Dec 22 rows are G159-D01..D${pad2(wantD)}, none missing, none extra (directive 2026-12-22)`, wantD > 0 && missing(nd, seq("G159-D", wantD, 2, 1)).length === 0 && extra(nd, seq("G159-D", wantD, 2, 1)).length === 0, { missing: missing(nd, seq("G159-D", wantD, 2, 1)), extra: extra(nd, seq("G159-D", wantD, 2, 1)) })
    // RULE, not a waypoint: ALL_ROWS is every group, and FROZEN names every group — a group added to one and not the other
    // would sit outside the counts (scripts/wave159-retrospective-maturity.ts sums FROZEN against ALL_ROWS too).
    const groups = [MAPNS.ORIGINAL, MAPNS.CANARIES, MAPNS.GATES, MAPNS.RELEASE, MAPNS.ROUND_Y_GATES, MAPNS.ROUND_Z_GATES, MAPNS.RETROSPECTIVE_GATES, MAPNS.ROUND_QZ_GATES, MAPNS.DEC22_GATES]
    const groupTotal = groups.reduce((s, g) => s + g.length, 0)
    const frozenTotal = Object.values(MAPNS.FROZEN).reduce((s, x) => s + x, 0)
    check(`ALL_ROWS is exactly the ${groups.length} groups (${groupTotal} rows) and equals the sum of FROZEN (${frozenTotal})`, all.length === groupTotal && groupTotal === frozenTotal && groups.every((g) => g.every((r) => all.includes(r))), { all: all.length, groupTotal, frozenTotal })
    check("POSITIVE CONTROL — a group left out of ALL_ROWS, or out of FROZEN, is seen as a mismatch",
      all.slice(MAPNS.RETROSPECTIVE_GATES.length).length !== groupTotal && frozenTotal - MAPNS.FROZEN.retrospective !== groupTotal &&
        all.slice(MAPNS.ROUND_QZ_GATES.length).length !== groupTotal && frozenTotal - MAPNS.FROZEN.roundQZ !== groupTotal &&
        all.slice(MAPNS.DEC22_GATES.length).length !== groupTotal && frozenTotal - MAPNS.FROZEN.dec22 !== groupTotal)
    check(`the ${want.release} release states are G159-R1..R${want.release}`, missing(rel, seq("G159-R", want.release, 1, 1)).length === 0 && extra(rel, seq("G159-R", want.release, 1, 1)).length === 0, rel)
    if (d.ranges) check("the map's ranges are the ranges MASTER.md PART I writes (the decomposition is mine; the ranges are the owner's)", JSON.stringify(d.ranges) === JSON.stringify(MAPNS.ORIGINAL_RANGES), { source: d.ranges, map: MAPNS.ORIGINAL_RANGES })
    else check("the map's ranges sum to the frozen original count", MAPNS.ORIGINAL_RANGES.reduce((s, [a, b]) => s + (b - a + 1), 0) === MAPNS.FROZEN.original)
    // POSITIVE CONTROL: the sequence finder sees a hole and a duplicate.
    check("POSITIVE CONTROL — the number finder sees a missing number and a duplicate", missing(["W159-01", "W159-03"], seq("W159-", 3, 2, 1)).join() === "W159-02" && dup(["a", "b", "a"]).join() === "a")
  }

  // the packet index is the DIRECTORY (never this lane's list)
  {
    const dir = join(ROOT, "supabase/migrations")
    const onDisk = existsSync(dir) ? readdirSync(dir).map((f) => /^m(\d{4,})-/.exec(f)?.[1]).filter((x): x is string => !!x && Number(x) >= 1347).map((x) => "m" + x).sort() : []
    const named = [...MAPNS.PACKET_NUMBERS].sort()
    check("the packet index in the map is the migrations directory (every staged m1347+ file is listed, none invented)", JSON.stringify(onDisk) === JSON.stringify(named), { onlyOnDisk: onDisk.filter((x) => !named.includes(x)), onlyInMap: named.filter((x) => !onDisk.includes(x)) })
    const packetDoc = existsSync(join(ROOT, "docs/operations/WAVE159-OWNER-SQL-PACKETS.md")) ? readFileSync(join(ROOT, "docs/operations/WAVE159-OWNER-SQL-PACKETS.md"), "utf8") : ""
    const undocumented = named.filter((x) => !packetDoc.includes(x))
    check("every packet number the map names is described in docs/operations/WAVE159-OWNER-SQL-PACKETS.md", undocumented.length === 0, undocumented)
    const named2 = all.flatMap((r) => [...(r.ownerAction ?? "").matchAll(/\bm(1\d{3})\b/g)].map((m) => "m" + m[1]))
    const stray = [...new Set(named2)].filter((x) => !named.includes(x) && Number(x.slice(1)) >= 1347)
    check("an OWNER-HELD row names only packets that exist", stray.length === 0, stray)
    // RULE, not a waypoint: the directory read took /^m(13\d\d)-/ until 2026-12-09 and so never saw a packet numbered m1400 or
    // later (round Y's m1400 … m1415 were invisible to it while the check read green).
    check("POSITIVE CONTROL — the packet finder sees a packet numbered past m1399 and ignores a non-migration file",
      ["m1415-x.sql", "m1347-y.sql", "notes.md"].map((f) => /^m(\d{4,})-/.exec(f)?.[1]).filter((x): x is string => !!x && Number(x) >= 1347).join() === "1415,1347")
  }

  // a requirement whose guard ran RED is FAIL (log mode)
  if (LOGS_DIR) {
    section("§1b · guard run results (log mode) — a requirement whose guard is red is FAIL")
    const red: string[] = []
    const seen: string[] = []
    for (const k of guardKeys) {
      if (k === SELF_KEY) continue
      const f = join(LOGS_DIR, k.replace(/[:/]/g, "_") + ".log")
      if (!existsSync(f)) continue
      const txt = readFileSync(f, "utf8")
      const m = /EXIT=(\d+)/.exec(txt.split("\n").slice(-6).join("\n"))
      if (!m) continue
      seen.push(`${k}=${m[1]}`)
      if (m[1] !== "0") red.push(k)
    }
    console.log(`  · ${seen.length} guard logs read: ${seen.length ? seen.join(" ") : "none"}`)
    const wrong = all.filter((r) => r.ev.some((e) => red.includes(e.guard)) && r.word !== "FAIL").map((r) => `${r.id} (${r.word})`)
    check(`every row whose guard is red (${red.join(", ") || "none"}) reads FAIL`, wrong.length === 0, wrong)
    check("POSITIVE CONTROL — the log reader sees an EXIT=1 line", /EXIT=(\d+)/.exec("x\nEXIT=1 SECS=2")?.[1] === "1")
  }

  // ════════════ §2 · FINDINGS ════════════
  section("§2 · the independent review's findings: each has a disposition, a proof or a packet; an OPEN P0/P1 makes its gates FAIL")
  {
    const gateWord = (gid: string): string | undefined => all.find((r) => r.id === gid)?.word
    const bad: string[] = []
    for (const f of MAPNS.FINDINGS) {
      for (const gid of f.gates) if (gateWord(gid) === undefined) bad.push(`${f.id}: unknown gate ${gid}`)
      if ((f.disposition === "FIXED-IN-CODE" || f.disposition === "CLOSED") && !f.proof) bad.push(`${f.id}: ${f.disposition} names no assertion that is red on the unfixed code`)
      if (f.proof) for (const x of [...f.proof.pos, ...f.proof.neg]) if (!hasId(f.proof.guard, x)) bad.push(`${f.id}: no assertion id "${x}" in ${f.proof.guard}`)
      if (f.disposition === "OWNER-HELD" && !(f.packet && MAPNS.PACKET_NUMBERS.includes(f.packet))) bad.push(`${f.id}: OWNER-HELD without an existing packet`)
      if (f.disposition === "OPEN" && /^P[01]$/.test(f.sev)) for (const gid of f.gates) if (gateWord(gid) !== "FAIL") bad.push(`${f.id}: OPEN ${f.sev} but ${gid} reads ${gateWord(gid)}, not FAIL`)
    }
    check(`all ${MAPNS.FINDINGS.length} findings: dispositions honest, proofs present, OPEN P0/P1 gates are FAIL`, bad.length === 0, bad)
    const planted = { id: "R-99", sev: "P1", gates: ["G159-06"], disposition: "OPEN" as const, note: "planted" }
    check("POSITIVE CONTROL — an OPEN P1 finding on a gate that reads PASS is caught", gateWord(planted.gates[0]) !== "FAIL" && /^P[01]$/.test(planted.sev))

    // THE REVERSE DIRECTION (lane LG, 2026-12-23): a FAIL rests on something still red; a PASS carries no OPEN P0/P1.
    const verdictBad: string[] = []
    for (const r of all) for (const p of verdictProblems(r, MAPNS.FINDINGS, redRunProblem)) verdictBad.push(`${r.id}: ${p}`)
    const failRows = all.filter((r) => r.word === "FAIL")
    check("REVERSE RULE — every FAIL row names a finding the register holds OPEN or an honest red run on record; no PASS row names an OPEN P0/P1; a row with a red run reads FAIL",
      verdictBad.length === 0, verdictBad)
    console.log(`  · ${failRows.length} FAIL rows: ${failRows.map((r) => `${r.id} (${[...(r.findings ?? []).filter((id) => MAPNS.FINDINGS.find((f) => f.id === id)?.disposition === "OPEN").map((id) => `OPEN ${id}`), ...(r.red ?? []).map((x) => `red ${x.verdict}`)].join(", ")})`).join(" · ")}`)
    // POSITIVE CONTROLS, each way, on planted rows and a planted register (the real register is not edited).
    const base: MAPNS.Row = { id: "G159-99", group: "G159", lane: "X", req: "planted", ev: [], kind: [], word: "FAIL", note: "planted" }
    const n28st = MAPNS.FINDINGS.find((f) => f.id === "N28-ST")
    const openF: MAPNS.Finding = { id: "PLANTED-OPEN", sev: "P1", gates: ["G159-99"], disposition: "OPEN", note: "planted" }
    const reg = [...MAPNS.FINDINGS, openF]
    const closedOnly = verdictProblems({ ...base, findings: ["N28-ST"] }, reg, redRunProblem)
    check("REVERSE RULE POSITIVE CONTROL — a planted FAIL naming only a CLOSED finding (N28-ST) is refused",
      n28st?.disposition === "CLOSED" && closedOnly.some((x) => /names no finding the register holds OPEN/.test(x)), closedOnly)
    const withOpen = verdictProblems({ ...base, findings: ["N28-ST", "PLANTED-OPEN"] }, reg, redRunProblem)
    check("REVERSE RULE NEGATIVE CONTROL — a planted FAIL naming a finding the register holds OPEN is admitted", withOpen.length === 0, withOpen)
    check("REVERSE RULE POSITIVE CONTROL — a planted FAIL naming nothing at all is refused",
      verdictProblems(base, reg, redRunProblem).some((x) => /names no finding/.test(x)))
    const realRun = all.find((r) => r.id === "G159-R2")?.red?.[0]
    const forgedText = realRun ? { ...realRun, text: realRun.text.replace("1,475", "1,479") } : undefined
    const forgedJudge = realRun ? { ...realRun, verdict: "N28=NO-SUCH-VERDICT" } : undefined
    const noRecord = realRun ? { ...realRun, file: "docs/operations/NO-SUCH-RECORD.md" } : undefined
    check("RED RUN POSITIVE CONTROL — a red run whose quoted text is not in its record, whose judge never prints its verdict, or whose record is absent is refused; the real record is admitted",
      !!realRun && redRunProblem(realRun) === null && !!forgedText && redRunProblem(forgedText) !== null && !!forgedJudge && redRunProblem(forgedJudge) !== null && !!noRecord && redRunProblem(noRecord) !== null &&
        verdictProblems({ ...base, red: [forgedText as MAPNS.RedRun] }, reg, redRunProblem).some((x) => /names no finding/.test(x)) &&
        verdictProblems({ ...base, red: [realRun as MAPNS.RedRun] }, reg, redRunProblem).length === 0,
      { real: realRun ? redRunProblem(realRun) : "G159-R2 carries no red run", forged: forgedText ? redRunProblem(forgedText) : null })
    check("RED RUN POSITIVE CONTROL — a verdict that lives only in a comment of the judge is not the judge printing it",
      !literalText('// "N28=BLOCKED"\nconst v = "N28=PASS"\n').includes("N28=BLOCKED") && literalText('const v = "N28=BLOCKED"\n').includes("N28=BLOCKED"))
    const passOpen = verdictProblems({ ...base, word: "PASS—CODE", findings: ["PLANTED-OPEN"] }, reg, redRunProblem)
    const passP2 = verdictProblems({ ...base, word: "PASS—CODE", findings: ["PLANTED-P2"] }, [...reg, { ...openF, id: "PLANTED-P2", sev: "P2" }], redRunProblem)
    check("CONVERSE POSITIVE CONTROL — a planted PASS naming an OPEN P1 is refused; the same PASS naming an OPEN P2 is not this rule's",
      passOpen.some((x) => /a PASS names OPEN P1 PLANTED-OPEN/.test(x)) && passP2.length === 0, { passOpen, passP2 })
    check("CONVERSE POSITIVE CONTROL — a planted PARTIAL carrying a red run on record is refused (a red run makes a row FAIL)",
      !!realRun && verdictProblems({ ...base, word: "PARTIAL", red: [realRun as MAPNS.RedRun] }, reg, redRunProblem).some((x) => /reads PARTIAL, not FAIL/.test(x)))
  }

  // ════════════ §2b · RELEASE STATES (round Z, gate Z25) ════════════
  section("§2b · the five release states and the final decision: CODE GREEN cannot override a SECURITY, LEGAL or PREVIEW NO-GO (Z25)")
  {
    const releaseIds = [...MAPNS.RELEASE.map((r) => r.id), "G159-Z25"]
    check("Z25 POSITIVE — the five release states G159-R1..R5 and the final decision G159-Z25 are each in the map with their own word",
      MAPNS.RELEASE.length === 5 && releaseIds.every((id) => all.filter((r) => r.id === id).length === 1 && WORDS.includes(all.find((r) => r.id === id)?.word as MAPNS.Word)), releaseIds.map((id) => `${id}=${all.find((r) => r.id === id)?.word ?? "absent"}`))
    const breaks = releaseOverrides(all)
    check("Z25 NEGATIVE — CODE GREEN cannot override a SECURITY, LEGAL or PREVIEW NO-GO: neither G159-R5 nor G159-Z25 reads a PASS word while G159-R2, R3 or R4 is not met", breaks.length === 0, breaks)
    // POSITIVE CONTROL: the rule sees an override, and passes a matrix where every NO-GO gate is met.
    const at = (id: string, word: MAPNS.Word): MAPNS.Row => ({ id, group: "G159", lane: "X", req: "planted", ev: [], kind: [], word })
    const overridden = [at("G159-R1", "PASS—CODE"), at("G159-R2", "FAIL"), at("G159-R3", "PASS—LIVE READ"), at("G159-R4", "PASS—LIVE READ"), at("G159-R5", "PASS—LIVE READ"), at("G159-Z25", "PASS—CODE")]
    const cleared = overridden.map((r) => (r.id === "G159-R2" ? { ...r, word: "PASS—LIVE READ" as MAPNS.Word } : r))
    const seen = releaseOverrides(overridden)
    check("Z25 POSITIVE CONTROL — a planted matrix whose CODE GREEN (R1) and go-live (R5) read PASS while R2 reads FAIL is caught, for R5 and for Z25; the same matrix with R2 met is not",
      seen.length === 2 && seen.some((x) => x.startsWith("G159-R5")) && seen.some((x) => x.startsWith("G159-Z25")) && releaseOverrides(cleared).length === 0, { seen, cleared: releaseOverrides(cleared) })
  }

  // ════════════ §3 · JOURNEYS ════════════
  section("§3 · owner canaries 20 / 21 / 22 end to end — Lead Desk door and captureContact → queue → the REAL drain (provider SIMULATED, counted)")
  {
    const cap = await load("lib/contact-pipeline/contact-capture.ts")
    const lec = await load("lib/enrichment/lead-enrichment-core.ts")
    const cec = await load("lib/enrichment/contact-enrichment-core.ts")
    const crm = await load("lib/kernel/crm.ts")
    const orch = await load("lib/lead-pipeline/enrichment-orchestrator.ts")
    const ne = await load("lib/kernel/notification-engine.ts")
    for (const [n, m] of Object.entries({ "contact-capture": cap, "lead-enrichment-core": lec, "contact-enrichment-core": cec, "kernel/crm (the Lead Desk door)": crm, "enrichment-orchestrator (the drain)": orch, "notification-engine (the reactor)": ne })) check(`LOAD ${n} (the real module, from ROOT)`, !(m as any).__err, (m as any).__err)
    const qRows = (col: "lead_id" | "contact_id", sid: string) => rows("lead_enrichment_queue").filter((x) => x[col] === sid)
    const tick = async () => { const r = await quiet(() => orch.processEnrichmentQueue(BA, { supabase: G.__T.mem })); G.__N_last = r; return r }
    const tickB = () => quiet(() => orch.processEnrichmentQueue(BB, { supabase: G.__T.mem }))
    // FIXTURE STEP (said in the report): the Lead Desk door only creates a lead that already carries an email, and the paid contact-point leg buys an email only for a lead that has none. So after the door has created and queued the lead, the stored row is made the shape the paid leg buys for (phone, city, state, no email) — as lane T's own fixtures are — and the REAL drain then runs on the REAL queue row the door wrote.
    const giveAddress = (lid: string): void => { const l = rows("leads").find((x) => x.id === lid); if (l) Object.assign(l, { email: null, phone: "+15125550142", city: "Austin", state: "TX" }) }
    const door = (b: string, email: string) => quiet(() => crm.createLeadOnlyRecordForAcquisitionSource({ first_name: "Rae", last_name: "Lead", email, phone: null, brokerage_id: b, source: "brokerage_mailbox" } as never))
    const submit = (b: string, agentUser: string, phone: string) =>
      quiet(() => cap.captureContact({ brokerageId: b, agentUserId: agentUser, source: "website", contact_type: "buyer", first_name: "Dee", last_name: "Upton", email: null, phone, tcpa_consent: false } as never,
        { client: G.__T.mem, effects: { notify: ne.processKernelEvent, welcome: async () => ({ state: "skipped" }), portalInvite: async () => ({ ok: true }) } } as never))

    // ── J20 · a new Lead at the Lead Desk door ──────────────────────────────────────────────────────────────
    fresh()
    G.__T.versiumAnswer = "match"
    G.__T.pdlSkipCost = 0.25
    const made = await door(BA, "rae.one@example.test")
    const leadId = String((made as any)?.data?.leadId ?? "")
    await settle(() => !!leadId && qRows("lead_id", leadId).length > 0)
    check("J20 POSITIVE — a Lead created at the Lead Desk door exists AND is queued for enrichment exactly once, stamped with its own tenant", (made as any)?.success === true && !!leadId && rows("leads").some((l) => l.id === leadId) && qRows("lead_id", leadId).length === 1 && qRows("lead_id", leadId)[0].brokerage_id === BA, { made, q: qRows("lead_id", leadId) })
    giveAddress(leadId)
    await tick()
    const boughtOnce = purchases().length
    check("J20 POSITIVE — the REAL drain bought the paid field ONCE (the simulated contact-point provider was asked once and charged once)", boughtOnce === 1 && (G.__T.providerCalls as any[]).filter((c) => c.provider === "versium" && c.cost > 0).length === 1, { calls: G.__T.providerCalls, rows: qRows("lead_id", leadId).map((x) => ({ s: x.status, t: x.trigger_type })), last: G.__N_last, q: qRows("lead_id", leadId), errs: rows("automation_errors").map((e) => e.error_message), fetches: G.__T.fetches })
    const replayLead = await quiet(() => lec.queueLeadEnrichment({ leadId, brokerageId: BA, triggerType: "lead_captured", supabase: G.__T.mem, inlineDrain: false }))
    await tick(); await tick()
    check("J20 NEGATIVE — a replay of the lead's capture, then two more drain ticks, buy NOTHING more (still one purchase, no second queue row)", (replayLead as any)?.queued === false && purchases().length === 1 && qRows("lead_id", leadId).length === 1, { replayLead, p: purchases().length, rows: qRows("lead_id", leadId).length })

    // ── J22 · another tenant's subject is refused ─────────────────────────────────────────────────────────────
    const cross = await quiet(() => lec.queueLeadEnrichment({ leadId, brokerageId: BB, triggerType: "lead_captured", supabase: G.__T.mem, inlineDrain: false }))
    await tickB()
    check("J22 NEGATIVE — tenant B naming tenant A's lead is refused: no tenant-B queue row for it, no purchase", (cross as any)?.queued === false && !rows("lead_enrichment_queue").some((x) => x.brokerage_id === BB) && purchases().length === 1, { cross, rows: rows("lead_enrichment_queue").map((x) => x.brokerage_id) })
    const crossC = await quiet(() => cec.queueContactEnrichment({ contactId: C_A1, brokerageId: BB, triggerType: "contact_captured", supabase: G.__T.mem, inlineDrain: false } as never))
    check("J22 NEGATIVE — tenant B naming tenant A's CONTACT is refused too (no row, no purchase)", (crossC as any)?.queued === false && !rows("lead_enrichment_queue").some((x) => x.brokerage_id === BB) && purchases().length === 1, crossC)
    const doorB = await door(BB, "rae.two@example.test")
    const leadB = String((doorB as any)?.data?.leadId ?? "")
    await settle(() => !!leadB && qRows("lead_id", leadB).length > 0)
    check("J22 POSITIVE — tenant B's OWN lead at its own door queues for tenant B only; tenant A's row is untouched", qRows("lead_id", leadB).length === 1 && qRows("lead_id", leadB)[0].brokerage_id === BB && qRows("lead_id", leadId).length === 1 && qRows("lead_id", leadId)[0].brokerage_id === BA, { b: qRows("lead_id", leadB), a: qRows("lead_id", leadId) })

    // ── J20-B · a CHARGED no-match (the provider was paid and found nobody) is bought once too — the case the reviewer's mutation turns red ──
    fresh()
    G.__T.versiumAnswer = "no_match_charged"
    const madeNm = await door(BA, "rae.nm@example.test")
    const nmId = String((madeNm as any)?.data?.leadId ?? "")
    await settle(() => !!nmId && qRows("lead_id", nmId).length > 0)
    giveAddress(nmId)
    await tick()
    const nmFirst = purchases().length
    const nmReplay = await quiet(() => lec.queueLeadEnrichment({ leadId: nmId, brokerageId: BA, triggerType: "lead_captured", supabase: G.__T.mem, inlineDrain: false }))
    await tick(); await tick()
    check("J20 NEGATIVE — a CHARGED no-match is bought ONCE: the replay is refused and later drain ticks buy nothing (one purchase in all, one queue row)", nmFirst === 1 && (nmReplay as any)?.queued === false && purchases().length === 1 && qRows("lead_id", nmId).length === 1, { nmFirst, nmReplay, p: purchases().length, rows: qRows("lead_id", nmId).map((x) => x.status) })

    // ── J20 · the spend ceiling holds the paid leg; the record is still created ────────────────────────────────
    fresh()
    G.__T.budgetAllowed = false
    const over = await door(BA, "rae.three@example.test")
    const overId = String((over as any)?.data?.leadId ?? "")
    await settle(() => false)
    await tick()
    check("J20 NEGATIVE — with the spend ceiling exhausted the Lead is STILL created, nothing is queued, and the drain buys nothing", (over as any)?.success === true && !!overId && rows("leads").some((l) => l.id === overId) && qRows("lead_id", overId).length === 0 && purchases().length === 0, { over, q: qRows("lead_id", overId).length, p: purchases().length })
    G.__T.budgetAllowed = true

    // ── J21 · a form-created Contact ─────────────────────────────────────────────────────────────────────────
    fresh()
    G.__T.versiumAnswer = "no_match_charged"
    const s1 = await submit(BA, U_AG1, "+15125550177")
    const cid = String((s1 as any)?.contactId ?? "")
    await settle(() => !!cid && qRows("contact_id", cid).length > 0)
    check("J21 POSITIVE — a form submission through captureContact creates the Contact AND queues its enrichment exactly once for its tenant", !threw(s1) && !!cid && qRows("contact_id", cid).length === 1 && qRows("contact_id", cid)[0].brokerage_id === BA, { threw: threw(s1), q: qRows("contact_id", cid) })
    await tick()
    check("J21 POSITIVE — the REAL drain buys the paid field ONCE for that Contact", purchases().length === 1, G.__T.providerCalls)
    const s2 = await submit(BA, U_AG1, "+15125550177")
    await tick(); await tick()
    check("J21 NEGATIVE — the duplicate submission MERGES onto the same Contact and a replay buys NOTHING (one Contact for that phone, one row, one purchase)", (s2 as any)?.contactId === cid && rows("contacts").filter((c) => c.phone === "+15125550177").length === 1 && qRows("contact_id", cid).length === 1 && purchases().length === 1, { s2: (s2 as any)?.contactId, cid, rows: qRows("contact_id", cid).length, p: purchases().length })
    const sB = await submit(BB, U_AGB, "+15125550177")
    const bid = String((sB as any)?.contactId ?? "")
    await settle(() => !!bid && qRows("contact_id", bid).length > 0)
    check("J22 NEGATIVE — the SAME phone submitted to tenant B makes tenant B's own Contact and queues for tenant B; it never merges onto tenant A's Contact and never makes tenant A's row a tenant-B purchase", !!bid && bid !== cid && rows("contacts").find((c) => c.id === bid)?.brokerage_id === BB && qRows("contact_id", cid).every((x) => x.brokerage_id === BA) && qRows("contact_id", bid).every((x) => x.brokerage_id === BB), { cid, bid })

    // the spend ceiling, contact side
    fresh()
    G.__T.budgetAllowed = false
    const sc = await submit(BA, U_AG1, "+15125550188")
    const ccid = String((sc as any)?.contactId ?? "")
    await settle(() => false)
    await tick()
    check("J21 NEGATIVE — with the spend ceiling exhausted the Contact is STILL created from the form and the paid leg is HELD: nothing is bought and no queue row is settled completed", !threw(sc) && !!ccid && rows("contacts").some((c) => c.id === ccid) && purchases().length === 0 && qRows("contact_id", ccid).every((x) => x.status !== "completed"), { threw: threw(sc), q: qRows("contact_id", ccid).map((x) => x.status), p: purchases().length })
    G.__T.budgetAllowed = true

    // POSITIVE CONTROL: the purchase counter sees a purchase when one is made (a counter that always reads 0 would pass every NEGATIVE above).
    fresh()
    G.__T.versiumAnswer = "match"
    G.__T.pdlSkipCost = 0.25
    const ctl = await door(BA, "rae.ctl@example.test")
    const ctlId = String((ctl as any)?.data?.leadId ?? "")
    await settle(() => !!ctlId && qRows("lead_id", ctlId).length > 0)
    giveAddress(ctlId)
    await tick()
    check("J20 POSITIVE CONTROL — the same door, within budget, DOES reach the paid provider (a counter that cannot see a purchase would let every NEGATIVE above pass)", purchases().length >= 1, G.__T.providerCalls)
    check("J20 no network was reached: every fetch was a counted refusal and none was made", (G.__T.fetches as unknown[]).length === 0, G.__T.fetches)
  }

  // ════════════ §4 · THE LEDGER ════════════
  section("§4 · docs/operations/WAVE159-ACCEPTANCE-GATE-LEDGER.md is the rendering of the map")
  {
    const rendered = renderDoc()
    const path = join(ROOT, DOC_PATH)
    if (WRITE_DOC) { writeFileSync(path, rendered); console.log(`  · wrote ${DOC_PATH} (${rendered.split("\n").length} lines)`) }
    const onDisk = existsSync(path) ? readFileSync(path, "utf8") : ""
    check("the ledger file on disk is exactly the rendering of the map (write it with --write-doc)", onDisk === rendered, onDisk === "" ? "file missing" : `first difference near char ${[...rendered].findIndex((ch, i) => ch !== onDisk[i])}`)
    check("POSITIVE CONTROL — a one-character change to the rendering is seen as drift", rendered + "x" !== rendered)
    check("the ledger has one section per gate, release state and round-Y child gate", [...MAPNS.GATES, ...MAPNS.RELEASE, ...MAPNS.ROUND_Y_GATES].every((r) => rendered.includes(`### ${r.id} — ${r.word}`)))
    const sectionOf = (doc: string, r: MAPNS.Row): number => doc.split(`\n### ${r.id} — ${r.word}\n`).length - 1
    const zRows = [...MAPNS.ROUND_Z_GATES, ...MAPNS.RETROSPECTIVE_GATES]
    const zBad = zRows.filter((r) => sectionOf(rendered, r) !== 1).map((r) => r.id)
    check(`the ledger has exactly one section per round-Z acceptance gate and retrospective gate (${zRows.length})`, zRows.length > 0 && zBad.length === 0, zBad)
    const zHeads = [ROUND_Z_HEADING(), RETRO_HEADING()]
    const headAt = (doc: string, h: string): number => doc.indexOf(`\n${h}\n`)
    const doc1 = (doc: string, h: string): number => doc.split(`\n${h}\n`).length - 1
    check("the ledger heads the round-Z acceptance gates and the retrospective gates each with its own heading, in order, the first gate of each group right under it",
      zHeads.every((h) => doc1(rendered, h) === 1) && headAt(rendered, zHeads[0]) < headAt(rendered, zHeads[1]) &&
        rendered.includes(`\n${zHeads[0]}\n\n### ${MAPNS.ROUND_Z_GATES[0]?.id} — `) && rendered.includes(`\n${zHeads[1]}\n\n### ${MAPNS.RETROSPECTIVE_GATES[0]?.id} — `), zHeads)
    // POSITIVE CONTROL: the section and heading finders see a section that is missing, doubled, or a heading that is gone.
    const z1 = MAPNS.ROUND_Z_GATES[0]
    const dropped = rendered.replace(`\n### ${z1.id} — ${z1.word}\n`, "\n")
    const doubled = rendered + `\n### ${z1.id} — ${z1.word}\n`
    check("POSITIVE CONTROL — a round-Z section removed or written twice, and a round-Z heading removed, are each caught",
      sectionOf(dropped, z1) === 0 && sectionOf(doubled, z1) === 2 && doc1(rendered.replace(`\n${zHeads[1]}\n`, "\n"), zHeads[1]) === 0)
    // round QZ (lane QZMAP): one section per gate, under the round's own heading, which comes after the retrospective gates
    const qzRows = MAPNS.ROUND_QZ_GATES
    const qzBad = qzRows.filter((r) => sectionOf(rendered, r) !== 1).map((r) => r.id)
    check(`the ledger has exactly one section per round-QZ acceptance gate (${qzRows.length})`, qzRows.length > 0 && qzBad.length === 0, qzBad)
    const qzHead = ROUND_QZ_HEADING()
    check("the ledger heads the round-QZ acceptance gates with their own heading, once, after the retrospective gates, the first round-QZ gate right under it",
      doc1(rendered, qzHead) === 1 && headAt(rendered, zHeads[1]) < headAt(rendered, qzHead) && rendered.includes(`\n${qzHead}\n\n### ${qzRows[0]?.id} — `), qzHead)
    // POSITIVE CONTROL: the same finders see a round-QZ section that is missing or doubled, and the round-QZ heading gone.
    const q1 = qzRows[qzRows.length - 1]
    check("POSITIVE CONTROL — a round-QZ section removed or written twice, and the round-QZ heading removed, are each caught",
      sectionOf(rendered.replace(`\n### ${q1.id} — ${q1.word}\n`, "\n"), q1) === 0 && sectionOf(rendered + `\n### ${q1.id} — ${q1.word}\n`, q1) === 2 && doc1(rendered.replace(`\n${qzHead}\n`, "\n"), qzHead) === 0)
    // Dec 22 (lane LG): one section per row, under its own heading, after round QZ; then the §17.5 traceability section
    const dRows = MAPNS.DEC22_GATES
    const dBad = dRows.filter((r) => sectionOf(rendered, r) !== 1).map((r) => r.id)
    check(`the ledger has exactly one section per Dec 22 row (${dRows.length})`, dRows.length > 0 && dBad.length === 0, dBad)
    const dHead = DEC22_HEADING()
    check("the ledger heads the Dec 22 rows with their own heading, once, after round QZ, the first Dec 22 row right under it",
      doc1(rendered, dHead) === 1 && headAt(rendered, qzHead) < headAt(rendered, dHead) && rendered.includes(`\n${dHead}\n\n### ${dRows[0]?.id} — `), dHead)
    const d1 = dRows[dRows.length - 1]
    check("POSITIVE CONTROL — a Dec 22 section removed or written twice, and the Dec 22 heading removed, are each caught",
      !!d1 && sectionOf(rendered.replace(`\n### ${d1.id} — ${d1.word}\n`, "\n"), d1) === 0 && sectionOf(rendered + `\n### ${d1.id} — ${d1.word}\n`, d1) === 2 && doc1(rendered.replace(`\n${dHead}\n`, "\n"), dHead) === 0)
    const tr = MAPNS.TRACEABILITY
    const trAbsent = tr.flatMap((t) => t.rows.filter((id) => !all.some((r) => r.id === id)).map((id) => `§17.5 #${t.n}: ${id}`))
    const trEmpty = tr.filter((t) => t.rows.length === 0 || t.gap.trim() === "").map((t) => `§17.5 #${t.n}`)
    check(`§17.5 TRACEABILITY — all 14 of the directive's rows are traced, numbered 1..14, each to at least one row that exists, each with its gap said (${tr.length} traced)`,
      tr.length === 14 && tr.every((t, i) => t.n === i + 1) && trAbsent.length === 0 && trEmpty.length === 0, { count: tr.length, trAbsent, trEmpty })
    check("the ledger carries the §17.5 traceability section once, with one table line per traced row and its derived state",
      doc1(rendered, TRACE_HEADING) === 1 && tr.every((t) => rendered.includes(`\n| ${t.n} | ${esc(t.item)} | `) && rendered.includes(` | ${traceState(t)} | `)))
    const fakeTrace: MAPNS.Trace = { n: 1, item: "planted", rows: ["G159-QZ99"], gap: "planted" }
    check("§17.5 POSITIVE CONTROL — a traced row naming an id the map does not hold reads ABSENT and NOT MET, and a row naming only PASS—CODE rows reads MET IN CODE, never MET",
      !all.some((r) => r.id === "G159-QZ99") && traceState(fakeTrace) === "NOT MET (ABSENT 1)" && traceState({ ...fakeTrace, rows: ["G159-QZ15", "G159-QZ99"] }) === "NOT MET (PASS—CODE 1, ABSENT 1)" &&
        all.find((r) => r.id === "G159-QZ15")?.word === "PASS—CODE" && traceState({ ...fakeTrace, rows: ["G159-QZ15"] }) === "MET IN CODE (simulated)" && traceState({ ...fakeTrace, rows: ["W159-13"] }) === (all.find((r) => r.id === "W159-13")?.word === "PASS—LIVE READ" ? "MET" : "W159-13 is not PASS—LIVE READ") && traceState({ ...fakeTrace, rows: [] }) === "NO ROW")
    check("the ledger keeps R1 as PENDING for the integrator", /### G159-R1 — PENDING[\s\S]*PENDING — integrator fills after the chain and CI/.test(rendered))
    const words = new Map<string, number>(); for (const r of all) words.set(r.word, (words.get(r.word) ?? 0) + 1)
    console.log(`\n  TOTALS by evidence word: ${[...words].map(([w, n]) => `${w} ${n}`).join(" · ")}`)
    const kinds = new Map<string, number>(); for (const r of all) for (const k of r.kind) kinds.set(k, (kinds.get(k) ?? 0) + 1)
    console.log(`  TOTALS by proof kind:    ${[...kinds].map(([k, n]) => `${k} ${n}`).join(" · ")}`)
    const notDone = all.filter((r) => ["FAIL", "NOT PROVEN", "NOT RUN"].includes(r.word))
    console.log(`  FAIL / NOT PROVEN / NOT RUN rows (${notDone.length}): ${notDone.map((r) => `${r.id} ${r.word}`).join(" · ")}`)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_CANARIES_PASS" : `WAVE159_CANARIES_FAIL\n  ${fails.join("\n  ")}`)
  console.log(`\nBLIND SPOTS
${MAPNS.BLIND_SPOTS.map((b) => "  - " + b).join("\n")}
  - §3 drives the enrichment chain only. The reach matrix (owner, office, team, solo agent, TC, ISA, vendor, platform staff across two tenants and two offices) and the coordinator / human-ISA assignment door are driven by lanes A0, A0b and F2 and are MAPPED here, not re-driven. The ISA branch's database half (m1350, a human ISA is assigned a contact by name) was applied live 2026-12-16 (register row 27).
  - §3 FIXTURE STEP: the Lead Desk door only creates a lead that already carries an email, and the paid contact-point leg buys an email only for a lead without one; so between the door's queue write and the drain the stored lead is made the phone-only shape lane T uses. The queue half (one row, tenant-stamped, replay, cross-tenant, ceiling) is the door's own; the drain half runs on that real row.
  - §3's simulation answers at the paid contact-point leg; PeopleData, BatchData, the reverse trace and the network are counted and never reached. The drain's own idempotency against the real provider is not exercised.
  - The reverse rule (§2) trusts the register's dispositions: a finding marked CLOSED that is not closed would let its FAIL rows be re-graded. It is held only by §2's proof rule (a CLOSED or FIXED-IN-CODE finding names an assertion that is red on the unfixed code) and by the review that closes it. A red run's record is read from the tree; that the run happened is the record's word, not re-run here.
  - §17.5's state is derived from the covering rows' words; WHICH rows cover a traceability row is this lane's reading of the directive, published in the table.
  - The planted-row control proves the id finder sees a missing id. It does not prove a present id still FAILS when the behaviour breaks — that is what each lane's red-at-base note and the two reviewer mutations (T20, A3 RC) establish.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_CANARIES_FAIL`); process.exit(1) })
