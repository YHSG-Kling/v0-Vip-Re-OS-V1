"use server"

import { CREDENTIAL_FOUND } from "@/lib/connections/connection-truth"
import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
// `bestEffort` import REMOVED with the dead try/catch fallback in
// analyzeConversation (see the tombstone at the leads/contacts recency stamp
// below). SURVIVOR for that call: the affected-row count on the update itself.
import { generateAIJSON } from "@/lib/ai/generate"
import { getDefaultCommissionStructure } from "@/lib/brokerage/get-default-commission-structure" // the MODULE, not the barrel (proxy-graph budget, wave 150)
import { SPHERE_MANAGER_ROSTER, contactRosterOrFilter, isLifetimeRelationshipType } from "@/lib/contact-types"
import { resolveLeadVisibilityForSession } from "@/lib/auth/lead-visibility"
import { authorizeForAgent } from "@/lib/auth/require-caller"
import { decideClaimedTenant } from "@/lib/platform/acting-context"

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 155 (lane 155S2) — THE SESSION GATES. Twelve of this module's exports read no session (the tenant came from the
// acted-on row, RLS the only fence) and several paid-model exports read the session only to decide whether to write a
// receipt — then ran anyway without one (`session… ? ledgerSessionAction(…) : ledgered()`). Each export now calls one of
// these FIRST, before any read of the acted-on row and before any provider or model is reached; the acted-on row is then
// read with the session tenant's predicate. Both THROW: that is how every export they guard already reports a refusal.
// @proofSeam scripts/wave155-ungated-deal-guard.ts
// ─────────────────────────────────────────────────────────────────────────────
function requirePredictionTenant(session: { isAuthenticated: boolean; brokerageId: string | null }): string {
  if (!session.isAuthenticated || !session.brokerageId) throw new Error("Unauthorized")
  return session.brokerageId
}
/** The agents.id named is the caller's own, or (tenant roster) an agent of the SESSION's tenant — authorizeForAgent. */
async function requirePredictionAgent(agentId: string) {
  const auth = await authorizeForAgent(agentId)
  if (!auth.ok) throw new Error(auth.error)
  return auth
}

// ─────────────────────────────────────────────────────────────────────────────
// WHOSE INSIGHT IS THIS?
//
// `ai_insights.agent_id` was READ BY CODE AND WRITTEN BY NOBODY (census 1b).
// This file holds ELEVEN inserts into that table and not one of them ever named
// the column — measured live on 2026-08-29: 64 rows, `count(agent_id)` = 0.
//
// The agent dashboard reads it as
//     .or(`agent_id.eq.${agentRow.id},agent_id.is.null`)
//     (app/dashboard/agent/page.tsx:343-346)
// so the feed still rendered — by falling entirely through to the untenanted
// half of that OR. Every agent in a brokerage saw the same desk-wide list, and
// an insight about ONE agent's own contact was indistinguishable from a market
// note addressed to nobody. The `agent_id.eq` branch could never match a row.
//
// The reader's own comment states the product rule this helper implements: an
// insight about a transaction or a market shift belongs to the DESK, so those
// stay unattributed by design. A CONTACT's or a LEAD's insight belongs to the
// person who owns that relationship, and that owner is already recorded on the
// entity row.
//
// CLASS: `ai_insights.agent_id` FKs **agents(id)** (ai_insights_agent_id_fkey,
// verified live), and `contacts.agent_id` / `leads.agent_id` are both that same
// agents class — so this is a straight carry, never a users.id. A users.id here
// would be 23503, and because supabase-js RESOLVES a refusal the ENTIRE insight
// row would be lost, not just the attribution (§3, PGRST/FK trap).
//
// FAILS TO NULL, NOT TO A GUESS: an unreadable or unowned entity yields null,
// which is exactly the desk-wide behavior every row has today. Attribution
// improves; nothing regresses.
// ─────────────────────────────────────────────────────────────────────────────
async function resolveInsightOwnerAgentId(
  supabase: any,
  entityType: "contact" | "lead" | "transaction" | "property",
  entityId: string | null | undefined,
): Promise<string | null> {
  if (!entityId) return null
  // Transactions and properties are desk-level facts — see above.
  if (entityType !== "contact" && entityType !== "lead") return null
  const table = entityType === "contact" ? "contacts" : "leads"
  const { data, error } = await supabase
    .from(table)
    .select("agent_id")
    .eq("id", entityId)
    .maybeSingle()
  if (error) {
    // A REFUSED read is not "this entity has no agent". Say so, and leave the
    // insight desk-wide rather than pinning it to a guess.
    console.error(`[ai-predictions] owner lookup refused on ${table} — insight stays unattributed:`, error.message)
    return null
  }
  return (data as { agent_id?: string | null } | null)?.agent_id ?? null
}

// ============================================
// PREDICTIVE LEAD CONVERSION ENGINE
// ============================================

interface LeadPrediction {
  conversionProbability: number
  confidence: number
  predictedDealSize: number
  predictedTimelineDays: number
  predictedConversionDate: string
  scoreTier: "platinum" | "gold" | "silver" | "bronze"
  conversionBlockers: Array<{
    blocker: string
    severity: "high" | "medium" | "low"
    solution: string
  }>
  optimalStrategy: {
    nextAction: string
    when: string
    approach: string
    channelPreference: string
    talking_points: string[]
  }
  personaInsights: {
    persona: string
    specialConsiderations: string[]
    compassionateApproach: string
    resources: string[]
  }
  predictedBehavior: {
    likelyToRequestShowing: boolean
    optimalShowingDay: string
    propertiesToShow: number
    decisionMakingStyle: string
    negotiationStyle: string
  }
  riskFactors: Array<{
    risk: string
    mitigation: string
  }>
}

// ─────────────────────────────────────────────────────────────────────────────
// DELIBERATELY NOT WIRED — READ THIS BEFORE GIVING IT A CALLER.
//
// (1) IT WOULD BE THE THIRD LEAD SCORER. Two already exist and one is canonical:
//       lib/services/lead-management.service.ts:calculateLeadScore  — writes
//         contacts.lead_score + lead_scores + lead_engagement_scores; every other
//         scoring path in the repo has already been re-pointed at it (see the
//         keep-one notes in app/actions/ai-auto-response.ts and
//         app/actions/ai-lead-nurturing.ts:133).
//       app/actions/ai-lead-scoring.ts:scoreLeadWithAI — the agent-triggered
//         override, WIRED at app/crm/page.tsx:1201.
//     This one is a third independent model of the same subject with its own
//     storage. It is not a second writer of contacts.lead_score — it writes
//     predictive_lead_scores, a different table — but standing it up as a rival
//     verdict on "will this lead convert" is the collision the owner named.
//
// (2) THE WRITE HAS NEVER SUCCEEDED, ONCE, EVER. predictive_lead_scores.brokerage_id
//     is NOT NULL and the row was inserted without it, inside a try/catch that only
//     logs — and supabase-js RESOLVES a refused write, so even the catch never fired.
//     predictive_lead_scores holds 0 rows on the live database. Every reader hanging
//     off it (getPredictiveLeadScore, getTopConversionCandidates,
//     refreshStalePredictions, and the prompt at line ~515) has therefore always
//     returned nothing while looking like a working query. brokerage_id is now
//     supplied and the refusal is surfaced.
//
// (3) RLS EXCLUDES THE AGENT ANYWAY. predictive_lead_scores_insert and _select both
//     require is_lead_visible_role(), which is broker / broker_owner / admin /
//     superadmin only. Under the anon key an AGENT can neither write nor read this
//     table, so a wiring onto any agent-facing surface would be refused at the
//     database even with the columns correct.
//
// (4) IDENTITY CLASS. predictive_lead_scores.lead_id FKs leads(id), but this
//     function's own fallback resolves the id against `contacts` when it misses in
//     `leads` — so a contacts.id reached a leads FK. That is now refused explicitly
//     rather than being written and rejected silently.
//
// Its defects are fixed so the next pass inherits a correct function, not a trap.
// ─────────────────────────────────────────────────────────────────────────────
export async function predictLeadConversion(leadId: string): Promise<LeadPrediction | { error: string }> {
  const supabase = await createClient()

  // Tenant anchor for the two prediction writes below. Both tables carry
  // brokerage_id and both RLS policies test it.
  const { data: { user: predictionCaller } } = await supabase.auth.getUser()
  if (!predictionCaller) return { error: "Unauthorized" }
  const { data: callerRow, error: callerError } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", predictionCaller.id)
    .maybeSingle()
  if (callerError) return { error: `Caller lookup failed: ${callerError.message}` }
  const callerBrokerageId = callerRow?.brokerage_id as string | undefined
  if (!callerBrokerageId) return { error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: callerBrokerageId, action: "prediction.lead_conversion.generate", actor: { type: "user", userId: predictionCaller.id }, subject: { type: "lead", id: leadId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<LeadPrediction | { error: string }> => {

  // Try to gather lead data - handle tables that may not exist
  let lead: unknown = null
  let leadIntelligence: unknown = null
  let behavioralData: unknown[] = []
  let engagementScores: unknown = null
  let propertyOwnership: unknown[] = []
  let peopleData: unknown = null
  let motivatedSellerSignals: unknown[] = []
  let chatSessions: unknown[] = []

  // Get base lead data - try leads table first, then contacts
  const { data: leadData, error: leadError } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .maybeSingle()

  // Whether the id is LEADS-class decides where the prediction may be stored:
  // predictive_lead_scores.lead_id FKs leads(id) and nothing else.
  const isLeadsClassId = !!leadData

  if (leadData) {
    lead = leadData
  } else {
    // Fallback to contacts table
    const { data: contactData } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", leadId)
      .maybeSingle()
    
    if (contactData) {
      lead = {
        ...contactData,
        lead_source: (contactData as Record<string, unknown>).source || "unknown",
        last_contact_date: (contactData as Record<string, unknown>).last_contact_date || (contactData as Record<string, unknown>).updated_at
      }
    }
  }

  if (!lead) {
    return { error: "Lead not found" }
  }

  const leadRecord = lead as Record<string, unknown>

  // Try to get intelligence data
  try {
    const { data } = await supabase
      .from("lead_intelligence")
      .select("*")
      .eq("lead_id", leadId)
      .maybeSingle()
    leadIntelligence = data
  } catch (e) { /* Table may not exist */ }

  // Try to get behavioral data
  try {
    const { data } = await supabase
      .from("lead_behavioral_data")
      .select("*")
      .eq("lead_id", leadId)
    behavioralData = data || []
  } catch (e) { /* Table may not exist */ }

  // Try to get engagement scores
  try {
    const { data } = await supabase
      .from("lead_engagement_scores")
      .select("*")
      .eq("lead_id", leadId)
      .order("calculated_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    engagementScores = data
  } catch (e) { /* Table may not exist */ }

  // Try to get property ownership
  try {
    const { data } = await supabase
      .from("lead_property_ownership")
      .select("*")
      .eq("lead_id", leadId)
    propertyOwnership = data || []
  } catch (e) { /* Table may not exist */ }

  // Try to get people data
  try {
    const { data } = await supabase
      .from("lead_people_data")
      .select("*")
      .eq("lead_id", leadId)
      .maybeSingle()
    peopleData = data
  } catch (e) { /* Table may not exist */ }

  // Try to get motivated seller signals
  try {
    // motivated_seller_signals is the canonical signal table (the lead_-prefixed
    // name never existed as a written table — pure name drift, repointed).
    //
    // BOTH ENTITY COLUMNS as of 2026-08-21. Owner ruling: "motivated sellers
    // source is for leads and contacts", and m517 added the `contact_id` column
    // that lets a contact's signals be filed honestly. `leadId` here is an id
    // whose table this function does not know, so reading only `lead_id` would
    // silently return an empty set for every contact and the prediction prompt
    // would be built as though nothing about the property said anything.
    const [{ data: byLead }, { data: byContact }] = await Promise.all([
      supabase.from("motivated_seller_signals").select("*").eq("lead_id", leadId),
      supabase.from("motivated_seller_signals").select("*").eq("contact_id", leadId),
    ])
    motivatedSellerSignals = [...(byLead || []), ...(byContact || [])]
  } catch (e) { /* Table may not exist */ }

  // Calculate days since first contact
  const daysSinceFirstContact = (lead as any).created_at
    ? Math.floor((Date.now() - new Date((lead as any).created_at).getTime()) / (1000 * 60 * 60 * 24))
    : 0

  // Count email opens from behavioral data
  const emailOpens = behavioralData.filter((b: any) => b.event_type === "email_open").length

  // Build the AI prompt
  const prompt = `You are an advanced real estate AI that predicts lead conversion probability.

Lead Profile:
- Name: ${(leadRecord.first_name as string | null) || "Unknown"} ${(leadRecord.last_name as string | null) || ""}
- Source: ${(leadRecord.lead_source as string | null) || (leadRecord.source as string | null) || "Unknown"}
- Days Since First Contact: ${daysSinceFirstContact}
- Last Contact: ${(leadRecord.last_contact_date as string | null) || "Never"}
- Email: ${(leadRecord.email as string | null) || "Not provided"}
- Phone: ${(leadRecord.phone as string | null) || "Not provided"}

Behavioral Signals:
- Email Opens: ${emailOpens}
- Property Views: not collected for pre-conversion records (property search is a contact capability)
- Engagement Score: ${(engagementScores as Record<string, unknown> | null)?.overall_score as number || 0}/100

Intelligence:
- Buyer/Seller Type: ${(leadIntelligence as Record<string, unknown> | null)?.buyer_seller_type as string || "Unknown"}
- Price Range: ${(leadIntelligence as Record<string, unknown> | null)?.price_range as string || "Unknown"}
- Timeline: ${(leadIntelligence as Record<string, unknown> | null)?.timeline as string || "Unknown"}
- Motivation Score: ${(leadIntelligence as Record<string, unknown> | null)?.motivation_score as number || 0}/100
- Qualification Score: ${(leadIntelligence as Record<string, unknown> | null)?.qualification_score as number || 0}/100

Financial Indicators:
- Property Ownership: ${(propertyOwnership as Record<string, unknown>[]).length} properties
- Estimated Income: $${((peopleData as Record<string, unknown> | null)?.financial_indicators as Record<string, unknown> | null)?.estimated_income as number || 0}
- Motivated Seller Signals: ${(motivatedSellerSignals as Record<string, unknown>[]).length}

Based on ALL this data, predict:

1. **Conversion Probability** (0-100%): How likely are they to close a deal?
2. **Predicted Deal Size** ($): Expected transaction value
3. **Predicted Timeline**: Days until conversion
4. **Conversion Blockers**: What's preventing them from moving forward?
5. **Optimal Strategy**: Exactly what to do next to maximize conversion

Respond with JSON only:
{
  "conversionProbability": 75,
  "confidence": 0.92,
  "predictedDealSize": 450000,
  "predictedTimelineDays": 45,
  "predictedConversionDate": "2026-03-15",
  "scoreTier": "platinum",
  "conversionBlockers": [
    {"blocker": "Not pre-approved", "severity": "high", "solution": "Connect with preferred lender immediately"}
  ],
  "optimalStrategy": {
    "nextAction": "Schedule pre-approval consultation",
    "when": "Within 48 hours",
    "approach": "Emphasize buying power knowledge",
    "channelPreference": "phone",
    "talking_points": ["Current market conditions", "Rate environment", "Inventory levels"]
  },
  "personaInsights": {
    "persona": "first_time_buyer",
    "specialConsiderations": ["Education needed", "Budget conscious"],
    "compassionateApproach": "We understand this is a big decision.",
    "resources": ["First-time buyer guide", "Loan calculator"]
  },
  "predictedBehavior": {
    "likelyToRequestShowing": true,
    "optimalShowingDay": "Saturday",
    "propertiesToShow": 4,
    "decisionMakingStyle": "analytical",
    "negotiationStyle": "collaborative"
  },
  "riskFactors": [
    {"risk": "May be shopping multiple agents", "mitigation": "Demonstrate unique value"}
  ]
}`

  try {
    const result = await generateAIJSON<LeadPrediction>(prompt)
    
    if (!result.data) {
      return { error: result.error || "Prediction failed" }
    }

    const prediction = result.data

    // Save prediction to ai_predictions table. brokerage_id was omitted, which
    // made the row invisible to has_brokerage_access() in every scoped reader.
    const { error: predictionInsertError } = await supabase.from("ai_predictions").insert({
      brokerage_id: callerBrokerageId,
      prediction_type: "lead_conversion",
      entity_type: isLeadsClassId ? "lead" : "contact",
      entity_id: leadId,
      prediction_value: prediction,
      confidence_score: (prediction as any).confidence,
      prediction_factors: extractFactors(leadIntelligence, engagementScores) as any,
      model_version: "v1.0",
    })
    if (predictionInsertError) {
      console.error("[ai-predictions] ai_predictions insert refused:", predictionInsertError.message)
    }

    // Save/update predictive lead score. predictive_lead_scores.lead_id FKs
    // leads(id): a contacts.id here is a foreign-key violation, not a fallback.
    if (!isLeadsClassId) {
      console.warn(
        "[ai-predictions] predictive_lead_scores skipped — id is contacts-class and lead_id FKs leads(id)",
      )
    } else {
      const { error: scoreError } = await supabase.from("predictive_lead_scores").upsert(
        {
          lead_id: leadId,
          brokerage_id: callerBrokerageId, // NOT NULL, and both halves of the RLS policy
          conversion_probability: prediction.conversionProbability,
          predicted_conversion_date: prediction.predictedConversionDate,
          predicted_deal_size: prediction.predictedDealSize,
          predicted_timeline_days: prediction.predictedTimelineDays,
          overall_ai_score: prediction.conversionProbability,
          score_tier: prediction.scoreTier,
          recommended_actions: prediction.optimalStrategy,
          optimal_contact_time: calculateOptimalContactTime(behavioralData),
          best_communication_channel: prediction.optimalStrategy.channelPreference,
          personalized_approach: prediction.optimalStrategy.approach,
          model_version: "v1.0",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "lead_id" }, // predictive_lead_scores_lead_id_key
      )
      if (scoreError) {
        console.error("[ai-predictions] predictive_lead_scores upsert refused:", scoreError.message)
      }
    }

    return prediction
  } catch (error) {
    console.error("[v0] AI prediction failed:", error)
    return { error: "Prediction unavailable" }
  }
  }).then((r) => ("success" in r ? { error: r.error ?? "Not run" } : r))
}

/**
 * NOTE — the `interactions` parameter and its `active_property_viewing` factor
 * were REMOVED (wave 18): pre-conversion records have no IDX property-interaction lane at all: property search is a contacts capability (owner ruling, wave 18), the only table that carried it is keyed on the pre-conversion id with no contacts column, and its writer was removed because it was filing a contacts id in that column. So this signal is not 'zero' — it is NOT COLLECTED, and printing a zero would read as a fact about the person.
 * A factor that can never fire is not a conservative default, it is a silently
 * missing input to a score somebody reads as complete.
 */
/**
 * PARAMETER REMOVED (orphan burn-down, lane BC, 2026-08-26): `lead` was accepted
 * and never read — an INERT PARAMETER, the census's category 4. It is the
 * leftover of the wave-18 removal recorded in the note directly above: the
 * `interactions` argument and its `active_property_viewing` factor were the only
 * things on this function that consulted the pre-conversion record, and when
 * they went the record kept being handed in with nothing left to read it.
 *
 * DELETED RATHER THAN WIRED, deliberately. §1.2 says build the missing half when
 * the capability is wanted — but the missing half here would be a NEW scoring
 * factor, and what weight a lead-side signal carries in prediction_factors is a
 * product ruling nobody has made. Inventing one to retire a census line would
 * change a score somebody reads as complete, which is the very defect the note
 * above records. So the signature now says what the body does: this reads the
 * intelligence and engagement records and nothing else. The caller at :319 drops
 * the argument; `lead` is still in scope there and is used for everything else
 * that row feeds — daysSinceFirstContact still reads lead.created_at at :222.
 */
function extractFactors(
  intelligence: unknown,
  engagement: unknown,
): Record<string, unknown>[] {
  const factors: Record<string, unknown>[] = []
  const engagementRecord = engagement as Record<string, unknown> | null
  const intelligenceRecord = intelligence as Record<string, unknown> | null

  if ((engagementRecord?.overall_score as number) > 70) {
    factors.push({
      factor: "high_engagement",
      weight: 0.3,
      value: engagementRecord?.overall_score,
    })
  }


  if ((intelligenceRecord?.timeline as string) === "immediate") {
    factors.push({ factor: "urgent_timeline", weight: 0.15, value: 1 })
  }

  if ((intelligenceRecord?.motivation_score as number) > 70) {
    factors.push({
      factor: "high_motivation",
      weight: 0.2,
      value: intelligenceRecord?.motivation_score,
    })
  }

  return factors
}

function calculateOptimalContactTime(behavioralData: unknown[]): string {
  // Analyze past engagement patterns
  const hourCounts: Record<number, number> = {};

  (behavioralData || []).forEach((e: unknown) => {
    const record = e as Record<string, unknown> | null
    if (record?.occurred_at) {
      const hour = new Date(record.occurred_at as string).getHours()
      hourCounts[hour] = (hourCounts[hour] || 0) + 1
    }
  })

  const bestHour =
    (Object.entries(hourCounts) as Array<[string, number]>).sort((a, b) => b[1] - a[1])[0]?.[0] || "14" // Default to 2pm

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(parseInt(bestHour), 0, 0, 0)

  return tomorrow.toISOString()
}

// ============================================
// GET LEAD PREDICTION HISTORY
// ============================================

// WIRED (orphan doctrine §1.2, this lane). This was an orphan reader with no
// UI caller — but not an empty one: ai_predictions carries live, wired writers
// for entity_type lead/contact (detectClientChurn, analyzeConversation,
// aiPropertyMatchGenius, massGenerateCMAs, findHiddenOpportunities,
// mineSphereOfInfluence, findMarketArbitrage — all reached from real pages,
// verified by grep), so the missing half was admission, not data. §5: leads
// belong to the brokerage and agents never see leads — this now goes through
// resolveLeadVisibilityForSession (lib/auth/lead-visibility.ts), THE single
// answer to "may this actor reach leads" (LEAD_DESK_USER_TYPES + platform
// staff), rather than the brokerage-only check this carried before, which
// admitted every seat in the tenant, agents included — the identical IDOR
// shape the tenant fix below closes on the OTHER axis. Wired to the lead-desk
// "Lead Intelligence" panel (app/components/intelligence/LeadIntelligencePanel.tsx,
// mounted only inside app/leads/page.tsx's `isAdminOrBroker` block).
export async function getLeadPredictions(leadId: string) {
  const supabase = await createClient()

  // LEAD-DESK GATE, then TENANT. resolveLeadVisibilityForSession resolves the
  // session itself (never a parameter — CLAUDE.md §4) and answers admission
  // AND scope together; a caller who is not on the lead desk (an agent, a
  // contact, an unresolved actor) gets `allowed:false` and reads nothing.
  //
  // Why a brokerage predicate is STILL needed below, even with RLS on and the
  // gate passed: `ai_predictions_select` is
  //   is_platform_admin() OR (brokerage_id IS NULL) OR has_brokerage_access(brokerage_id)
  // — the migration-029 escape. An untenanted prediction therefore matches for
  // EVERY caller of every brokerage, so the read still had no tenant boundary
  // of its own; the only thing between one tenant's deal-close call and
  // another's was a uuid.
  const visibility = await resolveLeadVisibilityForSession(supabase)
  if (!visibility.allowed) return []
  // Platform-staff scope carries no single brokerage (§4: "platform sees all
  // tenants") — this reader has no cross-tenant surface to serve that from, so
  // it refuses rather than guessing which tenant's predictions to widen into.
  const readerBrokerageId = visibility.scope.kind === "platform" ? null : visibility.scope.brokerageId
  if (!readerBrokerageId) return []

  const { data, error } = await supabase
    .from("ai_predictions")
    .select("*")
    // ANDed, deliberately its own link: a brokerage term inside a PostgREST
    // `.or()` would WIDEN, which is this fix inverted. `.eq` also excludes NULL,
    // so the escape's untenanted rows are out.
    .eq("brokerage_id", readerBrokerageId)
    .eq("entity_id", leadId)
    // predictLeadConversion accepts a leads.id OR a contacts.id and stamps
    // entity_type accordingly, so filtering on "lead" alone would hide half of
    // what it writes. entity_id is a uuid — no cross-class collision to worry about.
    // The widening stands; it now widens WITHIN a tenant.
    .in("entity_type", ["lead", "contact"])
    .order("created_at", { ascending: false })
    .limit(10)

  if (error) {
    console.error("[v0] Error fetching lead predictions:", error)
    return []
  }

  return data || []
}

// ============================================
// (REMOVED) GET PREDICTIVE LEAD SCORE
// ============================================
//
// DELETED (orphan doctrine §1.3, this lane) — the functionality already lives
// elsewhere, on tables with real writers, and predictive_lead_scores never
// will. This reader's ONLY writer is predictLeadConversion (line ~145 above),
// which stays DELIBERATELY, PERMANENTLY unwired per the owner's "no third lead
// scorer" ruling — that function's own header names the collision explicitly:
// standing it up would be "a third independent model of the same subject", a
// rival verdict on "will this lead convert" against the two scorers that
// already own that question. predictive_lead_scores therefore holds, and will
// keep holding, ZERO rows on the live database — this function could only
// ever return null. Its own comment already said as much ("wiring this before
// its writer would ship a card that is empty by construction"); the doctrine's
// answer to a permanently-empty reader is not "wire it anyway", it is "delete,
// naming where the capability actually lives" — and every field this read
// exposed has a live home:
//
//   conversion_probability / predicted_conversion_date
//     → contacts.ai_conversion_probability / .ai_predicted_close_date, written
//       by app/actions/ai-lead-nurturing.ts:aiPredictConversion — the ONE
//       conversion forecast an agent can reach (its own comment at
//       app/crm/components/os/conversion-forecast-panel.tsx:1 names exactly
//       this rejection: predictive_lead_scores' RLS admits broker/admin only,
//       so a card fed from it would be empty on every agent screen).
//   overall_ai_score / score_tier
//     → lead_scores.score / contacts.lead_temperature, written by the
//       CANONICAL scorer lib/services/lead-management.service.ts:
//       calculateLeadScore (read back through app/actions/ai-auto-response.ts:
//       getLeadScore) — see lib/lead-scoring/LAYERING.md rule 4: "do not
//       create a fifth top-level scorer".
//   recommended_actions / personalized_approach
//     → app/actions/ai-lead-scoring.ts:scoreLeadWithAI's nextBestAction /
//       priorities / reasoning (Layer 2, LAYERING.md) — persona, timeline
//       bucket and risk-of-loss already live here too (buyerPersona,
//       predictedTimeline, riskOfLoss), so persona/timeline/risk are not a
//       gap either.
//   best_communication_channel / optimal_contact_time
//     → contacts.preferred_channel / .preferred_contact_time — a LIVE, heavily
//       written and read field (lib/ai-isa/*, lib/compliance/
//       contact-channel-gate.ts), not a stub. This read would have been a
//       SECOND, always-empty spelling of a field that already answers the
//       question.
//
// predicted_deal_size had no exact live twin — the one field genuinely unique
// to this table — but it can never surface either while its sole writer stays
// unwired, and inventing a NEW deal-size predictor to retire this comment
// would be exactly the "third scorer" collision the owner ruled against.
// Unresolved, recorded rather than guessed: if the brokerage ever wants a
// deal-size forecast, it is a factor on an EXISTING layer (LEAD-DESK-visible,
// LEAD_DESK_USER_TYPES-gated), never a new table with its own writer.
//
// getLeadPredictions (below) is NOT deleted alongside this — unlike
// predictive_lead_scores, ai_predictions has real, wired, LIVE writers for
// entity_type lead/contact (detectClientChurn, analyzeConversation,
// aiPropertyMatchGenius, massGenerateCMAs, findHiddenOpportunities,
// mineSphereOfInfluence, findMarketArbitrage — all reachable from real UI
// callers, verified by grep), so it is a genuine prediction-history reader
// with something to read, not a reader of a permanently-empty table. It is
// wired below to a LEAD_DESK_USER_TYPES-gated surface instead.
//
// ============================================
// BATCH PREDICT FOR MULTIPLE LEADS
// ============================================

// UNWIRED BY CONSEQUENCE: a fan-out over predictLeadConversion, so it inherits that
// function's verdict verbatim. It is one AI call per lead with no concurrency cap;
// whoever wires it should bound it.
export async function batchPredictLeadConversions(leadIds: string[]) {
  const results = await Promise.allSettled(
    leadIds.map((id) => predictLeadConversion(id))
  )

  return results.map((result, index) => ({
    leadId: leadIds[index],
    prediction: result.status === "fulfilled" ? result.value : { error: "Failed" },
  }))
}

// ============================================
// GET TOP CONVERSION CANDIDATES
// ============================================

export async function getTopConversionCandidates(limit = 10) {
  const supabase = await createClient()

  // WAVE 155 (lane 155S2): the sibling's gate (getLeadPredictions above) — Leads belong to the brokerage (CLAUDE.md §5),
  // so the lead desk only, and only its own tenant's scores. This read had no session check and no tenant predicate.
  const visibility = await resolveLeadVisibilityForSession(supabase)
  if (!visibility.allowed) return []
  const readerBrokerageId = visibility.scope.kind === "platform" ? null : visibility.scope.brokerageId
  if (!readerBrokerageId) return []

  const { data, error } = await supabase
    .from("predictive_lead_scores")
    // predictive_lead_scores has ONE foreign key besides the tenant (lead_id -> leads); the former `contacts(*)` embed had no
    // path (PGRST200) and PostgREST refuses the whole read, so this answered [] for everyone. Nothing reads `.contacts`.
    .select("*, leads(*)")
    .eq("brokerage_id", readerBrokerageId)
    .order("conversion_probability", { ascending: false })
    .limit(limit)

  if (error) {
    console.error("[v0] Error fetching top candidates:", error)
    return []
  }

  return data || []
}

// ============================================
// REFRESH STALE PREDICTIONS
// ============================================

export async function refreshStalePredictions(olderThanDays = 7) {
  const supabase = await createClient()

  // WAVE 155 (lane 155S2): the same lead-desk + tenant gate — this fan-out of paid predictions read every tenant's stale
  // scores RLS admitted, with no session check of its own.
  const visibility = await resolveLeadVisibilityForSession(supabase)
  // A refusal THROWS: the one caller (app/dashboard/admin/data-health/page.tsx) prints "Refreshed N" for any value, so a
  // returned zero would read as "checked, nothing stale" (CLAUDE.md §4 fail closed); its catch says the refresh failed.
  if (!visibility.allowed) throw new Error("Not authorized for the lead desk")
  const readerBrokerageId = visibility.scope.kind === "platform" ? null : visibility.scope.brokerageId
  if (!readerBrokerageId) throw new Error("No single brokerage to refresh")

  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  const { data: staleScores, error } = await supabase
    .from("predictive_lead_scores")
    .select("lead_id")
    .eq("brokerage_id", readerBrokerageId)
    .lt("updated_at", cutoffDate.toISOString())
    .limit(50)

  if (error || !staleScores?.length) {
    return { refreshed: 0 }
  }

  const leadIds = staleScores.map((s) => s.lead_id)
  await batchPredictLeadConversions(leadIds)

  return { refreshed: leadIds.length }
}

// ============================================
// AI AUTO-PILOT MODE FOR LEAD NURTURING
// ============================================

export async function enableAIPilot(data: {
  agentId: string
  leadId: string
  autopilotLevel: "conservative" | "moderate" | "aggressive"
}) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  // WAVE 155 (lane 155S2): no session, no plan — and no model call (the branch below used to run unrecorded and ungated).
  if (!session.isAuthenticated || !session.brokerageId || !session.userId) return { success: false, error: "Unauthorized" }
  const sessionBrokerageId = session.brokerageId
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // Check agent authorization — CROSSED VIA agents.user_id (CLAUDE.md §3: agents.id and users.id are DISJOINT).
  // This compared `user.id` (a users.id) with `data.agentId`, then wrote `data.agentId` into ai_autopilot_plans.agent_id,
  // which references AGENTS (scripts/schema-fk-map.ts). The one caller (buyer-overview-client.tsx) passes the session's
  // users.id, so the comparison passed and the insert was refused by the FK (23503) — every enable failed; a caller passing
  // an agents.id was refused outright. The caller may name itself by EITHER id; the plan is filed under the agents.id.
  if (data.agentId !== session.userId && data.agentId !== session.agentId) {
    return { success: false, error: "Unauthorized" }
  }
  let pilotAgentId: string | null = session.agentId ?? null
  if (!pilotAgentId) {
    const { data: ownAgent, error: ownAgentError } = await supabase.from("agents").select("id").eq("user_id", session.userId).maybeSingle()
    if (ownAgentError) return { success: false, error: "Could not resolve your agent record" }
    pilotAgentId = (ownAgent as { id?: string } | null)?.id ?? null
  }
  if (!pilotAgentId) return { success: false, error: "No agent profile for this user yet — finish account setup." }

  // Gather comprehensive lead data. The error is destructured because this row is
  // now the TENANT ANCHOR for the plan written below, and supabase-js RESOLVES a
  // refused read — a refusal and "no such lead" arrive identically if only `data`
  // is read, and descending to `contacts` on a refusal asks a second table a
  // question the first one was not allowed to answer.
  const { data: lead, error: leadLookupError } = await supabase
    .from("leads")
    .select("*")
    .eq("id", data.leadId)
    .maybeSingle()
  if (leadLookupError) {
    console.error("[ai-predictions] enableAIPilot: leads lookup refused:", leadLookupError.message)
  }

  // TENANT ANCHOR — resolved ONCE, from the RECORD this plan is filed against.
  // `data.leadId` may be a leads.id OR a contacts.id — DISJOINT spaces — so each
  // table is asked IN TURN; neither id is ever substituted for the other and
  // `data.agentId` (a users.id, checked against the session above) is never read
  // as a tenant. leads.brokerage_id is NOT NULL, contacts.brokerage_id nullable.
  //
  // ai_autopilot_plans does NOT carry the migration-029 escape. Its SELECT policy
  // is `is_platform_admin() OR has_brokerage_access(brokerage_id) OR (is_agent_role()
  // AND agent_id = current_user_agent_id())`, and has_brokerage_access guards
  // `target_brokerage_id IS NOT NULL` — so on an untenanted row the BROKERAGE LANE
  // IS DEAD and the plan is visible only to the one writing agent. This row does
  // not leak; unstamped it VANISHES from the broker's surface. (Platform admin
  // still sees it — `is_platform_admin()` is the first disjunct and never reads
  // brokerage_id. Measured live, in a rolled-back transaction: broker of the
  // OWNING brokerage 0, platform admin 1, stamped row 1.)
  //
  // A BEFORE INSERT trigger, `ai_autopilot_plans_set_brokerage`, back-fills the
  // tenant from lead_id → contact_id → agent_id when brokerage_id is NULL. It
  // fires only IF NEW.brokerage_id IS NULL, so this stamp always wins, and it is
  // SECURITY INVOKER, so it yields NULL rather than refusing whenever the caller
  // cannot read the anchor row. Resolving in the application is what makes the
  // tenant a decision this code made rather than one it happened to inherit.
  let autopilotBrokerageId: string | null = null
  // The branch decision is CARRIED to the insert below: data.leadId proved to be
  // EITHER a leads.id or a contacts.id (disjoint spaces) — exactly one of these
  // is set, and it decides which FK column the plan row is filed under.
  let planLeadId: string | null = null
  let planContactId: string | null = null
  if (lead) {
    autopilotBrokerageId = (lead.brokerage_id as string | null) ?? null
    planLeadId = data.leadId
  } else {
    // Fallback to contacts table
    const { data: contact, error: contactLookupError } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", data.leadId)
      .maybeSingle()
    if (contactLookupError) {
      console.error("[ai-predictions] enableAIPilot: contacts lookup refused:", contactLookupError.message)
    }
    if (!contact) {
      return { success: false, error: "Lead not found" }
    }
    autopilotBrokerageId = (contact.brokerage_id as string | null) ?? null
    planContactId = data.leadId
  }
  // WAVE 155 (lane 155S2): the record's tenant must be the SESSION's (decideClaimedTenant — never a hand comparison), and
  // this runs BEFORE the model is reached. Another tenant's lead / contact reads as not found.
  // An UNTENANTED record is refused here too (it was refused only after the model had already been paid for, below).
  if (!autopilotBrokerageId || !decideClaimedTenant({ actingBrokerageId: sessionBrokerageId, claimedBrokerageId: autopilotBrokerageId }).ok) {
    return { success: false, error: "Lead not found" }
  }

  // Get additional intelligence data
  const { data: leadIntelligence } = await supabase
    .from("lead_intelligence")
    .select("*")
    .eq("lead_id", data.leadId)
    .maybeSingle()

  const { data: behavioralData } = await supabase
    .from("lead_behavioral_data")
    .select("*")
    .eq("lead_id", data.leadId)

  const { data: persona } = await supabase
    .from("client_detailed_personas")
    .select("*")
    .eq("contact_id", data.leadId)
    .maybeSingle()

  const { data: predictionScore } = await supabase
    .from("predictive_lead_scores")
    .select("*")
    .eq("lead_id", data.leadId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  // Generate AI nurture plan using Vercel AI Gateway
  const prompt = `You are an AI agent assistant. Create a complete auto-pilot nurture plan:

Lead: ${lead?.first_name || "Unknown"} ${lead?.last_name || "Contact"}
Persona: ${persona?.primary_persona || "general"}
Engagement Score: ${behavioralData?.length || 0} interactions
Predicted Conversion: ${predictionScore?.conversion_probability || 50}%
Timeline: ${leadIntelligence?.timeline || "unknown"}

Auto-Pilot Level: ${data.autopilotLevel}
- Conservative: Monthly check-ins, educational content only
- Moderate: Bi-weekly check-ins, property recommendations
- Aggressive: Weekly contact, proactive showing scheduling

Create a 90-day nurture plan with:
1. Email cadence (all must be compliance-approved templates)
2. Property recommendation frequency
3. Check-in schedule
4. Content themes (them-first focused)
5. Trigger-based actions (e.g., if they view property, send similar listings immediately)
6. Escalation points (when to hand back to agent)

CRITICAL: All communications must:
- Use them-first language
- Be compassionate to their persona (military, divorce, probate, etc.)
- Respect cold lead rules (email/print only if applicable)
- Use approved content only

Respond with JSON matching this structure:
{
  "duration_days": 90,
  "touchpoints": [
    {
      "day": 1,
      "action": "send_email",
      "template": "them_first_welcome",
      "subject": "Your Home Search Journey",
      "personalization": {},
      "channel": "email"
    }
  ],
  "triggers": [
    {
      "event": "property_viewed",
      "action": "send_similar_properties_within_1_hour"
    }
  ],
  "escalationCriteria": [
    "Conversion probability reaches 80%",
    "Lead requests showing"
  ],
  "compassionateNotes": {}
}`

  try {
    const { data: aiResponse } = await generateAIJSON(prompt)

    if (!aiResponse) {
      return { success: false, error: "Failed to generate nurture plan" }
    }

    // Calculate next action date (first touchpoint)
    const firstTouchpoint = aiResponse.touchpoints?.[0]
    const nextActionDate = new Date()
    if (firstTouchpoint?.day) {
      nextActionDate.setDate(nextActionDate.getDate() + firstTouchpoint.day)
    }

    // Save auto-pilot plan to database.
    if (!autopilotBrokerageId) {
      // No tenant resolves, so the brokerage lane of the policy cannot be
      // revived for this row and the plan would be readable by the writing agent
      // alone. Writing nothing and naming the reason is the honest answer to
      // "whose lead is this?" — the same call wave 20 made for ai_insights.
      console.error(
        `[ai-predictions] enableAIPilot: no brokerage resolves for ${data.leadId} in leads or contacts — autopilot plan NOT written rather than written invisible to the broker`,
      )
      return { success: false, error: "Failed to save nurture plan" }
    }

    // Stamp the FK column the anchor lookup above actually PROVED. This insert
    // used to write `lead_id: data.leadId` unconditionally, so on the contacts
    // branch a contacts.id went into the leads(id) FK — 23503, the whole row
    // refused — and every contact-keyed enable returned "Failed to save nurture
    // plan". Which means the AI-ISA badge/button on the buyer overview
    // (app/crm/contacts/[contactId]/buyer-overview-client.tsx, activePlan match
    // `p.contact_id === buyerId || p.lead_id === buyerId`) has NEVER worked in
    // either direction: the contact_id arm had no writer, and the lead_id arm
    // never held a contacts.id because the FK refused the row before it existed.
    // Stamping contact_id here is what makes that match reachable.
    const { data: savedPlan, error: saveError } = await supabase
      .from("ai_autopilot_plans")
      .insert({
        brokerage_id: autopilotBrokerageId,
        lead_id: planLeadId,
        contact_id: planContactId,
        agent_id: pilotAgentId,
        autopilot_level: data.autopilotLevel,
        nurture_plan: aiResponse,
        is_active: true,
        started_at: new Date().toISOString(),
        next_action_at: nextActionDate.toISOString(),
        total_touchpoints: aiResponse.touchpoints?.length || 0,
      })
      .select()
      .single()

    if (saveError) {
      console.error("[v0] Error saving autopilot plan:", saveError)
      return { success: false, error: "Failed to save nurture plan" }
    }

    return {
      success: true,
      plan: aiResponse,
      planId: savedPlan.id,
      message: `AI Auto-Pilot enabled! I'll nurture ${lead?.first_name || "this lead"} with them-first communication and alert you when they're ready.`,
    }
  } catch (error) {
    console.error("[v0] Error in enableAIPilot:", error)
    return { success: false, error: "Failed to generate auto-pilot plan" }
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.autopilot_plan.create", actor: { type: "user", userId: session.userId }, subject: { type: "lead", id: data.leadId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { level: data.autopilotLevel } }, ledgered).then((r) => ("plan" in r ? r : { success: false as const, error: r.error ?? "Not run" })) : ledgered()
}

// Get active auto-pilot plans for an agent
export async function getActiveAutoPilotPlans(agentId: string) {
  const supabase = await createClient()

  // WAVE 155 (lane 155S2): the session gate, and the §3 cross. The one caller (buyer-overview-client.tsx) passes the
  // session's USERS id, and this filtered ai_autopilot_plans.agent_id (an AGENTS column) by it — always empty. The caller
  // may name itself by either id; the plans read are its own agents row's, inside the session's tenant. Anyone else → [].
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  if (!session.isAuthenticated || !session.brokerageId || !session.userId) return []
  if (agentId !== session.userId && agentId !== session.agentId) return []
  let planAgentId: string | null = session.agentId ?? null
  if (!planAgentId) {
    const { data: ownAgent, error: ownAgentError } = await supabase.from("agents").select("id").eq("user_id", session.userId).maybeSingle()
    if (ownAgentError) return []
    planAgentId = (ownAgent as { id?: string } | null)?.id ?? null
  }
  if (!planAgentId) return []

  const { data, error } = await supabase
    .from("ai_autopilot_plans")
    .select("*, leads(*), contacts(*)")
    .eq("agent_id", planAgentId)
    .eq("brokerage_id", session.brokerageId)
    .eq("is_active", true)
    .order("next_action_at", { ascending: true })

  if (error) {
    console.error("[v0] Error fetching autopilot plans:", error)
    return []
  }

  return data || []
}

// Pause/resume auto-pilot for a lead
export async function toggleAutoPilot(planId: string, pause: boolean) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  // WAVE 155 (lane 155S2): this had NO gate at all — any caller paused / resumed any plan by id (RLS the only fence), and
  // a zero-row update reported success. Session tenant first; the update carries the tenant predicate and counts rows.
  if (!session.isAuthenticated || !session.brokerageId) return { success: false, error: "Unauthorized" }
  const toggleBrokerageId = session.brokerageId
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  const { data: toggled, error } = await supabase
    .from("ai_autopilot_plans")
    .update({
      is_active: !pause,
      paused_at: pause ? new Date().toISOString() : null,
    })
    .eq("id", planId)
    .eq("brokerage_id", toggleBrokerageId)
    .select("id")

  if (error) {
    console.error("[v0] Error toggling autopilot:", error)
    return { success: false }
  }
  if (!toggled?.length) return { success: false, error: "Auto-pilot plan not found" }

  return { success: true }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.autopilot_plan.toggle", actor: { type: "user", userId: session.userId }, subject: { type: "ai_autopilot_plan", id: planId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { pause } }, ledgered) : ledgered()
}

// ============================================
// DEAL CLOSE PROBABILITY PREDICTION
// ============================================

export async function predictDealCloseProbability(transactionId: string) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  const s2DealTenant = requirePredictionTenant(session)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // Gather comprehensive transaction data.
  //
  // The `contacts(*)` embed that used to sit in this list made the ENTIRE read
  // fail. `transactions` carries THREE foreign keys to `contacts`
  // (transactions_contact_id_fkey, transactions_buyer_contact_id_fkey,
  // transactions_seller_contact_id_fkey); PostgREST cannot choose one for a bare
  // `contacts(...)` embed and refuses the whole request with PGRST201. The error
  // IS checked here, so every call to this function threw "Transaction not found"
  // for transactions that exist — the close-probability rail has never once run.
  //
  // The embed is REMOVED rather than disambiguated because nothing below reads
  // `transaction.contacts` — there is no party for it to mean. If a future change
  // needs the client, add it back as
  // `contacts!transactions_contact_id_fkey(first_name, last_name)` (contact_id is
  // the party WE represent; see lib/transactions/offer-bridge.ts:302) — never as a
  // bare `contacts(...)`, and never as `contacts(*)`.
  const { data: transaction, error } = await supabase
    .from("transactions")
    .select(
      `
      *,
      transaction_milestones(*),
      transaction_lenders(*),
      transaction_inspections(*),
      transaction_repair_negotiations(*)
    `,
    )
    .eq("id", transactionId)
    .eq("brokerage_id", s2DealTenant)
    .maybeSingle()

  if (error || !transaction) {
    console.error("[v0] Error fetching transaction:", error)
    throw new Error("Transaction not found")
  }

  // TENANT ANCHOR — resolved ONCE, from the transaction this prediction is filed
  // against (transaction → brokerage_id). Every ai_insights row written below is
  // about THIS transaction, so it belongs to THAT tenant; nothing is substituted
  // from another id space and nothing is re-resolved per risk factor.
  const dealBrokerageId = (transaction.brokerage_id as string | null) ?? null

  // `transactions` has NO `closing_date` column — the canonical closing date is
  // `close_date`, with `estimated_close_date` as the pre-contract estimate (verified
  // against information_schema). Reading `closing_date` yielded undefined on every
  // row, so "Days to Closing" was hardcoded 0 in the prompt for every deal.
  const closeDateValue = transaction.close_date ?? transaction.estimated_close_date ?? null
  const daysToClosing = closeDateValue
    ? Math.floor((new Date(closeDateValue).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : 0

  // Calculate milestone progress
  const milestones = transaction.transaction_milestones || []
  const completedMilestones = milestones.filter((m: any) => m.status === "completed").length
  const overdueMilestones = milestones.filter((m: any) => m.status === "overdue").length

  // `transactions` has no `progress_percentage` column and never has — the prompt
  // read it and reported "Progress: 0%" on every deal, including deals that were
  // fully milestone-complete. Derived from the milestones we already loaded, which
  // is the only progress signal that actually exists on this row set.
  const milestoneProgressPct =
    milestones.length > 0 ? Math.round((completedMilestones / milestones.length) * 100) : 0

  // Get lender data
  const lender = transaction.transaction_lenders?.[0]
  const conditionsCleared = lender?.conditions_cleared || 0
  const totalConditions = lender?.conditions_list?.length || 0

  // Get inspection data
  const inspections = transaction.transaction_inspections || []
  const completedInspections = inspections.filter((i: any) => i.status === "completed")
  const issuesFound = completedInspections.reduce((sum: number, i: any) => sum + (i.issues_found?.length || 0), 0)

  // Get repair negotiation data
  const repairNegotiation = transaction.transaction_repair_negotiations?.[0]
  const repairsRequested = repairNegotiation?.requested_repairs?.length || 0

  // Generate AI prediction
  const prompt = `You are a real estate transaction AI. Predict if this deal will close successfully:

Transaction: ${transaction.property_address || "Unknown Property"}
Contract Price: $${transaction.purchase_price?.toLocaleString() || "Unknown"}
Days to Closing: ${daysToClosing}
Progress: ${milestoneProgressPct}%

Milestones:
- Completed: ${completedMilestones}/${milestones.length}
- Overdue: ${overdueMilestones}

Financing:
- Status: ${lender?.underwriting_status || "Unknown"}
- Loan Type: ${lender?.loan_type || "Unknown"}
- Conditions Cleared: ${conditionsCleared}/${totalConditions}

Inspection:
- Completed: ${completedInspections.length > 0}
- Issues Found: ${issuesFound}
- Repairs Requested: ${repairsRequested}
- Negotiation Status: ${repairNegotiation?.status || "N/A"}

Predict:
1. Close probability (0-100%)
2. Risk factors that could derail the deal
3. Recommended actions to increase probability
4. Predicted final close date
5. Probability of price renegotiation

Respond with JSON:
{
  "closeProbability": 85,
  "confidence": 0.90,
  "tier": "high_confidence",
  "predictedCloseDate": "2026-03-01",
  "onTimeCloseProbability": 75,
  "riskFactors": [
    {
      "risk": "Loan approval delayed",
      "severity": "high",
      "probability": 0.35,
      "mitigation": "Daily check-ins with lender",
      "impact": "Could delay closing 7-14 days"
    }
  ],
  "successFactors": [
    "Strong financing",
    "Motivated seller",
    "Clean inspection"
  ],
  "recommendedActions": [
    {
      "action": "Order appraisal immediately",
      "priority": "high",
      "deadline": "5_days_before_closing"
    }
  ],
  "priceRenegotiationProbability": 15,
  "estimatedFinalPrice": 447500,
  "dealHealthScore": 88
}`

  try {
    const prediction = await generateAIJSON(prompt)

    if (!prediction) {
      throw new Error("Failed to generate prediction")
    }

    // Save prediction to database. TENANT: `dealBrokerageId`, the same anchor
    // resolved once above from the transaction this prediction is filed against
    // (transaction → brokerage_id) — not re-resolved, and never substituted from
    // another id space.
    //
    // ai_predictions DOES carry the migration-029 escape:
    //   ai_predictions_select = is_platform_admin()
    //                           OR (brokerage_id IS NULL)
    //                           OR has_brokerage_access(brokerage_id)
    // so an untenanted row is not a private row — it is readable by EVERY tenant.
    // This is the ai_insights exposure class exactly, on a row that carries a
    // named deal's close probability and its risk factors.
    //
    // The `ai_predictions_set_brokerage` BEFORE INSERT trigger WOULD resolve this
    // one (it has a `transaction` branch) — but only if the inserting caller can
    // read the transaction, because it is SECURITY INVOKER. See the longer note
    // at predictWinningOffer's write. The stamp does not rely on it: the trigger
    // fires only `IF NEW.brokerage_id IS NULL`, so an explicit tenant always wins.
    let savedPredictionId: string | null = null
    if (!dealBrokerageId) {
      console.error(
        `[ai-predictions] predictDealCloseProbability: transaction ${transactionId} carries no brokerage_id — close-probability prediction NOT written rather than written untenanted`,
      )
    } else {
      const { data: savedPrediction, error: saveError } = await supabase
        .from("ai_predictions")
        .insert({
          brokerage_id: dealBrokerageId,
          prediction_type: "deal_close_probability",
          entity_type: "transaction",
          entity_id: transactionId,
          prediction_value: prediction,
          confidence_score: (prediction as any).confidence || 0.5,
          model_version: "v1.0",
        })
        .select()
        .maybeSingle()

      if (saveError) {
        console.error("[ai-predictions] ai_predictions (deal close probability) insert refused:", saveError.message)
      }
      savedPredictionId = (savedPrediction?.id as string | null) ?? null
    }

    // Create AI insights for critical risks
    if ((prediction as any).riskFactors?.some((r: any) => r.severity === "high")) {
      const criticalRisks = (prediction as any).riskFactors.filter((r: any) => r.severity === "high")

      if (!dealBrokerageId) {
        // An untenanted ai_insights row is not a private row — the tenant policy
        // reads `brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()`,
        // so a NULL here publishes this deal's risks to every tenant. Writing
        // nothing is the honest answer to "whose transaction is this?".
        console.error(
          `[ai-predictions] predictDealCloseProbability: transaction ${transactionId} carries no brokerage_id — ${criticalRisks.length} risk insight(s) NOT written rather than written untenanted`,
        )
      } else {
        for (const risk of criticalRisks) {
          const { error: riskInsightError } = await supabase.from("ai_insights").insert({
            brokerage_id: dealBrokerageId,
            insight_type: "risk",
            entity_type: "transaction",
            entity_id: transactionId,
            insight_title: `High Risk: ${risk.risk}`,
            insight_description: risk.mitigation,
            actionable_steps: [risk.mitigation],
            priority: "critical",
            estimated_impact: { probability: risk.probability },
          })
          if (riskInsightError) {
            console.error("[ai-predictions] ai_insights (deal risk) insert refused:", riskInsightError.message)
          }
        }
      }
    }

    return {
      success: true,
      prediction,
      predictionId: savedPredictionId,
    }
  } catch (error) {
    console.error("[v0] Error in predictDealCloseProbability:", error)
    throw new Error("Failed to predict deal outcome")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.deal_close.generate", actor: { type: "user", userId: session.userId }, subject: { type: "transaction", id: transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => { if ("prediction" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// CONVERSATION INTELLIGENCE ANALYZER
// ============================================

export async function analyzeConversation(data: {
  leadId: string
  agentId: string
  conversationType: "call" | "email" | "sms" | "chat"
  conversationId: string
  transcript: string
}) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  // WAVE 155 (lane 155S2): the agent the analysis is filed under is the caller's own (or, tenant roster, an agent of the
  // session tenant) — before the model is reached.
  await requirePredictionAgent(data.agentId)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // Build comprehensive AI analysis prompt
  const prompt = `You are an AI conversation analyst for real estate. Analyze this ${data.conversationType}:

TRANSCRIPT:
${data.transcript}

Analyze:
1. **Sentiment**: How does the client feel? (positive/neutral/negative/frustrated/excited)
2. **Intent**: What do they really want? (buy now/research/price shop/validation)
3. **Buying Signals**: Phrases indicating readiness to move forward
4. **Objections**: Concerns or hesitations expressed
5. **Pain Points**: What problems are they trying to solve?
6. **Decision Makers**: Who else is involved? (spouse, parents, etc.)
7. **Timeline Urgency**: How soon do they need to act?
8. **Budget Reality**: Are they being honest about budget or holding back?
9. **Them-First Score**: Did agent focus on client needs or pitch themselves? (0-100)
10. **Compliance Issues**: Any Fair Housing violations or prohibited language?

Provide ACTIONABLE coaching. Respond with JSON:
{
  "summary": "Brief summary of conversation (2-3 sentences)",
  "sentiment": {
    "overall": "excited",
    "confidence": 0.88,
    "emotional_state": "hopeful but anxious about timeline"
  },
  "intent": {
    "primary": "ready_to_buy",
    "secondary": ["wants_validation", "comparing_agents"],
    "urgency": "high"
  },
  "buyingSignals": [
    {"signal": "Asked about closing timeline", "strength": "strong"},
    {"signal": "Mentioned spouse is ready", "strength": "strong"}
  ],
  "objections": [
    {
      "objection": "Worried about mortgage approval",
      "severity": "high",
      "how_to_handle": "Connect with lender TODAY"
    }
  ],
  "painPoints": [
    "Current rental lease ending in 60 days",
    "Kids need to enroll in school by August"
  ],
  "decisionMakers": {
    "primary": "Client",
    "spouse_involvement": "high",
    "others": ["Father (financial advisor)"]
  },
  "budgetReality": {
    "stated_max": 450000,
    "actual_comfort": 480000,
    "reasoning": "Asked about properties at $465k without price concern"
  },
  "themFirstScore": 72,
  "themFirstAnalysis": {
    "good": ["Asked about their timeline multiple times"],
    "improve": ["Said 'I can help' 4 times - switch to 'You deserve expert guidance'"]
  },
  "complianceIssues": [],
  "nextSteps": {
    "immediate": [
      "Send pre-approval info within 2 hours",
      "Schedule showing for this Saturday"
    ],
    "within_24_hours": [
      "Send properties in $450-480k range"
    ],
    "avoid": ["Don't pressure on timeline"]
  },
  "recommendedFollowup": {
    "when": "Tomorrow morning 9am",
    "channel": "phone",
    "talking_points": [
      "Thank them for sharing their situation",
      "Confirm pre-approval consultation"
    ],
    "themFirstApproach": "You deserve to feel confident about this investment."
  },
  "dealProbability": 85,
  "predictedTimelineToClose": 45
}`

  try {
    const analysis = await generateAIJSON(prompt)

    if (!analysis.data) {
      throw new Error("Conversation analysis failed")
    }

    const result = analysis.data

    // TENANT ANCHOR for everything this function writes. It checks no session
    // (its `agentId` is a caller-supplied parameter, not an identity), so the
    // tenant is resolved from the RECORD the writes are filed against.
    // `data.leadId` may be a leads.id OR a contacts.id — DISJOINT spaces — so
    // each table is asked in turn; neither id is ever substituted for the other.
    // leads.brokerage_id is NOT NULL, contacts.brokerage_id is nullable.
    //
    // Resolved HERE, above ALL THREE writers, because they fail in three
    // different directions without it:
    //   · conversation_intelligence does NOT carry the migration-029 escape but
    //     DOES stamp agent_id. Its SELECT policy is `is_platform_admin() OR
    //     has_brokerage_access(brokerage_id) OR (is_agent_role() AND agent_id =
    //     current_user_agent_id())`, and has_brokerage_access guards
    //     `target_brokerage_id IS NOT NULL` — so on an untenanted row the
    //     BROKERAGE LANE IS DEAD. The transcript, the coaching score and the
    //     them-first analysis are visible to the writing agent alone and to
    //     nobody the coaching surface exists for. It does not leak; it HIDES.
    //     (`conversation_intelligence_set_brokerage`, a BEFORE INSERT trigger,
    //     back-fills from lead_id → agent_id when brokerage_id is NULL. It fires
    //     only IF NEW.brokerage_id IS NULL — the stamp wins — and it is SECURITY
    //     INVOKER, so it silently yields NULL when the caller cannot read the
    //     anchor. Backstop, not boundary.)
    //   · ai_insights DOES carry the escape, so an untenanted row is the
    //     opposite failure — readable by every tenant.
    //   · compliance_flags carries neither the escape nor an agent disjunct —
    //     `NULL = <uuid>` is NULL, never true — so an unstamped fair-housing
    //     flag is readable by NOBODY. An insight written untenanted leaks; a
    //     compliance flag written untenanted VANISHES.
    let conversationBrokerageId: string | null = null
    {
      const { data: leadTenantRow, error: leadTenantError } = await supabase
        .from("leads")
        .select("brokerage_id")
        .eq("id", data.leadId)
        .maybeSingle()
      if (leadTenantError) {
        console.error("[ai-predictions] analyzeConversation: leads tenant lookup refused:", leadTenantError.message)
      }
      if (leadTenantRow?.brokerage_id) {
        conversationBrokerageId = leadTenantRow.brokerage_id as string
      } else {
        const { data: contactTenantRow, error: contactTenantError } = await supabase
          .from("contacts")
          .select("brokerage_id")
          .eq("id", data.leadId)
          .maybeSingle()
        if (contactTenantError) {
          console.error(
            "[ai-predictions] analyzeConversation: contacts tenant lookup refused:",
            contactTenantError.message,
          )
        }
        conversationBrokerageId = (contactTenantRow?.brokerage_id as string | null) ?? null
      }
    }

    // Save conversation intelligence to database. TENANT: the anchor above; with
    // no tenant the row is invisible to the broker and to platform admin, so
    // nothing is written and the reason is named rather than filing a coaching
    // record where the coaching surface cannot reach it.
    let intelligence: { id?: string } | null = null
    if (!conversationBrokerageId) {
      console.error(
        `[ai-predictions] analyzeConversation: no brokerage resolves for ${data.leadId} in leads or contacts — conversation intelligence NOT written rather than written invisible to the broker`,
      )
    } else {
      const { data: intelligenceRow, error: saveError } = await supabase
        .from("conversation_intelligence")
        .insert({
          brokerage_id: conversationBrokerageId,
          lead_id: data.leadId,
          agent_id: data.agentId,
          conversation_type: data.conversationType,
          conversation_id: data.conversationId,
          transcript: data.transcript,
          summary: result.summary,
          key_points: [
            ...(result.buyingSignals?.map((s: any) => s.signal) || []),
            ...(result.objections?.map((o: any) => o.objection) || []),
          ],
          sentiment_score: result.sentiment?.confidence || 0.5,
          intent_detected: [result.intent?.primary, ...(result.intent?.secondary || [])],
          objections_raised: result.objections?.map((o: any) => o.objection) || [],
          buying_signals: result.buyingSignals?.map((s: any) => s.signal) || [],
          pain_points: result.painPoints || [],
          them_first_score: result.themFirstScore || 50,
          coaching_suggestions: result.themFirstAnalysis?.improve || [],
          missed_opportunities: [],
          ai_recommended_followup: result.recommendedFollowup?.themFirstApproach || "",
          optimal_followup_time: result.recommendedFollowup?.when || "Within 24 hours",
          analyzed_at: new Date().toISOString(),
        })
        .select()
        .maybeSingle()

      if (saveError) {
        console.error("[ai-predictions] conversation_intelligence insert refused:", saveError.message)
      }
      intelligence = (intelligenceRow as { id?: string } | null) ?? null
    }

    // Update lead temperature based on deal probability
    const leadTemperature =
      result.dealProbability >= 70 ? "hot" : result.dealProbability >= 40 ? "warm" : "cold"

    // 🐛 THE FALLBACK WAS WIRED TO A CONDITION THAT CANNOT HAPPEN.
    // This was `try { leads.update } catch { contacts.update }` with the comment
    // "Try contacts table if leads doesn't exist". supabase-js RESOLVES a refused
    // write — a missing table, a missing row and an RLS refusal all come back as
    // `{ data, error }`, never as a throw — so the catch never ran for the case it
    // named and the contacts fallback was DEAD. `data.leadId` may be a leads.id OR
    // a contacts.id (the tenant anchor above says so and asks both tables in turn),
    // so the intent was real and only the condition was wrong: the observable
    // signal is the AFFECTED ROW COUNT, not an exception.
    // SURVIVOR PATTERN: lib/kernel/crm.ts::archiveContactRecord (~line 981) —
    // `.select()` the update and COUNT what came back.
    const recencyStamp = new Date().toISOString()
    const { data: leadTempRows, error: leadTempError } = await supabase
      .from("leads")
      .update({
        lead_temperature: leadTemperature,
        last_contacted_at: recencyStamp,
      })
      .eq("id", data.leadId)
      .select("id")
    if (leadTempError) {
      console.error("[ai-predictions] analyzeConversation: leads temperature write refused:", leadTempError.message)
    }
    // Zero rows is NOT a failure here — it is the "else contacts" the comment
    // always meant. Only a leads row that does not exist reaches contacts.
    // ONLY THE RECENCY STAMP CROSSES OVER, deliberately: the dead branch wrote
    // last_contacted_at and nothing else, and this lane is wiring the CONDITION,
    // not widening the write. (`contacts.lead_temperature` does exist — verified
    // live against information_schema, so PGRST204 is not the reason; mirroring
    // the temperature onto contacts would be a behavior change and belongs to
    // whoever owns that column's writers, not here.)
    if (!leadTempError && (leadTempRows ?? []).length === 0) {
      const { data: contactStampRows, error: contactStampError } = await supabase
        .from("contacts")
        .update({ last_contacted_at: recencyStamp })
        .eq("id", data.leadId)
        .select("id")
      if (contactStampError) {
        console.error(
          "[ai-predictions] analyzeConversation: contacts recency stamp refused:",
          contactStampError.message,
        )
      } else if ((contactStampRows ?? []).length === 0) {
        // Neither table owns this id. The prediction itself is already persisted
        // above; say so rather than reporting a recency stamp that landed nowhere.
        console.error(
          `[ai-predictions] analyzeConversation: ${data.leadId} matched no row in leads OR contacts — no recency stamp was written`,
        )
      }
    }

    // Create AI insight for immediate actions
    if (result.nextSteps?.immediate?.length > 0) {
      if (!conversationBrokerageId) {
        // The tenant policy on ai_insights treats a NULL brokerage_id as
        // "belongs to everyone". Rather than publish this conversation's next
        // steps to every tenant, nothing is written and the reason is named.
        console.error(
          `[ai-predictions] analyzeConversation: no brokerage resolves for ${data.leadId} in leads or contacts — insight NOT written rather than written untenanted`,
        )
      } else {
        const { error: convInsightError } = await supabase.from("ai_insights").insert({
          brokerage_id: conversationBrokerageId,
          insight_type: "opportunity",
          entity_type: "lead",
          entity_id: data.leadId,
          agent_id: await resolveInsightOwnerAgentId(supabase, "lead", data.leadId),
          insight_title: "🚨 Take Action NOW",
          insight_description: result.nextSteps.immediate.join("\n"),
          actionable_steps: result.nextSteps.immediate,
          priority: "critical",
          estimated_impact: {
            deal_probability_increase: "+15%",
            if_not_acted_on: "Lead may go cold or choose another agent",
          },
        })
        if (convInsightError) {
          console.error("[ai-predictions] ai_insights (conversation) insert refused:", convInsightError.message)
        }
      }
    }

    // Flag compliance issues if any
    if (result.complianceIssues?.length > 0) {
      // compliance_flags canonical columns: violation_type/flagged_content/content_type;
      // status CHECK is flagged|reviewed|resolved|overridden (no 'open'); no entity_type/
      // entity_id/description/flag_type columns. (contact_id omitted: data.leadId may be a
      // leads.id, and contact_id FKs contacts — avoid an FK violation.)
      // TENANT: the anchor resolved above. compliance_flags does NOT carry the
      // migration-029 escape — `agent_read_own_compliance_flags` is
      // `brokerage_id = (select brokerage_id from users where id = auth.uid())`
      // with no agent disjunct — so an unstamped row is not leaked, it is LOST:
      // `NULL = <uuid>` is NULL, never true, and no caller but service_role can
      // ever read it. A fair-housing violation the system detected and then hid
      // from its own compliance surface is the worse of the two failures.
      if (!conversationBrokerageId) {
        console.error(
          `[ai-predictions] analyzeConversation: no brokerage resolves for ${data.leadId} — fair-housing flag NOT written rather than written where nobody can read it`,
        )
      } else {
        const { error: complianceFlagError } = await supabase.from("compliance_flags").insert({
          brokerage_id: conversationBrokerageId,
          content_type: data.conversationType,
          violation_type: "fair_housing_violation",
          severity: "high",
          flagged_content: `Compliance issues detected: ${result.complianceIssues.join(", ")} :: ${data.transcript}`,
          status: "flagged",
          detected_at: new Date().toISOString(),
        })
        if (complianceFlagError) {
          console.error("[ai-predictions] compliance_flags insert refused:", complianceFlagError.message)
        }
      }
    }

    return {
      success: true,
      analysis: result,
      intelligenceId: intelligence?.id,
    }
  } catch (error) {
    console.error("[v0] Error in analyzeConversation:", error)
    throw new Error("Conversation analysis failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.conversation.analyze", actor: { type: "user", userId: session.userId }, subject: { type: "lead", id: data.leadId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { conversation_type: data.conversationType } }, ledgered).then((r) => { if ("analysis" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// Get conversation intelligence history for a lead
export async function getConversationIntelligence(leadId: string) {
  const supabase = await createClient()
  // WAVE 155 (lane 155S2): session tenant first; the history is read inside it (it had no gate and no tenant predicate).
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const intelBrokerageId = requirePredictionTenant(await sessionOf())

  const { data, error } = await supabase
    .from("conversation_intelligence")
    .select("*")
    .eq("lead_id", leadId)
    .eq("brokerage_id", intelBrokerageId)
    .order("analyzed_at", { ascending: false })
    .limit(20)

  if (error) {
    console.error("[v0] Error fetching conversation intelligence:", error)
    return []
  }

  return data || []
}

// Get agent coaching insights
export async function getAgentCoachingInsights(agentId: string, limit = 10) {
  const supabase = await createClient()
  // WAVE 155 (lane 155S2): the agent is the caller's own, or (tenant roster) an agent of the session tenant. A refusal is
  // the bare [] this export already returns on a failed read — the one caller (coaching-dashboard-client.tsx) renders
  // `[]` as "no rollup", never as a score.
  const coachAuth = await authorizeForAgent(agentId)
  if (!coachAuth.ok) return []

  const { data, error } = await supabase
    .from("conversation_intelligence")
    .select("them_first_score, coaching_suggestions, conversation_type, analyzed_at")
    .eq("agent_id", coachAuth.agentId)
    .eq("brokerage_id", coachAuth.brokerageId)
    .order("analyzed_at", { ascending: false })
    .limit(limit)

  if (error) {
    console.error("[v0] Error fetching coaching insights:", error)
    return []
  }

  // Calculate average them-first score
  const avgScore =
    data.reduce((sum, c) => sum + (c.them_first_score || 0), 0) / (data.length || 1)

  return {
    conversations: data,
    averageThemFirstScore: Math.round(avgScore),
    improvementAreas: data.flatMap((c) => c.coaching_suggestions || []).slice(0, 5),
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE CALLER'S OWN IDX BROKER ACCOUNT — RESOLVED, NEVER ASSUMED
//
// Six functions in this file used to open their property lane with
// `new IDXBrokerClient()`. That took no argument, so the client fell straight
// through to the platform's IDXBROKER_API_KEY and every brokerage — including one
// that had connected its own IDX Broker account precisely to get its own board's
// listings — was served the platform's feed instead. IDX Broker is
// TENANT-SETTABLE (lib/connections/scope.ts lists `idxbroker` under the
// per-tier-connectable `listing` domain); `IDXBrokerClient.forBrokerage` already
// walked agent → team → brokerage → platform correctly and simply had no callers
// here.
//
// This resolves the owner from the SESSION. It is not a parameter and it is not
// derivable from anything the caller passes: every one of these six functions is
// reached from an authenticated dashboard surface, and the feed they should read
// is the feed belonging to the signed-in tenant. getAgentContext is used rather
// than a raw users read because it is the impersonation-aware resolver — when
// platform staff are acting AS a tenant it returns THAT tenant, so an "act as"
// session sees the tenant's own IDX account rather than the platform's.
//
// ID CLASSES. `agentUserId` is a USERS.id — the class scopeCascade files an
// "agent"-scope credential under. `agents.id` (what contacts.agent_id holds) and
// `contacts.id` are DISJOINT spaces; neither is ever substituted for it here.
//
// FAILS CLOSED. With no session brokerage there is no answer to "whose feed is
// this?", and quietly answering "the platform's" is the exact defect being
// removed — so it refuses. A refusal must never be mistaken for "this brokerage's
// IDX feed has no listings", which is what every one of these prompts would
// otherwise have been told.
// ─────────────────────────────────────────────────────────────────────────────
async function idxForCallerBrokerage(surface: string) {
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const { IDXBrokerClient } = await import("@/lib/idxbroker-client")

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    throw new Error(
      `${surface}: no signed-in brokerage, so there is no IDX Broker account to read from. This is a refusal, not an empty feed.`,
    )
  }

  // The team tier of the cascade. getAgentContext does not carry it, and skipping
  // it would quietly ignore a TEAM that connected its own IDX account — a smaller
  // copy of the defect above. A refused read leaves the team tier out (the agent
  // and brokerage tiers still resolve) and says so; it never widens anything.
  const supabaseForTeam = await createClient()
  const { data: teamRow, error: teamError } = await supabaseForTeam
    .from("users")
    .select("team_id")
    .eq("id", ctx.userId)
    .maybeSingle()
  if (teamError) {
    console.error(`[v0] ${surface}: team lookup refused, IDX team tier skipped:`, teamError.message)
  }

  const client = await IDXBrokerClient.forBrokerage(ctx.brokerageId, {
    agentUserId: ctx.userId || null,
    teamId: (teamRow?.team_id as string | null | undefined) ?? null,
  })
  return { client, brokerageId: ctx.brokerageId, agentUserId: ctx.userId }
}

// ============================================
// AI PROPERTY MATCH GENIUS
// ============================================

// CONTACTS ONLY — OWNER RULING. Property search through IDX Broker is a contacts
// capability, so this entry point resolves against ONE identity class and refuses
// everything else. It used to read the pre-conversion table FIRST, treat contacts
// as a fallback, and place the IDX call OUTSIDE every branch, so an id of either
// class reached the provider.
//
// THREE DEFECTS REMOVED TOGETHER, because they were holding each other up:
//   · THE FALLBACK NEVER FELL BACK. It bound `contact`, null-checked it, and
//     never assigned it — execution carried on reading `lead?.saved_properties`
//     off the row that had just failed to load.
//   · THE EMBED MIXED ID SPACES. saved_properties and client_detailed_personas
//     are keyed on contacts; lead_idx_property_interactions is keyed on the
//     pre-conversion class, and client_journey_preferences is not in the live
//     schema at all (see scripts/schema-snapshot.ts — it has no entry). One
//     PostgREST embed naming all four raises PGRST200, and that error was the
//     only thing standing between an unpromoted id and a paid property feed.
//     The embed now names only contacts-keyed tables that actually exist.
//   · THE CLIENT WAS BUILT FIRST. Constructing the provider client before the
//     lookup makes the decision to spend before the decision to proceed. It is
//     now constructed after the identity is proven.
export async function aiPropertyMatchGenius(contactId: string) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  const s2MatchTenant = requirePredictionTenant(session)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // Gather the contact and its contacts-keyed property signal — inside the SESSION's tenant (lane 155S2).
  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select(
      `
      *,
      saved_properties(*),
      client_detailed_personas(*)
    `,
    )
    .eq("id", contactId)
    .eq("brokerage_id", s2MatchTenant)
    .maybeSingle()

  // supabase-js RESOLVES a refused query, so the error has to be read. A refusal
  // is not "no such contact" and must not be answered by searching a property
  // feed for an identity nothing has confirmed.
  if (contactError) {
    throw new Error(
      `aiPropertyMatchGenius: the contact lookup was refused (${contactError.message}). This is a refusal, not a missing record — no property search is run.`,
    )
  }
  if (!contact) {
    throw new Error(
      "aiPropertyMatchGenius: no contact carries that id. Property search runs for contacts only; an unconverted record has to be promoted first.",
    )
  }

  // ONLY NOW. The identity is proven to be a contact, so the provider client is
  // built against a decision that has already been made.
  const { client: idxClient } = await idxForCallerBrokerage("aiPropertyMatchGenius")

  // TENANT ANCHOR for the learned-preferences insight written at the end.
  // Resolved from the CONTACT this insight is filed against — the row is about
  // that contact, so it belongs to that contact's brokerage, not to whoever
  // happened to run the search.
  const matchBrokerageId = (contact.brokerage_id as string | null) ?? null

  // Get property family ratings from collaborative searches
  const { data: familyRatings } = await supabase
    .from("property_family_ratings")
    .select(
      `
      *,
      collaborative_searches!inner(contact_id)
    `,
    )
    .eq("collaborative_searches.contact_id", contactId)
    .limit(20)

  // Build AI prompt to learn true preferences
  const savedProps = contact.saved_properties || []
  const persona = contact.client_detailed_personas?.[0] || {}

  const prompt = `You are an AI real estate matchmaker. Learn this buyer's TRUE preferences from their behavior:

SAVED PROPERTIES (${savedProps.length}):
${savedProps
  .slice(0, 10)
  .map(
    (p: any) => `
- ${p.property_address || "Unknown"}: ${p.property_data?.bedrooms || "?"}bd/${p.property_data?.bathrooms || "?"}ba, $${p.property_data?.price?.toLocaleString() || "Unknown"}
  Rating: ${p.rating || "N/A"}/5
  Notes: "${p.notes || "No notes"}"
  Features: ${p.property_data?.features?.join(", ") || "No features listed"}
`,
  )
  .join("\n")}

PROPERTIES VIEWED BUT NOT SAVED: NOT AVAILABLE. The only viewed-not-saved record
in this system is keyed to the pre-conversion identity class, so a contact has no
such record — not an empty one, none at all. Treat browsing behavior as UNKNOWN
and widen your confidence accordingly; do NOT read this as "they viewed nothing".

FAMILY RATINGS (${familyRatings?.length || 0}):
${(familyRatings || [])
  .slice(0, 5)
  .map(
    (r: any) => `
- ${r.member_email}: ${r.rating}⭐ ${r.vote}
  Pros: ${r.pros?.join(", ") || "None"}
  Cons: ${r.cons?.join(", ") || "None"}
`,
  )
  .join("\n")}

STATED PREFERENCES: NOT AVAILABLE. This deployment has no stated-preference
record for a contact (the table the old prompt read is absent from the live
schema), so there is nothing here to compare behavior against. Say the
stated-vs-actual comparison is unavailable rather than reporting "none specified",
which reads as a client who stated no requirements.

PERSONA: ${persona.primary_persona || "General buyer"}

LEARN PATTERNS:
1. What do saved properties have in common? (lot type, features, architecture)
2. What features get consistently high ratings?
3. What makes family members vote "yes" vs "pass"?
4. What is the REAL budget? (actual behavior vs stated)
5. What features do they view but never mention?
6. Hidden priorities (corner lots, cul-de-sacs, specific schools, walking distance to amenities)

Generate PERFECT search criteria based on learned behavior:

{
  "learnedPreferences": {
    "actualBudgetRange": {
      "min": 400000,
      "max": 475000,
      "reasoning": "Consistently saves properties $10-15k above stated max"
    },
    "hiddenMustHaves": ["corner lot", "updated kitchen", "2-car garage", "hardwood floors"],
    "familyPriorities": {
      "spouse": ["quiet street", "good schools"],
      "kids": ["big backyard", "neighborhood playground"]
    },
    "avoidancePatterns": ["busy roads", "small yards (<0.2 acres)", "HOA fees >$200/month"],
    "preferredArchitecture": ["craftsman", "colonial"],
    "locationPatterns": ["near parks", "walkable to coffee shops"]
  },
  "optimalSearchCriteria": {
    "price_min": 400000,
    "price_max": 475000,
    "bedrooms_min": 3,
    "bathrooms_min": 2,
    "features": ["corner lot", "updated kitchen", "large yard", "2-car garage", "hardwood floors"],
    "neighborhoods": ["Riverside", "Oak Hills", "Maple Grove"],
    "exclude_features": ["busy street", "small lot"],
    "lot_size_min": 0.2
  },
  "whyThisWillWork": "Analysis shows they consistently favor corner lots (80% of saves) and large yards despite not stating these. Family votes yes when yard >0.25 acres and quiet street.",
  "expectedMatchRate": 0.92,
  "confidenceScore": 0.88
}`

  try {
    const analysis = await generateAIJSON(prompt)

    if (!analysis.data) {
      throw new Error("Failed to generate property matching analysis")
    }

    const aiMatch = analysis.data

    // Search IDX with AI-optimized criteria. searchActiveListings ACTUALLY applies
    // these filters (the removed getProperties advertised them and ignored them all,
    // so every buyer got the same unfiltered featured list).
    const properties = await idxClient.searchActiveListings({
      priceMin: aiMatch.optimalSearchCriteria?.price_min ?? undefined,
      priceMax: aiMatch.optimalSearchCriteria?.price_max ?? undefined,
      bedroomsMin: aiMatch.optimalSearchCriteria?.bedrooms_min ?? undefined,
      bathroomsMin: aiMatch.optimalSearchCriteria?.bathrooms_min ?? undefined,
    })

    // Score each property against learned preferences
    const scoredProperties = properties.map((prop) => {
      let matchScore = 50 // Base score
      const reasons: string[] = []

      // Check hidden must-haves
      aiMatch.learnedPreferences?.hiddenMustHaves?.forEach((feature: string) => {
        const featureText = JSON.stringify(prop).toLowerCase()
        if (featureText.includes(feature.toLowerCase())) {
          matchScore += 15
          reasons.push(`Has ${feature} (you love these!)`)
        }
      })

      // Check family priorities
      const spousePriorities = aiMatch.learnedPreferences?.familyPriorities?.spouse || []
      const kidsPriorities = aiMatch.learnedPreferences?.familyPriorities?.kids || []

      spousePriorities.forEach((pref: string) => {
        if (JSON.stringify(prop).toLowerCase().includes(pref.toLowerCase())) {
          matchScore += 10
          reasons.push(`Matches spouse priority: ${pref}`)
        }
      })

      kidsPriorities.forEach((pref: string) => {
        if (JSON.stringify(prop).toLowerCase().includes(pref.toLowerCase())) {
          matchScore += 10
          reasons.push(`Great for kids: ${pref}`)
        }
      })

      // Check price alignment with actual budget. NormalizedIdxListing calls this
      // `price` (the raw feed's listPrice/listingPrice/price collapse into it), and
      // it is nullable — a listing with no published price is not "in budget".
      const budgetMin = aiMatch.learnedPreferences?.actualBudgetRange?.min
      const budgetMax = aiMatch.learnedPreferences?.actualBudgetRange?.max
      if (
        prop.price != null &&
        typeof budgetMin === "number" &&
        typeof budgetMax === "number" &&
        prop.price >= budgetMin &&
        prop.price <= budgetMax
      ) {
        matchScore += 10
        reasons.push("Within your actual budget sweet spot")
      }

      return {
        ...prop,
        aiMatchScore: Math.min(100, Math.max(0, matchScore)),
        aiReasons: reasons,
        whyPerfectForYou: reasons.join("; "),
      }
    })

    // Sort by AI match score
    const topMatches = scoredProperties.sort((a: any, b: any) => b.aiMatchScore - a.aiMatchScore).slice(0, 10)

    // Save the learned preferences for future use
    if (!matchBrokerageId) {
      console.error(
        `[ai-predictions] aiPropertyMatchGenius: contact ${contactId} carries no brokerage_id — learned-preferences insight NOT written rather than written untenanted`,
      )
    } else {
      const { error: matchInsightError } = await supabase.from("ai_insights").insert({
        brokerage_id: matchBrokerageId,
        insight_type: "learned_preferences",
        entity_type: "contact",
        entity_id: contactId,
        agent_id: await resolveInsightOwnerAgentId(supabase, "contact", contactId),
        insight_title: "AI Property Match Preferences Learned",
        insight_description: aiMatch.whyThisWillWork,
        actionable_steps: [`Show properties matching learned criteria`, `Focus on: ${aiMatch.learnedPreferences?.hiddenMustHaves?.join(", ")}`],
        priority: "medium",
        estimated_impact: {
          expectedMatchRate: aiMatch.expectedMatchRate,
          confidenceScore: aiMatch.confidenceScore,
        },
      })
      if (matchInsightError) {
        console.error("[ai-predictions] ai_insights (learned preferences) insert refused:", matchInsightError.message)
      }
    }

    return {
      success: true,
      topMatches,
      learnedPreferences: aiMatch.learnedPreferences,
      whyThese: aiMatch.whyThisWillWork,
      confidenceScore: aiMatch.confidenceScore,
      message: `I found ${topMatches.length} properties that match your TRUE preferences (not just what you said, but what you actually love!)`,
    }
  } catch (error) {
    console.error("[v0] Error in aiPropertyMatchGenius:", error)
    throw new Error("AI property matching failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.property_match.generate", actor: { type: "user", userId: session.userId }, subject: { type: "contact", id: contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => { if ("topMatches" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// AI CMA GENERATOR (State-Compliant)
// ============================================

// TOMBSTONE (§1, wave 56 dead-code sweep): `getStateAppraisalGuidelines`
// stood here — a static 3-state (TX/CA/FL) hardcoded "90 days / 1 mile"
// USPAP guess with no caller since pass 14 removed its only consumer,
// `_legacyGenerateAICMA` (see the note below this tombstone). The
// functionality it stood for — state-specific comp-selection/adjustment
// rules for a CMA — lives on for real now at lib/cma/state-adjustment-rates.ts
// (`computeCompAdjustments`, published state appraiser adjustment rates, not
// model-authored — CLAUDE.md §5) and is what the canonical CMA generator,
// app/actions/ai-cma.ts, actually calls.
//
// pass 14: the deprecated _legacyGenerateAICMA (wrote the phantom ai_generated_cmas
// table, zero callers) was REMOVED — the canonical generateAICMA in ./ai-cma saves
// to the real cma_reports.

// Mass generate CMAs for all property owners
// The agentId parameter is intentionally ignored; identity is always resolved
// from the server-side session to prevent client-side impersonation.
export async function massGenerateCMAs(_ignoredAgentId?: string) {
  const supabase = await createClient()

  // Resolve identity server-side — never trust the client-supplied agentId
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) throw new Error("Not authenticated")
  if (!ctx.agentId) throw new Error("Agent profile not found")

  const agentId = ctx.agentId

  // Get agent's brokerage for commission structure
  // `profiles!inner(brokerage_id)` embedded a table that DOES NOT EXIST, and the
  // `!inner` made it fatal: PostgREST rejected the whole query, `agent` came back
  // null, and this silently fell through to ctx.brokerageId every single time.
  // The other two copies of this exact select (app/actions/analytics.ts:411,
  // lib/application/transactions.ts:2316) had NO fallback and threw
  // "Agent brokerage not found" instead.
  //
  // No embed is needed at all: `agents` carries its own `brokerage_id`.
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, brokerage_id")
    .eq("id", agentId)
    .maybeSingle()

  if (agentError) throw new Error(`Could not resolve the agent's brokerage: ${agentError.message}`)

  const brokerageId = agent?.brokerage_id ?? ctx.brokerageId
  if (!brokerageId) {
    throw new Error("Agent brokerage not found")
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId, action: "prediction.cma_batch.generate", actor: { type: "user", userId: ctx.userId }, subject: { type: "agent", id: ctx.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const commissionStructure = await getDefaultCommissionStructure(brokerageId)

  // lead_property_ownership has no PostgREST FK to leads — embedding it errors the query.
  // Fetch leads, then their ownership rows separately (canonical pattern, see lead-intelligence.ts).
  const { data: agentLeads, error } = await supabase
    .from("leads")
    .select("*")
    .eq("agent_id", agentId)

  if (error || !agentLeads) {
    console.error("[v0] Error fetching leads with property ownership:", error)
    return {
      totalCMAsGenerated: 0,
      significantOpportunities: 0,
      results: [],
      message: "No property owners found",
    }
  }

  const { data: ownershipRows } = await supabase
    .from("lead_property_ownership")
    .select("*")
    .in("lead_id", agentLeads.map((l) => l.id))

  const ownershipByLead = new Map<string, any[]>()
  for (const row of ownershipRows || []) {
    const arr = ownershipByLead.get(row.lead_id) || []
    arr.push(row)
    ownershipByLead.set(row.lead_id, arr)
  }
  // Only owners that actually own property (replaces the phantom .not(...) filter)
  const owners = agentLeads.filter((l) => (ownershipByLead.get(l.id)?.length ?? 0) > 0)

  // ── CONTACTS ONLY — OWNER RULING ───────────────────────────────────────────
  // A CMA reaches RentCast, which is a contacts capability. This loop used to
  // hand each row's OWN id to a parameter named `contactId`, so an id from the
  // pre-conversion lane was spent against the comps provider and then written to
  // cma_reports.contact_id — a NOT NULL column that ai-cma.ts says in its own
  // comment must be tied to a contact.
  //
  // The capability is preserved for PROMOTED records rather than withdrawn: the
  // pre-conversion row carries a real, nullable `contact_id` column
  // (scripts/schema-snapshot.ts) naming the contact it was promoted into. That
  // id — never the row's own — is what a CMA is filed against, and it is
  // RESOLVED against the contacts table rather than trusted, because a stale or
  // dangling promotion pointer is not a contact.
  //
  // A record with no promotion is SKIPPED and COUNTED. Pre-rollout every table is
  // empty, so "produced nothing" is never health: the skip reasons are returned
  // so an empty run can be told apart from a run with nothing to do.
  const promotionTargets = [
    ...new Set(
      owners
        .map((l) => l.contact_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    ),
  ]

  const confirmedContactIds = new Set<string>()
  if (promotionTargets.length > 0) {
    const { data: contactRows, error: contactsError } = await supabase
      .from("contacts")
      .select("id")
      .in("id", promotionTargets)
    // supabase-js RESOLVES a refusal. Reading a refused lookup as "none of them
    // are contacts" would be harmless here, but reading it as "all of them are"
    // would spend the comps provider on unproven ids — so it refuses outright.
    if (contactsError) {
      console.error("[v0] massGenerateCMAs: promotion-target lookup refused:", contactsError.message)
      return {
        totalCMAsGenerated: 0,
        significantOpportunities: 0,
        results: [],
        skipped: [],
        message: `Could not confirm which owners are contacts (${contactsError.message}). No CMAs were generated — this is a refusal, not an empty book.`,
      }
    }
    for (const row of contactRows ?? []) confirmedContactIds.add(row.id as string)
  }

  const cmaResults = []
  const skipped: Array<{ ownerId: string; ownerName: string; reason: string }> = []

  for (const lead of owners) {
    const propertyOwnership = ownershipByLead.get(lead.id) || []
    const ownerName = `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim()

    const promotedContactId = typeof lead.contact_id === "string" && lead.contact_id.length > 0 ? lead.contact_id : null
    if (!promotedContactId) {
      skipped.push({
        ownerId: lead.id,
        ownerName,
        reason: "not promoted to a contact — property valuation runs for contacts only",
      })
      continue
    }
    if (!confirmedContactIds.has(promotedContactId)) {
      skipped.push({
        ownerId: lead.id,
        ownerName,
        reason: "promotion target does not resolve to a contact this caller can read",
      })
      continue
    }

    if (!lead.state) {
      skipped.push({ ownerId: lead.id, ownerName, reason: "state unknown — add the property's state before a CMA is generated" })
      continue
    }

    for (const property of propertyOwnership) {
      try {
        // Use the canonical generateAICMA from ai-cma.ts which saves to cma_reports
        const { generateAICMA: generateRealCMA } = await import("./ai-cma")

        const cma = await generateRealCMA({
          agentId,
          contactId: promotedContactId,
          propertyAddress: property.property_address,
          propertyCity: lead.city || "",
          propertyState: lead.state,
          propertyZip: lead.zip || "",
          propertyType: "single_family",
          bedrooms: property.bedrooms ?? 0,
          bathrooms: property.bathrooms ?? 0,
          squareFeet: property.sqft ?? 0,
          listingType: "seller",
        })

        const estimatedValue = cma.success ? cma.pricingStrategy?.recommendedListPrice ?? 0 : 0
        const equityGain = estimatedValue - (property.estimated_value || 0)

        cmaResults.push({
          ownerId: lead.id,
          contactId: promotedContactId,
          leadName: ownerName,
          propertyAddress: property.property_address,
          currentValue: property.estimated_value,
          newCMAValue: estimatedValue,
          equityGain,
          cmaId: cma.success ? cma.id : null,
        })
      } catch (error) {
        console.error(`[v0] Failed to generate CMA for ${property.property_address}:`, error)
      }
    }
  }

  // Create insights for significant equity gains (>$50k)
  const significantGains = cmaResults.filter((r) => r.equityGain > 50000)

  for (const gain of significantGains) {
    // The report this insight points at is filed on the CONTACT, so the insight
    // is too — type and id move together, never one without the other.
    //
    // TENANT: `brokerageId`, resolved once at the top of this action
    // (agent → profiles.brokerage_id, falling back to the session context) and
    // already proven non-null there. These rows do not span tenants — every
    // owner came from this agent's own book — so it is not re-resolved per row.
    const { error: equityInsightError } = await supabase.from("ai_insights").insert({
      brokerage_id: brokerageId,
      insight_type: "opportunity",
      entity_type: "contact",
      entity_id: gain.contactId,
      agent_id: await resolveInsightOwnerAgentId(supabase, "contact", gain.contactId),
      insight_title: "Significant Equity Growth Detected",
      insight_description: `${gain.leadName}'s home at ${gain.propertyAddress} has gained $${gain.equityGain.toLocaleString()} in equity. This could be a selling opportunity.`,
      actionable_steps: [
        "Send personalized market update showing their equity growth",
        "Schedule consultation to discuss upgrade options",
        "Generate full CMA presentation",
      ],
      priority: "high",
      estimated_impact: {
        potential_listing: true,
        estimated_commission: gain.equityGain * commissionStructure.agentListingSideRate,
      },
    })
    if (equityInsightError) {
      console.error("[ai-predictions] ai_insights (equity growth) insert refused:", equityInsightError.message)
    }
  }

  return {
    totalCMAsGenerated: cmaResults.length,
    significantOpportunities: significantGains.length,
    results: cmaResults,
    skipped,
    message:
      `Generated ${cmaResults.length} CMAs. Found ${significantGains.length} high-equity opportunities!` +
      (skipped.length > 0
        ? ` ${skipped.length} property owner${skipped.length === 1 ? "" : "s"} skipped: a valuation is filed against a contact, and ${skipped.length === 1 ? "that record has" : "those records have"} not been converted yet.`
        : ""),
  }
  }).then((r) => { if ("totalCMAsGenerated" in r) return r; throw new Error(r.error ?? "Not run") })
}

// ============================================
// WINNING OFFER PREDICTION
// ============================================

// THE PERSON PARAMETER IS GONE, DELIBERATELY — OWNER RULING.
//
// This function used to take a `leadId`, and that identifier appeared EXACTLY
// ONCE in the whole body: its own declaration. It was never read against any
// table, never filtered anything, never reached the prompt and never reached the
// row this writes (which keys on the PROPERTY: entity_type "property",
// entity_id = the MLS id). It was inert.
//
// An inert identity parameter is worse than no parameter, because it reads like
// authorization: every caller and every reviewer saw an id being handed to a
// function that opens an IDX Broker feed and assumed something checked it.
// Nothing did — an id of ANY class, from any lane, reached the provider.
//
// The honest resolution is removal rather than a ceremonial gate. The offer
// prediction genuinely does not need a person: it works from the MLS id, the
// list price and property_smart_insights, and produces a strategy for the
// PROPERTY. The tenant whose IDX feed is read is resolved from the SESSION, not
// from any identifier a caller supplies, so with the parameter gone there is no
// identity of any class on this path at all.
export async function predictWinningOffer(data: {
  propertyMlsId: string
  listPrice: number
}) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  requirePredictionTenant(session)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  // TENANT ANCHOR for the ai_predictions row written below. This row keys on the
  // PROPERTY (entity_type "property", entity_id the MLS id), so there is no
  // person-record to resolve a tenant through — the anchor is the SESSION
  // brokerage whose own IDX feed the listing came out of, which is exactly whose
  // offer strategy this is. idxForCallerBrokerage REFUSES rather than returning
  // null, so `offerBrokerageId` is non-null by construction; it is the same
  // single resolve the feed read above already depends on, not a second one.
  const { client: idxClient, brokerageId: offerBrokerageId } =
    await idxForCallerBrokerage("predictWinningOffer")

  // Get property intelligence. This used to call getProperties({ ids: [mlsId] }) —
  // the `ids` filter was ignored, so it received EVERY featured listing and took
  // [0]: an unrelated property, whose address and figures were then fed to the
  // offer prompt as if they were this one's. Now we pull the feed and RESOLVE the
  // MLS id against it; no match means no property record, not a substitute one.
  const feed = await idxClient.searchActiveListings({ limit: 200 })
  const property =
    feed.find((l) => l.mlsNumber === data.propertyMlsId || l.externalId === data.propertyMlsId) ?? null

  const { data: insights, error: insightsError } = await supabase
    .from("property_smart_insights")
    .select("*")
    .eq("property_mls_id", data.propertyMlsId)
    .maybeSingle()

  if (insightsError) {
    console.error("[v0] predictWinningOffer: property_smart_insights read refused:", insightsError.message)
  }
  const smartInsights = insightsError ? null : insights

  const domKnown = typeof smartInsights?.days_on_market === "number"
  const reductionsKnown = typeof smartInsights?.price_reduction_count === "number"

  const prompt = `You are an AI real estate strategist. Predict the winning offer amount.

Work ONLY from the facts below. Where a fact is marked "not available", say the
recommendation is uncertain on that axis — do NOT assume a value for it.

Property: ${
    property
      ? `${property.address}${property.city ? `, ${property.city}` : ""}${property.state ? `, ${property.state}` : ""}`
      : `MLS ${data.propertyMlsId} — not present in this brokerage's IDX feed, so no property record, address or listing detail is available`
  }
${property?.bedrooms != null || property?.bathrooms != null || property?.squareFeet != null
    ? `Property Facts: ${[
        property.bedrooms != null ? `${property.bedrooms} bd` : null,
        property.bathrooms != null ? `${property.bathrooms} ba` : null,
        property.squareFeet != null ? `${property.squareFeet} sqft` : null,
      ].filter(Boolean).join(" / ")}`
    : "Property Facts: not available"}
List Price: $${data.listPrice.toLocaleString()}
Days on Market: ${domKnown ? smartInsights!.days_on_market : "not available"}
Price Reductions: ${reductionsKnown ? smartInsights!.price_reduction_count : "not available"}
Market Position: ${smartInsights?.market_position ?? "not available"}

Competition Indicators: NOT AVAILABLE. The IDX feed exposes no view counts, no
showing counts and no competing-offer counts, and nothing else in this system
records them. Do not estimate competition — state that it is unknown and give the
strategy a wider band because of it.

Seller Signals:
- Motivated? ${domKnown ? (smartInsights!.days_on_market > 60 ? "YES (60+ days on market)" : "No DOM-based signal") : "not available (days on market unknown)"}
- Price Reduction Frequency: ${reductionsKnown ? smartInsights!.price_reduction_count : "not available"}

Predict the winning offer strategy:

{
  "winningOfferStrategy": {
    "minimumConsideredOffer": 440000,
    "likelyWinningOffer": 455000,
    "maximumNeeded": 465000,
    "confidence": 0.83,
    "reasoning": "Property overpriced initially, now 45 DOM with 2 reductions. Seller motivated. Competition appears low."
  },
  "offerStructure": {
    "initialOffer": 445000,
    "escalationClause": {
      "include": true,
      "maxEscalation": 460000,
      "increment": 1000
    },
    "earnestMoney": 10000,
    "contingencies": {
      "inspection": "include",
      "financing": "include",
      "appraisal": "include"
    }
  },
  "strengthFactors": [
    "Pre-approved buyer",
    "Quick close possible",
    "Flexible on possession"
  ],
  "negotiationScript": {
    "opening": "My buyers are pre-approved and ready to close quickly...",
    "justification": "Based on recent sales, we believe this is fair market value"
  },
  "counterofferStrategy": {
    "if_465k": "Counter at $455k - meet in middle",
    "if_455k": "Accept - excellent outcome",
    "if_475k": "Hold at $450k or walk"
  },
  "winProbability": 0.78
}`

  try {
    const offerStrategy = await generateAIJSON(prompt)

    if (!offerStrategy.data) {
      throw new Error("Offer analysis failed")
    }

    // Save prediction. TENANT: `offerBrokerageId`, the session brokerage resolved
    // once above. ai_predictions carries the migration-029 escape
    // (`… OR (brokerage_id IS NULL) OR has_brokerage_access(brokerage_id)`), so an
    // untenanted row publishes this brokerage's negotiation band — the price it
    // will pay and the price it thinks wins — to every tenant on the platform.
    //
    // THE DATABASE HAS A PARTIAL SAFETY NET, AND THIS ROW FALLS THROUGH IT.
    // Measured live, not inferred: `ai_predictions` carries a BEFORE INSERT
    // trigger, `ai_predictions_set_brokerage`, which back-fills brokerage_id when
    // it is NULL by resolving `entity_id` against leads / contacts / transactions
    // / agents — the same record-driven resolution used above. It is a net, not a
    // guarantee, and it fails in two ways that matter here:
    //   1. IT HAS NO `property` BRANCH. This row's entity_type IS "property", so
    //      the trigger resolves nothing and the row lands untenanted — proven in
    //      a rolled-back transaction, brokerage_id NULL, readable by every tenant.
    //   2. IT IS SECURITY INVOKER. Its lookups run under the INSERTING caller's
    //      RLS, so whenever that caller cannot read the anchor record it silently
    //      yields NULL rather than refusing — also proven live.
    // The trigger only fires `IF NEW.brokerage_id IS NULL`, so an explicit stamp
    // always wins and the two never fight. The stamp is the authority; the
    // trigger is the backstop for writers that predate it.
    //
    // MEASURED AND RECORDED, NOT FIXED HERE: `ai_predictions.entity_id` is
    // `uuid NOT NULL` and `data.propertyMlsId` is an MLS number string (its one
    // caller reads it out of property_alert_results). So this write has never
    // landed — Postgres refuses it 22P02 — and the refusal was dropped on the
    // floor because the call destructured nothing. The error is destructured now
    // so the failure is visible instead of silent. Choosing a uuid identity for an
    // MLS listing is a schema decision, not a tenant fix, so it is named rather
    // than invented.
    const { error: offerPredictionError } = await supabase.from("ai_predictions").insert({
      brokerage_id: offerBrokerageId,
      prediction_type: "winning_offer",
      entity_type: "property",
      entity_id: data.propertyMlsId,
      prediction_value: offerStrategy.data,
      confidence_score: offerStrategy.data.winningOfferStrategy?.confidence || 0.5,
      model_version: "v1.0",
    })
    if (offerPredictionError) {
      console.error("[ai-predictions] ai_predictions (winning offer) insert refused:", offerPredictionError.message)
    }

    return {
      success: true,
      strategy: offerStrategy.data,
    }
  } catch (error) {
    console.error("[v0] Error in predictWinningOffer:", error)
    throw new Error("Offer analysis failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.winning_offer.generate", actor: { type: "user", userId: session.userId }, subject: { type: "user", id: session.userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => { if ("strategy" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// AI NEGOTIATION ADVISOR
// ============================================

export async function aiNegotiationAdvisor(data: {
  transactionId: string
  scenario: "initial_offer" | "counteroffer" | "inspection_repairs" | "appraisal_gap" | "final_negotiations"
  currentOffer?: number
  listPrice?: number
  inspectionIssues?: any[]
}) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  const s2NegotiationTenant = requirePredictionTenant(session)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // The error is destructured because this row is now the TENANT ANCHOR for the
  // insight written below, and supabase-js RESOLVES a refused read — a refusal
  // and "no such transaction" arrive identically if only `data` is read.
  //
  // The `contacts(*)` embed this list used to carry made every call fail.
  // `transactions` has THREE foreign keys to `contacts` (transactions_contact_id_fkey,
  // transactions_buyer_contact_id_fkey, transactions_seller_contact_id_fkey), so a
  // bare `contacts(...)` embed is unresolvable and PostgREST refuses the WHOLE
  // request with PGRST201. The guard above then threw "the transaction lookup was
  // refused" on every negotiation, for transactions that exist.
  //
  // Removed rather than disambiguated: nothing here reads `transaction.contacts`,
  // so there is no party it could mean. If the negotiation prompt ever needs our
  // client by name, add `contacts!transactions_contact_id_fkey(first_name, last_name)`
  // — contact_id is the side WE represent (lib/transactions/offer-bridge.ts:302) —
  // and never a bare or starred `contacts(...)`.
  const { data: transaction, error: negotiationTxnError } = await supabase
    .from("transactions")
    .select(
      `
      *,
      transaction_lenders(*),
      transaction_inspections(*)
    `,
    )
    .eq("id", data.transactionId)
    .eq("brokerage_id", s2NegotiationTenant)
    .maybeSingle()

  if (negotiationTxnError) {
    throw new Error(
      `aiNegotiationAdvisor: the transaction lookup was refused (${negotiationTxnError.message}). This is a refusal, not a missing transaction.`,
    )
  }
  if (!transaction) {
    throw new Error("Transaction not found")
  }

  // TENANT ANCHOR — transaction → brokerage_id. The strategy is about this deal,
  // so the insight belongs to the deal's tenant.
  const negotiationBrokerageId = (transaction.brokerage_id as string | null) ?? null

  const prompt = `You are a master real estate negotiator AI. Provide winning negotiation strategy:

Scenario: ${data.scenario}
Property: ${transaction.property_address || "Unknown"}
List Price: $${data.listPrice?.toLocaleString() || transaction.purchase_price?.toLocaleString() || "Unknown"}
${data.currentOffer ? `Current Offer: $${data.currentOffer.toLocaleString()}` : ""}

Financing: ${transaction.transaction_lenders?.[0]?.loan_type || "Unknown"}
${data.inspectionIssues ? `Inspection Issues: ${JSON.stringify(data.inspectionIssues)}` : ""}

Provide strategic negotiation advice:

{
  "recommendedOffer": {
    "amount": 445000,
    "reasoning": "Property overpriced by 3%, been on market 45 days, seller shows motivation.",
    "negotiatingRoom": 10000,
    "walkAwayPrice": 455000
  },
  "negotiationTactics": [
    {
      "tactic": "Create urgency",
      "script": "They're viewing 2 other properties this weekend - need response by Monday"
    }
  ],
  "counterofferStrategy": {
    "if_they_counter_at": {
      "465000": "Accept immediately - great deal",
      "475000": "Counter at $460k, cite comparables",
      "485000": "Hold firm or walk - overpriced"
    }
  },
  "winProbability": 0.82,
  "recommendedApproach": "Start reasonable, emphasize buyer strengths, be prepared to walk if unrealistic"
}`

  try {
    const strategy = await generateAIJSON(prompt)

    if (!strategy.data) {
      throw new Error("No negotiation strategy was returned")
    }

    // Save negotiation strategy
    if (!negotiationBrokerageId) {
      console.error(
        `[ai-predictions] aiNegotiationAdvisor: transaction ${data.transactionId} carries no brokerage_id — negotiation insight NOT written rather than written untenanted`,
      )
    } else {
      const { error: negotiationInsightError } = await supabase.from("ai_insights").insert({
        brokerage_id: negotiationBrokerageId,
        insight_type: "recommendation",
        entity_type: "transaction",
        entity_id: data.transactionId,
        insight_title: `Negotiation Strategy: ${data.scenario}`,
        insight_description: strategy.data.recommendedApproach,
        actionable_steps: strategy.data.negotiationTactics?.map((t: any) => t.script) || [],
        priority: "high",
        estimated_impact: {
          win_probability: strategy.data.winProbability,
          potential_savings: (data.listPrice || 0) - (strategy.data.recommendedOffer?.amount || 0),
        },
      })
      if (negotiationInsightError) {
        console.error("[ai-predictions] ai_insights (negotiation) insert refused:", negotiationInsightError.message)
      }
    }

    return {
      success: true,
      strategy: strategy.data,
    }
  } catch (error) {
    console.error("[v0] Error in aiNegotiationAdvisor:", error)
    throw new Error("Negotiation analysis failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.negotiation.advise", actor: { type: "user", userId: session.userId }, subject: { type: "transaction", id: data.transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { scenario: data.scenario } }, ledgered).then((r) => { if ("strategy" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// MARKET SHIFT PREDICTION
// ============================================

/**
 * MERGED IN (from the AI Toolkit's Market Trend Predictor, previously a stub
 * that returned the literal string "Market trend predictions"): `propertyType`.
 * The Toolkit's form has always collected it and had nowhere to send it.
 * Optional and additive — both existing UI callers pass city/state only and are
 * unchanged; omitted, the prediction stays city-wide exactly as before.
 */
export async function predictMarketShift(data: {
  city: string
  state: string
  /** e.g. "single-family" | "condo" | "townhouse" | "multi-family" | "luxury". */
  propertyType?: string
}) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  requirePredictionTenant(session)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  // ONE tenant resolve for the whole function: the same brokerage whose IDX feed is
  // read below is the brokerage the alert row and the affected-contact sweep are
  // filed under. This used to resolve the session a second time, further down, and
  // two independent resolves of the same thing are two things that can disagree.
  const { client: idxClient, brokerageId: shiftBrokerageId } =
    await idxForCallerBrokerage("predictMarketShift")

  // Get current inventory. This is the BROKERAGE'S OWN IDX-enabled active listings
  // in the city, not the whole market's inventory — the prompt below says so.
  const currentListings = await idxClient.searchActiveListings({ city: data.city, state: data.state })

  // Average DOM over the listings that actually report one. The previous expression
  // divided by `(length || 1)`, so an empty feed produced a confident "Average DOM: 0"
  // — a fabricated market fact. No reported DOM now reads as unavailable.
  const domValues = currentListings
    .map((l) => l.daysOnMarket)
    .filter((d): d is number => typeof d === "number")
  const avgDom =
    domValues.length > 0
      ? Math.round(domValues.reduce((sum, d) => sum + d, 0) / domValues.length)
      : null

  // The segment is stated as a FOCUS, not as a filter on the snapshot below:
  // the listing count and DOM are city-wide across the brokerage's feed and are
  // NOT re-computed per property type, so claiming they describe the segment
  // would be the same class of fabricated market fact the DOM average above was
  // fixed for.
  const segmentLine = data.propertyType?.trim()
    ? `\nSegment of interest: ${data.propertyType.trim()} properties. The snapshot below is CITY-WIDE across all property types and was not filtered to this segment — treat the segment as the lens for your prediction, and say so where a segment-specific figure would be needed.\n`
    : ""

  const prompt = `You are a real estate market economist AI. Predict market shifts.

Market: ${data.city}, ${data.state}
${segmentLine}

Current Snapshot — SCOPE WARNING: this count is this brokerage's own IDX-enabled
active listings in the city, NOT total market inventory. Do not present it as the
market's inventory level or compute market share from it.
- Brokerage active listings in ${data.city}: ${currentListings.length}
- Average days on market across those listings: ${
    avgDom != null
      ? `${avgDom} (from ${domValues.length} of ${currentListings.length} listings that report DOM)`
      : "not available — no listing in this feed reports days on market"
  }

No independent inventory, absorption or price-history series is available to this
call. Where your prediction would depend on one, say what you would need rather
than asserting a figure.

Predict for next 90 days:

{
  "prediction": {
    "direction": "shifting_to_buyer",
    "confidence": 0.78,
    "timeframe": "30-60 days",
    "magnitude": "moderate"
  },
  "factors": [
    {"factor": "Inventory increasing 15% month-over-month", "impact": "negative_for_sellers"}
  ],
  "predictions": {
    "medianPrice60Days": 458000,
    "priceChange": "-1.5%",
    "daysOnMarket60Days": 42,
    "marketType": "balanced_to_buyer"
  },
  "actionableIntelligence": {
    "forSellers": ["List NOW before shift becomes obvious"],
    "forBuyers": ["Wait 30 days for better negotiating position"],
    "forAgents": ["Advise seller clients to list immediately"]
  }
}`

  try {
    const prediction = await generateAIJSON(prompt)

    if (!prediction.data) {
      throw new Error("Market prediction failed")
    }

    // Save prediction. pass 14: predictive_market_alerts was a PHANTOM table —
    // consolidated onto the real trend_alerts ledger (brokerage-scoped).
    if (shiftBrokerageId) {
      const conf = prediction.data.prediction?.confidence || 0.5
      await bestEffort(supabase.from("trend_alerts").insert({
        brokerage_id: shiftBrokerageId,
        alert_type: "market_shift_prediction",
        alert_message: `${data.city}, ${data.state}: ${prediction.data.prediction?.direction ?? "shift"} predicted (${prediction.data.prediction?.timeframe ?? "near term"}, confidence ${(conf * 100).toFixed(0)}%)`,
        severity: conf >= 0.7 ? "high" : "medium",
        source_table: "ai_market_prediction",
        is_resolved: false,
      }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")
    }

    // Create insights for affected leads — tenant anchor (scope burn-down):
    // only the caller's own brokerage's contacts get insights.
    let leads: { id: string }[] | null = null
    if (shiftBrokerageId) {
      const { data: leadRows } = await supabase
        .from("contacts")
        .select("id")
        .eq("brokerage_id", shiftBrokerageId)
        .eq("city", data.city)
        .limit(50)
      leads = leadRows
    }

    if (prediction.data.prediction?.direction?.includes("buyer") && leads && shiftBrokerageId) {
      for (const lead of leads) {
        // TENANT: `shiftBrokerageId`, the single resolve made at the top of this
        // action. The contacts above were selected with `.eq("brokerage_id",
        // shiftBrokerageId)`, so these rows cannot span tenants and the anchor is
        // not re-resolved per row.
        const { error: shiftInsightError } = await supabase.from("ai_insights").insert({
          brokerage_id: shiftBrokerageId,
          insight_type: "opportunity",
          entity_type: "lead",
          entity_id: lead.id,
          agent_id: await resolveInsightOwnerAgentId(supabase, "lead", lead.id),
          insight_title: "Market Shift Detected - Act Now",
          insight_description: `AI predicts ${data.city} market shifting in ${prediction.data.prediction?.timeframe}.`,
          actionable_steps: prediction.data.actionableIntelligence?.forSellers || [],
          priority: "high",
          estimated_impact: { timing_advantage: "Critical" },
        })
        if (shiftInsightError) {
          console.error("[ai-predictions] ai_insights (market shift) insert refused:", shiftInsightError.message)
        }
      }
    }

    return {
      success: true,
      prediction: prediction.data,
    }
  } catch (error) {
    console.error("[v0] Error in predictMarketShift:", error)
    throw new Error("Market prediction failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.market_shift.generate", actor: { type: "user", userId: session.userId }, subject: { type: "user", id: session.userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => { if ("prediction" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// MARKET ARBITRAGE FINDER
// ============================================

export async function findMarketArbitrage(data: { city: string; state: string; agentId: string }) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  await requirePredictionAgent(data.agentId)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  // TOMBSTONE (wave 81 lane B, CLAUDE.md §1.3): `new BatchDataClient()` stood here with
  // NO call on it — a dead instantiation that kept this file on the direct-BatchData-reach
  // list (scripts/enrichment-one-rail-guard.ts blind spots). The arbitrage sweep reads the
  // IDX feed + market_data only; a property-facts need here rides
  // lib/ai-isa/property-lookup-rail.ts (never a bare BatchData client).
  // WAVE 82 lane A (owner: "is there another capability that takes the ai predictions place?
  // you can't just remove a capability"): NOTHING was removed — the deleted line was an unused
  // variable (no `batchData.` call existed at 2f4ed0fe). All 23 exports of this file are
  // byte-identical in signature before and after wave 81 and still reach 18 UI importers; this
  // file IS the survivor, and findMarketArbitrage keeps its IDX + market_data sweep unchanged.

  // `data.agentId` is a caller-supplied parameter and is NOT the tenant: it is
  // only used to narrow the investor sweep below. The IDX account — and the
  // TENANT ANCHOR for every ai_insights row this writes — is resolved from the
  // SESSION, once, and idxForCallerBrokerage refuses rather than returning null.
  const { client: idxClient, brokerageId: arbBrokerageId } =
    await idxForCallerBrokerage("findMarketArbitrage")

  // Get all active listings the brokerage's IDX feed carries for this city.
  const activeListings = await idxClient.searchActiveListings({ city: data.city })

  // The sold side. This used to be a SECOND getProperties call with status:"sold"
  // — which returned the IDENTICAL array as the active call, and the prompt then
  // rendered `SOLD $${sale.soldPrice}` (a field active listings do not have) as
  // "SOLD $undefined" for every row, while telling the model the same properties
  // were simultaneously the current inventory AND the recent sales.
  //
  // IDX cannot serve sold comps from a bare API key. The real recent-sales
  // observation is the market_data table (writer: lib/intelligence/
  // market-insight-generator.ts). It may legitimately have no row for this city
  // yet — in that case the prompt below says there is no benchmark, rather than
  // inventing one.
  const { data: marketRow, error: marketError } = await supabase
    .from("market_data")
    .select("median_sale_price, sold_listings_30d, avg_days_on_market, list_to_sale_ratio, data_date")
    .eq("city", data.city)
    .eq("state", data.state)
    .order("data_date", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (marketError) {
    console.error("[v0] findMarketArbitrage: market_data read refused:", marketError.message)
  }
  const soldBenchmark = marketError ? null : marketRow

  const soldBenchmarkBlock = soldBenchmark
    ? `Recent-sales benchmark for ${data.city}, ${data.state} (observed ${soldBenchmark.data_date}):
- Median sale price: ${soldBenchmark.median_sale_price != null ? `$${Number(soldBenchmark.median_sale_price).toLocaleString()}` : "not available"}
- Homes sold in last 30 days: ${soldBenchmark.sold_listings_30d ?? "not available"}
- Average days on market: ${soldBenchmark.avg_days_on_market ?? "not available"}
- List-to-sale ratio: ${soldBenchmark.list_to_sale_ratio ?? "not available"}

This is an AREA-LEVEL benchmark, not a set of individual comparable sales. You
cannot adjust it for a specific property's condition, lot or finish level.`
    : `Recent-sales benchmark: NOT AVAILABLE. No recent-sales observation exists for
${data.city}, ${data.state}, and this system holds NO individual sold comparables —
the IDX feed serves active listings only.

Therefore: do NOT claim any listing is "below comparable sales", do not state an
estimated market value, and do not produce a profit or ROI figure — every one of
those requires sold data you do not have. Scope your analysis to what LIST PRICES
ALONE can support: relative price-per-square-foot within this list, unusually long
days on market, and outliers versus the rest of this same list. Say plainly in
"marketInsights" that no recent-sales benchmark was available and that the
opportunities are list-price-relative only.`

  const listingBlock =
    activeListings.length > 0
      ? activeListings
          .slice(0, 20)
          .map((listing) => {
            const ppsf =
              listing.price != null && listing.squareFeet
                ? `$${Math.round(listing.price / listing.squareFeet)}`
                : "not available"
            return `
${listing.address || "(address not published)"}${listing.mlsNumber ? ` [MLS ${listing.mlsNumber}]` : ""}: ${listing.price != null ? `$${listing.price.toLocaleString()}` : "list price not available"}
${listing.bedrooms ?? "?"}bd/${listing.bathrooms ?? "?"}ba, ${listing.squareFeet != null ? `${listing.squareFeet} sqft` : "sqft not available"}
DOM: ${listing.daysOnMarket ?? "not available"}
Price/sqft: ${ppsf}
`
          })
          .join("\n")
      : "(no active listings returned for this city — there is nothing to analyze)"

  const prompt = `You are an AI investment analyzer. Find underpriced properties.

SCOPE: the listings below are this brokerage's own IDX-enabled active listings in
${data.city}, not the whole market. Never assert a fact you were not given.

Active listings supplied: ${activeListings.length}

Analyze active listings:
${listingBlock}

${soldBenchmarkBlock}

Find up to 10 opportunities, using ONLY what is above:
- Priced low relative to the other listings here${soldBenchmark ? " and to the area median sale price" : ""}
- Show seller motivation (high days on market)
- Return an empty "opportunities" array if the data above does not support any.
- Leave any numeric field you cannot derive from the data above as null. Do not guess.

Shape only — every value below is illustrative. Fill each field from the data
above or set it to null. "estimatedValue", "belowMarket", "belowMarketPercent",
"investIn", "sellAt", "profit" and "roi" are only fillable when a recent-sales
benchmark was supplied; otherwise they are null. Never quote a property's
condition or renovation need — nothing above reports it.

{
  "opportunities": [
    {
      "mlsId": "...",
      "address": "123 Oak St",
      "listPrice": 385000,
      "estimatedValue": null,
      "belowMarket": null,
      "belowMarketPercent": null,
      "reasoning": [
        "Lowest price/sqft of the listings supplied",
        "Listed 60 days - longest days on market in this set"
      ],
      "investmentPotential": {
        "buyAt": 385000,
        "investIn": null,
        "sellAt": null,
        "profit": null,
        "roi": null,
        "timeline": null
      },
      "buyerTypes": ["investor", "first_time_with_vision"],
      "urgency": "medium",
      "competitionLevel": "unknown",
      "actionRequired": "Tour before advising an offer - no sold comparables available"
    }
  ],
  "marketInsights": {
    "total_mispriced": 0,
    "avg_opportunity": null,
    "data_limitations": "State here exactly which inputs were unavailable (e.g. no recent-sales benchmark, no condition data, brokerage-only listing set).",
    "best_neighborhoods": []
  }
}`

  try {
    const arbitrageData = await generateAIJSON(prompt)

    if (!arbitrageData.data) {
      throw new Error("Arbitrage analysis failed")
    }

    const arbitrage = arbitrageData.data

    // Save opportunities to database
    for (const opp of arbitrage.opportunities || []) {
      // ai_insights has no insight_data column → fold the payload into estimated_impact
      // (jsonb). entity_id is uuid; opp.mlsId is an MLS string → keep it in the payload, not entity_id.
      //
      // "% Below Market" is only sayable when a recent-sales benchmark existed.
      // Without one the model returns nulls, and the title/description must not
      // render "null% Below Market" / "$undefined below market value" as if a
      // comparison had been made.
      const belowPct = typeof opp.belowMarketPercent === "number" ? opp.belowMarketPercent : null
      const belowAmt = typeof opp.belowMarket === "number" ? opp.belowMarket : null
      // TENANT: `arbBrokerageId`. This row has NO entity_id (the opportunity is
      // an MLS string, not a uuid), so there is no record to resolve a tenant
      // through — the anchor is the session brokerage whose own IDX feed these
      // listings came out of, which is exactly whose opportunity this is.
      const { error: arbInsightError } = await supabase.from("ai_insights").insert({
        brokerage_id: arbBrokerageId,
        insight_type: "opportunity",
        entity_type: "property",
        insight_title:
          belowPct != null
            ? `Hidden Gem: ${belowPct}% Below Market`
            : `Possible Value: ${opp.address ?? "listing"} (no sold comparables available)`,
        insight_description:
          belowAmt != null
            ? `${opp.address} - $${belowAmt.toLocaleString()} below market value`
            : `${opp.address ?? "Listing"} - flagged on list price alone; no recent-sales benchmark was available for ${data.city}, ${data.state}, so no below-market figure can be stated.`,
        actionable_steps: [opp.actionRequired],
        priority: opp.urgency === "high" ? "critical" : "high",
        estimated_impact: {
          potential_profit: opp.investmentPotential?.profit,
          roi: opp.investmentPotential?.roi,
          mls_id: opp.mlsId,
          opportunity: opp,
        },
      })
      if (arbInsightError) {
        console.error("[ai-predictions] ai_insights (arbitrage) insert refused:", arbInsightError.message)
      }
    }

    // Find and alert investor clients. TENANT-SCOPED, for the same reason
    // predictMarketShift's contact sweep is: without it the escape in the
    // contacts tenant policy can return another brokerage's untenanted contact,
    // and the loop below would then stamp THIS tenant onto a row about THAT
    // one's client. A wrong tenant is worse than no tenant.
    const { data: investors, error: investorsError } = await supabase
      .from("contacts")
      .select("id, email, first_name, last_name")
      .eq("brokerage_id", arbBrokerageId)
      .eq("agent_id", data.agentId)
      .eq("city", data.city)
      .contains("tags", ["investor"])
      .limit(50)

    if (investorsError) {
      console.error("[ai-predictions] findMarketArbitrage: investor sweep refused:", investorsError.message)
    }

    // Create alerts for investor clients
    if (investors && investors.length > 0) {
      for (const investor of investors) {
        // Same single resolve as the property rows above; the sweep that produced
        // `investors` is already pinned to it, so these rows cannot span tenants.
        const { error: investorInsightError } = await supabase.from("ai_insights").insert({
          brokerage_id: arbBrokerageId,
          insight_type: "opportunity",
          entity_type: "lead",
          entity_id: investor.id,
          agent_id: await resolveInsightOwnerAgentId(supabase, "lead", investor.id),
          insight_title: `${arbitrage.opportunities?.length || 0} Investment Opportunities in ${data.city}`,
          insight_description: `Found ${arbitrage.opportunities?.length || 0} underpriced properties perfect for investors`,
          actionable_steps: [
            "Send personalized investment report",
            "Schedule property tour for top 3 opportunities",
            "Prepare ROI analysis for each property",
          ],
          priority: "high",
          estimated_impact: {
            // null, not 0 — without a recent-sales benchmark there is no
            // per-deal figure, and a stored 0 reads as a measured zero.
            avg_profit_per_deal:
              typeof arbitrage.marketInsights?.avg_opportunity === "number"
                ? arbitrage.marketInsights.avg_opportunity
                : null,
            total_opportunities: arbitrage.opportunities?.length || 0,
            recent_sales_benchmark_available: soldBenchmark != null,
          },
        })
        if (investorInsightError) {
          console.error("[ai-predictions] ai_insights (investor alert) insert refused:", investorInsightError.message)
        }
      }
    }

    return {
      success: true,
      opportunities: arbitrage.opportunities || [],
      marketInsights: arbitrage.marketInsights,
      investorClientsAlerted: investors?.length || 0,
      message: `Found ${arbitrage.opportunities?.length || 0} hidden gems! Alerted ${investors?.length || 0} investor clients.`,
    }
  } catch (error) {
    console.error("[v0] Error in findMarketArbitrage:", error)
    throw new Error("Market arbitrage detection failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.market_arbitrage.find", actor: { type: "user", userId: session.userId }, subject: { type: "user", id: session.userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: data.agentId } }, ledgered).then((r) => { if ("opportunities" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// CLIENT CHURN DETECTION
// ============================================

export async function detectClientChurn(leadId: string) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  const churnTenant = requirePredictionTenant(session)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // Fetch lead without embedded joins — lead_behavioral_data, chat_sessions,
  // communications, and showings are not FK-registered on leads/contacts in PostgREST.
  // Both reads run INSIDE the session's tenant (lane 155S2): another tenant's id finds nothing.
  const { data: lead, error } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .eq("brokerage_id", churnTenant)
    .maybeSingle()

  let resolvedLead: Record<string, any> | null = lead ?? null
  if (error || !lead) {
    // Try contacts table as fallback
    const { data: contact } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", leadId)
      .eq("brokerage_id", churnTenant)
      .maybeSingle()

    if (!contact) {
      // The lookup above reads CONTACTS. "Lead not found" sent the reader to a
      // different table and a different business object — this OS keeps leads
      // and contacts deliberately separate.
      throw new Error("Contact not found")
    }
    resolvedLead = contact
  }

  if (!resolvedLead) throw new Error("Lead not found")

  // TENANT ANCHOR — the row this analysis is about, whichever class it resolved
  // to. Both `leads` and `contacts` carry their own brokerage_id (leads NOT NULL,
  // contacts nullable) and `resolvedLead` was selected with `*`, so this is the
  // record's own tenant, not a caller's.
  const churnBrokerageId = (resolvedLead.brokerage_id as string | null) ?? null

  const daysInPipeline = Math.floor((Date.now() - new Date(resolvedLead.created_at).getTime()) / (1000 * 60 * 60 * 24))
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000

  const recentCommunications = (resolvedLead.communications || []).filter(
    (c: any) => new Date(c.created_at).getTime() > thirtyDaysAgo,
  )
  const recentBehavior = (resolvedLead.lead_behavioral_data || []).filter(
    (b: any) => new Date(b.occurred_at).getTime() > thirtyDaysAgo && b.event_type === "property_view",
  )

  const prompt = `You are an AI churn detection expert. Analyze client engagement:

Lead: ${resolvedLead.first_name} ${resolvedLead.last_name}
Days in Pipeline: ${daysInPipeline}

Recent Activity (30 days):
- Communications: ${recentCommunications.length}
- Property Views: ${recentBehavior.length}
- Last Contact: ${resolvedLead.last_contact_date || "Never"}
- Showings: ${resolvedLead.showings?.length || 0}

Detect churn risk and provide save strategy:

{
  "churnRisk": "high",
  "churnProbability": 0.72,
  "timeToChurn": "7-14 days",
  "warningSignals": [
    {"signal": "Email engagement dropped 60%", "severity": "high"},
    {"signal": "No property views in 18 days", "severity": "high"}
  ],
  "likelyReasons": [
    "Working with another agent",
    "Timeline changed",
    "Budget concerns"
  ],
  "saveStrategy": {
    "immediate": [
      "Personal phone call (don't text/email)",
      "Acknowledge their silence: 'I noticed you've been quiet - everything okay?'",
      "Reset expectations: 'No pressure, just want to make sure you have what you need'"
    ],
    "themFirstApproach": "It seems like we might not be finding what you're looking for. Your happiness is what matters - let's recalibrate together.",
    "doNot": ["Don't be pushy", "Don't guilt trip"]
  },
  "saveProbability": 0.45
}`

  try {
    const churnAnalysis = await generateAIJSON(prompt)

    if (!churnAnalysis.data) {
      throw new Error("Churn analysis failed")
    }

    const result = churnAnalysis.data

    if (result.churnRisk === "high") {
      if (!churnBrokerageId) {
        console.error(
          `[ai-predictions] detectClientChurn: record ${leadId} carries no brokerage_id — churn insight NOT written rather than written untenanted`,
        )
      } else {
        const { error: churnInsightError } = await supabase.from("ai_insights").insert({
          brokerage_id: churnBrokerageId,
          insight_type: "risk",
          entity_type: "lead",
          entity_id: leadId,
          agent_id: await resolveInsightOwnerAgentId(supabase, "lead", leadId),
          insight_title: "CLIENT CHURN RISK - Act Now",
          insight_description: `${resolvedLead?.first_name ?? "Client"} showing signs of disengagement. ${result.timeToChurn} to potential churn.`,
          actionable_steps: result.saveStrategy?.immediate || [],
          priority: "critical",
          estimated_impact: {
            save_probability: result.saveProbability,
          },
        })
        if (churnInsightError) {
          console.error("[ai-predictions] ai_insights (churn) insert refused:", churnInsightError.message)
        }
      }
    }

    return {
      success: true,
      analysis: result,
    }
  } catch (error) {
    console.error("[v0] Error in detectClientChurn:", error)
    throw new Error("Churn detection failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.client_churn.detect", actor: { type: "user", userId: session.userId }, subject: { type: "lead", id: leadId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => { if ("analysis" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// SHOWING ROUTE OPTIMIZER
// ============================================

/**
 * The vendor-ledger lane a showing-route property lookup spends under.
 *
 * NOT `buyer_search`, which is the RentCast readers' default and the lane a
 * buyer's AREA search files under. Touring a shortlist the buyer has ALREADY
 * saved is a different lane with a different cost shape, and RentCast metering
 * used to hard-code `buyer_search` on every reader — so the one question the
 * vendor ledger exists to answer ("what is this spend actually going to?") had a
 * single possible answer and it was wrong for most calls.
 */
const SHOWING_ROUTE_SYSTEM_SOURCE = "showing_route"

/**
 * Minutes at each home. The same default `createTourPlan` writes into
 * `tour_stops.suggested_duration_minutes`, so the shortlist's clock and the tour
 * the agent turns it into agree instead of disagreeing by construction.
 */
const SHOWING_VISIT_MINUTES = 30

// STILL UNWIRED, AND THE READER IS ALREADY BUILT.
//
// app/crm/contacts/[contactId]/page.tsx:224 renders an "AI Showing Plan" card off
// smart_showing_recommendations and is complete — it even handles both target
// classes (contact_id directly, or any of the contact's leads). This function is
// the ONLY writer of that table, and it has no caller, so the card has never had a
// row to show. That reader lives on app/crm/**, which is outside the surface set
// this pass may edit, so the wire is left for the pass that owns it.
//
// TWO DEFECTS FIXED SO IT IS WIREABLE WHEN THAT HAPPENS:
//   · brokerage_id was omitted. smart_showing_recommendations_select is
//     `is_platform_admin() OR has_brokerage_access(brokerage_id)`, and
//     has_brokerage_access(NULL) is false — so every row this wrote would have been
//     unreadable by everyone, including the agent who asked for the route. A
//     write-only table wearing the costume of a working one.
//   · the insert's error was never destructured, so a refusal returned
//     `{ success: true }` with the route rendered on screen and nothing stored.
//
// CONTACTS ONLY — OWNER RULING. The route is built from a paid property feed, so
// the identity is resolved against contacts BEFORE any provider exists, and a
// non-contact is refused rather than served. The parameter is named for the
// class it now holds; it previously carried an unchecked id straight into the
// row's other-class column.
//
// ─── THE SOURCE IS NO LONGER IDX-ONLY — OWNER RULING (this wave) ─────────────
// "smart showing routes only looks at idx broker which is only set by the users
//  if they have an account, we are defaulting the platform provider rentcast
//  functionality."
//
// This function used to open with `IDXBrokerClient.forBrokerage(...)` and resolve
// every saved home through `searchProperties`. IDX Broker is TENANT-SETTABLE
// (lib/providers/tenancy-matrix.ts: `tenant_optional_key`), so for the tenants who
// never connected one — the majority, by construction — the feed resolved nothing
// and the planner silently produced a route over zero homes. A source that most
// tenants do not have is not a default.
//
// RentCast is the PLATFORM default (same matrix, `platform_metered`: one platform
// account serving every tenant, per-tenant metered and budget-gated, never
// user-connectable), and a tenant's own IDX feed "changes which SOURCE answers a
// listing search". So the precedence is the one the product already has, asked
// through the modules that already own it — there is no second cascade here:
//
//   lib/property/rentcast-eligibility.ts  → THE one gate. Answers, in order:
//        has this tenant connected their OWN IDX Broker feed / could we not tell /
//        is the platform key set / is the vendor budget exhausted — and names
//        which one said no.
//   lib/property/listing-source.ts        → THE one selector. CONNECTION decides,
//        not result counts: IDX when the tenant owns a feed, RentCast otherwise.
//
// The tiers are EXCLUSIVE, exactly as lib/property/external-listings-search.ts
// states them: a connected IDX feed that returns nothing for a home returns
// nothing. It does not fall through to RentCast, because the ruling turns on the
// CONNECTION and not on what the connection returned.
//
// ─── ONE ENGINE FOR ROUTE ORDER AND DRIVE TIME — DRIFT COLLAPSE (this wave) ──
// Owner ruling, verbatim: "you have smart showing route but there is also tour
// planning which was what we built originally. you have to be careful and not
// create more drifts we are trying to solve."
//
// This function used to ask a language model for the stop ORDER, the arrival
// TIMES and `totalDriveTime`, and filed those numbers in
// smart_showing_recommendations while the product's REAL route engine —
// lib/kernel/tour-optimizer.ts, older, wired, and computing actual geometry —
// answered the same question for tours. Two engines, two answers, one fact.
//
// THE SURVIVOR IS THE KERNEL (§1: merge onto the survivor, then delete the
// duplicate). Order, per-leg drive minutes and arrival times now come from
// `sequenceStopsByDriveTime` / `recomputeStopTimes` over coordinates the FREE
// Nominatim geocoder actually resolved, with the kernel's honest degradation:
// a home the geocoder cannot place keeps its entered position and carries NO
// drive time, and `total_drive_time` is written NULL rather than 0 when not one
// leg could be measured — "we could not measure the driving" and "there is no
// driving" must not render as the same badge.
//
// WHAT STAYS DISTINCT, AND IS WHY THIS FUNCTION SURVIVES AT ALL: the tour lane
// plans an AGREED tour out of rows the agent has already chosen; this one
// resolves a buyer's saved homes against whichever property source serves the
// tenant, reports the ones no source could answer, and says WHY each home is
// worth seeing. The model is still asked for that — the talking points, the
// order rationale, the post-showing plan — and for nothing that has a number.
//
// AND IT HANDS OFF RATHER THAN RE-IMPLEMENTING: the row this writes carries the
// start time and start address, so `createTourFromShowingRecommendation`
// (app/actions/tour-planner.ts) can turn the shortlist into a real tour —
// tours + tour_stops + showings — and re-run the same kernel optimizer over it.
//
// HONEST ABOUT WHAT IT COULD NOT RESOLVE. A home the chosen source cannot answer
// is REPORTED by address, never dropped — the planner already refuses to hide a
// saved home it cannot look up (it renders those un-selectable) and this keeps
// that discipline on the server side, where the provider actually answers. And a
// budget refusal is surfaced as a REFUSAL: `resolveRentcastEligibility` returns
// `budget_exhausted` with its own sentence, and this function returns that
// sentence instead of building a plan over an empty list, because "the platform
// paused paid property data this month" and "this buyer's homes are not for sale"
// must never render as the same screen.
export async function optimizeShowingRoute(data: {
  contactId: string
  /**
   * The buyer's saved homes, each carrying BOTH identifiers, because the two
   * sources resolve by different ones: an IDX feed takes a free-text query and an
   * MLS number is the precise form of it, while RentCast resolves a POSTAL
   * ADDRESS. Sending only the IDX query (what this action used to take) would
   * leave every MLS-numbered saved home unresolvable the moment RentCast — the
   * default — is the source.
   */
  properties: Array<{
    /** MLS number when the saved home has one, else its address. Never empty. */
    idxQuery: string
    /** "123 Main St, Austin, TX" — null when the saved home carries no address. */
    address: string | null
    /** What to call this home in a report about homes that could not be resolved. */
    label: string
  }>
  preferredDate: string
  startLocation: string
  /**
   * "HH:MM" — when the day starts. REQUIRED by the clock walk that produces
   * arrival times, and by `createTourPlan` if the agent turns this shortlist
   * into a tour. Unparseable input yields NO arrival times rather than invented
   * ones (lib/kernel/tour-optimizer.ts:recomputeStopTimes returns an empty map).
   */
  startTime: string
}) {
  const supabase = await createClient()
  // WAVE 155 (lane 155S2): THE SESSION FIRST — the contact was read (with no tenant predicate) before any caller was
  // resolved. Now the session tenant gates, and the contact is read inside it.
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const routeSessionTenant = requirePredictionTenant(await sessionOf())

  // THE IDENTITY FIRST, THE PROVIDER SECOND.
  const { data: routeContact, error: routeContactError } = await supabase
    .from("contacts")
    .select("id")
    .eq("id", data.contactId)
    .eq("brokerage_id", routeSessionTenant)
    .maybeSingle()
  if (routeContactError) {
    throw new Error(
      `optimizeShowingRoute: the contact lookup was refused (${routeContactError.message}). A refusal is not a missing record — no showing route is built and no property feed is read.`,
    )
  }
  if (!routeContact) {
    throw new Error(
      "optimizeShowingRoute: no contact carries that id. Showing routes are built for contacts only; an unconverted record has to be promoted first.",
    )
  }

  const { data: { user: routeCaller } } = await supabase.auth.getUser()
  if (!routeCaller) throw new Error("No signed-in caller")
  const { data: routeCallerRow, error: routeCallerError } = await supabase
    .from("users")
    .select("brokerage_id, team_id")
    .eq("id", routeCaller.id)
    .maybeSingle()
  if (routeCallerError) throw new Error(`Caller lookup failed: ${routeCallerError.message}`)
  const routeBrokerageId = routeCallerRow?.brokerage_id as string | undefined
  if (!routeBrokerageId) throw new Error("No brokerage on this account")
  // This function had ALREADY resolved its tenant for the row it writes; the
  // provider lane now uses THAT resolve rather than deriving the owner a second,
  // different way. `routeCaller.id` is a users.id, which is what the agent tier of
  // the ownership cascade is keyed on — `agents.id` and `contacts.id` are disjoint
  // spaces and neither is ever substituted for it.
  const routeTeamId = (routeCallerRow?.team_id as string | null | undefined) ?? null

  // ── WHICH SOURCE ANSWERS THIS TENANT'S LOOKUP ────────────────────────────────
  // ONE gate, ONE selector — both already own this question for the rest of the
  // property lane. The gate is asked at the FULLEST scope this caller holds
  // (agent → team → brokerage), so an agent who connected their own IDX Broker
  // account is seen; a gate asked only at brokerage scope cannot see that tier and
  // would spend the platform's RentCast against the ruling.
  const { resolveRentcastEligibility } = await import("@/lib/property/rentcast-eligibility")
  const { resolveListingSource } = await import("@/lib/property/listing-source")
  const routeEligibility = await resolveRentcastEligibility({
    brokerageId: routeBrokerageId,
    agentUserId: routeCaller.id,
    teamId: routeTeamId,
  })
  const routeSource = resolveListingSource({
    hasIdx: routeEligibility.idx.status === CREDENTIAL_FOUND,
    hasRentcast: routeEligibility.eligible,
  })

  interface RouteHome { address: string; listPrice: number | null; propertyType: string | null }
  const properties: RouteHome[] = []
  const unresolved: Array<{ home: string; why: string }> = []

  // NEITHER SOURCE CAN SERVE THIS TENANT — REFUSE, DO NOT PLAN.
  // `routeEligibility.detail` is one plain sentence naming WHICH question said no:
  // the platform key is unset, the vendor budget is exhausted for the month, or the
  // IDX check itself was unreadable and the gate failed closed. Returning here
  // costs no AI tokens and, crucially, is not a route with zero stops.
  if (routeSource === "none") {
    return {
      success: false as const,
      error: `No property source could resolve this buyer's saved homes. ${routeEligibility.detail}`,
      route: null,
      recommendationId: null,
      source: routeSource,
      unresolved: data.properties.map((h) => ({ home: h.label, why: routeEligibility.detail })),
    }
  }

  if (routeSource === "idx") {
    const { IDXBrokerClient } = await import("@/lib/idxbroker-client")
    const idxClient = await IDXBrokerClient.forBrokerage(routeBrokerageId, {
      agentUserId: routeCaller.id,
      teamId: routeTeamId,
    })
    for (const home of data.properties) {
      const rows = await idxClient.searchProperties(home.idxQuery)
      const row = (Array.isArray(rows) ? rows : [])[0]
      if (!row) {
        unresolved.push({
          home: home.label,
          why: "this brokerage's own IDX Broker feed returned no listing for it",
        })
        continue
      }
      properties.push({
        address: (row.address as string | undefined) || home.label,
        listPrice: typeof row.listPrice === "number" ? row.listPrice : null,
        propertyType: (row.propType as string | undefined) ?? (row.propertyType as string | undefined) ?? null,
      })
    }
  } else {
    // THE PLATFORM DEFAULT. Metering and budget governance are NOT re-implemented
    // here and are not bypassed: `searchRentcastSaleListings` calls `gateRentcast`
    // itself before any request leaves, and meters the call against this brokerage
    // through logVendorUsage. What this call site owes the ledger is the truth
    // about WHO spent and WHY — the tenant, the lane, and the contact the lookup
    // was made for — so all three are passed rather than defaulted.
    const { searchRentcastSaleListings } = await import("@/lib/property/rentcast")
    for (const home of data.properties) {
      if (!home.address) {
        unresolved.push({
          home: home.label,
          why: "RentCast resolves a home by its postal address and this saved home has none on file",
        })
        continue
      }
      const rc = await searchRentcastSaleListings({
        brokerageId: routeBrokerageId,
        agentUserId: routeCaller.id,
        teamId: routeTeamId,
        systemSource: SHOWING_ROUTE_SYSTEM_SOURCE,
        contactId: data.contactId,
        filters: { address: home.address, limit: 1 },
      })
      // THE ERROR IS READ. A refused gate and a provider outage both resolve here
      // with `success: false` and an empty list — reporting that as "no listing
      // found" is the conflation this whole lane exists to prevent.
      if (!rc.success) {
        unresolved.push({ home: home.label, why: rc.error ?? "the RentCast lookup did not complete" })
        continue
      }
      const row = rc.listings[0]
      if (!row) {
        unresolved.push({ home: home.label, why: "RentCast carries no active for-sale listing at that address" })
        continue
      }
      properties.push({
        address: row.address || home.label,
        listPrice: row.price,
        propertyType: row.propertyType,
      })
    }
  }

  // EVERY HOME FAILED TO RESOLVE. There is nothing to order, and asking the model
  // to optimize an empty tour would produce a confident, empty plan. Each home
  // carries its own reason, so the agent is told what actually happened.
  if (properties.length === 0) {
    return {
      success: false as const,
      error: `None of the selected homes could be resolved from ${
        routeSource === "idx" ? "this brokerage's IDX Broker feed" : "the platform's RentCast feed"
      }. No showing plan was built.`,
      route: null,
      recommendationId: null,
      source: routeSource,
      unresolved,
    }
  }

  // ── THE ROUTE IS SEQUENCED BY THE KERNEL, NOT GUESSED BY A MODEL ────────────
  // Same module the tour lane runs (lib/kernel/tour-optimizer.ts), same free
  // geocoder, same 30mph straight-line ESTIMATE labeled as one. A home the
  // geocoder cannot place is NOT dropped and NOT given a fabricated drive: it
  // keeps its entered position with a null leg, exactly as a tour stop does.
  const tourKernel = await import("@/lib/kernel/tour-optimizer")
  const geocode = (await import("@/lib/external/nominatim-geocode")).createCachedGeocoder()

  const geoStops = []
  for (let i = 0; i < properties.length; i++) {
    const p = properties[i]
    const point = await geocode({ address: p.address })
    geoStops.push({
      id: String(i),
      order_index: i,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
      address: p.address,
      listPrice: p.listPrice,
      propertyType: p.propertyType,
    })
  }

  // ORIGIN = where the agent says the day starts — the same role
  // `tours.start_address` plays for a tour. Un-geocodable → the sequence anchors
  // on the first entered home instead (the kernel's documented fallback).
  const startLocation = data.startLocation.trim()
  const routeOrigin = startLocation ? await geocode({ address: startLocation }) : null

  const sequenced = tourKernel.sequenceStopsByDriveTime(geoStops, routeOrigin)
  const stopsSequenced = sequenced.filter((s) => s.sequenced).length
  const measuredLegs = sequenced.filter((s) => s.driveMinutes != null).length
  // NULL, NOT ZERO, when nothing could be measured. `total_drive_time` renders as
  // a "~N min drive" badge on the contact card, and a 0 there is a claim.
  const totalDriveMinutes = measuredLegs > 0 ? tourKernel.totalEstimatedDriveMinutes(sequenced) : null
  const arrivalTimes = tourKernel.recomputeStopTimes(
    sequenced,
    data.startTime,
    new Map(sequenced.map((s) => [s.id, SHOWING_VISIT_MINUTES])),
  )

  const orderedHomes = sequenced.map((s) => ({
    order: s.order_index + 1,
    address: String((s as { address?: unknown }).address ?? ""),
    listPrice: ((s as { listPrice?: number | null }).listPrice ?? null) as number | null,
    propertyType: ((s as { propertyType?: string | null }).propertyType ?? null) as string | null,
    arrivalTime: arrivalTimes.get(s.id) ?? null,
    durationMinutes: SHOWING_VISIT_MINUTES,
    driveMinutesFromPrev: s.driveMinutes,
    milesFromPrev: s.haversineMiles != null ? Number(s.haversineMiles.toFixed(2)) : null,
    placedByGeocoder: s.sequenced,
  }))

  // The model is asked for the WHY and nothing that carries a number: the order
  // is fixed above and stated to it as a fact, so there is no second answer to
  // reconcile.
  const prompt = `You are an AI showing coordinator preparing a buyer's shortlist.

The ORDER BELOW IS ALREADY FIXED by a route optimizer that measured real
coordinates. Do NOT reorder it, do NOT propose different times, and do NOT state
any drive time or distance — those are computed facts and are not yours to
supply.

Date: ${data.preferredDate}
Day starts: ${data.startTime} from ${startLocation || "the agent's chosen starting point"}
Homes in confirmed order (${orderedHomes.length}):
${orderedHomes
  .map(
    // A price or a type the source did not publish is stated as UNKNOWN rather
    // than printed as "$undefined" — a coordinator prompt that reads like a
    // corrupted record invites the model to invent the missing figure.
    (p) => `
${p.order}. ${p.address}
   Price: ${p.listPrice != null ? `$${p.listPrice.toLocaleString()}` : "not published by the feed"}
   Type: ${p.propertyType ?? "not published by the feed"}
`,
  )
  .join("\n")}

For EACH home give the buyer-facing reason it is worth seeing in that position
and two or three concrete talking points drawn only from what is stated above.
Use no protected-class, neighborhood-desirability or steering language.

{
  "homes": [
    { "order": 1, "why_first": "Warm-up home that sets the baseline", "talking_points": ["Move-in ready", "Single level"] }
  ],
  "themFirstApproach": "I've organized these so the day builds — here's what to watch for at each stop.",
  "postShowingPlan": {
    "immediate": "Get feedback while in car",
    "same_day": "Send summary email",
    "next_day": "Follow up to discuss favorites"
  }
}`

  try {
    const coaching = await generateAIJSON<{
      homes?: Array<{ order?: number; why_first?: string; talking_points?: string[] }>
      themFirstApproach?: string
      postShowingPlan?: Record<string, string>
    }>(prompt)

    // A MODEL FAILURE NO LONGER LOSES THE PLAN. The route is the kernel's work
    // and is already complete; the copy is the optional half, so an AI outage
    // costs the talking points and says so, rather than throwing away a
    // sequenced, source-resolved shortlist.
    const byOrder = new Map<number, { why_first?: string; talking_points?: string[] }>()
    for (const h of coaching.data?.homes ?? []) {
      if (typeof h?.order === "number") byOrder.set(h.order, h)
    }
    const coachingUnavailable = !coaching.data

    const recommendedProperties = orderedHomes.map((p) => ({
      ...p,
      why_first: byOrder.get(p.order)?.why_first ?? null,
      talking_points: byOrder.get(p.order)?.talking_points ?? [],
    }))

    const optimizedRoute = {
      engine: "lib/kernel/tour-optimizer.ts",
      estimateBasis: `${tourKernel.ASSUMED_AVG_MPH}mph straight-line (haversine) — an ESTIMATE for sequencing and review, never a traffic-aware drive time`,
      startTime: data.startTime,
      startAddress: startLocation || null,
      startAddressGeocoded: routeOrigin != null,
      stopsTotal: orderedHomes.length,
      stopsSequenced,
      totalDriveTime: totalDriveMinutes,
      totalShowingTime: orderedHomes.length * SHOWING_VISIT_MINUTES,
      source: routeSource,
      properties: recommendedProperties,
      themFirstApproach: coaching.data?.themFirstApproach ?? null,
      postShowingPlan: coaching.data?.postShowingPlan ?? null,
      unresolved,
      coachingUnavailable,
    }

    // THE ROW IS CONTACTS-CLASS, SO IT IS FILED UNDER THE CONTACTS COLUMN.
    // `lead_id` is a real column on this table, but it is the OTHER class's
    // column, and the id here has just been PROVEN to be a contacts.id — writing
    // it there would be the same id-class error in the opposite direction, and
    // the reader (app/crm/contacts/[contactId]/page.tsx) resolves `lead_id` by
    // joining the contact's pre-conversion records, so a contacts.id parked in it
    // would never match anything. `contact_id` exists on this table
    // (scripts/schema-snapshot.ts) and is exactly what that reader matches first.
    const { data: recRow, error: recError } = await supabase.from("smart_showing_recommendations").insert({
      contact_id: data.contactId,
      brokerage_id: routeBrokerageId, // without this the row is unreadable by everyone
      recommended_properties: recommendedProperties,
      // THE THREE ROUTE COLUMNS CARRY THE KERNEL'S ANSWER OR NOTHING.
      // `total_drive_time` is NULL when not one leg could be measured — the old
      // body wrote whatever number the model said, which is how this table came
      // to hold a second, softer answer to a question the tour lane already
      // answers from geometry.
      showing_route: optimizedRoute,
      total_drive_time: totalDriveMinutes,
      suggested_order: recommendedProperties.map((p) => p.address),
      recommended_day: data.preferredDate,
      // THE ROW SAYS WHICH SOURCE ANSWERED AND WHAT IT COULD NOT ANSWER.
      // `smart_showing_recommendations` has no column for a shortfall, and the
      // card that reads this row is the only place an agent revisits the plan —
      // so the free-text column that already explains the plan carries it, rather
      // than the omission being invisible on the record while it is visible on
      // screen once.
      why_these_properties: [
        `Ordered by the tour route optimizer (lib/kernel/tour-optimizer.ts): ${stopsSequenced} of ${orderedHomes.length} homes were placed on the map${
          stopsSequenced < orderedHomes.length ? "; the rest keep their entered order with no drive time invented for them" : ""
        }.`,
        totalDriveMinutes != null
          ? `~${totalDriveMinutes} min total drive (est., straight-line — not traffic-aware).`
          : "No drive time could be measured for this plan, so none is claimed.",
        `Source: ${routeSource === "idx" ? "this brokerage's own IDX Broker feed" : "the platform's RentCast feed"}.`,
        coachingUnavailable ? "Talking points were unavailable when this plan was built." : null,
        unresolved.length > 0
          ? `Not included (${unresolved.length}): ${unresolved.map((u) => `${u.home} — ${u.why}`).join("; ")}`
          : null,
      ]
        .filter(Boolean)
        .join(" "),
    })
      .select("id")
      .maybeSingle()
    if (recError) {
      console.error("[ai-predictions] smart_showing_recommendations insert refused:", recError.message)
      return {
        success: false as const,
        error: recError.message,
        route: optimizedRoute,
        recommendationId: null,
        source: routeSource,
        unresolved,
      }
    }

    return {
      success: true as const,
      error: null,
      route: optimizedRoute,
      // The id the tour handoff is keyed on
      // (app/actions/tour-planner.ts:createTourFromShowingRecommendation).
      recommendationId: (recRow as { id: string } | null)?.id ?? null,
      source: routeSource,
      unresolved,
    }
  } catch (error) {
    console.error("[v0] Error in optimizeShowingRoute:", error)
    throw new Error("Route optimization failed")
  }
}

// ============================================
// HIDDEN OPPORTUNITIES FINDER
// ============================================

export async function findHiddenOpportunities(agentId: string) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  await requirePredictionAgent(agentId)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // The error is destructured because this row is the TENANT ANCHOR for every
  // insight below, and supabase-js RESOLVES a refused read — "refused" and "no
  // such agent" are byte-identical if only `data` is read.
  //
  // AMBIGUOUS EMBED — the `!transactions_agent_id_fkey` hint is load-bearing.
  // `transactions` carries THREE foreign keys to `agents`
  // (transactions_agent_id_fkey, transactions_buyer_agent_id_fkey,
  // transactions_seller_agent_id_fkey), so the bare `transactions(*)` that used to
  // be here was unresolvable and PostgREST refused the WHOLE request with PGRST201.
  // The guard below then threw "the agent lookup was refused" on every call — this
  // opportunity finder has never produced a result.
  //
  // `agent_id` is the agent OF RECORD on the deal — the one whose book this scan is
  // about. buyer_agent_id / seller_agent_id are side-role slots that record which
  // agent sat on which side of a co-brokered deal and are null on most rows (0 of 2
  // populated live, against 2 of 2 for agent_id), so either would silently shrink
  // this agent's history to nothing.
  //
  // Columns are named rather than starred so the schema guard can see drift here.
  const { data: agent, error: hiddenOppAgentError } = await supabase
    .from("agents")
    .select(
      `
      id, brokerage_id,
      leads(id),
      transactions!transactions_agent_id_fkey(id, status, close_date, purchase_price, property_city, property_state)
    `,
    )
    .eq("id", agentId)
    .maybeSingle()

  if (hiddenOppAgentError) {
    throw new Error(
      `findHiddenOpportunities: the agent lookup was refused (${hiddenOppAgentError.message}). This is a refusal, not a missing agent.`,
    )
  }
  if (!agent) {
    throw new Error("Agent not found")
  }

  // agents.brokerage_id is NOT NULL — the agent whose book is being scanned IS
  // the tenant these opportunities belong to. `agentId` is an agents.id and is
  // never read as a users.id or a contacts.id.
  const hiddenOppBrokerageId = (agent.brokerage_id as string | null) ?? null

  // `agents` has NO `service_areas` column (verified against information_schema —
  // the table has specializations / license_state, nothing geographic). The old
  // `agent.service_areas || []` was undefined on every row, so the prompt shipped
  // "Agent Service Areas: " — an empty string — and the model invented a territory.
  // The agent's real market is where they have actually closed, which is exactly
  // what the transactions embed above now carries.
  const agentTransactions = (agent.transactions ?? []) as Array<{
    status: string | null
    close_date: string | null
    purchase_price: number | null
    property_city: string | null
    property_state: string | null
  }>
  const serviceAreas = [
    ...new Set(
      agentTransactions
        .map((t) => [t.property_city, t.property_state].filter(Boolean).join(", "))
        .filter((s) => s.length > 0),
    ),
  ]
  const closedDeals = agentTransactions.filter((t) => t.status === "closed")

  const prompt = `You are an AI opportunity finder. Scan database for hidden opportunities:

Agent Markets (from closed deals): ${serviceAreas.length > 0 ? serviceAreas.join(", ") : "Unknown"}
Contacts in Database: ${agent.leads?.length || 0}
Deals on record: ${agentTransactions.length} (${closedDeals.length} closed)

Find opportunities:
1. Lifetime customers ready to move again (5-7 years, equity built)
2. Sphere of influence (neighbors of recent sales)
3. Motivated sellers (life events, financial signals)
4. Rental to ownership (renters ready to buy)
5. Empty nesters (seniors downsizing)

{
  "opportunities": [
    {
      "type": "lifetime_customer_ready",
      "leadId": "...",
      "leadName": "John Smith",
      "reason": "Bought 6 years ago, home value up 35%, kids growing",
      "confidence": 0.88,
      "estimatedDealSize": 550000,
      "urgency": "medium",
      "recommendedAction": "Send market update showing equity growth",
      "themFirstApproach": "Your home's value has grown significantly. You have options worth exploring."
    }
  ],
  "totalOpportunities": 15,
  "estimatedPipelineValue": 4500000
}`

  try {
    const opportunities = await generateAIJSON(prompt)

    if (!opportunities.data) {
      throw new Error("No opportunities were returned")
    }

    if (!hiddenOppBrokerageId) {
      console.error(
        `[ai-predictions] findHiddenOpportunities: agent ${agentId} carries no brokerage_id — opportunity insights NOT written rather than written untenanted`,
      )
    } else {
      for (const opp of opportunities.data.opportunities?.slice(0, 20) || []) {
        const { error: hiddenOppInsightError } = await supabase.from("ai_insights").insert({
          brokerage_id: hiddenOppBrokerageId,
          insight_type: "opportunity",
          entity_type: "lead",
          entity_id: opp.leadId,
          agent_id: await resolveInsightOwnerAgentId(supabase, "lead", opp.leadId),
          insight_title: opp.type.replace(/_/g, " ").toUpperCase(),
          insight_description: opp.reason,
          actionable_steps: [opp.recommendedAction],
          priority: opp.urgency === "high" ? "critical" : "medium",
          estimated_impact: {
            estimated_deal_size: opp.estimatedDealSize,
            confidence: opp.confidence,
          },
        })
        if (hiddenOppInsightError) {
          console.error("[ai-predictions] ai_insights (hidden opportunity) insert refused:", hiddenOppInsightError.message)
        }
      }
    }

    return {
      success: true,
      opportunities: opportunities.data.opportunities || [],
      totalOpportunities: opportunities.data.totalOpportunities || 0,
      estimatedPipelineValue: opportunities.data.estimatedPipelineValue || 0,
    }
  } catch (error) {
    console.error("[v0] Error in findHiddenOpportunities:", error)
    throw new Error("Opportunity detection failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.hidden_opportunity.find", actor: { type: "user", userId: session.userId }, subject: { type: "user", id: session.userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: agentId } }, ledgered).then((r) => { if ("opportunities" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// SPHERE OF INFLUENCE MINER
// ============================================

export async function mineSphereOfInfluence(agentId: string) {
  const supabase = await createClient()
  const { getAgentContext: sessionOf } = await import("@/lib/identity/get-agent-context")
  const session = await sessionOf()
  await requirePredictionAgent(agentId)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  // TENANT ANCHOR — resolved ONCE, from the agent whose sphere is being mined.
  // `agentId` is an agents.id (it is what contacts.agent_id holds); it is never
  // read as a users.id. agents.brokerage_id is NOT NULL. The error is
  // destructured because a refused read arrives as data:null, identical to "no
  // such agent", and stamping a guessed tenant is worse than writing nothing.
  const { data: sphereAgent, error: sphereAgentError } = await supabase
    .from("agents")
    .select("brokerage_id")
    .eq("id", agentId)
    .maybeSingle()
  if (sphereAgentError) {
    throw new Error(
      `mineSphereOfInfluence: the agent lookup was refused (${sphereAgentError.message}). This is a refusal, not a missing agent.`,
    )
  }
  const sphereBrokerageId = (sphereAgent?.brokerage_id as string | null) ?? null
  if (!sphereBrokerageId) {
    // agents.brokerage_id is NOT NULL, so this is "no such agent" — there is no
    // tenant to file the referral insights under and no book to mine.
    throw new Error("mineSphereOfInfluence: no agent carries that id, so there is no sphere to mine")
  }

  // Past clients / lifetime customers live on CONTACTS, not leads (a lead that closed
  // was converted at assignment; Sphere = lifetime customers per the business process).
  // The previous query hit leads with a phantom lead_status column — it errored, so the
  // sphere miner always saw 0 lifetime customers and produced empty referral analyses.
  //
  // Tenant-scoped for the same reason predictMarketShift's contact sweep is: the
  // contacts tenant policy admits untenanted rows from any brokerage, and a book
  // that spans tenants cannot be stamped from one resolve.
  const { data: pastClients, error: pastClientsError } = await supabase
    .from("contacts")
    .select(
      "id, first_name, last_name, email, phone, contact_type, tags, status, " +
      "address, city, state, zip_code, home_value_estimate, equity_estimate, " +
      "life_events, last_contacted_at, created_at",
    )
    .eq("brokerage_id", sphereBrokerageId)
    .eq("agent_id", agentId)
    // WAS a fifth inline copy of the post-close roster, naming `past_client` and
    // `lifetime` — two values m539 retired, so two of its five members matched nothing.
    // Survivor: lib/contact-types.ts:LIFETIME_CONTACT_TYPES.
    // WAVE 159 (lane CT — m1361): the SPHERE miner means the relationship book, not only past clients, and since m1361
    // the sphere is a TAG (contacts.tags ∋ 'sphere'), not a contact_type — so it reads THE SPHERE MANAGER'S BOOK: lifetime_customer
    // by type, or tagged 'sphere' (lib/contact-types.ts SPHERE_MANAGER_ROSTER). The type list alone would have dropped every sphere contact.
    // Wave 159 (lane CV — owner §3: "Sphere is not lifetime history"): the prompt below counts the two halves SEPARATELY, so the
    // model is never told a sphere friend is a lifetime customer.
    .or(contactRosterOrFilter(SPHERE_MANAGER_ROSTER))

  if (pastClientsError) {
    console.error("[ai-predictions] mineSphereOfInfluence: past-client sweep refused:", pastClientsError.message)
  }

  // Two halves, counted apart (wave 159, lane CV — owner §3): a lifetime customer closed business with us; a sphere member did not.
  const lifetimeCount = ((pastClients ?? []) as unknown as Array<{ contact_type?: string | null; tags?: string[] | null }>)
    .filter((c) => isLifetimeRelationshipType(c.contact_type ?? null, c.tags ?? null)).length
  const sphereOnlyCount = (pastClients?.length || 0) - lifetimeCount
  const prompt = `You are an AI sphere of influence miner. Find referral opportunities:

Lifetime Customers (closed business with us): ${lifetimeCount}
Sphere members (friends, family, known professionals — NO completed business with us; never call them past clients or reference a past deal): ${sphereOnlyCount}

Analyze for:
1. Neighbors (same street referrals)
2. Life events (marriage, baby = moving triggers)
3. Equity position (ready to move up?)
4. Anniversary dates (time to check in)
Output example:{
  "referralOpportunities": [
    {
      "source_client": "John Smith",
      "opportunity_type": "neighbor_referral",
      "reason": "Has 3 neighbors on same street",
      "approach": "Ask John for warm introduction",
      "estimated_probability": 0.35
    },
    {
      "source_client": "Sarah Johnson",
      "opportunity_type": "repeat_client",
      "reason": "Equity up $95k, life event (new baby), likely upsizing",
      "approach": "Send: 'Your equity could help you move to bigger space'",
      "estimated_deal_size": 550000,
      "urgency": "high",
      "probability": 0.62
    }
  ],
  "totalOpportunities": 25,
  "estimatedPipelineValue": 8500000,
  "immediateActions": [
    "Contact Sarah Johnson about upsizing",
    "Ask John Smith for neighbor referrals"
  ]
}`

  try {
    const sphereMining = await generateAIJSON(prompt)

    if (!sphereMining.data) {
      throw new Error("Sphere mining failed")
    }

    for (const opp of sphereMining.data.referralOpportunities || []) {
      if ((opp.probability || 0) > 0.4) {
        // TENANT: `sphereBrokerageId`, the single resolve at the top of this
        // action. The book that produced these opportunities is already pinned
        // to it, so the rows cannot span tenants.
        const { error: sphereInsightError } = await supabase.from("ai_insights").insert({
          brokerage_id: sphereBrokerageId,
          insight_type: "opportunity",
          entity_type: "lead",
          entity_id: opp.source_client_id,
          agent_id: await resolveInsightOwnerAgentId(supabase, "lead", opp.source_client_id),
          insight_title: opp.opportunity_type.replace("_", " ").toUpperCase(),
          insight_description: opp.reason,
          actionable_steps: [opp.approach],
          priority: opp.urgency === "high" ? "critical" : "medium",
          estimated_impact: {
            estimated_deal_size: opp.estimated_deal_size,
            probability: opp.probability,
          },
        })
        if (sphereInsightError) {
          console.error("[ai-predictions] ai_insights (sphere referral) insert refused:", sphereInsightError.message)
        }
      }
    }

    return {
      success: true,
      opportunities: sphereMining.data.referralOpportunities || [],
      totalOpportunities: sphereMining.data.totalOpportunities || 0,
      estimatedPipelineValue: sphereMining.data.estimatedPipelineValue || 0,
    }
  } catch (error) {
    console.error("[v0] Error in mineSphereOfInfluence:", error)
    throw new Error("Sphere mining failed")
  }
  }
  return session.isAuthenticated && session.brokerageId ? ledgerSessionAction({ brokerageId: session.brokerageId, action: "prediction.sphere.mine", actor: { type: "user", userId: session.userId }, subject: { type: "user", id: session.userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: agentId } }, ledgered).then((r) => { if ("opportunities" in r) return r; throw new Error(r.error ?? "Not run") }) : ledgered()
}

// ============================================
// COMPETITIVE INTELLIGENCE
// ============================================

export async function competitiveIntelligence(data: { agentId: string; marketArea: string }) {
  // WAVE 155 (lane 155S2): THE GATE before the IDX read and the model — this had no session check of its own.
  const intelCaller = await requirePredictionAgent(data.agentId)
  const supabase = await createClient()
  // `data.agentId` is caller-supplied and is not used to pick a credential — the
  // listings below are "this brokerage's own IDX-enabled active listings", and the
  // prompt says so, so the brokerage has to be the SESSION'S, not a parameter's.
  const { client: idxClient } = await idxForCallerBrokerage("competitiveIntelligence")

  const listings = await idxClient.searchActiveListings({ city: data.marketArea })

  const listingBlock =
    listings.length > 0
      ? listings
          .slice(0, 25)
          .map((l) => {
            const ppsf =
              l.price != null && l.squareFeet ? `$${Math.round(l.price / l.squareFeet)}/sqft` : "price/sqft not available"
            return `- ${l.address || "(address not published)"}: ${l.price != null ? `$${l.price.toLocaleString()}` : "list price not available"}, ${l.bedrooms ?? "?"}bd/${l.bathrooms ?? "?"}ba, ${l.squareFeet != null ? `${l.squareFeet} sqft` : "sqft not available"}, DOM ${l.daysOnMarket ?? "not available"}, ${ppsf}`
          })
          .join("\n")
      : "(none returned)"

  const prompt = `Analyze what can be analyzed about the competitive position in ${data.marketArea}.

WHAT THIS DATA IS — read before answering. The listings below come from ONE source:
this brokerage's OWN IDX-enabled active listings. They are not the market's
listings, and they are not competitors' listings. Nothing here names an agent,
attributes a listing to a brokerage, counts total market inventory, or reports any
sold price.

Consequences you MUST honor:
- You CANNOT identify competitor agents. Return "competitorRankings": [].
- You CANNOT compute market share. Return "marketShare": null wherever it appears.
- You CANNOT call a listing overpriced or underpriced: that needs sold comparable
  sales, and there are none here. Only relative statements within this same set of
  listings are supportable (e.g. "highest price/sqft of the 12 listings supplied").
- Put every one of these gaps in "dataLimitations" so the reader sees what the
  answer is missing rather than assuming it was considered.

Brokerage active listings supplied: ${listings.length}
${listingBlock}

Output shape — illustrative values only; use null / [] wherever the data above
does not support a value:
{
  "competitorRankings": [],
  "marketShare": null,
  "listingSetObservations": [
    {"address": "...", "observation": "Highest price/sqft in the supplied set", "basis": "relative_to_supplied_listings_only"}
  ],
  "opportunities": {
    "overpriced_listings": [],
    "steal_deals": []
  },
  "marketGaps": [
    "Only state a gap that follows from the supplied listings (e.g. no listing in this set under $300k)"
  ],
  "recommendations": [
    "Actions that do not depend on competitor or sold data"
  ],
  "dataLimitations": [
    "Listings are this brokerage's own IDX feed, not the market",
    "No agent attribution, so no competitor ranking or market share",
    "No sold comparable sales, so no over/underpricing judgement"
  ]
}`

  try {
    // WAVE 155 (integrator, census row G12): the paid model call leaves ONE receipt against the session tenant. A claim the
    // ledger refuses is thrown, like every other refusal of this export — it never returns a value of another shape.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    let intelRan = false
    const receipted = await ledgerSessionAction({ brokerageId: intelCaller.brokerageId, action: "prediction.competitive_intel.generate", actor: { type: "user", userId: intelCaller.userId, agentId: intelCaller.isSelf ? intelCaller.agentId : null }, subject: { type: "agent", id: intelCaller.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { market_area: data.marketArea, listings_supplied: listings.length } }, async () => {
      intelRan = true
      const intel = await generateAIJSON(prompt)

      if (!intel.data) {
        throw new Error("No competitive intel was returned")
      }

      return { success: true as const, intel: intel.data }
    })
    if (!intelRan) throw new Error((receipted as { error?: string }).error ?? "action ledger refused the claim")
    return receipted as { success: true; intel: any }
  } catch (error) {
    console.error("[v0] Error in competitiveIntelligence:", error)
    throw new Error("Competitive intelligence failed")
  }
}
