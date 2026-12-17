#!/usr/bin/env tsx
/**
 * scripts/wave157-o1-guard.ts — test:wave157-o1 (wave 157, lane 157O.1: the transaction coordinator's addendum, agent-approved).
 *
 * Owner ruling D01 (amended): "The assigned TC may draft, revise, prepare and transmit a proposed addendum for signatures only after
 * the assigned agent expressly approves the exact immutable packet revision, parties, recipients and governing terms; mark who
 * approved, the digest, when and for which deal. A post-approval edit invalidates approval. The TC never signs for parties."
 *
 * EVERY E-SIGN PROVIDER CALL HERE IS SIMULATED — a counted in-memory sandbox stands in for DocuSign; no network, no database (the
 * in-memory client, scripts/in-memory-supabase.ts), no live envelope. The product modules are the REAL ones: the "use server" door
 * app/actions/buyer-offer/request-addendum-signatures.ts, lib/esign/addendum-signature-request.ts, the dispatch core
 * lib/esign/dispatch-packet.ts, the recorder lib/offers/governing-terms.ts and the action ledger lib/kernel/action-ledger.ts.
 * Only the session, the service client, the e-sign route resolver, the storage link issuer / byte fetch, the readiness gate, the
 * lifecycle-event writer and the manager-signal bus are stubbed (counted seams).
 *
 *   §A THE RULES, PURE — the lifecycle (12 logical states, read never stored) and the canonical payload: a material change moves the
 *      fingerprint, a non-material one (reminders) does not.
 *   §B EVERY PROPOSED-ADDENDUM DOOR, WALKED — propose / list / review / submit / handoff / send / withdraw admit the TC ASSIGNED to
 *      the deal and refuse an unassigned TC, another agent and another tenant; void and file-signed stay the agent's.
 *   §C W157-36 / W157-37 — the approval cycle: before approval, pending, denied (back to revision), approved; every 157O.4 negative
 *      (document changed, altered signer set, invalid signer, wrong deal, cross-tenant migration, revoked grant, inactive TC, the
 *      approver no longer the deal's agent, another agent, another tenant, self-approval, a forged digest) refuses INSIDE the send
 *      with nothing claimed and nothing sent; then the exact approved revision goes out, its receipt links to the deal.
 *   §D NO DOUBLE SEND — a pre-existing sent receipt replays; an UNKNOWN provider outcome stays live, refuses a resend, survives the
 *      sweep's expiry, and is reconciled by a person before anything is sent again.
 *   §E THE PEOPLE ARE TOLD — the agent on submit; the TC on approve / deny; both on viewed / partly signed; the deal on sent.
 *   §F EXECUTED TERMS — completion records the executed version through the ONE recorder (compliance re-check of the changed terms);
 *      a coordinator-sent packet with no recorded approval is HELD and changes no controlling term.
 *   §G WIRING — the gate sits inside the egress before the claim (stripped source, positive control), the UI reaches the doors, the
 *      deal page mounts the panel, the executed-addendum doors still admit no TC.
 *
 *   ROUND 2 (integrator, 2026-11-30):
 *   §C+ THE APPROVER IS THE DEAL'S ASSIGNED AGENT — a tenant admin, a team lead of another team and a compliance officer are refused;
 *       an approver reassigned off the deal makes the approval stale; the current assigned agent's approval is the repair.
 *   §H PREPARE ON ANY ASSIGNED DEAL — the deal-scoped upload route (no offer on file), driven: assigned TC admitted; unassigned TC,
 *       another tenant and no session refused; a path / bucket in the form is never used; ONE writer for both upload doors.
 *   §I EVERY NAMED STATE REACHES BOTH PEOPLE — sent, bounced, viewed, signed (each signer + fully executed), countered (declined —
 *       the provider reports no counter event), held (completion hold + outcome unknown), through the webhook loop's own entries
 *       (counted stub deliveries); a coordinator taken off the deal, an unassigned TC and another tenant hear nothing.
 *   §J RECONCILE ASKS THE PROVIDER FIRST — found (linked, no resend), absent (fails, decided by the provider), unanswerable (no
 *       envelope reference / unreachable / recipients but no signature) → the person decides, and the record says who decided.
 *   §K COMPARE-AND-SET — an unrelated evidence write that read before an approval cannot drop it.
 *
 *   ROUND 3 (integrator, cross-lane findings):
 *   §L AN APPROVED, FULLY E-SIGNED ADDENDUM CAN PASS — through the REAL completion path and lane 157O.2's REAL packet decision:
 *       the provider attests initials → recorded → auto-pass allows; the provider attests that none were required → recorded as such
 *       → allows; the provider attests signatures only → no initials invented, the packet holds with the exact sentence; the
 *       unapproved coordinator send still holds.
 *   §M "READY" ONLY WHEN THE PROVIDER CONFIRMED THE CREDENTIAL — lane 157L's ConnectionTruth: confirmed / waiting for confirmation /
 *       failed check (refused before anything is claimed); a send on a saved-unconfirmed credential is allowed (stated rule) and a
 *       refusal there is reported as the connection's failure.
 *
 * RED AT BASE: W157O1_ROOT=<pre-wave tree> loads that tree's modules.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"

const ROOT = process.env.W157O1_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const quiet = async (f: () => Promise<any>): Promise<any> => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await f() } finally { console.error = e; console.warn = w; console.log = l } }

// ── THE WORLD (counted seams; data: modules read state from globalThis.__W157O1) ────────────────────────────────────────────
const G = globalThis as any
G.__W157O1 = { authUser: null as any, uploads: [] as any[], db: null as any, caller: null as any, choice: null as any, readiness: new Map<string, boolean>(), events: [] as any[], signals: [] as any[], bytes: new Map<string, Uint8Array>(), fetches: 0, sandbox: null as any }
const S = "globalThis.__W157O1"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": `export const createServiceClient = () => ${S}.db`,
  "@/lib/auth/require-caller": `export const requireCaller = async () => ${S}.caller; export const requireCallerTenant = async () => ${S}.caller`,
  "@/lib/integrations/resolve-esign-provider": `export const resolveESignChoice = async () => ${S}.choice; export const resolveESignProviderForActor = async (ctx) => { if (!${S}.sandbox) throw new Error('no provider'); return { provider: ${S}.sandbox, providerName: ctx.provider ?? 'docusign', resolvedScope: 'brokerage', isDefault: false } }`,
  // byte fetch: the packet (keyed by its storage path, any token) and the signed copies — counted
  "@/lib/agentic-os/connector-gateway": `export const PROVIDER_HEALTH_POLICY = {}; export const deriveProviderHealth = () => 'healthy'; export const loadProviderHealth = async () => null; export const callConnector = async (r) => { ${S}.fetches++; const b = ${S}.bytes.get(String(r.url).split('?')[0]); return b ? { ok: true, status: 200, data: Buffer.from(b), headers: {}, drift: null, error: null } : { ok: false, status: 404, data: null, headers: {}, drift: null, error: 'not found' } }`,
  "@/lib/storage/document-buckets": "export const GENERATED_DOCUMENT_BUCKET = 'generated-documents'; export const PERSONAL_VIDEO_BUCKET = 'personal-videos'; export const bucketClassReason = () => null; export const isDocumentClassBucket = () => true; export const issueBucketObjectUrl = async (c, p) => ({ ok: true, url: 'https://x.supabase.co/storage/v1/object/sign/' + p.bucket + '/' + p.objectPath + '?token=fresh', kind: 'signed', ttlSeconds: 3600 })",
  "@/lib/documents/upload-document": `export const uploadDocument = async (p) => { const id = globalThis.crypto.randomUUID(); ${S}.db.tables.documents.push({ id, brokerage_id: p.brokerageId, transaction_id: p.transactionId ?? null, storage_url: p.storageUrl, document_type: p.documentType, metadata: { file_name: p.fileName, ...(p.metadata ?? {}) }, signature_completeness: null }); return { success: true, documentId: id } }`,
  "@/lib/compliance/agent-readiness-gate": `export const checkAgentTransactable = async (svc, uid) => (${S}.readiness.get(uid) === false ? { transactable: false, blockers: ['License expired'], message: 'You cannot send documents for signature right now — License expired.' } : { transactable: true, blockers: [], message: null })`,
  "@/lib/events/lifecycle-event-core": `export const recordLifecycleEvent = async (svc, brokerageId, input) => { ${S}.events.push({ brokerageId, ...input }); return { ok: true, eventId: 'e' + ${S}.events.length, deduped: false } }`,
  "@/lib/supabase/server": `export const createClient = async () => ({ auth: { getUser: async () => ({ data: { user: ${S}.authUser } }) } })`,
  "@/lib/kernel/manager-signals": `export const SIGNAL_HANDLERS = {}; export const consumeManagerSignals = async () => []; export const publishManagerSignal = async (input) => { ${S}.signals.push(input); return { ok: true, signalId: 's' + ${S}.signals.length } }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(STUBS[spec])}`, shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href).catch((e) => ({ __err: String(e) } as any))

// ── ids (uuid-shaped: the door validates them) ───────────────────────────────────────────────────────────────────────────
const B = "11111111-1111-4111-8111-111111111111", B2 = "22222222-2222-4222-8222-222222222222"
const U_AGENT = "a0000000-0000-4000-8000-000000000001", U_OTHER = "a0000000-0000-4000-8000-000000000002", U_BROKER = "a0000000-0000-4000-8000-000000000003"
const U_TC = "a0000000-0000-4000-8000-0000000000c1", U_TC2 = "a0000000-0000-4000-8000-0000000000c2", U_X = "a0000000-0000-4000-8000-0000000000f1"
const AG = "b0000000-0000-4000-8000-000000000001", AG_OTHER = "b0000000-0000-4000-8000-000000000002", AG_X = "b0000000-0000-4000-8000-0000000000f1"
const TC1 = "90000000-0000-4000-8000-000000000001", TC2 = "90000000-0000-4000-8000-000000000002"
const BUYER = "c0000000-0000-4000-8000-0000000000b1", SELLER = "c0000000-0000-4000-8000-0000000000c1"
const OFFER = "d0000000-0000-4000-8000-000000000001", TXN = "e0000000-0000-4000-8000-000000000001", TXN2 = "e0000000-0000-4000-8000-000000000002"
const U_TL = "a0000000-0000-4000-8000-0000000000d1", U_CO = "a0000000-0000-4000-8000-0000000000d2"
const TEAM1 = "70000000-0000-4000-8000-000000000001", TEAM2 = "70000000-0000-4000-8000-000000000002"
const DOC = "f0000000-0000-4000-8000-000000000001", DOC2 = "f0000000-0000-4000-8000-000000000002", DOC3 = "f0000000-0000-4000-8000-000000000003"
const PATH = (d: string) => `https://x.supabase.co/storage/v1/object/sign/documents/b/c/${d}.pdf`
const enc = (s: string) => new TextEncoder().encode(s)

function makeSandbox() {
  const recipients = new Map<string, Array<{ name: string; email: string; role: string }>>()
  const signed = new Map<string, Set<string>>()
  let seq = 0
  const sb = {
    calls: [] as Array<[string, any]>, throwSend: false, throwAfterSend: false, throwCreate: false, recipients, signed,
    sign(env: string, email: string) { const s = signed.get(env) ?? new Set<string>(); s.add(email); signed.set(env, s) },
    async createTransaction(req: any) { sb.calls.push(["create", req]); if (sb.throwCreate) throw new Error("ETIMEDOUT"); return { success: true, externalTransactionId: `ENV-${++seq}` } },
    async attachForms(req: any) { sb.calls.push(["attach", req]); return { success: true, attachedCount: req.forms.length } },
    async sendForSignature(req: any) { sb.calls.push(["send", req]); if (sb.throwSend) throw new Error("socket hang up"); recipients.set(req.externalTransactionId, req.signers); if (sb.throwAfterSend) throw new Error("socket hang up"); return { success: true } },
    async getSignatureStatus(env: string) { const r = recipients.get(env) ?? []; const s = signed.get(env) ?? new Set(); const n = r.filter((x) => s.has(x.email)).length; return { success: true, total: r.length, signed: n, pending: r.length - n, percentComplete: r.length ? Math.round((n / r.length) * 100) : 0 } },
    async syncDocuments(req: any) {
      const env = req.externalTransactionId; const r = recipients.get(env) ?? []; const s = signed.get(env) ?? new Set()
      const all = r.length > 0 && r.every((x) => s.has(x.email))
      return { success: true, documents: [{ externalDocumentId: `${env}-doc`, documentName: "Addendum.pdf", folderName: "", isSigned: all, url: all ? `https://provider.example/${env}/signed.pdf` : undefined, signers: r.map((x) => ({ name: x.name, email: x.email, role: x.role, signedAt: s.has(x.email) ? new Date(Date.now() - 60_000).toISOString() : undefined })) }] }
    },
    async voidTransaction(req: any) { sb.calls.push(["void", req]); return { success: true } },
    async uploadDocument() { return { success: false } }, async listForms() { return { success: true, forms: [] } },
    count: (k: string) => sb.calls.filter((c) => c[0] === k).length,
  }
  return sb
}

function seed(): MemClient {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const mem = memSupabase({
    brokerages: [{ id: B, name: "Test Realty" }, { id: B2, name: "Other Realty" }],
    users: [
      { id: U_AGENT, brokerage_id: B, user_type: "agent", email: "agent@testrealty.example" },
      { id: U_OTHER, brokerage_id: B, user_type: "agent", email: "other@testrealty.example" },
      { id: U_BROKER, brokerage_id: B, user_type: "broker", email: "broker@testrealty.example" },
      { id: U_TC, brokerage_id: B, user_type: "tc", email: "tc@testrealty.example" },
      { id: U_TC2, brokerage_id: B, user_type: "tc", email: "tc2@testrealty.example" },
      { id: U_X, brokerage_id: B2, user_type: "agent", email: "x@otherrealty.example" },
      { id: U_TL, brokerage_id: B, user_type: "team_lead", email: "tl@testrealty.example" },
      { id: U_CO, brokerage_id: B, user_type: "compliance_officer", email: "co@testrealty.example" },
    ],
    teams: [{ id: TEAM1, brokerage_id: B, team_lead_id: null, deleted_at: null }, { id: TEAM2, brokerage_id: B, team_lead_id: U_TL, deleted_at: null }],
    agents: [{ id: AG, user_id: U_AGENT, brokerage_id: B, status: "active", team_id: TEAM1 }, { id: AG_OTHER, user_id: U_OTHER, brokerage_id: B, status: "active" }, { id: AG_X, user_id: U_X, brokerage_id: B2, status: "active" }],
    transaction_coordinators: [{ id: TC1, brokerage_id: B, user_id: U_TC, is_active: true, display_name: "Tia Coordinator" }, { id: TC2, brokerage_id: B, user_id: U_TC2, is_active: true, display_name: "Unassigned TC" }],
    transaction_assignments: [],
    contacts: [
      { id: BUYER, brokerage_id: B, first_name: "Bea", last_name: "Buyer", email: "bea.buyer@mail.example" },
      { id: SELLER, brokerage_id: B, first_name: "Sam", last_name: "Seller", email: "sam.seller@mail.example" },
    ],
    offers: [{ id: OFFER, brokerage_id: B, agent_id: AG, contact_id: BUYER, listing_id: null, parent_offer_id: null, offer_type: "standard", current_round: 1, status: "accepted", property_address: "12 Oak St", transaction_id: TXN, metadata: {}, created_at: "2026-10-01T00:00:00Z" }],
    transactions: [
      { id: TXN, brokerage_id: B, agent_id: AG, offer_id: OFFER, coordinator_id: TC1, buyer_contact_id: BUYER, seller_contact_id: SELLER, property_address: "12 Oak St", property_state: "NY", contract_date: day(-30), contract_closing_date: day(30), stage: "under_contract", status: "active" },
      // a deal with NO offer on file (a listing-side deal / a deal entered directly) — round 2 §H
      { id: TXN2, brokerage_id: B, agent_id: AG, offer_id: null, coordinator_id: TC1, buyer_contact_id: BUYER, seller_contact_id: SELLER, property_address: "40 Pine Ave", property_state: "NY", contract_date: day(-20), contract_closing_date: day(40), stage: "under_contract", status: "active" },
    ],
    transaction_participants: [{ id: "tp-1", brokerage_id: B, transaction_id: TXN, role: "buyer_attorney", name: "Ada Attorney", email: "ada@lawfirm.example" }],
    contract_term_versions: [
      { id: "ctv-tx2-1", brokerage_id: B, root_offer_id: null, transaction_id: TXN2, offer_id: null, document_id: null, version_no: 1, source: "transaction", status: "executed", terms: { purchase_price: 610000, closing_date: day(40) }, executed_at: "2026-10-05T12:00:00Z", recorded_by: U_AGENT, evidence: {}, created_at: "2026-10-05T12:00:00Z" },
      { id: "ctv-offer-1", brokerage_id: B, root_offer_id: OFFER, transaction_id: TXN, offer_id: OFFER, document_id: null, version_no: 1, source: "offer", status: "executed", terms: { purchase_price: 500000, closing_date: day(30) }, executed_at: "2026-10-01T12:00:00Z", recorded_by: U_AGENT, evidence: {}, created_at: "2026-10-01T12:00:00Z" },
    ],
    documents: [DOC, DOC2, DOC3].map((d, i) => ({ id: d, brokerage_id: B, transaction_id: TXN, storage_url: `${PATH(d)}?token=old`, metadata: { file_name: `Addendum ${i + 1}.pdf` }, signature_completeness: null })),
    signature_requests: [], notifications: [], tasks: [], agent_action_ledger: [], document_field_extractions: [],
  }, { uuidIds: true, stampCreatedAt: true })
  ;(mem as any).storage = { from: (bucket: string) => ({ upload: async (path: string) => { G.__W157O1.uploads.push({ bucket, path }); return { data: { path, bucket }, error: null } } }) }
  return mem
}

const seat = (uid: string, userType: string, brokerageId = B) => ({ ok: true, userId: uid, brokerageId, userType, platformRole: null, teamId: null })
const as = (uid: string, userType: string, brokerageId = B) => { G.__W157O1.caller = seat(uid, userType, brokerageId) }
const db = () => G.__W157O1.db as MemClient
const sb = () => G.__W157O1.sandbox as ReturnType<typeof makeSandbox>
const bells = (type: string, uid?: string) => db().tables.notifications.filter((n) => n.type === type && (!uid || n.user_id === uid)).length
const proposalRow = (id: string) => db().tables.contract_term_versions.find((v) => v.id === id)
const requestsFor = (id: string) => db().tables.signature_requests.filter((r) => r.contract_term_version_id === id)
const absent = { success: false, error: "ABSENT AT THIS TREE" }
/** Call a door that may not exist on this tree (red at base reads "absent" — never a throw). */
const call = async (mod: any, name: string, arg: unknown): Promise<any> => (typeof mod?.[name] === "function" ? await quiet(() => mod[name](arg)) : absent)

async function main() {
  const R = await load("lib/esign/addendum-signature-rules.ts")
  const C = await load("lib/esign/addendum-signature-request.ts")
  const D = await load("app/actions/buyer-offer/request-addendum-signatures.ts")
  const T = await load("lib/offers/governing-terms.ts")
  check("0 the product modules load from this tree", !R.__err && !C.__err && !D.__err && !T.__err, R.__err ?? C.__err ?? D.__err ?? T.__err)
  if (D.__err || C.__err) return

  // ═══ §A THE RULES, PURE ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A the lifecycle and the canonical payload (pure)")
  const LS = R.addendumLifecycleState
  if (typeof LS !== "function" || typeof R.addendumApprovalPayload !== "function") check("A0 the lifecycle reader and the approval payload exist", false, "ABSENT AT THIS TREE")
  else {
    const t = (status: string, ev: any, req: any) => LS({ proposalStatus: status, proposalEvidence: ev, latestRequest: req })
    const table: Array<[string, string]> = [
      [t("proposed", {}, null), "draft"],
      [t("proposed", { agent_review: { state: "requested" } }, null), "proposed_for_agent_review"],
      [t("proposed", { agent_review: { state: "denied" } }, null), "draft"],
      [t("proposed", { agent_review: { state: "approved" } }, null), "agent_approved_revision"],
      [t("proposed", {}, { status: "pending", evidence: {} }), "ready_to_send"],
      [t("proposed", {}, { status: "pending", evidence: { outcome_unknown: { at: "x" } } }), "outcome_unknown"],
      [t("proposed", {}, { status: "sent", evidence: {} }), "sent_to_signers"],
      [t("proposed", {}, { status: "sent", evidence: { viewed_at: "x" } }), "provider_receipt"],
      [t("proposed", {}, { status: "partially_signed", evidence: {} }), "partially_signed"],
      [t("void", { closed_as: "executed" }, { status: "completed", evidence: { executed_version_id: "v" } }), "executed"],
      [t("proposed", {}, { status: "completed", evidence: { record_refused: "x" } }), "held"],
      [t("void", { closed_as: "withdrawn" }, null), "void"],
      [t("proposed", {}, { status: "declined", evidence: {} }), "failed"],
      [t("proposed", {}, { status: "failed", evidence: {} }), "failed"],
    ]
    check("A1 the lifecycle is READ from the proposal and its newest request: draft → proposed_for_agent_review → agent_approved_revision → ready_to_send → sent_to_signers → provider_receipt → partially_signed / executed / held / void / failed (+ outcome_unknown), every row as expected",
      table.every(([got, want]) => got === want), table.map(([g, w]) => `${w}:${g}`).join(" "))
    check("A1 every state it returns is in the ONE vocabulary (ADDENDUM_LIFECYCLE_STATES), and a denial returns to draft (TC revision), never to approved", table.every(([g]) => (R.ADDENDUM_LIFECYCLE_STATES as string[]).includes(g)) && table[2][0] === "draft")
    const base = { brokerageId: B, transactionId: TXN, rootOfferId: OFFER, proposal: { id: "p1", versionNo: 2, source: "addendum", terms: { closing_date: "2027-01-05" }, effectiveOn: null, termEvidence: null }, packet: { documentId: DOC, storageRef: "s", contentSha256: "aa" }, plan: { recipients: [{ order: 1, kind: "party_signature", side: "buyer", role: "buyer", name: "Bea", email: "Bea@Mail.example" }], routed: [], required: [{ side: "buyer", role: "buyer", route: "envelope", email: "bea@mail.example" }] } }
    const j = (x: any) => R.canonicalJson(R.addendumApprovalPayload(x))
    const same = j(base) === j({ ...base, proposal: { ...base.proposal, terms: { closing_date: "2027-01-05" } } })
    const moved = [
      j({ ...base, packet: { ...base.packet, contentSha256: "bb" } }), j({ ...base, transactionId: "other" }), j({ ...base, brokerageId: B2 }),
      j({ ...base, proposal: { ...base.proposal, terms: { closing_date: "2027-01-06" } } }),
      j({ ...base, plan: { ...base.plan, recipients: [{ ...base.plan.recipients[0], email: "someone@else.example" }] } }),
      j({ ...base, plan: { ...base.plan, routed: [{ side: "seller", agentEmail: "la@x.example" }] } }),
    ]
    check("A2 THE FINGERPRINT MOVES on every material change — the packet bytes, the deal, the tenant, a term, a signer's address, a routing address — and is stable for the same packet (case of an email is not a change)",
      same && moved.every((m) => m !== j(base)) && new Set(moved).size === moved.length)
    check("A2 POSITIVE CONTROL — the canonical JSON is key-order independent (the same object built in another order hashes the same)",
      R.canonicalJson({ b: 1, a: { d: 2, c: 3 } }) === R.canonicalJson({ a: { c: 3, d: 2 }, b: 1 }))
    const words = ["approval_required", "approval_pending", "approval_denied", "approval_stale", "approval_wrong_deal", "approver_not_authorized"].map((c) => R.describeAgentApprovalRefusal(c, "the price is wrong"))
    check("A3 every refusal of a TC send says NOTHING WAS SENT and names one repair (submit / revise / ask) — no table, provider or code in the words",
      words.every((w: string) => /^Nothing was sent\./.test(w) && /submit|revise|waiting/i.test(w) && !/agent_review|signature_requests|docusign|digest|sha/i.test(w)), words)
  }

  // ═══ §B EVERY PROPOSED-ADDENDUM DOOR, WALKED ═══════════════════════════════════════════════════════════════════════════════
  section("§B every proposed-addendum door: the ASSIGNED TC is admitted, nobody else new")
  G.__W157O1.db = seed()
  G.__W157O1.sandbox = makeSandbox()
  G.__W157O1.choice = { ok: true, kind: "api", providerName: "docusign", resolved: { provider: sb(), providerName: "docusign", resolvedScope: "brokerage", isDefault: false } }
  for (const d of [DOC, DOC2, DOC3]) G.__W157O1.bytes.set(PATH(d), enc(`unsigned ${d} v1`))

  as(U_TC2, "tc")
  const pUn = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC, terms: { closing_date: "2027-01-05" } })
  check("B1 NEGATIVE — a TC seat NOT assigned to this deal cannot propose an addendum on it (the deal desk admits every tc seat; this door does not)", !pUn.success && /assigned to this deal|contract's agent or a brokerage admin/.test(pUn.error ?? ""), pUn)
  as(U_TC, "tc")
  const p1 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC, terms: { closing_date: "2027-01-05" }, termEvidence: { closing_date: { page: 1, field: "Closing Date", quote: "on or before January 5, 2027" } } })
  check("B1 POSITIVE — the TC ASSIGNED to the deal drafts a proposal (transactions.coordinator_id → transaction_coordinators.user_id); it is PROPOSED, never governing", p1.success && proposalRow(p1.versionId)?.status === "proposed", p1)
  // On a tree where the TC cannot propose (the pre-wave tree), the AGENT proposes the same addendum so every later negative is
  // judged on its OWN refusal (the sentence it must say), not on a missing proposal.
  let V1 = p1.versionId as string
  if (!V1) { as(U_AGENT, "agent"); V1 = (await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC, terms: { closing_date: "2027-01-05" } })).versionId; as(U_TC, "tc"); console.log("    (the TC could not propose on this tree — the agent proposed V1 so the negatives below are judged on their own words)") }

  const listTc = await call(D, "listAddendumSignatures", { transactionId: TXN })
  as(U_TC2, "tc"); const listUn = await call(D, "listAddendumSignatures", { transactionId: TXN })
  as(U_OTHER, "agent"); const listOther = await call(D, "listAddendumSignatures", { transactionId: TXN })
  check("B2 LIST — the assigned TC reads the deal's proposals (viewerRole assigned_tc)", listTc.success && listTc.viewerRole === "assigned_tc" && listTc.proposals?.length === 1, listTc)
  check("B2 NEGATIVE — an unassigned TC and another agent of the same tenant are REFUSED the list (it had no seat check: any seat read every proposal's terms and parties)", !listUn.success && !listOther.success && (listUn.proposals ?? []).length === 0 && (listOther.proposals ?? []).length === 0, { listUn, listOther })

  as(U_TC2, "tc"); const revUn = await call(D, "reviewAddendumSignatureRequest", { versionId: V1 })
  as(U_TC, "tc"); const revTc = await call(D, "reviewAddendumSignatureRequest", { versionId: V1, choices: { includeAttorneys: true } })
  check("B3 REVIEW — the assigned TC reviews the signers (buyer, seller, the attorney copied for review); an unassigned TC is refused", revTc.success && revTc.review?.viewerRole === "assigned_tc" && revTc.review?.plan?.ready === true && !revUn.success, { revTc: revTc.error, revUn })

  // ═══ §C W157-36 / W157-37 ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C W157-36 / W157-37 — the agent approves the exact revision; every negative refuses INSIDE the send")
  const before = () => ({ creates: sb().count("create"), rows: db().tables.signature_requests.length })
  const unchanged = (b: { creates: number; rows: number }) => sb().count("create") === b.creates && db().tables.signature_requests.length === b.rows
  let snap = before()
  const pre = await call(D, "requestAddendumSignatures", { versionId: V1 })
  check("W157-36 NEGATIVE (before approval) — the TC's send is refused INSIDE the server-side send, telling them to submit it to the agent; no request claimed, no envelope", !pre.success && /submit it to the agent for approval/i.test(pre.error ?? "") && unchanged(snap), pre)
  const hoPre = await call(D, "startAddendumSignatureHandoff", { versionId: V1 })
  check("W157-36 NEGATIVE (before approval) — the download hand-off is held to the same gate (a coordinator transmits nothing unapproved)", !hoPre.success && /approv/i.test(hoPre.error ?? "") && unchanged(snap), hoPre)

  const sub = await call(D, "submitAddendumForAgentApproval", { versionId: V1, choices: { includeAttorneys: true } })
  const rec1 = proposalRow(V1)?.evidence?.agent_review
  check("SUBMIT — the TC submits the exact revision: the proposal records state requested, a sha256 digest, the deal, the tenant, the proposal, who and when — and nothing is sent",
    sub.success && rec1?.state === "requested" && /^[0-9a-f]{64}$/.test(rec1?.digest ?? "") && rec1?.digest === sub.digest && rec1?.transaction_id === TXN && rec1?.brokerage_id === B && rec1?.version_id === V1 && rec1?.requested_by === U_TC && unchanged(snap), { sub, rec1 })
  check("§E SUBMIT → the deal's AGENT is told: one bell (esign.addendum.approval_requested) and one task naming the signers", bells("esign.addendum.approval_requested", U_AGENT) === 1 && db().tables.tasks.some((t) => (t.tags ?? []).includes("addendum_state:approval_requested") && t.assigned_to_agent_id === AG && /bea\.buyer@mail\.example/.test(t.description ?? "")))
  as(U_AGENT, "agent"); const asAgentSub = await call(D, "submitAddendumForAgentApproval", { versionId: V1 })
  check("SUBMIT is the coordinator's door — the agent (who sends directly) is told so, and the request on file is untouched", !asAgentSub.success && proposalRow(V1)?.evidence?.agent_review?.state === "requested", asAgentSub)

  as(U_TC, "tc")
  const pend = await call(D, "requestAddendumSignatures", { versionId: V1 })
  check("W157-36 NEGATIVE (pending) — while the agent has not decided, the TC's send is refused; nothing sent", !pend.success && /not approved this revision yet/i.test(pend.error ?? "") && unchanged(snap), pend)

  // the approver's view: the submitted plan and the fingerprint taken NOW
  as(U_AGENT, "agent")
  const agentRev = await call(D, "reviewAddendumSignatureRequest", { versionId: V1 })
  const shown = agentRev.review?.agentReview?.currentDigest as string | undefined
  check("W157-37 the agent SEES the exact revision: the submitted plan (buyer, seller, the attorney copied) and a fingerprint taken now that still matches the submission",
    agentRev.success && agentRev.review?.agentReview?.matchesCurrent === true && shown === rec1?.digest && agentRev.review?.agentReview?.submittedPlan?.recipients?.length === 3, agentRev.review?.agentReview)

  const decide = (uid: string, ut: string, arg: any, b = B) => { as(uid, ut, b); return call(D, "decideAddendumAgentApproval", { versionId: V1, ...arg }) }
  const nOther = await decide(U_OTHER, "agent", { decision: "approve", digest: shown })
  const nTc = await decide(U_TC, "tc", { decision: "approve", digest: shown })
  const nX = await decide(U_X, "agent", { decision: "approve", digest: shown }, B2)
  const nForged = await decide(U_AGENT, "agent", { decision: "approve", digest: "0".repeat(64) })
  const stillReq = proposalRow(V1)?.evidence?.agent_review?.state === "requested"
  check("W157-37 NEGATIVE — ANOTHER AGENT of the same tenant cannot approve", !nOther.success && /deal's agent/.test(nOther.error ?? ""), nOther)
  check("W157-37 NEGATIVE — the COORDINATOR cannot approve their own revision (nobody approves for the agent)", !nTc.success, nTc)
  check("W157-37 NEGATIVE — an agent of ANOTHER TENANT cannot approve (the proposal is not even visible from their session)", !nX.success && /not on file for your account/.test(nX.error ?? ""), nX)
  check("W157-37 NEGATIVE — a FORGED digest (not the one the agent was shown) is refused, and after all four the request on file is unchanged", !nForged.success && stillReq, nForged)
  const nAdmin = await decide(U_BROKER, "broker", { decision: "approve", digest: shown })
  const nTL = await decide(U_TL, "team_lead", { decision: "approve", digest: shown })
  const nCO = await decide(U_CO, "compliance_officer", { decision: "approve", digest: shown })
  const onlyAssigned = (r: any) => !r.success && /Only an agent assigned to this deal approves/.test(r.error ?? "") && /send the addendum themselves/.test(r.error ?? "")
  const stillReq2 = proposalRow(V1)?.evidence?.agent_review?.state === "requested"
  check("ROUND 2 NEGATIVE — a TENANT ADMIN who is not the deal's agent cannot approve the coordinator's revision (they may send it themselves); refused in plain words, nothing recorded, 0 envelopes", onlyAssigned(nAdmin) && stillReq2 && unchanged(snap), nAdmin)
  check("ROUND 2 NEGATIVE — a TEAM LEAD OF ANOTHER TEAM cannot approve (teams see only their own board); 0 envelopes", onlyAssigned(nTL) && stillReq2 && unchanged(snap), nTL)
  check("ROUND 2 NEGATIVE — a COMPLIANCE OFFICER cannot approve the revision a TC then sends; 0 envelopes", onlyAssigned(nCO) && stillReq2 && unchanged(snap), nCO)

  const denyNoReason = await decide(U_AGENT, "agent", { decision: "deny", reason: "  " })
  const deny = await decide(U_AGENT, "agent", { decision: "deny", reason: "Closing date must be Jan 9" })
  check("DENY — a denial needs a reason; with one, the revision is DENIED and recorded (who, when, why)", !denyNoReason.success && deny.success && proposalRow(V1)?.evidence?.agent_review?.state === "denied" && proposalRow(V1)?.evidence?.agent_review?.denied_by === U_AGENT, { denyNoReason, deny })
  check("§E DENY → the TC is told (esign.addendum.approval_denied, with the reason)", bells("esign.addendum.approval_denied", U_TC) === 1 && db().tables.notifications.some((n) => n.type === "esign.addendum.approval_denied" && /Jan 9/.test(n.body)))
  as(U_TC, "tc")
  const afterDeny = await call(D, "requestAddendumSignatures", { versionId: V1 })
  check("W157-36 NEGATIVE (agent denial) — back to TC revision: the send is refused quoting the agent's reason; nothing sent", !afterDeny.success && /did not approve this revision \(Closing date must be Jan 9\)/.test(afterDeny.error ?? "") && unchanged(snap), afterDeny)
  const listAfterDeny = await call(D, "listAddendumSignatures", { transactionId: TXN })
  check("…and the deal page reads it as DRAFT (returned for revision), with the reason", listAfterDeny.proposals?.[0]?.lifecycle === "draft" && listAfterDeny.proposals?.[0]?.agentReview?.deniedReason === "Closing date must be Jan 9", listAfterDeny.proposals?.[0])

  // resubmit (the TC revised what they could here — the signers) → approve
  const sub2 = await call(D, "submitAddendumForAgentApproval", { versionId: V1, choices: { includeAttorneys: true } })
  as(U_AGENT, "agent")
  const rev2 = await call(D, "reviewAddendumSignatureRequest", { versionId: V1 })
  const approve = await call(D, "decideAddendumAgentApproval", { versionId: V1, decision: "approve", digest: rev2.review?.agentReview?.currentDigest })
  const rec2 = proposalRow(V1)?.evidence?.agent_review
  check("W157-37 POSITIVE — the deal's ASSIGNED AGENT approves ONE precise packet and signer set: recorded who (the agent), the digest, when, for which deal and tenant, on what basis",
    sub2.success && approve.success && rec2?.state === "approved" && rec2?.approved_by === U_AGENT && rec2?.approver_basis === "assigned_agent" && rec2?.digest === sub2.digest && !!rec2?.approved_at && rec2?.transaction_id === TXN && rec2?.brokerage_id === B, { sub2, approve, rec2 })
  check("§E APPROVE → the TC is told (esign.addendum.approval_granted)", bells("esign.addendum.approval_granted", U_TC) === 1)

  // ── every negative the send must refuse after approval (157O.4) — then restore and the same send passes ───────────────────
  as(U_TC, "tc")
  const send = () => call(D, "requestAddendumSignatures", { versionId: V1 })
  snap = before()
  G.__W157O1.bytes.set(PATH(DOC), enc("unsigned DOC v2 — the closing date paragraph was edited"))
  const docChanged = await send()
  G.__W157O1.bytes.set(PATH(DOC), enc(`unsigned ${DOC} v1`))
  check("W157-36 NEGATIVE (after the document changed) — the packet's BYTES changed after approval: refused as stale, nothing claimed, nothing sent", !docChanged.success && /changed after the agent approved it/.test(docChanged.error ?? "") && unchanged(snap), docChanged)

  const altered = await call(D, "requestAddendumSignatures", { versionId: V1, choices: { includeAttorneys: false } })
  check("W157-37 NEGATIVE (altered signer set) — the TC names a different recipient list (the attorney dropped): refused as stale, not silently corrected", !altered.success && /changed after the agent approved it/.test(altered.error ?? "") && unchanged(snap), altered)
  const buyerRow = db().tables.contacts.find((c) => c.id === BUYER)!
  buyerRow.email = "bea.new@mail.example"
  const emailChanged = await send()
  buyerRow.email = "not-an-address"
  const invalid = await send()
  buyerRow.email = "bea.buyer@mail.example"
  check("W157-37 NEGATIVE (altered routing email) — a signer's address changed on the contact after approval: refused as stale", !emailChanged.success && /changed after the agent approved it/.test(emailChanged.error ?? "") && unchanged(snap), emailChanged)
  check("157O.4 NEGATIVE (invalid signer) — an unusable signer address holds the send for review before any approval is read; nothing sent", !invalid.success && /not a usable email address/.test(invalid.error ?? "") && unchanged(snap), invalid)

  const tx = db().tables.transactions.find((t) => t.id === TXN)!
  tx.coordinator_id = null
  const revoked = await send()
  db().tables.transaction_assignments.push({ id: "ta-1", brokerage_id: B, transaction_id: TXN, coordinator_id: TC1, is_primary: true })
  const viaAssignment = await quiet(() => D.reviewAddendumSignatureRequest({ versionId: V1 }))
  db().tables.transaction_assignments.length = 0
  tx.coordinator_id = TC1
  db().tables.transaction_coordinators.find((t) => t.id === TC1)!.is_active = false
  const inactive = await send()
  db().tables.transaction_coordinators.find((t) => t.id === TC1)!.is_active = true
  check("W157-37 NEGATIVE (revoked TC) — the coordinator's assignment was removed after approval: the send refuses (the approval does not outlive the grant); nothing sent", !revoked.success && /assigned to this deal/.test(revoked.error ?? "") && unchanged(snap), revoked)
  check("…POSITIVE CONTROL: the same TC assigned through transaction_assignments (the second assignment fact) IS admitted", viaAssignment.success === true, viaAssignment.error)
  check("…NEGATIVE: an INACTIVE coordinator record is not an assignment", !inactive.success && /assigned to this deal/.test(inactive.error ?? "") && unchanged(snap), inactive)

  tx.agent_id = AG_OTHER
  const reassigned = await send()
  check("ROUND 2 NEGATIVE (the approving agent was reassigned OFF the deal before the TC sends) — the approval no longer comes from an assigned agent: stale, refused, 0 envelopes, repair = the current agent approves",
    !reassigned.success && /no longer an agent assigned to this deal/.test(reassigned.error ?? "") && /current agent/.test(reassigned.error ?? "") && unchanged(snap), reassigned)
  // THE REPAIR: the TC resubmits, the deal's CURRENT agent approves — and that approval names them
  const subR = await call(D, "submitAddendumForAgentApproval", { versionId: V1, choices: { includeAttorneys: true } })
  as(U_OTHER, "agent"); const revR = await call(D, "reviewAddendumSignatureRequest", { versionId: V1 })
  const apR = await call(D, "decideAddendumAgentApproval", { versionId: V1, decision: "approve", digest: revR.review?.agentReview?.currentDigest })
  const recR = proposalRow(V1)?.evidence?.agent_review
  check("…REPAIR: the deal's current assigned agent approves the resubmitted revision; the record names that agent (agents.id) as the approver",
    subR.success && apR.success && recR?.approved_by === U_OTHER && recR?.approver_agent_id === AG_OTHER && recR?.approver_basis === "assigned_agent", { subR, apR, recR })
  tx.agent_id = AG
  as(U_TC, "tc"); const handedBack = await send()
  check("…and when the deal is handed back, that approval is stale in turn — refused, 0 envelopes", !handedBack.success && /no longer an agent assigned/.test(handedBack.error ?? "") && unchanged(snap), handedBack)
  const subF = await call(D, "submitAddendumForAgentApproval", { versionId: V1, choices: { includeAttorneys: true } })
  as(U_AGENT, "agent"); const revF = await call(D, "reviewAddendumSignatureRequest", { versionId: V1 })
  const apF = await call(D, "decideAddendumAgentApproval", { versionId: V1, decision: "approve", digest: revF.review?.agentReview?.currentDigest })
  as(U_TC, "tc")
  check("CONTROL — the assigned agent's approval is recorded again (it is what unlocks the send below)", subF.success && apF.success && proposalRow(V1)?.evidence?.agent_review?.approved_by === U_AGENT, { subF, apF })

  G.__W157O1.readiness.set(U_AGENT, false)
  const agentBlocked = await send()
  G.__W157O1.readiness.delete(U_AGENT)
  check("157O.4 NEGATIVE — the licensee (the deal's agent) is not clear to transact: a coordinator's send does not carry their contract; nothing sent", !agentBlocked.success && /agent is not clear to transact/.test(agentBlocked.error ?? "") && unchanged(snap), agentBlocked)

  // wrong deal / cross-tenant migration: an approval record copied onto another proposal
  as(U_AGENT, "agent") // who proposes V2 does not matter — the forged approval on it is what is judged
  const p2 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC2, terms: { closing_date: "2027-01-12" } })
  as(U_TC, "tc")
  const V2 = p2.versionId as string
  const copy = { ...(proposalRow(V1)?.evidence?.agent_review ?? { state: "approved", digest: "0".repeat(64), brokerage_id: B, transaction_id: TXN, version_id: V1, approved_by: U_AGENT, requested_by: U_TC, choices: {} }) }
  proposalRow(V2)!.evidence = { ...proposalRow(V2)!.evidence, agent_review: copy }
  const wrongDeal = await call(D, "requestAddendumSignatures", { versionId: V2 })
  proposalRow(V2)!.evidence = { ...proposalRow(V2)!.evidence, agent_review: { ...copy, version_id: V2, brokerage_id: B2 } }
  const crossTenant = await call(D, "requestAddendumSignatures", { versionId: V2 })
  proposalRow(V2)!.evidence = { ...proposalRow(V2)!.evidence, agent_review: { ...copy, version_id: V2 } }
  const sameRecordOtherPacket = await call(D, "requestAddendumSignatures", { versionId: V2 })
  check("W157-37 NEGATIVE (wrong deal) — an approval given for ANOTHER proposal, copied onto this one, is refused", !wrongDeal.success && /different deal or proposal/.test(wrongDeal.error ?? "") && unchanged(snap), wrongDeal)
  check("W157-37 NEGATIVE (another tenant) — an approval record naming another tenant (a cross-tenant approval migration) is refused", !crossTenant.success && /different deal or proposal/.test(crossTenant.error ?? "") && unchanged(snap), crossTenant)
  check("…and even re-labelled for THIS proposal, the copied digest does not match this packet — stale, nothing sent", !sameRecordOtherPacket.success && /changed after the agent approved it/.test(sameRecordOtherPacket.error ?? "") && unchanged(snap), sameRecordOtherPacket)

  // W157-36 POSITIVE — the exact approved revision goes out
  const sent = await send()
  const req = db().tables.signature_requests.find((r) => r.id === sent.requestId)
  const sendCall = sb().calls.filter((c) => c[0] === "send").pop()?.[1]
  check("W157-36 POSITIVE — the ASSIGNED TC sends EXACTLY the agent-approved revision: ONE envelope (SIMULATED provider), the approved signers in order",
    sent.success && sent.status === "sent" && sb().count("create") === snap.creates + 1 && sendCall?.signers?.map((s: any) => s.email).join(",") === "bea.buyer@mail.example,sam.seller@mail.example,ada@lawfirm.example", { sent, signers: sendCall?.signers })
  check("W157-37 POSITIVE — the provider receipt is LINKED to the deal: the request names the transaction, the proposal and the envelope, and carries the approval it went out under (digest, approver, when, which deal)",
    req?.transaction_id === TXN && req?.contract_term_version_id === V1 && req?.provider_envelope_id === "ENV-1" && req?.evidence?.sent_by_role === "assigned_tc" && req?.evidence?.requested_by === U_TC
    && req?.evidence?.agent_approval?.digest === proposalRow(V1)?.evidence?.agent_review?.digest && req?.evidence?.agent_approval?.approved_by === U_AGENT && req?.evidence?.agent_approval?.transaction_id === TXN
    && req?.evidence?.agent_approval?.approver_agent_id === AG && req?.evidence?.agent_approval?.approver_was_assigned_agent_at_send === true, req?.evidence)
  const ledger = db().tables.agent_action_ledger.find((r) => r.action === "contract.addendum_signatures.request")
  check("LAW 5 — the send is on the action ledger with the TC as the actor (who sent), LEGAL risk, the provider and envelope", !!ledger && ledger.actor_user_id === U_TC && ledger.provider_ref === "ENV-1" && ledger.status === "executed", ledger)
  check("THE TC NEVER SIGNS — the coordinator's own address is in no signer slot; attorneys REVIEW and are not a required party signature (closing-attorney review preserved)",
    !(req?.all_parties?.recipients ?? []).some((r: any) => r.email === "tc@testrealty.example") && (req?.all_parties?.recipients ?? []).some((r: any) => r.kind === "attorney_review") && !(req?.all_parties?.required ?? []).some((r: any) => /attorney/.test(r.role)))

  // ═══ §D NO DOUBLE SEND ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D no double send — a sent receipt replays; an unknown outcome is reconciled before any resend")
  snap = before()
  const again = await send()
  as(U_AGENT, "agent"); const againAgent = await call(D, "requestAddendumSignatures", { versionId: V1 })
  check("157O.4 NEGATIVE (pre-existing sent receipt) — the TC's second send AND the agent's send replay the request already out: same id, NO second envelope, no second row",
    again.success && again.replayed === true && again.requestId === sent.requestId && againAgent.replayed === true && unchanged(snap), { again, againAgent })

  // unknown outcome — the agent sends a third proposal; the provider hangs up mid-send
  const p3 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "amendment", documentId: DOC3, terms: { closing_date: "2027-01-20" } })
  const V3 = p3.versionId as string
  sb().throwSend = true
  const unk = await call(D, "requestAddendumSignatures", { versionId: V3, choices: { includeAttorneys: false } })
  sb().throwSend = false
  const unkRow = requestsFor(V3)[0]
  const sendsAfterUnknown = sb().count("send")
  const resend = await call(D, "requestAddendumSignatures", { versionId: V3, choices: { includeAttorneys: false } })
  check("UNKNOWN OUTCOME — the provider did not answer: the request stays LIVE (pending, outcome_unknown), the tenant hears it is not resent, and a second send is REFUSED — no second envelope",
    !unk.success && unkRow?.request_status === "pending" && !!unkRow?.evidence?.outcome_unknown && !resend.success && /not being sent again/i.test(resend.error ?? "") && sb().count("send") === sendsAfterUnknown && requestsFor(V3).length === 1, { unk, resend, unkRow: unkRow?.evidence })
  // The sweep's clock is 40 days on (past the 14-day expiry). The OTHER live request (V1, out for signature) is moved past that clock
  // so only the unknown-outcome row is judged; a POSITIVE CONTROL row (an ordinary pending request, same expiry) must expire.
  const v1Req = db().tables.signature_requests.find((r) => r.id === sent.requestId)
  const v1Expiry = v1Req?.expires_at
  if (v1Req) v1Req.expires_at = new Date(Date.now() + 100 * 86_400_000).toISOString()
  const control = { id: "bbbbbbbb-0000-4000-8000-00000000000c", brokerage_id: B, transaction_id: TXN, contact_id: BUYER, contract_term_version_id: V2, request_status: "pending", provider_envelope_id: null, all_parties: {}, evidence: { handoff_mode: "download" }, expires_at: unkRow?.expires_at, created_at: new Date().toISOString() }
  db().tables.signature_requests.push(control)
  const sweep = await quiet(() => C.sweepAddendumSignatureRequests(db(), { now: () => new Date(Date.now() + 40 * 86_400_000), signal: async () => ({ ok: true }) }))
  if (v1Req) v1Req.expires_at = v1Expiry
  const controlExpired = db().tables.signature_requests.find((r) => r.id === control.id)?.request_status === "expired"
  db().tables.signature_requests.splice(db().tables.signature_requests.findIndex((r) => r.id === control.id), 1)
  const v3r = requestsFor(V3)[0]
  check("…the sweep does NOT expire it (expiry would free a resend without reconciliation) — it ASKS THE PROVIDER: the envelope the create returned has NO recipient, so nobody received it → failed, decided by the provider, its answer recorded; POSITIVE CONTROL: an ordinary pending request with the same expiry IS expired by the same sweep",
    v3r?.request_status === "failed" && v3r?.evidence?.reconciled_by_source === "provider" && v3r?.evidence?.provider_lookup?.decided === "absent" && v3r?.evidence?.provider_lookup?.total === 0 && !v3r?.evidence?.expired_at && controlExpired && sweep.expired === 1, { v3r: v3r?.evidence, controlExpired, sweep })
  check("…the deal coordinator was signalled (addendum_signature_outcome_unknown)", G.__W157O1.signals.some((s: any) => s.signalType === "addendum_signature_outcome_unknown"))
  as(U_OTHER, "agent"); const recOther = await call(D, "reconcileAddendumSignatureRequest", { requestId: unkRow?.id, finding: "not_sent" })
  as(U_AGENT, "agent")
  const resent = await call(D, "requestAddendumSignatures", { versionId: V3, choices: { includeAttorneys: false } })
  check("RECONCILE — another agent cannot reconcile; once the provider settled it 'not sent', ONE normal send goes out (POSITIVE CONTROL: the agent sends without a coordinator's approval, as before)",
    !recOther.success && requestsFor(V3).some((r) => r.request_status === "failed" && r.evidence?.reconciled_finding === "not_sent") && resent.success && resent.status === "sent" && requestsFor(V3).filter((r) => r.request_status === "sent").length === 1, { recOther, resent })

  // ═══ §E / §F the people are told; executed terms ═══════════════════════════════════════════════════════════════════════════
  section("§E / §F signer states reach the agent AND the TC; executed terms; an unapproved packet is held")
  check("§E SENT → the agent is told it is out for signature (the TC who sent it is not belled about their own act)", db().tables.notifications.some((n) => n.type === "esign.addendum.attention" && n.user_id === U_AGENT && /sent for signatures/i.test(n.title)))
  const L = await load("lib/forms/esign-execution-loop.ts")
  let deliveries = 0
  const hook = { progress: (env: string, event: string) => { deliveries++; return quiet(() => L.recordEnvelopeProgress(db(), { provider: "docusign", envelopeId: env, event, status: null })) },
    terminal: (env: string, state: string) => { deliveries++; return quiet(() => L.recordEnvelopeTerminalState(db(), { provider: "docusign", envelopeId: env, state, reason: "Signer asked for changes" })) },
    complete: (env: string) => { deliveries++; return quiet(() => L.evaluateEnvelopeExecution(db(), { brokerageId: B, providerSource: "docusign", externalEnvelopeId: env })) } }
  check("§E the SENDER's other party: when the AGENT sends, the TC is told it is out for signature", db().tables.notifications.some((n) => n.type === "esign.addendum.attention" && n.user_id === U_TC && /sent for signatures/i.test(n.title) && n.body?.includes(V3)))
  await hook.progress("ENV-1", "envelope-viewed"); await hook.progress("ENV-1", "envelope-viewed")
  check("§E VIEWED → the agent AND the TC are told, ONCE (the first stamp wins; a redelivery rings nothing)", bells("esign.addendum.viewed", U_AGENT) === 1 && bells("esign.addendum.viewed", U_TC) === 1)
  sb().sign("ENV-1", "bea.buyer@mail.example")
  await hook.complete("ENV-1")
  check("§E PARTLY SIGNED → both told; partly signed is NOT executed (the governing closing date is unchanged)", bells("esign.addendum.partially_signed", U_AGENT) === 1 && bells("esign.addendum.partially_signed", U_TC) === 1)
  check("§I SIGNED (EACH SIGNER) → both told which party signed, once (a re-delivery of the same signer rings nothing)", bells("esign.addendum.signer_signed", U_AGENT) === 1 && bells("esign.addendum.signer_signed", U_TC) === 1 && db().tables.notifications.some((n) => n.type === "esign.addendum.signer_signed" && /by the buyer/.test(n.title)))
  await hook.complete("ENV-1")
  check("…re-delivery: still one signer bell each", bells("esign.addendum.signer_signed", U_AGENT) === 1 && bells("esign.addendum.signer_signed", U_TC) === 1)
  const gov0 = await T.governingContractTerms(db(), B, { transactionId: TXN })
  sb().sign("ENV-1", "sam.seller@mail.example"); sb().sign("ENV-1", "ada@lawfirm.example")
  G.__W157O1.bytes.set("https://provider.example/ENV-1/signed.pdf", enc("signed ENV-1"))
  await hook.complete("ENV-1")
  const done = { ok: db().tables.signature_requests.find((r) => r.id === sent.requestId)?.request_status === "completed", executed: !!db().tables.signature_requests.find((r) => r.id === sent.requestId)?.evidence?.executed_version_id }
  const gov1 = await T.governingContractTerms(db(), B, { transactionId: TXN })
  check("§F EXECUTED only on the required signatures: completion records the executed version through the ONE recorder and the governing closing date moves to the approved term",
    done.ok && done.executed === true && gov0.ok && gov0.governing.values.closing_date !== "2027-01-05" && gov1.ok && gov1.governing.values.closing_date === "2027-01-05", { done, before: gov0.governing?.values?.closing_date, after: gov1.governing?.values?.closing_date })
  check("§E COMPLETED → both the agent and the TC are told", bells("esign.addendum.completed", U_AGENT) === 1 && bells("esign.addendum.completed", U_TC) === 1)

  // an UNAPPROVED coordinator packet (a request row claiming a TC sent it, with no approval) — completion must HOLD it
  const p4 = await quiet(() => C.proposeContractAddendumVersion(db(), { userId: U_AGENT, brokerageId: B, userType: "agent", teamId: null }, { ref: { transactionId: TXN }, kind: "addendum", documentId: DOC2, terms: { closing_date: "2027-02-01" }, effectiveOn: null, termEvidence: null }))
  const V4 = p4.versionId
  const rowFp = (await import("node:crypto")).createHash("sha256").update(JSON.stringify({ document_id: DOC2, source: "addendum", terms: { closing_date: "2027-02-01" } })).digest("hex")
  db().tables.signature_requests.push({ id: "aaaaaaaa-0000-4000-8000-000000000004", brokerage_id: B, transaction_id: TXN, contact_id: BUYER, contract_term_version_id: V4, request_status: "sent", provider_envelope_id: "ENV-FORGED", all_parties: { recipients: [{ email: "bea.buyer@mail.example", role: "buyer" }], required: [{ side: "buyer", role: "buyer", route: "envelope", email: "bea.buyer@mail.example" }], routed: [] }, evidence: { provider: "docusign", sent_by_role: "assigned_tc", requested_by: U_TC, agent_user_id: U_AGENT, packet_fingerprint: rowFp, kind: "addendum" }, created_at: new Date().toISOString() })
  sb().recipients.set("ENV-FORGED", [{ name: "Bea", email: "bea.buyer@mail.example", role: "buyer" }]); sb().sign("ENV-FORGED", "bea.buyer@mail.example")
  G.__W157O1.bytes.set("https://provider.example/ENV-FORGED/signed.pdf", enc("signed forged"))
  await hook.complete("ENV-FORGED")
  const fRow = db().tables.signature_requests.find((r) => r.id === "aaaaaaaa-0000-4000-8000-000000000004")
  const forged = { ok: fRow?.request_status === "completed", executed: !!fRow?.evidence?.executed_version_id, held: fRow?.evidence?.record_refused as string | undefined }
  const gov2 = await T.governingContractTerms(db(), B, { transactionId: TXN })
  check("§F NEGATIVE — a coordinator-sent packet with NO recorded agent approval is HELD at completion (compliance is signalled) and changes NO controlling term",
    forged.ok && forged.executed === false && /without a recorded approval/.test(forged.held ?? "") && gov2.ok && gov2.governing.values.closing_date === "2027-01-05" && G.__W157O1.signals.some((s: any) => s.signalType === "addendum_execution_held"), { forged, closing: gov2.governing?.values?.closing_date })

  check("§I HELD (completion hold) → both the agent and the TC are told it is held, not 'fully signed'", bells("esign.addendum.held", U_AGENT) === 1 && bells("esign.addendum.held", U_TC) === 1 && db().tables.notifications.filter((n) => n.type === "esign.addendum.completed" && n.entity_id === TXN).length === 2)

  // the agent's own doors stay the agent's
  as(U_TC, "tc")
  const tcVoid = await call(D, "voidAddendumSignatureRequest", { requestId: "aaaaaaaa-0000-4000-8000-000000000004", reason: "x" })
  const tcFile = await call(D, "fileSignedAddendumCopy", { requestId: "aaaaaaaa-0000-4000-8000-000000000004", documentId: DOC2, executedOn: new Date().toISOString().slice(0, 10) })
  check("§B VOID and FILE-SIGNED-COPY stay the agent's / an admin's — the TC is refused both (a void reaches signers; a filed copy can execute terms)", !tcVoid.success && !tcFile.success, { tcVoid, tcFile })
  const p5 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC3, terms: { closing_date: "2027-03-01" } })
  const wd = await call(D, "withdrawProposedAddendum", { versionId: p5.versionId, reason: "revising" })
  check("§B WITHDRAW — the assigned TC withdraws a proposal that is not out for signature (revision = withdraw + propose again)", p5.success && wd.success && proposalRow(p5.versionId)?.status === "void", { p5, wd })

  // ═══ §I the remaining named states: bounced, countered (declined), held (outcome unknown); who must NOT hear ═════════════════
  section("§I bounced / countered / outcome-unknown reach BOTH people; a coordinator off the deal and another tenant hear nothing")
  as(U_AGENT, "agent")
  const sendFresh = async (doc: string, closing: string) => { const pr = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: doc, terms: { closing_date: closing } }); const r = await call(D, "requestAddendumSignatures", { versionId: pr.versionId, choices: { includeAttorneys: false } }); return { versionId: pr.versionId as string, ...r, env: db().tables.signature_requests.find((x) => x.id === r.requestId)?.provider_envelope_id as string } }
  const b8 = await sendFresh(DOC2, "2027-04-01")
  const txI = db().tables.transactions.find((t) => t.id === TXN)!
  txI.coordinator_id = null // the TC is taken OFF the deal before the bounce arrives
  await hook.progress(b8.env, "recipient-autoresponded")
  txI.coordinator_id = TC1
  check("§I BOUNCED (undeliverable) → the deal's agent is told; NEGATIVE: the coordinator who was taken off the deal before it arrived is NOT", bells("esign.addendum.failed", U_AGENT) === 1 && bells("esign.addendum.failed", U_TC) === 0 && requestsFor(b8.versionId)[0]?.request_status === "failed")
  const b9 = await sendFresh(DOC3, "2027-04-02")
  await hook.terminal(b9.env, "declined")
  check("§I COUNTERED / DECLINED → both told (the provider reports 'declined' — a signer who wants changes declines; it reports no 'counter' event, so none is invented)", bells("esign.addendum.declined", U_AGENT) === 1 && bells("esign.addendum.declined", U_TC) === 1)
  check("§I HELD (outcome unknown) → both the agent and the TC are told the send is held until reconciled", bells("esign.addendum.outcome_unknown", U_AGENT) >= 1 && bells("esign.addendum.outcome_unknown", U_TC) >= 1)
  const leaked = db().tables.notifications.filter((n) => [U_TC2, U_X, U_TL, U_CO].includes(n.user_id) && String(n.type).startsWith("esign.addendum"))
  check("§I NEGATIVE — no addendum state reached an UNASSIGNED coordinator, another tenant's seat, another team's lead or a compliance officer not on the deal; POSITIVE CONTROL: the assigned TC heard every state above",
    leaked.length === 0 && ["esign.addendum.viewed", "esign.addendum.signer_signed", "esign.addendum.partially_signed", "esign.addendum.completed", "esign.addendum.held", "esign.addendum.declined", "esign.addendum.outcome_unknown"].every((t) => bells(t, U_TC) >= 1), leaked.map((n) => `${n.user_id}:${n.type}`))
  check("§I the states arrived as webhook deliveries (counted stub: the loop's own entries, recordEnvelopeProgress / recordEnvelopeTerminalState / evaluateEnvelopeExecution)", deliveries >= 7, deliveries)

  // ═══ §J RECONCILE ASKS THE PROVIDER FIRST ═════════════════════════════════════════════════════════════════════════════════════
  section("§J reconcile asks the provider first; the person decides only when it cannot answer — and the record says which")
  const unknownSend = async (doc: string, closing: string, flags: { throwSend?: boolean; throwAfterSend?: boolean; throwCreate?: boolean }) => {
    const pr = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: doc, terms: { closing_date: closing } })
    Object.assign(sb(), { throwSend: !!flags.throwSend, throwAfterSend: !!flags.throwAfterSend, throwCreate: !!flags.throwCreate })
    await call(D, "requestAddendumSignatures", { versionId: pr.versionId, choices: { includeAttorneys: false } })
    Object.assign(sb(), { throwSend: false, throwAfterSend: false, throwCreate: false })
    return { versionId: pr.versionId as string, row: () => requestsFor(pr.versionId)[0] }
  }
  // FOUND — the send went out (a signer has signed) though the provider hung up: the person says "not sent", the provider decides
  const jf = await unknownSend(DOC2, "2027-05-01", { throwAfterSend: true })
  const envF = jf.row()?.evidence?.outcome_unknown?.envelope_id as string
  sb().sign(envF, "bea.buyer@mail.example")
  const createsF = sb().count("create")
  const recF = await call(D, "reconcileAddendumSignatureRequest", { requestId: jf.row()?.id, finding: "not_sent" })
  const againF = await call(D, "requestAddendumSignatures", { versionId: jf.versionId, choices: { includeAttorneys: false } })
  check("§J FOUND — the dispatch's envelope reference is kept (the dispatch core tags a throw with it); the provider shows a signer signed → linked, sent, DECIDED BY THE PROVIDER (over the person's 'not sent'); a send replays it — NO second envelope",
    !!envF && recF.success && recF.decidedBy === "provider" && recF.status === "sent" && jf.row()?.provider_envelope_id === envF && jf.row()?.evidence?.reconciled_by_source === "provider" && jf.row()?.evidence?.provider_lookup?.decided === "found" && againF.replayed === true && sb().count("create") === createsF, { envF, recF, againF })
  // UNANSWERABLE — recipients exist, nobody signed: the recipient list cannot say whether the final send happened
  const ja = await unknownSend(DOC3, "2027-05-02", { throwAfterSend: true })
  await quiet(() => C.sweepAddendumSignatureRequests(db(), { signal: async () => ({ ok: true }) }))
  const aMid = JSON.parse(JSON.stringify(ja.row() ?? null))
  const recA = await call(D, "reconcileAddendumSignatureRequest", { requestId: ja.row()?.id, finding: "not_sent" })
  check("§J UNANSWERABLE (recipients, no signature) — the sweep asks, records the answer and leaves it HELD; the person's 'not sent' then decides, and the record says the PERSON decided",
    aMid?.request_status === "pending" && aMid?.evidence?.provider_lookup?.decided === "unanswerable" && recA.success && recA.decidedBy === "person" && ja.row()?.request_status === "failed" && ja.row()?.evidence?.reconciled_by_source === "person", { aMid: aMid?.evidence, recA })
  // UNREACHABLE — the provider cannot be reached
  const ju = await unknownSend(DOC2, "2027-05-03", { throwSend: true })
  const keep = G.__W157O1.sandbox; G.__W157O1.sandbox = null
  const recU = await call(D, "reconcileAddendumSignatureRequest", { requestId: ju.row()?.id, finding: "not_sent" })
  G.__W157O1.sandbox = keep
  check("§J UNREACHABLE — the provider could not be reached: held for the person, whose finding decides (labelled person)", recU.success && recU.decidedBy === "person" && ju.row()?.evidence?.provider_lookup?.decided === "unanswerable", { recU, lookup: ju.row()?.evidence?.provider_lookup })
  // NO ENVELOPE — the create itself did not answer: nothing to ask the provider about (the interface has no lookup by our reference)
  const jn = await unknownSend(DOC3, "2027-05-04", { throwCreate: true })
  const recN = await call(D, "reconcileAddendumSignatureRequest", { requestId: jn.row()?.id, finding: "sent", envelopeId: "ENV-PERSON" })
  check("§J NO ENVELOPE REFERENCE — the create did not answer: the provider cannot be asked (no lookup by our reference in the provider interface); the person's 'sent' with the reference they found decides (labelled person)",
    jn.row()?.evidence?.outcome_unknown && !jn.row()?.evidence?.outcome_unknown?.envelope_id && recN.success && recN.decidedBy === "person" && jn.row()?.provider_envelope_id === "ENV-PERSON" && jn.row()?.evidence?.reconciled_by_source === "person", { recN, row: jn.row()?.evidence })

  // ═══ §H PREPARE ON ANY ASSIGNED DEAL ═══════════════════════════════════════════════════════════════════════════════════════════
  section("§H prepare on a deal with NO offer: the deal's upload door, one writer, session tenant")
  const Rt = await load("app/api/transactions/[transactionId]/upload-document/route.ts")
  const post = async (uid: string | null, txId: string, extra: Record<string, string> = {}) => {
    G.__W157O1.authUser = uid ? { id: uid } : null
    const fd = new FormData()
    fd.append("file", new File([enc("%PDF unsigned addendum for 40 Pine Ave")], "pine-addendum.pdf", { type: "application/pdf" }))
    fd.append("docType", "addendum")
    for (const [k, v] of Object.entries(extra)) fd.append(k, v)
    if (typeof Rt.POST !== "function") return { status: 0, json: { error: "ABSENT AT THIS TREE" } }
    const res = await quiet(() => Rt.POST({ formData: async () => fd } as any, { params: Promise.resolve({ transactionId: txId }) }))
    return { status: res.status, json: await res.json() }
  }
  const upBefore = G.__W157O1.uploads.length
  const upTc = await post(U_TC, TXN2, { path: "../other-tenant/evil.pdf", bucket: "public-media" })
  const upRow = db().tables.documents.find((d) => d.id === upTc.json?.document_id)
  const upObj = G.__W157O1.uploads[G.__W157O1.uploads.length - 1]
  check("§H POSITIVE — the TC ASSIGNED to a deal with NO offer on file uploads the unsigned addendum through the deal's door; the document is filed on the deal",
    upTc.status === 200 && !!upRow && upRow.transaction_id === TXN2 && G.__W157O1.uploads.length === upBefore + 1, upTc)
  check("§H NEGATIVE (path / bucket from the request) — the form's `path` and `bucket` are ignored: the object went to the `documents` bucket under the session tenant's server-built path",
    upTc.status === 200 && G.__W157O1.uploads.length === upBefore + 1 && String(upObj?.path ?? "").endsWith("_pine-addendum.pdf") && upObj?.bucket === "documents" && String(upObj?.path ?? "").startsWith(`${B}/${BUYER}/`) && !/evil|other-tenant|\.\./.test(String(upObj?.path ?? "")), upObj)
  // LANE 157Q — LAW 5: the one writer leaves exactly one receipt per stored document (actor, tenant, subject).
  const storeRx = () => db().tables.agent_action_ledger.filter((r) => r.action === "documents.deal_document.store")
  const sRx = storeRx().filter((r) => r.subject_id === TXN2)
  check("157Q · §H POSITIVE — the TC's upload leaves EXACTLY ONE ledger row: actor = the TC (session), tenant = the session tenant, subject = the deal, executed",
    sRx.length === 1 && sRx[0].actor_user_id === U_TC && sRx[0].brokerage_id === B && sRx[0].subject_type === "transaction" && sRx[0].status === "executed", storeRx())
  const pTx2 = await (async () => { as(U_TC, "tc"); return call(D, "proposeContractAddendum", { transactionId: TXN2, kind: "addendum", documentId: upTc.json?.document_id, terms: { closing_date: "2027-06-01" } }) })()
  check("§H …and the TC PREPARES the proposal on that offer-less deal from the uploaded document", pTx2.success && proposalRow(pTx2.versionId)?.transaction_id === TXN2, pTx2)
  const nUp = G.__W157O1.uploads.length
  const nRx = storeRx().length
  const upTc2 = await post(U_TC2, TXN2)
  const upX = await post(U_X, TXN2)
  const upAnon = await post(null, TXN2)
  check("§H NEGATIVE — an UNASSIGNED TC is refused (403), ANOTHER TENANT's seat does not even find the deal (404), no session is 401 — and none of the three stored a byte",
    upTc2.status === 403 && upX.status === 404 && upAnon.status === 401 && G.__W157O1.uploads.length === nUp, { upTc2, upX, upAnon })
  check("157Q · §H NEGATIVE — the three refused uploads (unassigned TC, another tenant, no session) left NO ledger row (positive control: the TC's row above)",
    storeRx().length === nRx && !storeRx().some((r) => r.actor_user_id === U_TC2 || r.actor_user_id === U_X), storeRx())
  const offerRoute = code("app/api/offers/[offerId]/upload-document/route.ts")
  const txRoute = code("app/api/transactions/[transactionId]/upload-document/route.ts")
  const store = code("lib/documents/deal-document-store.ts")
  check("§H ONE WRITER — both upload doors store through storeDealDocument; neither route touches Storage, issues a link or picks a path itself; the size gate stays at each door",
    /storeDealDocument\(/.test(offerRoute) && /uploadAddendumDocumentForDeal\(/.test(txRoute) && /storeDealDocument\(/.test(code("lib/esign/addendum-signature-request.ts"))
    && ![offerRoute, txRoute].some((r) => /\.storage\b|issueBucketObjectUrl\(|uploadDocument\(/.test(r)) && /checkUpload\(/.test(offerRoute) && /checkUpload\(/.test(txRoute))
  check("§H POSITIVE CONTROL — the same scan sees the Storage write and the link issuer in the one writer", /\.storage\b/.test(store) && /issueBucketObjectUrl\(/.test(store) && /uploadDocument\(/.test(store))

  // ═══ §K COMPARE-AND-SET ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§K an unrelated evidence write that read before an approval cannot drop it")
  as(U_TC, "tc")
  const k1 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC2, terms: { closing_date: "2027-07-01" } })
  const k2 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC3, terms: { closing_date: "2027-07-02" } })
  // The sweep's escalation reads every unattended proposal, then claims each. Between its read and its claim, an approval lands on k1
  // (written straight onto the row, as a concurrent request would commit it). Its claim was taken from the stale read.
  let landed = false
  const racy = new Proxy(db() as any, { get(t, k) {
    if (k !== "from") return t[k]
    return (table: string) => {
      if (table === "tasks" && !landed) {
        landed = true
        const row = proposalRow(k1.versionId)
        if (row) row.evidence = { ...row.evidence, agent_review: { state: "approved", digest: "f".repeat(64), approved_by: U_AGENT, approver_agent_id: AG, approver_basis: "assigned_agent" }, agent_review_rev: String(Number(row.evidence?.agent_review_rev ?? 0) + 1) }
      }
      return t.from(table)
    }
  } })
  await quiet(() => C.sweepAddendumSignatureRequests(racy, { now: () => new Date(Date.now() + 2 * 86_400_000), signal: async () => ({ ok: true }) }))
  check("§K the approval that landed between the escalation's read and its write SURVIVES (the stale write matched no row: it is pinned to the approval revision it read)",
    landed && proposalRow(k1.versionId)?.evidence?.agent_review?.state === "approved" && proposalRow(k1.versionId)?.evidence?.agent_review_rev !== undefined, proposalRow(k1.versionId)?.evidence)
  check("§K POSITIVE CONTROL — the same sweep DID escalate the proposal nothing raced (k2)", !!proposalRow(k2.versionId)?.evidence?.attention_escalated_at)

  // ═══ §L AN APPROVED, FULLY E-SIGNED ADDENDUM CAN PASS ══════════════════════════════════════════════════════════════════════
  section("§L initials, truthfully — the real completion path × lane 157O.2's real packet decision")
  const RG = await load("lib/kernel/compliance/representation-gate.ts")
  if (typeof RG.loadAndDecideOfferRepresentation !== "function" || typeof C.syncAddendumSignatureRequest !== "function") check("L0 the packet decision and the completion door exist on this tree", false, "ABSENT AT THIS TREE")
  else {
    const OFF = "0ffe0000-0000-4000-8000-0000000000a1", PV = "c7a00000-0000-4000-8000-0000000000a1", SRQ = "5a5a0000-0000-4000-8000-0000000000a1", CDOC = "d0c00000-0000-4000-8000-0000000000a1", ADOC = "ad0c0000-0000-4000-8000-0000000000a1"
    const iso = new Date().toISOString(), close = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10)
    const contractSig = { signatures: [{ signer_role: "buyer", signed: true }, { signer_role: "seller", signed: true }], initials: [{ signer_role: "buyer", all_required_initials_present: true }, { signer_role: "seller", all_required_initials_present: true }] }
    const build = (approved: boolean) => {
      const m = memSupabase({ users: [], agent_action_ledger: [], notifications: [], brokerage_settings: [], compliance_events: [], documents: [], contract_term_versions: [], signature_requests: [], manager_signals: [], tenant_policy_versions: [],
        brokerage_form_library: [{ id: "f0000000-0000-4000-8000-0000000000a1", brokerage_id: B, state: "TX", name: "Contract", form_code: "TREC-20", version: 1, is_active: true, license_expires_at: null, replaced_by_id: null, provider_name: null, provider_form_id: null, provider_form_version: null }],
        offers: [{ id: OFF, brokerage_id: B, offer_price: 400000, earnest_money: 5000, closing_date: close, property_address: "12 Oak Street, Austin, TX", transaction_id: null }] }, { uuidIds: true, stampCreatedAt: true }) as any
      m.tables.documents.push({ id: CDOC, brokerage_id: B, classification: "signed_contract", extracted_fields: { property_address: "12 Oak St Austin TX", price: 400000, earnest_money_amount: 5000, closing_date: close }, classification_confidence: "high", signature_completeness: contractSig, scanned_at: iso, scan_error: null, metadata: { linked_offer_id: OFF }, state_code: "TX", state_form_id: "TREC-20", created_at: iso, storage_url: null })
      m.tables.contract_term_versions.push({ id: PV, brokerage_id: B, root_offer_id: OFF, transaction_id: null, offer_id: OFF, document_id: null, source: "addendum", status: "proposed", terms: { closing_date: close }, evidence: {}, version_no: 2 })
      m.tables.signature_requests.push({ id: SRQ, brokerage_id: B, transaction_id: null, contact_id: null, contract_term_version_id: PV, request_status: "sent", provider_envelope_id: "ENV-L", created_at: iso, sent_at: iso,
        all_parties: { recipients: [{ email: "b@x.test", role: "buyer" }, { email: "s@x.test", role: "seller" }], required: [{ side: "buyer", role: "buyer", route: "envelope", email: "b@x.test" }, { side: "seller", role: "seller", route: "envelope", email: "s@x.test" }] },
        evidence: { provider: "docusign", kind: "addendum", sent_by_role: "assigned_tc", requested_by: U_TC, agent_user_id: U_AGENT, root_offer_id: OFF, ...(approved ? { agent_approval: { digest: "d".repeat(64), approved_by: U_AGENT, approver_agent_id: AG, approver_basis: "assigned_agent" } } : {}) } })
      return m
    }
    let providerReads = 0
    // the COUNTED STUB provider: what a completed envelope returns, with (or without) the per-recipient initial-field count
    const depsL = (m: any, attest: "counts" | "none_required" | "signatures_only") => ({
      provider: async () => ({ getSignatureStatus: async () => { providerReads++; return { success: true, total: 2, signed: 2, pending: 0, percentComplete: 100 } },
        syncDocuments: async () => { providerReads++; return { success: true, documents: [{ isSigned: true, url: "https://provider.example/ENV-L.pdf", documentName: "Addendum.pdf",
          signers: ["b@x.test", "s@x.test"].map((email) => ({ name: email, email, role: "signer", signedAt: iso, ...(attest === "counts" ? { initialsRequired: 2, initialsCompleted: 2 } : attest === "none_required" ? { initialsRequired: 0, initialsCompleted: 0 } : {}) })) }] } } }),
      fetchBytes: async () => ({ ok: true, bytes: enc("signed addendum") }),
      // the stored copy carries NO prior initials reading (the scanner has not run) — the provider is the only evidence
      storeSignedCopy: async (_s: unknown, i: any) => { m.tables.documents.push({ id: ADOC, brokerage_id: B, classification: "addendum", extracted_fields: { closing_date: close }, classification_confidence: "high", signature_completeness: null, scanned_at: iso, scan_error: null, metadata: { linked_offer_id: i.offerId }, state_code: "TX", state_form_id: "TREC-20", created_at: iso, storage_url: null }); return { ok: true, documentId: ADOC } },
      recordExecuted: async (_s: unknown, i: any) => { m.tables.contract_term_versions.push({ id: "e0000000-0000-4000-8000-0000000000a1", brokerage_id: B, root_offer_id: i.rootOfferId, source: "addendum", status: "executed", document_id: i.documentId, terms: i.terms }); return { ok: true, id: "e0000000-0000-4000-8000-0000000000a1", versionNo: 3 } },
      signal: async () => ({ ok: true }), event: async () => ({ ok: true }),
    })
    const packetOf = (m: any) => ({ sequence: [OFF], headOfferId: OFF, transactionIds: [], addendumDocumentIds: (m.tables.contract_term_versions as any[]).filter((v) => v.status === "executed" && v.source === "addendum" && v.document_id).map((v) => v.document_id) })
    const runCase = async (approved: boolean, attest: "counts" | "none_required" | "signatures_only") => {
      const m = build(approved)
      const done = await quiet(() => C.syncAddendumSignatureRequest(m, { brokerageId: B, requestId: SRQ, source: "webhook" }, depsL(m, attest))) as any
      const d = await quiet(() => RG.loadAndDecideOfferRepresentation(m, { brokerageId: B, offerId: OFF, packet: packetOf(m), gate: { allowed: true, refusals: [] } })) as any
      return { done, d, doc: (m.tables.documents as any[]).find((x) => x.id === ADOC) }
    }
    const a = await runCase(true, "counts")
    check("§L (provider ATTESTS initials) — the completion records each party's initials from the provider's own count, and lane 157O.2's auto-pass ALLOWS the approved, fully e-signed packet (deterministic decision)",
      a.done?.executed === true && (a.doc?.signature_completeness?.initials ?? []).filter((i: any) => i.source === "esign_provider" && i.all_required_initials_present === true && i.initials_required === 2).length === 2 && a.d?.ok === true && a.d.decision.verdict === "allow" && !!a.d.decision.autoPass,
      { exe: a.done, initials: a.doc?.signature_completeness?.initials, v: a.d?.decision?.verdict, r: a.d?.decision?.blockingReasons?.map((x: any) => x.code) })
    const n = await runCase(true, "none_required")
    check("§L (the provider attests NO initial fields were required) — recorded as 'no initials were required' (absence is not read as missing) and the packet auto-passes",
      n.done?.executed === true && (n.doc?.signature_completeness?.initials ?? []).every((i: any) => i.initials_required === 0 && i.all_required_initials_present === true && /no initials were required/.test(i.note ?? "")) && (n.doc?.signature_completeness?.initials ?? []).length === 2 && n.d?.decision?.verdict === "allow" && !!n.d?.decision?.autoPass,
      { initials: n.doc?.signature_completeness?.initials, v: n.d?.decision?.verdict })
    const o = await runCase(true, "signatures_only")
    const reason = (o.d?.decision?.blockingReasons ?? []).find((x: any) => x.code === "initials_missing")
    check("§L NEGATIVE (the provider attests SIGNATURES ONLY) — NO initials are invented; the packet HOLDS with exactly: \"the e-sign provider confirmed signatures but not initials — a reviewer confirms the initials\"",
      o.done?.executed === true && (o.doc?.signature_completeness?.initials ?? []).length === 0 && o.doc?.signature_completeness?.initials_attestation === "signatures_only" && o.d?.decision?.verdict !== "allow" && !o.d?.decision?.autoPass
      && /the e-sign provider confirmed signatures but not initials — a reviewer confirms the initials/.test(reason?.message ?? ""), { initials: o.doc?.signature_completeness, v: o.d?.decision?.verdict, reason })
    const h = await runCase(false, "counts")
    check("§L NEGATIVE (unapproved coordinator send) — even with the provider attesting initials, the TC-sent packet with no agent approval is still HELD: not executed, the packet waits (addendum_held), no auto-pass",
      h.done?.executed === false && /without a recorded approval/.test(String(h.done?.held)) && h.d?.decision?.verdict !== "allow" && !h.d?.decision?.autoPass && (h.d?.decision?.blockingReasons ?? []).some((x: any) => x.code === "addendum_held"), { held: h.done, v: h.d?.decision?.verdict })
    check("§L the provider was read through the counted stub seam (the completion's own provider reads)", providerReads >= 8, providerReads)
  }

  // ═══ §M "READY" ONLY WHEN THE PROVIDER CONFIRMED THE CREDENTIAL ═════════════════════════════════════════════════════════════
  section("§M readiness speaks lane 157L's ConnectionTruth; an unconfirmed credential's refusal is the connection's failure")
  if (typeof C.reviewAddendumSignatures !== "function") check("M0 review exists", false, "ABSENT AT THIS TREE")
  else {
    const CT = await load("lib/connections/connection-truth.ts")
    const actorA = { userId: U_AGENT, brokerageId: B, userType: "agent", teamId: null }
    const p6 = await quiet(() => C.proposeContractAddendumVersion(db(), actorA, { ref: { transactionId: TXN }, kind: "addendum", documentId: DOC2, terms: { closing_date: "2027-08-01" }, effectiveOn: null, termEvidence: null }, {})) as any
    const V6 = p6.versionId as string
    db().tables.platform_credentials = [
      { id: "cred-pass", is_active: true, test_status: "pass" }, { id: "cred-pending", is_active: true, test_status: "pending" }, { id: "cred-fail", is_active: true, test_status: "fail" },
    ]
    const choiceWith = (credentialId: string | null, resolvedScope = "brokerage") => async () => ({ ok: true as const, kind: "api" as const, providerName: "docusign", credentialId, resolvedScope })
    const rev = (credentialId: string | null, scope?: string) => quiet(() => C.reviewAddendumSignatures(db(), actorA, { versionId: V6, choices: { includeAttorneys: false } }, { esignChoice: choiceWith(credentialId, scope) })) as Promise<any>
    const rPass = await rev("cred-pass"), rPend = await rev("cred-pending"), rFail = await rev("cred-fail"), rPlat = await rev(null, "platform")
    check("§M CONFIRMED (test_status 'pass') — the only case that says Connected / ready", rPass.provider?.connection === "confirmed" && rPass.provider?.message?.startsWith(`${(CT.CONNECTION_TRUTH_LABEL ?? {} as any).confirmed}: ready`) && rPass.provider?.state === "provider_route", rPass.provider)
    check("§M SAVED, NOT CONFIRMED ('pending') — 'Waiting for confirmation', never 'ready'; and the platform's default account (no confirmation record) reads the same",
      rPend.provider?.connection === "saved_unconfirmed" && rPend.provider?.message?.startsWith((CT.CONNECTION_TRUTH_LABEL ?? {} as any).saved_unconfirmed) && !/ready/i.test(rPend.provider?.message ?? "") && rPlat.provider?.connection === "saved_unconfirmed", { rPend: rPend.provider, rPlat: rPlat.provider })
    check("§M FAILED LAST CHECK ('fail') — not usable: connection_required, with the plain reason", rFail.provider?.connection === "not_configured" && rFail.provider?.state === "connection_required" && /failed its last check/.test(rFail.provider?.message ?? ""), rFail.provider)
    check("§M ONE VOCABULARY — the readiness labels ARE lane 157L's CONNECTION_TRUTH_LABEL (no other spelling of 'connected' in the module)",
      rPass.provider?.connectionLabel === (CT.CONNECTION_TRUTH_LABEL ?? {} as any).confirmed && !/["']connected["']/.test(code("lib/esign/addendum-signature-request.ts")))
    // the send on a FAILED credential is refused before anything is claimed; on a SAVED-UNCONFIRMED one it goes out, and a refusal
    // there is the connection's failure
    let dispatched = 0
    const sendWith = (credentialId: string, ok: boolean) => quiet(() => C.requestAddendumSignatures(db(), actorA, { versionId: V6, choices: { includeAttorneys: false } }, {
      esignChoice: choiceWith(credentialId), readiness: async () => ({ transactable: true, blockers: [], message: null }), documentUrl: async (_s: any, u: string) => u, event: async () => ({}), signal: async () => ({ ok: true }),
      dispatch: async () => { dispatched++; return ok ? { ok: true, status: "sent", envelopeId: "ENV-M", providerName: "docusign" } : { ok: false, error: "DocuSign 401 USER_AUTHENTICATION_FAILED", providerName: "docusign" } },
    })) as Promise<any>
    const rowsBefore = requestsFor(V6).length
    const sFail = await sendWith("cred-fail", true)
    check("§M NEGATIVE — a send on a credential whose last check FAILED is refused BEFORE anything is claimed or dispatched, in plain words", !sFail.ok && sFail.state === "connection_required" && dispatched === 0 && requestsFor(V6).length === rowsBefore, sFail)
    const sUnconf = await sendWith("cred-pending", false)
    const uRow = requestsFor(V6).find((r) => r.id === sUnconf.requestId)
    check("§M STATED RULE — a send on a SAVED-UNCONFIRMED credential is allowed (it reaches the dispatch: the send is the provider's first check), and the provider's refusal is reported as the CONNECTION's failure, not the addendum's (failure_cause credential_unconfirmed; raw provider text kept out of tenant words; the proposal unchanged)",
      dispatched === 1 && !sUnconf.ok && /connection's problem, not the addendum's/.test(sUnconf.message ?? "") && !/401|USER_AUTHENTICATION/.test(sUnconf.message ?? "") && uRow?.evidence?.failure_cause === "credential_unconfirmed" && proposalRow(V6)?.status === "proposed", { sUnconf, ev: uRow?.evidence })
    const sOk = await sendWith("cred-pass", true)
    check("§M CONTROL — on a confirmed credential the same send goes out, and its failure path carries no credential cause", sOk.ok && sOk.status === "sent" && dispatched === 2 && !requestsFor(V6).find((r) => r.id === sOk.requestId)?.evidence?.failure_cause, sOk)
  }

  // ═══ §G WIRING ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G wiring — the gate is inside the egress, before the claim; the UI reaches the doors")
  const lib = code("lib/esign/addendum-signature-request.ts")
  const fnBody = (src: string, name: string) => { const i = src.indexOf(`export async function ${name}(`); if (i < 0) return ""; const j = src.indexOf("\nexport async function ", i + 10); return src.slice(i, j < 0 ? undefined : j) }
  const send_ = fnBody(lib, "requestAddendumSignatures")
  const gateAt = send_.indexOf("agentApprovalGate(")
  const claimAt = send_.indexOf('from("signature_requests").insert(')
  const dispatchAt = send_.indexOf('dep(deps, "dispatch")')
  check("G1 POSITIVE CONTROL — the scanner finds the send's claim insert and its dispatch in stripped source", claimAt > 0 && dispatchAt > claimAt)
  check("G1 THE GATE IS INSIDE THE SERVER-SIDE SEND EGRESS — requestAddendumSignatures calls agentApprovalGate BEFORE it claims a request or reaches the dispatch (not a disabled button)", gateAt > 0 && gateAt < claimAt, { gateAt, claimAt })
  const ho = fnBody(lib, "startAddendumHandoff")
  check("G1 …and the hand-off egress calls it before its own insert", ho.indexOf("agentApprovalGate(") > 0 && ho.indexOf("agentApprovalGate(") < ho.indexOf('from("signature_requests").insert('))
  const ui = code("app/dashboard/offers/outside-offer-threads.tsx")
  check("G2 THE UI (the existing panel, extended) reaches the three new doors — submit, approve/deny, reconcile", /submitAddendumForAgentApproval\(/.test(ui) && /decideAddendumAgentApproval\(/.test(ui) && /reconcileAddendumSignatureRequest\(/.test(ui))
  const page = code("app/dashboard/transactions/[id]/page.tsx")
  const section_ = code("app/dashboard/transactions/[id]/addendum-section.tsx")
  check("G2 THE DEAL PAGE mounts the same panel (the TC had no surface: the offers card lists an agent's own offers only)", /<AddendumSection\b/.test(page) && /<AddendumSignaturePanel\b/.test(section_))
  check("G2 …and on a deal the panel uploads through the DEAL's door (any assigned deal, offer or not)", /\/api\/transactions\/\$\{t\.transactionId\}\/upload-document/.test(raw("app/dashboard/offers/outside-offer-threads.tsx")) && /uploadDoorFor\(/.test(ui))
  const recorded = code("app/actions/buyer-offer/record-contract-addendum.ts") + code("app/actions/seller-listing/listing-agreement-amendment.ts")
  // "Consults a TC assignment" is the RULE, not one spelling of it: the table read directly, or any face of the ONE coordinator
  // crossing (lib/auth/agent-work-oversight.ts — the proposed-addendum module reads its coordinator rows through it since wave 159),
  // or the assigned-work rule built on it. A finder that knew only the table's name would read a recorder that started admitting a
  // coordinator THROUGH the crossing as clean.
  const TC_ASSIGNMENT = /assignedCoordinatorOn|transaction_coordinators|transaction_assignments|resolveCoordinatorRecordIdsForUser|resolveUserIdsForCoordinatorRecords|resolveDealCoordinatorUserIds|resolveAssignedWork|assertAssignedWork/
  check("G3 the EXECUTED-addendum recorders still admit no coordinator (an unapproved packet cannot modify controlling terms through them): they gate on the tenant-admin roster and never consult a TC assignment",
    /TENANT_ADMIN_USER_TYPES/.test(recorded) && !TC_ASSIGNMENT.test(recorded))
  check("G3 POSITIVE CONTROL — the same scan DOES see the TC assignment in the proposed-addendum module (through the one coordinator crossing)", TC_ASSIGNMENT.test(lib) && /resolveCoordinatorRecordIdsForUser\(/.test(lib) && /assignedCoordinatorOn\(/.test(lib))
}

main()
  .catch((e) => { failed++; fails.push(`threw: ${(e as Error)?.stack ?? e}`); console.log(`  ✗ threw: ${(e as Error)?.stack ?? e}`) })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`)
    console.log(failed === 0 ? "WAVE157_O1_PASS" : "WAVE157_O1_FAIL")
    console.log(`
BLIND SPOTS (published):
  · SIMULATED — every e-sign provider call is the in-memory sandbox (counted); no live DocuSign / Dotloop / SkySlope envelope was cut.
    The provider's "unknown outcome" is modelled as a send that throws "socket hang up"; a real provider lookup by our record id is
    not available through the provider interface, so reconciliation is a PERSON's statement of what the e-sign account shows.
  · the fingerprint hashes the packet's BYTES fetched through the storage link seam (stubbed here); a live storage outage refuses the
    approval / send (fail closed) — measured only on the stub.
  · the approval is stored on contract_term_versions.evidence by read-merge-write (the survivor stampProposal pattern): a CONCURRENT
    unrelated evidence write can be lost; the send re-takes the fingerprint, so a lost write can only REFUSE, never admit.
  · the approver's authority is re-read at send time (deal agent, else TENANT_ADMIN_USER_TYPES in the tenant) — the team-lead /
    compliance seats the existing send policy admits are admitted as approvers too; no narrower approver roster was ruled.
  · an addendum on an offer chain with NO transaction has no assigned coordinator, so a TC is refused there by design.
  · the deal page mount is source-checked, not rendered; the client panel's controls are courtesy — the server refuses regardless.`)
    process.exit(failed === 0 ? 0 : 1)
  })
