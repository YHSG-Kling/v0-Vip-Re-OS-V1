'use server'

import { readLeadDeskStats, READY_TO_ASSIGN_FILTER } from "@/app/leads/lead-desk-view"
import { LEAD_NOT_REJECTED_FILTER } from "@/app/types/lead-management"
import { createClient } from '@/lib/supabase/server'
import {
  resolveLeadVisibilityForSession,
  applyLeadRowScope,
  type LeadRowScope,
} from '@/lib/auth/lead-visibility'
import { syncContactToCRM } from '@/lib/crm/sync'
import { convertLeadToContact as kernelConvertLeadToContact } from '@/lib/kernel/crm'

// TOMBSTONE (lead-visibility consolidation): the inline `LEAD_DESK_ROLES` set is
// DELETED. The survivor is lib/auth/lead-visibility.ts:resolveLeadVisibility
// (session entry point `resolveLeadVisibilityForSession`).
//
// The policy note that stood here said team leads "never work lead rows". That
// is superseded by the owner's ruling — "if team tier subscriptions, they don't
// have a broker in the subscription so the team lead can see leads" — and the
// admission arrives with a ROW SCOPE, so it does not become brokerage-wide
// reach on a tenant that has more than one team.
//
// REMOVED FROM THIS SITE, named rather than dropped silently:
//   · 'superadmin' as a user_type comparison — measured DEAD (0 live rows hold
//     it; the platform's one superadmin is user_type='admin' with
//     platform_role='superadmin'). Platform staff keep their cross-brokerage
//     reach through the survivor's isPlatformStaffIdentity arm, which reads the
//     column that holds the answer.
//   · 'broker_admin' — not a storable user_type, so the comparison matched
//     nothing. It survives only as an input spelling inside the one roster.
//
// The caller-supplied `brokerageId` is STILL verified against the session and
// still never trusted — it is now checked against the scope the session
// resolved, which is the same rule with the team half added.

/**
 * Session-derived lead-desk gate, returning the caller's ROW SCOPE.
 *
 * `targetBrokerageId` remains an INPUT to be VERIFIED, never a source of truth:
 * a tenant actor must be acting inside the brokerage their own session resolved
 * to. Platform staff may act across brokerages (support/repair paths), which is
 * what `scope.kind === 'platform'` expresses.
 */
async function requireLeadDesk(targetBrokerageId: string): Promise<LeadRowScope> {
  const supabase = await createClient()
  const vis = await resolveLeadVisibilityForSession(supabase)
  if (!vis.allowed) {
    throw new Error(
      vis.status === 'forbidden'
        ? 'Forbidden — leads are managed at the brokerage level'
        : vis.reason,
    )
  }
  if (vis.scope.kind !== 'platform' && (!targetBrokerageId || !decideClaimedTenant({ actingBrokerageId: vis.scope.brokerageId, claimedBrokerageId: targetBrokerageId }).ok)) { // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy. The target is REQUIRED here (the callers query by it), so an absent one refuses too.
    throw new Error('Forbidden — brokerage mismatch')
  }
  return vis.scope
}

export async function listUnassignedLeads(params: {
  brokerageId: string
  limit?: number
  leadStage?: string
  motivationType?: string
}) {
  const supabase = await createClient()
  const { brokerageId, limit = 50, leadStage, motivationType } = params
  const scope = await requireLeadDesk(brokerageId)

  // THE UNASSIGNED POOL IS THE BROKERAGE'S, NOT A TEAM'S. `leads` carries no team
  // column; a lead's only link to a team is `agent_id → agents.team_id`, and an
  // unworked lead has no agent_id. So under a TRUE team scope this list is empty
  // by construction, and it is returned empty rather than being silently widened
  // to the brokerage — that widening is the failure this consolidation prevents.
  // Where the actor's team IS the whole tenant the resolver already collapsed the
  // scope to 'brokerage' and this list is fully visible, which is the owner's case.
  if (scope.kind === 'team') {
    return { success: true, leads: [], total: 0, count: 0, waiting: { ai_qualifying: 0, not_qualified: 0 } }
  }

  // THE ONE READINESS RULE (wave 159 QZ pass 11, lane YK): the panel lists the leads the assignment gate takes now — the
  // Assign button's own filter — and counts the rest in the row labels' words. The counts come from the desk's one stat.
  const desk = await readLeadDeskStats(supabase, { brokerageId, scope })
  if (!desk.ok) throw new Error(`Failed to count leads: ${desk.error}`)

  let query = supabase
    .from('leads')
    .select(`
      id,
      first_name,
      last_name,
      email,
      phone,
      source,
      lead_type,
      motivation_type,
      motivation_confidence,
      property_interest,
      lead_stage,
      enrichment_status,
      enrichment_confidence,
      created_at
    `)
    .eq('brokerage_id', brokerageId)
    .is('agent_id', null)
    .eq('is_active', true)
    .or(LEAD_NOT_REJECTED_FILTER)
    .or(READY_TO_ASSIGN_FILTER)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (leadStage) {
    query = query.eq('lead_stage', leadStage)
  }

  if (motivationType) {
    query = query.eq('motivation_type', motivationType)
  }

  const { data: leads, error } = await query

  if (error) {
    throw new Error(`Failed to list leads: ${error.message}`)
  }

  return {
    success: true,
    leads: leads || [],
    total: desk.stats.ready_to_assign,
    count: leads?.length || 0,
    waiting: { ai_qualifying: desk.stats.ai_qualifying, not_qualified: desk.stats.not_qualified }
  }
}

// DELETED — `claimLead`. It set leads.agent_id and lead_stage='claimed' with a bare
// UPDATE, had zero callers, and in a 'use server' file every export is a reachable HTTP
// endpoint: it was a live second door onto the one column the assignment policy owns.
//
// SURVIVOR: app/actions/lead-assignment/assign-lead.ts:136 `manualAssignLead` (admin-manual)
// and :102 `assignLead` (automatic). Both route through handleLeadAssigned, so the
// conversion, the LEAD_ASSIGNED / LEAD_CONVERTED_TO_CONTACT fan-out and the assignment_log
// ledger row all happen — none of which this function did. The claim ACKNOWLEDGEMENT half
// lives at lib/lead-assignment/assignment-engine.ts:195, reached through
// app/actions/lead-assignment/assign-lead.ts:226 acknowledgeLeadHandoffAction.
//
// MOVED, NOT LOST: the one check the survivor lacked — refusing a deactivated lead — was
// added to manualAssignLead before this was removed.
//
// It also contradicts the standing ruling that agents never claim leads: leads belong to
// the brokerage, and an agent receives work as a CONTACT after automatic promotion.

export async function convertLeadToContact(params: {
  leadId: string
  agentId: string
  brokerageId: string
}) {
  const supabase = await createClient()
  const { leadId, agentId, brokerageId } = params
  const scope = await requireLeadDesk(brokerageId)

  // The row scope is on the FETCH, so a team lead converting a lead outside their
  // own board gets "Lead not found" rather than a row. The brokerage equality
  // check below is kept as well: under platform scope there is no brokerage pin
  // in the scope at all, and the caller-supplied brokerageId still has to match
  // the row it names.
  const { data: lead, error: fetchError } = await applyLeadRowScope(
    supabase.from('leads').select('*').eq('id', leadId),
    scope,
  ).maybeSingle()

  if (fetchError || !lead) {
    throw new Error('Lead not found')
  }

  if (lead.brokerage_id !== brokerageId) {
    throw new Error('Lead does not belong to this brokerage')
  }

  if (!lead.agent_id) {
    throw new Error('Lead must be assigned before conversion')
  }

  // Core conversion via the single canonical kernel command, which converts through THE lossless converter
  // (lib/contact-promotion/contact-creator.ts createContactFromLead, then the history carry, the deactivation, the
  // LEAD_CONVERTED_TO_CONTACT event and the welcome — see lib/kernel/crm.ts COMMAND 6).
  // QUALIFICATION GATE (owner, round 37): the kernel command REFUSES leads the
  // AI ISA has not marked lead_stage='qualified' — a broker may convert an
  // already-qualified lead, never an unqualified one. The refusal is RETURNED
  // (not thrown) so the UI can show the real reason — production masks thrown
  // server-action messages.
  //
  // WAVE 159 QZ10 (lane QM1):
  //   · NO CONSENT IS ASSERTED HERE. This call passed `tcpaConsent: true` ("manual agent-initiated conversion asserts
  //     consent"), so every lead a broker converted landed with a TCPA consent the person never gave. A click is not the
  //     person's agreement: the contact carries exactly the consent the lead holds, and the parameter no longer exists.
  //   · THE CONTACT GOES TO THE LEAD'S ASSIGNED AGENT (leads.agent_id — the assignment policy's answer, checked present
  //     above), not to the `agentId` the browser sent: a request body never chooses whose book a person lands in.
  const assignedAgentId = lead.agent_id as string
  if (agentId && agentId !== assignedAgentId) {
    console.warn(`[lead-lifecycle] convert: the request named agent ${agentId}; the lead is assigned to ${assignedAgentId} — the contact goes to the assigned agent.`)
  }
  // LAW 5: the conversion's ledger row names WHO pressed convert — the SESSION's user (read here, never taken from the body).
  const { data: sessionUser, error: sessionUserErr } = await supabase.auth.getUser()
  if (sessionUserErr) console.warn(`[lead-lifecycle] convert: the session's user could not be read for the action ledger: ${sessionUserErr.message}`)
  const result = await kernelConvertLeadToContact({
    leadId,
    brokerageId,
    agentId: assignedAgentId,      // agents.id, from the lead row
    initiatedByUserId: sessionUser?.user?.id ?? null,
  })
  if (!result.success || !result.contactId) {
    return {
      success: false as const,
      contactId: undefined,
      portalInviteCreated: false,
      message: result.error ?? 'Failed to convert lead to contact',
    }
  }
  const contact = { id: result.contactId }

  // TOMBSTONE (wave 159 QZ10, lane QM1): an inline `leads.update({ is_active: false })` stood here — a second, partial copy
  // of the deactivation (it left ai_isa_owner on and the sequence enrollments open) and the frozen debt
  // `app/actions/lead-lifecycle.ts::convertLeadToContact::leads` in scripts/action-evidence-census-baseline.json. SURVIVOR:
  // lib/contact-promotion/lead-deactivator.ts:24 deactivateLead, which the kernel command above already runs.

  // Non-blocking CRM sync — do not fail the conversion if CRM is not configured
  void syncContactToCRM({
    firstName: lead.first_name,
    lastName: lead.last_name,
    email: lead.email ?? undefined,
    phone: lead.phone ?? undefined,
    tags: [lead.lead_type, lead.motivation_type, lead.source].filter(Boolean) as string[],
    source: lead.source ?? "lead_conversion",
    brokerageId,
    agentId: assignedAgentId,
  })

  // TOMBSTONE (§1, wave 94) — a SECOND invite stood here: createPortalInviteForContact
  // ({ sendMagicLink: false }) after kernelConvertLeadToContact. SURVIVOR:
  // lib/kernel/crm.ts convertLeadToContact → lib/contact-promotion/conversion-welcome.ts
  // deliverConversionWelcome, which already granted the invite (and carries it on the one
  // welcome email) before this line runs. The copy also bypassed the automatic door's
  // rule — it wrote an invite row for a contact with NO email, which nobody can accept.
  // What it contributed — the `portalInviteCreated` flag app/leads/page.tsx toasts — is
  // now READ from the one row the conversion wrote, so it reports what actually happened.
  let portalInviteCreated = false
  {
    const { data: inviteRow, error: inviteReadErr } = await supabase
      .from('portal_contact_invites')
      .select('id')
      .eq('contact_id', contact.id)
      .eq('brokerage_id', brokerageId)
      .maybeSingle()
    if (inviteReadErr) console.error(`[lead-lifecycle] could not read the conversion's portal invite: ${inviteReadErr.message}`)
    portalInviteCreated = !!inviteRow
  }

  // What the conversion could not carry yet (a person fact whose column one of the two tables lacks — owner packets
  // m1505–m1508) is SAID, never hidden behind "converted successfully".
  const notCarried = [...new Set((result.carry?.pending ?? []).map((p) => p.group))]
  return {
    success: true,
    contactId: contact.id,
    portalInviteCreated,
    alreadyContact: result.isDuplicate === true,
    notCarried,
    linkedToExistingContact: !!result.linkedExisting,
    message: result.linkedExisting
      ? `This person was already a contact (${result.linkedExisting.matchedBy === 'named duplicate' ? 'the duplicate check matched them' : result.linkedExisting.matchedBy === 'same email' ? 'same email address' : 'same phone number'}) — the lead was linked to that record. ` +
        `Only empty fields were filled; nothing was overwritten, every opt-out stays, and no consent was added.`
      : result.isDuplicate
      ? 'This lead was already a contact — no second contact was made.'
      : notCarried.length > 0
        ? `Lead converted to contact. Not carried yet, because one of the two records cannot hold it: ${notCarried.join('; ')}.`
        : 'Lead converted to contact successfully'
  }
}

// Imported at the foot (lane 93A) so the file:line references other files hold into this one stay true (ES imports hoist).
import { decideClaimedTenant } from "@/lib/platform/acting-context"
