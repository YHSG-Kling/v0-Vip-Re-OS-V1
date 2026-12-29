#!/usr/bin/env tsx
/**
 * scripts/wave159-fx-a-guard.ts — test:wave159-fx-a · WAVE 159 · DEC 22 · LANE FX-A — "AGENT KEEPS THEM".
 *
 * OWNER RULING (2026-12-22, verbatim): "Agent keeps them" — the answer to "When an agent leaves, do their sphere partners and past
 * clients go with them?", offered with the industry norm "the agent keeps their personal sphere and past clients; the brokerage
 * keeps its leads and the professional bench". Standing rules it sits inside: leads belong to the BROKERAGE (CLAUDE.md §5); a
 * sphere person is a PARTNER (referral_partners, agent_id = the agent) until they buy or sell with us.
 *
 * WHAT MAKES A PARTNER "SPHERE" (integrator corrections, 2026-12-22): its partner_type 'sphere' (m1591, applied live; owner "Add
 * sphere type") — NOT its agreement: 'informal' is offered to every professional partner too, and an 'informal' lender stays with
 * the brokerage. The decision lives in ONE predicate (lib/agents/agent-deactivation.ts isSpherePartnerRow), which the integrator
 * points at lane FX-B's isSpherePartner (lib/contact-types.ts) once both lanes merge. This proof reads the type from FX-B's
 * SPHERE_PARTNER_TYPE when that export exists and otherwise uses the ruling's value; §S holds the one-predicate rule either way.
 *
 * ONE survivor extended, no second departure flow:
 *   · lib/kernel/sponsor-conversion.ts SPONSOR_CUSTODY_MATRIX — sphere_contacts both_parties → agent; NEW sphere_partners (agent),
 *     professional_partners (former_brokerage), marketing_consent (former_brokerage, historical_immutable). The agent's own past
 *     clients are WHOLLY inside sphere_contacts (every contact_type the live CHECK admits — derived here from the vocabulary cache),
 *     so they get no row of their own.
 *   · exportSponsorOwnItems (the download own_profile / personal_calendar already use) carries sphere_contacts + sphere_partners as
 *     IDENTITY + RELATIONSHIP + OPT-OUTS only — never a consent record, a communication or a deal document.
 *   · lib/agents/agent-deactivation.ts executeAgentDeactivation — the successor reassignment no longer hands agent custody over: a
 *     sourced contact is HELD (the archive write; agent_id stays on the departing agent) and a sphere partner is HELD (active false +
 *     the hold note); professional partners are untouched; brokerage contacts and leads move as before; each hold is audited on the
 *     same AGENT_DEACTIVATION_REASSIGN echo the reassignment uses.
 *
 * §M  the matrix (pure): a positive + a negative per changed / new row, and the OLD rule as a regression control.
 * §D  the deactivation DRIVEN on the in-memory client with the old door's value (agentBookDisposition "reassign"): positives,
 *     negatives, and the POSITIVE CONTROL — a planted sphere contact reassigned to the successor is caught by the finder.
 * §E  the export DRIVEN: what travels, what never does, and the POSITIVE CONTROL — a planted consent row in the bundle is caught.
 * §P  the data_steward custody plan counts per row (driven).
 * §R  registration: package.json key, the guard chain, and the MAINTENANCE_DOMAINS proof owner.
 *
 * Evidence tier: fixture (in-memory client). Nothing here touches a database, a provider or the network.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0, failed = 0, controls = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
/** A positive control: the finder MUST see the planted defect. */
function control(name: string, defectSeen: boolean, detail?: unknown) {
  controls++
  if (defectSeen) { passed++; console.log(`  ↺ control: ${name}`) } else { failed++; fails.push(`CONTROL DID NOT GO RED: ${name}`); console.log(`  ✗ CONTROL DID NOT GO RED: ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 400)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const src = (f: string) => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FXA = { mem: null as MemClient | null, emits: [] as Row[], intros: [] as string[], signals: 0 }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__FXA.mem }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async (i) => { globalThis.__FXA.emits.push({ event: i.event, entityType: i.entityType, entityId: i.entityId, metadata: i.metadata, auditOnly: i.auditOnly }); return { inserted: true, lifecycleEventId: null, fanOutOk: true, error: null } }; export const asWriteResult = () => ({ error: null })",
  "@/lib/kernel/manager-signals": "export async function publishManagerSignal(){ globalThis.__FXA.signals++; return { ok: true } }",
  "@/lib/agents/agent-client-messages": "export async function proposeClientMessage(m){ globalThis.__FXA.intros.push(m.recipientContactId); return { ok: true } }",
  "@/lib/kernel/tenant-creation": "export async function revokeScopeMemberships(){ return { ok: true, revoked: 0 } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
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
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => import(pathToFileURL(join(ROOT, p)).href)
/** The product modules are loaded untyped (dynamic import), so their results are read as `any` here. */
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}

// ── ids ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-0000000f0a01`
const B = u("b", 1), B2 = u("b", 2)
const UA = u("a", 1), UB = u("a", 2), UX = u("a", 3), UBO = u("a", 4)          // users.id
const AGA = u("d", 1), AGB = u("d", 2), AGX = u("d", 3)                         // agents.id (disjoint from users.id, §3)
const C_SYS = u("c", 1), C_SPHERE = u("c", 2), C_PAST = u("c", 3), C_DEAL = u("c", 4), C_OTHER = u("c", 5), C_T2 = u("c", 6), C_GONE = u("c", 7)
const P_SPHERE = u("e", 1), P_PRO = u("e", 2), P_X = u("e", 3), P_T2 = u("e", 4), P_NULL = u("e", 5), P_INF = u("e", 6)
const TX = u("7", 1), L1 = u("6", 1), OFFER = u("9", 1)
const DAY = 86_400_000
const NOW = new Date()
/** The sphere partner type, set before any fixture is built: lane FX-B's SPHERE_PARTNER_TYPE (lib/contact-types.ts) once it
 *  exists on this tree, else the owner's ruling ('sphere', m1591). */
let SPHERE = ""
const CONSENT_TEXT = "I agree to receive marketing texts from Former Brokerage Realty"
const COMMS_BODY = "Hello from Former Brokerage Realty — your monthly market update"
const DOC_NAME = "Purchase contract signed.pdf"

function world(): MemClient {
  return memSupabase({
    brokerages: [{ id: B, name: "Former Brokerage Realty" }, { id: B2, name: "Other Tenant" }],
    users: [
      { id: UA, brokerage_id: B, user_type: "agent", status: "active", first_name: "Avery", last_name: "Agent", email: "avery@b.test", phone: "5125550100" },
      { id: UB, brokerage_id: B, user_type: "agent", status: "active", first_name: "Sam", last_name: "Successor", email: "sam@b.test" },
      { id: UX, brokerage_id: B, user_type: "agent", status: "active", first_name: "Xan", last_name: "Other", email: "xan@b.test" },
      { id: UBO, brokerage_id: B, user_type: "broker_owner", status: "active", first_name: "Bo", last_name: "Owner", email: "bo@b.test" },
    ],
    agents: [
      { id: AGA, brokerage_id: B, user_id: UA, is_active: true, license_number: "LIC-A" },
      { id: AGB, brokerage_id: B, user_id: UB, is_active: true },
      { id: AGX, brokerage_id: B, user_id: UX, is_active: true },
    ],
    contacts: [
      { id: C_SYS, brokerage_id: B, agent_id: AGA, source_agent_id: null, contact_type: "buyer", status: "active", first_name: "Brokerage", last_name: "Lead", email: "brokerage-lead@x.test", deleted_at: null },
      { id: C_SPHERE, brokerage_id: B, agent_id: AGA, source_agent_id: UA, contact_type: "lifetime_customer", status: "active", first_name: "Sphere", last_name: "Friend", email: "Sphere@x.test", phone: "512-555-0101",
        email_opt_out: true, opted_out_at: "2026-10-01T00:00:00Z", tcpa_consent: true, tcpa_consent_text: CONSENT_TEXT, tcpa_consent_at: "2026-01-01T00:00:00Z", tcpa_consent_ip: "203.0.113.9", notes: "private brokerage note", household_income: 250000, deleted_at: null, created_at: "2025-03-01T00:00:00Z" },
      { id: C_PAST, brokerage_id: B, agent_id: AGA, source_agent_id: AGA, contact_type: "seller", status: "active", first_name: "Past", last_name: "Client", email: "past@x.test", phone: "5125550103", deleted_at: null, created_at: "2024-05-01T00:00:00Z" },
      { id: C_DEAL, brokerage_id: B, agent_id: AGA, source_agent_id: UA, contact_type: "buyer", status: "active", first_name: "Deal", last_name: "Inflight", email: "deal@x.test", deleted_at: null },
      { id: C_OTHER, brokerage_id: B, agent_id: AGX, source_agent_id: UX, contact_type: "buyer", status: "active", first_name: "Xans", last_name: "Sphere", email: "xans@x.test", deleted_at: null },
      { id: C_T2, brokerage_id: B2, agent_id: AGA, source_agent_id: UA, contact_type: "buyer", status: "active", first_name: "Other", last_name: "Tenant", email: "t2@x.test", deleted_at: null },
      { id: C_GONE, brokerage_id: B, agent_id: AGA, source_agent_id: UA, contact_type: "buyer", status: "active", first_name: "Deleted", last_name: "Person", email: "gone@x.test", deleted_at: "2026-01-01T00:00:00Z" },
    ],
    transactions: [{ id: TX, brokerage_id: B, contact_id: C_DEAL, agent_id: AGA, buyer_agent_id: null, seller_agent_id: null, status: "under_contract" }],
    leads: [{ id: L1, brokerage_id: B, agent_id: AGA, first_name: "Open", last_name: "Lead" }],
    referral_partners: [
      { id: P_SPHERE, brokerage_id: B, agent_id: AGA, agreement_type: null, partner_type: SPHERE, partner_name: "Pat Neighbor", email: "pat@x.test", phone: "512-555-0202", active: true, notes: null, created_at: "2025-06-01T00:00:00Z" },
      { id: P_PRO, brokerage_id: B, agent_id: AGA, agreement_type: "paid", partner_type: "mortgage_broker", partner_name: "Lena Lender", company_name: "Lender Co", email: "lena@lender.test", active: true, notes: null },
      { id: P_NULL, brokerage_id: B, agent_id: AGA, agreement_type: null, partner_type: "home_inspector", partner_name: "Ike Inspector", email: "ike@inspect.test", active: true, notes: null },
      // An 'informal' agreement on a PROFESSIONAL partner: the brokerage's bench, not the agent's sphere (the old marker's trap).
      { id: P_INF, brokerage_id: B, agent_id: AGA, agreement_type: "informal", partner_type: "title_company", partner_name: "Tia Title", company_name: "Title Co", email: "tia@title.test", phone: "512-555-0303", active: true, notes: null },
      { id: P_X, brokerage_id: B, agent_id: AGX, agreement_type: "informal", partner_type: SPHERE, partner_name: "Xan's Friend", email: "xf@x.test", active: true, notes: null },
      { id: P_T2, brokerage_id: B2, agent_id: AGA, agreement_type: "informal", partner_type: SPHERE, partner_name: "Other Tenant Friend", email: "otf@x.test", active: true, notes: null },
    ],
    contact_suppression_list: [
      { id: u("5", 1), brokerage_id: B, contact_id: C_SPHERE, channel: "email", suppression_reason: "unsubscribed", source: "email_link", email: "sphere@x.test", phone: null, created_at: "2026-10-01T00:00:00Z" },
      { id: u("5", 2), brokerage_id: B, contact_id: null, channel: "sms", suppression_reason: "stop", source: "sms_stop", email: null, phone: "+15125550202", created_at: "2026-11-01T00:00:00Z" },
      { id: u("5", 3), brokerage_id: B2, contact_id: C_T2, channel: "email", suppression_reason: "unsubscribed", source: "email_link", email: "t2@x.test", phone: null, created_at: "2026-11-02T00:00:00Z" },
      { id: u("5", 4), brokerage_id: B, contact_id: C_SYS, channel: "email", suppression_reason: "unsubscribed", source: "email_link", email: "brokerage-lead@x.test", phone: null, created_at: "2026-11-03T00:00:00Z" },
    ],
    contact_consent_events: [{ id: u("8", 1), brokerage_id: B, contact_id: C_SPHERE, consent_type: "marketing", consented: true, consent_text: CONSENT_TEXT, channels: ["sms"] }],
    communications: [{ id: u("8", 2), brokerage_id: B, contact_id: C_SPHERE, body: COMMS_BODY, channel: "email" }],
    documents: [{ id: u("8", 3), brokerage_id: B, contact_id: C_DEAL, file_name: DOC_NAME }],
    sponsor_conversion_offers: [{
      id: OFFER, brokerage_id: B, subject_user_id: UA, subject_kind: "agent", status: "offered", trigger: "sponsorship_removed",
      paid_through_at: new Date(NOW.getTime() - DAY).toISOString(), window_ends_at: new Date(NOW.getTime() + 29 * DAY).toISOString(),
      converted_brokerage_id: null, terms: { sponsor: { name: "Former Brokerage Realty" } },
    }],
    user_role_assignments: [], team_members: [], agent_action_ledger: [],
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, stampCreatedAt: true })
}

/** FINDER (the §D positive control): an agent-sourced contact the successor now holds WITHOUT a deal in flight — agent custody
 *  handed over. Reads the rows, not the code. */
function sphereReassignedToSuccessor(tables: Record<string, Row[]>, departed: { userId: string; agentId: string }, successorAgentId: string): string[] {
  const open = new Set((tables.transactions ?? []).filter((t) => ["active", "under_contract", "pending", "clear_to_close", "qualifying", "lead"].includes(t.status)).map((t) => t.contact_id))
  return (tables.contacts ?? []).filter((c) => (c.source_agent_id === departed.userId || c.source_agent_id === departed.agentId) && c.agent_id === successorAgentId && !open.has(c.id)).map((c) => c.id)
}
/** FINDER (the §E positive control): a key in the agent-custody items that is a consent record, a communication or a deal
 *  document. Walks KEYS (the not_included prose may name those words, by design). */
const FORBIDDEN_KEY = /consent|tcpa|^(communications?|messages?|email_sends|documents?|client_documents|transaction_documents|transactions?|notes|household_income|commission.*)$/i
function custodyLeaks(node: unknown, path = "items"): string[] {
  if (Array.isArray(node)) return node.flatMap((v, i) => custodyLeaks(v, `${path}[${i}]`))
  if (!node || typeof node !== "object") return []
  return Object.entries(node as Row).flatMap(([k, v]) => [...(FORBIDDEN_KEY.test(k) ? [`${path}.${k}`] : []), ...custodyLeaks(v, `${path}.${k}`)])
}

async function main() {
  SPHERE = String((await load("lib/contact-types.ts")).SPHERE_PARTNER_TYPE ?? "sphere")
  const sc = await quiet(() => load("lib/kernel/sponsor-conversion.ts"))
  const dea = await quiet(() => load("lib/agents/agent-deactivation.ts"))
  const M = sc.SPONSOR_CUSTODY_MATRIX as Row[]
  // Absent on a tree without this change: the checks go RED, they do not crash (so the base tree's whole verdict is readable).
  const classifyPartnerCustody: (p: { partner_type: string | null; agreement_type?: string | null }) => string = typeof dea.classifyPartnerCustody === "function" ? dea.classifyPartnerCustody : () => "absent"
  const ID_C: string[] = sc.AGENT_CUSTODY_CONTACT_IDENTITY ?? [], OPT_C: string[] = sc.AGENT_CUSTODY_CONTACT_OPT_OUT_FLAGS ?? [], ID_P: string[] = sc.AGENT_CUSTODY_PARTNER_IDENTITY ?? []
  const isHeldForDepartedAgent: (p: Row) => boolean = typeof dea.isHeldForDepartedAgent === "function" ? dea.isHeldForDepartedAgent : () => false
  const row = (k: string) => M.find((m) => m.key === k)

  // ═══ §M — the matrix ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("§M · the custody matrix — the owner's ruling, row by row (pure)")
  const oldRule = (matrix: Row[]) => matrix.find((m) => m.key === "sphere_contacts")?.custodian === "both_parties"
  check("sphere_contacts POSITIVE: custodian 'agent' — no brokerage release", row("sphere_contacts")?.custodian === "agent", row("sphere_contacts"))
  check("sphere_contacts NEGATIVE: the old rule (both_parties: brokerage release + each client's consent) is gone", !oldRule(M))
  control("REGRESSION CONTROL — the finder recognises the OLD row (sphere_contacts both_parties)",
    oldRule([{ key: "sphere_contacts", custodian: "both_parties" }]))
  check("sphere_contacts keeps the brokerage's own history row (retained) and is never moved by this module",
    row("sphere_contacts")?.retained === true && row("sphere_contacts")?.moved_by_this_module === false && /history/.test(String(row("sphere_contacts")?.retention)))
  check("sphere_partners POSITIVE: a NEW row — referral_partners, custodian 'agent'",
    row("sphere_partners")?.custodian === "agent" && JSON.stringify(row("sphere_partners")?.tables) === JSON.stringify(["referral_partners"]) && /partner type 'sphere'/.test(String(row("sphere_partners")?.item)))
  check("professional_partners POSITIVE: a NEW row — referral_partners, custodian 'former_brokerage' (the professional bench stays)",
    row("professional_partners")?.custodian === "former_brokerage" && JSON.stringify(row("professional_partners")?.tables) === JSON.stringify(["referral_partners"]))
  check("partners NEGATIVE: the two partner rows never disagree — the sphere is not the brokerage's and the bench is not the agent's",
    row("sphere_partners")?.custodian !== "former_brokerage" && row("professional_partners")?.custodian !== "agent")
  check("brokerage_contacts UNCHANGED: former_brokerage, reassigned to a successor, the departing seat keeps no access",
    row("brokerage_contacts")?.custodian === "former_brokerage" && /successor/.test(String(row("brokerage_contacts")?.movesWhen)))
  check("LAW unchanged: deal files, pending deals, communications stay with the brokerage; marketing consent is a NEW row that never moves (historical_immutable)",
    row("deal_uploads")?.custodian === "former_brokerage" && row("pending_deals")?.custodian === "former_brokerage" && row("communications")?.custodian === "former_brokerage" &&
    row("marketing_consent")?.custodian === "former_brokerage" && row("marketing_consent")?.cls === "historical_immutable" && JSON.stringify(row("marketing_consent")?.tables) === JSON.stringify(["contact_consent_events"]))
  check("LAW unchanged: opt-outs are former_brokerage custody and are COPIED with every person who goes with the agent",
    row("opt_outs")?.custodian === "former_brokerage" && /copied \(never moved\) with every person/.test(String(row("opt_outs")?.movesWhen)))
  check("every new key is in SPONSOR_CUSTODY_KEYS and every matrix row's key is a declared key (one vocabulary)",
    ["sphere_partners", "professional_partners", "marketing_consent"].every((k) => (sc.SPONSOR_CUSTODY_KEYS as string[]).includes(k)) && M.every((m) => (sc.SPONSOR_CUSTODY_KEYS as string[]).includes(m.key)) && M.length === (sc.SPONSOR_CUSTODY_KEYS as string[]).length)

  // (b) past clients ⊆ sphere_contacts — DERIVED from the vocabulary cache, not pinned to a list.
  const { CHECK_VOCABULARIES } = await load("scripts/check-vocabularies.ts")
  const PAST_CLIENT_TYPES = ["lifetime_customer", "buyer", "seller", "both"]
  const wholly = (admitted: string[]) => admitted.length > 0 && admitted.every((t) => PAST_CLIENT_TYPES.includes(t))
  const admitted = (CHECK_VOCABULARIES.contacts?.contact_type ?? []) as string[]
  check(`(b) past clients are WHOLLY inside sphere_contacts: every contact_type the live CHECK admits (${admitted.join(", ")}) is a past-client type, and the row is keyed on contacts.source_agent_id alone — so no separate row`,
    wholly(admitted) && /source_agent_id/.test(String(row("sphere_contacts")?.item)) && !M.some((m) => /past_client/.test(m.key)), admitted)
  control("the derivation is live: a vocabulary admitting a non-client type ('renter') is NOT wholly inside", !wholly([...admitted, "renter"]))

  // classifyPartnerCustody over the partner-type vocabulary (∪ the sphere type: the cache on a branch cut before m1591 lacks it) ×
  // every agreement — the TYPE decides, the agreement never does.
  const ptypes = (CHECK_VOCABULARIES.referral_partners?.partner_type ?? []) as string[]
  const agreements = [...((CHECK_VOCABULARIES.referral_partners?.agreement_type ?? []) as string[]), null]
  const typesJudged = [...new Set([...ptypes, SPHERE]), null]
  console.log(`    · the vocabulary cache ${ptypes.includes(SPHERE) ? "admits" : "does NOT yet admit (cut before m1591; main's does)"} partner_type '${SPHERE}'`)
  check(`partner custody over every partner type (${typesJudged.join(", ")}) × every agreement (${agreements.join(", ")}): type '${SPHERE}' alone is the sphere — an 'informal' professional partner is the brokerage's bench`,
    SPHERE.length > 0 && ptypes.length > 5 && typesJudged.every((t) => agreements.every((a) => classifyPartnerCustody({ partner_type: t, agreement_type: a }) === (t === SPHERE ? "sphere_partner" : "professional_partner"))), { ptypes, agreements })
  control("REGRESSION CONTROL — the finder recognises the OLD rule (an 'informal' agreement made the sphere): it would call the 'informal' title company sphere",
    ((p: { partner_type: string | null; agreement_type?: string | null }) => (p.agreement_type === "informal" ? "sphere_partner" : "professional_partner"))({ partner_type: "title_company", agreement_type: "informal" }) !== "professional_partner")

  // ═══ §P — the custody plan counts (data_steward, read-only) ═══════════════════════════════════════════════════════════
  section("§P · planSponsorDepartureCustody — this seat's counts per row (driven, before the departure)")
  {
    const mem = world(); G.__FXA.mem = mem
    const plan = await quiet(() => sc.planSponsorDepartureCustody(mem, { sponsorBrokerageId: B, userId: UA }))
    const n = (k: string) => (plan.rows as Row[]).find((r) => r.key === k)?.count
    check("plan POSITIVE: 3 sourced contacts (sphere + past client + the in-flight one; the deleted and the other tenant's excluded), 1 sphere partner, 3 professional partners (paid, no agreement, and an 'informal' title company), 1 brokerage contact",
      plan.ok && n("sphere_contacts") === 3 && n("sphere_partners") === 1 && n("professional_partners") === 3 && n("brokerage_contacts") === 1, plan.rows?.map((r: Row) => [r.key, r.count]))
    check("plan rows carry the matrix's custodian (sphere_contacts and sphere_partners read 'agent')",
      (plan.rows as Row[]).find((r) => r.key === "sphere_contacts")?.custodian === "agent" && (plan.rows as Row[]).find((r) => r.key === "sphere_partners")?.custodian === "agent")
    const refused = memSupabase({ ...world().tables }, { refuse: { referral_partners: "permission denied for table referral_partners" } })
    const pr = await quiet(() => sc.planSponsorDepartureCustody(refused, { sponsorBrokerageId: B, userId: UA }))
    check("plan NEGATIVE (fail closed): a refused partner read reports NULL counts, never 0", (pr.rows as Row[]).find((r) => r.key === "sphere_partners")?.count === null && (pr.rows as Row[]).find((r) => r.key === "professional_partners")?.count === null)
  }

  // ═══ §D — the successor reassignment holds agent custody ═══════════════════════════════════════════════════════════════
  section("§D · executeAgentDeactivation — the brokerage's book moves; the agent's custody is HELD (driven, old door value 'reassign')")
  const mem = world(); G.__FXA.mem = mem; G.__FXA.emits = []; G.__FXA.intros = []
  const res = await quiet(() => dea.executeAgentDeactivation(mem, { brokerageId: B, agentId: AGA, userId: UA, successorAgentId: AGB, agentBookDisposition: "reassign", actorUserId: UBO }))
  const C = (id: string) => mem.tables.contacts.find((c: Row) => c.id === id)!
  const P = (id: string) => mem.tables.referral_partners.find((p: Row) => p.id === id)!
  check("ok; the agent is deactivated", res.ok === true && res.agentDeactivated === true, res)
  check("brokerage contact POSITIVE: the system-acquired contact moved to the successor (unchanged rule)", C(C_SYS).agent_id === AGB && C(C_SYS).status !== "archived")
  check("lead POSITIVE: the brokerage's lead moved to the successor (unchanged rule)", mem.tables.leads.find((l: Row) => l.id === L1)?.agent_id === AGB && res.reassignedLeads === 1)
  check("sphere contact NEGATIVE: the agent-sourced contacts (sourced by users.id AND by agents.id) were NOT handed to the successor, even with disposition 'reassign'",
    C(C_SPHERE).agent_id === AGA && C(C_PAST).agent_id === AGA, { sphere: C(C_SPHERE).agent_id, past: C(C_PAST).agent_id })
  check("sphere contact POSITIVE: they are HELD — status archived, AI outreach paused, ISA re-engagement off, counted (2)",
    [C_SPHERE, C_PAST].every((id) => C(id).status === "archived" && C(id).ai_outreach_paused === true && C(id).isa_reengage_allowed === false) && res.archivedContacts === 2, res)
  check("the in-flight deal's client (agent-sourced) still moves WITH THE DEAL — the existing hard rule, recorded as the override (owner decision flagged in the report)",
    C(C_DEAL).agent_id === AGB && res.inFlightForcedReassign === 1)
  check("sphere partner POSITIVE: HELD — inactive with the hold note, counted (1)", P(P_SPHERE).active === false && isHeldForDepartedAgent(P(P_SPHERE)) && res.heldSpherePartners === 1, P(P_SPHERE))
  check("sphere partner NEGATIVE: no partner row names the successor", !mem.tables.referral_partners.some((p: Row) => p.agent_id === AGB))
  check("professional partners NEGATIVE (the bench stays as it was): paid, no-agreement AND 'informal'-agreement professional partners untouched — active, no hold note — and reported (3)",
    [P_PRO, P_NULL, P_INF].every((id) => P(id).active === true && !P(id).notes) && res.professionalPartnersKept === 3, res)
  check("another agent's sphere and another tenant's rows are untouched",
    C(C_OTHER).agent_id === AGX && C(C_OTHER).status === "active" && C(C_T2).agent_id === AGA && C(C_T2).status === "active" && P(P_X).active === true && P(P_T2).active === true)
  check("no successor re-introduction is proposed to a held sphere contact (only the brokerage contact and the in-flight client)",
    !G.__FXA.intros.includes(C_SPHERE) && !G.__FXA.intros.includes(C_PAST) && G.__FXA.intros.includes(C_SYS), G.__FXA.intros)
  const holds = (G.__FXA.emits as Row[]).filter((e) => e.event === "AGENT_DEACTIVATION_REASSIGN" && e.metadata?.action === "hold_for_departing_agent")
  check("LEDGER: every hold is audited on the same AGENT_DEACTIVATION_REASSIGN echo the reassignment uses — 2 contacts + 1 partner, to_agent null, custody 'agent', audit-only",
    holds.length === 3 && holds.filter((e) => e.entityType === "contact").map((e) => e.entityId).sort().join() === [C_SPHERE, C_PAST].sort().join() &&
    holds.some((e) => e.entityType === "referral_partner" && e.entityId === P_SPHERE) && holds.every((e) => e.metadata.to_agent === null && e.metadata.custody === "agent" && e.auditOnly === true), holds)
  check("LEDGER: the reassignment's own echo is still written for the brokerage contact (one ledger, two actions)",
    (G.__FXA.emits as Row[]).some((e) => e.entityId === C_SYS && e.metadata?.action === "reassign"))
  check("read access for the departed seat ends: users.status switched off with the agent row", mem.tables.users.find((x: Row) => x.id === UA)?.status !== "active" && mem.tables.agents.find((a: Row) => a.id === AGA)?.is_active === false)
  const found = sphereReassignedToSuccessor(mem.tables, { userId: UA, agentId: AGA }, AGB)
  check("FINDER over the result: no agent-sourced contact without a deal in flight sits with the successor", found.length === 0, found)
  const planted: Record<string, Row[]> = JSON.parse(JSON.stringify(mem.tables))
  planted.contacts.find((c) => c.id === C_SPHERE)!.agent_id = AGB
  control("POSITIVE CONTROL — a PLANTED sphere contact reassigned to the successor is caught", sphereReassignedToSuccessor(planted, { userId: UA, agentId: AGA }, AGB).includes(C_SPHERE))
  control("…and the in-flight client the deal carried is NOT a false positive (the finder knows the deal)", !sphereReassignedToSuccessor(planted, { userId: UA, agentId: AGA }, AGB).includes(C_DEAL))
  const again = await quiet(() => dea.executeAgentDeactivation(mem, { brokerageId: B, agentId: AGA, userId: UA, successorAgentId: AGB, actorUserId: UBO }))
  check("idempotent: a re-run holds nothing twice (0 contacts, 0 partners) and moves nothing", again.ok && again.archivedContacts === 0 && again.heldSpherePartners === 0 && again.reassignedContacts === 0, again)
  {
    const solo = world()
    solo.tables.contacts = solo.tables.contacts.filter((c: Row) => c.id !== C_SYS && c.id !== C_DEAL)
    solo.tables.leads = []; solo.tables.transactions = []
    G.__FXA.mem = solo
    const r = await quiet(() => dea.executeAgentDeactivation(solo, { brokerageId: B, agentId: AGA, userId: UA, successorAgentId: null, actorUserId: UBO }))
    check("an agent whose book is ALL theirs needs no successor: deactivated with everything held (the old 'reassign' needed one)", r.ok === true && r.archivedContacts === 2 && r.heldSpherePartners === 1, r)
    const refusedP = memSupabase({ ...world().tables }, { refuse: { referral_partners: "permission denied for table referral_partners" } })
    G.__FXA.mem = refusedP
    const rp = await quiet(() => dea.executeAgentDeactivation(refusedP, { brokerageId: B, agentId: AGA, userId: UA, successorAgentId: AGB, actorUserId: UBO }))
    check("NEGATIVE (said, never silent): a refused partner read holds nothing and REPORTS it in moveRefusals", rp.heldSpherePartners === 0 && rp.moveRefusals.some((m: string) => /referral_partners/.test(m)), rp)
  }
  const dSrc = src("lib/agents/agent-deactivation.ts")
  check("source (stripped): the agent-book branch no longer reads the disposition — executeAgentDeactivation decides custody without it",
    !/agentBookDisposition\s*===/.test(dSrc) && /const mustReassign = c\.ownership === "system_acquired" \|\| c\.hasActiveTransaction\s*\n/.test(dSrc))
  control("the disposition finder recognises the OLD branch", /agentBookDisposition\s*===/.test(`const mustReassign = c.ownership === "system_acquired" || c.hasActiveTransaction || agentBookDisposition === "reassign"`))
  const ui = src("app/dashboard/admin/agents/agent-offboarding-client.tsx")
  check("the off-boarding screen no longer offers 'Reassign to successor' for the agent's own book and says the agent keeps it",
    ui.length > 0 && !/Reassign to successor/.test(ui) && !/setDisposition\(/.test(ui) && /they keep it/.test(ui))

  // ═══ §E — the export carries identity + relationship + opt-outs, never consent / communications / deal documents ═══════
  section("§E · exportSponsorOwnItems — the existing agent-custody download now carries the sphere (driven)")
  const ex = await quiet(() => sc.exportSponsorOwnItems(mem, { offerId: OFFER, actor: { userId: UA, brokerageId: B } }, { now: () => NOW }))
  const items = ex.bundle?.items ?? {}
  const blob = JSON.stringify(items)
  const contacts: Row[] = items.sphere_contacts ?? []
  const partners: Row[] = items.sphere_partners ?? []
  const byEmail = (e: string) => contacts.find((c) => String(c.identity?.email).toLowerCase() === e)
  check("export POSITIVE: the 3 contacts the agent sourced in this tenant (held, past client, and the in-flight client — the relationship is theirs, the deal is not) and the 1 held sphere partner",
    ex.ok === true && contacts.length === 3 && !!byEmail("sphere@x.test") && !!byEmail("past@x.test") && !!byEmail("deal@x.test") && partners.length === 1 && partners[0].identity?.partner_name === "Pat Neighbor", ex.ok ? { c: contacts.map((c) => c.identity?.email), p: partners.map((p) => p.identity?.partner_name) } : ex)
  check("export POSITIVE (shape): each person is exactly identity + relationship + opt_outs",
    [...contacts, ...partners].every((x) => JSON.stringify(Object.keys(x).sort()) === JSON.stringify(["identity", "opt_outs", "relationship"])) && byEmail("past@x.test")?.relationship?.contact_type === "seller" && byEmail("sphere@x.test")?.relationship?.kind === "sourced_contact" && partners[0]?.relationship?.partner_type === SPHERE)
  check("export POSITIVE (opt-outs TRAVEL, copied): the sphere contact's email opt-out flag and its suppression row; the partner's SMS STOP (matched by phone across formats)",
    byEmail("sphere@x.test")?.opt_outs?.flags?.email_opt_out === true && byEmail("sphere@x.test")?.opt_outs?.suppressions?.some((s: Row) => s.channel === "email" && s.suppression_reason === "unsubscribed") &&
    partners[0]?.opt_outs?.suppressions?.some((s: Row) => s.channel === "sms" && s.suppression_reason === "stop"))
  check("opt-outs are COPIED, never moved: the former brokerage's suppression rows are all still there, and no row id travels",
    ex.ok === true && mem.tables.contact_suppression_list.length === 4 && !blob.includes(u("5", 1)) && !blob.includes(u("5", 2)))
  check("export NEGATIVE (consent never travels): no consent field, no consent row, no consent text, no consent IP",
    ex.ok === true && custodyLeaks(items).length === 0 && !blob.includes(CONSENT_TEXT) && !blob.includes("203.0.113.9") && mem.tables.contact_consent_events.length === 1, custodyLeaks(items))
  check("export NEGATIVE (communications and deal documents never travel; nor notes or financials)",
    ex.ok === true && !blob.includes(COMMS_BODY) && !blob.includes(DOC_NAME) && !blob.includes("private brokerage note") && !blob.includes("250000") && !blob.includes(TX))
  check("export NEGATIVE (the brokerage's and others' people never travel): the brokerage contact and its opt-out, another agent's sphere, the professional bench (an 'informal' title company included), another tenant, a deleted contact",
    ex.ok === true && !blob.includes("brokerage-lead@x.test") && !blob.includes("xans@x.test") && !blob.includes("lena@lender.test") && !blob.includes("ike@inspect.test") && !blob.includes("tia@title.test") && !blob.includes("xf@x.test") && !blob.includes("t2@x.test") && !blob.includes("otf@x.test") && !blob.includes("gone@x.test"))
  check("the receiving side is told: no consent arrives, ask again, apply every opt-out first", /NO marketing consent/.test(String(ex.bundle?.receiving_account)) && /opt-out/.test(String(ex.bundle?.receiving_account)))
  check("not_included names marketing consent, communications, deal uploads and the professional partners as staying with the brokerage",
    ["Marketing consent", "Communications", "Uploads tied", "Professional partners"].every((w) => (ex.bundle?.not_included ?? []).some((s: string) => s.startsWith(w) && /stays with the brokerage/.test(s))))
  const receipt = mem.tables.agent_action_ledger.find((l: Row) => l.action === "sponsor_conversion.export.download")
  check("LEDGER: the download leaves a receipt that counts what went and states 0 consent / communications / deal documents",
    !!receipt && receipt.status === "executed" && receipt.detail?.sphere_contacts === 3 && receipt.detail?.sphere_partners === 1 && receipt.detail?.consent_records_exported === 0 && receipt.detail?.communications_exported === 0 && receipt.detail?.deal_documents_exported === 0, receipt?.detail)
  // Planted INTO the real bundle (a stand-in person only when the download produced none, so the control still runs).
  const person = () => ({ identity: {}, relationship: {}, opt_outs: {} })
  const realOrStandIn = (items.sphere_contacts?.length && items.sphere_partners?.length) ? items : { ...items, sphere_contacts: [person()], sphere_partners: [person()] }
  const plantedBundle = JSON.parse(JSON.stringify(realOrStandIn))
  plantedBundle.sphere_contacts[0].identity.tcpa_consent = true
  control("POSITIVE CONTROL — a PLANTED consent field in the bundle is caught", custodyLeaks(plantedBundle).some((p) => /tcpa_consent/.test(p)))
  const plantedRow = JSON.parse(JSON.stringify(realOrStandIn))
  plantedRow.sphere_contacts[0].consent_events = [{ consent_type: "marketing", consented: true }]
  control("POSITIVE CONTROL — a PLANTED consent ROW in the bundle is caught", custodyLeaks(plantedRow).some((p) => /consent_events/.test(p)))
  const plantedComms = JSON.parse(JSON.stringify(realOrStandIn)); plantedComms.sphere_partners[0].communications = [{ body: "x" }]
  control("POSITIVE CONTROL — a PLANTED communication in the bundle is caught", custodyLeaks(plantedComms).length > 0)
  check("the column lists hold the rule: no consent, note, financial or deal column in any identity / opt-out list",
    ID_C.length > 0 && OPT_C.length > 0 && ID_P.length > 0 && [...ID_C, ...OPT_C, ...ID_P].every((c: string) => !FORBIDDEN_KEY.test(c) && !/income|credit|net_worth|equity|budget/.test(c)))
  const snap = raw("scripts/schema-snapshot.ts")
  const cols = (t: string) => new Set(((new RegExp(`^\\s*${t}: \\[([^\\]]*)\\]`, "m").exec(snap)?.[1]) ?? "").split(",").map((s) => s.trim().replace(/"/g, "")).filter(Boolean))
  const missing = [...ID_C, ...OPT_C].filter((c: string) => !cols("contacts").has(c)).concat(ID_P.filter((c: string) => !cols("referral_partners").has(c)))
  check("every column the export names is a LIVE column (schema snapshot) — a PGRST204-style refusal would export nothing", cols("contacts").size > 50 && ID_C.length > 0 && missing.length === 0, missing)
  control("the column finder rejects a made-up column", !cols("contacts").has("no_such_column_fxa"))
  {
    const refusedS = memSupabase({ ...mem.tables }, { refuse: { contact_suppression_list: "permission denied for table contact_suppression_list" }, unique: { agent_action_ledger: [["idempotency_key"]] } })
    const r = await quiet(() => sc.exportSponsorOwnItems(refusedS, { offerId: OFFER, actor: { userId: UA, brokerageId: B } }, { now: () => NOW }))
    check("export NEGATIVE (fail closed): when the opt-outs cannot be read NOTHING is exported — nobody arrives more permissive than they left", r.ok === false && !r.bundle && /opt-outs could not be read/.test(String(r.error)), r)
    const other = await quiet(() => sc.exportSponsorOwnItems(mem, { offerId: OFFER, actor: { userId: UX, brokerageId: B } }, { now: () => NOW }))
    check("export NEGATIVE: another agent cannot download this person's sphere", other.ok === false && other.code === "not_your_offer")
  }

  // ═══ §S — "sphere" is decided in ONE predicate (integrator corrections) ═════════════════════════════════════════════════
  section("§S · the sphere decision: one predicate, keyed on the partner type (so the integrator re-points one spot)")
  const SPHERE_FILES = ["lib/agents/agent-deactivation.ts", "lib/kernel/sponsor-conversion.ts", "lib/agents/agent-books.ts", "app/actions/agent-deactivation.ts", "app/dashboard/admin/agents/agent-offboarding-client.tsx"]
  /** FINDER over stripped source (§2): a comparison against a quoted 'sphere' or 'informal' (===, !==, .eq(col, value)) outside
   *  isSpherePartnerRow, ANY 'informal' comparison, or a read of the retired agreement marker. */
  const CMP = /(?:[!=]==?\s*["'`](sphere|informal)["'`])|(?:["'`](sphere|informal)["'`]\s*[!=]==?)|(?:\.(?:eq|neq)\(\s*["'`](?:partner_type|agreement_type)["'`]\s*,\s*["'`](sphere|informal)["'`])/g
  const sphereLeaks = (file: string, code: string): string[] => {
    const out: string[] = []
    const pred = code.indexOf("function isSpherePartnerRow(")
    const predEnd = pred >= 0 ? code.indexOf("\n}", pred) : -1
    for (const m of code.matchAll(CMP)) {
      const value = m[1] ?? m[2] ?? m[3]
      const at = m.index ?? 0
      if (value === "informal") out.push(`${file}: an 'informal' comparison at offset ${at} (the agreement is not the sphere signal)`)
      else if (!(pred >= 0 && at > pred && at < predEnd)) out.push(`${file}: a '${value}' comparison outside isSpherePartnerRow (offset ${at})`)
    }
    if (/SPHERE_PARTNER_AGREEMENT_TYPE/.test(code)) out.push(`${file}: reads the retired agreement marker`)
    return out
  }
  const leaks = SPHERE_FILES.flatMap((f) => sphereLeaks(f, src(f)))
  const dsrc = src("lib/agents/agent-deactivation.ts")
  const predAt = dsrc.indexOf("function isSpherePartnerRow(")
  const predBody = predAt >= 0 ? dsrc.slice(predAt, dsrc.indexOf("\n}", predAt)) : ""
  // The predicate keys on the TYPE: today the local comparison, after the merge FX-B's isSpherePartner — either is the rule.
  const keyedOnType = /partner_type\s*===\s*["'`]sphere["'`]/.test(predBody) || /\bisSpherePartner\(/.test(predBody)
  check("'sphere' is decided in exactly ONE predicate (isSpherePartnerRow), keyed on partner_type — no other comparison in the changed files, no 'informal' comparison, no read of the retired agreement marker",
    leaks.length === 0 && keyedOnType && !/agreement_type/.test(predBody), { leaks, predBody })
  control("POSITIVE CONTROL — a planted 'informal' agreement comparison is caught", sphereLeaks("specimen.ts", `const x = p.agreement_type === "informal"`).length > 0)
  control("POSITIVE CONTROL — a planted second 'sphere' decision outside the predicate is caught (=== and .eq both)",
    sphereLeaks("specimen.ts", `function isSpherePartnerRow(p) {\n  return p.partner_type === "sphere"\n}\nconst y = q.partner_type === "sphere"`).some((l) => /outside/.test(l)) &&
    sphereLeaks("specimen.ts", `await db.from("referral_partners").select("id").eq("partner_type", "sphere")`).some((l) => /outside/.test(l)))
  control("…and the predicate's own comparison is NOT a false positive", sphereLeaks("specimen.ts", `function isSpherePartnerRow(p) {\n  return p.partner_type === "sphere"\n}`).length === 0)

  // ═══ §R — the release door and the registration ═══════════════════════════════════════════════════════════════════════
  section("§R · the release door, and this proof's registration")
  const rel = await quiet(() => sc.requestSponsorItemsRelease(mem, { offerId: OFFER, actor: { userId: UA, brokerageId: B }, items: ["sphere_contacts"] }, { now: () => NOW }))
  check("sphere contacts are no longer asked of the brokerage: the request is refused as not_releasable ('already yours'), no task filed",
    rel.ok === false && rel.code === "not_releasable" && /already yours/.test(String(rel.error)) && !(mem.tables.tasks ?? []).some((t: Row) => t.source === "sponsor_conversion_release_request"), rel)
  const relP = await quiet(() => sc.requestSponsorItemsRelease(mem, { offerId: OFFER, actor: { userId: UA, brokerageId: B }, items: ["professional_partners"] }, { now: () => NOW }))
  check("the professional bench cannot be requested as portable either (former_brokerage)", relP.ok === false && relP.code === "not_releasable")
  const pkg = JSON.parse(raw("package.json"))
  check("package.json registers test:wave159-fx-a and the guard chain runs it (one && step)",
    pkg.scripts?.["test:wave159-fx-a"] === "tsx scripts/wave159-fx-a-guard.ts" && String(pkg.scripts?.guard ?? "").split(" && ").filter((s: string) => s.trim() === "npm run test:wave159-fx-a").length === 1)
  check("MAINTENANCE_DOMAINS names a data_steward proof owner for test:wave159-fx-a",
    /\{\s*manager:\s*"data_steward",\s*proof:\s*"test:wave159-fx-a"/.test(src("lib/kernel/manager-registry.ts")))

  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  console.log(` Denominator: ${passed + failed} checks, ${controls} of them positive / regression controls (every §E negative requires the download to have run). Blind spots: the`)
  console.log(" receiving account's import is NOT built here (no cross-tenant writer); a suppression row stored under a phone format other than")
  console.log(" raw / 10 digits / 1+10 / +1+10 is not fetched; partners have no consent column to leak (their opt-outs are suppression rows).")
  if (failed > 0) { console.log(" ✗ Failures:"); for (const f of fails) console.log(`   - ${f}`); process.exit(1) }
  console.log(" WAVE159_FX_A_PASS — the agent keeps their sphere and past clients; the brokerage keeps its leads and its professional bench")
}

main().catch((e) => { console.error(e); process.exit(1) })
