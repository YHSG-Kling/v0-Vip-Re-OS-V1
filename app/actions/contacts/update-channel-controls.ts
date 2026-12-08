'use server'

/**
 * app/actions/crm/contacts/update-channel-controls.ts
 *
 * Server actions for managing per-contact channel preferences:
 *   - preferred_channel  — which channel the AI ISA should use first
 *   - social_handles     — platform handle map {facebook, instagram, linkedin, twitter}
 *   - call_stop_flag     — kill switch that blocks all inbound + outbound calls. A STAFF hold goes on here (and through
 *                          setCallStopHold, the one server door for a contact's or a lead's hold); only a staff hold comes off,
 *                          with a reason — a person's own stop is lifted only by their reply (lib/lead-intent/lead-opt-out.ts,
 *                          the call-stop rule).
 *
 * A hold on a contact also stops its lead rows that were not stopped (named on the hold, released with it).
 */

import { createServiceClient } from '@/lib/supabase/service'
import { requireCaller } from '@/lib/auth/require-caller'
import { isCrmContactStaff } from '@/lib/auth/crm-contact-staff'
import { assertCanActOnContact } from '@/lib/auth/contact-access'
import { resolveLeadVisibility, leadIdInScope } from '@/lib/auth/lead-visibility'
import {
  readCallStopOrigin, applyCallStopHold, liftCallStopHold,
  CALL_STOP_PERSON_REFUSAL, CALL_STOP_UNKNOWN_REFUSAL, CALL_STOP_REASON_REFUSAL,
  type CallStopRequest,
} from '@/lib/lead-intent/lead-opt-out'
import { revalidatePath } from 'next/cache'

// Both actions in this file were unauthenticated. updateChannelControls
// could be called by any signed-in user (or even an unauthenticated client
// via the RPC layer) to flip the call_stop_flag on ANY contact (suppressing
// their phone), change their preferred_channel, or update their social
// handles — including injecting attacker-controlled URLs that could fool
// the AI ISA into making outbound to attacker-controlled handles.
//
// Fix (wave 14): require an authenticated session + verify the contact belongs
// to the caller's brokerage before any read or mutation.
//
// ── WHAT THAT FIX STILL LEFT OPEN (wave 26, lane SEC3) ───────────────────────
//
// Tenancy was doing a role's job. This function read the caller's
// `users.brokerage_id`, read the contact's `brokerage_id`, and admitted on
// EQUALITY ALONE — there was no role test at all. `users.user_type` can hold
// `contact`, `vendor` and `lender`, and those rows carry a brokerage_id, so
// every such seat passed this gate for EVERY contact in the brokerage.
//
// On a READ that is a §5 violation. Here it is worse, because what it gates is
// a WRITE: `updateChannelControls` flips `call_stop_flag` — the kill switch that
// suppresses a contact's phone across inbound AND outbound — rewrites
// `preferred_channel`, and rewrites `social_handles`, the handle map the AI ISA
// dials out against. A vendor seat could silence another client's phone, or
// point that client's outbound at handles the vendor controls, and the only
// record would be a compliance_events row naming the vendor as `actor_role:
// 'agent'`. This is a back-office surface (the CRM contact pane and the
// communications inbox) and the roster is now asked explicitly.
//
// Three other things this gate did wrong, all of them §3:
//   · The `users` read discarded `error`. supabase-js RESOLVES a refused query,
//     so an RLS refusal of the caller's own row came back as `data: null` and
//     was reported as 'Unauthorized' — a permissions outage wearing a
//     "you aren't signed in" label. `requireCaller()` reads that error and
//     returns `reason: 'unreadable'`.
//   · The `contacts` read discarded `error` too, so a refused ownership read was
//     reported as 'Contact not found' — a clean negative, which is the one
//     answer a refusal must never be laundered into. It now has its own
//     sentence, 'Access check failed'.
//   · An unresolvable role was invisible. `requireCaller()` returns `user_type`
//     EXACTLY AS STORED — not defaulted to "agent" — and `isCrmContactStaff`
//     answers `false` to null, which is the fail-closed reading (§4).
//
// The ownership read stays on the SERVICE client on purpose: a contact in
// another tenant must come BACK so the comparison can refuse it. Read through
// RLS it would come back empty and be reported as 'Contact not found' — a
// different answer wearing the same shape.
async function authorizeContactAccess(contactId: string, intent: 'read' | 'write'): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string | null }
  | { ok: false; error: string }
> {
  // Identity and tenant from the SESSION (§4), via the survivor — never from a
  // parameter, and never from a thirty-third file-local copy of this read.
  const caller = await requireCaller()
  if (!caller.ok) {
    return { ok: false, error: caller.reason === 'unauthenticated' ? 'Unauthorized' : caller.error }
  }

  // THE TEST THAT WAS MISSING — asked BEFORE the service client is built and
  // before the first privileged read, so a refusal costs nothing and reads
  // nothing.
  if (!isCrmContactStaff(caller.userType)) return { ok: false, error: 'Forbidden' }

  const svc = createServiceClient()
  const { data: contact, error: contactError } = await svc
    .from('contacts')
    .select('brokerage_id')
    .eq('id', contactId)
    .maybeSingle()
  if (contactError) return { ok: false, error: 'Access check failed' }
  if (!contact || !contact.brokerage_id) return { ok: false, error: 'Contact not found' }
  if (contact.brokerage_id !== caller.brokerageId) return { ok: false, error: 'Forbidden' }
  // WAVE 159 resume (lane 159A3 — owner ruling OC-6, 2026-12-07: an agent has full ordinary rights over THEIR Contacts "and
  // none over another agent's"; OC-1 / OC-5 for the owner, office, team and assigned seats). The role test above says this
  // seat may work contacts at all; it never said WHOSE — so any agent of the tenant could flip the call-stop kill switch,
  // the preferred channel or the outbound social handles of ANOTHER agent's client. WHOSE is now asked of the ONE contact
  // gate (lib/auth/contact-access.ts assertCanActOnContact — the agent's own Contacts crossed through agents.user_id, the
  // owner tenant-wide, an office broker their office, a team lead their team, a coordinator / human ISA only what is
  // assigned to them, the compliance reviewer exception), with the write intent for a change and the read intent for the
  // panel's hydration. Its refusal is returned as said. (Wave 159 follow-up 2, R2B-02: for a WRITE that gate now refuses the
  // compliance officer itself, in words that point to Correct record — this door never took its basis, so it let the officer
  // clear a call stop, a preferred channel and the outbound handles of any contact in the tenant.)
  const reach = await assertCanActOnContact(contactId, { intent })
  if (!reach.ok) return { ok: false, error: reach.error }
  return { ok: true, userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType ?? null }
}

// THE LEAD SIDE of the call-stop door (wave 159 follow-up 2, lane 159A0): a lead is worked on the Lead Desk, so reach is the ONE
// lead-desk rule (lib/auth/lead-visibility.ts resolveLeadVisibility + leadIdInScope, from the SESSION) — agents never see leads
// (CLAUDE.md §5); platform staff read and never write through raw staff identity. Every refusal in words.
async function authorizeLeadHold(leadId: string): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string | null }
  | { ok: false; error: string }
> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.reason === 'unauthenticated' ? 'Unauthorized' : caller.error }
  const svc = createServiceClient()
  const vis = await resolveLeadVisibility(svc as never, { userId: caller.userId, userType: caller.userType, platformRole: caller.platformRole, brokerageId: caller.brokerageId })
  if (!vis.allowed) {
    return { ok: false, error: vis.status === 'unresolved'
      ? 'Your Lead Desk access could not be confirmed, so this lead is held until it can. Nothing was changed.'
      : 'Leads are worked on the Lead Desk, and your seat is not on it. Nothing was changed.' }
  }
  if (vis.via === 'platform_staff') return { ok: false, error: "Platform staff can only change a tenant's records while acting as the tenant with full access. Nothing was changed." }
  const judged = await leadIdInScope(svc as never, vis.scope, caller.brokerageId, leadId)
  if (!judged.ok) {
    return { ok: false, error: judged.status === 'unreadable' ? 'The lead could not be read right now — nothing was changed.'
      : judged.status === 'not_found' ? 'This lead is not in your brokerage. Nothing was changed.'
      : 'This lead is not on your Lead Desk. Nothing was changed.' }
  }
  return { ok: true, userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType ?? null }
}

export type PreferredChannel =
  | 'email'
  | 'sms'
  | 'phone'
  | 'direct_mail'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'twitter'

export interface SocialHandles {
  facebook?: string
  instagram?: string
  linkedin?: string
  twitter?: string
}

export interface UpdateChannelControlsInput {
  contactId: string
  preferredChannel?: PreferredChannel
  socialHandles?: SocialHandles
  callStopFlag?: boolean
  /** Required to LIFT a staff hold (kept on the hold's ledger row). Never lifts a person's stop. */
  callStopReason?: string
}

export interface UpdateChannelControlsResult {
  success: boolean
  error?: string
  /** A lift that needs a written reason before it can go ahead (a staff hold). */
  needsReason?: boolean
}

export async function updateChannelControls(
  input: UpdateChannelControlsInput
): Promise<UpdateChannelControlsResult> {
  const auth = await authorizeContactAccess(input.contactId, 'write')
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = createServiceClient()

  try {
    // THE CALL-STOP RULE (wave 159 follow-up 2, lane 159A0 — R2B-02). `callStopFlag: false` used to write
    // call_stop_flag=false for any seat in reach, the compliance officer included: a toggle, with no evidence the person
    // asked to hear from us again. Now it follows lib/lead-intent/lead-opt-out.ts's rule, judged BEFORE anything is written so a
    // refused lift changes nothing: a person's stop (or one whose origin cannot be told) is refused in words that say how a stop is
    // lifted; a staff hold is lifted with a written reason, ledgered. `true` stays allowed for every seat in reach — a hold.
    let stop: 'apply' | 'lift' | null = input.callStopFlag === true ? 'apply' : null
    if (input.callStopFlag === false) {
      const origin = await readCallStopOrigin(supabase as never, { subject: 'contact', id: input.contactId, brokerageId: auth.brokerageId })
      if (!origin.ok) return { success: false, error: origin.error }
      if (origin.stopped) {
        if (origin.origin !== 'staff_hold') return { success: false, error: origin.origin === 'person' ? CALL_STOP_PERSON_REFUSAL : CALL_STOP_UNKNOWN_REFUSAL }
        if (!String(input.callStopReason ?? '').trim()) return { success: false, error: CALL_STOP_REASON_REFUSAL, needsReason: true }
        stop = 'lift'
      }
    }

    const updates: Record<string, unknown> = {}

    if (input.preferredChannel !== undefined) {
      updates.preferred_channel = input.preferredChannel
    }
    if (input.socialHandles !== undefined) {
      updates.social_handles = input.socialHandles
    }

    if (Object.keys(updates).length > 0) {
    // COUNTED, not merely error-checked (§3): an UPDATE that matches NOTHING
    // also RESOLVES — `error` is null and the call is byte-identical to one that
    // worked. The gate above already proved this contact is in `auth.brokerageId`,
    // so zero rows here means the predicate refused, and reporting that as
    // "saved" would tell an agent the phone is suppressed when it is not.
    const { data: updatedContacts, error: contactError } = await supabase
      .from('contacts')
      .update(updates)
      .eq('id', input.contactId)
      .eq('brokerage_id', auth.brokerageId)
      .select('id')

    if (contactError) {
      return { success: false, error: contactError.message }
    }
    if (!updatedContacts || updatedContacts.length === 0) {
      return { success: false, error: 'Contact not found' }
    }
    }

    // The call stop itself — through the ONE rule (the hold's own ledger row records the REAL seat; the old row here said
    // actor_role 'agent' for every seat). The contact's leads follow the hold inside the kernel, counted and named on it.
    if (stop) {
      const actor = { userId: auth.userId, role: auth.userType }
      const p = { subject: 'contact' as const, id: input.contactId, brokerageId: auth.brokerageId, actor, reason: input.callStopReason ?? null }
      const done = stop === 'apply' ? await applyCallStopHold(supabase as never, p) : await liftCallStopHold(supabase as never, p)
      const saved = Object.keys(updates).length > 0 ? 'Your channel choices were saved, but ' : ''
      if (!done.ok) return { success: false, error: `${saved}${saved ? done.error.charAt(0).toLowerCase() + done.error.slice(1) : done.error}`, needsReason: done.code === 'reason_missing' || undefined }
      if (done.warning) return { success: false, error: done.warning }
    }

    // Sync preferred_channel to any associated leads (brokerage-scoped)
    if (input.preferredChannel !== undefined) {
      const { error: leadChannelError } = await supabase
        .from('leads')
        .update({ preferred_channel: input.preferredChannel })
        .eq('contact_id', input.contactId)
        .eq('brokerage_id', auth.brokerageId)
      if (leadChannelError) {
        console.error(
          `[update-channel-controls] leads.preferred_channel sync REFUSED for contact ${input.contactId} — the contact row carries the new channel and the lead row does not:`,
          leadChannelError.message,
        )
      }
    }

    // TOMBSTONE (wave 159 follow-up 2, lane 159A0): the compliance_events row this file wrote for every call-stop change — gate
    // call_stop_flag_set / call_stop_flag_removed, actor_role hardcoded 'agent' for every seat — is gone. Its survivor is the hold's
    // own ledger row, written with the REAL seat by lib/lead-intent/lead-opt-out.ts:913 applyCallStopHold / :956 liftCallStopHold
    // (holdLedgerRow: gates call_stop_hold_applied / call_stop_hold_lifted, details naming the reason and the hold lifted).

    revalidatePath(`/crm/contacts`)

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
}

/**
 * THE ONE SERVER DOOR for a staff call hold on a contact or a lead (wave 159 follow-up 2, lane 159A0). The handoffs cockpit's
 * "Remove Call Block" and the ISA console's "Compliance Hold" / "Remove Hold" wrote call_stop_flag from the BROWSER client; they call
 * this now. Tenant from the SESSION. Reach: a contact through the ONE contact gate (authorizeContactAccess above — which refuses the
 * compliance officer's write); a lead through the ONE lead-desk rule (authorizeLeadHold — agents never see leads). The change goes
 * through lib/lead-intent/lead-opt-out.ts's call-stop rule: a hold is put on only where none stood; only a STAFF hold is lifted,
 * with a written reason, ledgered; a person's stop, or one whose origin cannot be told, is refused in words that say how it is lifted.
 */
export interface SetCallStopHoldInput {
  subject: 'contact' | 'lead'
  id: string
  hold: boolean
  reason?: string
}
export interface SetCallStopHoldResult {
  success: boolean
  /** false when nothing needed to change (a hold already on; no stop to lift). */
  changed?: boolean
  error?: string
  /** The hold is a staff hold and lifting it needs a written reason — ask, then call again with `reason`. */
  needsReason?: boolean
  /** Why a lift was refused: the person's own stop, or one whose origin cannot be told. */
  refusedBecause?: 'person' | 'unknown'
}

export async function setCallStopHold(input: SetCallStopHoldInput): Promise<SetCallStopHoldResult> {
  const subject = input?.subject === 'lead' ? 'lead' : input?.subject === 'contact' ? 'contact' : null
  const id = String(input?.id ?? '')
  if (!subject || !id) return { success: false, error: 'No contact or lead was named. Nothing was changed.' }
  if (typeof input.hold !== 'boolean') return { success: false, error: 'Say whether the hold goes on or comes off. Nothing was changed.' }
  const seat = subject === 'contact' ? await authorizeContactAccess(id, 'write') : await authorizeLeadHold(id)
  if (!seat.ok) return { success: false, error: seat.error }
  const svc = createServiceClient()
  const p: CallStopRequest = { subject, id, brokerageId: seat.brokerageId, actor: { userId: seat.userId, role: seat.userType }, reason: input.reason ?? null }
  try {
    const done = input.hold === true ? await applyCallStopHold(svc as never, p) : await liftCallStopHold(svc as never, p)
    if (!done.ok) {
      return { success: false, error: done.error, needsReason: done.code === 'reason_missing' || undefined,
        refusedBecause: done.code === 'person' || done.code === 'unknown' ? done.code : undefined }
    }
    if (subject === 'contact') revalidatePath('/crm/contacts')
    return done.warning ? { success: false, changed: done.changed, error: done.warning } : { success: true, changed: done.changed }
  } catch (err: any) {
    return { success: false, error: err?.message ?? 'The call stop could not be changed right now. Nothing was changed.' }
  }
}

/**
 * WAVE 159 (lane 159F3, A0-FU-2): THE ONE SERVER DOOR that turns a contact's AI ISA back ON. Two BROWSER writes stood in its
 * place — app/dashboard/communications/handoffs/handoffs-cockpit-client.tsx handleResumeAI and app/leads/components/StaleLeadQueue.tsx
 * handleAutopilot, each a `contacts.update({ isa_reengage_allowed: true })` judged only by the row policy, leaving no evidence, and on
 * the stale LEAD queue made by whatever seat held the page. Owner rule: "ai isa's are assigned to all unless the user turns it off" —
 * so the agent who owns the contact (and the seats over that agent: team lead, office broker, owner, an assigned coordinator) may
 * turn it back on; nobody else's agent may, and the compliance officer reviews and never re-arms (the write intent refuses it).
 *   · subject 'contact': write reach over THIS contact (assertCanActOnContact, inside the survivor below).
 *   · subject 'lead'   : the Lead Desk over THIS lead first (authorizeLeadHold — agents never see leads), then the lead's contact
 *                        must ALSO be in write reach; a lead with no contact has no AI ISA switch to turn on.
 * The write itself is the existing survivor, app/actions/ai-isa/engage-contact.ts toggleContactAIISA (rows counted, both halves of
 * the switch, the accountability stamps, the lifecycle event) — not a fourth copy. A receipt is left for every attempt that reaches
 * the write. A person's own STOP (call_stop_flag / opt-outs) is a different flag and is never lifted here; the send gates still hold it.
 */
export async function resumeAiIsaForSubject(input: { subject: 'contact' | 'lead'; id: string }): Promise<{ success: boolean; error?: string }> {
  const subject = input?.subject === 'lead' ? 'lead' : input?.subject === 'contact' ? 'contact' : null
  const id = String(input?.id ?? '')
  if (!subject || !id) return { success: false, error: 'No contact or lead was named. Nothing was changed.' }
  let contactId: string = id
  let brokerageId: string
  let userId: string
  if (subject === 'lead') {
    const seat = await authorizeLeadHold(id)
    if (!seat.ok) return { success: false, error: seat.error }
    const svc = createServiceClient()
    const { data: leadRow, error: leadErr } = await svc.from('leads').select('contact_id').eq('id', id).eq('brokerage_id', seat.brokerageId).maybeSingle()
    if (leadErr) return { success: false, error: 'The lead could not be read right now — nothing was changed.' }
    const linked: string | null = (leadRow as { contact_id: string | null } | null)?.contact_id ?? null
    if (!linked) return { success: false, error: 'This lead has no contact yet, so there is no AI ISA switch to turn on. Nothing was changed.' }
    contactId = linked
    brokerageId = seat.brokerageId
    userId = seat.userId
  } else {
    const seat = await authorizeContactAccess(id, 'write')
    if (!seat.ok) return { success: false, error: seat.error }
    brokerageId = seat.brokerageId
    userId = seat.userId
  }
  const { ledgerSessionAction } = await import('@/lib/kernel/action-ledger')
  const { toggleContactAIISA } = await import('@/app/actions/ai-isa/engage-contact')
  return await ledgerSessionAction({ brokerageId, action: 'contact.ai_isa.resume', actor: { type: 'user', userId }, subject: { type: 'contact', id: contactId }, riskClass: 'LOW_RISK_WRITE', reasonCode: 'HUMAN_REQUESTED', detail: { via: subject } }, async () => toggleContactAIISA({ contactId, enabled: true }))
}

export interface ContactChannelControlsResult {
  /** false = the read did NOT happen. The three fields below mean nothing. */
  ok: boolean
  error?: string
  preferredChannel: PreferredChannel | null
  socialHandles: SocialHandles | null
  callStopFlag: boolean
  /** WHO put the call stop on (null when calls are allowed): only a 'staff_hold' can be lifted from the panel, with a reason. */
  callStopOrigin?: 'person' | 'staff_hold' | 'unknown' | null
}

// Lightweight read for UI hydration.
//
// A REFUSAL USED TO RENDER AS "CALLS ARE ALLOWED". This returned the same
// all-nulls / `callStopFlag: false` object for three completely different
// facts: the contact really has no preferences, the caller was FORBIDDEN, and
// the ownership read was REFUSED by the database. The panel then painted the
// kill switch OFF and enabled Save. For a TCPA suppression flag that is the one
// direction the failure must not fall — "nobody could check" must never render
// as "checked, and this contact may be called" (§4, fail closed).
//
// `ok` is now the discriminant, and it is the ONLY honest way to report this:
// the field being read is a boolean whose `false` is a real, meaningful value,
// so there is no in-band value left to mean "unknown".
export async function getContactChannelControls(
  contactId: string,
): Promise<ContactChannelControlsResult> {
  const auth = await authorizeContactAccess(contactId, 'read')
  if (!auth.ok) {
    return { ok: false, error: auth.error, preferredChannel: null, socialHandles: null, callStopFlag: false }
  }

  const supabase = createServiceClient()
  // `.maybeSingle()`, not `.single()`: `.single()` raises PGRST116 for zero rows,
  // which made "this contact has no row here" indistinguishable from a refused
  // read once the error is actually looked at. maybeSingle separates them.
  const { data, error } = await supabase
    .from('contacts')
    .select('preferred_channel, social_handles, call_stop_flag')
    .eq('id', contactId)
    .eq('brokerage_id', auth.brokerageId)
    .maybeSingle()

  if (error) {
    return { ok: false, error: 'Access check failed', preferredChannel: null, socialHandles: null, callStopFlag: false }
  }
  if (!data) {
    return { ok: false, error: 'Contact not found', preferredChannel: null, socialHandles: null, callStopFlag: false }
  }

  // The stop's origin (the call-stop rule's one reader): an unreadable origin is 'unknown' — never liftable from the panel.
  let callStopOrigin: 'person' | 'staff_hold' | 'unknown' | null = null
  if (data.call_stop_flag === true) {
    const origin = await readCallStopOrigin(supabase as never, { subject: 'contact', id: contactId, brokerageId: auth.brokerageId })
    callStopOrigin = origin.ok && origin.stopped ? origin.origin : 'unknown'
  }

  return {
    ok: true,
    preferredChannel: (data.preferred_channel as PreferredChannel) ?? null,
    socialHandles: (data.social_handles as SocialHandles) ?? null,
    callStopFlag: data.call_stop_flag ?? false,
    callStopOrigin,
  }
}
