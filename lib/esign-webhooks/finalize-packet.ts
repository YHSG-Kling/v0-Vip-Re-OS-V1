/**
 * lib/esign-webhooks/finalize-packet.ts
 *
 * Shared finalize-on-signed logic for e-sign provider webhooks.
 *
 * Every provider webhook (Dotloop, DocuSign, SkySlope, Authentisign, …) does
 * the same thing once the envelope is fully signed:
 *
 *   1. Find documents WHERE metadata->>'signature_request_id' = envelopeId
 *      and flip status='signed' + stamp signed_at / signed_via.
 *   2. Find buyer_broker_agreements WHERE signature_request_id = envelopeId
 *      and flip status='active' + stamp signed_at / signed_method.
 *   3. Emit voice_cockpit.packet.signed + buyer_broker_agreement.signed
 *      kernel events with dedupe keys so downstream rules can fire exactly
 *      once.
 *
 * This module collapses that into one function. Each provider's webhook
 * remains responsible for:
 *   - parsing its own payload + extracting envelopeId / loop_id
 *   - verifying its own HMAC signature
 *   - calling finalizeVoiceCockpitPacket() with the envelope ID + provider name
 *
 * Why this exists:
 *   The Dotloop + DocuSign handlers had ~25 lines each of identical
 *   flip-and-emit logic. Adding SkySlope or Authentisign would duplicate it
 *   again. One helper, four call sites.
 */

import "server-only"
import { bestEffort } from "@/lib/db/best-effort"
import type { SupabaseClient } from "@supabase/supabase-js"
// The server-only core, not the cookie-client helper (lane 86F): this module runs
// from the e-sign webhooks with no session, where logEventAndTrigger was refused by
// RLS and threw before dispatching. Tenant = the verified row's brokerage_id.
import { recordLifecycleEvent } from "@/lib/events/lifecycle-event-core"
import { notifyEsignSigned }   from "@/lib/notifications/notify-helpers"
import { downloadSignedPackage } from "./download-signed-package"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { OFFER_EVENT, EVENT_TO_STATUS, OFFER_AUDIT_EVENT } from "@/lib/buyer-offer/offer-lifecycle"
// THE ONE PACKET LIFECYCLE (wave 142, lane 142B): "already past this step" is asked of the ladder
// (a packet in compliance is past all-signed) — a redelivered completion never regresses it.
import { isAtOrPastAllSigned } from "@/lib/esign/packet-states"
import { recordEsignPacketHop } from "@/lib/esign/packet-state-writer"

export type ESignProviderName = "dotloop" | "docusign" | "skyslope" | "authentisign"

export interface FinalizePacketResult {
  docs_signed: number
  bba_signed: number
  envelopeId: string
}

/**
 * Flip every voice-cockpit-staged artifact (offer/listing/BBA) tied to the
 * given e-sign envelope to its signed state.
 *
 * Safe to call multiple times — the underlying updates are idempotent
 * (status fields only change once) and the kernel-event dedupe key prevents
 * duplicate downstream triggers.
 */
export async function finalizeVoiceCockpitPacket(
  supabase: SupabaseClient,
  envelopeId: string,
  provider: ESignProviderName,
): Promise<FinalizePacketResult> {
  if (!envelopeId) {
    return { docs_signed: 0, bba_signed: 0, envelopeId: "" }
  }
  const now = new Date().toISOString()

  // ── SIGNATURE PACKETS (the gate the portal/onboarding Sign buttons read) ──
  // Owner rule closed end to end: when the envelope is signed, the packet of
  // record COMPLETES, so the Sign button disappears the moment ink lands
  // (l54-s02 provider_envelope_id is the linkage; before it, a signed doc kept
  // an "active" packet until expiry). Both packet tables, idempotent.
  await bestEffort(supabase
    .from("signature_requests")
    .update({ request_status: "completed", completed_at: now })
    .eq("provider_envelope_id", envelopeId)
    .is("completed_at", null), "a webhook must ack; the Sign-button packet completion is idempotent and a loss is ledgered")
  await bestEffort(supabase
    .from("contract_signatures")
    // LIVE CHECK vocabulary: the terminal state is 'fully_signed' (not 'signed').
    .update({ esign_status: "fully_signed", fully_signed_at: now })
    .eq("provider_envelope_id", envelopeId)
    .is("fully_signed_at", null), "a webhook must ack; the terminal stamp is idempotent and a loss is ledgered")

  // ── Documents (offer / listing-agreement) ─────────────────────────────────
  const { data: matchedDocs } = await supabase
    .from("documents")
    .select("id, document_type, contact_id, brokerage_id, metadata")
    .filter("metadata->>signature_request_id", "eq", envelopeId)

  for (const docRow of (matchedDocs ?? [])) {
    const existingMeta = (docRow.metadata as Record<string, unknown>) ?? {}
    const { error: docSignedErr } = await supabase
      .from("documents")
      .update({
        status: "signed",
        metadata: {
          ...existingMeta,
          signed_at:           now,
          signed_via:          provider,
          signed_envelope_id:  envelopeId,
        },
      })
      .eq("id", docRow.id)
    if (docSignedErr) console.error(`[finalize-packet] signed envelope: document NOT marked signed: ${docSignedErr.message}`)

    // ESIGN_PACKET_SIGNED IS already fanned out (logEventAndTrigger's own 2026-09-03
    // fix routes any KernelEvent-valued event_type through emitKernelEvent with
    // skipInsert, reaching the reactor's staff bell + sequence enrollment + the
    // event-fanout.ts "Document signed" portal card) — the kernel-event-census-z1
    // static scan just cannot see a fan-out that isn't a literal emitKernelEvent(
    // call (CLAUDE.md §2 blind-spot warning). What WAS missing: `payload` carried
    // no `contact_id`, only `user_id` (the EventInput field, which lands on
    // lifecycle_events.actor_user_id — a users(id) FK a contacts.id can never
    // satisfy as "who"). emitKernelEvent's contactId forward reads `pl.contact_id`
    // specifically, and entityType "document" has no resolveEventContacts branch
    // (lib/kernel/resolve-event-contacts.ts), so with neither, the portal card and
    // sequence enrollment silently had zero contacts to write to. Added below —
    // the contact this document belongs to was already loaded on docRow.
    // No `user_id`: the only id on hand is a CONTACTS id, and actor_user_id FKs
    // users(id) (§3) — the contact rides payload.contact_id, as the note above says.
    const signedEvt = await recordLifecycleEvent(supabase, docRow.brokerage_id as string, {
      event_type:   KernelEvent.ESIGN_PACKET_SIGNED,
      payload:      {
        documentId: docRow.id,
        documentType: docRow.document_type,
        envelopeId,
        provider,
        contact_id: docRow.contact_id ?? undefined,
      },
      source:       "webhook",
      dedupe_key:   `voice-packet-signed-${docRow.id}`,
    })
    if (!signedEvt.ok) console.error("[finalize-packet] ESIGN_PACKET_SIGNED event not recorded:", signedEvt.error)
  }

  // ── BBA ───────────────────────────────────────────────────────────────────
  const { data: matchedBBA } = await supabase
    .from("buyer_broker_agreements")
    .select("id, brokerage_id, buyer_contact_id")
    .eq("signature_request_id", envelopeId)
    .maybeSingle()

  if (matchedBBA) {
    const { error: bbaActiveErr } = await supabase
      .from("buyer_broker_agreements")
      .update({
        status:        "active",
        signed_at:     now,
        signed_method: provider,
      })
      .eq("id", matchedBBA.id)
    if (bbaActiveErr) console.error(`[finalize-packet] signed envelope: buyer-broker agreement NOT activated: ${bbaActiveErr.message}`)

    // buyer_contact_id is a CONTACTS id — it rides payload.contact_id (the reactor's
    // contact forward reads exactly that key), never actor_user_id (users FK, §3).
    const bbaEvt = await recordLifecycleEvent(supabase, matchedBBA.brokerage_id as string, {
      event_type:   KernelEvent.BUYER_BROKER_AGREEMENT_SIGNED,
      payload:      { agreementId: matchedBBA.id, envelopeId, provider, contact_id: (matchedBBA.buyer_contact_id as string | null) ?? undefined },
      source:       "webhook",
      dedupe_key:   `bba-signed-${matchedBBA.id}`,
    })
    if (!bbaEvt.ok) console.error("[finalize-packet] BUYER_BROKER_AGREEMENT_SIGNED event not recorded:", bbaEvt.error)
    // WAVE 155 (lane 155R12, carry-in of lane 155C request 1): the EXECUTED agreement reaches the reactor, which pays the
    // signed-agreement appointment award (it re-reads the row; once per correction-chain root, so a re-delivered webhook pays
    // nothing more). Award only — a failure never blocks the signature.
    if (!bbaActiveErr) {
      try {
        const { processKernelEvent } = await import("@/lib/kernel/notification-engine")
        await processKernelEvent({ event: KernelEvent.BUYER_BROKER_AGREEMENT_SIGNED, brokerageId: matchedBBA.brokerage_id as string, entityType: "buyer_broker_agreement", entityId: matchedBBA.id as string })
      } catch (e) { console.error("[finalize-packet] buyer agreement reactor dispatch failed (award only):", e) }
    }

    // Wave 58 — buyer "go-live" AUTO-handoff: propose an AI-generated welcome into the
    // client_message gate. Called here at the authoritative source because BBA-signed
    // flows the orchestrator path, not the kernel reactor. Best-effort + idempotent.
    try {
      const { produceBuyerWelcome } = await import("@/lib/agents/buyer-welcome-producer")
      void produceBuyerWelcome(matchedBBA.brokerage_id as string, matchedBBA.buyer_contact_id as string)
    } catch { /* auto-producer is best-effort */ }
  }

  // ── Offers (convergence with the legacy post-signed chain) ────────────────
  // The voice cockpit stages BOTH a documents row AND an offers row, linked
  // via documents.metadata.linked_offer_id. Dispatch stamps the envelopeId on
  // BOTH (documents.metadata.signature_request_id + offers.provider_envelope_id).
  // Here we close the loop: flip the offers row to fully_signed, emit
  // buyer.offer.compliance.passed (the gate the auto-create chain requires),
  // transition state to ACCEPTED, then convert to a transaction so milestones
  // + deadlines get seeded.
  await finalizeMatchingOffer(supabase, envelopeId, provider)

  // FULLY EXECUTED vs BUYER-FIRST branch. When both sides have signed (a counter signed back here),
  // autonomously run the compliance scan + create the transaction (under contract) — no manual
  // "submit to compliance" click. When only the buyer has signed, verify the packet is ready to
  // FORWARD to the listing agent (the two-step buyer-first path). Best-effort either way.
  try {
    const { data: envOffer } = await supabase
      .from("offers").select("id").eq("provider_envelope_id", envelopeId).maybeSingle()
    const offerId = (envOffer as { id: string } | null)?.id ?? null
    let autoAttempted = false
    if (offerId) {
      const { autoExecuteFullySignedOffer } = await import("@/lib/transactions/auto-execute-offer")
      const auto = await autoExecuteFullySignedOffer(offerId, supabase as any)
      autoAttempted = auto.attempted
    }
    if (!autoAttempted) {
      const { verifyOfferDocsReady } = await import("@/lib/intelligence/offer-doc-completeness-runner")
      await verifyOfferDocsReady(envelopeId, supabase as any)
    }
  } catch (err) {
    console.error("[finalize-packet] offer execution / completeness scan failed:", err)
  }

  return {
    docs_signed: (matchedDocs ?? []).length,
    bba_signed:  matchedBBA ? 1 : 0,
    envelopeId,
  }
}

/**
 * When a signed envelope matches an offers row (via provider_envelope_id),
 * record that the BUYER has signed. The envelope carries the buyer as the
 * only signer — buyer-sign is NOT the same as a fully-executed contract.
 *
 * Critical flow correction:
 *   - For external (out-of-brokerage) listings: the agent must still forward
 *     the buyer-signed offer to the listing agent and wait for the seller's
 *     response (accept / counter / reject).
 *   - The seller's response (counter terms or fully-signed contract) is
 *     captured later via recordSellerResponse() — manually by the agent or
 *     automatically from inbound email ingestion.
 *   - Only AFTER the agent reviews + explicitly signals "submit to compliance"
 *     do we run compliance.passed → ACCEPTED → convertOfferToTransaction.
 *
 * So this function does NOT:
 *   - emit buyer.offer.compliance.passed
 *   - emit buyer.offer.accepted (the lifecycle stays in PENDING/AWAITING_SELLER)
 *   - call createTransactionFromOffer
 *
 * It DOES:
 *   - flip offer.esign_status to 'partially_signed' (schema-allowed value;
 *     only the buyer-side signature has landed)
 *   - stamp buyer_signed_at + esign_provider
 *   - emit buyer.offer.buyer_signed activity so the agent's queue surfaces
 *     "forward to listing agent and await response" as the next step.
 */
async function finalizeMatchingOffer(
  supabase: SupabaseClient,
  envelopeId: string,
  provider: ESignProviderName,
): Promise<void> {
  const now = new Date().toISOString()

  const { data: matchedOffer } = await supabase
    .from("offers")
    .select("id, brokerage_id, agent_id, contact_id, transaction_id, esign_status, seller_signed_at, seller_signed_document_url, parent_offer_id, current_round")
    .eq("provider_envelope_id", envelopeId)
    .maybeSingle()

  if (!matchedOffer) return
  if (matchedOffer.transaction_id) return  // already converted — idempotent
  if (matchedOffer.esign_status === "fully_signed") return  // already past this step
  // …or anywhere in compliance after it (wave 142, lane 142B): the ladder, so a redelivery never regresses a packet in review.
  if (isAtOrPastAllSigned(matchedOffer.esign_status)) return

  // REDELIVERY GUARD (carried note, lane FA wave 47 → wave 48) — the
  // buyer-first branch below was NOT idempotent the way the counter-executed
  // branch already is. `esign_status === "fully_signed"` above stops a
  // redelivered COUNTER-completed webhook cold, but a redelivered BUYER-FIRST
  // webhook (the common e-sign-provider "at least once" delivery guarantee —
  // DocuSign/Dotloop/etc. retry on anything but a clean 200) would sail past
  // both guards, since esign_status only reaches "partially_signed" on the
  // buyer-first path and seller_signed_at is still null either way. Every
  // redelivery would then re-run the buyer-first branch below: re-insert the
  // "Buyer signed the offer" audit activity, re-insert
  // OFFER_EVENT.SUBMITTED, re-run the packet-completeness scan — silent
  // duplication on the agent's own feed, not a corrupted offer, but a false
  // audit trail is still a false audit trail. The guard mirrors the shape of
  // the one two lines up: nothing has changed since the LAST time this
  // function did anything for this row (still buyer-first, still no seller
  // response) is exactly "already past this step, once" — a genuine seller
  // counter arriving in between sets seller_signed_at, which turns this OFF
  // and lets the (now counter-executed) branch below run for real.
  if (matchedOffer.esign_status === "partially_signed" && !matchedOffer.seller_signed_at) return

  // Counter case: when seller_signed_at is already set, the buyer's signature
  // landing means BOTH sides have signed → the counter is FULLY EXECUTED.
  // No separate "seller signs back" step. The combined original offer +
  // signed counter is the executed contract.
  const isCounterFullyExecuted = !!matchedOffer.seller_signed_at

  if (isCounterFullyExecuted) {
    if (await heldLateSignature(supabase, matchedOffer.id as string, provider, envelopeId)) return
    const { error: counterExecutedErr } = await supabase
      .from("offers")
      .update({
        esign_status:                     "fully_signed",
        buyer_signed_at:                  now,
        fully_signed_contract_received_at: now,
        esign_completed_at:               now,
        esign_provider:                   provider,
        status:                           "accepted",
      })
      .eq("id", matchedOffer.id)
    if (counterExecutedErr) console.error(`[finalize-packet] fully-executed counter: offer NOT marked accepted/fully_signed: ${counterExecutedErr.message}`)
    if (!counterExecutedErr) {
      // THE ALL-SIGNED HOP (wave 142, lane 142B): bell + evidence for the stamp above, deduped per (offer, state).
      const hop = await recordEsignPacketHop(supabase, {
        brokerageId: matchedOffer.brokerage_id as string, record: { table: "offers", id: matchedOffer.id as string },
        state: "fully_signed", source: "webhook", provider, envelopeId,
      })
      if (!hop.ok) console.error(`[finalize-packet] offer ${matchedOffer.id} all-signed hop not recorded: ${hop.reason}`)
    }

    // OFFER_OS_ESIGN_COMPLETED — read by event-fanout.ts ("Your offer is signed
    // / all parties have e-signed... fully executed and on file") but nothing
    // ever emitted it (CLAUDE.md §1: a reader with no writer). This IS the real
    // moment: esign_status just flipped to 'fully_signed' because BOTH sides'
    // signatures landed (isCounterFullyExecuted). Deliberately NOT the
    // buyer-first branch below (only one side signed there — that path already
    // documents why it withholds an acceptance-shaped event until the
    // compliance gate runs). void'd — a fan-out failure must never undo the
    // esign_status flip already committed above; emitKernelEvent never throws
    // (lib/kernel/emit.ts).
    void emitKernelEvent({
      event:       KernelEvent.OFFER_OS_ESIGN_COMPLETED,
      brokerageId: matchedOffer.brokerage_id as string,
      entityType:  "offer",
      entityId:    matchedOffer.id as string,
      contactId:   (matchedOffer.contact_id as string | null) ?? undefined,
      buyerContactId: (matchedOffer.contact_id as string | null) ?? undefined,
      metadata: {
        envelope_id: envelopeId,
        provider,
        signed_at:   now,
      },
    }).catch((e) => {
      console.error("[finalize-packet] OFFER_OS_ESIGN_COMPLETED emit failed:", e)
    })

    // THE OFFER COMPLIANCE LOOP STARTS HERE (owner, 2026-09-06: "…looped for
    // offers turning into active transactions after pass and if fail, same as
    // the listing autonomous loop"). Both sides have now signed; the loop asks
    // the ONE gate (submitOfferToCompliance) and on a pass the transaction is
    // created under contract with no click. Until this wire existed a counter
    // executed through this webhook sat fully signed forever unless a human
    // pressed "submit to compliance". Best-effort: a webhook never fails on it.
    try {
      const { runOfferComplianceLoop } = await import("@/lib/transactions/offer-compliance-loop")
      await runOfferComplianceLoop(supabase, {
        brokerageId: matchedOffer.brokerage_id as string,
        offerId:     matchedOffer.id as string,
        trigger:     "agreement_executed",
        actorUserId: null,
      })
    } catch (err) {
      console.error("[finalize-packet] offer compliance loop failed (non-fatal):", (err as Error).message)
    }
  } else {
    // Standard buyer-first path (original offer, not yet seller-countered):
    // mark buyer side as signed; seller side still pending the agent's
    // forward-and-await workflow.
    const { error: buyerSignedErr } = await supabase
      .from("offers")
      .update({
        esign_status:    "partially_signed",
        buyer_signed_at: now,
        esign_provider:  provider,
      })
      .eq("id", matchedOffer.id)
    if (buyerSignedErr) console.error(`[finalize-packet] buyer signature: offer NOT marked partially_signed: ${buyerSignedErr.message}`)
    if (!buyerSignedErr) {
      // THE PARTY-SIGNED HOP (wave 142, lane 142B): evidence for the stamp above. No bell here — the
      // notifyEsignSigned call below IS the "a party signed" bell on this path (owner: "no duplicates").
      const hop = await recordEsignPacketHop(supabase, {
        brokerageId: matchedOffer.brokerage_id as string, record: { table: "offers", id: matchedOffer.id as string },
        state: "partially_signed", source: "webhook", provider, envelopeId, notify: false,
      })
      if (!hop.ok) console.error(`[finalize-packet] offer ${matchedOffer.id} party-signed hop not recorded: ${hop.reason}`)
    }
  }

  // Activity for the agent's queue (left feed) + notification for the bell.
  // matchedOffer.agent_id holds agents.id which is what activities.agent_id FKs.
  // The notification bell, by contrast, targets users.id — we resolve it via
  // the agents table join so both surfaces fire together.
  const agentId = (matchedOffer.agent_id as string | null) ?? null
  if (agentId) {
    // `{ data }` alone cannot tell a REJECTED insert from one that landed —
    // both come back with data null-ish. This row records a SIGNED document,
    // so the error is read too.
    const { data: activityRow, error: signedActivityError } = await supabase.from("activities").insert({
      brokerage_id:  matchedOffer.brokerage_id,
      agent_id:      agentId,           // agents(id) FK
      contact_id:    matchedOffer.contact_id,
      entity_type:   "offer",
      // THE OFFER KEY. This row carried entity_type='offer' with NO entity_id,
      // so it was unreachable from the offer it describes — the same defect
      // wave 7 closed across the writer set (docs/wave7-offer-lifecycle-audit.md).
      entity_id:     matchedOffer.id,
      activity_type: isCounterFullyExecuted
                       ? OFFER_AUDIT_EVENT.COUNTER_FULLY_EXECUTED
                       : OFFER_AUDIT_EVENT.BUYER_SIGNED,
      title:         isCounterFullyExecuted
                       ? "Counter fully executed — both sides signed"
                       : "Buyer signed the offer",
      description:   isCounterFullyExecuted
                       ? `Buyer signed counter envelope ${envelopeId} via ${provider}. Seller already signed (${matchedOffer.seller_signed_at}). Counter is fully executed — review and submit to compliance.`
                       : `Buyer signed envelope ${envelopeId} via ${provider}. Forward to listing agent and await seller response.`,
      notes:         JSON.stringify({ offer_id: matchedOffer.id, envelopeId, provider, signed_at: now, counter_fully_executed: isCounterFullyExecuted }),
      metadata:      { offer_id: matchedOffer.id, envelopeId, provider, signed_at: now, counter_fully_executed: isCounterFullyExecuted },
      status:        "completed",
      priority:      "high",
    }).select("id").maybeSingle()
    if (signedActivityError) {
      console.error(`[finalize-packet] buyer-signed activity REJECTED for offer ${matchedOffer.id} — the signature is on the offer row but not on the audit feed:`, signedActivityError.message)
    }

    // ── THE LIFECYCLE EVENT (wave 7) ─────────────────────────────────────────
    // The row above is an AUDIT/QUEUE row: its title and description are written
    // for the agent's feed, and `buyer.offer.buyer_signed` is not a state in the
    // canonical machine. Nothing in the tree emitted `buyer.offer.submitted`,
    // so every real offer's DERIVED state was stuck at DRAFT — which is why the
    // /api/cron/offer-expiry sweep refused every offer it ever scanned (it
    // requires PENDING, correctly, and nothing ever reached PENDING).
    //
    // This is the moment the offer is in front of the seller. The docblock on
    // this function already says so in its own words: "Forward to listing agent
    // and await seller response." So the canonical DRAFT → PENDING transition
    // belongs exactly here, and it is filed on the offer key.
    //
    // ONLY on the buyer-first path. When the counter is fully executed both
    // sides have signed, and the state that follows is ACCEPTED — which in this
    // system is reachable ONLY through the compliance gate
    // (submit-to-compliance.ts emits OFFER_EVENT.ACCEPTED after
    // buyer.offer.compliance.passed). Emitting an acceptance here would walk
    // straight past that gate, so this branch deliberately files nothing:
    // `buyer.offer.counter.fully_executed` above is the audit record, and
    // compliance remains the only door.
    if (!isCounterFullyExecuted) {
      const { error: submittedEventError } = await supabase.from("activities").insert({
        brokerage_id:  matchedOffer.brokerage_id,
        agent_id:      agentId,
        contact_id:    matchedOffer.contact_id,
        entity_type:   "offer",
        entity_id:     matchedOffer.id,
        activity_type: OFFER_EVENT.SUBMITTED,
        title:         "Offer submitted to the seller",
        description:   `Buyer signature complete; the offer is with the listing side awaiting a seller response.`,
        notes:         JSON.stringify({ offer_id: matchedOffer.id, envelopeId, provider, submitted_at: now }),
        metadata:      { offer_id: matchedOffer.id, envelopeId, provider, submitted_at: now },
        status:        "completed",
      })

      // Not fire-and-forget. If this row is lost the offer stays DRAFT forever:
      // it can never expire on its deadline, and every surface that gates on
      // PENDING treats a live offer as a draft. Say so rather than move on.
      if (submittedEventError) {
        console.error(
          `[finalize-packet] offer ${matchedOffer.id}: buyer signed but the ${OFFER_EVENT.SUBMITTED} lifecycle event did NOT land — the offer will read as DRAFT:`,
          submittedEventError.message,
        )
      } else {
        // The operational index the screens read, kept in step with the event.
        const { error: statusError } = await supabase
          .from("offers")
          .update({ status: EVENT_TO_STATUS[OFFER_EVENT.SUBMITTED] })
          .eq("id", matchedOffer.id)
        if (statusError) {
          console.error(
            `[finalize-packet] offer ${matchedOffer.id}: ${OFFER_EVENT.SUBMITTED} filed but offers.status did not move:`,
            statusError.message,
          )
        }
      }
    }

    // Resolve agents.id → users.id for the notification recipient
    const { data: agentRow } = await supabase
      .from("agents")
      .select("user_id")
      .eq("id", agentId)
      .maybeSingle()

    // ONLY on the buyer-first path (wave 142, lane 142B): this bell says "Buyer signed — forward to the
    // listing agent", which is wrong once a counter is fully executed; that moment's bell is the
    // all-signed hop recorded above (agent + compliance bench), and the owner wants no duplicates.
    if (agentRow?.user_id && !isCounterFullyExecuted) {
      await notifyEsignSigned(supabase, {
        brokerageId:  matchedOffer.brokerage_id as string,
        agentUserId:  agentRow.user_id as string,
        offerId:      matchedOffer.id as string,
        envelopeId,
        provider,
        activityId:   activityRow?.id ?? null,
      })
    }
  }

  // Pull every signed document from the provider into our `documents` table
  // so the deal file is complete + the executed contract is downloadable from
  // Supabase storage. Each downloaded PDF fires the classifier (signed_contract /
  // counter_offer / addendum / disclosure / etc.) and links to offer + contact
  // (+ transaction when present).
  try {
    await downloadSignedPackage(supabase, {
      envelopeId,
      provider,
      matchedOffer: {
        id:             matchedOffer.id as string,
        brokerage_id:   matchedOffer.brokerage_id as string,
        contact_id:     (matchedOffer.contact_id as string | null) ?? null,
        agent_id:       (matchedOffer.agent_id   as string | null) ?? null,
        transaction_id: (matchedOffer.transaction_id as string | null) ?? null,
      },
    })
  } catch (err: any) {
    console.error("[finalize-packet] downloadSignedPackage failed (non-fatal):", err?.message ?? err)
  }
}

/**
 * Also flip the LEGACY tables (offers / listing_agreements) for the
 * pre-voice-cockpit dispatch path. Providers that store their ref on
 * offers.esign_provider or listing_agreements.provider_ref should call this
 * alongside finalizeVoiceCockpitPacket so both pre- and post-cockpit
 * dispatches converge.
 */
export async function finalizeLegacyEsignArtifacts(
  supabase: SupabaseClient,
  envelopeId: string,
): Promise<{ legacy_offers: number; legacy_listings: number }> {
  const now = new Date().toISOString()

  // Match by provider_envelope_id (new canonical column). The legacy
  // `esign_provider` field is the platform NAME (dotloop/docusign/…) and
  // never an envelope id — never match on it.
  const { data: matchedOffer } = await supabase
    .from("offers")
    .select("id, contact_id, transaction_id, esign_status")
    .eq("provider_envelope_id", envelopeId)
    .maybeSingle()
  // Never over a packet already all-signed or in compliance (wave 142): the legacy stamp used to be
  // unconditional, which would have regressed compliance_pending to fully_signed on every redelivery.
  if (matchedOffer && !matchedOffer.transaction_id && !isAtOrPastAllSigned(matchedOffer.esign_status)) {
    // Only set fully_signed/completed timestamps here — the offer-side
    // convergence (compliance.passed → ACCEPTED → convertOfferToTransaction)
    // is handled by finalizeMatchingOffer in finalizeVoiceCockpitPacket and
    // would have already run by the time we get here (same call site).
    const { error: offerFullySignedErr } = await supabase
      .from("offers")
      .update({ esign_status: "fully_signed", esign_completed_at: now })
      .eq("id", matchedOffer.id)
    if (offerFullySignedErr) console.error(`[finalize-packet] offer NOT marked fully_signed: ${offerFullySignedErr.message}`)
  }

  const { data: matchedAgreement } = await supabase
    .from("listing_agreements")
    .select("id, listing_id, esign_status, agent_signed_at, seller_signed_at")
    .eq("provider_ref", envelopeId)
    .maybeSingle()
  if (matchedAgreement) {
    // The stamp only when the ladder is still below all-signed (wave 142): a redelivery or an
    // agreement already in compliance keeps its state; the stage transition below stays stage-gated.
    if (!isAtOrPastAllSigned(matchedAgreement.esign_status)) {
      // PROVIDER COMPLETION = ALL SIGNED, NEVER FULLY EXECUTED (wave 143, lane 143A — closes 142K finding 5). The
      // provider's word is the SIGNATURE EVIDENCE: it says every party signed, so the two signature instants are
      // stamped where they were not already (the compliance review's gate reads them,
      // lib/listings/listing-activation-gate.ts complianceReview). `fully_executed_at` is NOT written here: it is the
      // stamp of the ladder's `fully_executed` hop, which lands only after compliance approval
      // (lib/listings/listing-compliance-loop.ts) — one meaning of "fully executed" on the row.
      const { error: agreementExecutedErr } = await supabase
        .from("listing_agreements")
        .update({
          esign_status: "fully_signed",
          agent_signed_at: matchedAgreement.agent_signed_at ?? now,
          seller_signed_at: matchedAgreement.seller_signed_at ?? now,
        })
        .eq("id", matchedAgreement.id)
      if (agreementExecutedErr) console.error(`[finalize-packet] listing agreement NOT marked all-signed: ${agreementExecutedErr.message}`)
    }
    // Listing agreement signed → "coming soon" (pre-listing), NOT live-on-MLS.
    // Run through the KERNEL (service client — webhooks have no session) so the
    // LISTING_AGREEMENT_SIGNED event + automation fire. MLS_ACTIVE is set later
    // by the execution engine. Guard to pre-signature stages (no regression).
    const { data: listingRow } = await supabase
      .from("listings")
      .select("lifecycle_stage, brokerage_id")
      .eq("id", matchedAgreement.listing_id)
      .maybeSingle()
    if (listingRow?.brokerage_id && (listingRow as any).lifecycle_stage === "LISTING_AGREEMENT_INITIATED") {
      await transitionLifecycle({
        brokerageId: (listingRow as any).brokerage_id,
        entityType:  "listing_stage_machine",
        entityId:    matchedAgreement.listing_id,
        fromState:   (listingRow as any).lifecycle_stage,
        toState:     "LISTING_AGREEMENT_SIGNED",
        actorUserId: null,
        eventType:   "listing_agreement_signed",
        metadata:    { agreementId: matchedAgreement.id, envelopeId, source: "webhook" },
      }, supabase)
      // stage_entered_at is the stage machine's clock; listings.status is NOT written here —
      // transitionLifecycle synced it (listing_signed) from the shared map one call above.
      await bestEffort(supabase
        .from("listings")
        .update({ stage_entered_at: now })
        .eq("id", matchedAgreement.listing_id), "stage clock stamp; the stage itself was set by the kernel transition above")
      // ── THE COMPLIANCE LOOP'S FIRST RUN (owner ruling 2026-09-05) ─────────
      // The executed agreement is where compliance STARTS. The kernel transition above
      // already stamped `listing_signed` through the shared map; the explicit
      // `status: coming_soon` write that stood here overwrote it and declared the
      // gate passed before it had run. Now the loop runs the ONE gate: a pass walks the
      // listing to COMING_SOON_PREP (status coming_soon), a fail names what is missing
      // to the TC, the compliance officer and the agent, and every later upload
      // re-enters it. Non-fatal — the webhook has already recorded the signature.
      try {
        const { runListingComplianceLoop } = await import("@/lib/listings/listing-compliance-loop")
        await runListingComplianceLoop(supabase as any, {
          brokerageId: (listingRow as any).brokerage_id, listingId: matchedAgreement.listing_id, trigger: "agreement_executed", actorUserId: null,
        })
      } catch (err: any) {
        console.error("[finalize-packet] listing compliance loop failed (non-fatal):", err?.message ?? err)
      }
    }
  }

  return {
    legacy_offers:   matchedOffer ? 1 : 0,
    legacy_listings: matchedAgreement ? 1 : 0,
  }
}

/**
 * NO SIGNING AFTER THE DEADLINE (wave 160, pilot A). A completion that lands on an offer whose response deadline has passed
 * makes no contract: nothing is stamped, one row and one flag ask a person to confirm when it was signed. Fails closed — a
 * deadline that cannot be read holds too. The provider's signedDateTime decides; when it cannot be had, arrival time does.
 */
export async function heldLateSignature(supabase: SupabaseClient, offerId: string, provider: string, envelopeId: string | null): Promise<boolean> {
  const { data, error } = await supabase.from("offers").select("brokerage_id, agent_id, contact_id, response_deadline").eq("id", offerId).maybeSingle()
  const offer = data as { brokerage_id: string; agent_id: string | null; contact_id: string | null; response_deadline: string | null } | null
  const { responseDeadlinePassed } = await import("@/lib/esign/packet-states")
  if (error || !offer) { console.error(`[finalize-packet] offer ${offerId}: the response deadline could not be read, so the signature is not recorded: ${error?.message ?? "offer not found"}`); return true }
  if (!responseDeadlinePassed(offer.response_deadline)) return false
  // THE SIGNER'S TIME, not the callback's: a notice that arrives late for a signature made in time forms the contract.
  const signedAt = await lastSignedAt(supabase, offer, envelopeId)
  if (signedAt && !responseDeadlinePassed(offer.response_deadline, new Date(signedAt))) return false
  const type = "offer.signature.after_deadline"
  const { data: seen, error: seenError } = await supabase.from("activities").select("id").eq("brokerage_id", offer.brokerage_id).eq("entity_type", "offer").eq("entity_id", offerId).eq("activity_type", type).limit(1).maybeSingle()
  if (seen) return true
  if (seenError) console.error(`[finalize-packet] offer ${offerId}: could not check for an earlier late-signature row: ${seenError.message}`)
  const title = "Signed after the response deadline: no contract was formed"
  const body = `The ${provider} envelope completed after this offer's response deadline. Confirm when it was signed; if it was late, send a new counter.`
  const { error: rowError } = await supabase.from("activities").insert({ brokerage_id: offer.brokerage_id, entity_type: "offer", entity_id: offerId, activity_type: type, agent_id: offer.agent_id, contact_id: offer.contact_id, title, description: body, metadata: { offer_id: offerId, envelope_id: envelopeId, response_deadline: offer.response_deadline }, status: "open", priority: "high" })
  if (rowError) console.error(`[finalize-packet] offer ${offerId}: the late-signature row was not written: ${rowError.message}`)
  const { notifyComplianceFlag } = await import("@/lib/notifications/notify-helpers")
  const { data: agent, error: agentError } = offer.agent_id ? await supabase.from("agents").select("user_id").eq("id", offer.agent_id).maybeSingle() : { data: null, error: null }
  if (agentError) console.error(`[finalize-packet] offer ${offerId}: the agent could not be read: ${agentError.message}`)
  await notifyComplianceFlag(supabase as any, { brokerageId: offer.brokerage_id, agentUserId: (agent as { user_id?: string } | null)?.user_id ?? null, transactionId: null, flag: { type, severity: "high", title, body, entityType: "offer", entityId: offerId, offerId } } as any)
  return true
}

async function lastSignedAt(supabase: SupabaseClient, offer: { brokerage_id: string; agent_id: string | null }, envelopeId: string | null): Promise<string | null> {
  if (!envelopeId) return null
  try {
    const { data, error } = offer.agent_id ? await supabase.from("agents").select("user_id").eq("id", offer.agent_id).maybeSingle() : { data: null, error: null }
    if (error) console.warn(`[finalize-packet] the agent could not be read for the signed time: ${error.message}`)
    const { resolveESignProviderForActor } = await import("@/lib/integrations/resolve-esign-provider")
    const { provider } = await resolveESignProviderForActor({ brokerageId: offer.brokerage_id, userId: (data as { user_id?: string } | null)?.user_id } as never)
    const status = await provider.getSignatureStatus(envelopeId)
    return status.success ? status.lastSignedAt ?? null : null
  } catch (e) {
    console.warn(`[finalize-packet] the signed time could not be read from the provider: ${(e as Error).message}`)
    return null
  }
}
