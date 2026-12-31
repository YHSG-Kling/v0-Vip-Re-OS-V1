/**
 * lib/campaign-sequences/step-executor.ts
 *
 * Executes a single sequence step for one enrollment.
 *
 * Pipeline:
 *   1. Fetch enrollment + step
 *   2. Compliance gate (authority check)
 *   3. Channel-level gates (TCPA, feature flags)
 *   4. Load context (contact, agent, previous step outputs)
 *   5. Resolve variables ({{contact.x}}, {{step_1.image_url}}, etc.)
 *   6. Dispatch via channel registry (ChannelAdapter.execute)
 *   7. Write step_output to enrollment.step_outputs[output_variable_name]
 *   8. Audit log (sequence_step_executions + isa_outreach_log)
 *   9. Emit kernel events
 *  10. Advance enrollment to next step
 *
 * All channels are dispatched through the registry — no switch statements.
 */

// Bootstrap registry (side-effect import registers all adapters)
import "@/lib/workflow/adapters/index"

import { createServiceClient } from "@/lib/supabase/service"
import { registry }            from "@/lib/workflow/channel-registry"
import type { StepContext, StepResult } from "@/lib/workflow/channel-registry"
import { buildVariableContext, resolveVariables } from "@/lib/workflow/variables"
import { checkSequenceAuthority }  from "./compliance-gate"
import { decideFirstTouch, FIRST_TOUCH_DEFER_MINUTES, FIRST_TOUCH_OUTREACH_CHANNELS, claimFirstTouch as claimFirstTouchLedger } from "./first-touch-coordination"
import { recordSequenceTouchpoint } from "./touchpoint-bridge"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { isDeconflictDeferral, decideDeferral, MAX_DEFERS } from "./deferral-policy"
import { publishManagerSignal }    from "@/lib/kernel/manager-signals"
import { KernelEvent }             from "@/lib/kernel/events"
import { processKernelEvent }      from "@/lib/kernel/notification-engine"

// ─── Types ────────────────────────────────────────────────────────────────────

interface ExecuteResult {
  status: "sent" | "skipped" | "authority_blocked" | "no_next_step" | "completed" | "error"
  reason?: string
  messageId?: string
}

// ─── Channels that need TCPA consent ─────────────────────────────────────────

const TCPA_CHANNELS = new Set(["sms", "voice_drop", "ai_call"])

// ─── Channels that need a feature flag ───────────────────────────────────────

const FEATURE_FLAGGED_CHANNELS: Record<string, string> = {
  video:               "video_campaigns",
  direct_mail:         "direct_mail_campaigns",
  ad_campaign:         "ad_campaigns",
  listing_landing_page:"listing_landing_pages",
}

// ─── Main executor ────────────────────────────────────────────────────────────

export async function executeSequenceStep(
  enrollmentId: string
): Promise<ExecuteResult> {
  const supabase = createServiceClient()
  const startedAt = Date.now()

  // ── Step 1: Fetch enrollment ───────────────────────────────────────────────
  const { data: enrollment, error: enrollErr } = await supabase
    .from("sequence_enrollments")
    .select("id, sequence_id, contact_id, lead_id, current_step, status, brokerage_id, ab_variant, step_outputs, enrolled_at")
    .eq("id", enrollmentId)
    .single()

  if (enrollErr || !enrollment) {
    return { status: "error", reason: `Enrollment not found: ${enrollErr?.message}` }
  }

  const brokerageId: string = enrollment.brokerage_id
  const contactId: string | null = enrollment.contact_id
  const previousOutputs: Record<string, Record<string, unknown>> = enrollment.step_outputs ?? {}


  // ── Step 2: Fetch next step ────────────────────────────────────────────────
  const nextStepNumber = (enrollment.current_step ?? 0) + 1

  // Fetch ALL active rows for this step number — an A/B sequence has one per variant — and pick the
  // one matching the enrollment's variant. Non-A/B sequences have a single row (returned as-is), so
  // behaviour is unchanged. (Was .maybeSingle(), which would error the moment a 2nd variant existed.)
  const { data: stepRows, error: stepErr } = await supabase
    .from("campaign_sequence_steps")
    .select("*")
    .eq("sequence_id", enrollment.sequence_id)
    .eq("step_number", nextStepNumber)
    .eq("is_active", true)

  if (stepErr) {
    return { status: "error", reason: `Step fetch error: ${stepErr.message}` }
  }
  const { pickStepVariant } = await import("./ab-variant")
  const step = pickStepVariant(stepRows as any[], enrollment.ab_variant)

  if (!step) {
    const { error: enrollDoneErr } = await supabase
      .from("sequence_enrollments")
      .update({ status: "completed", completed_at: new Date().toISOString(), next_step_at: null })
      .eq("id", enrollmentId)
    if (enrollDoneErr) console.error(`[step-executor] enrollment NOT marked completed (the worker may revisit it): ${enrollDoneErr.message}`)

    await processKernelEvent({
      event: KernelEvent.ISA_MAX_TOUCHES_REACHED,
      brokerageId,
      entityType: "contact",
      entityId: contactId ?? enrollmentId,
      suppressEnrollment: true,
    }).catch(() => {})

    return { status: "completed" }
  }

  // ── Step 2b: CONVERSION FINALITY ───────────────────────────────────────────
  //
  // A lead-keyed enrollment whose lead has CONVERTED must stop sending. The
  // conversion path already terminates enrollments
  // (lib/contact-promotion/lead-deactivator.ts), and it does so for a stated
  // reason: a paused enrollment that resumes later "would bypass the new
  // contact's preferences/consent". This is the same ruling enforced at
  // EXECUTION time, for the rows that predate it or slipped past it — the
  // executor's lead branch (email / direct mail, Step 6 below) had NO conversion
  // check at all, so a converted lead's welcome drip kept mailing.
  //
  // TERMINATE rather than re-target: switching a live sequence's recipient from
  // the lead to the contact mid-run is exactly the consent bypass the deactivator
  // refuses. The contact's own sequences are enrolled by the contact lane. The
  // skip is LEDGERED (blocked_reason) so a stopped sequence can say why.
  // Runs AFTER the step is resolved so the skip row carries a real step_id.
  if (enrollment.lead_id && !contactId) {
    const { assertLeadNotConverted } = await import("@/lib/contact-promotion/conversion-finality")
    const verdict = await assertLeadNotConverted(supabase, enrollment.lead_id, { brokerageId })
    if (!verdict.allowed) {
      await logAndSkip(supabase, {
        enrollmentId, enrollment, step, contactId: verdict.contactId,
        reason: `conversion finality: ${verdict.reason}`,
      })
      const { error: closeErr } = await supabase
        .from("sequence_enrollments")
        .update({ status: "completed", completed_at: new Date().toISOString(), next_step_at: null })
        .eq("id", enrollmentId)
      if (closeErr) {
        console.error("[executeSequenceStep] conversion-finality enrollment close refused:", closeErr.message)
      }
      return { status: "completed", reason: verdict.reason }
    }
  }

  // ── Step 3: Sequence creator user id ──────────────────────────────────────
  const { data: seqRow } = await supabase
    .from("campaign_sequences")
    .select("created_by, trigger_event")
    .eq("id", enrollment.sequence_id)
    .single()
  const userId = seqRow?.created_by ?? brokerageId
  const seqTriggerEvent: string | null = seqRow?.trigger_event ?? null

  // ── Lead-only channel restriction (TCPA / business rule) ──────────────────
  // An enrollment without a contactId targets an unconsented LEAD. Per the canonical business
  // process, AI ISA may only reach an unconsented lead via email or direct mail — SMS / phone /
  // voice are blocked until the lead is converted to a contact (which carries its own captured
  // TCPA consent). Closes the latent bypass where the compliance + TCPA gates below short-circuit
  // when contactId is null.
  // Wave 91 (lane 91B): the ONE lead-stage predicate (lib/ai-isa/lead-channel-policy.ts) replaces
  // the local `!== "email" && !== "direct_mail"` pair — same roster the chooser and the send doors use.
  const { channelRefusalForRecipient } = await import("@/lib/ai-isa/lead-channel-policy")
  if (!contactId && channelRefusalForRecipient({ contactId: null, leadId: enrollment.lead_id ?? "lead" }, step.channel)) {
    await logAndSkip(supabase, {
      enrollmentId, enrollment, step, contactId: null,
      reason: `lead-only enrollment: channel '${step.channel}' restricted to email/direct_mail`,
    })
    return await advanceEnrollment(supabase, enrollment, step, "skipped")
  }

  // ── Step 4: Compliance gate ────────────────────────────────────────────────
  // A showing step writes to the LISTING AGENT, not to this contact, so the buyer's do-not-call / unsubscribe do not stop it
  // (F7). The listing agent's own suppressions are judged at dispatch, on their address.
  const toContact = step.channel !== "schedule_showing"
  if (contactId && toContact) {
    const gateResult = await checkSequenceAuthority(
      contactId,
      step.channel,
      { brokerageId, userId },
      supabase
    )

    if (!gateResult.allowed) {
      // TENANT: `sequence_enrollments.brokerage_id`, read at step 1 — the record
      // this execution is filed against. `runChannelOrderLearning`
      // (lib/campaign-sequences/channel-order-runner.ts:23) reads this ledger
      // `.eq("brokerage_id", brokerageId)` with a `brokerages.id` handed to it by
      // the weekly learning cron, and the enrollment's brokerage IS that id.
      // Unstamped, every authority-blocked step was excluded from the channel
      // learner's window — so the learner ranked channels over the sends that
      // happened and never over the ones the compliance gate stopped.
      const { error: blockedLedgerError } = await supabase.from("sequence_step_executions").insert({
        enrollment_id: enrollmentId,
        brokerage_id: brokerageId,
        sequence_id: enrollment.sequence_id,
        step_id: step.id,
        contact_id: contactId,
        channel: step.channel,
        status: "authority_blocked",
        blocked_reason: gateResult.reason ?? "Authority gate blocked",
        sent_at: null,
      })
      if (blockedLedgerError) {
        console.error("[executeSequenceStep] authority_blocked ledger write refused:", blockedLedgerError.message)
      }

      await processKernelEvent({
        event: KernelEvent.AUTHORITY_BLOCKED,
        brokerageId,
        entityType: "contact",
        entityId: contactId,
        suppressEnrollment: true,
      }).catch(() => {})

      return { status: "authority_blocked", reason: gateResult.reason }
    }
  }

  // ── Step 5: Channel-level gates ────────────────────────────────────────────

  // TCPA consent for SMS/voice_drop/ai_call
  if (TCPA_CHANNELS.has(step.channel) && contactId) {
    const { data: contactRow } = await supabase
      .from("contacts")
      .select("tcpa_consent, dnc_status, phone")
      .eq("id", contactId)
      .single()
    // Wave 159 (159E1, G159-14 follow-up — addendum §J): the flag alone authorizes nothing. A sequence step is a campaign, so
    // it needs the evidence-backed answer the ONE TCPA gate enforces (a consent record covering marketing for this number);
    // a voice drop or an AI call is an artificial voice. Fails closed (an unreadable record → no evidence → skipped).
    const evidenced = await (await import("@/lib/kernel/compliance/require-contact-consent")).phoneConsentEvidenced(supabase as any, {
      brokerageId, contactId, channel: step.channel === "sms" ? "sms" : "voice", promotional: true,
      artificialVoice: step.channel !== "sms", phone: (contactRow as { phone?: string | null } | null)?.phone ?? null,
    })

    if (!contactRow?.tcpa_consent || !evidenced || contactRow?.dnc_status) {
      await logAndSkip(supabase, { enrollmentId, enrollment, step, contactId, reason: "SMS/voice: No TCPA consent or DNC" })
      return await advanceEnrollment(supabase, enrollment, step, "skipped")
    }
  }

  // Feature flag gate
  const featureKey = FEATURE_FLAGGED_CHANNELS[step.channel]
  if (featureKey) {
    const { data: flag } = await supabase
      .from("feature_flags")
      .select("enabled, superadmin_only")
      .eq("feature_key", featureKey)
      .maybeSingle()

    if (!flag?.enabled || flag?.superadmin_only) {
      await logAndSkip(supabase, { enrollmentId, enrollment, step, contactId, reason: `Feature flag locked: ${featureKey}` })
      return await advanceEnrollment(supabase, enrollment, step, "skipped")
    }
  }

  // ── Step 5b: First-touch coordination — the baton hand-off with AI ISA speed-to-lead ──
  // The welcome drip's first hello and the AI ISA speed-to-lead engine both greet a brand-new
  // contact. They share ONE ledger (contacts.first_touched_at / first_touch_channel) so the
  // contact never receives two same-channel hellos within minutes. Scoped to the welcome arc
  // only (CONTACT_CAPTURED-triggered, first step, outreach channel) — every other sequence's
  // day-0 step is left to send normally.
  let claimFirstTouch = false
  const isFirstStep = (enrollment.current_step ?? 0) === 0
  if (contactId && isFirstStep && FIRST_TOUCH_OUTREACH_CHANNELS.has(step.channel)) {
    const { data: ftRow } = await supabase
      .from("contacts")
      .select("first_touched_at, first_touch_channel")
      .eq("id", contactId)
      .single()

    const decision = decideFirstTouch({
      isFirstStep,
      sequenceTriggerEvent: seqTriggerEvent,
      stepChannel:          step.channel,
      firstTouchedAt:       ftRow?.first_touched_at ?? null,
      firstTouchChannel:    ftRow?.first_touch_channel ?? null,
      enrolledAt:           (enrollment as { enrolled_at?: string | null }).enrolled_at ?? null,
    })

    // OWNER RULING 16 (wave 145, lane 145Z — lane 145E Outside-lane 3): the FIRST hello is the arbiter's decision. Inside
    // its window the welcome step WAITS (current_step unchanged, re-asked after one sweep) — never advanced, never sent.
    if (decision === "defer_to_arbiter") {
      const retryAt = new Date(Date.now() + FIRST_TOUCH_DEFER_MINUTES * 60_000).toISOString()
      const { data: deferred, error: deferErr } = await supabase.from("sequence_enrollments")
        .update({ next_step_at: retryAt }).eq("id", enrollmentId).eq("brokerage_id", brokerageId).select("id")
      if (deferErr || (deferred ?? []).length === 0) {
        // The wait could not be recorded — fail closed for THIS tick (no send that could double the arbiter's hello);
        // the cron re-picks the still-due step next tick.
        console.error(`[step-executor] first-touch deferral NOT saved for enrollment ${enrollmentId}: ${deferErr?.message ?? "matched no row"}`)
      }
      return { status: "skipped", reason: `first touch deferred to the arbiter's speed-to-lead (ruling 16) — re-asked at ${retryAt}` }
    }

    if (decision === "skip_duplicate") {
      await logAndSkip(supabase, {
        enrollmentId, enrollment, step, contactId,
        reason: `coordinated: AI ISA speed-to-lead already made the first '${step.channel}' touch (first_touched_at ${ftRow?.first_touched_at})`,
      })
      // Surface the hand-off on the inter-manager bus → Command Center "managers talking".
      void publishManagerSignal({
        brokerageId,
        fromManager: "campaign_orchestrator",
        toManager:   "ai_isa",
        signalType:  "first_touch_deferred",
        message:     `Welcome drip deferred its first ${step.channel} touch — you already greeted this contact.`,
        entityType:  "contact",
        entityId:    contactId,
        contactId,
        payload:     { channel: step.channel, sequenceId: enrollment.sequence_id },
      }, supabase).catch(() => {})

      return await advanceEnrollment(supabase, enrollment, step, "skipped")
    }

    // No first touch on record → this welcome step IS the first touch; claim it after sending.
    if (decision === "send_and_claim") claimFirstTouch = true
  }

  // ── Step 5c: THE ARBITER OWNS THE TIMING (wave 149, lane 149C — owner ruling 7, contract C29) ──
  // "Nothing fixed in communications." The step's authored delay (delay_days / delay_hours) is the sequence AUTHOR'S
  // PROPOSAL of when this touch could go — it is no longer the decision. When a later step falls due, the arbiter decides from
  // the person's evidence whether now is right or the touch waits a bounded time (followup_policy.arbiter.maxDeferDays bounds
  // it; once spent, no wait is offered). The first step is the speed-to-lead / welcome baton above (ruling 16) and is not
  // re-asked. An outage / refusal / spent budget / the arbiter switched off keeps the author's timing (the step sends).
  // Every hard gate (authority, TCPA, de-confliction, suppression, quiet hours) still decides at dispatch.
  if (!isFirstStep) {
    const subject = contactId ? { type: "contact" as const, id: contactId } : enrollment.lead_id ? { type: "lead" as const, id: enrollment.lead_id as string } : null
    if (subject) {
      const { arbitratePlannedTouch } = await import("@/lib/ai-isa/followup-arbiter")
      // WAVE 153 (lane 153R — owner B11, census row sequences): the enrolled person's persona is READ at the step (contacts.
      // contact_persona / leads.persona, tenant-pinned) and handed to the arbiter — it was always `persona: null`. A refused read
      // stays null and is logged; it is never a guessed persona. (The step's copy is persona-rendered by render-step.ts.)
      const { readRecipientPersona } = await import("@/lib/marketing/them-first-draft-brief")
      const subjectPersona = await readRecipientPersona(supabase, { brokerageId, subject })
      if (subjectPersona.readError) console.error(`[step-executor] persona not read for enrollment ${enrollmentId} (the arbiter decides without it): ${subjectPersona.readError}`)
      const arb = await arbitratePlannedTouch(supabase, {
        brokerageId, planner: "sequence_step", subject, now: new Date(),
        options: [{ id: "send_now", kind: "communication", channels: [], why: [`step ${nextStepNumber} of the tenant's sequence (${step.channel}) is due on its author's spacing (${step.delay_days ?? 0}d ${step.delay_hours ?? 0}h after the previous step)`] }],
        planned: "send_now",
        moment: { key: "sequence_step_due", intent: `A ${step.channel} step the tenant wrote is due for this person — decide whether now is right, or hold it a bounded time.` },
        relationship: { type: subject.type, persona: subjectPersona.persona, hasAssignedAgent: false },
        // WAVE 151 (151E, 150Z row 38): the channel this step would ride — the arbiter halts the sequence ONCE when no lawful
        // channel is left for this person (every channel opted out / refused), instead of each later step refusing at dispatch.
        requiredChannels: toContact ? [step.channel] : [],
        blindSpots: ["the person's recent touches across other senders are not read here — the de-confliction gate at dispatch decides frequency"],
      })
      if (arb.halt) {
        const { data: ended, error: endErr } = await supabase.from("sequence_enrollments")
          .update({ status: arb.halt.suggestedEnrollmentStatus, completed_at: new Date().toISOString() })
          .eq("id", enrollmentId).eq("brokerage_id", brokerageId).in("status", ["active", "paused"]).select("id")
        if (endErr || (ended ?? []).length === 0) {
          console.error(`[step-executor] enrollment ${enrollmentId} NOT ended after a no-lawful-channel halt: ${endErr?.message ?? "matched no row"}`)
        }
        return { status: "skipped", reason: `no lawful channel is left for this sequence: ${arb.decision.rationale}`.slice(0, 500) }
      }
      if (arb.decision.kind === "wait" && arb.decision.waitHours !== null) {
        const retryAt = new Date(Date.now() + arb.decision.waitHours * 3_600_000).toISOString()
        const { data: held, error: holdErr } = await supabase.from("sequence_enrollments")
          .update({ next_step_at: retryAt }).eq("id", enrollmentId).eq("brokerage_id", brokerageId).select("id")
        if (holdErr || (held ?? []).length === 0) {
          // The hold could not be saved — fail closed for THIS tick (never send against the arbiter's wait); the cron re-picks it.
          console.error(`[step-executor] arbiter hold NOT saved for enrollment ${enrollmentId}: ${holdErr?.message ?? "matched no row"}`)
        }
        return { status: "skipped", reason: `the arbiter held this step until ${retryAt}: ${arb.decision.rationale}`.slice(0, 500) }
      }
    }
  }

  // ── Step 6: Load recipient (contact OR lead) + agent ───────────────────────
  let contact: Record<string, any> | null = null
  let agentUserId: string | null = null
  let agentId: string | null = null
  const recipientEntity: "contact" | "lead" = contactId ? "contact" : "lead"

  if (contactId) {
    const { data } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, email, phone, mailing_address, city, state, zip_code, agent_id")
      .eq("id", contactId)
      .single()
    contact = data

    if (data?.agent_id) {
      agentId = data.agent_id
      const { data: a } = await supabase
        .from("agents").select("user_id").eq("id", data.agent_id).maybeSingle()
      agentUserId = a?.user_id ?? null
    }
  } else if (enrollment.lead_id) {
    // LEAD enrollment — the executor used to never load the recipient, so a lead's email/direct-mail
    // step silently failed ("No email on contact"). Load the lead into the contact-shaped slot (its
    // mailing_* fields map onto the address fields the adapters read).
    const { data } = await supabase
      .from("leads")
      .select("id, first_name, last_name, email, phone, mailing_address, mailing_city, mailing_state, mailing_zip, agent_id")
      .eq("id", enrollment.lead_id)
      .maybeSingle()
    if (data) {
      contact = {
        id: data.id, first_name: data.first_name, last_name: data.last_name,
        email: data.email, phone: data.phone,
        mailing_address: data.mailing_address, city: data.mailing_city, state: data.mailing_state, zip_code: data.mailing_zip,
        agent_id: data.agent_id,
      }
      if (data.agent_id) {
        agentId = data.agent_id
        const { data: a } = await supabase.from("agents").select("user_id").eq("id", data.agent_id).maybeSingle()
        agentUserId = a?.user_id ?? null
      }
    }
  }

  // ── Step 7: Build variable context + resolve template strings ──────────────
  const varCtx = buildVariableContext({
    contact: contact ?? undefined,
    enrollment: {
      id: enrollmentId,
      sequence_id: enrollment.sequence_id,
      brokerage_id: brokerageId,
    },
    stepOutputs: previousOutputs,
  })

  // Pre-resolve commonly used fields from the step that may contain {{variables}}
  const resolvedVars: Record<string, string> = {}
  const templateFields = [
    "subject", "body", "image_prompt", "social_caption_prompt",
    "qr_target_url_pattern", "listing_page_slug", "voice_drop_script",
    "video_script", "task_title", "task_notes_prompt", "ad_audience_prompt",
    "showing_notes", "tour_start_address",
  ]
  for (const field of templateFields) {
    const raw = step[field]
    if (typeof raw === "string" && raw.includes("{{")) {
      resolvedVars[field] = resolveVariables(raw, varCtx)
    }
  }

  // ── Step 8: Build StepContext and dispatch via registry ────────────────────
  const stepStartedAt = new Date().toISOString()
  const stepCtx: StepContext = {
    enrollmentId,
    step,
    contact: contact as any,
    entity: recipientEntity,
    // Wave 101 (101B): the enrollment's experiment arm rides the send's ledger row (sequenceStepLedger).
    abVariant: (enrollment.ab_variant as string | null) ?? null,
    brokerageId,
    agentUserId,
    agentId,
    resolvedVars,
    previousOutputs,
    supabase,
  }

  // ONE LEDGER (m302). This used to open a second, parallel "running" row in
  // workflow_step_runs — a duplicate of sequence_step_executions written from
  // the adjacent line, best-effort so its failures were discarded, and inserted
  // HERE, after the compliance gate, so every authority-blocked or channel-
  // restricted step was invisible to it. It is dropped; the timing and output
  // it carried now ride the one ledger that is written on every path.
  const dispatchResult: StepResult = await registry.dispatch(step.channel, stepCtx)

  // ── Step 8a: CRASH MID-SEND (wave 153, lane 153S — owner B10) ─────────────────────────────────────────────────────────
  // A step is keyed `enrollment:<id>:step:<id>` on the action ledger. When an earlier run of THIS step died mid-send, the
  // ledger declines the re-run ("outcome unknown" / "already in flight") instead of sending twice — that is neither a send
  // nor a failure, so the step is NOT advanced and NOT recorded failed (which dropped the touch). It waits, current_step
  // unchanged, while send recovery (lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends) reconciles it: the
  // provider took it → the next run replays success and advances once; it never did → recovery re-sends with the same key;
  // unprovable → a visible exception, and after the bounded re-checks the step advances as skipped, saying why.
  if (dispatchResult.status !== "sent" && dispatchResult.providerKey === "action_ledger_gate") {
    const { isOutcomePendingRecovery } = await import("@/lib/outcomes/send-intent-scope")
    if (isOutcomePendingRecovery({ success: false, providerKey: dispatchResult.providerKey, error: dispatchResult.error })) {
      const stepKey = `step_${nextStepNumber}`
      const waits = (previousOutputs.__recovery_waits as Record<string, number> | undefined) ?? {}
      const decision = decideDeferral(waits[stepKey] ?? 0)
      if (decision.action === "reschedule") {
        const { data: held, error: holdErr } = await supabase.from("sequence_enrollments").update({
          next_step_at: decision.nextStepAt,
          step_outputs: { ...previousOutputs, __recovery_waits: { ...waits, [stepKey]: decision.attempt } },
        }).eq("id", enrollmentId).eq("brokerage_id", brokerageId).select("id")
        if (holdErr || !Array.isArray(held) || held.length !== 1) console.error(`[step-executor] outcome-unknown hold NOT saved for ${enrollmentId}: ${holdErr?.message ?? "matched no row"}`)
        return { status: "skipped", reason: `outcome unknown for this step's earlier attempt — waiting for send recovery (re-check ${decision.attempt}/${MAX_DEFERS})` }
      }
      const { error: giveUpErr } = await supabase.from("sequence_step_executions").insert({
        enrollment_id: enrollmentId, brokerage_id: brokerageId, sequence_id: enrollment.sequence_id, step_id: step.id,
        contact_id: contactId, channel: step.channel, status: "skipped",
        blocked_reason: `outcome unknown after ${MAX_DEFERS} re-checks — held as a send-recovery exception, never re-sent blindly: ${dispatchResult.error ?? ""}`.trim(),
        sent_at: null, provider_key: dispatchResult.providerKey ?? null,
        started_at: stepStartedAt, finished_at: new Date().toISOString(), duration_ms: Date.now() - startedAt,
      })
      if (giveUpErr) console.error("[executeSequenceStep] outcome-unknown ledger write refused:", giveUpErr.message)
      return await advanceEnrollment(supabase, enrollment, step, "skipped")
    }
  }

  const now = new Date().toISOString()
  const durationMs = Date.now() - startedAt
  const executionStatus = dispatchResult.status === "sent" ? "sent" : "failed"

  // ── Step 8b: De-confliction deferral — RESCHEDULE the step, never DROP the touch ──
  // The frequency cap (dispatch.ts deconflictGate) returns providerKey 'deconflict_gate' when one
  // more touch would over-message the contact. Treating that as a failure would advance the
  // enrollment and lose the message; instead retry the SAME step after a backoff so the contact
  // still gets it once the over-touch window clears (bounded by MAX_DEFERS so it can't stall).
  if (isDeconflictDeferral(dispatchResult.providerKey, dispatchResult.status)) {
    const stepKey = `step_${nextStepNumber}`
    const defers  = (previousOutputs.__defers as Record<string, number> | undefined) ?? {}
    const decision = decideDeferral(defers[stepKey] ?? 0)

    // Same tenant, same source: the enrollment this deferral belongs to.
    const { error: deferralLedgerError } = await supabase.from("sequence_step_executions").insert({
      enrollment_id: enrollmentId, brokerage_id: brokerageId, sequence_id: enrollment.sequence_id, step_id: step.id,
      contact_id: contactId, channel: step.channel, status: "skipped",
      blocked_reason: `over-touch deferral (attempt ${decision.attempt}/${MAX_DEFERS}): ${dispatchResult.error ?? ""}`.trim(),
      sent_at: null,
      provider_key: dispatchResult.providerKey ?? null,
      started_at: stepStartedAt, finished_at: now, duration_ms: durationMs,
    })
    if (deferralLedgerError) {
      console.error("[executeSequenceStep] deferral ledger write refused:", deferralLedgerError.message)
    }

    if (decision.action === "reschedule") {
      // Retry the SAME step (current_step unchanged) after the backoff — touch preserved.
      const { error: rescheduleErr } = await supabase.from("sequence_enrollments").update({
        next_step_at: decision.nextStepAt,
        step_outputs: { ...previousOutputs, __defers: { ...defers, [stepKey]: decision.attempt } },
      }).eq("id", enrollmentId)
      if (rescheduleErr) console.error(`[step-executor] over-touch reschedule NOT saved: ${rescheduleErr.message}`)
      return { status: "skipped", reason: `over-touch: rescheduled (attempt ${decision.attempt}/${MAX_DEFERS})` }
    }
    // Cap exhausted — advance so a perpetually-capped contact never stalls the cadence forever.
    // ── THE DROPPED-TOUCH DISPUTE (round 41, sequence_touch_cadence — deliberative):
    // this is the exact moment a sequence touch is actually LOST — the other lanes
    // consumed the contact's attention window MAX_DEFERS times over. Instead of the
    // give-up rule deciding silently, the Orchestrator raises the cadence question
    // INTO the AI ISA's domain for the governed argument (pause the sequence for
    // this contact vs the ISA's cadence had the window for good reason). Best-effort
    // + deduped per enrollment over the bus ledger; the advance is never blocked.
    if (contactId) {
      try {
        const { raiseReferralDeduped } = await import("@/lib/managers/cross-referral")
        await raiseReferralDeduped({
          brokerageId,
          fromManager: "campaign_orchestrator",
          toManager: "ai_isa",
          collabDomain: "sequence_touch_cadence",
          entityType: "contact",
          entityId: contactId,
          ask: `The over-touch cap blocked step ${nextStepNumber} (${step.channel}) for this contact ${MAX_DEFERS} times and the sequence advanced past it — the touch was dropped. Argue the cadence: pause this contact's sequence lane, or the other lane's touches had the window for good reason and the step is well lost.`,
          payload: { enrollment_id: enrollmentId, step_number: nextStepNumber, channel: step.channel },
          dedupe: { dropped_touch_enrollment: enrollmentId },
        }, supabase)
      } catch (err) {
        console.error("[executeSequenceStep] dropped-touch referral failed (non-blocking):", err)
      }
    }
    return await advanceEnrollment(supabase, enrollment, step, "skipped")
  }

  // ── Step 9: Write step output to enrollment.step_outputs ───────────────────
  if (dispatchResult.output && step.output_variable_name) {
    const stepKey = `step_${nextStepNumber}` // "step_1", "step_2"
    const namedKey = step.output_variable_name  // e.g. "hero_image"

    const updatedOutputs = {
      ...previousOutputs,
      [stepKey]:  dispatchResult.output,
      [namedKey]: dispatchResult.output,
    }

    void sentinelWrite(supabase, supabase.from("sequence_enrollments")
        .update({ step_outputs: updatedOutputs })
        .eq("id", enrollmentId), { table: "sequence_enrollments", flow: "sequence_enrollments_write", reason: "step output carry-forward for later steps' templates; the step itself already ran" })
  }

  // ── Step 10: the per-step ledger (ONE row, every path — m302) ──────────────
  // Carries what the dropped workflow_step_runs duplicate used to hold: the
  // step's output under its variable name, the provider that actually carried
  // it, and the dispatch timing. Awaited — but awaiting is not observing:
  // supabase-js RESOLVES a refused insert, so until this was destructured a
  // refusal was swallowed exactly as the duplicate's `.catch(() => {})` was.
  //
  // THIS is the row `runChannelOrderLearning` counts (`status = 'sent'`, plus
  // `replied_at`). Unstamped it fell outside that reader's
  // `.eq("brokerage_id", …)`, so the channel-order advisory was computed over an
  // empty window for every brokerage and could only ever recommend nothing.
  //
  // ── TWO COLUMNS, TWO DIFFERENT FACTS (CLAUDE.md §6) ────────────────────────
  // `blocked_reason` is why THE OS REFUSED to send — a gate ruled, the provider
  // was never called, no money was spent, nothing reached the contact.
  // `error_message` is why THE PROVIDER refused — we did call out, and it came
  // back rejected. They are not two spellings of one idea and the receipts
  // reader knows it: lib/intelligence/decision-receipts.ts:80 renders
  // blocked_reason for a blocked/skipped step and line 82 prefers error_message
  // for a failed one. This insert put BOTH into blocked_reason, so
  // `error_message` had no writer at all and every provider failure in the
  // agent's decision trail read as a policy block — "email failed: Outbound
  // blocked", which is the one sentence that is never true of a failure.
  // Routed by the gate vocabulary dispatch itself returns as providerKey.
  const GATE_PROVIDER_KEYS = new Set(["compliance_gate", "deconflict_gate", "autonomy_gate"])
  const refusedByGate = GATE_PROVIDER_KEYS.has(dispatchResult.providerKey ?? "")
  const failureReason = dispatchResult.error ?? null

  const { error: stepLedgerError } = await supabase.from("sequence_step_executions").insert({
    enrollment_id: enrollmentId,
    brokerage_id: brokerageId,
    sequence_id: enrollment.sequence_id,
    step_id: step.id,
    contact_id: contactId,
    channel: step.channel,
    status: executionStatus,
    provider_message_id: dispatchResult.messageId ?? null,
    sent_at: dispatchResult.status === "sent" ? now : null,
    blocked_reason: refusedByGate ? failureReason : null,
    error_message: refusedByGate ? null : failureReason,
    step_output: dispatchResult.output ?? null,
    output_variable_name: step.output_variable_name ?? null,
    provider_key: dispatchResult.providerKey ?? null,
    started_at: stepStartedAt,
    finished_at: now,
    duration_ms: durationMs,
  })
  if (stepLedgerError) {
    console.error("[executeSequenceStep] step ledger write refused:", stepLedgerError.message)
  }

  // ── Step 12: isa_outreach_log + message_provider_logs ─────────────────────
  let isaOutreachLogId: string | null = null
  let finalLeadId: string | null = enrollment.lead_id ?? null
  if (!finalLeadId && contactId) {
    const { data: leadRow } = await supabase
      .from("leads").select("id").eq("contact_id", contactId).eq("brokerage_id", brokerageId).maybeSingle()
    finalLeadId = leadRow?.id ?? null
  }

  if (finalLeadId) {
    const { data: outreachRow, error: outreachLogErr } = await supabase.from("isa_outreach_log").insert({
      lead_id: finalLeadId,
      brokerage_id: brokerageId,
      channel: step.channel,
      status: executionStatus,
      sent_at: dispatchResult.status === "sent" ? now : null,
      compliance_passed: true,
    }).select("id").single()
    if (outreachLogErr) console.error(`[step-executor] ISA outreach log row NOT written: ${outreachLogErr.message}`)
    isaOutreachLogId = outreachRow?.id ?? null
  }

  void sentinelWrite(supabase, supabase.from("message_provider_logs").insert({
    brokerage_id: brokerageId,
    channel: step.channel,
    provider_key: dispatchResult.providerKey,
    direction: "outbound",
    provider_message_id: dispatchResult.messageId ?? null,
    provider_status: dispatchResult.status === "sent" ? "sent" : "failed",
    error_message: dispatchResult.error ?? null,
    outreach_log_id: isaOutreachLogId,
    // message_provider_logs timestamp column is sent_at (defaults now()) — no created_at.
  }), { table: "message_provider_logs", flow: "sequence_provider_log", reason: "provider log of a step already dispatched" })

  // ── Step 13: Kernel events ─────────────────────────────────────────────────
  if (dispatchResult.status === "sent") {
    await processKernelEvent({
      event: KernelEvent.ISA_OUTREACH_SENT,
      brokerageId,
      entityType: "contact",
      entityId: contactId ?? enrollmentId,
      suppressEnrollment: true,
    })
  }

  // ── Step 13b: Claim the first-touch ledger so speed-to-lead stands down ────
  // The welcome drip beat (or replaced) the AI ISA speed-to-lead engine to the first hello.
  // Stamp the SAME shared ledger speed-to-lead reads; the `.is(null)` guard is idempotent and
  // race-safe — if the ISA stamped between our read and now, we never clobber its channel.
  // ONE SPELLING OF THE CLAIM (wave 146, lane 146Z on lane 146C's Outside-lane 3): this used to be its own
  // `.update({ first_touched_at, first_touch_channel }).is("first_touched_at", null)` — a second spelling of the claim with
  // no brokerage pin and no row count. It is now the shared ledger's claimFirstTouch
  // (lib/campaign-sequences/first-touch-coordination.ts) — the same conditional write the conversion welcome and
  // speed-to-lead make, tenant-pinned and COUNTED; the stand-down signal is sent only when THIS send made the claim.
  // A lost claim only means speed-to-lead does not stand down, never an unconsented send (dispatch re-gates every touch).
  const firstTouch = dispatchResult.status === "sent" && claimFirstTouch && contactId
    ? await claimFirstTouchLedger(supabase as never, "contacts", { id: contactId, brokerageId, at: new Date(now), channel: step.channel })
    : null
  if (firstTouch && !firstTouch.ok && firstTouch.error) console.error(`[step-executor] ${firstTouch.error} (contact ${contactId})`)
  if (firstTouch?.ok && contactId) {
    void publishManagerSignal({
      brokerageId,
      fromManager: "campaign_orchestrator",
      toManager:   "ai_isa",
      signalType:  "first_touch_claimed",
      message:     `Welcome drip made the first ${step.channel} touch — you can stand down for this contact.`,
      entityType:  "contact",
      entityId:    contactId,
      contactId,
      payload:     { channel: step.channel, sequenceId: enrollment.sequence_id },
    }, supabase).catch(() => {})
  }

  // ── Step 13c: Shared touch ledger — record the send where de-confliction, attribution,
  // and team-query read it (System A now feeds the SAME ledger System B used). Best-effort. ──
  if (dispatchResult.status === "sent" && contactId) {
    await recordSequenceTouchpoint(supabase, {
      brokerageId,
      sequenceId:   enrollment.sequence_id,
      contactId,
      enrollmentId,
      stepId:       step.id,
      stepChannel:  step.channel,
      sentAt:       now,
      aiIntent:     (step as any).ai_intent ?? null,
    })
  }

  // ── Step 14: Advance enrollment ────────────────────────────────────────────
  return await advanceEnrollment(supabase, enrollment, step, executionStatus)
}

// ─── Helper: log and skip ─────────────────────────────────────────────────────

async function logAndSkip(
  supabase: ReturnType<typeof createServiceClient>,
  opts: { enrollmentId: string; enrollment: any; step: any; contactId: string | null; reason: string }
) {
  // The tenant comes off the enrollment record this helper is already handed —
  // the same `sequence_enrollments.brokerage_id` its three sibling writers use.
  // Never the caller's, never guessed: an execution belongs to the enrollment it
  // executes, and that is the id the channel-order learner compares.
  const { error: skipLedgerError } = await supabase.from("sequence_step_executions").insert({
    enrollment_id: opts.enrollmentId,
    brokerage_id: opts.enrollment.brokerage_id,
    sequence_id: opts.enrollment.sequence_id,
    step_id: opts.step.id,
    contact_id: opts.contactId,
    channel: opts.step.channel,
    status: "skipped",
    blocked_reason: opts.reason,
    sent_at: null,
  })
  if (skipLedgerError) {
    console.error("[executeSequenceStep] skip ledger write refused:", skipLedgerError.message)
  }
}

// ─── Helper: advance enrollment ───────────────────────────────────────────────

/**
 * `currentStep` WAS ACCEPTED HERE AND READ BY NOTHING until 2026-08-24, and it is
 * the only thing that knows WHICH step this advance is advancing PAST.
 *
 * Two defects lived in that gap:
 *
 *  1. THE NEXT STEP WAS DERIVED FROM THE ENROLLMENT ROW ALONE — `current_step + 2`
 *     — while the step actually executed was handed in. When those two disagree
 *     (a step re-run, a hand-edited enrollment, a sequence whose step numbers are
 *     not contiguous) the schedule silently skipped or repeated a step and nothing
 *     said so. The executed step's own `step_number` is now the anchor, and a
 *     disagreement is REPORTED rather than absorbed.
 *
 *  2. THE ADVANCE WAS UNCONDITIONAL. `.eq("id", enrollment.id)` with no guard on
 *     the step it was moving off means two concurrent executors both write
 *     `current_step + 1` from the same stale read and the enrollment jumps a step —
 *     and both then fire the completion event. The UPDATE is now conditional on the
 *     enrollment still sitting where this execution left it, and it `.select()`s so
 *     the caller can COUNT what matched: an UPDATE that matches NOTHING resolves
 *     with `error === null`, byte-identical to one that worked (CLAUDE.md §3).
 */
async function advanceEnrollment(
  supabase: ReturnType<typeof createServiceClient>,
  enrollment: Record<string, any>,
  currentStep: Record<string, any>,
  executionStatus: string
): Promise<ExecuteResult> {
  const enrolledAt: number = enrollment.current_step ?? 0
  const executedStepNumber: number =
    typeof currentStep?.step_number === "number" ? currentStep.step_number : enrolledAt + 1

  if (executedStepNumber !== enrolledAt + 1) {
    console.warn(
      `[advanceEnrollment] enrollment ${enrollment.id} sits at current_step=${enrolledAt} ` +
      `but the step just executed is step_number=${executedStepNumber}; scheduling from the executed step`,
    )
  }

  const nextStepNumber = executedStepNumber + 1

  const { data: followingStep } = await supabase
    .from("campaign_sequence_steps")
    .select("delay_days, delay_hours")
    .eq("sequence_id", enrollment.sequence_id)
    .eq("step_number", nextStepNumber)
    .eq("is_active", true)
    .maybeSingle()

  let nextStepAt: string | null = null
  if (followingStep) {
    const ms =
      (followingStep.delay_days ?? 0) * 24 * 60 * 60 * 1000 +
      (followingStep.delay_hours ?? 0) * 60 * 60 * 1000
    nextStepAt = new Date(Date.now() + Math.max(ms, 0)).toISOString()
  }

  const isComplete = !followingStep

  const { data: advancedRows, error: advanceError } = await supabase
    .from("sequence_enrollments")
    .update({
      current_step: executedStepNumber,
      next_step_at: nextStepAt,
      ...(isComplete ? { status: "completed", completed_at: new Date().toISOString() } : {}),
    })
    .eq("id", enrollment.id)
    // The guard: only advance an enrollment that is still where this execution
    // found it. A concurrent executor that already advanced it matches ZERO rows.
    .eq("current_step", enrolledAt)
    .select("id")

  if (advanceError) {
    console.error("[advanceEnrollment] advance refused:", advanceError.message)
    return { status: executionStatus as ExecuteResult["status"] }
  }
  if (!advancedRows || advancedRows.length === 0) {
    // Not an error: someone else moved it. Do NOT fire the completion event twice.
    console.warn(
      `[advanceEnrollment] enrollment ${enrollment.id} was already advanced past step ${enrolledAt} — not advancing again`,
    )
    return { status: executionStatus as ExecuteResult["status"] }
  }

  if (isComplete) {
    await processKernelEvent({
      event: KernelEvent.ISA_MAX_TOUCHES_REACHED,
      brokerageId: enrollment.brokerage_id,
      entityType: "contact",
      entityId: enrollment.contact_id ?? enrollment.id,
      suppressEnrollment: true,
    }).catch(() => {})
  }

  return { status: executionStatus as ExecuteResult["status"] }
}
