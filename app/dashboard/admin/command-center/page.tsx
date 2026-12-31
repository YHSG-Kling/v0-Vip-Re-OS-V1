import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { loadCommandCenter } from "@/lib/kernel/command-center"
import { isTenantScopeRefusal } from "@/lib/kernel/tenant-scope"
import { resolveEgressScope, describeScope } from "@/lib/kernel/egress-scope"
import Link from "next/link"
import { computeManagerTrust } from "@/lib/kernel/outcome-learning"
import { loadDealPlayLift } from "@/lib/kernel/deal-play-outcomes"
import { createServiceClient } from "@/lib/supabase/service"
import { CommandCenterClient, DecisionQueueProvider, DecisionRail, DecisionsJump, AuthorityControls, type AuthorityControlsProps } from "./command-center-client"
import { EarnedAutonomyPanel } from "./earned-autonomy-panel"
import { QuarterlyReviewCard, YourAgentsCard, teamDoorLabel } from "./quarterly-review-card"
import { ScopeSwitcher } from "./scope-switcher"
import { ActingAsLog } from "./acting-as-log"
import { CoverageCard } from "./coverage-card"
import { AiTeammatesPanel } from "./ai-teammates-panel"
import { TeamAnnouncementComposer } from "./team-announcement-composer"
import { AutonomyHaltBanner } from "./autonomy-halt-banner"
import { CriticalSetupMeter } from "@/app/components/onboarding/critical-setup-meter"
import { seesTenantSetupChecklist } from "@/lib/onboarding/critical-setup"
import { loadTenantAutonomyHalt } from "@/lib/managers/autonomy-gate"
import { listEarnedAutonomyAction, listPolicyDecisionsAction } from "@/app/actions/document-kernel-review"
import { PolicyDecisionsPanel } from "./policy-decisions-panel"
import { getQuarterlyReviewAction } from "@/app/actions/quarterly-review"
import { listAiTeammatesAction } from "@/app/actions/ai-teammates"
import { isAdminOrBroker, AGENT_ACTION_APPROVER_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { pieceDecisionsAtCard, CONTENT_PIECE_QUEUES, type ContentQueue } from "@/lib/kernel/approval-sources"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { resolveCommandCenterEntry } from "@/lib/kernel/command-center-entry"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"
import { userTypeLabel } from "@/lib/kernel/tier-role-matrix"
import { plainScopeBasis } from "@/app/components/layout/plain-label"
import { namedScopeLabel, basisOnce } from "@/app/components/layout/plain-label" // MOVED from ./words.ts (wave 159 QZ lane FK)
import { listMissionsAction } from "@/app/actions/missions"
import { MissionsCard } from "./missions-card"
import { ExceptionsFirstPanel, AuthorityInspectorPanel, LOWER_FOLD, commandCenterRoleShape, commandCenterScopeOptions, decisionRailFor, handledAutomaticallyFor, nextActionVerdictFor, setupLeadFor, workspaceSignals, type DelegatedDecisions, type AuthorityInspectorView, type HeroSuggestion, type PieceDecisions } from "./exceptions-first-panel"
import { commandCenterWorkspaces, getNavigationForRole } from "@/app/config/navigation-config"
import { toCanonicalRoles } from "@/lib/security/types"
import { LEAD_DESK_USER_TYPES } from "@/lib/auth/lead-visibility"
import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"
import { MISSION_TYPES } from "@/lib/kernel/missions"
import { resolveAgentWorkListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Scale } from "lucide-react"
import type { AllocationBoard } from "@/lib/kernel/resource-allocation"
import { recommendMarketingAllocationFormAction } from "@/app/actions/admin/improvement-proposals"
import { plainLabel, STATUS_LABEL } from "@/app/components/layout/plain-label"
import { ShieldCheck, Gauge, PauseCircle } from "lucide-react"
import type { AutonomyAccuracySummary } from "@/lib/managers/accuracy-gate"
import { pluralize } from "@/lib/utils"
import type { ManagerOutcome } from "@/lib/kernel/outcome-learning"
import { MIN_DECISIONS, TRUST_THRESHOLD } from "@/lib/kernel/outcome-learning"
import { Children, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"

// TOMBSTONE: app/dashboard/admin/command-center/trust-meter.tsx merged here (its one importer); this file is the survivor.
// THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

/**
 * THE TRUST METER — outcome learning, visible. Per-manager human-approval rates from
 * the gate's real history (machine vetoes/supersedes excluded), plus the human's own
 * recent rejection reasons. A manager below the trust threshold shows "initiative
 * paused" — the same state idle-hands enforces, so what the broker sees IS what the
 * system does. Server-rendered from live data; managers with no decisions yet show
 * as building trust rather than a fake 100%.
 */
/*
 * ONE CARD FOR MANAGER TRUST (wave 159 round QZ pass 9b, lane WF — the review, owner and office: "Autonomy is earned", "Earned
 * autonomy:" and "Manager trust" were three look-alike cards about one subject). This card is the one place: its own record (the
 * human approval rates) and, as PARTS of it, what the page hands in as children — the accuracy gate's glance
 * (autonomy-accuracy-card.tsx) and the standing permissions granted from that record (earned-autonomy-panel.tsx). Each part keeps
 * its component, data and words; only the three cards' own chrome is gone. With no parts and nothing counted it is still the one
 * line it was (lane WC). `outcomes` null: the record could not be counted, and the card says so (fail closed).
 */
function TrustMeter({
  outcomes, feedback, children = null,
}: {
  outcomes: Record<string, ManagerOutcome> | null
  feedback: Record<string, string[]>
  children?: ReactNode
}) {
  const parts = Children.toArray(children)
  const rows = (Object.keys(MANAGERS) as ManagerKey[])
    .map((key) => ({ key, label: MANAGERS[key].label, o: outcomes?.[key], fb: feedback[key] ?? [] }))
    .filter((r) => r.o && r.o.decisions > 0)
    .sort((a, b) => (b.o!.decisions - a.o!.decisions))

  // Wave 150 (lane 150DAC): no decisions yet is SAID — trust is earned by counted human decisions.
  // ONE LINE WHEN THERE IS NOTHING TO COUNT (wave 159 round QZ pass 9, lane WC — the review, team lead: an empty "Manager trust"
  // card with a gap under it). The same words, in a one-line panel; the card's own bottom margin is gone in both states — the
  // page's wrapper (mt-4) spaces it like every other card, so it no longer leaves a double gap.
  const emptyWords = "No approvals or rejections counted yet — every decision you make in the approval queue builds each manager's record."
  if (outcomes !== null && rows.length === 0 && parts.length === 0) {
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-panel border border-border bg-card px-4 py-3" data-trust-empty="">
        <h2 className="text-sm font-semibold">Manager trust — your decisions, counted</h2>
        <p className="text-xs text-muted-foreground">{emptyWords}</p>
      </div>
    )
  }

  const record = outcomes === null ? (
    <p className="text-sm text-muted-foreground" data-trust-unread="">Your approvals and rejections could not be counted right now, so no manager is shown as trusted or paused.</p>
  ) : rows.length === 0 ? (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1" data-trust-empty="">
      <h3 className="text-sm font-semibold">Your decisions, counted</h3>
      <p className="text-xs text-muted-foreground">{emptyWords}</p>
    </div>
  ) : (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
        <h3 className="text-sm font-semibold">Your decisions, counted</h3>
        <span className="text-xs text-muted-foreground">
          human approvals only · {MIN_DECISIONS}+ decisions below {Math.round(TRUST_THRESHOLD * 100)}% pauses initiative
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ key, label, o, fb }) => {
          const rate = Math.round(o!.approvalRate * 100)
          const paused = o!.decisions >= MIN_DECISIONS && o!.approvalRate < TRUST_THRESHOLD
          const building = o!.decisions < MIN_DECISIONS
          return (
            <div key={key} className="rounded-md border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{label}</span>
                {paused
                  ? <Badge variant="destructive">initiative paused</Badge>
                  : building
                    ? <Badge variant="secondary">building trust</Badge>
                    : <Badge variant={rate >= 80 ? "default" : "secondary"}>{rate}% approved</Badge>}
              </div>
              <div className="mt-2 h-1.5 w-full rounded bg-muted">
                <div
                  className={`h-1.5 rounded ${paused ? "bg-destructive" : "bg-primary"}`}
                  style={{ width: `${rate}%` }}
                />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {`${o!.approved} approved · ${o!.rejected} rejected (${pluralize(o!.decisions, "decision")})`}
              </div>
              {fb.length > 0 && (
                <div className="mt-2 text-xs text-muted-foreground italic">
                  Your recent feedback: {fb.map((f) => `“${f}”`).join(" · ")}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )

  return (
    <section aria-labelledby="manager-trust-heading" className="rounded-panel border border-border bg-card p-4 shadow-panel sm:p-5" data-trust-card={parts.length + 1}>
      <h2 id="manager-trust-heading" className="font-display text-title font-normal text-vip-ink">Manager trust</h2>
      <p className="mt-1 text-sm text-muted-foreground">What your AI managers may do on their own, and the record it rests on.</p>
      <div className="mt-3 divide-y divide-border">
        <div className="pb-3" data-trust-part="record">{record}</div>
        {parts.map((part, i) => <div key={i} className="py-3 last:pb-0" data-trust-part="">{part}</div>)}
      </div>
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/command-center/autonomy-accuracy-card.tsx merged here (its one importer); this file is the survivor.
// THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

/**
 * The Command Center governance glance: autonomy is EARNED by measured
 * prediction accuracy, not toggled. Shows the compact read (earned / supervised
 * / held) with a link to the full per-domain report on Manager Trust. Additive —
 * an honest "still learning" state until any domain has a verdict.
 *
 * Wave 159 round QZ, lane FA: the counts are KINDS OF WORK (accuracy-gate domains), not managers — the reviewer read
 * "2 supervised" beside a "Managers on duty" list and took the two for one roster. Each count now names what it counts.
 */
function AutonomyAccuracyCard({ summary }: { summary: AutonomyAccuracySummary }) {
  const { earned, supervised, gathering, held, heldCounted, holdWindowDays, hasSignal } = summary
  // WHAT `held` COUNTS (wave 159 round QZ, lane UH). It read "0 sends held for review in the last 30 days" beside two drafts
  // held for review right now — two true numbers under one name. `held` is the accuracy gate's ledger
  // (lib/managers/accuracy-gate.ts recordAccuracyGateHold → self_heal_events, flow accuracy_gate_hold): an AUTOMATIC send — an
  // explicitly autonomous posture, no person's approval — that the accuracy check stopped and handed to a person. The words now
  // say that; the drafts waiting for a decision stay counted once, on the decision rail. An unreadable ledger says so (fail
  // closed) instead of printing the summarizer's 0.
  const lastDays = pluralize(holdWindowDays, "day")
  /** The words after the count (counted), or the whole sentence (not counted). */
  const heldWords = `${held === 1 ? "automatic send" : "automatic sends"} held back by the accuracy check in the last ${lastDays}`
  const heldUnavailable = `Automatic sends held back by the accuracy check in the last ${lastDays} could not be counted`
  const heldMark = heldCounted ? String(held) : "unavailable"

  // A PART OF THE ONE "Manager trust" CARD (wave 159 round QZ pass 9b, lane WF — trust-meter.tsx renders it as a part): no border,
  // background or padding of its own; its heading, counts, words and link are unchanged.
  return (
    <div data-autonomy-accuracy="">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-semibold">Autonomy is earned</h3>
        </div>
        {/* A TOUCH-SIZED LINK (wave 159 round QZ pass 9f, lane WH — the review, team lead at 390: a small "Manager Trust →"). The
            same destination and words; a 44px target and the page's link style and focus ring. */}
        <Link href="/dashboard/admin/manager-trust" className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Manager Trust →
        </Link>
      </div>

      {/* WHAT THE COUNTS COVER (wave 159 round QZ pass 9i, lane WK — the review, office broker and team lead: "2 kinds of work a
          person approves" inside a one-office / one-team view, beside one newsletter in scope). The accuracy gate is measured for
          the whole brokerage (page.tsx: loadAccuracyGateReport(brokerageId) — per kind of work, with no office or team column), so
          the counts say so in every view; true for the owner as well, and never read as this view's own. */}
      {hasSignal ? (
        <div className="mt-3 flex flex-wrap gap-4 text-sm" data-accuracy-scope="brokerage">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span className="font-semibold">{earned}</span>
            <span className="text-muted-foreground">{earned === 1 ? "kind of work runs on its own" : "kinds of work run on their own"} across the brokerage</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Gauge className="h-4 w-4 text-amber-600" />
            <span className="font-semibold">{supervised}</span>
            <span className="text-muted-foreground">{supervised === 1 ? "kind of work a person approves" : "kinds of work a person approves"} across the brokerage</span>
          </span>
          {gathering > 0 && (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="font-semibold">{gathering}</span>
              <span>still being measured</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5" data-accuracy-held={heldMark}>
            <PauseCircle className={`h-4 w-4 ${heldCounted && held > 0 ? "text-red-600" : "text-muted-foreground"}`} />
            {heldCounted ? <span className="font-semibold">{held}</span> : null}
            <span className="text-muted-foreground">{heldCounted ? heldWords : heldUnavailable}</span>
          </span>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" data-accuracy-held={heldMark}>
          Still learning — no domain has enough prediction history yet to earn autonomous action.
          {heldCounted ? (held > 0 ? ` ${held} ${heldWords}.` : "") : ` ${heldUnavailable}.`}
        </p>
      )}
    </div>
  )
}


// TOMBSTONE: app/dashboard/admin/command-center/allocation-card.tsx merged here (its one importer); this file is the survivor.
/**
 * RESOURCE ALLOCATION card (wave 106, lane 106A) — the ONE Command Center surface for the allocation
 * recommender (lib/kernel/resource-allocation.ts). "Not automatically at first. Recommendation mode
 * first." (owner): it lists the OPEN recommendations (lead assignment / marketing budget) awaiting a
 * human and links to the Manager Trust page where the improvement-proposals panel decides them. Read
 * only; the page gates the render to the tenant-admin roster (isAdminOrBroker) — agents never see it.
 */

const KIND_LABEL: Record<AllocationBoard["latest"][number]["kind"], string> = {
  lead_assignment: "Lead assignment",
  marketing_allocation: "Marketing budget",
}

function AllocationCard({ board }: { board: AllocationBoard }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center justify-between gap-x-3 text-base">
          <span className="flex items-center gap-2"><Scale className="h-4 w-4" /> Resource allocation — recommendation mode</span>
          <Link href="/dashboard/admin/manager-trust" className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Decide on Manager Trust →</Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {board.degraded ? (
          // Wave 147 (lane 147H): `degraded` = improvement_proposals absent; m709 is APPLIED LIVE, so this is the fallback
          // for a database missing the store — said as such (it read "not available yet").
          <p className="text-muted-foreground">The proposal store is missing from this database, so recommendations are not being recorded — platform staff apply migration m709 to restore it.</p>
        ) : board.open === 0 ? (
          <p className="text-muted-foreground">No open recommendations. The chain runs on every routed lead and records only a held lead or a pick that differs from your rules.</p>
        ) : (
          <>
            <p>
              <span className="font-semibold">{board.open}</span> awaiting a decision ·{" "}
              {board.byKind.lead_assignment} lead assignment · {board.byKind.marketing_allocation} marketing budget
            </p>
            <ul className="space-y-1">
              {board.latest.map((r) => (
                <li key={r.id} className="rounded border bg-muted/20 px-2 py-1">
                  <span className="text-xs uppercase text-muted-foreground">{KIND_LABEL[r.kind]} · {plainLabel(STATUS_LABEL, r.status)}</span>
                  <div>{r.summary || r.subjectKey}</div>
                </li>
              ))}
            </ul>
          </>
        )}
        {/* THE MARKETING DOOR — a budget question, answered as a proposal (never spent here). */}
        {/* Wraps at 360 (lane FA: the Recommend button ran past the card's edge). */}
        <form action={recommendMarketingAllocationFormAction} className="flex flex-wrap items-center gap-2 pt-1">
          <label htmlFor="allocation-budget" className="text-xs text-muted-foreground">Recommend a split for $</label>
          <input id="allocation-budget" name="budgetUsd" type="number" min={1} step={50} defaultValue={2000} className="h-8 w-28 rounded border bg-background px-2 text-sm" />
          <button type="submit" className="h-8 rounded border px-3 text-xs hover:bg-muted">Recommend</button>
        </form>
        <p className="text-xs text-muted-foreground">Nothing here is applied until a person approves it. To let it act on its own, approve a resource-allocation policy change on Manager Trust.</p>
      </CardContent>
    </Card>
  )
}


export const metadata = {
  title:       "Command Center",
  description: "What needs you right now: ranked decisions, the AI managers' work and the approval queue.",
}

/**
 * Agent Command Center — the operator surface over the multi-manager runtime.
 * Auth-gated (admin/broker/superadmin); superadmin sees platform-wide, others
 * are scoped to their brokerage. All data via loadCommandCenter() — no mock data.
 */
export default async function CommandCenterPage({ searchParams }: { searchParams: Promise<{ view?: string; authority?: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")
  const { view, authority: authorityParam } = await searchParams

  const { data: userData } = await supabase
    .from("users")
    .select("user_type, platform_role, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const userType    = userData?.user_type ?? "agent"
  const brokerageId = userData?.brokerage_id ?? undefined
  // PLATFORM SCOPE — resolved from BOTH identity columns, and this page has ~13
  // decisions hanging off it. Every one of them used to read
  // `userType === "superadmin"`, which is FALSE for the platform's only
  // superadmin (user_type='admin', platform_role='superadmin'). The consequence
  // was not a refusal — it was a SILENT DOWNGRADE: the owner passed the
  // admin/broker entry gate, then got the brokerage slice of the Command Center
  // (their own brokerage's queue, Trust Meter, QBR) and the header said "Your
  // brokerage". Platform-wide scope was never once granted on this surface.
  // Same shape as public.is_platform_admin() in RLS and requireSuperadmin() in
  // lib/auth/platform-guard.ts — see app/actions/vendor-budget.ts:136-147.
  // ONE DEFINITION (owner ruling 1, 2026-08-24): the both-columns test was spelled
  // out here. Survivor: lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity.
  const isSuperadmin = isPlatformSuperadminIdentity(userType, userData?.platform_role)
  // TIER PARITY (owner rule): the Command Center — the feed, the Trust Meter,
  // Earned Autonomy — is for the tenancy's PRINCIPAL, whatever shape the
  // tenancy has. A solo agent IS their own broker; a team lead governs a team
  // signup. Only brokerage/multi_location tiers require the broker/admin seat.
  // ONE RULE (wave 159 round QZ, integrator, from lane FC's cross-lane note): the entry verdict — the admin roster, the C34
  // hierarchy on a multi-location tenant (wave 150, lane 150DAC), and the tier (a solo_agent tenant's seat; a team tenant's
  // team lead by teams.team_lead_id = the session's users.id) — is lib/kernel/command-center-entry.ts
  // resolveCommandCenterEntry, the same function the menu's badge route asks, so the menu never offers what this page refuses.
  // The inline copy that lived here let a missing tenant row or a NULL plan_tier decay to "solo_agent" and admit any seat; the
  // shared rule grants nothing for an unknown tier (fail closed — only a refused read was closed here before).
  const entry = await resolveCommandCenterEntry(
    createServiceClient(),
    { userId: user.id, userType, platformRole: userData?.platform_role, brokerageId },
  )
  const mayEnter = entry.mayEnter
  const viewerScope = entry.viewerScope
  // The tenant's plan tier — read once by the entry rule: the page's role shape (wave 159, 159K1) reuses it.
  const planTier = entry.planTier
  const planTierRefused = entry.planTierRefused
  // WAVE 159 round QZ (lane FA — the reviewer: "Larkhaven Realty Group appears nowhere on the page"): the tenant's name for the
  // masthead. A refused read names nobody.
  let tenantName: string | null = null
  if (!isSuperadmin && brokerageId) {
    const { data: brk, error: brkErr } = await createServiceClient().from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
    if (brkErr) console.error(`[command-center] tenant name read refused: ${brkErr.message}`)
    tenantName = String((brk as { name?: string | null } | null)?.name ?? "").trim() || null
  }
  if (!mayEnter) return <RoleGateNotice surface="The Command Center" audience="brokerage admins and team leads" viewerRole={userTypeLabel(userType).toLowerCase()} elsewhere="your approvals are under Approvals in the menu" />

  // Resolve the egress scope so the surface shows the right slice. superadmin = platform-wide (no
  // scope). For everyone else, resolve their office (agents.location_id) + team so a multi-location
  // admin is scoped to their location while broker/broker_admin see all locations.
  let locationId: string | null = null
  let teamId: string | null = null
  if (!isSuperadmin && brokerageId) {
    const { data: agentRow } = await supabase
      .from("agents").select("location_id, team_id").eq("user_id", user.id).eq("brokerage_id", brokerageId).maybeSingle()
    locationId = (agentRow as any)?.location_id ?? null
    teamId = (agentRow as any)?.team_id ?? null
  }
  // WAVE 150 (lane 150DAC — lane 150C Outside-lane #4): on a MULTI-LOCATION tenant the scope is the C34 hierarchy
  // (resolveViewerHierarchy: seesAllLocations = scope.aggregate, otherwise the offices / teams the viewer leads) —
  // users.user_type never widens a multi-location row. A single-office tenant keeps the ladder. The ids are the
  // SESSION's (gate passed above); the reader fails closed to own work and says why.
  let scopeRefusal: string | null = null
  let multiLocation = false
  let baseScope: ReturnType<typeof resolveEgressScope> | undefined
  if (viewerScope && brokerageId) {
    // Single-office tenant: the ladder with the agent row's office / team (byte-identical to before). Multi-location
    // or a refused read: the reader's own answer (hierarchy, or own work with the reason).
    baseScope = viewerScope.multiLocation || viewerScope.refusal
      ? viewerScope.scope
      : resolveEgressScope({ userType, userId: user.id, brokerageId, locationId, teamId })
    scopeRefusal = viewerScope.refusal
    multiLocation = viewerScope.multiLocation
  }

  // A brokerage-wide viewer may DRILL DOWN to one office/team/agent via ?view=. A narrower viewer
  // (location admin / team lead / agent) cannot widen scope — their base scope caps what they see.
  // WAVE 150 (lane 150DAC, C34): a hierarchy head of SEVERAL offices / teams may drill into ONE of their own
  // (the options are only their own ids, so a URL can never widen past the base scope).
  // WAVE 159 (lane 159K1 — "multi-office owner with office filter, no cross-office detail leak to office brokers"): the
  // drill-down is ALSO cut to the 159A0 list scope (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope — the SESSION
  // viewer, read once). A refused scope holds the filter entirely (fail closed); a narrower one offers only its own offices,
  // teams and people, so neither the menu nor a hand-typed ?view= can open another office's detail.
  let listScope: AgentWorkListScope | null = null
  let listScopeRefusal: string | null = null
  if (!isSuperadmin && brokerageId) {
    const ls = await resolveAgentWorkListScope(createServiceClient(), { userId: user.id, brokerageId, userType })
    if (ls.ok) listScope = ls.scope
    else listScopeRefusal = ls.error
  }
  const ownOffices = baseScope?.kind === "location" ? (baseScope.locationIds ?? []) : []
  const ownTeams = baseScope?.kind === "location" || baseScope?.kind === "team" ? (baseScope.teamIds ?? []) : []
  const narrowSwitch = ownOffices.length + ownTeams.length > 1
  const canSwitch = !!brokerageId && !listScopeRefusal && (!baseScope || baseScope.kind === "brokerage" || narrowSwitch)
  let effectiveScope = baseScope
  let currentView = "all"
  const scopeOptions: import("./scope-switcher").ScopeOption[] = [{ value: "all", label: narrowSwitch ? `All of ${baseScope ? describeScope(baseScope).toLowerCase() : "my scope"}` : "Whole brokerage" }]

  if (canSwitch && brokerageId) {
    const NONE = "00000000-0000-0000-0000-000000000000"
    const [{ data: locs, error: locErr }, { data: teams, error: teamErr }, { data: agentsList, error: agentErr }] = await Promise.all([
      narrowSwitch && ownOffices.length === 0
        ? Promise.resolve({ data: [] as any[], error: null })
        : (narrowSwitch
            ? supabase.from("locations").select("id, name").eq("brokerage_id", brokerageId).in("id", ownOffices.length ? ownOffices : [NONE])
            : supabase.from("locations").select("id, name").eq("brokerage_id", brokerageId)).order("name").limit(100),
      narrowSwitch
        ? supabase.from("teams").select("id, name").eq("brokerage_id", brokerageId).in("id", ownTeams.length ? ownTeams : [NONE]).order("name").limit(100)
        : supabase.from("teams").select("id, name").eq("brokerage_id", brokerageId).order("name").limit(100),
      narrowSwitch
        ? Promise.resolve({ data: [] as any[], error: null })
        : supabase.from("agents").select("user_id, users(first_name, last_name)").eq("brokerage_id", brokerageId).not("user_id", "is", null).limit(200),
    ])
    const optErr = locErr ?? teamErr ?? agentErr
    if (optErr) console.error(`[command-center] drill-down options read refused — fewer options shown: ${optErr.message}`)
    for (const l of (locs ?? []) as any[]) scopeOptions.push({ value: `location:${l.id}`, label: `Office — ${l.name}` })
    for (const t of (teams ?? []) as any[]) scopeOptions.push({ value: `team:${t.id}`, label: `Team — ${t.name}` })
    for (const a of (agentsList ?? []) as any[]) {
      const displayName = [(a.users as any)?.first_name, (a.users as any)?.last_name].filter(Boolean).join(" ")
      scopeOptions.push({ value: `agent:${a.user_id}`, label: `Agent — ${displayName || "name not recorded"}` })
    }
    // Cut to the list scope BEFORE a ?view= is validated against the offered options.
    // (Platform staff have no tenant list scope; their drill-down is unchanged.)
    if (!isSuperadmin) scopeOptions.splice(0, scopeOptions.length, ...commandCenterScopeOptions(scopeOptions, listScope))

    // Apply a valid drill-down only if it matches an offered option (prevents scope-escalation via URL).
    if (view && scopeOptions.some((o) => o.value === view)) {
      currentView = view
      const [kind, id] = view.split(":")
      if (kind === "location") effectiveScope = resolveEgressScope({ userType: "admin", userId: user.id, brokerageId, locationId: id })
      else if (kind === "team") effectiveScope = resolveEgressScope({ userType: "team_lead", userId: user.id, brokerageId, teamId: id })
      else if (kind === "agent") effectiveScope = resolveEgressScope({ userType: "agent", userId: id, brokerageId })

      // ACTING-AS AUDIT (concierge §1.2) — a principal assuming a
      // subordinate's view is legitimate (troubleshooting, coaching) but
      // NEVER silent: every assumed view lands on the ledger. Best-effort.
      if (kind === "agent" || kind === "team") {
        const actingAsSvc = createServiceClient()
        await sentinelWrite(actingAsSvc, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
          brokerageId: brokerageId,
          entityType: kind,
          entityId: id,
          event: "acting_as_view",
          actorUserId: user.id,
          metadata: { surface: "command_center", viewer_role: userType },
        }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "acting_as_view_audit", brokerageId, reason: "acting-as audit is best-effort by design (never blocks the view); a loss is ledgered, never silent" })
      }
    }
  }

  const scopeWordsLabel = effectiveScope
    ? describeScope(effectiveScope)
    : (isSuperadmin ? "Platform — all brokerages" : "Your brokerage")

  // WAVE 159 round QZ (lane QU0 — the round-Z review: "Showing: This location — office admin pinned to 0000c101-…"). The
  // hierarchy's basis keeps ids for its proofs; the "Showing:" line prints NAMES (plainLabel's plainScopeBasis never prints a
  // UUID). Names come from the list scope's office names and one tenant-scoped team read; a refused read is logged and leaves
  // "an office" / "a team" — never the id.
  const scopeNames: Record<string, string> = { ...(listScope?.officeNames ?? {}) }
  // WAVE 159 round QZ (lane FA): the offices / teams this view and the base scope cover are named too — the pill, the Viewing
  // select and the "Showing:" line say "Harbor Office", never "One office" (plain-label.ts namedScopeLabel).
  const idsOf = (sc: typeof baseScope) => sc ? {
    offices: [...new Set([...(sc.locationIds ?? []), ...(sc.locationId ? [sc.locationId] : [])])],
    teams: [...new Set([...(sc.teamIds ?? []), ...(sc.teamId ? [sc.teamId] : [])])],
  } : { offices: [] as string[], teams: [] as string[] }
  const effIds = idsOf(effectiveScope), baseIds = idsOf(baseScope)
  const basisIds = [...new Set([
    ...(baseScope?.basis ?? []).flatMap((b) => b.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? []),
    ...effIds.offices, ...effIds.teams, ...baseIds.offices, ...baseIds.teams,
  ])]
  const unnamed = basisIds.filter((id) => !scopeNames[id])
  if (brokerageId && unnamed.length) {
    const [{ data: nLocs, error: nLocErr }, { data: nTeams, error: nTeamErr }] = await Promise.all([
      supabase.from("locations").select("id, name").eq("brokerage_id", brokerageId).in("id", unnamed),
      supabase.from("teams").select("id, name").eq("brokerage_id", brokerageId).in("id", unnamed),
    ])
    const nErr = nLocErr ?? nTeamErr
    if (nErr) console.error(`[command-center] office / team names read refused — the scope line says "an office" / "a team": ${nErr.message}`)
    for (const r of [...((nLocs ?? []) as Array<{ id: string; name: string | null }>), ...((nTeams ?? []) as Array<{ id: string; name: string | null }>)]) {
      if (r?.id && String(r.name ?? "").trim()) scopeNames[r.id] = String(r.name).trim()
    }
  }
  const nameScope = (sc: typeof baseScope, fallback: string, agentName: string | null = null) => sc
    ? namedScopeLabel({ kind: sc.kind, officeIds: idsOf(sc).offices, teamIds: idsOf(sc).teams, agentName }, scopeNames, fallback)
    : fallback
  const viewedAgent = currentView.startsWith("agent:")
    ? (scopeOptions.find((o) => o.value === currentView)?.label.replace(/^Agent — /, "") ?? null)
    : null
  const scopeLabel = nameScope(effectiveScope, scopeWordsLabel, viewedAgent && viewedAgent !== "name not recorded" ? viewedAgent : null)
  // The first Viewing option of a head of several offices / teams names them ("All of North office and South office").
  if (narrowSwitch && scopeOptions[0]?.value === "all" && baseScope) {
    scopeOptions[0] = { ...scopeOptions[0], label: `All of ${nameScope(baseScope, describeScope(baseScope).toLowerCase())}` }
  }
  // The scope's own name is said ONCE: the label carries it, so the reasons say "this office" / "this team".
  // THE REASON NAMES THE OFFICE WHEN THE PILL DOES NOT (wave 159 round QZ pass 9k, lane WK2 — the review, office broker at 390:
  // "'Yours because you are its managing broker' has no office named before 'its'; only the dropdown names it"). With a Viewing
  // filter the masthead pill names the role only (ExceptionsFirstPanel scopeFilter, lane WK), so no label carries the name and
  // the reason must: "Yours because you are managing broker of Harbor Office." — the page's one in-page statement of the office
  // (WK rule 5: the shell's banner plus at most one). Without a filter the pill names it and the reason keeps "its" / "it".
  const pillNamesScope = !(scopeLabel && canSwitch)
  const labelNames = (!pillNamesScope ? [] : effectiveScope?.kind === "location" ? effIds.offices : effectiveScope?.kind === "team" ? effIds.teams : [])
    .map((id) => scopeNames[id]).filter((n): n is string => !!n)
  const scopeBasisWords = basisOnce(plainScopeBasis(baseScope?.basis, scopeNames), labelNames, effectiveScope?.kind === "team" ? "team" : "office").slice(0, 2)

  // PLATFORM IS ASKED FOR, NOT INFERRED FROM AN ABSENT ID. This used to read
  // `brokerageId: isSuperadmin ? undefined : brokerageId`, and loadCommandCenter
  // applied every one of its seven tenant predicates only `if (brokerageId)` on a
  // SERVICE client. The entry gate above is isAdminOrBroker(user_type), which never
  // consults brokerage_id — so a NON-superadmin broker/admin whose
  // users.brokerage_id is NULL produced the SAME undefined the superadmin does and
  // would have read every brokerage's approval queue, proposed client messages and
  // ad-spend proposals. CLAUDE.md §4: the gate that cannot run must refuse.
  //
  // Identity semantics on public.users are UNCHANGED — the platform discriminator
  // is still `platform_role`, resolved above. Only the meaning of an absent
  // brokerage_id changes, from "all tenants" to "refuse".
  let data: Awaited<ReturnType<typeof loadCommandCenter>>
  try {
    data = await loadCommandCenter({
      ...(isSuperadmin
        ? { platform: { reason: "platform_role='superadmin' — the platform-wide Command Center" } }
        : { brokerageId }),
      scope: effectiveScope,
      limit: 100,
      viewerUserId: user.id,
    })
  } catch (e) {
    if (!isTenantScopeRefusal(e)) throw e
    // Honest refusal rather than a fabricated empty queue: "nothing is waiting on
    // a human" is a claim, and an unscoped viewer has not earned it.
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Command Center</h1>
        <p className="text-sm text-red-700">
          Your account has no brokerage assigned and no platform role, so this queue cannot be
          scoped. Nothing is shown rather than showing another brokerage&apos;s work. Ask an
          administrator to set your brokerage.
        </p>
      </div>
    )
  }

  // THE LAST-VISIT WRITER (wave 137, m741): AFTER the loader read the previous visit for "since your last
  // visit", stamp this one — the SESSION user only, tenant-pinned. A refused write is logged, never fatal.
  if (brokerageId && !isSuperadmin) {
    const { recordDashboardVisit } = await import("@/lib/kernel/exceptions-first")
    const visit = await recordDashboardVisit(createServiceClient(), { userId: user.id, brokerageId })
    if (!visit.ok) console.error(`[command-center] last-visit not recorded: ${visit.error}`)
  }

  // MANAGER TRUST IS BROKERAGE-WIDE (wave 159 round QZ pass 9k, lane WK2 — the review, office broker and team lead: the page says
  // the brokerage-wide areas are hidden from this view, then shows Manager trust counts "across the brokerage"). Measured: its
  // record reads agent_client_messages by brokerage_id alone (lib/kernel/outcome-learning.ts computeManagerTrust selects
  // agent_kind, status, approved_by, send_error — no office, team or agent column), the accuracy glance reads the tenant alone
  // (loadAccuracyGateReport(brokerageId)) and a standing permission covers the whole tenant. Nothing it holds can be cut to one
  // office or team, so the page's EXISTING rule applies — the one the loader states for every brokerage-wide aggregate
  // (lib/kernel/command-center.ts loadCommandCenter: `brokerageWide = !scope || scope.kind === "brokerage"`, withheld from a
  // narrower scope): a narrower view does not load the counts or draw them, and the "not shown in this view" note names it
  // (ExceptionsFirstPanel pageWithheld). Who may see what is unchanged: the same view already withholds every area that covers the
  // whole brokerage. A seat holding standing permissions keeps the door to revoke them (below).
  const trustScoped = !!effectiveScope && effectiveScope.kind !== "brokerage"
  // THE TRUST METER — per-manager human-approval rates + the broker's own rejection
  // reasons (outcome learning made visible; brokerage scope only).
  const trust = brokerageId && !isSuperadmin && !trustScoped
    ? await computeManagerTrust(brokerageId).catch(() => null)
    : null

  // DEAL PLAY LIFT — did the AI-team play move listings? Honest by construction:
  // "still learning" until both cohorts clear the sample gate (never a thin-data claim).
  const lift = brokerageId && !isSuperadmin
    ? await loadDealPlayLift(createServiceClient(), brokerageId).catch(() => null)
    : null

  // EARNED AUTONOMY — the grant ledger beside the Trust Meter (broker/admin
  // only; the action enforces the role — a non-granting viewer sees nothing).
  const earned = brokerageId && !isSuperadmin
    ? await listEarnedAutonomyAction().catch(() => null)
    : null

  // POLICY DECISIONS — the amber/red verdict ledger beside the earned block
  // (REVIEW_ROLES inside the action — the TC named as approver sees their own
  // queue). Read-only: resolution lives on the signals feed (manager_signals).
  const policyDecisions = brokerageId && !isSuperadmin
    ? await listPolicyDecisionsAction().catch(() => null)
    : null

  // AUTONOMY-ACCURACY GLANCE — the governance mirror: autonomy is EARNED by
  // measured prediction accuracy, not toggled. The full per-domain report lives
  // on Manager Trust; this compact glance puts it on the operator's one screen.
  let autonomyAccuracy: import("@/lib/managers/accuracy-gate").AutonomyAccuracySummary | null = null
  // Tenant-wide counts: not loaded for a narrower view (trustScoped above).
  if (brokerageId && !isSuperadmin && !trustScoped) {
    try {
      const { loadAccuracyGateReport, loadAccuracyHoldRollup, summarizeAutonomyAccuracy } =
        await import("@/lib/managers/accuracy-gate")
      const [verdicts, holds] = await Promise.all([
        loadAccuracyGateReport(brokerageId),
        loadAccuracyHoldRollup(brokerageId, 30),
      ])
      autonomyAccuracy = summarizeAutonomyAccuracy(verdicts, holds)
    } catch { /* the glance is additive — never blocks the Command Center */ }
  }

  // YOUR AI TEAMMATES — the tenant's own chartered identities on the manager
  // bench (the action enforces tier-parity principal access; others see nothing).
  const teammates = brokerageId && !isSuperadmin
    ? await listAiTeammatesAction().catch(() => null)
    : null

  // QUARTERLY BUSINESS REVIEW + adoption pulse — the principal's 90-day read
  // (the action enforces tier-parity principal access; others see nothing).
  const qbr = brokerageId && !isSuperadmin
    ? await getQuarterlyReviewAction().catch(() => null)
    : null

  // COVERAGE MODE — who's away, who covers, until when (principal surface).
  let coverageAgents: import("./coverage-card").CoverageAgentOption[] = []
  let activeCoverages: import("./coverage-card").ActiveCoverage[] = []
  if (qbr?.ok && brokerageId) {
    try {
      const svc = createServiceClient()
      const { data: ags } = await svc.from("agents")
        .select("id, user_id, covering_agent_id, coverage_until")
        .eq("brokerage_id", brokerageId).eq("is_active", true).limit(100)
      const userIds = ((ags ?? []) as any[]).map((a) => a.user_id).filter(Boolean)
      const { data: us } = userIds.length > 0
        ? await svc.from("users").select("id, first_name, last_name").in("id", userIds)
        : { data: [] }
      const nameByUser = new Map(((us ?? []) as any[]).map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || "Agent"]))
      const nameByAgent = new Map(((ags ?? []) as any[]).map((a) => [a.id, (a.user_id && nameByUser.get(a.user_id)) || "Agent"]))
      coverageAgents = ((ags ?? []) as any[]).map((a) => ({ agentId: a.id, name: nameByAgent.get(a.id) ?? "Agent" }))
      activeCoverages = ((ags ?? []) as any[])
        .filter((a) => a.covering_agent_id && a.coverage_until && new Date(a.coverage_until).getTime() > Date.now())
        .map((a) => ({ awayAgentId: a.id, awayName: nameByAgent.get(a.id) ?? "Agent", coveringName: nameByAgent.get(a.covering_agent_id) ?? "Agent", until: a.coverage_until }))
    } catch { /* coverage panel is additive */ }
  }

  // ACTING-AS LOG — the assumed-view audit trail made visible (last 14d).
  let actingAsRows: import("./acting-as-log").ActingAsRow[] = []
  // A refused read is SAID (wave 159 round QZ, fix lane FQ1 — CLAUDE.md §3: supabase-js resolves refusals): it rendered as
  // "No one assumed another member's view", the same words as a read that found nothing.
  let actingAsRefused = false
  if (qbr?.ok && brokerageId) {
    try {
      const svc = createServiceClient()
      const since14 = new Date(Date.now() - 14 * 86_400_000).toISOString()
      const { data: views, error: viewsError } = await svc.from("lifecycle_events")
        .select("actor_user_id, entity_type, entity_id, created_at")
        .eq("brokerage_id", brokerageId)
        .eq("event_type", "acting_as_view")
        .gte("created_at", since14)
        .order("created_at", { ascending: false })
        .limit(10)
      const ids = Array.from(new Set(((views ?? []) as any[]).flatMap((v) => [v.actor_user_id, v.entity_type === "agent" ? v.entity_id : null]).filter(Boolean)))
      const { data: names } = ids.length > 0
        ? await svc.from("users").select("id, first_name, last_name").in("id", ids)
        : { data: [] }
      if (viewsError) actingAsRefused = true
      const nameById = new Map(((names ?? []) as any[]).map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || "Member"]))
      actingAsRows = ((views ?? []) as any[]).map((v) => ({
        actorName: nameById.get(v.actor_user_id) ?? "A principal",
        // Never a raw id on screen (the round-QZ rule): a team the log does not name reads "a team".
        targetLabel: v.entity_type === "agent" ? (nameById.get(v.entity_id) ?? "an agent") : "a team",
        at: v.created_at,
      }))
    } catch { actingAsRefused = true }
  }

  // MISSIONS (wave 104, lane 104F) — the durable objectives the OS owns, with the attention set
  // (BLOCKED / APPROVAL_REQUIRED / ESCALATED) up front and the decide / block / create doors
  // (app/actions/missions.ts, tenant from the session). TENANT-ADMIN ROSTER ONLY (isAdminOrBroker ⇔
  // TENANT_ADMIN_USER_TYPES): a solo agent or a team lead entering through tier parity does not
  // get it, and agents never see it. A refused read is rendered as a refusal, never as "no missions".
  const missions = brokerageId && !isSuperadmin && isAdminOrBroker({ user_type: userType })
    ? await listMissionsAction().catch(() => null)
    : null
  const missionManagers = (Object.keys(MANAGERS) as ManagerKey[]).map((key) => ({ key, label: MANAGERS[key].label }))

  // PER-TENANT AUTONOMY HALT — if platform staff paused this brokerage's autonomous AI, say so
  // honestly, up top, with the staff-entered reason (the same state the dispatch gate enforces).
  const tenantHalt = brokerageId && !isSuperadmin
    ? await loadTenantAutonomyHalt(brokerageId).catch(() => null)
    : null

  // FINISH YOUR SETUP (round 42) — the critical-setup meter for the tenancy's
  // principal: per-category % over the registry of items whole engines no-op
  // without (markets → scrape pipeline, assignment rules → Engine 2, providers
  // → egress, …). Server-composed from real tables; dismissals are UI-only.
  // WAVE 159 round QZ (lane QU0): only the tenant's PRINCIPAL, viewing the whole brokerage, is shown the tenant's setup and the
  // quarterly review (seesTenantSetupChecklist) — an office broker or a team lead saw "Finish your setup 33%" with the
  // brokerage's billing / seats / territory steps their seat cannot do. The base scope decides, never a drill-down.
  const tenantPrincipalView = seesTenantSetupChecklist({ userType, scopeKind: baseScope?.kind ?? null, isPlatform: isSuperadmin })
  let setupReadiness: import("@/lib/onboarding/critical-setup").CriticalSetupReadiness | null = null
  if (brokerageId && !isSuperadmin && tenantPrincipalView) {
    try {
      const { loadCriticalSetupFacts, composeSetupReadiness } = await import("@/lib/onboarding/critical-setup")
      const facts = await loadCriticalSetupFacts(createServiceClient(), { brokerageId })
      setupReadiness = composeSetupReadiness({ role: "brokerage_admin", facts })
    } catch { /* the meter is additive — never blocks the Command Center */ }
  }

  // THE ROLE SHAPE (wave 159, 159K1) — solo agent and assistant, team leader, brokerage with office staff, multi-office owner
  // (with the office filter above) or office broker — from the facts this page already resolved, never from a URL.
  const roleShape = commandCenterRoleShape({
    isPlatform: isSuperadmin,
    planTier,
    multiLocation,
    listScopeKind: listScope?.kind ?? null,
    leadsTeam: userType === "team_lead" || baseScope?.kind === "team",
  })

  // THE DECISION RAIL AND THE WORKSPACES (wave 159 round Z, lane ZC — Z01 / Z02). Both are decided HERE, from the SESSION's seat:
  // the rail holds only decisions this seat may act on — cards with Approve / Edit / Reject for the roster the decision door
  // itself admits, and COUNTS for a seat that may not decide (and for platform staff), never a draft (decisionRailFor); the
  // workspaces are the pages already in this seat's own menu, never a page the menu withholds (commandCenterWorkspaces over
  // getNavigationForRole), each with the live count the loader already read for this seat's scope (counts, not content).
  // THE DELEGATED DECISIONS AND THE AUTHORITY INSPECTOR (wave 159 round QZ, lane QA — directive §2 and §13): the client messages
  // THIS person may decide, judged server-side by the one delegated-authority rule the decision door re-applies at execution
  // (lib/kernel/approval-authority.ts listDecisionCardsForActor), and the read-only "who may decide" answer for a chosen kind of
  // decision (inspectDecisionAuthority). Tenant and person from the SESSION. Without the cards the rail keeps the roster rule and
  // the door still re-checks every decision; a refused inspection is SAID.
  // WHAT THIS SEAT DECIDES ON THE APPROVALS PAGE (wave 159 round QZ pass 8, lane VE — the review, team lead: "Decisions for you 0"
  // and "Follow only" for a newsletter the lead may decide at /approvals). For a seat outside the Command Center door's roster, the
  // Approvals page's OWN checks are asked — never run — for each waiting newsletter, blog post, podcast episode and ad
  // (lib/kernel/approval-queue-aggregator.ts approvalsPageDecidableIds: viewerMayDecide, and an ad's requirePublishApprover), and
  // what they admit is counted as this seat's, with that page as its door. No authority moves: the Command Center door still
  // refuses this seat, and the Approvals page still re-checks every decision. A check that cannot run claims nothing.
  let approvalsPage: string[] = []
  if (!isSuperadmin && brokerageId && !AGENT_ACTION_APPROVER_USER_TYPES.has(userType)) {
    const shared = data.pendingActions.filter((a) => a.queue === "newsletter" || a.queue === "blog" || a.queue === "podcast" || a.queue === "ad_creative")
    if (shared.length) {
      try {
        const { approvalsPageDecidableIds } = await import("@/lib/kernel/approval-queue-aggregator")
        approvalsPage = await approvalsPageDecidableIds({ userId: user.id, brokerageId, userType }, shared.map((a) => ({ id: a.id, queue: a.queue })))
      } catch (e) {
        console.error(`[command-center] approvals-page check refused — nothing is counted as yours there: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }
  let delegated: DelegatedDecisions | null = null
  let inspector: AuthorityInspectorView | null = null
  let controls: AuthorityControlsProps | null = null
  let routeOf: ((messageId: string) => Promise<string | null>) | null = null
  if (!isSuperadmin && brokerageId) {
    try {
      const authority = await import("@/lib/kernel/approval-authority")
      const svcA = createServiceClient()
      // Who the one selection routes a client message to (nothing recorded) — the next best action names them when it is not yours.
      routeOf = async (messageId) => {
        const sel = await authority.selectDecisionActor(svcA, { brokerageId, domain: "routine_message", resource: { kind: "client_message", id: messageId }, record: "none" }).catch(() => null)
        if (!sel?.ok) return null
        return sel.decided ? `${sel.decided.name} (${sel.decided.seatWords})` : "no one who may decide it is available right now"
      }
      const cards = await authority.listDecisionCardsForActor(svcA, { userId: user.id, brokerageId }, { onlyIds: data.pendingActions.filter((a) => a.queue === "client_message").map((a) => a.id) })
      if (cards.ok) delegated = { actionIds: cards.actionIds, cards: cards.cards }
      const keys = Object.keys(authority.DECISION_DOMAINS) as Array<keyof typeof authority.DECISION_DOMAINS>
      // THE KIND OF DECISION THAT WAITS ON THIS SEAT (wave 159 round QZ pass 9b, lane WF — the review, team lead: "Where it is
      // decided" read "Command Center decision cards" — the routine client-message door — beside "1 newsletter … is decided on the
      // Approvals page", and the hero's "a broker, the brokerage owner or an admin decides it"). With no ?authority= chosen, the
      // inspector opens on the domain of what waits on this seat: a newsletter, blog post, podcast episode or ad — the queues the
      // Approvals page decides (approvalsPage above) — is a marketing piece, DECISION_DOMAINS.campaign; otherwise routine messages.
      const chosen = keys.includes(authorityParam as never) ? (authorityParam as keyof typeof authority.DECISION_DOMAINS) : approvalsPage.length > 0 ? "campaign" : "routine_message"
      const general = await authority.inspectDecisionAuthority(svcA, { userId: user.id, brokerageId }, { domain: chosen })
      const act = authority.DECISION_DOMAINS[chosen].protectedActs[0] ?? null
      const guarded = act ? await authority.inspectDecisionAuthority(svcA, { userId: user.id, brokerageId }, { domain: chosen, act }) : null
      // The open escalations this person may act on — who each waits on, why, and since when (scoped by the door's own rule).
      const esc = await authority.listOpenEscalationsForActor(svcA, { userId: user.id, brokerageId })
      inspector = {
        domains: keys.map((k) => ({ key: k, label: authority.DECISION_DOMAINS[k].label })), chosen,
        general: general.ok ? general : null,
        protectedAct: act && guarded?.ok ? { words: guarded.actWords ?? "act on it", inspection: guarded } : null,
        refusal: general.ok ? null : `Who may decide could not be shown — ${general.reason}.`,
        escalations: esc.ok ? { items: esc.items, refusal: null } : { items: [], refusal: `The open escalations could not be shown — ${esc.reason}.` },
      }
      // What this person may RECORD: their own availability and backups, and (a seat that may sign) the AI ISA's standing grants.
      const ctl = await authority.loadAuthorityControls(svcA, { userId: user.id, brokerageId })
      if (ctl.ok) controls = { me: ctl.me, backupChoices: ctl.backupChoices, maySignGrants: ctl.maySignGrants, grants: ctl.grants, purposeChoices: ctl.purposeChoices, routineGrant: ctl.maySignGrants ? ctl.routineGrant : null, routineCovered: ctl.routineCovered, voiceDropGap: ctl.voiceDropGap }
    } catch {
      // Additive — the rail and the door stand without them; the inspector SAYS it could not answer rather than vanishing.
      inspector = { domains: [], chosen: "routine_message", general: null, protectedAct: null, refusal: "Who may decide could not be shown right now. Every decision is still checked when it is made." }
    }
  }
  // THE CARD DOOR'S ANSWER PER PIECE (wave 159 round QZ pass 11, lane YL — the integrator's ruling: the rail must agree with its
  // door; "each card draws Approve/Reject exactly when the one decision admits the viewer"). For every tenant seat, roster or not,
  // each waiting marketing piece is asked the card door's own check per outcome (lib/kernel/approval-sources.ts
  // pieceDecisionsAtCard → decideContentPieceApproval — asked, never run), with the SESSION seat and tenant. What it admits is
  // handed as a card drawing only those outcomes; a check that cannot run hands nothing and is said (fail closed).
  let pieces: PieceDecisions | null = null
  const noPieceChecked = (): PieceDecisions => Object.fromEntries(data.pendingActions.filter((a) => CONTENT_PIECE_QUEUES.has(a.queue as ContentQueue)).map((a) => [a.id, { approve: false, reject: false, approveWhy: null, unread: true as const }]))
  if (!isSuperadmin) {
    if (!brokerageId) pieces = noPieceChecked() // no tenant on the seat: the door would refuse every piece — nothing is offered
    else {
      try {
        pieces = await pieceDecisionsAtCard({ userId: user.id, brokerageId, userType }, data.pendingActions.map((a) => ({ id: a.id, queue: a.queue })))
      } catch (e) {
        console.error(`[command-center] card decision check refused — no piece is offered a button: ${e instanceof Error ? e.message : String(e)}`)
        pieces = noPieceChecked()
      }
    }
  }
  const railRead = decisionRailFor({ actions: data.pendingActions, userType, isPlatform: isSuperadmin, delegated, approvalsPage, pieces })
  // WHO DECIDES WHAT WAITS ON SOMEONE ELSE (lane YL): one clause per kind that waits, written from the code's role sets
  // (lib/kernel/approval-authority.ts commandCenterDecidersSentence) — never a typed roster. A sentence that cannot be written is
  // said as such, never replaced by a roster.
  const waitingOn = railRead.authority.waitingOnQueues ?? []
  let deciders: string | null = null
  if (waitingOn.length) {
    try {
      deciders = await (await import("@/lib/kernel/approval-authority")).commandCenterDecidersSentence(waitingOn)
    } catch (e) {
      console.error(`[command-center] who-decides sentence could not be written: ${e instanceof Error ? e.message : String(e)}`)
      deciders = "Who decides these could not be named right now. Every decision is still checked when it is made."
    }
  }
  const rail = { ...railRead, authority: { ...railRead.authority, deciders } }
  // "Where it is decided" reads the SAME rail (wave 159 round QZ pass 9, lane WC — the review, team lead: the inspector said
  // "Command Center decision cards" while the hero's door was the Approvals page): what this seat decides on the Approvals page is
  // named there too. The rule, the reason and the people open on arrival when the viewer chose a kind of decision (?authority=).
  // Only on the domain those items belong to (lane WF): the Approvals page's queues are marketing pieces (DECISION_DOMAINS.campaign);
  // "What waits on you now … is decided on the Approvals page" under the client-message door said two doors for one question.
  if (inspector) inspector = { ...inspector, open: !!authorityParam, approvalsPageKinds: inspector.chosen === "campaign" ? (rail.authority.approvalsPage?.kinds ?? null) : null }
  // THE NEXT BEST ACTION'S VERDICT is the rail's (lane QU0 cross-lane: the dark card said "Decide now" while the rail said a broker
  // decides the same item) — "Decide now" exactly when the rail holds this viewer's card for one of the item's drafts. Only where
  // the inspector renders below: "See who decides" links to it, so without it (platform staff) the card keeps its own door.
  const topItem = data.exceptionsFirst?.exceptions[0] ?? null
  let verdict = inspector ? nextActionVerdictFor({ item: topItem, rail, approvalsPage }) : null
  if (verdict && !verdict.mayDecide && routeOf) {
    const firstMessage = (topItem?.evidence.ids ?? []).find((id) => data.pendingActions.some((a) => a.id === id && a.queue === "client_message"))
    if (firstMessage) verdict = { ...verdict, decidedBy: await routeOf(firstMessage) }
  }
  const ownNavigation = getNavigationForRole(toCanonicalRoles([userType]))
  const workspaceLinks = commandCenterWorkspaces(ownNavigation, { leadDesk: LEAD_DESK_USER_TYPES.has(userType), platform: isSuperadmin })

  // YOUR AGENTS (wave 159 round QZ, lane FR-A — the review, team lead: "the team lead's own board shows nothing about the team's
  // agents, pipeline or activity"; office broker: "no office agents"). The adoption pulse for the agents of the viewer's OWN list
  // scope (the 159A0 resolver above, from the SESSION — a team lead's team, an office broker's offices), never the tenant's. The
  // tenant's principal keeps it in the quarterly review below. The viewer is not listed as their own stall. A refused read is said.
  let agentPulse: { pulse: import("@/lib/intelligence/adoption-pulse").PulseEntry[]; refused: boolean; unit: "team" | "office" } | null = null
  if (brokerageId && !isSuperadmin && !tenantPrincipalView && listScope && (listScope.kind === "teams" || listScope.kind === "offices")) {
    const unit = listScope.kind === "teams" ? "team" as const : "office" as const
    const scopedAgentIds = listScope.agentIds
    if (scopedAgentIds.length === 0) agentPulse = { pulse: [], refused: false, unit }
    else {
      const svcP = createServiceClient()
      const { data: ags, error: agErr } = await svcP.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).eq("is_active", true).in("id", scopedAgentIds)
      if (agErr) {
        console.error(`[command-center] your agents read refused: ${agErr.message}`)
        agentPulse = { pulse: [], refused: true, unit }
      } else {
        const { loadAdoptionPulse } = await import("@/lib/intelligence/quarterly-review-loader")
        const others = ((ags ?? []) as Array<{ id: string; user_id: string | null }>).filter((a) => a.user_id !== user.id)
        const r = await loadAdoptionPulse(svcP, others)
        if (!r.ok) console.error(`[command-center] your agents pulse refused: ${r.error}`)
        agentPulse = r.ok ? { pulse: r.pulse, refused: false, unit } : { pulse: [], refused: true, unit }
      }
    }
  }
  // The next steps are pages already in this seat's own menu (never a page the menu withholds).
  const ownHref = (pred: (href: string) => boolean): string | null => {
    const walk = (items: ReadonlyArray<{ href?: string; children?: ReadonlyArray<unknown> }>): string | null => {
      for (const it of items) {
        if (it.href && pred(it.href)) return it.href
        const inner = it.children ? walk(it.children as ReadonlyArray<{ href?: string; children?: ReadonlyArray<unknown> }>) : null
        if (inner) return inner
      }
      return null
    }
    return walk((ownNavigation?.sidebarItems ?? []) as ReadonlyArray<{ href?: string; children?: ReadonlyArray<unknown> }>)
  }
  const coachHref = ownHref((h) => h === "/dashboard/coaching/sessions") ?? ownHref((h) => h === "/dashboard/coaching")
  const teamHref = ownHref((h) => h === "/dashboard/team")
  const firstStall = agentPulse && !agentPulse.refused ? agentPulse.pulse[0] ?? null : null
  const heroSuggestion: HeroSuggestion | null = firstStall
    // `action` — the step itself, from this seat's own menu (coachHref above): the hero leads with it when nothing ranked is this
    // seat's to decide (exceptions-first-panel.tsx, data-hero="others-decide"; wave 159 round QZ pass 6, lane TA).
    // The secondary link is the "Your agents" card's own team door, under the card's own label (teamDoorLabel — wave 159 round QZ
    // pass 7, lane UH: "See your agents" here and "Open your team" on the card named one place twice). With no team page in this
    // seat's menu it points to the card itself.
    ? { title: `check in with ${firstStall.name}`, why: `${firstStall.reasons.join("; ").replace(/^./, (c) => c.toUpperCase())}.`, href: teamHref ?? "#your-agents", label: teamHref ? teamDoorLabel(agentPulse?.unit ?? "team") : "See your agents", action: coachHref ? { href: coachHref, label: "Plan a coaching session" } : null }
    : null
  const signals = workspaceSignals({ actions: isSuperadmin ? [] : data.pendingActions, exceptions: data.exceptionsFirst?.exceptions ?? [], setupPct: setupReadiness?.overallPct ?? null })
  const workspaceStrip = { tiles: workspaceLinks.offered.map((w) => ({ ...w, signal: signals[w.key] ?? null })), absent: workspaceLinks.absent, platform: isSuperadmin }
  // YOUR AGENTS BESIDE A SHORT RAIL (wave 159 round QZ pass 9b, lane WF — the review, team lead at 1440: the right column ended
  // under a review rail of a few lines and stood empty beside the workspaces). A review seat's rail holds counts, never cards
  // (decisionRailFor), so its own agents read in that column, under the rail; a deciding seat's rail is long and keeps the
  // column, so its agents stay among the cards beside it. On a phone either way follows the rail in reading order.
  const agentsCard = agentPulse ? <YourAgentsCard pulse={agentPulse.pulse} refused={agentPulse.refused} unit={agentPulse.unit} coachHref={coachHref} teamHref={teamHref} /> : null
  const agentsBesideRail = !!agentsCard && rail.authority.mode === "review"
  const decisionRail = <DecisionRail authority={rail.authority} heldSendTotals={isSuperadmin ? null : (data.heldSendTotals ?? null)} autoHandled={handledAutomaticallyFor(data.exceptionsFirst)} />
  // The rail's column: a review seat's short rail carries its own agents under it (lane WF); a deciding seat's rail stands alone.
  const railSlot = agentsBesideRail ? <div className="flex flex-col gap-6" data-rail-with-agents="">{decisionRail}{agentsCard}</div> : decisionRail
  // WHAT WAITS ON SOMEONE ELSE (wave 159 round QZ, lane SC1 — the review, team lead: "1 item needs you" and NEEDS YOU 1 beside
  // "Decisions for you 0" and a hero that said "Not yours to decide"). Every ranked item that stands for drafts gets the same
  // verdict the hero gets (nextActionVerdictFor over the SAME rail); an item none of whose drafts this seat may decide is counted
  // as waiting on someone else, never as needing this seat. Only where the inspector renders, as for the hero's verdict.
  const notYours = inspector
    ? (data.exceptionsFirst?.exceptions ?? []).filter((x) => { const v = nextActionVerdictFor({ item: x, rail, approvalsPage }); return !!v && !v.mayDecide }).map((x) => x.key)
    : []
  // …and an item this seat decides on the Approvals page is its own, with that page as its door (the same verdict, row by row).
  const decidedElsewhere = inspector
    ? (data.exceptionsFirst?.exceptions ?? []).filter((x) => !!nextActionVerdictFor({ item: x, rail, approvalsPage })?.door).map((x) => x.key)
    : []
  // UNFINISHED SETUP LEADS THE PAGE (wave 159 round QZ, fix lane FQ1): the same readiness the checklist renders gives the hero its
  // "Finish setup — N of M done" and next step, and the checklist is the first card under the hero — it sat after the panel,
  // below the fold, while an empty tenant's hero read "All clear".
  const setupLead = setupLeadFor(setupReadiness)
  // OFFICES (wave 150, lane 150DAC — C34). A multi-location viewer reads WHICH offices this view covers and why (the hierarchy's
  // own basis) and has the door to Settings → Offices (lane 150C's surface — linked, never copied). A scope the reader could not
  // resolve is said in words, never shown as brokerage-wide. Said ONCE, under the masthead's scope pill (lane WC, pass 9).
  const scopeNote = brokerageId && !isSuperadmin && (multiLocation || scopeRefusal || scopeOptions.some((o) => o.value.startsWith("location:")))
    ? (
      <span data-offices-in-view="">
        {scopeBasisWords.length ? <span>Yours because {scopeBasisWords.join("; ")}. </span> : null}
        {scopeRefusal ? <span role="status" className="text-destructive">{plainScopeBasis([scopeRefusal], scopeNames).join(" ")} </span> : null}
        {/* A READABLE TARGET (wave 159 round QZ pass 9i, lane WK — the review, owner: "a thin 12px link" inside the 12px caption):
            44px tall and body-sized words, in the caption's line. */}
        <Link href="/dashboard/settings/offices" className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          Offices and access
        </Link>
      </span>
    )
    : null
  const setupCard = setupLead && setupReadiness ? <CriticalSetupMeter readiness={setupReadiness} heading="Finish your setup" foldSteps /> : null
  // THE OWNER'S LOWER FOLD (wave 159 round QZ pass 9i, lane WK — the review, owner at 360: ~8,900px, the quarter review and "Who
  // may decide" suggested for a fold). The tenant principal's page only — the seat whose page carries the quarter review and the
  // setup checklist; every other seat's page is unchanged. What this page adds to the fold, named in its summary, in page order:
  // the agents card when it sits under the decisions, the quarter review, a policy card with nothing flagged (a flagged one needs
  // a person and stays — data-needs-person), "Who may decide" and manager trust. Every card the fold hides is named in it.
  const policyFlagged = !!(policyDecisions?.ok && policyDecisions.groups && policyDecisions.groups.some((g) => g.rows.length > 0))
  // Manager trust is drawn only for a brokerage-wide view (trustScoped above). A narrower view keeps the standing permissions a
  // broker granted — the one door to revoke them (EarnedAutonomyPanel is revokeAutonomyGrantAction's only caller) — as their own
  // card when there are any; with none there is nothing to revoke and nothing is drawn.
  const trustShown = !trustScoped && !!(trust || autonomyAccuracy || (earned?.ok && earned.grants))
  const grantsDoor = trustScoped && !!(earned?.ok && earned.grants && earned.grants.length > 0)
  // THE OFFICE'S LOWER FOLD (wave 159 round QZ pass 9k, lane WK2 — the review, office broker at 390: ~6,400px with every lower
  // block open; fix: "give the office view the owner's 'More on this page' disclosure below the decisions, collapsed on narrow
  // widths; nothing deleted; same component"). The office broker's page (roleShape "office_broker") takes the same fold, by the
  // same rule and the same names; nothing it hides is deleted, and what needs a person stays in view.
  const foldLower = (tenantPrincipalView || roleShape === "office_broker") && !isSuperadmin
    ? { also: [agentsCard && !agentsBesideRail ? "your agents" : null, qbr?.ok && tenantPrincipalView ? "the quarter review" : null, policyDecisions?.ok && policyDecisions.groups && !policyFlagged ? "policy decisions" : null, inspector ? "who may decide" : null, trustShown ? "manager trust" : null, grantsDoor ? "standing permissions" : null].filter((n): n is string => !!n) }
    : null

  // MORE TOOLS (wave 159 round QZ, lane SC1 — the review, owner: "after the decisions come about 15 more sections of forms with
  // buttons that all look alike"; its fix: "put Announce, Resource allocation, Missions, standing grants, availability and
  // coverage under one 'More tools' disclosure"). The tools a person USES — not the work that waits on them — fold into ONE
  // disclosure under the decisions, so the decisions, the people and the managers' standup are no longer 15 cards apart.
  // NOTHING THAT NEEDS A PERSON IS FOLDED AWAY: a tool that holds something waiting on a decision (a mission that needs one, an
  // open allocation recommendation) or that could not be read OPENS the disclosure, and its summary says why.
  const showAllocation = !!(data.allocationBoard && brokerageId && !isSuperadmin && isAdminOrBroker({ user_type: userType }))
  const openRecommendations = showAllocation && data.allocationBoard && !data.allocationBoard.degraded ? data.allocationBoard.open : 0
  const toolsAttention: string[] = []
  if (missions && !missions.ok) toolsAttention.push("the missions could not be listed")
  else if (missions?.ok && missions.data.readRefused) toolsAttention.push("the missions could not be read")
  else if (missions?.ok && missions.data.attention.length > 0) toolsAttention.push(missions.data.attention.length === 1 ? "1 mission needs a decision" : `${missions.data.attention.length} missions need a decision`)
  if (openRecommendations > 0) toolsAttention.push(openRecommendations === 1 ? "1 allocation recommendation waits for a decision" : `${openRecommendations} allocation recommendations wait for a decision`)
  const toolNames = [
    controls ? "your availability and stand-ins" : null,
    controls?.maySignGrants ? "what the AI ISA may send on its own" : null,
    brokerageId && !isSuperadmin ? "announcements" : null,
    showAllocation ? "resource allocation" : null,
    missions ? "missions" : null,
    teammates?.ok ? "AI teammates" : null,
    qbr?.ok ? "assumed views and coverage" : null,
  ].filter((n): n is string => !!n)

  return (
    <DecisionQueueProvider initial={rail.actions} live={rail.authority.mode === "decide"}>
      {/* EXCEPTIONS FIRST (wave 108D) — the page LEADS with the sentence and the ranked list (wave 159: always rendered, so a
          view the loader could not build is SAID, never a missing card). The cards in `after` read BESIDE the decision rail on a
          wide screen (lane SC1): the viewer's agents, the quarter, what the AI team has earned and the policy decisions — facts, not
          tools. */}
      <div className="mx-4 mt-4 sm:mx-6">
        <ExceptionsFirstPanel view={data.exceptionsFirst} shape={roleShape} scopeLabel={scopeLabel} scopeHeld={listScopeRefusal} workspaces={workspaceStrip} rail={railSlot} verdict={verdict} agentsUnit={agentPulse ? agentPulse.unit : null} queueWaiting={rail.actions.length} approvalsPageYours={rail.authority.approvalsPage?.yours ?? 0} tenantName={tenantName} setup={setupLead} setupCard={setupCard} suggestion={heroSuggestion} notYours={notYours} elsewhere={decidedElsewhere}
          scopeNote={scopeNote}
          // THE FILTER WITH THE SCOPE IT NARROWS (wave 159 round QZ pass 9f, lane WH — the review, owner at every width: "Viewing"
          // floated alone between "More tools" and "Your AI managers"). The same ScopeSwitcher, the same options and current view,
          // drawn under the masthead's scope pill; only a seat that may switch has one (canSwitch — a refused scope holds it).
          scopeFilter={scopeLabel && canSwitch ? <ScopeSwitcher label={scopeLabel} canSwitch={canSwitch} options={scopeOptions} current={currentView} /> : null}
          decisionsJump={isSuperadmin ? null : <DecisionsJump canDecide={rail.authority.mode === "decide" && rail.authority.canDecide} approvalsPage={rail.authority.approvalsPage?.yours ?? 0} />}
          after={<>
            {agentsBesideRail ? null : agentsCard}
            {qbr?.ok && tenantPrincipalView && (
              <QuarterlyReviewCard review={qbr.review} pulse={qbr.pulse} />
            )}
            {/* TOMBSTONE — AutonomyAccuracyCard and EarnedAutonomyPanel were two cards of their own here (lane WF): they are PARTS
                of the one "Manager trust" card now (TrustMeter's children, below the panel) — the same components and data. */}
            {policyDecisions?.ok && policyDecisions.groups && <PolicyDecisionsPanel groups={policyDecisions.groups} whole={listScope?.kind === "tenant"} />}
            {/* TOMBSTONE — "Who may decide" was the last card of `after` (lane WC); it moved to the panel's `trailing` slot below
                (lane WH), the same component and view, in the same place in reading order. */}
          </>}
          // WHO MAY DECIDE reads beside the decisions it explains (wave 159 round QZ pass 9, lane WC), and FLOWS AROUND the rail
          // (pass 9f, lane WH — the review, owner at 1280 / 1440: as a card beside the rail it stayed narrow for its whole height,
          // a tall blank column under the rail's end). `trailing` gives it no formatting context and `reflow` drops its box from
          // 1280px, so its lines take the full width once the rail ends; the hero's "See who decides" still lands on it.
          trailing={inspector ? <AuthorityInspectorPanel view={inspector} reflow /> : null}
          foldLower={foldLower}
          // Manager trust covers the whole brokerage (trustScoped): a narrower view names it with the areas it does not show.
          pageWithheld={trustScoped && brokerageId && !isSuperadmin ? ["Manager trust"] : null}
        />
      </div>
      {tenantHalt?.halted && (
        <div className="mx-4 mt-4 sm:mx-6">
          <AutonomyHaltBanner reason={tenantHalt.reason} haltedAt={tenantHalt.haltedAt} />
        </div>
      )}
      {/* TOMBSTONE — "Who may decide" (AuthorityInspectorPanel) had its own gutter wrapper here; it moved into the panel's
          `after` cards above (lane WC, pass 9), on the panel's own gutter, and then (lane WH, pass 9f) into its `trailing` slot.
          Survivor: the ExceptionsFirstPanel `trailing={inspector ? <AuthorityInspectorPanel view={inspector} reflow /> : null}`
          above — the same component and view. */}
      {/* Inside the page's gutter like every other card (wave 159 round QZ, lane QU0: it ran edge to edge, out of line) — the
          panel's own gutter, 16 px on a phone and 24 px from sm (pass 7, lane UH: it sat on 24 px under the panel's 16 px). */}
      {/* ONE CARD FOR MANAGER TRUST (wave 159 round QZ pass 9b, lane WF — the review: "Autonomy is earned", "Earned autonomy:" and
          "Manager trust" were three look-alike cards). The accuracy gate's glance and the standing permissions are parts of the
          trust card (trust-meter.tsx); drawn when any part has something to say, and a record that could not be counted is said. */}
      {/* In the owner's lower fold below 1024px (lane WK — LOWER_FOLD; the panel's "More on this page" names it). */}
      {trustShown && <div className={foldLower ? LOWER_FOLD : undefined} data-lower={foldLower ? "trust" : undefined}><div className="mx-4 mt-4 sm:mx-6"><TrustMeter outcomes={trust ? trust.outcomes : null} feedback={trust ? trust.feedback : {}}>
        {autonomyAccuracy && <AutonomyAccuracyCard summary={autonomyAccuracy} />}
        {earned?.ok && earned.grants && <EarnedAutonomyPanel grants={earned.grants} />}
      </TrustMeter></div></div>}
      {/* A narrower view (lane WK2): Manager trust's counts are not drawn — the panel's "not shown in this view" note names it —
          and the standing permissions keep their door, said to cover the whole brokerage. */}
      {grantsDoor && earned?.ok && earned.grants && <div className={foldLower ? LOWER_FOLD : undefined} data-lower={foldLower ? "grants" : undefined}><section aria-label="Standing permissions" className="mx-4 mt-4 space-y-2 rounded-panel border border-border bg-card p-4 shadow-panel sm:mx-6" data-grants-door="brokerage">
        <p className="text-sm text-muted-foreground">These cover the whole brokerage, not one {roleShape === "team" ? "team" : "office"}.</p>
        <EarnedAutonomyPanel grants={earned.grants} />
      </section></div>}
      {toolNames.length > 0 && (
        <details id="more-tools" open={toolsAttention.length > 0} className="group mx-4 mt-4 sm:mx-6">
          <summary className="flex min-h-touch cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-panel border border-border bg-card px-5 py-3 shadow-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block font-display text-title font-normal text-vip-ink">More tools</span>
              <span className="block text-sm text-muted-foreground">{toolNames.join(" · ").replace(/^./, (c) => c.toUpperCase())}</span>
              {toolsAttention.length > 0 ? <span role="status" className="mt-1 block text-sm font-medium text-warning">Opened because {toolsAttention.join(" and ")}.</span> : null}
            </span>
            <span aria-hidden="true" className="text-sm font-medium text-primary">
              <span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span>
            </span>
          </summary>
          {controls ? (
            <div className="mt-4">
              <AuthorityControls {...controls} />
            </div>
          ) : null}
          {/* ANNOUNCE TO MY TEAM — the principal's internal broadcast composer.
              Page entry is already principal-gated (mayEnter above, the same
              tier-parity rule); the server action re-enforces it. In-app only. */}
          {brokerageId && !isSuperadmin && (
            <div className="mt-4">
              <TeamAnnouncementComposer />
            </div>
          )}
          {/* RESOURCE ALLOCATION (wave 106A) — the open recommendations a human decides; admin roster only. */}
          {showAllocation && data.allocationBoard && (
            <div className="mt-4">
              <AllocationCard board={data.allocationBoard} />
            </div>
          )}
          {missions?.ok && (
            <div id="missions" className="mt-4">
              <MissionsCard active={missions.data.active} attention={missions.data.attention} readRefused={missions.data.readRefused} delegations={missions.data.delegations} delegationsRefused={missions.data.delegationsRefused} verdicts={missions.data.verdicts} managers={missionManagers} missionTypes={MISSION_TYPES} />
            </div>
          )}
          {missions && !missions.ok && (
            <div className="mt-4 rounded-lg border p-3 text-sm text-red-700">Missions could not be listed: {missions.error}</div>
          )}
          {teammates?.ok && (
            <div className="mt-4">
              <AiTeammatesPanel
                teammates={teammates.teammates}
                limit={teammates.limit}
                autonomousUnlocked={teammates.autonomousUnlocked}
              />
            </div>
          )}
          {/* Assumed views over coverage, each the full width (lane SC1 — side by side, the short log left a blank block under
              itself beside the taller coverage form at 1440, and squeezed its label at 390). */}
          {qbr?.ok && (
            <div className="mt-4 space-y-4">
              <ActingAsLog rows={actingAsRows} refused={actingAsRefused} />
              <CoverageCard agents={coverageAgents} active={activeCoverages} />
            </div>
          )}
        </details>
      )}
      {lift && (lift.playedTotal > 0 || lift.verdict !== "insufficient") && (
        <div className={"mx-4 mt-4 rounded-lg border p-3 text-sm sm:mx-6 " + (lift.verdict === "lift" ? "border-emerald-200 bg-emerald-50/50" : "bg-muted/20")}>
          <span className="font-semibold">
            {lift.verdict === "lift" ? "Deal Play lift" : lift.verdict === "no_lift" ? "Deal Play — no clear lift yet" : "Deal Play — still learning"}
          </span>
          <span className="text-muted-foreground"> · {lift.why}</span>
        </div>
      )}
      {/* TOMBSTONE — the "Offices in this view" box (wave 150, lane 150DAC — C34) that sat here, under the tools, moved INTO the
          masthead in wave 159 round QZ pass 9, lane WC (the review, office broker: the scope stated four times — the header chip,
          the shell's banner, the masthead pill and this box). Survivor: `scopeNote` (page.tsx:609), passed to ExceptionsFirstPanel
          and rendered under its scope pill (exceptions-first-panel.tsx:636, data-scope-caption="basis") — the same basis, the same
          refusal, the same door to Settings → Offices; the label it repeated is the pill itself. */}
      {/* The board reads the rail's queue: only a seat that may decide receives items (review seats and platform staff: rail.actions
          is empty, so no draft they may not act on reaches the browser). */}
      <CommandCenterClient
        data={{ ...data, pendingActions: rail.actions }}
        scope={isSuperadmin ? "platform" : "brokerage"}
        handled={handledAutomaticallyFor(data.exceptionsFirst)}
        decide={isSuperadmin ? null : { canDecide: rail.authority.mode === "decide" && rail.authority.canDecide, approvalsPage: rail.authority.approvalsPage?.yours ?? 0 }}
      />
    </DecisionQueueProvider>
  )
}
