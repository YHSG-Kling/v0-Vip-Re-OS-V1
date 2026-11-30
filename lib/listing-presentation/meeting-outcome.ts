/**
 * lib/listing-presentation/meeting-outcome.ts — WAVE 157 (lane 157M.3, owner ruling 6).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * THE LISTING APPOINTMENT'S JOURNEY TRANSITIONS WHEN THE AGENT RECORDS THE MEETING OUTCOME — not on a timer. At 968ce599 nothing
 * recorded what happened at the meeting at all: the presell ran up to the appointment and then the journey simply stopped, with
 * no decision, no agreed next steps and no owner for any of them.
 *
 * The record (calendar_events.metadata.meeting_outcome on the booking itself — the row every presell reader already keys on):
 *   decision       — one of MEETING_DECISIONS;
 *   agreed         — what was agreed, in the agent's words;
 *   action_items   — each with an OWNER and a DATE (an item without both is refused, never stored half-formed);
 *   open_questions — what is still unanswered;
 *   recorded_by / recorded_at — the session user and the moment.
 * Then:
 *   · the seller presell is OVER — every outstanding pre-appointment touch is withdrawn with the reason (157M.1's one withdraw);
 *   · `listing_agreement_signed` hands the seller to the LISTING / COMPLIANCE gates (the representation review gate decides whether
 *     the agreement is actually executed — the agent's word is the claim, not the verdict) and never starts a new seller presell;
 *   · any follow-on is PROPOSED by the arbiter (arbitrateFollowUp — the one closed-menu validator) from the recorded outcome,
 *     with that basis shown. Nothing here sets a follow-up timer, and nothing is sent: the proposal is for the agent.
 */
import type { ArbiterDecide } from "@/lib/ai-isa/followup-arbiter"

type Svc = { from: (t: string) => any }

export const MEETING_DECISIONS = ["listing_agreement_signed", "will_list_pending_agreement", "needs_more_time", "chose_another_agent", "not_selling"] as const
export type MeetingDecision = (typeof MEETING_DECISIONS)[number]

export interface MeetingActionItem { what: string; owner: string; dueDate: string }
export interface MeetingOutcomeInput { decision: MeetingDecision; agreed: string; actionItems: MeetingActionItem[]; openQuestions: string[] }

/** PURE — a meeting outcome is whole or it is refused, in words. */
export function validateMeetingOutcome(i: Partial<MeetingOutcomeInput> | null | undefined): { ok: true; value: MeetingOutcomeInput } | { ok: false; errors: string[] } {
  const errors: string[] = []
  if (!i || !MEETING_DECISIONS.includes(i.decision as MeetingDecision)) errors.push(`Choose what the seller decided (${MEETING_DECISIONS.join(", ")}).`)
  const agreed = typeof i?.agreed === "string" ? i.agreed.trim() : ""
  if (agreed.length < 3) errors.push("Say what was agreed at the meeting.")
  const items = Array.isArray(i?.actionItems) ? i!.actionItems : []
  items.forEach((a, n) => {
    if (!a || typeof a.what !== "string" || !a.what.trim()) errors.push(`Action item ${n + 1} needs a description.`)
    if (!a || typeof a.owner !== "string" || !a.owner.trim()) errors.push(`Action item ${n + 1} needs an owner.`)
    if (!a || typeof a.dueDate !== "string" || !Number.isFinite(Date.parse(a.dueDate))) errors.push(`Action item ${n + 1} needs a date.`)
  })
  const qs = Array.isArray(i?.openQuestions) ? i!.openQuestions.filter((q) => typeof q === "string" && q.trim()).map((q) => q.trim()) : []
  if (errors.length) return { ok: false, errors }
  return { ok: true, value: { decision: i!.decision as MeetingDecision, agreed, actionItems: items.map((a) => ({ what: a.what.trim(), owner: a.owner.trim(), dueDate: a.dueDate })), openQuestions: qs } }
}

/** PURE — where the journey goes from a recorded decision. A signed agreement goes to the listing / compliance gates, never a presell. */
export function journeyTransitionFor(decision: MeetingDecision): { stage: string; startsSellerPresell: false; gate: string | null } {
  switch (decision) {
    case "listing_agreement_signed":     return { stage: "listing_compliance_review", startsSellerPresell: false, gate: "representation_review" }
    case "will_list_pending_agreement":  return { stage: "listing_agreement_pending", startsSellerPresell: false, gate: null }
    case "needs_more_time":              return { stage: "seller_nurture", startsSellerPresell: false, gate: null }
    case "chose_another_agent":          return { stage: "closed_lost", startsSellerPresell: false, gate: null }
    case "not_selling":                  return { stage: "closed_not_selling", startsSellerPresell: false, gate: null }
  }
}

export interface RecordMeetingOutcomeResult {
  ok: boolean
  error?: string
  transition?: ReturnType<typeof journeyTransitionFor>
  withdrawnTouches?: number
  followOn?: { optionId: string; rationale: string; source: string; basis: string[] } | null
}

/**
 * Record the outcome on the booking (tenant-pinned, counted), close the presell, and ask the arbiter for a follow-on proposal
 * from that outcome. The CALLER has already gated the session (the booking's agent or a tenant admin) and passes the session
 * tenant — never one from the request.
 */
export async function recordMeetingOutcome(
  svc: Svc,
  a: { brokerageId: string; appointmentId: string; actorUserId: string; outcome: MeetingOutcomeInput; now: Date },
  deps: { decide?: ArbiterDecide } = {},
): Promise<RecordMeetingOutcomeResult> {
  const { data: ev, error } = await svc.from("calendar_events").select("id, brokerage_id, metadata, entity_type, entity_id, start_at").eq("id", a.appointmentId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The appointment could not be read: ${error.message}` }
  if (!ev) return { ok: false, error: "That appointment is not in your brokerage." }
  const transition = journeyTransitionFor(a.outcome.decision)
  const record = {
    decision: a.outcome.decision, agreed: a.outcome.agreed,
    action_items: a.outcome.actionItems.map((x) => ({ what: x.what, owner: x.owner, due_date: x.dueDate })),
    open_questions: a.outcome.openQuestions,
    recorded_by: a.actorUserId, recorded_at: a.now.toISOString(),
    transition,
  }
  const metadata = { ...((ev as { metadata?: Record<string, unknown> | null }).metadata ?? {}), meeting_outcome: record }
  const { data: upd, error: upErr } = await svc.from("calendar_events").update({ metadata }).eq("id", a.appointmentId).eq("brokerage_id", a.brokerageId).select("id")
  if (upErr) return { ok: false, error: `The outcome was not saved: ${upErr.message}` }
  if (!Array.isArray(upd) || upd.length !== 1) return { ok: false, error: "The outcome was not saved — the appointment did not match." }

  // The presell is over once the meeting has an outcome: outstanding touches are withdrawn with the reason (never sent after it).
  let withdrawnTouches = 0
  const { data: presRows, error: prErr } = await svc.from("listing_presentations").select("id, contact_id").eq("brokerage_id", a.brokerageId).eq("appointment_id", a.appointmentId)
  if (prErr) console.error(`[meeting-outcome] presentations for ${a.appointmentId} unreadable: ${prErr.message}`)
  const { withdrawOutstandingSections } = await import("./section-drip")
  for (const p of (presRows ?? []) as Array<{ id: string }>) {
    const w = await withdrawOutstandingSections(p.id, `meeting_outcome_recorded: ${a.outcome.decision}`, svc as never, { now: a.now })
    withdrawnTouches += w.withdrawn
  }

  // THE FOLLOW-ON IS THE ARBITER'S, from the recorded outcome (its basis shown). A proposal for the agent — nothing is sent.
  let followOn: RecordMeetingOutcomeResult["followOn"] = null
  const contactId = ((presRows ?? []) as Array<{ contact_id: string | null }>)[0]?.contact_id ?? ((ev as { entity_type?: string; entity_id?: string }).entity_type === "contact" ? (ev as { entity_id?: string }).entity_id ?? null : null)
  if (contactId && transition.stage !== "closed_lost" && transition.stage !== "closed_not_selling") {
    try {
      const { arbitrateFollowUp } = await import("@/lib/ai-isa/followup-arbiter")
      const { loadFollowupPolicy } = await import("@/lib/ai-isa/followup-policy")
      const policy = (await loadFollowupPolicy(svc as never, a.brokerageId)).policy
      const basis = [
        `decision: ${a.outcome.decision}`,
        `agreed: ${a.outcome.agreed}`,
        ...a.outcome.actionItems.map((x) => `action item: ${x.what} — ${x.owner} by ${x.dueDate}`),
        ...a.outcome.openQuestions.map((q) => `open question: ${q}`),
      ]
      const person = { id: "agent_follow_up", kind: "agent_intervention" as const, channels: ["human_task" as const], why: ["the agent owns the action items they recorded", ...basis] }
      const recap = { id: "send_recap", kind: "communication" as const, channels: ["email" as const], why: ["a written recap of what was agreed and who does what by when", ...basis] }
      const wait = { id: "wait", kind: "wait" as const, channels: [] as never[], why: ["nothing is due until the first action item's date"] }
      const decision = await arbitrateFollowUp({
        brokerageId: a.brokerageId,
        facts: {
          subject: "contact", relationship: { type: "seller_after_listing_appointment", persona: null, hasAssignedAgent: true }, intent: null,
          history: { hoursSinceAnyTouch: null, hoursSinceAgentTouch: null, campaignTouches7d: null, lastChannel: "in_person", portalEducationViews: null },
          journey: { transactionStage: transition.stage, nextMilestone: a.outcome.actionItems[0] ? `${a.outcome.actionItems[0].what} by ${a.outcome.actionItems[0].dueDate}` : null, openLessons: null, nextLesson: null },
          preferences: [], fatigueRisk: null, localHour: null,
          moment: { key: "listing_appointment_outcome_recorded", intent: "The agent recorded the listing appointment's outcome. Propose the most useful next step FROM THAT RECORD — the agent decides; nothing is sent automatically.", daysSinceOpen: 0 },
          blindSpots: ["only what the agent recorded is known; nothing about the seller's mood or intent is inferred"],
        },
        menu: { menu: [person, recap, wait], locked: null }, planned: person, policy,
      }, { decide: deps.decide })
      followOn = { optionId: decision.optionId, rationale: decision.rationale, source: decision.source, basis }
      const { data: f, error: fErr } = await svc.from("calendar_events").update({ metadata: { ...metadata, meeting_outcome: { ...record, follow_on_proposal: followOn } } }).eq("id", a.appointmentId).eq("brokerage_id", a.brokerageId).select("id")
      if (fErr || !Array.isArray(f) || f.length !== 1) console.error(`[meeting-outcome] the follow-on proposal was decided but not recorded: ${fErr?.message ?? "matched no row"}`)
    } catch (e) {
      console.error(`[meeting-outcome] the arbiter could not be asked for a follow-on: ${(e as Error).message}`)
    }
  }
  return { ok: true, transition, withdrawnTouches, followOn }
}
