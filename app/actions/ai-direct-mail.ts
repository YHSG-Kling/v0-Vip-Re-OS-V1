"use server"

import { createClient } from "@/lib/supabase/server"
import { LIFETIME_CUSTOMER_SEGMENT } from "@/lib/contact-types"
// THE METERED LANE, which this file imported and never used.
//
// Every AI call here went through `generateObject` (lib/ai/generate.ts:120) —
// the UNROUTED compatibility shim, whose own header says it "never calls
// logAIUsage". So five model calls a day per agent produced NO `ai_tool_usage`
// row, and `ai_tool_usage` is the cost ledger that feeds
// `meter_readings.ai_tokens` and the per-tier overage projection (§5: "a wrong
// number there is a wrong invoice"). The whole direct-mail feature was invisible
// spend.
//
// The import that was sitting here dead was `generateTextRouted as generateText`
// — the right lane, wrong shape: every call in this file is structured output.
// The structured sibling is what it should have been, and it books the row
// itself when handed a brokerageId (lib/ai/models.ts:722).
import { generateObjectRouted } from "@/lib/ai/models"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"
import { z } from "zod"
// The usage counter is imported from its own module, not the kernel barrel: the barrel drags every kernel surface into
// this action's graph (and through the price-reduction sheet into the heaviest page) for one function.
import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
// TOMBSTONE (dead-import tranche): `KernelEvent` / `processKernelEvent` were
// imported here and never called. The wire is real but it is made ONE LAYER
// DOWN, by the writers this file delegates every state change to:
//   · the one creator, lib/kernel/marketing.ts createDirectMailCampaign, emits
//     KernelEvent.DIRECT_MAIL_CAMPAIGN_CREATED (wave 85D; it used to be
//     createMailCampaign, which now delegates to the same creator)
//   · sendCampaign → app/actions/direct-mail.ts emits KernelEvent.DIRECT_MAIL_SENT
//   · addRecipients / logResponse are handled by the same module.
// This file is the AI/authoring layer over those; a second emission here would
// have double-fired both events on every campaign.
import { applyKernelBrandVoice, isBrandVoiceBlocked } from "@/lib/kernel/adapters/brand-voice"
import {
  addRecipients,
  sendCampaign,
  logResponse,
} from "@/app/actions/direct-mail"
// THE ONE CREATOR (wave 85D). Aliased: this file's own export carries the kernel's name.
import { createDirectMailCampaign as fileDirectMailCampaign } from "@/lib/kernel/marketing"
import type { CampaignPieceType } from "@/lib/direct-mail/piece-type"
import { getStaffAgentContext, requireStaffCallerTenant } from "@/lib/auth/require-caller"
import { CAMPAIGN_NOTES_SCHEMA, buildCampaignNotesBrief, readCampaignNotesRequest, wordOnlyCampaignNotes } from "@/lib/direct-mail/campaign-notes"

/**
 * WHO THE MODEL SPEND IS BILLED TO — from the SESSION, never from the request.
 *
 * `generateObjectRouted` writes the `ai_tool_usage` row itself when it is handed
 * a `brokerageId` (lib/ai/models.ts:722), and that row is what
 * `meter_readings.ai_tokens` and the per-tier overage projection are computed
 * from. Every exported function in this file is a public HTTP endpoint (§4), and
 * several of them accept `brokerageId` as an ARGUMENT — so passing that argument
 * through to the cost ledger would let a caller bill another tenant for its own
 * model calls. The tenant comes from `getAgentContext()` instead, the same
 * resolver `aiAnalyzeCampaignPerformance` below already uses.
 *
 * A null tenant means the routed lane books NOTHING rather than booking it to
 * the wrong tenant — which is the fail-closed direction for a money column. The
 * `canAccessFeature` gate on each function is what keeps that from being a way
 * to get free inference: no session, no gate, no call.
 */
async function ledgerActorForSpend(): Promise<{ userId?: string; brokerageId: string | null }> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { brokerageId: null }
  return { userId: ctx.userId, brokerageId: ctx.brokerageId }
}

// Direct mail piece types: the piece_type column vocabulary, defined ONCE in
// lib/direct-mail/piece-type.ts (CAMPAIGN_PIECE_TYPES) and re-named here for callers.
export type DirectMailPieceType = CampaignPieceType

// REMOVED in the QR merge (wave Q): `buildQrImageUrl(absoluteScanUrl, size)`.
// It returned an api.qrserver.com URL, so the tracked scan URL for every postcard was handed to a
// third party, and a print/PDF path depended on an outside host being reachable. The QR image now
// comes back from the minter as a data: URI rendered by the vendored `qrcode` package — see
// lib/marketing/tracked-qr.ts:renderQrPng, the only QR image source in the tree.

// ============================================
// AI DIRECT MAIL SYSTEM
// Complete print marketing automation with
// AI-powered copywriting, design suggestions,
// and print fulfillment integration
// ============================================

// TOMBSTONE (wave 159, lane 159C, the mail-notes follow-up): `MailPiece` / `MAIL_TYPES` — a size / sides / finish table for five print
// pieces — stood here. Its one reader was a local in the ROI predictor (section 4 below) that nothing read; with the predictor
// gone the table had no reader at all. The print formats a campaign can mail as, and their layouts, are the one format router:
// lib/direct-mail/mail-piece-rules.ts MAIL_FORMAT_LABELS at :26 and MAIL_LAYOUT_LIBRARY at :87.

const TEMPLATE_TYPES = [
  "just_listed",
  "just_sold",
  "market_update",
  "open_house",
  "coming_soon",
  "price_reduction",
  "neighborhood_expert",
  "holiday",
  "farming",
  "investor",
]

// ============================================
// 1. AI POSTCARD COPYWRITER
// ============================================
export async function aiWritePostcardCopy(params: {
  agentId: string
  brokerageId: string
  teamId?: string
  templateType: string
  propertyData?: any
  targetAudience:
    | "homeowners"
    | "renters"
    | "fsbo"
    | "expired"
    | "divorce_probate"
    | "investors"
    | typeof LIFETIME_CUSTOMER_SEGMENT
    | "geographic_farm"
    | "new_movers"
  callToAction: "call" | "scan_qr" | "visit_website" | "text"
}) {
  try {
    if (!isValidUUID(params.agentId)) {
      return { success: false, error: "Invalid agent ID" }
    }
    // SESSION GATE (lane 91D2, CLAUDE.md §4). This public action had none: any
    // caller could spend model tokens billed to a named user in a named tenant.
    // The tenant is the session's (a different body brokerage is refused) and the
    // author must be the signed-in user (params.agentId is a users.id here — it is
    // read back from `users` below).
    const tenant = await requireStaffCallerTenant(params.brokerageId)
    if (!tenant.ok) return { success: false, error: tenant.error }
    if (params.agentId !== tenant.userId) return { success: false, error: "Forbidden: you can only write copy as yourself." }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: tenant.brokerageId, action: "direct_mail.copy.generate", actor: { type: "user", userId: tenant.userId }, subject: { type: "ai_tool_usage", ref: "direct_mail_copy" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    params = { ...params, brokerageId: tenant.brokerageId }

    // ── Kernel Gate: canAccessFeature ──
    const access = await mayUseFeature(params.agentId, "direct_mail")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Direct mail feature not available" }
    }

    const supabase = await createClient()

    // Get agent's brand voice
    const { data: agent } = await supabase
      .from("users")
      .select("first_name, last_name, phone, email, brokerage_id, team_id")
      .eq("id", params.agentId)
      .single()

    const spendActor = await ledgerActorForSpend()
    const { object: copy } = await generateObjectRouted({
      ...spendActor,
      feature: "direct_mail_copy",
      // NOTE: OpenAI strict structured-output (used by generateObject through the
      // gateway) rejects string length constraints (.max → maxLength) and optional
      // properties (.optional). Encode length as guidance in .describe() and use
      // .nullable() (a required-but-null field) instead of .optional() — this is
      // why the plain-string aiSuggestDesign schema below works and this one used
      // to throw "invalid schema".
      schema: z.object({
        headline: z.string().describe("Bold, attention-grabbing headline (≤50 characters)"),
        subheadline: z.string().describe("Supporting text (≤80 characters)"),
        bodyText: z.string().describe("Main message, keep scannable (≤200 characters)"),
        callToAction: z.string().describe("Clear CTA text (≤30 characters)"),
        testimonialPlaceholder: z.string().nullable().describe("Optional testimonial placeholder, or null"),
        agentTagline: z.string().describe("Short agent tagline (≤50 characters)"),
        urgencyElement: z.string().nullable().describe("Optional urgency element, or null"),
        variants: z.array(
          z.object({
            headline: z.string(),
            bodyText: z.string(),
            style: z.string(),
          })
        ).describe("Two alternate copy variants with different approaches"),
      }),
      prompt: `Write compelling postcard copy for a real estate agent.

Template Type: ${params.templateType}
Target Audience: ${params.targetAudience}
CTA Type: ${params.callToAction}
${params.propertyData ? `Property: ${JSON.stringify(params.propertyData)}` : ""}
Agent: ${agent?.first_name} ${agent?.last_name}

Rules:
- Headline must grab attention in 2 seconds
- Body text must be readable at arm's length
- Include urgency without being pushy
- CTA must be crystal clear
- All text must fit on a ${params.templateType.includes("4x6") ? "4x6" : "6x9"} postcard

Create the primary copy plus 2 variants with different approaches.`,
    })

    // ── Apply brand voice compliance ──
        const brandResult = await applyKernelBrandVoice({
      brokerageId: params.brokerageId,
      teamId: params.teamId,
      actorUserId: params.agentId,
      actorRole: "agent",
      journeyType: "marketing",
      persona: "seller",
      messageType: "email",
      content: `${copy.headline} ${copy.bodyText} ${copy.callToAction}`,
    })

    if (isBrandVoiceBlocked(brandResult)) {
      return {
        success: false,
        error: "Brand voice compliance failed",
        violations: brandResult.violations,
      }
    }

    // ── Increment usage counter ──
    await incrementFeatureUsage(params.agentId, "direct_mail")

    return { success: true, copy, brandVoiceApplied: true }
    }))
  } catch (error) {
    console.error("[AI Direct Mail] Copywriter error:", error)
    return handleError(error, "aiWritePostcardCopy")
  }
}

// ============================================
// 2. AI DESIGN SUGGESTIONS
// ============================================
export async function aiSuggestDesign(params: {
  templateType: string
  propertyType?: string
  priceRange?: string
  targetDemo: string
}) {
  try {
    const spendActor = await ledgerActorForSpend()
    // WAVE 155 (155R3): ledgerActorForSpend's own contract — "no session, no gate, no call" — was not enforced here: a signed-out
    // caller got the model call booked to nobody. Refused BEFORE the model runs.
    if (!spendActor.brokerageId) return { success: false, error: "Unauthorized" }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: spendActor.brokerageId, action: "direct_mail.design.generate", actor: { type: "user", userId: spendActor.userId ?? null }, subject: { type: "ai_tool_usage", ref: "direct_mail_design" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { object: design } = await generateObjectRouted({
      ...spendActor,
      feature: "direct_mail_design",
      schema: z.object({
        colorScheme: z.object({
          primary: z.string(),
          secondary: z.string(),
          accent: z.string(),
          background: z.string(),
          text: z.string(),
        }),
        typography: z.object({
          headlineFont: z.string(),
          bodyFont: z.string(),
          headlineSize: z.string(),
          bodySize: z.string(),
        }),
        layout: z.object({
          style: z.enum(["photo_dominant", "text_focus", "balanced", "minimal"]),
          imagePosition: z.enum(["full_bleed", "left", "right", "top", "center"]),
          textAlignment: z.enum(["left", "center", "right"]),
        }),
        imagery: z.object({
          recommendations: z.array(z.string()),
          avoid: z.array(z.string()),
        }),
        printSpecs: z.object({
          paperWeight: z.string(),
          finish: z.enum(["matte", "gloss", "satin"]),
          coating: z.boolean(),
        }),
      }),
      prompt: `Suggest design specifications for a real estate direct mail piece.

Type: ${params.templateType}
Property Type: ${params.propertyType || "General"}
Price Range: ${params.priceRange || "General"}
Target Demographic: ${params.targetDemo}

Consider:
- Direct mail best practices
- Real estate industry standards
- Target audience preferences
- Print production requirements`,
    })

    return { success: true, design }
    }))
  } catch (error) {
    console.error("[AI Direct Mail] Design suggestion error:", error)
    return handleError(error, "aiSuggestDesign")
  }
}

// ============================================
// 3. AI TARGET AUDIENCE SELECTOR
// ============================================
export async function aiSelectTargetAudience(params: {
  agentId: string
  brokerageId: string
  campaignGoal: "listings" | "buyers" | "farming" | "brand_awareness" | typeof LIFETIME_CUSTOMER_SEGMENT
  budget: number
  area: string
}) {
  try {
    if (!isValidUUID(params.agentId)) {
      return { success: false, error: "Invalid agent ID" }
    }

    // ── Kernel Gate: canAccessFeature ──
    const access = await mayUseFeature(params.agentId, "direct_mail")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Direct mail feature not available" }
    }

    const supabase = await createClient()

    // Get agent's past performance
    const { data: pastCampaigns } = await supabase
      .from("direct_mail_campaigns")
      .select("target_audience, estimated_response_rate")
      .eq("agent_id", params.agentId)
      .not("estimated_response_rate", "is", null)
      .order("estimated_response_rate", { ascending: false })
      .limit(10)

    const spendActor = await ledgerActorForSpend()
    // WAVE 155 (155R3): ledgerActorForSpend's own contract — "no session, no gate, no call" — was not enforced here: a signed-out
    // caller got the model call booked to nobody. Refused BEFORE the model runs.
    if (!spendActor.brokerageId) return { success: false, error: "Unauthorized" }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: spendActor.brokerageId, action: "direct_mail.audience.generate", actor: { type: "user", userId: spendActor.userId ?? null }, subject: { type: "ai_tool_usage", ref: "direct_mail_targeting" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: params.agentId } }, async () => {
    const { object: targeting } = await generateObjectRouted({
      ...spendActor,
      feature: "direct_mail_targeting",
      schema: z.object({
        primarySegment: z.object({
          name: z.string(),
          criteria: z.record(z.string(), z.any()),
          estimatedCount: z.number(),
          estimatedResponseRate: z.number(),
          reasoning: z.string(),
        }),
        secondarySegments: z.array(
          z.object({
            name: z.string(),
            criteria: z.record(z.string(), z.any()),
            estimatedCount: z.number(),
            priority: z.number(),
          })
        ),
        exclusions: z.array(z.string()),
        budgetAllocation: z.object({
          recommended: z.number(),
          perPiece: z.number(),
          expectedROI: z.number(),
        }),
        dataSourceRecommendations: z.array(z.string()),
      }),
      prompt: `Recommend target audience for direct mail campaign.

Goal: ${params.campaignGoal}
Budget: $${params.budget}
Area: ${params.area}
Past Performance: ${JSON.stringify(pastCampaigns || [])}

Segment options:
- Homeowners (length of residence, home value, equity)
- Renters (length of tenancy, income)
- Absentee owners (investor targets)
- Recent movers
- Expired listings (last 6 months)
- FSBO
- Probate/estate
- Pre-foreclosure
- Geographic farm

Recommend targeting strategy with reasoning.`,
    })

    return { success: true, targeting }
    }))
  } catch (error) {
    console.error("[AI Direct Mail] Targeting error:", error)
    return handleError(error, "aiSelectTargetAudience")
  }
}

// ============================================
// 4. AI CAMPAIGN NOTES — words only
// ============================================
/**
 * A model's notes on a planned mailing, IN WORDS (wave 159, lane 159C, the mail-notes follow-up — owner: "a figure nobody entered is no figure").
 *
 * TOMBSTONE — the ROI predictor that stood here is DELETED. It
 *   · gated on `mayUseFeature(params.agentId, …)` — an entitlement asked about whoever the REQUEST named, so a caller passed
 *     the gate by naming a seat whose plan allowed direct mail (§4: the seat and the tenant are the session's);
 *   · priced the send from per-piece print, postage and data constants nobody entered, and returned that total as `costs`;
 *   · took an `avgHomeValue` that its one caller hard-coded;
 *   · handed the model "industry benchmarks" for response, lead-to-appointment and appointment-to-close, and asked it for
 *     estimatedResponseRate, estimatedLeads, estimatedAppointments, estimatedClosings, estimatedGCI, roi and breakEvenPoint
 *     as numbers — so every dollar, count and rate the dialog showed from here was the model's invention.
 * Survivors: the send cost and the response rate are read by lib/direct-mail/return-preview.ts mailReturnPreview at :51 (the
 * cost the agent entered; the agent's own recorded rate, or none). What a model may still say is lib/direct-mail/campaign-notes.ts:
 * readCampaignNotesRequest at :55, buildCampaignNotesBrief at :70, CAMPAIGN_NOTES_SCHEMA at :32, wordOnlyCampaignNotes at :104.
 *
 * THE NAME IS KEPT ON PURPOSE. `aiPredictCampaignROI`, the ledger action `direct_mail.roi_forecast.generate` and the routing
 * key `direct_mail_roi_forecast` are identifiers other registries key on (scripts/orphan-export-baseline.json,
 * scripts/ledger-receipts-transaction1-guard.ts, lib/ai/models.ts AI_TASK_ROUTING), and a metering key that changes
 * mid-month splits one feature's spend across two names. None of the three is shown to a person.
 *
 * NO IDENTITY ARGUMENT. `agentId` and `brokerageId` are gone from the signature rather than accepted and ignored: an
 * identity-shaped argument the body does not read invites the next person to "finish wiring it up" (see
 * aiAnalyzeCampaignPerformance below, which records the same decision).
 */
export async function aiPredictCampaignROI(params: {
  /** The piece the agent chose (the campaign's piece_type vocabulary). */
  pieceType: string
  /** The piece count the agent chose. */
  quantity: number
  /** The audience the agent chose (the dialog's option value). */
  targetSegment: string
}) {
  try {
    // WHO IS ASKING — the session, and nothing in the request (§4), read behind THE STAFF-SEAT FLOOR (lane 159F6,
    // lib/auth/require-caller.ts getStaffAgentContext): a contact or vendor seat is signed in and carries a brokerage too, and
    // the floor answers it with the signed-out shape. The sentence is true of both — neither is a signed-in staff seat.
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.userId) return { success: false, error: "Sign in with a brokerage staff account to use this." }
    if (!ctx.brokerageId) return { success: false, error: "No brokerage on your account" }

    const read = readCampaignNotesRequest(params)
    if (!read.ok) return { success: false, error: read.error }
    const request = read.request

    // ── Kernel Gate: the entitlement, asked about the SESSION's seat in the SESSION's tenant — the same tenant the spend below is booked to ──
    const access = await mayUseFeature(ctx.userId, "direct_mail", { brokerageId: ctx.brokerageId })
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Direct mail feature not available" }
    }

    const sessionUserId = ctx.userId, sessionBrokerageId = ctx.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: sessionBrokerageId, action: "direct_mail.roi_forecast.generate", actor: { type: "user", userId: sessionUserId }, subject: { type: "ai_tool_usage", ref: "direct_mail_roi_forecast" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { quantity: request.quantity, mail_type: request.pieceType } }, async () => {
    const brief = buildCampaignNotesBrief(request)
    const { object } = await generateObjectRouted({
      userId: sessionUserId,
      brokerageId: sessionBrokerageId,
      feature: "direct_mail_roi_forecast",
      schema: CAMPAIGN_NOTES_SCHEMA,
      system: brief.system,
      prompt: brief.prompt,
    })

    // Only the three lists are read, and each point passes the figure filter: a number the model adds anyway is never returned.
    return { success: true, notes: wordOnlyCampaignNotes(object, request) }
    }))
  } catch (error) {
    console.error("[AI Direct Mail] Campaign notes error:", error)
    return handleError(error, "aiPredictCampaignROI")
  }
}

// ============================================
// 5. CREATE DIRECT MAIL CAMPAIGN
// ============================================
/**
 * The caller's own direct-mail campaigns.
 *
 * The parameter is IGNORED and the identity comes from the session, matching
 * getNewsletters. Two reasons, both real:
 *   · direct_mail_campaigns.agent_id is an FK to agents(id). Every UI that
 *     wanted this list had a users(id) in hand, so passing it through would
 *     have matched nothing — silently, since a mismatched uuid is a valid
 *     query that returns zero rows. Resolution belongs on the server.
 *   · trusting a caller-supplied agent_id let any signed-in agent read another
 *     agent's campaigns. The brokerage filter closes that even if the resolved
 *     agent row ever spans tenants.
 */
export async function getDirectMailCampaigns(_agentId?: string /* ignored — derived from session */) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not signed in" }
    if (!ctx.agentId || !ctx.brokerageId) {
      return { success: false, error: "No agent profile is attached to this account" }
    }

    const supabase = await createClient()

    const { data, error } = await supabase
      .from("direct_mail_campaigns")
      .select("*")
      .eq("agent_id", ctx.agentId)
      .eq("brokerage_id", ctx.brokerageId)
      .order("created_at", { ascending: false })

    if (error) throw error

    return { success: true, campaigns: data || [] }
  } catch (error) {
    return handleError(error, "getDirectMailCampaigns")
  }
}

/**
 * AI-enhanced direct mail campaign creation: the SESSION door.
 *
 * What this adds on top of the one creator:
 *   - budget → quantity (per-piece cost economics)
 *   - piece-type tagging (folded onto the one column vocabulary, lib/direct-mail/piece-type.ts)
 *   - tracked QR + tracking link when tracking is enabled
 *
 * TOMBSTONE (wave 85D, §1.1). The direct_mail_campaigns insert, the feature gate, the usage
 * counter, the kernel event, the piece_type/tracking_id stamp, the createQrCodeAction mint
 * and the reverse qr_code_id link that this function used to run itself (partly through
 * createMailCampaign) all MERGED onto the one creator, lib/kernel/marketing.ts
 * createDirectMailCampaign ("THE ONE CREATOR" block). The voice webhook needed the same
 * chain without a cookie session. Its two stamps are now written IN the insert, so there is
 * no unstamped window. This function keeps what only a "use server" door can do: verify
 * the SESSION and revalidate the pages.
 *
 * IDENTITY CLASS (wave 84E, CLAUDE.md §3 "agents.id and users.id are DISJOINT"). Both ids
 * come from the SESSION (§4, this is a "use server" export). users.id is the session user,
 * and agents.id is crossed through the ONE survivor lib/kernel/agent-identity.ts
 * `resolveAgentIdInBrokerage` (agents.user_id, pinned to the session tenant). A seat with
 * no agents row files the campaign with agent_id NULL, never the users id. `brokerageId`
 * is accepted only as a cross-check, and a foreign tenant is refused.
 */
export async function createDirectMailCampaign(params: {
  /** Cross-check only — the tenant is the SESSION's (§4). A foreign id is refused. */
  brokerageId?: string
  campaignName: string
  targetAudience: string
  mailingType: "postcard" | "letter" | "brochure"
  pieceType?: DirectMailPieceType
  designTemplate?: string
  budget?: number
  sendDate?: string
  trackingEnabled?: boolean
  /** Copy the agent wrote or dictated. Absent → the campaign name + audience line, as before. */
  copyText?: string
  /** ★ TRACKING LINKED TO CAMPAIGN ★ marketing_campaigns.id when this mailer belongs to an
   *  umbrella marketing campaign — stamped onto qr_codes.marketing_campaign_id so the scans roll
   *  up in lib/marketing/campaign-measurer.ts. Verified against the session brokerage inside
   *  the kernel creator; an FK proves a campaign exists, never that it is ours. */
  marketingCampaignId?: string
  /** Optional absolute origin (e.g. "https://app.example.com"); QR link defaults
   *  to NEXT_PUBLIC_APP_URL or a relative path if not provided. */
  appOrigin?: string
}) {
  try {
    const actor = await getAgentContext()
    if (!actor.isAuthenticated || !actor.userId) {
      return { success: false, error: "Not signed in — a direct mail campaign is filed by a signed-in user" }
    }
    if (!actor.brokerageId) {
      return { success: false, error: "No brokerage on your account — a direct mail campaign belongs to a brokerage" }
    }
    if (!decideClaimedTenant({ actingBrokerageId: actor.brokerageId, claimedBrokerageId: params.brokerageId }).ok) { // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy.
      return { success: false, error: "That brokerage is not yours — a direct mail campaign is filed in your own brokerage" }
    }
    const brokerageId = actor.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId, action: "direct_mail.campaign.create", actor: { type: "user", userId: actor.userId }, subject: { type: "direct_mail_campaign", ref: "new" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { piece_type: params.pieceType ?? "postcard" } }, async () => {
    // users.id: the gate, the usage counter and created_by (FK users).
    const actorUserId = actor.userId
    // agents.id: direct_mail_campaigns.agent_id and qr_codes.agent_id (FK agents),
    // crossed via agents.user_id and pinned to the session tenant.
    const agentRecordId = await resolveAgentIdInBrokerage(await createClient(), actorUserId, brokerageId)

    const pieceType: DirectMailPieceType = params.pieceType ?? "postcard"

    // Budget → quantity / per-piece economics moved INTO the one creator (the voice door
    // prices a mailer the same way); this door hands over the budget.
    const created = await fileDirectMailCampaign({
      ctx: { userId: actorUserId, brokerageId, agentId: agentRecordId ?? undefined },
      campaignName: params.campaignName,
      targetAudience: params.targetAudience,
      designUrl: params.designTemplate,
      copyText: params.copyText?.trim() || [params.campaignName, params.targetAudience].filter(Boolean).join(" "),
      budget: params.budget,
      mailingDate: params.sendDate,
      pieceType,
      tracking: params.trackingEnabled
        ? { marketingCampaignId: params.marketingCampaignId, origin: params.appOrigin }
        : undefined,
    })
    if (!created.success || !created.data) {
      return { success: false, error: created.error || "Failed to create direct mail campaign" }
    }
    const { campaign, trackingId, qr } = created.data

    revalidatePath("/content-studio")
    revalidatePath("/dashboard/campaigns/mail")

    return {
      success: true,
      campaign: { ...campaign, piece_type: created.data.pieceType, qr_code_id: qr?.qrCodeId ?? null, tracking_id: trackingId },
      trackingUrl: qr?.scanUrl ?? null,
      qrImageUrl: qr?.imageUrl ?? null,
      qrSlug: qr?.slug ?? null,
      pieceType,
    }
    }))
  } catch (error) {
    console.error("[AI Direct Mail] Create campaign error:", error)
    return handleError(error, "createDirectMailCampaign")
  }
}



   

// ============================================
// 6. VALIDATE MAILING LIST
// ============================================
export async function validateMailingList(params: {
  agentId: string
  campaignId: string
  addresses: Array<{
    name: string
    address1: string
    address2?: string
    city: string
    state: string
    zip: string
  }>
}) {
  try {
    if (!isValidUUID(params.agentId)) {
      return { success: false, error: "Invalid agent ID" }
    }

    const validationResults: any[] = []
    let validCount = 0
    let invalidCount = 0

    for (const address of params.addresses) {
      const isValid =
        address.address1?.length > 5 &&
        address.city?.length > 2 &&
        address.state?.length === 2 &&
        /^\d{5}(-\d{4})?$/.test(address.zip)

      if (isValid) {
        validCount++
        validationResults.push({
          ...address,
          status: "valid",
          deliverability: "deliverable",
        })
      } else {
        invalidCount++
        validationResults.push({
          ...address,
          status: "invalid",
          issues: ["Address validation failed"],
        })
      }
    }

    const validRecipients = validationResults
      .filter((r) => r.status === "valid")
      .map((r) => {
        const [firstName, ...rest] = String(r.name || "").trim().split(" ")
        const lastName = rest.join(" ")

        return {
          firstName: firstName || "Resident",
          lastName: lastName || "Current",
          addressLine1: r.address1,
          addressLine2: r.address2 ?? undefined,
          city: r.city,
          state: r.state,
          zip: r.zip,
        }
      })

    const listCtx = await getAgentContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: listCtx.brokerageId ?? "", action: "direct_mail.recipients.add", actor: { type: "user", userId: listCtx.userId || null, agentId: listCtx.agentId ?? null }, subject: { type: "direct_mail_campaign", id: isValidUUID(params.campaignId) ? params.campaignId : null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { valid: validCount, invalid: invalidCount } }, async () => {
    if (validRecipients.length > 0) {
      const recipientResult = await addRecipients({
        campaignId: params.campaignId,
        recipients: validRecipients,
      })

      if (!recipientResult.success) {
        return {
          success: false,
          error: recipientResult.error || "Failed to save recipients",
        }
      }
    }

    return {
      success: true,
      validation: {
        total: params.addresses.length,
        valid: validCount,
        invalid: invalidCount,
        results: validationResults,
      },
    }
    }))
  } catch (error) {
    console.error("[AI Direct Mail] Validation error:", error)
    return handleError(error, "validateMailingList")
  }
}

// ============================================
// 7. SUBMIT TO PRINT FULFILLMENT
// ============================================
export async function submitToPrintFulfillment(params: {
  campaignId: string
  agentId: string
  brokerageId: string
  teamId?: string
}) {
  try {
    if (!isValidUUID(params.campaignId) || !isValidUUID(params.agentId)) {
      return { success: false, error: "Invalid IDs" }
    }

    const result = await sendCampaign({
      campaignId: params.campaignId,
      actorUserId: params.agentId,
      brokerageId: params.brokerageId,
      teamId: params.teamId,
    })

    if (!result.success) {
      return {
        success: false,
        error: result.error || "Failed to submit campaign to print fulfillment",
      }
    }

    revalidatePath("/content-studio")
    revalidatePath("/dashboard/campaigns/mail")

    return {
      success: true,
      fulfillment: {
        orderId: result.lobOrderId,
        quantity: result.piecesMailed,
        provider: result.provider,
      },
    }
  } catch (error) {
    console.error("[AI Direct Mail] Fulfillment error:", error)
    return handleError(error, "submitToPrintFulfillment")
  }
}

// ============================================
// 8. TRACK CAMPAIGN RESPONSES
// ============================================
/**
 * Record a response against a mailed piece, addressed by its printed tracking id.
 *
 * GATED (was not) — this is the `trackDelivery` class. `"use server"` makes it a
 * public endpoint, and its only key was `tracking_id`, a low-entropy string
 * minted as `dm-<Date.now()>-<9 base36 chars>` and *printed on the mail piece*.
 * Anyone holding or guessing one could post unlimited "qr_scan" / "call" /
 * "form_submission" rows against another brokerage's paid campaign. Those rows
 * are the numerator of the response-rate and cost-per-response figures
 * `getDirectMailAnalytics` and `aiAnalyzeCampaignPerformance` report, so the
 * hole was a write into someone else's marketing P&L, not just noise.
 *
 * Now: authenticated, and the campaign must belong to the caller's own brokerage.
 * The tenant id passed to `logResponse` still comes from the campaign row (never
 * from the caller), and it is now cross-checked against the session.
 *
 * NOTE for whoever wires this: the anonymous QR path does NOT come through here —
 * `/api/qr/scan?slug=…` records scans on its own and is the surface built for
 * untrusted visitors. This action is the operator-side logger (an agent recording
 * "this seller called off the postcard"), which is why gating it is correct
 * rather than restrictive. If a genuinely public response sink is ever needed, it
 * belongs in a route handler with its own rate limiting and a high-entropy token,
 * not on a server action.
 */
export async function trackCampaignResponse(params: {
  trackingId: string
  responseType: "qr_scan" | "call" | "website_visit" | "form_submission"
  metadata?: any
}) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Not signed in" }
    }

    if (typeof params.trackingId !== "string" || params.trackingId.trim().length === 0) {
      return { success: false, error: "Invalid tracking ID" }
    }

    const supabase = await createClient()

    const { data: campaign, error: campaignError } = await supabase
      .from("direct_mail_campaigns")
      .select("id, brokerage_id")
      .eq("tracking_id", params.trackingId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    // A refused read is not "no such campaign". Report it rather than letting a
    // blocked query look like a bad tracking id.
    if (campaignError) {
      return { success: false, error: `Could not look up the campaign: ${campaignError.message}` }
    }
    if (!campaign) {
      return { success: false, error: "Campaign not found" }
    }

    const responseTypeMap: Record<string, "qr_scan" | "landing_visit" | "call" | "form_submit"> = {
      qr_scan: "qr_scan",
      call: "call",
      website_visit: "landing_visit",
      form_submission: "form_submit",
    }

    const result = await logResponse({
      brokerageId: campaign.brokerage_id,
      campaignId: campaign.id,
      responseType: responseTypeMap[params.responseType],
      responseMetadata: params.metadata,
    })

    if (!result.success) {
      return {
        success: false,
        error: result.error || "Failed to track response",
      }
    }

    return { success: true }
  } catch (error) {
    console.error("[AI Direct Mail] Tracking error:", error)
    return handleError(error, "trackCampaignResponse")
  }
}

// ============================================
// 9. GET CAMPAIGN ANALYTICS
// ============================================
/**
 * Per-campaign spend / response / cost-per-response for the calling agent.
 *
 * GATED + SESSION-SCOPED (was neither). This is a `"use server"` export, so a
 * public HTTP endpoint, and it authenticated nothing: it filtered on a
 * caller-supplied `agent_id` and handed back that agent's whole paid-mail book —
 * campaign names, quantities, per-piece and total spend, response counts. One
 * uuid read another brokerage's marketing budget.
 *
 * `agentId` is now ignored and derived from the session, matching the already
 * remediated sibling `getDirectMailCampaigns` in this file. The brokerage
 * predicate is added too: a mismatched uuid is a *valid* query that returns zero
 * rows, so tenant scope has to be stated, not assumed from the agent id.
 */
export async function getDirectMailAnalytics(params: {
  /** Ignored — derived from the session. */
  agentId?: string
  campaignId?: string
}) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not signed in" }
    if (!ctx.agentId || !ctx.brokerageId) {
      return { success: false, error: "No agent profile is attached to this account" }
    }

    const supabase = await createClient()

    let query = supabase
      .from("direct_mail_campaigns")
      .select("*, responses:direct_mail_responses(count)")
      .eq("agent_id", ctx.agentId)
      .eq("brokerage_id", ctx.brokerageId)

    if (params.campaignId) {
      if (!isValidUUID(params.campaignId)) {
        return { success: false, error: "Invalid campaign ID" }
      }
      query = query.eq("id", params.campaignId)
    }

    // Destructure `error`: supabase-js RESOLVES a refused read, so `{ data }`
    // alone reports a blocked query as "this agent has no campaigns".
    const { data: campaigns, error } = await query
    if (error) {
      return { success: false, error: `Could not read campaigns: ${error.message}` }
    }

 const analytics = campaigns?.map((c) => {
  const responseCount = c.responses?.[0]?.count || 0
  const totalCost =
    typeof c.total_cost === "number"
      ? c.total_cost
      : (c.per_piece_cost || 0) * (c.quantity || 0)

  return {
    id: c.id,
    name: c.campaign_name,
    quantity: c.quantity,
    responses: responseCount,
    responseRate: c.quantity > 0 ? (responseCount / c.quantity) * 100 : 0,
    cost: totalCost,
    costPerResponse: responseCount > 0 ? totalCost / responseCount : totalCost,
    status: c.status,
    sentDate: c.mailing_date ?? null,
  }
})
    return { success: true, analytics }
  } catch (error) {
    console.error("[AI Direct Mail] Analytics error:", error)
    return handleError(error, "getDirectMailAnalytics")
  }
}

// ============================================
// 10. AI CAMPAIGN PERFORMANCE ANALYZER
// ============================================
/**
 * AI read of the calling agent's direct-mail performance.
 *
 * GATED + SESSION-SCOPED (was neither). `canAccessFeature(params.agentId, …)` is
 * an *entitlement* check, not an authentication check — it answers "is this
 * agent's plan allowed direct mail", which a caller satisfies simply by naming an
 * agent whose plan is. With that as the only barrier the endpoint would, for any
 * uuid supplied by anyone: read that agent's entire paid-mail history including
 * spend and response rows, serialise the whole thing into a prompt, and bill a
 * gpt-4o-mini call to the platform. Unauthenticated AI spend on top of an
 * unauthenticated cross-tenant read.
 *
 * `agentId`/`brokerageId` are derived from the session; the entitlement gate is kept
 * and runs against the *resolved* agent.
 *
 * TOMBSTONE — the `params?: { agentId?: string; brokerageId?: string }` argument that
 * stood here is DELETED. It was accepted and read by NOTHING, which was correct
 * behaviour wearing a dangerous signature: every export of a "use server" file is a
 * public HTTP endpoint (CLAUDE.md §4), and an identity-shaped argument that the body
 * silently ignores is an open invitation for the next person to "finish wiring it up"
 * and re-open exactly the cross-tenant read the note above records closing. The one
 * caller (app/dashboard/campaigns/mail/components/analytics-tab.tsx:91) already
 * passes nothing. Survivor: `getAgentContext()` on the next line.
 */
export async function aiAnalyzeCampaignPerformance() {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not signed in" }
    if (!ctx.agentId || !ctx.brokerageId) {
      return { success: false, error: "No agent profile is attached to this account" }
    }

    // ── Kernel Gate: canAccessFeature (entitlement, on the RESOLVED agent) ──
    const access = await mayUseFeature(ctx.agentId, "direct_mail")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Direct mail feature not available" }
    }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "direct_mail.performance.analyze", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "ai_tool_usage", ref: "direct_mail_performance" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

    const supabase = await createClient()

    // Get all campaigns with responses
    const { data: campaigns, error: campaignsError } = await supabase
      .from("direct_mail_campaigns")
      .select("*, responses:direct_mail_responses(*)")
      .eq("agent_id", ctx.agentId)
      .eq("brokerage_id", ctx.brokerageId)
      .not("mailing_date", "is", null)

    // Do not pay for a model call on a read that was refused — a blocked query
    // and an empty campaign list are the same shape here, and only one of them
    // is worth analysing.
    if (campaignsError) {
      return { success: false, error: `Could not read campaigns: ${campaignsError.message}` }
    }
    if (!campaigns || campaigns.length === 0) {
      return { success: false, error: "No mailed campaigns yet — nothing to analyse." }
    }

    const { object: analysis } = await generateObjectRouted({
      // The tenant is already resolved from the session in this function.
      userId: ctx.userId,
      brokerageId: ctx.brokerageId,
      feature: "direct_mail_performance",
      schema: z.object({
        overallROI: z.number(),
        bestPerformingType: z.string(),
        bestPerformingAudience: z.string(),
        trends: z.array(z.string()),
        recommendations: z.array(
          z.object({
            area: z.string(),
            recommendation: z.string(),
            expectedImpact: z.string(),
          })
        ),
        nextCampaignSuggestion: z.object({
          type: z.string(),
          audience: z.string(),
          timing: z.string(),
          budget: z.number(),
        }),
      }),
      prompt: `Analyze direct mail campaign performance for this real estate agent.

Campaigns: ${JSON.stringify(campaigns || [])}

Provide:
1. Overall ROI analysis
2. What's working best
3. Trends over time
4. Specific recommendations
5. Next campaign suggestion`,
    })

    return { success: true, analysis }
    })
  } catch (error) {
    console.error("[AI Direct Mail] Performance analysis error:", error)
    return handleError(error, "aiAnalyzeCampaignPerformance")
  }
}

// Imported at the foot (lane 93A) so the file:line references other files hold into this one stay true (ES imports hoist).
import { decideClaimedTenant } from "@/lib/platform/acting-context"
