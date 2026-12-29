import { LEAD_NOT_REJECTED_FILTER } from "@/app/types/lead-management"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from '@/lib/supabase/service'
import { KernelEvent } from '@/lib/kernel/events'
import { processKernelEvent } from '@/lib/kernel/notification-engine'
import { logISAOutreach } from '@/lib/ai-isa/isa-outreach-logger'
import { initiateAIISAContactEngagement } from '@/app/actions/ai-isa/initiate-contact-engagement'
import { ghostQuietVerdict, ghostReengagementStopReason, ghostReengagementPhase, shouldSendGhostOutreach, cadenceProfileFor } from '@/lib/ai-isa/reengagement-policy'
import { loadFollowupPolicy } from '@/lib/ai-isa/followup-policy'
import { resolvePolicyRef } from '@/lib/kernel/tenant-policy'
import { arbitrateCadence, countArbiterWaits, recordArbitration } from '@/lib/ai-isa/followup-arbiter'
import { buildPersonalizationFacts, buildDeterministicCopy } from '@/lib/ai-isa/personalize-outreach'
import { adaptiveReengagementHook, cohortFromEnrichment, reengagementAngleForAttempt, REENGAGEMENT_ANGLES, asReengagementAngle } from '@/lib/ai-isa/adaptive-reengagement'
import { conversionVerdictForRow, excludeConvertedLeads } from '@/lib/contact-promotion/conversion-finality'

// ─── detectGhostLeads ─────────────────────────────────────────────────────────

export async function detectGhostLeads(
  brokerageId: string,
  thresholdDays: number,
): Promise<string[]> {
  const supabase = createServiceClient()

  const cutoff = new Date(
    Date.now() - thresholdDays * 24 * 60 * 60 * 1000,
  ).toISOString()

  // CONVERSION FINALITY: a converted lead is never a ghost. `is_active` was
  // carrying this by accident and carrying it wrong — lib/kernel/crm.ts's
  // converter left it TRUE — and the stale-lead processor was actively writing
  // `lifecycle_state='isa_qualifying'` back onto converted leads, which is the
  // exact predicate below. Both halves of that loop are closed; this is the end
  // that makes the sweep itself correct regardless.
  const { data, error } = await excludeConvertedLeads(
    supabase
      .from('leads')
      .select('id')
      .eq('brokerage_id', brokerageId)
      .eq('lifecycle_state', 'isa_qualifying')
      .eq('is_active', true)
      .or(LEAD_NOT_REJECTED_FILTER)
      .not('reengagement_status', 'in', '("completed","opted_out","handed_to_sphere")')
      .or(`last_activity_at.lt.${cutoff},and(last_activity_at.is.null,created_at.lt.${cutoff})`),
  )

  if (error) throw new Error(`detectGhostLeads query failed: ${error.message}`)

  return (data ?? []).map((r) => r.id as string)
}

// ─── runGhostReengagement ─────────────────────────────────────────────────────

export async function runGhostReengagement(
  brokerageId: string,
  thresholdDays: number,
): Promise<{
  processed: number
  sent: number
  paused: number
  stopped: number
  skipped: number
}> {
  const supabase = createServiceClient()
  const today = new Date()

  const ghostIds = await detectGhostLeads(brokerageId, thresholdDays)

  // WAVE 143 (143E): the TENANT's follow-up policy (cadence envelope + arbiter settings), read once per sweep, and the
  // sweep's decision budget (policy.arbiter.maxDecisionsPerRun model verdicts; the rest keep the deterministic cadence).
  const followup = await loadFollowupPolicy(supabase, brokerageId)
  const followupPolicyRef = await resolvePolicyRef(supabase, brokerageId, 'followup_policy')
  const arbiterBudget = { remaining: followup.policy.arbiter.maxDecisionsPerRun }

  let sent = 0
  let paused = 0
  let stopped = 0
  let skipped = 0

  for (const leadId of ghostIds) {
    try {
      // ── Load lead with joined contact ─────────────────────────────────────
      const { data: lead, error: leadError } = await supabase
        .from('leads')
        .select('*, contacts(isa_reengage_allowed)')
        .eq('id', leadId)
        .single()

      if (leadError || !lead) {
        console.error(`[ghost-reengagement] Could not load lead ${leadId}:`, leadError?.message)
        continue
      }

      // SECOND GATE, on the row this loop already read (`select('*')` carries
      // contact_id). The batch predicate above and this row check answer the
      // same question from two directions, so a lead that converted between the
      // sweep and this iteration is still refused. Reported, not silently
      // skipped.
      const finality = conversionVerdictForRow(lead as { id?: string; contact_id?: string | null }, leadId)
      if (!finality.allowed) {
        console.log(`[ghost-reengagement] skipped lead ${leadId}: ${finality.reason}`)
        skipped++
        continue
      }

      // WAVE 153 (lane 153P): A RECENT INBOUND IS NOT A GHOST. The sweep selected on last_activity_at; an inbound on the
      // conversation history inside the threshold means they are waiting on US — no re-engagement touch (pure verdict:
      // ghostQuietVerdict, lib/ai-isa/reengagement-policy.ts). Unreadable history = skipped this run, never read as silence.
      {
        const { data: lastIn, error: lastInErr } = await supabase
          .from('lead_conversation_history')
          .select('occurred_at')
          .eq('brokerage_id', brokerageId)
          .eq('lead_id', leadId)
          .eq('direction', 'inbound')
          .order('occurred_at', { ascending: false })
          .limit(1)
        const quiet = ghostQuietVerdict({
          lastInboundAt: ((lastIn ?? [])[0] as { occurred_at?: string | null } | undefined)?.occurred_at ?? null,
          historyReadable: !lastInErr,
          thresholdDays,
          now: today,
        })
        if (!quiet.ghost) {
          console.log(`[ghost-reengagement] skipped lead ${leadId}: not a ghost (${quiet.reason}: ${quiet.detail})`)
          skipped++
          continue
        }
      }

      // ── STOP CHECKS — pure policy (reply count resolved first so the single
      //    decision sees the real replyReceived + the attempt count) ──────────
      const contactRow = Array.isArray(lead.contacts)
        ? lead.contacts[0]
        : lead.contacts

      const { count: replyCount, error: replyCountErr } = await supabase
        .from('lifecycle_events')
        .select('id', { count: 'exact', head: true })
        .eq('entity_id', leadId)
        .eq('entity_type', 'lead')
        .eq('event_type', KernelEvent.ISA_REPLY_RECEIVED)

      // THE ISA OUTCOME 'no_response' (wave 91 lane 91A) — a lead the detector swept (idle past
      // the threshold, unconverted) with no reply on record is exactly the radar's "stalled".
      // Stamped through the ONE writer; a REFUSED reply count stamps nothing (unknown ≠ silent).
      // The same refused count used to read as "no reply" and let the ladder send to someone who
      // may have answered — fail closed: skip this lead this run, reported.
      if (replyCountErr) {
        console.error(`[ghost-reengagement] reply count refused for lead ${leadId} — skipped this run, no_response NOT stamped: ${replyCountErr.message}`)
        skipped++
        continue
      }
      if ((replyCount ?? 0) === 0) {
        const { stampQualificationOutcome } = await import('@/lib/ai-isa/qualification-outcome-stamp')
        const stamped = await stampQualificationOutcome(supabase, { brokerageId, leadId, result: 'no_response' })
        if (!stamped.ok) {
          console.error(`[ghost-reengagement] no_response NOT stamped for lead ${leadId}: ${stamped.error}`)
          // Lane 92A: surfaced where refusals are shown (self_heal_events → the repair digest /
          // Exception Center), not only logged — the radar's "stalled" tile counts this stamp.
          const { recordBestEffortLoss } = await import('@/lib/kernel/write-sentinel')
          await recordBestEffortLoss(supabase, { table: 'ai_isa_qualifications', flow: 'isa_outcome_stamp', brokerageId,
            reason: "the ghost sweep continues; the ISA radar's stalled count misses this lead until the qualification row is re-stamped" }, stamped.error)
        }
      }

      const stopReason = ghostReengagementStopReason({
        lifecycle_state: lead.lifecycle_state,
        is_active: lead.is_active,
        reengagement_status: lead.reengagement_status,
        contactReengageAllowed: contactRow?.isa_reengage_allowed ?? null,
        replyReceived: (replyCount ?? 0) > 0,
        outreachAttempts: lead.reengagement_attempt_count ?? 0,
      })

      // HANDED TO SPHERE — after a year+ of quarterly seasonal touches with no reply, the
      // ISA does NOT abandon the relationship: it HANDS the long-tail to the Sphere of
      // Influence manager (the lifetime-nurture owner) and rests its own automated loop.
      // The lead stays alive as a sphere relationship — managers working together, no
      // dead-end. Marked terminal for the ISA so the detector stops re-picking it.
      if (stopReason === 'handed_to_sphere') {
        const { error: sphereStampErr } = await supabase.from('leads').update({ reengagement_status: 'handed_to_sphere' }).eq('id', leadId)
        if (sphereStampErr) console.error(`[ghost-reengagement] lead NOT marked handed_to_sphere (the detector may re-pick it): ${sphereStampErr.message}`)
        const { publishManagerSignal } = await import('@/lib/kernel/manager-signals')
        await publishManagerSignal({
          brokerageId,
          fromManager: 'ai_isa',
          toManager: 'sphere_of_influence',
          signalType: 'long_horizon_nurture_handoff',
          message: `${lead.first_name || 'A lead'} went a year+ without replying — handing the long-tail to lifetime sphere nurture (no reply ≠ no future).`,
          entityType: 'lead',
          entityId: leadId,
          contactId: lead.contact_id ?? null,
          payload: { attempts: lead.reengagement_attempt_count ?? 0, first_name: lead.first_name ?? null },
        }, supabase)
        stopped++
        continue
      }

      if (stopReason) {
        const { error: completedStampErr } = await supabase
          .from('leads')
          .update({ reengagement_status: 'completed' })
          .eq('id', leadId)
        if (completedStampErr) console.error(`[ghost-reengagement] lead NOT marked completed (the detector may re-pick it): ${completedStampErr.message}`)
        // REENGAGEMENT_COMPLETED — a live notification_rules trigger_event with
        // no emitter: REENGAGEMENT_STARTED below fires when the loop begins, but
        // nothing told the reactor when it stopped. Real moment: right here,
        // tenant/contact from the row already loaded this iteration. void/catch
        // so a fan-out hiccup never blocks the sweep.
        const { emitKernelEvent } = await import('@/lib/kernel/emit')
        void emitKernelEvent({
          event:       KernelEvent.REENGAGEMENT_COMPLETED,
          brokerageId,
          entityType:  'lead',
          entityId:    leadId,
          contactId:   lead.contact_id ?? undefined,
          source:      'cron',
          metadata:    { reason: stopReason, attempts: lead.reengagement_attempt_count ?? 0 },
        }).catch((err) => console.error(`[ghost-reengagement] REENGAGEMENT_COMPLETED emit failed for ${leadId}:`, err))
        stopped++
        continue
      }

      // ── ACTIVE → SEASONAL TRANSITION ──────────────────────────────────────
      // At the active-cadence ceiling the loop does NOT give up — it downshifts to the
      // quarterly seasonal nurture. We escalate ONCE to a human (FYI: "auto-nurture
      // continues; consider a personal call") and flag the lead long_horizon so the
      // escalation never re-fires. The seasonal cadence keeps the lead alive for a year+.
      const attempts = lead.reengagement_attempt_count ?? 0
      const phaseInfo = ghostReengagementPhase(attempts)
      if (phaseInfo.escalateOnEntry && lead.reengagement_status !== 'long_horizon') {
        const { error: longHorizonErr } = await supabase.from('leads').update({ reengagement_status: 'long_horizon' }).eq('id', leadId)
        if (longHorizonErr) console.error(`[ghost-reengagement] lead NOT moved to long_horizon: ${longHorizonErr.message}`)
        // WAVE 149 (C29): the FYI is the ARBITER's call (decideGhostEscalation — the planner proposes it, the FYI is the fallback).
        const { decideGhostEscalation, escalateExhaustedGhostLead } = await import('@/lib/ai-isa/ghost-escalation')
        const lastActivityIso = lead.last_activity_at as string | null
        const esc = await decideGhostEscalation(supabase, {
          leadId, brokerageId, attempts, now: today,
          leadTemperature: (lead.lead_temperature as string | null) ?? null,
          leadScore: typeof lead.lead_score === 'number' ? lead.lead_score : null,
          hoursSinceLastActivity: lastActivityIso ? Math.max(0, Math.round((today.getTime() - new Date(lastActivityIso).getTime()) / 3_600_000)) : null,
        })
        if (esc.escalate) {
          await escalateExhaustedGhostLead(supabase, {
            leadId,
            brokerageId,
            attempts,
            firstName: lead.first_name ?? null,
          })
        }
      }

      // ── PAUSE CHECK: under_contract ───────────────────────────────────────
      if (lead.contact_id) {
        const { count: ucCount } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('contact_id', lead.contact_id)
          .eq('status', 'under_contract')

        if ((ucCount ?? 0) > 0) {
          await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
            brokerage_id: brokerageId,
            entity_type: 'lead',
            entity_id: leadId,
            event_type: KernelEvent.ISA_OUTREACH_PAUSED,
            metadata: { reason: 'under_contract' },
            created_at: new Date().toISOString(),
          }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
          await processKernelEvent({
            event: KernelEvent.ISA_OUTREACH_PAUSED,
            brokerageId,
            entityType: 'lead',
            entityId: leadId,
          })
          paused++
          continue
        }
      }

      // ── CADENCE CHECK ─────────────────────────────────────────────────────
      const { data: firstLog } = await supabase
        .from('isa_outreach_log')
        .select('sent_at')
        .eq('lead_id', leadId)
        .order('sent_at', { ascending: true })
        .limit(1)
        .single()

      const { data: lastLog } = await supabase
        .from('isa_outreach_log')
        .select('sent_at')
        .eq('lead_id', leadId)
        .order('sent_at', { ascending: false })
        .limit(1)
        .single()

      // PERSONA/AGE/URGENCY-TUNED WHEN — the manager spaces the next follow-up to THIS human:
      // tighter for a soon-to-act buyer, wider for a long-horizon relationship; younger cohorts
      // tolerate more frequent light touches, older convert on fewer/spaced. Frequency only.
      const cadenceProfile = cadenceProfileFor({
        cohort: cohortFromEnrichment(lead.enrichment_profile as { age?: number | null; age_range?: string | null } | null),
        timeline: lead.timeline ?? null,
      })

      // CADENCE — pure policy: Phase 1 (≤14d from first outreach) Mon/Wed/Fri only;
      // Phase 2 (>14d) every 30 days, Phase 3 quarterly — the long-haul spacing scaled by the
      // persona/age/urgency profile. Single source of truth, exhaustively tested.
      const cadence = shouldSendGhostOutreach({
        firstSentAt: firstLog?.sent_at ?? null,
        lastSentAt: lastLog?.sent_at ?? null,
        now: today,
        attempts, // ≥ ceiling → Phase 3 quarterly seasonal nurture (long-horizon)
        profile: cadenceProfile,
        policy: followup.policy.reengagement, // the TENANT's envelope (wave 143) — the platform defaults when never set
      })
      const inPhase1 = cadence.phase === 1
      const daysSinceStart = cadence.daysSinceStart

      // ── THE ARBITER (wave 143, lane 143E; WAVE 149 lane 149C, owner ruling 7 / C29) — the spacing above is the PLANNER'S
      //    GUIDANCE, not a gate: arbitrateCadence decides from the evidence whether now is right (a due touch may wait; a lead
      //    who was active since our last touch may be answered before the guidance's day), HOW to open (the adaptive angles,
      //    adaptive-reengagement.ts) and whether the touch is the newsletter downshift (next-best-touch.ts). It never goes
      //    inside the fatigue floor, never widens a lead's channels (email + mail only) and stops deferring after
      //    policy.arbiter.maxDeferDays. Its rationale is a ledger row; a model outage / refusal / spent budget leaves the
      //    guidance's verdict exactly as it was (send when due, hold when not). ──
      let chosenAngle: ReturnType<typeof asReengagementAngle> = null
      let newsletterChosen = false
      let arbiterRationale: string | null = null
      {
        // next-best-touch's PROPOSAL for the seasonal phase (never ordered by age group — owner ruling 18, wave 145): the one
        // neutral default order, rotated off email. It is offered to the arbiter as an option; its verdict is the fallback.
        let newsletterProposal: { suggested: boolean; reason: string } | null = null
        if (cadence.phase === 3 && lead.email && lead.email_verified === true && lead.email_opt_out !== true) {
          const { permittedLeadChannels, decideNextChannel } = await import('@/lib/ai-isa/next-best-touch')
          const nba = decideNextChannel({ permitted: permittedLeadChannels({ emailUsable: true, mailingVerified: false }), lastChannel: 'email' })
          newsletterProposal = { suggested: nba.channel === 'newsletter', reason: nba.reason }
        }
        const nowMs = today.getTime()
        const hoursSince = (iso: string | null | undefined) => (iso ? Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 3_600_000)) : null)
        const deferred = await countArbiterWaits(supabase, { brokerageId, subject: { type: 'lead', id: leadId }, now: today, policy: followup.policy })
        const arb = await arbitrateCadence({
          brokerageId,
          policy: followup.policy,
          cadence: { shouldSend: cadence.shouldSend, phase: cadence.phase, daysSinceStart: cadence.daysSinceStart, reason: cadence.reason },
          facts: {
            leadTemperature: (lead.lead_temperature as string | null) ?? null,
            leadScore: typeof lead.lead_score === 'number' ? lead.lead_score : null,
            timeline: (lead.timeline as string | null) ?? null,
            attempts,
            hoursSinceLastOutreach: hoursSince(lastLog?.sent_at),
            hoursSinceLastActivity: hoursSince(lead.last_activity_at as string | null),
            // An unreadable ledger offers no wait at all (the deterministic send stands).
            daysDeferred: deferred ?? followup.policy.arbiter.maxDeferDays,
            source: (lead.source as string | null) ?? null,
            preferences: [],
          },
          budget: arbiterBudget,
          proposals: {
            angles: { suggested: reengagementAngleForAttempt(attempts + 1), offered: REENGAGEMENT_ANGLES },
            newsletter: newsletterProposal,
          },
        })
        if (arb.decision) {
          const rec = await recordArbitration(supabase, { brokerageId, subject: { type: 'lead', id: leadId }, decision: arb.decision, now: today, policyRef: followupPolicyRef, systemSource: 'ghost_reengagement' })
          if (!rec.recorded && rec.error) console.warn(`[ghost-reengagement] arbitration not ledgered for lead ${leadId}: ${rec.error}`)
        }
        if (!arb.sendNow) {
          skipped++
          continue
        }
        chosenAngle = asReengagementAngle(arb.angle)
        newsletterChosen = arb.newsletter === true
        arbiterRationale = arb.decision?.rationale ?? null
      }

      // ── SEND ──────────────────────────────────────────────────────────────

      // If this lead has been converted to a contact AND is assigned to an agent,
      // route re-engagement to the contact-level engine instead of the lead engine.
      // This ensures consent-aware, contact-scoped nurture on converted records.
      if (lead.contact_id && lead.agent_id) {
        // Lane 86E: this runs inside a cron (no session) — it PRESENTS the internal secret.
        const contactResult = await initiateAIISAContactEngagement(lead.contact_id, undefined, { internalSecret: process.env.CRON_SECRET })
        if (contactResult.success) {
          sent++
        } else {
          skipped++
        }
        continue
      }

      // ── LEAD NEXT-BEST-CHANNEL DOWNSHIFT — leads run the SAME engine as contacts over their
      //    permitted set (no TCPA → email/direct_mail/newsletter only). In the long-horizon
      //    SEASONAL phase (a year+ cold), the manager STOPS pestering with 1:1 emails and HANDS
      //    the relationship to the passive newsletter (Campaign Orchestrator owns it) so value
      //    keeps flowing for whenever they're ready. Phase 1/2 stay on 1:1 email (still warming).
      //    WAVE 149 (C29): the downshift is the ARBITER's choice (newsletterChosen) — next-best-touch proposed it above.
      if (cadence.phase === 3 && lead.email && lead.email_verified === true && lead.email_opt_out !== true) {
        if (newsletterChosen) {
          const { publishManagerSignal } = await import('@/lib/kernel/manager-signals')
          await publishManagerSignal({
            brokerageId,
            fromManager: 'ai_isa',
            toManager: 'campaign_orchestrator',
            signalType: 'newsletter_touch_handoff',
            message: `${lead.first_name || 'A long-horizon lead'} is a year+ cold — downshifting their next touch to the newsletter (stop pestering with 1:1s, keep value flowing).`,
            entityType: 'lead',
            entityId: leadId,
            contactId: lead.contact_id ?? null,
            payload: { audience: 'lead', lead_id: leadId, channel_reason: arbiterRationale ?? 'the arbiter chose the newsletter downshift' },
          }, supabase)
          const { error: attemptCountErr } = await supabase.from('leads').update({
            reengagement_attempt_count: (lead.reengagement_attempt_count ?? 0) + 1,
            last_activity_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }).eq('id', leadId)
          if (attemptCountErr) console.error(`[ghost-reengagement] attempt counter NOT advanced (cadence may repeat): ${attemptCountErr.message}`)
          sent++
          continue
        }
      }

      // Mark reengagement active on first send — but NEVER downgrade a long_horizon
      // (seasonal) lead back to 'active' (it has graduated past the aggressive cadence).
      if (lead.reengagement_status !== 'active' && lead.reengagement_status !== 'long_horizon') {
        const { error: activeStampErr } = await supabase
          .from('leads')
          .update({ reengagement_status: 'active' })
          .eq('id', leadId)
        if (activeStampErr) console.error(`[ghost-reengagement] lead NOT marked active: ${activeStampErr.message}`)

        await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
          brokerage_id: brokerageId,
          entity_type: 'lead',
          entity_id: leadId,
          event_type: KernelEvent.REENGAGEMENT_STARTED,
          metadata: { phase: cadence.phase },
          created_at: new Date().toISOString(),
        }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
        await processKernelEvent({
          event: KernelEvent.REENGAGEMENT_STARTED,
          brokerageId,
          entityType: 'lead',
          entityId: leadId,
        })
      }

      // Increment attempt counter
      const newCount = (lead.reengagement_attempt_count ?? 0) + 1
      const { error: attemptCountErr } = await supabase
        .from('leads')
        .update({
          reengagement_attempt_count: newCount,
          last_activity_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', leadId)
      if (attemptCountErr) console.error(`[ghost-reengagement] attempt counter NOT advanced (cadence may repeat): ${attemptCountErr.message}`)

      // Micro-personalized subject + body from enrichment_profile (never hardcoded)
      const reengageFacts = buildPersonalizationFacts({
        first_name:        lead.first_name,
        city:              lead.city,
        motivation_type:   lead.motivation_type,
        property_interest: lead.property_interest,
        budget_min:        lead.budget_min,
        budget_max:        lead.budget_max,
        timeline:          lead.timeline,
        enrichment_profile: lead.enrichment_profile as any ?? null,
        occupation:        lead.occupation,
        household_income:  lead.household_income,
        home_owner_status: lead.home_owner_status,
        life_events:       lead.life_events as any ?? null,
        marital_status:    lead.marital_status,
      })
      const reengageCopy = buildDeterministicCopy(reengageFacts, 'email', lead.first_name ?? undefined)

      // ADAPTIVE, THEM-FIRST ANGLE — vary the opening by attempt (life-context →
      // market → expertise → soft-close) AND tone it to the lead's generational cohort
      // (from enrichment age), so a non-responder gets a FRESH, age-appropriate reason
      // to reply instead of the same note repeated. Style/angle only — Fair-Housing safe.
      const adaptive = adaptiveReengagementHook({
        attempt: newCount,
        enrichment: lead.enrichment_profile as { age?: number | null; age_range?: string | null } | null,
        // WAVE 149 (C29): the arbiter's chosen opening (the attempt's angle was only its suggestion).
        angle: chosenAngle,
      })
      const reengageBody = `${adaptive.hook}\n\n${reengageCopy.body}`

      // Log outreach via isa-outreach-logger
      await logISAOutreach({
        brokerageId,
        entity: { entityType: 'lead', leadId },
        channel: 'email',
        subject: reengageCopy.subject ?? `Checking in, ${lead.first_name ?? 'there'}`,
        bodySnippet: reengageBody.substring(0, 200),
        compliancePassed: true,
      })

      // Emit lifecycle event
      await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
        brokerage_id: brokerageId,
        entity_type: 'lead',
        entity_id: leadId,
        event_type: KernelEvent.GHOST_LEAD_DETECTED,
        metadata: {
          phase: inPhase1 ? 1 : 2,
          attempt: newCount,
          daysSinceStart,
          angle: adaptive.angle,
          cohort: adaptive.cohort,
          cadence_multiplier: cadenceProfile.spacingMultiplier,
          cadence_reason: cadenceProfile.reason,
        },
        created_at: new Date().toISOString(),
      }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
      await processKernelEvent({
        event: KernelEvent.GHOST_LEAD_DETECTED,
        brokerageId,
        entityType: 'lead',
        entityId: leadId,
      })

      sent++
    } catch (err) {
      // Log to automation_errors — never abort the loop
      const supabaseErr = createServiceClient()
      // automation_errors canonical shape: workflow_name (NOT NULL) + error_message
      // + lead_id; no entity_id/entity_type/error_type/message columns.
      await sentinelWrite(supabaseErr, supabaseErr
        .from('automation_errors')
        .insert({
          brokerage_id: brokerageId,
          lead_id: leadId,
          workflow_name: 'ghost_reengagement',
          error_message: err instanceof Error ? err.message : String(err),
          severity: 'medium',
          status: 'open',
          created_at: new Date().toISOString(),
        }), { table: 'automation_errors', flow: 'ghost_reengagement_error_log', brokerageId, reason: 'error log must never abort the loop' })
    }
  }

  return {
    processed: ghostIds.length,
    sent,
    paused,
    stopped,
    skipped,
  }
}
