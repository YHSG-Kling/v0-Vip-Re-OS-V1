/**
 * lib/workflow/intelligence/listing-presentation-builder.ts
 *
 * Builds a complete listing presentation in the background — typically 24h
 * before the agent's listing appointment — so they walk in with everything
 * ready instead of saying "let me get back to you with the numbers."
 *
 * Composes EXISTING infrastructure (no new providers):
 *   - lib/cma/ai-cma-orchestrator.runAiCma()                 → CMA narrative + value range
 *   - lib/state-forms/registry.getStateForms()                → state-specific forms
 *   - lib/ai/models.generateTextRouted()                     → marketing plan + slide copy
 *
 * Output: a listing_presentations row populated with cma snapshot, 3-price
 * net sheet, marketing plan, slide deck JSON, and a linked listing-agreement
 * packet document. Agent gets a high-priority notification when it's ready.
 *
 * Reusable from:
 *   - daily cron sweep (build for every appointment 24h out)
 *   - on-demand action (agent presses "Prepare for appointment now")
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { generateTextRouted } from "@/lib/ai/models"
import { runAiCma } from "@/lib/cma/ai-cma-orchestrator"
import { getStateForms } from "@/lib/state-forms/registry"
import { generateListingDescriptions, DEFAULT_LISTING_DESCRIPTION_STYLE, type ListingDescriptionStyle } from "@/lib/listings/listing-description-core"
import { resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"

/**
 * THE DECK'S DESCRIPTION STYLE IS THE AGENT'S PICK (owner, wave 87: "listing
 * description can be an ai tool for agents" — the agent picks the style; no hard
 * $1M rule). Lane 86F derived it from the CMA mid-value ("luxury" at ≥ $1M,
 * otherwise "first_time_buyer") — a stated assumption the owner has now ruled
 * out. An unattended build has no agent at the keyboard, so it writes the
 * NEUTRAL house style (DEFAULT_LISTING_DESCRIPTION_STYLE, "standard") unless its
 * caller hands one; the agent restyles from the listing description tool
 * (app/actions/listings-kernel.ts generateListingDescriptionAction).
 */
function deckDescriptionStyle(picked: ListingDescriptionStyle | null | undefined): ListingDescriptionStyle {
  return picked ?? DEFAULT_LISTING_DESCRIPTION_STYLE
}

// ─── Types ──────────────────────────────────────────────────────────────────

export interface NetSheetRow {
  pricePoint:        "conservative" | "target" | "aspirational"
  listPrice:         number
  estimatedCommission: number
  estimatedClosingCosts: number
  estimatedSellerProceeds: number
  breakdown: {
    transferTax?:    number
    titleFees?:      number
    escrowFees?:     number
    miscFees?:       number
  }
  /** WAVE 157 (D02): where the commission figure came from — never a product default. Absent on rows stored before wave 157. */
  commissionBasis?:  "brokerage_agreement" | "scenario_input" | "not_on_file" | "unreadable"
  /** The sentence to print beside the commission line (NET_SHEET_COMMISSION_LABEL / the brokerage term's own label). */
  commissionLabel?:  string
  /** true when estimatedCommission is 0 because no commission was priced — the totals EXCLUDE commission. */
  totalsExcludeCommission?: boolean
}

export interface MarketingPlan {
  comingSoonStrategy: string
  photographyPlan:    string
  openHousePlan:      string
  digitalChannels:    string[]
  printChannels:      string[]
  mlsHighlights:      string[]
  predictedDom:       number | null
  recommendedTier:    "essential" | "premium" | "luxury"
}

export interface SlideDeckSlide {
  title:    string
  layout:   "title" | "value-range" | "comps" | "marketing" | "net-sheet" | "timeline" | "next-steps"
  content:  unknown                       // shape varies per layout — viewer narrows
}

export interface ListingPresentationInput {
  brokerageId:     string
  agentUserId:     string | null
  contactId:       string | null
  appointmentId?:  string | null
  appointmentAt?:  string | null
  /**
   * The listing this appointment is for, when there is one. Used to load the
   * seller's recorded improvements (property_upgrades) so the CMA narrative
   * accounts for what the seller has done to the home since buying it — the
   * last clause of the owner's CMA ruling. Tenant-anchored on read.
   */
  listingId?:      string | null
  propertyAddress: string
  state:           string                                    // 2-letter
  /** WAVE 157 (D02): a listing commission % a PERSON entered as a scenario — used only when no commission term is on file. */
  listingCommissionPct?: number | null
  city?:           string | null
  zip?:            string | null
  // Optional pre-known property fields — passed through to CMA
  bedrooms?:       number | null
  bathrooms?:      number | null
  sqft?:           number | null
  yearBuilt?:      number | null
  /**
   * A CMA THE CALLER HAS ALREADY PAID FOR. Supply it and this builder will NOT run
   * its own — the one lever that stops the same property being valued twice.
   *
   * WHY THIS EXISTS. lib/workflow-orchestrator/chains/listing-appt-prep.ts runs
   * generate_cma as step 1 (writing a cma_reports row) and then builds the
   * presentation as step 2. Both call the SAME engine, lib/cma/ai-cma-orchestrator
   * ::runAiCma, and each sources comps from a PAID provider — so every autonomous
   * appointment bought two valuations of one house. Worse than the spend: the two
   * runs are independent, so the number in the agent's CMA report could disagree
   * with the number in the seller's presentation and in the pricing chapter reel,
   * for the same home on the same day.
   *
   * IT IS A NARROW STRUCTURAL TYPE, NOT AiCmaResult, on purpose. These five fields
   * are exactly what this builder reads. Accepting the full result would invite a
   * caller to hand over a partially-built one and would couple this file to the
   * whole orchestrator surface; naming the five keeps the contract honest and lets
   * the compiler refuse anything short.
   *
   * UNITS: confidenceScore is the engine's native 0..1, NOT the 0..100
   * `confidenceLevel` that generateAICMA also returns for display. Passing the
   * percentage here would render a confidence of 8500% and would look right in
   * every type check — which is why generateAICMA now returns both.
   */
  cma?: {
    estimatedValueLow:  number
    estimatedValueMid:  number
    estimatedValueHigh: number
    confidenceScore:    number
    aiNarrative:        string
  }
  /** The agent's picked description style; the neutral house style when absent. */
  descriptionStyle?: ListingDescriptionStyle | null
}

export interface ListingPresentationResult {
  presentationId: string
  cmaSnapshot:    {
    low: number
    mid: number
    high: number
    confidence: number
    narrative: string
  }
  netSheet:       NetSheetRow[]
  marketingPlan:  MarketingPlan
  slideDeck:      SlideDeckSlide[]
  packetDocumentId: string | null
  // ── 3 appointment-prep additions ─────────────────────────────────────
  /** Real property facts from the ONE property rail (lib/ai-isa/property-lookup-rail.ts,
   *  purpose listing_intake — cache → tenant IDX → RentCast → public records; never
   *  BatchData), or its labelled AI estimate when every rung misses. `source` is the
   *  rail's own vocabulary (§6) — the old "osint" spelling is gone with enrichment-chain.ts. */
  propertyEnrichment?: {
    source:        import("@/lib/ai-isa/property-lookup-rail").PropertyLookupSource
    isEstimate:    boolean
    sourceNote:    string
    beds?:         number | null
    baths?:        number | null
    sqft?:         number | null
    yearBuilt?:    number | null
    lotSize?:      number | null
    propertyType?: string | null
    lat?:          number | null
    lon?:          number | null
  }
  /** AI-written property description for the appointment deck. */
  propertyDescription?: string
  /** Cover-photo URL — Google Street View by default, satellite fallback. */
  coverPhotoUrl?: string | null
}

// ─── Net sheet calculator ──────────────────────────────────────────────────

const STATE_TRANSFER_TAX_RATE: Record<string, number> = {
  CA: 0.0011, FL: 0.007, NY: 0.004, TX: 0,
  // Most states fall in 0-0.5%; default 0.0025
}

/**
 * WAVE 157 (lane 157R.1, owner ruling D02 — "amounts from verified contractual terms or labeled scenario inputs; never
 * fabricate rates"). TOMBSTONE: `const commission = 0.06 // 6% total` stood here — the one place the product itself supplied a
 * commission rate. SURVIVOR rule (the same one the internal net sheet uses, lib/calculators/artifact.ts agreedCommissionOnFile):
 *   · a commission term ON FILE wins (commissionBasis "brokerage_agreement");
 *   · with none on file, ONLY a figure a person entered prices it (commissionBasis "scenario_input", labelled);
 *   · otherwise the commission line is NOT priced: commissionBasis "not_on_file" (or "unreadable" when the term could not be
 *     read — refused, never treated as none), estimatedCommission 0, and the row SAYS its totals exclude commission.
 */
export type NetSheetCommission =
  | { basis: "brokerage_agreement" | "scenario_input"; ratePct: number; label: string }
  | { basis: "not_on_file" | "unreadable"; ratePct: null; label: string }

/** The exact label wording each basis carries (157M.2's printed kit reads `commissionLabel` from the stored rows). */
export const NET_SHEET_COMMISSION_LABEL = {
  scenario_input: (pct: number) => `${pct}% — scenario input entered by the agent, not a contractual term`,
  not_on_file: "Commission not on file — the totals below exclude commission",
  unreadable: "Commission terms could not be read — not priced; the totals below exclude commission",
} as const

/** Resolve the commission the presentation's net sheet may use. Never a default rate. */
export async function resolveNetSheetCommission(
  brokerageId: string | null | undefined,
  enteredPct: number | null | undefined,
  read?: (brokerageId: string) => Promise<{ listingRatePct: number | null; flatAmount: number | null; label: string } | null>,
): Promise<NetSheetCommission> {
  let onFile: { listingRatePct: number | null; label: string } | null = null
  if (brokerageId) {
    try {
      const reader = read ?? (async (b: string) => (await import("@/lib/calculators/agreed-commission")).agreedCommissionOnFile(b))
      onFile = await reader(brokerageId)
    } catch (e) {
      console.error(`[listing-presentation] commission terms unreadable for ${brokerageId}: ${(e as Error)?.message ?? e}`)
      return { basis: "unreadable", ratePct: null, label: NET_SHEET_COMMISSION_LABEL.unreadable }
    }
  }
  if (onFile && typeof onFile.listingRatePct === "number" && onFile.listingRatePct >= 0) return { basis: "brokerage_agreement", ratePct: onFile.listingRatePct, label: onFile.label }
  if (typeof enteredPct === "number" && Number.isFinite(enteredPct) && enteredPct >= 0 && enteredPct <= 100) return { basis: "scenario_input", ratePct: enteredPct, label: NET_SHEET_COMMISSION_LABEL.scenario_input(enteredPct) }
  return { basis: "not_on_file", ratePct: null, label: NET_SHEET_COMMISSION_LABEL.not_on_file }
}

export function computeNetSheet(midValue: number, state: string, commissionTerm: NetSheetCommission): NetSheetRow[] {
  const transferRate = STATE_TRANSFER_TAX_RATE[state] ?? 0.0025
  const commission = commissionTerm.ratePct === null ? null : commissionTerm.ratePct / 100
  const titleFees = 1500
  const escrowFees = 800
  const miscFees = 500

  const points: Array<{ pp: NetSheetRow["pricePoint"]; multiplier: number }> = [
    { pp: "conservative", multiplier: 0.92 },
    { pp: "target",       multiplier: 1.0  },
    { pp: "aspirational", multiplier: 1.08 },
  ]

  return points.map(({ pp, multiplier }) => {
    const listPrice = Math.round(midValue * multiplier)
    const estimatedCommission = commission === null ? 0 : Math.round(listPrice * commission)
    const transferTax = Math.round(listPrice * transferRate)
    const estimatedClosingCosts = transferTax + titleFees + escrowFees + miscFees
    const estimatedSellerProceeds = listPrice - estimatedCommission - estimatedClosingCosts
    return {
      pricePoint: pp,
      listPrice,
      estimatedCommission,
      estimatedClosingCosts,
      estimatedSellerProceeds,
      breakdown: { transferTax, titleFees, escrowFees, miscFees },
      commissionBasis: commissionTerm.basis,
      commissionLabel: commissionTerm.label,
      totalsExcludeCommission: commission === null,
    }
  })
}

// ─── Marketing plan AI generation ──────────────────────────────────────────

async function buildMarketingPlan(input: {
  propertyAddress: string
  state:           string
  midValue:        number
  bedrooms?:       number | null
  bathrooms?:      number | null
  sqft?:           number | null
  /** Tenant + actor for the AI cost ledger, from ListingPresentationInput —
   *  resolved server-side by the cron and the workflow route (§4). */
  brokerageId?:    string | null
  agentUserId?:    string | null
}): Promise<MarketingPlan> {
  // Recommend tier from value
  const tier: MarketingPlan["recommendedTier"] =
    input.midValue >= 2_000_000 ? "luxury"
    : input.midValue >= 750_000 ? "premium"
    : "essential"

  const prompt = `You are a listing marketing expert. Build a marketing plan for ${input.propertyAddress}, ${input.state} listed around $${input.midValue.toLocaleString()}.
Beds: ${input.bedrooms ?? "n/a"}, baths: ${input.bathrooms ?? "n/a"}, sqft: ${input.sqft ?? "n/a"}.
Tier: ${tier}.

Return ONLY JSON matching this shape (no prose, no markdown):
{
  "comingSoonStrategy": "string (2 sentences)",
  "photographyPlan": "string (1 sentence)",
  "openHousePlan": "string (1 sentence)",
  "digitalChannels": ["3-5 channel names"],
  "printChannels": ["1-3 print pieces"],
  "mlsHighlights": ["3-5 brief feature highlights"],
  "predictedDom": <number or null>
}`

  let parsed: Partial<Omit<MarketingPlan, "recommendedTier">> = {}
  try {
    const { text } = await generateTextRouted({
      brokerageId: input.brokerageId ?? null,
      userId: input.agentUserId ?? null,
      feature: "listing_marketing_plan",
      messages: [{ role: "user", content: prompt }],
    })
    parsed = JSON.parse(text.replace(/```json|```/g, "").trim())
  } catch { /* defaults below */ }

  return {
    comingSoonStrategy: parsed.comingSoonStrategy ?? "Launch as Coming Soon for 7 days, capturing buyer interest before MLS active.",
    photographyPlan:    parsed.photographyPlan    ?? "Professional photography + drone aerials + twilight shots.",
    openHousePlan:      parsed.openHousePlan      ?? "First open house weekend after MLS active; broker preview the prior weekday.",
    digitalChannels:    parsed.digitalChannels    ?? ["MLS", "Zillow", "Realtor.com", "Instagram", "Facebook"],
    printChannels:      parsed.printChannels      ?? ["Just-Listed postcards (250)", "Premium feature sheets"],
    mlsHighlights:      parsed.mlsHighlights      ?? ["Updated kitchen", "Walkable neighborhood", "Move-in ready"],
    predictedDom:       parsed.predictedDom       ?? null,
    recommendedTier:    tier,
  }
}

// ─── Slide deck assembly ───────────────────────────────────────────────────

function buildSlideDeck(input: {
  propertyAddress: string
  cma: { low: number; mid: number; high: number; narrative: string }
  netSheet: NetSheetRow[]
  marketingPlan: MarketingPlan
  state: string
  forms: { required: string[] }
}): SlideDeckSlide[] {
  return [
    {
      title:   "Pricing Your Home",
      layout:  "title",
      content: { propertyAddress: input.propertyAddress, subtitle: "Strategy + Marketing + Net to You" },
    },
    {
      title:   "Estimated Value Range",
      layout:  "value-range",
      content: {
        low:  input.cma.low,
        mid:  input.cma.mid,
        high: input.cma.high,
        narrative: input.cma.narrative,
      },
    },
    {
      title:   "Net to You at 3 Price Points",
      layout:  "net-sheet",
      content: { rows: input.netSheet },
    },
    {
      title:   "Marketing Plan",
      layout:  "marketing",
      content: input.marketingPlan,
    },
    {
      title:   "Required Forms",
      layout:  "next-steps",
      content: {
        forms: input.forms.required,
        state: input.state,
        note:  "These are the documents we'll execute together to launch your listing.",
      },
    },
    {
      title:   "Timeline",
      layout:  "timeline",
      content: {
        steps: [
          { day: "Today",         label: "Listing agreement signed" },
          { day: "Day 1-3",       label: "Photography + final prep" },
          { day: "Day 4-7",       label: "Coming Soon marketing" },
          { day: "Day 8",         label: "MLS active" },
          { day: `Day ~${input.marketingPlan.predictedDom ?? 30}`, label: "Offers received" },
          { day: "Day +30 close", label: "Move on" },
        ],
      },
    },
  ]
}

// ─── One presentation per appointment ──────────────────────────────────────

/**
 * The presentation already built for this appointment, in the builder's own
 * result shape — or null. ONE PER APPOINTMENT (lane 87B): the booking now starts
 * the prep chain AND the cron is its safety net, so two producers can reach the
 * same appointment. Whichever arrives second returns the first one's row instead
 * of buying a second CMA and materialising a second seller drip. m667 adds the
 * partial UNIQUE index on listing_presentations(appointment_id) that makes the
 * race loser's insert refuse (23505) rather than land; the insert below re-reads
 * on that code. Tenant-pinned — the service client bypasses RLS.
 */
async function loadPresentationForAppointment(
  svc: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  appointmentId: string,
): Promise<{ ok: true; result: ListingPresentationResult | null } | { ok: false; error: string }> {
  const { data, error } = await svc
    .from("listing_presentations")
    .select("id, cma_low_value, cma_mid_value, cma_high_value, cma_confidence, cma_narrative, net_sheet, marketing_plan, slide_deck, packet_document_id")
    .eq("appointment_id", appointmentId)
    .eq("brokerage_id", brokerageId)
    .limit(1)
    .maybeSingle()
  if (error) return { ok: false, error: `presentation idempotency read refused: ${error.message}` }
  if (!data) return { ok: true, result: null }
  const row = data as Record<string, any>
  return {
    ok: true,
    result: {
      presentationId: row.id,
      cmaSnapshot: {
        low: Number(row.cma_low_value ?? 0), mid: Number(row.cma_mid_value ?? 0), high: Number(row.cma_high_value ?? 0),
        confidence: Number(row.cma_confidence ?? 0), narrative: row.cma_narrative ?? "",
      },
      netSheet: (row.net_sheet as NetSheetRow[] | null) ?? [],
      marketingPlan: row.marketing_plan as MarketingPlan,
      slideDeck: (row.slide_deck as SlideDeckSlide[] | null) ?? [],
      packetDocumentId: row.packet_document_id ?? null,
    },
  }
}

// ─── Main builder ──────────────────────────────────────────────────────────

export async function buildListingPresentation(
  input: ListingPresentationInput
): Promise<{ success: boolean; result?: ListingPresentationResult; error?: string; reused?: boolean }> {
  try {
    const svc = createServiceClient()

    // Idempotent per appointment — BEFORE any paid step (enrichment, CMA, copy).
    // A refused read is not "absent": building on it could double the seller's drip.
    if (input.appointmentId) {
      const prior = await loadPresentationForAppointment(svc, input.brokerageId, input.appointmentId)
      if (!prior.ok) return { success: false, error: prior.error }
      if (prior.result) return { success: true, result: prior.result, reused: true }
    }

    // 0a. APPOINTMENT-PREP ADDITION: property facts through THE ONE property
    //     rail (lib/ai-isa/property-lookup-rail.ts) with purpose "listing_intake":
    //     own DB → tenant IDX → RentCast → public records, NEVER BatchData; the
    //     free geocode fills lat/lon; a facts-only AI estimate (flagged
    //     isEstimate) is the last resort. Replaces the deleted
    //     lib/property/enrichment-chain.ts ladder (wave 80 lane B — survivor
    //     named in the rail's header). Tenant from the caller's session context
    //     (input.brokerageId), audience "staff" (the agent's own prep deck).
    //     Best-effort: if every source misses, we still proceed using
    //     whatever the agent passed in (bedrooms/bathrooms/sqft/yearBuilt).
    //     This does NOT replace manual entry at MLS go-live — that path
    //     remains agent/admin-driven. This is appointment-prep ONLY.
    let propertyEnrichment: ListingPresentationResult["propertyEnrichment"] | undefined
    let lat: number | null = null
    let lon: number | null = null
    try {
      const { lookupPropertyForConversation, splitOneLineAddress } = await import("@/lib/ai-isa/property-lookup-rail")
      const r = await lookupPropertyForConversation({
        brokerageId: input.brokerageId,
        purpose: "listing_intake",
        audience: "staff",
        address: splitOneLineAddress(input.propertyAddress),
        userId: input.agentUserId ?? null,
      })
      if (r.found && r.facts) {
        const enriched = r.facts
        propertyEnrichment = {
          source:        enriched.source,
          isEstimate:    enriched.isEstimate,
          sourceNote:    enriched.sourceNote,
          beds:          enriched.beds          ?? input.bedrooms  ?? null,
          baths:         enriched.baths         ?? input.bathrooms ?? null,
          sqft:          enriched.sqft          ?? input.sqft      ?? null,
          yearBuilt:     enriched.yearBuilt     ?? input.yearBuilt ?? null,
          lotSize:       enriched.lotSize       ?? null,
          propertyType:  enriched.propertyType  ?? null,
          lat:           enriched.lat ?? null,
          lon:           enriched.lon ?? null,
        }
        lat = enriched.lat ?? null
        lon = enriched.lon ?? null
      }
    } catch { /* enrichment is best-effort */ }

    // 0b. APPOINTMENT-PREP ADDITION: cover photo via Google Street View.
    //     Falls back to satellite. Null when GOOGLE_MAPS_API_KEY is unset.
    let coverPhotoUrl: string | null = null
    try {
      const { getStreetViewImageUrl, getMapImageUrl, bookMapsImageSpend } =
        await import("@/lib/property/street-view")
      const street = getStreetViewImageUrl({
        address: input.propertyAddress,
        lat:     lat ?? undefined,
        lon:     lon ?? undefined,
      })
      // Wave 140 (140I): the static-map fallback walks the ONE map_render route (Mapbox Static Images
      // first, Google Static Maps when Mapbox is unconfigured / failing) — street view stays Google-only.
      const mapImage = !street?.url && lat != null && lon != null ? getMapImageUrl({ lat, lon, zoom: 19 }) : null
      coverPhotoUrl = street?.url ?? mapImage?.url ?? null
      // The persisted cover is FETCHED wherever the deck renders — the vendor bills it (wave 139, 139C).
      if (coverPhotoUrl) await bookMapsImageSpend({ brokerageId: input.brokerageId, provider: street?.url ? "google_maps" : mapImage?.provider ?? "google_maps", sku: street?.url ? "street_view_static" : mapImage?.sku ?? "static_map", url: coverPhotoUrl, systemSource: "listing_presentation" })
    } catch { /* cover photo is best-effort */ }

    // Effective property fields — input wins, enrichment fills gaps
    const effectiveBeds      = input.bedrooms  ?? propertyEnrichment?.beds      ?? null
    const effectiveBaths     = input.bathrooms ?? propertyEnrichment?.baths     ?? null
    const effectiveSqft      = input.sqft      ?? propertyEnrichment?.sqft      ?? null
    const effectiveYearBuilt = input.yearBuilt ?? propertyEnrichment?.yearBuilt ?? null

    // 0c. THE SELLER'S OWN FACTS (wave 158, lane 158E). The ONE read of both upgrade stores — the listing's recorded upgrades
    //     (property_upgrades) and the seller intake asked at booking (seller_intakes) — so the CMA, this deck, the chapters and
    //     the printed kit describe the SAME list. Before: loaded only when a listing id existed, so a booked prospect's
    //     upgrades never reached the CMA at all. Tenant-pinned inside readSellerIntakeFacts.
    const { readSellerIntakeFacts, sellerStatedFactLines } = await import("@/lib/cma/seller-upgrades")
    const sellerFacts = await readSellerIntakeFacts({ brokerageId: input.brokerageId, listingId: input.listingId ?? null, contactId: input.contactId ?? null })
    for (const u of sellerFacts.unreadable) console.error("[listing-presentation-builder] seller facts read refused:", u)
    const sellerUpgrades = sellerFacts.upgrades

    // 1. THE CMA. Reuse the caller's when it supplied one — see ListingPresentationInput.cma
    //    — otherwise run the engine here as before. `??` and not `||`: a caller
    //    passing a legitimately zero-valued field must not fall through to a second
    //    paid run.
    const cma = input.cma ?? await runAiCma({
      mode: "standard",
      brokerageId: input.brokerageId,
      agentUserId: input.agentUserId ?? null,
      contactId:   input.contactId ?? null,
      subject: {
        address: input.propertyAddress,
        city:    input.city  ?? null,
        state:   input.state,
        zip:     input.zip   ?? null,
        bedrooms:  effectiveBeds,
        bathrooms: effectiveBaths,
        sqftLiving: effectiveSqft,
        yearBuilt:  effectiveYearBuilt,
        propertyType: "single_family",
        sellerUpgrades,
      } as any,
    })

    // 1b. The seller's stated facts, CITED — appended deterministically to the model's narrative (never model-written), each
    //     line naming who said it, through which door and when, and stating that no dollar value is assigned to it.
    const statedLines = sellerStatedFactLines(sellerFacts)
    const cmaNarrative = statedLines.length
      ? `${cma.aiNarrative}\n\nWhat the seller told us (seller-stated, not independently verified):\n${statedLines.map((l) => `• ${l}`).join("\n")}`
      : cma.aiNarrative

    // 2. Net sheet
    //    WAVE 157 (D02): the commission is the term on file, else a person-entered scenario figure, else NOT priced — never 6%.
    const netSheet = computeNetSheet(cma.estimatedValueMid, input.state, await resolveNetSheetCommission(input.brokerageId, input.listingCommissionPct ?? null))

    // 3. Marketing plan
    const marketingPlan = await buildMarketingPlan({
      propertyAddress: input.propertyAddress,
      state:           input.state,
      midValue:        cma.estimatedValueMid,
      bedrooms:        input.bedrooms,
      bathrooms:       input.bathrooms,
      sqft:            input.sqft,
      // §4 — resolved server-side by both callers (the prep cron and the
      // workflow route), carried on ListingPresentationInput.
      brokerageId:     input.brokerageId,
      agentUserId:     input.agentUserId,
    })

    // 4. State forms (used in the deck + linked packet)
    const stateForms = getStateForms(input.state, "listing")

    // 4b. APPOINTMENT-PREP ADDITION: AI property description for the deck.
    //
    //     THE SERVER-ONLY CORE (lane 86F), not the "use server" action. This used
    //     to dynamic-import app/actions/ai-listing-intake.ts::aiGenerateListingDescription,
    //     whose first line is getAgentContext() — this builder runs from the
    //     listing-presentation-prep cron with no cookie, so it was refused
    //     "Unauthorized" on every run. It also read `descRes.description` /
    //     `.descriptions.long` / `.descriptions.standard`, keys that action never
    //     returned, and passed no `style` (a required field). Now: the tenant is
    //     input.brokerageId, the agents.id is RESOLVED from input.agentUserId inside
    //     it (users.id and agents.id are disjoint, §3), and the deck reads the REAL
    //     keys — descriptions.mlsDescription (the compliance-graded channel), with
    //     marketingDescription second. A description guardContent FLAGGED (or that
    //     postcheckScript hard-flags for Fair Housing) is not put on a seller-facing
    //     slide: it is in the approval queue for a human, and the deck falls back to
    //     the fact summary below.
    let propertyDescription: string | undefined
    try {
      const agentRecordId = input.agentUserId
        ? await resolveAgentIdInBrokerage(svc, input.agentUserId, input.brokerageId)
        : null
      if (agentRecordId) {
        const descRes = await generateListingDescriptions(svc, {
          brokerageId: input.brokerageId,
          agentId:     agentRecordId,
          userId:      input.agentUserId ?? null,
          listingId:   input.listingId ?? null,
          style:       deckDescriptionStyle(input.descriptionStyle),
          source:      "listing_presentation",
          propertyData: {
            address:  input.propertyAddress,
            city:     input.city ?? null,
            state:    input.state,
            zip:      input.zip ?? null,
            beds:     effectiveBeds,
            baths:    effectiveBaths,
            sqft:     effectiveSqft,
            yearBuilt: effectiveYearBuilt,
            estimatedValue: cma.estimatedValueMid,
          },
        })
        if (descRes.success && !descRes.hardFairHousingFlag && !descRes.guardResult.flagged && !descRes.guardResult.guardFailed) {
          propertyDescription = descRes.descriptions.mlsDescription?.trim()
                              || descRes.descriptions.marketingDescription?.trim()
                              || undefined
        } else if (!descRes.success) {
          console.error("[listing-presentation-builder] description core refused:", descRes.error)
        }
      }
    } catch (err) {
      /* description is best-effort — the fact summary below stands in */
      console.error("[listing-presentation-builder] description core threw:", err)
    }
    if (!propertyDescription) {
      const parts: string[] = []
      if (effectiveBeds && effectiveBaths) parts.push(`${effectiveBeds}-bed, ${effectiveBaths}-bath`)
      if (effectiveSqft) parts.push(`${effectiveSqft.toLocaleString()} sqft`)
      if (effectiveYearBuilt) parts.push(`built ${effectiveYearBuilt}`)
      propertyDescription = parts.length
        ? `${input.propertyAddress} — ${parts.join(", ")}. Estimated mid-range value $${cma.estimatedValueMid.toLocaleString()}.`
        : `${input.propertyAddress} — listing-appointment overview.`
    }

    // 5. Slide deck
    const slideDeck = buildSlideDeck({
      propertyAddress: input.propertyAddress,
      cma: {
        low:  cma.estimatedValueLow,
        mid:  cma.estimatedValueMid,
        high: cma.estimatedValueHigh,
        narrative: cmaNarrative,
      },
      netSheet,
      marketingPlan,
      state: input.state,
      forms: { required: stateForms.required },
    })

    // 5b. APPOINTMENT-PREP ADDITION: prepend a Cover/Property slide so the
    //     deck opens with the address + cover photo + description.
    slideDeck.unshift({
      title:  input.propertyAddress,
      layout: "title",
      content: {
        coverPhotoUrl,
        description: propertyDescription,
        propertyFacts: {
          beds:      effectiveBeds,
          baths:     effectiveBaths,
          sqft:      effectiveSqft,
          yearBuilt: effectiveYearBuilt,
        },
        enrichment: propertyEnrichment
          ? { source: propertyEnrichment.source, isEstimate: propertyEnrichment.isEstimate, sourceNote: propertyEnrichment.sourceNote }
          : null,
      },
    } as SlideDeckSlide)

    // 6. Stage the listing-agreement packet (so the agent can sign at the table)
    let packetDocumentId: string | null = null
    try {
      const { data: packetDoc, error: packetDocErr } = await svc.from("documents").insert({
        brokerage_id:  input.brokerageId,
        contact_id:    input.contactId,
        document_type: "listing_agreement",
        status:        "needs_agent_input",
        state_code:    input.state,
        metadata: {
          packet_type: "listing",
          state: input.state,
          required_forms: stateForms.required,
          available_addenda: stateForms.addenda,
          brokerage_representation_form: stateForms.brokerageRepresentation,
          source: "auto_listing_presentation",
        },
        content: JSON.stringify({
          forms: stateForms,
          prefilled: {
            property_address: input.propertyAddress,
            state: input.state,
            suggested_list_price: cma.estimatedValueMid,
          },
        }, null, 2),
        created_at: new Date().toISOString(),
      }).select("id").single()
      if (packetDocErr) console.error(`[listing-presentation] listing-agreement packet NOT staged: ${packetDocErr.message}`)
      packetDocumentId = packetDoc?.id ?? null
    } catch { /* packet creation is best-effort */ }

    // 7. Persist the presentation
    const { data: pres, error: presErr } = await svc.from("listing_presentations").insert({
      brokerage_id:    input.brokerageId,
      agent_user_id:   input.agentUserId,
      contact_id:      input.contactId,
      appointment_id:  input.appointmentId ?? null,
      property_address: input.propertyAddress,
      state:           input.state,
      appointment_at:  input.appointmentAt ?? null,
      cma_low_value:   cma.estimatedValueLow,
      cma_mid_value:   cma.estimatedValueMid,
      cma_high_value:  cma.estimatedValueHigh,
      cma_confidence:  cma.confidenceScore,
      cma_narrative:   cmaNarrative,
      net_sheet:       netSheet,
      marketing_plan:  marketingPlan,
      slide_deck:      slideDeck,
      packet_document_id: packetDocumentId,
      status:          "ready",
      notification_sent_at: new Date().toISOString(),
    }).select("id").single()

    if (presErr || !pres) {
      // Lost the one-per-appointment race (m667's partial unique index): the
      // other producer's row IS this appointment's presentation — return it.
      if ((presErr as { code?: string } | null)?.code === "23505" && input.appointmentId) {
        const winner = await loadPresentationForAppointment(svc, input.brokerageId, input.appointmentId)
        if (winner.ok && winner.result) return { success: true, result: winner.result, reused: true }
      }
      return { success: false, error: presErr?.message ?? "Could not save presentation" }
    }

    // 7a. The printed leave-behind: a real branded CMA PDF (value range +
    //     net sheet + marketing plan) recorded in generated_documents so the
    //     agent walks in with a client-ready document, not just an in-app
    //     deck. Best-effort — a PDF failure must not fail the build.
    let leaveBehindPdfUrl: string | null = null
    try {
      const { resolvePdfBrand, produceClientDocument } = await import("@/lib/documents/client-document-producer")
      const { cmaPdfSpec } = await import("@/lib/documents/client-pdf")
      const brand = await resolvePdfBrand(svc, { brokerageId: input.brokerageId, agentUserId: input.agentUserId })
      const dateLabel = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
      const spec = cmaPdfSpec({
        propertyAddress: input.propertyAddress,
        valueLow: cma.estimatedValueLow,
        valueMid: cma.estimatedValueMid,
        valueHigh: cma.estimatedValueHigh,
        confidence: cma.confidenceScore,
        narrative: cmaNarrative,
        marketingPlanHighlights: [
          marketingPlan.comingSoonStrategy,
          marketingPlan.photographyPlan,
          marketingPlan.openHousePlan,
          ...marketingPlan.mlsHighlights.slice(0, 3),
        ].filter(Boolean),
        netSheetRows: netSheet.map((r) => ({
          label: r.pricePoint === "conservative" ? "Conservative" : r.pricePoint === "target" ? "Target" : "Aspirational",
          listPrice: r.listPrice,
          proceeds: r.estimatedSellerProceeds,
        })),
      }, brand, dateLabel)
      const produced = await produceClientDocument(svc, {
        brokerageId: input.brokerageId,
        agentUserId: input.agentUserId,
        contactId: input.contactId,
        documentType: "listing_presentation",
        spec,
        metadata: { presentation_id: pres.id, source: "auto_listing_presentation" },
      })
      if (produced.ok) leaveBehindPdfUrl = produced.pdfUrl
    } catch { /* the deck still ships without the PDF */ }

    // 7b. Gate 1 (PRODUCE) is automatic — materialize the seller-facing sections and
    // auto-render + narrate them (CMA chart sections + branded slides + the agent's
    // narrated avatar). The sections are scheduled but HELD: nothing drips to the
    // seller until a human reviews the finished product and RELEASES it at gate 2
    // (delivery_approved_at). The gate-2 proposal is raised by the drip cron's sweep
    // once renders complete. Best-effort: a render failure must not fail the build.
    try {
      const { materializePresentationSections } = await import("@/lib/listing-presentation/section-drip")
      await materializePresentationSections(pres.id, svc)
    } catch { /* producing the drip is best-effort */ }

    // 8. Notify agent
    if (input.agentUserId) {
      // Ledgered, not swallowed (lane 76C): the fire-and-forget `.catch(() => {})`
      // hid a refused insert; sentinelWrite reads the error and records the loss.
      await sentinelWrite(svc, svc.from("notifications").insert({
        user_id:      input.agentUserId,
        brokerage_id: input.brokerageId,
        type:         "listing_presentation_ready",
        title:        `Listing presentation ready for ${input.propertyAddress}`,
        body:         `Value range $${Math.round(cma.estimatedValueLow / 1000)}K-$${Math.round(cma.estimatedValueHigh / 1000)}K · 3-price net sheet · marketing plan · listing packet ready to sign at the table.${leaveBehindPdfUrl ? ` Printable leave-behind PDF: ${leaveBehindPdfUrl}` : ""}`,
        priority:     "high",
        entity_type:  "listing_presentation",
        entity_id:    pres.id,
        channel:      "in_app",
      }), { table: "notifications", flow: "listing_presentation_builder_notify", brokerageId: input.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the presentation it follows" })
    }

    return {
      success: true,
      result: {
        presentationId: pres.id,
        cmaSnapshot: {
          low: cma.estimatedValueLow,
          mid: cma.estimatedValueMid,
          high: cma.estimatedValueHigh,
          confidence: cma.confidenceScore,
          narrative: cmaNarrative,
        },
        netSheet,
        marketingPlan,
        slideDeck,
        packetDocumentId,
        // ── 3 appointment-prep additions ───────────────────────────────
        propertyEnrichment,
        propertyDescription,
        coverPhotoUrl,
      },
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { success: false, error: msg }
  }
}
