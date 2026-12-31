#!/usr/bin/env tsx
/**
 * WAVE 159 · ROUND QZ · LANE QM1 — LEAD COUNTS AND THE LEAD → CONTACT CONVERSION (gates QZ09, QZ10).
 *
 *   QZ09  Lead counts are platform / brokerage only. No agent lead KPI: the agent dashboard's "New Leads Today" tile and the
 *         agent brief's lead labels become honest CONTACT counts; a converted lead is counted ONCE, as the contact it became;
 *         the assignment capacity read counts only ACTIVE, NOT-YET-CONVERTED leads; the agent's own numbers are the SESSION's.
 *   QZ10  ONE lead↔contact field dictionary (every column of both tables in exactly one bucket; a person fact on one side only is
 *         pending in a named owner packet) and ONE conversion: the lead desk's manual door converts through the survivor
 *         (lib/contact-promotion/contact-creator.ts createContactFromLead) — both phones line to line, provenance and the
 *         lead's own consent evidence carried, NO consent created, the old lead inactive, duplicate retry and a concurrent
 *         converter safe (one contact per lead).
 *         Integrator follow-up: (1) a lead whose person is ALREADY an active contact of the brokerage (the dedupe's named record,
 *         the same email, the same number on either line) is LINKED to that record — no second row, only empty fields filled,
 *         every stop kept or made stricter, no consent adopted, never across tenants, atomic (a refused fill undoes the link) and
 *         retry / race safe; (2) LAW 5 — every conversion is one agent_action_ledger row (who, why, which lead, what happened);
 *         (3) consent at send — a text or a call to the contact's SECOND line reads that line's own opt-out and do-not-call
 *         (lib/kernel/compliance/check-suppression.ts, the one gate the text and call doors share), failing closed.
 *
 * Every product door is driven over the in-memory client (scripts/in-memory-supabase.ts) and its state read back: the
 * lead-desk server action (app/actions/lead-lifecycle.ts convertLeadToContact → lib/kernel/crm.ts → the survivor → the
 * history carry → the deactivation), the survivor itself, the agent stats action (app/actions/agents.ts getAgentStats), the
 * capacity read (lib/lead-assignment/capacity-pick.ts capacityFor), the lead desk counts (app/actions/leads.ts getLeadStats)
 * and the agent radar component (rendered to static markup). Only leaf side effects are recorded stubs (the welcome, the
 * audience push, kernel events, the CRM sync, the enrichment queue, the person-identity layer, the lead-cost lookup).
 *
 * RED AT BASE: W159QM1_ROOT=<tree> loads every product module from that tree (the guard itself always runs from this tree).
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qm1-guard.ts
 *       (package.json: npm run test:wave159-qm1)
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { executable, firstLine, stagedSqlAdmitted, stagedState, type StagedState } from "./packet-register"

const ROOT = process.env.W159QM1_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
const REAL = { error: console.error, warn: console.warn, log: console.log }
const out = (...a: unknown[]) => REAL.log(...a)
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; out(`  ✓ ${name}`) }
  else { failed++; fails.push(name); out(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => out(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
let quietDepth = 0
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  if (quietDepth++ === 0) { console.error = () => {}; console.warn = () => {}; console.log = () => {} }
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { if (--quietDepth === 0) { console.error = REAL.error; console.warn = REAL.warn; console.log = REAL.log } }
}
const threw = (r: unknown): string | null => (r && typeof r === "object" && "__threw" in (r as Row) ? String((r as Row).__threw) : null)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QM1 = { mem: null as MemClient | null, session: null as unknown, events: [] as Row[], welcomes: 0, audience: 0, plans: 0, refuseEmailMatch: false }

/** The in-memory client, plus `{ count: "exact" }` (the fake does not count): a counted read returns its row count. */
function wrapBuilder(inner: any, table = ""): any {
  let want: null | "write" | "head" | "rows" = null
  let cur = inner
  // A REFUSED match read (fail-closed proof): a contacts read that asks by email answers a permission refusal, every other read
  // and write of the table still works — the in-memory client's own `refuse` takes the whole table, which this proof cannot use.
  let refusedRead = false
  const p: any = new Proxy({}, {
    get(_o, k) {
      if (k === "then") {
        return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
          if (refusedRead) return Promise.resolve(res({ data: null, error: { message: "permission denied for table contacts (fixture: the match read)", code: "42501" } }))
          if (want === "write") return cur.select("id").then((r: Row) => res({ data: null, error: r.error ?? null, count: r.error ? null : (Array.isArray(r.data) ? r.data.length : 0) }), rej)
          if (want === "head" || want === "rows") return cur.then((r: Row) => res({ data: want === "head" ? null : r.data, error: r.error ?? null, count: r.error ? null : (Array.isArray(r.data) ? r.data.length : 0) }), rej)
          return cur.then(res, rej)
        }
      }
      return (...args: any[]) => {
        if (k === "ilike" && table === "contacts" && G.__QM1.refuseEmailMatch) refusedRead = true
        if ((k === "update" || k === "delete") && args[args.length - 1]?.count === "exact") { want = "write"; cur = k === "update" ? cur.update(args[0]) : cur.delete(); return p }
        if (k === "select" && args[1]?.count === "exact") { want = args[1].head ? "head" : "rows"; cur = cur.select(args[0]); return p }
        const r = cur[k](...args)
        if (k === "maybeSingle" || k === "single") return r
        cur = r
        return p
      }
    },
  })
  return p
}
G.__QM1.db = () => {
  const m = G.__QM1.mem as MemClient
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => wrapBuilder(t.from(tb), tb) : t[k]) })
}
const S = "globalThis.__QM1"
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [join("app", rel), rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const ACTING = aliasPath("lib/platform/acting-context")
const SESSION_CTX = `export async function getAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.session ? { id: ${S}.session.userId } : null }, error: null }) }, from: (t) => ${S}.db().from(t), rpc: async () => ({ data: null, error: { message: "no rpc in the fixture" } }) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-qm1-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_cache(f){ return f }",
  "@/lib/ai/models": `export async function generateTextRouted(){ return { text: "fixture" } }`,
  "@/lib/identity/get-agent-context": SESSION_CTX,
  "@/lib/identity": `${SESSION_CTX}${ACTING ? `; export { resolveWriteContext, resolveActingContext, READ_ONLY_ACTING_ERROR } from ${JSON.stringify(pathToFileURL(ACTING).href)}` : ""}`,
  // Leaf side effects — RECORDED, never sent. The conversion itself (survivor, carry, deactivation) is real.
  "@/lib/kernel/write-sentinel": `export async function sentinelWrite(_svc, p){ try { return await p } catch (e) { return { data: null, error: { message: String(e) } } } } export async function recordBestEffortLoss(){}`,
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/kernel/emit": `export async function emitKernelEvent(e){ ${S}.events.push(e); return { ok: true } } export function asWriteResult(){ return { data: null, error: null } }`,
  "@/lib/audiences/audience-sync": `export async function onLeadConvertedForAudience(){ ${S}.audience++ }`,
  "@/lib/contact-promotion/conversion-welcome": `export async function deliverConversionWelcome(){ ${S}.welcomes++; return { warnings: [], portalGranted: false, videoReason: "fixture", timing: "fixture", emailState: null, timingReason: "fixture" } }`,
  "@/lib/crm/sync": "export async function syncContactToCRM(){ return { success: true } }",
  "@/lib/agent-orchestration/action-plan-generator": `export async function generateAgentActionPlan(){ ${S}.plans++; return { ok: false, reason: "fixture" } } export async function persistAgentActionPlan(){ return { written: 0, warnings: [] } }`,
  "@/lib/enrichment/contact-enrichment-core": "export async function queueContactEnrichment(){ return { queued: false } }",
  "@/lib/kernel/person-identity": `export async function resolvePerson(){ return { ok: false, reason: "no_identity_anchor" } } export async function linkPersonEvidence(){ return { ok: true } } export async function markPersonConverted(){ return { ok: true } } export async function resolveSurvivorPerson(){ return { ok: false, reason: "fixture" } }`,
}
const SUFFIX_STUBS: Record<string, string> = {
  // The promotion door imports the welcome by a RELATIVE path ("./conversion-welcome"), which the alias stub above never sees.
  "/lib/contact-promotion/conversion-welcome.ts": STUBS["@/lib/contact-promotion/conversion-welcome"],
  "/lib/contact-promotion/acquisition-cost.ts": "export async function resolveLeadAcquisitionCost(){ return { acquisitionCost: null, warnings: [] } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    // Through the NEXT resolver (tsx), so a .tsx alias target is transformed like any other module, not handed to Node raw.
    const r = a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
    for (const [suffix, code] of Object.entries(SUFFIX_STUBS)) if (String(r?.url ?? "").endsWith(suffix)) return { url: dataUrl(code), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const rows = (t: string): Row[] => ((G.__QM1.mem as MemClient).tables[t] ?? []) as Row[]
const db = () => G.__QM1.db()

// ── fixed ids (uuid-shaped, hex only) ───────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1)
const U_ADM = id("a", 1), U_SALLY = id("a", 2), U_BETTY = id("a", 3)
const AG_SALLY = id("c", 1), AG_BETTY = id("c", 2)
let seq = 0
const nextLead = () => id("f", ++seq)
const nowIso = () => new Date().toISOString()
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

function world(o: { leads?: Row[]; contacts?: Row[]; memOpts?: Parameters<typeof memSupabase>[1] } = {}): MemClient {
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "brokerage", billing_metadata: {} }],
    users: [
      { id: U_ADM, brokerage_id: BA, user_type: "broker", platform_role: null, team_id: null, location_id: null, first_name: "Avery", last_name: "Admin" },
      { id: U_SALLY, brokerage_id: BA, user_type: "agent", platform_role: null, team_id: null, location_id: null, first_name: "Sally", last_name: "May" },
      { id: U_BETTY, brokerage_id: BA, user_type: "agent", platform_role: null, team_id: null, location_id: null, first_name: "Betty", last_name: "White" },
    ],
    agents: [
      { id: AG_SALLY, user_id: U_SALLY, brokerage_id: BA, team_id: null, location_id: null, is_active: true },
      { id: AG_BETTY, user_id: U_BETTY, brokerage_id: BA, team_id: null, location_id: null, is_active: true },
    ],
    leads: o.leads ?? [], contacts: o.contacts ?? [], portal_contact_invites: [], lifecycle_events: [], sequence_enrollments: [],
    agent_client_messages: [], transactions: [], tasks: [], showings: [], agent_retention_scores: [], teams: [], team_members: [],
    organization_members: [], brokerage_settings: [],
  }, { uuidIds: true, ...(o.memOpts ?? {}) })
  G.__QM1.mem = m
  G.__QM1.events = []; G.__QM1.welcomes = 0; G.__QM1.audience = 0; G.__QM1.plans = 0; G.__QM1.refuseEmailMatch = false
  return m
}
const lead = (over: Row = {}): Row => ({
  id: nextLead(), brokerage_id: BA, agent_id: AG_SALLY, lead_stage: "qualified", lifecycle_state: "consented", is_active: true, ai_isa_owner: true,
  contact_id: null, first_name: "Pat", last_name: "Person", email: "pat.person@example.test", phone: "8505550101", phone_secondary: "8505550199",
  lead_type: "seller", motivation_type: "selling", source: "web", source_family: "acquisition", source_channel: "digital", source_subtype: "landing_page",
  address: "12 Gulf Breeze Way", city: "Pensacola", state: "FL", zip_code: "32501", mailing_address: "PO Box 9", mailing_city: "Pensacola",
  mailing_state: "FL", mailing_zip: "32502", tcpa_consent: false, tcpa_consent_at: null, tcpa_consent_ip: null, tcpa_consent_source: null,
  tcpa_consent_text: null, tcpa_consent_user_agent: null, dnc_status: true, call_stop_flag: false, email_opt_out: false, sms_opt_out: true,
  phone_opt_out: false, opt_out_channels: ["sms"], opt_out_reason: "asked by text", opt_out_source: "inbound_stop", notes: "ISA: wants to list in spring.",
  lead_score: 72, lead_temperature: "warm", timeline: "3-6_months", ...over,
})
function seat(userId: string, userType: string, agentId: string | null = null) {
  G.__QM1.session = { userId, agentId, brokerageId: BA, teamId: null, userType, role: userType, isAuthenticated: true }
}
const contactsOf = (leadId: string) => rows("contacts").filter((c) => typeof c.notes === "string" && c.notes.startsWith(`Promoted from lead ${leadId}`))
const leadRow = (leadId: string) => rows("leads").find((l) => l.id === leadId) ?? {}

out(`wave159-qm1-guard — ROOT ${AT_BASE ? `${ROOT} (BASE)` : "(this tree)"}`)
let verdictPrinted = false
process.on("exit", (code) => { if (!verdictPrinted) { REAL.log(`\nFAILED: the run ended before its verdict (exit ${code})\n\n${passed} passed, ${failed + 1} failed\nWAVE159_QM1_FAIL\nBLIND SPOTS: the run did not finish, so every check after the last one printed is unmeasured.`); process.exitCode = 1 } })

// ── modules (from ROOT) ─────────────────────────────────────────────────────────────────────────────────────────────────────
const cc = await load("lib/contact-promotion/contact-creator.ts")
const ll = await load("app/actions/lead-lifecycle.ts")
const ag = await load("app/actions/agents.ts")
const cap = await load("lib/lead-assignment/capacity-pick.ts")
const la = await load("app/actions/leads.ts")
const radar = await load("app/dashboard/agent/components/agent-operating-radar.tsx")
const hot = await load("app/dashboard/agent/components/agent-hot-leads-panel.tsx")
const sup = await load("lib/kernel/compliance/check-suppression.ts")
const gates = await load("lib/voice/outbound-call-gates.ts")
check("the doors load: the survivor converter, the lead-desk action, the agent stats action, the capacity read, the lead desk counts, the radar, the hot panel, the suppression gate, the pre-dial gates",
  !cc.__err && !ll.__err && !ag.__err && !cap.__err && !la.__err && !radar.__err && !hot.__err && !sup.__err && !gates.__err,
  { cc: cc.__err, ll: ll.__err, ag: ag.__err, cap: cap.__err, la: la.__err, radar: radar.__err, hot: hot.__err, sup: sup.__err, gates: gates.__err })

const DICT = cc.LEAD_CONTACT_FIELD_DICTIONARY as any
const L_COLS = SCHEMA_SNAPSHOT.leads ?? []
const C_COLS = SCHEMA_SNAPSHOT.contacts ?? []

/** The state of a pending fact's owner packet, read through packet-register's ONE reader of a staged head (CLAUDE.md §2: never a
 *  pin to the NOT APPLIED waypoint). null = no such file, or a head that is neither admitted form. */
function packetHead(packet: string): StagedState | null {
  const dir = join(ROOT, "supabase/migrations")
  const f = existsSync(dir) ? readdirSync(dir).find((x) => x.startsWith(`${packet}-`) && x.endsWith(".sql")) : undefined
  return f ? stagedState(readFileSync(join(dir, f), "utf8")) : null
}

/** THE PARTITION RULE, as one function: every column of each table in exactly one bucket, shared means both, pending means one
 *  side BEFORE its packet runs and both sides once the packet is stamped applied (two states, each with its own truth — the
 *  regenerated scripts/schema-snapshot.ts must then show the missing side, and must not show it while the packet is unapplied). */
function partition(d: any): string[] {
  if (!d || typeof d !== "object") return ["no dictionary is exported"]
  const L = new Set(L_COLS), C = new Set(C_COLS)
  const shared = Object.keys(d.shared ?? {}), pending = Object.entries(d.pending ?? {}) as Array<[string, any]>
  const leadBuckets = new Map<string, string[]>(), contactBuckets = new Map<string, string[]>()
  const put = (m: Map<string, string[]>, c: string, b: string) => m.set(c, [...(m.get(c) ?? []), b])
  for (const c of shared) { put(leadBuckets, c, "shared"); put(contactBuckets, c, "shared") }
  for (const [c, p] of pending) {
    put(p.missing === "contacts" ? leadBuckets : contactBuckets, c, `pending(${p.packet})`)
    if (packetHead(p.packet) === "stamped") put(p.missing === "contacts" ? contactBuckets : leadBuckets, c, `pending(${p.packet}, applied)`)
  }
  for (const c of Object.keys(d.mapped ?? {})) put(leadBuckets, c, "mapped")
  for (const c of d.leadOnly ?? []) put(leadBuckets, c, "leadOnly")
  for (const c of Object.keys(d.setOnContact ?? {})) put(contactBuckets, c, "setOnContact")
  for (const c of d.derivedFromEnrichment ?? []) put(contactBuckets, c, "derivedFromEnrichment")
  for (const c of d.contactOnly ?? []) put(contactBuckets, c, "contactOnly")
  const problems: string[] = []
  for (const c of L) if ((leadBuckets.get(c) ?? []).length !== 1) problems.push(`leads.${c} in ${(leadBuckets.get(c) ?? []).length} buckets`)
  for (const c of C) if ((contactBuckets.get(c) ?? []).length !== 1) problems.push(`contacts.${c} in ${(contactBuckets.get(c) ?? []).length} buckets`)
  for (const c of leadBuckets.keys()) if (!L.has(c)) problems.push(`leads.${c} is named but is not a leads column`)
  for (const c of contactBuckets.keys()) if (!C.has(c)) problems.push(`contacts.${c} is named but is not a contacts column`)
  for (const c of shared) if (!L.has(c) || !C.has(c)) problems.push(`${c} is "shared" but missing on ${!L.has(c) ? "leads" : "contacts"}`)
  for (const [c, p] of pending) {
    const present = p.missing === "contacts" ? L : C, absent = p.missing === "contacts" ? C : L
    if (!present.has(c)) problems.push(`${c} is pending but not on ${p.missing === "contacts" ? "leads" : "contacts"} either`)
    const state = packetHead(p.packet)
    if (state === "stamped" && !absent.has(c)) problems.push(`${c}: ${p.packet} is stamped APPLIED but ${p.missing}.${c} is not in the regenerated scripts/schema-snapshot.ts`)
    if (state !== "stamped" && absent.has(c)) problems.push(`${c} is pending but already on ${p.missing} while ${p.packet} is not stamped applied (a column no applied packet explains)`)
  }
  for (const [lc, cc2] of Object.entries(d.mapped ?? {}) as Array<[string, string]>) if (!C.has(cc2)) problems.push(`mapped ${lc} → ${cc2}: no such contacts column`)
  return problems
}
/** Every pending column is created by its named packet: a staged file whose head is admitted (the NOT APPLIED header, or the
 *  owner's stamp once applied — stagedSqlAdmitted, never a pin to one waypoint), naming the column on the missing table. */
function pendingPackets(d: any): string[] {
  const problems: string[] = []
  const dir = join(ROOT, "supabase/migrations")
  const files = existsSync(dir) ? readdirSync(dir) : []
  for (const [c, p] of Object.entries(d?.pending ?? {}) as Array<[string, any]>) {
    const f = files.find((x) => x.startsWith(`${p.packet}-`) && x.endsWith(".sql"))
    if (!f) { problems.push(`${c}: packet ${p.packet} has no file`); continue }
    const sql = readFileSync(join(dir, f), "utf8")
    if (!stagedSqlAdmitted(sql)) problems.push(`${f}: first line is neither the NOT APPLIED header nor the owner's stamp — "${firstLine(sql).slice(0, 60)}"`)
    const code = executable(sql)
    if (!new RegExp(`public\\.${p.missing}\\b`).test(code) || !new RegExp(`\\b${c}\\b`).test(code)) problems.push(`${f} does not add ${p.missing}.${c}`)
  }
  return problems
}

// ═══ QZ10 · THE DICTIONARY ═══════════════════════════════════════════════════════════════════════════════════════════════════
section("QZ10 · one lead↔contact field dictionary — every column of both tables in exactly one bucket")
{
  const problems = partition(DICT)
  check(`QZ10 POSITIVE — the dictionary places every one of ${L_COLS.length} leads columns and ${C_COLS.length} contacts columns in exactly one bucket (scripts/schema-snapshot.ts)`,
    problems.length === 0, problems.slice(0, 12))
  const pp = DICT ? pendingPackets(DICT) : ["no dictionary is exported"]
  const pend = Object.keys(DICT?.pending ?? {})
  check(`QZ10 POSITIVE — every person fact that was on one side only (${pend.length}) is pending under the admitted owner packet that adds the missing side (NOT APPLIED with that side absent, or stamped APPLIED with it in the regenerated cache)`,
    pend.length > 0 && pp.length === 0, pp.slice(0, 10))
  if (DICT) {
    const shared = Object.keys(DICT.shared ?? {})
    const leadOnlyPersonFacts = ["tcpa_consent_user_agent", "utm_source", "source_page_url"]
    out(`  · field-diff report: ${shared.length} shared · ${pend.length} pending (${[...new Set(Object.values(DICT.pending).map((p: any) => p.packet))].join(", ")}) · ` +
      `${Object.keys(DICT.mapped ?? {}).length} mapped · ${(DICT.leadOnly ?? []).length} lead pipeline state · ${Object.keys(DICT.setOnContact ?? {}).length} set at conversion · ` +
      `${(DICT.derivedFromEnrichment ?? []).length} derived from the enrichment profile · ${(DICT.contactOnly ?? []).length} client-relationship state`)
    check("QZ10 NEGATIVE — no person fact is filed as one-sided state: the consent device and the campaign tags are pending or shared, never lead-only",
      leadOnlyPersonFacts.every((c) => (DICT.pending?.[c] || DICT.shared?.[c]) && !(DICT.leadOnly ?? []).includes(c)),
      leadOnlyPersonFacts.filter((c) => !(DICT.pending?.[c] || DICT.shared?.[c]) || (DICT.leadOnly ?? []).includes(c)))
  } else check("QZ10 NEGATIVE — no person fact is filed as one-sided state: the consent device and the campaign tags are pending or shared, never lead-only", false, "no dictionary")
  // POSITIVE CONTROL (§2): the same rule finds a dropped column, a doubled column and a pending column whose packet is missing.
  const d0 = DICT ?? { shared: {}, pending: {}, mapped: {}, leadOnly: [], setOnContact: {}, derivedFromEnrichment: [], contactOnly: [] }
  const dropped = { ...d0, leadOnly: (d0.leadOnly ?? []).filter((c: string) => c !== "is_active") }
  const doubled = { ...d0, contactOnly: [...(d0.contactOnly ?? []), "phone_type", "phone_type"] }
  const orphanPending = { ...d0, pending: { ...(d0.pending ?? {}), utm_source: { missing: "contacts", packet: "m9999", group: "source" } } }
  check("POSITIVE CONTROL: the partition rule names a dropped column and a doubled one; the packet rule names a pending column with no packet",
    partition(dropped).some((p) => p.startsWith("leads.is_active")) && partition(doubled).some((p) => p.startsWith("contacts.phone_type")) &&
      pendingPackets(orphanPending).some((p) => p.includes("m9999")))
  // POSITIVE CONTROL for the two states (round QZ, 2026-12-16): a fact filed under a STAMPED packet whose missing side the
  // regenerated cache does not show is named, and a fact filed under an UNAPPLIED packet whose missing side the cache already
  // shows is named. Each control picks its column from the cache, so neither is a restated literal.
  const stampedPk = Object.values(d0.pending ?? {}).map((p: any) => p.packet).find((pk: string) => packetHead(pk) === "stamped")
  const unappliedPk = (existsSync(join(ROOT, "supabase/migrations")) ? readdirSync(join(ROOT, "supabase/migrations")) : [])
    .filter((f) => /^m\d+-.*\.sql$/.test(f)).map((f) => f.split("-")[0]).find((pk) => packetHead(pk) === "unapplied")
  const contactOnlyCol = C_COLS.find((c) => !L_COLS.includes(c) && !(d0.pending ?? {})[c])
  const bothCol = Object.keys(d0.shared ?? {}).find((c) => L_COLS.includes(c) && C_COLS.includes(c))
  const strip = (dd: any, c: string) => ({ ...dd, contactOnly: (dd.contactOnly ?? []).filter((x: string) => x !== c), shared: Object.fromEntries(Object.entries(dd.shared ?? {}).filter(([k]) => k !== c)) })
  const stampedButAbsent = contactOnlyCol && stampedPk ? partition({ ...strip(d0, contactOnlyCol), pending: { ...(d0.pending ?? {}), [contactOnlyCol]: { missing: "leads", packet: stampedPk, group: "control" } } }) : []
  const unappliedButPresent = bothCol && unappliedPk ? partition({ ...strip(d0, bothCol), pending: { ...(d0.pending ?? {}), [bothCol]: { missing: "contacts", packet: unappliedPk, group: "control" } } }) : []
  check("POSITIVE CONTROL (two states): a stamped packet whose side the cache lacks is named, and an unapplied packet whose side the cache already has is named",
    !!stampedPk && !!unappliedPk && stampedButAbsent.some((p) => p.includes("is stamped APPLIED but")) && unappliedButPresent.some((p) => p.includes("is not stamped applied")),
    { stampedPk, unappliedPk, contactOnlyCol, bothCol, stampedButAbsent: stampedButAbsent.slice(0, 2), unappliedButPresent: unappliedButPresent.slice(0, 2) })
}

// ═══ QZ10 · THE SURVIVOR ═══════════════════════════════════════════════════════════════════════════════════════════════════
section("QZ10 · the survivor converter — both lines carry, consent evidence carries whole, a missing column is named")
const create = cc.createContactFromLead as ((s: any, d: any) => Promise<any>) | undefined
{
  // Post-packet shape (m1505–m1508 applied): the lead row holds each line's facts, with DIFFERENT values per line.
  const L = lead({
    phone_type: "mobile", phone_status: "valid", phone_verified: true, phone_validated_at: daysAgo(2), phone_verification_date: daysAgo(2),
    dnc_verified_at: daysAgo(3), phone_secondary_type: "landline", phone_secondary_status: "unknown", phone_secondary_verified: false,
    phone_secondary_dnc_status: true, phone_secondary_opt_out: true, dnc_status: false,
    tcpa_consent: true, tcpa_consent_at: daysAgo(5), tcpa_consent_ip: "203.0.113.7", tcpa_consent_source: "web_form", tcpa_consent_text: "I agree to be contacted.",
    tcpa_consent_user_agent: "Mozilla/5.0 (fixture)", source_origin: "brokerage", source_page_url: "https://example.test/sell", utm_source: "facebook",
    utm_medium: "paid_social", utm_campaign: "spring_sellers", preferred_name: "Pat", preferred_language: "es", preferred_contact_time: "evenings",
    time_zone: "America/Chicago", email_verification_date: daysAgo(4),
  })
  world({ leads: [L] })
  const r: any = create ? await quiet(() => create(db(), { leadId: L.id, lead: L, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "no createContactFromLead" }
  const c = contactsOf(L.id)[0] ?? {}
  check("QZ10 POSITIVE — both lines carry: each telephone fact lands on ITS line (primary mobile / valid / verified; secondary landline / do-not-call / opted out), the person-level DNC unchanged",
    c.phone === L.phone && c.phone_secondary === L.phone_secondary && c.phone_type === "mobile" && c.phone_status === "valid" && c.phone_verified === true &&
      c.phone_secondary_type === "landline" && c.phone_secondary_dnc_status === true && c.phone_secondary_opt_out === true && c.phone_secondary_verified === false &&
      c.dnc_status === false && c.dnc_verified_at === L.dnc_verified_at,
    threw(r) ?? { phone_type: c.phone_type, phone_secondary_type: c.phone_secondary_type, phone_secondary_dnc_status: c.phone_secondary_dnc_status, dnc_status: c.dnc_status })
  check("QZ10 POSITIVE — consent evidence carries whole (the agreement, when, from where, which door, the words, the device) and source provenance with it",
    c.tcpa_consent === true && c.tcpa_consent_at === L.tcpa_consent_at && c.tcpa_consent_ip === L.tcpa_consent_ip && c.tcpa_consent_source === "web_form" &&
      c.tcpa_consent_text === L.tcpa_consent_text && c.tcpa_consent_user_agent === L.tcpa_consent_user_agent && c.utm_campaign === "spring_sellers" &&
      c.source_page_url === L.source_page_url && c.preferred_language === "es" && c.time_zone === "America/Chicago",
    { tcpa_consent_user_agent: c.tcpa_consent_user_agent, utm_campaign: c.utm_campaign })
  check("QZ10 POSITIVE — with every column present nothing is reported pending, and the lead is linked to the one contact it became",
    Array.isArray(r?.carry?.pending) && r.carry.pending.length === 0 && r.reused === false && leadRow(L.id).contact_id === c.id && r.contactId === c.id,
    threw(r) ?? { pending: r?.carry?.pending, reused: r?.reused, link: leadRow(L.id).contact_id })

  // Every dictionary field a plain copy names arrives equal (shared "copy" + every pending column), on the post-packet shape.
  if (DICT) {
    const full: Row = { ...L }
    for (const col of L_COLS) if (full[col] === undefined) full[col] = `L_${col}`
    Object.assign(full, { id: nextLead(), contact_id: null, brokerage_id: BA, agent_id: AG_SALLY, life_events: null, enrichment_profile: null,
      lead_temperature: "hot", preferred_channel: "sms", tags: ["austin"], notes: null })
    world({ leads: [full] })
    await quiet(() => create!(db(), { leadId: full.id, lead: full, agentId: AG_SALLY, brokerageId: BA }))
    const w = contactsOf(full.id)[0] ?? {}
    const plain = Object.entries(DICT.shared as Record<string, string>).filter(([, g]) => !g.includes(":") || g.includes(":copy")).map(([k]) => k)
      .filter((k) => !["tcpa_consent", "zip_code"].includes(k))
    const lost = [...plain, ...Object.keys(DICT.pending)].filter((k) => JSON.stringify(w[k]) !== JSON.stringify(full[k]))
    check(`QZ10 POSITIVE — every copied field of the dictionary (${plain.length} shared + ${Object.keys(DICT.pending).length} pending) arrives equal on the contact`,
      lost.length === 0, lost.slice(0, 15))
  }

  // Today's schema (packets NOT applied): the lead row lacks the lead-side columns, the contacts table refuses the contact-side ones.
  const T = lead({ tcpa_consent: true, tcpa_consent_at: daysAgo(5), tcpa_consent_ip: "203.0.113.8", tcpa_consent_source: "web_form",
    tcpa_consent_text: "I agree.", tcpa_consent_user_agent: "Mozilla/5.0 (today)", utm_source: "google" })
  world({ leads: [T], memOpts: { missingColumns: { contacts: ["tcpa_consent_user_agent", "source_origin", "source_page_url", "utm_source", "utm_medium", "utm_campaign", "property_interest", "lat", "lng"] } } })
  const t: any = create ? await quiet(() => create(db(), { leadId: T.id, lead: T, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "no createContactFromLead" }
  const tc = contactsOf(T.id)
  const fields = (t?.carry?.pending ?? []).map((p: any) => p.field)
  check("QZ10 POSITIVE — consent evidence carries whole, and a missing contact column is named, not fatal: on today's schema the contact is written ONCE, with the consent the lead holds, and the device / campaign tag are listed as not carried (m1506, m1507)",
    tc.length === 1 && tc[0].tcpa_consent === true && tc[0].tcpa_consent_ip === "203.0.113.8" && !("tcpa_consent_user_agent" in tc[0]) &&
      fields.includes("contacts.tcpa_consent_user_agent") && fields.includes("contacts.utm_source") && fields.includes("leads.phone_type") && fields.includes("leads.phone_secondary_type"),
    threw(t) ?? { contacts: tc.length, fields })
  check("QZ10 POSITIVE — what was not carried is said in plain words a person can read (no internal column key in the group text)",
    (t?.carry?.pending ?? []).length > 0 && (t.carry.pending as any[]).every((p) => typeof p.group === "string" && !/_/.test(p.group) && /^m15\d\d$/.test(p.packet)),
    (t?.carry?.pending ?? []).slice(0, 3))

  // RACE: two conversions of one lead started together (a double click, the desk and the automatic lane at once).
  const RL = lead()
  world({ leads: [RL] })
  const [a, b]: any[] = create ? await Promise.all([
    quiet(() => create(db(), { leadId: RL.id, lead: { ...RL }, agentId: AG_SALLY, brokerageId: BA })),
    quiet(() => create(db(), { leadId: RL.id, lead: { ...RL }, agentId: AG_SALLY, brokerageId: BA })),
  ]) : [{ __threw: "absent" }, { __threw: "absent" }]
  const made = contactsOf(RL.id)
  check("QZ10 NEGATIVE — two conversions of one lead at once leave ONE contact: the link is a compare-and-set, the loser removes its own row and hands back the winner's",
    made.length === 1 && a?.contactId === made[0]?.id && b?.contactId === made[0]?.id && leadRow(RL.id).contact_id === made[0]?.id && (a?.reused === true) !== (b?.reused === true),
    threw(a) ?? threw(b) ?? { contacts: made.length, a: a?.contactId, b: b?.contactId, reusedA: a?.reused, reusedB: b?.reused })
  // A converter that could not check refuses: an unreadable lead link is never read as "not converted yet".
  const UL = lead()
  world({ leads: [UL], memOpts: { refuse: { leads: "permission denied for table leads" } } })
  const u: any = create ? await quiet(() => create(db(), { leadId: UL.id, lead: UL, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  check("QZ10 NEGATIVE — a conversion that cannot read whether the lead is already a contact refuses (fail closed) and writes nothing",
    !!u?.error && !u?.contactId && rows("contacts").length === 0, threw(u) ?? u)
}

// ═══ QZ10 · THE LEAD DESK DOOR ═══════════════════════════════════════════════════════════════════════════════════════════════
section("QZ10 · the lead desk's manual door converts through the survivor — no consent created, both phones, old lead inactive, retry safe")
const convert = ll.convertLeadToContact as ((p: any) => Promise<any>) | undefined
{
  // A lead that NEVER consented, with a second line, an address, suppression marks, and the ISA's notes.
  const M = lead({ tcpa_consent: false })
  world({ leads: [M] })
  seat(U_ADM, "broker")
  const r: any = convert ? await quiet(() => convert({ leadId: M.id, agentId: AG_BETTY, brokerageId: BA })) : { __threw: "absent" }
  const made = rows("contacts").filter((c) => c.first_name === "Pat" && c.last_name === "Person")
  const c = made[0] ?? {}
  // Base: the desk passed `tcpaConsent: true` for every conversion. The one contact writer (159T, R2B-07) already refuses to
  // store that as tcpa_consent — it files it as a STAFF ATTESTATION note instead, a consent claim no person and no seat made.
  // Creating no consent means neither: no consent column set, and no claim manufactured on the contact.
  check("QZ10 NEGATIVE — no consent is created: a lead that never consented becomes a contact that never consented, with no consent CLAIM manufactured for it (the desk asserted tcpa_consent: true, filed as a staff attestation nobody made)",
    made.length === 1 && c.tcpa_consent === false && !c.tcpa_consent_date && !/staff attestation|claimed tcpa_consent/i.test(String(c.notes ?? "")),
    threw(r) ?? { contacts: made.length, tcpa_consent: c.tcpa_consent, notes: String(c.notes ?? "").slice(0, 240), message: r?.message })
  check("QZ10 NEGATIVE — nothing person-level is dropped at the desk: the second phone, the address and mailing address, the suppression marks and the ISA's notes arrive",
    made.length === 1 && c.phone === M.phone && c.phone_secondary === M.phone_secondary && c.address === M.address && c.mailing_address === M.mailing_address &&
      c.dnc_status === true && c.sms_opt_out === true && c.opt_out_reason === M.opt_out_reason && String(c.notes ?? "").includes("wants to list in spring"),
    { phone_secondary: c.phone_secondary, address: c.address, dnc_status: c.dnc_status, sms_opt_out: c.sms_opt_out })
  check("QZ10 NEGATIVE — a request body never chooses whose book the person lands in: the contact goes to the lead's assigned agent, not the agent the browser named",
    made.length === 1 && c.agent_id === AG_SALLY, { agent_id: c.agent_id })
  const lr = leadRow(M.id)
  check("QZ10 POSITIVE — the old lead is inactive (released by the ISA) and linked to the contact it became; the welcome and the audience push ran once",
    r?.success === true && lr.is_active === false && lr.ai_isa_owner === false && lr.contact_id === c.id && G.__QM1.welcomes === 1 && G.__QM1.audience === 1,
    threw(r) ?? { success: r?.success, is_active: lr.is_active, ai_isa_owner: lr.ai_isa_owner, link: lr.contact_id, welcomes: G.__QM1.welcomes, audience: G.__QM1.audience })
  // Duplicate RETRY: the same click again.
  const again: any = convert ? await quiet(() => convert({ leadId: M.id, agentId: AG_BETTY, brokerageId: BA })) : { __threw: "absent" }
  check("QZ10 POSITIVE — a duplicate retry hands back the same contact and makes none (one contact, one welcome)",
    again?.success === true && again?.contactId === c.id && rows("contacts").filter((x) => x.first_name === "Pat").length === 1 && G.__QM1.welcomes === 1,
    threw(again) ?? { again: again?.contactId, first: c.id, welcomes: G.__QM1.welcomes })

  // A lead that DID consent, through a person-facing form: its evidence is the person's, and it carries whole at the desk.
  const K = lead({ first_name: "Kim", last_name: "Consented", email: "kim.consented@example.test", phone: "8505550177", tcpa_consent: true,
    tcpa_consent_at: daysAgo(6), tcpa_consent_ip: "198.51.100.4", tcpa_consent_source: "home_value_form", tcpa_consent_text: "I agree to calls and texts." })
  world({ leads: [K] })
  seat(U_ADM, "broker")
  const kr: any = convert ? await quiet(() => convert({ leadId: K.id, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const kc = rows("contacts").find((x) => x.first_name === "Kim") ?? {}
  check("QZ10 NEGATIVE — the lead's OWN consent evidence carries at the desk (agreement, when, from where, which form, the words) — not dropped, not replaced by a staff claim",
    kr?.success === true && kc.tcpa_consent === true && kc.tcpa_consent_ip === K.tcpa_consent_ip && kc.tcpa_consent_source === "home_value_form" &&
      kc.tcpa_consent_text === K.tcpa_consent_text && !/staff attestation/i.test(String(kc.notes ?? "")),
    threw(kr) ?? { tcpa_consent: kc.tcpa_consent, ip: kc.tcpa_consent_ip, source: kc.tcpa_consent_source, text: kc.tcpa_consent_text })

  // Two desk clicks at once.
  const D = lead({ first_name: "Dana", last_name: "Double", email: "dana.double@example.test", phone: "8505550142", phone_secondary: null })
  world({ leads: [D] })
  seat(U_ADM, "broker")
  const [x, y]: any[] = convert ? await Promise.all([quiet(() => convert({ leadId: D.id, agentId: AG_SALLY, brokerageId: BA })), quiet(() => convert({ leadId: D.id, agentId: AG_SALLY, brokerageId: BA }))]) : [{}, {}]
  const dd = rows("contacts").filter((k) => k.first_name === "Dana")
  check("QZ10 POSITIVE — two desk clicks at once leave one contact and one welcome",
    dd.length === 1 && x?.contactId === dd[0]?.id && y?.contactId === dd[0]?.id && G.__QM1.welcomes === 1, threw(x) ?? threw(y) ?? { contacts: dd.length, welcomes: G.__QM1.welcomes })

  // The qualification gate still stands at the merged door.
  const U = lead({ lead_stage: "new" })
  world({ leads: [U] })
  seat(U_ADM, "broker")
  const un: any = convert ? await quiet(() => convert({ leadId: U.id, agentId: AG_SALLY, brokerageId: BA })) : {}
  check("QZ10 NEGATIVE — an unqualified lead is still refused at the merged door, with nothing written (not red at base — the gate held already; it pins the merge)",
    un?.success === false && rows("contacts").length === 0 && leadRow(U.id).is_active === true, threw(un) ?? un)
}

// ═══ QZ10 · THE PERSON WHO IS ALREADY A CONTACT ══════════════════════════════════════════════════════════════════════════════
section("QZ10 · the person who is already a contact — the lead is LINKED to that record: no second row, empty fields filled, every stop kept, no consent adopted, never across tenants")
const BB = id("2", 1)
let cseq = 0
/** An ACTIVE contact of brokerage BA (unless overridden) — a person the brokerage already works. */
const existingContact = (over: Row = {}): Row => {
  const n = ++cseq
  return {
    id: id("b", n), contact_id: id("9", n), brokerage_id: BA, agent_id: AG_BETTY, location_id: null, team_id: null,
    // WAVE 159 DEC 23 (lane ID) — PIN MOVED: was first_name "Patricia" (the lead is "Pat"). Under THE identity verdict a shared email
    // under a DIFFERENT first name is AMBIGUOUS, never the same person, so the "already a contact" fixture is now the same first
    // name with a longer surname the record holds ("Person-Lane" ⊇ the lead's "Person" — compatible). The old fixture is kept as a
    // REGRESSION CONTROL below (ID-03: "Patricia" + the same email is no longer linked).
    first_name: "Pat", last_name: "Person-Lane", email: "Pat.Person@Example.test", phone: "(850) 555-0101", phone_digits: "8505550101",
    phone_secondary: null, phone_secondary_opt_out: null, phone_secondary_dnc_status: null, city: null, address: null, mailing_address: "77 Old Road",
    status: "active", deleted_at: null, privacy_anonymized_at: null, contact_type: "seller",
    tcpa_consent: false, tcpa_consent_at: null, tcpa_consent_date: null, tcpa_consent_ip: null, tcpa_consent_source: null, tcpa_consent_text: null,
    email_opt_out: false, sms_opt_out: false, phone_opt_out: false, direct_mail_opt_out: false, dnc_status: false, call_stop_flag: false, ai_outreach_paused: false,
    opt_out_channels: null, opt_out_reason: null, opt_out_source: null, opted_out_at: null,
    notes: "Met at the spring open house.", created_at: daysAgo(40), updated_at: daysAgo(40), ...over,
  }
}
const contactRow = (cid: unknown) => rows("contacts").find((c) => c.id === cid) ?? {}
const ledgerRows = (leadId: string) => rows("agent_action_ledger").filter((r) => r.action === "lead.lifecycle.convert" && r.subject_id === leadId)
const linkLines = (notes: unknown) => (String(notes ?? "").match(/Linked from a lead on /g) ?? []).length
{
  // (A) The desk converts a lead whose person is ALREADY this brokerage's contact (same email, another capitalization). The lead
  // consented through a form; the contact never did. The lead carries a text opt-out and do-not-call; the contact holds neither.
  const X = existingContact()
  const M = lead({ tcpa_consent: true, tcpa_consent_at: daysAgo(9), tcpa_consent_ip: "203.0.113.9", tcpa_consent_source: "web_form", tcpa_consent_text: "I agree to be contacted." })
  world({ leads: [M], contacts: [X] })
  seat(U_ADM, "broker")
  const r: any = convert ? await quiet(() => convert({ leadId: M.id, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const c = contactRow(X.id)
  const lr = leadRow(M.id)
  check("QZ10 POSITIVE — the person who is already a contact (same email, another capitalization) is REUSED: no second row is made, the lead is linked to that record and goes inactive",
    r?.success === true && r?.contactId === X.id && rows("contacts").length === 1 && lr.contact_id === X.id && lr.is_active === false && r?.linkedToExistingContact === true,
    threw(r) ?? { success: r?.success, contactId: r?.contactId, contacts: rows("contacts").length, link: lr.contact_id, is_active: lr.is_active, message: r?.message ?? r?.error })
  check("QZ10 POSITIVE — only EMPTY fields are filled (city, the second phone); what the record holds is kept (its longer surname, mailing address, its agent); the record says when, why and what changed",
    c.city === "Pensacola" && c.phone_secondary === M.phone_secondary && c.first_name === "Pat" && c.last_name === "Person-Lane" && c.mailing_address === "77 Old Road" && c.agent_id === AG_BETTY &&
      String(c.notes ?? "").startsWith("Met at the spring open house.") && /Linked from a lead on \d{4}-\d\d-\d\d \(same email address\): filled \d+ empty fields?; nothing on this record was overwritten\./.test(String(c.notes ?? "")) &&
      String(c.notes ?? "").includes("From the lead: ISA: wants to list in spring."),
    { city: c.city, phone_secondary: c.phone_secondary, first_name: c.first_name, last_name: c.last_name, mailing_address: c.mailing_address, agent_id: c.agent_id, notes: String(c.notes ?? "").slice(0, 400) })
  check("QZ10 NEGATIVE — no consent is adopted or created by a link: the contact that never consented still has not (no flag, time, address, source or words copied from the lead), and the record says the lead's consent was not adopted",
    c.tcpa_consent === false && c.tcpa_consent_at == null && c.tcpa_consent_date == null && c.tcpa_consent_ip == null && c.tcpa_consent_source == null && c.tcpa_consent_text == null &&
      /consent record was not adopted/.test(String(c.notes ?? "")),
    { tcpa_consent: c.tcpa_consent, ip: c.tcpa_consent_ip, source: c.tcpa_consent_source })
  check("QZ10 POSITIVE — the lead's stops make the record STRICTER: its text opt-out and do-not-call land on the contact, the opted-out channels are the union",
    c.sms_opt_out === true && c.dnc_status === true && Array.isArray(c.opt_out_channels) && c.opt_out_channels.includes("sms"),
    { sms_opt_out: c.sms_opt_out, dnc_status: c.dnc_status, opt_out_channels: c.opt_out_channels })
  check("QZ10 POSITIVE — a link is not a new contact: no welcome goes out and no audience push runs",
    G.__QM1.welcomes === 0 && G.__QM1.audience === 0, { welcomes: G.__QM1.welcomes, audience: G.__QM1.audience })
  // LAW 5 — the conversion left its evidence: who pressed it (the SESSION's user), why, which lead, what happened.
  const lg = ledgerRows(M.id)
  const gov = (lg[0]?.detail as Row | undefined)?.governance as Row | undefined
  check("LAW 5 — the desk's conversion is one agent_action_ledger row: executed, the session's user as the actor, human-requested, the lead as the subject, the outcome \"linked to an existing contact\" with which record and by what match",
    lg.length === 1 && lg[0].status === "executed" && lg[0].actor_type === "user" && lg[0].actor_user_id === U_ADM && lg[0].reason_code === "HUMAN_REQUESTED" &&
      lg[0].subject_type === "lead" && lg[0].brokerage_id === BA && lg[0].outcome === "linked_existing_contact" &&
      (gov?.conversion as Row | undefined)?.contact_id === X.id && (gov?.conversion as Row | undefined)?.matched_by === "same email",
    lg.length ? { status: lg[0].status, actor: lg[0].actor_type, user: lg[0].actor_user_id, reason: lg[0].reason_code, outcome: lg[0].outcome, conversion: gov?.conversion } : { ledger_rows: rows("agent_action_ledger").length })
  // The same click again: the link stands, nothing is written twice.
  const again: any = convert ? await quiet(() => convert({ leadId: M.id, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  check("QZ10 POSITIVE — a duplicate retry of a link hands back the same record and writes nothing twice (one contact, one provenance line, no welcome)",
    again?.success === true && again?.contactId === X.id && rows("contacts").length === 1 && linkLines(contactRow(X.id).notes) === 1 && G.__QM1.welcomes === 0,
    threw(again) ?? { contactId: again?.contactId, contacts: rows("contacts").length, lines: linkLines(contactRow(X.id).notes) })
}
// THE PROMOTION DOOR (lib/contact-promotion/promote-lead-to-contact.ts, the agent's manual lane) keeps the same rule — independent
// review B, P1-1: a lead linked to a contact that already existed (perhaps another agent's) starts no welcome (portal, paid
// personal video, email) and no new action plan for this agent; a new person still gets both.
{
  const PL = await load("lib/contact-promotion/promote-lead-to-contact.ts")
  const promote = PL.promoteLeadToContactService as ((leadId: string) => Promise<any>) | undefined
  const X = existingContact()
  const M = lead({})
  world({ leads: [M], contacts: [X] })
  const linked: any = promote ? await quiet(() => promote(M.id)) : { __threw: "absent" }
  const linkedWelcomes = G.__QM1.welcomes, linkedPlans = G.__QM1.plans, linkedTo = leadRow(M.id).contact_id // read before the next world() replaces the rows
  const N = lead({ email: "new.person@example.test", phone: "8505550777", phone_secondary: null, first_name: "Nia" })
  world({ leads: [N], contacts: [] })
  const fresh: any = promote ? await quiet(() => promote(N.id)) : { __threw: "absent" }
  check("QZ10 NEGATIVE — the promotion door: a lead linked to a contact that already existed starts NO welcome and NO new action plan (and says so); the lead is still linked",
    linked?.success === true && linked?.contactId === X.id && linkedWelcomes === 0 && linkedPlans === 0 && (linked?.warnings ?? []).some((w: string) => /already existed/.test(w)) && linkedTo === X.id,
    threw(linked) ?? { success: linked?.success, contactId: linked?.contactId, existing: X.id, link: linkedTo, message: linked?.message, welcomes: linkedWelcomes, plans: linkedPlans, warnings: linked?.warnings })
  check("QZ10 POSITIVE (control) — the same door with a NEW person makes the contact and starts its welcome and its action plan once each",
    fresh?.success === true && !!fresh?.contactId && fresh.contactId !== X.id && G.__QM1.welcomes === 1 && G.__QM1.plans === 1,
    threw(fresh) ?? { success: fresh?.success, message: fresh?.message, welcomes: G.__QM1.welcomes, plans: G.__QM1.plans })
}
{
  // (B) The record holds every stop, and its own consent; the lead holds none of them (its phones are NOT opted out) but has
  // opted out of email. Through the survivor, the automatic lane (no seat).
  const X2 = existingContact({
    first_name: "Robin", last_name: "Stops", email: "robin.stops@example.test", phone: "8505550133", phone_digits: "8505550133", phone_secondary: "850-555-0134",
    sms_opt_out: true, dnc_status: true, call_stop_flag: true, phone_opt_out: true, phone_secondary_opt_out: true, phone_secondary_dnc_status: true,
    opt_out_channels: ["sms", "phone"], opt_out_reason: "asked by phone", opt_out_source: "agent_logged",
    tcpa_consent: true, tcpa_consent_at: daysAgo(100), tcpa_consent_ip: "192.0.2.10", tcpa_consent_source: "open_house_form",
  })
  const N = lead({
    first_name: "Robin", last_name: "Stops", email: "robin.stops@example.test", phone: "8505550133", phone_secondary: "8505550134",
    dnc_status: false, sms_opt_out: false, phone_opt_out: false, call_stop_flag: false, email_opt_out: true, opt_out_channels: ["email"], opt_out_reason: null, opt_out_source: null,
    phone_secondary_opt_out: false, phone_secondary_dnc_status: false, tcpa_consent: false,
  })
  world({ leads: [N], contacts: [X2] })
  const r: any = create ? await quiet(() => create(db(), { leadId: N.id, lead: N, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const c = contactRow(X2.id)
  check("QZ10 NEGATIVE — an existing contact's opt-out SURVIVES a lead whose phones are not opted out: one record, and every stop on it stays (text, do-not-call, call stop, phone, the second line's own opt-out and do-not-call, why and who)",
    r?.contactId === X2.id && rows("contacts").length === 1 && c.sms_opt_out === true && c.dnc_status === true && c.call_stop_flag === true && c.phone_opt_out === true &&
      c.phone_secondary_opt_out === true && c.phone_secondary_dnc_status === true && c.opt_out_reason === "asked by phone" && c.opt_out_source === "agent_logged" &&
      Array.isArray(c.opt_out_channels) && c.opt_out_channels.includes("sms") && c.opt_out_channels.includes("phone"),
    threw(r) ?? { contactId: r?.contactId, contacts: rows("contacts").length, sms_opt_out: c.sms_opt_out, dnc_status: c.dnc_status, phone_secondary_opt_out: c.phone_secondary_opt_out, phone_secondary_dnc_status: c.phone_secondary_dnc_status, channels: c.opt_out_channels })
  check("QZ10 NEGATIVE — the record the person IS keeps its OWN consent through the link: neither overwritten nor downgraded by a lead that never consented",
    r?.contactId === X2.id && rows("contacts").length === 1 && c.tcpa_consent === true && c.tcpa_consent_ip === "192.0.2.10" && c.tcpa_consent_source === "open_house_form" && c.tcpa_consent_at === X2.tcpa_consent_at,
    { tcpa_consent: c.tcpa_consent, ip: c.tcpa_consent_ip, source: c.tcpa_consent_source })
  check("QZ10 POSITIVE — the stricter of the two always wins: the lead's email opt-out lands on the record (and its channel joins the list)",
    c.email_opt_out === true && Array.isArray(c.opt_out_channels) && c.opt_out_channels.includes("email"), { email_opt_out: c.email_opt_out, channels: c.opt_out_channels })
  const lg = ledgerRows(N.id)
  check("LAW 5 — an automatic conversion is ledgered too, and never names a human: the AI ISA manager is the actor",
    lg.length === 1 && lg[0].status === "executed" && lg[0].actor_type === "manager" && lg[0].actor_manager_key === "ai_isa" && lg[0].actor_user_id == null && lg[0].outcome === "linked_existing_contact",
    lg.length ? { actor: lg[0].actor_type, key: lg[0].actor_manager_key, user: lg[0].actor_user_id, outcome: lg[0].outcome } : { ledger_rows: rows("agent_action_ledger").length })
}
{
  // (D) The same email and the same number in ANOTHER brokerage, and an ARCHIVED record of this brokerage: neither is the person's
  // record here. The lead also names the other tenant's record as its duplicate.
  const Y = existingContact({ brokerage_id: BB, agent_id: null, first_name: "Other", last_name: "Tenant", email: "pat.person@example.test" })
  const Z = existingContact({ status: "archived", first_name: "Archie", email: "pat.person@example.test" })
  const P = lead({ duplicate_of_contact_id: Y.id })
  world({ leads: [P], contacts: [Y, Z] })
  const r: any = create ? await quiet(() => create(db(), { leadId: P.id, lead: P, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const made = contactsOf(P.id)
  const y = contactRow(Y.id), z = contactRow(Z.id)
  check("QZ10 NEGATIVE — a contact in ANOTHER tenant with the same email (and number, and named as the duplicate) is never matched, and an archived record here is not either: a new contact is made in this brokerage, both others untouched (not red at the previous head — that converter matched nothing; it pins the tenant predicate of the new match)",
    r?.contactId && r.contactId !== Y.id && r.contactId !== Z.id && !r.linkedExisting && made.length === 1 && made[0].brokerage_id === BA && leadRow(P.id).contact_id === made[0].id &&
      y.notes === Y.notes && y.city == null && y.sms_opt_out === false && z.notes === Z.notes && z.city == null,
    threw(r) ?? { contactId: r?.contactId, linked: r?.linkedExisting, made: made.length, y_notes: y.notes, z_notes: z.notes })
}
{
  // (E) The record holds the lead's number on ITS SECOND line, written another way; the emails differ.
  const X3 = existingContact({ first_name: "Pat", email: "someone.else@example.test", phone: "8505550777", phone_digits: "8505550777", phone_secondary: "+1 (850) 555-0101" })
  const Q = lead({ email: "pat.new@example.test" })
  world({ leads: [Q], contacts: [X3] })
  const r: any = create ? await quiet(() => create(db(), { leadId: Q.id, lead: Q, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const c = contactRow(X3.id)
  check("QZ10 POSITIVE — the same number on the record's SECOND line, written another way, is the same person: linked, no second row, the record's email kept",
    r?.contactId === X3.id && rows("contacts").length === 1 && r?.linkedExisting?.matchedBy === "same phone number" && c.email === "someone.else@example.test" && /\(same phone number\)/.test(String(c.notes ?? "")),
    threw(r) ?? { contactId: r?.contactId, contacts: rows("contacts").length, matchedBy: r?.linkedExisting?.matchedBy })
  check("QZ10 POSITIVE — line to line: the lead's do-not-call for that number lands on the record line that HOLDS the number (the second line), and a third number is not squeezed in",
    c.phone_secondary_dnc_status === true && c.phone === "8505550777" && c.phone_secondary === "+1 (850) 555-0101" && /both of this record's phone lines/.test(String(c.notes ?? "")),
    { phone_secondary_dnc_status: c.phone_secondary_dnc_status, phone: c.phone, phone_secondary: c.phone_secondary })
}
{
  // (F) The dedupe NAMED the record (leads.duplicate_of_contact_id); neither email nor number agrees.
  // Lane ID (wave 159 Dec 23) — PIN MOVED: was first_name "Named" (≠ the lead's "Pat"). A named duplicate still wins outright, but
  // only when the verdict's own first-name rule does not say it is someone else; the conflicting-name case is ID-04 below.
  const X4 = existingContact({ first_name: "Pat", email: "named.record@example.test", phone: "8505550888", phone_digits: "8505550888" })
  const R = lead({ email: "pat.r@example.test", phone: "8505550999", phone_secondary: null, duplicate_of_contact_id: X4.id })
  world({ leads: [R], contacts: [X4] })
  const r: any = create ? await quiet(() => create(db(), { leadId: R.id, lead: R, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  check("QZ10 POSITIVE — the record the duplicate check NAMED is the one the lead becomes",
    r?.contactId === X4.id && rows("contacts").length === 1 && r?.linkedExisting?.matchedBy === "named duplicate" && leadRow(R.id).contact_id === X4.id,
    threw(r) ?? { contactId: r?.contactId, matchedBy: r?.linkedExisting?.matchedBy, contacts: rows("contacts").length })
}
{
  // (G) Two conversions of one lead at once, its person already a contact.
  const X5 = existingContact()
  const RL = lead()
  world({ leads: [RL], contacts: [X5] })
  const [a, b]: any[] = create ? await Promise.all([
    quiet(() => create(db(), { leadId: RL.id, lead: { ...RL }, agentId: AG_SALLY, brokerageId: BA })),
    quiet(() => create(db(), { leadId: RL.id, lead: { ...RL }, agentId: AG_SALLY, brokerageId: BA })),
  ]) : [{ __threw: "absent" }, { __threw: "absent" }]
  check("QZ10 NEGATIVE — two conversions at once link ONCE: one record, one provenance line, one linker and one \"already a contact\"",
    a?.contactId === X5.id && b?.contactId === X5.id && rows("contacts").length === 1 && linkLines(contactRow(X5.id).notes) === 1 && (!!a?.linkedExisting) !== (!!b?.linkedExisting),
    threw(a) ?? threw(b) ?? { a: a?.contactId, b: b?.contactId, contacts: rows("contacts").length, lines: linkLines(contactRow(X5.id).notes), la: !!a?.linkedExisting, lb: !!b?.linkedExisting })
}
{
  // (H) The match read is REFUSED (a permission refusal on the email read only): "could not check" is never "no match".
  const X6 = existingContact()
  const H = lead()
  world({ leads: [H], contacts: [X6] })
  G.__QM1.refuseEmailMatch = true
  const r: any = create ? await quiet(() => create(db(), { leadId: H.id, lead: H, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  G.__QM1.refuseEmailMatch = false
  check("QZ10 NEGATIVE — a match read that is refused REFUSES the conversion (fail closed): no second contact, the lead not linked, the record untouched",
    /could not check whether this person is already a contact/i.test(String(r?.error ?? "")) && !r?.contactId && rows("contacts").length === 1 && leadRow(H.id).contact_id == null && contactRow(X6.id).notes === X6.notes,
    threw(r) ?? { error: r?.error, contactId: r?.contactId, contacts: rows("contacts").length })
  // (I) The fill is refused (the record's update names a column the table refuses): the link is UNDONE — atomic.
  const X7 = existingContact()
  const I = lead()
  world({ leads: [I], contacts: [X7], memOpts: { missingColumns: { contacts: ["city"] } } })
  const ri: any = create ? await quiet(() => create(db(), { leadId: I.id, lead: I, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  check("QZ10 NEGATIVE — a link whose fill is refused is UNDONE: the lead is left unconverted (no link), the record unchanged, no second contact, and the refusal is said",
    !!ri?.error && /left unconverted/.test(String(ri.error)) && leadRow(I.id).contact_id == null && rows("contacts").length === 1 && contactRow(X7.id).notes === X7.notes,
    threw(ri) ?? { error: ri?.error, link: leadRow(I.id).contact_id, contacts: rows("contacts").length })
  // LAW 5's degrade: a ledger that cannot write does not keep a qualified person from their agent (the claim is unkeyed).
  const LL = lead({ email: "lee.ledger@example.test", phone: "8505550555", phone_secondary: null })
  world({ leads: [LL], memOpts: { refuse: { agent_action_ledger: "permission denied for table agent_action_ledger" } } })
  const rl: any = create ? await quiet(() => create(db(), { leadId: LL.id, lead: LL, agentId: AG_SALLY, brokerageId: BA, initiatedBy: { door: "lead desk", userId: U_ADM } })) : { __threw: "absent" }
  check("LAW 5 — a ledger that refuses its write degrades to an unledgered conversion: the contact is still made, once",
    !!rl?.contactId && contactsOf(LL.id).length === 1 && !rl?.error, threw(rl) ?? rl)
}

// ═══ QZ10 · THE HOUSEHOLD — THE PROMOTION WRITER ASKS THE IDENTITY VERDICT (wave 159 Dec 23, lane ID) ═══════════════════════════
section("QZ10 · the household — a shared phone or e-mail is a CANDIDATE; THE identity verdict (bestCaptureMatch) decides who the lead's person is")
const signals = () => rows("manager_signals").filter((r) => r.signal_type === "identity_review_escalated")
{
  // ID-01 NEGATIVE — the spouse on the household phone. Jordan is a contact on the shared number AND has an open lead on it; Pat's
  // lead converts. The old decision ("the oldest contact sharing email OR either phone, no name check") linked Pat to Jordan.
  const J = existingContact({ first_name: "Jordan", last_name: "Person", email: "jordan.person@example.test", phone: "(850) 555-0101", phone_digits: "8505550101", notes: "Jordan's own record." })
  const JL = lead({ first_name: "Jordan", last_name: "Person", email: "jordan.lead@example.test", phone: "8505550101", phone_secondary: null })
  const PL = lead({ email: "pat.household@example.test", phone_secondary: null })
  world({ leads: [PL, JL], contacts: [J] })
  const r: any = create ? await quiet(() => create(db(), { leadId: PL.id, lead: PL, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const made = contactsOf(PL.id)
  check("ID-01 NEGATIVE — the spouse sharing the household phone under a DIFFERENT first name stays a separate person: Pat gets her OWN contact, Jordan's record is untouched (the old rule linked Pat's lead to Jordan's contact)",
    !!r?.contactId && r.contactId !== J.id && !r?.linkedExisting && made.length === 1 && rows("contacts").length === 2 && contactRow(J.id).notes === J.notes && contactRow(J.id).first_name === "Jordan" && leadRow(PL.id).contact_id === made[0]?.id,
    threw(r) ?? { contactId: r?.contactId, spouse: J.id, linked: r?.linkedExisting, made: made.length, contacts: rows("contacts").length })
  check("ID-01 NEGATIVE — the spouse's OPEN lead stays open and unlinked (never closed, never deactivated, never pointed at anyone's contact)",
    leadRow(JL.id).contact_id == null && leadRow(JL.id).is_active === true, { contact_id: leadRow(JL.id).contact_id, is_active: leadRow(JL.id).is_active })
  check("ID-01 …and a household member who is clearly someone else is NOT a review case: no candidate link, no identity signal (the verdict said new)",
    !r?.identity && !(made[0]?.metadata as Row | undefined)?.identity_review && signals().length === 0, { identity: r?.identity, review: (made[0]?.metadata as Row | undefined)?.identity_review, signals: signals().length })
}
{
  // ID-02 POSITIVE — the same full name + the shared phone under a NEW e-mail is the same person (corroborated alternate e-mail).
  const X = existingContact({ first_name: "Pat", last_name: "Person", email: "old.pat@example.test", phone: "(850) 555-0101", phone_digits: "8505550101" })
  const M = lead({ email: "pat.brand.new@example.test", phone_secondary: null })
  world({ leads: [M], contacts: [X] })
  const r: any = create ? await quiet(() => create(db(), { leadId: M.id, lead: M, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  check("ID-02 POSITIVE — the same full name + the shared phone under a NEW e-mail is the SAME person: linked by the phone, no second row, the record's e-mail kept",
    r?.contactId === X.id && rows("contacts").length === 1 && r?.linkedExisting?.matchedBy === "same phone number" && contactRow(X.id).email === "old.pat@example.test" && leadRow(M.id).contact_id === X.id,
    threw(r) ?? { contactId: r?.contactId, matchedBy: r?.linkedExisting?.matchedBy, contacts: rows("contacts").length })
}
{
  // ID-03 AMBIGUOUS — REGRESSION CONTROL for the moved pin: the OLD fixture ("Patricia" on the lead's own e-mail) used to be linked.
  const X = existingContact({ first_name: "Patricia", last_name: "Person", phone: "8505550600", phone_digits: "8505550600", notes: "A shared household inbox." })
  const M = lead({ phone_secondary: null })
  world({ leads: [M], contacts: [X] })
  const r: any = create ? await quiet(() => create(db(), { leadId: M.id, lead: M, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const made = contactsOf(M.id)
  const review = (made[0]?.metadata as Row | undefined)?.identity_review as Row | undefined
  const sig = signals()
  const gov = ((ledgerRows(M.id)[0]?.detail as Row | undefined)?.governance as Row | undefined)?.conversion as Row | undefined
  check("ID-03 AMBIGUOUS (REGRESSION CONTROL — the old pin) — the lead's e-mail on a record under ANOTHER first name is not proof: a NEW contact is made, nothing merged, the other record untouched",
    !!r?.contactId && r.contactId !== X.id && !r?.linkedExisting && made.length === 1 && rows("contacts").length === 2 && contactRow(X.id).notes === X.notes && contactRow(X.id).first_name === "Patricia",
    threw(r) ?? { contactId: r?.contactId, linked: r?.linkedExisting, made: made.length, contacts: rows("contacts").length })
  check("ID-03 …the candidate link is RECORDED on the new contact (verdict ambiguous, the candidate's id only, source lead_promotion) and the result says so",
    review?.verdict === "ambiguous" && Array.isArray(review?.candidates) && (review!.candidates as Row[]).length === 1 && (review!.candidates as Row[])[0].id === X.id && review?.source === "lead_promotion" &&
      r?.identity?.verdict === "ambiguous" && (r?.identity?.candidateIds ?? []).join() === X.id,
    { review, identity: r?.identity })
  check("ID-03 …the Data Steward's identity review is published (ids only — no other person's name, e-mail or phone) and the conversion's ledger row names it",
    sig.length === 1 && sig[0].from_manager === "data_steward" && !JSON.stringify(sig[0]).includes("Patricia") && !JSON.stringify(sig[0]).includes("8505550600") &&
      ((gov?.identity_review as Row | undefined)?.candidate_ids as string[] | undefined)?.join() === X.id,
    { signals: sig.length, from: sig[0]?.from_manager, gov })
}
{
  // ID-05 AMBIGUOUS — two records that each look like Pat on the household phone (same name, both share the number): never "the oldest".
  const X1 = existingContact({ first_name: "Pat", last_name: "Person", email: "pat.one@example.test", phone: "(850) 555-0101", phone_digits: "8505550101", created_at: daysAgo(90) })
  const X2 = existingContact({ first_name: "Pat", last_name: "Person", email: "pat.two@example.test", phone: "850-555-0101", phone_digits: "8505550101", created_at: daysAgo(10) })
  const M = lead({ email: "pat.three@example.test", phone_secondary: null })
  world({ leads: [M], contacts: [X1, X2] })
  const r: any = create ? await quiet(() => create(db(), { leadId: M.id, lead: M, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  const made = contactsOf(M.id)
  check("ID-05 AMBIGUOUS — two plausible records on the household phone: neither is picked (the old rule took the OLDEST), a new contact is made and BOTH are named as candidates",
    !!r?.contactId && r.contactId !== X1.id && r.contactId !== X2.id && made.length === 1 && [...(r?.identity?.candidateIds ?? [])].sort().join() === [X1.id, X2.id].sort().join() &&
      contactRow(X1.id).notes === X1.notes && contactRow(X2.id).notes === X2.notes,
    threw(r) ?? { contactId: r?.contactId, identity: r?.identity, made: made.length })
}
{
  // ID-04 — the NAMED duplicate (leads.duplicate_of_contact_id) under a CONFLICTING first name is not honoured; the verdict decides.
  const X = existingContact({ first_name: "Morgan", last_name: "Other", email: "morgan@example.test", phone: "8505550888", phone_digits: "8505550888" })
  const R = lead({ email: "pat.r2@example.test", phone: "8505550998", phone_secondary: null, duplicate_of_contact_id: X.id })
  world({ leads: [R], contacts: [X] })
  const r: any = create ? await quiet(() => create(db(), { leadId: R.id, lead: R, agentId: AG_SALLY, brokerageId: BA })) : { __threw: "absent" }
  check("ID-04 NEGATIVE — a record the dedupe NAMED under a DIFFERENT first name (and sharing no key) is someone else: a new contact, the named record untouched",
    !!r?.contactId && r.contactId !== X.id && !r?.linkedExisting && contactsOf(R.id).length === 1 && contactRow(X.id).notes === X.notes,
    threw(r) ?? { contactId: r?.contactId, matchedBy: r?.linkedExisting?.matchedBy })
}
{
  // ID-06 SOURCE — the decision is THE verdict, not a first-hit loop (read as STRIPPED source: a tombstone is not a call site).
  const src = stripComments(raw("lib/contact-promotion/contact-creator.ts"))
  const fn = src.slice(src.indexOf("async function findExistingContact"), src.indexOf("export const LEAD_CONTACT_FIELD_DICTIONARY"))
  const firstHit = /for \(const f of found\) \{[\s\S]{0,1200}?return \{ row, matchedBy: f\.by \}/
  check("ID-06 the promotion writer decides with bestCaptureMatch (and honours a named duplicate only through identityNamesConflict)",
    fn.length > 500 && fn.length < 12000 && /bestCaptureMatch\(/.test(fn) && /identityNamesConflict\(/.test(fn) && /recordIdentityReview\(/.test(src), { length: fn.length })
  check("ID-06 REGRESSION CONTROL — the old first-hit return ('the first eligible candidate is the person') is gone from the stripped source",
    !firstHit.test(fn), fn.slice(0, 200))
  check("ID-06 POSITIVE CONTROL — the finder sees the old first-hit return in a specimen",
    firstHit.test("for (const f of found) {\n    const row = f.row\n    if (x) continue\n    return { row, matchedBy: f.by }\n  }"))
}

// ═══ QZ10 · CONSENT AT SEND — THE SECOND LINE ═══════════════════════════════════════════════════════════════════════════════
section("QZ10 · consent at send — a text or a call to the contact's SECOND line reads THAT line's own opt-out and do-not-call, and refuses when they cannot be read")
{
  const checkSuppression = sup.checkSuppression as ((p: any, o?: any) => Promise<any>) | undefined
  const runGates = gates.runOutboundCallGates as ((ctx: any, g?: any) => Promise<any>) | undefined
  const SUPPRESSION_ONLY = ((gates.OUTBOUND_CALL_GATES ?? []) as Array<{ key: string }>).filter((g) => g.key === "suppression")
  const SC = existingContact({ first_name: "Sam", email: "sam.second@example.test", phone: "8505550401", phone_digits: "8505550401", phone_secondary: "(850) 555-0402", phone_secondary_opt_out: true, phone_secondary_dnc_status: false })
  const SD = existingContact({ first_name: "Dee", email: "dee.second@example.test", phone: "8505550411", phone_digits: "8505550411", phone_secondary: "850.555.0412", phone_secondary_opt_out: false, phone_secondary_dnc_status: true })
  const CL = existingContact({ first_name: "Cleo", email: "cleo.clean@example.test", phone: "8505550421", phone_digits: "8505550421", phone_secondary: "8505550422", phone_secondary_opt_out: null, phone_secondary_dnc_status: null })
  const ask = (contactId: string, phone: string, channel: "sms" | "phone") =>
    checkSuppression ? quiet(() => checkSuppression({ brokerageId: BA, contactId, email: null, phone, channel }, { client: db() })) : Promise.resolve({ __threw: "absent" })
  world({ contacts: [SC, SD, CL] })
  const smsSecond: any = await ask(SC.id, "+18505550402", "sms")
  check("QZ10 NEGATIVE — a text to the contact's SECOND line, which opted out, is refused (the person-level text flags are clear)",
    smsSecond?.suppressed === true && /second phone line has opted out/.test(String(smsSecond.reason ?? "")), threw(smsSecond) ?? smsSecond)
  const call: any = runGates && SUPPRESSION_ONLY.length === 1
    ? await quiet(() => runGates({ brokerageId: BA, toNumber: "+18505550412", contactId: SD.id, initiatedBy: U_ADM }, SUPPRESSION_ONLY)) : { __threw: "absent" }
  check("QZ10 NEGATIVE — a call to the contact's SECOND line, which is on do-not-call, is refused at the pre-dial suppression gate",
    call?.ok === false && call?.blockReason === "suppressed" && /second phone line is on do-not-call/.test(String(call.error ?? "")), threw(call) ?? call)
  const smsPrimary: any = await ask(SC.id, "+18505550401", "sms")
  check("QZ10 POSITIVE — the second line's opt-out does not silence the FIRST line: a text to the primary number passes",
    smsPrimary?.suppressed === false, threw(smsPrimary) ?? smsPrimary)
  const clean: any[] = [await ask(CL.id, "+18505550422", "sms"), await ask(CL.id, "+18505550422", "phone")]
  check("QZ10 POSITIVE — a second line with no mark recorded (both marks empty) is reachable by text and by call",
    clean.every((x) => x?.suppressed === false), clean.map((x) => threw(x) ?? x))
  // Fail closed: the second line's marks cannot be read (the table refuses the column) — the send refuses, never "clear".
  world({ contacts: [CL], memOpts: { missingColumns: { contacts: ["phone_secondary_dnc_status"] } } })
  const unread: any = await ask(CL.id, "+18505550422", "sms")
  check("QZ10 NEGATIVE — when the second line's marks cannot be read, a send refuses (fail closed)",
    unread?.suppressed === true && /unreadable|could not be read/.test(String(unread.reason ?? "")), threw(unread) ?? unread)
  // Supplement (comment-stripped source): the two send doors hand the gate the DESTINATION number with the contact id — the
  // number is what the gate matches to a line.
  const dispatchSrc = stripComments(raw("lib/providers/dispatch.ts"))
  const voiceSrc = stripComments(raw("lib/voice/outbound-call-gates.ts"))
  const smsDoor = /checkSuppression\(\{\s*brokerageId:\s*params\.brokerageId,\s*contactId:\s*params\.contactId\s*\?\?\s*null,\s*email:\s*null,\s*phone:\s*params\.to\s*\?\?\s*null,\s*channel:\s*"sms"/
  // WORDING MOVED (LP1, one stop rule): the call door builds its question as `ask` and passes that. The rule is what reaches
  // the gate — read the object checkSuppression is handed (inline or named) inside the pre-dial gate, key by key.
  const voiceDoor = { test: (src: string): boolean => {
    const at = src.indexOf("function runSuppressionGate")
    const gate = at < 0 ? src : src.slice(at, src.indexOf("\n}\n", at) + 1 || undefined)
    const arg = /checkSuppression\(\s*(\{[^{}]*\}|[A-Za-z_$][\w$]*)\s*\)/.exec(gate)?.[1]
    if (!arg) return false
    const ask = arg.startsWith("{") ? arg : new RegExp(`const\\s+${arg}\\s*=\\s*\\{[^{}]*\\}`).exec(gate)?.[0] ?? ""
    return [/brokerageId:\s*ctx\.brokerageId\b/, /contactId:\s*ctx\.contactId\b/, /email:\s*null\b/, /phone:\s*ctx\.toNumber\b/, /channel:\s*"phone"/].every((pair) => pair.test(ask))
  } }
  check("QZ10 POSITIVE — the text door (dispatchSms) and the call door (the pre-dial suppression gate) pass the destination number AND the contact id into the one gate (comment-stripped)",
    smsDoor.test(dispatchSrc) && voiceDoor.test(voiceSrc), { sms: smsDoor.test(dispatchSrc), voice: voiceDoor.test(voiceSrc) })
  check("POSITIVE CONTROL: the door finder sees a door that passes the number, and refuses one that passes none",
    smsDoor.test(`checkSuppression({\n brokerageId: params.brokerageId,\n contactId: params.contactId ?? null,\n email: null,\n phone: params.to ?? null,\n channel: "sms",`) &&
      !smsDoor.test(`checkSuppression({ brokerageId: params.brokerageId, contactId: params.contactId ?? null, email: null, phone: null, channel: "sms"`) &&
      voiceDoor.test(`checkSuppression({ brokerageId: ctx.brokerageId, contactId: ctx.contactId ?? null, email: null, phone: ctx.toNumber ?? null, channel: "phone" })`))
  const noContact = voiceSrc.replace(/(const ask = \{[^{}]*?)\s*contactId:\s*ctx\.contactId\s*\?\?\s*null,/, "$1")
  check("POSITIVE CONTROL: a copy of the call door with the contact id dropped from `ask` is red", noContact !== voiceSrc && !voiceDoor.test(noContact))
}

// ═══ QZ09 · LEAD COUNTS ═════════════════════════════════════════════════════════════════════════════════════════════════════
section("QZ09 · lead counts are platform / brokerage only; a converted lead counts once, as a contact")
{
  const OPEN = lead(), CONV = lead({ is_active: false, contact_id: id("e", 1) }), CONV_ACTIVE = lead({ contact_id: id("e", 2) }), GONE = lead({ is_active: false })
  const contacts: Row[] = [
    { id: id("e", 1), contact_id: id("e", 11), brokerage_id: BA, agent_id: AG_SALLY, first_name: "Cara", last_name: "Converted", created_at: nowIso(), deleted_at: null },
    { id: id("e", 2), contact_id: id("e", 12), brokerage_id: BA, agent_id: AG_SALLY, first_name: "Cody", last_name: "Converted", created_at: daysAgo(3), deleted_at: null },
    { id: id("e", 3), contact_id: id("e", 13), brokerage_id: BA, agent_id: AG_BETTY, first_name: "Bea", last_name: "Buyer", created_at: nowIso(), deleted_at: null },
    { id: id("e", 4), contact_id: id("e", 14), brokerage_id: BA, agent_id: AG_BETTY, first_name: "Bo", last_name: "Buyer", created_at: nowIso(), deleted_at: null },
  ]
  world({ leads: [OPEN, CONV, CONV_ACTIVE, GONE], contacts })

  const capacityFor = cap.capacityFor as ((s: any, b: string, a: string, o?: any) => Promise<any>) | undefined
  const capR: any = capacityFor ? await quiet(() => capacityFor(db(), BA, AG_SALLY, { maxLoad: 50 })) : { __threw: "absent" }
  // load = contacts + leads + deals (lib/kernel/capacity-guardian.ts AgentCapacity). Sally holds 2 contacts and no deal, so the
  // load is 3 exactly when ONE of her four lead rows is counted; every converted or rejected row counted adds one.
  check("QZ09 NEGATIVE — the capacity read counts only ACTIVE, NOT-YET-CONVERTED leads: of four lead rows (open, converted, converted-but-still-active, rejected) one is lead work (load 2 contacts + 1 lead = 3)",
    capR?.load === 3, threw(capR) ?? { load: capR?.load, reasons: capR?.reasons })

  seat(U_SALLY, "agent", AG_SALLY)
  const getAgentStats = ag.getAgentStats as ((id: string) => Promise<any>) | undefined
  const mine: any = getAgentStats ? await quiet(() => getAgentStats(U_SALLY)) : { __threw: "absent" }
  check("QZ09 POSITIVE — the agent's tile counts CONTACTS created today (a lead converted to them today counts once, as its contact; an older contact does not)",
    mine?.newContactsToday === 1 && mine?.contactCount === 2 && !("leadsToday" in (mine ?? {})), threw(mine) ?? mine)
  const theirs: any = getAgentStats ? await quiet(() => getAgentStats(U_BETTY)) : { __threw: "absent" }
  check("QZ09 NEGATIVE — an agent's numbers are the SESSION's: asking for another agent's id reads nothing (it used to count any agent the caller named)",
    (theirs?.contactCount ?? 0) === 0 && (theirs?.newContactsToday ?? theirs?.leadsToday ?? 0) === 0 && Array.isArray(theirs?.degraded) && theirs.degraded.length > 0,
    threw(theirs) ?? theirs)

  // The lead desk's own counts (brokerage seat): a converted lead whose deactivation did not land is not lead work twice.
  seat(U_ADM, "broker")
  const getLeadStats = la.getLeadStats as (() => Promise<any>) | undefined
  const st: any = getLeadStats ? await quiet(() => getLeadStats()) : { __threw: "absent" }
  check("QZ09 NEGATIVE — the brokerage lead desk does not count a converted lead a second time (open = 1 of 2 active rows; the other is already a contact)",
    st?.success === true && st?.stats?.total === 1, threw(st) ?? st)
  seat(U_SALLY, "agent", AG_SALLY)
  const agentAsk: any = getLeadStats ? await quiet(() => getLeadStats()) : { __threw: "absent" }
  check("QZ09 NEGATIVE — an agent reads no lead count (the lead desk refuses the seat; not red at base — the gate held already)",
    agentAsk?.success === false && !agentAsk?.stats, threw(agentAsk) ?? agentAsk)
}

// The agent dashboard's radar, rendered.
{
  const React: any = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.React = React
  const Radar = radar.AgentOperatingRadar
  let html = ""
  try {
    html = Radar ? renderToStaticMarkup(React.createElement(Radar, { loading: false, stats: { activeTransactions: 1, pendingGCI: 0, ytdGCI: 0, contactCount: 9, newContactsToday: 3, leadsToday: 3, pendingTasks: 0, upcomingShowings: 0 } })) : ""
  } catch (e) { html = `__threw ${String(e)}` }
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
  check("QZ09 NEGATIVE — the agent radar renders no lead KPI: no \"New Leads Today\", no link to the lead desk",
    html.length > 0 && !html.startsWith("__threw") && !/New Leads Today/i.test(text) && !/href="\/leads"/.test(html), html.startsWith("__threw") ? html : text.slice(0, 300))
  check("QZ09 POSITIVE — the tile says what it counts: \"New Contacts Today\" (3), opening the agent's own contacts",
    /New Contacts Today/.test(text) && /href="\/crm"/.test(html) && / 3 /.test(` ${text} `), text.slice(0, 300))

  // The agent dashboard's hot panel: every row is a contact's score — it must say so and open the contact, not the lead desk.
  const Panel = hot.AgentHotLeadsPanel
  const CONTACT = id("e", 77)
  let ph = ""
  try {
    ph = Panel ? renderToStaticMarkup(React.createElement(Panel, { agentId: AG_SALLY, callingId: null, loading: false,
      onWhisperBridge: async () => {}, onAiVoiceCall: async () => {},
      hotLeads: [{ id: id("d", 1), score: 88, score_factors: { opened_listing_alert: 1 }, contacts: { id: CONTACT, first_name: "Hana", last_name: "Hot", phone: "8505550111" } }] })) : ""
  } catch (e) { ph = `__threw ${String(e)}` }
  const ptext = ph.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
  check("QZ09 NEGATIVE — the agent's hot panel names no lead and links nowhere near the lead desk (it read \"Hot Leads Now\" and each row opened /leads, which refuses an agent)",
    ph.length > 0 && !ph.startsWith("__threw") && !/Hot Leads/i.test(ptext) && !/href="\/leads/.test(ph), ph.startsWith("__threw") ? ph : ptext.slice(0, 300))
  check("QZ09 POSITIVE — the hot panel says \"Hot Contacts Now\" and each row opens that contact's record",
    /Hot Contacts Now/.test(ptext) && ph.includes(`href="/crm/contacts/${CONTACT}"`) && /Hana Hot/.test(ptext), ptext.slice(0, 300))
}

// Supplement (source, comment-stripped): agent-facing words. The lead desk (/leads) is the brokerage's; an agent surface names contacts.
section("QZ09 · supplement — agent-facing labels say contacts (comment-stripped source)")
{
  const agentFiles = [
    "app/dashboard/agent/components/agent-operating-radar.tsx",
    "app/dashboard/agent/components/agent-command-strip.tsx",
    "app/dashboard/agent/components/agent-hot-leads-panel.tsx",
  ]
  const leadKpi = /New Leads Today|leads showing strong intent|Hot Leads Now/
  const hits = agentFiles.filter((f) => leadKpi.test(stripComments(raw(f))))
  const brief = stripComments(raw("lib/intelligence/user-type-briefs/index.ts"))
  const agentBriefHot = /label:\s*"Hot leads",\s*value:\s*agent\.hot_leads/.test(brief) || /handoffs_unclaimed,\s*href:\s*"\/leads"/.test(brief)
  check("QZ09 NEGATIVE — no agent-facing surface labels a contact count as leads or sends the agent to the lead desk (radar, command strip, hot panel, agent brief)",
    hits.length === 0 && !agentBriefHot && brief.length > 0, { hits, agentBriefHot })
  check("POSITIVE CONTROL: the label finder sees the retired wording",
    leadKpi.test(`label: 'New Leads Today'`) && leadKpi.test("            Hot Leads Now") &&
      /handoffs_unclaimed,\s*href:\s*"\/leads"/.test(`{ label: "ISA handoffs", value: agent.isa_overnight.handoffs_unclaimed, href: "/leads" }`) && /label:\s*"Hot leads",\s*value:\s*agent\.hot_leads/.test(`{ label: "Hot leads", value: agent.hot_leads?.length ?? 0 }`))
  // The merged door holds no consent assertion and no second deactivation (the tombstones say where they went).
  const desk = stripComments(raw("app/actions/lead-lifecycle.ts"))
  check("QZ10 NEGATIVE — the lead desk asserts no consent and holds no second deactivation (comment-stripped)",
    desk.length > 0 && !/tcpaConsent\s*:\s*true/.test(desk) && !/\.from\(\s*['"]leads['"]\s*\)\s*\.update\(\s*\{\s*is_active\s*:\s*false/.test(desk))
  check("POSITIVE CONTROL: the consent finder sees the retired assertion",
    /tcpaConsent\s*:\s*true/.test("tcpaConsent: true,             // manual agent-initiated conversion asserts consent"))
}

verdictPrinted = true
if (failed > 0) out(`\nFAILED: ${fails.join(" | ").slice(0, 1500)}`)
out(`\n${passed} passed, ${failed} failed`)
out(failed === 0 ? "WAVE159_QM1_PASS" : "WAVE159_QM1_FAIL")
process.exitCode = failed === 0 ? 0 : 1
out(`BLIND SPOTS: the in-memory client holds no CHECK, trigger, RLS or column type, so "the contact is written" here is not "Postgres accepted it" — a live
  insert can still be refused by a CHECK this fixture does not model (the converter's refusal path is the one the field-carry
  simulator and this guard drive with a named absent column). The race is the in-memory client's interleaving at each await,
  not two Postgres transactions; the compare-and-set's atomicity on live rows is Postgres's UPDATE … WHERE contact_id IS NULL.
  The packets (m1505–m1508) are NOT applied: the post-packet shape is a fixture row carrying the columns, and the contacts
  side's refusal is modelled as 42703 (a live PostgREST answers PGRST204 for an insert; both are handled and both name the
  column). The radar and the hot panel are rendered as static markup with no stylesheet — the words and the links are proved,
  not the look.
  The welcome, the audience push, the kernel events, the CRM sync, the enrichment queue and the person-identity layer are
  recorded stubs; the history carry and the deactivation are real. Live canaries (scripts/canaries/lead.ts, first-touch.ts,
  seller-journey.ts) were not run (no database).
  The link to an existing contact: the match reads are the in-memory client's ilike / in — contacts.phone_digits is a seeded
  value here, generated on live rows, and contacts.phone_secondary has no digits column, so a second line is found only in the
  ~16 common spellings phoneSpellings writes (an unusual spelling is matched by email or the primary line, or not at all). The
  atomicity of link-then-fill is a compensating undo, not one transaction: a process killed between the two writes leaves the
  lead linked with its facts not yet filled (the next retry reads it as "already a contact"). The ledger row is the in-memory
  agent_action_ledger with no m687 CHECK; the automatic lanes' reason code is UNSPECIFIED (no listed code fits an automatic
  conversion, and adding one is a CHECK migration). The send gate: only a send that carries the contact id is matched to the
  contact's line marks — a number-only text or call is answered by the suppression lists alone, as before. The "marks absent
  from the row" refusal is not reachable through PostgREST (an absent column refuses the whole read, which is the path driven
  here). The dialer that places the AI ISA's first call (app/actions/ai-isa/initiate-engagement.ts) never dials the second line at all
  (named in the lane report, not judged here).`)
