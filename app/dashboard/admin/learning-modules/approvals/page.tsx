import { Suspense } from "react"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { listPendingApprovalModulesAction, listRecentModuleDecisionsAction } from "@/app/actions/learning-modules-approvals"
import { ApprovalsClient } from "./approvals-client"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Learning Module Approvals | Admin",
  description: "Review courses and articles before anyone is assigned them or a customer reads them.",
}

async function ApprovalsData() {
  const [result, decisions] = await Promise.all([
    listPendingApprovalModulesAction(),
    listRecentModuleDecisionsAction(),
  ])
  if (!result.ok) {
    return (
      <div className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
        Failed to load pending approvals: {result.error}
      </div>
    )
  }
  return (
    <ApprovalsClient
      initialRows={result.rows}
      recentDecisions={decisions.ok ? decisions.rows : []}
    />
  )
}

export default async function ApprovalsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: row } = await supabase
    .from("users")
    .select("user_type")
    .eq("id", user.id)
    .maybeSingle()
  const t = (row?.user_type as string | undefined) ?? ""
  if (!isAdminOrBroker({ user_type: t })) {
    return <RoleGateNotice surface="Learning-module approvals" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex flex-col gap-1">
        {/* WAVE 159 round QZ (lane QE): this queue is no longer AI-only — the coaching managers' courses (written from a measured
            need, not by a model) and agents' own articles wait here too, so the page says what it holds. */}
        <h1 className="text-2xl font-semibold text-foreground">Learning Module Approvals</h1>
        <p className="text-muted-foreground max-w-3xl">
          Courses and articles wait here until someone in your brokerage approves them: drafts written by AI from a
          recurring question, courses your coaching managers prepared for a need they measured, and articles your agents
          wrote. Nobody is assigned one and no customer sees one until it is approved. Approve to publish, or decline
          with a reason; who decided and when is listed under Recent decisions.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="flex items-center justify-center h-64">
            <div className="animate-pulse text-muted-foreground">Loading pending modules...</div>
          </div>
        }
      >
        <ApprovalsData />
      </Suspense>
    </div>
  )
}
