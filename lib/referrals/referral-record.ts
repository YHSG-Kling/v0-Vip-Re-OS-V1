/**
 * lib/referrals/referral-record.ts
 *
 * THE ONE `referrals` INSERT (lane 76A). Extracted from
 * app/actions/referrals/referral-actions.ts::createReferral — a "use server"
 * export, session-gated (auth.getUser + getAgentContext), which a customer-facing
 * AI tool can never call: the person talking to the AI IS the referrer, not a
 * staff session. Rather than a second insert shape in the tool (CLAUDE.md §6),
 * the insert moved HERE and createReferral now calls it — one writer, two call
 * sites (the staff dialog and lib/ai-isa/capability-catalogue.ts::
 * buildCaptureReferralTool).
 *
 * IDENTITY CLASSES (CLAUDE.md §3): referrals.referrer_contact_id and
 * referred_contact_id are contacts.id; referred_lead_id is leads.id; agent_id is
 * agents.id (never users.id — lifecycle_events.actor_user_id is the users.id
 * slot and belongs to the CALLER's emitKernelEvent, not here).
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import { DEFAULT_REFERRAL_STATUS, REFERRAL_TERMINAL_WON, type ReferralStatus } from "@/lib/referrals/referral-status"
import { bestCaptureMatch, captureContact, closeLeadsOntoContact, findCaptureCandidates, findOpenLeadsForPerson, type CaptureClient } from "@/lib/contact-pipeline/contact-capture" // the referred person's landing, folded below

export interface ReferralRecordInput {
  brokerageId: string
  /** agents.id */
  agentId: string | null
  partnerId?: string | null
  /** contacts.id of the person being referred (already captured), if any. */
  referredContactId?: string | null
  /** leads.id of the person being referred, if the referral points at a lead. */
  referredLeadId?: string | null
  /** contacts.id of the person who SENT the referral, when they are a contact. */
  referrerContactId?: string | null
  referralName?: string | null
  referralSource?: string | null
  commissionAmount?: number | null
  valueEstimate?: number | null
  commissionPotential?: number | null
  /** Free-text referrer when no contact record is linked. */
  referredBy?: string | null
  sourceContactName?: string | null
  notes?: string | null
  status?: ReferralStatus
}

export async function insertReferralRecord(
  db: SupabaseClient,
  input: ReferralRecordInput,
): Promise<{ ok: true; id: string; status: ReferralStatus } | { ok: false; error: string }> {
  const status = input.status ?? DEFAULT_REFERRAL_STATUS
  const { data, error } = await db
    .from("referrals")
    .insert({
      brokerage_id: input.brokerageId,
      agent_id: input.agentId,
      partner_id: input.partnerId ?? null,
      referred_contact_id: input.referredContactId ?? null,
      referred_lead_id: input.referredLeadId ?? null,
      referrer_contact_id: input.referrerContactId ?? null,
      status,
      referral_name: input.referralName ?? null,
      referral_source: input.referralSource ?? null,
      commission_amount: input.commissionAmount ?? null,
      value_estimate: input.valueEstimate ?? null,
      commission_potential: input.commissionPotential ?? null,
      referred_by: input.referredBy?.trim() || null,
      source_contact_name: input.sourceContactName?.trim() || null,
      notes: input.notes?.trim() || null,
      // A referral can ARRIVE already closed (a partner tells you about a deal
      // that has since settled). updateReferralStatus stamps closed_at on the
      // transition; nothing stamped it on creation, so such a row read as an
      // open referral forever. converted_at rides along because the ROI
      // rollups key on it.
      ...(status === REFERRAL_TERMINAL_WON
        ? { closed_at: new Date().toISOString(), converted_at: new Date().toISOString() }
        : { closed_at: null, converted_at: null }),
    })
    .select("id")
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? "no row returned" }
  // RELATIONSHIP GRAPH (wave 102, lane 102B): a referral with a known referrer contact IS a
  // referred_by fact (referred contact or lead → referrer contact) — derived here at the survivor
  // writer. The referrals row stays the record; a lost edge is logged, never fails the referral.
  const referred = input.referredContactId
    ? { type: "contact" as const, id: input.referredContactId }
    : input.referredLeadId ? { type: "lead" as const, id: input.referredLeadId } : null
  if (referred && input.referrerContactId) {
    try {
      const { upsertRelationship } = await import("@/lib/kernel/relationship-graph")
      const edge = await upsertRelationship(db, {
        brokerageId: input.brokerageId,
        from: referred,
        to: { type: "contact", id: input.referrerContactId },
        type: "referred_by",
        evidence: { source: "referrals", confidence: 0.9, observed_at: new Date().toISOString() },
      })
      if (!edge.ok && !edge.degraded) console.error(`[insertReferralRecord] referred_by edge not written: ${edge.error}`)
    } catch (e) {
      console.error("[insertReferralRecord] relationship edge derivation failed (non-blocking)", e)
    }
  }
  return { ok: true, id: (data as { id: string }).id, status }
}

// ─── THE REFERRED PERSON — folded from lib/referrals/referred-person.ts, wave 159 round QZ: one module per domain / import cap ──
// TOMBSTONE: lib/referrals/referred-person.ts is gone. Its whole body (the header below, ReferralChannel, ReferredPersonLanding,
// landReferredPerson, referrerCustomerAgentId, promoteReferralLeadOnDirectContact) moved here unchanged; its contact-capture
// import now sits with this file's imports at the top. It lives beside insertReferralRecord because the same two recorders call
// both, one after the other (createReferral in app/actions/referrals/referral-actions.ts, and buildCaptureReferralTool in
// lib/ai-isa/capability-catalogue.ts); lib/communications/inbound-record.ts imports promoteReferralLeadOnDirectContact from here.
/**
 * THE REFERRED PERSON — where someone a partner, client or AI conversation refers lands, and when they become a contact.
 *
 * Owner, 2026-12-21: "a person is only classified as a contact type if they have ever done business with the
 * agent/team/brokerage … a referral would be a lead because they havent been qualified yet." — and, correcting the same
 * day: "they are only a contact with no consent if the referral contacts the agent directly".
 *
 * So there are two moments, and this file owns both:
 *   1. landReferredPerson — a referral is RECORDED (the staff dialog, app/actions/referrals/referral-actions.ts::
 *      createReferral, and the AI ISA's capture_referral tool, lib/ai-isa/capability-catalogue.ts). The referred person
 *      is a brokerage LEAD (§5: leads belong to the brokerage), never a contact. A person already on the contact roster
 *      stays that contact; a same-person open lead is reused, not duplicated; a referral the lead gate cannot take yet
 *      (no real first + last name, or no email) goes through the raw pipeline so enrichment can finish it.
 *   2. promoteReferralLeadOnDirectContact — the referred person CONTACTS the agent directly (an inbound message
 *      recorded by lib/communications/inbound-record.ts). Only then do they become a contact, with NO consent
 *      (tcpa_consent false: reaching out is not permission to market), and the lead closes onto the contact.
 *
 * TOMBSTONE: both recorders used to call captureContact(tcpa_consent:false) at the moment of RECORDING, which made every
 * referred person a contact before they had done business or said a word to the agent.
 */

export type ReferralChannel = "staff_referral" | "ai_conversation"

export interface ReferredPersonLanding {
  /** The person is already on the contact roster in this tenant — the referral links to that contact. */
  contactId: string | null
  /** A brokerage lead (new, or a same-person open lead reused). */
  leadId: string | null
  /** The lead gate could not take them yet — landed raw for enrichment. */
  rawId: string | null
  how: "existing_contact" | "existing_lead" | "lead" | "raw" | "not_landed"
  warnings: string[]
}

export async function landReferredPerson(
  svc: CaptureClient,
  p: {
    brokerageId: string
    firstName: string | null
    lastName: string | null
    email: string | null
    phone: string | null
    channel: ReferralChannel
    note?: string | null
  },
  deps: {
    createLead?: typeof import("@/lib/kernel/crm").createLeadOnlyRecordForAcquisitionSource
    ingestRaw?: typeof import("@/lib/kernel/scraping").ingestRawSourceBatch
  } = {},
): Promise<ReferredPersonLanding> {
  const out: ReferredPersonLanding = { contactId: null, leadId: null, rawId: null, how: "not_landed", warnings: [] }
  const email = (p.email ?? "").trim() || null
  const phone = (p.phone ?? "").trim() || null
  if (!p.brokerageId || (!email && !phone)) { out.warnings.push("no tenant or no email/phone — nothing to land"); return out }

  // Already a contact here (they have done business, or contacted the agent before): the referral points at them — only
  // when the capture's own same-person verdict says it IS them (bestCaptureMatch: an exact email, or name + email + phone
  // at the dedup threshold). A shared household phone alone, under another name and email, is someone else: they land below.
  try {
    const existing = await findCaptureCandidates(svc, p.brokerageId, { email, phone })
    const match = bestCaptureMatch(existing, { first_name: p.firstName, last_name: p.lastName, email, phone })
    if (match.samePerson && match.id) { out.contactId = String(match.id); out.how = "existing_contact"; return out }
  } catch (e) {
    out.warnings.push(`contact lookup refused (${e instanceof Error ? e.message : String(e)}) — landing as a lead`)
  }

  // A same-person OPEN lead is reused — by the SAME verdict as the contact roster above (Vercel review on fe1c378a1: the
  // email-OR-phone finder alone handed a referral the household phone's OTHER person's lead, and the referred person was
  // never recorded). The finder narrows; bestCaptureMatch decides. A refused read of the candidates reuses nothing.
  const open = await findOpenLeadsForPerson(svc, { brokerageId: p.brokerageId, emails: [email], phones: [phone] })
  out.warnings.push(...open.warnings)
  if (open.ids.length) {
    const { data: rows, error: rowsErr } = await svc.from("leads").select("id, first_name, last_name, email, phone")
      .eq("brokerage_id", p.brokerageId).is("contact_id", null).in("id", open.ids)
    if (rowsErr) out.warnings.push(`open-lead read refused (${rowsErr.message}) — no lead reused`)
    else {
      const lead = bestCaptureMatch((rows ?? []) as Array<Record<string, any>>, { first_name: p.firstName, last_name: p.lastName, email, phone })
      if (lead.samePerson && lead.id) { out.leadId = String(lead.id); out.how = "existing_lead"; return out }
    }
  }

  const { evaluateCanonicalLeadEligibility } = await import("@/lib/lead-pipeline/canonical-lead-eligibility")
  const gate = evaluateCanonicalLeadEligibility({ first_name: p.firstName ?? undefined, last_name: p.lastName ?? undefined, email: email ?? undefined, phone: phone ?? undefined })
  if (gate.eligible) {
    const createLead = deps.createLead ?? (await import("@/lib/kernel/crm")).createLeadOnlyRecordForAcquisitionSource
    const made = await createLead({
      brokerage_id: p.brokerageId,
      agent_id: null, // a brokerage lead (§5) — referrals.agent_id records who received the referral
      first_name: p.firstName ?? undefined,
      last_name: p.lastName ?? undefined,
      email: email ?? undefined,
      phone: phone ?? undefined,
      source: "referral",
      source_family: "lead",
      source_channel: p.channel,
    })
    const madeLeadId = made.data?.leadId
    if (made.success && typeof madeLeadId === "string" && madeLeadId) { out.leadId = madeLeadId; out.how = "lead"; return out }
    out.warnings.push(`lead door refused: ${made.success ? "no id returned" : made.error}`)
  }

  // Not a lead yet (no full name or no email): the raw pipeline enriches it and the lead gate decides later.
  const ingestRaw = deps.ingestRaw ?? (await import("@/lib/kernel/scraping")).ingestRawSourceBatch
  const ingest = await ingestRaw({
    brokerageId: p.brokerageId,
    marketId: null,
    source: "referral",
    sourceFamily: "inbound_intake",
    sourceChannel: p.channel,
    records: [{
      sourceRecordId: `referral-${p.channel}-${email ?? phone}-${Date.now()}`,
      source: "referral",
      behaviorType: "referral",
      intentType: "unknown",
      intentSignals: ["referral"],
      firstName: p.firstName,
      lastName: p.lastName,
      email,
      phone,
      propertyAddress: null,
      sourceUrl: null,
      motivationScore: null,
      rawPayload: { channel: p.channel, note: (p.note ?? "").slice(0, 2000) || null },
    }],
    executionId: null,
    marketGeo: null,
    batchCostUsd: null,
  })
  if (ingest.inserted === 1 && ingest.rawIds[0]) { out.rawId = ingest.rawIds[0]; out.how = "raw"; return out }
  out.warnings.push(`raw landing did not insert (not_viable=${ingest.skipped_not_viable}, duplicate=${ingest.skipped_duplicate})`)
  return out
}

/**
 * "If they are customers of an agent then they can refer them to the agent" (owner, 2026-12-21): the referral — and the
 * contact the referred person later becomes — belongs to the agent whose customer the referrer is. Null when the contact
 * has no agent (or the read refuses); the caller then falls back to the recording seat's agent.
 */
export async function referrerCustomerAgentId(svc: CaptureClient, p: { brokerageId: string; contactId: string }): Promise<string | null> {
  const { data, error } = await svc.from("contacts").select("agent_id").eq("id", p.contactId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (error) return null
  return ((data ?? null) as { agent_id?: string | null } | null)?.agent_id ?? null
}

/**
 * A referred LEAD contacted the agent directly → a contact with no consent, the lead closed onto it. Returns
 * contactId null (and changes nothing) for any lead that did not come from a referral, or when the capture refuses —
 * the inbound is then recorded on the lead exactly as before.
 */
export async function promoteReferralLeadOnDirectContact(
  svc: CaptureClient,
  p: { brokerageId: string; leadId: string; agentIdHint?: string | null },
  deps: { capture?: typeof captureContact } = {},
): Promise<{ contactId: string | null; warnings: string[] }> {
  const warnings: string[] = []
  const { data: lead, error } = await svc.from("leads")
    .select("id, source, first_name, last_name, email, phone, contact_id")
    .eq("id", p.leadId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (error) return { contactId: null, warnings: [`referral check: lead read refused (${error.message})`] }
  const l = (lead ?? null) as { source?: string | null; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; contact_id?: string | null } | null
  if (!l || l.contact_id) return { contactId: null, warnings }

  const { data: refs, error: refErr } = await svc.from("referrals").select("id, agent_id")
    .eq("brokerage_id", p.brokerageId).eq("referred_lead_id", p.leadId).limit(1)
  if (refErr) warnings.push(`referral check: referrals read refused (${refErr.message})`)
  const ref = ((refs ?? []) as Array<{ agent_id?: string | null }>)[0] ?? null
  if (l.source !== "referral" && !ref) return { contactId: null, warnings }

  let contactId: string
  try {
    const captured = await (deps.capture ?? captureContact)({
      brokerageId: p.brokerageId,
      ownerAgentId: ref?.agent_id ?? p.agentIdHint ?? null,
      first_name: l.first_name ?? null,
      last_name: l.last_name ?? null,
      email: l.email ?? null,
      phone: l.phone ?? null,
      source: "referral",
      tcpa_consent: false, // reaching out is not consent to market — owner: "a contact with no consent"
      notes: "Referred person contacted the agent directly",
    }, { client: svc })
    contactId = captured.contactId
  } catch (e) {
    return { contactId: null, warnings: [...warnings, `referred lead not promoted (recorded on the lead): ${e instanceof Error ? e.message : String(e)}`] }
  }
  const closed = await closeLeadsOntoContact(svc, { brokerageId: p.brokerageId, contactId, leadIds: [p.leadId] })
  return { contactId, warnings: [...warnings, ...closed.warnings] }
}
