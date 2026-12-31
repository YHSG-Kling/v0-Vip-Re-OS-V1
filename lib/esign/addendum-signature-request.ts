/**
 * lib/esign/addendum-signature-request.ts — THE REQUESTED-SIGNATURES DOOR FOR A PROPOSED ADDENDUM, I/O half (wave 152, lane 152F).
 *
 * Owner (verbatim, wave 152): "the requested signatures on a proposed addendum door needs to be built as it says not implemented."
 * Origin: wave 151 lane 151K recorded the door as EVALUATED—NOT IMPLEMENTED ("the e-sign request survivors are form-submission and
 * offer-packet shaped; a document-level request door is a new capability").
 *
 * ── THE STATE MACHINE, ON THE SURVIVORS (nothing here is a new e-sign abstraction) ────────────────────────────────────────
 *   PROPOSED ADDENDUM            contract_term_versions, source addendum | amendment, status proposed (the ONE recorder,
 *                                lib/offers/governing-terms.ts recordContractTermsVersion — lane 152E's; called, never edited)
 *   → CONTRACT ASSOCIATION       governingContractTerms: an executed contract must exist (there is nothing to amend otherwise)
 *   → PARTIES RESOLVED           planAddendumSignatureRouting (pure): represented principals in our envelope; a side another
 *                                brokerage represents signs through ITS agent; attorneys review; broker approval ≠ a signature
 *   → AUTHORITY + COMPLIANCE     the contract's agent or a tenant admin; the sender clear to transact (checkAgentTransactable);
 *                                a commission change held for a brokerage-finance admin (hold-for-human)
 *   → PROVIDER REQUEST           the request row is CLAIMED first (m953: one live request per proposal — a replay returns the
 *                                request already out, never a second envelope), then the ONE dispatch core
 *                                lib/esign/dispatch-packet.ts dispatchEsignPacket (the tenant's selection / the platform default /
 *                                the Google Drive hand-off), under withActionLedger (LAW 5 evidence)
 *   → sent / delivered / viewed / partially_signed / declined / voided / expired / failed — provider events (webhooks, through
 *                                lib/forms/esign-execution-loop.ts) and the poll (lib/transactions/esign-doc-sync-sweep.ts)
 *   → COMPLETION                 the provider's own signer list, read with the tenant's credential (never the event name); a
 *                                partial envelope is never executed
 *   → SIGNED COPY                retrieved, sha256 pinned on FIRST authenticated retrieval; a later copy with another hash is
 *                                refused and flagged, never recorded
 *   → EXECUTED VERSION           recordContractTermsVersion(status executed) — which re-reads the contract through the ONE reader,
 *                                re-runs compliance on the changed terms, moves the closing date through its governed writer and
 *                                notifies the deal team (governing-terms-consequences.ts)
 *   → NOTIFICATIONS              the provider emails the signers; the deal team hears each hop once (compare-and-set transitions).
 *
 * Every function takes the caller's client (service client from a door after its session gate / a webhook / the sweep; the
 * in-memory client in scripts/addendum-signatures-guard.ts) and seams for every vendor reach (`deps`). Defaults load the
 * server-only survivors lazily, so a tsx proof can inject a sandbox provider instead.
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import { createHash } from "node:crypto"
import { governingContractTerms, recordContractTermsVersion, type RecordVersionInput } from "@/lib/offers/governing-terms"
import { OUTSIDE_LOOP_KEY, OUTSIDE_RECIPIENT_VERIFICATIONS, normalizeEmail } from "@/lib/offers/outside-offer-loop"
import { OUTSIDE_LISTING_AGENT_EMAIL_KEY, OUTSIDE_LISTING_AGENT_NAME_KEY } from "@/lib/inbound-mail/offer-detect"
import { TENANT_ADMIN_USER_TYPES, BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"
import { NUDGE_HOURS, ESCALATE_HOURS } from "@/lib/kernel/signature-chase"
import { presentTenantError } from "@/lib/errors"
import { CONNECTION_TRUTH_LABEL, connectionTruthOfCredential, type ConnectionTruth } from "@/lib/connections/connection-truth"
import type { DispatchPacketInput, DispatchPacketResult } from "@/lib/esign/dispatch-packet"
import type { ITransactionProvider } from "@/lib/integrations/providers/transaction-provider.interface"
import {
  LIVE_SIGNATURE_REQUEST_STATUSES, canAdvanceSignatureRequest, describeAddendumRequest, isLiveSignatureRequest, planAddendumSignatureRouting,
  providerEventOutcome, requiredSignaturesFrom, signatureRoleOf,
  addendumApprovalPayload, addendumLifecycleState, canonicalJson, describeAgentApprovalRefusal,
  type AgentApprovalRefusal, type AgentReviewRecord, type AddendumLifecycleState,
  type AddendumPrincipal, type AddendumRequestDisplay, type AddendumRoutingInput, type AddendumRoutingPlan, type AddendumSide, type CounterpartyAgent,
  type SignatureRequestStatus,
} from "./addendum-signature-rules"

type Svc = SupabaseClient<any, any, any>

/** The verified session caller (the door resolves it with requireCaller BEFORE the service client is created). */
export interface AddendumActor { userId: string; brokerageId: string; userType: string | null; teamId: string | null }

type ProviderClient = Pick<ITransactionProvider, "getSignatureStatus" | "syncDocuments" | "voidTransaction">

/** Every vendor reach is a seam. Omitted → the production survivor, loaded lazily. */
interface AddendumSignatureDeps {
  now?: () => Date
  /** Preflight: which e-sign route the sender's account has (resolveESignChoice). Nothing is written when it has none. */
  esignChoice?: (ctx: { brokerageId: string; userId: string; teamId: string | null }) => Promise<{ ok: true; kind: "google" | "api"; providerName: string; credentialId?: string | null; resolvedScope?: string | null } | { ok: false; error: string }>
  /** WAVE 157 (157O.1 round 3, lane 157L's vocabulary): did the PROVIDER confirm the credential the route found? Default: the
   *  credential's own row through connectionTruthOfCredential (lib/connections/connection-truth.ts) — the ONE rule. */
  credentialTruth?: (svc: Svc, route: { credentialId: string | null; resolvedScope: string | null }) => Promise<ConnectionTruth>
  dispatch?: (svc: Svc, input: DispatchPacketInput) => Promise<DispatchPacketResult>
  /** The account that SENT the envelope (resolveESignProviderForActor with the provider hint). */
  provider?: (ctx: { brokerageId: string; userId: string | null; provider: string }) => Promise<ProviderClient>
  fetchBytes?: (url: string) => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }>
  storeSignedCopy?: (svc: Svc, input: { envelopeId: string; brokerageId: string; contactId: string | null; transactionId: string | null; offerId: string | null; requestId: string; bytes: Uint8Array; sha256: string; fileName: string; documentType?: string; scan?: boolean; metadata: Record<string, unknown> }) => Promise<{ ok: true; documentId: string } | { ok: false; error: string }>
  recordExecuted?: (svc: Svc, input: RecordVersionInput) => ReturnType<typeof recordContractTermsVersion>
  readiness?: (svc: Svc, userId: string) => Promise<{ transactable: boolean; message: string | null; blockers: string[] }>
  /** A fresh short-lived link to the addendum file, minted at use (documents.storage_url stores a reference — lib/storage/signed-doc-url.ts). */
  documentUrl?: (svc: Svc, storageUrl: string) => Promise<string | null>
  event?: (svc: Svc, brokerageId: string, input: { event_type: string; payload: Record<string, unknown>; source: "ui" | "webhook" | "system" | "cron"; user_id?: string | null; entity_type?: string; entity_id?: string; dedupe_key?: string }) => Promise<unknown>
  signal?: (input: { brokerageId: string; fromManager: "deal_coordinator" | "compliance_officer"; toManager: "deal_coordinator" | "compliance_officer"; signalType: string; message: string; entityType: string; entityId: string; payload?: Record<string, unknown> }, svc: Svc) => Promise<{ ok: boolean }>
}

/** WAVE 157 (157O.1 round 3): why an e-signed addendum's initials wait for a person — read by the packet review's hold. */
export const ADDENDUM_INITIALS_UNATTESTED_NOTE = "the e-sign provider confirmed signatures but not initials — a reviewer confirms the initials"
/** WAVE 157 (157O.1): the one sentence for a send whose outcome the provider never confirmed — reconcile before any resend. */
const OUTCOME_UNKNOWN_MESSAGE = "We could not confirm whether the e-sign provider sent this addendum, so it is NOT being sent again automatically — nobody receives it twice. Check the e-sign account, then mark it here as sent (with its reference) or not sent; only then can it be sent again."
const REQUEST_TTL_DAYS = 14 // the survivor writers' expiry (lib/workflow/adapters/send-for-esign.ts, app/actions/dotloop-integration.ts)
const REQUEST_COLUMNS = "id, brokerage_id, transaction_id, contact_id, contract_term_version_id, request_status, provider_envelope_id, all_parties, signing_order, sent_at, expires_at, completed_at, signing_url, evidence, created_at"
const ADDENDUM_SOURCES = ["addendum", "amendment"]

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex")
const iso = (d: Date) => d.toISOString()
const lower = (s: unknown) => String(s ?? "").toLowerCase()

// ─── defaults (the production survivors) ──────────────────────────────────────────────────────────────────────────────────

const DEFAULTS: Required<Omit<AddendumSignatureDeps, "now">> = {
  esignChoice: async (ctx) => {
    const { resolveESignChoice } = await import("@/lib/integrations/resolve-esign-provider")
    const c = await resolveESignChoice(ctx)
    if (!c.ok) return { ok: false, error: c.error }
    return c.kind === "api" ? { ok: true, kind: "api", providerName: c.providerName, credentialId: c.resolved.credentialId, resolvedScope: c.resolved.resolvedScope } : { ok: true, kind: c.kind, providerName: c.providerName }
  },
  dispatch: async (svc, input) => (await import("@/lib/esign/dispatch-packet")).dispatchEsignPacket(svc, input),
  credentialTruth: async (svc, route) => {
    // The platform's own DocuSign account (the default with nothing connected) has no confirmation record in any store, and a
    // credential id the route did not name cannot be read: neither is "confirmed". A refused read is not "confirmed" either.
    if (!route.credentialId || route.resolvedScope === "platform") return "saved_unconfirmed"
    const { data, error } = await svc.from("platform_credentials").select("is_active, test_status").eq("id", route.credentialId).maybeSingle()
    if (error) { console.error(`[addendum-signatures] credential ${route.credentialId}: its confirmation could not be read (${error.message})`); return "saved_unconfirmed" }
    return connectionTruthOfCredential(data as { is_active?: boolean | null; test_status?: string | null } | null)
  },
  provider: async (ctx) => {
    const { resolveESignProviderForActor } = await import("@/lib/integrations/resolve-esign-provider")
    return (await resolveESignProviderForActor({ brokerageId: ctx.brokerageId, userId: ctx.userId, provider: ctx.provider })).provider
  },
  fetchBytes: async (url) => {
    const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
    const got = await callConnector<Buffer>({ connector: "asset-download", url, method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 60_000 })
    return got.ok && got.data ? { ok: true, bytes: new Uint8Array(got.data) } : { ok: false, error: got.error ?? `HTTP ${got.status}` }
  },
  storeSignedCopy: async (svc, input) => {
    // The same path the offer upload route takes (app/api/offers/[offerId]/upload-document): private `documents` bucket →
    // issueBucketObjectUrl → uploadDocument (classifier). The provider's URL expires; the deal file keeps its own copy.
    const path = `${input.brokerageId}/${input.contactId ?? "anon"}/addendum-signed/${input.requestId}_${input.sha256.slice(0, 12)}.pdf`
    const { error: upErr } = await svc.storage.from("documents").upload(path, input.bytes as never, { contentType: "application/pdf", upsert: true })
    if (upErr) return { ok: false, error: `the signed copy could not be stored: ${upErr.message}` }
    const { issueBucketObjectUrl } = await import("@/lib/storage/document-buckets")
    const issued = await issueBucketObjectUrl(svc as never, { bucket: "documents", objectPath: path })
    if (!issued.ok) return { ok: false, error: `the signed copy was stored but no link could be issued: ${issued.reason}` }
    const { uploadDocument } = await import("@/lib/documents/upload-document")
    // one row per envelope's signed copy: a duplicate or concurrent completion hits the same id
    const { providerDocumentId } = await import("@/lib/esign-webhooks/retain-provider-document")
    const documentId = providerDocumentId(input.brokerageId, input.envelopeId, "combined")
    const r = await uploadDocument({ documentId, brokerageId: input.brokerageId, storageUrl: issued.url, fileName: input.fileName, documentType: input.documentType ?? "addendum", ...(input.scan === false ? { scan: false } : {}), contactId: input.contactId, offerId: input.offerId, transactionId: input.transactionId, metadata: { ...input.metadata, storage_path: path, sha256: input.sha256 } })
    if (r.success && r.documentId) return { ok: true, documentId: r.documentId }
    const { data: kept } = await svc.from("documents").select("id").eq("id", documentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    return kept ? { ok: true, documentId } : { ok: false, error: r.error ?? "the signed copy could not be filed" }
  },
  recordExecuted: (svc, input) => recordContractTermsVersion(svc, input),
  readiness: async (svc, userId) => (await import("@/lib/compliance/agent-readiness-gate")).checkAgentTransactable(svc, userId),
  documentUrl: async (svc, storageUrl) => {
    const { signableDocumentUrl } = await import("@/lib/storage/signed-doc-url")
    return signableDocumentUrl(svc, storageUrl, (await import("@/lib/storage/document-buckets")).issueBucketObjectUrl)
  },
  event: async (svc, brokerageId, input) => (await import("@/lib/events/lifecycle-event-core")).recordLifecycleEvent(svc, brokerageId, input as never, { dedupeWindowHours: null }),
  signal: async (input, svc) => (await import("@/lib/kernel/manager-signals")).publishManagerSignal(input, svc as never),
}
const dep = <K extends keyof typeof DEFAULTS>(deps: AddendumSignatureDeps, k: K) => (deps[k] ?? DEFAULTS[k]) as (typeof DEFAULTS)[K]
const nowOf = (deps: AddendumSignatureDeps) => (deps.now ?? (() => new Date()))()

// ─── the context of one proposed addendum ─────────────────────────────────────────────────────────────────────────────────

interface ProposalRow { id: string; root_offer_id: string | null; transaction_id: string | null; offer_id: string | null; document_id: string | null; source: string; status: string; terms: Record<string, unknown>; evidence: Record<string, any>; version_no: number }

interface SigningContext {
  proposal: ProposalRow
  transactionId: string | null
  rootOfferId: string | null
  propertyAddress: string | null
  /** agents.id of the contract's agent (the deal's agent, else the offer chain's) — and that agent's users.id. */
  agentId: string | null
  agentUserId: string | null
  /** WAVE 157 (157O.1 round 2): EVERY agent assigned to the deal — agent_id, buyer_agent_id, seller_agent_id (the deal desk's
   *  agentsOnDeal) — as agents.id → users.id, tenant-pinned. Only these approve a coordinator's revision. */
  dealAgents: Array<{ agentId: string; userId: string | null }>
  /** The principal contact the request row hangs off (our client) — signature_requests.contact_id. */
  contactId: string | null
  document: { id: string; storageUrl: string | null; name: string } | null
  routingBase: Pick<AddendumRoutingInput, "representedSides" | "principals" | "counterpartyAgents" | "attorneys" | "changedTermKeys" | "brokerApproval" | "joinderHold">
}

type Fail = { ok: false; code: string; message: string }
const fail = (code: string, message: string): Fail => ({ ok: false, code, message })
/** A read that could not run: the TENANT hears what happened, that nothing changed, and who can act; the database's own words stay
 *  in the server log (the charter's message contract — no SQL / RLS / provider strings in tenant copy). */
// PRESENTER WIRING (wave 152, lane 152K — the integrator queue): both copy helpers now compose through THE tenant
// presenter (lib/errors/index.ts presentTenantError): the raw refusal is LOGGED with a quotable reference, the sentence
// passes the ONE tenant-copy gate (a leaking label is replaced, never shown), and "nothing was changed" is said only as
// the work truth. Same 23 call sites, same contract shape.
const unreadable = (what: string, detail: string): Fail =>
  fail("unreadable", presentTenantError({
    what: `${what} could not be read right now, so nothing was sent`, raw: `${what} could not be read: ${detail}`,
    work: { state: "unchanged" }, next: "platform_support", action: { label: "Try again in a moment" }, context: "addendum-signatures",
  }).sentence)
/** A write that could not land: same contract — the detail is logged, the tenant hears the outcome and the next step. */
const unsaved = (what: string, detail: string, next: string): string =>
  presentTenantError({ what: `${what}. ${next}`, raw: `${what}: ${detail}`, next: "you", action: null, context: "addendum-signatures" }).sentence

async function loadProposal(svc: Svc, brokerageId: string, versionId: string): Promise<{ ok: true; row: ProposalRow } | Fail> {
  const { data, error } = await svc.from("contract_term_versions").select("id, root_offer_id, transaction_id, offer_id, document_id, source, status, terms, evidence, version_no").eq("id", versionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return unreadable("The proposed addendum", error.message)
  if (!data) return fail("not_found", "That proposed addendum is not on file for your account.")
  const row = data as ProposalRow
  if (!ADDENDUM_SOURCES.includes(row.source)) return fail("not_addendum", "Only an addendum or an amendment is sent for signature here.")
  return { ok: true, row: { ...row, evidence: (row.evidence ?? {}) as Record<string, any>, terms: (row.terms ?? {}) as Record<string, unknown> } }
}

const nameOf = (c: { first_name?: string | null; last_name?: string | null } | null | undefined) => [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim() || null

async function loadSigningContext(svc: Svc, brokerageId: string, versionId: string): Promise<{ ok: true; ctx: SigningContext } | Fail> {
  const p = await loadProposal(svc, brokerageId, versionId)
  if (!p.ok) return p
  const proposal = p.row
  // AUTHORITATIVE ASSOCIATION — the ONE reader: an addendum amends an EXECUTED contract.
  const gov = await governingContractTerms(svc, brokerageId, proposal.transaction_id ? { transactionId: proposal.transaction_id } : { offerId: proposal.root_offer_id as string })
  if (!gov.ok) return unreadable("The contract this addendum changes", gov.reason)
  if (!gov.governing.governingVersion) return fail("no_contract", "There is no executed contract for this addendum to change yet — an addendum changes a contract both parties have signed.")
  const transactionId = proposal.transaction_id ?? gov.transactionId
  const rootOfferId = proposal.root_offer_id ?? gov.rootOfferId

  const representedSides: AddendumSide[] = []
  const principals: AddendumPrincipal[] = []
  const counterpartyAgents: CounterpartyAgent[] = []
  const attorneys: Array<{ name: string | null; email: string | null; role: string }> = []
  let agentId: string | null = null
  let contactId: string | null = null
  let propertyAddress: string | null = null
  let rootMeta: Record<string, any> = {}
  let dealAgentIds: string[] = []
  let listingId: string | null = null
  let dealState = ""

  if (rootOfferId) {
    const { data: root, error } = await svc.from("offers").select("id, agent_id, contact_id, listing_id, property_address, metadata").eq("id", rootOfferId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return unreadable("The offer behind this contract", error.message)
    rootMeta = ((root as any)?.metadata ?? {}) as Record<string, any>
    agentId = ((root as any)?.agent_id as string | null) ?? null
    propertyAddress = ((root as any)?.property_address as string | null) ?? null
    listingId = ((root as any)?.listing_id as string | null) ?? null
    if (!transactionId && root) {
      // Before a transaction exists, the offer chain names the sides: our buyer (offers.contact_id) and — on an in-house listing —
      // the listing's seller; an OUTSIDE listing's seller is represented by the listing agent recorded on the offer.
      const buyerId = (root as any).contact_id as string | null
      if (buyerId) representedSides.push("buyer")
      let sellerId: string | null = null
      if ((root as any).listing_id) {
        const { data: listing, error: lErr } = await svc.from("listings").select("seller_contact_id").eq("id", (root as any).listing_id).eq("brokerage_id", brokerageId).maybeSingle()
        if (lErr) return unreadable("The listing behind this contract", lErr.message)
        sellerId = ((listing as any)?.seller_contact_id as string | null) ?? null
        if (sellerId) representedSides.push("seller")
      }
      const ids = [buyerId, sellerId].filter(Boolean) as string[]
      if (ids.length) {
        const { data: cs, error: cErr } = await svc.from("contacts").select("id, first_name, last_name, email").eq("brokerage_id", brokerageId).in("id", ids)
        if (cErr) return unreadable("The parties", cErr.message)
        for (const c of (cs ?? []) as any[]) principals.push({ side: c.id === buyerId ? "buyer" : "seller", role: c.id === buyerId ? "buyer" : "seller", name: nameOf(c), email: c.email ?? null, source: "contact" })
      }
      contactId = buyerId ?? sellerId
    }
  }

  if (transactionId) {
    const { data: tx, error } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id, buyer_contact_id, seller_contact_id, property_address, property_state, listing_id").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return unreadable("The transaction", error.message)
    if (!tx) return fail("not_found", "The transaction this addendum changes is not on file for your account.")
    const t = tx as Record<string, any>
    listingId = (t.listing_id as string | null) ?? listingId
    dealState = String(t.property_state ?? "").trim().toUpperCase()
    agentId = (t.agent_id as string | null) ?? agentId
    const { agentsOnDeal } = await import("@/lib/transactions/role-guard")
    dealAgentIds = agentsOnDeal(t)
    propertyAddress = (t.property_address as string | null) ?? propertyAddress
    // A represented principal has a contact FK on the deal; an outside principal has none (notifyTransactionParties' rule).
    if (t.buyer_contact_id) representedSides.push("buyer")
    if (t.seller_contact_id && t.seller_contact_id !== t.buyer_contact_id) representedSides.push("seller")
    const ids = [t.buyer_contact_id, t.seller_contact_id].filter(Boolean) as string[]
    if (ids.length) {
      const { data: cs, error: cErr } = await svc.from("contacts").select("id, first_name, last_name, email").eq("brokerage_id", brokerageId).in("id", ids)
      if (cErr) return unreadable("The parties", cErr.message)
      for (const c of (cs ?? []) as any[]) principals.push({ side: c.id === t.buyer_contact_id ? "buyer" : "seller", role: c.id === t.buyer_contact_id ? "buyer" : "seller", name: nameOf(c), email: c.email ?? null, source: "contact" })
    }
    contactId = (t.buyer_contact_id as string | null) ?? (t.seller_contact_id as string | null) ?? null
    const { data: roster, error: rErr } = await svc.from("transaction_participants").select("role, name, email").eq("brokerage_id", brokerageId).eq("transaction_id", transactionId)
    if (rErr) return unreadable("The deal's participant roster", rErr.message)
    for (const r of (roster ?? []) as Array<{ role: string | null; name: string | null; email: string | null }>) {
      const role = lower(r.role)
      if ((role === "co_buyer" || role === "co_seller") && representedSides.includes(role === "co_buyer" ? "buyer" : "seller")) principals.push({ side: role === "co_buyer" ? "buyer" : "seller", role: role as AddendumPrincipal["role"], name: r.name, email: r.email, source: "participant" })
      else if ((role === "buyer_agent" || role === "seller_agent") && !representedSides.includes(role === "buyer_agent" ? "buyer" : "seller")) counterpartyAgents.push({ side: role === "buyer_agent" ? "buyer" : "seller", name: r.name, email: r.email, verified: true })
      else if (role.includes("attorney")) attorneys.push({ name: r.name, email: r.email, role })
    }
  }

  // The outside listing agent the offer loop recorded (and verified) — the seller's route when the seller is not ours.
  if (!representedSides.includes("seller") && !counterpartyAgents.some((a) => a.side === "seller")) {
    const recorded = normalizeEmail((rootMeta[OUTSIDE_LISTING_AGENT_EMAIL_KEY] as string | undefined) ?? rootMeta[OUTSIDE_LOOP_KEY]?.counterparty?.email)
    const cp = rootMeta[OUTSIDE_LOOP_KEY]?.counterparty as { email?: string; verified_by?: string } | undefined
    const verified = !!cp && normalizeEmail(cp.email) === recorded && (OUTSIDE_RECIPIENT_VERIFICATIONS as readonly string[]).includes(String(cp.verified_by))
    if (recorded) counterpartyAgents.push({ side: "seller", name: (rootMeta[OUTSIDE_LISTING_AGENT_NAME_KEY] as string | undefined) ?? null, email: recorded, verified })
  }

  // THE SPOUSE WHO HAD TO JOIN THE CONTRACT JOINS WHAT CHANGES IT (wave 160, pilot A): the same recorded fact and rule as a send
  // (lib/esign/dispatch-packet.ts), applied here so the plan, the approval and its fingerprint all carry the spouse.
  let joinderHold: string | null = null
  const sellers = principals.filter((p) => p.side === "seller")
  if (sellers.length) {
    if (!listingId) {
      // no listing to read the rule or the recorded fact from: only a property state with no spouse rule lets it through
      const { SPOUSAL_JOINDER_STATES, PROPERTY_STATE_UNKNOWN } = await import("@/lib/compliance/signature-completeness")
      const code = (await import("@/lib/offers/regional-closing-costs")).normalizeStateCode(dealState)
      if (!code) joinderHold = PROPERTY_STATE_UNKNOWN
      else if (SPOUSAL_JOINDER_STATES[code]) joinderHold = `This contract is not linked to a listing, so whether the seller's spouse must sign${dealState ? ` under ${dealState} law` : ""} cannot be checked. Link the listing to the deal, then review the addendum again.`
    } else {
      const { withSpouseSigner, marriedSellerHold } = await import("@/lib/esign/dispatch-packet")
      const joined = await withSpouseSigner(svc, { brokerageId, userId: "", teamId: null, transactionType: "purchase", listingId, propertyAddress: propertyAddress ?? "", signers: sellers.map((p) => ({ name: p.name ?? "", email: p.email ?? "", role: p.role })), documents: [] })
      if (!joined.ok) return fail("unreadable", joined.error)
      const spouse = joined.input.signers.find((s) => s.role === "spouse")
      if (spouse) principals.push({ side: "seller", role: "spouse", name: spouse.name, email: spouse.email, source: "recorded" })
      joinderHold = await marriedSellerHold(svc, joined.input)
    }
  }

  if (!transactionId && agentId) dealAgentIds = [agentId]
  let dealAgents: SigningContext["dealAgents"] = []
  if (dealAgentIds.length) {
    const { data: agentRows, error: asErr } = await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("id", dealAgentIds)
    if (asErr) return unreadable("The deal's agents", asErr.message)
    const byId = new Map(((agentRows ?? []) as Array<{ id: string; user_id: string | null }>).map((a) => [a.id, a.user_id]))
    dealAgents = dealAgentIds.map((id) => ({ agentId: id, userId: byId.get(id) ?? null }))
  }
  let agentUserId: string | null = null
  if (agentId) {
    const { data: a, error: aErr } = await svc.from("agents").select("user_id").eq("id", agentId).maybeSingle()
    if (aErr) return unreadable("The contract's agent", aErr.message)
    agentUserId = ((a as any)?.user_id as string | null) ?? null
  }

  let document: SigningContext["document"] = null
  if (proposal.document_id) {
    const { data: d, error: dErr } = await svc.from("documents").select("id, storage_url, metadata").eq("id", proposal.document_id).eq("brokerage_id", brokerageId).maybeSingle()
    if (dErr) return unreadable("The addendum document", dErr.message)
    if (d) document = { id: (d as any).id, storageUrl: ((d as any).storage_url as string | null) ?? null, name: String(((d as any).metadata as any)?.file_name ?? `${proposal.source === "amendment" ? "Amendment" : "Addendum"} — ${propertyAddress ?? "contract"}`) }
  }

  const approval = proposal.evidence.broker_approval as { approved_by?: string; approved_at?: string } | undefined
  return {
    ok: true,
    ctx: {
      proposal, transactionId, rootOfferId, propertyAddress, agentId, agentUserId, dealAgents, contactId, document,
      routingBase: {
        representedSides, principals, counterpartyAgents, attorneys, joinderHold, changedTermKeys: Object.keys(proposal.terms),
        brokerApproval: approval?.approved_by && approval.approved_at ? { approvedBy: approval.approved_by, approvedAt: approval.approved_at } : null,
      },
    },
  }
}

/** Who is acting on a proposed addendum, and on what basis. `assigned_tc` is admitted only where a door opts in (`tc: true`). */
export type AddendumRole = "tenant_admin" | "contract_agent" | "assigned_tc"
type Authority = { ok: true; isAdmin: boolean; role: AddendumRole }

/**
 * WAVE 157 (lane 157O.1, D01) — IS THIS SESSION THE TRANSACTION COORDINATOR ASSIGNED TO THIS DEAL? The assignment relation that
 * already exists (lib/auth/deal-work-ownership.ts reads the same two facts): transactions.coordinator_id and
 * transaction_assignments.coordinator_id → transaction_coordinators(user_id). An inactive coordinator row (is_active false — the
 * reading lib/commission/commission-term-change.ts applies) is NOT assigned. Every read is tenant-pinned and error-checked; a
 * refused read REFUSES (fail closed). A `tc` seat with no assignment on THIS deal is not admitted — the deal desk
 * (lib/transactions/role-guard.ts) admits every `tc` seat to every deal; an addendum is narrower: only the assigned one.
 */
async function assignedCoordinatorOn(svc: Svc, actor: AddendumActor, transactionId: string): Promise<{ ok: true; assigned: boolean; coordinatorId: string | null } | Fail> {
  // this person's ACTIVE coordinator rows — the ONE coordinator crossing (lib/auth/agent-work-oversight.ts), read from the person's end
  const { resolveCoordinatorRecordIdsForUser } = await import("@/lib/auth/agent-work-oversight")
  const [mine, tx, asg] = await Promise.all([
    resolveCoordinatorRecordIdsForUser(svc, actor.brokerageId, actor.userId),
    svc.from("transactions").select("coordinator_id").eq("id", transactionId).eq("brokerage_id", actor.brokerageId).maybeSingle(),
    svc.from("transaction_assignments").select("coordinator_id").eq("transaction_id", transactionId).eq("brokerage_id", actor.brokerageId),
  ])
  if (!mine.ok) return unreadable("The deal's coordinator assignment", mine.error)
  for (const r of [tx, asg]) if (r.error) return unreadable("The deal's coordinator assignment", r.error.message)
  const active = new Set(mine.coordinatorIds)
  const assigned = [((tx.data ?? null) as { coordinator_id?: string | null } | null)?.coordinator_id ?? null, ...((asg.data ?? []) as Array<{ coordinator_id: string | null }>).map((r) => r.coordinator_id)].filter((x): x is string => !!x)
  const hit = assigned.find((id) => active.has(id)) ?? null
  return { ok: true, assigned: !!hit, coordinatorId: hit }
}

/**
 * The contract's agent or a tenant admin — the same gate as the executed-addendum door (record-contract-addendum.ts). WAVE 157
 * (157O.1, D01): a door that passes `tc: true` also admits the transaction coordinator ASSIGNED to this deal (assignedCoordinatorOn);
 * an addendum with no transaction yet has no assigned coordinator, so a TC is refused there. The TC's SEND is further held to the
 * agent's approval of the exact revision (agentApprovalGate) — admission here is not permission to send.
 */
/**
 * WAVE 159 (lane A2): a ROSTER seat is not tenant-wide reach. The roster seat's reach over THIS contract: with a deal, the ONE deal
 * desk (lib/transactions/role-guard.ts decideDealDesk — office-aware: a broker works the offices they oversee, a team lead the
 * teams they lead, the owner the tenant); without a deal yet, the one oversight rule on the contract's agent
 * (lib/auth/agent-work-oversight.ts — a contract with no agent is tenant-wide work only). The refusal is the rule's own English.
 */
async function rosterReachOver(svc: Svc, actor: AddendumActor, ctx: { transactionId: string | null | undefined; agentId: string | null | undefined }): Promise<{ ok: true } | Fail> {
  if (ctx.transactionId) {
    const { decideDealDesk } = await import("@/lib/transactions/role-guard")
    /* X2-05 (lane 159X2): a party act — the compliance officer's review reach is refused (code "compliance_review") */ const desk = await decideDealDesk({ userId: actor.userId, role: lower(actor.userType), brokerageId: actor.brokerageId, transactionId: ctx.transactionId, act: "deal" })
    if (desk.allowed) return { ok: true }
    return fail(desk.code === "deal_unreadable" || desk.code === "agent_unreadable" || desk.code === "team_unreadable" || desk.code === "office_unreadable" ? "unreadable" : "forbidden", desk.reason)
  }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc as any, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType }, { agentId: ctx.agentId ?? null }, "contract", { act: "deal" })
  return reach.ok ? { ok: true } : fail(reach.unreadable ? "unreadable" : "forbidden", reach.error)
}

async function authorize(svc: Svc, actor: AddendumActor, ctx: Pick<SigningContext, "agentId" | "transactionId">, opts: { tc?: boolean } = {}): Promise<Authority | Fail> {
  if (TENANT_ADMIN_USER_TYPES.has(lower(actor.userType))) {
    const reach = await rosterReachOver(svc, actor, ctx)
    return reach.ok ? { ok: true, isAdmin: true, role: "tenant_admin" } : reach
  }
  const mine = await resolveAgentIdInBrokerage(svc, actor.userId, actor.brokerageId)
  if (mine && ctx.agentId && mine === ctx.agentId) return { ok: true, isAdmin: false, role: "contract_agent" }
  if (opts.tc && ctx.transactionId) {
    const tc = await assignedCoordinatorOn(svc, actor, ctx.transactionId)
    if (!tc.ok) return tc
    if (tc.assigned) return { ok: true, isAdmin: false, role: "assigned_tc" }
  }
  return fail("forbidden", opts.tc
    ? "Only the contract's agent or a brokerage admin — or the transaction coordinator assigned to this deal — can work on this addendum."
    : "Only the contract's agent or a brokerage admin can send this addendum for signature.")
}

/** What the sender chose in the party review. A side another brokerage represents is never given a direct signer here. */
export interface AddendumPartyChoices {
  additionalSigners?: Array<{ side: AddendumSide; role: "buyer" | "co_buyer" | "seller" | "co_seller"; name: string; email: string }>
  counterpartyAgentEmail?: string | null
  counterpartyAgentName?: string | null
  confirmCounterpartyAgent?: boolean
  includeAttorneys?: boolean
  /** Reminder nudges from the sweep (the sender's preference). Default on. */
  reminders?: boolean
}

async function senderEmailOf(svc: Svc, actor: AddendumActor): Promise<string | null> {
  const { data } = await svc.from("users").select("email").eq("id", actor.userId).maybeSingle()
  return ((data as any)?.email as string | null) ?? null
}

function routingInputFor(ctx: SigningContext, choices: AddendumPartyChoices, senderEmail: string | null, senderMayApproveCommission: boolean): AddendumRoutingInput {
  const principals = [...ctx.routingBase.principals]
  for (const s of choices.additionalSigners ?? []) {
    if (!ctx.routingBase.representedSides.includes(s.side)) continue // an outside principal is reached through their agent, never added here
    principals.push({ side: s.side, role: s.role, name: s.name?.trim() || null, email: s.email?.trim() || null, source: "entered" })
  }
  let counterpartyAgents = ctx.routingBase.counterpartyAgents
  const entered = normalizeEmail(choices.counterpartyAgentEmail ?? "")
  if (entered) {
    const missingSide = (["buyer", "seller"] as AddendumSide[]).find((s) => !ctx.routingBase.representedSides.includes(s))
    if (missingSide) {
      const known = counterpartyAgents.find((a) => a.side === missingSide)
      counterpartyAgents = [...counterpartyAgents.filter((a) => a.side !== missingSide), { side: missingSide, name: choices.counterpartyAgentName ?? known?.name ?? null, email: entered, verified: !!known && known.verified && normalizeEmail(known.email) === entered }]
    }
  }
  return {
    ...ctx.routingBase, principals, counterpartyAgents, includeAttorneys: choices.includeAttorneys !== false, senderEmail,
    senderMayApproveCommission, confirmedCounterpartyAgent: choices.confirmCounterpartyAgent === true,
  }
}

/** The proposal's identity at send: its document and its terms. A change after send is a NEW request, never an edit. */
function packetFingerprint(p: ProposalRow): string {
  const terms = Object.fromEntries(Object.keys(p.terms).sort().map((k) => [k, p.terms[k]]))
  return sha256(JSON.stringify({ document_id: p.document_id, source: p.source, terms }))
}

// ─── WAVE 157 (lane 157O.1, D01) — THE AGENT'S APPROVAL OF THE TC'S EXACT REVISION ─────────────────────────────────────────

/** The party-review choices kept on the approval record (the send reproduces the approved plan from them). Bounded, typed. */
function choicesRecord(c: AddendumPartyChoices): Record<string, unknown> {
  return {
    additionalSigners: (c.additionalSigners ?? []).slice(0, 6).map((s) => ({ side: s.side, role: s.role, name: String(s.name ?? "").slice(0, 120), email: String(s.email ?? "").slice(0, 200) })),
    counterpartyAgentEmail: c.counterpartyAgentEmail ?? null, counterpartyAgentName: c.counterpartyAgentName ?? null,
    confirmCounterpartyAgent: c.confirmCounterpartyAgent === true, includeAttorneys: c.includeAttorneys !== false, reminders: c.reminders !== false,
  }
}
const choicesFrom = (r: Record<string, unknown> | null | undefined): AddendumPartyChoices => (r ?? {}) as AddendumPartyChoices

/**
 * THE IMMUTABLE FINGERPRINT (D01) — sha256 over addendumApprovalPayload: the deal, the packet (document id, stored reference and the
 * sha256 of the document's BYTES, read fresh — a file replaced under the same id changes it), the signer set, the routing addresses,
 * the required signatures and the material terms. Computed the same way at submit, at approval and INSIDE the send. A packet that
 * cannot be read is a refusal: nothing is approved or sent on a fingerprint nobody could take.
 */
async function approvalDigestFor(svc: Svc, brokerageId: string, ctx: SigningContext, plan: AddendumRoutingPlan, deps: AddendumSignatureDeps): Promise<{ ok: true; digest: string; packetSha256: string } | Fail> {
  if (!ctx.document?.storageUrl) return fail("no_document", "Upload the addendum document first — it is what the parties sign, and what the agent approves.")
  const url = await dep(deps, "documentUrl")(svc, ctx.document.storageUrl)
  const got = url ? await dep(deps, "fetchBytes")(url) : ({ ok: false, error: "no link could be issued" } as const)
  if (!got.ok) {
    console.error(`[addendum-signatures] proposal ${ctx.proposal.id}: the packet could not be read to fingerprint it (${got.error})`)
    return fail("packet_unreadable", "The addendum file could not be read to fingerprint it, so nothing was approved or sent. Try again in a moment; if it persists, upload the addendum again.")
  }
  const packetSha256 = sha256(got.bytes)
  const pe = ctx.proposal.evidence ?? {}
  const payload = addendumApprovalPayload({
    brokerageId, transactionId: ctx.transactionId, rootOfferId: ctx.rootOfferId,
    proposal: { id: ctx.proposal.id, versionNo: ctx.proposal.version_no, source: ctx.proposal.source, terms: ctx.proposal.terms, effectiveOn: pe.effective_on ?? null, termEvidence: pe.term_evidence_stated ?? null },
    packet: { documentId: ctx.document.id, storageRef: ctx.document.storageUrl, contentSha256: packetSha256 },
    plan,
  })
  return { ok: true, digest: sha256(canonicalJson(payload)), packetSha256 }
}

/** What the signature request carries of the approval it was sent under (D01: who approved, the digest, when, which deal). */
const approvalReceipt = (a: { review: AgentReviewRecord; digest: string }) => ({
  digest: a.digest, approved_by: a.review.approved_by ?? null, approved_at: a.review.approved_at ?? null, approver_basis: a.review.approver_basis ?? null,
  approver_agent_id: a.review.approver_agent_id ?? null, approver_was_assigned_agent_at_send: true,
  requested_by: a.review.requested_by, transaction_id: a.review.transaction_id, version_id: a.review.version_id,
})

/** Signer blockers a submission must clear first. The broker's commission hold is NOT one: it is cleared by a finance admin, and the
 *  send still waits for it (plan.ready). */
const submissionBlockers = (plan: AddendumRoutingPlan) => plan.blockers.filter((b) => b.code !== "broker_approval_required")

/**
 * THE SEND GATE (D01) — called INSIDE the server-side send egress (requestAddendumSignatures / startAddendumHandoff) whenever the
 * sender is an assigned TC, after the plan is built and BEFORE the request is claimed or any provider is reached. Refuses unless:
 * the proposal carries an APPROVED review; that review was given in THIS tenant, for THIS proposal and THIS deal; its approver is
 * STILL an agent ASSIGNED to the deal (agent_id / buyer_agent_id / seller_agent_id — D01's "assigned agent"; a tenant admin, a team
 * lead or a compliance officer who is not on the deal never unlocks a coordinator's send — they may send it THEMSELVES under the
 * existing rule); and the fingerprint of what would go out NOW equals the approved one. Each refusal is an actionable sentence (describeAgentApprovalRefusal).
 */
async function agentApprovalGate(svc: Svc, actor: AddendumActor, ctx: SigningContext, plan: AddendumRoutingPlan, deps: AddendumSignatureDeps): Promise<{ ok: true; review: AgentReviewRecord; digest: string; packetSha256: string } | { ok: false; code: AgentApprovalRefusal | string; message: string }> {
  const review = (ctx.proposal.evidence?.agent_review ?? null) as AgentReviewRecord | null
  const refuse = (code: AgentApprovalRefusal, reason?: string | null) => ({ ok: false as const, code, message: describeAgentApprovalRefusal(code, reason) })
  if (!review?.state) return refuse("approval_required")
  if (review.state === "requested") return refuse("approval_pending")
  if (review.state === "denied") return refuse("approval_denied", review.denied_reason ?? null)
  if (review.state !== "approved" || !review.digest || !review.approved_by) return refuse("approval_required")
  if (review.brokerage_id !== actor.brokerageId || review.version_id !== ctx.proposal.id || (review.transaction_id ?? null) !== (ctx.transactionId ?? null)) return refuse("approval_wrong_deal")
  // The approver must STILL be an agent assigned to this deal (re-read now — a reassignment after approval makes it stale).
  if (review.approver_basis !== "assigned_agent" || !review.approver_agent_id || !ctx.dealAgents.some((a) => a.agentId === review.approver_agent_id && a.userId === review.approved_by)) return refuse("approver_not_authorized")
  const d = await approvalDigestFor(svc, actor.brokerageId, ctx, plan, deps)
  if (!d.ok) return { ok: false, code: d.code, message: d.message }
  if (d.digest !== review.digest) return refuse("approval_stale")
  return { ok: true, review, digest: d.digest, packetSha256: d.packetSha256 }
}

/**
 * WAVE 157 (157O.1 round 2, D01: "Notify agent and TC of sent, bounced, viewed, signed, countered and held states") — WHO IS ON THE
 * DEAL NOW: every assigned agent (agents.user_id of agentsOnDeal) and every ACTIVE assigned coordinator (transactions.coordinator_id
 * and transaction_assignments → transaction_coordinators.user_id). Read at the moment of the state, tenant-pinned: a coordinator taken
 * off the deal, or anyone in another tenant, is not told. A refused read returns ok:false (the caller falls back to the deal's agent).
 */
async function dealPeopleNow(svc: Svc, brokerageId: string, transactionId: string): Promise<{ ok: true; agentUserIds: string[]; tcUserIds: string[] } | { ok: false; reason: string }> {
  const [tx, asg] = await Promise.all([
    svc.from("transactions").select("agent_id, buyer_agent_id, seller_agent_id, coordinator_id").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle(),
    svc.from("transaction_assignments").select("coordinator_id").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId),
  ])
  if (tx.error || asg.error) return { ok: false, reason: (tx.error ?? asg.error)!.message }
  if (!tx.data) return { ok: false, reason: "the deal is not in this tenant" }
  const { agentsOnDeal } = await import("@/lib/transactions/role-guard")
  const agentIds = agentsOnDeal(tx.data as any)
  const coordIds = [...new Set([((tx.data as any).coordinator_id as string | null) ?? null, ...((asg.data ?? []) as Array<{ coordinator_id: string | null }>).map((r) => r.coordinator_id)].filter((x): x is string => !!x))]
  // the coordinators' people — the ONE coordinator crossing (lib/auth/agent-work-oversight.ts): tenant-pinned, ACTIVE rows only
  const { resolveUserIdsForCoordinatorRecords } = await import("@/lib/auth/agent-work-oversight")
  const [ag, tc] = await Promise.all([
    agentIds.length ? svc.from("agents").select("user_id").eq("brokerage_id", brokerageId).in("id", agentIds) : Promise.resolve({ data: [], error: null }),
    resolveUserIdsForCoordinatorRecords(svc, brokerageId, coordIds),
  ])
  if ((ag as any).error) return { ok: false, reason: (ag as any).error.message }
  if (!tc.ok) return { ok: false, reason: tc.error }
  return {
    ok: true,
    agentUserIds: [...new Set((((ag as any).data ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((x): x is string => !!x))],
    tcUserIds: [...new Set(tc.userIdByCoordinatorId.values())],
  }
}

/** The coordinators assigned to the proposal's deal NOW (the approval decision's audience). None for an offer-only contract. */
async function assignedCoordinatorUsers(svc: Svc, brokerageId: string, ctx: SigningContext): Promise<string[]> {
  if (!ctx.transactionId) return []
  const people = await dealPeopleNow(svc, brokerageId, ctx.transactionId)
  if (!people.ok) { console.error(`[addendum-signatures] proposal ${ctx.proposal.id}: the deal's coordinators could not be read (${people.reason})`); return [] }
  return people.tcUserIds
}

/** One bell per person (never the actor), plus — for the agent's review — one task; the existing rails (notifications / tasks). */
async function notifyAddendumReview(svc: Svc, brokerageId: string, ctx: SigningContext, input: { recipients: Array<string | null | undefined>; actorUserId: string; type: string; title: string; body: string; priority: "medium" | "high"; taskFor?: { agentId: string; tag: string } | null }): Promise<{ notified: string[]; taskId: string | null }> {
  const entity = ctx.transactionId ? { entity_type: "transaction", entity_id: ctx.transactionId } : ctx.rootOfferId ? { entity_type: "offer", entity_id: ctx.rootOfferId } : { entity_type: "contract_term_version", entity_id: ctx.proposal.id }
  const people = [...new Set(input.recipients.filter((u): u is string => !!u && u !== input.actorUserId))]
  let notified: string[] = []
  if (people.length) {
    const { error } = await svc.from("notifications").insert(people.map((uid) => ({ user_id: uid, brokerage_id: brokerageId, type: input.type, title: input.title.slice(0, 200), body: `${input.body} Reference: ${ctx.proposal.id}`.slice(0, 480), priority: input.priority, channel: "in_app", is_read: false, ...entity })))
    if (error) console.error(`[addendum-signatures] proposal ${ctx.proposal.id} (${input.type}): the bell was not written (${error.message})`)
    else notified = people
  }
  let taskId: string | null = null
  if (input.taskFor) {
    const { data: t, error } = await svc.from("tasks").insert({
      brokerage_id: brokerageId, assigned_to_agent_id: input.taskFor.agentId, assignee_type: "agent", transaction_id: ctx.transactionId, contact_id: ctx.contactId,
      title: input.title.slice(0, 200), description: input.body.slice(0, 1800), priority: input.priority, status: "pending", source: "addendum_attention", auto_generated: true, tags: [`addendum:${ctx.proposal.id}`, input.taskFor.tag],
    }).select("id").maybeSingle()
    if (error) console.error(`[addendum-signatures] proposal ${ctx.proposal.id} (${input.type}): the task was not written (${error.message})`)
    else taskId = ((t as any)?.id as string | null) ?? null
  }
  return { notified, taskId }
}

const planWords = (plan: AddendumRoutingPlan) => [
  ...plan.recipients.map((r) => `${r.name} (${r.role.replace(/_/g, " ")}${r.kind === "attorney_review" ? ", reviews" : ""}) ${r.email}`),
  ...plan.routed.map((r) => `the ${r.side} through their agent ${r.agentEmail}`),
].join("; ")

/**
 * THE TC SUBMITS THE EXACT REVISION FOR THE AGENT'S APPROVAL (D01). Only the transaction coordinator ASSIGNED to this deal; the
 * signers must be complete (the broker's commission hold is separate). The fingerprint is taken now and recorded on the proposal
 * with the choices it was taken under; any earlier approval is REPLACED (a new submission is a new revision). The deal's agent is
 * told — a bell and a task — and nothing is sent.
 */
export async function submitAddendumForAgentApproval(svc: Svc, actor: AddendumActor, input: { versionId: string; choices?: AddendumPartyChoices }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true; digest: string; state: "requested"; notified: string[] } | Fail> {
  const loaded = await loadSigningContext(svc, actor.brokerageId, input.versionId)
  if (!loaded.ok) return loaded
  const ctx = loaded.ctx
  if (ctx.proposal.status !== "proposed") return fail("not_proposed", "This addendum is no longer a proposal.")
  const auth = await authorize(svc, actor, ctx, { tc: true })
  if (!auth.ok) return auth
  if (auth.role !== "assigned_tc") return fail("not_needed", "You can send this addendum yourself — an approval request is how the deal's transaction coordinator asks the agent.")
  if (!ctx.agentId || !ctx.agentUserId) return fail("no_agent", "This deal has no assigned agent to approve the addendum. A brokerage admin can assign the agent first.")
  const live = await liveRequestFor(svc, actor.brokerageId, ctx.proposal.id)
  if (!live.ok) return live
  if (live.row) return fail("already_out", "This addendum is already out for signature, so there is nothing to approve. To change it, the agent voids the request and you propose a revised addendum.")
  const choices = input.choices ?? {}
  const plan = planAddendumSignatureRouting(routingInputFor(ctx, choices, await senderEmailOf(svc, actor), false))
  const blocking = submissionBlockers(plan)
  if (blocking.length) return fail("needs_review", blocking[0].message)
  const d = await approvalDigestFor(svc, actor.brokerageId, ctx, plan, deps)
  if (!d.ok) return d
  const at = iso(nowOf(deps))
  const record: AgentReviewRecord = { state: "requested", digest: d.digest, brokerage_id: actor.brokerageId, transaction_id: ctx.transactionId, version_id: ctx.proposal.id, choices: choicesRecord(choices), requested_by: actor.userId, requested_at: at }
  if (!(await stampProposal(svc, actor.brokerageId, ctx.proposal, { agent_review: record, agent_review_history: [...((ctx.proposal.evidence?.agent_review_history as unknown[]) ?? []), ...(ctx.proposal.evidence?.agent_review ? [ctx.proposal.evidence.agent_review] : [])].slice(-10) }, { expectRev: revOf(ctx.proposal), bumpRev: true }))) {
    return fail("refused", "The approval request could not be saved — the proposal may have changed. Reload and try again. Nothing was sent.")
  }
  const where = ctx.propertyAddress ?? "the contract"
  const n = await notifyAddendumReview(svc, actor.brokerageId, ctx, {
    recipients: ctx.dealAgents.map((a) => a.userId), actorUserId: actor.userId, type: "esign.addendum.approval_requested", priority: "high",
    title: `Approve the addendum your coordinator prepared — ${where}`,
    body: `Changes: ${termWords(Object.keys(ctx.proposal.terms))}. Signers: ${planWords(plan) || "none"}. Approve this exact revision to let your transaction coordinator send it for signatures, or deny it with a reason. Nothing has been sent; nobody signs for a party.`,
    taskFor: { agentId: ctx.agentId, tag: "addendum_state:approval_requested" },
  })
  return { ok: true, digest: d.digest, state: "requested", notified: n.notified }
}

/**
 * THE AGENT APPROVES OR DENIES THE TC'S EXACT REVISION (D01). The deal's assigned agent, or a seat the existing send policy admits
 * (a tenant admin) — never the coordinator who submitted it, never another agent, never another tenant (the proposal is read in the
 * session's tenant only, and the record must name this tenant, this proposal and this deal). APPROVE binds the fingerprint the
 * approver was SHOWN (`digest`) and re-takes it now: a revision that changed since it was submitted is refused, not approved. DENY
 * needs a reason and sends it back to the coordinator for revision — nothing is sent either way.
 */
export async function decideAddendumAgentApproval(svc: Svc, actor: AddendumActor, input: { versionId: string; decision: "approve" | "deny"; digest?: string | null; reason?: string | null }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true; state: "approved" | "denied"; digest: string } | Fail> {
  const loaded = await loadSigningContext(svc, actor.brokerageId, input.versionId)
  if (!loaded.ok) return loaded
  const ctx = loaded.ctx
  if (ctx.proposal.status !== "proposed") return fail("not_proposed", "This addendum is no longer a proposal.")
  // WAVE 157 (157O.1 round 2, D01: "the ASSIGNED agent expressly approves"): only an agent ASSIGNED to this deal decides. A tenant
  // admin, a team lead or a compliance officer who is not on the deal is refused here — they can send it themselves, or reassign.
  const myAgentId = await resolveAgentIdInBrokerage(svc, actor.userId, actor.brokerageId)
  const asAssigned = !!myAgentId && ctx.dealAgents.some((a) => a.agentId === myAgentId && a.userId === actor.userId)
  if (!asAssigned) return fail("not_assigned_agent", "Only an agent assigned to this deal approves a revision the transaction coordinator will send. A broker or admin can send the addendum themselves, or reassign the deal's agent.")
  const review = (ctx.proposal.evidence?.agent_review ?? null) as AgentReviewRecord | null
  if (!review || review.state !== "requested") return fail("not_requested", "There is no revision waiting for approval on this addendum.")
  if (review.brokerage_id !== actor.brokerageId || review.version_id !== ctx.proposal.id || (review.transaction_id ?? null) !== (ctx.transactionId ?? null)) return fail("approval_wrong_deal", "This approval request was made for a different deal or proposal, so it cannot be approved here.")
  if (review.requested_by === actor.userId) return fail("self_approval", "The person who prepared the revision does not approve it.")
  const live = await liveRequestFor(svc, actor.brokerageId, ctx.proposal.id)
  if (!live.ok) return live
  if (live.row) return fail("already_out", "This addendum is already out for signature.")
  const at = iso(nowOf(deps))
  const where = ctx.propertyAddress ?? "the contract"
  if (input.decision === "deny") {
    const reason = String(input.reason ?? "").trim().slice(0, 300)
    if (!reason) return fail("reason_required", "Say why — your coordinator revises the addendum from your reason.")
    const record: AgentReviewRecord = { ...review, state: "denied", denied_by: actor.userId, denied_at: at, denied_reason: reason }
    if (!(await stampProposal(svc, actor.brokerageId, ctx.proposal, { agent_review: record }, { expectRev: revOf(ctx.proposal), bumpRev: true }))) return fail("refused", "The revision changed while you were deciding (your coordinator may have resubmitted). Review it again.")
    await notifyAddendumReview(svc, actor.brokerageId, ctx, { recipients: await assignedCoordinatorUsers(svc, actor.brokerageId, ctx), actorUserId: actor.userId, type: "esign.addendum.approval_denied", priority: "high", title: `Addendum returned for revision — ${where}`, body: `The agent did not approve it: ${reason}. Nothing was sent. Revise it and submit it again.` })
    return { ok: true, state: "denied", digest: review.digest }
  }
  const shown = String(input.digest ?? "")
  if (!shown || shown !== review.digest) return fail("approval_stale", "The revision changed after you opened it. Review it again before approving.")
  const { data: requester, error: rErr } = await svc.from("users").select("email").eq("id", review.requested_by).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (rErr) return unreadable("The coordinator's record", rErr.message)
  const plan = planAddendumSignatureRouting(routingInputFor(ctx, choicesFrom(review.choices), ((requester as any)?.email as string | null) ?? null, false))
  const blocking = submissionBlockers(plan)
  if (blocking.length) return fail("needs_review", blocking[0].message)
  const d = await approvalDigestFor(svc, actor.brokerageId, ctx, plan, deps)
  if (!d.ok) return d
  if (d.digest !== review.digest) return fail("approval_stale", "The addendum, its signers or its terms changed after your coordinator submitted it, so it was not approved. Ask your coordinator to submit the current revision.")
  const record: AgentReviewRecord = { ...review, state: "approved", approved_by: actor.userId, approved_at: at, approver_basis: "assigned_agent", approver_agent_id: myAgentId as string }
  if (!(await stampProposal(svc, actor.brokerageId, ctx.proposal, { agent_review: record }, { expectRev: revOf(ctx.proposal), bumpRev: true }))) return fail("refused", "The revision changed while you were approving it (your coordinator may have resubmitted). Review it again.")
  await notifyAddendumReview(svc, actor.brokerageId, ctx, { recipients: await assignedCoordinatorUsers(svc, actor.brokerageId, ctx), actorUserId: actor.userId, type: "esign.addendum.approval_granted", priority: "medium", title: `Addendum approved — ${where}`, body: "The agent approved this exact revision. You can send it for signatures now; any change to the document, signers or terms needs a new approval." })
  return { ok: true, state: "approved", digest: d.digest }
}

/**
 * RECONCILE A SEND WHOSE OUTCOME IS UNKNOWN (the provider did not answer). Until this runs the request stays live, so no second
 * request can be claimed and nothing is resent. A person who checked the e-sign account says what happened: `sent` (with the
 * provider's reference — the poll then follows it) or `not_sent` (the request fails, and a new send may follow — still through
 * every gate, including the agent's approval for a coordinator).
 */
export async function reconcileAddendumSignatureRequest(svc: Svc, actor: AddendumActor, input: { requestId: string; finding: "sent" | "not_sent"; envelopeId?: string | null }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true; status: SignatureRequestStatus; decidedBy: "provider" | "person" } | Fail> {
  const loaded = await loadRequestForActor(svc, actor, input.requestId, { tc: true })
  if (!loaded.ok) return loaded
  const { row } = loaded
  const ev = (row.evidence ?? {}) as Record<string, any>
  if (row.request_status !== "pending" || !ev.outcome_unknown || ev.reconciled_at) return fail("nothing_to_reconcile", "This request's outcome is already known, so there is nothing to reconcile.")
  // THE PROVIDER FIRST (WAVE 157, 157O.1 round 2): when it can answer, its answer decides — not the person's statement.
  const auto = await reconcileAddendumOutcomeWithProvider(svc, row.brokerage_id as string, row, deps)
  if (auto.decided !== "unanswerable") return auto.ok ? { ok: true, status: auto.status as SignatureRequestStatus, decidedBy: "provider" } : fail("refused", auto.reason)
  const fresh = await requestEvidence(svc, actor.brokerageId, row.id)
  if (fresh) row.evidence = fresh
  const at = iso(nowOf(deps))
  if (input.finding === "sent") {
    const env = String(input.envelopeId ?? "").trim()
    if (env.length < 3 || env.length > 200) return fail("reference_required", "Give the e-sign provider's reference for the envelope that went out.")
    const { data, error } = await svc.from("signature_requests").update({ request_status: "sent", provider_envelope_id: env, sent_at: at, evidence: { ...(row.evidence ?? ev), reconciled_at: at, reconciled_by: actor.userId, reconciled_by_source: "person", reconciled_finding: "sent" } }).eq("id", row.id).eq("brokerage_id", actor.brokerageId).eq("request_status", "pending").select("id")
    if (error) return fail("refused", unsaved("The reconciliation could not be saved", error.message, "Nothing was sent again. Try again in a moment."))
    if (!data || data.length === 0) return fail("refused", "The request changed while you reconciled it. Reload and try again.")
    return { ok: true, status: "sent", decidedBy: "person" }
  }
  const r = await advanceRequest(svc, actor.brokerageId, row as any, "failed", { reconciled_at: at, reconciled_by: actor.userId, reconciled_by_source: "person", reconciled_finding: "not_sent", failure: "it was not sent (confirmed in the e-sign account)" })
  if (!r.ok) return fail("refused", unsaved("The reconciliation could not be saved", r.reason, "Nothing was sent again. Try again in a moment."))
  return { ok: true, status: "failed", decidedBy: "person" }
}

/**
 * PREPARE ON ANY ASSIGNED DEAL (WAVE 157, 157O.1 round 2 — D01: "the assigned TC may draft, revise, prepare"). A deal with no offer
 * on file (a listing-side deal, a deal entered directly) had no door to upload the unsigned addendum through. This is that door's
 * decision: the deal is read in the SESSION's tenant, the seat is the same addendum gate (the contract's agent, a tenant admin, or the
 * coordinator ASSIGNED to this deal), and the file is stored by THE ONE WRITER the offer route uses
 * (lib/documents/deal-document-store.ts storeDealDocument — the `documents` bucket and a server-built path; nothing in the request
 * names either). Only an addendum or an amendment is filed here. The route (app/api/transactions/[transactionId]/upload-document)
 * resolves the session and runs the size gate first.
 */
export async function uploadAddendumDocumentForDeal(svc: Svc, actor: AddendumActor, input: { transactionId: string; docType: "addendum" | "amendment"; file: { name: string; type: string; bytes: Uint8Array } }): Promise<{ ok: true; documentId: string } | { ok: false; status: number; error: string }> {
  const { data: tx, error } = await svc.from("transactions").select("id, agent_id, buyer_contact_id, seller_contact_id").eq("id", input.transactionId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, status: 500, error: unreadable("The transaction", error.message).message }
  if (!tx) return { ok: false, status: 404, error: "That deal is not on file for your account." }
  const auth = await authorize(svc, actor, { agentId: ((tx as any).agent_id as string | null) ?? null, transactionId: input.transactionId }, { tc: true })
  if (!auth.ok) return { ok: false, status: 403, error: auth.message }
  const { storeDealDocument } = await import("@/lib/documents/deal-document-store")
  return storeDealDocument(svc, {
    brokerageId: actor.brokerageId, contactId: ((tx as any).buyer_contact_id as string | null) ?? ((tx as any).seller_contact_id as string | null) ?? null, transactionId: input.transactionId,
    file: input.file, documentType: input.docType === "amendment" ? "amendment" : "addendum", uploadedBy: actor.userId, orphanReason: "transaction_addendum_document_sign_failed",
  })
}

/**
 * ASK THE PROVIDER (WAVE 157, 157O.1 round 2 — directive line 61: "Provider unknown outcome -> reconcile before resend"). The provider
 * contract (lib/integrations/providers/transaction-provider.interface.ts) reads an envelope only BY ITS ID (getSignatureStatus /
 * syncDocuments); it has no lookup by our record id, idempotency key or document + recipient. So:
 *   · no envelope reference came back (the create itself did not answer) → UNANSWERABLE: held for a person;
 *   · the provider cannot be reached / refuses the read → UNANSWERABLE: held for a person;
 *   · the envelope has NO recipients → nobody can have received it → ABSENT: the request fails (decided by the provider) and the next
 *     send is a normal send through every gate (a new request; the recipient-less draft reaches no one);
 *   · at least one recipient has SIGNED → it certainly went out → FOUND: the envelope is linked, the request is `sent`, the poll
 *     follows it — nothing is resent;
 *   · recipients exist but nobody signed → the recipient list cannot say whether the final send happened → UNANSWERABLE.
 * What the provider returned is recorded on the request (`provider_lookup`), and `reconciled_by_source` names who decided.
 */
async function reconcileAddendumOutcomeWithProvider(svc: Svc, brokerageId: string, row: Record<string, any>, deps: AddendumSignatureDeps = {}): Promise<{ decided: "found" | "absent" | "unanswerable"; ok: boolean; status?: SignatureRequestStatus; reason: string }> {
  const ev = (row.evidence ?? {}) as Record<string, any>
  const env = (ev.outcome_unknown?.envelope_id as string | null | undefined) ?? null
  const at = iso(nowOf(deps))
  const record = async (lookup: Record<string, unknown>) => {
    const prior = await requestEvidence(svc, brokerageId, row.id)
    if (prior) await svc.from("signature_requests").update({ evidence: { ...prior, provider_lookup: { at, ...lookup } } }).eq("id", row.id).eq("brokerage_id", brokerageId).eq("request_status", "pending")
  }
  if (!env) { await record({ decided: "unanswerable", why: "no envelope reference came back; the provider has no lookup by our reference" }); return { decided: "unanswerable", ok: false, reason: "no envelope reference to ask the provider about" } }
  let status: { success: boolean; total: number; signed: number; error?: string }
  try {
    const client = await dep(deps, "provider")({ brokerageId, userId: (ev.requested_by as string | null) ?? null, provider: String(ev.provider ?? "docusign") })
    status = await client.getSignatureStatus(env)
  } catch (err) {
    await record({ decided: "unanswerable", envelope_id: env, why: "the provider could not be reached" })
    return { decided: "unanswerable", ok: false, reason: `the provider could not be reached: ${(err as Error)?.message ?? err}` }
  }
  if (!status.success) { await record({ decided: "unanswerable", envelope_id: env, why: "the provider refused the read" }); return { decided: "unanswerable", ok: false, reason: status.error ?? "the provider refused the read" } }
  if (status.total > 0 && status.signed === 0) { await record({ decided: "unanswerable", envelope_id: env, total: status.total, signed: 0, why: "recipients exist but nobody signed — the recipient list cannot say whether it was sent" }); return { decided: "unanswerable", ok: false, reason: "the provider's recipient list cannot say whether it was sent" } }
  const prior = (await requestEvidence(svc, brokerageId, row.id)) ?? ev
  const lookup = { at, envelope_id: env, total: status.total, signed: status.signed }
  if (status.total === 0) {
    const r = await advanceRequest(svc, brokerageId, { id: row.id, request_status: "pending", evidence: prior }, "failed", { provider_lookup: { ...lookup, decided: "absent" }, reconciled_at: at, reconciled_by_source: "provider", reconciled_finding: "not_sent", failure: "the e-sign provider shows no recipient on it, so nobody received it" }, { quiet: true })
    return r.ok ? { decided: "absent", ok: true, status: "failed", reason: "the provider shows no recipient — it was not sent" } : { decided: "absent", ok: false, reason: r.reason }
  }
  const { data, error } = await svc.from("signature_requests").update({ request_status: "sent", provider_envelope_id: env, sent_at: at, evidence: { ...prior, provider_lookup: { ...lookup, decided: "found" }, reconciled_at: at, reconciled_by_source: "provider", reconciled_finding: "sent" } }).eq("id", row.id).eq("brokerage_id", brokerageId).eq("request_status", "pending").select("id")
  if (error || !data || data.length === 0) return { decided: "found", ok: false, reason: error?.message ?? "the request changed while it was reconciled" }
  return { decided: "found", ok: true, status: "sent", reason: "the provider shows a signer signed — it went out; linked, not resent" }
}

// ─── reading ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * WAVE 157 (157O.1 round 3 — lane 157L's ONE vocabulary, CLAUDE.md §6). "Ready" is said only when the PROVIDER confirmed the
 * credential the route found (connectionTruthOfCredential: test_status 'pass' / verified). A credential that is saved but not
 * confirmed reads "Waiting for confirmation"; one whose last check FAILED is not usable (connection_required, nothing claimed).
 *
 * THE RULE FOR A SAVED, UNCONFIRMED CREDENTIAL (stated, and proved in scripts/wave157-o1-guard.ts §L): the send is ALLOWED — the
 * shared dispatch core (lib/esign/dispatch-packet.ts), which every e-sign send in the product goes through, routes on a credential
 * the resolver FOUND and has no confirmation step, and the platform's default DocuSign account has no confirmation record at all, so
 * refusing here would refuse every tenant on the default. The panel says so before the send ("the send is the provider's first check
 * of it"), and a refusal on such a credential is reported as the CONNECTION's failure, not the addendum's (failure_cause
 * credential_unconfirmed; the proposal and its approval are untouched).
 */
type ProviderReadiness = { state: "provider_route" | "handoff" | "connection_required"; connection: ConnectionTruth | null; connectionLabel: string | null; providerName: string | null; message: string }

async function providerReadiness(svc: Svc, actor: AddendumActor, deps: AddendumSignatureDeps): Promise<ProviderReadiness> {
  const c = await dep(deps, "esignChoice")({ brokerageId: actor.brokerageId, userId: actor.userId, teamId: actor.teamId })
  if (!c.ok) {
    // The resolver's own sentence names vendors and settings; the tenant hears the contract's words (the detail stays internal).
    console.error(`[addendum-signatures] no e-sign route for user ${actor.userId}: ${c.error}`)
    return { state: "connection_required", connection: "not_configured", connectionLabel: CONNECTION_TRUTH_LABEL.not_configured, providerName: null, message: "No e-signature connection is available for your account, so this addendum cannot be sent for signature from here. Nothing was sent and the proposed addendum is still saved. An account admin can connect an e-sign provider in Settings → Integrations — or download the addendum, have it signed, and file the signed copy here." }
  }
  if (c.kind === "google") return { state: "handoff", connection: null, connectionLabel: null, providerName: c.providerName, message: "Your e-signature is set to send from your own Google Drive. The addendum is placed there for you to request the signatures; file the signed copy here when every party has signed." }
  const truth = await dep(deps, "credentialTruth")(svc, { credentialId: c.credentialId ?? null, resolvedScope: c.resolvedScope ?? null })
  const label = CONNECTION_TRUTH_LABEL[truth]
  if (truth === "not_configured") return { state: "connection_required", connection: truth, connectionLabel: label, providerName: c.providerName, message: `${label}: your e-signature connection failed its last check (or is switched off), so this addendum cannot be sent for signature from here. Nothing was sent and the proposed addendum is still saved. Reconnect or test it in Settings → Integrations — or download the addendum, have it signed, and file the signed copy here.` }
  if (truth === "saved_unconfirmed") return { state: "provider_route", connection: truth, connectionLabel: label, providerName: c.providerName, message: `${label}: your e-signature connection is saved, but the provider has not confirmed it yet. You can send — the send is the provider's first check of it, and if the provider refuses the connection nothing is sent and this addendum stays as it is. To confirm it first, test the connection in Settings → Integrations.` }
  return { state: "provider_route", connection: truth, connectionLabel: label, providerName: c.providerName, message: `${label}: ready to review — the signers below will receive the addendum in the order shown.` }
}

export interface AddendumReview {
  ok: true
  proposal: { id: string; source: string; terms: Record<string, unknown>; documentName: string | null; status: string }
  plan: AddendumRoutingPlan
  provider: ProviderReadiness
  liveRequest: { id: string; status: string; display: AddendumRequestDisplay } | null
  /** A fresh short-lived link to the unsigned addendum (the download for a hand-off). */
  documentUrl: string | null
  /** WAVE 157 (157O.1): who is looking — the assigned TC sends only an agent-approved revision. */
  viewerRole: AddendumRole
  /** WAVE 157 (157O.1): the agent's review of the TC's revision, re-checked NOW against the recorded choices (null: none on file). */
  agentReview: {
    state: AgentReviewRecord["state"]; requestedAt: string; requestedByMe: boolean; approvedAt: string | null; deniedReason: string | null
    /** The plan the coordinator submitted, rebuilt from its recorded choices — what the agent is approving. */
    submittedPlan: AddendumRoutingPlan
    /** The fingerprint of that plan taken NOW, and whether it still equals the recorded one (null: the packet could not be read). */
    currentDigest: string | null
    matchesCurrent: boolean | null
  } | null
}

/** THE PARTY REVIEW — who signs, through what route, what is missing, which e-sign route. Writes nothing. */
export async function reviewAddendumSignatures(svc: Svc, actor: AddendumActor, input: { versionId: string; choices?: AddendumPartyChoices }, deps: AddendumSignatureDeps = {}): Promise<AddendumReview | Fail> {
  const loaded = await loadSigningContext(svc, actor.brokerageId, input.versionId)
  if (!loaded.ok) return loaded
  const auth = await authorize(svc, actor, loaded.ctx, { tc: true })
  if (!auth.ok) return auth
  const plan = planAddendumSignatureRouting(routingInputFor(loaded.ctx, input.choices ?? {}, await senderEmailOf(svc, actor), BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(lower(actor.userType))))
  const live = await liveRequestFor(svc, actor.brokerageId, input.versionId)
  if (!live.ok) return live
  let agentReview: AddendumReview["agentReview"] = null
  const rec = (loaded.ctx.proposal.evidence?.agent_review ?? null) as AgentReviewRecord | null
  if (rec?.state) {
    const { data: requester } = await svc.from("users").select("email").eq("id", rec.requested_by).eq("brokerage_id", actor.brokerageId).maybeSingle()
    const submittedPlan = planAddendumSignatureRouting(routingInputFor(loaded.ctx, choicesFrom(rec.choices), ((requester as any)?.email as string | null) ?? null, false))
    const d = await approvalDigestFor(svc, actor.brokerageId, loaded.ctx, submittedPlan, deps)
    agentReview = {
      state: rec.state, requestedAt: rec.requested_at, requestedByMe: rec.requested_by === actor.userId, approvedAt: rec.approved_at ?? null, deniedReason: rec.denied_reason ?? null,
      submittedPlan, currentDigest: d.ok ? d.digest : null, matchesCurrent: d.ok ? d.digest === rec.digest : null,
    }
  }
  return {
    ok: true,
    proposal: { id: loaded.ctx.proposal.id, source: loaded.ctx.proposal.source, terms: loaded.ctx.proposal.terms, documentName: loaded.ctx.document?.name ?? null, status: loaded.ctx.proposal.status },
    plan, provider: await providerReadiness(svc, actor, deps),
    liveRequest: live.row ? { id: live.row.id, status: live.row.request_status, display: describeAddendumRequest(live.row.request_status, live.row.evidence) } : null,
    documentUrl: loaded.ctx.document?.storageUrl ? await dep(deps, "documentUrl")(svc, loaded.ctx.document.storageUrl) : null,
    viewerRole: auth.role, agentReview,
  }
}

/**
 * DOWNLOAD AND HAND OFF — no e-sign route (or the sender chose to collect wet / outside signatures). A request is opened in
 * `pending` with handoff_mode "download": nothing is sent from the platform and nothing claims it was; the fully signed copy is
 * filed against it (fileSignedAddendumCopy → the recorder reads BOTH signatures). Same gates as a send: authority, readiness,
 * the broker's hold on a commission change, one live request per proposal.
 */
export async function startAddendumHandoff(svc: Svc, actor: AddendumActor, input: { versionId: string }, deps: AddendumSignatureDeps = {}): Promise<RequestAddendumResult> {
  const loaded = await loadSigningContext(svc, actor.brokerageId, input.versionId)
  if (!loaded.ok) return { ok: false, state: "refused", message: loaded.message }
  const ctx = loaded.ctx
  if (ctx.proposal.status !== "proposed") return { ok: false, state: "refused", message: "This addendum is no longer a proposal." }
  const auth = await authorize(svc, actor, ctx, { tc: true })
  if (!auth.ok) return { ok: false, state: "refused", message: auth.message }
  const live = await liveRequestFor(svc, actor.brokerageId, ctx.proposal.id)
  if (!live.ok) return { ok: false, state: "refused", message: live.message }
  if (live.row) return { ok: true, replayed: true, requestId: live.row.id, status: live.row.request_status, display: describeAddendumRequest(live.row.request_status, live.row.evidence), handoff: null }
  const readiness = await dep(deps, "readiness")(svc, actor.userId)
  if (!readiness.transactable) return { ok: false, state: "refused", message: readiness.message ?? "Your account is not clear to transact, so a contract document cannot be handed off for signature from it." }
  // WAVE 157 (157O.1, D01): a coordinator hands off ONLY the agent-approved revision — the approved choices, the same gate as a send.
  const isTc = auth.role === "assigned_tc"
  const tcReview = isTc ? ((ctx.proposal.evidence?.agent_review ?? null) as AgentReviewRecord | null) : null
  const plan = planAddendumSignatureRouting(routingInputFor(ctx, isTc ? choicesFrom(tcReview?.choices) : {}, await senderEmailOf(svc, actor), BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(lower(actor.userType))))
  const held = plan.blockers.find((b) => b.code === "broker_approval_required")
  if (held) return { ok: false, state: "needs_review", message: held.message, plan }
  let tcApproval: { review: AgentReviewRecord; digest: string } | null = null
  if (isTc) {
    const gate = await agentApprovalGate(svc, actor, ctx, plan, deps)
    if (!gate.ok) return { ok: false, state: "refused", message: gate.message, plan }
    tcApproval = gate
  }
  const now = nowOf(deps)
  const { data, error } = await svc.from("signature_requests").insert({
    brokerage_id: actor.brokerageId, transaction_id: ctx.transactionId, contact_id: ctx.contactId, contract_term_version_id: ctx.proposal.id, request_status: "pending",
    all_parties: { recipients: plan.recipients, routed: plan.routed, required: plan.required, approvals: plan.approvals }, signing_order: plan.recipients.map((r) => ({ order: r.order, email: r.email, role: r.role })),
    expires_at: iso(new Date(now.getTime() + REQUEST_TTL_DAYS * 86_400_000)),
    evidence: { kind: ctx.proposal.source, provider: null, handoff_mode: "download", packet_fingerprint: packetFingerprint(ctx.proposal), packet_document_id: ctx.document?.id ?? null, requested_by: actor.userId, requested_at: iso(now), agent_user_id: ctx.agentUserId, root_offer_id: ctx.rootOfferId, reminders: true, sent_by_role: auth.role, ...(tcApproval ? { agent_approval: approvalReceipt(tcApproval) } : {}) },
  }).select("id")
  if (error) {
    if (error.code === "23505") { const again = await liveRequestFor(svc, actor.brokerageId, ctx.proposal.id); if (again.ok && again.row) return { ok: true, replayed: true, requestId: again.row.id, status: again.row.request_status, display: describeAddendumRequest(again.row.request_status, again.row.evidence), handoff: null } }
    return { ok: false, state: "refused", message: unsaved("The hand-off could not be started", error.message, "Nothing was sent and the proposed addendum is still saved. Try again in a moment.") }
  }
  const requestId = ((data ?? [])[0] as { id?: string } | undefined)?.id as string
  await stampProposal(svc, actor.brokerageId, ctx.proposal, { signature_request_id: requestId })
  return { ok: true, replayed: false, requestId, status: "pending", display: describeAddendumRequest("pending", { handoff_mode: "download" }), handoff: null }
}

async function liveRequestFor(svc: Svc, brokerageId: string, versionId: string): Promise<{ ok: true; row: Record<string, any> | null } | Fail> {
  const { data, error } = await svc.from("signature_requests").select(REQUEST_COLUMNS).eq("brokerage_id", brokerageId).eq("contract_term_version_id", versionId).in("request_status", [...LIVE_SIGNATURE_REQUEST_STATUSES]).order("created_at", { ascending: false }).limit(1)
  if (error) return unreadable("The signature requests", error.message)
  return { ok: true, row: ((data ?? [])[0] as Record<string, any> | undefined) ?? null }
}

/** Every proposed addendum on one contract with its requests, for the addendum panel. Tenant-pinned; a refused read is a reason. */
export async function listAddendumSignatureState(svc: Svc, actor: AddendumActor, ref: { offerId: string } | { transactionId: string }): Promise<{ ok: true; viewerRole: AddendumRole; proposals: Array<{ id: string; source: string; versionNo: number; status: string; closedAs: string | null; lifecycle: AddendumLifecycleState; agentReview: { state: AgentReviewRecord["state"]; requestedAt: string; requestedByMe: boolean; approvedAt: string | null; deniedReason: string | null } | null; terms: Record<string, unknown>; documentId: string | null; createdAt: string | null; attention: { proposedAt: string | null; sentAt: string | null; escalatedAt: string | null; requestedAction: string | null; due: string | null; notifiedCount: number }; requests: Array<{ id: string; status: string; sentAt: string | null; display: AddendumRequestDisplay; parties: unknown; fileable: boolean; held: boolean }> }> } | Fail> {
  const gov = await governingContractTerms(svc, actor.brokerageId, ref)
  if (!gov.ok) return unreadable("The contract", gov.reason)
  // WAVE 157 (157O.1): this read had NO seat check — any seat of the tenant could list every proposal's terms and parties. It now
  // asks the same gate as every other addendum door: the contract's agent, a tenant admin, or the coordinator ASSIGNED to the deal.
  let contractAgentId: string | null = null
  if (gov.transactionId) {
    const { data, error } = await svc.from("transactions").select("agent_id").eq("id", gov.transactionId).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (error) return unreadable("The transaction", error.message)
    contractAgentId = ((data as any)?.agent_id as string | null) ?? null
  }
  if (!contractAgentId && gov.rootOfferId) {
    const { data, error } = await svc.from("offers").select("agent_id").eq("id", gov.rootOfferId).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (error) return unreadable("The offer behind this contract", error.message)
    contractAgentId = ((data as any)?.agent_id as string | null) ?? null
  }
  const auth = await authorize(svc, actor, { agentId: contractAgentId, transactionId: gov.transactionId ?? null }, { tc: true })
  if (!auth.ok) return auth
  const filters = [gov.rootOfferId ? `root_offer_id.eq.${gov.rootOfferId}` : null, gov.transactionId ? `transaction_id.eq.${gov.transactionId}` : null].filter(Boolean) as string[]
  if (filters.length === 0) return { ok: true, viewerRole: auth.role, proposals: [] }
  const { data: vs, error } = await svc.from("contract_term_versions").select("id, source, version_no, status, terms, document_id, evidence, created_at").eq("brokerage_id", actor.brokerageId).in("source", ADDENDUM_SOURCES).or(filters.join(","))
  if (error) return unreadable("The proposed addenda", error.message)
  const proposals = ((vs ?? []) as any[]).filter((v) => v.status === "proposed" || (v.status === "void" && v.evidence?.closed_as))
  if (proposals.length === 0) return { ok: true, viewerRole: auth.role, proposals: [] }
  const { data: rs, error: rErr } = await svc.from("signature_requests").select(REQUEST_COLUMNS).eq("brokerage_id", actor.brokerageId).in("contract_term_version_id", proposals.map((p) => p.id))
  if (rErr) return unreadable("The signature requests", rErr.message)
  const byVersion = new Map<string, any[]>()
  for (const r of (rs ?? []) as any[]) byVersion.set(r.contract_term_version_id, [...(byVersion.get(r.contract_term_version_id) ?? []), r])
  return {
    ok: true,
    viewerRole: auth.role,
    proposals: proposals.map((p) => ({
      id: p.id, source: p.source, versionNo: Number(p.version_no), status: p.status, closedAs: (p.evidence?.closed_as as string | undefined) ?? null, terms: p.terms ?? {}, documentId: p.document_id ?? null, createdAt: p.created_at ?? null,
      // WAVE 157 (157O.1, D01): the logical lifecycle, READ from the proposal and its newest request — never stored.
      lifecycle: addendumLifecycleState({ proposalStatus: p.status, proposalEvidence: p.evidence, latestRequest: (() => { const r = (byVersion.get(p.id) ?? []).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0]; return r ? { status: r.request_status, evidence: r.evidence } : null })() }) as AddendumLifecycleState,
      agentReview: (() => { const a = (p.evidence?.agent_review ?? null) as AgentReviewRecord | null; return a?.state ? { state: a.state, requestedAt: a.requested_at, requestedByMe: a.requested_by === actor.userId, approvedAt: a.approved_at ?? null, deniedReason: a.denied_reason ?? null } : null })(),
      // WAVE 153 (153F): who was told, what they were asked to do, and whether it escalated — read from the proposal's own evidence.
      attention: (() => {
        const ev = (p.evidence ?? {}) as Record<string, any>
        const last = (ev.attention?.sent ?? ev.attention?.proposed ?? null) as { requested_action?: string; due?: string | null; notified?: string[] } | null
        return { proposedAt: ev.attention_proposed_at ?? null, sentAt: ev.attention_sent_at ?? null, escalatedAt: ev.attention_escalated_at ?? null, requestedAction: last?.requested_action ?? null, due: last?.due ?? null, notifiedCount: Array.isArray(last?.notified) ? last!.notified!.length : 0 }
      })(),
      requests: (byVersion.get(p.id) ?? []).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))).map((r) => ({ id: r.id, status: r.request_status, sentAt: r.sent_at ?? null, display: describeAddendumRequest(r.request_status, r.evidence), parties: r.all_parties, ...fileableState(r) })),
    })),
  }
}

// ─── proposing ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Record a PROPOSED addendum through the ONE recorder (status proposed — it never governs; the reader lists it as pending).
 * The addendum's unsigned document is part of the proposal: it is what goes out for signature.
 */
export async function proposeContractAddendumVersion(svc: Svc, actor: AddendumActor, input: { ref: { offerId: string } | { transactionId: string }; kind: "addendum" | "amendment"; documentId: string; terms: Record<string, unknown>; effectiveOn: string | null; termEvidence: Record<string, unknown> | null }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true; versionId: string; versionNo: number; attention: { raised: boolean; reason: string } } | Fail> {
  const gov = await governingContractTerms(svc, actor.brokerageId, input.ref)
  if (!gov.ok) return unreadable("The contract", gov.reason)
  if (!gov.governing.governingVersion) return fail("no_contract", "There is no executed contract to amend yet — an addendum changes a contract both parties have signed.")
  if (!TENANT_ADMIN_USER_TYPES.has(lower(actor.userType))) {
    // WAVE 157 (157O.1, D01): the transaction coordinator ASSIGNED to this deal may draft / revise a proposal too. A proposal is not
    // a send: it never governs, and the coordinator's send waits for the agent's approval of the exact revision.
    const tc = gov.transactionId ? await assignedCoordinatorOn(svc, actor, gov.transactionId) : ({ ok: true, assigned: false, coordinatorId: null } as const)
    if (!tc.ok) return tc
    if (!tc.assigned) {
      if (!gov.rootOfferId) return fail("forbidden", "Only a brokerage admin can propose an addendum on a contract with no offer on file.")
      const { data: root, error } = await svc.from("offers").select("agent_id").eq("id", gov.rootOfferId).eq("brokerage_id", actor.brokerageId).maybeSingle()
      if (error) return unreadable("The contract's offer", error.message)
      const mine = await resolveAgentIdInBrokerage(svc, actor.userId, actor.brokerageId)
      if (!root || !mine || (root as any).agent_id !== mine) return fail("forbidden", "Only the contract's agent or a brokerage admin — or the transaction coordinator assigned to this deal — can propose an addendum on it.")
    }
  } else {
    // WAVE 159 (lane A2): the roster seat's reach over THIS contract (rosterReachOver), before the document read and the write.
    let agentId: string | null = null
    if (!gov.transactionId && gov.rootOfferId) {
      const { data: root, error } = await svc.from("offers").select("agent_id").eq("id", gov.rootOfferId).eq("brokerage_id", actor.brokerageId).maybeSingle()
      if (error) return unreadable("The contract's offer", error.message)
      agentId = (root as { agent_id?: string | null } | null)?.agent_id ?? null
    }
    const reach = await rosterReachOver(svc, actor, { transactionId: gov.transactionId, agentId })
    if (!reach.ok) return reach
  }
  const { data: doc, error: dErr } = await svc.from("documents").select("id").eq("id", input.documentId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (dErr) return unreadable("The addendum document", dErr.message)
  if (!doc) return fail("no_document", "Upload the addendum document first — it is what the parties sign.")
  const rec = await recordContractTermsVersion(svc, {
    brokerageId: actor.brokerageId, rootOfferId: gov.rootOfferId, transactionId: gov.transactionId, source: input.kind, status: "proposed",
    terms: input.terms, documentId: input.documentId, recordedBy: actor.userId,
    evidence: { recorded_via: "propose_contract_addendum", ...(input.effectiveOn ? { effective_on: input.effectiveOn } : {}), ...(input.termEvidence ? { term_evidence_stated: input.termEvidence } : {}) },
  })
  if (!rec.ok) return fail("refused", rec.reason)
  // WAVE 153 (153F): the people on the deal are TOLD — one task for the agent, one bell each for the agent / TC (never the proposer).
  const attention = await raiseAddendumAttention(svc, actor.brokerageId, rec.id, "proposed", { actorUserId: actor.userId }, deps)
  if (!attention.raised) console.warn(`[addendum-signatures] proposal ${rec.id}: attention not raised (${attention.reason})`)
  return { ok: true, versionId: rec.id, versionNo: rec.versionNo, attention: { raised: attention.raised, reason: attention.reason } }
}

/** A brokerage-finance admin approves a proposal whose terms move the brokerage's money (hold-for-human, recorded on the proposal). */
export async function approveAddendumForSignature(svc: Svc, actor: AddendumActor, input: { versionId: string }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true } | Fail> {
  if (!BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(lower(actor.userType))) return fail("forbidden", "Only a brokerage finance admin can approve an addendum that changes commission terms.")
  const p = await loadProposal(svc, actor.brokerageId, input.versionId)
  if (!p.ok) return p
  if (p.row.status !== "proposed") return fail("not_proposed", "This addendum is no longer a proposal.")
  {
    // WAVE 159 (lane A2): the finance seat's reach over THIS proposal's contract (office-aware), before the approval is written.
    const row = p.row as unknown as { transaction_id?: string | null; root_offer_id?: string | null }
    let agentId: string | null = null
    if (!row.transaction_id && row.root_offer_id) {
      const { data: root, error } = await svc.from("offers").select("agent_id").eq("id", row.root_offer_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
      if (error) return unreadable("The contract's offer", error.message)
      agentId = (root as { agent_id?: string | null } | null)?.agent_id ?? null
    }
    const reach = await rosterReachOver(svc, actor, { transactionId: row.transaction_id ?? null, agentId })
    if (!reach.ok) return reach
  }
  const at = iso(nowOf(deps))
  const { data, error } = await atRev(svc.from("contract_term_versions").update({ evidence: { ...p.row.evidence, broker_approval: { approved_by: actor.userId, approved_at: at } } }).eq("id", p.row.id).eq("brokerage_id", actor.brokerageId).eq("status", "proposed") as any, revOf(p.row)).select("id")
  if (error) return fail("refused", unsaved("The approval could not be saved", error.message, "The addendum is still waiting for approval. Try again in a moment."))
  if (!data || data.length === 0) return fail("refused", "The approval could not be saved: the proposal changed while you approved it. Reload and try again.")
  return { ok: true }
}

// ─── sending ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

type RequestAddendumResult =
  | { ok: true; replayed: boolean; requestId: string; status: SignatureRequestStatus; display: AddendumRequestDisplay; handoff: DispatchPacketResult["handoff"] | null }
  | { ok: false; state: "needs_review" | "connection_required" | "failed" | "refused"; message: string; plan?: AddendumRoutingPlan; requestId?: string; retryable?: boolean }

/**
 * REQUEST SIGNATURES on a proposed addendum. Order: the context and the authority → the sender's readiness → the plan (refused
 * with the blockers, nothing written) → the e-sign route (refused when none, nothing written) → the CLAIM (one live request per
 * proposal; a replay returns the request already out) → the dispatch under the action ledger → the record. A dispatch failure
 * leaves a `failed` request with the reason (the proposal stands; a new request may be sent).
 */
export async function requestAddendumSignatures(svc: Svc, actor: AddendumActor, input: { versionId: string; choices?: AddendumPartyChoices }, deps: AddendumSignatureDeps = {}): Promise<RequestAddendumResult> {
  const loaded = await loadSigningContext(svc, actor.brokerageId, input.versionId)
  if (!loaded.ok) return { ok: false, state: "refused", message: loaded.message }
  const ctx = loaded.ctx
  if (ctx.proposal.status !== "proposed") return { ok: false, state: "refused", message: "This addendum is no longer a proposal, so it cannot be sent for signature. Propose a new one if the terms are still changing." }
  // WAVE 157 (157O.1, D01): the transaction coordinator ASSIGNED to this deal is admitted — and held to the agent's approval below.
  const auth = await authorize(svc, actor, ctx, { tc: true })
  if (!auth.ok) return { ok: false, state: "refused", message: auth.message }
  const isTc = auth.role === "assigned_tc"

  // REPLAY FIRST: the request already out is the answer — never a second envelope.
  const live = await liveRequestFor(svc, actor.brokerageId, ctx.proposal.id)
  if (!live.ok) return { ok: false, state: "refused", message: live.message }
  if (live.row) {
    // A send whose outcome is UNKNOWN is not "out" and not "failed": it is reconciled first — never resent, never reported as sent.
    if (live.row.evidence?.outcome_unknown && !live.row.evidence?.reconciled_at) return { ok: false, state: "failed", requestId: live.row.id, retryable: false, message: OUTCOME_UNKNOWN_MESSAGE }
    return { ok: true, replayed: true, requestId: live.row.id, status: live.row.request_status, display: describeAddendumRequest(live.row.request_status, live.row.evidence), handoff: null }
  }

  const readiness = await dep(deps, "readiness")(svc, actor.userId)
  if (!readiness.transactable) return { ok: false, state: "refused", message: readiness.message ?? "Your account is not clear to transact, so a contract document cannot go out for signature from it. Your broker can see what is needed." }
  if (isTc) {
    // The licensee whose contract this is must be clear to transact too: a coordinator's send does not carry a blocked agent's deal.
    const agentReady = ctx.agentUserId ? await dep(deps, "readiness")(svc, ctx.agentUserId) : { transactable: false, blockers: [], message: null }
    if (!agentReady.transactable) return { ok: false, state: "refused", message: "Nothing was sent. The deal's agent is not clear to transact right now (license or education), so their contract cannot go out for signature. The agent can see what is needed in Settings → Profile." }
  }
  if (!ctx.document?.storageUrl) return { ok: false, state: "needs_review", message: "Upload the addendum document before requesting signatures — it is what the parties sign." }

  // A coordinator sends the APPROVED plan: its recorded choices, unless the caller names its own (which must reproduce the approved
  // fingerprint exactly — an altered signer set is refused below, not silently corrected).
  const tcReview = isTc ? ((ctx.proposal.evidence?.agent_review ?? null) as AgentReviewRecord | null) : null
  const choices = input.choices ?? (isTc ? choicesFrom(tcReview?.choices) : {})
  const plan = planAddendumSignatureRouting(routingInputFor(ctx, choices, await senderEmailOf(svc, actor), BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(lower(actor.userType))))
  if (!plan.ready) return { ok: false, state: "needs_review", message: plan.blockers[0].message, plan }

  // THE SEND GATE — inside the egress, before the claim and before any provider: the agent approved THIS exact revision, for THIS
  // deal, the approver is still the deal's agent (or an admitted seat), and the coordinator's assignment is live (authorize above).
  let tcApproval: { review: AgentReviewRecord; digest: string } | null = null
  if (isTc) {
    const gate = await agentApprovalGate(svc, actor, ctx, plan, deps)
    if (!gate.ok) return { ok: false, state: "refused", message: gate.message, plan }
    tcApproval = gate
  }

  const route = await providerReadiness(svc, actor, deps)
  if (route.state === "connection_required") return { ok: false, state: "connection_required", message: route.message, plan }

  // THE CLAIM — before any provider call. m953's partial unique index refuses a second LIVE row for the proposal (23505).
  const now = nowOf(deps)
  const fingerprint = packetFingerprint(ctx.proposal)
  const brokerApproval = plan.approvals.find((a) => a.kind === "broker_approval")
  const { data: claimed, error: claimErr } = await svc.from("signature_requests").insert({
    brokerage_id: actor.brokerageId, transaction_id: ctx.transactionId, contact_id: ctx.contactId, contract_term_version_id: ctx.proposal.id,
    request_status: "pending", all_parties: { recipients: plan.recipients, routed: plan.routed, required: plan.required, approvals: plan.approvals },
    signing_order: plan.recipients.map((r) => ({ order: r.order, email: r.email, role: r.role })),
    expires_at: iso(new Date(now.getTime() + REQUEST_TTL_DAYS * 86_400_000)),
    evidence: {
      kind: ctx.proposal.source, provider: route.providerName, packet_fingerprint: fingerprint, packet_document_id: ctx.document.id,
      requested_by: actor.userId, requested_at: iso(now), agent_user_id: ctx.agentUserId, root_offer_id: ctx.rootOfferId, reminders: choices.reminders !== false,
      sent_by_role: auth.role, ...(tcApproval ? { agent_approval: approvalReceipt(tcApproval) } : {}),
      ...(brokerApproval ? { broker_approval: auth.isAdmin && BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(lower(actor.userType)) ? { approved_by: actor.userId, approved_at: iso(now), by_send: true } : ctx.routingBase.brokerApproval } : {}),
    },
  }).select("id")
  if (claimErr) {
    if (claimErr.code === "23505") {
      const again = await liveRequestFor(svc, actor.brokerageId, ctx.proposal.id)
      if (again.ok && again.row) return { ok: true, replayed: true, requestId: again.row.id, status: again.row.request_status, display: describeAddendumRequest(again.row.request_status, again.row.evidence), handoff: null }
    }
    return { ok: false, state: "refused", message: unsaved("The signature request could not be started", claimErr.message, "Nothing was sent and the proposed addendum is still saved. Try again in a moment.") }
  }
  const requestId = ((claimed ?? [])[0] as { id?: string } | undefined)?.id
  if (!requestId) return { ok: false, state: "refused", message: "The signature request could not be started. Nothing was sent." }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const packetUrl = await dep(deps, "documentUrl")(svc, ctx.document.storageUrl)
  if (!packetUrl) {
    await advanceRequest(svc, actor.brokerageId, { id: requestId, request_status: "pending", evidence: {} }, "failed", { failure: "the addendum file could not be opened for sending", failed_at: iso(nowOf(deps)) }, { quiet: true })
    return { ok: false, state: "failed", requestId, retryable: true, message: "The addendum was not sent: its file could not be opened for sending. Nothing was signed and the proposed addendum is still saved. Upload the addendum again, then send it." }
  }
  const dispatchInput: DispatchPacketInput = {
    brokerageId: actor.brokerageId, userId: actor.userId, teamId: actor.teamId, transactionType: "purchase",
    propertyAddress: ctx.propertyAddress ?? "Real estate contract", contactId: ctx.contactId,
    signers: plan.recipients.map((r) => ({ name: r.name, email: r.email, role: r.role })),
    documents: [{ name: ctx.document.name, url: packetUrl }], recordId: requestId,
    message: `${ctx.proposal.source === "amendment" ? "Amendment" : "Addendum"} to the contract for ${ctx.propertyAddress ?? "your property"} — please review and sign`,
  }
  let dispatch: DispatchPacketResult
  let thrown: string | null = null
  let thrownEnvelope: string | null = null
  try {
    dispatch = await withActionLedger<DispatchPacketResult>({
      brokerageId: actor.brokerageId, action: "contract.addendum_signatures.request", actor: { type: "user", userId: actor.userId },
      subject: { type: "signature_request", id: requestId, ref: ctx.proposal.id }, reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `request signatures on proposed ${ctx.proposal.source} ${ctx.proposal.version_no}`, idempotencyKey: `addendum-signatures:${requestId}`,
      channel: "esign", riskClass: "LEGAL", detail: { recipients: plan.recipients.length, routed: plan.routed.length, provider: route.providerName },
    }, () => dep(deps, "dispatch")(svc, dispatchInput), {
      settle: (r) => r.ok ? { status: "executed", outcome: r.status === "sent" ? "sent" : "awaiting_agent_send", provider: r.providerName ?? null, providerRef: r.envelopeId ?? null } : { status: "failed", outcome: "provider_refused", provider: r.providerName ?? null, error: r.error ?? null },
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `the request could not be recorded on the action ledger (${claim.error}) — nothing was sent` : "this signature request is already in flight" }),
    }, { client: svc })
  } catch (err) {
    thrown = (err as Error)?.message ?? String(err)
    // lib/esign/dispatch-packet.ts tags a throw after the envelope was created with its id — the reference the provider can be asked about.
    thrownEnvelope = typeof (err as any)?.envelopeId === "string" ? (err as any).envelopeId : null
    dispatch = { ok: false, error: thrown }
  }

  // WAVE 157 (157O.1): a dispatch that THREW, or a refusal that reads as a timeout (the ledger's own isTimeoutLike), may or may not
  // have left the platform. The request stays LIVE (pending, outcome_unknown) so m953's one-live index refuses a second claim and the
  // replay above refuses a resend — a person reconciles it with the e-sign account first (reconcileAddendumSignatureRequest).
  if (!dispatch.ok && (thrown !== null || (await import("@/lib/kernel/action-ledger")).isTimeoutLike(dispatch.error ?? null))) {
    const prior = await requestEvidence(svc, actor.brokerageId, requestId)
    if (prior !== null) {
      const { error: uErr } = await svc.from("signature_requests").update({ evidence: { ...prior, outcome_unknown: { at: iso(nowOf(deps)), detail: String(dispatch.error ?? "").slice(0, 300), envelope_id: dispatch.envelopeId ?? thrownEnvelope ?? null } } }).eq("id", requestId).eq("brokerage_id", actor.brokerageId).eq("request_status", "pending")
      if (uErr) console.error(`[addendum-signatures] request ${requestId}: outcome-unknown not stamped (${uErr.message}) — it stays pending, which still blocks a resend`)
    }
    await dep(deps, "signal")({ brokerageId: actor.brokerageId, fromManager: "compliance_officer", toManager: "deal_coordinator", signalType: "addendum_signature_outcome_unknown", message: "An addendum was handed to the e-sign provider, which did not answer. It is not resent automatically; the agent or coordinator confirms in the e-sign account whether it went out.", entityType: "signature_request", entityId: requestId, payload: { provider: route.providerName } }, svc).catch(() => ({ ok: false }))
    // HELD (outcome unknown) is a state both people on the deal hear about (D01) — the sender sees it on screen as well.
    const people = ctx.transactionId ? await dealPeopleNow(svc, actor.brokerageId, ctx.transactionId) : null
    await notifyAddendumReview(svc, actor.brokerageId, ctx, {
      recipients: people && people.ok ? [...people.agentUserIds, ...people.tcUserIds] : [ctx.agentUserId, actor.userId], actorUserId: "", type: "esign.addendum.outcome_unknown", priority: "high",
      title: `Addendum send not confirmed — ${ctx.propertyAddress ?? "the contract"}`,
      body: "The e-sign provider did not answer when this addendum was sent, so it is held: it is not sent again until the provider's answer, or a person checking the e-sign account, settles whether it went out.",
    })
    return { ok: false, state: "failed", requestId, retryable: false, message: OUTCOME_UNKNOWN_MESSAGE }
  }

  if (!dispatch.ok) {
    const failure = dispatch.needsReconnect ? "your e-sign connection needs to be reconnected" : "the e-sign provider did not accept it"
    // WAVE 157 (157O.1 round 3): on a credential the provider never confirmed, a refusal is the CONNECTION's failure.
    const credentialCause = route.connection === "saved_unconfirmed"
    await advanceRequest(svc, actor.brokerageId, { id: requestId, request_status: "pending", evidence: {} }, "failed", { failure, unsigned: unsignedNames({ all_parties: { recipients: plan.recipients } }), failure_detail: dispatch.error ?? null, provider: dispatch.providerName ?? route.providerName, failed_at: iso(nowOf(deps)), ...(credentialCause ? { failure_cause: "credential_unconfirmed" } : {}) }, { quiet: true })
    if (credentialCause) return { ok: false, state: "failed", requestId, retryable: true, message: "The addendum was not sent: the e-sign provider did not accept your saved e-signature connection, which it had not confirmed yet. This is the connection's problem, not the addendum's — nothing was signed and the addendum (and any approval on it) is unchanged. Reconnect or test the connection in Settings → Integrations, then send it again." }
    return { ok: false, state: "failed", requestId, retryable: true, message: `The addendum was not sent: ${failure}. Nothing was signed and the proposed addendum is still saved. ${dispatch.needsReconnect ? "Reconnect your e-sign provider in Settings → Integrations, then send it again." : "Send it again, or file a signed copy here once it is signed another way."}` }
  }

  const status: SignatureRequestStatus = dispatch.status === "sent" ? "sent" : "pending"
  const evidencePatch = {
    provider: dispatch.providerName ?? route.providerName, credential_scope: dispatch.credentialScope ?? null, dispatch_status: dispatch.status ?? null,
    handoff_mode: dispatch.handoff?.mode ?? null, handoff_urls: dispatch.kind === "google" ? (dispatch.handoff?.urls ?? []) : [], attached: dispatch.attachedCount ?? 0,
  }
  const priorEvidence = await requestEvidence(svc, actor.brokerageId, requestId)
  const { data: rec, error: recErr } = await svc.from("signature_requests").update({
    request_status: status, provider_envelope_id: dispatch.envelopeId ?? null, sent_at: status === "sent" ? iso(nowOf(deps)) : null,
    signing_url: dispatch.kind === "google" ? (dispatch.handoff?.urls[0]?.url ?? null) : null,
    // the status and envelope reference always land; the evidence merge only when the prior record was READ (never `{}` over it)
    ...(priorEvidence ? { evidence: { ...priorEvidence, ...evidencePatch } } : {}),
  }).eq("id", requestId).eq("brokerage_id", actor.brokerageId).eq("request_status", "pending").select("id")
  if (recErr || !rec || rec.length === 0) {
    // The envelope IS out — say so with its reference, so nobody sends a second one.
    return { ok: false, state: "refused", requestId, message: `The addendum went out for signature${dispatch.envelopeId ? ` (reference ${dispatch.envelopeId})` : ""}, but its status could not be saved here. Do not send it again; platform support can link the signed copy back to this deal.` }
  }
  await stampProposal(svc, actor.brokerageId, ctx.proposal, { signature_request_id: requestId })
  // WAVE 153 (153F): out for signature is a state the deal's people hear about once (the compare-and-set above won this transition).
  if (status === "sent") {
    const attention = await raiseAddendumAttention(svc, actor.brokerageId, ctx.proposal.id, "sent", { actorUserId: actor.userId, expiresAt: iso(new Date(now.getTime() + REQUEST_TTL_DAYS * 86_400_000)) }, deps)
    if (!attention.raised) console.warn(`[addendum-signatures] request ${requestId}: sent-attention not raised (${attention.reason})`)
  }
  await dep(deps, "event")(svc, actor.brokerageId, {
    event_type: "contract_sent_for_signature", source: "ui", user_id: actor.userId,
    entity_type: ctx.transactionId ? "transaction" : "offer", entity_id: (ctx.transactionId ?? ctx.rootOfferId) as string,
    payload: { kind: ctx.proposal.source, proposed_version_id: ctx.proposal.id, signature_request_id: requestId, provider: evidencePatch.provider, envelope_id: dispatch.envelopeId ?? null, status, recipients: plan.recipients.length, routed: plan.routed.map((r) => r.side) },
    dedupe_key: `addendum-signatures-requested-${requestId}`,
  }).catch((err: unknown) => console.error(`[addendum-signatures] request ${requestId} sent; its lifecycle event was not written:`, (err as Error)?.message ?? err))
  const after = await requestEvidence(svc, actor.brokerageId, requestId)
  return { ok: true, replayed: false, requestId, status, display: describeAddendumRequest(status, after ?? { ...(priorEvidence ?? {}), ...evidencePatch }), handoff: dispatch.handoff ?? null }
}

async function requestEvidence(svc: Svc, brokerageId: string, requestId: string): Promise<Record<string, any> | null> {
  // A refused read is SAID (CLAUDE.md §3) and returns null — a caller must never merge `{}` over the stored record and overwrite it.
  const { data, error } = await svc.from("signature_requests").select("evidence").eq("id", requestId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) { console.error(`[addendum-signatures] request ${requestId} record could not be read: ${error.message}`); return null }
  return (((data as any)?.evidence ?? {}) as Record<string, any>)
}

/** Add to a PROPOSED version's evidence (m986 freezes executed rows only; a proposal's evidence is its working record). */
/** The proposal's approval revision (evidence.agent_review_rev — bumped by every approval-record write). */
const revOf = (p: { evidence?: Record<string, any> | null }): string | null => ((p.evidence ?? {}).agent_review_rev as string | undefined) ?? null
/** Pin a write to the approval revision it read (PostgREST JSON text path). */
const atRev = <Q extends { eq: (c: string, v: unknown) => Q; is: (c: string, v: null) => Q }>(q: Q, rev: string | null): Q => (rev === null ? q.is("evidence->>agent_review_rev", null) : q.eq("evidence->>agent_review_rev", rev))

/**
 * Add to a PROPOSED version's evidence — COMPARE-AND-SET on the approval revision (WAVE 157, 157O.1 round 2). Every write here is
 * conditional on the `agent_review_rev` it read, so an unrelated read-merge-write can no longer silently drop an approval written in
 * between: it matches no row, re-reads and merges again (up to 3 times). An approval-record write passes `expectRev` (the revision it
 * decided on — a mismatch is a refusal: the record changed under the decider) and `bumpRev`.
 */
async function stampProposal(svc: Svc, brokerageId: string, p: ProposalRow, patch: Record<string, unknown>, opts: { expectRev?: string | null; bumpRev?: boolean } = {}): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: cur, error: readErr } = await svc.from("contract_term_versions").select("evidence, status").eq("id", p.id).eq("brokerage_id", brokerageId).maybeSingle()
    if (readErr || !cur || (cur as any).status !== "proposed") { console.error(`[addendum-signatures] proposal ${p.id}: evidence not stamped (${readErr?.message ?? "no proposed row"})`); return false }
    const ev = (((cur as any).evidence ?? {}) as Record<string, unknown>)
    const rev = revOf({ evidence: ev as Record<string, any> })
    if (opts.expectRev !== undefined && rev !== opts.expectRev) return false
    const next = { ...ev, ...patch, ...(opts.bumpRev ? { agent_review_rev: String(Number(rev ?? 0) + 1) } : {}) }
    const { data, error } = await atRev(svc.from("contract_term_versions").update({ evidence: next }).eq("id", p.id).eq("brokerage_id", brokerageId).eq("status", "proposed") as any, rev).select("id")
    if (error) { console.error(`[addendum-signatures] proposal ${p.id}: evidence not stamped (${error.message})`); return false }
    if (data && data.length > 0) return true
    if (opts.expectRev !== undefined) return false // the approval record moved under the decider
  }
  console.error(`[addendum-signatures] proposal ${p.id}: evidence not stamped (the approval revision kept moving)`)
  return false
}

// ─── WAVE 153 (lane 153F) — PROPOSED-ADDENDUM ATTENTION ───────────────────────────────────────────────────────────────────────
// OWNER RULING 13 (2026-11-14): "proposed addendums need to be brought to the agents attention". Measured at 22b84783: a proposal
// was recorded and LISTED on the offer card, but nobody was TOLD — no task, no bell (the hop bells start at partially_signed; `sent`
// rang nothing), the transaction coordinator was never in the loop, and a proposal that never went out for signature had no chase at
// all (the sweep chases live REQUESTS only). Now each attention-worthy state of a proposal — `proposed` (it exists and someone must act)
// and `sent` (it is out for signature) — raises, ONCE per state (a claim on the proposal's own evidence, compare-and-set), one TASK
// for the deal's agent and one BELL for each person on the deal (the agent, the transaction coordinator, whoever proposed it — never the
// person who just acted), carrying the parties, the issue (the terms it changes), the requested action, the deal's stage and the due
// date where one is known. A `proposed` attention nobody acted on inside ATTENTION_ESCALATE_HOURS escalates ONCE to the deal
// coordinator (the sweep below). Proposed ≠ partly signed ≠ executed is said in every message: only the fully signed copy, recorded
// through executeSignedAddendum → recordContractTermsVersion, moves the governing terms.

/** A `proposed` addendum attention left unacted this long escalates (once) to the deal coordinator. A bound, not a schedule. */
const ATTENTION_ESCALATE_HOURS = 24
type AddendumAttentionState = "proposed" | "sent"
const attentionClaimKey = (s: AddendumAttentionState) => `attention_${s}_at`
const termWords = (keys: readonly string[]) => keys.map((k) => k.replace(/_pct$/, " %").replace(/_/g, " ")).join(", ") || "its terms"

/**
 * Raise the attention for ONE state of ONE proposal. Claim-first: the proposal's evidence gains `attention_<state>_at` only when it
 * did not carry one (a redelivered event, a retried door or a second concurrent caller matches no row and raises nothing). Never
 * throws; a refusal is said in the result and the log, and the proposal itself is never changed by it.
 */
async function raiseAddendumAttention(svc: Svc, brokerageId: string, versionId: string, state: AddendumAttentionState, opts: { actorUserId: string | null; expiresAt?: string | null }, deps: AddendumSignatureDeps): Promise<{ raised: boolean; reason: string; taskId?: string | null; notified?: string[] }> {
  try {
    const loaded = await loadSigningContext(svc, brokerageId, versionId)
    if (!loaded.ok) return { raised: false, reason: loaded.message }
    const ctx = loaded.ctx
    const key = attentionClaimKey(state)
    const { data: cur, error: curErr } = await svc.from("contract_term_versions").select("evidence, status, recorded_by").eq("id", versionId).eq("brokerage_id", brokerageId).maybeSingle()
    if (curErr) return { raised: false, reason: `the proposal could not be read (${curErr.message})` }
    if (!cur || (cur as any).status !== "proposed") return { raised: false, reason: "no longer a proposal" }
    const ev = (((cur as any).evidence ?? {}) as Record<string, any>)
    if (ev[key]) return { raised: false, reason: `already raised for '${state}'` }
    const at = iso(nowOf(deps))
    const { data: claimed, error: claimErr } = await atRev(svc.from("contract_term_versions").update({ evidence: { ...ev, [key]: at } })
      .eq("id", versionId).eq("brokerage_id", brokerageId).eq("status", "proposed").is(`evidence->>${key}`, null) as any, revOf({ evidence: ev })).select("id")
    if (claimErr) return { raised: false, reason: `the attention claim was refused (${claimErr.message})` }
    if (!claimed || claimed.length === 0) return { raised: false, reason: `another delivery raised '${state}' first` }

    // The deal's stage, due date and transaction coordinator (users.id through the ONE coordinator crossing — dealPeopleNow above).
    const notes: string[] = []
    let stage: string | null = null, closingDate: string | null = null, tcUserId: string | null = null
    let people: { agentUserIds: string[]; tcUserIds: string[] } | null = null
    if (ctx.transactionId) {
      const { data: tx, error } = await svc.from("transactions").select("stage, status, contract_closing_date").eq("id", ctx.transactionId).eq("brokerage_id", brokerageId).maybeSingle()
      if (error) notes.push("the deal's stage could not be read")
      else {
        stage = ((tx as any)?.stage as string | null) ?? ((tx as any)?.status as string | null) ?? null
        closingDate = ((tx as any)?.contract_closing_date as string | null) ?? null
        // WAVE 157 (157O.1 round 2): the people assigned NOW — every assigned agent and every ACTIVE assigned coordinator.
        const now_ = await dealPeopleNow(svc, brokerageId, ctx.transactionId)
        if (!now_.ok) notes.push("the deal's coordinator could not be read")
        else { people = now_; tcUserId = now_.tcUserIds[0] ?? null }
      }
    } else if (ctx.rootOfferId) {
      const { data: of, error } = await svc.from("offers").select("status, closing_date").eq("id", ctx.rootOfferId).eq("brokerage_id", brokerageId).maybeSingle()
      if (error) notes.push("the offer's stage could not be read")
      else { stage = ((of as any)?.status as string | null) ?? null; closingDate = ((of as any)?.closing_date as string | null) ?? null }
    }

    const plan = planAddendumSignatureRouting(routingInputFor(ctx, {}, null, false))
    const kind = ctx.proposal.source === "amendment" ? "amendment" : "addendum"
    const Kind = kind === "amendment" ? "Amendment" : "Addendum"
    const where = ctx.propertyAddress ?? "the contract"
    const parties = [
      ...plan.required.filter((r) => r.route === "envelope").map((r) => `${r.role.replace(/_/g, " ")} (${r.side}, signs in our envelope)`),
      ...plan.routed.map((r) => `the ${r.side}'s side through their agent${r.agentName ? ` ${r.agentName}` : ""}`),
    ]
    const approval = plan.approvals.find((x) => x.kind === "broker_approval")
    const requested = state === "proposed"
      ? approval && !approval.satisfied
        ? `A brokerage finance admin approves it first (${approval.reason}); then the agent sends it for signatures.`
        : `Review the proposed ${kind} and send it for signatures, or withdraw it.`
      : `It is out for signature. Watch for the signed copy; call the party if it stalls.`
    const due = state === "sent" ? (opts.expiresAt ?? null) : ((ctx.proposal.evidence?.effective_on as string | undefined) ?? closingDate ?? null)
    const title = state === "proposed" ? `Proposed ${kind} needs your attention — ${where}`.slice(0, 200) : `${Kind} sent for signatures — ${where}`.slice(0, 200)
    const body = [
      `Changes: ${termWords(ctx.routingBase.changedTermKeys)}.`,
      `Parties: ${parties.length ? parties.join("; ") : "not yet chosen — pick the signers on the offer card"}.`,
      `Next: ${requested}`,
      `Stage: ${stage ? stage.replace(/_/g, " ") : "not on file"}${due ? ` · due ${String(due).slice(0, 10)}` : ""}.`,
      "Proposed is not signed, and partly signed is not executed — the contract changes only when the fully signed copy is recorded.",
      ...(notes.length ? [`Not read: ${notes.join("; ")}.`] : []),
      `Reference: ${versionId}`,
    ].join(" ")

    let taskId: string | null = null
    if (ctx.agentId) {
      const { data: t, error: tErr } = await svc.from("tasks").insert({
        brokerage_id: brokerageId, assigned_to_agent_id: ctx.agentId, assignee_type: "agent", transaction_id: ctx.transactionId, contact_id: ctx.contactId,
        title, description: body.slice(0, 1800), due_date: due, priority: "high", status: "pending", source: "addendum_attention", auto_generated: true,
        tags: [`addendum:${versionId}`, `addendum_state:${state}`],
      }).select("id").maybeSingle()
      if (tErr) console.error(`[addendum-signatures] proposal ${versionId} (${state}): the agent's task was not written (${tErr.message})`)
      else taskId = ((t as any)?.id as string | null) ?? null
    }
    const recipients = [...new Set((people ? [...people.agentUserIds, ...people.tcUserIds] : [ctx.agentUserId, tcUserId, ((cur as any).recorded_by as string | null) ?? null]).filter((u): u is string => !!u && u !== opts.actorUserId))]
    const entity = ctx.transactionId ? { entity_type: "transaction", entity_id: ctx.transactionId } : ctx.rootOfferId ? { entity_type: "offer", entity_id: ctx.rootOfferId } : { entity_type: "contract_term_version", entity_id: versionId }
    // The bell is the short form (the task holds the whole brief); its reference always survives the length cap.
    const bellBody = `${`Changes: ${termWords(ctx.routingBase.changedTermKeys)}. Next: ${requested}`.slice(0, 300)}${due ? ` Due ${String(due).slice(0, 10)}.` : ""} The contract changes only when the fully signed copy is recorded. Reference: ${versionId}`
    let notified: string[] = []
    if (recipients.length) {
      const { error: nErr } = await svc.from("notifications").insert(recipients.map((uid) => ({ user_id: uid, brokerage_id: brokerageId, type: "esign.addendum.attention", title, body: bellBody, priority: "high", channel: "in_app", is_read: false, ...entity })))
      if (nErr) console.error(`[addendum-signatures] proposal ${versionId} (${state}): the bell was not written (${nErr.message})`)
      else notified = recipients
    }
    await stampProposal(svc, brokerageId, ctx.proposal, { attention: { ...(ev.attention ?? {}), [state]: { at, task_id: taskId, notified, due, requested_action: requested, tc_user_id: tcUserId } } })
    return { raised: true, reason: `raised for '${state}'`, taskId, notified }
  } catch (err) {
    return { raised: false, reason: `attention threw: ${(err as Error)?.message ?? err}` }
  }
}

/**
 * The sweep's attention leg: a `proposed` attention older than ATTENTION_ESCALATE_HOURS whose proposal is still unsent and whose task
 * is still open escalates ONCE (claim on `attention_escalated_at`) — a deal-coordinator signal and a second, high-priority bell to the
 * people first told. A task already completed, or a proposal that went out (its request leg chases it), is not ignored.
 */
async function escalateUnattendedAddendumProposals(svc: Svc, deps: AddendumSignatureDeps, out: AddendumSweepResult, limit: number): Promise<void> {
  const { data, error } = await svc.from("contract_term_versions").select("id, brokerage_id, transaction_id, root_offer_id, source, status, evidence, version_no")
    .eq("status", "proposed").in("source", [...ADDENDUM_SOURCES]).not("evidence->>attention_proposed_at", "is", null).is("evidence->>attention_escalated_at", null).limit(limit)
  if (error) { out.errors.push(`proposed addenda read refused: ${error.message}`); return }
  const now = nowOf(deps)
  for (const p of (data ?? []) as Array<Record<string, any>>) {
    const b = p.brokerage_id as string
    const ev = (p.evidence ?? {}) as Record<string, any>
    const raisedAt = Date.parse(String(ev.attention_proposed_at ?? ""))
    if (!b || !Number.isFinite(raisedAt) || now.getTime() - raisedAt < ATTENTION_ESCALATE_HOURS * 3_600_000) continue
    if (ev.signature_request_id) continue
    const first = (ev.attention?.proposed ?? {}) as { task_id?: string | null; notified?: string[] }
    if (first.task_id) {
      const { data: t, error: tErr } = await svc.from("tasks").select("status").eq("id", first.task_id).eq("brokerage_id", b).maybeSingle()
      if (tErr) { out.errors.push(`proposal ${p.id}: its task could not be read (${tErr.message}) — not escalated on a guess`); continue }
      if (t && ["completed", "done", "cancelled", "dismissed"].includes(String((t as any).status ?? "").toLowerCase())) continue
    }
    const at = iso(now)
    const { data: claimed, error: cErr } = await atRev(svc.from("contract_term_versions").update({ evidence: { ...ev, attention_escalated_at: at } })
      .eq("id", p.id).eq("brokerage_id", b).eq("status", "proposed").is("evidence->>attention_escalated_at", null) as any, revOf({ evidence: ev })).select("id")
    if (cErr) { out.errors.push(`proposal ${p.id}: escalation claim refused (${cErr.message})`); continue }
    if (!claimed || claimed.length === 0) continue
    const hours = Math.floor((now.getTime() - raisedAt) / 3_600_000)
    const kind = p.source === "amendment" ? "amendment" : "addendum"
    await dep(deps, "signal")({ brokerageId: b, fromManager: "compliance_officer", toManager: "deal_coordinator", signalType: "addendum_proposal_unattended", message: `A proposed ${kind} has waited ${hours} hours with nobody sending it for signature or withdrawing it. The contract is unchanged; the deal's agent decides the next step.`, entityType: "contract_term_version", entityId: p.id, payload: { hours, task_id: first.task_id ?? null } }, svc).catch(() => ({ ok: false }))
    const people = (first.notified ?? []).filter(Boolean)
    if (people.length) {
      const entity = p.transaction_id ? { entity_type: "transaction", entity_id: p.transaction_id } : p.root_offer_id ? { entity_type: "offer", entity_id: p.root_offer_id } : { entity_type: "contract_term_version", entity_id: p.id }
      const { error: nErr } = await svc.from("notifications").insert(people.map((uid) => ({ user_id: uid, brokerage_id: b, type: "esign.addendum.attention_escalated", title: `A proposed ${kind} is still waiting on you`, body: `It was proposed ${hours} hours ago and has not gone out for signature or been withdrawn. The contract is unchanged until it is fully signed. The deal coordinator has been told. Reference: ${p.id}`.slice(0, 480), priority: "critical", channel: "in_app", is_read: false, ...entity })))
      if (nErr) out.errors.push(`proposal ${p.id}: escalated, but the bell was refused (${nErr.message})`)
    }
    out.attentionEscalated = (out.attentionEscalated ?? 0) + 1
  }
}

// ─── the one transition writer ─────────────────────────────────────────────────────────────────────────────────────────────

const HOP_WORDS: Partial<Record<SignatureRequestStatus, { title: string; priority: "medium" | "high" }>> = {
  partially_signed: { title: "Addendum partly signed", priority: "medium" },
  completed: { title: "Addendum fully signed", priority: "medium" },
  declined: { title: "Addendum declined", priority: "high" },
  cancelled: { title: "Addendum request voided", priority: "medium" },
  expired: { title: "Addendum request expired", priority: "high" },
  failed: { title: "Addendum not sent", priority: "high" },
}

/**
 * Move one request — COMPARE-AND-SET on its current status (`.eq("request_status", from)`), rows counted. Only the writer that
 * wins the transition rings the bell, so a redelivered webhook or a concurrent poll never notifies twice. Never throws.
 */
async function advanceRequest(svc: Svc, brokerageId: string, row: { id: string; request_status: string; evidence: Record<string, any> | null }, to: SignatureRequestStatus, evidencePatch: Record<string, unknown>, opts: { extra?: Record<string, unknown>; quiet?: boolean } = {}): Promise<{ ok: true; changed: boolean } | { ok: false; reason: string }> {
  const verdict = canAdvanceSignatureRequest(row.request_status, to)
  if (!verdict.ok) return { ok: false, reason: verdict.reason }
  const prior = await requestEvidence(svc, brokerageId, row.id)
  if (prior === null) return { ok: false, reason: "the signature request's record could not be read — nothing was changed" }
  const current = { ...prior }
  if (verdict.noop) {
    if (Object.keys(evidencePatch).length) {
      const { error: noopErr } = await svc.from("signature_requests").update({ evidence: { ...current, ...evidencePatch } }).eq("id", row.id).eq("brokerage_id", brokerageId).eq("request_status", to)
      if (noopErr) console.error(`[addendum-signatures] request ${row.id} evidence not stamped (${to}): ${noopErr.message}`)
    }
    return { ok: true, changed: false }
  }
  const { data, error } = await svc.from("signature_requests").update({ request_status: to, evidence: { ...current, ...evidencePatch }, ...(opts.extra ?? {}) }).eq("id", row.id).eq("brokerage_id", brokerageId).eq("request_status", row.request_status).select("id, transaction_id, evidence")
  if (error) return { ok: false, reason: `signature_requests write refused: ${error.message}` }
  if (!data || data.length === 0) return { ok: true, changed: false } // another writer won this transition — it rang the bell
  const words = HOP_WORDS[to]
  if (words && !opts.quiet) await bell(svc, brokerageId, data[0] as any, to, words.title, words.priority)
  return { ok: true, changed: true }
}

async function bell(svc: Svc, brokerageId: string, row: { id: string; transaction_id: string | null; evidence: Record<string, any> | null }, to: SignatureRequestStatus, title: string, priority: "medium" | "high", type?: string): Promise<void> {
  const ev = (row.evidence ?? {}) as Record<string, any>
  // WAVE 157 (157O.1 round 2): on a deal, the agents and the coordinators assigned NOW — a coordinator taken off the deal after
  // sending is not told; an offer-only contract (no deal yet) keeps the sender and the agent the request recorded.
  let recipients = [...new Set([ev.requested_by, ev.agent_user_id].filter(Boolean) as string[])]
  if (row.transaction_id) {
    const people = await dealPeopleNow(svc, brokerageId, row.transaction_id)
    if (people.ok) recipients = [...new Set([...people.agentUserIds, ...people.tcUserIds])]
    else { console.error(`[addendum-signatures] request ${row.id} → ${to}: the deal's people could not be read (${people.reason}) — the recorded agent is told`); recipients = ev.agent_user_id ? [ev.agent_user_id] : [] }
  }
  if (recipients.length === 0) return
  const d = describeAddendumRequest(to, ev)
  const entity = row.transaction_id ? { entity_type: "transaction", entity_id: row.transaction_id } : ev.root_offer_id ? { entity_type: "offer", entity_id: ev.root_offer_id as string } : { entity_type: "signature_request", entity_id: row.id }
  const { error } = await svc.from("notifications").insert(recipients.map((uid) => ({
    user_id: uid, brokerage_id: brokerageId, type: type ?? `esign.addendum.${to}`, title, body: `${d.detail}${d.action ? ` Next: ${d.action}.` : ""} Reference: ${row.id}`.slice(0, 480),
    priority, channel: "in_app", is_read: false, ...entity,
  })))
  if (error) console.error(`[addendum-signatures] request ${row.id} → ${to}: the bell was not written (${error.message})`)
}

// ─── provider events (webhooks) ────────────────────────────────────────────────────────────────────────────────────────────

/** The two requests the completion loop answers: a proposed addendum's, and a seller's spouse joinder. */
const isSpouseRequest = (r: Record<string, any>) => r.evidence?.kind === "spouse_joinder"
const isCompletionLoopRequest = (r: Record<string, any>) => !!r.contract_term_version_id || isSpouseRequest(r)
const unsignedNames = (row: Record<string, any>): string[] => {
  const done = new Set(((row.evidence?.party_state?.signed ?? []) as Array<{ email?: string | null }>).map((x) => lower(x.email)))
  return ((row.all_parties?.recipients ?? []) as Array<{ name: string; email: string; role: string; kind?: string }>)
    .filter((x) => x.kind !== "attorney_review" && !done.has(lower(x.email))).map((x) => `${x.name} (${x.role.replace(/_/g, " ")})`)
}

/**
 * THE SPOUSE'S OWN REQUEST (wave 160, pilot A), on the addenda's table so the one completion loop resolves its envelope. A
 * completed DocuSign envelope takes no new recipient, so the spouse's send is a new envelope with a request of its own. Claimed
 * before the provider call; a second live request for the offer is refused.
 */
export async function openSpouseSignatureRequest(svc: Svc, input: { brokerageId: string; offerId: string; contactId: string | null; spouse: { name: string; email: string }; documentId: string; requestedBy: string }): Promise<{ ok: true; requestId: string } | { ok: false; reason: string }> {
  const { data: live, error: readError } = await svc.from("signature_requests").select("id, evidence").eq("brokerage_id", input.brokerageId).in("request_status", [...LIVE_SIGNATURE_REQUEST_STATUSES])
    .filter("evidence->>root_offer_id", "eq", input.offerId)
  if (readError) return { ok: false, reason: `The spouse's earlier requests could not be read (${readError.message}), so nothing was sent.` }
  if (((live ?? []) as Array<Record<string, any>>).some(isSpouseRequest)) return { ok: false, reason: "The spouse already has this out to sign." }
  const recipient = { order: 1, side: "seller", role: "spouse", name: input.spouse.name, email: input.spouse.email, kind: "party_signature" }
  const { data, error } = await svc.from("signature_requests").insert({
    brokerage_id: input.brokerageId, contact_id: input.contactId, request_status: "pending",
    all_parties: { recipients: [recipient], required: [{ side: "seller", role: "spouse", route: "envelope", email: input.spouse.email }], routed: [] },
    evidence: { kind: "spouse_joinder", root_offer_id: input.offerId, source_document_id: input.documentId, requested_by: input.requestedBy, agent_user_id: input.requestedBy },
  }).select("id")
  const id = ((data ?? []) as Array<{ id: string }>)[0]?.id
  return error || !id ? { ok: false, reason: `The spouse's request could not be recorded (${error?.message ?? "no row"}), so nothing was sent.` } : { ok: true, requestId: id }
}

/** What the provider answered: out (with the envelope the completion loop will match), staged, or refused. Counted. */
export async function settleSpouseSignatureRequest(svc: Svc, input: { brokerageId: string; requestId: string; dispatch: { ok: boolean; status?: string | null; envelopeId?: string | null; providerName?: string | null; error?: string | null } }): Promise<{ ok: boolean; reason?: string }> {
  const { data: row, error: readError } = await svc.from("signature_requests").select("evidence").eq("id", input.requestId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (readError || !row) return { ok: false, reason: readError?.message ?? "request not found" }
  const d = input.dispatch
  const evidence = { ...((row as { evidence?: Record<string, unknown> }).evidence ?? {}), provider: d.providerName ?? null, ...(d.ok ? {} : { failure: d.error ?? "the e-sign provider did not accept it" }) }
  const patch = d.ok ? { request_status: d.status === "sent" ? "sent" : "pending", provider_envelope_id: d.envelopeId ?? null, sent_at: d.status === "sent" ? new Date().toISOString() : null, evidence } : { request_status: "failed", evidence }
  const { data, error } = await svc.from("signature_requests").update(patch).eq("id", input.requestId).eq("brokerage_id", input.brokerageId).select("id")
  return error || !(data ?? []).length ? { ok: false, reason: error?.message ?? "no row matched" } : { ok: true }
}

async function requestByEnvelope(svc: Svc, brokerageId: string, envelopeId: string): Promise<{ ok: true; row: Record<string, any> | null } | { ok: false; reason: string }> {
  const { data, error } = await svc.from("signature_requests").select(REQUEST_COLUMNS).eq("brokerage_id", brokerageId).eq("provider_envelope_id", envelopeId).order("created_at", { ascending: false }).limit(5)
  if (error) return { ok: false, reason: `signature_requests read refused: ${error.message}` }
  return { ok: true, row: ((data ?? []) as Array<Record<string, any>>).find(isCompletionLoopRequest) ?? null }
}

/** Does this envelope belong to an addendum signature request in this tenant? (the webhook router's question). */
export async function isAddendumEnvelope(svc: Svc, brokerageId: string, envelopeId: string): Promise<boolean> {
  const r = await requestByEnvelope(svc, brokerageId, envelopeId)
  return r.ok && !!r.row
}

/**
 * A provider event that is NOT a completion — delivered / viewed (stamped, the status stays `sent`), declined / voided / expired /
 * undeliverable (terminal). The tenant is the envelope's resolved brokerage (the caller's resolveEnvelopeBrokerageId). Never throws.
 */
export async function applyAddendumProviderEvent(svc: Svc, input: { brokerageId: string; envelopeId: string; provider: string; event: string | null; status: string | null; reason?: string | null }, deps: AddendumSignatureDeps = {}): Promise<{ matched: boolean; changed: boolean; to: SignatureRequestStatus | null; refused?: string }> {
  const found = await requestByEnvelope(svc, input.brokerageId, input.envelopeId)
  if (!found.ok) return { matched: false, changed: false, to: null, refused: found.reason }
  if (!found.row) return { matched: false, changed: false, to: null }
  const row = found.row
  const outcome = providerEventOutcome(input.event, input.status)
  const at = iso(nowOf(deps))
  if (outcome.stamp) {
    if (!isLiveSignatureRequest(row.request_status)) return { matched: true, changed: false, to: null }
    const ev = { ...(row.evidence ?? {}) }
    if (ev[outcome.stamp]) return { matched: true, changed: false, to: null } // the first instant stands; a redelivery changes nothing
    const { data, error: stampErr } = await svc.from("signature_requests").update({ evidence: { ...ev, [outcome.stamp]: at } }).eq("id", row.id).eq("brokerage_id", input.brokerageId).eq("request_status", row.request_status).select("id")
    if (stampErr) console.error(`[addendum-signatures] request ${row.id} ${outcome.stamp} not stamped: ${stampErr.message}`)
    const stamped = !stampErr && !!data && data.length > 0
    // WAVE 157 (157O.1, D01): "viewed" is a state the agent and the coordinator hear about — once (the first stamp wins).
    if (stamped && outcome.stamp === "viewed_at") await bell(svc, input.brokerageId, { id: row.id, transaction_id: row.transaction_id ?? null, evidence: { ...ev, viewed_at: at } }, "sent", "Addendum viewed by a signer", "medium", "esign.addendum.viewed")
    return { matched: true, changed: stamped, to: null }
  }
  if (!outcome.to) return { matched: true, changed: false, to: null }
  const patch: Record<string, unknown> = { provider_event: input.event ?? input.status ?? null, provider_event_at: at }
  if (outcome.to === "cancelled") patch.void_reason = "voided at the e-sign provider"
  if (outcome.to === "failed") patch.failure = "the provider could not deliver it to a signer — check the signer's email address"
  // who had not signed when it stopped, by name (the spouse among them): the agent's next step is with these people
  const unsigned = unsignedNames(row)
  if (unsigned.length) patch.unsigned = unsigned
  const r = await advanceRequest(svc, input.brokerageId, row as any, outcome.to, patch)
  if (!r.ok) return { matched: true, changed: false, to: outcome.to, refused: r.reason }
  if (r.changed && (outcome.to === "declined" || outcome.to === "failed" || outcome.to === "expired")) {
    await dep(deps, "signal")({ brokerageId: input.brokerageId, fromManager: "compliance_officer", toManager: "deal_coordinator", signalType: "addendum_signature_request_stopped", message: `${isSpouseRequest(row) ? "The spouse's signature request" : "An addendum signature request"} ${outcome.to === "failed" ? "could not be delivered" : `was ${outcome.to}`} — the contract is unchanged${unsigned.length ? `; not signed: ${unsigned.join(", ")}` : ""}; the agent decides the next step.`, entityType: "signature_request", entityId: row.id, payload: { to: outcome.to, envelopeId: input.envelopeId } }, svc).catch(() => ({ ok: false }))
  }
  return { matched: true, changed: r.changed, to: outcome.to }
}

// ─── completion (webhook completion or poll) ───────────────────────────────────────────────────────────────────────────────

type AddendumSyncResult =
  | { ok: true; noop: boolean; state: string; executed: boolean; versionNo?: number; awaiting?: "counterparty_agent"; held?: string }
  | { ok: false; reason: string; integrity?: "mismatch" }

/**
 * Read the provider's own account of the envelope and move the request: nobody signed → nothing; some required parties → partly
 * signed; every envelope signer → retrieve the signed copy (sha256 pinned on FIRST retrieval; a different copy later is refused
 * and flagged) → a side that signs through its agent still outstanding → waiting on them; otherwise → the EXECUTED version
 * through the ONE recorder. Idempotent: a completed request is a no-op; a replayed completion records nothing twice.
 */
export async function syncAddendumSignatureRequest(svc: Svc, input: { brokerageId: string; requestId?: string; envelopeId?: string; source: "webhook" | "cron" }, deps: AddendumSignatureDeps = {}): Promise<AddendumSyncResult> {
  let row: Record<string, any> | null = null
  if (input.requestId) {
    const { data, error } = await svc.from("signature_requests").select(REQUEST_COLUMNS).eq("id", input.requestId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `signature_requests read refused: ${error.message}` }
    row = (data as Record<string, any> | null) ?? null
  } else if (input.envelopeId) {
    const r = await requestByEnvelope(svc, input.brokerageId, input.envelopeId)
    if (!r.ok) return { ok: false, reason: r.reason }
    row = r.row
  }
  if (!row || !isCompletionLoopRequest(row)) return { ok: false, reason: "no addendum signature request matches" }
  const spouse = isSpouseRequest(row)
  if (!isLiveSignatureRequest(row.request_status)) return { ok: true, noop: true, state: row.request_status, executed: !!(row.evidence?.executed_version_id || (spouse && row.evidence?.signed_document_id)) }
  const ev = (row.evidence ?? {}) as Record<string, any>
  if (!row.provider_envelope_id || !ev.provider || ev.provider === "google_esign") return { ok: true, noop: true, state: row.request_status, executed: false } // a hand-off: completed by the filed copy

  let client: ProviderClient
  try { client = await dep(deps, "provider")({ brokerageId: input.brokerageId, userId: (ev.requested_by as string | null) ?? null, provider: String(ev.provider) }) }
  catch (err) { return { ok: false, reason: `the e-sign account that sent this envelope could not be reached: ${(err as Error)?.message ?? err}` } }
  const [status, docs] = await Promise.all([
    client.getSignatureStatus(row.provider_envelope_id).catch((e) => ({ success: false, total: 0, signed: 0, pending: 0, percentComplete: 0, error: String(e) })),
    client.syncDocuments({ externalTransactionId: row.provider_envelope_id, contactId: row.contact_id ?? "", transactionId: row.transaction_id ?? undefined }).catch((e) => ({ success: false, error: String(e) } as { success: false; error: string; documents?: undefined })),
  ])
  if (!status.success && !docs.success) return { ok: false, reason: `the provider's status could not be read: ${status.error ?? (docs as any).error ?? "unknown"}` }

  const parties = (row.all_parties ?? {}) as { recipients?: Array<{ email: string; role: string }>; required?: AddendumRoutingPlan["required"]; routed?: AddendumRoutingPlan["routed"] }
  const required = parties.required ?? []
  const providerDocs = (docs.success ? docs.documents ?? [] : [])
  const signers = providerDocs.flatMap((d) => d.signers ?? []).map((s) => ({ email: s.email ?? null, signedAt: s.signedAt ?? null, initialsRequired: typeof s.initialsRequired === "number" ? s.initialsRequired : null, initialsCompleted: typeof s.initialsCompleted === "number" ? s.initialsCompleted : null }))
  const allRecipientsSigned = status.success && status.total > 0 && status.signed >= status.total && status.total >= (parties.recipients?.length ?? 1)
  const verdict = requiredSignaturesFrom(required, signers, allRecipientsSigned)
  const partyState = { signed: verdict.signed.map((r) => ({ side: r.side, role: r.role, email: r.email })), missing: verdict.missing.map((r) => ({ side: r.side, role: r.role, route: r.route })), read_at: iso(nowOf(deps)) }
  // WAVE 157 (157O.1 round 2, D01 "signed"): each signer is a state the people on the deal hear about — once (against the party
  // state the last read recorded; a re-read with the same signers rings nothing).
  const priorSigned = new Set(((ev.party_state?.signed ?? []) as Array<{ email: string | null }>).map((x) => lower(x.email)))
  const newlySigned = verdict.signed.filter((r) => !priorSigned.has(lower(r.email)))
  const bellSigners = async () => {
    for (const r of newlySigned) await bell(svc, input.brokerageId, { id: row!.id, transaction_id: row!.transaction_id ?? null, evidence: ev }, "partially_signed", `Addendum signed by the ${r.role.replace(/_/g, " ")}`, "medium", "esign.addendum.signer_signed")
  }

  if (!verdict.envelopeComplete) {
    if (verdict.signed.length === 0) return { ok: true, noop: true, state: row.request_status, executed: false }
    const r = await advanceRequest(svc, input.brokerageId, row as any, "partially_signed", { party_state: partyState })
    if (r.ok) await bellSigners()
    return r.ok ? { ok: true, noop: !r.changed, state: "partially_signed", executed: false } : { ok: false, reason: r.reason }
  }

  // EVERY envelope signer signed — the signed copy, its hash pinned the FIRST time it is retrieved.
  // A provider-authenticated file (`download`) or a fetchable url. The certificate is evidence, never the signed contract.
  const signedDoc = providerDocs.find((d) => d.isSigned && (d.download || d.url) && d.externalDocumentId !== "certificate") ?? null
  if (!signedDoc) return { ok: false, reason: "the provider reports every signer done but has not released the signed copy yet — the next poll retries" }
  const got = signedDoc.download ? await signedDoc.download() : await dep(deps, "fetchBytes")(signedDoc.url!)
  const notKept = async (reason: string) => {
    const { recordRetentionOutcome } = await import("@/lib/esign-webhooks/retain-provider-document")
    await recordRetentionOutcome(svc, { brokerageId: input.brokerageId, envelopeId: row.provider_envelope_id, externalDocumentId: "combined", error: reason })
    return { ok: false as const, reason }
  }
  if (!got.ok) return notKept(`the signed copy could not be retrieved: ${got.error}`)
  const hash = sha256(got.bytes)
  if (ev.signed_sha256 && ev.signed_sha256 !== hash) return flagIntegrity(svc, input.brokerageId, row, hash, deps)

  const certificate = providerDocs.find((d) => d.externalDocumentId === "certificate" && d.download) ?? null
  if (certificate) {
    const { retainProviderDocument } = await import("@/lib/esign-webhooks/retain-provider-document")
    const kept = await retainProviderDocument(svc, { brokerageId: input.brokerageId, envelopeId: row.provider_envelope_id, provider: String(ev.provider), doc: certificate, documentType: "certificate_of_completion", contactId: row.contact_id ?? null, transactionId: row.transaction_id ?? null, offerId: (ev.root_offer_id as string | null) ?? null, metadata: { signature_request_id: row.id } })
    if (!kept.ok) return { ok: false, reason: `the certificate of completion could not be retained: ${kept.error}` } // its exception is already open
  }

  let signedDocumentId = (ev.signed_document_id as string | undefined) ?? null
  if (!signedDocumentId) {
    const stored = await dep(deps, "storeSignedCopy")(svc, {
      brokerageId: input.brokerageId, envelopeId: row.provider_envelope_id, contactId: row.contact_id ?? null, transactionId: row.transaction_id ?? null, offerId: (ev.root_offer_id as string | null) ?? null,
      requestId: row.id, bytes: got.bytes, sha256: hash, fileName: spouse ? "Spouse signature (signed).pdf" : signedDoc.documentName || `Signed ${ev.kind ?? "addendum"}.pdf`,
      // the spouse's copy is not another contract: its own type, and never classified as one by the scanner
      ...(spouse ? { documentType: "spouse_joinder_signature", scan: false } : {}),
      metadata: { envelope_id: row.provider_envelope_id, provider: ev.provider, signature_request_id: row.id, contract_term_version_id: row.contract_term_version_id ?? null, is_signed: true, signers: signers, ...(spouse ? { spouse_joinder: true } : {}) },
    })
    if (!stored.ok) return notKept(stored.error)
    signedDocumentId = stored.documentId
    // The PROVIDER's attestation, per signer, on the copy it signed — the recorder reads it (signature_completeness). Only the parties
    // the provider says signed; a routed side is absent until its own copy comes back. Source named; nothing is inferred.
    const signatures = verdict.signed.map((r) => ({ signer_role: signatureRoleOf(r.role) ?? r.role, ...(spouse ? { signer_name: parties.recipients?.find((x) => lower(x.email) === lower(r.email) )?.["name" as never] } : {}), signed: true, email: r.email, source: "esign_provider", envelope_id: row!.provider_envelope_id, signed_at: signers.find((s) => s.email && r.email && s.email.toLowerCase() === r.email)?.signedAt ?? null }))
    // WAVE 157 (157O.1 round 3) — INITIALS, TRUTHFULLY. The packet review and the contract-creation gate read initials per party
    // (lib/compliance/signature-completeness.ts evaluateExecution: { signer_role, all_required_initials_present }); writing the
    // signatures alone made every e-signed addendum read "initials missing". Each signed party gets an initials entry ONLY from evidence:
    //   · the provider's own per-recipient initial-field count (ProviderDocument.signers[].initialsRequired / initialsCompleted):
    //       0 required → "no initials were required" (recorded, so absence is not read as missing); else present = completed ≥ required;
    //   · else an initials reading already on the stored copy (the document scanner's) for that party is kept as it is;
    //   · else NOTHING is invented: no entry, and the copy says why — the review holds on it with that sentence.
    // NO ADAPTER IN THE TREE SUPPLIES THE COUNT TODAY (lib/integrations/providers/docusign-provider.ts:357-372 syncDocuments returns
    // no signer list; :243-261 getSignatureStatus counts recipients), so a live e-signed addendum is held for a reviewer's initials
    // check until an adapter reads the initial tabs — the contract is there for it.
    const { data: storedCopy } = await svc.from("documents").select("signature_completeness").eq("id", signedDocumentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    const priorInitials = (((storedCopy as any)?.signature_completeness?.initials ?? []) as Array<Record<string, unknown>>).filter((i) => i && typeof i === "object")
    const initials: Array<Record<string, unknown>> = []
    const unattested: string[] = []
    for (const r of verdict.signed) {
      const role = signatureRoleOf(r.role) ?? r.role
      if (initials.some((i) => i.signer_role === role)) continue
      const att = signers.find((x) => x.email && r.email && x.email.toLowerCase() === r.email)
      if (att && att.initialsRequired !== null) {
        const required = att.initialsRequired
        const completed = att.initialsCompleted ?? 0
        initials.push(required === 0
          ? { signer_role: role, all_required_initials_present: true, initials_required: 0, source: "esign_provider", note: "no initials were required of this party" }
          : { signer_role: role, all_required_initials_present: completed >= required, initials_required: required, initials_completed: completed, source: "esign_provider" })
        continue
      }
      const read = priorInitials.find((i) => String(i.signer_role ?? "").toLowerCase() === role)
      if (read) { initials.push({ ...read, source: (read.source as string | undefined) ?? "document_reading" }); continue }
      unattested.push(role)
    }
    const initialsNote = unattested.length ? ADDENDUM_INITIALS_UNATTESTED_NOTE : null
    const { data: sc, error: scErr } = await svc.from("documents").update({ signature_completeness: { source: "esign_provider_attested", signatures, initials, ...(initialsNote ? { initials_attestation: "signatures_only", initials_unattested_for: unattested, initials_note: initialsNote } : {}) } }).eq("id", signedDocumentId).eq("brokerage_id", input.brokerageId).select("id")
    if (scErr || !sc || sc.length === 0) return { ok: false, reason: `the signed copy is filed but its signatures could not be recorded (${scErr?.message ?? "no row matched"})` }
  }
  // the signed copy is filed (now or on an earlier pass, webhook or cron): close its retention exception, if one is open
  const { recordRetentionOutcome } = await import("@/lib/esign-webhooks/retain-provider-document")
  await recordRetentionOutcome(svc, { brokerageId: input.brokerageId, envelopeId: row.provider_envelope_id, externalDocumentId: "combined", error: null })
  const pinned = { signed_sha256: hash, signed_document_id: signedDocumentId, signed_retrieved_at: (ev.signed_retrieved_at as string | undefined) ?? iso(nowOf(deps)), party_state: partyState }
  const completedAt = signers.map((s) => s.signedAt).filter(Boolean).sort().pop() ?? iso(nowOf(deps))

  if (verdict.missing.some((r) => r.route === "counterparty_agent")) {
    const r = await advanceRequest(svc, input.brokerageId, row as any, "partially_signed", { ...pinned, awaiting: "counterparty_agent" })
    if (!r.ok) return { ok: false, reason: r.reason }
    await bellSigners()
    return { ok: true, noop: !r.changed, state: "partially_signed", executed: false, awaiting: "counterparty_agent" }
  }
  // pin first (a crash after this point leaves the hash recorded for the replay to compare against)
  const { error: pinErr } = await svc.from("signature_requests").update({ evidence: { ...ev, ...pinned } }).eq("id", row.id).eq("brokerage_id", input.brokerageId).eq("request_status", row.request_status)
  // Never execute on an UNPINNED copy: the pinned hash is what a later copy is compared against. The next sync retries.
  if (pinErr) return { ok: false, reason: `the signed copy's fingerprint could not be recorded (${pinErr.message}) — it was not executed; the next sync retries` }
  await bellSigners()
  if (spouse) { // nothing to execute: the signed copy on the offer is what the deal gate reads
    const done = await advanceRequest(svc, input.brokerageId, row as any, "completed", pinned, { extra: { completed_at: completedAt } })
    return done.ok ? { ok: true, noop: !done.changed, state: "completed", executed: true } : { ok: false, reason: done.reason }
  }
  return executeSignedAddendum(svc, input.brokerageId, { ...row, evidence: { ...ev, ...pinned } }, signedDocumentId, completedAt, deps, { mode: "provider", recordedBy: (ev.requested_by as string | null) ?? null })
}

async function flagIntegrity(svc: Svc, brokerageId: string, row: Record<string, any>, hash: string, deps: AddendumSignatureDeps): Promise<AddendumSyncResult> {
  const ev = { ...(row.evidence ?? {}) }
  const alerts = Array.isArray(ev.integrity_alerts) ? ev.integrity_alerts : []
  if (!alerts.some((a: any) => a.sha256 === hash)) {
    const { error: alertErr } = await svc.from("signature_requests").update({ evidence: { ...ev, integrity_alerts: [...alerts, { sha256: hash, at: iso(nowOf(deps)) }] } }).eq("id", row.id).eq("brokerage_id", brokerageId)
    if (alertErr) console.error(`[addendum-signatures] request ${row.id} integrity alert not recorded on the request (the compliance signal below still goes): ${alertErr.message}`)
    await dep(deps, "signal")({ brokerageId, fromManager: "deal_coordinator", toManager: "compliance_officer", signalType: "addendum_signed_copy_mismatch", message: "A signed copy of an addendum arrived that does not match the copy first retrieved from the e-sign provider. It was not recorded; the first copy stands. Review it before anything else is filed.", entityType: "signature_request", entityId: row.id, payload: { pinned: ev.signed_sha256, offered: hash } }, svc).catch(() => ({ ok: false }))
  }
  return { ok: false, reason: "the signed copy does not match the copy first retrieved — refused and flagged for compliance", integrity: "mismatch" }
}

/**
 * The EXECUTED version, through lane 152E's ONE recorder (both signatures read from the document, per-term evidence, the
 * consequences: compliance re-check of the changed terms, closing date, settlement, CDA, the deal team's notice). Shared by the
 * provider completion and a filed signed copy. On a refusal: a PROVIDER-completed envelope is HELD (completed, not recorded) for a
 * person; a FILED copy returns the reason and the request does not move (the copy may simply not have been read for signatures yet).
 */
async function executeSignedAddendum(svc: Svc, brokerageId: string, row: Record<string, any>, signedDocumentId: string, executedAtIso: string, deps: AddendumSignatureDeps, opts: { mode: "provider" | "filed"; recordedBy: string | null }): Promise<AddendumSyncResult> {
  const ev = (row.evidence ?? {}) as Record<string, any>
  if (ev.executed_version_id) return { ok: true, noop: true, state: row.request_status, executed: true, versionNo: ev.executed_version_no }
  const p = await loadProposal(svc, brokerageId, row.contract_term_version_id)
  if (!p.ok) return { ok: false, reason: p.message }
  const proposal = p.row
  const hold = async (why: string, detail: string | null): Promise<AddendumSyncResult> => {
    if (opts.mode === "filed") return { ok: false, reason: `Not recorded: ${why}${detail && detail !== why ? ` (${detail})` : ""}.` }
    const r = await advanceRequest(svc, brokerageId, row as any, "completed", { record_refused: why, record_refused_detail: detail, held_at: iso(nowOf(deps)) }, { extra: { completed_at: iso(nowOf(deps)) }, quiet: true })
    // WAVE 157 (157O.1 round 2): HELD is its own state for the people on the deal — not "fully signed".
    if (r.ok && r.changed) await bell(svc, brokerageId, { id: row.id, transaction_id: row.transaction_id ?? null, evidence: { ...ev, record_refused: why } }, "completed", "Addendum signed — held for review", "high", "esign.addendum.held")
    await dep(deps, "signal")({ brokerageId, fromManager: "deal_coordinator", toManager: "compliance_officer", signalType: "addendum_execution_held", message: `A fully signed addendum was not recorded as executed: ${why}. The contract is unchanged until a person resolves it.`, entityType: "signature_request", entityId: row.id, payload: { detail } }, svc).catch(() => ({ ok: false }))
    return r.ok ? { ok: true, noop: !r.changed, state: "completed", executed: false, held: why } : { ok: false, reason: r.reason }
  }
  if (proposal.status !== "proposed") return hold("the proposal is no longer open (it was withdrawn or replaced after this request went out)", proposal.status)
  if (ev.packet_fingerprint && ev.packet_fingerprint !== packetFingerprint(proposal)) return hold("the proposal changed after it was sent for signature, so what was signed is not what is on file", "packet fingerprint mismatch")
  // WAVE 157 (157O.1, D01): a packet a COORDINATOR sent changes the controlling terms only if it carries the agent's approval of the
  // exact revision — an unapproved packet is held for a person, never recorded as executed (the recorder below re-runs compliance).
  if (ev.sent_by_role === "assigned_tc" && !(ev.agent_approval as { digest?: string } | undefined)?.digest) return hold("a transaction coordinator sent it without a recorded approval from the deal's agent", "no agent approval on the request")

  const pe = proposal.evidence
  const rec = await dep(deps, "recordExecuted")(svc, {
    brokerageId, rootOfferId: proposal.root_offer_id, transactionId: proposal.transaction_id ?? row.transaction_id ?? null,
    source: proposal.source as RecordVersionInput["source"], status: "executed", terms: proposal.terms, documentId: signedDocumentId, executedAt: executedAtIso,
    recordedBy: opts.recordedBy,
    evidence: {
      recorded_via: "addendum_signature_request", signature_request_id: row.id, envelope_id: row.provider_envelope_id ?? null, provider: ev.provider ?? null,
      signed_sha256: ev.signed_sha256 ?? null, packet_fingerprint: ev.packet_fingerprint ?? null, proposed_version_id: proposal.id, proposed_version_no: proposal.version_no,
      executed_on: executedAtIso.slice(0, 10), signed_copy: opts.mode === "provider" ? "retrieved_from_provider" : "filed_by_user",
      ...(pe.effective_on ? { effective_on: pe.effective_on } : {}), ...(pe.term_evidence_stated ? { term_evidence_stated: pe.term_evidence_stated } : {}),
    },
  })
  if (!rec.ok) return hold("the signed copy did not pass the contract record's checks — compliance reviews it", rec.reason)

  // a held request is already `completed`: the same status again is the ladder's no-op, which still stamps the evidence
  const done = await advanceRequest(svc, brokerageId, row as any, "completed", { executed_version_id: rec.id, executed_version_no: rec.versionNo, executed_at: executedAtIso, record_refused: null, ...(opts.mode === "filed" ? { filed_by: opts.recordedBy } : {}) }, { extra: { completed_at: iso(nowOf(deps)) } })
  const { data: closed, error: closeErr } = await svc.from("contract_term_versions").update({ status: "void", evidence: { ...proposal.evidence, closed_as: "executed", executed_version_id: rec.id, executed_version_no: rec.versionNo, signature_request_id: row.id } }).eq("id", proposal.id).eq("brokerage_id", brokerageId).eq("status", "proposed").select("id")
  if (closeErr || !closed || closed.length === 0) console.error(`[addendum-signatures] proposal ${proposal.id} executed as version ${rec.versionNo}; the proposal was not closed (${closeErr?.message ?? "no proposed row matched"})`)
  const entityId = (proposal.transaction_id ?? row.transaction_id ?? proposal.root_offer_id) as string
  await dep(deps, "event")(svc, brokerageId, {
    event_type: "contract.addendum.recorded", source: "webhook", entity_type: proposal.transaction_id ?? row.transaction_id ? "transaction" : "offer", entity_id: entityId,
    payload: { kind: proposal.source, version_no: rec.versionNo, document_id: signedDocumentId, executed_on: executedAtIso.slice(0, 10), terms: Object.keys(proposal.terms), via: "signature_request", signature_request_id: row.id, proposed_version_id: proposal.id },
    dedupe_key: `addendum-executed-${row.id}`,
  }).catch((err: unknown) => console.error(`[addendum-signatures] version ${rec.versionNo} recorded; its lifecycle event was not written:`, (err as Error)?.message ?? err))
  if (!done.ok) return { ok: false, reason: unsaved(`The addendum is recorded as executed version ${rec.versionNo}, but this request's status could not be updated`, done.reason, "Refresh the deal; platform support can reconcile the request if it still shows as open.") }
  return { ok: true, noop: false, state: "completed", executed: true, versionNo: rec.versionNo }
}

// ─── the sender's own moves ────────────────────────────────────────────────────────────────────────────────────────────────

async function loadRequestForActor(svc: Svc, actor: AddendumActor, requestId: string, opts: { tc?: boolean } = {}): Promise<{ ok: true; row: Record<string, any>; ctx: SigningContext } | Fail> {
  const { data, error } = await svc.from("signature_requests").select(REQUEST_COLUMNS).eq("id", requestId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return unreadable("The signature request", error.message)
  if (!data || !(data as any).contract_term_version_id) return fail("not_found", "That addendum signature request is not on file for your account.")
  const loaded = await loadSigningContext(svc, actor.brokerageId, (data as any).contract_term_version_id)
  if (!loaded.ok) return loaded
  const auth = await authorize(svc, actor, loaded.ctx, opts)
  if (!auth.ok) return auth
  return { ok: true, row: data as Record<string, any>, ctx: loaded.ctx }
}

/**
 * VOID a live request — at the provider first (the account that sent it), then here. A change to the addendum after it was sent is
 * a void + a NEW proposal and request: nothing already sent is edited. A provider that refuses the void leaves the request live.
 */
export async function voidAddendumSignatureRequest(svc: Svc, actor: AddendumActor, input: { requestId: string; reason: string }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true; providerVoided: boolean } | Fail> {
  const loaded = await loadRequestForActor(svc, actor, input.requestId)
  if (!loaded.ok) return loaded
  const { row } = loaded
  if (!isLiveSignatureRequest(row.request_status)) return fail("finished", "This request has already finished, so there is nothing to void.")
  const ev = (row.evidence ?? {}) as Record<string, any>
  let providerVoided = false
  if (row.provider_envelope_id && ev.provider && ev.provider !== "google_esign") {
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const client = await dep(deps, "provider")({ brokerageId: actor.brokerageId, userId: (ev.requested_by as string | null) ?? actor.userId, provider: String(ev.provider) }).catch(() => null)
    if (!client) return fail("provider_unreachable", "The e-sign account that sent this addendum could not be reached, so it is still out for signature. Try again, or void it in that e-sign account directly.")
    const v = await withActionLedger<{ success: boolean; error?: string }>({
      brokerageId: actor.brokerageId, action: "contract.addendum_signatures.void", actor: { type: "user", userId: actor.userId },
      subject: { type: "signature_request", id: row.id, ref: row.provider_envelope_id }, reasonCode: "HUMAN_REQUESTED", reasonDetail: input.reason.slice(0, 200),
      idempotencyKey: `addendum-signatures-void:${row.id}`, channel: "esign", riskClass: "LEGAL",
    }, () => client.voidTransaction({ externalTransactionId: row.provider_envelope_id, reason: input.reason }), {
      settle: (r) => r.success ? { status: "executed", outcome: "voided", provider: String(ev.provider), providerRef: row.provider_envelope_id } : { status: "failed", outcome: "provider_refused", provider: String(ev.provider), error: r.error ?? null },
      replay: (claim) => claim.kind === "refused" ? { success: false, error: `the void could not be recorded on the action ledger (${claim.error}) — it was not voided` } : { success: true },
    }, { client: svc }).catch((e) => ({ success: false, error: String(e) }))
    if (!v.success) { console.error(`[addendum-signatures] void of request ${row.id} refused by the provider: ${v.error}`); return fail("provider_refused", "The e-sign provider did not void it, so the addendum is still out for signature. Try again, or void it in that e-sign account directly.") }
    providerVoided = true
  }
  const r = await advanceRequest(svc, actor.brokerageId, row as any, "cancelled", { void_reason: input.reason.slice(0, 200), voided_by: actor.userId, voided_at: iso(nowOf(deps)), ...(providerVoided ? {} : { void_note: "withdrawn here; if it was already sent from your own e-sign window, cancel it there too" }) })
  if (!r.ok) return fail("refused", unsaved(providerVoided ? "It was voided at the e-sign provider, but the void could not be recorded here" : "The void could not be recorded", r.reason, providerVoided ? "Nothing it carried can be signed; refresh the deal — platform support can reconcile the status." : "It is still open. Try again in a moment."))
  return { ok: true, providerVoided }
}

/** Withdraw a proposal (void its live request first). A revised addendum is a NEW proposal; the old one stays in the history. */
export async function withdrawProposedAddendum(svc: Svc, actor: AddendumActor, input: { versionId: string; reason: string }, deps: AddendumSignatureDeps = {}): Promise<{ ok: true } | Fail> {
  const loaded = await loadSigningContext(svc, actor.brokerageId, input.versionId)
  if (!loaded.ok) return loaded
  const auth = await authorize(svc, actor, loaded.ctx, { tc: true })
  if (!auth.ok) return auth
  if (loaded.ctx.proposal.status !== "proposed") return fail("not_proposed", "This addendum is no longer a proposal.")
  const live = await liveRequestFor(svc, actor.brokerageId, input.versionId)
  if (!live.ok) return live
  // WAVE 157 (157O.1): a coordinator revises a proposal that is NOT out for signature; voiding what signers already hold is the agent's.
  if (live.row && auth.role === "assigned_tc") return fail("forbidden", "This addendum is out for signature. Ask the deal's agent to void the request first; then withdraw it and propose the revision.")
  if (live.row) {
    const v = await voidAddendumSignatureRequest(svc, actor, { requestId: live.row.id, reason: input.reason }, deps)
    if (!v.ok) return v
  }
  const p = loaded.ctx.proposal
  const { data, error } = await svc.from("contract_term_versions").update({ status: "void", evidence: { ...p.evidence, closed_as: "withdrawn", withdrawn_by: actor.userId, withdrawn_at: iso(nowOf(deps)), withdrawn_reason: input.reason.slice(0, 200) } }).eq("id", p.id).eq("brokerage_id", actor.brokerageId).eq("status", "proposed").select("id")
  if (error) return fail("refused", unsaved("The proposal could not be withdrawn", error.message, "It is still a proposal. Try again in a moment."))
  if (!data || data.length === 0) return fail("refused", "The proposal changed while you withdrew it. Reload and try again.")
  return { ok: true }
}

/** ONE rule for "a person may file the signed copy against this request": a signed request that was HELD (retried on the provider's
 *  own copy), our side signed and the other side signs through its agent, or a hand-off (own Drive / download) still open. */
function fileableState(row: Record<string, any>): { held: boolean; fileable: boolean } {
  const ev = (row.evidence ?? {}) as Record<string, any>
  const held = row.request_status === "completed" && !ev.executed_version_id && !!ev.record_refused
  const routedWait = row.request_status === "partially_signed" && ev.awaiting === "counterparty_agent"
  const handoff = isLiveSignatureRequest(row.request_status) && (ev.provider === "google_esign" || !row.provider_envelope_id)
  return { held, fileable: held || routedWait || handoff }
}

/**
 * FILE A SIGNED COPY against a request: the copy the other side's agent returned (the routed side signed), or the copy signed from
 * the sender's own Drive (a hand-off), or a retry of a signed request that was held. The recorder still reads BOTH signatures on the
 * document — a person's upload never asserts them. An envelope the provider completed keeps ITS copy: another file is refused.
 */
export async function fileSignedAddendumCopy(svc: Svc, actor: AddendumActor, input: { requestId: string; documentId?: string | null; executedOn: string }, deps: AddendumSignatureDeps = {}): Promise<AddendumSyncResult> {
  const loaded = await loadRequestForActor(svc, actor, input.requestId)
  if (!loaded.ok) return { ok: false, reason: loaded.message }
  const { row } = loaded
  const ev = (row.evidence ?? {}) as Record<string, any>
  const { held, fileable } = fileableState(row)
  if (!fileable) return { ok: false, reason: row.request_status === "completed" ? "This addendum is already signed and recorded." : "This request is still with the e-sign provider — its signed copy comes back automatically." }
  let documentId = input.documentId ?? null
  if (held) {
    if (documentId && ev.signed_document_id && documentId !== ev.signed_document_id) return { ok: false, reason: "The e-sign provider's signed copy is the record for this request — a different file is not filed in its place.", integrity: "mismatch" }
    documentId = (ev.signed_document_id as string | undefined) ?? documentId
  }
  if (!documentId) return { ok: false, reason: "Upload the fully signed copy first." }
  const { data: doc, error } = await svc.from("documents").select("id").eq("id", documentId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, reason: unreadable("The signed copy", error.message).message }
  if (!doc) return { ok: false, reason: "That signed copy is not on file for your account." }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.executedOn) || new Date(`${input.executedOn}T00:00:00.000Z`).toISOString().slice(0, 10) !== input.executedOn) return { ok: false, reason: "Give the date the last party signed, as yyyy-mm-dd." }
  if (new Date(`${input.executedOn}T00:00:00.000Z`).getTime() > nowOf(deps).getTime() + 86_400_000) return { ok: false, reason: "A signature date cannot be in the future." }
  // A held request retries on the provider's own copy; a routed / hand-off request is executed from the filed copy. Either way the
  // recorder reads the signatures on the document — and a refusal is returned to the person, the request unchanged.
  return executeSignedAddendum(svc, actor.brokerageId, row, documentId, `${input.executedOn}T23:59:59.999Z`, deps, { mode: "filed", recordedBy: actor.userId })
}

// ─── the sweep leg (lib/transactions/esign-doc-sync-sweep.ts) ───────────────────────────────────────────────────────────────

export interface AddendumSweepResult { examined: number; polled: number; executed: number; expired: number; nudged: number; escalated: number; errors: string[]; /** WAVE 153 (153F): proposed addenda nobody acted on, escalated once. */ attentionEscalated?: number }

/**
 * The autonomous half: every LIVE addendum request — past its expiry → expired (the agent and the deal coordinator hear it);
 * an API envelope → read the provider (a provider with no webhook, or a webhook that was lost); stalled past the chase windows
 * (lib/kernel/signature-chase.ts NUDGE_HOURS / ESCALATE_HOURS) → ONE nudge to the sender (when they kept reminders on) and ONE
 * escalation to the deal coordinator's queue. No client egress: the provider reminds signers; people call people.
 */
export async function sweepAddendumSignatureRequests(svc: Svc, deps: AddendumSignatureDeps = {}, opts: { limit?: number } = {}): Promise<AddendumSweepResult> {
  const out: AddendumSweepResult = { examined: 0, polled: 0, executed: 0, expired: 0, nudged: 0, escalated: 0, errors: [] }
  const { data, error } = await svc.from("signature_requests").select(REQUEST_COLUMNS).in("request_status", [...LIVE_SIGNATURE_REQUEST_STATUSES]).limit(opts.limit ?? 200)
  if (error) { out.errors.push(`signature_requests read refused: ${error.message}`); return out }
  const now = nowOf(deps)
  for (const row of (data ?? []) as Array<Record<string, any>>) {
    out.examined++
    const b = row.brokerage_id as string
    if (!b) continue
    if (!isCompletionLoopRequest(row) || (isSpouseRequest(row) && !row.provider_envelope_id)) continue
    try {
      // WAVE 157 (157O.1): a send whose outcome is unknown is reconciled by a person, never expired (expiry would free a resend).
      const unknownOutcome = !!row.evidence?.outcome_unknown && !row.evidence?.reconciled_at
      if (unknownOutcome) {
        const auto = await reconcileAddendumOutcomeWithProvider(svc, b, row, deps)
        if (auto.decided !== "unanswerable" && !auto.ok) out.errors.push(`request ${row.id}: provider reconcile ${auto.decided} not recorded (${auto.reason})`)
        continue
      }
      if (row.expires_at && new Date(row.expires_at).getTime() < now.getTime()) {
        const r = await advanceRequest(svc, b, row as any, "expired", { expired_at: iso(now), unsigned: unsignedNames(row) })
        if (r.ok && r.changed) {
          out.expired++
          await dep(deps, "signal")({ brokerageId: b, fromManager: "compliance_officer", toManager: "deal_coordinator", signalType: "addendum_signature_request_stopped", message: "An addendum signature request expired before every party signed — the contract is unchanged; the agent decides whether to send a new request.", entityType: "signature_request", entityId: row.id, payload: { to: "expired" } }, svc).catch(() => ({ ok: false }))
        }
        continue
      }
      const ev = (row.evidence ?? {}) as Record<string, any>
      if (row.provider_envelope_id && ev.provider && ev.provider !== "google_esign" && ev.awaiting !== "counterparty_agent") {
        out.polled++
        const s = await syncAddendumSignatureRequest(svc, { brokerageId: b, requestId: row.id, source: "cron" }, deps)
        if (s.ok && s.executed && !s.noop) out.executed++
        if (!s.ok) out.errors.push(`request ${row.id}: ${s.reason}`)
        if (s.ok && !isLiveSignatureRequest(s.state)) continue
      }
      const anchor = row.sent_at ?? row.created_at
      const ageHours = anchor ? (now.getTime() - new Date(anchor).getTime()) / 3_600_000 : 0
      if (ageHours >= ESCALATE_HOURS && !ev.escalated_at) {
        const s = await dep(deps, "signal")({ brokerageId: b, fromManager: "compliance_officer", toManager: "deal_coordinator", signalType: "addendum_signature_stalled", message: `An addendum has waited ${Math.floor(ageHours / 24)} days for signatures — a call to the party usually settles it. The contract is unchanged until it is signed.`, entityType: "signature_request", entityId: row.id, payload: { status: row.request_status } }, svc).catch(() => ({ ok: false }))
        if (s.ok) {
          out.escalated++
          const prior = await requestEvidence(svc, b, row.id)
          if (prior === null) out.errors.push(`request ${row.id}: escalated, but its record could not be read to stamp it`)
          else {
            const { error: escErr } = await svc.from("signature_requests").update({ evidence: { ...prior, escalated_at: iso(now) } }).eq("id", row.id).eq("brokerage_id", b)
            if (escErr) out.errors.push(`request ${row.id}: escalated, but the stamp was refused (${escErr.message})`)
          }
        }
      } else if (ageHours >= NUDGE_HOURS && !ev.nudged_at && ev.reminders !== false && ev.requested_by) {
        const { error: nErr } = await svc.from("notifications").insert({ user_id: ev.requested_by, brokerage_id: b, type: "signature_chase", title: "An addendum is waiting on a signature", body: `It went out ${Math.floor(ageHours / 24)} days ago and is still ${row.request_status.replace(/_/g, " ")} — a personal nudge to the party settles most of these. Reference: ${row.id}`, priority: "medium", channel: "in_app", is_read: false, ...(row.transaction_id ? { entity_type: "transaction", entity_id: row.transaction_id } : {}) })
        if (nErr) out.errors.push(`request ${row.id}: nudge not written (${nErr.message})`)
        else {
          out.nudged++
          const prior = await requestEvidence(svc, b, row.id)
          if (prior === null) out.errors.push(`request ${row.id}: nudged, but its record could not be read to stamp it`)
          else {
            const { error: nudgeErr } = await svc.from("signature_requests").update({ evidence: { ...prior, nudged_at: iso(now) } }).eq("id", row.id).eq("brokerage_id", b)
            if (nudgeErr) out.errors.push(`request ${row.id}: nudged, but the stamp was refused (${nudgeErr.message})`)
          }
        }
      }
    } catch (err) {
      out.errors.push(`request ${row.id}: ${(err as Error)?.message ?? err}`)
    }
  }
  // WAVE 153 (153F): the proposal nobody acted on — escalated once (the request legs above only see proposals that went out).
  try { await escalateUnattendedAddendumProposals(svc, deps, out, opts.limit ?? 200) } catch (err) { out.errors.push(`attention leg: ${(err as Error)?.message ?? err}`) }
  return out
}
