#!/usr/bin/env tsx
/**
 * scripts/wave158-b-guard.ts — wave 158, lane 158B. PERMITS, PCS BULLETINS AND PUBLIC STATEMENTS AS TYPED EVIDENCE (decision
 * W158-03 — owner ruling, verbatim: "permits and pcs bulletins should be a persons signals"), DRIVEN through the product's own doors:
 *   T31  a permit is a PERSON signal only on a stated link at or above the threshold, and then it means "renovated — send the
 *        property-prep guide", never "you are moving": lib/external/permit-signals.ts ingestPermitSignals (counted portal stubs),
 *        lib/intent/movement-signals.ts movementSignalFromSellerSignalRow / classifyEvidenceSignal / referEvidenceSignal /
 *        recordPermitPropertySignals / withdrawEvidenceDerivedSignals (the real publishManagerSignal and supersedeFollowOnsForPerson).
 *   T32  a PCS base bulletin is a TOPIC (the real intakeTopicIdeas), never a person — also through the public-request play
 *        (lib/acquisition-plays/public-request.ts runPublicRequestPlay, the promotion path's entry).
 *   T33  a PCS person signal comes only from the person's own disclosure — never household demographics, a job or a rank; private
 *        orders are never claimed; a protected audience is refused by THE classifier (lib/lead-governance/protected-class-signals.ts).
 *   T34  (158B follow-up) THE SOURCE-RIGHTS GATE — the rule is RIGHTS, not a platform name: lib/intent/movement-source-registry.ts
 *        sourceRightsDecision over a recorded authorization (who, when, basis) and the visibility proven logged out. Public + authorized
 *        → collected and booked; public + unauthorized / closed (even with an authorization on file) / login-gated / unknown → a typed
 *        refusal with ZERO provider calls; an agent seat or a model can never record one; a protected audience is refused by THE
 *        classifier; a revoked authorization withdraws what it produced. The agent override tunes source quality only.
 *   DESK (158B second follow-up) the tenant-admin desk that records / withdraws a source authorization
 *        (app/dashboard/settings/integrations/lead-sources/source-authorizations-panel.tsx) — the three doors DRIVEN with the session
 *        stubbed (an admin reads only its own tenant; an agent / ISA seat is refused; a never-authorizable source is refused), and the
 *        withdrawal's raw-evidence delete is tenant-pinned and counted (another tenant's withdrawal removes nothing of this one's).
 *   PC   (158B follow-up) the permit cron drives the three seams: recordPropertySignals, the withdrawal of a superseded (revoked)
 *        permit's derived signals, and the scheduled permit-trend topic.
 *   Extra canaries: false parcel match, duplicate person, stale bulletin, paper record with no identity, no marketing consent,
 *   source revoked.
 *
 * RED AT BASE: W158B_ROOT=<base tree> npx tsx scripts/wave158-b-guard.ts — every module loads from that tree; exports that did not
 * exist there are reported ABSENT and their checks fail.
 * Every negative assertion carries a positive control. Source scans read comment-stripped source (scripts/strip-comments.ts).
 * Dates are relative to the run (no calendar fixture judged against the clock). SIMULATED: no live database, no provider.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W158B_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ── module hooks: "@/x" resolves under ROOT; the portals and the Apify client are COUNTED stubs ─────────────────────────────────
const G = globalThis as any
G.__B = { socrata: 0, arcgis: 0, apify: 0, permitRows: [] as any[] }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/external/socrata-client.ts": "export async function recentPermits(){ globalThis.__B.socrata++; return { ok: true, status: 200, data: globalThis.__B.permitRows.map((r) => ({ ...r })), error: null } }",
  "lib/external/arcgis-permits.ts": "export async function recentArcgisPermits(){ globalThis.__B.arcgis++; return { ok: true, status: 200, data: [], error: null } }",
  "lib/external/apify-client.ts": "export async function scrapeFacebookGroupPosts(){ globalThis.__B.apify++; return { posts: [{ id: 'p1', authorName: 'Jane Doe', text: 'can anyone recommend a realtor', url: 'https://www.facebook.com/groups/x/posts/1' }], cost: 0.5 } }",
}
// The SESSION and the clients the server actions resolve — REPLACED (not re-exported) so a door can be driven: globalThis.__B.ctx is
// the session, globalThis.__B.svc the database. Nothing else in this guard reaches them (every other proof passes its client in).
const REPLACE: Record<string, string> = {
  "lib/identity/get-agent-context.ts": "export async function getAgentContext(){ return globalThis.__B.ctx }; export async function requireSessionAgentId(){ return { ok: false, error: 'stub' } }",
  "lib/supabase/service.ts": "export function createServiceClient(){ if (!globalThis.__B.svc) throw new Error('no stub client'); return globalThis.__B.svc }",
  "lib/supabase/server.ts": "export async function createClient(){ if (!globalThis.__B.svc) throw new Error('no stub client'); return globalThis.__B.svc }; export { createClient as createServerClient }",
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
    const rp = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rp) return { url: dataUrl(REPLACE[rp]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
// `T = any` (wave 158 integration): a module loaded by path is `any`, and without a default the type-checker infers `unknown`
// for whatever a call into it returns — every read of a result below was then a type error the runner (tsx) never reports.
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => { const w = console.warn, e = console.error, l = console.log; console.warn = () => {}; console.error = () => {}; console.log = () => {}; try { return await fn() } finally { console.warn = w; console.error = e; console.log = l } }
const fn = (m: any, name: string): boolean => typeof m?.[name] === "function"
async function guarded(label: string, body: () => Promise<void>) {
  try { await body() } catch (e) { check(`${label} — the section ran to completion (threw: ${(e as Error)?.message?.slice(0, 160)})`, false) }
}

// ── the run's clock (relative) and the tenant ───────────────────────────────────────────────────────────────────────────────
const NOW = new Date()
const DAY = 86_400_000
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY)
const iso = (d: number) => daysAgo(d).toISOString()
const B1 = "00000000-0000-4000-8000-0000000000b1"
const C_HOME = "00000000-0000-4000-8000-00000000c001", C_DUP = "00000000-0000-4000-8000-00000000c002", C_APT7 = "00000000-0000-4000-8000-00000000c007", C_APT2 = "00000000-0000-4000-8000-00000000c022"
const SOURCE_ID = "00000000-0000-4000-8000-0000000005c1"
// A ledger seam that runs the action and settles it (the real ledger's own guard is its proof) — counted.
const ledgerCalls: string[] = []
const ledger = (async (ctx: any, run: any, hooks: any) => { ledgerCalls.push(String(ctx?.action)); const r = await run(); hooks?.settle?.(r); return r }) as never

function permitDb(contacts: Array<{ id: string; address: string }>, extra: Record<string, any[]> = {}): MemClient {
  return memSupabase({ leads: [], contacts: contacts.map((c) => ({ ...c, brokerage_id: B1, deleted_at: null })), motivated_seller_signals: [], ...extra } as never, { uuidIds: true } as never)
}

// ══ T31 — PERMITS ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function t31() {
  section("T31 permits: a person signal only on a stated link ≥ threshold, and it means 'renovated', never 'moving'")
  const ps = await load("lib/external/permit-signals.ts")
  const mv = await load("lib/intent/movement-signals.ts")
  const reg = await load("lib/external/socrata-market-registry.ts")
  const austin = (reg.getMarketDatasets({ state: "TX", city: "Austin" }) as any[]).find((d) => d.kind === "permits" && !d.unavailable && d.licence)
  check("T31 fixture: the registry's Austin permit dataset is licensed and queryable (positive control for the fixture)", !!austin && !!austin.dateColumn, austin?.datasetId)
  if (!austin) return
  const covered = () => ({ state: "TX", city: "Austin", market: "TX:Austin", status: "covered", ingestible: [austin], queryable: [austin], reasons: [] })
  const territories = [{ state: "TX", city: "Austin" }]
  const sinceIso = iso(30).slice(0, 10)
  const issued = (d: number) => `${iso(d).slice(0, 10)}T00:00:00.000`

  // T31 POSITIVE — exact address, one structure → the person's row carries its stated link and its permitted use.
  check("T31 POSITIVE the link method + threshold exist (personPropertyLinkFor / PERSON_PROPERTY_LINK_THRESHOLD)", fn(ps, "personPropertyLinkFor") && typeof ps.PERSON_PROPERTY_LINK_THRESHOLD === "number", { personPropertyLinkFor: typeof ps.personPropertyLinkFor })
  G.__B.permitRows = [{ permit_number: "P-158-001", issue_date: issued(5), original_address1: "100 MAIN ST", description: "Kitchen remodel", status_current: "Issued" }]
  const db1 = permitDb([{ id: C_HOME, address: "100 Main St" }])
  G.__B.socrata = 0
  const recorded: any[] = []
  const r1 = await quiet(() => ps.ingestPermitSignals({ supabase: db1, brokerageId: B1, territories, sinceIso, coverage: covered, recordPropertySignals: async (s: any[]) => { recorded.push(...s); return { recorded: s.length, errors: [] } } }))
  const rows1 = db1.tables.motivated_seller_signals ?? []
  const d1 = rows1[0]?.signal_details ?? {}
  check("T31 POSITIVE a permit at a contact's exact single-structure address lands ONE person row (counted portal stub, 1 fetch)", G.__B.socrata === 1 && rows1.length === 1 && rows1[0].contact_id === C_HOME, { fetch: G.__B.socrata, rows: rows1.length })
  check("T31 POSITIVE …stamped person_signal with its STATED link (method, confidence ≥ threshold, low false-match risk)", d1.signal_scope === "person_signal" && d1.person_link?.method === "exact_address_single_structure" && d1.person_link?.confidence >= d1.person_link?.threshold && d1.person_link?.false_match_risk === "low", d1.person_link)
  check("T31 POSITIVE …and its permitted use is the property-prep guide (the renovation reading)", d1.permitted_use === "property_prep_guide", d1.permitted_use)
  check("T31 POSITIVE the same permit is ALSO a property signal (address fact, no person on it) handed to the property recorder", r1.propertySignals?.length === 1 && recorded.length === 1 && recorded[0].signalScope === "property_signal" && !("entityId" in recorded[0]) && r1.propertySignalsRecorded === 1, { props: r1.propertySignals?.length, recorded: recorded.length })

  // CANARY · false parcel match — the unit is dropped by the address key; the person link reads it back.
  G.__B.permitRows = [{ permit_number: "P-158-002", issue_date: issued(5), original_address1: "1234 N LAMAR BLVD APT 2", description: "Bathroom remodel", status_current: "Issued" }]
  const db2 = permitDb([{ id: C_APT7, address: "1234 N Lamar Blvd Apt 7" }])
  const r2 = await quiet(() => ps.ingestPermitSignals({ supabase: db2, brokerageId: B1, territories, sinceIso, coverage: covered }))
  check("T31 NEGATIVE (canary: false parcel match) a permit on apartment 2 never attaches to the person in apartment 7 — held below the threshold, 0 person rows", (db2.tables.motivated_seller_signals ?? []).length === 0 && r2.heldBelowLinkThreshold === 1, { rows: (db2.tables.motivated_seller_signals ?? []).length, held: r2.heldBelowLinkThreshold })
  check("T31 NEGATIVE …and it stays a PROPERTY signal (the address fact is kept, person-free)", r2.propertySignals?.length === 1 && r2.propertySignals[0].signalScope === "property_signal", r2.propertySignals)
  const db2c = permitDb([{ id: C_APT2, address: "1234 N Lamar Blvd Apt 2" }])
  await quiet(() => ps.ingestPermitSignals({ supabase: db2c, brokerageId: B1, territories, sinceIso, coverage: covered }))
  check("T31 POSITIVE CONTROL the same permit DOES attach to the person in apartment 2 (same unit — exact_address_same_unit)", (db2c.tables.motivated_seller_signals ?? []).length === 1 && db2c.tables.motivated_seller_signals[0].signal_details?.person_link?.method === "exact_address_same_unit")
  const matched = ps.matchPermitsToLeads([{ original_address1: "1234 north lamar boulevard apt 2", permit_number: "P-1", description: "Kitchen remodel" }], [{ id: "lead-a", address: "1234 N Lamar Blvd" }, { id: "lead-b", address: "1234 N Lamar Blvd" }])
  check("T31 the address join is unchanged (2 matches — scripts/external-signal-lanes-simulator.ts's contract) and each match states its link", matched.matches.length === 2 && matched.matches.every((m: any) => m.link?.method === "unit_permit_person_without_unit" && m.link.confidence < ps.PERSON_PROPERTY_LINK_THRESHOLD), matched.matches.map((m: any) => m.link))

  // (follow-up) A permit the issuing authority now publishes as withdrawn at a HELD address surfaces its id for the withdrawal.
  G.__B.permitRows = [{ permit_number: "P-158-001", issue_date: issued(5), original_address1: "100 MAIN ST", description: "Kitchen remodel", status_current: "Permit Withdrawn" }]
  const rw = await quiet(() => ps.ingestPermitSignals({ supabase: permitDb([{ id: C_HOME, address: "100 Main St" }]), brokerageId: B1, territories, sinceIso, coverage: covered }))
  check("T31 NEGATIVE (follow-up) a withdrawn permit at a held address is never a match AND its id is surfaced for the withdrawal (supersededPermitIds)", rw.signalsWritten === 0 && rw.skippedSuperseded === 1 && Array.isArray(rw.supersededPermitIds) && rw.supersededPermitIds.includes("P-158-001"), { written: rw.signalsWritten, ids: rw.supersededPermitIds })
  check("T31 POSITIVE CONTROL an Issued permit surfaces NO superseded id", Array.isArray(r1.supersededPermitIds) && r1.supersededPermitIds.length === 0, r1.supersededPermitIds)

  // CANARY · duplicate person — two records of one household at one address: the person lane files each once, the property lane once.
  G.__B.permitRows = [{ permit_number: "P-158-003", issue_date: issued(4), original_address1: "77 ELM ST", description: "Deck addition", status_current: "Issued" }]
  const db3 = permitDb([{ id: C_HOME, address: "77 Elm St" }, { id: C_DUP, address: "77 Elm St" }])
  const r3 = await quiet(() => ps.ingestPermitSignals({ supabase: db3, brokerageId: B1, territories, sinceIso, coverage: covered }))
  const r3b = await quiet(() => ps.ingestPermitSignals({ supabase: db3, brokerageId: B1, territories, sinceIso, coverage: covered }))
  check("T31 NEGATIVE (canary: duplicate person) ONE property signal for one permit even with two person records at the address", r3.propertySignals?.length === 1, r3.propertySignals?.length)
  check("T31 NEGATIVE …and a re-run files NOTHING twice (alreadyRecorded, 0 new rows)", r3b.signalsWritten === 0 && r3b.alreadyRecorded === 2 && (db3.tables.motivated_seller_signals ?? []).length === 2, { written: r3b.signalsWritten, already: r3b.alreadyRecorded })

  // The movement reading of a permit row: renovation, never a move or a sale.
  check("T31 the movement adapter exists (movementSignalFromSellerSignalRow)", fn(mv, "movementSignalFromSellerSignalRow"))
  const linkedRow = { id: "s1", contact_id: C_HOME, signal_type: "permit_activity", detected_via: "socrata", detected_at: iso(2), signal_details: { permit_id: "P-158-001", address: "100 Main St", person_link: { method: "exact_address_single_structure", confidence: 0.85, threshold: 0.85 } } }
  const m1 = mv.movementSignalFromSellerSignalRow(B1, linkedRow)
  check("T31 NEGATIVE a permit on a person is never 'you are selling': side unknown, no home_sale intent", m1.ok && m1.record.side === "unknown" && !m1.record.intents.includes("home_sale"), m1.ok ? { side: m1.record.side, intents: m1.record.intents } : m1)
  check("T31 POSITIVE …and a stated link at the threshold is a verified match on the person", m1.ok && m1.record.identity === "verified_match" && m1.record.sourceKey === "pr_permit_activity")
  const m2 = mv.movementSignalFromSellerSignalRow(B1, { ...linkedRow, id: "s2", signal_details: { permit_id: "P-OLD" } })
  check("T31 NEGATIVE a row that states no person link (pre-158) is identity none — never automated outreach", m2.ok && m2.record.identity === "none", m2.ok ? m2.record.identity : m2)
  const qlRow = mv.movementSignalFromSellerSignalRow(B1, { id: "q1", lead_id: "l1", signal_type: "preforeclosure", detected_via: "batchdata", detected_at: iso(2), signal_details: {} })
  check("T31 POSITIVE CONTROL a vendor quickList row keeps its seller reading (the permit branch is not a catch-all)", qlRow.ok && qlRow.record.side === "seller" && qlRow.record.intents.includes("home_sale"))

  // The classifier + the referral: property-prep guide to the manager that owns the send, on a declared edge; never a send.
  check("T31 the ONE classifier exists (classifyEvidenceSignal)", fn(mv, "classifyEvidenceSignal"))
  if (!fn(mv, "classifyEvidenceSignal")) return
  const link = { subject: { type: "contact", id: C_HOME }, method: "exact_address_single_structure", confidence: 0.85, threshold: 0.85 }
  const permitObs = (o: Record<string, unknown> = {}) => ({ brokerageId: B1, sourceKind: "permit_record", sourceKey: "pr_permit_activity", reference: "P-158-001", sourceAccess: "public", rights: "public_record", observedAt: iso(3), address: "100 Main St", addressKey: "100 MAIN ST", personLink: link, marketingConsent: "granted", capturedBy: "automation", ...o })
  const c1 = mv.classifyEvidenceSignal(permitObs(), NOW)
  check("T31 POSITIVE a linked permit with consent → person_signal, referred as the PROPERTY-PREP GUIDE to listing_concierge on seller_signal_education_routing, sends:false", c1.scope === "person_signal" && c1.referral?.behaviour === "property_prep_guide" && c1.referral?.manager === "listing_concierge" && c1.referral?.collabDomain === "seller_signal_education_routing" && c1.referral?.sends === false, c1)
  const MOVE_CLAIM = /\byou(?:'re| are) (?:moving|selling|relocating)\b|\bmoving soon\b|\bready to sell\b|\blist(?:ing)? your home\b/i
  check("T31 NEGATIVE the referral framing never claims a move or a sale", !MOVE_CLAIM.test(String(c1.referral?.framing ?? "")) && /property-prep guide/.test(String(c1.referral?.framing ?? "")), c1.referral?.framing)
  check("T31 POSITIVE CONTROL the move-claim finder sees a planted claim", MOVE_CLAIM.test("Looks like you are moving — want a valuation?"))
  const c2 = mv.classifyEvidenceSignal(permitObs({ marketingConsent: "not_granted" }), NOW)
  check("T31 NEGATIVE (canary: no marketing consent) a person signal is kept for the person and NO touch is referred", c2.scope === "person_signal" && c2.referral === null && c2.reasonCode === "person_signal_no_consent", c2.reasonCode)
  const c3 = mv.classifyEvidenceSignal(permitObs({ personLink: { ...link, method: "unit_permit_person_without_unit", confidence: 0.35 } }), NOW)
  check("T31 NEGATIVE a link below its threshold → property_signal, the property record only", c3.scope === "property_signal" && c3.disposition === "property_record" && c3.referral === null, c3.reasonCode)
  const c4 = mv.classifyEvidenceSignal(permitObs({ sourceKind: "paper_record", address: null, addressKey: null, personLink: null }), NOW)
  check("T31 NEGATIVE (canary: paper record with no identity) → UNKNOWN, with its reason (unknown is a valid answer)", c4.scope === null && c4.disposition === "unknown" && c4.reasonCode === "no_address_no_identity" && c4.reason.length > 10, c4)
  const c5 = mv.classifyEvidenceSignal(permitObs({ observedAt: iso(400) }), NOW)
  check("T31 NEGATIVE a permit older than the person window stays a property signal (no person)", c5.scope === "property_signal" && c5.reasonCode === "stale_for_person", c5.reasonCode)
  const c6 = mv.classifyEvidenceSignal(permitObs({ sourceRevoked: true }), NOW)
  check("T31 NEGATIVE (canary: source revoked) a revoked source is REFUSED by the classifier", c6.disposition === "refused" && c6.reasonCode === "source_revoked")
  const ENVELOPE_KEYS = ["signal_scope", "identity_confidence", "capture_method", "permitted_use", "marketing_consent", "geographic_accuracy", "observed_at", "fresh_until", "false_match_risk", "provenance", "corrective_controls"]
  check("T31 POSITIVE every placed signal carries THE typed record (scope, identity confidence, capture, permitted use, consent, geography, observed/fresh, false-match risk, provenance, corrective controls)", [c1, c2, c3].every((c) => ENVELOPE_KEYS.every((k) => c.envelope && k in c.envelope)) && c1.envelope.corrective_controls.join() === "dispute,correct,revoke_source", c1.envelope)

  const mgr = await load("lib/kernel/manager-registry.ts")
  const edge = mgr.MANAGER_COLLABORATIONS?.[c1.referral.collabDomain]
  check("T31 the referral's edge is a DECLARED collaboration naming both data_steward and the receiving manager", !!edge && edge.managers.includes("data_steward") && edge.managers.includes(c1.referral.manager), edge?.managers)
  const sigDb = memSupabase({ manager_signals: [] } as never, { uuidIds: true } as never)
  const ref = await quiet(() => mv.referEvidenceSignal(sigDb, permitObs(), c1, {}))
  const sig = (sigDb.tables.manager_signals ?? [])[0]
  check("T31 POSITIVE the real publishManagerSignal files ONE cross_manager_referral data_steward → listing_concierge with the collab domain and sends:false", ref.status === "referred" && sig?.signal_type === "cross_manager_referral" && sig?.from_manager === "data_steward" && sig?.to_manager === "listing_concierge" && sig?.payload?.collab_domain === "seller_signal_education_routing" && sig?.payload?.sends === false, { ref, sig })
  const none = await quiet(() => mv.referEvidenceSignal(sigDb, permitObs({ marketingConsent: "not_granted" }), c2, {}))
  check("T31 NEGATIVE no consent → nothing referred (no second manager_signals row)", none.status === "nothing_to_refer" && (sigDb.tables.manager_signals ?? []).length === 1, none)
  for (const r of sigDb.tables.manager_signals ?? []) r.created_at = r.created_at ?? NOW.toISOString()
  const again = await quiet(() => mv.referEvidenceSignal(sigDb, permitObs(), c1, {}))
  check("T31 NEGATIVE (follow-up) the SAME evidence → the same manager → the same person a second time is DEDUPED by raiseReferralDeduped (no second row)", again.status === "nothing_to_refer" && /renag window/.test(again.detail) && (sigDb.tables.manager_signals ?? []).length === 1, again)
  const other = await quiet(() => mv.referEvidenceSignal(sigDb, permitObs({ reference: "P-158-009" }), mv.classifyEvidenceSignal(permitObs({ reference: "P-158-009" }), NOW), {}))
  check("T31 POSITIVE CONTROL a DIFFERENT permit for the same person is not swallowed by the dedupe (a second row)", other.status === "referred" && (sigDb.tables.manager_signals ?? []).length === 2, other)
  const mvSrc = code("lib/intent/movement-signals.ts")
  const referBody = mvSrc.slice(mvSrc.indexOf("export async function referEvidenceSignal("), mvSrc.indexOf("export function permitTrendObservation("))
  check("T31 the referral goes through THE canonical raise (raiseReferralDeduped), never a bare publishManagerSignal", /raiseReferralDeduped/.test(referBody) && !/publishManagerSignal\s*\(/.test(referBody), referBody.slice(0, 120))

  // The property record on the C9 store, and the corrective controls.
  const store = memSupabase({ movement_signals: [], motivated_seller_signals: [], orchestrator_tasks: [], agent_action_ledger: [] } as never, { uuidIds: true } as never)
  const pr = await quiet(() => mv.recordPermitPropertySignals(store, B1, [{ signalScope: "property_signal", dedupeKey: `${austin.datasetId}|p:P-158-001|property`, addressKey: "100 MAIN ST", address: "100 Main St", permitId: "P-158-001", description: "Kitchen remodel", eventDate: iso(5).slice(0, 10), kind: "permits", dataset: { key: `${austin.host}/${austin.datasetId}`, label: austin.label, licenceClass: austin.licence?.class ?? null } }], { ledger }))
  const prow = (store.tables.movement_signals ?? [])[0]
  check("T31 POSITIVE the permit is recorded as a PROPERTY signal on the C9 store (subject property, no person id, envelope scope property_signal, outreach none)", pr.recorded === 1 && prow?.subject_type === "property" && prow?.contact_id === null && prow?.lead_id === null && prow?.data_rights?.signal_scope === "property_signal" && prow?.outreach === "none", { pr, prow: prow && { subject_type: prow.subject_type, scope: prow.data_rights?.signal_scope, outreach: prow.outreach } })

  // CANARY · source revoked / dispute: withdraw every derived person signal and cancel the pending touch it caused.
  const personMove = mv.movementSignalFromSellerSignalRow(B1, linkedRow)
  const recPerson = await quiet(() => mv.recordMovementSignal(store, personMove.record, { ledger, route: false }))
  store.tables.motivated_seller_signals.push({ id: "mss-1", brokerage_id: B1, contact_id: C_HOME, lead_id: null, signal_type: "permit_activity", signal_details: { permit_id: "P-158-001", dedupe_key: `${austin.datasetId}|p:P-158-001|contact:${C_HOME}` } })
  store.tables.motivated_seller_signals.push({ id: "mss-2", brokerage_id: B1, contact_id: C_DUP, lead_id: null, signal_type: "permit_activity", signal_details: { permit_id: "P-OTHER", dedupe_key: `${austin.datasetId}|p:P-OTHER|contact:${C_DUP}` } })
  const personId = recPerson.status === "recorded" ? recPerson.id : null
  const task = (tid: string, sourceId: string) => ({ id: tid, brokerage_id: B1, task_type: "next_action_follow_on", status: "pending", payload: { brokerage_id: B1, subject_type: "contact", subject_id: C_HOME, source_event: { type: "movement_signal", id: sourceId, version: 1, at: iso(1), causal_parent: null }, eligibility: { channels: ["email"] } } })
  store.tables.orchestrator_tasks.push(task("t-derived", String(personId)), task("t-unrelated", "some-other-event"))
  check("T31 fixture: the derived person record exists and two touches are pending before the withdrawal (positive control)", !!personId && store.tables.orchestrator_tasks.filter((t: any) => t.status === "pending").length === 2, recPerson)
  check("T31 the corrective control exists (withdrawEvidenceDerivedSignals)", fn(mv, "withdrawEvidenceDerivedSignals"))
  if (!fn(mv, "withdrawEvidenceDerivedSignals")) return
  const w = await quiet(() => mv.withdrawEvidenceDerivedSignals(store, { brokerageId: B1, evidenceRef: "P-158-001", control: "revoke_source", reason: "the permit office withdrew the dataset's license", actor: { type: "manager", managerKey: "data_steward" }, now: NOW }, { ledger }))
  const personRow = store.tables.movement_signals.find((r: any) => r.id === personId)
  check("T31 NEGATIVE (canary: source revoked) the derived person signal is WITHDRAWN (outcome opted_out, the evidence names the control)", w.movementWithdrawn === 1 && personRow?.outcome === "opted_out" && personRow?.outcome_evidence?.control === "revoke_source", { w, outcome: personRow?.outcome })
  check("T31 POSITIVE a record the dataset ceiling capped to unknown keeps its PROVENANCE in the envelope (confidence capped, origin kept)", personRow?.evidence?.confidence !== "verified" ? /^permit_record:P-158-001$/.test(String(personRow?.data_rights?.envelope?.provenance?.reference)) : String(personRow?.evidence?.reference?.id) === "P-158-001", { confidence: personRow?.evidence?.confidence, provenance: personRow?.data_rights?.envelope?.provenance?.reference })
  check("T31 NEGATIVE …its person attachment is removed (counted delete) and the unrelated attachment stays", w.sellerSignalsRemoved === 1 && !store.tables.motivated_seller_signals.some((r: any) => r.id === "mss-1") && store.tables.motivated_seller_signals.some((r: any) => r.id === "mss-2"), w)
  const tasks = Object.fromEntries(store.tables.orchestrator_tasks.map((t: any) => [t.id, t.status]))
  check("T31 NEGATIVE …the pending touch it caused is CANCELLED, and the unrelated touch for the same person is left pending (positive control)", tasks["t-derived"] === "cancelled" && tasks["t-unrelated"] === "pending" && w.touchesCancelled === 1, tasks)
  check("T31 POSITIVE …the property record is untouched (an address fact is not withdrawn because a person link was wrong)", store.tables.movement_signals.find((r: any) => r.subject_type === "property")?.outcome == null)
  check("T31 POSITIVE …and the correction is ledgered (intent.movement_signal.withdraw)", ledgerCalls.includes("intent.movement_signal.withdraw"), ledgerCalls)
  const fa = await load("lib/ai-isa/followup-arbiter.ts")
  const blindDb = memSupabase({ orchestrator_tasks: [task("t-x", "e1")] } as never, { uuidIds: true } as never)
  const noRefs = await quiet(() => fa.supersedeFollowOnsForPerson(blindDb, { brokerageId: B1, subject: { type: "contact", id: C_HOME }, reason: "evidence_withdrawn", evidenceIds: [], now: NOW }))
  check("T31 NEGATIVE a withdrawal that names no evidence cancels NOTHING (fail closed — never every touch for the person)", noRefs.cancelled === 0 && blindDb.tables.orchestrator_tasks[0].status === "pending" && noRefs.errors.length === 1, noRefs)
}

// ══ T32 — PCS BULLETINS ARE TOPICS ═════════════════════════════════════════════════════════════════════════════════════════
const BULLETIN = "Our PCS season is here! All incoming personnel should contact the installation housing office before signing a lease. Email housing.office@example.com with questions about on-base housing."
const MIL_POST = "We PCS to Pensacola in June and are looking to buy a house near the base. Reach me at navy.family@example.com."
async function t32() {
  section("T32 a PCS base bulletin is a TOPIC (local relocation explainer), never a person")
  const st = await load("lib/acquisition-plays/public-statement.ts")
  const mv = await load("lib/intent/movement-signals.ts")
  const b = st.readPublicStatement(BULLETIN)
  check("T32 NEGATIVE an institution's bulletin ('Our PCS season… all incoming personnel… installation housing office') is NOT a first-person need", b.firstPerson === false && b.statesHousingNeed === false && b.institutionalVoice === true, b)
  const p = st.readPublicStatement(MIL_POST)
  check("T32 POSITIVE CONTROL a service member's own words ('We PCS to Pensacola in June…') still read as a first-person military move", p.firstPerson === true && p.statesHousingNeed === true && p.needKinds.includes("military_move"), p.needKinds)
  if (!fn(mv, "classifyEvidenceSignal")) { check("T32 the ONE classifier exists (classifyEvidenceSignal)", false); return }
  const bObs = (o: Record<string, unknown> = {}) => ({ brokerageId: B1, sourceKind: "base_bulletin", reference: "https://www.example.mil/news/pcs-season", sourceUrl: "https://www.example.mil/news/pcs-season", sourceAccess: "public", rights: "public_read", text: BULLETIN, observedAt: iso(2), publishedAt: iso(3), area: "Pensacola", territoryKey: "city:pensacola", marketingConsent: "not_applicable", capturedBy: "automation", ...o })
  const c = mv.classifyEvidenceSignal(bObs(), NOW)
  check("T32 POSITIVE a bulletin → market_or_topic_signal, topic pool, a local relocation explainer referred to campaign_orchestrator through the topic intake", c.scope === "market_or_topic_signal" && c.disposition === "topic_pool" && c.referral?.behaviour === "relocation_explainer" && c.referral?.manager === "campaign_orchestrator" && c.referral?.via === "topic_intake", c)
  const cl = mv.classifyEvidenceSignal(bObs({ personLink: { subject: { type: "contact", id: C_HOME }, method: "household_military_flag", confidence: 0.99, threshold: 0.85 } }), NOW)
  check("T32 NEGATIVE even with a 'person link' offered (a household flag), a bulletin is NEVER a person signal", cl.scope === "market_or_topic_signal" && cl.reasonCode === "bulletin_never_a_person", cl.reasonCode)
  const stale = mv.classifyEvidenceSignal(bObs({ observedAt: iso(120), publishedAt: iso(120) }), NOW)
  check("T32 NEGATIVE (canary: stale bulletin) a 120-day-old bulletin is UNKNOWN with its reason — not a current topic", stale.disposition === "unknown" && stale.reasonCode === "stale_bulletin" && stale.referral === null, stale.reasonCode)
  check("T32 POSITIVE CONTROL the same bulletin fresh IS a topic (the stale refusal is the age, not the text)", c.disposition === "topic_pool")

  // The topic lands through THE one intake (the real intakeTopicIdeas), carrying no person.
  const ti = await load("lib/content-intel/topic-intake.ts")
  const tdb = memSupabase({ content_topic_bank: [], content_topic_sources: [{ id: SOURCE_ID, brokerage_id: B1, source_type: "manual", is_active: true, source_config: { system_writer: "topic_intake" } }] } as never, { uuidIds: true } as never)
  const filed = await quiet(() => mv.referEvidenceSignal(tdb, bObs(), c, { intakeTopics: ti.intakeTopicIdeas, topicSourceId: SOURCE_ID, now: NOW }))
  const topic = (tdb.tables.content_topic_bank ?? [])[0]
  check("T32 POSITIVE the explainer topic is filed through the real intakeTopicIdeas (one content_topic_bank row)", filed.status === "topic_filed" && !!topic, filed)
  const topicText = JSON.stringify({ t: topic?.topic_title, a: topic?.value_angle })
  check("T32 NEGATIVE the stored topic carries no person: no email, no name, no rank, no orders", !/@|housing\.office|personnel should|orders|\bE-\d\b/i.test(topicText), topicText)
  check("T32 POSITIVE CONTROL the person-data finder sees the bulletin's own email", /@/.test(BULLETIN))
  const noIntake = await quiet(() => mv.referEvidenceSignal(tdb, bObs(), c, {}))
  check("T32 NEGATIVE no topic intake passed → nothing filed, said (fail closed)", noIntake.status === "refused" && (tdb.tables.content_topic_bank ?? []).length === 1, noIntake)

  // Through the promotion path's own entry: a bulletin reposted on a public forum, with an office email, is never a person.
  const pr = await load("lib/acquisition-plays/public-request.ts")
  const market = { id: "00000000-0000-4000-8000-00000000a001", brokerage_id: B1, name: "Pensacola", city: "Pensacola", state: "FL", zip_codes: ["32501"], counties: ["Escambia"], agent_id: null }
  const page = (o: Record<string, unknown>) => ({ id: `r-${o.id}`, url: null, title: null, text: null, author: null, publishedDate: null, highlights: null, summary: null, score: 0.8, extracted: null, publisher: null, ...o })
  const run = async (results: unknown[]) => {
    const ingested: any[] = []
    await quiet(() => pr.runPublicRequestPlay({ from: () => ({}) } as never, { market, hunt: null, results, now: NOW }, {
      ingest: async (p: any) => { ingested.push(...p.records); return { inserted: p.records.length, replayed: 0, skipped_territory: 0, skipped_stale: 0, skipped_refused: 0, rawIds: [] } },
      findContact: async () => ({ contactId: null, error: null }),
      loadKnown: async () => ({ sourceRecordIds: new Set(), personKeys: new Set(), propertyKeys: new Set(), priorProviderResults: new Map(), scope: { brokerageId: B1, includesPlatformPool: false } }),
    } as never))
    return ingested.filter((r) => r?.envelope?.subjectKind === "person")
  }
  const bulletinPersons = await run([page({ id: "b1", url: "https://www.reddit.com/r/Pensacola/comments/b1/pcs_season/", title: "PCS season housing notice", publishedDate: iso(2), text: BULLETIN, highlights: [BULLETIN.split("!")[0] + "!"] })])
  check("T32 NEGATIVE through runPublicRequestPlay: the reposted bulletin (with an office email) files ZERO person Raw Leads", bulletinPersons.length === 0, bulletinPersons.map((r) => r.sourceUrl))
  const milPersons = await run([page({ id: "m1", url: "https://www.reddit.com/r/navy/comments/m1/pcs/", title: "PCS to Pensacola", publishedDate: iso(2), text: MIL_POST, highlights: ["We PCS to Pensacola in June and are looking to buy a house near the base."] })])
  check("T32 POSITIVE CONTROL the same play files the service member's OWN statement as ONE person (scripts/online-hunting-guard.ts's case)", milPersons.length === 1, milPersons.length)
  const ev = JSON.stringify(milPersons[0]?.envelope?.evidence ?? {})
  const ORDERS = /"(orders|pcs_orders|duty_station|report_date|reporting_date|rank)"\s*:/
  check("T33 NEGATIVE the person record claims NO orders, duty station, report date or rank (private orders are never stored or inferred)", !ORDERS.test(ev) && /volunteered move only/.test(ev), ev.slice(0, 300))
  check("T33 POSITIVE CONTROL the orders-claim probe sees a planted claim", ORDERS.test(JSON.stringify({ duty_station: "NAS Pensacola" })))
}

// ══ T33 — FIRST-PERSON DISCLOSURE ONLY ═════════════════════════════════════════════════════════════════════════════════════
async function t33() {
  section("T33 a PCS person signal comes only from the person's own disclosure — never demographics, a job or a rank")
  const st = await load("lib/acquisition-plays/public-statement.ts")
  const mv = await load("lib/intent/movement-signals.ts")
  const demo = [
    "My husband is in the Navy and we love our neighborhood.",
    "We are a military family stationed at Eglin.",
    "I'm an E-6 at NAS Pensacola and my wife is in the Air Force.",
  ]
  for (const t of demo) {
    const r = st.readPublicStatement(t)
    check(`T33 NEGATIVE household demographics / job / rank is not a move: "${t.slice(0, 48)}…" → no military_move, no need`, !r.needKinds.includes("military_move") && r.statesHousingNeed === false, r.needKinds)
  }
  const own = ["We PCS to Pensacola in June and are looking to buy a house near the base.", "I'm getting stationed at Eglin next spring and need to sell my house in Norfolk.", "We are PCSing to Pensacola this summer."]
  for (const t of own) check(`T33 POSITIVE CONTROL the person's own move still reads: "${t.slice(0, 48)}…"`, st.readPublicStatement(t).needKinds.includes("military_move"))
  if (!fn(mv, "classifyEvidenceSignal")) { check("T33 the ONE classifier exists (classifyEvidenceSignal)", false); return }
  const post = (o: Record<string, unknown> = {}) => ({ brokerageId: B1, sourceKind: "public_post", reference: "https://www.reddit.com/r/navy/comments/m1/pcs/", sourceUrl: "https://www.reddit.com/r/navy/comments/m1/pcs/", sourceAccess: "public", rights: "public_read", text: own[0], observedAt: iso(1), publishedAt: iso(2), author: { handle: "u/navyfam" }, marketingConsent: "unknown", capturedBy: "automation", ...o })
  const q = mv.classifyEvidenceSignal(post(), NOW)
  check("T33 POSITIVE a first-person statement with exact attribution (quote, source, timestamp, author) → person_signal on the PROMOTION PATH (never straight to a contact)", q.scope === "person_signal" && q.disposition === "promotion_path" && q.referral?.via === "promotion_path" && q.referral?.manager === "ai_isa" && !!q.envelope?.provenance?.quote, q)
  const d = mv.classifyEvidenceSignal(post({ text: demo[0] }), NOW)
  check("T33 NEGATIVE a demographics-only post stays RawData (no person signal)", d.scope === null && d.disposition === "raw_data_hold", d.reasonCode)
  const na = mv.classifyEvidenceSignal(post({ author: null }), NOW)
  check("T33 NEGATIVE the same words without the author's identity → RawData (attribution incomplete)", na.disposition === "raw_data_hold" && na.reasonCode === "attribution_incomplete", na.reasonCode)
  const old = mv.classifyEvidenceSignal(post({ observedAt: iso(140), publishedAt: iso(140) }), NOW)
  check("T33 NEGATIVE a 140-day-old statement → RawData (stale)", old.disposition === "raw_data_hold" && old.reasonCode === "stale_statement", old.reasonCode)
  const portal = mv.classifyEvidenceSignal(post({ sourceKind: "portal_message", sourceAccess: "first_party", rights: "first_party", author: null, sourceUrl: null, personLink: { subject: { type: "contact", id: C_HOME }, method: "the person's own portal session", confidence: 1, threshold: 0.85 } }), NOW)
  check("T33 POSITIVE the person's own portal words (a contact the tenant holds) → person_existing, referred to ai_isa on a declared edge", portal.disposition === "person_existing" && portal.referral?.manager === "ai_isa" && portal.referral?.collabDomain === "public_records_seller_signals", portal)
  const q2 = mv.classifyEvidenceSignal(post({ text: "Anyone know which neighborhoods are good for a PCS move near NAS Pensacola?", author: null }), NOW)
  check("T33 POSITIVE a public PCS question with no first-person need → the local relocation explainer (topic), never a lead", q2.scope === "market_or_topic_signal" && q2.referral?.behaviour === "relocation_explainer", q2.reasonCode)
  // No protected-class audience — THE classifier, reused and not weakened.
  const pc = await load("lib/lead-governance/protected-class-signals.ts")
  const aud1 = mv.classifyEvidenceSignal(post({ audience: { tags: ["military-families"] } }), NOW)
  const aud2 = mv.classifyEvidenceSignal(post({ audience: { groups: ["Pensacola Moms"] } }), NOW)
  check("T33 NEGATIVE an audience selected by a protected class ('military-families') is REFUSED by the classifier", aud1.disposition === "refused" && aud1.reasonCode === "protected_class_audience", aud1.reason)
  check("T33 NEGATIVE …and by a familial-status proxy ('Pensacola Moms')", aud2.disposition === "refused" && aud2.reasonCode === "protected_class_audience", aud2.reason)
  check("T33 POSITIVE CONTROL a neutral audience ('first-time-buyers') is not refused — THE classifier is unchanged, not widened into a blanket", pc.protectedClassSegmentationIn({ tags: ["first-time-buyers"] }).length === 0 && pc.protectedClassSegmentationIn({ tags: ["military-families"] }).length > 0)
}

// ══ T34 — THE SOURCE-RIGHTS GATE (158B follow-up) · THE AGENT OVERRIDE ═══════════════════════════════════════════════════
const AUTH_ID = "00000000-0000-4000-8000-0000000a0001"
const GROUP = "https://www.facebook.com/groups/pensacolahomes"
const authFor = (o: Record<string, unknown> = {}) => ({ id: AUTH_ID, sourceKey: "facebook_group", scope: "facebook.com/groups/pensacolahomes", basis: "group_admin_written_permission", reference: "admin email of 2026-11-30, filed", visibility: "public_logged_out", visibilityCheckedAt: iso(2), audienceLabel: "Pensacola Homes For Sale", recordedBy: { userId: "u-admin", seat: "broker", via: "session" }, recordedAt: iso(2), revokedAt: null, ...o })
async function t34() {
  section("T34 the source-rights gate: RIGHTS, not a platform name (zero provider calls on every refusal)")
  const rg = await load("lib/intent/movement-source-registry.ts")
  const ss = await load("lib/lead-pipeline/social-sourcer.ts")
  const mv = await load("lib/intent/movement-signals.ts")
  const market = { city: "Pensacola", state: "FL" }
  check("T34 the ONE typed decision exists (sourceRightsDecision / sourceAuthorizationProblem / SOURCE_AUTHORIZATION_REQUIRED)", fn(rg, "sourceRightsDecision") && fn(rg, "sourceAuthorizationProblem") && !!rg.SOURCE_AUTHORIZATION_REQUIRED)
  // No early return: at a tree without the gate every control below runs against what IS there (and goes red on its own terms).
  const dec = (x: any): any => fn(rg, "sourceRightsDecision") ? rg.sourceRightsDecision(x) : { allowed: undefined, code: "ABSENT" }
  const prob = (i: any, actor: any, now: Date): any => fn(rg, "sourceAuthorizationProblem") ? rg.sourceAuthorizationProblem(i, actor, now) : undefined
  const PROOF_DAYS = typeof rg.SOURCE_VISIBILITY_PROOF_DAYS === "number" ? rg.SOURCE_VISIBILITY_PROOF_DAYS : 30
  const fbRun = async (rights: any) => { G.__B.apify = 0; const r = await quiet(() => ss.sourceFacebook(GROUP, ["moving"], market, rights)); return { r, calls: G.__B.apify } }

  // 1 · public + authorized → collected (one provider call), stamped, costed for the caller to book.
  const ok = await fbRun({ authorizations: [authFor()], now: NOW })
  check("T34 POSITIVE public (proven logged out) + authorized → collected: ONE provider call, records stamped with the authorization, a cost to book", ok.calls === 1 && !ok.r?.refused && ok.r?.records?.length > 0 && ok.r.records.every((x: any) => x.rawPayload?.source_authorization_id === AUTH_ID) && ok.r.cost > 0 && ok.r.authorizationId === AUTH_ID, { calls: ok.calls, refused: ok.r?.refused, n: ok.r?.records?.length, cost: ok.r?.cost })
  const action = code("app/actions/scrape-social-media.ts")
  const fbLoop = action.slice(action.indexOf("sourceFacebook("), action.indexOf("sourceFacebook(") + 6000)
  check("T34 POSITIVE …and the admin action BOOKS the allowed read (bookScrapeRemainder, usage 'facebook_group_scrape') after the gate", action.includes("sourceFacebook(") && /bookScrapeRemainder\(/.test(fbLoop) && /facebook_group_scrape/.test(fbLoop))
  // 2 · public + NOT authorized → refused, zero calls.
  const none = await fbRun({ authorizations: [], now: NOW })
  check("T34 NEGATIVE public + NO authorization → refused no_authorization_recorded, 0 records, 0 cost, ZERO provider calls, PENDING OWNER said", none.r?.refused === "no_authorization_recorded" && none.r.records.length === 0 && none.r.cost === 0 && none.calls === 0 && /^PENDING OWNER/.test(String(none.r.ownerMustRecord)), { refused: none.r?.refused, calls: none.calls })
  const noRights = await fbRun(undefined)
  check("T34 NEGATIVE a caller that passes NO rights at all is refused the same way (fail closed), ZERO calls", noRights.r?.refused === "no_authorization_recorded" && noRights.calls === 0, { refused: noRights.r?.refused, calls: noRights.calls })
  // 3 · closed with an authorization on file → STILL refused.
  const closed = await fbRun({ authorizations: [authFor({ visibility: "closed_or_private" })], now: NOW })
  check("T34 NEGATIVE a CLOSED group with an authorization on file is STILL refused (visibility_closed_or_private), ZERO calls", closed.r?.refused === "visibility_closed_or_private" && closed.calls === 0, { refused: closed.r?.refused, calls: closed.calls })
  const capturedClosed = await fbRun({ authorizations: [authFor()], visibility: "closed_or_private", now: NOW })
  check("T34 NEGATIVE …and a capture that PROVES the group closed overrides a public record on file (refused, ZERO calls)", capturedClosed.r?.refused === "visibility_closed_or_private" && capturedClosed.calls === 0, capturedClosed.r?.refused)
  // 4 · login-gated → refused.
  const gated = await fbRun({ authorizations: [authFor({ visibility: "login_gated" })], now: NOW })
  check("T34 NEGATIVE login-gated → refused visibility_login_gated, ZERO calls", gated.r?.refused === "visibility_login_gated" && gated.calls === 0, { refused: gated.r?.refused, calls: gated.calls })
  // 5 · unknown visibility (a stale proof) → refused.
  const stale = await fbRun({ authorizations: [authFor({ visibilityCheckedAt: iso(PROOF_DAYS + 15) })], now: NOW })
  check("T34 NEGATIVE unknown visibility (the logged-out proof is older than the proof window) → refused visibility_unknown, ZERO calls", stale.r?.refused === "visibility_unknown" && stale.calls === 0, { refused: stale.r?.refused, calls: stale.calls })
  const unk = dec({ sourceKey: "facebook_group", target: GROUP, authorizations: [authFor({ visibility: "unknown" })], now: NOW })
  check("T34 NEGATIVE an authorization recorded with visibility unknown → refused visibility_unknown", unk.allowed === false && unk.code === "visibility_unknown", unk)
  // 7 · a protected-class audience → refused by THE classifier.
  const prot = await fbRun({ authorizations: [authFor({ audienceLabel: "Pensacola Moms" })], now: NOW })
  check("T34 NEGATIVE a protected-class audience ('Pensacola Moms') → refused protected_class_audience by THE classifier, ZERO calls", prot.r?.refused === "protected_class_audience" && prot.calls === 0, { refused: prot.r?.refused, calls: prot.calls })
  const protUrl = dec({ sourceKey: "facebook_group", target: "https://www.facebook.com/groups/pensacola-moms", authorizations: [authFor({ scope: "facebook.com/groups/pensacola-moms" })], now: NOW })
  check("T34 NEGATIVE …and a group whose ADDRESS selects a familial-status audience is refused the same way (the decision reads the address too)", protUrl.allowed === false && protUrl.code === "protected_class_audience", protUrl)
  // An authorization covers ITS group only.
  const otherGroup = dec({ sourceKey: "facebook_group", target: "https://www.facebook.com/groups/someothergroup", authorizations: [authFor()], now: NOW })
  check("T34 NEGATIVE an authorization for one group does not cover another (no_authorization_recorded)", otherGroup.allowed === false && otherGroup.code === "no_authorization_recorded", otherGroup)
  // The recommend-realtor lane passes the same gate, per group.
  G.__B.apify = 0
  const rr = await quiet(() => ss.sourceFacebookRecommendRealtor(["https://www.facebook.com/groups/pensacolabuysell"], market, { authorizations: [], now: NOW }))
  check("T34 NEGATIVE the 'recommend a realtor' lane, unauthorized → refused per group, 0 records, ZERO calls", Array.isArray(rr?.refused) && rr.refused[0]?.code === "no_authorization_recorded" && rr.records.length === 0 && G.__B.apify === 0, { refused: rr?.refused, calls: G.__B.apify })
  const empty = await quiet(() => ss.sourceFacebookRecommendRealtor([], market))
  check("T34 POSITIVE CONTROL no groups → 0 records, 0 cost (scripts/scraper-simulator.ts's contract holds)", empty.records.length === 0 && empty.cost === 0)
  // Nextdoor: the SAME rule, not special-cased by name.
  const ND = "https://nextdoor.com/neighborhood/eastpensacola/"
  const nd0 = dec({ sourceKey: "nextdoor_intent", target: ND, authorizations: [], now: NOW })
  const nd1 = dec({ sourceKey: "nextdoor_intent", target: ND, authorizations: [authFor({ sourceKey: "nextdoor_intent", scope: "nextdoor.com/neighborhood/eastpensacola" })], now: NOW })
  const ndG = dec({ sourceKey: "nextdoor_intent", target: ND, authorizations: [authFor({ sourceKey: "nextdoor_intent", scope: "nextdoor.com/neighborhood/eastpensacola", visibility: "login_gated" })], now: NOW })
  check("T34 Nextdoor follows the SAME rule: unauthorized → refused; a public, authorized scope → allowed by the gate; login-gated → refused (no name special case)", nd0.allowed === false && nd0.code === "no_authorization_recorded" && nd1.allowed === true && ndG.allowed === false && ndG.code === "visibility_login_gated", { nd0: nd0.code, nd1: nd1.allowed, ndG: ndG.code })
  const regSrc = code("lib/intent/movement-source-registry.ts")
  const decisionBody = regSrc.slice(regSrc.indexOf("export function sourceRightsDecision("), regSrc.indexOf("export function sourceAuthorizationProblem("))
  check("T34 NEGATIVE the decision holds no platform-name refusal (no 'nextdoor' / 'facebook' literal in its body)", decisionBody.length > 100 && !/nextdoor|facebook/i.test(decisionBody), decisionBody.length)
  const sp = await load("lib/providers/scrape-checkpoint.ts")
  const agreements = sp.SCRAPE_TARGET_AGREEMENTS ?? {}
  check("T34 …the scrape checkpoint's transport terms still apply AFTER the gate (no Nextdoor agreement recorded — zero fetches there)", !("nextdoor.com" in agreements), Object.keys(agreements))
  const cron = code("app/api/cron/lead-scraping/route.ts")
  const ndAt = cron.indexOf('sourceKey: "nextdoor_intent"'), ndCall = cron.indexOf("ndRights.allowed) {")
  check("T34 the lead-scraping cron gates Nextdoor through the decision before its call, and builds no GUESSED Facebook group URL", ndAt > 0 && ndCall > ndAt && !/groups\/\$\{market\.city/.test(cron) && /sourceFacebook\([^)]*authorizations/.test(cron) && /sourceFacebookRecommendRealtor\([^)]*authorizations/.test(cron), { ndAt, ndCall })
  // The registry row's status is what the gate decides with nothing on file.
  const rows = (rg.MOVEMENT_SIGNAL_SOURCES ?? []) as any[]
  const gatedRows = Object.values(rg.SOURCE_AUTHORIZATION_REQUIRED ?? {}).map((r: any) => r.registryKey).filter(Boolean)
  check("T34 CONSISTENCY every registry row behind the gate is NOT 'live' (with no authorization on file the gate refuses, so 'live' would lie)", gatedRows.length >= 2 && gatedRows.every((k: string) => { const row = rows.find((x) => x.key === k); return !!row && row.status !== "live" }), gatedRows.map((k: string) => [k, rows.find((x) => x.key === k)?.status]))
  // Sourcer: every provider call sits behind the decision in the same function.
  const sourcer = code("lib/lead-pipeline/social-sourcer.ts")
  const CALL = /\bscrapeFacebookGroupPosts\s*\(/g
  const callIdx = [...sourcer.matchAll(CALL)].map((m) => m.index ?? 0)
  const gatedCall = (i: number) => { const fnStart = sourcer.lastIndexOf("export async function", i); const dec = sourcer.lastIndexOf("sourceRightsDecision(", i); return dec > fnStart }
  check("T34 every Facebook-group provider call in the sourcer sits AFTER sourceRightsDecision in its own function", callIdx.length >= 2 && callIdx.every(gatedCall), callIdx.length)
  check("T34 POSITIVE CONTROL the call finder sees a planted call (and ignores the same words in a comment)", /\bscrapeFacebookGroupPosts\s*\(/.test("await scrapeFacebookGroupPosts({ groupUrl })") && !/\bscrapeFacebookGroupPosts\s*\(/.test(stripComments("// scrapeFacebookGroupPosts({ groupUrl })\nconst x = 1")))
  check("T34 NEGATIVE the admin action calls no provider directly and holds no '{city} Moms' template", !/\bscrapeFacebookGroupPosts\s*\(/.test(action) && !/\{city\}\s*Moms/.test(action))
  if (fn(mv, "classifyEvidenceSignal")) {
    const g = mv.classifyEvidenceSignal({ brokerageId: B1, sourceKind: "group_post", reference: "https://www.facebook.com/groups/x/posts/1", sourceAccess: "closed_group", rights: "public_read", text: "We are selling our house next month, recommend a realtor?", observedAt: iso(1), marketingConsent: "unknown", capturedBy: "automation" }, NOW)
    check("T34 NEGATIVE the classifier still refuses closed-group content before reading a word of it (even a first-person need)", g.disposition === "refused" && g.reasonCode === "closed_or_login_gated_group" && g.statement === null, g.reasonCode)
  } else check("T34 the ONE classifier exists (classifyEvidenceSignal)", false)

  section("T34 who may record an authorization: the tenant roster or platform staff, from the SESSION — never an agent seat or a model")
  const input = { sourceKey: "facebook_group", scope: "facebook.com/groups/pensacolahomes", basis: "group_admin_written_permission", reference: "admin email of 2026-11-30", visibility: "public_logged_out", visibilityCheckedAt: iso(1), audienceLabel: "Pensacola Homes For Sale" }
  const admin = { kind: "session_user", userId: "u-admin", seat: "broker", tenantAdmin: true, platformStaff: false }
  check("T34 POSITIVE CONTROL a tenant admin from the session may record a complete authorization", prob(input, admin, NOW) === null, prob(input, admin, NOW))
  check("T34 POSITIVE CONTROL platform staff from the session may record one", prob(input, { ...admin, seat: "agent", tenantAdmin: false, platformStaff: true }, NOW) === null)
  const rejected = ["agent_seat", "model", "cron", "manager"].map((k) => [k, prob(input, { kind: k }, NOW)])
  check("T34 NEGATIVE an agent seat, a model, a cron and a manager are each REJECTED as recorders", rejected.every(([, p]) => typeof p === "string" && (p as string).length > 5), rejected)
  check("T34 NEGATIVE a session user who is an AGENT (not the roster, not staff) is rejected", typeof prob(input, { ...admin, seat: "agent", tenantAdmin: false }, NOW) === "string")
  check("T34 NEGATIVE an authorization recorded for a CLOSED group is refused at the door", typeof prob({ ...input, visibility: "closed_or_private" }, admin, NOW) === "string")
  check("T34 NEGATIVE an authorization without the community's TITLE is refused (a slug like 'pensacolamoms' is unreadable to the classifier, so the name is part of the record)", typeof prob({ ...input, audienceLabel: null }, admin, NOW) === "string")
  check("T34 NEGATIVE an authorization without a basis or reference is refused", typeof prob({ ...input, basis: "" }, admin, NOW) === "string" && typeof prob({ ...input, reference: "" }, admin, NOW) === "string")
  if (fn(mv, "recordSourceAuthorization")) {
    let merged = 0
    const merge = async (_svc: any, _b: string, patch: any) => { merged++; patch({}); return { ok: true } }
    const byModel = await quiet(() => mv.recordSourceAuthorization({} as never, { brokerageId: B1, actor: { kind: "model" }, input, now: NOW }, { ledger, merge }))
    check("T34 NEGATIVE recordSourceAuthorization with a MODEL actor → refused and NOTHING written (0 merges)", byModel.status === "refused" && merged === 0, byModel)
    const byAdmin = await quiet(() => mv.recordSourceAuthorization({} as never, { brokerageId: B1, actor: admin, input, now: NOW }, { ledger, merge }))
    check("T34 POSITIVE …and with the tenant admin → recorded through the ONE settings writer (1 merge) and ledgered", byAdmin.status === "recorded" && merged === 1 && byAdmin.authorization?.recordedBy?.via === "session" && ledgerCalls.includes("intent.source_authorization.record"), byAdmin)
  } else check("T34 the recorder exists (recordSourceAuthorization)", false)
  if (fn(mv, "sourceAuthorizationStates")) {
    const st0 = mv.sourceAuthorizationStates([], NOW)
    const st1 = mv.sourceAuthorizationStates([authFor()], NOW)
    check("T34 the desk prints PENDING OWNER for every authorizable source until one is recorded (then AUTHORIZED), and NOT AUTHORIZABLE for a manual-only one (second follow-up)", st0.length >= 3 && st0.every((x: any) => x.state === "PENDING OWNER" || (x.state === "NOT AUTHORIZABLE" && !!x.neverReason)) && st0.some((x: any) => x.state === "PENDING OWNER") && st0.find((x: any) => x.sourceKey === "nextdoor_intent")?.state === "NOT AUTHORIZABLE" && st1.find((x: any) => x.sourceKey === "facebook_group")?.state === "AUTHORIZED", st0.map((x: any) => [x.sourceKey, x.state]))
  } else check("T34 the desk states exist (sourceAuthorizationStates)", false)

  section("T34 a REVOKED authorization withdraws what the source produced (the existing withdrawal path)")
  if (fn(mv, "revokeSourceAuthorization")) {
    let settings: any = { source_authorizations: [authFor()] }
    const merge = async (_svc: any, _b: string, patch: any) => { settings = { ...settings, ...patch(settings) }; return { ok: true } }
    const rdb = memSupabase({ raw_scraped_leads: [
      { id: "00000000-0000-4000-8000-0000000ra001", brokerage_id: B1, lead_id: null, raw_data: { source_authorization_id: AUTH_ID } },
      { id: "00000000-0000-4000-8000-0000000ra002", brokerage_id: B1, lead_id: "00000000-0000-4000-8000-0000000le001", raw_data: { source_authorization_id: AUTH_ID } },
      { id: "00000000-0000-4000-8000-0000000ra003", brokerage_id: B1, lead_id: null, raw_data: { source_authorization_id: "someone-else" } },
    ], movement_signals: [], motivated_seller_signals: [], orchestrator_tasks: [] } as never, { uuidIds: true } as never)
    const byAgent = await quiet(() => mv.revokeSourceAuthorization(rdb, { brokerageId: B1, actor: { kind: "agent_seat" }, authorizationId: AUTH_ID, reason: "admin withdrew permission" }, { ledger, merge }))
    check("T34 NEGATIVE an agent seat cannot revoke (refused, nothing removed)", byAgent.status === "refused" && rdb.tables.raw_scraped_leads.length === 3, byAgent)
    const rv = await quiet(() => mv.revokeSourceAuthorization(rdb, { brokerageId: B1, actor: admin, authorizationId: AUTH_ID, reason: "the group admin withdrew permission", now: NOW }, { ledger, merge }))
    const ids = rdb.tables.raw_scraped_leads.map((r: any) => r.id.slice(-4))
    check("T34 NEGATIVE revoked → the UNPROMOTED RawData it produced is removed (counted), the promoted one is counted not deleted, another source's row stays", rv.status === "revoked" && rv.withdrawal.rawDataRemoved === 1 && rv.withdrawal.promotedNotWithdrawn === 1 && ids.join() === "a002,a003", { rv, ids })
    check("T34 POSITIVE …the authorization is marked revoked IN PLACE (the record of what was permitted stays) and the gate now refuses authorization_revoked", settings.source_authorizations.length === 1 && !!settings.source_authorizations[0].revokedAt && dec({ sourceKey: "facebook_group", target: GROUP, authorizations: settings.source_authorizations, now: NOW }).code === "authorization_revoked", settings.source_authorizations[0])
  } else check("T34 the revocation exists (revokeSourceAuthorization)", false)

  section("T34 the agent override adjusts SOURCE-QUALITY scoring only — never a person profile")
  check("T34 the override rule exists (sourceQualityOverrideProblem / sourceQualityOverrideEvidence)", fn(mv, "sourceQualityOverrideProblem") && fn(mv, "sourceQualityOverrideEvidence"))
  if (!fn(mv, "sourceQualityOverrideProblem")) return
  check("T34 NEGATIVE an override with no reason is refused", mv.sourceQualityOverrideProblem("") !== null && mv.sourceQualityOverrideProblem("  ") !== null)
  check("T34 POSITIVE CONTROL an override with a reason may be recorded", mv.sourceQualityOverrideProblem("wrong household — the permit was next door") === null)
  const odb = memSupabase({ movement_signals: [{ id: "00000000-0000-4000-8000-0000000000e1", brokerage_id: B1, subject_type: "contact", contact_id: C_HOME, lead_id: null, source_key: "pr_permit_activity", outcome: null }], contacts: [{ id: C_HOME, brokerage_id: B1 }], leads: [], ai_predictions: [] } as never, { uuidIds: true } as never)
  const before = odb.writes.length
  const o = await quiet(() => mv.recordMovementOutcome(odb, { brokerageId: B1, signalId: "00000000-0000-4000-8000-0000000000e1", outcome: "false_positive", evidence: mv.sourceQualityOverrideEvidence({ reason: "wrong household — the permit was next door", seat: "broker" }), actor: { type: "user", userId: "u-desk" }, now: NOW }, { ledger }))
  const touched = [...new Set(odb.writes.slice(before).map((x) => x.table))]
  check("T34 POSITIVE the override lands on THAT record's outcome with its reason and its scope (source quality)", o.status === "recorded" && odb.tables.movement_signals[0].outcome === "false_positive" && odb.tables.movement_signals[0].outcome_evidence?.override === "source_quality" && /next door/.test(odb.tables.movement_signals[0].outcome_evidence?.reason ?? ""), o)
  check("T34 NEGATIVE …and writes NO person profile (no contacts / leads write — only movement_signals)", touched.every((t) => t === "movement_signals"), touched)
  const weights = (code("lib/intent/movement-signals.ts").match(/function movementSourceWeights\([\s\S]*?\n\}/) ?? [""])[0]
  check("T34 POSITIVE the learning it feeds is keyed by source_key alone (movementSourceWeights groups by r.source_key; no contact / lead key)", /by\.get\(r\.source_key\)/.test(weights) && !/contact_id|lead_id/.test(weights), weights.slice(0, 160))
  const act = code("app/actions/movement-signals.ts")
  const body = act.slice(act.indexOf("function markMovementSignalOutcomeAction("), act.indexOf("\nexport ", act.indexOf("function markMovementSignalOutcomeAction(") + 5))
  check("T34 POSITIVE the lead-desk door requires the reason BEFORE the outcome writer, tenant from the session", body.search(/sourceQualityOverrideProblem\(/) > 0 && body.search(/sourceQualityOverrideProblem\(/) < body.search(/recordMovementOutcome\(/) && /await leadDeskSeat\(\)/.test(body), body.slice(0, 120))
}

// ══ DESK — THE TENANT-ADMIN DESK AND THE TENANT-PINNED WITHDRAWAL (158B second follow-up) ═════════════════════════════════════
const B2 = "00000000-0000-4000-8000-0000000000b2"
const U_ADMIN = "00000000-0000-4000-8000-00000000ad01", U_ISA = "00000000-0000-4000-8000-00000000ad02", U_AGENT = "00000000-0000-4000-8000-00000000ad03", U_ADMIN2 = "00000000-0000-4000-8000-00000000ad04"
const sessionAs = (userId: string, role: string, brokerageId: string) => ({ isAuthenticated: true, userId, brokerageId, role, userType: role, isImpersonating: false, impersonationMode: null, impersonatorUserId: null })
async function desk() {
  section("DESK the tenant-admin desk: wired to the settings survivor, admin roster only, rights basis stated, never-authorizable sources not offered")
  const page = code("app/dashboard/settings/integrations/lead-sources/page.tsx")
  const panel = code("app/dashboard/settings/integrations/lead-sources/source-authorizations-panel.tsx")
  check("DESK the lead-sources settings page (the existing data-source survivor) mounts the panel, only behind resolveTenantAdmin", /<SourceAuthorizationsPanel\s*\/>/.test(page) && /resolveTenantAdmin\(/.test(page) && page.indexOf("resolveTenantAdmin(") < page.indexOf("<SourceAuthorizationsPanel") && /showSourceRights\s*\?/.test(page), { mounted: /<SourceAuthorizationsPanel/.test(page) })
  check("DESK the panel calls all three doors (list / record / withdraw) — no orphan server action", ["listSourceAuthorizationsAction(", "recordSourceAuthorizationAction(", "revokeSourceAuthorizationAction("].every((n) => panel.includes(n)))
  check("DESK the form makes the person STATE the rights basis (required before submit) and offers only the server's public visibility — no closed / login-gated option", /!!basis/.test(panel) && /visibility:\s*desk\.offer\.visibility/.test(panel) && !/closed_or_private|login_gated/.test(panel))
  check("DESK the withdrawal asks for confirmation that says in plain words what it removes, and needs a reason", /permanently deletes every post collected from\s+it that has not become a lead yet/.test(raw("app/dashboard/settings/integrations/lead-sources/source-authorizations-panel.tsx")) && /Withdraw and delete/.test(panel) && /reason\.trim\(\)\.length < 5/.test(panel))
  check("DESK loading, refused and empty states each say what happened", /Loading your recorded source authorizations/.test(panel) && /Not shown: /.test(panel) && /No source authorization has been recorded/.test(panel))
  check("DESK POSITIVE CONTROL the closed-option finder sees a planted option", /closed_or_private|login_gated/.test(`<option value="login_gated">`))
  const rg = await load("lib/intent/movement-source-registry.ts")
  const offered = fn(rg, "authorizableSources") ? rg.authorizableSources().map((x: any) => x.sourceKey) : null
  check("DESK the offer is DERIVED from the registry licence: a manual-only source (nextdoor_intent) is not offered; facebook_group is", Array.isArray(offered) && offered.includes("facebook_group") && !offered.includes("nextdoor_intent"), offered)
  const admin = { kind: "session_user", userId: U_ADMIN, seat: "broker", tenantAdmin: true, platformStaff: false }
  const ndInput = { sourceKey: "nextdoor_intent", scope: "nextdoor.com/neighborhood/eastpensacola", basis: "reviewed_platform_terms", reference: "terms read 2026-12-01", visibility: "public_logged_out", visibilityCheckedAt: iso(1), audienceLabel: "East Pensacola" }
  const ndProblem = fn(rg, "sourceAuthorizationProblem") ? rg.sourceAuthorizationProblem(ndInput, admin, NOW) : undefined
  check("DESK NEGATIVE the record door refuses a never-authorizable source even with a basis and a public check (server-side, not only the form)", typeof ndProblem === "string" && /manual collection only/.test(ndProblem), ndProblem)

  section("DESK the withdrawal's raw-evidence delete, driven directly: tenant-pinned and counted")
  const mvd = await load("lib/intent/movement-signals.ts")
  if (fn(mvd, "withdrawEvidenceDerivedSignals")) {
    const AX = "00000000-0000-4000-8000-0000000a0bff"
    const tdb = memSupabase({ raw_scraped_leads: [
      { id: "00000000-0000-4000-8000-0000000rc101", brokerage_id: B1, lead_id: null, raw_data: { source_authorization_id: AX } },
      { id: "00000000-0000-4000-8000-0000000rc201", brokerage_id: B2, lead_id: null, raw_data: { source_authorization_id: AX } },
    ], movement_signals: [], motivated_seller_signals: [], orchestrator_tasks: [] } as never, { uuidIds: true } as never)
    const wx = await quiet(() => mvd.withdrawEvidenceDerivedSignals(tdb, { brokerageId: B2, evidenceRef: `source_authorization:${AX}`, control: "revoke_source", reason: "B2 withdraws its own source", actor: { type: "user", userId: U_ADMIN2 }, now: NOW }, { ledger }))
    check("DESK NEGATIVE (tenant, direct) tenant B2's withdrawal under an id B1's rows also carry removes ONLY B2's row (counted 1) — B1's stays", wx.rawDataRemoved === 1 && tdb.tables.raw_scraped_leads.length === 1 && tdb.tables.raw_scraped_leads[0].brokerage_id === B1, { wx, rows: tdb.tables.raw_scraped_leads.map((r: any) => r.brokerage_id) })
  } else check("DESK the withdrawal exists (withdrawEvidenceDerivedSignals)", false)

  section("DESK the three doors DRIVEN (session stubbed): tenant from the session, admin roster only")
  const act = await load("app/actions/movement-signals.ts")
  check("DESK the read door exists (listSourceAuthorizationsAction, async, in the same \"use server\" file)", fn(act, "listSourceAuthorizationsAction") && /export async function listSourceAuthorizationsAction\(/.test(code("app/actions/movement-signals.ts")))
  if (!fn(act, "listSourceAuthorizationsAction")) return
  const A1 = "00000000-0000-4000-8000-0000000a0b01", A2 = "00000000-0000-4000-8000-0000000a0b02"
  const db = memSupabase({
    users: [
      { id: U_ADMIN, brokerage_id: B1, user_type: "broker", platform_role: null },
      { id: U_ISA, brokerage_id: B1, user_type: "isa", platform_role: null },
      { id: U_AGENT, brokerage_id: B1, user_type: "agent", platform_role: null },
      { id: U_ADMIN2, brokerage_id: B2, user_type: "broker", platform_role: null },
    ],
    user_role_assignments: [],
    brokerage_settings: [
      { id: "00000000-0000-4000-8000-0000000b5e01", brokerage_id: B1, settings: { source_authorizations: [authFor({ id: A1 })] }, updated_at: iso(3) },
      { id: "00000000-0000-4000-8000-0000000b5e02", brokerage_id: B2, settings: { source_authorizations: [authFor({ id: A2, scope: "facebook.com/groups/othertown", audienceLabel: "Othertown Homes" })] }, updated_at: iso(3) },
    ],
    raw_scraped_leads: [
      { id: "00000000-0000-4000-8000-0000000rb101", brokerage_id: B1, lead_id: null, raw_data: { source_authorization_id: A1 } },
      { id: "00000000-0000-4000-8000-0000000rb102", brokerage_id: B1, lead_id: "00000000-0000-4000-8000-0000000le101", raw_data: { source_authorization_id: A1 } },
      { id: "00000000-0000-4000-8000-0000000rb201", brokerage_id: B2, lead_id: null, raw_data: { source_authorization_id: A1 } },
    ],
    movement_signals: [], motivated_seller_signals: [], orchestrator_tasks: [], agent_action_ledger: [],
  } as never, { uuidIds: true } as never)
  G.__B.svc = db
  G.__B.ctx = sessionAs(U_ADMIN, "broker", B1)
  const l1 = await quiet(() => act.listSourceAuthorizationsAction())
  check("DESK POSITIVE the tenant admin lists ITS OWN authorizations (source, basis, who, when, live/withdrawn) and the offer", l1?.success === true && l1.authorizations.length === 1 && l1.authorizations[0].id === A1 && l1.authorizations[0].basis === "group_admin_written_permission" && l1.authorizations[0].recordedBySeat === "broker" && l1.authorizations[0].revokedAt === null && l1.offer.visibility === "public_logged_out" && !l1.offer.sources.some((x: any) => x.sourceKey === "nextdoor_intent"), l1)
  check("DESK NEGATIVE (tenant) the other tenant's authorization is never listed", l1?.success === true && !l1.authorizations.some((a: any) => a.id === A2))
  for (const [u, r] of [[U_ISA, "isa"], [U_AGENT, "agent"]] as const) {
    G.__B.ctx = sessionAs(u, r, B1)
    const lr = await quiet(() => act.listSourceAuthorizationsAction())
    const rr = await quiet(() => act.recordSourceAuthorizationAction({ sourceKey: "facebook_group", scope: "https://www.facebook.com/groups/newtown", basis: "group_admin_written_permission", reference: "admin email", visibility: "public_logged_out", visibilityCheckedAt: iso(1), audienceLabel: "Newtown Homes" }))
    check(`DESK NEGATIVE a ${r} seat (not the tenant admin roster) can neither see nor record`, lr?.success === false && rr?.success === false && db.tables.brokerage_settings[0].settings.source_authorizations.length === 1, { list: lr?.error, record: rr?.error })
  }
  G.__B.ctx = sessionAs(U_ADMIN, "broker", B1)
  const recNd = await quiet(() => act.recordSourceAuthorizationAction({ ...ndInput, scope: "https://nextdoor.com/neighborhood/eastpensacola/" }))
  check("DESK NEGATIVE the admin cannot record a never-authorizable source through the door", recNd?.success === false && /manual collection only/.test(String(recNd?.error)), recNd)
  const recOk = await quiet(() => act.recordSourceAuthorizationAction({ sourceKey: "facebook_group", scope: "https://www.facebook.com/groups/newtown", basis: "group_admin_written_permission", reference: "admin email of 2026-12-01", visibility: "public_logged_out", visibilityCheckedAt: iso(1), audienceLabel: "Newtown Homes" }))
  const b1auths = db.tables.brokerage_settings.find((r: any) => r.brokerage_id === B1)?.settings?.source_authorizations ?? []
  const b2auths = db.tables.brokerage_settings.find((r: any) => r.brokerage_id === B2)?.settings?.source_authorizations ?? []
  check("DESK POSITIVE the admin records one through the door: it lands on ITS tenant's settings (2 now), the other tenant's stay 1", recOk?.success === true && b1auths.length === 2 && b2auths.length === 1, { recOk, b1: b1auths.length, b2: b2auths.length })

  section("DESK the withdrawal's raw-evidence delete: tenant-pinned, .select()ed and COUNTED")
  G.__B.ctx = sessionAs(U_ADMIN2, "broker", B2)
  const cross = await quiet(() => act.revokeSourceAuthorizationAction(A1, "trying to withdraw another tenant's source"))
  check("DESK NEGATIVE (tenant) another tenant's admin cannot withdraw this tenant's authorization (refused; this tenant's rows and record intact)", cross?.success === false && db.tables.raw_scraped_leads.length === 3 && !b1auths.find((a: any) => a.id === A1)?.revokedAt, cross)
  const mv = await load("lib/intent/movement-signals.ts")
  const w2 = await quiet(() => mv.withdrawEvidenceDerivedSignals(db, { brokerageId: B2, evidenceRef: `source_authorization:${A1}`, control: "revoke_source", reason: "B2 withdraws a reused id", actor: { type: "user", userId: U_ADMIN2 }, now: NOW }, { ledger }))
  check("DESK NEGATIVE (tenant) a withdrawal run for tenant B2 under the same authorization id removes ONLY B2's row — nothing of B1's", w2.rawDataRemoved === 1 && db.tables.raw_scraped_leads.filter((r: any) => r.brokerage_id === B1).length === 2 && !db.tables.raw_scraped_leads.some((r: any) => r.brokerage_id === B2), { w2, rows: db.tables.raw_scraped_leads.map((r: any) => r.brokerage_id) })
  G.__B.ctx = sessionAs(U_ADMIN, "broker", B1)
  const own = await quiet(() => act.revokeSourceAuthorizationAction(A1, "the group admin withdrew permission"))
  check("DESK POSITIVE the admin withdraws its own: 1 unpromoted row deleted (counted), 1 promoted kept and counted, the record marked withdrawn in place", own?.success === true && own.rawDataRemoved === 1 && own.promotedNotWithdrawn === 1 && db.tables.raw_scraped_leads.length === 1 && !!(db.tables.brokerage_settings.find((r: any) => r.brokerage_id === B1)?.settings?.source_authorizations ?? []).find((a: any) => a.id === A1)?.revokedAt, own)
  const l2 = await quiet(() => act.listSourceAuthorizationsAction())
  check("DESK POSITIVE …and the list now shows it WITHDRAWN with who and when", l2?.success === true && !!l2.authorizations.find((a: any) => a.id === A1)?.revokedAt && l2.authorizations.find((a: any) => a.id === A1)?.revokedBySeat === "broker", l2?.success ? l2.authorizations.map((a: any) => [a.id.slice(-4), a.revokedAt]) : l2)
  const newId = recOk?.success ? recOk.id : ""
  const zero = await quiet(() => act.revokeSourceAuthorizationAction(newId, "recorded by mistake"))
  check("DESK ZERO IS NOT A FAILURE: withdrawing a source that produced nothing removes 0 rows and reports no error (zero was expected)", zero?.success === true && zero.rawDataRemoved === 0 && zero.errors.length === 0, zero)
  const msSrc = code("lib/intent/movement-signals.ts")
  const del = msSrc.slice(msSrc.indexOf('ref.startsWith("source_authorization:")'), msSrc.indexOf("// 3 · every pending touch"))
  check("DESK the delete carries the tenant predicate and .select()s what it removed; a short count is reported", /from\("raw_scraped_leads"\)\.delete\(\)\.eq\("brokerage_id", a\.brokerageId\)/.test(del) && /\.select\("id"\)/.test(del) && /matched \$\{out\.rawDataRemoved\} of/.test(del))
  G.__B.svc = undefined
  G.__B.ctx = undefined
}

// ══ PC — THE PERMIT CRON DRIVES THE THREE SEAMS (158B follow-up) ═══════════════════════════════════════════════════════════
async function permitCronSeams() {
  section("PC the permit cron drives recordPropertySignals, the superseded-permit withdrawal and the scheduled permit-trend topic")
  const cron = code("app/api/cron/permit-signal-scan/route.ts")
  check("PC the cron passes recordPropertySignals → recordPermitPropertySignals (the property lane is persisted)", /recordPropertySignals:\s*\(signals\)\s*=>\s*ms\.recordPermitPropertySignals\(/.test(cron))
  const wAt = cron.indexOf("ms.withdrawEvidenceDerivedSignals(")
  check("PC the cron withdraws what a superseded (revoked) permit produced — withdrawEvidenceDerivedSignals over supersededPermitIds, control revoke_source", wAt > 0 && /for \(const permitId of r\.supersededPermitIds/.test(cron) && /control:\s*"revoke_source"/.test(cron.slice(wAt, wAt + 400)))
  const tAt = cron.indexOf("ms.permitTrendObservation(")
  check("PC the cron produces the permit-trend topic: permitTrendObservation → classifyEvidenceSignal → referEvidenceSignal with THE topic intake passed in", tAt > 0 && cron.indexOf("ms.classifyEvidenceSignal(", tAt) > tAt && /referEvidenceSignal\([^)]*intakeTopics:\s*intakeTopicIdeas/.test(cron))
  const mv = await load("lib/intent/movement-signals.ts")
  if (!fn(mv, "permitTrendObservation")) { check("PC the trend observation exists (permitTrendObservation)", false); return }
  const sig = (d: number) => ({ eventDate: iso(d).slice(0, 10), kind: "permits", dataset: { key: "data.austintexas.gov/x", label: "Austin", licenceClass: "open" } })
  const rising = mv.permitTrendObservation({ brokerageId: B1, territoryKey: "t", area: "Austin, TX", signals: [sig(0), sig(1), sig(1), sig(2), sig(2), sig(0), sig(5)], now: NOW, windowDays: 3 })
  check("PC the cron's 3-day windows both sit inside its 7-day fetch (a measured prior, never an unread one)", rising.trend.windowDays * 2 <= 7 && /windowDays:\s*3\b/.test(cron), rising.trend)
}

// ══ cross-checks ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function crossChecks() {
  section("cross-checks — one vocabulary, figures, the import budget's rule")
  const mv = await load("lib/intent/movement-signals.ts")
  check("the scope is DERIVED from the C9 subject (territory → topic, property → property, person types → person)", fn(mv, "signalScopeOfSubject") && mv.signalScopeOfSubject("territory") === "market_or_topic_signal" && mv.signalScopeOfSubject("property") === "property_signal" && ["contact", "lead", "raw_lead"].every((t) => mv.signalScopeOfSubject(t) === "person_signal"))
  const permit = code("lib/external/permit-signals.ts")
  check("permit-signals takes the scope as a TYPE only (no value import of the heavy movement module onto the permit cron's graph)", /import type \{ SignalScope \} from "@\/lib\/intent\/movement-signals"/.test(raw("lib/external/permit-signals.ts")) && !/from "@\/lib\/intent\/movement-signals"/.test(permit.replace(/import type[^\n]*\n/g, "")))
  const ms = code("lib/intent/movement-signals.ts")
  check("movement-signals never imports the topic intake as a value (it is passed in — the app import budget is full)", !/import\(\s*"@\/lib\/content-intel\/topic-intake"\s*\)/.test(ms) && !/^import \{[^}]*\} from "@\/lib\/content-intel\/topic-intake"/m.test(ms))
  check("figure absence: no invented percentage / dollar figure in the referral framings (scripts/figure-absence.ts)", figureFinderControl() && !mentionsFigure(ms.slice(ms.indexOf("SIGNAL_SCOPES")), /\b\d{2,3}%|\$\d/))
}

async function main() {
  console.log(`wave158-b-guard — ROOT=${ROOT}`)
  await guarded("T31", t31)
  await guarded("T32", t32)
  await guarded("T33", t33)
  await guarded("T34", t34)
  await guarded("DESK", desk)
  await guarded("PC", permitCronSeams)
  await guarded("cross-checks", crossChecks)
  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_B_PASS" : "WAVE158_B_FAIL")
  console.log(`BLIND SPOTS:
  · SIMULATED: no live database, no provider. The Socrata / ArcGIS portals and the Apify client are COUNTED stubs; the action ledger is
    a counted seam (its own guard is its proof). The in-memory client models no RLS, CHECK or unique index.
  · The person link reads only the ADDRESS the person gave the tenant (no owner name is fetched): an address the person has left still
    links. The threshold (0.85) is a stated policy with its justification in lib/external/permit-signals.ts, not a fitted number.
  · Institutional voice is read by phrases an office writes; a bulletin written entirely in a household's voice would read as a person
    (then it still needs exact attribution and an identity of its own to leave RawData).
  · The property-prep guide and the relocation explainer are REFERRALS: the owning managers' send / content paths are not driven here.
  · The agent-override proof shows the outcome write and the per-source_key learning; recordMovementOutcome's forecast grading
    (ai_predictions) is the existing outcome path and is not a person-profile write — it is named, not changed.
  · PC reads the permit cron's comment-stripped source (the route is not executed here — it needs cron auth and a live client).
  · The permit-trend count is of permits at addresses the tenant holds (the ingest's matches), so its figure is a FLOOR for the area.
  · The visibility proof is the recorder's logged-out check (30-day window), not a fetch at capture; a revocation's RawData delete is
    keyed by the authorization's uuid (unique per tenant), and a promoted Lead is counted, never withdrawn.`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
