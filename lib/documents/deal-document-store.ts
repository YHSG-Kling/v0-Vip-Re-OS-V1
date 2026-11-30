/**
 * lib/documents/deal-document-store.ts — THE ONE WRITER for a document a seat uploads onto a deal (wave 157, lane 157O.1).
 *
 * Extracted from app/api/offers/[offerId]/upload-document/route.ts, which still calls it, so the offer card and the deal page's
 * addendum upload (app/api/transactions/[transactionId]/upload-document/route.ts) store a file the SAME way: the private
 * `documents` bucket, the path `<brokerage>/<contact|anon>/<epoch>_<safe name>` built HERE from server-side facts (never from the
 * request), a link issued by the ONE issuer (issueBucketObjectUrl — fail closed: if it cannot be signed the object is removed or
 * recorded as an orphan and the upload is refused, never downgraded to public), then the universal uploader (uploadDocument — the
 * scanner fires async). The CALLER is the boundary: it resolves the session and the tenant, authorizes the seat and runs the size
 * gate (checkUpload) before the bytes are read; this module never takes a bucket or a path from its input.
 */

import type { SupabaseClient } from "@supabase/supabase-js"

/** The one bucket a deal document lands in. Not an input. */
export const DEAL_DOCUMENT_BUCKET = "documents" as const

/** PURE — the storage path, from server-side facts only (the tenant, the deal's contact, the clock, a sanitised file name). */
export function dealDocumentPath(input: { brokerageId: string; contactId: string | null; fileName: string; now: number }): string {
  const safe = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")
  return `${input.brokerageId}/${input.contactId ?? "anon"}/${input.now}_${safe}`
}

export async function storeDealDocument(
  svc: SupabaseClient<any, any, any>,
  input: {
    brokerageId: string
    contactId: string | null
    offerId?: string | null
    transactionId?: string | null
    file: { name: string; type: string; bytes: Uint8Array }
    documentType: string
    uploadedBy: string
    /** The orphan-ledger reason if the link cannot be issued (each door keeps its own). */
    orphanReason: string
  },
): Promise<{ ok: true; documentId: string } | { ok: false; status: number; error: string }> {
  const path = dealDocumentPath({ brokerageId: input.brokerageId, contactId: input.contactId, fileName: input.file.name, now: Date.now() })
  const { data: upRes, error: upErr } = await svc.storage
    .from(DEAL_DOCUMENT_BUCKET)
    .upload(path, Buffer.from(input.file.bytes), { contentType: input.file.type || "application/octet-stream", upsert: false })
  if (upErr || !upRes) return { ok: false, status: 500, error: `Storage upload failed: ${upErr?.message}` }

  const { issueBucketObjectUrl } = await import("@/lib/storage/document-buckets")
  const issued = await issueBucketObjectUrl(svc as never, { bucket: DEAL_DOCUMENT_BUCKET, objectPath: upRes.path })
  if (!issued.ok) {
    const { removeOrRecordOrphan } = await import("@/lib/storage/put-and-sign")
    await removeOrRecordOrphan(svc as never, { bucket: DEAL_DOCUMENT_BUCKET, objectPath: upRes.path, reason: input.orphanReason, detail: issued.reason, brokerageId: input.brokerageId })
    return { ok: false, status: 502, error: issued.reason }
  }

  const { uploadDocument } = await import("@/lib/documents/upload-document")
  const r = await uploadDocument({
    brokerageId: input.brokerageId,
    storageUrl: issued.url,
    fileName: input.file.name,
    documentType: input.documentType,
    contactId: input.contactId,
    ...(input.offerId ? { offerId: input.offerId } : {}),
    ...(input.transactionId ? { transactionId: input.transactionId } : {}),
    metadata: { source: "agent_upload", uploaded_by: input.uploadedBy, mime: input.file.type },
  })
  if (!r.success || !r.documentId) return { ok: false, status: 500, error: r.error ?? "uploadDocument failed" }
  return { ok: true, documentId: r.documentId }
}
