import { redirect } from "next/navigation"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import {
  listSubscriptionContractTemplatesAction,
  listTenantContractSignaturesAction,
} from "@/app/actions/superadmin/subscription-contracts"
import { SubscriptionContractsManager } from "./subscription-contracts-manager"
import { getPlatformLegalRecordAction } from "@/app/actions/superadmin/platform-legal-record"
import { PlatformLegalRecordCard } from "./platform-legal-record-card"
import { DRAFT_BANNER } from "@/lib/legal/subscription-agreement"

export const dynamic = "force-dynamic"

// LANE 1 (m481) — platform staff author the subscription agreement a tenant
// signs to activate their subscription (owner ruling: "platform contracts for
// tenants has to be written in order for the tenant to sign"). Reads under the
// 'billing' capability; writes are superadmin-only in the actions.
// WAVE 151 (lane 151A): a version is hashed, approved (recorded) and then made
// active; a draft (the banner lane 151A2's docs/legal drafts carry) is never the
// accepted version — lib/legal/subscription-agreement.ts.
export default async function SuperadminContractsPage() {
  const gate = await requirePlatformCapability("billing")
  if (!gate.userId) redirect("/login")
  if (!gate.ok) return <div className="p-6 text-red-600">Forbidden: platform billing access only</div>

  // Legal r4 (P1): the company's legal record — read and changed by a superadmin only (the action refuses anyone else).
  const [templatesRes, signaturesRes, legalRes] = await Promise.all([
    listSubscriptionContractTemplatesAction(),
    listTenantContractSignaturesAction(),
    gate.role === "superadmin" ? getPlatformLegalRecordAction() : Promise.resolve(null),
  ])

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Subscription contracts</h1>
        <p className="text-muted-foreground text-sm mt-1">
          The platform-authored agreement a tenant signs to put their subscription in writing.
          One template is active at a time; tenants sign it in-app on their billing page and the
          signature lands in tenant_contract_signatures. Editing the body bumps the version —
          every signature stays pinned to the version that was on screen, by version and by content hash.
        </p>
      </div>
      {!templatesRes.ok && (
        <div className="rounded border p-4 text-sm text-red-600">Failed to load templates: {templatesRes.error}</div>
      )}
      {!signaturesRes.ok && (
        <div className="rounded border p-4 text-sm text-red-600">Failed to load signatures: {signaturesRes.error}</div>
      )}
      {legalRes && !legalRes.ok && (
        <div className="rounded border p-4 text-sm text-red-600">The company&rsquo;s legal record could not be read: {legalRes.error} Every platform agreement that needs it binds no one until it can be.</div>
      )}
      {legalRes?.ok && <PlatformLegalRecordCard initialRecord={legalRes.record} initialReadAt={legalRes.updatedAt} />}
      <SubscriptionContractsManager
        initialTemplates={templatesRes.ok ? templatesRes.templates : []}
        initialSignatures={signaturesRes.ok ? signaturesRes.signatures : []}
        canWrite={gate.role === "superadmin"}
        draftBanner={DRAFT_BANNER}
      />
    </div>
  )
}
