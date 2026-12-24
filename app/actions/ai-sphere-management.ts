"use server"

import { createClient } from "@/lib/supabase/server"
import { bookedGenerateObject } from "@/lib/ai/generate"
import { z } from "zod"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { revalidatePath } from "next/cache"
import { SPHERE_ROSTER, contactRosterOrFilter } from "@/lib/contact-types"

// Wave 98 (98C): every model call in this file is BOOKED to the SESSION tenant (lib/ai/generate.ts::bookedGenerateObject).
const generateObject = bookedGenerateObject("ai_sphere_management")

/** Wave 159 lane F5 (R2D-P2c): the most contacts one scoring run sends to the model — one call each. */
const SPHERE_SCORE_MAX_CONTACTS: number = 40

/**
 * Wave 159 lane F5 (R2D-P2c): four exports below took `agentId` from their caller and spent model calls on that agent's
 * sphere with no gate — the same door aiGenerateTouchpoint closed in lane 86E/159A4. Same rule, run FIRST: the tenant is
 * the session's; another agent's id is honoured only inside the caller's list scope. Fails closed.
 */
async function sphereAgentGate(agentId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Please sign in again — nothing was read." }
  if (agentId === ctx.agentId) return { ok: true }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (!TENANT_ADMIN_USER_TYPES.has(ctx.userType)) return { ok: false, error: "You can only work on your own sphere." }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  if (!agentWorkInListScope(listed.scope, { agentId })) return { ok: false, error: "That agent is outside the teams or offices you oversee." }
  return { ok: true }
}

/**
 * AI Sphere of Influence Management System
 * Handles lifetime customer relationships, engagement scoring, and automated touchpoints
 */

// ============================================================================
// AI ENGAGEMENT SCORING
// ============================================================================

export async function aiScoreSphereEngagement(params: { agentId: string }) {
  if (!isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }
  const gate = await sphereAgentGate(params.agentId)
  if (!gate.ok) return { success: false, error: gate.error }

  const supabase = await createClient()

  try {
    // TWO DEAD EMBEDS ON ONE SELECT, and either alone killed the whole query.
    //
    //  · `interactions(...)` named a table that DOES NOT EXIST. The canonical
    //    per-contact activity log is `activities` (FK activities.contact_id);
    //    its columns are activity_type / created_at, not interaction_type /
    //    interaction_date, so the consumers below were renamed with it.
    //  · `transactions(...)` bare is AMBIGUOUS: transactions carries THREE FKs
    //    to contacts (contact_id, buyer_contact_id, seller_contact_id), so
    //    PostgREST refuses with PGRST201 rather than picking one. Named by
    //    constraint, the same way line 437 already named the referrals embed.
    //
    // This sphere score has therefore never been computed from real data.
    const { data: contacts, error: contactsError } = await supabase
      .from("contacts")
      .select(`
        *,
        activities(id, activity_type, outcome, created_at),
        transactions!transactions_contact_id_fkey(id, status, close_date)
      `)
      .eq("agent_id", params.agentId)
      // THE SPHERE (wave 159, lane CT — m1361): lifetime_customer by TYPE, or tagged 'sphere' / 'referral_partner'. The live
      // CHECK admits neither relationship as a contact_type since m1361 — lib/contact-types.ts SPHERE_ROSTER.
      .or(contactRosterOrFilter(SPHERE_ROSTER))
      .order("updated_at", { ascending: false })
      .limit(SPHERE_SCORE_MAX_CONTACTS)

    // CLAUDE.md §3 — supabase-js RESOLVES a refused read; unread, it scored "nobody in the sphere".
    if (contactsError) return { success: false, error: `Could not read the sphere: ${contactsError.message}` }
    if (!contacts || contacts.length === 0) {
      return { success: true, data: [] }
    }

    const scoredContacts = await Promise.all(
      contacts.map(async (contact) => {
        const lastInteraction = contact.activities?.[0]?.created_at
        const daysSinceContact = lastInteraction
          ? Math.floor((Date.now() - new Date(lastInteraction).getTime()) / (1000 * 60 * 60 * 24))
          : 999

        const totalTransactions = contact.transactions?.length || 0
        const totalInteractions = contact.activities?.length || 0

        // AI-enhanced scoring
        const { object: scoring } = await generateObject({
          model: "openai/gpt-4o-mini",
          schema: z.object({
            engagementScore: z.number().min(0).max(100),
            referralPotential: z.enum(["high", "medium", "low"]),
            riskLevel: z.enum(["at_risk", "cooling", "engaged", "champion"]),
            recommendedAction: z.string(),
            nextTouchpointType: z.enum(["call", "email", "text", "gift", "event_invite", "market_update"]),
            urgency: z.enum(["immediate", "this_week", "this_month", "quarterly"]),
          }),
          prompt: `Analyze this contact's engagement and provide scoring:
            
Contact: ${contact.first_name} ${contact.last_name}
Type: ${contact.contact_type}
Days since last contact: ${daysSinceContact}
Total transactions with us: ${totalTransactions}
Total interactions logged: ${totalInteractions}
Home purchase/sale anniversary: ${contact.home_anniversary || "Unknown"}
Birthday: ${contact.birthday || "Unknown"}
Last interaction type: ${contact.activities?.[0]?.activity_type || "None"}

Provide engagement score (0-100), referral potential, risk level, and recommended next action.`,
        })

        return {
          contactId: contact.id,
          name: `${contact.first_name} ${contact.last_name}`,
          email: contact.email,
          phone: contact.phone,
          contactType: contact.contact_type,
          daysSinceContact,
          ...scoring,
        }
      })
    )

    // Sort by urgency and risk
    const prioritized = scoredContacts.sort((a, b) => {
      const urgencyOrder = { immediate: 0, this_week: 1, this_month: 2, quarterly: 3 }
      return urgencyOrder[a.urgency] - urgencyOrder[b.urgency]
    })

    return { success: true, data: prioritized }
  } catch (error) {
    return handleError(error, "aiScoreSphereEngagement")
  }
}

// ============================================================================
// AI TOUCHPOINT GENERATION
// ============================================================================

export async function aiGenerateTouchpoint(params: {
  agentId: string
  contactId: string
  touchpointType: "anniversary" | "birthday" | "check_in" | "market_update" | "holiday" | "referral_ask"
  /** ISO date or datetime. Defaults to today — a touchpoint with no date is a
   *  touchpoint nothing can ever show; see the note on the insert below. */
  scheduledFor?: string
  /**
   * What the agent typed about WHY this person would act — the referral drafter
   * collected exactly this ("Why would {name} refer you?") and had nowhere to
   * send it, so the box was decoration. Optional: existing callers are unchanged.
   */
  additionalContext?: string
  /** friend | family | lifetime-customer | colleague — steers register. */
  relationshipType?: string
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.contactId)) {
    return { success: false, error: "Invalid IDs" }
  }

  // SESSION GATE (lane 86E) — this export took agentId from its caller with no
  // gate (§4: a "use server" export is a public endpoint). The tenant is the
  // SESSION's; another agent's id is honoured only for tenant staff, and the
  // core refuses any agent or contact outside that brokerage.
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  if (params.agentId !== ctx.agentId) {
    const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
    if (!TENANT_ADMIN_USER_TYPES.has(ctx.userType)) return { success: false, error: "Forbidden: a touchpoint is drafted for your own agent record" }
    // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. A team lead or an office broker drafted (model call over the
    // contact's deals, activities and notes) and scheduled a touchpoint on ANY agent's book. Another agent's id is now honoured
    // only inside the caller's list scope with write reach (lib/auth/agent-work-oversight.ts) — before the ledger, the
    // contact read, the model and the calendar write.
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
    if (!listed.ok) return { success: false, error: listed.error }
    if (!listed.scope.canWrite || !agentWorkInListScope(listed.scope, { agentId: params.agentId })) {
      return { success: false, error: "That agent is outside the teams or offices you oversee." }
    }
  }

  // THE BODY MOVED (§1 — one core, two doors): lib/sphere-resonance/touchpoint-
  // draft.ts::draftSphereTouchpoint. The autonomous resonance scan has no cookie
  // and got "Contact not found" through this door's cookie client on every life
  // event; it calls the core with the brokerage it is scanning. Every rule the
  // calendar depends on (scheduled_date defaulting to today, the tenant anchor,
  // a read insert error that still returns the draft) moved with it.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const sctx = { ...ctx, brokerageId: ctx.brokerageId }
  const lr = await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "sphere.touchpoint.draft", actor: { type: "user", userId: ctx.impersonatorUserId ?? ctx.userId, agentId: ctx.agentId }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { touchpoint_type: params.touchpointType, for_agent_id: params.agentId } }, async (ctx = sctx) => {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { draftSphereTouchpoint } = await import("@/lib/sphere-resonance/touchpoint-draft")
    const r = await draftSphereTouchpoint(createServiceClient(), {
      brokerageId: ctx.brokerageId,
      agentId: params.agentId,
      contactId: params.contactId,
      touchpointType: params.touchpointType,
      scheduledFor: params.scheduledFor,
      additionalContext: params.additionalContext,
      relationshipType: params.relationshipType,
    })
    if (!r.success) return { success: false, error: r.error, data: r.data }

    revalidatePath("/sphere")
    return { success: true, data: r.data, touchpointId: r.touchpointId }
  } catch (error) {
    return handleError(error, "aiGenerateTouchpoint")
  }
  })
  return "data" in lr ? lr : { success: false, error: lr.error ?? "This draft was not recorded — nothing was saved" }
}

// ============================================================================
// AI REFERRAL ASK OPTIMIZATION
// ============================================================================

export async function aiOptimizeReferralAsk(params: {
  agentId: string
  contactId: string
  /** The agent's own words on why this person would refer them. Optional. */
  additionalContext?: string
  /** friend | family | lifetime-customer | colleague. Optional. */
  relationshipType?: string
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.contactId)) {
    return { success: false, error: "Invalid IDs" }
  }
  const gate = await sphereAgentGate(params.agentId)
  if (!gate.ok) return { success: false, error: gate.error }

  const supabase = await createClient()

  try {
    // Load contact — load referrals separately to avoid FK name guessing. Pinned to the gated agent's book (lane F5).
    const { data: contact } = await supabase
      .from("contacts")
      .select("*, transactions!transactions_contact_id_fkey(close_date, purchase_price)")
      .eq("id", params.contactId)
      .eq("agent_id", params.agentId)
      .maybeSingle()

    const { data: referrals } = await supabase
      .from("referrals")
      .select("id, status")
      .eq("referred_contact_id", params.contactId)

    if (!contact) {
      return { success: false, error: "Contact not found" }
    }

    const pastReferrals = referrals?.length || 0
    const transactionValue = contact.transactions?.[0]?.purchase_price || 0

    const { object: referralStrategy } = await generateObject({
      model: "openai/gpt-4o",
      schema: z.object({
        readinessScore: z.number().min(0).max(100),
        bestChannel: z.enum(["in_person", "phone", "email", "text"]),
        bestTiming: z.string(),
        askScript: z.string(),
        incentiveRecommendation: z.object({
          type: z.string(),
          value: z.string(),
          reason: z.string(),
        }),
        followUpPlan: z.array(z.object({
          day: z.number(),
          action: z.string(),
          message: z.string(),
        })),
        objectionHandling: z.array(z.object({
          objection: z.string(),
          response: z.string(),
        })),
      }),
      prompt: `Analyze this client's readiness for a referral ask and create an optimized strategy:

Client: ${contact.first_name} ${contact.last_name}
Transaction value: $${transactionValue.toLocaleString()}
Time since close: ${contact.transactions?.[0]?.close_date ? Math.floor((Date.now() - new Date(contact.transactions[0].close_date).getTime()) / (1000 * 60 * 60 * 24)) : "Unknown"} days
Past referrals given: ${pastReferrals}
Relationship to agent: ${params.relationshipType || contact.contact_type || "Past client"}
Satisfaction indicators: ${contact.notes || "Not recorded"}
Agent's own read on why they would refer: ${params.additionalContext?.trim() || "Not specified"}

Generate:
1. Referral readiness score (0-100)
2. Best channel and timing for the ask
3. Natural, non-pushy referral ask script
4. Incentive recommendation (gift card, donation, etc.)
5. Follow-up plan if they say "let me think about it"
6. Common objection handling responses`,
    })

    return { success: true, data: referralStrategy }
  } catch (error) {
    return handleError(error, "aiOptimizeReferralAsk")
  }
}

// ============================================================================
// AI ANNIVERSARY/MILESTONE TRACKING
// ============================================================================

export async function aiGetUpcomingMilestones(params: {
  agentId: string
  daysAhead?: number
}) {
  if (!isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }
  const gate = await sphereAgentGate(params.agentId)
  if (!gate.ok) return { success: false, error: gate.error }

  const supabase = await createClient()
  const daysAhead = params.daysAhead || 30

  try {
    // Get contacts with birthdays and anniversaries
    const { data: contacts } = await supabase
      .from("contacts")
      .select(`
        id, first_name, last_name, email, phone,
        birthday, home_anniversary,
        transactions!transactions_contact_id_fkey(close_date, property_address)
      `)
      .eq("agent_id", params.agentId)

    if (!contacts) {
      return { success: true, data: [] }
    }

    const today = new Date()
    const milestones: Array<{
      contactId: string
      name: string
      type: "birthday" | "home_anniversary" | "transaction_anniversary"
      date: string
      daysUntil: number
      yearsCount?: number
      property?: string
    }> = []

    for (const contact of contacts) {
      // Check birthday
      if (contact.birthday) {
        const birthday = new Date(contact.birthday)
        const thisYearBirthday = new Date(today.getFullYear(), birthday.getMonth(), birthday.getDate())
        if (thisYearBirthday < today) {
          thisYearBirthday.setFullYear(today.getFullYear() + 1)
        }
        const daysUntil = Math.floor((thisYearBirthday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
        
        if (daysUntil <= daysAhead) {
          milestones.push({
            contactId: contact.id,
            name: `${contact.first_name} ${contact.last_name}`,
            type: "birthday",
            date: thisYearBirthday.toISOString(),
            daysUntil,
          })
        }
      }

      // Check home anniversary (from transactions)
      for (const tx of contact.transactions || []) {
        if (tx.close_date) {
          const closeDate = new Date(tx.close_date)
          const thisYearAnniversary = new Date(today.getFullYear(), closeDate.getMonth(), closeDate.getDate())
          if (thisYearAnniversary < today) {
            thisYearAnniversary.setFullYear(today.getFullYear() + 1)
          }
          const daysUntil = Math.floor((thisYearAnniversary.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
          const yearsCount = today.getFullYear() - closeDate.getFullYear()

          if (daysUntil <= daysAhead) {
            milestones.push({
              contactId: contact.id,
              name: `${contact.first_name} ${contact.last_name}`,
              type: "transaction_anniversary",
              date: thisYearAnniversary.toISOString(),
              daysUntil,
              yearsCount,
              property: tx.property_address,
            })
          }
        }
      }
    }

    // Sort by days until
    milestones.sort((a, b) => a.daysUntil - b.daysUntil)

    return { success: true, data: milestones }
  } catch (error) {
    return handleError(error, "aiGetUpcomingMilestones")
  }
}

// ============================================================================
// AI CLIENT SEGMENTATION
// ============================================================================

export async function aiSegmentSphere(params: { agentId: string }) {
  if (!isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }
  const gate = await sphereAgentGate(params.agentId)
  if (!gate.ok) return { success: false, error: gate.error }

  const supabase = await createClient()

  try {
    const { data: contacts, error: contactsError } = await supabase
      .from("contacts")
      .select(`
        *,
        transactions!transactions_contact_id_fkey(purchase_price, close_date),
        referrals:referrals!referrer_contact_id(id)
      `)
      .eq("agent_id", params.agentId)
      // THE SPHERE (wave 159, lane CT — m1361) — lib/contact-types.ts SPHERE_ROSTER: lifetime_customer, or tagged sphere / referral_partner.
      .or(contactRosterOrFilter(SPHERE_ROSTER))

    // CLAUDE.md §3 — a refused read is an error, never "no segments".
    if (contactsError) return { success: false, error: `Could not read the sphere: ${contactsError.message}` }
    if (!contacts || contacts.length === 0) {
      return { success: true, data: { segments: [] } }
    }

    const { object: segmentation } = await generateObject({
      model: "openai/gpt-4o",
      schema: z.object({
        segments: z.array(z.object({
          name: z.string(),
          description: z.string(),
          contactIds: z.array(z.string()),
          recommendedCadence: z.string(),
          recommendedContent: z.array(z.string()),
          priority: z.enum(["high", "medium", "low"]),
        })),
        insights: z.array(z.string()),
        recommendations: z.array(z.string()),
      }),
      prompt: `Segment this sphere of influence for targeted marketing:

Contacts:
${contacts.map(c => `- ${c.first_name} ${c.last_name}: ${c.contact_type}, ${c.transactions?.length || 0} transactions, ${c.referrals?.length || 0} referrals, avg price: $${(c.transactions?.[0]?.purchase_price || 0).toLocaleString()}`).join("\n")}

Create strategic segments based on:
1. Transaction history and value
2. Referral activity
3. Engagement level
4. Property type preferences
5. Geographic location

For each segment provide:
- Descriptive name
- Recommended contact cadence
- Content types that would resonate
- Priority level`,
    })

    return { success: true, data: segmentation }
  } catch (error) {
    return handleError(error, "aiSegmentSphere")
  }
}

// ============================================================================
// AI EVENT INVITATION GENERATOR
// ============================================================================

// WAVE 149 (lane 149F — lane 148H Still open 5, lane 148Z "client_event copy"; owner ruling 15 / C32; orphan doctrine §1.3):
// TOMBSTONE — `aiGenerateEventInvitation` stood here. It drafted free-standing invitation copy (a one-line gpt-4o prompt: subject /
// text / social / RSVP replies / hashtag) for "client_appreciation / holiday_party / market_update / educational_seminar /
// open_house_vip" events that NOTHING stored, registered or verified — a second event-copy producer beside C22's, with no tenant
// brand and no fair-housing scan (and its only caller read fields it never returned, so every result rendered empty).
// SURVIVOR: app/actions/open-house.ts aiGenerateEventInvitation (MOVED there, same name, now a REAL event) — through THE scheduling door (createOpenHouse → the one
// writer lib/kernel/open-house.ts), kind client_event / education_session / webinar, its copy drafted in the tenant's
// brand by lib/open-house/event-marketing.ts EVENT_MARKETING_SYSTEM and held for approval. It lives beside its door, not here:
// this file is reached by app/crm/page.tsx (aiOptimizeReferralAsk), which must not pull the event stack (test:proxy-graph-budget).
