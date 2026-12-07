'use server'

import { createServiceClient } from '@/lib/supabase/service'
import { getAgentContext } from '@/lib/identity/get-agent-context'
import { collectError } from '@/lib/errors/collect-error'
import { engageContact, type ISAEngagementReason } from './engage-contact'
import { secretsEqual } from '@/lib/security/constant-time' // R2C-14 rest (159X3): the ONE constant-time compare

/**
 * initiateAIISAContactEngagement
 *
 * Thin auth + tenant-scoping wrapper around the canonical contact-side
 * engagement engine (engageContact). It exists as the public entry point used
 * by the stale-contact cron, the stale-contacts dashboard, and ghost
 * re-engagement — all of which previously hit a separate email-only
 * implementation. That duplicate engine has been removed; this now delegates to
 * engageContact so every caller gets the FULL consent-aware channel toolbox —
 * an outbound AI phone CALL + ringless VOICE DROP (a consented contact, unlike an
 * unconsented lead, may be reached by voice) / sms / email / direct_mail — the
 * DNC / active-transaction / under-contract /
 * max-touches stops, and the kernel compliance gate from one place.
 *
 * AUTH: Permitted callers are
 *   1. UI/session-authed server actions (verify ctx.brokerageId matches the
 *      contact row's brokerage_id).
 *   2. Internal trusted callers (cron stale-contact-monitor — already auth'd
 *      via verifyCronAuth at the route layer — ghost-reengagement which runs
 *      inside cron, the manager tick and the no-show autopilot). Since lane 86E
 *      they must PRESENT CRON_SECRET as opts.internalSecret; the env var being
 *      set is no longer a credential (it was one any browser could satisfy).
 *
 * ── WHY `reason` IS A PARAMETER ─────────────────────────────────────────────
 *
 * It used to be the literal 'reactivation', hardcoded — and because EVERY
 * production caller reaches engageContact through this wrapper, that one literal
 * made two of the engine's six declared reasons unreachable from anywhere.
 * engageContact branches on 'ghosted' twice (the 'ghost_recovery' call purpose
 * handed to buildCallContext, and the situational voicemail's fresh hook), so
 * those branches could not execute in production no matter what the detector
 * found. The detector now reports 'stale' vs 'ghosted' per contact and the cron
 * passes it through; the default stays 'reactivation' so every existing caller
 * behaves exactly as before.
 */
export async function initiateAIISAContactEngagement(
  contactId: string,
  reason: ISAEngagementReason = 'reactivation',
  /** internalSecret — set ONLY by trusted in-process callers with no session (crons,
   *  the kernel autopilots) — CRON_SECRET. See the AUTH GATE below (lane 86E). */
  opts?: { internalSecret?: string },
): Promise<{
  success: boolean
  emailSent?: boolean
  contactId?: string
  channel?: string
  reason?: string
  error?: string
}> {
  const supabase = createServiceClient()
  // Hoisted so the catch can anchor the error row to a tenant. Every console that
  // reads automation_errors filters on brokerage_id — an unanchored row is written
  // and then invisible, which is the same outcome as not writing it.
  let brokerageId: string | null = null

  try {
    // ── AUTH GATE ────────────────────────────────────────────────────────
    // WAS: `!hasSession && !!process.env.CRON_SECRET` — the env var's PRESENCE was
    // the credential, so on every real deploy an anonymous POST to this "use
    // server" export (a public endpoint, §4) could fire outbound re-engagement at
    // ANY contact id. The sessionless caller must now PRESENT the secret (lane 86E).
    const ctx = await getAgentContext()
    const hasSession = ctx.isAuthenticated && !!ctx.brokerageId
    const cronSecret = process.env.CRON_SECRET
    const isTrustedInternal = !hasSession && !!cronSecret && !!opts?.internalSecret && secretsEqual(opts.internalSecret, cronSecret)
    if (!hasSession && !isTrustedInternal) {
      return { success: false, reason: 'Unauthorized' }
    }
    // WAVE 159 (lane 159A4 — handed over by 159A3, reengageStaleContact): THE ONE CONTACT GATE for a SESSION caller. The tenant
    // pin below admitted any signed-in seat of the tenant — an agent, a team lead of another team, one office's broker — to fire
    // outbound re-engagement (a call, a voice drop, an SMS, an email) at ANY contact of the brokerage. A session caller now
    // passes lib/auth/contact-access.ts assertCanActOnContact with a write intent first (its own agent's contact, its teams',
    // its offices'; a read-only act-as grant and non-acting platform staff refused) — before the contact read and the engine,
    // as toggleContactAIISA does. The CRON_SECRET path is unchanged (no session, a trusted in-process caller).
    if (hasSession) {
      const { assertCanActOnContact } = await import('@/lib/auth/contact-access')
      const access = await assertCanActOnContact(contactId, { intent: 'write' })
      if (!access.ok) return { success: false, reason: access.error }
    }

    // Resolve the contact's brokerage and enforce tenant scoping for session callers.
    let contactQuery = supabase
      .from('contacts')
      .select('id, brokerage_id, agent_id')
      .eq('id', contactId)
    if (hasSession && ctx.brokerageId) {
      contactQuery = contactQuery.eq('brokerage_id', ctx.brokerageId)
    }
    const { data: contact, error: contactError } = await contactQuery.maybeSingle()

    if (contactError || !contact) {
      return { success: false, reason: 'Contact not found' }
    }
    if (hasSession && ctx.brokerageId && contact.brokerage_id !== ctx.brokerageId) {
      return { success: false, reason: 'Forbidden' }
    }
    brokerageId = (contact.brokerage_id as string) ?? null
    // Converted contacts have an assigned agent; nurture runs on the contact.
    if (!contact.agent_id) {
      return { success: false, reason: 'Contact not yet assigned to agent' }
    }

    // ── DELEGATE to the canonical engine ───────────────────────────────────
    const result = await engageContact({
      contactId,
      brokerageId: contact.brokerage_id as string,
      reason,
      actorId: ctx.userId || undefined,
    })

    return {
      success: result.success,
      emailSent: result.success && result.channel === 'email',
      contactId,
      channel: result.channel,
      reason: result.reason,
      error: result.error,
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[initiateAIISAContactEngagement] Error:', message)

    await collectError({
      workflowName: 'ai_isa_contact_engagement',
      errorMessage: message,
      stack: error instanceof Error ? error.stack : undefined,
      severity: 'high',
      brokerageId: brokerageId ?? undefined,
      context: { contactId },
      client: supabase,
    })

    return { success: false, error: message }
  }
}
