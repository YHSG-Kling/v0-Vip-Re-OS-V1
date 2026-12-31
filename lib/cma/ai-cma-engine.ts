import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { generateAIResponse } from "@/lib/ai/models"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"

export interface CompScoreResult {
  comparableId: string
  score: number
  confidenceLevel: "high" | "medium" | "low"
  rationale: string
  riskFlags: string[]
  coachingInsight: string
}

export interface ScoreAllCompsResult {
  success: boolean
  scored: number
  cmaId: string
  /** Writes the database refused or that matched no row (a zero-row UPDATE is a refusal, CLAUDE.md §3) — logged, counted. */
  refused?: number
  error?: string
}

/**
 * Score all comparables for a CMA using Anthropic AI.
 * Writes to ai_comp_scores + comp_risk_flags, then fires CMA_GENERATED.
 *
 * TENANT-PINNED (wave 159, lane 159D — review finding R2E-08). The CMA was read by its id alone on the service client, and the
 * comparables of whatever CMA that was were then UPDATED (ai_score, rationale, risk flags, coaching) along with its
 * quality_score — a caller of one brokerage rewrote another brokerage's CMA. Now the CMA is read inside `brokerageId` and must
 * belong to `listingId`, the listing must be this tenant's too, and every later read and write is keyed by the GATED CMA and
 * the tenant: a CMA that is not this tenant's, or not this listing's, is "CMA report not found" with no model call and no write.
 * Each UPDATE is selected and counted — a zero-row update is a refusal, never a success. The spend bound is the existing one:
 * a comparable already scored (an ai_comp_scores row of this CMA in this tenant) is never sent to the model again.
 * The caller's door decides WHO may ask (app/actions/seller-cma.ts triggerAICompScoring).
 */
export async function scoreAllComps(
  cmaId: string,
  listingId: string,
  brokerageId: string,
  actorUserId: string
): Promise<ScoreAllCompsResult> {
  if (!cmaId || !listingId || !brokerageId) return { success: false, scored: 0, cmaId, error: "CMA report not found" }
  const supabase = createServiceClient()

  // Load the CMA report for subject property context — inside THIS tenant, and it must be THIS listing's.
  const { data: cma, error: cmaError } = await supabase
    .from("cma_reports")
    .select("*")
    .eq("id", cmaId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (cmaError) {
    return { success: false, scored: 0, cmaId, error: "The CMA report could not be read — nothing was scored." }
  }
  if (!cma || cma.listing_id !== listingId) {
    return { success: false, scored: 0, cmaId, error: "CMA report not found" }
  }
  const { data: listing, error: listingError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (listingError) {
    return { success: false, scored: 0, cmaId, error: "The listing could not be read — nothing was scored." }
  }
  if (!listing) {
    return { success: false, scored: 0, cmaId, error: "CMA report not found" }
  }

  // Load all comparables for this CMA (cma_comparables carries no brokerage_id — it is tenanted through the GATED parent).
  const { data: comps, error: compsError } = await supabase
    .from("cma_comparables")
    .select("*")
    .eq("cma_id", cma.id)

  if (compsError || !comps || comps.length === 0) {
    return { success: false, scored: 0, cmaId, error: "No comparables found for CMA" }
  }

  // Build subject property summary for prompt context
  const subjectSummary = [
    `Address: ${cma.property_address}`,
    `Type: ${cma.property_type ?? "unknown"}`,
    `Beds: ${cma.bedrooms ?? "?"}  Baths: ${cma.bathrooms ?? "?"}`,
    `SqFt: ${cma.square_feet ?? "?"}  Lot: ${cma.lot_size ?? "?"}`,
    `Year Built: ${cma.year_built ?? "?"}  Condition: ${cma.condition ?? "?"}`,
    `Features: ${(cma.features ?? []).join(", ") || "none listed"}`,
  ].join("\n")

  let scored = 0
  let refused = 0
  const riskFlagsToInsert: Array<{
    brokerage_id: string
    cma_id: string
    listing_id: string
    risk_type: string
    severity: string
    description: string
    recommended_action: string | null
  }> = []

  for (const comp of comps) {
    // Check if already scored — no duplicates (the spend bound). A read the database refuses sends nothing to the model.
    const { data: existing, error: existingError } = await supabase
      .from("ai_comp_scores")
      .select("id")
      .eq("cma_id", cma.id)
      .eq("comparable_id", comp.id)
      .eq("brokerage_id", brokerageId)
      .limit(1)

    if (existingError) {
      refused++
      console.error("[ai-cma-engine] ai_comp_scores read refused — comparable not scored:", existingError.message)
      continue
    }
    if ((existing ?? []).length > 0) continue

    const compSummary = [
      `Address: ${comp.address}`,
      `Sale Price: $${comp.sale_price ?? "?"}  List Price: $${comp.list_price ?? "?"}`,
      `$/sqft: $${comp.price_per_sqft ?? "?"}`,
      `Beds: ${comp.bedrooms ?? "?"}  Baths: ${comp.bathrooms ?? "?"}`,
      `SqFt: ${comp.square_feet ?? "?"}`,
      `DOM: ${comp.days_on_market ?? "?"}  Distance: ${comp.distance_miles ?? "?"}mi`,
      `Sale Date: ${comp.sale_date ?? "?"}`,
    ].join("\n")

    const prompt = `You are a real estate comp analyst. Score this comparable (0-100) for a seller CMA.

SUBJECT PROPERTY:
${subjectSummary}

COMPARABLE:
${compSummary}

Respond ONLY with valid JSON (no markdown):
{
  "score": <integer 0-100>,
  "confidence_level": "<high|medium|low>",
  "rationale": "<2-3 sentences explaining the score>",
  "risk_flags": ["<flag1>", "<flag2>"],
  "coaching_insight": "<1 sentence agent coaching tip>"
}`

    try {
      const response = await generateAIResponse({
        prompt,
        maxTokens: 400,
        metadata: {
          userId: actorUserId,
          brokerageId: brokerageId,
          feature: "cma_narrative",
        },
      })

      let parsed: CompScoreResult & {
        confidence_level: string
        risk_flags: string[]
        coaching_insight: string
      }

      try {
        parsed = JSON.parse(response.text.trim())
      } catch {
        // Skip malformed responses
        continue
      }

      const score = Math.max(0, Math.min(100, Number(parsed.score) || 0))
      const confidenceLevel = ["high", "medium", "low"].includes(parsed.confidence_level)
        ? parsed.confidence_level
        : "medium"
      const riskFlags = Array.isArray(parsed.risk_flags) ? parsed.risk_flags : []

      // INSERT ai_comp_scores
      await sentinelWrite(supabase, supabase.from("ai_comp_scores").insert({
        cma_id: cma.id,
        comparable_id: comp.id,
        listing_id: listingId,
        brokerage_id: brokerageId,
        score,
        confidence_level: confidenceLevel,
        score_rationale: parsed.rationale ?? null,
        risk_flags: riskFlags,
        coaching_insight: parsed.coaching_insight ?? null,
      }), { table: "ai_comp_scores", flow: "ai_comp_scores_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

      // UPDATE cma_comparables with score summary — keyed by the comparable AND the gated CMA, selected and COUNTED: a
      // zero-row update is a refusal (CLAUDE.md §3), so the comparable is not counted as scored.
      const { data: updatedComp, error: updateError } = await supabase
        .from("cma_comparables")
        .update({
          ai_score: score,
          ai_rationale: parsed.rationale ?? null,
          risk_flags: riskFlags,
          coaching_insight: parsed.coaching_insight ?? null,
        })
        .eq("id", comp.id)
        .eq("cma_id", cma.id)
        .select("id")
      if (updateError || (updatedComp ?? []).length !== 1) {
        refused++
        console.error("[ai-cma-engine] cma_comparables update refused or matched no row:", updateError?.message ?? `${(updatedComp ?? []).length} rows`)
        continue
      }

      // Collect risk flags for bulk insert into comp_risk_flags
      for (const flag of riskFlags) {
        riskFlagsToInsert.push({
          // STAMP THE TENANT. This insert omitted brokerage_id while the two
          // sibling inserts in this same function (lines 148 and 211) carried it,
          // from the very same `brokerageId` parameter — so comp_risk_flags was a
          // column READ BY CODE AND WRITTEN BY NOBODY. The reader that suffered is
          // resolveCompRiskFlagService, which has to establish a flag's ownership
          // through its CMA precisely because it could not trust this column; that
          // fallback stays (a flag from before this fix still has NULL here), but
          // new rows now answer the ownership question directly.
          brokerage_id: brokerageId,
          cma_id: cma.id,
          listing_id: listingId,
          risk_type: "comp_quality",
          severity: score < 50 ? "high" : score < 70 ? "medium" : "low",
          description: flag,
          recommended_action: null,
        })
      }

      scored++
    } catch {
      // Non-blocking — continue scoring remaining comps
      continue
    }
  }

  // Bulk insert risk flags
  if (riskFlagsToInsert.length > 0) {
    // READ THE ERROR. supabase-js RESOLVES a refusal, so the bare `await` this
    // replaced reported success whatever happened. That matters more now that the
    // row carries brokerage_id: under PGRST204 an INSERT naming an absent column
    // is refused ENTIRELY — not partially — so a single wrong column name here
    // would silently drop EVERY risk flag for the CMA while the caller counted
    // them as filed, and the compliance panel would show a clean report for a
    // comp set that had actually raised flags.
    const { error: flagsError } = await supabase.from("comp_risk_flags").insert(riskFlagsToInsert)
    if (flagsError) {
      console.error("[ai-cma-engine] comp_risk_flags insert refused:", flagsError.message)
    }
  }

  // Update CMA quality_score based on average ai_score
  if (scored > 0) {
    const { data: scores, error: scoresError } = await supabase
      .from("ai_comp_scores")
      .select("score")
      .eq("cma_id", cma.id)
      .eq("brokerage_id", brokerageId)

    if (scoresError) {
      refused++
      console.error("[ai-cma-engine] ai_comp_scores read refused — quality score not updated:", scoresError.message)
    } else if (scores && scores.length > 0) {
      const avgScore = Math.round(
        scores.reduce((sum, s) => sum + s.score, 0) / scores.length
      )
      // Selected and COUNTED, pinned to the tenant: a zero-row update is a refusal, never a success (CLAUDE.md §3).
      const { data: updatedCma, error: qualityError } = await supabase
        .from("cma_reports")
        .update({ quality_score: avgScore })
        .eq("id", cma.id)
        .eq("brokerage_id", brokerageId)
        .select("id")
      if (qualityError || (updatedCma ?? []).length !== 1) {
        refused++
        console.error("[ai-cma-engine] cma_reports quality_score update refused or matched no row:", qualityError?.message ?? `${(updatedCma ?? []).length} rows`)
      }
    }
  }

  // Fire kernel event — non-blocking
  // LINEAGE (wave 98, lane 98B): the direct insert + a separate processKernelEvent were the
  // two halves THE emitter (lib/kernel/emit.ts) already does in one call — and the reactor now
  // gets the lifecycleEventId, so every child it emits is caused BY this row.
  const { emitKernelEvent } = await import("@/lib/kernel/emit")
  const cmaEvent = await emitKernelEvent({
    brokerageId,
    entityType: "listing",
    entityId: listingId,
    event: KernelEvent.CMA_GENERATED,
    actorUserId,
    metadata: { cma_id: cma.id, comps_scored: scored },
  })
  if (cmaEvent.error) console.error("[ai-cma-engine] CMA_GENERATED event refused:", cmaEvent.error)

  return { success: true, scored, cmaId, refused }
}
