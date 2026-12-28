/**
 * lib/esign-webhooks/retain-provider-document.ts — KEEP the provider's signed file (wave 160, lane F4).
 *
 * A file the provider serves only to an authenticated client (ProviderDocument.download) is fetched once and kept on the
 * existing document path: the private `documents` bucket → issueBucketObjectUrl (a `docref://` reference) → uploadDocument.
 * ONE COPY PER (tenant, envelope, provider document): the row id and the object path are derived from those three, so a
 * duplicate or out-of-order completion callback finds the row, and two racing ones collide on the primary key.
 */

import "server-only"
import { createHash } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { ProviderDocument } from "@/lib/integrations/providers/transaction-provider.interface"

/** PURE — the documents.id of the retained copy (uuid-shaped digest). */
export function providerDocumentId(brokerageId: string, envelopeId: string, externalDocumentId: string): string {
  const h = createHash("sha256").update(`esign|${brokerageId}|${envelopeId}|${externalDocumentId}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export async function retainProviderDocument(
  svc: SupabaseClient<any, any, any>,
  input: {
    brokerageId: string
    envelopeId: string
    provider: string
    doc: ProviderDocument
    documentType: string
    contactId?: string | null
    offerId?: string | null
    listingId?: string | null
    transactionId?: string | null
    metadata?: Record<string, unknown>
  },
): Promise<{ ok: true; documentId: string; storageRef: string; duplicate: boolean } | { ok: false; error: string }> {
  const { doc, brokerageId, envelopeId } = input
  if (!doc.download) return { ok: false, error: "the provider document carries no authenticated download" }
  const documentId = providerDocumentId(brokerageId, envelopeId, doc.externalDocumentId)
  const existing = async () => svc.from("documents").select("id, storage_url").eq("id", documentId).eq("brokerage_id", brokerageId).maybeSingle()
  const prior = await existing()
  if (prior.error) return { ok: false, error: `documents could not be read: ${prior.error.message}` }
  if (prior.data) return { ok: true, documentId, storageRef: (prior.data as any).storage_url, duplicate: true }

  const got = await doc.download()
  if (!got.ok) return { ok: false, error: got.error }
  // An error page or an empty body is never filed as a signed document.
  if (Buffer.from(got.bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") return { ok: false, error: `the provider's ${doc.externalDocumentId} file is not a PDF` }

  const safe = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, "_")
  const path = `${brokerageId}/${input.contactId ?? "anon"}/esign/${safe(envelopeId)}/${safe(doc.externalDocumentId)}.pdf`
  const { error: upErr } = await svc.storage.from("documents").upload(path, got.bytes as never, { contentType: "application/pdf", upsert: true })
  if (upErr) return { ok: false, error: `the signed copy could not be stored: ${upErr.message}` }
  const { issueBucketObjectUrl } = await import("@/lib/storage/document-buckets")
  const issued = await issueBucketObjectUrl(svc as never, { bucket: "documents", objectPath: path })
  if (!issued.ok) return { ok: false, error: issued.reason }

  const { uploadDocument } = await import("@/lib/documents/upload-document")
  const r = await uploadDocument({
    documentId, brokerageId, storageUrl: issued.url, fileName: doc.documentName, documentType: input.documentType,
    contactId: input.contactId, offerId: input.offerId, listingId: input.listingId, transactionId: input.transactionId,
    metadata: {
      ...(input.metadata ?? {}),
      envelope_id: envelopeId, provider: input.provider, external_document_id: doc.externalDocumentId,
      storage_path: path, sha256: createHash("sha256").update(got.bytes).digest("hex"), is_signed: doc.isSigned,
    },
  })
  if (r.success) return { ok: true, documentId, storageRef: issued.url, duplicate: false }
  const raced = await existing()
  if (raced.data) return { ok: true, documentId, storageRef: (raced.data as any).storage_url, duplicate: true }
  return { ok: false, error: r.error ?? "the signed copy could not be filed" }
}
