"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { bookedGenerateObject } from "@/lib/ai/generate"
import { resolveModel } from "@/lib/ai/resolve-model"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { z } from "zod"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { revalidatePath } from "next/cache"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

// Wave 98 (98C): every model call in this file is BOOKED to the SESSION tenant (lib/ai/generate.ts::bookedGenerateObject).
const generateObject = bookedGenerateObject("ai_property_matching")

/**
 * AI Property Matching System
 * Intelligently matches buyers with properties based on preferences, behavior, and market data
 */

// Match score schema
const PropertyMatchSchema = z.object({
  propertyId: z.string(),
  matchScore: z.number().min(0).max(100),
  matchReasons: z.array(z.string()),
  priorityFactors: z.array(z.object({
    factor: z.string(),
    weight: z.number(),
    matched: z.boolean(),
  })),
  potentialConcerns: z.array(z.string()),
  recommendedActions: z.array(z.string()),
})

// Generate AI-powered property matches for a buyer
export async function generatePropertyMatches(params: {
  contactId: string
  agentId?: string // ignored — derived from session
  maxResults?: number
  includeOffMarket?: boolean
}) {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  if (!isValidUUID(params.contactId)) {
    return { success: false, error: "Invalid contact ID" }
  }

  const supabase = createServiceClient()

  try {
    // Verify the contact belongs to caller's brokerage before any AI work
    const { data: contactGuard } = await supabase
      .from("contacts")
      .select("brokerage_id")
      .eq("id", params.contactId)
      .maybeSingle()

    if (!contactGuard || contactGuard.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Criteria via the single normalized reader (consolidated — no per-consumer column drift).
    const { loadBuyerCriteria } = await import("@/lib/buyer-search/buyer-criteria")
    const [{ data: contact }, criteria] = await Promise.all([
      supabase
        .from("contacts")
        .select("*")
        .eq("id", params.contactId)
        .eq("brokerage_id", ctx.brokerageId)
        .single(),
      loadBuyerCriteria(supabase, params.contactId),
    ])

    if (!contact) {
      return { success: false, error: "Contact not found" }
    }

    const prefs = {
      min_price:      criteria?.minPrice ?? null,
      max_price:      criteria?.maxPrice ?? null,
      min_beds:       criteria?.minBeds ?? null,
      min_baths:      criteria?.minBaths ?? null,
      cities:         criteria?.cities ?? [],
      property_types: criteria?.propertyTypes ?? [],
      features:       criteria?.mustHaveFeatures ?? [],
    }

    // Get buyer's viewing history and saved properties
    const { data: viewHistory } = await supabase
      .from("property_views")
      .select("property_id, view_count, last_viewed_at, time_spent_seconds")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", ctx.brokerageId)
      .order("last_viewed_at", { ascending: false })
      .limit(50)

    const { data: savedProperties } = await supabase
      .from("saved_properties")
      .select("listing_id, saved_at, notes")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", ctx.brokerageId)

    // WAVE 155 (155R17, G14): THE BUYER'S OWN VOTES — the reader property_feedback was written for. learnFromBuyerFeedback
    // (agent side, below) and submitPropertyFeedback (the portal's rating dialog, app/actions/portal-lifetime.ts) both write
    // here "so a rating teaches the match engine", and the match engine never read it. A refused read is logged and matching
    // proceeds on the other signals (§3 — never a silent empty).
    const { data: feedbackRows, error: feedbackReadError } = await supabase
      .from("property_feedback")
      .select("listing_id, feedback_type, disliked_features")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", ctx.brokerageId)
      .order("created_at", { ascending: false })
      .limit(50)
    if (feedbackReadError) console.error("[ai-property-matching] generatePropertyMatches: feedback read refused:", feedbackReadError.message)
    const feedbackLines = (feedbackRows ?? [])
      .filter((f: { listing_id?: string | null; feedback_type?: string | null }) => f.listing_id && f.feedback_type)
      .map((f: { listing_id?: string | null; feedback_type?: string | null; disliked_features?: string[] | null }) => `- ${f.feedback_type}: listing ${f.listing_id}${f.disliked_features?.length ? ` (disliked: ${f.disliked_features.join(", ")})` : ""}`)

    // Get available listings matching basic criteria
    let listingsQuery = supabase
      .from("listings")
      .select("*")
      .eq("status", "active")
      .eq("brokerage_id", ctx.brokerageId)

    // Live column is list_price (not price) — the old `price` filter errored the query,
    // silently returning zero matches for any buyer with a budget.
    if (prefs.min_price) {
      listingsQuery = listingsQuery.gte("list_price", prefs.min_price)
    }
    if (prefs.max_price) {
      listingsQuery = listingsQuery.lte("list_price", prefs.max_price)
    }
    if (prefs.min_beds) {
      listingsQuery = listingsQuery.gte("bedrooms", prefs.min_beds)
    }
    if (prefs.cities?.length > 0) {
      listingsQuery = listingsQuery.in("city", prefs.cities)
    }

    const { data: listings } = await listingsQuery.limit(100)

    if (!listings || listings.length === 0) {
      return { success: true, matches: [], message: "No properties match current criteria" }
    }

    // Use AI to score and rank matches
    const { object: matchAnalysis } = await generateObject({
      model: resolveModel("openai/gpt-4o-mini"),
      schema: z.object({
        matches: z.array(PropertyMatchSchema),
        overallInsights: z.string(),
        suggestedPreferenceAdjustments: z.array(z.string()),
      }),
      prompt: `You are an expert real estate AI matchmaker. Analyze the following buyer profile and available properties to generate intelligent matches.

BUYER PROFILE:
- Name: ${contact.first_name} ${contact.last_name}
- Budget: $${prefs.min_price || 0} - $${prefs.max_price || "No max"}
- Bedrooms: ${prefs.min_beds || "Any"}+
- Bathrooms: ${prefs.min_baths || "Any"}+
- Preferred Areas: ${prefs.cities?.join(", ") || "Any"}
- Property Types: ${prefs.property_types?.join(", ") || "Any"}
- Preferred Features: ${prefs.features?.join(", ") || "None specified"}
- Timeline: ${contact.timeline || "Not specified"}
- Notes: ${contact.notes || "None"}

VIEWING BEHAVIOR:
- Properties viewed: ${viewHistory?.length || 0}
- Most viewed property types: ${analyzeViewingPatterns(viewHistory)}
- Saved properties: ${savedProperties?.length || 0}

BUYER'S OWN PROPERTY VOTES (${feedbackLines.length}):
${feedbackLines.length ? feedbackLines.join("\n") : "- none recorded"}

AVAILABLE PROPERTIES (${listings.length} total):
${listings.slice(0, 20).map(l => `
- ID: ${l.id}
- Address: ${l.address}, ${l.city}
- Price: $${l.price?.toLocaleString()}
- Beds: ${l.bedrooms}, Baths: ${l.bathrooms}
- Sqft: ${l.square_feet}
- Features: ${l.features?.join(", ") || "None listed"}
- Days on Market: ${l.days_on_market || 0}
`).join("")}

Score each property 0-100 based on how well it matches the buyer's explicit preferences AND implicit behavior patterns. Provide specific reasons for each match score.`,
    })

    // Save matches to database
    const matchInserts = matchAnalysis.matches.map(match => ({
      contact_id: params.contactId,
      property_id: match.propertyId,
      brokerage_id: ctx.brokerageId,
      match_score: match.matchScore,
      match_reasons: match.matchReasons,
      priority_factors: match.priorityFactors,
      potential_concerns: match.potentialConcerns,
      recommended_actions: match.recommendedActions,
      ai_generated: true,
      generated_at: new Date().toISOString(),
    }))

    await sentinelWrite(supabase, supabase.from("property_matches").upsert(matchInserts, {
      onConflict: "contact_id,property_id",
    }), { table: "property_matches", flow: "property_matches_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

    revalidatePath(`/portal/${params.contactId}/matches`)

    return {
      success: true,
      matches: matchAnalysis.matches.sort((a, b) => b.matchScore - a.matchScore),
      insights: matchAnalysis.overallInsights,
      suggestedAdjustments: matchAnalysis.suggestedPreferenceAdjustments,
    }
  } catch (error) {
    console.error("[AI Property Matching Error]:", error)
    return handleError(error, "generatePropertyMatches")
  }
}

// Analyze a single property for a specific buyer
export async function analyzePropertyForBuyer(params: {
  contactId: string
  propertyId: string
  agentId?: string // ignored — derived from session
}) {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "property_match.analysis.generate", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { listing_id: params.propertyId } }, async () => {

  if (!isValidUUID(params.contactId) || !isValidUUID(params.propertyId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = createServiceClient()

  try {
    // Verify contact and listing both belong to caller's brokerage BEFORE AI work
    const [{ data: contactGuard }, { data: listingGuard }] = await Promise.all([
      supabase.from("contacts").select("brokerage_id").eq("id", params.contactId).maybeSingle(),
      supabase.from("listings").select("brokerage_id").eq("id", params.propertyId).maybeSingle(),
    ])

    if (!contactGuard || contactGuard.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (!listingGuard || listingGuard.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Criteria via the single normalized reader (fixes the legacy `preferred_features` /
    // `preferred_price_max`-only read that selected a non-existent column and errored).
    const { loadBuyerCriteria } = await import("@/lib/buyer-search/buyer-criteria")
    const [{ data: contact }, { data: property }, criteria] = await Promise.all([
      supabase.from("contacts").select("*").eq("id", params.contactId).eq("brokerage_id", ctx.brokerageId).single(),
      supabase.from("listings").select("*").eq("id", params.propertyId).eq("brokerage_id", ctx.brokerageId).single(),
      loadBuyerCriteria(supabase, params.contactId),
    ])

    if (!contact || !property) {
      return { success: false, error: "Contact or property not found" }
    }

    const maxBudget = criteria?.maxPrice ?? null
    const preferredFeatures = criteria?.mustHaveFeatures ?? []

    // THE STORED MATCH IS READ BACK (lane 159U — the reader the cached analysis columns never had). generatePropertyMatches
    // stores, per buyer and property, the match model's own score, priority factors and recommended actions
    // (property_matches.match_score / priority_factors / recommended_actions, ai_generated = true). A fresh assessment that
    // ignored them could contradict the score the agent already sees; so they ground this one. A row with ai_generated = false is
    // a market-watch REFERENCE (an external listing carrying only a criteria-fit score, no model analysis) and is not used.
    // A refused read is logged and the assessment proceeds without it (§3 — never a silent empty, never a blocked analysis).
    const { data: storedMatch, error: storedMatchError } = await supabase
      .from("property_matches")
      .select("match_score, priority_factors, recommended_actions, ai_generated")
      .eq("contact_id", params.contactId)
      .eq("property_id", params.propertyId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (storedMatchError) console.error("[analyzePropertyForBuyer] stored property match read refused:", storedMatchError.message)
    const storedLines = (v: unknown): string => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("; ") : typeof v === "string" ? v : "")
    const stored = storedMatch && storedMatch.ai_generated === true ? storedMatch : null
    const storedBlock = stored
      ? `\nPRIOR MATCH ANALYSIS (stored when this buyer's matches were generated — stay consistent with it unless the facts below contradict it):\n- Stored match score: ${stored.match_score ?? "n/a"}\n- Priority factors: ${storedLines(stored.priority_factors) || "none stored"}\n- Recommended actions: ${storedLines(stored.recommended_actions) || "none stored"}\n`
      : ""

    const { text: analysis } = await generateText({
      brokerageId: ctx.brokerageId,
      userId: ctx.userId,
      agentId: ctx.agentId,
      model: resolveModel("openai/gpt-4o"),
      prompt: `Analyze this property for the buyer and provide a comprehensive assessment:

BUYER: ${contact.first_name} ${contact.last_name}
- Budget: $${maxBudget || "Not set"}
- Preferred Features: ${preferredFeatures.join(", ") || "None"}

PROPERTY: ${property.address}
- Price: $${property.price?.toLocaleString()}
- Beds/Baths: ${property.bedrooms}/${property.bathrooms}
- Sqft: ${property.square_feet}
- Features: ${property.features?.join(", ")}
${storedBlock}
Provide:
1. Overall match assessment (score 0-100)
2. Key pros for this buyer
3. Key cons or concerns
4. Questions the buyer should ask
5. Negotiation insights based on days on market and price history
6. Comparable properties to consider`,
    })

    return { success: true, analysis }
  } catch (error) {
    return handleError(error, "analyzePropertyForBuyer")
  }
  })
}

// Smart notification for new matches
export async function notifyNewMatches(params: {
  contactId: string
  agentId?: string // ignored — derived from session
  threshold?: number
}) {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  if (!isValidUUID(params.contactId)) {
    return { success: false, error: "Invalid contact ID" }
  }

  const threshold = params.threshold || 85

  const supabase = createServiceClient()

  try {
    // Verify contact belongs to caller's brokerage BEFORE AI work
    const { data: contactGuard } = await supabase
      .from("contacts")
      .select("brokerage_id")
      .eq("id", params.contactId)
      .maybeSingle()

    if (!contactGuard || contactGuard.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Get high-score matches from today
    const today = new Date().toISOString().split("T")[0]
    // property_matches has no foreign key to listings (its FKs: brokerages, contacts), so the former `listings(*)` embed was
    // refused whole (PGRST200) and the unread error read as "no matches today". Only the COUNT is used below.
    const { data: newMatches, error: newMatchesError } = await supabase
      .from("property_matches")
      .select("id")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", ctx.brokerageId)
      .gte("match_score", threshold)
      .gte("generated_at", today)

    if (newMatchesError) {
      console.error("[notifyNewMatches] property_matches read failed:", newMatchesError.message)
      return { success: false, error: "Could not read today's property matches" }
    }

    if (!newMatches || newMatches.length === 0) {
      return { success: true, notified: false, message: "No high-score matches today" }
    }

    // Generate personalized notification
    const { text: notification } = await generateText({
      brokerageId: ctx.brokerageId,
      userId: ctx.userId,
      agentId: ctx.agentId,
      model: resolveModel("openai/gpt-4o-mini"),
      prompt: `Generate a brief, exciting notification message for a buyer about ${newMatches.length} new property matches with scores of ${threshold}%+. Keep it under 160 characters for SMS. Be warm and professional.`,
    })

    // Log the notification
    await sentinelWrite(supabase, supabase.from("notifications").insert({
      contact_id: params.contactId,
      user_id: ctx.userId, // notifications targets users.id (no agent_id column)
      brokerage_id: ctx.brokerageId,
      type: "property_match",
      title: "New Property Matches",
      body: notification,
      entity_type: "contact",
      entity_id: params.contactId,
    }), { table: "notifications", flow: "ai_property_matching_notify", brokerageId: ctx.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })

    // Wave 59 — buyer property-match reel AUTO-handoff (deliverable-gated): produce a
    // personalized "homes matching your search" video into the render queue. Best-effort
    // + idempotent (one reel per buyer per week); the finished reel is captured to the
    // marketing library for the agent to send.
    try {
      const { produceBuyerMatchReel } = await import("@/lib/agents/buyer-match-reel-producer")
      void produceBuyerMatchReel(ctx.brokerageId, params.contactId, supabase)
    } catch { /* auto-producer is best-effort */ }

    return { success: true, notified: true, matchCount: newMatches.length, notification }
  } catch (error) {
    return handleError(error, "notifyNewMatches")
  }
}

// Helper function to analyze viewing patterns
function analyzeViewingPatterns(viewHistory: any[] | null): string {
  if (!viewHistory || viewHistory.length === 0) return "No viewing history"

  const avgTimeSpent = viewHistory.reduce((sum, v) => sum + (v.time_spent_seconds || 0), 0) / viewHistory.length
  return `${viewHistory.length} properties viewed, avg ${Math.round(avgTimeSpent / 60)} min per property`
}

// Learn from buyer feedback to improve matching
export async function learnFromBuyerFeedback(params: {
  contactId: string
  propertyId: string
  feedback: "loved" | "liked" | "neutral" | "disliked" | "hated"
  reasons?: string[]
  agentId?: string // ignored — derived from session
}) {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "property_match.feedback.record", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { listing_id: params.propertyId } }, async () => {

  if (!isValidUUID(params.contactId) || !isValidUUID(params.propertyId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = createServiceClient()

  try {
    // Verify contact and listing both belong to caller's brokerage BEFORE AI work
    const [{ data: contactGuard }, { data: listingGuard }] = await Promise.all([
      supabase.from("contacts").select("brokerage_id").eq("id", params.contactId).maybeSingle(),
      supabase.from("listings").select("brokerage_id").eq("id", params.propertyId).maybeSingle(),
    ])

    if (!contactGuard || contactGuard.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (!listingGuard || listingGuard.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Save feedback
    // property_feedback real columns: feedback_type (not feedback), disliked_features (not reasons)
    //
    // listing_id is stamped with params.propertyId because the guard above just
    // PROVED it against listings (same brokerage) — this id IS a listings.id.
    // Stamping it is what makes the `listings(*)` embed in the preference read
    // below resolve: unstamped, every row rendered "- loved: undefined" into the
    // learning prompt and the brain never got the house with the vote.
    // property_id stays in place: a "property_id" that points at listings is not
    // a property id (m542 precedent), and with listing_id stamped the column now
    // has ZERO readers — dropping it is a migration decision, recorded here as a
    // future-drop candidate rather than taken in application code.
    // §3: supabase-js RESOLVES refusals — a swallowed insert error would report
    // feedbackSaved: true for a vote that was never recorded.
    const { error: feedbackError } = await supabase.from("property_feedback").insert({
      contact_id: params.contactId,
      property_id: params.propertyId,
      listing_id: params.propertyId,
      brokerage_id: ctx.brokerageId,
      feedback_type: params.feedback,
      disliked_features: params.reasons,
      created_at: new Date().toISOString(),
    })
    if (feedbackError) {
      console.error("[ai-property-matching] learnFromBuyerFeedback: insert refused:", feedbackError.message)
      return { success: false, error: "Failed to save feedback" }
    }

    // Update preferences based on feedback patterns
    const { data: allFeedback } = await supabase
      .from("property_feedback")
      .select("*, listings(*)")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", ctx.brokerageId)

    if (allFeedback && allFeedback.length >= 5) {
      const { object: preferenceUpdates } = await generateObject({
        model: resolveModel("openai/gpt-4o-mini"),
        schema: z.object({
          suggestedUpdates: z.array(z.object({
            field: z.string(),
            currentValue: z.string().optional(),
            suggestedValue: z.string(),
            confidence: z.number(),
            reason: z.string(),
          })),
        }),
        prompt: `Based on this buyer's property feedback history, suggest preference updates:

${allFeedback.map(f => `- ${f.feedback_type}: ${f.listings?.address} (${f.disliked_features?.join(", ") || "no reasons"})`).join("\n")}

Analyze patterns in what they love vs hate and suggest specific preference field updates.`,
      })

      return {
        success: true,
        feedbackSaved: true,
        preferenceInsights: preferenceUpdates.suggestedUpdates,
      }
    }

    return { success: true, feedbackSaved: true }
  } catch (error) {
    return handleError(error, "learnFromBuyerFeedback")
  }
  })
}
