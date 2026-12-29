#!/usr/bin/env tsx
/**
 * scripts/wave159-t-guard.ts — WAVE 159 · LANE 159T: contact taxonomy, Lead ≠ Contact, auto-enrich once, the AI ISA switch.
 *
 * Gate G159-04. Owner canaries 14, 15, 17, 18, 19, 20, 21, 22, 59 (ADDENDUM §L) — each case below is named T<canary>.
 *
 * DRIVES THE REAL DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159T_ROOT (default: this
 * tree) so the same file run against the pre-wave tree shows which negatives were red there:
 *   captureContact (lib/contact-pipeline/contact-capture.ts) · updateContactRecord (lib/kernel/crm.ts) ·
 *   queueContactEnrichment / queueLeadEnrichment (lib/enrichment/*-enrichment-core.ts) · enrichContact / enrichContactsBatch
 *   (app/actions/contact-enrichment.ts) · runSpeedToLead (lib/ai-isa/speed-to-lead.ts) · initiateAIISAEngagement
 *   (app/actions/ai-isa/initiate-engagement.ts) · classifyContactType (lib/contact-types.ts).
 *
 * Stubbed (counted, never a product edit): server-only; lib/supabase/service + lib/supabase/server (the in-memory client);
 * lib/identity/get-agent-context (the session seat under test); lib/kernel/emit (an event recorder); lib/kernel/client-welcome
 * and lib/portal/portal-invite-core (no welcome mail, no invite); lib/vendor-governance/budget-gate (the spend ceiling, set per
 * case); lib/providers/dispatch as initiate-engagement.ts imports it (the send rail — a counter, no provider). The PAID enrichment call is SIMULATED: when
 * app/actions/contact-enrichment.ts imports the enrichment core, it gets a counter that records every purchase it would make.
 * No live database, no row security, no CHECK, no FK. No clock-derived or random fixture: every id and timestamp is fixed.
 *
 * R-06 FOLLOW-UP: T20 / T20-E / T21 drive the REAL DRAIN (lib/lead-pipeline/enrichment-orchestrator.ts processEnrichmentQueue),
 * the real handleLeadCaptured and the real processKernelEvent → reactor. The paid contact-point leg (Versium, runVersiumContactLeg
 * in lib/ai-isa/property-lookup-rail.ts) is a COUNTED simulation answering a charged no-match / a $0 no-match / a charged match;
 * PeopleData, BatchData, the reverse trace, the gateway and fetch are counted and never reached. The queue writers are wrapped to
 * COUNT entry points. Every queue status the writers judge was written by the drain; none is hand-set. The drain itself stamps
 * real `now` times, so T20-C ages them to step past freshness.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-t-guard.ts
 * Red at base:  W159T_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-t-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

process.env.ENRICHMENT_INLINE_DRAIN = "off"
const ROOT = process.env.W159T_ROOT || process.cwd()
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
  "lib/external/peopledata-client.ts": `export async function skipTraceWithPeopleData(p){ ${S}.providerCalls.push({ provider: 'peopledata', cost: 0 }); return { data: null, cost: 0 } }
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
    // Wave 159 (lane QD): a paid data purchase needs an APPROVED CAP (no cap ⇒ no paid call) — each tenant carries a priced plan tier.
    brokerages: [{ id: BA, name: "Alpha", plan_tier: "brokerage" }, { id: BB, name: "Beta", plan_tier: "brokerage" }],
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
const fresh = (extra: Record<string, Row[]> = {}, refuse?: Record<string, string>) => { G.__T.mem = world(extra, refuse); G.__T.events = []; G.__T.sends = 0; G.__T.purchases = []; G.__T.budgetAllowed = true; G.__T.ctx = null; G.__T.providerCalls = []; G.__T.meter = []; G.__T.queueCalls = []; G.__T.fetches = []; G.__T.versiumAnswer = "no_match_charged"; G.__T.throwInProcessing = false; G.__T.pdlAnswer = "match"; G.__T.versiumCalls = []; G.__T.aiCalls = [] }
// R-06: a lead the paid contact-point leg is ASKED about — a name and a phone, no email (a lead buys an email only).
const L_N1 = id("d", 11), L_N2 = id("d", 12), L_N3 = id("d", 13), L_E1 = id("d", 14)
const phoneLead = (lid: string, lifecycle = "unconsented"): Row => ({ id: lid, brokerage_id: BA, first_name: "Robin", last_name: "Vale", email: null, phone: `+1512555${lid.slice(-4)}`, city: "Austin", state: "TX", contact_id: null, agent_id: null, is_active: true, lifecycle_state: lifecycle, created_at: "2026-12-01T11:57:00.000Z", source: "website", last_enriched_at: null, enrichment_profile: {}, enrichment_status: null })
/** Real money the simulated providers were asked to charge (a $0 call is not a purchase). */
const purchases = () => (G.__T.providerCalls as any[]).filter((c) => c.cost > 0)
const daysAgo = (iso: string | null | undefined, d: number) => new Date(new Date(iso ?? Date.now()).getTime() - d * 86_400_000).toISOString()
const seat = (userId: string, userType: string, brokerageId: string, agentId: string | null = null) => ({ isAuthenticated: true, userId, userType, brokerageId, agentId, isImpersonating: false, impersonatorUserId: null, impersonationMode: null })

async function main() {
  console.log(`wave159-t-guard — ROOT=${ROOT}${AT_BASE ? " (BASE RUN — the negatives below should be red)" : ""}`)
  const types = await load("lib/contact-types.ts")
  const cap = await load("lib/contact-pipeline/contact-capture.ts")
  const cec = await load("lib/enrichment/contact-enrichment-core.ts")
  const lec = await load("lib/enrichment/lead-enrichment-core.ts")
  const crm = await load("lib/kernel/crm.ts")
  const enrAct = await load("app/actions/contact-enrichment.ts")
  const stl = await load("lib/ai-isa/speed-to-lead.ts")
  const ini = await load("app/actions/ai-isa/initiate-engagement.ts")
  const orch = await load("lib/lead-pipeline/enrichment-orchestrator.ts")
  const lah = await load("lib/kernel/lead-acquisition-handlers.ts")
  const ne = await load("lib/kernel/notification-engine.ts")
  const idg = await load("lib/enrichment/identifier-guard.ts")
  const lmAct = await load("app/actions/lead-management.ts")
  const egressMod = await load("lib/vendor-governance/paid-egress.ts")
  const rail = await load("lib/ai-isa/property-lookup-rail.ts")
  const imp = await load("app/actions/lead-import/import-actions.ts")
  const contactsAct = await load("app/actions/contacts.ts")
  check("LOAD actions/contacts (the staff add-contact door, from ROOT)", !contactsAct.__err, contactsAct.__err)
  check("LOAD actions/lead-import/import-actions (the real module, from ROOT)", !imp.__err, imp.__err)
  for (const [n, m] of Object.entries({ "contact-capture": cap, "contact-enrichment-core": cec, "lead-enrichment-core": lec, "kernel/crm": crm, "actions/contact-enrichment": enrAct, "speed-to-lead": stl, "initiate-engagement": ini, "enrichment-orchestrator (the real drain)": orch, "lead-acquisition-handlers": lah, "notification-engine": ne, "actions/lead-management": lmAct, "paid-egress (159H's spend receipts)": egressMod })) {
    check(`LOAD ${n} (the real module, from ROOT)`, !m.__err, m.__err)
  }
  const capture = (over: Record<string, unknown>) => quiet(() => cap.captureContact({ brokerageId: BA, agentUserId: U_AG1, source: "website", first_name: "Sam", last_name: "Reed", email: "sam.reed@example.test", phone: null, tcpa_consent: false, ...over } as never, { client: G.__T.mem, effects: { notify: async () => {}, welcome: async () => ({ state: "skipped" }), portalInvite: async () => ({ ok: true }) } } as never))
  const contactById = (cid: string) => rows("contacts").find((c) => c.id === cid)

  // ── T14 · Contacts are Buyer / Seller / Buyer and Seller / Lifetime Customer only ────────────────────────────────────────
  section("T14 — a Contact's type is one of four (owner canary 14)")
  {
    const choices = types.CONTACT_TYPE_CHOICES as readonly string[] | undefined
    check("T14 the ONE list of writable types is exactly the four", JSON.stringify(choices ?? null) === JSON.stringify(["buyer", "seller", "both", "lifetime_customer"]), choices)
    check("T14 plain-English labels (never a snake_case key)", types.contactTypeLabel?.("both") === "Buyer and Seller" && types.contactTypeLabel?.("lifetime_customer") === "Lifetime Customer" && types.contactTypeLabel?.(null) === "Type not set")
    check("T14 a retired lifetime spelling READS as Lifetime Customer without being rewritten", types.classifyContactType?.("past_client")?.type === "lifetime_customer")

    // PIN MOVED (lane FX-B, wave 159 Dec 22) — root cause of the red: this pin held a WAYPOINT. It asserted that a capture typed
    // 'sphere' always makes a CONTACT (no type, a 'sphere' tag). The owner then ruled (lane SP, 2026-12-22: "sphere is only a
    // contact if they buy or sell with us, otherwise they are a partner"), so with no business the person is filed as a sphere
    // PARTNER and NO contact is made — the pin went red on the very behaviour the ruling asked for. The RULE T14 guards is
    // unchanged and now stricter: 'sphere' is NEVER a contact type. With no business → no contact at all (a sphere partner);
    // with business evidence → a contact with NO type and the 'sphere' tag (the old pin, kept below on the case it describes).
    fresh()
    const rSphere = await capture({ contact_type: "sphere", email: "sphere.one@example.test" })
    const spherePartner = rows("referral_partners").find((p) => p.email === "sphere.one@example.test")
    check("T14 NEGATIVE — an IMPORT/capture typed 'sphere' with NO business stores NO contact (so no type): the person is filed as a sphere PARTNER, the reason said in words",
      !rows("contacts").some((c) => c.email === "sphere.one@example.test") && String(spherePartner?.partner_type ?? "") === "sphere"
      && /a contact only once they buy or sell with you/.test(String(threw(rSphere))), { threw: threw(rSphere), partner: spherePartner ?? null })
    const rSphereBiz = await capture({ contact_type: "sphere", email: "sphere.two@example.test", businessEvidence: "Close Date=2024-05-01" })
    const sphereRow = contactById((rSphereBiz as any)?.contactId)
    check("T14 NEGATIVE — an IMPORT/capture typed 'sphere' WITH business stores NO type; the relationship becomes a tag",
      !!sphereRow && (sphereRow.contact_type ?? null) === null && (sphereRow.tags ?? []).includes("sphere"), { threw: threw(rSphereBiz), type: sphereRow?.contact_type, tags: sphereRow?.tags })
    const sphereTyped = (cs: any[]) => cs.filter((c) => String(c.contact_type ?? "").trim().toLowerCase() === "sphere")
    check("T14 RULE — across both captures no contact row carries 'sphere' as its TYPE", sphereTyped(rows("contacts")).length === 0, sphereTyped(rows("contacts")))
    check("T14 REGRESSION CONTROL — the rule's finder sees a planted contact typed 'sphere' (it cannot pass on a broken finder)", sphereTyped([...rows("contacts"), { contact_type: " Sphere " }]).length === 1)
    const rSeller = await capture({ contact_type: "seller", email: "seller.one@example.test" })
    check("T14 POSITIVE CONTROL — a capture typed 'seller' stores 'seller'", contactById((rSeller as any)?.contactId)?.contact_type === "seller", threw(rSeller))

    fresh()
    const up = (contact_type: string) => quiet(() => crm.updateContactRecord({ contactId: C_A1, brokerageId: BA, userType: "broker_owner", actorUserId: U_OWN, updates: { contact_type } }))
    const rBad = await up("vendor")
    check("T14 NEGATIVE — updateContactRecord REFUSES a fifth type ('vendor'), in words, and the row keeps its type", (rBad as any)?.success === false && /Buyer, Seller, Buyer and Seller, or Lifetime Customer/.test(String((rBad as any)?.error)) && contactById(C_A1)?.contact_type === "buyer", { r: rBad, now: contactById(C_A1)?.contact_type })
    // MOVED PIN (wave 159, lane CV — owner §3, 2026-12-22: "lifetime_customer means a past client with completed business
    // evidence"). OLD RULE: the form set 'lifetime_customer' on any row. NEW RULE: only on a row the verified close stamped
    // (lifecycle_state 'lifetime_customer', written with the type by lib/kernel/lifetime-conversion.ts) — test:wave159-cv.
    const rNoClose = await up("lifetime_customer")
    check("T14 NEGATIVE (lane CV) — updateContactRecord REFUSES 'lifetime_customer' on a buyer with no closed business, in words, and the row keeps its type",
      (rNoClose as any)?.success === false && /closed transaction/.test(String((rNoClose as any)?.error)) && contactById(C_A1)?.contact_type === "buyer", { r: rNoClose, now: contactById(C_A1)?.contact_type })
    contactById(C_A1)!.lifecycle_state = "lifetime_customer" // the verified-close stamp (seeded — this guard does not close a deal)
    const rGood = await up("lifetime_customer")
    check("T14 POSITIVE CONTROL — updateContactRecord accepts 'lifetime_customer' on a row carrying the verified-close stamp", (rGood as any)?.success === true && contactById(C_A1)?.contact_type === "lifetime_customer", rGood)

    // The CRM surfaces: no tab/option offers a non-type (read stripped of comments; strings kept — the tab keys ARE strings).
    const crmPage = stripComments(raw("app/crm/page.tsx"))
    const tabOffersInvestor = (s: string) => /\(\[\s*"all"[^\]]*"investor"[^\]]*\]\s*as const\)\.map/.test(s)
    check("T14 NEGATIVE — the CRM type tabs no longer offer 'investor' (a persona) as a contact type", !tabOffersInvestor(crmPage))
    check("T14 POSITIVE CONTROL — the tab finder sees the old tab list", tabOffersInvestor(`{(["all", "buyer", "seller", "investor", "lifetime_customer"] as const).map((t) => (`))
    const newPage = stripComments(raw("app/crm/contacts/new/page.tsx"))
    const offersNonType = (s: string) => /"referral_partner"\s*,\s*"vendor"\s*,\s*"sphere"/.test(s)
    check("T14 NEGATIVE — the new-contact form no longer offers Referral Partner / Vendor / Sphere / Other", !offersNonType(newPage))
    check("T14 POSITIVE CONTROL — the option finder sees the old order list", offersNonType(`const CONTACT_TYPE_ORDER = [ "buyer", "seller", "both", "referral_partner", "vendor", "sphere", "lifetime_customer", "other" ]`))
  }

  // ── T15 · investor / PCS / relocation are personas ──────────────────────────────────────────────────────────────────────
  section("T15 — investor, PCS and relocation are a persona, never a type (owner canary 15)")
  {
    fresh()
    const rInv = await capture({ contact_type: "investor", email: "inv.one@example.test" })
    const inv = contactById((rInv as any)?.contactId)
    check("T15 NEGATIVE — a capture typed 'investor' stores type Buyer and persona investor", inv?.contact_type === "buyer" && inv?.contact_persona === "investor", { threw: threw(rInv), type: inv?.contact_type, persona: inv?.contact_persona })
    const rPcs = await capture({ contact_type: "military_pcs", email: "pcs.one@example.test" })
    const pcs = contactById((rPcs as any)?.contactId)
    check("T15 NEGATIVE — a capture typed 'military_pcs' stores NO type and persona military", !!pcs && (pcs.contact_type ?? null) === null && pcs.contact_persona === "military", { threw: threw(rPcs), type: pcs?.contact_type, persona: pcs?.contact_persona })
    const r = types.classifyContactType?.("relocation")
    check("T15 the one mapper: relocation → persona 'relocated', no type", r?.type === null && r?.persona === "relocated", r)
    const reg = await load("lib/campaigns/contact-sources.ts")
    check("T15 the KERNEL persona registry (extended, not a second list) reads 'pcs' as military", reg.normalizeContactPersona?.("pcs") === "military" && reg.normalizeContactPersona?.("veteran") === "military")
    check("T15 POSITIVE CONTROL — the registry still refuses a non-persona ('listing_seller' → null)", reg.normalizeContactPersona?.("listing_seller") === null)
  }

  // ── T17 · a vendor (and a recruit) never becomes a Contact ───────────────────────────────────────────────────────────────
  section("T17 — a vendor on a deal, and a recruit, never become a consumer Contact (owner canaries 16/17)")
  {
    fresh()
    const before = rows("contacts").length
    const rVen = await capture({ contact_type: "vendor", email: "title.co@example.test", first_name: "Title", last_name: "Co" })
    check("T17 NEGATIVE — captureContact REFUSES a vendor (plain English) and writes NO contact row", !!threw(rVen) && /vendor/i.test(threw(rVen) ?? "") && rows("contacts").length === before, { threw: threw(rVen), rows: rows("contacts").length - before })
    const rRec = await capture({ contact_type: "recruit", email: "recruit.one@example.test", first_name: "Rae", last_name: "Cruz" })
    check("T17 NEGATIVE — captureContact REFUSES a recruiting candidate and writes NO contact row", !!threw(rRec) && rows("contacts").length === before, { threw: threw(rRec), rows: rows("contacts").length - before })
    const rBuy = await capture({ contact_type: "buyer", email: "buyer.one@example.test" })
    check("T17 POSITIVE CONTROL — the same door creates a Buyer", !threw(rBuy) && rows("contacts").length === before + 1, threw(rBuy))
  }

  // ── T18 · a raw lead never appears in an agent's Contacts ────────────────────────────────────────────────────────────────
  section("T18 — the agent's Contacts list reads contacts only (owner canary 18 — a pin, green at base)")
  {
    // Comments stripped (a tombstone is not a call site); strings KEPT — the table name IS a string literal.
    const src = stripComments(raw("app/actions/contacts.ts"))
    const start = src.indexOf("export async function getContacts(")
    const end = start >= 0 ? src.indexOf("\nexport ", start + 10) : -1
    const body = start >= 0 ? src.slice(start, end > start ? end : undefined) : ""
    const fromTables = (s: string) => [...s.matchAll(/\.from\(\s*["'`](\w+)["'`]/g)].map((m) => m[1])
    const tables = fromTables(body)
    check("T18 getContacts reads only the contacts table — never leads / raw records", body.length > 0 && tables.length > 0 && tables.every((t) => t === "contacts"), tables)
    const specimen = `export async function getContacts() { const a = await svc.from("leads").select("*") }`
    check("T18 POSITIVE CONTROL — the table finder sees a .from(\"leads\") read", fromTables(specimen).includes("leads"))
  }

  // ── T19 / T59 · the AI ISA switch, through the real sweep and the real first-touch door ─────────────────────────────────
  section("T19 / T59 — default ON engages eligible leads; OFF sends nothing new (owner canaries 19, 59)")
  {
    const NOW = new Date("2026-12-01T12:00:00.000Z")
    const sweep = async () => {
      const calls: string[] = []
      const r = await quiet(() => stl.runSpeedToLead(BA, { now: NOW }, {
        supabase: G.__T.mem,
        arbitrateLead: async () => ({ channel: "email", skippedReason: null, decision: { optionId: "first_touch", kind: "communication", channel: "email", format: "email", stance: "act_now", waitHours: null, rationale: "fixture", evidence: [], confidence: 1, source: "deterministic", fallbackReason: null, menu: ["first_touch"] } }),
        initiateEngagement: (async (leadId: string) => { calls.push(leadId); return { success: true, channel: "email", messageId: "SIM-1" } }) as never,
        contactEngagement: (async () => ({ success: false, reason: "fixture" })) as never,
        clock: () => NOW,
      }))
      return { r, calls }
    }
    fresh()
    const on = await sweep()
    check("T19 POSITIVE — no settings row (DEFAULT ON): the sweep hands every eligible lead to the AI ISA door", on.calls.length === 2 && on.calls.includes(L_A1), { calls: on.calls, r: on.r })

    fresh({ ai_isa_settings: [{ id: id("7", 1), owner_type: "brokerage", brokerage_id: BA, team_id: null, agent_id: null, is_active: false, require_broker_approval: false, settings: {} }] })
    const off = await sweep()
    check("T59 NEGATIVE — tenant switched the AI ISA OFF: the sweep hands NO lead to the door and claims none", off.calls.length === 0 && rows("leads").every((l) => !l.first_touched_at), { calls: off.calls, r: off.r })

    fresh({ ai_isa_settings: [{ id: id("7", 2), owner_type: "brokerage", brokerage_id: BA, team_id: null, agent_id: null, is_active: true, require_broker_approval: false, settings: {} }] })
    const onRow = await sweep()
    check("T19 POSITIVE CONTROL — the same row switched ON engages", onRow.calls.length === 2, onRow.calls)

    fresh({}, { ai_isa_settings: "permission denied (fixture)" })
    const unread = await sweep()
    check("T59 NEGATIVE — settings UNREADABLE fails closed: nothing handed to the door", unread.calls.length === 0, unread.calls)

    // The real first-touch door, driven with a broker's session — OFF stops it before any draft or send.
    fresh({ ai_isa_settings: [{ id: id("7", 3), owner_type: "brokerage", brokerage_id: BA, team_id: null, agent_id: null, is_active: false, require_broker_approval: false, settings: {} }] })
    G.__T.ctx = seat(U_OWN, "broker_owner", BA)
    const dOff = await quiet(() => ini.initiateAIISAEngagement(L_A1, { forceChannel: "email" }))
    check("T59 NEGATIVE — initiateAIISAEngagement refuses with the switch OFF (stop:isa_disabled) and the send rail is never called", (dOff as any)?.reason === "stop:isa_disabled" && G.__T.sends === 0, { r: dOff, sends: G.__T.sends })
    fresh()
    G.__T.ctx = seat(U_OWN, "broker_owner", BA)
    const dOn = await quiet(() => ini.initiateAIISAEngagement(L_A1, { forceChannel: "email" }))
    console.log(`    note: with the switch ON the door returned success=${(dOn as any)?.success} reason=${(dOn as any)?.reason ?? "-"} and the SIMULATED send rail was called ${G.__T.sends} time(s)`)
    check("T59 POSITIVE CONTROL — default ON: the same door passes the switch (any later stop is its own)", !threw(dOn) && (dOn as any)?.reason !== "stop:isa_disabled" && (dOn as any)?.reason !== "stop:isa_settings_unreadable", dOn)
  }

  // ── T20 · a new lead is enriched once, within budget ─────────────────────────────────────────────────────────────────────
  section("T20 — a new Lead is auto-enriched ONCE, within budget (owner canary 20)")
  {
    fresh()
    const q = (triggerType: string) => quiet(() => lec.queueLeadEnrichment({ leadId: L_A1, brokerageId: BA, triggerType, supabase: G.__T.mem, inlineDrain: false }))
    const r1 = await q("lead_captured")
    check("T20 POSITIVE — a new lead is queued for enrichment (tenant-scoped row)", (r1 as any)?.queued === true && rows("lead_enrichment_queue").filter((x) => x.lead_id === L_A1 && x.brokerage_id === BA).length === 1, r1)
    G.__T.budgetAllowed = false
    const r3 = await quiet(() => lec.queueLeadEnrichment({ leadId: L_A2, brokerageId: BA, triggerType: "lead_captured", supabase: G.__T.mem, inlineDrain: false }))
    check("T20 the spend ceiling refuses a new purchase over budget (reason budget, no row)", (r3 as any)?.reason === "budget" && !rows("lead_enrichment_queue").some((x) => x.lead_id === L_A2), r3)
  }

  // ── T20 (R-06) · what the REAL DRAIN writes decides "already bought" — every fixture below is produced by the drain ────────
  // processEnrichmentQueue is driven over the in-memory tenant; the paid contact-point leg (Versium, the active provider) is a
  // counted simulation answering per case. No status is ever set by hand: the only rows the queue writer judges are the rows the
  // drain wrote. (Time is moved, once, in T20-C: the drain's own completed_at / last_enriched_at are aged 30 days to step past
  // the 7-day freshness window — a clock move, not a status.)
  section("T20 (R-06) — a CHARGED no-match is bought once: the real drain writes the row, the queue writer reads it")
  const qRow = (lid: string) => rows("lead_enrichment_queue").filter((x) => x.lead_id === lid)
  const queueLead = (lid: string, triggerType: string, extra: Record<string, unknown> = {}) =>
    quiet(() => lec.queueLeadEnrichment({ leadId: lid, brokerageId: BA, triggerType, supabase: G.__T.mem, inlineDrain: false, ...extra }))
  const tick = () => quiet(() => orch.processEnrichmentQueue(BA, { supabase: G.__T.mem }))
  /** Drains until no row of this lead is pending (at most 6 ticks — MAX_RETRIES is 3). Returns the ticks taken. */
  const drainUntilSettled = async (lid: string) => { let n = 0; while (n < 6 && qRow(lid).some((x) => x.status === "pending")) { await tick(); n++ } return n }
  {
    // ── A · CHARGED NO-MATCH: the provider was paid and found nobody ──────────────────────────────────────────────────────
    fresh({ leads: [phoneLead(L_N1)] })
    G.__T.versiumAnswer = "no_match_charged"
    const a0 = await queueLead(L_N1, "lead_captured")
    await tick()
    const afterOne = { ...(qRow(L_N1)[0] ?? {}) }
    const boughtAfterOne = purchases().length
    check("T20-A drain: the first tick ASKED the paid provider once and it charged (the simulation is reached)", (a0 as any)?.queued === true && boughtAfterOne === 1, { a0, calls: G.__T.providerCalls })
    check("T20-A NEGATIVE [pending] — the drain does not leave a CHARGED no-match pending for an automatic retry (terminal 'failed' on the first paid attempt)",
      afterOne.status === "failed", { status: afterOne.status, retry: afterOne.retry_count, cost: afterOne.enrichment_cost })
    check("T20-A NEGATIVE [charge recorded] — the row carries the WHOLE charge (the paid contact-point leg, not only PeopleData's $0)",
      Number(afterOne.enrichment_cost) === G.__T.versiumCost, { cost: afterOne.enrichment_cost })
    const ticks = await drainUntilSettled(L_N1)
    check("T20-A NEGATIVE [pending → retries] — later drain ticks buy NOTHING more for this person (one purchase in all)",
      purchases().length === 1, { purchases: purchases().length, extraTicks: ticks, final: qRow(L_N1).map((x) => `${x.status}:${x.retry_count}:${x.enrichment_cost}`) })
    const settled = qRow(L_N1)
    check("T20-A the drain settled the row FAILED (its own terminal state for a no-match)", settled.length === 1 && settled[0].status === "failed", settled.map((x) => x.status))
    const replay = await queueLead(L_N1, "lead_captured")
    check("T20-A NEGATIVE [failed] — a REPLAY of the creation trigger after a charged no-match is refused already_enriched (no new row)",
      (replay as any)?.queued === false && (replay as any)?.reason === "already_enriched" && qRow(L_N1).length === 1, { r: replay, rows: qRow(L_N1).length })
    const net = await queueLead(L_N1, "lead_net")
    check("T20-A NEGATIVE [failed] — the nightly NET (lead_net, automatic) does not re-buy it either (inside ENRICHMENT_REPURCHASE_WINDOW_DAYS)",
      (net as any)?.queued === false && (net as any)?.reason === "already_enriched" && qRow(L_N1).length === 1, { r: net, rows: qRow(L_N1).length })
    const unnamed = await queueLead(L_N1, "manual_request")
    check("T20-A NEGATIVE — an ANONYMOUS manual_request (no named requester) is automatic: refused", (unnamed as any)?.queued === false && (unnamed as any)?.reason === "already_enriched", unnamed)
    await drainUntilSettled(L_N1)
    check("T20-A after every refused replay the drain has still bought exactly once", purchases().length === 1, purchases().length)
    const named = await queueLead(L_N1, "manual_request", { requestedByUserId: U_OWN })
    await drainUntilSettled(L_N1)
    check("T20-A POSITIVE CONTROL — a NAMED manual_request (the commerce-tier seat, ledgered at the door) MAY re-buy: one more row, one more purchase",
      (named as any)?.queued === true && qRow(L_N1).length === 2 && purchases().length === 2, { r: named, rows: qRow(L_N1).length, purchases: purchases().length })

    // The REVIEWER'S MUTATION as a positive control: judge the SAME drain-written history by the status label alone (the
    // first cut: `status = 'completed'`). The verdict flips to "may queue" — so the A-negatives above are red on that code.
    const failedOnly = settled.map((x) => ({ ...x }))
    const statusOnly = { kind: "read", live: failedOnly.some((x) => x.status === "pending" || x.status === "processing"), bought: failedOnly.filter((x) => x.status === "completed"), lastBoughtAt: null }
    const mutated = idg.enrichmentRepurchaseRefusal?.(statusOnly, { triggerType: "lead_captured" })
    const real = idg.enrichmentRepurchaseRefusal && idg.readEnrichmentPurchaseHistory
      ? idg.enrichmentRepurchaseRefusal(await idg.readEnrichmentPurchaseHistory(memSupabase({ lead_enrichment_queue: failedOnly, agent_action_ledger: [] }), { brokerageId: BA, column: "lead_id", subjectId: L_N1, enrichmentType: "skip_trace" }), { triggerType: "lead_captured" })
      : undefined
    check("T20-A POSITIVE CONTROL — the reviewer's mutation (bought = status 'completed') reads the drain's charged 'failed' row as NOT bought (would re-buy); cost evidence refuses it",
      mutated === null && real?.reason === "already_enriched", { mutated, real })

    // ── B · $0 NO-MATCH: no paid leg charged (leg not configured) — the free retry ladder stays ──────────────────────────
    fresh({ leads: [phoneLead(L_N2)] })
    G.__T.versiumAnswer = "no_match_free"
    await queueLead(L_N2, "lead_captured")
    await tick()
    const b1 = { ...(qRow(L_N2)[0] ?? {}) }
    check("T20-B POSITIVE — a $0 no-match keeps the retry ladder (drain wrote pending, retry 1, cost 0, nothing bought)",
      b1.status === "pending" && b1.retry_count === 1 && Number(b1.enrichment_cost ?? 0) === 0 && purchases().length === 0, { status: b1.status, retry: b1.retry_count, cost: b1.enrichment_cost, purchases: purchases().length })
    const bReplay = await queueLead(L_N2, "lead_captured")
    check("T20-B NEGATIVE [pending mid-retry] — a replay while the drain holds the row pending is refused already_queued (no second row) — a PIN, green at base",
      (bReplay as any)?.queued === false && (bReplay as any)?.reason === "already_queued" && qRow(L_N2).length === 1, bReplay)
    const bTicks = await drainUntilSettled(L_N2)
    const bEnd = qRow(L_N2)[0] ?? {}
    check("T20-B the $0 ladder ends FAILED after MAX_RETRIES and cost $0 in all", bEnd.status === "failed" && purchases().length === 0, { status: bEnd.status, retry: bEnd.retry_count, ticks: bTicks, purchases: purchases().length })
    const bAfter = await queueLead(L_N2, "lead_net")
    check("T20-B POSITIVE CONTROL — a FREE (uncharged) failed history does not block the net from asking again (nothing was bought)", (bAfter as any)?.queued === true, bAfter)

    // ── C · CHARGED MATCH: completed ─────────────────────────────────────────────────────────────────────────────────────
    fresh({ leads: [phoneLead(L_N3)] })
    G.__T.versiumAnswer = "match"
    await queueLead(L_N3, "lead_captured")
    await tick()
    const c1 = qRow(L_N3)[0] ?? {}
    check("T20-C drain: a charged MATCH settles completed with its charge recorded", c1.status === "completed" && Number(c1.enrichment_cost) > 0 && purchases().length === 1, { status: c1.status, cost: c1.enrichment_cost, error: c1.error_message })
    const cReplay = await queueLead(L_N3, "lead_captured")
    // Inside 7 days the freshness-by-evidence rule refuses first (recently_enriched); either refusal buys nothing.
    check("T20-C NEGATIVE [completed] — a replay of the creation trigger is refused (no new row) — a PIN, green at base",
      (cReplay as any)?.queued === false && ["already_enriched", "recently_enriched"].includes((cReplay as any)?.reason) && qRow(L_N3).length === 1, cReplay)
    // Step past the 7-day freshness window by AGING the drain's own stamps (the clock moves; no status is touched).
    for (const x of qRow(L_N3)) { x.completed_at = daysAgo(x.completed_at, 30); x.queued_at = daysAgo(x.queued_at, 30) }
    for (const l of rows("leads").filter((x) => x.id === L_N3)) l.last_enriched_at = daysAgo(l.last_enriched_at, 30)
    const cNet = await queueLead(L_N3, "lead_net")
    check("T20-C NEGATIVE [completed] — 30 days on (past freshness), an AUTOMATIC trigger (lead_net) still does not re-buy inside the one window",
      (cNet as any)?.queued === false && (cNet as any)?.reason === "already_enriched" && qRow(L_N3).length === 1, { r: cNet, rows: qRow(L_N3).length })
    check("T20-C the window is ONE named constant (identifier-guard.ts ENRICHMENT_REPURCHASE_WINDOW_DAYS)", Number.isInteger(idg.ENRICHMENT_REPURCHASE_WINDOW_DAYS) && idg.ENRICHMENT_REPURCHASE_WINDOW_DAYS > 7, idg.ENRICHMENT_REPURCHASE_WINDOW_DAYS)
    check("T20-C purchases: exactly one for this person", purchases().length === 1, purchases().length)

    // ── D · an unreadable history FAILS CLOSED ───────────────────────────────────────────────────────────────────────────
    fresh({ leads: [phoneLead(L_N1)] }, { lead_enrichment_queue: "permission denied (fixture)" })
    const d = await queueLead(L_N1, "lead_captured")
    check("T20-D NEGATIVE — an UNREADABLE queue history fails closed: refused 'error', nothing queued, nothing bought", (d as any)?.queued === false && (d as any)?.reason === "error" && purchases().length === 0, d)
  }

  // ── T20-E (R-06 item 2) · ONE entry point for "a new lead is enriched", driven through the real handler and the real reactor ──
  section("T20-E (R-06 item 2) — one captured lead: one entry, one row, one purchase; a replay of the event buys nothing")
  {
    fresh({ leads: [phoneLead(L_E1, "raw")] })
    G.__T.versiumAnswer = "no_match_charged"
    const capOnce = await quiet(() => lah.handleLeadCaptured({ leadId: L_E1, brokerageId: BA }))
    const entries1 = (G.__T.queueCalls as any[]).filter((c) => c.side === "lead" && c.id === L_E1)
    check("T20-E NEGATIVE — handleLeadCaptured reaches the queue writer through ONE entry point (the reactor), not two",
      entries1.length === 1 && entries1[0].trigger === "lead_captured", { threw: threw(capOnce), entries: entries1 })
    check("T20-E one queue row for the captured lead", qRow(L_E1).length === 1, qRow(L_E1).map((x) => `${x.status}:${x.trigger_type}`))
    await drainUntilSettled(L_E1)
    check("T20-E one SIMULATED, COUNTED purchase for the captured lead", purchases().length === 1, G.__T.providerCalls)
    const capAgain = await quiet(() => lah.handleLeadCaptured({ leadId: L_E1, brokerageId: BA }))
    await drainUntilSettled(L_E1)
    check("T20-E NEGATIVE — a REPLAY of the same LEAD_CAPTURED buys nothing (still one row, still one purchase)",
      qRow(L_E1).length === 1 && purchases().length === 1, { threw: threw(capAgain), rows: qRow(L_E1).map((x) => `${x.status}:${x.enrichment_cost}`), purchases: purchases().length })
    const led = rows("agent_action_ledger").filter((r) => r.action === "enrichment.lead.enqueue")
    check("T20-E the surviving entry is the reactor's, under withActionLedger (manager ai_isa receipt)", led.length >= 1, rows("agent_action_ledger").map((r) => r.action))
    check("T20-E POSITIVE CONTROL — no network was attempted (every provider is the counted simulation)", G.__T.fetches.length === 0, G.__T.fetches.slice(0, 3))
  }

  // ── T20-F (R-06 round 2) · CHARGE THEN THROW — the evidence is written before a throw can skip it ─────────────────────────
  section("T20-F (R-06 round 2) — a provider that charges and then throws: the row shows the charge; retries and replays buy nothing")
  {
    const autoErr = () => rows("automation_errors").filter((r) => /SPENT/.test(String(r.error_message ?? "")))
    // F1 · the provider charged and the LEG threw before returning its cost (the reservation is the only evidence)
    fresh({ leads: [phoneLead(L_N1)] })
    G.__T.versiumAnswer = "charge_then_throw"
    await queueLead(L_N1, "lead_captured")
    await tick()
    const f1 = { ...(qRow(L_N1)[0] ?? {}) }
    check("T20-F1 drain: the simulated provider was asked once and charged, then threw", purchases().length === 1, G.__T.providerCalls)
    check("T20-F1 NEGATIVE — the row keeps charge EVIDENCE (the reservation written before the call) and is terminal 'failed', not a free retry",
      f1.status === "failed" && Number(f1.enrichment_cost) > 0, { status: f1.status, cost: f1.enrichment_cost, retry: f1.retry_count })
    check("T20-F1 an abandoned reservation is OPERATOR-VISIBLE (automation_errors: counted as SPENT until proven otherwise)", autoErr().length === 1, rows("automation_errors").map((r) => r.error_message))
    G.__T.versiumAnswer = "no_match_charged"
    await drainUntilSettled(L_N1)
    const f1r = await queueLead(L_N1, "lead_captured"); await drainUntilSettled(L_N1)
    const f1n = await queueLead(L_N1, "lead_net"); await drainUntilSettled(L_N1)
    check("T20-F1 NEGATIVE — retries, a creation replay and the net buy NOTHING more (one purchase in all)",
      purchases().length === 1 && (f1r as any)?.queued === false && (f1n as any)?.queued === false && qRow(L_N1).length === 1,
      { purchases: purchases().length, replay: f1r, net: f1n, rows: qRow(L_N1).map((x) => `${x.status}:${x.enrichment_cost}`) })

    // F2 · the provider ANSWERED (charged match) and the drain's own result processing threw afterwards
    fresh({ leads: [phoneLead(L_N2)] })
    G.__T.versiumAnswer = "match"; G.__T.throwInProcessing = true
    await queueLead(L_N2, "lead_captured")
    await tick()
    const f2 = { ...(qRow(L_N2)[0] ?? {}) }
    check("T20-F2 NEGATIVE — the charge recorded AS THE PROVIDER ANSWERED survives the later throw (cost = the charge, terminal failed, SPENT exception)",
      purchases().length === 1 && f2.status === "failed" && Number(f2.enrichment_cost) === G.__T.versiumCost && autoErr().length === 1,
      { status: f2.status, cost: f2.enrichment_cost, errs: rows("automation_errors").map((r) => r.error_message) })
    G.__T.throwInProcessing = false
    await drainUntilSettled(L_N2)
    const f2r = await queueLead(L_N2, "lead_captured"); await drainUntilSettled(L_N2)
    check("T20-F2 NEGATIVE — a replay after charge-then-throw buys nothing (one purchase)", purchases().length === 1 && (f2r as any)?.queued === false, { purchases: purchases().length, r: f2r })

    // F3 · the PROVIDER-SPEND RECEIPTS of the survivor (159H's paid-egress door, agent_action_ledger keyed to the subject) are read
    // by the same decision — driven through the REAL runPaidEgress with a counted provider; nothing is seeded by hand.
    const egress = egressMod.runPaidEgress
    const door = (lid: string, key: string) => ({ brokerageId: BA, vendor: "batchdata", usageType: "property_enrichment", action: "enrichment.batchdata.property_lien_status", estimatedCostUsd: 0.4, idempotencyKey: key, book: "caller", subject: { type: "lead", id: lid }, systemSource: "skip_trace" })
    fresh({ leads: [phoneLead(L_N3)] })
    const e1 = await quiet(() => egress(door(L_N3, "paid_lookup:fixture:ok"), async () => { G.__T.providerCalls.push({ provider: "batchdata_property", cost: 0.4 }); return { ok: true } }, () => ({ ok: true, costUsd: 0.4 })))
    const e1q = await queueLead(L_N3, "lead_net")
    check("T20-F3 NEGATIVE — a SETTLED paid-egress receipt for the lead (159H's waterfall evidence) refuses an automatic re-buy",
      (e1 as any)?.ran === true && (e1q as any)?.queued === false && (e1q as any)?.reason === "already_enriched", { e1, e1q, ledger: rows("agent_action_ledger").map((r) => `${r.status}:${r.cost_usd}`) })
    fresh({ leads: [phoneLead(L_N3)] })
    const e2 = await quiet(() => egress(door(L_N3, "paid_lookup:fixture:throw"), async () => { G.__T.providerCalls.push({ provider: "batchdata_property", cost: 0.4 }); throw new Error("fixture: provider charged, then the call threw") }, () => ({ ok: true, costUsd: 0.4 })))
    const e2q = await queueLead(L_N3, "lead_captured")
    check("T20-F3 NEGATIVE — a paid-egress call that THREW mid-flight (receipt failed/threw) counts as spent until proven otherwise",
      !!threw(e2) && (e2q as any)?.queued === false && (e2q as any)?.reason === "already_enriched", { e2, e2q, ledger: rows("agent_action_ledger").map((r) => `${r.status}:${r.outcome}`) })
    fresh({ leads: [phoneLead(L_N3)] })
    await quiet(() => egress(door(L_N3, "paid_lookup:fixture:refused"), async () => ({ ok: false }), () => ({ ok: false, costUsd: 0 })))
    const e3q = await queueLead(L_N3, "lead_captured")
    check("T20-F3 POSITIVE CONTROL — a receipt the provider REFUSED (failed, $0) is not a purchase: the lead may be queued", (e3q as any)?.queued === true, { e3q, ledger: rows("agent_action_ledger").map((r) => `${r.status}:${r.outcome}:${r.cost_usd}`) })
  }

  // ── T-MAN (R-06 round 2, item 3) · the manual re-buy, DRIVEN through the session door enrichLead ─────────────────────────
  section("T-MAN — enrichLead: only a seat that may spend re-buys, named in the ledger; everyone else buys nothing")
  {
    const U_ISA = id("a", 6), U_AGL = id("a", 7)
    const seed = () => {
      fresh({ leads: [phoneLead(L_N1)], users: [
        { id: U_OWN, brokerage_id: BA, user_type: "broker_owner", platform_role: null }, { id: U_ISA, brokerage_id: BA, user_type: "isa", platform_role: null },
        { id: U_AGL, brokerage_id: BA, user_type: "agent", platform_role: null }, { id: U_AGB, brokerage_id: BB, user_type: "broker_owner", platform_role: null },
      ] })
    }
    const prime = async () => { G.__T.versiumAnswer = "no_match_charged"; await queueLead(L_N1, "lead_captured"); await drainUntilSettled(L_N1) } // the drain's charged no-match
    const ask = async (ctx: any) => { G.__T.ctx = ctx; const before = purchases().length; const r = await quiet(() => lmAct.enrichLead(L_N1)); await drainUntilSettled(L_N1); return { r, bought: purchases().length - before } }
    seed(); await prime()
    const own = await ask(seat(U_OWN, "broker_owner", BA))
    const led = rows("agent_action_ledger").filter((r) => r.action === "lead.enrichment.mark")
    check("T-MAN POSITIVE — a seat that may spend (broker_owner) re-buys: ONE purchase, and ONE ledger row naming who asked",
      own.bought === 1 && led.length === 1 && led[0].actor_user_id === U_OWN && (led[0].detail as any)?.requested_by === U_OWN && (led[0].detail as any)?.rebuy_permitted === true,
      { r: own.r, bought: own.bought, ledger: led.map((x) => ({ actor: x.actor_user_id, detail: x.detail, status: x.status })) })
    seed(); await prime()
    const isa = await ask(seat(U_ISA, "isa", BA))
    check("T-MAN NEGATIVE — a lead-desk seat that may NOT spend (isa) re-buys nothing (already_enriched, 0 purchases)", isa.bought === 0 && (isa.r as any)?.enrichment === "already_enriched", isa)
    seed(); await prime()
    const ag = await ask(seat(U_AGL, "agent", BA, AG1))
    check("T-MAN NEGATIVE — an AGENT on a LEAD is refused (agents never see leads), 0 purchases", ag.bought === 0 && (ag.r as any)?.success === false, ag)
    seed(); await prime()
    const xt = await ask(seat(U_AGB, "broker_owner", BB))
    check("T-MAN NEGATIVE — another tenant's owner on this lead is refused, 0 purchases", xt.bought === 0 && (xt.r as any)?.success === false, xt)
    check("T-MAN NEGATIVE (strict) — the other tenant's request queued NOTHING for this lead", xt.bought === 0 && qRow(L_N1).length === 1, { rows: qRow(L_N1).length })
    seed(); await prime()
    const anon = await ask(null)
    check("T-MAN NEGATIVE — an anonymous caller is refused, 0 purchases", anon.bought === 0 && (anon.r as any)?.success === false, anon)
  }

  // ── T21 · a form-created Contact is enriched once; a duplicate submission buys nothing twice ─────────────────────────────
  section("T21 — duplicate website submissions: one Contact, one purchase (owner canary 21)")
  {
    // R-06: the first submission's row is settled by the REAL DRAIN (a charged no-match from the simulated, counted paid leg) —
    // never a hand-set status. The capture's notify is the REAL processKernelEvent, so the reactor's CONTACT_CAPTURED branch runs.
    fresh()
    G.__T.versiumAnswer = "no_match_charged"
    const sub = () => quiet(() => cap.captureContact({ brokerageId: BA, agentUserId: U_AG1, source: "website", contact_type: "buyer", first_name: "Dee", last_name: "Upton", email: null, phone: "+15125550177", tcpa_consent: false } as never,
      { client: G.__T.mem, effects: { notify: ne.processKernelEvent, welcome: async () => ({ state: "skipped" }), portalInvite: async () => ({ ok: true }) } } as never))
    const cRows = (cid: string) => rows("lead_enrichment_queue").filter((x) => x.contact_id === cid)
    const s1 = await sub()
    const cid = (s1 as any)?.contactId
    check("T21 POSITIVE — the first submission creates the Contact and queues its enrichment (one row)", !threw(s1) && !!cid && cRows(cid).length === 1, { threw: threw(s1), q: rows("lead_enrichment_queue").map((x) => `${x.contact_id}:${x.trigger_type}`) })
    const entries = (G.__T.queueCalls as any[]).filter((c) => c.side === "contact" && c.id === cid)
    check("T21 NEGATIVE (R-06 round 2) — one form contact reaches queueContactEnrichment through ONE entry point (the reactor's CONTACT_CAPTURED branch), not two",
      entries.length === 1 && entries[0].trigger === "contact_captured", entries)
    for (let n = 0; n < 6 && cRows(cid).some((x) => x.status === "pending"); n++) await quiet(() => orch.processEnrichmentQueue(BA, { supabase: G.__T.mem }))
    const settledC = cRows(cid)
    check("T21 the REAL drain settled the contact's row (a charged no-match: failed, charge recorded, ONE purchase)",
      settledC.length === 1 && settledC[0].status === "failed" && Number(settledC[0].enrichment_cost) > 0 && purchases().length === 1,
      { rows: settledC.map((x) => `${x.status}:${x.retry_count}:${x.enrichment_cost}`), purchases: purchases().length })
    const s2 = await sub()
    check("T21 the duplicate submission MERGES onto the same Contact", (s2 as any)?.contactId === cid && rows("contacts").filter((c) => c.phone === "+15125550177").length === 1, { threw: threw(s2), r: (s2 as any)?.contactId })
    for (let n = 0; n < 6 && cRows(cid).some((x) => x.status === "pending"); n++) await quiet(() => orch.processEnrichmentQueue(BA, { supabase: G.__T.mem }))
    check("T21 NEGATIVE — the duplicate submission queues NO second purchase after a CHARGED no-match (one row, one purchase)",
      cRows(cid).length === 1 && purchases().length === 1, { rows: cRows(cid).map((x) => `${x.status}:${x.trigger_type}:${x.enrichment_cost}`), purchases: purchases().length })
    const idle = await quiet(() => cec.queueContactEnrichment({ contactId: cid, brokerageId: BA, triggerType: "idle_hands", supabase: G.__T.mem, inlineDrain: false }))
    check("T21 NEGATIVE — an automatic REFRESH trigger (idle_hands) inside the window does not re-buy the charged no-match", (idle as any)?.queued === false && (idle as any)?.reason === "already_enriched", idle)
    const net = await quiet(() => cec.enrichContactRecord({ contactId: cid, brokerageId: BA, trigger: "auto", supabase: G.__T.mem }))
    check("T21 NEGATIVE — the NIGHTLY NET's direct door (enrichContactRecord, trigger auto) does not re-buy the drain's charged no-match (refused before any paid call)",
      (net as any)?.enriched === false && (net as any)?.skipped === "already_enriched" && purchases().length === 1, { net, purchases: purchases().length })
    const refresh = await quiet(() => cec.queueContactEnrichment({ contactId: C_A2, brokerageId: BA, triggerType: "deal_ended", supabase: G.__T.mem, inlineDrain: false }))
    check("T21 POSITIVE CONTROL — a deliberate REFRESH trigger (deal_ended) still queues a contact with NO purchase in its history", (refresh as any)?.queued === true, refresh)

    // REACTOR HELD: the fan-out never reaches the reactor (a platform halt / tenant pause stops dispatch — here the notify
    // effect does nothing). The contact is still created, nothing is queued, and the nightly net's work list holds it.
    fresh()
    const held = await quiet(() => cap.captureContact({ brokerageId: BA, agentUserId: U_AG1, source: "website", contact_type: "buyer", first_name: "Hal", last_name: "Dunn", email: null, phone: "+15125550188", tcpa_consent: false } as never,
      { client: G.__T.mem, effects: { notify: async () => {}, welcome: async () => ({ state: "skipped" }), portalInvite: async () => ({ ok: true }) } } as never))
    const hid = (held as any)?.contactId
    const list = await quiet(() => cec.listUnenrichedContacts({ brokerageId: BA, supabase: G.__T.mem }))
    check("T21 REACTOR HELD — the contact is created anyway, nothing is queued, and the nightly net's work list picks it up",
      !threw(held) && !!hid && !!contactById(hid) && cRows(hid).length === 0 && ((list as any)?.contacts ?? []).some((c: any) => c.id === hid),
      { threw: threw(held), rows: hid ? cRows(hid).length : null, listed: ((list as any)?.contacts ?? []).length })
  }

  // ── R-06 ROUND 3 · law 5 — every consequential enrichment step leaves its evidence ─────────────────────────────────────────
  const ledger = (action: string) => rows("agent_action_ledger").filter((r) => r.action === action)
  section("R3-1 — the reactor's CONTACT branch leaves the same receipt as the lead branch: one per captured contact, none on a replay")
  {
    fresh()
    const seen: any[] = []
    const notify = async (e: any) => { seen.push(e); return ne.processKernelEvent(e) }
    const c1 = await quiet(() => cap.captureContact({ brokerageId: BA, agentUserId: U_AG1, source: "website", contact_type: "buyer", first_name: "Ria", last_name: "Moss", email: null, phone: "+15125550199", tcpa_consent: false } as never,
      { client: G.__T.mem, effects: { notify, welcome: async () => ({ state: "skipped" }), portalInvite: async () => ({ ok: true }) } } as never))
    const cid = (c1 as any)?.contactId
    const rec = ledger("enrichment.contact.enqueue").filter((r) => r.subject_id === cid)
    check("R3-1 POSITIVE — the captured contact's enqueue leaves ONE receipt (subject = the contact, executed, the tenant's)",
      !threw(c1) && !!cid && rec.length === 1 && rec[0].subject_type === "contact" && rec[0].status === "executed" && rec[0].outcome === "queued" && rec[0].brokerage_id === BA,
      { threw: threw(c1), receipts: ledger("enrichment.contact.enqueue").map((r) => `${r.subject_id}:${r.status}:${r.outcome}`), actions: rows("agent_action_ledger").map((r) => r.action) })
    const d = (rec[0]?.detail ?? {}) as any
    check("R3-1 the receipt says WHO/WHAT initiated (the capture event, its source), WHY (owner rulings OC-20/21) and WHICH POLICY permitted it",
      d.event === "contact.captured" || String(d.event ?? "").toLowerCase().includes("captured")
        ? d.source === "website" && d.why === "auto_enrich_new_contact" && Array.isArray(d.owner_rulings) && d.owner_rulings.includes("OC-20") && /^resource_allocation@/.test(String(rec[0]?.policy_ref ?? "")) && rec[0]?.actor_type === "manager"
        : false,
      { detail: d, policy_ref: rec[0]?.policy_ref, actor: rec[0]?.actor_type })
    const ev = seen.find((e) => String(e?.event ?? "").toLowerCase().includes("captured"))
    const callsBefore = (G.__T.queueCalls as any[]).filter((c) => c.side === "contact" && c.id === cid).length
    const rp = await quiet(() => ne.processKernelEvent(ev))
    const callsAfter = (G.__T.queueCalls as any[]).filter((c) => c.side === "contact" && c.id === cid).length
    check("R3-1 NEGATIVE — a REPLAY of the same CONTACT_CAPTURED writes NO second receipt and does not reach the queue writer again",
      !!ev && !threw(rp) && ledger("enrichment.contact.enqueue").filter((r) => r.subject_id === cid).length === 1 && callsAfter === callsBefore && rows("lead_enrichment_queue").filter((q) => q.contact_id === cid).length === 1,
      { ev: !!ev, threw: threw(rp), receipts: ledger("enrichment.contact.enqueue").length, callsBefore, callsAfter })
    const xt = await quiet(() => ne.processKernelEvent({ ...ev, brokerageId: BB }))
    const xtRec = ledger("enrichment.contact.enqueue").filter((r) => r.brokerage_id === BB)
    check("R3-1 NEGATIVE — the same event under ANOTHER TENANT queues nothing and buys nothing (its receipt, if any, is not 'executed')",
      !threw(xt) && rows("lead_enrichment_queue").filter((q) => q.contact_id === cid).length === 1 && xtRec.every((r) => r.status !== "executed") && purchases().length === 0,
      { threw: threw(xt), xtRec: xtRec.map((r) => `${r.status}:${r.outcome}`), purchases: purchases().length })
  }

  section("R3-2 — the Versium CONTACT receipt names its subject and the queue row: 'what did we buy about this person' is one query")
  {
    const C_V = id("e", 21), Q_V = id("f", 21)
    fresh({ contacts: [{ id: C_V, contact_id: id("9", 21), brokerage_id: BA, agent_id: AG1, first_name: "Vic", last_name: "Lane", email: null, phone: "+15125550221", contact_type: "buyer", tags: [], deleted_at: null, enriched_at: null, last_enriched_at: null, created_at: T0 }] })
    const call = async (output: string) => { G.__T.versiumCalls.push(output); G.__T.providerCalls.push({ provider: "versium_real_leg", cost: 0.05 }); return { ok: true, status: 200, data: { versium: { results: [output === "email" ? { "Email Address": "vic.lane@example.test" } : { Phone: "+15125550222" }], match_counts: { [output]: 1 } } } } }
    const deps = { call, allocationPolicy: async () => ({ enrichment_max_usd_per_decision: 5 }), checkBudget: async () => ({ allowed: true }), providerHealth: async () => ({ state: "healthy", routeAround: false, reason: "fixture" }), highValueEnvelope: async () => ({ allowed: false, reason: "fixture" }), meter: async () => true, egress: egressMod.runPaidEgress }
    // the SAME request shape the drain sends (lib/lead-pipeline/enrichment-orchestrator.ts: metadata.queueEntryId = entry.id, attribution = the person)
    const req = (b: string, cidV: string) => ({ brokerageId: b, stage: "contact", identity: { firstName: "Vic", lastName: "Lane", email: null, phone: "+15125550221", address: null, city: "Austin", state: "TX", zip: null }, hasEmail: false, hasPhone: true, systemSource: "skip_trace", metadata: { entityType: "contact", entityId: cidV, queueEntryId: Q_V, route: "versium" }, attribution: { contactId: cidV } })
    const leg = rail.__realRunVersiumContactLeg
    const v1 = await quiet(() => leg(req(BA, C_V), deps))
    const calls1 = G.__T.versiumCalls.length
    const { data: oneQuery, error: oqErr } = await (G.__T.mem as MemClient).from("agent_action_ledger").select("action, status, cost_usd, settled_at, detail, subject_ref").eq("brokerage_id", BA).eq("subject_type", "contact").eq("subject_id", C_V)
    const vr = ((oneQuery ?? []) as any[]).filter((r) => r.action === "enrichment.versium.contact_append")
    check("R3-2 POSITIVE — the real Versium leg was asked and charged once (counted simulation, no network)", !threw(v1) && calls1 > 0 && (v1 as any)?.cost > 0 && G.__T.fetches.length === 0, { v1, calls1, fetches: G.__T.fetches.slice(0, 2) })
    check("R3-2 NEGATIVE — the paid-egress receipt is NOT an orphan: ONE query by the contact returns what was bought, when, for how much, and the queue row that asked",
      !oqErr && vr.length === 1 && vr[0].status === "executed" && Number(vr[0].cost_usd) > 0 && !!vr[0].settled_at && (vr[0].detail as any)?.vendor === "versium" && (vr[0].detail as any)?.queue_entry_id === Q_V && !!vr[0].subject_ref,
      { oqErr, found: vr, all: rows("agent_action_ledger").map((r) => `${r.action}:${r.subject_type}:${r.subject_id}`) })
    const q = await quiet(() => cec.queueContactEnrichment({ contactId: C_V, brokerageId: BA, triggerType: "contact_captured", supabase: G.__T.mem, inlineDrain: false }))
    check("R3-2 the linked receipt is read as a purchase: the creation trigger does not queue this contact again", (q as any)?.queued === false && (q as any)?.reason === "already_enriched", q)
    const v2 = await quiet(() => leg(req(BA, C_V), deps))
    check("R3-2 NEGATIVE — a REPLAY of the same append buys nothing (no provider call, no second receipt)",
      G.__T.versiumCalls.length === calls1 && (v2 as any)?.cost === 0 && ledger("enrichment.versium.contact_append").length === 1, { v2, calls: G.__T.versiumCalls.length })
    const xh = await quiet(() => idg.readEnrichmentPurchaseHistory(G.__T.mem, { brokerageId: BB, column: "contact_id", subjectId: C_V, enrichmentType: "skip_trace" }))
    const xq = await quiet(() => cec.queueContactEnrichment({ contactId: C_V, brokerageId: BB, triggerType: "contact_captured", supabase: G.__T.mem, inlineDrain: false }))
    check("R3-2 NEGATIVE — ANOTHER TENANT sees none of this tenant's purchase and cannot queue its contact (not_found, nothing bought)",
      (xh as any)?.kind === "read" && (xh as any)?.bought?.length === 0 && (xq as any)?.reason === "not_found" && G.__T.versiumCalls.length === calls1, { xh, xq })
    const drainSrc = stripComments(raw("lib/lead-pipeline/enrichment-orchestrator.ts"))
    check("R3-2 PIN — the drain hands the leg the queue row and the person (queueEntryId: entry.id, attribution) — the link's inputs",
      /runVersiumContactLeg\(\{[\s\S]{0,900}queueEntryId: entry\.id[\s\S]{0,300}attribution: personAttribution\(entityType, entityId\)/.test(drainSrc))
  }

  section("R3-3 — the DIRECT contact door reserves before the first paid call and settles after; a throw leaves the cost and an exception")
  {
    const direct = (over: Record<string, unknown> = {}) => quiet(() => cec.enrichContactRecord({ contactId: C_A1, brokerageId: BA, trigger: "manual", forceRefresh: true, requestedByUserId: U_OWN, supabase: G.__T.mem, ...over }))
    const spentErr = () => rows("automation_errors").filter((r) => /SPENT/.test(String(r.error_message ?? "")) && r.severity === "high")
    const rc = () => ledger("enrichment.contact.direct_enrich").filter((r) => r.subject_id === C_A1)
    // a · the named re-buy that succeeds
    fresh(); G.__T.pdlAnswer = "match"
    const a = await direct()
    check("R3-3 POSITIVE — a named re-buy: ONE purchase and ONE receipt (subject the contact, who asked, executed with the real charge)",
      (a as any)?.enriched === true && purchases().length === 1 && rc().length === 1 && rc()[0].status === "executed" && Number(rc()[0].cost_usd) > 0 && rc()[0].actor_user_id === U_OWN && (rc()[0].detail as any)?.reserved_usd > 0,
      { a, purchases: purchases().length, receipts: rc().map((r) => ({ s: r.status, cost: r.cost_usd, actor: r.actor_user_id, d: r.detail })) })
    const a2 = await direct()
    check("R3-3 NEGATIVE — a REPLAY of the same request buys nothing (the receipt answers; still one purchase, one receipt)", purchases().length === 1 && rc().length === 1 && (a2 as any)?.enriched === false, { a2, purchases: purchases().length })
    // b · the provider charged and THREW (the reservation is the only evidence)
    fresh(); G.__T.pdlAnswer = "throw"
    const b = await direct()
    check("R3-3 NEGATIVE — charge-then-throw leaves EVIDENCE: the receipt (failed / threw, reserved_usd) and a HIGH-severity SPENT exception",
      (b as any)?.success === false && purchases().length === 1 && rc().length === 1 && rc()[0].status === "failed" && rc()[0].outcome === "threw" && (rc()[0].detail as any)?.reserved_usd > 0 && spentErr().length === 1,
      { b, receipts: rc().map((r) => `${r.status}:${r.outcome}`), errs: rows("automation_errors").map((r) => `${r.severity}:${r.error_message}`) })
    G.__T.pdlAnswer = "match"
    const bNet = await quiet(() => cec.enrichContactRecord({ contactId: C_A1, brokerageId: BA, trigger: "auto", supabase: G.__T.mem }))
    check("R3-3 NEGATIVE — after it, the nightly net (trigger auto) buys NOTHING: an unsettled reservation counts as spent", (bNet as any)?.enriched === false && (bNet as any)?.skipped === "already_enriched" && purchases().length === 1, { bNet, purchases: purchases().length })
    // c · the provider ANSWERED (charged) and processing threw afterwards — the charge recorded as it answered survives
    fresh(); G.__T.pdlAnswer = "match"; G.__T.throwInProcessing = true
    const c = await direct()
    const cd = (rc()[0]?.detail ?? {}) as any
    check("R3-3 NEGATIVE — a charge recorded AS THE PROVIDER ANSWERED survives the later throw (detail.charged_usd = the charge, exception says charged)",
      (c as any)?.success === false && purchases().length === 1 && Number(cd.charged_usd) === 0.25 && spentErr().length === 1 && /charged_then_threw/.test(String(rows("automation_errors")[0]?.context_json ?? "")),
      { c, detail: cd, errs: rows("automation_errors").map((r) => r.context_json) })
    G.__T.throwInProcessing = false
    const cNet = await quiet(() => cec.enrichContactRecord({ contactId: C_A1, brokerageId: BA, trigger: "auto", supabase: G.__T.mem }))
    check("R3-3 NEGATIVE — and the net does not re-buy it", (cNet as any)?.skipped === "already_enriched" && purchases().length === 1, { cNet, purchases: purchases().length })
    // d · another tenant's subject
    fresh()
    const x = await quiet(() => cec.enrichContactRecord({ contactId: C_B1, brokerageId: BA, trigger: "manual", forceRefresh: true, requestedByUserId: U_OWN, supabase: G.__T.mem }))
    check("R3-3 NEGATIVE — ANOTHER TENANT's contact is refused before any reservation or purchase", (x as any)?.success === false && (x as any)?.skipped === "not_found" && purchases().length === 0 && ledger("enrichment.contact.direct_enrich").length === 0, { x, purchases: purchases().length })
  }

  // ── R2B-06 (P0) · the import: who may import, a CSV cell is not consent, a merge stays inside the importer's reach ─────────
  section("R2B-06 — the contact import: only staff that may add contacts; a CSV 'yes' is never consent; no merge outside reach")
  {
    const U_ISA = id("a", 8)
    const FIELD_MAP = { Email: "email", First: "first_name", Last: "last_name", Consent: "tcpa_consent", Type: "contact_type", Mobile: "phone" }
    const row = (email: string, consent = "yes", first = "Nia", last = "Cole") => ({ Email: email, First: first, Last: last, Consent: consent, Type: "Zorblax", Mobile: "" })
    const seed = () => fresh({ users: [
      { id: U_AG1, brokerage_id: BA, user_type: "agent", platform_role: null }, { id: U_AG2, brokerage_id: BA, user_type: "agent", platform_role: null },
      { id: U_VEN, brokerage_id: BA, user_type: "vendor", platform_role: null }, { id: U_CON, brokerage_id: BA, user_type: "contact", platform_role: null },
      { id: U_OWN, brokerage_id: BA, user_type: "broker_owner", platform_role: null }, { id: U_ISA, brokerage_id: BA, user_type: "isa", platform_role: null },
      { id: U_AGB, brokerage_id: BB, user_type: "broker_owner", platform_role: null },
    ] })
    const as = (ctx: any) => { G.__T.ctx = ctx }
    const open = async (ctx: any, totalRows = 3) => { as(ctx); return quiet(() => imp.createImportRecord({ fileName: "spring-list.csv", totalRows, fieldMap: FIELD_MAP })) }
    const run = async (ctx: any, importId: string, rows: any[]) => { as(ctx); return quiet(() => imp.runImport({ importId, rows, fieldMap: FIELD_MAP })) }
    const owner = seat(U_OWN, "broker_owner", BA), agent1 = seat(U_AG1, "agent", BA, AG1)
    const nContacts = () => rows("contacts").length
    const snap = (cid: string) => JSON.stringify(rows("contacts").find((c) => c.id === cid) ?? null)

    // NEGATIVE · a contact seat and a vendor seat: refused at both doors, 0 writes, 0 AI
    for (const [label, ctx] of [["a CONTACT-PORTAL seat", seat(U_CON, "contact", BA)], ["a VENDOR seat", seat(U_VEN, "vendor", BA)]] as const) {
      seed()
      const c0 = nContacts()
      const made = await open(ctx)
      check(`R2B-06 NEGATIVE — ${label} calling createImportRecord is refused: no import row, no receipt`,
        !!threw(made) && rows("lead_imports").length === 0 && rows("agent_action_ledger").filter((r) => r.action === "lead_import.import.create").length === 0, { made, imports: rows("lead_imports").length })
      const legit = await open(owner)
      const legitId = (legit as any)?.importId
      const ran = await run(ctx, legitId, [row("new.person@example.test")])
      check(`R2B-06 NEGATIVE — ${label} calling runImport is refused: 0 contacts written, 0 AI calls, the import still open`,
        !!legitId && nContacts() === c0 && G.__T.aiCalls.length === 0 && ((ran as any)?.created ?? 0) === 0 && rows("lead_imports").find((r) => r.id === legitId)?.status === "pending",
        { ran, contacts: nContacts() - c0, ai: G.__T.aiCalls.length, status: rows("lead_imports").find((r) => r.id === legitId)?.status })
    }

    // NEGATIVE · the reviewer's exact input: another agent's existing contact's e-mail + Consent "yes"
    seed()
    const before = snap(C_A2)
    const m1 = await open(agent1, 1)
    const r1 = await run(agent1, (m1 as any)?.importId, [row("pat.a2@example.test", "yes", "Pat", "Quill")])
    check("R2B-06 NEGATIVE — the reviewer's input (a colleague's contact's e-mail + consent 'yes') leaves that contact UNCHANGED: tcpa_consent, date, preferred_channel, every field",
      !threw(r1) && snap(C_A2) === before, { r1, before: JSON.parse(before), after: JSON.parse(snap(C_A2)) })
    check("R2B-06 the match is COUNTED as already in the brokerage, never merged, and nothing of the other contact is echoed back",
      (r1 as any)?.alreadyInBrokerage === 1 && (r1 as any)?.merged === 0 && !JSON.stringify(r1).includes(C_A2) && !JSON.stringify(r1).includes("Quill"), r1)

    // NEGATIVE · consent "yes" on a NEW contact → created, tcpa_consent false, the claim kept as the importer's note
    seed()
    const m2 = await open(agent1, 1)
    const r2 = await run(agent1, (m2 as any)?.importId, [row("brand.new@example.test", "yes")])
    const nc = rows("contacts").find((c) => c.email === "brand.new@example.test")
    check("R2B-06 NEGATIVE — consent 'yes' on a NEW contact creates it with tcpa_consent FALSE (no date) — a CSV cell is not the person's consent",
      (r2 as any)?.created === 1 && !!nc && nc.tcpa_consent !== true && !nc.tcpa_consent_date, { r2, tcpa: nc?.tcpa_consent, date: nc?.tcpa_consent_date })
    check("R2B-06 the file's claim is kept as the importer's note (who, which file, the claimed value) and the result says consent was not applied",
      /user [0-9a-f-]+ claimed tcpa_consent="yes"/.test(String(nc?.notes ?? "")) && /spring-list\.csv/.test(String(nc?.notes ?? "")) && (r2 as any)?.consentClaimsNotApplied === 1, { notes: nc?.notes, r2 })

    // NEGATIVE · another tenant's import id, another user's import id, an oversize file
    seed()
    const other = await open(seat(U_AGB, "broker_owner", BB), 1)
    const xt = await run(agent1, (other as any)?.importId, [row("x1@example.test")])
    const ownersImport = await open(owner, 1)
    const xu = await run(agent1, (ownersImport as any)?.importId, [row("x2@example.test")])
    const mine = await open(agent1, 1)
    const big = await run(agent1, (mine as any)?.importId, [row("x3@example.test"), row("x4@example.test")])
    check("R2B-06 NEGATIVE — ANOTHER TENANT's import id is refused (0 written, 0 AI)", ((xt as any)?.created ?? 0) === 0 && !!(xt as any)?.error && !rows("contacts").some((c) => c.email === "x1@example.test"), xt)
    check("R2B-06 NEGATIVE — ANOTHER USER's import id in the same tenant is refused (0 written, 0 AI)", ((xu as any)?.created ?? 0) === 0 && !!(xu as any)?.error && !rows("contacts").some((c) => c.email === "x2@example.test"), xu)
    check("R2B-06 NEGATIVE — more rows than the import was opened for is refused (0 written)", ((big as any)?.created ?? 0) === 0 && !!(big as any)?.error && !rows("contacts").some((c) => /x[34]@/.test(String(c.email))), big)
    check("R2B-06 NEGATIVE — none of the refusals above spent AI", G.__T.aiCalls.length === 0, G.__T.aiCalls)

    // POSITIVE · an agent imports two new own contacts and merges one of their own; REPLAY of the finished import buys/writes nothing
    seed()
    const m3 = await open(agent1, 3)
    const r3 = await run(agent1, (m3 as any)?.importId, [row("own.one@example.test", "no", "Ona", "One"), row("own.two@example.test", "", "Tia", "Two"), row("pat.a1@example.test", "yes", "Pat", "Quill")])
    const a1 = rows("contacts").find((c) => c.id === C_A1)
    check("R2B-06 POSITIVE — an agent imports two NEW contacts (owned by them) and MERGES one of their OWN — the merge carries no consent upgrade",
      (r3 as any)?.created === 2 && (r3 as any)?.merged === 1 && rows("contacts").filter((c) => /own\.(one|two)@/.test(String(c.email))).every((c) => c.agent_id === AG1) && a1?.tcpa_consent !== true,
      { r3, owners: rows("contacts").filter((c) => /own\./.test(String(c.email))).map((c) => c.agent_id), a1: a1?.tcpa_consent })
    check("R2B-06 POSITIVE — the batched AI value match ran ONCE for the import (unresolved 'Zorblax'), on this tenant", G.__T.aiCalls.length === 1 && G.__T.aiCalls[0].brokerageId === BA, G.__T.aiCalls)
    const cBefore = JSON.stringify(rows("contacts"))
    const replay = await run(agent1, (m3 as any)?.importId, [row("own.three@example.test")])
    check("R2B-06 NEGATIVE — a REPLAY of the finished import buys no AI and writes nothing", G.__T.aiCalls.length === 1 && JSON.stringify(rows("contacts")) === cBefore && !!(replay as any)?.error, replay)

    // POSITIVE · the lead desk imports a list
    seed()
    const m4 = await open(seat(U_ISA, "isa", BA), 2)
    const r4 = await run(seat(U_ISA, "isa", BA), (m4 as any)?.importId, [row("desk.one@example.test", "yes", "Dee", "One"), row("desk.two@example.test", "no", "Dan", "Two")])
    check("R2B-06 POSITIVE — the lead desk (isa) imports a list: both rows created, neither consented", (r4 as any)?.created === 2 && rows("contacts").filter((c) => /desk\./.test(String(c.email))).every((c) => c.tcpa_consent !== true), r4)

    // ── P2-4 (lane FX-B — owner: "that would be a contact type lifetime customer"): an IMPORTED sphere row is a contact only on an
    // explicit with-us flag AND a usable closing date; a public-record purchase date or a closings count is kept and named, never
    // business; a referral-PARTNER row is never a contact on its row's claims. DRIVEN through runImport.
    seed()
    const m5 = await open(agent1, 4)
    const sph = (email: string, extra: Record<string, unknown>, type = "Sphere") => ({ ...row(email, "", "Sid", email.split("@")[0]), Type: type, ...extra })
    const r5 = await run(agent1, (m5 as any)?.importId, [
      sph("farm.list@example.test", { "Purchase Date": "2019-06-01" }),
      sph("top.producer@example.test", { Closings: "12", "Homes Sold": "40" }),
      sph("past.client@example.test", { "Past Client": "Yes", "Close Date": "2024-05-01" }),
      sph("partner.row@example.test", { "Past Client": "Yes", "Close Date": "2024-05-01", Closings: "9" }, "Referral Partner"),
    ])
    const contactOf = (e: string) => rows("contacts").find((c) => c.email === e)
    const partnerOf = (e: string) => rows("referral_partners").find((p) => p.email === e)
    check("P2-4 NEGATIVE — a sphere row whose only 'evidence' is a PUBLIC-RECORD purchase date is NOT a contact: filed as a sphere partner, the date named in its note as not business with you",
      !contactOf("farm.list@example.test") && String(partnerOf("farm.list@example.test")?.partner_type ?? "") === "sphere" && /Purchase Date=2019-06-01 \(a sale on public record/.test(String(partnerOf("farm.list@example.test")?.notes ?? "")), { r5, partner: partnerOf("farm.list@example.test") ?? null })
    check("P2-4 NEGATIVE — a sphere row carrying someone's own PRODUCTION (closings, homes sold) is NOT a contact: a sphere partner, the counts named",
      !contactOf("top.producer@example.test") && String(partnerOf("top.producer@example.test")?.partner_type ?? "") === "sphere" && /Closings=12 \(someone's own production/.test(String(partnerOf("top.producer@example.test")?.notes ?? "")), partnerOf("top.producer@example.test") ?? null)
    check("P2-4 NEGATIVE — a REFERRAL-PARTNER row is never a contact on its row's claims (a with-us flag + close date + closings): a partner, no contact",
      !contactOf("partner.row@example.test") && !!partnerOf("partner.row@example.test"), { contact: contactOf("partner.row@example.test") ?? null, partner: partnerOf("partner.row@example.test") ?? null })
    const pc = contactOf("past.client@example.test")
    // Pin MOVED (lane FX-C — the owner's ruling this block quotes, "that would be a contact type lifetime customer", now
    // implemented): FX-B pinned "no type" while the ruling was queued — a waypoint. The rule now: the row that PROVES a prior close
    // with the importing agent is a LIFETIME CUSTOMER by type, the close kept as provenance (metadata.imported_prior_close — never a
    // transaction of this brokerage), and the verified-close stamp (lifecycle_state) is NOT written. The sphere relationship and the
    // note stay as they were.
    const prior = ((pc?.metadata ?? {}) as Record<string, any>).imported_prior_close ?? null
    check("P2-4 POSITIVE CONTROL — the row that PROVES it (Past Client = Yes AND Close Date 2024-05-01) is kept as a contact with the sphere relationship and the claim in its note — typed LIFETIME CUSTOMER on the imported prior close (owner ruling 1), never the verified-close stamp",
      !!pc && pc.contact_type === "lifetime_customer" && pc.lifecycle_state !== "lifetime_customer" && prior?.closed_on === "2024-05-01" && prior?.not_a_transaction_of_this_brokerage === true
      && (pc.tags ?? []).includes("sphere") && /Past Client=Yes; Close Date=2024-05-01/.test(String(pc.notes ?? "")) && !partnerOf("past.client@example.test") && (r5 as any)?.lifetimeFromPriorClose === 1,
      { type: pc?.contact_type ?? null, lifecycle: pc?.lifecycle_state ?? null, prior, tags: pc?.tags ?? null, notes: pc?.notes ?? null, lifetimeFromPriorClose: (r5 as any)?.lifetimeFromPriorClose })  }

  // ── R2B-07 (P0) · a SEAT's capture: no merge outside its write reach, and its "they consented" is an attestation ────────────
  section("R2B-07 — staff create / lead import: no merge onto a contact the seat cannot edit; a seat's consent is a staff attestation")
  {
    const U_ISA = id("a", 8)
    const seed = () => fresh({ users: [
      { id: U_AG1, brokerage_id: BA, user_type: "agent", platform_role: null }, { id: U_AG2, brokerage_id: BA, user_type: "agent", platform_role: null },
      { id: U_OWN, brokerage_id: BA, user_type: "broker_owner", platform_role: null }, { id: U_ISA, brokerage_id: BA, user_type: "isa", platform_role: null },
    ] })
    const snap = (cid: string) => JSON.stringify(rows("contacts").find((c) => c.id === cid) ?? null)
    const contactWrites = (since: number) => (G.__T.mem as MemClient).writes.slice(since).filter((w) => w.table === "contacts" && (w.op === "update" || w.op === "insert") && w.matched !== 0)
    const agent1 = seat(U_AG1, "agent", BA, AG1)
    const staffCreate = async (ctx: any, over: Record<string, unknown>) => { G.__T.ctx = ctx; return quiet(() => contactsAct.createContact({ first_name: "Pat", last_name: "Quill", email: "pat.a2@example.test", tcpa_consent: true, preferred_channel: "phone", ...over })) }
    const isAttestation = (c: any) => !!c && c.tcpa_consent !== true && !c.tcpa_consent_date && c.preferred_channel !== "phone" && c.preferred_channel !== "sms"
      && /staff attestation/.test(String(c.notes ?? "")) && /NOT the person's consent/.test(String(c.notes ?? ""))

    // NEGATIVE · the reviewer's exact path: agent A staff-creates with agent B's contact's e-mail and consent ticked
    seed()
    const before = snap(C_A2), w0 = (G.__T.mem as MemClient).writes.length
    const r1 = await staffCreate(agent1, {})
    check("R2B-07 NEGATIVE — agent A's staff create onto agent B's contact (consent ticked) is WITHHELD, in words: already in the brokerage, on a record you cannot edit",
      (r1 as any)?.success === false && /already in the brokerage, on a record you cannot edit/.test(String((r1 as any)?.error)), r1)
    check("R2B-07 NEGATIVE — agent B's row is untouched (tcpa_consent, date, preferred_channel, every field) and the contacts WRITE COUNT is 0",
      snap(C_A2) === before && contactWrites(w0).length === 0, { writes: contactWrites(w0), before: JSON.parse(before), after: JSON.parse(snap(C_A2)) })
    check("R2B-07 NEGATIVE — nothing of the other contact is echoed back (no id, no name)", !JSON.stringify(r1).includes(C_A2) && !JSON.stringify(r1).includes(AG2), r1)

    // NEGATIVE · a genuinely NEW contact with consent ticked → created, tcpa_consent false, the attestation recorded and said
    seed()
    const r2 = await staffCreate(agent1, { first_name: "Una", last_name: "Novak", email: "una.novak@example.test" })
    const nc = rows("contacts").find((c) => c.email === "una.novak@example.test")
    check("R2B-07 NEGATIVE — staff create of a NEW contact with consent ticked: created, tcpa_consent FALSE, no consent date, no phone preference",
      (r2 as any)?.success === true && !!nc && nc.tcpa_consent !== true && !nc.tcpa_consent_date && nc.preferred_channel !== "phone", { r2: { success: (r2 as any)?.success, error: (r2 as any)?.error }, tcpa: nc?.tcpa_consent, date: nc?.tcpa_consent_date, pc: nc?.preferred_channel })
    check("R2B-07 the tick is recorded as a STAFF ATTESTATION (who, the door) and the door says so in words — never as the person's consent",
      isAttestation(nc) && new RegExp(`user ${U_AG1}`).test(String(nc?.notes ?? "")) && (r2 as any)?.consentRecordedAs === "staff_attestation" && /not the person's own consent/.test(String((r2 as any)?.consentNote ?? "")),
      { notes: nc?.notes, said: (r2 as any)?.consentNote })

    // POSITIVE · a staff create matching the agent's OWN contact still merges — with no consent upgrade
    seed()
    const r3 = await staffCreate(agent1, { email: "pat.a1@example.test" })
    const a1 = rows("contacts").find((c) => c.id === C_A1)
    check("R2B-07 POSITIVE — agent A's staff create matching their OWN contact merges (success, same contact) and carries no consent upgrade",
      (r3 as any)?.success === true && (r3 as any)?.contact?.id === C_A1 && a1?.tcpa_consent !== true && !a1?.tcpa_consent_date, { r3: { success: (r3 as any)?.success, error: (r3 as any)?.error, id: (r3 as any)?.contact?.id }, tcpa: a1?.tcpa_consent })

    // THE RULE IS A PROPERTY OF captureContact — a caller cannot opt out by supplying wording
    seed()
    const sc = await capture({ email: "staff.words@example.test", staffCreate: true, tcpa_consent: true, tcpa_consent_source: "manual", tcpa_consent_text: "Agent says they agreed", preferred_channel: "phone" })
    check("R2B-07 NEGATIVE — a STAFF capture that supplies its own source + wording is still an attestation (tcpa_consent false, no date, no phone preference)",
      isAttestation(contactById((sc as any)?.contactId)), { threw: threw(sc), row: contactById((sc as any)?.contactId) })
    const sm = await quiet(() => cap.captureContact({ brokerageId: BA, agentUserId: U_AG1, source: "website", first_name: "Mo", last_name: "Reach", email: "seat.reach@example.test", tcpa_consent: true, tcpa_consent_source: "import_attested:x", tcpa_consent_text: "[attested]" } as never,
      { client: G.__T.mem, mayMerge: async () => true, effects: { notify: async () => {}, welcome: async () => ({ state: "skipped" }), portalInvite: async () => ({ ok: true }) } } as never))
    check("R2B-07 NEGATIVE — a capture that brings a SEAT's write reach (mayMerge) is a seat's capture: its wording is not the person's evidence",
      isAttestation(contactById((sm as any)?.contactId)), { threw: threw(sm), row: contactById((sm as any)?.contactId) })

    // POSITIVE CONTROL · the public, person-facing doors still record consent with their evidence (create AND merge)
    seed()
    const pub = await capture({ email: "public.form@example.test", source: "website", tcpa_consent: true, tcpa_consent_source: "web_form:listing_landing", tcpa_consent_text: "I agree to receive calls and texts at the number provided.", tcpa_consent_ip: "203.0.113.7", preferred_channel: "phone" })
    const pr = contactById((pub as any)?.contactId)
    check("R2B-07 POSITIVE CONTROL — a public form with the person's evidence (source + wording) records consent: tcpa_consent true, a date, the source, the wording, the phone preference",
      !!pr && pr.tcpa_consent === true && !!pr.tcpa_consent_date && pr.tcpa_consent_source === "web_form:listing_landing" && /I agree/.test(String(pr.tcpa_consent_text)) && pr.preferred_channel === "phone" && !/staff attestation/.test(String(pr.notes ?? "")),
      { threw: threw(pub), row: pr })
    const pubMerge = await capture({ first_name: "Pat", last_name: "Quill", email: "pat.a2@example.test", source: "voice_inbound", tcpa_consent: true, tcpa_consent_source: "voice_inbound:caller_stated", tcpa_consent_text: "Caller asked to be called back at this number." })
    const prm = contactById(C_A2)
    check("R2B-07 POSITIVE CONTROL — the person's own inbound call MERGES their consent onto their existing contact (a public door brings no seat reach)",
      (pubMerge as any)?.action === "merged" && prm?.tcpa_consent === true && !!prm?.tcpa_consent_date, { threw: threw(pubMerge), r: pubMerge, tcpa: prm?.tcpa_consent })

    // THE LEAD-APPLICATION PATH · app/actions/lead-management.ts importLeads → serviceImportLeads (door gate: requireLeadDesk)
    seed()
    const isa = seat(U_ISA, "isa", BA)
    const imp2 = async (ctx: any, leads: any[]) => { G.__T.ctx = ctx; return quiet(() => lmAct.importLeads(leads)) }
    const lb = snap(C_A2), lw0 = (G.__T.mem as MemClient).writes.length
    const l1 = await imp2(isa, [{ first_name: "Pat", last_name: "Quill", email: "pat.a2@example.test", tcpa_consent: true, tcpa_consent_text: "They said yes" }])
    check("R2B-07 NEGATIVE — the lead desk's upload of an attested row matching a contact the seat cannot edit is WITHHELD: that row untouched, 0 contact writes, counted",
      (l1 as any)?.success === true && snap(C_A2) === lb && contactWrites(lw0).length === 0 && (l1 as any)?.alreadyInBrokerage === 1 && (l1 as any)?.deduped === 0 && !JSON.stringify(l1).includes(C_A2),
      { l1, writes: contactWrites(lw0), after: JSON.parse(snap(C_A2)) })
    const l2 = await imp2(isa, [{ first_name: "Ivy", last_name: "Lane", email: "ivy.lane@example.test", tcpa_consent: true, tcpa_consent_text: "They said yes" }])
    const ivy = rows("contacts").find((c) => c.email === "ivy.lane@example.test")
    check("R2B-07 NEGATIVE — an uploaded lead row's `tcpa_consent: true` (with the file's own wording) creates the contact UNCONSENTED and records a staff attestation",
      (l2 as any)?.imported === 1 && isAttestation(ivy) && !ivy?.tcpa_consent_text, { l2, row: ivy && { tcpa: ivy.tcpa_consent, date: ivy.tcpa_consent_date, text: ivy.tcpa_consent_text, notes: ivy.notes } })
    const ownerSeat = seat(U_OWN, "broker_owner", BA)
    const l3 = await imp2(ownerSeat, [{ first_name: "Pat", last_name: "Quill", email: "pat.a2@example.test", tcpa_consent: true }])
    check("R2B-07 POSITIVE — the broker owner (write reach over every contact) merges the same row — and it still carries no consent upgrade",
      (l3 as any)?.deduped === 1 && (l3 as any)?.alreadyInBrokerage === 0 && rows("contacts").find((c) => c.id === C_A2)?.tcpa_consent !== true, { l3, tcpa: rows("contacts").find((c) => c.id === C_A2)?.tcpa_consent })
    G.__T.ctx = seat(U_AG1, "agent", BA, AG1)
    const l4 = await quiet(() => lmAct.importLeads([{ first_name: "No", last_name: "Desk", email: "no.desk@example.test" }]))
    check("R2B-07 the lead-import door's gate holds: a plain agent seat (not the lead desk) is refused and nothing is written", (l4 as any)?.success === false && !rows("contacts").some((c) => c.email === "no.desk@example.test"), l4)

    // SOURCE PIN · seat callers never pass consent wording of their own (stripped of comments and strings — a tombstone is not a call)
    const passesWording = (src: string) => /\btcpa_consent_text\s*:/.test(src)
    for (const f of ["lib/kernel/crm.ts", "lib/application/lead-application-service.ts", "app/actions/lead-import/import-actions.ts"]) {
      check(`R2B-07 NEGATIVE — ${f} (a seat-driven capture) passes no tcpa_consent_text of its own`, !passesWording(blankStrings(stripComments(raw(f)))))
    }
    check("R2B-07 POSITIVE CONTROL — the wording finder sees the old lead-import shape", passesWording(`tcpa_consent: attested,\n        tcpa_consent_text: attested ? (attestedText || "x") : null,`))
  }

  // ── T22 + service-client caller · no cross-tenant enrichment or spend; an unsupported caller is refused ──────────────────
  section("T22 — no cross-tenant enrichment or spend; the enrichment door refuses an unsupported caller (owner canary 22)")
  {
    fresh()
    const cross = await quiet(() => cec.queueContactEnrichment({ contactId: C_B1, brokerageId: BA, triggerType: "contact_captured", supabase: G.__T.mem, inlineDrain: false }))
    check("T22 the queue writer refuses another tenant's contact (not_found, no row) — a pin, green at base", (cross as any)?.reason === "not_found" && rows("lead_enrichment_queue").length === 0, cross)

    const door = (ctx: any, cid: string, opts: Record<string, unknown> = {}) => { G.__T.ctx = ctx; G.__T.purchases = []; return quiet(() => enrAct.enrichContact(cid, opts)) }
    const xt = await door(seat(U_AG1, "agent", BA, AG1), C_B1)
    check("T22 NEGATIVE — enrichContact on ANOTHER TENANT's contact is refused and buys NOTHING", (xt as any)?.success === false && G.__T.purchases.length === 0, { r: xt, bought: G.__T.purchases })
    const ven = await door(seat(U_VEN, "vendor", BA), C_A1)
    check("T22 NEGATIVE — a VENDOR seat (an unsupported caller of the service client) is refused and buys nothing", (ven as any)?.success === false && G.__T.purchases.length === 0, { r: ven, bought: G.__T.purchases })
    const con = await door(seat(U_CON, "contact", BA), C_A1)
    check("T22 NEGATIVE — a CONTACT-PORTAL seat is refused and buys nothing", (con as any)?.success === false && G.__T.purchases.length === 0, { r: con, bought: G.__T.purchases })
    const other = await door(seat(U_AG2, "agent", BA, AG2), C_A1)
    check("T22 NEGATIVE — an agent enriching a COLLEAGUE's contact is refused and buys nothing", (other as any)?.success === false && G.__T.purchases.length === 0, { r: other, bought: G.__T.purchases })
    const forced = await door(seat(U_AG1, "agent", BA, AG1), C_A1, { forceRefresh: true })
    check("T22 NEGATIVE — an agent's body-supplied forceRefresh is NOT honoured (no re-purchase of a held record)", (forced as any)?.success === true && G.__T.purchases.length === 1 && G.__T.purchases[0].forceRefresh !== true, { r: forced, bought: G.__T.purchases })
    const own = await door(seat(U_AG1, "agent", BA, AG1), C_A1)
    check("T22 POSITIVE CONTROL — the owning agent enriches their own contact: exactly one SIMULATED purchase, in their tenant", (own as any)?.success === true && G.__T.purchases.length === 1 && G.__T.purchases[0].brokerageId === BA && G.__T.purchases[0].contactId === C_A1, { r: own, bought: G.__T.purchases })
    G.__T.ctx = seat(U_AG1, "agent", BA, AG1); G.__T.purchases = []
    const batch = await quiet(() => enrAct.enrichContactsBatch([C_A1, C_A2, C_B1]))
    check("T22 NEGATIVE — the batch door buys only the caller's own contact (colleague's and other tenant's fail, unbought)", (batch as any)?.failed === 2 && G.__T.purchases.length === 1 && G.__T.purchases[0].contactId === C_A1, { r: batch, bought: G.__T.purchases.map((p: any) => p.contactId) })
  }

  // ── Do-6 · identity classes: the assigned agent is an agents.id resolved through agents.user_id ──────────────────────────
  section("T-ID — contacts.agent_id is an agents.id, resolved through agents.user_id (Do-6 — a pin, green at base)")
  {
    // agent 2's agents row carries agent 1's USERS.ID as its own id — the same string in the other class.
    fresh({ agents: [
      { id: AG1, user_id: U_AG1, brokerage_id: BA, is_active: true, status: "active", created_at: T0, team_id: null, location_id: null },
      { id: AG_SAMESTR, user_id: U_AG2, brokerage_id: BA, is_active: true, status: "active", created_at: T0, team_id: null, location_id: null },
    ] })
    const r = await capture({ agentUserId: U_AG1, contact_type: "buyer", email: "class.one@example.test", skipAutoAssign: true })
    const row = contactById((r as any)?.contactId)
    check("T-ID NEGATIVE CANARY — agent 1's users.id is NOT read as an agents.id (it would name agent 2's row)", !!row && row.agent_id !== AG_SAMESTR, { threw: threw(r), agent_id: row?.agent_id })
    check("T-ID POSITIVE — it resolves through agents.user_id to agent 1's agents.id", row?.agent_id === AG1, row?.agent_id)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_T_PASS" : `WAVE159_T_FAIL\n  ${fails.join("\n  ")}`)
  console.log(`\nBLIND SPOTS
  - SIMULATED: in-memory database (no row security, no CHECK, no FK, no trigger); the paid enrichment call at the session door is a
    counter; the send rail is a counter. The live CHECK still admits eight contact types until m1361 (OWNER SQL, NOT APPLIED).
  - T18 and T-ID and the T22 queue-writer case are PINS: they were already true at base (see the report); they guard regressions.
  - The social-DM webhooks (twitter / meta-dm / linkedin) create a "Social Lead" stub with no identifier; the queue writer refuses
    such a stub (no_identifier), so they are not wired here. WhatsApp (phone-bearing) was already wired.
  - The Lead Desk door (lane 159A0b) is not driven here.
  - R-06: the paid legs are SIMULATED at runVersiumContactLeg (the active provider); the real Versium leg's own replay guard (egress
    idempotency + the 180-day receipt) is not exercised here.
  - R-06 round 2 CLOSED here: charge-then-throw (T20-F1/F2: reservation before the paid leg, charge recorded per leg, catch keeps the
    cost and raises a high-severity exception), the paid-egress receipts read as spend (T20-F3, the real runPaidEgress), the contact
    side's ONE entry (T21: the capture's direct enqueue is removed; reactor-held → contact created, the nightly net lists it), and
    enrichLead's manual re-buy DRIVEN through the real session door (T-MAN).
  - R-06 round 3 CLOSED here: the reactor's contact branch receipt (R3-1), the Versium contact receipt linked to its subject and queue
    row (R3-2, the REAL runVersiumContactLeg + real runPaidEgress, the Versium HTTP call a counted simulation), and the direct door's
    reserve → settle on the action ledger (R3-3). NOT DRIVEN: R3-2 calls the leg with the drain's request shape (pinned in source)
    rather than through the drain, whose leg stays simulated for the T20 cases; the ZenRows leg's charge on the direct door is its
    estimate ($0.06), not a provider-reported figure.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_T_FAIL`); process.exit(1) })
