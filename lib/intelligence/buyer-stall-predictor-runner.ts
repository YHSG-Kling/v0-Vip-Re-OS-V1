// lib/intelligence/buyer-stall-predictor-runner.ts
//
// Live side of the BUYER-STALL PREDICTOR — gather a buyer's real signals (tour volume + momentum over
// two 30-day windows, offers written, days since first tour), predict the stall (pure
// predictBuyerStall), and when they're stalling hand the play to the Shopping Agent over the bus so
// it proposes a GATED reset (recalibrate / re-energize). Idempotent per (contact, play). Best-effort.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getPredictorTuning } from "./predictor-learning-runner"
import { shouldFireWithTuning } from "./predictor-learning"

// TOMBSTONE: lib/intelligence/buyer-stall-predictor.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/buyer-stall-predictor.ts
//
// BUYER-STALL PREDICTOR (pure) — the buyer-side counterpart to the listing-stall predictor. A buyer
// who's toured many homes over weeks and still hasn't written an offer is quietly at risk: fatigue,
// price expectations that don't match the market, indecision — and the very real danger of drifting
// to another agent. A great buyer's agent FEELS this and resets the conversation. This reads the real
// signals (tour volume + momentum, offers written, time active) and decides the Shopping Agent's play
// — recalibrate expectations, re-energize with fresh matches, or hold. Pure (no I/O), unit-tested.

type BuyerStallRisk = "none" | "watch" | "elevated" | "high"
type BuyerPlay = "recalibrate" | "re_energize" | "hold" | null

interface BuyerStallInput {
  /** total tours/showings the buyer has attended. */
  toursTotal: number
  /** tours in the last 30 days and the 30 before (to detect momentum loss). */
  toursLast30: number
  toursPrev30: number
  /** offers the buyer has written. */
  offersMade: number
  /** days since their first tour (how long they've been actively looking). */
  daysSinceFirstTour: number
}

interface BuyerStallPrediction {
  risk: BuyerStallRisk
  /** elevated or high — worth a Shopping Agent play now. */
  willStall: boolean
  reasons: string[]
  recommendedPlay: BuyerPlay
}

const MANY_TOURS = 6       // touring a lot…
const LONG_SEARCH = 30     // …over a long stretch…
const FATIGUE_TOURS = 10   // …or an unusually high tour count outright.

/** Predict whether an active buyer is stalling, and the play to run. Pure. */
export function predictBuyerStall(input: BuyerStallInput): BuyerStallPrediction {
  const reasons: string[] = []
  let score = 0

  const tours = Math.max(0, input.toursTotal ?? 0)
  const noOffers = (input.offersMade ?? 0) === 0

  // 1. Lots of touring, no offers, over a long stretch → expectations/decision problem. This is the
  //    buyer-stall signature on its own (elevated), independent of momentum.
  if (noOffers && tours >= MANY_TOURS && input.daysSinceFirstTour >= LONG_SEARCH) {
    score += 4; reasons.push(`${tours} tours over ${input.daysSinceFirstTour}d with no offer written`)
  } else if (noOffers && tours >= FATIGUE_TOURS) {
    score += 4; reasons.push(`${tours} tours and still no offer — likely fatigue or expectations`)
  } else if (noOffers && tours >= MANY_TOURS) {
    score += 2; reasons.push(`${tours} tours, no offer yet`)
  }

  // 2. Tour momentum dropping off — losing interest or drifting away.
  const declined = input.toursPrev30 > 0 && input.toursLast30 < input.toursPrev30 * 0.5
  if (declined) { score += 2; reasons.push(`touring slowed (${input.toursPrev30} → ${input.toursLast30} in the last two months)`) }
  const wentCold = input.daysSinceFirstTour >= LONG_SEARCH && input.toursLast30 === 0
  if (wentCold) { score += 2; reasons.push("no tours in the last month") }

  const risk: BuyerStallRisk = score >= 6 ? "high" : score >= 4 ? "elevated" : score >= 2 ? "watch" : "none"
  const willStall = risk === "elevated" || risk === "high"

  // The play: still touring but no offers → recalibrate expectations/criteria. Touring dried up →
  // re-energize with fresh matches. Healthy/new → hold.
  let recommendedPlay: BuyerPlay = null
  if (willStall) {
    const stillTouring = input.toursLast30 >= 2 && !wentCold
    recommendedPlay = stillTouring && noOffers ? "recalibrate"
      : (declined || wentCold) ? "re_energize"
      : "recalibrate"
  } else if (risk === "watch") {
    recommendedPlay = "hold"
  }

  return { risk, willStall, reasons, recommendedPlay }
}


type Svc = ReturnType<typeof createServiceClient>
const DAY = 86_400_000

export interface PredictBuyerStallArgs {
  brokerageId: string
  contactId: string
  now?: string
}

export async function predictAndPublishBuyerStall(args: PredictBuyerStallArgs, client?: Svc): Promise<{ published: boolean; risk: string; play: string | null }> {
  const svc = client ?? createServiceClient()
  const nowMs = new Date(args.now ?? new Date().toISOString()).getTime()

  // Tours (showings) for this buyer.
  const { data: showings } = await svc.from("showings")
    .select("scheduled_at").eq("contact_id", args.contactId).limit(500)
  const tourTimes = ((showings ?? []) as { scheduled_at: string | null }[])
    .map((s) => (s.scheduled_at ? new Date(s.scheduled_at).getTime() : NaN))
    .filter((t) => Number.isFinite(t))
  const toursTotal = tourTimes.length
  if (toursTotal === 0) return { published: false, risk: "none", play: null }

  const toursLast30 = tourTimes.filter((t) => t >= nowMs - 30 * DAY).length
  const toursPrev30 = tourTimes.filter((t) => t < nowMs - 30 * DAY && t >= nowMs - 60 * DAY).length
  const daysSinceFirstTour = Math.floor((nowMs - Math.min(...tourTimes)) / DAY)

  // Offers written by this buyer.
  const { count: offersMade } = await svc.from("offers").select("id", { count: "exact", head: true })
    .eq("contact_id", args.contactId)

  const prediction = predictBuyerStall({ toursTotal, toursLast30, toursPrev30, offersMade: offersMade ?? 0, daysSinceFirstTour })

  if (!prediction.willStall || !prediction.recommendedPlay || prediction.recommendedPlay === "hold") {
    return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }
  }

  // SELF-IMPROVING — consult this brokerage's accumulated record for the buyer-stall predictor. If its
  // plays have been landing, fire at the normal bar; if they've been missing, only the strongest
  // signal passes (raise the bar). Honest on thin data (unproven → fires normally).
  const tuning = await getPredictorTuning(svc, args.brokerageId, "buyer_stall").catch(() => null)
  if (tuning && !shouldFireWithTuning(prediction.risk, tuning)) {
    return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }
  }

  // Idempotent — don't re-predict the same play for the same buyer within ~14 days.
  const since = new Date(nowMs - 14 * DAY).toISOString()
  const { data: prior } = await svc.from("manager_signals")
    .select("id").eq("brokerage_id", args.brokerageId).eq("signal_type", "buyer_stall_predicted")
    .eq("contact_id", args.contactId).gte("created_at", since).ilike("message", `%${prediction.recommendedPlay}%`).limit(1).maybeSingle()
  if (prior) return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }

  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const r = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "shopping_agent", toManager: "shopping_agent",
      signalType: "buyer_stall_predicted",
      message: `Buyer stall predicted (${prediction.risk}) — run the ${prediction.recommendedPlay} play: ${prediction.reasons[0] ?? ""}`,
      entityType: "contact", entityId: args.contactId, contactId: args.contactId,
      payload: { play: prediction.recommendedPlay, risk: prediction.risk, reasons: prediction.reasons },
    }, svc)
    return { published: !!(r as any).ok, risk: prediction.risk, play: prediction.recommendedPlay }
  } catch {
    return { published: false, risk: prediction.risk, play: prediction.recommendedPlay }
  }
}
