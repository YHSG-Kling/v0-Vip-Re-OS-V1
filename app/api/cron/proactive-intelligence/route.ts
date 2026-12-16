/**
 * app/api/cron/proactive-intelligence/route.ts
 *
 * ACTIVATES THE PROACTIVE INTELLIGENCE LAYER — daily sweep that fires the autonomous detectors
 * that were built but never triggered: buyer-stall, listing-stall, stuck-stage, and the
 * relationship-health lifecycle router. Each detector is PURE + GATED + IDEMPOTENT (it PROPOSES a
 * play into the gate / publishes a deduped manager signal — never auto-sends), so this turns the
 * OS from reactive to proactive without spam. Capped per brokerage so the first run never floods
 * the approval queue; the runners dedup on the signal bus across runs.
 *
 * System-context: CRON_SECRET auth, service client, best-effort per item (one failure never aborts).
 */
import { NextResponse } from "next/server"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decideCronRun } from "@/lib/kernel/cron-logging"
import { createServiceClient } from "@/lib/supabase/service"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const PER_BROKERAGE_CAP = 60

export async function GET(request: Request) {
  const unauthorized = verifyCronAuth(request)
  if (unauthorized) return unauthorized
  const cronDoor = await decideCronRun({ cron_name: "proactive-intelligence", cron_path: "/app/api/cron/proactive-intelligence/route.ts" }) // cron decision door (155R1)
  if (cronDoor.held) return NextResponse.json({ success: true, held: true, decision: cronDoor.decision })

  const svc = createServiceClient()
  const ranAt = new Date().toISOString()
  let mlsLiveConfirmed = 0
  let brokerages = 0, healthPlays = 0, buyerStall = 0, stuckStage = 0, listingStall = 0, cancelFollowups = 0, sellerNurture = 0, metricsUpserted = 0, weeklyReports = 0, mlsReminders = 0, staleVideos = 0, staleRuns = 0, strandedOffers = 0, staleTouchpoints = 0, closingOverdue = 0, reaperEscalated = 0, reaperReaped = 0, referralUpdates = 0, referralAppreciations = 0, errors = 0

  const [
    { predictAndPublishBuyerStall },
    { detectAndPublishStuckStage },
    { predictAndPublishStall },
    { runHealthLifecyclePlays },
    { runSellerConversionNurture },
    { rollupListingMetrics },
    { runSellerWeeklyReports },
    { runReaperNet },
    { ensureNationalMarketPulse },
  ] = await Promise.all([
    import("@/lib/intelligence/buyer-stall-predictor-runner"),
    import("@/lib/intelligence/stuck-stage-detector-runner"),
    import("@/lib/intelligence/listing-stall-predictor-runner"),
    import("@/lib/intelligence/health-lifecycle-runner"),
    import("@/lib/agents/seller-conversion-nurture"),
    import("@/lib/listings/listing-metrics-rollup"),
    import("@/lib/listings/seller-weekly-report-runner"),
    import("@/lib/intelligence/reaper-net"),
    import("@/lib/listings/market-pulse-runner"),
  ])

  // National buyer "Market Pulse" — generated ONCE per week (the seller portal reads it). Outside the
  // per-brokerage loop so the scrape + AI distill runs once, not per tenant. Idempotent per week.
  let marketPulse = "skipped"
  try { const r = await ensureNationalMarketPulse(svc); marketPulse = r.reused ? "reused" : r.generated ? `generated(${r.insightCount} from ${r.sourceCount} threads)` : "unavailable" } catch { errors++ }

  const { data: brks } = await svc.from("brokerages").select("id")
  for (const b of (brks ?? []) as Array<{ id: string }>) {
    const brokerageId = b.id
    brokerages++

    // (1) Relationship-health lifecycle router — routes stale/at-risk relationships to the right
    //     manager (a per-brokerage sweep, gated proposals).
    try { const r = await runHealthLifecyclePlays(brokerageId, svc, { limit: PER_BROKERAGE_CAP }); healthPlays += (r as any)?.proposed ?? (r as any)?.routed ?? 0 } catch { errors++ }

    // (2) Buyer-stall + stuck-stage on active buyers (one property_preferences row per buyer).
    try {
    // SITE TRAFFIC LEARNING — the tenant's site reads its own visitors weekly
    // (gated insights notification; nothing auto-mutates a public page).
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { runSiteTrafficInsights } = await import("@/lib/kernel/site-traffic-insights")
      await runSiteTrafficInsights(createServiceClient())
    } catch (e) {
      console.error("[ProactiveIntelligence] site traffic insights:", e)
    }

      const { data: buyers } = await svc.from("property_preferences")
        .select("contact_id").not("contact_id", "is", null).eq("brokerage_id", brokerageId).limit(PER_BROKERAGE_CAP)
      for (const p of (buyers ?? []) as Array<{ contact_id: string }>) {
        try { const s = await predictAndPublishBuyerStall({ brokerageId, contactId: p.contact_id }, svc); if (s.published) buyerStall++ } catch { errors++ }
        try { const k = await detectAndPublishStuckStage({ brokerageId, contactId: p.contact_id }, svc); if (k.published) stuckStage++ } catch { errors++ }
      }
    } catch { errors++ }

    // (3) Listing-stall on the brokerage's active inventory.
    try {
      const { data: listings } = await svc.from("listings")
        .select("id, seller_contact_id, go_live_date, address").eq("brokerage_id", brokerageId).eq("status", "active").limit(PER_BROKERAGE_CAP)
      for (const l of (listings ?? []) as Array<{ id: string; seller_contact_id: string | null; go_live_date: string | null; address: string | null }>) {
        try {
          const s = await predictAndPublishStall({
            brokerageId, listingId: l.id, sellerContactId: l.seller_contact_id ?? null,
            goLiveAt: l.go_live_date ?? null, propertyAddress: l.address ?? null,
          }, svc)
          if (s.published) listingStall++
        } catch { errors++ }
      }
    } catch { errors++ }

    // (4) TOMBSTONE (wave 159 QZ, lane QH — QZ17): the showing-cancellation follow-up ran here, hand-wired. It rides the reaper
    //     net now — lib/intelligence/reaper-net.ts domain `cancelled_tour_unfollowed` (shopping_agent, this cron's step 9), the
    //     same play under the same cap; `cancelFollowups` below is read from that entry's result.

    // (5) Seller-conversion nurture — don't drop the homeowner who showed seller intent but hasn't
    //     booked a listing consult. Multi-manager mirror of the buyer nurture: Listing Concierge hands
    //     off to the Asset Manager to commission a personal value reel, delivered to the seller-mode
    //     portal by the Campaign Orchestrator. One gated handoff per contact per 30-day cooldown.
    try { const r = await runSellerConversionNurture(brokerageId, svc, { limit: PER_BROKERAGE_CAP }); sellerNurture += r.handedOff } catch { errors++ }

    // (6) Listing-metrics rollup — the missing writer for listing_metrics. Aggregates the real
    //     written sources (showings/saves/inquiries/views) into one cumulative row per active listing
    //     so the seller portal's proof-of-work + DOM stop reading from a permanently-empty table.
    try { const r = await rollupListingMetrics(brokerageId, svc, { limit: PER_BROKERAGE_CAP }); metricsUpserted += r.upserted } catch { errors++ }

    // (7) Seller weekly reports — the missing writer for seller_weekly_reports. Synthesizes the week's
    //     real evidence (showings/views/saves/inquiries/feedback/reach) into a client-safe digest the
    //     seller-mode portal surfaces, so the seller stays engaged between agent touches. Idempotent
    //     per (listing, week); the current week's report refreshes daily and finalizes at week end.
    try { const r = await runSellerWeeklyReports(brokerageId, svc, { limit: PER_BROKERAGE_CAP }); weeklyReports += r.upserted } catch { errors++ }

    // (8) TOMBSTONE (wave 159 QZ, lane QH — QZ17): the MLS-number entry reminder ran here, hand-wired. It rides the reaper net
    //     now — lib/intelligence/reaper-net.ts domain `live_listing_no_mls_number` (listing_concierge, step 9), the same nudge
    //     under the same cap; `mlsReminders` below is read from that entry's result.

    // (8b) MLS LIVE VERIFICATION (wave 143, lane 143A) — the listings the OS says are live on the MLS that no feed has
    //      confirmed yet. RentCast / the tenant's IDX are asked (bounded, at most once a day per listing); a `confirmed`
    //      verdict records the ACTUAL live date (listings.mls_live_date_actual) and DOM starts counting from it; a
    //      contradicted number or an overdue absence belle the agent. Idempotent.
    try {
      const { runMlsLiveVerificationSweep } = await import("@/lib/listings/mls-live-verification")
      const r = await runMlsLiveVerificationSweep(svc as any, brokerageId, { limit: Math.min(PER_BROKERAGE_CAP, 10) })
      mlsLiveConfirmed += r.confirmed
      if (r.errors > 0) errors++
    } catch { errors++ }

    // (9) THE REAPER NET (proactive lane) — one governed sweep of every "nothing falls through"
    //     reaper for this brokerage: stale video workflows (Asset Mgr), stalled automation chains
    //     (Campaign Orchestrator), stranded accepted offers + deals overdue past their close date
    //     (Deal Coordinator), and missed past-client touches (Sphere). Each is idempotent and records
    //     to the reaper_runs ledger (the autonomy receipt the standup reads). The bus-handoff reaper
    //     runs in the manager-signals cron (signals lane) so cadences stay disjoint — no double-firing.
    //     A reaper that throws is recorded (reaper_runs + the Exception Center) and counted in `errors`.
    try {
      const net = await runReaperNet(brokerageId, svc, { lane: "proactive" })
      reaperEscalated += net.totals.escalated
      reaperReaped += net.totals.reaped
      for (const r of net.results) {
        if (r.detail?.startsWith("reaper_error")) errors++
        if (r.domain === "cancelled_tour_unfollowed") cancelFollowups += r.reaped
        else if (r.domain === "live_listing_no_mls_number") mlsReminders += r.escalated
        else if (r.domain === "stale_video_workflows") staleVideos += r.escalated
        else if (r.domain === "stale_workflow_runs") staleRuns += r.escalated
        else if (r.domain === "stranded_offers") strandedOffers += r.escalated
        else if (r.domain === "lifetime_touchpoints") staleTouchpoints += r.reaped
        else if (r.domain === "closing_overdue") closingOverdue += r.escalated
      }
    } catch { errors++ }

    // (10) REFERRER LOVE LOOP (Sphere) — contacts who referred a friend get gated,
    //      privacy-tasteful milestone updates + the configured close-time appreciation.
    //      Idempotent per (referral, stage); nothing auto-sends.
    try {
      const { runReferralAppreciation } = await import("@/lib/kernel/referral-appreciation")
      const ra = await runReferralAppreciation(brokerageId, svc)
      referralUpdates += ra.updatesProposed
      referralAppreciations += ra.appreciationsProposed
    } catch { errors++ }
  }

  return NextResponse.json({ ran_at: ranAt, brokerages, marketPulse, healthPlays, buyerStall, stuckStage, listingStall, cancelFollowups, sellerNurture, metricsUpserted, weeklyReports, mlsReminders, mlsLiveConfirmed, staleVideos, staleRuns, strandedOffers, staleTouchpoints, closingOverdue, reaperEscalated, reaperReaped, referralUpdates, referralAppreciations, errors })
}
