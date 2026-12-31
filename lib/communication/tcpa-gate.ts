/**
 * Unified TCPA gate — single chokepoint for outbound SMS + call compliance.
 *
 * Wraps the existing pieces:
 *   - lib/communication/call-compliance.ts:checkQuietHours (already correct)
 *   - contacts.tcpa_consent + tcpa_consent_date (express written consent)
 *   - contacts.dnc_status (do-not-call)
 *   - contacts.phone_status (RND staleness — 1063)
 *
 * Every call/SMS sent through lib/providers/messaging/index.ts MUST pass
 * through this gate. Decisions are logged to outbound_message_compliance_log
 * for plaintiff discovery + state RE commission audits.
 *
 * Fails CLOSED on errors. TCPA exposure ($500–$1,500/violation × class size)
 * makes "fail open" unacceptable.
 */

import { FEDERAL_JURISDICTION } from "@/lib/compliance-rules/law-rule-registry"
import "server-only"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { checkQuietHours, recipientLocationEvidence, stateFromPhone } from "@/lib/communication/call-compliance"
// PURE, no I/O (lib/compliance/phone-scrub.ts carries no server-only import) — reused here
// rather than re-deriving the ten-digit normalization BatchData's DNC/TCPA tools expect.
import { toTenDigits as toTenDigitsForScrub } from "@/lib/compliance/phone-scrub"

const RND_STALENESS_DAYS = 90  // FCC reassigned-number safe harbor reference

// ── FRESH DNC/TCPA SCRUB (wave 68, owner verbatim: "we do want to make sure that the
// phone/scrub and email before using it") ───────────────────────────────────────────
// A stored dnc_status is only as good as the day it was last checked. This EXTENDS the
// existing TCPA gate (never a second gate stack) with a freshness requirement: a verdict
// older than DNC_TCPA_SCRUB_STALENESS_DAYS (or never checked) is re-verified LIVE against
// BatchData before the call/SMS proceeds — "the skip-trace record's own flags when
// present" is exactly `contacts.dnc_status` + `dnc_verified_at` when that timestamp is
// still fresh (stamped by lib/compliance/phone-scrub-runner.ts at intake, or by this gate
// itself on a prior send); otherwise the mirrors in lib/external/batchdata-mcp.ts
// (checkDncStatus/checkTcpaStatus — SAME tools phone-scrub-runner.ts already calls, one
// vocabulary §6) are queried live. FAIL CLOSED: unconfigured (no BatchData key) with a
// stale/missing stored verdict refuses the send rather than assuming clean.
export const DNC_TCPA_SCRUB_STALENESS_DAYS = 30

/** @proofSeam exported so scripts/outbound-call-gates-simulator.ts §8 can pin the
 *  freshness clock's boundary (29d fresh / 31d stale) directly — enforceTCPACompliance
 *  below is this function's only production caller, in the SAME file. */
/** PURE: is a stored DNC/TCPA verdict still fresh enough to trust without a live re-check? */
export function isDncTcpaVerdictFresh(verifiedAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!verifiedAt) return false
  const ts = new Date(verifiedAt).getTime()
  if (!Number.isFinite(ts)) return false
  const ageDays = (now - ts) / (1000 * 60 * 60 * 24)
  return ageDays >= 0 && ageDays <= DNC_TCPA_SCRUB_STALENESS_DAYS
}

/** Minimal shape of what lib/external/batchdata-mcp.ts::checkDncStatus returns — typed
 *  locally so this pure evaluator never imports the (server-only-adjacent) MCP client. */
export interface DncCheckLike { ok: boolean; dnc: boolean | null; unconfigured?: boolean; error?: string | null }
export interface TcpaCheckLike { ok: boolean; tcpaLitigator: boolean | null; unconfigured?: boolean; error?: string | null }

export type FreshScrubVerdict =
  | { verified: true; blocked: false }
  | { verified: true; blocked: true; blockReason: "dnc" | "tcpa_litigator" }
  | { verified: false; reason: string }

/** @proofSeam the four wave-68 dnc/tcpa/unconfigured/clean controls in
 *  scripts/outbound-call-gates-simulator.ts §8 execute this PURE decision core
 *  directly; enforceTCPACompliance below is its only production caller (same file). */
export function evaluateFreshScrubVerdict(dncResult: DncCheckLike, tcpaResult: TcpaCheckLike): FreshScrubVerdict {
  if (dncResult.unconfigured || tcpaResult.unconfigured) {
    return {
      verified: false,
      reason: "DNC/TCPA scrub is unconfigured (no BatchData key) and the stored verdict is stale — cannot verify a fresh status, so nothing was sent.",
    }
  }
  if (!dncResult.ok && !tcpaResult.ok) {
    return { verified: false, reason: `DNC/TCPA scrub failed: ${dncResult.error ?? tcpaResult.error ?? "unknown error"}` }
  }
  if (dncResult.ok && dncResult.dnc === true) return { verified: true, blocked: true, blockReason: "dnc" }
  if (tcpaResult.ok && tcpaResult.tcpaLitigator === true) return { verified: true, blocked: true, blockReason: "tcpa_litigator" }
  return { verified: true, blocked: false }
}

export type TCPABlockReason =
  | "dnc"
  | "no_consent"
  | "consent_expired"
  | "quiet_hours"
  | "phone_stale"
  | "phone_invalid"
  | "phone_reassigned"
  | "opted_out"
  | "missing_phone"
  | "tcpa_litigator"
  /** Wave 91 (lane 91B): the recipient is a LEAD — no SMS, no calls (owner ruling). */
  | "lead_stage"
  /** Wave 160 (LP1): the state calling rule's calls-per-24-hours cap. */
  | "frequency_cap"
  | "other"

export interface TCPAGateInput {
  channel:       "sms" | "call"
  phone:         string
  contactId?:    string | null
  /** Wave 91 (lane 91B): the LEAD this send is keyed to, when there is no contact. A
   *  lead-keyed send is refused outright — leads are non-consenting (owner ruling). */
  leadId?:       string | null
  brokerageId?:  string | null
  initiatedBy?:  string | null
  /** Wave 101C — ISA IS A SYSTEM AI ISA: the send's systemSource. An unattended AI-ISA send
   *  (lib/kernel/action-ledger.ts isAiIsaSystemSource, not human-approved) is logged as the ISA's
   *  system user (lib/auth/isa-actor.ts isaAuditActor); `initiatedBy` (the agent whose line or
   *  record it ran beside) rides as details.on_behalf_of_user_id. */
  systemSource?: string | null
  humanApproved?: boolean
  /** Set true on system-of-record retention/transactional notices that may
   *  bypass marketing consent (e.g. an in-progress transaction confirmation
   *  to an existing client). DNC and quiet hours STILL apply. */
  transactional?: boolean
  /** Wave 158 (158J): the send says it is PROMOTIONAL ('campaign') — the recorded consent must then cover a marketing purpose
   *  (lib/kernel/compliance/require-contact-consent.ts decidePromotionalContact). Any other value, or none, runs the revocation
   *  half only: a withdrawal stops every non-transactional text or call whatever its purpose. */
  channelPurpose?: string | null
  /** Wave 158 (158J): this call speaks in an AI or cloned voice — an "artificial voice" call (FCC 24-17). Set by the AI outbound
   *  call stack (lib/voice/outbound-call-gates.ts); the consent must name an artificial or prerecorded voice. */
  artificialVoice?: boolean
  /** Wave 159 (159E1, bridge-call P0): a LIVE HUMAN places this call by hand (the agent's whisper bridge). Calls only. It lifts
   *  exactly one rule — prior express written consent, which governs autodialed and artificial-voice calls — and nothing else:
   *  the contact's tenant, do-not-call (stored or freshly scrubbed), a withdrawal of consent, a global or channel opt-out, the
   *  privacy revocation, phone status and quiet hours in the CONSUMER's zone all still refuse. Never set it for an AI voice. */
  liveHumanCall?: boolean
  /** Wave 160 (LP1): leave THIS call out of the daily count — its own voice_calls row, or the ledger claim it is running under. */
  excludeVoiceCallId?: string | null
  selfClaimed?: boolean
}

/**
 * Wave 159 Dec 23 (lane ID): the system sources whose `conversation` send IS the reply inside the person's own thread — the AI ISA
 * answering the text the person just sent (lib/communications/inbound-reply-executors.ts sendInboundSmsReply) and a person's reply
 * in the inbox thread (lib/kernel/communications.ts). Only these may rest on a direct-inquiry record without express written consent.
 */
export const IN_THREAD_REPLY_SOURCES: ReadonlySet<string> = new Set(["ai_isa_inbound_reply", "inbox_reply"])

export interface TCPAGateResult {
  allowed:        boolean
  blockReason?:   TCPABlockReason
  message?:       string
  recipientState?: string | null
  recipientLocalHour?: number | null
  /** ID of the compliance-log row written for this decision. */
  logEntryId?:    string
}

/**
 * The states a tenant works in (law-rule-healing loadTenantJurisdictions: its state, offices, farm territories, licences). Plausible-location evidence for
 * the conservative quiet-hours window, never proof of where one person is. A refused read answers [] — which makes the window
 * MORE conservative (every continental zone), never less.
 */
async function tenantTerritoryStates(brokerageId: string | null): Promise<string[]> {
  if (!brokerageId) return []
  try {
    // THE ONE loader and derivation (the law-rule registry's) — this file keeps no list of its own (wave 160 LP1). ANY refused
    // or disagreeing source = the territory is UNKNOWN (every zone, every rule), never a partial list.
    const { loadTenantJurisdictions } = await import("@/lib/kernel/law-rule-healing")
    const loaded = await loadTenantJurisdictions(createServiceClient(), brokerageId)
    return loaded.refusedRails.length ? [] : loaded.jurisdictions.filter((j) => j !== FEDERAL_JURISDICTION)
  } catch {
    return []
  }
}

/**
 * Calls already placed to this person in the last 24 hours (wave 160 LP1, the state cap): outbound voice_calls rows by record
 * or number, plus calls and drops the action ledger holds. null = could not be read (the caller refuses).
 */
async function countRecentCalls(input: TCPAGateInput, tenant: string): Promise<number | null> {
  const svc = createServiceClient()
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const d = input.phone.replace(/\D/g, "").slice(-10)
  const calls = () => svc.from("voice_calls").select("id, vendor_call_id, status").eq("brokerage_id", tenant).eq("direction", "outbound").gte("created_at", since).limit(200)
  const actions = () => svc.from("agent_action_ledger").select("id, provider_ref, status").eq("brokerage_id", tenant)
    .in("action", ["comms.voice.call", "comms.voice_drop.send"]).in("status", ["proposed", "executed", "unknown"]).gte("created_at", since).limit(200)
  const reads: Array<PromiseLike<{ data: unknown; error: unknown }>> = [calls().ilike("phone_to", `%${d.slice(0, 3)}%${d.slice(3, 6)}%${d.slice(6)}%`)]
  if (input.contactId) reads.push(calls().eq("contact_id", input.contactId), actions().eq("subject_id", input.contactId))
  if (input.leadId) reads.push(calls().eq("lead_id", input.leadId), actions().eq("subject_id", input.leadId))
  reads.push(actions().eq("subject_ref", input.phone))
  const results = await Promise.all(reads)
  if (results.some((r) => r.error)) return null
  const rows = results.flatMap((r) => (r.data ?? []) as Array<{ id: string; vendor_call_id?: string | null; provider_ref?: string | null; status?: string | null }>)
  const excluded = new Set(rows.filter((r) => r.id === input.excludeVoiceCallId).map((r) => r.vendor_call_id).filter(Boolean))
  const seen = new Set<string>()
  const inFlight = new Set<string>()
  for (const r of rows) {
    const ref = r.vendor_call_id ?? r.provider_ref ?? null
    if (r.status === "blocked" || r.id === input.excludeVoiceCallId || (ref && excluded.has(ref))) continue
    if (r.status === "proposed" && !ref) inFlight.add(r.id)
    else seen.add(ref ?? r.id)
  }
  return seen.size + Math.max(0, inFlight.size - (input.selfClaimed ? 1 : 0))
}

/**
 * Run the TCPA gate. Writes a log row regardless of outcome.
 * Returns allowed=false when caller MUST NOT initiate the dial/send.
 */
export async function enforceTCPACompliance(input: TCPAGateInput): Promise<TCPAGateResult> {
  if (!input.phone || input.phone.replace(/\D/g, "").length < 10) {
    const log = await writeLog(input, "blocked", "missing_phone", { reason: "phone empty or invalid format" })
    return { allowed: false, blockReason: "missing_phone", message: "Phone number missing or invalid", logEntryId: log }
  }

  // 0. LEAD-STAGE REFUSAL (wave 91, lane 91B — owner: "Leads usually are non consenting so no
  //    sms or calls allowed only email and direct mail"). Without a contactId the consent block
  //    below never runs, so a lead-keyed or number-only send used to reach quiet hours alone and
  //    pass. The ONE predicate (lib/ai-isa/lead-channel-policy.ts::channelRefusalForRecipient)
  //    refuses a lead-keyed send; a number-only send is resolved by phone against the tenant's
  //    UNCONVERTED leads. FAILS CLOSED: an unreadable lookup refuses a marketing send.
  {
    const leadRefusal = await leadStageRefusal(input)
    if (leadRefusal) {
      const log = await writeLog(input, "blocked", "lead_stage", { reason: "lead_stage", detail: leadRefusal, lead_id: input.leadId ?? null })
      return { allowed: false, blockReason: "lead_stage", message: leadRefusal, logEntryId: log }
    }
  }

  // The consent readback the ALLOWED log row carries (wave 158, 158J): which consent row, which wording version, which privacy
  // notice version the send rested on — "we have proof every message passed compliance" now names WHAT it passed on.
  let consentReadback: Record<string, unknown> = {}
  // A person's own call (never an AI voice: a caller that says both is judged as the AI voice).
  const live = input.liveHumanCall === true && input.channel === "call" && input.artificialVoice !== true

  // Wave 159 lane TW: where the person is, as far as their record PROVES it (an explicit time zone, a verified address) —
  // read with the consent row below, never inferred from the area code.
  type LocationRow = { time_zone?: string | null; mailing_state?: string | null; mailing_zip?: string | null; mailing_address_verified?: boolean | null }
  let locationRow: LocationRow | null = null
  let territoryTenant: string | null = input.brokerageId ?? null

  // 1. Look up contact compliance state (when contactId provided — most paths have it)
  if (input.contactId) {
    const svc = createServiceClient()
    // THIS READ IS THE GATE. It used to be `const { data: contact }` with the
    // error dropped, and supabase-js RESOLVES a refused query — so a refused
    // read produced `contact === null`, the `if (contact)` block was skipped
    // whole, and DNC / STOP opt-out / express consent / phone-status / RND
    // staleness were ALL bypassed. Execution fell through to the quiet-hours
    // check, which knows nothing about consent, and the gate could return
    // allowed. A consent gate that fails OPEN is the one direction this must
    // never fail, and it covered SMS as well as voice.
    //
    // Both "the read was refused" and "an id was named but no row came back"
    // mean the same thing here — WE CANNOT VERIFY CONSENT — so both refuse.
    // The caller supplied the id; a missing row is a data fault, not consent.
    const { data: contact, error: contactError } = await svc
      .from("contacts")
      .select("brokerage_id, dnc_status, tcpa_consent, tcpa_consent_date, sms_opt_out, phone_status, phone_validated_at, email_opt_out, dnc_verified_at, time_zone, mailing_state, mailing_address_verified, mailing_zip, opt_out_source")
      .eq("id", input.contactId)
      .maybeSingle()

    if (contactError) {
      const log = await writeLog(input, "blocked", "other", {
        reason: "compliance_state_unreadable",
        contact_id: input.contactId,
        db_error: contactError.message,
      })
      return {
        allowed: false,
        blockReason: "other",
        message: `Could not read this contact's compliance state (${contactError.message}) — nothing was sent. Consent cannot be assumed.`,
        logEntryId: log,
      }
    }
    if (!contact) {
      const log = await writeLog(input, "blocked", "other", {
        reason: "contact_not_found",
        contact_id: input.contactId,
      })
      return {
        allowed: false,
        blockReason: "other",
        message: "No contact record found for the id supplied, so there is no consent on file — nothing was sent.",
        logEntryId: log,
      }
    }
    // WAVE 158 (158J) — THE CONTACT'S OWN TENANT. The read above is by id; a caller naming another tenant's contact used to be
    // judged on that contact's flags. A mismatch is refused — one tenant's send never rides another tenant's consent.
    const contactTenant = (contact as { brokerage_id?: string | null }).brokerage_id ?? null
    if (input.brokerageId && contactTenant && contactTenant !== input.brokerageId) {
      const log = await writeLog(input, "blocked", "other", { reason: "contact_in_another_tenant", contact_id: input.contactId })
      return { allowed: false, blockReason: "other", message: "That contact belongs to another brokerage — nothing was sent.", logEntryId: log }
    }
    locationRow = contact as LocationRow
    territoryTenant = territoryTenant ?? contactTenant

    {
      // FRESH DNC/TCPA SCRUB — see the header. A fresh stored verdict is trusted as-is
      // ("the skip-trace record's own flags when present"); a stale/missing one is
      // re-verified LIVE, fail-closed on an unconfigured provider.
      // A STORED do-not-contact blocks whatever its age: it may be the person's own stop (lib/ai-isa/opt-out-writer.ts),
      // and a clean registry lookup says nothing about that. No registry verdict ever clears it (wave 160 F1a).
      if (contact.dnc_status === true) {
        const log = await writeLog(input, "blocked", "dnc", { dnc_status: true, source: "stored" })
        return { allowed: false, blockReason: "dnc", message: "Contact is on DNC list", logEntryId: log }
      }
      if (!isDncTcpaVerdictFresh(contact.dnc_verified_at as string | null)) {
        const ten = toTenDigitsForScrub(input.phone)
        const [dncResult, tcpaResult]: [DncCheckLike, TcpaCheckLike] = ten
          ? await (async () => {
              // THE ONE BATCHDATA GATE (wave 80 lane B): purpose "dnc" declared through
              // lib/ai-isa/property-lookup-rail.ts::resolveBatchDataAccess — never refused
              // by a spend policy; a refusal (unknown purpose) reads as unverifiable below.
              const { resolveBatchDataAccess } = await import("@/lib/ai-isa/property-lookup-rail")
              const access = await resolveBatchDataAccess({ brokerageId: input.brokerageId, purpose: "dnc" })
              if (!access.allowed) {
                return [
                  { ok: false, dnc: null, unconfigured: false, error: access.reason },
                  { ok: false, tcpaLitigator: null, unconfigured: false, error: access.reason },
                ]
              }
              const { checkDncStatus, checkTcpaStatus } = await import("@/lib/external/batchdata-mcp")
              return [await checkDncStatus(ten), await checkTcpaStatus(ten)]
            })()
          : [
              { ok: false, dnc: null, unconfigured: false, error: "phone could not be normalized for a DNC/TCPA scrub" },
              { ok: false, tcpaLitigator: null, unconfigured: false, error: "phone could not be normalized for a DNC/TCPA scrub" },
            ]
        const verdict = evaluateFreshScrubVerdict(dncResult, tcpaResult)
        if (!verdict.verified) {
          const log = await writeLog(input, "blocked", "other", { reason: "dnc_tcpa_scrub_unverifiable", detail: verdict.reason })
          return { allowed: false, blockReason: "other", message: `${verdict.reason}`, logEntryId: log }
        }
        if (verdict.blocked) {
          const log = await writeLog(input, "blocked", verdict.blockReason, { source: "fresh_scrub" })
          return {
            allowed: false,
            blockReason: verdict.blockReason,
            message: verdict.blockReason === "dnc"
              ? "Contact is on the DNC list (fresh scrub)"
              : "This number is associated with a known TCPA litigator (fresh scrub)",
            logEntryId: log,
          }
        }
        // Clean — persist so the NEXT send within the freshness window skips the live
        // call. Best-effort: a refused stamp never blocks a compliant send.
        if (input.contactId) {
          await sentinelWrite(
            svc,
            svc.from("contacts").update({ dnc_verified_at: new Date().toISOString() }).eq("id", input.contactId),
            {
              table: "contacts",
              flow: "tcpa_gate_dnc_verdict_stamp",
              brokerageId: input.brokerageId ?? null,
              reason: "the live DNC/TCPA verdict already gated this send; the stamp only lets the next send inside the freshness window skip the provider call, so a lost stamp costs one extra verification, never a compliance miss",
            },
          )
        }
      }
      // SMS-specific opt-out from STOP keyword path
      if (input.channel === "sms" && contact.sms_opt_out === true) {
        const log = await writeLog(input, "blocked", "opted_out", { sms_opt_out: true })
        // Name the source the record actually says (wave 160 LP1): a stop asked on a call was never "texted".
        const source = (contact as { opt_out_source?: string | null }).opt_out_source
        const message = source === "inbound_call" ? "Contact asked on a call for calls and texts to stop"
          : source === "inbound_sms" || source === "sms_stop" ? "Contact texted STOP — opted out" : "Contact has opted out of texts"
        return { allowed: false, blockReason: "opted_out", message, logEntryId: log }
      }
      // EWC required for non-transactional (marketing) outbound auto-dialer/SMS. A person dialling by hand is neither (wave 159).
      // WAVE 159 DEC 23 (lane ID, owner §5 — "a direct inquiry records INQUIRY-SCOPED permission, never blanket marketing consent;
      // do not incorrectly label a real direct inquiry as having no communication permission"): a person who texted or called the
      // office in has NO express written consent (tcpa_consent stays false) and a recorded direct-inquiry scope instead. The REPLY
      // inside their own thread may go on that record alone — and only that: the send must be a conversation reply from a
      // thread-reply source (IN_THREAD_REPLY_SOURCES), and the decision below must rest on the person's own direct-inquiry row for
      // THIS channel and THIS number (decision.inquiryScoped). A campaign, a nurture touch or any other source still needs the flag
      // AND a marketing-purpose record, exactly as before.
      const inquiryReply = input.transactional !== true && !live && contact.tcpa_consent !== true
        && input.channelPurpose === "conversation" && IN_THREAD_REPLY_SOURCES.has(String(input.systemSource ?? ""))
      if (!input.transactional && !live && contact.tcpa_consent !== true && !inquiryReply) {
        const log = await writeLog(input, "blocked", "no_consent", { tcpa_consent: false })
        return { allowed: false, blockReason: "no_consent", message: "No TCPA express written consent on file", logEntryId: log }
      }
      // WAVE 158 (158J, Wave 157 open item #8) — THE RECORD AND THE PRIVACY ACCEPTANCE. The flag above is one boolean any phone
      // grant sets; the consent ledger and privacy_acceptances say more. A withdrawal of consent to texts and calls (privacy
      // `tcpa_consent` revoked), a global opt-out, a withdrawn consent row, an AI voice the consent does not cover, or — for a send
      // that says it is promotional — a consent that does not cover marketing, stops the send here, for every caller of this gate.
      // An unreadable record refuses. Transactional (recipient-initiated) sends keep their own contract, as before.
      if (!input.transactional) {
        const tenant = input.brokerageId ?? contactTenant
        const { readPromotionalContactDecision } = await import("@/lib/kernel/compliance/require-contact-consent")
        const decision = tenant
          ? await readPromotionalContactDecision(svc, {
              brokerageId: tenant, contactId: input.contactId, channel: input.channel === "call" ? "voice" : "sms",
              promotional: input.channelPurpose === "campaign", artificialVoice: input.artificialVoice === true && input.channel === "call",
              phone: input.phone,
            })
          : null
        // THE OPEN-DEAL HAND DIAL (owner, 2026-12-30): a person's own call to a party in an open transaction is not stopped by
        // that party's stop request. Only the two "they said stop" bases are passed, and only when the request is the whole block.
        let openDealHandDial = false
        if (live && tenant && decision && !decision.allowed && (decision.basis === "channel_opt_out" || decision.basis === "withdrawn")) {
          const { openDealFor, readSpokenStop } = await import("@/lib/kernel/compliance/active-representation")
          const who = { brokerageId: tenant, contactId: input.contactId }
          const stop = await readSpokenStop(svc as never, who)
          const open = stop ? await openDealFor(svc as never, who) : null
          openDealHandDial = !!(open?.ok && open.deal)
        }
        if (!decision || (!decision.allowed && !openDealHandDial)) {
          // Wave 159 (159E1, R2D-01): 'no_scope_recorded' (a legacy row that names no channel or purpose) and 'staff_attestation' (only
          // a staff member's statement is on file) are a missing consent, never an opt-out.
          const reason: TCPABlockReason = !decision || decision.basis === "unreadable" ? "other" : decision.basis === "purpose_not_covered" || decision.basis === "artificial_voice_not_consented" || decision.basis === "no_evidence" || decision.basis === "no_scope_recorded" || decision.basis === "staff_attestation" ? "no_consent" : "opted_out"
          const log = await writeLog(input, "blocked", reason, { reason: decision?.basis ?? "no_tenant", consent_decision: decision ?? null })
          return { allowed: false, blockReason: reason, message: decision ? `Not sent: ${decision.reason}` : "The contact has no tenant on record, so its consent cannot be read — nothing was sent.", logEntryId: log }
        }
        // WAVE 159 (159E1, gate G159-14, owner canary 56) — THE FLAG IS NOT EVIDENCE. `contacts.tcpa_consent` is one Boolean that
        // imports, older forms and a service box have all set; by itself it authorizes nothing. Every non-transactional text or call
        // — promotional or not, from every caller of this gate — goes only when the decision names a record: a consent row for the
        // channel that covers this number, or a standing privacy acceptance for texts and calls.
        // Wave 159 (159E1): a live human's call needs no written consent — the revocation half above has already refused a
        // withdrawn, opted-out or privacy-revoked person, and the allowed log says the call rested on being a person's own call.
        if (live) {
          consentReadback = { live_human_call: true, consent_decision: { basis: decision.basis, evidence: decision.evidence, consent_event_id: decision.consentEventId, privacy: decision.privacy } }
        } else {
          // The in-thread reply is asked FIRST: it rests on the person's own direct-inquiry row (inquiryScoped implies evidence), and
          // its refusal must say what is missing — the person is NOT flagged as consenting, so the flag sentence below is not theirs.
          if (inquiryReply && decision.inquiryScoped !== true) {
            const log = await writeLog(input, "blocked", "no_consent", { tcpa_consent: false, reason: "no_direct_inquiry_on_this_channel", consent_decision: decision })
            return { allowed: false, blockReason: "no_consent", message: "No TCPA express written consent on file, and no direct inquiry from this person on this channel and number — nothing was sent.", logEntryId: log }
          }
          if (!decision.evidence) {
            const log = await writeLog(input, "blocked", "no_consent", { reason: "no_evidence", tcpa_consent: true, consent_decision: decision })
            return {
              allowed: false, blockReason: "no_consent", logEntryId: log,
              message: "Not sent: the contact is flagged as consenting, but no consent record for this number is on file (what they agreed to, when and where) — the flag alone authorizes nothing.",
            }
          }
          consentReadback = { consent_decision: { basis: decision.basis, evidence: decision.evidence, consent_event_id: decision.consentEventId, consent_text_version: decision.consentTextVersion, consent_text_hash: decision.consentTextHash, privacy: decision.privacy }, ...(inquiryReply ? { in_thread_reply_on_direct_inquiry: true } : {}) }
        }
      }
      // Phone-status guard
      if (contact.phone_status === "invalid") {
        const log = await writeLog(input, "blocked", "phone_invalid", { phone_status: "invalid" })
        return { allowed: false, blockReason: "phone_invalid", message: "Phone marked invalid", logEntryId: log }
      }
      if (contact.phone_status === "reassigned") {
        const log = await writeLog(input, "blocked", "phone_reassigned", { phone_status: "reassigned" })
        return { allowed: false, blockReason: "phone_reassigned", message: "Phone marked as reassigned — consent no longer covers this number", logEntryId: log }
      }
      // RND staleness — phone hasn't been validated in 90+ days
      if (contact.phone_validated_at) {
        const ageDays = (Date.now() - new Date(contact.phone_validated_at).getTime()) / (1000 * 60 * 60 * 24)
        if (ageDays > RND_STALENESS_DAYS) {
          const log = await writeLog(input, "blocked", "phone_stale", { ageDays: Math.round(ageDays) })
          return {
            allowed: false,
            blockReason: "phone_stale",
            message: `Phone hasn't been validated in ${Math.round(ageDays)}d. Re-validate via Twilio Lookup before contacting.`,
            logEntryId: log,
          }
        }
      }
    }
  }

  // 2. Quiet hours — judged where the person PROVABLY is (explicit time zone → verified address), else conservatively across
  //    every plausible zone: the tenant's territory (its own state and its active offices' states) and the area code's zone, or
  //    every continental zone when the territory is unknown. The area code never names the person's state (wave 159 lane TW).
  const territory = await tenantTerritoryStates(territoryTenant)
  // Anything not stated to be a transaction notice or a reply is marketing (an unstated purpose is never the permissive one).
  const marketing = input.transactional !== true && input.channelPurpose !== "transactional" && input.channelPurpose !== "conversation"
  let qh = checkQuietHours(input.phone, new Date(), recipientLocationEvidence(locationRow, territory), input.channel, { marketing })
  // An update about their own matter to a party in an OPEN deal is a transaction message (owner: unaffected by the state
  // text rows). Asked only when it would otherwise be held; an unreadable deal stays held.
  if (!qh.allowed && input.channel === "sms" && input.channelPurpose === "update" && input.contactId && territoryTenant) {
    const { openDealFor } = await import("@/lib/kernel/compliance/active-representation")
    const open = await openDealFor(createServiceClient() as never, { brokerageId: territoryTenant, contactId: input.contactId })
    if (open.ok && open.deal) qh = checkQuietHours(input.phone, new Date(), recipientLocationEvidence(locationRow, territory), input.channel, { marketing: false })
  }
  // Kept as EVIDENCE beside the decision, labeled for what it is — the number's area code, not where the person is — so a
  // reviewer can see a (512) number judged on a verified Florida address, or held conservatively for want of one.
  const quietHoursEvidence = { quiet_hours_basis: qh.basis, quiet_hours_zones: qh.zonesChecked, quiet_hours_place: qh.place, area_code_state: stateFromPhone(input.phone),
    ...(qh.limits ? { calling_rules: qh.limits.ruleKeys } : {}),
    ...(qh.limits?.noStateRuleOnFile.length ? { state_rule: `no state rule on file: ${qh.limits.noStateRuleOnFile.join(", ")} (federal floor applied)` } : {}) }
  if (!qh.allowed) {
    const log = await writeLog(input, "blocked", "quiet_hours", {
      local_hour: qh.recipientLocalHour,
      timezone:   qh.recipientTimezone,
      ...quietHoursEvidence,
    }, qh.recipientState, qh.recipientLocalHour)
    return {
      allowed:            false,
      blockReason:        "quiet_hours",
      message:            qh.reason,
      recipientState:     qh.recipientState,
      recipientLocalHour: qh.recipientLocalHour,
      logEntryId:         log,
    }
  }

  // 2b. THE DAILY CAP of the applying state rows (wave 160 LP1). Fail closed: an unreadable count refuses.
  const cap = input.channel === "call" ? qh.limits?.maxCallsPer24h ?? null : null
  if (cap !== null && territoryTenant) {
    const placed = await countRecentCalls(input, territoryTenant)
    if (placed === null || placed >= cap) {
      const message = placed === null ? "Not placed: the calls already made to this person today could not be read." : `Not placed: ${placed} calls to this person in the last 24 hours — the limit is ${cap}.`
      const log = await writeLog(input, "blocked", "frequency_cap", { calls_last_24h: placed, limit: cap, ...quietHoursEvidence }, qh.recipientState, qh.recipientLocalHour)
      return { allowed: false, blockReason: "frequency_cap", message, recipientState: qh.recipientState, recipientLocalHour: qh.recipientLocalHour, logEntryId: log }
    }
  }

  // 3. Allowed — log success too (for inventory + plaintiff defense
  //    "we have proof every message passed compliance")
  // The state logged is the one the evidence ESTABLISHED (a verified address) — never the area code's guess.
  const state  = qh.recipientState
  const logId  = await writeLog(input, "allowed", null, { ...consentReadback, ...quietHoursEvidence }, state, qh.recipientLocalHour)
  return {
    allowed:            true,
    recipientState:     state,
    recipientLocalHour: qh.recipientLocalHour,
    logEntryId:         logId,
  }
}

/**
 * Wave 91 (lane 91B) — is this SMS/call aimed at a LEAD? The keys decide first (a contactId is a
 * contact: its consent is judged below; a leadId alone is a lead). A NUMBER-ONLY send is resolved
 * against the tenant's leads by phone: a match on an unconverted lead with no contact carrying the
 * same number is a lead. A transactional (recipient-initiated) number-only send skips the lookup —
 * the recipient reached us first — but an explicitly lead-keyed send never does.
 * Returns the refusal reason, or null.
 */
export async function leadStageRefusal(input: TCPAGateInput): Promise<string | null> {
  const { channelRefusalForRecipient, leadStageChannelRefusal } = await import("@/lib/ai-isa/lead-channel-policy")
  const channel = input.channel === "call" ? "voice" : "sms"
  const keyed = channelRefusalForRecipient({ contactId: input.contactId ?? null, leadId: input.leadId ?? null }, channel)
  if (keyed) return keyed
  if (input.contactId || input.leadId || input.transactional || !input.brokerageId) return null
  const ten = input.phone.replace(/\D/g, "").slice(-10)
  if (ten.length !== 10) return null
  const svc = createServiceClient()
  // phone_digits is GENERATED on both tables (regexp_replace(phone, '\D', '', 'g') — live read
  // 2026-09-30), so a stored "+1 (512) …" reads as 1512…; both spellings are matched.
  const [{ data: leadRows, error: leadErr }, { data: contactRows, error: contactErr }] = await Promise.all([
    svc.from("leads").select("id").eq("brokerage_id", input.brokerageId).in("phone_digits", [ten, `1${ten}`]).is("contact_id", null).limit(1),
    svc.from("contacts").select("id").eq("brokerage_id", input.brokerageId).in("phone_digits", [ten, `1${ten}`]).limit(1),
  ])
  const readErr = leadErr ?? contactErr
  if (readErr) {
    return `Could not verify whether this number belongs to a lead (${readErr.message}) — nothing was sent; a lead may not be texted or called.`
  }
  if ((leadRows ?? []).length > 0 && (contactRows ?? []).length === 0) return leadStageChannelRefusal(channel)
  return null
}

async function writeLog(
  input: TCPAGateInput,
  decision: "allowed" | "blocked",
  reason: TCPABlockReason | null,
  details: Record<string, unknown>,
  state?: string | null,
  localHour?: number | null,
): Promise<string | undefined> {
  try {
    const svc = createServiceClient()
    const { isAiIsaSystemSource } = await import("@/lib/kernel/action-ledger")
    const isaActor = isAiIsaSystemSource(input.systemSource) && input.humanApproved !== true
      ? await (await import("@/lib/auth/isa-actor")).isaAuditActor(svc as any, input.brokerageId, input.initiatedBy ?? null)
      : null
    const { data, error: complianceLogErr } = await svc
      .from("outbound_message_compliance_log")
      .insert({
        brokerage_id:         input.brokerageId ?? null,
        contact_id:           input.contactId   ?? null,
        initiated_by:         isaActor ? isaActor.actorUserId : (input.initiatedBy ?? null),
        channel:              input.channel,
        phone:                input.phone,
        decision,
        block_reason:         reason,
        details:              { ...details, transactional: input.transactional ?? false, ...(input.liveHumanCall === true ? { live_human_call: true } : {}), ...(isaActor?.onBehalfOfUserId ? { on_behalf_of_user_id: isaActor.onBehalfOfUserId } : {}) },
        recipient_state:      state ?? null,
        recipient_local_hour: localHour ?? null,
      })
      .select("id")
      .single()
    if (complianceLogErr) console.error(`[tcpa-gate] outbound compliance decision NOT recorded: ${complianceLogErr.message}`)
    return data?.id as string | undefined
  } catch (err) {
    console.error("[tcpa-gate] log write failed:", err)
    return undefined
  }
}

/**
 * Mark a phone as validated (called from the Twilio Lookup wrapper).
 * Side-effect: when status changes to 'reassigned', any active sms_opted_out
 * stays in place but the gate now blocks unconditionally.
 */
export async function recordPhoneValidation(params: {
  contactId: string
  status:    "valid" | "invalid" | "reassigned" | "unknown"
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const svc = createServiceClient()
    const { error } = await svc
      .from("contacts")
      .update({
        phone_status:        params.status,
        phone_validated_at:  new Date().toISOString(),
      })
      .eq("id", params.contactId)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "unknown" }
  }
}
