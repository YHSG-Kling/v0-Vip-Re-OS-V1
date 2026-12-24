// NOTE: The agent WEEKLY/PERFORMANCE coaching report that used to live here has been
// RETIRED. The single source of truth for agent coaching is now the outcome-based loop in
// lib/kernel/agent-coaching.ts (composeCoachingBrief → strengths/leaks/focus from REAL
// stats, delivered as a gated manager-facing brief). This module now owns ONLY the distinct
// BUYER-FACING per-stage coaching playbook feature (getBuyerCoaching).
// ROUTED, was raw — see lib/ai/models.ts:buyer_stage_coaching, pinned to
// claude-sonnet, the model this call site already passed. Only the ledger changes.
import { generateTextRouted } from "@/lib/ai/models"
import { createServiceClient } from "@/lib/supabase/service"

export type BuyerPersona =
  | "first_time"
  | "investor"
  | "relocating"
  | "upgrading"
  | "downsizing"
  | "analytical"
  | null

export interface BuyerCoachingContent {
  id?: string
  buyer_stage: string
  persona: string | null
  brokerage_id?: string | null
  coaching_headline: string
  coaching_body: string
  suggested_talking_points: string[]
  avoid_pitfalls: string[]
  buyer_needs_now: string
  common_objections: { objection: string; response: string }[]
  next_action_prompt: string
  estimated_stage_duration: string | null
  success_signals: string[]
  risk_signals: string[]
  ai_generated: boolean
  updated_at?: string
  generated_by?: string
}

/**
 * getBuyerCoaching
 * Priority: brokerage-specific + persona-specific > brokerage-specific + generic >
 *           system-default + persona-specific > system-default + generic
 * If no cached row found, generates via AI and caches as system default.
 */
// THE ONE getBuyerCoaching (wave 100, lane 100C — 99B open item, CLAUDE.md §1.1). There were two:
// this one and app/actions/buyer-coaching.ts's own cache-then-generate copy over the SAME table. This
// is the survivor (freshness window, scope-correct upsert, booked through generateTextRouted under the
// row's scope). What the other copy had and this one lacked was merged here FIRST: the `is_active`
// filter on the lookup, `.maybeSingle()` (single() raises on zero rows), the full playbook content
// (objections, next action, stage duration, success / risk signals — the CRM card renders them), and the
// requesting user on the ledger row (`actorUserId`). The action is now the session gate in front of this.
export async function getBuyerCoaching(
  buyerStage: string,
  persona: BuyerPersona,
  brokerageId: string,
  opts?: { actorUserId?: string | null },
): Promise<BuyerCoachingContent> {
  const supabase = createServiceClient()

  // 1. Cache lookup — priority: brokerage-specific wins, persona-specific wins
  const { data: cached, error: cacheError } = await supabase
    .from("buyer_stage_coaching")
    .select("*")
    .eq("buyer_stage", buyerStage)
    .or(persona ? `persona.eq.${persona},persona.is.null` : `persona.is.null`)
    .or(`brokerage_id.eq.${brokerageId},brokerage_id.is.null`)
    .eq("is_active", true)
    .order("brokerage_id", { ascending: false, nullsFirst: false })
    .order("persona", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()
  // A refused cache read is not "no cache": generating on it would re-pay the model on every view (§3).
  // Fail closed on the SPEND — serve the static playbook, labelled not-AI, and log the refusal.
  if (cacheError) {
    console.error("[buyer-coaching] cache read refused — serving the static playbook, no model call:", cacheError.message)
    return staticBuyerCoaching(buyerStage, persona)
  }

  if (cached) {
    // 7-day freshness check — stale rows are regenerated
    const updatedAt = cached.updated_at ? new Date(cached.updated_at).getTime() : 0
    const sevenDays = 7 * 24 * 60 * 60 * 1000
    const isFresh = Date.now() - updatedAt < sevenDays
    if (isFresh) return cached as BuyerCoachingContent
    // NO AI PROVIDER → NO MODEL CALL AND NO THROW (wave 159 round QZ, lane FR-C). generateTextRouted throws "AI_GATEWAY_API_KEY
    // is not configured" (lib/ai/models.ts toGatewayModel), and on /dashboard/coaching that throw took the whole page to its error
    // screen. A stale row is still the brokerage's real playbook — it is served as it stands until a provider can refresh it.
    if (!aiProviderConfigured()) return cached as BuyerCoachingContent
    // STALE — regenerate INTO THE SCOPE THE STALE ROW CAME FROM.
    //
    // Until 2026-08-24 the regeneration always wrote a system-default row
    // (brokerage_id = null) while the lookup above RANKS a brokerage-scoped row
    // first. A stale BROKERAGE row therefore never got replaced: the refresh
    // landed on a different row, the stale one kept winning the next lookup, and
    // every call re-paid the model. `ai_tool_usage` is the cost ledger (CLAUDE.md
    // §5), so that loop is a wrong invoice, not just a slow page.
    return generateBuyerCoachingWithAI(buyerStage, persona, cached.brokerage_id ?? "", opts?.actorUserId ?? null)
  }

  // 2. No cache at all — generate ONE shared system default. Deliberately not
  //    scoped to `brokerageId`: a per-brokerage row on every first view would
  //    multiply model spend across tenants for identical generic coaching. The
  //    brokerage half of this feature is the LOOKUP predicate above, which
  //    prefers a brokerage row wherever one has been authored.
  // No AI provider: the static playbook, labelled not-AI (ai_generated false), nothing cached — the same fail-closed answer a
  // refused cache read gets above (lane FR-C).
  if (!aiProviderConfigured()) return staticBuyerCoaching(buyerStage, persona)
  return generateBuyerCoachingWithAI(buyerStage, persona, "", opts?.actorUserId ?? null)
}

/** Whether a model can be called at all — the gateway key generateTextRouted requires (lib/ai/models.ts toGatewayModel). */
function aiProviderConfigured(): boolean {
  return !!process.env.AI_GATEWAY_API_KEY
}

/**
 * `brokerageId` IS THE ROW SCOPE, not decoration — it was accepted here and read by
 * NOTHING until 2026-08-24, while both the content object and the upsert hardcoded
 * `brokerage_id: null`. Pass "" for the shared system default; pass a brokerage id to
 * refresh that brokerage's own row in place. The upsert's conflict target already
 * names `brokerage_id`, so writing the wrong scope silently created a SECOND row
 * instead of replacing the stale one.
 */
/** The static playbook's stage-specific half: one per GROUP of buyer stages (lib/contacts/buyer-stage.ts BUYER_STAGES). It was one
 *  list for every stage — only the headline changed — so with no AI provider a buyer about to write an offer and a buyer still
 *  searching got the same talking points, signals and next step (wave 159 round QZ, lane SA — the review, coaching). */
type StagePlay = Pick<BuyerCoachingContent, "coaching_headline" | "coaching_body" | "suggested_talking_points" | "next_action_prompt" | "success_signals" | "risk_signals" | "buyer_needs_now">
const STAGE_PLAYS: ReadonlyArray<{ stages: readonly string[]; play: StagePlay }> = [
  { stages: ["BUYER_CONTACT_CREATED", "BUYER_FINANCIALLY_VERIFIED"], play: {
    coaching_headline: "Get the buying plan on paper",
    coaching_body: "Agree on the budget, the lender and the timeline before the first search goes out.",
    suggested_talking_points: ["What monthly payment feels comfortable, not just possible?", "Who is your lender, and when does the pre-approval expire?", "What has to happen in your life before you move?"],
    next_action_prompt: "Send a short recap of the budget and timeline you agreed, and ask for the pre-approval letter.",
    success_signals: ["They share the pre-approval without being chased"], risk_signals: ["No lender named after the first meeting"],
    buyer_needs_now: "A clear budget and a lender they trust." } },
  { stages: ["BUYER_SEARCH_CONFIGURED", "BUYER_SEARCHING"], play: {
    coaching_headline: "Narrow the search to what they will actually buy",
    coaching_body: "Trim the saved search to the homes they would tour this week, and name the one thing they will not compromise on.",
    suggested_talking_points: ["Which of the homes you saved would you tour this weekend?", "What is the one thing a home must have?", "Which area would you give up first if prices run high?"],
    next_action_prompt: "Send three homes that fit the must-have and ask which two they want to see.",
    success_signals: ["They reply to listings with reasons, not just likes"], risk_signals: ["Saving homes above the pre-approval"],
    buyer_needs_now: "A short, realistic list." } },
  { stages: ["BUYER_TOUR_ELIGIBLE", "BUYER_TOURING"], play: {
    coaching_headline: "Turn showings into a short list",
    coaching_body: "After each tour, rank what they saw and agree on one deal-breaker before the next one.",
    suggested_talking_points: ["Of the homes we saw, which would you have offered on, and why?", "What would make you walk away from a home you otherwise love?", "How soon after a great showing are you ready to write?"],
    next_action_prompt: "Send a two-line recap of the last showing with one question about the deal-breaker.",
    success_signals: ["They compare homes against each other, not against the listing photos"], risk_signals: ["Touring more than six homes without ranking any"],
    buyer_needs_now: "A ranked short list and a clear deal-breaker." } },
  { stages: ["BUYER_OFFER_ELIGIBLE"], play: {
    coaching_headline: "Prepare the offer before the house appears",
    coaching_body: "Settle the price ceiling, the deposit and the contingencies now, so the offer goes in the same day the right home does.",
    suggested_talking_points: ["What is the most you would pay for the right home, all in?", "Which contingencies matter to you, and which could you waive?", "Is your pre-approval letter current for that price?"],
    next_action_prompt: "Confirm the price ceiling and deposit in writing, and ask the lender to refresh the pre-approval letter.",
    success_signals: ["Price ceiling and deposit agreed before the next showing"], risk_signals: ["The pre-approval letter is older than 60 days"],
    buyer_needs_now: "Terms decided before the pressure of a listing." } },
  { stages: ["BUYER_OFFER_SUBMITTED"], play: {
    coaching_headline: "Keep the offer alive while the seller decides",
    coaching_body: "Set expectations for a counter, and agree in advance how far they will move.",
    suggested_talking_points: ["If the seller counters, how far would you move on price?", "Which terms would you trade before raising the price?", "If we lose this one, what did we learn for the next?"],
    next_action_prompt: "Tell the buyer when you expect an answer and what you will do if the seller counters.",
    success_signals: ["A counter limit agreed before the seller answers"], risk_signals: ["No answer from the listing agent past the response deadline"],
    buyer_needs_now: "Calm, and a plan for a counter." } },
  { stages: ["BUYER_UNDER_CONTRACT"], play: {
    coaching_headline: "Hold every deadline to closing",
    coaching_body: "Walk the buyer through the inspection, appraisal and financing dates, and who acts on each.",
    suggested_talking_points: ["Have you booked the inspection inside the window?", "Has the lender ordered the appraisal?", "What documents is the lender still waiting for?"],
    next_action_prompt: "Send the contract dates as a short list, with who acts on each and by when.",
    success_signals: ["Inspection and appraisal booked in the first week"], risk_signals: ["The appraisal is not ordered a week into the contract"],
    buyer_needs_now: "Dates they can see and trust." } },
  { stages: ["BUYER_ON_HOLD", "BUYER_DISENGAGED"], play: {
    coaching_headline: "Find out what changed, and when to check back",
    coaching_body: "Ask once, kindly, what paused the search, and agree when you will be back in touch.",
    suggested_talking_points: ["What changed since we last spoke?", "Is it timing, money, or the homes we have seen?", "When would be a good time for me to check back in?"],
    next_action_prompt: "Send one personal note asking what changed, with no listings attached.",
    success_signals: ["They name a date to pick the search back up"], risk_signals: ["No reply to two messages in a row"],
    buyer_needs_now: "Room, and a reason to come back." } },
  { stages: ["BUYER_CLOSED", "BUYER_LIFETIME"], play: {
    coaching_headline: "Stay their agent after the keys",
    coaching_body: "Check in after the move, and be the first call for their next question about the home.",
    suggested_talking_points: ["How is the move going, and is anything not working in the house?", "Would a list of local vendors help?", "Who else do you know who is thinking about moving?"],
    next_action_prompt: "Send a move-in check-in with your vendor list, and ask how the first weeks went.",
    success_signals: ["They ask you for a vendor or a referral"], risk_signals: ["No contact in the 90 days after closing"],
    buyer_needs_now: "A trusted person to ask about the home." } },
]

/** The static playbook (no model) — the parse fallback, and what a refused cache read serves. Stage-specific (STAGE_PLAYS); an
 *  unknown stage keeps the general one, its headline naming the stage.
 *  @proofSeam scripts/wave159-sa-guard.ts calls it for each buyer stage to assert that different stages get different playbooks. */
/** @proofSeam scripts/wave159-sa-guard.ts drives it per buyer stage with no AI provider; production callers: getBuyerCoaching (this file, the no-provider and refused-cache branches). */
export function staticBuyerCoaching(buyerStage: string, persona: BuyerPersona): BuyerCoachingContent {
  const stageLabel = buyerStage.replace(/_/g, " ").toLowerCase()
  const play = STAGE_PLAYS.find((p) => p.stages.includes(buyerStage))?.play ?? null
  return {
    buyer_stage: buyerStage,
    persona: persona ?? null,
    coaching_headline: play?.coaching_headline ?? `Coaching for ${stageLabel}`,
    coaching_body: play?.coaching_body ?? "Guide your buyer through this stage with clear communication and consistent follow-up.",
    suggested_talking_points: play ? [...play.suggested_talking_points] : [
      "Confirm buyer's must-haves and deal-breakers",
      "Review recent market activity in their target areas",
      "Set expectations for the next step in their journey",
    ],
    avoid_pitfalls: [
      "Overwhelming buyers with too many options too soon",
      "Skipping the financing conversation early in the process",
    ],
    buyer_needs_now: play?.buyer_needs_now ?? "Your buyer needs reassurance that you understand their priorities and timeline.",
    common_objections: [],
    next_action_prompt: play?.next_action_prompt ?? "Schedule a follow-up with your buyer within 24 hours.",
    estimated_stage_duration: null,
    success_signals: play ? [...play.success_signals] : ["Engaged in conversation", "Actively reviewing properties"],
    risk_signals: play ? [...play.risk_signals] : ["Unresponsive for 3+ days"],
    ai_generated: false,
  }
}

const strArray = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : null
const nonBlankText = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null)

async function generateBuyerCoachingWithAI(
  buyerStage: string,
  persona: BuyerPersona,
  brokerageId: string,
  actorUserId: string | null = null,
): Promise<BuyerCoachingContent> {
  const supabase = createServiceClient()
  const rowScope: string | null = brokerageId || null
  const personaLabel = persona ?? "standard"
  const stageLabel = buyerStage.replace(/_/g, " ").toLowerCase()

  const { text } = await generateTextRouted({
    feature: "buyer_stage_coaching",
    // The SAME scope the row is written under. "" is the shared system default —
    // a PLATFORM-level generation with no tenant to bill, which lands as
    // brokerageId null rather than being attributed to someone who did not ask
    // for it. See the report at the end of lib/ai/cost-tracking.ts:122.
    brokerageId: rowScope,
    // Who asked (merged from app/actions/buyer-coaching.ts) — attribution on the ledger row.
    ...(actorUserId ? { userId: actorUserId } : {}),
    system:
      "You are a real estate coaching AI. Generate coaching for a buyer's agent at a specific " +
      "stage of the buyer journey. Return JSON only with keys: " +
      "coaching_headline (string, max 10 words), coaching_body (string, 2-3 sentences of guidance), " +
      "talking_points (array of 3-4 strings), avoid_pitfalls (array of 2 strings), " +
      "buyer_needs_now (string, 1 sentence empathy prompt), " +
      "common_objections (array of 2 {objection, response}), next_action_prompt (string, one clear next action), " +
      "estimated_stage_duration (string, e.g. '3-7 days'), success_signals (array of 3 strings), " +
      "risk_signals (array of 2 strings).",
    prompt: `Stage: ${stageLabel}. Buyer persona: ${personaLabel}. Generate coaching for this agent.`,
  })

  const fallback = staticBuyerCoaching(buyerStage, persona)
  let ai: Record<string, unknown> = {}
  try {
    const clean = text.trim().replace(/^```json?\s*/i, "").replace(/\s*```$/i, "")
    const match = clean.match(/\{[\s\S]*\}/)
    ai = JSON.parse(match ? match[0] : clean) as Record<string, unknown>
  } catch {
    ai = {}
  }
  const objections = Array.isArray(ai.common_objections)
    ? (ai.common_objections as unknown[]).filter((o): o is { objection: string; response: string } =>
        !!o && typeof o === "object" && typeof (o as any).objection === "string" && typeof (o as any).response === "string")
    : null

  // Build full content object
  const content: Omit<BuyerCoachingContent, "id" | "updated_at"> = {
    buyer_stage: buyerStage,
    persona: persona ?? null,
    brokerage_id: rowScope, // null = shared system default; else this brokerage's own row
    coaching_headline: nonBlankText(ai.coaching_headline) ?? `AI Coaching — ${stageLabel.replace(/\b\w/g, (c) => c.toUpperCase())}`,
    coaching_body: nonBlankText(ai.coaching_body) ?? `Focus on the ${personaLabel} buyer's priorities at this stage.`,
    suggested_talking_points: strArray(ai.talking_points) ?? fallback.suggested_talking_points,
    avoid_pitfalls: strArray(ai.avoid_pitfalls) ?? fallback.avoid_pitfalls,
    buyer_needs_now: nonBlankText(ai.buyer_needs_now) ?? fallback.buyer_needs_now,
    common_objections: objections ?? [],
    next_action_prompt: nonBlankText(ai.next_action_prompt) ?? fallback.next_action_prompt,
    estimated_stage_duration: nonBlankText(ai.estimated_stage_duration),
    success_signals: strArray(ai.success_signals) ?? fallback.success_signals,
    risk_signals: strArray(ai.risk_signals) ?? fallback.risk_signals,
    ai_generated: true,
    generated_by: "routed:buyer_stage_coaching",
  }

  // UPSERT
  const { data: upserted, error: upsertError } = await supabase
    .from("buyer_stage_coaching")
    .upsert(
      {
        brokerage_id: rowScope,
        buyer_stage: buyerStage,
        persona: persona ?? null,
        coaching_headline: content.coaching_headline,
        coaching_body: content.coaching_body,
        suggested_talking_points: content.suggested_talking_points,
        avoid_pitfalls: content.avoid_pitfalls,
        buyer_needs_now: content.buyer_needs_now,
        common_objections: content.common_objections,
        next_action_prompt: content.next_action_prompt,
        estimated_stage_duration: content.estimated_stage_duration,
        success_signals: content.success_signals,
        risk_signals: content.risk_signals,
        ai_generated: true,
        generated_by: content.generated_by,
        // Merged from the retired app/actions/buyer-coaching.ts insert (wave 100): the lookup filters
        // is_active, so the writer stamps it — a regenerated row is the active one.
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "buyer_stage,persona,brokerage_id" }
    )
    .select("*")
    .single()

  // supabase-js RESOLVES refusals (CLAUDE.md §3): an unread `error` here turns a
  // failed cache write into a page that looks cached and silently re-pays the model
  // on the next request.
  if (upsertError) {
    console.error("[buyer-coaching] cache upsert refused", {
      buyerStage,
      persona,
      brokerageId: rowScope,
      error: upsertError.message,
    })
  }

  return (upserted ?? content) as BuyerCoachingContent
}
