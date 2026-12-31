import { createClient } from "@/lib/supabase/server"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { AlertTriangle, CheckCircle2, Mail, Users, DollarSign, UserCheck, BookOpen } from "lucide-react"
import Link from "next/link"
import { Brain, ArrowRight, Sparkles } from "lucide-react"
import { getBrokerageInsights } from "@/app/actions/brokerage-intelligence"
import { ShieldAlert, ShieldCheck, ChevronRight } from "lucide-react"
import { TrendingUp, TrendingDown } from "lucide-react"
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

function formatUsd(n: number | null | undefined): string {
  if (n == null) return "—"
  return `$${Math.round(n).toLocaleString()}`
}

export async function RevenueProtectionRollupWidget({ brokerageId }: Props) {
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
export async function TenantSafetyWidget() {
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
export async function BrokerageIntelligenceWidget() {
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


interface ProvisioningFlag {
  key: string
  label: string
  icon: React.ElementType
}

const FLAGS: ProvisioningFlag[] = [
  { key: "noInvite",      label: "No invite sent",        icon: Mail       },
  { key: "noAgent",       label: "No agent row",          icon: Users      },
  { key: "noCommission",  label: "No commission profile", icon: DollarSign },
  { key: "noTeam",        label: "No team assignment",    icon: UserCheck  },
  { key: "onboardingIncomplete", label: "Onboarding incomplete", icon: BookOpen },
]

interface UserRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  user_type: string | null
  role: string | null
  created_at: string | null
}

interface ProvisioningResult {
  user: UserRow
  flags: string[]
}

interface Props {
  brokerageId: string
}

export async function ProvisioningHealthPanel({ brokerageId }: Props) {
  const supabase = await createClient()

  // Fetch all brokerage users (agents + admins) with no deleted_at
  const { data: users } = await supabase
    .from("users")
    .select("id, first_name, last_name, email, user_type, role, created_at")
    .eq("brokerage_id", brokerageId)
    .is("deleted_at", null)
    .in("user_type", ["agent", "admin", "broker", "tc"])
    .order("created_at", { ascending: false })
    .limit(50)

  if (!users || users.length === 0) return null

  const userIds = users.map((u) => u.id)

  // Parallel fetch all provisioning signals
  const [
    agentsRes,
    onboardingRes,
    authUsersRes,
  ] = await Promise.all([
    // Fetch agent rows including their agents.id for downstream joins
    supabase
      .from("agents")
      .select("id, user_id")
      .eq("brokerage_id", brokerageId)
      .in("user_id", userIds),
    // Which user_ids have an onboarding record?
    supabase
      .from("agent_onboarding")
      .select("user_id, status, completion_percentage")
      .eq("brokerage_id", brokerageId)
      .in("user_id", userIds),
    // Check invite acceptance via password_hash or platform_role presence
    supabase
      .from("users")
      .select("id, platform_role, password_hash")
      .in("id", userIds),
  ])

  // Build user_id → agents.id map
  const agentRows = agentsRes.data ?? []
  const agentUserIds = new Set(agentRows.map((a) => a.user_id))
  const userIdToAgentId = new Map(agentRows.map((a) => [a.user_id, a.id]))
  const allAgentIds = agentRows.map((a) => a.id)

  // Fetch commission profiles and team memberships by agents.id (not users.id)
  const [commissionRes, teamRes] = await Promise.all([
    allAgentIds.length > 0
      ? supabase
          .from("agent_commission_profiles")
          .select("agent_id")
          .eq("brokerage_id", brokerageId)
          .eq("is_active", true)
          .in("agent_id", allAgentIds)
      : { data: [] },
    allAgentIds.length > 0
      ? supabase
          .from("team_members")
          .select("agent_id")
          .eq("brokerage_id", brokerageId)
          .eq("is_active", true)
          .in("agent_id", allAgentIds)
      : { data: [] },
  ])

  const commissionAgentIds = new Set((commissionRes.data ?? []).map((a) => a.agent_id))
  const teamAgentIds       = new Set((teamRes.data ?? []).map((a) => a.agent_id))
  const onboardingMap      = new Map((onboardingRes.data ?? []).map((o) => [o.user_id, o]))
  const authMap            = new Map((authUsersRes.data ?? []).map((u) => [u.id, u]))

  // Build per-user provisioning result
  const results: ProvisioningResult[] = users.map((user) => {
    const flags: string[] = []

    // No invite: no platform_role and no password_hash means they never accepted
    const auth = authMap.get(user.id)
    const inviteAccepted = !!(auth?.platform_role || auth?.password_hash)
    if (!inviteAccepted) flags.push("noInvite")

    // Agent-specific checks
    const resolvedType = user.user_type ?? user.role
    if (resolvedType === "agent" || resolvedType === "coordinator") {
      const hasAgentRow = agentUserIds.has(user.id)
      if (!hasAgentRow) flags.push("noAgent")

      // Commission and team lookups use agents.id, not users.id
      const agentId = userIdToAgentId.get(user.id)
      if (hasAgentRow && agentId && !commissionAgentIds.has(agentId)) {
        flags.push("noCommission")
      }
      if (hasAgentRow && agentId && !teamAgentIds.has(agentId)) {
        flags.push("noTeam")
      }
    }

    // Onboarding
    const onboarding = onboardingMap.get(user.id)
    if (!onboarding || (onboarding.status !== "completed" && (onboarding.completion_percentage ?? 0) < 100)) {
      flags.push("onboardingIncomplete")
    }

    return { user, flags }
  })

  const degraded = results.filter((r) => r.flags.length > 0)

  if (degraded.length === 0) {
    return (
      <Card className="border-green-200 bg-green-50/40">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            Provisioning Health
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-green-700">All {users.length} users are fully provisioned.</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-amber-200">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          Provisioning Health
          <Badge variant="secondary" className="ml-auto text-xs bg-amber-100 text-amber-800 border-0">
            {degraded.length} of {users.length} incomplete
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {degraded.map(({ user, flags }) => (
          <div key={user.id} className="flex flex-col gap-1.5 rounded-md border border-border bg-muted/30 p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">
                {user.first_name ?? ""} {user.last_name ?? ""}
                {!user.first_name && !user.last_name && (
                  <span className="text-muted-foreground">{user.email ?? user.id}</span>
                )}
              </p>
              <Badge variant="outline" className="text-xs capitalize">
                {user.user_type ?? user.role ?? "unknown"}
              </Badge>
            </div>
            {user.email && (
              <p className="text-xs text-muted-foreground">{user.email}</p>
            )}
            <div className="flex flex-wrap gap-1.5 mt-1">
              {flags.map((flagKey) => {
                const flag = FLAGS.find((f) => f.key === flagKey)
                if (!flag) return null
                const Icon = flag.icon
                return (
                  <span
                    key={flagKey}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-800"
                  >
                    <Icon className="h-3 w-3" />
                    {flag.label}
                  </span>
                )
              })}
            </div>
          </div>
        ))}
        <div className="pt-1">
          <Link
            href="/dashboard/admin/users"
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            Manage users
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
