// lib/forms/esign-execution-loop.ts
//
// THE PROVIDER-AGNOSTIC E-SIGN EXECUTION LOOP — the one place that answers
// "is this deal's whole signature packet actually done", regardless of which
// e-sign provider the tenant's Settings → Integrations connects.
//
// OWNER RULING (2026-09-09): "dotloop is not the only esign provider available
// and the users transaction and esign providers are found in the settings of
// which provider they use." The provider is ALWAYS resolved from tenant/
// transaction/listing settings (lib/integrations/providers/provider-resolver.ts,
// lib/kernel/forms.ts:resolveTransactionFormsProvider) — never assumed.
//
// EXTRACTED (wave 47 lane FA, orphan doctrine §1.1 — DUPLICATE merged onto a
// survivor) from app/api/webhooks/dotloop/route.ts's inline
// "LOOP-LEVEL SIGNATURE-ANCHOR EXECUTION" block (wave 46 lane EC). That block
// solved a REAL defect for Dotloop only: a Dotloop loop's `document.signed`
// event fires ONCE PER DOCUMENT, and without a loop-completeness gate, the
// FIRST signer in a multi-document loop flipped the offer's esign_status, the
// listing agreement's fully_executed_at, and the voice-cockpit packet finalize
// all to "fully signed." The exact same shape of bug exists for every OTHER
// provider once a transaction or listing tracks MORE THAN ONE envelope (a
// purchase agreement envelope plus a later addendum envelope, say) — DocuSign/
// SkySlope/Authentisign's own "envelope completed" event only proves ONE
// envelope finished, not that every envelope this deal is tracking has. This
// module generalizes the same invariant across every provider's tracked-
// document lane instead of leaving it Dotloop-only.
//
// TRACKED-DOCUMENT SOURCES (both read, never branched on provider name):
//   · client_documents   — the Dotloop-era table; also carries transaction_id
//     and listing_id, so it is scoped generically, not by a `dotloop_*` column.
//   · transaction_documents — the m106/m614 provider-agnostic sync target
//     (lib/transactions/sync-from-provider.ts), covering the transaction lane
//     AND the m614 listing lane (pre-contract packets sent before a
//     `transactions` row exists).
//
// READY-WRITES fire ONLY when evalAnchorExecution reports every tracked
// document signed. Otherwise a manager signal tells deal_coordinator the loop
// is still partial — never silence, per CLAUDE.md §4 "fail closed."
//
// Exercised by scripts/esign-anchor-simulator.ts.

import "server-only"
import { bestEffort } from "@/lib/db/best-effort"
import type { SupabaseClient } from "@supabase/supabase-js"
import { evalAnchorExecution, type FormAnchorStatus, type AnchorExecutionResult } from "./esign-anchor-eval"
// The server-only core (lane 86F): this loop runs from the e-sign webhooks and the
// doc-sync sweep cron — no session — where the cookie-client logEventAndTrigger was
// refused by RLS. Tenant = the matched offer row's brokerage_id.
import { recordLifecycleEvent } from "@/lib/events/lifecycle-event-core"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { OFFER_AUDIT_EVENT } from "@/lib/buyer-offer/offer-lifecycle"
// THE ONE PACKET LIFECYCLE (wave 142, lane 142B): "already past all-signed" is asked of the ladder,
// never of one literal — a packet in compliance_pending is past fully_signed, and a redelivered
// "envelope completed" must not regress it. The hop bell + evidence ride the one writer.
import { isAtOrPastAllSigned, type EsignTerminalFailureState } from "@/lib/esign/packet-states"
import { advanceEsignPacketState, recordEsignPacketHop } from "@/lib/esign/packet-state-writer"

type AnySupabase = SupabaseClient<any, any, any>

export interface EvaluateEnvelopeExecutionInput {
  brokerageId: string
  /** The tenant's configured provider for this loop — resolved from settings
   *  (provider-resolver.ts / resolveTransactionFormsProvider), never assumed. */
  providerSource: string
  /** The provider's own loop/envelope id, when the caller has one (every
   *  webhook has this). Used to (a) scope client_documents rows tracked under
   *  it and (b) resolve transactionId/listingId when the caller doesn't
   *  already know them. */
  externalEnvelopeId?: string | null
  /** Known parent — pass when the caller already has it (the sweep always
   *  does; a webhook usually has to resolve it below). */
  transactionId?: string | null
  listingId?: string | null
}

export interface EvaluateEnvelopeExecutionResult {
  /** false = nothing tracked was found for this loop yet (a fresh sync, or a
   *  loop with no client_documents/transaction_documents rows). Distinct from
   *  "found but incomplete" — no writes and no signal fire either way. */
  evaluated: boolean
  fullyExecuted: boolean
  execResult: AnchorExecutionResult | null
  transactionId: string | null
  listingId: string | null
  matchedOfferId: string | null
  matchedAgreementId: string | null
  readyWritesApplied: boolean
  signalPublished: boolean
}

const NOT_FOUND: EvaluateEnvelopeExecutionResult = {
  evaluated: false, fullyExecuted: false, execResult: null,
  transactionId: null, listingId: null, matchedOfferId: null, matchedAgreementId: null,
  readyWritesApplied: false, signalPublished: false,
}

/**
 * resolveEnvelopeBrokerageId — a webhook has an envelope/loop id and nothing
 * else (no session, no tenant context). Provider-assigned envelope ids are
 * ASSUMED globally unique so this looks the id up UNSCOPED across the four
 * tables evaluateEnvelopeExecution itself matches against — an assumption
 * documented rather than silently relied on (carried note, lane FA wave 47 →
 * wave 48), because none of the four provider webhooks (Dotloop/DocuSign/
 * SkySlope/Authentisign) carries an account/brokerage hint in its payload
 * that this function could disambiguate against if the assumption ever broke.
 *
 * WHAT "BROKE" WOULD LOOK LIKE, AND WHY IT WAS INVISIBLE (§3 trap, verbatim):
 * the original version used `.maybeSingle()` per table and destructured ONLY
 * `data`, discarding `error`. PostgREST's own `Accept:
 * application/vnd.pgrst.object+json` header — what `.maybeSingle()` sends —
 * REFUSES a query that matches more than one row, but a caller that never
 * reads `error` cannot tell that refusal from "zero rows found": both come
 * back with `data: null`, and the old code just fell through to the NEXT
 * table, silently. If two brokerages' rows ever collided on one envelope id,
 * this function would return the WRONG brokerage's id from whichever OTHER
 * table happened to match next — or null — and every downstream write in
 * evaluateEnvelopeExecution and finalize-packet.ts runs on whatever tenant
 * this function names, exactly the IDOR shape CLAUDE.md §4 keeps finding.
 *
 * FAIL CLOSED INSTEAD (§4): each table is queried for EVERY matching row, not
 * `.maybeSingle()`. Two rows sharing one brokerage_id are not ambiguous (the
 * same deal legitimately tracked twice — see finalize-packet.ts's own
 * "documents row AND offers row" convergence note) and resolve normally. Two
 * or more DISTINCT brokerage_ids sharing one envelope id ARE ambiguous —
 * REFUSED (null, so no caller ever finalizes or gates against a guessed
 * tenant) with a manager signal to compliance_officer, deduped on the
 * envelope id so a redelivered webhook does not re-alarm. A table read that
 * itself errors is logged and treated as "this table found nothing" (the
 * other three still get a chance) rather than aborting resolution outright —
 * the SAME resilience the four-table fallback already had, just no longer
 * blind to the one shape that actually matters.
 */
async function distinctBrokeragesFor(
  supabase: AnySupabase,
  table: string,
  column: string,
  envelopeId: string,
): Promise<{ ids: string[]; refused: boolean }> {
  const { data, error } = await supabase.from(table).select("brokerage_id").eq(column, envelopeId)
  if (error) {
    console.error(`[resolveEnvelopeBrokerageId] ${table}.${column} read refused for envelope ${envelopeId}:`, error.message)
    return { ids: [], refused: true }
  }
  const ids = [...new Set((data ?? []).map((r: any) => r.brokerage_id as string).filter(Boolean))]
  return { ids, refused: false }
}

async function refuseAmbiguousEnvelope(
  supabase: AnySupabase,
  table: string,
  envelopeId: string,
  brokerageIds: string[],
): Promise<void> {
  console.error(
    `[resolveEnvelopeBrokerageId] AMBIGUOUS envelope ${envelopeId} in ${table}: ${brokerageIds.length} distinct brokerages (${brokerageIds.join(", ")}) — refusing rather than guessing.`,
  )
  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    // No single brokerage owns an envelope id that collides across tenants, so
    // this is filed under the FIRST id found (a stable, deterministic choice —
    // not a claim that tenant is at fault) purely so the signal has a row to
    // land on; the message names every id involved.
    await publishManagerSignal({
      brokerageId: brokerageIds[0],
      fromManager: "deal_coordinator",
      toManager: "compliance_officer",
      signalType: "esign_envelope_id_ambiguous",
      entityType: "esign_envelope",
      entityId: envelopeId,
      message: `E-sign envelope ${envelopeId} matches ${table} rows in ${brokerageIds.length} different brokerages (${brokerageIds.join(", ")}) — every automated write against this envelope is refused until this is investigated.`,
    }, supabase as any)
  } catch (err) {
    console.error("[resolveEnvelopeBrokerageId] ambiguity signal failed to publish:", err)
  }
}

export async function resolveEnvelopeBrokerageId(
  supabase: AnySupabase,
  envelopeId: string,
): Promise<string | null> {
  const sources: Array<[table: string, column: string]> = [
    ["offers", "provider_envelope_id"],
    ["transactions", "external_provider_transaction_id"],
    ["listing_agreements", "provider_ref"],
    ["listings", "external_provider_transaction_id"],
    // WAVE 152 (lane 152F): a proposed addendum's own envelope lives on its signature request (m953) — without this source the
    // webhook resolved no tenant and the completion was parked as a dead letter.
    ["signature_requests", "provider_envelope_id"],
  ]
  for (const [table, column] of sources) {
    const { ids, refused } = await distinctBrokeragesFor(supabase, table, column, envelopeId)
    if (refused) continue // this table's own read failed — try the others, same resilience as before
    if (ids.length === 1) return ids[0]
    if (ids.length > 1) {
      await refuseAmbiguousEnvelope(supabase, table, envelopeId, ids)
      return null
    }
    // ids.length === 0 — genuinely nothing in this table, move on
  }
  return null
}

/**
 * evaluateEnvelopeExecution — the loop-completeness gate, provider-agnostic.
 *
 * 1. Resolve transactionId/listingId (when not already known) from the
 *    envelope id, against the SAME columns finalize-packet.ts already
 *    matches on: offers.provider_envelope_id, listing_agreements.provider_ref,
 *    transactions/listings.external_provider_transaction_id (m106/m614).
 * 2. Read every tracked document for that loop from BOTH client_documents and
 *    transaction_documents (never just one — a deal can carry rows in either
 *    depending on when/how it was tracked).
 * 3. Call evalAnchorExecution — pure, no I/O.
 * 4. Fully executed → the three ready-writes (offer stamp, listing-agreement
 *    stamp + lifecycle transition, finalizeVoiceCockpitPacket). Otherwise →
 *    publish `esign_loop_partially_signed` to deal_coordinator.
 *
 * Never throws past this function — every provider webhook and the sweep call
 * this inside their own best-effort wrapper, and a signature webhook must
 * still return 200 even when this gate's own writes fail.
 */
export async function evaluateEnvelopeExecution(
  supabase: AnySupabase,
  input: EvaluateEnvelopeExecutionInput,
): Promise<EvaluateEnvelopeExecutionResult> {
  const envelopeId = input.externalEnvelopeId ?? null
  let transactionId = input.transactionId ?? null
  let listingId = input.listingId ?? null
  let matchedOfferId: string | null = null
  let matchedAgreementId: string | null = null

  // ── 0. A PROPOSED ADDENDUM'S ENVELOPE (wave 152, lane 152F). Its completion is decided by reading the provider's own signer list
  //       (a partial envelope is never executed), its signed copy is hashed and pinned, and the executed version is recorded through
  //       the ONE contract recorder — lib/esign/addendum-signature-request.ts. None of the offer / listing ready-writes apply.
  if (envelopeId) {
    const { isAddendumEnvelope, syncAddendumSignatureRequest } = await import("@/lib/esign/addendum-signature-request")
    if (await isAddendumEnvelope(supabase, input.brokerageId, envelopeId)) {
      const s = await syncAddendumSignatureRequest(supabase, { brokerageId: input.brokerageId, envelopeId, source: "webhook" })
      if (!s.ok) console.error(`[esign-execution-loop] addendum envelope ${envelopeId}: ${s.reason}`)
      return { ...NOT_FOUND, evaluated: true, fullyExecuted: s.ok && s.executed, readyWritesApplied: s.ok && !s.noop }
    }
  }

  // ── 1. Resolve parents from the envelope id when the caller didn't already
  //       know them (the webhook case — the sweep always passes them). ──────
  if (envelopeId) {
    if (!transactionId) {
      const { data: offerByEnvelope } = await supabase
        .from("offers")
        .select("id, transaction_id")
        .eq("provider_envelope_id", envelopeId)
        .maybeSingle()
      if (offerByEnvelope) {
        matchedOfferId = (offerByEnvelope as any).id ?? null
        transactionId = (offerByEnvelope as any).transaction_id ?? transactionId
      }
      if (!transactionId) {
        const { data: txnByEnvelope } = await supabase
          .from("transactions")
          .select("id")
          .eq("brokerage_id", input.brokerageId)
          .eq("external_provider_transaction_id", envelopeId)
          .maybeSingle()
        transactionId = (txnByEnvelope as any)?.id ?? null
      }
    }
    if (!listingId) {
      const { data: agreementByEnvelope } = await supabase
        .from("listing_agreements")
        .select("id, listing_id")
        .eq("provider_ref", envelopeId)
        .maybeSingle()
      if (agreementByEnvelope) {
        matchedAgreementId = (agreementByEnvelope as any).id ?? null
        listingId = (agreementByEnvelope as any).listing_id ?? listingId
      }
      if (!listingId) {
        const { data: listingByEnvelope } = await supabase
          .from("listings")
          .select("id")
          .eq("brokerage_id", input.brokerageId)
          .eq("external_provider_transaction_id", envelopeId)
          .maybeSingle()
        listingId = (listingByEnvelope as any)?.id ?? null
      }
    }
  }

  if (!envelopeId && !transactionId && !listingId) {
    // Nothing to scope the read by at all — refuse rather than guess.
    return NOT_FOUND
  }

  // ── 2. Read every tracked document for this loop from BOTH sources. ──────
  const clientDocFilters: string[] = []
  if (envelopeId) clientDocFilters.push(`dotloop_loop_id.eq.${envelopeId}`)
  if (transactionId) clientDocFilters.push(`transaction_id.eq.${transactionId}`)
  if (listingId) clientDocFilters.push(`listing_id.eq.${listingId}`)

  const [clientDocsRes, txnDocsRes] = await Promise.all([
    clientDocFilters.length > 0
      ? supabase
          .from("client_documents")
          .select("id, document_name, status, transaction_id")
          .eq("brokerage_id", input.brokerageId)
          .or(clientDocFilters.join(","))
      : Promise.resolve({ data: [], error: null } as any),
    transactionId || listingId
      ? supabase
          .from("transaction_documents")
          .select("id, doc_label, status, signature_status")
          .eq("brokerage_id", input.brokerageId)
          .eq("provider_source", input.providerSource)
          .or(
            [transactionId ? `transaction_id.eq.${transactionId}` : null, listingId ? `listing_id.eq.${listingId}` : null]
              .filter(Boolean)
              .join(","),
          )
      : Promise.resolve({ data: [], error: null } as any),
  ])

  if (clientDocsRes.error) {
    // Fail closed (§4): a read that could not run must never be read as
    // "nothing outstanding" — refuse rather than fabricate a clean verdict.
    console.error(`[esign-execution-loop] client_documents read refused for envelope ${envelopeId ?? "?"}: ${clientDocsRes.error.message}`)
    return NOT_FOUND
  }
  if (txnDocsRes.error) {
    console.error(`[esign-execution-loop] transaction_documents read refused for envelope ${envelopeId ?? "?"}: ${txnDocsRes.error.message}`)
    return NOT_FOUND
  }

  // Every row tracked under a loop/envelope or a synced transaction/listing
  // packet was, by construction, sent for a signature — so it carries at
  // least one anchor. anchorCount is 1 per tracked document (coarse but
  // honest — the finer per-tag count is the still-open thread esign-anchor-
  // eval.ts's own header names; this closes the coarser, still-real loop).
  const forms: FormAnchorStatus[] = [
    ...((clientDocsRes.data ?? []) as any[]).map((d) => ({
      formKey: (d.document_name as string | null) ?? (d.id as string),
      anchorCount: 1,
      signed: d.status === "signed",
    })),
    ...((txnDocsRes.data ?? []) as any[]).map((d) => ({
      formKey: (d.doc_label as string | null) ?? (d.id as string),
      anchorCount: 1,
      signed: d.status === "signed" || d.signature_status?.is_signed === true,
    })),
  ]

  if (forms.length === 0) {
    // Nothing tracked yet for this loop — e.g. the first sync hasn't landed.
    // Not an incomplete loop; there is no loop to be incomplete.
    return { ...NOT_FOUND, transactionId, listingId, matchedOfferId, matchedAgreementId }
  }

  const execResult = evalAnchorExecution(forms)
  const fullyExecuted = execResult.allExecuted

  let readyWritesApplied = false
  let signalPublished = false

  if (fullyExecuted) {
    readyWritesApplied = await applyReadyWrites(supabase, {
      brokerageId: input.brokerageId,
      providerSource: input.providerSource,
      envelopeId,
      transactionId,
      listingId,
      matchedOfferId,
      matchedAgreementId,
    })
  } else if (transactionId || listingId) {
    // Signal deal_coordinator rather than leaving the partial loop silent —
    // best-effort, must never fail the caller (a webhook must still 200).
    try {
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      const entityType = transactionId ? "transaction" : "listing"
      const entityId = transactionId ?? (listingId as string)
      const res = await publishManagerSignal(
        {
          brokerageId: input.brokerageId,
          fromManager: "compliance_officer",
          toManager: "deal_coordinator",
          signalType: "esign_loop_partially_signed",
          message: `${input.providerSource} loop ${envelopeId ?? entityId}: ${execResult.incomplete.length} form(s) still unsigned — ${execResult.reasons.join("; ")}`,
          entityType,
          entityId,
          payload: { envelopeId, provider: input.providerSource, incomplete: execResult.incomplete },
        },
        supabase as any,
      )
      signalPublished = res.ok
    } catch (err) {
      console.error("[esign-execution-loop] partial-loop signal to deal_coordinator failed (non-blocking):", err)
    }
  }

  return {
    evaluated: true,
    fullyExecuted,
    execResult,
    transactionId,
    listingId,
    matchedOfferId,
    matchedAgreementId,
    readyWritesApplied,
    signalPublished,
  }
}

/**
 * The three ready-writes, fired ONLY once evaluateEnvelopeExecution has
 * proven every tracked document in the loop is signed. Byte-for-byte the
 * same three writes app/api/webhooks/dotloop/route.ts used to make inline —
 * generalized off the envelope id instead of Dotloop's loop_id, and matched
 * on `offers.provider_envelope_id` (the canonical envelope reference every
 * provider's submit-for-signature path stamps — app/actions/buyer-offer/
 * submit-for-signature.ts:396's own comment: "not on esign_provider — that's
 * the platform name") rather than the dead `offers.esign_provider = loop_id`
 * comparison the inline block used (esign_provider is CHECK-constrained to
 * provider NAMES — scripts/check-vocabularies.ts — so that comparison could
 * never match a real loop id; this is the fix, not a behavior change anyone
 * depended on).
 */
async function applyReadyWrites(
  supabase: AnySupabase,
  ctx: {
    brokerageId: string
    providerSource: string
    envelopeId: string | null
    transactionId: string | null
    listingId: string | null
    matchedOfferId: string | null
    matchedAgreementId: string | null
  },
): Promise<boolean> {
  const now = new Date().toISOString()
  let wroteSomething = false

  // ── Esign completion: offers ────────────────────────────────────────────
  const offerSelect = "id, contact_id, brokerage_id, transaction_id, buyer_signed_at, seller_signed_at, fully_signed_contract_received_at, esign_status"
  const offerLookup = ctx.matchedOfferId
    ? supabase.from("offers").select(offerSelect).eq("id", ctx.matchedOfferId).maybeSingle()
    : ctx.envelopeId
      ? supabase.from("offers").select(offerSelect).eq("provider_envelope_id", ctx.envelopeId).maybeSingle()
      : ctx.transactionId
        ? supabase.from("offers").select(offerSelect).eq("transaction_id", ctx.transactionId).maybeSingle()
        : Promise.resolve({ data: null } as any)
  const { data: matchedOffer } = await offerLookup

  if (matchedOffer && !isAtOrPastAllSigned((matchedOffer as any).esign_status)
    && !(await (await import("@/lib/esign-webhooks/finalize-packet")).heldLateSignature(supabase as any, (matchedOffer as any).id, ctx.providerSource, ctx.envelopeId ?? null))) {
    wroteSomething = true
    const { error: offerStampError } = await supabase
      .from("offers")
      .update({
        esign_status:                      "fully_signed",
        esign_completed_at:                now,
        buyer_signed_at:                   (matchedOffer as any).buyer_signed_at ?? now,
        seller_signed_at:                  (matchedOffer as any).seller_signed_at ?? now,
        fully_signed_contract_received_at: (matchedOffer as any).fully_signed_contract_received_at ?? now,
      })
      .eq("id", (matchedOffer as any).id)
    if (offerStampError) console.error(`[esign-execution-loop] offer ${(matchedOffer as any).id} fully-signed stamp refused: ${offerStampError.message}`)

    // offers.contact_id is a CONTACTS id: payload.contact_id, never actor_user_id (§3).
    const offerEvt = await recordLifecycleEvent(supabase, (matchedOffer as any).brokerage_id ?? "", {
      event_type: OFFER_AUDIT_EVENT.ESIGN_COMPLETED,
      payload:    { offerId: (matchedOffer as any).id, envelopeId: ctx.envelopeId, provider: ctx.providerSource, contact_id: (matchedOffer as any).contact_id ?? undefined },
      source:     "webhook",
      dedupe_key: `offer-esign-complete-${(matchedOffer as any).id}`,
    })
    if (!offerEvt.ok) console.error(`[esign-execution-loop] offer ${(matchedOffer as any).id} ESIGN_COMPLETED event not recorded: ${offerEvt.error}`)

    if (!offerStampError && (matchedOffer as any).brokerage_id) {
      // THE ALL-SIGNED HOP (owner: "signing complete → … notify agent + responsible compliance → auto-submit
      // the packet to compliance"): the bell + evidence for the stamp just written, deduped per (offer,
      // state) so a redelivery rings nothing; then the compliance loop, which records its own hops.
      const hop = await recordEsignPacketHop(supabase, {
        brokerageId: (matchedOffer as any).brokerage_id as string,
        record: { table: "offers", id: (matchedOffer as any).id as string },
        state: "fully_signed", source: "webhook", provider: ctx.providerSource, envelopeId: ctx.envelopeId,
      })
      if (!hop.ok) console.error(`[esign-execution-loop] offer ${(matchedOffer as any).id} all-signed hop not recorded: ${hop.reason}`)
      try {
        const { runOfferComplianceLoop } = await import("@/lib/transactions/offer-compliance-loop")
        await runOfferComplianceLoop(supabase as any, {
          brokerageId: (matchedOffer as any).brokerage_id as string,
          offerId:     (matchedOffer as any).id as string,
          trigger:     "agreement_executed",
          actorUserId: null,
        })
      } catch (err) {
        console.error("[esign-execution-loop] offer compliance loop failed (non-fatal):", (err as Error).message)
      }
    }
  }

  // ── Esign completion: listing_agreements ────────────────────────────────
  const agreementSelect = "id, listing_id, esign_status, agent_signed_at, seller_signed_at"
  const agreementLookup = ctx.matchedAgreementId
    ? supabase.from("listing_agreements").select(agreementSelect).eq("id", ctx.matchedAgreementId).maybeSingle()
    : ctx.envelopeId
      ? supabase.from("listing_agreements").select(agreementSelect).eq("provider_ref", ctx.envelopeId).maybeSingle()
      : ctx.listingId
        ? supabase.from("listing_agreements").select(agreementSelect).eq("listing_id", ctx.listingId).maybeSingle()
        : Promise.resolve({ data: null } as any)
  const { data: matchedAgreement } = await agreementLookup

  // "Not yet processed" is asked on the LADDER, exactly as the offer branch above does: a redelivery that finds the
  // packet at all-signed or in compliance writes nothing and runs nothing twice (wave 143, lane 143A — this guard used
  // to read `fully_executed_at`, the very stamp that now lands only after compliance approval).
  if (matchedAgreement && !isAtOrPastAllSigned((matchedAgreement as any).esign_status)) {
    wroteSomething = true
    // PROVIDER COMPLETION = ALL SIGNED, NEVER FULLY EXECUTED (wave 143, lane 143A — closes 142K finding 5): the
    // provider says every party signed, so the two signature instants are stamped where they were empty (the
    // compliance review's gate reads them as the signature evidence); `fully_executed_at` is the stamp of the ladder's
    // `fully_executed` hop, written by the listing compliance loop after compliance approval and by nothing else.
    const { error: agreementExecutedErr } = await supabase
      .from("listing_agreements")
      .update({
        esign_status: "fully_signed",
        agent_signed_at: (matchedAgreement as any).agent_signed_at ?? now,
        seller_signed_at: (matchedAgreement as any).seller_signed_at ?? now,
      })
      .eq("id", (matchedAgreement as any).id)
    if (agreementExecutedErr) console.error(`[esign-execution-loop] listing agreement NOT marked all-signed: ${agreementExecutedErr.message}`)

    const { data: listingRow } = await supabase
      .from("listings")
      .select("lifecycle_stage, brokerage_id")
      .eq("id", (matchedAgreement as any).listing_id)
      .maybeSingle()

    if (!agreementExecutedErr && (listingRow as any)?.brokerage_id) {
      // THE ALL-SIGNED HOP for the listing agreement — bell + evidence, deduped (wave 142, lane 142B).
      const hop = await recordEsignPacketHop(supabase, {
        brokerageId: (listingRow as any).brokerage_id as string,
        record: { table: "listing_agreements", id: (matchedAgreement as any).id as string },
        state: "fully_signed", source: "webhook", provider: ctx.providerSource, envelopeId: ctx.envelopeId,
      })
      if (!hop.ok) console.error(`[esign-execution-loop] listing agreement ${(matchedAgreement as any).id} all-signed hop not recorded: ${hop.reason}`)
    }

    if ((listingRow as any)?.brokerage_id && (listingRow as any).lifecycle_stage === "LISTING_AGREEMENT_INITIATED") {
      await transitionLifecycle({
        brokerageId: (listingRow as any).brokerage_id,
        entityType:  "listing_stage_machine",
        entityId:    (matchedAgreement as any).listing_id,
        fromState:   (listingRow as any).lifecycle_stage,
        toState:     "LISTING_AGREEMENT_SIGNED",
        actorUserId: null,
        eventType:   "listing_agreement_signed",
        metadata:    { agreementId: (matchedAgreement as any).id, envelopeId: ctx.envelopeId, provider: ctx.providerSource, source: "esign-execution-loop" },
      }, supabase)

      await bestEffort(supabase
        .from("listings")
        .update({ stage_entered_at: now })
        .eq("id", (matchedAgreement as any).listing_id), "stage clock stamp; the stage itself was set by the kernel transition above")

      try {
        const { runListingComplianceLoop } = await import("@/lib/listings/listing-compliance-loop")
        await runListingComplianceLoop(supabase as any, {
          brokerageId: (listingRow as any).brokerage_id, listingId: (matchedAgreement as any).listing_id, trigger: "agreement_executed", actorUserId: null,
        })
      } catch (err: any) {
        console.error("[esign-execution-loop] listing compliance loop failed (non-fatal):", err?.message ?? err)
      }
    }
  }

  // ── Esign completion: voice-cockpit staged artifacts ────────────────────
  // The shared helper handles the documents + buyer_broker_agreements flip
  // and kernel event emission; every provider converges on it here rather
  // than each webhook calling it unconditionally on its own envelope-
  // completed event (which is what let a not-yet-fully-tracked transaction's
  // packet finalize early for DocuSign/SkySlope/Authentisign before this
  // gate existed).
  const finalizeId = ctx.envelopeId
  if (finalizeId) {
    try {
      const { finalizeVoiceCockpitPacket } = await import("@/lib/esign-webhooks/finalize-packet")
      await finalizeVoiceCockpitPacket(supabase as any, finalizeId, ctx.providerSource as any)
      wroteSomething = true
    } catch (err) {
      console.error("[esign-execution-loop] finalizeVoiceCockpitPacket failed (non-fatal):", err)
    }
  }

  return wroteSomething
}

export interface EnvelopeTerminalStateResult {
  brokerageId: string | null
  /** The packet records the provider's outcome landed on. */
  offers: number
  agreements: number
  /** Proposed-addendum signature requests the outcome landed on (wave 152, lane 152F). */
  addenda: number
  /** Every refusal, by name — never silence (a record at fully_executed is never regressed; a tenant that cannot be resolved records nothing). */
  refused: string[]
}

/**
 * THE PROVIDER'S TERMINAL OUTCOME (wave 142, lane 142B; owner: "notifications at every hop … failed/
 * declined/expired"). The four webhooks used to `ignore` a declined / voided / expired envelope —
 * the agent learned of it from the provider's email, or never. The outcome is recorded on the matched
 * offer (provider_envelope_id) and listing agreement (provider_ref) through the ONE writer: the ladder
 * refuses it over a fully executed packet, dedupes a redelivery, leaves the evidence row and rings the
 * agent's bell (high priority). Tenant = the envelope's resolved brokerage (resolveEnvelopeBrokerageId —
 * ambiguous across tenants ⇒ refused, nothing written). Never throws into a webhook.
 */
export async function recordEnvelopeTerminalState(
  supabase: AnySupabase,
  input: { provider: string; envelopeId: string; state: EsignTerminalFailureState; reason?: string | null },
): Promise<EnvelopeTerminalStateResult> {
  const out: EnvelopeTerminalStateResult = { brokerageId: null, offers: 0, agreements: 0, addenda: 0, refused: [] }
  const brokerageId = await resolveEnvelopeBrokerageId(supabase, input.envelopeId)
  if (!brokerageId) { out.refused.push(`envelope ${input.envelopeId}: no single tenant resolves it — nothing recorded`); return out }
  out.brokerageId = brokerageId
  const detail = input.reason ? `Provider said: ${input.reason}` : null

  const { data: offers, error: offersErr } = await supabase
    .from("offers").select("id").eq("brokerage_id", brokerageId).eq("provider_envelope_id", input.envelopeId)
  if (offersErr) out.refused.push(`offers read refused: ${offersErr.message}`)
  for (const o of (offers ?? []) as Array<{ id: string }>) {
    const r = await advanceEsignPacketState(supabase, { brokerageId, record: { table: "offers", id: o.id }, to: input.state, source: "webhook", provider: input.provider, envelopeId: input.envelopeId, detail })
    if (r.ok) { if (!r.noop) out.offers++ } else out.refused.push(`offer ${o.id}: ${r.reason}`)
  }

  const { data: agreements, error: agreementsErr } = await supabase
    .from("listing_agreements").select("id").eq("brokerage_id", brokerageId).eq("provider_ref", input.envelopeId)
  if (agreementsErr) out.refused.push(`listing_agreements read refused: ${agreementsErr.message}`)
  for (const a of (agreements ?? []) as Array<{ id: string }>) {
    const r = await advanceEsignPacketState(supabase, { brokerageId, record: { table: "listing_agreements", id: a.id }, to: input.state, source: "webhook", provider: input.provider, envelopeId: input.envelopeId, detail })
    if (r.ok) { if (!r.noop) out.agreements++ } else out.refused.push(`listing agreement ${a.id}: ${r.reason}`)
  }

  // A proposed addendum's request (wave 152, lane 152F) — the same outcome, through its own ladder (voided → cancelled).
  const { applyAddendumProviderEvent } = await import("@/lib/esign/addendum-signature-request")
  const addendum = await applyAddendumProviderEvent(supabase, { brokerageId, envelopeId: input.envelopeId, provider: input.provider, event: input.state, status: input.reason ?? null })
  if (addendum.changed) out.addenda++
  if (addendum.refused) out.refused.push(`addendum request: ${addendum.refused}`)
  for (const line of out.refused) console.error(`[esign-execution-loop] terminal ${input.state} via ${input.provider}: ${line}`)
  return out
}

/**
 * THE PROGRESS EVENTS a webhook used to ignore — delivered, viewed, undeliverable (wave 152, lane 152F). They move only a proposed
 * addendum's signature request (stamped on its evidence; a bounce fails it so the sender corrects the address); an offer or a listing
 * agreement is untouched, exactly as before. Tenant = the envelope's resolved brokerage (ambiguous ⇒ nothing). Never throws.
 */
export async function recordEnvelopeProgress(
  supabase: AnySupabase,
  input: { provider: string; envelopeId: string; event: string | null; status: string | null },
): Promise<{ matched: boolean; changed: boolean; to: string | null }> {
  try {
    const brokerageId = await resolveEnvelopeBrokerageId(supabase, input.envelopeId)
    if (!brokerageId) return { matched: false, changed: false, to: null }
    const { applyAddendumProviderEvent } = await import("@/lib/esign/addendum-signature-request")
    const r = await applyAddendumProviderEvent(supabase, { brokerageId, envelopeId: input.envelopeId, provider: input.provider, event: input.event, status: input.status })
    if (r.refused) console.error(`[esign-execution-loop] progress ${input.event ?? input.status} via ${input.provider}: ${r.refused}`)
    return { matched: r.matched, changed: r.changed, to: r.to }
  } catch (err) {
    console.error("[esign-execution-loop] progress event failed (non-fatal):", (err as Error)?.message ?? err)
    return { matched: false, changed: false, to: null }
  }
}
