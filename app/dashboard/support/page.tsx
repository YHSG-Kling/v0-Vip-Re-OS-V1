// Platform SUPPORT console — gated to platform staff (superadmin OR support). It leads with the CUSTOMERS: which tenants
// need attention and why, each one a door onto the tenant's whole business under a recorded support case (the
// superadmin brokerage detail page — purpose and case first, every view audited, secrets redacted, no bulk export; owner
// ruling: "an area with all of the tenants so they can drill into each one"). Cross-brokerage vendor-spend health follows
// as a secondary card. Support staff get visibility but NOT platform configuration (the brokerage-warning toggle lives on
// the superadmin page).
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { redirect } from "next/navigation"
import Link from "next/link"
import { getPlatformVendorSpendOverview, getPlatformVendorBreakdown } from "@/app/actions/vendor-budget"
import { listBrokeragesAction } from "@/app/actions/superadmin/brokerage-management"
import { TIER_LABELS } from "@/lib/kernel/tier-role-matrix"
import { TENANT_HEALTH_LABELS, type TenantHealth } from "@/lib/platform/impersonation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ShieldCheck, Building2, ArrowRight } from "lucide-react"
import { VendorBreakdownRow } from "./vendor-breakdown-row"
import { usd2Grouped as formatUsd } from "@/lib/format/money"
import { pluralize } from "@/lib/utils"

export const dynamic = "force-dynamic"

const LEVEL_BADGE: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  ok: { label: "OK", variant: "secondary" },
  approaching: { label: "Approaching", variant: "default" },
  paused: { label: "Paused", variant: "destructive" },
}

const TENANT_DETAIL = "/dashboard/superadmin/brokerages"

function planLabel(tier: string | null | undefined): string {
  return (tier && (TIER_LABELS as Record<string, string>)[tier]) || "Plan not set"
}

function healthBadge(h: TenantHealth) {
  const cls: Record<TenantHealth, string> = { at_risk: "bg-red-100 text-red-800", attention: "bg-amber-100 text-amber-900", healthy: "bg-emerald-100 text-emerald-800" }
  return <Badge className={`${cls[h]} text-xs whitespace-nowrap`}>{TENANT_HEALTH_LABELS[h]}</Badge>
}

export default async function SupportConsolePage() {
  const gate = await requirePlatformCapability("support")
  if (!gate.userId) redirect("/login")
  if (!gate.ok) {
    return <div className="p-6 text-red-700">This console is for platform support staff. Ask a platform administrator for support access.</div>
  }

  // The directory is the same survivor the superadmin directory reads (search, filters and the view audit live there);
  // this console asks it for the customers most at risk first. A refusal is shown as a refusal.
  const [directory, res, breakdown] = await Promise.all([
    listBrokeragesAction({ sort: "health", page: 1, pageSize: 10 }),
    getPlatformVendorSpendOverview(),
    getPlatformVendorBreakdown(),
  ])
  const rows = res.ok ? res.rows : []
  const atRisk = rows.filter((r) => r.level !== "ok").length

  // Fail closed (CLAUDE.md §4): a spend read that failed never prints "within budget".
  const spendLine = !res.ok
    ? "Vendor spend could not be read."
    : atRisk > 0
      ? `${pluralize(atRisk, "brokerage")} at or near the vendor-spend limit.`
      : rows.length === 0
        ? "No vendor spend recorded this month."
        : "Every brokerage is within its vendor-spend budget."
  const healthLine = directory.ok
    ? `${directory.healthCounts.at_risk} at risk · ${directory.healthCounts.attention} need attention · ${directory.healthCounts.healthy} healthy`
    : "Customer health could not be read."

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="min-w-0">
        <p className="text-sm font-medium text-muted-foreground">Platform · {gate.role === "superadmin" ? "superadmin" : "support staff"}</p>
        <h1 className="text-2xl font-bold">Platform support</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Start with the customers who need attention. {healthLine}. {spendLine}
        </p>
      </div>

      {/* THE TENANTS — the area support drills into, most at risk first */}
      <Card>
        <CardHeader className="pb-3 flex-row items-start justify-between gap-3 flex-wrap space-y-0">
          <div className="min-w-0">
            <CardTitle className="text-base flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" aria-hidden />
              Customers, most at risk first
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-1 flex items-start gap-1">
              <ShieldCheck className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden />
              Opening a customer asks for a purpose and their support case. Every view is recorded under your name; passwords,
              keys and payment details stay hidden, and nothing can be exported in bulk.
            </p>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href={TENANT_DETAIL}>All customers <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden /></Link>
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {!directory.ok ? (
            <p className="p-4 text-sm text-red-700" role="alert">The customer list could not be read: {directory.error}</p>
          ) : directory.rows.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">There are no customers on the platform yet.</p>
          ) : (
            <ul className="divide-y" aria-label="Customers">
              {directory.rows.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:gap-4">
                  <div className="min-w-0 md:flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium break-words">{r.name ?? "Unnamed brokerage"}</span>
                      {healthBadge(r.health)}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {planLabel(r.plan_tier)} · {pluralize(r.team_member_count, "person", "people")}
                      {r.pending_invites > 0 ? ` (+${r.pending_invites} invited)` : ""} · {pluralize(r.open_incidents, "open incident")}
                    </p>
                    {r.health_reasons.length > 0 && <p className="text-xs text-muted-foreground">{r.health_reasons.join(" · ")}</p>}
                  </div>
                  <Button asChild size="sm" variant="outline" className="w-full md:w-auto shrink-0">
                    <Link href={`${TENANT_DETAIL}/${r.id}`} aria-label={`Open ${r.name ?? "this brokerage"}`}>Open tenant</Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Vendor spend this month (per brokerage)</CardTitle></CardHeader>
        <CardContent>
          {!res.ok ? (
            <p className="text-sm text-red-700" role="alert">Vendor spend could not be read: {res.error}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vendor spend recorded this month.</p>
          ) : (
            <>
              {/* Phone: one line per brokerage — nothing off-canvas. */}
              <ul className="md:hidden divide-y" aria-label="Vendor spend per brokerage">
                {rows.map((r) => {
                  const badge = LEVEL_BADGE[r.level] ?? LEVEL_BADGE.ok
                  return (
                    <li key={r.brokerageId} className="py-2 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium break-words">{r.name}</span>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {planLabel(r.planTier)} · {formatUsd(r.spent)} of {formatUsd(r.budget)} · {r.percent}% used
                      </p>
                    </li>
                  )
                })}
              </ul>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted-foreground border-b">
                      <th className="py-2 pr-4 font-medium">Brokerage</th>
                      <th className="py-2 pr-4 font-medium">Plan</th>
                      <th className="py-2 pr-4 font-medium text-right">Spent</th>
                      <th className="py-2 pr-4 font-medium text-right">Budget</th>
                      <th className="py-2 pr-4 font-medium text-right">% used</th>
                      <th className="py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <VendorBreakdownRow
                        key={r.brokerageId}
                        row={{ ...r, planTier: planLabel(r.planTier) }}
                        badge={LEVEL_BADGE[r.level] ?? LEVEL_BADGE.ok}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Vendor breakdown (this month)</CardTitle></CardHeader>
        <CardContent>
          {/* The reader usage_type / units_used / cost_per_unit / agent_id never
              had: WHAT was bought, HOW MUCH, at WHAT effective rate (recomputed
              from totals, so a mis-written per-row cost_per_unit shows up as a
              rate that disagrees with total/units instead of being laundered),
              and how many agents the spend attributes to. This is the review
              surface for the cost ledger (§5) — the per-brokerage table above
              says WHO is spending; this says ON WHAT. */}
          {!breakdown.ok ? (
            <p className="text-sm text-red-700" role="alert">The vendor breakdown could not be read: {breakdown.error}</p>
          ) : breakdown.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vendor usage recorded this month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b">
                    <th className="py-2 pr-4 font-medium">Vendor</th>
                    <th className="py-2 pr-4 font-medium">Usage type</th>
                    <th className="py-2 pr-4 font-medium text-right">Units</th>
                    <th className="py-2 pr-4 font-medium text-right">Avg $/unit</th>
                    <th className="py-2 pr-4 font-medium text-right">Total</th>
                    <th className="py-2 font-medium text-right">Agents attributed</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdown.rows.map((v) => (
                    <tr key={`${v.vendorName}-${v.usageType}`} className="border-b last:border-0">
                      <td className="py-2 pr-4">{v.vendorName}</td>
                      <td className="py-2 pr-4">{v.usageType}</td>
                      <td className="py-2 pr-4 text-right">{v.units.toLocaleString("en-US")}</td>
                      <td className="py-2 pr-4 text-right">${v.avgCostPerUnit.toFixed(4)}</td>
                      <td className="py-2 pr-4 text-right">{formatUsd(v.totalCost)}</td>
                      <td className="py-2 text-right">
                        {v.attributedAgents}
                        {v.unattributedRows > 0 ? (
                          <span className="text-muted-foreground"> · {v.unattributedRows} unattributed</span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
