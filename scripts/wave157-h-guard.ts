#!/usr/bin/env tsx
/**
 * scripts/wave157-h-guard.ts — wave 157, lane 157H. EXTERNAL ACTIVITY: ONE GOVERNED ENTRY, REAL DOORS, NO PHANTOM PERSON.
 *
 * Owner: "wire external activity action." Ratified D19 (external activity only from an actually observed first-party or
 * contracted integrated event with provenance) and D25 (keep the legitimate trackExternalActivity wired; remove only the
 * fabricated tracking). Survivor: lib/intent/external-activity.ts — two doors, each with a production caller:
 * trackExternalActivity / syncConnectedIdxActivity (the tenant's connected IDX account) and admitPublicFirstPersonPosts (the
 * territory hunt AND the Exa monitor webhook, through lib/acquisition-plays/runner.ts).
 *
 * §S  SOURCE RULES (comment-stripped, each with a positive control): S1 no public door; S2 no external_behavior writer remains and
 *     the listing lane keeps its survivors; S3 no reader of external_behavior is left in the behavioural summary (IDX is the
 *     survivor); S4 the IDX sync walks the entry; S5 the IDX client calls only DOCUMENTED endpoints and cannot swallow an outage;
 *     S6 the data-subject request exports and erases; S7 both public-post callers walk the ONE entry (the runner calls no play
 *     directly).
 * §A  W157-19 — a verified external Contact activity (a listing SAVED on the tenant's connected IDX) → ONE row + ONE responder call;
 *     replay → nothing. NEGATIVE: a household / cookie identity, another tenant's contact, a retired family (named where it is
 *     handled), a neighbourhood permit naming a person → no person-level row, no responder. ONE PATH FOR VISITS: one identified
 *     visit → one Contact activity row and one responder decision (the first-party watcher), and the entry refuses it.
 * §B  W157-20 — a grounded first-person post → ONE RawData candidate through the ONE producer; the SAME monitor event delivered
 *     twice through the REAL webhook handler, and the same post under a NEW event id → still one. NEGATIVE: competitor → topic
 *     pool only; third party → no person; stale → nothing; a platform-pool territory has no ledger (said).
 * §C  CANARIES / RECOVERY — cookie → zero Raw Leads; 90-day chatter never "breaking"; outage → capped pending retry; revoked
 *     integration → no fetch AND the not-yet-acted signal the REAL responder derived is retracted; platform-only key refused;
 *     undated → research only; opted-out contact → nothing.
 * §D  ERASURE — lead_idx_property_interactions, signal_reactivations, PERSON movement_signals and unified_lead_profile are
 *     collected and erased inside the tenant, counted; property movement rows and another tenant's rows stay; a short delete fails.
 * §E  IDX PARSER — driven against the DOCUMENTED shapes (lead by email → saved properties); 204, two leads on one email, an
 *     unrecognised shape and a 503 each give their own answer — never a silent "no activity".
 *
 * RED AT BASE: W157H_ROOT=<base tree>. SIMULATED: in-memory Supabase; the IDX transport, the topic intake, the RawData producer
 * and the engagement are counted seams; the action ledger, the public-request play, the runner, the Exa webhook handler, the
 * first-party watcher and (in §C) the life-change responder are REAL.
 */
import { existsSync, readFileSync, statSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { createHmac } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157H_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── ids + the run's own clock ─────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const C1 = u("c", 1), C2 = u("c", 2), C_OPT = u("c", 3), C_POLL = u("c", 4), C_REVOKE = u("c", 5), C_ERASE = u("c", 8), C_VISIT = u("c", 9)
const L_ERASE = u("e", 1)
const M1 = u("d", 1), MON = u("f", 1)
const NOW = new Date()
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const H = 3_600_000, D = 86_400_000

// ── seams installed BEFORE any product module loads ────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__H = { mem: null as MemClient | null, connector: null as null | ((req: any) => any) }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__H.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__H.mem }",
  // §E: the IDX transport (no network). Every request is answered by the scenario's scripted connector.
  "@/lib/agentic-os/connector-gateway": "export async function callConnector(req){ return globalThis.__H.connector(req) }",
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
async function quiet(f: () => Promise<any>): Promise<any> {
  const o = { log: console.log, error: console.error, warn: console.warn, info: console.info }
  console.error = () => {}; console.warn = () => {}; console.info = () => {}
  try { return await f() } finally { Object.assign(console, o) }
}

// ── the world ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
function world(extra: Record<string, Row[]> = {}): MemClient {
  const mem = memSupabase({
    contacts: [
      { id: C1, brokerage_id: B1, email: "pat.client@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C2, brokerage_id: B2, email: "other.tenant@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_OPT, brokerage_id: B1, email: "opted.out@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: ago(5 * D) },
      { id: C_POLL, brokerage_id: B1, email: "poll.me@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_REVOKE, brokerage_id: B1, email: "revoke.me@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_ERASE, brokerage_id: B1, email: "erase.me@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: null },
      { id: C_VISIT, brokerage_id: B1, email: "visit.me@example.test", contact_type: "buyer", deleted_at: null, opted_out_at: null },
    ],
    agent_action_ledger: [], external_behavior: [], lead_idx_property_interactions: [], raw_scraped_leads: [], leads: [],
    signal_reactivations: [], movement_signals: [], unified_lead_profile: [], movement_source_items: [],
    behavioral_signals: [], site_activity: [], website_visitors: [], person_identity_evidence: [], person_identities: [],
    provider_monitors: [{ id: MON, brokerage_id: B1, market_id: M1, provider: "exa", provider_monitor_id: "mon-1", play_key: "public_request_assist", status: "active", cadence: null, webhook_secret_ciphertext: null, deliveries: 0 }],
    lead_scraping_markets: [{ id: M1, brokerage_id: B1, name: "Pace", city: "Pace", state: "FL", zip_codes: ["32571"], counties: null, agent_id: null }],
    ...extra,
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true })
  // m687: `attempts integer NOT NULL DEFAULT 1` (scripts/action-ledger-guard.ts models the same default).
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
const market = { id: M1, brokerage_id: B1, name: "Pace", city: "Pace", state: "FL", zip_codes: ["32571"] }

/** Counted seams for one scenario. */
function seams(over: { integration?: any; respond?: any } = {}) {
  const c = { respond: [] as any[], ingest: [] as any[], topic: [] as any[], integrationReads: 0 }
  const integration = over.integration ?? { status: "credential_found", ownerType: "brokerage" }
  // A STATEFUL producer stand-in: the C35 key (the record's external event id, else source + record id) replays, like the real one.
  const held = new Set<string>()
  const ingest = async (p: any) => {
    c.ingest.push(p)
    let inserted = 0, replayed = 0
    for (const r of p.records) {
      const k = r.envelope?.externalEventId ?? `${p.source}|${r.sourceRecordId}`
      if (held.has(k)) replayed++
      else { held.add(k); inserted++ }
    }
    return { inserted, skipped_duplicate: replayed, skipped_not_viable: 0, skipped_territory: 0, skipped_refused: 0, skipped_stale: 0, skipped_rights: 0, replayed, envelope_columns_absent: 0, held_history: 0 }
  }
  const request = {
    ingest,
    loadKnown: async () => ({ sourceRecordIds: new Set(), personKeys: new Set(), propertyKeys: new Set(), priorProviderResults: new Map(), scope: { brokerageId: B1, includesPlatformPool: false } }),
    findContact: async () => ({ contactId: null, error: null }),
  }
  const deps: any = {
    now: NOW,
    respond: over.respond ?? (async (_svc: any, input: any) => { c.respond.push(input); return { action: "isa_engagement", subjectClass: "contact", kind: "buying", reason: "seam: the ISA engaged" } }),
    topicIntake: async (_db: any, args: any) => { c.topic.push(args); return { ok: true, inserted: 1, merged: 0, excluded: [], rows: [], strippedFields: 0, sameObservation: 0, errors: [] } },
    integrationStatus: async () => { c.integrationReads++; return typeof integration === "function" ? integration() : integration },
    publicRequestDeps: request,
  }
  return { c, deps, request }
}
const persons = (c: { ingest: any[] }) => c.ingest.flatMap((p: any) => p.records.filter((x: any) => x.envelope?.subjectKind === "person"))

/** A scripted IDX provider at the client seam (counted). */
function idxStub(modes: Array<"ok" | "outage" | "not_found">, items: any[]) {
  const s = { calls: 0 }
  const idx = {
    fetchLeadActivity: async (_email: string) => {
      s.calls++
      const m = modes.shift() ?? "ok"
      if (m === "outage") return { status: "unavailable", error: "IDX Broker saved-property read failed (503)" }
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
const insertSites = (src: string, table: string): string[] => [...src.matchAll(new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)\\s*\\.insert\\(`, "g"))].map((m) => src.slice(m.index!, m.index! + 600))

async function sectionS() {
  section("§S source rules (comment-stripped)")
  const files = [...walk("app"), ...walk("lib")]
  const src = new Map(files.map((f) => [f, code(f)] as const))
  const publicDoors = files.filter((f) => { const s = src.get(f)!; return isUseServer(s) && exportsFn(s, "trackExternalActivity") })
  check(`S1 no "use server" file exports trackExternalActivity (${files.length} files scanned)`, publicDoors.length === 0, publicDoors)
  check("S1 POSITIVE CONTROL: the finder sees a live public export, not one in a comment", exportsFn(stripComments(`"use server"\nexport async function trackExternalActivity(d: any) { return d }`), "trackExternalActivity") && !exportsFn(stripComments(`"use server"\n// export async function trackExternalActivity(`), "trackExternalActivity"))

  const writers = files.filter((f) => insertSites(src.get(f)!, "external_behavior").length > 0)
  const li = src.get("app/actions/lead-intelligence.ts") ?? ""
  const listing = /export async function scrapeExternalBehavior\([\s\S]*?\n}\n/.exec(li)?.[0] ?? ""
  check("S2 external_behavior has NO writer left (fabricated visitor rows and the subjectless listing rows both retired)", writers.length === 0, writers)
  check("S2 PARITY: the listing lane keeps both survivors — its property_intelligence insert and its RawData ingest", insertSites(listing, "property_intelligence").length === 1 && /ingestRawSourceBatch\(/.test(listing), listing.length)
  check("S2 POSITIVE CONTROL: the finder sees an insert into the table", insertSites(`x.from("external_behavior").insert({ source: "z" })`, "external_behavior").length === 1)

  const bs = src.get("lib/lead-intelligence/behavioral-summary.ts") ?? ""
  const readsExt = (s: string) => /\.from\(\s*["']external_behavior["']\s*\)/.test(s)
  check("S3 the behavioural summary reads no external_behavior (no legitimate writer); it reads the IDX survivor by contact", !readsExt(bs) && /\.from\(\s*"lead_idx_property_interactions"\s*\)[\s\S]{0,300}?\.eq\(\s*"contact_id"/.test(bs))
  check("S3 POSITIVE CONTROL: the rule recognises a read of the table", readsExt(`supabase.from("external_behavior").select("x")`))

  const syncBody = /async function syncIDXBrokerActivity\([\s\S]*?\n}\n/.exec(li)?.[0] ?? ""
  check("S4 the IDX sync walks the entry (syncConnectedIdxActivity) and inserts no IDX row itself", /syncConnectedIdxActivity\(/.test(syncBody) && insertSites(li, "lead_idx_property_interactions").length === 0)
  check("S4 POSITIVE CONTROL: the finder sees a direct IDX insert", insertSites(`s.from("lead_idx_property_interactions").insert({ contact_id: c })`, "lead_idx_property_interactions").length === 1)

  const idxc = src.get("lib/idxbroker-client.ts") ?? ""
  const fetchBody = /async fetchLeadActivity\([\s\S]*?\n  }\n/.exec(idxc)?.[0] ?? ""
  const swallows = (b: string) => /catch\s*\([^)]*\)\s*{[^}]*return\s*\[\s*\]/.test(b) || /if\s*\(\s*!\w+\.ok\s*\)[^}]*return\s*\[\s*\]/.test(b)
  check("S5 the IDX client calls only DOCUMENTED lead endpoints (/leads/lead, /leads/property) — no /leads/activity — and cannot swallow an outage",
    !!fetchBody && /"\/leads\/lead"/.test(fetchBody) && /\/leads\/property\//.test(fetchBody) && !/leads\/activity/.test(idxc) && !swallows(fetchBody) && /status:\s*"unavailable"/.test(fetchBody), fetchBody.slice(0, 120))
  check("S5 POSITIVE CONTROL: the rule sees the old swallow and the undocumented path", swallows(`try { x() } catch (error) { return [] }`) && /leads\/activity/.test(`this.request("/leads/activity", {})`))

  const dsr = src.get("app/actions/privacy/data-subject-requests.ts") ?? ""
  check("S6 the data-subject request exports AND erases the source-derived activity (fail closed)", /collectExternalActivityForSubject\(/.test(dsr) && /eraseExternalActivityForSubject\(/.test(dsr) && /if\s*\(\s*!externalErasure\.ok\s*\)/.test(dsr))
  check("S6 POSITIVE CONTROL: a file with neither call fails the rule", !/collectExternalActivityForSubject\(/.test("x()"))

  const runner = src.get("lib/acquisition-plays/runner.ts") ?? ""
  // Strings blanked too: a registry naming the play in a description is not a call site (CLAUDE.md §2).
  const callers = files.filter((f) => f !== "lib/acquisition-plays/public-request.ts" && f !== "lib/intent/external-activity.ts" && /runPublicRequestPlay/.test(src.get(f)!) && /\brunPublicRequestPlay\s*\(/.test(blankStrings(src.get(f)!)))
  check("S7 ONE entry for public posts: the runner (hunt + Exa webhook) calls admitPublicFirstPersonPosts and nothing else calls the play directly", /admitPublicFirstPersonPosts\(/.test(runner) && callers.length === 0, callers)
  check("S7 POSITIVE CONTROL: the finder sees a direct play call, and not one named inside a string", /\brunPublicRequestPlay\s*\(/.test(blankStrings("await runPublicRequestPlay(svc, a)")) && !/\brunPublicRequestPlay\s*\(/.test(blankStrings('const d = "runPublicRequestPlay (persons)"')))
}

// ═══ §A — W157-19 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A W157-19 — one verified external Contact activity → one row + one next action; nothing named from anonymity")
  const X = await load("lib/intent/external-activity.ts")
  const mem = world()
  const { c, deps } = seams()
  const saved = { id: "idx-sp-1", mlsID: "MLS-1", type: "saved", timestamp: ago(3 * H), metadata: { propertyName: "Gulf Breeze" } }
  const { s, idx } = idxStub(["ok"], [saved])
  const r = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx }, deps))
  const idxRows = rows(mem, "lead_idx_property_interactions")
  check("W157-19 POSITIVE: a listing SAVED on the tenant's connected IDX → ONE contact activity row, this tenant, the EVENT's time, its evidence digest",
    r.synced === true && r.admitted === 1 && idxRows.length === 1 && idxRows[0].contact_id === C1 && idxRows[0].brokerage_id === B1 && idxRows[0].occurred_at === saved.timestamp && typeof idxRows[0].interaction_metadata?.provenance?.evidence_digest === "string" && idxRows[0].saved === true, { r, idxRows })
  check("W157-19 POSITIVE: explicit interest → ONE responder call for THIS contact (the next useful action is decided now)", c.respond.length === 1 && c.respond[0].subject?.id === C1 && c.respond[0].brokerageId === B1 && c.respond[0].source === "external_activity:connected_idx_event:idx_broker", c.respond)
  const led = rows(mem, "agent_action_ledger").filter((x) => x.action === "intent.external_activity.admit")
  check("W157-19 RECEIPT: one executed ledger row, provenance only (no email in the receipt)", led.length === 1 && led[0].status === "executed" && !JSON.stringify(led[0].detail ?? {}).includes("pat.client"), led.map((x) => x.status))
  const ev = { family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "idx-sp-1", observedAt: saved.timestamp, activity: { kind: "listing_saved", mlsNumber: "MLS-1" }, subject: { identity: "self_identified", email: "pat.client@example.test" } }
  const ver = { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "idxbroker" }, contactId: C1 }
  const r2 = await quiet(() => X.trackExternalActivity(mem, ev, ver, deps))
  check("W157-19 REPLAY: the same saved listing again → `replayed`, no second row, no second responder call", r2.status === "replayed" && rows(mem, "lead_idx_property_interactions").length === 1 && c.respond.length === 1 && s.calls === 1, r2.code)

  const before = { idx: rows(mem, "lead_idx_property_interactions").length, resp: c.respond.length }
  const cookie = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "x-1", subject: { identity: "cookie" } }, ver, deps))
  const hh = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "x-2", subject: { identity: "household", email: "pat.client@example.test" } }, ver, deps))
  check("W157-19 NEGATIVE: a cookie / a household signal is never matched to an individual (refused, nothing written)", cookie.code === "shared_identity_not_a_person" && hh.code === "shared_identity_not_a_person" && rows(mem, "lead_idx_property_interactions").length === before.idx && c.respond.length === before.resp, [cookie.code, hh.code])
  const xt = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "x-3" }, { ...ver, contactId: C2 }, deps))
  check("W157-19 NEGATIVE: another tenant's contact → refused, nothing written", xt.code === "contact_not_in_tenant" && rows(mem, "lead_idx_property_interactions").length === before.idx, xt.code)
  const retired = ["user_submitted_property_search", "connected_business_reply", "authorized_partner_webhook", "licensed_vendor_event", "first_party_identified_visit", "anonymous_site_activity", "property_record"]
  const ret: any[] = []
  for (const f of retired) ret.push(await quiet(() => X.trackExternalActivity(mem, { ...ev, family: f, sourceRecordId: `r-${f}` }, ver, deps)))
  check("W157-19 NO DOOR WITHOUT A CALLER: every retired family is refused and the refusal names where that activity IS handled", ret.every((x: any) => x.code === "source_not_allowed" && /handled by/.test(x.reason)) && rows(mem, "lead_idx_property_interactions").length === before.idx && c.respond.length === before.resp, ret.map((x: any) => x.reason.slice(0, 70)))
  check("W157-19 POSITIVE CONTROL: the admitted family still admits (a new saved listing → one more row)", (await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "idx-sp-2" }, ver, deps))).status === "admitted" && rows(mem, "lead_idx_property_interactions").length === before.idx + 1)

  // A neighbourhood PERMIT page naming a person, through the public-post door → property / market intelligence, never a person.
  const p = seams()
  const permit = { id: "exa-permit-1", url: "https://permits.santarosa.fl.gov/records/BLD-2026-9911", title: "Building permit BLD-2026-9911", text: "Permit issued to Robert Jones for a roof replacement at 44 Elm Ave, Pace, FL. We are looking to buy a house soon.", author: null, publishedDate: ago(2 * D), highlights: null, extracted: null, publisher: "permits.santarosa.fl.gov" }
  await quiet(() => X.admitPublicFirstPersonPosts(mem, { market, hunt: null, results: [permit], now: NOW }, p.deps))
  check("W157-19 NEGATIVE: a neighbourhood permit naming a person → no person record, no responder (public record = market / property intelligence)", persons(p.c).length === 0 && p.c.respond.length === 0, p.c.ingest.map((x: any) => x.records.map((r: any) => r.envelope?.subjectKind)))

  // ONE PATH FOR IDENTIFIED VISITS (lane 157I): the first-party watcher, never this entry.
  const W = await load("lib/enrichment/first-party-intent-watcher.ts")
  const vm = world({ website_visitors: [{ id: "wv-1", brokerage_id: B1, contact_id: C_VISIT, lead_id: null, last_seen_at: ago(H) }] })
  const wc = { respond: [] as any[] }
  const wdeps = { respond: async (_s: any, input: any) => { wc.respond.push(input); return { action: "isa_engagement", subjectClass: "contact", kind: "buying", reason: "seam" } }, dormancy: { staleDays: 30, lifetimeStaleDays: 90 } }
  const w1 = await quiet(() => W.watchFirstPartyIntent(vm, B1, { now: NOW }, wdeps))
  const w2 = await quiet(() => W.watchFirstPartyIntent(vm, B1, { now: new Date(NOW.getTime() + 15 * 60_000) }, wdeps))
  const viaEntry = await quiet(() => X.trackExternalActivity(vm, { ...ev, family: "first_party_identified_visit", sourceRecordId: "wv-1" }, { ...ver, contactId: C_VISIT }, deps))
  check("ONE PATH: one identified visit → exactly ONE Contact activity row (website_visitors) and ONE responder decision across two watcher ticks; the entry refuses it",
    rows(vm, "website_visitors").length === 1 && wc.respond.length === 1 && wc.respond[0].subject?.id === C_VISIT && viaEntry.code === "source_not_allowed" && rows(vm, "external_behavior").length === 0 && rows(vm, "lead_idx_property_interactions").length === 0,
    { routed: [w1.routed, w2.routed], replayed: w2.replayed, errors: [...w1.errors, ...w2.errors].slice(0, 3), respond: wc.respond.length, viaEntry: viaEntry.code })
}

// ═══ §B — W157-20 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B W157-20 — a grounded first-person post → ONE RawData candidate through the ONE producer, from every caller")
  const X = await load("lib/intent/external-activity.ts")
  const post = { id: "exa-r-1", url: "https://www.reddit.com/r/Pensacola/comments/abc/buying_in_pace", title: "Buying in Pace this year", text: "We are looking to buy a house in Pace, FL this year, any advice? Please email me at jane.buyer@example.test", author: "jane_b", publishedDate: ago(2 * D), highlights: ["We are looking to buy a house in Pace, FL this year, any advice? Please email me at jane.buyer@example.test"], extracted: null, publisher: "reddit.com" }
  {
    const mem = world()
    const { c, deps } = seams()
    const r = await quiet(() => X.admitPublicFirstPersonPosts(mem, { market, hunt: null, results: [post], now: NOW }, deps))
    const ps = persons(c)
    check("W157-20 POSITIVE: one RawData candidate (subject person, the author's quote, the URL as proof) through the ONE producer", ps.length === 1 && ps[0].email === "jane.buyer@example.test" && (ps[0].envelope?.proofUrls ?? []).includes(post.url) && !!ps[0].envelope?.evidence?.quote, { status: r.status, refused: r.refused })
    check("W157-20 POSITIVE: no agent visibility — no contact, no lead, no responder call", rows(mem, "contacts").length === 7 && rows(mem, "leads").length === 0 && c.respond.length === 0)
    const again = await quiet(() => X.admitPublicFirstPersonPosts(mem, { market, hunt: null, results: [post], now: new Date(NOW.getTime() + H) }, deps))
    check("W157-20 REPLAY: the same post again → no second play run, no second candidate (the evidence digest's ledger claim)", persons(c).length === 1 && c.ingest.length === 1 && again.refused.some((x: any) => /already admitted/.test(x.why)), again.refused)
    const competitor = { ...post, id: "exa-r-2", url: "https://www.facebook.com/groups/pace/posts/9", title: "Just sold!", text: "Just sold another one over asking! Thinking of selling? Call me at 850-555-0199, the #1 agent in Pace. Join our team!", highlights: null }
    await quiet(() => X.admitPublicFirstPersonPosts(mem, { market, hunt: null, results: [competitor], now: NOW }, deps))
    check("W157-20 NEGATIVE: a competitor's post → the topic pool ONLY (zero RawData, zero responder)", c.topic.length === 1 && c.ingest.length === 1 && c.respond.length === 0, { topic: c.topic.length, ingest: c.ingest.length })
    const third = { ...post, id: "exa-r-3", text: "My neighbor Bob Jones told me he is selling his house in Pace soon, his email is bob.j@example.test", title: "neighbor selling", highlights: null }
    const before = persons(c).length
    await quiet(() => X.admitPublicFirstPersonPosts(mem, { market, hunt: null, results: [third], now: NOW }, deps))
    check("W157-20 NEGATIVE: a third party's post about a named person → no person record, no responder", persons(c).length === before && c.respond.length === 0)
    const stale = { ...post, id: "exa-r-4", publishedDate: ago(120 * D) }
    const ib = c.ingest.length
    const rs = await quiet(() => X.admitPublicFirstPersonPosts(mem, { market, hunt: null, results: [stale], now: NOW }, deps))
    check("W157-20 NEGATIVE: a 120-day-old post (its own date, not the fetch day) is history — nothing ingested", c.ingest.length === ib && rs.refused.some((x: any) => /window/.test(x.why)), rs.refused)
  }
  {
    // THROUGH THE REAL EXA WEBHOOK HANDLER (its signature, its registry row, its 7-day audit replay and its own receipt), into the
    // REAL runner → the entry → the play. One monitor event delivered twice, then the same post under a NEW event id.
    const mem = world()
    const { c, request } = seams()
    const M = await load("lib/providers/exa/monitors.ts")
    const R = await load("lib/acquisition-plays/runner.ts")
    const seen = new Set<string>()
    const emit = async (i: any) => (seen.has(i.dedupeKey) ? { inserted: false, lifecycleEventId: "le-1" } : (seen.add(i.dedupeKey), { inserted: true, lifecycleEventId: "le-1" }))
    const secret = "whsec-test"
    const deliver = async (eventId: string) => {
      const body = JSON.stringify({ id: eventId, type: "monitor.run.completed", data: { id: `run-${eventId}`, monitorId: "mon-1", output: { results: [{ ...post }] } } })
      const t = Math.floor(NOW.getTime() / 1000)
      const sig = `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`, "utf8").digest("hex")}`
      return quiet(() => M.handleExaWebhookDelivery(mem, { rawBody: body, signatureHeader: sig, envSecret: secret }, { emit, now: NOW, nowSec: t, runPlays: (svc: any, a: any) => R.runEarlyOpportunityPlays(svc, a, { request }) }))
    }
    const d1 = await deliver("evt-1")
    const d2 = await deliver("evt-1")
    const d3 = await deliver("evt-2")
    check("W157-20 WEBHOOK: the same monitor event delivered twice → ONE RawData candidate (the second is the handler's replay)", d1.status === 200 && d2.body?.replayed === true && persons(c).length === 1, { d1: d1.status, d2: d2.body })
    check("W157-20 WEBHOOK: the same post under a NEW event id → the handler RUNS the plays again, and still ONE candidate (the entry's evidence digest, which the handler alone could not see)", d3.status === 200 && d3.body?.replayed === false && persons(c).length === 1 && c.ingest.length === 1, { d3: d3.body, ingest: c.ingest.length })
    const admits = rows(mem, "agent_action_ledger").filter((x) => x.action === "intent.external_activity.admit")
    check("W157-20 RECEIPT: one admission ledger row for the post, whichever door it came through", admits.length === 1 && admits[0].status === "executed", admits.map((x) => [x.status, x.outcome]))
  }
  {
    const mem = world()
    const { c, deps } = seams()
    const pool = { ...market, brokerage_id: null }
    const r = await quiet(() => X.admitPublicFirstPersonPosts(mem, { market: pool, hunt: null, results: [post], now: NOW }, deps))
    check("W157-20 PLATFORM POOL: no tenant → no ledger claim; the candidate still walks the ONE producer, and the blind spot is SAID", persons(c).length === 1 && rows(mem, "agent_action_ledger").length === 0 && r.blindSpots.some((b: string) => /platform-pool/.test(b)))
  }
}

// ═══ §C — CANARIES + RECOVERY ══════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C canaries — cookie, breaking, outage, revocation (with the REAL responder), platform key, undated, opt-out")
  const X = await load("lib/intent/external-activity.ts")
  {
    const mem = world()
    const { c, deps } = seams()
    const ev = { family: "connected_idx_event", provider: "idx_broker", observedAt: ago(H), activity: { kind: "listing_saved" }, subject: { identity: "cookie" } }
    for (let i = 0; i < 5; i++) await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: `ck-${i}` }, { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "idxbroker" }, contactId: C1 }, deps))
    check("CANARY a site cookie alone (five events) → ZERO Raw Leads, zero person rows, zero responder calls", c.ingest.length === 0 && rows(mem, "raw_scraped_leads").length === 0 && rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0)
  }
  {
    const n = (ms: number) => X.normalizeExternalEvidence({ family: "topic_material", provider: "nextdoor_public", observedAt: ago(ms), activity: { kind: "topic_post" }, subject: { identity: "none" }, text: "BREAKING: new zoning plan for Pace" }, { brokerageId: B1, verifiedBy: "territory_hunt" }, NOW)
    const old = n(90 * D), fresh = n(H)
    check("CANARY 90-day-old chatter is never labelled 'breaking' (its own age, not the fetch day)", old.ok && old.evidence.freshness === "expired", old.ok ? old.evidence.freshness : old)
    check("CANARY POSITIVE CONTROL: one-hour-old chatter IS breaking", fresh.ok && fresh.evidence.freshness === "breaking")
    const undated = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "idx_broker", activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B1, verifiedBy: "integration_poll", contactId: C1 }, NOW)
    check("CANARY undated evidence → research-only, lower confidence, no action", undated.ok && undated.evidence.freshness === "undated" && undated.evidence.confidence === "research_only" && undated.evidence.eligible_next_action === "research_only")
    const a = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "IDX_Broker", sourceRecordId: "e-9", observedAt: ago(D), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B1, verifiedBy: "integration_poll", contactId: C1 }, NOW)
    const b = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "e-9", observedAt: ago(D), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B1, verifiedBy: "integration_poll", contactId: C1 }, new Date(NOW.getTime() + 5 * H))
    const o = X.normalizeExternalEvidence({ family: "connected_idx_event", provider: "idx_broker", sourceRecordId: "e-9", observedAt: ago(D), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }, { brokerageId: B2, verifiedBy: "integration_poll", contactId: C2 }, NOW)
    check("CANARY the evidence digest is stable across fetch times and provider spellings, and differs by tenant", a.ok && b.ok && o.ok && a.evidence.evidence_digest === b.evidence.evidence_digest && a.evidence.evidence_digest !== o.evidence.evidence_digest)
    const fields = ["source_family", "provider", "source_record_id", "evidence_url", "observed_at", "fetched_at", "source_updated_at", "confidence", "subject_class", "subject_id_or_null", "consent_rights", "freshness", "territory", "tenant", "eligible_next_action", "cost", "evidence_digest", "ttl_days"]
    check("CANARY the normalized evidence carries every field the directive names (+ digest and TTL)", a.ok && fields.every((f) => f in a.evidence))
  }
  {
    const mem = world()
    const { c, deps } = seams()
    const ver = { brokerageId: B1, verifiedBy: "integration_poll", integration: { provider: "idxbroker" } }
    const ev = { family: "connected_idx_event", provider: "idx_broker", observedAt: ago(2 * H), activity: { kind: "listing_saved" }, subject: { identity: "self_identified" } }
    const opt = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "o-1" }, { ...ver, contactId: C_OPT }, deps))
    check("CANARY an opted-out contact → nothing new recorded about them, no responder", opt.code === "consent_revoked" && rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0)
    const old = await quiet(() => X.trackExternalActivity(mem, { ...ev, sourceRecordId: "o-2", observedAt: ago(60 * D) }, { ...ver, contactId: C1 }, deps))
    check("CANARY a 60-day-old save is recorded as history only — no responder call today", old.status === "admitted" && old.arbiter === null && old.nextTrigger.kind === "next_observed_event" && c.respond.length === 0)
  }
  {
    const mem = world()
    const { c, deps } = seams()
    const { s, idx } = idxStub(["outage", "outage", "outage", "outage", "outage", "outage"], [])
    const seen: any[] = []
    for (let i = 0; i < 6; i++) seen.push(await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_POLL, email: "poll.me@example.test", idx }, deps)))
    const st = seen.map((x) => x.poll)
    const first = st.indexOf("retry_exhausted")
    check("RECOVERY an IDX outage is a PENDING RETRY — never 'no_idx_activity_found'", st[0] === "pending_retry" && !seen.some((x) => /no_idx_activity_found/.test(String(x.reason))))
    check("RECOVERY the retry is CAPPED, then HELD retry_exhausted; the provider is not asked again", first > 0 && st.slice(0, first).every((x) => x === "pending_retry") && st.slice(first).every((x) => x === "retry_exhausted") && s.calls === first, { st, calls: s.calls })
    check("RECOVERY nothing recorded or answered during the outage", rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0)
  }
  {
    // REVOCATION, with the REAL life-change responder (only its engagement is a seam): the activity is admitted, the responder files
    // its not-yet-acted signal; the integration is revoked; the next sync fetches nothing and RETRACTS that queued signal.
    const mem = world()
    const A = await load("lib/ai-isa/followup-arbiter.ts")
    let live = true
    const engaged: any[] = []
    const realRespond = (svc: any, input: any) => A.respondToLifeChangeSignal(svc, input, { engage: async (p: any) => { engaged.push(p); return { success: false, reason: "seam: held for the next window" } } })
    const { deps } = seams({ integration: () => (live ? { status: "credential_found", ownerType: "brokerage" } : { status: "not_connected" }), respond: realRespond })
    // A signal another source derived (must survive) and one this source derived that was ALREADY acted on (history, stays).
    mem.tables.signal_reactivations.push({ id: "sr-other", brokerage_id: B1, contact_id: C_REVOKE, signal_type: "equity_milestone", signal_data: { source: "equity_trigger" }, isa_reactivated: false })
    mem.tables.signal_reactivations.push({ id: "sr-acted", brokerage_id: B1, contact_id: C_REVOKE, signal_type: "buying_intent", signal_data: { source: "external_activity:connected_idx_event:idx_broker" }, isa_reactivated: true })
    const { s, idx } = idxStub(["ok", "ok"], [{ id: "idx-r-1", mlsID: "MLS-9", type: "saved", timestamp: ago(H) }])
    const first = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_REVOKE, email: "revoke.me@example.test", idx }, deps))
    const queued = rows(mem, "signal_reactivations").filter((x) => x.signal_data?.source === "external_activity:connected_idx_event:idx_broker" && x.isa_reactivated === false)
    check("REVOCATION setup: the REAL responder filed one not-yet-acted signal derived from the IDX activity", first.admitted === 1 && queued.length === 1, { first, queued: queued.length, sr: rows(mem, "signal_reactivations").map((x) => [x.id, x.signal_data?.source, x.isa_reactivated]) })
    live = false
    const after = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_REVOKE, email: "revoke.me@example.test", idx }, { ...deps, now: new Date(NOW.getTime() + D) }))
    const left = rows(mem, "signal_reactivations")
    check("REVOCATION the integration is revoked → no fetch, and the queued signal derived from it is RETRACTED (it cannot fire as current)",
      after.poll === "integration_not_connected" && after.retracted === 1 && s.calls === 1 && !left.some((x) => x.signal_data?.source === "external_activity:connected_idx_event:idx_broker" && x.isa_reactivated === false), { after, left: left.map((x) => x.id) })
    check("REVOCATION POSITIVE CONTROL: another source's signal and the already-acted one stay; the dated activity row stays as history", left.some((x) => x.id === "sr-other") && left.some((x) => x.id === "sr-acted") && rows(mem, "lead_idx_property_interactions").length === 1)
  }
  {
    const mem = world()
    const { c, deps } = seams({ integration: { status: "credential_found", ownerType: "platform" } })
    const { s, idx } = idxStub(["ok"], [{ id: "p-1", type: "saved", timestamp: ago(H) }])
    const r = await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx }, deps))
    check("NEG the PLATFORM's IDX key is not the tenant's connected source — nothing fetched, nothing recorded", r.poll === "platform_feed_not_tenant" && s.calls === 0 && rows(mem, "lead_idx_property_interactions").length === 0 && c.respond.length === 0)
    const und = idxStub(["ok"], [{ id: "u-1", type: "saved", timestamp: null }])
    const m2 = world()
    const ru = await quiet(() => X.syncConnectedIdxActivity(m2, { brokerageId: B1, contactId: C1, email: "pat.client@example.test", idx: und.idx }, seams().deps))
    check("CANARY an IDX save with no time of its own is research only — never stamped with now()", ru.researchOnly === 1 && ru.admitted === 0 && rows(m2, "lead_idx_property_interactions").length === 0)
  }
}

// ═══ §D — ERASURE ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D erasure — every source-derived person row, inside the tenant only, counted")
  const X = await load("lib/intent/external-activity.ts")
  const mem = world({
    leads: [{ id: L_ERASE, brokerage_id: B1, contact_id: C_ERASE }],
  })
  const { deps } = seams()
  const { idx } = idxStub(["ok"], [{ id: "e-1", type: "saved", timestamp: ago(H) }, { id: "e-2", type: "saved", timestamp: ago(2 * H) }])
  await quiet(() => X.syncConnectedIdxActivity(mem, { brokerageId: B1, contactId: C_ERASE, email: "erase.me@example.test", idx }, deps))
  mem.tables.signal_reactivations.push({ id: "sr-1", brokerage_id: B1, contact_id: C_ERASE, signal_type: "buying_intent", signal_data: { source: "external_activity:connected_idx_event:idx_broker" }, isa_reactivated: false })
  mem.tables.signal_reactivations.push({ id: "sr-lead", brokerage_id: B1, lead_id: L_ERASE, contact_id: null, signal_type: "buying_intent", signal_data: {}, isa_reactivated: true })
  mem.tables.movement_signals.push({ id: "mv-contact", brokerage_id: B1, subject_type: "contact", contact_id: C_ERASE, lead_id: null })
  mem.tables.movement_signals.push({ id: "mv-lead", brokerage_id: B1, subject_type: "lead", contact_id: null, lead_id: L_ERASE })
  mem.tables.movement_signals.push({ id: "mv-property", brokerage_id: B1, subject_type: "property", contact_id: null, lead_id: null, property_address_key: "44 elm ave|32571" })
  mem.tables.movement_source_items.push({ id: "msi-1", brokerage_id: B1, last_signal_id: "mv-contact" })
  mem.tables.unified_lead_profile.push({ id: "ulp-1", brokerage_id: B1, contact_id: C_ERASE, lead_id: null, confidence_score: 70 })
  // Another tenant's rows on the same ids must survive.
  mem.tables.lead_idx_property_interactions.push({ id: "foreign-1", contact_id: C_ERASE, brokerage_id: B2, interaction_type: "listing_saved" })
  mem.tables.movement_signals.push({ id: "mv-foreign", brokerage_id: B2, subject_type: "contact", contact_id: C_ERASE, lead_id: null })
  const col = await X.collectExternalActivityForSubject(mem, { brokerageId: B1, contactIds: [C_ERASE] })
  const n = (t: string) => (col.ok ? (col.rows[t] ?? []).length : -1)
  check("RIGHT TO KNOW: IDX activity, derived signals (contact + lead), PERSON movement records and the scored profile are collected inside the tenant",
    col.ok && n("lead_idx_property_interactions") === 2 && n("signal_reactivations") === 2 && n("movement_signals") === 2 && n("unified_lead_profile") === 1, col.ok ? Object.fromEntries(Object.entries(col.rows).map(([k, v]) => [k, (v as unknown[]).length])) : col)
  const er = await X.eraseExternalActivityForSubject(mem, { brokerageId: B1, contactIds: [C_ERASE] })
  check("RIGHT TO DELETE: each erased and COUNTED; the watcher pointer cleared first",
    er.ok && er.deleted.lead_idx_property_interactions === 2 && er.deleted.signal_reactivations === 2 && er.deleted.movement_signals === 2 && er.deleted.unified_lead_profile === 1 && rows(mem, "movement_source_items")[0].last_signal_id === null, er)
  check("RIGHT TO DELETE POSITIVE CONTROL: the PROPERTY movement record and another tenant's rows stay",
    rows(mem, "movement_signals").some((x) => x.id === "mv-property") && rows(mem, "movement_signals").some((x) => x.id === "mv-foreign") && rows(mem, "lead_idx_property_interactions").some((x) => x.id === "foreign-1"))
  // A delete that matches fewer rows than were found (a row vanished / a policy refused silently) fails CLOSED.
  const m2 = world({ unified_lead_profile: [{ id: "ulp-2", brokerage_id: B1, contact_id: C_ERASE, lead_id: null }] })
  const from = m2.from.bind(m2)
  ;(m2 as any).from = (t: string) => { const b: any = from(t); if (t !== "unified_lead_profile") return b; const del = b.delete.bind(b); b.delete = () => del().eq("id", "nothing-matches"); return b }
  const short = await X.eraseExternalActivityForSubject(m2, { brokerageId: B1, contactIds: [C_ERASE] })
  check("NEG a delete that matches nothing resolves too — the erasure fails CLOSED instead of reporting success", !short.ok && /matched 0 of 1/.test(short.error), short)
  const none = await X.eraseExternalActivityForSubject(mem, { brokerageId: "", contactIds: [C_ERASE] })
  check("NEG an erasure with no tenant erases nothing (fail closed)", !none.ok)
}

// ═══ §E — IDX PARSER AGAINST THE DOCUMENTED SHAPES ═════════════════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E IDX parser — documented endpoints; every unexpected shape is `unavailable`, never 'no activity'")
  const I = await load("lib/idxbroker-client.ts")
  const client = new I.IDXBrokerClient("test-key")
  const asked: string[] = []
  const script = (answers: Record<string, any>) => { G.__H.connector = (req: any) => { asked.push(req.path); const a = answers[req.path] ?? { ok: false, status: 503, data: null, error: "unscripted" }; return { headers: {}, drift: null, error: null, ...a } } }
  script({ "/leads/lead": { ok: true, status: 200, data: [{ id: 42, email: "pat.client@example.test" }] }, "/leads/property/42": { ok: true, status: 200, data: { 7: { id: 7, propertyName: "Dream home", property: { idxID: "a001", listingID: "345678" }, created: "2026-11-20 10:00:00" } } } })
  const ok = await client.fetchLeadActivity("pat.client@example.test")
  check("§E documented shapes: lead by email → /leads/property/{leadID} → one saved listing with its listing id and its own created time", ok.status === "ok" && ok.items.length === 1 && ok.items[0].mlsID === "345678" && ok.items[0].timestamp === "2026-11-20 10:00:00" && ok.items[0].address === null && asked.includes("/leads/property/42") && !asked.some((p) => /activity/.test(p)), { ok, asked })
  script({ "/leads/lead": { ok: true, status: 200, data: [{ id: 42 }] }, "/leads/property/42": { ok: true, status: 204, data: null } })
  const none = await client.fetchLeadActivity("x@example.test")
  check("§E 204 on the saved-property list = no saved listings (a real answer)", none.status === "ok" && none.items.length === 0)
  script({ "/leads/lead": { ok: false, status: 204, data: null } })
  check("§E 204 on the lead lookup = not found (IDX answered)", (await client.fetchLeadActivity("x@example.test")).status === "not_found")
  script({ "/leads/lead": { ok: true, status: 200, data: [{ id: 1 }, { id: 2 }] } })
  const two = await client.fetchLeadActivity("the.smiths@example.test")
  check("§E two IDX leads on one email → refused (a shared address names no individual; never the first)", two.status === "refused")
  script({ "/leads/lead": { ok: true, status: 200, data: "<html>maintenance</html>" } })
  const weird = await client.fetchLeadActivity("x@example.test")
  check("§E an unrecognised shape → `unavailable` WITH the reason (a capped retry), never 'no activity'", weird.status === "unavailable" && /unrecognised/.test(weird.error), weird)
  script({ "/leads/lead": { ok: true, status: 200, data: [{ id: 42 }] }, "/leads/property/42": { ok: true, status: 200, data: [{ foo: 1 }] } })
  const weird2 = await client.fetchLeadActivity("x@example.test")
  check("§E a saved-property row with no id and no property → `unavailable`, not an empty success", weird2.status === "unavailable", weird2)
  script({ "/leads/lead": { ok: false, status: 503, data: null, error: "upstream" } })
  check("§E a 503 → `unavailable` (the poll holds a capped retry)", (await client.fetchLeadActivity("x@example.test")).status === "unavailable")
}

async function main() {
  console.log(`wave157-h-guard — ROOT=${ROOT}`)
  for (const [name, fn] of [["§S", sectionS], ["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§E", sectionE]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_H_FAIL" : "WAVE157_H_PASS")
  if (failed) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log([
    "BLIND SPOTS:",
    "  · SIMULATED — in-memory Supabase; the IDX transport, the topic intake, the RawData producer (a stateful stand-in keyed like C35) and",
    "    the ISA engagement are counted seams. REAL: the action ledger, the public-request play, the runner, the Exa webhook handler, the",
    "    first-party watcher, and (§C revocation) the life-change responder with its signal writer.",
    "  · IDX: the endpoints and parameters are the DOCUMENTED ones (middleware.idxbroker.com api_data.js, read 2026-11-30); the docs give no",
    "    example body for the saved-property list, so only id / propertyName / property.{idxID,listingID} / created / updated are read —",
    "    UNVERIFIED against a live tenant account.",
    "  · A platform-pool territory has no tenant ledger: a post redelivered there is held by the producer's statement key only (driven).",
    "  · S1/S2/S7 scan app/ and lib/ only.",
  ].join("\n"))
  if (failed) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
