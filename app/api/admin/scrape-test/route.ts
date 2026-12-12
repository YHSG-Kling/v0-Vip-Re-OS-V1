import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { verifyCronAuth } from "@/lib/cron-auth"
import { BatchDataClient } from "@/lib/external/batchdata-client"
import { buildTerritoryPhrases, scrapeTerritoryBudgetRefusal } from "@/lib/lead-pipeline/source-intent-map"
import {
  type NormalizedScrapedRecord,
  isViableRecord,
} from "@/lib/lead-pipeline/raw-record-types"

export const dynamic = "force-dynamic"

/**
 * GET /api/admin/scrape-test?marketId=xxx&source=batchdata_motivated&dryRun=true
 *
 * Returns a preview of what the scraper would produce for a given market + source
 * WITHOUT writing anything to raw_scraped_leads.
 *
 * Auth: Bearer CRON_SECRET (same secret used by the cron itself)
 */
export async function GET(request: NextRequest) {
  // Fail closed (lane 86G): this compared against `Bearer ${process.env.CRON_SECRET}`,
  // which is the literal "Bearer undefined" when the secret is unset — a
  // guessable credential. Survivor: lib/cron-auth.ts verifyCronAuth.
  const denied = verifyCronAuth(request)
  if (denied) return denied

  const { searchParams } = new URL(request.url)
  const marketId = searchParams.get("marketId")
  const source   = searchParams.get("source") ?? "batchdata_motivated"

  if (!marketId) {
    return NextResponse.json({ error: "marketId is required" }, { status: 400 })
  }

  const supabase = await createClient()

  // Load the market — all geography from DB, zero hardcoded
  const { data: market, error: marketErr } = await supabase
    .from("lead_scraping_markets")
    .select("id, brokerage_id, name, city, state, zip_codes, counties, enabled_sources, monthly_budget_usd, spend_this_month, is_active")
    .eq("id", marketId)
    .single()

  if (marketErr || !market) {
    return NextResponse.json({ error: "Market not found", details: marketErr?.message }, { status: 404 })
  }

  // R2C-14 rest (159X3): THE SPEND GATE the scraping cron runs (lib/lead-pipeline/source-intent-map.ts
  // scrapeTerritoryBudgetRefusal) — before any paid pull. An exhausted territory gets no preview.
  const overBudget = scrapeTerritoryBudgetRefusal(market)
  if (overBudget) return NextResponse.json({ error: overBudget }, { status: 402 })

  // Build territory phrases regardless of source — always returned for inspection
  const phrases = buildTerritoryPhrases({
    city:      market.city,
    state:     market.state,
    zip_codes: market.zip_codes,
    counties:  market.counties,
  })

  const previewRecords: NormalizedScrapedRecord[] = []
  let estimatedCost = 0
  let errorMessage: string | null = null

  try {
    if (source === "batchdata_motivated") {
      const batchdata = new BatchDataClient()
      const location  = `${market.city}, ${market.state}`
      const rawSellers = await batchdata.getMotivatedSellerData(location)

      // Inline normalization for dry-run preview (mirrors normalizeBatchDataRecord logic in the cron route)
      for (const r of rawSellers.slice(0, 10)) {
        const raw        = r as Record<string, unknown>
        const firstName  = (raw.firstName ?? raw.first_name ?? raw.owner_name?.toString().split(' ')[0] ?? '') as string
        const lastName   = (raw.lastName  ?? raw.last_name  ?? raw.owner_name?.toString().split(' ').slice(1).join(' ') ?? '') as string
        const rawScore   = raw.motivationConfidence ?? raw.motivation_score ?? 0.5
        const score      = Math.min(100, Math.max(0, Math.round(Number(rawScore) * (Number(rawScore) <= 1 ? 100 : 1))))
        const idSlug     = `${firstName}-${lastName}-${raw.propertyAddress ?? raw.property_address ?? ''}`
          .toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
        const record: NormalizedScrapedRecord = {
          sourceRecordId:  `batchdata-${idSlug || Date.now()}`,
          source:          "batchdata_motivated",
          behaviorType:    "motivated_seller",
          intentType:      "seller",
          intentSignals:   [(raw.motivationType ?? raw.motivation_type ?? 'motivated_seller') as string],
          firstName:       firstName || null,
          lastName:        lastName  || null,
          email:           (raw.email  as string | null) ?? null,
          phone:           (raw.phone  as string | null) ?? null,
          city:            (raw.city   as string | null) ?? market.city,
          state:           (raw.state  as string | null) ?? market.state,
          propertyAddress: (raw.propertyAddress ?? raw.property_address) as string | null ?? null,
          motivationScore: score,
          rawPayload:      raw,
        }
        if (isViableRecord(record)) previewRecords.push(record)
      }
      estimatedCost = rawSellers.length * 0.005
    } else if (source === "google_phrase_intent") {
      // TOMBSTONE (wave 153, lane 153T — owner ruling B3; CLAUDE.md §1): this dry-run ran ZenrowsClient.googleSearch — a Google
      // results page through the ZenRows transport DIRECTLY (no purpose / robots / terms / spend checkpoint) — while the production
      // google_phrase_intent lane never used ZenRows. Survivor: lib/lead-pipeline/social-sourcer.ts sourceGoogle (the cron's own
      // Apify Google-results lane), previewed here exactly as the cron would ingest it. Still a dry run: nothing is written.
      const { sourceGoogle } = await import("@/lib/lead-pipeline/social-sourcer")
      const samplePhrases = [...phrases.sellerPhrases.slice(0, 2), ...phrases.buyerPhrases.slice(0, 1)]
      const google = await sourceGoogle(samplePhrases, { city: market.city ?? null, state: market.state ?? null })
      estimatedCost += google.cost
      previewRecords.push(...google.records.slice(0, 10))
    } else {
      return NextResponse.json({ error: `source '${source}' not supported for dry-run yet` }, { status: 400 })
    }
  } catch (err) {
    errorMessage = String(err)
  }

  return NextResponse.json({
    market: {
      id:               market.id,
      name:             market.name,
      city:             market.city,
      state:            market.state,
      is_active:        market.is_active,
      enabled_sources:  market.enabled_sources,
      budget_used_pct:  market.monthly_budget_usd
        ? Math.round(((market.spend_this_month ?? 0) / market.monthly_budget_usd) * 100)
        : null,
    },
    source,
    dry_run:          true,
    territory_phrases: phrases,
    preview_records:   previewRecords,
    would_insert:     previewRecords.length,
    estimated_cost_usd: estimatedCost,
    error:            errorMessage,
  })
}
