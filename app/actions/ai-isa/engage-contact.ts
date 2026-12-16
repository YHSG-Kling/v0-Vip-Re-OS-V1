'use server'

/**
 * app/actions/ai-isa/engage-contact.ts
 *
 * AI ISA contact-side engagement engine.
 *
 * Invoked when:
 *   - A contact is detected as stale / ghosted by the stale-contact-detector cron
 *   - An agent manually enables AI ISA on a contact record
 *   - A brokerage automation rule triggers re-engagement
 *
 * Distinct from initiate-engagement.ts (lead-side) because:
 *   - Contact is the canonical relationship record
 *   - Full channel matrix applies (all channels permitted with correct consent)
 *   - All history writes go to contact-facing tables only
 *   - Protected lifecycle states (representation, active_transaction, closing) block engagement
 *   - Outcomes drive future automation suppression / resume logic
 */

import { createServiceClient } from '@/lib/supabase/service'
import { sentinelWrite } from '@/lib/kernel/write-sentinel'
import { resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { collectError } from '@/lib/errors/collect-error'
// Imported from the defining modules, not the barrel (wave 143): the barrel re-exports siblings this action never calls, and every app entry that reaches this action compiled them — test:proxy-graph-budget counts the server graph.
import { generatePersonalizedEmail } from '@/lib/ai-isa/email-generator'
import { embedVideoInEmail } from '@/lib/ai-isa/video-generator'
import { shouldTriggerDirectMail, triggerDirectMailCampaign } from '@/lib/ai-isa/direct-mail-trigger'
import {
  logISAOutreach,
  checkMaxTouches,
  checkUnderContractPause,
} from '@/lib/ai-isa/isa-outreach-logger'
// PURE CUT (wave 145, lane 145Z — test:proxy-graph-budget): the direct module, not the lib/kernel barrel (same export).
import { evaluateOutbound } from '@/lib/kernel/compliance'
import { dispatchEmail, dispatchSms, autonomyHoldFor } from '@/lib/providers/dispatch'
import { loadBrandVoicePrompt, type BrandVoicePromptResult } from '@/lib/ai-isa/brand-voice-prompt'
import { emitLifecycleEvent } from '@/lib/kernel/helpers'
import { buildPersonalizationFacts, personalizeOutreach } from '@/lib/ai-isa/personalize-outreach'
import { isLifetimeCustomerType } from '@/lib/contact-types'
import { resolveContactChannel } from '@/lib/ai-isa/contact-channel-policy'
import type { MessageType, Persona } from '@/lib/kernel/types'
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { VIDEO_FINISHED_STATUSES } from "@/lib/video/video-status"

// ── Lifecycle states where AI ISA MUST NOT engage ──────────────────────────
const BLOCKED_LIFECYCLE_STATES = new Set([
  'representation',
  'active_transaction',
  'closing',
  'closed',
  'do_not_contact',
])

// ── Channels that require explicit TCPA consent (voicedrop is regulated as a call) ──
const CONSENT_REQUIRED_CHANNELS = new Set(['phone', 'sms', 'voicedrop'])

export type ISAEngagementReason =
  | 'stale'
  | 'ghosted'
  | 'agent_enabled'
  | 'brokerage_rule'
  | 'reactivation'
  | 'speed_to_lead'

export interface EngageContactParams {
  contactId: string
  brokerageId: string
  /** Why engagement is being triggered */
  reason: ISAEngagementReason
  /** Override channel — must still pass consent check */
  forceChannel?: string
  /** User who initiated (for audit trail) */
  actorId?: string
  /** Wave 105C: the mission this touch serves (else the contact's active mission is looked up). */
  missionId?: string
}

export interface EngageContactResult {
  success: boolean
  channel?: string
  reason?: string
  error?: string
}

/** Not exported (a "use server" export is an endpoint): network-invoked → session tenant must match.
 *
 *  WAVE 159 (lane 159F3, R2C-09 — PROVEN, not a hypothesis). The old test treated "no `next-action` header" as a trusted direct
 *  call. Next 16 runs a server action WITHOUT that header too: a multipart/form-data POST is a no-JS ("MPA") action, and
 *  node_modules/next/dist/server/app-render/action-handler.js decodes it with decodeAction(formData), whose bound arguments
 *  ($ACTION_REF_ / $ACTION_n:) the caller writes — so a forged form named any brokerageId and was trusted. The decision now derives
 *  from the SESSION first: whenever a session exists, the claimed tenant must be the session's (requireCallerTenant), whatever the
 *  headers say. Only a call with NO session may keep its brokerageId, and only when nothing marks it network-invoked (neither the
 *  `next-action` header nor a multipart body) — the stale-contact cron, a webhook, initiateAIISAContactEngagement's gated path.
 *  No request scope at all (headers() throws) is a direct server-side call. Every other refusal fails closed (§4). */
async function refuseForeignNetworkTenant(brokerageId: string): Promise<string | null> {
  let requestHeaders: Headers | null = null
  try {
    const { headers } = await import('next/headers')
    requestHeaders = (await headers()) as unknown as Headers
  } catch {
    return null // no request scope → a direct server-side call
  }
  const contentType: string = (requestHeaders.get('content-type') ?? '').toLowerCase()
  const networkInvoked: boolean = Boolean(requestHeaders.get('next-action')) || contentType.startsWith('multipart/form-data')
  const { requireCallerTenant } = await import('@/lib/auth/require-caller')
  const caller = await requireCallerTenant(brokerageId)
  if (caller.ok) return null
  if (caller.reason === 'unauthenticated' && !networkInvoked) return null // no session, not an action POST → trusted server-side
  return caller.error
}

export async function engageContact(
  params: EngageContactParams,
): Promise<EngageContactResult> {
  const { contactId, brokerageId, reason, forceChannel, actorId } = params
  // Tenant from the SESSION (CLAUDE.md §4): this is a "use server" export, so it is reachable as a
  // network endpoint. With a session, the brokerageId must be the session's; with no session it is
  // kept only for a call nothing marks network-invoked (see refuseForeignNetworkTenant). Fail closed.
  const tenantRefusal = await refuseForeignNetworkTenant(brokerageId)
  if (tenantRefusal) return { success: false, reason: tenantRefusal }

  // THE TENANT'S AI ISA SWITCH (wave 159 resume, lane 159A0b — owner ruling OC-15, GATES G159-04: "off means no new outbound by
  // AI ISA"; owner canary 59). The lead-side first touch (initiate-engagement.ts) and the planned lead touches already obey it;
  // this contact-side engine — the stale-contact cron, speed-to-lead's contact path, the follow-up arbiter, an agent turning the
  // ISA on for a contact — did not, so a tenant that switched its AI ISA OFF still had contacts re-engaged by it. THE ONE
  // DOOR the lead side reads (lib/ai-isa/resolve-isa-settings.ts readAiIsaSwitch, lane 159T), at the brokerage tier. OFF
  // refuses before any contact read, model, compliance or provider call; an unreadable policy refuses too (CLAUDE.md §4 —
  // "nobody checked" is not "on").
  {
    const { readAiIsaSwitch } = await import('@/lib/ai-isa/resolve-isa-settings')
    const isaSwitch = await readAiIsaSwitch({ brokerageId })
    if (!isaSwitch.on) return { success: false, reason: `stop:${isaSwitch.code}`, error: isaSwitch.reason }
  }
  const supabase = createServiceClient()

  try {
    // ── 0. SHARED WORKING CONTEXT (wave 105, lane 105C) — when a mission is in play for this
    //    contact, ONE compile (lib/kernel/mission-context.ts) replaces three loads this function
    //    made: the contacts row read (now CONTACT_CONTEXT_COLUMNS, read once by the compiler), the
    //    NBA context load (4b) and the brand-voice load in dispatchContactChannel. The compiled
    //    section is appended to the copy prompts' brand block so the writer sees the mission.
    //    No mission (or a refused compile, logged) → the pre-105C loads below run unchanged. ──
    const humanInitiated = !!actorId || !!forceChannel
    const { missionInPlayFor, compileManagerContext } = await import('@/lib/kernel/mission-context')
    const missionId = await missionInPlayFor({ brokerageId, subject: { type: 'contact', id: contactId }, missionId: params.missionId ?? null, client: supabase })
    const compiledRes = missionId ? await compileManagerContext({ brokerageId, missionId, manager: 'ai_isa', tokenBudget: 1200, client: supabase }) : null
    if (compiledRes && !compiledRes.ok) console.error(`[engageContact] mission context not compiled for ${missionId} (${compiledRes.reason}) — running the per-call loads`)
    const compiled = compiledRes?.ok ? compiledRes : null
    const compiledVoice = compiled?.context.policy.data?.voice ?? null
    const preloadedVoice: BrandVoicePromptResult | null = compiled && compiledVoice
      ? { ...compiledVoice, systemBlock: `${compiledVoice.systemBlock}\n\n${compiled.section}` }
      : null

    // ── 1. Fetch contact — through the compiler when a mission is in play (the row is read ONCE
    //    there; see CONTACT_CONTEXT_COLUMNS), else the same tenant-pinned read as before. ──
    type ContactRow = Record<string, any> & { id: string }
    let contact: ContactRow | null = null
    if (compiled) {
      contact = (compiled.context.person.data?.row as ContactRow | undefined) ?? null
    } else {
      const { CONTACT_CONTEXT_COLUMNS } = await import('@/lib/kernel/mission-context')
      const { data, error: fetchError } = await supabase
        .from('contacts')
        .select(CONTACT_CONTEXT_COLUMNS)
        .eq('id', contactId)
        .eq('brokerage_id', brokerageId)
        .maybeSingle()
      contact = fetchError ? null : ((data as ContactRow | null) ?? null)
    }
    if (!contact) {
      return { success: false, reason: 'contact_not_found' }
    }
    // Wave 159 (159E1, G159-14 follow-up — addendum §J): every channel choice below reads the EVIDENCE-BACKED answer (the
    // decision the ONE TCPA gate enforces), never the tcpa_consent flag alone. Fails closed: no record → email.
    contact = { ...contact, phone_consent_evidence: await (await import('@/lib/kernel/compliance/require-contact-consent')).phoneConsentEvidenceFor(supabase as any, { brokerageId, contactId: (contact as any).id ?? contactId, phone: (contact as any).phone ?? null }) } as ContactRow

    // ── 2. Hard stops ─────────────────────────────────────────────────────
    if (contact.dnc_status) {
      return { success: false, reason: 'stop:dnc' }
    }
    if (contact.ai_outreach_paused) {
      return { success: false, reason: 'stop:paused' }
    }
    if (contact.isa_reengage_allowed === false) {
      return { success: false, reason: 'stop:reengage_blocked' }
    }

    // Check lifecycle state via related records
    const { data: activeTransaction } = await supabase
      .from('transactions')
      .select('id, status')
      .eq('contact_id', contactId)
      .in('status', [...TRANSACTION_STATUSES_OPEN])
      .limit(1)
      .maybeSingle()

    if (activeTransaction?.id) {
      return { success: false, reason: 'stop:active_transaction' }
    }

    // ── 3. Under-contract pause ────────────────────────────────────────────
    const paused = await checkUnderContractPause(brokerageId, contactId, 'contact', contactId)
    if (paused) {
      return { success: false, reason: 'paused:under_contract' }
    }

    // ── 4. Max touches ─────────────────────────────────────────────────────
    const canContinue = await checkMaxTouches(contactId, 'contact', brokerageId)
    if (!canContinue) {
      return { success: false, reason: 'stop:max_touches' }
    }

    // WAVE 144 (lane 144F): the arbiter's AI channel pick (below, 4c) reaches the dispatch in step 5 — before this the decision's
    // channel was recorded on the ledger and then ignored, and the dispatch fell back to the age-cohort table.
    let arbiterDecision: import('@/lib/ai-isa/followup-arbiter').ArbiterDecision | null = null

    // ── 4b. NEXT-BEST-ACTION (wave 100, lane 100B) — the SAME NBA the lead sweep runs
    //    (lib/ai-isa/lead-action-plan.ts planNextContactTouch — no second engine), fed the
    //    contact's dead ends (ISA outcomes, call dispositions, represented, postponed-until),
    //    decayed intent, current memory facts and reasons-not-to-act. It runs BEFORE the reel
    //    handoff and the portal note, because those are touches too. wait / do_nothing are
    //    actions: recorded on the action ledger with every reason, then nothing is sent. ──
    {
      const nbaNow = new Date()
      const { loadContactNbaContext, planNextContactTouch, decisionRecordFor, decisionInputSnapshot } = await import('@/lib/ai-isa/lead-action-plan')
      // 105C: an AUTONOMOUS run with a mission in play reads the compiler's opportunity slice (the
      // same loadContactNbaContext, run once there); a human-initiated run keeps its own load (its
      // agent-touch / appointment / callback fields are nulled for humans) but is handed the memory
      // the compiler already read.
      const nbaCtx = compiled && !humanInitiated
        ? (compiled.context.opportunity.data
            ? { ok: true as const, context: compiled.context.opportunity.data }
            : { ok: false as const, error: compiled.context.opportunity.refused ?? 'opportunity slice absent' })
        : await loadContactNbaContext(supabase, {
            brokerageId, contact, humanInitiated, now: nbaNow,
            ...(compiled ? { preloaded: { memory: compiled.context.memory.data } } : {}),
          })
      if (!nbaCtx.ok) {
        console.warn(`[engageContact] next-best-action inputs unreadable for ${contactId} — not touching: ${nbaCtx.error}`)
        return { success: false, reason: 'stop:nba_unreadable' }
      }
      const nbaPlan = planNextContactTouch({ now: nbaNow, context: nbaCtx.context })
      // Wave 101 (101B): + the compact input, so lib/kernel/decision-replay.ts can re-run the planner on it.
      // Wave 102 (102C): every verdict is a decision row — send_touch / convert too (decisionRecordFor);
      // the touch that follows is its chokepoint's own 'executed' row.
      const decisionRow = decisionRecordFor(nbaPlan, { brokerageId, contactId, now: nbaNow },
        decisionInputSnapshot({ subject: 'contact', now: nbaNow, context: nbaCtx.context }))
      {
        const { recordNonAction } = await import('@/lib/kernel/action-ledger')
        const rec = await recordNonAction(decisionRow, { client: supabase })
        if (!rec.recorded && rec.error) console.warn(`[engageContact] ${decisionRow.decision} not ledgered for ${contactId}: ${rec.error}`)
      }
      if (nbaPlan.action === 'wait' || nbaPlan.action === 'do_nothing') {
        return { success: false, reason: `nba:${nbaPlan.action}:${nbaPlan.reasonCode}` }
      }

      // ── 4c. NEXT BEST EXPERIENCE (wave 106, lane 106B) — the SAME NBA one rung up: now that
      //    the ISA MAY touch this person, WHAT serves them next? PERSON + OPPORTUNITY + BEHAVIOR +
      //    MEMORY + TRANSACTION STATE + EDUCATION STATE + FATIGUE + POLICY → one ranked experience
      //    (lib/ai-isa/lead-action-plan.ts planNextBestExperience — the deterministic candidate set and hard
      //    verdicts; wave 143: the AI arbiter chooses among the PERMITTED candidates, see below).
      //    `communication` is this path's own job and continues below (the sequence / this touch
      //    stays the delivery). Any other experience is ledgered (withActionLedger, detail.experience
      //    → roi-ledger byExperience), audited (NEXT_BEST_EXPERIENCE_CHOSEN) and HANDED to its
      //    executing manager through the 105A delegation seam (lazy; a refused delegation is
      //    reported, never pretended) — and this touch does NOT go out on top of it. A human-
      //    initiated run is the human's call: the plan is recorded, the touch proceeds. ──
      {
        const { loadNextBestExperienceInputs, planNextBestExperience } = await import('@/lib/ai-isa/lead-action-plan')
        // WAVE 143 (143E): the planner above names what is POSSIBLE (its hard verdicts stay deterministic); the arbiter
        // (lib/ai-isa/followup-arbiter.ts) picks what is BEST among the permitted options and, for a wait, for how long.
        // arbitrateAndRecordExperience records the pick (rationale, evidence, policy ref) on the same ledger row as before.
        const { arbitrateAndRecordExperience, CONTACT_ENGAGEMENT_DELIVERABLE } = await import('@/lib/ai-isa/followup-arbiter')
        const inputs = await loadNextBestExperienceInputs(supabase, {
          brokerageId, contact: contact as Parameters<typeof loadNextBestExperienceInputs>[1]['contact'], humanInitiated, now: nbaNow,
          preloaded: { nba: nbaCtx.context },
        })
        if (!inputs.ok) {
          console.warn(`[engageContact] next-best-experience inputs unreadable for ${contactId} — not touching: ${inputs.error}`)
          return { success: false, reason: 'stop:experience_unreadable' }
        }
        const planned = planNextBestExperience(inputs.input)
        const { plan, decision, recorded: rec } = await arbitrateAndRecordExperience(supabase, {
          brokerageId, contactId, input: inputs.input, plan: planned, now: nbaNow, humanInitiated, missionId: missionId ?? null, systemSource: 'engage_contact',
          // WAVE 144 (owner ruling 12): this path delivers email / SMS / direct mail / AI call / voice drop (dispatchContactChannel), so
          // every one of them is a real option. WAVE 145 (owner ruling 16): speed-to-lead is the ARBITER's decision under a
          // high-priority requirement — answer now (no wait offered); the arbiter chooses the channel or a person from the evidence.
          deliverable: CONTACT_ENGAGEMENT_DELIVERABLE,
          priority: reason === 'speed_to_lead' ? 'speed_to_lead' : null,
        })
        arbiterDecision = decision
        for (const w of rec.warnings) console.warn(`[engageContact] experience ${plan.chosen.kind}: ${w}`)
        // "Route to the agent" must produce something a person SEES: when the arbiter judged this needs a human (a decision the
        // planner did not already force), the agent gets a task — the ledger row alone is a record, not a bell.
        if (plan.chosen.kind === 'agent_intervention' && decision?.source === 'ai' && contact.agent_id) {
          const { routeToAgent } = await import('@/lib/ai-isa/followup-arbiter')
          const tasked = await routeToAgent(supabase, {
            brokerageId, contactId, agentId: contact.agent_id as string, now: nbaNow,
            title: `Follow up personally with ${contact.first_name ?? 'this contact'}`,
            description: `The AI follow-up judged this needs your personal touch. Why: ${decision.rationale}`,
          })
          if (!tasked) console.warn(`[engageContact] agent task for the arbiter's intervention was not written for ${contactId}`)
        }
        if (plan.chosen.kind !== 'communication' && !humanInitiated) {
          return { success: false, reason: `experience:${plan.chosen.kind}:${rec.execution.mode}` }
        }
      }

      // ── 4d. STRATEGY (wave 107, lane 107E) — the ISA SELECTS a plan instead of inventing one: the
      //    tenant's ACTIVE strategies the ISA participates in (lib/kernel/strategy-engine.ts selectStrategies —
      //    deterministic eligibility on this contact's facts, learned performance through the 107F seam). The
      //    top one becomes a MISSION with its managers + per-step delegations (activateStrategy — idempotent per
      //    contact + strategy, approval per authority). Only an AUTONOMOUS run with no mission already in play;
      //    a refusal is logged and this touch proceeds — the strategy never blocks the ISA's own step. ──
      if (!missionId && !humanInitiated) {
        try {
          const { selectStrategies, activateStrategy } = await import('@/lib/kernel/strategy-engine')
          const { factsFromContactRow } = await import('@/lib/kernel/strategy-library')
          const sel = await selectStrategies({ brokerageId, manager: 'ai_isa', facts: factsFromContactRow(contact, nbaNow) }, supabase)
          if (sel.readRefused) console.warn(`[engageContact] strategies unreadable for ${contactId}: ${sel.readRefused}`)
          const top = sel.ranked[0]
          if (top) {
            const act = await activateStrategy({ brokerageId, candidate: top, subject: { type: 'contact', id: contactId }, actor: { type: 'manager', id: 'ai_isa' } }, supabase)
            if (!act.ok) console.warn(`[engageContact] strategy ${top.definition.key} not activated for ${contactId}: ${act.reason}`)
          }
        } catch (e) {
          console.error(`[engageContact] strategy selection failed for ${contactId}:`, e instanceof Error ? e.message : e)
        }
      }
    }

    // ── MANAGERS DELEGATING — the ISA hands a TRULY SITUATIONAL reel to the Asset Manager
    //    (the video director), instead of making videos itself. The handler picks the reel
    //    KIND for the persona (buyer/seller/both/lifetime) + fronts it with the assigned
    //    agent's avatar/voice. Deduped per open signal (won't stack across touches); visible
    //    on the "managers talking" feed. Re-engagement reasons only (not speed-to-lead). ──
    if (reason === 'stale' || reason === 'ghosted' || reason === 'reactivation') {
      try {
        const { publishManagerSignal } = await import('@/lib/kernel/manager-signals')
        await publishManagerSignal({
          brokerageId, fromManager: 'ai_isa', toManager: 'asset_manager',
          signalType: 'contact_reel_handoff',
          message: `Re-engaging ${contact.first_name ?? 'a contact'} — build the situational reel fronted by their agent.`,
          entityType: 'contact', entityId: contactId, contactId,
        }, supabase)
      } catch { /* best-effort — the touch still goes out */ }
    }

    // ── PORTAL (them-first NLP, in-app) — the highest-attention, zero-cost touch. On
    //    re-engagement, leave a personal, SITUATIONAL note in the contact's portal (by
    //    persona: buyer/seller/both/lifetime) so a logged-in contact is met in-app, not just
    //    by email. Requires an assigned agent (client_portal_messages.agent_id NOT NULL);
    //    deduped to one situational note per week; the contact's hard stops already cleared above. ──
    if ((reason === 'stale' || reason === 'ghosted' || reason === 'reactivation') && contact.agent_id) {
      try {
        const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()
        const { data: recent } = await supabase.from('client_portal_messages')
          .select('id').eq('contact_id', contact.id).eq('direction', 'agent_to_client')
          .contains('metadata', { source: 'ai_isa_situational' }).gte('created_at', weekAgo).limit(1).maybeSingle()
        if (!recent) {
          const { buildSituationalPortalMessage } = await import('@/lib/ai-isa/situational-portal-message')
          const portalPersona = contact.contact_type === 'seller' ? 'seller'
            : contact.contact_type === 'both' ? 'both'
            : isLifetimeCustomerType(contact.contact_type) ? 'lifetime' : 'buyer'
          const portalStage = (contact.buyer_stage as string | null) ?? (contact.motivation_type as string | null) ?? null
          const portalFallback = buildSituationalPortalMessage({
            firstName: contact.first_name || 'there', persona: portalPersona, stage: portalStage,
          })
          // AI-GENERATED them-first portal note (the gateway writes it for this person);
          // the deterministic builder is the FALLBACK only.
          let portalBody = portalFallback
          try {
            const { generatePersonaCopy, realCopyGenerator } = await import('@/lib/kernel/ai-copy')
            // 151I: the assigned agent's voice (the compiled cascade when a mission preloaded it; else compiled from the identity
            // ref inside the generator) and THIS person's own-words audience brief condition the note BEFORE the first draft.
            const { loadAudienceBrief } = await import('@/lib/campaign-sequences/persona-render')
            const audienceBrief = await loadAudienceBrief(supabase as never, { brokerageId, contactId: contact.id }).catch(() => null)
            const drafted = await generatePersonaCopy(
              { goal: `a short, warm, them-first IN-APP PORTAL note for a real-estate ${portalPersona} client — reference where they are, ~60–80 words, end with "reply here". No protected-class or age language.`,
                facts: portalStage ? [`Stage/intent: ${portalStage}`] : [], channel: 'portal',
                persona: { name: contact.first_name ?? undefined, audience: portalPersona, situation: portalStage }, words: 75,
                sender: { brokerageId, agentId: contact.agent_id ?? null }, senderVoice: preloadedVoice?.voiceBrief ?? undefined, audience: audienceBrief ?? undefined },
              { body: portalFallback }, { generator: realCopyGenerator },
            )
            if (drafted.body?.trim()) portalBody = drafted.body.trim()
          } catch { /* gateway down → the deterministic them-first fallback stands */ }
          // The portal note is the AI ISA's own message to a client too (wave 159 round QZ, lane QA): the SAME autonomy gate the
          // dispatchers run (lib/providers/dispatch.ts autonomyHoldFor) — a standing grant covering the portal lets it through;
          // held, it becomes a decision card for the person it is routed to instead of being written unseen.
          const { sendOrHoldMachineMessage } = await import('@/lib/agents/agent-client-messages')
          const portalOutcome = await sendOrHoldMachineMessage({
            brokerageId, contactId: contact.id, channel: 'portal', audience: contact.contact_type === 'seller' ? 'seller' : 'buyer', subject: null, body: portalBody,
            why: `The AI ISA drafted this portal note to re-engage ${contact.first_name || 'this client'} (${reason.replace(/_/g, ' ')}).`,
            send: async () => {
              const held = await autonomyHoldFor({ brokerageId, contactId: contact.id, systemSource: 'ai_isa_contact', channelPurpose: 'campaign' }, 'portal')
              if (held) return held
              const { error: portalMsgErr } = await supabase.from('client_portal_messages').insert({
                brokerage_id: brokerageId, contact_id: contact.id, agent_id: contact.agent_id,
                direction: "agent_to_client", channel: 'portal', body: portalBody,
                metadata: { source: 'ai_isa_situational', persona: portalPersona, reason },
              })
              return portalMsgErr ? { success: false, providerKey: 'portal', error: portalMsgErr.message } : { success: true, providerKey: 'portal' }
            },
          }, supabase)
          if (portalOutcome.outcome === 'refused') console.error(`[engage-contact] AI ISA portal message NOT delivered to the client portal: ${portalOutcome.error}`)
        }
      } catch (e) { console.error('[engageContact] portal touch failed:', e) }
    }

    // ── 5. AUTONOMOUS NEXT-BEST CHANNEL — the manager DECIDES which channel this contact's
    //    next touch uses: the channel the person STATED they prefer, then the channel they
    //    actually REPLY to, then the one neutral default order — ROTATED off the last channel
    //    used, all within consent. Never ordered by age group (owner ruling 18, wave 145).
    //    resolveContactChannel remains the floor when consent permits nothing the manager would choose. ──
    let resolvedChannel = resolveContactChannel(contact as Parameters<typeof resolveContactChannel>[0])
    try {
      const { permittedContactChannels, decideNextChannel } = await import('@/lib/ai-isa/next-best-touch')
      const { data: logRows } = await supabase.from('isa_outreach_log')
        .select('channel, replied_at').eq('contact_id', contact.id).order('sent_at', { ascending: false }).limit(60)
      const lastChannel = (logRows as Array<{ channel: string | null }> | null)?.[0]?.channel ?? null
      const byCh = new Map<string, { sent: number; replies: number }>()
      for (const r of (logRows ?? []) as Array<{ channel: string | null; replied_at: string | null }>) {
        if (!r.channel) continue
        const e = byCh.get(r.channel) ?? { sent: 0, replies: 0 }
        e.sent++; if (r.replied_at) e.replies++; byCh.set(r.channel, e)
      }
      const { rankChannelsByReplyRate } = await import('@/lib/campaign-sequences/channel-order')
      const ranked = rankChannelsByReplyRate([...byCh.entries()].map(([channel, v]) => ({ channel, sent: v.sent, replies: v.replies })))
      const nba = decideNextChannel({
        permitted: permittedContactChannels(contact as Parameters<typeof permittedContactChannels>[0]),
        statedChannel: ((contact as { preferred_channel?: string | null }).preferred_channel ?? null),
        learnedRanked: ranked.ranked.map((x) => x.channel), lastChannel,
      })
      if (nba.channel !== 'no_channel') resolvedChannel = nba.channel
    } catch (e) { console.error('[engageContact] next-best-channel failed; using preference:', e) }
    // WAVE 144: an AI decision's channel (consent / tenant / frequency / cost / provider pre-checked by the arbiter) wins over the
    // fallback picker; a human's forced channel still wins over both, and the consent guard below still applies.
    const { touchChannelForDecision } = await import('@/lib/ai-isa/followup-arbiter')
    const channel = forceChannel ?? touchChannelForDecision(arbiterDecision) ?? resolvedChannel

    // ── NEWSLETTER = the nurture downshift → HAND OFF to the Campaign Orchestrator (its owner).
    //    The manager decided the next best touch is the passive, value-first newsletter (not
    //    another 1:1 ask) — so the ISA hands the relationship to the newsletter channel instead
    //    of dispatching a 1:1. Managers working together; enrollment is idempotent. ──
    if (channel === 'newsletter') {
      try {
        const { publishManagerSignal } = await import('@/lib/kernel/manager-signals')
        await publishManagerSignal({
          brokerageId, fromManager: 'ai_isa', toManager: 'campaign_orchestrator',
          signalType: 'newsletter_touch_handoff',
          message: `${contact.first_name || 'A contact'}'s next-best touch is the newsletter — handing them to the content channel for low-pressure nurture.`,
          entityType: 'contact', entityId: contact.id, contactId: contact.id,
          payload: { audience: 'contact', reason },
        }, supabase)
        return { success: true, channel: 'newsletter' }
      } catch (e) {
        console.error('[engageContact] newsletter handoff failed; falling back to email:', e)
        return await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
      }
    }

    // Consent guard for phone/SMS
    if (CONSENT_REQUIRED_CHANNELS.has(channel) && (!contact.tcpa_consent || (contact as any).phone_consent_evidence?.[channel === 'sms' ? 'sms' : 'voice'] !== true)) {
      // Fall back to email rather than block entirely
      return await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
    }

    return await dispatchContactChannel(channel, contact, brokerageId, reason, actorId, supabase, preloadedVoice)
  } catch (error: any) {
    console.error('[engageContact] Error:', error)
    await collectError({
      workflowName: 'ai_isa_contact_engagement',
      errorMessage: error.message,
      stack: error.stack,
      severity: 'high',
      brokerageId,
      context: { contactId, reason },
      client: supabase,
    })
    return { success: false, error: error.message }
  }
}

// ── Property interest, resolved from a REAL source ─────────────────────────
//
// contacts has NO property_interest column (scripts/schema-snapshot.ts:239) —
// it is a LEADS column. The SMS branch used to read
// `(contact as any).property_interest ?? null`: the `as any` defeated tsc and
// the `?? null` swallowed the miss, so SMS personalization silently lost the
// fact on every send. For a CONTACT the fact lives in two places, tried in
// order:
//   1. the lead lineage — leads.contact_id (stamped by
//      lib/contact-promotion/history-carry.ts:241) carries the
//      property_interest captured at lead time, the same field the lead-side
//      path reads directly (initiate-engagement.ts:403);
//   2. the property_interests child table (contact_id FK,
//      scripts/schema-snapshot.ts:531) — property_type from the contact's
//      saved preferences.
// Best-effort with {error} READ (§3): a refused read logs and returns null —
// personalization then simply omits the fact, which is what already happened
// silently; now it happens honestly.
async function resolveContactPropertyInterest(
  supabase: ReturnType<typeof createServiceClient>,
  contactId: string,
  brokerageId: string,
): Promise<string | null> {
  const { data: leadRows, error: leadError } = await supabase
    .from('leads')
    .select('property_interest')
    .eq('contact_id', contactId)
    .eq('brokerage_id', brokerageId)
    .not('property_interest', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
  if (leadError) {
    console.error('[engageContact] lead-lineage property_interest read refused:', leadError.message)
  }
  const fromLead = (leadRows?.[0]?.property_interest as string | null)?.trim()
  if (fromLead) return fromLead

  const { data: interestRows, error: interestError } = await supabase
    .from('property_interests')
    .select('property_type')
    .eq('contact_id', contactId)
    .eq('brokerage_id', brokerageId)
    .not('property_type', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (interestError) {
    console.error('[engageContact] property_interests read refused:', interestError.message)
  }
  return (interestRows?.[0]?.property_type as string | null)?.trim() || null
}

// ── Dispatch ───────────────────────────────────────────────────────────────

async function dispatchContactChannel(
  channel: string,
  contact: Record<string, any>,
  brokerageId: string,
  reason: ISAEngagementReason,
  actorId: string | undefined,
  supabase: ReturnType<typeof createServiceClient>,
  /** 105C: the brand voice the context compiler already resolved (null = resolve it here). */
  preloadedVoice: BrandVoicePromptResult | null = null,
): Promise<EngageContactResult> {
  const persona = (contact.contact_persona ?? 'buyer') as Persona
  const journeyType = contact.contact_type === 'seller' ? 'seller' : 'buyer'
  // A voice drop (ringless voicemail) is regulated as a phone call — gate it as 'phone'.
  const messageType = (channel === 'voicedrop' ? 'phone' : channel) as MessageType

  // Build kernel contact for compliance gate
  const kernelContact = {
    id: contact.id,
    first_name: contact.first_name ?? '',
    last_name: contact.last_name ?? '',
    email: contact.email ?? undefined,
    phone: contact.phone ?? undefined,
    contact_type: (contact.contact_type ?? 'buyer') as any,
    persona,
    tcpa_consent: contact.tcpa_consent ?? false,
    isa_reengage_allowed: contact.isa_reengage_allowed ?? true,
    dnc_status: contact.dnc_status ?? false,
    brokerage_id: brokerageId,
    team_id: contact.team_id,
    agent_id: contact.agent_id,
  }

  // Brand voice — extend the AI's knowledge to cover THIS contact. With a mission in play the
  // compiler resolved the same cascade once (brand-playbook-context → loadBrandVoicePrompt).
  const brandVoice = preloadedVoice ?? await loadBrandVoicePrompt({ brokerageId, agentId: contact.agent_id ?? null, contactId: contact.id })

  // Compliance gate
  const compliance = await evaluateOutbound({
    actorContext: { userId: brokerageId, role: 'isa', brokerageId },
    journeyType,
    persona,
    messageType,
    content: `AI ISA re-engagement for ${contact.first_name ?? 'contact'} via ${channel}.`,
    contact: kernelContact,
  })

  if (!compliance.allowed) {
    return { success: false, reason: `stop:compliance:${compliance.blockedReason ?? 'blocked'}`, channel }
  }

  // ── EMAIL ────────────────────────────────────────────────────────────────
  if (channel === 'email') {
    if (!contact.email || contact.email_opt_out) {
      return { success: false, reason: 'no_email_or_opted_out', channel }
    }

    // THEM-FIRST, SITUATION-AWARE — address the contact by where they actually are
    // (motivation / budget / timeline / generational cohort), not a generic template. Same
    // enrichment the SMS path uses, so no channel speaks past the relationship.
    const { cohortFromEnrichment } = await import('@/lib/ai-isa/adaptive-reengagement')
    const enrichForCohort = {
      age: (contact.enrichment_profile as any)?.age ?? null,
      age_range: (contact.age_range as string | null) ?? (contact.enrichment_profile as any)?.age_range ?? null,
    }
    const emailCtx = {
      leadId: contact.id,
      firstName: contact.first_name || 'there',
      lastName: contact.last_name || '',
      email: contact.email,
      motivation_type: (contact.motivation_type as string | null) ?? contact.buyer_stage ?? undefined,
      property_interest: undefined,
      budget_min: (contact.budget_min as number | null) ?? undefined,
      budget_max: (contact.budget_max as number | null) ?? undefined,
      timeline: (contact.timeline as string | null) ?? undefined,
      lead_score: (contact.engagement_score as number | null) ?? undefined,
      enrichment_context: (contact.enrichment_profile as Record<string, any> | null) ?? undefined,
      brandVoiceBlock: brandVoice.systemBlock,
      brandTagline: brandVoice.tagline ?? null,
      cohort: cohortFromEnrichment(enrichForCohort),
    }

    const { subject, body, fromName } = await generatePersonalizedEmail(emailCtx)

    // SITUATIONAL VIDEO, never a throwaway: instead of synthesizing a generic D-ID avatar on
    // EVERY email (wasteful + non-situational + an unplayable placeholder), surface the
    // contact's most recent FINISHED (completed or published), broker-APPROVED situational reel — the anniversary-
    // equity / buyer-match / market reels the dedicated situation triggers render over the
    // relationship. As new situational reels render, the email shows the latest: videos
    // RECUR and stay relevant, never "once" and never a per-touch generic clip.
    const { data: latestReel } = await supabase
      .from('ai_video_projects')
      .select('video_url, thumbnail_url, completed_at')
      .eq('contact_id', contact.id)
      .eq('brokerage_id', brokerageId)
      .in('status', [...VIDEO_FINISHED_STATUSES])
      .eq('approval_status', 'approved')
      .not('video_url', 'is', null)
      .gte('completed_at', new Date(Date.now() - 120 * 86_400_000).toISOString())
      .order('completed_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const reel = latestReel as { video_url?: string | null; thumbnail_url?: string | null } | null
    const embeddedBody = await embedVideoInEmail(body, reel?.video_url ?? null, reel?.thumbnail_url ?? null)
    // EVERY TOUCH DRIVES BACK TO THE PORTAL — append a CTA so the relationship compounds in
    // OUR portal (matches, journey, value, videos in one place), not a competitor's.
    const { portalCtaHtml } = await import('@/lib/ai-isa/portal-link')
    const finalBody = `${embeddedBody}\n${portalCtaHtml(contact.id)}`

    // Final compliance pass on generated content
    const finalCompliance = await evaluateOutbound({
      actorContext: { userId: brokerageId, role: 'isa', brokerageId },
      journeyType,
      persona,
      messageType: 'email',
      content: finalBody.replace(/<[^>]+>/g, ''),
      contact: kernelContact,
    })
    if (!finalCompliance.allowed) {
      return { success: false, reason: `stop:compliance:${finalCompliance.blockedReason}`, channel }
    }

    // OUTSIDE THE SESSION (wave 154, lane 154M): a personal video addressed to THIS contact is a stored reference; the outgoing
    // body carries the door with a personal-video share grant (lib/storage/signed-doc-url.ts grantDoorLinksInText). No secret -> no send.
    const { grantDoorLinksInText } = await import("@/lib/storage/signed-doc-url")
    const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
    const { siteUrl } = await import("@/lib/platform/site-url")
    const shareOpts = { brokerageId: brokerageId, recipientContactId: contact.id, sealer: { seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }, origin: siteUrl() }
    const sharedBody = await grantDoorLinksInText(supabase as never, finalBody, shareOpts)
    if (!sharedBody.ok) return { success: false, reason: `stop:share_link:${sharedBody.reason}`, channel }
    // SENT UNDER A GRANT, OR HELD FOR A PERSON (wave 159 round QZ, lane QA — owner DIRECTIVE §2: the AI ISA is a machine actor under
    // explicit scoped policy grants). The send now names its client (contactId): the dispatcher's autonomy gate asks whether a
    // standing grant a person recorded covers this channel and client, and its suppression, consent and de-conflict gates — which
    // skipped this send while it named nobody — run too. Held, the draft becomes a decision card for the person it is routed to
    // (lib/agents/agent-client-messages.ts sendOrHoldMachineMessage). Before this the result was ignored and a held or refused
    // email was logged as sent.
    const { sendOrHoldMachineMessage } = await import('@/lib/agents/agent-client-messages')
    const outcome = await sendOrHoldMachineMessage({
      brokerageId, contactId: contact.id, channel: 'email', audience: journeyType, subject,
      body: body.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim(),
      why: `The AI ISA drafted this email to re-engage ${contact.first_name || 'this client'} (${reason.replace(/_/g, ' ')}).`,
      send: () => dispatchEmail({
        brokerageId,
        contactId: contact.id,
        agentId: contact.agent_id ?? undefined,
        from: fromName,
        to: contact.email,
        subject,
        html: sharedBody.text,
        channelPurpose: 'campaign',
        systemSource: 'ai_isa_contact',
        metadata: { source: 'ai_isa_contact', channel: 'email', reason },
      }),
    }, supabase)
    if (outcome.outcome === 'held') return { success: false, channel, reason: 'held:for_person', error: `Held for ${outcome.routedTo ?? 'a person to decide'}: ${outcome.heldBecause}` }
    if (outcome.outcome === 'refused') return { success: false, channel, reason: `stop:dispatch:${outcome.providerKey ?? 'refused'}`, error: outcome.error }

    await logISAOutreach({
      brokerageId,
      entity: { entityType: 'contact', contactId: contact.id },
      channel: 'email',
      subject,
      bodySnippet: finalBody.substring(0, 500),
    })

    // Write to unified inbox messages table — messages.conversation_id is
    // NOT NULL (live schema): resolve the thread via the ONE canonical helper
    // first. Without it this insert failed silently (same dead-write class
    // pass 2 killed on the lead side).
    try {
      const { ensureConversationForContact, touchConversation } = await import('@/lib/kernel/conversation-thread')
      const conversationId = await ensureConversationForContact(supabase, {
        contactId: contact.id, brokerageId, agentId: contact.agent_id ?? null,
      })
      if (conversationId) {
        await sentinelWrite(supabase, supabase.from('messages').insert({
          conversation_id: conversationId,
          contact_id: contact.id,
          agent_id: contact.agent_id ?? null,
          brokerage_id: brokerageId,
          type: 'email',
          direction: 'outbound',
          subject,
          body: finalBody.replace(/<[^>]+>/g, '').substring(0, 1000),
          status: 'sent',
          created_at: new Date().toISOString(),
        }), { table: "messages", flow: "messages_write", reason: "inbox copy of an email the dispatcher already sent (outreach logged separately)" })
        await touchConversation(supabase, conversationId, { inbound: false })
      }
    } catch { /* inbox mirror is best-effort; isa_outreach_log + activities are the record */ }

    // Write activity. This is THE record that an ISA email went out — the
    // kernel reads it into the AI's picture of the contact, so a lost row makes
    // the assistant believe no outreach happened and send again.
    const { error: isaEmailActivityError } = await supabase.from('activities').insert({
      activity_type: 'ai_isa_email',
      entity_type: 'contact',
      contact_id: contact.id,
      agent_id: contact.agent_id ?? null,
      brokerage_id: brokerageId,
      title: `AI ISA email sent (${reason})`,
      description: subject,
      status: 'completed',
      created_at: new Date().toISOString(),
    })
    if (isaEmailActivityError) {
      console.error('[aiIsaEngageContact] ai_isa_email activity REJECTED — the AI will not see this email as sent:', isaEmailActivityError.message)
    }

    // Emit lifecycle event
    await emitLifecycleEvent({
      eventType: 'AI_ISA_CONTACT_EMAIL_SENT',
      entityType: 'contact',
      entityId: contact.id,
      actorId: actorId ?? brokerageId,
      brokerageId,
      metadata: { reason, channel: 'email', subject },
    })

    // Also write to ai_isa_activities
    await sentinelWrite(supabase, supabase.from('ai_isa_activities').insert({
      contact_id: contact.id,
      brokerage_id: brokerageId,
      channel: 'email',
      activity_type: 'email', // CHECK vocabulary (drifted synonym was silently rejected)
      outcome: 'sent',
      summary: `AI ISA email: ${subject} (trigger: ${reason})`,
    }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "ISA activity echo of a send already logged through logISAOutreach" })

    // Update contact last_contacted_at
    await sentinelWrite(
      supabase,
      supabase
        .from('contacts')
        .update({ last_contacted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', contact.id),
      {
        table: 'contacts',
        flow: 'ai_isa_email_recency_stamp',
        brokerageId,
        reason:
          'recency stamp after the ISA email already went out — the send is the fact, ai_isa_activities is its ledger; a lost stamp only makes the contact look staler than it is (the next sweep re-engages), never less consented',
      },
    )

    // Trigger direct mail if eligible.
    //
    // contactId, NOT leadId (lane W3 2026-09-01): `contact.id` is a contacts.id
    // and the trigger's leads arm read it against `leads`, matched nothing, and
    // answered false forever — this supplemental piece never went out. The
    // trigger is dual-class now; the contacts arm resolves the VERIFIED mailing
    // address off the contacts row itself. The result is read: a refusal is
    // logged, never recorded as a send (the email above is this branch's
    // outcome either way).
    const shouldSendMail = await shouldTriggerDirectMail({ contactId: contact.id })
    if (shouldSendMail && !contact.direct_mail_opt_out) {
      const mailResult = await triggerDirectMailCampaign({
        contactId: contact.id,
        brokerageId,
        firstName: contact.first_name || '',
        lastName: contact.last_name || '',
        motivation_type: contact.buyer_stage ?? undefined,
        property_interest: undefined,
      })
      if (!mailResult.success) {
        console.error('[engageContact] supplemental direct mail refused:', mailResult.error)
      }
    }

    return { success: true, channel: 'email' }
  }

  // ── SMS ──────────────────────────────────────────────────────────────────
  if (channel === 'sms') {
    if (!contact.phone || !contact.tcpa_consent || contact.phone_consent_evidence?.sms !== true || contact.sms_opt_out) {
      return await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
    }

    // Micro-personalized SMS — never a hardcoded fixed string.
    // property_interest is resolved from its REAL sources (lead lineage /
    // property_interests) — see resolveContactPropertyInterest above; it is
    // not a contacts column and the old `(contact as any).property_interest`
    // read was always undefined.
    const propertyInterest = await resolveContactPropertyInterest(supabase, contact.id, brokerageId)
    const smsFacts = buildPersonalizationFacts({
      first_name:        contact.first_name,
      city:              (contact as any).city ?? (contact as any).mailing_city ?? null,
      motivation_type:   (contact as any).motivation_type ?? contact.buyer_stage ?? null,
      property_interest: propertyInterest,
      enrichment_profile: (contact as any).enrichment_profile ?? null,
      occupation:        (contact as any).occupation ?? null,
      household_income:  (contact as any).household_income ?? null,
      home_owner_status: (contact as any).home_owner_status ?? null,
      life_events:       (contact as any).life_events ?? null,
      marital_status:    (contact as any).marital_status ?? null,
    })
    // THE FULL PIPELINE, not just its fallback.
    //
    // This called buildDeterministicCopy directly — the composer that
    // personalizeOutreach falls back to when the AI gateway is unavailable. So
    // the module whose own header calls itself "the single source of truth for
    // all AI ISA outreach copy" had its AI half unreachable: personalizeOutreach
    // had no caller anywhere in app/ or lib/, and every contact SMS shipped the
    // fallback string as if the gateway were permanently down.
    //
    // NOTHING IS LOST BY THE SWAP: personalizeOutreach ends with
    // `return buildDeterministicCopy(facts, channel, firstName)` on any gateway
    // failure, non-ok response, or empty body, so the previous behaviour is
    // exactly this call's degraded path.
    const smsCopy = await personalizeOutreach({
      facts:     smsFacts,
      channel:   'sms',
      brandVoice: brandVoice.systemBlock,
      intent:    `AI ISA re-engagement (trigger: ${reason}) — reconnect and invite a reply.`,
      firstName: contact.first_name ?? undefined,
    })
    // PORTAL-BACK — every touch (SMS included) pulls the client into OUR portal (matches,
    // journey, value in one place), not a competitor's. SMS is the SMS-first cohorts' channel.
    const { portalSmsLine } = await import('@/lib/ai-isa/portal-link')
    const smsBody = `${smsCopy.body}\n${portalSmsLine(contact.id)}`

    // FINAL COMPLIANCE PASS ON THE GENERATED TEXT — the email branch has always
    // run one, and SMS did not need one while its body came from the
    // deterministic composer (fixed, reviewed phrasing). Now that a model can
    // write this body, the same rule has to apply: the gate above only saw a
    // placeholder describing the send, not the words that go out.
    const smsCompliance = await evaluateOutbound({
      actorContext: { userId: brokerageId, role: 'isa', brokerageId },
      journeyType,
      persona,
      messageType: 'sms',
      content: smsBody,
      contact: kernelContact,
    })
    if (!smsCompliance.allowed) {
      return { success: false, reason: `stop:compliance:${smsCompliance.blockedReason ?? 'blocked'}`, channel }
    }

    // Sent under a grant, or held for a person — the email lane's rule above (wave 159 round QZ, lane QA). The text now names its
    // client, so the dispatcher's own suppression and TCPA consent gates run on it as well.
    const { sendOrHoldMachineMessage } = await import('@/lib/agents/agent-client-messages')
    const outcome = await sendOrHoldMachineMessage({
      brokerageId, contactId: contact.id, channel: 'sms', audience: journeyType, subject: null, body: smsBody,
      why: `The AI ISA drafted this text to re-engage ${contact.first_name || 'this client'} (${reason.replace(/_/g, ' ')}).`,
      send: () => dispatchSms({
        brokerageId,
        contactId: contact.id,
        to: contact.phone,
        message: smsBody,
        agentId: contact.agent_id ?? undefined,
        // Wave 100A: the ISA's SMS named no source, so the ledger credited the ASSIGNED AGENT (actor
        // 'agent') with an AI ISA send. Same source as this function's email lane — gate-arming since wave 159 round QZ.
        systemSource: 'ai_isa_contact',
        channelPurpose: 'campaign', // D11 (157R.1): AI ISA outreach the person did not start (PENDING COUNSEL)
        metadata: { source: 'ai_isa_contact', reason },
      }),
    }, supabase)
    if (outcome.outcome === 'held') return { success: false, channel, reason: 'held:for_person', error: `Held for ${outcome.routedTo ?? 'a person to decide'}: ${outcome.heldBecause}` }
    if (outcome.outcome === 'refused') return { success: false, channel, reason: `stop:dispatch:${outcome.providerKey ?? 'refused'}`, error: outcome.error }

    await logISAOutreach({
      brokerageId,
      entity: { entityType: 'contact', contactId: contact.id },
      channel: 'sms',
      subject: 'AI ISA SMS',
      bodySnippet: smsBody.substring(0, 160),
    })

    await sentinelWrite(supabase, supabase.from('ai_isa_activities').insert({
      contact_id: contact.id,
      brokerage_id: brokerageId,
      channel: 'sms',
      activity_type: 'text', // CHECK vocabulary (drifted synonym was silently rejected)
      outcome: 'sent',
      summary: `AI ISA SMS (trigger: ${reason})`,
    }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "ISA activity echo of a send already logged through logISAOutreach" })

    await sentinelWrite(
      supabase,
      supabase
        .from('contacts')
        .update({ last_contacted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', contact.id),
      {
        table: 'contacts',
        flow: 'ai_isa_sms_recency_stamp',
        brokerageId,
        reason:
          'recency stamp after the ISA SMS already went out — the send is the fact, ai_isa_activities is its ledger; a lost stamp only makes the contact look staler than it is, never less consented',
      },
    )

    await emitLifecycleEvent({
      eventType: 'AI_ISA_CONTACT_SMS_SENT',
      entityType: 'contact',
      entityId: contact.id,
      actorId: actorId ?? brokerageId,
      brokerageId,
      metadata: { reason, channel: 'sms' },
    })

    return { success: true, channel: 'sms' }
  }

  // ── DIRECT MAIL ──────────────────────────────────────────────────────────
  if (channel === 'direct_mail') {
    const hasVerifiedAddr = !!(contact.mailing_address)
    if (!hasVerifiedAddr || contact.direct_mail_opt_out) {
      return await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
    }

    // contactId, NOT leadId (lane W3 2026-09-01). `contact.id` is a contacts.id;
    // the trigger's leads arm read it against `leads`, found nothing, and
    // refused — while this branch DISCARDED that result and logged outreach,
    // wrote ai_isa_activities outcome:'sent', emitted CONTACT_MAIL_SENT and
    // returned success anyway. The ledger recorded mail that was never sent.
    // The trigger is dual-class now, and its result is the branch's result:
    // nothing below runs unless a piece actually dispatched (mirrors how the
    // email/SMS branches return a stop reason instead of logging on refusal).
    const mailResult = await triggerDirectMailCampaign({
      contactId: contact.id,
      brokerageId,
      firstName: contact.first_name || '',
      lastName: contact.last_name || '',
      motivation_type: contact.buyer_stage ?? undefined,
      property_interest: undefined,
    })

    if (!mailResult.success) {
      return {
        success: false,
        channel: 'direct_mail',
        reason: 'stop:direct_mail_refused',
        error: mailResult.error,
      }
    }

    await logISAOutreach({
      brokerageId,
      entity: { entityType: 'contact', contactId: contact.id },
      channel: 'direct_mail',
      subject: 'AI ISA Direct Mail',
      bodySnippet: 'Direct mail dispatched',
    })

    await sentinelWrite(supabase, supabase.from('ai_isa_activities').insert({
      contact_id: contact.id,
      brokerage_id: brokerageId,
      channel: 'direct_mail',
      activity_type: 'direct_mail', // CHECK vocabulary (drifted synonym was silently rejected)
      outcome: 'sent',
      summary: `AI ISA direct mail (trigger: ${reason})`,
    }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "ISA activity echo of a send already logged through logISAOutreach" })

    await emitLifecycleEvent({
      eventType: 'AI_ISA_CONTACT_MAIL_SENT',
      entityType: 'contact',
      entityId: contact.id,
      actorId: actorId ?? brokerageId,
      brokerageId,
      metadata: { reason, channel: 'direct_mail' },
    })

    return { success: true, channel: 'direct_mail' }
  }

  // ── PHONE (outbound AI call) — the ISA uses its full toolbox on a CONSENTED contact.
  //    Situation-aware (buildCallContext reads the contact's stage/persona). Escalation
  //    ladder on any block/failure: voice drop (ringless voicemail) → email, so the touch
  //    still lands. The TCPA gate is the explicit guard on the next line — consent,
  //    opt-out and stop-flag are checked HERE, in this repo, before any dial. (This note
  //    used to credit the retired vendor's own gate for that, which would have been a
  //    dangerous thing to believe once the vendor was gone: it named a safeguard that no
  //    longer existed for the one channel where consent is a federal matter.) ──
  if (channel === 'phone') {
    if (!contact.phone || !contact.tcpa_consent || contact.phone_consent_evidence?.voice !== true || contact.phone_opt_out || contact.call_stop_flag) {
      return (await tryVoiceDrop(contact, brokerageId, reason, supabase))
        ?? await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
    }
    const { buildCallContext } = await import('@/lib/ai-isa/build-call-context')
    const callContext = await buildCallContext({
      brokerageId, teamId: contact.team_id ?? null, agentId: contact.agent_id ?? null,
      contactId: contact.id, callPurpose: reason === 'ghosted' ? 'ghost_recovery' : 'isa_followup',
    })
    if (callContext.blocked) {
      return (await tryVoiceDrop(contact, brokerageId, reason, supabase))
        ?? await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
    }
    // ENGINE: Twilio-native (the single voice lane). placeOutboundAiCall runs
    // the TCPA + budget gates and writes its own voice_calls ledger row; on any
    // block/failure it returns { ok: false }, so the escalation ladder (voice
    // drop → email) still lands the touch.
    const { placeOutboundAiCall } = await import('@/lib/voice/twilio-outbound')
    const placed = await placeOutboundAiCall(supabase, {
      toNumber: contact.phone, contactId: contact.id, brokerageId,
      agentUserId: contact.agent_id ?? null, initiatedBy: contact.agent_id ?? null,
      objective: `AI ISA re-engagement (trigger: ${reason}): reconnect, understand where the contact is now, and offer to book time with the agent.`,
      contactName: contact.first_name ?? null,
      firstMessage: callContext.firstMessage ?? null,
      systemPrompt: callContext.systemPrompt ?? null,
      // WAVE 58: reach the answer webhook's ConversationRelay/voice-drop path
      // with the SAME resolved agent-clone voice buildCallContext picked —
      // see OutboundCallBrief.elevenlabsVoiceId.
      elevenlabsVoiceId: callContext.voiceConfig?.voiceId ?? null,
      // ARMS THE AUTONOMY GATE — unattended re-engagement dial. 'ghost_recovery'
      // and 'ai_isa' both map to the ai_isa manager; the trigger reason decides
      // which, so the ledger records why the contact was called.
      //
      // `reason` is 'stale' | 'ghosted' | 'reactivation' — there is no
      // 'ghost_recovery' reason. This mirrors the callPurpose mapping ~20 lines
      // above, which is the convention this file already uses.
      systemSource: reason === "ghosted" ? "ghost_recovery" : "ai_isa",
    })
    if (!placed.ok) {
      // Call couldn't be placed (TCPA block / provider) — drop a voicemail, else email.
      return (await tryVoiceDrop(contact, brokerageId, reason, supabase))
        ?? await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
    }

    await sentinelWrite(supabase, supabase.from('ai_isa_calls').insert({
      voice_call_id: placed.voiceCallId, brokerage_id: brokerageId, contact_id: contact.id,
      lead_id: null, isa_campaign_id: null, script_used: 'isa_reengagement', appointment_set: false,
    }), { table: "ai_isa_calls", flow: "ai_isa_calls_write", reason: "ISA call row for a call already placed (voice_calls holds the call)" })
    await logISAOutreach({
      brokerageId, entity: { entityType: 'contact', contactId: contact.id },
      channel: 'phone', subject: 'AI ISA call', bodySnippet: `AI-ISA outbound call initiated (Twilio). Call SID: ${placed.callSid}`,
    })
    await sentinelWrite(supabase, supabase.from('ai_isa_activities').insert({
      contact_id: contact.id, brokerage_id: brokerageId, channel: 'phone',
      activity_type: 'call', outcome: 'initiated', summary: `AI ISA call (trigger: ${reason})`,
    }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "ISA activity echo of a call already placed" })
    await sentinelWrite(
      supabase,
      supabase.from('contacts').update({ last_contacted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', contact.id),
      {
        table: 'contacts',
        flow: 'ai_isa_call_recency_stamp',
        brokerageId,
        reason:
          'recency stamp after the ISA call was already placed with Twilio — the call SID is the fact; a lost stamp only makes the contact look staler than it is, never less consented',
      },
    )
    await emitLifecycleEvent({
      eventType: 'AI_ISA_CONTACT_CALL_INITIATED', entityType: 'contact', entityId: contact.id,
      actorId: actorId ?? brokerageId, brokerageId, metadata: { reason, channel: 'phone', call_sid: placed.callSid },
    })
    return { success: true, channel: 'phone' }
  }

  // ── VOICE DROP (ringless voicemail) — an explicit, consented soft touch that stays
  //    top of mind without interrupting. Falls back to email when no preset / not permitted. ──
  if (channel === 'voicedrop') {
    return (await tryVoiceDrop(contact, brokerageId, reason, supabase))
      ?? await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
  }

  // Fallback — unsupported channel → email
  return await dispatchContactChannel('email', contact, brokerageId, reason, actorId, supabase, preloadedVoice)
}

/**
 * tryVoiceDrop — leave a ringless voicemail on a CONSENTED contact using the brokerage's
 * active ISA voicedrop preset. Returns null (so the caller falls back to email) when the
 * contact isn't voice-reachable or the brokerage has no active preset. orchestrateVoicedropSend
 * runs its own TCPA gate. NEVER throws.
 */
async function tryVoiceDrop(
  contact: Record<string, any>,
  brokerageId: string,
  reason: ISAEngagementReason,
  supabase: ReturnType<typeof createServiceClient>,
): Promise<EngageContactResult | null> {
  if (!contact.phone || !contact.tcpa_consent || contact.phone_consent_evidence?.voice !== true || contact.phone_opt_out || contact.call_stop_flag) return null
  try {
    const { data: preset } = await supabase.from('voicedrop_presets')
      .select('id').eq('brokerage_id', brokerageId).eq('is_active', true)
      .order('created_at', { ascending: true }).limit(1).maybeSingle()
    if (!preset?.id) return null
    // SITUATIONAL + AI-GENERATED — the voice drop is WRITTEN by the gateway for this person
    // (them-first NLP grounded in their real facts), NOT a hardwired template. The deterministic
    // builder is only the FALLBACK when the gateway is unavailable. Spoken in the agent's voice,
    // so no agent-name placeholder is needed.
    const { buildSituationalVoicemailScript } = await import('@/lib/ai-isa/situational-voicemail')
    const side = contact.contact_type === 'seller' ? 'seller'
      : contact.contact_type === 'both' ? 'both'
      : isLifetimeCustomerType(contact.contact_type) ? 'lifetime' : 'buyer'
    const stageHint = (contact.buyer_stage as string | null) ?? (contact.motivation_type as string | null) ?? null
    const fallbackVm = buildSituationalVoicemailScript({
      firstName: contact.first_name || 'there', side, stage: stageHint,
      hasFreshHook: reason === 'reactivation' || reason === 'stale' || reason === 'ghosted',
    })
    let scriptOverride = fallbackVm
    try {
      const { generatePersonaCopy, realCopyGenerator } = await import('@/lib/kernel/ai-copy')
      const vmFacts: string[] = []
      if (stageHint) vmFacts.push(`Stage/intent: ${stageHint}`)
      if (contact.timeline) vmFacts.push(`Timeline: ${contact.timeline}`)
      if (typeof contact.budget_min === 'number' && typeof contact.budget_max === 'number') vmFacts.push(`Budget: $${Number(contact.budget_min).toLocaleString()}–$${Number(contact.budget_max).toLocaleString()}`)
      // 151I: the assigned agent's voice (compiled from the identity ref inside the generator) and THIS person's own-words
      // audience brief condition the voicemail BEFORE the first draft.
      const { loadAudienceBrief } = await import('@/lib/campaign-sequences/persona-render')
      const audienceBrief = await loadAudienceBrief(supabase as never, { brokerageId, contactId: contact.id }).catch(() => null)
      const drafted = await generatePersonaCopy(
        { goal: `a warm, them-first ringless VOICEMAIL for a real-estate ${side} client — reference where they actually are, ≤25 seconds spoken (~50 words), natural and personal, end with a soft "call me back when you get a sec". No protected-class or age language.`,
          facts: vmFacts, channel: 'voicedrop',
          persona: { name: contact.first_name ?? undefined, audience: side, situation: stageHint }, words: 50,
          sender: { brokerageId, agentId: contact.agent_id ?? null }, audience: audienceBrief ?? undefined },
        { body: fallbackVm }, { generator: realCopyGenerator },
      )
      if (drafted.body?.trim()) scriptOverride = drafted.body.trim()
    } catch { /* gateway down → the deterministic them-first fallback stands */ }
    // IDENTITY: a contact's voicemail speaks in the ASSIGNED AGENT's cloned voice. Resolve
    // the agent's user_id (agents.id → users.id) so synthVoicemail uses the agent's voice,
    // not the preset default. Null (unassigned) → the brokerage default ISA voice.
    let agentUserId: string | null = null
    if (contact.agent_id) {
      const { data: a } = await supabase.from('agents').select('user_id').eq('id', contact.agent_id).maybeSingle()
      agentUserId = (a as { user_id: string | null } | null)?.user_id ?? null
    }
    const { orchestrateVoicedropSend } = await import('@/lib/voicedrop/orchestrate-voicedrop-send')
    const r = await orchestrateVoicedropSend({
      brokerageId, presetId: (preset as { id: string }).id, contactId: contact.id,
      toPhone: contact.phone, recipientFirstName: contact.first_name ?? null,
      teamId: contact.team_id ?? null, agentUserId, systemSource: 'ai_isa_contact', scriptOverride,
    })
    if (!r.success) return null
    await logISAOutreach({
      brokerageId, entity: { entityType: 'contact', contactId: contact.id },
      channel: 'phone', subject: 'AI ISA voicemail', bodySnippet: 'AI ISA ringless voicemail dropped (voicedrop)',
    })
    await sentinelWrite(supabase, supabase.from('ai_isa_activities').insert({
      contact_id: contact.id, brokerage_id: brokerageId, channel: 'voicedrop',
      activity_type: 'voicedrop', outcome: 'sent', summary: `AI ISA voice drop (trigger: ${reason})`,
    }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "ISA activity echo of a voice drop already sent" })
    await sentinelWrite(
      supabase,
      supabase.from('contacts').update({ last_contacted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', contact.id),
      {
        table: 'contacts',
        flow: 'ai_isa_voicedrop_recency_stamp',
        brokerageId,
        reason:
          'recency stamp after the ringless voicemail was already dropped — the drop is the fact; a lost stamp only makes the contact look staler than it is, never less consented',
      },
    )
    await emitLifecycleEvent({
      eventType: 'AI_ISA_CONTACT_VOICEDROP_SENT', entityType: 'contact', entityId: contact.id,
      actorId: brokerageId, brokerageId, metadata: { reason, channel: 'voicedrop' },
    })
    return { success: true, channel: 'voicedrop' }
  } catch (e) {
    console.error('[engageContact] voicedrop failed:', e)
    return null
  }
}

/**
 * toggleContactAIISA — agent toggle from contact detail view.
 * Enables or pauses AI ISA automation on a specific contact.
 *
 * THIS IS AN OUTBOUND-AUTOMATION SWITCH, so who may flip it matters as much as
 * what it writes. It is exported from a `"use server"` module, i.e. it is a
 * reachable HTTP endpoint, and it previously had **no authentication at all**:
 * it opened a service-role client (RLS bypassed) and then took `brokerageId`
 * AND `actorId` straight from the caller. Three separate problems:
 *
 *   · Any anonymous caller holding a contactId + brokerageId pair could set
 *     `ai_outreach_paused = false` and `isa_reengage_allowed = true` —
 *     RE-ARMING automated email/SMS outreach on a contact an agent had
 *     deliberately paused. That is the wrong direction on a suppression-
 *     adjacent flag.
 *   · `isa_reengage_marked_by` is an accountability column and `actorId` is
 *     also stamped on the emitted lifecycle event. Both were whatever the
 *     caller said, so the audit trail could be forged to name any user.
 *   · RLS was no defence here. The `contacts` UPDATE policies are properly
 *     restrictive (agent-owns / broker-in-brokerage / platform-admin, verified
 *     live) but `createServiceClient()` bypasses all of them.
 *
 * Both identity inputs now come from the session and the caller's copies are
 * ignored — the same convention the rest of this repo uses for `agent_id?`.
 * The tenant scope on the UPDATE is therefore session-derived, which is what
 * makes it a real boundary rather than a caller-chosen one.
 */
export async function toggleContactAIISA(params: {
  contactId: string
  /** ignored — the tenant is the authenticated caller's */
  brokerageId?: string
  enabled: boolean
  /** ignored — the actor is the authenticated caller */
  actorId?: string
}): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId || !ctx.userId) {
    return { success: false, error: 'Unauthorized' }
  }
  const brokerageId = ctx.brokerageId
  const actorId = ctx.userId

  const supabase = createServiceClient()
  const { contactId, enabled } = params

  // WAVE 159 (lane 159A3, §7.2 toggleContactAIISA): the tenant predicate below was the ONLY boundary, so any seat of the
  // tenant — a plain agent included — could pause or re-arm automated outreach on ANOTHER agent's client, or on a team or
  // office it does not oversee. The one contact gate (lib/auth/contact-access.ts assertCanActOnContact, WRITE intent: the
  // contact's own agent, its team lead, an office admin in scope, the tenant's coordinators and compliance reviewer;
  // read_only impersonation refused) now runs BEFORE the write. Its refusal is returned verbatim; nothing is written.
  const { assertCanActOnContact } = await import('@/lib/auth/contact-access')
  const gate = await assertCanActOnContact(contactId, { intent: 'write' })
  if (!gate.ok) return { success: false, error: gate.error }
  if (gate.contact.brokerage_id !== brokerageId) return { success: false, error: 'Contact not found in your brokerage' }

  // .select('id') so a no-op update is distinguishable from a successful one:
  // without it, targeting a contact in ANOTHER brokerage matches zero rows and
  // still returns error === null, which would report success for a write that
  // never happened.
  const { data: updated, error } = await supabase
    .from('contacts')
    .update({
      ai_outreach_paused: !enabled,
      isa_reengage_allowed: enabled,
      isa_reengage_set_at: new Date().toISOString(),
      isa_reengage_marked_by: actorId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', contactId)
    .eq('brokerage_id', brokerageId)
    .select('id')

  if (error) return { success: false, error: error.message }
  if (!updated || updated.length === 0) {
    return { success: false, error: 'Contact not found in your brokerage' }
  }

  await emitLifecycleEvent({
    eventType: enabled ? 'AI_ISA_ENABLED_ON_CONTACT' : 'AI_ISA_PAUSED_ON_CONTACT',
    entityType: 'contact',
    entityId: contactId,
    actorId,
    brokerageId,
    metadata: { enabled },
  })

  return { success: true }
}
