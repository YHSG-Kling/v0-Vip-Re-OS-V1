/**
 * lib/transactions/cda-title-link.ts — the signed CDA as the title closer receives it (wave 160, lane F4). Called by
 * app/actions/cda-portal.ts sendCdaToTitleAction AFTER its release gates; the caller's tenant owns the CDA row passed in.
 */
import type { SupabaseClient } from "@supabase/supabase-js"

/** A secure, expiring link to the CDA document itself for the title closer (no session) — null when none can be issued.
 *  `signedCopy`: the file is the copy signed outside the platform; false = the filled CDA, the broker's signature being the
 *  platform's record (the email says which — it never calls an unmarked PDF signed). */
export async function signedCdaLink(
  db: SupabaseClient<any, any, any>,
  cda: { id: string; transaction_id: string; brokerage_id: string; generated_pdf_url?: string | null; field_values?: unknown },
): Promise<{ url: string; signedCopy: boolean; bucket: string; path: string } | null> {
  const esign = (cda.field_values as { broker_esign?: { mode?: string; document_id?: string | null } } | null)?.broker_esign
  let row: { id: string; ref: string | null | undefined } = { id: cda.id, ref: cda.generated_pdf_url }
  if (esign?.mode === "external_signed") {
    const { data, error } = await db.from("transaction_documents").select("id, storage_url")
      .eq("id", esign.document_id ?? "").eq("brokerage_id", cda.brokerage_id).eq("transaction_id", cda.transaction_id).maybeSingle()
    if (error || !data) return null
    row = { id: data.id as string, ref: data.storage_url as string | null }
  }
  const { parseDocumentRef, toDocumentRef, mintDocumentShareGrant, documentShareUrl } = await import("@/lib/storage/signed-doc-url")
  const parsed = parseDocumentRef(row.ref)
  if (!parsed) return null
  const ref = toDocumentRef(parsed.bucket, parsed.path)
  const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
  const grant = mintDocumentShareGrant({ seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }, { ref, purpose: "cda_to_title", brokerageId: cda.brokerage_id, rowId: row.id })
  if (!grant.ok) return null
  const { siteUrl } = await import("@/lib/platform/site-url")
  const url = documentShareUrl(ref, grant.grant, siteUrl())
  return url?.startsWith("http") ? { url, signedCopy: esign?.mode === "external_signed", bucket: parsed.bucket, path: parsed.path } : null
}

/** F7 (wave 160): a link to a file that is gone is a CDA sent without its document. True only when storage can sign the
 *  object right now (a missing object is refused there); any failure is false — nobody checked is not readable. */
export async function cdaObjectReadable(svc: { storage: { from: (b: string) => any } }, at: { bucket: string; path: string }): Promise<boolean> {
  try {
    const { data, error } = await svc.storage.from(at.bucket).createSignedUrl(at.path, 60)
    return !error && !!data?.signedUrl
  } catch {
    return false
  }
}
