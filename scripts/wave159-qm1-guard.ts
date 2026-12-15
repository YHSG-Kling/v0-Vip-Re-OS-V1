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
import { HEADER, executable, firstLine } from "./packet-register"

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
G.__QM1 = { mem: null as MemClient | null, session: null as unknown, events: [] as Row[], welcomes: 0, audience: 0 }

/** The in-memory client, plus `{ count: "exact" }` (the fake does not count): a counted read returns its row count. */
function wrapBuilder(inner: any): any {
  let want: null | "write" | "head" | "rows" = null
  let cur = inner
  const p: any = new Proxy({}, {
    get(_o, k) {
      if (k === "then") {
        return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
          if (want === "write") return cur.select("id").then((r: Row) => res({ data: null, error: r.error ?? null, count: r.error ? null : (Array.isArray(r.data) ? r.data.length : 0) }), rej)
          if (want === "head" || want === "rows") return cur.then((r: Row) => res({ data: want === "head" ? null : r.data, error: r.error ?? null, count: r.error ? null : (Array.isArray(r.data) ? r.data.length : 0) }), rej)
          return cur.then(res, rej)
        }
      }
      return (...args: any[]) => {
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
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => wrapBuilder(t.from(tb)) : t[k]) })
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
  "@/lib/enrichment/contact-enrichment-core": "export async function queueContactEnrichment(){ return { queued: false } }",
  "@/lib/kernel/person-identity": `export async function resolvePerson(){ return { ok: false, reason: "no_identity_anchor" } } export async function linkPersonEvidence(){ return { ok: true } } export async function markPersonConverted(){ return { ok: true } } export async function resolveSurvivorPerson(){ return { ok: false, reason: "fixture" } }`,
}
const SUFFIX_STUBS: Record<string, string> = {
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
  G.__QM1.events = []; G.__QM1.welcomes = 0; G.__QM1.audience = 0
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
check("the doors load: the survivor converter, the lead-desk action, the agent stats action, the capacity read, the lead desk counts, the radar, the hot panel",
  !cc.__err && !ll.__err && !ag.__err && !cap.__err && !la.__err && !radar.__err && !hot.__err,
  { cc: cc.__err, ll: ll.__err, ag: ag.__err, cap: cap.__err, la: la.__err, radar: radar.__err, hot: hot.__err })

const DICT = cc.LEAD_CONTACT_FIELD_DICTIONARY as any
const L_COLS = SCHEMA_SNAPSHOT.leads ?? []
const C_COLS = SCHEMA_SNAPSHOT.contacts ?? []

/** THE PARTITION RULE, as one function: every column of each table in exactly one bucket, shared means both, pending means one. */
function partition(d: any): string[] {
  if (!d || typeof d !== "object") return ["no dictionary is exported"]
  const L = new Set(L_COLS), C = new Set(C_COLS)
  const shared = Object.keys(d.shared ?? {}), pending = Object.entries(d.pending ?? {}) as Array<[string, any]>
  const leadBuckets = new Map<string, string[]>(), contactBuckets = new Map<string, string[]>()
  const put = (m: Map<string, string[]>, c: string, b: string) => m.set(c, [...(m.get(c) ?? []), b])
  for (const c of shared) { put(leadBuckets, c, "shared"); put(contactBuckets, c, "shared") }
  for (const [c, p] of pending) put(p.missing === "contacts" ? leadBuckets : contactBuckets, c, `pending(${p.packet})`)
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
    if (absent.has(c)) problems.push(`${c} is pending but already on ${p.missing} (the packet is applied — make it shared)`)
  }
  for (const [lc, cc2] of Object.entries(d.mapped ?? {}) as Array<[string, string]>) if (!C.has(cc2)) problems.push(`mapped ${lc} → ${cc2}: no such contacts column`)
  return problems
}
/** Every pending column is created by its named packet: a staged file, first line the NOT APPLIED header, naming the column on the
 *  missing table. */
function pendingPackets(d: any): string[] {
  const problems: string[] = []
  const dir = join(ROOT, "supabase/migrations")
  const files = existsSync(dir) ? readdirSync(dir) : []
  for (const [c, p] of Object.entries(d?.pending ?? {}) as Array<[string, any]>) {
    const f = files.find((x) => x.startsWith(`${p.packet}-`) && x.endsWith(".sql"))
    if (!f) { problems.push(`${c}: packet ${p.packet} has no file`); continue }
    const sql = readFileSync(join(dir, f), "utf8")
    if (firstLine(sql) !== HEADER) problems.push(`${f}: first line is not the NOT APPLIED header`)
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
  check(`QZ10 POSITIVE — every person fact on one side only (${pend.length}) is pending in a staged NOT APPLIED owner packet that adds the missing side`,
    pend.length > 0 && pp.length === 0, pp.slice(0, 10))
  if (DICT) {
    const shared = Object.keys(DICT.shared ?? {})
    const leadOnlyPersonFacts = ["tcpa_consent_user_agent", "utm_source", "source_page_url"]
    out(`  · field-diff report: ${shared.length} shared · ${pend.length} pending (${[...new Set(Object.values(DICT.pending).map((p: any) => p.packet))].join(", ")}) · ` +
      `${Object.keys(DICT.mapped ?? {}).length} mapped · ${(DICT.leadOnly ?? []).length} lead pipeline state · ${Object.keys(DICT.setOnContact ?? {}).length} set at conversion · ` +
      `${(DICT.derivedFromEnrichment ?? []).length} derived from the enrichment profile · ${(DICT.contactOnly ?? []).length} client-relationship state`)
    check("QZ10 NEGATIVE — no person fact is filed as one-sided state: the consent device and the campaign tags are pending, never lead-only",
      leadOnlyPersonFacts.every((c) => DICT.pending?.[c] && !(DICT.leadOnly ?? []).includes(c)), leadOnlyPersonFacts.filter((c) => !DICT.pending?.[c]))
  } else check("QZ10 NEGATIVE — no person fact is filed as one-sided state: the consent device and the campaign tags are pending, never lead-only", false, "no dictionary")
  // POSITIVE CONTROL (§2): the same rule finds a dropped column, a doubled column and a pending column whose packet is missing.
  const d0 = DICT ?? { shared: {}, pending: {}, mapped: {}, leadOnly: [], setOnContact: {}, derivedFromEnrichment: [], contactOnly: [] }
  const dropped = { ...d0, leadOnly: (d0.leadOnly ?? []).filter((c: string) => c !== "is_active") }
  const doubled = { ...d0, contactOnly: [...(d0.contactOnly ?? []), "phone_type", "phone_type"] }
  const orphanPending = { ...d0, pending: { ...(d0.pending ?? {}), utm_source: { missing: "contacts", packet: "m9999", group: "source" } } }
  check("POSITIVE CONTROL: the partition rule names a dropped column and a doubled one; the packet rule names a pending column with no packet",
    partition(dropped).some((p) => p.startsWith("leads.is_active")) && partition(doubled).some((p) => p.startsWith("contacts.phone_type")) &&
      pendingPackets(orphanPending).some((p) => p.includes("m9999")))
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
  seller-journey.ts) were not run (no database).`)
