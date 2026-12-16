"use server"

/**
 * System 5.3: CMA & Listing Presentation Engine
 * CMA Generator
 * 
 * Generates seller-ready CMA with quality enforcement and mandatory disclaimer.
 * DOES NOT advance journey state - only emits completion signals.
 */
import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { createClient } from "@/lib/supabase/server"
import { isValidUUID } from "@/lib/validations"

export interface CMAGenerationInput {
  listingId: string
  contactId: string
  agentId: string
  brokerageId?: string
  
  // CMA parameters
  targetAddress?: string
  propertyType?: string
  bedrooms?: number
  bathrooms?: number
  squareFeet?: number
  
  // Search parameters (optional - will derive from listing if not provided)
  radiusMiles?: number
  maxAgeDays?: number
  minComparables?: number
}

export interface CMAResult {
  success: boolean
  cmaId?: string
  qualityScore?: number
  comparableCount?: number
  error?: string
  warnings?: string[]
}

/**
 * MANDATORY CMA DISCLAIMER (REQUIRED IN EVERY CMA)
 */
// CMA_DISCLAIMER moved to @/lib/cma/disclaimer (const exports illegal in "use server")

/**
 * Generate CMA for seller (presentation-flow variant).
 *
 * Now delegates the actual valuation to the canonical `generateAICMA` in
 * `@/app/actions/ai-cma`. This function only handles the seller-presentation
 * choreography:
 *   1. Load listing + contact (for context)
 *   2. Emit `seller.cma.started` activity
 *   3. Call `generateAICMA` with the listing's property data — that fn writes
 *      to `cma_reports` and runs the canonical comp + AI valuation pipeline
 *   4. Emit `seller.cma.completed` (or `seller.cma.failed`) activity referencing
 *      the resulting cma_reports.id
 *
 * No more parallel comp-fetching, no more parallel quality scoring, no more
 * dual writes. One canonical CMA generator (generateAICMA) feeds both direct
 * agent CMAs AND the seller presentation pipeline.
 */
export async function generateCMA(input: CMAGenerationInput): Promise<CMAResult> {
  try {
    if (!isValidUUID(input.listingId)) return { success: false, error: "Invalid listing ID" }
    if (!isValidUUID(input.contactId)) return { success: false, error: "Invalid contact ID" }
    // WAVE 155 (lane 155S3): SESSION GATE FIRST (lib/auth/require-caller.ts requireCallerWithAgent). This public endpoint had
    // none: it resolved its tenant and agent from the ARGUMENT `agentId`, wrote a `seller.cma.started` activity before reading
    // anything, and read the listing with no tenant predicate. Now: the tenant and the agent are the SESSION's; `input.agentId`
    // must name the caller (its agents.id — what the presentation tab and generateAICMA's own gate use — or its users.id);
    // a body tenant naming another brokerage is refused through decideClaimedTenant; the listing must be in the tenant
    // BEFORE any write. The paid comp pipeline (generateAICMA) is never reached on a refusal.
    const { requireCallerWithAgent } = await import("@/lib/auth/require-caller")
    const caller = await requireCallerWithAgent()
    if (!caller.ok) return { success: false, error: caller.error }
    if (!caller.agentId) return { success: false, error: "No agent profile for this user — a CMA is run by an agent" }
    if (input.agentId && input.agentId !== caller.agentId && input.agentId !== caller.userId) {
      return { success: false, error: "Forbidden — you can run a CMA only as yourself" }
    }
    const { decideClaimedTenant } = await import("@/lib/platform/acting-context")
    const claimed = decideClaimedTenant({ actingBrokerageId: caller.brokerageId, claimedBrokerageId: input.brokerageId })
    if (!claimed.ok) return { success: false, error: "Not authorized for that brokerage" }
    const brokerageId = claimed.brokerageId
    const cmaAgentRecordId = caller.agentId
    const supabase = await createClient()

    // Load listing for property data — IN THE SESSION'S TENANT, before anything is written.
    const { data: listing, error: listingError } = await supabase
      .from("listings")
      .select(LISTING_PUBLIC_COLUMNS)
      .eq("id", input.listingId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    if (listingError || !listing) {
      return { success: false, error: "Listing not found" }
    }

    // Emit start event. The m355 note (activities.agent_id FKs AGENTS) is why the agents.id is used and the error is read:
    // these rows were FK-rejected for months and the only symptom was an activity feed that never mentioned the CMA.
    const { error: cmaStartedError } = await supabase.from("activities").insert({
      brokerage_id: brokerageId,
      agent_id: cmaAgentRecordId,
      contact_id: input.contactId,
      listing_id: input.listingId,
      activity_type: "seller.cma.started",
      title: "CMA generation started",
      description: `CMA started for listing ${input.listingId}`,
      notes: JSON.stringify({
        radius_miles: input.radiusMiles || 2.0,
        max_age_days: input.maxAgeDays || 90,
        min_comparables: input.minComparables || 5,
      }),
      status: "pending",
      entity_type: "contact",
    })
    if (cmaStartedError) {
      console.error("[generateCMA] seller.cma.started activity REJECTED:", cmaStartedError.message)
    }

    // The seller's own upgrades since purchase — property_upgrades, the same
    // rows the appraiser packet and the seller CMA page read.
    const { loadSellerUpgradesForListing } = await import("@/lib/cma/seller-upgrades")
    const sellerUpgrades = await loadSellerUpgradesForListing({
      listingId: input.listingId,
      brokerageId,
    })
    const sellerUpgradeLines = sellerUpgrades.map((u) =>
      u.estimatedCost ? `${u.description} (~$${Math.round(u.estimatedCost).toLocaleString()})` : u.description,
    )

    // ── Delegate to canonical AI CMA generator ──────────────────────────
    // generateAICMA owns the comp fetch, AI valuation, and write to
    // cma_reports. Map listing fields → CMAParams shape.
    const { generateAICMA } = await import("@/app/actions/ai-cma")
    const aiResult = await generateAICMA({
      agentId: cmaAgentRecordId,
      propertyAddress: input.targetAddress || listing.address || "",
      propertyCity: listing.city || "",
      propertyState: listing.state || "",
      propertyZip: listing.zip || "",
      propertyType: (input.propertyType ?? listing.property_type ?? "single_family") as
        | "single_family" | "condo" | "townhouse" | "multi_family" | "land",
      bedrooms: input.bedrooms || listing.bedrooms || 0,
      bathrooms: input.bathrooms || listing.bathrooms || 0,
      // `sqft` is the real column. This read `listing.square_feet`, which does
      // not exist on listings — so unless the caller passed squareFeet (nothing
      // does), every CMA generated from a listing was valued at ZERO square
      // feet, the single strongest driver in a comp adjustment.
      squareFeet: input.squareFeet || listing.sqft || 0,
      lotSize: listing.lot_size,
      yearBuilt: listing.year_built,
      // `features` and `condition` are likewise not columns on listings — both
      // reads were always undefined, so generateAICMA's prompt said
      // "Features: Standard / Condition: Unknown" on every seller CMA. The real
      // record is property_upgrades (the owner's ruling: the CMA uses the
      // upgrades the seller has done since purchase), read here through the same
      // loader the appraiser packet uses. condition stays unset rather than
      // guessed — nothing on file states it.
      features: sellerUpgradeLines.length > 0 ? sellerUpgradeLines : undefined,
      listingType: "seller",
      contactId: input.contactId,
      listingId: input.listingId,
    } as Parameters<typeof generateAICMA>[0])

    // Type guard — generateAICMA returns { success, cmaReportId? } or { success: false, error }
    const aiOk = (aiResult as { success: boolean }).success
    if (!aiOk) {
      const err = (aiResult as { error?: string }).error ?? "AI CMA generation failed"
      await emitCMAFailed(input.listingId, input.contactId, brokerageId, cmaAgentRecordId, err)
      return { success: false, error: err }
    }

    // THE REAL cma_reports.id. generateAICMA returns it as `cmaId` (and `id`);
    // this used to read `cmaReportId` / `reportId` — two keys it has never
    // returned — and then fell back to `crypto.randomUUID()`. Both lookups were
    // always undefined, so EVERY run invented a UUID and filed it in the
    // completion activity as `cma_report_id`, pointing at a row that does not
    // exist while the real id sat unread in the same object. A CMA whose id
    // cannot be resolved is a FAILED CMA, not one with a made-up id.
    const cmaReportId =
      (aiResult as { cmaId?: string; id?: string }).cmaId ??
      (aiResult as { id?: string }).id
    if (!cmaReportId) {
      const err = "CMA generated but no report id was returned"
      await emitCMAFailed(input.listingId, input.contactId, brokerageId, cmaAgentRecordId, err)
      return { success: false, error: err }
    }
    // Counted from the comparables the CMA actually used. `?? 0` used to be the
    // only value this ever took, so the activity read "0 comparables" on runs
    // that had ten.
    const comparableCount =
      (aiResult as { comparables?: unknown[] }).comparables?.length ?? 0
    // NOT INVENTED. The old `?? 70` hardcoded a passing quality score onto every
    // CMA regardless of how thin the comp set was. cma_reports.quality_score is
    // the column of record; when nothing has scored it, this stays undefined and
    // the activity says so rather than claiming a 70.
    const qualityScore = (aiResult as { qualityScore?: number }).qualityScore

    // Emit completion event referencing the cma_reports row. listing_id is
    // written because it is the key downstream readers join on — the
    // presentation assembler's CMA check used to look for exactly this row by
    // listing_id and never found one, because this insert did not carry it.
    // READ THE ERROR. The presentation assembler joins on THIS row by
    // listing_id to decide whether a CMA exists; if it is rejected the
    // assembler silently concludes there is no CMA.
    const { error: cmaCompletedError } = await supabase.from("activities").insert({
      brokerage_id: brokerageId,
      agent_id: cmaAgentRecordId,
      contact_id: input.contactId,
      listing_id: input.listingId,
      activity_type: "seller.cma.completed",
      title: "CMA generation completed",
      description: `CMA completed: ${comparableCount} comparables${
        typeof qualityScore === "number" ? `, quality score ${qualityScore}` : ", quality score not assessed"
      }`,
      notes: JSON.stringify({
        cma_report_id: cmaReportId,
        comparable_count: comparableCount,
        quality_score: qualityScore,
        disclaimer_included: true,
      }),
      status: "completed",
      entity_type: "contact",
    })
    if (cmaCompletedError) {
      console.error("[generateCMA] seller.cma.completed activity REJECTED — downstream readers will not see a CMA for this listing:", cmaCompletedError.message)
    }

    return {
      success: true,
      cmaId: cmaReportId,
      qualityScore,
      comparableCount,
      warnings: [],
    }
  } catch (error: any) {
    console.error("[System 5.3] CMA generation error:", error)
    return {
      success: false,
      error: error.message || "Failed to generate CMA",
    }
  }
}


/**
 * Emit CMA failed event
 */
async function emitCMAFailed(
  listingId: string,
  contactId: string,
  brokerageId: string,
  agentRecordId: string,
  reason: string
) {
  // WAVE 155 (lane 155S3): the SESSION's tenant and agents.id, passed by the gated caller — no re-derivation from an argument.
  const supabase = await createClient()

  // The record that a CMA FAILED. Losing it leaves the seller's timeline
  // showing a started-but-never-finished CMA with no stated reason.
  const { error: cmaFailedError } = await supabase.from("activities").insert({
    brokerage_id: brokerageId,
    agent_id: agentRecordId,
    contact_id: contactId,
    listing_id: listingId,
    activity_type: "seller.cma.failed",
    title: "CMA generation failed",
    description: reason,
    notes: JSON.stringify({ listing_id: listingId, reason }),
    status: "completed",
    entity_type: "contact",
  })
  if (cmaFailedError) {
    console.error("[generateCMA] seller.cma.failed activity REJECTED — the failure has no record:", cmaFailedError.message)
  }
}
