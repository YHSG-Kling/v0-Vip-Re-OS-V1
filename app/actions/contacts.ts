"use server"

import { isValidEmail, isValidPhone } from "@/lib/validations"

/**
 * app/actions/contacts.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Server actions for the CRM / Contact OS.
 *
 * Ownership:
 *   - All dedup, enrichment queue, merge, and suppression logic lives in
 *     lib/kernel/crm.ts — never duplicated here.
 *   - This file validates the actor context and delegates to kernel commands.
 *
 * Schema facts used here:
 *   - contacts.agent_id → agents.id (FK corrected in migration 114)
 *   - contacts.phone_digits → normalized digits-only for dedup
 *   - contacts.source, source_family, source_channel, source_subtype — all exist
 *   - activities table (not activity_log) for notes/timeline
 *   - lead_enrichment_queue for enrichment pipeline
 *
 * ─── TOMBSTONE (wave 14) — the /api/contacts HTTP twins ──────────────────────
 * Five unreferenced route files duplicated the functions below and were retired
 * here. Every one of them had ZERO callers in the tree (no fetch, no
 * `${baseUrl}/api/…` self-call, not in vercel.json crons, not in
 * lib/kernel/cron-dispatch.ts) and none is a webhook or a public/token-gated
 * door — they were session-auth'd CRM verbs behind the same login as this file.
 *
 *   app/api/contacts/list/route.ts          GET    → getContacts()        :95
 *   app/api/contacts/[contactId]/route.ts   GET    → getContactById()     :171
 *                                           DELETE → archiveContact()     :543
 *   app/api/contacts/create/route.ts        POST   → createContact()      :230
 *   app/api/contacts/update/route.ts        PUT    → updateContact()      :368
 *   app/api/contacts/delete/route.ts        DELETE → archiveContact()     :543
 *
 * What was MERGED before they went (nothing else was load-bearing):
 *   · /api/contacts/delete wrote an `activities` row on removal; this lane wrote
 *     only lifecycle_events, which the CRM timeline never reads. That write is
 *     now in lib/kernel/crm.ts:archiveContactRecord — see the ABSORBED note
 *     there. It also carried the fact that a contact's portal auth user SURVIVES
 *     the archive (`contact_user_id`); that is recorded too.
 *
 * What was deliberately NOT merged, and why:
 *   · /api/contacts/delete did NOT hard-delete (an earlier census said it did —
 *     re-read it: it stamped `deleted_at`, same as this lane). There was no
 *     hard-vs-soft gap to resolve.
 *   · /api/contacts/create's `["broker","admin","agent"]` role list is NARROWER
 *     than the live roster (CLAUDE.md §4 — broker_admin, broker_owner, team_lead
 *     are all missing from it) and it required `contact_type`, `contact_persona`
 *     and `timeline`, then threw all three away without passing them to the
 *     writer. A validation that discards what it validates is a defect, not a
 *     capability.
 *   · /api/contacts/update could never succeed: it passed `user.id` (users.id)
 *     as `agentId` into lib/services/contact-management.service.ts:updateContact,
 *     which filters `.eq("agent_id", …)`. agents.id and users.id are DISJOINT
 *     (CLAUDE.md §3), so ownership never matched and every call returned
 *     NotFoundError before reaching its login-provisioning branch. That branch
 *     (auth.admin.createUser on qualification) was also written against the
 *     COOKIE client, which has no admin rights. Contact-login provisioning lives
 *     in the invite core (lib/portal/portal-invite-core.ts), reached automatically
 *     for every new contact by lib/kernel/crm.ts createContactManually (wave 94).
 *   · /api/contacts/list scoped `.eq("agent_id", …)` unconditionally, so a broker
 *     saw only their own contacts through it. getContacts() applies the agent
 *     predicate only for userType "agent", and adds search + pagination.
 *
 * NOT retired: app/api/contacts/analytics/route.ts. It has no duplicate here —
 * no function in this file computes by_type / by_persona / by_status /
 * by_timeline / conversion_rate, and nothing else in the tree does either. Per
 * the orphan doctrine that is a BUILD (give it a reader), not a delete.
 */

import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity"
import type { ContactStatus } from "@/lib/contact-promotion/qualification"
// ★ ACT-AS WRITE SEAM ★ — every WRITE below gates through resolveWriteContext():
// it re-validates any impersonation grant at call time, REFUSES 'read_only'
// grants (the kernel's service-client writes would otherwise let a read-only
// act-as session mutate tenant data), and hands back the client to write
// through (cookie/RLS normally; service only under an active FULL grant).
// `actorUserId` is the REAL staff actor when impersonating — stamp it wherever
// the written table carries an audit column. New tenant writers: adopt this seam.
import { resolveWriteContext } from "@/lib/platform/acting-context"
import { syncContactToCRM } from "@/lib/crm/sync"
import { LEAD_SOURCES, normalizeLeadSource } from "@/lib/constants"
import { revalidatePath } from "next/cache"
import {
  createContactManually,
  updateContactRecord,
  archiveContactRecord,
} from "@/lib/kernel/crm"
import { getContact as getContactEnriched } from "@/lib/services/contact-management.service"
import { TEAM_LEAD_USER_TYPES } from "@/lib/auth/contact-access"
import { resolveTeamLeadContactScope, teamContactInScope, teamContactOrFilter, type TeamContactScope } from "@/lib/auth/lead-visibility"

// ─── The team lead's reach (wave 159, round Z, lane ZA2) ─────────────────────
// A team-lead seat reads this list and the detail below through the session client, so until now its reach was row security
// alone — m963, whose predicate admits a contact on the team_id stamped at conversion. After an agent moved teams the OLD
// lead still listed and searched every contact that agent had been stamped with, while the gate (lib/auth/contact-access.ts)
// refused them. Now the same seats are judged by the same scope as the gate (resolveTeamLeadContactScope, read with the
// SESSION ids) and the same rule (teamContactInScope; teamContactOrFilter is its query spelling), ANDed onto the query, so
// list, search, detail and gate agree whether or not the owner has applied m1465 (the RLS twin). A roster that cannot be read
// refuses the read in words (fail closed). Module-private: not an endpoint.
async function teamLeadContactReach(ctx: { userId: string; brokerageId: string; userType: string | null | undefined }): Promise<
  { applies: false } | { applies: true; ok: false; error: string } | { applies: true; ok: true; scope: TeamContactScope }
> {
  if (!ctx.userType || !TEAM_LEAD_USER_TYPES.has(ctx.userType)) return { applies: false }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const res = await resolveTeamLeadContactScope(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId })
  if (!res.ok) return { applies: true, ok: false, error: "Your team could not be read — your contacts are held until it can." }
  return { applies: true, ok: true, scope: res.scope }
}

// ─── getContacts ──────────────────────────────────────────────────────────────

export async function getContacts(params?: {
  status?: string
  contact_type?: string
  limit?: number
  offset?: number
  search?: string
}) {
  try {
    const { agentId, brokerageId, userType, userId } = await getAgentContext()
    const supabase = await createClient()

    // ABSORBED (wave 16) from the retired /api/dashboard/data `contacts` branch:
    // a caller who may not be told anything is REFUSED, never handed a
    // successful empty list. This used to return `{ success: true, contacts: [] }`,
    // which renders "you have no contacts" for a session that has no tenant at
    // all — and pre-rollout that is indistinguishable from the truth.
    if (!brokerageId) {
      return {
        success: false,
        error: "Your account is not linked to a brokerage yet.",
        contacts: [] as any[],
      }
    }

    const limit = Math.min(Math.max(Math.floor(params?.limit ?? 100), 1), 500)
    const offset = Math.max(Math.floor(params?.offset ?? 0), 0)
    // phone_secondary (QZ FL — owner: "phones should be included if they both are listed"): the row shows both, as the header does.
    let query = supabase
      .from("contacts")
      .select(
        "id, first_name, last_name, email, phone, phone_secondary, contact_type, contact_persona, buyer_stage, status, city, state, engagement_score, last_contacted_at, referral_potential, created_at, deleted_at, brokerage_id, agent_id, source, source_family, dnc_status, email_opt_out, sms_opt_out, phone_opt_out"
      )
      .eq("brokerage_id", brokerageId)
      .is("deleted_at", null)
      .order("last_contacted_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })

    // Agents only see their own contacts — contacts.agent_id → agents.id
    if (userType === "agent" && agentId) {
      query = query.eq("agent_id", agentId)
    }

    // A team lead sees the contacts of the teams they lead NOW — the gate's scope and rule (teamLeadContactReach above).
    const team = await teamLeadContactReach({ userId, brokerageId, userType })
    if (team.applies && !team.ok) return { success: false, error: team.error, contacts: [] as any[] }
    if (team.applies && team.ok) {
      const reach = teamContactOrFilter(team.scope)
      if (reach) query = query.or(reach)
    }

    if (params?.status) {
      query = query.eq("status", params.status)
    }

    if (params?.contact_type) {
      // ONE VOCABULARY (wave 159, lane CV — owner §3): the filter offers exactly the four types. A fifth spelling ('sphere',
      // 'past_client', 'referral_partner') matches nothing in the CHECK-bound column and supabase-js would resolve that as an
      // honest "no contacts" — so it is REFUSED, said, never an empty list. A sphere member is a TAG, not a type.
      const { isContactTypeChoice } = await import("@/lib/contact-types")
      if (!isContactTypeChoice(params.contact_type)) {
        return { success: false, error: "Contact type filter must be Buyer, Seller, Buyer and Seller, or Lifetime Customer.", contacts: [] as any[] }
      }
      query = query.eq("contact_type", params.contact_type)
    }

    // Server-side search across name, email, and phone — avoids the 100-record client cap
    if (params?.search && params.search.trim().length > 0) {
      const term = params.search.trim()
      // Strip PostgREST-breaking chars; escape SQL LIKE wildcards
      const safeTerm = term.replace(/[(),%]/g, "").replace(/_/g, "\\_")
      query = query.or(
        `first_name.ilike.%${safeTerm}%,last_name.ilike.%${safeTerm}%,email.ilike.%${safeTerm}%,phone.ilike.%${safeTerm}%,phone_secondary.ilike.%${safeTerm}%`
      )
    }

    query = query.range(offset, offset + limit - 1)

    const { data, error } = await query

    if (error) {
      return { success: false, error: error.message, contacts: [] }
    }

    return { success: true, contacts: data ?? [] }
  } catch (error: any) {
    return { success: false, error: error.message, contacts: [] }
  }
}

// ─── getContactById ───────────────────────────────────────────────────────────

export async function getContactById(contactId: string) {
  try {
    const { agentId, brokerageId, userType, userId } = await getAgentContext()
    const supabase = await createClient()

    if (!brokerageId) {
      return { success: false, error: "No brokerage context", contact: null }
    }

    let query = supabase
      .from("contacts")
      .select("*")
      .eq("id", contactId)
      .eq("brokerage_id", brokerageId)
      .is("deleted_at", null)

    if (userType === "agent" && agentId) {
      query = query.eq("agent_id", agentId)
    }

    const { data, error } = await query.maybeSingle()

    if (error) {
      return { success: false, error: error.message, contact: null }
    }
    if (!data) {
      return { success: false, error: "Contact not found", contact: null }
    }

    // A team lead opens only a contact of the teams they lead NOW — the gate's scope and rule (teamLeadContactReach above).
    const team = await teamLeadContactReach({ userId, brokerageId, userType })
    if (team.applies && !team.ok) return { success: false, error: team.error, contact: null }
    if (team.applies && team.ok && !teamContactInScope(team.scope, { agentId: data.agent_id ?? null, teamId: data.team_id ?? null })) {
      return { success: false, error: "This contact is worked by another team.", contact: null }
    }

    // Tenant already verified above (brokerage_id + agent scoping when the
    // caller is an agent). Enrich with the derived fields (transaction_count,
    // referral_count, vendor rating/service_areas) computed by
    // lib/services/contact-management.service.ts::getContact — the survivor
    // of the app/actions/crm.ts:getContactById duplicate (duplicates round 5,
    // lane 59C; tombstone at app/actions/crm.ts). Keyed on the CONTACT's OWN
    // agent_id (not the caller's), so it works for both agent and admin/broker
    // callers without re-deriving the tenant check. Best-effort: any failure
    // falls back to the plain tenant-scoped row rather than losing the read.
    if (typeof data.agent_id === "string" && data.agent_id) {
      const enriched = await getContactEnriched(contactId, data.agent_id)
      if (enriched.success && enriched.contact) {
        return { success: true, contact: enriched.contact }
      }
    }

    return { success: true, contact: data }
  } catch (error: any) {
    return { success: false, error: error.message, contact: null }
  }
}

// ─── createContact ────────────────────────────────────────────────────────────
/**
 * Delegates to createContactManually() in lib/kernel/crm.ts.
 * Dedup, enrichment queue, activity creation, and agent notification are all
 * handled by the kernel — not duplicated here.
 *
 * contacts.agent_id must be agents.id — resolved from the agents table via user_id.
 */
export async function createContact(contactData: {
  first_name: string
  last_name: string
  email?: string
  phone?: string
  city?: string
  state?: string
  zip_code?: string
  // `investor` removed 2026-08-31 (owner: "investor is a persona and not a
  // contact type") — file investors as buyer + contact_persona='investor' (m589).
  // WAVE 159 (lane 159T, OC-14): the four types — Lifetime Customer was missing from this writer.
  contact_type?: "buyer" | "seller" | "both" | "lifetime_customer"
  status?: string
  contact_persona?: string
  notes?: string
  preferred_channel?: string
  /**
   * WAVE 159 (lane 159T, R2B-07): a STAFF ATTESTATION, never the person's consent. A seat saying "they agreed" sets no
   * tcpa_consent, no consent date and no phone/SMS preference — captureContact records it as an attestation note (the one seam,
   * lib/contact-pipeline/staff-consent-attestation.ts) and the response says so (`consentRecordedAs`). The person's own consent is
   * captured only at a person-facing door, with the wording they saw.
   */
  tcpa_consent?: boolean
  source?: string
  source_family?: string
  source_channel?: string
  source_subtype?: string
  }) {
  try {
    // ACT-AS WRITE SEAM — refuses read_only impersonation before the kernel's
    // service-client write can ride an unwritable grant.
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: false, error: ctx.error }
    const { agentId, brokerageId, userId } = ctx

    if (!userId) {
      return { success: false, error: "Not authenticated" }
    }
    if (!brokerageId) {
      return { success: false, error: "No brokerage configured" }
    }
    
    // agentId from getAgentContext() is already agents.id (not users.id)
    // but verify it exists; if the context returned users.id as fallback, resolve it
    if (!agentId) {
      return { success: false, error: "No agent record found for this user" }
    }

    // ── LEAD SOURCE — THE VOCABULARY IS ENFORCED HERE, NOT IN TYPESCRIPT ──────
    // contacts.source has NO CHECK CONSTRAINT (measured live 2026-08-25; neither
    // does leads.source — its CHECKs cover source_family/source_origin only). A
    // `readonly [...]` array is erased at build time, so on a `"use server"`
    // export — a public HTTP endpoint (§4) — this is the LAST place a value can
    // be constrained at all. Until now nothing constrained it: LEAD_SOURCES had
    // two importers and zero uses, so any string in the body landed in the
    // attribution column verbatim.
    //
    // Refuses rather than folding an unrecognised value to "other": silently
    // rewriting an attribution is how a vocabulary drifts (§6). "manual" is the
    // documented default and IS in the vocabulary, so the kernel's own default
    // path passes — the trap that made wiring the old 10-value list impossible.
    const rawSource = contactData.source ?? "manual"
    const source = normalizeLeadSource(rawSource)
    // Format validation merged from the retired crm.ts / contact-management.service.ts
    // creators (wave 57): a malformed email or phone is refused BEFORE the insert
    // (the survivors of the deleted validateEmail/validatePhone aliases).
    if (contactData.email && !isValidEmail(contactData.email)) {
      return { success: false, error: "Enter a valid email address" }
    }
    if (contactData.phone && !isValidPhone(contactData.phone)) {
      return { success: false, error: "Enter a valid phone number" }
    }
    if (!source) {
      return {
        success: false,
        error: `Unknown lead source "${rawSource}". Expected one of: ${LEAD_SOURCES.join(", ")}.`,
      }
    }

    // Delegate to kernel — handles dedup, enrichment queue, activity, notification
    const result = await createContactManually({
      first_name:      contactData.first_name,
      last_name:       contactData.last_name,
      email:           contactData.email ?? null,
      phone:           contactData.phone ?? null,
      city:            contactData.city ?? null,
      state:           contactData.state ?? null,
      zip_code:        contactData.zip_code ?? null,
      contact_type:    contactData.contact_type ?? "buyer",
      status:          contactData.status ?? "new",
      contact_persona: contactData.contact_persona ?? undefined,
      notes:           contactData.notes ?? undefined,
      preferred_channel: contactData.preferred_channel ?? undefined,
      tcpa_consent:    contactData.tcpa_consent ?? false,
      actor_user_id:   userId,    // R2B-07: who attested, if the box was ticked
      agent_id:        agentId,   // agents.id — FK-correct
      brokerage_id:    brokerageId,
      source_label:    source,   // canonical — see the vocabulary gate above
    })

    if (!result.success || !result.contact) {
      return { success: false, error: result.error ?? "Failed to create contact" }
    }

    const data = result.contact

    // Non-blocking CRM sync (GHL/external CRM) — does not block the response
    void syncContactToCRM({
      firstName:   contactData.first_name,
      lastName:    contactData.last_name,
      email:       contactData.email,
      phone:       contactData.phone,
      // The type the contact was STORED with (lane CV: a requested Lifetime Customer with no closed business is stored unset).
      tags:        [(data as { contact_type?: string | null }).contact_type ?? null, contactData.status].filter(Boolean) as string[],
      source:      "kernel",
      brokerageId,
      agentId,
    }).catch(() => {})

    // TOMBSTONE (§1, wave 94) — the voided `createPortalInviteForContact({ sendMagicLink:
    // false })` call that stood here is DELETED. It wrote an invite ROW that nothing ever
    // told the contact about (no welcome, no magic link), it only ran when an email
    // existed and said nothing when one did not, and as a `void` promise it could be cut
    // off when the action returned. SURVIVOR: lib/kernel/crm.ts createContactManually —
    // the new-contact door's ONE automatic invite, through the same
    // deliverConversionWelcome the converters use. Its outcome (including a contact with
    // no email, which queues nothing) is returned below as `portalInvite` so the CRM can
    // report it.
    return {
      success: true,
      contact: data,
      isDuplicate: result.isDuplicate ?? false,
      portalInvite: result.portalInvite ?? null,
      // R2B-07: said in words, so a ticked box never reads as the person's consent. Explicit keys (undefined when there was no
      // attestation), not a conditional spread: a spread here kept the failure results from carrying `contact`, so every caller's
      // `result.contact` read failed the type-check.
      consentRecordedAs: contactData.tcpa_consent === true ? ("staff_attestation" as const) : undefined,
      consentNote: contactData.tcpa_consent === true ? "Recorded as your attestation that this person agreed to be contacted — not the person's own consent. Calls and texts still need their consent, given at a form, a call or a text." : undefined,
      // Lane CV (owner §3, 2026-12-22): Lifetime Customer is set by a recorded closed transaction, never by the add form — said, not silent.
      typeNote: contactData.contact_type === "lifetime_customer" && (data as { contact_type?: string | null }).contact_type !== "lifetime_customer"
        ? "Saved without a type: Lifetime Customer is set when a closed transaction is recorded for this person. The record is flagged for review."
        : undefined,
    }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

// ─── updateContact ────────────────────────────────────────────────────────────

// THE CONTACT EDIT DOOR (lane 159A0, owner rulings OC-4/5/6). It ran only the act-as seam, then spread ANY key the client sent into a
// service-client UPDATE pinned to the tenant alone (and the agent only for an agent seat) — a coordinator, an ISA or a portal contact
// rewrote another agent's contact, its agent, tenant and consent. Now: tenant from the SESSION; the compliance officer only through
// withComplianceWrite; every other seat judged by the ONE reach primitive and its seat's CLOSED field list
// (lib/auth/contact-access.ts authorizeContactEdit) before the service client writes; a 0-row update is a refusal (CLAUDE.md §3).
export async function updateContact(contactId: string, updates: Partial<{
  first_name: string
  last_name: string
  email: string
  phone: string
  status: string
  buyer_stage: string
  notes: string
  preferred_channel: string
  /** ISO 639-1 code (lib/video/multilingual-reel.ts LOCALE_TO_ELEVENLABS_LANGUAGE — the ONE vocabulary, §6); the agent-side counterpart of
   *  the contact's own portal preference (app/actions/portal-settings.ts updateContactProfile). Normalized in updateContactRecord. */
  preferred_language: string
  /** OC-4: the identity and contact-point fields only a compliance CORRECTION may also change (never the ordinary edit's). */
  legal_first_name: string | null; legal_middle_name: string | null; legal_last_name: string | null; preferred_name: string | null; phone_secondary: string | null; mailing_address: string | null; mailing_city: string | null; mailing_state: string | null; mailing_zip: string | null
}>, correction?: { /** OC-4: a compliance officer's edit is a correction — the contact's updated_at they edited (the version), and why. */
  expectedVersion?: string | null; reason?: string | null }) {
  try {
    // ACT-AS WRITE SEAM — see createContact.
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: false, error: ctx.error }
    const { agentId, brokerageId, userType } = ctx

    if (!brokerageId) return { success: false, error: "No brokerage context" }
    const fields = Object.keys(updates ?? {})


    // OC-4 (owner, wave 159 resume: "compliance needs to also have write capabilities to fix"): a COMPLIANCE OFFICER's change to a
    // contact is a compliance CORRECTION through the ONE compliance write (lib/auth/agent-work-oversight.ts withComplianceWrite,
    // act correct_contact_record): their CURRENT grant against the contact's office, a written reason, the version they edited
    // compared-and-set (lib/kernel/crm.ts updateContactRecord ifUpdatedAt), only the record's identity and contact-point fields —
    // never its agent, an assignment, a consent or opt-out flag, or a pipeline field — and one audit row, a refusal's included.
    const { toCanonicalRole } = await import("@/lib/security/types")
    if (toCanonicalRole(String(userType ?? "")) === "compliance_officer") {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { data: row, error: rowErr } = await svc.from("contacts").select("id, updated_at").eq("id", contactId).eq("brokerage_id", brokerageId).is("deleted_at", null).maybeSingle()
      if (rowErr) return { success: false, error: "This contact could not be read right now — nothing was changed. Try again in a moment." }
      const { withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
      const reason = String(correction?.reason ?? "").trim()
      const fixed = await withComplianceWrite<Record<string, unknown> | undefined>(svc as never, { userId: ctx.userId, brokerageId, userType }, {
        act: "correct_contact_record", target: { kind: "contact", contactId }, record: { table: "contacts", id: contactId },
        expectedVersion: correction?.expectedVersion, currentVersion: (row as { updated_at?: string | null } | null)?.updated_at ?? null, reason: reason || null, fields,
      }, async ({ expectedVersion }) => {
        const r = await updateContactRecord({ contactId, brokerageId, userType: userType ?? undefined, actorUserId: ctx.actorUserId, updates, ifUpdatedAt: expectedVersion })
        if (r.success) return { rows: 1, result: r.contact }
        if (r.matched === 0) return { rows: 0, result: undefined }
        return { error: r.error ?? "The correction could not be saved right now — nothing was changed." }
      })
      // No correction sent = the ordinary edit, which is not this seat's door: refused and pointed to the act (its failed audit row is written above).
      if (!fixed.ok) return { success: false, error: correction ? fixed.error : "A compliance officer changes a contact through Correct record on the contact's screen, with a written reason and the version you opened — it is kept on the contact's audit trail. Nothing was changed." }
      // The receipt the officer is shown — the same words the contact's audit trail keeps (who is the session; the trail names them).
      return { success: true, contact: fixed.result, receipt: { policy: "Compliance correction of a contact record", grant: grantWords(fixed.basis), reason, fields } }
    }
    // A correction is the compliance officer's alone — another seat sending one is refused, never quietly treated as an edit.
    if (correction) return { success: false, error: "Only a compliance officer makes a compliance correction — use the contact's ordinary edit. Nothing was changed." }

    // OC-5 / OC-6: WHO may write THIS contact (the ONE reach primitive) and WHICH fields their seat may write — before the service client.
    const { authorizeContactEdit } = await import("@/lib/auth/contact-access")
    const may = await authorizeContactEdit(contactId, fields)
    if (!may.ok) return { success: false, error: may.error }

    const result = await updateContactRecord({
      contactId,
      brokerageId,
      agentId: agentId ?? undefined,
      userType: userType ?? undefined,
      // lifecycle_events.actor_user_id — the REAL actor (staff when acting-as).
      actorUserId: ctx.actorUserId,
      updates,
    })
    // A resolved update that matched NO row (archived, or moved since the reach was judged) is a refusal the caller is told about.
    if (!result.success) return { success: false, error: result.matched === 0 ? "This contact was not changed — it may have been archived or changed since you opened it. Reload and try again." : result.error }

    return { success: true, contact: result.contact }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

// ─── setContactDormancy ───────────────────────────────────────────────────────

/**
 * THE dedicated 'inactive' setter — and its counterpart.
 *
 * 'inactive' (dormancy: automation stops, contact stays visible) had READERS —
 * lib/ai-isa/reengagement-policy.ts NON_ENGAGEABLE_CONTACT_STATUSES,
 * lib/lead-pipeline/reactivation-enroller.ts, stale-preapproval-reengage-runner —
 * but NO dedicated writer: the only way to park a contact was the free-form
 * status field on the edit dialog. Per the orphan doctrine (§1.2) the missing
 * half is BUILT: one verb pair, spelled from the canonical vocabulary.
 *
 * The two literals below are pinned to the vocabulary with `satisfies
 * ContactStatus` (lib/contact-promotion/qualification.ts CONTACT_STATUSES), so
 * if either member ever leaves the vocabulary this file stops compiling instead
 * of silently writing a retired spelling (§6).
 *
 * Tenancy comes from the SESSION via resolveWriteContext (§4) — never from the
 * body. The write delegates to lib/kernel/crm.ts:updateContactRecord, which
 * puts brokerage_id (and, for agents, agent_id) on the UPDATE predicate, then
 * `.select().maybeSingle()`s the result — so a wrong-tenant, not-owned or
 * already-deleted row is a COUNTED zero-row update reported as failure, never a
 * silent success (§3: a DELETE/UPDATE that matches nothing also resolves).
 *
 * Those predicates pin a TENANT and an agent seat only. Since lane 159A0 the door
 * first asks the ONE reach primitive whether THIS seat may set THIS contact's status.
 */
export async function setContactDormancy(contactId: string, dormant: boolean) {
  const DORMANT_STATUS = "inactive" satisfies ContactStatus
  const REACTIVATED_STATUS = "active" satisfies ContactStatus
  try {
    // ACT-AS WRITE SEAM — see createContact.
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: false, error: ctx.error }
    const { agentId, brokerageId, userType } = ctx

    if (!brokerageId) return { success: false, error: "No brokerage context" }
    if (!contactId) return { success: false, error: "contactId required" }
    // The same door rule as updateContact (lane 159A0): the ONE reach primitive and the seat's field list — a contact's status is
    // its record seat's (own / team / office), never an assigned coordinator's or ISA's, never a compliance officer's.
    const may = await (await import("@/lib/auth/contact-access")).authorizeContactEdit(contactId, ["status"])
    if (!may.ok) return { success: false, error: may.error }

    const result = await updateContactRecord({
      contactId,
      brokerageId,
      agentId: agentId ?? undefined,
      userType: userType ?? undefined,
      // lifecycle_events.actor_user_id — the REAL actor (staff when acting-as).
      actorUserId: ctx.actorUserId,
      updates: { status: dormant ? DORMANT_STATUS : REACTIVATED_STATUS },
    })

    if (!result.success) return { success: false, error: result.matched === 0 ? "This contact was not changed — it may have been archived since you opened it. Reload and try again." : result.error }

    // The dormant contact stays on CRM lists (dormancy is visible, unlike
    // archive) — revalidate so the status badge is honest without a reload.
    revalidatePath("/crm")

    return { success: true, contact: result.contact }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

// ─── archiveContact ───────────────────────────────────────────────────────────

/**
 * Soft-delete (archive) a contact — the ONE contact-removal door.
 *
 * WIRED (w4s1) — `app/crm/page.tsx` (contact detail header → Archive). Until now
 * the CRM had no way to remove a contact at all: this action had no caller, and
 * neither did the kernel command behind it.
 *
 * DUPLICATE — survivor is THIS function. The loser is
 * `app/actions/crm.ts:deleteContact` →
 * `lib/services/contact-management.service.ts:deleteContact`, which also soft-deletes
 * a contact by stamping `deleted_at`. That lane is kept for its barrel exports but
 * must not be used, because it is broken for the admin case and weaker throughout:
 *   · it takes a CALLER-SUPPLIED `agentId` and the service re-verifies ownership with
 *     `.eq("agent_id", agentId)`. A broker/admin archiving another agent's contact
 *     passes the gate in `app/actions/crm.ts` and is then rejected by the service —
 *     so the admin path can never succeed. This lane resolves the agent id
 *     SERVER-side from `getAgentContext()` and applies the agent predicate ONLY for
 *     `userType === "agent"`, so leadership works.
 *   · it scopes by agent, not by brokerage. This lane puts `brokerage_id` on the
 *     UPDATE predicate.
 *   · it has no `.is("deleted_at", null)` guard, so re-archiving rewrites the
 *     original archive timestamp.
 *   · it writes no lifecycle event; this lane writes CONTACT_ARCHIVED.
 * The one capability it had that this lacked — cache revalidation of the CRM
 * surfaces — is PORTED below. Its `status: 'deleted'` write is deliberately NOT
 * ported: `contacts.status` has no CHECK constraint (verified live) and every
 * reader already filters on `deleted_at IS NULL`, so a second, unconstrained
 * deletion flag is a divergence waiting to happen, not a capability.
 */
export async function archiveContact(contactId: string) {
  try {
    // ACT-AS WRITE SEAM — see createContact.
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: false, error: ctx.error }
    const { agentId, brokerageId, userType } = ctx

    if (!brokerageId) {
      return { success: false, error: "Not authenticated" }
    }
    if (!contactId) return { success: false, error: "contactId required" }
    const may = await (await import("@/lib/auth/contact-access")).authorizeContactEdit(contactId, null) // lane 159A0, OC-5/OC-6: the ONE reach primitive first — the kernel pinned only an agent seat, so any other seat of the tenant archived any contact
    if (!may.ok || may.seat !== "record") return { success: false, error: may.ok || may.code === "compliance_act" ? "Only the contact's agent, their team lead or a broker over their office can archive this contact. Nothing was changed." : may.error }

    const result = await archiveContactRecord({
      contactId,
      brokerageId,
      agentId: agentId ?? undefined,
      userType: userType ?? undefined,
      // lifecycle_events.actor_user_id — the REAL actor (staff when acting-as).
      actorUserId: ctx.actorUserId,
    })

    if (!result.success) {
      return { success: false, error: result.error }
    }

    // PORTED from the losing lane: without these the archived contact stays on the
    // cached CRM lists until the next full reload, so the UI keeps showing a record
    // the user was just told is gone.
    revalidatePath("/crm")
    // TOMBSTONE (§1.1): revalidatePath("/dashboard/crm") deleted here — /dashboard/crm
    // has no page.tsx, so it revalidated nothing. Survivor is the line above,
    // app/crm/page.tsx.

    return { success: true }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

// ─── addContactNote ───────────────────────────────────────────────────────────

/**
 * Canonical contact-note writer. Owner ruling: contact_notes is the store of
 * record — it carries is_private and author_user_id, which `activities` has no
 * column for. Every note path (CRM note box, GHL-sync path, voice assistant)
 * lands here so a note has exactly ONE row and the timeline cannot double-count.
 *
 * agentId is deliberately NOT required: contact_notes attributes to
 * author_user_id, so brokers/admins with no `agents` row can leave notes too.
 */
export async function addContactNote(contactId: string, noteText: string, isPrivate = false) {
  try {
    // ACT-AS WRITE SEAM — this was a bare cookie-client insert: under act-as the
    // staff auth.uid() has no tenant, RLS refused the row, and the refusal
    // surfaced as an error (or worse, nothing). The seam yields the right client;
    // author_user_id is stamped with the REAL actor (the staff member when
    // impersonating) so a note is never attributed to someone who didn't write it.
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: false, error: ctx.error }
    const { brokerageId } = ctx
    const supabase = ctx.db

    if (!brokerageId) {
      return { success: false, error: "Not authenticated" }
    }
    if (!noteText?.trim()) {
      return { success: false, error: "Note cannot be empty" }
    }

    // MERGED FROM app/actions/communications.ts addContactNote (wave 157, lane 157O.3 — retired there): the contact must be the
    // SESSION tenant's before a note is pinned to it (that path proved it with getContactById(contactId, brokerageId); this writer
    // only stamped the session's brokerage on the row), and the same read yields the identity the CRM mirror below needs.
    const { data: noteContact, error: noteContactError } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, email, phone, agent_id")
      .eq("id", contactId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (noteContactError) return { success: false, error: `Could not verify the contact: ${noteContactError.message}` }
    if (!noteContact) return { success: false, error: "Contact not found" }

    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId, action: "contact.note.add", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "contact", id: contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { is_private: isPrivate } }, async () => {
    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        brokerage_id:   brokerageId,
        contact_id:     contactId,
        author_user_id: ctx.actorUserId,
        body:           noteText.trim(),
        is_private:     isPrivate,
      })
      .select("id")
      .maybeSingle()

    if (error) {
      return { success: false, error: error.message }
    }

    revalidatePath("/crm")
    revalidatePath("/dashboard")

    // THE EXTERNAL-CRM MIRROR (W157-39 — the retired communications.ts path's unique capability, merged onto this writer):
    // a non-private note goes to the tenant's OWN connected CRM through lib/crm/sync.ts, with its own receipt. The note is the
    // record of fact and is already saved — a mirror that cannot run is reported beside it (crmSync), never as a failed note.
    let crmSync: import("@/lib/crm/sync").CRMNoteSyncResult | null = null
    if (data?.id) {
      try {
        const { syncContactNoteToCRM } = await import("@/lib/crm/sync")
        crmSync = await syncContactNoteToCRM({
          brokerageId, actorUserId: ctx.actorUserId, agentId: (noteContact.agent_id as string | null) ?? null,
          noteId: data.id as string, note: noteText, isPrivate,
          contact: { firstName: noteContact.first_name as string | null, lastName: noteContact.last_name as string | null, email: noteContact.email as string | null, phone: noteContact.phone as string | null },
        })
      } catch (e) {
        crmSync = { status: "failed", providerKey: "ghl", reason: `The CRM sync could not run (${(e as Error)?.message ?? "unknown"}); the note is saved here.` }
      }
    }

    return { success: true, noteId: data?.id ?? null, crmSync }
    })
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

// TOMBSTONE (duplicates round 5, lane 59C — CLAUDE.md §1, ambiguous-name rule):
//   app/actions/crm.ts:getContactById DELETED → survivor getContactById in this file,
//   which absorbed lib/services/contact-management.service.ts::getContact's rollups.

// ─── getContactEditAccess ─────────────────────────────────────────────────────

/** A grant basis as the officer reads it — the scope's own words, its record ids left out (an id is not a reason). */
const grantWords = (basis: string) => basis.replace(/\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "").trim()

/**
 * PROBE (wave 159 resume follow-up, lane 159A0) — which edit control the contact screen shows THIS seat, so no control is inert:
 *   · "edit"    — the ordinary edit (updateContact without a correction) and the fields this seat may write there;
 *   · "correct" — a compliance officer inside their CURRENT grant: the correction's fields, the record's current version (the
 *                 token the correction is compared-and-set on) and its current values to edit against;
 *   · "none"    — nothing on this contact is this seat's to change (with why).
 * Reads only, through the same rules the writes use (authorizeContactEdit; complianceCorrectionReach). Tenant from the SESSION.
 */
export async function getContactEditAccess(contactId: string): Promise<
  | { success: true; mode: "edit"; fields: string[] }
  | { success: true; mode: "correct"; fields: string[]; version: string; values: Record<string, string | null>; grant: string }
  | { success: true; mode: "none"; fields: string[]; why: string }
  | { success: false; error: string }
> {
  try {
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: true, mode: "none", fields: [], why: ctx.error }
    const { brokerageId, userType } = ctx
    if (!brokerageId || !contactId) return { success: true, mode: "none", fields: [], why: "No contact in your brokerage was named." }
    const { toCanonicalRole } = await import("@/lib/security/types")
    if (toCanonicalRole(String(userType ?? "")) === "compliance_officer") {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { complianceCorrectionReach } = await import("@/lib/auth/agent-work-oversight")
      const reach = await complianceCorrectionReach(svc as never, { userId: ctx.userId, brokerageId, userType }, "correct_contact_record", { kind: "contact", contactId })
      if (!reach.ok) return { success: true, mode: "none", fields: [], why: reach.error }
      const { data: row, error } = await svc.from("contacts").select(["id", "updated_at", ...reach.fields].join(", ")).eq("id", contactId).eq("brokerage_id", brokerageId).is("deleted_at", null).maybeSingle()
      if (error) return { success: false, error: "This contact could not be read right now — try again in a moment." }
      if (!row) return { success: true, mode: "none", fields: [], why: "That contact is not in your brokerage." }
      const r = row as unknown as Record<string, unknown>
      const values = Object.fromEntries(reach.fields.map((f) => [f, r[f] == null ? null : String(r[f])]))
      return { success: true, mode: "correct", fields: [...reach.fields], version: String(r.updated_at ?? ""), values, grant: grantWords(reach.basis) }
    }
    const { authorizeContactEdit } = await import("@/lib/auth/contact-access")
    const may = await authorizeContactEdit(contactId, null)
    return may.ok ? { success: true, mode: "edit", fields: [...may.fields] } : { success: true, mode: "none", fields: [], why: may.error }
  } catch (error: any) {
    return { success: false, error: error?.message ?? "The edit controls could not be checked." }
  }
}
