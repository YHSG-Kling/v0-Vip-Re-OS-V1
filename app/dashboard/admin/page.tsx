import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { redirect } from 'next/navigation'
import { RoleGateNotice } from '@/app/components/shared/role-gate-notice'
import { createClient } from '@/lib/supabase/server'
import { AdminDashboardClient } from './admin-dashboard-client'
import { ProvisioningHealthPanel } from './components/provisioning-health-panel'
import { LicenseExpiryPanel } from './components/os/license-expiry-panel'
import WorkflowReportsWidget from './components/workflow-reports-widget'
import { getBrokerageAgentLicenseStatuses } from '@/app/actions/admin/license-tracking'
import { requirePlatformCapability } from '@/lib/auth/platform-guard'
import Link from "next/link"
import { Brain, ArrowRight, Sparkles } from "lucide-react"
import { getBrokerageInsights } from "@/app/actions/brokerage-intelligence"
import { ShieldAlert, ShieldCheck, ChevronRight } from "lucide-react"
import { TrendingUp, TrendingDown } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { getBrokerageRevenueProtection } from "@/app/actions/revenue-protection"

// TOMBSTONE: app/dashboard/admin/components/revenue-protection-rollup-widget.tsx merged here (its one importer); this file is the survivor.
/**
 * <RevenueProtectionRollupWidget> — broker landing rollup.
 *
 * Server component. Reads the latest brokerage-wide quarterly snapshot
 * from revenue_protection_snapshots plus the top 5 agents by protected
 * GCI. RLS gates by brokerage on the table.
 *
 * Surfaces the broker's marketing line: total $ AI is protecting across
 * the whole book of business + total $ saved this quarter.
 */
interface Props {
  brokerageId: string
}

function formatUsd(n: number | null | undefined): string {
  if (n == null) return "—"
  return `$${Math.round(n).toLocaleString()}`
}

async function RevenueProtectionRollupWidget({ brokerageId }: Props) {
  const res = await getBrokerageRevenueProtection({ brokerageId })
  if (!res.success || !res.data) return null

  const data = res.data
  const trendArrow = data.protectedGciDelta != null && data.protectedGciDelta !== 0
    ? data.protectedGciDelta > 0
      ? { icon: <TrendingUp className="h-3.5 w-3.5" />, color: "text-emerald-700" }
      : { icon: <TrendingDown className="h-3.5 w-3.5" />, color: "text-red-700" }
    : null

  return (
    <Card className="border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-white">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Brokerage Revenue Protection
            <Badge variant="outline" className="text-[10px]">{data.snapshotType}</Badge>
          </CardTitle>
          <p className="text-[11px] text-muted-foreground">
            {new Date(data.periodStart).toLocaleDateString()} — {new Date(data.periodEnd).toLocaleDateString()}
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Hero grid */}
        <div className="grid grid-cols-3 gap-4">
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Protected pipeline</p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <p className="text-2xl font-bold text-emerald-900 tabular-nums">{formatUsd(data.protectedGci)}</p>
              {trendArrow && data.protectedGciDelta != null && (
                <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", trendArrow.color)}>
                  {trendArrow.icon}
                  {data.protectedGciDelta > 0 ? "+" : ""}{Math.round(data.protectedGciDelta / 1000)}k
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{data.atRiskDealCount} deals · {data.atRiskListingCount} listings</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Saved this period</p>
            <p className="text-2xl font-bold tabular-nums mt-0.5">{formatUsd(data.savedGci)}</p>
            <p className="text-xs text-muted-foreground">{data.savesCount} saves · avg {formatUsd(data.avgSaveValue)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">AI lift</p>
            <p className="text-2xl font-bold tabular-nums mt-0.5 text-emerald-700">{data.aiLiftPct.toFixed(1)}%</p>
            <p className="text-xs text-muted-foreground">vs no-AI baseline</p>
          </div>
        </div>

        {/* Top agents */}
        {data.perAgent.length > 0 && (
          <div className="border-t pt-3">
            <p className="text-xs font-semibold text-foreground mb-2">Top agents by protected GCI</p>
            <ul className="space-y-1.5">
              {data.perAgent.slice(0, 5).map((a) => (
                <li key={a.agentId} className="flex items-center justify-between text-xs gap-3">
                  {/* REPOINTED (dangling-link sweep, 2026-09-02): was
                      `/dashboard/admin/agents/${id}` — app/dashboard/admin/agents is the
                      offboarding page with no [id] child. `agentId` is the users.id the
                      action resolves names from (revenue-protection.ts:139 `.from("users")
                      .in("id", agentIds)`), so the per-user admin page is the survivor. */}
                  <Link href={`/dashboard/admin/users/${a.agentId}`} className="flex-1 min-w-0 truncate hover:underline">
                    {a.agentName ?? "Unknown agent"}
                  </Link>
                  <span className="text-muted-foreground tabular-nums w-24 text-right">{formatUsd(a.protectedGci)}</span>
                  <span className="tabular-nums w-20 text-right text-emerald-700">
                    {a.savesCount > 0 ? `${a.savesCount} saves` : "—"}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/admin/components/tenant-safety-widget.tsx merged here (its one importer); this file is the survivor.
/**
 * TenantSafetyWidget — server component, renders on the admin landing.
 *
 * Tiny status card: number of open findings, broken down by severity, with
 * a click-through to /dashboard/admin/tenant-safety for the full triage UI.
 * Hidden when zero findings AND no recent scan (i.e. the cron hasn't run
 * yet).
 */
async function TenantSafetyWidget() {
  const supabase = await createClient()

  // Latest unresolved findings + a quick severity rollup. RLS gates the
  // table to admin user_types only, so unauthorized callers naturally
  // get an empty set and the widget hides itself.
  const { data: rows } = await supabase
    .from("tenant_safety_findings")
    .select("severity")
    .eq("resolved", false)

  if (!rows) return null

  const counts = {
    critical: rows.filter((r) => (r as { severity?: string }).severity === "critical").length,
    high:     rows.filter((r) => (r as { severity?: string }).severity === "high").length,
    medium:   rows.filter((r) => (r as { severity?: string }).severity === "medium").length,
    low:      rows.filter((r) => (r as { severity?: string }).severity === "low").length,
  }
  const total = rows.length

  return (
    <Link
      href="/dashboard/admin/tenant-safety"
      className={
        "block rounded-lg border bg-card p-4 hover:bg-muted/40 transition " +
        (counts.critical > 0
          ? "border-red-300"
          : counts.high > 0
          ? "border-orange-300"
          : "border-input")
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {total === 0 ? (
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
          ) : (
            <ShieldAlert className={"h-5 w-5 " + (counts.critical > 0 ? "text-red-600" : "text-orange-700")} />
          )}
          <div>
            <p className="text-sm font-semibold">Tenant Safety</p>
            <p className="text-xs text-muted-foreground">
              {total === 0
                ? "All clear — no open findings."
                : `${total} open finding${total === 1 ? "" : "s"} from the daily scan.`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {counts.critical > 0 && (
            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded-full bg-red-600 text-white font-medium">
              {counts.critical} critical
            </span>
          )}
          {counts.high > 0 && (
            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded-full bg-orange-700 text-white font-medium">
              {counts.high} high
            </span>
          )}
          {counts.medium > 0 && (
            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded-full bg-amber-700 text-white font-medium">
              {counts.medium} medium
            </span>
          )}
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </div>
      </div>
    </Link>
  )
}


// TOMBSTONE: app/dashboard/admin/components/brokerage-intelligence-widget.tsx merged here (its one importer); this file is the survivor.
/**
 * <BrokerageIntelligenceWidget> — admin landing card.
 *
 * Server component. Shows the top 3 open insights ranked by lift_pct.
 * Click-through to /dashboard/admin/intelligence-mesh for full triage.
 *
 * Visible only when the user is broker / broker_admin / admin / superadmin
 * / team_lead (action enforces this; the empty result hides the card).
 */
async function BrokerageIntelligenceWidget() {
  const res = await getBrokerageInsights({ status: "open", limit: 3 })
  if (!res.success || !res.insights || res.insights.length === 0) return null

  return (
    <Link
      href="/dashboard/admin/intelligence-mesh"
      className="block rounded-lg border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-white p-4 hover:bg-violet-50/40 transition"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Brain className="h-5 w-5 text-violet-600" />
          <p className="text-sm font-semibold">Brokerage Intelligence Mesh</p>
          <span className="text-[10px] uppercase font-medium text-violet-700 bg-violet-100 px-1.5 py-0.5 rounded-full">
            {res.insights.length} insight{res.insights.length === 1 ? "" : "s"}
          </span>
        </div>
        <ArrowRight className="h-4 w-4 text-muted-foreground" />
      </div>
      <p className="text-xs text-muted-foreground mb-3">
        Anonymized patterns mined from your own agents&apos; data. One click pushes the winning playbook to selected agents.
      </p>
      <ul className="space-y-2">
        {res.insights.map((i) => (
          <li key={i.id} className="rounded-md bg-white border border-violet-100 p-2.5 flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium leading-snug">{i.headline}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {i.supportingAgentCount} agent{i.supportingAgentCount === 1 ? "" : "s"} · {i.sampleSize} observations
              </p>
            </div>
            <span className="text-[10px] uppercase font-medium px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 flex items-center gap-0.5 whitespace-nowrap">
              <Sparkles className="h-2.5 w-2.5" /> {Math.round(i.liftPct)}% lift
            </span>
          </li>
        ))}
      </ul>
    </Link>
  )
}


// Force dynamic rendering to prevent build-time prerendering errors
export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Brokerage Command Center | Admin Dashboard',
  description: 'Real-time operations intelligence and brokerage management',
}

export type OperationalSnapshot = {
  aiIsaActiveLeads: number
  listingsReadyToLaunch: number
  transactionsStalled: number
  pendingCommissions: number
  failedPublishes: number
  degradedProviders: string[]
}

export default async function AdminPage() {
  // Self-healing identity: an agent who reached this page without a brokerage/agents row is
  // PROVISIONED in place rather than bounced to onboarding (the "bounce" class in the live
  // walkthrough). The redirect below now only fires for an account that genuinely cannot
  // self-provision — a pending brokerage invite, or a staff user whose brokerage comes from
  // their org. Idempotent: a no-op for an already-anchored user.
  const context = await ensureAgentContextInPlace()

  // Verify user is authenticated
  if (!context?.isAuthenticated) {
    redirect('/login')
  }

  // Verify user has admin/broker/superadmin role
  const allowedRoles = ['admin', 'superadmin', 'broker', 'broker_admin']
  if (!allowedRoles.includes(context.userType)) {
    return <RoleGateNotice surface="The admin dashboard" audience="your broker and brokerage admins" />
  }

  // For admins without a specific brokerage, query the first available brokerage
  let brokerageId = context.brokerageId
  if (!brokerageId) {
    const supabaseTemp = await createClient()
    const { data: firstBrokerage } = await supabaseTemp
      .from('brokerages')
      .select('id')
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    brokerageId = firstBrokerage?.id ?? null
  }

  if (!brokerageId) {
    redirect('/dashboard/agent')
  }
  const supabase = await createClient()
  const stalledCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  const [
    aiIsaLeads,
    listingsReady,
    txStalled,
    pendingCommissions,
    failedPublishes,
    degradedProviders,
  ] = await Promise.all([
    supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('brokerage_id', brokerageId)
      .eq('ai_isa_owner', true)
      .eq('is_active', true)
      .eq('ai_outreach_paused', false),
    supabase
      .from('listings')
      .select('id', { count: 'exact', head: true })
      .eq('brokerage_id', brokerageId)
      // The pre-MLS pipeline, in the vocabulary the column actually admits. This
      // read ['launch_ready','prep','intake'] — none of the three exist, so the
      // card read 0 / 'Nothing queued' no matter how many listings were queued.
      .in('lifecycle_stage', ['LISTING_AGREEMENT_SIGNED', 'MLS_DATE_CONFIRMED', 'COMING_SOON_PREP', 'MEDIA_CAPTURE', 'MEDIA_APPROVED', 'MLS_READY']),
    supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('brokerage_id', brokerageId)
      .eq('status', 'active')
      .lt('updated_at', stalledCutoff),
    supabase
      .from('commission_distributions')
      .select('id', { count: 'exact', head: true })
      .eq('brokerage_id', brokerageId)
      .neq('status', 'paid'),
    supabase
      .from('social_posts')
      .select('id', { count: 'exact', head: true })
      .eq('brokerage_id', brokerageId)
      .eq('status', 'failed'),
    supabase
      .from('integration_credentials')
      .select('provider_name')
      .eq('brokerage_id', brokerageId)
      .eq('is_active', false),
  ])

  const operationalSnapshot: OperationalSnapshot = {
    aiIsaActiveLeads:     aiIsaLeads.count      ?? 0,
    listingsReadyToLaunch: listingsReady.count   ?? 0,
    transactionsStalled:  txStalled.count        ?? 0,
    pendingCommissions:   pendingCommissions.count ?? 0,
    failedPublishes:      failedPublishes.count  ?? 0,
    degradedProviders:    (degradedProviders.data ?? []).map((r) => r.provider_name as string),
  }

  const { agents: licenseAgents } = await getBrokerageAgentLicenseStatuses(brokerageId)

  // Domain Coherence is PLATFORM governance data (no brokerage_id, spans every
  // tenant). Resolve the same capability its page and server actions enforce so
  // a tenant admin is never shown a door that will be shut in their face.
  const coherenceGate = await requirePlatformCapability("sentinel")

  return (
    <>
      <AdminDashboardClient
        brokerageId={brokerageId}
        operationalSnapshot={operationalSnapshot}
        canReadDomainCoherence={coherenceGate.ok}
      />
      <div className="px-6 pb-6 space-y-6">
        <RevenueProtectionRollupWidget brokerageId={brokerageId} />
        <BrokerageIntelligenceWidget />
        <TenantSafetyWidget />
        <WorkflowReportsWidget brokerageId={brokerageId} />
        <LicenseExpiryPanel agents={licenseAgents} />
        <ProvisioningHealthPanel brokerageId={brokerageId} />
      </div>
    </>
  )
}
