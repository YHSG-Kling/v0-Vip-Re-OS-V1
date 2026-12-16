/**
 * WAVE 158 · LANE 158A — owner / office-broker scope, departing-agent open-deal mobility, and the money that must not move.
 *
 * Owner rulings (verbatim): "owners should be tenant wide and brokers should be per location." and "there are times where the
 * agent can leave with their open deal to their new brokerage and/or team."
 *
 * DRIVES THE REAL MODULES over the in-memory database (scripts/in-memory-supabase.ts), loaded from W158A_ROOT (default: the
 * working tree) so the same file run against the wave's base tree shows which cases were red before the lane:
 *   · lib/auth/contact-access.ts assertCanActOnContact            (T01, T02, T45, W157 §9 #10)
 *   · lib/auth/deal-work-ownership.ts loadDealWorkAccess          (T01, T02, T45, the former TC after a move)
 *   · lib/kernel/brokerage-transfer.ts §6 deal mobility           (T02, T03, T04, T05, T06)
 *   · lib/kernel/brokerage-transfer.ts runBrokerageTransferMigration (W157 §9 #1 — unpaid source commission holds the adoption)
 *   · app/actions/buyer-offer/request-addendum-signatures.ts       (T46 — the TC's addendum, approved by the agent at the NEW brokerage)
 *   · supabase/migrations/m1201-deal-mobility-cases.sql + m1202 (stripped) (the table's vocabulary equals the module's)
 *   · lib/transactions/transaction-creation-gate.ts, driven through the move  (follow-up: the destination deal exists only after its gate allowed it)
 * W157 §9 #14 (an unplaced seat after a failed sponsor conversion) is driven in test:wave157-e §157X1 (its world); this guard
 * checks the named state exists in the stripped source only.
 *
 * Every negative has a positive control beside it. Nothing is written inside the repository; no clock-dated fixture is judged
 * against the real clock (the deals' dates are fixed strings that only decide "under contract").
 *
 * Run: NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-a-guard.ts
 * Red at base: W158A_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-a-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W158A_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const quiet = async (f: () => Promise<any>): Promise<any> => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l } }

// ── THE SEAMS (counted; data: modules read state from globalThis.__W158A) ─────────────────────────────────────────────────────
const G = globalThis as any
G.__W158A = { db: null as any, caller: null as any, ctx: null as any, choice: null as any, sandbox: null as any, readiness: new Map<string, boolean>(), events: [] as any[], signals: [] as any[], bytes: new Map<string, Uint8Array>(), uploads: [] as any[], authUser: null as any }
const S = "globalThis.__W158A"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": `export const createServiceClient = () => ${S}.db`,
  "@/lib/auth/require-caller": `export const requireCaller = async () => ${S}.caller; export const requireCallerTenant = async () => ${S}.caller`,
  "@/lib/integrations/resolve-esign-provider": `export const resolveESignChoice = async () => ${S}.choice; export const resolveESignProviderForActor = async () => { throw new Error('no provider') }`,
  "@/lib/agentic-os/connector-gateway": `export const PROVIDER_HEALTH_POLICY = {}; export const deriveProviderHealth = () => 'healthy'; export const loadProviderHealth = async () => null; export const callConnector = async (r) => { const b = ${S}.bytes.get(String(r.url).split('?')[0]); return b ? { ok: true, status: 200, data: Buffer.from(b), headers: {}, drift: null, error: null } : { ok: false, status: 404, data: null, headers: {}, drift: null, error: 'not found' } }`,
  "@/lib/storage/document-buckets": "export const GENERATED_DOCUMENT_BUCKET = 'generated-documents'; export const PERSONAL_VIDEO_BUCKET = 'personal-videos'; export const bucketClassReason = () => null; export const isDocumentClassBucket = () => true; export const issueBucketObjectUrl = async (c, p) => ({ ok: true, url: 'https://x.supabase.co/storage/v1/object/sign/' + p.bucket + '/' + p.objectPath + '?token=fresh', kind: 'signed', ttlSeconds: 3600 })",
  "@/lib/documents/upload-document": `export const uploadDocument = async (p) => { const id = globalThis.crypto.randomUUID(); ${S}.db.tables.documents.push({ id, brokerage_id: p.brokerageId, transaction_id: p.transactionId ?? null, storage_url: p.storageUrl, document_type: p.documentType, metadata: { file_name: p.fileName }, signature_completeness: null }); return { success: true, documentId: id } }`,
  "@/lib/compliance/agent-readiness-gate": `export const checkAgentTransactable = async () => ({ transactable: true, blockers: [], message: null })`,
  "@/lib/events/lifecycle-event-core": `export const recordLifecycleEvent = async (svc, brokerageId, input) => { ${S}.events.push({ brokerageId, ...input }); return { ok: true, eventId: 'e' + ${S}.events.length, deduped: false } }`,
  "@/lib/supabase/server": `export const createClient = async () => ({ auth: { getUser: async () => ({ data: { user: ${S}.authUser } }) } })`,
  "@/lib/kernel/manager-signals": `export const SIGNAL_HANDLERS = {}; export const consumeManagerSignals = async () => []; export const publishManagerSignal = async (input) => { ${S}.signals.push(input); return { ok: true, signalId: 's' + ${S}.signals.length } }`,
}
/** Bound to ONE importer, so no other module is handed a partial module. */
const PARENT_STUBS: Record<string, Record<string, string>> = {
  "lib/auth/contact-access.ts": {
    "@/lib/identity/get-agent-context": `export const getAgentContext = async () => ${S}.ctx`,
    "@/lib/platform/acting-context": "export const READ_ONLY_ACTING_ERROR = 'read-only impersonation'",
  },
  // §J drives the destination's compliance door; the offer bridge records the contract-date event through the kernel's lifecycle
  // writer, which takes the session client — here the same in-memory database.
  "lib/kernel/lifecycle.ts": { "@/lib/supabase/server": `export const createClient = async () => ${S}.db` },
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    for (const [p, stubs] of Object.entries(PARENT_STUBS)) if (parent.includes(p) && stubs[spec] !== undefined) return { url: dataUrl(stubs[spec]), shortCircuit: true }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href).catch((e) => ({ __err: String(e) } as any))

// ── ids (uuid-shaped: the doors validate them) ──────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BX = id("1", 3)
const L1 = id("2", 1), L2 = id("2", 2), LB = id("2", 3)
const U_OWN = id("a", 1), U_BRK1 = id("a", 2), U_ADM1 = id("a", 3), U_BADM2 = id("a", 4), U_OWN_NG = id("a", 5), U_TC1 = id("a", 6), U_STAFF1 = id("a", 7)
const U_AG1 = id("a", 8), U_AG2 = id("a", 9), U_CO = id("a", 10), U_BBO = id("a", 11), U_TCB = id("a", 12), U_XA = id("a", 13), U_BBADM = id("a", 14)
const AG1 = id("b", 1), AG2 = id("b", 2), AG1B = id("b", 3)
const TC1 = id("9", 1), TCB = id("9", 2)
const C1 = id("c", 1), C2 = id("c", 2), C0 = id("c", 3), CB_BUY = id("c", 4), CB_SELL = id("c", 5), C1_SELL = id("c", 6)
const D1 = id("e", 1), D2 = id("e", 2), D3 = id("e", 3), D4 = id("e", 4), D5 = id("e", 5), D_CLOSED = id("e", 6), D6 = id("e", 7), OFFER6 = id("4", 6), SDOC6 = id("f", 8), INV = id("3", 1), D7 = id("e", 8), OFFER7 = id("4", 7), SDOC7 = id("f", 11)
const CD1 = id("d", 1), CD2 = id("d", 2)
const DOC_ADD_B = id("f", 2), OFFER1 = id("4", 1), OFFER5 = id("4", 5), SDOC1 = id("f", 3), LADOC1 = id("f", 4), SDOC5 = id("f", 5), DISC_B = id("f", 6), U_COB = id("a", 15)
const fullSc = (parties: string[]) => ({ signatures: parties.map((p) => ({ signer_role: p, signed: true })), initials: parties.map((p) => ({ signer_role: p, all_required_initials_present: true })) })
const contractDoc = (docId: string, offerId: string, b: string, address: string, extra: Row = {}): Row => ({ id: docId, brokerage_id: b, transaction_id: null, classification: "signed_contract", classification_confidence: "high", scanned_at: "2026-11-01T13:00:00Z", scan_error: null, created_at: "2026-11-01T13:00:00Z", storage_url: `https://x.supabase.co/storage/v1/object/sign/documents/b/c/${docId}.pdf`, metadata: { linked_offer_id: offerId, file_name: "Purchase contract.pdf" }, signature_completeness: fullSc(["buyer", "seller"]), extracted_fields: { price: 500000, earnest_money_amount: 10000, closing_date: "2027-01-15", property_address: address }, ...extra })
const PATH = (d: string) => `https://x.supabase.co/storage/v1/object/sign/documents/b/c/${d}.pdf`

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, extra: Row = {}) => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, email: `${uid.slice(0, 8)}@${b.slice(0, 4)}.example`, first_name: t, last_name: uid.slice(-2), location_id: null, team_id: null, ...extra })
  return memSupabase({
    brokerages: [
      { id: BA, name: "Harbor Realty", plan_tier: "multi_location", status: "active", deleted_at: null, archived_at: null },
      { id: BB, name: "Bayside Realty", plan_tier: "brokerage", status: "active", deleted_at: null, archived_at: null },
      { id: BX, name: "Other Realty", plan_tier: "brokerage", status: "active", deleted_at: null, archived_at: null },
    ],
    locations: [{ id: L1, brokerage_id: BA, name: "North Office", status: "active" }, { id: L2, brokerage_id: BA, name: "South Office", status: "active" }, { id: LB, brokerage_id: BB, name: "Bayside HQ", status: "active" }],
    users: [
      usr(U_OWN, BA, "broker_owner"), usr(U_BRK1, BA, "broker", { location_id: L1 }), usr(U_ADM1, BA, "admin", { location_id: L1 }), usr(U_BADM2, BA, "broker_admin", { location_id: L2 }),
      usr(U_OWN_NG, BA, "broker_owner"), usr(U_TC1, BA, "tc"), usr(U_STAFF1, BA, "tc"), usr(U_AG1, BA, "agent", { location_id: L1 }), usr(U_AG2, BA, "agent", { location_id: L2 }),
      usr(U_CO, BA, "compliance_officer"), usr(U_BBO, BB, "broker_owner"), usr(U_BBADM, BB, "admin"), usr(U_TCB, BB, "tc"), usr(U_XA, BX, "admin"), usr(U_COB, BB, "compliance_officer"),
    ],
    organization_members: [
      { id: id("8", 1), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("8", 2), brokerage_id: BA, user_id: U_STAFF1, scope_kind: "location", location_id: L1, team_id: null, access_level: "member", revoked_at: null },
    ],
    agents: [
      { id: AG1, user_id: U_AG1, brokerage_id: BA, team_id: null, location_id: L1, is_active: true },
      { id: AG2, user_id: U_AG2, brokerage_id: BA, team_id: null, location_id: L2, is_active: true },
    ],
    teams: [], team_members: [], user_role_assignments: [], transaction_assignments: [],
    transaction_coordinators: [{ id: TC1, brokerage_id: BA, user_id: U_TC1, is_active: true, display_name: "Tia" }, { id: TCB, brokerage_id: BB, user_id: U_TCB, is_active: true, display_name: "Bay TC" }],
    contacts: [
      { id: C1, brokerage_id: BA, agent_id: AG1, team_id: null, location_id: L1, tc_user_id: U_STAFF1, first_name: "Bea", last_name: "Buyer", email: "bea@mail.example" },
      { id: C1_SELL, brokerage_id: BA, agent_id: AG1, team_id: null, location_id: L1, first_name: "Sam", last_name: "Seller", email: "sam@mail.example" },
      { id: C2, brokerage_id: BA, agent_id: AG2, team_id: null, location_id: L2, first_name: "Cy", last_name: "Client", email: "cy@mail.example" },
      { id: C0, brokerage_id: BA, agent_id: null, team_id: null, location_id: null, first_name: "Una", last_name: "Assigned", email: null },
    ],
    transactions: [
      { id: D1, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: AG2, coordinator_id: TC1, buyer_contact_id: C1, seller_contact_id: C1_SELL, property_address: "12 Oak St", property_state: "NY", purchase_price: 500000, commission_percentage: 3, contract_date: "2026-11-01", contract_closing_date: "2027-01-15", status: "active", stage: "UNDER_CONTRACT", deleted_at: null },
      { id: D2, brokerage_id: BA, agent_id: AG2, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, property_address: "9 South Rd", status: "active", stage: null, contract_date: null, deleted_at: null },
      { id: D3, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: null, coordinator_id: TC1, property_address: "3 Clean Ln", status: "active", stage: null, contract_date: null, deleted_at: null },
      { id: D4, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: null, coordinator_id: null, property_address: "4 Exclusive Ave", status: "active", stage: "UNDER_CONTRACT", contract_date: "2026-10-20", deleted_at: null },
      { id: D5, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: null, coordinator_id: null, property_address: "5 Rollback Ct", status: "active", stage: null, contract_date: null, deleted_at: null },
      { id: D6, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: null, coordinator_id: null, property_address: "7 Door Way", status: "active", stage: null, contract_date: null, deleted_at: null },
      { id: D7, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: null, coordinator_id: null, property_address: "9 Cap Ct", status: "active", stage: null, contract_date: null, deleted_at: null },
      { id: D_CLOSED, brokerage_id: BA, agent_id: AG1, buyer_agent_id: AG1, seller_agent_id: null, coordinator_id: null, property_address: "6 Done Dr", status: "closed", stage: "CLOSED", contract_date: "2026-06-01", deleted_at: null },
    ],
    commission_distributions: [
      { id: CD1, brokerage_id: BA, transaction_id: D1, agent_id: AG1, amount: 9000, status: "pending", paid_at: null, voided_at: null },
      { id: CD2, brokerage_id: BA, transaction_id: D1, agent_id: AG1, amount: 1500, status: "paid", paid_at: "2026-11-20T00:00:00Z", voided_at: null },
    ],
    deposits: [{ id: id("7", 1), brokerage_id: BA, transaction_id: D1, status: "held", amount: 10000 }],
    referrals: [], signature_requests: [],
    transaction_documents: [{ id: id("7", 2), brokerage_id: BA, transaction_id: D1, name: "Purchase contract (executed)" }],
    transaction_title_escrow: [{ id: id("7", 3), brokerage_id: BA, transaction_id: D1, company_name: "First Title" }],
    listing_agreements: [], buyer_broker_agreements: [], sponsor_conversion_offers: [], brokerage_transfer_requests: [], user_invitations: [],
    closing_disclosure_agreement: [{ id: id("7", 4), brokerage_id: BA, transaction_id: D1, agent_id: AG1, status: "submitted" }],
    tasks: [{ id: id("7", 5), brokerage_id: BA, transaction_id: D3, title: "Order inspection", status: "pending", priority: "medium", due_date: null, description: null }],
    deal_mobility_cases: [], notifications: [], agent_action_ledger: [], contract_term_versions: [], compliance_events: [], listings: [],
    // the former deal's executed contract file: the signed contract (carried) and the brokerage's own listing agreement (never carried)
    documents: [contractDoc(SDOC1, OFFER1, BA, "12 Oak St"), { ...contractDoc(LADOC1, OFFER1, BA, "12 Oak St"), classification: "listing_agreement", signature_completeness: fullSc(["seller", "agent"]), extracted_fields: { commission_rate: 6 } }, contractDoc(SDOC5, OFFER5, BA, "5 Rollback Ct"), contractDoc(SDOC6, OFFER6, BA, "7 Door Way"), contractDoc(SDOC7, OFFER7, BA, "9 Cap Ct")],
    activities: [{ id: id("5", 1), brokerage_id: BA, entity_type: "offer", entity_id: OFFER1, activity_type: "buyer.offer.compliance.passed", status: "completed", created_at: "2026-11-01T13:00:00Z" }],
    // the DESTINATION's own checklist (settings): an executed purchase contract is required
    brokerage_required_documents: [{ id: id("5", 2), brokerage_id: BB, classification: "signed_contract", is_required: true, deal_type: "buyer", scope_type: "brokerage", scope_id: BB, block_on_missing: true, state_code: null }],
    offers: [{ id: OFFER1, brokerage_id: BA, agent_id: AG1, contact_id: C1, listing_id: null, parent_offer_id: null, offer_type: "standard", current_round: 1, status: "accepted", buyer_signed_at: "2026-10-31T12:00:00Z", seller_signed_at: "2026-11-01T12:00:00Z", seller_response_type: "accepted", fully_signed_contract_received_at: "2026-11-01T12:00:00Z", compliance_passed_at: "2026-11-01T13:00:00Z", ready_for_compliance_at: "2026-11-01T13:00:00Z", offer_price: 500000, earnest_money: 10000, closing_date: "2027-01-15", property_address: "12 Oak St", transaction_id: D1, metadata: {}, created_at: "2026-10-30T12:00:00Z" },
      { id: OFFER5, brokerage_id: BA, agent_id: AG1, contact_id: null, listing_id: null, parent_offer_id: null, offer_type: "standard", current_round: 1, status: "accepted", buyer_signed_at: "2026-11-10T12:00:00Z", seller_signed_at: "2026-11-11T12:00:00Z", seller_response_type: "accepted", fully_signed_contract_received_at: "2026-11-11T12:00:00Z", compliance_passed_at: "2026-11-11T13:00:00Z", offer_price: 500000, earnest_money: 10000, closing_date: "2027-01-15", property_address: "5 Rollback Ct", transaction_id: D5, metadata: {}, created_at: "2026-11-09T12:00:00Z" },
      { id: OFFER6, brokerage_id: BA, agent_id: AG1, contact_id: null, listing_id: null, parent_offer_id: null, offer_type: "standard", current_round: 1, status: "accepted", buyer_signed_at: "2026-11-12T12:00:00Z", seller_signed_at: "2026-11-13T12:00:00Z", seller_response_type: "accepted", fully_signed_contract_received_at: "2026-11-13T12:00:00Z", compliance_passed_at: "2026-11-13T13:00:00Z", offer_price: 500000, earnest_money: 10000, closing_date: "2027-01-15", property_address: "7 Door Way", transaction_id: D6, metadata: {}, created_at: "2026-11-11T12:00:00Z" },
      { id: OFFER7, brokerage_id: BA, agent_id: AG1, contact_id: null, listing_id: null, parent_offer_id: null, offer_type: "standard", current_round: 1, status: "accepted", buyer_signed_at: "2026-11-12T12:00:00Z", seller_signed_at: "2026-11-13T12:00:00Z", seller_response_type: "accepted", fully_signed_contract_received_at: "2026-11-13T12:00:00Z", compliance_passed_at: "2026-11-13T13:00:00Z", offer_price: 500000, earnest_money: 10000, closing_date: "2027-01-15", property_address: "9 Cap Ct", transaction_id: D7, metadata: {}, created_at: "2026-11-11T12:00:00Z" }], transaction_participants: [], document_field_extractions: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], agents: [["user_id"]], transactions: [["brokerage_id", "offer_id"]] } })
}

const db = () => G.__W158A.db as MemClient
const T = (t: string): Row[] => db().tables[t] ?? []
const seat = (uid: string) => T("users").find((u) => u.id === uid)!
const asCtx = (uid: string | null) => {
  if (!uid) { G.__W158A.ctx = { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: null, isImpersonating: false, impersonationMode: null, impersonatorUserId: null }; return }
  const u = seat(uid); const a = T("agents").find((x) => x.user_id === uid && x.brokerage_id === u.brokerage_id)
  G.__W158A.ctx = { isAuthenticated: true, userId: uid, agentId: a?.id ?? null, brokerageId: u.brokerage_id, userType: u.user_type, isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
}
const as = (uid: string, userType: string, brokerageId: string) => { G.__W158A.caller = { ok: true, userId: uid, brokerageId, userType, platformRole: null, teamId: null } }

/** A client whose writes to ONE table are refused (RLS-shaped), every other table untouched. */
function refusingWrites(base: MemClient, table: string, ops: Array<"update" | "delete" | "insert">): MemClient {
  const refused = memSupabase({}, { refuse: { [table]: `permission denied for table ${table}` } }) as any
  return new Proxy(base as any, {
    get(target, prop) {
      if (prop !== "from") return target[prop]
      return (t: string) => {
        const b = target.from(t)
        if (t !== table) return b
        for (const op of ops) b[op] = (...args: any[]) => refused.from(t)[op](...args)
        return b
      }
    },
  }) as MemClient
}

async function main() {
  const ca = await load("lib/auth/contact-access.ts")
  const dw = await load("lib/auth/deal-work-ownership.ts")
  const bt = await load("lib/kernel/brokerage-transfer.ts")
  const D = await load("app/actions/buyer-offer/request-addendum-signatures.ts")
  const GT = await load("lib/offers/governing-terms.ts")
  check("0 the product modules load from this tree", !ca.__err && !dw.__err && !bt.__err && !D.__err && !GT.__err, ca.__err ?? dw.__err ?? bt.__err ?? D.__err ?? GT.__err)
  if (ca.__err || dw.__err || bt.__err) return finish()
  G.__W158A.db = world()

  const contact = async (uid: string | null, cid: string, mem: MemClient = db()) => { const keep = G.__W158A.db; G.__W158A.db = mem; asCtx(uid); try { return await quiet(() => ca.assertCanActOnContact(cid, { intent: "read" })) } finally { G.__W158A.db = keep } }
  const deal = async (uid: string, tx: string, mem: MemClient = db()) => { const u = seat(uid); const r = await quiet(() => dw.loadDealWorkAccess(mem, { userId: uid, brokerageId: u.brokerage_id, userType: u.user_type, transactionId: tx })); return r }
  const reads = async (uid: string, tx: string) => { const r = await deal(uid, tx); return r?.ok === true && r.access.capabilities.read === true }

  // ═══ §A T01 / T45 / W157 #10 — the owner is tenant-wide, an office broker / admin is per office ═══════════════════════════
  section("§A T01 · T45 · #10 — owners tenant-wide, brokers and admins per office (the one record-gate scope)")
  const own1 = await contact(U_OWN, C1), own2 = await contact(U_OWN, C2), own0 = await contact(U_OWN, C0)
  check("T01 POSITIVE — the tenant OWNER (tenant leadership grant) acts on office 1's, office 2's and an office-less Contact", own1.ok && own2.ok && own0.ok, { own1, own2, own0 })
  check("T01 POSITIVE — the owner reads both offices' deals (tenant_admin)", (await reads(U_OWN, D1)) && (await reads(U_OWN, D2)))
  const b1 = await contact(U_BRK1, C1), b2 = await contact(U_BRK1, C2)
  check("T01 POSITIVE — office 1's broker acts on an office-1 Contact", b1.ok === true, b1)
  check("T01 NEGATIVE — office 1's broker is REFUSED office 2's Contact, in words naming the office assignment", b2.ok === false && /office outside your assignment/.test(b2.error ?? ""), b2)
  const bd1 = await deal(U_BRK1, D3), bd2 = await deal(U_BRK1, D2)
  check("T01 deals — office 1's broker oversees an office-1 deal (tenant_admin) and holds NO role on office 2's deal", bd1?.access?.roles?.includes("tenant_admin") && bd2?.ok === true && bd2.access.role === "none", { bd1: bd1?.access?.roles, bd2: bd2?.access?.roles })
  const a1 = await contact(U_ADM1, C1), ba2 = await contact(U_BADM2, C2)
  check("#10 / T45 POSITIVE — an ADMIN (office 1) and a BROKER_ADMIN (office 2) are ADMITTED to their own office's Contact (both were refused outright at base)", a1.ok === true && ba2.ok === true, { a1, ba2 })
  const a1x = await contact(U_ADM1, C2), ba2x = await contact(U_BADM2, C1)
  check("#10 / T45 NEGATIVE — the same admin and broker_admin are refused the OTHER office's Contact", a1x.ok === false && ba2x.ok === false, { a1x, ba2x })
  check("T45 the agent acts on their own Contact and not on another office's agent's Contact; the compliance officer reviews tenant-wide (documented exception)",
    (await contact(U_AG1, C1)).ok === true && (await contact(U_AG1, C2)).ok === false && (await contact(U_CO, C1)).ok === true && (await contact(U_CO, C2)).ok === true)
  const ng = await contact(U_OWN_NG, C2)
  check("T01 MEASURED — a broker_owner WITHOUT a tenant leadership grant or office in a multi-office tenant is NOT widened by title (C34: 'owner' is a recorded grant, not a user_type); refused in words naming the owner's Settings door",
    ng.ok === false && /Settings → Offices/.test(ng.error ?? ""), ng)
  const noOffice = await contact(U_BRK1, C0)
  check("T01 an office broker is refused a Contact assigned to NO office, in words that say why (the owner can act on it — control above)", noOffice.ok === false && /not assigned to any office/.test(noOffice.error ?? ""), noOffice)
  // single-office control: in BB (one office) the roster admin stays tenant-wide
  T("contacts").push({ id: CB_BUY, brokerage_id: BB, agent_id: null, team_id: null, location_id: null, first_name: "Bob", last_name: "Bay", email: "bob@mail.example" })
  check("T01 CONTROL — in a single-office tenant an admin stays tenant-wide (nothing to narrow; no existing tenant is locked out)", (await contact(U_BBADM, CB_BUY)).ok === true)

  // ═══ §B T02 — off-office, off-tenant and delegated-staff attacks are denied; every refused read fails closed ══════════════
  section("§B T02 — off-office, off-tenant and delegated-staff attacks are denied")
  check("T02 NEGATIVE — another tenant's admin is refused this tenant's Contact and holds no role on its deal", (await contact(U_XA, C1)).ok === false && (await deal(U_XA, D1))?.access?.role === "none")
  const staffOwn = await contact(U_STAFF1, C1), staffOther = await contact(U_STAFF1, C2)
  // WAVE 159 RESUME (lane 159A3, owner ruling OC-5): a coordinator works ONLY the Contacts explicitly assigned to them — the
  // positive half REPLACES the office-membership admission it pinned (C1 is assigned to U_STAFF1 by contacts.tc_user_id);
  // the negative half stands (office 2's Contact is not assigned to them).
  check("T02 DELEGATED STAFF — an office-1 coordinator acts on the Contact ASSIGNED to them (positive) and is refused office 2's unassigned Contact (negative)", staffOwn.ok === true && staffOther.ok === false, { staffOwn, staffOther })
  const heldLoc = memSupabase(db().tables, { refuse: { locations: "permission denied for table locations" } })
  const heldC = await contact(U_OWN, C1, heldLoc), heldD = await deal(U_BRK1, D3, heldLoc)
  check("T02 FAIL CLOSED — when the offices cannot be read, even the owner's Contact and the office broker's deal are held (positive twins in §A)", heldC.ok === false && /could not be read/.test(heldC.error ?? "") && heldD?.ok === false, { heldC, heldD })
  const heldOm = memSupabase(db().tables, { refuse: { organization_members: "permission denied for table organization_members" } })
  check("T02 FAIL CLOSED — when the leadership grants cannot be read, the owner is held (never widened by default)", (await contact(U_OWN, C1, heldOm)).ok === false)

  // ═══ §C T06 — three paths, never conflated ═══════════════════════════════════════════════════════════════════════════════
  section("§C T06 — team change, sponsored conversion and a brokerage move are three paths")
  const classify = bt.classifyAgentMovePath
  if (typeof classify !== "function" || typeof bt.openDealMobilityCase !== "function") {
    check("T06 the move classifier and the deal-mobility doors exist", false, "ABSENT AT THIS TREE")
    await tail(bt)
    return finish()
  }
  check("T06 classify — same brokerage → team_change; a sponsored seat → sponsored_conversion WHATEVER the destination; another brokerage → independent_move",
    classify({ sourceBrokerageId: BA, targetBrokerageId: BA, sponsoredSeat: false }) === "team_change" && classify({ sourceBrokerageId: BA, targetBrokerageId: BB, sponsoredSeat: true }) === "sponsored_conversion" && classify({ sourceBrokerageId: BA, targetBrokerageId: BB, sponsoredSeat: false }) === "independent_move")
  const deps = { now: () => new Date("2026-12-03T12:00:00Z"), notifyAdmins: async (_c: any, b: string, n: any) => { G.__W158A.events.push({ admins: b, ...n }); return 2 }, notifyStaff: async (_c: any, n: any) => { G.__W158A.events.push({ staff: true, ...n }); return 1 } }
  const actorA = (uid: string) => ({ userId: uid, brokerageId: seat(uid).brokerage_id })
  const teamMove = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_AG1), transactionId: D3, targetBrokerageId: BA }, deps))
  check("T06 NEGATIVE — a TEAM CHANGE inside the brokerage opens no deal case (the deal does not move), said in words", teamMove.ok === false && /team change/.test(teamMove.error ?? "") && T("deal_mobility_cases").length === 0, teamMove)
  T("sponsor_conversion_offers").push({ id: id("6", 1), brokerage_id: BA, subject_user_id: U_AG2, status: "offered", subject_kind: "agent" })
  const sponsored = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_AG2), transactionId: D2, targetBrokerageId: BB }, deps))
  check("T06 NEGATIVE — a SPONSORED seat's deal is decided on the conversion offer, not here (payment conversion ≠ deal transfer)", sponsored.ok === false && /sponsored/.test(sponsored.error ?? "") && T("deal_mobility_cases").length === 0, sponsored)
  T("sponsor_conversion_offers").length = 0

  // ═══ §D T05 — a held or denied move leaves the contract intact ═══════════════════════════════════════════════════════════
  section("§D T05 · T02 — missing facts hold; a denial retains; nothing moves either way")
  const snapshot = () => JSON.stringify({ tx: T("transactions").filter((t) => t.brokerage_id === BA), cd: T("commission_distributions"), cda: T("closing_disclosure_agreement"), docs: T("transaction_documents"), dep: T("deposits") })
  const before = snapshot()
  const offTenant = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_XA), transactionId: D1, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  const offOffice = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BADM2), transactionId: D1, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  const staffOpen = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_STAFF1), transactionId: D1, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  const notAgent = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_AG2), transactionId: D3, targetBrokerageId: BB }, deps))
  check("T02 NEGATIVE — another tenant's admin, an OTHER office's broker_admin, delegated staff and an agent not on the deal cannot open a case; zero cases",
    !offTenant.ok && !offOffice.ok && /outside your assignment/.test(offOffice.error ?? "") && !staffOpen.ok && /supervising broker/.test(staffOpen.error ?? "") && !notAgent.ok && T("deal_mobility_cases").length === 0, { offTenant, offOffice, staffOpen, notAgent })
  // ── THE INVITATION (second follow-up): a case opens only on the destination's OPEN transfer request for THIS agent out of THIS brokerage ──
  const invRow = (over: Row = {}): Row => ({ id: INV, brokerage_id: BB, source_brokerage_id: BA, target_brokerage_id: BB, subject_user_id: U_AG1, initiated_by_user_id: U_BBO, target_role: "agent", status: "requested", consented_at: null, completed_at: null, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", ...over })
  const invAttempt = async (rows: Row[]) => {
    T("brokerage_transfer_requests").length = 0; T("brokerage_transfer_requests").push(...rows)
    const ev0 = G.__W158A.events.length, n0 = T("notifications").length
    const r = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_AG1), transactionId: D1, targetBrokerageId: BB }, deps))
    return { r, toldDest: G.__W158A.events.slice(ev0).some((e: any) => e.admins === BB) || T("notifications").length !== n0 }
  }
  const noInv = await invAttempt([])
  const otherAgent = await invAttempt([invRow({ subject_user_id: U_AG2 })])
  const otherDest = await invAttempt([invRow({ brokerage_id: BX, target_brokerage_id: BX, initiated_by_user_id: U_XA })])
  const otherSrc = await invAttempt([invRow({ source_brokerage_id: BX })])
  const closedInv = await invAttempt(["cancelled", "declined", "failed", "completed"].map((s, i) => invRow({ id: id("3", 10 + i), status: s })))
  const invNegs = { noInv, otherAgent, otherDest, otherSrc, closedInv }
  check("INVITATION NEGATIVE — no transfer request; a request for a DIFFERENT agent; a request from a DIFFERENT destination brokerage; a request out of a different source; and only closed requests (cancelled / declined / failed / completed): each REFUSED in plain words, zero cases, the destination told nothing",
    Object.values(invNegs).every((x) => x.r.ok === false && /has not invited this agent/.test(x.r.error ?? "") && /not contacted/.test(x.r.error ?? "") && !x.toldDest) && T("deal_mobility_cases").length === 0, Object.fromEntries(Object.entries(invNegs).map(([k, v]) => [k, [v.r.ok, v.r.error, v.toldDest]])))
  // fixture reset (a no-op here; at a base without the invitation rule the refused attempts DID open a case — clear it so the
  // rest of the run measures the rest, not this one cascade)
  const resetCases = () => { T("deal_mobility_cases").length = 0; for (let i = T("agent_action_ledger").length - 1; i >= 0; i--) if (T("agent_action_ledger")[i].action === "deal.mobility.open") T("agent_action_ledger").splice(i, 1) }
  resetCases()
  // ── PROOF (b), the integrator's ruling: the destination's ORDINARY USER INVITATION of the agent's own email on file ──
  T("brokerage_transfer_requests").length = 0
  const AG1_EMAIL = String(seat(U_AG1).email)
  const UI = id("3", 40)
  const uiRow = (over: Row = {}): Row => ({ id: UI, brokerage_id: BB, email: AG1_EMAIL, status: "pending", expires_at: "2026-12-20T00:00:00Z", accepted_at: null, accepted_user_id: null, invited_by: U_BBO, team_id: null, user_type: "agent", first_name: "agent", last_name: "08", created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", ...over })
  const refuseTable = (table: string): MemClient => { const refused = memSupabase({}, { refuse: { [table]: `permission denied for table ${table}` } }) as any; return new Proxy(db() as any, { get(t, prop) { return prop !== "from" ? t[prop] : (tb: string) => (tb === table ? refused.from(tb) : t.from(tb)) } }) as MemClient }
  const uiAttempt = async (rows: Row[], o: { client?: MemClient; input?: Row } = {}) => {
    T("user_invitations").length = 0; T("user_invitations").push(...rows)
    const ev0 = G.__W158A.events.length, n0 = T("notifications").length
    const r = await quiet(() => bt.openDealMobilityCase(o.client ?? db(), { actor: actorA(U_AG1), transactionId: D1, targetBrokerageId: BB, ...(o.input ?? {}) } as any, deps))
    const out = { r, cases: T("deal_mobility_cases").length, toldDest: G.__W158A.events.slice(ev0).some((e: any) => e.admins === BB) || T("notifications").length !== n0 }
    return out
  }
  const uiNegs = {
    revoked: await uiAttempt([uiRow({ status: "revoked" })]),
    expiredByDate: await uiAttempt([uiRow({ expires_at: "2026-12-01T00:00:00Z" })]),
    expiredStatus: await uiAttempt([uiRow({ status: "expired" })]),
    failed: await uiAttempt([uiRow({ status: "failed" })]),
    acceptedNoUser: await uiAttempt([uiRow({ status: "accepted", accepted_at: "2026-12-02T12:00:00Z" })]),
    otherBrokerage: await uiAttempt([uiRow({ brokerage_id: BX, invited_by: U_XA })]),
    otherEmail: await uiAttempt([uiRow({ email: "someone.else@mail.example" })]),
    callerSuppliedEmail: await uiAttempt([uiRow({ email: "forged.choice@mail.example" })], { input: { email: "forged.choice@mail.example", agentEmail: "forged.choice@mail.example" } }),
  }
  check("PROOF (b) NEGATIVE — a revoked, an expired-by-date, an expired, a failed and an accepted-without-its-user invitation; another brokerage's invitation; an invitation for a different email; and an email the CALLER supplied in the input (ignored — the email on file is read): each REFUSED in the same plain words, zero cases, the destination told nothing",
    Object.values(uiNegs).every((x) => x.r.ok === false && /has not invited this agent/.test(x.r.error ?? "") && /not contacted/.test(x.r.error ?? "") && x.cases === 0 && !x.toldDest), Object.fromEntries(Object.entries(uiNegs).map(([k, v]) => [k, [v.r.ok, v.cases, v.toldDest, String(v.r.error ?? "").slice(0, 60)]])))
  const uiBlind = await uiAttempt([uiRow()], { client: refuseTable("user_invitations") })
  check("PROOF (b) FAIL CLOSED — when the destination's invitations cannot be read the case is REFUSED saying they could not be read (never read as 'no invitation', never as proof); zero cases, the destination told nothing",
    uiBlind.r.ok === false && /could not read the destination's invitations/i.test(uiBlind.r.error ?? "") && !/has not invited/.test(uiBlind.r.error ?? "") && uiBlind.cases === 0 && !uiBlind.toldDest, uiBlind.r)
  const uiPending = await uiAttempt([uiRow({ email: `  ${AG1_EMAIL.toUpperCase()} ` })])
  const pc = uiPending.r.case
  check("PROOF (b) POSITIVE (pending, unexpired; the invitation's email differs only in case and spaces) — the case opens; transfer_request_id is NULL and facts.destination_invitation names the evidence (kind user_invitation, its id, its status, when it was read)",
    uiPending.r.ok === true && pc?.transfer_request_id === null && pc?.facts?.destination_invitation?.kind === "user_invitation" && pc?.facts?.destination_invitation?.id === UI && pc?.facts?.destination_invitation?.status === "pending" && !!pc?.facts?.destination_invitation?.read_at, { ok: uiPending.r.ok, err: uiPending.r.error, facts: pc?.facts })
  const stillOpen = pc ? await quiet(() => bt.reevaluateDealMobilityCase(db(), { actor: actorA(U_AG1), caseId: pc.id }, deps)) : null
  T("user_invitations")[0].status = "revoked"
  const revokedLater = pc ? await quiet(() => bt.reevaluateDealMobilityCase(db(), { actor: actorA(U_AG1), caseId: pc.id }, deps)) : null
  check("PROOF (b) RE-EVALUATED — while the invitation stands the case reads it as open (positive control); once it is REVOKED the case is HELD naming the invitation, and the recorded evidence is kept on the case",
    stillOpen?.ok === true && stillOpen.case?.facts?.invitationOpen === true && revokedLater?.ok === true && revokedLater.case?.facts?.invitationOpen === false && /invitation/.test((revokedLater.decision?.reasons ?? []).join(" ")) && revokedLater.case?.facts?.destination_invitation?.id === UI, { s: stillOpen?.case?.facts?.invitationOpen, r: revokedLater?.case?.facts?.invitationOpen, err: revokedLater?.error })
  resetCases()
  const uiAccepted = await uiAttempt([uiRow({ status: "accepted", accepted_at: "2026-12-02T12:00:00Z", accepted_user_id: U_AG1, expires_at: "2026-11-01T00:00:00Z" })])
  check("PROOF (b) POSITIVE (accepted, with its user; its old expiry is irrelevant once accepted) — the case opens on it, transfer_request_id NULL, the accepted invitation recorded as the evidence",
    uiAccepted.r.ok === true && uiAccepted.r.case?.transfer_request_id === null && uiAccepted.r.case?.facts?.destination_invitation?.id === UI && uiAccepted.r.case?.facts?.destination_invitation?.status === "accepted", { ok: uiAccepted.r.ok, err: uiAccepted.r.error })
  resetCases()
  T("user_invitations").length = 0
  T("brokerage_transfer_requests").length = 0
  T("brokerage_transfer_requests").push(invRow())   // THE destination's open request — status read from OPEN_TRANSFER_STATUSES
  const opened = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_AG1), transactionId: D1, targetBrokerageId: BB }, deps))
  const caseId = opened.case?.id
  check("INVITATION POSITIVE — with the destination's open request for this agent the case opens and stores that request's id in transfer_request_id", opened.ok === true && opened.case?.transfer_request_id === INV, { ok: opened.ok, err: opened.error, tr: opened.case?.transfer_request_id })
  check("T05 OPEN — the departing agent opens ONE case for ONE deal; with nothing attested it is HELD, every missing fact named (former + new attestation, client authorization, a seat at the new brokerage, the money acknowledgement)",
    opened.ok && opened.case.status === "held" && opened.decision.decision === "held_for_approval" && ["former supervising broker", "new supervising broker", "client's authorization", "no seat in the destination", "acknowledgement"].every((k) => opened.decision.reasons.join(" ").includes(k)), opened)
  check("T05 the money and the client agreement are REFERRED to their managers (finance_manager, compliance_officer); deal_coordinator owns the case", opened.decision?.owner === "deal_coordinator" && opened.decision.referrals.some((r: any) => r.to === "finance_manager") && opened.decision.referrals.some((r: any) => r.to === "compliance_officer"))
  const dup = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_OWN), transactionId: D1, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  check("T05 ONE CASE PER DEAL — a second case for the same deal is refused", dup.ok === false && /one case per deal/.test(dup.error ?? ""), dup)
  const modelAtt = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_OWN), caseId, contractPermitsTransfer: "yes", supervisionReleased: true, obligationsAcknowledged: true, statement: "Drafted by the assistant for the broker.", origin: "model" }, deps))
  check("T02 NEGATIVE — an attestation produced by a MODEL is refused outright (an attestation is the broker's own act)", modelAtt.ok === false && /cannot attest/.test(modelAtt.error ?? "") && !T("deal_mobility_cases")[0]?.attestations?.former, modelAtt)
  const wrongSide = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BADM2), caseId, contractPermitsTransfer: "yes", statement: "I release this deal to the agent." }, deps))
  check("T02 NEGATIVE — the OTHER office's broker_admin cannot attest for the former brokerage (office scope)", wrongSide.ok === false && /outside your assignment/.test(wrongSide.error ?? ""), wrongSide)
  const xAtt = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_XA), caseId, contractPermitsTransfer: "yes", statement: "I attest for a brokerage I am not in." }, deps))
  check("T02 NEGATIVE — a third brokerage's admin cannot attest on either side", xAtt.ok === false && /other brokerages/.test(xAtt.error ?? ""), xAtt)
  check("T05 nothing moved under the holds and refusals: the former brokerage's deals, commission lines, CDA, documents and deposits are byte-identical; no deal in the destination",
    snapshot() === before && !T("transactions").some((t) => t.brokerage_id === BB))
  // a denial retains
  const opened4 = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BRK1), transactionId: D4, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  const deny4 = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BRK1), caseId: opened4.case?.id, contractPermitsTransfer: "no", statement: "The exclusive agreement does not permit assignment." }, deps))
  check("T05 DENIED — the former broker attests the client agreement does NOT permit transfer: the case is RETAINED at the former brokerage (compliance referral) and the deal is untouched",
    deny4.ok && deny4.case.status === "retained" && deny4.decision.decision === "retain_at_former_brokerage" && deny4.decision.referrals.some((r: any) => r.to === "compliance_officer") && T("transactions").find((t) => t.id === D4)?.status === "active", deny4)
  const closedCase = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_AG1), transactionId: D_CLOSED, targetBrokerageId: BB }, deps))
  check("T05 a CLOSED deal is the former brokerage's record and is retained there", closedCase.ok && closedCase.case.status === "retained" && T("transactions").find((t) => t.id === D_CLOSED)?.status === "closed", closedCase)
  // two more cases opened BEFORE the agent leaves (the office broker names the agent): a clean deal (§E) and the rollback probe (§F)
  const op3 = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BRK1), transactionId: D3, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  const op5 = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BRK1), transactionId: D5, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  const op6 = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BRK1), transactionId: D6, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))   // the adoption probe (§J)
  const op7 = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BRK1), transactionId: D7, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))   // the loop-stop probe (§F)
  check("T03 the former OFFICE broker opens cases for the agent's other deals (scope: the agent works out of office 1)", op3.ok === true && op5.ok === true && op6.ok === true && op7.ok === true, { op3, op5, op6, op7 })

  // ═══ §E T03 / T04 — the approved deal moves; the former brokerage keeps its evidence and earned payouts ══════════════════
  section("§E T03 · T04 — an approved deal moves; the old brokerage keeps immutable evidence and earned money")
  const attF = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BRK1), caseId, contractPermitsTransfer: "yes", supervisionReleased: true, obligationsAcknowledged: true, statement: "Released: the agent may take this deal; our commission line stays with us." }, deps))
  check("T03 the former office broker attests in person (session) — still held: the new broker, the client and the seat are missing", attF.ok && attF.case.status === "held" && attF.case.attestations?.former?.method === "session" && /new supervising broker/.test(attF.decision.reasons.join(" ")), attF)
  // THE AGENT JOINS THE NEW BROKERAGE (as lib/kernel/users.ts createOrRepairUserDomainRecords does — the former row is kept, unlinked)
  const oldRow = T("agents").find((a) => a.id === AG1)!; oldRow.user_id = null; oldRow.is_active = false
  T("agents").push({ id: AG1B, user_id: U_AG1, brokerage_id: BB, team_id: null, location_id: LB, is_active: true }); seat(U_AG1).brokerage_id = BB; seat(U_AG1).location_id = LB
  const attN = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BBO), caseId, contractPermitsTransfer: "unknown", statement: "Bayside supervises this agent and accepts the deal." }, deps))
  check("T03 the new broker attests — still held until the CLIENT's authorization (with evidence) is recorded", attN.ok && attN.case.status === "held" && /client's authorization/.test(attN.decision.reasons.join(" ")), attN)
  const authModel = await quiet(() => bt.recordDealMobilityClientAuthorization(db(), { actor: actorA(U_AG1), caseId, evidenceRef: "doc:auth-1", origin: "model" }, deps))
  check("T02 NEGATIVE — a client authorization a model produced is refused", authModel.ok === false, authModel)
  const ledgerBefore = T("agent_action_ledger").length
  // ── the destination's creation gate (wave 156's rule, follow-up): nothing exists in the destination until it allowed it ──
  const srcEvidence = () => JSON.stringify({ o: T("offers").filter((o) => o.brokerage_id === BA), d: T("documents").filter((d) => d.brokerage_id === BA), a: T("activities").filter((a) => a.brokerage_id === BA) })
  const srcBefore = srcEvidence()
  const bbDeals = () => T("transactions").filter((t) => t.brokerage_id === BB).length
  const reqs = (r: any): string[] => (r?.creationGate?.refusals ?? []).map((x: any) => x.requirement)
  const msgs = (r: any): string => (r?.creationGate?.refusals ?? []).map((x: any) => x.message).join(" ")
  // the live ledger column's DEFAULT 1 (the in-memory insert has no defaults) — a refused claim is re-claimable on the next attempt
  const reev = (client: MemClient, uid: string, cid: string) => { for (const r of T("agent_action_ledger")) r.attempts ??= 1; return quiet(() => bt.reevaluateDealMobilityCase(client, { actor: actorA(uid), caseId: cid }, deps)) }
  const passDestCompliance = (offerId: string) => { const o = T("offers").find((x) => x.id === offerId); if (!o) return; o.compliance_passed_at = "2026-12-03T13:00:00Z"; o.ready_for_compliance_at = "2026-12-03T13:00:00Z"; T("activities").push({ id: id("5", 90 + T("activities").length), brokerage_id: BB, entity_type: "offer", entity_id: offerId, activity_type: "buyer.offer.compliance.passed", status: "completed", created_by: U_COB, created_at: "2026-12-03T13:00:00Z" }) }
  const refusingRead = (base: MemClient, table: string): MemClient => { const refused = memSupabase({}, { refuse: { [table]: `permission denied for table ${table}` } }) as any; return new Proxy(base as any, { get(t, prop) { return prop !== "from" ? t[prop] : (tb: string) => (tb === table ? refused.from(tb) : t.from(tb)) } }) as MemClient }
  const evGate = G.__W158A.events.length
  const authR = await quiet(() => bt.recordDealMobilityClientAuthorization(db(), { actor: actorA(U_AG1), caseId, evidenceRef: "signed client letter 2026-12-02 (doc ref CL-77)" }, deps))
  const st = authR.case?.staged_evidence
  const copyO = T("offers").find((o) => o.id === st?.offer_id)
  check("GATE — with every fact recorded the move does NOT create a deal yet: the destination's creation gate refuses (its compliance review has not passed on the contract) and the case WAITS in the named state awaiting_destination_compliance; nothing created, the original NOT archived",
    authR.ok && authR.case.status === "awaiting_destination_compliance" && reqs(authR).includes("compliance_good") && bbDeals() === 0 && T("transactions").find((t) => t.id === D1)?.status === "active", { status: authR.case?.status, reqs: reqs(authR), err: authR.error })
  check("GATE — the refusal is RECORDED on the case in the gate's own words (reasons + facts.creation_gate) and BOTH brokerages' admins are told",
    (authR.case?.reasons ?? []).some((x: string) => /Transaction creation refused \(deal mobility\)/.test(x)) && authR.case?.facts?.creation_gate?.requirements?.includes("compliance_good") && G.__W158A.events.slice(evGate).some((e: any) => e.admins === BA && /waiting/.test(e.title ?? "")) && G.__W158A.events.slice(evGate).some((e: any) => e.admins === BB && /waiting/.test(e.title ?? "")), authR.case?.reasons)
  check("EVIDENCE TRAVEL — the governing executed offer is COPIED into the destination, lineage-stamped (source brokerage, offer, case), with NO party id of the former brokerage (contact, listing, envelope) and the signature stamps as written",
    !!copyO && copyO.brokerage_id === BB && copyO.metadata?.carried_from?.offer_id === OFFER1 && copyO.metadata?.carried_from?.brokerage_id === BA && copyO.metadata?.carried_from?.deal_mobility_case_id === caseId && copyO.contact_id == null && copyO.listing_id == null && copyO.buyer_signed_at === "2026-10-31T12:00:00Z" && copyO.transaction_id == null && st?.source_offer_id === OFFER1, copyO)
  check("NEVER MINTED — the copy carries NO compliance stamp and the mover wrote NO compliance-passed event in the destination (only the destination's own review may)",
    !!copyO && copyO.compliance_passed_at == null && copyO.ready_for_compliance_at == null && !T("activities").some((a) => a.brokerage_id === BB || a.entity_id === copyO?.id), { cp: copyO?.compliance_passed_at })
  const copiedDocs = T("documents").filter((d) => (st?.document_ids ?? []).includes(d.id))
  check("EVIDENCE TRAVEL — the signed contract is copied with its signatures and initials, re-linked to the destination's offer, naming the source document; the former brokerage's LISTING AGREEMENT is NOT copied (recorded as not carried, with why)",
    copiedDocs.length === 1 && copiedDocs[0].brokerage_id === BB && copiedDocs[0].classification === "signed_contract" && copiedDocs[0].metadata?.linked_offer_id === copyO?.id && copiedDocs[0].metadata?.carried_from?.document_id === SDOC1 && (st?.not_carried ?? []).some((n: any) => n.source_document_id === LADOC1 && /former brokerage/.test(n.why)) && !T("documents").some((d) => d.brokerage_id === BB && d.classification === "listing_agreement"), { copiedDocs: copiedDocs.length, nc: st?.not_carried })
  check("T04 the former brokerage's originals (offer, documents, its own compliance record) are byte-identical — only read", srcEvidence() === srcBefore)
  // (b) the destination's compliance officer passes ITS review on ITS copy (written as the compliance door writes it — the door is not driven)
  passDestCompliance(String(copyO?.id))
  if (copyO) copyO.fully_signed_contract_received_at = null
  const notExec = await reev(db(), U_BBO, caseId)
  check("GATE NEGATIVE — an offer that is NOT fully executed is refused (fully_executed), nothing created, the original intact", notExec.ok && notExec.case.status === "awaiting_destination_compliance" && reqs(notExec).includes("fully_executed") && bbDeals() === 0 && T("transactions").find((t) => t.id === D1)?.status === "active", { reqs: reqs(notExec), err: notExec.error })
  if (copyO) copyO.fully_signed_contract_received_at = "2026-11-01T12:00:00Z"
  T("brokerage_required_documents").push({ id: id("5", 3), brokerage_id: BB, classification: "disclosure", is_required: true, deal_type: "buyer", scope_type: "brokerage", scope_id: BB, block_on_missing: true, state_code: null })
  const missDoc = await reev(db(), U_BBO, caseId)
  check("GATE NEGATIVE — a document the DESTINATION's checklist requires is missing: refused NAMING it (required_documents_present: Disclosure), nothing created", missDoc.ok && reqs(missDoc).includes("required_documents_present") && /disclosure/i.test(msgs(missDoc)) && bbDeals() === 0, { reqs: reqs(missDoc), m: msgs(missDoc).slice(0, 300) })
  T("documents").push({ ...contractDoc(DISC_B, String(copyO?.id), BB, "12 Oak St"), classification: "disclosure", extracted_fields: {}, signature_completeness: { signatures: [{ signer_role: "buyer", signed: true }, { signer_role: "seller", signed: true }], initials: [{ signer_role: "buyer", all_required_initials_present: true }, { signer_role: "seller", all_required_initials_present: false }] } })
  const noIni = await reev(db(), U_BBO, caseId)
  check("GATE NEGATIVE — un-evidenced initials (the seller's page initials) are refused (initials_complete, naming the document), nothing created", noIni.ok && reqs(noIni).includes("initials_complete") && /seller initials/.test(msgs(noIni)) && bbDeals() === 0, { reqs: reqs(noIni), m: msgs(noIni).slice(0, 300) })
  T("documents").find((d) => d.id === DISC_B)!.signature_completeness = fullSc(["buyer", "seller"])
  const blind1 = await reev(refusingRead(db(), "brokerage_required_documents"), U_BBO, caseId)
  const blind2 = await reev(refusingRead(db(), "activities"), U_BBO, caseId)
  check("GATE FAIL CLOSED — when the destination's checklist or its compliance ledger cannot be read the gate could not run: REFUSED (gate_could_not_run), never passed, nothing created", blind1.ok && reqs(blind1).includes("gate_could_not_run") && blind2.ok && reqs(blind2).includes("gate_could_not_run") && bbDeals() === 0, { b1: reqs(blind1), b2: reqs(blind2), e1: blind1.error, e2: blind2.error })
  const caseRow = T("deal_mobility_cases").find((c) => c.id === caseId)!
  const realStaged = caseRow.staged_evidence
  caseRow.staged_evidence = { ...realStaged, offer_id: OFFER1 }
  const foreign = await reev(db(), U_BBO, caseId)
  caseRow.staged_evidence = realStaged
  check("GATE NEGATIVE — ANOTHER TENANT's offer id put where the destination's copy belongs is refused (the gate re-reads the offer's brokerage), nothing created, that offer untouched", foreign.ok && reqs(foreign).includes("gate_could_not_run") && /different brokerage/.test(msgs(foreign)) && bbDeals() === 0 && T("offers").find((o) => o.id === OFFER1)?.transaction_id === D1, { reqs: reqs(foreign), m: msgs(foreign).slice(0, 200) })
  const invNow = T("brokerage_transfer_requests").find((r) => r.id === INV)
  if (invNow) invNow.status = "cancelled"
  const withdrawn = await reev(db(), U_BBO, caseId)
  if (invNow) invNow.status = "requested"
  check("INVITATION WITHDRAWN — once the destination's request is no longer open the case is HELD naming it (the gate is never reached), nothing created, the original active, the staged copy kept",
    withdrawn.ok && withdrawn.decision?.decision === "held_for_approval" && /invitation/.test((withdrawn.decision?.reasons ?? []).join(" ")) && withdrawn.case?.facts?.invitationOpen === false && bbDeals() === 0 && T("transactions").find((t) => t.id === D1)?.status === "active" && !!withdrawn.case?.staged_evidence?.offer_id, { ok: withdrawn.ok, err: withdrawn.error, dec: withdrawn.decision?.reasons })
  const preExec = { ...T("deal_mobility_cases").find((c) => c.id === caseId)! }
  const auth = await reev(db(), U_BBO, caseId)
  const newDeal = T("transactions").find((t) => t.brokerage_id === BB)
  check("GATE POSITIVE — once the destination's own review passed and its file is complete, the gate ALLOWS and only then the new deal exists, linked to the destination's reviewed copy; the receipt names the gate's evidence (compliance stamp + event, both sides' execution)",
    auth.ok && auth.case?.status === "executed" && !!newDeal && newDeal.offer_id === copyO?.id && copyO?.transaction_id === newDeal.id && auth.case?.lineage?.creation_gate?.allowed === true && (auth.case?.lineage?.creation_gate?.compliance_evidence ?? []).some((x: string) => /compliance_passed_at=2026-12-03/.test(x)) && (auth.case?.lineage?.creation_gate?.compliance_evidence ?? []).some((x: string) => /buyer\.offer\.compliance\.passed/.test(x)) && (auth.case?.lineage?.creation_gate?.execution_evidence ?? []).length >= 2, { status: auth.case?.status, err: auth.error, gate: auth.case?.lineage?.creation_gate })
  const ledgerRows = T("agent_action_ledger").filter((r) => r.action === "deal.mobility.execute" && JSON.stringify(r).includes(String(caseId)))
  const heldRows = ledgerRows.filter((r) => r.status !== "executed")
  check("GATE ORDER — every attempt the destination's gate HELD settled as a hold, never as executed and never as a failure (skipped, outcome gate_held, the gate's reason kept); exactly ONE executed settle, on the attempt the gate allowed; no deal behind any held attempt (each asserted above); every held attempt advanced the case's hold epoch (one claim per epoch, no clock in the key)",
    ledgerRows.filter((r) => r.status === "executed").length === 1 && heldRows.length >= 6 && heldRows.every((r) => r.status === "skipped" && r.outcome === "gate_held" && !!r.error) && new Set(ledgerRows.map((r) => r.idempotency_key)).size === ledgerRows.length && ledgerRows.every((r) => /:hold\d+$/.test(String(r.idempotency_key))) && Number(T("deal_mobility_cases").find((c) => c.id === caseId)?.facts?.gate_holds) === heldRows.length,
    ledgerRows.map((r) => [r.status, r.outcome, r.attempts, String(r.idempotency_key).split(":").pop()]))
  check("T03 EXECUTED — the decision is SPLIT (under contract, money and documents stay): a NEW active case in the new brokerage, the agent's side re-pointed to their new seat",
    auth.ok && auth.case.status === "executed" && auth.decision.decision === "split_archived_copy_and_new_active_case" && !!newDeal && newDeal.id !== D1 && newDeal.agent_id === AG1B && newDeal.buyer_agent_id === AG1B && newDeal.status === "active" && newDeal.property_address === "12 Oak St" && newDeal.purchase_price === 500000, { auth, newDeal })
  check("T03 the OTHER side's agent (another agent of the former brokerage), the former brokerage's contacts, its listing and its TC are NOT carried", !!newDeal && newDeal.seller_agent_id === null && newDeal.coordinator_id === null && !newDeal.buyer_contact_id && !newDeal.seller_contact_id && !newDeal.listing_id)
  check("T03 LINEAGE — the case records source → new deal, both tenants, who executed it, the copied offer and documents beside their sources; the ledger holds the execution (FINANCIAL, deal_coordinator)",
    auth.case?.target_transaction_id === newDeal?.id && auth.case?.lineage?.source_transaction_id === D1 && auth.case?.lineage?.target_brokerage_id === BB && auth.case?.lineage?.source_offer_id === OFFER1 && (auth.case?.lineage?.source_document_ids ?? []).includes(SDOC1) && T("agent_action_ledger").length > ledgerBefore, auth.case?.lineage)
  const src = T("transactions").find((t) => t.id === D1)!
  check("T04 the former brokerage KEEPS the original deal — ARCHIVED, never deleted, still in its tenant", !!src && src.status === "archived" && src.brokerage_id === BA)
  check("T04 its commission lines (the unpaid one AND the paid payout), CDA, documents and trust deposit are byte-identical and still in the former brokerage",
    JSON.stringify(JSON.parse(before).cd) === JSON.stringify(T("commission_distributions")) && JSON.stringify(JSON.parse(before).cda) === JSON.stringify(T("closing_disclosure_agreement")) && JSON.stringify(JSON.parse(before).docs) === JSON.stringify(T("transaction_documents")) && JSON.stringify(JSON.parse(before).dep) === JSON.stringify(T("deposits")))
  check("T04 / #12 NO DUPLICATE MONEY — the new brokerage has no commission line, CDA, deposit or document for the new case (they come from its own signed terms)",
    !T("commission_distributions").some((r) => r.brokerage_id === BB) && !T("closing_disclosure_agreement").some((r) => r.brokerage_id === BB) && !T("deposits").some((r) => r.brokerage_id === BB) && !T("transaction_documents").some((r) => r.brokerage_id === BB))
  check("T03 EXACTLY ONE ACTIVE CONTROLLING DEAL — of the two rows, only the new case is live", [src, newDeal].filter((t) => t && t.status !== "archived").length === 1)
  check("T04 the former settlement graph is unchanged in place: the archived deal's agent and the unpaid line's payee are the former brokerage's agents row", src.agent_id === AG1 && T("commission_distributions").find((r) => r.id === CD1)?.agent_id === AG1 && T("agents").find((a) => a.id === AG1)?.brokerage_id === BA)
  // the former TC / vendors lose access to the new case
  const oldTcNew = await deal(U_TC1, String(newDeal?.id)), oldTcOld = await deal(U_TC1, D1)
  check("T03 the former brokerage's TC holds NO role on the new case (another tenant), and still READS the archived original (the evidence it worked)", oldTcNew?.ok === true && oldTcNew.access.role === "none" && oldTcOld?.ok === true && oldTcOld.access.capabilities.read === true && oldTcOld.access.capabilities.assist === false, { oldTcNew: oldTcNew?.access?.role, oldTcOld: oldTcOld?.access?.capabilities })
  const agNew = await deal(U_AG1, String(newDeal?.id))
  check("T03 the agent, now at the new brokerage, OWNS the new case (owning_agent, actAsAgent)", agNew?.ok === true && agNew.access.roles.includes("owning_agent") && agNew.access.capabilities.actAsAgent === true, agNew?.access)
  check("NOTICES — the agent belled at the new brokerage, the former and the new admins told (receipts on the case), and a person in the destination tasked to tell the title company (never contacted automatically)",
    auth.case?.notices?.agent === true && auth.case?.notices?.former_admins === 2 && auth.case?.notices?.new_admins === 2 && typeof auth.case?.notices?.settlement_party_task === "string" && T("tasks").some((t) => t.brokerage_id === BB && /title company/.test(t.title ?? "")), auth.case?.notices)
  const replay = await quiet(() => bt.evaluateDealMobility(db(), auth.case, actorA(U_AG1), deps))
  check("IDEMPOTENT — re-evaluating an executed case moves nothing (one new deal)", replay.ok && T("transactions").filter((t) => t.brokerage_id === BB).length === 1)
  for (const r of T("agent_action_ledger")) r.attempts ??= 1
  const stale = await quiet(() => bt.evaluateDealMobility(db(), preExec, actorA(U_BBO), deps))
  check("IDEMPOTENT — a SECOND EXECUTION from the stale pre-execution case row creates no second deal (the ledger replays; the copy already became that deal)", stale.ok === false && bbDeals() === 1 && T("offers").filter((o) => o.brokerage_id === BB).length === 1, { stale })
  // the seller-side question (158F's net sheet): the destination reads NO agreement for the moved deal — it executes its own
  const AC = await load("lib/calculators/agreed-commission.ts")
  if (AC.__err) check("the agreed-commission reader loads", false, AC.__err)
  else {
    const none = await quiet(() => AC.signedCommissionForDeal(BB, String(newDeal?.id), 500000))
    const LX = id("2", 9)
    T("listing_agreements").push({ id: id("5", 80), brokerage_id: BB, listing_id: LX, listing_commission_rate: 2.5, buyer_commission_rate: 2.5, total_commission_rate: 5, commission_is_flat_fee: false, commission_flat_amount: null, fully_executed_at: "2026-12-03T14:00:00Z" })
    if (newDeal) newDeal.listing_id = LX
    const own = await quiet(() => AC.signedCommissionForDeal(BB, String(newDeal?.id), 500000))
    if (newDeal) newDeal.listing_id = null; T("listing_agreements").length = 0
    check("LISTING AGREEMENT NEGATIVE — the destination's net-sheet reader finds NO signed commission for the moved deal (the former brokerage's agreement is neither copied nor linked); POSITIVE CONTROL: the same reader finds the destination's OWN executed agreement once one exists",
      none === null && !!own && own.listingRatePct === 5 && !T("documents").some((d) => d.brokerage_id === BB && d.classification === "listing_agreement"), { none, own })
  }

  // transfer_as_active: a clean deal moves as active with its open tasks
  const late = await quiet(() => bt.openDealMobilityCase(db(), { actor: actorA(U_BRK1), transactionId: D_CLOSED, targetBrokerageId: BB, subjectUserId: U_AG1 }, deps))
  check("MEASURED LIMIT — once the agent has left (their former row unlinked), a NEW case cannot name them on a former deal: cases are opened before the move (said in words)", late.ok === false && /must be an agent on this deal/.test(late.error ?? ""), late)
  if (op3.ok) {
    await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BRK1), caseId: op3.case.id, contractPermitsTransfer: "yes", statement: "Nothing signed; the agent may take this listing lead." }, deps))
    const ex3 = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BBO), caseId: op3.case.id, contractPermitsTransfer: "unknown", statement: "Bayside accepts it as an active case." }, deps))
    check("GATE NEGATIVE (transfer_as_active) — a deal with NO executed contract cannot become a destination deal: the gate refuses in its own words (no accepted offer), the case is HELD, nothing created, the deal and its open task stay at the former brokerage",
      ex3.ok && ex3.case?.status === "held" && reqs(ex3).includes("compliance_good") && /no accepted offer/.test(msgs(ex3)) && !ex3.case?.target_transaction_id && T("transactions").find((t) => t.id === D3)?.status === "active" && !T("tasks").some((t) => t.brokerage_id === BB && t.title === "Order inspection") && ex3.case?.staged_evidence?.offer_id === null, { status: ex3.case?.status, reqs: reqs(ex3), err: ex3.error })
  }

  // ═══ §F rollback / reconcile — one active controlling deal, or the named state ═══════════════════════════════════════════
  section("§F rollback and reconcile — never two live deals without a named state")
  await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BRK1), caseId: op5.case?.id, contractPermitsTransfer: "yes", statement: "Released for transfer to Bayside." }, deps))
  const bbCount = () => T("transactions").filter((t) => t.brokerage_id === BB).length
  const n0 = bbCount()
  const att5 = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BBO), caseId: op5.case?.id, contractPermitsTransfer: "unknown", statement: "Bayside accepts the deal." }, deps))
  const st5 = att5.case?.staged_evidence
  check("§F setup — the contract is staged in the destination and waits on its compliance review", att5.ok && att5.case?.status === "awaiting_destination_compliance" && !!st5?.offer_id && (st5?.document_ids ?? []).length === 1 && bbCount() === n0, { status: att5.case?.status, err: att5.error })
  passDestCompliance(String(st5?.offer_id))
  T("documents").push({ ...contractDoc(id("f", 7), String(st5?.offer_id), BB, "5 Rollback Ct"), classification: "disclosure", extracted_fields: {} })   // the destination's own required disclosure
  // the source row cannot be archived (refused) but the new row can be removed → ROLLBACK WHOLE, nothing moved
  const noArchive = refusingWrites(db(), "transactions", ["update"])
  for (const r of T("agent_action_ledger")) r.attempts ??= 1
  const rb = await reev(noArchive, U_BBO, op5.case?.id)
  const copy5 = T("offers").find((o) => o.id === st5?.offer_id), doc5 = T("documents").find((d) => d.id === st5?.document_ids?.[0])
  check("ROLLBACK — the gate allowed, the new case was created, the original cannot be archived: the new case is REMOVED again and the copied offer and document DETACHED (counted), the original is untouched, the move says nothing moved",
    rb.ok === false && /nothing moved/.test(rb.error ?? "") && /1 offer, 1 document/.test(rb.error ?? "") && bbCount() === n0 && T("transactions").find((t) => t.id === D5)?.status === "active" && copy5?.transaction_id == null && doc5?.transaction_id == null, rb)
  // neither archive nor delete works → RECONCILE (named state, both brokerages and platform staff told)
  const stuck = refusingWrites(db(), "transactions", ["update", "delete"])
  const evBefore = G.__W158A.events.length
  for (const r of T("agent_action_ledger")) r.attempts ??= 1   // the live column's DEFAULT 1 (the in-memory insert has no defaults)
  const cur5 = T("deal_mobility_cases").find((c) => c.id === op5.case?.id)
  const rc = await quiet(() => bt.evaluateDealMobility(stuck, cur5, actorA(U_BBO), deps))
  const c5 = T("deal_mobility_cases").find((c) => c.id === op5.case?.id)
  const told = G.__W158A.events.slice(evBefore)
  check("RECONCILE — when the new case cannot be removed either, the case is marked reconcile_required with the new deal's id, and BOTH brokerages' admins and platform staff are told",
    rc.ok === false && /reconcil/.test(rc.error ?? "") && c5?.status === "reconcile_required" && !!c5?.target_transaction_id && told.some((e: any) => e.admins === BA) && told.some((e: any) => e.admins === BB) && told.some((e: any) => e.staff), { rc, status: c5?.status })
  const after = await quiet(() => bt.evaluateDealMobility(db(), c5, actorA(U_BBO), deps))
  check("RECONCILE is terminal for the rail — nothing else happens to the case until support reconciles it", after.ok === false && /reconcil/.test(after.error ?? ""))
  // LOOP STOP (lane 158L's cap, T54): a REAL failure repeated unchanged is stopped at the third; a hold never counts toward it
  const case7 = op7.case?.id
  await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BRK1), caseId: case7, contractPermitsTransfer: "yes", supervisionReleased: true, obligationsAcknowledged: true, statement: "Released: 9 Cap Ct." }, deps))
  let a7 = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BBO), caseId: case7, contractPermitsTransfer: "unknown", statement: "Bayside accepts 9 Cap Ct." }, deps))
  if (a7.ok && a7.case?.status === "held") a7 = await quiet(() => bt.recordDealMobilityClientAuthorization(db(), { actor: actorA(U_AG1), caseId: case7, evidenceRef: "signed client letter 2026-12-02 (doc ref CL-79)" }, deps))
  const st7 = a7.case?.staged_evidence
  passDestCompliance(String(st7?.offer_id))
  T("documents").push({ ...contractDoc(id("f", 12), String(st7?.offer_id), BB, "9 Cap Ct"), classification: "disclosure", extracted_fields: {} })
  const noInsert = refusingWrites(db(), "transactions", ["insert"])
  const bb7 = () => T("transactions").filter((t) => t.brokerage_id === BB).length
  const n7 = bb7()
  const tries: any[] = []
  for (let k = 0; k < 4; k++) tries.push(await reev(noInsert, U_BBO, case7))
  const row7 = T("agent_action_ledger").filter((r) => r.action === "deal.mobility.execute" && JSON.stringify(r).includes(String(case7)) && r.status === "failed")
  check("LOOP STOP POSITIVE CONTROL — the first three tries REACH the destination insert and fail on it (the insert's own error, not the cap), each settled failed on ONE key, nothing created, the original active",
    a7.case?.status === "awaiting_destination_compliance" && tries.slice(0, 3).every((t) => t.ok === false && /could not be created in the destination/.test(t.error ?? "") && !/loop_stopped/.test(t.error ?? "")) && row7.length === 1 && Number(row7[0]?.attempts) >= 3, { tries: tries.map((t) => t.error), row7: row7.map((r) => [r.attempts, r.outcome]) })
  check("LOOP STOP NEGATIVE — the FOURTH unchanged try is refused by lane 158L's cap (loop_stopped, the row stamped for the OS health supervisor): nothing created in the destination, the source NOT archived, the case not executed",
    tries[3]?.ok === false && /loop_stopped/.test(tries[3]?.error ?? "") && row7[0]?.outcome === "loop_stopped" && bb7() === n7 && T("transactions").find((t) => t.id === D7)?.status === "active" && T("deal_mobility_cases").find((c) => c.id === case7)?.status !== "executed", { err: tries[3]?.error, outcome: row7[0]?.outcome })

  // ═══ §G T46 — the TC's addendum, approved at its exact version by the agent AFTER the move ═══════════════════════════════
  section("§G T46 — a TC addendum is approved at its exact version after the agent moves")
  if (D.__err || GT.__err) check("T46 the addendum doors load", false, D.__err ?? GT.__err)
  else if (!T("transactions").some((t) => t.id === auth.case?.target_transaction_id)) check("T46 the moved deal exists to amend (it is created only once the destination gate allowed it, §E)", false, auth?.error ?? auth?.__threw ?? auth?.case?.status)
  else {
    const nd = T("transactions").find((t) => t.id === auth.case?.target_transaction_id)!
    // the NEW brokerage records its own client and assigns its own coordinator
    T("contacts").push({ id: CB_SELL, brokerage_id: BB, agent_id: AG1B, first_name: "Sam", last_name: "Seller", email: "sam@mail.example" })
    T("contacts").find((c) => c.id === CB_BUY)!.agent_id = AG1B; T("contacts").find((c) => c.id === CB_BUY)!.email = "bea@mail.example"
    nd.buyer_contact_id = CB_BUY; nd.seller_contact_id = CB_SELL; nd.coordinator_id = TCB
    T("documents").push({ id: DOC_ADD_B, brokerage_id: BB, transaction_id: nd.id, storage_url: `${PATH(DOC_ADD_B)}?token=x`, metadata: { file_name: "Addendum 1.pdf" }, signature_completeness: null })
    G.__W158A.bytes.set(PATH(DOC_ADD_B), new TextEncoder().encode("unsigned addendum v1"))
    const carried = T("offers").find((o) => o.brokerage_id === BB && o.transaction_id === nd.id)
    check("T46 THE CONTRACT AS WRITTEN — the governing executed offer is carried to the new case (its terms and signature stamps; NOT the former brokerage's contact, listing or envelope), with where it came from; the original offer stays with the former brokerage",
      !!carried && carried.id !== OFFER1 && carried.offer_price === 500000 && carried.status === "accepted" && carried.contact_id == null && carried.agent_id === AG1B && carried.metadata?.carried_from?.offer_id === OFFER1 && auth.case?.lineage?.carried_offer_id === carried.id && T("offers").find((o) => o.id === OFFER1)?.brokerage_id === BA, carried)
    const gov = await quiet(() => GT.governingContractTerms(db(), BB, { transactionId: nd.id }))
    check("T46 the ONE reader sees an executed contract governing the new case in the new brokerage (offer_price 500000)", gov.ok === true && !!gov.governing.governingVersion && gov.governing.values.offer_price === 500000, gov.governing?.governingVersion ?? gov)
    G.__W158A.choice = { ok: true, kind: "api", providerName: "docusign", resolved: { credentialId: null, resolvedScope: "platform", isDefault: true } }
    as(U_TC1, "tc", BA)
    const oldTc = await quiet(() => D.proposeContractAddendum({ transactionId: nd.id, kind: "addendum", documentId: DOC_ADD_B, terms: { closing_date: "2027-02-01" } }))
    check("T46 NEGATIVE — the FORMER brokerage's TC cannot propose an addendum on the new case", oldTc.success === false, oldTc)
    as(U_TCB, "tc", BB)
    const prop = await quiet(() => D.proposeContractAddendum({ transactionId: nd.id, kind: "addendum", documentId: DOC_ADD_B, terms: { closing_date: "2027-02-01" } }))
    check("T46 the NEW brokerage's assigned TC proposes the addendum on the new case", prop.success === true && !!prop.versionId, prop)
    const sub = prop.versionId ? await quiet(() => D.submitAddendumForAgentApproval({ versionId: prop.versionId })) : { success: false }
    check("T46 the TC submits the exact revision for the agent's approval (a sha256 digest of the packet, signers and terms)", sub.success === true && /^[0-9a-f]{64}$/.test(sub.digest ?? ""), sub)
    as(U_OWN, "broker_owner", BA)
    const formerApprove = await quiet(() => D.decideAddendumAgentApproval({ versionId: prop.versionId, decision: "approve", digest: sub.digest }))
    check("T46 NEGATIVE — the FORMER brokerage's owner cannot approve it (not on file for their account)", formerApprove.success === false, formerApprove)
    as(U_AG1, "agent", BB)
    const forged = await quiet(() => D.decideAddendumAgentApproval({ versionId: prop.versionId, decision: "approve", digest: "0".repeat(64) }))
    check("T46 NEGATIVE — a digest that is not the exact version is refused", forged.success === false, forged)
    const rev = await quiet(() => D.reviewAddendumSignatureRequest({ versionId: prop.versionId }))
    const ok = await quiet(() => D.decideAddendumAgentApproval({ versionId: prop.versionId, decision: "approve", digest: rev.review?.agentReview?.currentDigest }))
    const rec = T("contract_term_versions").find((v) => v.id === prop.versionId)?.evidence?.agent_review
    check("T46 POSITIVE — the agent, from their NEW brokerage, approves the EXACT version: recorded approved_by the agent, basis assigned_agent, the digest the TC submitted, on the new deal and tenant",
      ok.success === true && rec?.state === "approved" && rec?.approved_by === U_AG1 && rec?.approver_basis === "assigned_agent" && rec?.digest === sub.digest && rec?.transaction_id === nd.id && rec?.brokerage_id === BB, { ok, rev: rev.error ?? rev.review?.agentReview ?? rev, rec: rec?.state })
  }

  // ═══ §J ADOPTION — the destination's own compliance door made the deal from THIS case's copy: adopt it, never a second ═══════
  section("§J adoption — the deal the destination's compliance door created is adopted (verified), never duplicated, never foreign")
  const case6 = op6.case?.id
  await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BRK1), caseId: case6, contractPermitsTransfer: "yes", supervisionReleased: true, obligationsAcknowledged: true, statement: "Released: the agent may take 7 Door Way." }, deps))
  let a6 = await quiet(() => bt.attestDealMobility(db(), { actor: actorA(U_BBO), caseId: case6, contractPermitsTransfer: "unknown", statement: "Bayside accepts 7 Door Way." }, deps))
  if (a6.ok && a6.case?.status === "held") a6 = await quiet(() => bt.recordDealMobilityClientAuthorization(db(), { actor: actorA(U_AG1), caseId: case6, evidenceRef: "signed client letter 2026-12-02 (doc ref CL-78)" }, deps))
  const st6 = a6.case?.staged_evidence
  const copy6 = T("offers").find((o) => o.id === st6?.offer_id)
  check("§J setup — the case carries the invitation, the contract is staged in the destination and waits on its compliance review; nothing created",
    a6.ok && a6.case?.status === "awaiting_destination_compliance" && a6.case?.transfer_request_id === INV && !!copy6 && copy6.metadata?.carried_from?.deal_mobility_case_id === case6 && !T("transactions").some((t) => t.offer_id === copy6?.id), { status: a6.case?.status, err: a6.error })
  T("documents").push({ ...contractDoc(id("f", 9), String(copy6?.id), BB, "7 Door Way"), classification: "disclosure", extracted_fields: {} })   // the destination's own required disclosure
  // THE KEY HAS NO CLOCK IN IT — the same held attempts under an ADVANCING clock and under the FROZEN one give the same ledger shape
  let tick = 0
  const moving = { ...deps, now: () => new Date(Date.parse("2026-12-03T12:00:00Z") + (++tick) * 61_000) }
  const reevAt = (dd: any) => { for (const r of T("agent_action_ledger")) r.attempts ??= 1; return quiet(() => bt.reevaluateDealMobilityCase(db(), { actor: actorA(U_BBO), caseId: case6 }, dd)) }
  const h1 = await reevAt(moving), h2 = await reevAt(moving), h3 = await reevAt(deps)
  const rows6 = () => T("agent_action_ledger").filter((r) => r.action === "deal.mobility.execute" && JSON.stringify(r).includes(String(case6)))
  const held6 = rows6()
  check("HOLD EPOCH, BOTH CLOCKS — two held re-evaluations under an advancing clock and one under the frozen clock: each a hold (awaiting_destination_compliance, nothing created), each settled skipped gate_held on its OWN epoch key (hold0..hold3), never re-claimed into a failure count; the case's hold epoch = 4",
    [h1, h2, h3].every((h) => h.ok && h.case?.status === "awaiting_destination_compliance") && !T("transactions").some((t) => t.offer_id === copy6?.id) && held6.length === 4 && held6.every((r) => r.status === "skipped" && r.outcome === "gate_held" && Number(r.attempts ?? 1) === 1) && held6.map((r) => String(r.idempotency_key).split(":").pop()).join(",") === "hold0,hold1,hold2,hold3" && Number(T("deal_mobility_cases").find((c) => c.id === case6)?.facts?.gate_holds) === 4,
    held6.map((r) => [r.status, r.outcome, r.attempts, String(r.idempotency_key).split(":").pop()]))
  const row6 = () => T("deal_mobility_cases").find((c) => c.id === case6)
  const d6 = () => T("transactions").find((t) => t.id === D6)
  const neg = async (tx: Row) => {
    T("transactions").push(tx); if (copy6) copy6.transaction_id = tx.id
    const ev0 = G.__W158A.events.length, bb0 = T("transactions").filter((t) => t.brokerage_id === BB).length
    const r = await reev(db(), U_BBO, case6)
    const out = { r, status: row6()?.status, target: row6()?.target_transaction_id ?? null, d6: d6()?.status, inserted: T("transactions").filter((t) => t.brokerage_id === BB).length - bb0, told: G.__W158A.events.slice(ev0), led: T("agent_action_ledger").filter((l) => l.action === "deal.mobility.execute" && JSON.stringify(l).includes(String(case6))).map((l) => [l.status, l.outcome]).pop() }
    T("transactions").splice(T("transactions").findIndex((t) => t.id === tx.id), 1); if (copy6) copy6.transaction_id = null
    const c = row6(); if (c) { c.status = "awaiting_destination_compliance"; c.reasons = [] }   // fixture: support reconciled it
    return out
  }
  const escalated = (x: any) => x.r.ok === false && /reconcil/.test(x.r.error ?? "") && /never adopted/.test(x.r.error ?? "") && x.status === "reconcile_required" && x.target === null && x.d6 === "active" && x.inserted === 0 && x.told.some((e: any) => e.admins === BA) && x.told.some((e: any) => e.admins === BB) && x.told.some((e: any) => e.staff) && x.led?.[0] === "skipped" && x.led?.[1] === "adoption_refused"
  const txBase = { status: "active", agent_id: AG1B, buyer_agent_id: AG1B, seller_agent_id: null, coordinator_id: null, property_address: "7 Door Way", stage: null, contract_date: null, deleted_at: null, created_at: "2026-12-03T13:00:00Z" }
  const nForeign = await neg({ ...txBase, id: id("e", 20), brokerage_id: BX, offer_id: copy6?.id, agent_id: null, buyer_agent_id: null })
  check("ADOPTION NEGATIVE — the copy points at a deal in ANOTHER tenant (even one made from this copy's id): NEVER adopted — escalated (reconcile_required, both brokerages and platform staff told), no deal created, the original still active",
    escalated(nForeign) && /ANOTHER brokerage/.test(nForeign.r.error ?? ""), { err: nForeign.r.error, status: nForeign.status, d6: nForeign.d6 })
  const nOffer = await neg({ ...txBase, id: id("e", 21), brokerage_id: BB, offer_id: id("4", 20) })
  check("ADOPTION NEGATIVE — a destination deal made from a DIFFERENT offer: NEVER adopted — escalated, nothing created, the original still active",
    escalated(nOffer) && /different offer/.test(nOffer.r.error ?? ""), { err: nOffer.r.error, status: nOffer.status })
  const nStamp = await neg({ ...txBase, id: id("e", 22), brokerage_id: BB, offer_id: copy6?.id })
  check("ADOPTION NEGATIVE — a destination deal from THIS copy but with NO passed compliance review (no stamp, no compliance-passed event): the gate's read still runs and objects (compliance_good) — refused and escalated, never adopted, the original still active",
    escalated(nStamp) && /compliance_good/.test(nStamp.r.error ?? "") && /without a passed compliance review|does not stand behind it/.test(nStamp.r.error ?? ""), { err: nStamp.r.error, status: nStamp.status })
  // POSITIVE — the destination's agent on the deal sends the copy to the destination's OWN door; the destination's compliance
  // officer REVIEWS it (accepts the packet); the door then makes the deal (gated). Owner ruling OI-F2-3 (RESOLVED 2026-12-11,
  // finding R2A-06): sending to compliance is the agent's act (and the deal's overseers'); the compliance officer reviews.
  const SC = await load("app/actions/buyer-offer/submit-to-compliance.ts")
  let doorDriven = false, doorNote = ""
  let officerSend: any = null, officerWrote = -1
  if (SC.__err) doorNote = `the door did not load in memory (${String(SC.__err).slice(0, 160)})`
  else {
    // NEGATIVE first: the destination's compliance officer SENDING it is a party act — refused in words naming who sends, nothing made.
    as(U_COB, "compliance_officer", BB)
    const tx0 = T("transactions").length
    officerSend = await quiet(() => SC.submitOfferToCompliance({ offerId: String(copy6?.id), userId: U_COB }))
    officerWrote = T("transactions").length - tx0
    as(U_AG1, "agent", BB)
    let sres = await quiet(() => SC.submitOfferToCompliance({ offerId: String(copy6?.id), userId: U_AG1 }))
    // The door asks a person to accept the packet first (needs_review). The reviewer's acceptance is written exactly as
    // app/actions/compliance/representation-review.ts recordRepresentationReview writes it (bound to the evidence hash the door
    // returned); the door is then run again, for real, and makes the deal through the offer bridge.
    const hash = sres?.review?.evidence_hash
    if (sres?.success !== true && sres?.review?.verdict === "needs_review" && typeof hash === "string") {
      T("compliance_events").push({ id: id("5", 210), brokerage_id: BB, gate_name: "representation_review", entity_type: "purchase_offer", entity_id: String(copy6?.id), allowed: true, blocked_reason: null, severity: "info", actor_user_id: U_COB, actor_role: "compliance_reviewer", violations: [], details: { kind: "human_review", decision: "approve", evidence_hash: hash, version: null, note: null, reviewed_reasons: [] }, created_at: "2026-12-03T13:30:00Z" })
      sres = await quiet(() => SC.submitOfferToCompliance({ offerId: String(copy6?.id), userId: U_AG1 }))
    }
    doorDriven = sres?.success === true && !!copy6?.transaction_id && T("transactions").some((t) => t.id === copy6?.transaction_id && t.brokerage_id === BB && t.offer_id === copy6?.id)
    if (!doorDriven) doorNote = `the door ran in memory but did not create the deal (${String(sres?.error ?? sres?.__threw ?? "no transaction").slice(0, 200)})`
  }
  check("§J NEGATIVE (R2A-06, owner ruling OI-F2-3; RED AT BASE: the officer's send opened the deal) — the destination's compliance officer SENDING the copy to compliance is refused in words naming who sends (a party act), and no deal is made",
    !SC.__err && officerSend?.success === false && /does not act on it as a party/.test(String(officerSend?.error ?? "")) && officerWrote === 0, { err: officerSend?.error, wrote: officerWrote })
  check("§J THE DOOR ITSELF — the destination's agent on the deal sent the copy through app/actions/buyer-offer/submit-to-compliance.ts submitOfferToCompliance, in memory (session = the agent, tenant = the destination); after the destination's compliance officer accepted the packet (the review act) it made ONE deal from the copy through the offer bridge (the creation gate inside it)",
    doorDriven && T("transactions").filter((t) => t.offer_id === copy6?.id && t.brokerage_id === BB).length === 1, doorNote)
  // THE OFFICER'S APPROVAL CONTINUES (round QZ, the R2A-06 follow-up; RED AT BASE e5c7b42ca — the officer's review door continues
  // the compliance loop in the officer's session, the loop's system transition presents CRON_SECRET for the offer's agent, and the
  // party act refused it, so canary offer-lifecycle's approval recorded the review and made no deal). The SYSTEM path, run in the
  // officer's session on the converted copy, passes the sender checks and reaches the conversion check (one deal, never a second);
  // the same call without the secret, or with a wrong one, is the officer's own send and is refused as a party act.
  let sysPath: any = null, sysWrong: any = null, sysWrote = -1
  if (!SC.__err && doorDriven) {
    const prevSecret = process.env.CRON_SECRET
    process.env.CRON_SECRET = "w158a-fixture-internal-secret"
    try {
      as(U_COB, "compliance_officer", BB)
      const tx0 = T("transactions").length
      sysPath = await quiet(() => SC.submitOfferToCompliance({ offerId: String(copy6?.id), userId: U_AG1, internalSecret: "w158a-fixture-internal-secret" }))
      sysWrong = await quiet(() => SC.submitOfferToCompliance({ offerId: String(copy6?.id), userId: U_AG1, internalSecret: "w158a-not-the-secret" }))
      sysWrote = T("transactions").length - tx0
    } finally {
      if (prevSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prevSecret
      as(U_AG1, "agent", BB)
    }
  }
  check("§J SYSTEM PATH (R2A-06 follow-up; RED AT BASE: the party act refused it) — the loop's internal transition, run in the compliance officer's session for the offer's agent, is not judged as the officer's send: it passes the sender checks and stops only at the conversion check ('already converted'), making no second deal",
    doorDriven && sysPath?.success === false && /already converted/i.test(String(sysPath?.error ?? "")) && !/as a party/.test(String(sysPath?.error ?? "")) && sysWrote === 0, { sys: sysPath?.error, wrote: sysWrote, doorNote })
  check("§J SYSTEM PATH NEGATIVE — the same call with a WRONG secret is the officer's own send and is still refused as a party act",
    doorDriven && sysWrong?.success === false && /does not act on it as a party|Forbidden/.test(String(sysWrong?.error ?? "")), { wrong: sysWrong?.error })
  if (!doorDriven && copy6) {
    // the door's ROW EFFECT, exactly as submit-to-compliance.ts writes it: the stamps, the compliance-passed event, the ACCEPTED
    // lifecycle event, then the offer bridge's insert (offer_id = the copy) and offers.transaction_id
    passDestCompliance(copy6.id)
    T("activities").push({ id: id("5", 200), brokerage_id: BB, entity_type: "offer", entity_id: copy6.id, activity_type: "buyer.offer.accepted", status: "completed", created_by: U_COB, created_at: "2026-12-03T13:00:00Z" })
    T("transactions").push({ ...txBase, id: id("e", 23), brokerage_id: BB, offer_id: copy6.id })
    copy6.transaction_id = id("e", 23)
  }
  const doorTx = copy6?.transaction_id ?? null
  const bbBefore = T("transactions").filter((t) => t.brokerage_id === BB).length
  const ev6 = G.__W158A.events.length
  const adopt = await reev(db(), U_BBO, case6)
  const lin6 = adopt.case?.lineage
  check(`ADOPTION POSITIVE — the destination's compliance door (${doorDriven ? "DRIVEN in memory" : "its row effect"}) made the deal from this case's copy; the next run verifies it (destination tenant, this copy, the gate's compliance + execution evidence) and ADOPTS it: target = that deal, NO second deal created`,
    adopt.ok === true && adopt.case?.status === "executed" && !!doorTx && adopt.case?.target_transaction_id === doorTx && T("transactions").filter((t) => t.brokerage_id === BB).length === bbBefore && T("transactions").filter((t) => t.offer_id === copy6?.id).length === 1, { err: adopt.error, status: adopt.case?.status, target: adopt.case?.target_transaction_id, doorTx, doorNote })
  check("ADOPTION — the source deal is ARCHIVED (never deleted, still in the former tenant); exactly one live controlling deal",
    d6()?.status === "archived" && d6()?.brokerage_id === BA && [d6(), T("transactions").find((t) => t.id === doorTx)].filter((t) => t && t.status !== "archived").length === 1)
  check("ADOPTION LINEAGE + RECEIPT — adopted, the invitation's id, the copied offer beside its source, and creation_gate.allowed = 'adopted' naming the door, the deal, the gate's only objection (that very deal) and the compliance evidence",
    lin6?.adopted === true && lin6?.transfer_request_id === INV && lin6?.carried_offer_id === copy6?.id && lin6?.source_offer_id === OFFER6 && lin6?.creation_gate?.allowed === "adopted" && lin6?.creation_gate?.adopted_transaction_id === doorTx && (lin6?.creation_gate?.compliance_evidence ?? []).some((x: string) => /compliance/.test(x)), lin6)
  check("ADOPTION — the copied documents follow the adopted deal; both sides are told (former and new admins)",
    (st6?.document_ids ?? []).length >= 1 && (st6?.document_ids ?? []).every((x: string) => T("documents").find((d) => d.id === x)?.transaction_id === doorTx) && G.__W158A.events.slice(ev6).some((e: any) => e.admins === BA) && G.__W158A.events.slice(ev6).some((e: any) => e.admins === BB), adopt.case?.notices)
  const exec6 = () => T("agent_action_ledger").filter((r) => r.action === "deal.mobility.execute" && r.status === "executed" && JSON.stringify(r).includes(String(case6))).length
  const bbAfter = T("transactions").filter((t) => t.brokerage_id === BB).length
  const replay6 = await reev(db(), U_BBO, case6)
  check("ADOPTION REPLAY — running the case again does nothing: no second deal, the source archived once, one executed ledger row",
    replay6.ok === true && replay6.case?.status === "executed" && T("transactions").filter((t) => t.brokerage_id === BB).length === bbAfter && d6()?.status === "archived" && exec6() === 1, { err: replay6.error, exec: exec6() })
  const execRow6 = rows6().filter((r) => r.status === "executed")
  check("ONE CLAIM BETWEEN HOLDS — the three refused adoptions were holds for a person (skipped, adoption_refused) on the SAME epoch key, re-claimed each time and never capped; the adoption settled executed exactly once on that key (hold4, the 4th claim of it)",
    execRow6.length === 1 && String(execRow6[0]?.idempotency_key).endsWith(":hold4") && Number(execRow6[0]?.attempts) === 4 && rows6().filter((r) => String(r.idempotency_key).endsWith(":hold4")).length === 1, rows6().map((r) => [r.status, r.outcome, r.attempts, String(r.idempotency_key).split(":").pop()]))
  console.log(`§J the compliance door: ${doorDriven ? "DRIVEN in memory (app/actions/buyer-offer/submit-to-compliance.ts submitOfferToCompliance)" : `NOT driven — ${doorNote}; its row effect was written instead`}`)
  await tail(bt)
  finish()
}

async function tail(bt: any) {
  // ═══ §H W157 #1 — an unpaid source commission line holds a whole-tenant adoption ═════════════════════════════════════════
  section("§H W157 §9 #1 — the adoption door waits on unpaid commission in the workspace that moves")
  {
    const TT = id("5", 1), SS = id("5", 2), A = id("5", 3), O = id("5", 4), AGO = id("5", 5), LINE = id("5", 6)
    const mem = memSupabase({
      brokerages: [{ id: TT, name: "Target Realty", plan_tier: "brokerage", status: "active", deleted_at: null, archived_at: null, ai_isa_system_user_id: null }, { id: SS, name: "Solo Workspace", plan_tier: "solo_agent", status: "active", deleted_at: null, archived_at: null, ai_isa_system_user_id: null }],
      users: [{ id: A, email: "admin@target.example", brokerage_id: TT, user_type: "broker_owner", platform_role: null, team_id: null }, { id: O, email: "owner@solo.example", brokerage_id: SS, user_type: "admin", platform_role: null, team_id: null }],
      agents: [{ id: AGO, user_id: O, brokerage_id: SS, team_id: null }],
      user_role_assignments: [{ id: id("5", 7), user_id: O, role: "admin", brokerage_id: SS }],
      subscriptions: [{ id: id("5", 8), brokerage_id: TT, status: "active", stripe_subscription_id: "sub_T", trial_end: null, current_period_end: "2027-01-01", created_at: "2026-01-01" }, { id: id("5", 9), brokerage_id: SS, status: "trialing", stripe_subscription_id: null, stripe_customer_id: null, trial_end: "2027-01-01", current_period_end: "2027-01-01", created_at: "2026-11-01" }],
      commission_distributions: [{ id: LINE, brokerage_id: SS, transaction_id: id("5", 10), agent_id: AGO, amount: 4200, paid_at: null, voided_at: null }],
      brokerage_transfer_requests: [], agent_action_ledger: [], notifications: [], lifecycle_events: [], teams: [], contacts: [], transactions: [],
    }, { uuidIds: true })
    const admins: Row[] = []
    const rdeps = {
      now: () => new Date("2026-12-03T12:00:00Z"),
      assignUserToBrokerage: async (p: any) => { await mem.from("users").update({ brokerage_id: p.brokerageId }).eq("id", p.userId); await mem.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId); return { success: true } },
      assignRole: async (p: any) => { await mem.from("users").update({ user_type: p.newRole }).eq("id", p.userId); return { success: true } },
      domainRecords: async () => ({ success: true, agentId: "ag", coordinatorId: null, domainRecordsCreated: [] }),
      seatGate: async () => ({ allowed: true, reason: "within_limit", message: null }), mayUseAndAfford: async () => ({ allowed: true, reason: "ok" }),
      readiness: async () => ({ ready: true, blockers: [], checkedAt: "2026-12-03T12:00:00Z" }), emit: async () => ({}),
      notifyAdmins: async (_c: any, b: string, n: any) => { admins.push({ b, ...n }); return 1 }, notifyStaff: async () => 1,
    }
    const req = await quiet(() => bt.requestBrokerageTransfer(mem, { targetBrokerageId: TT, initiatedByUserId: A, subjectEmail: "owner@solo.example", targetRole: "agent" }, rdeps))
    const consent = req.ok ? await quiet(() => bt.recordBrokerageTransferConsent(mem, { requestId: req.request.id, actor: { userId: O, brokerageId: SS, kind: "subject" }, decision: "consent", statement: "I consent to moving my workspace into Target Realty.", channel: "settings_ui" }, rdeps)) : null
    const rq = mem.tables.brokerage_transfer_requests[0]
    check("#1 NEGATIVE — with an UNPAID commission line in the workspace, the adoption STALLS at verification: nothing moved (the owner, the agents row and the line stay in the workspace)",
      !!consent && consent.migration?.ok === false && /source_commission_obligations/.test(String(consent.migration?.error)) && rq?.status !== "completed" && mem.tables.users.find((u) => u.id === O)?.brokerage_id === SS && mem.tables.agents.find((a) => a.id === AGO)?.brokerage_id === SS && mem.tables.commission_distributions[0].brokerage_id === SS, { req: req.ok ? "ok" : req.error, mig: consent?.migration })
    check("#1 the Finance Manager touch (commission_obligations_pending) told the adopting admins", admins.some((n) => n.type === "brokerage_transfer_commission_obligations_pending" && /Finance/i.test(n.title)), admins.map((n) => n.type))
    mem.tables.commission_distributions[0].paid_at = "2026-12-02T00:00:00Z"
    const rerun = await quiet(() => bt.runBrokerageTransferMigration(mem, { requestId: rq?.id, actor: { userId: A, brokerageId: TT, kind: "target_admin" } }, rdeps))
    check("#1 POSITIVE CONTROL — once the line is paid in the workspace, the same adoption completes (paid lines are history and never block)", rerun.ok === true && mem.tables.brokerage_transfer_requests[0].status === "completed", rerun.error ?? rerun)
  }

  // ═══ §I the migration and the sources (stripped) ═════════════════════════════════════════════════════════════════════════
  section("§I m1201 and the sources — the table's vocabulary equals the module's; #14's named state exists")
  const sql = stripComments(raw("supabase/migrations/m1201-deal-mobility-cases.sql"))
  // the LATEST definition of each CHECK wins (m1202 widens the status CHECK m1201 created)
  const sqlAll = sql + "\n" + stripComments(raw("supabase/migrations/m1202-deal-mobility-waits-on-the-destination-compliance-gate.sql"))
  const checkList = (name: string) => { const all = [...sqlAll.matchAll(new RegExp(`${name}\\s+CHECK\\s*\\(\\s*\\w+\\s+IN\\s*\\(([^)]*)\\)`, "g"))]; const m = all[all.length - 1]; return m ? m[1].split(",").map((s) => s.trim().replace(/'/g, "")).sort() : null }
  const st = checkList("deal_mobility_cases_status_check"), de = checkList("deal_mobility_cases_decision_check")
  check("m1201+m1202 status CHECK (latest definition) = DEAL_MOBILITY_STATUSES and decision CHECK = DEAL_MOBILITY_DECISIONS (derived, not pinned)", JSON.stringify(st) === JSON.stringify([...(bt.DEAL_MOBILITY_STATUSES ?? [])].sort()) && JSON.stringify(de) === JSON.stringify([...(bt.DEAL_MOBILITY_DECISIONS ?? [])].sort()), { st, de })
  check("m1201 POSITIVE CONTROL — the CHECK reader recognises a CHECK list (specimen)", JSON.stringify((() => { const s = "x_check CHECK (status IN ('b', 'a'))"; const m = s.match(/x_check\s+CHECK\s*\(\s*\w+\s+IN\s*\(([^)]*)\)/); return m ? m[1].split(",").map((v) => v.trim().replace(/'/g, "")).sort() : null })()) === JSON.stringify(["a", "b"]))
  check("m1201 one live case per source deal (partial unique), row security on, lineage immutability trigger", /UNIQUE INDEX[^;]*deal_mobility_cases_one_live_per_source[^;]*\(source_transaction_id\)[^;]*WHERE status IN/.test(sql) && /ENABLE ROW LEVEL SECURITY/.test(sql) && /BEFORE UPDATE ON public\.deal_mobility_cases/.test(sql))
  const sc = stripComments(raw("lib/kernel/sponsor-conversion.ts"))
  check("#14 the unplaced-seat state is a named constant written on the offer and routed to the finance_manager (driven in test:wave157-e §157X1)", /SPONSOR_SEAT_RECONCILE_STATE\s*=\s*"seat_unplaced_reconcile_required"/.test(sc) && /seat_reconcile:\s*"finance_manager"/.test(sc) && /reconcile:\s*\{\s*state:\s*SPONSOR_SEAT_RECONCILE_STATE/.test(sc))
  const cas = stripComments(raw("lib/auth/contact-access.ts"))
  const brokerageRoles = cas.match(/const BROKERAGE_ROLES = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? ""
  check("#10 SOURCE — broker / broker_owner are no longer admitted brokerage-wide by title in the contact gate (the roster goes through the office scope)", !!brokerageRoles && !/"broker"|"broker_owner"/.test(brokerageRoles) && /RECORD_ADMIN_USER_TYPES/.test(cas), brokerageRoles)
  check("#10 SOURCE POSITIVE CONTROL — the reader finds the list it judges (it names the coordinator)", /"tc"/.test(brokerageRoles))
  const act = stripComments(raw("app/actions/brokerage-transfer.ts"))
  const doors = ["openDealMobilityCaseAction", "attestDealMobilityAction", "recordDealMobilityClientAuthorizationAction", "listDealMobilityCasesAction", "reevaluateDealMobilityCaseAction"]
  const bodies = doors.map((d) => act.slice(act.indexOf(`export async function ${d}`), act.indexOf("\n}\n", act.indexOf(`export async function ${d}`))))
  check("DOORS — the five deal-mobility server actions exist (the retry door included), each gates on requireCaller and takes the tenant from the SESSION (no body brokerage id, no origin)",
    bodies.every((b) => b.length > 40 && /await requireCaller\(\)/.test(b) && /brokerageId: caller\.brokerageId/.test(b) && !/input\??\.brokerageId|input\??\.origin/.test(b)), doors.filter((_, i) => !bodies[i] || bodies[i].length <= 40))
  check("DOORS POSITIVE CONTROL — the body reader recognises a body that takes the tenant from the input", /input\??\.brokerageId/.test("export async function x(input) { return y({ brokerageId: input?.brokerageId }) }"))
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_A_PASS" : "WAVE158_A_FAIL")
  if (failed) console.log(`FAILED: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: Row security of m1201 is not driven (the in-memory client has no RLS; the policy was read back from the live database after the integrator applied the migration, never exercised with a signed-in seat) — the tenant split is proven on the module's own tenant predicates. The partial unique index and the lineage trigger are read from stripped SQL, not executed; the module's read-then-insert is what the in-memory run exercises. The agent's move between brokerages is simulated with the row effect of lib/kernel/users.ts createOrRepairUserDomainRecords (former row unlinked, new row in the destination), not driven. Notices are counted seams (notifyBrokerageAdmins / notifyPlatformStaff) plus real notification and task rows. E-sign is not sent in §G (the approval is the case; the send is test:wave157-o1's). #14 is driven in test:wave157-e §157X1, only source-checked here. The adoption run in §H uses counted membership movers. No UI for the deal-mobility doors is built in this lane; no live database was touched. FOLLOW-UP (destination creation gate): in §E the destination compliance officer's pass is written as the compliance door writes it (offers.compliance_passed_at + the buyer.offer.compliance.passed activity). SECOND FOLLOW-UP: in §J app/actions/buyer-offer/submit-to-compliance.ts IS driven in memory and makes the destination deal itself (offer bridge, gated); only the reviewer's acceptance of the packet is written as app/actions/compliance/representation-review.ts recordRepresentationReview writes it (its session seat resolver is not driven), and the kernel lifecycle writer's session client is the same in-memory database. The adoption negatives plant the foreign / other-offer / unstamped deal rows directly. The invitation proofs are seeded rows (a brokerage_transfer_requests row; a user_invitations row). THIRD FOLLOW-UP: the one production writer of a pending user_invitations row, lib/kernel/users.ts inviteTenantMember (via app/actions/admin/invite-user.ts), REFUSES an email that belongs to a user at another brokerage before it writes the row (its cross-tenant capture guard) — only a platform superadmin passes it, and that same call re-seats the user in the destination at once; so for a CURRENT member of the former brokerage neither proof is written by a product door today — see the report. The representation review runs for real inside the gate (needs_review passes the gate; only hold / refuse refuse). The fail-closed canary refuses two tables (the checklist and the compliance ledger), not every read the gate makes.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
