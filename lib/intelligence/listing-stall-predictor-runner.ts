// lib/intelligence/listing-stall-predictor-runner.ts
//
// Live side of the LISTING-STALL PREDICTOR — for an active in-house listing, gather the real signals
// (days on market from go_live/listing date, showing momentum over two 14-day windows, offer count),
// predict the stall (pure predictListingStall), and when it's heading for one hand the play to the
// Listing Concierge over the bus EARLY (before relist_recovery's after-the-fact net). Idempotent per
// (listing, play) within the window. Best-effort; never throws.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getPredictorTuning } from "./predictor-learning-runner"
import { shouldFireWithTuning } from "./predictor-learning"

// TOMBSTONE: lib/intelligence/listing-stall-predictor.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/listing-stall-predictor.ts
//
// LISTING-STALL PREDICTOR (pure) — relist_recovery catches a listing AFTER it expired without
// selling; this catches it BEFORE. A great listing agent feels a stall coming: days on market past
// the area's pace, showings drying up, no offers. This reads those real signals and predicts the
// stall early enough to DO something — a marketing refresh while there's still time, or a price
// conversation before the listing goes stale in buyers' minds. The Listing Concierge runs the play
// (gated), so it's the team getting ahead of a problem, not reacting to one. Pure (no I/O), tested.

type StallRisk = "none" | "watch" | "elevated" | "high"
type StallPlay = "marketing_refresh" | "price_strategy" | "hold" | null

interface ListingStallInput {
  daysOnMarket: number
  /** the local benchmark (area median DOM); null → use a conservative default. */
  areaMedianDom: number | null
  /** showings in the last 14 days and the 14 before that (to detect decline). */
  showingsLast14: number
  showingsPrev14: number
  /** offers received to date. */
  offers: number
}

interface ListingStallPrediction {
  risk: StallRisk
  /** elevated or high — worth a manager play now. */
  willStall: boolean
  reasons: string[]
  recommendedPlay: StallPlay
}

const DEFAULT_MEDIAN_DOM = 30 // a conservative national-ish default when no area benchmark is known.

/** Predict whether an active listing is heading for a stall, and the play to run. Pure. */
export function predictListingStall(input: ListingStallInput): ListingStallPrediction {
  const reasons: string[] = []
  let score = 0

  const median = input.areaMedianDom && input.areaMedianDom > 0 ? input.areaMedianDom : DEFAULT_MEDIAN_DOM
  const ratio = input.daysOnMarket / median

  // 1. Days on market vs the area's pace.
  if (ratio >= 1.5) { score += 3; reasons.push(`${input.daysOnMarket}d on market — well past the area's ~${median}d pace`) }
  else if (ratio >= 1.0) { score += 2; reasons.push(`${input.daysOnMarket}d on market — at/over the area's ~${median}d pace`) }
  else if (ratio >= 0.7) { score += 1 }

  // 2. Showing momentum — is interest drying up?
  const declined = input.showingsPrev14 > 0 && input.showingsLast14 < input.showingsPrev14 * 0.5
  if (declined) { score += 2; reasons.push(`showings fell off (${input.showingsPrev14} → ${input.showingsLast14} in the last two weeks)`) }
  const cold = input.daysOnMarket >= 21 && input.showingsLast14 <= 1
  if (cold) { score += 2; reasons.push(`showings have gone cold (${input.showingsLast14} in the last two weeks)`) }

  // 3. No offers while time passes.
  if (input.offers === 0 && input.daysOnMarket >= median) { score += 2; reasons.push("no offers yet despite time on market") }

  const risk: StallRisk = score >= 6 ? "high" : score >= 4 ? "elevated" : score >= 2 ? "watch" : "none"
  const willStall = risk === "elevated" || risk === "high"

  // The play: showings still happening but no offers → it's priced wrong (price_strategy). Showings
  // drying up → it's a visibility problem (marketing_refresh). Healthy → hold.
  let recommendedPlay: StallPlay = null
  if (willStall) {
    const showingsHealthy = input.showingsLast14 >= 2 && !declined
    recommendedPlay = showingsHealthy && input.offers === 0 ? "price_strategy"
      : (declined || cold) ? "marketing_refresh"
      : "price_strategy"
  } else if (risk === "watch") {
    recommendedPlay = "hold"
  }

  return { risk, willStall, reasons, recommendedPlay }
}


type Svc = ReturnType<typeof createServiceClient>
const DAY = 86_400_000

export interface PredictStallArgs {
  brokerageId: string
  listingId: string
  sellerContactId: string | null
  propertyAddress?: string | null
  goLiveAt: string | null
  areaMedianDom?: number | null
  now?: string
}

export async function predictAndPublishStall(args: PredictStallArgs, client?: Svc): Promise<{ published: boolean; risk: string; play: string | null }> {
  const svc = client ?? createServiceClient()
  const nowMs = new Date(args.now ?? new Date().toISOString()).getTime()
  if (!args.goLiveAt) return { published: false, risk: "none", play: null }
  const daysOnMarket = Math.max(0, Math.floor((nowMs - new Date(args.goLiveAt).getTime()) / DAY))

  // Showing momentum — two 14-day windows.
  const w0 = new Date(nowMs - 14 * DAY).toISOString()
  const w1 = new Date(nowMs - 28 * DAY).toISOString()
  const countShowings = async (from: string, to: string): Promise<number> => {
    const { count } = await svc.from("showings").select("id", { count: "exact", head: true })
      .eq("listing_id", args.listingId).gte("scheduled_at", from).lt("scheduled_at", to)
    return count ?? 0
  }
  const [showingsLast14, showingsPrev14] = await Promise.all([
    countShowings(w0, new Date(nowMs).toISOString()),
    countShowings(w1, w0),
  ])

  // Offers to date.
  const { count: offers } = await svc.from("offers").select("id", { count: "exact", head: true })
    .eq("listing_id", args.listingId)

  const prediction = predictListingStall({
    daysOnMarket, areaMedianDom: args.areaMedianDom ?? null,
    showingsLast14, showingsPrev14, offers: offers ?? 0,
  })

  if (!prediction.willStall || !prediction.recommendedPlay || prediction.recommendedPlay === "hold") {
    return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }
  }
  if (!args.sellerContactId) return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }

  // SELF-IMPROVING — consult the brokerage's listing-stall track record; raise the bar if its plays
  // have been missing (only the strongest signal fires). Honest on thin data.
  const tuning = await getPredictorTuning(svc, args.brokerageId, "listing_stall").catch(() => null)
  if (tuning && !shouldFireWithTuning(prediction.risk, tuning)) {
    return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }
  }

  // Idempotent: don't re-predict the same play for the same listing within ~10 days.
  const since = new Date(nowMs - 10 * DAY).toISOString()
  const { data: prior } = await svc.from("manager_signals")
    .select("id").eq("brokerage_id", args.brokerageId).eq("signal_type", "listing_stall_predicted")
    .eq("entity_id", args.listingId).gte("created_at", since).ilike("message", `%${prediction.recommendedPlay}%`).limit(1).maybeSingle()
  if (prior) return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }

  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const r = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "listing_concierge", toManager: "listing_concierge",
      signalType: "listing_stall_predicted",
      message: `Stall predicted (${prediction.risk}) on ${args.propertyAddress ?? "a listing"} — run the ${prediction.recommendedPlay} play early: ${prediction.reasons[0] ?? ""}`,
      entityType: "listing", entityId: args.listingId, contactId: args.sellerContactId,
      payload: { play: prediction.recommendedPlay, risk: prediction.risk, reasons: prediction.reasons, property_address: args.propertyAddress ?? null },
    }, svc)
    return { published: !!(r as any).ok, risk: prediction.risk, play: prediction.recommendedPlay }
  } catch {
    return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }
  }
}
