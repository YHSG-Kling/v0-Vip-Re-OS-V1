import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { generateAIResponse } from "@/lib/ai/models"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"

export interface PricePredictionResult {
  success: boolean
  predictionId?: string
  predictedPrice?: number
  confidenceScore?: number
  trendDirection?: "up" | "down" | "stable"
  trendPercentage?: number
  daysToSellEstimate?: number
  marketFactors?: Record<string, string>
  /** true when a stored prediction was still fresh and returned without a model call (PRICE_PREDICTION_FRESH_HOURS). */
  reused?: boolean
  error?: string
}

/**
 * THE SPEND BOUND (wave 159, lane 159D — review finding R2E-08). A prediction is a paid model call; the door that asks for one
 * is a button, so it was repeatable without limit. A stored prediction for THIS listing in THIS tenant younger than this many
 * hours is returned as it is — no model call, no write — unless the listing's latest CMA (the prediction's main input) was
 * created after it. 24 hours: a list-price prediction is a market read, and the market does not move inside a day; a new CMA
 * is a real new input and is itself an expensive, rate-limited act, so the bound cannot be walked around by clicking.
 */
export const PRICE_PREDICTION_FRESH_HOURS = 24

/**
 * Generate AI price prediction for a listing.
 * Writes to price_predictions, records pricing_history, checks trend thresholds,
 * and fires PRICE_ALERT_TRIGGERED if warranted.
 *
 * TENANT-PINNED (wave 159, lane 159D — review finding R2E-08). The listing was read by its id alone on the service client, so
 * any caller that named another brokerage's listing id (listing ids are public — app/listings/[listingId]) had that brokerage's
 * private CMA, history and comp scores fed to the model, was RETURNED the price, and wrote rows stamped with its own tenant on
 * the foreign listing. Now every read and write carries `.eq("brokerage_id", brokerageId)`: a listing that is not this tenant's
 * is "Listing not found" with no model call and no write. A read the database refuses stops the prediction (fail closed —
 * a model call on part of the context would be a confident wrong price). The caller's door decides WHO may ask
 * (app/actions/seller-cma.ts triggerPricePrediction: the session tenant, a staff seat, the one listing reach rule).
 */
export async function generatePricePrediction(
  listingId: string,
  brokerageId: string,
  actorUserId: string,
  opts: { now?: Date } = {},
): Promise<PricePredictionResult> {
  if (!listingId || !brokerageId) return { success: false, error: "Listing not found" }
  const supabase = createServiceClient()

  // Load listing — inside THIS tenant only.
  const { data: listing, error: listingError } = await supabase
    .from("listings")
    .select("*")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (listingError) {
    return { success: false, error: "The listing could not be read — no prediction was made." }
  }
  if (!listing) {
    return { success: false, error: "Listing not found" }
  }

  // The context — most recent CMA, pricing history, recent comp scores — and the last stored prediction, all inside THIS tenant.
  const [cmaRes, historyRes, scoresRes, lastRes] = await Promise.all([
    supabase
      .from("cma_reports")
      .select("recommended_price, price_range_low, price_range_high, market_conditions, quality_score, created_at")
      .eq("listing_id", listingId)
      .eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("pricing_history")
      .select("price, price_type, recorded_at")
      .eq("listing_id", listingId)
      .eq("brokerage_id", brokerageId)
      .order("recorded_at", { ascending: false })
      .limit(10),
    supabase
      .from("ai_comp_scores")
      .select("score, confidence_level, created_at")
      .eq("listing_id", listingId)
      .eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("price_predictions")
      .select("id, predicted_price, confidence_score, trend_direction, trend_percentage, days_to_sell_estimate, market_factors, created_at")
      .eq("listing_id", listingId)
      .eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  if (cmaRes.error || historyRes.error || scoresRes.error || lastRes.error) {
    return { success: false, error: "The listing's pricing context could not be read — no prediction was made." }
  }
  const cma = cmaRes.data as { recommended_price: number | null; price_range_low: number | null; price_range_high: number | null; market_conditions: string | null; quality_score: number | null; created_at: string | null } | null
  const priceHistory = (historyRes.data ?? []) as Array<{ price: number; price_type: string | null; recorded_at: string }>
  const compScores = (scoresRes.data ?? []) as Array<{ score: number; confidence_level: string | null; created_at: string | null }>

  // THE SPEND BOUND — a fresh stored prediction is the answer (see PRICE_PREDICTION_FRESH_HOURS).
  const last = lastRes.data as { id: string; predicted_price: number; confidence_score: number | null; trend_direction: string | null; trend_percentage: number | null; days_to_sell_estimate: number | null; market_factors: Record<string, string> | null; created_at: string | null } | null
  const nowMs = (opts.now ?? new Date()).getTime()
  const lastAt = last?.created_at ? Date.parse(last.created_at) : NaN
  const cmaAt = cma?.created_at ? Date.parse(cma.created_at) : NaN
  if (last && Number.isFinite(lastAt) && nowMs - lastAt < PRICE_PREDICTION_FRESH_HOURS * 3_600_000 && !(Number.isFinite(cmaAt) && cmaAt > lastAt)) {
    const dir = last.trend_direction === "up" || last.trend_direction === "down" ? last.trend_direction : "stable"
    return {
      success: true,
      reused: true,
      predictionId: last.id,
      predictedPrice: Number(last.predicted_price),
      confidenceScore: last.confidence_score ?? undefined,
      trendDirection: dir,
      trendPercentage: last.trend_percentage ?? undefined,
      daysToSellEstimate: last.days_to_sell_estimate ?? undefined,
      marketFactors: last.market_factors ?? {},
    }
  }

  const avgCompScore =
    compScores && compScores.length > 0
      ? Math.round(compScores.reduce((sum, s) => sum + s.score, 0) / compScores.length)
      : null

  const historyContext =
    priceHistory && priceHistory.length > 0
      ? priceHistory
          .map(
            (h) =>
              `${h.price_type ?? "price"}: $${Number(h.price).toLocaleString()} on ${new Date(h.recorded_at).toLocaleDateString()}`
          )
          .join("\n")
      : "No prior pricing history"

  const prompt = `You are a real estate pricing AI. Generate a price prediction for this listing.

LISTING:
Address: ${listing.address ?? "unknown"}, ${listing.city ?? ""}, ${listing.state ?? ""}
Property Type: ${listing.property_type ?? "unknown"}
Beds: ${listing.bedrooms ?? "?"}  Baths: ${listing.bathrooms ?? "?"}  SqFt: ${listing.square_feet ?? "?"}
Current List Price: ${listing.list_price ? "$" + Number(listing.list_price).toLocaleString() : "not set"}
Lifecycle Stage: ${listing.lifecycle_stage ?? listing.status ?? "unknown"}

CMA CONTEXT:
${cma ? `Recommended Price: $${Number(cma.recommended_price).toLocaleString()}\nRange: $${Number(cma.price_range_low).toLocaleString()} - $${Number(cma.price_range_high).toLocaleString()}\nMarket: ${cma.market_conditions ?? "unknown"}\nCMA Quality Score: ${cma.quality_score ?? "?"}/100` : "No CMA available"}

COMP QUALITY: Average AI comp score ${avgCompScore ?? "unknown"}/100

PRICING HISTORY:
${historyContext}

Respond ONLY with valid JSON (no markdown):
{
  "predicted_price": <number>,
  "confidence_score": <integer 0-100>,
  "trend_direction": "<up|down|stable>",
  "trend_percentage": <number, positive decimal e.g. 2.5>,
  "days_to_sell_estimate": <integer>,
  "market_factors": {
    "supply_demand": "<brief note>",
    "seasonal": "<brief note>",
    "comp_pressure": "<brief note>",
    "days_on_market_trend": "<brief note>"
  }
}`

  let parsed: {
    predicted_price: number
    confidence_score: number
    trend_direction: string
    trend_percentage: number
    days_to_sell_estimate: number
    market_factors: Record<string, string>
  }

  try {
    const response = await generateAIResponse({
      prompt,
      maxTokens: 500,
      metadata: {
        userId: actorUserId,
        brokerageId: brokerageId,
        feature: "home_value_estimate",
      },
    })
    parsed = JSON.parse(response.text.trim())
  } catch {
    return { success: false, error: "AI prediction failed or returned invalid JSON" }
  }

  const predictedPrice = Math.round(Number(parsed.predicted_price) || 0)
  const confidenceScore = Math.max(0, Math.min(100, Number(parsed.confidence_score) || 0))
  const trendDirection = (["up", "down", "stable"].includes(parsed.trend_direction)
    ? parsed.trend_direction
    : "stable") as "up" | "down" | "stable"
  const trendPercentage = Math.abs(Number(parsed.trend_percentage) || 0)
  const daysToSellEstimate = Math.max(1, Number(parsed.days_to_sell_estimate) || 30)
  const marketFactors = parsed.market_factors ?? {}

  if (predictedPrice <= 0) {
    return { success: false, error: "AI returned invalid predicted price" }
  }

  // INSERT price_predictions
  const { data: inserted, error: insertError } = await supabase
    .from("price_predictions")
    .insert({
      listing_id: listingId,
      brokerage_id: brokerageId,
      predicted_price: predictedPrice,
      confidence_score: confidenceScore,
      trend_direction: trendDirection,
      trend_percentage: trendPercentage,
      days_to_sell_estimate: daysToSellEstimate,
      market_factors: marketFactors,
    })
    .select("id")
    .single()

  if (insertError || !inserted) {
    return { success: false, error: "Failed to save prediction" }
  }

  // A fresh prediction can change the pricing rail's graded pairs (the rail takes the
  // model's LAST pre-sale call per listing) — drop the accuracy-gate's cached verdicts
  // so the gate reads current evidence without waiting out the TTL. Best-effort.
  try {
    const { __clearAccuracyGateCache } = await import("@/lib/managers/accuracy-gate")
    __clearAccuracyGateCache()
  } catch { /* cache invalidation is never load-bearing */ }

  // Record in pricing_history
  await sentinelWrite(supabase, supabase.from("pricing_history").insert({
    listing_id: listingId,
    brokerage_id: brokerageId,
    price: predictedPrice,
    // pricing_history.price_type says 'prediction'.
    price_type: "prediction",
    notes: `Confidence: ${confidenceScore}% | Trend: ${trendDirection} ${trendPercentage}%`,
  }), { table: "pricing_history", flow: "pricing_history_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

  // Check thresholds — insert price_trend_alert if needed
  const currentListPrice = Number(listing.list_price) || 0
  if (currentListPrice > 0) {
    const priceDeltaPct = Math.abs((predictedPrice - currentListPrice) / currentListPrice) * 100
    if (priceDeltaPct >= 5) {
      const severity = priceDeltaPct >= 10 ? "high" : "medium"
      const direction = predictedPrice < currentListPrice ? "below" : "above"
      await sentinelWrite(supabase, supabase.from("price_trend_alerts").insert({
        listing_id: listingId,
        brokerage_id: brokerageId,
        // price_trend_alerts has no 'price_gap'. A prediction BELOW the list
        // price means the listing is priced too high; a prediction ABOVE it is
        // the market having moved, and there is no "underpriced" value.
        alert_type: direction === "below" ? "price_too_high" : "market_shift",
        severity,
        message: `AI prediction ($${predictedPrice.toLocaleString()}) is ${priceDeltaPct.toFixed(1)}% ${direction} current list price ($${currentListPrice.toLocaleString()}).`,
        recommended_action:
          direction === "below"
            ? "Consider a price reduction to align with market prediction."
            : "Market may support a higher list price — review comps.",
      }), { table: "price_trend_alerts", flow: "price_trend_alerts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

      // Fire PRICE_ALERT_TRIGGERED kernel event
      // LINEAGE (wave 98, lane 98B): insert + separate processKernelEvent → THE emitter
      // (lib/kernel/emit.ts), which does both and hands the reactor this row's id as the cause.
      const { emitKernelEvent } = await import("@/lib/kernel/emit")
      const alertEvent = await emitKernelEvent({
        brokerageId,
        entityType: "listing",
        entityId: listingId,
        event: KernelEvent.PRICE_ALERT_TRIGGERED,
        actorUserId,
        metadata: {
          prediction_id: inserted.id,
          predicted_price: predictedPrice,
          current_list_price: currentListPrice,
          delta_pct: priceDeltaPct,
          severity,
        },
      })
      if (alertEvent.error) console.error("[predictive-pricing] PRICE_ALERT_TRIGGERED event refused:", alertEvent.error)
    }
  }

  return {
    success: true,
    predictionId: inserted.id,
    predictedPrice,
    confidenceScore,
    trendDirection,
    trendPercentage,
    daysToSellEstimate,
    marketFactors,
  }
}
