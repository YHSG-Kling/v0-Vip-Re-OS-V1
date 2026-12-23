'use server'

/**
 * app/actions/ai-isa/handle-inbound-email.ts
 *
 * Handles an inbound email reply from a lead:
 *   1. Stop-response guards (shouldStopAutoResponding, max touches)
 *   2. Kernel compliance gate — correct EvaluateOutboundParams shape
 *   3. Brand voice injection into AI SDK system prompt
 *   4. AI SDK generateText reply generation
 *   5. Dispatch via preferred channel (email or fallback)
 *   6. Persist inbound + outbound messages in unified inbox (messages table)
 *   7. Qualification signal evaluation
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { generateTextRouted as generateText } from '@/lib/ai/models'
import { createServiceClient } from '@/lib/supabase/service'
import { shouldStopAutoResponding, haltEngagementForNegativeReply } from '@/lib/ai-isa/conversation-handler'
import { evaluateLeadQualification, persistQualificationSignals } from '@/lib/ai-isa/qualification-evaluator'
import { dispatchEmail } from '@/lib/providers/dispatch'
import { evaluateOutbound } from '@/lib/kernel/compliance'
import { checkMaxTouches } from '@/lib/ai-isa/isa-outreach-logger'
import { loadBrandVoicePrompt } from '@/lib/ai-isa/brand-voice-prompt'
import { buildISATools } from '@/lib/ai-isa/tools'
import { batchDataIsaTools } from '@/lib/ai-isa/batchdata-isa-tools'
import { resolveToolPersona, filterRentCastToolsForPersona, selectToolsForPersona, isToolAllowedAtAuthority } from '@/lib/ai-isa/persona-tool-policy'
import { rentCastMcpTools } from '@/lib/external/rentcast-ai-tools'
import { buildCustomerFreeTools } from '@/lib/ai-isa/customer-context-tools'
import { buildQualificationPrompt } from '@/lib/ai-isa/qualification-playbook'
import { loadContactMemoryForPrompt, contactMemoryPromptSection } from '@/lib/kernel/conversation-memory'
import { loadBrandPlaybookContext } from '@/lib/ai-isa/brand-playbook-context'
import { TENANT_ADMIN_USER_TYPES } from '@/lib/auth/resolve-user-role'
import type { MessageType, Persona } from '@/lib/kernel/types'
import { getAgentContext } from '@/lib/identity/get-agent-context'
import { secretsEqual } from '@/lib/security/constant-time' // R2C-14 rest (159X3): the ONE constant-time compare
import { fenceUntrustedSource } from '@/lib/repurpose/refurbish-idea' // the ONE untrusted-text fence (Dec 23 review C, P1-2)

/**
 * processInboundEmail
 *
 * WAVE 72A CORRECTION: the paragraph below used to claim "this entry point
 * has no in-tree caller" — stale. The caller IS wired: app/api/providers/
 * inbound/route.ts (Step 8b) calls this for every inbound message that
 * resolved to a LEAD (never a contact — Step 3 of that route matches
 * CONTACTS first, so a contact's email never reaches this lead-only path),
 * forwarding CRON_SECRET as `internalSecret` exactly as this doc always said
 * a webhook ingress should. Kept documented below because the auth model
 * itself (trusted-internal OR session) is still accurate and still the
 * contract new callers must honour.
 *
 * AUTH MODEL: invoked either from an authenticated session (e.g. an "agent
 * replies as AI" tool) or from a trusted server-to-server caller (an
 * inbound-email webhook route that has already verified the provider
 * signature, or an internal cron). We require ONE of:
 *
 *   1. A valid authenticated session whose brokerage matches the lead.
 *   2. A trusted internal call: process.env.CRON_SECRET is configured AND
 *      the caller passes `internalSecret` matching it. Any future
 *      webhook ingress should verify the provider signature at the route
 *      layer and forward CRON_SECRET in `internalSecret`.
 *
 * In both modes we still load the lead row WITH a brokerage_id filter so a
 * forged leadId cannot reach another tenant.
 */
export async function processInboundEmail(params: {
  leadId: string
  fromEmail: string
  subject: string
  body: string
  conversationId?: string
  /** Set by trusted internal callers (webhook route after sig verify, cron). */
  internalSecret?: string
}) {
  const supabase = createServiceClient()

  // ── AUTH GATE ──────────────────────────────────────────────────────────
  const cronSecret = process.env.CRON_SECRET
  const isTrustedInternal =
    !!cronSecret &&
    !!params.internalSecret &&
    secretsEqual(params.internalSecret, cronSecret)

  let callerBrokerageId: string | null = null
  // WAVE 159 (lane 159A3, §7.2 processInboundEmail): the SESSION mode admitted ANY signed-in seat of the tenant — a plain agent,
  // a vendor, a consumer — to drive a lead's inbound reply: an opt-out/DNC write, a model call and an outbound email to the
  // lead, for a lead the caller may not even see. Leads belong to the BROKERAGE and are worked on the lead desk (CLAUDE.md §5),
  // so a session caller must now be ADMITTED by lib/auth/lead-visibility.ts resolveLeadVisibility and the lead must sit in
  // that desk's row scope (leadRowInScope) — both BEFORE the sentinel, the halt, the model or the send. A read_only act-as
  // grant never sends, and platform staff send only while acting as the tenant (the contact gate's rule). Unresolved → refuse.
  let deskScope: import('@/lib/auth/lead-visibility').LeadRowScope | null = null
  if (!isTrustedInternal) {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, responded: false, error: 'Unauthorized' }
    }
    if (ctx.isImpersonating && ctx.impersonationMode !== 'full') {
      return { success: false, responded: false, error: 'A read-only support session cannot reply to a lead.' }
    }
    const { resolveLeadVisibility } = await import('@/lib/auth/lead-visibility')
    const lv = await resolveLeadVisibility(supabase as never, { userId: ctx.userId, userType: ctx.userType, brokerageId: ctx.brokerageId })
    if (!lv.allowed) {
      return { success: false, responded: false, error: lv.status === 'unresolved' ? 'The lead desk could not be verified, so nothing was sent.' : 'Leads are worked by the brokerage lead desk.' }
    }
    if (lv.via === 'platform_staff' && !ctx.isImpersonating) {
      return { success: false, responded: false, error: 'Platform staff can reply to a tenant lead only while acting as the tenant with full access.' }
    }
    deskScope = lv.scope
    callerBrokerageId = ctx.brokerageId
  }

  // ── Guard 0: negative reply / opt-out detection ───────────────────────────
  // Must run FIRST before any DB fetch or AI call. If the lead says stop,
  // halt all engagement immediately, set DNC, and notify the agent.
  let leadForDncQuery = supabase
    .from('leads')
    .select('brokerage_id, agent_id, contact_id')
    .eq('id', params.leadId)
  if (callerBrokerageId) {
    leadForDncQuery = leadForDncQuery.eq('brokerage_id', callerBrokerageId)
  }
  const { data: leadForDnc, error: leadForDncErr } = await leadForDncQuery.maybeSingle()
  if (leadForDncErr) {
    return { success: false, responded: false, error: 'The lead could not be read, so nothing was sent.' }
  }

  if (!leadForDnc) {
    return { success: false, responded: false, error: 'Lead not found' }
  }
  // FAIL CLOSED (wave 159 Dec 23, after lane AL): a lead with no brokerage is no tenant's lead. The intent classifier, its
  // instruction screen and the hold below all run only under a tenant, so a tenantless lead used to skip them and reach the reply
  // model and the send. Leads belong to the brokerage (CLAUDE.md §5); nobody's lead is answered automatically.
  if (!leadForDnc.brokerage_id) {
    return { success: false, responded: false, error: 'This lead belongs to no brokerage, so nothing was sent. A person should read it.' }
  }
  if (deskScope) {
    const { leadRowInScope } = await import('@/lib/auth/lead-visibility')
    if (!leadRowInScope(deskScope, leadForDnc as { brokerage_id: string | null; agent_id: string | null })) {
      return { success: false, responded: false, error: 'That lead is outside your lead desk.' }
    }
  }

  // ── AI SENTINEL: license-risk sentiment gate — runs BEFORE everything else ──
  // A complaint that could become a state-board or Fair-Housing complaint (lawyer,
  // "I'll report you", discrimination accusation, severe escalation) must HALT all AI
  // automation on this contact and escalate to a HUMAN BROKER before any reply, intent
  // classification, or nurture acts. This is the elevated tier ABOVE plain opt-out:
  // tier 'none' is a no-op and the normal flow continues untouched.
  if (leadForDnc?.brokerage_id) {
    try {
      const { runSentinelOnInbound } = await import('@/lib/kernel/ai-sentinel')
      const sentinel = await runSentinelOnInbound({
        leadId: params.leadId,
        text: params.body,
        brokerageId: leadForDnc.brokerage_id,
      })
      if (sentinel.tier !== 'none') {
        // License risk → halted + escalated to a human. NEVER auto-reply.
        return {
          success: true,
          responded: false,
          reason: `ai_sentinel_${sentinel.tier}_license_risk`,
        }
      }
    } catch (err) {
      // Non-blocking on the read path, but a license-risk halt is safety-critical:
      // surface the failure loudly. The downstream negative-intent + compliance gates
      // still run as defense in depth.
      console.error('[handle-inbound-email] AI Sentinel failed:', err)
    }
  }

  if (leadForDnc?.brokerage_id) {
    const halt = await haltEngagementForNegativeReply({
      leadId: params.leadId,
      body: params.body,
      brokerageId: leadForDnc.brokerage_id,
    })
    if (halt.halted) {
      // FAIL CLOSED (CLAUDE.md §4). We still stop responding either way — but if
      // the contact-side DNC write was REFUSED, the row does not carry the
      // opt-out, so this must not report `negative_reply_dnc_set`.
      if (halt.contactSuppressionError) {
        return {
          success: false,
          responded: false,
          reason: 'negative_reply_dnc_write_refused',
          error: halt.contactSuppressionError,
        }
      }
      return { success: true, responded: false, reason: 'negative_reply_dnc_set' }
    }
  }

  // ── WRITTEN CRITERIA → LIVING ALERT (text-thread ear) ─────────────────────
  // The same listener the voice sweep runs on call transcripts, on the
  // lead's WRITTEN words: if this inbound body states concrete search
  // criteria (high confidence, ≥2 concrete signals), propose ONE inactive
  // property alert (source 'text_conversation') on the approval rail.
  // Reads ONLY the lead's inbound body — never the AI's replies. Requires a
  // linked CONTACT (criteria without a buyer record to alert are just
  // chatter). Runs BEFORE the stop-responding/classifier guards so a
  // qualified or self-converting lead's stated criteria still land; deduped
  // per message body hash; best-effort — never blocks the reply path.
  if (leadForDnc?.brokerage_id) {
    try {
      const { data: leadLink } = await supabase
        .from('leads')
        .select('contact_id, agent_id')
        .eq('id', params.leadId)
        .maybeSingle()
      if (leadLink?.contact_id) {
        // property_alerts.agent_user_id carries the agent's USER id —
        // resolve from the lead's agents.id (same mapping as the voice lane).
        let alertAgentUserId: string | null = null
        if (leadLink.agent_id) {
          const { data: agentRow } = await supabase
            .from('agents').select('user_id').eq('id', leadLink.agent_id).maybeSingle()
          alertAgentUserId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
        }
        const { proposeWrittenCriteriaAlert } = await import('@/lib/buyer-search/written-criteria-alert')
        await proposeWrittenCriteriaAlert(supabase, {
          brokerageId: leadForDnc.brokerage_id,
          contactId: leadLink.contact_id,
          agentUserId: alertAgentUserId,
          messageRef: null, // no provider message id on this path — content hash dedupes
          body: params.body,
          // Wave 147 (147Z — lane 147C Outside-lane 5): the channel said, never inferred from the message ref.
          channel: "email",
        })
      }
    } catch (err) {
      console.error('[handle-inbound-email] written-criteria listener failed (non-blocking):', err)
    }
  }

  // ── Guard 1: auto-respond check ───────────────────────────────────────────
  const stopResponding = await shouldStopAutoResponding(params.leadId)
  if (stopResponding) {
    return { success: true, responded: false, reason: 'lead_qualified_or_max_exchanges' }
  }

  // ── INBOUND INTENT CLASSIFIER — the autonomy capstone ─────────────────────
  // The negative-intent halt above already returned early for opt-outs. Here, for
  // a still-engaged lead, classify the reply: a CLEAR positive intent self-routes
  // to the right converter + milestone (seller cma/appt, buyer criteria/preapproval/
  // showing, or a side-known positive reply) and the ISA goes DORMANT — no AI reply
  // needed, the canonical handoff fires its own meet-your-agent intro. AMBIGUOUS /
  // no-intent falls through to the normal nurturing AI reply below. Additive; never
  // converts on negative (already halted) or ambiguous.
  if (leadForDnc?.brokerage_id) {
    try {
      const { classifyAndRouteInbound } = await import('@/lib/ai-isa/inbound-intent-classifier')
      const routed = await classifyAndRouteInbound({
        leadId: params.leadId,
        brokerageId: leadForDnc.brokerage_id,
        message: params.body,
        subject: params.subject, // screened with the body (Dec 23 review C, P1-2) — it reaches the reply model too
      })
      // PROVENANCE IS PART OF THE REASON. `classifierSource` says which layer
      // classified (the model, or the keyword floor); `classifierDegraded` says
      // why the floor answered. A model outage now reads as an outage in the
      // logs instead of a quietly keyword-driven day, and a conversion carries
      // who decided it. A degraded bare positive is HELD by the classifier
      // (outcome 'nurtured', reason 'degraded_held') and falls through to the
      // normal nurturing reply below — never converted on a guess.
      if (routed.classifierDegraded) {
        console.warn(
          `[handle-inbound-email] intent classifier DEGRADED (${routed.classifierDegraded}) for lead ${params.leadId}: outcome=${routed.outcome} reason=${routed.reason ?? '-'} source=${routed.classifierSource}`,
        )
      }
      if (routed.outcome === 'converted') {
        return {
          success: true,
          responded: false,
          reason: `intent_converted:${routed.classified?.side}:${routed.classified?.reason}:${routed.classifierSource ?? 'unknown'}`,
          contactId: routed.contactId,
        }
      }
      if (routed.outcome === 'halted') {
        return { success: true, responded: false, reason: 'negative_reply_halted' }
      }
      // FAIL CLOSED (Dec 23 review C, P1-1): the reply path is reached ONLY on an explicit "nurtured, no conversion intent" verdict
      // (`none`, or the bare positive held while the model was down). Every other outcome — instructions in the message (the
      // classifier's screen), a refused or missing lead read, a converter that refused — used to fall through to the reply model, the
      // send and qualification on a message nobody had judged. It is held for a person instead.
      if (!(routed.outcome === 'nurtured' && (routed.reason === 'none' || routed.reason === 'degraded_held'))) {
        const instructions = routed.reason === 'instruction_held'
        await holdInboundForPerson(supabase, {
          lead: { id: params.leadId, brokerage_id: leadForDnc.brokerage_id, agent_id: leadForDnc.agent_id ?? null, contact_id: leadForDnc.contact_id ?? null },
          fromEmail: params.fromEmail, subject: params.subject, body: params.body,
          why: instructions ? 'the reply carried text written as instructions to the AI' : `the intent classifier could not judge it (${routed.reason ?? routed.outcome}${routed.error ? `: ${String(routed.error).slice(0, 200)}` : ''})`,
          // The classifier already wrote the instruction hold's activity row; every other hold writes its own here.
          writeActivity: !instructions, titleWhy: '(the classifier could not judge it)',
        })
        return { success: true, responded: false, reason: instructions ? 'held_for_person:instructions_in_message' : `held_for_person:classifier_${routed.reason ?? routed.outcome}` }
      }
    } catch (err) {
      // WAVE 159 (lane AL follow-up): FAIL CLOSED. This catch used to log and fall through to the reply path, so a classifier that
      // THREW (its screen included) let the reply model, the send and keyword qualification run on a message nobody had judged. A
      // throw now holds the message for a person: the reason is written on the lead's activity, nothing below runs.
      const why = err instanceof Error ? err.message : String(err)
      console.error('[handle-inbound-email] intent classifier failed — held for a person:', why)
      await holdInboundForPerson(supabase, {
        lead: { id: params.leadId, brokerage_id: leadForDnc.brokerage_id, agent_id: leadForDnc.agent_id ?? null, contact_id: leadForDnc.contact_id ?? null },
        fromEmail: params.fromEmail, subject: params.subject, body: params.body,
        why: `the intent classifier failed on this reply (${why.slice(0, 300)})`, writeActivity: true, titleWhy: '(the classifier failed)',
      })
      return { success: true, responded: false, reason: 'held_for_person:classifier_failed' }
    }
  }

  // ── Fetch lead with all compliance-required fields ────────────────────────
  // Re-scope by caller brokerage when session-authed (defense in depth on
  // top of Guard 0 lookup above).
  let leadQuery = supabase
    .from('leads')
    .select(
      `id, first_name, last_name, email, brokerage_id, agent_id,
       motivation_type, property_interest, budget_min, budget_max,
       timeline, lead_score, lifecycle_state, lead_type,
       contact_id, preferred_channel, call_stop_flag,
       persona, home_owner_status, dnc_status, email_opt_out`
    )
    .eq('id', params.leadId)
  if (callerBrokerageId) {
    leadQuery = leadQuery.eq('brokerage_id', callerBrokerageId)
  }
  const { data: lead } = await leadQuery.maybeSingle()

  if (!lead) {
    return { success: false, responded: false, error: 'Lead not found' }
  }

  // Resolve contact for compliance gate (KernelContact shape)
  const { data: contact } = lead.contact_id
    ? await supabase
        .from('contacts')
        .select(
          `id, first_name, last_name, email, phone,
           contact_type, persona:contact_persona, buyer_stage, home_owner_status,
           lifecycle_state, status, tcpa_consent, tcpa_consent_date,
           isa_reengage_allowed, dnc_status, brokerage_id, team_id, agent_id`
        )
        .eq('id', lead.contact_id)
        .maybeSingle()
    : { data: null }

  // ── Guard 2: kernel compliance gate — correct EvaluateOutboundParams ──────
  //
  // IDENTITY CLASS (lane 76A fixes, CLAUDE.md §3 — owner: "you made some
  // mistakes with assigning contactid with leadid"):
  //   (a) A lead-only thread used to pass `{ id: lead.id, … }` as the gate's
  //       CONTACT: evaluateOutbound then queried `contacts` by a leads.id
  //       (always empty), called hasActiveRepresentation with it, and wrote
  //       compliance_events.entity_type='contact' / entity_id=<leads.id>. The
  //       lead-side opt-out is now checked HERE against the LEAD's own columns
  //       (fail closed) and the gate receives no contact for a lead-only
  //       thread — the documented "contact omitted" mode. Once the lead is
  //       linked, the real contacts row goes in as before.
  //   (b) actorContext.userId carried lead.brokerage_id — a brokerages.id in a
  //       users.id slot. compliance_events.actor_user_id FKs users(id)
  //       (scripts/schema-fk-map.ts), so EVERY ISA-email compliance ledger row
  //       was refused (23503) and logged as "this decision is UNRECORDED". The
  //       actor is now the lead's assigned agent's users.id (agents.user_id —
  //       the one legal crossing), else a tenant admin user; no resolvable
  //       actor refuses the reply rather than forging one.
  if (!contact && (lead.dnc_status === true || lead.email_opt_out === true)) {
    return { success: false, responded: false, reason: 'compliance:lead_opted_out' }
  }

  const messageType: MessageType = 'email'
  const persona: Persona = (lead.motivation_type as Persona) ?? 'other'
  const journeyType = (lead.lead_type === 'seller' ? 'seller' : 'buyer') as 'buyer' | 'seller'

  const actorUserId = await resolveIsaActorUserId(supabase, lead.brokerage_id, lead.agent_id ?? null)
  if (!actorUserId) {
    return { success: false, responded: false, reason: 'compliance:no_actor_user_for_brokerage' }
  }

  const compliance = await evaluateOutbound({
    actorContext: {
      userId: actorUserId,
      role: 'isa',
      brokerageId: lead.brokerage_id,
    },
    journeyType,
    persona,
    messageType,
    content: params.body,
    contact: contact ?? undefined,
  })

  if (!compliance.allowed) {
    return {
      success: false,
      responded: false,
      reason: `compliance:${compliance.blockedReason ?? 'blocked'}`,
    }
  }

  // ── Guard 3: max touches ──────────────────────────────────────────────────
  const canContinue = await checkMaxTouches(params.leadId, 'lead', lead.brokerage_id)
  if (!canContinue) {
    return { success: false, responded: false, reason: 'max_touches_reached' }
  }

  // ── Load brand voice for system prompt ────────────────────────────────────
  // knowledgeQuery = the lead's actual message → the reply is grounded in the
  // brokerage's OWN uploaded knowledge base (RAG), not generic boilerplate.
  const brandVoice = await loadBrandVoicePrompt({
    brokerageId: lead.brokerage_id,
    agentId: lead.agent_id ?? null,
    knowledgeQuery: `${params.subject ?? ''} ${params.body ?? ''}`.trim(),
    // Extend the AI's knowledge to THIS contact when the lead is linked to one.
    contactId: lead.contact_id ?? undefined,
  })

  // Wave 75 — business processes/SOPs, brand KB, office hours, service
  // areas. `preloadedVoice: brandVoice` + `omitVoiceBlock: true` because
  // `brandVoice.systemBlock` is appended onto `systemPrompt` below already —
  // never restated twice in one prompt.
  const brandPlaybook = await loadBrandPlaybookContext({
    brokerageId: lead.brokerage_id,
    agentId: lead.agent_id ?? null,
    contactId: lead.contact_id ?? null,
    preloadedVoice: brandVoice,
    omitVoiceBlock: true,
    knowledgeQuery: `${params.subject ?? ''} ${params.body ?? ''}`.trim(),
  }).catch(() => null)

  // ── Conversation context from the LEAD-class ledgers ─────────────────────
  // DEAD READ REPLACED (pass 4): this used to read messages by
  // contact_id = leadId — always EMPTY, because lead ids never land in that
  // contacts-FK column. The ISA was replying with NO memory of the thread.
  // The lead's real history lives on isa_outreach_log (the ISA's sends) and
  // ai_isa_activities outcome='replied' (the lead's inbound turns) — merge
  // both chronologically and keep the last 10 turns.
  const [{ data: sentTurns }, { data: replyTurns }] = await Promise.all([
    supabase
      .from('isa_outreach_log')
      .select('subject, body_snippet, created_at')
      .eq('lead_id', params.leadId)
      .eq('channel', 'email')
      .order('created_at', { ascending: false })
      .limit(10),
    supabase
      .from('ai_isa_activities')
      .select('summary, created_at')
      .eq('lead_id', params.leadId)
      .eq('outcome', 'replied')
      .order('created_at', { ascending: false })
      .limit(10),
  ])
  const conversationMessages = [
    ...(sentTurns ?? []).map((t) => ({
      role: 'assistant' as const,
      content: [t.subject, t.body_snippet].filter(Boolean).join(' — '),
      at: t.created_at as string,
    })),
    // The lead's earlier words are untrusted too (Dec 23 review C, P1-2): a held reply is now recorded as a turn, so it is FENCED here
    // — its instruction lines dropped — and never reaches the model as a bare user turn.
    ...(replyTurns ?? []).map((t) => ({
      role: 'user' as const,
      content: t.summary ? fenceUntrustedSource(t.summary, 1000).fenced : '',
      at: t.created_at as string,
    })),
  ]
    .filter((m) => m.content)
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
    .slice(-10)
    .map(({ role, content }) => ({ role, content }))

  // Persona is DERIVED (resolveToolPersona, lib/ai-isa/persona-tool-policy.ts)
  // from the linked CONTACT's own contact_type/contact_persona/home_owner_
  // status when this lead already carries one, else the LEAD's own persona/
  // home_owner_status/lead_type — never a request body. Computed BEFORE the
  // system prompt so buildQualificationPrompt can persona-flavor its goal
  // list (lane 74B).
  const toolPersona = resolveToolPersona({
    contactType: contact?.contact_type ?? (lead.lead_type === 'seller' ? 'seller' : 'buyer'),
    contactPersona: contact?.persona ?? lead.persona ?? null,
    homeOwnerStatus: contact?.home_owner_status ?? lead.home_owner_status ?? null,
  })

  // ── Build system prompt with brand voice ──────────────────────────────────
  // TOMBSTONE (lane 74B) — the hand-rolled "Qualify leads with genuine
  // warmth… ending with one qualifying question" bullet list stood here.
  // SURVIVOR: lib/ai-isa/qualification-playbook.ts::buildQualificationPrompt
  // (CLAUDE.md §6 — one vocabulary; four surfaces hand-rolled this prose
  // independently before this lane merged them onto one builder).
  //
  // Lane 99B — memory read. A LEAD has no spine; only when this lead is linked to
  // a CONTACT (lead.contact_id) is that contact's memory read, scoped to the lead's
  // own (already tenant-checked) brokerage. A bare lead is a clean skip (null).
  const contactMemory = await loadContactMemoryForPrompt({
    contactId: lead.contact_id ?? null,
    brokerageId: lead.brokerage_id,
    client: supabase,
  })
  const memorySection = contactMemoryPromptSection(contactMemory)
  const baseSystem = [
    'You are an AI Inside Sales Agent (ISA) for a real estate brokerage.',
    'Keep replies concise (3–5 sentences max), conversational.',
    'Never reveal you are an AI unless directly asked.',
    'If the lead seems highly motivated or mentions a specific timeline, reflect urgency back.',
    'Do not make up property details, pricing, or market data.',
    'Respect TCPA, DNC, and fair housing requirements in every message.',
    '',
    ...(memorySection ? [memorySection, ''] : []),
    buildQualificationPrompt({ surface: 'isa_email', persona: toolPersona, brand: brandPlaybook, known: { memory: contactMemory?.spine ?? null } }),
    '',
    'You can take real CRM actions via tools:',
    '- escalate_to_agent: when the lead asks for a human or needs urgent attention',
    '- mark_qualification: when the lead reveals stronger or weaker buying signals',
    '- request_appointment: when the lead asks to meet, call, or tour',
    '- record_qualification: when you learn their intent, persona, property address, criteria, timeline, or financing status',
    '- mark_do_not_contact: when the lead clearly opts out (TCPA — irreversible)',
    'Call tools BEFORE generating your reply text. The reply should reflect any actions you took (e.g., "I just looped in your agent — they\'ll reach out shortly").',
  ].join('\n')

  const systemPrompt = brandVoice.systemBlock
    ? `${baseSystem}\n\nBrand voice guidance: ${brandVoice.systemBlock}`
    : baseSystem

  // ── Generate AI reply via AI SDK with kernel-validated tools ──────────────
  // Tools share a single context bound to (lead, brokerage, agent). Each
  // tool re-checks brokerage_id; mark_do_not_contact reuses the existing
  // TCPA halt path so the same notifications + sequence stops fire.
  const isaTools = await buildISATools({
    leadId: lead.id,
    brokerageId: lead.brokerage_id,
    agentId: lead.agent_id ?? null,
    inboundExcerpt: params.body.slice(0, 280),
  })

  // BatchData/RentCast property-intelligence tools (wave 71, widened lane 73B)
  // — gated: {} when BatchData's MCP is unconfigured (batchDataIsaTools
  // resolves the SAME token lib/external/batchdata-mcp.ts itself uses), so an
  // ISA conversation with no BatchData token behaves exactly as before.
  // conversationKey = leadId scopes the ordering (page-before-preview/count)
  // and per-persona spend budget to THIS lead's thread across turns.
  const batchDataTools = await batchDataIsaTools({
    brokerageId: lead.brokerage_id,
    agentId: lead.agent_id ?? null,
    persona: toolPersona,
    conversationKey: lead.id,
    contactId: lead.contact_id ?? null,
  })
  // RentCast MCP tools (wave 69), narrowed per persona (buyer: listing/valuation-
  // shaped tools; renter: rental-shaped tools; relocation: market/listing-shaped
  // tools; seller/investor/sphere: {} — persona-tool-policy.ts's rentCastEnabled).
  const rentCastTools = filterRentCastToolsForPersona(
    await rentCastMcpTools({ brokerageId: lead.brokerage_id, userId: null }),
    toolPersona,
  )
  // Free internal tools (own context, showing/call request, our own listings) —
  // lib/ai-isa/customer-context-tools.ts, shared with every other customer surface.
  const freeTools = await buildCustomerFreeTools({
    brokerageId: lead.brokerage_id,
    contactId: lead.contact_id ?? null,
    leadId: lead.id,
    agentId: lead.agent_id ?? null,
    persona: toolPersona,
  })

  // Lane 74B — cost-ranked order: free tools first, RentCast next, BatchData
  // last, and a BatchData tool a cheaper same-registry tool already covers
  // (property lookup → RentCast; comps → RentCast comps) is DROPPED — the
  // ONE selector (persona-tool-policy.ts::selectToolsForPersona), never a
  // second ordering rule per surface (§6). isaTools (escalate_to_agent,
  // mark_qualification, request_appointment, mark_do_not_contact) are CRM
  // actions, not property-data tools, so they are spread in separately.
  // Wave 98 (98C): the tenant's AUTHORITY LADDER rung for the persona agent narrows the mount.
  const { resolveAgentAuthorityLevel } = await import("@/lib/managers/autonomy-gate")
  const authorityLevel = await resolveAgentAuthorityLevel(lead.brokerage_id, "ai_isa")
  const toolRegistry = { ...freeTools, ...batchDataTools, ...rentCastTools }
  let propertyAndFreeTools = selectToolsForPersona(toolRegistry, { authorityLevel })
  // Wave 105 (105C): with a MISSION in play for this person, the tool mount comes from the compiled
  // manager context (the same selector at the manager rung ∧ the mission's authority ceiling) and
  // the compact context section rides the system prompt. No mission → the mount above stands.
  let missionSection = ""
  if (lead.contact_id) {
    const { missionInPlayFor, compileManagerContext, mountToolsFromContext } = await import("@/lib/kernel/mission-context")
    const missionId = await missionInPlayFor({ brokerageId: lead.brokerage_id, subject: { type: "contact", id: lead.contact_id } })
    if (missionId) {
      const compiled = await compileManagerContext({ brokerageId: lead.brokerage_id, missionId, manager: "ai_isa", tokenBudget: 900, toolRegistry })
      if (compiled.ok) { propertyAndFreeTools = mountToolsFromContext(compiled.context, toolRegistry); missionSection = compiled.section }
      else console.error(`[handle-inbound-email] mission context not compiled for ${missionId}: ${compiled.reason}`)
    }
  }
  const { text: replyBody } = await generateText({
    feature: 'ai_isa_response',
    // WAVE 159 (lane 159F3, R2C-06): the tenant rides the call so affordAI runs the fair-use check and ai_tool_usage books
    // the cost row against the brokerage whose lead this reply answers — without it the spend was unmetered (§5: a wrong invoice).
    brokerageId: lead.brokerage_id,
    system: missionSection ? `${systemPrompt}\n\n${missionSection}` : systemPrompt,
    // The CRM actions ride the same rung (the protective opt-out mounts at every rung).
    tools: {
      ...Object.fromEntries(Object.entries(isaTools).filter(([n]) => isToolAllowedAtAuthority(n, authorityLevel))),
      ...propertyAndFreeTools,
    },
    maxSteps: 5,
    messages: [
      {
        role: 'user',
        content: [
          `Lead: ${lead.first_name ?? 'there'} ${lead.last_name ?? ''}`.trim(),
          lead.motivation_type ? `Motivation: ${lead.motivation_type}` : '',
          lead.property_interest ? `Interest: ${lead.property_interest}` : '',
          lead.budget_min || lead.budget_max
            ? `Budget: $${lead.budget_min?.toLocaleString() ?? '?'} – $${lead.budget_max?.toLocaleString() ?? '?'}`
            : '',
          lead.timeline ? `Timeline: ${lead.timeline}` : '',
          `Lead score: ${lead.lead_score ?? 0}/100`,
        ]
          .filter(Boolean)
          .join('\n'),
      },
      ...conversationMessages,
      {
        role: 'user',
        // FENCED as data (Dec 23 review C, P1-2): the subject and body used to reach the model raw, with the CRM tools mounted.
        content: fenceUntrustedSource(`Subject: ${params.subject}\n\n${params.body}`, 8000).fenced,
      },
    ],
  })

  // ── Persist the INBOUND reply on the LEAD-class ledgers ──────────────────
  // DEAD-WRITE REPLACED (pass 3): the old messages insert wrote the LEAD id
  // into contact_id (FK contacts) with conversation_id null (NOT NULL) — it
  // could never succeed. Leads are NOT contacts: the reply lands on
  // ai_isa_activities (lead_id, outcome 'replied' — the unified inbox's lead
  // lane reads these as the lead's inbound turns) and the most recent email
  // send is stamped replied (isa_outreach_log's designed semantic).
  await recordInboundReplyTurn(supabase, { brokerageId: lead.brokerage_id, leadId: params.leadId, subject: params.subject, body: params.body })

  // ── Send reply via kernel dispatch ───────────────────────��───────�����────────
  // assembleEmail() runs inside dispatchEmail() — do NOT pre-assemble.
  const sendResult = await dispatchEmail({
    brokerageId:    lead.brokerage_id,
    agentId:        lead.agent_id ?? undefined,
    to:             lead.email,
    from:           '',
    subject:        params.subject.startsWith('Re:') ? params.subject : `Re: ${params.subject}`,
    html:           `<p>${replyBody.replace(/\n/g, '<br>')}</p>`,
    text:           replyBody,
    channelPurpose: 'conversation',
    systemSource:   'ai_isa',
    leadId:         params.leadId,
    metadata:       { source: 'ai_isa_reply' },
    // WHY (wave 100A): the ISA is answering the person's own email, not running its cadence.
    ledger:         { reasonCode: 'CONVERSATION_RESPONSE', reasonDetail: 'AI ISA reply to an inbound email' },
  })

  if (!sendResult.success) {
    return { success: false, responded: false, error: `Dispatch failed: ${sendResult.error}` }
  }

  // ── Persist the OUTBOUND reply on the LEAD-class ledger ──────────────────
  // DEAD-WRITE REPLACED (pass 3): same class as the inbound persist above.
  // isa_outreach_log is the lead-side record of truth — the unified inbox's
  // lead lane surfaces this send with the lead's name attached.
  const { logISAOutreach } = await import('@/lib/ai-isa/isa-outreach-logger')
  await logISAOutreach({
    brokerageId: lead.brokerage_id,
    agentId: lead.agent_id ?? undefined,
    entity: { entityType: 'lead', leadId: params.leadId },
    channel: 'email',
    subject: params.subject.startsWith('Re:') ? params.subject : `Re: ${params.subject}`,
    bodySnippet: replyBody.slice(0, 500),
    compliancePassed: true,
  }).catch(() => null)

  // ── Activity log — entity refs carry the lead; contact_id stays honest ────
  // THE record that the ISA replied to this lead. A lost row is a reply the
  // assistant no longer knows it sent — read the error rather than assume.
  const { error: isaReplyActivityError } = await supabase.from('activities').insert({
    contact_id: null, // leads are NOT contacts
    entity_type: 'lead',
    entity_id: params.leadId,
    brokerage_id: lead.brokerage_id,
    activity_type: 'ai_isa_conversation',
    description: `AI ISA replied to inbound email. Subject: ${params.subject}`,
    notes: JSON.stringify({ provider_key: sendResult.providerKey, source: 'ai_isa_reply', channel: 'email' }),
    created_at: new Date().toISOString(),
  })
  if (isaReplyActivityError) {
    console.error('[handleInboundEmail] ai_isa_conversation activity REJECTED — the reply is sent but unrecorded:', isaReplyActivityError.message)
  }

  // ── Qualification signals ─────────────────────────────────────────────────
  const qualificationSignals = await evaluateLeadQualification(params.leadId).catch(() => null)
  if (qualificationSignals) {
    await persistQualificationSignals(params.leadId, qualificationSignals).catch(() => null)
  }

  return {
    success: true,
    responded: true,
    providerKey: sendResult.providerKey,
    qualificationSignals,
    responsePreview: replyBody.slice(0, 200),
  }
}

/** The lead's inbound turn on the LEAD-class ledgers: ai_isa_activities outcome 'replied' (the unified inbox's lead lane reads it as
 *  the lead's inbound turn) and the replied stamp on the last email send (isa_outreach_log's designed semantic). Shared by the reply
 *  path and the hold (Dec 23 review C, P1-3) — a held reply is still a reply, and the inbox shows it. */
async function recordInboundReplyTurn(
  supabase: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; leadId: string; subject: string; body: string },
): Promise<void> {
  await sentinelWrite(supabase, supabase.from('ai_isa_activities').insert({
    brokerage_id: p.brokerageId,
    lead_id: p.leadId,
    contact_id: null, // leads are NOT contacts
    activity_type: 'email',
    channel: 'email',
    outcome: 'replied',
    summary: `${p.subject} — ${p.body}`.slice(0, 500),
    created_at: new Date().toISOString(),
  }), { table: "ai_isa_activities", flow: "ai_isa_activities_write", reason: "inbound-turn echo for the unified inbox; the reply itself is processed regardless" })
  const { data: lastSend } = await supabase
    .from('isa_outreach_log')
    .select('id')
    .eq('lead_id', p.leadId)
    .eq('channel', 'email')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (lastSend) {
    await sentinelWrite(supabase, supabase.from('isa_outreach_log')
      .update({ status: 'replied', replied_at: new Date().toISOString() })
      .eq('id', lastSend.id), { table: "isa_outreach_log", flow: "isa_outreach_log_write", reason: "replied stamp on the last send (reporting)" })
  }
}

/**
 * A held reply REACHES A PERSON (Dec 23 review C, P1-3). Every hold used to leave one `completed` activity row and nothing else: no
 * task, no message text, and the lead read as not having replied. Now: the reply is recorded as the lead's turn (the inbox shows it),
 * and ONE pending task opens through the task system for the lead's assigned agent — or, with none, the brokerage's admins (leads
 * belong to the brokerage, CLAUDE.md §5) — carrying the message as written. A replayed delivery of the same message opens no second
 * task. Nothing here sends, scores or converts; a refused task write is ledgered, never silent.
 */
async function holdInboundForPerson(
  supabase: ReturnType<typeof createServiceClient>,
  p: {
    lead: { id: string; brokerage_id: string; agent_id: string | null; contact_id: string | null }
    fromEmail: string; subject: string; body: string; why: string; writeActivity: boolean
    /** Why it was held, in the activity title: "(the classifier failed)", "(the classifier could not judge it)". */
    titleWhy: string
  },
): Promise<void> {
  const { lead } = p
  const leadId = lead.id
  await recordInboundReplyTurn(supabase, { brokerageId: lead.brokerage_id, leadId, subject: p.subject, body: p.body })
  if (p.writeActivity) {
    await sentinelWrite(supabase, supabase.from('activities').insert({
      contact_id: null, entity_type: 'lead', entity_id: leadId, brokerage_id: lead.brokerage_id,
      activity_type: 'ai_isa_inbound_nurture', title: `Inbound reply — held for a person ${p.titleWhy}`,
      description: `Held for a person: ${p.why}. It was not answered, sent to or scored automatically.`,
      status: 'completed', completed_at: new Date().toISOString(), created_at: new Date().toISOString(),
    }), { table: 'activities', flow: 'isa_inbound_hold', brokerageId: lead.brokerage_id, reason: "the hold's trace — a loss is ledgered so a held reply is never invisible" })
  }
  const { createHash } = await import('node:crypto')
  const messageTag = `inbound_held:${leadId}:${createHash('sha256').update(`${p.subject}\n${p.body}`).digest('hex').slice(0, 16)}`
  const { data: open, error: openErr } = await supabase.from('tasks').select('id')
    .eq('brokerage_id', lead.brokerage_id).eq('source', 'isa_inbound_held').contains('tags', [messageTag]).limit(1)
  if (!openErr && Array.isArray(open) && open.length > 0) return
  await sentinelWrite(supabase, supabase.from('tasks').insert({
    brokerage_id: lead.brokerage_id,
    contact_id: lead.contact_id, // contacts.id (leads.contact_id FKs contacts) — null for a lead not yet converted
    assigned_to_agent_id: lead.agent_id, // agents.id
    assignee_type: lead.agent_id ? 'agent' : 'brokerage_admin',
    title: 'Read and answer a held inbound reply',
    description: [
      `Held for a person: ${p.why}. Nothing was sent; answer it yourself.`,
      `Lead ${leadId} · from ${p.fromEmail}`,
      `Subject: ${p.subject}`,
      '',
      p.body.slice(0, 8000),
    ].join('\n'),
    status: 'pending', priority: 'high', source: 'isa_inbound_held', auto_generated: true,
    tags: ['isa_inbound_held', messageTag],
    due_date: new Date().toISOString().slice(0, 10),
  }), { table: 'tasks', flow: 'isa_inbound_hold_task', brokerageId: lead.brokerage_id, reason: "the held reply's human task — a refusal is ledgered so the hold is never invisible" })
}

/**
 * Module-private (a 'use server' file's EXPORTS are public endpoints — this is
 * deliberately not one). The users.id the ISA acts AS for the compliance ledger
 * (compliance_events.actor_user_id FKs users(id)): the lead's assigned agent
 * crossed through agents.user_id — the ONE legal agents→users crossing
 * (CLAUDE.md §3: agents.id and users.id are disjoint) — else a tenant admin of
 * the SAME brokerage (the roster is spread from TENANT_ADMIN_USER_TYPES, never
 * restated). Null when neither resolves; the caller refuses rather than forging
 * an actor.
 */
async function resolveIsaActorUserId(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  agentRecordId: string | null,
): Promise<string | null> {
  if (agentRecordId) {
    const { data: agentRow } = await supabase
      .from('agents').select('user_id').eq('id', agentRecordId).eq('brokerage_id', brokerageId).maybeSingle()
    const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
    if (userId) return userId
  }
  const { data: adminRow } = await supabase
    .from('users').select('id')
    .eq('brokerage_id', brokerageId)
    .in('user_type', [...TENANT_ADMIN_USER_TYPES])
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return (adminRow as { id?: string } | null)?.id ?? null
}
