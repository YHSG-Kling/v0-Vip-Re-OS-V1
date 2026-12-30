import { NextResponse } from "next/server"
import { settleAdLaunchRequests } from "@/lib/ads/ad-manager"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decideCronRun } from "@/lib/kernel/cron-logging"
import { createServiceClient } from "@/lib/supabase/service"
import { proposeAdOptimizations, proposeAdLaunches } from "@/lib/ads/ad-manager"
import { proposeCompetitorInspiredCreative } from "@/lib/ads/ad-creative-engine"
import { publishLaunchingCampaigns } from "@/lib/ads/launch-assembler"

/**
 * app/api/cron/ads-manager-sweep/route.ts
 *
 * The Ads Manager's loop, two passes each tick:
 *   1. OPTIMIZE — for brokerages with a LIVE campaign, roll up performance and
 *      propose spend actions (scale winner / pause loser), judged ONLY by real
 *      outcomes (cost-per-lead, leads). Nothing moves money without human approval
 *      + the spend cap.
 *   2. CREATE — for brokerages with competitor-ad intelligence, auto-generate NEW
 *      ad creatives inspired by high-performing competitor ads (fresh copy + an
 *      Asset-Manager video) into the ad_creative approval queue.
 *   3. LAUNCH — approved campaigns (and staged streaming-TV drafts) whose
 *      account is connected get a launch proposal (lib/ads/ad-manager.ts
 *      proposeAdLaunches); the approval of that action is the human gate.
 * Auth: CRON_SECRET.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(request: Request) {
  const authError = verifyCronAuth(request)
  if (authError) return authError
  const cronDoor = await decideCronRun({ cron_name: "ads-manager-sweep", cron_path: "/app/api/cron/ads-manager-sweep/route.ts" }) // cron decision door (155R1)
  if (cronDoor.held) return NextResponse.json({ success: true, held: true, decision: cronDoor.decision })
  try {
    const svc = createServiceClient()
    const { data: live } = await svc.from("ad_campaigns").select("brokerage_id").in("status", ["live", "launching"])
    const { data: competitors } = await svc.from("competitor_ads").select("brokerage_id").limit(2000)
    const optimizeIds = Array.from(new Set((live ?? []).map((r: { brokerage_id: string }) => r.brokerage_id)))
    const createIds = Array.from(new Set((competitors ?? []).map((r: { brokerage_id: string }) => r.brokerage_id)))

    // ONE clock for the sweep (wave 159 round QZ, lane YE, OI-P10-7): the proposer and the rebalance loop both refuse to act on
    // a reading older than 48 hours at this instant, and say how many campaigns they skipped for it.
    const now = new Date()
    let scanned = 0, proposed = 0, creativesProposed = 0, published = 0, launchesProposed = 0, staleSkipped = 0
    for (const bid of optimizeIds) {
      const res = await proposeAdOptimizations(bid, svc, now)
      scanned += res.scanned; proposed += res.proposed; staleSkipped += res.staleSkipped
      // Publish approved+validated 'launching' campaigns to the platform (real create).
      // Waiting spend requests follow the payer and expire (lib/ads/ad-manager.ts settleAdLaunchRequests).
      await settleAdLaunchRequests(svc, bid)
      const pub = await publishLaunchingCampaigns(bid, svc)
      published += pub.published
    }
    // 3. LAUNCH — approved campaigns with an approved creative and a connected
    //    account (and staged streaming-TV drafts with Vibe connected) get a
    //    launch proposal, so nothing approved waits for someone to find a button.
    const { data: launchable } = await svc.from("ad_campaigns").select("brokerage_id, platform, status")
      .in("status", ["approved", "draft"])
    const launchIds = (launchable ?? [])
      .filter((r: { platform: string; status: string }) => r.status === "approved" || ((r.platform === "vibe_ctv" || r.platform === "chatgpt") && r.status === "draft"))
      .map((r: { brokerage_id: string }) => r.brokerage_id)
    for (const bid of Array.from(new Set(launchIds))) {
      const res = await proposeAdLaunches(bid, svc)
      launchesProposed += res.proposed
    }
    for (const bid of createIds) {
      const res = await proposeCompetitorInspiredCreative(bid, svc)
      creativesProposed += res.proposed
    }

    // THE OUTCOME LOOP — distribution intelligence: budget follows CPL via
    // GATED rebalance proposals on the manager bus (a human approves before
    // money moves). Feedback-conditioned generation runs inside the
    // listing-ad producer at creative time.
    let rebalancesProposed = 0, staleLeftOutOfRebalance = 0
    try {
      const { runAdOutcomeLoop } = await import("@/lib/ads/ad-outcome-loop")
      const loop = await runAdOutcomeLoop(svc, now)
      rebalancesProposed = loop.rebalancesProposed
      staleLeftOutOfRebalance = loop.staleCampaignsLeftOut
    } catch { /* loop retries next sweep */ }

    return NextResponse.json({ ok: true, optimize_brokerages: optimizeIds.length, create_brokerages: createIds.length, scanned, proposed, staleSkipped, creativesProposed, published, launchesProposed, rebalancesProposed, staleLeftOutOfRebalance })
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 })
  }
}
