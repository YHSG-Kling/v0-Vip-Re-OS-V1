/**
 * lib/storage/platform-contract-document.ts
 *
 * The sign-on-read link for a PLATFORM contract document (the storage-path arm
 * of platform_contract_templates, m481). Lives outside the tenant sign lane on
 * purpose: app/actions/admin/subscription-agreement.ts must hold NO service
 * client so m481's RLS stays a second, database-enforced gate on the agreement
 * INSERT (scripts/contract-lanes-simulator.ts). The object belongs to the
 * PLATFORM (lib/storage/signed-upload-url.ts PLATFORM_CONTRACT_TENANT_SENTINEL),
 * so no tenant's storage grant is the right lens for it; the caller's tenant
 * gate has already run before it asks here. Fails closed to null.
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { UPLOAD_PURPOSES } from "./signed-upload-url"

const CONTRACT_DOCUMENT_BUCKET = UPLOAD_PURPOSES.platform_contract_document.bucket
/** Short-lived on purpose: the card re-mints on every read. */
const CONTRACT_DOCUMENT_VIEW_TTL_SECONDS = 300

export async function mintContractDocumentUrl(bodyStoragePath: string | null): Promise<string | null> {
  if (!bodyStoragePath) return null
  const svc = createServiceClient()
  const { data, error } = await svc.storage
    .from(CONTRACT_DOCUMENT_BUCKET)
    .createSignedUrl(bodyStoragePath, CONTRACT_DOCUMENT_VIEW_TTL_SECONDS)
  if (error) {
    console.error(`[platform-contract-document] could not mint a read url for ${CONTRACT_DOCUMENT_BUCKET}/${bodyStoragePath}: ${error.message}`)
    return null
  }
  return data?.signedUrl ?? null
}

/**
 * Legal r3b (owner, 2026-12-31: "fill in the blanks by using the information based on the account or intake form") — the PLATFORM
 * operator's values for the agreement's platform fields, read here for the same reason as the link above: the tenant sign lane
 * holds no service client, and platform_settings is the platform's own record, not any tenant's. The one loader is
 * lib/legal/subscription-agreement.ts loadPlatformLegalFieldValues; this only hands it the client. A refused read holds no
 * platform value, so the agreement is not signed (fail closed).
 */
export async function platformLegalFieldValues(): Promise<Record<string, import("@/lib/workflow/intake/form-fill-engine").FilledField>> {
  const { loadPlatformLegalFieldValues } = await import("@/lib/legal/subscription-agreement")
  try { return await loadPlatformLegalFieldValues(createServiceClient()) } catch { return {} }
}
