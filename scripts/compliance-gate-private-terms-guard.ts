#!/usr/bin/env tsx
/**
 * scripts/compliance-gate-private-terms-guard.ts — test:compliance-gate-private-terms (Wave 159 round QZ, finding R2E-04 adjacent door).
 *
 * The substantive review (lib/kernel/compliance/representation-gate.ts) compares the executed listing agreement against the record,
 * including the COMMISSION RATE — a private term of the listing (OWNER SQL m1388 Part B takes its column away from the end-user
 * roles). A mismatch used to be written as "…says the compensation rate is 6, but the record says 5…" into TWO rows a much wider
 * audience reads than the term's own read door admits:
 *   • listings.metadata.compliance_gate.blockers — every agent seat of the tenant reads the listing row (agent_read_own_listings is
 *     tenant-wide, read live 2026-12-15; m1388 narrows only the TC policy and hides the three COLUMNS, not the metadata);
 *   • the compliance_events decision receipt — every tenant seat (compliance_events_tenant_select, read live 2026-12-15), in
 *     blocked_reason, details.reasons and details.compared (the last on EVERY decision, agreeing or not).
 * The stored blockers_hash was a sha256 over those full lines — an offline oracle for a low-entropy rate even once the text is gone.
 *
 *   §A THE DECISION (pure, driven): a commission mismatch still HOLDS and still names the term and the document; the record-safe lines
 *      (decisionBlockerLines) carry neither value; the notice lines (decisionNoticeLines) still carry both; a NON-private mismatch
 *      (list price) still quotes its values — nothing over-redacted.
 *   §B THE LOOP (driven through runListingComplianceLoop on scripts/in-memory-supabase.ts): after a commission mismatch the listing's
 *      metadata and the receipt row carry neither value; the notification body (the deal's own people) does; blockers_hash is a function
 *      of what the metadata already shows (its lines + its evidence_hash) and nothing else; a changed rate still re-notifies once and an
 *      unchanged re-run pages nobody.
 *   §C CENSUS (comment-stripped, derived): every decisionNoticeLines( call in app/ lib/ is a notification `body:`; never a row write.
 *   §D THE LIST: PRIVATE_TERM_FIELDS covers every name in the listings `restricted` list of the packet that carries it (read from the
 *      packet through scripts/packet-register.ts restrictedListOf — no name restated here).
 * Every absence assertion has a positive control: the same finder sees the values where they legitimately are.
 *
 * RED AT BASE: CGPT_ROOT=<the pre-fix tree> loads that tree's modules (no decisionNoticeLines; the values reach the metadata).
 *
 * BLIND SPOTS (published beside the number, CLAUDE.md §2): attestation rows (details.kind "attestation") keep a reviewer's attested
 * terms — commission_rate included — on the same tenant-readable compliance_events table, because the approval reader needs them;
 * closing that is a SELECT policy on compliance_events (an OWNER SQL packet), not a code change. documents.extracted_fields (the scan
 * of the agreement itself, commission included) is readable by every tenant staff seat (documents_tenant_select). evidence_hash on the
 * metadata binds every compared value; a reader who already holds every OTHER compared value exactly (the document's own scan among
 * them) could test candidate record rates against it. The offer door's terms (price, earnest money, closing date, address) are not
 * private listing terms and are not redacted. Notification rows are per recipient; the acting user is one of the recipients.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { restrictedListOf } from "./packet-register"

const WT = process.cwd()
const ROOT = process.env.CGPT_ROOT || WT
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ═══ seams (installed BEFORE any product module loads) — the same seams scripts/wave156-b-representation-gate-guard.ts uses ═══
const G = globalThis as any
G.__P = { mem: null as MemClient | null, calls: { notify: [] as any[], packet: [] as any[], lifecycle: [] as any[] } }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__P.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__P.mem }",
  "lib/notifications/notify-helpers.ts": "export async function notifyComplianceFlag(_s, input){ globalThis.__P.calls.notify.push(input); return { notified_count: 1, recipient_user_ids: [] } }; export async function notifyTransactionParties(){ return { sent: true, already_notified: false, errors: [] } }",
  "lib/esign/packet-state-writer.ts": "export async function advanceEsignPacketState(_s, p){ globalThis.__P.calls.packet.push(p.to); return { ok: true } }",
  "lib/kernel/lifecycle.ts": "export async function transitionLifecycle(p){ globalThis.__P.calls.lifecycle.push(p.toState); return { success: true } }",
  "lib/kernel/write-sentinel.ts": "export async function sentinelWrite(_s, p){ return await p }",
  "lib/kernel/action-ledger.ts": "export async function withActionLedger(_c, run){ return run() }; export async function ledgerSessionAction(_c, run){ return run() }; export async function ledgerToolCall(_c, run){ return run() }",
}
const BY_SPEC: Record<string, string> = {
  "@supabase/supabase-js": "export function createClient(){ return new Proxy({}, { get: (_t, k) => globalThis.__P.mem[k] }) }",
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://in-memory.invalid"
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "in-memory-not-a-key"
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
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
    return rep ? { url: dataUrl(REPLACE[rep]), shortCircuit: true } : r
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __loadError: (e as Error)?.message?.slice(0, 200) ?? "load failed" } } }
const resetCalls = () => { G.__P.calls = { notify: [], packet: [], lifecycle: [] } }

// ═══ fixtures — distinctive rates, so a substring search cannot match anything else ═══════════════════════════════════════
const DOC_RATE = 6.375, RECORD_RATE = 5.125, SIDE_RATE = 2.5625, NEXT_RATE = 4.875
const VALUES = [String(DOC_RATE), String(RECORD_RATE), String(SIDE_RATE), String(NEXT_RATE)]
const leaks = (x: unknown): string[] => { const s = JSON.stringify(x ?? null); return VALUES.filter((v) => s.includes(v)) }
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B = u(1), L = u(10), LA = u(11), DOC = u(12), DISC = u(13), S = u(20), AG = u(30), AU = u(31), CO = u(32)
const T0 = "2026-11-20T12:00:00.000Z"
const fullSc = (parties: string[]) => ({ signatures: parties.map((p) => ({ signer_role: p, signer_name: p === "seller" ? "Sam Seller" : p === "agent" ? "Alex Agent" : `${p} person`, signed: true })), initials: parties.map((p) => ({ signer_role: p, all_required_initials_present: true })) })
const agreementDoc = (fields: Record<string, unknown> = {}): Row => ({
  id: DOC, brokerage_id: B, listing_id: L, classification: "listing_agreement", classification_confidence: "high", scanned_at: T0, scan_error: null,
  metadata: {}, state_code: "TX", state_form_id: "TXR 1101", created_at: T0, signature_completeness: fullSc(["agent", "seller"]),
  extracted_fields: { property_address: "12 Oak St, Austin, TX 78701", zip_code: "78701", state: "TX", list_price: "500,000", list_date: "2026-11-20", expiration_date: "2027-06-30", commission_rate: DOC_RATE, seller_name: "Sam Seller", legal_description: "Lot 4, Block 2, Oak Hills", ...fields },
})
const listingRow = (over: Partial<Row> = {}): Row => ({ id: L, brokerage_id: B, agent_id: AG, seller_contact_id: S, contact_id: null, state: "TX", address: "12 Oak Street", city: "Austin", zip: "78701", list_price: 500000, expiration_date: "2027-06-30", legal_description: "Lot 4, Block 2, Oak Hills", commission_rate: RECORD_RATE, lifecycle_stage: "LISTING_AGREEMENT_SIGNED", go_live_date: "2026-12-10", metadata: {}, ...over })
const agreementRow = (over: Partial<Row> = {}): Row => ({ id: LA, listing_id: L, brokerage_id: B, esign_status: "fully_signed", compliance_passed: false, agent_signed_at: T0, seller_signed_at: T0, fully_executed_at: null, effective_date: "2026-11-20", expiration_date: "2027-06-30", total_commission_rate: RECORD_RATE, listing_commission_rate: SIDE_RATE, created_at: T0, ...over })
function listingWorld(o: { listing?: Partial<Row>; doc?: Row; agreement?: Partial<Row> } = {}): MemClient {
  return memSupabase({
    listings: [listingRow(o.listing)],
    listing_agreements: [agreementRow(o.agreement)],
    documents: [o.doc ?? agreementDoc(), { id: DISC, brokerage_id: B, listing_id: L, classification: "disclosure", classification_confidence: "high", scanned_at: T0, metadata: {}, signature_completeness: fullSc(["agent", "seller"]), extracted_fields: { disclosure_type: "seller" }, created_at: T0 }],
    contacts: [{ id: S, brokerage_id: B, first_name: "Sam", last_name: "Seller" }],
    agents: [{ id: AG, user_id: AU, brokerage_id: B }],
    users: [{ id: AU, brokerage_id: B, team_id: null, user_type: "agent" }, { id: CO, brokerage_id: B, team_id: null, user_type: "compliance_officer" }],
    brokerage_required_documents: [
      { id: u(90), brokerage_id: B, classification: "listing_agreement", is_required: true, deal_type: "seller", scope_type: "brokerage", scope_id: B, block_on_missing: true, state_code: null },
      { id: u(91), brokerage_id: B, classification: "disclosure", is_required: true, deal_type: "seller", scope_type: "brokerage", scope_id: B, block_on_missing: true, state_code: "TX", legal_basis: "state_requirement" },
    ],
    compliance_events: [], transactions: [], activities: [], notifications: [],
  }, { uuidIds: true, stampCreatedAt: true })
}
const decisionInput = (over: Record<string, unknown> = {}) => ({
  brokerageId: B, listing: listingRow(), sellerNames: ["Sam Seller"], gate: { allowed: true, refusals: [] as any[] }, approval: null, checkedAt: T0,
  agreement: { id: LA, effective_date: "2026-11-20", expiration_date: "2027-06-30", listing_commission_rate: SIDE_RATE, total_commission_rate: RECORD_RATE, agent_signed_at: T0, seller_signed_at: T0 },
  agreementDocuments: [agreementDoc()], addenda: [], ...over,
})
const hash16 = (lines: string[]) => createHash("sha256").update([...lines].sort().join("\n")).digest("hex").slice(0, 16)

// ═══ §A THE DECISION ════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA(rg: any) {
  section("§A the decision — a commission mismatch holds and names the term; the record-safe lines carry no value")
  if (rg.__loadError || typeof rg.decideListingRepresentation !== "function") { check("the decision module loads", false, rg.__loadError ?? "no decideListingRepresentation"); return }
  const d = rg.decideListingRepresentation(decisionInput())
  const mismatch = (d.blockingReasons ?? []).find((r: any) => r.code === "field_mismatch" && r.field === "commission_rate")
  check("POSITIVE: a commission mismatch still HOLDS, as a field_mismatch on commission_rate", d.verdict === "hold" && !!mismatch, { verdict: d.verdict, reasons: (d.blockingReasons ?? []).map((r: any) => [r.code, r.field]) })
  check("POSITIVE CONTROL (the finder): the decision itself carries both values — the review screen's source", leaks(mismatch).includes(String(DOC_RATE)) && leaks(mismatch).includes(String(RECORD_RATE)), leaks(mismatch))
  const recordLines: string[] = typeof rg.decisionBlockerLines === "function" ? rg.decisionBlockerLines(d) : []
  const line = recordLines.find((l) => /compensation rate/.test(l))
  check("POSITIVE: the record-safe line still names the term and links the real document", !!line && line.includes(`[document ${DOC}]`), recordLines)
  check("NEGATIVE: no record-safe line carries either rate", recordLines.length > 0 && leaks(recordLines).length === 0, { leaked: leaks(recordLines), recordLines })
  const notice: string[] = typeof rg.decisionNoticeLines === "function" ? rg.decisionNoticeLines(d) : []
  check("POSITIVE: the notice lines (the deal's own people) still carry both values — nothing taken from them", leaks(notice).includes(String(DOC_RATE)) && leaks(notice).includes(String(RECORD_RATE)), notice)
  const pub = rg.decideListingRepresentation(decisionInput({ listing: listingRow({ list_price: 525000 }), agreementDocuments: [agreementDoc({ commission_rate: RECORD_RATE })] }))
  const pubLines: string[] = typeof rg.decisionBlockerLines === "function" ? rg.decisionBlockerLines(pub) : []
  check("NOT OVER-REDACTED: a list-price mismatch (a public term) still quotes 525000 in the record-safe line", pubLines.some((l) => /list price/.test(l) && /525000/.test(l)), pubLines)
}

// ═══ §B THE LOOP ════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B the loop — metadata and receipt carry no value; the notification does; the hash adds nothing")
  const loopMod = await load("lib/listings/listing-compliance-loop.ts")
  if (loopMod.__loadError) { check("the loop loads", false, loopMod.__loadError); return }
  const run = (trigger = "agreement_executed") => loopMod.runListingComplianceLoop(G.__P.mem, { brokerageId: B, listingId: L, trigger, actorUserId: AU })

  resetCalls(); G.__P.mem = listingWorld()
  const r1 = await run()
  const listing = () => G.__P.mem.tables.listings[0]
  const gate = () => listing().metadata?.compliance_gate ?? {}
  check("POSITIVE: the mismatch blocks the listing and the written blockers name the compensation rate", r1.outcome === "blocked" && (gate().blockers ?? []).some((l: string) => /compensation rate/.test(l)), { r1, blockers: gate().blockers })
  check("NEGATIVE: listings.metadata (every agent seat reads it) carries neither rate", leaks(listing().metadata).length === 0, { leaked: leaks(listing().metadata), gate: gate() })
  check("NEGATIVE: the door's returned reason and blockers carry neither rate", leaks([r1.reason, r1.blockers]).length === 0, { leaked: leaks([r1.reason, r1.blockers]) })
  const n1 = G.__P.calls.notify[0]
  check("POSITIVE CONTROL (the finder on the loop): the notification body — the deal's own people — carries both rates", leaks(n1?.flag?.body).includes(String(DOC_RATE)) && leaks(n1?.flag?.body).includes(String(RECORD_RATE)), n1?.flag?.body)
  const receipts = (G.__P.mem.tables.compliance_events ?? []).filter((e: Row) => e.gate_name === "representation_review" && e.details?.kind === "decision")
  check("POSITIVE: the decision left its receipt, naming commission_rate as a violation and a compared term that disagreed", receipts.length === 1 && (receipts[0].violations ?? []).some((v: any) => v.field === "commission_rate") && (receipts[0].details?.compared ?? []).some((c: any) => c.field === "commission_rate" && c.agrees === false), receipts.map((r: Row) => ({ v: r.violations, c: (r.details?.compared ?? []).map((c: any) => [c.field, c.agrees]) })))
  check("NEGATIVE: the receipt row (every tenant seat reads compliance_events) carries neither rate — blocked_reason, reasons, compared", receipts.length === 1 && leaks(receipts[0]).length === 0, { leaked: leaks(receipts[0]) })
  const expected = hash16([...(gate().blockers ?? []), `evidence:${gate().evidence_hash}`])
  check("blockers_hash is computable from what the metadata already shows (its lines + its evidence_hash) — no offline oracle for the rate", typeof gate().evidence_hash === "string" && gate().blockers_hash === expected, { stored: gate().blockers_hash, expected })
  check("NEGATIVE CONTROL: the stored hash is NOT the old hash over the value-bearing lines", gate().blockers_hash !== hash16(n1?.flag?.body?.split("\n") ?? []))

  const again = await run("document_uploaded")
  check("an unchanged re-run pages nobody (dedupe kept)", again.outcome === "blocked" && G.__P.calls.notify.length === 1, { notifies: G.__P.calls.notify.length })
  G.__P.mem.tables.listing_agreements[0].total_commission_rate = NEXT_RATE
  const r3 = await run("document_uploaded")
  check("a CHANGED rate (still wrong) re-notifies once — the hash still moves with the values it no longer shows", r3.outcome === "blocked" && G.__P.calls.notify.length === 2 && leaks(G.__P.calls.notify[1]?.flag?.body).includes(String(NEXT_RATE)), { notifies: G.__P.calls.notify.length })
  check("NEGATIVE: …and the metadata still carries no rate", leaks(listing().metadata).length === 0, { leaked: leaks(listing().metadata) })

  resetCalls(); G.__P.mem = listingWorld({ listing: { list_price: 525000 }, doc: agreementDoc({ commission_rate: RECORD_RATE }) })
  await run()
  check("POSITIVE CONTROL (the metadata path): a PUBLIC term's mismatch is still written with its value (525000)", JSON.stringify(listing().metadata ?? {}).includes("525000"), gate().blockers)
}

// ═══ §C CENSUS ══════════════════════════════════════════════════════════════════════════════════════════════════════════
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}
/** A call of decisionNoticeLines( that is not the value of a notification `body:` on its own line. */
const strayNotice = (code: string): string[] => code.split("\n").filter((l) => /\bdecisionNoticeLines\s*\(/.test(l) && !/^\s*export\s+function\s+decisionNoticeLines\b/.test(l) && !/\bbody\s*:\s*decisionNoticeLines\s*\(/.test(l))
function sectionC() {
  section("§C census — every value-bearing line goes only to a notification body")
  const files = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib"))]
  const sites: string[] = [], stray: string[] = []
  for (const f of files) {
    const code = stripComments(readFileSync(f, "utf8"))
    if (!/\bdecisionNoticeLines\b/.test(code)) continue
    for (const l of code.split("\n")) if (/\bbody\s*:\s*decisionNoticeLines\s*\(/.test(l)) sites.push(f.slice(ROOT.length + 1))
    for (const l of strayNotice(code)) stray.push(`${f.slice(ROOT.length + 1)}: ${l.trim().slice(0, 120)}`)
  }
  check("POSITIVE: both review doors (the listing loop, the offer submission) put the notice lines in a notification body", sites.some((s) => s.includes("listing-compliance-loop")) && sites.some((s) => s.includes("submit-to-compliance")), sites)
  check("NEGATIVE: no decisionNoticeLines( call anywhere else in app/ lib/ (comment-stripped)", stray.length === 0, stray)
  const specimen = "  await supabase.from(\"listings\").update({ metadata: { compliance_gate: { blockers: decisionNoticeLines(d) } } })"
  check("POSITIVE CONTROL: the census flags a specimen that writes the notice lines onto a row", strayNotice(specimen).length === 1)
}

// ═══ §D THE LIST ════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD(rg: any) {
  section("§D PRIVATE_TERM_FIELDS covers the packet's restricted list for listings")
  const dir = join(ROOT, "supabase/migrations")
  const lists = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => ({ f, r: restrictedListOf(readFileSync(join(dir, f), "utf8")) })).filter((x) => x.r && x.r.table === "listings") : []
  const names = [...new Set(lists.flatMap((x) => x.r!.restricted))]
  check("POSITIVE CONTROL: the listings restricted list is found and read from a packet (no name restated here)", names.length > 0, lists.map((x) => x.f))
  const set: ReadonlySet<string> | undefined = rg.PRIVATE_TERM_FIELDS
  const missing = names.filter((n) => !set?.has(n))
  check("every restricted listings column is a private term the review withholds", !!set && missing.length === 0, { missing, packets: lists.map((x) => x.f) })
  const short = new Set([...(set ?? [])].slice(1))
  check("NEGATIVE CONTROL: a set missing one name fails the same predicate", names.some((n) => !short.has(n)))
}

async function main() {
  console.log(`compliance-gate private terms — ROOT=${ROOT}`)
  const rg = await load("lib/kernel/compliance/representation-gate.ts")
  await sectionA(rg)
  await sectionB()
  sectionC()
  await sectionD(rg)
  console.log("\nBLIND SPOTS: attestation rows keep a reviewer's attested terms (commission included) on tenant-readable compliance_events —")
  console.log("a SELECT policy (owner SQL), not code; documents.extracted_fields carries the agreement's own rate to every tenant staff seat;")
  console.log("evidence_hash binds every compared value (testable only by a reader holding all the others exactly); offer terms are not")
  console.log("private listing terms; notification rows are per recipient, and the acting user is a recipient.")
  if (fails.length) { console.log("\nFAILURES:"); for (const f of fails) console.log("  - " + f) }
  console.log(`\n RESULT: ${passed} passed, ${failed} failed`)
  console.log(failed > 0 ? "COMPLIANCE_GATE_PRIVATE_TERMS_FAIL" : "COMPLIANCE_GATE_PRIVATE_TERMS_PASS")
  process.exit(failed > 0 ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
