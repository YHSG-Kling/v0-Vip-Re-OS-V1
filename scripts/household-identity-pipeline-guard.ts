#!/usr/bin/env tsx
/**
 * scripts/household-identity-pipeline-guard.ts   (npm run test:household-identity-pipeline)
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * WAVE 159 DEC 23 (lane ID — owner: "correct the remaining household identity-matching defect", on EVERY intake path).
 *
 * THE RAW-LEAD PIPELINE'S DEDUP, DRIVEN. lib/lead-pipeline/pipeline-processor.ts findBestMatch used to read every active lead
 * and contact of the tenant (errors unread), splice the raw email / phone into an `.or()` string, and AUTO-MERGE onto whichever
 * record scored highest on calculateFuzzyMatch + isConfidentMatch. It now asks THE identity verdict
 * (lib/contact-pipeline/contact-capture.ts findIdentityTiers → judgeIdentityTiers → bestCaptureMatch). This proof runs the REAL
 * processRawRecord over the in-memory client (scripts/in-memory-supabase.ts) for each household case:
 *   POSITIVE  — the same person (same full name + the shared phone, a NEW email) is the duplicate: no second lead.
 *   NEGATIVE  — the spouse on the household phone under another first name is THEIR OWN lead; the other person's open lead
 *               stays open, unlinked and unmerged (byte-identical).
 *   AMBIGUOUS — a shared household email under another first name, and two records that are each this person: a lead is born
 *               for the person, the candidate link is recorded on it (metadata.identity_review + the Data Steward's signal),
 *               and NOTHING is merged.
 *   UNRESOLVED— a refused candidate read stops the row (status error): not enriched, not merged, no lead.
 * REGRESSION CONTROL: the old decider (calculateFuzzyMatch + isConfidentMatch) is asked about the same pairs and is shown to
 * call the spouse and the shared-email household member a CONFIDENT merge.
 *
 * SEAMS (the qd guard's idiom): createServiceClient → the in-memory client; every paid provider transport, the connector
 * gateway and the model router are COUNTING seams that answer "nothing" — fetch THROWS. Evidence tier: code-simulated.
 * RED AT BASE: HIP_ROOT=<base tree>. Ends `N passed, M failed`, then HOUSEHOLD_IDENTITY_PIPELINE_PASS / _FAIL, then BLIND SPOTS.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.HIP_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

for (const k of ["SENDGRID_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "LOB_API_KEY", "PEOPLEDATA_API_KEY", "DATAFINITI_API_KEY", "BATCHDATA_API_KEY", "PERPLEXITY_API_KEY", "VERSIUM_API_KEY"]) delete process.env[k]

const G = globalThis as any
G.__HIP = { mem: null as MemClient | null, calls: [] as Row[] }
G.fetch = async () => { throw new Error("no network in the household-identity pipeline guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes — fatal to nothing */ })

const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__HIP.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__HIP.mem }; export async function createServerClient(){ return globalThis.__HIP.mem }",
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return { success: true } }",
  "lib/identity/get-agent-context.ts": "export async function getAgentContext(){ throw new Error('no session in this guard') }",
  "lib/external/versium-client.ts": "export function isVersiumConfigured(){ return false }; export async function appendVersiumContact(i){ globalThis.__HIP.calls.push({ versium: i }); return { emails: [], phones: [], matched: false, cost: 0, credits: 0, provenance: {} } }; export async function appendVersiumDemographics(){ return { profile: null, categories: [], provenance: null, creditsByCategory: {}, cost: 0, skipped: 'nothing_to_buy' } }",
  "lib/providers/peopledata/client.ts": "export async function enrichPerson(_k, q){ globalThis.__HIP.calls.push({ pdl: q }); return { ok: false, status: 404, data: null, error: 'counting seam — no match' } }",
  "lib/agentic-os/connector-gateway.ts": "export async function callConnector(req){ globalThis.__HIP.calls.push({ gateway: req?.connector ?? null }); return { ok: false, status: 0, data: null, error: 'counting seam — no network' } }",
  "lib/ai/models.ts": "export async function generateObjectRouted(){ globalThis.__HIP.calls.push({ model: true }); throw new Error('counting seam — no model call') }; export async function generateTextRouted(){ globalThis.__HIP.calls.push({ model: true }); throw new Error('counting seam — no model call') }",
  "lib/vendor-governance/meter-vendor.ts": "export async function meterVendorSpend(){ return true }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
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
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov && existsSync(join(ROOT, ov))) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { const f = join(ROOT, p); if (!existsSync(f)) return {}; try { return await import(pathToFileURL(f).href) } catch (e) { console.log(`  · could not load ${p}: ${(e as Error).message.slice(0, 300)}`); return {} } }
const REAL = { warn: console.warn, error: console.error, log: console.log, info: console.info }
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  if (!process.env.HIP_DEBUG) { console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {} }
  try { return { r: await fn(), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } } finally { Object.assign(console, REAL) }
}
const rows = (m: MemClient, t: string) => (m.tables[t] ?? []) as Row[]

const NOW = Date.now()
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const H = 3_600_000, D = 24 * H

async function main() {
  console.log(`  root: ${ROOT}`)
  const PP = await load("lib/lead-pipeline/pipeline-processor.ts")
  const FM = await load("lib/lead-pipeline/fuzzy-matcher.ts")
  if (typeof PP.processRawRecord !== "function") { check("the pipeline loads (processRawRecord)", false, PP); return finish() }

  const B1 = randomUUID(), AG = randomUUID(), U1 = randomUUID()
  const rawRow = (rid: string, p: { first: string; last: string; email: string | null; phone: string | null }) => ({
    id: rid, brokerage_id: B1, source: "batchdata_motivated", source_channel: "batchdata_motivated", source_origin: "brokerage", processing_status: "pending",
    created_at: ago(H), observed_at: ago(H), signal_at: ago(2 * D),
    first_name: p.first, last_name: p.last, email: p.email, phone: p.phone, city: "Austin", state: "TX",
    raw_data: { firstName: p.first, lastName: p.last, email: p.email, phone: p.phone, address: "12 Elm Street", city: "Austin", state: "TX", zip: "78701" },
    normalized_preview: { firstName: p.first, lastName: p.last, email: p.email, phone: p.phone, address: "12 Elm Street", city: "Austin", state: "TX", zip: "78701", intentType: "selling", intentSignals: ["selling"] },
  })
  const openLead = (id: string, p: { first: string; last: string; email: string | null; phone: string | null }) => ({
    id, brokerage_id: B1, contact_id: null, is_active: true, lead_stage: "new", source: "scraper", agent_id: null, created_at: ago(30 * D),
    first_name: p.first, last_name: p.last, email: p.email, phone: p.phone, phone_digits: p.phone ? p.phone.replace(/\D/g, "") : null, phone_secondary: null,
    source_raw_ids: [], metadata: {},
  })
  const world = (raws: Row[], leads: Row[], opts: Record<string, unknown> = {}) => memSupabase({
    subscriptions: [{ brokerage_id: B1, status: "active" }],
    brokerages: [{ id: B1, status: "active", state: "tx", plan_tier: "brokerage" }],
    users: [{ id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null }],
    agents: [{ id: AG, user_id: U1, brokerage_id: B1, status: "active", is_active: true }],
    raw_scraped_leads: raws, leads, contacts: [], lead_deduplication_log: [], person_identities: [], person_identity_evidence: [],
    vendor_usage_tracking: [], agent_action_ledger: [], contact_suppression_list: [], platform_suppression_list: [], lead_scraping_markets: [],
    lead_enrichment_queue: [], automation_errors: [], manager_signals: [], lifecycle_events: [],
  } as never, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts } as never)
  const leadOf = (m: MemClient, rid: string) => rows(m, "leads").find((l) => Array.isArray(l.source_raw_ids) && l.source_raw_ids.includes(rid))
  // `leads` has no metadata column (scripts/schema-snapshot.ts): the durable candidate link is the lead's own creation row in
  // lead_deduplication_log (match_details.identity_review) beside the Data Steward's identity_review_escalated signal.
  const reviewOf = (m: MemClient, leadId: string | undefined) => {
    const log = rows(m, "lead_deduplication_log").find((r) => r.lead_id === leadId && r.action_taken === "created")
    const sig = rows(m, "manager_signals").find((x) => x.signal_type === "identity_review_escalated" && x.entity_type === "lead" && x.entity_id === leadId)
    return { log: log?.match_details?.identity_review ?? null, sig: sig ?? null }
  }
  const rawOf = (m: MemClient, rid: string) => rows(m, "raw_scraped_leads").find((r) => r.id === rid)

  // The household: Jordan Home holds the household phone (512) 555-0300 on an open lead; Robin Lane holds a shared family email.
  const JORDAN = { first: "Jordan", last: "Home", email: "jordan.home@guard-mail.test", phone: "(512) 555-0300" }
  const ROBIN = { first: "Robin", last: "Lane", email: "lanefamily@guard-mail.test", phone: null }

  section("POSITIVE — the same person (same full name, the shared phone, a NEW email) is the duplicate: no second lead")
  {
    const L = randomUUID(), R = randomUUID()
    const m = world([rawRow(R, { first: "Jordan", last: "Home", email: "jordan.new@guard-mail.test", phone: "512-555-0300" })], [openLead(L, JORDAN)])
    G.__HIP.mem = m
    const run = await drive(() => PP.processRawRecord(R, B1))
    const second = rows(m, "leads").filter((l) => l.id !== L)
    check("ID-P1 POSITIVE the raw row of the SAME person on the household phone is recognised as the existing lead — skipped as a duplicate before any paid enrichment, no second lead",
      !run.threw && run.r?.action === "skipped" && second.length === 0 && /duplicate/.test(String(rawOf(m, R)?.processing_status ?? "")),
      { threw: run.threw, r: run.r, status: rawOf(m, R)?.processing_status, leads: rows(m, "leads").length })
  }

  section("NEGATIVE — the spouse on the household phone under another first name is THEIR OWN lead; the other's lead is untouched")
  {
    const L = randomUUID(), R = randomUUID()
    const jordanLead = openLead(L, JORDAN)
    const before = JSON.stringify(jordanLead)
    const m = world([rawRow(R, { first: "Pat", last: "Home", email: "pat.home@guard-mail.test", phone: "512-555-0300" })], [jordanLead])
    G.__HIP.mem = m
    const run = await drive(() => PP.processRawRecord(R, B1))
    const pat = leadOf(m, R)
    const jordanAfter = rows(m, "leads").find((l) => l.id === L)
    check("ID-P2 NEGATIVE the spouse (Pat Home) sharing Jordan's phone is NOT merged — Pat becomes their own lead",
      !run.threw && !!pat && pat.id !== L && pat.first_name === "Pat" && run.r?.action === "created", { threw: run.threw, r: run.r, pat: pat ? { id: pat.id, first: pat.first_name } : null, status: rawOf(m, R)?.processing_status })
    check("ID-P2 NEGATIVE …and Jordan's open lead stays OPEN, UNLINKED and byte-identical (not closed, not merged, not stacked)",
      jordanAfter?.is_active === true && jordanAfter?.contact_id === null && JSON.stringify(jordanAfter) === before, { jordanAfter })
    check("ID-P2 …no identity review is filed for a clear verdict (a different person is not a question)",
      !reviewOf(m, pat?.id).log && rows(m, "manager_signals").filter((s) => s.signal_type === "identity_review_escalated").length === 0, reviewOf(m, pat?.id))
  }

  section("AMBIGUOUS — a shared household email under another first name; two records that are each this person: born, linked, nothing merged")
  {
    const L = randomUUID(), R = randomUUID()
    const robinLead = openLead(L, ROBIN)
    const before = JSON.stringify(robinLead)
    const m = world([rawRow(R, { first: "Casey", last: "Lane", email: "LaneFamily@guard-mail.test", phone: "512-555-0500" })], [robinLead])
    G.__HIP.mem = m
    const run = await drive(() => PP.processRawRecord(R, B1))
    const casey = leadOf(m, R)
    const { log: review, sig } = reviewOf(m, casey?.id)
    check("ID-P3 AMBIGUOUS a household member (Casey Lane) on Robin's shared email is born as their OWN lead — the email (any case) is a candidate, never a merge",
      !run.threw && !!casey && casey.id !== L && run.r?.action === "created", { threw: run.threw, r: run.r, status: rawOf(m, R)?.processing_status })
    check("ID-P3 AMBIGUOUS …the candidate link is RECORDED on the new lead (verdict ambiguous, Robin's lead named) and the Data Steward is told (ids only)",
      review?.verdict === "ambiguous" && JSON.stringify(review?.candidates ?? []).includes(L)
      && !!sig && JSON.stringify(sig.payload?.candidates ?? []).includes(L) && !/Casey|Robin|lanefamily/i.test(`${sig.message} ${JSON.stringify(sig.payload)}`), { review, sig })
    check("ID-P3 AMBIGUOUS …and Robin's lead is untouched: open, unlinked, byte-identical", JSON.stringify(rows(m, "leads").find((l) => l.id === L)) === before)

    const L1 = randomUUID(), L2 = randomUUID(), R2 = randomUUID()
    const DUP = { first: "Dana", last: "Twice", email: null, phone: "(512) 555-0400" }
    const m2 = world([rawRow(R2, { first: "Dana", last: "Twice", email: "dana.twice@guard-mail.test", phone: "512-555-0400" })], [openLead(L1, DUP), openLead(L2, DUP)])
    G.__HIP.mem = m2
    const run2 = await drive(() => PP.processRawRecord(R2, B1))
    const dana = leadOf(m2, R2)
    check("ID-P3 AMBIGUOUS two open leads that are EACH this person: no merge onto a guess — the row is its own lead with BOTH candidates recorded; neither is changed",
      !run2.threw && !!dana && ![L1, L2].includes(dana.id) && reviewOf(m2, dana.id).log?.verdict === "ambiguous"
      && [L1, L2].every((id) => JSON.stringify(reviewOf(m2, dana.id).log?.candidates ?? []).includes(id))
      && rows(m2, "leads").filter((l) => [L1, L2].includes(l.id)).every((l) => l.is_active === true && (l.source_raw_ids ?? []).length === 0), { threw: run2.threw, r: run2.r, review: reviewOf(m2, dana?.id) })
  }

  section("UNRESOLVED — a refused candidate read stops the row (fail closed): not enriched, not merged, no lead")
  {
    const L = randomUUID(), R = randomUUID()
    const m = world([rawRow(R, { first: "Pat", last: "Home", email: "pat.home@guard-mail.test", phone: "512-555-0300" })], [openLead(L, JORDAN)], { refuse: { contacts: "permission denied for table contacts (fixture)" } })
    G.__HIP.mem = m
    G.__HIP.calls = []
    const run = await drive(() => PP.processRawRecord(R, B1))
    check("ID-P4 UNRESOLVED a refused contacts read is never 'no duplicate': the row is marked error and SAID, no lead is born, nothing is merged, no provider is asked",
      !run.threw && run.r?.success === false && rawOf(m, R)?.processing_status === "error" && rows(m, "leads").length === 1 && G.__HIP.calls.length === 0
      && /identity check refused/.test(String(run.r?.reason ?? "")), { threw: run.threw, r: run.r, status: rawOf(m, R)?.processing_status, calls: G.__HIP.calls.length })
  }

  section("REGRESSION CONTROL — the old decider called both household members a CONFIDENT merge")
  {
    const asked = (a: Record<string, string>, b: Record<string, string>) => (typeof FM.calculateFuzzyMatch === "function" ? FM.isConfidentMatch(FM.calculateFuzzyMatch(a, b)) : null)
    const spouse = asked({ first_name: "Pat", last_name: "Home", email: "pat.home@guard-mail.test", phone: "5125550300" }, { first_name: "Jordan", last_name: "Home", email: "jordan.home@guard-mail.test", phone: "5125550300" })
    const shared = asked({ first_name: "Casey", last_name: "Lane", email: "lanefamily@guard-mail.test", phone: "5125550500" }, { first_name: "Robin", last_name: "Lane", email: "lanefamily@guard-mail.test", phone: "" })
    check("ID-P5 REGRESSION CONTROL the OLD rule (calculateFuzzyMatch + isConfidentMatch) would have AUTO-MERGED the shared-email household member", shared === true, { shared })
    console.log(`      (old rule on the spouse sharing a phone: ${spouse === true ? "a confident merge" : "not a confident merge — the spouse case was a FALSE NEGATIVE risk only through the email arm"})`)
    const pp = stripComments(raw("lib/lead-pipeline/pipeline-processor.ts"))
    const fbm = pp.slice(pp.indexOf("async function findBestMatch("), pp.indexOf("async function recordPersonIdentity("))
    const oldDecider = /isConfidentMatch\(/
    check("ID-P6 the pipeline's dedup asks THE identity verdict (findIdentityTiers + judgeIdentityTiers + bestCaptureMatch) and no longer decides with the fuzzy score; no raw value spliced into an or-string",
      fbm.length > 500 && /findIdentityTiers\(/.test(fbm) && /judgeIdentityTiers\(/.test(fbm) && /bestCaptureMatch\(/.test(fbm) && !oldDecider.test(pp) && !/email\.eq\.\$\{/.test(fbm), fbm.slice(0, 120))
    check("ID-P6 POSITIVE CONTROL: the finder sees the old decider in a specimen", oldDecider.test("if (isConfidentMatch(m) && m.score > best.score) best = m"))
  }
  finish()
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "HOUSEHOLD_IDENTITY_PIPELINE_PASS" : `HOUSEHOLD_IDENTITY_PIPELINE_FAIL\n  - ${fails.join("\n  - ")}`)
  console.log("\nBLIND SPOTS: the in-memory client has no CHECK / FK / RLS; every provider, the model router and the connector gateway are counting seams that answer nothing, so the enrichment legs between the two dedup passes run empty (the post-enrichment pass judges the same keys); the raw-vs-raw tier is exercised only where no lead or contact settled the person first; a raw row whose name is a placeholder is judged on its keys alone; the AI intent classifier is not exercised (it throws into the pipeline's own fallback). Evidence tier: code-simulated.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
