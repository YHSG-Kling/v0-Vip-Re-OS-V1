"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Star, TrendingUp } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { vendorJobPerformance, type VendorJobPerformance } from "@/lib/intelligence/user-type-briefs/types"

interface PanelBooking {
  status?: string | null
  created_at?: string | null
  completed_at?: string | null
  scheduled_date?: string | null
}

interface JobPerformancePanelProps {
  vendorId: string
  /**
   * The vendor's bookings as the page already read them (app/vendor/dashboard/page.tsx → getAllVendorBookings). Given,
   * the panel counts THESE rows rather than running a second, unlimited vendor_bookings read whose error it dropped —
   * so its "Completed" is the tile's "Completed" (wave 159 round QZ, lane SF: one reader per screen).
   */
  bookings?: readonly PanelBooking[]
}

export function JobPerformancePanel({ vendorId, bookings: pageBookings, className }: JobPerformancePanelProps & { className?: string }) {
  // The page's rows when it passed them — then the rates are drawn on the FIRST render, server-side, with no spinner and no
  // second read; otherwise this vendor's bookings, read here (the panel's original read). undefined = still loading.
  const [ownBookings, setOwnBookings] = useState<readonly PanelBooking[] | null | undefined>(pageBookings)
  const [avgRating, setAvgRating] = useState<number | null | undefined>(undefined)

  useEffect(() => {
    let live = true
    async function load() {
      const supabase = createClient()
      if (!pageBookings) {
        const { data, error } = await supabase
          .from("vendor_bookings")
          .select("id, status, created_at, completed_at, scheduled_date")
          .eq("vendor_id", vendorId)
        if (error) console.error("[job-performance] bookings unreadable:", error.message)
        if (live) setOwnBookings(error ? null : ((data ?? []) as PanelBooking[]))
      } else if (live) setOwnBookings(pageBookings)

      // Get vendor rating — the vendor_ratings review rollup; null = not yet rated (never 0 stars).
      // TOMBSTONE: read vendors.rating; survivor: the rollup (pattern of app/dashboard/vendors/page.tsx).
      const { data: rollup } = await supabase
        .from("vendor_ratings")
        .select("review_avg, review_count")
        .eq("vendor_id", vendorId)
        .maybeSingle()
      if (live) setAvgRating(rollup && Number(rollup.review_count) > 0 && Number(rollup.review_avg) > 0 ? Number(rollup.review_avg) : null)
    }

    load()
    return () => { live = false }
  }, [vendorId, pageBookings])

  if (ownBookings === undefined) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="text-lg">Job Performance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-8">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        </CardContent>
      </Card>
    )
  }
  if (ownBookings === null) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="text-lg">Job Performance</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Your jobs could not be read just now, so no rate is shown. Refresh in a moment.</p>
        </CardContent>
      </Card>
    )
  }

  // The rates come from vendorJobPerformance (lib/intelligence/user-type-briefs/types.ts) — over the SAME counter as the
  // dashboard tiles (vendorJobCounts), and null where nothing can answer them (wave 159 round QZ, lane TG: a vendor with no
  // finished job read "Completion Rate 0%" and "On-Time Delivery 0%").
  return <JobPerformanceView perf={vendorJobPerformance(ownBookings, new Date())} avgRating={avgRating} className={className} />
}

/** PRESENTATIONAL — the measured states of the panel (no I/O). avgRating: undefined = still loading, null = not yet rated. */
function JobPerformanceView({ perf, avgRating, className }: { perf: VendorJobPerformance; avgRating: number | null | undefined; className?: string }) {
  const trend = perf.bookedThisMonth - perf.bookedLastMonth
  const trendPercent = perf.bookedLastMonth > 0 ? ((trend / perf.bookedLastMonth) * 100).toFixed(0) : null
  const rate = (label: string, value: number | null, caption: string, none: string) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm font-bold">{value === null ? "Not measured yet" : `${value.toFixed(0)}%`}</span>
      </div>
      {value === null ? (
        <p className="text-xs text-muted-foreground">{none}</p>
      ) : (
        <>
          <Progress value={value} className="h-2" aria-label={`${label} ${value.toFixed(0)}%`} />
          <p className="text-xs text-muted-foreground">{caption}</p>
        </>
      )}
    </div>
  )

  return (
    <Card className={className}>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Job Performance</CardTitle>
        <CardDescription>Your performance metrics</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Rating */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Your Rating</span>
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 fill-yellow-400 text-yellow-700" aria-hidden="true" />
            <span className="font-bold">{avgRating === undefined ? "Loading…" : avgRating === null ? "Not yet rated" : avgRating.toFixed(1)}</span>
            {typeof avgRating === "number" && <span className="text-sm text-muted-foreground">/ 5</span>}
          </div>
        </div>

        {rate("Completion rate", perf.completionRate,
          `${perf.counts.completed} of ${perf.ended} finished ${perf.ended === 1 ? "job" : "jobs"} completed`,
          "Measured once a job is completed, cancelled or missed.")}
        {rate("On-time delivery", perf.onTimeRate,
          `${perf.onTime} of ${perf.onTimeMeasured} completed ${perf.onTimeMeasured === 1 ? "job" : "jobs"} on or before the scheduled day`,
          "Measured once a completed job has its scheduled and completion dates.")}

        {/* New bookings this month. The "Completed" box that sat beside it repeated the dashboard's "Completed" tile. */}
        <div className="rounded-lg bg-blue-50 p-3 dark:bg-blue-950/20">
          <TrendingUp className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <p className="mt-1 text-xl font-bold text-blue-700">{perf.bookedThisMonth}</p>
          <p className="text-xs text-blue-700">
            Booked this month{trend !== 0 && trendPercent !== null ? ` (${trend > 0 ? "+" : ""}${trendPercent}% on last month)` : ""}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
