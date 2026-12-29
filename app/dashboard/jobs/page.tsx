/**
 * app/dashboard/jobs/page.tsx — THE JOBS SURFACE (program item #2):
 * agents think in JOBS, not managers. Three one-click plays over the
 * rails that already run autonomously — each card names what the AI team
 * will do in plain language, runs it on demand with every existing gate
 * intact, and reports back what ACTUALLY happened (real runner counts,
 * idempotent by construction — re-running can't double-produce).
 */
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { JOB_CATALOG } from "@/lib/kernel/jobs"
import { JobsClient } from "./jobs-client"
import { createServiceClient } from "@/lib/supabase/service"
import { listSpherePartners, rankSphereActions } from "@/lib/sphere/next-best-actions"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"

export const dynamic = "force-dynamic"

export default async function JobsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  // The agent's active listings for the listing-kit picker (RLS-scoped).
  const { data: listings } = await supabase
    .from("listings")
    .select("id, address, city, lifecycle_stage")
    .eq("status", "active")
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(50)

  // WHO MAY SEE THE SPHERE CARDS (lane FX-B, review P3-4). Both reads below run on the SERVICE client, so the tenant and the
  // agent come from the session's STAFF seat (getStaffAgentContext — §4), decided BEFORE either read. TOMBSTONE: the page read
  // users.brokerage_id and an agents row itself and passed agentId null when there was no agents row — a TENANT-WIDE read for any
  // signed-in user of the tenant. Now: a staff seat with an agent sees that agent's sphere; a seat with no agent sees the tenant's
  // only as a tenant admin (resolveTenantAdmin — user_type or a grant pinned to this tenant); anyone else sees none. A grant read
  // the database refused is said on the card, never rendered as "no partners".
  const staff = await getStaffAgentContext()
  let sphereScope: { brokerageId: string; agentId: string | null } | null = null
  let sphereScopeError: string | null = null
  if (staff.isAuthenticated && staff.brokerageId) {
    if (staff.agentId) sphereScope = { brokerageId: staff.brokerageId, agentId: staff.agentId }
    else {
      const admin = await resolveTenantAdmin(createServiceClient(), staff.userId, { user_type: staff.userType, brokerage_id: staff.brokerageId })
      if (!admin.ok) sphereScopeError = `Your access to the brokerage's sphere could not be checked (${admin.error}) — not shown.`
      else if (admin.isTenantAdmin) sphereScope = { brokerageId: staff.brokerageId, agentId: null }
    }
  }

  // THE RANKED SPHERE LIST (program item #4) — who to work today and WHY,
  // from real signals (life events, value checks, anniversaries, quiet
  // clients). Scoped to the agent the staff seat carries (above).
  const sphereActions = sphereScope
    ? await rankSphereActions(createServiceClient(), {
        brokerageId: sphereScope.brokerageId,
        agentId: sphereScope.agentId,
        limit: 6,
      }).catch(() => [])
    : []
  // SPHERE PARTNERS — NOT CONTACTS (wave 159 Dec 22, lane SP): a sphere member with no business is in the partner store, so
  // the contact list above cannot hold them. Read explicitly, kept apart (partnerId, never contactId), counted nowhere as a
  // contact. A refused read is SAID on the card, never rendered as "no partners".
  let spherePartners: Awaited<ReturnType<typeof listSpherePartners>> = []
  let spherePartnersError: string | null = sphereScopeError
  if (sphereScope) {
    try {
      spherePartners = await listSpherePartners(createServiceClient(), { brokerageId: sphereScope.brokerageId, agentId: sphereScope.agentId, limit: 6 })
    } catch (e) {
      spherePartnersError = e instanceof Error ? e.message : String(e)
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <h1 className="text-2xl font-semibold">Jobs</h1>
      <p className="text-sm text-muted-foreground mt-1">
        One click, the whole team moves. Every job runs through the same approval gates as always — nothing publishes or spends without you.
      </p>
      <JobsClient
        catalog={JOB_CATALOG}
        listings={((listings ?? []) as Array<{ id: string; address: string | null; city: string | null }>).map((l) => ({
          id: l.id,
          label: [l.address, l.city].filter(Boolean).join(", ") || l.id,
        }))}
        sphereActions={sphereActions}
        spherePartners={spherePartners}
        spherePartnersError={spherePartnersError}
      />
    </div>
  )
}
