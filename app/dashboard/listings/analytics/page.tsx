import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Eye, Clock, DollarSign, BarChart3 } from "lucide-react"
import Link from "next/link"
import { computeDaysOnMarket } from "@/lib/listings/compute-dom"
import { readListingContractFacts, underContractLabel } from "@/lib/transactions/contingency-deadlines"
import {
  getBrokerageLifecycleStats,
  getBrokerageStageTimings,
} from "@/app/actions/listing-lifecycle-core"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"

export const dynamic = "force-dynamic"

export default async function ListingsAnalyticsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const service = createServiceClient()
  const { data: profile } = await service
    .from("users")
    .select("id, brokerage_id")
    .eq("id", user.id)
    .single()

  if (!profile?.brokerage_id) redirect("/dashboard/onboarding")

  // Get listing analytics data. DOM is computed from go_live_date — the
  // `days_on_market` column does not exist on listings.
  const { data: listings } = await service
    .from("listings")
    .select("id, status, list_price, go_live_date, showing_count, created_at")
    .eq("brokerage_id", profile.brokerage_id)
    .order("created_at", { ascending: false })
    .limit(50)

  const activeListings = listings?.filter(l => l.status === "active") || []
  // A home under contract is worded by the ONE rule (wave 159 round QZ, lane YI — lib/transactions/contingency-deadlines.ts
  // underContractLabel), from its deal in escrow in this brokerage (the profile's own tenant). Unread → "Under Contract".
  const pendingIds = (listings ?? []).slice(0, 10).filter((l) => l.status === "pending").map((l) => l.id)
  const contract = pendingIds.length > 0 ? await readListingContractFacts(service, profile.brokerage_id, pendingIds) : null
  const statusWords = (l: { id: string; status: string | null }) => l.status === "pending" ? underContractLabel(contract?.byListing[l.id] ?? null) : l.status
  const totalViews = listings?.reduce((sum, l) => sum + (l.showing_count || 0), 0) || 0
  const activeDoms = activeListings
    .map(l => computeDaysOnMarket(l.go_live_date))
    .filter((d): d is number => typeof d === "number" && d >= 0)
  const avgDaysOnMarket = activeDoms.length > 0
    ? Math.round(activeDoms.reduce((sum, d) => sum + d, 0) / activeDoms.length)
    : 0
  const totalVolume = activeListings.reduce((sum, l) => sum + (l.list_price || 0), 0)

  // ── LIFECYCLE GOVERNANCE ───────────────────────────────────────────────────
  //
  // Everything above is a snapshot of the listings TABLE. The lifecycle audit
  // stream — how many stage transitions the brokerage made, how many were manual
  // OVERRIDES, how many were refused, and how long listings sit in each stage — was
  // computed by getBrokerageLifecycleStats / getBrokerageStageTimings and displayed
  // nowhere. Both were complete, brokerage-scoped, and had no caller; an override
  // rate is exactly the number a broker is supposed to be watching, and it was
  // being written to the audit log and read by no one.
  //
  // Honest about its own source: these read `activities` rows of type
  // listing_lifecycle_transition, written by executeListingTransition. A brokerage
  // whose listings were only ever moved by another path has none, and the section
  // says "no transitions recorded" rather than rendering zeroes as a measurement.
  const [statsResult, timingResult] = await Promise.all([
    getBrokerageLifecycleStats(),
    getBrokerageStageTimings(),
  ])
  const lifecycleStats = statsResult.success ? statsResult.statistics : null
  const lifecycleStatsError = statsResult.success ? null : (statsResult.error ?? "Lifecycle statistics unavailable")
  const stageTimings = timingResult.success ? (timingResult.timings ?? {}) : {}
  const timedStages = Object.entries(stageTimings)
    .sort((a, b) => b[1].averageDays - a[1].averageDays)
    .slice(0, 8)

  return (
    <div className="space-y-6">
      {/* Command Strip */}
      <div className="flex items-center gap-2 px-6 py-3 border-b border-border bg-muted/30">
        <Link href="/dashboard/listings">
          <Button variant="ghost" size="sm" className="gap-2">
            <ArrowLeft className="h-4 w-4" />
            Back to Listings
          </Button>
        </Link>
      </div>

      <div className="px-6 space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Listing Analytics</h1>
          <p className="text-muted-foreground">Performance metrics for your active listings</p>
        </div>

        {/* Stats Radar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10">
                  <BarChart3 className="h-5 w-5 text-blue-500" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{activeListings.length}</p>
                  <p className="text-xs text-muted-foreground">Active Listings</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-green-500/10">
                  <Eye className="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{totalViews.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Total Views</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-500/10">
                  <Clock className="h-5 w-5 text-amber-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{avgDaysOnMarket}</p>
                  <p className="text-xs text-muted-foreground">Avg Days on Market</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-purple-500/10">
                  <DollarSign className="h-5 w-5 text-purple-500" />
                </div>
                <div>
                  <p className="text-2xl font-bold">${(totalVolume / 1000000).toFixed(1)}M</p>
                  <p className="text-xs text-muted-foreground">Total Volume</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Lifecycle Governance */}
        <Card>
          <CardHeader>
            <CardTitle>Lifecycle Governance</CardTitle>
            <CardDescription>
              Stage transitions, manual overrides and refused transitions across the brokerage
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {lifecycleStatsError ? (
              <p className="text-sm text-destructive">
                Lifecycle statistics could not be loaded — {lifecycleStatsError}
              </p>
            ) : !lifecycleStats || lifecycleStats.totalTransitions === 0 ? (
              <p className="text-sm text-muted-foreground">
                No stage transitions have been recorded in the lifecycle audit log yet.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div className="rounded-lg border p-3">
                    <p className="text-2xl font-bold">{lifecycleStats.totalTransitions}</p>
                    <p className="text-xs text-muted-foreground">Stage transitions</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-2xl font-bold text-amber-600">{lifecycleStats.overrideCount}</p>
                    <p className="text-xs text-muted-foreground">Manual overrides</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-2xl font-bold text-destructive">{lifecycleStats.failedTransitions}</p>
                    <p className="text-xs text-muted-foreground">Refused transitions</p>
                  </div>
                </div>

                {Object.keys(lifecycleStats.stageDistribution).length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">
                      Transitions by stage entered
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(lifecycleStats.stageDistribution)
                        .sort((a, b) => b[1] - a[1])
                        .map(([s, n]) => (
                          <span key={s} className="rounded-full border px-2.5 py-1 text-xs">
                            {s.replace(/_/g, " ")} · {n}
                          </span>
                        ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {timedStages.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">
                  Average time in stage
                </p>
                <div className="space-y-1.5">
                  {timedStages.map(([s, m]) => (
                    <div key={s} className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{s.replace(/_/g, " ")}</span>
                      <span className="font-medium">
                        {m.averageDays}d <span className="text-xs text-muted-foreground">({m.count})</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Listings Performance Table */}
        <Card>
          <CardHeader>
            <CardTitle>Listing Performance</CardTitle>
            <CardDescription>Views and engagement by listing</CardDescription>
          </CardHeader>
          <CardContent>
            {listings && listings.length > 0 ? (
              <div className="space-y-3">
                {listings.slice(0, 10).map((listing) => (
                  <div key={listing.id} className="flex items-center justify-between p-3 border rounded-lg">
                    <div className="flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full ${
                        listing.status === "active" ? "bg-green-500" : 
                        listing.status === "pending" ? "bg-amber-500" : "bg-muted"
                      }`} />
                      <div>
                        <p className="font-medium text-sm">Listing #{listing.id.slice(0, 8)}</p>
                        <p className="text-xs text-muted-foreground capitalize">{statusWords(listing)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-6 text-sm">
                      <div className="text-right">
                        <p className="font-medium">{listing.showing_count || 0}</p>
                        <p className="text-xs text-muted-foreground">Views</p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">{computeDaysOnMarket(listing.go_live_date) ?? 0}</p>
                        <p className="text-xs text-muted-foreground">Days</p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">${((listing.list_price || 0) / 1000).toFixed(0)}K</p>
                        <p className="text-xs text-muted-foreground">Price</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No listings to analyze yet</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
