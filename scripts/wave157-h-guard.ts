#!/usr/bin/env tsx
/**
 * scripts/wave157-h-guard.ts — wave 157, lane 157H. EXTERNAL ACTIVITY: ONE GOVERNED ENTRY, REAL SOURCES, NO PHANTOM PERSON.
 *
 * Owner: "wire external activity action." Ratified D19 (external activity only from an actually observed first-party or
 * contracted integrated event with provenance) and D25 (keep the legitimate trackExternalActivity wired; remove only the
 * fabricated tracking). Survivor: lib/intent/external-activity.ts (trackExternalActivity / syncConnectedIdxActivity).
 *
 * §S  SOURCE RULES (comment-stripped source, each with a positive control):
 *       S1 no "use server" file exports trackExternalActivity (the public door that took a caller-supplied visitor / interest);
 *       S2 every person-level external_behavior insert is the survivor's; the listing lane's insert names no person;
 *       S3 the behavioural reader reads external_behavior by CONTACT, tenant-pinned — not through visitor signal ids;
 *       S4 the IDX sync walks the entry (no direct lead_idx_property_interactions insert left in the action file);
 *       S5 the IDX client cannot turn an outage into "no activity";
 *       S6 the data-subject request exports and erases the connected-integration activity.
 * §A  W157-19 — one verified external Contact activity (the tenant's connected IDX account: a showing request) → ONE row with its
 *     evidence and ONE call to the life-change responder; replay → nothing new. NEGATIVE: an anonymous site visit, a neighbourhood
 *     permit naming a person, a household IP / shared email, another tenant's contact → no person-level row, no responder call.
 * §B  W157-20 — a grounded first-person public post → ONE RawData candidate through the ONE producer (counted ingest), no contact,
 *     no responder. NEGATIVE: a competitor's post → topic pool only (zero RawData, zero responder); a third party's post → no
 *     person record; a stale post → nothing.
 * §C  CANARIES / RECOVERY — a site cookie alone → zero Raw Leads; 90-day-old chatter is never "breaking" (control: one hour);
 *     duplicate webhook once; outage → capped pending retry (never "no activity"); revoked integration → the queued retry fetches
 *     nothing and acts on nothing; a platform-only IDX key is not the tenant's; undated → research only; an opted-out contact →
 *     nothing recorded; a model/body cannot set the tenant.
 * §D  ERASURE — eraseExternalActivityForSubject deletes the subject's IDX activity inside the tenant only (counted); the visitor
 *     selector erases the survivor's contact-keyed external_behavior rows.
 *
 * RED AT BASE: W157H_ROOT=<base tree> runs the same checks against the starting commit (the survivor module is ABSENT there, so
 * §A–§D fail as "absent at base"; §S fails on the old code).
 * SIMULATED: in-memory Supabase; the IDX provider, the responder, the RawData producer, the topic intake and the movement recorder
 * are COUNTED seams. The action ledger is the REAL lib/kernel/action-ledger.ts withActionLedger on the in-memory client with the
 * live UNIQUE(idempotency_key). The public-request play is the REAL runPublicRequestPlay (its ingest / dedup reads are seams).
 */
import { existsSync, readFileSync, statSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157H_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── ids + the run's own clock (no calendar fixture is judged against the real clock) ───────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const C1 = u("c", 1), C2 = u("c", 2), C_OPT = u("c", 3), C_POLL = u("c", 4), C_REVOKE = u("c", 5), C_HH1 = u("c", 6), C_HH2 = u("c", 7), C_ERASE = u("c", 8)
const M1 = u("d", 1)
const NOW = new Date()
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const H = 3_600_000, D = 86_400_000

// ── seams installed BEFORE any product module loads ────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__H = { mem: null as MemClient | null }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__H.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__H.mem }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (aliased) return { url: pathToFileURL(aliased).href, shortCircuit: true }
    return next(spec, ctx)
  },
})
async function load(rel: string): Promise<any> {
  const p = join(ROOT, rel)
  if (!existsSync(p)) throw new Error(`ABSENT at this tree: ${rel}`)
  return import(pathToFileURL(p).href)
}
async function quiet<T>(f: () => Promise<T>): Promise<T> {
  const o = { log: console.log, error: console.error, warn: console.warn, info: console.info }
  console.error = () => {}; console.warn = () => {}; console.info = () => {}
  try { return await f() } finally { Object.assign(console, o) }
}

// ── the world ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
function world(): MemClient {
  const mem = memSupabase({
    contacts: [
      { id: C1, brokerage_id: B1, email: "pat.client@example.test", phone: "8505550101", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C2, brokerage_id: B2, email: "other.tenant@example.test", phone: "8505550102", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_OPT, brokerage_id: B1, email: "opted.out@example.test", phone: null, contact_type: "buyer", deleted_at: null, opted_out_at: ago(5 * D) },
      { id: C_POLL, brokerage_id: B1, email: "poll.me@example.test", phone: null, contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_REVOKE, brokerage_id: B1, email: "revoke.me@example.test", phone: null, contact_type: "buyer", deleted_at: null, opted_out_at: null },
      // A HOUSEHOLD: two people, one shared inbox.
      { id: C_HH1, brokerage_id: B1, email: "the.smiths@example.test", phone: null, contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_HH2, brokerage_id: B1, email: "the.smiths@example.test", phone: null, contact_type: "seller", deleted_at: null, opted_out_at: null },
      { id: C_ERASE, brokerage_id: B1, email: "erase.me@example.test", phone: null, contact_type: "buyer", deleted_at: null, opted_out_at: null },
    ],
    agent_action_ledger: [], external_behavior: [], lead_idx_property_interactions: [], raw_scraped_leads: [], leads: [],
    behavioral_signals: [], site_activity: [], website_visitors: [], person_identity_evidence: [], person_identities: [],
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true })
  // m687: `attempts integer NOT NULL DEFAULT 1` — the column default the live table applies (the ledger's re-claim is guarded on it;
  // scripts/action-ledger-guard.ts models the same default).
  const from = mem.from.bind(mem)
  ;(mem as any).from = (t: string) => {
    const b: any = from(t)
    if (t !== "agent_action_ledger") return b
    const insert = b.insert.bind(b)
    b.insert = (v: any) => insert(Array.isArray(v) ? v.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...v })
    return b
  }
  G.__H.mem = mem
  return mem
}
const rows = (m: MemClient, t: string) => (m.tables[t] ?? []) as Row[]

/** Counted seams for one scenario. */
function seams(over: { integration?: any } = {}) {
  const c = { respond: [] as any[], ingest: [] as any[], topic: [] as any[], movement: [] as any[], integrationReads: 0 }
  const integration = over.integration ?? { status: "credential_found", ownerType: "brokerage" }
  const deps: any = {
    now: NOW,
    respond: async (_svc: any, input: any) => { c.respond.push(input); return { action: "isa_engagement", subjectClass: "contact", kind: "buying", reason: "seam: the ISA engaged" } },
    ingest: async (p: any) => { c.ingest.push(p); return { inserted: p.records.length, skipped_duplicate: 0, skipped_not_viable: 0, skipped_territory: 0, skipped_refused: 0, skipped_stale: 0, skipped_rights: 0, replayed: 0, envelope_columns_absent: 0, held_history: 0 } },
    topicIntake: async (_db: any, args: any) => { c.topic.push(args); return { ok: true, inserted: 1, merged: 0, excluded: [], rows: [], strippedFields: 0, sameObservation: 0, errors: [] } },
    recordMovement: async (_svc: any, input: any) => { c.movement.push(input); return { status: "recorded", id: "mv-1", evaluation: null } },
    integrationStatus: async () => { c.integrationReads++; return typeof integration === "function" ? integration() : integration },
    publicRequestDeps: {
      loadKnown: async () => ({ sourceRecordIds: new Set(), personKeys: new Set(), propertyKeys: new Set(), priorProviderResults: new Map(), scope: { brokerageId: B1, includesPlatformPool: false } }),
      findContact: async () => ({ contactId: null, error: null }),
    },
  }
  return { c, deps }
}

/** A scripted IDX provider (counted). */
function idxStub(modes: Array<"ok" | "outage" | "not_found">, items: any[]) {
  const s = { calls: 0 }
  const idx = {
    fetchLeadActivity: async (_email: string) => {
      s.calls++
      const m = modes.shift() ?? "ok"
      if (m === "outage") return { status: "unavailable", error: "IDX Broker activity fetch failed (503)" }
      if (m === "not_found") return { status: "not_found" }
      return { status: "ok", items }
    },
  }
  return { s, idx }
}

// ═══ §S — SOURCE RULES ═════════════════════════════════════════════════════════════════════════════════════════════════════
function walk(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const name of readdirSync(abs)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const p = join(abs, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(relative(ROOT, p), out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(relative(ROOT, p))
  }
  return out
}
const isUseServer = (src: string) => /^\s*["']use server["']/.test(src)
const exportsFn = (src: string, fn: string) => new RegExp(`export\\s+(?:async\\s+)?function\\s+${fn}\\b|export\\s+(?:const|let)\\s+${fn}\\b|export\\s*\\{[^}]*\\b${fn}\\b`).test(src)
/** The `.from("<table>").insert(` payloads in a stripped source (strings blanked only to find the call sites). */
function insertSites(src: string, table: string): string[] {
  const out: string[] = []
  const re = new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)\\s*\\.insert\\(`, "g")
  for (const m of src.matchAll(re)) out.push(src.slice(m.index!, m.index! + 900))
  return out
}

async function sectionS() {
  section("§S source rules (comment-stripped)")
  const files = [...walk("app"), ...walk("lib")]
  const publicDoors = files.filter((f) => { const s = code(f); return isUseServer(s) && exportsFn(s, "trackExternalActivity") })
  check(`S1 no "use server" file exports trackExternalActivity — a public door taking a caller-supplied visitor / interest (${files.length} files scanned)`, publicDoors.length === 0, publicDoors)
  const spec = stripComments(`"use server"\n// export async function trackExternalActivity(\nexport async function trackExternalActivity(data: any) { return data }`)
  check("S1 POSITIVE CONTROL: the finder sees a live public export (and not one inside a comment)", isUseServer(spec) && exportsFn(spec, "trackExternalActivity") && !exportsFn(stripComments(`"use server"\n// export async function trackExternalActivity(`), "trackExternalActivity"))

  const writers = files.filter((f) => insertSites(code(f), "external_behavior").length > 0)
  const li = insertSites(code("app/actions/lead-intelligence.ts"), "external_behavior")
  const survivor = insertSites(code("lib/intent/external-activity.ts"), "external_behavior")
  check("S2 external_behavior is written only by the survivor entry and the subjectless listing lane", writers.every((f) => f === "lib/intent/external-activity.ts" || f === "app/actions/lead-intelligence.ts") && survivor.length === 1, writers)
  check("S2 the listing lane's external_behavior insert names NO person (no contact_id, no behavioral_signal_id)", li.length === 1 && li.every((p) => !/behavioral_signal_id|contact_id/.test(p.slice(0, p.indexOf("})") > 0 ? p.indexOf("})") : 600))), li.map((p) => p.slice(0, 200)))
  check("S2 POSITIVE CONTROL: the finder sees an insert that names a visitor signal", /behavioral_signal_id/.test(insertSites(`x.from("external_behavior").insert({ behavioral_signal_id: s.id, source: "z" })`, "external_behavior")[0] ?? ""))

  const bs = code("lib/lead-intelligence/behavioral-summary.ts")
  const extRead = /\.from\(\s*"external_behavior"\s*\)[\s\S]{0,400}?(\.eq\(\s*"contact_id"|\.in\(\s*"behavioral_signal_id")/.exec(bs)
  check("S3 the behavioural reader reads external_behavior BY CONTACT (not through visitor signal ids) and pins the tenant", !!extRead && extRead[1].startsWith(".eq") && /extQuery\s*=\s*extQuery\.eq\(\s*"brokerage_id"/.test(bs) && !/\.in\(\s*"behavioral_signal_id"/.test(bs), extRead?.[0]?.slice(0, 200))
  const ctrl = /\.from\(\s*"external_behavior"\s*\)[\s\S]{0,400}?(\.eq\(\s*"contact_id"|\.in\(\s*"behavioral_signal_id")/.exec(`supabase.from("external_behavior").select("x").in("behavioral_signal_id", ids)`)
  check("S3 POSITIVE CONTROL: the rule recognises the signal-id read it retired", !!ctrl && ctrl[1].startsWith(".in"))

  const liCode = code("app/actions/lead-intelligence.ts")
  const syncBody = /async function syncIDXBrokerActivity\([\s\S]*?\n}\n/.exec(liCode)?.[0] ?? ""
  check("S4 the IDX sync walks the entry (syncConnectedIdxActivity) and inserts no IDX row itself", /syncConnectedIdxActivity\(/.test(syncBody) && insertSites(liCode, "lead_idx_property_interactions").length === 0, syncBody.slice(0, 200))
  check("S4 POSITIVE CONTROL: the finder sees a direct IDX insert", insertSites(`s.from("lead_idx_property_interactions").insert({ contact_id: c })`, "lead_idx_property_interactions").length === 1)

  const idxc = code("lib/idxbroker-client.ts")
  const fetchBody = /async fetchLeadActivity\([\s\S]*?\n  }\n/.exec(idxc)?.[0] ?? ""
  const swallows = (b: string) => /catch\s*\([^)]*\)\s*{[^}]*return\s*\[\s*\]/.test(b) || /if\s*\(\s*!\w+\.ok\s*\)[^}]*return\s*\[\s*\]/.test(b)
  check("S5 the IDX client cannot turn an outage into an empty activity list (an outage is `unavailable`)", !!fetchBody && !swallows(fetchBody) && /status:\s*"unavailable"/.test(fetchBody) && !/async getLeadActivity\(/.test(idxc), fetchBody.slice(0, 160))
  check("S5 POSITIVE CONTROL: the rule sees the old swallow", swallows(`try { x() } catch (error) { console.error(error); return [] }`))

  const dsr = code("app/actions/privacy/data-subject-requests.ts")
  check("S6 the data-subject request exports AND erases the connected-integration activity (fail closed)", /collectExternalActivityForSubject\(/.test(dsr) && /eraseExternalActivityForSubject\(/.test(dsr) && /if\s*\(\s*!externalErasure\.ok\s*\)/.test(dsr))
  check("S6 POSITIVE CONTROL: the rule needs both calls", !(/collectExternalActivityForSubject\(/.test("eraseExternalActivityForSubject(x)") && /eraseExternalActivityForSubject\(/.test("eraseExternalActivityForSubject(x)")))
}

// ═══ §A — W157-19 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A W157-19 — one verified external Contact activity → one row + one next action; nothing named from anonymity")
  const X = await load("lib/intent/external-activity.ts")
  const mem = world()
  const { c, deps } = seams()
  const showing = { id: "idx-act-1", mlsID: "MLS-1", address: "12 Gulf Breeze Pkwy, Pace, FL 32571", type: "showing_request", timeSpent: 40, timestamp: ago(3 * H), metadata: { id: "idx-act-1" } }
  const { s, idx } = idxStub(["ok"], [showing])
  const r = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx }, deps))
  const idxRows = rows(mem, "lead_idx_property_interactions")
  check("W157-19 POSITIVE: the connected IDX showing request → ONE contact activity row, on this tenant, at the EVENT's time, with its evidence digest", r.synced === true && r.admitted === 1 && idxRows.length === 1 && idxRows[0].contact_id === C1 && idxRows[0].brokerage_id === B1 && idxRows[0].occurred_at === showing.timestamp && typeof idxRows[0].interaction_metadata?.provenance?.evidence_digest === "string" && idxRows[0].requested_showing === true, { r, idxRows })
  check("W157-19 POSITIVE: explicit interest → ONE call to the life-change responder for THIS contact (the next useful action is decided now)", c.respond.length === 1 && c.respond[0].subject?.type === "contact" && c.respond[0].subject?.id === C1 && c.respond[0].brokerageId === B1 && c.respond[0].signalType === "buying_intent", c.respond)
  const led = rows(mem, "agent_action_ledger").filter((x) => x.action === "intent.external_activity.admit")
  check("W157-19 RECEIPT: one ledger row, executed, provenance only (no address / email / text in the receipt)", led.length === 1 && led[0].status === "executed" && !JSON.stringify(led[0].detail ?? {}).includes("Gulf Breeze") && !JSON.stringify(led[0].detail ?? {}).includes("pat.client"), led.map((x) => ({ s: x.status, d: x.detail })))
  check("W157-19 the provider was asked once", s.calls === 1, s)

  // Replay (a webhook redelivery / the same event on the next poll) — the entry directly, twice more.
  const ev = { family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "idx-act-1", observedAt: showing.timestamp, activity: { kind: "showing_requested", propertyAddress: showing.address, mlsNumber: "MLS-1" }, subject: { identity: "self_identified", email: "pat.client@example.test" } }
  const ver = { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "idxbroker" }, contactId: C1 }
  const r2 = await quiet(() => X.trackExternalActivity(mem, ev, ver, deps))
  check("W157-19 REPLAY: the same observed event again → `replayed`, no second row, no second responder call", r2.status === "replayed" && rows(mem, "lead_idx_property_interactions").length === 1 && c.respond.length === 1, { status: r2.status, code: r2.code })

  // NEGATIVES
  const before = { eb: rows(mem, "external_behavior").length, idx: rows(mem, "lead_idx_property_interactions").length, resp: c.respond.length, ingest: c.ingest.length }
  const anon = await quiet(() => X.trackExternalActivity(mem, { family: "anonymous_site_activity", provider: "tenant_site", observedAt: ago(H), activity: { kind: "page_view", propertyAddress: "9 Oak St, Pace, FL 32571" }, subject: { identity: "cookie" } }, { brokerageId: B1, verifiedBy: "first_party_session" }, deps))
  check("W157-19 NEGATIVE: an anonymous site visit → aggregate only — no person row, no Raw Lead, no responder", anon.route === "aggregate_only" && rows(mem, "external_behavior").length === before.eb && c.ingest.length === before.ingest && c.respond.length === before.resp, anon)
  const permit = await quiet(() => X.trackExternalActivity(mem, { family: "property_record", provider: "socrata_permits", sourceRecordId: "PRM-77", observedAt: ago(2 * D), activity: { kind: "property_record", propertyAddress: "44 Elm Ave, Pace, FL", zip: "32571" }, subject: { identity: "name_only", name: "Robert Jones" } }, { brokerageId: B1, verifiedBy: "cron" }, deps))
  const mv = c.movement[c.movement.length - 1]
  check("W157-19 NEGATIVE: a neighbourhood permit naming a person → PROPERTY intelligence on the address, the name never stored, no buyer intent, no responder", permit.route === "property_intelligence" && mv?.subject?.type === "property" && !JSON.stringify(mv ?? {}).includes("Robert Jones") && c.respond.length === before.resp && rows(mem, "external_behavior").length === before.eb, { permit: permit.code, mv })
  const hhIp = await quiet(() => X.trackExternalActivity(mem, { family: "authorized_partner_webhook", provider: "partner_x", sourceRecordId: "p-1", observedAt: ago(H), activity: { kind: "listing_saved", propertyAddress: "1 Bay Dr" }, subject: { identity: "household", email: "pat.client@example.test" } }, { brokerageId: B1, verifiedBy: "signed_webhook", integration: { provider: "partner_x" } }, deps))
  check("W157-19 NEGATIVE: a household IP / household signal is never matched to an individual (refused, nothing written)", hhIp.status === "refused" && hhIp.code === "shared_identity_not_a_person" && rows(mem, "external_behavior").length === before.eb && c.respond.length === before.resp, hhIp)
  const hhEmail = await quiet(() => X.trackExternalActivity(mem, { family: "connected_business_reply", provider: "gmail_connected", sourceRecordId: "msg-1", observedAt: ago(H), activity: { kind: "reply_stated_intent", side: "buyer" }, subject: { identity: "self_identified", email: "the.smiths@example.test" } }, { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "gmail" } }, deps))
  check("W157-19 NEGATIVE: an email two contacts share never picks the first person (refused)", hhEmail.status === "refused" && /share this email/.test(hhEmail.reason) && rows(mem, "external_behavior").length === before.eb, hhEmail)
  const xt = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "idx-act-x", brokerageId: B1 } as any, { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "idxbroker" }, contactId: C2 }, deps))
  check("W157-19 NEGATIVE: another tenant's contact → refused, nothing written (tenant comes from the verifying door)", xt.status === "refused" && xt.code === "contact_not_in_tenant" && rows(mem, "lead_idx_property_interactions").length === before.idx, xt)
  // POSITIVE CONTROL for the negatives: the SAME family with a person-capable identity on this tenant's contact IS admitted.
  const ok = await quiet(() => X.trackExternalActivity(mem, { family: "connected_business_reply", provider: "gmail_connected", sourceRecordId: "msg-2", observedAt: ago(H), activity: { kind: "reply_stated_intent", side: "seller" }, subject: { identity: "self_identified", email: "pat.client@example.test" } }, { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "gmail" } }, deps))
  const ebRow = rows(mem, "external_behavior").find((x) => x.contact_id === C1)
  check("W157-19 POSITIVE CONTROL: a reply from the contact's own address IS one contact activity (external_behavior, by contact, this tenant, event time) + one responder call", ok.status === "admitted" && !!ebRow && ebRow.brokerage_id === B1 && ebRow.occurred_at === ago(H) && ebRow.behavioral_signal_id === null && c.respond.length === before.resp + 1 && c.respond[c.respond.length - 1].signalType === "home_sale_interest", { ok: ok.code, ebRow })
}

// ═══ §B — W157-20 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B W157-20 — a grounded first-person public post → ONE RawData candidate through the ONE producer")
  const X = await load("lib/intent/external-activity.ts")
  const mem = world()
  const { c, deps } = seams()
  const ver = { brokerageId: B1, verifiedBy: "monitor_registry", market: { id: M1, name: "Pace", city: "Pace", state: "FL", zip_codes: ["32571"] } }
  const post = { family: "public_first_person_post", provider: "exa", sourceRecordId: "exa-r-1", evidenceUrl: "https://www.reddit.com/r/Pensacola/comments/abc/buying_in_pace", observedAt: ago(2 * D), title: "Buying in Pace this year", text: "We are looking to buy a house in Pace, FL this year, any advice? Please email me at jane.buyer@example.test", activity: { kind: "public_statement" }, subject: { identity: "published_contact", author: "jane_b" } }
  const r = await quiet(() => X.trackExternalActivity(mem, post, ver, deps))
  const persons = c.ingest.flatMap((p: any) => p.records.filter((x: any) => x.envelope?.subjectKind === "person"))
  check("W157-20 POSITIVE: one RawData candidate through the ONE producer (subject person, the author's own words and the source URL as proof)", r.route === "raw_data" && persons.length === 1 && persons[0].email === "jane.buyer@example.test" && (persons[0].envelope?.proofUrls ?? []).includes(post.evidenceUrl) && !!persons[0].envelope?.evidence?.quote, { r: r.code, reason: r.reason, persons: persons.length })
  check("W157-20 POSITIVE: no agent visibility — no contact, no lead, no responder call; the next trigger is the promotion gate", rows(mem, "contacts").length === 8 && rows(mem, "leads").length === 0 && c.respond.length === 0 && r.nextTrigger?.kind === "raw_lead_promotion_gate", r.nextTrigger)
  const ingestBefore = c.ingest.length
  const competitor = { ...post, sourceRecordId: "exa-r-2", evidenceUrl: "https://www.facebook.com/groups/pace/posts/9", title: "Just sold!", text: "Just sold another one over asking! Thinking of selling? Call me at 850-555-0199, the #1 agent in Pace. Join our team!" }
  const rc = await quiet(() => X.trackExternalActivity(mem, competitor, ver, deps))
  check("W157-20 NEGATIVE: a competitor's post → the topic pool ONLY (zero RawData, zero responder)", rc.route === "topic_pool" && c.topic.length === 1 && c.ingest.length === ingestBefore && c.respond.length === 0, { rc: rc.code, topic: c.topic.length, ingest: c.ingest.length - ingestBefore })
  const third = { ...post, sourceRecordId: "exa-r-3", text: "My neighbor Bob Jones told me he is selling his house in Pace soon, his email is bob.j@example.test", title: "neighbor selling" }
  const rt = await quiet(() => X.trackExternalActivity(mem, third, ver, deps))
  const thirdPersons = c.ingest.slice(ingestBefore).flatMap((p: any) => p.records.filter((x: any) => x.envelope?.subjectKind === "person"))
  check("W157-20 NEGATIVE: a third party's post about a named person → no person record (never a Raw Lead), no responder", rt.route !== "raw_data" && thirdPersons.length === 0 && c.respond.length === 0, { rt: rt.code, reason: rt.reason })
  const stale = { ...post, sourceRecordId: "exa-r-4", observedAt: ago(120 * D) }
  const ingestBeforeStale = c.ingest.length
  const rs = await quiet(() => X.trackExternalActivity(mem, stale, ver, deps))
  check("W157-20 NEGATIVE: a 120-day-old post is history, not a person asking now — nothing ingested", rs.route !== "raw_data" && c.ingest.length === ingestBeforeStale && rs.evidence?.freshness === "expired", { rs: rs.code, f: rs.evidence?.freshness })
  const unver = await quiet(() => X.trackExternalActivity(mem, { ...post, sourceRecordId: "exa-r-5" }, { brokerageId: B1, verifiedBy: "signed_webhook", market: ver.market }, deps))
  check("W157-20 NEGATIVE: a post not from a registered monitor / the tenant's hunt is refused", unver.status === "refused" && unver.code === "post_source_unverified", unver.code)
}

// ═══ §C — CANARIES + RECOVERY ══════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C canaries — cookie, breaking, duplicate, outage, revocation, platform key, undated, opt-out, tenant")
  const X = await load("lib/intent/external-activity.ts")
  {
    const mem = world()
    const { c, deps } = seams()
    for (let i = 0; i < 5; i++) await quiet(() => X.trackExternalActivity(mem, { family: "anonymous_site_activity", provider: "tenant_site", sourceRecordId: `ck-${i}`, observedAt: ago(H), activity: { kind: "listing_viewed", propertyAddress: "5 Pine St" }, subject: { identity: "cookie" } }, { brokerageId: B1, verifiedBy: "first_party_session" }, deps))
    check("CANARY a site cookie alone (five visits) → ZERO Raw Leads, zero person rows, zero responder calls", c.ingest.length === 0 && rows(mem, "raw_scraped_leads").length === 0 && rows(mem, "external_behavior").length === 0 && c.respond.length === 0)
  }
  {
    const n = (ms: number) => X.normalizeExternalEvidence({ family: "topic_material", provider: "nextdoor_public", observedAt: ago(ms), activity: { kind: "topic_post" }, subject: { identity: "none" }, text: "BREAKING: new zoning plan for Pace" }, { brokerageId: B1, verifiedBy: "cron" }, NOW)
    const old = n(90 * D), fresh = n(H)
    check("CANARY 90-day-old chatter is never labelled 'breaking' (its own age, not the fetch day)", old.ok && old.evidence.freshness !== "breaking" && old.evidence.freshness === "expired", old.ok ? old.evidence.freshness : old)
    check("CANARY POSITIVE CONTROL: one-hour-old chatter IS breaking", fresh.ok && fresh.evidence.freshness === "breaking", fresh.ok ? fresh.evidence.freshness : fresh)
    const undated = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "idx_broker", activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B1, verifiedBy: "integration_poll", contactId: C1 }, NOW)
    check("CANARY undated evidence → research-only, lower confidence, no action", undated.ok && undated.evidence.freshness === "undated" && undated.evidence.confidence === "research_only" && undated.evidence.eligible_next_action === "research_only", undated.ok ? undated.evidence : undated)
    const a = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "IDX_Broker", sourceRecordId: "e-9", observedAt: ago(D), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B1, verifiedBy: "integration_poll", contactId: C1 }, NOW)
    const b = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "e-9", observedAt: ago(D), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B1, verifiedBy: "integration_poll", contactId: C1 }, new Date(NOW.getTime() + 5 * H))
    const other = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "e-9", observedAt: ago(D), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B2, verifiedBy: "integration_poll", contactId: C2 }, NOW)
    check("CANARY the evidence digest is stable across fetch times and spellings of the provider, and differs by tenant", a.ok && b.ok && other.ok && a.evidence.evidence_digest === b.evidence.evidence_digest && a.evidence.evidence_digest !== other.evidence.evidence_digest && a.evidence.fetched_at !== b.evidence.fetched_at)
    const fields = ["source_family", "provider", "source_record_id", "evidence_url", "observed_at", "fetched_at", "source_updated_at", "confidence", "subject_class", "subject_id_or_null", "consent_rights", "freshness", "territory", "tenant", "eligible_next_action", "cost", "evidence_digest", "ttl_days"]
    check("CANARY the normalized evidence carries every field the directive names (+ digest and TTL)", a.ok && fields.every((f) => f in a.evidence), a.ok ? fields.filter((f) => !(f in a.evidence)) : a)
  }
  {
    const mem = world()
    const { c, deps } = seams()
    const ev = { family: "authorized_partner_webhook", provider: "partner_x", sourceRecordId: "wh-evt-1", observedAt: ago(2 * H), activity: { kind: "listing_saved", propertyAddress: "3 Bay Dr" }, subject: { identity: "verified_match", email: "pat.client@example.test" } }
    const ver = { brokerageId: B1, verifiedBy: "signed_webhook", integration: { provider: "partner_x" } }
    const r1 = await quiet(() => X.trackExternalActivity(mem, ev, ver, deps))
    const r2 = await quiet(() => X.trackExternalActivity(mem, ev, ver, deps))
    const r3 = await quiet(() => X.trackExternalActivity(mem, { ...ev }, ver, { ...deps, now: new Date(NOW.getTime() + 2 * H) }))
    check("CANARY duplicate webhook (three deliveries) → ONE canonical signal: one row, one responder call", r1.status === "admitted" && r2.status === "replayed" && r3.status === "replayed" && rows(mem, "external_behavior").length === 1 && c.respond.length === 1, [r1.status, r2.status, r3.status, rows(mem, "external_behavior").length, c.respond.length])
    const tenantRow = rows(mem, "external_behavior")[0]
    const sneaky = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "wh-evt-2", brokerageId: B2, tenant: B2 } as any, ver, deps))
    check("NEG a body field naming another tenant cannot move the row: the tenant is the verifying door's", tenantRow?.brokerage_id === B1 && sneaky.status === "admitted" && rows(mem, "external_behavior").every((x) => x.brokerage_id === B1))
    const opt = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "wh-evt-3", subject: { identity: "verified_match", email: "opted.out@example.test" } }, ver, deps))
    check("CANARY an opted-out contact → nothing new recorded about them, no responder", opt.status === "refused" && opt.code === "consent_revoked" && !rows(mem, "external_behavior").some((x) => x.contact_id === C_OPT), opt)
    const old = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "wh-evt-4", observedAt: ago(60 * D) }, ver, deps))
    check("CANARY a 60-day-old save is recorded as history only — no responder call today", old.status === "admitted" && old.arbiter === null && old.nextTrigger.kind === "next_observed_event" && c.respond.length === 2, { s: old.status, a: old.arbiter, n: c.respond.length })
    const view = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "wh-evt-5", activity: { kind: "listing_viewed", propertyAddress: "3 Bay Dr" } }, ver, deps))
    check("CANARY a single listing view is recorded, not chased (no responder); the next observed event re-decides", view.status === "admitted" && view.arbiter === null && c.respond.length === 2)
  }
  {
    // OUTAGE → CAPPED PENDING RETRY, never "no activity".
    const mem = world()
    const { c, deps } = seams()
    const { s, idx } = idxStub(["outage", "outage", "outage", "outage", "outage", "outage"], [])
    const seen: any[] = []
    for (let i = 0; i < 6; i++) seen.push(await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_POLL, email: "poll.me@example.test", idx }, deps)))
    const statuses = seen.map((x) => x.poll)
    const firstExhausted = statuses.indexOf("retry_exhausted")
    check("RECOVERY an IDX outage is a PENDING RETRY — never 'no_idx_activity_found'", statuses[0] === "pending_retry" && !seen.some((x) => /no_idx_activity_found/.test(String(x.reason))), seen.map((x) => x.reason))
    check("RECOVERY the retry is CAPPED: after the cap the cycle is HELD retry_exhausted and the provider is not asked again", firstExhausted > 0 && statuses.slice(0, firstExhausted).every((x) => x === "pending_retry") && statuses.slice(firstExhausted).every((x) => x === "retry_exhausted") && s.calls === firstExhausted, { statuses, calls: s.calls })
    check("RECOVERY nothing was recorded or answered during the outage", rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0)
    const notFound = idxStub(["not_found"], [])
    const nf = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx: notFound.idx }, deps))
    check("RECOVERY POSITIVE CONTROL: a provider that ANSWERED 'no such registrant' is 'no activity' (a real answer)", nf.poll === "no_activity" && nf.reason === "no_idx_activity_found", nf)
  }
  {
    // REVOCATION: a queued (pending) retry finds the integration revoked → no fetch, no derived action.
    const mem = world()
    let live = true
    const { c, deps } = seams({ integration: () => (live ? { status: "credential_found", ownerType: "brokerage" } : { status: "not_connected" }) })
    const item = { id: "idx-r-1", address: "8 Sound Dr", type: "saved", timestamp: ago(H) }
    const { s, idx } = idxStub(["outage", "ok"], [item])
    const first = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_REVOKE, email: "revoke.me@example.test", idx }, deps))
    live = false
    const retry = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_REVOKE, email: "revoke.me@example.test", idx }, deps))
    check("RECOVERY revoked integration: the queued retry is INELIGIBLE — no fetch, no row, no responder", first.poll === "pending_retry" && retry.poll === "integration_not_connected" && s.calls === 1 && rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0, { first: first.poll, retry: retry.poll, calls: s.calls })
    live = true
    const again = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_REVOKE, email: "revoke.me@example.test", idx }, deps))
    check("RECOVERY POSITIVE CONTROL: reconnected, the same retry fetches and admits the activity once", again.poll === "fetched" && again.admitted === 1 && s.calls === 2 && c.respond.length === 1, { again, calls: s.calls })
    const ev = { family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "idx-r-2", observedAt: ago(H), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }
    live = false
    const direct = await quiet(() => X.trackExternalActivity(mem, ev, { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "idxbroker" }, contactId: C_REVOKE }, deps))
    check("RECOVERY a revoked integration stops collection at the entry too (an event already in hand is not admitted)", direct.status === "refused" && direct.code === "integration_not_connected" && rows(mem, "lead_idx_property_interactions").length === 1, direct.code)
  }
  {
    const mem = world()
    const { c, deps } = seams({ integration: { status: "credential_found", ownerType: "platform" } })
    const { s, idx } = idxStub(["ok"], [{ id: "p-1", type: "saved", timestamp: ago(H) }])
    const r = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx }, deps))
    check("NEG the PLATFORM's IDX key is not the tenant's connected source — nothing fetched, nothing recorded", r.poll === "platform_feed_not_tenant" && s.calls === 0 && rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0, r)
    const und = idxStub(["ok"], [{ id: "u-1", type: "saved", timestamp: null }])
    const { deps: d2 } = seams()
    const ru = await quiet(() => X.syncConnectedIdxActivity(world(), { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx: und.idx }, d2))
    check("CANARY an IDX activity with no time of its own is research only — never stamped with now()", ru.researchOnly === 1 && ru.admitted === 0 && rows(G.__H.mem, "lead_idx_property_interactions").length === 0, ru)
  }
}

// ═══ §D — ERASURE ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D erasure — the subject's source-derived activity, inside the tenant only")
  const X = await load("lib/intent/external-activity.ts")
  const V = await load("lib/privacy/visitor-data-erasure.ts")
  const mem = world()
  const { deps } = seams()
  const { idx } = idxStub(["ok"], [{ id: "e-1", type: "saved", address: "1 A St", timestamp: ago(H) }, { id: "e-2", type: "viewed", address: "2 B St", timestamp: ago(2 * H) }])
  await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_ERASE, email: "erase.me@example.test", idx }, deps))
  await quiet(() => X.trackExternalActivity(mem, { family: "connected_business_reply", provider: "gmail_connected", sourceRecordId: "m-e", observedAt: ago(H), activity: { kind: "reply_stated_intent", side: "buyer" }, subject: { identity: "self_identified", email: "erase.me@example.test" } }, { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "gmail" } }, deps))
  // Another tenant's row on the same contact id must survive (a wrong-tenant delete matches nothing).
  mem.tables.lead_idx_property_interactions.push({ id: "foreign-1", contact_id: C_ERASE, brokerage_id: B2, interaction_type: "listing_saved" })
  const before = rows(mem, "lead_idx_property_interactions").filter((x) => x.contact_id === C_ERASE && x.brokerage_id === B1).length
  const collected = await X.collectExternalActivityForSubject(mem, { brokerageId: B1, contactIds: [C_ERASE] })
  check("RIGHT TO KNOW: the subject's IDX activity is collected inside the tenant", collected.ok && (collected.rows.lead_idx_property_interactions ?? []).length === before && before === 2, collected)
  const erased = await X.eraseExternalActivityForSubject(mem, { brokerageId: B1, contactIds: [C_ERASE] })
  check("RIGHT TO DELETE: every IDX row of the subject in this tenant is deleted and COUNTED; another tenant's row survives", erased.ok && erased.deleted.lead_idx_property_interactions === 2 && rows(mem, "lead_idx_property_interactions").filter((x) => x.contact_id === C_ERASE).every((x) => x.brokerage_id === B2), erased)
  const ve = await V.eraseVisitorDataForSubject(mem, { brokerageId: B1, contactIds: [C_ERASE], email: "erase.me@example.test" })
  check("RIGHT TO DELETE: the survivor's contact-keyed external_behavior row is reached by the visitor erasure", ve.ok && ve.deleted.external_behavior === 1 && !rows(mem, "external_behavior").some((x) => x.contact_id === C_ERASE), ve)
  const none = await X.eraseExternalActivityForSubject(mem, { brokerageId: "", contactIds: [C_ERASE] })
  check("NEG an erasure with no tenant erases nothing (fail closed)", !none.ok)
}

async function main() {
  console.log(`wave157-h-guard — ROOT=${ROOT}`)
  for (const [name, fn] of [["§S", sectionS], ["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_H_FAIL" : "WAVE157_H_PASS")
  if (failed) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log([
    "BLIND SPOTS:",
    "  · SIMULATED — in-memory Supabase; the IDX provider, the life-change responder, the RawData producer, the topic intake and the",
    "    movement recorder are counted seams (the responder's own consent / DNC / engagement gates are proven by test:intent-driven-followup).",
    "  · The REAL action ledger runs on the in-memory client; its 'unknown' (timed-out) claim path is not driven here.",
    "  · Only the connected-IDX family has a production caller in this lane (enrichLeadData → syncIDXBrokerActivity). The partner-webhook,",
    "    business-reply, vendor and identified-visit families are admitted by the entry but no live door calls them yet.",
    "  · The public-post path drives the REAL runPublicRequestPlay; its production trigger stays the Exa monitor webhook, which calls the play",
    "    directly (the same gates). Live IDX activity field names (id / created / action) are read from lib/idxbroker-client.ts, not live.",
    "  · S1/S2 scan app/ and lib/ only (scripts/, workflows/ are not product doors).",
  ].join("\n"))
  if (failed) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
