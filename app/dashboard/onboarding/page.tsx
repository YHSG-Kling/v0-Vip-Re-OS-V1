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
import {
  CERTIFICATION_EXAM_PASSING_SCORE,
  ONBOARDING_CURRICULUM_DAYS,
  isAwaitingCertification,
  loadOnboardingRoster,
  onboardingRosterSummary,
  onboardingRowDetail,
} from '@/lib/onboarding/onboarding-roster'
import { pluralize } from '@/lib/utils'
import { ChevronRight } from 'lucide-react'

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
  // Finished, not yet certified — the agents the certify door (each agent's record) is waiting on. Read from the SAME roster rows.
  const rosterShown = !roster.readFailed && totalAgents !== null && totalAgents > 0 && roster.totalAgents > 0
  const awaitingCertification = rosterShown ? roster.agents.filter(isAwaitingCertification) : []
  // ONE primary action (wave 159 round QZ, lane UD — two equal outline buttons left nothing primary): the certify step when
  // finished agents wait on it; otherwise the full table, once there is a roster to open. With no roster, the state box below
  // carries the next step, so neither door competes with it.
  const primaryDoor: 'certify' | 'progress' | null = awaitingCertification.length > 0 ? 'certify' : rosterShown ? 'progress' : null
  const certifyHref = awaitingCertification.length === 1
    ? `/dashboard/onboarding/admin/agents/${awaitingCertification[0].agentId}`
    : '#awaiting-certification'
  const agentLabel = (name: string) => (name === 'Unknown' ? 'Unnamed agent' : name)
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
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl" data-onboarding-overview="">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Agent onboarding</h1>
        <p className="text-sm text-muted-foreground">{brokerageName} · {roleWords}</p>
      </div>
      <p className="text-sm">
        Onboarding is a {ONBOARDING_CURRICULUM_DAYS}-lesson curriculum each agent completes at their own pace, so finishing can take
        weeks. As {roleWords.toLowerCase()} you track their progress here.
      </p>
      {/* One door to the full table (wave 159 round QZ, lane TF), relabelled as pass 5's reviewer suggested; each row below opens its
          own agent. Lane UD: exactly one door is primary — "Review & certify" while finished agents wait on certification, else
          this one (primaryDoor above). */}
      <div className="flex flex-wrap gap-2">
        {primaryDoor === 'certify' && (
          <Button asChild className="min-h-11" data-onboarding-door="certify">
            <Link href={certifyHref}>Review &amp; certify ({awaitingCertification.length})</Link>
          </Button>
        )}
        <Button asChild variant={primaryDoor === 'progress' ? 'default' : 'outline'} className="min-h-11">
          <Link href="/dashboard/onboarding/admin/agents">Open detailed progress</Link>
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
        // The roster beside what it adds up to (wave 159 round QZ, lane TF): at 1440 the list sat in the left two-thirds with the
        // right side blank. Every figure on the right is the SAME roster's (loadOnboardingRoster) — no second read.
        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Your agents</CardTitle>
              <CardDescription data-onboarding-summary>{onboardingRosterSummary(roster)}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y" data-onboarding-roster="rows">
                {shown.map((a) => (
                  <li key={a.agentId}>
                    {/* Each row opens that agent's onboarding record (app/dashboard/onboarding/admin/agents/[id], keyed by agents.id) —
                        where their steps, certificates and the Certify & activate door are. The chevron says it opens (lane UD). */}
                    <Link href={`/dashboard/onboarding/admin/agents/${a.agentId}`} data-onboarding-row="" className="group flex min-h-11 items-center gap-3 py-2 text-sm hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                      {/* ONE layout for every row (lane AD): wrapping by width laid some rows out as one line and others as two. */}
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-medium underline-offset-2 group-hover:underline">{agentLabel(a.agentName)}</span>
                        <span className="text-muted-foreground">{onboardingRowDetail(a)}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Link>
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
          <Card data-onboarding-totals>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Across your agents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Average progress</dt><dd className="text-right font-medium">{roster.avgCompletion}%</dd>
                <dt className="text-muted-foreground">Finished this month</dt><dd className="text-right font-medium">{roster.completedThisMonth}</dd>
                <dt className="text-muted-foreground">Average days to finish</dt><dd className="text-right font-medium">{roster.avgDaysToComplete > 0 ? pluralize(roster.avgDaysToComplete, 'day') : 'None finished yet'}</dd>
                <dt className="text-muted-foreground">Certified</dt>
                <dd className="text-right font-medium" data-onboarding-certified>
                  {roster.certifiedAgents === null ? 'Could not be read' : `${roster.certifiedAgents} of ${roster.totalAgents}`}
                </dd>
              </dl>
              {/* WHAT CERTIFIED MEANS (wave 159 round QZ, lane UD): "7 finished" beside "Certified 0 of 7" read as a contradiction with no
                  reason and no way to certify. The count is now the certify door's own rule (isAgentCertified), and the rule is said
                  here: who certifies, what it needs (CERTIFICATION_EXAM_PASSING_SCORE, the gate certifyAgent enforces), where. */}
              <p className="text-xs text-muted-foreground" data-onboarding-certify-rule>
                Finishing the curriculum does not certify an agent. A broker or admin certifies them from their record with Certify
                &amp; activate, which opens once their best certification-exam score is {CERTIFICATION_EXAM_PASSING_SCORE}% or higher
                and turns on their full platform access. Earning every onboarding certificate also certifies them.
              </p>
              {awaitingCertification.length > 0 && (
                <div id="awaiting-certification" className="space-y-1" data-onboarding-awaiting>
                  <p className="text-sm font-medium">Finished, waiting for certification ({awaitingCertification.length})</p>
                  <ul className="divide-y">
                    {awaitingCertification.slice(0, 8).map((a) => (
                      <li key={a.agentId}>
                        <Link href={`/dashboard/onboarding/admin/agents/${a.agentId}`} className="flex min-h-11 items-center justify-between gap-2 py-1 text-sm hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                          <span className="font-medium">{agentLabel(a.agentName)}</span>
                          <span className="flex items-center gap-1 text-muted-foreground">
                            Review and certify
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {awaitingCertification.length > 8 && (
                    <p className="text-xs text-muted-foreground">Showing 8 of {awaitingCertification.length} — the full table lists everyone.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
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
