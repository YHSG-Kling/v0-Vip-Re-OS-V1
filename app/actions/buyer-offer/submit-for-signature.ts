"use server"

import { createClient } from "@/lib/supabase/server"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { createServiceClient } from "@/lib/supabase/service"
import { isValidUUID } from "@/lib/validations"
import { getCatalogEntry } from "@/lib/integrations/providers/catalog"
import { checkCompliancePassed } from "@/lib/buyer-offer/compliance-gate"
import { syncOfferStatus } from "@/lib/buyer-offer/status-sync"
import { OFFER_EVENT, OFFER_AUDIT_EVENT } from "@/lib/buyer-offer/offer-lifecycle"
import { logEventAndTrigger } from "@/lib/events/event-helpers"
// THE SENT HOP (wave 142, lane 142B): evidence + the agent's deduped bell for the status this send stamps.
import { recordEsignPacketHop } from "@/lib/esign/packet-state-writer"
import type { EsignPacketState } from "@/lib/esign/packet-states"
import {
  planOutboundWatch,
  OUTSIDE_LISTING_AGENT_EMAIL_KEY,
  OUTSIDE_LISTING_AGENT_NAME_KEY,
  OUTBOUND_WATCH_ARMED_AT_KEY,
  type OutboundSignerRole,
} from "@/lib/inbound-mail/offer-detect"

// ── WAVE 12, R2 — WHO WE SENT IT TO IS RECORDED HERE ────────────────────────
//
// Owner's ruling: "if we send an offer out to an outsdie listing agents property
// listing for our buyers, you can check for the returned email from that listing
// agent."
//
// This is the surface that dispatches the packet, and it is the right place: it
// is the first point at which the recipient list is known to be final (the
// wizard's step-4 signers, or the auto-pull from the buyer's CRM contact) and
// the last point before the paperwork leaves the building. Nothing earlier in
// the buyer-offer chain has the recipients — `prefill-offer.ts` and
// `buyer-offers.ts:createOffer` build the offer from the PROPERTY, and on an
// outside listing they set `listing_id` null with the address on
// `property_address`, which is precisely why there is no listing row to hang a
// counterparty off and why it has to be recorded on the offer itself.
//
// `offers.metadata` is a live jsonb column and is where it goes — no column is
// invented. The write MERGES: a wholesale metadata assignment destroying
// `linked_offer_id` is the load-bearing defect of wave 9 and does not come back.
//
// The ROLE `listing_agent` already exists in the send UI (FormWizard step 4
// renders a "Listing Agent" row with name + email). This action's parameter type
// admitted only buyer/co_buyer/agent, so that address was flattened into "agent"
// and lost — indistinguishable from OUR OWN buyer's agent, which is why it can
// never be guessed back out of the signer list.

/** What the provider is told. Providers understand parties, not our deal roles. */
function providerRole(role: OutboundSignerRole | string): "buyer" | "co_buyer" | "seller" | "spouse" | "agent" {
  return role === "co_buyer" || role === "buyer" || role === "seller" || role === "spouse" ? role : "agent"
}

interface SubmitForSignatureParams {
  offerId: string
  userId?: string  // ignored — derived from session (was a forgery vector)
  /** Optional — when omitted/empty, the buyer's signer info is auto-pulled from the offer's CRM contact. */
  signers?: Array<{
    name: string
    email: string
    /** `listing_agent` is the COUNTERPARTY on an outside listing — see the header. */
    role: OutboundSignerRole
  }>
  /** OPTIONAL signature placement tags (from the wizard's anchor plan, anchorsForProvider). When
   *  present they're forwarded to the provider so the marks place automatically. Absent → the agent
   *  places tabs in the provider UI (current behavior). */
  tags?: import("@/lib/integrations/providers/transaction-provider.interface").SignatureTag[]
  /** THE FILLED PACKET (lane 88C). Storage paths in `brokerage-forms` — the wizard's filled
   *  copies (filled/…) or the library forms the agent selected. Every path is checked
   *  against the SESSION's tenant before a byte is read (lib/forms/form-path-scope.ts).
   *  Absent → nothing is attached (the pre-88 behaviour, for callers with no packet). */
  documents?: Array<{ name: string; storagePath: string }>
  /** Ask for the in-window send (DocuSign sender view) when the provider supports it. */
  embeddedSend?: boolean
  /** A spouse-only send: the ONE signed contract on this offer the spouse is sent. */
  spouseDocumentId?: string
  /** App URL DocuSign's sender view returns to after Send. */
  returnUrl?: string
  /** THE PROVIDER-WINDOW PATH (lane 89A): the forms were selected, filled and sent INSIDE the
   *  transaction provider's own window (step 3 of the wizard), so there is no packet to attach —
   *  the offer records the provider (and the envelope / file id the window reported) as awaiting
   *  the agent's send there. Mutually exclusive with `documents`. */
  providerWindow?: { provider: string; envelopeId?: string | null }
}

export async function submitForSignature(params: SubmitForSignatureParams) {
  const { offerId } = params

  if (!isValidUUID(offerId)) {
    return { success: false, error: "Invalid offer ID" }
  }

  // CRITICAL auth gate — previously took caller-supplied userId, fetched
  // the offer by id (no auth), then used the offer's stored brokerage_id
  // to pull platform_credentials (Dotloop/DocuSign/SkySlope/Authentisign
  // OAuth tokens) and dispatched provider calls under them. Any
  // signed-in caller could send any tenant's offer for signature with
  // attacker-controlled signer emails — a wire-fraud / contract-fraud
  // vector.
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }
  // THE SEAT DOOR (wave 145, lane 145A Outside-lane 2): the caller is an ACTIVE STAFF SEAT resolved from the SESSION user
  // (resolvePacketActor) — a contact / vendor seat, a suspended or removed account, a deactivated agent is refused.
  const { resolvePacketActor } = await import("@/lib/forms/tenant-form-packets")
  const seat = await resolvePacketActor(createServiceClient() as never, user.id)
  if (!seat.ok) return { success: false, error: seat.error }
  const actor = { brokerageId: seat.actor.brokerageId, teamId: seat.actor.teamId, userId: user.id }
  const userId = user.id

  // The packet's paths are checked against the SESSION tenant before anything else runs
  // (the dispatch core reads them on the service client).
  const packetDocs = (params.documents ?? []).filter((d) => d && typeof d.storagePath === "string" && d.storagePath.trim())
  if (packetDocs.length > 0) {
    const { checkFormPathsInScope } = await import("@/lib/forms/form-path-scope")
    const scope = await checkFormPathsInScope(createServiceClient(), packetDocs.map((d) => d.storagePath), actor, authClient)
    if (!scope.ok) return { success: false, error: scope.error ?? `These forms are not in your library: ${scope.refused.join(", ")}` }
  }

  const supabase = createServiceClient()

  // ── AGENT READINESS HARD GATE — a license/CE/ethics-blocked agent can't send an offer for signature
  // (regulatory exposure). Canonical evaluator, same verdict as the offer-time gate + autonomous sweep.
  const { checkAgentTransactable } = await import("@/lib/compliance/agent-readiness-gate")
  const readiness = await checkAgentTransactable(supabase, userId)
  if (!readiness.transactable) {
    return { success: false, error: readiness.message ?? "Agent not clear to transact" }
  }

  // Get offer. Note esign_provider is the PLATFORM NAME (dotloop/docusign/…),
  // and provider_envelope_id is the actual envelope reference returned by the
  // provider — the webhook matches on that column.
  const { data: offer, error: offerError } = await supabase
    .from("offers")
    .select("id, contact_id, listing_id, brokerage_id, esign_provider, provider_envelope_id, property_address, buyer_commission_acknowledged_at, disclosed_commission_payer, metadata, response_deadline, agent_id, status")
    .eq("id", offerId)
    .single()

  if (offerError || !offer) {
    return { success: false, error: "Offer not found" }
  }

  // Verify the offer belongs to caller's brokerage BEFORE pulling
  // platform_credentials with offer.brokerage_id.
  if (offer.brokerage_id !== actor.brokerageId) {
    return { success: false, error: "Forbidden" }
  }

  // THE REACH DOOR, once, for every send here: the offer's agent, their team lead or a tenant admin — the oversight rule the
  // offer's other sends use, from the session. A colleague of the same brokerage is not reach over this offer.
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(supabase, { userId, brokerageId: actor.brokerageId, userType: seat.actor.userType ?? "" }, { agentId: (offer.agent_id as string | null) ?? null }, "offer", { act: "deal" })
  if (!reach.ok) return { success: false, error: reach.error, blockerType: "out_of_reach" }

  // NO SIGNING AFTER THE DEADLINE (wave 160, pilot A): a passed response deadline is never sent out to be signed.
  const { responseDeadlinePassed } = await import("@/lib/esign/packet-states")
  // (a spouse-only send goes out after acceptance, when the response deadline has done its work)
  const spouseOnly = !!params.signers?.length && params.signers.every((s) => s.role === "spouse")
  if (!spouseOnly && responseDeadlinePassed((offer as { response_deadline?: string | null }).response_deadline)) return { success: false, error: "This offer's response deadline has passed, so it cannot be sent for signature. Set a new deadline with a new counter." }

  // THE SPOUSE OF AN ACCEPTED OFFER'S SELLER (wave 160, pilot A): only the spouse is sent the signed paper. An accepted offer, the
  // recorded spouse's own email and name, and the one named document — or nothing is sent.
  let spouseSend: { documentId: string; url: string } | null = null
  if (spouseOnly) {
    const refuse = (error: string, blockerType: string) => ({ success: false as const, error, blockerType })
    if (offer.status !== "accepted") return refuse("The spouse is sent the contract once the offer is accepted. Nothing was sent.", "offer_status")
    const { data: home, error: homeError } = offer.listing_id ? await supabase.from("listings").select("metadata").eq("id", offer.listing_id).eq("brokerage_id", actor.brokerageId).maybeSingle() : { data: null, error: null }
    if (homeError) return refuse(`The recorded spouse could not be read (${homeError.message}), so nothing was sent.`, "unreadable")
    const { recordedSpouseMismatch } = await import("@/lib/compliance/signature-completeness")
    const wrong = params.signers!.length !== 1 ? "Only the recorded spouse is sent this paper." : recordedSpouseMismatch(params.signers![0], (home as { metadata?: { spouse_joinder?: { fact?: string } } } | null)?.metadata?.spouse_joinder)
    if (wrong) return refuse(`${wrong} Nothing was sent.`, "spouse_mismatch")
    const { data: paper, error: paperError } = params.spouseDocumentId && isValidUUID(params.spouseDocumentId)
      ? await supabase.from("documents").select("id, storage_url, metadata").eq("id", params.spouseDocumentId).eq("brokerage_id", actor.brokerageId).maybeSingle()
      : { data: null, error: null }
    if (paperError) return refuse(`The signed contract could not be read (${paperError.message}), so nothing was sent.`, "unreadable")
    const meta = (paper as { metadata?: { linked_offer_id?: string; spouse_joinder?: boolean } } | null)?.metadata
    if (!paper || meta?.linked_offer_id !== offerId || meta.spouse_joinder) return refuse("Choose the signed contract filed on this offer. It is what the spouse signs; nothing was sent.", "missing_document")
    const { signableDocumentUrl } = await import("@/lib/storage/signed-doc-url")
    const { issueBucketObjectUrl } = await import("@/lib/storage/document-buckets")
    const url = (paper as { storage_url?: string | null }).storage_url ? await signableDocumentUrl(supabase, (paper as { storage_url: string }).storage_url, issueBucketObjectUrl) : null
    if (!url) return refuse("The signed contract's file could not be opened for sending, so nothing was sent.", "missing_document")
    spouseSend = { documentId: (paper as { id: string }).id, url }
  }

  // AUTO-PULL the buyer signer from the offer's CRM contact when the caller didn't pass signers —
  // the e-sign provider should get the buyer's name + email automatically (no manual re-typing). A
  // contact with no email on file is surfaced as a blocker, never faked.
  let signers: Array<{ name: string; email: string; role: OutboundSignerRole }> = params.signers ?? []
  if (signers.length === 0) {
    const { buildSignersFromContacts } = await import("@/lib/intelligence/offer-signers")
    let buyer: { first_name?: string | null; last_name?: string | null; email?: string | null } | null = null
    if (offer.contact_id) {
      const { data: c } = await supabase.from("contacts").select("first_name, last_name, email").eq("id", offer.contact_id).maybeSingle()
      buyer = (c as any) ?? null
    }
    signers = buildSignersFromContacts(
      buyer ? { firstName: buyer.first_name, lastName: buyer.last_name, email: buyer.email } : null,
    )
    if (signers.length === 0) {
      return { success: false, error: "No buyer email on file to send for signature — add the buyer's email first.", blockerType: "missing_signer_email" }
    }
  }

  // A BUYER COUNTER GOES TO EVERY BUYER (wave 160, pilot A). The buyers it is sent to are recorded after the send.
  // people, not strings: "Aisha and Sam Morgan" typed into one signer box is two buyers
  const { partySigners, missingSigners, peopleNamed } = await import("@/lib/compliance/signature-completeness")
  const buyerNames = signers.filter((s) => s.role === "buyer" || s.role === "co_buyer").flatMap((s) => peopleNamed(s.name))
  {
    const party = await partySigners(supabase, { brokerageId: offer.brokerage_id as string, offerId, side: "buyer" })
    if (!party.ok) return { success: false, error: `Who has to sign for the buyer could not be read (${party.reason}), so nothing was sent.` }
    const missing = party.isCounter && !spouseOnly ? missingSigners(party.required, buyerNames) : []
    if (missing.length) return { success: false, error: `This counter is still missing the buyer signer ${missing.join(", ")}. Add them before sending; nothing was sent.` }
  }

  // WHO THE REPLY WILL COME FROM. Pure, so the three cases — in-house listing
  // (nothing to watch), outside listing with a counterparty (armed), outside
  // listing without one (REFUSED, and it says what is missing) — are provable
  // without a database. It never guesses the address out of the other signers:
  // our own buyer's agent is role `agent` too, and picking "an agent" would
  // record OUR side as the counterparty and route our own mail into the deal.
  const outboundWatch = planOutboundWatch({
    listingId: (offer.listing_id as string | null) ?? null,
    signers,
  })
  if (outboundWatch.refusal) {
    console.warn(`[submit-for-signature] offer ${offerId}: outbound reply watch NOT armed — ${outboundWatch.refusal}`)
  }

  // ── EVERY `activities` WRITE IN THIS FILE NOW CARRIES THE TENANT AND THE KEY ─
  // Four of this file's five inserts (the two `buyer.offer.block` audits, the
  // signature-requested event, and the provider-requested event) omitted
  // `brokerage_id`. It is NOT NULL with no default on the live schema, so each
  // of those inserts wrote ZERO rows. The signature-requested one destructures
  // its error and returns on it — which means EVERY call to this action failed
  // at that line and no offer has ever been sent for signature through it. Only
  // the sentinelWrite at the bottom supplied the tenant.
  //
  // They also omitted `entity_id`, which is the silent half: `entity_id` is
  // NULLABLE, so such a row inserts fine and is then invisible to every keyed
  // reader (status-sync.ts, track-offer-lifecycle.ts, expire-offers.ts,
  // offer-lifecycle.ts all filter entity_type='offer' AND entity_id=<offers.id>).
  //
  // The tenant comes from `offers.brokerage_id` — the offer was already proven
  // to belong to the caller's brokerage above, but the audit row's tenant is a
  // property of the offer, not of the caller.
  //
  // The actor is resolved ONCE: activities.agent_id FKs agents(id) and the
  // session gives a users id — disjoint spaces, resolved and never substituted.
  // (It was re-resolved on every insert, one round-trip each, for one answer.)
  const brokerageId  = offer.brokerage_id as string
  const actorAgentId = await resolveAgentId(supabase as any, userId)

  // NAR 2024 GATE: buyer commission disclosure must be acknowledged before submit.
  // The acknowledgment captures explicit comp terms + audit trail (IP/UA for
  // click-through, method=wet_signature/docusign/dotloop for agent-recorded).
  if (!offer.buyer_commission_acknowledged_at) {
    const { error: blockError } = await supabase.from("activities").insert({
      brokerage_id:  brokerageId,
      activity_type: OFFER_AUDIT_EVENT.BLOCKED,
      agent_id:      actorAgentId,
      entity_type:   "offer",
      entity_id:     offerId,
      title:         "Signature blocked: buyer commission disclosure not acknowledged",
      description:   `Offer ${offerId} blocked — NAR 2024 requires explicit commission acknowledgment before submission`,
      notes:         JSON.stringify({ offer_id: offerId, reason: "commission_disclosure_required" }),
      metadata:      { offer_id: offerId, reason: "commission_disclosure_required" },
      status:        "completed",
    })
    if (blockError) {
      // The refusal below stands regardless — the audit row is the record of it,
      // and a refusal whose audit row vanished must not be silent.
      console.error("[submit-for-signature] commission-disclosure block audit row failed to write:", blockError.message)
    }
    return {
      success: false,
      error: "Buyer must acknowledge commission disclosure before submission (NAR 2024 settlement)",
      blockerType: "commission_disclosure_required"
    }
  }

  // AGENT-CONCESSION GATE (wave 146, lane 146I — owner ruling 4, wave 144: "ask permission FIRST … block unauthorized
  // commitment"). An offer that goes out for signature while an agent concession promised on its chain still awaits the
  // broker's decision commits the brokerage's money before the broker answered. The ONE check is the concession module's;
  // a refused read refuses (fail closed).
  {
    const { unauthorizedConcessionsOnOfferChain, unauthorizedConcessionRefusal } = await import("@/lib/commission/agent-concession")
    const pending = await unauthorizedConcessionsOnOfferChain(supabase as any, { brokerageId, offerId })
    if (!pending.ok) return { success: false, error: pending.error, blockerType: "agent_concession_unverified" }
    if (pending.unauthorized.length > 0) {
      return { success: false, error: unauthorizedConcessionRefusal(pending.unauthorized, "This offer's signature request"), blockerType: "agent_concession_pending_approval" }
    }
  }

  // COMPLIANCE GATE: Must pass before requesting signatures.
  //
  // ⚠ READ THIS BEFORE "FIXING" THE TEST BELOW. `checkCompliancePassed` returns
  // a ComplianceCheckResult OBJECT, so `if (!compliancePassed)` can never be
  // true and this branch is unreachable — the same defect that was corrected in
  // respond-to-counter.ts in this pass. It is DELIBERATELY left alone HERE,
  // because the correction cannot be made in isolation: the event this gate
  // waits for cannot exist yet at this point in the lifecycle.
  //
  //   · buyer.offer.compliance.passed is emitted only by
  //     lib/buyer-offer/compliance-gate.ts:emitCompliancePassed, whose live
  //     callers are submit-to-compliance.ts (which REFUSES unless
  //     offers.buyer_signed_at is set — i.e. unless the buyer has ALREADY
  //     signed, which is what this action requests) and the staff-only override
  //     button in app/dashboard/listings/[id]/offers/components/compliance-bridge-panel.tsx.
  //   · submit-to-compliance.ts's own header and
  //     lib/esign-webhooks/finalize-packet.ts:199-204 both state the sequence:
  //     buyer signs → forward to listing agent → seller responds → THEN
  //     compliance.passed. Compliance is post-signature by design.
  //   · lib/buyer-offer/compliance-gate.ts's header scopes the constitutional
  //     rule to `buyer.offer.accepted` / `buyer.under_contract` — acceptance,
  //     not signature request.
  //
  // So making this test real would refuse every buyer-offer signature request
  // in the product, waiting on an event that by design comes later. The gate is
  // in the WRONG PLACE, not merely mis-tested. Owner decision required — see
  // docs/wave7-slice-writers.md § "The gate that cannot refuse". Nothing here is
  // loosened in the meantime.
  const compliancePassed = await checkCompliancePassed(offerId)
  if (!compliancePassed) {
    // Emit block event
    const { error: blockError } = await supabase.from("activities").insert({
      brokerage_id:  brokerageId,
      activity_type: OFFER_AUDIT_EVENT.BLOCKED,
      agent_id:      actorAgentId,
      entity_type:   "offer",
      entity_id:     offerId,
      title:        "Signature blocked: compliance not passed",
      description:  `Offer ${offerId} blocked from submission — compliance gate failed`,
      notes:        JSON.stringify({ offer_id: offerId, reason: "compliance_gate_failed" }),
      metadata:     { offer_id: offerId, reason: "compliance_gate_failed" },
      status:       "completed",
    })
    if (blockError) {
      console.error("[submit-for-signature] compliance block audit row failed to write:", blockError.message)
    }

    return {
      success: false,
      error: "Cannot submit for signature: compliance check not passed",
      blockerType: "compliance_gate"
    }
  }

  // ── DISPATCH FIRST, THEN RECORD (lane 88C) ────────────────────────────────
  // The provider leg used to (1) read the brokerage's NEWEST platform_credentials
  // row instead of the user → team → brokerage cascade, (2) create the envelope and
  // send it WITHOUT ATTACHING THE FILLED FORMS, and (3) ignore sendForSignature's
  // { success } — then stamp esign_status 'sent' whatever happened. The one core
  // (lib/esign/dispatch-packet.ts) resolves the choice (Google eSignature by
  // default; an explicit override or a connected API provider otherwise), attaches
  // the packet, and either sends, opens DocuSign's embedded sender view, or places
  // the packet in the agent's Drive for Google eSignature. A refusal now RETURNS a
  // refusal — the offer is not marked sent and no "signature requested" event is
  // filed for a packet that never left.
  const { dispatchEsignPacket, describeProviderWindowSend } = await import("@/lib/esign/dispatch-packet")
  const propertyAddress = (offer.property_address as string | null) ?? "Real estate transaction"
  // The provider-window path (lane 89A) records the send that happened inside the transaction
  // provider's own window; every gate above (session tenant, readiness, NAR disclosure) still ran.
  // claimed before the provider is called, on the request table the completion loop resolves (lib/esign/dispatch-packet.ts)
  let spouseRequestId: string | null = null
  if (spouseSend) {
    const { openSpouseSignatureRequest } = await import("@/lib/esign/dispatch-packet")
    const opened = await openSpouseSignatureRequest(supabase as any, { brokerageId, offerId, contactId: null, spouse: { name: signers[0].name, email: signers[0].email }, documentId: spouseSend.documentId, requestedBy: userId })
    if (!opened.ok) return { success: false, error: opened.reason, blockerType: "spouse_request" }
    spouseRequestId = opened.requestId
  }
  const dispatch = params.providerWindow && !spouseOnly && packetDocs.length === 0
    ? describeProviderWindowSend({ provider: params.providerWindow.provider, envelopeId: params.providerWindow.envelopeId ?? null, propertyAddress })
    : await dispatchEsignPacket(supabase as any, {
    brokerageId,
    userId,
    teamId:            actor.teamId,
    transactionType:   "purchase",
    propertyAddress,
    contactId:         (offer.contact_id as string | null) ?? null,
    listingId:         (offer.listing_id as string | null) ?? null,
    // Google's "envelope" is a Drive file — never re-used as a provider envelope. The spouse's is always a new one: DocuSign adds
    // recipients only while an envelope is created, sent, delivered or correct; complete, voided and declined are terminal
    // (ENVELOPE_INVALID_STATUS) — DocuSign eSignature REST API, Context7 /websites/developers_docusign_esign-rest-api.
    existingEnvelopeId: !spouseOnly && offer.esign_provider && !getCatalogEntry(offer.esign_provider as string)?.portalSend ? (offer.provider_envelope_id as string | null) ?? null : null,
    signers:           signers.map((s) => ({ email: s.email, name: s.name, role: providerRole(s.role) })),
    signBy:            spouseOnly ? null : (offer as { response_deadline?: string | null }).response_deadline ?? null,
    documents:         spouseSend ? [{ name: "Signed contract", url: spouseSend.url }] : packetDocs,
    tags:              params.tags,
    embeddedSend:      params.embeddedSend === true,
    returnUrl:         params.returnUrl,
    recordId:          offerId,
  })

  if (spouseRequestId) {
    const { settleSpouseSignatureRequest } = await import("@/lib/esign/dispatch-packet")
    const settled = await settleSpouseSignatureRequest(supabase as any, { brokerageId, requestId: spouseRequestId, dispatch })
    if (!settled.ok && dispatch.ok) return { success: false, error: `It went to the spouse${dispatch.envelopeId ? ` (reference ${dispatch.envelopeId})` : ""}, but that could not be recorded here (${settled.reason}). Do not send it again; file the signed copy on this offer when it comes back.` }
  }

  if (dispatch.ok && buyerNames.length) {
    // who this offer went to: the buyer parties a later counter and the deal are checked against
    const { data: kept, error: keptError } = await supabase.from("offers").select("metadata").eq("id", offerId).eq("brokerage_id", offer.brokerage_id as string).maybeSingle()
    const { error: partiesError } = keptError ? { error: keptError } : await supabase.from("offers").update({ metadata: { ...((kept as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}), buyer_parties: buyerNames } }).eq("id", offerId).eq("brokerage_id", offer.brokerage_id as string)
    if (partiesError) console.error(`[submit-for-signature] offer ${offerId}: the buyers it was sent to were not recorded: ${partiesError.message}`)
  }
  if (!dispatch.ok) {
    const providerLabel = dispatch.providerName ?? "the e-sign provider"
    // Human-visible record of the fault (sentinel-ledgered, never swallowed).
    const { sentinelWrite } = await import("@/lib/kernel/write-sentinel")
    const faultRowLanded = await sentinelWrite(supabase, supabase.from("activities").insert({
      activity_type: OFFER_AUDIT_EVENT.PROVIDER_SIGNATURE_FAILED,
      agent_id:      actorAgentId,
      entity_type:   "offer",
      entity_id:     offerId,
      brokerage_id:  brokerageId,
      title:         `Signature request FAILED via ${providerLabel}`,
      description:   `Offer ${offerId} could not be dispatched to ${providerLabel}: ${dispatch.error ?? "unknown error"}`,
      priority:      "high",
    }), { table: "activities", flow: "buyer_offer_submit_for_signature", brokerageId })
    if (!faultRowLanded) {
      console.error(`[submit-for-signature] the provider-failure activity for offer ${offerId} was NOT written`)
    }
    return {
      success: false,
      error: dispatch.error ?? "The signature request could not be sent.",
      blockerType: dispatch.envelopeClosed ? "esign_envelope_closed" : dispatch.needsReconnect ? "esign_reconnect_required" : "esign_dispatch_failed",
      providerError: dispatch.error ?? null,
    }
  }

  // the offer stays accepted and keeps its own envelope. TOMBSTONE: offers.metadata.spouse_signature_request — survivor
  // lib/esign/dispatch-packet.ts openSpouseSignatureRequest, which the completion loop can match.
  if (spouseOnly) return { success: true, message: dispatch.status === "sent" ? "Sent to the spouse to sign" : "Staged for the spouse. Send it from your e-sign window.", dispatchStatus: dispatch.status, handoff: dispatch.handoff ?? null }

  const envelopeId: string | null = dispatch.envelopeId ?? null
  const providerError: string | null = null

  // Emit signature request event. THE line that made this whole action dead:
  // it omitted NOT NULL brokerage_id, so the insert wrote zero rows and errored,
  // and the check immediately below turned that into a hard return. Canonical
  // event name from lib/buyer-offer/offer-lifecycle.ts — the same constant
  // lib/buyer-offer/status-sync.ts maps to offers.status='submitted'.
  const { error: eventError } = await supabase.from("activities").insert({
    brokerage_id:  brokerageId,
    activity_type: OFFER_EVENT.SIGNATURE_REQUESTED,
    agent_id:      actorAgentId,
    contact_id:    offer.contact_id,
    entity_type:   "offer",
    entity_id:     offerId,
    title:         "Signature requested",
    description:   `Signature requested for offer ${offerId} (${signers.length} signer(s))`,
    notes:         JSON.stringify({ offer_id: offerId, signer_count: signers.length }),
    metadata:      { offer_id: offerId, signer_count: signers.length },
    status:        "completed",
  })

  if (eventError) {
    return { success: false, error: `Failed to log signature request event: ${eventError.message}` }
  }

  const { error: providerEventError } = await supabase.from("activities").insert({
    brokerage_id:  brokerageId,
    activity_type: OFFER_AUDIT_EVENT.PROVIDER_SIGNATURE_REQUESTED,
    agent_id:      actorAgentId,
    contact_id:    offer.contact_id,
    entity_type:   "offer",
    entity_id:     offerId,
    title:         `Provider signature requested via ${dispatch.providerName}`,
    description:   dispatch.status === "sent"
      ? `Offer ${offerId} sent to ${dispatch.providerName} for signature (${dispatch.attachedCount ?? 0} document(s))`
      : `Offer ${offerId} staged in ${dispatch.providerName} — the agent sends it from the ${dispatch.handoff?.mode ?? "provider"} window`,
    notes:         JSON.stringify({ offer_id: offerId, provider: dispatch.providerName, envelope_id: envelopeId, status: dispatch.status }),
    metadata:      { offer_id: offerId, provider: dispatch.providerName, envelope_id: envelopeId, status: dispatch.status },
    status:        "completed",
  })
  if (providerEventError) {
    // The envelope IS out at the provider — the offer update below is the
    // load-bearing write. Loud, not swallowed.
    console.error("[submit-for-signature] provider-requested audit row failed to write:", providerEventError.message)
  }

  // Mark offer esign_status as sent + stamp the canonical envelope reference
  // on provider_envelope_id (not on esign_provider — that's the platform name).
  //
  // CHECKED, not fire-and-forget: supabase-js resolves a rejected update, so an
  // unread { error } here returned success while provider_envelope_id — the ONLY
  // key finalize-packet matches a signed envelope on — was never stamped. The
  // offer would then sit at its old status forever and never convert. Same file,
  // same rule as the eventError check above.
  //
  // The outbound watch rides ALONG with it rather than on a second write, so a
  // packet that went out and a record of who it went to can never disagree. The
  // blob is MERGED on top of what the offer already carries — never assigned.
  const sentAt = new Date().toISOString()
  // A packet staged for the agent to send from the provider window (DocuSign sender
  // view, Google Drive eSignature) is PENDING, not sent — the status says what happened.
  // The hand-off rides on metadata so the offer workspace can reopen the window.
  const priorMetadata = {
    ...((offer.metadata ?? {}) as Record<string, unknown>),
    esign_dispatch: {
      provider:     dispatch.providerName,
      status:       dispatch.status,
      attached:     dispatch.attachedCount ?? 0,
      // Whose account carried it (tenant tier or the platform's DocuSign default) and whether the
      // forms were filled in the provider's own window (lane 89A).
      credential_scope: dispatch.credentialScope ?? null,
      is_default:   dispatch.isDefault ?? null,
      provider_window: !!params.providerWindow && packetDocs.length === 0,
      handoff_mode: dispatch.handoff?.mode ?? null,
      // Drive links are the agent's own files; a DocuSign sender-view URL is one-time and is NOT stored.
      handoff_urls: dispatch.kind === "google" ? (dispatch.handoff?.urls ?? []) : [],
      at:           sentAt,
    },
  }
  const dispatchPayload = {
    esign_status:         dispatch.status === "sent" ? "sent" : "pending",
    esign_sent_at:        sentAt,
    esign_provider:       dispatch.providerName ?? offer.esign_provider ?? null,
    provider_envelope_id: envelopeId ?? offer.provider_envelope_id ?? null,
    metadata: outboundWatch.armed
      ? {
          ...priorMetadata,
          [OUTSIDE_LISTING_AGENT_EMAIL_KEY]: outboundWatch.email,
          [OUTSIDE_LISTING_AGENT_NAME_KEY]:  outboundWatch.name,
          [OUTBOUND_WATCH_ARMED_AT_KEY]:     sentAt,
        }
      : priorMetadata,
  }
  const { error: offerUpdateError } = await supabase
    .from("offers")
    .update(dispatchPayload)
    .eq("id", offerId)

  if (offerUpdateError) {
    return {
      success: false,
      error: `Signature request dispatched but the offer record could not be updated (${offerUpdateError.message}). The envelope reference is unsaved, so a completed signature cannot be matched back — resolve this before the buyer signs.`,
      blockerType: "offer_update_failed",
      providerError,
    }
  }
  // THE SENT / STAGED HOP (owner: "notifications at every hop (sent, …)"): the evidence row and the
  // deduped bell for the state just stamped above (the owner's `draft` is the live `pending`,
  // lib/esign/packet-states.ts) — a re-send of a packet already 'sent' rings nothing.
  {
    const stampedState: EsignPacketState = dispatch.status === "sent" ? "sent" : "pending"
    const hop = await recordEsignPacketHop(supabase, {
      brokerageId: actor.brokerageId, record: { table: "offers", id: offerId },
      state: stampedState, source: "ui", actorUserId: userId, provider: dispatch.providerName ?? null, envelopeId: envelopeId ?? null,
    })
    if (!hop.ok) console.error(`[submit-for-signature] offer ${offerId} ${stampedState} hop not recorded: ${hop.reason}`)
  }

  // Sync the operational index. Until this pass the signature-requested event
  // above carried no entity_id (and never landed at all), so this call queried
  // the offer key, found nothing, and returned
  // {success:false, error:"No lifecycle events found"} — discarded. Now that the
  // event is keyed, it should move offers.status to 'submitted'
  // (lib/buyer-offer/status-sync.ts). If it still cannot, the envelope IS out at
  // the provider, so this is not a reason to fail the action — but it is
  // reported rather than dropped, because a status column that silently stopped
  // tracking is exactly what put this lane in the dark.
  const sync = await syncOfferStatus(offerId, actor.brokerageId)
  const statusSyncError = sync.success ? null : (sync.error ?? "offers.status could not be synced")
  if (statusSyncError) {
    console.error(`[submit-for-signature] offer ${offerId}: ${statusSyncError}`)
  }

  // Fire notification to the buyer contact so they know to expect the signature request
  if (offer.contact_id && dispatch.status === "sent") {
    await logEventAndTrigger({
      brokerage_id: offer.brokerage_id,
      event_type: OFFER_AUDIT_EVENT.SIGNATURE_SENT_TO_CONTACT,
      user_id:    userId,
      payload: {
        offerId,
        contact_id:  offer.contact_id,
        signerCount: signers.length,
        provider:    dispatch.providerName ?? null,
      },
      source:     "ui",
      dedupe_key: `offer-sig-sent-${offerId}-${Date.now()}`,
    }).catch(() => {})
  }

  return {
    success: true,
    message: dispatch.status === "sent"
      ? "Offer sent for signature"
      : dispatch.handoff?.mode === "iframe"
        ? `Offer packet staged in ${dispatch.providerName} — confirm the recipients and signature fields, then press Send in the window below`
        : `Offer packet staged in ${dispatch.providerName} — send it from the window that just opened`,
    /** How the packet left: "sent" (provider emailed signers) or "awaiting_agent_send". */
    dispatchStatus: dispatch.status,
    esignProvider:  dispatch.providerName,
    /** The in-window step: DocuSign sender view (iframe) or Google Drive (popup). */
    handoff:        dispatch.handoff ?? null,
    // Non-null ⇒ nothing actually reached the provider. Surfaced instead of being
    // buried in server logs so the UI can tell the agent to retry.
    providerError,
    // Non-null ⇒ the events landed but offers.status did not follow.
    statusSyncError,
    // Non-null ⇒ this offer is on an OUTSIDE listing and no reply from the
    // listing agent can be routed back to it, because we do not know their
    // address. Surfaced, never silent: the packet is out either way, but the
    // deal's mail will land unfiled until this is supplied.
    outboundWatchError: outboundWatch.refusal,
    // true ⇒ a reply from the recorded listing agent will be routed to this offer.
    outboundWatchArmed: outboundWatch.armed,
  }
}
