import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getTenantConnectionsAction, getTenantAcquisitionProvidersAction } from "@/app/actions/tenant-connections"
import { LeadSourcesClient } from "./lead-sources-client"
import { AcquisitionProvidersPanel } from "./acquisition-providers-panel"
import { SourceAuthorizationsPanel } from "./source-authorizations-panel"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"

export const dynamic = "force-dynamic"
export const metadata = { title: "Lead Sources & Listing Feeds" }

// TENANT-FINISHED connections: the brokerage brings its vendor relationships
// (MLS board, ListHub, ShowingTime, Zillow/realtor.com/Opcity lead sources);
// this page is where they finish the setup.
//
// Wave 69 owner ruling (verbatim): "rentcast is platform provided but idx is for tenant
// connected if the tenant has this connection instead of rentcast option for for sale
// properties. the setting page should only allow them to setup their idx connection." This
// page no longer reads or writes brokerage_settings.active_listing_sources at all — that
// column is platform-staff-managed now (app/actions/superadmin/active-listing-sources.ts);
// the idx-vs-rentcast order is DERIVED (lib/buyer-search/listing-source-order.ts) and the only
// tenant-facing control here is the IDX Broker connection form, mounted by LeadSourcesClient.
export default async function LeadSourcesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const res = await getTenantConnectionsAction()
  // Wave 152 (lane 152A): actor-neutral — the admin of a solo or team subscription is not a "brokerage admin".
  if (!res.ok) return <div className="p-6 text-sm text-muted-foreground">Lead sources are managed by an admin on your account. Ask one of them to set these up.</div>
  // Wave 151 (lane 151F, route B): the tenant's OWN acquisition provider accounts, with their honest derived states —
  // worded by THE presenter (wave 152, lane 152A).
  const acq = await getTenantAcquisitionProvidersAction()
  // WAVE 158 (158B, second follow-up): community-source RIGHTS are the tenant ADMIN roster's (resolveTenantAdmin — derived from
  // TENANT_ADMIN_USER_TYPES, user_type or a pinned grant). Anyone else is not shown the desk at all; its doors re-check regardless.
  const { data: me, error: meErr } = await supabase.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  const admin = meErr || !me ? null : await resolveTenantAdmin(supabase, user.id, me as { user_type?: string | null; brokerage_id?: string | null })
  const showSourceRights = !!admin && admin.ok && admin.isTenantAdmin

  return (
    <>
      <LeadSourcesClient
        connections={res.connections}
        portalLeads={res.portalLeads}
      />
      <div className="px-6 pb-6 max-w-3xl mx-auto">
        {acq.ok
          ? <AcquisitionProvidersPanel providers={acq.providers} encryptionConfigured={acq.encryptionConfigured} />
          : <p className="text-xs text-destructive">{acq.error}</p>}
        {showSourceRights
          ? <SourceAuthorizationsPanel />
          : meErr
            ? <p className="mt-6 text-xs text-destructive">Community-source rights are not shown: your seat could not be read ({meErr.message}).</p>
            : null}
      </div>
    </>
  )
}
