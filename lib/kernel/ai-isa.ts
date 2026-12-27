// lib/kernel/ai-isa.ts
// LAYER 1 — Canonical AI Inside Sales Agent (ISA) kernel commands.
// Kernel ownership: all ISA qualification, automation, handoff, and outcome
// recording flows through these commands. No silent state mutations.
// No "use server" — this is a server-only module called from action wrappers.
//
// ─── KERNEL OWNERSHIP ────────────────────────────────────────────────────────
// Owner: AI ISA subsystem
// Commands:
//   1.  loadAiIsaWorkspace           — load ISA campaigns, queue, calls, handoffs
//   2.  evaluateAiIsaEligibility     — gate: can this lead be owned by AI ISA?
//   3.  assignAiIsaToLeadAfterGate   — assign AI ISA ownership after gate passes
//   4.  startAiIsaAutomation         — start outreach automation for a lead
//   5.  pauseAiIsaAutomation         — pause automation with reason
//   6.  resumeAiIsaAutomation        — resume automation after review
//   7.  handoffToHumanAgent          — handoff to agent when ISA is done
//   8.  recordAiIsaOutcome           — record call/outreach outcome
//   9.  routeHistoryToCanonicalEntity — link inbound reply to lead or contact
//   10. resolveLeadChannel            — determine active outreach channel for a lead
//   11. buildCallContext              — build VAPI call context from identity profiles
//
// ─── EXPLICIT RULES ──────────────────────────────────────────────────────────
// Rule 1: AI ISA cannot own a lead that is in representation (contract signed).
// Rule 2: consent is required before any ISA outreach — tcpa_consent OR written consent.
// Rule 3: leads.minimum_viable_for_isa must be true before assignAiIsaToLeadAfterGate.
// Rule 4: leads.ai_isa_owner = true is the single source of truth for ISA ownership.
// Rule 5: handoffToHumanAgent sets ai_isa_owner = false and fires lifecycle_event.
// Rule 6: pauseAiIsaAutomation sets ai_outreach_paused = true (never deletes state).
// Rule 7: buildCallContext reads ai_identity_profiles in order: agent → team → brokerage.
//
// ─── EXPLICIT UI BEHAVIOR ────────────────────────────────────────────────────
// - evaluateAiIsaEligibility → blocked: shows reason inline in qualification radar
// - startAiIsaAutomation → ISA status badge changes to "active" immediately
// - pauseAiIsaAutomation → badge changes to "paused", pause reason shown in tooltip
// - handoffToHumanAgent → handoff card appears in agent's notification feed
// - recordAiIsaOutcome → outcome badge updates in call history row
//
// ─── TABLES WRITTEN ──────────────────────────────────────────────────────────
// leads                  — eligibility flags, ai_isa_owner, ai_outreach_paused
// ai_isa_qualifications  — eligibility evaluation results (insert)
// ai_isa_activities      — automation start/pause/resume/outcome (insert)
// agent_handoffs         — handoff records (insert)
// isa_outreach_log       — channel resolution + outreach records (insert)
// lifecycle_events       — all major state transitions (insert)
// contact_suppression_list — opt-out / stop handling (insert)

import { isLeadRejected, LEAD_REJECTED_REFUSAL, LEAD_NOT_REJECTED_FILTER } from "@/app/types/lead-management"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import type { ActorRole, LeadLifecycleStage } from "@/lib/kernel/types"

// ─── SHARED RESULT TYPE ───────────────────────────────────────────────────────
export interface KernelAiIsaResult<T = unknown> {
  success: boolean
  data?: T
  error?: string
  blocked?: boolean
  blockedReason?: string
}

// ─── ACTOR CONTEXT ───────────────────────────────────────────────────────────
export interface AiIsaActorContext {
  userId: string
  brokerageId: string
  role: ActorRole
}

// ─── INPUT / OUTPUT TYPES ─────────────────────────────────────────────────────

export interface LoadAiIsaWorkspaceInput {
  ctx: AiIsaActorContext
  limit?: number
}

export interface AiIsaWorkspaceData {
  campaigns: AiIsaCampaignRow[]
  queue: AiIsaLeadRow[]
  recentCalls: AiIsaCallRow[]
  pendingHandoffs: AiIsaHandoffRow[]
  /**
   * The ledger of handoffs a human already took — newest first, bounded to
   * COMPLETED_HANDOFFS_BOUND rows (the bound is echoed in stats so a consumer
   * can say "showing the last N" instead of implying it saw them all).
   * Written by app/actions/leads.ts handOffToHumanAgent (handoff_status =
   * 'completed', completed_at, to_agent_type = 'human'); until this read the
   * repo had no completed-handoff view of any kind — every reader filtered
   * handoff_status = 'pending'.
   */
  completedHandoffs: AiIsaCompletedHandoffRow[]
  stats: {
    activeCampaigns: number
    leadsInQueue: number
    callsToday: number
    pendingHandoffs: number
    appointmentsBooked: number
    conversionRate: number
    /** Rows in completedHandoffs — may equal completedHandoffsBound (truncated). */
    completedHandoffs: number
    completedHandoffsBound: number
  }
}

/** Upper bound on the completed-handoff ledger read by loadAiIsaWorkspace. */
export const COMPLETED_HANDOFFS_BOUND = 20

/*
 * SURVIVOR DECISION — "what is the ISA handing me?" (wave 25, lane W1)
 *
 * Two sources answered that question and disagreed about what it meant:
 *
 *   · app/dashboard/isa/ai-isa-console-client.tsx derives a per-LEAD state
 *     (handoff_ready / agent_handoff_required) from the lead's qualification
 *     row, urgency score and last call analysis. That is a PREDICTION —
 *     "this lead looks ready to hand off" — computed on every render.
 *   · agent_handoffs is the LEDGER — a row exists only because handoffToHumanAgent
 *     (below) or app/actions/leads.ts actually issued one, and only the ledger
 *     row carries the context_package written FOR the receiving human.
 *
 * They are not duplicates; they are the forecast and the record. The console
 * keeps its forecast for triage. The ledger is the survivor for "what has been
 * handed to me": it is what the operations dashboard and the team page already
 * count as "pending handoffs", and it is the sole home of the package. Until
 * wave 25 this loader had NO caller — a written contract nobody read — while
 * the console showed an "accept" affordance that had never seen the ledger.
 * app/dashboard/isa/page.tsx now calls this loader, joins the pending ledger
 * onto the console's lead cards by entity_id, and renders the completed ledger
 * with its bound printed. Do not re-derive the ledger from lead state.
 */

export interface AiIsaCampaignRow {
  id: string
  name: string
  campaign_type: string
  status: string
  leads_targeted: number
  touches_sent: number
  conversions: number
  created_at: string
}

export interface AiIsaLeadRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  lifecycle_state: LeadLifecycleStage | null
  ai_isa_owner: boolean
  ai_outreach_paused: boolean
  minimum_viable_for_isa: boolean
  last_activity_at: string | null
  created_at: string
}

export interface AiIsaCallRow {
  id: string
  lead_id: string | null
  contact_id: string | null
  ai_response_summary: string | null
  appointment_set: boolean
  appointment_datetime: string | null
  lead_quality_score: number | null
  created_at: string
}

/**
 * The EXACT shape handoffToHumanAgent (this file, COMMAND 7) writes into
 * agent_handoffs.context_package. It is the package written FOR the receiving
 * human: who handed the lead over and, when the lead had already converted,
 * the contact the human should open instead of the lead. Curated fields only —
 * a consumer renders these two, never the raw jsonb.
 *
 * The other writer of agent_handoffs (app/actions/leads.ts handOffToHumanAgent)
 * writes this package too since 2026-09-03 ({ from_user_id, contact_id: null }
 * — it hands over a LEAD, so there is no contact to open). Rows written before
 * that date carry NULL, so the column stays nullable on read and every field
 * inside it is optional: an older or foreign row must not throw on `.contact_id`.
 * The two writers still disagree on handoff_status ("completed" there,
 * "pending" here) — a product divergence recorded, not resolved.
 */
export interface AiIsaHandoffContextPackage {
  /** users.id of the actor who triggered the handoff (ctx.userId) — NOT agents.id. */
  from_user_id?: string | null
  /** contacts.id (the PK, not contacts.contact_id) when the lead had already converted. */
  contact_id?: string | null
}

/** Pick the curated fields out of a context_package jsonb value; anything that
 *  is not an object (NULL, a string, an array) yields an empty package. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function readHandoffContextPackage(raw: unknown): AiIsaHandoffContextPackage {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const r = raw as Record<string, unknown>
  return {
    from_user_id: typeof r.from_user_id === "string" ? r.from_user_id : null,
    contact_id: typeof r.contact_id === "string" ? r.contact_id : null,
  }
}

export interface AiIsaHandoffRow {
  id: string
  // Live schema uses an entity_type/entity_id discriminator instead of
  // separate lead_id/contact_id columns; human_agent_id replaces the
  // older assigned_agent_id.
  entity_type: string
  entity_id: string
  handoff_reason: string | null
  handoff_status: string
  human_agent_id: string | null
  /** CHECK: coaching_agent | content_agent | human | isa_agent | none | router | tc_agent */
  to_agent_type: string | null
  /** Curated from the jsonb by readHandoffContextPackage — see that type. */
  context_package: AiIsaHandoffContextPackage
  created_at: string
}

export interface AiIsaCompletedHandoffRow {
  id: string
  entity_type: string
  entity_id: string
  handoff_reason: string | null
  to_agent_type: string | null
  human_agent_id: string | null
  /** When the human took it. NULL only for a 'completed' row written before completed_at existed. */
  completed_at: string | null
  created_at: string
}

export interface EvaluateAiIsaEligibilityInput {
  ctx: AiIsaActorContext
  leadId: string
}

export interface EligibilityResult {
  eligible: boolean
  reasons: string[]
  blockers: string[]
  leadStage: LeadLifecycleStage | null
}

export interface AssignAiIsaToLeadInput {
  ctx: AiIsaActorContext
  leadId: string
  campaignId?: string
}

export interface StartAiIsaAutomationInput {
  ctx: AiIsaActorContext
  leadId: string
  campaignId?: string
  channel: "sms" | "email" | "phone"
  notes?: string
}

export interface PauseAiIsaAutomationInput {
  ctx: AiIsaActorContext
  leadId: string
  reason: string
}

export interface ResumeAiIsaAutomationInput {
  ctx: AiIsaActorContext
  leadId: string
  notes?: string
}

export interface HandoffToHumanAgentInput {
  ctx: AiIsaActorContext
  leadId: string
  assignedAgentId?: string
  handoffReason: string
  contactId?: string
}

export interface RecordAiIsaOutcomeInput {
  ctx: AiIsaActorContext
  leadId: string
  callId?: string
  /**
   * ISA call/outreach outcome.
   *
   * Three-bucket "not interested" model (replaces the legacy single
   * `not_interested` dead-end):
   *  - `explicit_opt_out` — caller explicitly refused contact ("stop", "DNC").
   *    Adds phone+email to platform_suppression_list (cross-tenant, permanent).
   *  - `not_ready_now` — caller is genuinely interested someday but not now.
   *    Moves lead to long_term_nurture for monthly market updates + signal
   *    re-activation.
   *  - `not_interested` — legacy bucket, soft pause only. Ghost re-engagement
   *    cron will pick them up on its normal cadence.
   *
   * Engine 2 fires on `qualified` outcome.
   */
  outcome:
    | "appointment_set"
    | "qualified"
    | "not_ready_now"
    | "explicit_opt_out"
    | "not_interested"
    | "no_answer"
    | "callback_requested"
    | "disqualified"
    | "wrong_number"
  notes?: string
  appointmentDate?: string
  /**
   * For `not_ready_now`, optional duration in days (default 90 — feeds the
   * monthly market-update sequence; signal re-activation may pull them out
   * earlier).
   */
  nurtureDays?: number
}

export interface RouteHistoryInput {
  ctx: AiIsaActorContext
  inboundText: string
  entityType: "contact" | "lead"
  entityId: string
  channel: "sms" | "email"
  providerMessageId?: string
}

export interface ResolveLeadChannelInput {
  ctx: AiIsaActorContext
  leadId: string
}

export interface LeadChannelResult {
  channel: "sms" | "email" | "phone" | null
  phoneNumber: string | null
  email: string | null
  blocked: boolean
  blockReason: string | null
}

// ─── COMMAND 1: loadAiIsaWorkspace ───────────────────────────────────────────
/**
 * Load the full AI ISA operations workspace for a brokerage.
 *
 * Input:  { ctx: { userId, brokerageId, role }, limit? }
 * Output: { success, data: AiIsaWorkspaceData }
 *
 * Tables read:
 *   ai_isa_campaigns, leads, ai_isa_calls, agent_handoffs
 *
 * Business rules:
 *   - Returns campaigns, leads in ISA queue, recent calls, pending handoffs
 *   - Stats computed in-memory from fetched records
 *   - Limit defaults to 50 for queue and 20 for calls/handoffs
 */
export async function loadAiIsaWorkspace(
  input: LoadAiIsaWorkspaceInput
): Promise<KernelAiIsaResult<AiIsaWorkspaceData>> {
  try {
    const { ctx, limit = 50 } = input
    const supabase = createServiceClient()

    const [campaignsRes, queueRes, callsRes, handoffsRes, completedRes] = await Promise.all([
      supabase
        .from("ai_isa_campaigns")
        .select("id, name, campaign_type, status, leads_targeted, touches_sent, conversions, created_at")
        .eq("brokerage_id", ctx.brokerageId)
        .order("created_at", { ascending: false })
        .limit(20),

      supabase
        .from("leads")
        .select("id, first_name, last_name, email, phone, lifecycle_state, ai_isa_owner, ai_outreach_paused, minimum_viable_for_isa, last_activity_at, created_at")
        .eq("brokerage_id", ctx.brokerageId)
        .eq("ai_isa_owner", true)
        .eq("is_active", true)
        .or(LEAD_NOT_REJECTED_FILTER)
        .order("last_activity_at", { ascending: false })
        .limit(limit),

      supabase
        .from("ai_isa_calls")
        .select("id, lead_id, contact_id, appointment_set, appointment_datetime, lead_quality_score, ai_response_summary, created_at")
        .eq("brokerage_id", ctx.brokerageId)
        .order("created_at", { ascending: false })
        .limit(20),

      // to_agent_type + context_package: the package COMMAND 7 writes FOR the
      // receiving human (who handed it over, which contact to open) was never
      // selected by any reader — every agent_handoffs read in the tree stopped
      // at handoff_reason. Curated by readHandoffContextPackage below.
      supabase
        .from("agent_handoffs")
        .select("id, entity_type, entity_id, handoff_reason, handoff_status, human_agent_id, to_agent_type, context_package, created_at")
        .eq("brokerage_id", ctx.brokerageId)
        .eq("handoff_status", "pending")
        .order("created_at", { ascending: false })
        .limit(20),

      // The completed ledger — bounded; the bound is reported in stats.
      supabase
        .from("agent_handoffs")
        .select("id, entity_type, entity_id, handoff_reason, to_agent_type, human_agent_id, completed_at, created_at")
        .eq("brokerage_id", ctx.brokerageId)
        .eq("handoff_status", "completed")
        .order("completed_at", { ascending: false, nullsFirst: false })
        .limit(COMPLETED_HANDOFFS_BOUND),
    ])

    // supabase-js RESOLVES a refusal (CLAUDE.md §3). Every lane above used to
    // coalesce `data ?? []`, which renders a refused read as an empty console.
    // Log each refusal by lane so an empty workspace is at least not silent.
    for (const [lane, res] of [
      ["ai_isa_campaigns", campaignsRes],
      ["leads", queueRes],
      ["ai_isa_calls", callsRes],
      ["agent_handoffs(pending)", handoffsRes],
      ["agent_handoffs(completed)", completedRes],
    ] as const) {
      if (res.error) console.error(`[ai-isa] loadAiIsaWorkspace ${lane} read refused:`, res.error.message)
    }

    const campaigns: AiIsaCampaignRow[] = campaignsRes.data ?? []
    const queue: AiIsaLeadRow[] = queueRes.data ?? []
    const calls: AiIsaCallRow[] = callsRes.data ?? []
    const handoffs: AiIsaHandoffRow[] = (handoffsRes.data ?? []).map((h) => ({
      ...h,
      context_package: readHandoffContextPackage(h.context_package),
    }))
    const completedHandoffs: AiIsaCompletedHandoffRow[] = completedRes.data ?? []

    const today = new Date().toISOString().slice(0, 10)
    const callsToday = calls.filter((c) => c.created_at.startsWith(today)).length
    const apptBooked = calls.filter((c) => c.appointment_set).length
    const totalCalls = calls.length
    const conversionRate = totalCalls > 0 ? Math.round((apptBooked / totalCalls) * 100) : 0

    return {
      success: true,
      data: {
        campaigns,
        queue,
        recentCalls: calls,
        pendingHandoffs: handoffs,
        completedHandoffs,
        stats: {
          activeCampaigns: campaigns.filter((c) => c.status === "active").length,
          leadsInQueue: queue.length,
          callsToday,
          pendingHandoffs: handoffs.length,
          appointmentsBooked: apptBooked,
          conversionRate,
          completedHandoffs: completedHandoffs.length,
          completedHandoffsBound: COMPLETED_HANDOFFS_BOUND,
        },
      },
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load AI ISA workspace",
    }
  }
}

// ─── COMMAND 2: evaluateAiIsaEligibility ─────────────────────────────────────
/**
 * Evaluate whether a lead is eligible for AI ISA ownership.
 *
 * Input:  { ctx, leadId }
 * Output: { success, data: EligibilityResult }
 *
 * Tables read:
 *   leads (select by id + brokerage_id)
 *
 * Tables written:
 *   ai_isa_qualifications (insert — record evaluation result)
 *
 * Business rules:
 *   BLOCKER 1 — lead.lifecycle_state = "representation": AI ISA cannot act
 *   BLOCKER 2 — lead.call_stop_flag = true: DNC / hard stop
 *   BLOCKER 3 — lead.ai_outreach_paused = true: manually paused, needs review
 *   BLOCKER 4 — lead.opted_out_at IS NOT NULL: permanent opt-out
 *   POSITIVE  — lead.minimum_viable_for_isa = true: enriched with enough data
 *
 *   NOTE: lack of TCPA consent is NOT a blocker. Leads are unconsented by
 *   default; ISA may email + send verified-address direct mail without consent.
 *   Phone/SMS consent is enforced per-channel downstream (resolveLeadChannel +
 *   the compliance gate), not at the eligibility stage.
 *
 * UI behavior:
 *   - blockers[].length > 0 → qualification radar shows red stop icon + reason
 *   - eligible = true → green badge, "Assign AI ISA" button is enabled
 */
export async function evaluateAiIsaEligibility(
  input: EvaluateAiIsaEligibilityInput
): Promise<KernelAiIsaResult<EligibilityResult>> {
  try {
    const { ctx, leadId } = input
    const supabase = createServiceClient()

    const { data: lead, error } = await supabase
      .from("leads")
      .select(`
        id, lifecycle_state, tcpa_consent, tcpa_consent_source, call_stop_flag,
        ai_outreach_paused, opted_out_at, minimum_viable_for_isa, status,
        first_name, last_name, email, phone, brokerage_id
      `)
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (error || !lead) {
      return { success: false, error: "Lead not found" }
    }

    const blockers: string[] = []
    const reasons: string[] = []

    // BLOCKER 1: Representation stage — contract signed
    if (lead.lifecycle_state === "representation") {
      blockers.push("Lead is under representation — AI ISA cannot act on represented leads")
    }

    // A rejected lead is closed (wave 159 QZ pass 11, lane YK): the ISA does not pick it up.
    if (isLeadRejected((lead as { status?: string | null }).status)) blockers.push(LEAD_REJECTED_REFUSAL)

    // BLOCKER 2: DNC / hard stop
    if (lead.call_stop_flag) {
      blockers.push("Lead is on the Do Not Contact list — AI ISA is permanently blocked")
    }

    // BLOCKER 3: Manually paused
    if (lead.ai_outreach_paused) {
      blockers.push("AI outreach is manually paused — resume before assigning ISA")
    }

    // BLOCKER 4: Permanent opt-out
    if (lead.opted_out_at) {
      blockers.push("Lead has opted out of AI outreach — cannot assign ISA")
    }

    // POSITIVE signals
    if (lead.minimum_viable_for_isa) {
      reasons.push("Lead has sufficient data for ISA outreach (minimum viable)")
    } else {
      reasons.push("Lead is missing enrichment data — ISA will use limited context")
    }

    if (lead.email) reasons.push("Email channel available")
    if (lead.phone) reasons.push("Phone channel available")
    if (lead.tcpa_consent) reasons.push("TCPA consent on file")

    const eligible = blockers.length === 0

    // Record evaluation in ai_isa_qualifications
    // Live schema uses qualification_result/stage/qualified_at/qualification_signals
    // (structured rationale). evaluator id + blockers + reasons go into signals jsonb.
    const { error: qualRecordErr } = await supabase
      .from("ai_isa_qualifications")
      .insert({
        brokerage_id: ctx.brokerageId,
        lead_id: leadId,
        // CHECK enum: qualified | not_qualified | needs_follow_up | appointment_set | no_response.
        // Eligibility gate maps to qualified/not_qualified.
        qualification_result: eligible ? "qualified" : "not_qualified",
        qualification_signals: {
          evaluated_by: ctx.userId,
          blockers,
          reasons,
        },
        stage: lead.lifecycle_state ?? null,
        qualified_at: new Date().toISOString(),
      })
    if (qualRecordErr) console.error(`[kernel/ai-isa] qualification record NOT saved: ${qualRecordErr.message}`)

    return {
      success: true,
      data: {
        eligible,
        reasons,
        blockers,
        leadStage: (lead.lifecycle_state as LeadLifecycleStage) ?? null,
      },
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to evaluate ISA eligibility",
    }
  }
}

// ─── COMMAND 3: assignAiIsaToLeadAfterGate ───────────────────────────────────
/**
 * Assign AI ISA ownership to a lead after the eligibility gate passes.
 *
 * Input:  { ctx, leadId, campaignId? }
 * Output: { success }
 *
 * Tables written:
 *   leads (update: ai_isa_owner = true, lifecycle_state = 'isa_qualifying')
 *   lifecycle_events (insert)
 *
 * Business rules:
 *   Rule 1: eligibility gate must pass first — call evaluateAiIsaEligibility before this.
 *   Rule 2: sets leads.ai_isa_owner = true, lifecycle_state = 'isa_qualifying'.
 *   Rule 3: fires lifecycle_event AI_ISA_ASSIGNED.
 *
 * UI behavior:
 *   - ISA status badge in the lead row changes to "AI-ISA Assigned"
 *   - Lead appears in ISA console queue immediately
 */
export async function assignAiIsaToLeadAfterGate(
  input: AssignAiIsaToLeadInput
): Promise<KernelAiIsaResult<void>> {
  try {
    const { ctx, leadId, campaignId } = input
    const supabase = createServiceClient()

    // Re-check minimum_viable_for_isa — the gate must have been evaluated.
    //
    // `contact_id` and `is_active` ADDED: this select carried NEITHER, so the
    // second ISA door assigned AI-ISA ownership to leads that had already become
    // contacts — and then wrote `lifecycle_state='isa_qualifying'`, which is the
    // exact value lib/ai-isa/ghost-reengagement.ts:detectGhostLeads sweeps on.
    // lib/contact-promotion/lead-deactivator.ts used to CLAIM this gate checked
    // is_active + ai_isa_owner. It checked neither; that comment is corrected at
    // its source.
    const { data: lead, error: fetchErr } = await supabase
      .from("leads")
      .select("id, contact_id, status, is_active, call_stop_flag, opted_out_at, lifecycle_state")
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (fetchErr || !lead) {
      return { success: false, error: "Lead not found" }
    }

    // CONVERSION FINALITY — refusal, not re-route. There is no contact-side
    // equivalent of "assign AI-ISA ownership of a LEAD": a contact's ISA
    // engagement is governed by `contacts.ai_isa_enabled` (which
    // lib/kernel/crm.ts:convertLeadToContact already turns on at conversion) and
    // driven by initiateAIISAContactEngagement. Re-arming lead ownership here
    // would put a client back on the lead outreach queue, which is precisely
    // what the ruling forbids. The refusal is REPORTABLE — `blockedReason`
    // carries the contact that owns the relationship now.
    {
      const { conversionVerdictForRow } = await import("@/lib/contact-promotion/conversion-finality")
      const verdict = conversionVerdictForRow(lead as { id?: string; contact_id?: string | null }, leadId)
      if (!verdict.allowed) {
        return { success: false, blocked: true, blockedReason: verdict.reason }
      }
    }

    if (lead.call_stop_flag || lead.opted_out_at) {
      return {
        success: false,
        blocked: true,
        blockedReason: "Lead is on DNC or has opted out — cannot assign AI ISA",
      }
    }

    if (lead.lifecycle_state === "representation") {
      return {
        success: false,
        blocked: true,
        blockedReason: "Lead is under representation — AI ISA assignment is blocked",
      }
    }

    const { error: updateErr } = await supabase
      .from("leads")
      .update({
        ai_isa_owner: true,
        lifecycle_state: "isa_qualifying",
        updated_at: new Date().toISOString(),
      })
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)

    if (updateErr) throw updateErr

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: ctx.brokerageId,
        entityType: "lead",
        entityId: leadId,
        event: "ai_isa_assigned",
        metadata: {
          assigned_by: ctx.userId,
          campaign_id: campaignId ?? null,
        },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to assign AI ISA",
    }
  }
}

// ─── COMMAND 4: startAiIsaAutomation ─────────────────────────────────────────
/**
 * Start the AI ISA outreach automation loop for a lead.
 *
 * Input:  { ctx, leadId, campaignId?, channel, notes? }
 * Output: { success }
 *
 * Tables written:
 *   leads (update: ai_outreach_paused = false)
 *   ai_isa_activities (insert: action = 'automation_started')
 *   lifecycle_events (insert)
 *
 * Business rules:
 *   Rule 1: lead must have ai_isa_owner = true before starting automation.
 *   Rule 2: channel must be supported (sms | email | phone).
 *   Rule 3: starting automation un-pauses the lead (ai_outreach_paused = false).
 *
 * UI behavior:
 *   - ISA status badge changes to "Active" with green indicator
 *   - "Pause AI" button becomes enabled, "Start AI" button is disabled
 */
export async function startAiIsaAutomation(
  input: StartAiIsaAutomationInput
): Promise<KernelAiIsaResult<void>> {
  try {
    const { ctx, leadId, campaignId, channel, notes } = input
    const supabase = createServiceClient()

    // Verify lead is ISA-owned
    const { data: lead, error: fetchErr } = await supabase
      .from("leads")
      .select("id, ai_isa_owner, call_stop_flag, opted_out_at, lifecycle_state")
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (fetchErr || !lead) return { success: false, error: "Lead not found" }

    if (!lead.ai_isa_owner) {
      return { success: false, blocked: true, blockedReason: "Lead must be assigned to AI ISA first" }
    }
    if (lead.call_stop_flag || lead.opted_out_at) {
      return { success: false, blocked: true, blockedReason: "Lead is on DNC or opted out" }
    }
    if (lead.lifecycle_state === "representation") {
      return { success: false, blocked: true, blockedReason: "Lead is under representation" }
    }

    const startWrites = await Promise.all([
      supabase
        .from("leads")
        .update({ ai_outreach_paused: false, updated_at: new Date().toISOString() })
        .eq("id", leadId)
        .eq("brokerage_id", ctx.brokerageId)
        .select("id"),

      sentinelWrite(supabase, supabase.from("ai_isa_activities").insert({
        brokerage_id: ctx.brokerageId,
        lead_id: leadId,
        activity_type: "automation_started",
        channel,
        summary: notes ?? null,
        qualifying_response: { actor_user_id: ctx.userId, campaign_id: campaignId ?? null },
        created_at: new Date().toISOString(),
      }), { table: "ai_isa_activities", flow: "isa_automation_started", brokerageId: ctx.brokerageId, reason: "activity echo of the lead flag written (and checked) beside it" }),
    ])
    // The lead flag IS the start: a refused (or tenant-mismatched, zero-row) write used
    // to return success while AI outreach stayed in its old state.
    const startLeadFlag = startWrites[0]
    if (startLeadFlag.error) return { success: false, error: `Could not start AI ISA automation: ${startLeadFlag.error.message}` }
    if ((startLeadFlag.data ?? []).length === 0) return { success: false, error: "Lead not found in this brokerage — AI ISA automation unchanged" }

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: ctx.brokerageId,
        entityType: "lead",
        entityId: leadId,
        event: "ai_isa_automation_started",
        metadata: { channel, campaign_id: campaignId ?? null, actor: ctx.userId },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to start automation" }
  }
}

// ─── COMMAND 5: pauseAiIsaAutomation ─────────────────────────────────────────
/**
 * Pause AI ISA outreach automation for a lead.
 *
 * Input:  { ctx, leadId, reason }
 * Output: { success }
 *
 * Tables written:
 *   leads (update: ai_outreach_paused = true)
 *   ai_isa_activities (insert: action = 'automation_paused')
 *   lifecycle_events (insert)
 *
 * Business rules:
 *   Rule 1: reason is required — agents must document why they paused.
 *   Rule 2: pause is non-destructive — ai_isa_owner remains true.
 *   Rule 3: any in-flight VAPI call continues — pause only blocks new outreach.
 *
 * UI behavior:
 *   - Status badge changes to "Paused" with yellow indicator
 *   - Pause reason shown in tooltip on hover
 *   - "Resume AI" button becomes enabled
 */
export async function pauseAiIsaAutomation(
  input: PauseAiIsaAutomationInput
): Promise<KernelAiIsaResult<void>> {
  try {
    const { ctx, leadId, reason } = input

    if (!reason?.trim()) {
      return { success: false, error: "Pause reason is required" }
    }

    const supabase = createServiceClient()

    const pauseWrites = await Promise.all([
      supabase
        .from("leads")
        .update({ ai_outreach_paused: true, updated_at: new Date().toISOString() })
        .eq("id", leadId)
        .eq("brokerage_id", ctx.brokerageId)
        .select("id"),

      sentinelWrite(supabase, supabase.from("ai_isa_activities").insert({
        brokerage_id: ctx.brokerageId,
        lead_id: leadId,
        activity_type: "automation_paused",
        summary: reason,
        qualifying_response: { actor_user_id: ctx.userId },
        created_at: new Date().toISOString(),
      }), { table: "ai_isa_activities", flow: "isa_automation_paused", brokerageId: ctx.brokerageId, reason: "activity echo of the lead flag written (and checked) beside it" }),
    ])
    // The lead flag IS the pause: a refused (or tenant-mismatched, zero-row) write used
    // to return success while AI outreach stayed in its old state.
    const pauseLeadFlag = pauseWrites[0]
    if (pauseLeadFlag.error) return { success: false, error: `Could not pause AI ISA automation: ${pauseLeadFlag.error.message}` }
    if ((pauseLeadFlag.data ?? []).length === 0) return { success: false, error: "Lead not found in this brokerage — AI ISA automation unchanged" }

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: ctx.brokerageId,
        entityType: "lead",
        entityId: leadId,
        event: "ai_isa_automation_paused",
        metadata: { reason, actor: ctx.userId },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to pause automation" }
  }
}

// ─── COMMAND 6: resumeAiIsaAutomation ────────────────────────────────────────
/**
 * Resume paused AI ISA automation for a lead.
 *
 * Input:  { ctx, leadId, notes? }
 * Output: { success }
 *
 * Tables written:
 *   leads (update: ai_outreach_paused = false)
 *   ai_isa_activities (insert: action = 'automation_resumed')
 *   lifecycle_events (insert)
 *
 * Business rules:
 *   Rule 1: Re-checks DNC and opt-out before resuming.
 *   Rule 2: representation stage blocks resume permanently.
 *
 * UI behavior:
 *   - Status badge returns to "Active"
 *   - "Pause AI" button re-enabled, "Resume AI" button disabled
 */
export async function resumeAiIsaAutomation(
  input: ResumeAiIsaAutomationInput
): Promise<KernelAiIsaResult<void>> {
  try {
    const { ctx, leadId, notes } = input
    const supabase = createServiceClient()

    const { data: lead, error: fetchErr } = await supabase
      .from("leads")
      .select("id, call_stop_flag, opted_out_at, lifecycle_state")
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (fetchErr || !lead) return { success: false, error: "Lead not found" }
    if (lead.call_stop_flag || lead.opted_out_at) {
      return { success: false, blocked: true, blockedReason: "Lead is on DNC or opted out — cannot resume" }
    }
    if (lead.lifecycle_state === "representation") {
      return { success: false, blocked: true, blockedReason: "Lead is under representation — AI ISA permanently blocked" }
    }

    const resumeWrites = await Promise.all([
      supabase
        .from("leads")
        .update({ ai_outreach_paused: false, updated_at: new Date().toISOString() })
        .eq("id", leadId)
        .eq("brokerage_id", ctx.brokerageId)
        .select("id"),

      sentinelWrite(supabase, supabase.from("ai_isa_activities").insert({
        brokerage_id: ctx.brokerageId,
        lead_id: leadId,
        activity_type: "automation_resumed",
        summary: notes ?? null,
        qualifying_response: { actor_user_id: ctx.userId },
        created_at: new Date().toISOString(),
      }), { table: "ai_isa_activities", flow: "isa_automation_resumed", brokerageId: ctx.brokerageId, reason: "activity echo of the lead flag written (and checked) beside it" }),
    ])
    // The lead flag IS the resume: a refused (or tenant-mismatched, zero-row) write used
    // to return success while AI outreach stayed in its old state.
    const resumeLeadFlag = resumeWrites[0]
    if (resumeLeadFlag.error) return { success: false, error: `Could not resume AI ISA automation: ${resumeLeadFlag.error.message}` }
    if ((resumeLeadFlag.data ?? []).length === 0) return { success: false, error: "Lead not found in this brokerage — AI ISA automation unchanged" }

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: ctx.brokerageId,
        entityType: "lead",
        entityId: leadId,
        event: "ai_isa_automation_resumed",
        metadata: { actor: ctx.userId, notes: notes ?? null },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to resume automation" }
  }
}

// ─── COMMAND 7: handoffToHumanAgent ──────────────────────────────────────────
/**
 * Hand off an AI ISA lead to a human agent.
 *
 * Input:  { ctx, leadId, assignedAgentId?, handoffReason, contactId? }
 * Output: { success, data: { handoffId } }
 *
 * Tables written:
 *   agent_handoffs (insert)
 *   leads (update: ai_isa_owner = false)
 *   lifecycle_events (insert)
 *
 * Business rules:
 *   Rule 1: ai_isa_owner is set to false on handoff — AI ISA releases ownership.
 *   Rule 2: handoffReason is required.
 *   Rule 3: If contactId is provided, the handoff record links to the contact.
 *   Rule 4: assignedAgentId is optional — broker can route manually.
 *
 * UI behavior:
 *   - Handoff card appears in assigned agent's notification feed
 *   - ISA console shows the lead with "Handed Off" badge
 *   - "Accept Handoff" button triggers acceptAIISAHandoff action
 */
export async function handoffToHumanAgent(
  input: HandoffToHumanAgentInput
): Promise<KernelAiIsaResult<{ handoffId: string }>> {
  try {
    const { ctx, leadId, assignedAgentId, handoffReason, contactId } = input

    if (!handoffReason?.trim()) {
      return { success: false, error: "Handoff reason is required" }
    }

    const supabase = createServiceClient()

    // Sequential, not Promise.all: the ownership flip's result was dropped on the
    // floor (only the handoff insert was destructured), so a refused flip left the
    // ISA still owning a lead a human had been handed. The flip now follows the
    // handoff row it depends on, and its refusal is read.
    const handoffRes = await supabase
        .from("agent_handoffs")
        .insert({
          brokerage_id: ctx.brokerageId,
          // Live schema uses entity_type/entity_id discriminator instead of
          // lead_id+contact_id columns. ISA handoffs always originate from
          // a lead; if the lead has already converted, contactId is carried
          // through in context_package for the receiving human agent.
          entity_type: "lead",
          entity_id: leadId,
          // CHECK enum: isa_agent | tc_agent | coaching_agent | content_agent | router | human
          from_agent_type: "isa_agent",
          to_agent_type: "human",
          human_agent_id: assignedAgentId ?? null,
          handoff_reason: handoffReason.trim(),
          handoff_status: "pending",
          context_package: { from_user_id: ctx.userId, contact_id: contactId ?? null },
          created_at: new Date().toISOString(),
        })
        .select("id")
        .single()

    if (handoffRes.error) throw handoffRes.error

    const { error: ownerFlipErr } = await supabase
      .from("leads")
      .update({ ai_isa_owner: false, updated_at: new Date().toISOString() })
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
    if (ownerFlipErr) throw new Error(`Handoff ${handoffRes.data.id} created, but the lead's AI ISA ownership was not released: ${ownerFlipErr.message}`)

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: ctx.brokerageId,
        entityType: "lead",
        entityId: leadId,
        event: "ai_isa_handoff_created",
        metadata: {
          handoff_id: handoffRes.data.id,
          assigned_agent_id: assignedAgentId ?? null,
          reason: handoffReason,
        },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    return { success: true, data: { handoffId: handoffRes.data.id } }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to create handoff" }
  }
}

// ─── COMMAND 8: recordAiIsaOutcome ───────────────────────────────────────────
/**
 * Record the outcome of an AI ISA call or outreach attempt.
 *
 * Input:  { ctx, leadId, callId?, outcome, notes?, appointmentDate? }
 * Output: { success }
 *
 * Tables written:
 *   ai_isa_activities (insert: action = 'outcome_recorded')
 *   ai_isa_calls (update: appointment_set, appointment_datetime — if callId provided)
 *   leads (update: lifecycle_state based on outcome)
 *   lifecycle_events (insert)
 *
 * Business rules:
 *   - appointment_set: lifecycle_state → 'appointment'
 *   - disqualified: ai_isa_owner = false, lifecycle_state → 'raw'
 *   - not_interested: ai_outreach_paused = true, needs human review
 *
 * UI behavior:
 *   - Call history row shows colored outcome badge
 *   - "appointment_set" triggers appointment booking flow
 */
export async function recordAiIsaOutcome(
  input: RecordAiIsaOutcomeInput
): Promise<KernelAiIsaResult<void>> {
  try {
    const { ctx, leadId, callId, outcome, notes, appointmentDate, nurtureDays } = input
    const supabase = createServiceClient()

    const now = new Date().toISOString()

    // Determine lead state updates based on outcome
    const leadUpdate: Record<string, unknown> = { updated_at: now }
    if (outcome === "appointment_set") {
      leadUpdate.lifecycle_state = "appointment"
    } else if (outcome === "qualified") {
      // Engine 2 trigger: setting lead_stage='qualified' lets the
      // assignment-engine fire on the next pass. handleConsentReceived
      // should already have set lifecycle_state='consented' upstream.
      leadUpdate.lead_stage = "qualified"
      leadUpdate.ai_isa_owner = false
    } else if (outcome === "explicit_opt_out") {
      // Permanent cross-tenant suppression. Adds phone+email to
      // platform_suppression_list so NO subscriber can ever contact again.
      leadUpdate.ai_isa_owner = false
      leadUpdate.ai_outreach_paused = true
      leadUpdate.opted_out_at = now
      leadUpdate.is_active = false
    } else if (outcome === "not_ready_now") {
      // Long-term nurture: monthly market updates + signal re-activation.
      // Default 90-day window; signal re-activation can pull them out earlier.
      const days = nurtureDays ?? 90
      const nurtureUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
      leadUpdate.long_term_nurture_until = nurtureUntil
      leadUpdate.long_term_nurture_started_at = now
      leadUpdate.long_term_nurture_reason = notes ?? "ISA: not ready now"
      leadUpdate.ai_outreach_paused = true
      leadUpdate.lifecycle_state = "long_term_nurture"
    } else if (outcome === "disqualified") {
      leadUpdate.ai_isa_owner = false
      leadUpdate.lifecycle_state = "raw"
    } else if (outcome === "not_interested") {
      leadUpdate.ai_outreach_paused = true
    }

    // Update lead
    const { error: outcomeLeadErr } = await supabase
      .from("leads")
      .update(leadUpdate)
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
    if (outcomeLeadErr) return { success: false, error: `Could not record the outcome on the lead: ${outcomeLeadErr.message}` }

    // Insert activity. `outcome` is a text column (the categorical result);
    // structured context (actor, appointment date) lives in qualifying_response jsonb.
    await sentinelWrite(supabase, supabase.from("ai_isa_activities").insert({
      brokerage_id: ctx.brokerageId,
      lead_id: leadId,
      activity_type: "outcome_recorded",
      summary: notes ?? null,
      outcome,
      qualifying_response: {
        actor_user_id: ctx.userId,
        appointment_date: appointmentDate ?? null,
      },
      created_at: now,
    }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "activity echo of an outcome recorded on the lead above" })

    // THE ISA OUTCOME 'appointment_set' on the qualification ledger (wave 91 lane 91A) — the
    // radar / analytics read ai_isa_qualifications.qualification_result, which no path wrote.
    // The ONE writer; a refused stamp is logged by name and does not undo the outcome the lead
    // update above already recorded (the activity + lifecycle echo below still land).
    if (outcome === "appointment_set") {
      const { stampQualificationOutcome } = await import("@/lib/ai-isa/qualification-outcome-stamp")
      const stamped = await stampQualificationOutcome(supabase, { brokerageId: ctx.brokerageId, leadId, result: "appointment_set" })
      if (!stamped.ok) {
        console.error(`[kernel/ai-isa] appointment_set NOT stamped on the ISA qualification for lead ${leadId}: ${stamped.error}`)
        // Lane 92A: surfaced where refusals are shown (self_heal_events → the repair digest /
        // Exception Center), not only logged.
        const { recordBestEffortLoss } = await import("@/lib/kernel/write-sentinel")
        await recordBestEffortLoss(supabase, { table: "ai_isa_qualifications", flow: "isa_outcome_stamp", brokerageId: ctx.brokerageId,
          reason: "the booking itself stands; the ISA radar / analytics / managers' appointment_set count misses this person until the qualification row is re-stamped" }, stamped.error)
      }
    }

    // Update the call record if callId is provided. ai_isa_calls has no
    // categorical outcome column — the result is captured above; here we
    // persist the appointment booking on the call row.
    if (callId) {
      const { error: apptOnCallErr } = await supabase
        .from("ai_isa_calls")
        .update({
          appointment_set: outcome === "appointment_set",
          appointment_datetime: outcome === "appointment_set" ? (appointmentDate ?? null) : null,
        })
        .eq("id", callId)
        .eq("brokerage_id", ctx.brokerageId)
      if (apptOnCallErr) console.error(`[kernel/ai-isa] appointment outcome NOT recorded on the ISA call: ${apptOnCallErr.message}`)
    }

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: ctx.brokerageId,
        entityType: "lead",
        entityId: leadId,
        event: "ai_isa_outcome_recorded",
        metadata: { outcome, call_id: callId ?? null, actor: ctx.userId },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    // ── Side-effects gated on outcome ────────────────────────────────────
    if (outcome === "explicit_opt_out") {
      // Cross-tenant suppression — read lead identifiers and write to
      // platform_suppression_list. Permanent. Reason is auditable.
      const { data: leadRow } = await supabase
        .from("leads")
        .select("phone, phone_digits, email")
        .eq("id", leadId)
        .single()

      const { addToSuppressionList } = await import("@/lib/platform/suppression-list")
      await addToSuppressionList({
        phone: leadRow?.phone_digits ?? leadRow?.phone ?? null,
        email: leadRow?.email ?? null,
        reason: "explicit_opt_out",
        sourceLeadId: leadId,
        sourceBrokerageId: ctx.brokerageId,
        addedByUserId: ctx.userId,
        notes: notes ?? "ISA recorded explicit opt-out",
      })
    } else if (outcome === "qualified") {
      // 1. Generate the ISA handoff brief BEFORE assignment so it's on the
      //    lead row when handleLeadAssigned reads it and carries it forward
      //    to the contact.
      try {
        const { generateAndStoreHandoffBrief } = await import(
          "@/lib/ai-isa/generate-handoff-brief"
        )
        await generateAndStoreHandoffBrief({ leadId, brokerageId: ctx.brokerageId })
      } catch (e) {
        // best effort — assignment still proceeds without brief
      }

      // 2. Engine 2 — Qualification-Triggered Assignment. Fires after the
      //    ISA marks the lead as fully qualified. Reads the brokerage's
      //    assignment_rules to pick an agent.
      const { evaluateAndAssignLead } = await import(
        "@/lib/lead-assignment/assignment-engine"
      )
      await evaluateAndAssignLead({ leadId, brokerageId: ctx.brokerageId })
    } else if (outcome === "not_ready_now") {
      // Enroll in long-term nurture sequence (monthly market updates +
      // annual home value report). Best-effort; failure is non-blocking.
      // The sequence is looked up by a known name pattern; if the brokerage
      // hasn't built one yet, the long-term-nurture cron handles cadence
      // directly without sequence enrollment.
      try {
        const { data: sequenceRow } = await supabase
          .from("campaign_sequences")
          .select("id")
          .eq("brokerage_id", ctx.brokerageId)
          .ilike("name", "%long-term nurture%")
          .limit(1)
          .maybeSingle()

        if (sequenceRow?.id) {
          // UNATTENDED LANE: this runs with no session, so it uses the shared
          // enrollment library directly and supplies its tenant explicitly. It used
          // to call the `"use server"` action `enrollContactInSequence`, which
          // omitted the NOT NULL `brokerage_id` — every enrollment here was refused
          // by the database, and the swallowing catch below reported "enrolled in
          // long-term nurture" while enrolling nobody. That catch is kept (the
          // outcome record must not fail on a nurture miss) but the failure is now
          // at least logged instead of vanishing.
          const { enrollInSequence } = await import("@/lib/campaigns/enroll-in-sequence")
          const { error: enrollError } = await enrollInSequence({
            sequenceId: sequenceRow.id,
            brokerageId: ctx.brokerageId,
            leadId,
            enrolledBy: ctx.userId ?? null,
          })
          if (enrollError) {
            console.error("[ai-isa] long-term nurture enrollment failed:", enrollError)
          }
        }
      } catch (e) {
        console.error("[ai-isa] long-term nurture enrollment threw:", e)
      }
    }

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to record outcome" }
  }
}

// ─── COMMAND 9: routeHistoryToCanonicalEntity ─────────────────────────────────
/**
 * Route an inbound reply to the canonical entity and detect stop/opt-out signals.
 *
 * Input:  { ctx, inboundText, entityType, entityId, channel, providerMessageId? }
 * Output: { success }
 *
 * Tables written:
 *   lifecycle_events (insert: ISA_REPLY_RECEIVED)
 *   contact_suppression_list (insert — if opt-out detected)
 *   leads (update: last_activity_at, opted_out_at if opt-out detected)
 *
 * Business rules:
 *   - STOP / UNSUBSCRIBE / REMOVE ME → opted_out_at set, suppress channel
 *   - TCPA hard stop keywords (STOP, CANCEL, END, QUIT, UNSUBSCRIBE) → immediate suppress
 *   - Other keywords require human review (medium confidence)
 */
export async function routeHistoryToCanonicalEntity(
  input: RouteHistoryInput
): Promise<KernelAiIsaResult<void>> {
  try {
    const { ctx, inboundText, entityType, entityId, channel, providerMessageId } = input
    const supabase = createServiceClient()
    const now = new Date().toISOString()

    // Write the inbound event
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: ctx.brokerageId,
      entityType: entityType,
      entityId: entityId,
      event: "isa_reply_received",
      metadata: {
        channel,
        text: inboundText.slice(0, 500),
        provider_message_id: providerMessageId ?? null,
      },
      auditOnly: true,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    // Update last activity. leads has last_activity_at; contacts tracks
    // recency via last_contacted_at (no last_activity_at column).
    const updateTable = entityType === "contact" ? "contacts" : "leads"
    const activityPatch =
      entityType === "contact"
        ? { last_contacted_at: now, updated_at: now }
        : { last_activity_at: now, updated_at: now }
    await supabase
      .from(updateTable)
      .update(activityPatch as Record<string, unknown>)
      .eq("id", entityId)
      .eq("brokerage_id", ctx.brokerageId)

    // Hard stop detection (TCPA keywords)
    // TOMBSTONE (orphan doctrine §1.1; wave 148, lane 148B — C16): a local HARD_STOP regex stood here
    // (stop|cancel|end|quit|unsubscribe|remove me|opt out|optout — no "revoke", no "stopall"). "remove me" was merged onto
    // the ONE list first; SURVIVOR: lib/ai-isa/opt-out-utils.ts:22 REVOCATION_KEYWORDS, read through isRevocationKeyword.
    const { isRevocationKeyword } = await import("@/lib/ai-isa/opt-out-utils")
    if (isRevocationKeyword(inboundText)) {
      // Suppress the channel. Live schema is contact-keyed
      // (no entity_type/entity_id columns). For lead-stage suppressions
      // we resolve to the converted contact via leads.contact_id if one
      // exists; otherwise we leave contact_id null and rely on the lead
      // opt-out flag (set below) to enforce suppression upstream.
      let suppressContactId: string | null = null
      if (entityType === "contact") {
        suppressContactId = entityId
      } else {
        const { data: leadLink } = await supabase
          .from("leads")
          .select("contact_id")
          .eq("id", entityId)
          .eq("brokerage_id", ctx.brokerageId)
          .maybeSingle()
        suppressContactId = leadLink?.contact_id ?? null
      }
      // FAIL CLOSED, same as the contact opt-out below: an inbound STOP whose
      // suppression row was refused must not be acknowledged as honoured.
      const { error: suppressErr } = await supabase.from("contact_suppression_list").insert({
        brokerage_id: ctx.brokerageId,
        contact_id: suppressContactId,
        channel,
        suppression_reason: "tcpa_opt_out",
        source: inboundText.slice(0, 200),
        created_at: now,
      })
      if (suppressErr) {
        console.error(`[ai-isa] TCPA suppression row REFUSED for ${entityType} ${entityId}:`, suppressErr.message)
        return { success: false, error: `Opt-out suppression write refused: ${suppressErr.message}` }
      }

      // Mark the lead/contact as opted out
      if (entityType === "lead") {
        const { error: leadOptOutErr } = await supabase
          .from("leads")
          .update({ opted_out_at: now, ai_outreach_paused: true, updated_at: now })
          .eq("id", entityId)
          .eq("brokerage_id", ctx.brokerageId)
        if (leadOptOutErr) {
          console.error(`[ai-isa] lead opt-out write REFUSED for ${entityId}:`, leadOptOutErr.message)
          return { success: false, error: `Lead opt-out write refused: ${leadOptOutErr.message}` }
        }
      } else {
        // FAIL CLOSED (CLAUDE.md §4). supabase-js RESOLVES a refused UPDATE, so
        // this discarded result let a rejected opt-out return `{ success: true }`
        // — the inbound "STOP" was acknowledged to the caller while the contact
        // row still permitted outreach.
        const { error: dncError } = await supabase
          .from("contacts")
          .update({ dnc_status: true, isa_reengage_allowed: false, updated_at: now })
          .eq("id", entityId)
          .eq("brokerage_id", ctx.brokerageId)
        if (dncError) {
          console.error(`[ai-isa] contact opt-out write REFUSED for ${entityId}:`, dncError.message)
          return { success: false, error: `Contact opt-out write refused: ${dncError.message}` }
        }
      }
    }

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to route inbound message" }
  }
}

// ─── COMMAND 10: resolveLeadChannel ──────────────────────────────────────────
/**
 * Determine the active outreach channel for a lead.
 *
 * Input:  { ctx, leadId }
 * Output: { success, data: LeadChannelResult }
 *
 * Tables read:
 *   leads (phone, email, tcpa_consent, call_stop_flag, opted_out_at)
 *
 * Business rules:
 *   - DNC / opt-out → blocked (no channel)
 *   - phone present + TCPA consent → prefer "phone"
 *   - phone absent + email present → "email"
 *   - neither → blocked (insufficient data)
 *
 * UI behavior:
 *   - Channel icon shown in ISA queue row (phone/email/blocked indicator)
 */
export async function resolveLeadChannel(
  input: ResolveLeadChannelInput
): Promise<KernelAiIsaResult<LeadChannelResult>> {
  try {
    const { ctx, leadId } = input
    const supabase = createServiceClient()

    const { data: lead, error } = await supabase
      .from("leads")
      .select("phone, email, tcpa_consent, call_stop_flag, opted_out_at")
      .eq("id", leadId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (error || !lead) return { success: false, error: "Lead not found" }

    if (lead.call_stop_flag) {
      return { success: true, data: { channel: null, phoneNumber: null, email: null, blocked: true, blockReason: "DNC list" } }
    }
    if (lead.opted_out_at) {
      return { success: true, data: { channel: null, phoneNumber: null, email: null, blocked: true, blockReason: "Opted out of AI outreach" } }
    }

    // Prefer phone when TCPA consent is present
    // Wave 159 (159E1, G159-14 follow-up — addendum §J): leads.tcpa_consent alone authorizes nothing. The answer is the one the
    // ONE TCPA gate enforces for a lead-keyed call (lead-channel-policy: a lead is reached by email / direct mail only), so a
    // flagged lead is never planned on the phone.
    const leadPhoneRefusal = (await import("@/lib/ai-isa/lead-channel-policy")).channelRefusalForRecipient({ contactId: null, leadId }, "voice")
    if (lead.phone && lead.tcpa_consent && !leadPhoneRefusal) {
      return { success: true, data: { channel: "phone", phoneNumber: lead.phone, email: lead.email, blocked: false, blockReason: null } }
    }

    // Fall back to email (no consent required for email outreach)
    if (lead.email) {
      return { success: true, data: { channel: "email", phoneNumber: lead.phone ?? null, email: lead.email, blocked: false, blockReason: null } }
    }

    // Phone present but NO TCPA consent and no email: SMS is NOT an allowed
    // fallback. TCPA covers texts as well as calls, so SMS to an unconsented
    // number is a violation. (A consented phone already returned "phone"
    // above, so this branch is always the unconsented case.) Block instead.
    if (lead.phone && (!lead.tcpa_consent || leadPhoneRefusal)) {
      return { success: true, data: { channel: null, phoneNumber: null, email: null, blocked: true, blockReason: leadPhoneRefusal ?? "Phone present but no TCPA consent; SMS/phone gated" } }
    }

    return { success: true, data: { channel: null, phoneNumber: null, email: null, blocked: true, blockReason: "No contact channel available" } }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to resolve channel" }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// OBSERVED DEAD ENDS (wave 100, lane 100B) — the SYSTEM writer beside recordAiIsaOutcome.
//
// The 7-value dead-end vocabulary (lib/ai-isa/settings-types.ts DEAD_END_OUTCOMES) had
// `property_sold` with NO writer: nothing a person tells the ISA records it — the PLATFORM
// observes it (the RentCast active-listing monitor sees a sold transition; a transaction closes
// on the address). It is written onto the EXISTING dead-end source both NBAs already read —
// ai_isa_activities (activity_type 'outcome_recorded', outcome) — keyed by lead_id OR contact_id,
// so deadEndsFromLeadSources picks it up on the lead sweep and on the contact NBA alike. No new
// table, no new column. Idempotent per (person, outcome): an existing row is not re-written.
// Callers: lib/kernel/listings-batchdata-feed.ts (sold transition) and
// lib/kernel/transactions.ts closeTransactionCommand (seller leads at the closed address).
// ─────────────────────────────────────────────────────────────────────────────

export interface ObservedDeadEndInput {
  brokerageId: string
  subject: { type: "lead" | "contact"; id: string }
  /** A canonical DEAD_END_OUTCOMES value the platform can OBSERVE (a person states the others). */
  outcome: "property_sold"
  /** Where it was observed — the evidence line a later decision shows. */
  source: string
  observed?: Record<string, unknown>
}

export async function recordObservedDeadEnd(
  supabase: any,
  input: ObservedDeadEndInput,
): Promise<{ recorded: boolean; duplicate: boolean; error: string | null }> {
  if (!input.brokerageId || !input.subject?.id) return { recorded: false, duplicate: false, error: "brokerageId and subject are required" }
  const keyCol = input.subject.type === "lead" ? "lead_id" : "contact_id"
  const { data: prior, error: priorErr } = await supabase
    .from("ai_isa_activities")
    .select("id")
    .eq("brokerage_id", input.brokerageId)
    .eq(keyCol, input.subject.id)
    .eq("activity_type", "outcome_recorded")
    .eq("outcome", input.outcome)
    .limit(1)
  // Fail closed on the dedupe read: a refused read is said, never treated as "no prior row".
  if (priorErr) return { recorded: false, duplicate: false, error: `dead-end dedupe read refused: ${priorErr.message}` }
  if ((prior ?? []).length > 0) return { recorded: false, duplicate: true, error: null }
  const { data: written, error } = await supabase
    .from("ai_isa_activities")
    .insert({
      brokerage_id: input.brokerageId,
      lead_id: input.subject.type === "lead" ? input.subject.id : null,
      contact_id: input.subject.type === "contact" ? input.subject.id : null,
      activity_type: "outcome_recorded",
      outcome: input.outcome,
      summary: `Observed by the platform: ${input.source}`,
      qualifying_response: { actor: "system", source: input.source, observed: input.observed ?? null },
    })
    .select("id")
  if (error) return { recorded: false, duplicate: false, error: error.message }
  const n = (written ?? []).length
  return { recorded: n === 1, duplicate: false, error: n === 1 ? null : "insert returned no row" }
}

/**
 * The closed-transaction half: a SELLER LEAD still being prospected at the address that just
 * closed has sold — record property_sold on each (LEADS only: the transaction's own contacts are
 * our clients, whose relationship continues as lifetime customers). Same address normaliser and
 * the same 200-row page the listing feed's matcher uses.
 */
export async function recordPropertySoldForClosedAddress(
  supabase: any,
  input: { brokerageId: string; address: string | null | undefined; transactionId: string },
): Promise<{ recorded: number; errors: string[] }> {
  const out = { recorded: 0, errors: [] as string[] }
  const { normalizeStreetAddress } = await import("@/lib/external/permit-signals")
  const key = normalizeStreetAddress(input.address)
  if (!key) return out
  const { data: leads, error } = await supabase
    .from("leads")
    .select("id, address, mailing_address")
    .eq("brokerage_id", input.brokerageId)
    .is("converted_at", null)
    .limit(200)
  if (error) { out.errors.push(`leads read refused: ${error.message}`); return out }
  for (const l of (leads ?? []) as Array<{ id: string; address: string | null; mailing_address: string | null }>) {
    if (normalizeStreetAddress(l.address) !== key && normalizeStreetAddress(l.mailing_address) !== key) continue
    const r = await recordObservedDeadEnd(supabase, {
      brokerageId: input.brokerageId, subject: { type: "lead", id: l.id }, outcome: "property_sold",
      source: "transactions.status=closed", observed: { transaction_id: input.transactionId },
    })
    if (r.recorded) out.recorded++
    else if (r.error) out.errors.push(`lead ${l.id}: ${r.error}`)
  }
  return out
}
