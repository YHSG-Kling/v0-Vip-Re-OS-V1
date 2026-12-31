/**
 * lib/kernel/crm.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * LAYER 0 — Canonical CRM commands for the Contact OS.
 *
 * Ownership rules:
 *   - ONLY this file writes the dedup / merge decision to contacts.
 *   - contact_suppression_list is written by lib/kernel/compliance/check-suppression.ts
 *     `addSuppression` — NOT by this file. The rule that used to stand here named
 *     `applyContactSuppressionState()`, which had zero callers and has been deleted
 *     as a duplicate (tombstone at COMMAND 14 below).
 *   - ONLY this file writes to lead_enrichment_queue for contact-triggered enrichment.
 *   - ONLY this file writes lead_deduplication_log rows.
 *   - Server actions call these commands — they do not duplicate the logic.
 *
 * Schema FK rules (from live schema):
 *   - contacts.agent_id → agents.id  (NOT users.id — always resolve via agents table)
 *   - contacts.id is the canonical contact PK (NOT contact_id, which is a legacy alias)
 *   - contacts.source, source_family, source_channel, source_subtype — all exist
 *   - leads.contact_id → contacts.id for lead-to-contact linkage
 *   - lead_deduplication_log.duplicate_of_contact_id → contacts.id
 *   - activities table (NOT activity_log) for timeline entries
 *   - notifications table for agent notifications (not a separate notify table)
 *
 * All queries use maybeSingle(), not single(). Never throws — returns structured results.
 * All IDs passed in are string (UUID). No number IDs.
 * All events use KernelEvent enum values — no string literals.
 */

// NOT A "use server" MODULE (lane S1, 2026-09-02). The directive that stood here,
// below the header where use-server-export-guard's raw-line-3 check never looked,
// published all thirteen commands as Server Actions callable by action id, with
// zero session tokens in the file and the tenant taken from `brokerage_id` /
// `brokerageId` parameters on the service client (§4). Every real caller gates
// first and passes the SESSION's tenant: app/actions/contacts.ts
// (resolveWriteContext), app/actions/transactions.ts (getAgentContext), the
// widget route (tenant from the minted chat_sessions row), and the server-only
// kernel barrel. The module already reached `server-only` through ./emit; it is
// now declared here so the boundary guards read it off this file directly.
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import "server-only"

import { createServiceClient } from "@/lib/supabase/service"
import { statusForNewContact } from "@/lib/contact-promotion/qualification"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"

// ─── INPUT / OUTPUT CONTRACTS ─────────────────────────────────────────────────

/** Normalized phone: digits only, no spaces/dashes/parens */
function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "")
}

/** Normalized email: lowercased and trimmed */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export interface ContactSourceAttribution {
  source?: string           // e.g. 'website_form', 'open_house', 'referral'
  source_family?: string    // e.g. 'organic', 'paid', 'referral'
  source_channel?: string   // e.g. 'email', 'social', 'direct'
  source_subtype?: string   // e.g. 'google_ads', 'zillow', 'sphere'
  campaign_attribution_id?: string
  source_agent_id?: string  // agent who sourced this contact
}

export interface CreateContactParams {
  first_name: string
  last_name: string
  email?: string | null
  phone?: string | null
  city?: string | null
  state?: string | null
  zip_code?: string | null
  // `investor` removed 2026-08-31 (owner: "investor is a persona and not a
  // contact type") — an investor is a buyer with contact_persona='investor'.
  // `lender` removed 2026-09-01: the live contacts_contact_type_check refuses
  // it (23514, which supabase-js resolves silently — the insert at createContact
  // below would just lose the row). No caller passed it (app/actions/contacts.ts,
  // app/actions/transactions.ts, app/api/widget/live-agent-request all narrow
  // further), but this type is exported through the kernel barrel
  // (lib/kernel/index.ts), so leaving it invited the next caller to write a row
  // Postgres kills. A lender is vendors.category='lender' /
  // users.user_type='lender', never a contact_type.
  // WAVE 159 (lane 159T, OC-14): the four types. `vendor` stood here — a vendor is never a consumer contact.
  contact_type?: "buyer" | "seller" | "both" | "lifetime_customer"
  status?: string
  contact_persona?: string
  notes?: string
  preferred_channel?: string
  /** R2B-07: a SEAT's tick is a staff attestation (captureContact records it; never tcpa_consent). */
  tcpa_consent?: boolean
  /** users.id of the signed-in seat making this create — named on a staff attestation. */
  actor_user_id?: string | null
  /** agents.id — NOT users.id */
  agent_id: string
  brokerage_id: string
  team_id?: string
  source?: ContactSourceAttribution
}

export interface CRMContactResult {
  success: boolean
  contact?: Record<string, unknown>
  contactId?: string
  isDuplicate?: boolean
  mergedIntoId?: string
  error?: string
  /**
   * The automatic portal invite's outcome on the NEW-contact door (createContactManually,
   * wave 94). `granted:false` with a reason ("no_email_on_file", "no_assigned_agent", …)
   * is the REPORT the ruling asks for — the caller surfaces it, nothing is hidden.
   */
  portalInvite?: { granted: boolean; reason: string; warnings: string[] }
  /** updateContactRecord: 0 when the update RESOLVED but matched no row (CLAUDE.md §3 — counted, never read as success). */
  matched?: number
}

export interface DeduplicateResult {
  isDuplicate: boolean
  existingContactId?: string
  matchField?: "email" | "phone" | "both"
  matchScore?: number
}

/* `SuppressionStateParams` was the input type of `applyContactSuppressionState`
 * and went with it (tombstone at COMMAND 14). The live shape is the inline
 * parameter object of `addSuppression`,
 * lib/kernel/compliance/check-suppression.ts:578. */

export interface CRMResult {
  success: boolean
  error?: string
  data?: Record<string, unknown>
}

// ─── COMMAND 1: resolveCanonicalPerson ────────────────────────────────────────
/**
 * Checks for a dedup match on normalized email and/or phone.
 * Returns the existing contact ID if a match is found — caller decides merge vs update.
 */
export async function resolveCanonicalPerson(params: {
  email?: string | null
  phone?: string | null
  brokerageId: string
}): Promise<DeduplicateResult> {
  const supabase = createServiceClient()

  const orClauses: string[] = []
  if (params.email) {
    const normalized = normalizeEmail(params.email)
    orClauses.push(`email.eq.${normalized}`)
  }
  if (params.phone) {
    const digits = normalizePhone(params.phone)
    if (digits.length >= 7) {
      orClauses.push(`phone_digits.eq.${digits}`)
    }
  }

  if (orClauses.length === 0) {
    return { isDuplicate: false }
  }

  const { data, error } = await supabase
    .from("contacts")
    .select("id, email, phone_digits")
    .eq("brokerage_id", params.brokerageId)
    .is("deleted_at", null)
    .or(orClauses.join(","))
    .limit(1)
    .maybeSingle()

  // supabase-js RESOLVES a refusal (CLAUDE.md §3): a refused dedupe read used to read as "not a duplicate" and the caller
  // then created a second contact for the same person. A read that could not run refuses — never "no match" (wave 150, lane 150PU finding).
  if (error) throw new Error(`resolveCanonicalPerson: contacts dedupe read refused — ${error.message}`)

  if (!data) {
    return { isDuplicate: false }
  }

  const matchedEmail = params.email && data.email === normalizeEmail(params.email)
  const matchedPhone = params.phone && data.phone_digits === normalizePhone(params.phone)

  return {
    isDuplicate: true,
    existingContactId: data.id as string,
    matchField:
      matchedEmail && matchedPhone
        ? "both"
        : matchedEmail
        ? "email"
        : "phone",
    matchScore: matchedEmail && matchedPhone ? 100 : 80,
  }
}

// ─── COMMAND 2: mergeOrUpdateContactIfDuplicate ───────────────────────────────
/**
 * If a duplicate is found, update the existing contact with any non-null new fields
 * and write a dedup log row. Returns the existing contact with merged data.
 */
export async function mergeOrUpdateContactIfDuplicate(params: {
  existingContactId: string
  updates: Partial<{
    first_name: string
    last_name: string
    email: string
    phone: string
    contact_type: string
    status: string
    source: string
    source_family: string
    source_channel: string
    source_subtype: string
    campaign_attribution_id: string
  }>
  brokerageId: string
  rawRecordId?: string
}): Promise<CRMContactResult> {
  const supabase = createServiceClient()
  const now = new Date().toISOString()

  // Only apply non-null updates that would enrich the existing record
  const mergeUpdates: Record<string, unknown> = { updated_at: now }
  for (const [key, val] of Object.entries(params.updates)) {
    if (val != null && val !== "") {
      mergeUpdates[key] = val
    }
  }

  // (phone_digits is derived by the database from phone — see createContactManually.)

  const { data, error } = await supabase
    .from("contacts")
    .update(mergeUpdates)
    .eq("id", params.existingContactId)
    .eq("brokerage_id", params.brokerageId)
    .select()
    .maybeSingle()

  if (error || !data) {
    return { success: false, error: error?.message ?? "Merge update failed" }
  }

  // Write dedup log
  await sentinelWrite(supabase, supabase.from("lead_deduplication_log").insert({
    brokerage_id: params.brokerageId,
    duplicate_of_contact_id: params.existingContactId,
    raw_record_id: params.rawRecordId ?? null,
    // lead_deduplication_log.action_taken says 'merged'.
    action_taken: "merged",
    match_score: 90,
    // lead_deduplication_log.stage is (pre_enrichment|post_enrichment|
    // viability_gate|lead_creation) — the point in the pipeline, not the
    // record kind. This dedupe happens as the record is created.
    stage: "lead_creation",
    created_at: now,
  }), { table: "lead_deduplication_log", flow: "lead_deduplication_log_write", reason: "dedup audit row; the merge itself landed" })

  // PERSON IDENTITY — R2 (wave 102.1, lane 102E). This verdict says "the incoming record IS
  // <existingContactId>" (match_score 90 above). It is mirrored onto the SURVIVOR contact's person
  // (lib/kernel/person-identity.ts resolveSurvivorPerson: its existing evidence, else a person keyed
  // on the surviving row's own identity — never a second person on the incoming spelling): the
  // contact (dedup_match, 0.9) and, when a raw row was the input, that raw row. CONTACT_MERGED below
  // is the chokepoint's event. Best-effort: the merge already landed and is never un-reported.
  try {
    const { resolveSurvivorPerson, linkPersonEvidence } = await import("@/lib/kernel/person-identity")
    const survivorRow = data as { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null }
    const person = await resolveSurvivorPerson(supabase, {
      brokerageId: params.brokerageId,
      survivor: { entityType: "contact", entityId: params.existingContactId },
      survivorIdentity: { firstName: survivorRow.first_name ?? null, lastName: survivorRow.last_name ?? null, email: survivorRow.email ?? null, phone: survivorRow.phone ?? null },
      recordIdentity: { firstName: params.updates.first_name ?? null, lastName: params.updates.last_name ?? null, email: params.updates.email ?? null, phone: params.updates.phone ?? null },
    })
    if (!person.ok) {
      if (person.reason !== "no_identity_anchor") console.warn(`[crm] person identity not resolved on manual dedup: ${person.reason}`)
    } else {
      const common = { brokerageId: params.brokerageId, personId: person.personId, source: "crm_manual_dedup", actor: { type: "system" as const, userId: null }, identity: person.identity, existingEvent: KernelEvent.CONTACT_MERGED }
      const links = [
        linkPersonEvidence(supabase, { ...common, entityType: "contact", entityId: params.existingContactId, matchMethod: "dedup_match", matchScore: 0.9, detail: { stage: "lead_creation", action_taken: "merged", raw_record_id: params.rawRecordId ?? null, via: person.via } }),
        ...(params.rawRecordId ? [linkPersonEvidence(supabase, { ...common, entityType: "raw_scraped_lead", entityId: params.rawRecordId, matchMethod: "dedup_match", matchScore: 0.9, detail: { stage: "lead_creation", duplicate_of_contact_id: params.existingContactId } })] : []),
      ]
      for (const r of await Promise.all(links)) if (!r.ok) console.warn(`[crm] person evidence not recorded on manual dedup: ${r.reason}`)
    }
  } catch (err) {
    console.warn("[crm] person identity threw on manual dedup (merge unaffected):", err instanceof Error ? err.message : String(err))
  }

  // Lifecycle event
  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType: "contact",
    entityId: params.existingContactId,
    event: KernelEvent.CONTACT_MERGED,
    brokerageId: params.brokerageId,
    createdAt: now,
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  return {
    success: true,
    contact: data as Record<string, unknown>,
    contactId: data.id as string,
    isDuplicate: true,
    mergedIntoId: params.existingContactId,
  }
}

// ─── COMMAND 3: createOrUpdateContactFromDirectIntake ────────────────────────
/**
 * The CRM's STAFF create (createContactManually: the CRM add dialog, the transaction sheet, the widget callback). The lead desk's
 * manual conversion no longer rides it (wave 159 QZ10: it converts through contact-creator.ts createContactFromLead; COMMAND 6).
 *
 * WAVE 148 (148Z — owner ruling 4 "all seven doors on the same door"; lane 148B Still open 1): THE DEDUPE AND THE INSERT RIDE
 * THE ONE DOOR. TOMBSTONE: this command kept its own `resolveCanonicalPerson` dedupe, its own `mergeOrUpdateContactIfDuplicate`
 * overwrite-merge and its own `.from("contacts").insert(...)`. SURVIVOR: lib/contact-pipeline/contact-capture.ts captureContact
 * (contract C8, injected-client form), called with `staffCreate: true` (a staff create may file a person by name alone, always
 * dedupes — never the lead-conversion fast path) and `skipAutoAssign: true` (the owner is the one the staff chose, exactly as
 * before). The one door's merge is fill-if-empty with conflicts kept in notes — prior history preserved, the first touch wins.
 *
 * What this command still owns, AFTER the one door (preserved, in order): the CONTACT_CREATED kernel emit (lifecycle row +
 * reactor fan-out — the concierge spawn), the intake activity that starts the timeline, the enrichment queue and the agent
 * notification. The one door's own fan-out, welcome, portal invite and enrichment are stubbed for this call: the CONTACT_CREATED
 * emit below is this door's event, createContactManually runs the ONE welcome + portal invite (deliverConversionWelcome) for a
 * new row, and enrichContactAfterIntake queues the enrichment — so nothing is sent or queued twice.
 *
 * resolveCanonicalPerson / mergeOrUpdateContactIfDuplicate stay exported through the kernel barrel (lib/kernel/index.ts) and
 * named by scripts/person-identity-guard.ts' R2 census; they are no longer reached from here.
 */
export async function createOrUpdateContactFromDirectIntake(
  params: CreateContactParams
): Promise<CRMContactResult> {
  const supabase = createServiceClient()
  const email_normalized = params.email ? normalizeEmail(params.email) : null
  const CAPTURE_CHANNELS = new Set(["phone", "email", "sms"])

  // ── 1+2. THE ONE DOOR: dedupe before insert, then merge (fill-if-empty) or create ──────────────────────────────────────
  let captured: { contactId: string; action: "created" | "merged" }
  try {
    const { captureContact } = await import("@/lib/contact-pipeline/contact-capture")
    const none = async () => undefined
    captured = await captureContact(
      {
        brokerageId:   params.brokerage_id,
        ownerAgentId:  params.agent_id ?? null,     // agents.id — the owner the staff chose
        skipAutoAssign: true,
        staffCreate:   true,
        source:        params.source?.source ?? "manual",
        first_name:    params.first_name,
        last_name:     params.last_name,
        email:         email_normalized,
        phone:         params.phone ?? null,
        city:          params.city ?? null,
        state:         params.state ?? null,
        zip_code:      params.zip_code ?? null,
        contact_type:  params.contact_type ?? "buyer",
        // OWNER RULING, verbatim: "invitation from a lead converting to a contact makes sense for status qualified but any
        // other new contacts coming in from forms, lead magnets, other real estate sites, etc. haven't been qualified yet."
        // `params.status` is caller-supplied through a "use server" export (§4) — a forged 'qualified' is refused here, and
        // 'qualified' is stamped in exactly one place (lib/portal/portal-invite-core.ts stampQualifiedIfLeadConverted).
        // CREATE-only on the one door: a merge never changes the existing contact's status.
        status:        statusForNewContact(params.status, "new"),
        contact_persona: params.contact_persona ?? null,
        notes:         params.notes ?? null,
        preferred_channel: params.preferred_channel && CAPTURE_CHANNELS.has(params.preferred_channel)
          ? (params.preferred_channel as "phone" | "email" | "sms") : null,
        // R2B-07: a staff create's consent is the SEAT's attestation — captureContact records it as one (never tcpa_consent) and
        // routes it through the one staff-attestation seam. No consent wording is supplied here: a seat has none of the person's.
        tcpa_consent:  params.tcpa_consent ?? false,
        attestedByUserId: params.actor_user_id ?? null,
        teamId:       params.team_id ?? null,
        source_family: params.source?.source_family ?? null,
        source_channel: params.source?.source_channel ?? null,
        source_subtype: params.source?.source_subtype ?? null,
        campaign_attribution_id: params.source?.campaign_attribution_id ?? null,
        creatorUserId: params.source?.source_agent_id ?? null,   // contacts.source_agent_id (users) — who sourced it
      },
      {
        client: supabase, effects: { notify: none as never, welcome: none, portalInvite: none, enrich: async () => {} },
        // WAVE 159 (lane 159T, R2B-07 — P0): a STAFF create acts for a signed-in seat, so a dedupe match is merged only onto a
        // contact that seat may WRITE (the ONE reach primitive). Anything else is refused before the matched row is touched —
        // "already in the brokerage, on a record you cannot edit" — and nothing of the other contact is returned.
        mayMerge: async (existingContactId: string) => {
          const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
          return (await assertCanActOnContact(existingContactId, { intent: "write" })).ok
        },
      },
    )
  } catch (e) {
    const { CAPTURE_MERGE_WITHHELD, CAPTURE_ROUTED_TO_PARTNER } = await import("@/lib/contact-pipeline/contact-capture")
    if ((e as { code?: string } | null)?.code === CAPTURE_MERGE_WITHHELD) {
      return { success: false, error: "This person is already in the brokerage, on a record you cannot edit. Nothing was changed." }
    }
    // Wave 159 Dec 22 (lane SP — owner: "sphere is only a contact if they buy or sell with us, otherwise they are a partner"): a
    // sphere / referral-partner ask with no bought-or-sold evidence created NO contact; the person was filed in Referral Partners.
    // Said in the verdict's own words — not a failure to retry, and nothing of another record is echoed.
    if ((e as { code?: string } | null)?.code === CAPTURE_ROUTED_TO_PARTNER) {
      return { success: false, error: e instanceof Error ? e.message : "Filed as a partner — not a contact." }
    }
    return { success: false, error: e instanceof Error ? e.message : String(e) }
  }

  const contactId = captured.contactId
  const { data: row, error: rowError } = await supabase
    .from("contacts").select("*").eq("id", contactId).eq("brokerage_id", params.brokerage_id).maybeSingle()
  if (rowError) console.error("[kernel/crm] the one door landed the contact but its read-back was refused:", rowError.message)
  const data = (row ?? { id: contactId }) as Record<string, unknown>

  if (captured.action === "merged") {
    return { success: true, contact: data, contactId, isDuplicate: true, mergedIntoId: contactId }
  }

  // ── 3. Emit CONTACT_CREATED through the canonical kernel emitter — INSERT into
  //       lifecycle_events + reactor fan-out (notifications + sequences + portal cards
  //       + per-side Managed Agent spawn) in one call. A bare lifecycle_events INSERT
  //       silently suppressed every downstream channel — most importantly the Buyer
  //       Concierge / Listing Concierge spawn that should kick the MOMENT a buyer/
  //       seller-type contact is created. Catches the silent-suppression pattern audit.
  await emitKernelEvent({
    event:       KernelEvent.CONTACT_CREATED,
    brokerageId: params.brokerage_id,
    entityType:  "contact",
    entityId:    contactId,
    contactId,
    agentUserId: (params as { user_id?: string }).user_id,
    metadata:    { source: params.source ?? null },
  })

  // ── 4. Create first activity (intake note) ──────────────────────────────
  // The CRM contact timeline is built from `activities` (see COMMAND 12), so
  // this is the row that makes a new contact look like it exists at all.
  const { error: intakeActivityError } = await supabase.from("activities").insert({
    brokerage_id:  params.brokerage_id,
    agent_id:      params.agent_id,
    contact_id:    contactId,
    activity_type: "intake",
    title:         "Contact Created",
    description:   `New contact created via ${params.source?.source ?? "manual entry"}`,
    entity_type:   "contact",
    status:        "completed",
  })
  if (intakeActivityError) {
    console.error("[kernel/crm] intake activity REJECTED — the contact exists but its timeline starts empty:", intakeActivityError.message)
  }

  // ── 5. Queue enrichment (non-blocking) ──────────────────────────────────
  void enrichContactAfterIntake({ contactId, brokerageId: params.brokerage_id }).catch(() => {})

  // ── 6. Notify agent (non-blocking) ──────────────────────────────────────
  void notifyAssignedAgentForNextAction({
    contactId,
    agentId:     params.agent_id,
    brokerageId: params.brokerage_id,
    contactName: `${params.first_name} ${params.last_name}`,
  }).catch(() => {})

  return {
    success: true,
    contact:   data as Record<string, unknown>,
    contactId,
    isDuplicate: false,
  }
}

// ─── COMMAND 4: createContactManually ────────────────────────────────────────
/**
 * Thin wrapper for agent-initiated manual creates from the CRM UI.
 * Delegates to createOrUpdateContactFromDirectIntake with source='manual'.
 */
export async function createContactManually(
  params: Omit<CreateContactParams, "source"> & {
    source_label?: string
  }
): Promise<CRMContactResult> {
  const result = await createOrUpdateContactFromDirectIntake({
    ...params,
    source: {
      source:          params.source_label ?? "manual",
      source_family:   "manual",
      source_channel:  "direct",
      source_subtype:  "agent_entry",
    },
  })

  // ── THE NEW-CONTACT DOOR'S PORTAL INVITE (wave 94) ─────────────────────────
  // OWNER RULING, verbatim: "a portal invite is all part of the automation when a
  // new contact or a converted contact is added."
  //
  // The CONVERTED door already had it: all four converters reach
  // lib/contact-promotion/conversion-welcome.ts deliverConversionWelcome, which grants
  // the invite FIRST and carries it on the ONE welcome email (or the magic link when
  // no manager picks the welcome up). The NEW-contact door did not — the CRM action
  // (app/actions/contacts.ts) wrote an invite ROW with `sendMagicLink: false` and no
  // welcome, so the contact was never told; the transaction sheet
  // (app/actions/transactions.ts) and the widget callback
  // (app/api/widget/live-agent-request/route.ts), which reach this same command, wrote
  // nothing at all. This command is the chokepoint all three share, so the ONE
  // automatic invite lives here and calls the SAME function the converters call — one
  // email channel, one idempotency (UNIQUE(contact_id) + the welcome ledger tag), no
  // copy (§6). It is NOT placed in createOrUpdateContactFromDirectIntake: the manual
  // lead-desk converter (convertLeadToContact, below; it creates through createContactFromLead since wave 159 QZ10)
  // calls deliverConversionWelcome itself after linking the lead.
  //
  // ONLY A NEW ROW: a dedup merge onto an existing contact is not "a new contact", and
  // that contact already went through a door. NEVER FOR A LEAD: this command writes
  // `contacts`, and the invite core reads `contacts` by primary key (portal_contact_invites
  // FKs contacts.id). NO EMAIL → NOTHING QUEUED, REPORTED (createSystemPortalInvite's
  // `no_email_on_file`, surfaced here on `portalInvite`). NO ASSIGNED AGENT → reported
  // too: an invite must be authorized by a users.id, reached only via agents.user_id.
  // BEST EFFORT: the contact exists; a failed invite is reported, never a rollback.
  if (result.success && !result.isDuplicate && result.contactId) {
    // ANOTHER BROKERAGE'S CLIENT GETS NO CLIENT RAILS (wave 94, lane 94B — owner: "the
    // outside buyer is the outside agent's client, not ours"). A contact marked as
    // represented by an outside agent (lib/offers/outside-agent-record.ts — the mark the
    // emailed-offer intake writes, or a cooperating_buyer_agent link) gets no welcome and
    // no portal invite: going around their agent is the breach. Read before the invite,
    // never a second invite path; a refused read FAILS CLOSED (skip + reason).
    const { readOutsideRepresentation } = await import("@/lib/offers/outside-agent-record")
    const rep = await readOutsideRepresentation(createServiceClient() as any, { brokerageId: params.brokerage_id, contactId: result.contactId })
    if (rep.represented) {
      result.portalInvite = {
        granted:  false,
        reason:   "represented_by_outside_agent",
        warnings: [`no welcome and no portal invite for contact ${result.contactId}: ${rep.reason} — they are another brokerage's client.`],
      }
    } else if (!params.agent_id) {
      result.portalInvite = {
        granted: false,
        reason:  "no_assigned_agent",
        warnings: [`no portal invite for contact ${result.contactId}: it has no assigned agent to authorize one.`],
      }
    } else {
      try {
        const { deliverConversionWelcome } = await import("@/lib/contact-promotion/conversion-welcome")
        const welcome = await deliverConversionWelcome(createServiceClient(), {
          contactId:   result.contactId,
          agentId:     params.agent_id,
          brokerageId: params.brokerage_id,
          contactType: params.contact_type ?? "buyer",
          firstName:   params.first_name ?? null,
          lastName:    params.last_name ?? null,
        })
        result.portalInvite = { granted: welcome.portalGranted, reason: welcome.portalReason, warnings: welcome.warnings }
        for (const w of welcome.warnings) console.warn(`[kernel/crm] new-contact portal invite: ${w}`)
      } catch (e: any) {
        result.portalInvite = {
          granted: false,
          reason:  "unavailable",
          warnings: [`portal invite NOT attempted for contact ${result.contactId}: ${e?.message ?? "conversion-welcome unavailable"}`],
        }
      }
    }
  }
  return result
}

// ─── COMMAND 5: createLeadOnlyRecordForAcquisitionSource ─────────────────────
/**
 * Creates a leads row (not a contacts row) for scraped / unconsented acquisition.
 * Track A (lead-first). Never creates a contact row — that is done by convertLeadToContact().
 *
 * `agent_id` WIDENED TO OPTIONAL (lane 74A, wave 74 ruling). This was the ONE
 * lead-insert site in the tree that REQUIRED an agent — every other one (the
 * pipeline-processor.ts Step 5 insert every scraped/enriched record promotes
 * through) never sets `leads.agent_id` at all, because CLAUDE.md §5 is explicit:
 * "Leads belong to the BROKERAGE. Agents never claim leads." A brokerage-owned
 * lead legitimately has no agent until assignment, so forcing a caller to invent
 * one was the defect, not a caller's job to work around. This function had ZERO
 * in-tree callers before this wave (only re-exported from lib/kernel/index.ts and
 * named in scripts/enrichment-suppression-simulator.ts's list of the tree's three
 * `leads` insert sites) — lib/lead-pipeline/unknown-sender-identification.ts is
 * its first live caller, for exactly the brokerage-owned case this fixes.
 * Lane 85B (wave 85): that caller now lands the sender RAW (owner: "an unknown sender needs to go
 * through enrichment before lead gate"), so this door again has no in-tree production caller. It is
 * KEPT, fully gated, as the governed direct-insert door (re-exported by lib/kernel/index.ts) — the
 * integrator decides retirement; nothing here is unreferenced-by-design (no cron/webhook reaches it).
 */
export async function createLeadOnlyRecordForAcquisitionSource(params: {
  first_name?: string
  last_name?: string
  email?: string
  phone?: string
  lead_type?: string
  source?: string
  source_family?: string
  source_channel?: string
  motivation_type?: string
  /** agents.id — omit for a brokerage-owned lead with no agent yet (the normal case). */
  agent_id?: string | null
  brokerage_id: string
  raw_record_id?: string
  // TOMBSTONE (lane 85B, wave 85) — the `origin?: "scraped" | "person_initiated_inbound"` parameter
  // (lane 84C) is REMOVED. Its only declarer was the unknown inbound-email sender, which the owner
  // now routes through the raw pipeline ("an unknown sender needs to go through enrichment before lead
  // gate") — lib/lead-pipeline/unknown-sender-identification.ts::landUnknownSenderRaw →
  // ingestRawSourceBatch → processRawRecord. With no exempt caller left, this door gates EVERY
  // insert through THE predicate, lib/lead-pipeline/canonical-lead-eligibility.ts.
}): Promise<CRMResult> {
  const { evaluateCanonicalLeadEligibility } = await import("@/lib/lead-pipeline/canonical-lead-eligibility")
  const gate = evaluateCanonicalLeadEligibility({
    first_name: params.first_name, last_name: params.last_name, email: params.email, phone: params.phone,
  })
  if (!gate.eligible) {
    // FAIL CLOSED — no row. A record that fails belongs in the raw pipeline (dedup → enrich → dedup → gate).
    return { success: false, error: `${gate.reason} — not a lead; route it through the raw pipeline` }
  }

  const supabase = createServiceClient()
  const now = new Date().toISOString()

  // leads.phone_digits is GENERATED too — see createContactManually.
  const { data, error } = await supabase
    .from("leads")
    .insert({
      // tenant anchor (scope burn-down): the tenant + owner stamps lead the row
      brokerage_id:     params.brokerage_id,
      agent_id:         params.agent_id ?? null,
      first_name:       params.first_name ?? null,
      last_name:        params.last_name ?? null,
      email:            params.email ? normalizeEmail(params.email) : null,
      phone:            params.phone ?? null,
      lead_type:        params.lead_type ?? "buyer",
      source:           params.source ?? "scraper",
      // leads.source_family CHECK: contact_direct | lead | raw (wave 152, 152K — row 45 census): the "acquisition"
      // default refused the whole insert. This door creates the lead DIRECTLY (not through raw), so its family is "lead".
      source_family:    params.source_family ?? "lead",
      source_channel:   params.source_channel ?? "digital",
      motivation_type:  params.motivation_type ?? null,
      lifecycle_state:  "raw",
      is_active:        true,
      raw_record_id:    params.raw_record_id ?? null,
      created_at:       now,
      updated_at:       now,
    })
    .select("id")
    .maybeSingle()

  if (error || !data) {
    return { success: false, error: error?.message ?? "Lead insert failed" }
  }

  // ── LEAD ENRICHMENT (wave 5, DIRECT HOOK) ──────────────────────────────────
  // "enrichment also needs to still happen with raw leads" (owner).
  //
  // This is one of the three `leads` INSERT sites in app/ + lib/ and it emits NO
  // kernel event, so the reactor chokepoint (event-reactor.ts D-septies, on
  // RAW_RECORD_PROMOTED / LEAD_CAPTURED) cannot see it. A direct hook is what a
  // door without an event gets — and a direct hook rots silently, so this one is
  // named individually in scripts/enrichment-suppression-simulator.ts, which
  // fails if the call disappears.
  //
  // BEST-EFFORT AND VOIDED: creating a lead must never fail because of
  // enrichment. queueLeadEnrichment never throws either, so this is belt and
  // braces on purpose. Imported dynamically because
  // lib/enrichment/lead-enrichment-core.ts is `server-only` and a static import
  // would drag that into every module graph reaching this file — including the
  // plain-tsx guards, which crash on `server-only` at load. Same pattern as
  // queueContactEnrichment below.
  try {
    const { queueLeadEnrichmentBestEffort } = await import("@/lib/enrichment/lead-enrichment-core")
    queueLeadEnrichmentBestEffort({
      leadId:      data.id,
      brokerageId: params.brokerage_id,
      triggerType: "acquisition_source",
    })
  } catch (err) {
    console.error("[crm] lead enrichment enqueue failed:", err)
  }

  return { success: true, data: { leadId: data.id } }
}

// ─── COMMAND 6: convertLeadToContact ─────────────────────────────────────────
/**
 * The lead desk's MANUAL conversion door: a qualified lead becomes a contact of the agent the lead is assigned to.
 *
 * QUALIFICATION GATE (owner, round 37): "leads are promoted and converted to
 * contacts once qualified." This command is the canonical MANUAL conversion
 * lane (lead-desk actions ride it), so it REFUSES any lead the AI ISA has not
 * marked lead_stage='qualified'. The automatic lane (Engine 2 →
 * handleLeadAssigned) enforces the same gate in assignment-engine Step 2 —
 * both doors check server-side; neither can convert an unqualified lead.
 * Idempotent: an already-converted lead returns its existing contact.
 *
 * TOMBSTONE (wave 159, round QZ, lane QM1 — gate QZ10, §1 merge onto the survivor). This door used to build its OWN contact:
 * a narrow lead read (fourteen columns, its error unread) handed five fields — names, email, phone, source — to
 * createOrUpdateContactFromDirectIntake, so the secondary phone, the address and mailing address, the consent provenance
 * (when, from where, with what words), every suppression flag (DNC, call stop, opt-outs), the ISA's qualification, the
 * enrichment profile and the attribution were dropped at the hop; and it passed `tcpa_consent: params.tcpaConsent`, which its
 * one caller (app/actions/lead-lifecycle.ts) set to `true` for every conversion — a TCPA consent the person never gave,
 * written on the person's record by a button. SURVIVOR: lib/contact-promotion/contact-creator.ts:210 createContactFromLead (the
 * lossless converter the automatic lane and the promotion service already use; it carries the lead's own consent and never
 * creates one) followed by lib/contact-promotion/history-carry.ts carryLeadHistoryToContact (the link, the re-point of the
 * lead's calls / consent ledger / messages onto the contact) — the same two calls, in the same order, as the other two doors.
 * The `tcpaConsent` / `consentSource` parameters are gone: there is nothing a caller may assert here. The door's own duties
 * stay: the qualification gate, the 'assigned' stamp, the deactivation, the audience promote, the event, arming the ISA and
 * the welcome. Its same-person merge (an active contact here, same email or phone) moved too: contact-creator.ts:838.
 */
export async function convertLeadToContact(params: {
  leadId: string
  brokerageId: string
  /** agents.id of the agent the lead is assigned to (the caller checked it against leads.agent_id). */
  agentId: string
  /** users.id of the SESSION's user who pressed convert — the action ledger's actor (LAW 5). Never a request body's. */
  initiatedByUserId?: string | null
}): Promise<CRMContactResult & { carry?: ContactCreationResult["carry"]; linkedExisting?: ContactCreationResult["linkedExisting"] }> {
  const supabase = createServiceClient()
  const now = new Date().toISOString()

  // The FULL row: the survivor is lossless only when it is handed every column. Read, not swallowed (§3).
  const { data: lead, error: leadReadError } = await supabase
    .from("leads")
    .select("*")
    .eq("id", params.leadId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()

  if (leadReadError) {
    return { success: false, error: `The lead could not be read: ${leadReadError.message}` }
  }
  if (!lead) {
    return { success: false, error: "Lead not found" }
  }

  // Idempotent short-circuit — already converted, return the existing contact.
  if ((lead as { contact_id?: string | null }).contact_id) {
    return { success: true, contactId: (lead as { contact_id?: string | null }).contact_id ?? undefined, isDuplicate: true }
  }

  // SERVER-SIDE REFUSAL of unqualified leads — conversion only once the AI ISA
  // (or the canonical handoff acceptance) marked the lead qualified.
  if ((lead as { lead_stage?: string | null }).lead_stage !== "qualified") {
    return {
      success: false,
      error:
        "Lead has not been qualified by the AI ISA — leads convert to contacts only once qualified " +
        `(lead_stage='${(lead as { lead_stage?: string | null }).lead_stage ?? "new"}').`,
    }
  }

  // The contact goes to an ACTIVE agent of THIS brokerage (the promotion service's Step 4, the same rule). agents.id is not
  // users.id (23503), so the agent row is also where the audience step below crosses to users.id.
  const { data: agentRow, error: agentErr } = await supabase
    .from("agents")
    .select("id, user_id")
    .eq("id", params.agentId)
    .eq("brokerage_id", params.brokerageId)
    .eq("is_active", true)
    .maybeSingle()
  if (agentErr) {
    return { success: false, error: `The assigned agent could not be checked: ${agentErr.message}` }
  }
  if (!agentRow) {
    return { success: false, error: "The lead's assigned agent is not an active agent of this brokerage." }
  }

  const { createContactFromLead, resolveContactType } = await import("@/lib/contact-promotion/contact-creator")
  const conversion = await createContactFromLead(supabase, {
    leadId: params.leadId,
    lead,
    agentId: params.agentId,
    brokerageId: params.brokerageId,
    initiatedBy: { door: "lead desk", userId: params.initiatedByUserId ?? null },
  })
  if (conversion.error || !conversion.contactId) {
    return { success: false, error: conversion.error ?? "The contact could not be created." }
  }
  // `isDuplicate` keeps its meaning for every guard below: no NEW contact was made — this lead was already a contact (a retry,
  // or a concurrent conversion won), or its person already was one and the lead was linked to that record (`mergedIntoId`, the
  // dedupe merge's own spelling on this result). Nothing new is announced, no welcome goes out, and the ISA is not re-armed on
  // an existing contact an agent may have switched off; the history carry and the deactivation below still run.
  const result: CRMContactResult & { carry?: ContactCreationResult["carry"]; linkedExisting?: ContactCreationResult["linkedExisting"] } = {
    success: true,
    contactId: conversion.contactId,
    isDuplicate: conversion.reused === true || !!conversion.linkedExisting,
    ...(conversion.linkedExisting ? { mergedIntoId: conversion.contactId, linkedExisting: conversion.linkedExisting } : {}),
    carry: conversion.carry,
  }
  const contactType = resolveContactType(lead.motivation_type, lead.lead_type)

  // ── THE LINK AND THE HISTORY CARRY — the survivor's second call, as in the other two doors ─────────────────────────────
  {
    const { carryLeadHistoryToContact } = await import("@/lib/contact-promotion/history-carry")
    const carry = await carryLeadHistoryToContact(supabase, {
      leadId: params.leadId,
      contactId: conversion.contactId,
      brokerageId: params.brokerageId,
    })
    for (const w of carry.warnings) console.error(`[crm] history carry: ${w}`)
  }

  // `lifecycle_state`: this door stamps 'assigned' (the link and converted_at are the carry's). NOT reconciled here, and
  // deliberately reported rather than quietly changed: `LEAD_CONVERTED_STATE` (lib/lead-pipeline/lead-lifecycle.ts:51) is
  // 'representation' and NOTHING writes it — the transition graph in lib/kernel/lead-acquisition-handlers.ts admits only
  // assigned→appointment→representation and that file declares itself the column's only writer. The conversion GUARD keys
  // on `contact_id`, the one marker every converter writes and every reader can trust. Rows counted (§3).
  {
    const { data: stamped, error: convertStampErr } = await supabase
      .from("leads")
      .update({ lifecycle_state: "assigned", updated_at: now })
      .eq("id", params.leadId)
      .eq("brokerage_id", params.brokerageId)
      .select("id")
    if (convertStampErr || !Array.isArray(stamped) || stamped.length !== 1) {
      console.error(`[kernel/crm] lead ${params.leadId} NOT stamped 'assigned': ${convertStampErr?.message ?? `matched ${Array.isArray(stamped) ? stamped.length : 0} rows`}`)
    }
  }

  // is_active=false + ai_isa_owner=false + sequence_enrollments closed — THE one implementation
  // (lib/contact-promotion/lead-deactivator.ts:deactivateLead), the same the other two doors call. Best-effort by
  // construction: the contact EXISTS, and a deactivation failure must not unwind a conversion — but it is READ and reported,
  // because an active converted lead is the exact shape the conversion-finality guard exists to prevent.
  {
    const { deactivateLead } = await import("@/lib/contact-promotion/lead-deactivator")
    const deactivated = await deactivateLead(supabase, params.leadId)
    if (!deactivated.success) {
      console.error(
        `[crm] lead ${params.leadId} converted to contact ${conversion.contactId} but was NOT deactivated: ${deactivated.error ?? "unknown error"} — ` +
          `the lead is still is_active=true and may still be picked up by lead-keyed sweeps.`,
      )
    }
  }

  // PROMOTE THE NEW CONTACT INTO THE AGENT'S RETARGETING AUDIENCE (merged onto this door from the automatic lane, §1).
  // agentUserId IS A users.id, crossed from the agents row read above — passing agents.id would silently match no audience
  // row. Non-blocking and best-effort: a retargeting push must never unwind a completed conversion; logged, not swallowed.
  if (!result.isDuplicate) {
    try {
      const agentUserId = (agentRow as { user_id?: string | null }).user_id ?? null
      const { onLeadConvertedForAudience } = await import("@/lib/audiences/audience-sync")
      void onLeadConvertedForAudience({
        contactId:   result.contactId as string,
        leadId:      params.leadId,
        brokerageId: params.brokerageId,
        agentUserId,
      }).catch((e) => {
        console.error("[crm] FB audience promote failed:", e)
      })
    } catch { /* best-effort */ }
  }

  // Lifecycle event
  //
  // VOCABULARY SPLIT — NOW CLOSED. This lane used to emit CONTACT_LEAD_CONVERTED
  // while the automatic lane (lib/kernel/lead-acquisition-handlers.ts:538) emits
  // LEAD_CONVERTED_TO_CONTACT for the VERY SAME FACT. processKernelEvent routes
  // by matching notification_rules.trigger_event against the event STRING, so a
  // rule written for one name could never fire for the other: a brokerage that
  // configured "notify me when a lead converts" would have been notified for
  // conversions that arrived down one path and silently missed every conversion
  // that arrived down the other. Which path a conversion takes is invisible to
  // the person writing the rule.
  //
  // A previous wave measured this and left it, on the grounds that renaming an
  // emitted event with no evidence behind it is a guess. The evidence is now
  // complete, re-measured live: 42 notification rules, ZERO referencing either
  // name, and ZERO lifecycle_events rows carrying either string. Nothing to
  // migrate and nothing to break — which is exactly why this is the moment to
  // do it. After the first tenant writes the first conversion rule, closing this
  // split stops being an edit and becomes a data migration.
  //
  // LEAD_CONVERTED_TO_CONTACT is the survivor (CLAUDE.md §6, one vocabulary per
  // function): it names both sides of the fact, the automatic lane and
  // lib/audiences/audience-sync.ts:204 already speak it, and
  // scripts/lead-pipeline-simulator.ts:262 already asserts on it.
  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType:  "lead",
    entityId:    params.leadId,
    event:   KernelEvent.LEAD_CONVERTED_TO_CONTACT,
    brokerageId: params.brokerageId,
    createdAt:   now,
    metadata:     { contact_id: result.contactId },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // A newly-created converted lead was qualified + consented, so AI-ISA keeps
  // engaging the contact until an agent toggles it off (merged from the retired
  // serviceConvertLeadToContact). Skip on a dedup-merge so we never silently
  // re-enable ISA on an existing contact an agent had toggled off.
  if (!result.isDuplicate) {
    // READ AND REPORTED, NEVER SWALLOWED — the same contract the deactivateLead
    // block above states in words. `ai_isa_enabled` is an AUTONOMY flag, and a
    // refusal here used to be indistinguishable from success, so a conversion
    // could report "done" while the ISA was never actually armed for the new
    // contact and nobody could tell which contacts that had happened to.
    //
    // The conversion itself is NOT failed over this: the contact EXISTS, and
    // failing to ARM autonomy errs toward less automated outreach, not more —
    // the opposite direction from a lost suppression. Reversing a completed
    // conversion would be the larger harm.
    const { error: armError } = await supabase.from("contacts").update({ ai_isa_enabled: true }).eq("id", result.contactId)
    if (armError) {
      console.error(
        `[crm] lead ${params.leadId} converted to contact ${result.contactId} but ai_isa_enabled was NOT set: ${armError.message} — ` +
          `the AI ISA will not engage this contact until an agent toggles it on.`,
      )
    }
  }

  // THE WELCOME — WIRED HERE FOR THE SAME REASON THE AUDIENCE PROMOTE ABOVE WAS
  // (§1 case 2 / §6): this MANUAL LEAD-DESK LANE is a THIRD converter — the block's own
  // header calls it out ("Three converters exist and they did not agree on what a
  // conversion writes") — and it had ZERO welcome. It never called
  // `deliverConversionWelcome`, and unlike the automatic lane it never even reaches
  // `processKernelEvent` for LEAD_CONVERTED_TO_CONTACT (the lifecycle_events row above is
  // a direct insert, not a dispatch — see the comment on that insert), so the retired
  // event-reactor case could never have covered it either. A broker converting a
  // qualified lead by hand through app/actions/lead-lifecycle.ts `convertLeadToContact`
  // got NO portal invite, NO video, NO message — silence, not a generic one, but silence
  // is exactly what the owner's "video and welcome goes out, not generic message" ruling
  // forbids just as much.
  //
  // SAME FUNCTION AS THE OTHER TWO CALLERS; NO COPY HELD HERE (§6). Routes by contact
  // type through lib/kernel/client-welcome.ts `resolveWelcomeManagers` exactly like
  // promote-lead-to-contact.ts Step 8 and lead-acquisition-handlers.ts's tail: seller →
  // listing_concierge, buyer → shopping_agent, both → both. Skipped on `isDuplicate`,
  // matching the audience-promote and ai_isa-arm guards immediately above — an
  // already-converted lead must not re-trigger a welcome for a contact that (if this is
  // truly a retry) either already has one or is mid-flight for one; deliverConversionWelcome
  // is independently idempotent per contact via the WELCOME_RATIONALE_TAG, but there is no
  // reason to pay for the lookup twice.
  //
  // BEST EFFORT, like the other two callers: never throws, never unwinds a completed
  // conversion. `contactType` is the survivor's own decision (resolveContactType — the same
  // function that typed the contact just written); `lead` still carries first_name /
  // last_name from the read at the top of this function.
  if (!result.isDuplicate) {
    try {
      const { deliverConversionWelcome } = await import("@/lib/contact-promotion/conversion-welcome")
      const welcome = await deliverConversionWelcome(supabase, {
        contactId:   result.contactId as string,
        agentId:     params.agentId,
        brokerageId: params.brokerageId,
        contactType,
        firstName:   lead.first_name ?? null,
        lastName:    lead.last_name ?? null,
      })
      for (const w of welcome.warnings) {
        console.error(`[crm] welcome: ${w}`)
      }
      console.log(
        `[crm] welcome for contact ${result.contactId}: portal=${welcome.portalGranted}, ` +
          `video=${welcome.videoReason}, email=${welcome.timing}` +
          `${welcome.emailState ? ` (${welcome.emailState})` : ""} — ${welcome.timingReason}`,
      )
    } catch (e: any) {
      console.error(`[crm] welcome NOT attempted for contact ${result.contactId}: ${e?.message ?? "conversion-welcome unavailable"}`)
    }
  }

  return result
}

// ─── COMMAND 7: attachLeadOriginHistoryToContact ──────────────────────────────
/**
 * Attaches historical lead origin data to an existing contact without overwriting
 * the existing source attribution. Used when a lead and contact are linked retroactively.
 */
export async function attachLeadOriginHistoryToContact(params: {
  contactId: string
  leadId: string
  brokerageId: string
}): Promise<CRMResult> {
  const supabase = createServiceClient()

  const { data: lead } = await supabase
    .from("leads")
    .select("source, source_family, source_channel, source_subtype, campaign_attribution_id, created_at")
    .eq("id", params.leadId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()

  if (!lead) {
    return { success: false, error: "Lead not found" }
  }

  // Only set source fields that aren't already populated on the contact
  const { data: contact } = await supabase
    .from("contacts")
    .select("source, source_family")
    .eq("id", params.contactId)
    .maybeSingle()

  if (!contact) {
    return { success: false, error: "Contact not found" }
  }

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (!contact.source && lead.source)               updates.source = lead.source
  if (!contact.source_family && lead.source_family) updates.source_family = lead.source_family
  if (lead.source_channel)                          updates.source_channel = lead.source_channel
  if (lead.source_subtype)                          updates.source_subtype = lead.source_subtype
  if (lead.campaign_attribution_id)                 updates.campaign_attribution_id = lead.campaign_attribution_id

  // The error is READ. This write is the WHOLE POINT of the command — the
  // referral_sources mirror was deliberately removed (note below), so contacts is
  // now the only place the attribution lands. A refusal returned { success: true }
  // with nothing attached.
  const { error: attributionError } = await supabase
    .from("contacts")
    .update(updates)
    .eq("id", params.contactId)
    .eq("brokerage_id", params.brokerageId)
  if (attributionError) {
    console.error(
      `[crm] lead-origin attribution write REFUSED for contact ${params.contactId}:`,
      attributionError.message,
    )
  }

  // Keep-one: the same values already land on contacts.source/source_family above,
  // which is the read surface for attribution — the referral_sources insert was a
  // redundant write-only ledger and has been removed.

  return { success: true }
}

// ─── COMMAND 8: enrichContactAfterIntake ─────────────────────────────────────
/**
 * Queues the contact for enrichment. Non-blocking — caller should void this.
 *
 * MERGED, then delegated. The body used to be a fourth private copy of "write a
 * lead_enrichment_queue row", and the four copies had disagreed for a long time:
 * this one had a 7-day freshness check but no guard against an already-pending
 * row (so a double intake queued twice and paid twice), contact-capture's copy
 * had the pending guard but no freshness check, the widget route had neither,
 * and lib/ghl-integration.ts had neither AND omitted brokerage_id, which made
 * every GHL-synced contact's queue row invisible to the drain.
 *
 * The survivor is
 * lib/enrichment/contact-enrichment-core.ts:queueContactEnrichment — it carries
 * BOTH guards, requires the tenant, consults BOTH enrichment stamps
 * (`enriched_at` and `last_enriched_at` are different columns owned by different
 * lanes), and applies the owner's live-deal suppression rule, which none of the
 * four copies had.
 *
 * This export is kept: it is the CRM kernel's name for the operation and
 * createOrUpdateContactFromDirectIntake calls it. Its `CRMResult` contract is
 * unchanged — success with `data.skipped` when nothing was queued.
 */
export async function enrichContactAfterIntake(params: {
  contactId: string
  brokerageId: string
}): Promise<CRMResult> {
  const { queueContactEnrichment } = await import("@/lib/enrichment/contact-enrichment-core")
  const result = await queueContactEnrichment({
    contactId:   params.contactId,
    brokerageId: params.brokerageId,
    triggerType: "contact_intake",
  })

  if (result.queued) return { success: true, data: { queued: true } }
  if (result.reason === "not_found") return { success: false, error: "Contact not found" }
  if (result.reason === "error") return { success: false, error: result.error }
  // already_queued | recently_enriched | live_deal — nothing to do, not a failure.
  return { success: true, data: { skipped: true, reason: result.reason } }
}

// ─── COMMAND 9: notifyAssignedAgentForNextAction ──────────────────────────────
/**
 * Creates an in-app notification for the assigned agent when a new contact lands.
 * Non-blocking — caller should void this.
 */
export async function notifyAssignedAgentForNextAction(params: {
  contactId: string
  agentId: string
  brokerageId: string
  contactName: string
}): Promise<CRMResult> {
  const supabase = createServiceClient()

  // Resolve users.id from agents.id for the notification
  const { data: agent } = await supabase
    .from("agents")
    .select("user_id")
    .eq("id", params.agentId)
    .maybeSingle()

  if (!agent?.user_id) return { success: false, error: "Agent not found" }

  // TOMBSTONE (lane 93D2, wave-93 walk finding "3+ alerts per manual contact"): the
  // `notifications` insert that stood here ("New Contact Added — <name> was added to
  // your CRM. Review and set next action.") was a SECOND alert to the same agent for
  // the same contact: the CONTACT_CREATED emit above (step 3, emitKernelEvent →
  // processKernelEvent) already notifies the assigned agent. What this copy had and
  // the survivor lacked — the contact's NAME and the next-step wording — was merged
  // onto the survivor first: lib/kernel/notification-engine.ts generateBody
  // (KernelEvent.CONTACT_CREATED) + subjectDisplayName. One alert, human text.
  // The CONTACT_AGENT_NOTIFIED echo below stays: the agent IS notified, by the survivor.

  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType:  "contact",
    entityId:    params.contactId,
    event:   KernelEvent.CONTACT_AGENT_NOTIFIED,
    brokerageId: params.brokerageId,
    createdAt:   new Date().toISOString(),
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  return { success: true }
}

// ─── COMMAND 10: updateContactRecord ─────────────────────────────────────────
/**
 * Updates a contact record. Validates the actor owns/manages the contact.
 * Writes a lifecycle event on update. Returns updated contact.
 */
export async function updateContactRecord(params: {
  contactId: string
  brokerageId: string
  agentId?: string
  userType?: string
  /** The REAL accountable actor (users.id) — under staff act-as this is the
   *  impersonator, so lifecycle_events.actor_user_id names who really wrote. */
  actorUserId?: string | null
  updates: Partial<{
    first_name: string
    last_name: string
    email: string
    phone: string
    contact_type: string
    status: string
    contact_persona: string
    buyer_stage: string
    notes: string
    preferred_channel: string
    tcpa_consent: boolean
    preferred_language: string
  }>
  /** OC-4 (wave 159 resume): a compliance correction's compare-and-set — the row's updated_at the officer edited. A row changed
   *  since then matches nothing and comes back `matched: 0` (app/actions/contacts.ts updateContact, the compliance branch). */
  ifUpdatedAt?: string
}): Promise<CRMContactResult> {
  const supabase = createServiceClient()
  const now = new Date().toISOString()

  const updatePayload: Record<string, unknown> = {
    ...params.updates,
    updated_at: now,
  }

  // (phone_digits is GENERATED — derived from phone by the database; see createContactManually.)
  if (params.updates.email) {
    updatePayload.email = normalizeEmail(params.updates.email)
  }
  // preferred_language: normalize through the ONE resolver's own mapper (never
  // trust the caller already sent a canonical code) — FAIL CLOSED, same
  // contract as the portal counterpart (app/actions/portal-settings.ts): an
  // unrecognized value refuses the whole update rather than writing something
  // the m620 CHECK would reject anyway (which would surface as a confusing
  // PGRST error instead of "not a supported language").
  // WAVE 159 (lane 159T, OC-14): ONE contact-type vocabulary. A writer may set only Buyer / Seller /
  // Buyer and Seller / Lifetime Customer (or clear it). The live CHECK still admits sphere/vendor/
  // referral_partner/other until the owner packet narrows it — so the refusal lives HERE, in code, and
  // works before and after that packet. A persona (investor, military…) belongs in contact_persona.
  if (params.updates.contact_type !== undefined) {
    const { isContactTypeChoice } = await import("@/lib/contact-types")
    const raw = (params.updates.contact_type ?? "").trim()
    if (raw === "") {
      updatePayload.contact_type = null
    } else if (!isContactTypeChoice(raw)) {
      return { success: false, error: "Contact type must be Buyer, Seller, Buyer and Seller, or Lifetime Customer." }
    } else if (raw === "lifetime_customer") {
      // WAVE 159 (lane CV — owner §3, 2026-12-22): Lifetime Customer means completed business with us, and the evidence is the
      // verified close — the close / listing-sold writers stamp contact_type AND lifecycle_state together. The form keeps the
      // type ONLY where that stamp is on the row (re-saving a real lifetime customer); it never confers it — a sphere friend,
      // a relationship tag or a click is not a closing. Tenant-pinned read; a refused read refuses the edit (fail closed).
      const { lifetimeTypeWriteVerdict } = await import("@/lib/contact-types")
      const { data: row, error: rowErr } = await supabase.from("contacts")
        .select("contact_type, lifecycle_state, tags")
        .eq("id", params.contactId).eq("brokerage_id", params.brokerageId).is("deleted_at", null).maybeSingle()
      if (rowErr) return { success: false, error: `The contact could not be read to check its closed business (${rowErr.message}) — nothing was changed.` }
      const verdict = lifetimeTypeWriteVerdict({
        requested: "lifetime_customer",
        current: (row as { contact_type?: string | null; lifecycle_state?: string | null } | null) ?? null,
        tags: ((row as { tags?: string[] | null } | null)?.tags) ?? null,
      })
      if (verdict.declined) return { success: false, error: verdict.declined.reason }
    }
  }
  if (params.updates.preferred_language !== undefined) {
    const { localeToElevenLabsLanguage } = await import("@/lib/video/multilingual-reel")
    const mapped = localeToElevenLabsLanguage(params.updates.preferred_language)
    if (!mapped) {
      return { success: false, error: `"${params.updates.preferred_language}" is not a supported language.` }
    }
    updatePayload.preferred_language = mapped
  }

  // A changed mailing address is no longer the verified one (wave 160 TZC). An unreadable row unverifies too.
  if (["mailing_address", "mailing_city", "mailing_state", "mailing_zip"].some((k) => k in updatePayload)) {
    const { unverifyChangedMailing } = await import("@/lib/providers/mailing-cass-gate")
    const { data: prior, error: priorError } = await supabase.from("contacts")
      .select("mailing_address, mailing_city, mailing_state, mailing_zip")
      .eq("id", params.contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
    Object.assign(updatePayload, unverifyChangedMailing(priorError ? null : prior, updatePayload))
  }

  let query = supabase
    .from("contacts")
    .update(updatePayload)
    .eq("id", params.contactId)
    .eq("brokerage_id", params.brokerageId)
    .is("deleted_at", null)

  // Agents can only update their own contacts
  if (params.userType === "agent" && params.agentId) {
    query = query.eq("agent_id", params.agentId)
  }
  if (params.ifUpdatedAt) query = query.eq("updated_at", params.ifUpdatedAt)

  const { data, error } = await query.select().maybeSingle()

  if (error || !data) {
    return { success: false, error: error?.message ?? "Update failed or contact not found", ...(error ? {} : { matched: 0 }) }
  }

  // FIELD PROVENANCE (wave 100, lane 100C — THE ONE writer, enrichment-column-map.ts::stampFieldProvenance):
  // an identity / contact-point field a person TYPED is stamped source 'staff' with the REAL actor (the
  // impersonator under act-as), so the contact card says a human — not a provider — set it, and a later
  // enrichment pass carries the stamp forward. Non-blocking: the value is already written.
  {
    const typed = (["first_name", "last_name", "email", "phone"] as const).filter((k) => params.updates[k] !== undefined)
    if (typed.length > 0) {
      const { stampFieldProvenance } = await import("@/lib/lead-pipeline/enrichment-column-map")
      const { persistFieldProvenance } = await import("@/lib/enrichment/field-provenance-store")
      const prov = await persistFieldProvenance(supabase, { table: "contacts", id: params.contactId, brokerageId: params.brokerageId },
        stampFieldProvenance(typed, { source: "staff", capability: "contact.manual_edit", purpose: "staff_edit", actor: params.actorUserId ?? null }))
      if (!prov.ok) console.warn("[crm] staff-edit provenance not recorded:", prov.error)
    }
  }

  // Lifecycle event — actor_user_id names the REAL actor (act-as seam: the
  // impersonating staff member, never the tenant identity they act as).
  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType:  "contact",
    entityId:    params.contactId,
    event:   KernelEvent.CONTACT_UPDATED,
    brokerageId: params.brokerageId,
    actorUserId: params.actorUserId ?? null,
    createdAt:   now,
    metadata:     { updated_fields: Object.keys(params.updates) },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  return {
    success: true,
    contact:   data as Record<string, unknown>,
    contactId: data.id as string,
  }
}

// ─── COMMAND 11: archiveContactRecord ────────────────────────────────────────
/**
 * Soft-deletes a contact by setting deleted_at. Preserves all history.
 * Writes a lifecycle event. Does NOT delete activities, conversations, or tasks.
 */
export async function archiveContactRecord(params: {
  contactId: string
  brokerageId: string
  agentId?: string
  userType?: string
  /** The REAL accountable actor (users.id) — under staff act-as this is the
   *  impersonator, so lifecycle_events.actor_user_id names who really archived. */
  actorUserId?: string | null
  reason?: string
}): Promise<CRMResult> {
  const supabase = createServiceClient()
  const now = new Date().toISOString()

  let query = supabase
    .from("contacts")
    .update({ deleted_at: now, updated_at: now })
    .eq("id", params.contactId)
    .eq("brokerage_id", params.brokerageId)
    .is("deleted_at", null)

  if (params.userType === "agent" && params.agentId) {
    query = query.eq("agent_id", params.agentId)
  }

  // 🐛 A CONTROL THAT REPORTED SUCCESS WITHOUT DOING THE THING.
  // The predicates above are the authorization: wrong tenant, an agent who does not
  // own the contact, or an already-archived row all match ZERO rows. A zero-row
  // UPDATE is not an error in Postgres, so `error` was null, this returned
  // { success: true }, AND it wrote a CONTACT_ARCHIVED lifecycle event — an audit
  // trail asserting an archive that never happened, and a UI free to tell the user
  // their contact was removed while the record stayed live and reachable.
  // `.select("id")` makes the affected rows observable so the outcome is the truth.
  // `contact_user_id` and `agent_id` come back too — ABSORBED (wave 14) from the
  // retired app/api/contacts/delete route, which recorded the portal-login fact.
  const { data: archived, error } = await query.select("id, contact_user_id, agent_id")

  if (error) {
    return { success: false, error: error.message }
  }

  if (!archived?.length) {
    // Deliberately does not distinguish "does not exist" from "not yours" — that
    // difference is itself an id-enumeration oracle across tenants.
    return { success: false, error: "Contact not found, already archived, or not yours to archive" }
  }

  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType:  "contact",
    entityId:    params.contactId,
    event:   KernelEvent.CONTACT_ARCHIVED,
    brokerageId: params.brokerageId,
    actorUserId: params.actorUserId ?? null,
    createdAt:   now,
    metadata:     { reason: params.reason ?? "manual" },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // ── ABSORBED (wave 14) from app/api/contacts/delete/route.ts ────────────────
  // That route wrote an `activities` row on removal; this command wrote only a
  // lifecycle_events row. They are not the same surface: loadContactWorkspace()
  // (COMMAND 12, below) builds the contact timeline from `activities` and never
  // reads lifecycle_events, so an archive done through this lane left NO trace on
  // the timeline the CRM actually renders — the record vanished with no entry
  // saying who removed it or when. The retired route also carried one fact worth
  // keeping: a contact with a `contact_user_id` still has a live auth user after
  // the archive, because archiving deliberately does NOT delete the login (that is
  // an admin action). Both are recorded here now.
  // Vocabulary follows the intake activity written by createContactManually above
  // (activity_type/title/description/entity_type/status) — the route's
  // `notes: JSON.stringify(...)` spelling is deliberately NOT ported, because the
  // timeline reader selects title/description and would have shown nothing.
  const archivedRow = archived[0] as { contact_user_id?: string | null; agent_id?: string | null }
  // The comment above is precisely about a record that "vanished with no entry
  // saying who removed it or when". A rejected insert reproduces that exactly,
  // so this one reports instead of assuming.
  const { error: archiveActivityError } = await supabase.from("activities").insert({
    brokerage_id:  params.brokerageId,
    agent_id:      params.agentId ?? archivedRow.agent_id ?? null,
    contact_id:    params.contactId,
    activity_type: "contact_archived",
    title:         "Contact Archived",
    description:   archivedRow.contact_user_id
      ? `Contact archived (${params.reason ?? "manual"}). Portal login retained — deleting the auth user is a separate admin action.`
      : `Contact archived (${params.reason ?? "manual"}).`,
    entity_type:   "contact",
    status:        "completed",
    completed_at:  now,
    agent_user_id: params.actorUserId ?? null,
    metadata:      {
      reason:          params.reason ?? "manual",
      archived_by:     params.actorUserId ?? null,
      contact_user_id: archivedRow.contact_user_id ?? null,
    },
    created_at:    now,
  })
  if (archiveActivityError) {
    console.error("[kernel/crm] contact_archived activity REJECTED — the archive left no trace on the timeline the CRM renders:", archiveActivityError.message)
  }

  return { success: true }
}

// ─── COMMAND 12: loadContactWorkspace ────────────────────────────────────────
/**
 * Returns the full contact workspace for the CRM detail view.
 * Runs 6 parallel queries — never blocks on a slow one.
 * All queries use maybeSingle() or limit(N).
 */
export async function loadContactWorkspace(params: {
  contactId: string
  brokerageId: string
  agentId?: string
  userType?: string
}): Promise<{
  success: boolean
  contact?: Record<string, unknown>
  activities?: Record<string, unknown>[]
  conversations?: Record<string, unknown>[]
  tasks?: Record<string, unknown>[]
  suppression?: Record<string, unknown>[]
  notes?: Record<string, unknown>[]
  error?: string
}> {
  const supabase = createServiceClient()

  let contactQuery = supabase
    .from("contacts")
    .select("*")
    .eq("id", params.contactId)
    .eq("brokerage_id", params.brokerageId)
    .is("deleted_at", null)

  if (params.userType === "agent" && params.agentId) {
    contactQuery = contactQuery.eq("agent_id", params.agentId)
  }

  const [
    { data: contact },
    { data: activities },
    { data: conversations },
    { data: tasks },
    { data: suppression },
  ] = await Promise.all([
    contactQuery.maybeSingle(),
    supabase
      .from("activities")
      .select("id, activity_type, title, description, created_at, status, agent_id")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", params.brokerageId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("conversations")
      // TOMBSTONE — `conversations.sentiment` removed from this select.
      // It was READ BY CODE AND WRITTEN BY NOBODY (census 1b): neither writer of
      // a conversations row (lib/kernel/conversation-thread.ts:63,
      // app/api/webhooks/meta-dm/route.ts) has ever named the column, so this
      // packet handed its consumer a null sentiment on every thread.
      // SURVIVOR: `conversation_insights.overall_sentiment`, written for every
      // analysed thread at lib/intelligence/conversation-insights.ts:281/314 and
      // reached in this same shape by lib/kernel/conversation-memory.ts:230 —
      // the contact-memory builder that actually reasons about mood. This packet
      // is a thread LIST (type, unread, last message); it does not reason about
      // sentiment, so it stops asking for a value that was never there rather
      // than growing a second embed for a field nothing here reads.
      .select("id, type, status, last_message_at, unread_count, message_count")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", params.brokerageId)
      .order("last_message_at", { ascending: false })
      .limit(20),
    supabase
      .from("tasks")
      .select("id, title, status, due_date, priority, description, assigned_to_agent_id")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", params.brokerageId)
      .is("completed_at", null)
      .order("due_date", { ascending: true })
      .limit(20),
    supabase
      .from("contact_suppression_list")
      .select("id, channel, suppression_reason, source, created_at")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", params.brokerageId)
      .limit(10),
  ])

  if (!contact) {
    return { success: false, error: "Contact not found or no access" }
  }

  return {
    success:       true,
    contact:       contact as Record<string, unknown>,
    activities:    (activities ?? []) as Record<string, unknown>[],
    conversations: (conversations ?? []) as Record<string, unknown>[],
    tasks:         (tasks ?? []) as Record<string, unknown>[],
    suppression:   (suppression ?? []) as Record<string, unknown>[],
  }
}

// ─── COMMAND 13: generateContactFollowupDraft ─────────────────────────────────
/**
 * Generates an AI follow-up draft for a contact and saves it to ai_message_drafts.
 * Uses the existing agent AI tool pattern — writes draft_body, status='pending'.
 * Caller must pass in the generated body (from an AI action) — this command persists it.
 */
export async function generateContactFollowupDraft(params: {
  contactId: string
  agentUserId: string
  brokerageId: string
  channel: "email" | "sms"
  draftBody: string
  draftSubject?: string
  triggerEvent?: string
}): Promise<CRMResult> {
  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("ai_message_drafts")
    .insert({
      agent_user_id: params.agentUserId,
      brokerage_id:  params.brokerageId,
      contact_id:    params.contactId,
      channel:       params.channel,
      draft_body:    params.draftBody,
      draft_subject: params.draftSubject ?? null,
      status:        "pending",
      trigger_event: params.triggerEvent ?? "manual_followup",
      created_at:    new Date().toISOString(),
    })
    .select("id")
    .maybeSingle()

  if (error || !data) {
    return { success: false, error: error?.message ?? "Draft insert failed" }
  }

  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType:  "contact",
    entityId:    params.contactId,
    event:   KernelEvent.CONTACT_FOLLOWUP_DRAFT_GENERATED,
    brokerageId: params.brokerageId,
    createdAt:   new Date().toISOString(),
    metadata:     { draft_id: data.id, channel: params.channel },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  return { success: true, data: { draftId: data.id } }
}

// ─── COMMAND 14: applyContactSuppressionState — REMOVED (duplicate) ──────────
/* ─────────────────────────────────────────────────────────────────────────────
 * TOMBSTONE — `applyContactSuppressionState` was DELETED as a DUPLICATE.
 *
 * SURVIVOR: `addSuppression` at lib/kernel/compliance/check-suppression.ts:578.
 *
 * It is the survivor because it is the one that RUNS. `applyContactSuppressionState`
 * had ZERO callers: `grep -rn applyContactSuppressionState` over app/ lib/
 * components/ scripts/ returned this definition, this file's header line, and the
 * re-export in lib/kernel/index.ts — nothing invoked it, ever. `addSuppression`
 * has three live callers (app/api/unsubscribe/route.ts, app/api/sms/inbound-optout/
 * route.ts, lib/direct-mail/mail-unsubscribe.ts). The header rule at the top of
 * this file — "ONLY this file writes contact_suppression_list via
 * applyContactSuppressionState()" — was never true of the running product, and is
 * corrected there.
 *
 * MERGED ONTO THE SURVIVOR BEFORE DELETING — this copy was the more CORRECT of
 * the two on three counts, and all three were carried across:
 *   1. `channel === 'mail'` → `contacts.direct_mail_opt_out`. The survivor had no
 *      'mail' arm at all, so a direct-mail opt-out set no contact flag and the two
 *      live mail senders (app/actions/ai-isa/engage-contact.ts:492/612,
 *      app/api/cron/farm-mail-weekly) kept sending.
 *   2. `channel === 'phone'` → `dnc_status` as well as `call_stop_flag`. The
 *      survivor wrote only `call_stop_flag`. (The survivor additionally now writes
 *      `phone_opt_out`, which NEITHER copy had and which lib/lead-intent/
 *      lead-opt-out.ts and app/actions/ai-isa/process-opt-out.ts both key on.)
 *   3. A per-channel `consent_type` instead of a two-way branch over a four-member
 *      union. The survivor ledgered a MAIL opt-out and a PHONE/DNC request both as
 *      'sms_stop'.
 *
 * NOT MERGED, deliberately and with the reason stated:
 *   · `.eq('brokerage_id', …)` on the `contacts` UPDATE. The other predicate is
 *     `.eq('id', …)` — the PRIMARY KEY, which already identifies exactly one row in
 *     exactly one tenant. A second predicate cannot narrow a PK lookup; it can only
 *     turn a legitimate opt-out into a zero-row miss when the caller's brokerageId
 *     and the contact's disagree. The survivor instead SELECTS THE UPDATED ID BACK,
 *     which is what actually catches a miss (a zero-row UPDATE is not an error).
 *   · The raw `lifecycle_events` INSERT. It bypassed lib/events/event-helpers.ts —
 *     the canonical emitter — so it wrote a row without the `source`/`dedupe_key`
 *     shape that path stamps, and `KernelEvent.CONTACT_SUPPRESSION_APPLIED` has
 *     ZERO consumers repo-wide (grep: this file and the enum declaration at
 *     lib/kernel/events.ts:521, nothing else). Copying it across would have merged a
 *     defect and added a write nothing reads. If an owner wants a suppression event,
 *     it should be emitted through event-helpers, and that is a decision, not a gap.
 *
 * ALSO FIXED IN THE SURVIVOR AND PRESENT IN NEITHER COPY: both discarded all three
 * write results and returned without checking them. supabase-js RESOLVES refusals,
 * so a foreign-key violation on the suppression row read as success — which is how
 * the unsubscribe endpoint came to report suppressions it had not performed. The
 * survivor now returns AddSuppressionResult and every caller checks it.
 * ───────────────────────────────────────────────────────────────────────────── */

// Imported at the foot (wave 159 QZ10) so the file:line references other files hold into this one stay true.
import type { ContactCreationResult } from "@/lib/contact-promotion/contact-creator"
