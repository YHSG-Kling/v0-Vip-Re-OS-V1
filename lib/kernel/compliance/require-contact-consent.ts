/**
 * lib/kernel/compliance/require-contact-consent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Universal TCPA consent persistence helper. Called on every customer-facing
 * form submit that creates or updates a lead or contact.
 *
 * Writes to:
 *   leads.tcpa_consent / tcpa_consent_at / tcpa_consent_text / source / ip / ua
 *   contacts.tcpa_consent / tcpa_consent_at / text / source / ip
 *   contact_consent_events (always inserted — full audit trail)
 *
 * WAVE 147 (lane 147A — owner ruling 1, contract C8): THE CONSENT RECORD CARRIES ITS SCOPE. A consent row now also
 * records (m889) the wording HASH + the door's VERSION label, the PURPOSES the person agreed to be contacted about, the
 * CHANNELS the wording itself names, the source URL, an evidence pointer, the person, when it was given, an idempotency key
 * (one consent per tenant × identity × evidence) and the earlier row a later preference change SUPERSEDES. The scope is what
 * lets the arbiter answer "may I text this person about equity?" from the record alone (`consentScopeFor` +
 * `answerConsentQuestion`, below). It is ADVISORY to the arbiter: the deterministic dispatch gate (TCPA consent, DNC, opt-outs,
 * quiet hours in lib/providers/dispatch.ts) is unchanged and still decides what may be sent.
 */

import { createHash } from 'node:crypto'
import { createServiceClient } from '@/lib/supabase/service'
import { isStaffAttestationRow } from '@/lib/contact-pipeline/staff-consent-attestation'
import { optOutChannelEntries, type OptOutChannelEntry } from '@/lib/kernel/compliance/outbound-predicates'
import {
  CONSENT_WORDING_HELD_LABEL,
  consentWordingActivation,
  consentWordingEntry, consentWordingApprovalText, CONSENT_WORDING_STORE,
  type ConsentWordingActivation,
  type ConsentWordingApprovalRow,
} from '@/lib/kernel/compliance/consent-component'

// ─── THE SCOPE VOCABULARY (one spelling each, CLAUDE.md §6; m889 CHECKs hold the database to the same lists) ─────────────

/** The channels a consent's WORDING can name. A channel the wording does not name is never on the record. */
export const CONSENT_CHANNELS = ['sms', 'voice', 'email', 'direct_mail'] as const
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number]

/**
 * What a person agreed to be contacted ABOUT. Derived from the wording (`purposesNamedInConsentText`) plus what the door itself
 * offered (a home-value form offers `home_valuation`, a showing request `property_inquiry`). Never a protected trait.
 */
export const CONSENT_PURPOSES = [
  'real_estate_services',  // the broad grant: help buying / selling / owning a home ("regarding real estate services / needs")
  'requested_information', // only the thing they asked for (the guide, the report, the valuation, the answer)
  'property_inquiry',      // a specific property / listing they asked about
  'home_valuation',        // what their own home is worth
  'equity_review',         // the equity position of a home they own
  'market_updates',        // local market reports
  'listing_alerts',        // new listings matching their search
  'event_followup',        // an event they attended (an open house)
] as const
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number]

/**
 * Which purposes a recorded purpose COVERS. The broad grant covers every real-estate purpose; a narrow grant covers itself and
 * the thing that was asked for — nothing it does not name (a home-value request does not cover listing alerts).
 */
export const CONSENT_PURPOSE_COVERS: Readonly<Record<ConsentPurpose, readonly ConsentPurpose[]>> = Object.freeze({
  real_estate_services: CONSENT_PURPOSES,
  requested_information: ['requested_information'],
  property_inquiry: ['property_inquiry', 'requested_information'],
  home_valuation: ['home_valuation', 'requested_information'],
  equity_review: ['equity_review', 'requested_information'],
  market_updates: ['market_updates', 'requested_information'],
  listing_alerts: ['listing_alerts', 'requested_information'],
  event_followup: ['event_followup', 'requested_information'],
})

const PURPOSE_SET = new Set<string>(CONSENT_PURPOSES)
const CHANNEL_SET = new Set<string>(CONSENT_CHANNELS)
/** PURE — keep only canonical purposes (an unrecognised one would be refused by the m889 CHECK and lose the row). */
export function canonicalConsentPurposes(values: readonly unknown[] | null | undefined): ConsentPurpose[] {
  return [...new Set((values ?? []).map((v) => String(v ?? '').trim()).filter((v) => PURPOSE_SET.has(v)))] as ConsentPurpose[]
}
/** PURE — keep only canonical channels. */
function canonicalConsentChannels(values: readonly unknown[] | null | undefined): ConsentChannel[] {
  return [...new Set((values ?? []).map((v) => String(v ?? '').trim()).filter((v) => CHANNEL_SET.has(v)))] as ConsentChannel[]
}

/** PURE — sha256 of the whitespace-normalised wording; null for no wording. The same words → the same hash. */
export function consentTextHash(text: string | null | undefined): string | null {
  const norm = (text ?? '').replace(/\s+/g, ' ').trim()
  return norm ? createHash('sha256').update(norm).digest('hex') : null
}

/**
 * PURE — the channels the WORDING names, read literally. "calls" → voice, "texts" / "SMS" → sms, "email" → email,
 * "direct mail" / "mailers" / "postal mail" → direct_mail. Generic words ("communications", "contact you") name NO channel:
 * the record says what was agreed to, never what it might plausibly mean.
 */
export function channelsNamedInConsentText(text: string | null | undefined): ConsentChannel[] {
  const t = (text ?? '').toLowerCase()
  const out: ConsentChannel[] = []
  if (/\b(phone )?calls?\b|\bautodial|\bprerecorded\b|\bvoice ?mail/.test(t)) out.push('voice')
  if (/\btexts?\b|\btext messages?\b|\bsms\b|\bmms\b/.test(t)) out.push('sms')
  if (/\be-?mails?\b/.test(t)) out.push('email')
  if (/\bdirect mail\b|\bpostal mail\b|\bmailers?\b|\bpostcards?\b/.test(t)) out.push('direct_mail')
  return out
}

/** PURE — the purposes the WORDING names (the broad real-estate grant is the one the platform's own disclosures use). */
export function purposesNamedInConsentText(text: string | null | undefined): ConsentPurpose[] {
  const t = (text ?? '').toLowerCase()
  const out: ConsentPurpose[] = []
  if (/real[ -]estate (services|needs|matters)|buying,? selling|buy or sell/.test(t)) out.push('real_estate_services')
  if (/market (updates?|reports?)/.test(t)) out.push('market_updates')
  if (/listing alerts?|new listings/.test(t)) out.push('listing_alerts')
  if (/home value|home'?s? (worth|value)|valuation/.test(t)) out.push('home_valuation')
  return out
}

/** The m889 scope of one consent row. Every field optional — a legacy caller passes none and writes the legacy row. */
export interface ConsentScopeInput {
  textVersion?: string | null
  purposes?: readonly ConsentPurpose[]
  /** Channels the wording names — derived from the text when omitted. */
  channels?: readonly ConsentChannel[]
  sourceUrl?: string | null
  evidence?: Record<string, unknown> | null
  idempotencyKey?: string | null
  personId?: string | null
  capturedAt?: string | null
}

/** The m889 columns — named ONLY when the row carries a scope, so a legacy write never names an absent column. */
const M889_COLUMNS = ['consent_text_hash', 'consent_text_version', 'purposes', 'channels', 'source_url', 'evidence', 'idempotency_key', 'person_id', 'captured_at', 'supersedes_id'] as const

/** A refusal that means "the m889 columns are not deployed yet" (PostgREST PGRST204 / Postgres 42703). */
function isScopeColumnAbsent(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code === 'PGRST204' || err.code === '42703') return true
  const m = String(err.message ?? '')
  return M889_COLUMNS.some((c) => m.includes(c)) && /column|schema cache/i.test(m)
}

type ConsentClient = { from: (table: string) => any }

export const TCPA_CONSENT_TEXT =
  'By checking this box, you agree to receive calls, texts, emails, and direct mail from {brokerageName} and its agents regarding your real estate needs. Consent is not a condition of purchase. You may unsubscribe or opt out at any time.'

/**
 * Replace {brokerageName} token with the real brokerage name. This is the wording a PERSON saw beside a box they ticked themselves
 * (the pre-C15 kiosk — app/api/open-house/attend/route.ts records it as their evidence). It is never the wording of a staff entry:
 * the compliance panel used to stamp it on a staff click (wave 159, R2D-01 — now the seam's staffAttestationText).
 * A function replacer, so a brokerage name holding `$&` / `$'` is written as typed, never expanded as a replacement pattern.
 */
export function buildConsentText(brokerageName: string): string {
  return TCPA_CONSENT_TEXT.replace('{brokerageName}', () => brokerageName)
}

// ─── WAVE 159 (lane 159E1, review R2D-01; owner OC-22, gate G159-14) — A STAFF-RECORDED ENTRY IS AN ATTESTATION ──────────────
//
// THE DEFECT. The compliance panel (app/actions/tcpa-compliance.ts recordContactConsentAction) let a staff member click "Record
// consent". It wrote contacts.tcpa_consent = true and a consent row whose wording was the PUBLIC check-box text above ("By checking
// this box, you agree…") — words the person never saw and a box they never checked — with no channels and no purposes. The ONE
// decision below then read that row as a legacy consent record: it was EVIDENCE, the artificial-voice rule never looked at it (it
// names no channel), and a promotional text fell through to the flag. One click became prior express written consent for an AI
// call and a marketing text.
//
// THE RULE. What staff record is THEIR ATTESTATION that the person agreed — never the person's own consent. It is RECORDED through
// lane 159T's ONE seam (lib/contact-pipeline/staff-consent-attestation.ts staffConsentAttestation — the same seam the import and
// the staff create use), and WEIGHED in exactly one place, decidePromotionalContact below:
//   · the panel's row carries the seam's `claim` on the row's existing `evidence` object (m889) under `attestation`, and the claim's
//     basis (`staff_attestation`) as its consent_source — consent_source carries no CHECK live (catalog read 2026-12-07), so no packet;
//     its wording is what the staff member attested (the seam's staffAttestationText), never the public box wording;
//   · the claim names who attested, their role, how and when the person agreed (both required at the panel), and the written record;
//   · decidePromotionalContact never takes evidence from it and never lets it shadow the person's own record: an AI / artificial-voice
//     call, an autodialed call or text and a promotional text or call all refuse on it. A staff-recorded OPT-OUT (consented false) is
//     a withdrawal and still withdraws at once.
// The import and the staff create write NO consent row (captureContact turns their claim into a note on the contact and leaves the
// flag false), so the same decision sees no record for them and refuses the same sends.
// Whether a staff attestation backed by an uploaded SIGNED form may ever count as prior express written consent is a COUNSEL
// question (in the lane report and the owner sheet) — until it is answered, it counts for nothing.

// Which ledger rows ARE attestations is the seam's own predicate (isStaffAttestationRow, beside the claim it recognises) — read
// there, never re-spelled here (CLAUDE.md §6); the identity-inferred send rule (check-suppression.ts) reads the same predicate so an
// attestation is never "the person's own recorded consent" there either.

export interface PersistConsentParams {
  brokerageId: string
  agentId?: string | null
  /** If the consent is being recorded against a lead row */
  leadId?: string | null
  /** If the consent is being recorded against a contact row */
  contactId?: string | null
  consentText: string
  consentSource: string        // current page path or form name
  consented: boolean
  ipAddress?: string | null
  userAgent?: string | null
  /**
   * WHICH consent this artifact records (wave 104, lane 104E; owner answer 1, 2026-10-05: "a separate
   * email-consent checkbox on the website widget — email-only submissions get their own consent artifact").
   *   · 'phone' (default) — the TCPA rule: leads/contacts tcpa_* columns are stamped and the ledger row is
   *     consent_type 'tcpa'. Unchanged for every existing caller.
   *   · 'email' — an EMAIL contact consent (the widget's separate box): ONLY the ledger row is written
   *     (consent_type 'email'); the tcpa_* columns say nothing about phone consent the visitor never gave.
   * consent_type is a free text column live (no CHECK — information_schema, 2026-10-05).
   */
  channel?: 'phone' | 'email' | 'mail'
  /** Wave 147 (C8): the m889 scope this row records. Omitted → the legacy row, byte-for-byte as before. */
  scope?: ConsentScopeInput | null
  /**
   * Wave 147 (C8): false when the caller has ALREADY stamped the party's tcpa_* columns in the same command (captureContact
   * writes them on the create / merge it just did) — this call then writes ONLY the ledger row. Default true (unchanged).
   */
  stampPartyColumns?: boolean
  /** The client the writes ride (an injected service client / an in-memory proof client). Default: the service client. */
  client?: ConsentClient
}

/**
 * The contact_consent_events.consent_type each channel records — ONE spelling (CLAUDE.md §6).
 * 'mail' (wave 148, lane 148B — the C15 component's direct-mail box): consent_type 'direct_mail'. The column carries NO CHECK
 * (verified: contact_consent_events is absent from scripts/check-vocabularies.ts); the opt-OUT spelling for the same channel
 * stays addSuppression's 'mail_opt_out' (lib/kernel/compliance/check-suppression.ts CONSENT_TYPE_BY_CHANNEL).
 */
export const CONSENT_TYPE_FOR_CHANNEL = { phone: 'tcpa', email: 'email', mail: 'direct_mail' } as const

export interface PersistConsentResult {
  /** False when the CONTACTS consent write was refused — the consent state the
   *  caller believes it recorded is NOT what the row holds. */
  ok: boolean
  error?: string
  /** THE CONSENT ARTIFACT (wave 103, lane 103D; m706): the contact_consent_events.id this call
   *  inserted, or null when the ledger refused it. A caller that must store something ONLY on a
   *  consent artifact (behavioral_signals.email_captured — the consented visitor email capture,
   *  lib/lead-intelligence/visitor-email-capture.ts) keys on this id and stores nothing without it. */
  consentEventId: string | null
  /** Wave 147: the row already existed under this idempotency key — nothing was written (a retry re-read it). */
  replay?: boolean
  /** Wave 147: the m889 scope landed (false = the columns are not deployed; the legacy row was written instead, said loudly). */
  scopeStored?: boolean
  /** Wave 147: the earlier consent row this one supersedes (same party, same consent_type), when one existed. */
  supersedesId?: string | null
}

/**
 * WHY THIS RETURNS A RESULT (it used to return void).
 *
 * `params.consented` is a BOOLEAN — this helper records an opt-OUT as readily as
 * an opt-in (app/actions/tcpa-compliance.ts calls it with whatever the staff
 * member picked). supabase-js RESOLVES a refused UPDATE, so the contacts write
 * below could be rejected — a CHECK, an RLS refusal, a PGRST204 phantom column —
 * and this function still returned normally. Its one server-action caller then
 * returned `{ success: true }` and the compliance panel told a human the opt-out
 * was recorded while the row still said `tcpa_consent = true`.
 *
 * That is a fail-open on the consent record, which CLAUDE.md §4 forbids. The
 * contacts write's error is now read and handed back, and the caller stops
 * reporting success on it.
 */
// The consent ledger's "newest row decides" rule (consentScopeFor → answerConsentQuestion, and the supersedes pointer below)
// needs a TOTAL order on created_at. Two writes from one process can share a wall-clock millisecond — CI run 42352161625
// (2026-11-07) answered a narrow valuation-only consent as covering equity_review because the broad QR consent written
// microseconds earlier tied with it and the tie fell to insertion order — so every stamp this process writes is strictly
// later than the one before it. One millisecond of drift on a tie is the price of an unambiguous ledger.
let lastConsentStampMs = 0
function monotonicConsentStamp(): string {
  const ms = Math.max(Date.now(), lastConsentStampMs + 1)
  lastConsentStampMs = ms
  return new Date(ms).toISOString()
}

export async function persistContactConsent(params: PersistConsentParams): Promise<PersistConsentResult> {
  const supabase = params.client ?? createServiceClient()
  const now = monotonicConsentStamp()
  const channel = params.channel ?? 'phone'
  const stampParty = params.stampPartyColumns !== false
  const scope = params.scope ?? null

  // 0. WAVE 147 — IDEMPOTENT REPLAY. One consent per (tenant, identity, evidence): a retry of the same submission re-reads the
  //    row its first attempt wrote and writes nothing (no second consent, no second party stamp). An unreadable key read is
  //    reported, never read as "absent" (a duplicate consent is a false record; a missing one is recoverable).
  //    Read PARTY-scoped with `*` and matched here: before m889 is applied the key column is absent from the row (nothing
  //    matches — correct), where a filter naming it would be refused outright. The m889 unique index is the race backstop.
  const keyParty = params.contactId ? { col: 'contact_id', id: params.contactId } : params.leadId ? { col: 'lead_id', id: params.leadId } : null
  if (scope?.idempotencyKey && keyParty) {
    const { data: priorRows, error: priorErr } = await supabase.from('contact_consent_events').select('*')
      .eq('brokerage_id', params.brokerageId).eq(keyParty.col, keyParty.id).limit(200)
    if (priorErr) return { ok: false, error: `consent idempotency read refused: ${priorErr.message}`, consentEventId: null }
    const prior = ((priorRows ?? []) as Array<{ id?: string; idempotency_key?: string | null }>).find((r) => r.idempotency_key === scope.idempotencyKey)
    if (prior?.id) return { ok: true, consentEventId: prior.id, replay: true, scopeStored: true }
  }

  // 1. Update leads row if provided — the TCPA (phone) rule only; an email consent never stamps tcpa_*.
  //    Tenant-anchored (wave 147): a service-client UPDATE by id alone is the cross-tenant shape (CLAUDE.md §4).
  if (params.leadId && channel === 'phone' && stampParty) {
    const { error: leadConsentErr } = await supabase
      .from('leads')
      .update({
        tcpa_consent:            params.consented,
        tcpa_consent_at:         now,
        tcpa_consent_text:       params.consentText,
        tcpa_consent_source:     params.consentSource,
        tcpa_consent_ip:         params.ipAddress ?? null,
        tcpa_consent_user_agent: params.userAgent ?? null,
        updated_at:              now,
      })
      .eq('id', params.leadId)
      .eq('brokerage_id', params.brokerageId)
    if (leadConsentErr) console.error(`[require-contact-consent] TCPA consent NOT recorded on the lead: ${leadConsentErr.message}`)
  }

  // 2. Update contacts row if provided
  let contactConsentError: string | null = null
  if (params.contactId && channel === 'phone' && stampParty) {
    const { error } = await supabase
      .from('contacts')
      .update({
        tcpa_consent:        params.consented,
        tcpa_consent_at:     now,
        tcpa_consent_date:   now,   // existing column — keep in sync
        tcpa_consent_text:   params.consentText,
        tcpa_consent_source: params.consentSource,
        tcpa_consent_ip:     params.ipAddress ?? null,
        updated_at:          now,
      })
      .eq('id', params.contactId)
      .eq('brokerage_id', params.brokerageId)
    if (error) {
      contactConsentError = error.message
      console.error(
        `[persistContactConsent] contacts consent write REFUSED for ${params.contactId} (consented=${params.consented}):`,
        error.message,
      )
    }
  }

  // 3. Always insert a consent event for audit trail. `.select("id")` — the row's id IS the consent
  //    artifact a capture may depend on (m706); a refused insert comes back as null, never as a
  //    made-up id (CLAUDE.md §3).
  const consentType = CONSENT_TYPE_FOR_CHANNEL[channel]
  const legacyRow = {
    contact_id:     params.contactId ?? null,
    lead_id:        params.leadId ?? null,
    brokerage_id:   params.brokerageId,
    agent_id:       params.agentId ?? null,
    consent_type:   CONSENT_TYPE_FOR_CHANNEL[channel],
    consent_text:   params.consentText,
    consent_source: params.consentSource,
    consented:      params.consented,
    ip_address:     params.ipAddress ?? null,
    user_agent:     params.userAgent ?? null,
    created_at:     now,
  }

  // 3a. WAVE 147 — A LATER PREFERENCE CHANGE REFERENCES THE CONSENT IT CHANGES. Every scoped row (and every opt-out, scoped or
  //     not — the tcpa panel / unsubscribe route) names the newest earlier row of the same party + consent_type as the one it
  //     supersedes. Only the m889 path writes the pointer; a legacy deployment simply has none.
  let supersedesId: string | null = null
  const party = params.contactId ? { col: 'contact_id', id: params.contactId } : params.leadId ? { col: 'lead_id', id: params.leadId } : null
  if (party && (scope || params.consented === false)) {
    const { data: earlier, error: earlierErr } = await supabase.from('contact_consent_events').select('id')
      .eq('brokerage_id', params.brokerageId).eq(party.col, party.id).eq('consent_type', consentType)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (earlierErr) console.warn(`[require-contact-consent] superseded-consent read refused (the new row names none): ${earlierErr.message}`)
    supersedesId = (earlier as { id?: string } | null)?.id ?? null
  }

  const scopedRow = scope || supersedesId
    ? {
        ...legacyRow,
        consent_text_hash:    consentTextHash(params.consentText),
        consent_text_version: scope?.textVersion ?? null,
        purposes:             canonicalConsentPurposes(scope?.purposes ?? []),
        channels:             params.consented ? canonicalConsentChannels(scope?.channels ?? channelsNamedInConsentText(params.consentText)) : [],
        source_url:           scope?.sourceUrl ?? null,
        evidence:             scope?.evidence ?? {},
        idempotency_key:      scope?.idempotencyKey ?? null,
        person_id:            scope?.personId ?? null,
        captured_at:          scope?.capturedAt ?? now,
        supersedes_id:        supersedesId,
      }
    : null

  let { data: consentEvent, error: consentEventErr } = await supabase.from('contact_consent_events').insert({ ...(scopedRow ?? legacyRow) }).select('id').maybeSingle()
  let scopeStored = scopedRow ? !consentEventErr : undefined
  if (scopedRow && consentEventErr && isScopeColumnAbsent(consentEventErr)) {
    // m889 not deployed: the consent itself must still land (it is the artifact every gate reads). Said loudly.
    console.error(`[require-contact-consent] m889 consent SCOPE columns absent — the legacy row is written, the scope is NOT recorded: ${consentEventErr.message}`)
    ;({ data: consentEvent, error: consentEventErr } = await supabase.from('contact_consent_events').insert(legacyRow).select('id').maybeSingle())
    scopeStored = false
  }
  if (consentEventErr) console.error(`[require-contact-consent] consent event NOT recorded on the consent ledger: ${consentEventErr.message}`)
  const consentEventId = (consentEvent as { id?: string } | null)?.id ?? null

  // Reported AFTER the audit event so a refused consent write still leaves the
  // attempt on the trail — the caller learns the row does not agree with it.
  const extra = { ...(scopeStored !== undefined ? { scopeStored } : {}), supersedesId }
  return contactConsentError
    ? { ok: false, error: contactConsentError, consentEventId, ...extra }
    : { ok: true, consentEventId, ...extra }
}

// ─── THE CONSENT-SCOPE ANSWER (wave 147, lane 147A — creative latitude of the C8 brief) ───────────────────────────────────
//
// "May I text this person about equity?" answered from the RECORD ALONE: newest first, a withdrawal of the channel (an opt-out row,
// or a channel opt-out flag on the contact) ends it; the newest door consent naming the channel decides, and its purposes must COVER
// the question's purpose — except that a consent-component BOX answers only its own question, so a newer box that does not cover
// it never shadows an older grant that does (wave 159 round Z, lane ZA2, P4).
// ADVISORY: the arbiter reads it to choose among PERMITTED options; the dispatch gate still decides what is permitted.

export type ConsentAnswerBasis = 'consent_record' | 'withdrawn' | 'channel_opt_out' | 'purpose_not_covered' | 'channel_not_named' | 'legacy_record' | 'no_record' | 'unreadable'

export interface ConsentScopeRow {
  id: string
  consent_type: string | null
  consented: boolean | null
  purposes?: string[] | null
  channels?: string[] | null
  created_at: string | null
  consent_source?: string | null
  /** Wave 158 (158J) readback: the wording the person saw, its version label (`c15:…:<door>`) and its hash. */
  consent_text?: string | null
  consent_text_version?: string | null
  consent_text_hash?: string | null
  /** The m889 evidence pointer. Since wave 159 (159E1) a phone grant records the number it covers here (CONSENT_PHONE_COVERED_KEY). */
  evidence?: Record<string, unknown> | null
}

/**
 * WAVE 159 (159E1, gate G159-14, owner OC-22): "Each consent stores wording version, time, source and the phone it covers." The
 * version, time and source already have columns (consent_text_version, captured_at, consent_source / source_url); the number has
 * none, so a phone grant records it on the row's existing `evidence` object under this key — ten digits, never a display form.
 */
export const CONSENT_PHONE_COVERED_KEY = 'phone_covered'

/** PURE — the ten-digit form a consent row records and a send is matched on (a leading US 1 dropped); null when it is not one. */
export function consentPhoneDigits(phone: string | null | undefined): string | null {
  const d = String(phone ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return d.length === 10 ? d : null
}

export interface ConsentScope {
  /** The rows read, newest first (empty when none / unreadable). */
  rows: ConsentScopeRow[]
  /** Channel opt-outs on the contact itself (sms_opt_out, dnc_status, email_unsubscribed, …) — they withdraw whatever a row says. */
  optedOut: ConsentChannel[]
  /** The scope columns were readable (false = pre-m889 deployment: rows carry no purposes / channels). */
  scopeReadable: boolean
  /** A refused core read — the answer is then `unreadable`, never "no consent" (fail closed: nobody checked ≠ checked and none). */
  error?: string
}

export interface ConsentAnswer {
  allowed: boolean
  basis: ConsentAnswerBasis
  consentEventId: string | null
  reason: string
}

/** The consent_type families that speak for a channel on a LEGACY row (no `channels` recorded). */
const LEGACY_TYPE_CHANNELS: Readonly<Record<string, readonly ConsentChannel[]>> = {
  tcpa: ['sms', 'voice'], email: ['email'], direct_mail: ['direct_mail'],
  // The withdrawal spellings addSuppression writes (check-suppression.ts CONSENT_TYPE_BY_CHANNEL) — wave 148: a STOP or an
  // unsubscribe recorded on the ledger now withdraws its channel in the scope answer too, not only through the contact flags.
  sms_stop: ['sms'], email_unsubscribe: ['email'], phone_opt_out: ['voice'], mail_opt_out: ['direct_mail'],
}

/** PURE. The C15 box a consent row answers (`evidence.consent_box`, written by captureConsentedContact), or null for a door's one consent. */
function consentBoxOf(r: ConsentScopeRow): string | null {
  const box = r.evidence && typeof r.evidence === 'object' ? (r.evidence as Record<string, unknown>).consent_box : null
  return typeof box === 'string' && box.trim() ? box.trim() : null
}

/**
 * PURE. The answer to (channel, purpose) over a read scope.
 *
 * WAVE 159 · ROUND Z · LANE ZA2 (punch list P4 — the 159Y9 report, risk 1): a C15 BOX row (the consent component writes one per box
 * and records which in `evidence.consent_box`) answers only ITS OWN question — Box A (service updates), the reply notice, Box B
 * (marketing texts / calls), marketing e-mail, direct mail. A box whose purposes do not cover the question is a different question,
 * not a "no" (C8: an unticked box is not a withdrawal), so the walk goes on to OLDER rows and an older grant that covers the question
 * still answers yes: a later Box-A-only submission no longer shadows an earlier Box B. The newer answer to the SAME box still
 * decides over an older answer to it. A door's ONE consent (a row with no box) stays the person's whole answer at that moment:
 * the newest decides, as it always did (147A — a later narrow grant narrows). Only a WITHDRAWAL of the channel, or a channel
 * opt-out on the contact, ends the search for every purpose. "Purpose not covered" names the NEWEST uncovered grant.
 */
export function answerConsentQuestion(scope: ConsentScope, question: { channel: ConsentChannel; purpose: ConsentPurpose }): ConsentAnswer {
  if (scope.error) return { allowed: false, basis: 'unreadable', consentEventId: null, reason: `the consent record could not be read (${scope.error}) — ask a human; never assume` }
  if (scope.optedOut.includes(question.channel)) return { allowed: false, basis: 'channel_opt_out', consentEventId: null, reason: `the contact opted out of ${question.channel}` }
  let uncovered: ConsentAnswer | null = null
  const answeredBoxes = new Set<string>()
  for (const r of scope.rows) {
    const channels = canonicalConsentChannels(r.channels ?? [])
    const legacy = channels.length === 0 && canonicalConsentPurposes(r.purposes ?? []).length === 0
    const speaksFor = legacy ? (LEGACY_TYPE_CHANNELS[String(r.consent_type ?? '')] ?? []) : channels
    if (r.consented === false) {
      // A withdrawal of this channel family ends the question for it, whatever an older row granted.
      if ((LEGACY_TYPE_CHANNELS[String(r.consent_type ?? '')] ?? []).includes(question.channel) || speaksFor.includes(question.channel)) {
        return { allowed: false, basis: 'withdrawn', consentEventId: r.id, reason: `consent for ${question.channel} was withdrawn (${r.created_at ?? 'date unknown'})` }
      }
      continue
    }
    if (!speaksFor.includes(question.channel)) continue
    if (legacy) {
      // A newer scoped grant that did not cover the question keeps the answer (it is the newer record of what was agreed).
      if (uncovered) return uncovered
      return { allowed: false, basis: 'legacy_record', consentEventId: r.id, reason: `a ${r.consent_type} consent is on file but predates purpose recording — it says nothing about ${question.purpose}; the TCPA gate still governs the send, a human decides the purpose` }
    }
    const box = consentBoxOf(r)
    // An older answer to a box the person has since answered again is not read: the newer answer to the SAME box decides.
    if (box && answeredBoxes.has(box)) continue
    const covered = canonicalConsentPurposes(r.purposes ?? []).some((p) => CONSENT_PURPOSE_COVERS[p].includes(question.purpose))
    if (covered) return { allowed: true, basis: 'consent_record', consentEventId: r.id, reason: `consent ${r.id} names ${question.channel} and covers ${question.purpose}` }
    const notCovered: ConsentAnswer = { allowed: false, basis: 'purpose_not_covered', consentEventId: r.id, reason: `consent ${r.id} names ${question.channel} but its purposes (${(r.purposes ?? []).join(', ') || 'none'}) do not cover ${question.purpose}` }
    // A door's ONE consent (no box) is the person's whole answer at that moment — the newest decides (the 147A rule).
    if (!box) return uncovered ?? notCovered
    // A BOX answers only its own question (P4): remember the NEWEST uncovered grant and keep walking to older rows.
    answeredBoxes.add(box)
    if (!uncovered) uncovered = notCovered
  }
  if (uncovered) return uncovered
  return scope.rows.length === 0
    ? { allowed: false, basis: 'no_record', consentEventId: null, reason: 'no consent is on record for this contact' }
    : { allowed: false, basis: 'channel_not_named', consentEventId: null, reason: `no consent on record names ${question.channel}` }
}

/** The contact columns that withdraw a channel whatever a consent row says (live columns, scripts/schema-snapshot.ts). */
const OPT_OUT_COLUMNS = 'sms_opt_out, sms_unsubscribed, phone_opt_out, call_stop_flag, dnc_status, email_opt_out, email_unsubscribed, direct_mail_opt_out, opt_out_channels'

/**
 * Wave 158 (158J): contacts.opt_out_channels — the list lib/lead-intent/lead-opt-out.ts writes (and carries from a lead onto its
 * contact) — withdraws the channels it names, and `all` (the global opt-out the visitor resolver already honours) withdraws every
 * channel at once. One reading of the column, here; the flags above keep their own meaning.
 */
// Wave 159 Dec 23 (lane ID): the STORED spellings (and the legacy ones) are read by THE ONE vocabulary,
// lib/kernel/compliance/outbound-predicates.ts optOutChannelEntries. TOMBSTONE: the private spelling table that lived here
// (all/email/sms/text/phone/voice/call/direct_mail/mail) is that function's LEGACY_OPT_OUT_SPELLINGS; only the consent
// vocabulary's own name for each canonical entry is said here (the telephone entry `phone` is the consent channel `voice`).
const CONSENT_CHANNELS_OF_OPT_OUT: Readonly<Record<OptOutChannelEntry, readonly ConsentChannel[]>> = {
  all: CONSENT_CHANNELS, email: ['email'], sms: ['sms'], phone: ['voice'], direct_mail: ['direct_mail'],
}

/** Read one contact's consent scope in its tenant. Never throws; a refused core read is `error`, never an empty scope. */
export async function consentScopeFor(svc: ConsentClient, target: { brokerageId: string; contactId: string }): Promise<ConsentScope> {
  const empty: ConsentScope = { rows: [], optedOut: [], scopeReadable: false }
  if (!target.brokerageId || !target.contactId) return { ...empty, error: 'brokerageId and contactId are both required' }
  try {
    const { data: c, error: cErr } = await svc.from('contacts').select(OPT_OUT_COLUMNS).eq('id', target.contactId).eq('brokerage_id', target.brokerageId).maybeSingle()
    if (cErr) return { ...empty, error: `contact read refused: ${cErr.message}` }
    if (!c) return { ...empty, error: 'contact not in this tenant' }
    const row = c as Record<string, unknown>
    const optedOut: ConsentChannel[] = []
    if (row.sms_opt_out === true || row.sms_unsubscribed === true || row.dnc_status === true) optedOut.push('sms')
    if (row.phone_opt_out === true || row.call_stop_flag === true || row.dnc_status === true) optedOut.push('voice')
    if (row.email_opt_out === true || row.email_unsubscribed === true) optedOut.push('email')
    if (row.direct_mail_opt_out === true) optedOut.push('direct_mail')
    for (const entry of optOutChannelEntries(row.opt_out_channels)) {
      for (const ch of CONSENT_CHANNELS_OF_OPT_OUT[entry]) if (!optedOut.includes(ch)) optedOut.push(ch)
    }

    // `*`, not a column list: before m889 is applied the scope columns are simply absent from the row (scopeReadable false) —
    // a named phantom column would be refused outright (42703) and read as "unreadable".
    const res = await svc.from('contact_consent_events').select('*')
      .eq('brokerage_id', target.brokerageId).eq('contact_id', target.contactId).order('created_at', { ascending: false }).limit(50)
    if (res.error) return { ...empty, optedOut, error: `consent ledger read refused: ${res.error.message}` }
    const rows = (res.data ?? []) as Array<ConsentScopeRow & Record<string, unknown>>
    const scopeReadable = rows.length === 0 || rows.some((r) => 'purposes' in r || 'channels' in r)
    return { rows, optedOut, scopeReadable }
  } catch (e) {
    return { ...empty, error: `threw: ${e instanceof Error ? e.message : String(e)}` }
  }
}

// ─── WAVE 158 (lane 158J) — THE PROMOTIONAL-CONTACT DECISION: THE RECORD AND THE PRIVACY ACCEPTANCE, READ TOGETHER ────────────
//
// Wave 157 open item #8: "no outbound gate reads privacy_acceptances". This is the ONE decision every automated promotional
// text, call and email asks before it goes (lib/communication/tcpa-gate.ts for texts and calls, lib/providers/dispatch.ts for the
// campaign text and campaign email), built on the scope reader above and the privacy reader
// (lib/privacy/privacy-notice-evidence.ts privacyConsentState) — never a sibling of either.
//
// TWO HALVES, because a revocation and a missing grant are different facts:
//   REVOCATION — applies to EVERY non-transactional text or call, whatever its purpose. The person told us to stop:
//     · privacy `tcpa_consent` REVOKED (a withdrawal on privacy_acceptances) stops automated texts AND calls at once;
//     · `opt_out_channels` containing `all` (the global opt-out) stops every channel at once, email included;
//     · the newest consent row for the channel is a withdrawal, or a channel opt-out flag is set;
//     · a store that cannot be read stops it (fail closed: nobody checked never reads as checked and fine).
//   PURPOSE — applies to a send that SAYS it is promotional (purpose 'campaign'): a recorded consent naming the channel must
//     cover the marketing purpose. A service-delivery box ("contact me about my request") never covers a campaign, and a
//     representation agreement is never read as one (lib/kernel/compliance/active-representation.ts). A pre-scope (legacy) row
//     used to DEFER to the express-written-consent flag; since wave 159 (159E1, review R2D-01) it REFUSES a promotional send and an
//     AI call ('no_scope_recorded' / 'artificial_voice_not_consented') — the record says nothing it did not record, so it unlocks
//     nothing it did not name. A staff ATTESTATION (isStaffAttestationRow) is never a grant and never evidence.
//   EVIDENCE (wave 159, 159E1, gate G159-14, owner canary 56) — the legacy `contacts.tcpa_consent` Boolean authorizes NOTHING by
//     itself. Every decision names its `evidence`: a recorded consent row for the channel (consented, and — when the row records
//     the number it covers — covering THIS number), or a standing privacy acceptance for texts and calls. A promotional text or
//     call with neither is `no_evidence`; the TCPA gate refuses every non-transactional text or call whose decision has none.
//   ARTIFICIAL VOICE — a call in an AI or cloned voice is an "artificial voice" call (FCC 24-17). When the governing consent row
//     for voice is a scoped row whose wording does not name an artificial or prerecorded voice, the AI call is refused: consent to
//     a person's call is not consent to an AI's. (Whether "prerecorded" alone covers an AI voice is a counsel question — it is
//     accepted here because the TCPA names the two together; the held draft `tcpa_express_written_consent` names both.)
//
// THE READBACK. Every decision carries the consent row it rested on, that row's wording VERSION and hash, and the privacy
// acceptance's notice version (or `none` while nothing stands) — what the compliance log stores beside the send.

export type PromotionalDecisionBasis =
  | 'consent_record' | 'deferred_to_tcpa_flag' | 'privacy_consent_revoked' | 'all_channels_opted_out' | 'withdrawn' | 'channel_opt_out'
  | 'purpose_not_covered' | 'artificial_voice_not_consented' | 'unreadable' | 'not_promotional' | 'no_evidence' | 'no_scope_recorded'
  | 'staff_attestation'

/** What a decision rests on beyond the legacy flag: a recorded consent row, or a standing privacy acceptance for texts and calls. */
export type ConsentEvidenceKind = 'consent_record' | 'privacy_acceptance'

/** What the privacy store said, in the shape the decision needs (privacy-notice-evidence.ts PrivacyConsentState, narrowed). */
export type PrivacyStanding =
  | { state: 'consented'; consentId: string; version: string }
  | { state: 'revoked'; consentId: string; revokedAt: string | null }
  | { state: 'none' }
  | { state: 'unreadable'; error: string }

export interface PromotionalContactDecision {
  allowed: boolean
  basis: PromotionalDecisionBasis
  reason: string
  /** The consent row the decision rested on, and the wording version / hash that row recorded. */
  consentEventId: string | null
  consentTextVersion: string | null
  consentTextHash: string | null
  /** The privacy acceptance's standing for texts and calls (`tcpa_consent`) and its notice version when one stands. */
  privacy: { state: PrivacyStanding['state']; version: string | null; consentId: string | null }
  /** Wave 159 (159E1): the record this decision rests on beyond the legacy flag — null means the flag would be all there is. */
  evidence: ConsentEvidenceKind | null
  /** Wave 159 Dec 23 (lane ID, owner §5): the record this decision rests on is a DIRECT INQUIRY the person made on THIS channel
   *  (consent_box 'direct_inquiry', purpose requested_information, marketing false — lib/referrals/referral-record.ts
   *  recordDirectInquiryScope) covering THIS number. It permits the reply inside the person's own thread and nothing else: the
   *  TCPA gate reads it only for an in-thread reply (lib/communication/tcpa-gate.ts IN_THREAD_REPLY_SOURCES); a promotional send
   *  is refused on purpose (requested_information covers no marketing purpose). */
  inquiryScoped?: boolean
}

const ARTIFICIAL_VOICE_NAMED = /\bartificial\b|\bprerecorded\b|\bpre-recorded\b|\bai[- ]generated\b|\bai voice\b|\bcloned voice\b/i

/** PURE — the decision over what was read. `promotional` false = only the REVOCATION half (and the artificial-voice rule) runs.
 * @proofSeam scripts/wave158-j-guard.ts calls decidePromotionalContact directly on fixture inputs; production caller in this file: readPromotionalContactDecision. */
export function decidePromotionalContact(input: {
  channel: ConsentChannel
  purpose?: ConsentPurpose
  promotional: boolean
  artificialVoice?: boolean
  /** Wave 159 (159E1): the number this text or call goes to — a row that records the number it covers must cover this one. */
  phone?: string | null
  scope: ConsentScope
  privacy: PrivacyStanding
}): PromotionalContactDecision {
  const privacy = {
    state: input.privacy.state,
    version: input.privacy.state === 'consented' ? input.privacy.version : null,
    consentId: input.privacy.state === 'consented' || input.privacy.state === 'revoked' ? input.privacy.consentId : null,
  }
  let evidence: ConsentEvidenceKind | null = null
  let inquiryScoped = false
  const out = (allowed: boolean, basis: PromotionalDecisionBasis, reason: string, row?: ConsentScopeRow | null): PromotionalContactDecision => ({
    allowed, basis, reason, privacy, evidence, inquiryScoped,
    consentEventId: row?.id ?? null, consentTextVersion: row?.consent_text_version ?? null, consentTextHash: row?.consent_text_hash ?? null,
  })
  const phoneChannel = input.channel === 'sms' || input.channel === 'voice'

  // ── REVOCATION ──
  if (input.scope.error) return out(false, 'unreadable', `the consent record could not be read (${input.scope.error}) — nothing is sent on an unread record`)
  if (input.privacy.state === 'unreadable') return out(false, 'unreadable', `the privacy acceptance could not be read (${input.privacy.error}) — nothing is sent on an unread record`)
  if (phoneChannel && input.privacy.state === 'revoked') return out(false, 'privacy_consent_revoked', `the person withdrew consent to texts and calls${input.privacy.revokedAt ? ` (${input.privacy.revokedAt})` : ''} — automated texts and calls stop on every line`)
  if (CONSENT_CHANNELS.every((c) => input.scope.optedOut.includes(c))) return out(false, 'all_channels_opted_out', 'the person opted out of every channel')
  if (input.scope.optedOut.includes(input.channel)) return out(false, 'channel_opt_out', `the person opted out of ${input.channel}`)
  // ── STAFF ATTESTATION (wave 159, 159E1, review R2D-01) — THE ONE PLACE A STAFF ATTESTATION IS WEIGHED ──
  // The claim recorded through lib/contact-pipeline/staff-consent-attestation.ts (the panel's row carries it; the import and the staff
  // create write no row at all) is set aside before the record is asked: it grants nothing, it is never evidence, and it never shadows
  // a consent the person gave themselves. A staff-recorded WITHDRAWAL is not an attestation (isStaffAttestationRow) and stays in.
  const attestations = input.scope.rows.filter((r) => isStaffAttestationRow(r))
  const ownRecord: ConsentScope = attestations.length > 0 ? { ...input.scope, rows: input.scope.rows.filter((r) => !isStaffAttestationRow(r)) } : input.scope
  const answer = answerConsentQuestion(ownRecord, { channel: input.channel, purpose: input.purpose ?? 'real_estate_services' })
  const row = answer.consentEventId ? ownRecord.rows.find((r) => r.id === answer.consentEventId) ?? null : null
  if (answer.basis === 'withdrawn') return out(false, 'withdrawn', answer.reason, row)
  if (answer.basis === 'unreadable') return out(false, 'unreadable', answer.reason)

  // ── EVIDENCE (wave 159, 159E1) — what stands behind this decision other than the legacy flag ──
  const bound = row?.evidence && typeof row.evidence === 'object' ? (row.evidence as Record<string, unknown>)[CONSENT_PHONE_COVERED_KEY] : undefined
  const boundDigits = typeof bound === 'string' ? consentPhoneDigits(bound) : null
  // A row that records its number covers only that number; a pre-159 row records none and is judged on the row alone. A reader
  // that names no number (a planner choosing a channel) is answered on the record; the TCPA gate always names the number it dials.
  const sendNumberNamed = typeof input.phone === 'string' && input.phone.trim() !== ''
  const otherNumber = phoneChannel && sendNumberNamed && boundDigits !== null && boundDigits !== consentPhoneDigits(input.phone)
  if (row && row.consented === true && !otherNumber) evidence = 'consent_record'
  else if (phoneChannel && input.privacy.state === 'consented') evidence = 'privacy_acceptance'
  // Wave 159 Dec 23 (lane ID): the evidence row is the person's own DIRECT INQUIRY on this channel (see `inquiryScoped`).
  inquiryScoped = evidence === 'consent_record' && !!row && consentBoxOf(row) === 'direct_inquiry'
    && canonicalConsentPurposes(row.purposes ?? []).includes('requested_information')
    && canonicalConsentChannels(row.channels ?? []).includes(input.channel)

  // ── NO SCOPE RECORDED (wave 159, 159E1, R2D-01) — a legacy row (no channels, no purposes) is never evidence for an artificial voice
  //    or a promotional purpose. It used to answer as a consent record for the AI call (the artificial-voice rule below reads only
  //    rows that name voice) and DEFER to the flag for a promotional send. "No scope recorded" now refuses — it does not defer. The
  //    three permissions (calls / texts / e-mail) stay three: one bundled row unlocks none of the promotional ones.
  if (answer.basis === 'legacy_record') {
    if (input.artificialVoice === true && input.channel === 'voice') {
      return out(false, 'artificial_voice_not_consented', `consent ${row?.id ?? ''} records no channels and no purposes, so it cannot say the person agreed to an AI or prerecorded voice — an AI call is not covered; a person may call instead`, row)
    }
    if (input.promotional) {
      return out(false, 'no_scope_recorded', `consent ${row?.id ?? ''} records no channels and no purposes — it does not say the person agreed to marketing by ${input.channel === 'voice' ? 'phone call' : input.channel === 'sms' ? 'text' : input.channel === 'email' ? 'e-mail' : 'mail'}, so no promotional message goes on it`, row)
    }
  }

  // ── STAFF ATTESTATION, continued — what it never unlocks. With nothing of the person's own standing behind a text or call (no
  //    consent record of theirs, no privacy acceptance), an attestation refuses the AI / artificial-voice call and the promotional
  //    text or call outright, naming the attestation, so no caller can read `allowed` without `evidence` and send on it. An e-mail is
  //    not judged on a phone attestation: for e-mail it is simply absent. Counsel question pending (a signed form behind it).
  if (attestations.length > 0 && phoneChannel && !evidence && ((input.artificialVoice === true && input.channel === 'voice') || input.promotional)) {
    const a = attestations[0]
    return out(false, 'staff_attestation', `only a staff attestation is on file (${a.created_at ?? 'date unknown'}) — a staff member's statement that the person agreed is not the person's own consent, so it unlocks no AI or prerecorded-voice call, no auto-dialed call or text and no marketing text or call; a person may still call by hand`, a)
  }

  // ── ARTIFICIAL VOICE (calls only) ──
  if (input.artificialVoice === true && input.channel === 'voice') {
    // Wave 159 (159E1, G159-14): a service record (the reply about a request) never covers an artificial voice — the c15:2026-12-07
    // notice NAMES prerecorded calls only to say a phone number does not sign anyone up for them. The person's own call box, when
    // there is one, is what decides; a service record decides only when it is the only call record, and then it refuses.
    // A service record: the form's service line (evidence.consent_box), or a row about the request alone (it names the requested
    // information and no marketing purpose) — a writer that records no box is still recognised by what the row is FOR.
    const isService = (r: ConsentScopeRow) => (r.evidence as Record<string, unknown> | null | undefined)?.consent_box === 'service_delivery'
      || ((r.purposes ?? []).includes('requested_information') && !(r.purposes ?? []).some((p) => p === 'real_estate_services' || p === 'market_updates' || p === 'listing_alerts'))
    // ownRecord, never the attestations: an attestation's own words name the AI voice only to say it does not unlock one.
    const voiceRows = ownRecord.rows.filter((r) => r.consented !== false && canonicalConsentChannels(r.channels ?? []).includes('voice'))
    const governing = voiceRows.find((r) => !isService(r)) ?? voiceRows[0] ?? null
    const serviceRecord = !!governing && isService(governing)
    if (governing && (serviceRecord || !ARTIFICIAL_VOICE_NAMED.test(String(governing.consent_text ?? '')))) {
      return out(false, 'artificial_voice_not_consented', `consent ${governing.id} covers a call from a person; it does not name an artificial or AI voice, so an AI call is not covered — a person may call instead`, governing)
    }
  }

  if (!input.promotional) return out(true, 'not_promotional', 'no withdrawal on record; this send is not promotional, so its purpose is not judged here', row)

  // ── PURPOSE (promotional sends) ──
  if (answer.basis === 'purpose_not_covered') return out(false, 'purpose_not_covered', answer.reason, row)
  if (phoneChannel && !evidence) {
    return out(false, 'no_evidence', otherNumber
      ? `consent ${row?.id ?? ''} covers a different phone number than this one — it is not permission to text or call this number`
      : `${answer.reason} — a consent flag on the contact is not a consent record, and by itself it authorizes no promotional text or call`, row)
  }
  if (answer.allowed) return out(true, 'consent_record', answer.reason, row)
  return out(true, 'deferred_to_tcpa_flag', `${answer.reason} — the express-written-consent flag decides`, row)
}

type PrivacyReader = (svc: ConsentClient, subject: { contactId: string; brokerageId: string }, policyType: string) => Promise<{ state: string; consentId?: string; version?: string; revokedAt?: string | null; error?: string }>

/**
 * THE READ + DECIDE, for one contact in one tenant. The tenant is the caller's verified one (the session's, or the contact row's
 * own when the caller named the contact); this function never takes a tenant from a body. Never throws.
 */
export async function readPromotionalContactDecision(
  svc: ConsentClient,
  input: { brokerageId: string; contactId: string; channel: ConsentChannel; purpose?: ConsentPurpose; promotional: boolean; artificialVoice?: boolean; phone?: string | null },
): Promise<PromotionalContactDecision> {
  const scope = await consentScopeFor(svc, { brokerageId: input.brokerageId, contactId: input.contactId })
  let privacy: PrivacyStanding
  try {
    const { privacyConsentState } = await import('@/lib/privacy/privacy-notice-evidence')
    const p = await privacyConsentState(svc, { contactId: input.contactId, brokerageId: input.brokerageId }, 'tcpa_consent')
    privacy = p.state === 'consented' ? { state: 'consented', consentId: p.consentId, version: p.version }
      : p.state === 'revoked' ? { state: 'revoked', consentId: p.consentId, revokedAt: p.revokedAt }
      : p.state === 'none' ? { state: 'none' }
      : { state: 'unreadable', error: p.error }
  } catch (e) {
    privacy = { state: 'unreadable', error: e instanceof Error ? e.message : String(e) }
  }
  return decidePromotionalContact({ ...input, scope, privacy })
}

/**
 * Wave 159 (159E1, G159-14 follow-up — addendum §J: "eliminate every unauthorized sender relying on that flag alone"): THE
 * EVIDENCE-BACKED ANSWER for a text or a call, for every sender and planner that used to read `contacts.tcpa_consent`. True only
 * when the ONE decision (readPromotionalContactDecision) allows it AND names evidence — a recorded consent for the channel that
 * covers this number, or a standing privacy acceptance. The legacy flag is never read. Anything unreadable, or no contact, or no
 * tenant, is false (fail closed). Never throws.
 */
export async function phoneConsentEvidenced(
  svc: ConsentClient,
  input: { brokerageId: string | null | undefined; contactId: string | null | undefined; channel: 'sms' | 'voice'; promotional?: boolean; artificialVoice?: boolean; phone?: string | null },
): Promise<boolean> {
  return (await phoneConsentAnswer(svc, input)) === 'yes'
}

/**
 * Wave 159 (159E1 follow-up 3 — "nobody loaded the record must never render as checked and refused"): the same ONE decision,
 * with its THIRD answer kept. `unread` = the record could not be read (a refused or failed read, no tenant, no contact in this
 * tenant). A SEND treats it exactly as `no` (phoneConsentEvidenced above); a SCREEN says "consent not loaded", never "not allowed".
 */
async function phoneConsentAnswer(
  svc: ConsentClient,
  input: { brokerageId: string | null | undefined; contactId: string | null | undefined; channel: 'sms' | 'voice'; promotional?: boolean; artificialVoice?: boolean; phone?: string | null },
): Promise<'yes' | 'no' | 'unread'> {
  if (!input.brokerageId || !input.contactId) return 'unread'
  try {
    const d = await readPromotionalContactDecision(svc, {
      brokerageId: input.brokerageId, contactId: input.contactId, channel: input.channel,
      promotional: input.promotional === true, artificialVoice: input.artificialVoice === true, phone: input.phone ?? null,
    })
    if (d.basis === 'unreadable') return 'unread'
    return d.allowed === true && d.evidence !== null ? 'yes' : 'no'
  } catch {
    return 'unread'
  }
}

/**
 * Wave 159 (159E1, G159-14 follow-up — addendum §J "eliminate every unauthorized sender relying on that flag alone"): the
 * evidence-backed answer a channel PLANNER reads in place of `contacts.tcpa_consent`. A loader that holds the service client
 * attaches it to the row as `phone_consent_evidence`; the pure planner reads `phone_consent_evidence?.sms === true` /
 * `?.voice === true` and so FAILS CLOSED when no loader attached it (absent → no text, no call planned). Both answers come from
 * phoneConsentEvidenced — the same decision the ONE TCPA gate enforces at send time.
 */
export interface PhoneConsentEvidence {
  sms: boolean
  voice: boolean
  /** Wave 159 (159E1 follow-up 3): false when the record could not be read — sms / voice are then false (a send refuses), and a
   *  SCREEN shows "consent not loaded", a third state distinct from allowed and not allowed. */
  loaded: boolean
}
export async function phoneConsentEvidenceFor(
  svc: ConsentClient,
  input: { brokerageId: string | null | undefined; contactId: string | null | undefined; phone?: string | null; promotional?: boolean; artificialVoice?: boolean },
): Promise<PhoneConsentEvidence> {
  const [sms, voice] = await Promise.all([
    phoneConsentAnswer(svc, { ...input, channel: 'sms', artificialVoice: false }),
    // Every planner that reads this plans an AUTOMATED call (an AI ISA call or a voice drop), so the voice answer asks whether the
    // record covers an artificial voice unless the caller says otherwise — a service call-back record never does.
    phoneConsentAnswer(svc, { ...input, channel: 'voice', artificialVoice: input.artificialVoice ?? true }),
  ])
  return { sms: sms === 'yes', voice: voice === 'yes', loaded: sms !== 'unread' && voice !== 'unread' }
}

/**
 * Wave 158 (158J): is THIS version of a stored consent wording active? Reads the owner's recorded approvals
 * (platform_contract_templates, contract_type 'consent_wording', m1291) and asks the pure rule
 * (consent-component.ts consentWordingActivation) with the server's sha-256. A refused read is HELD, never active.
 */
export async function resolveConsentWordingActivation(svc: ConsentClient, key: string): Promise<ConsentWordingActivation> {
  const entry = consentWordingEntry(key)
  const sha = (t: string) => createHash('sha256').update(t).digest('hex')
  if (!entry || entry.template === null) return consentWordingActivation(entry, [], sha)
  const { data, error } = await svc.from('platform_contract_templates')
    .select('name, version_label, content_sha256, approval_status, is_active, approved_by, approved_at')
    .eq('contract_type', 'consent_wording').eq('name', key)
  if (error) return { state: 'held', key, version: entry.version, label: CONSENT_WORDING_HELD_LABEL, reason: `The approval record could not be read (${error.message}) — held.` }
  return consentWordingActivation(entry, (data ?? []) as ConsentWordingApprovalRow[], sha)
}

/** A store wording that waits for a recorded approval, with the exact text an approval hashes (the voicemail words included). */
export interface ConsentWordingForApproval { key: string; version: string; text: string; sha256: string }
const consentTextSha = (text: string) => createHash("sha256").update(text).digest("hex") // as the reader hashes it: no normalizing
export function consentWordingsForApproval(): ConsentWordingForApproval[] {
  return CONSENT_WORDING_STORE.filter((e) => e.status === "draft_requires_approval").flatMap((e) => {
    const text = consentWordingApprovalText(e)
    return text === null ? [] : [{ key: e.key, version: e.version, text, sha256: consentTextSha(text) }]
  })
}

/**
 * Record the owner's / counsel's approval of ONE consent wording version (m1291's row). The text and its hash are built HERE
 * from the store, never taken from the caller; `seenSha256` is what the approver read, and a text that changed since is
 * refused. Retires only earlier rows of the SAME wording.
 */
export async function approveConsentWording(svc: ConsentClient, input: { key: string; seenSha256: string; actorUserId: string; note: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const note = (input.note ?? "").trim()
  if (!note) return { ok: false, error: "Name the approval: who approved this text (owner, counsel) and the date or reference" }
  const entry = consentWordingEntry(input.key)
  const text = entry ? consentWordingApprovalText(entry) : null
  if (!entry || entry.status !== "draft_requires_approval" || text === null) return { ok: false, error: "That wording does not wait for an approval" }
  const sha = consentTextSha(text)
  if (sha !== input.seenSha256) return { ok: false, error: "The wording changed since this page was loaded — reload and read the current text" }
  const { agreementContentHash } = await import('@/lib/legal/subscription-agreement')
  if (sha !== agreementContentHash(text)) return { ok: false, error: "This wording's stored text cannot be hashed as the reader hashes it — it was not approved" }
  const { data: prior, error: priorErr } = await svc.from("platform_contract_templates").select("id, version").eq("contract_type", "consent_wording").eq("name", entry.key)
  if (priorErr) return { ok: false, error: priorErr.message }
  const latest = ((prior ?? []) as Array<{ id: string; version: number }>).sort((x, y) => y.version - x.version)[0]
  // Recorded as the other documents are: the one draft writer, the one approval, the one activation (lib/legal).
  const { reviseSubscriptionTemplate, approveSubscriptionTemplate, activateSubscriptionTemplate } = await import('@/lib/legal/subscription-agreement')
  const drafted = await reviseSubscriptionTemplate(svc, { id: latest?.id ?? null, name: entry.key, bodyText: text, versionLabel: entry.version, actorUserId: input.actorUserId, contractType: "consent_wording" })
  if (!drafted.ok) return drafted
  const id = drafted.id
  const approved = await approveSubscriptionTemplate(svc, { templateId: id, actorUserId: input.actorUserId, note })
  if (!approved.ok) return approved
  const active = await activateSubscriptionTemplate(svc, { templateId: id, actorUserId: input.actorUserId })
  if (!active.ok) return active
  return { ok: true, id }
}
