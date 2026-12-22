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
import {
  captureContact,
  closeLeadsOntoContact,
  findCaptureCandidates,
  findOpenLeadsForPerson,
  type CaptureClient,
} from "@/lib/contact-pipeline/contact-capture"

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

  // Already a contact here (they have done business, or contacted the agent before): the referral points at them.
  try {
    const existing = await findCaptureCandidates(svc, p.brokerageId, { email, phone })
    if (existing[0]?.id) { out.contactId = String(existing[0].id); out.how = "existing_contact"; return out }
  } catch (e) {
    out.warnings.push(`contact lookup refused (${e instanceof Error ? e.message : String(e)}) — landing as a lead`)
  }

  const open = await findOpenLeadsForPerson(svc, { brokerageId: p.brokerageId, emails: [email], phones: [phone] })
  out.warnings.push(...open.warnings)
  if (open.ids[0]) { out.leadId = open.ids[0]; out.how = "existing_lead"; return out }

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
