// app/dashboard/onboarding/page.tsx
// VIP Real Estate AI OS — Layer 11
// Onboarding Progress Dashboard with Certification Issuance
// 3-column layout: Progress Sidebar | Active Work Area | Achievements & Admin

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { readRoleGrants, selectVendorId } from '@/lib/auth/role-grants'
import { getAgentOnboardingDashboard } from '@/lib/kernel/agent-onboarding'
import { OnboardingDashboardClient } from './OnboardingDashboardClient'
import { CriticalSetupMeter } from '@/app/components/onboarding/critical-setup-meter'
import {
  composeSetupReadiness,
  loadCriticalSetupFacts,
  normalizeCriticalRole,
  type CriticalSetupReadiness,
} from '@/lib/onboarding/critical-setup'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SurfaceState } from '@/app/components/shared/role-gate-notice'
import { isAdminOrBroker } from '@/lib/auth/resolve-user-role'
import { userTypeLabel } from '@/lib/kernel/tier-role-matrix'
import { loadOnboardingRoster } from '@/lib/onboarding/onboarding-roster'
import { pluralize } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/** The onboarding page for a seat that has no agent curriculum of its own (see the call site in OnboardingPage). */
async function nonAgentOnboarding(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brokerageId: string,
  userType: string,
) {
  const roleWords = userTypeLabel(userType)
  if (!isAdminOrBroker({ user_type: userType })) {
    return (
      <div className="p-4 sm:p-6 space-y-4 max-w-2xl">
        <h1 className="text-2xl font-semibold">Agent onboarding</h1>
        <SurfaceState
          kind="empty"
          title="Onboarding is the training curriculum agents complete"
          detail={`Your seat (${roleWords}) has no curriculum of its own. Your brokerage's admin tracks agent onboarding.`}
          next={{ label: 'Back to your dashboard', href: '/dashboard' }}
        />
      </div>
    )
  }

  const [{ data: brokerage, error: brokerageError }, agentsCount, roster] = await Promise.all([
    supabase.from('brokerages').select('name').eq('id', brokerageId).maybeSingle(),
    supabase.from('agents').select('id', { count: 'exact', head: true }).eq('brokerage_id', brokerageId),
    loadOnboardingRoster(supabase, brokerageId),
  ])
  if (brokerageError) console.error('[Onboarding] brokerage name read failed:', brokerageError.message)
  if (agentsCount.error) console.error('[Onboarding] agent count read failed:', agentsCount.error.message)
  const brokerageName = (brokerage as { name?: string | null } | null)?.name || 'Your brokerage'
  const totalAgents = agentsCount.error ? null : agentsCount.count ?? 0
  const shown = roster.agents.slice(0, 8)
  // The agents with NO record are named (lane SD) — read only in that state, two hops (agents → users; agents.id and users.id
  // are disjoint, CLAUDE.md §3), every error read. null = the names could not be read (said so, never an empty list).
  let unrecorded: Array<{ agentId: string; name: string }> | null = []
  if (!roster.readFailed && roster.totalAgents === 0 && (totalAgents ?? 0) > 0) {
    const { data: agentRows, error: agentRowsError } = await supabase
      .from('agents').select('id, user_id').eq('brokerage_id', brokerageId).order('created_at', { ascending: true }).limit(8)
    const userIds = ((agentRows ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((v): v is string => !!v)
    const { data: userRows, error: userRowsError } = userIds.length
      ? await supabase.from('users').select('id, first_name, last_name, email').in('id', userIds)
      : { data: [], error: null }
    if (agentRowsError || userRowsError) {
      console.error('[Onboarding] agent names read failed:', (agentRowsError ?? userRowsError)?.message)
      unrecorded = null
    } else {
      const byId = new Map(((userRows ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>).map((u) => [u.id, u]))
      unrecorded = ((agentRows ?? []) as Array<{ id: string; user_id: string | null }>).map((a) => {
        const u = a.user_id ? byId.get(a.user_id) : undefined
        const name = [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim() || u?.email || 'Unnamed agent'
        return { agentId: a.id, name }
      })
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Agent onboarding</h1>
        <p className="text-sm text-muted-foreground">{brokerageName} · {roleWords}</p>
      </div>
      <p className="text-sm">
        Onboarding is the curriculum your agents complete. As {roleWords.toLowerCase()} you track their progress here.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild className="min-h-11">
          <Link href="/dashboard/onboarding/admin/agents">See agent onboarding progress</Link>
        </Button>
        <Button asChild variant="outline" className="min-h-11">
          <Link href="/dashboard/education">Manage curriculum</Link>
        </Button>
      </div>

      {/* The status boxes sit at the header's left edge (max-w-lg wrapper): SurfaceState centres itself, which inside this
          left-aligned page left it floating between the header and the page centre (lane SD). */}
      {roster.readFailed || totalAgents === null ? (
        <div className="max-w-lg">
          <SurfaceState
            kind="unknown"
            title="Agent onboarding could not be read just now"
            detail="No progress is shown because the read failed — not because your agents have none."
            next={{ label: 'Try again', href: '/dashboard/onboarding' }}
          />
        </div>
      ) : totalAgents === 0 ? (
        <div className="max-w-lg">
          <SurfaceState
            kind="empty"
            title="No agents yet"
            detail="Invite your first agent to start their onboarding. Their progress appears here as they work through it."
            next={{ label: 'Invite agent', href: '/dashboard/admin/users' }}
          />
        </div>
      ) : roster.totalAgents === 0 ? (
        // WAVE 159 round QZ (lane SD): this was a centred box that said "a record is created with each seat" beside 7 agents with
        // none, named nobody, and repeated the "See agent onboarding progress" button above it. A record is written by the seat
        // invitation (lib/kernel/users.ts inviteTenantMember) and when the agent first opens onboarding
        // (lib/kernel/agent-onboarding.ts) — so an agent seated any other way has none until they open it. The card says that,
        // and names who has none. There is no admin "create record" action to offer; none is invented here.
        <Card data-onboarding-roster="no-records">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Your agents</CardTitle>
            <CardDescription>
              {pluralize(totalAgents, 'agent')}, none with an onboarding record yet. A record starts when an agent is invited to a
              seat, or when they first open their onboarding; until then there is no progress to show.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {unrecorded === null ? (
              <p className="text-sm text-muted-foreground">The agents&apos; names could not be read just now.</p>
            ) : (
              <ul className="divide-y" data-onboarding-roster="unrecorded">
                {unrecorded.map((a) => (
                  <li key={a.agentId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="font-medium">{a.name}</span>
                    <span className="text-muted-foreground">No record yet</span>
                  </li>
                ))}
              </ul>
            )}
            {unrecorded !== null && totalAgents > unrecorded.length && (
              <p className="pt-2 text-xs text-muted-foreground">Showing {unrecorded.length} of {totalAgents}.</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Your agents</CardTitle>
            <CardDescription>
              {pluralize(roster.totalAgents, 'agent')} onboarding · {roster.completedCount} complete · {roster.stalledCount} stalled
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y" data-onboarding-roster="rows">
              {shown.map((a) => (
                <li key={a.agentId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="font-medium">{a.agentName === 'Unknown' ? 'Unnamed agent' : a.agentName}</span>
                  <span className="text-muted-foreground">
                    {a.percentComplete}% complete · day {a.currentDay}
                    {a.isStalled
                      ? ` · stalled${a.daysSinceLastActivity !== null ? ` ${pluralize(a.daysSinceLastActivity, 'day')}` : ', no step completed yet'}`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>
            {roster.totalAgents > shown.length && (
              <p className="pt-2 text-xs text-muted-foreground">
                Showing {shown.length} of {roster.totalAgents} — the full table lists everyone.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

export default async function OnboardingPage() {
  const supabase = await createClient()
  
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    redirect('/login')
  }

  // FIRST LOGIN IS NEVER A HIDDEN REPAIR (owner, wave 140). TOMBSTONE: this
  // landing used to call ensureAgentBrokerage() — a brokerage-of-one, a
  // trialing subscription and the agents/onboarding/RBAC rows minted on a GET,
  // invisible to the person. The seat flow (lib/kernel/users.ts
  // inviteTenantMember) now produces the whole chain, and this page is the
  // VISIBLE setup state an incomplete account is routed to.
  // A REPAIRABLE account gap routes through the readiness contract
  // (evaluateTenantReadiness({ repair: true }) → self-healing engine →
  // repairIncompleteAccountSetup, lib/kernel/users.ts) and is re-verified — see
  // below, where this page finds an agent-role user without an agents row.

  // Get user details including type — maybeSingle() never throws on missing row
  const { data: userData } = await supabase
    .from('users')
    .select('brokerage_id, user_type')
    .eq('id', user.id)
    .maybeSingle()

  // If no users row, fall back to agents table to get brokerage_id
  let brokerageId = userData?.brokerage_id ?? null
  if (!brokerageId) {
    const { data: agentRow } = await supabase
      .from('agents')
      .select('brokerage_id')
      .eq('user_id', user.id)
      .maybeSingle()
    brokerageId = agentRow?.brokerage_id ?? null
  }

  if (!brokerageId) {
    // No brokerage assigned — account is incomplete; show setup flow
    redirect('/dashboard/agent')
  }

  // Get agent ID — for agents it's agents.id (FK), not users.id
  let agentId: string | null = null

  const userType = userData?.user_type ?? 'agent'
  const isAgentRole = ['agent', 'isa', 'team_lead'].includes(userType)

  if (isAgentRole) {
    const { data: agent } = await supabase
      .from('agents')
      .select('id')
      .eq('user_id', user.id)
      .eq('brokerage_id', brokerageId)
      .maybeSingle()
    agentId = agent?.id ?? null
  }

  // NOT `?? user.id` (m353). getAgentOnboardingDashboard filters
  // agent_onboarding.agent_id, which FKs AGENTS — so the fallback handed it a
  // users id and the query matched nothing. Worse, it was backwards: the
  // substitution only ever happened for the non-agent roles the AGENT
  // onboarding dashboard does not describe in the first place. A role without
  // an agents row gets an honest notice, not an empty agent curriculum.
  let setupBlockers: string[] = []
  if (isAgentRole && !agentId) {
    // THE READINESS CONTRACT (wave 140): evidenced, policy-capped repair through the
    // self-healing engine (self_heal_events + ledger + kernel event), then ONE re-read.
    // The tenant is the session's (users.brokerage_id above) — never a parameter.
    try {
      const [{ evaluateTenantReadiness }, { createServiceClient }] = await Promise.all([import("@/lib/kernel/tenant-readiness"), import("@/lib/supabase/service")])
      const report = await evaluateTenantReadiness(createServiceClient(), brokerageId, { repair: true })
      setupBlockers = report.blockers
      const { data: healed } = await supabase.from('agents').select('id').eq('user_id', user.id).eq('brokerage_id', brokerageId).maybeSingle()
      agentId = healed?.id ?? null
    } catch (error) {
      console.error('[Onboarding] readiness repair failed:', (error as Error).message)
    }
  }
  if (isAgentRole && !agentId) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <p>Finishing your account setup — refresh in a moment to view your onboarding.</p>
        {setupBlockers.length > 0 && (
          <p className="mt-2 text-xs">Waiting on: {setupBlockers.slice(0, 3).join('; ')}</p>
        )}
      </div>
    )
  }
  if (!agentId) {
    // A SEAT WITHOUT A CURRICULUM (wave 159 round QZ, lane R5). This used to print "Onboarding is agent-scoped. Your role
    // (broker_owner) does not have an agent curriculum." — a raw role key, no heading, no next step — to the very person
    // who runs onboarding. The tenant's admin class (TENANT_ADMIN_USER_TYPES) gets the page they came for: their agents'
    // progress from THE ONE roster (lib/onboarding/onboarding-roster.ts), and the doors to the full table and the
    // curriculum. Every other seat gets a plain sentence and its way back. The role is shown in words (userTypeLabel).
    return await nonAgentOnboarding(supabase, brokerageId, userType)
  }

  let dashboard
  try {
    dashboard = await getAgentOnboardingDashboard({
      userId:  user.id,
      agentId,
    })
  } catch (error) {
    console.error('[Onboarding] Failed to load dashboard:', error)
    return (
      <div className="p-6">
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
          <p className="text-destructive">Failed to load onboarding data. Please try again.</p>
        </div>
      </div>
    )
  }

  // CRITICAL SETUP — THE FIRST ONBOARDING STEP (round 42). Before the
  // curriculum, show the role's critical-setup meter: the registry of items
  // whole engines no-op without (markets → scrape pipeline, assignment rules →
  // Engine 2, providers → egress, license → signature gate, …), each with an
  // honest why-line and a link to the existing settings surface. Derived from
  // real tables on every load — never a stored/staleable step status.
  let setupReadiness: CriticalSetupReadiness | null = null
  try {
    const role = normalizeCriticalRole(userType)
    if (role) {
      const svc = createServiceClient()
      let teamLead = false
      if (role === 'team_lead') teamLead = true
      let vendorId: string | null = null
      if (role === 'vendor') {
        // Read every grant and choose: narrowing to the vendor-bearing rows still
        // leaves several possible (the table is UNIQUE on (user_id, role)), and
        // `.maybeSingle()` over them ERRORS — which here silently emptied the
        // vendor half of the critical-setup meter and told a vendor their setup
        // was complete when it had simply not been looked at.
        const grantsResult = await readRoleGrants(svc, user.id)
        if (!grantsResult.ok) {
          console.error('[Onboarding] role grant read failed:', grantsResult.error)
        } else {
          const resolved = selectVendorId(grantsResult.grants)
          if (resolved.ambiguous) {
            console.error('[Onboarding] user', user.id, 'is linked to more than one vendor')
          }
          vendorId = resolved.vendorId
        }
      }
      const facts = await loadCriticalSetupFacts(svc, {
        brokerageId,
        userId: user.id,
        agentId,
        includeTeamLead: teamLead,
        vendorId,
      })
      setupReadiness = composeSetupReadiness({ role, facts })
    }
  } catch (error) {
    console.error('[Onboarding] critical-setup meter load failed (additive):', error)
  }

  return (
    <div className="space-y-4">
      {setupReadiness && (
        <div className="px-6 pt-4">
          <CriticalSetupMeter
            readiness={setupReadiness}
            heading="Step 1 — critical setup"
          />
        </div>
      )}
      <OnboardingDashboardClient
      initialData={{
        onboarding: {
          id: dashboard.onboarding.id,
          status: dashboard.onboarding.status,
          completion_percentage: dashboard.onboarding.completion_percentage,
          current_day: dashboard.onboarding.current_day,
          certification_achieved: dashboard.onboarding.certification_achieved,
          certified_at: dashboard.onboarding.certified_at,
        },
        steps: dashboard.steps,
        completions: dashboard.completions.map(c => ({
          step_id: c.step_id,
          completed: c.completed,
          completed_at: c.completed_at,
          quiz_score: c.quiz_score,
        })),
      }}
      userType={userData?.user_type ?? 'agent'}
      brokerageId={brokerageId}
      />
    </div>
  )
}
