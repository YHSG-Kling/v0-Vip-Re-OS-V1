// lib/ai-isa/voice-dial-batch.ts
//
// VOICE ISA DIAL-BATCH GATE — the AI ISA's outbound calling, governed by the One Command
// Center. The ISA never dials autonomously: it PROPOSES a batch of consented contacts to
// call (drawn from the transaction-propensity hot-list); a human approves the batch in the
// Command Center; only then do the calls fire — and eligibility is RE-CHECKED at approval
// time, because consent can change between propose and approve.
//
// Voice is for CONTACTS, not leads — contacts carry explicit TCPA consent + an ISA
// re-engage permission, so the rule is unambiguous and provable. The eligibility predicate
// is the single source of truth, applied at BOTH propose and approve so a contact who
// revokes consent in the interim is silently dropped before any dial.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { DEFAULT_FOLLOWUP_POLICY, loadFollowupPolicy } from "@/lib/ai-isa/followup-policy"
import { createServiceClient } from "@/lib/supabase/service"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

type Svc = ReturnType<typeof createServiceClient>

/** The consent-relevant fields an ISA voice call requires (all live columns). */
export interface IsaCallConsent {
  tcpa_consent?:        boolean | null
  isa_reengage_allowed?: boolean | null
  dnc_status?:          boolean | null
  phone_opt_out?:       boolean | null
  call_stop_flag?:      boolean | null
  phone?:               string | null
  /** Wave 159 (159E1): the evidence-backed answer (an AI voice) attached by the loader; absent → not dialled. */
  phone_consent_evidence?: { voice?: boolean } | null
}

/** Wave 159 (159E1, G159-14 follow-up — addendum §J): attach the evidence-backed AI-voice answer to each flagged row (the flag
 *  alone authorizes nothing; an unflagged row is refused by the predicate anyway, so it is not read). Fails closed. */
async function attachVoiceEvidence(svc: any, brokerageId: string, rows: Array<IsaCallConsent & { id: string }>): Promise<void> {
  const { phoneConsentEvidenced } = await import("@/lib/kernel/compliance/require-contact-consent")
  for (const c of rows) if (c.tcpa_consent === true) c.phone_consent_evidence = { voice: await phoneConsentEvidenced(svc, { brokerageId, contactId: c.id, channel: "voice", artificialVoice: true, phone: c.phone ?? null }) }
}

/**
 * Pure: may the AI ISA place an outbound call to this contact RIGHT NOW? Conservative —
 * EVERY gate must be clear (consent + ISA permission, no DNC / opt-out / stop, has a phone).
 */
export function eligibleForIsaCall(c: IsaCallConsent): { allowed: boolean; reason?: string } {
  if (!c.tcpa_consent)        return { allowed: false, reason: "no TCPA consent" }
  if (c.phone_consent_evidence?.voice !== true) return { allowed: false, reason: "flagged as consenting, but no consent record covers an AI call to this number — the flag alone authorizes nothing" }
  if (!c.isa_reengage_allowed) return { allowed: false, reason: "ISA re-engagement not permitted" }
  if (c.dnc_status)           return { allowed: false, reason: "on the do-not-call list" }
  if (c.phone_opt_out)        return { allowed: false, reason: "opted out of phone contact" }
  if (c.call_stop_flag)       return { allowed: false, reason: "call-stop flag set" }
  if (!c.phone || !c.phone.trim()) return { allowed: false, reason: "no phone on file" }
  return { allowed: true }
}

/**
 * Voice-results learn-loop thresholds (transparent, like the propensity weights).
 *
 * WAVE 143 (lane 143E; owner: "the follow-up timetable must not depend on code"): the two re-dial GAPS are the TENANT's follow-up policy
 * (lib/ai-isa/followup-policy.ts guardrails.callCooldownDays / coldCallCooldownDays — versioned through tenant_policy_versions), read by
 * proposeIsaDialBatch below. The constants here are only the PLATFORM DEFAULTS, derived from that policy's defaults (one number, one
 * place) so a caller that never loaded a policy (a pure unit test, manager-signals-simulator) keeps the historical behaviour.
 * COLD_QUALITY_FLOOR is a score threshold, not a timetable, and stays here.
 */
export const CALL_COOLDOWN_DAYS = DEFAULT_FOLLOWUP_POLICY.guardrails.callCooldownDays   // any recent ISA call → don't re-dial yet
export const COLD_COOLDOWN_DAYS = DEFAULT_FOLLOWUP_POLICY.guardrails.coldCallCooldownDays // a cold-quality outcome suppresses longer
export const COLD_QUALITY_FLOOR = 30     // lead_quality_score below this = cold outcome

/** The re-dial gaps one decision uses — the tenant's policy values, or the platform defaults when none was loaded. */
export interface CallCooldowns { callDays: number; coldDays: number }
export const DEFAULT_CALL_COOLDOWNS: CallCooldowns = Object.freeze({ callDays: CALL_COOLDOWN_DAYS, coldDays: COLD_COOLDOWN_DAYS })

/** Pure: should past call outcomes keep this contact OFF the next dial list?
 *  appointment_set → yes (they're with the agent now); cold quality (<floor) within
 *  the cold gap → yes; any call within the call gap → yes. The look-back is the longer of the two gaps. */
export function callCooldownActive(
  history: Array<{ appointment_set: boolean | null; lead_quality_score: number | null; created_at: string }>,
  now: number = Date.now(),
  cooldowns: CallCooldowns = DEFAULT_CALL_COOLDOWNS,
): boolean {
  const outerDays = Math.max(cooldowns.callDays, cooldowns.coldDays)
  for (const h of history) {
    const ageDays = (now - new Date(h.created_at).getTime()) / 86_400_000
    if (ageDays < 0 || ageDays > outerDays) continue
    if (h.appointment_set) return true
    if (h.lead_quality_score != null && h.lead_quality_score < COLD_QUALITY_FLOOR && ageDays <= cooldowns.coldDays) return true
    if (ageDays <= cooldowns.callDays) return true
  }
  return false
}

export interface DialTarget {
  contact_id: string
  name: string
  phone: string
  propensity_score: number
}

export interface ProposeBatchResult {
  proposed: boolean
  batchId?: string
  eligibleCount?: number
  reason?: string
}

/**
 * Propose an ISA dial batch for the brokerage's highest-propensity CONSENTED contacts.
 * Idempotent: skips if a proposed batch is already pending. Returns the batch id.
 */
export async function proposeIsaDialBatch(
  params: { brokerageId: string; agentId?: string | null; script?: string; limit?: number; minScore?: number },
  client?: Svc,
): Promise<ProposeBatchResult> {
  const supabase = client ?? createServiceClient()
  const limit = params.limit ?? 20
  const minScore = params.minScore ?? 50 // warm+ only — don't burn dials on cold contacts
  const agentId = params.agentId ?? null

  // Idempotency — one pending proposed batch per (brokerage, agent). The AGENT who owns
  // the contacts is the approver, so batches are scoped per-agent (see approval routing).
  let pendingQ = supabase
    .from("ai_isa_call_batches").select("id").eq("brokerage_id", params.brokerageId).eq("status", "proposed")
  pendingQ = agentId ? pendingQ.eq("proposed_by_agent_id", agentId) : pendingQ.is("proposed_by_agent_id", null)
  const { data: pending } = await pendingQ.limit(1).maybeSingle()
  if (pending) return { proposed: false, reason: "a proposed batch is already pending for this agent" }

  // Rank by propensity (the AI ISA's hot-list), then filter to consented + callable +
  // (when agent-scoped) owned by THIS agent so they approve only their own contacts.
  const { rankContactsByPropensity } = await import("@/lib/ai-isa/transaction-propensity")
  const ranked = await rankContactsByPropensity({ brokerageId: params.brokerageId, limit: 500, minScore }, supabase)
  if (ranked.length === 0) return { proposed: false, reason: "no warm+ contacts to call" }

  const ids = ranked.map((r) => r.contactId)
  const { data: rows } = await supabase
    .from("contacts")
    .select("id, agent_id, tcpa_consent, isa_reengage_allowed, dnc_status, phone_opt_out, call_stop_flag, phone")
    .in("id", ids)
  await attachVoiceEvidence(supabase, params.brokerageId, (rows ?? []) as any)
  const byId = new Map((rows ?? []).map((c: any) => [c.id, c as IsaCallConsent & { agent_id: string | null }]))

  // VOICE-RESULTS LEARN LOOP — past call outcomes shape who we call next:
  //   · any ISA call inside the tenant's call gap (followup_policy guardrails.callCooldownDays) → skip (don't hammer)
  //   · appointment_set on a recent call → skip (they're with the agent now)
  //   · lead_quality_score < COLD_QUALITY_FLOOR on a recent call → skip for the
  //     longer cold gap (guardrails.coldCallCooldownDays — the call told us they're not ready)
  // The tenant's gaps are read ONCE per proposal; a refused policy read keeps the platform defaults (loadFollowupPolicy says so).
  const { policy: followup } = await loadFollowupPolicy(supabase, params.brokerageId)
  const cooldowns: CallCooldowns = { callDays: followup.guardrails.callCooldownDays, coldDays: followup.guardrails.coldCallCooldownDays }
  const { data: recentCalls } = await supabase
    .from("ai_isa_calls")
    .select("contact_id, appointment_set, lead_quality_score, created_at")
    .eq("brokerage_id", params.brokerageId)
    .in("contact_id", ids)
    .gte("created_at", new Date(Date.now() - Math.max(cooldowns.callDays, cooldowns.coldDays) * 86_400_000).toISOString())
  const callHistory = new Map<string, Array<{ appointment_set: boolean | null; lead_quality_score: number | null; created_at: string }>>()
  for (const c of (recentCalls ?? []) as any[]) {
    const list = callHistory.get(c.contact_id) ?? []
    list.push(c)
    callHistory.set(c.contact_id, list)
  }

  const targets: DialTarget[] = []
  for (const r of ranked) {
    const c = byId.get(r.contactId)
    if (!c) continue
    if (agentId && c.agent_id !== agentId) continue          // agent-scoped: only this agent's contacts
    if (!eligibleForIsaCall(c).allowed) continue
    if (callCooldownActive(callHistory.get(r.contactId) ?? [], Date.now(), cooldowns)) continue
    targets.push({ contact_id: r.contactId, name: r.name, phone: String(c.phone), propensity_score: r.result.score })
    if (targets.length >= limit) break
  }
  if (targets.length === 0) return { proposed: false, reason: "no consented, callable contacts in the hot-list" }

  const { data: batch, error } = await supabase.from("ai_isa_call_batches").insert({
    brokerage_id: params.brokerageId,
    proposed_by_agent_id: agentId,
    status: "proposed",
    script: params.script ?? "AI ISA re-engagement — warm check-in for high-propensity consented contacts.",
    target_contacts: targets,
    proposed_count: targets.length,
  }).select("id").single()
  if (error || !batch) return { proposed: false, reason: error?.message ?? "insert failed" }
  const batchId = (batch as any).id as string

  // REAL-TIME GATE FIRING — alert the owning agent the moment the batch lands (the
  // approval-push cron stays as the safety net + 4h manager escalation). Best-effort;
  // idempotent with the cron via the same (user, batch, type) notification key.
  if (agentId) {
    try {
      const { data: a } = await supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
      const agentUserId = (a as { user_id: string | null } | null)?.user_id ?? null
      if (agentUserId) {
        await sentinelWrite(supabase, supabase.from("notifications").insert({
          user_id: agentUserId, brokerage_id: params.brokerageId, type: "dial_batch_approval",
          title: "AI ISA wants to call your contacts",
          body: `${targets.length} consented contact${targets.length === 1 ? "" : "s"} ready to dial — review & approve.`,
          entity_type: "ai_isa_call_batch", entity_id: batchId, priority: "medium", is_read: false,
        }), { table: "notifications", flow: "voice_dial_batch_notify", brokerageId: params.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
      }
    } catch (e) {
      console.error("[proposeIsaDialBatch] real-time approval alert failed:", e)
    }
  }

  return { proposed: true, batchId, eligibleCount: targets.length }
}

/** One placed-call result, per dial target. `voiceCallId` is the voice_calls row id (a uuid
 *  FK), NOT the vendor's string id — null when no voice_calls row was created. */
export interface DialOutcome { contactId: string; placed: boolean; voiceCallId: string | null; error?: string }

/** The vendor boundary — places one outbound call. Injectable so a test never dials a real
 *  number (same seam as the `client?` DB param). The DEFAULT is the real, TCPA-gated
 *  initiateVoiceCall; the recorded ai_isa_calls row is REAL either way. */
export type DialExecutor = (target: DialTarget, ctx: { brokerageId: string; agentId: string | null }) => Promise<DialOutcome>

const realDialExecutor: DialExecutor = async (target, ctx) => {
  const { initiateVoiceCall } = await import("@/lib/voice-engine/call-executor")
  const res = await initiateVoiceCall(
    { contactId: target.contact_id, initiatorRole: "ai", callType: "outbound", vendor: "twilio", agentId: ctx.agentId ?? undefined },
    target.phone,
  )
  // ai_isa_calls.voice_call_id FKs to voice_calls(id) — use callId (the row id), not the
  // vendor string. Only set it when initiateVoiceCall actually created a voice_calls row.
  return { contactId: target.contact_id, placed: res.success, voiceCallId: res.success ? (res.callId ?? null) : null, error: res.error }
}

export interface ApproveBatchResult {
  ok: boolean
  /** Targets that STILL pass the consent gate at approval time. */
  dialTargets: DialTarget[]
  /** Calls actually PLACED by the vendor (0 when no voice provider is configured). */
  dialedCount: number
  /** Governed dial ATTEMPTS recorded into ai_isa_calls (placed or not). */
  attemptedCount: number
  /** Targets dropped because consent changed between propose and approve. */
  droppedForConsent: number
  error?: string
}

/**
 * Approve a proposed dial batch. RE-CHECKS consent for every target (consent can change
 * after proposal), drops the now-ineligible, DIALS each remaining target through the gated
 * voice executor, records every governed attempt into ai_isa_calls, and marks the batch
 * completed with the placed count. Idempotent — only a 'proposed' batch transitions.
 */
export async function approveIsaDialBatch(
  params: { batchId: string; brokerageId: string; approverUserId: string; executor?: DialExecutor },
  client?: Svc,
): Promise<ApproveBatchResult> {
  const supabase = client ?? createServiceClient()
  const executor = params.executor ?? realDialExecutor

  const { data: batch } = await supabase
    .from("ai_isa_call_batches")
    .select("id, brokerage_id, status, target_contacts, script, proposed_by_agent_id")
    .eq("id", params.batchId).eq("brokerage_id", params.brokerageId).maybeSingle()
  if (!batch) return { ok: false, dialTargets: [], dialedCount: 0, attemptedCount: 0, droppedForConsent: 0, error: "batch not found" }
  if ((batch as any).status !== "proposed") return { ok: false, dialTargets: [], dialedCount: 0, attemptedCount: 0, droppedForConsent: 0, error: `batch is ${(batch as any).status}` }

  const proposed = ((batch as any).target_contacts ?? []) as DialTarget[]
  const script = ((batch as any).script as string | null) ?? null
  const agentId = ((batch as any).proposed_by_agent_id as string | null) ?? null
  const ids = proposed.map((t) => t.contact_id)

  // RE-CHECK consent at approval time — the critical guard.
  const { data: rows } = await supabase
    .from("contacts")
    .select("id, tcpa_consent, isa_reengage_allowed, dnc_status, phone_opt_out, call_stop_flag, phone")
    .in("id", ids)
  await attachVoiceEvidence(supabase, params.brokerageId, (rows ?? []) as any)
  const consentById = new Map((rows ?? []).map((c: any) => [c.id, c as IsaCallConsent]))

  const dialTargets = proposed.filter((t) => {
    const consent = consentById.get(t.contact_id)
    return consent ? eligibleForIsaCall(consent).allowed : false
  })
  const droppedForConsent = proposed.length - dialTargets.length

  // Claim the batch first (proposed → completed) so a concurrent approve can't double-dial.
  const { data: claimed, error: batchClaimErr } = await supabase
    .from("ai_isa_call_batches")
    .update({ status: "completed", approved_by: params.approverUserId, approved_at: new Date().toISOString(), completed_at: new Date().toISOString() })
    .eq("id", params.batchId).eq("status", "proposed").select("id").maybeSingle()
  if (batchClaimErr) return { ok: false, dialTargets: [], dialedCount: 0, attemptedCount: 0, droppedForConsent: 0, error: `Could not claim the batch: ${batchClaimErr.message}` }
  if (!claimed) return { ok: false, dialTargets: [], dialedCount: 0, attemptedCount: 0, droppedForConsent: 0, error: "batch already actioned" }

  // Dial each consented target + record the governed attempt into ai_isa_calls.
  let placed = 0
  const results: DialOutcome[] = []
  for (const t of dialTargets) {
    let outcome: DialOutcome
    try { outcome = await executor(t, { brokerageId: params.brokerageId, agentId }) }
    catch (e) { outcome = { contactId: t.contact_id, placed: false, voiceCallId: null, error: (e as Error).message } }
    if (outcome.placed) placed += 1
    results.push(outcome)
    await sentinelWrite(supabase, supabase.from("ai_isa_calls").insert({
      brokerage_id: params.brokerageId,
      contact_id: t.contact_id,
      voice_call_id: outcome.voiceCallId,
      script_used: script ? script.slice(0, 500) : null,
      ai_response_summary: (outcome.placed ? "call placed via AI ISA dial batch" : (outcome.error ?? "not placed")).slice(0, 500),
    }), { table: "ai_isa_calls", flow: "isa_dial_batch_attempt", reason: "per-attempt ISA row; the call (or its failure) already happened" })
  }

  const { error: batchResultsErr } = await supabase.from("ai_isa_call_batches").update({
    dialed_count: placed,
    call_results: { attempted: dialTargets.length, placed, dropped_for_consent: droppedForConsent, outcomes: results },
  }).eq("id", params.batchId)
  if (batchResultsErr) console.error(`[voice-dial-batch] batch results NOT recorded: ${batchResultsErr.message}`)

  return { ok: true, dialTargets, dialedCount: placed, attemptedCount: dialTargets.length, droppedForConsent }
}

/**
 * TWO-TIER approval push for dial batches — AGENT FIRST. The agent who owns the contacts
 * (proposed_by_agent_id) is alerted on every proposed batch; the brokerage's managers are
 * escalated only when a batch has sat unapproved ≥ escalationHours (default 4h). Idempotent
 * per (user, batch, type). Returns the counts for each tier.
 */
export async function enqueueDialBatchNotifications(
  brokerageId: string, client?: Svc, opts: { escalationHours?: number } = {},
): Promise<{ agentAlerts: number; managerEscalations: number }> {
  const supabase = client ?? createServiceClient()
  const escalationHours = opts.escalationHours ?? 4
  const now = Date.now()

  const { data: batches } = await supabase
    .from("ai_isa_call_batches")
    .select("id, proposed_by_agent_id, proposed_count, proposed_at")
    .eq("brokerage_id", brokerageId).eq("status", "proposed").limit(200)
  const rows = (batches ?? []) as Array<{ id: string; proposed_by_agent_id: string | null; proposed_count: number; proposed_at: string | null }>
  if (rows.length === 0) return { agentAlerts: 0, managerEscalations: 0 }

  // WAVE 159 (lane 159A4, §7.2): the managers of EACH batch's agent — that agent's office broker and the tenant-wide seats
  // (lib/kernel/org-recipients.ts scopeOrgRecipients), ordered — not the tenant's first twenty roster seats, unordered,
  // which escalated one office's batch to every office. The whole finance roster is read once (a refused read escalates
  // to nobody, logged); the scope is resolved once per agent, only when a batch is due to escalate.
  const { data: mgrs, error: mgrErr } = await supabase.from("users").select("id, user_type, location_id, created_at")
    .eq("brokerage_id", brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(500)
  if (mgrErr) console.error(`[voice-dial-batch] manager roster unreadable for ${brokerageId} — no escalation: ${mgrErr.message}`)
  const roster = mgrErr ? [] : ((mgrs ?? []) as Array<{ id: string }>)
  const managersByAgent = new Map<string, string[]>()
  const managerIdsFor = async (agentId: string | null): Promise<string[]> => {
    const key = agentId ?? ""
    const hit = managersByAgent.get(key)
    if (hit) return hit
    const { scopeOrgRecipients } = await import("@/lib/kernel/org-recipients")
    const ids = await scopeOrgRecipients(supabase as never, brokerageId, roster, { record: agentId ? { agentId } : null, limit: 20 })
    managersByAgent.set(key, ids)
    return ids
  }

  const already = async (userId: string, batchId: string, type: string) => {
    const { data } = await supabase.from("notifications").select("id")
      .eq("user_id", userId).eq("type", type).eq("entity_id", batchId).limit(1).maybeSingle()
    return !!data
  }
  const agentUserFor = async (agentId: string | null): Promise<string | null> => {
    if (!agentId) return null
    const { data } = await supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
    return (data as { user_id: string | null } | null)?.user_id ?? null
  }

  let agentAlerts = 0, managerEscalations = 0
  for (const b of rows) {
    const ageHours = b.proposed_at ? (now - new Date(b.proposed_at).getTime()) / 3_600_000 : 0
    // TIER 1 — the responsible agent (front line).
    const agentUserId = await agentUserFor(b.proposed_by_agent_id)
    if (agentUserId && !(await already(agentUserId, b.id, "dial_batch_approval"))) {
      const { error } = await supabase.from("notifications").insert({
        user_id: agentUserId, brokerage_id: brokerageId, type: "dial_batch_approval",
        title: "AI ISA wants to call your contacts",
        body: `${b.proposed_count} consented contact${b.proposed_count === 1 ? "" : "s"} ready to dial — review & approve.`,
        entity_type: "ai_isa_call_batch", entity_id: b.id, priority: "medium", is_read: false,
      })
      if (!error) agentAlerts += 1
    }
    // TIER 2 — manager escalation past 4h.
    if (ageHours >= escalationHours) {
      for (const mid of await managerIdsFor(b.proposed_by_agent_id)) {
        if (mid === agentUserId) continue
        if (await already(mid, b.id, "dial_batch_escalation")) continue
        const { error } = await supabase.from("notifications").insert({
          user_id: mid, brokerage_id: brokerageId, type: "dial_batch_escalation",
          title: "Overdue dial batch — AI ISA",
          body: `A ${b.proposed_count}-contact dial batch has waited ${Math.round(ageHours)}h without approval. Tap to step in.`,
          entity_type: "ai_isa_call_batch", entity_id: b.id, priority: "high", is_read: false,
        })
        if (!error) managerEscalations += 1
      }
    }
  }
  return { agentAlerts, managerEscalations }
}

/**
 * MANAGERS TALKING — publish ISA call OUTCOMES to the inter-manager bus. Sweeps recent
 * ai_isa_calls with appointment_set=true and publishes an `isa_call_appointment` signal
 * to the side-appropriate concierge (Shopping Agent for buyers, Listing Concierge for
 * sellers), who consumes it by proposing the prep follow-up into the gate. Idempotent —
 * the bus dedupes per open (to_manager, signal_type, entity_id=ai_isa_calls.id).
 */
export async function publishIsaCallOutcomes(
  brokerageId: string, client?: Svc, windowDays = 7,
): Promise<{ published: number }> {
  const supabase = client ?? createServiceClient()
  const since = new Date(Date.now() - windowDays * 86_400_000).toISOString()

  const { data: calls } = await supabase
    .from("ai_isa_calls")
    .select("id, contact_id, appointment_set, appointment_datetime, lead_quality_score, created_at")
    .eq("brokerage_id", brokerageId)
    .eq("appointment_set", true)
    .not("contact_id", "is", null)
    .gte("created_at", since)
    .limit(200)
  const rows = (calls ?? []) as Array<{ id: string; contact_id: string; appointment_datetime: string | null }>
  if (rows.length === 0) return { published: 0 }

  // Side resolution: seller contacts → Listing Concierge; everyone else → Shopping Agent.
  const contactIds = Array.from(new Set(rows.map((r) => r.contact_id)))
  const { data: contacts } = await supabase
    .from("contacts").select("id, contact_type, first_name, last_name").in("id", contactIds)
  const contactById = new Map((contacts ?? []).map((c: any) => [c.id, c]))

  const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
  let published = 0
  for (const call of rows) {
    const contact = contactById.get(call.contact_id)
    const name = contact ? [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || "a contact" : "a contact"
    const toManager = contact?.contact_type === "seller" ? "listing_concierge" as const : "shopping_agent" as const
    const when = call.appointment_datetime
      ? new Date(call.appointment_datetime).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
      : "soon"
    const res = await publishManagerSignal({
      brokerageId,
      fromManager: "ai_isa",
      toManager,
      signalType: "isa_call_appointment",
      message: `I booked an appointment with ${name} (${when}) on a dial-batch call — over to you for prep.`,
      entityType: "ai_isa_call",
      entityId: call.id,
      contactId: call.contact_id,
      payload: { appointment_datetime: call.appointment_datetime },
    }, supabase)
    if (res.ok && res.reason !== "already open (deduped)") published += 1
  }
  return { published }
}
