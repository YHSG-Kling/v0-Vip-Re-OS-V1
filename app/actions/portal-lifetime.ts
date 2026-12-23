"use server"

// bestEffort → sentinelWrite (2026-09-09): once the local requireContactAccess merged away
// this file holds ONLY the service-role client, and the write-sentinel ruling is that a client
// which can reach the self-heal ledger must ledger its losses rather than console.warn them.
import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { resolveContactOwnerAgent } from "@/lib/identity/resolve-contact-owner"
import { validateTestimonialSubmission, type TestimonialKind } from "@/lib/testimonials/testimonial-policy"
import { isNextMoveIntent, nextStepForIntent, type NextMoveIntent } from "@/lib/portal/next-move"
import {
  validateHomeQuestion,
  buildHomeAssistantSystemPrompt,
  buildHomeFactsBlock,
  fallbackHomeAnswer,
  classifyHomeFollowUp,
  vendorCategoryFor,
  followUpAcknowledgement,
  type HomeFacts,
  type HomeFollowUpKind,
} from "@/lib/portal/home-assistant"
import { computeHomeWealthStory } from "@/lib/portal/home-wealth"
import { normalizeLifetimeSegment, type LifetimeSegment } from "@/lib/portal/lifetime-segment"
import { requireContactAccess } from "@/lib/portal/require-contact-access"
import { clientTransactionFilter, excludeOwnHome, pickLifetimeHomeTransaction } from "@/lib/kernel/portal"

// TOMBSTONE: local requireContactAccess merged onto
// lib/portal/require-contact-access.ts:107 requireContactAccess (imported
// above) — §1/§6 SAME BODY census round 3, 2026-09-09. The survivor also
// destructures `error` on both reads (§3) and additionally recognises an
// accepted, unexpired portal_contact_invites row as "the contact themselves",
// which this copy did not.

// ─── SUBMIT CLIENT TESTIMONIAL (text or video) ───────────────────────────────
// The newly-closed / lifetime client leaves a testimonial IN THE PORTAL — a few words OR a short video —
// that the agent can use in marketing. Captured to agent_reviews with is_published=false (the agent
// approves before using). The agent is notified; a VIDEO testimonial is also handed to the Asset Manager
// to become a Director marketing reel (Sphere → Asset Manager). Scoped to the contact themselves.
export async function submitClientTestimonial(params: {
  contactId: string
  kind: TestimonialKind
  body?: string | null
  videoUrl?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok || !access.isContactSelf) return { ok: false, error: "Not allowed" }

  const valid = validateTestimonialSubmission({ kind: params.kind, body: params.body, videoUrl: params.videoUrl })
  if (!valid.ok) return { ok: false, error: valid.reason }

  const svc = createServiceClient()
  const { data: contact } = await svc
    .from("contacts").select("first_name, last_name, agent_id").eq("id", params.contactId).maybeSingle()
  if (!contact) return { ok: false, error: "Contact not found" }

  const reviewerName = [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || "A client"
  // Most-recent closed transaction (attribution; best-effort) — on ANY side the client
  // was on, not only the deal's main contact (wave 94, lib/kernel/portal.ts clientTransactionFilter).
  const { data: closedDeals, error: closedDealsError } = await svc
    .from("transactions").select("id, buyer_contact_id")
    .or(clientTransactionFilter(params.contactId)).eq("brokerage_id", access.brokerageId).eq("status", "closed")
    .order("close_date", { ascending: false }).limit(10)
  if (closedDealsError) console.error(`[portal-lifetime] testimonial deal read refused: ${closedDealsError.message}`)
  const txn = pickLifetimeHomeTransaction(closedDeals ?? [], params.contactId)

  const { data: insertedReview, error: insErr } = await svc.from("agent_reviews").insert({
    brokerage_id:   access.brokerageId,
    agent_id:       contact.agent_id ?? null,
    contact_id:     params.contactId,
    transaction_id: (txn as { id?: string } | null)?.id ?? null,
    reviewer_name:  reviewerName,
    kind:           params.kind,
    review_text:    params.kind === "text" ? (valid.cleanBody ?? null) : null,
    video_url:      params.kind === "video" ? ((params.videoUrl ?? "").trim() || null) : null,
    // 'internal' = captured in-app (not a public Google/Zillow review); kind distinguishes text vs video.
    platform:       "internal",
    is_published:   false, // the agent approves before using it in marketing
  })
    // The id is needed to announce the review below; without .select() the
    // insert returns null data and the lifecycle event has nothing to point at.
    .select("id")
    .single()
  if (insErr) return { ok: false, error: insErr.message }

  // MERGED IN (§1.1, BURN-C 2026-09-04) from the deleted
  // app/actions/reputation-kernel.ts:recordReviewAction — see
  // lib/reputation/review-landed.ts. This writer notified the AGENT (below) but
  // never closed the review_requests row the testimonial answers and never
  // emitted REVIEW_RECEIVED, so a client who was ASKED for a review and gave one
  // stayed on the outstanding-asks list and in the follow-up cadence.
  if (insertedReview) {
    const { onReviewLanded } = await import("@/lib/reputation/review-landed")
    await onReviewLanded({
      supabase:    svc,
      reviewId:    (insertedReview as { id: string }).id,
      brokerageId: access.brokerageId,
      agentId:     contact.agent_id ?? null,
      contactId:   params.contactId,
      platform:    "internal",
      rating:      null,
    })
  }

  // Surface to the agent so they can approve + use it.
  try {
    const agent = contact.agent_id ? await resolveContactOwnerAgent(svc, contact.agent_id) : null
    const agentUserId = (agent as { user_id?: string | null; id?: string | null } | null)?.user_id
      ?? (agent as { id?: string | null } | null)?.id ?? null
    if (agentUserId) {
      // Blind-spot burn-down (lane 75D, notification fan-out census) — sentinelWrite,
      // the SAME wrapper this file already uses below (§6), not a swallowed .then().
      await sentinelWrite(svc, svc.from("notifications").insert({
        user_id: agentUserId, brokerage_id: access.brokerageId, type: "client_testimonial_received",
        title: params.kind === "video" ? "🎥 A client left you a video testimonial" : "⭐ A client left you a testimonial",
        body: `${reviewerName} shared a ${params.kind} testimonial from their portal. Review and approve it to use in your marketing${params.kind === "video" ? " — your Asset Manager is turning it into a reel." : "."}`,
        // priority CHECK: low|medium|high|critical ('normal' is rejected → silent drop)
        entity_type: "contact", entity_id: params.contactId, priority: "medium", is_read: false,
      }), { table: "notifications", flow: "portal_testimonial_received_notify", brokerageId: access.brokerageId, reason: "the testimonial itself already saved; this is only the agent heads-up" })
    }
    // MULTI-MANAGER: a VIDEO testimonial is gold — the Sphere of Influence HANDS it to the Asset Manager
    // (video director) to commission a gated social-proof reel from the clip (Sphere decides → Asset
    // creates → on completion Campaign Orchestrator distributes). Idempotent per contact.
    if (params.kind === "video") {
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      await publishManagerSignal({
        brokerageId: access.brokerageId, fromManager: "sphere_of_influence", toManager: "asset_manager",
        signalType: "testimonial_reel_handoff", entityType: "contact", entityId: params.contactId,
        contactId: params.contactId,
        message: `${reviewerName} left a VIDEO testimonial — commission a gated social-proof reel from it.`,
        payload: { video_url: (params.videoUrl ?? "").trim(), reviewer_name: reviewerName },
      }, svc).then(() => {}, () => {})
    }
  } catch { /* notification + handoff are best-effort — never block the testimonial capture */ }

  return { ok: true }
}

// ─── SUBMIT "YOUR NEXT MOVE" INTENT ──────────────────────────────────────────
// The client TAPS a self-directed next-move option in their lifetime portal
// (move up / right-size / invest / refinance / improve / explore). A client-
// INITIATED re-transaction intent is the cleanest, most compliant lead signal
// there is — it loops the human agent in AND puts it on the manager bus: the AI
// ISA hands it to the Sphere Manager (lifetime owner), who delegates the right
// next step (buyer consult+CMA / finance review / vendor intro). No protected-
// class targeting — equity/tenure only, opt-in.
export async function submitNextMoveIntent(params: {
  contactId: string
  intent: NextMoveIntent
  note?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok || !access.isContactSelf) return { ok: false, error: "Not allowed" }
  if (!isNextMoveIntent(params.intent)) return { ok: false, error: "Unknown intent" }

  const svc = createServiceClient()
  const { data: contact } = await svc
    .from("contacts").select("first_name, last_name, agent_id").eq("id", params.contactId).maybeSingle()
  if (!contact) return { ok: false, error: "Contact not found" }

  const clientName = [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || "A client"
  const note = (params.note ?? "").toString().trim().slice(0, 500) || null
  const nextStep = nextStepForIntent(params.intent)

  // Surface to the agent (portal message + notification + kernel event) so a hot
  // re-transaction signal is never lost. agent_id can legitimately be null.
  try {
    if (contact.agent_id) {
      const { error: agentMsgErr } = await svc.from("client_portal_messages").insert({
        contact_id: params.contactId,
        agent_id: contact.agent_id,
        brokerage_id: access.brokerageId,
        direction: "client_to_agent",
        channel: "portal",
        read: false,
        body: `Next-move intent: ${params.intent.replace(/_/g, " ")}${note ? ` — "${note}"` : ""}`,
      })
      if (agentMsgErr) console.error(`[portal-lifetime] client's message to their agent NOT recorded: ${agentMsgErr.message}`)

      const agent = await resolveContactOwnerAgent(svc, contact.agent_id)
      const agentUserId = (agent as { user_id?: string | null; id?: string | null } | null)?.user_id
        ?? (agent as { id?: string | null } | null)?.id ?? null
      if (agentUserId) {
        await sentinelWrite(svc, svc.from("notifications").insert({
          user_id: agentUserId, brokerage_id: access.brokerageId, type: "next_move_intent",
          title: "🏡 A past client is thinking about their next move",
          body: `${clientName} tapped "${params.intent.replace(/_/g, " ")}" in their portal. Proposed next step: ${nextStep}.`,
          entity_type: "contact", entity_id: params.contactId, priority: "high", is_read: false,
        }), { table: "notifications", flow: "portal_next_move_intent_notify", brokerageId: access.brokerageId, reason: "the intent itself already saved; this is only the agent heads-up" })
      }

      // Audit row + reactor (MESSAGE_FROM_CONTACT has a staff-bell label — the
      // bare insert never rang it). contact.agent_id is an agents.id: it goes to
      // the agents-class agent_id column, NOT actor_user_id (FK users) — that
      // FK refusal is why this row never landed before.
      await emitKernelEvent({
        brokerageId: access.brokerageId,
        event: KernelEvent.MESSAGE_FROM_CONTACT,
        entityType: "contact",
        entityId: params.contactId,
        contactId: params.contactId,
        agentId: contact.agent_id,
        metadata: { contact_id: params.contactId, agent_id: contact.agent_id, type: "next_move_intent", intent: params.intent, note },
      }).then(() => {}, () => {})
    }

    // MULTI-MANAGER: AI ISA (hears the client) hands the intent to the Sphere
    // Manager (lifetime relationship owner), who delegates the concrete next step.
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    await publishManagerSignal({
      brokerageId: access.brokerageId, fromManager: "ai_isa", toManager: "sphere_of_influence",
      signalType: "next_move_intent", entityType: "contact", entityId: params.contactId,
      contactId: params.contactId,
      message: `${clientName} signaled a "${params.intent.replace(/_/g, " ")}" next-move intent — delegate: ${nextStep}.`,
      payload: { intent: params.intent, note, next_step: nextStep },
    }, svc).then(() => {}, () => {})
  } catch { /* notification + handoff are best-effort — never block intent capture */ }

  return { ok: true }
}

// ─── ASK YOUR HOME ANYTHING ──────────────────────────────────────────────────
// A home assistant scoped to THE CLIENT'S OWN home. Routes through the compliance-
// railed AI gateway (generateTextRouted, feature 'home_assistant_qa') with a hard
// system prompt: stay scoped, no legal/tax/lending/appraisal advice, no value
// guarantees/forecasts, no fair-housing steering, redirect to the agent when a
// human is the right next step. Deterministic fallback floor when the gateway is
// down — the client never sees an error. AI usage is metered by the gateway.
//
// LANE 90C — THE FOLLOW-UP. "No persistence (self-serve, no noise)" meant a past
// client asking what their home is worth, whether to refinance, or for a plumber
// got an answer and NO follow-up — the loop ended at the one moment a lifetime
// customer raised their hand. The question is now classified (pure,
// lib/portal/home-assistant.ts) and the matching EXISTING ask in this file is
// filed ONCE per week per kind: requestValueUpdate (the agent prepares and speaks
// the number — never the AI), submitNextMoveIntent 'refinance' (agent bell +
// Sphere Manager → finance desk), requestVendorIntro (an intro from the
// brokerage's own bench). The answer gains its acknowledgement sentence ONLY when
// the row landed — a promise the ledger does not back is never spoken.
const HOME_FOLLOW_UP_DEDUPE_DAYS = 7

/** The portal-message body prefix each survivor writes — the dedupe key. */
function homeFollowUpMarker(kind: HomeFollowUpKind, category: string | null): string {
  switch (kind) {
    case "home_value": return "requested an updated home value estimate"
    case "refinance": return "Next-move intent: refinance"
    case "vendor": return `Vendor intro request: ${(category ?? "").replace(/_/g, " ")}`
  }
}

/** File the follow-up the question earned through the EXISTING survivor; skip
 *  when the same ask already landed inside the dedupe window. Every read reads
 *  its error (§3); a refused dedupe read files nothing (fail closed — one extra
 *  bell is cheaper than a phantom "I've let your agent know"). */
async function fileHomeFollowUp(
  svc: ReturnType<typeof createServiceClient>,
  input: { contactId: string; brokerageId: string; kind: HomeFollowUpKind; question: string; knownVendorCategories: string[] },
): Promise<{ filed: boolean; deduped: boolean; category: string | null; error?: string }> {
  const category = input.kind === "vendor" ? vendorCategoryFor(input.question, input.knownVendorCategories) : null
  const marker = homeFollowUpMarker(input.kind, category)
  const since = new Date(Date.now() - HOME_FOLLOW_UP_DEDUPE_DAYS * 86_400_000).toISOString()
  const { data: recent, error: recentErr } = await svc
    .from("client_portal_messages")
    .select("id")
    .eq("contact_id", input.contactId)
    .eq("brokerage_id", input.brokerageId)
    .eq("direction", "client_to_agent")
    .gte("created_at", since)
    .ilike("body", `%${marker}%`)
    .limit(1)
    .maybeSingle()
  if (recentErr) return { filed: false, deduped: false, category, error: `dedupe read refused: ${recentErr.message}` }
  if (recent) return { filed: false, deduped: true, category }

  try {
    switch (input.kind) {
      case "home_value": {
        const r = await requestValueUpdate(input.contactId)
        return { filed: r.success === true, deduped: false, category }
      }
      case "refinance": {
        const r = await submitNextMoveIntent({ contactId: input.contactId, intent: "refinance", note: input.question })
        return { filed: r.ok, deduped: false, category, error: r.error }
      }
      case "vendor": {
        const r = await requestVendorIntro({ contactId: input.contactId, category: category ?? "home_services", reason: input.question.slice(0, 200) })
        return { filed: r.ok, deduped: false, category, error: r.error }
      }
    }
  } catch (e) {
    return { filed: false, deduped: false, category, error: (e as Error)?.message ?? "follow-up refused" }
  }
}

export async function askHomeAssistant(params: {
  contactId: string
  question: string
}): Promise<{ ok: boolean; answer?: string; error?: string; followUp?: { kind: HomeFollowUpKind; filed: boolean; deduped: boolean } }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok || !access.isContactSelf) return { ok: false, error: "Not allowed" }

  const valid = validateHomeQuestion(params.question)
  if (!valid.ok) return { ok: false, error: valid.reason }
  const question = valid.clean ?? ""

  // Reuse the same context the portal renders from (it re-checks access).
  const ctx = await getLifetimeContext(params.contactId)
  if (!ctx) return { ok: false, error: "Could not load your home." }

  const wealth = computeHomeWealthStory({
    purchasePrice: ctx.transaction?.sale_price ?? null,
    closeDate: ctx.transaction?.close_date ?? null,
    estimatedValueMid: ctx.homeValueEstimate?.estimated_value_mid,
    estimatedValueLow: ctx.homeValueEstimate?.estimated_value_low,
    estimatedValueHigh: ctx.homeValueEstimate?.estimated_value_high,
    latestGeneratedAt: ctx.homeValueEstimate?.generated_at,
    series: ctx.homeValueSeries,
  })

  const facts: HomeFacts = {
    firstName: ctx.contact?.first_name ?? null,
    agentName: (ctx.agent as { full_name?: string | null } | null)?.full_name ?? null,
    propertyAddress: ctx.transaction?.property_address ?? null,
    purchasePrice: ctx.transaction?.sale_price ?? null,
    closeDate: ctx.transaction?.close_date ?? null,
    currentValue: ctx.homeValueEstimate?.estimated_value_mid ?? null,
    estimatedEquity: wealth.hasEstimate ? wealth.estimatedEquity : null,
    gainPercent: wealth.hasEstimate ? wealth.gainPercent : null,
    marketTrend: ctx.homeValueEstimate?.market_trend ?? null,
    neighborhoodActivityCount: ctx.neighborhoodListings?.length ?? 0,
    vendorCategories: (ctx.preferredVendors ?? [])
      .map((v: { category?: string | null }) => v.category)
      .filter((c): c is string => !!c),
  }

  // WAVE 155 (lane 155F — directive F1, owner R10): a guarded question (instruction to the assistant, neighborhood character,
  // a forecast), a wire / funds alarm, or a question about THIS person's deal / lender / title / insurance is answered from the
  // RECORD, deterministically (no model), with the agent told — one task per unresolved question, the off-platform party asked
  // through the assigned human. The session's tenant (access.brokerageId) scopes every read.
  const qad = await import("@/lib/portal/question-answer-decision")
  const cls = qad.classifyPortalQuestion(question)
  if (cls.guard || cls.urgency === "critical" || cls.kind === "own_transaction" || cls.kind === "vendor_fact") {
    const svc = createServiceClient()
    const decision = await qad.decidePortalAnswer(svc, { brokerageId: access.brokerageId, contactId: params.contactId, question, agentName: facts.agentName ?? null })
    const ding = await qad.fileQuestionDing(svc, { brokerageId: access.brokerageId, contactId: params.contactId, sessionId: null, agentId: ctx.contact?.agent_id ?? null, question, decision, surface: "home_assistant" })
    if (decision.plan.notify && !ding.filed && !ding.deduped && ding.notified === 0) console.error(`[portal-lifetime] question ding not filed: ${ding.reason}`)
    return { ok: true, answer: decision.text }
  }

  let answer: string
  try {
    const { generateTextRouted } = await import("@/lib/ai/models")
    const { text } = await generateTextRouted({
      feature: "home_assistant_qa",
      system: buildHomeAssistantSystemPrompt(facts),
      prompt: question,
      maxTokens: 400,
      temperature: 0.3,
      brokerageId: access.brokerageId,
      userId: access.userId,
      agentId: ctx.contact?.agent_id ?? undefined,
    })
    const generated = (text ?? "").trim()
    // HALLUC-006 (wave 155, 155F): a figure, date or deal status the facts block does not carry is stripped; a draft that loses
    // everything is held and the deterministic floor answers. Empty / gateway-unconfigured → the floor, never an error.
    const screened = qad.screenDraftAgainstSources(generated, [buildHomeFactsBlock(facts)])
    answer = generated.length > 0 && !screened.held ? screened.text : fallbackHomeAnswer(facts)
  } catch {
    answer = fallbackHomeAnswer(facts)
  }

  // The follow-up the question earned (lane 90C) — filed through the existing
  // asks, once per week per kind; the acknowledgement rides only a landed row.
  const kind = classifyHomeFollowUp(question)
  if (!kind) return { ok: true, answer }
  // No in-house agent (a represented buyer, NAR Article 16) → nobody to route
  // the ask to; the survivors would no-op "successfully", so nothing is filed
  // and nothing is acknowledged. The answer's agent redirect is the floor.
  if (!ctx.contact?.agent_id) return { ok: true, answer, followUp: { kind, filed: false, deduped: false } }
  const filed = await fileHomeFollowUp(createServiceClient(), {
    contactId: params.contactId, brokerageId: access.brokerageId, kind, question,
    knownVendorCategories: ctx.vendorCategories ?? [],
  })
  if (filed.error) console.error(`[portal-lifetime] home-assistant follow-up (${kind}) NOT filed: ${filed.error}`)
  const acknowledged = filed.filed || filed.deduped
  return {
    ok: true,
    answer: acknowledged ? `${answer} ${followUpAcknowledgement(kind, facts.agentName)}` : answer,
    followUp: { kind, filed: filed.filed, deduped: filed.deduped },
  }
}

// ─── REQUEST A VENDOR INTRO (maintenance card → marketplace) ─────────────────
// The homeowner taps a maintenance suggestion's "request an intro" — a concierge
// ask routed to their agent (portal message + notification). Light-touch by
// design (no cross-manager workflow): the agent personally connects them with a
// trusted local pro. category is a free-text vendor category; reason is the
// upkeep suggestion that prompted it.
export async function requestVendorIntro(params: {
  contactId: string
  category: string
  reason?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok || !access.isContactSelf) return { ok: false, error: "Not allowed" }

  const category = (params.category ?? "").toString().trim().slice(0, 60)
  if (!category) return { ok: false, error: "Missing category" }
  const reason = (params.reason ?? "").toString().trim().slice(0, 200) || null

  const svc = createServiceClient()
  const { data: contact } = await svc
    .from("contacts").select("first_name, last_name, agent_id").eq("id", params.contactId).maybeSingle()
  if (!contact) return { ok: false, error: "Contact not found" }
  if (!contact.agent_id) return { ok: true } // no in-house agent to route to; silently succeed

  const clientName = [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || "A client"
  const label = category.replace(/_/g, " ")

  try {
    await sentinelWrite(svc, svc.from("client_portal_messages").insert({
      contact_id: params.contactId, agent_id: contact.agent_id, brokerage_id: access.brokerageId,
      direction: "client_to_agent", channel: "portal", read: false,
      body: `Vendor intro request: ${label}${reason ? ` — ${reason}` : ""}`,
    }), { table: "client_portal_messages", flow: "portal_vendor_intro_request", brokerageId: access.brokerageId, reason: "the request is also recorded on its own rows; a lost agent-inbox copy is ledgered" })

    const agent = await resolveContactOwnerAgent(svc, contact.agent_id)
    const agentUserId = (agent as { user_id?: string | null; id?: string | null } | null)?.user_id
      ?? (agent as { id?: string | null } | null)?.id ?? null
    if (agentUserId) {
      await sentinelWrite(svc, svc.from("notifications").insert({
        user_id: agentUserId, brokerage_id: access.brokerageId, type: "vendor_intro_request",
        title: `🔧 ${clientName} wants a ${label} pro`,
        body: `${clientName} asked for an intro to a trusted ${label} provider${reason ? ` (${reason})` : ""}. A quick connection keeps you their go-to resource.`,
        entity_type: "contact", entity_id: params.contactId, priority: "medium", is_read: false,
      }), { table: "notifications", flow: "portal_vendor_intro_request_notify", brokerageId: access.brokerageId, reason: "the request itself already saved; this is only the agent heads-up" })
    }
  } catch { /* best-effort — never block the request */ }

  return { ok: true }
}

// ─── SET LIFETIME SEGMENT (staff only) ───────────────────────────────────────
// The agent/staff flags a past client as 'relocated' (left our market) or back to
// 'local_owner'. Neutral market fact only — the REASON (age/health/family) is
// never collected. Switching to 'relocated' moves them to the referral-out +
// stay-in-touch nurture lane (their portal stops showing equity/maintenance/
// next-move they can't use).
export async function setLifetimeSegment(params: {
  contactId: string
  segment: LifetimeSegment
}): Promise<{ ok: boolean; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  // Staff only — a client cannot reclassify their own market segment.
  if (!access.ok || access.isContactSelf) return { ok: false, error: "Not allowed" }

  const segment = normalizeLifetimeSegment(params.segment)
  const svc = createServiceClient()
  const { error } = await svc
    .from("contacts")
    .update({ lifetime_segment: segment })
    .eq("id", params.contactId)
    .eq("brokerage_id", access.brokerageId)
  if (error) return { ok: false, error: error.message }

  // When a client becomes 'relocated', generate their portal welcome ONCE through
  // the brand-voice gateway (NOT hardcoded) with a deterministic floor — and the
  // gateway's Fair-Housing redraft keeps it neutral (never references age/health/
  // why they moved). Stored on the contact so the portal reads it without an LLM
  // call per render. Best-effort: a failure just leaves the card's built-in floor.
  if (segment === "relocated") {
    try {
      const { data: c } = await svc.from("contacts")
        .select("first_name, agent_id, metadata").eq("id", params.contactId).maybeSingle()
      const agent = (c as { agent_id?: string | null } | null)?.agent_id
        ? await resolveContactOwnerAgent(svc, (c as { agent_id?: string | null }).agent_id!)
        : null
      const agentFirst = (agent as { full_name?: string | null } | null)?.full_name?.split(" ")[0] ?? null
      const { generateClientMessage } = await import("@/lib/agents/generate-client-message")
      const welcome = await generateClientMessage({
        brokerageId: access.brokerageId,
        audience: "seller",
        purpose:
          "Warmly reassure a PAST CLIENT who has moved out of our market that we're still their resource from afar. Make two offers, gently and with no pressure: (1) we'll personally connect them with a trusted, hand-picked agent in their NEW area, and (2) we'd be honored to help anyone they refer who's still local. Keep it short and human. NEVER mention or imply age, health, family status, retirement, or the reason they moved.",
        recipientFirstName: (c as { first_name?: string | null } | null)?.first_name ?? null,
        allowNumbers: false,
        fallback: {
          subject: "Wherever you are, you're still family",
          body: `${agentFirst ? `${agentFirst} is` : "We're"} still here for you, even from a distance. If you're moving somewhere new, we'll connect you with a top agent in your new area — hand-picked, no cold searching. And if you know someone buying or selling back here, we'd be honored to take great care of them.`,
        },
      })
      const meta = ((c as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}) as Record<string, unknown>
      await sentinelWrite(svc,
        svc.from("contacts").update({
          metadata: { ...meta, relocated_welcome: { subject: welcome.subject, body: welcome.body, generated: welcome.generated } },
        }).eq("id", params.contactId).eq("brokerage_id", access.brokerageId),
        { table: "contacts", flow: "portal_lifetime_relocated_welcome_cache", brokerageId: access.brokerageId, reason: "caches a generated relocation welcome draft on contact metadata; the card renders its own fallback copy when the draft is absent, so a lost cache costs a regeneration and never blocks the segment change (the enclosing catch already said this — it just could not see a RESOLVED refusal)", }
      )
    } catch { /* floor lives in the card — never block the segment change */ }
  }

  return { ok: true }
}

// ─── REQUEST A RELOCATION REFERRAL (relocated client → agent in new area) ─────
// A relocated past client taps "help me find a great agent where I'm moving."
// We don't serve their new market — but our agent can place a referral to a
// trusted agent there (goodwill + a referral fee, and the relationship stays
// warm). Routes to the agent AND onto the manager bus (Sphere owns referral-out).
export async function requestRelocationReferral(params: {
  contactId: string
  newArea?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok || !access.isContactSelf) return { ok: false, error: "Not allowed" }

  const newArea = (params.newArea ?? "").toString().trim().slice(0, 120) || null

  const svc = createServiceClient()
  const { data: contact } = await svc
    .from("contacts").select("first_name, last_name, agent_id").eq("id", params.contactId).maybeSingle()
  if (!contact) return { ok: false, error: "Contact not found" }

  const clientName = [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || "A past client"

  try {
    if (contact.agent_id) {
      await sentinelWrite(svc, svc.from("client_portal_messages").insert({
        contact_id: params.contactId, agent_id: contact.agent_id, brokerage_id: access.brokerageId,
        direction: "client_to_agent", channel: "portal", read: false,
        body: `Relocation referral request${newArea ? ` — moving to ${newArea}` : ""}.`,
      }), { table: "client_portal_messages", flow: "portal_relocation_request", brokerageId: access.brokerageId, reason: "the referral request is also recorded on its own rows; a lost agent-inbox copy is ledgered" })

      const agent = await resolveContactOwnerAgent(svc, contact.agent_id)
      const agentUserId = (agent as { user_id?: string | null; id?: string | null } | null)?.user_id
        ?? (agent as { id?: string | null } | null)?.id ?? null
      if (agentUserId) {
        await sentinelWrite(svc, svc.from("notifications").insert({
          user_id: agentUserId, brokerage_id: access.brokerageId, type: "relocation_referral_request",
          title: `📦 ${clientName} needs an agent in their new area`,
          body: `${clientName} asked for a referral to a trusted agent${newArea ? ` in ${newArea}` : " where they're moving"}. Place the referral — goodwill now, a referral fee at close.`,
          entity_type: "contact", entity_id: params.contactId, priority: "high", is_read: false,
        }), { table: "notifications", flow: "portal_relocation_referral_request_notify", brokerageId: access.brokerageId, reason: "the request itself already saved; this is only the agent heads-up" })
      }
    }

    // MULTI-MANAGER: the Sphere Manager owns referral-out — hand it the request.
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    await publishManagerSignal({
      brokerageId: access.brokerageId, fromManager: "ai_isa", toManager: "sphere_of_influence",
      signalType: "relocation_referral_request", entityType: "contact", entityId: params.contactId,
      contactId: params.contactId,
      message: `${clientName} is relocating${newArea ? ` to ${newArea}` : ""} — place an outbound agent referral.`,
      payload: { new_area: newArea },
    }, svc).then(() => {}, () => {})
  } catch { /* best-effort — never block the request */ }

  return { ok: true }
}

// ─── GET LIFETIME CONTEXT ────────────────────────────────────────────────────
export async function getLifetimeContext(contactId: string) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return null

  const supabase = createServiceClient()

  // Get contact (without broken embedded join) — scoped to brokerage
  const { data: contact } = await supabase
    .from("contacts")
    .select(`
      id,
      first_name,
      last_name,
      buyer_stage,
      agent_id,
      lifetime_segment,
      metadata
    `)
    .eq("id", contactId)
    .eq("brokerage_id", access.brokerageId)
    .maybeSingle()

  if (!contact) return null

  // Brand-voiced relocated welcome (generated at segment-set, floor in the card).
  const relocatedWelcome = ((contact as { metadata?: { relocated_welcome?: { subject?: string; body?: string } } | null }).metadata?.relocated_welcome) ?? null

  // Resolve agent via kernel identity function
  const agentInfo = contact.agent_id
    ? await resolveContactOwnerAgent(supabase, contact.agent_id)
    : null

  // Get closed transaction — scoped to brokerage
  // Every side the client was on (wave 94) — a dual or seller client's deal is found
  // through buyer_contact_id / seller_contact_id, not only the main contact_id.
  const { data: closedDeals, error: closedDealsError } = await supabase
    .from("transactions")
    .select(`
      id,
      property_address,
      status,
      close_date,
      sale_price:purchase_price,
      offer_price:purchase_price,
      created_at,
      buyer_contact_id,
      listing_id
    `)
    .or(clientTransactionFilter(contactId))
    .eq("brokerage_id", access.brokerageId)
    .eq("status", "closed")
    .order("close_date", { ascending: false })
    .limit(10)
  if (closedDealsError) console.error(`[portal-lifetime] lifetime home read refused: ${closedDealsError.message}`)
  const transaction = pickLifetimeHomeTransaction(closedDeals ?? [], contactId)

  // Get latest home value estimate — scoped
  const { data: homeValueEstimate } = await supabase
    .from("home_value_estimates")
    .select("*")
    .eq("contact_id", contactId)
    .eq("brokerage_id", access.brokerageId)
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  // Get the value series over time (oldest → newest) so the portal can render
  // the "home wealth story" — purchase price → today's value as a living curve.
  // Realized history only; no forward forecast (compliance-safe).
  const { data: valueSeriesRaw } = await supabase
    .from("home_value_estimates")
    .select("estimated_value_mid, estimated_value_low, estimated_value_high, generated_at")
    .eq("contact_id", contactId)
    .eq("brokerage_id", access.brokerageId)
    .order("generated_at", { ascending: true })
    .limit(24)
  const homeValueSeries = (valueSeriesRaw ?? []).filter(
    (p: any) => typeof p.estimated_value_mid === "number" && p.estimated_value_mid > 0,
  )

  // Get recent touchpoints — scoped
  const { data: touchpoints } = await supabase
    .from("lifetime_customer_touchpoints")
    .select("*")
    .eq("contact_id", contactId)
    .eq("brokerage_id", access.brokerageId)
    .order("sent_date", { ascending: false })
    .limit(5)

  // Get referrals submitted by this contact — scoped (live schema column is referred_by)
  const { data: referrals } = await supabase
    .from("referrals")
    .select("*")
    .eq("referred_by", contactId)
    .eq("brokerage_id", access.brokerageId)
    .order("created_at", { ascending: false })

  // THE PREFERRED VENDORS A LIFETIME CLIENT SEES. This ran its own `vendors`
  // query and ranked by rating, because `vendors` has no preferred column — but
  // the flag it needed lives on vendor_directory, which premium-placement writes
  // when a vendor PAYS the brokerage for featured placement. Ranking by rating
  // here meant the paid vendor was simply one of the list, in whatever order
  // their star average happened to fall. Same shared resolver as the portal
  // vendors page (m303), so "preferred" means one thing across the product.
  const { resolveContactVendors: resolveLifetimeVendors } = await import("@/lib/vendor-marketplace/resolve-contact-vendors")
  const preferredVendors = (await resolveLifetimeVendors(supabase as never, {
    contactId,
    brokerageId: access.brokerageId,
    teamId: null,
    stage: "forever",
    audienceTags: ["lifetime_customer"],
  })).slice(0, 3)

  // All vendor categories the brokerage marketplace carries (not just preferred) —
  // lets the maintenance card decide "request an intro" vs "browse pros".
  // vendors replaced vendor_directory — vendor_directory was a writer-less legacy twin (burn-down round 4 repoint)
  const { data: allVendorCats } = await supabase
    .from("vendors")
    .select("category")
    .eq("brokerage_id", access.brokerageId)
    .not("category", "is", null)
    .limit(200)
  const vendorCategories = Array.from(
    new Set((allVendorCats ?? []).map((v: { category?: string | null }) => (v.category ?? "").toLowerCase().trim()).filter(Boolean)),
  )

  // Get neighborhood activity (recent listings near same city/address) — scoped
  let neighborhoodListings: any[] = []
  if (transaction?.property_address) {
    // Extract city/zip from address - simple heuristic: last 2 parts after last comma
    const parts = transaction.property_address.split(",").map((p: string) => p.trim())
    const cityState = parts.length >= 2 ? parts[parts.length - 2] : parts[0]
    if (cityState) {
      const { data: nearby } = await supabase
        .from("listings")
        .select("id, address, list_price, status, created_at")
        .eq("brokerage_id", access.brokerageId)
        .ilike("address", `%${cityState}%`)
        .in("status", ["active", "sold", "pending"])
        .order("created_at", { ascending: false })
        .limit(6)
      // The client's OWN home never counts as neighbourhood activity (wave 96 —
      // listing_id is now selected above, and the street line catches a home with
      // no listing id). One extra row is read so the list still shows five.
      neighborhoodListings = excludeOwnHome(nearby ?? [], transaction).slice(0, 5)
    }
  }

  return {
    contact,
    agent: agentInfo,
    transaction,
    relocatedWelcome,
    homeValueEstimate,
    homeValueSeries,
    touchpoints: touchpoints || [],
    referrals: referrals || [],
    preferredVendors,
    vendorCategories,
    neighborhoodListings,
  }
}

// ─── SUBMIT REFERRAL ─────────────────────────────────────────────────────────
export async function submitReferral(data: {
  contactId: string
  referredName: string
  referredContact: string
  relationship?: string
  /** Free-text context from the referring client ("relocating in spring, wants
   *  a yard"). Optional; capped and control-character-stripped below. */
  notes?: string
}) {
  const access = await requireContactAccess(data.contactId)
  if (!access.ok) throw new Error("Forbidden")

  const supabase = createServiceClient()

  // THE CLIENT'S OWN WORDS. The portal form held a `notes` field that was never
  // rendered and never sent, and this action had no parameter for it, so the
  // qualifying context the brokerage's routing wants (§5 — leads belong to the
  // brokerage) was lost on both sides. It lands in `referrals.notes` (TEXT,
  // scripts/180-create-past-client-referral-system.sql:53) behind the
  // contact-line this action already wrote there, and in the agent's portal
  // message, so app/referrals/pipeline/page.tsx:165 and the inbox both show it.
  // Sanitized: control characters out, trimmed, hard cap — a "use server"
  // export is a public endpoint and the body is not trusted for length.
  const REFERRAL_NOTE_MAX = 500
  const clientNote = String(data.notes ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, REFERRAL_NOTE_MAX)

  // Get contact's agent. Note: agent_id can legitimately be NULL when the contact came
  // through the public listing page disclosing they're already represented by another
  // agent (NAR Article 16 — we don't auto-poach). Distinguish "contact missing" (real
  // error) from "contact exists but has no in-house agent" (legitimate state — referral
  // is recorded but routed to the brokerage's referral queue instead of a specific
  // agent).
  const { data: contact } = await supabase
    .from("contacts")
    .select("agent_id, brokerage_id")
    .eq("id", data.contactId)
    .eq("brokerage_id", access.brokerageId)
    .maybeSingle()

  if (!contact) throw new Error("Contact not found")

  // WAVE 159 DEC 23 (lane ID, owner directive §5 "one referral workflow"). TOMBSTONE — what stood here inserted the referrals row
  // directly: the referred person was never recorded (no Contact, no Lead — a phone or e-mail typed into a note), the identity
  // verdict never asked, the referrer's book never applied. The survivor is THE ONE referral workflow,
  // lib/referrals/referral-record.ts recordReferral → runReferralIntake: the referring CLIENT is the referrer (a contact of this
  // brokerage, read in the session's tenant), so a client of an active agent is that agent's DIRECT BOOK (a Contact assigned to
  // them at once, judged by THE identity verdict — a household member under another first name is their own person); a client
  // with no in-house agent sends the person to the brokerage (a Lead). No consent is set; the client's words stay a note.
  const typed = String(data.referredContact ?? "").trim()
  const typedEmail = typed.includes("@") ? typed : null
  const typedPhone = !typedEmail && typed.replace(/\D/g, "").length >= 10 ? typed : null
  const nameParts = String(data.referredName ?? "").trim().split(/\s+/).filter(Boolean)
  const { recordReferral } = await import("@/lib/referrals/referral-record")
  const recorded = await recordReferral(supabase as never, {
    brokerageId: access.brokerageId,
    channel: "public_form",
    enteredByUserId: null, // a portal client is not a staff seat
    fallbackAgentId: contact.agent_id ?? null,
    referrer: { contactId: data.contactId },
    referred: { firstName: nameParts[0] ?? null, lastName: nameParts.slice(1).join(" ") || null, email: typedEmail, phone: typedPhone },
    referralSource: "client_portal",
    referralName: data.referredName,
    sourceContactName: data.referredName,
    notes:
      data.referredContact +
      (data.relationship ? ` (${data.relationship})` : "") +
      (clientNote ? `\n${clientNote}` : ""),
    status: "received", // CHECK: received|contacted|qualified|assigned|under_contract|closed|lost (no 'new')
  })
  for (const w of recorded.warnings) console.warn(`[portal-lifetime] referral: ${w}`)
  if (!recorded.ok || !recorded.referralId) throw new Error(recorded.reason ?? "The referral could not be recorded.")
  const referral = { id: recorded.referralId }

  // Skip the agent-side notification when the contact has no assigned in-house agent
  // (represented buyer case). The referral row is still recorded for the brokerage to
  // route from its referrals queue; the portal message to a specific agent would have
  // no valid recipient.
  if (contact.agent_id) {
    const { error: referralMsgErr } = await supabase.from("client_portal_messages").insert({
      contact_id: data.contactId,
      agent_id: contact.agent_id,
      brokerage_id: contact.brokerage_id,
      direction: "client_to_agent",
      channel: "portal",
      read: false,
      body:
        `New referral: ${data.referredName} (${data.referredContact})${data.relationship ? ` - ${data.relationship}` : ""}` +
        (clientNote ? `\nTheir note: ${clientNote}` : ""),
    })
    if (referralMsgErr) console.error(`[portal-lifetime] client's referral message to their agent NOT recorded: ${referralMsgErr.message}`)

    // Emit kernel event - resolve agent via kernel identity function. Audit row +
    // reactor; contact.agent_id is agents-class → agent_id, never actor_user_id
    // (FK users — the refusal that kept this row from landing).
    const agentData = await resolveContactOwnerAgent(supabase, contact.agent_id)
    await emitKernelEvent({
      brokerageId: agentData?.brokerage_id ?? contact.brokerage_id,
      event: KernelEvent.MESSAGE_FROM_CONTACT,
      entityType: "contact",
      entityId: data.contactId,
      contactId: data.contactId,
      agentId: contact.agent_id,
      metadata: {
        contact_id: data.contactId,
        referred_name: data.referredName,
        agent_id: contact.agent_id,
        referral_id: referral?.id,
        type: "referral_submitted",
      },
    })
  }

  return referral
}

// ─── GET REFERRAL HISTORY ────────────────────────────────────────────────────
export async function getReferralHistory(contactId: string) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return []

  const supabase = createServiceClient()

  const { data: referrals } = await supabase
    .from("referrals")
    .select(`
      id,
      referred_name:referral_name,
      referred_contact:source_contact_name,
      referral_status:status,
      notes,
      created_at
    `)
    .eq("referred_by", contactId)
    .eq("brokerage_id", access.brokerageId)
    .order("created_at", { ascending: false })

  return referrals || []
}

// ─── GET TRANSACTION HISTORY ─────────────────────────────────────────────────
export async function getTransactionHistory(contactId: string) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return null

  const supabase = createServiceClient()

  // Get closed transaction with milestones — scoped
  // Every side the client was on (wave 94 — see clientTransactionFilter).
  const { data: closedDeals, error: closedDealsError } = await supabase
    .from("transactions")
    .select(`
      id,
      property_address,
      status,
      close_date,
      sale_price:purchase_price,
      offer_price:purchase_price,
      offer_date:contract_date,
      created_at,
      buyer_contact_id,
      transaction_milestones(
        id,
        milestone_name,
        status,
        completed_date:completed_at,
        target_date
      )
    `)
    .or(clientTransactionFilter(contactId))
    .eq("brokerage_id", access.brokerageId)
    .eq("status", "closed")
    .order("close_date", { ascending: false })
    .limit(10)
  if (closedDealsError) console.error(`[portal-lifetime] transaction history read refused: ${closedDealsError.message}`)
  const transaction = pickLifetimeHomeTransaction(closedDeals ?? [], contactId)

  if (!transaction) return null

  // Get transaction documents — scoped
  const { data: documents } = await supabase
    .from("transaction_documents")
    .select("id, document_type:doc_type, file_name:doc_label, file_url:storage_url, created_at")
    .eq("transaction_id", transaction.id)
    .eq("brokerage_id", access.brokerageId)
    .order("created_at", { ascending: false })

  return {
    ...transaction,
    documents: (documents || []).map((d: any) => ({ ...d, file_url: documentOpenHref(d.file_url) })), // wave 154 (154M): file_url aliases a stored docref:// reference
  }
}

// ─── GET MARKET UPDATES ──────────────────────────────────────────────────────
export async function getMarketUpdates(contactId: string) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return { estimates: [], touchpoints: [] }

  const supabase = createServiceClient()

  // Get home value estimates history — scoped
  const { data: estimates } = await supabase
    .from("home_value_estimates")
    .select("*")
    .eq("contact_id", contactId)
    .eq("brokerage_id", access.brokerageId)
    .order("generated_at", { ascending: true })

  // Get market update touchpoints — scoped
  const { data: touchpoints } = await supabase
    .from("lifetime_customer_touchpoints")
    .select("*")
    .eq("contact_id", contactId)
    .eq("brokerage_id", access.brokerageId)
    // lifetime_customer_touchpoints has no 'anniversary' — it says home_anniversary.
    .in("touchpoint_type", ["market_update"])
    .order("sent_date", { ascending: false })

  return {
    estimates: estimates || [],
    touchpoints: touchpoints || [],
  }
}

// ─── REQUEST VALUE UPDATE ────────────────────────��───────────────────────────
export async function requestValueUpdate(contactId: string) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) throw new Error("Forbidden")

  // WAVE 155 (155R17): the receipt — the gate's SESSION user (the client or staff) and tenant; subject = the Contact.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: access.brokerageId, action: "portal.value_update.request", actor: { type: "user", userId: access.userId }, subject: { type: "contact", id: contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; error?: string }> => {
  const supabase = createServiceClient()

  // Get contact's agent
  const { data: contact } = await supabase
    .from("contacts")
    .select("agent_id, first_name, last_name")
    .eq("id", contactId)
    .eq("brokerage_id", access.brokerageId)
    .single()

  // Two distinct failures wore one message. `!contact` means the row is absent
  // (or belongs to another brokerage) — "not found" is true. `!contact.agent_id`
  // means the row IS here and simply has nobody assigned to receive the request,
  // and telling that client "not found" sends them looking for a record that is
  // sitting right in front of them. Separate the checks; name the real gap.
  if (!contact) throw new Error("Contact not found")
  if (!contact.agent_id) {
    throw new Error("This contact has no assigned agent yet, so there is nobody to send the request to.")
  }

  // Send message to agent
  const { error: valueReqMsgErr } = await supabase.from("client_portal_messages").insert({
    contact_id: contactId,
    brokerage_id: access.brokerageId,
    agent_id: contact.agent_id,
    direction: "client_to_agent",
    body: `${contact.first_name || "Client"} requested an updated home value estimate.`,
    channel: "portal",
    read: false,
    created_at: new Date().toISOString(),
  })
  if (valueReqMsgErr) {
    console.error(`[portal-lifetime] client's home-value request NOT delivered to their agent: ${valueReqMsgErr.message}`)
    // §3: a refused insert is not a delivered request — the follow-up filer (fileHomeFollowUp) reads `success` to decide whether
    // the client is told it was filed; it used to read true here for a request that never reached the agent.
    return { success: false, error: "Your request could not be delivered to your agent — please try again." }
  }

  return { success: true }
  })
}

// ─── GET VENDOR RESOURCES ────────────────────────────────────────────────────
export async function getVendorResources(contactId: string) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return []

  const supabase = createServiceClient()

  // ONE RESOLVER (m303). This ran its own `vendors` query and noted that the
  // curation columns did not exist there — which was true of `vendors` and not
  // true of the system: they live on vendor_directory, which premium-placement
  // writes when a vendor PAYS for featured placement. Reading the bench meant
  // portal visibility, display priority and the preferred badge were all
  // ignored on the surface the placement was sold for. Now routed through the
  // shared resolver so this page and /portal/[contactId]/vendors cannot
  // disagree about who a client should see.
  const { resolveContactVendors } = await import("@/lib/vendor-marketplace/resolve-contact-vendors")
  const curated = await resolveContactVendors(supabase as never, {
    contactId,
    brokerageId: access.brokerageId,
    teamId: null,
    // No transaction context on this surface — the lifetime toolkit is the
    // "forever" stage by definition, and audience tags are unfiltered here.
    stage: "forever",
    audienceTags: ["lifetime_customer"],
  })
  return curated
}

// ─── PROPERTY FEEDBACK (portal) ──────────────────────────────────────────────
/**
 * The buyer's own verdict on a property, from the persona portal.
 *
 * THIS EXISTED AS A LIE. The rating dialog collected a vote AND a comment, then
 * handleRateProperty toasted "Your feedback has been recorded" and closed —
 * calling nothing. Both values were dropped on the floor. That is the most
 * expensive possible place to lose data: a buyer telling their agent, in their
 * own words, why a house does or does not work is the highest-signal input in
 * the whole buyer journey, and the OS threw it away while thanking them for it.
 *
 * The sibling surface (CollaborativeSearchDashboard) already did this properly
 * via rateProperty(), but that lane writes property_family_ratings and needs a
 * collaborative_search_id, which the persona portal has no concept of. The
 * right home is property_feedback, keyed by contact — which is exactly what the
 * agent-side matcher already reads to learn preferences, so a portal rating now
 * feeds the same brain.
 */
export async function submitPropertyFeedback(params: {
  contactId: string
  propertyId: string
  vote: "love" | "like" | "neutral" | "dislike" | "pass"
  comments?: string
}): Promise<{ success: boolean; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok) return { success: false, error: "Forbidden" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: access.brokerageId, action: "portal.property_feedback.submit", actor: { type: "user", userId: access.userId }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { vote: params.vote, contact_self: access.isContactSelf } }, async () => {

  // A 1-5 scale so the agent-side preference learner can rank, alongside the
  // word the buyer actually chose.
  const INTEREST: Record<string, number> = { love: 5, like: 4, neutral: 3, dislike: 2, pass: 1 }

  const supabase = createServiceClient()

  // Prove the voted id against the brokerage's own listings so listing_id can be
  // stamped. This portal is an in-house inventory surface, but its cards can also
  // hold non-listings rows (external search results), so the proof is conditional
  // rather than a refusal: an unproven id keeps listing_id NULL and the vote still
  // records, same as before. Scoped to access.brokerageId — a foreign tenant's
  // listing id must not be stamped into this brokerage's feedback (§4).
  // With listing_id stamped, the agent-side preference learner's `listings(*)`
  // embed (app/actions/ai-property-matching.ts) finally resolves for portal votes
  // — the brain gets the house with the vote instead of "- loved: undefined".
  // property_id stays: a "property_id" holding a listings.id is not a property id
  // (m542 precedent) and now has zero readers — a future-drop candidate for a
  // migration, not an application-code decision.
  const { data: provenListing, error: listingProofError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", params.propertyId)
    .eq("brokerage_id", access.brokerageId)
    .maybeSingle()
  if (listingProofError) {
    // §3: a refused read resolves — log it; the vote still records, unstamped.
    console.error("[portal-lifetime] submitPropertyFeedback: listings proof refused:", listingProofError.message)
  }

  const { error } = await supabase.from("property_feedback").insert({
    contact_id: params.contactId,
    property_id: params.propertyId,
    listing_id: provenListing ? params.propertyId : null,
    brokerage_id: access.brokerageId,
    feedback_type: params.vote,
    interest_level: INTEREST[params.vote] ?? 3,
    notes: params.comments?.trim() || null,
    source: "portal",
    created_at: new Date().toISOString(),
  })

  if (error) return { success: false, error: error.message }
  return { success: true }
  })
}
