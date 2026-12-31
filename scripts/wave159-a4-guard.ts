#!/usr/bin/env tsx
/**
 * scripts/wave159-a4-guard.ts — WAVE 159 · LANE 159A4: staff, admin, support, training, vendor, marketing-action and
 * notification fan-out doors. One root cause runs through the lane: THE ROSTER IS A ROLE, NOT A REACH — a tenant-admin seat
 * (a team lead, one office's broker) was admitted to every agent's records because of its title. Each door now asks the ONE
 * list scope (lib/auth/agent-work-oversight.ts) or the ONE contact gate (lib/auth/contact-access.ts assertCanActOnContact)
 * before any service read, model call, write or dispatch. This guard DRIVES a representative door of each gate over the
 * in-memory database (scripts/in-memory-supabase.ts), loaded from W159A4_ROOT (default: this tree), so the SAME file run
 * against the pre-wave tree shows each negative case ADMITTED there (the driven negative control the brief asks for).
 *
 * The world: 2 tenants × 2 offices × 2 teams. Tenant A seats: owner (a recorded tenant leadership grant), office-1 broker,
 * office-2 broker admin, two team leads, three agents (team 1, team 2, no team — the last also holds a pinned team_lead GRANT),
 * compliance officer, coordinator (tc), vendor, contact. Tenant B: owner, broker, team lead, agent. Every negative sits beside a
 * positive control; every refused case COUNTS the calls that matter (writes, the model, the provider binding, the engagement
 * engine, the signer) and shows they never happened. No clock, no random id, no sleep: ids are fixed, times are fixed stamps.
 *
 * Stubbed (counted, never a product edit — the seams are listed in STUBS / AUTO_STUBS / FILE_STUBS below): server-only;
 * next/cache; next/headers; lib/supabase/service + lib/supabase/server (the in-memory client; the "session" is G.__A4.as); the
 * model, the ledger, the reply drafter, the engagement engine, the lead-assignment kernel, the phone binding, the provider tool
 * builders. Everything else is the real module. SIMULATED: no live database, no row security, no CHECK or FK, no network.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a4-guard.ts
 * Red at base:  W159A4_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a4-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { stripComments, blankStrings, blankComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"

const ROOT = process.env.W159A4_ROOT || process.cwd()
// FIXTURE MOVED (wave 160 F7 round 2): the partner key is sealed at the save, so the door needs a test encryption key.
process.env.SECRETS_ENCRYPTION_KEY = "a".repeat(64)
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
/** Case ids whose NEGATIVE half was ADMITTED (the defect reproduced) — the base run prints these as its negative control. */
const admitted: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
/** A NEGATIVE case: `refusedOk` must hold on this tree; when it does not, the case id is recorded as ADMITTED. */
function negative(caseId: string, name: string, refusedOk: boolean, detail?: unknown) {
  if (!refusedOk) admitted.push(caseId)
  check(`${caseId} NEGATIVE: ${name}`, refusedOk, detail)
}
/** A case whose rule is owned by a primitive ANOTHER lane is landing (named in `needs`): it is RUN and printed every time; while
 *  the door still admits it the case is HELD (counted, listed under HELD, never a pass); once the primitive lands it passes. */
const held: string[] = []
function heldCase(caseId: string, name: string, refusedOk: boolean, needs: string, detail?: unknown) {
  if (refusedOk) { check(`${caseId} NEGATIVE: ${name}`, true); return }
  held.push(`${caseId} — ${needs}`)
  console.log(`  ⧗ ${caseId} HELD: ${name} — STILL ADMITTED; needs ${needs}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 300)}`}`)
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Comment-stripped AND string-blanked source — a tombstone or a fixture string is never a call site (CLAUDE.md §2). */
const code = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__A4 = { mem: null as MemClient | null, as: null as string | null, hits: [] as Array<{ mod: string; fn: string; args: unknown[] }>, ret: {} as Record<string, unknown>, signed: 0, captured: null as any }
G.__A4.db = () => G.__A4.mem as MemClient
G.__A4.hit = (mod: string, fn: string, args: unknown[]) => {
  G.__A4.hits.push({ mod, fn, args })
  const r = G.__A4.ret[`${mod}#${fn}`] ?? G.__A4.ret[`*#${fn}`]
  return typeof r === "function" ? r(...args) : r
}
const hits = (fn: string) => (G.__A4.hits as Array<{ fn: string }>).filter((h) => h.fn === fn).length
const S = "globalThis.__A4"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){} } } export async function headers(){ return new Map() }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `function withAuth(){ const db = ${S}.db(); return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) } : t[k] }) }
    export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
}
/** Modules replaced by a COUNTING stand-in whose export list is read from the real file (so every importer links). */
const AUTO_STUBS = [
  "@/lib/ai/models", "@/lib/kernel/action-ledger", "@/lib/kernel/tenant-config-reads", "@/lib/external/batchdata-ai-tools",
  "@/lib/external/rentcast-ai-tools", "@/lib/ai-isa/brand-voice-prompt", "@/lib/ai-isa/brand-playbook-context",
  "@/lib/kernel/conversation-memory", "@/lib/ai-isa/customer-context-tools", "@/lib/ai-isa/user-type-tools",
  "@/lib/ai-reply-coach/reply-draft-core", "@/lib/kernel/lead-acquisition-handlers", "@/lib/voice/inbound-number-binding",
  "@/lib/errors/collect-error", "@/lib/ai-isa/stale-contact-detector",
  "@/lib/agents/agent-deactivation", "@/lib/agents/agent-books", "@/lib/kernel/sponsor-conversion",
]
/** Modules kept REAL except the named functions, which become counted stand-ins (`export *` + a local export shadows one name):
 *  a module whose constants other modules read at import time, or whose other exports a driven door needs as written. */
const OVERRIDES: Record<string, string[]> = {
  "@/lib/billing/billing-access": ["mayUseFeature"],
  "@/lib/providers/elevenlabs/client": ["elevenLabsVoiceDeleter"],
  "@/lib/voice/elevenlabs-tts": ["synthesizeSpeechStream"],
  "@/lib/voice/voice-resolver": ["resolveSelfVoice"],
  // The community publish (the YouTube rail) and the tenant settings writer: counted, never run.
  "@/lib/video/community-video-publish": ["publishCommunityVideo"],
  "@/lib/settings/brokerage-settings-merge": ["mergeBrokerageSettings"],
}
/** The same, keyed by the FILE (reached through a relative import too): the contact engagement engine. */
const FILE_STUBS = ["app/actions/ai-isa/engage-contact.ts"]
function exportNames(file: string): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !/^type\s/.test(part.trim())) names.add(n) }
  return [...names]
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const autoCache: Record<string, string> = {}
function stubFor(label: string, realFile: string): string {
  if (autoCache[label]) return autoCache[label]
  const lines = exportNames(realFile).map((n) => `export const ${n} = (...a) => ${S}.hit(${JSON.stringify(label)}, ${JSON.stringify(n)}, a)`)
  autoCache[label] = lines.join("\n") + "\nexport default {}"
  return autoCache[label]
}
const fileStubOf = (url: string): string | null => {
  if (!url.startsWith("file:")) return null
  const rel = relative(ROOT, fileURLToPath(url)).split("\\").join("/")
  return FILE_STUBS.includes(rel) ? rel : null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (AUTO_STUBS.includes(spec)) { const real = aliasPath(spec.slice(2)); if (real) return { url: dataUrl(stubFor(spec, real)), shortCircuit: true } }
    if (OVERRIDES[spec]) {
      const real = aliasPath(spec.slice(2))
      if (real) {
        const own = OVERRIDES[spec].map((n) => `export const ${n} = (...a) => ${S}.hit(${JSON.stringify(spec)}, ${JSON.stringify(n)}, a)`)
        return { url: dataUrl(`export * from ${JSON.stringify(pathToFileURL(real).href)}\n${own.join("\n")}`), shortCircuit: true }
      }
    }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const resolved = a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
    const fs = fileStubOf(resolved.url)
    return fs ? { url: dataUrl(stubFor(fs, join(ROOT, fs))), shortCircuit: true } : resolved
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.stack ?? e).slice(0, 900) } } }
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}

// ── the world: 2 tenants × 2 offices × 2 teams (fixed uuid-shaped ids) ───────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3), TB2 = id("3", 4)
const U = {
  OWNA: id("a", 1), BRKA1: id("a", 3), BRKA2: id("a", 4), LEADA1: id("a", 5), LEADA2: id("a", 6),
  AGA1: id("a", 7), AGA2: id("a", 8), AGA3: id("a", 9), COA: id("a", 10), TCA: id("a", 12), VENA: id("a", 13), CONA: id("a", 14),
  OWNB: id("b", 1), BRKB1: id("b", 2), LEADB1: id("b", 3), AGB1: id("b", 4),
  // The G159-02 matrix seats: an owner with NO recorded grant, an owner whose grant was REVOKED, a human ISA, platform staff.
  OWNA_NOGRANT: id("a", 15), OWNA_REVOKED: id("a", 16), ISAA: id("a", 17), PSTAFF: id("a", 20),
  // Resume (159A0's primitives): a TENANT seat typed `admin` (the tenant roster's word), the OWNER OF RECORD (the tenant-creation
  // record names them; no grant row yet — OC-1), and platform staff whose platform role was REVOKED (OC-7).
  ADMA: id("a", 18), OWNA_REC: id("a", 19), PSTAFF_REVOKED: id("a", 21),
}
const TCR = id("8", 21)
const VID = { A1: id("7", 31), A2: id("7", 32) }
const VID_V = { A1: "2026-03-01T00:00:00.000Z", A2: "2026-03-02T00:00:00.000Z" }
const AG = { LA1: id("c", 1), LA2: id("c", 2), A1: id("c", 3), A2: id("c", 4), A3: id("c", 5), BRKA1: id("c", 6), B1: id("c", 7), LB1: id("c", 8), OWN: id("c", 9), CO: id("c", 10), TC: id("c", 11), OWNREC: id("c", 12) }
const C = { A1: id("e", 1), A1B: id("e", 2), A2: id("e", 3), A3: id("e", 4), B1: id("e", 5) }
const TX = { A1: id("d", 1), A2: id("d", 2), B1: id("d", 3) }
const LEAD = { POOL: id("4", 1), A1: id("4", 2) }
const FC = { A1: id("6", 1), A2: id("6", 2), B1: id("6", 3) }
const DOC = { A1: id("7", 1), A2: id("7", 2) }
const DOC_PATH = { A1: `${BA}/contacts/${C.A1}/inspection.pdf`, A2: `${BA}/contacts/${C.A2}/inspection.pdf` }
const XF = { A1A3: id("f", 1), A2A1: id("f", 2) }
const IMG = { A1: id("f", 11), A2: id("f", 12), PLATFORM: id("f", 13) }
const OLD = "2020-01-01T00:00:00.000Z", FAR = "2999-01-01T00:00:00.000Z"

/** OWNER SQL m1350 (contacts.isa_user_id) is NOT applied live: by default the world lacks the column, as the live database does.
 *  `m1350: true` simulates the packet applied (SIMULATED) — to show the door honours an ISA assignment once it exists. */
function world(docRef: (path: string) => string, opts: { m1350?: boolean } = {}): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, first_name: t, last_name: "Seat", email: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true, ytd_gci: 1000, ytd_transactions: 1 })
  const contact = (cid: string, b: string, agent_id: string | null, last: string, team_id: string | null, location_id: string | null): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, team_id, location_id, first_name: "Pat", last_name: last, email: `${last.toLowerCase()}@example.test`, phone: null, contact_type: "buyer", contact_persona: null, status: "active", last_contacted_at: OLD, contact_user_id: null })
  const tx = (tid: string, b: string, agent_id: string): Row => ({ id: tid, brokerage_id: b, agent_id, deal_name: `Deal ${tid.slice(-2)}`, status: "active", stage: "inspection", close_date: FAR, purchase_price: 500000, health_score: 80 })
  const doc = (did: string, cid: string, uploader: string, path: string): Row => ({ id: did, brokerage_id: BA, transaction_id: null, contact_id: cid, uploaded_by: uploader, client_visible: false, document_url: docRef(path) })
  return memSupabase({
    brokerages: [
      // Tenant A's creation record names its owner of record (lib/kernel/tenant-creation.ts persistProvisioningRecord).
      { id: BA, plan_tier: "multi_location", name: "Alpha Realty", status: "active", billing_metadata: { provisioning: { owner_user_id: U.OWNA_REC } } },
      { id: BB, plan_tier: "multi_location", name: "Beta Homes", status: "active" },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", name: "Office one" }, { id: LA2, brokerage_id: BA, status: "active", name: "Office two" },
      { id: LB1, brokerage_id: BB, status: "active", name: "B one" }, { id: LB2, brokerage_id: BB, status: "active", name: "B two" },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEADA1, deleted_at: null, name: "Team one" }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEADA2, deleted_at: null, name: "Team two" },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: U.LEADB1, deleted_at: null, name: "B team" }, { id: TB2, brokerage_id: BB, location_id: LB2, team_lead_id: null, deleted_at: null, name: "B team two" },
    ],
    users: [
      usr(U.OWNA, BA, "broker_owner"), usr(U.BRKA1, BA, "broker", LA1), usr(U.BRKA2, BA, "broker_admin", LA2),
      usr(U.LEADA1, BA, "team_lead"), usr(U.LEADA2, BA, "team_lead"), usr(U.AGA1, BA, "agent", LA1, TA1), usr(U.AGA2, BA, "agent", LA2, TA2),
      usr(U.AGA3, BA, "agent", LA1), usr(U.COA, BA, "compliance_officer"), usr(U.TCA, BA, "tc"), usr(U.VENA, BA, "vendor"), usr(U.CONA, BA, "contact"),
      usr(U.OWNB, BB, "broker_owner"), usr(U.BRKB1, BB, "broker", LB1), usr(U.LEADB1, BB, "team_lead"), usr(U.AGB1, BB, "agent", LB1, TB1),
      usr(U.OWNA_NOGRANT, BA, "broker_owner"), usr(U.OWNA_REVOKED, BA, "broker_owner"), usr(U.ISAA, BA, "isa"),
      { ...usr(U.PSTAFF, BA, "admin"), brokerage_id: null, platform_role: "marketing" },
      usr(U.ADMA, BA, "admin"), usr(U.OWNA_REC, BA, "broker_owner"),
      { ...usr(U.PSTAFF_REVOKED, BA, "admin"), brokerage_id: null, platform_role: null },
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U.OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U.OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 3), brokerage_id: BA, user_id: U.OWNA_REVOKED, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: OLD },
      // The compliance officer's recorded grant: office 1 (OC-4 — a compliance write lands only inside the officer's grant).
      { id: id("9", 4), brokerage_id: BA, user_id: U.COA, scope_kind: "location", location_id: LA1, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AG.LA1, U.LEADA1, BA, TA1, LA1), ag(AG.LA2, U.LEADA2, BA, TA2, LA2), ag(AG.A1, U.AGA1, BA, TA1, LA1), ag(AG.A2, U.AGA2, BA, TA2, LA2),
      ag(AG.A3, U.AGA3, BA, null, LA1), ag(AG.BRKA1, U.BRKA1, BA, null, LA1), ag(AG.OWN, U.OWNA, BA, null, null), ag(AG.CO, U.COA, BA, null, null),
      ag(AG.TC, U.TCA, BA, null, LA1), ag(AG.B1, U.AGB1, BB, TB1, LB1), ag(AG.LB1, U.LEADB1, BB, TB1, LB1), ag(AG.OWNREC, U.OWNA_REC, BA, null, null),
    ],
    // Agent A3 (user_type `agent`) holds a team_lead GRANT pinned to tenant A — the coordinated-posting finding's seat.
    user_role_assignments: [{ id: id("8", 1), user_id: U.AGA3, brokerage_id: BA, role: "team_lead", vendor_id: null, agent_id: AG.A3 }],
    // The coordinator works deal A2 (transactions.coordinator_id) and is assigned that deal's client (contacts.tc_user_id) — OC-5.
    team_members: [], transaction_coordinators: [{ id: TCR, brokerage_id: BA, user_id: U.TCA, is_active: true, display_name: "Coordinator" }], transaction_assignments: [],
    contacts: [
      contact(C.A1, BA, AG.A1, "Garcia", TA1, LA1), contact(C.A1B, BA, AG.A1, "Garcia-Lopez", TA1, LA1), { ...contact(C.A2, BA, AG.A2, "Garcia", TA2, LA2), tc_user_id: U.TCA },
      contact(C.A3, BA, AG.A3, "Nguyen", null, LA1), contact(C.B1, BB, AG.B1, "Garcia", TB1, LB1),
    ],
    transactions: [tx(TX.A1, BA, AG.A1), { ...tx(TX.A2, BA, AG.A2), coordinator_id: TCR }, tx(TX.B1, BB, AG.B1)],
    // Two community videos: one by an office-1 agent, one by an office-2 agent (each with its version stamp).
    ai_video_projects: [
      { id: VID.A1, brokerage_id: BA, agent_id: AG.A1, title: "Spring market update", updated_at: VID_V.A1 },
      { id: VID.A2, brokerage_id: BA, agent_id: AG.A2, title: "Office two open house", updated_at: VID_V.A2 },
    ],
    superadmin_audit_log: [],
    leads: [
      { id: LEAD.POOL, brokerage_id: BA, agent_id: null, is_active: true, created_at: OLD, first_name: "Pool", last_name: "Lead", email: "pool@example.test", phone: null, lead_stage: "qualified", lifecycle_state: "consented", lead_score: 70, source: "web" },
      { id: LEAD.A1, brokerage_id: BA, agent_id: AG.A1, is_active: true, created_at: OLD, first_name: "Lee", last_name: "Lead", email: "lee@example.test", phone: null, lead_stage: "new", lifecycle_state: "new", lead_score: 10, source: "web" },
    ],
    fraud_incident_cases: [
      { id: FC.A1, brokerage_id: BA, reporter_user_id: U.AGA1, status: "submitted", created_at: "2026-01-02T00:00:00.000Z" },
      { id: FC.A2, brokerage_id: BA, reporter_user_id: U.AGA2, status: "submitted", created_at: "2026-01-03T00:00:00.000Z" },
      { id: FC.B1, brokerage_id: BB, reporter_user_id: U.AGB1, status: "submitted", created_at: "2026-01-04T00:00:00.000Z" },
    ],
    client_documents: [doc(DOC.A1, C.A1, U.AGA1, DOC_PATH.A1), doc(DOC.A2, C.A2, U.AGA2, DOC_PATH.A2)],
    conversations: [{ id: id("5", 1), brokerage_id: BA, contact_id: C.A1, type: "sms", last_message_at: FAR }, { id: id("5", 2), brokerage_id: BA, contact_id: C.A2, type: "sms", last_message_at: FAR }],
    messages: [], chat_sessions: [], chat_messages: [], client_portal_messages: [], activities: [], tasks: [], lifecycle_events: [],
    ai_identity_profiles: [], global_settings: [], vendors: [{ id: id("8", 9), brokerage_id: BA, user_id: U.VENA, name: "Fixture Inspections", category: "inspector", is_active: true }],
    // The agents' cloned voices and their live consents (Twin Studio's withdrawal door).
    agent_voice_profiles: [
      { id: id("7", 11), agent_id: AG.A1, brokerage_id: BA, elevenlabs_voice_id: "clone-voice-a1", training_status: "ready", is_default: true },
      { id: id("7", 12), agent_id: AG.A2, brokerage_id: BA, elevenlabs_voice_id: "clone-voice-a2", training_status: "ready", is_default: true },
    ],
    agent_voice_consents: [
      { id: id("7", 21), brokerage_id: BA, agent_id: AG.A1, elevenlabs_voice_id: "clone-voice-a1", consented_by_user_id: U.AGA1, voice_owner_user_id: U.AGA1, source: "enrollment", revoked_at: null, revoked_by_user_id: null, created_at: OLD },
      { id: id("7", 22), brokerage_id: BA, agent_id: AG.A2, elevenlabs_voice_id: "clone-voice-a2", consented_by_user_id: U.AGA2, voice_owner_user_id: U.AGA2, source: "enrollment", revoked_at: null, revoked_by_user_id: null, created_at: OLD },
    ],
    narration_cache: [], agent_avatar_assets: [], ai_isa_settings: [],
    // Two open temporary book transfers: one inside office 1, one out of office 2.
    agent_book_transfers: [
      { id: XF.A1A3, brokerage_id: BA, from_agent_id: AG.A1, to_agent_id: AG.A3, status: "active" },
      { id: XF.A2A1, brokerage_id: BA, from_agent_id: AG.A2, to_agent_id: AG.A1, status: "active" },
    ],
    // Library images: two saved by agents of different offices, one platform-wide.
    marketing_assets: [
      { id: IMG.A1, asset_type: "image", visibility_scope: "brokerage", brokerage_id: BA, created_by: U.AGA1 },
      { id: IMG.A2, asset_type: "image", visibility_scope: "brokerage", brokerage_id: BA, created_by: U.AGA2 },
      { id: IMG.PLATFORM, asset_type: "image", visibility_scope: "platform", brokerage_id: null, created_by: U.PSTAFF },
    ],
  }, { uuidIds: true, missingColumns: opts.m1350 ? {} : { contacts: ["isa_user_id"] } })
}

/** The counted seams' default answers: the ledger RUNS the step it wraps; the drafter, the engine and the kernel succeed — so a
 *  POSITIVE case shows the door reaching them, and a NEGATIVE case shows it never did. */
const DEFAULT_RET: Record<string, unknown> = {
  "@/lib/kernel/action-ledger#withActionLedger": (_c: unknown, run: () => unknown) => run(),
  "@/lib/kernel/action-ledger#ledgerSessionAction": (_c: unknown, run: () => unknown) => run(),
  "@/lib/kernel/action-ledger#ledgerToolCall": (_c: unknown, run: () => unknown) => run(),
  "@/lib/kernel/action-ledger#governanceRecord": () => ({}),
  "@/lib/kernel/tenant-config-reads#evaluateTenantOutbound": async () => ({ allowed: true, violations: [] }),
  "@/lib/billing/billing-access#mayUseFeature": async () => ({ allowed: true }),
  "@/lib/ai/models#streamTextRouted": async (opts: any) => { G.__A4.captured = opts; return { toUIMessageStreamResponse: () => new Response("ok", { status: 200 }) } },
  "@/lib/external/batchdata-ai-tools#batchDataMcpTools": async () => ({}),
  "@/lib/external/rentcast-ai-tools#rentCastMcpTools": async () => ({}),
  "@/lib/ai-isa/brand-voice-prompt#loadBrandVoicePrompt": async () => ({ assistantName: "Alex", personaLabel: null, tone: null, formalityLevel: null }),
  "@/lib/ai-isa/brand-playbook-context#loadBrandPlaybookContext": async () => null,
  "@/lib/kernel/conversation-memory#loadContactMemoryForPrompt": async () => null,
  "@/lib/kernel/conversation-memory#contactMemoryPromptSection": () => "",
  "@/lib/ai-isa/customer-context-tools#writeFollowUpActivity": async () => ({ success: true, activityId: "activity-fixture", scheduledAt: FAR }),
  "@/lib/ai-isa/customer-context-tools#buildCustomerFreeTools": async () => ({}),
  "@/lib/ai-isa/user-type-tools#buildUserTypeSeatTools": () => ({}),
  "@/lib/ai-reply-coach/reply-draft-core#generateAIReplyDraftForTenant": async () => ({ success: true, draftId: "draft-fixture", draftBody: "Thanks — yes, Tuesday works." }),
  "@/lib/kernel/lead-acquisition-handlers#handleLeadAssigned": async () => ({ ok: true }),
  "@/lib/voice/inbound-number-binding#applyInboundCallBinding": async () => ({ ok: true, applied: false }),
  "@/lib/errors/collect-error#collectError": async () => undefined,
  "@/lib/ai-isa/stale-contact-detector#detectStaleContacts": async () => [],
  "app/actions/ai-isa/engage-contact.ts#engageContact": async () => ({ success: true, channel: "email" }),
  "app/actions/ai-isa/engage-contact.ts#toggleContactAIISA": async () => ({ success: true }),
  "@/lib/agents/agent-deactivation#planAgentDeactivation": async () => ({ agentId: "fixture", items: [] }),
  "@/lib/agents/agent-deactivation#executeAgentDeactivation": async () => ({ ok: true }),
  "@/lib/agents/agent-books#reassignAgentBooks": async () => ({ ok: true, moved: 1 }),
  "@/lib/agents/agent-books#revertBookTransfer": async () => ({ ok: true }),
  "@/lib/agents/agent-books#listBookTransfers": async () => ({ ok: true, transfers: [
    { id: XF.A1A3, fromAgentId: AG.A1, toAgentId: AG.A3, scope: "temporary", status: "active" },
    { id: XF.A2A1, fromAgentId: AG.A2, toAgentId: AG.A1, scope: "temporary", status: "active" },
  ] }),
  "@/lib/kernel/sponsor-conversion#issueSponsorConversionOffers": async () => ({ ok: true, issued: 0 }),
  // The provider's voice deletion: the deleter answers 200 and each call is counted as provider#deleteVoice.
  "@/lib/providers/elevenlabs/client#elevenLabsVoiceDeleter": () => async (voiceId: string) => { G.__A4.hit("provider", "deleteVoice", [voiceId]); return { httpStatus: 200, body: { status: "ok" } } },
  "@/lib/voice/elevenlabs-tts#synthesizeSpeechStream": async () => ({ success: true, response: new Response("audio") }),
  "@/lib/voice/voice-resolver#resolveSelfVoice": async () => ({ voiceId: "clone-voice-a1", source: "agent_clone" }),
  "@/lib/video/community-video-publish#publishCommunityVideo": async () => ({ ok: true, socialPostId: "post-fixture", alreadyQueued: false, topicTitle: "Fixture topic" }),
  "@/lib/settings/brokerage-settings-merge#mergeBrokerageSettings": async () => ({ ok: true }),
}
let sduMod: any = null
const reset = (opts: { m1350?: boolean } = {}) => {
  const ref = (p: string) => (sduMod && typeof sduMod.toDocumentRef === "function" ? sduMod.toDocumentRef("documents", p) : `documents/${p}`)
  const m = world(ref, opts) as any
  const from0 = m.from.bind(m)
  // The in-memory client has no case-sensitive `.like`; the door's legacy-URL lookup is answered with its `.ilike`.
  m.from = (t: string) => { const b = from0(t); if (typeof b.like !== "function") b.like = (c: string, p: string) => b.ilike(c, p); return b }
  m.storage = { from: (bucket: string) => ({
    list: async () => ({ data: [], error: null }),
    upload: async (p: string) => ({ data: { path: p }, error: null }),
    createSignedUrl: async (p: string) => { G.__A4.signed++; return { data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null } },
    getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
  }) }
  G.__A4.mem = m; G.__A4.hits = []; G.__A4.ret = { ...DEFAULT_RET }; G.__A4.as = null; G.__A4.signed = 0; G.__A4.captured = null
}
const T = (t: string): Row[] => ((G.__A4.mem as MemClient).tables[t] ?? [])
const writes = (t: string, op?: string) => (G.__A4.mem as MemClient).writes.filter((w) => w.table === t && (!op || w.op === op) && w.matched > 0).length
const as = (uid: string | null) => { G.__A4.as = uid }

// ═══ §CH — the staff copilot: app/api/internal/ai-chat/route.ts POST (its tools are the model's arms) ════════════════════════
async function chat(uid: string): Promise<{ status: number; system: string; tools: Record<string, any> | null; err?: string }> {
  const mod = await load("app/api/internal/ai-chat/route.ts")
  if (mod.__err) return { status: 0, system: "", tools: null, err: mod.__err }
  as(uid); G.__A4.captured = null
  const req = { headers: new Map<string, string>(), json: async () => ({ messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Help me with my book." }] }] }) }
  const res: any = await quiet(() => mod.POST(req as never))
  if (res?.__threw) return { status: 0, system: "", tools: null, err: res.__threw }
  const cap = G.__A4.captured
  return { status: Number(res?.status ?? 0), system: String(cap?.system ?? ""), tools: (cap?.tools ?? null) as Record<string, any> | null }
}
async function tool(uid: string, name: string, input: Record<string, unknown>): Promise<any> {
  const c = await chat(uid)
  const t = c.tools?.[name]
  if (!t?.execute) return { __missing: `${name} not mounted (${c.err ?? c.status})` }
  return quiet(() => t.execute(input, { toolCallId: "call-fixture", messages: [] }))
}

async function sectionChat() {
  section("§CH · app/api/internal/ai-chat/route.ts — the copilot's contact tools, its search and its broker context (DRIVEN, SIMULATED)")
  reset()
  const probe = await chat(U.AGA1)
  check("CH-0 the copilot route loads and mounts the staff toolkit for an agent (the model seam captured its tools)", !!probe.tools?.update_contact_status && !!probe.tools?.lookup_contact, probe.err ?? probe.status)

  reset()
  let r = await tool(U.LEADA1, "update_contact_status", { contact_id: C.A1, status: "inactive", notes: null })
  check("CH-1 POSITIVE: team lead A1 marks a client of their own team's agent — ONE contact write", r?.success === true && writes("contacts", "update") === 1, { r, w: writes("contacts", "update") })
  reset()
  r = await tool(U.LEADA1, "update_contact_status", { contact_id: C.A2, status: "inactive", notes: null })
  negative("CH-1", "team lead A1 marking a client of TEAM 2 is refused — ZERO contact writes, the row untouched",
    r?.success !== true && writes("contacts", "update") === 0 && T("contacts").find((c) => c.id === C.A2)?.status === "active", { r, w: writes("contacts", "update") })

  reset()
  r = await tool(U.BRKA1, "send_portal_message", { contact_id: C.A1, message_body: "Your inspection is booked for Tuesday." })
  check("CH-2 POSITIVE: the office-1 broker messages an office-1 client — ONE portal message written", r?.success === true && T("client_portal_messages").length === 1, { r, n: T("client_portal_messages").length })
  reset()
  r = await tool(U.BRKA1, "send_portal_message", { contact_id: C.A2, message_body: "Following up on the house." })
  negative("CH-2", "the office-1 broker messaging an OFFICE-2 client is refused — ZERO portal messages, ZERO ledger runs",
    r?.success !== true && T("client_portal_messages").length === 0 && hits("withActionLedger") === 0, { r, n: T("client_portal_messages").length, ledger: hits("withActionLedger") })

  reset()
  r = await tool(U.AGA1, "draft_ai_reply", { contact_id: C.A1 })
  check("CH-3 POSITIVE: agent A1 drafts a reply to their own client — the drafter (the model) runs ONCE", r?.success === true && hits("generateAIReplyDraftForTenant") === 1, { r, drafts: hits("generateAIReplyDraftForTenant") })
  reset()
  r = await tool(U.LEADA1, "draft_ai_reply", { contact_id: C.A2 })
  negative("CH-3", "team lead A1 drafting for a TEAM-2 client is refused — the drafter (the model) runs ZERO times", r?.success !== true && hits("generateAIReplyDraftForTenant") === 0, { r, drafts: hits("generateAIReplyDraftForTenant") })

  reset()
  r = await tool(U.LEADA1, "schedule_follow_up", { contact_id: C.A1, activity_type: "call", scheduled_at: FAR, notes: null, title: "Call Pat" })
  check("CH-4 POSITIVE: team lead A1 schedules a follow-up with a team-1 client — the activity writer runs ONCE", r?.success === true && hits("writeFollowUpActivity") === 1, { r })
  reset()
  r = await tool(U.LEADA1, "schedule_follow_up", { contact_id: C.A2, activity_type: "call", scheduled_at: FAR, notes: null, title: "Call Pat" })
  negative("CH-4", "team lead A1 scheduling against a TEAM-2 client is refused — the activity writer runs ZERO times", r?.success !== true && hits("writeFollowUpActivity") === 0, { r })

  reset()
  r = await tool(U.LEADA1, "log_activity", { contact_id: C.A2, transaction_id: null, activity_type: "call", title: "Talked", notes: "Left a message" })
  negative("CH-5", "team lead A1 logging an activity against a TEAM-2 client is refused — ZERO activity rows", r?.success !== true && T("activities").length === 0, { r, n: T("activities").length })
  reset()
  r = await tool(U.LEADA1, "log_activity", { contact_id: C.A1, transaction_id: null, activity_type: "call", title: "Talked", notes: "Left a message" })
  check("CH-5 POSITIVE: the same log against a team-1 client writes ONE activity row", r?.success === true && T("activities").length === 1, { r })

  reset()
  r = await tool(U.LEADA1, "lookup_contact", { query: "Garcia" })
  const leadFound = ((r?.matches ?? []) as Array<{ contact_id: string }>).map((m) => m.contact_id)
  check("CH-6 POSITIVE: team lead A1's search finds team 1's Garcias", leadFound.includes(C.A1) && leadFound.includes(C.A1B), { leadFound, r })
  negative("CH-6", "team lead A1's search never lists TEAM 2's Garcia (same tenant) or tenant B's", !leadFound.includes(C.A2) && !leadFound.includes(C.B1), { leadFound })
  reset()
  r = await tool(U.OWNA, "lookup_contact", { query: "Garcia" })
  const ownFound = ((r?.matches ?? []) as Array<{ contact_id: string }>).map((m) => m.contact_id)
  check("CH-7 POSITIVE: the tenant owner's search covers both offices and never tenant B", ownFound.includes(C.A1) && ownFound.includes(C.A2) && !ownFound.includes(C.B1), { ownFound })
  reset()
  r = await tool(U.TCA, "lookup_contact", { query: "Garcia" })
  const tcFound = ((r?.matches ?? []) as Array<{ contact_id: string }>).map((m) => m.contact_id)
  // OC-5 (159A0's resolveAssignedWork): a coordinator's search lists the contacts ASSIGNED to them (contacts.tc_user_id) — A2's
  // client is theirs (they coordinate deal A2); A1's Garcia is no one they were assigned.
  negative("CH-8", "a coordinator (tc) never lists a Garcia NOT assigned to them (agent A1's client) through the copilot search", r?.__missing === undefined && !tcFound.includes(C.A1) && !tcFound.includes(C.B1), { tcFound })
  check("CH-8 POSITIVE: the coordinator's search lists the client ASSIGNED to them (deal A2's client)", tcFound.includes(C.A2), { tcFound, r })

  reset()
  const brk = await chat(U.BRKA1)
  check("CH-9 POSITIVE: the office-1 broker's context carries office 1's deal", brk.system.includes(TX.A1), brk.err ?? brk.status)
  negative("CH-9", "the office-1 broker's context carries NO office-2 agent and NO office-2 deal (was: every agent's GCI and every open deal of the tenant)",
    brk.system.length > 0 && !brk.system.includes(TX.A2) && !brk.system.includes(AG.A2), { hasTxA2: brk.system.includes(TX.A2), hasAgA2: brk.system.includes(AG.A2) })
  reset()
  const own = await chat(U.OWNA)
  check("CH-10 POSITIVE: the owner's context carries both offices' deals and never tenant B's", own.system.includes(TX.A1) && own.system.includes(TX.A2) && !own.system.includes(TX.B1), own.err ?? own.status)
}

// ═══ §ST — the stale queue (handed over by 159A3): reengageStaleContact, loadStaleQueue, claimStaleLead ════════════════════
async function sectionStale() {
  section("§ST · app/dashboard/stale/actions.ts + app/actions/ai-isa/initiate-contact-engagement.ts (DRIVEN; the engine is a counted seam)")
  const st = await load("app/dashboard/stale/actions.ts")
  if (st.__err) { check("the stale actions load", false, st.__err); return }
  reset(); as(U.AGA2)
  let r: any = await quiet(() => st.reengageStaleContact(C.A2))
  check("ST-1 POSITIVE: agent A2 re-engages their own stale client — the engagement engine runs ONCE", r?.success === true && hits("engageContact") === 1, { r, engine: hits("engageContact") })
  reset(); as(U.LEADA1)
  r = await quiet(() => st.reengageStaleContact(C.A2))
  negative("ST-1", "team lead A1 re-engaging a TEAM-2 client is refused — the engagement engine (a call, a voice drop, an SMS, an email) runs ZERO times", r?.success !== true && hits("engageContact") === 0, { r, engine: hits("engageContact") })
  reset(); as(U.AGA1)
  r = await quiet(() => st.reengageStaleContact(C.A2))
  negative("ST-2", "agent A1 re-engaging ANOTHER agent's client is refused — ZERO engine runs", r?.success !== true && hits("engageContact") === 0, { r })

  reset(); as(U.OWNA)
  let q: any = await quiet(() => st.loadStaleQueue())
  check("ST-3 POSITIVE: the owner (the lead desk, brokerage scope) sees the brokerage's unassigned stale lead", q?.data?.isBroker === true && (q?.data?.unassignedStaleLeads ?? []).some((l: any) => l.id === LEAD.POOL), q)
  reset(); as(U.COA)
  q = await quiet(() => st.loadStaleQueue())
  negative("ST-3", "the compliance officer (NOT on the lead desk, CLAUDE.md §4/§5) sees NO unassigned lead and no broker view", !!q?.data && q.data.isBroker === false && (q.data.unassignedStaleLeads ?? []).length === 0, q)
  reset(); as(U.LEADA1)
  q = await quiet(() => st.loadStaleQueue())
  negative("ST-4", "team lead A1 of a multi-team tenant does not hold the brokerage's unassigned pool", !!q?.data && (q.data.unassignedStaleLeads ?? []).length === 0, q)

  reset(); as(U.OWNA)
  r = await quiet(() => st.claimStaleLead(LEAD.POOL))
  check("ST-5 POSITIVE: the owner assigns the qualified pool lead — the assignment kernel runs ONCE", r?.success === true && hits("handleLeadAssigned") === 1, { r })
  reset(); as(U.COA)
  r = await quiet(() => st.claimStaleLead(LEAD.POOL))
  negative("ST-5", "the compliance officer claiming the pool lead is refused — the assignment kernel runs ZERO times", r?.success !== true && hits("handleLeadAssigned") === 0, { r })
}

// ═══ §AI — the assistant identity: app/actions/ai-identity.ts saveAIIdentityProfile + the widget's saveAIIdentity ══════════
const profile = (scopeType: string, scopeId: string, extra: Record<string, unknown> = {}) => ({
  scopeType, scopeId, assistantName: "Nova", personaLabel: "Assistant", tone: "warm", formalityLevel: "formal",
  objectionLibrary: [], faqKnowledge: [], prohibitedLanguage: [], escalationRules: {}, followupStyle: "gentle", ...extra,
})
async function sectionIdentity() {
  section("§AI · app/actions/ai-identity.ts saveAIIdentityProfile + app/dashboard/settings/widget/actions.ts saveAIIdentity (DRIVEN)")
  const ai = await load("app/actions/ai-identity.ts")
  if (ai.__err) { check("ai-identity loads", false, ai.__err); return }
  const saved = () => T("ai_identity_profiles").length
  reset(); as(U.OWNA)
  let r: any = await quiet(() => ai.saveAIIdentityProfile(profile("brokerage", BA, { aiAnswerCalls: true })))
  check("AI-1 POSITIVE: the owner sets the brokerage's assistant and switches on the AI receptionist — ONE profile, ONE phone binding", r?.success === true && saved() === 1 && hits("applyInboundCallBinding") === 1, { r, saved: saved(), binding: hits("applyInboundCallBinding") })
  reset(); as(U.AGA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("brokerage", BA, { aiAnswerCalls: true })))
  negative("AI-1", "an AGENT rewriting the BROKERAGE's assistant (and its receptionist) is refused — ZERO profiles, ZERO phone bindings", r?.success !== true && saved() === 0 && hits("applyInboundCallBinding") === 0, { r, saved: saved() })
  reset(); as(U.BRKA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("brokerage", BA)))
  negative("AI-2", "the office-1 broker of a multi-office tenant setting the brokerage's assistant is refused — ZERO profiles", r?.success !== true && saved() === 0, { r })
  reset(); as(U.LEADA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("team", TA1)))
  check("AI-3 POSITIVE: team lead A1 sets team 1's assistant — ONE profile", r?.success === true && saved() === 1, { r })
  reset(); as(U.LEADA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("team", TA2)))
  negative("AI-3", "team lead A1 setting TEAM 2's assistant is refused — ZERO profiles", r?.success !== true && saved() === 0, { r })
  reset(); as(U.AGA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("agent", AG.A1)))
  check("AI-4 POSITIVE: agent A1 sets their own assistant — ONE profile", r?.success === true && saved() === 1, { r })
  reset(); as(U.AGA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("agent", AG.A2)))
  negative("AI-4", "agent A1 setting ANOTHER agent's assistant is refused — ZERO profiles", r?.success !== true && saved() === 0, { r })
  reset(); as(U.BRKA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("agent", AG.A3)))
  check("AI-5 POSITIVE: the office-1 broker sets an office-1 agent's assistant — ONE profile", r?.success === true && saved() === 1, { r })
  reset(); as(U.BRKA1)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("agent", AG.A2)))
  negative("AI-5", "the office-1 broker setting an OFFICE-2 agent's assistant is refused — ZERO profiles", r?.success !== true && saved() === 0, { r })
  reset(); as(U.VENA)
  r = await quiet(() => ai.saveAIIdentityProfile(profile("brokerage", BA)))
  check("AI-6 (both trees): a vendor seat never saves an assistant — ZERO profiles", r?.success !== true && saved() === 0, { r })

  const wd = await load("app/dashboard/settings/widget/actions.ts")
  if (wd.__err) { check("the widget actions load", false, wd.__err); return }
  const widget = (agentId: string | null) => wd.saveAIIdentity({ identityId: null, agentId, brokerageId: BA, assistantName: "Nova", personaLabel: "Assistant", tone: "warm", formalityLevel: "formal", welcomeMessage: "Hi!", followupStyle: "gentle" })
  reset(); as(U.LEADA1)
  r = await quiet(() => widget(AG.A1))
  check("AI-7 POSITIVE: team lead A1 sets a team-1 agent's widget assistant — ONE profile", r?.success === true && saved() === 1, { r })
  reset(); as(U.LEADA1)
  r = await quiet(() => widget(AG.A2))
  negative("AI-7", "team lead A1 setting a TEAM-2 agent's widget assistant is refused — ZERO profiles", r?.success !== true && saved() === 0, { r })
  reset(); as(U.LEADA1)
  r = await quiet(() => widget(null))
  negative("AI-8", "team lead A1 setting the BROKERAGE's widget assistant in a multi-team tenant is refused — ZERO profiles", r?.success !== true && saved() === 0, { r })
}

// ═══ §CO — coordinated posting: lib/social/coordinated-posting.ts coordinatedViewer (handed over by 159A3) ═══════════════════
async function sectionCoordinated() {
  section("§CO · lib/social/coordinated-posting.ts coordinatedViewer — who administers the workspace's coordinated posts (DRIVEN)")
  const cp = await load("lib/social/coordinated-posting.ts")
  if (cp.__err) { check("coordinated-posting loads", false, cp.__err); return }
  const view = async (uid: string, userType: string) => quiet(() => cp.coordinatedViewer(G.__A4.db(), { userId: uid, brokerageId: BA, userType }))
  reset()
  let v: any = await view(U.OWNA, "broker_owner")
  check("CO-1 POSITIVE: the owner (tenant-wide write reach) administers the workspace", v?.ok === true && v.isAdmin === true, v)
  reset()
  v = await view(U.AGA3, "agent")
  negative("CO-1", "an AGENT holding a team_lead GRANT is NOT a workspace administrator (was: the grant passed the roster and the user_type subtraction missed it)", v?.ok === true && v.isAdmin === false, v)
  reset()
  v = await view(U.BRKA1, "broker")
  negative("CO-2", "the office-1 broker of a multi-office tenant does not administer every office's channels", v?.ok === true && v.isAdmin === false, v)
  check("CO-2 POSITIVE: the office-1 broker is offered office 1 — and only office 1 — for an office reach", v?.ok === true && Array.isArray(v.officeIds) && v.officeIds.length === 1 && v.officeIds[0] === LA1, v)
  reset()
  v = await view(U.LEADA1, "team_lead")
  check("CO-3 (both trees): team lead A1 leads team 1, not the workspace", v?.ok === true && v.isAdmin === false && JSON.stringify(v.ledTeamIds) === JSON.stringify([TA1]), v)
  reset()
  v = await view(U.COA, "compliance_officer")
  check("CO-4 (both trees): the compliance officer reviews; never a workspace administrator", v?.ok === true && v.isAdmin === false, v)
}

// ═══ §DO — the document door: app/api/documents/open/route.ts (the roster arm asks the staff list scope) ═════════════════════
async function sectionDocuments() {
  section("§DO · app/api/documents/open/route.ts — a roster seat opens another agent's document only inside its reach (DRIVEN; the signer is counted)")
  sduMod = await load("lib/storage/signed-doc-url.ts")
  const route = await load("app/api/documents/open/route.ts")
  if (route.__err || sduMod.__err) { check("the document door loads", false, { route: route.__err, sdu: sduMod.__err }); return }
  const open = async (uid: string, path: string) => {
    as(uid)
    const ref = sduMod.toDocumentRef("documents", path)
    const res: any = await quiet(() => route.GET(new Request(`https://app.example.test/api/documents/open?ref=${encodeURIComponent(ref)}`)))
    const s = Number(res?.status ?? 0), loc = String(res?.headers?.get?.("location") ?? "")
    return s === 302 && !loc.startsWith("https://signed.example.test/") ? -302 : s
  }
  reset()
  let s = await open(U.LEADA2, DOC_PATH.A2)
  check("DO-1 POSITIVE: team lead A2 opens a document of a team-2 client (302 to a signed link)", s === 302 && G.__A4.signed === 1, { s, signed: G.__A4.signed })
  reset()
  s = await open(U.LEADA1, DOC_PATH.A2)
  negative("DO-1", "team lead A1 opening a TEAM-2 client's document is the door's 404 — ZERO signed links", s === 404 && G.__A4.signed === 0, { s, signed: G.__A4.signed })
  reset()
  s = await open(U.BRKA1, DOC_PATH.A2)
  negative("DO-2", "the office-1 broker opening an OFFICE-2 client's document is the door's 404 — ZERO signed links", s === 404 && G.__A4.signed === 0, { s, signed: G.__A4.signed })
  reset()
  s = await open(U.BRKA1, DOC_PATH.A1)
  check("DO-2 POSITIVE: the office-1 broker opens an office-1 client's document", s === 302, s)
  reset()
  s = await open(U.OWNA, DOC_PATH.A2)
  check("DO-3 POSITIVE: the owner opens either office's document", s === 302, s)
  reset()
  s = await open(U.CONA, DOC_PATH.A2)
  check("DO-4 (both trees): a consumer seat not linked to the client never opens the document", s !== 302 && G.__A4.signed === 0, s)
}

// ═══ §FR — the fraud network's case list: lib/fraud-network/network.ts listCases ═════════════════════════════════════════════
async function sectionFraud() {
  section("§FR · lib/fraud-network/network.ts listCases — a reviewer lists the cases of the people it oversees (DRIVEN)")
  const fn = await load("lib/fraud-network/network.ts")
  if (fn.__err) { check("the fraud network loads", false, fn.__err); return }
  const list = async (uid: string, userType: string, agentId: string | null) => {
    const r: any = await quiet(() => fn.listCases(G.__A4.db(), { kind: "tenant", userId: uid, brokerageId: BA, userType, agentId }))
    return { r, ids: ((r?.cases ?? []) as Array<{ id: string }>).map((c) => c.id) }
  }
  reset()
  let x = await list(U.OWNA, "broker_owner", AG.OWN)
  check("FR-1 POSITIVE: the owner lists both offices' cases and never tenant B's", x.ids.includes(FC.A1) && x.ids.includes(FC.A2) && !x.ids.includes(FC.B1), x)
  reset()
  x = await list(U.BRKA1, "broker", AG.BRKA1)
  check("FR-2 POSITIVE: the office-1 broker lists an office-1 agent's case", x.ids.includes(FC.A1), x)
  negative("FR-2", "the office-1 broker never lists an OFFICE-2 agent's case", !x.ids.includes(FC.A2), x)
  reset()
  x = await list(U.AGA1, "agent", AG.A1)
  check("FR-3 (both trees): an agent lists only their own case", JSON.stringify(x.ids) === JSON.stringify([FC.A1]), x)
}

// ═══ §PS — the marketing policy tiers: lib/identity/policy-scope.ts resolvePolicyScopeAccess (six marketing doors) ═════════
async function sectionPolicy() {
  section("§PS · lib/identity/policy-scope.ts resolvePolicyScopeAccess — the brokerage tier is the whole tenant's (DRIVEN)")
  const ps = await load("lib/identity/policy-scope.ts")
  if (ps.__err) { check("policy-scope loads", false, ps.__err); return }
  reset(); as(U.OWNA)
  let a: any = await quiet(() => ps.resolvePolicyScopeAccess())
  check("PS-1 POSITIVE: the owner edits the brokerage tier", a?.canEditBrokerage === true, a)
  reset(); as(U.BRKA1)
  a = await quiet(() => ps.resolvePolicyScopeAccess())
  negative("PS-1", "the office-1 broker of a multi-office tenant does not edit the BROKERAGE tier (every office's marketing policy)", a?.canEditBrokerage === false, a)
  negative("PS-2", "the office-1 broker's team tier never offers an office-2 team", Array.isArray(a?.teamScopeIds) && !a.teamScopeIds.includes(TA2), a)
  check("PS-2 POSITIVE: the office-1 broker's team tier offers office 1's team", Array.isArray(a?.teamScopeIds) && a.teamScopeIds.includes(TA1), a)
}

// ═══ §DE — agent deactivation and book moves: app/actions/agent-deactivation.ts (handed over by 159M) ═══════════════════════
async function sectionDeactivation() {
  section("§DE · app/actions/agent-deactivation.ts — a deactivation or a book move names only agents inside the seat's reach (DRIVEN; the kernels are counted)")
  const de = await load("app/actions/agent-deactivation.ts")
  if (de.__err) { check("the deactivation actions load", false, de.__err); return }
  reset(); as(U.BRKA1)
  let r: any = await quiet(() => de.previewAgentDeactivation(AG.A3))
  check("DE-1 POSITIVE: the office-1 broker previews an office-1 agent's deactivation — the planner runs ONCE", r?.ok === true && hits("planAgentDeactivation") === 1, { r, plans: hits("planAgentDeactivation") })
  reset(); as(U.BRKA1)
  r = await quiet(() => de.previewAgentDeactivation(AG.A2))
  negative("DE-1", "the office-1 broker previewing an OFFICE-2 agent's deactivation is refused — the planner runs ZERO times", r?.ok === false && hits("planAgentDeactivation") === 0, { r, plans: hits("planAgentDeactivation") })
  reset(); as(U.OWNA)
  r = await quiet(() => de.previewAgentDeactivation(AG.A2))
  check("DE-2 POSITIVE: the owner (recorded tenant grant) previews an office-2 agent — the planner runs ONCE", r?.ok === true && hits("planAgentDeactivation") === 1, { r })
  reset(); as(U.BRKA1)
  r = await quiet(() => de.deactivateAgent({ agentId: AG.A3, successorAgentId: AG.A2, agentBookDisposition: "reassign" }))
  negative("DE-2", "the office-1 broker deactivating an office-1 agent INTO an office-2 successor is refused — ZERO executions, ZERO offers", r?.ok === false && hits("executeAgentDeactivation") === 0 && hits("issueSponsorConversionOffers") === 0, { r, exec: hits("executeAgentDeactivation") })
  reset(); as(U.BRKA1)
  r = await quiet(() => de.reassignAgentBooksAction({ fromAgentId: AG.A2, toAgentId: AG.A3, scope: "temporary", until: FAR, reason: "leave" }))
  negative("DE-3", "the office-1 broker moving an OFFICE-2 agent's whole book is refused — the books kernel runs ZERO times", r?.ok === false && hits("reassignAgentBooks") === 0, { r, moves: hits("reassignAgentBooks") })
  reset(); as(U.OWNA)
  r = await quiet(() => de.reassignAgentBooksAction({ fromAgentId: AG.A2, toAgentId: AG.A1, scope: "temporary", until: FAR, reason: "leave" }))
  check("DE-3 POSITIVE: the owner moves an office-2 book to an office-1 agent — the books kernel runs ONCE", r?.ok === true && hits("reassignAgentBooks") === 1, { r })
  reset(); as(U.BRKA1)
  r = await quiet(() => de.listBookTransfersAction())
  const listed = ((r?.transfers ?? []) as Array<{ id: string }>).map((t) => t.id)
  check("DE-4 POSITIVE: the office-1 broker lists the office-1 transfer", r?.ok === true && listed.includes(XF.A1A3), { r })
  negative("DE-4", "the office-1 broker's transfer list never carries the OFFICE-2 transfer", r?.ok === true && !listed.includes(XF.A2A1), { listed })
  reset(); as(U.BRKA1)
  r = await quiet(() => de.revertBookTransferAction(XF.A2A1))
  negative("DE-5", "the office-1 broker reverting the OFFICE-2 transfer is refused — the revert runs ZERO times", r?.ok === false && hits("revertBookTransfer") === 0, { r })
  reset(); as(U.BRKA1)
  r = await quiet(() => de.revertBookTransferAction(XF.A1A3))
  check("DE-5 POSITIVE: the office-1 broker reverts the office-1 transfer — the revert runs ONCE", r?.ok === true && hits("revertBookTransfer") === 1, { r })
  // The G159-02 matrix: an owner seat is tenant-wide BECAUSE of a recorded grant (OC-1) — not by its title, never once revoked.
  reset(); as(U.OWNA_NOGRANT)
  r = await quiet(() => de.previewAgentDeactivation(AG.A2))
  negative("MX-1", "an owner seat with NO recorded leadership grant (multi-office tenant) cannot preview an office-2 agent's deactivation — ZERO plans", r?.ok === false && hits("planAgentDeactivation") === 0, { r })
  reset(); as(U.OWNA_REVOKED)
  r = await quiet(() => de.reassignAgentBooksAction({ fromAgentId: AG.A2, toAgentId: AG.A1, scope: "temporary", until: FAR, reason: "leave" }))
  negative("MX-2", "an owner whose tenant grant was REVOKED cannot move an agent's book — ZERO kernel runs", r?.ok === false && hits("reassignAgentBooks") === 0, { r })
  reset(); as(U.LEADA1)
  r = await quiet(() => de.previewAgentDeactivation(AG.A1))
  check("DE-6 (both trees): a team lead never runs a deactivation, even of their own team's agent — ZERO plans", r?.ok === false && hits("planAgentDeactivation") === 0, { r })
  reset(); as(U.COA)
  r = await quiet(() => de.previewAgentDeactivation(AG.A1))
  check("DE-7 (both trees): the compliance officer never runs a deactivation — ZERO plans", r?.ok === false && hits("planAgentDeactivation") === 0, { r })
}

// ═══ §TW — Twin Studio's voice-consent withdrawal: app/actions/twin-studio.ts withdrawMyVoiceConsent (handed over by 159M) ═══
async function sectionTwin() {
  section("§TW · app/actions/twin-studio.ts withdrawMyVoiceConsent — a withdrawal reaches the provider's copy of the voice (DRIVEN; the deletion is counted, SIMULATED)")
  const tw = await load("app/actions/twin-studio.ts")
  if (tw.__err) { check("Twin Studio loads", false, tw.__err); return }
  const live = (v: string) => T("agent_voice_consents").filter((c) => c.elevenlabs_voice_id === v && !c.revoked_at).length
  reset(); as(U.AGA1)
  let r: any = await quiet(() => tw.withdrawMyVoiceConsent({ voiceId: "clone-voice-a1" }))
  check("TW-1 POSITIVE: agent A1 withdraws consent for their own clone — ok, the consent row is withdrawn", r?.ok === true && live("clone-voice-a1") === 0, { r, live: live("clone-voice-a1") })
  negative("TW-1", "…and the withdrawal DELETES the voice at the provider — ONE deletion of that voice (was: none; the clone stayed in the provider account)",
    r?.ok === true && hits("deleteVoice") === 1 && (G.__A4.hits as Array<{ fn: string; args: unknown[] }>).find((h) => h.fn === "deleteVoice")?.args[0] === "clone-voice-a1", { r, deletions: hits("deleteVoice") })
  reset(); as(U.AGA1)
  r = await quiet(() => tw.withdrawMyVoiceConsent({ voiceId: "clone-voice-a2" }))
  check("TW-2 (both trees): agent A1 withdrawing ANOTHER agent's clone is refused — ZERO deletions, that consent stays live", r?.ok !== true && hits("deleteVoice") === 0 && live("clone-voice-a2") === 1, { r })
}

// ═══ §VT — the signed-in speech door: app/api/internal/voice-tts/route.ts (handed over by 159M) ══════════════════════════════
async function sectionVoiceTts() {
  section("§VT · app/api/internal/voice-tts/route.ts POST — the signed-in speech carries the SESSION user's tenant (DRIVEN; the synthesizer is counted)")
  const vt = await load("app/api/internal/voice-tts/route.ts")
  if (vt.__err) { check("the voice route loads", false, vt.__err); return }
  const speak = async (uid: string | null, body: Record<string, unknown>) => {
    as(uid)
    const req = new Request("https://app.example.test/api/internal/voice-tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    const res: any = await quiet(() => vt.POST(req as never))
    const call = (G.__A4.hits as Array<{ fn: string; args: any[] }>).find((h) => h.fn === "synthesizeSpeechStream")
    return { status: Number(res?.status ?? 0), tenant: call ? (call.args[0]?.brokerageId ?? null) : "not-called", calls: hits("synthesizeSpeechStream") }
  }
  reset()
  let x = await speak(U.AGA1, { text: "Your showing is confirmed." })
  check("VT-1 POSITIVE: agent A1's own assistant speaks — ONE synthesis, 200", x.status === 200 && x.calls === 1, x)
  negative("VT-1", "…booked to the session user's tenant A (was: no tenant — the clone gate refused the agent's own voice and the characters had no tenant ceiling)", x.tenant === BA, x)
  reset()
  x = await speak(U.AGA1, { text: "Your showing is confirmed.", brokerageId: BB, brokerage_id: BB })
  negative("VT-2", "a body naming tenant B is ignored — the speech is booked to the session's tenant A, never B", x.tenant === BA, x)
  reset()
  x = await speak(null, { text: "Hello" })
  check("VT-3 (both trees): no session and no live session id → 401, ZERO syntheses", x.status === 401 && x.calls === 0, x)
}

// ═══ §IM — the image library's removal door: app/actions/marketing/image-library.ts removeLibraryImageAction (§7.2) ══════════
async function sectionImages() {
  section("§IM · app/actions/marketing/image-library.ts removeLibraryImageAction — the saver, a leader over the saver's work, or platform marketing staff for a platform image (DRIVEN)")
  const im = await load("app/actions/marketing/image-library.ts")
  if (im.__err) { check("the image library loads", false, im.__err); return }
  const gone = (img: string) => !T("marketing_assets").some((a) => a.id === img)
  reset(); as(U.AGA1)
  let r: any = await quiet(() => im.removeLibraryImageAction(IMG.A2))
  negative("IM-1", "agent A1 removing an image ANOTHER agent saved is refused — ZERO deletes", r?.ok !== true && !gone(IMG.A2) && writes("marketing_assets", "delete") === 0, { r })
  reset(); as(U.AGA1)
  r = await quiet(() => im.removeLibraryImageAction(IMG.A1))
  check("IM-1 POSITIVE: agent A1 removes the image they saved — ONE delete", r?.ok === true && gone(IMG.A1) && writes("marketing_assets", "delete") === 1, { r })
  reset(); as(U.LEADA1)
  r = await quiet(() => im.removeLibraryImageAction(IMG.A2))
  negative("IM-2", "team lead A1 removing a TEAM-2 agent's image is refused — ZERO deletes", r?.ok !== true && !gone(IMG.A2), { r })
  reset(); as(U.LEADA2)
  r = await quiet(() => im.removeLibraryImageAction(IMG.A2))
  check("IM-2 POSITIVE: team lead A2 removes their team's agent's image — ONE delete", r?.ok === true && gone(IMG.A2), { r })
  // The G159-02 matrix: a tenant seat on a platform route fails; platform staff with the capability act.
  reset(); as(U.OWNA)
  r = await quiet(() => im.removeLibraryImageAction(IMG.PLATFORM))
  check("MX-3 (both trees): a TENANT seat — even the owner — removing a PLATFORM image is refused, ZERO deletes", r?.ok !== true && !gone(IMG.PLATFORM) && writes("marketing_assets", "delete") === 0, { r })
  reset(); as(U.PSTAFF)
  r = await quiet(() => im.removeLibraryImageAction(IMG.PLATFORM))
  const audit = () => T("superadmin_audit_log")
  check("MX-3 POSITIVE: platform marketing staff (platform_role) remove the platform image — ONE delete", r?.ok === true && gone(IMG.PLATFORM), { r })
  check("MX-3 POSITIVE: …and the removal leaves ONE platform evidence row naming the staff member and the image (OC-7)",
    audit().length === 1 && audit()[0].action === "marketing.library_image.remove_platform" && audit()[0].actor_user_id === U.PSTAFF && audit()[0].target_id === IMG.PLATFORM, { audit: audit() })

  // OC-7 (159A0's gateStaffAction): platform staff are proven by users.platform_role — never by the TENANT users.user_type.
  reset(); as(U.ADMA)
  r = await quiet(() => im.removeLibraryImageAction(IMG.PLATFORM))
  negative("MX-8", "a TENANT seat typed `admin` removing the PLATFORM image is refused — ZERO deletes (was: the tenant word `admin` passed as platform marketing staff)",
    r?.ok !== true && !gone(IMG.PLATFORM) && writes("marketing_assets", "delete") === 0, { r })
  reset(); as(U.ADMA)
  r = await quiet(() => im.saveLibraryImageAction({ name: "Tenant upload", url: "https://cdn.example.test/owned.png", scope: "platform", source: "owned" }))
  negative("MX-9", "a TENANT seat typed `admin` saving into the PLATFORM library (every tenant's) is refused — ZERO inserts",
    r?.ok !== true && writes("marketing_assets", "insert") === 0, { r })
  reset(); as(U.PSTAFF_REVOKED)
  r = await quiet(() => im.removeLibraryImageAction(IMG.PLATFORM))
  negative("MX-10", "platform staff whose platform role was REVOKED removing the platform image is refused — ZERO deletes, ZERO evidence rows",
    r?.ok !== true && !gone(IMG.PLATFORM) && writes("marketing_assets", "delete") === 0 && audit().length === 0, { r })
  reset(); as(U.PSTAFF)
  r = await quiet(() => im.saveLibraryImageAction({ name: "Platform render", url: "https://cdn.example.test/owned.png", scope: "platform", source: "owned" }))
  check("MX-11 POSITIVE: platform marketing staff save a platform-owned image — ONE insert and ONE platform evidence row",
    r?.ok === true && writes("marketing_assets", "insert") === 1 && audit().length === 1 && audit()[0].action === "marketing.library_image.save_platform", { r, audit: audit() })
  reset(); as(U.PSTAFF)
  r = await quiet(() => im.removeLibraryImageAction(IMG.A1, { reason: "Licence complaint from the photographer" }))
  const priv = audit()
  check("MX-12 POSITIVE: platform staff remove a TENANT's image as a privileged act with a written reason — ONE audit row naming that tenant, written before ONE delete",
    r?.ok === true && gone(IMG.A1) && priv.length === 1 && priv[0].action === "privileged:marketing.library_image.remove" && priv[0].target_id === BA
      && (priv[0].details as any)?.reason === "Licence complaint from the photographer", { r, priv })
  reset(); as(U.PSTAFF)
  r = await quiet(() => im.removeLibraryImageAction(IMG.A1))
  check("MX-12 (both trees): the same removal WITHOUT a reason is refused — ZERO deletes, ZERO audit rows", r?.ok !== true && !gone(IMG.A1) && audit().length === 0, { r })
  reset(); as(U.PSTAFF_REVOKED)
  r = await quiet(() => im.removeLibraryImageAction(IMG.A1, { reason: "Licence complaint from the photographer" }))
  check("MX-13 (both trees): REVOKED platform staff removing a tenant's image, even with a reason, is refused — ZERO deletes, ZERO audit rows", r?.ok !== true && !gone(IMG.A1) && audit().length === 0, { r })
}

// ═══ §OC4 — the compliance officer's SEND, scoped and audited: publishCommunityVideoAction (owner ruling OC-4) ════════════════
async function sectionComplianceSend() {
  section("§OC4 · app/dashboard/marketing/content-intel/topic-actions.ts publishCommunityVideoAction — a compliance officer sends inside the grant, confirmed against the version shown (DRIVEN; the publish is counted)")
  const ta = await load("app/dashboard/marketing/content-intel/topic-actions.ts")
  if (ta.__err) { check("the topic actions load", false, ta.__err); return }
  const ledgerActions = () => (G.__A4.hits as Array<{ fn: string; args: any[] }>).filter((h) => h.fn === "withActionLedger").map((h) => h.args[0]?.action)
  reset(); as(U.COA)
  let r: any = await quiet(() => ta.publishCommunityVideoAction({ videoProjectId: VID.A1, topicId: "topic-fixture" }))
  check("OC4-1 POSITIVE (confirm): the compliance officer asks to send an office-1 video — a confirm naming the version shown, ZERO publishes, ZERO ledger runs",
    r?.success === false && r?.confirm?.version === VID_V.A1 && hits("publishCommunityVideo") === 0 && hits("withActionLedger") === 0, { r })
  reset(); as(U.COA)
  r = await quiet(() => ta.publishCommunityVideoAction({ videoProjectId: VID.A1, topicId: "topic-fixture", expectedVersion: VID_V.A1, reason: "Reviewed for fair housing" }))
  check("OC4-1 POSITIVE (send): confirmed against that version — ONE publish inside ONE audited compliance write (compliance.campaign.send)",
    r?.success === true && hits("publishCommunityVideo") === 1 && hits("withActionLedger") === 1 && ledgerActions()[0] === "compliance.campaign.send", { r, ledger: ledgerActions() })
  reset(); as(U.COA)
  r = await quiet(() => ta.publishCommunityVideoAction({ videoProjectId: VID.A2, topicId: "topic-fixture", expectedVersion: VID_V.A2, reason: "Reviewed" }))
  // RULE MOVED BY THE OWNER (2026-12-28: "a compliance officer role should have grants to the brokerages marketing studio"). OC4-2
  // refused this send because the officer's grant names office 1 only. A Studio video is the brokerage's marketing, which the role
  // now holds (lib/auth/agent-work-oversight.ts placeInGrant, COMPLIANCE_MARKETING_ACTS); it is still the one audited compliance
  // write, still confirmed against the version shown — OC4-3 below proves a stale version is still refused.
  check("OC4-2 (owner, 2026-12-28): the compliance officer (office-1 grant) SENDS an OFFICE-2 agent's video — the brokerage's marketing is the role's: ONE publish inside ONE audited compliance write (compliance.campaign.send)",
    r?.success === true && hits("publishCommunityVideo") === 1 && hits("withActionLedger") === 1 && ledgerActions()[0] === "compliance.campaign.send", { r, ledger: ledgerActions() })
  reset(); as(U.COA)
  r = await quiet(() => ta.publishCommunityVideoAction({ videoProjectId: VID.A1, topicId: "topic-fixture", expectedVersion: "2025-12-31T00:00:00.000Z", reason: "Reviewed" }))
  negative("OC4-3", "the compliance officer sending against a STALE version (the video changed since it was shown) is refused — ZERO publishes", r?.success !== true && hits("publishCommunityVideo") === 0, { r })
  reset(); as(U.OWNA)
  r = await quiet(() => ta.publishCommunityVideoAction({ videoProjectId: VID.A2, topicId: "topic-fixture" }))
  check("OC4-5 POSITIVE: the owner publishes the office-2 video — ONE publish (the administrator's path is unchanged)", r?.success === true && hits("publishCommunityVideo") === 1, { r })
}

// ═══ §OC1 — the OWNER OF RECORD is tenant-wide (owner ruling OC-1): this lane's tenant-wide switches admit them ═══════════════
async function sectionOwnerOfRecord() {
  section("§OC1 · the owner of record (named by the tenant-creation record, no grant row yet) through this lane's tenant-wide decisions (DRIVEN)")
  const de = await load("app/actions/agent-deactivation.ts")
  const fr = await load("app/actions/flight-recorder.ts")
  const cp = await load("lib/social/coordinated-posting.ts")
  if (de.__err || fr.__err || cp.__err) { check("the owner-of-record doors load", false, de.__err ?? fr.__err ?? cp.__err); return }
  reset(); as(U.OWNA_REC)
  let r: any = await quiet(() => de.previewAgentDeactivation(AG.A2))
  check("OC1-1 POSITIVE: the owner of record previews an office-2 agent's deactivation — the planner runs ONCE", r?.ok === true && hits("planAgentDeactivation") === 1, { r })
  reset(); as(U.OWNA_REC)
  r = await quiet(() => fr.setExperimentKillSwitch({ on: true }))
  check("OC1-2 POSITIVE: the owner of record sets the tenant-wide experiment kill switch — ONE settings merge", r?.ok === true && hits("mergeBrokerageSettings") === 1, { r })
  reset(); as(U.BRKA1)
  r = await quiet(() => fr.setExperimentKillSwitch({ on: true }))
  negative("OC1-2", "the office-1 broker (one office of two) setting the TENANT-WIDE kill switch is refused — ZERO settings merges", r?.ok !== true && hits("mergeBrokerageSettings") === 0, { r })
  reset()
  const v: any = await quiet(() => cp.coordinatedViewer(G.__A4.db(), { userId: U.OWNA_REC, brokerageId: BA, userType: "broker_owner" }))
  check("OC1-3 POSITIVE: the owner of record administers the workspace's coordinated posts", v?.ok === true && v.isAdmin === true, v)
  reset()
  r = await tool(U.OWNA_REC, "lookup_contact", { query: "Garcia" })
  const found = ((r?.matches ?? []) as Array<{ contact_id: string }>).map((m) => m.contact_id)
  check("OC1-4 POSITIVE: the owner of record's copilot search covers both offices and never tenant B", found.includes(C.A1) && found.includes(C.A2) && !found.includes(C.B1), { found, r })
}

// ═══ §MX — the rest of the G159-02 matrix on the copilot's contact tools: a TC off the deal, an unassigned human ISA ═══════════
async function sectionMatrix() {
  section("§MX · the G159-02 negatives on the copilot's contact tools (DRIVEN through app/api/internal/ai-chat/route.ts)")
  // OC-5 (159A0's resolveAssignedWork / assignedWorkIncludes): a coordinator and a human ISA act on the contacts ASSIGNED to them.
  reset()
  let r: any = await tool(U.TCA, "update_contact_status", { contact_id: C.A1, status: "inactive", notes: null })
  negative("MX-4", "a coordinator (tc) OFF the deal — not assigned this client — marking the client through the copilot is refused, ZERO contact writes, the row untouched",
    r?.__missing === undefined && r?.success !== true && writes("contacts", "update") === 0 && T("contacts").find((c) => c.id === C.A1)?.status === "active", { r, w: writes("contacts", "update") })
  reset()
  r = await tool(U.TCA, "update_contact_status", { contact_id: C.A2, status: "inactive", notes: null })
  check("MX-4 POSITIVE: the coordinator ON deal A2 (assigned its client) marks that client — ONE contact write", r?.success === true && writes("contacts", "update") === 1, { r, w: writes("contacts", "update") })
  reset()
  r = await tool(U.ISAA, "send_portal_message", { contact_id: C.A1, message_body: "Checking in." })
  negative("MX-5", "a human ISA not assigned to the client messaging them through the copilot is refused — ZERO portal messages", r?.__missing === undefined && r?.success !== true && T("client_portal_messages").length === 0, { r })
  // OWNER-HELD: the ISA's assignment column is OWNER SQL m1350 (NOT APPLIED). Until it is applied the ISA is refused IN WORDS
  // that say so — never a second assignment store, never a silent empty answer.
  check("MX-5 OWNER-HELD (m1350 not applied): the refusal says the ISA's assignment is not recorded yet (owner action pending)",
    /not recorded yet/i.test(String(r?.error ?? "")) && /owner action pending/i.test(String(r?.error ?? "")), { r })
  // SIMULATED — the packet applied: contacts.isa_user_id exists and agent A1's client is assigned to the ISA.
  reset({ m1350: true })
  { const row = T("contacts").find((c) => c.id === C.A1); if (row) row.isa_user_id = U.ISAA }
  r = await tool(U.ISAA, "send_portal_message", { contact_id: C.A1, message_body: "Checking in." })
  check("MX-5 POSITIVE (SIMULATED: m1350 applied): the ISA messages the client ASSIGNED to them — ONE portal message", r?.success === true && T("client_portal_messages").length === 1, { r, n: T("client_portal_messages").length })
  reset({ m1350: true })
  { const row = T("contacts").find((c) => c.id === C.A1); if (row) row.isa_user_id = U.ISAA }
  r = await tool(U.ISAA, "send_portal_message", { contact_id: C.A2, message_body: "Checking in." })
  check("MX-5 (SIMULATED: m1350 applied): the same ISA messaging a client NOT assigned to them is refused — ZERO portal messages", r?.__missing === undefined && r?.success !== true && T("client_portal_messages").length === 0, { r })
  reset()
  r = await tool(U.OWNA_NOGRANT, "lookup_contact", { query: "Garcia" })
  const found = ((r?.matches ?? []) as Array<{ contact_id: string }>).map((m) => m.contact_id)
  negative("MX-6", "an owner seat with NO recorded grant lists no agent's Garcia through the copilot search", !found.includes(C.A1) && !found.includes(C.A2) && !found.includes(C.B1), { found })
}

// ═══ §SC-4 — every fixed row of this lane's partition, read on the REAL door (stripped, string-blanked) ════════════════════════
/** [candidate file, candidate door, candidate line, file where the reach rule runs, function the rule is read from]. The last two
 *  differ only where the door hands the decision to ONE kernel (custody, the staged-video approvers, the fraud reviewers, the
 *  policy tiers, the movement-signal desk). Generated from the lane ledger (159A4-ledger.tsv); the two calculator rows are 159C's
 *  and the audience re-engagement row has its own rule (SC-5). */
const FIXED_DOORS: Array<[string, string, number, string, string]> = [
  ["app/actions/acquisition-plan.ts", "getAcquisitionPlanView", 79, "app/actions/acquisition-plan.ts", "getAcquisitionPlanView"],
  ["app/actions/acquisition-plan.ts", "proposeAcquisitionPlan", 118, "app/actions/acquisition-plan.ts", "proposeAcquisitionPlan"],
  ["app/actions/acquisition-plan.ts", "approveAcquisitionPlan", 221, "app/actions/acquisition-plan.ts", "approveAcquisitionPlan"],
  ["app/actions/admin/agent-360.ts", "getAgent360Action", 179, "app/actions/admin/agent-360.ts", "getAgent360Action"],
  ["app/actions/admin/agent-360.ts", "assignAcademyModuleAction", 510, "app/actions/admin/agent-360.ts", "assignAcademyModuleAction"],
  ["app/actions/admin/agent-360.ts", "setAgentOnboardingStatusAction", 564, "app/actions/admin/agent-360.ts", "setAgentOnboardingStatusAction"],
  ["app/actions/admin/agent-profile.ts", "getAgentProfileForUserAction", 127, "app/actions/admin/agent-profile.ts", "getAgentProfileForUserAction"],
  ["app/actions/admin/agent-profile.ts", "updateAgentProfileAction", 310, "app/actions/admin/agent-profile.ts", "updateAgentProfileAction"],
  ["app/actions/admin/assignment-rules.ts", "saveAssignmentRuleAction", 88, "app/actions/admin/assignment-rules.ts", "saveAssignmentRuleAction"],
  ["app/actions/admin/assignment-rules.ts", "toggleAssignmentRuleAction", 145, "app/actions/admin/assignment-rules.ts", "toggleAssignmentRuleAction"],
  ["app/actions/admin/assignment-rules.ts", "deleteAssignmentRuleAction", 163, "app/actions/admin/assignment-rules.ts", "deleteAssignmentRuleAction"],
  ["app/actions/admin/invitations.ts", "listPendingInvitationsAction", 53, "app/actions/admin/invitations.ts", "listPendingInvitationsAction"],
  ["app/actions/admin/invitations.ts", "resendInvitationAction", 110, "app/actions/admin/invitations.ts", "resendInvitationAction"],
  ["app/actions/admin/invitations.ts", "revokeInvitationAction", 138, "app/actions/admin/invitations.ts", "revokeInvitationAction"],
  ["app/actions/admin/invite-user.ts", "inviteUser", 71, "app/actions/admin/invite-user.ts", "inviteUser"],
  ["app/actions/admin/license-tracking.ts", "getBrokerageAgentLicenseStatuses", 95, "app/actions/admin/license-tracking.ts", "getBrokerageAgentLicenseStatuses"],
  ["app/actions/admin/license-tracking.ts", "reviewLicenseManually", 233, "app/actions/admin/license-tracking.ts", "reviewLicenseManually"],
  ["app/actions/admin/license-tracking.ts", "logCeCompletion", 318, "app/actions/admin/license-tracking.ts", "logCeCompletion"],
  ["app/actions/admin/license-tracking.ts", "listCeCompletions", 397, "app/actions/admin/license-tracking.ts", "listCeCompletions"],
  ["app/actions/admin/license-tracking.ts", "getEducationModules", 450, "app/actions/admin/license-tracking.ts", "getEducationModules"],
  ["app/actions/admin/license-tracking.ts", "deleteEducationModule", 507, "app/actions/admin/license-tracking.ts", "deleteEducationModule"],
  ["app/actions/admin/staff-360.ts", "getStaff360Action", 47, "app/actions/admin/staff-360.ts", "getStaff360Action"],
  ["app/actions/admin/staff-360.ts", "assignAcademyModuleToStaffAction", 158, "app/actions/admin/staff-360.ts", "assignAcademyModuleToStaffAction"],
  ["app/actions/admin/team-members.ts", "addTeamMember", 49, "app/actions/admin/team-members.ts", "addTeamMember"],
  ["app/actions/admin/team-members.ts", "removeTeamMember", 132, "app/actions/admin/team-members.ts", "removeTeamMember"],
  ["app/actions/admin/tenant-policy.ts", "getTenantOperatingConstitution", 43, "app/actions/admin/tenant-policy.ts", "getTenantOperatingConstitution"],
  ["app/actions/admin/tenant-policy.ts", "policyHistory", 49, "app/actions/admin/tenant-policy.ts", "policyHistory"],
  ["app/actions/admin/tenant-policy.ts", "revertPolicy", 55, "app/actions/admin/tenant-policy.ts", "revertPolicy"],
  ["app/actions/agent-reviews.ts", "attachReviewSourceUrlAction", 106, "app/actions/agent-reviews.ts", "attachReviewSourceUrlAction"],
  ["app/actions/agents.ts", "createAgent", 223, "app/actions/agents.ts", "createAgent"],
  ["app/actions/agents.ts", "getExpenseSummary", 758, "app/actions/agents.ts", "getExpenseSummary"],
  ["app/actions/ai-insights.ts", "generateContactInsights", 54, "app/actions/ai-insights.ts", "generateContactInsights"],
  ["app/actions/ai-insights.ts", "draftSmartEmail", 152, "app/actions/ai-insights.ts", "draftSmartEmail"],
  ["app/actions/ai-sphere-management.ts", "aiGenerateTouchpoint", 120, "app/actions/ai-sphere-management.ts", "aiGenerateTouchpoint"],
  ["app/actions/artifact-pdf-actions.ts", "getArtifactStudioAction", 38, "app/actions/artifact-pdf-actions.ts", "getArtifactStudioAction"],
  ["app/actions/brokerage-fees.ts", "listBrokerageCharges", 232, "app/actions/brokerage-fees.ts", "listBrokerageCharges"],
  ["app/actions/brokerage-fees.ts", "markChargePaid", 296, "app/actions/brokerage-fees.ts", "markChargePaid"],
  ["app/actions/brokerage-fees.ts", "waiveCharge", 319, "app/actions/brokerage-fees.ts", "waiveCharge"],
  ["app/actions/brokerage-intelligence.ts", "adoptInsightAction", 178, "app/actions/brokerage-intelligence.ts", "adoptInsightAction"],
  ["app/actions/brokerage-transfer.ts", "listDealMobilityCasesAction", 201, "app/actions/brokerage-transfer.ts", "listDealMobilityCasesAction"],
  ["app/actions/career-tier.ts", "getAgentCareerProgress", 39, "app/actions/career-tier.ts", "getAgentCareerProgress"],
  ["app/actions/challenges.ts", "createChallenge", 33, "app/actions/challenges.ts", "createChallenge"],
  ["app/actions/challenges.ts", "enrollInChallenge", 87, "app/actions/challenges.ts", "enrollInChallenge"],
  ["app/actions/challenges.ts", "getChallenges", 169, "app/actions/challenges.ts", "getChallenges"],
  ["app/actions/communications.ts", "notifyBrokerageAgentsAction", 503, "app/actions/communications.ts", "notifyBrokerageAgentsAction"],
  ["app/actions/coordination.ts", "getActiveSessions", 46, "app/actions/coordination.ts", "getActiveSessions"],
  ["app/actions/coordination.ts", "getAgentMetrics", 54, "app/actions/coordination.ts", "getAgentMetrics"],
  ["app/actions/coordination.ts", "endAgentSession", 88, "app/actions/coordination.ts", "endAgentSession"],
  ["app/actions/coordination.ts", "clearHumanOverride", 100, "app/actions/coordination.ts", "clearHumanOverride"],
  ["app/actions/deconflict-cockpit.ts", "getDeconflictActivity", 100, "app/actions/deconflict-cockpit.ts", "getDeconflictActivity"],
  ["app/actions/education-tutor.ts", "recordPortalQuestionReplyAction", 37, "app/actions/education-tutor.ts", "recordPortalQuestionReplyAction"],
  ["app/actions/embed-widgets.ts", "listMyEmbeds", 56, "app/actions/embed-widgets.ts", "listMyEmbeds"],
  ["app/actions/embed-widgets.ts", "updateEmbed", 157, "app/actions/embed-widgets.ts", "updateEmbed"],
  ["app/actions/embed-widgets.ts", "deleteEmbed", 231, "app/actions/embed-widgets.ts", "deleteEmbed"],
  ["app/actions/embed-widgets.ts", "getEmbedAnalytics", 361, "app/actions/embed-widgets.ts", "getEmbedAnalytics"],
  ["app/actions/exception-center.ts", "getExceptionCenter", 98, "app/actions/exception-center.ts", "getExceptionCenter"],
  ["app/actions/exception-center.ts", "resolveException", 209, "app/actions/exception-center.ts", "resolveException"],
  ["app/actions/exception-center.ts", "dismissException", 213, "app/actions/exception-center.ts", "dismissException"],
  ["app/actions/exception-center.ts", "flagRepairWrong", 234, "app/actions/exception-center.ts", "flagRepairWrong"],
  ["app/actions/flight-recorder.ts", "getEntityCausalChain", 54, "app/actions/flight-recorder.ts", "getEntityCausalChain"],
  ["app/actions/flight-recorder.ts", "replayTenantDecisions", 222, "app/actions/flight-recorder.ts", "replayTenantDecisions"],
  ["app/actions/gamification.ts", "correctAgentPoints", 222, "app/actions/gamification.ts", "correctAgentPoints"],
  ["app/actions/gamification.ts", "getPointsCorrectionRoster", 355, "app/actions/gamification.ts", "getPointsCorrectionRoster"],
  ["app/actions/gamification.ts", "listReversibleAwards", 379, "app/actions/gamification.ts", "listReversibleAwards"],
  ["app/actions/learning-modules-approvals.ts", "listPendingApprovalModulesAction", 52, "app/actions/learning-modules-approvals.ts", "listPendingApprovalModulesAction"],
  ["app/actions/learning-modules-approvals.ts", "listRecentModuleDecisionsAction", 104, "app/actions/learning-modules-approvals.ts", "listRecentModuleDecisionsAction"],
  ["app/actions/learning-modules-approvals.ts", "approveLearningModuleAction", 150, "app/actions/learning-modules-approvals.ts", "approveLearningModuleAction"],
  ["app/actions/learning-modules-approvals.ts", "rejectLearningModuleAction", 196, "app/actions/learning-modules-approvals.ts", "rejectLearningModuleAction"],
  ["app/actions/learning-modules.ts", "createLearningModuleAction", 111, "app/actions/learning-modules.ts", "createLearningModuleAction"],
  ["app/actions/learning-modules.ts", "updateLearningModuleAction", 155, "app/actions/learning-modules.ts", "updateLearningModuleAction"],
  ["app/actions/learning-modules.ts", "publishLearningModuleAction", 209, "app/actions/learning-modules.ts", "publishLearningModuleAction"],
  ["app/actions/learning-modules.ts", "listLearningModulesForBrokerageAction", 559, "app/actions/learning-modules.ts", "listLearningModulesForBrokerageAction"],
  ["app/actions/learning-modules.ts", "getModulePublicationsAction", 617, "app/actions/learning-modules.ts", "getModulePublicationsAction"],
  ["app/actions/managing-broker.ts", "setManagingBrokerAction", 43, "app/actions/managing-broker.ts", "setManagingBrokerAction"],
  ["app/actions/movement-signals.ts", "listMovementSignalsAction", 41, "app/actions/movement-signals.ts", "listMovementSignalsAction"],
  ["app/actions/movement-signals.ts", "markMovementSignalOutcomeAction", 75, "app/actions/movement-signals.ts", "markMovementSignalOutcomeAction"],
  ["app/actions/movement-signals.ts", "recordStatedDateAction", 105, "app/actions/movement-signals.ts", "recordStatedDateAction"],
  ["app/actions/negotiation-strategy.ts", "generateAndPersistNegotiationStrategyAction", 90, "app/actions/negotiation-strategy.ts", "generateAndPersistNegotiationStrategyAction"],
  ["app/actions/negotiation-strategy.ts", "acceptStrategyAction", 118, "app/actions/negotiation-strategy.ts", "acceptStrategyAction"],
  ["app/actions/negotiation-strategy.ts", "dismissStrategyAction", 157, "app/actions/negotiation-strategy.ts", "dismissStrategyAction"],
  ["app/actions/onboarding/daily-plan.ts", "getAgentDailyActionPlan", 39, "app/actions/onboarding/daily-plan.ts", "getAgentDailyActionPlan"],
  ["app/actions/onboarding/mentor-session.ts", "logMentorSession", 19, "app/actions/onboarding/mentor-session.ts", "logMentorSession"],
  ["app/actions/onboarding/mentor-session.ts", "getMentorLift", 276, "app/actions/onboarding/mentor-session.ts", "getMentorLift"],
  ["app/actions/onboarding/mentorship.ts", "matchMentor", 12, "app/actions/onboarding/mentorship.ts", "matchMentor"],
  ["app/actions/onboarding/onboarding-ops.ts", "listOnboardingAgentsAction", 35, "app/actions/onboarding/onboarding-ops.ts", "listOnboardingAgentsAction"],
  ["app/actions/onboarding/onboarding-ops.ts", "nudgeOnboardingAgentsAction", 55, "app/actions/onboarding/onboarding-ops.ts", "nudgeOnboardingAgentsAction"],
  ["app/actions/onboarding/progress.ts", "getAgentProgress", 76, "app/actions/onboarding/progress.ts", "getAgentProgress"],
  ["app/actions/phone-provisioning.ts", "manuallyAddAgentPhone", 286, "app/actions/phone-provisioning.ts", "manuallyAddAgentPhone"],
  ["app/actions/pl-truth-engine.ts", "getAgentPLSummary", 117, "app/actions/pl-truth-engine.ts", "getAgentPLSummary"],
  ["app/actions/pl-truth-engine.ts", "getAgentAICostRanking", 175, "app/actions/pl-truth-engine.ts", "getAgentAICostRanking"],
  ["app/actions/recruiting-roi.ts", "getRecruitingFunnel", 396, "app/actions/recruiting-roi.ts", "getRecruitingFunnel"],
  ["app/actions/referrals/referral-appreciation.ts", "setReferralAppreciationSettingAction", 38, "app/actions/referrals/referral-appreciation.ts", "setReferralAppreciationSettingAction"],
  ["app/actions/sponsor-conversion.ts", "decideDepartedDealCustodyAction", 150, "lib/kernel/sponsor-conversion.ts", "decideDepartedDealCustody"],
  ["app/actions/stock-video-upload.ts", "deleteStockClip", 159, "app/actions/stock-video-upload.ts", "deleteStockClip"],
  ["app/actions/strategy-session.ts", "setSellerFloorAction", 151, "app/actions/strategy-session.ts", "setSellerFloorAction"],
  ["app/actions/support.ts", "listBrokerageTickets", 387, "app/actions/support.ts", "listBrokerageTickets"],
  ["app/actions/support.ts", "updateTicketStatus", 416, "app/actions/support.ts", "updateTicketStatus"],
  ["app/actions/support.ts", "logSupportRequestOnBehalf", 507, "app/actions/support.ts", "logSupportRequestOnBehalf"],
  ["app/actions/support.ts", "getBrokerageTicketThread", 568, "app/actions/support.ts", "getBrokerageTicketThread"],
  ["app/actions/support.ts", "replyToBrokerageTicket", 577, "app/actions/support.ts", "replyToBrokerageTicket"],
  ["app/actions/team-branding.ts", "saveTeamRevenueGoal", 1291, "app/actions/team-branding.ts", "saveTeamRevenueGoal"],
  ["app/actions/team-branding.ts", "loadTeamRevenueGoal", 1381, "app/actions/team-branding.ts", "loadTeamRevenueGoal"],
  ["app/actions/twin-scenario.ts", "simulateTwinScenario", 69, "app/actions/twin-scenario.ts", "simulateTwinScenario"],
  ["app/actions/twin-scenario.ts", "promoteTwinScenarioToMission", 98, "app/actions/twin-scenario.ts", "promoteTwinScenarioToMission"],
  ["app/actions/twin-studio.ts", "listPendingApprovals", 135, "app/actions/twin-studio.ts", "listPendingApprovals"],
  ["app/actions/twin-studio.ts", "approveTwin", 315, "app/actions/twin-studio.ts", "approveTwin"],
  ["app/actions/twin-studio.ts", "rejectTwin", 350, "app/actions/twin-studio.ts", "rejectTwin"],
  ["app/actions/usage-overview.ts", "loadUsageOverview", 64, "app/actions/usage-overview.ts", "loadUsageOverview"],
  // PIN MOVED (wave 159 round QZ pass 12, lane AA): the door hands its reach rule, role gate and writer rule to ONE kernel function
  // the Studio's catalog asks too (lib/kernel/approval-authority.ts decideVideoScriptApproval) — the rule is read there, like the
  // other rows whose door hands the decision to one kernel. The rule held is unchanged: the door asks a reach rule.
  ["app/actions/video-generation.ts", "updateScriptApprovalStatus", 326, "lib/kernel/approval-authority.ts", "decideVideoScriptApproval"],
  ["app/api/documents/open/route.ts", "GET", 33, "app/api/documents/open/route.ts", "GET"],
  ["app/api/internal/ai-chat/route.ts", "POST", 366, "app/api/internal/ai-chat/route.ts", "POST"],
  ["app/dashboard/admin/onboarding/page.tsx", "AdminOnboardingOsPage", 26, "app/dashboard/admin/onboarding/page.tsx", "AdminOnboardingOsPage"],
  ["app/dashboard/admin/scrape-diagnostics/page.tsx", "ScrapeDiagnosticsPage", 36, "app/dashboard/admin/scrape-diagnostics/page.tsx", "ScrapeDiagnosticsPage"],
  ["app/dashboard/ai-quality/page.tsx", "AIQualityPage", 17, "app/dashboard/ai-quality/page.tsx", "AIQualityPage"],
  ["app/dashboard/brokerage/page.tsx", "BrokerageDashboard", 62, "app/dashboard/brokerage/page.tsx", "BrokerageDashboard"],
  ["app/dashboard/marketing/content-intel/topic-actions.ts", "publishCommunityVideoAction", 89, "app/dashboard/marketing/content-intel/topic-actions.ts", "publishCommunityVideoAction"],
  ["app/dashboard/marketing/content-intel/topic-actions.ts", "stageTopicTvSpotAction", 109, "app/dashboard/marketing/content-intel/topic-actions.ts", "stageTopicTvSpotAction"],
  ["app/dashboard/marketing/review/actions.ts", "loadMarketingReview", 70, "app/dashboard/marketing/review/actions.ts", "loadMarketingReview"],
  ["app/dashboard/marketing/review/actions.ts", "dismissDraft", 231, "app/dashboard/marketing/review/actions.ts", "dismissDraft"],
  ["app/dashboard/marketing/review/actions.ts", "cancelSocialPost", 261, "app/dashboard/marketing/review/actions.ts", "cancelSocialPost"],
  ["app/dashboard/marketing/video-staging/actions.ts", "listStagedVideosAction", 13, "app/dashboard/marketing/video-staging/actions.ts", "listStagedVideosAction"],
  ["app/dashboard/marketing/video-staging/actions.ts", "stageVideoAction", 36, "app/dashboard/marketing/video-staging/actions.ts", "stageVideoAction"],
  ["app/dashboard/marketing/video-staging/actions.ts", "approveStagedVideoAction", 65, "lib/video/video-staging.ts", "defaultApproverFor"],
  ["app/dashboard/settings/widget/actions.ts", "saveAIIdentity", 72, "app/dashboard/settings/widget/actions.ts", "saveAIIdentity"],
  ["app/dashboard/stale/actions.ts", "loadStaleQueue", 62, "app/dashboard/stale/actions.ts", "loadStaleQueue"],
  ["app/dashboard/stale/actions.ts", "claimStaleLead", 220, "app/dashboard/stale/actions.ts", "claimStaleLead"],
  ["app/settings/accounting/page.tsx", "AccountingSettingsPage", 31, "app/settings/accounting/page.tsx", "AccountingSettingsPage"],
  ["lib/enrichment/protected-research-store.ts", "readProtectedAttributes", 418, "lib/enrichment/protected-research-store.ts", "readProtectedAttributes"],
  ["lib/fraud-network/network.ts", "isCaseReviewer", 181, "lib/fraud-network/network.ts", "listCases"],
  ["lib/identity/policy-scope.ts", "<module", 67, "lib/identity/policy-scope.ts", "resolvePolicyScopeAccess"],
  ["lib/intent/movement-signals.ts", "reassessExistingContact", 1683, "app/actions/movement-signals.ts", "listMovementSignalsAction"],
  ["lib/kernel/reporting-autonomy.ts", "resolveScope", 41, "lib/kernel/reporting-autonomy.ts", "resolveScope"],
  ["lib/kernel/sponsor-conversion.ts", "decideDepartedDealCustody", 1265, "lib/kernel/sponsor-conversion.ts", "decideDepartedDealCustody"],
  ["lib/social/coordinated-posting.ts", "coordinatedViewer", 244, "lib/social/coordinated-posting.ts", "coordinatedViewer"],
  ["lib/social/coordinated-posting.ts", "creatorAuthority", 260, "lib/social/coordinated-posting.ts", "creatorAuthority"],
]
/** A REACH call — the seat's scope over the record, never the tenant pin or the roster alone. Tenant-level gates
 *  (resolveTenantAdmin, requireCallerTenant), the org fan-out (resolveOrgRecipients) and the deal/lead desks a door already
 *  called before this wave are deliberately NOT here, so a door that had only those at base reads as un-gated there. */
const REACH_CALL = /\b(resolveAgentWorkListScope|assertOverseesAgentWork|agentWorkInListScope|applyAgentWorkListScope|resolveLeadVisibility|entityInReach|staffScope|resolveSeatListScope|deskContactForTool|assertCanActOnContact|caseReviewReach|permittedApproversInReach|requireTenantWideSwitchSeat|movementReach)\s*\(|\bauth\.reaches\s*\(/
const FN_DEF = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/
function fnBody(lines: string[], at: number): string[] {
  const out = [lines[at]]
  for (let k = at + 1; k < lines.length; k++) { if (FN_DEF.test(lines[k]) || /^export\s/.test(lines[k])) break; out.push(lines[k]) }
  return out
}
function findFn(lines: string[], name: string): number {
  const esc = name.replace(/[$]/g, "\\$")
  for (const re of [new RegExp(`\\b(?:async\\s+)?function\\s*\\*?\\s*${esc}\\b`), new RegExp(`\\bconst\\s+${esc}\\s*[=:]`), new RegExp(`^\\s*${esc}\\s*:\\s*tool\\(`)]) {
    const i = lines.findIndex((l) => re.test(l)); if (i >= 0) return i
  }
  return -1
}
/** The first reach call inside `name`, or inside a file-local helper it calls (four levels): "line token" or null. */
function reachIn(src: string, name: string): string | null {
  const lines = blankStrings(stripComments(src)).split("\n")
  const defs = new Map<string, number>()
  lines.forEach((l, i) => { const m = FN_DEF.exec(l); if (m) defs.set(m[1] ?? m[2], i) })
  const walk = (at: number, depth: number, seen: Set<string>): string | null => {
    const b = fnBody(lines, at)
    for (let k = 0; k < b.length; k++) {
      const m = REACH_CALL.exec(b[k]); if (m) return `${at + 1 + k} ${m[1] ?? "auth.reaches"}`
      if (depth > 0) for (const c of b[k].matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
        const d = defs.get(c[1]); if (d === undefined || d === at || seen.has(c[1])) continue
        seen.add(c[1]); const sub = walk(d, depth - 1, seen); if (sub) return `${at + 1 + k} ${c[1]} -> ${sub}`
      }
    }
    return null
  }
  const at = findFn(lines, name)
  return at < 0 ? null : walk(at, 4, new Set())
}
function sectionFixedRows() {
  section(`§SC-4 · the ${FIXED_DOORS.length} fixed rows of this lane's partition each ask a REACH rule on the real door (stripped source; negative control = the base tree)`)
  FIXED_DOORS.forEach(([file, door, line, ruleFile, ruleFn], n) => {
    const src = raw(ruleFile)
    const found = src ? reachIn(src, ruleFn) : null
    negative(`SC4-${String(n + 1).padStart(3, "0")}`, `${file}:${line} ${door}${ruleFile !== file || ruleFn !== door ? ` (rule in ${ruleFile} ${ruleFn})` : ""} asks a reach rule${found ? ` — ${ruleFile}:${found}` : ""}`, !!found)
  })
  // Positive controls: the finder sees a helper-held reach call, and does not see a roster-only door or a commented-out call.
  check("SC-4 POSITIVE CONTROL: a reach call held by a file-local helper two calls down is found", !!reachIn(`async function gate(){ const s = await resolveAgentWorkListScope(svc, a) }\nasync function mid(){ return gate() }\nexport async function door(id){ await mid(); return svc.from("x").delete() }`, "door"))
  check("SC-4 POSITIVE CONTROL: a roster-only door is NOT found, nor a reach call that sits only in a comment or a string", !reachIn(`export async function door(id){\n  // resolveAgentWorkListScope(svc, a)\n  const note = "agentWorkInListScope(scope)"\n  const ok = await resolveTenantAdmin(svc, u); return ok }`, "door"))
}

// ═══ §SC-5 — the audience re-engagement settlement: a REJECTION asks the approver too (lib/ads/audience-reengagement.ts) ═════════
function sectionReengagement() {
  section("§SC-5 · lib/ads/audience-reengagement.ts settleReengagementFromQueue — a rejection is a decision: no early pass before the approver check")
  const src = blankStrings(stripComments(raw("lib/ads/audience-reengagement.ts")))
  const at = src.indexOf("function settleReengagementFromQueue")
  const fn = at < 0 ? "" : src.slice(at, src.indexOf("\nexport ", at + 10) < 0 ? undefined : src.indexOf("\nexport ", at + 10))
  const passesRejection = (s: string) => { const approver = s.search(/requirePublishApprover\s*\(/); const early = s.search(/outcome\s*!==\s*[^)]*\)\s*return\s*\{\s*ok:\s*true/); return approver < 0 || (early >= 0 && early < approver) }
  negative("SC-5", "the 'before' phase asks requirePublishApprover for BOTH outcomes before any pass (was: a rejection returned ok with no check — any roster seat deleted any agent's audience request)", fn.length > 0 && !passesRejection(fn))
  check("SC-5 POSITIVE CONTROL: the rule fails the base shape (an early pass for a non-approval before the approver call)", passesRejection(`if (input.outcome !== "approved") return { ok: true, applies: true }\n const who = await requirePublishApprover({})`))
}

// ═══ §SC — source rules (comment-stripped, string-blanked), each with a positive control ════════════════════════════════════
function chatToolBlocks(src: string): Array<{ name: string; body: string }> {
  const out: Array<{ name: string; body: string }> = []
  for (const m of src.matchAll(/\n {4}(\w+): tool\(\{/g)) {
    const at = m.index ?? 0
    const end = src.indexOf("\n    }),", at)
    out.push({ name: m[1], body: src.slice(at, end < 0 ? undefined : end) })
  }
  return out
}
/** A contact tool that reaches a write, a model or a stager without passing deskContactForTool first. */
const CONTACT_EFFECTS = /\.insert\s*\(|\.update\s*\(|insertPortalMessage\s*\(|writeFollowUpActivity\s*\(|generateAIReplyDraftForTenant\s*\(|stageListingFromVoice\s*\(|stageOfferFromVoice\s*\(/
function ungatedContactTools(src: string): string[] {
  return chatToolBlocks(src).filter((b) => {
    const exec = b.body.indexOf("execute:")
    if (exec < 0 || !/contact_id\s*:\s*z\./.test(b.body)) return false
    const tail = b.body.slice(exec)
    const effect = tail.search(CONTACT_EFFECTS)
    if (effect < 0) return false
    const gate = tail.search(/\bdeskContactForTool\s*\(\s*contact_id\b/)
    return gate < 0 || gate > effect || /contactId:\s*contact_id\b|contact_id:\s*contact_id\b|\.eq\(\s*"id"\s*,\s*contact_id\s*\)/.test(tail)
  }).map((b) => b.name)
}
function sectionSource() {
  section("§SC · source rules (stripped source; each finder proven on a planted specimen)")
  const chat = blankStrings(stripComments(raw("app/api/internal/ai-chat/route.ts")).replace(/"[^"\n]*"/g, (s) => s))
  const chatSrc = stripComments(raw("app/api/internal/ai-chat/route.ts"))
  const bad = ungatedContactTools(chatSrc)
  const contactTools = chatToolBlocks(chatSrc).filter((b) => /contact_id\s*:\s*z\./.test(b.body)).map((b) => b.name)
  negative("SC-1", `every copilot tool that takes a contact id passes deskContactForTool before its write / model / stager and uses the ADMITTED id (${contactTools.length} contact tools)`,
    contactTools.length >= 8 && bad.length === 0, { bad, contactTools })
  const planted = `\n    poke: tool({\n      inputSchema: z.object({ contact_id: z.string() }),\n      execute: async ({ contact_id }) => {\n        await service.from("contacts").update({ status: "x" }).eq("id", contact_id)\n      },\n    }),\n`
  check("SC-1 POSITIVE CONTROL: the finder flags a planted contact tool that writes the model's id ungated", ungatedContactTools(planted).includes("poke"))
  void chat

  const eng = stripComments(raw("app/actions/ai-isa/initiate-contact-engagement.ts"))
  const gateBeforeEngine = (s: string) => { const g = s.search(/assertCanActOnContact\s*\(\s*contactId/), e = s.search(/\bengageContact\s*\(\s*\{/); return g >= 0 && e > g }
  negative("SC-2", "initiateAIISAContactEngagement asks the ONE contact gate (assertCanActOnContact, write intent) of a session caller before the engagement engine", gateBeforeEngine(eng))
  check("SC-2 POSITIVE CONTROL: the rule fails a planted wrapper that engages on the tenant pin alone", !gateBeforeEngine(`const ctx = await getAgentContext()\nconst result = await engageContact({ contactId })`))

  const cp = code("lib/social/coordinated-posting.ts")
  const viewerAt = cp.indexOf("export async function coordinatedViewer")
  const viewer = viewerAt < 0 ? "" : cp.slice(viewerAt, cp.indexOf("\n}\n", viewerAt))
  const roleOnly = (s: string) => /isAdmin:\s*admin\.isTenantAdmin\s*&&/.test(s) || !/resolveAgentWorkListScope\s*\(/.test(s)
  negative("SC-3", "coordinatedViewer derives isAdmin from the seat's list scope, never from the roster answer minus two user_type spellings", viewer.length > 0 && !roleOnly(viewer))
  check("SC-3 POSITIVE CONTROL: the rule fails the base shape", roleOnly(`return { ok: true, isAdmin: admin.isTenantAdmin && t !== "team_lead", ledTeamIds }`))
}

// ═══ §SM — SECRET MASKING (follow-up to OC-7; owner ruling: platform staff see everything, secrets never in clear) ═══════════════
// THE masker is lib/platform/staff-action-gate.ts maskStaffSecret. The census below is DERIVED every run: the secret-bearing
// columns from the schema snapshot by NAME plus the credential stores the code reads (SECRET_STORE_COLUMNS, and CONFIG_SECRET_KEYS
// inside a store's jsonb config); the doors from app/ (every "use server" file, server page, client component and session API
// route — cron and provider webhooks excluded) plus the lib wildcard readers one import away from a door. Each read's uses of the
// secret are classified on comment- AND string-blanked source; a door that hands a secret onward must call the masker.
/** Secret-shaped column NAMES, minus the suffixes that name a fact ABOUT a secret (when it expires, whether it is set…). */
const SECRET_NAME = /(secret|password|passwd|api_key|apikey|private_key|signing_key|auth_token|access_token|refresh_token|client_secret|webhook_secret|credential|_token$|^token$|encrypted|ciphertext)/i
const NOT_SECRET_NAME = /(_configured$|_at$|_count$|tokens_|_tokens$|^tokens|token_usage|_expires|_hint$|_last4$|_last_four$|_masked$|_id$|_type$|_name$|_status$|_set$|_present$|_label$|_hash$|_fingerprint$|_scope|_url$|^requires_|_env$|_ref$|token_limit|max_tokens|input_tokens|output_tokens)/i
/** A link CAPABILITY — the token IS the link its recipient is handed (an unsubscribe, an invite, a share, a feedback form). */
const LINK_TOKEN = /^(unsubscribe|invite|share|feedback|session|widget_session)_token$|^token$/
/** A vendor's compliance RECORD (licence, insurance) — a document set named "credentials", not a secret. */
const DOCUMENT_SET = /_credentials$/
/** A KEY inside a store's jsonb config whose NAME is a secret (the guard's own list — not the product's isSecretFieldName, so a
 *  narrowed product list cannot narrow the census): a developer token, a partner or integration key, an auth token… */
const CONFIG_KEY_SECRET = /secret|password|passwd|api_?key|private_?key|signing_?key|partner_?key|integration_?key|token|credential/i
/** Calls whose arguments leave toward a provider, a signature check or a write — never toward the browser. */
const SECRET_SINKS = new Set(["decryptSecret", "decryptSecretFields", "openConfigSecrets", "encryptSecret", "postSignedWebhook", "signWebhookPayload",
  "verifyWebhookSignature", "secretsMatch", "activeWebhookSecrets", "timingSafeEqual", "update", "insert", "upsert", "callConnector", "fetch"])

type SecretCensus = { provider: Record<string, string[]>; link: string[]; documents: string[]; columns: number; tables: number; shaped: number; configStores: string[]; configKeys: string[] }
let secretCensus: SecretCensus | null = null
async function secretColumns(): Promise<SecretCensus> {
  if (secretCensus) return secretCensus
  const rot = await load("lib/security/credential-rotation.ts")
  const cs = await load("lib/connections/credential-secret.ts")
  const stores: Array<{ table: string; columns: readonly string[] }> = Array.isArray(rot?.SECRET_STORE_COLUMNS) ? rot.SECRET_STORE_COLUMNS : []
  const provider: Record<string, string[]> = {}, link: string[] = [], documents: string[] = []
  let columns = 0, shaped = 0
  for (const [t, cols] of Object.entries(SCHEMA_SNAPSHOT)) {
    columns += cols.length
    for (const c of cols) {
      if (!SECRET_NAME.test(c) || NOT_SECRET_NAME.test(c)) continue
      shaped++
      if (LINK_TOKEN.test(c)) link.push(`${t}.${c}`)
      else if (DOCUMENT_SET.test(c)) documents.push(`${t}.${c}`)
      else (provider[t] ??= []).push(c)
    }
  }
  for (const s of stores) for (const c of s.columns) if (!(provider[s.table] ?? []).includes(c)) (provider[s.table] ??= []).push(c)
  const configStores = stores.map((s) => s.table).filter((t) => (SCHEMA_SNAPSHOT[t] ?? []).includes("config"))
  secretCensus = { provider, link, documents, columns, tables: Object.keys(SCHEMA_SNAPSHOT).length, shaped, configStores, configKeys: Array.isArray(cs?.CONFIG_SECRET_KEYS) ? [...cs.CONFIG_SECRET_KEYS] : [] }
  return secretCensus
}

function walkTree(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const f of readdirSync(abs)) {
    if (f === "node_modules" || f.startsWith(".")) continue
    const p = `${dir}/${f}`
    if (statSync(join(ROOT, p)).isDirectory()) walkTree(p, out)
    else if (/\.(ts|tsx)$/.test(f) && !f.endsWith(".d.ts")) out.push(p)
  }
  return out
}
type DoorKind = "action" | "page" | "client" | "route" | "lib"
function doorKind(rel: string, src: string): DoorKind | null {
  const head = stripComments(src).trimStart().slice(0, 14)
  if (rel.startsWith("app/api/")) return /^app\/api\/(cron|webhooks?|inngest)\//.test(rel) ? null : "route"
  if (/^["']use server["']/.test(head)) return "action"
  if (/^["']use client["']/.test(head)) return "client"
  if (/\/(page|layout)\.tsx$/.test(rel)) return "page"
  return null
}
type SecretRead = { table: string; line: number; named: string[]; star: boolean; config: boolean; bound: string | null }
/** Reads of a secret-bearing table on comment-blanked source (strings kept, offsets kept): a named secret column, `*`, or config. */
function secretReads(src: string, census: SecretCensus): SecretRead[] {
  const out: SecretRead[] = []
  for (const m of src.matchAll(/\.from\(\s*["'](\w+)["']\s*\)/g)) {
    const t = m[1], prov = census.provider[t], cfgStore = census.configStores.includes(t)
    if (!prov && !cfgStore) continue
    const after = m.index! + m[0].length
    const sm = /^\s*\.select\(\s*(?:publicCredentialSelect\(\s*)?(["'`])([^"'`]*)\1/.exec(src.slice(after, after + 800))
    if (!sm) continue
    const cols = sm[2].split(",").map((c) => (c.trim().split(":").pop() ?? "").split(/\s/)[0])
    const star = cols.includes("*")
    const named = (prov ?? []).filter((c) => cols.includes(c))
    const config = cfgStore && (star || cols.includes("config"))
    if (!named.length && !(star && prov) && !config) continue
    const bm = [...src.slice(Math.max(0, m.index! - 240), m.index!).matchAll(/\{\s*data:\s*([A-Za-z_$][\w$]*)/g)].pop()
    out.push({ table: t, line: src.slice(0, m.index!).split("\n").length, named, star: star && !!prov, config, bound: bm ? bm[1] : null })
  }
  // THE ONE credentials reader's config door (wave 160) reads platform_credentials.config with its secrets opened: a door
  // that calls it is read the same way as one that selects the column.
  for (const m of src.matchAll(/\bawait\s+readOwnerConfig\s*\(/g)) out.push({ table: "platform_credentials", line: src.slice(0, m.index!).split("\n").length, named: [], star: false, config: true, bound: null })
  return out
}
/** The identifiers of every call still OPEN at `at` (innermost first) — the calls an expression is an argument of. */
function enclosingCalls(src: string, at: number): string[] {
  const out: string[] = []
  let depth = 0
  for (let i = at - 1; i >= 0; i--) {
    const ch = src[i]
    if (ch === ")") depth++
    else if (ch === "(") {
      if (depth > 0) { depth--; continue }
      const idm = /([A-Za-z_$][\w$]*)\s*$/.exec(src.slice(Math.max(0, i - 80), i))
      out.push(idm ? idm[1] : "")
    }
  }
  return out
}
/** Is the object literal holding position `at` RETURNED — `return { … }`, `=> ({ … })`, `=> [{ … }]`, nested as a value inside
 *  such a literal — rather than an argument of a call (a Map.set, an update payload) or a local assignment? */
function returnedLiteral(src: string, at: number): boolean {
  let depth = 0
  for (let i = at - 1; i >= 0; i--) {
    const ch = src[i]
    if (ch === ")" || ch === "]" || ch === "}") { depth++; continue }
    if (ch !== "(" && ch !== "[" && ch !== "{") continue
    if (depth > 0) { depth--; continue }
    const before = src.slice(Math.max(0, i - 60), i).trimEnd()
    if (/\breturn$/.test(before)) return true
    if (ch === "(") { if (/=>$/.test(before)) return true; if (/[\w$]$/.test(before)) return false; continue }
    if (ch === "[" && /=>$/.test(before)) return true
    if (/[:,[(]$/.test(before)) continue
    if (/\.\.\.$/.test(before)) continue
    return false
  }
  return false
}
function receiverStart(src: string, at: number): number {
  let i = at - 1
  while (i >= 0) {
    const ch = src[i]
    if (/[\w$.?]/.test(ch)) { i--; continue }
    if (ch === ")" || ch === "]") {
      let d = 0
      for (; i >= 0; i--) { const c = src[i]; if (c === ")" || c === "]") d++; else if (c === "(" || c === "[") { d--; if (d === 0) { i--; break } } }
      continue
    }
    break
  }
  return i + 1
}
type SecretUse = "masked" | "presence" | "server" | "clear"
function classifyUse(src: string, at: number, end: number): SecretUse {
  const calls = enclosingCalls(src, at)
  if (calls.includes("maskStaffSecret")) return "masked"
  const before = src.slice(0, receiverStart(src, at)).trimEnd()
  const after = src.slice(end, end + 14)
  if ((/!$/.test(before) && !/!=$/.test(before)) || /\btypeof$/.test(before)) return "presence"
  if (/^\s*(\?(?![.?])|&&|===|!==|==|!=|\)\s*\?(?![.?]))/.test(after)) return "presence"
  if (/^\s*=(?![=>])/.test(after)) return "server" // an assignment TARGET (a value being written), not a value read out
  if (calls.some((c) => SECRET_SINKS.has(c))) return "server"
  return "clear"
}
type DoorVerdict = { file: string; kind: DoorKind; reads: SecretRead[]; uses: Record<SecretUse, number>; clearAt: number[]; configHandoff: boolean; rowHandoff: boolean; callsMasker: boolean; display: boolean }
/** One door's verdict, from its raw source (the planted specimens and the mutated-source control go through the SAME function). */
function judgeDoor(file: string, kind: DoorKind, rawSrc: string, census: SecretCensus): DoorVerdict | null {
  const withStrings = blankComments(rawSrc)
  const reads = secretReads(withStrings, census)
  if (!reads.length) return null
  const src = blankStrings(withStrings)
  const uses: Record<SecretUse, number> = { masked: 0, presence: 0, server: 0, clear: 0 }
  const clearAt: number[] = []
  const lineOf = (i: number) => src.slice(0, i).split("\n").length
  const judge = (at: number, end: number) => { const u = classifyUse(src, at, end); uses[u]++; if (u === "clear") clearAt.push(lineOf(at)) }
  const cols = new Set<string>()
  for (const r of reads) for (const c of r.star ? census.provider[r.table] ?? [] : r.named) cols.add(c)
  for (const c of cols) for (const m of src.matchAll(new RegExp(`(\\?\\.|\\.)(${c})\\b(?!\\s*\\()`, "g"))) judge(m.index!, m.index! + m[0].length)
  const configRead = reads.some((r) => r.config)
  if (configRead) {
    // A config secret read by a literal key on a config-ish receiver (CONFIG_SECRET_KEYS, or any key whose NAME is a secret).
    for (const m of src.matchAll(/(\?\.|\.)([A-Za-z_][\w]*)\b(?!\s*\()/g)) {
      const key = m[2]
      if (!(census.configKeys.includes(key) || (CONFIG_KEY_SECRET.test(key) && !NOT_SECRET_NAME.test(key) && !cols.has(key)))) continue
      if (!/config|cfg|credentials?\b/i.test(src.slice(receiverStart(src, m.index!), m.index!))) continue
      judge(m.index!, m.index! + m[0].length)
    }
  }
  // Config handed on WHOLE or by a computed key: a `config:` key built from `.config` inside a return, or `config[…]`.
  let configHandoff = false
  if (configRead) {
    if (/\b(config|cfg)\s*\[/.test(src)) configHandoff = true
    for (const m of src.matchAll(/\bconfig\s*:\s*[^,}\n]*\.config\b/g)) if (returnedLiteral(src, m.index!)) configHandoff = true
  }
  // A whole wildcard row handed on: the bound result is spread or returned as it stands.
  const rowHandoff = reads.some((r) => r.star && !!r.bound && new RegExp(`(\\.\\.\\.\\s*${r.bound}\\b|\\breturn\\s+${r.bound}\\b)`).test(src))
  const callsMasker = /\bmaskStaffSecret\s*\(/.test(src)
  // A client component's read IS the hand-off: the row security answers the browser itself, whatever the code does next.
  const display = kind === "client" || uses.masked + uses.clear > 0 || configHandoff || rowHandoff
  return { file, kind, reads, uses, clearAt, configHandoff, rowHandoff, callsMasker, display }
}
const doorHolds = (v: DoorVerdict) => !v.display || (v.callsMasker && v.uses.clear === 0)

async function secretDoorCensus(): Promise<{ census: SecretCensus; scanned: Record<string, number>; verdicts: DoorVerdict[] }> {
  const census = await secretColumns()
  const scanned: Record<string, number> = {}
  const verdicts: DoorVerdict[] = []
  const libSeen = new Set<string>()
  for (const f of walkTree("app")) {
    const src = raw(f)
    const kind = doorKind(f, src)
    if (!kind) continue
    scanned[kind] = (scanned[kind] ?? 0) + 1
    const v = judgeDoor(f, kind, src, census)
    if (v) verdicts.push(v)
    if (kind === "client") continue
    // One import away: a lib module whose WILDCARD read of a secret-bearing table a server door returns.
    for (const m of blankComments(src).matchAll(/(?:from\s+|import\(\s*)["']@\/(lib\/[^"']+)["']/g)) {
      const p = aliasPath(m[1])
      if (!p) continue
      const rel = relative(ROOT, p).split("\\").join("/")
      if (libSeen.has(rel)) continue
      libSeen.add(rel)
      const lv = judgeDoor(rel, "lib", readFileSync(p, "utf8"), census)
      if (lv && lv.reads.some((r) => r.star)) verdicts.push(lv)
    }
  }
  scanned.lib = libSeen.size
  return { census, scanned, verdicts }
}

async function sectionSecretMasking() {
  section("§SM · SECRET MASKING — THE masker (maskStaffSecret) on every door that hands a stored secret to a browser: derived census, driven doors, positive controls")
  const sag = await load("lib/platform/staff-action-gate.ts")
  const mask = typeof sag?.maskStaffSecret === "function" ? sag.maskStaffSecret : null
  const RAW = {
    WH: "whsec_W159a4SigningFixtureSecret0000AbCd", WH_PREV: "whsec_W159a4PreviousFixtureSecret000EfGh",
    DEV: "W159a4PlatformDevTokenFixture0000Qr7s", TWILIO: "W159a4TwilioAuthTokenFixture00009Zy8",
    SMTP: "W159a4SmtpPasswordFixture0000Pw1x", GHL: "W159a4GhlKeyFixture000000000Gk2y", GS3: "W159a4RetiredCrmKeyFixture00000Rk3z",
    IDXKEY: "W159a4IdxApiKeyFixture0000000Ik4w", PARTNER: "PkW9a4PartnerKeyFixture000000Pk5v",
    SEALED: "enc:v1:Zml4dHVyZWl2:Zml4dHVyZXRhZw:Zml4dHVyZWNpcGhlcnRleHQ",
  }
  const RAWS = [RAW.WH, RAW.WH_PREV, RAW.DEV, RAW.TWILIO, RAW.SMTP, RAW.GHL, RAW.GS3, RAW.IDXKEY, RAW.PARTNER]
  /** The serialized response carries no raw secret, no 10-character run of one, and no sealed envelope. */
  const leaks = (v: unknown): string[] => {
    const j = JSON.stringify(v) ?? ""
    const bad = RAWS.filter((r) => j.includes(r) || j.includes(r.replace(/^whsec_/, "").slice(0, 10)))
    return j.includes("enc:v1:") ? [...bad, "enc:v1:"] : bad
  }
  const WH_ID = id("5", 41), GS_ID = id("5", 42), PC = { ADS: id("5", 43), TW: id("5", 44), IDX: id("5", 45) }
  const census = await secretColumns()
  const gsSecrets = census.provider.global_settings ?? []
  const gsRaw = (c: string) => (c === "smtp_password" ? RAW.SMTP : c === "ghl_api_key" ? RAW.GHL : RAW.GS3)
  const cred = (rid: string, platform: string, config: Record<string, unknown>, extra: Row = {}): Row => ({
    id: rid, brokerage_id: BA, owner_type: "brokerage", owner_id: BA, agent_user_id: null, platform, scope: "brokerage", api_key: null, access_token: null,
    refresh_token: null, api_url: null, token_expires_at: FAR, account_id: null, account_name: platform, is_active: true, last_synced_at: null,
    last_tested_at: null, test_status: null, sync_error: null, config, created_at: OLD, updated_at: OLD, ...extra,
  })
  const seed = () => {
    reset()
    const t = (G.__A4.mem as MemClient).tables
    t.tenant_webhook_subscriptions = [{ id: WH_ID, brokerage_id: BA, url: "https://hooks.example.test/a", events: ["deal.stage_changed"], description: "Fixture",
      active: true, secret: RAW.WH, previous_secret: RAW.WH_PREV, created_at: OLD, last_success_at: null, last_failure_at: null, failure_count: 0,
      disabled_reason: null, disabled_at: null, secret_rotated_at: null, previous_secret_expires_at: null, created_by: U.OWNA }]
    t.global_settings = [{ id: GS_ID, brokerage_id: BA, app_name: "Alpha Realty", created_by_user_id: U.OWNA, ...Object.fromEntries(gsSecrets.map((c) => [c, gsRaw(c)])) }]
    t.platform_credentials = [
      cred(PC.ADS, "google_ads", { developer_token: RAW.DEV, login_customer_id: "1234567890" }, { access_token: RAW.SEALED, refresh_token: RAW.SEALED, account_id: "123-456-7890" }),
      cred(PC.TW, "twilio", { auth_token: RAW.TWILIO, from_number: "+15550100" }, { api_key: RAW.SEALED }),
      cred(PC.IDX, "idx_broker", { api_key: RAW.IDXKEY, partner_key: RAW.PARTNER, account_label: "Main IDX" }),
    ]
    // Platform staff acting as tenant A's owner: an open READ-ONLY support grant (lib/platform/impersonation.ts reads this row).
    t.platform_impersonation_sessions = [{ id: id("5", 46), actor_user_id: U.PSTAFF, target_brokerage_id: BA, target_user_id: U.OWNA, mode: "read_only", started_at: OLD, expires_at: FAR, ended_at: null, reason: "Support ticket fixture" }]
  }

  // ── the masker's forms (pure) ──
  check("SM-0 the masker loads and keeps its default form (12+ characters → `••••` and the last four; shorter → `••••`; nothing → \"\")",
    !!mask && mask("abcdefghij9a7Z") === "••••9a7Z" && mask("short") === "••••" && mask("") === "" && mask(null) === "" && mask("   ") === "", { err: sag?.__err })
  check("SM-0 …a public prefix stays in front and the tail is judged after it; `tail: false` shows no character; a sealed envelope shows none",
    !!mask && mask(RAW.WH, { prefix: "whsec_" }) === "whsec_••••AbCd" && mask(RAW.SMTP, { tail: false }) === "••••" && mask(RAW.SEALED) === "••••" && mask("whsec_short", { prefix: "whsec_" }) === "whsec_••••")

  // ── the derived census ──
  const { scanned, verdicts } = await secretDoorCensus()
  const provCols = Object.entries(census.provider).flatMap(([t, cs]) => cs.map((c) => `${t}.${c}`))
  console.log(`  census · columns: ${census.columns} in ${census.tables} tables (schema snapshot) → ${census.shaped} secret-shaped by name → ${provCols.length} provider secrets (+ SECRET_STORE_COLUMNS), ${census.link.length} link capabilities, ${census.documents.length} document set(s); config-borne keys [${census.configKeys.join(", ")}] in ${census.configStores.join(", ")}.config`)
  console.log(`  census · provider secrets: ${provCols.join(", ")}`)
  console.log(`  census · NOT masked (classified): link capabilities ${census.link.join(", ")} · document sets ${census.documents.join(", ")}`)
  console.log(`  census · doors scanned: ${Object.entries(scanned).map(([k, n]) => `${k} ${n}`).join(", ")} → ${verdicts.length} read a secret-bearing field (${verdicts.reduce((a, v) => a + v.reads.length, 0)} reads)`)
  for (const v of verdicts) {
    const tag = !v.display ? "server-use/presence" : v.kind === "client" ? "BROWSER-DIRECT" : doorHolds(v) ? "MASKED" : "CLEAR"
    console.log(`     ${tag.padEnd(19)} ${v.kind.padEnd(6)} ${v.file} — ${v.reads.map((r) => `${r.table}:${r.line}[${r.star ? "*" : [...r.named, ...(r.config ? ["config"] : [])].join("+")}]`).join(" ")} · uses masked ${v.uses.masked} presence ${v.uses.presence} server ${v.uses.server} clear ${v.uses.clear}${v.clearAt.length ? ` (clear at line ${v.clearAt.join(",")})` : ""}${v.configHandoff ? " · config handed on" : ""}${v.rowHandoff ? " · whole row handed on" : ""}`)
  }
  const display = verdicts.filter((v) => v.display && v.kind !== "client")
  const failing = display.filter((v) => !doorHolds(v))
  negative("SM-1", `every SERVER door in the derived census that hands a stored secret onward calls THE masker and hands nothing on in clear (${display.length} display door(s): ${display.map((v) => v.file).join(", ")})`,
    display.length >= 4 && failing.length === 0, failing.map((v) => `${v.file} masker=${v.callsMasker} clear@${v.clearAt.join(",")}`))
  for (const want of ["app/actions/tenant-webhooks.ts", "app/actions/settings/integrations.ts", "app/actions/onboarding/tech-stack.ts", "lib/kernel/global-settings.ts"]) {
    check(`SM-1 the census FINDS ${want} as a display door (a census that cannot see a known door proves nothing)`, display.some((v) => v.file === want))
  }
  // SM-2 (closed in code, wave 159 follow-up): no CLIENT component reads a secret-bearing field itself. Base: the IDX Broker
  // settings page read platform_credentials.config from the browser and put the stored partner key into an input. The
  // database-side half (the browser role keeps SELECT on the secret columns) is owner packet m1369, not code.
  const direct = verdicts.filter((v) => v.display && v.kind === "client" && !doorHolds(v))
  negative("SM-2", `no client component reads a secret-bearing field from the browser (${direct.length} found: ${direct.map((v) => v.file).join(", ") || "none"}) — the bytes would arrive by the database's own row security, where no server masker can stand`,
    direct.length === 0, direct.map((v) => ({ file: v.file, reads: v.reads.map((r) => `${r.table}:${r.line}`) })))
  const PAGE_CRED_READ = /\.from\(\s*"platform_credentials"\s*\)\s*\.select\(/
  const idxPage = code("app/dashboard/settings/integrations/idx-broker/page.tsx")
  check("SM-2 the IDX Broker page asks the server door (getIdxBrokerCredentialView) and reads no credential row itself",
    /getIdxBrokerCredentialView\(\)/.test(idxPage) && !PAGE_CRED_READ.test(stripComments(raw("app/dashboard/settings/integrations/idx-broker/page.tsx"))))
  check("SM-2 POSITIVE CONTROL: the page-read finder sees the base shape (a browser `.from(\"platform_credentials\")` then `.select(` on the next line) and not the same words in a comment",
    PAGE_CRED_READ.test(stripComments(`const { data } = await supabase\n  .from("platform_credentials")\n  .select("id, config")`)) && !PAGE_CRED_READ.test(stripComments(`// .from("platform_credentials").select("id")`)))
  // Positive controls — the SAME judge on planted specimens and on a real door with its masker removed.
  const planted = judgeDoor("planted.ts", "action", `"use server"\nexport async function leak() {\n  const { data: row } = await svc.from("tenant_webhook_subscriptions").select("id, secret").maybeSingle()\n  return { secret: row.secret }\n}\n`, census)
  check("SM-1 POSITIVE CONTROL: a planted action returning `row.secret` is judged CLEAR (display, no masker)", !!planted && planted.display && !doorHolds(planted), planted)
  const sink = judgeDoor("sink.ts", "action", `"use server"\nexport async function use() {\n  const { data: cred } = await svc.from("platform_credentials").select("api_key").maybeSingle()\n  if (!cred?.api_key) return { ok: false }\n  const key = decryptSecret(cred.api_key)\n  await callProvider(key)\n  return { ok: true }\n}\n`, census)
  check("SM-1 POSITIVE CONTROL: a planted action that only tests presence and decrypts toward the provider is NOT a display door", !!sink && !sink.display, sink)
  const wild = judgeDoor("wild.ts", "lib", `export async function settings() {\n  const { data: row } = await svc.from("global_settings").select("*").maybeSingle()\n  return row\n}\n`, census)
  check("SM-1 POSITIVE CONTROL: a planted wildcard read whose whole row is returned is judged CLEAR (no masker)", !!wild && wild.rowHandoff && !doorHolds(wild), wild)
  const cfgOut = judgeDoor("cfg.ts", "action", `"use server"\nexport async function list() {\n  const { data } = await svc.from("platform_credentials").select("id, config")\n  return (data ?? []).map((row) => ({ id: row.id, config: row.config }))\n}\n`, census)
  check("SM-1 POSITIVE CONTROL: a planted action returning each row's whole `config` is judged CLEAR (config handed on, no masker)", !!cfgOut && cfgOut.configHandoff && !doorHolds(cfgOut), cfgOut)
  const cfgIn = judgeDoor("cfgin.ts", "action", `"use server"\nexport async function state() {\n  const { data } = await svc.from("platform_credentials").select("id, config")\n  const byId = new Map()\n  for (const r of data ?? []) byId.set(r.id, { config: r.config })\n  await svc.from("platform_credentials").update({ config: { ...data[0].config, checked: true } })\n  return { ok: true, count: byId.size }\n}\n`, census)
  check("SM-1 POSITIVE CONTROL: a planted action keeping config in a Map and writing it back is NOT a display door", !!cfgIn && !cfgIn.display, cfgIn)
  const browser = judgeDoor("browser.tsx", "client", `"use client"\nexport function Page() {\n  useEffect(() => { supabase.from("platform_credentials").select("id, config").maybeSingle().then(({ data }) => setLabel(data?.account_name)) }, [])\n}\n`, census)
  check("SM-1 POSITIVE CONTROL: a planted CLIENT read of a secret-bearing field is a hand-off whatever the code does next (HELD, never a pass)", !!browser && browser.display && !doorHolds(browser), browser)
  const unmaskedSrc = raw("app/actions/tenant-webhooks.ts").replace(/mask(?:Staff|Webhook)Secret\(/g, "String(")
  const unmasked = judgeDoor("app/actions/tenant-webhooks.ts", "action", unmaskedSrc, census)
  check("SM-1 POSITIVE CONTROL: the real webhook door with its masker removed (source mutated in memory) turns the rule RED", !!unmasked && !doorHolds(unmasked), unmasked && { clearAt: unmasked.clearAt, masker: unmasked.callsMasker })

  // ── ONE masker: the duplicate is gone (tombstoned onto the survivor) and no page builds a mask of its own ──
  const core = code("lib/platform/tenant-webhooks-core.ts")
  const codeCache = new Map<string, string>()
  const codeOf = (f: string) => { let c = codeCache.get(f); if (c === undefined) { c = code(f); codeCache.set(f, c) } return c }
  const appLib = walkTree("app").concat(walkTree("lib"))
  const secondMasker = appLib.filter((f) => /\bmaskWebhookSecret\b/.test(codeOf(f)))
  negative("SM-3", `the second masker is gone — no live code names maskWebhookSecret (${secondMasker.length}), and the tombstone in lib/platform/tenant-webhooks-core.ts names the survivor at file:line`,
    core.length > 0 && secondMasker.length === 0 && /staff-action-gate\.ts:\d+ maskStaffSecret/.test(raw("lib/platform/tenant-webhooks-core.ts")), secondMasker)
  check("SM-3 POSITIVE CONTROL: the finder sees a live `export function maskWebhookSecret(` (and not the same words in a comment)",
    /\bmaskWebhookSecret\b/.test(blankStrings(stripComments("export function maskWebhookSecret(s: string) {}"))) && !/\bmaskWebhookSecret\b/.test(blankStrings(stripComments("// maskWebhookSecret was merged"))))
  const handMasks = appLib.filter((f) => f !== "lib/platform/staff-action-gate.ts" && /\.(secret|api_key|access_token|auth_token|token)\s*\.\s*slice\(\s*-4\s*\)/.test(codeOf(f)))
  negative("SM-3", `no file outside the masker builds a secret's last-four itself (${handMasks.length} found)`, handMasks.length === 0, handMasks)
  check("SM-3 POSITIVE CONTROL: the finder flags the base shape (`whsec_…${res.secret.slice(-4)}`)", /\.(secret|api_key|access_token|auth_token|token)\s*\.\s*slice\(\s*-4\s*\)/.test(blankStrings("const m = `whsec_…${res.secret.slice(-4)}`")))
  const reveal = (s: string) => /export\s+async\s+function\s+\w*(reveal|unmask|showSecret|viewSecret)\w*\s*\(/i.test(s)
  const reveals = appLib.filter((f) => f.startsWith("app/") && reveal(codeOf(f)))
  check(`SM-3 no staff "reveal" door exists (${reveals.length}) — so none can bypass a privileged act's window; a future one must go through beginPrivilegedStaffAct`, reveals.length === 0, reveals)
  check("SM-3 POSITIVE CONTROL: the reveal finder flags a planted `export async function revealProviderKey(`", reveal("export async function revealProviderKey(id: string) {}"))

  // ── global_settings: the redaction covers every secret column the snapshot names, declared on the row type or not ──
  const gsMod = await load("lib/kernel/global-settings.ts")
  const gsList: string[] = Array.isArray(gsMod?.GLOBAL_SETTINGS_SECRET_FIELDS) ? [...gsMod.GLOBAL_SETTINGS_SECRET_FIELDS] : []
  const covers = (list: string[]) => gsSecrets.length > 0 && gsSecrets.every((c) => list.includes(c))
  negative("SM-4", `the settings redaction's list covers every secret-shaped global_settings column of the snapshot (${gsSecrets.length}: derived, not typed here)`, covers(gsList), { gsList, gsSecrets })
  check("SM-4 POSITIVE CONTROL: a list missing one snapshot column fails the rule", gsSecrets.length > 1 && !covers(gsSecrets.slice(1)))

  // ── DRIVEN: each door's serialized response, to the tenant and to platform staff acting as the tenant ──
  const tw = await load("app/actions/tenant-webhooks.ts")
  seed(); as(U.OWNA)
  let r: any = await quiet(() => tw.listWebhookSubscriptions())
  check("SM-5 POSITIVE: the tenant owner's webhook list shows the subscription with its secret as `whsec_••••` + the last four",
    r?.ok === true && r.rows?.length === 1 && r.rows[0].secretMasked === "whsec_••••AbCd", { r })
  check("SM-5 (both trees): …and the serialized list carries neither the signing secret nor the previous one", leaks(r).length === 0, leaks(r))
  seed(); as(U.PSTAFF)
  r = await quiet(() => tw.listWebhookSubscriptions())
  check("SM-5 (both trees): platform staff on the webhook list get no secret either (the door answers the session's own seat; act-as is not routed there — owner question in the report)",
    leaks(r).length === 0 && r?.ok !== true, { r })
  seed(); as(U.OWNA)
  r = await quiet(() => tw.createWebhookSubscription({ url: "https://hooks.example.test/new", events: ["deal.stage_changed"] }))
  negative("SM-6", "a NEW subscription's response carries the masked form from THE masker beside the once-shown secret (the page builds no mask of its own)",
    r?.ok === true && typeof r.secret === "string" && r.secretMasked === `whsec_••••${r.secret.slice(-4)}`, { keys: r && Object.keys(r) })
  // The masker removed from the REAL door (a copy in the OS temp dir, imports resolved to this tree): the raw secret reaches the response.
  const ctlDir = join(tmpdir(), "w159a4-secret-masking"); mkdirSync(ctlDir, { recursive: true })
  // `.mts`: the OS temp dir has no package.json, and an ES module must stay one there (its stubs are data: URLs).
  const ctlFile = join(ctlDir, "tenant-webhooks-unmasked.mts"); writeFileSync(ctlFile, unmaskedSrc)
  let ctl: any = null
  try { ctl = await import(pathToFileURL(ctlFile).href) } catch (e) { ctl = { __err: String(e) } }
  seed(); as(U.OWNA)
  r = ctl?.listWebhookSubscriptions ? await quiet(() => ctl.listWebhookSubscriptions()) : ctl
  check("SM-5 POSITIVE CONTROL (driven): the same door with its masker removed puts the raw signing secret in the serialized response — the SM-5 check would be RED",
    r?.ok === true && leaks(r).includes(RAW.WH), { leaks: leaks(r), err: ctl?.__err })

  const gsa = await load("app/actions/settings/global-settings-actions.ts")
  const gsHolds = (v: any) => v && v.app_name === "Alpha Realty" && gsSecrets.every((c) => v[c] === null && v.secrets_masked?.[c] === "••••")
    && v.smtp_password_configured === true && v.ghl_api_key_configured === true
  seed(); as(U.OWNA)
  r = await quiet(() => gsa.fetchGlobalSettings())
  negative("SM-7", `the tenant owner's settings read returns every secret column (${gsSecrets.length}) as null + THE masker's configured form, the rest intact`, gsHolds(r), { leaks: leaks(r) })
  negative("SM-7", "…and the serialized settings carry no stored secret (the retired CRM key column rode the row spread out in clear)", leaks(r).length === 0, leaks(r))
  seed(); as(U.PSTAFF)
  r = await quiet(() => gsa.fetchGlobalSettings())
  negative("SM-8", "platform staff acting as the owner (a read-only support grant) see the SAME masked settings — everything visible, no secret in clear", gsHolds(r) && leaks(r).length === 0, { leaks: leaks(r), r: r?.__threw })

  const integ = await load("app/actions/settings/integrations.ts")
  const credHolds = (rows: any) => {
    if (!Array.isArray(rows) || rows.length !== 3) return false
    const by = (p: string) => rows.find((x: any) => x.platform === p)
    const ads = by("google_ads"), twl = by("twilio"), idx = by("idx_broker")
    return ads?.config?.developer_token === "••••" && ads?.config?.login_customer_id === "1234567890" && ads?.access_token_configured === true
      && twl?.config?.auth_token === "••••" && twl?.config?.from_number === "+15550100" && twl?.api_key_configured === true
      && idx?.config?.api_key === "••••" && idx?.config?.partner_key === "••••" && idx?.config?.account_label === "Main IDX"
  }
  seed(); as(U.OWNA)
  r = await quiet(() => integ.getPlatformCredentials())
  negative("SM-9", "the tenant's own integrations read shows every config secret as THE masker's configured form — the platform's Google Ads developer token, the Twilio auth token, the IDX keys — and the rest intact",
    credHolds(r), { leaks: leaks(r), r: Array.isArray(r) ? r.map((x: any) => ({ p: x.platform, config: Object.keys(x.config ?? {}) })) : r })
  negative("SM-9", "…and the serialized credentials carry no stored secret and no sealed envelope", leaks(r).length === 0, leaks(r))
  seed(); as(U.PSTAFF)
  r = await quiet(() => integ.getPlatformCredentials())
  negative("SM-10", "platform staff acting as the owner see the SAME masked credentials (staff see everything; secrets never in clear)", credHolds(r) && leaks(r).length === 0, { leaks: leaks(r), r: (r as any)?.__threw })

  const ts = await load("app/actions/onboarding/tech-stack.ts")
  seed(); as(U.OWNA)
  r = await quiet(() => ts.getMaskedCredentials("idx_broker", BA))
  negative("SM-11", "the onboarding credential panel shows a password field in THE masker's configured form and a secret-NAMED text field (the partner key) as `••••` + its last four — never its first four",
    r?.error === null && r?.data?.api_key === "••••" && r?.data?.partner_key === "••••Pk5v" && r?.data?.account_label === "Main••••••••" && !JSON.stringify(r).includes(RAW.PARTNER.slice(0, 4)),
    { data: r?.data && Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, String(v).replace(/[A-Za-z0-9]{5,}/g, "<run>")])) })
  check("SM-11 (both trees): …and the panel's serialized response carries no stored secret", leaks(r).length === 0, leaks(r))
  seed(); as(U.PSTAFF)
  r = await quiet(() => ts.getMaskedCredentials("idx_broker", BA))
  check("SM-11 (both trees): platform staff on the onboarding panel get no secret either (the panel answers the tenant's own admin seat only)", leaks(r).length === 0 && !r?.data, { error: r?.error, threw: r?.__threw })

  // ── SM-12 / SM-13 (SM-2 closed in code): the IDX Broker page's server door, and a save that never erases what the page no
  //    longer holds. The row is the page's own identity: owner-keyed, platform "idxbroker" (CONNECTOR_PROVIDERS.listing). ──
  const IDX_ROW = id("5", 47)
  const REPLACEMENT = "PkW9a4ReplacementFixture0000Rp6u"
  const seedIdx = () => {
    seed()
    ;(G.__A4.mem as MemClient).tables.platform_credentials.push(cred(IDX_ROW, "idxbroker", { partner_key: RAW.PARTNER, account_label: "Main IDX" }, { api_key: RAW.SEALED, account_name: "Main IDX" }))
  }
  const { decryptSecret } = await import("../lib/security/secret-crypto")
  const sealedAs = (stored: unknown, plain: string): boolean => typeof stored === "string" && stored !== plain && decryptSecret(stored) === plain
  const storedIdxConfig = (): Record<string, unknown> => ((((G.__A4.mem as MemClient).tables.platform_credentials ?? []).find((x: Row) => x.id === IDX_ROW)?.config ?? {}) as Record<string, unknown>)
  seedIdx(); as(U.OWNA)
  r = await quiet(() => integ.getIdxBrokerCredentialView())
  negative("SM-12", "the IDX Broker page's server door returns the stored partner key only as THE masker's form (`••••` + the last four) and the API key only as a presence bit — no config, no key",
    r?.ok === true && r.view?.id === IDX_ROW && r.view.partner_key_masked === "••••Pk5v" && r.view.api_key_configured === true && r.view.account_name === "Main IDX" && !("config" in r.view),
    { ok: r?.ok, error: r?.error, keys: r?.view && Object.keys(r.view), threw: r?.__threw })
  negative("SM-12", "…and its serialized payload carries no stored secret and no sealed envelope", r?.ok === true && leaks(r).length === 0, leaks(r))
  for (const [seat, label] of [[U.AGA1, "an agent"], [U.LEADA1, "a team lead"]] as const) {
    seedIdx(); as(seat)
    r = await quiet(() => integ.getIdxBrokerCredentialView())
    negative("SM-12", `${label}'s seat is refused in words — no connection and no secret in the payload`,
      r?.ok === false && typeof r.error === "string" && r.error.length > 0 && !r.view && leaks(r).length === 0, { ok: r?.ok, error: r?.error, threw: r?.__threw, leaks: leaks(r) })
  }
  // The masker removed from the REAL door (a copy in the OS temp dir, imports resolved to this tree): the raw key reaches the payload.
  const integCtlFile = join(ctlDir, "integrations-unmasked.mts")
  writeFileSync(integCtlFile, raw("app/actions/settings/integrations.ts").replace(/maskStaffSecret\(/g, "String("))
  let integCtl: any = null
  try { integCtl = await import(pathToFileURL(integCtlFile).href) } catch (e) { integCtl = { __err: String(e) } }
  seedIdx(); as(U.OWNA)
  r = integCtl?.getIdxBrokerCredentialView ? await quiet(() => integCtl.getIdxBrokerCredentialView()) : integCtl
  check("SM-12 POSITIVE CONTROL (driven): the same door with THE masker removed puts the raw partner key in the payload — the SM-12 check would be RED",
    r?.ok === true && leaks(r).includes(RAW.PARTNER), { leaks: leaks(r), err: integCtl?.__err })

  seedIdx(); as(U.OWNA)
  r = await quiet(() => integ.upsertPlatformCredential({ platform: "idxbroker", scope: "brokerage", account_name: "Main IDX" }))
  negative("SM-13", "saving the IDX connection with the partner-key box EMPTY keeps the stored partner key (the page shows only the mask, so it has nothing to send back)",
    r?.success === true && storedIdxConfig().partner_key === RAW.PARTNER, { r, configKeys: Object.keys(storedIdxConfig()) })
  seedIdx(); as(U.OWNA)
  r = await quiet(() => integ.upsertPlatformCredential({ platform: "idxbroker", scope: "brokerage", account_name: "Main IDX", config: { partner_key: REPLACEMENT } }))
  check("SM-13 POSITIVE: a NEW partner key typed replaces the stored one, and the row's other config keys stay",
    r?.success === true && sealedAs(storedIdxConfig().partner_key, REPLACEMENT) && storedIdxConfig().account_label === "Main IDX", { r, configKeys: Object.keys(storedIdxConfig()) })
  check("SM-13 CONTROL (FIXTURE MOVED): a plaintext partner key in the row is RED — the check asks for a sealed value that opens to the key",
    !sealedAs(REPLACEMENT, REPLACEMENT))
}

async function main() {
  console.log(`WAVE 159 · LANE 159A4 — ROOT=${AT_BASE ? ROOT : "(this tree)"}`)
  await sectionDocuments()
  await sectionChat()
  await sectionStale()
  await sectionIdentity()
  await sectionCoordinated()
  await sectionFraud()
  await sectionPolicy()
  await sectionDeactivation()
  await sectionTwin()
  await sectionVoiceTts()
  await sectionImages()
  await sectionMatrix()
  await sectionComplianceSend()
  await sectionOwnerOfRecord()
  sectionSource()
  sectionReengagement()
  sectionFixedRows()
  await sectionSecretMasking()

  console.log("\n" + "─".repeat(78))
  if (AT_BASE) console.log(`NEGATIVE CONTROL (base): ${admitted.length} negative case(s) ADMITTED at base — ${admitted.join(", ") || "none"}`)
  else console.log(`negative cases admitted on this tree: ${admitted.length ? admitted.join(", ") : "none"}`)
  if (held.length) { console.log(`HELD (run, still admitted, owned by another lane's primitive): ${held.length}`); for (const h of held) console.log(`  - ${h}`) }
  if (fails.length) { console.log("FAILURES:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_A4_PASS" : "WAVE159_A4_FAIL")
  console.log("BLIND SPOTS:")
  for (const b of BLIND_SPOTS) console.log(`  · ${b}`)
  process.exit(failed === 0 ? 0 : 1)
}
const BLIND_SPOTS: string[] = [
  "SIMULATED: the in-memory database has no row security, CHECK, FK or trigger; every product module ran against it through the service-client seam.",
  "Counted seams, not exercised: the model (streamTextRouted, the reply drafter), the ledger (it RUNS the step it wraps), the engagement engine, the lead-assignment kernel, the phone binding, the provider tool builders.",
  "Driven ONE door per gate: the lane's other doors share a driven door's helper (the list scope, the contact gate, approver narrowing, the record scope for fan-outs) and are covered by the existing guards named in the report (customer1, platform2, round5, wave156-j, canaries, notification-fanout), not re-driven here.",
  "Not driven: the copilot's advance_listing_stage / advance_transaction_stage (tenant-pinned here; their server actions hold the deal and listing desks), the fraud topic pool, the accounting page's connection and sync panels, the approval-queue aggregator's generic decisions — listed in the report as owner questions or cross-lane.",
  "OWNER-HELD: a human ISA's assignment is OWNER SQL m1350 (contacts.isa_user_id, NOT APPLIED). Driven here: the ISA refused IN WORDS while the column is absent (MX-5 OWNER-HELD); the post-m1350 admit/refuse pair is SIMULATED (the column added to the in-memory table only).",
  "OC-5's 'TC on the deal' is 159A0's resolver as written: a coordinator's CONTACTS are contacts.tc_user_id; a deal they coordinate (transactions.coordinator_id / transaction_assignments) gives its deals and listings, not every party to it — a deal party with no tc_user_id is refused (owner question in the report).",
  "OC-4 consumed on ONE door of this lane (the community-video send — act send_campaign). The compliance refusals still driven here (DE-7, ST-3, ST-5, CO-4) are acts OUTSIDE the four-act vocabulary (deactivation, lead desk, workspace administration); the send's version is re-read inside the audited write, but the publish library's own stamp is not compare-and-set — a change landing between that re-read and the publish is not caught (check-then-act window).",
  "OC-7: the staff gate is driven on the image library (save and remove, platform and tenant rows, a revoked platform role). Its privileged window uses the real clock inside the product (beginPrivilegedStaffAct); the guard asserts no time. maskStaffSecret is now WIRED (§SM): the webhook list/create/rotate, the tenant settings read, the integrations read and the onboarding credential panel.",
  "§SM census reads source, not data: a secret column is found by NAME (schema snapshot) plus SECRET_STORE_COLUMNS, and a config secret by CONFIG_SECRET_KEYS or a secret-shaped key NAME — a secret stored under an innocent name (e.g. `config.value`) is unseen. Link capabilities (unsubscribe/invite/share/feedback/session tokens) and vendor compliance document sets are classified, not masked (owner question in the report).",
  "§SM parse limits: a `.select(` built from a variable or a template is unseen; `row[\"col\"]` bracket access, a shorthand object (`{ secret }`), a Promise.all positional binding and a destructured column are not followed; a decrypted value is followed ONE call deep (the sink set); parens inside a template or regex literal can mislead the enclosing-call walk; a lib reader is followed one import from a door and only for a wildcard read.",
  "§SM browser-direct reads: 0 client components read a secret-bearing field (SM-2; the IDX Broker page now asks a server door). The census proves the CODE asks nothing — the DATABASE still grants SELECT on the 24 secret columns to `anon` and `authenticated` (live read 2026-12-07T21:45:16Z), so a hand-written request from a signed-in browser still reads them until owner packet m1369 (NOT APPLIED) runs. `config` jsonb (where the partner key lives) is not column-protectable and is held (m1369 Part 2).",
  "§SM SM-12/13 drive the server door and the save on the in-memory database; which CLIENT the door uses (the service client after the gate) is not distinguishable there — both seams return the same in-memory client.",
  "§SM a provider's error text echoed back (e.g. an integration test's result detail) is not scanned; no staff 'reveal' door exists today, so none is driven — the rule only asserts none appears without a privileged act.",
]
main()
