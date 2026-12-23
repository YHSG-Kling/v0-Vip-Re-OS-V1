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
import { createHash } from "node:crypto"
import {
  bestCaptureMatch, captureContact, closeLeadsOntoContact, confirmOpenLeadsForPerson, findCaptureCandidates, findOpenLeadsForPerson, recordIdentityReview,
  CAPTURE_MERGE_WITHHELD, type CaptureClient, type CaptureContactEffects, type IdentityVerdict,
} from "@/lib/contact-pipeline/contact-capture" // the referred person's landing + THE identity verdict, folded below
import { foldNameForMatch } from "@/lib/lead-pipeline/fuzzy-matcher"
import { isReferralAgreementType, isReferralPartnerType, spherePartnerMoneyRefusal } from "@/lib/referrals/partner-vocabulary" // the live CHECK's vocabulary (lane SP: the one partner insert)
import { CONTACT_INTENTS, MET_IN_PERSON_ACTIVITY_TYPE, SPHERE_PARTNER_TYPE, isSpherePartner, type ContactIntent } from "@/lib/contact-types"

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
  /** Wave 159 Dec 22 (lane RF, owner §5 "anyone can provide a referral"): leads.id of a referrer who is a LEAD (an AI
   *  conversation with a lead). referrals has no lead-referrer column, so it is not forced into a contact FK: the fact rides
   *  the relationship graph (referred_by → the lead) and the row's referred_by / source_contact_name carry the name. */
  referrerLeadId?: string | null
  /** Wave 159 Dec 23 (lane ID): agents.id of an agent who handed their OWN client to a colleague (agent-to-agent; earns the
   *  agreed fee at close) and that fee percent — written only when given, so every other door's row is unchanged. */
  referringAgentId?: string | null
  referralFeePct?: number | null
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

// Wave 159 Dec 22 (lane RF): its one product caller is runReferralIntake below — every referral door (createReferral, the AI
// ISA tool, the import) reaches the insert through recordReferral. Kept exported: it is THE referral insert (a live internal
// helper of a reached module, never a second writer).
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
      ...(input.referringAgentId ? { referring_agent_id: input.referringAgentId, referral_fee_pct: input.referralFeePct ?? null } : {}),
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
  const referrer = input.referrerContactId
    ? { type: "contact" as const, id: input.referrerContactId }
    : input.referrerLeadId ? { type: "lead" as const, id: input.referrerLeadId } : null
  if (referred && referrer && !(referred.type === referrer.type && referred.id === referrer.id)) {
    try {
      const { upsertRelationship } = await import("@/lib/kernel/relationship-graph")
      const edge = await upsertRelationship(db, {
        brokerageId: input.brokerageId,
        from: referred,
        to: referrer,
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
 * THE REFERRED PERSON — where someone a partner, client, AI conversation or import refers lands, and when they become a contact.
 *
 * WAVE 159 DEC 22 (lane RF) — OWNER §5 SUPERSEDES the 2026-12-21 lead-first rulings that this header used to quote ("a referral
 * would be a lead because they havent been qualified yet"; "they are only a contact with no consent if the referral contacts the
 * agent directly"; "they are only referrals if the current customer gives the business their name"). In force now:
 *   · "Anyone can provide a referral." The referrer need not be a customer or a registered partner — recordReferral below takes
 *     a contact, a partner, a lead (an AI conversation) or a plain name, and never forces a referrer into a contact.
 *   · "A referral from an agent's existing book of business directed to that same agent is a directly assigned Contact, not a
 *     general brokerage Lead" — recordReferral's DIRECT BOOK branch (captureContact, skipAutoAssign + the owner).
 *   · A GENERAL referral is still a brokerage LEAD (or raw intake) — landReferredPerson, below, unchanged in role.
 *   · A referred lead who writes in directly becomes a contact WITH the inquiry's own scope recorded — never blanket marketing
 *     consent, and never "no permission" (promoteReferralLeadOnDirectContact).
 * Every identity decision is THE verdict (lib/contact-pipeline/contact-capture.ts bestCaptureMatch): match | new | ambiguous |
 * unresolved. Nothing is attached to the first hit, and no uncertain lead is closed.
 *
 * TOMBSTONE: both recorders used to call captureContact(tcpa_consent:false) at the moment of RECORDING for EVERY referral (a
 * general referral included); the direct-book branch is now the only one that creates a contact at recording, and only for
 * the referrer's own active agent.
 */

export type ReferralChannel = "staff_referral" | "ai_conversation" | "public_form" | "import"

/** The identity verdict the landing acted on (THE verdict — bestCaptureMatch), ids only. */
export interface ReferredIdentity { verdict: IdentityVerdict; reasons: string[]; candidateIds: string[] }

export interface ReferredPersonLanding {
  /** The person is already on the contact roster in this tenant — the referral links to that contact. */
  contactId: string | null
  /** A brokerage lead (new, or a same-person open lead reused). */
  leadId: string | null
  /** The lead gate could not take them yet — landed raw for enrichment. */
  rawId: string | null
  how: "existing_contact" | "existing_lead" | "lead" | "raw" | "not_landed"
  warnings: string[]
  /** Wave 159 Dec 22 (lane RF): what the verdict said about the contact roster and the open leads. A landing beside an
   *  `ambiguous` / `unresolved` verdict is a NEW record with an identity review recorded — never a guess at an existing one. */
  identity?: { contacts: ReferredIdentity; leads: ReferredIdentity | null }
}

/** The GENERAL branch's landing (identity verdict over contacts and open leads, lead gate, raw fallback). Every production door
 *  reaches it through recordReferral (runReferralIntake); test:referred-person L1–L9 prove it directly. */
export async function landReferredPerson(
  svc: CaptureClient,
  p: {
    brokerageId: string
    firstName: string | null
    lastName: string | null
    email: string | null
    phone: string | null
    phoneSecondary?: string | null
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
  const phoneSecondary = (p.phoneSecondary ?? "").trim() || null
  if (!p.brokerageId || (!email && !phone)) { out.warnings.push("no tenant or no email/phone — nothing to land"); return out }
  const person = { first_name: p.firstName, last_name: p.lastName, email, phone, phone_secondary: phoneSecondary }

  // Already a contact here (they have done business, or contacted the agent before): the referral points at them — only
  // when THE identity verdict says it IS them (bestCaptureMatch, wave 159 Dec 22: an evidence model — a unique email with no
  // conflicting name, or the same full name + a shared phone). A shared household phone under another name is someone else
  // and lands below; a shared email under conflicting names is AMBIGUOUS and lands below WITH an identity review; a refused
  // read is UNRESOLVED and lands below the same way — nobody is attached to the first hit.
  let contactVerdict: ReferredIdentity
  try {
    const existing = await findCaptureCandidates(svc, p.brokerageId, person)
    const match = bestCaptureMatch(existing, person)
    contactVerdict = { verdict: match.verdict, reasons: match.reasons, candidateIds: match.candidateIds }
    if (match.verdict === "match" && match.id) {
      out.contactId = String(match.id); out.how = "existing_contact"
      out.identity = { contacts: contactVerdict, leads: null }
      return out
    }
  } catch (e) {
    contactVerdict = { verdict: "unresolved", reasons: ["candidate_read_refused"], candidateIds: [] }
    out.warnings.push(`contact lookup refused (${e instanceof Error ? e.message : String(e)}) — landing as a lead, identity unresolved`)
  }

  // A same-person OPEN lead is reused — by the SAME verdict as the contact roster above (Vercel review on fe1c378a1: the
  // email-OR-phone finder alone handed a referral the household phone's OTHER person's lead, and the referred person was
  // never recorded). The finder narrows; the verdict decides. A refused read of the candidates reuses nothing.
  let leadVerdict: ReferredIdentity | null = null
  const open = await findOpenLeadsForPerson(svc, { brokerageId: p.brokerageId, emails: [email], phones: [phone, phoneSecondary] })
  out.warnings.push(...open.warnings)
  if (open.warnings.some((w) => /refused/.test(w))) leadVerdict = { verdict: "unresolved", reasons: ["open_lead_read_refused"], candidateIds: [] }
  if (open.ids.length) {
    const { data: rows, error: rowsErr } = await svc.from("leads").select("id, first_name, last_name, email, phone, phone_secondary")
      .eq("brokerage_id", p.brokerageId).is("contact_id", null).in("id", open.ids)
    if (rowsErr) {
      out.warnings.push(`open-lead read refused (${rowsErr.message}) — no lead reused`)
      leadVerdict = { verdict: "unresolved", reasons: ["open_lead_read_refused"], candidateIds: [] }
    } else {
      const lead = bestCaptureMatch((rows ?? []) as Array<Record<string, any>>, person)
      if (lead.verdict === "match" && lead.id && leadVerdict?.verdict !== "unresolved") {
        out.leadId = String(lead.id); out.how = "existing_lead"
        out.identity = { contacts: contactVerdict, leads: { verdict: lead.verdict, reasons: lead.reasons, candidateIds: lead.candidateIds } }
        return out
      }
      if (lead.verdict === "ambiguous" || leadVerdict?.verdict !== "unresolved") leadVerdict = { verdict: lead.verdict, reasons: lead.reasons, candidateIds: lead.candidateIds }
    }
  }
  out.identity = { contacts: contactVerdict, leads: leadVerdict }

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
    if (made.success && typeof madeLeadId === "string" && madeLeadId) {
      out.leadId = madeLeadId; out.how = "lead"
      // BOTH PHONES (owner §4/§6): the lead door takes one phone; the second lands on the same row, fill-if-empty, counted.
      if (phoneSecondary) {
        const { data: up, error: upErr } = await svc.from("leads").update({ phone_secondary: phoneSecondary })
          .eq("id", madeLeadId).eq("brokerage_id", p.brokerageId).is("phone_secondary", null).select("id")
        if (upErr) out.warnings.push(`second phone not kept on the lead: ${upErr.message}`)
        else if (!Array.isArray(up) || up.length === 0) out.warnings.push("second phone not kept on the lead: the update matched no row")
      }
      await reviewLanding(svc, p.brokerageId, out)
      return out
    }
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
      rawPayload: { channel: p.channel, note: (p.note ?? "").slice(0, 2000) || null, ...(phoneSecondary ? { phone_secondary: phoneSecondary } : {}) },
    }],
    executionId: null,
    marketGeo: null,
    batchCostUsd: null,
  })
  if (ingest.inserted === 1 && ingest.rawIds[0]) { out.rawId = ingest.rawIds[0]; out.how = "raw"; return out }
  out.warnings.push(`raw landing did not insert (not_viable=${ingest.skipped_not_viable}, duplicate=${ingest.skipped_duplicate})`)
  return out
}

/** A NEW lead landed beside an ambiguous / unresolved verdict → the identity review (ids only) for the Data Steward. */
async function reviewLanding(svc: CaptureClient, brokerageId: string, out: ReferredPersonLanding): Promise<void> {
  const id = out.identity
  if (!id || !out.leadId) return
  const unsure = [id.contacts, id.leads].filter((v): v is ReferredIdentity => !!v && (v.verdict === "ambiguous" || v.verdict === "unresolved"))
  if (!unsure.length) return
  const review = await recordIdentityReview(svc, {
    brokerageId, entity: { type: "lead", id: out.leadId },
    verdict: unsure.some((v) => v.verdict === "unresolved") ? "unresolved" : "ambiguous",
    reasons: [...new Set(unsure.flatMap((v) => v.reasons))],
    candidates: [...id.contacts.candidateIds.map((c) => ({ type: "contact" as const, id: c })), ...(id.leads?.candidateIds ?? []).map((l) => ({ type: "lead" as const, id: l }))],
    source: "referral",
  })
  out.warnings.push(...review.warnings)
}

// TOMBSTONE (wave 159 Dec 22, lane RF): referrerCustomerAgentId — "the referral belongs to the agent whose customer the
// referrer is" (owner 2026-12-21) — stood here, called by createReferral and the AI tool. Both now run recordReferral, and the
// rule lives in runReferralIntake (lib/referrals/referral-record.ts, step 1: the referrer contact read in this tenant →
// bookAgentId → that agent's seat read, ACTIVE only — owner §5 "only to an active agent seat"). Its proof moved with it
// (test:referred-person RR-01..03 credit the referrer's agent; RR-S1 the cross-tenant control; RR-S2 the inactive seat).

// ═══ THE ONE GOVERNED REFERRAL WORKFLOW (wave 159 Dec 22, lane RF — owner §5, superseding the 2026-12-21 lead-first rulings) ═══
/**
 * recordReferral — every referral intake runs THIS: the staff dialog (app/actions/referrals/referral-actions.ts createReferral),
 * the AI ISA's capture_referral tool (lib/ai-isa/capability-catalogue.ts), the import's referred-person rows
 * (app/actions/lead-import/import-actions.ts). Owner §5: "Anyone can provide a referral. A referral from an agent's existing book
 * of business directed to that same agent is a directly assigned Contact, not a general brokerage Lead."
 *
 *   0. TENANT + REFERRER — the tenant is the caller's verified one (a session, a locked AI context; never a body). The referrer
 *      is read IN THIS TENANT: a contact (any contact — a current customer, a Lifetime Customer or an ordinary sphere
 *      relationship; the referrer need not be a past client and is never re-typed), a referral partner, a lead (an AI
 *      conversation), or just a name. A contact or partner id that is not this tenant's is refused with nothing written and
 *      nothing of the other tenant echoed (RR-S1).
 *   1. IDENTITY — THE verdict (bestCaptureMatch) over the tenant's contacts; candidates gathered by email and BOTH phones.
 *   2. BRANCH —
 *      DIRECT BOOK: the referrer is a contact ASSIGNED to an agent and the referral goes to that same agent (no other agent
 *        was asked for) whose seat is ACTIVE. The referred person becomes a CONTACT assigned to that agent at once (team scope,
 *        referral linkage, enrichment through the canonical engine) — no Lead Desk, no round robin (skipAutoAssign + the
 *        owner), no AI ISA qualification, no consent, no unsolicited automated welcome / portal invite / video (the Arbiter
 *        decides the first touch). A matching OPEN LEAD (by the verdict) is promoted onto the contact exactly once
 *        (closeLeadsOntoContact: history + both phones, the lead inactive, the referral re-pointed). An existing contact of
 *        THIS agent is linked; one of ANOTHER agent (or of no agent) is linked but never duplicated or transferred — an
 *        ownership exception goes to the Data Steward's desk (RR-06). An INACTIVE seat receives nothing new: the referral
 *        keeps the referrer and the requested recipient, the person lands under the brokerage's policy (the general branch)
 *        and an exception is recorded (RR-S2).
 *      GENERAL: landReferredPerson — an existing contact is linked, a same-person open lead reused, otherwise a brokerage
 *        LEAD (or raw intake), qualified through the AI ISA and configured assignment. No consent fields are set.
 *   3. THE ROW — insertReferralRecord (the one insert), unless the same referrer already referred the same person (one credit,
 *      RR-R1); the partner counter; REFERRAL_RECEIVED (the award / sequence trigger) only for a NEW row.
 * IDEMPOTENT + CONCURRENCY-SAFE: wrapped in withActionLedger `referral.intake.record` keyed on (tenant, referrer, referred
 * identity, requested agent) — channel-independent, so the dialog, the AI and the import name one referral once. The live
 * UNIQUE index agent_action_ledger_idempotency_key_key makes the loser of a race replay the winner (RR-X1); a failed attempt
 * re-claims on retry. Free text (a note, "what they need") is never parsed: it cannot grant consent or pick an agent (RR-P1).
 */
export interface RecordReferralInput {
  /** The caller's VERIFIED tenant (a session / a locked AI context) — never a request body. */
  brokerageId: string
  channel: ReferralChannel
  /** users.id of the person who entered it (a staff seat), when there is one — recorded on the event, never the credit. */
  enteredByUserId?: string | null
  /** agents.id credited when no referrer's book applies (the entering seat's agent, the AI conversation's agent). */
  fallbackAgentId?: string | null
  referrer: { contactId?: string | null; partnerId?: string | null; leadId?: string | null; name?: string | null }
  referred: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null; phoneSecondary?: string | null }
  /** A referred lead the caller already holds (createReferral's referredLeadId) — used when no person details are given. */
  referredLeadId?: string | null
  /** Wave 159 Dec 23 (lane ID): a CONTACT the caller already holds — an agent handing their own client to a colleague
   *  (lib/referrals/agent-referral.ts createAgentReferral). Read in THIS tenant (fail closed); never re-identified, never moved. */
  referredContactId?: string | null
  /** agents.id of the agent who handed the client over (the fee earner) and the agreed fee percent — the agent-to-agent door. */
  referringAgentId?: string | null
  referralFeePct?: number | null
  /** agents.id the referrer asked for. DIRECT only when it is the referrer's own book agent; any other request is recorded on
   *  the row (the intended recipient) and the person follows the brokerage's assignment policy. Never from a model argument. */
  requestedAgentId?: string | null
  referralSource?: string | null
  referralName?: string | null
  sourceContactName?: string | null
  /** Free-text referrer as the person typed it (referrals.referred_by) — kept beside a linked referrer, never parsed. */
  referredBy?: string | null
  notes?: string | null
  status?: ReferralStatus
  commissionAmount?: number | null
  valueEstimate?: number | null
  commissionPotential?: number | null
}

export type ReferralException = "ownership_conflict" | "inactive_seat" | "identity_ambiguous" | "identity_unresolved"

export interface RecordReferralResult {
  ok: boolean
  referralId: string | null
  branch: "direct_book" | "general" | null
  referredContactId: string | null
  referredLeadId: string | null
  rawId: string | null
  how: string
  exceptions: ReferralException[]
  leadsClosed: string[]
  enrichmentQueued: boolean | null
  /** The same referrer had already referred this person — the existing row is returned, nothing new credited. */
  duplicate?: boolean
  /** The action ledger replayed an earlier attempt of this exact referral. */
  replay?: boolean
  /** Wave 159 Dec 23 (lane ID): the records an AMBIGUOUS identity verdict named for the referred person (ids only). */
  identityCandidateIds?: string[]
  refused?: "no_tenant" | "no_identity" | "referrer_not_found" | "partner_not_found" | "referrer_read_refused" | "not_landed" | "capture_failed" | "insert_failed" | "in_flight" | "ledger_refused"
  reason?: string
  idempotencyKey: string
  warnings: string[]
}

export interface RecordReferralDeps {
  capture?: typeof captureContact
  createLead?: typeof import("@/lib/kernel/crm").createLeadOnlyRecordForAcquisitionSource
  ingestRaw?: typeof import("@/lib/kernel/scraping").ingestRawSourceBatch
  emit?: (e: { entityType: "contact" | "lead"; entityId: string; brokerageId: string; contactId?: string; actorUserId?: string | null; metadata: Record<string, unknown> }) => Promise<unknown>
  /** The canonical enrichment enqueue (lib/enrichment/contact-enrichment-core.ts queueContactEnrichment) — a proof's seam. */
  queueEnrichment?: (p: { brokerageId: string; contactId: string; client: CaptureClient }) => Promise<unknown>
  /** The capture's best-effort side effects (a proof stubs the notification fan-out). */
  captureEffects?: CaptureContactEffects
}

/**
 * PURE — the referral's once-key: tenant + referrer + referred identity + requested agent (never the channel).
 *
 * Wave 159 Dec 23 (lane ID — the PR #52 review's finding, the household rule): the referred part names the PERSON, not only the
 * identifier. It used to be the e-mail, else the phone, else the name — so two members of one household referred by the same
 * referrer on a shared e-mail or phone got the SAME key, and the second referral replayed the first: "recorded", and nothing
 * recorded for that person. It is now the identifier PLUS the folded first and last name (foldNameForMatch), so spouse B is a
 * key of their own, while the same person re-submitted (same name, same identifier, any case or spacing) still collapses to one.
 * A person known by name only keeps the name-only form; a person named by id (the agent hand-off, an existing lead) is the id.
 * A variant spelling ("Jon" / "Jonathan") is a different key — the identity verdict and the one-credit check below decide it.
 */
function referralIntakeIdempotencyKey(input: Pick<RecordReferralInput, "brokerageId" | "referrer" | "referred" | "referredLeadId" | "referredContactId" | "referringAgentId" | "requestedAgentId">): string {
  const r = input.referrer
  const referrer = r.contactId ? `c:${r.contactId}` : r.partnerId ? `p:${r.partnerId}` : r.leadId ? `l:${r.leadId}` : input.referringAgentId ? `a:${input.referringAgentId}` : `n:${foldNameForMatch(r.name) || "anonymous"}`
  const email = String(input.referred.email ?? "").trim().toLowerCase()
  const digits = String(input.referred.phone ?? "").replace(/\D/g, "")
  const name = foldNameForMatch(`${input.referred.firstName ?? ""} ${input.referred.lastName ?? ""}`)
  const person = (identifier: string) => (name ? `${identifier}|n:${name}` : identifier)
  const referred = email ? person(`e:${email}`) : digits.length >= 10 ? person(`t:${digits.slice(-10)}`) : input.referredContactId ? `c:${input.referredContactId}` : input.referredLeadId ? `l:${input.referredLeadId}` : `n:${name}`
  return "ref:" + createHash("sha256").update([input.brokerageId, referrer, referred, input.requestedAgentId ?? ""].join("§")).digest("hex").slice(0, 40)
}

export async function recordReferral(svc: CaptureClient, input: RecordReferralInput, deps: RecordReferralDeps = {}): Promise<RecordReferralResult> {
  const idempotencyKey = referralIntakeIdempotencyKey(input)
  const base: RecordReferralResult = {
    ok: false, referralId: null, branch: null, referredContactId: null, referredLeadId: null, rawId: null, how: "not_landed",
    exceptions: [], leadsClosed: [], enrichmentQueued: null, idempotencyKey, warnings: [],
  }
  if (!input.brokerageId) return { ...base, refused: "no_tenant", reason: "no verified tenant — nothing recorded" }
  const email = (input.referred.email ?? "").trim() || null
  const phone = (input.referred.phone ?? "").trim() || null
  if (!email && !phone && !input.referredLeadId && !input.referredContactId) return { ...base, refused: "no_identity", reason: "the referred person needs a phone or an email" }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<RecordReferralResult>(
    {
      brokerageId: input.brokerageId,
      action: "referral.intake.record",
      actor: input.channel === "ai_conversation" ? { type: "manager", managerKey: "ai_isa" } : input.enteredByUserId ? { type: "user", userId: input.enteredByUserId } : { type: "system", userId: null },
      subject: { type: "person", ref: email ? "email" : phone ? "phone" : input.referredContactId ? "contact" : "lead" },
      idempotencyKey,
      reasonCode: input.channel === "ai_conversation" ? "CONVERSATION_RESPONSE" : "HUMAN_REQUESTED",
      reasonDetail: `referral via ${input.channel}`,
      riskClass: "LOW_RISK_WRITE",
      channel: input.channel,
      systemSource: "referral_intake",
      detail: { channel: input.channel, referrer_contact_id: input.referrer.contactId ?? null, partner_id: input.referrer.partnerId ?? null, requested_agent_id: input.requestedAgentId ?? null, ...(input.referringAgentId ? { referring_agent_id: input.referringAgentId } : {}) },
    },
    () => runReferralIntake(svc, input, deps, base),
    {
      settle: (r) => r.ok
        ? { status: "executed", outcome: r.duplicate ? "referral_duplicate" : `referral_${r.branch ?? "recorded"}`, provider: "referral_intake", providerRef: r.referralId ?? null }
        : { status: "failed", outcome: r.refused ?? "failed", error: r.reason ?? null },
      replay: (claim) => {
        if (claim.kind === "refused") return { ...base, refused: "ledger_refused", reason: `the action ledger refused the claim (${claim.error}) — nothing recorded (fail closed)` }
        if (claim.kind === "in_flight") return { ...base, refused: "in_flight", reason: "this exact referral is being recorded right now — not recorded twice" }
        const referralId = claim.entry.provider_ref ?? null
        return referralId
          ? { ...base, ok: true, replay: true, referralId, how: "replay" }
          : { ...base, refused: "insert_failed", reason: `an earlier attempt settled ${claim.entry.status} (${claim.entry.outcome ?? "no outcome"})` }
      },
    },
    { client: svc as never },
  )
}

async function runReferralIntake(svc: CaptureClient, input: RecordReferralInput, deps: RecordReferralDeps, base: RecordReferralResult): Promise<RecordReferralResult> {
  const out: RecordReferralResult = { ...base, warnings: [] }
  const tenant = input.brokerageId
  const email = (input.referred.email ?? "").trim() || null
  const phone = (input.referred.phone ?? "").trim() || null
  const phoneSecondary = (input.referred.phoneSecondary ?? "").trim() || null
  const person = { first_name: input.referred.firstName ?? null, last_name: input.referred.lastName ?? null, email, phone, phone_secondary: phoneSecondary }

  // 0 — THE REFERRER, read in THIS tenant (RR-S1: another tenant's id resolves to "not found" and nothing is written).
  let referrerAgentId: string | null = null
  let referrerName = (input.referrer.name ?? "").trim() || null
  if (input.referrer.contactId) {
    const { data, error } = await svc.from("contacts").select("id, agent_id, first_name, last_name").eq("id", input.referrer.contactId).eq("brokerage_id", tenant).maybeSingle()
    if (error) return { ...out, refused: "referrer_read_refused", reason: `the referrer could not be checked (${error.message}) — nothing recorded` }
    if (!data) return { ...out, refused: "referrer_not_found", reason: "the referrer is not a contact in this brokerage" }
    const c = data as { agent_id?: string | null; first_name?: string | null; last_name?: string | null }
    referrerAgentId = c.agent_id ?? null
    referrerName = referrerName ?? ([c.first_name, c.last_name].filter(Boolean).join(" ") || null)
  }
  // WAVE 159 DEC 23 (lane ID, owner directive §5: "a direct book referral → a Contact assigned immediately"): a referral from an
  // agent's OWN partner — referral_partners.agent_id is that agent, in this tenant, and the partner is active — is that agent's
  // book, exactly as a referral from their own contact is (OWNER RULING 2026-12-23, confirmed: "Yes, agent's contact" — the directive's text, read onto
  // the partner table). A brokerage-level partner (no agent), an inactive partner, or a partner of another agent asked to send to
  // someone else stays the GENERAL branch. What stood here read only `select("id")` — every partner referral went general.
  let partnerBookAgentId: string | null = null
  if (input.referrer.partnerId) {
    const { data, error } = await svc.from("referral_partners").select("id, agent_id, active").eq("id", input.referrer.partnerId).eq("brokerage_id", tenant).maybeSingle()
    if (error) return { ...out, refused: "referrer_read_refused", reason: `the referral partner could not be checked (${error.message}) — nothing recorded` }
    if (!data) return { ...out, refused: "partner_not_found", reason: "the referral partner is not in this brokerage" }
    const pr = data as { agent_id?: string | null; active?: boolean | null }
    if (pr.agent_id && pr.active === true) partnerBookAgentId = pr.agent_id
  }
  if (input.referrer.leadId && !referrerName) {
    const { data } = await svc.from("leads").select("first_name, last_name").eq("id", input.referrer.leadId).eq("brokerage_id", tenant).maybeSingle()
    const l = (data ?? null) as { first_name?: string | null; last_name?: string | null } | null
    referrerName = [l?.first_name, l?.last_name].filter(Boolean).join(" ") || null
  }

  // 2 — THE BRANCH. Direct book: the referrer's own agent (their contact's agent, or the agent who keeps the partner), nobody else
  // asked for.
  const bookAgentId = referrerAgentId ?? (input.referrer.contactId ? null : partnerBookAgentId)
  const wantsBook = !!bookAgentId && (!input.requestedAgentId || input.requestedAgentId === bookAgentId)
  let creditedAgentId: string | null = (wantsBook ? bookAgentId : input.requestedAgentId) ?? bookAgentId ?? input.fallbackAgentId ?? null
  let seat: BookSeat | null = null
  if (wantsBook && (email || phone)) {
    const read = await readBookSeat(svc, tenant, bookAgentId as string)
    if (read.error) out.warnings.push(`receiving agent's seat unreadable (${read.error}) — no direct assignment; the brokerage's policy applies`)
    seat = read.seat
    if (!read.error && (!seat || seat.is_active !== true)) {
      out.exceptions.push("inactive_seat")
      await raiseReferralException(svc, out, input.referrer.contactId
        ? { brokerageId: tenant, reason: "inactive_seat", entityType: "contact", entityId: input.referrer.contactId, detail: { requested_agent_id: bookAgentId } }
        : { brokerageId: tenant, reason: "inactive_seat", entityType: "referral_partner", entityId: input.referrer.partnerId as string, detail: { requested_agent_id: bookAgentId } })
    }
  }
  const direct = wantsBook && !!seat && seat.is_active === true

  if (direct) {
    out.branch = "direct_book"
    creditedAgentId = seat!.id
    // Wave 159 Dec 22 (lane SP2): the direct-book landing moved VERBATIM into landDirectBookContact below, so the sphere
    // partner's stated intent (recordSpherePartnerIntent — owner: "Their agent directly") runs the SAME steps.
    const landed = await landDirectBookContact(svc, deps, out, {
      tenant, seat: seat!, person, source: "referral", channel: input.channel, otherAgentsContact: "link",
      metadata: { referral_intake: { channel: input.channel, direct_book: true, referrer_contact_id: input.referrer.contactId ?? null, ...(input.referrer.contactId ? {} : { referrer_partner_id: input.referrer.partnerId ?? null }) } },
    })
    if (landed.refused) return { ...out, refused: landed.refused, reason: landed.reason }
  } else if (email || phone) {
    out.branch = "general"
    const landed = await landReferredPerson(svc, {
      brokerageId: tenant, firstName: person.first_name, lastName: person.last_name, email, phone, phoneSecondary,
      channel: input.channel, note: input.notes ?? null,
    }, { createLead: deps.createLead, ingestRaw: deps.ingestRaw })
    out.warnings.push(...landed.warnings)
    if (landed.how === "not_landed") return { ...out, refused: "not_landed", reason: `the referred person could not be recorded: ${landed.warnings.join("; ")}` }
    out.how = landed.how
    out.referredContactId = landed.contactId
    out.referredLeadId = landed.leadId ?? input.referredLeadId ?? null
    out.rawId = landed.rawId
    for (const v of [landed.identity?.contacts, landed.identity?.leads]) {
      if (v?.verdict === "ambiguous") out.identityCandidateIds = [...new Set([...(out.identityCandidateIds ?? []), ...v.candidateIds])]
      if (v?.verdict === "ambiguous" && !out.exceptions.includes("identity_ambiguous")) out.exceptions.push("identity_ambiguous")
      if (v?.verdict === "unresolved" && !out.exceptions.includes("identity_unresolved")) out.exceptions.push("identity_unresolved")
    }
  } else if (input.referredContactId) {
    // THE AGENT-TO-AGENT HAND-OFF (wave 159 Dec 23, lane ID — lib/referrals/agent-referral.ts createAgentReferral's direct insert
    // moved here): the person is a contact the brokerage already holds, named by id. Both ids came from a request body, so the
    // contact AND the receiving agent are read in THIS tenant and anything else refuses (fail closed, CLAUDE.md §4). Nobody is
    // re-identified, created or moved — the referral row records who works the client now and who earns the fee.
    out.branch = "general"
    out.how = "agent_handoff"
    const { data: held, error: heldErr } = await svc.from("contacts").select("id").eq("id", input.referredContactId).eq("brokerage_id", tenant).maybeSingle()
    if (heldErr) return { ...out, refused: "referrer_read_refused", reason: `the referred contact could not be checked (${heldErr.message}) — nothing recorded` }
    if (!held) return { ...out, refused: "not_landed", reason: "the referred contact is not in this brokerage" }
    if (input.requestedAgentId) {
      const { data: to, error: toErr } = await svc.from("agents").select("id").eq("id", input.requestedAgentId).eq("brokerage_id", tenant).maybeSingle()
      if (toErr) return { ...out, refused: "referrer_read_refused", reason: `the receiving agent could not be checked (${toErr.message}) — nothing recorded` }
      if (!to) return { ...out, refused: "not_landed", reason: "the receiving agent is not in this brokerage" }
    }
    out.referredContactId = input.referredContactId
  } else {
    out.branch = "general"
    out.how = "existing_lead"
    out.referredLeadId = input.referredLeadId ?? null
  }

  // 3 — ONE CREDIT: the same referrer already referred this person → that row, nothing new (RR-R1).
  const prior = await existingReferralFor(svc, tenant, input, out)
  if (prior) return { ...out, ok: true, duplicate: true, referralId: prior }

  const inserted = await insertReferralRecord(svc as never, {
    brokerageId: tenant,
    agentId: creditedAgentId,
    partnerId: input.referrer.partnerId ?? null,
    referrerContactId: input.referrer.contactId ?? null,
    referrerLeadId: input.referrer.leadId ?? null,
    referringAgentId: input.referringAgentId ?? null,
    referralFeePct: input.referralFeePct ?? null,
    referredContactId: out.referredContactId,
    referredLeadId: out.referredLeadId,
    status: input.status ?? DEFAULT_REFERRAL_STATUS,
    referralName: input.referralName ?? ([person.first_name, person.last_name].filter(Boolean).join(" ") || null),
    referralSource: input.referralSource ?? input.channel,
    commissionAmount: input.commissionAmount ?? null,
    valueEstimate: input.valueEstimate ?? null,
    commissionPotential: input.commissionPotential ?? null,
    referredBy: input.referredBy ?? (input.referrer.contactId || input.referrer.partnerId ? null : referrerName),
    sourceContactName: input.sourceContactName ?? referrerName,
    notes: input.notes ?? null,
  })
  if (!inserted.ok) return { ...out, refused: "insert_failed", reason: `the referral row was refused: ${inserted.error}` }
  out.referralId = inserted.id

  if (input.referrer.partnerId) {
    const { error: rpcErr } = svc.rpc ? await svc.rpc("increment_referral_received", { p_partner_id: input.referrer.partnerId }) : { error: { message: "no rpc on this client" } }
    if (rpcErr) out.warnings.push(`partner referral counter not bumped (reporting only): ${rpcErr.message}`)
  }

  // REFERRAL_RECEIVED — the award / sequence trigger — only for a NEW row (one credit per referral).
  try {
    const emit = deps.emit ?? (async (e: Parameters<NonNullable<RecordReferralDeps["emit"]>>[0]) => {
      const { emitKernelEvent } = await import("@/lib/kernel/emit")
      const { KernelEvent } = await import("@/lib/kernel/events")
      return emitKernelEvent({ ...e, event: KernelEvent.REFERRAL_RECEIVED, actorUserId: e.actorUserId ?? undefined } as never)
    })
    await emit({
      entityType: out.referredContactId ? "contact" : "lead",
      entityId: out.referredContactId ?? out.referredLeadId ?? inserted.id,
      brokerageId: tenant,
      contactId: out.referredContactId ?? undefined,
      actorUserId: input.enteredByUserId ?? null, // lifecycle_events.actor_user_id FKs users(id)
      metadata: {
        referral_id: inserted.id, partner_id: input.referrer.partnerId ?? null, referrer_contact_id: input.referrer.contactId ?? null,
        referred_lead_id: out.referredLeadId, source: input.referralSource ?? input.channel, channel: input.channel, branch: out.branch,
        status: inserted.status, exceptions: out.exceptions,
      },
    })
  } catch (e) {
    out.warnings.push(`referral_received not emitted (the referral row stands): ${e instanceof Error ? e.message : String(e)}`)
  }
  return { ...out, ok: true }
}

/** The referral this same referrer already made for this same person (one credit). Unreadable → null with a warning. */
async function existingReferralFor(svc: CaptureClient, tenant: string, input: RecordReferralInput, out: RecordReferralResult): Promise<string | null> {
  const r = input.referrer
  if (!r.contactId && !r.partnerId && !input.referringAgentId) return null
  if (!out.referredContactId && !out.referredLeadId) return null
  let q = svc.from("referrals").select("id").eq("brokerage_id", tenant)
  // The agent-to-agent door keeps its own rule: one OPEN hand-off per (client, referring agent) — a closed or lost one is history.
  q = r.contactId ? q.eq("referrer_contact_id", r.contactId) : r.partnerId ? q.eq("partner_id", r.partnerId)
    : q.eq("referring_agent_id", input.referringAgentId).not("status", "in", "(closed,lost)")
  q = out.referredContactId ? q.eq("referred_contact_id", out.referredContactId) : q.eq("referred_lead_id", out.referredLeadId)
  const { data, error } = await q.limit(1)
  if (error) { out.warnings.push(`duplicate-referral check unreadable (${error.message}) — the ledger key still holds one per referral`); return null }
  const same = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null
  if (same) return same
  // Wave 159 Dec 23 (lane ID): ONE CREDIT across an AMBIGUOUS identity. The once-key now names the person (name + identifier), so
  // the same person under a variant spelling ("Jon" / "Jonathan" on one e-mail) is a new key; the verdict calls that AMBIGUOUS and
  // the capture keeps the person as a held record with the candidate link. If THIS referrer already referred one of those
  // candidates, the referral is that one — nothing is credited twice; the Data Steward's identity review decides who they are.
  const candidates = out.exceptions.includes("identity_ambiguous") ? (out.identityCandidateIds ?? []) : []
  if (!candidates.length) return null
  const byReferrer = () => {
    const b = svc.from("referrals").select("id").eq("brokerage_id", tenant)
    return r.contactId ? b.eq("referrer_contact_id", r.contactId) : r.partnerId ? b.eq("partner_id", r.partnerId)
      : b.eq("referring_agent_id", input.referringAgentId).not("status", "in", "(closed,lost)")
  }
  for (const col of ["referred_contact_id", "referred_lead_id"] as const) {
    const { data: held, error: heldErr } = await byReferrer().in(col, candidates).limit(1)
    if (heldErr) { out.warnings.push(`duplicate-referral check across the ambiguous candidates unreadable (${heldErr.message})`); continue }
    const prior = ((held ?? []) as Array<{ id: string }>)[0]?.id ?? null
    if (prior) {
      out.warnings.push("this referrer already referred a record the identity check could not tell apart from this person — the existing referral stands, nothing is credited twice; the identity review is open")
      return prior
    }
  }
  return null
}

/** Enrichment readback (lead_enrichment_queue pending/processing); not there → the canonical enqueue; a refusal is recorded. */
async function ensureEnrichmentQueued(svc: CaptureClient, tenant: string, contactId: string, deps: RecordReferralDeps, warnings: string[]): Promise<boolean | null> {
  const read = async () => {
    const { data, error } = await svc.from("lead_enrichment_queue").select("id").eq("contact_id", contactId).in("status", ["pending", "processing"]).limit(1)
    if (error) { warnings.push(`enrichment queue unreadable: ${error.message}`); return null }
    return ((data ?? []) as unknown[]).length > 0
  }
  if (await read()) return true
  try {
    const queue = deps.queueEnrichment ?? (async (p: { brokerageId: string; contactId: string; client: CaptureClient }) =>
      (await import("@/lib/enrichment/contact-enrichment-core")).queueContactEnrichment({ brokerageId: p.brokerageId, contactId: p.contactId, triggerType: "contact_captured", supabase: p.client as never }))
    await queue({ brokerageId: tenant, contactId, client: svc })
  } catch (e) {
    warnings.push(`enrichment not queued — retry pending (the contact stands): ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
  return (await read()) ?? null
}

/** An exception on a direct referral (ownership / inactive seat) — the Data Steward's feed line, ids only. Wave 159 Dec 22 (lane
 *  SP2): the sphere partner's stated intent raises the SAME exception (`sphere_intent`); an inactive keeping agent names the
 *  partner (entityType referral_partner — no contact exists yet, so contact_id stays empty). */
async function raiseReferralException(
  svc: CaptureClient, out: { warnings: string[] },
  p: { brokerageId: string; reason: "ownership_conflict" | "inactive_seat"; entityType: "contact" | "referral_partner"; entityId: string; detail: Record<string, unknown>; path?: "referral" | "sphere_intent" },
): Promise<void> {
  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const sphere = p.path === "sphere_intent"
    const sig = await publishManagerSignal({
      brokerageId: p.brokerageId, fromManager: "data_steward", toManager: "ai_isa", signalType: "referral_exception_escalated",
      message: p.reason === "ownership_conflict"
        ? (sphere
            ? "A sphere partner said they want to buy or sell, and they are already another agent's contact (or nobody's) — not duplicated or transferred. The assignment authority decides."
            : "A direct referral names a person who is already another agent's contact (or nobody's) — linked, not duplicated or transferred. The assignment authority decides.")
        : (sphere
            ? "A sphere partner said they want to buy or sell, and the agent who keeps them has no active seat — no contact was created and nobody was reassigned. Choose an authorized substitute."
            : "A direct referral was addressed to an agent whose seat is not active — no new assignment was made; the referrer and the requested agent are kept. Choose an authorized substitute."),
      entityType: p.entityType, entityId: p.entityId, contactId: p.entityType === "contact" ? p.entityId : null,
      payload: { reason: p.reason, ...(sphere ? { path: "sphere_intent" } : {}), ...p.detail },
    }, svc as never)
    if (!sig.ok) out.warnings.push(`referral exception not published: ${sig.reason ?? "unknown"}`)
  } catch (e) {
    out.warnings.push(`referral exception publish threw: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** The book agent's seat, read IN THIS TENANT (agents.id). A refused read is RETURNED — each caller says what it means for it. */
type BookSeat = { id: string; team_id: string | null; is_active: boolean }
async function readBookSeat(svc: CaptureClient, tenant: string, agentId: string): Promise<{ seat: BookSeat | null; error: string | null }> {
  const { data, error } = await svc.from("agents").select("id, team_id, is_active").eq("id", agentId).eq("brokerage_id", tenant).maybeSingle()
  return { seat: error ? null : ((data ?? null) as BookSeat | null), error: error?.message ?? null }
}

/** The fields the direct-book landing reports on (RecordReferralResult and SphereIntentResult both carry them). */
type DirectBookOut = {
  how: string; exceptions: ReferralException[]; warnings: string[]; leadsClosed: string[]
  referredContactId: string | null; referredLeadId: string | null; enrichmentQueued: boolean | null
  /** The AMBIGUOUS verdict's candidates (lane ID) — the once-key reads them to credit one referral across a variant spelling. */
  identityCandidateIds?: string[]
}

/**
 * THE DIRECT-BOOK LANDING (owner §5: "A referral from an agent's existing book of business directed to that same agent is a directly
 * assigned Contact, not a general brokerage Lead") — moved VERBATIM out of runReferralIntake (wave 159 Dec 22, lane SP2) so the
 * sphere partner who says they want to buy / sell (owner: "Their agent directly") becomes the keeping agent's contact through the
 * SAME steps, never a second path:
 *   1. THE VERDICT over the tenant's contacts (a refused read → unresolved → the contact is still created, flagged).
 *   2. A match held by THIS agent is linked (no duplicate); one held by ANOTHER agent (or nobody) is never duplicated or
 *      transferred — the ownership exception (RR-06). `otherAgentsContact` "link" (a referral: the row still points at them) or
 *      "refuse" (the sphere path: nothing further is written).
 *   3. Otherwise captureContact — this agent as owner, skipAutoAssign (no Lead Desk, no round robin), the seat's team, NO consent,
 *      no unsolicited automated welcome / portal invite / video; a race that makes it a match merges only onto this agent's own
 *      contact. A stated intent (`contactType`, the sphere path) is the new contact's type, and lands on this agent's EXISTING
 *      contact through the capture's own lossless merge (fill-if-empty; a different stored type is kept, the conflict noted).
 *   4. A matching OPEN lead is promoted onto the contact exactly once; a possible duplicate is linked, never closed.
 *   5. Enrichment through the canonical engine.
 */
async function landDirectBookContact(
  svc: CaptureClient, deps: RecordReferralDeps, out: DirectBookOut,
  p: {
    tenant: string
    seat: { id: string; team_id: string | null }
    person: { first_name: string | null; last_name: string | null; email: string | null; phone: string | null; phone_secondary: string | null }
    source: string
    channel: string
    metadata: Record<string, unknown>
    contactType?: ContactIntent | null
    otherAgentsContact: "link" | "refuse"
  },
): Promise<{ refused?: "capture_failed"; reason?: string }> {
  const { tenant, person } = p
  const agentId = p.seat.id
  // 1 — THE VERDICT over the tenant's contacts (a refused read → unresolved → the contact is still created, flagged).
  let verdict: ReturnType<typeof bestCaptureMatch>
  try {
    verdict = bestCaptureMatch(await findCaptureCandidates(svc, tenant, person), person)
  } catch {
    verdict = bestCaptureMatch(null, person)
  }
  const capture = async (): Promise<{ contactId: string | null; refused?: "capture_failed"; reason?: string }> => {
    try {
      const captured = await (deps.capture ?? captureContact)({
        brokerageId: tenant,
        ownerAgentId: agentId,
        skipAutoAssign: true, // never the Lead Desk / round robin — the referrer's own agent, or nobody
        teamId: p.seat.team_id ?? null,
        first_name: person.first_name, last_name: person.last_name, email: person.email, phone: person.phone, phone_secondary: person.phone_secondary,
        ...(p.contactType ? { contact_type: p.contactType } : {}),
        source: p.source,
        source_channel: p.channel,
        tcpa_consent: false, // a referral is never consent (owner §5) — permission comes from the person, on the record
        metadata: p.metadata,
      }, {
        client: svc,
        onIdentityUnresolved: "create",
        // A race that turned this person into a match merges only onto THIS agent's own contact; anything else is withheld.
        mayMerge: async (existingId) => {
          const { data } = await svc.from("contacts").select("agent_id").eq("id", existingId).eq("brokerage_id", tenant).maybeSingle()
          return (data as { agent_id?: string | null } | null)?.agent_id === agentId
        },
        // No unsolicited automated touch on a person who has not contacted us (owner §5): no portal invite, no welcome, no
        // welcome video from the capture — the Arbiter decides the first touch (introduction through the referrer, or a
        // permitted channel). Enrichment and the CONTACT_CAPTURED fan-out ride as on every capture.
        effects: { ...(deps.captureEffects ?? {}), portalInvite: async () => undefined, welcome: async () => undefined, welcomeVideo: async () => undefined },
      })
      out.how = captured.action === "merged" ? "existing_contact" : "contact"
      if (captured.identity?.verdict === "ambiguous") {
        out.exceptions.push("identity_ambiguous")
        out.identityCandidateIds = [...new Set([...(out.identityCandidateIds ?? []), ...captured.identity.candidateIds])]
      }
      if (captured.identity?.verdict === "unresolved") out.exceptions.push("identity_unresolved")
      return { contactId: captured.contactId }
    } catch (e) {
      const code = (e as { code?: string })?.code
      if (code === CAPTURE_MERGE_WITHHELD) {
        out.exceptions.push("ownership_conflict")
        out.warnings.push("the referred person is already another agent's contact — linked for the assignment authority, not duplicated or transferred")
        return { contactId: null, refused: "capture_failed", reason: "the referred person is already another agent's contact — an ownership decision is needed (nothing duplicated)" }
      }
      return { contactId: null, refused: "capture_failed", reason: `the referred contact could not be created: ${e instanceof Error ? e.message : String(e)}` }
    }
  }
  let contactId: string | null = null
  if (verdict.verdict === "match" && verdict.id) {
    const { data: held, error: heldErr } = await svc.from("contacts").select("id, agent_id").eq("id", verdict.id).eq("brokerage_id", tenant).maybeSingle()
    if (heldErr) return { refused: "capture_failed", reason: `the matched contact could not be re-read (${heldErr.message}) — nothing recorded` }
    contactId = verdict.id
    out.how = "existing_contact"
    if ((held as { agent_id?: string | null } | null)?.agent_id !== agentId) {
      // RR-06: never duplicated, never transferred — the referral links to the person and the assignment authority decides.
      out.exceptions.push("ownership_conflict")
      await raiseReferralException(svc, out, { brokerageId: tenant, reason: "ownership_conflict", entityType: "contact", entityId: contactId, detail: { requested_agent_id: agentId }, path: p.otherAgentsContact === "refuse" ? "sphere_intent" : "referral" })
      if (p.otherAgentsContact === "refuse") return { refused: "capture_failed", reason: "they are already another agent's contact — not duplicated or transferred; the assignment authority decides" }
    } else if (p.contactType) {
      const merged = await capture()
      if (merged.refused) return merged
      contactId = merged.contactId ?? contactId
    }
  } else {
    const made = await capture()
    if (made.refused) return made
    contactId = made.contactId
  }
  out.referredContactId = contactId

  // A matching OPEN lead (by the verdict, both phones) is promoted exactly once; a possible duplicate is linked, never closed.
  if (contactId && !out.exceptions.includes("identity_unresolved")) {
    const confirmed = await confirmOpenLeadsForPerson(svc, { brokerageId: tenant, person })
    out.warnings.push(...confirmed.warnings)
    const closed = await closeLeadsOntoContact(svc, { brokerageId: tenant, contactId, leadIds: confirmed.matched })
    out.warnings.push(...closed.warnings)
    out.leadsClosed.push(...closed.closed)
    out.referredLeadId = closed.closed[0] ?? null
    if (confirmed.ambiguous.length || confirmed.unresolved) {
      const review = await recordIdentityReview(svc, {
        brokerageId: tenant, entity: { type: "contact", id: contactId }, verdict: confirmed.unresolved ? "unresolved" : "ambiguous",
        reasons: confirmed.unresolved ? ["open_lead_read_refused", "no_lead_closed"] : ["possible_duplicate_open_lead", "no_lead_closed"],
        candidates: confirmed.ambiguous.map((id) => ({ type: "lead" as const, id })), source: "referral",
      })
      out.warnings.push(...review.warnings)
      if (!out.exceptions.includes("identity_ambiguous")) out.exceptions.push(confirmed.unresolved ? "identity_unresolved" : "identity_ambiguous")
    }
  }

  // Enrichment through the canonical engine — read back, never assumed; queued here when the capture's fan-out did not.
  if (contactId && out.how !== "existing_contact") out.enrichmentQueued = await ensureEnrichmentQueued(svc, tenant, contactId, deps, out.warnings)
  return {}
}

/**
 * A referred LEAD contacted the agent directly (step 4 of owner §5: "When the referred person directly identifies themselves to
 * the agent through a qualifying inquiry, convert to Contact promptly, record the inquiry and its scope"). Returns contactId
 * null (and changes nothing) for a lead that did not come from a referral, or when the capture refuses — the inbound is then
 * recorded on the lead exactly as before.
 * Wave 159 Dec 22 (lane RF):
 *   · THE VERDICT GATES IT — the sender (the inbound's own email / phone) is judged against the lead's identifiers by the
 *     identity verdict, with the lead's name standing for the person; a sender number shared by another open lead is
 *     ambiguous and promotes nothing ("authenticated provider ingress is not proof that a shared sender number uniquely
 *     identifies a person"). Callers that cannot name the sender keep the earlier behavior (the caller already matched it).
 *   · BOTH PHONES carried (the capture takes the lead's phone_secondary; the closure fills an empty slot).
 *   · THE INQUIRY IS RECORDED — one consent-ledger row for THIS channel and THIS scope (purposes ['requested_information'],
 *     evidence.consent_box 'direct_inquiry', basis person_initiated_inquiry): never blanket marketing consent, never the
 *     contact's tcpa_* flags, and never "no permission" for a person who really did write in.
 *   · THE HINT SPLIT — `agentIdHint` is agents.id; `agentUserIdHint` is users.id (the inbound number's owner). The two were
 *     one field and a users.id was being written as an agents.id (CLAUDE.md §3: they are disjoint).
 */
export async function promoteReferralLeadOnDirectContact(
  svc: CaptureClient,
  p: {
    brokerageId: string
    leadId: string
    /** agents.id */
    agentIdHint?: string | null
    /** users.id of the inbound number's owner — resolved to agents.id by the capture's own owner lookup. */
    agentUserIdHint?: string | null
    /** The inbound itself: who wrote (the sender's own address / number) and on which channel. */
    sender?: { email?: string | null; phone?: string | null } | null
    channel?: "sms" | "voice" | "email" | null
    providerRef?: string | null
  },
  deps: { capture?: typeof captureContact } = {},
): Promise<{ contactId: string | null; warnings: string[]; consentEventId?: string | null; verdict?: IdentityVerdict | null }> {
  const warnings: string[] = []
  const { data: lead, error } = await svc.from("leads")
    .select("id, source, first_name, last_name, email, phone, phone_secondary, contact_id")
    .eq("id", p.leadId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (error) return { contactId: null, warnings: [`referral check: lead read refused (${error.message})`] }
  const l = (lead ?? null) as { id?: string; source?: string | null; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; phone_secondary?: string | null; contact_id?: string | null } | null
  if (!l || l.contact_id) return { contactId: null, warnings }

  const { data: refs, error: refErr } = await svc.from("referrals").select("id, agent_id")
    .eq("brokerage_id", p.brokerageId).eq("referred_lead_id", p.leadId).limit(1)
  if (refErr) warnings.push(`referral check: referrals read refused (${refErr.message})`)
  const ref = ((refs ?? []) as Array<{ agent_id?: string | null }>)[0] ?? null
  if (l.source !== "referral" && !ref) return { contactId: null, warnings }

  // THE VERDICT: is the sender this lead's person, and the only open lead that sender could be?
  let verdict: IdentityVerdict | null = null
  const senderEmail = (p.sender?.email ?? "").trim() || null
  const senderPhone = (p.sender?.phone ?? "").trim() || null
  if (senderEmail || senderPhone) {
    const sender = { first_name: null, last_name: null, email: senderEmail, phone: senderPhone }
    const found = await findOpenLeadsForPerson(svc, { brokerageId: p.brokerageId, emails: [senderEmail], phones: [senderPhone] })
    warnings.push(...found.warnings)
    if (found.warnings.some((w) => /refused/.test(w))) return { contactId: null, warnings: [...warnings, "sender identity unresolved (a read was refused) — nothing promoted; the inbound stays on the lead"], verdict: "unresolved" }
    const { data: rows, error: rowsErr } = found.ids.length
      ? await svc.from("leads").select("id, first_name, last_name, email, phone, phone_secondary").eq("brokerage_id", p.brokerageId).is("contact_id", null).in("id", [...new Set([...found.ids, p.leadId])])
      : { data: [l], error: null }
    if (rowsErr) return { contactId: null, warnings: [...warnings, `sender identity unresolved (${rowsErr.message}) — nothing promoted`], verdict: "unresolved" }
    const judged = bestCaptureMatch((rows ?? []) as Array<Record<string, any>>, sender)
    verdict = judged.verdict
    if (judged.verdict !== "match" || judged.id !== p.leadId) {
      return { contactId: null, warnings: [...warnings, `sender is not confirmed as this referred lead (${judged.verdict}: ${judged.reasons.join(", ")}) — nothing promoted`], verdict }
    }
  }

  let contactId: string
  try {
    const captured = await (deps.capture ?? captureContact)({
      brokerageId: p.brokerageId,
      ownerAgentId: ref?.agent_id ?? p.agentIdHint ?? null,
      agentUserId: ref?.agent_id || p.agentIdHint ? null : p.agentUserIdHint ?? null,
      first_name: l.first_name ?? null,
      last_name: l.last_name ?? null,
      email: l.email ?? null,
      phone: l.phone ?? null,
      phone_secondary: l.phone_secondary ?? null,
      source: "referral",
      tcpa_consent: false, // reaching out is not consent to MARKET — the inquiry's own scope is recorded below
      notes: "Referred person contacted the agent directly",
    }, { client: svc })
    contactId = captured.contactId
  } catch (e) {
    return { contactId: null, warnings: [...warnings, `referred lead not promoted (recorded on the lead): ${e instanceof Error ? e.message : String(e)}`], verdict }
  }
  const closed = await closeLeadsOntoContact(svc, { brokerageId: p.brokerageId, contactId, leadIds: [p.leadId] })
  warnings.push(...closed.warnings)

  // THE INQUIRY'S SCOPE — channel-specific, inquiry-only (never marketing, never the tcpa_* flags).
  let consentEventId: string | null = null
  if (p.channel) {
    const scoped = await recordDirectInquiryScope(svc, {
      brokerageId: p.brokerageId, contactId, agentId: ref?.agent_id ?? p.agentIdHint ?? null, channel: p.channel,
      consentText: `The person contacted the agent directly by ${p.channel} — an inquiry they started. Permission to answer this inquiry on this channel only; not consent to marketing.`,
      evidence: { lead_id: p.leadId, provider_ref: p.providerRef ?? null },
      idempotencyKey: `direct-inquiry:${p.leadId}:${p.channel}`,
    })
    consentEventId = scoped.consentEventId
    if (scoped.warning) warnings.push(scoped.warning)
  }
  return { contactId, warnings, consentEventId, verdict }
}

/**
 * THE DIRECT-INQUIRY SCOPE — one consent-ledger row for THIS channel and THIS scope (purposes ['requested_information'], evidence
 * consent_box 'direct_inquiry', basis person_initiated_inquiry, marketing false; never the contact's tcpa_* flags). Moved VERBATIM
 * out of promoteReferralLeadOnDirectContact (wave 159 Dec 22, lane SP2) so the sphere partner's stated intent records the SAME
 * scope ("inquiry-scoped only"). Never throws: a refusal is returned as a warning.
 * Wave 159 Dec 23 (lane ID): EXPORTED — the first-time caller (app/api/voice/twilio/inbound/route.ts) and the first-time texter
 * (lib/voice/sms-inbound.ts captureTextingContact) record the SAME scope instead of stamping tcpa_consent true. A phone inquiry
 * records the number it came from (evidence.phone_covered), so the reply it permits goes to that number only.
 */
export async function recordDirectInquiryScope(
  svc: CaptureClient,
  p: { brokerageId: string; contactId: string; agentId: string | null; channel: "sms" | "voice" | "email"; consentText: string; evidence: Record<string, unknown>; idempotencyKey: string },
): Promise<{ consentEventId: string | null; warning: string | null }> {
  try {
    const { persistContactConsent } = await import("@/lib/kernel/compliance/require-contact-consent")
    const persisted = await persistContactConsent({
      client: svc as never,
      brokerageId: p.brokerageId,
      contactId: p.contactId,
      agentId: p.agentId,
      consented: true,
      channel: p.channel === "email" ? "email" : "phone",
      consentText: p.consentText,
      consentSource: "direct_inquiry",
      stampPartyColumns: false,
      scope: {
        purposes: ["requested_information"],
        channels: [p.channel === "email" ? "email" : p.channel],
        evidence: { consent_box: "direct_inquiry", basis: "person_initiated_inquiry", marketing: false, ...p.evidence },
        idempotencyKey: p.idempotencyKey,
      },
    })
    if (persisted.ok) return { consentEventId: persisted.consentEventId ?? null, warning: null }
    return { consentEventId: null, warning: `direct-inquiry scope not recorded: ${persisted.error ?? "unknown"}` }
  } catch (e) {
    return { consentEventId: null, warning: `direct-inquiry scope not recorded: ${e instanceof Error ? e.message : String(e)}` }
  }
}

// ═══ IMPORTS — WHO IS WHO IN A "REFERRAL" ROW (wave 159 Dec 22, lane RF — owner §4) ═════════════════════════════════════════════
/**
 * PURE — a "Referral" cell says a referral is involved, not who referred whom (owner §4: "A source column reading `Referral` is
 * ambiguous … Never automatically file a referred person as a referral partner. If evidence is insufficient, preserve the row
 * and flag classification for resolution"). The role is read from the ROW's own evidence columns, in this order:
 *   1. an explicit role column ("Referral Role": referred / referrer / partner);
 *   2. a "Referred By" / "Referrer" name → this row's person WAS referred (referred_person, by that name);
 *   3. a referrals-given count above zero → this person REFERS others (referrer — a relationship, not a referred lead);
 *   4. a referral agreement / fee column → a referral PARTNER (the only evidence that files the partner tag);
 *   5. otherwise, when the type cell or a bare "Referral" column says referral → needs_classification (kept, flagged).
 * Returns role null when the row carries no referral signal at all (the import proceeds exactly as before).
 */
export type ImportReferralRole = "referred_person" | "referrer" | "partner" | "needs_classification"
export function classifyImportReferral(
  row: Record<string, unknown>,
  typeCell: string | null | undefined,
  typeIsAmbiguousReferral: boolean,
): { role: ImportReferralRole | null; referredBy: string | null; evidence: string[] } {
  const cells = new Map<string, string>()
  for (const [k, v] of Object.entries(row ?? {})) {
    if (v === null || v === undefined) continue
    const text = String(v).trim()
    if (text) cells.set(k.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), text)
  }
  const first = (keys: string[]) => { for (const k of keys) { const v = cells.get(k); if (v) return { key: k, value: v } } return null }
  const yesNo = /^(y|n|yes|no|true|false|x|1|0)$/i
  const role = first(["referral_role", "referral_type", "referral_relationship"])
  if (role) {
    const r = role.value.toLowerCase()
    if (/\b(referred|referee|was referred|referred person|referred lead)\b/.test(r) && !/\breferrer\b/.test(r)) return { role: "referred_person", referredBy: first(["referred_by", "referrer", "referrer_name", "referred_by_name"])?.value ?? null, evidence: [`${role.key}=${role.value}`] }
    if (/\b(referrer|referral source|source|refers|sends referrals)\b/.test(r)) return { role: "referrer", referredBy: null, evidence: [`${role.key}=${role.value}`] }
    if (/\bpartner\b/.test(r)) return { role: "partner", referredBy: null, evidence: [`${role.key}=${role.value}`] }
  }
  const by = first(["referred_by", "referrer", "referrer_name", "referred_by_name", "referral_from"])
  if (by && !yesNo.test(by.value)) return { role: "referred_person", referredBy: by.value, evidence: [`${by.key}=${by.value}`] }
  const given = first(["referrals_given", "referrals_sent", "referral_count", "num_referrals", "number_of_referrals"])
  if (given && Number(given.value.replace(/[^0-9.]/g, "")) > 0) return { role: "referrer", referredBy: null, evidence: [`${given.key}=${given.value}`] }
  const partner = first(["referral_agreement", "referral_fee", "referral_fee_pct", "referral_fee_percent", "referral_split"])
  if (partner && !/^(n|no|false|0|none)$/i.test(partner.value)) return { role: "partner", referredBy: null, evidence: [`${partner.key}=${partner.value}`] }
  const bare = cells.get("referral")
  if (typeIsAmbiguousReferral || bare) return { role: "needs_classification", referredBy: null, evidence: [typeIsAmbiguousReferral ? `type=${String(typeCell ?? "").trim()}` : "", bare ? `referral=${bare}` : ""].filter(Boolean) }
  return { role: null, referredBy: null, evidence: [] }
}

/**
 * The referrer a "Referred By" NAME points at — only when it is EXACTLY one contact of the importing agent's own book (folded
 * full name, both halves). Zero or several → null (never a guess); the referral then records the name as free text.
 */
export async function importReferrerInBook(svc: CaptureClient, p: { brokerageId: string; agentId: string | null; name: string | null }): Promise<string | null> {
  const parts = foldNameForMatch(p.name).split(" ").filter(Boolean)
  if (!p.agentId || parts.length < 2) return null
  const first = parts[0], last = parts[parts.length - 1]
  const { data, error } = await svc.from("contacts").select("id, first_name, last_name").eq("brokerage_id", p.brokerageId).eq("agent_id", p.agentId)
    .ilike("last_name", `%${last.replace(/[\\%_]/g, (c) => `\\${c}`)}%`).limit(25)
  if (error) return null
  const hits = ((data ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null }>)
    .filter((c) => foldNameForMatch(`${c.first_name ?? ""} ${c.last_name ?? ""}`) === parts.join(" ") || (foldNameForMatch(c.first_name) === first && foldNameForMatch(c.last_name) === last))
  return hits.length === 1 ? hits[0].id : null
}

// ═══ THE PARTNER STORE — public.referral_partners (wave 159 Dec 22, lane SP) ═════════════════════════════════════════════════════
// Owner, 2026-12-22: "sphere is only a contact if they buy or sell with us, otherwise they are a partner." The partner store is the
// SURVIVOR for "a partner, not a client" (lib/contact-types.ts sphereTagWriteVerdict names why), so the person a sphere ask files
// with no business lands HERE — and so does the staff dialog's partner. ONE insert serves both.

/** A referral_partners row to insert. agent_id is agents.id (NOT NULL); the vocabulary is the live CHECK's (partner-vocabulary). */
export interface ReferralPartnerInsert {
  brokerageId: string
  agentId: string
  partnerName: string
  partnerType: string
  /** null = no arrangement on record (an import's claim). A sphere partner (partner_type 'sphere') is 'informal'. Never a fee or an agreement invented. */
  agreementType: string | null
  email?: string | null
  phone?: string | null
  agreementDate?: string | null
  commissionSplitPercentage?: number | null
  referralFeeFlat?: number | null
  notes?: string | null
  /** Lane SP: a scanned card's company and printed address; the platform user the card belongs to, when one matched. */
  companyName?: string | null
  address?: string | null
  userId?: string | null
}

/**
 * THE ONE referral_partners INSERT (wave 159 Dec 22, lane SP — §1 case 1, the duplicate merged onto the survivor). TOMBSTONE: the
 * insert lived inline in app/actions/referrals/referral-actions.ts createPartner; it moved here VERBATIM so the sphere route
 * (captureContact → fileRelationshipPartner) and the staff dialog write one shape. createPartner keeps its own gates (staff seat,
 * vocabulary messages, RESPA) BEFORE it calls this. The vocabulary is checked here again, in the CHECK's terms, so no caller can
 * reach the insert with a value the live CHECK refuses (PGRST would refuse the whole row). Throws on a refusal.
 */
export async function insertReferralPartner(db: CaptureClient, p: ReferralPartnerInsert): Promise<{ id: string }> {
  if (!isReferralPartnerType(p.partnerType)) throw new Error(`"${p.partnerType}" is not a storable partner type — nothing was filed`)
  if (p.agreementType !== null && !isReferralAgreementType(p.agreementType)) throw new Error(`"${p.agreementType}" is not a storable agreement type — nothing was filed`)
  if (!p.agentId) throw new Error("A partner is kept by an agent (referral_partners.agent_id) — no agent, nothing was filed")
  // Lane FX-B: a SPHERE partner never carries money — said in words here, before m1591's CHECK (23514) would refuse the row.
  const sphereMoney = spherePartnerMoneyRefusal({ partnerType: p.partnerType, agreementType: p.agreementType, commissionSplitPercentage: p.commissionSplitPercentage ?? null, referralFeeFlat: p.referralFeeFlat ?? null })
  if (sphereMoney) throw new Error(sphereMoney)
  const { data, error } = await db
    .from("referral_partners")
    .insert({
      agent_id: p.agentId,
      brokerage_id: p.brokerageId,
      partner_name: p.partnerName,
      partner_type: p.partnerType,
      agreement_type: p.agreementType,
      email: p.email?.trim() || null,
      phone: p.phone?.trim() || null,
      agreement_date: p.agreementDate || null,
      commission_split_percentage: p.commissionSplitPercentage ?? null,
      referral_fee_flat: p.referralFeeFlat ?? null,
      notes: p.notes?.trim() || null,
      ...(p.companyName?.trim() ? { company_name: p.companyName.trim() } : {}),
      ...(p.address?.trim() ? { address: p.address.trim() } : {}),
      ...(p.userId ? { user_id: p.userId } : {}),
      total_referrals_sent: 0,
      total_referrals_received: 0,
      total_value_generated: 0,
      active: true,
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`Failed to create partner: ${error?.message ?? "no row"}`)
  return { id: (data as { id: string }).id }
}

function partnerTenDigits(p: unknown): string | null {
  const d = String(p ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
  return d.length === 10 ? d : null
}

/**
 * The tenant's ACTIVE partners that share an identity key with a person — CANDIDATES, never a verdict (bestCaptureMatch decides).
 * Separate `.ilike` reads (the capture's own rule — a raw value is never spliced into an `.or()` string): the email exactly
 * (case-insensitive, wildcards escaped) and each ten-digit phone as an in-order digit pattern confirmed here. partner_name is one
 * column; the identity verdict reads it split into first / last. FAIL CLOSED: a refused read THROWS — "nobody checked" never
 * becomes "a new partner" or "not a partner".
 * WHOSE PARTNERS (wave 159 Dec 22, lane SP2 — the integrator's audit finding B): a SPHERE partner (lane FX-B: the KIND,
 * partner_type 'sphere' — lib/contact-types.ts isSpherePartner; it was agreement 'informal', which any professional may carry) is
 * PERSONAL — matched only among the keeping agent's own sphere partners (`sphereOf`, agents.id), so agent B filing a friend agent A
 * already keeps gets a row of B's own, never A's. A PROFESSIONAL partner (every other partner_type, whatever its agreement — the
 * brokerage's bench) stays ONE per brokerage: matched across the tenant's bench, never against anyone's sphere row.
 */
async function findPartnerCandidates(
  db: CaptureClient,
  brokerageId: string,
  person: { email?: string | null; phone?: string | null; phone_secondary?: string | null },
  opts: { sphereOf?: string | null; anySphere?: boolean } = {},
): Promise<Array<Record<string, any>>> {
  const email = String(person.email ?? "").trim().toLowerCase()
  const tens = [...new Set([person.phone, person.phone_secondary].map(partnerTenDigits).filter((d): d is string => !!d))]
  const base = () => {
    const q = db.from("referral_partners").select("id, agent_id, partner_name, partner_type, email, phone, agreement_type, active, notes").eq("brokerage_id", brokerageId).eq("active", true)
    // partner_type is NOT NULL (live), so neq() splits the store into exactly the two kinds.
    return opts.sphereOf
      ? q.eq("partner_type", SPHERE_PARTNER_TYPE).eq("agent_id", opts.sphereOf)
      : opts.anySphere
        ? q.eq("partner_type", SPHERE_PARTNER_TYPE) // lane FX-C: an INBOUND sender — whose sphere is not known yet (the tenant's sphere partners)
        : q.neq("partner_type", SPHERE_PARTNER_TYPE)
  }
  const reads: Array<{ what: string; q: any; confirm?: (row: Record<string, any>) => boolean }> = []
  if (email) reads.push({ what: "email", q: base().ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`)) })
  for (const d of tens) reads.push({ what: "phone", q: base().ilike("phone", `%${d.split("").join("%")}`), confirm: (row) => partnerTenDigits(row.phone) === d })
  const byId = new Map<string, Record<string, any>>()
  for (const r of reads) {
    const { data, error } = await r.q.limit(25)
    if (error) throw new Error(`Partner identity read (${r.what}) refused — nothing was filed or carried: ${error.message}`)
    for (const row of (data ?? []) as Array<Record<string, any>>) {
      if (!row?.id || (r.confirm && !r.confirm(row))) continue
      const parts = String(row.partner_name ?? "").trim().split(/\s+/).filter(Boolean)
      byId.set(row.id, { ...row, first_name: parts[0] ?? null, last_name: parts.slice(1).join(" ") || null })
    }
  }
  return [...byId.values()]
}

/** THE identity verdict over ONE AGENT's active SPHERE partners (partner_type 'sphere', agent_id = keeperAgentId) for one person —
 *  the close carry's read (the deal agent's own sphere — lane SP2, finding B). No agent → throws: a sphere is never read tenant-wide. */
export async function matchSpherePartner(
  db: CaptureClient,
  brokerageId: string,
  keeperAgentId: string,
  person: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; phone_secondary?: string | null },
): Promise<{ verdict: IdentityVerdict; partnerId: string | null; notes: string | null; candidateIds: string[] }> {
  if (!keeperAgentId) throw new Error("A sphere partner is personal to its agent — no agent named, nothing matched")
  const candidates = await findPartnerCandidates(db, brokerageId, person, { sphereOf: keeperAgentId })
  if (candidates.length === 0) return { verdict: "new", partnerId: null, notes: null, candidateIds: [] }
  const m = bestCaptureMatch(candidates, person)
  const hit = m.verdict === "match" && m.id ? candidates.find((c) => c.id === m.id) ?? null : null
  return { verdict: m.verdict, partnerId: hit?.id ?? null, notes: (hit?.notes as string | null | undefined) ?? null, candidateIds: m.candidateIds }
}

/** Lane FX-C — THE identity verdict over the TENANT's active SPHERE partners for an INBOUND sender (who keeps them is what the
 *  match tells us). Tenant-scoped; a refused read THROWS (fail closed — the caller proposes nothing). Read only. */
export async function matchSpherePartnerInTenant(
  db: CaptureClient,
  brokerageId: string,
  person: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null },
): Promise<{ verdict: IdentityVerdict; partner: { id: string; agent_id: string | null; partner_name: string | null } | null; candidateIds: string[] }> {
  if (!brokerageId) throw new Error("no tenant — no partner matched")
  const candidates = await findPartnerCandidates(db, brokerageId, { ...person, phone_secondary: null }, { anySphere: true })
  if (candidates.length === 0) return { verdict: "new", partner: null, candidateIds: [] }
  const m = bestCaptureMatch(candidates, person)
  const hit = m.verdict === "match" && m.id ? candidates.find((c) => c.id === m.id) ?? null : null
  return { verdict: m.verdict, partner: hit ? { id: String(hit.id), agent_id: (hit.agent_id as string | null) ?? null, partner_name: (hit.partner_name as string | null) ?? null } : null, candidateIds: m.candidateIds }
}

/**
 * FILE A PERSON IN THE PARTNER STORE (the sphere route — captureContact, when sphereTagWriteVerdict says `partner`). Idempotent:
 * an active partner who IS this person (THE identity verdict) is returned as `existing` and nothing is inserted; otherwise ONE
 * row through insertReferralPartner. A sphere member is filed partner_type 'sphere' (no standing arrangement), an import-evidenced referral
 * partner with NO agreement (the row's claim is not an agreement). Never a fee, never an agreement date. Throws on a refusal.
 */
export async function fileRelationshipPartner(
  db: CaptureClient,
  p: {
    brokerageId: string
    /** agents.id that keeps the partner. */
    agentId: string
    firstName: string | null
    lastName: string | null
    email: string | null
    phone: string | null
    phoneSecondary?: string | null
    partnerType: string
    agreementType: string | null
    notes: string | null
    /** A scanned card's company (the partner's name when the card names no person) and printed address. */
    companyName?: string | null
    address?: string | null
    /** The platform user (users.id) the person already is, when one matched — referral_partners.user_id. */
    userId?: string | null
  },
): Promise<{ partnerId: string; action: "filed" | "existing" }> {
  const person = { first_name: p.firstName, last_name: p.lastName, email: p.email, phone: p.phone, phone_secondary: p.phoneSecondary ?? null }
  // Lane SP2 (finding B): a sphere filing matches the keeping agent's OWN sphere; a professional filing, the brokerage's bench.
  const candidates = await findPartnerCandidates(db, p.brokerageId, person, { sphereOf: isSpherePartner({ partner_type: p.partnerType }) ? p.agentId : null })
  const m = bestCaptureMatch(candidates, person)
  if (m.verdict === "match" && m.id) return { partnerId: m.id, action: "existing" }
  const partnerName = [p.firstName, p.lastName].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ") || String(p.companyName ?? "").trim()
  if (!partnerName) throw new Error("A partner needs a name — nothing was filed")
  // AMBIGUOUS (possible duplicates, never merged on a guess): filed as a new partner, exactly as the capture files an ambiguous
  // person as a new contact — and the note names the candidates so a person resolves it.
  const possible = m.verdict === "ambiguous" && m.candidateIds.length > 0 ? `Possible duplicate of partner ${m.candidateIds.join(", ")} — a person resolves it.` : null
  const { id } = await insertReferralPartner(db, {
    brokerageId: p.brokerageId, agentId: p.agentId, partnerName, partnerType: p.partnerType, agreementType: p.agreementType,
    email: p.email, phone: p.phone ?? p.phoneSecondary ?? null, notes: [p.notes, possible].filter(Boolean).join("\n") || null,
    companyName: p.companyName ?? null, address: p.address ?? null, userId: p.userId ?? null,
  })
  return { partnerId: id, action: "filed" }
}

// ═══ A SCANNED CARD WHO IS AN OPEN BROKERAGE LEAD (wave 159, lane FX-C — owner ruling 4, verbatim: "Link and flag owner") ═══════
// The card's person is judged against the brokerage's OPEN leads by THE identity verdict (confirmOpenLeadsForPerson — the C2
// finder narrows, judgeSamePerson decides). A CONFIDENT match: the partner the card filed (or found) is LINKED to the lead — the
// link is a lead-timeline fact on public.activities (entity 'lead', activity_type MET_IN_PERSON_ACTIVITY_TYPE, metadata naming the
// partner, the scan and the scanner) plus a line on the partner's notes; no column, no migration (relationship_edges' CHECK has no
// "same person" / "met" type). The lead is NEVER closed, converted, reassigned or re-scheduled — nothing here writes `leads`, an
// enrollment or a sequence ("no hold": a scan changes no send schedule). The OWNER is flagged through the existing bell
// (public.notifications, entity 'lead'): the agent the lead was HANDED to, else the Lead Desk (leadDeskRecipientUserIds — the ONE
// recipient rule) — a FACT, never an assignment and never "positive intent"; it never carries the scanner's own notes; ONCE per
// (lead, scanner). An AMBIGUOUS verdict links nothing and names the candidate leads; an unresolved read links nothing and says so.

export interface ScannedLeadLink {
  /** Open leads confidently this person — linked (a timeline fact; the lead untouched). */
  linked: string[]
  /** Possible matches — NOT linked; named so a person resolves them. */
  ambiguous: string[]
  /** A lead read was refused — nothing linked on it (fail closed). */
  unresolved: boolean
  /** Leads whose owner was flagged by THIS scan (a repeat scanner of the same lead flags nobody). */
  flagged: string[]
  warnings: string[]
}

export async function linkScannedCardToOpenLeads(
  svc: CaptureClient,
  p: {
    /** The caller's VERIFIED tenant (the scan's own brokerage) — never a request body. */
    brokerageId: string
    scanId: string
    /** agents.id of the scanning agent. */
    scannerAgentId: string
    partnerId: string
    person: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null }
    /** YYYY-MM-DD the card was scanned (defaults to today). */
    metOn?: string
  },
): Promise<ScannedLeadLink> {
  const out: ScannedLeadLink = { linked: [], ambiguous: [], unresolved: false, flagged: [], warnings: [] }
  if (!p.brokerageId || !p.partnerId || !p.scanId) return out
  if (!String(p.person.email ?? "").trim() && !String(p.person.phone ?? "").trim()) return out
  const metOn = p.metOn ?? new Date().toISOString().slice(0, 10)
  const verdict = await confirmOpenLeadsForPerson(svc, { brokerageId: p.brokerageId, person: { first_name: p.person.first_name ?? null, last_name: p.person.last_name ?? null, email: p.person.email ?? null, phone: p.person.phone ?? null, phone_secondary: null } })
  out.warnings.push(...verdict.warnings)
  out.unresolved = verdict.unresolved
  out.ambiguous = [...verdict.ambiguous]
  if (out.ambiguous.length > 0) {
    // AMBIGUOUS: nothing linked, nobody flagged — the partner names the candidates so a person resolves it (ids only).
    const { data: pr, error: prErr } = await svc.from("referral_partners").select("notes").eq("id", p.partnerId).eq("brokerage_id", p.brokerageId).maybeSingle()
    const line = `Possibly the same person as open lead ${out.ambiguous.join(", ")} — a person resolves it; nothing was linked.`
    if (prErr) out.warnings.push(`partner ${p.partnerId}: the possible lead match was not noted (read refused: ${prErr.message})`)
    else if (pr && !String((pr as { notes?: string | null }).notes ?? "").includes(line)) {
      const { data: up, error: upErr } = await svc.from("referral_partners").update({ notes: [(pr as { notes?: string | null }).notes, line].filter(Boolean).join("\n") })
        .eq("id", p.partnerId).eq("brokerage_id", p.brokerageId).select("id")
      if (upErr || !Array.isArray(up) || up.length !== 1) out.warnings.push(`partner ${p.partnerId}: the possible lead match was not noted (${upErr?.message ?? "matched nothing"})`)
    }
  }
  if (verdict.matched.length === 0) return out

  // THE LEADS, read IN THIS TENANT; a deactivated lead (is_active false) is not an open lead.
  const { data: leadRows, error: leadErr } = await svc.from("leads").select("id, first_name, last_name, agent_id, handed_to_agent_at, is_active, contact_id")
    .eq("brokerage_id", p.brokerageId).in("id", verdict.matched)
  if (leadErr) { out.unresolved = true; out.warnings.push(`the matched open leads could not be read (${leadErr.message}) — nothing linked`); return out }
  const leads = ((leadRows ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; agent_id?: string | null; handed_to_agent_at?: string | null; is_active?: boolean | null; contact_id?: string | null }>)
    .filter((l) => l.is_active !== false && !l.contact_id)
  if (leads.length === 0) return out

  // THE SCANNER's name (agents.user_id → users, in this tenant) — the timeline fact names who met them.
  let scannerName = "an agent", scannerUserId: string | null = null
  {
    const { data: a, error: aErr } = await svc.from("agents").select("user_id").eq("id", p.scannerAgentId).eq("brokerage_id", p.brokerageId).maybeSingle()
    if (aErr) out.warnings.push(`the scanning agent could not be read (${aErr.message}) — named "an agent"`)
    scannerUserId = (a as { user_id?: string | null } | null)?.user_id ?? null
    if (scannerUserId) {
      const { data: u, error: uErr } = await svc.from("users").select("first_name, last_name").eq("id", scannerUserId).eq("brokerage_id", p.brokerageId).maybeSingle()
      if (uErr) out.warnings.push(`the scanning agent's name could not be read (${uErr.message})`)
      const n = [(u as { first_name?: string | null } | null)?.first_name, (u as { last_name?: string | null } | null)?.last_name].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ")
      if (n) scannerName = n
    }
  }
  const title = `Met in person by ${scannerName} on ${metOn} (business card scan)`

  for (const lead of leads) {
    // ONCE: this scan already linked this lead → nothing (a retried confirm); this SCANNER already met them → the fact is
    // written for the new scan, the owner is not flagged again.
    const { data: prior, error: priorErr } = await svc.from("activities").select("id, metadata")
      .eq("brokerage_id", p.brokerageId).eq("entity_type", "lead").eq("entity_id", lead.id).eq("activity_type", MET_IN_PERSON_ACTIVITY_TYPE).limit(50)
    if (priorErr) { out.unresolved = true; out.warnings.push(`lead ${lead.id}: its timeline could not be read (${priorErr.message}) — not linked`); continue }
    const priorMeta = ((prior ?? []) as Array<{ metadata?: Record<string, unknown> | null }>).map((r) => r.metadata ?? {})
    if (priorMeta.some((m) => m.scan_id === p.scanId)) { out.linked.push(lead.id); continue }
    const alreadyFlagged = priorMeta.some((m) => m.scanner_agent_id === p.scannerAgentId)

    const nowIso = new Date().toISOString()
    const { data: act, error: actErr } = await svc.from("activities").insert({
      brokerage_id: p.brokerageId, contact_id: null, entity_type: "lead", entity_id: lead.id,
      activity_type: MET_IN_PERSON_ACTIVITY_TYPE, title, status: "completed", completed_at: nowIso,
      metadata: { partner_id: p.partnerId, scan_id: p.scanId, scanner_agent_id: p.scannerAgentId, met_on: metOn, source: "business_card_scan" },
    }).select("id")
    if (actErr || !Array.isArray(act) || act.length !== 1) { out.warnings.push(`lead ${lead.id}: the met-in-person fact was not written (${actErr?.message ?? "no row came back"}) — not linked`); continue }
    out.linked.push(lead.id)

    // The partner names the lead it is (a line, once).
    const { data: pr, error: prErr } = await svc.from("referral_partners").select("notes").eq("id", p.partnerId).eq("brokerage_id", p.brokerageId).maybeSingle()
    if (prErr) out.warnings.push(`partner ${p.partnerId}: the lead link was not noted (read refused: ${prErr.message})`)
    else if (pr && !String((pr as { notes?: string | null }).notes ?? "").includes(`open lead ${lead.id}`)) {
      const line = `Same person as open lead ${lead.id} — met in person ${metOn} (business card scan); linked, nothing merged or reassigned.`
      const { data: up, error: upErr } = await svc.from("referral_partners").update({ notes: [(pr as { notes?: string | null }).notes, line].filter(Boolean).join("\n"), updated_at: nowIso })
        .eq("id", p.partnerId).eq("brokerage_id", p.brokerageId).select("id")
      if (upErr || !Array.isArray(up) || up.length !== 1) out.warnings.push(`partner ${p.partnerId}: the lead link was not noted (${upErr?.message ?? "matched nothing"})`)
    }

    if (alreadyFlagged) continue
    // FLAG THE OWNER — the agent the lead was HANDED to; otherwise the Lead Desk (the ONE recipient rule). Never the scanner.
    let recipients: string[] = []
    if (lead.agent_id && lead.handed_to_agent_at) {
      const { data: owner, error: ownerErr } = await svc.from("agents").select("user_id").eq("id", lead.agent_id).eq("brokerage_id", p.brokerageId).maybeSingle()
      if (ownerErr) out.warnings.push(`lead ${lead.id}: its agent could not be read (${ownerErr.message}) — the Lead Desk is flagged instead`)
      const uid = (owner as { user_id?: string | null } | null)?.user_id ?? null
      if (uid) recipients = [uid]
    }
    if (recipients.length === 0) {
      const { leadDeskRecipientUserIds } = await import("@/lib/auth/lead-visibility")
      recipients = await leadDeskRecipientUserIds(svc as never, p.brokerageId, { preferAgentId: lead.agent_id ?? null })
    }
    recipients = [...new Set(recipients)].filter((u) => u && u !== scannerUserId)
    if (recipients.length === 0) { out.warnings.push(`lead ${lead.id}: linked, but nobody was there to flag (no owner and no Lead Desk seat)`); continue }
    const leadName = [lead.first_name, lead.last_name].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ") || "A lead"
    const { data: bells, error: bellErr } = await svc.from("notifications").insert(recipients.map((uid) => ({
      user_id: uid, brokerage_id: p.brokerageId, type: "lead_met_in_person", channel: "in_app", priority: "low",
      title: `${leadName} was met in person`,
      // A FACT only — never the scanner's notes, never "assigned", never "interested".
      body: `${title}. The lead stays where it is: nothing was reassigned, converted or rescheduled.`,
      entity_type: "lead", entity_id: lead.id,
    }))).select("id")
    if (bellErr || !Array.isArray(bells) || bells.length !== recipients.length) out.warnings.push(`lead ${lead.id}: the owner flag did not land (${bellErr?.message ?? `${Array.isArray(bells) ? bells.length : 0} of ${recipients.length}`})`)
    else out.flagged.push(lead.id)
  }
  return out
}

// ═══ A SPHERE PARTNER WHO SAYS THEY WANT TO BUY OR SELL (wave 159 Dec 22, lane SP2) ═════════════════════════════════════════════
// Owner, 2026-12-22 — asked "When a sphere friend says they want to buy, who gets them first?": "Their agent directly". It is the
// SAME workflow as the direct book-of-business referral (owner §5): the keeping agent's contact at once — no Lead Desk, no round
// robin, no AI ISA qualification first. No second path: the landing is landDirectBookContact (above, shared with
// runReferralIntake), the partner closes out through the close carry's partner step (lib/kernel/lifetime-conversion.ts
// carrySpherePartnerOntoContact, whose verdict — sphereTagWriteVerdict — admits the relationship on the stated intent), the scope
// is the direct-inquiry rule's (recordDirectInquiryScope), and it is ledgered the way the referral door is (withActionLedger).
// No AI / inbound path classifies a PARTNER's intent today (lib/communications/inbound-record.ts InboundPartyKind is
// lead | contact | platform_prospect, and its classifier runs for a contact only), so the one entry point is the staff action
// (app/actions/referrals/referral-actions.ts recordSpherePartnerIntentAction) — no classifier was built.

export type SphereIntentRefusal =
  | "no_tenant" | "bad_intent" | "partner_not_found" | "partner_read_refused" | "not_sphere" | "partner_inactive" | "no_identity"
  | "seat_read_refused" | "inactive_seat" | "ownership_conflict" | "capture_failed" | "in_flight" | "ledger_refused"

/** The refusals that are BUSINESS OUTCOMES, not failures — settled 'skipped' so they never burn the ledger's failure cap (review
 *  P2-2: the reviewer's five, plus not_sphere — a partner retyped into the sphere later must not find its key loop_stopped). A
 *  partner read the database refused and a capture that failed stay 'failed': the cap is what stops a storm of those. */
const SPHERE_INTENT_BUSINESS_OUTCOMES: ReadonlySet<SphereIntentRefusal> = new Set<SphereIntentRefusal>([
  "inactive_seat", "ownership_conflict", "no_identity", "partner_inactive", "seat_read_refused", "not_sphere",
])

export interface SphereIntentInput {
  /** The caller's VERIFIED tenant (a session) — never a request body. */
  brokerageId: string
  /** referral_partners.id — a SPHERE partner (partner_type 'sphere') of this tenant. */
  partnerId: string
  /** What the person said: buyer / seller / both (never lifetime_customer — that is a recorded close, lane CV). */
  intent: string
  /** users.id of the staff seat recording it — the ledger's actor, never the credit. */
  enteredByUserId?: string | null
  /** How the person told their agent, when it was a message or a call — the direct-inquiry scope is recorded on that channel
   *  only (requested_information, never marketing). Absent (in person / not said) → no scope is recorded. */
  inquiryChannel?: "sms" | "voice" | "email" | null
}

export interface SphereIntentResult {
  ok: boolean
  contactId: string | null
  intent: ContactIntent | null
  how: string
  exceptions: ReferralException[]
  /** Open brokerage leads of this person promoted onto the contact (exactly once). */
  leadsClosed: string[]
  enrichmentQueued: boolean | null
  /** The partner row closed out (inactive, the note naming the contact) and the 'sphere' tag carried onto the contact. */
  partnerRetired: boolean
  /** Lane FX-C: the keeping agent's seat is inactive — the person landed as a BROKERAGE lead (lane RF's general branch), its id. */
  brokerageLeadId?: string | null
  /** Lane FX-C (legal 5): the "signed buyer agreement before the first tour" task for a buyer landing (tasks.id), when one is open. */
  buyerAgreementTaskId?: string | null
  consentEventId: string | null
  replay?: boolean
  refused?: SphereIntentRefusal
  reason?: string
  idempotencyKey: string
  warnings: string[]
}

/** THE SPHERE PARTNER'S STATED INTENT → their keeping agent's assigned contact. Once per partner (the ledger key). Never throws. */
export async function recordSpherePartnerIntent(svc: CaptureClient, input: SphereIntentInput, deps: RecordReferralDeps = {}): Promise<SphereIntentResult> {
  const idempotencyKey = "sphere-intent:" + createHash("sha256").update([input.brokerageId, input.partnerId].join("§")).digest("hex").slice(0, 40)
  const base: SphereIntentResult = {
    ok: false, contactId: null, intent: null, how: "not_landed", exceptions: [], leadsClosed: [], enrichmentQueued: null,
    partnerRetired: false, consentEventId: null, idempotencyKey, warnings: [],
  }
  if (!input.brokerageId) return { ...base, refused: "no_tenant", reason: "no verified tenant — nothing recorded" }
  const intent = (CONTACT_INTENTS as readonly string[]).includes(String(input.intent ?? "")) ? (input.intent as ContactIntent) : null
  if (!intent) return { ...base, refused: "bad_intent", reason: `"${String(input.intent ?? "")}" is not buying, selling or both — nothing recorded` }
  if (!input.partnerId) return { ...base, intent, refused: "partner_not_found", reason: "no partner named — nothing recorded" }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<SphereIntentResult>(
    {
      brokerageId: input.brokerageId,
      action: "referral.sphere_intent.record",
      actor: input.enteredByUserId ? { type: "user", userId: input.enteredByUserId } : { type: "system", userId: null },
      subject: { type: "referral_partner", id: input.partnerId },
      idempotencyKey,
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `sphere partner said: ${intent}`,
      riskClass: "LOW_RISK_WRITE",
      channel: "staff",
      systemSource: "referral_intake",
      detail: { partner_id: input.partnerId, intent, inquiry_channel: input.inquiryChannel ?? null },
    },
    () => runSpherePartnerIntent(svc, input, intent, deps, { ...base, intent }),
    {
      // Lane FX-B (review P2-2): the key is hash(tenant + partner) with no cycle, so a refusal that is a BUSINESS OUTCOME (the seat
      // is inactive, another agent owns the person, the partner has no email / phone, …) settles 'skipped' — nothing failed, and the
      // next try may meet changed facts (a reactivated seat). 'failed' is kept for a real failure, so the ledger's
      // LEDGER_FAILURE_LOOP_CAP still stops a storm of those. Before this, four refusals stamped the key loop_stopped forever.
      settle: (r) => r.ok && r.partnerRetired
        ? { status: "executed", outcome: `sphere_intent_${r.how}`, provider: "referral_intake", providerRef: r.contactId }
        : !r.ok && r.refused && SPHERE_INTENT_BUSINESS_OUTCOMES.has(r.refused)
          ? { status: "skipped", outcome: r.refused, error: r.reason ?? null }
          : { status: "failed", outcome: r.refused ?? (r.ok ? "partner_not_retired" : "failed"), error: r.reason ?? (r.ok ? "the partner was not closed out — run again" : null) },
      replay: (claim) => {
        if (claim.kind === "refused") return { ...base, intent, refused: "ledger_refused", reason: `the action ledger refused the claim (${claim.error}) — nothing recorded (fail closed)` }
        if (claim.kind === "in_flight") return { ...base, intent, refused: "in_flight", reason: "this partner's intent is being recorded right now — not recorded twice" }
        const contactId = claim.entry.provider_ref ?? null
        return contactId
          ? { ...base, intent, ok: true, replay: true, contactId, partnerRetired: true, how: "replay" }
          : { ...base, intent, refused: "capture_failed", reason: `an earlier attempt settled ${claim.entry.status} (${claim.entry.outcome ?? "no outcome"})` }
      },
    },
    { client: svc as never },
  )
}

/** tasks.source of the buyer-agreement reminder a sphere partner's buyer landing opens (one spelling — the dedupe and the proof). */
const SPHERE_BUYER_BBA_TASK_SOURCE = "sphere_partner_buyer_bba"

async function ensureBuyerAgreementTask(
  svc: CaptureClient, p: { brokerageId: string; contactId: string; agentId: string },
): Promise<{ taskId: string | null; warning: string | null }> {
  const { requireActiveBBA } = await import("@/lib/buyer-broker/gate")
  const bba = await requireActiveBBA({ buyerContactId: p.contactId, agentId: p.agentId, brokerageId: p.brokerageId })
  if (bba.allowed) return { taskId: null, warning: null }
  const { data: open, error: openErr } = await svc.from("tasks").select("id").eq("brokerage_id", p.brokerageId).eq("contact_id", p.contactId)
    .eq("source", SPHERE_BUYER_BBA_TASK_SOURCE).in("status", ["pending", "in_progress"]).limit(1)
  if (openErr) return { taskId: null, warning: `the buyer-agreement task could not be checked (${openErr.message}) — not created; get a signed buyer agreement before the first tour` }
  if ((open ?? []).length > 0) return { taskId: String((open as Array<{ id: string }>)[0].id), warning: null }
  const nowIso = new Date().toISOString()
  const { data: made, error } = await svc.from("tasks").insert({
    brokerage_id: p.brokerageId, assigned_to_agent_id: p.agentId, contact_id: p.contactId,
    title: "Get a signed buyer agreement before the first tour",
    description: "Your sphere partner said they want to buy. A written buyer agreement must be signed before you tour any home with them (NAR 2024 settlement) — the tour scheduler refuses a tour without one.",
    priority: "high", status: "pending", source: SPHERE_BUYER_BBA_TASK_SOURCE, auto_generated: true, tags: ["buyer_broker_agreement"],
    created_at: nowIso, updated_at: nowIso,
  }).select("id")
  if (error || !Array.isArray(made) || made.length !== 1) return { taskId: null, warning: `the buyer-agreement task was not created (${error?.message ?? "no row came back"}) — get a signed buyer agreement before the first tour` }
  return { taskId: String((made as Array<{ id: string }>)[0].id), warning: null }
}

async function runSpherePartnerIntent(svc: CaptureClient, input: SphereIntentInput, intent: ContactIntent, deps: RecordReferralDeps, base: SphereIntentResult): Promise<SphereIntentResult> {
  const out: SphereIntentResult = { ...base, exceptions: [], leadsClosed: [], warnings: [] }
  const tenant = input.brokerageId
  // THE PARTNER, read IN THIS TENANT (another tenant's id is "not found", nothing of it echoed).
  const { data, error } = await svc.from("referral_partners").select("id, agent_id, partner_name, partner_type, email, phone, agreement_type, active, notes")
    .eq("id", input.partnerId).eq("brokerage_id", tenant).maybeSingle()
  if (error) return { ...out, refused: "partner_read_refused", reason: `the partner could not be read (${error.message}) — nothing recorded` }
  if (!data) return { ...out, refused: "partner_not_found", reason: "that partner is not in this brokerage — nothing recorded" }
  const partner = data as { id: string; agent_id?: string | null; partner_name?: string | null; partner_type?: string | null; email?: string | null; phone?: string | null; agreement_type?: string | null; active?: boolean | null; notes?: string | null }
  if (!isSpherePartner(partner)) {
    return { ...out, refused: "not_sphere", reason: "Only a sphere-of-influence partner (friend, family or neighbor) becomes their agent's contact this way. A professional partner is the brokerage's bench — nothing recorded." }
  }
  if (partner.active !== true) return { ...out, refused: "partner_inactive", reason: "This partner is no longer active (already carried onto a contact, or retired) — nothing recorded." }
  const parts = String(partner.partner_name ?? "").trim().split(/\s+/).filter(Boolean)
  const person = {
    first_name: parts[0] ?? null, last_name: parts.slice(1).join(" ") || null,
    email: String(partner.email ?? "").trim() || null, phone: String(partner.phone ?? "").trim() || null, phone_secondary: null,
  }
  if (!person.email && !person.phone) return { ...out, refused: "no_identity", reason: "Add an email or a phone to this partner first — a contact is identified by one. Nothing recorded." }

  // THE KEEPING AGENT (referral_partners.agent_id) — ACTIVE seat in this tenant, or the referral's inactive-seat exception and
  // nothing assigned (never a silent reassignment).
  const read = partner.agent_id ? await readBookSeat(svc, tenant, partner.agent_id) : { seat: null, error: null }
  if (read.error) return { ...out, refused: "seat_read_refused", reason: `the keeping agent's seat could not be checked (${read.error}) — nothing assigned` }
  if (!read.seat || read.seat.is_active !== true) {
    out.exceptions.push("inactive_seat")
    await raiseReferralException(svc, out, { brokerageId: tenant, reason: "inactive_seat", entityType: "referral_partner", entityId: partner.id, detail: { keeping_agent_id: partner.agent_id ?? null, intent }, path: "sphere_intent" })
    // LANE FX-C — ALIGNED WITH LANE RF's direct-referral path (runReferralIntake: an inactive book seat raises the exception and
    // the person lands on the GENERAL branch, landReferredPerson). A person who said they want to buy or sell is not dropped
    // because their agent left: they land as a BROKERAGE lead through the existing lead door (agent_id null — leads belong to
    // the brokerage, §5; an existing contact / same-person open lead is reused by THE verdict, never duplicated). Nobody is
    // reassigned, the partner keeps its agent and stays active, no consent is recorded. Still the inactive_seat exception.
    const verb = intent === "both" ? "buy and sell" : intent === "seller" ? "sell" : "buy"
    const landed = await landReferredPerson(svc, {
      brokerageId: tenant, firstName: person.first_name, lastName: person.last_name, email: person.email, phone: person.phone,
      channel: "staff_referral", note: `Sphere partner ${partner.id} said they want to ${verb}; the agent who keeps them has no active seat.`,
    }, { createLead: deps.createLead, ingestRaw: deps.ingestRaw })
    out.warnings.push(...landed.warnings)
    out.how = landed.how
    out.brokerageLeadId = landed.leadId
    const where = landed.how === "lead" || landed.how === "existing_lead" ? `They were landed as a brokerage lead (${landed.leadId}) for the Lead Desk.`
      : landed.how === "existing_contact" ? `They are already contact ${landed.contactId} here — nothing new was created.`
      : landed.how === "raw" ? "They were recorded for the lead pipeline (not enough to be a lead yet)."
      : `They could not be landed as a lead (${landed.warnings.join("; ") || "no reason given"}).`
    return { ...out, refused: "inactive_seat", reason: `The agent who keeps this partner has no active seat — no contact was assigned and nobody was reassigned. ${where} It is on the Data Steward's desk for an authorized substitute.` }
  }

  // THE DIRECT-BOOK LANDING — the same steps as the direct book-of-business referral.
  const book: DirectBookOut = { how: "not_landed", exceptions: out.exceptions, warnings: out.warnings, leadsClosed: out.leadsClosed, referredContactId: null, referredLeadId: null, enrichmentQueued: null }
  const landed = await landDirectBookContact(svc, deps, book, {
    tenant, seat: read.seat, person, source: "sphere_partner", channel: "sphere_intent", contactType: intent, otherAgentsContact: "refuse",
    metadata: { sphere_intent: { partner_id: partner.id, intent, recorded_by_user_id: input.enteredByUserId ?? null } },
  })
  out.how = book.how
  out.enrichmentQueued = book.enrichmentQueued
  if (landed.refused) return { ...out, refused: out.exceptions.includes("ownership_conflict") ? "ownership_conflict" : "capture_failed", reason: landed.reason }
  const contactId = book.referredContactId
  if (!contactId) return { ...out, refused: "capture_failed", reason: "no contact was landed — nothing closed out" }
  out.contactId = contactId

  // THE PARTNER CLOSES OUT exactly as the close carry closes it (inactive, a note naming the contact; the sphere tag joins).
  const { data: c, error: cErr } = await svc.from("contacts").select("id, tags").eq("id", contactId).eq("brokerage_id", tenant).maybeSingle()
  if (cErr || !c) {
    out.warnings.push(`the contact could not be re-read for the sphere carry (${cErr?.message ?? "not found"}) — the partner stays active; run it again`)
  } else {
    const { carrySpherePartnerOntoContact } = await import("@/lib/kernel/lifetime-conversion")
    const verb = intent === "both" ? "buy and sell" : intent === "seller" ? "sell" : "buy"
    const step = await carrySpherePartnerOntoContact(svc as never, {
      brokerageId: tenant, contact: c as { id: string; tags?: unknown }, partner: { id: partner.id, notes: partner.notes ?? null }, evidence: { statedIntent: intent },
      note: `${new Date().toISOString().slice(0, 10)}: said they want to ${verb} — now contact ${contactId} of their own agent; the sphere relationship moved onto the contact.`,
    })
    out.partnerRetired = step.carried
    if (step.warning) out.warnings.push(step.warning)
  }

  // LEGAL 5 (lane FX-C — NAR 2024 settlement): a sphere partner who lands as a BUYER contact gets a task for the keeping agent —
  // "Get a signed buyer agreement before the first tour" — through the existing task system (public.tasks). The tour itself is
  // already refused without one (lib/buyer-broker/gate.ts requireActiveBBA); this is the reminder ahead of it. Once per
  // contact (an open task of the same source is not duplicated); none when an active signed agreement already exists.
  if (intent === "buyer" || intent === "both") {
    const t = await ensureBuyerAgreementTask(svc, { brokerageId: tenant, contactId, agentId: read.seat.id })
    if (t.warning) out.warnings.push(t.warning)
    out.buyerAgreementTaskId = t.taskId
  }

  // PERMISSION — inquiry-scoped only (the direct-inquiry rule): tcpa_consent stays false; a scope is recorded only on the
  // channel the person used, and only for answering them.
  if (input.inquiryChannel) {
    const scoped = await recordDirectInquiryScope(svc, {
      brokerageId: tenant, contactId, agentId: read.seat.id, channel: input.inquiryChannel,
      consentText: `The person told their agent by ${input.inquiryChannel} that they want to ${intent === "both" ? "buy and sell" : intent === "seller" ? "sell" : "buy"} — an inquiry they started. Permission to answer this inquiry on this channel only; not consent to marketing.`,
      evidence: { partner_id: partner.id, stated_intent: intent, recorded_by_user_id: input.enteredByUserId ?? null },
      idempotencyKey: `sphere-intent:${partner.id}:${input.inquiryChannel}`,
    })
    out.consentEventId = scoped.consentEventId
    if (scoped.warning) out.warnings.push(scoped.warning)
  }
  return { ...out, ok: true }
}
