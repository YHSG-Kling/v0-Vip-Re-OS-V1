/**
 * lib/esign-webhooks/download-signed-package.ts
 *
 * Pull every signed document from the e-sign provider after the envelope
 * completes, store each one in our `documents` table (with its storage URL),
 * fire the universal classifier, and link to the right transaction / offer /
 * contact / listing.
 *
 * Used by the webhook finalizer (lib/esign-webhooks/finalize-packet.ts) so
 * the agent ends up with the executed contract + every signed addendum +
 * counter PDF organized in the deal file, not stuck in the provider.
 *
 * The provider client's syncDocuments() method (added in
 * lib/integrations/providers/transaction-provider.interface.ts) returns
 * ProviderDocument[] with name + isSigned + url. We feed each through
 * uploadDocument so the scanner classifies them (signed_contract,
 * counter_offer, addendum, disclosure, etc.).
 */

import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { retainProviderDocument } from "./retain-provider-document"

export interface DownloadParams {
  envelopeId:     string
  /** offers row already matched by the finalizer (we get the brokerage_id + linked entities from it). */
  matchedOffer: {
    /** null for an envelope that belongs to a listing agreement / staged document rather than an offer. */
    id:             string | null
    brokerage_id:   string
    contact_id:     string | null
    agent_id:       string | null
    transaction_id: string | null
    listing_id?:    string | null
  }
  provider:        "dotloop" | "docusign" | "skyslope" | "authentisign"
}

export interface DownloadResult {
  /** the failure was a file's own (already raised as its exception) */
  documentFailed?: boolean
  success:           boolean
  documents_synced:  number
  documents_stored:  number
  error?:            string
}

/**
 * Resolve the brokerage's configured provider client (using the same cascade
 * the dispatch path uses), call syncDocuments(envelopeId), and stream each
 * signed file into the deal file via uploadDocument (which fires the
 * classifier).
 */
export async function downloadSignedPackage(
  supabase: SupabaseClient,
  params: DownloadParams,
): Promise<DownloadResult> {
  const { envelopeId, matchedOffer, provider } = params

  try {
    // Resolve provider client (re-uses the dispatch-time cascade). We need
    // a users.id-style actor for the resolver; the offer's agent (agents.id)
    // gives us a brokerage-scoped client, which is what we need anyway —
    // the envelope was dispatched against THIS brokerage's credentials.
    const { resolveESignProviderForActor } = await import("@/lib/integrations/resolve-esign-provider")

    let resolved: any
    try {
      // Map agents.id → users.id for the actor scope when known
      let actorUserId: string | undefined = undefined
      if (matchedOffer.agent_id) {
        const { data: agentRow } = await supabase
          .from("agents")
          .select("user_id")
          .eq("id", matchedOffer.agent_id)
          .maybeSingle()
        actorUserId = (agentRow?.user_id as string | undefined) ?? undefined
      }
      // Lane 89A: the resolver no longer iterates "whatever is connected" — it resolves the
      // tenant's SELECTION or the DocuSign default. The webhook knows which vendor SENT this
      // envelope, so that vendor is named explicitly: the sync must reach the account that holds
      // the envelope even if the tenant has since selected another e-sign provider.
      resolved = await resolveESignProviderForActor({
        brokerageId: matchedOffer.brokerage_id,
        userId:      actorUserId,
        provider,
      })
    } catch (err: any) {
      return { success: false, documents_synced: 0, documents_stored: 0, error: err?.message ?? "provider unresolved" }
    }

    // The resolved client is the webhook's vendor by construction (provider hint above); a
    // mismatch would mean the hint was ignored — loud, never silent.
    if (resolved.providerName && resolved.providerName !== provider) {
      console.error(`[download-signed-package] webhook=${provider} resolved=${resolved.providerName} — the provider hint was not honored`)
    }

    const syncResult = await resolved.provider.syncDocuments({
      externalTransactionId: envelopeId,
      contactId:             matchedOffer.contact_id ?? "",
      transactionId:         matchedOffer.transaction_id ?? undefined,
    })
    if (!syncResult.success) {
      return { success: false, documents_synced: 0, documents_stored: 0, error: syncResult.error ?? "syncDocuments failed" }
    }

    const docs = syncResult.documents ?? []
    if (docs.length === 0) {
      return { success: true, documents_synced: 0, documents_stored: 0 }
    }

    const { uploadDocument } = await import("@/lib/documents/upload-document")
    let stored = 0
    const failures: string[] = []
    for (const d of docs) {
      // Hint document_type so the classifier has a starting point. Signed
      // copies → 'signed_contract'; the scanner refines to counter_offer /
      // addendum / disclosure / etc. based on content.
      const hintType = d.isSigned ? "signed_contract" : "uploaded_document"
      if (d.download) {
        const kept = await retainProviderDocument(supabase, {
          brokerageId:   matchedOffer.brokerage_id,
          envelopeId,
          provider,
          doc:           d,
          documentType:  d.externalDocumentId === "certificate" ? "certificate_of_completion" : hintType,
          contactId:     matchedOffer.contact_id,
          offerId:       matchedOffer.id,
          listingId:     matchedOffer.listing_id,
          transactionId: matchedOffer.transaction_id,
        })
        if (!kept.ok) failures.push(`${d.externalDocumentId}: ${kept.error}`)
        else if (!kept.duplicate) stored++
        continue
      }
      if (!d.url) continue // a listed document with no file of its own (DocuSign's per-document rows)
      const r = await uploadDocument({
        brokerageId:   matchedOffer.brokerage_id,
        storageUrl:    d.url,
        fileName:      d.documentName ?? `Document ${d.externalDocumentId}`,
        documentType:  hintType,
        contactId:     matchedOffer.contact_id,
        offerId:       matchedOffer.id,
        transactionId: matchedOffer.transaction_id,
        metadata: {
          envelope_id:        envelopeId,
          provider,
          external_document_id: d.externalDocumentId,
          folder_name:        d.folderName,
          provider_uploaded_at: d.uploadedAt,
          provider_last_modified: d.lastModified,
          is_signed:          !!d.isSigned,
          signers:            d.signers ?? null,
        },
      })
      if (r.success) stored++
    }

    if (failures.length > 0) {
      console.error(`[download-signed-package] envelope ${envelopeId}: ${failures.join("; ")}`)
      return { success: false, documentFailed: true, documents_synced: docs.length, documents_stored: stored, error: failures.join("; ") }
    }
    return { success: true, documents_synced: docs.length, documents_stored: stored }
  } catch (err: any) {
    console.error("[download-signed-package] failed:", err?.message ?? err)
    return { success: false, documents_synced: 0, documents_stored: 0, error: err?.message ?? "unknown" }
  }
}

/**
 * A COMPLETED ENVELOPE IS KEPT WHATEVER IT BELONGS TO. The webhook calls this on completion: the offer-only finalizer returns
 * early once the loop has stamped the offer fully signed, and listing / staged-document envelopes never reached it at all.
 * A proposed addendum is excluded — its own sync retains its copy. Replays are no-ops (retain-provider-document).
 */
export async function retainSignedEnvelope(
  supabase: SupabaseClient,
  input: { brokerageId: string; envelopeId: string; provider: DownloadParams["provider"] },
): Promise<DownloadResult> {
  const r = await keepSignedEnvelope(supabase, input).catch((e): DownloadResult => ({ success: false, documents_synced: 0, documents_stored: 0, error: e instanceof Error ? e.message : String(e) }))
  // A file that failed already raised its own item (retainProviderDocument). A failure before any file was reached (lookup,
  // provider refusal) is raised against the signed copy. Nothing here ever closes one: only keeping that document does.
  if (!r.success && !r.documentFailed) {
    const { recordRetentionOutcome } = await import("@/lib/esign-webhooks/retain-provider-document")
    await recordRetentionOutcome(supabase, { brokerageId: input.brokerageId, envelopeId: input.envelopeId, externalDocumentId: "combined", error: r.error ?? "unknown" })
  }
  return r
}

async function keepSignedEnvelope(
  supabase: SupabaseClient,
  input: { brokerageId: string; envelopeId: string; provider: DownloadParams["provider"] },
): Promise<DownloadResult> {
  const { brokerageId, envelopeId } = input
  const none = (error?: string): DownloadResult => ({ success: !error, documents_synced: 0, documents_stored: 0, ...(error ? { error } : {}) })
  const { isAddendumEnvelope } = await import("@/lib/esign/addendum-signature-request")
  if (await isAddendumEnvelope(supabase as never, brokerageId, envelopeId)) return none()
  const [offer, agreement, staged] = await Promise.all([
    supabase.from("offers").select("id, contact_id, agent_id, transaction_id").eq("brokerage_id", brokerageId).eq("provider_envelope_id", envelopeId).limit(1),
    supabase.from("listing_agreements").select("id, listing_id").eq("brokerage_id", brokerageId).eq("provider_ref", envelopeId).limit(1),
    supabase.from("documents").select("contact_id, listing_id, transaction_id").eq("brokerage_id", brokerageId).eq("metadata->>signature_request_id", envelopeId).limit(1),
  ])
  const refused = offer.error ?? agreement.error ?? staged.error
  if (refused) return none(`the envelope's record could not be read: ${refused.message}`)
  const o = (offer.data?.[0] ?? null) as any, a = (agreement.data?.[0] ?? null) as any, d = (staged.data?.[0] ?? null) as any
  if (!o && !a && !d) return none() // nothing of ours — the ingress-continuity dead letter owns it
  return downloadSignedPackage(supabase, {
    envelopeId, provider: input.provider,
    matchedOffer: {
      id: o?.id ?? null, brokerage_id: brokerageId, agent_id: o?.agent_id ?? null,
      contact_id: o?.contact_id ?? d?.contact_id ?? null,
      transaction_id: o?.transaction_id ?? d?.transaction_id ?? null,
      listing_id: a?.listing_id ?? d?.listing_id ?? null,
    },
  })
}
