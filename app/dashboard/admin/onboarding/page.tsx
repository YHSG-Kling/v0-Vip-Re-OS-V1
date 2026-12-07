import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { redirect } from "next/navigation"
import { AdminOnboardingOsClient, TAB_KEYS, type TabKey } from "./admin-onboarding-os-client"
import { OnboardingCurriculumEditor } from "./onboarding-curriculum-editor"
import { getBrokerageProviderReadiness } from "@/lib/platform/provider-posture"
import { loadOnboardingRoster } from "@/lib/onboarding/onboarding-roster"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const metadata = {
  title: "Onboarding Operations | Admin OS",
  description: "Command center for agent onboarding, training, and adoption metrics",
}

/** ?tab= → a tab key, or undefined. Unknown values fall back to the default tab
 *  rather than rendering an empty console. */
function normalizeTab(raw: string | string[] | undefined): TabKey | undefined {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  return typeof candidate === "string" && (TAB_KEYS as readonly string[]).includes(candidate)
    ? (candidate as TabKey)
    : undefined
}

export default async function AdminOnboardingOsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string | string[] }>
}) {
  const initialTab = normalizeTab((await searchParams)?.tab)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login")
  }


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const service = createServiceClient()
  const { data: userData } = await service
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .single()

  if (!userData?.brokerage_id) {
    redirect("/dashboard/onboarding")
  }

  // Only admins and brokers can access this page
  if (!isAdminOrBroker({ user_type: userData.user_type || "" })) {
    return <RoleGateNotice surface="Onboarding administration" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. A team lead (or one office's broker) saw the adoption metrics,
  // the stalled-agent list and every recent onboarding of the WHOLE tenant. The ONE list scope (lib/auth/agent-work-oversight.ts)
  // is resolved before any agent read: tenant-wide (the owner; the compliance officer, read only) sees every agent; a narrower
  // seat sees — and is measured over — only the agents of its teams or offices. Unreadable → the page refuses.
  const { resolveAgentWorkListScope, agentWorkInListScope, applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(service, { userId: user.id, brokerageId: userData.brokerage_id, userType: userData.user_type ?? null })
  if (!listed.ok) {
    return <RoleGateNotice surface="Onboarding administration" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }
  const scope = listed.scope
  const tenantWide = scope.kind === "tenant"

  // ONE roster for both broker-facing onboarding surfaces (this console and the
  // /dashboard/onboarding/admin/agents table). It also derives `isStalled`
  // honestly: agent_onboarding.status can only be in_progress|completed|paused,
  // so the old `status === "stalled"` filter here was permanently 0.
  const fullRoster = await loadOnboardingRoster(service, userData.brokerage_id)
  const scopedAgents = tenantWide ? fullRoster.agents : fullRoster.agents.filter((a) => agentWorkInListScope(scope, { agentId: a.agentId, userId: a.userId ?? null }))
  const roster = tenantWide ? fullRoster : {
    ...fullRoster,
    agents: scopedAgents,
    inProgressCount: scopedAgents.filter((a) => a.status === "in_progress").length,
    completedCount: scopedAgents.filter((a) => a.status === "completed").length,
    stalledCount: scopedAgents.filter((a) => a.isStalled).length,
    avgCompletion: scopedAgents.length ? Math.round(scopedAgents.reduce((s, a) => s + a.percentComplete, 0) / scopedAgents.length) : 0,
  }

  // Fetch setup blockers (incomplete integrations)
  // brokerage_integrations real cols: provider_type, status (connected/error/not_configured),
  // last_health_check_at — not integration_type/is_configured/configured_at.
  const { data: integrations } = await service
    .from("brokerage_integrations")
    .select("provider_type, status")
    .eq("brokerage_id", userData.brokerage_id)

  // Training progress = agents' Academy module completion on the CANONICAL rail
  // (learning_assignments). The legacy agent_courses table had no runtime writer, so this
  // panel always showed 0% completed — this reflects real agent coursework, mapped to the
  // panel's {status, score} shape (status CHECK: passed|in_progress|not_started).
  const { data: trainingRows } = await service
    .from("learning_assignments")
    .select("status, quiz_score, agent_user_id")
    .eq("brokerage_id", userData.brokerage_id)
    .not("agent_user_id", "is", null)
  const trainingProgress = ((trainingRows || []) as Array<{ status: string | null; quiz_score: number | null; agent_user_id: string | null }>)
    .filter((r) => tenantWide || (!!r.agent_user_id && agentWorkInListScope(scope, { userId: r.agent_user_id })))
    .map((r) => ({
    status: r.status === "completed" ? "passed" : r.status === "in_progress" ? "in_progress" : "not_started",
    score: r.quiz_score,
  }))

  // Provider readiness — derived from the canonical provider registry (the same
  // engine the fleet posture uses), scoped to this brokerage. Reads BOTH the
  // tenant's own connections AND platform-provided/keyless capabilities, so a
  // solo admin relying on platform keys sees their live capability set instead
  // of an empty 0% panel (raw brokerage_integrations was blind to those).
  const providerReadiness = await getBrokerageProviderReadiness(service, userData.brokerage_id)

  // Fetch health metrics
  // The list scope applied IN the query (applyAgentWorkListScope — the tenant pin, and narrower than the tenant, the scope's
  // agents and people only).
  const { data: recentOnboardings } = await applyAgentWorkListScope(
    service.from("agent_onboarding").select("id, status, completion_percentage, created_at"),
    scope, { agent: "agent_id", user: "user_id" },
  )
    .order("created_at", { ascending: false })
    .limit(10)

  return (
    <div className="space-y-6">
      <AdminOnboardingOsClient
        userId={user.id}
        brokerageId={userData.brokerage_id}
        userRole={userData.user_type || "user"}
        adoptionMetrics={{
          avgCompletion: roster.avgCompletion,
          activeAgents: roster.inProgressCount,
          completedAgents: roster.completedCount,
          stalledCount: roster.stalledCount,
          stalledAgentIds: roster.agents.filter((a) => a.isStalled).map((a) => a.agentId),
        }}
        setupBlockers={integrations?.filter(i => i.status !== "connected") || []}
        trainingProgress={trainingProgress || []}
        providerReadiness={providerReadiness}
        recentOnboardings={recentOnboardings || []}
        initialTab={initialTab}
      />
      {/* Curriculum authoring — the write surface the monitoring console lacked */}
      <div id="onboarding-curriculum" className="px-4 sm:px-6 pb-6">
        <OnboardingCurriculumEditor />
      </div>
    </div>
  )
}
