import { Suspense } from "react"
import { redirect } from "next/navigation"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { createClient } from "@/lib/supabase/server"
import { loadOwnCommissionHistory, loadOwnMailResponseRate, type CampaignReturnBasis } from "@/lib/finance/commission-leak-policy"
import { MailDashboard } from "./mail-dashboard"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Direct Mail", // the root layout appends the configured product name
  description: "Manage direct mail campaigns, recipients, tracking, and responses",
}

export default async function DirectMailPage() {
  // Self-healing identity: an agent who reached this page without a brokerage/agents row is
  // PROVISIONED in place rather than bounced to onboarding (the "bounce" class in the live
  // walkthrough). The redirect below now only fires for an account that genuinely cannot
  // self-provision — a pending brokerage invite, or a staff user whose brokerage comes from
  // their org. Idempotent: a no-op for an already-anchored user.
  const ctx = await ensureAgentContextInPlace()
  if (!ctx.isAuthenticated) redirect("/login")
  if (!ctx.brokerageId) redirect("/dashboard/onboarding")

  const brokerageId = ctx.brokerageId

  // WHAT A SEND'S "ESTIMATED RETURN" MAY BE BUILT FROM (owner ruling, wave 159 lane 159C: no money figure nobody entered
  // is shown to an agent). Read HERE, on the server, with the agent and the tenant from the SESSION (CLAUDE.md §4) — the
  // create dialog is a client component and is handed the result; it never names an agent or a brokerage for this read.
  // Both loaders are pinned to this seat and return null when there is nothing on record; a read that throws is the same
  // "nothing on record" (the dialog then says the return is not estimated — it never falls back to a figure).
  const seat = { agentId: ctx.agentId, brokerageId }
  const supabase = await createClient()
  const [history, responseRate] = await Promise.all([
    loadOwnCommissionHistory(supabase, seat).catch(() => null),
    loadOwnMailResponseRate(supabase, seat).catch(() => null),
  ])
  const returnBasis: CampaignReturnBasis = { history, responseRate }

  return (
    <div className="flex flex-col h-full">
      <Suspense fallback={<MailLoadingSkeleton />}>
        <MailDashboard brokerageId={brokerageId} returnBasis={returnBasis} />
      </Suspense>
    </div>
  )
}

function MailLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center justify-between">
        <div className="h-8 w-48 bg-muted rounded animate-pulse" />
        <div className="h-10 w-32 bg-muted rounded animate-pulse" />
      </div>
      <div className="h-10 w-full max-w-md bg-muted rounded animate-pulse" />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="h-48 bg-muted rounded-xl animate-pulse" />
        ))}
      </div>
    </div>
  )
}
