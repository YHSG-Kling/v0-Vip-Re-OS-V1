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
const quiet = async <T,>(f: () => Promise<T>): Promise<T> => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await f() } finally { console.error = e; console.warn = w; console.log = l } }

// ── THE WORLD (counted seams; data: modules read state from globalThis.__W157O1) ────────────────────────────────────────────
const G = globalThis as any
G.__W157O1 = { db: null as any, caller: null as any, choice: null as any, readiness: new Map<string, boolean>(), events: [] as any[], signals: [] as any[], bytes: new Map<string, Uint8Array>(), fetches: 0, sandbox: null as any }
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
const OFFER = "d0000000-0000-4000-8000-000000000001", TXN = "e0000000-0000-4000-8000-000000000001"
const DOC = "f0000000-0000-4000-8000-000000000001", DOC2 = "f0000000-0000-4000-8000-000000000002", DOC3 = "f0000000-0000-4000-8000-000000000003"
const PATH = (d: string) => `https://x.supabase.co/storage/v1/object/sign/documents/b/c/${d}.pdf`
const enc = (s: string) => new TextEncoder().encode(s)

function makeSandbox() {
  const recipients = new Map<string, Array<{ name: string; email: string; role: string }>>()
  const signed = new Map<string, Set<string>>()
  let seq = 0
  const sb = {
    calls: [] as Array<[string, any]>, throwSend: false, recipients, signed,
    sign(env: string, email: string) { const s = signed.get(env) ?? new Set<string>(); s.add(email); signed.set(env, s) },
    async createTransaction(req: any) { sb.calls.push(["create", req]); return { success: true, externalTransactionId: `ENV-${++seq}` } },
    async attachForms(req: any) { sb.calls.push(["attach", req]); return { success: true, attachedCount: req.forms.length } },
    async sendForSignature(req: any) { sb.calls.push(["send", req]); if (sb.throwSend) throw new Error("socket hang up"); recipients.set(req.externalTransactionId, req.signers); return { success: true } },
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
    ],
    agents: [{ id: AG, user_id: U_AGENT, brokerage_id: B, status: "active" }, { id: AG_OTHER, user_id: U_OTHER, brokerage_id: B, status: "active" }, { id: AG_X, user_id: U_X, brokerage_id: B2, status: "active" }],
    transaction_coordinators: [{ id: TC1, brokerage_id: B, user_id: U_TC, is_active: true, display_name: "Tia Coordinator" }, { id: TC2, brokerage_id: B, user_id: U_TC2, is_active: true, display_name: "Unassigned TC" }],
    transaction_assignments: [],
    contacts: [
      { id: BUYER, brokerage_id: B, first_name: "Bea", last_name: "Buyer", email: "bea.buyer@mail.example" },
      { id: SELLER, brokerage_id: B, first_name: "Sam", last_name: "Seller", email: "sam.seller@mail.example" },
    ],
    offers: [{ id: OFFER, brokerage_id: B, agent_id: AG, contact_id: BUYER, listing_id: null, parent_offer_id: null, offer_type: "standard", current_round: 1, status: "accepted", property_address: "12 Oak St", transaction_id: TXN, metadata: {}, created_at: "2026-10-01T00:00:00Z" }],
    transactions: [{ id: TXN, brokerage_id: B, agent_id: AG, offer_id: OFFER, coordinator_id: TC1, buyer_contact_id: BUYER, seller_contact_id: SELLER, property_address: "12 Oak St", property_state: "NY", contract_date: day(-30), contract_closing_date: day(30), stage: "under_contract", status: "active" }],
    transaction_participants: [{ id: "tp-1", brokerage_id: B, transaction_id: TXN, role: "buyer_attorney", name: "Ada Attorney", email: "ada@lawfirm.example" }],
    contract_term_versions: [
      { id: "ctv-offer-1", brokerage_id: B, root_offer_id: OFFER, transaction_id: TXN, offer_id: OFFER, document_id: null, version_no: 1, source: "offer", status: "executed", terms: { purchase_price: 500000, closing_date: day(30) }, executed_at: "2026-10-01T12:00:00Z", recorded_by: U_AGENT, evidence: {}, created_at: "2026-10-01T12:00:00Z" },
    ],
    documents: [DOC, DOC2, DOC3].map((d, i) => ({ id: d, brokerage_id: B, transaction_id: TXN, storage_url: `${PATH(d)}?token=old`, metadata: { file_name: `Addendum ${i + 1}.pdf` }, signature_completeness: null })),
    signature_requests: [], notifications: [], tasks: [], agent_action_ledger: [], document_field_extractions: [],
  }, { uuidIds: true, stampCreatedAt: true })
  ;(mem as any).storage = { from: (bucket: string) => ({ upload: async (path: string) => ({ data: { path, bucket }, error: null }) }) }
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
  tx.agent_id = AG
  check("157O.4 NEGATIVE (the approver is no longer the deal's agent) — the deal was reassigned after approval: refused with the repair (submit to the current agent)", !reassigned.success && /no longer the deal's agent/.test(reassigned.error ?? "") && unchanged(snap), reassigned)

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
    && req?.evidence?.agent_approval?.digest === rec2?.digest && req?.evidence?.agent_approval?.approved_by === U_AGENT && req?.evidence?.agent_approval?.transaction_id === TXN, req?.evidence)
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
  check("…the sweep does NOT expire it past its expiry (expiry would free a resend without reconciliation); POSITIVE CONTROL: an ordinary pending request with the same expiry IS expired by the same sweep",
    requestsFor(V3)[0]?.request_status === "pending" && controlExpired && sweep.expired === 1, { status: requestsFor(V3)[0]?.request_status, controlExpired, sweep })
  check("…the deal coordinator was signalled (addendum_signature_outcome_unknown)", G.__W157O1.signals.some((s: any) => s.signalType === "addendum_signature_outcome_unknown"))
  as(U_OTHER, "agent"); const recOther = await call(D, "reconcileAddendumSignatureRequest", { requestId: unkRow?.id, finding: "not_sent" })
  as(U_AGENT, "agent"); const recon = await call(D, "reconcileAddendumSignatureRequest", { requestId: unkRow?.id, finding: "not_sent" })
  const resent = await call(D, "requestAddendumSignatures", { versionId: V3, choices: { includeAttorneys: false } })
  check("RECONCILE — another agent cannot reconcile; the deal's agent records 'not sent' (the request fails with that finding) and ONLY THEN a new send goes out (POSITIVE CONTROL: the agent sends without a coordinator's approval, as before)",
    !recOther.success && recon.success && requestsFor(V3).some((r) => r.request_status === "failed" && r.evidence?.reconciled_finding === "not_sent") && resent.success && resent.status === "sent", { recOther, recon, resent })

  // ═══ §E / §F the people are told; executed terms ═══════════════════════════════════════════════════════════════════════════
  section("§E / §F signer states reach the agent AND the TC; executed terms; an unapproved packet is held")
  check("§E SENT → the agent is told it is out for signature (the TC who sent it is not belled about their own act)", db().tables.notifications.some((n) => n.type === "esign.addendum.attention" && n.user_id === U_AGENT && /sent for signatures/i.test(n.title)))
  const ev = (event: string) => quiet(() => C.applyAddendumProviderEvent(db(), { brokerageId: B, envelopeId: "ENV-1", provider: "docusign", event, status: null }))
  await ev("envelope-viewed"); await ev("envelope-viewed")
  check("§E VIEWED → the agent AND the TC are told, ONCE (the first stamp wins; a redelivery rings nothing)", bells("esign.addendum.viewed", U_AGENT) === 1 && bells("esign.addendum.viewed", U_TC) === 1)
  sb().sign("ENV-1", "bea.buyer@mail.example")
  await quiet(() => C.syncAddendumSignatureRequest(db(), { brokerageId: B, requestId: sent.requestId, source: "cron" }))
  check("§E PARTLY SIGNED → both told; partly signed is NOT executed (the governing closing date is unchanged)", bells("esign.addendum.partially_signed", U_AGENT) === 1 && bells("esign.addendum.partially_signed", U_TC) === 1)
  const gov0 = await T.governingContractTerms(db(), B, { transactionId: TXN })
  sb().sign("ENV-1", "sam.seller@mail.example"); sb().sign("ENV-1", "ada@lawfirm.example")
  G.__W157O1.bytes.set("https://provider.example/ENV-1/signed.pdf", enc("signed ENV-1"))
  const done = await quiet(() => C.syncAddendumSignatureRequest(db(), { brokerageId: B, requestId: sent.requestId, source: "cron" }))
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
  const forged = await quiet(() => C.syncAddendumSignatureRequest(db(), { brokerageId: B, requestId: "aaaaaaaa-0000-4000-8000-000000000004", source: "cron" }))
  const gov2 = await T.governingContractTerms(db(), B, { transactionId: TXN })
  check("§F NEGATIVE — a coordinator-sent packet with NO recorded agent approval is HELD at completion (compliance is signalled) and changes NO controlling term",
    forged.ok && forged.executed === false && /without a recorded approval/.test(forged.held ?? "") && gov2.ok && gov2.governing.values.closing_date === "2027-01-05" && G.__W157O1.signals.some((s: any) => s.signalType === "addendum_execution_held"), { forged, closing: gov2.governing?.values?.closing_date })

  // the agent's own doors stay the agent's
  as(U_TC, "tc")
  const tcVoid = await call(D, "voidAddendumSignatureRequest", { requestId: "aaaaaaaa-0000-4000-8000-000000000004", reason: "x" })
  const tcFile = await call(D, "fileSignedAddendumCopy", { requestId: "aaaaaaaa-0000-4000-8000-000000000004", documentId: DOC2, executedOn: new Date().toISOString().slice(0, 10) })
  check("§B VOID and FILE-SIGNED-COPY stay the agent's / an admin's — the TC is refused both (a void reaches signers; a filed copy can execute terms)", !tcVoid.success && !tcFile.success, { tcVoid, tcFile })
  const p5 = await call(D, "proposeContractAddendum", { transactionId: TXN, kind: "addendum", documentId: DOC3, terms: { closing_date: "2027-03-01" } })
  const wd = await call(D, "withdrawProposedAddendum", { versionId: p5.versionId, reason: "revising" })
  check("§B WITHDRAW — the assigned TC withdraws a proposal that is not out for signature (revision = withdraw + propose again)", p5.success && wd.success && proposalRow(p5.versionId)?.status === "void", { p5, wd })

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
  const recorded = code("app/actions/buyer-offer/record-contract-addendum.ts") + code("app/actions/seller-listing/listing-agreement-amendment.ts")
  check("G3 the EXECUTED-addendum recorders still admit no coordinator (an unapproved packet cannot modify controlling terms through them): they gate on the tenant-admin roster and never consult a TC assignment",
    /TENANT_ADMIN_USER_TYPES/.test(recorded) && !/assignedCoordinatorOn|transaction_coordinators/.test(recorded))
  check("G3 POSITIVE CONTROL — the same scan DOES see the TC assignment in the proposed-addendum module", /transaction_coordinators/.test(lib) && /assignedCoordinatorOn\(/.test(lib))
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
