/**
 * lib/esign/dispatch-packet.ts — the FormWizard's ONE e-sign dispatch core (lane 88C).
 *
 * WHAT WAS BROKEN (walked end to end, 2026-09-28):
 *   · submitForSignature (the wizard's offer send) read "the newest active
 *     platform_credentials row for the brokerage" instead of the user → team → brokerage
 *     cascade every other e-sign door uses (resolveESignProviderForActor), so an agent's
 *     own DocuSign lost to a brokerage-wide Dotloop row.
 *   · it created the envelope and called sendForSignature WITHOUT ATTACHING A DOCUMENT —
 *     the forms the agent had just filled never reached the provider (DocuSign refuses to
 *     send an empty envelope; Dotloop sent a loop with nothing in it).
 *   · it never read sendForSignature's { success } — a provider refusal returned as
 *     "Offer submitted for signature".
 *   · Google eSignature — the owner's DEFAULT — had no path at all.
 *
 * This core is the canonical createTransaction → attachForms → send order the workflow
 * adapter already uses (lib/workflow/adapters/send-for-esign.ts), plus the two in-window
 * modes: DocuSign's embedded SENDER VIEW (iframe) and the Google Drive hand-off (popup).
 * It is session-free on purpose — callers gate first (session tenant, readiness, NAR
 * disclosure) and pass the verified tenant in; it never reads a tenant from a body.
 */

import type { SpouseJoinderStatement } from "@/lib/compliance/signature-completeness"
import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { ActionContext } from "@/lib/kernel/action-ledger"
import { resolveESignChoice } from "@/lib/integrations/resolve-esign-provider"
import { supportsEmbeddedSend, providerPortalMode, getCatalogEntry } from "@/lib/integrations/providers/catalog"
import type { SignatureTag } from "@/lib/integrations/providers/transaction-provider.interface"
import { legalDescriptionGate } from "@/lib/forms/legal-description"

// ONE bucket spelling (§6, wave 145 lane 145Z — lane 145A Outside-lane 6): this module re-spelled the literal; the
// survivor is lib/forms/tenant-form-packets.ts FORM_PACKET_BUCKET (not server-only). Re-exported under the old name so
// its importers keep one spelling.
export { FORM_PACKET_BUCKET as FORMS_BUCKET } from "@/lib/forms/tenant-form-packets"
import { FORM_PACKET_BUCKET as FORMS_BUCKET } from "@/lib/forms/tenant-form-packets"
import { missingSigners } from "@/lib/compliance/signature-completeness"

/** A packet document: a `brokerage-forms` object path (the FormWizard) OR an already-issued
 *  document URL the record carries (transaction_documents.storage_url — the transaction
 *  page's per-document send). Exactly one is set. */
export interface DispatchDoc { name: string; storagePath?: string; url?: string }

/** PURE: the name a document ends in (path or URL), for the PDF check. */
function docLocator(d: DispatchDoc): string {
  return (d.storagePath ?? (d.url ? d.url.split("?")[0] : "")).toLowerCase()
}

export interface DispatchPacketInput {
  brokerageId: string
  userId: string
  teamId: string | null
  transactionType: "purchase" | "listing"
  propertyAddress: string
  contactId?: string | null
  /** The deal's recorded state, for the spouse rule when no listing row carries one. */
  propertyState?: string | null
  listingId?: string | null
  /** Re-use a provider envelope/loop already stamped on the record (re-send). */
  existingEnvelopeId?: string | null
  signers: Array<{ name: string; email: string; role: string }>
  /** The packet — brokerage-forms paths or record URLs, ALREADY tenant-checked by the caller. */
  documents: DispatchDoc[]
  tags?: SignatureTag[]
  /** Ask for the in-window send (DocuSign sender view) when the provider supports it. */
  embeddedSend?: boolean
  /** Where DocuSign returns the frame after Send (an app URL). */
  returnUrl?: string
  message?: string
  /** The offer's response deadline: the provider expires the envelope with it, so a late signature is stopped there. */
  signBy?: string | null
  /** Our record id the provider may echo (formsimplicity forwards it) — the offer id, the listing id. */
  recordId?: string
  /** WAVE 155 (155R8): who stated this send when it is NOT the session user's own click (a model / inbound proposal states
   *  `trustClass`; the sink rule then holds it unless a named verification cleared it). Absent = the session user's send. */
  origin?: Pick<ActionContext, "trustClass" | "sink" | "cycle"> | null
}

export type DispatchHandoff = {
  /** "iframe" = render inside the wizard; "popup" = open beside the platform (vendor forbids framing). */
  mode: "iframe" | "popup"
  urls: Array<{ label: string; url: string }>
  instructions: string
}

export interface DispatchPacketResult {
  ok: boolean
  kind?: "google" | "api"
  providerName?: string
  /** Whose credential carried an API send: the tenant's own (user/team/brokerage) or the
   *  platform's DocuSign account ("platform") — so the record and the UI can say which. */
  credentialScope?: "user" | "team" | "brokerage" | "platform"
  /** true when the provider is the platform DEFAULT rather than a tenant selection. */
  isDefault?: boolean
  /** The provider's envelope is complete, voided or declined: it takes no new recipient, so the send is held. */
  envelopeClosed?: boolean
  /** Provider envelope / loop id — or, for Google, the Drive file id of the first document. */
  envelopeId?: string | null
  /** "sent" = the provider emailed the signers; "awaiting_agent_send" = the agent presses
   *  Send in the handoff window (DocuSign sender view, Google Drive eSignature). */
  status?: "sent" | "awaiting_agent_send"
  handoff?: DispatchHandoff
  attachedCount?: number
  error?: string
  needsReconnect?: boolean
}

/** PURE: the status a dispatch lands in, so callers stamp esign_status honestly.
 */
function dispatchStatusFor(kind: "google" | "api", embedded: boolean): "sent" | "awaiting_agent_send" {
  return kind === "google" || embedded ? "awaiting_agent_send" : "sent"
}

/**
 * PURE — THE PROVIDER-WINDOW PATH (lane 89A; owner: "if it is the transaction provider instead of
 * the forms package template in the platform, then the external provider's would open in the
 * platform window, then in within the provider, select the forms and fill it out … then save and
 * send for esigning"). The forms were selected, filled and sent INSIDE the transaction provider's
 * own window (SkySlope Forms iframe; Dotloop / Form Simplicity / Authentisign popup), so there is
 * no packet for us to attach and nothing to dispatch: the record stamps the provider (and the
 * envelope / file id the provider window reported, when it did) as awaiting the agent's send, and
 * the provider's webhook / doc-sync sweep brings the signed copy back. Brokermint has no e-sign,
 * and a portal-send provider is not a transaction window — both are refused by name.
 */
export function describeProviderWindowSend(input: { provider: string; envelopeId?: string | null; propertyAddress: string }): DispatchPacketResult {
  const entry = getCatalogEntry(input.provider)
  if (!entry || !entry.capabilities.transactionForms || entry.portalSend) {
    return { ok: false, error: `'${input.provider}' is not a legal-forms provider — pick the forms from your legal-forms provider's window, or from your library.` }
  }
  if (!entry.capabilities.esign) {
    return { ok: false, kind: "api", providerName: entry.name, error: `${entry.label} has no e-signature — fill the forms there, then send them for signature through your e-sign provider (select the filled PDFs from your library).` }
  }
  const portal = providerPortalMode(entry.name)
  return {
    ok: true,
    kind: "api",
    providerName: entry.name,
    envelopeId: input.envelopeId ?? null,
    status: "awaiting_agent_send",
    attachedCount: 0,
    handoff: portal ? {
      mode: portal.mode === "iframe" ? "iframe" : "popup",
      urls: [{ label: `${portal.label} — ${input.propertyAddress}`, url: portal.url }],
      instructions: `The forms for ${input.propertyAddress} were filled inside ${portal.label}. Send them for signature from ${portal.label}'s window${input.envelopeId ? ` (envelope ${input.envelopeId})` : ""}; the signed copies return to this deal through the ${portal.label} connection.`,
    } : undefined,
  }
}

async function signedUrlsFor(svc: SupabaseClient, docs: DispatchDoc[]): Promise<{ ok: boolean; forms: Array<{ formName: string; formUrl: string }>; error?: string }> {
  const forms: Array<{ formName: string; formUrl: string }> = []
  for (const d of docs) {
    if (d.url) { forms.push({ formName: d.name, formUrl: d.url }); continue }
    if (!d.storagePath) return { ok: false, forms, error: `"${d.name}" has no file to send` }
    const { data, error } = await svc.storage.from(FORMS_BUCKET).createSignedUrl(d.storagePath, 60 * 60)
    if (error || !data?.signedUrl) return { ok: false, forms, error: `could not issue a link for "${d.name}": ${error?.message ?? "no url"}` }
    forms.push({ formName: d.name, formUrl: data.signedUrl })
  }
  return { ok: true, forms }
}

async function bytesFor(svc: SupabaseClient, docs: DispatchDoc[]): Promise<{ ok: boolean; files: Array<{ name: string; bytes: Uint8Array }>; error?: string }> {
  const files: Array<{ name: string; bytes: Uint8Array }> = []
  for (const d of docs) {
    if (!docLocator(d).endsWith(".pdf")) {
      return { ok: false, files, error: `"${d.name}" is not a PDF — Google eSignature signs PDFs (or Google Docs). Upload it as a PDF.` }
    }
    if (d.url) {
      const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
      const got = await callConnector<Buffer>({
        connector: "asset-download", url: d.url, method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 60_000,
      })
      if (!got.ok || !got.data) return { ok: false, files, error: `could not load "${d.name}": ${got.error ?? `HTTP ${got.status}`}` }
      files.push({ name: d.name, bytes: new Uint8Array(got.data) })
      continue
    }
    if (!d.storagePath) return { ok: false, files, error: `"${d.name}" has no file to send` }
    const { data, error } = await svc.storage.from(FORMS_BUCKET).download(d.storagePath)
    if (error || !data) return { ok: false, files, error: `could not load "${d.name}": ${error?.message ?? "not found"}` }
    files.push({ name: d.name, bytes: new Uint8Array(await data.arrayBuffer()) })
  }
  return { ok: true, files }
}

/** A married seller signing without the spouse (lib/compliance/signature-completeness.ts). A read that fails holds the send.
 *  Exported so the listing send can ASK about it without being held. */
export async function marriedSellerHold(svc: SupabaseClient, input: DispatchPacketInput): Promise<string | null> {
  const sellers = input.signers.filter((s) => s.role === "seller" || s.role === "co_seller")
  if (sellers.length === 0) return null
  const read = await sellerListing(svc, input)
  if (!read.ok) return "Whether the seller's spouse has to sign could not be checked, so nothing was sent. Please try again."
  const { spousalJoinderHold } = await import("@/lib/compliance/signature-completeness")
  return spousalJoinderHold({ state: read.listing?.state || input.propertyState || null, sellers: [...new Set(sellers.map((s) => s.name.trim()).filter(Boolean))], signers: input.signers, attestation: read.listing?.metadata?.spouse_joinder ?? null })
}

type SellerListing = { state?: string | null; metadata?: { spouse_joinder?: SpouseJoinderStatement } | null }
async function sellerListing(svc: SupabaseClient, input: DispatchPacketInput): Promise<{ ok: true; listing: SellerListing | null } | { ok: false }> {
  if (!input.listingId) return { ok: true, listing: null }
  const { data, error } = await svc.from("listings").select("state, metadata").eq("id", input.listingId).eq("brokerage_id", input.brokerageId).maybeSingle()
  return error ? { ok: false } : { ok: true, listing: data as SellerListing | null }
}

/**
 * THE SPOUSE'S OWN REQUEST (wave 160, pilot A), on the addenda's table so the one completion loop resolves its envelope. A
 * completed DocuSign envelope takes no new recipient, so the spouse's send is a new envelope with a request of its own. Claimed
 * before the provider call; a second live request for the offer is refused.
 */
export async function openSpouseSignatureRequest(svc: SupabaseClient, input: { brokerageId: string; offerId: string; contactId: string | null; spouse: { name: string; email: string }; documentId: string; requestedBy: string }): Promise<{ ok: true; requestId: string } | { ok: false; reason: string }> {
  const { data: live, error: readError } = await svc.from("signature_requests").select("id, evidence").eq("brokerage_id", input.brokerageId).in("request_status", [...(await import("@/lib/esign/addendum-signature-rules")).LIVE_SIGNATURE_REQUEST_STATUSES])
    .filter("evidence->>root_offer_id", "eq", input.offerId)
  if (readError) return { ok: false, reason: `The spouse's earlier requests could not be read (${readError.message}), so nothing was sent.` }
  if (((live ?? []) as Array<Record<string, any>>).some((r) => r.evidence?.kind === "spouse_joinder")) return { ok: false, reason: "The spouse already has this out to sign." }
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
export async function settleSpouseSignatureRequest(svc: SupabaseClient, input: { brokerageId: string; requestId: string; dispatch: { ok: boolean; status?: string | null; envelopeId?: string | null; providerName?: string | null; error?: string | null } }): Promise<{ ok: boolean; reason?: string }> {
  const { data: row, error: readError } = await svc.from("signature_requests").select("evidence").eq("id", input.requestId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (readError || !row) return { ok: false, reason: readError?.message ?? "request not found" }
  const d = input.dispatch
  const evidence = { ...((row as { evidence?: Record<string, unknown> }).evidence ?? {}), provider: d.providerName ?? null, ...(d.ok ? {} : { failure: d.error ?? "the e-sign provider did not accept it" }) }
  const patch = d.ok ? { request_status: d.status === "sent" ? "sent" : "pending", provider_envelope_id: d.envelopeId ?? null, sent_at: d.status === "sent" ? new Date().toISOString() : null, evidence } : { request_status: "failed", evidence }
  const { data, error } = await svc.from("signature_requests").update(patch).eq("id", input.requestId).eq("brokerage_id", input.brokerageId).select("id")
  return error || !(data ?? []).length ? { ok: false, reason: error?.message ?? "no row matched" } : { ok: true }
}

/** The spouse's own page: who sells what under which contract, the state's recital and term, and signature, name and date lines.
 *  The provider anchors are printed in white on their lines, so no token shows. */
async function spouseJoinderPage(svc: SupabaseClient, input: DispatchPacketInput, spouse: { name: string }): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  const refused = (what: string) => ({ ok: false as const, error: `${what} could not be read, so the spouse's page was not written and nothing was sent.` })
  const [firm, listing, offer] = await Promise.all([
    svc.from("brokerages").select("name").eq("id", input.brokerageId).maybeSingle(),
    input.listingId ? svc.from("listings").select("state, seller_contact_id").eq("id", input.listingId).eq("brokerage_id", input.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    input.recordId ? svc.from("offers").select("created_at").eq("id", input.recordId).eq("brokerage_id", input.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  if (listing.error || offer.error) return refused("The property and contract")
  const home = listing.data as { state?: string | null; seller_contact_id?: string | null } | null
  let sellers = input.signers.filter((x) => x.role === "seller" || x.role === "co_seller").map((x) => x.name.trim()).filter(Boolean)
  if (!sellers.length && home?.seller_contact_id) {
    const { data: c, error } = await svc.from("contacts").select("first_name, last_name").eq("id", home.seller_contact_id).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return refused("The seller's name")
    sellers = [`${(c as any)?.first_name ?? ""} ${(c as any)?.last_name ?? ""}`.trim()].filter(Boolean)
  }
  if (!sellers.length) return refused("The seller's name")
  const made = (offer.data as { created_at?: string | null } | null)?.created_at
  const { spouseJoinderTerm } = await import("@/lib/compliance/signature-completeness")
  const term = spouseJoinderTerm(home?.state ?? null)
  const seller = sellers.join(" and ")
  const { renderClientPdf } = await import("@/lib/documents/client-pdf")
  const bytes = await renderClientPdf({
    title: term.title, subtitle: input.propertyAddress, brand: { brokerageName: String((firm.data as { name?: string } | null)?.name ?? "Real estate brokerage") },
    sections: [
      { heading: "The sale", paragraphs: [`Seller: ${seller}`, `Spouse: ${spouse.name}`, `Property: ${input.propertyAddress}`, `Contract: purchase offer${made ? ` dated ${new Date(made).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""}${input.recordId ? `, reference ${input.recordId.slice(-12).toUpperCase()}` : ""}`] },
      { heading: "Statement of the spouse", paragraphs: [term.recital(spouse.name, seller)], signatureLines: [{ label: "Signature of spouse", anchor: "/spouse_signature/" }, { label: "Printed name", value: spouse.name }, { label: "Date", anchor: "/spouse_date/" }] },
    ],
  })
  return { ok: true, bytes }
}

/**
 * THE SPOUSE SIGNS THE PAPERS (wave 160, pilot A). On a paper the seller signs, a spouse the agent named as required is added as a
 * signer, and any spouse signer gets a signature block of their own: a page with its anchors, since the form has no spouse line.
 */
export async function withSpouseSigner(svc: SupabaseClient, input: DispatchPacketInput): Promise<{ ok: true; input: DispatchPacketInput } | { ok: false; error: string }> {
  if (input.transactionType === "listing" || !input.signers.some((s) => s.role === "seller" || s.role === "co_seller" || s.role === "spouse")) return { ok: true, input }
  let signers = input.signers
  if (!signers.some((s) => s.role === "spouse")) {
    const read = await sellerListing(svc, input)
    if (!read.ok) return { ok: true, input } // the hold that follows refuses on the same unread listing
    const fact = read.listing?.metadata?.spouse_joinder
    const { SPOUSAL_JOINDER_STATES } = await import("@/lib/compliance/signature-completeness")
    const state = (await import("@/lib/offers/regional-closing-costs")).normalizeStateCode(read.listing?.state || input.propertyState)
    if (fact?.fact === "married" && fact.spouse_name && fact.spouse_email && (!state || SPOUSAL_JOINDER_STATES[state])) signers = [...signers, { name: fact.spouse_name, email: fact.spouse_email, role: "spouse" }]
  }
  const spouse = signers.find((s) => s.role === "spouse")
  if (!spouse || input.documents.length === 0) return { ok: true, input: { ...input, signers } }
  const paper = await spouseJoinderPage(svc, input, spouse)
  if (!paper.ok) return { ok: false, error: paper.error }
  const bytes = paper.bytes
  const path = `${input.brokerageId}/spouse-joinder/${crypto.randomUUID()}.pdf`
  const { error } = await svc.storage.from(FORMS_BUCKET).upload(path, bytes, { contentType: "application/pdf" })
  if (error) return { ok: false, error: `The spouse's signature page could not be saved (${error.message}), so nothing was sent.` }
  const { anchorsForProvider } = await import("@/lib/forms/esign-anchor-adapters")
  const block = anchorsForProvider("docusign", [{ key: "spouse_signature", fieldName: "/spouse_signature/", role: "spouse", type: "signature" }, { key: "spouse_date", fieldName: "/spouse_date/", role: "spouse", type: "date" }] as never)
  return { ok: true, input: { ...input, signers, documents: [...input.documents, { name: "Spouse signature page", storagePath: path }], tags: [...(input.tags ?? []), ...(block as never[])] } }
}

/** PURE: the people a party field names ("A and B", "A & B", "A; B") with no signer of that first and last name. An entity
 *  name is one party whose signatory this cannot know: it passes (blind spot). */
function unsignedNamedPeople(value: string, signers: Array<{ name: string; email: string }>): string[] {
  if (!value.trim() || /\b(llc|l\.l\.c|inc|corp|trust|estate|company|lp|llp)\b/i.test(value)) return []
  return missingSigners([value], signers.filter((x) => x.email?.trim()).map((x) => x.name))
}

/**
 * THE INCOMPLETE-FORM GATE (wave 141, lane 141C; owner: "the form stays incomplete until the data
 * exists"): before any envelope is cut, every library PDF in the packet is read and a blank
 * legal-description field refuses the send by name (lib/forms/legal-description.ts
 * legalDescriptionGate — PURE; the owner's "never invent it" has teeth here). Record URLs (an
 * already-issued document) and non-PDF documents cannot be inspected and pass through — published
 * blind spot. A document that cannot be loaded refuses, never "assumed complete".
 */
async function incompletePacketReason(svc: SupabaseClient, docs: DispatchDoc[], signers: DispatchPacketInput["signers"], ourParty: "Buyer" | "Seller"): Promise<string | null> {
  const inspected: Array<{ name: string; fields: Array<{ name: string; value: string }> }> = []
  for (const d of docs) {
    if (!d.storagePath || !docLocator(d).endsWith(".pdf")) continue
    const { data, error } = await svc.storage.from(FORMS_BUCKET).download(d.storagePath)
    if (error || !data) return `could not read "${d.name}" to check it is complete: ${error?.message ?? "not found"}`
    const { readPdfTextFields, requiredEmptyFields } = await import("@/lib/forms/pdf-form-fill")
    const bytes = new Uint8Array(await data.arrayBuffer())
    // A field the form itself marks required and nobody filled is named, and the packet is not sent (wave 160, pilot A).
    const empty = await requiredEmptyFields(bytes)
    if (empty.length > 0) return `"${d.name}" is not complete. Fill ${empty.map((n) => `"${n}"`).join(", ")} before sending it for signature.`
    const fields = await readPdfTextFields(bytes)
    // THE RIGHT SIGNERS (wave 160, pilot A): every person the form names on our side is one of the signers.
    const { partyForField } = await import("@/lib/forms/party-prefill")
    const side = ourParty === "Buyer" ? "buyer" : "seller"
    const left = fields.filter((f) => partyForField(f.name, ourParty === "Buyer" ? "offer" : "listing")?.party === side).flatMap((f) => unsignedNamedPeople(f.value, signers))
    if (left.length > 0) return `"${d.name}" names ${left.join(" and ")} as ${ourParty.toLowerCase()}, who is not a signer. Add them with their email before sending it for signature.`
    inspected.push({ name: d.name, fields })
  }
  const gate = legalDescriptionGate(inspected)
  return gate.complete ? null : gate.reason
}

export async function dispatchEsignPacket(svc: SupabaseClient, input: DispatchPacketInput): Promise<DispatchPacketResult> {
  // WAVE 155 (lane 155R8, D 152) — THE ONE DECISION RECORD AT THE E-SIGN SINK: the pure sink rule decides before the packet gate,
  // the provider choice and the envelope (an untrusted origin with no recorded verification is HELD — one `legal.decision.wait`
  // row, nothing sent); an allowed send is claimed → run → settled on ONE row. Round trips: claim + settle (refusal: 1 insert).
  const { ledgerToolCall, governanceRecord } = await import("@/lib/kernel/action-ledger")
  const trustClass = input.origin?.trustClass ?? "authorized_human"
  const approvalBasis = input.origin?.sink?.verification?.kind === "authorized_human" ? "human_approval" : "policy_permitted"
  const subjectId = input.listingId ?? (input.recordId && /^[0-9a-f-]{36}$/i.test(input.recordId) ? input.recordId : null)
  // A keyed proposal (origin.cycle) is at-most-once only with a UUID subject — without a record id the brokerage is the subject.
  const subject = subjectId ? { type: input.listingId ? "listing" : input.transactionType === "listing" ? "listing" : "offer", id: subjectId, ref: null } : { type: "brokerage", id: input.brokerageId, ref: input.propertyAddress.slice(0, 200) }
  const closed = (why: unknown) => /ENVELOPE_INVALID_STATUS/.test(String(why ?? ""))
  const heldClosed: DispatchPacketResult = { ok: false, envelopeClosed: true, error: "Held: the earlier DocuSign envelope is already finished (completed, voided or declined), so no signer can be added to it. Nothing was sent. Record the change as a new counter, which goes out on a new envelope." }
  const r = await ledgerToolCall<DispatchPacketResult>({
    brokerageId: input.brokerageId, action: "legal.esign.dispatch", channel: "esign_sink", actor: { type: "user", userId: input.userId }, subject,
    riskClass: "LEGAL", systemSource: "esign_packet", reasonCode: "HUMAN_REQUESTED", cycle: input.origin?.cycle ?? null, trustClass, approvalBasis,
    dependencies: input.documents.slice(0, 20).map((d) => ({ type: "esign_document", id: null, version: d.name })),
    sink: input.origin?.sink ?? null,
    detail: { signers: input.signers.length, documents: input.documents.length, governance: governanceRecord({
      plane: "tool_boundary", verdict: "allow", scope: { brokerageId: input.brokerageId, teamId: input.teamId, userId: input.userId }, actor: { type: "user", id: input.userId },
      entity: { type: subject.type, id: subject.id, version: null }, objective: "legal.esign.dispatch",
      policyConstraints: ["sink rule (D 152): legal document / e-sign", "incompletePacketReason (legal description)", "resolveESignChoice (the tenant's provider)"],
      rationale: `e-sign packet at the sink; origin ${trustClass}`, trustClass, approvalBasis, verification: input.origin?.sink?.verification ?? null,
    }) },
  }, async (): Promise<DispatchPacketResult> => {
  if (input.signers.length === 0) return { ok: false, error: "At least one signer with an email is required." }

  // INCOMPLETE packets never leave (wave 141) — refused BEFORE the choice, the envelope or the Drive copy.
  const incomplete = await incompletePacketReason(svc, input.documents, input.signers, input.transactionType === "listing" ? "Seller" : "Buyer")
  if (incomplete) return { ok: false, error: incomplete }
  const joined = await withSpouseSigner(svc, input)
  if (!joined.ok) return { ok: false, error: joined.error }
  input = joined.input
  // the listing agreement is never held over a spouse; the purchase agreement and counters are
  const spouse = input.transactionType === "listing" ? null : await marriedSellerHold(svc, input)
  if (spouse) return { ok: false, error: spouse }

  const choice = await resolveESignChoice({ brokerageId: input.brokerageId, userId: input.userId, teamId: input.teamId })
  if (!choice.ok) return { ok: false, error: choice.error }

  // ── GOOGLE eSIGNATURE (the DEFAULT — 88B's portal-send provider, google_esign) ──────
  // Google has no send API and does not frame. Lane 88C carries the missing half onto
  // 88B's "send from your own Drive" rail: when the agent's Google connection holds the
  // drive.file grant, the FILLED packet is placed in their Drive and opened beside the
  // platform (popup) — no re-upload. Without the grant (or with no Google connection)
  // it is 88B's manual rail: the Drive window + the filled PDFs to download, and the
  // one-time reconnect that turns the automatic placement on.
  if (choice.kind === "google") {
    const who = input.signers.map((s) => `${s.name || s.role} <${s.email}>`).join(", ")
    const label = `${input.transactionType === "listing" ? "Listing agreement" : "Offer"} packet — ${input.propertyAddress}`
    let reconnectNote = choice.connected
      ? "Reconnect Google once in Settings → Integrations to have the filled forms placed in your Drive automatically."
      : "Connect Google in Settings → Integrations to have the filled forms placed in your Drive automatically."
    if (choice.connected && choice.driveGranted !== false) {
      const loaded = await bytesFor(svc, input.documents)
      if (!loaded.ok) return { ok: false, kind: "google", providerName: choice.providerName, error: loaded.error }
      const { handOffToGoogleEsign } = await import("@/lib/esign/google-esign-handoff")
      const placed = await handOffToGoogleEsign({ agentUserId: input.userId, documents: loaded.files, description: label })
      if (placed.ok) {
        return {
          ok: true,
          kind: "google",
          providerName: choice.providerName,
          envelopeId: placed.files[0]?.id ?? null,
          status: dispatchStatusFor("google", false),
          attachedCount: placed.files.length,
          handoff: {
            mode: "popup",
            urls: placed.files.map((f) => ({ label: f.name, url: f.openUrl })),
            instructions: `In the Google Drive window: Menu (⋮) → eSignature → place the signature/initial/date fields → Request signature, and add: ${who}. Google emails the signers; when it's complete, file the signed PDF from your Drive on this deal (Upload signed copy).`,
          },
        }
      }
      // A non-grant failure is a real refusal; a missing grant falls to the manual rail.
      if (!placed.needsReconnect) return { ok: false, kind: "google", providerName: choice.providerName, error: placed.error }
      reconnectNote = placed.error ?? reconnectNote
    }
    // 88B's manual rail — the agent uploads the filled PDFs to their Drive and sends there.
    const links = await signedUrlsFor(svc, input.documents)
    if (!links.ok) return { ok: false, kind: "google", providerName: choice.providerName, error: links.error }
    const drive = providerPortalMode(choice.providerName)
    return {
      ok: true,
      kind: "google",
      providerName: choice.providerName,
      envelopeId: null,
      status: dispatchStatusFor("google", false),
      attachedCount: 0,
      needsReconnect: true,
      handoff: {
        mode: "popup",
        urls: [
          ...(drive ? [{ label: `${drive.label} (your Drive)`, url: drive.url }] : []),
          ...links.forms.map((f) => ({ label: `${f.formName} (filled PDF)`, url: f.formUrl })),
        ],
        instructions: `${choice.manualSteps} Add: ${who}. ${reconnectNote}`,
      },
    }
  }

  // ── API PROVIDER (DocuSign / Dotloop / SkySlope / Authentisign / Form Simplicity) ──
  // The DEFAULT is DocuSign (lane 89A): with no tenant DocuSign connection the platform's own
  // account carries the envelope (resolvedScope "platform") and the agent still picks contacts,
  // places fields and presses Send inside OUR window through the embedded sender view.
  const { resolved } = choice
  const provider = resolved.provider
  const stamp = { credentialScope: resolved.resolvedScope, isDefault: resolved.isDefault }
  let envelopeId = input.existingEnvelopeId ?? null
  if (!envelopeId) {
    const created = await provider.createTransaction({
      propertyAddress: input.propertyAddress || "Real estate transaction",
      transactionType: input.transactionType,
      contactId: input.contactId ?? undefined,
      listingId: input.listingId ?? undefined,
    })
    if (!created.success || !created.externalTransactionId) {
      return { ok: false, kind: "api", providerName: resolved.providerName, error: created.error ?? `${resolved.providerName} could not create the envelope` }
    }
    envelopeId = created.externalTransactionId
  }

  // WAVE 157 (157O.1 round 2): a provider call that THROWS after the envelope exists rethrows (unchanged for every caller) carrying
  // the envelope id, so a caller holding an unknown outcome has a reference the provider can be asked about.
  const tagged = async <X,>(p: Promise<X>): Promise<X> => { try { return await p } catch (e) { if (e && typeof e === "object" && !(e as any).envelopeId) (e as any).envelopeId = envelopeId; throw e } }
  let attachedCount = 0
  if (input.documents.length > 0) {
    const signed = await signedUrlsFor(svc, input.documents)
    if (!signed.ok) return { ok: false, kind: "api", providerName: resolved.providerName, envelopeId, error: signed.error }
    const attached = await tagged(provider.attachForms({ externalTransactionId: envelopeId, forms: signed.forms }))
    if (!attached.success) {
      return { ok: false, kind: "api", providerName: resolved.providerName, envelopeId, error: attached.error ?? `${resolved.providerName} refused the documents` }
    }
    attachedCount = attached.attachedCount ?? 0
    if (attachedCount < input.documents.length) {
      return {
        ok: false, kind: "api", providerName: resolved.providerName, envelopeId, attachedCount,
        error: `${resolved.providerName} accepted ${attachedCount} of ${input.documents.length} document(s) — nothing was sent. Retry, or add the missing form in ${resolved.providerName}.`,
      }
    }
  }

  const sendReq = {
    externalTransactionId: envelopeId,
    documentId: input.recordId ?? envelopeId,
    signers: input.signers,
    ...(input.message ? { message: input.message } : {}),
    ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
    ...(input.signBy ? { signBy: input.signBy } : {}),
  }

  if (input.embeddedSend && supportsEmbeddedSend(resolved.providerName) && typeof (provider as any).prepareEmbeddedSend === "function" && input.returnUrl) {
    const view = await tagged((provider as any).prepareEmbeddedSend(sendReq, input.returnUrl)) as { success: boolean; senderViewUrl?: string; error?: string }
    if (!view.success || !view.senderViewUrl) {
      return { ok: false, kind: "api", providerName: resolved.providerName, envelopeId, attachedCount, error: view.error ?? "the provider did not return a sending window" }
    }
    return {
      ok: true, kind: "api", providerName: resolved.providerName, envelopeId, attachedCount, ...stamp,
      status: dispatchStatusFor("api", true),
      handoff: {
        mode: "iframe",
        urls: [{ label: `${resolved.providerName} — review & send`, url: view.senderViewUrl }],
        instructions: `Confirm the recipients, place or adjust the signature, initial and date fields on each saved form, then press Send in the window below${resolved.resolvedScope === "platform" ? " (sent through the platform's DocuSign account)" : ""}. Signed copies return to this deal automatically.`,
      },
    }
  }

  const sent = await tagged(provider.sendForSignature(sendReq))
  if (!sent.success) {
    return { ok: false, kind: "api", providerName: resolved.providerName, envelopeId, attachedCount, error: sent.error ?? `${resolved.providerName} refused the signature request` }
  }
  return { ok: true, kind: "api", providerName: resolved.providerName, envelopeId, attachedCount, ...stamp, status: dispatchStatusFor("api", false) }
  }).catch((e) => { if (closed((e as Error)?.message)) return heldClosed; throw e })
  const out: DispatchPacketResult = "ok" in r ? r : { ok: false, error: r.error ?? "This send was already made — not repeated." }
  return !out.ok && closed(out.error) ? { ...out, ...heldClosed } : out
}
